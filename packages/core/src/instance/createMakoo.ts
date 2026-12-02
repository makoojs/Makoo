import { createAdapterRegistry } from '../adapter/registry';
import type { MountAdapter } from '../adapter/types';
import { createComponentEach } from '../component/componentEach';
import type { ComponentEachInjection, MakooComponentEachDeclaration } from '../component/types';
import { createDOMObserver } from '../dom/observer';
import { coreErrors } from '../error/coreErrors';
import type { MakooError } from '../error/MakooError';
import type { ComponentInjection } from '../injections/inject';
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
	MakooInjectionDeclaration,
	MakooRuntime,
	ObservationHandler,
	ObservationNotice
} from './types';

type LegacyInjection = ComponentEachInjection;

type ShellInjection = ComponentInjection | ListenerInjection;

type RegistryEntry =
	| { readonly pipeline: 'legacy'; readonly injection: LegacyInjection }
	| { readonly pipeline: 'shell'; readonly injection: ShellInjection };

type RoutedDeclaration =
	| {
			readonly pipeline: 'legacy';
			readonly config: MakooComponentEachDeclaration;
			readonly adapter: MountAdapter;
			readonly name: string;
	  }
	| {
			readonly pipeline: 'shell';
			readonly kind: InjectionKind<unknown, BaseInjection>;
			readonly resolved: unknown;
			readonly name: string;
	  };

/** Creates an independent Core Instance with no adapters and no injections. */
export function createMakoo(): MakooRuntime {
	const injections = new Map<string, RegistryEntry>();
	const adapters = createAdapterRegistry();
	const dom = createDOMObserver();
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
		const entry = injections.get(injection.name);
		if (entry?.pipeline === 'shell' && entry.injection === injection)
			injections.delete(injection.name);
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
		for (const [key, entry] of injections)
			if (entry.pipeline !== 'shell' || !operations.isRemoved(entry.injection))
				injectionNames.add(key);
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
		if (injectionKind) {
			const resolved = injectionKind.resolve(input, (name) => adapters.get(name));
			return { pipeline: 'shell', kind: injectionKind, resolved, name: input.name };
		}
		switch (input.kind) {
			case 'component-each':
				return {
					pipeline: 'legacy',
					config: input,
					adapter: adapters.get(input.adapter),
					name: input.name
				};
		}
		throw coreErrors.createThrowable('MAKOO_DECLARATION_INVALID', {
			reason: 'Invalid declaration\nkind: Expected listener, component, or component-each'
		});
	}

	function registerDeclaration(routedDecl: RoutedDeclaration): { start(): void } {
		if (routedDecl.pipeline === 'shell') {
			const injection = createInjection(
				routedDecl.resolved,
				routedDecl.kind,
				routedDecl.name,
				host
			) as ShellInjection;
			injections.set(routedDecl.name, { pipeline: 'shell', injection });
			return {
				start() {
					// An earlier start in this batch may have removed or replaced this registration.
					const entry = injections.get(routedDecl.name);
					if (
						entry?.pipeline === 'shell' &&
						entry.injection === injection &&
						!operations.isRemoved(injection)
					)
						injection.start();
				}
			};
		}
		const injection = registerLegacyInjection(routedDecl);
		return {
			start() {
				const entry = injections.get(injection.command.name);
				if (entry?.pipeline === 'legacy' && entry.injection === injection)
					injection.command.start();
			}
		};
	}

	function registerLegacyInjection(
		routedDecl: Extract<RoutedDeclaration, { pipeline: 'legacy' }>
	): LegacyInjection {
		const onDiagnostic = (name: string, error: MakooError) => {
			emit({ type: 'diagnostic', name, error });
		};
		const onRemoved = () => unregisterInjection(injection);
		const listener = (name: string) => getListenerInjection(name);
		const injection: LegacyInjection = createComponentEach(
			routedDecl.config,
			routedDecl.adapter,
			dom,
			onRemoved,
			() => disposed,
			listener,
			onDiagnostic
		);
		injections.set(routedDecl.name, { pipeline: 'legacy', injection });
		return injection;
	}

	function unregisterInjection(injection: LegacyInjection): void {
		// A completed removal must never unregister a replacement with the same name.
		const name = injection.command.name;
		const entry = injections.get(name);
		if (entry?.pipeline !== 'legacy' || entry.injection !== injection) return;
		injections.delete(name);
		emit({ type: 'injection-removed', name });
	}

	function getComponentInjection(name: string): ComponentInjection | ComponentEachInjection {
		const entry = injections.get(name);
		if (entry?.pipeline === 'shell' && entry.injection.kind === 'component')
			return entry.injection;
		if (entry?.pipeline === 'legacy') return entry.injection;
		throw coreErrors.createThrowable('MAKOO_INJECTION_NOT_FOUND', { name });
	}

	function getListenerInjection(name: string): ListenerInjection {
		const entry = injections.get(name);
		if (entry?.pipeline !== 'shell' || entry.injection.kind !== 'listener') {
			throw coreErrors.createThrowable('MAKOO_INJECTION_NOT_FOUND', { name });
		}
		return entry.injection;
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
			for (const entry of [...injections.values()]) {
				try {
					if (entry.pipeline === 'shell') {
						// lastError survives a consumed failure; only a fresh one is this removal's
						const before = entry.injection.lastError;
						entry.injection.remove();
						const after = entry.injection.lastError;
						if (after !== before && after?.code === 'MAKOO_INJECTION_CLEANUP_FAILED')
							cleanupErrors.push(after);
					} else {
						await entry.injection.command.remove();
					}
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
