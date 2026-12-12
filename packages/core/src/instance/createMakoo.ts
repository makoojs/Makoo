import type { MountAdapter } from '../adapter/types';
import { coreErrors } from '../error/coreErrors';
import type { MakooError } from '../error/MakooError';
import type { ComponentInjection } from '../injections/inject/inject';
import type { ComponentEachInjection } from '../injections/injectEach/injectEach';
import type { Injection, InjectionDeclaration } from '../injections/kinds';
import { kinds } from '../injections/kinds';
import type { ListenerInjection } from '../injections/listen/listen';
import { mount } from '../injections/mount';
import {
	type BaseInjection,
	createInjection,
	createOperationContext,
	type InjectionHost,
	type InjectionKind
} from '../runtime/injection';
import { createDomObserver } from '../runtime/observer';
import { createResidueLocks } from './residue';
import type { MakooRuntime, ObservationHandler, ObservationNotice } from './types';

type RoutedDeclaration = {
	readonly kind: InjectionKind<unknown, BaseInjection>;
	readonly resolved: unknown;
	readonly name: string;
};

/** Creates an independent Core Instance with no injections. */
export function createMakoo(): MakooRuntime {
	const injections = new Map<string, Injection>();
	const observers = new Set<ObservationHandler>();
	let disposed = false;
	const scopeCallbacks = { depth: 0 };
	// Set while a dispose awaits its final flush; collects this disposal's cleanup failures
	let disposeErrors: MakooError[] | undefined;

	const emit = (notice: ObservationNotice): void => {
		for (const handler of [...observers]) {
			try {
				handler(notice);
			} catch (cause) {
				const error = coreErrors.create('MAKOO_INSTANCE_OBSERVER_FAILED', { cause });
				console.error(error);
				// Avoid recursive diagnostics.
				if (notice.type !== 'diagnostic') emit({ type: 'diagnostic', error });
			}
		}
	};

	const assertOpen = (): void => {
		if (disposed) throw coreErrors.createThrowable('MAKOO_INSTANCE_DISPOSED');
	};
	const assertOutsideScopeCallback = (call: 'start' | 'stop' | 'remove' | 'dispose'): void => {
		if (scopeCallbacks.depth > 0)
			throw coreErrors.createThrowable('MAKOO_CALL_INSIDE_SCOPE_CALLBACK', {
				details: { call }
			});
	};

	const operations = createOperationContext(
		(injection) => {
			// Unregister only this injection — a later same-name replacement must stay; the
			// removal notice still fires since the removed injection did leave the registry.
			if (injections.get(injection.name) === injection) injections.delete(injection.name);
			// Teardown has settled by phase ②; failed here means this removal's cleanup failed
			if (disposeErrors && injection.status === 'failed')
				disposeErrors.push(injection.lastError as MakooError);
			emit({
				type: 'injection-removed',
				name: injection.name,
				injection: injection as Injection
			});
		},
		() => {
			if (!disposeErrors) return;
			const aggregate = disposeErrors.length
				? coreErrors.createRecorded('MAKOO_INSTANCE_CLEANUP_FAILED', {
						errors: disposeErrors
					})
				: undefined;
			disposeErrors = undefined;
			if (aggregate) console.error(aggregate);
			emit({ type: 'instance-disposed', ...(aggregate ? { error: aggregate } : {}) });
			observers.clear();
		}
	);

	const observer = createDomObserver((run) => operations.operation(run));
	const host: InjectionHost = {
		defer: operations.defer,
		dirty: operations.dirty,
		operation: operations.operation,
		removed: operations.removed,
		track: operations.track,
		assertOpen,
		scopeCallbacks,
		assertOutsideScopeCallback,
		diagnostic: (error, name, child) =>
			emit({
				type: 'diagnostic',
				...(name !== undefined ? { name } : {}),
				...(child !== undefined ? { child } : {}),
				error
			}),
		getLocks: createResidueLocks(),
		mount: (target, declaration) =>
			mount(target, {
				// Only component kinds mount; their declarations carry a MountAdapter.
				adapter: declaration.adapter as MountAdapter,
				component: declaration.component,
				listener: (name) => getListenerInjection(name),
				observer,
				props: declaration.props
			}),
		observer
	};

	return {
		apply(declarations) {
			assertOpen();
			operations.operation(() => applyDeclarations(declarations));
		},
		injection(name) {
			assertOpen();
			return getComponentInjection(name);
		},
		listener(name) {
			assertOpen();
			return getListenerInjection(name);
		},
		observe(handler) {
			assertOpen();
			observers.add(handler);
			return () => {
				observers.delete(handler);
			};
		},
		dispose: () => disposeInstance()
	};

	function applyDeclarations(declarations: readonly InjectionDeclaration[]): void {
		if (declarations.length === 0) {
			throw coreErrors.createThrowable('MAKOO_DECLARATION_INVALID', {
				details: {
					reason: 'Expected a non-empty array of declarations'
				}
			});
		}
		const routedDecls = declarations.map(routeDeclaration);
		// A removed injection's name is free even before the flush unregisters it — its
		// replacement may already be applied inside the same outermost operation.
		const injectionNames = new Set<string>();
		for (const [key, injection] of injections)
			if (!operations.isRemoved(injection)) injectionNames.add(key);
		for (const declEntry of routedDecls) {
			if (injectionNames.has(declEntry.name)) {
				throw coreErrors.createThrowable('MAKOO_INJECTION_NAME_CONFLICT', {
					details: {
						name: declEntry.name
					}
				});
			}
			injectionNames.add(declEntry.name);
		}
		for (const entry of routedDecls.map(registerDeclaration)) entry.start();
	}

	function routeDeclaration(input: InjectionDeclaration): RoutedDeclaration {
		const injectionKind = kinds[input.kind];
		if (!injectionKind) {
			throw coreErrors.createThrowable('MAKOO_DECLARATION_INVALID', {
				details: {
					reason: 'Invalid declaration\nkind: Expected listener, component, or component-each'
				}
			});
		}
		const resolved = injectionKind.resolve(input);
		return { kind: injectionKind, resolved, name: input.name };
	}

	function registerDeclaration(routedDecl: RoutedDeclaration): { start(): void } {
		const previous = injections.get(routedDecl.name);
		const injection = createInjection(
			routedDecl.resolved,
			routedDecl.kind,
			routedDecl.name,
			host
		) as Injection;
		injections.set(routedDecl.name, injection);
		function start(): void {
			if (previous?.status === 'stopping') {
				// A same-name injection starts only after the removed one settles.
				operations.defer(() => {
					if (previous.status === 'stopping') return false;
					start();
					return true;
				});
				return;
			}
			// An earlier start in this batch may have removed or replaced this registration.
			if (injections.get(routedDecl.name) === injection && !operations.isRemoved(injection))
				injection.start();
		}
		return { start };
	}

	function getComponentInjection(name: string): ComponentInjection | ComponentEachInjection {
		const injection = injections.get(name);
		if (
			(injection?.kind === 'component' || injection?.kind === 'component-each') &&
			!operations.isRemoved(injection)
		)
			return injection;
		throw coreErrors.createThrowable('MAKOO_INJECTION_NOT_FOUND', { details: { name } });
	}

	function getListenerInjection(name: string): ListenerInjection {
		const injection = injections.get(name);
		if (injection?.kind !== 'listener' || operations.isRemoved(injection)) {
			throw coreErrors.createThrowable('MAKOO_INJECTION_NOT_FOUND', { details: { name } });
		}
		return injection;
	}

	function disposeInstance(): void {
		assertOutsideScopeCallback('dispose');
		if (disposed) return;
		disposed = true;
		disposeErrors = [];
		operations.operation(() => {
			// Teardown starts in registration order; removal notices follow settlement order.
			for (const injection of [...injections.values()]) injection.remove();
		});
	}
}
