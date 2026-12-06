# Adapter Contract

A component adapter connects a frontend framework to Core's mounting and unmounting. `@makoojs/vue` and `@makoojs/react` each export an adapter object, passed in the declaration:

```ts
inject({ name: 'panel', injectAt: 'body', adapter: vueAdapter, component: Panel });
```

This page lists the contract an adapter must satisfy, for reference when reading the source or integrating another framework. Types are imported from `@makoojs/core`.

## `MountAdapter`

```ts
interface MountAdapter<TComponent = unknown, TProps = unknown, THandle = unknown> {
  mount(params: AdapterMountParams<TComponent, TProps>): THandle;
  unmount(mountHandle: THandle): void;
}
```

| Member | Description |
| --- | --- |
| `mount(params)` | Synchronously mounts the component into `params.container` and returns a mount handle |
| `unmount(mountHandle)` | Synchronously unmounts the mount returned by `mount()` |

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

The commands meaningful to a component while it is mounted: control methods only, without `status` or `subscribe()`. This is what the Vue and React `useInjection()` hooks return; see [Component-side Capabilities](#component-side-capabilities) below.

## Behavior Conventions

### Mounting

- If `mount()` doesn't throw, Core doesn't treat the adapter call itself as a mount failure, and doesn't wait for the framework's first render or effects to finish.
- After `mount()` returns, Core checks three things: the mount target is still connected, the component container is still connected, and the container is still inside the target. If any of them fails — because the host page removed or moved them — the mount is treated as having left immediately: with `reinject` the search starts over, otherwise the round ends with `MAKOO_TARGET_DETACHED`. Core does not re-check whether the target still matches the selector.

### Mount Failure

- Throw the original error directly; Core wraps it as `MAKOO_MOUNT_FAILED` with the original value in `cause`.
- Before throwing, the adapter should release the framework resources it created in this attempt.
- If releasing also fails, or you can't confirm everything was released, throw a `MAKOO_MOUNT_CLEANUP_FAILED` instead, with `cause` set to the original mount error and `errors` set to the release errors. The sanctioned way is the core error table:

```ts
import { coreErrors } from '@makoojs/core';

throw coreErrors.createRecorded('MAKOO_MOUNT_CLEANUP_FAILED', {
  details: { name: injection.name },
  cause,
  errors: cleanupErrors
});
```

Core treats it as a cleanup failure. The round's `lastError` is an aggregate `MAKOO_INJECTION_CLEANUP_FAILED` whose `errors` are, in order:

1. `MAKOO_MOUNT_FAILED` (with `cause` set to the original mount error)
2. The release errors provided by the adapter
3. Any errors produced by the rest of the teardown, such as `MAKOO_CONTAINER_REMOVE_FAILED`

The element also receives a residue lock: later rounds may still start but skip the locked element, and only creating a new Core instance or reloading the page clears the lock.

The `errors` you pass must not be empty: include at least one error describing what could not be released or confirmed. An empty array declares that nothing went unconfirmed — the round then ends as a plain `MAKOO_MOUNT_FAILED` and no residue lock is created.

### Unmounting

- `unmount()` runs synchronously. Whether it returns normally or throws, Core then attempts to remove the component container.
- If it throws, Core wraps the error as `MAKOO_UNMOUNT_FAILED` and counts it as a cleanup failure.

### Component-side Capabilities

How `injection` and `listener` are handed to components is up to the adapter. The Vue adapter hands them to its [composables](./vue.md#composables) through `provide`, and the React adapter hands them to its [hooks](./react.md#hooks) through Context. Both expose only the `MountedInjection` subset to the component and make listener status reactive. When the component unmounts, the adapter should release status subscriptions created inside the component.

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
