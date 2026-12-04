---
description: 了解注入、挂载目标、组件容器、适配器和不同类型的监听。
---

# 核心概念

Makoo 用**注入**管理组件挂载到网页 DOM 的过程。本页介绍声明、注入对象、适配器、监听和状态之间的关系。

## 从声明到注入

一个 Makoo 项目有两部分：

```text
Node：vite.config.ts → makoo() → 开发脚本或 .user.js
                                     ↓ 脚本管理器在匹配的网页加载
浏览器：src/main.ts → createMakoo() → apply([...]) → 查找目标 → 挂载组件 / 绑定事件
```

工具链负责把当前项目编译成脚本管理器能安装的 userscript，`@match` 决定脚本在哪些网址运行。脚本进入网页后，`inject()`、`injectEach()` 和 `listen()` 创建声明。声明传给 `core.apply()` 后，Core 才会开始查找网页元素、挂载组件或绑定事件。

`@match` 匹配网址，`injectAt` 和 `listenAt` 匹配网页内的元素。这是两层不同的条件。

## 三种注入

- **组件注入**：把一个 Vue 或 React 组件挂载到第一个匹配的元素，并管理它的附属监听。
- **Each 注入**：把同一个组件挂载到所有匹配的元素。Each 注入有一个名称，`children` 按文档顺序列出当前子注入。
- **独立监听**：直接属于 Core 实例的宿主事件监听，不依附任何组件。

注入名称在同一个 Core 实例中唯一，不同实例之间的名称互不冲突。组件和 Each 注入通过 `core.injection(name)` 取得，独立监听通过 `core.listener(name)` 取得。

## 注入对象

组件、Each 注入和独立监听都通过一个扁平对象公开状态和控制方法。顶层对象有 `kind`、`name`、`status`、`lastError`、`start()`、`stop()`、`remove()` 和 `subscribe()`。控制方法返回 `void`。`start()` 和 `stop()` 的结果显示在 `status` 和 `lastError` 中；`remove()` 之后，该名称不再注册在实例上。

```ts
// 假设 core 是已创建的 Core 实例。
const panel = core.injection('panel');
panel.stop();
console.log(panel.status, panel.lastError);
```

对象绑定到取得它的那个注入。移除注入后，旧对象不会转而控制之后创建的同名注入。

Each 注入的 `children` 中，每个子注入有 `kind: 'component-child'`、`name`、`status`、`lastError`、`stop()` 和 `subscribe()`。子注入没有 `start()` 或 `remove()`，也不会以独立名称注册。

## 适配器作为对象传入

声明直接接收框架适配器对象。Vue 组件使用 `vueAdapter`，React 组件使用 `reactAdapter`：

```ts
import { inject } from '@makoojs/core';
import { vueAdapter } from '@makoojs/vue';
import { reactAdapter } from '@makoojs/react';
import VuePanel from './VuePanel.vue';
import ReactPanel from './ReactPanel';

const declarations = [
  inject({ name: 'vue-panel', injectAt: 'body', adapter: vueAdapter, component: VuePanel }),
  inject({ name: 'react-panel', injectAt: 'body', adapter: reactAdapter, component: ReactPanel })
];
```

两个框架可以在同一个项目或 Core 实例中使用。每个声明各自传入正确的适配器对象。

组件内的 `useInjection()` 提供所属注入的控制方法，不提供组件自己的状态。`useAttachedListener()` 读取附属监听状态，`useListener()` 读取独立监听状态。组件自身状态应在组件外通过注入对象读取。

## 附属监听与独立监听

宿主监听绑定在网页元素上，例如网站自己的按钮、视频或输入框。组件内部元素的事件由 Vue 或 React 处理。

- **附属监听**写在 `inject({ listeners: [...] })` 中，属于组件，随组件启动和停止。可通过组件注入对象的 `attachedListeners` 或组件内的 `useAttachedListener(name)` 读取状态。
- **独立监听**直接放在 `core.apply([...])` 中，有自己的名称和控制方法。组件关闭后，它仍可运行。

如果某个监听只在组件显示时有意义，用附属监听；如果组件关闭后仍需接收事件，用独立监听。附属监听失败会向上传递，结束所属组件的这一轮；独立监听失败只影响它自己，见[失败如何影响上一层](./lifecycle.md#失败如何影响上一层)。

## 挂载目标与组件容器

`injectAt` 找到的网页元素称为**挂载目标**。Core 会在挂载目标内新建一个**组件容器**，再由适配器把组件挂载到容器中。清理时，Core 移除这个容器，不会删除挂载目标上的其他内容。

## 状态表示可用性

- 组件：`idle`、`waiting`、`mounted`、`failed`
- Each 注入：`idle`、`collecting`、`failed`
- 子注入：`idle`、`mounted`、`failed`
- 监听：`idle`、`waiting`、`bound`、`failed`

状态描述注入当前是否在运行，不表示网页上的业务事件。点击网页元素不会改变监听的 `bound` 状态。事件处理函数出错时，Makoo 会报告诊断信息，不会把回调错误写进监听的 `lastError`。

## 下一步

- [挂载组件](./injection.md)：声明单个组件或为多个匹配元素创建子注入。
- [控制注入](./control.md)和[读取注入状态](./status.md)：查看扁平对象的控制方法和状态。
- [注入的生命周期](./lifecycle.md)：了解页面元素变化时一轮运行如何结束。
