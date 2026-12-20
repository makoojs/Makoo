# @makoojs/svelte

<p>
  <a href="https://www.npmjs.com/package/@makoojs/svelte"><img alt="npm" src="https://img.shields.io/npm/v/@makoojs/svelte?style=flat-square"></a>
  <a href="https://github.com/makoojs/Makoo/blob/main/LICENSE"><img alt="License" src="https://img.shields.io/badge/License-MIT-yellow?style=flat-square"></a>
</p>

<p>
  <a href="https://makoojs.github.io/Makoo/zh/api/svelte">API 参考</a> •
  <a href="https://github.com/makoojs/Makoo">Makoo</a> •
  <a href="https://github.com/makoojs/Makoo/blob/main/packages/svelte/README.md">English</a>
</p>

Makoo 的 Svelte 适配器。它让 [`@makoojs/core`](https://www.npmjs.com/package/@makoojs/core) 能把 Svelte 组件挂载到网页上，并提供在组件内读取状态、控制注入的函数。

每次挂载都会用 Svelte 的 `mount()` 在独立容器中实例化组件。需要 Svelte 5（5.13 及以上）。

## 安装

```sh
pnpm add @makoojs/svelte @makoojs/core svelte
```

> [!TIP]
> 用 `pnpm dlx @makoojs/create-makoo` 创建 Svelte 项目时已经装好了它，不需要单独安装。

## 用法

### 挂载组件

```ts
import { createMakoo, inject } from '@makoojs/core';
import { svelteAdapter } from '@makoojs/svelte';
import Panel from './Panel.svelte';

const core = createMakoo();

core.apply([
  inject({ name: 'panel', injectAt: 'body', component: Panel, adapter: svelteAdapter })
]);
```

Svelte 组件始终需要传入 `adapter: svelteAdapter`：[`@makoojs/cli`](https://www.npmjs.com/package/@makoojs/cli) 的 `makoo()` 在构建时不会识别 Svelte 组件。

### 在组件中停止注入

```svelte
<script lang="ts">
  import { useInjection } from '@makoojs/svelte';

  const injection = useInjection();
</script>

<aside>
  <button onclick={() => injection.stop()}>关闭</button>
</aside>
```

`useAttachedListener(name)` 返回附属监听的 `name` 和 `status`。`useListener(name)` 返回独立监听的 `status`、`lastError`，以及 `start()`、`stop()`、`remove()`。这些字段在模板、`$derived` 或 `$effect` 中读取时是响应式的；请通过返回对象读取，不要解构，解构只会拿到当时的快照。监听名会变化时，可以传入 getter，例如 `() => name`，只有名字变化时才会重新查找。独立监听被移除后，`useListener` 仍指向原来那次注册，调用 `start()` 会抛出 `MAKOO_INJECTION_REMOVED`。

这些函数需要在组件初始化阶段（`<script>` 顶层）调用；在 Makoo 挂载的组件之外调用会抛出 `MAKOO_SVELTE_HOOK_OUTSIDE_COMPONENT`。

### 卸载

适配器用 Svelte 的 `unmount()` 卸载组件，不播放 outro 过渡。某个 `onDestroy` 回调抛错后，排在它后面的 `onDestroy` 不会再执行，这和直接使用 Svelte 时一致。这个错误和 `$effect` 清理函数抛出的错误一样，按清理失败处理，见[控制注入与读取状态](https://github.com/makoojs/Makoo/blob/main/packages/core/README.CN.md#控制注入与读取状态)。

## 文档

- [Svelte API](https://makoojs.github.io/Makoo/zh/api/svelte)：`svelteAdapter`、`useInjection()`、`useAttachedListener()` 与 `useListener()`。
- [挂载组件](https://makoojs.github.io/Makoo/zh/docs/injection)：选择挂载位置、传递 props 与常见写法。
