---
description: Learn about injections, mount targets, component containers, adapters, and listener types.
---

# Core Concepts

Makoo uses **injections** to manage mounting components to the page DOM. This page explains the relationships between declarations, injection objects, adapters, listeners, and status.

## From Declarations to Injections

A Makoo project has two parts:

```text
Node: vite.config.ts → makoo() → development script or .user.js
                                     ↓ the script manager loads it on matching pages
Browser: src/main.ts → createMakoo() → apply([...]) → find targets → mount components / bind events
```

The toolchain compiles the project into a userscript that a script manager can install, and `@match` determines which URLs it runs on. After the script enters the page, `inject()`, `injectEach()`, and `listen()` create declarations. Core starts looking for page elements, mounting components, or binding events only after the declarations are passed to `core.apply()`.

`@match` matches URLs; `injectAt` and `listenAt` match elements within a page. These are two different conditions.

## Three Injection Types

- **Component Injection**: mounts one Vue or React component on the first matching element and manages its attached listeners.
- **Each Injection**: mounts the same component on every matching element. An Each Injection has one name, and `children` lists its current Child Injections in document order.
- **Standalone Listener**: a host event listener that belongs directly to the Core instance and is not attached to a component.

Injection names are unique within one Core instance; names in different instances do not conflict. Retrieve a Component or Each Injection with `core.injection(name)`, and a standalone listener with `core.listener(name)`.

## Injection Objects

Components, Each Injections, and standalone listeners all expose status and control methods through one flat object. A top-level object has `kind`, `name`, `status`, `lastError`, `start()`, `stop()`, `remove()`, and `subscribe()`. Control methods return `void`. The results of `start()` and `stop()` are shown in `status` and `lastError`; after `remove()`, the name is no longer registered on the instance.

```ts
// Assume core is an existing Core instance.
const panel = core.injection('panel');
panel.stop();
console.log(panel.status, panel.lastError);
```

An object is bound to the injection it was retrieved from. After that injection is removed, the old object does not switch to controlling a later injection with the same name.

Each Injection's `children` contains Child Injections with `kind: 'component-child'`, `name`, `status`, `lastError`, `stop()`, and `subscribe()`. A Child Injection has no `start()` or `remove()`, and is not registered under a separate name.

## Pass Adapters as Objects

Declarations receive the framework adapter object directly. Use `vueAdapter` for Vue components and `reactAdapter` for React components:

```ts
import { inject } from '@makoojs/core';
import { vueAdapter } from '@makoojs/vue';
import { reactAdapter } from '@makoojs/react';
import VuePanel from './VuePanel.vue';
import ReactPanel from './ReactPanel';

const declarations = [
  inject({ name: 'vue-panel', injectAt: 'body', adapter: vueAdapter, component: VuePanel }),
  inject({ name: 'react-panel', injectAt: 'body', adapter: reactAdapter, component: ReactPanel })
];
```

Both frameworks can be used in the same project or Core instance. Pass the correct adapter object to each declaration.

`useInjection()` inside a component provides control methods for its owning injection, but not the component's own status. `useAttachedListener()` reads attached listener status, and `useListener()` reads standalone listener status. Read a component's own status from its injection object outside the component.

## Attached and Standalone Listeners

A host listener binds to a page element, such as a site's own button, video, or input. Vue or React handles events on elements inside a component.

- An **attached listener** is written in `inject({ listeners: [...] })`, belongs to the component, and starts and stops with it. Read its status through the Component Injection object's `attachedListeners` or `useAttachedListener(name)` inside the component.
- A **standalone listener** is written directly in `core.apply([...])` and has its own name and control methods. It can keep running after a component closes.

Use an attached listener when an event matters only while a component is shown. Use a standalone listener when it must still receive events after the component closes. An attached listener's failure propagates upward and ends the owning component's round; a standalone listener's failure affects only itself. See [How Failure Affects the Layer Above](./lifecycle.md#how-failure-affects-the-layer-above).

## Mount Targets and Component Containers

The page element found by `injectAt` is the **mount target**. Core creates a **component container** inside the mount target, then the adapter mounts the component into that container. During cleanup, Core removes the container without removing other content from the mount target.

## Status Describes Availability

- Components: `idle`, `waiting`, `mounted`, `failed`
- Each Injections: `idle`, `collecting`, `failed`
- Child Injections: `idle`, `mounted`, `failed`
- Listeners: `idle`, `waiting`, `bound`, `failed`

Status describes whether an injection is currently running, not business events on the page. Clicking a page element does not change a listener's `bound` status. When an event handler throws, Makoo reports a diagnostic and does not write the callback error to the listener's `lastError`.

## Next Steps

- [Mount Components](./injection.md): declare one component or create Child Injections for matching elements.
- [Control Injections](./control.md) and [Read Injection Status](./status.md): learn about flat objects' control methods and status.
- [Injection Lifecycle](./lifecycle.md): learn how a round ends when page elements change.
