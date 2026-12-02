import { createAdapterRegistry } from '../adapter/registry';
import { coreErrors } from '../error/coreErrors';
import type { ComponentInjection } from '../injections/inject';
import type { ComponentEachInjection } from '../injections/injectEach';
import { kinds } from '../injections/kinds';
import type { ListenerInjection } from '../injections/listen';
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
import type {
	Injection,
	MakooInjectionDeclaration,
	MakooRuntime,
	ObservationHandler,
	ObservationNotice
} from './types';

type RoutedDeclaration = {
	readonly kind: InjectionKind<unknown, BaseInjection>;
	readonly resolved: unknown;
	readonly name: string;
};

/** Creates an independent Core Instance with no adapters and no injections. */
export function createMakoo(): MakooRuntime {
	const injections = new Map<string, Injection>();
	const adapters = createAdapterRegistry();
	const observers = new Set<ObservationHandler>();
	let disposed = false;
	let disposal: Promise<void> | undefined;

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

	const operations = createOperationContext((injection) => {
		// Unregister only this injection — a later same-name replacement must stay; the
		// removal notice still fires since the removed injection did leave the registry.
		if (injections.get(injection.name) === injection) injections.delete(injection.name);
		emit({ type: 'injection-removed', name: injection.name });
	});

	const observer = createDomObserver((run) => operations.operation(run));
	const host: InjectionHost = {
		defer: operations.defer,
		dirty: operations.dirty,
		operation: operations.operation,
		removed: operations.removed,
		track: operations.track,
		assertOpen,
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
				adapter: adapters.get(declaration.adapter),
				component: declaration.component,
				listener: (name) => getListenerInjection(name),
				observer,
				props: declaration.props
			}),
		observer
	};

	return {
		useAdapter(adapter) {
			assertOpen();
			adapters.use(adapter);
		},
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

	function applyDeclarations(declarations: readonly MakooInjectionDeclaration[]): void {
		if (declarations.length === 0) {
			throw coreErrors.createThrowable('MAKOO_DECLARATION_INVALID', {
				reason: 'Expected a non-empty array of declarations'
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
					name: declEntry.name
				});
			}
			injectionNames.add(declEntry.name);
		}
		for (const entry of routedDecls.map(registerDeclaration)) entry.start();
	}

	function routeDeclaration(input: MakooInjectionDeclaration): RoutedDeclaration {
		const injectionKind = kinds[input.kind];
		if (!injectionKind) {
			throw coreErrors.createThrowable('MAKOO_DECLARATION_INVALID', {
				reason: 'Invalid declaration\nkind: Expected listener, component, or component-each'
			});
		}
		const resolved = injectionKind.resolve(input, (name) => adapters.get(name));
		return { kind: injectionKind, resolved, name: input.name };
	}

	function registerDeclaration(routedDecl: RoutedDeclaration): { start(): void } {
		const injection = createInjection(
			routedDecl.resolved,
			routedDecl.kind,
			routedDecl.name,
			host
		) as Injection;
		injections.set(routedDecl.name, injection);
		return {
			start() {
				// An earlier start in this batch may have removed or replaced this registration.
				if (
					injections.get(routedDecl.name) === injection &&
					!operations.isRemoved(injection)
				)
					injection.start();
			}
		};
	}

	function getComponentInjection(name: string): ComponentInjection | ComponentEachInjection {
		const injection = injections.get(name);
		if (injection?.kind === 'component' || injection?.kind === 'component-each')
			return injection;
		throw coreErrors.createThrowable('MAKOO_INJECTION_NOT_FOUND', { name });
	}

	function getListenerInjection(name: string): ListenerInjection {
		const injection = injections.get(name);
		if (injection?.kind !== 'listener') {
			throw coreErrors.createThrowable('MAKOO_INJECTION_NOT_FOUND', { name });
		}
		return injection;
	}

	function disposeInstance(): Promise<void> {
		if (disposal) return disposal;
		disposed = true;
		let resolveDisposal!: () => void;
		let rejectDisposal!: (error: unknown) => void;
		const pending = new Promise<void>((resolve, reject) => {
			resolveDisposal = resolve;
			rejectDisposal = reject;
		});
		disposal = pending;
		void (async () => {
			const cleanupErrors: unknown[] = [];
			// Tear down in registration order so injection-removed notices stay deterministic.
			for (const injection of [...injections.values()]) {
				try {
					// lastError survives a consumed failure; only a fresh one is this removal's
					const before = injection.lastError;
					injection.remove();
					const after = injection.lastError;
					if (after !== before && after?.code === 'MAKOO_INJECTION_CLEANUP_FAILED')
						cleanupErrors.push(after);
				} catch (error) {
					cleanupErrors.push(error);
				}
			}
			const aggregate = cleanupErrors.length
				? coreErrors.createRecorded('MAKOO_INSTANCE_CLEANUP_FAILED', {
						errors: cleanupErrors
					})
				: undefined;
			emit({ type: 'instance-disposed', ...(aggregate ? { error: aggregate } : {}) });
			observers.clear();
			if (aggregate) rejectDisposal(aggregate);
			else resolveDisposal();
		})();
		return pending;
	}
}
