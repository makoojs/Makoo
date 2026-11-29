import type {
	ChildCommand,
	ChildInjection,
	ComponentInjection,
	ComponentStatus,
	ListenerInjection,
	ListenerStatus,
	MakooError
} from '@makoojs/core';
import {
	computed,
	getCurrentScope,
	hasInjectionContext,
	type InjectionKey,
	inject,
	onScopeDispose,
	type Ref,
	shallowRef
} from 'vue';
import { vueErrors } from './error';

export type VueComponentContext = {
	readonly injection: ComponentInjection | ChildInjection;
	readonly listener: (name: string) => ListenerInjection;
	/** Releases of subscriptions still held by this app; drained if mount fails. */
	readonly subscriptions: Set<() => void>;
};

export const componentContextKey: InjectionKey<VueComponentContext> = Symbol('makoo-component');

export function isChildInjection(
	injection: ComponentInjection | ChildInjection
): injection is ChildInjection {
	return 'command' in injection;
}

export function injectionName(injection: ComponentInjection | ChildInjection): string {
	return isChildInjection(injection) ? injection.command.name : injection.name;
}

type VueComponentControls =
	| Pick<ComponentInjection, 'name' | 'remove' | 'start' | 'stop'>
	| ChildCommand;

/**
 * The current component's command, plus reactive status refs.
 * Inside a Child Injection the command is a {@link ChildCommand}: `stop` only, no `start`/`remove`.
 */
export type VueMakooComponent = VueComponentControls & {
	/** The error that ended the last execution; not reactive. */
	readonly lastError: MakooError | undefined;
	/** The component status. */
	readonly status: Readonly<Ref<ComponentStatus>>;
	/**
	 * Returns the status of an attached listener.
	 *
	 * @throws {@link MakooError} `MAKOO_VUE_LISTENER_NOT_FOUND` when the component has no listener with that name.
	 */
	attachedListener(name: string): Readonly<Ref<ListenerStatus>>;
	/**
	 * Looks up a standalone listener in the same Core Instance and tracks its status until the
	 * calling scope is disposed. Repeated calls for the same listener share one status ref.
	 *
	 * The commands are those of `core.listener(name)`; `status` is reactive, `lastError` (the
	 * latest execution or cleanup failure) is read live and is not reactive.
	 *
	 * @throws {@link MakooError} `INJECTION_NOT_FOUND` when no standalone listener has that name.
	 */
	listener(name: string): VueStandaloneListener;
};

type VueStandaloneListener = Pick<
	ListenerInjection,
	'lastError' | 'name' | 'remove' | 'start' | 'stop'
> & {
	/** The listener status. */
	readonly status: Readonly<Ref<ListenerStatus>>;
};

type StandaloneSubscription = {
	injection: ListenerInjection;
	snapshotRef: Ref<ListenerStatus>;
	statusRef: Readonly<Ref<ListenerStatus>>;
	release: () => void;
};

/**
 * Returns the controls and status of the Makoo component this Vue component belongs to.
 * Subscriptions end when the calling scope is disposed.
 *
 * @throws {@link MakooError} `VUE_HOOK_OUTSIDE_COMPONENT` when there is no injection context from
 * an app mounted by the Vue adapter, such as in an event handler or timer, or
 * `VUE_HOOK_OUTSIDE_SCOPE` when that context exists but there is no active effect scope.
 */
