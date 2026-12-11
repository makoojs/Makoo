import type { AdapterMountParams, MountAdapter } from '../adapter/types';
import { coreErrors } from '../error/coreErrors';
import { isMakooError, type MakooError } from '../error/MakooError';
import type { MountTarget } from '../runtime/injection';
import type { DOMObserver } from '../runtime/observer';
import type { ListenerInjection } from './listen/listen';

const UNMOUNT_TIMEOUT = 5000;

export type MountOptions = {
	readonly adapter: MountAdapter;
	readonly component: unknown;
	/** Reports an unmount rejection that arrives after the timeout already settled it. */
	readonly diagnostic: (error: MakooError) => void;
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
	const { appearance, name } = target;
	const { element, scope } = appearance;
	// Only component kinds mount; their public object is a ComponentInjection or ChildInjection
	const injection = target.injection as AdapterMountParams['injection'];
	const { adapter, component, diagnostic, listener, observer, props } = options;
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
		handle = adapter.mount({ component, injection, props, container, listener });
	} catch (cause) {
		const adapterCleanup =
			isMakooError(cause) && cause.code === 'MAKOO_MOUNT_CLEANUP_FAILED' ? cause : undefined;
		if (adapterCleanup?.errors) scope.addCleanupErrors(adapterCleanup.errors);
		throw coreErrors.createRecorded('MAKOO_MOUNT_FAILED', {
			details: { name },
			cause: adapterCleanup ? adapterCleanup.cause : cause
		});
	}

	scope.onCleanup(async () => {
		let unmounting: Promise<void>;
		let timer: ReturnType<typeof setTimeout> | undefined;
		let isTimedOut = false;
		try {
			unmounting = adapter.unmount(handle);
			await Promise.race([
				unmounting,
				new Promise<void>((resolve) => {
					timer = setTimeout(() => {
						isTimedOut = true;
						resolve();
					}, UNMOUNT_TIMEOUT);
				})
			]);
		} catch (cause) {
			throw coreErrors.createRecorded('MAKOO_UNMOUNT_FAILED', { details: { name }, cause });
		} finally {
			clearTimeout(timer);
		}
		if (!isTimedOut) return;
		// Settled by the timeout: a late resolve is ignored, a late rejection is only reported.
		unmounting.catch((cause) => {
			const error = coreErrors.createRecorded('MAKOO_UNMOUNT_FAILED', {
				details: { name },
				cause
			});
			console.error(error);
			diagnostic(error);
		});
		throw coreErrors.createRecorded('MAKOO_UNMOUNT_FAILED', {
			details: { name, timeout: UNMOUNT_TIMEOUT }
		});
	});

	if (
		!scope.isEnded &&
		(!element.isConnected || !container.isConnected || !element.contains(container))
	) {
		appearance.leave();
	}
}
