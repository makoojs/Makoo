# @makoojs/core

<p>
  <a href="https://www.npmjs.com/package/@makoojs/core"><img alt="npm" src="https://img.shields.io/npm/v/@makoojs/core?style=flat-square"></a>
  <a href="https://github.com/makoojs/Makoo/blob/main/LICENSE"><img alt="License" src="https://img.shields.io/badge/License-MIT-yellow?style=flat-square"></a>
</p>

<p>
  <a href="https://makoojs.github.io/Makoo/api/core">API Reference</a> •
  <a href="https://github.com/makoojs/Makoo">Makoo</a> •
  <a href="https://github.com/makoojs/Makoo/blob/main/packages/core/README.CN.md">中文</a>
</p>

The core package of Makoo, running in the browser. You use it to create a Core instance, declare components and page event listeners, then control them and read their status. Waiting for target elements, mounting, recovery after node replacement, and cleanup all happen here.

It doesn't depend on any frontend framework. Component mounting is handled by a framework adapter: [`@makoojs/vue`](https://www.npmjs.com/package/@makoojs/vue), [`@makoojs/react`](https://www.npmjs.com/package/@makoojs/react), [`@makoojs/preact`](https://www.npmjs.com/package/@makoojs/preact), or [`@makoojs/svelte`](https://www.npmjs.com/package/@makoojs/svelte).

## Installation

```sh
pnpm add @makoojs/core
```

> [!TIP]
> Projects created with `pnpm dlx @makoojs/create-makoo` already include it; no separate installation is needed.

## Usage

### Declare Components and Listeners

```ts
import { createMakoo, inject, listen } from '@makoojs/core';
import Panel from './Panel.vue';

const core = createMakoo();

core.apply([
  inject({
    name: 'panel',
    injectAt: '#sidebar',
    component: Panel,
    // remount after the site replaces #sidebar
    reinject: true,
    listeners: [
      // attached listener: starts and stops with panel
      listen({
        name: 'search',
        listenAt: '#search-form',
        type: 'submit',
        callback: () => console.log('Search submitted')
      })
    ]
  }),
  // standalone listener: doesn't belong to any component
  listen({
    name: 'escape',
    listenAt: 'body',
    type: 'keydown',
    callback: (event) => {
      if ((event as KeyboardEvent).key === 'Escape') console.log('Escape pressed');
    }
  })
]);
```

> [!NOTE]
> When building with `makoo()` from [`@makoojs/cli`](https://www.npmjs.com/package/@makoojs/cli), exported Vue, React, and Preact components are wired to their framework's adapter automatically. Outside `makoo()`, or for components that can't be detected automatically (Svelte components included), `inject()` and `injectEach()` throw `MAKOO_ADAPTER_UNRESOLVED`; pass `adapter` explicitly (for example, `adapter: vueAdapter`).

### Mount on Every Match

`injectEach()` mounts the same component on every element matching `injectAt`, including elements that appear later, and keeps watching while nothing matches:

```ts
import { injectEach } from '@makoojs/core';
import Badge from './Badge.vue';

core.apply([
  injectEach({
    name: 'badges',
    injectAt: '.comment .author',
    component: Badge
  })
]);
```

### Control Injections and Read Status

Get injections by name with `core.injection(name)` for Components and Each Injections, or `core.listener(name)` for Standalone Listeners. Use `kind` to distinguish a Component (`component`) from an Each Injection (`component-each`). An Each Injection lists its mounted Children in document order through `children`, followed by failed Children (unsorted), each kept until a scan observes its element disconnected or the group stops; subscribers are notified when members enter or leave the list.

```ts
const panel = core.injection('panel');
const escape = core.listener('escape');

panel.subscribe(() => {
  console.log(panel.status, panel.lastError);
});

panel.stop();
panel.start();
escape.stop();
```

The top-level injection controls `start()`, `stop()`, and `remove()` return nothing; read the outcome of `start()` and `stop()` from `status` and `lastError`. `remove()` releases the name right away, so the same name can be passed to `apply()` again immediately.

Components mount and unmount asynchronously. While a mount is in flight, a Component stays in `waiting` and an Each Child stays in `idle` (not yet in `children`). After `stop()` or `remove()`, the injection stays in `stopping` until its teardown finishes, including any in-flight mount or unmount. A `start()` called during `stopping` (when not removed or disposed) runs once teardown finishes, and an injection applied under a removed name waits for the old one's teardown to finish before it starts.

When cleanup fails, for example because the component throws while unmounting, the injection enters `failed` with `MAKOO_INJECTION_CLEANUP_FAILED` in `lastError`, and the unmount error appears in its `errors` as `MAKOO_UNMOUNT_FAILED`. The host element is then locked, and later starts don't mount on it again. In an Each Injection, the Child that failed enters `failed`, and its element is skipped from then on.

## Documentation

- [Core Instance](https://makoojs.github.io/Makoo/api/instance): `createMakoo()` and the methods on the instance.
- [Declarations](https://makoojs.github.io/Makoo/api/declarations): all fields of `inject()`, `injectEach()`, and `listen()`.
- [Control and Status](https://makoojs.github.io/Makoo/api/status): starting, stopping, removing, and what each status value means.
- [Errors and Error Codes](https://makoojs.github.io/Makoo/api/errors): error categories and how to handle them.
