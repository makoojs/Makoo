import { coreErrors } from '../error/coreErrors';
import type { MakooError } from '../error/MakooError';
import type { ListenerStatus, MakooListenerDeclaration } from '../listener/types';
import type { InjectionKind, SetupContext } from '../runtime/injection';
import { type MatchHandle, match } from '../runtime/match';
import type { Scope } from '../runtime/scope';
import { checkSelector } from '../runtime/selector';

/**
 * A standalone host listener: the flattened control, status and subscription of one
 * registration. Commands return `void`; outcomes live on `status` / `lastError`.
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
export const listenerKind: InjectionKind<MakooListenerDeclaration, ListenerInjection> = {
	kind: 'listener',
	active: 'bound',
	resolve(declaration) {
		checkSelector('listenAt', declaration.listenAt);
		return declaration;
	},
	expose: () => ({}),
	setup(scope, declaration, context) {
		const handle = setupListener(scope, declaration, context);
		context.internalExpose({ live: () => handle.appearances().length > 0 });
	}
};

/**
 * Seeks the first listener target and binds the event handler; also used by `inject`
 * for attached listeners. Cleanup failures residue-lock the element via `match`.
 */
export function setupListener(
	scope: Scope,
	declaration: MakooListenerDeclaration,
	context: SetupContext
): MatchHandle {
	return match(
		scope,
		declaration.listenAt,
		{
			mode: 'first',
			reinject: declaration.reinject,
			timeout: declaration.timeout,
			detachedCode: 'MAKOO_LISTENER_TARGET_DETACHED',
			name: declaration.name
		},
		context,
		(element, appearance) => bindListener(element, appearance, declaration, context)
	);
}

function bindListener(
	element: Element,
	appearance: Scope,
	declaration: MakooListenerDeclaration,
	context: SetupContext
): void {
	const handler = (event: Event) => {
		const report = (cause: unknown) => {
			const error = coreErrors.create(
				'MAKOO_LISTENER_CALLBACK_FAILED',
				{ name: declaration.name },
				{ cause }
			);
			console.error(error);
			context.diagnostic(error);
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
		throw coreErrors.createRecorded(
			'MAKOO_LISTENER_BIND_FAILED',
			{ name: declaration.name },
			{ cause }
		);
	}
	appearance.onCleanup(() => {
		try {
			element.removeEventListener(declaration.type, handler, {
				capture: declaration.capture
			});
		} catch (cause) {
			throw coreErrors.createRecorded(
				'MAKOO_LISTENER_UNBIND_FAILED',
				{ name: declaration.name },
				{ cause }
			);
		}
	});
}
