import { coreErrors, type MountAdapter } from '@makoojs/core';
import { type ComponentType, h, render } from 'preact';
import { MakooComponentContext } from './hooks';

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
	mount({ component, props, injection, container, listener }) {
		try {
			render(
				h(
					MakooComponentContext.Provider,
					{ value: { injection, listener } },
					h(component, props)
				),
				container
			);
			return container;
		} catch (cause) {
			try {
				render(null, container);
			} catch (unmountCause) {
				throw coreErrors.createRecorded('MAKOO_MOUNT_CLEANUP_FAILED', {
					details: { name: injection.name },
					cause,
					errors: [unmountCause]
				});
			}
			throw cause;
		}
	},
	unmount(root) {
		render(null, root);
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
