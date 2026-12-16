import { coreErrors, type MountAdapter } from '@makoojs/core';
import { type ComponentType, createElement, type ReactNode, useLayoutEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MakooComponentContext } from './hooks';

/** The React component adapter. */
export type ReactMountAdapter = MountAdapter<ReactMountComponent, ReactMountProps, ReactMountRoot>;
/** Any React component; its props come from the declaration's `props`. */
// biome-ignore lint/suspicious/noExplicitAny: accepts components with any props shape
export type ReactMountComponent = ComponentType<any>;
/** Props passed to the root component as-is. */
export type ReactMountProps = Record<string, unknown>;
/** The React root created for one component mount. */
export type ReactMountRoot = Root;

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
		const mountErrors: unknown[] = [];
		const root = await new Promise<Root>((resolve) => {
			const root = createRoot(container, {
				onUncaughtError(error) {
					const lifecycleErrors = lifecycleErrorsByRoot.get(root);
					if (lifecycleErrors?.length !== 0) return reportError(error);
					lifecycleErrors.push(error);
					resolve(root);
				}
			});
			lifecycleErrorsByRoot.set(root, mountErrors);
			root.render(
				createElement(
					CommitConfirmation,
					{ confirm: () => resolve(root) },
					createElement(
						MakooComponentContext.Provider,
						{ value: { injection, listener } },
						createElement(component, props)
					)
				)
			);
		});
		lifecycleErrorsByRoot.delete(root);
		if (mountErrors.length === 0) return root;

		try {
			root.unmount();
		} catch (cleanupError) {
			throw coreErrors.createRecorded('MAKOO_MOUNT_CLEANUP_FAILED', {
				details: { name: injection.name },
				cause: mountErrors[0],
				errors: [cleanupError]
			});
		}
		throw mountErrors[0];
	},
	async unmount(root) {
		const unmountErrors: unknown[] = [];
		lifecycleErrorsByRoot.set(root, unmountErrors);
		try {
			root.unmount();
		} finally {
			lifecycleErrorsByRoot.delete(root);
		}
		if (unmountErrors.length > 0) throw unmountErrors[0];
	}
};

/** First error raised while the adapter awaits a root's first commit or runs `unmount`; absent otherwise. */
const lifecycleErrorsByRoot = new WeakMap<Root, unknown[]>();

/** Confirms the first commit: its layout effect runs after every layout effect below it. */
function CommitConfirmation({ children, confirm }: { children?: ReactNode; confirm: () => void }) {
	// biome-ignore lint/correctness/useExhaustiveDependencies: confirm is fixed for this root
	useLayoutEffect(() => {
		// Errors raised in this commit reach onUncaughtError before the microtask
		queueMicrotask(confirm);
	}, []);
	return children;
}
