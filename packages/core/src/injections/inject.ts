import type { MountAdapter } from '../adapter/types';
import { checkListeners } from '../component/declaration';
import type { ComponentStatus, MakooComponentDeclaration } from '../component/types';
import { coreErrors } from '../error/coreErrors';
import type { MakooError } from '../error/MakooError';
import type { ListenerStatus, MakooListenerDeclaration } from '../listener/types';
import { createStateNotifier, type InjectionKind, type SetupContext } from '../runtime/injection';
import { type Appearance, type MatchHandle, match } from '../runtime/match';
import type { Scope } from '../runtime/scope';
import { checkSelector } from '../runtime/selector';
import { setupListener } from './listen';
import { mount } from './mount';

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

type AttachedListenerController = {
	readonly name: string;
	readonly view: ListenerView;
	start(
		appearance: Appearance,
		context: SetupContext,
		escalate: (failure: {
			error: MakooError | undefined;
			cleanupErrors: readonly unknown[];
		}) => void
	): void;
	deliver(diagnostic: (error: MakooError) => void): void;
};

type ResolvedComponent = {
	readonly declaration: MakooComponentDeclaration;
	readonly attached: readonly AttachedListenerController[];
};

/** The `inject` injection kind: `first`-mode match + shared `mount` + attached listeners. */
export const componentKind: InjectionKind<
	MakooComponentDeclaration,
	ComponentInjection,
	ResolvedComponent
> = {
	kind: 'component',
	active: 'mounted',
	resolve(declaration, getAdapter) {
		checkSelector('injectAt', declaration.injectAt);
		getAdapter(declaration.adapter);
		checkListeners(declaration);
		declaration.listeners?.forEach((listener, index) => {
			checkSelector(`listeners[${index}].listenAt`, listener.listenAt);
		});
		return {
			declaration,
			attached: Object.freeze(
				(declaration.listeners ?? []).map((listener) =>
					createAttachedController(listener, declaration)
				)
			)
		};
	},
	extend(resolved) {
		const attachedListeners: Record<string, ListenerView | undefined> = {};
		for (const controller of resolved.attached) {
			attachedListeners[controller.name] = controller.view;
		}
		return { attachedListeners: Object.freeze(attachedListeners) };
	},
	setup(scope, resolved, context, injection) {
		const { declaration, attached: controllers } = resolved;
		const adapter: MountAdapter = context.adapter(declaration.adapter);
		const pending = new Map<
			Element,
			{ error: MakooError | undefined; cleanupErrors: unknown[] }
		>();

		const handle = match(
			scope,
			declaration.injectAt,
			{
				mode: 'first',
				reinject: declaration.reinject,
				timeout: declaration.timeout,
				detachedCode: 'MAKOO_MOUNT_TARGET_DETACHED',
				name: declaration.name,
				ended: (element, outcome) => {
					const failure = pending.get(element);
					if (!failure) return;
					pending.delete(element);
					scope.addCleanupErrors(failure.cleanupErrors);
					if (
						!scope.isEnded &&
						outcome.error === undefined &&
						outcome.cleanupErrors.length === 0
					) {
						scope.fail(failure.error);
					}
				}
			},
			context,
			(element, appearance) => {
				mount(element, appearance, {
					adapter,
					component: declaration.component,
					injection,
					listener: (name) => context.listener(name),
					name: declaration.name,
					observer: context.observer,
					props: declaration.props
				});
				for (const controller of controllers) {
					if (appearance.isEnded) return;
					controller.start(appearance, context, (failure) => {
						const previous = pending.get(element);
						const merged = {
							error:
								previous && previous.error !== undefined
									? previous.error
									: failure.error,
							cleanupErrors: previous
								? [...previous.cleanupErrors, ...failure.cleanupErrors]
								: [...failure.cleanupErrors]
						};
						pending.set(element, merged);
						if (!appearance.isEnded) appearance.fail(merged.error);
					});
				}
			}
		);

		context.expose({
			live: () => handle.appearances().length > 0,
			deliver: () => {
				for (const controller of controllers) controller.deliver(context.diagnostic);
			}
		});
	}
};

function createAttachedController(
	listenerDecl: Omit<MakooListenerDeclaration, 'reinject'>,
	options: Pick<MakooComponentDeclaration, 'name' | 'reinject'>
): AttachedListenerController {
	// An attached listener inherits the component's reinject.
	const declaration: MakooListenerDeclaration = { ...listenerDecl, reinject: options.reinject };
	let currentScope: Scope | undefined;
	let currentHandle: MatchHandle | undefined;
	let lastError: MakooError | undefined;

	const deriveStatus = (): ListenerStatus => {
		if (currentScope && !currentScope.isEnded) {
			return currentHandle?.appearances().length ? 'bound' : 'waiting';
		}
		const outcome = currentScope?.outcome;
		if (outcome && (outcome.error !== undefined || outcome.cleanupErrors.length > 0)) {
			return 'failed';
		}
		return 'idle';
	};
	const notifier = createStateNotifier(
		`"${options.name}" listener "${declaration.name}"`,
		() => ({ status: deriveStatus(), lastError })
	);
	const view: ListenerView = Object.freeze({
		get status() {
			return deriveStatus();
		},
		get lastError() {
			return lastError;
		},
		subscribe: notifier.subscribe
	});

	return {
		name: declaration.name,
		view,
		start(appearance, context, escalate) {
			const residueLocks = context.getLocks(declaration.name);
			const listenerContext: SetupContext = {
				...context,
				isLocked: residueLocks.isLocked,
				lock: residueLocks.lock,
				expose: () => {}
			};
			lastError = undefined;
			currentHandle = undefined;
			currentScope = appearance.spawn({
				// Isolated and escalated by hand: scope-level escalate would merge the listener's
				// cleanup errors into the mount appearance and residue-lock the mount host.
				supervision: 'isolate',
				setup: (scope) => {
					currentScope = scope;
					currentHandle = setupListener(scope, declaration, listenerContext);
				},
				ended: (outcome) => {
					const hasErrors =
						outcome.error !== undefined || outcome.cleanupErrors.length > 0;
					if (hasErrors) {
						lastError = (outcome.error ?? outcome.cleanupErrors[0]) as MakooError;
						const error =
							outcome.error === undefined
								? undefined
								: coreErrors.createRecorded(
										'MAKOO_ATTACHED_LISTENER_FAILED',
										{ name: options.name, listener: declaration.name },
										{ cause: outcome.error }
									);
						escalate({ error, cleanupErrors: outcome.cleanupErrors });
					}
					context.changed();
				}
			});
			context.changed();
		},
		deliver(diagnostic) {
			notifier.deliver(diagnostic);
		}
	};
}
