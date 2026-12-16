import type { MountAdapter } from '@makoojs/core';
import { type Component, mount, unmount } from 'svelte';
import { makooContextKey } from './hooks';

/**
 * The Svelte component adapter. Each mount renders the component into its own container,
 * where the Makoo hooks `useInjection()`, `useAttachedListener()`, and `useListener()` are available.
 *
 * An error from an `$effect` teardown or `onDestroy` rejects the promise returned by Svelte's
 * `unmount`; Core records it as `MAKOO_UNMOUNT_FAILED`, which fails that mount (the Component or
 * the Each Child) and locks its host. After one throwing `onDestroy`, later ones do not run, as
 * with Svelte directly. `outro` transitions are not used.
 *
 * @example
 * ```ts
 * makoo.apply([inject({ name: 'app', injectAt: '#app', adapter: svelteAdapter, component: App })]);
 * ```
 */
export const svelteAdapter: SvelteMountAdapter = {
	async mount({ component, props, injection, container, listener }) {
		return mount(component, {
			target: container,
			props,
			context: new Map([[makooContextKey, { injection, listener }]])
		});
	},
	unmount(handle) {
		return unmount(handle);
	}
};

/** Any Svelte 5 component; its props come from the declaration's `props`. */
// biome-ignore lint/suspicious/noExplicitAny: accepts components with any props shape
export type SvelteMountComponent = Component<any>;

/** Props passed to the root component as-is. */
export type SvelteMountProps = Record<string, unknown>;

/** The object returned by Svelte's `mount` function. */
export type SvelteMountRoot = ReturnType<typeof mount>;

/** The Svelte component adapter. */
export type SvelteMountAdapter = MountAdapter<
	SvelteMountComponent,
	SvelteMountProps,
	SvelteMountRoot
>;
