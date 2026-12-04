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

It doesn't depend on any frontend framework; components are mounted through the adapters provided by [`@makoojs/vue`](https://www.npmjs.com/package/@makoojs/vue) or [`@makoojs/react`](https://www.npmjs.com/package/@makoojs/react).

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
import { vueAdapter } from '@makoojs/vue';
import Panel from './Panel.vue';

const core = createMakoo();

core.apply([
  inject({
    name: 'panel',
    injectAt: '#sidebar',
    adapter: vueAdapter,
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

### Mount on Every Match

`injectEach()` mounts the same component on every element matching `injectAt`, including elements that appear later, and keeps watching while nothing matches:

```ts
import { injectEach } from '@makoojs/core';
import { vueAdapter } from '@makoojs/vue';
import Badge from './Badge.vue';

core.apply([
  injectEach({
    name: 'badges',
    injectAt: '.comment .author',
    adapter: vueAdapter,
    component: Badge
  })
]);
```

### Control Injections and Read Status

Get injections by name with `core.injection(name)` for Components and Each Injections, or `core.listener(name)` for Standalone Listeners. Use `kind` to distinguish a Component (`component`) from an Each Injection (`component-each`). An Each Injection lists its Children in document order through `children`.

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

The top-level injection controls `start()`, `stop()`, and `remove()` return nothing. Read the outcome of `start()` and `stop()` from `status` and `lastError`; after `remove()`, the name is no longer registered on the instance.

## Documentation

- [Core Instance](https://makoojs.github.io/Makoo/api/instance): `createMakoo()` and the methods on the instance.
- [Declarations](https://makoojs.github.io/Makoo/api/declarations): all fields of `inject()`, `injectEach()`, and `listen()`.
- [Control and Status](https://makoojs.github.io/Makoo/api/status): starting, stopping, removing, and what each status value means.
- [Errors and Error Codes](https://makoojs.github.io/Makoo/api/errors): error categories and how to handle them.
