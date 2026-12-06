---
description: Start, stop, or remove injections inside and outside components, control Each Child Injections, and dispose an instance.
---

# Control Injections

Controlling an injection means controlling the run that mounts a component to the page DOM. This page explains how to call control methods outside a component, inside a component, and for an Each Injection.

## Start or Stop an Injection Outside a Component

Retrieve a Component or Each Injection with `core.injection(name)`, and a standalone listener with `core.listener(name)`. The object provides control methods directly:

```ts
const panel = core.injection('panel');

panel.stop();
console.log(panel.status, panel.lastError);

panel.start();
```

`start()`, `stop()`, and `remove()` return `void`. Read `status` and `lastError` after a call. Looking up a name that does not exist throws `MAKOO_INJECTION_NOT_FOUND`.

### Example: Toggle a Panel from the Script Manager Menu

Registering a command in the script manager menu lets you toggle the panel from outside its component:

```ts
import { gmMenu } from '@makoojs/cli/monkey';

gmMenu.register('Show / hide panel', () => {
  const panel = core.injection('panel');
  if (panel.status === 'idle') panel.start();
  else panel.stop();
});
```

## Close a Component from Inside Itself

Inside a component, use `useInjection()` to get the control methods for the current injection. Both examples stop the owning injection when the button is clicked:

::: code-group
```vue [Vue]
<script setup lang="ts">
import { useInjection } from '@makoojs/vue';

const injection = useInjection();
</script>

<template>
  <button type="button" @click="injection.stop()">Close</button>
</template>
```
```tsx [React]
import { useInjection } from '@makoojs/react';

export default function Panel() {
  const injection = useInjection();
  return <button type="button" onClick={injection.stop}>Close</button>;
}
```
:::

After a component stops, it is unmounted and cannot call `start()` itself. To reopen it, code outside the component retrieves the injection object and calls `start()`.

## Choose Whether to Stop or Remove

| Method | Result |
| --- | --- |
| `stop()` | Ends the current run but keeps the registration, so it can be started again |
| `remove()` | Ends the run and unregisters the injection, freeing the name for a later injection |

`remove()` marks the injection as removed immediately, then unregisters it from the instance when the current call ends. It does not return a Promise that waits for cleanup to finish. Cleanup errors are written to `lastError` and reported to the console.

## Control Each Child Injections

An Each Injection exposes its current Child Injections in document order through `children`. Read the property again to get the latest list:

```ts
const badges = core.injection('badges');

if (badges.kind === 'component-each') {
  for (const child of badges.children) {
    console.log(child.name, child.status);
  }
  badges.children[0]?.stop();
}
```

A Child Injection only has `stop()`, not `start()` or `remove()`. A stopped or ended Child Injection is removed from `children`. The element of a Child Injection stopped with `stop()` is not mounted again until the whole Each Injection is stopped and restarted; for other cases, see [Injection Lifecycle](./lifecycle.md#each-injections-and-child-injections).

Child Injection names use the format `groupName#sequence`, for example `badges#0`; the sequence starts at 0, increases, and is never reused.

An Each Injection's `subscribe()` does not notify when `children` changes; see [Read Injection Status](./status.md) for its notification conditions.

## Change an Injection's Configuration

To change the configuration of an injection with the same name, remove the old object, apply a new declaration, and look up the new object:

The following code assumes that `core` exists and `inject`, `Panel`, and `vueAdapter` are imported.

```ts
const oldPanel = core.injection('panel');
oldPanel.remove();

core.apply([
  inject({
    name: 'panel',
    injectAt: '#new-container',
    adapter: vueAdapter,
    component: Panel
  })
]);

const newPanel = core.injection('panel');
```

The old object stays bound to the old injection and does not switch to controlling the new object.

## Dispose the Core Instance

Call `dispose()` to stop and remove the instance's injections:

```ts
core.dispose();
```

`dispose()` returns `void`. If cleanup fails, Core reports the error to the console and sends an `instance-disposed` notice through `observe()`.

`dispose()` can be called repeatedly; later calls do nothing. After disposal, calling `apply()`, `injection()`, `listener()`, or `observe()` throws `MAKOO_INSTANCE_DISPOSED`.

## Next Steps

- [Read Injection Status](./status.md): subscribe to status inside or outside a component, and read errors and attached listener status.
- [Injection Lifecycle](./lifecycle.md): see how status changes on stop, removal, and cleanup failure.
- [Core API](../api/core.md): look up instance methods and injection object types.
