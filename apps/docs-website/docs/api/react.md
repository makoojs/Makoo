# React API

The APIs on this page are imported from `@makoojs/react`.

## `reactAdapter`

The shared React component adapter, passed to the `adapter` field of component declarations.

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

The adapter is a plain object; the same object serves all Core instances and injections. On each mount, it calls `createRoot()` on the component container and renders the component with `root.render()`; a return from `render()` counts as a successful mount, without waiting for the first commit or effects. On unmount, it calls `root.unmount()`.

So by the component's first render, the status is usually already `mounted`. Errors thrown during rendering (including hooks not finding a name) are handled by React itself and don't fail this mount; the injection stays `mounted`. Be aware of what that means: an uncaught render error makes React discard the whole root, while the adapter has no way to notice, so the injection keeps reporting `mounted` although the UI is gone. If you need a fallback, use an Error Boundary — it only catches errors from its descendants, so the boundary must sit above the code that may throw, for example as the root of the component passed to the declaration.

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

- Throws `MAKOO_REACT_LISTENER_NOT_FOUND` when the component declared no listener with that name, or when called inside an Each Child (Children have no attached listeners).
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
- The lookup runs again on every render. If the listener was removed and a same-named replacement exists, the next render picks up the replacement; if none exists, that render throws `MAKOO_INJECTION_NOT_FOUND` — removing a listener can therefore fail the next render of a component using it.
- The component re-renders when the status or `lastError` changes.
- The command methods act on the listener itself; stopping it from inside a component doesn't affect the component.
- Unmounting the component only releases the subscription; the listener keeps running.

## Error Codes

`reactErrors` is the React adapter's error table; `ReactErrorCode` is the union of its codes and `ReactError<C>` narrows an error by code. See [Errors](./errors.md#error-tables-and-typed-errors).

| Code | Thrown when |
| --- | --- |
| `MAKOO_REACT_HOOK_OUTSIDE_COMPONENT` | A Makoo hook was called outside a React tree mounted by Makoo |
| `MAKOO_REACT_LISTENER_NOT_FOUND` | `useAttachedListener()` can't find the named attached listener |

## Types

```ts
type ReactMountComponent = ComponentType<any>;
type ReactMountProps = Record<string, unknown>;
type ReactMountRoot = Root;
type ReactMountAdapter = MountAdapter<ReactMountComponent, ReactMountProps, ReactMountRoot>;
```

`ReactAttachedListener` and `ReactListener` are the return types of the hooks; for their shapes, see above.
