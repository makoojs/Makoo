---
description: 在宿主页面元素上声明独立监听，或声明随组件启停的附属监听。
---

# 监听页面事件

宿主监听用于绑定网页自身元素（如宿主页面的按钮、输入框、视频）上的 DOM 事件。组件内部元素的事件请直接使用对应框架的事件绑定语法。

## 声明独立监听

将 `listen()` 声明直接传给 `core.apply()` 即可注册独立监听。独立监听归属 Core 实例管理，不依赖任何组件：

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

`listenAt` 为目标元素的 CSS 选择器，`type` 为原生 DOM 事件名；如需在捕获阶段触发回调，可设置 `capture: true`。

`listenAt` 会绑定第一个匹配的元素。若目标节点尚未出现，监听处于 `waiting` 状态，默认等待 15 秒，可通过 `timeout`（毫秒）修改等待时限。

普通函数回调中的 `this` 指向监听目标元素；使用箭头函数时可通过 `event.currentTarget` 获取：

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

在组件外部通过 `core.listener(name)` 获取独立监听对象，调用 `stop()` 即可解绑暂停，调用 `start()` 重新绑定。控制方法均返回 `void`，调用后可直接读取 `status` 与 `lastError`：

```ts
const clicks = core.listener('page-click');

clicks.stop();
console.log(clicks.status, clicks.lastError);
clicks.start();
```

调用 `remove()` 会解绑并从实例中注销该监听，释放后的名称可用于注册新的监听。

## 随组件一起监听

把 `listen()` 放进组件声明的 `listeners` 数组中，即可声明附属监听。附属监听在组件挂载完成后才开始查找目标，并在组件停止时自动解绑：

```ts
import { createMakoo, inject, listen } from '@makoojs/core';

const core = createMakoo();
core.apply([
  inject({
    name: 'search-preview',
    injectAt: 'body',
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

附属监听的生命周期完全跟随所属组件，没有独立的 `start()`、`stop()` 或 `remove()`，并直接沿用组件的 `reinject` 配置。要停止附属监听，只需停止它所属的组件。

同一组件下的附属监听名称必须唯一，重名时 `apply()` 会抛出 `MAKOO_INJECTION_NAME_CONFLICT`。

## 在组件内读取监听状态

在组件内部调用 `useAttachedListener(name)` 可读取当前组件上同名附属监听的 `{ name, status }`：

- **Vue**：`status` 为只读 `Ref`
- **React / Preact**：`status` 为普通值，状态变化时触发组件重渲染
- **Svelte**：返回对象通过响应式 getter 暴露属性，读取时使用 `search.status`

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
```tsx [Preact]
import { useAttachedListener } from '@makoojs/preact';

export default function SearchPreview() {
  const { status: searchStatus } = useAttachedListener('search-input');
  return <p>搜索框监听：{searchStatus}</p>;
}
```
```svelte [Svelte]
<script lang="ts">
import { useAttachedListener } from '@makoojs/svelte';

const search = useAttachedListener('search-input');
</script>

<p>搜索框监听：{search.status}</p>
```
:::

在 Each 子注入中调用 `useAttachedListener()`，或传入当前组件未声明的监听名称，会抛出 `MAKOO_ATTACHED_LISTENER_NOT_FOUND`。

组件内也可以使用 `useListener(name)` 读取和控制独立监听。组件卸载时仅释放该 hook 的状态订阅，独立监听本身会继续运行。

## 目标被替换时

默认情况下，监听目标从页面移除后，独立监听会进入 `failed`。设置 `reinject: true` 可让它在目标被替换后重新查找并绑定；附属监听则跟随所属组件的 `reinject` 配置。详见[应对节点替换](./reinject.md)。

## 回调出错时

事件回调函数抛出异常或返回被拒绝的 Promise 时，Makoo 会在控制台打印错误并通过实例的 `observe()` 发出 `diagnostic` 通知。监听本身保持绑定状态，回调异常不会修改监听的 `status` 或 `lastError`。

## 下一步

- [读取注入状态](./status.md)：查看监听状态、错误信息与订阅方式。
- [控制注入](./control.md)：在组件内外控制组件与 Each 注入。
- [应对节点替换](./reinject.md)：配置宿主节点被替换后的自动恢复。
