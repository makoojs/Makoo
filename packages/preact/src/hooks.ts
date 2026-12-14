import {
	type ChildInjection,
	type ComponentInjection,
	coreErrors,
	type ListenerInjection,
	type ListenerStatus,
	type MountedInjection
} from '@makoojs/core';
import { createContext } from 'preact';
import { useContext, useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { preactErrors } from './error';

export const MakooComponentContext = createContext<MakooComponentContextValue | null>(null);

/** Reactive status view of an attached listener. */
export type PreactAttachedListener = {
	readonly name: string;
	readonly status: ListenerStatus;
};

/** Reactive status and error view of a standalone listener, without its subscription method. */
export type PreactListener = Pick<
	ListenerInjection,
	'kind' | 'name' | 'status' | 'lastError' | 'start' | 'stop' | 'remove'
>;

type MakooComponentContextValue = {
	injection: ComponentInjection | ChildInjection;
	listener: (name: string) => ListenerInjection;
};

/**
 * Returns the current injection's commands, narrowing to `stop` only for an Each Child.
 *
 * @throws `MAKOO_PREACT_HOOK_OUTSIDE_COMPONENT` without a Makoo Preact adapter context.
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
 * @throws `MAKOO_PREACT_HOOK_OUTSIDE_COMPONENT` without a Makoo Preact adapter context.
 */
export function useAttachedListener(name: string): PreactAttachedListener {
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
	const status = useSnapshot(listener.subscribe, () => listener.status);
	return useMemo(() => ({ name, status }), [name, status]);
}

/**
 * Returns a standalone listener with reactive status and lastError and its core commands.
 *
 * The lookup happens on the first call and again only when `name` changes. After removal, the view
 * keeps following that registration: its `start()` throws `MAKOO_INJECTION_REMOVED`.
 *
 * @throws `MAKOO_INJECTION_NOT_FOUND` when no standalone listener has that name at lookup.
 * @throws `MAKOO_PREACT_HOOK_OUTSIDE_COMPONENT` without a Makoo Preact adapter context.
 */
export function useListener(name: string): PreactListener {
	const { listener } = useComponentContext();
	const [resolved, setResolved] = useState(() => ({ name, found: listener(name) }));
	let found = resolved.found;
	if (resolved.name !== name) {
		found = listener(name);
		setResolved({ name, found });
	}
	const status = useSnapshot(found.subscribe, () => found.status);
	const lastError = useSnapshot(found.subscribe, () => found.lastError);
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
		throw preactErrors.createThrowable('MAKOO_PREACT_HOOK_OUTSIDE_COMPONENT');
	}
	return context;
}

function useSnapshot<T>(subscribe: (notify: () => void) => () => void, getSnapshot: () => T): T {
	const value = getSnapshot();
	const [, setValue] = useState(value);
	const latest = useRef(getSnapshot);
	latest.current = getSnapshot;
	useEffect(() => {
		const sync = () => setValue(latest.current());
		const unsubscribe = subscribe(sync);
		sync();
		return unsubscribe;
	}, [subscribe]);
	return value;
}
