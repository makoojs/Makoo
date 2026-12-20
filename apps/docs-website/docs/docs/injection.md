---
description: Mount Vue, React, Preact, or Svelte components to single or multiple host elements with inject and injectEach.
---

# Mount Components

Use `inject()` to mount a component on a single host element, or `injectEach()` to mount a component on every element that matches a selector.

## Declare a Single Component

Create a Core instance in your browser entry and pass declarations to `core.apply()`. Because the `makoo()` Vite plugin tags exported Vue, React, and Preact components at build time, their declarations can usually omit `adapter`; Svelte components require `adapter: svelteAdapter` (see [How Adapters Are Resolved](./concepts.md#how-adapters-are-resolved)):

```ts
core.apply([
  inject({
    name: 'badge',
    injectAt: '#header',
    component: Badge
  })
]);
```

`name` must be unique within the Core instance, and `injectAt` is the CSS selector for the target host element.

## Choose the Mount Target

1. Open DevTools (F12) on the target page and inspect the element where you want to mount your component.
2. Right-click the element and select Copy > Copy selector.
3. Pass that selector to `injectAt`.

`inject()` matches the first element that satisfies the selector and appends a component container inside it. To mount on every matching element instead, use [Each Injection](#mount-on-every-matching-element). Floating UI such as toolbars or modals can mount directly on `body` with `position: fixed`.

## Pass Data to the Component

Pass `props` in the declaration to supply data to the root component. Each framework declares and consumes props using its standard conventions:

```ts
inject({
  name: 'badge',
  injectAt: '#header',
  component: Badge,
  props: { label: 'Makoo' }
});
```

To push external updates into a mounted Vue component, wrap the mutable fields in a `reactive()` object and pass it as a prop:

```ts
import { reactive } from 'vue';

const state = reactive({ label: 'Loading' });
core.apply([
  inject({
    name: 'badge',
    injectAt: '#header',
    component: Badge,
    props: { state }
  })
]);

state.label = 'Ready';
```

## Wait for a Mount Target

While the target element has not yet appeared in the DOM, the component injection stays in `waiting`. The default wait timeout is 15 seconds and can be customized via `timeout` (in milliseconds):

```ts
inject({
  name: 'badge',
  injectAt: '#comments',
  component: Badge,
  timeout: 60000
});
```

If the target does not appear before the timeout elapses, the injection transitions to `failed` with `lastError.code` set to `MAKOO_TARGET_WAIT_TIMEOUT`. For targets that only appear after a user interaction, trigger `core.injection('badge').start()` when that interaction occurs.

## Handle a Replaced Mount Target

Single-page apps often replace DOM subtrees when switching routes or refreshing views. Set `reinject: true` on the declaration to automatically remount the component whenever its target element is replaced; see [Handle Node Replacement](./reinject.md).

## Mount on Every Matching Element

For repeating structures like comment threads or feed cards, `injectEach()` mounts a Child Injection on every element that matches the selector, both now and as new matches are added to the page:

```ts
core.apply([
  injectEach({
    name: 'badges',
    injectAt: '.comment .author',
    component: Badge
  })
]);
```

An Each Injection has no wait timeout, `reinject`, or attached listeners. When no elements match, the group stays in `collecting` and watches for new matches.

Each matched element gets a Child Injection (`idle`, `mounted`, `stopping`, or `failed`):

- `children` lists mounted Children in document order, followed by any failed Children in unspecified order.
- When a host element is removed from the DOM or a Child is stopped, that Child is removed from `children`. A Child that fails during mount or cleanup remains in `children` until its element leaves the DOM or the group stops.
- If an element is removed and reinserted before Core detects the disconnection, the current Child Injection continues to be used. To control individual Child Injections, see [Control Each Child Injections](./control.md#control-each-child-injections).

## Next Steps

- [Listen to Page Events](./listeners.md): declare attached or standalone listeners.
- [Control Injections](./control.md): start, stop, and remove Component Injections.
- [Read Injection Status](./status.md): subscribe to status changes and inspect errors.
