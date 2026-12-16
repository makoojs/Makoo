import type { ComponentInjection } from '../injections/inject/inject';
import type { ChildInjection } from '../injections/injectEach/injectEach';
import type { ListenerInjection } from '../injections/listen/listen';

/** What Core passes to {@link MountAdapter.mount} for one mount. */
export interface AdapterMountParams<TComponent = unknown, TProps = unknown> {
	/** The `component` from the declaration, unchanged. */
	component: TComponent;
	/**
	 * The component injection being mounted; same object as `core.injection(name)` for a
	 * top-level injection, or the Child Injection object (without `start`/`remove`) for a mount
	 * under an Each Injection.
	 */
	injection: ComponentInjection | ChildInjection;
	/** The `props` from the declaration, unchanged. */
	props: TProps | undefined;
	/** The component container Core created inside the mount target; Core removes it after unmount. */
	container: HTMLElement;
	/**
	 * Looks up a standalone listener in the owning Core Instance.
	 *
	 * @throws `MakooError` with `MAKOO_INJECTION_NOT_FOUND` when no standalone listener has that
	 * name.
	 */
	listener(name: string): ListenerInjection;
}

/**
 * Integrates a frontend framework with Core's component mounting.
 *
 * @typeParam THandle - Whatever `mount` resolves to; Core passes it back to `unmount` untouched.
 */
export interface MountAdapter<TComponent = unknown, TProps = unknown, THandle = unknown> {
	/**
	 * Mounts the component into `params.container`. While the returned Promise is pending and its
	 * run or appearance has not started ending (from `stop()`, `remove()`, `dispose()`, or host
	 * leave), its Component stays `waiting` and its Child stays `idle`. A rejection or synchronous
	 * throw is an execution failure (`MAKOO_MOUNT_FAILED`). Rejecting with
	 * `MAKOO_MOUNT_CLEANUP_FAILED` reports a partial mount that could not be released: its `cause`
	 * becomes the `MAKOO_MOUNT_FAILED` cause and its `errors` count as cleanup failures, which lock
	 * the host. Core does not impose a timeout.
	 */
	mount(params: AdapterMountParams<TComponent, TProps>): Promise<THandle>;
	/**
	 * Unmounts what `mount` created. While the Promise is pending, a Component is `waiting` during
	 * appearance teardown (host leave or an escalated failure from an attached listener) and
	 * `stopping` when its own run is ending (`stop()`, `remove()`, or `dispose()`); an Each Child
	 * is always `stopping`. A rejection or synchronous throw is a cleanup failure
	 * (`MAKOO_UNMOUNT_FAILED`).
	 */
	unmount(mountHandle: THandle): Promise<void>;
}

/**
 * What a mounted component can do to its own injection: only the commands meaningful while it
 * is mounted. An Each Child has no `start` / `remove`; `kind` narrows the union.
 */
export type MountedInjection =
	| Pick<ComponentInjection, 'kind' | 'name' | 'remove' | 'stop'>
	| Pick<ChildInjection, 'kind' | 'name' | 'stop'>;
