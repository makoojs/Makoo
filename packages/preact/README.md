# @makoojs/preact

<p>
  <a href="https://www.npmjs.com/package/@makoojs/preact"><img alt="npm" src="https://img.shields.io/npm/v/@makoojs/preact?style=flat-square"></a>
  <a href="https://github.com/makoojs/Makoo/blob/main/LICENSE"><img alt="License" src="https://img.shields.io/badge/License-MIT-yellow?style=flat-square"></a>
</p>

<p>
  <a href="https://makoojs.github.io/Makoo/api/preact">API Reference</a> •
  <a href="https://github.com/makoojs/Makoo">Makoo</a> •
  <a href="https://github.com/makoojs/Makoo/blob/main/packages/preact/README.CN.md">中文</a>
</p>

The Preact adapter for Makoo. It lets [`@makoojs/core`](https://www.npmjs.com/package/@makoojs/core) mount Preact components onto web pages, and provides hooks for reading status and controlling the injection from inside components.

Each mount renders the component into its own container with Preact's `render()`. Requires Preact 10 or later.

## Installation

```sh
pnpm add @makoojs/preact @makoojs/core preact
```

> [!TIP]
> Preact projects created with `pnpm dlx @makoojs/create-makoo` already include it; no separate installation is needed.

## Usage

### Mount a Component

```ts
import { createMakoo, inject } from '@makoojs/core';
import Panel from './Panel';

const core = createMakoo();

core.apply([
  inject({ name: 'panel', injectAt: 'body', component: Panel })
]);
```

When building with `makoo()` from [`@makoojs/cli`](https://www.npmjs.com/package/@makoojs/cli), Preact components are wired to `preactAdapter` automatically. If you build without `makoo()`, or export the component indirectly (such as a destructured export or one assigned after declaration), pass `adapter: preactAdapter` explicitly.

### Stop the Injection from a Component

```tsx
import { useInjection } from '@makoojs/preact';

export default function Panel() {
  const injection = useInjection();

  return (
    <aside>
      <button onClick={() => injection.stop()}>Close</button>
    </aside>
  );
}
```

`useAttachedListener(name)` returns an attached listener's `name` and current `status`. `useListener(name)` returns a standalone listener's `status` and `lastError` along with its `start()`, `stop()`, and `remove()`; it looks up the listener on first render and again only when `name` changes. After the listener is removed, the hook keeps pointing at that registration, and its `start()` throws `MAKOO_INJECTION_REMOVED`. Both hooks re-render the component when the status changes and unsubscribe on unmount.

These hooks must be called inside a component mounted by Makoo; elsewhere they throw `MAKOO_PREACT_HOOK_OUTSIDE_COMPONENT`.

## Documentation

- [Preact API](https://makoojs.github.io/Makoo/api/preact): `preactAdapter`, `useInjection()`, `useAttachedListener()`, and `useListener()`.
- [Mount Components](https://makoojs.github.io/Makoo/docs/injection): choosing a mount position, passing props, and common patterns.
