---
description: Declare standalone listeners or attached listeners that run with a component.
---

# Listen to Page Events

Host listeners are bound to page elements, such as the site's own buttons, inputs, or videos. Use Vue or React event handlers for events on elements inside your component.

## Declare a Standalone Listener

Put a `listen()` declaration directly in `core.apply()`. A standalone listener belongs to the Core instance and does not need a component adapter:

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

`listenAt` is the CSS selector for the listener target, and `type` is the DOM event type. Set `capture: true` to handle the event during the capture phase.

`listenAt` binds the first matching element. If the target has not appeared, the listener stays `waiting`; the default wait is 15 seconds and can be changed with `timeout` in milliseconds.

A regular function callback has the listener target as `this`. An arrow function can read it through `event.currentTarget`:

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

Get the standalone listener object outside the Core instance and call `stop()` or `start()`. Control methods return `void`; read its status and error directly:

```ts
const clicks = core.listener('page-click');

clicks.stop();
console.log(clicks.status, clicks.lastError);
clicks.start();
```

Call `remove()` to unregister the listener. After removal, its name can be used for a new listener.

## Listen Alongside a Component

Put a `listen()` declaration in a component's `listeners` to create an attached listener. It starts looking for its target after the component mounts and unbinds when the component stops:

```ts
import { createMakoo, inject, listen } from '@makoojs/core';
import { vueAdapter } from '@makoojs/vue';
import SearchPreview from './SearchPreview.vue';

const core = createMakoo();
core.apply([
  inject({
    name: 'search-preview',
    injectAt: 'body',
    adapter: vueAdapter,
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

An attached listener belongs to its component and cannot be started, stopped, or removed separately. Stop the owning component to stop it. An attached listener uses the component's `reinject` setting.

Attached listener names must be unique within their component. A duplicate makes `apply()` throw `MAKOO_INJECTION_NAME_CONFLICT`.

## Read Listener Status Inside a Component

`useAttachedListener(name)` reads the status of an attached listener on the current component. Vue returns a read-only `Ref`; React returns a reactive plain value:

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
:::

Calling the hook inside an Each Child Injection or with a name that is not declared throws `MAKOO_VUE_LISTENER_NOT_FOUND` or `MAKOO_REACT_LISTENER_NOT_FOUND`.

A component can also use `useListener(name)` to read and control a standalone listener. When the component unmounts, the hook subscription is released, but the standalone listener keeps running.

## When the Target Is Replaced

By default, a standalone listener fails when its target leaves the page. Set `reinject: true` to make it look for the target again. An attached listener uses its owning component's `reinject` setting. See [Handle Node Replacement](./reinject.md).

## When the Callback Errors

If an event callback throws or returns a rejected Promise, Makoo reports the error to the console and through an instance diagnostic. The listener stays bound; the callback error does not change its status or write to `lastError`.

## Next Steps

- [Read Injection Status](./status.md): read listener status, errors, and control methods.
- [Control Injections](./control.md): control Component Injections and Each Injections.
- [Handle Node Replacement](./reinject.md): handle targets leaving the page.
