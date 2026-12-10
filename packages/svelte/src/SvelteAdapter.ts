import type { MountAdapter } from '@makoojs/core';
import { type Component, mount, unmount } from 'svelte';
import { makooContextKey } from './hooks';

/**
 * The Svelte component adapter. Each mount renders the component into its own container,
 * where the Makoo hooks `useInjection()`, `useAttachedListener()`, and `useListener()` are available.
 *
 * Svelte runs component teardown asynchronously: an error thrown by an `$effect` teardown or
 * `onDestroy` rejects the promise returned by Svelte's `unmount`, which this adapter does not
 * await, so Core treats the unmount as successful.
 *
 * @example
 * ```ts
 * makoo.apply([inject({ name: 'app', injectAt: '#app', adapter: svelteAdapter, component: App })]);
 * ```
 */
export const svelteAdapter: SvelteMountAdapter = {
	mount({ component, props, injection, container, listener }) {
		return mount(component, {
			target: container,
			props,
			context: new Map([[makooContextKey, { injection, listener }]])
		});
	},
	unmount(handle) {
		void unmount(handle);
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
