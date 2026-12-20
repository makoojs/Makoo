---
description: 在组件内外订阅注入状态，读取附属监听与独立监听的运行状态和错误。
---

# 读取注入状态

每个注入对象都公开了 `status` 和 `lastError`。组件外部可直接读取属性或通过 `subscribe()` 订阅变化；组件内部则通过框架 hooks 读取监听状态。

## 在组件外订阅注入

`subscribe()` 接收一个无参回调，并返回取消订阅函数。回调触发时，直接从注入对象读取最新的 `status` 和 `lastError`：

```ts
const panel = core.injection('panel');
const unsubscribe = panel.subscribe(() => {
  console.log(panel.status, panel.lastError);
});
```

通知规则如下：

- 仅当 `(status, lastError)` 发生变化时才触发回调。
- 在 `start()`、`stop()`、`apply()` 等最外层同步调用返回前，该次调用内的多次状态变化会合并为一次同步通知。
- 调用 `remove()` 后，异步清理期间若 `(status, lastError)` 变化仍会通知；清理彻底完成后停止通知。
- 对于 Each 注入，子注入加入或离开 `children` 也会触发组对象的 `subscribe()` 通知（同一批子注入仅发生顺序变化时不通知）。如需观察单个子注入的状态变化，可对该子注入单独调用 `subscribe()`。

不需要继续监听时，调用返回的 `unsubscribe()` 即可。

## 在组件外读取附属监听

组件注入对象通过只读的 `attachedListeners` 字典暴露其附属监听视图。先通过 `kind === 'component'` 窄化类型，再按名称读取：

```ts
const panel = core.injection('panel');

if (panel.kind === 'component') {
  const titleListener = panel.attachedListeners['title-click'];
  if (titleListener) {
    console.log(titleListener.status, titleListener.lastError);
  }
}
```

附属监听随所属组件启停，没有独立的 `start()`、`stop()` 或 `remove()`。

## 在组件内读取附属监听

组件内部调用 `useAttachedListener(name)` 返回 `{ name, status }`：

- **Vue**：`status` 为只读 `Ref`，在模板中作为顶层变量读取时自动解包
- **React / Preact**：`status` 为普通值，状态变化时触发组件重渲染
- **Svelte**：返回对象通过响应式 getter 读取，请直接访问 `title.status`，不要解构返回值

::: code-group
```vue [Vue]
<script setup lang="ts">
import { useAttachedListener } from '@makoojs/vue';

const { status: titleStatus } = useAttachedListener('title-click');
</script>

<template>
  <p>标题监听：{{ titleStatus }}</p>
</template>
```
```tsx [React]
import { useAttachedListener } from '@makoojs/react';

export default function Panel() {
  const { status: titleStatus } = useAttachedListener('title-click');
  return <p>标题监听：{titleStatus}</p>;
}
```
```tsx [Preact]
import { useAttachedListener } from '@makoojs/preact';

export default function Panel() {
  const { status: titleStatus } = useAttachedListener('title-click');
  return <p>标题监听：{titleStatus}</p>;
}
```
```svelte [Svelte]
<script lang="ts">
import { useAttachedListener } from '@makoojs/svelte';

const title = useAttachedListener('title-click');
</script>

<p>标题监听：{title.status}</p>
```
:::

在 Each 子注入中调用，或传入未在当前组件声明的监听名称，会抛出 `MAKOO_ATTACHED_LISTENER_NOT_FOUND`。

## 在组件内读取独立监听

调用 `useListener(name)` 可在组件内读取当前 Core 实例中的独立监听状态、`lastError` 并调用其控制方法：

::: code-group
```vue [Vue]
<script setup lang="ts">
import { useListener } from '@makoojs/vue';

const { status: escapeStatus, stop } = useListener('escape');
</script>

<template>
  <p>Escape 监听：{{ escapeStatus }}</p>
  <button type="button" @click="stop">暂停监听</button>
</template>
```
```tsx [React]
import { useListener } from '@makoojs/react';

export default function ListenerStatus() {
  const escape = useListener('escape');
  return (
    <section>
      <p>Escape 监听：{escape.status}</p>
      <button type="button" onClick={escape.stop}>暂停监听</button>
    </section>
  );
}
```
```tsx [Preact]
import { useListener } from '@makoojs/preact';

export default function ListenerStatus() {
  const escape = useListener('escape');
  return (
    <section>
      <p>Escape 监听：{escape.status}</p>
      <button type="button" onClick={escape.stop}>暂停监听</button>
    </section>
  );
}
```
```svelte [Svelte]
<script lang="ts">
import { useListener } from '@makoojs/svelte';

const escape = useListener('escape');
</script>

<section>
  <p>Escape 监听：{escape.status}</p>
  <button type="button" onclick={escape.stop}>暂停监听</button>
</section>
```
:::

若传入的名称不存在或属于组件的附属监听，`useListener()` 会抛出 `MAKOO_INJECTION_NOT_FOUND`。

组件自身的状态不通过组件内 hook 读取：`useInjection()` 仅提供控制方法；如需观察组件自身的 `status` 和 `lastError`，请在组件外通过 `core.injection(name)` 获取。

## 下一步

- [控制注入](./control.md)：启动、停止或移除注入与监听。
- [错误的分类与处置](./errors.md)：了解错误写入 `lastError` 与触发诊断通知的条件。
- [状态 API](../api/status.md)：查阅各状态枚举值与订阅接口定义。
