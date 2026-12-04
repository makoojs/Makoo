---
description: Inject Vue or React components and mount them to one or more page elements.
---

# Mount Components

An injection mounts a Vue or React component to the page DOM. This page explains how to declare one component, choose a mount target, and create Child Injections for multiple matching elements.

## Declare a Single Component

Create a Core instance in the browser entry and pass the adapter object directly to `inject()`:

::: code-group
```ts [Vue]
import { createMakoo, inject } from '@makoojs/core';
import { vueAdapter } from '@makoojs/vue';
import Badge from './Badge.vue';

const core = createMakoo();
core.apply([
  inject({
    name: 'badge',
    injectAt: '#header',
    adapter: vueAdapter,
    component: Badge
  })
]);
```
```ts [React]
import { createMakoo, inject } from '@makoojs/core';
import { reactAdapter } from '@makoojs/react';
import Badge from './Badge';

const core = createMakoo();
core.apply([
  inject({
    name: 'badge',
    injectAt: '#header',
    adapter: reactAdapter,
    component: Badge
  })
]);
```
:::

`name` must be unique within a Core instance. `injectAt` is the CSS selector for the mount target. The component and adapter object must belong to the same framework.

## Choose the Mount Target

1. Press F12 on the target page to open the developer tools, and select the element where you want the component.
2. Right-click the element and choose Copy, then Copy selector.
3. Write the copied selector in `injectAt`.

Core uses the first matching element and appends a component container inside it. To handle every matching element, use an [Each Injection](#mount-on-every-matching-element). A floating panel can mount to `body` and use `position: fixed`.

## Pass Data to the Component

`props` are passed to the root component. Vue and React components declare and read props using their respective framework conventions:

```ts
inject({
  name: 'badge',
  injectAt: '#header',
  adapter: vueAdapter,
  component: Badge,
  props: { label: 'Makoo' }
});
```

To update a Vue component from outside, put changing data in a property of a `reactive()` object, then pass that object as a prop:

The following snippet uses the `core`, `vueAdapter`, and `Badge` declared above.

```ts
import { reactive } from 'vue';

const state = reactive({ label: 'Loading' });
core.apply([
  inject({
    name: 'badge',
    injectAt: '#header',
    adapter: vueAdapter,
    component: Badge,
    props: { state }
  })
]);

state.label = 'Ready';
```

## Wait for a Mount Target

When the target has not appeared yet, the component status is `waiting`. The default wait is 15 seconds. Set `timeout` in milliseconds to change the wait limit:

```ts
inject({
  name: 'badge',
  injectAt: '#comments',
  adapter: vueAdapter,
  component: Badge,
  timeout: 60000
});
```

After the timeout, the status is `failed` and `lastError.code` is `MAKOO_TARGET_WAIT_TIMEOUT`. If the target appears only after a user action, call `core.injection('badge').start()` at the appropriate time.

## Handle a Replaced Mount Target

A single-page app may remove the mount target and create a new element. To make the component follow the new element, set `reinject: true` in the declaration. See [Handle Node Replacement](./reinject.md).

## Mount on Every Matching Element

Use `injectEach()` to create a Child Injection for every current and future matching element:

::: code-group
```ts [Vue]
import { createMakoo, injectEach } from '@makoojs/core';
import { vueAdapter } from '@makoojs/vue';
import Badge from './Badge.vue';

const core = createMakoo();
core.apply([
  injectEach({
    name: 'badges',
    injectAt: '.comment .author',
    adapter: vueAdapter,
    component: Badge
  })
]);
```
```ts [React]
import { createMakoo, injectEach } from '@makoojs/core';
import { reactAdapter } from '@makoojs/react';
import Badge from './Badge';

const core = createMakoo();
core.apply([
  injectEach({
    name: 'badges',
    injectAt: '.comment .author',
    adapter: reactAdapter,
    component: Badge
  })
]);
```
:::

An Each Injection has no wait timeout, `reinject`, or attached listeners. When there are no matching elements, it stays `collecting` and keeps looking. Child Injection statuses are `idle`, `mounted`, or `failed`, and they appear in the Each Injection's `children` in document order.

After a Child Injection leaves the page cleanly, it becomes `idle` and retires from `children`. If the element is reinserted before Core's observer detects that it is disconnected, the current Child Injection continues to be used. To control a Child Injection, see [Control Each Child Injections](./control.md#control-each-child-injections).

## Next Steps

- [Listen to Page Events](./listeners.md): declare attached or standalone listeners.
- [Control Injections](./control.md): start, stop, and remove Component Injections.
- [Read Injection Status](./status.md): subscribe to status and read errors.
