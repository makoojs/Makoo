import { coreErrors } from '../../error/coreErrors';
import type { MakooError } from '../../error/MakooError';
import type { InjectionKind } from '../../runtime/injection';
import { checkSelector } from '../../runtime/selector';
import type { ListenerDeclaration } from '../listen/declaration';
import type { ListenerStatus } from '../listen/listen';
import { setupListener } from '../listen/listen';
import type { ComponentDeclaration } from './declaration';

/**
 * The run phase of a component.
 *
 * - `idle`: not started yet, or stopped. A `start()` (including the one `apply` issues)
 *   leaves it here while a removed injection with the same name is still tearing down;
 *   it starts once that one settles.
 * - `waiting`: looking for the mount target, mounting into it, or waiting for the previous
 *   appearance to finish tearing down (host leave or an escalated failure from an attached
 *   listener).
 * - `mounted`: mounted, with every attached listener started.
 * - `stopping`: its own run is ending (from `stop()`, `remove()`, `dispose()`, or after an
 *   escalated failure finishes appearance teardown), and asynchronous teardown (e.g. waiting for
 *   an in-flight mount, attached listeners, or the adapter's unmount on `stop()`/`remove()`/
 *   `dispose()`) has not settled yet. Unless removed or disposed, a `start()` issued now runs
 *   once teardown settles.
 * - `failed`: the last run ended in an execution failure or a cleanup failure; see
 *   `lastError`.
 */
export type ComponentStatus = 'idle' | 'waiting' | 'mounted' | 'stopping' | 'failed';

/**
 * A top-level component injection: flattened control, status, subscription, and read-only
 * views of its attached listeners. `start`, `stop` and `remove` return `void`; outcomes live
 * on `status` / `lastError`.
 */
export type ComponentInjection = {
	readonly kind: 'component';
	readonly name: string;
	readonly status: ComponentStatus;
	readonly lastError: MakooError | undefined;
	readonly attachedListeners: Readonly<Record<string, ListenerView | undefined>>;
	start(): void;
	stop(): void;
	remove(): void;
	subscribe(fn: () => void): () => void;
};

/** Read-only view of one attached listener owned by a component. */
export type ListenerView = {
	readonly status: ListenerStatus;
	readonly lastError: MakooError | undefined;
	subscribe(fn: () => void): () => void;
};

/** Rejects attached listeners with duplicate names or their own `reinject`. */
function checkListeners(declaration: ComponentDeclaration): void {
	const names = new Set<string>();
	declaration.listeners?.forEach((listener, index) => {
		if (names.has(listener.name)) {
			throw coreErrors.createThrowable('MAKOO_INJECTION_NAME_CONFLICT', {
				details: {
					name: listener.name,
					at: `listeners[${index}]`
				}
			});
		}
		if ('reinject' in listener && listener.reinject !== undefined) {
			throw coreErrors.createThrowable('MAKOO_DECLARATION_INVALID', {
				details: {
					reason: `Attached listeners inherit the component recovery setting (listeners[${index}].reinject)`
				}
			});
		}
		names.add(listener.name);
	});
}

/** The `inject` injection kind: `first`-mode match + shared `mount` + attached listeners. */
export const componentKind: InjectionKind<ComponentDeclaration, ComponentInjection> = {
	kind: 'component',
	active: 'mounted',
	resolve(declaration) {
		checkSelector('injectAt', declaration.injectAt);
		checkListeners(declaration);
		declaration.listeners?.forEach((listener, index) => {
			checkSelector(`listeners[${index}].listenAt`, listener.listenAt);
		});
		return declaration;
	},
	create(declaration, injectionContext) {
		const listeners = (declaration.listeners ?? []).map((listener) => {
			// An attached listener inherits the component's reinject.
			const listenerDecl: ListenerDeclaration = {
				...listener,
				reinject: declaration.reinject
			};
			return {
				declaration: listenerDecl,
				node: injectionContext.stateNode({ name: listenerDecl.name, active: 'bound' }),
				escalateAs: (cause: unknown) =>
					coreErrors.createRecorded('MAKOO_ATTACHED_LISTENER_FAILED', {
						details: { name: declaration.name, listener: listenerDecl.name },
						cause
					})
			};
		});
		// Listener names are user-controlled keys: a null-prototype record keeps undeclared
		// names (constructor, toString) reading as undefined and '__proto__' a plain entry.
		const attachedListeners: Record<string, ListenerView | undefined> = Object.create(null);
		for (const listener of listeners)
			attachedListeners[listener.declaration.name] = listener.node.view;

		return {
			expose: { attachedListeners: Object.freeze(attachedListeners) },
			setup(setupContext) {
				const target = setupContext.match('first', declaration.injectAt, declaration);
				setupContext.mount(target, declaration);
				setupContext.forEach(target, () => {
					for (const listener of listeners)
						listener.node.launch(
							(listenerContext) =>
								setupListener(listenerContext, listener.declaration),
							listener.escalateAs
						);
				});
			}
		};
	}
};
