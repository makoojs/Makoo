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
 * Shared component mount setup for `inject` and `injectEach`: creates the exclusive
 * component container, excludes it from self-matching, watches for host-side container
 * removal, calls `adapter.mount`, and registers unmount before container removal.
 */
export function mount(target: MountTarget, options: MountOptions): void {
	const { appearance, element, name } = target;
	// Only component kinds mount; their public object is a ComponentInjection or ChildInjection
	const injection = target.injection as AdapterMountParams['injection'];
	const { adapter, component, listener, observer, props } = options;
	const container = document.createElement('div');
	element.append(container);
	appearance.exclude(container);

	const watchAbort = new AbortController();
	appearance.onCleanup(() => watchAbort.abort());
	appearance.onCleanup(() => {
		try {
			container.remove();
		} catch (cause) {
			throw coreErrors.createRecorded('MAKOO_CONTAINER_REMOVE_FAILED', { name }, { cause });
		}
	});

	observer.subscribe(() => {
		if (appearance.isEnded) return;
		if (!container.isConnected || !element.contains(container)) appearance.leave();
	}, watchAbort.signal);

	let handle: unknown;
	try {
		handle = adapter.mount({ component, injection, props, container, listener });
	} catch (cause) {
		const adapterCleanup =
			isMakooError(cause) && cause.code === 'MAKOO_MOUNT_CLEANUP_FAILED' ? cause : undefined;
		if (adapterCleanup?.errors) appearance.addCleanupErrors(adapterCleanup.errors);
		throw coreErrors.createRecorded(
			'MAKOO_MOUNT_FAILED',
			{ name },
			{ cause: adapterCleanup ? adapterCleanup.cause : cause }
		);
	}

	appearance.onCleanup(() => {
		try {
			adapter.unmount(handle);
		} catch (cause) {
			throw coreErrors.createRecorded('MAKOO_UNMOUNT_FAILED', { name }, { cause });
		}
	});

	if (
		!appearance.isEnded &&
		(!element.isConnected || !container.isConnected || !element.contains(container))
	) {
		appearance.leave();
	}
}
