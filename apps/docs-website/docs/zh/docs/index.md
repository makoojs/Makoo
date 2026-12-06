---
description: Makoo 用注入把组件挂载到网页 DOM，并管理宿主事件监听和页面变化时的收尾。
---

# Makoo 文档

Makoo 用**注入**（把组件挂载到网页 DOM）为用户脚本添加页面功能。你用 Vue 或 React 编写组件，再声明挂载位置和要监听的宿主事件。Makoo 负责等待元素出现、挂载组件、绑定事件，并在网页替换节点或功能停止时清理。开发服务和 userscript 构建由 Vite 与 `vite-plugin-monkey` 提供。

支持 Tampermonkey、Violentmonkey 和 ScriptCat。你需要了解 JavaScript、CSS 选择器，以及所选框架的组件写法。

## 从这里开始

第一次使用，请按顺序完成两篇教程：

1. [创建第一个 Makoo 脚本](./getting-started.md)：创建项目、安装开发脚本，在网页上看到第一个组件。
2. [构建一个可开关的工具面板](./tutorial.md)：监听网页标题，关闭并重新打开面板。

已有 Vite 项目，请看[接入已有项目](./installation.md)。

## 按需阅读

| 你想要 | 阅读 |
| --- | --- |
| 完成某个具体任务 | 操作指南：[挂载组件](./injection.md)、[监听页面事件](./listeners.md)、[控制注入](./control.md)、[读取注入状态](./status.md)、[应对节点替换](./reinject.md) |
| 配置、调试与发布 | [项目配置](./configuration.md)、[本地开发](./development.md)、[构建与预览](./build.md)、[常见问题](./troubleshooting.md) |
| 理解运行方式 | [核心概念](./concepts.md)、[注入的生命周期](./lifecycle.md)、[错误的分类与处置](./errors.md)、[热更新](./hmr.md) |
| 查询参数、返回值和类型 | [API 参考](../api/core.md) |

## 什么时候适合使用

当一个用户脚本要在多个位置放组件、监听网站元素的事件，并且要应对异步加载的 DOM、单页应用的节点替换和资源释放时，Makoo 能把这些事统一管理起来。

如果只是在页面加载时改一次某个元素，直接使用原生 DOM API 通常就够了。

## 包的分工

| 包 | 运行在 | 用途 |
| --- | --- | --- |
| `@makoojs/core` | 浏览器 | 创建 Core 实例，声明注入，读取状态并控制运行 |
| `@makoojs/vue` / `@makoojs/react` | 浏览器 | 提供框架适配器和组件内使用的 hooks |
| `@makoojs/cli` | Node | 提供 `makoo()`、`makooDev()` Vite 插件与 `dev`、`build`、`preview` 命令 |
| `@makoojs/cli/monkey` | 浏览器 | 调用脚本管理器的 GM API |
| `@makoojs/create-makoo` | Node | 创建新项目 |
