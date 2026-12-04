---
description: 构建一个可关闭并重新打开的面板，使用附属监听显示网页标题监听状态。
---

# 构建一个可开关的工具面板

本教程会在 `https://example.com/` 上创建一个工具面板。面板显示标题监听状态，点击网页标题会切换背景色，关闭面板后可按 Escape 重新打开。

完成[创建第一个 Makoo 脚本](./getting-started.md)，确认 `pnpm dev` 正在运行，且开发脚本已安装。

## 1. 挂载面板并添加关闭按钮

新建 `src/injections/panel/Panel.vue`，或 React 项目中的 `Panel.tsx`：

::: code-group
```vue [Panel.vue]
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
```tsx [Panel.tsx]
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
:::

`useInjection()` 取得当前组件所属注入的控制方法。把 `src/main.ts` 替换为以下内容，根据项目框架保留一个版本：

::: code-group
```ts [Vue]
import { createMakoo, inject } from '@makoojs/core';
import { vueAdapter } from '@makoojs/vue';
import Panel from './injections/panel/Panel.vue';

const core = createMakoo();
core.apply([
  inject({
    name: 'panel',
    injectAt: 'body',
    adapter: vueAdapter,
    component: Panel
  })
]);
```
```ts [React]
import { createMakoo, inject } from '@makoojs/core';
import { reactAdapter } from '@makoojs/react';
import Panel from './injections/panel/Panel';

const core = createMakoo();
core.apply([
  inject({
    name: 'panel',
    injectAt: 'body',
    adapter: reactAdapter,
    component: Panel
  })
]);
```
:::

打开 `https://example.com/`，确认面板出现，再点击「关闭面板」确认它消失。此时按 Escape 不能重新打开面板，除非刷新页面，因为组件已卸载，不能启动自己。下一步添加标题监听，第三步再加入可重新打开面板的独立监听。

## 2. 监听网页标题并显示状态

在组件中加入 `useAttachedListener('title-click')`，再把面板声明为带附属监听的注入：

::: code-group
```vue [Panel.vue]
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
```tsx [Panel.tsx]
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
:::

把 `src/main.ts` 改为以下内容。根据项目框架保留一个版本：

::: code-group
```ts [Vue]
import { createMakoo, inject, listen } from '@makoojs/core';
import { vueAdapter } from '@makoojs/vue';
import Panel from './injections/panel/Panel.vue';

const core = createMakoo();
core.apply([
  inject({
    name: 'panel',
    injectAt: 'body',
    adapter: vueAdapter,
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
import { reactAdapter } from '@makoojs/react';
import Panel from './injections/panel/Panel';

const core = createMakoo();
core.apply([
  inject({
    name: 'panel',
    injectAt: 'body',
    adapter: reactAdapter,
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
:::

访问 `https://example.com/`。面板应显示 `标题监听：bound`。点击网页标题，背景色会在黄色和默认颜色之间切换。关闭面板后再点标题，背景不再变化，因为附属监听随组件一起停止。

## 3. 用 Escape 键重新打开面板

关闭面板后，组件已经卸载，不能在组件内部重新启动自己。把下面的独立监听加入 `core.apply([...])` 数组，在 `inject({...})` 声明后面添加逗号再粘贴：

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

保存并等待网页刷新。按 Escape，面板在显示与关闭之间切换。标题监听也会随面板启动和停止。

## 下一步

- [控制注入](./control.md)：从组件外停止、移除或重新启动注入。
- [读取注入状态](./status.md)：订阅注入状态，或读取独立监听状态。
- [应对节点替换](./reinject.md)：让组件或监听在目标被替换后恢复。