export function useMakooComponent(): VueMakooComponent {
	const context = hasInjectionContext() ? inject(componentContextKey, null) : null;
	if (!context) {
		throw vueErrors.createThrowable('MAKOO_VUE_HOOK_OUTSIDE_COMPONENT');
	}
	if (!getCurrentScope()) {
		throw vueErrors.createThrowable('MAKOO_VUE_HOOK_OUTSIDE_SCOPE');
	}
	const { injection } = context;
	const isChild = isChildInjection(injection);
	const componentName = injectionName(injection);
	const componentStatus = isChild
		? subscribeSnapshot(
				() => injection.statusHandle.getSnapshot(),
				(fn) => injection.statusHandle.subscribe(fn),
				context.subscriptions
			)
		: subscribeSnapshot(
				() => injection.status,
				(fn) => injection.subscribe(fn),
				context.subscriptions
			);
	const attached: [string, Readonly<Ref<ListenerStatus>>][] = isChild
		? []
		: Object.entries(injection.attachedListeners).flatMap(([name, view]) =>
				view
					? [
							[
								name,
								subscribeSnapshot(
									() => view.status,
									(fn) => view.subscribe(fn),
									context.subscriptions
								)
							]
						]
					: []
			);
	const listeners = new Map(attached);
	const standaloneListeners = new Map<string, StandaloneSubscription>();
	onScopeDispose(() => {
		for (const entry of [...standaloneListeners.values()]) entry.release();
	});
	const controls: VueComponentControls = isChild
		? { name: injection.command.name, stop: injection.command.stop }
		: {
				name: injection.name,
				start: injection.start,
				stop: injection.stop,
				remove: injection.remove
			};
	return {
		...controls,
		status: componentStatus,
		get lastError() {
			return isChild ? injection.statusHandle.lastError : injection.lastError;
		},
		attachedListener(name) {
			const listener = listeners.get(name);
			if (!listener)
				throw vueErrors.createThrowable('MAKOO_VUE_LISTENER_NOT_FOUND', {
					name,
					injection: componentName
				});
			return listener;
		},
		listener(name) {
			const found = context.listener(name);
			return {
				name: found.name,
				start: found.start,
				stop: found.stop,
				remove: found.remove,
				status: subscribeStandalone(
					name,
					found,
					standaloneListeners,
					context.subscriptions
				),
				get lastError() {
					return found.lastError;
				}
			};
		}
	};
}

function subscribeStandalone(
	name: string,
	injection: ListenerInjection,
	standaloneListeners: Map<string, StandaloneSubscription>,
	subscriptions: Set<() => void>
): Readonly<Ref<ListenerStatus>> {
	const current = standaloneListeners.get(name);
	if (current && current.injection === injection) return current.statusRef;

	let snapshotRef: Ref<ListenerStatus>;
	let statusRef: Readonly<Ref<ListenerStatus>>;
	if (current) {
		current.release();
		snapshotRef = current.snapshotRef;
		statusRef = current.statusRef;
		snapshotRef.value = injection.status;
	} else {
		snapshotRef = shallowRef(injection.status);
		statusRef = computed(() => snapshotRef.value);
	}

	let released = false;
	const unsubscribe = injection.subscribe(() => {
		if (!released) snapshotRef.value = injection.status;
	});
	const release = () => {
		if (released) return;
		released = true;
		// delete from subscriptions and standaloneListeners
		subscriptions.delete(release);
		unsubscribe();
		const active = standaloneListeners.get(name);
		if (active && active.release === release) standaloneListeners.delete(name);
	};
	subscriptions.add(release);
	standaloneListeners.set(name, { injection, snapshotRef, statusRef, release });
	return statusRef;
}

/** Tracks a snapshot and its subscription in a readonly ref until the current scope ends. */
function subscribeSnapshot<T>(
	getSnapshot: () => T,
	subscribe: (fn: () => void) => () => void,
	subscriptions: Set<() => void>
): Readonly<Ref<Readonly<T>>> {
	const snapshotRef = shallowRef(getSnapshot());
	let released = false;
	const unsubscribe = subscribe(() => {
		if (!released) snapshotRef.value = getSnapshot();
	});
	const release = () => {
		if (released) return;
		released = true;
		subscriptions.delete(release);
		unsubscribe();
	};
	subscriptions.add(release);
	onScopeDispose(release);
	return computed(() => snapshotRef.value);
}
