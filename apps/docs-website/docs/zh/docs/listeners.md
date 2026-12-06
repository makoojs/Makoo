---
description: 在网页元素上声明独立监听或随组件运行的附属监听。
---

# 监听页面事件

宿主监听绑定在网页元素上，例如网站自己的按钮、输入框或视频。组件内部元素的事件应使用 Vue 或 React 的事件处理方式。

## 声明独立监听

把 `listen()` 声明直接放进 `core.apply()`。独立监听属于 Core 实例，不需要组件适配器：

```ts
import { createMakoo, listen } from '@makoojs/core';

const core = createMakoo();
core.apply([
  listen({
    name: 'page-click',
    listenAt: 'body',
    type: 'click',
    callback(event) {
      console.log('Clicked:', event.target);
    }
  })
]);
```

`listenAt` 是监听目标的 CSS 选择器，`type` 是 DOM 事件类型。需要在捕获阶段处理事件时设置 `capture: true`。

`listenAt` 绑定第一个匹配元素。目标尚未出现时监听状态为 `waiting`，默认等待 15 秒，可用 `timeout` 调整，单位为毫秒。

普通函数回调的 `this` 是监听目标；箭头函数可通过 `event.currentTarget` 读取：

```ts
listen({
  name: 'video-play',
  listenAt: 'video',
  type: 'play',
  callback(event) {
    const video = event.currentTarget;
    if (video instanceof HTMLVideoElement) console.log(video.currentSrc);
  }
});
```

## 暂停或移除独立监听

从 Core 实例外取得独立监听对象，调用 `stop()` 或 `start()`。控制方法返回 `void`，状态和错误可以直接读取：

```ts
const clicks = core.listener('page-click');

clicks.stop();
console.log(clicks.status, clicks.lastError);
clicks.start();
```

需要注销监听时调用 `remove()`。被移除后名称可以用于新的监听对象。

## 随组件一起监听

把 `listen()` 放在组件声明的 `listeners` 中，就会创建附属监听。它在组件挂载后开始查找目标，在组件停止时解绑：

```ts
import { createMakoo, inject, listen } from '@makoojs/core';
import { vueAdapter } from '@makoojs/vue';
import SearchPreview from './SearchPreview.vue';

const core = createMakoo();
core.apply([
  inject({
    name: 'search-preview',
    injectAt: 'body',
    adapter: vueAdapter,
    component: SearchPreview,
    listeners: [
      listen({
        name: 'search-input',
        listenAt: 'input[name="q"]',
        type: 'input',
        callback(event) {
          const input = event.currentTarget;
          if (input instanceof HTMLInputElement) console.log(input.value);
        }
      })
    ]
  })
]);
```

附属监听属于组件，不能单独启动、停止或移除。需要停止它时，停止所属组件。附属监听沿用组件的 `reinject` 设置。

附属监听的名称在所属组件内必须唯一；重复时 `apply()` 会抛出 `MAKOO_INJECTION_NAME_CONFLICT`。

## 在组件内读取监听状态

`useAttachedListener(name)` 读取当前组件的附属监听状态。Vue 返回只读 `Ref`，React 返回响应式普通值：

::: code-group
```vue [Vue]
<script setup lang="ts">
import { useAttachedListener } from '@makoojs/vue';

const { status: searchStatus } = useAttachedListener('search-input');
</script>

<template>
  <p>搜索框监听：{{ searchStatus }}</p>
</template>
```
```tsx [React]
import { useAttachedListener } from '@makoojs/react';

export default function SearchPreview() {
  const { status: searchStatus } = useAttachedListener('search-input');
  return <p>搜索框监听：{searchStatus}</p>;
}
```
:::

在 Each 子注入中调用或传入未声明的名称，会抛出 `MAKOO_VUE_LISTENER_NOT_FOUND` 或 `MAKOO_REACT_LISTENER_NOT_FOUND`。

组件也可以用 `useListener(name)` 读取和控制独立监听。组件卸载时，hook 的订阅会释放，但独立监听会继续运行。

## 目标被替换时

默认情况下，独立监听的目标离开页面会使监听失败。设置 `reinject: true` 可让它重新查找目标；附属监听使用所属组件的 `reinject`。详见[应对节点替换](./reinject.md)。

## 回调出错时

事件回调抛错或返回被拒绝的 Promise 时，Makoo 会在控制台报告错误，并通过实例诊断通知报告。监听保持绑定，回调错误不会改变状态或写入 `lastError`。

## 下一步

- [读取注入状态](./status.md)：读取监听状态、错误和控制方法。
- [控制注入](./control.md)：控制组件和 Each 注入。
- [应对节点替换](./reinject.md)：处理目标离开页面后的恢复。
