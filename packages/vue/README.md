# @makoojs/vue

<p>
  <a href="https://www.npmjs.com/package/@makoojs/vue"><img alt="npm" src="https://img.shields.io/npm/v/@makoojs/vue?style=flat-square"></a>
  <a href="https://github.com/makoojs/Makoo/blob/main/LICENSE"><img alt="License" src="https://img.shields.io/badge/License-MIT-yellow?style=flat-square"></a>
</p>

<p>
  <a href="https://makoojs.github.io/Makoo/api/vue">API Reference</a> •
  <a href="https://github.com/makoojs/Makoo">Makoo</a> •
  <a href="https://github.com/makoojs/Makoo/blob/main/packages/vue/README.CN.md">中文</a>
</p>

The Vue adapter for Makoo. It lets [`@makoojs/core`](https://www.npmjs.com/package/@makoojs/core) mount Vue components onto web pages, and provides APIs for reading status and controlling the injection from inside components.

Each mount creates a separate Vue app. Requires Vue 3.3 or later.

## Installation

```sh
pnpm add @makoojs/vue @makoojs/core vue
```

> [!TIP]
> Vue projects created with `pnpm dlx @makoojs/create-makoo` already include it; no separate installation is needed.

## Usage

### Mount a Component

```ts
import { createMakoo, inject } from '@makoojs/core';
import Panel from './Panel.vue';

const core = createMakoo();

core.apply([
  inject({ name: 'panel', injectAt: 'body', component: Panel })
]);
```

When building with `makoo()` from [`@makoojs/cli`](https://www.npmjs.com/package/@makoojs/cli), `Panel.vue` is wired to `vueAdapter` automatically. If you build without `makoo()`, or export the component indirectly (such as a destructured export or one assigned after declaration), pass `adapter: vueAdapter` explicitly.

### Stop the Injection from a Component

```vue
<script setup lang="ts">
import { useInjection } from '@makoojs/vue';

const injection = useInjection();
</script>

<template>
  <aside>
    <button @click="injection.stop()">Close</button>
  </aside>
</template>
```

`useAttachedListener(name)` returns an attached listener's `name` and its `status` as a reactive ref. `useListener(name)` returns a standalone listener's `status` and `lastError` as reactive refs along with its `start()`, `stop()`, and `remove()`; the listener is looked up once, during `setup`. After the listener is removed, the returned object keeps pointing at that registration, and its `start()` throws `MAKOO_INJECTION_REMOVED`. Both unsubscribe when the component unmounts.

Call these composables in `setup`. Outside a component mounted by Makoo they throw `MAKOO_VUE_HOOK_OUTSIDE_COMPONENT`; `useAttachedListener()` and `useListener()` also need an active effect scope and otherwise throw `MAKOO_VUE_HOOK_OUTSIDE_SCOPE`.

### Install Vue Plugins

Register plugins such as Pinia or Vue Router through `VuePlugin`, and they are installed automatically on every mount:

```ts
import { createPinia } from 'pinia';
import { VuePlugin } from '@makoojs/vue';

VuePlugin.use(createPinia());
```

Register them before `core.apply()`; components that are already mounted don't get plugins registered later.

## Documentation

- [Vue API](https://makoojs.github.io/Makoo/api/vue): `vueAdapter`, `useInjection()`, `useAttachedListener()`, `useListener()`, and `VuePlugin`.
- [Mount Components](https://makoojs.github.io/Makoo/docs/injection): choosing a mount position, passing props, and common patterns.
