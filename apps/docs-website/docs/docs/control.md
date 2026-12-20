---
description: Start, stop, or remove injections from outside or inside components, manage Each Child Injections, and dispose a Core instance.
---

# Control Injections

You can control injections and standalone listeners from outside components through the Core instance, or stop an injection from inside its mounted component using framework hooks.

## Start or Stop an Injection Outside a Component

Look up a Component or Each Injection with `core.injection(name)`, or a standalone listener with `core.listener(name)`, and call its control methods directly:

```ts
const panel = core.injection('panel');

panel.stop();
console.log(panel.status, panel.lastError);

panel.start();
```

`start()`, `stop()`, and `remove()` return `void` and update `status` and `lastError` on the object. Looking up an unregistered name throws `MAKOO_INJECTION_NOT_FOUND`.

### Example: Toggle a Panel from the Script Manager Menu

Use `gmMenu.register()` to toggle a panel from the script manager's menu:

```ts
import { gmMenu } from '@makoojs/cli/monkey';

gmMenu.register('Show / hide panel', () => {
  const panel = core.injection('panel');
  if (panel.status === 'idle') panel.start();
  else panel.stop();
});
```

## Close a Component from Inside Itself

Call `useInjection()` inside a component to access control methods for its owning injection:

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
```tsx [Preact]
import { useInjection } from '@makoojs/preact';

export default function Panel() {
  const injection = useInjection();
  return <button type="button" onClick={injection.stop}>Close</button>;
}
```
```svelte [Svelte]
<script lang="ts">
import { useInjection } from '@makoojs/svelte';

const injection = useInjection();
</script>

<button type="button" onclick={injection.stop}>Close</button>
```
:::

Calling `stop()` unmounts the component, so it cannot call `start()` on itself afterward. To reopen it, call `core.injection(name).start()` from outside the component.

## Choose Whether to Stop or Remove

| Method | Result |
| --- | --- |
| `stop()` | Stops the current run and unmounts the component while keeping the registration so `start()` can be called again |
| `remove()` | Stops the run and unregisters the injection; the name is released immediately for future declarations |

`remove()` releases the name right away and returns `void`. If cleanup is asynchronous, `status` stays `stopping` until cleanup settles, at which point the instance emits `injection-removed`. Any cleanup errors are recorded on `lastError` and logged to the console.

## Control Each Child Injections

An Each Injection exposes its active Child Injections on `children` (mounted Children in document order, followed by failed Children). Read `children` again whenever you need the latest snapshot:

```ts
const badges = core.injection('badges');

if (badges.kind === 'component-each') {
  for (const child of badges.children) {
    console.log(child.name, child.status);
  }
  badges.children[0]?.stop();
}
```

A Child Injection only provides `stop()`, not `start()` or `remove()`. A Child that unmounts when its element is removed or is stopped exits `children`; a failed Child stays in the list until its element leaves the DOM or the group stops. After `stop()` is called on a Child, its host element will not be mounted again until the parent Each Injection is stopped and restarted; for other cases, see [Injection Lifecycle](./lifecycle.md#each-injections-and-child-injections).

Child Injection names follow the pattern `groupName#sequence` (for example `badges#0`), where the sequence starts at 0 and increments without reuse.

Subscribing to an Each Injection with `subscribe()` notifies you when a Child enters or leaves `children`, but not when the same Children only change DOM order; see [Read Injection Status](./status.md).

## Change an Injection's Configuration

To replace the configuration of a registered injection, call `remove()` on the existing object, pass the new declaration to `core.apply()`, and look up the new object:

```ts
const oldPanel = core.injection('panel');
oldPanel.remove();

core.apply([
  inject({
    name: 'panel',
    injectAt: '#new-container',
    component: Panel
  })
]);

const newPanel = core.injection('panel');
```

`oldPanel` remains bound to the removed registration and never controls `newPanel`. The new declaration can be applied immediately; if the old injection is still finishing async cleanup, the new injection stays `idle` until that cleanup completes.

## Dispose the Core Instance

Call `dispose()` to stop and remove all injections registered on the instance:

```ts
core.dispose();
```

`dispose()` returns `void`, and repeated calls are ignored. Once all removals settle (including any earlier `remove()` calls still finishing cleanup), Core emits `instance-disposed` through `observe()`. If any cleanup fails during disposal, Core logs an aggregate `MAKOO_INSTANCE_CLEANUP_FAILED` error to the console and attaches it to the notice.

After disposal, calling `apply()`, `injection()`, `listener()`, or `observe()` throws `MAKOO_INSTANCE_DISPOSED`.

## Next Steps

- [Read Injection Status](./status.md): subscribe to status changes inside or outside components, and inspect errors and attached listeners.
- [Injection Lifecycle](./lifecycle.md): review status transitions during stop, removal, and cleanup failure.
- [Core API](../api/core.md): look up instance methods and injection object types.
