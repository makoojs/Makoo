---
description: Subscribe to injection status inside and outside components, and read attached and standalone listener status and errors.
---

# Read Injection Status

Injection objects expose `status` and `lastError`. Outside a component, read or subscribe to them directly. Inside a component, use framework hooks to read listener status.

## Subscribe to an Injection Outside a Component

The `subscribe()` callback receives no arguments. Read the current values from the injection object. It returns an unsubscribe function:

```ts
const panel = core.injection('panel');
const unsubscribe = panel.subscribe(() => {
  console.log(panel.status, panel.lastError);
});
```

Subscribers are notified only when `(status, lastError)` changes. Notifications are sent synchronously before the outermost call (for example, `start()`, `stop()`, or `apply()`) returns, after that call's changes have completed; multiple changes in the same call are coalesced into one notification.

When an injection is removed, subscribers receive a final notification before that call returns only if `(status, lastError)` changed from the last delivered values. Removal alone does not trigger a notification when neither value changed, and there are no further notifications after removal.

An Each Injection's `subscribe()` reports changes only to its own `status` or `lastError`; changes to `children` do not trigger a notification. Read `children` again when needed, or subscribe to individual Child Injections.

Call `unsubscribe()` when you no longer need notifications.

## Read an Attached Listener Outside a Component

Attached listener status is available in the Component Injection object's `attachedListeners`. Check `kind` before reading the listener:

```ts
const panel = core.injection('panel');

if (panel.kind === 'component') {
  const titleListener = panel.attachedListeners['title-click'];
  if (titleListener) {
    console.log(titleListener.status, titleListener.lastError);
  }
}
```

`attachedListeners` is a read-only view. An attached listener does not have its own `start()`, `stop()`, or `remove()`.

## Read an Attached Listener Inside a Component

`useAttachedListener(name)` returns the listener name and reactive status. Vue returns a read-only `Ref`, which is automatically unwrapped when a top-level variable is read in a template. React returns a plain value and re-renders the component when the status changes.

::: code-group
```vue [Vue]
<script setup lang="ts">
import { useAttachedListener } from '@makoojs/vue';

const { status: titleStatus } = useAttachedListener('title-click');
</script>

<template>
  <p>Title listener: {{ titleStatus }}</p>
</template>
```
```tsx [React]
import { useAttachedListener } from '@makoojs/react';

export default function Panel() {
  const { status: titleStatus } = useAttachedListener('title-click');
  return <p>Title listener: {titleStatus}</p>;
}
```
:::

Calling this inside an Each Child Injection, or passing a listener name that was not declared, throws the framework's corresponding `MAKOO_VUE_LISTENER_NOT_FOUND` or `MAKOO_REACT_LISTENER_NOT_FOUND`.

## Read a Standalone Listener Inside a Component

Read a standalone listener with `useListener(name)`. It provides the current status, `lastError`, and control methods:

::: code-group
```vue [Vue]
<script setup lang="ts">
import { useListener } from '@makoojs/vue';

const { status: escapeStatus, stop } = useListener('escape');
</script>

<template>
  <p>Escape listener: {{ escapeStatus }}</p>
  <button type="button" @click="stop">Pause listener</button>
</template>
```
```tsx [React]
import { useListener } from '@makoojs/react';

export default function ListenerStatus() {
  const escape = useListener('escape');
  return (
    <section>
      <p>Escape listener: {escape.status}</p>
      <button type="button" onClick={escape.stop}>Pause listener</button>
    </section>
  );
}
```
:::

`useListener()` can only read a standalone listener in the current Core instance. If the name does not exist or belongs to an attached listener, it throws `MAKOO_INJECTION_NOT_FOUND`.

A component cannot read its own status through hooks. `useInjection()` only provides control methods for the current injection. Outside the component, retrieve the object with `core.injection(name)` and read `status` and `lastError`.

## Next Steps

- [Control Injections](./control.md): start, stop, or remove injections and listeners.
- [Error Categories and Handling](./errors.md): learn when errors are written to `lastError` or sent as diagnostic notices.
- [Status API](../api/status.md): look up injection status types and the subscription interface.
