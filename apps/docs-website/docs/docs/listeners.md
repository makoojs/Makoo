---
description: Declare standalone listeners on host elements or attached listeners that start and stop with a component.
---

# Listen to Page Events

Host listeners bind DOM events on elements owned by the host page, such as site buttons, inputs, or video players. For elements inside your own components, use your framework's built-in event handling.

## Declare a Standalone Listener

Pass `listen()` directly to `core.apply()` to register a standalone listener on the Core instance without a component:

```ts
import { createMakoo, listen } from '@makoojs/core';

const core = createMakoo();
core.apply([
  listen({
    name: 'page-click',
    listenAt: 'body',
    type: 'click',
    callback(event) {
      console.log('Clicked:', event.target);
    }
  })
]);
```

`listenAt` is the CSS selector for the target element, and `type` is the DOM event type. Set `capture: true` to listen during the capture phase.

`listenAt` binds to the first matching element. While the target element is not yet in the DOM, the listener stays in `waiting`. The default wait timeout is 15 seconds and can be adjusted via `timeout` (in milliseconds).

In a regular function callback, `this` points to the listener target; in an arrow function, read `event.currentTarget`:

```ts
listen({
  name: 'video-play',
  listenAt: 'video',
  type: 'play',
  callback(event) {
    const video = event.currentTarget;
    if (video instanceof HTMLVideoElement) console.log(video.currentSrc);
  }
});
```

## Pause or Remove a Standalone Listener

Retrieve a standalone listener outside components with `core.listener(name)`, then call `stop()` to unbind it or `start()` to bind it again. Control methods return `void`; inspect `status` and `lastError` directly on the listener object:

```ts
const clicks = core.listener('page-click');

clicks.stop();
console.log(clicks.status, clicks.lastError);
clicks.start();
```

Call `remove()` to unregister the listener and free its name for future declarations.

## Listen Alongside a Component

Place `listen()` inside a component declaration's `listeners` array to create an attached listener. An attached listener starts looking for its target only after the component finishes mounting, and unbinds automatically when the component stops:

```ts
import { createMakoo, inject, listen } from '@makoojs/core';

const core = createMakoo();
core.apply([
  inject({
    name: 'search-preview',
    injectAt: 'body',
    component: SearchPreview,
    listeners: [
      listen({
        name: 'search-input',
        listenAt: 'input[name="q"]',
        type: 'input',
        callback(event) {
          const input = event.currentTarget;
          if (input instanceof HTMLInputElement) console.log(input.value);
        }
      })
    ]
  })
]);
```

Attached listeners are tied to their owning component: they have no separate `start()`, `stop()`, or `remove()` methods and inherit the component's `reinject` setting. To stop an attached listener, stop its owning component.

Attached listener names must be unique within a component; duplicate names cause `apply()` to throw `MAKOO_INJECTION_NAME_CONFLICT`.

## Read Listener Status Inside a Component

Call `useAttachedListener(name)` inside a component to read `{ name, status }` for one of its attached listeners:

- **Vue**: `status` is a read-only `Ref`
- **React / Preact**: `status` is a plain value that triggers a re-render when it changes
- **Svelte**: the returned object exposes reactive getters; read `search.status` directly

::: code-group
```vue [Vue]
<script setup lang="ts">
import { useAttachedListener } from '@makoojs/vue';

const { status: searchStatus } = useAttachedListener('search-input');
</script>

<template>
  <p>Search field listener: {{ searchStatus }}</p>
</template>
```
```tsx [React]
import { useAttachedListener } from '@makoojs/react';

export default function SearchPreview() {
  const { status: searchStatus } = useAttachedListener('search-input');
  return <p>Search field listener: {searchStatus}</p>;
}
```
```tsx [Preact]
import { useAttachedListener } from '@makoojs/preact';

export default function SearchPreview() {
  const { status: searchStatus } = useAttachedListener('search-input');
  return <p>Search field listener: {searchStatus}</p>;
}
```
```svelte [Svelte]
<script lang="ts">
import { useAttachedListener } from '@makoojs/svelte';

const search = useAttachedListener('search-input');
</script>

<p>Search field listener: {search.status}</p>
```
:::

Calling `useAttachedListener()` inside an Each Child Injection or with an undeclared listener name throws `MAKOO_ATTACHED_LISTENER_NOT_FOUND`.

Components can also read and control standalone listeners with `useListener(name)`. Unmounting the component releases the hook's subscription while leaving the standalone listener running.

## When the Target Is Replaced

By default, a standalone listener enters `failed` if its target element is removed from the DOM. Set `reinject: true` to have it search for and bind to a replacement element; attached listeners follow their owning component's `reinject` setting. See [Handle Node Replacement](./reinject.md).

## When the Callback Errors

If an event callback throws synchronously or returns a rejected Promise, Makoo logs the error to the console and emits a `diagnostic` notice via `core.observe()`. The listener remains bound, and callback errors do not alter `status` or `lastError`.

## Next Steps

- [Read Injection Status](./status.md): inspect listener status, errors, and subscriptions.
- [Control Injections](./control.md): start, stop, and remove Component and Each Injections.
- [Handle Node Replacement](./reinject.md): recover when host targets are replaced.
