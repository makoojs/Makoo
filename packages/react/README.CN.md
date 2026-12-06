# @makoojs/react

<p>
  <a href="https://www.npmjs.com/package/@makoojs/react"><img alt="npm" src="https://img.shields.io/npm/v/@makoojs/react?style=flat-square"></a>
  <a href="https://github.com/makoojs/Makoo/blob/main/LICENSE"><img alt="License" src="https://img.shields.io/badge/License-MIT-yellow?style=flat-square"></a>
</p>

<p>
  <a href="https://makoojs.github.io/Makoo/zh/api/react">API 参考</a> •
  <a href="https://github.com/makoojs/Makoo">Makoo</a> •
  <a href="https://github.com/makoojs/Makoo/blob/main/packages/react/README.md">English</a>
</p>

Makoo 的 React 适配器。它让 [`@makoojs/core`](https://www.npmjs.com/package/@makoojs/core) 能把 React 组件挂载到网页上，并提供在组件内读取状态、控制注入的 hooks。

每次挂载都会在组件容器上创建一个独立的 React root。需要 React 19 及以上。

## 安装

```sh
pnpm add @makoojs/react @makoojs/core react react-dom
```

> [!TIP]
> 用 `pnpm dlx @makoojs/create-makoo` 创建 React 项目时已经装好了它，不需要单独安装。

## 用法

### 选择适配器

```ts
import { createMakoo, inject } from '@makoojs/core';
import { reactAdapter } from '@makoojs/react';
import Panel from './Panel';

const core = createMakoo();

core.apply([
  inject({ name: 'panel', injectAt: 'body', adapter: reactAdapter, component: Panel })
]);
```

### 在组件中停止注入

```tsx
import { useInjection } from '@makoojs/react';

export default function Panel() {
  const injection = useInjection();

  return (
    <aside>
      <button onClick={() => injection.stop()}>关闭</button>
    </aside>
  );
}
```

`useAttachedListener(name)` 会订阅附属监听的状态，`useListener(name)` 会订阅独立监听的 `status` 和 `lastError`。React 会在组件卸载时释放这两种订阅。

## 文档

- [React API](https://makoojs.github.io/Makoo/zh/api/react)：`reactAdapter`、`useInjection()`、`useAttachedListener()` 与 `useListener()`。
- [挂载组件](https://makoojs.github.io/Makoo/zh/docs/injection)：选择挂载位置、传递 props 与常见写法。
