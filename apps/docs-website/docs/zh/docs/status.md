---
description: 在组件内外订阅注入状态，读取附属监听和独立监听的状态与错误。
---

# 读取注入状态

注入对象公开 `status` 和 `lastError`。组件外可以直接读取或订阅，组件内可以使用框架 hooks 读取监听状态。

## 在组件外订阅注入

`subscribe()` 的回调不接收参数，读取注入对象上的当前值。它返回一个取消订阅函数：

```ts
const panel = core.injection('panel');
const unsubscribe = panel.subscribe(() => {
  console.log(panel.status, panel.lastError);
});
```

只有当 `(status, lastError)` 发生变化时才会通知订阅者。通知在最外层调用（例如 `start()`、`stop()` 或 `apply()`）返回之前同步发送，此时这次调用造成的变化都已完成；同一次调用中的多次变化会合并为一次通知。

移除注入时，如果 `(status, lastError)` 与上次通知相比发生了变化，订阅者会在这次调用返回前收到最后一次通知；如果二者未变，移除本身不会触发通知。移除后不再有通知。

Each 注入的 `subscribe()` 只在它自己的 `status` 或 `lastError` 变化时通知；`children` 增减不会触发通知。需要时重新读取 `children`，或订阅各个子注入。

不再需要通知时，调用 `unsubscribe()`。

## 在组件外读取附属监听

附属监听状态位于组件注入对象的 `attachedListeners` 中。先用 `kind` 确认这是组件注入，再读取对应监听：

```ts
const panel = core.injection('panel');

if (panel.kind === 'component') {
  const titleListener = panel.attachedListeners['title-click'];
  if (titleListener) {
    console.log(titleListener.status, titleListener.lastError);
  }
}
```

`attachedListeners` 是只读视图。附属监听没有独立的 `start()`、`stop()` 或 `remove()`。

## 在组件内读取附属监听

`useAttachedListener(name)` 返回监听名称和响应式状态。Vue 返回只读 `Ref`，在模板中直接读取顶层变量时会自动解包；React 返回普通状态值，状态改变时组件会重新渲染。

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
:::

在 Each 子注入中调用，或传入未声明的监听名称，会抛出框架对应的 `MAKOO_VUE_LISTENER_NOT_FOUND` 或 `MAKOO_REACT_LISTENER_NOT_FOUND`。

## 在组件内读取独立监听

独立监听通过 `useListener(name)` 读取。它提供当前状态、`lastError` 和控制方法：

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
:::

`useListener()` 只能读取当前 Core 实例中的独立监听。名称不存在或属于组件附属监听时，会抛出 `MAKOO_INJECTION_NOT_FOUND`。

组件自身的状态不能通过 hooks 读取。`useInjection()` 只提供当前注入的控制方法；请在组件外通过 `core.injection(name)` 取得对象并读取 `status` 和 `lastError`。

## 下一步

- [控制注入](./control.md)：启动、停止或移除注入和监听。
- [错误的分类与处置](./errors.md)：了解错误写入 `lastError` 或诊断通知的时机。
- [状态 API](../api/status.md)：查询注入状态类型和订阅接口。
