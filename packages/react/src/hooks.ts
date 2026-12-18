import {
	type ChildInjection,
	type ComponentInjection,
	coreErrors,
	type ListenerInjection,
	type ListenerStatus,
	type MountedInjection
} from '@makoojs/core';
import { createContext, useContext, useMemo, useState, useSyncExternalStore } from 'react';
import { reactErrors } from './error';

type MakooComponentContextValue = {
	injection: ComponentInjection | ChildInjection;
	listener: (name: string) => ListenerInjection;
};

export const MakooComponentContext = createContext<MakooComponentContextValue | null>(null);

/** Reactive status view of an attached listener. */
export type ReactAttachedListener = {
	readonly name: string;
	readonly status: ListenerStatus;
};

/** Reactive status and error view of a standalone listener, without its subscription method. */
export type ReactListener = Pick<
	ListenerInjection,
	'kind' | 'name' | 'status' | 'lastError' | 'start' | 'stop' | 'remove'
>;

/**
 * Returns the current injection's commands, narrowing to `stop` only for an Each Child.
 *
 * @throws `MAKOO_REACT_HOOK_OUTSIDE_COMPONENT` without a Makoo React adapter context.
 */
export function useInjection(): MountedInjection {
	const { injection } = useComponentContext();
	return useMemo(
		() =>
			injection.kind === 'component-child'
				? { kind: injection.kind, name: injection.name, stop: injection.stop }
				: {
						kind: injection.kind,
						name: injection.name,
						stop: injection.stop,
						remove: injection.remove
					},
		[injection]
	);
}

/**
 * Returns an attached listener's name and reactive status.
 *
 * @throws `MAKOO_ATTACHED_LISTENER_NOT_FOUND` when the name is missing or called inside a Child.
 * @throws `MAKOO_REACT_HOOK_OUTSIDE_COMPONENT` without a Makoo React adapter context.
 */
export function useAttachedListener(name: string): ReactAttachedListener {
	const { injection } = useComponentContext();
	const listener = injection.kind === 'component' ? injection.attachedListeners[name] : undefined;
	if (!listener) {
		throw coreErrors.createThrowable('MAKOO_ATTACHED_LISTENER_NOT_FOUND', {
			details: {
				name: injection.name,
				listener: name
			}
		});
	}
	const status = useSyncExternalStore(
		listener.subscribe,
		() => listener.status,
		() => listener.status
	);
	return useMemo(() => ({ name, status }), [name, status]);
}

/**
 * Returns a standalone listener with reactive status and lastError and its core commands.
 *
 * The lookup happens on the first call and again only when `name` changes. After removal, the view
 * keeps following that registration: its `start()` throws `MAKOO_INJECTION_REMOVED`.
 *
 * @throws `MAKOO_INJECTION_NOT_FOUND` when no standalone listener has that name at lookup.
 * @throws `MAKOO_REACT_HOOK_OUTSIDE_COMPONENT` without a Makoo React adapter context.
 */
export function useListener(name: string): ReactListener {
	const { listener } = useComponentContext();
	const [resolved, setResolved] = useState(() => ({ name, found: listener(name) }));
	let found = resolved.found;
	if (resolved.name !== name) {
		found = listener(name);
		setResolved({ name, found });
	}
	const status = useSyncExternalStore(
		found.subscribe,
		() => found.status,
		() => found.status
	);
	const lastError = useSyncExternalStore(
		found.subscribe,
		() => found.lastError,
		() => found.lastError
	);
	return useMemo(
		() => ({
			kind: found.kind,
			name: found.name,
			status,
			lastError,
			start: found.start,
			stop: found.stop,
			remove: found.remove
		}),
		[found, status, lastError]
	);
}

function useComponentContext(): MakooComponentContextValue {
	const context = useContext(MakooComponentContext);
	if (!context) {
		throw reactErrors.createThrowable('MAKOO_REACT_HOOK_OUTSIDE_COMPONENT');
	}
	return context;
}
