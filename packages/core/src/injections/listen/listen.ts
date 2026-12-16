import { coreErrors } from '../../error/coreErrors';
import type { MakooError } from '../../error/MakooError';
import type { InjectionKind, SetupContext } from '../../runtime/injection';
import { checkSelector } from '../../runtime/selector';
import type { ListenerDeclaration } from './declaration';

/**
 * The availability of a host listener.
 *
 * - `idle`: not started yet, or stopped. A standalone listener's `start()` (including the one
 *   `apply` issues) leaves it here while a removed injection with the same name is still tearing
 *   down; it starts once that one settles.
 * - `waiting`: looking for the listener target, or waiting for the previous binding's leave
 *   teardown to settle.
 * - `bound`: the event listener is attached to the target.
 * - `stopping`: ending, and its cleanup has not settled yet. For a standalone listener that has
 *   not been removed or disposed, a `start()` issued now runs once the cleanup settles.
 * - `failed`: the last run ended in an execution failure or a cleanup failure; see
 *   `lastError`. A standalone listener may start again after a cleanup failure; the
 *   affected element stays residue-locked.
 */
export type ListenerStatus = 'idle' | 'waiting' | 'bound' | 'stopping' | 'failed';

/**
 * A standalone host listener: the flattened control, status and subscription of one
 * registration. `start`, `stop` and `remove` return `void`; outcomes live on `status` /
 * `lastError`.
 */
export type ListenerInjection = {
	readonly kind: 'listener';
	readonly name: string;
	readonly status: ListenerStatus;
	readonly lastError: MakooError | undefined;
	start(): void;
	stop(): void;
	remove(): void;
	subscribe(fn: () => void): () => void;
};

/** The `listen` injection kind: `first`-mode match + an event binding per appearance. */
export const listenerKind: InjectionKind<ListenerDeclaration, ListenerInjection> = {
	kind: 'listener',
	active: 'bound',
	resolve(declaration) {
		checkSelector('listenAt', declaration.listenAt);
		return declaration;
	},
	create: (declaration) => ({
		expose: {},
		setup: (setupContext) => setupListener(setupContext, declaration)
	})
};

/**
 * Seeks the first listener target and binds the event handler; also used by `inject`
 * for attached listeners.
 */
export function setupListener(setupContext: SetupContext, declaration: ListenerDeclaration): void {
	const target = setupContext.match('first', declaration.listenAt, declaration);
	setupContext.forEach(target, (element) => bindListener(element, declaration, setupContext));
}

function bindListener(
	element: Element,
	declaration: ListenerDeclaration,
	setupContext: SetupContext
): void {
	const handler = (event: Event) => {
		const report = (cause: unknown) => {
			const error = coreErrors.create('MAKOO_LISTENER_CALLBACK_FAILED', {
				details: { name: declaration.name },
				cause
			});
			console.error(error);
			setupContext.diagnostic(error);
		};
		try {
			const result = declaration.callback.call(element, event);
			if (result !== undefined) void Promise.resolve(result).catch(report);
		} catch (cause) {
			report(cause);
		}
	};
	try {
		element.addEventListener(declaration.type, handler, { capture: declaration.capture });
	} catch (cause) {
		throw coreErrors.createRecorded('MAKOO_LISTENER_BIND_FAILED', {
			details: { name: declaration.name },
			cause
		});
	}
	setupContext.onCleanup(() => {
		try {
			element.removeEventListener(declaration.type, handler, {
				capture: declaration.capture
			});
		} catch (cause) {
			throw coreErrors.createRecorded('MAKOO_LISTENER_UNBIND_FAILED', {
				details: { name: declaration.name },
				cause
			});
		}
	});
}
