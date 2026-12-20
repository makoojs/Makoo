# @makoojs/svelte

<p>
  <a href="https://www.npmjs.com/package/@makoojs/svelte"><img alt="npm" src="https://img.shields.io/npm/v/@makoojs/svelte?style=flat-square"></a>
  <a href="https://github.com/makoojs/Makoo/blob/main/LICENSE"><img alt="License" src="https://img.shields.io/badge/License-MIT-yellow?style=flat-square"></a>
</p>

<p>
  <a href="https://makoojs.github.io/Makoo/api/svelte">API Reference</a> •
  <a href="https://github.com/makoojs/Makoo">Makoo</a> •
  <a href="https://github.com/makoojs/Makoo/blob/main/packages/svelte/README.CN.md">中文</a>
</p>

The Svelte adapter for Makoo. It lets [`@makoojs/core`](https://www.npmjs.com/package/@makoojs/core) mount Svelte components onto web pages, and provides functions for reading status and controlling the injection from inside components.

Each mount creates a component instance in its own container using Svelte's `mount()`. Requires Svelte 5.13 or later.

## Installation

```sh
pnpm add @makoojs/svelte @makoojs/core svelte
```

> [!TIP]
> Svelte projects created with `pnpm dlx @makoojs/create-makoo` already include it; no separate installation is needed.

## Usage

### Mount a Component

```ts
import { createMakoo, inject } from '@makoojs/core';
import { svelteAdapter } from '@makoojs/svelte';
import Panel from './Panel.svelte';

const core = createMakoo();

core.apply([
  inject({ name: 'panel', injectAt: 'body', component: Panel, adapter: svelteAdapter })
]);
```

Svelte components always need `adapter: svelteAdapter`: `makoo()` from [`@makoojs/cli`](https://www.npmjs.com/package/@makoojs/cli) does not detect them at build time.

### Stop the Injection from a Component

```svelte
<script lang="ts">
  import { useInjection } from '@makoojs/svelte';

  const injection = useInjection();
</script>

<aside>
  <button onclick={() => injection.stop()}>Close</button>
</aside>
```

`useAttachedListener(name)` returns an attached listener's `name` and `status`. `useListener(name)` returns a standalone listener's `status` and `lastError` along with its `start()`, `stop()`, and `remove()`. These fields are reactive when read in markup, `$derived`, or `$effect`; read them through the returned object instead of destructuring it, because destructuring captures a one-time snapshot. To follow a changing name, pass a getter such as `() => name`; the listener is looked up again only when the name changes. After a standalone listener is removed, `useListener` keeps pointing at that registration, and its `start()` throws `MAKOO_INJECTION_REMOVED`.

Call these functions during component initialization, at the top level of `<script>`. Outside a component mounted by Makoo they throw `MAKOO_SVELTE_HOOK_OUTSIDE_COMPONENT`.

### Unmounting

The adapter unmounts components with Svelte's `unmount()` and does not play outro transitions. If an `onDestroy` callback throws, the `onDestroy` callbacks after it don't run, the same as in Svelte itself. That error, like one thrown from an `$effect` teardown, is handled as a cleanup failure; see [Control Injections and Read Status](https://github.com/makoojs/Makoo/blob/main/packages/core/README.md#control-injections-and-read-status).

## Documentation

- [Svelte API](https://makoojs.github.io/Makoo/api/svelte): `svelteAdapter`, `useInjection()`, `useAttachedListener()`, and `useListener()`.
- [Mount Components](https://makoojs.github.io/Makoo/docs/injection): choosing a mount position, passing props, and common patterns.
