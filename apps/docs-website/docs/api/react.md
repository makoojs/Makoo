# React API

The APIs on this page are imported from `@makoojs/react`.

## `reactAdapter`

The shared React component adapter. `makoo()` tags React components with it at build time automatically; pass it to `adapter` when overriding detection or using a component `makoo()` cannot tag.

```ts
const reactAdapter: ReactMountAdapter;
```

```ts
import { createMakoo, inject } from '@makoojs/core';
import { reactAdapter } from '@makoojs/react';
import Panel from './Panel';

const core = createMakoo();
core.apply([
  inject({ name: 'panel', injectAt: 'body', adapter: reactAdapter, component: Panel })
]);
```

The adapter is a plain object; the same object serves all Core instances and injections. On each mount, it calls `createRoot()` on the component container, renders the component with `root.render()`, and resolves after the first commit finishes. On unmount, it calls `root.unmount()`.

If an uncaught error occurs during the first commit (such as a hook throwing during initial render), the adapter catches it via `onUncaughtError`, calls `root.unmount()`, and rejects with that error so Core records `MAKOO_MOUNT_FAILED` (if `root.unmount()` also throws, the adapter rejects with `MAKOO_MOUNT_CLEANUP_FAILED`, which Core records as `MAKOO_INJECTION_CLEANUP_FAILED`). Uncaught errors thrown in later renders after the first commit are reported via `reportError()` and do not fail the mount; wrap subtrees in an Error Boundary if you need a fallback UI.

The `props` in the declaration are passed as the component's props.

## Hooks

The following hooks can only be called in a React component tree mounted by Makoo, child components included; called in a component outside such a tree, they throw `MAKOO_REACT_HOOK_OUTSIDE_COMPONENT`. All subscriptions are released automatically when the component unmounts.

### `useInjection()` {#useinjection}

Returns the control methods of the injection this component belongs to.

```ts
function useInjection(): MountedInjection;

type MountedInjection =
  | Pick<ComponentInjection, 'kind' | 'name' | 'remove' | 'stop'>
  | Pick<ChildInjection, 'kind' | 'name' | 'stop'>;
```

```tsx
import { useInjection } from '@makoojs/react';

export default function Panel() {
  const injection = useInjection();
  return <button type="button" onClick={injection.stop}>Close</button>;
}
```

- For a top-level component, the result is `{ kind, name, stop, remove }`. For an Each Child, it is `{ kind, name, stop }` only; narrow by `kind`.
- The result intentionally carries no `status` or `subscribe()`: the component only renders while its injection is mounted, so there is no own-status transition worth subscribing to. To read the owning injection's status, do it outside the component: for a top-level component through `core.injection(name)`; for an Each Child — which isn't registered under a top-level name — find its object in the parent group's `children` by name, or hold a reference obtained earlier.
- The reference doesn't change across normal re-renders of one mount and creates no subscription, so it can go into effect dependencies.

### `useAttachedListener()` {#useattachedlistener}

Returns an attached listener's name and reactive status.

```ts
function useAttachedListener(name: string): ReactAttachedListener;

type ReactAttachedListener = {
  readonly name: string;
  readonly status: ListenerStatus;
};
```

```tsx
import { useAttachedListener } from '@makoojs/react';

export default function Panel() {
  const { status: searchStatus } = useAttachedListener('search-submit');
  return <p>Search box: {searchStatus}</p>;
}
```

- Throws `MAKOO_ATTACHED_LISTENER_NOT_FOUND` (from `@makoojs/core`) when the component declared no listener with that name, or when called inside an Each Child (Children have no attached listeners).
- The component re-renders when the status changes. `lastError` is not part of this view; read it outside the component or through the injection object.

### `useListener()` {#uselistener}

Looks up a standalone listener in the same Core instance and returns it with reactive status and error values.

```ts
function useListener(name: string): ReactListener;

type ReactListener = Pick<
  ListenerInjection,
  'kind' | 'name' | 'status' | 'lastError' | 'start' | 'stop' | 'remove'
>;
```

```tsx
import { useListener } from '@makoojs/react';

export default function ShortcutToggle() {
  const shortcut = useListener('shortcut');

  return (
    <button type="button" onClick={() => (shortcut.status === 'idle' ? shortcut.start() : shortcut.stop())}>
      Shortcut: {shortcut.status}
    </button>
  );
}
```

- Throws `MAKOO_INJECTION_NOT_FOUND` when no standalone listener has that name (it doesn't exist, belongs to a component or an Each Injection, or is only an attached listener).
- The lookup happens on the first call and again only when `name` changes. After the listener is removed, the view keeps following that registration: its `start()` throws `MAKOO_INJECTION_REMOVED`.
- The component re-renders when the status or `lastError` changes.
- The command methods act on the listener itself; stopping it from inside a component doesn't affect the component.
- Unmounting the component only releases the subscription; the listener keeps running.

## Error Codes

`reactErrors` is the React adapter's error table; `ReactErrorCode` is the union of its codes and `ReactError<C>` narrows an error by code. See [Errors](./errors.md#error-tables-and-typed-errors).

| Code | Thrown when |
| --- | --- |
| `MAKOO_REACT_HOOK_OUTSIDE_COMPONENT` | A Makoo hook was called outside a React tree mounted by Makoo |

## Types

```ts
type ReactMountComponent = ComponentType<any>;
type ReactMountProps = Record<string, unknown>;
type ReactMountRoot = Root;
type ReactMountAdapter = MountAdapter<ReactMountComponent, ReactMountProps, ReactMountRoot>;
```

`ReactAttachedListener` and `ReactListener` are the return types of the hooks; for their shapes, see above.
