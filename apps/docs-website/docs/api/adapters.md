# Adapter Contract

A component adapter connects a frontend framework to Core's mounting and unmounting. `@makoojs/vue`, `@makoojs/react`, `@makoojs/preact`, and `@makoojs/svelte` each export an adapter object. When `makoo()` builds your project, it tags exported Vue, React, and Preact components with their adapter automatically; Svelte components are not tagged and need `adapter: svelteAdapter`. You can also pass `adapter` explicitly in any declaration:

```ts
inject({ name: 'panel', injectAt: 'body', adapter: vueAdapter, component: Panel });
```

This page lists the contract an adapter must satisfy, for reference when reading the source or integrating another framework. Types are imported from `@makoojs/core`.

## `MountAdapter`

```ts
interface MountAdapter<TComponent = unknown, TProps = unknown, THandle = unknown> {
  mount(params: AdapterMountParams<TComponent, TProps>): Promise<THandle>;
  unmount(mountHandle: THandle): Promise<void>;
}
```

| Member | Description |
| --- | --- |
| `mount(params)` | Mounts the component into `params.container` and resolves to a mount handle |
| `unmount(mountHandle)` | Unmounts the mount resolved by `mount()` and resolves when teardown finishes |

Core only stores the mount handle without reading its contents, and passes it back to `unmount()` as-is when unmounting.

The type parameters flow into the declaration: when a declaration passes `MountAdapter<TComponent, TProps>`, its `component` and `props` fields are type-checked against `TComponent` and `TProps`. A custom adapter should type itself precisely so mismatched components are caught at compile time.

## `AdapterMountParams`

```ts
interface AdapterMountParams<TComponent = unknown, TProps = unknown> {
  component: TComponent;
  injection: ComponentInjection | ChildInjection;
  props: TProps | undefined;
  container: HTMLElement;
  listener(name: string): ListenerInjection;
}
```

| Field | Description |
| --- | --- |
| `component` | The `component` from the declaration |
| `props` | The `props` from the declaration, or `undefined` if not provided |
| `container` | The component container Core created for this mount |
| `injection` | The owning injection object: the same object `core.injection(name)` returns for a top-level component, or the Child object from `children` for a mount under an Each Injection |
| `listener(name)` | Finds a standalone listener in the same instance and returns its flat object |

`listener(name)` throws `MAKOO_INJECTION_NOT_FOUND` when the name doesn't exist, belongs to a component or an Each Injection, or is only an attached listener.

## `MountedInjection`

```ts
type MountedInjection =
  | Pick<ComponentInjection, 'kind' | 'name' | 'remove' | 'stop'>
  | Pick<ChildInjection, 'kind' | 'name' | 'stop'>;
```

The commands meaningful to a component while it is mounted: control methods only, without `status` or `subscribe()`. This is what the `useInjection()` hook in each framework adapter returns; see [Component-side Capabilities](#component-side-capabilities) below.

## Behavior Conventions

### Mounting

- `mount()` returns a Promise that resolves to the mount handle once the framework has mounted the component. Core does not impose a timeout on this Promise.
- While the Promise is pending (and the mount has not started ending from `stop()`, `remove()`, `dispose()`, or host leave), a Component stays `waiting` and an Each Child stays `idle`.
- Core watches the mount target and component container from before `mount()` is called. If the host page removes the target or container, or moves the container out of the target — even while `mount()` is still pending — Core waits for `mount()` to settle, then unmounts (if it resolved) and treats the mount as having left. For `inject()`, `reinject` starts the search over and otherwise the round ends with `MAKOO_TARGET_DETACHED`; for `injectEach()`, a disconnected element retires its Child while a removed container on a still-connected element rematches immediately. Core does not re-check whether the target still matches the selector.
- Control calls (`apply`, `start`, `stop`, `remove`, `dispose`) invoked synchronously inside `mount()` (before its first `await`) throw `MAKOO_CALL_INSIDE_SCOPE_CALLBACK`.

### Mount Failure

- Reject (or throw synchronously) with the original error directly; Core wraps it as `MAKOO_MOUNT_FAILED` with the original value in `cause`.
- Before rejecting, the adapter should release the framework resources it created in this attempt.
- If releasing also fails, or you can't confirm everything was released, reject with `MAKOO_MOUNT_CLEANUP_FAILED`, setting `cause` to the original mount error and `errors` to the release errors. The sanctioned way is the core error table:

```ts
import { coreErrors } from '@makoojs/core';

throw coreErrors.createRecorded('MAKOO_MOUNT_CLEANUP_FAILED', {
  details: { name: injection.name },
  cause,
  errors: cleanupErrors
});
```

Core treats it as a cleanup failure. The round's `lastError` is an aggregate `MAKOO_INJECTION_CLEANUP_FAILED` whose `errors` are, in order:

1. `MAKOO_MOUNT_FAILED` (with `cause` set to the `cause` of `MAKOO_MOUNT_CLEANUP_FAILED`)
2. The release errors provided by the adapter
3. Any errors produced by the rest of the teardown, such as `MAKOO_CONTAINER_REMOVE_FAILED`

The element also receives a residue lock: later rounds may still start but skip the locked element, and only creating a new Core instance or reloading the page clears the lock.

The `errors` you pass must not be empty: include at least one error describing what could not be released or confirmed. An empty array declares that nothing went unconfirmed — the round then ends as a plain `MAKOO_MOUNT_FAILED` and no residue lock is created.

### Unmounting

- `unmount()` returns a Promise. Whether it resolves, rejects, or throws synchronously, Core then attempts to remove the component container.
- While the Promise is pending, a Component is `waiting` during leave teardown (host leave or an escalated attached-listener failure) and `stopping` when its own run is ending (`stop()`, `remove()`, or `dispose()`); an Each Child is always `stopping`.
- A rejection or synchronous throw is wrapped as `MAKOO_UNMOUNT_FAILED` and counted as a cleanup failure.
- Control calls invoked synchronously inside `unmount()` (before its first `await`) throw `MAKOO_CALL_INSIDE_SCOPE_CALLBACK`.

### Component-side Capabilities

How `injection` and `listener` are handed to components is up to the adapter. The built-in adapters pass them through each framework's context mechanism (`provide` in [Vue](./vue.md#composables), Context in [React](./react.md#hooks) and [Preact](./preact.md#hooks), the `context` option of `mount()` in [Svelte](./svelte.md#hooks), read via `getContext`), expose only the `MountedInjection` subset to the component, and make listener status reactive. When the component unmounts, the adapter should release status subscriptions created inside the component.

## Custom Error Tables

Adapters can define their own typed error codes with the same factory the packages use:

```ts
import { defineMakooErrors, type MakooErrorTable } from '@makoojs/core';

const myErrorTable = {
  MAKOO_MY_MOUNT_UNCONFIRMED: {
    category: 'cleanup',
    aggregate: true,
    message: () => 'Cannot confirm cleanup after mount failed'
  }
} satisfies MakooErrorTable;

export const myErrors = defineMakooErrors(myErrorTable);
```

All three take a single input object with `details`, `cause`, and `errors` side by side, never positional arguments: `create('CODE', { details: { name }, cause })`. `defineMakooErrors()` returns three creators: `create` covers every code, while `createThrowable` is typed to `configuration`/`control` codes and `createRecorded` to `execution`/`cleanup` codes. They restrict which categories each creator accepts at compile time, not where the created error is actually used — the mount-failure contract above is itself an example of throwing a recorded `cleanup` error. Errors created this way carry `category`, `details`, and optional `errors` alongside `code`; a row must declare `aggregate: true` for its creators to accept `errors` at compile time. See [Errors](./errors.md).
