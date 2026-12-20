---
description: Subscribe to injection status inside and outside components, and inspect attached and standalone listener status and errors.
---

# Read Injection Status

Every injection object exposes `status` and `lastError`. Outside components, read these properties directly or subscribe with `subscribe()`. Inside components, use framework hooks to read listener status.

## Subscribe to an Injection Outside a Component

`subscribe()` takes a zero-argument callback and returns an unsubscribe function. When the callback runs, read the latest `status` and `lastError` directly from the injection object:

```ts
const panel = core.injection('panel');
const unsubscribe = panel.subscribe(() => {
  console.log(panel.status, panel.lastError);
});
```

Notification rules:

- Subscribers are called only when `(status, lastError)` changes.
- Before an outermost synchronous call (such as `start()`, `stop()`, or `apply()`) returns, multiple transitions within that call are coalesced into a single synchronous notification.
- After `remove()` is called, subscribers still receive `(status, lastError)` updates while async cleanup is running; notifications stop once cleanup finishes.
- On an Each Injection, `subscribe()` also fires when a Child enters or leaves `children` (reordering the same Children does not trigger a notification). To track a specific Child's status, call `subscribe()` on that Child directly.

Call `unsubscribe()` when you no longer need updates.

## Read an Attached Listener Outside a Component

A Component Injection exposes its attached listeners through the read-only `attachedListeners` map. Narrow the object with `kind === 'component'` before reading a listener by name:

```ts
const panel = core.injection('panel');

if (panel.kind === 'component') {
  const titleListener = panel.attachedListeners['title-click'];
  if (titleListener) {
    console.log(titleListener.status, titleListener.lastError);
  }
}
```

Attached listeners start and stop with their owning component and do not have their own `start()`, `stop()`, or `remove()` methods.

## Read an Attached Listener Inside a Component

Inside a component, `useAttachedListener(name)` returns `{ name, status }`:

- **Vue**: `status` is a read-only `Ref` that unwraps automatically when read as a top-level variable in templates
- **React / Preact**: `status` is a plain value that triggers a re-render when it changes
- **Svelte**: the returned object exposes reactive getters; read `title.status` directly without destructuring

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
```tsx [Preact]
import { useAttachedListener } from '@makoojs/preact';

export default function Panel() {
  const { status: titleStatus } = useAttachedListener('title-click');
  return <p>Title listener: {titleStatus}</p>;
}
```
```svelte [Svelte]
<script lang="ts">
import { useAttachedListener } from '@makoojs/svelte';

const title = useAttachedListener('title-click');
</script>

<p>Title listener: {title.status}</p>
```
:::

Calling `useAttachedListener()` inside an Each Child Injection or with an undeclared listener name throws `MAKOO_ATTACHED_LISTENER_NOT_FOUND`.

## Read a Standalone Listener Inside a Component

Use `useListener(name)` inside a component to read `status` and `lastError` and call control methods on a standalone listener in the same Core instance:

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
```tsx [Preact]
import { useListener } from '@makoojs/preact';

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
```svelte [Svelte]
<script lang="ts">
import { useListener } from '@makoojs/svelte';

const escape = useListener('escape');
</script>

<section>
  <p>Escape listener: {escape.status}</p>
  <button type="button" onclick={escape.stop}>Pause listener</button>
</section>
```
:::

If the name does not exist or belongs to an attached listener, `useListener()` throws `MAKOO_INJECTION_NOT_FOUND`.

A component does not read its own status via hooks: `useInjection()` only exposes control methods. Read a component's own `status` and `lastError` outside the component via `core.injection(name)`.

## Next Steps

- [Control Injections](./control.md): start, stop, or remove injections and listeners.
- [Error Categories and Handling](./errors.md): see when errors are written to `lastError` versus emitted as diagnostics.
- [Status API](../api/status.md): look up status union types and subscription signatures.
