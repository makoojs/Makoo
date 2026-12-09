import {
	type ChildInjection,
	type ComponentInjection,
	coreErrors,
	type ListenerInjection,
	type ListenerStatus,
	type MakooError,
	type MountedInjection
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

/** Context supplied by the Vue adapter to composables. */
export type VueComponentContext = {
	readonly injection: ComponentInjection | ChildInjection;
	readonly listener: (name: string) => ListenerInjection;
	readonly subscriptions: Set<() => void>;
};

export const componentContextKey: InjectionKey<VueComponentContext> = Symbol('makoo-component');

/** Reactive status view of an attached listener. */
export type VueAttachedListener = {
	readonly name: string;
	readonly status: Readonly<Ref<ListenerStatus>>;
};

/** Reactive status and error refs, with the standalone listener's commands. */
export type VueListener = Pick<ListenerInjection, 'kind' | 'name' | 'remove' | 'start' | 'stop'> & {
	readonly status: Readonly<Ref<ListenerStatus>>;
	readonly lastError: Readonly<Ref<MakooError | undefined>>;
};

/**
 * Returns the current injection's commands, narrowing to `stop` only for an Each Child.
 *
 * @throws `MAKOO_VUE_HOOK_OUTSIDE_COMPONENT` without a Makoo Vue adapter context.
 */
export function useInjection(): MountedInjection {
	const { injection } = getHookContext();
	if (injection.kind === 'component-child') {
		return { kind: injection.kind, name: injection.name, stop: injection.stop };
	}
	return {
		kind: injection.kind,
		name: injection.name,
		stop: injection.stop,
		remove: injection.remove
	};
}

/**
 * Returns an attached listener's name and reactive status.
 *
 * @throws `MAKOO_ATTACHED_LISTENER_NOT_FOUND` when the name is missing or called inside a Child.
 * @throws `MAKOO_VUE_HOOK_OUTSIDE_COMPONENT` without a Makoo Vue adapter context.
 * @throws `MAKOO_VUE_HOOK_OUTSIDE_SCOPE` without an active effect scope.
 */
export function useAttachedListener(name: string): VueAttachedListener {
	const context = getHookContext();
	if (!getCurrentScope()) throw vueErrors.createThrowable('MAKOO_VUE_HOOK_OUTSIDE_SCOPE');
	const injection = context.injection;
	const listener = injection.kind === 'component' ? injection.attachedListeners[name] : undefined;
	if (!listener) {
		throw coreErrors.createThrowable('MAKOO_ATTACHED_LISTENER_NOT_FOUND', {
			details: {
				name: injection.name,
				listener: name
			}
		});
	}
	const statusSnapshot = shallowRef(listener.status);
	subscribeInScope(listener, context, () => {
		statusSnapshot.value = listener.status;
	});
	return { name, status: computed(() => statusSnapshot.value) };
}

/**
 * Returns a standalone listener with reactive status and last-error refs and core commands.
 *
 * @throws `MAKOO_INJECTION_NOT_FOUND` when no standalone listener has that name.
 * @throws `MAKOO_VUE_HOOK_OUTSIDE_COMPONENT` without a Makoo Vue adapter context.
 * @throws `MAKOO_VUE_HOOK_OUTSIDE_SCOPE` without an active effect scope.
 */
export function useListener(name: string): VueListener {
	const context = getHookContext();
	if (!getCurrentScope()) throw vueErrors.createThrowable('MAKOO_VUE_HOOK_OUTSIDE_SCOPE');
	const listener = context.listener(name);
	const statusSnapshot = shallowRef(listener.status);
	const errorSnapshot = shallowRef(listener.lastError);
	subscribeInScope(listener, context, () => {
		statusSnapshot.value = listener.status;
		errorSnapshot.value = listener.lastError;
	});
	return {
		kind: listener.kind,
		name: listener.name,
		status: computed(() => statusSnapshot.value),
		lastError: computed(() => errorSnapshot.value),
		start: listener.start,
		stop: listener.stop,
		remove: listener.remove
	};
}

function subscribeInScope(
	source: { subscribe(listener: () => void): () => void },
	context: VueComponentContext,
	sync: () => void
): void {
	let released = false;
	const unsubscribe = source.subscribe(() => {
		if (released) return;
		sync();
	});
	const release = () => {
		if (released) return;
		released = true;
		context.subscriptions.delete(release);
		unsubscribe();
	};
	context.subscriptions.add(release);
	onScopeDispose(release);
}

function getHookContext(): VueComponentContext {
	const context = hasInjectionContext() ? inject(componentContextKey, null) : null;
	if (!context) throw vueErrors.createThrowable('MAKOO_VUE_HOOK_OUTSIDE_COMPONENT');
	return context;
}
