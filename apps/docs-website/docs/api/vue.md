# Vue API

The APIs on this page are imported from `@makoojs/vue`.

## `vueAdapter`

The shared Vue component adapter, passed to the `adapter` field of component declarations.

```ts
const vueAdapter: VueMountAdapter;
```

```ts
import { createMakoo, inject } from '@makoojs/core';
import { vueAdapter } from '@makoojs/vue';
import Panel from './Panel.vue';

const core = createMakoo();
core.apply([
  inject({ name: 'panel', injectAt: 'body', adapter: vueAdapter, component: Panel })
]);
```

The adapter is a plain object; the same object serves all Core instances and injections. On each mount, it calls `createApp(component, props)` to create a separate Vue app, installs the plugins registered in [`VuePlugin`](#vueplugin), and then mounts it into the component container. On unmount, it calls `app.unmount()`.

The `props` in the declaration are passed as the root component's props, which the component receives with `defineProps()`.

## Composables

The following composables can only be called synchronously inside a Vue app mounted by Makoo; child components get the same owning injection. Without the adapter's injection context they throw `MAKOO_VUE_HOOK_OUTSIDE_COMPONENT`. `useAttachedListener()` and `useListener()` create subscriptions and therefore also require an active effect scope, such as a component's `setup`; without one they throw `MAKOO_VUE_HOOK_OUTSIDE_SCOPE`. `useInjection()` creates no subscription and doesn't require a scope.

Subscriptions created by the composables are released automatically when the calling effect scope ends, including when the component unmounts. Releasing subscriptions doesn't stop any injection or listener.

### `useInjection()` {#useinjection}

Returns the control methods of the injection this component belongs to.

```ts
function useInjection(): MountedInjection;

type MountedInjection =
  | Pick<ComponentInjection, 'kind' | 'name' | 'remove' | 'stop'>
  | Pick<ChildInjection, 'kind' | 'name' | 'stop'>;
```

```vue
<script setup lang="ts">
import { useInjection } from '@makoojs/vue';

const injection = useInjection();
</script>

<template>
  <button type="button" @click="injection.stop()">Close</button>
</template>
```

- For a top-level component, the result is `{ kind, name, stop, remove }`. For an Each Child, it is `{ kind, name, stop }` only; narrow by `kind`.
- The result intentionally carries no `status` or `subscribe()`: the component only renders while its injection is mounted, so there is no own-status transition worth subscribing to. To read the owning injection's status, do it outside the component: for a top-level component through `core.injection(name)`; for an Each Child — which isn't registered under a top-level name — find its object in the parent group's `children` by name, or hold a reference obtained earlier.
- The methods act on the owning injection only. After `stop()` or `remove()` the component is unmounted, so further control must happen outside it.

### `useAttachedListener()` {#useattachedlistener}

Returns an attached listener's name and reactive status.

```ts
function useAttachedListener(name: string): VueAttachedListener;

type VueAttachedListener = {
  readonly name: string;
  readonly status: Readonly<Ref<ListenerStatus>>;
};
```

```vue
<script setup lang="ts">
import { useAttachedListener } from '@makoojs/vue';

const { status: searchStatus } = useAttachedListener('search-submit');
</script>

<template>
  <p>Search box: {{ searchStatus }}</p>
</template>
```

- Throws `MAKOO_VUE_LISTENER_NOT_FOUND` when the component declared no listener with that name, or when called inside an Each Child (Children have no attached listeners).
- The `status` ref is read-only and tracks the listener until the scope is disposed. `lastError` is not part of this view; read it outside the component or through the injection object.

### `useListener()` {#uselistener}

Looks up a standalone listener in the same Core instance and returns it with reactive status and error refs.

```ts
function useListener(name: string): VueListener;

type VueListener = Pick<ListenerInjection, 'kind' | 'name' | 'remove' | 'start' | 'stop'> & {
  readonly status: Readonly<Ref<ListenerStatus>>;
  readonly lastError: Readonly<Ref<MakooError | undefined>>;
};
```

```vue
<script setup lang="ts">
import { useListener } from '@makoojs/vue';

const { status: escapeStatus, start, stop } = useListener('escape');
</script>

<template>
  <button type="button" @click="escapeStatus === 'idle' ? start() : stop()">
    Shortcut: {{ escapeStatus }}
  </button>
</template>
```

- Throws `MAKOO_INJECTION_NOT_FOUND` when no standalone listener has that name (it doesn't exist, belongs to a component or an Each Injection, or is only an attached listener).
- The lookup happens once, when the composable is first called. If the listener is later removed and re-applied under the same name, the returned object still points at the removed registration: its `start()` throws `MAKOO_INJECTION_REMOVED`, and the refs keep following the old registration.
- The command methods act on the listener itself; stopping it from inside a component doesn't affect the component.
- Unmounting the component only releases the subscription; the listener keeps running.

Refs returned by composables live on plain objects, and templates only auto-unwrap top-level variables. Destructure them into top-level constants first (like `escapeStatus` above); a nested expression such as `escape.status` in a template reads the ref object rather than its value.

## `VuePlugin`

Registers plugins to install into every Makoo Vue app, such as Pinia, Vue Router, or a component library.

```ts
const VuePlugin: {
  use<T extends Plugin>(plugin: T): void;
  usePlugins(...plugins: Plugin[]): void;
  getPlugins(): Plugin[];
  clear(): void;
};
```

| Method | Description |
| --- | --- |
| `use(plugin)` | Registers a plugin; the same plugin instance is registered only once |
| `usePlugins(...plugins)` | Registers multiple plugins |
| `getPlugins()` | Returns a copy of the registered plugins |
| `clear()` | Clears the registrations |

```ts
import { createPinia } from 'pinia';
import { VuePlugin } from '@makoojs/vue';

VuePlugin.use(createPinia());
```

On each mount, the current registrations are read and installed into the new app; already mounted apps don't get plugins registered later, and `clear()` only affects later mounts too, so register plugins before `core.apply()` as a rule. `VuePlugin` is a module-level global registry that applies to all Core instances. When the same Pinia instance is shared by multiple apps, those components read and write the same store.

## Error Codes

`vueErrors` is the Vue adapter's error table; `VueErrorCode` is the union of its codes and `VueError<C>` narrows an error by code. See [Errors](./errors.md#error-tables-and-typed-errors).

| Code | Thrown or reported when |
| --- | --- |
| `MAKOO_VUE_HOOK_OUTSIDE_COMPONENT` | A composable was called without the Makoo Vue adapter's injection context |
| `MAKOO_VUE_HOOK_OUTSIDE_SCOPE` | The injection context is available but there is no active effect scope, for example when called in a plugin through `app.runWithContext()` |
| `MAKOO_VUE_LISTENER_NOT_FOUND` | `useAttachedListener()` can't find the named attached listener |
| `MAKOO_VUE_PARTIAL_MOUNT_UNCONFIRMED` | Vue mounting failed midway and cleanup can't be confirmed |

When failure happens after `app.mount()` has started (for example, a child component's `setup` throws), Vue can't unmount the half-built component tree. The adapter releases the subscriptions it created, then throws `MAKOO_MOUNT_CLEANUP_FAILED` with `MAKOO_VUE_PARTIAL_MOUNT_UNCONFIRMED` in its `errors`. From there everything follows the [adapter contract](./adapters.md#mount-failure): the injection's `lastError` becomes an aggregate `MAKOO_INJECTION_CLEANUP_FAILED` containing both the `MAKOO_MOUNT_FAILED` and the unconfirmed-cleanup error, and the element receives a residue lock. When an error is thrown during plugin installation instead (before `app.mount()`), the original error is reported directly as a mount failure, and the injection can be started again.

## Types

```ts
type VueMountComponent = Component;
type VueMountProps = Record<string, unknown>;
type VueMountHandle = App<Element>;
type VueMountAdapter = MountAdapter<VueMountComponent, VueMountProps, VueMountHandle>;
```

`VueAttachedListener` and `VueListener` are the return types of the composables; for their shapes, see above.
