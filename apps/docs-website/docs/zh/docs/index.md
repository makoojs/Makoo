---
description: Makoo 将前端组件挂载到宿主网页 DOM，并统一管理宿主事件监听与节点变化时的资源清理。
---

# Makoo 文档

Makoo 是面向 Tampermonkey、Violentmonkey 和 ScriptCat 的用户脚本开发框架。你使用 Vue、React、Preact 或 Svelte 编写组件，声明挂载位置与需要监听的宿主事件；Makoo 负责等待目标节点出现、挂载组件、绑定事件，并在宿主页面替换节点或功能停止时自动清理。本地开发服务与脚本构建基于 Vite 和 `vite-plugin-monkey`。

使用 Makoo 前，需要了解 JavaScript、CSS 选择器，以及所选框架的组件写法。

## 从这里开始

初次接触 Makoo，建议按顺序跑通以下两篇教程：

1. [创建第一个 Makoo 脚本](./getting-started.md)：通过脚手架初始化项目、安装开发脚本，在网页上挂载第一个组件。
2. [构建一个可开关的工具面板](./tutorial.md)：监听宿主页面元素，实现面板的关闭与快捷键重开。

如果准备在现有 Vite 项目中集成，请看[接入已有项目](./installation.md)。

## 按需阅读

| 你想要 | 阅读 |
| --- | --- |
| 完成某个具体任务 | 操作指南：[挂载组件](./injection.md)、[监听页面事件](./listeners.md)、[控制注入](./control.md)、[读取注入状态](./status.md)、[应对节点替换](./reinject.md) |
| 配置、调试与发布 | [项目配置](./configuration.md)、[本地开发](./development.md)、[构建与预览](./build.md)、[常见问题](./troubleshooting.md) |
| 理解运行方式 | [核心概念](./concepts.md)、[注入的生命周期](./lifecycle.md)、[错误的分类与处置](./errors.md)、[热更新](./hmr.md) |
| 查询参数、返回值和类型 | [API 参考](../api/core.md) |

## 什么时候适合使用

当用户脚本需要在网页多处挂载交互组件、监听宿主元素事件，同时还要应对异步渲染的 DOM、单页应用（SPA）的节点替换以及卸载清理时，适合用 Makoo 统一管理。

如果脚本只是在页面加载时修改一两个 DOM 节点，直接使用原生 DOM API 即可。

## 包的分工

| 包 | 运行在 | 用途 |
| --- | --- | --- |
| `@makoojs/core` | 浏览器 | 创建 Core 实例、声明注入、读取状态并控制运行 |
| `@makoojs/vue` / `@makoojs/react` / `@makoojs/preact` / `@makoojs/svelte` | 浏览器 | 提供对应框架的挂载适配器与组件内 hooks |
| `@makoojs/cli` | Node | 提供 `makoo()`、`makooDev()` Vite 插件及 `dev`、`build`、`preview` 命令 |
| `@makoojs/cli/monkey` | 浏览器 | 封装脚本管理器的 GM API |
| `@makoojs/create-makoo` | Node | 创建新项目 |
