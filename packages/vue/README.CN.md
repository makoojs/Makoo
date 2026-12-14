# @makoojs/vue

<p>
  <a href="https://www.npmjs.com/package/@makoojs/vue"><img alt="npm" src="https://img.shields.io/npm/v/@makoojs/vue?style=flat-square"></a>
  <a href="https://github.com/makoojs/Makoo/blob/main/LICENSE"><img alt="License" src="https://img.shields.io/badge/License-MIT-yellow?style=flat-square"></a>
</p>

<p>
  <a href="https://makoojs.github.io/Makoo/zh/api/vue">API 参考</a> •
  <a href="https://github.com/makoojs/Makoo">Makoo</a> •
  <a href="https://github.com/makoojs/Makoo/blob/main/packages/vue/README.md">English</a>
</p>

Makoo 的 Vue 适配器。它让 [`@makoojs/core`](https://www.npmjs.com/package/@makoojs/core) 能把 Vue 组件挂载到网页上，并提供在组件内读取状态、控制注入的 API。

每次挂载都会创建一个独立的 Vue app。需要 Vue 3.3 及以上。

## 安装

```sh
pnpm add @makoojs/vue @makoojs/core vue
```

> [!TIP]
> 用 `pnpm dlx @makoojs/create-makoo` 创建 Vue 项目时已经装好了它，不需要单独安装。

## 用法

### 挂载组件

```ts
import { createMakoo, inject } from '@makoojs/core';
import Panel from './Panel.vue';

const core = createMakoo();

core.apply([
  inject({ name: 'panel', injectAt: 'body', component: Panel })
]);
```

使用 [`@makoojs/cli`](https://www.npmjs.com/package/@makoojs/cli) 的 `makoo()` 构建时，`Panel.vue` 会自动关联 `vueAdapter`。如果脱离 `makoo()` 构建，或者组件不是直接导出的（如解构导出、先声明再赋值），可以手动传入 `adapter: vueAdapter`。

### 在组件中停止注入

```vue
<script setup lang="ts">
import { useInjection } from '@makoojs/vue';

const injection = useInjection();
</script>

<template>
  <aside>
    <button @click="injection.stop()">关闭</button>
  </aside>
</template>
```

`useAttachedListener(name)` 返回附属监听的 `name`，以及响应式 ref 形式的 `status`。`useListener(name)` 返回独立监听的 `status`、`lastError`（都是响应式 ref），以及 `start()`、`stop()`、`remove()`；监听只在 `setup` 时查找一次。监听被移除后，返回的对象仍指向原来那次注册，调用 `start()` 会抛出 `MAKOO_INJECTION_REMOVED`。组件卸载时两者都会自动取消订阅。

这些组合式函数要在 `setup` 中调用。在 Makoo 挂载的组件之外调用会抛出 `MAKOO_VUE_HOOK_OUTSIDE_COMPONENT`；`useAttachedListener()` 和 `useListener()` 还需要处于活跃的 effect scope 中，否则会抛出 `MAKOO_VUE_HOOK_OUTSIDE_SCOPE`。

### 安装 Vue 插件

Pinia、Vue Router 等插件通过 `VuePlugin` 登记，之后每次挂载都会自动安装：

```ts
import { createPinia } from 'pinia';
import { VuePlugin } from '@makoojs/vue';

VuePlugin.use(createPinia());
```

请在 `core.apply()` 之前登记，已经挂载的组件不会补装之后登记的插件。

## 文档

- [Vue API](https://makoojs.github.io/Makoo/zh/api/vue)：`vueAdapter`、`useInjection()`、`useAttachedListener()`、`useListener()` 与 `VuePlugin`。
- [挂载组件](https://makoojs.github.io/Makoo/zh/docs/injection)：选择挂载位置、传递 props 与常见写法。
