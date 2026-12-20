---
description: 构建一个可关闭并重新打开的工具面板，使用附属监听展示宿主标题的监听状态。
---

# 构建一个可开关的工具面板

在[创建第一个 Makoo 脚本](./getting-started.md)的基础上，我们在 `https://example.com/` 上实现一个工具面板：显示网页标题的监听状态、点击标题切换背景色，并在关闭面板后通过 Escape 键重新打开。

开始前，请确认 `pnpm dev` 正在运行，且开发脚本已安装到浏览器。

## 1. 挂载面板并添加关闭按钮

在 `src/injections/panel/` 下新建面板组件（Vue 为 `Panel.vue`，React 与 Preact 为 `Panel.tsx`，Svelte 为 `Panel.svelte`）：

::: code-group
```vue [Vue]
<script setup lang="ts">
import { useInjection } from '@makoojs/vue';

const { stop } = useInjection();
</script>

<template>
  <aside class="panel">
    <p>工具面板</p>
    <button type="button" @click="stop">关闭面板</button>
  </aside>
</template>
```
```tsx [React]
import { useInjection } from '@makoojs/react';

export default function Panel() {
  const { stop } = useInjection();
  return (
    <aside className="panel">
      <p>工具面板</p>
      <button type="button" onClick={stop}>关闭面板</button>
    </aside>
  );
}
```
```tsx [Preact]
import { useInjection } from '@makoojs/preact';

export default function Panel() {
  const { stop } = useInjection();
  return (
    <aside class="panel">
      <p>工具面板</p>
      <button type="button" onClick={stop}>关闭面板</button>
    </aside>
  );
}
```
```svelte [Svelte]
<script lang="ts">
import { useInjection } from '@makoojs/svelte';

const injection = useInjection();
</script>

<aside class="panel">
  <p>工具面板</p>
  <button type="button" onclick={injection.stop}>关闭面板</button>
</aside>
```
:::

`useInjection()` 返回当前组件所属注入的控制方法。接着在 `src/main.ts` 中声明该组件注入：

::: code-group
```ts [Vue]
import { createMakoo, inject } from '@makoojs/core';
import Panel from './injections/panel/Panel.vue';

const core = createMakoo();
core.apply([
  inject({
    name: 'panel',
    injectAt: 'body',
    component: Panel
  })
]);
```
```ts [React]
import { createMakoo, inject } from '@makoojs/core';
import Panel from './injections/panel/Panel';

const core = createMakoo();
core.apply([
  inject({
    name: 'panel',
    injectAt: 'body',
    component: Panel
  })
]);
```
```ts [Preact]
import { createMakoo, inject } from '@makoojs/core';
import Panel from './injections/panel/Panel';

const core = createMakoo();
core.apply([
  inject({
    name: 'panel',
    injectAt: 'body',
    component: Panel
  })
]);
```
```ts [Svelte]
import { createMakoo, inject } from '@makoojs/core';
import { svelteAdapter } from '@makoojs/svelte';
import Panel from './injections/panel/Panel.svelte';

const core = createMakoo();
core.apply([
  inject({
    name: 'panel',
    injectAt: 'body',
    component: Panel,
    adapter: svelteAdapter
  })
]);
```
:::

打开 `https://example.com/`，确认面板出现；点击「关闭面板」后，组件卸载并从页面消失。组件卸载后无法从自身内部重新启动，因此在刷新页面前，按 Escape 还无法重新打开面板。第 2 步先添加标题监听，第 3 步再加入重新打开面板的独立监听。

## 2. 监听网页标题并显示状态

在面板组件中调用 `useAttachedListener('title-click')` 读取附属监听状态：

::: code-group
```vue [Vue]
<script setup lang="ts">
import { useAttachedListener, useInjection } from '@makoojs/vue';

const { stop } = useInjection();
const { status: titleStatus } = useAttachedListener('title-click');
</script>

<template>
  <aside class="panel">
    <p>标题监听：{{ titleStatus }}</p>
    <button type="button" @click="stop">关闭面板</button>
  </aside>
</template>
```
```tsx [React]
import { useAttachedListener, useInjection } from '@makoojs/react';

export default function Panel() {
  const { stop } = useInjection();
  const { status: titleStatus } = useAttachedListener('title-click');
  return (
    <aside className="panel">
      <p>标题监听：{titleStatus}</p>
      <button type="button" onClick={stop}>关闭面板</button>
    </aside>
  );
}
```
```tsx [Preact]
import { useAttachedListener, useInjection } from '@makoojs/preact';

export default function Panel() {
  const { stop } = useInjection();
  const { status: titleStatus } = useAttachedListener('title-click');
  return (
    <aside class="panel">
      <p>标题监听：{titleStatus}</p>
      <button type="button" onClick={stop}>关闭面板</button>
    </aside>
  );
}
```
```svelte [Svelte]
<script lang="ts">
import { useAttachedListener, useInjection } from '@makoojs/svelte';

const injection = useInjection();
const titleListener = useAttachedListener('title-click');
</script>

<aside class="panel">
  <p>标题监听：{titleListener.status}</p>
  <button type="button" onclick={injection.stop}>关闭面板</button>
</aside>
```
:::

