import { checkListeners } from '../component/declaration';
import type { ComponentStatus, MakooComponentDeclaration } from '../component/types';
import { coreErrors } from '../error/coreErrors';
import type { MakooError } from '../error/MakooError';
import type { ListenerStatus, MakooListenerDeclaration } from '../listener/types';
import type { InjectionKind } from '../runtime/injection';
import { checkSelector } from '../runtime/selector';
import { setupListener } from './listen';

/**
 * A top-level component injection: flattened control, status, subscription, and read-only
 * views of its attached listeners. Commands return `void`; outcomes live on `status` / `lastError`.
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

/** The `inject` injection kind: `first`-mode match + shared `mount` + attached listeners. */
export const componentKind: InjectionKind<MakooComponentDeclaration, ComponentInjection> = {
	kind: 'component',
	active: 'mounted',
	resolve(declaration, checkAdapter) {
		checkSelector('injectAt', declaration.injectAt);
		checkAdapter(declaration.adapter);
		checkListeners(declaration);
		declaration.listeners?.forEach((listener, index) => {
			checkSelector(`listeners[${index}].listenAt`, listener.listenAt);
		});
		return declaration;
	},
	create(declaration, injectionContext) {
		const listeners = (declaration.listeners ?? []).map((listener) => {
			// An attached listener inherits the component's reinject.
			const listenerDecl: MakooListenerDeclaration = {
				...listener,
				reinject: declaration.reinject
			};
			return {
				declaration: listenerDecl,
				node: injectionContext.stateNode({ name: listenerDecl.name, active: 'bound' }),
				escalateAs: (cause: unknown) =>
					coreErrors.createRecorded(
						'MAKOO_ATTACHED_LISTENER_FAILED',
						{ name: declaration.name, listener: listenerDecl.name },
						{ cause }
					)
			};
		});
		const attachedListeners: Record<string, ListenerView | undefined> = {};
		for (const listener of listeners)
			attachedListeners[listener.declaration.name] = listener.node.view;

		return {
			expose: { attachedListeners: Object.freeze(attachedListeners) },
			setup(setupContext) {
				setupContext.match('first', declaration.injectAt, declaration, () => {
					setupContext.mount(declaration);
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
