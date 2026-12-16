import { coreErrors, type MountAdapter } from '@makoojs/core';
import { Component, type ComponentType, h, render, type VNode } from 'preact';
import { MakooComponentContext } from './hooks';

/** First error raised while the adapter mounts or unmounts a container; present only during that call. */
const lifecycleErrorsByContainer = new WeakMap<HTMLElement, unknown[]>();

/**
 * The shared Preact component adapter. Each mount renders the component into its own container,
 * where the Makoo hooks `useInjection()`, `useAttachedListener()`, and `useListener()` are available.
 *
 * @example
 * ```ts
 * makoo.apply([inject({ name: 'app', injectAt: '#app', adapter: preactAdapter, component: App })]);
 * ```
 */
export const preactAdapter: PreactMountAdapter = {
	async mount({ component, props, injection, container, listener }) {
		const mountErrors: unknown[] = [];
		lifecycleErrorsByContainer.set(container, mountErrors);
		render(
			h(
				AdapterErrorBoundary,
				{ container },
				h(
					MakooComponentContext.Provider,
					{ value: { injection, listener } },
					h(component, props)
				)
			),
			container
		);
		if (mountErrors.length === 0) {
			lifecycleErrorsByContainer.delete(container);
			return container;
		}

		const cleanupErrors: unknown[] = [];
		lifecycleErrorsByContainer.set(container, cleanupErrors);
		try {
			render(null, container);
		} catch (error) {
			cleanupErrors.push(error);
		}
		lifecycleErrorsByContainer.delete(container);
		if (cleanupErrors.length > 0) {
			throw coreErrors.createRecorded('MAKOO_MOUNT_CLEANUP_FAILED', {
				details: { name: injection.name },
				cause: mountErrors[0],
				errors: [cleanupErrors[0]]
			});
		}
		throw mountErrors[0];
	},
	async unmount(container) {
		const unmountErrors: unknown[] = [];
		lifecycleErrorsByContainer.set(container, unmountErrors);
		try {
			render(null, container);
		} finally {
			lifecycleErrorsByContainer.delete(container);
		}
		if (unmountErrors.length > 0) throw unmountErrors[0];
	}
};

/** Any Preact component; its props come from the declaration's `props`. */
// biome-ignore lint/suspicious/noExplicitAny: accepts components with any props shape
export type PreactMountComponent = ComponentType<any>;

/** Props passed to the root component as-is. */
export type PreactMountProps = Record<string, unknown>;

/** The container Preact rendered the component into. */
export type PreactMountRoot = HTMLElement;

/** The Preact component adapter. */
export type PreactMountAdapter = MountAdapter<
	PreactMountComponent,
	PreactMountProps,
	PreactMountRoot
>;

/** Catches errors raised while the adapter mounts or unmounts, recording only the first per call and suppressing subsequent ones in the same call; rethrows errors outside mount/unmount unchanged. */
class AdapterErrorBoundary extends Component<
	{ container: HTMLElement; children?: VNode },
	{ failed: boolean }
> {
	state = { failed: false };

	componentDidCatch(error: unknown) {
		const lifecycleErrors = lifecycleErrorsByContainer.get(this.props.container);
		if (!lifecycleErrors) throw error;
		if (lifecycleErrors.length === 0) lifecycleErrors.push(error);
		this.setState({ failed: true });
	}

	render() {
		return this.state.failed ? null : this.props.children;
	}
}
