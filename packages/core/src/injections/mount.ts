import type { AdapterMountParams, MountAdapter } from '../adapter/types';
import { coreErrors } from '../error/coreErrors';
import { isMakooError } from '../error/MakooError';
import type { MountTarget } from '../runtime/injection';
import type { DOMObserver } from '../runtime/observer';
import type { ListenerInjection } from './listen/listen';

export type MountOptions = {
	readonly adapter: MountAdapter;
	readonly component: unknown;
	readonly listener: (name: string) => ListenerInjection;
	readonly observer: DOMObserver;
	readonly props: unknown;
};

/**
 * Shared component mount step for `inject` and `injectEach`: creates the exclusive component
 * container, excludes it from self-matching, watches for host-side container removal or
 * relocation, awaits `adapter.mount`, and on success registers unmount after container removal so
 * unmount runs first. A mount failure skips unmount, records `MAKOO_MOUNT_FAILED`, and merges any
 * adapter-reported `MAKOO_MOUNT_CLEANUP_FAILED` errors onto the scope.
 */
export async function mount(target: MountTarget, options: MountOptions): Promise<void> {
	const { appearance, name } = target;
	const { element, scope } = appearance;
	// Only component kinds mount; their public object is a ComponentInjection or ChildInjection
	const injection = target.injection as AdapterMountParams['injection'];
	const { adapter, component, listener, observer, props } = options;
	const container = document.createElement('div');
	element.append(container);
	appearance.exclude(container);

	const watchAbort = new AbortController();
	scope.onCleanup(() => watchAbort.abort());
	scope.onCleanup(() => {
		try {
			container.remove();
		} catch (cause) {
			throw coreErrors.createRecorded('MAKOO_CONTAINER_REMOVE_FAILED', {
				details: { name },
				cause
			});
		}
	});

	observer.subscribe(() => {
		if (scope.isEnded) return;
		if (!container.isConnected || !element.contains(container)) appearance.leave();
	}, watchAbort.signal);

	let handle: unknown;
	try {
		handle = await adapter.mount({ component, injection, props, container, listener });
	} catch (cause) {
		const adapterCleanup =
			isMakooError(cause) && cause.code === 'MAKOO_MOUNT_CLEANUP_FAILED' ? cause : undefined;
		if (adapterCleanup?.errors) scope.addCleanupErrors(adapterCleanup.errors);
		throw coreErrors.createRecorded('MAKOO_MOUNT_FAILED', {
			details: { name },
			cause: adapterCleanup ? adapterCleanup.cause : cause
		});
	}

	// Teardown waits for this step before running cleanups, so unmount is registered in time and runs first
	scope.onCleanup(async () => {
		try {
			await adapter.unmount(handle);
		} catch (cause) {
			throw coreErrors.createRecorded('MAKOO_UNMOUNT_FAILED', { details: { name }, cause });
		}
	});
}
