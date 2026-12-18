# @makoojs/preact

<p>
  <a href="https://www.npmjs.com/package/@makoojs/preact"><img alt="npm" src="https://img.shields.io/npm/v/@makoojs/preact?style=flat-square"></a>
  <a href="https://github.com/makoojs/Makoo/blob/main/LICENSE"><img alt="License" src="https://img.shields.io/badge/License-MIT-yellow?style=flat-square"></a>
</p>

<p>
  <a href="https://makoojs.github.io/Makoo/zh/api/preact">API 参考</a> •
  <a href="https://github.com/makoojs/Makoo">Makoo</a> •
  <a href="https://github.com/makoojs/Makoo/blob/main/packages/preact/README.md">English</a>
</p>

Makoo 的 Preact 适配器。它让 [`@makoojs/core`](https://www.npmjs.com/package/@makoojs/core) 能把 Preact 组件挂载到网页上，并提供在组件内读取状态、控制注入的 hooks。

每次挂载都会用 Preact 的 `render()` 把组件渲染进独立容器。需要 Preact 10 及以上。

## 安装

```sh
pnpm add @makoojs/preact @makoojs/core preact
```

> [!TIP]
> 用 `pnpm dlx @makoojs/create-makoo` 创建 Preact 项目时已经装好了它，不需要单独安装。

## 用法

### 挂载组件

```ts
import { createMakoo, inject } from '@makoojs/core';
import Panel from './Panel';

const core = createMakoo();

core.apply([
  inject({ name: 'panel', injectAt: 'body', component: Panel })
]);
```

使用 [`@makoojs/cli`](https://www.npmjs.com/package/@makoojs/cli) 的 `makoo()` 构建时，Preact 组件会自动关联 `preactAdapter`。如果脱离 `makoo()` 构建，或者组件不是直接导出的（如解构导出、先声明再赋值），可以手动传入 `adapter: preactAdapter`。

### 在组件中停止注入

```tsx
import { useInjection } from '@makoojs/preact';

export default function Panel() {
  const injection = useInjection();

  return (
    <aside>
      <button onClick={() => injection.stop()}>关闭</button>
    </aside>
  );
}
```

`useAttachedListener(name)` 返回附属监听的 `name` 和当前 `status`。`useListener(name)` 返回独立监听的 `status`、`lastError`，以及 `start()`、`stop()`、`remove()`；它只在首次渲染和 `name` 变化时查找监听。监听被移除后，这个 hook 仍指向原来那次注册，调用 `start()` 会抛出 `MAKOO_INJECTION_REMOVED`。状态变化时两个 hook 都会让组件重新渲染，组件卸载时自动取消订阅。

这些 hooks 只能在 Makoo 挂载的组件内调用，否则会抛出 `MAKOO_PREACT_HOOK_OUTSIDE_COMPONENT`。

## 文档

- [Preact API](https://makoojs.github.io/Makoo/zh/api/preact)：`preactAdapter`、`useInjection()`、`useAttachedListener()` 与 `useListener()`。
- [挂载组件](https://makoojs.github.io/Makoo/zh/docs/injection)：选择挂载位置、传递 props 与常见写法。
