---
description: 了解开发模式下 Vite 与框架插件如何处理组件热更新与入口整页刷新。
---

# 热更新

Makoo 自身不介入模块热更新（HMR），本地开发时的代码更新由 Vite 和所选框架的 Vite 插件处理。

## 默认会发生什么

| 修改内容 | 更新方式 |
| --- | --- |
| Vue 单文件组件（`.vue`） | `@vitejs/plugin-vue` 在组件内就地热替换，不重新执行入口 |
| 仅导出组件的 React 模块 | React Fast Refresh 就地热替换，不重新执行入口 |
| 导出了非组件值的 React 模块 | 更新沿导入链向上冒泡至入口，触发宿主页面整页刷新 |
| 入口 `main.ts` 或其导入的普通 TS/JS 模块 | 触发宿主页面整页刷新 |
| 样式文件 | 由 Vite 或框架插件直接热更新样式表 |

Preact 与 Svelte 项目的组件热替换分别由 `@preact/preset-vite` 和 `@sveltejs/vite-plugin-svelte` 处理，入口与样式的更新规则与上表一致。

在默认流程下：

- **组件就地热更新时**：入口模块不会重新执行，`createMakoo()` 也不会再次调用。
- **整页刷新时**：浏览器直接刷新宿主页面，旧页面中的 Core 实例、组件与事件监听随页面一并销毁，新页面重新加载开发脚本并只创建一个新的 Core 实例。

因此，默认开发流程下不会出现热更新导致组件重复挂载的问题，也无需在 `main.ts` 中编写 `import.meta.hot.dispose()`（入口模块本身不是 HMR 接受边界，写了也不会触发）。

## 为什么入口更新会刷新整个页面

Vite 检测到文件修改后，会沿模块导入链向上查找调用了 `import.meta.hot.accept()` 的边界模块。由于入口 `main.ts` 位于导入链顶端且默认不调用 `accept()`，Vite 会回退为通知浏览器执行整页刷新。

开发模式下，`vite-plugin-monkey` 让脚本先加载 Vite 客户端，再加载你的入口模块，因此 Vite 触发的整页刷新作用于当前宿主网页本身。

## 自定义热更新边界

只有当你主动在创建 Core 实例的模块中调用了 `import.meta.hot.accept()` 时，才需要手动清理旧实例。此时 HMR 更新会在该模块截断并重新执行模块代码，若不销毁旧实例，页面上会同时存在新旧两个 Core 实例。

若确需自定义 HMR 边界，请在同模块内配合 `import.meta.hot.dispose()` 销毁旧实例：

```ts
import { createMakoo } from '@makoojs/core';

const core = createMakoo();
// ...调用 core.apply()

if (import.meta.hot) {
  import.meta.hot.accept();
  import.meta.hot.dispose(() => core.dispose());
}
```

通常建议直接将 `createMakoo()` 和 `apply()` 放在普通入口模块中，交由默认的整页刷新处理。

## 配置和依赖变化

安装或升级依赖、修改 `vite.config.ts` 后，若 Vite 未自动重启，可在开发终端按 `r` 手动重启服务。修改 `@match` 等 userscript 元信息后，还需确认脚本管理器中的开发脚本已同步更新，详见[本地开发](./development.md)。

## 下一步

- [本地开发](./development.md)：启动开发服务并在终端查看注入状态。
- [常见问题](./troubleshooting.md)：排查重复挂载与开发脚本未更新。
