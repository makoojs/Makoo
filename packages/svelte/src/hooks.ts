import {
	type ChildInjection,
	type ComponentInjection,
	coreErrors,
	type ListenerInjection,
	type ListenerStatus,
	type MakooError,
	type MountedInjection
} from '@makoojs/core';
import { getContext } from 'svelte';
import { createSubscriber } from 'svelte/reactivity';
import { svelteErrors } from './error';

export const makooContextKey = Symbol('makoo-svelte-context');

/** Reactive status view of an attached listener. */
export type SvelteAttachedListener = {
	readonly name: string;
	readonly status: ListenerStatus;
};

/** Reactive status and error view of a standalone listener, without its subscription method. */
export type SvelteListener = Pick<
	ListenerInjection,
	'kind' | 'name' | 'start' | 'stop' | 'remove'
> & {
	readonly status: ListenerStatus;
	readonly lastError: MakooError | undefined;
};

type MakooComponentContextValue = {
	injection: ComponentInjection | ChildInjection;
	listener: (name: string) => ListenerInjection;
};

/**
 * Returns the current injection's commands, narrowing to `stop` only for an Each Child.
 *
 * @throws `MAKOO_SVELTE_HOOK_OUTSIDE_COMPONENT` without a Makoo Svelte adapter context.
 */
export function useInjection(): MountedInjection {
	const { injection } = useComponentContext();
	return injection.kind === 'component-child'
		? { kind: injection.kind, name: injection.name, stop: injection.stop }
		: {
				kind: injection.kind,
				name: injection.name,
				stop: injection.stop,
				remove: injection.remove
			};
}

/**
 * Returns an attached listener's name and reactive status.
 *
 * Pass a getter such as `() => name` to follow name changes. The listener is looked up again when
 * the name changes; reading a field throws `MAKOO_ATTACHED_LISTENER_NOT_FOUND` if the new name does
 * not exist.
 *
 * @throws `MAKOO_ATTACHED_LISTENER_NOT_FOUND` when the name is missing or called inside a Child.
 * @throws `MAKOO_SVELTE_HOOK_OUTSIDE_COMPONENT` without a Makoo Svelte adapter context.
 */
export function useAttachedListener(name: string | (() => string)): SvelteAttachedListener {
	const { injection } = useComponentContext();
	const current = useCurrentListener(name, (listenerName) => {
		const listener =
			injection.kind === 'component' ? injection.attachedListeners[listenerName] : undefined;
		if (!listener) {
			throw coreErrors.createThrowable('MAKOO_ATTACHED_LISTENER_NOT_FOUND', {
				details: { name: injection.name, listener: listenerName }
			});
		}
		return listener;
	});
	return {
		get name() {
			return current().name;
		},
		get status() {
			const { listener, subscribe } = current();
			subscribe();
			return listener.status;
		}
	};
}

/**
 * Returns a standalone listener with reactive status and lastError and its Core commands.
 *
 * Pass a getter such as `() => name` to follow name changes. The listener is looked up again when
 * the name changes; reading a field throws `MAKOO_INJECTION_NOT_FOUND` if the new name does not
 * exist. After removal, the view keeps following that registration: its `start()` throws
 * `MAKOO_INJECTION_REMOVED`.
 *
 * @throws `MAKOO_INJECTION_NOT_FOUND` when no standalone listener has that name.
 * @throws `MAKOO_SVELTE_HOOK_OUTSIDE_COMPONENT` without a Makoo Svelte adapter context.
 */
export function useListener(name: string | (() => string)): SvelteListener {
	const { listener } = useComponentContext();
	const current = useCurrentListener(name, listener);
	return {
		kind: 'listener',
		get name() {
			return current().name;
		},
		get status() {
			const { listener, subscribe } = current();
			subscribe();
			return listener.status;
		},
		get lastError() {
			const { listener, subscribe } = current();
			subscribe();
			return listener.lastError;
		},
		get start() {
			return current().listener.start;
		},
		get stop() {
			return current().listener.stop;
		},
		get remove() {
			return current().listener.remove;
		}
	};
}

function useCurrentListener<T extends Pick<ListenerInjection, 'subscribe'>>(
	name: string | (() => string),
	lookup: (name: string) => T
): () => {
	name: string;
	listener: T;
	subscribe: () => void;
} {
	const initialName = typeof name === 'string' ? name : name();
	const initialListener = lookup(initialName);
	let currentName = initialName;
	let currentListener = initialListener;
	let subscribe = createSubscriber((update) => initialListener.subscribe(update));

	return () => {
		const nextName = typeof name === 'string' ? name : name();
		if (nextName !== currentName) {
			const nextListener = lookup(nextName);
			const nextSubscribe = createSubscriber((update) => nextListener.subscribe(update));
			currentName = nextName;
			currentListener = nextListener;
			subscribe = nextSubscribe;
		}
		return { name: currentName, listener: currentListener, subscribe };
	};
}

function useComponentContext(): MakooComponentContextValue {
	const context = getContext<MakooComponentContextValue | undefined>(makooContextKey);
	if (context === undefined) {
		throw svelteErrors.createThrowable('MAKOO_SVELTE_HOOK_OUTSIDE_COMPONENT');
	}
	return context;
}
