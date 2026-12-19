# Svelte API

The APIs on this page are imported from `@makoojs/svelte`. Requires Svelte 5.

## `svelteAdapter`

The shared Svelte component adapter. `makoo()` tags Svelte components with it at build time automatically; pass it to `adapter` when overriding detection or using a component `makoo()` cannot tag.

```ts
const svelteAdapter: SvelteMountAdapter;
```

```ts
import { createMakoo, inject } from '@makoojs/core';
import { svelteAdapter } from '@makoojs/svelte';
import Panel from './Panel.svelte';

const core = createMakoo();
core.apply([
  inject({ name: 'panel', injectAt: 'body', adapter: svelteAdapter, component: Panel })
]);
```

The adapter is a plain object; the same object serves all Core instances and injections. On each mount, it mounts the component into the component container with Svelte's `mount()`. On unmount, it returns the Promise from Svelte's `unmount()` without `outro` transitions.

An error from an `$effect` teardown or `onDestroy` rejects `unmount()`: Core records it as `MAKOO_UNMOUNT_FAILED`, fails that mount, and locks the host element. After one throwing `onDestroy`, later ones do not run, matching Svelte directly.

The `props` in the declaration are passed as the component's props.

## Hooks

The following hooks can only be called during component initialization inside a Svelte component tree mounted by Makoo, child components included. Called during initialization of a Svelte component outside such a tree, they throw `MAKOO_SVELTE_HOOK_OUTSIDE_COMPONENT` (calling outside Svelte component initialization throws Svelte's own `lifecycle_outside_component`). Subscriptions are managed via Svelte's `createSubscriber` and released automatically when no reactive context reads them or when the component unmounts.

### `useInjection()` {#useinjection}

Returns the control methods of the injection this component belongs to.

```ts
function useInjection(): MountedInjection;

type MountedInjection =
  | Pick<ComponentInjection, 'kind' | 'name' | 'remove' | 'stop'>
  | Pick<ChildInjection, 'kind' | 'name' | 'stop'>;
```

```svelte
<script lang="ts">
  import { useInjection } from '@makoojs/svelte';

  const injection = useInjection();
</script>

<button type="button" onclick={injection.stop}>Close</button>
```

- For a top-level component, the result is `{ kind, name, stop, remove }`. For an Each Child, it is `{ kind, name, stop }` only; narrow by `kind`.
- The result intentionally carries no `status` or `subscribe()`: the component only renders while its injection is mounted, so there is no own-status transition worth subscribing to. To read the owning injection's status, do it outside the component: for a top-level component through `core.injection(name)`; for an Each Child — which isn't registered under a top-level name — find its object in the parent group's `children` by name, or hold a reference obtained earlier.

### `useAttachedListener()` {#useattachedlistener}

Returns an attached listener's name and reactive status.

```ts
function useAttachedListener(name: string | (() => string)): SvelteAttachedListener;

type SvelteAttachedListener = {
  readonly name: string;
  readonly status: ListenerStatus;
};
```

```svelte
<script lang="ts">
  import { useAttachedListener } from '@makoojs/svelte';

  const search = useAttachedListener('search-submit');
</script>

<p>Search box: {search.status}</p>
```

- Throws `MAKOO_ATTACHED_LISTENER_NOT_FOUND` (from `@makoojs/core`) when the component declared no listener with that name, or when called inside an Each Child (Children have no attached listeners).
- Pass a getter such as `() => name` to follow name changes. The listener is looked up again when the getter returns a different name; reading a field throws `MAKOO_ATTACHED_LISTENER_NOT_FOUND` if the new name does not exist.
- Read fields on the returned object (such as `search.status`) rather than destructuring them at initialization: `status` is a reactive getter, and when passing a getter `() => name`, `name` is a getter too so it follows name changes. `lastError` is not part of this view; read it outside the component or through the injection object.

### `useListener()` {#uselistener}

Looks up a standalone listener in the same Core instance and returns an object with reactive `status` and `lastError` getters and Core control methods.

```ts
function useListener(name: string | (() => string)): SvelteListener;

type SvelteListener = Pick<
  ListenerInjection,
  'kind' | 'name' | 'start' | 'stop' | 'remove'
> & {
  readonly status: ListenerStatus;
  readonly lastError: MakooError | undefined;
};
```

```svelte
<script lang="ts">
  import { useListener } from '@makoojs/svelte';

  const shortcut = useListener('shortcut');
</script>

<button
  type="button"
  onclick={() => (shortcut.status === 'idle' ? shortcut.start() : shortcut.stop())}
>
  Shortcut: {shortcut.status}
</button>
```

- Throws `MAKOO_INJECTION_NOT_FOUND` when no standalone listener has that name (it doesn't exist, belongs to a component or an Each Injection, or is only an attached listener).
- Pass a getter such as `() => name` to follow name changes. The listener is looked up again when the getter returns a different name; reading a field throws `MAKOO_INJECTION_NOT_FOUND` if the new name does not exist.
- After the listener is removed, the view keeps following that registration: its `start()` throws `MAKOO_INJECTION_REMOVED`.
- Read fields through the returned object rather than destructuring them at initialization: `status` and `lastError` are reactive getters, and when passing a getter `() => name`, `name`, `start`, `stop`, and `remove` are getters too so they follow name changes.
- The command methods act on the listener itself; stopping it from inside a component doesn't affect the component.
- Unmounting the component only releases the subscription; the listener keeps running.

## Error Codes

`svelteErrors` is the Svelte adapter's error table; `SvelteErrorCode` is the union of its codes and `SvelteError<C>` narrows an error by code. See [Errors](./errors.md#error-tables-and-typed-errors).

| Code | Thrown when |
| --- | --- |
| `MAKOO_SVELTE_HOOK_OUTSIDE_COMPONENT` | A Makoo hook was called during initialization of a Svelte component outside a tree mounted by Makoo |

## Types

```ts
type SvelteMountComponent = Component<any>;
type SvelteMountProps = Record<string, unknown>;
type SvelteMountRoot = ReturnType<typeof mount>;
type SvelteMountAdapter = MountAdapter<SvelteMountComponent, SvelteMountProps, SvelteMountRoot>;
```

`SvelteAttachedListener` and `SvelteListener` are the return types of the hooks; for their shapes, see above.