更新 `src/main.ts`，在 `panel` 声明下配置 `title-click` 附属监听：

::: code-group
```ts [Vue]
import { createMakoo, inject, listen } from '@makoojs/core';
import Panel from './injections/panel/Panel.vue';

const core = createMakoo();
core.apply([
  inject({
    name: 'panel',
    injectAt: 'body',
    component: Panel,
    listeners: [
      listen({
        name: 'title-click',
        listenAt: 'h1',
        type: 'click',
        callback(event) {
          const title = event.currentTarget;
          if (!(title instanceof HTMLElement)) return;
          title.style.backgroundColor = title.style.backgroundColor ? '' : 'yellow';
        }
      })
    ]
  })
]);
```
```ts [React]
import { createMakoo, inject, listen } from '@makoojs/core';
import Panel from './injections/panel/Panel';

const core = createMakoo();
core.apply([
  inject({
    name: 'panel',
    injectAt: 'body',
    component: Panel,
    listeners: [
      listen({
        name: 'title-click',
        listenAt: 'h1',
        type: 'click',
        callback(event) {
          const title = event.currentTarget;
          if (!(title instanceof HTMLElement)) return;
          title.style.backgroundColor = title.style.backgroundColor ? '' : 'yellow';
        }
      })
    ]
  })
]);
```
```ts [Preact]
import { createMakoo, inject, listen } from '@makoojs/core';
import Panel from './injections/panel/Panel';

const core = createMakoo();
core.apply([
  inject({
    name: 'panel',
    injectAt: 'body',
    component: Panel,
    listeners: [
      listen({
        name: 'title-click',
        listenAt: 'h1',
        type: 'click',
        callback(event) {
          const title = event.currentTarget;
          if (!(title instanceof HTMLElement)) return;
          title.style.backgroundColor = title.style.backgroundColor ? '' : 'yellow';
        }
      })
    ]
  })
]);
```
```ts [Svelte]
import { createMakoo, inject, listen } from '@makoojs/core';
import { svelteAdapter } from '@makoojs/svelte';
import Panel from './injections/panel/Panel.svelte';

const core = createMakoo();
core.apply([
  inject({
    name: 'panel',
    injectAt: 'body',
    component: Panel,
    adapter: svelteAdapter,
    listeners: [
      listen({
        name: 'title-click',
        listenAt: 'h1',
        type: 'click',
        callback(event) {
          const title = event.currentTarget;
          if (!(title instanceof HTMLElement)) return;
          title.style.backgroundColor = title.style.backgroundColor ? '' : 'yellow';
        }
      })
    ]
  })
]);
```
:::

回到 `https://example.com/`，面板显示 `标题监听：bound`。点击网页 `<h1>` 标题，背景色会在黄色和默认色之间切换；点击「关闭面板」后再点标题，背景色保持不变，因为附属监听已随组件一并解绑。

## 3. 用 Escape 键重新打开面板

要让面板在卸载后仍能响应按键，需要注册一个独立于组件的宿主监听。在 `src/main.ts` 的 `core.apply([...])` 数组中，紧跟 `inject({...})` 之后追加以下 `listen()` 声明：

```ts
listen({
  name: 'toggle-panel',
  listenAt: 'body',
  type: 'keydown',
  callback(event) {
    if (!(event instanceof KeyboardEvent) || event.key !== 'Escape') return;
    const panel = core.injection('panel');
    if (panel.kind !== 'component') return;
    if (panel.status === 'idle') panel.start();
    else panel.stop();
  }
})
```

保存文件等待页面刷新。按 Escape 键即可切换面板的打开与关闭，标题监听也会跟随面板自动启停。

## 下一步

- [控制注入](./control.md)：从组件外部启动、停止或移除注入。
- [读取注入状态](./status.md)：订阅注入状态变化或读取独立监听状态。
- [应对节点替换](./reinject.md)：在宿主节点被替换后自动重新挂载组件或重绑监听。
