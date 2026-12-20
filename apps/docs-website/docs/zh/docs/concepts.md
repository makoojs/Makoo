---
description: 理解声明、注入对象、挂载目标、组件容器、适配器与宿主监听的关系。
---

# 核心概念

在 Makoo 中，把组件挂载到宿主网页 DOM 或绑定宿主元素事件的过程统称为**注入**。

## 从声明到注入

Makoo 项目分为构建期与浏览器运行期两部分：

```text
Node：vite.config.ts → makoo() → 开发脚本或 .user.js
                                     ↓ 脚本管理器在匹配网页加载
浏览器：src/main.ts → createMakoo() → apply([...]) → 查找目标 → 挂载组件 / 绑定事件
```

构建阶段由工具链将项目编译为脚本管理器可安装的 userscript，头部的 `@match` 决定脚本在哪些网址生效。脚本进入页面后，`inject()`、`injectEach()` 和 `listen()` 创建纯声明对象；将这些声明传给 `core.apply()` 后，Core 才真正开始查找宿主 DOM 节点、挂载组件或绑定事件。

因此，`@match` 匹配的是页面 URL，而 `injectAt` 和 `listenAt` 匹配的是页面内的 DOM 元素。

## 三种注入

- **组件注入（`component`）**：将单个 Vue、React、Preact 或 Svelte 组件挂载到第一个匹配的宿主元素，并管理其下的附属监听。
- **Each 注入（`component-each`）**：以同一个组名在页面上所有匹配的宿主元素上分别挂载组件，并通过 `children` 暴露各个子注入。
- **独立监听（`listener`）**：直接注册在 Core 实例上的宿主事件监听，不依附于任何组件。

注入名称在单个 Core 实例内唯一，不同 Core 实例之间互不干扰。组件与 Each 注入通过 `core.injection(name)` 获取，独立监听通过 `core.listener(name)` 获取。

## 注入对象

无论组件注入、Each 注入还是独立监听，都通过扁平对象暴露状态与控制方法。顶层注入对象包含 `kind`、`name`、`status`、`lastError`、`start()`、`stop()`、`remove()` 和 `subscribe()`：

```ts
const panel = core.injection('panel');
panel.stop();
console.log(panel.status, panel.lastError);
```

- `start()`、`stop()` 和 `remove()` 均返回 `void`；执行结果体现在 `status` 和 `lastError` 上，`remove()` 调用后会立即释放该名称。
- 每个注入对象都绑定在获取它时的那次注册上：调用 `remove()` 后，即使再注册一个同名的新注入，旧对象也不会转而控制新注入。
- Each 注入的 `children` 先按文档顺序列出已挂载的子注入，后面附上失败的子注入（顺序不固定）。每个子注入（`kind: 'component-child'`）只有 `name`、`status`、`lastError`、`stop()` 和 `subscribe()`，没有 `start()` 或 `remove()`，也不占用顶层注入名称。

## 适配器的识别

Vue、React 和 Preact 组件的声明通常无需填写 `adapter`。`makoo()` Vite 插件会在构建时为导出的组件打上框架标记（`autoAdapter` 默认为 `true`，见 [Vite 配置](../api/vite.md#makoooptions)），`inject()` 和 `injectEach()` 会在调用当场根据该标记解析对应的适配器。`makoo()` 构建时不会为 Svelte 组件打标记，挂载 Svelte 组件的声明始终需要传入 `adapter: svelteAdapter`。

对于支持自动识别的框架，也可以显式传入 `adapter` 来覆盖默认识别结果：

```ts
import { inject } from '@makoojs/core';
import { vueAdapter } from '@makoojs/vue';
import Panel from './Panel.vue';

inject({ name: 'panel', injectAt: 'body', component: Panel, adapter: vueAdapter });
```

解构导出（如 `export const { Panel } = components`）或先声明后赋值的导出（如 `export let Panel; Panel = createPanel();`）在定义处没有可供构建时标记的组件值，必须显式传入 `adapter`。若无法识别适配器，`inject()` 或 `injectEach()` 会在调用处直接抛出 `MAKOO_ADAPTER_UNRESOLVED`（详见[声明选项](../api/declarations.md)）。

由于每个声明独立解析自身的适配器，同一个 Core 实例中可以混用不同框架的组件。

在组件内部，`useInjection()` 仅提供所属注入的控制方法，不暴露组件自身的 `status`（组件状态需在外部通过 `core.injection(name)` 读取）；`useAttachedListener()` 用于读取附属监听状态，`useListener()` 用于读取和控制独立监听。

## 附属监听与独立监听

宿主监听绑定在宿主网页自身的元素上（如网站自带的按钮、输入框或播放器），而组件内部元素的事件由各前端框架自行处理。

- **附属监听**：声明在 `inject({ listeners: [...] })` 中，从属于该组件，随组件挂载而启动、随组件停止而解绑。可在组件外通过 `injection.attachedListeners` 查看，或在组件内通过 `useAttachedListener(name)` 读取。
- **独立监听**：直接传给 `core.apply([...])`，拥有独立的名称与控制方法，组件关闭后仍可继续运行。

只在组件打开期间需要响应的宿主事件用附属监听；用来唤醒组件或全页常驻的事件（如全局快捷键）用独立监听。附属监听出错会向上传递并停止所属组件，而独立监听出错只影响自身，详见[失败如何影响上一层](./lifecycle.md#失败如何影响上一层)。

## 挂载目标与组件容器

`injectAt` 匹配到的宿主 DOM 节点称为**挂载目标（mount target）**。Core 不会直接把组件渲染在挂载目标本身上，而是在挂载目标内部追加一个独立的**组件容器（component container）**，再交由适配器把组件挂载进该容器。卸载清理时，Core 只移除这个组件容器，不会破坏挂载目标原有的其他子节点。

## 状态表示可用性

各对象的状态枚举值如下：

- **组件注入**：`idle`、`waiting`、`mounted`、`stopping`、`failed`
- **Each 注入**：`idle`、`collecting`、`stopping`、`failed`
- **Each 子注入**：`idle`、`mounted`、`stopping`、`failed`
- **监听（独立 / 附属）**：`idle`、`waiting`、`bound`、`stopping`、`failed`

`status` 表示该注入或监听当前是否挂载/绑定就绪，而不是网页上的业务事件状态：

- 用户点击网页元素触发事件回调时，监听状态仍保持 `bound`。
- 事件回调内部抛错时，Makoo 会通过控制台和实例 `diagnostic` 通知上报，不会将回调错误写入监听的 `lastError`，也不会改变 `bound` 状态。
- 失败的子注入在对应元素仍留在页面上时会保留在 `children` 中，不会触发实例诊断。

## 下一步

- [挂载组件](./injection.md)：声明单个组件或通过 `injectEach()` 挂载列表组件。
- [控制注入](./control.md)与[读取注入状态](./status.md)：使用注入对象的控制方法与状态订阅。
- [注入的生命周期](./lifecycle.md)：了解单次挂载的完整执行与清理流程。
