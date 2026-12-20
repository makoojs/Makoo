---
description: 使用 inject 与 injectEach 将 Vue、React、Preact 或 Svelte 组件挂载到宿主页面元素。
---

# 挂载组件

`inject()` 用于把组件挂载到单个宿主元素，`injectEach()` 用于为页面上所有匹配元素分别挂载组件。

## 声明单个组件

在浏览器入口创建 Core 实例并调用 `core.apply()`。`makoo()` Vite 插件会在构建时为导出的 Vue、React 和 Preact 组件打上框架标记，声明中通常无需填写 `adapter`；Svelte 组件则需传入 `adapter: svelteAdapter`（详见[适配器的识别](./concepts.md#适配器的识别)）：

```ts
core.apply([
  inject({
    name: 'badge',
    injectAt: '#header',
    component: Badge
  })
]);
```

`name` 在同一个 Core 实例内必须唯一，`injectAt` 是目标宿主元素的 CSS 选择器。

## 选择挂载目标

1. 在目标网页按 F12 打开开发者工具，选中准备挂载组件的宿主元素。
2. 右键点击该元素，选择「复制」→「复制 selector」。
3. 将复制的选择器填入 `injectAt`。

`inject()` 只匹配第一个符合条件的元素，并在其内部末尾创建一个组件容器。若需要对所有匹配元素挂载组件，请使用 [Each 注入](#在每个匹配元素上挂载)。悬浮面板等全局组件可直接挂载到 `body`，再通过 `position: fixed` 定位。

## 把数据传给组件

通过 `props` 可以向根组件传参，组件内部按各自框架的约定声明并接收 props：

```ts
inject({
  name: 'badge',
  injectAt: '#header',
  component: Badge,
  props: { label: 'Makoo' }
});
```

如果需要在组件外部动态更新 Vue 组件的数据，可以把可变字段放进 `reactive()` 对象，再将该对象作为 prop 传入：

```ts
import { reactive } from 'vue';

const state = reactive({ label: '加载中' });
core.apply([
  inject({
    name: 'badge',
    injectAt: '#header',
    component: Badge,
    props: { state }
  })
]);

state.label = '已就绪';
```

## 等待挂载目标

当目标节点尚未渲染出来时，组件注入处于 `waiting` 状态。默认等待时限为 15 秒，可通过 `timeout`（毫秒）调整：

```ts
inject({
  name: 'badge',
  injectAt: '#comments',
  component: Badge,
  timeout: 60000
});
```

超过等待时限仍未找到目标时，状态变为 `failed`，`lastError.code` 为 `MAKOO_TARGET_WAIT_TIMEOUT`。如果目标节点只有在用户触发某个操作后才会出现，可以在对应时机手动调用 `core.injection('badge').start()`。

## 处理挂载目标被替换

单页应用在切换视图或局部重绘时，可能会销毁原有挂载目标并插入新节点。需要在节点替换后自动重新挂载时，在声明中设置 `reinject: true`，详见[应对节点替换](./reinject.md)。

## 在每个匹配元素上挂载

对于评论列表、信息流卡片这类重复结构，使用 `injectEach()` 可以为当前已有及后续新增的每个匹配元素分别创建子注入：

```ts
core.apply([
  injectEach({
    name: 'badges',
    injectAt: '.comment .author',
    component: Badge
  })
]);
```

Each 注入不设等待超时，也不支持 `reinject` 或附属监听；页面上暂时没有匹配元素时，组状态保持 `collecting` 并持续监听 DOM 变化。

每个匹配元素对应一个子注入（状态为 `idle`、`mounted`、`stopping` 或 `failed`）：

- `children` 先按文档顺序列出已挂载的子注入，后面附上失败的子注入（顺序不固定）。
- 宿主的匹配元素从页面移除或子注入被手动停止后，对应的子注入会从 `children` 中移除；挂载或清理失败的子注入则会留在 `children` 中，直到该元素脱离页面或整组停止。
- 如果元素从页面移除后，又在 Core 检测到断开前重新插回页面，当前子注入会继续使用。需要单独控制子注入时，见[控制 Each 子注入](./control.md#控制-each-子注入)。

## 下一步

- [监听页面事件](./listeners.md)：声明附属监听或独立监听。
- [控制注入](./control.md)：启动、停止和移除组件注入。
- [读取注入状态](./status.md)：订阅状态变化与读取错误信息。
