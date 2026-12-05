---
description: 把 Vue 或 React 组件注入并挂载到一个或多个网页元素。
---

# 挂载组件

注入会把 Vue 或 React 组件挂载到网页 DOM。本页说明如何声明单个组件、选择挂载目标，以及为多个匹配元素创建子注入。

## 声明单个组件

在浏览器入口创建 Core 实例，并把适配器对象直接传给 `inject()`：

::: code-group
```ts [Vue]
import { createMakoo, inject } from '@makoojs/core';
import { vueAdapter } from '@makoojs/vue';
import Badge from './Badge.vue';

const core = createMakoo();
core.apply([
  inject({
    name: 'badge',
    injectAt: '#header',
    adapter: vueAdapter,
    component: Badge
  })
]);
```
```ts [React]
import { createMakoo, inject } from '@makoojs/core';
import { reactAdapter } from '@makoojs/react';
import Badge from './Badge';

const core = createMakoo();
core.apply([
  inject({
    name: 'badge',
    injectAt: '#header',
    adapter: reactAdapter,
    component: Badge
  })
]);
```
:::

`name` 在同一个 Core 实例中唯一。`injectAt` 是挂载目标的 CSS 选择器。组件和适配器对象必须来自同一个框架。

## 选择挂载目标

1. 在目标网页按 F12 打开开发者工具，选中要放组件的元素。
2. 在元素上右键，选择「复制」→「复制 selector」。
3. 把复制的选择器写入 `injectAt`。

Core 使用第一个匹配元素，并在其中追加一个组件容器。要处理所有匹配元素，请使用[Each 注入](#在每个匹配元素上挂载)。浮动面板可挂载到 `body`，并用 `position: fixed` 定位。

## 把数据传给组件

`props` 会传给根组件。Vue 和 React 组件分别按各自框架的方式声明和读取 props：

```ts
inject({
  name: 'badge',
  injectAt: '#header',
  adapter: vueAdapter,
  component: Badge,
  props: { label: 'Makoo' }
});
```

需要从外部更新 Vue 组件时，把变化数据放进 `reactive()` 对象的属性，再将该对象作为 prop 传入：

以下片段沿用上方声明的 `core`、`vueAdapter` 和 `Badge`。

```ts
import { reactive } from 'vue';

const state = reactive({ label: '加载中' });
core.apply([
  inject({
    name: 'badge',
    injectAt: '#header',
    adapter: vueAdapter,
    component: Badge,
    props: { state }
  })
]);

state.label = '已就绪';
```

## 等待挂载目标

目标尚未出现时，组件状态为 `waiting`。默认等待 15 秒；可以用 `timeout` 设置等待时限，单位为毫秒：

```ts
inject({
  name: 'badge',
  injectAt: '#comments',
  adapter: vueAdapter,
  component: Badge,
  timeout: 60000
});
```

超时后状态为 `failed`，`lastError.code` 为 `MAKOO_TARGET_WAIT_TIMEOUT`。目标只在用户操作后出现时，可在适当时机调用 `core.injection('badge').start()`。

## 处理挂载目标被替换

单页应用可能移除挂载目标并创建新元素。需要组件跟随新元素时，在声明中设置 `reinject: true`，见[应对节点替换](./reinject.md)。

## 在每个匹配元素上挂载

使用 `injectEach()` 为当前和之后出现的匹配元素各创建一个子注入：

::: code-group
```ts [Vue]
import { createMakoo, injectEach } from '@makoojs/core';
import { vueAdapter } from '@makoojs/vue';
import Badge from './Badge.vue';

const core = createMakoo();
core.apply([
  injectEach({
    name: 'badges',
    injectAt: '.comment .author',
    adapter: vueAdapter,
    component: Badge
  })
]);
```
```ts [React]
import { createMakoo, injectEach } from '@makoojs/core';
import { reactAdapter } from '@makoojs/react';
import Badge from './Badge';

const core = createMakoo();
core.apply([
  injectEach({
    name: 'badges',
    injectAt: '.comment .author',
    adapter: reactAdapter,
    component: Badge
  })
]);
```
:::

Each 注入没有等待超时、`reinject` 或附属监听。没有匹配元素时保持 `collecting` 并继续查找。子注入状态为 `idle`、`mounted` 或 `failed`，并按文档顺序列在 Each 注入的 `children` 中。

子注入干净地离开页面后会转为 `idle` 并从 `children` 退休。若元素离开后又在 Core 观察到断开前插回页面，当前子注入会继续使用。需要控制子注入时，见[控制 Each 子注入](./control.md#控制-each-子注入)。

## 下一步

- [监听页面事件](./listeners.md)：声明附属监听或独立监听。
- [控制注入](./control.md)：启动、停止和移除组件注入。
- [读取注入状态](./status.md)：订阅状态和读取错误。
