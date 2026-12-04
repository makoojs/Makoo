# @makoojs/react

<p>
  <a href="https://www.npmjs.com/package/@makoojs/react"><img alt="npm" src="https://img.shields.io/npm/v/@makoojs/react?style=flat-square"></a>
  <a href="https://github.com/makoojs/Makoo/blob/main/LICENSE"><img alt="License" src="https://img.shields.io/badge/License-MIT-yellow?style=flat-square"></a>
</p>

<p>
  <a href="https://makoojs.github.io/Makoo/api/react">API Reference</a> •
  <a href="https://github.com/makoojs/Makoo">Makoo</a> •
  <a href="https://github.com/makoojs/Makoo/blob/main/packages/react/README.CN.md">中文</a>
</p>

The React adapter for Makoo. It lets [`@makoojs/core`](https://www.npmjs.com/package/@makoojs/core) mount React components onto web pages, and provides hooks for reading status and controlling the injection from inside components.

Each mount creates a separate React root on the component container. Requires React 19 or later.

## Installation

```sh
pnpm add @makoojs/react @makoojs/core react react-dom
```

> [!TIP]
> React projects created with `pnpm dlx @makoojs/create-makoo` already include it; no separate installation is needed.

## Usage

### Choose the Adapter

```ts
import { createMakoo, inject } from '@makoojs/core';
import { reactAdapter } from '@makoojs/react';
import Panel from './Panel';

const core = createMakoo();

core.apply([
  inject({ name: 'panel', injectAt: 'body', adapter: reactAdapter, component: Panel })
]);
```

### Stop the Injection from a Component

```tsx
import { useInjection } from '@makoojs/react';

export default function Panel() {
  const injection = useInjection();

  return (
    <aside>
      <button onClick={() => injection.stop()}>Close</button>
    </aside>
  );
}
```

`useAttachedListener(name)` subscribes to an attached listener's status, while `useListener(name)` subscribes to a standalone listener's `status` and `lastError`. React releases both subscriptions on unmount.

## Documentation

- [React API](https://makoojs.github.io/Makoo/api/react): `reactAdapter`, `useInjection()`, `useAttachedListener()`, and `useListener()`.
- [Mount Components](https://makoojs.github.io/Makoo/docs/injection): choosing a mount position, passing props, and common patterns.
