import type { AdapterMountParams, MountAdapter } from '../adapter/types';
import { coreErrors } from '../error/coreErrors';
import { isMakooError } from '../error/MakooError';
import type { Appearance } from '../runtime/match';
import type { DOMObserver } from '../runtime/observer';
import type { ListenerInjection } from './listen';

export type MountOptions = {
	readonly adapter: MountAdapter;
	readonly component: unknown;
	readonly injection: AdapterMountParams['injection'];
	readonly listener: (name: string) => ListenerInjection;
	readonly name: string;
	readonly observer: DOMObserver;
	readonly props: unknown;
};

/**
 * Shared component mount setup for `inject` and `injectEach`: creates the exclusive
 * component container, excludes it from self-matching, watches for host-side container
 * removal, calls `adapter.mount`, and registers unmount before container removal.
 */
export function mount(element: Element, appearance: Appearance, options: MountOptions): void {
	const { adapter, component, injection, listener, name, observer, props } = options;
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
