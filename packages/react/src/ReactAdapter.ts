import { coreErrors, type MountAdapter } from '@makoojs/core';
import { type ComponentType, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MakooComponentContext } from './hooks';

/** Any React component; its props come from the declaration's `props`. */
// biome-ignore lint/suspicious/noExplicitAny: accepts components with any props shape
export type ReactMountComponent = ComponentType<any>;
/** Props passed to the root component as-is. */
export type ReactMountProps = Record<string, unknown>;
/** The React root created for one component mount. */
export type ReactMountRoot = Root;

/** The React component adapter. */
export type ReactMountAdapter = MountAdapter<ReactMountComponent, ReactMountProps, ReactMountRoot>;

/** Errors raised while the adapter mounts or unmounts a root; present only during that call. */
const lifecycleErrorsByRoot = new WeakMap<Root, unknown[]>();

/**
 * The shared React component adapter. Each mount renders the component into its own root, where
 * the Makoo hooks `useInjection()`, `useAttachedListener()`, and `useListener()` are available.
 *
 * @example
 * ```ts
 * makoo.apply([inject({ name: 'app', injectAt: '#app', adapter: reactAdapter, component: App })]);
 * ```
 */
export const reactAdapter: ReactMountAdapter = {
	async mount({ component, props, injection, container, listener }) {
		const root = createRoot(container, {
			onUncaughtError(error) {
				const lifecycleErrors = lifecycleErrorsByRoot.get(root);
				if (lifecycleErrors?.length === 0) lifecycleErrors.push(error);
				else reportError(error);
			}
		});
		try {
			root.render(
				createElement(
					MakooComponentContext.Provider,
					{ value: { injection, listener } },
					createElement(component, props)
				)
			);
			return root;
		} catch (mountError) {
			try {
				root.unmount();
			} catch (cleanupError) {
				throw coreErrors.createRecorded('MAKOO_MOUNT_CLEANUP_FAILED', {
					details: { name: injection.name },
					cause: mountError,
					errors: [cleanupError]
				});
			}
			throw mountError;
		}
	},
	async unmount(root) {
		const unmountErrors: unknown[] = [];
		lifecycleErrorsByRoot.set(root, unmountErrors);
		root.unmount();
		lifecycleErrorsByRoot.delete(root);
		if (unmountErrors.length > 0) throw unmountErrors[0];
	}
};
