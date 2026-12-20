# @makoojs/core

<p>
  <a href="https://www.npmjs.com/package/@makoojs/core"><img alt="npm" src="https://img.shields.io/npm/v/@makoojs/core?style=flat-square"></a>
  <a href="https://github.com/makoojs/Makoo/blob/main/LICENSE"><img alt="License" src="https://img.shields.io/badge/License-MIT-yellow?style=flat-square"></a>
</p>

<p>
  <a href="https://makoojs.github.io/Makoo/zh/api/core">API 参考</a> •
  <a href="https://github.com/makoojs/Makoo">Makoo</a> •
  <a href="https://github.com/makoojs/Makoo/blob/main/packages/core/README.md">English</a>
</p>

Makoo 的核心包，运行在浏览器中。你用它创建 Core 实例，声明组件和网页事件监听，再控制它们、读取它们的状态。等待目标元素、挂载、节点被替换后恢复和清理都在这里完成。

它本身不绑定前端框架，组件挂载交给对应的适配器包：[`@makoojs/vue`](https://www.npmjs.com/package/@makoojs/vue)、[`@makoojs/react`](https://www.npmjs.com/package/@makoojs/react)、[`@makoojs/preact`](https://www.npmjs.com/package/@makoojs/preact) 或 [`@makoojs/svelte`](https://www.npmjs.com/package/@makoojs/svelte)。

## 安装

```sh
pnpm add @makoojs/core
```

> [!TIP]
> 用 `pnpm dlx @makoojs/create-makoo` 创建的项目已经装好了它，不需要单独安装。

## 用法

### 声明组件与监听

```ts
import { createMakoo, inject, listen } from '@makoojs/core';
import Panel from './Panel.vue';

const core = createMakoo();

core.apply([
  inject({
    name: 'panel',
    injectAt: '#sidebar',
    component: Panel,
    // 网站替换掉 #sidebar 后重新挂载
    reinject: true,
    listeners: [
      // 附属监听：随 panel 一起启动和停止
      listen({
        name: 'search',
        listenAt: '#search-form',
        type: 'submit',
        callback: () => console.log('提交了搜索')
      })
    ]
  }),
  // 独立监听：不属于任何组件
  listen({
    name: 'escape',
    listenAt: 'body',
    type: 'keydown',
    callback: (event) => {
      if ((event as KeyboardEvent).key === 'Escape') console.log('按下了 Escape');
    }
  })
]);
```

> [!NOTE]
> 使用 [`@makoojs/cli`](https://www.npmjs.com/package/@makoojs/cli) 的 `makoo()` 构建时，导出的 Vue、React 和 Preact 组件会自动关联对应框架的适配器。脱离 `makoo()` 使用，或遇到无法自动识别的组件（包括 Svelte 组件）时，`inject()` / `injectEach()` 会抛出 `MAKOO_ADAPTER_UNRESOLVED`，手动传入 `adapter` 即可（如 `adapter: vueAdapter`）。

### 在每个匹配元素上挂载

`injectEach()` 把同一个组件挂载到每个匹配 `injectAt` 的元素上，之后出现的元素也会挂载；一个都没匹配到时会持续监视：

```ts
import { injectEach } from '@makoojs/core';
import Badge from './Badge.vue';

core.apply([
  injectEach({
    name: 'badges',
    injectAt: '.comment .author',
    component: Badge
  })
]);
```

### 控制注入与读取状态

通过名称获取注入对象：组件注入和 Each 注入使用 `core.injection(name)`，独立监听使用 `core.listener(name)`。可以通过 `kind` 区分组件 (`component`) 和 Each 注入 (`component-each`)。Each 注入通过 `children` 按文档顺序列出已挂载的子注入，其后是不排序的失败子注入（保留到扫描观察到元素断开或组停止为止）；成员进出列表时会通知订阅者。

```ts
const panel = core.injection('panel');
const escape = core.listener('escape');

panel.subscribe(() => {
  console.log(panel.status, panel.lastError);
});

panel.stop();
panel.start();
escape.stop();
```

顶层注入的 `start()`、`stop()` 和 `remove()` 都不返回结果，`start()` 和 `stop()` 的结果通过 `status` 和 `lastError` 读取。`remove()` 会立即释放名称，可以马上用同一个名称再次 `apply()`。

组件的挂载和卸载都是异步的。挂载进行中，组件保持在 `waiting` 状态，Each 的子注入保持在 `idle`（尚未进入 `children`）。调用 `stop()` 或 `remove()` 后，注入会保持在 `stopping` 状态，直到 teardown 完成（包括等待在途的挂载或卸载）。在 `stopping` 期间调用的 `start()`（未被移除或销毁时）会等 teardown 完成后再执行；用已移除的名称再次 `apply()` 的注入，也会等旧注入的 teardown 完成后才启动。

清理失败时，比如组件在卸载过程中抛出错误，注入会进入 `failed` 状态，`lastError` 是 `MAKOO_INJECTION_CLEANUP_FAILED`，卸载错误以 `MAKOO_UNMOUNT_FAILED` 列在它的 `errors` 里。宿主元素随之被锁定，之后再启动也不会挂载到这个元素上。在 Each 注入中，失败的那个子注入会进入 `failed`，它所在的元素之后都会被跳过。

## 文档

- [Core 实例](https://makoojs.github.io/Makoo/zh/api/instance)：`createMakoo()` 与实例上的方法。
- [声明](https://makoojs.github.io/Makoo/zh/api/declarations)：`inject()`、`injectEach()` 与 `listen()` 的全部字段。
- [控制与状态](https://makoojs.github.io/Makoo/zh/api/status)：启动、停止、移除，以及状态值的含义。
- [错误与错误码](https://makoojs.github.io/Makoo/zh/api/errors)：错误的种类和处理方式。
