---
description: Understand declarations, injection objects, mount targets, component containers, adapters, and host listeners.
---

# Core Concepts

In Makoo, mounting a component into the host page DOM or binding a host DOM event is managed as an **injection**.

## From Declarations to Injections

A Makoo project spans build time in Node and runtime in the browser:

```text
Node: vite.config.ts → makoo() → development script or .user.js
                                     ↓ the script manager loads it on matching pages
Browser: src/main.ts → createMakoo() → apply([...]) → find targets → mount components / bind events
```

At build time, the toolchain compiles your project into a userscript whose `@match` header controls which URLs the script manager runs it on. Inside the page, `inject()`, `injectEach()`, and `listen()` create plain declaration objects. Core begins searching for host DOM elements, mounting components, and binding events only when those declarations are passed to `core.apply()`.

`@match` filters page URLs, while `injectAt` and `listenAt` select DOM elements inside a matched page.

## Three Injection Types

- **Component Injection (`component`)**: mounts a single Vue, React, Preact, or Svelte component on the first matching host element and manages its attached listeners.
- **Each Injection (`component-each`)**: mounts a component on every matching host element under a single group name and exposes each mounted instance through `children`.
- **Standalone Listener (`listener`)**: binds a host DOM event directly on the Core instance without a component.

Injection names are unique within a single Core instance and isolated across different instances. Look up Component and Each Injections with `core.injection(name)`, and standalone listeners with `core.listener(name)`.

## Injection Objects

Component Injections, Each Injections, and standalone listeners all expose their state and controls on a flat object with `kind`, `name`, `status`, `lastError`, `start()`, `stop()`, `remove()`, and `subscribe()`:

```ts
const panel = core.injection('panel');
panel.stop();
console.log(panel.status, panel.lastError);
```

- `start()`, `stop()`, and `remove()` return `void`; their outcome is reflected in `status` and `lastError`, and `remove()` frees the name immediately.
- Each injection object stays permanently bound to the registration it was created for: after `remove()`, it will never control a new injection registered later under the same name.
- An Each Injection's `children` lists mounted Children in document order, followed by any failed Children in unspecified order. Each Child (`kind: 'component-child'`) has `name`, `status`, `lastError`, `stop()`, and `subscribe()`, without `start()`, `remove()`, or a top-level registered name.

## How Adapters Are Resolved

Declarations for Vue, React, and Preact components can usually omit `adapter`. The `makoo()` Vite plugin tags their exports at build time (`autoAdapter` defaults to `true`; see [Vite Configuration](../api/vite.md#makoooptions)), and `inject()` or `injectEach()` resolves the adapter from that tag when called. Svelte components are not tagged at build time and always require `adapter: svelteAdapter`.

When using a tagged framework, you can also pass `adapter` explicitly to override build-time detection:

```ts
import { inject } from '@makoojs/core';
import { vueAdapter } from '@makoojs/vue';
import Panel from './Panel.vue';

inject({ name: 'panel', injectAt: 'body', component: Panel, adapter: vueAdapter });
```

Destructured exports (such as `export const { Panel } = components`) and uninitialized exports assigned later (such as `export let Panel; Panel = createPanel();`) have no component value at their definition site to tag, so they require an explicit `adapter`. If no adapter can be resolved, `inject()` or `injectEach()` throws `MAKOO_ADAPTER_UNRESOLVED` at the call site; see [Declaration Options](../api/declarations.md).

Because each declaration resolves its adapter independently, a single Core instance can mount components from different frameworks side by side.

Inside a component, `useInjection()` provides control methods for the owning injection without exposing the component's own `status` (read component status outside via `core.injection(name)`). `useAttachedListener()` reads attached listener status, and `useListener()` reads and controls standalone listeners.

## Attached and Standalone Listeners

Host listeners bind to elements owned by the host page (such as site buttons, inputs, or video elements), whereas events inside your component tree are handled by your component framework.

- **Attached listeners** are declared inside `inject({ listeners: [...] })`, belong to that component, and start and stop with it. Inspect their status via `injection.attachedListeners` outside the component or `useAttachedListener(name)` inside it.
- **Standalone listeners** are passed directly to `core.apply([...])` with their own name and control methods, and continue running even when components are closed.

Use an attached listener when an event is relevant only while a component is mounted; use a standalone listener when the listener must stay active while components are closed (such as a shortcut that reopens a panel). Attached listener failures propagate up and stop their owning component, whereas standalone listener failures affect only themselves; see [How Failure Affects the Layer Above](./lifecycle.md#how-failure-affects-the-layer-above).

## Mount Targets and Component Containers

The host element matched by `injectAt` is the **mount target**. Rather than mounting directly onto the mount target, Core appends a dedicated **component container** inside the mount target and hands that container to the framework adapter. During cleanup, Core removes only the component container, leaving the mount target's existing children intact.

## Status Describes Availability

Status values by object kind:

- **Component Injections**: `idle`, `waiting`, `mounted`, `stopping`, `failed`
- **Each Injections**: `idle`, `collecting`, `stopping`, `failed`
- **Child Injections**: `idle`, `mounted`, `stopping`, `failed`
- **Listeners (standalone / attached)**: `idle`, `waiting`, `bound`, `stopping`, `failed`

`status` reflects whether an injection or listener is currently active in the DOM, not business events on the page:

- Firing a click or input event on the page does not change a listener's `bound` status.
- When an event callback throws, Makoo logs the error and emits an instance `diagnostic` notice without modifying the listener's `lastError` or `bound` status.
- A failed Child stays in `children` while its element remains connected; Child failure does not emit a diagnostic.

## Next Steps

- [Mount Components](./injection.md): declare single components or mount across multiple elements with `injectEach()`.
- [Control Injections](./control.md) and [Read Injection Status](./status.md): work with control methods and status subscriptions.
- [Injection Lifecycle](./lifecycle.md): trace how an injection mounts, detects DOM removal, and cleans up.
