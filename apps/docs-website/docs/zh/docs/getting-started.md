---
description: 使用脚手架创建 Makoo 项目，并将第一个组件挂载到网页 DOM。
---

# 创建第一个 Makoo 脚本

下面用脚手架创建一个 Makoo 项目，在浏览器中安装开发脚本，并把第一个组件挂载到 `https://example.com/` 页面上。

## 1. 创建项目并启动开发服务

环境要求：Node.js 20.19 及以上的 20.x，或 22.12 及以上版本、pnpm，以及浏览器中已启用的脚本管理器。

运行脚手架命令：

```sh
pnpm dlx @makoojs/create-makoo
```

按终端提示填写项目名 `makoo-project`、匹配网址 `https://example.com/*`，选择 TypeScript 以及你熟悉的前端框架（Vue、React、Preact 或 Svelte），其余选项保持默认并确认安装依赖。完成后启动开发服务：

```sh
cd makoo-project
pnpm dev
```

如果跳过脚手架的依赖安装步骤，启动前需先执行 `pnpm install`。

## 2. 在目标网页安装并检查脚本

`pnpm dev` 启动后会在终端打印一个本地脚本地址。在浏览器中打开该地址，在脚本管理器弹出的界面中确认安装（安装页仅用于注册脚本，组件不会在该页面运行）。

安装完成后访问 `https://example.com/`，页面中央会出现带计数按钮的 Makoo 卡片。本地开发期间需保持 `pnpm dev` 持续运行。

若页面上未出现卡片，先核对地址栏是否匹配 `https://example.com/*`，再打开浏览器控制台查看报错，或参考[常见问题](./troubleshooting.md)排查。

## 3. 修改组件并观察更新

打开 `src/injections/hello-world/` 下的组件文件（Vue 为 `App.vue`，React 与 Preact 为 `App.tsx`，Svelte 为 `App.svelte`），将标题文本 `Makoo` 改为 `Hello Makoo` 并保存。

切回 `https://example.com/`，确认标题已更新。开发模式下的热更新由 Vite 及对应框架插件接管。

## 4. 查看入口中的组件声明

打开入口文件 `src/main.ts`。在 Vue、React 和 Preact 项目中，`makoo()` Vite 插件会在构建时为导出的组件打上框架标记，`inject()` 可自动识别适配器，无需填写 `adapter`；`makoo()` 不会为 Svelte 组件打标记，因此 Svelte 入口显式传入了 `svelteAdapter`：

::: code-group
```ts [Vue]
import { createMakoo, inject } from '@makoojs/core';
import App from './injections/hello-world/App.vue';

const core = createMakoo();
core.apply([
  inject({
    name: 'hello-world',
    injectAt: 'body',
    component: App
  })
]);
```
```ts [React]
import { createMakoo, inject } from '@makoojs/core';
import App from './injections/hello-world/App.tsx';

const core = createMakoo();
core.apply([
  inject({
    name: 'hello-world',
    injectAt: 'body',
    component: App
  })
]);
```
```ts [Preact]
import { createMakoo, inject } from '@makoojs/core';
import App from './injections/hello-world/App.tsx';

const core = createMakoo();
core.apply([
  inject({
    name: 'hello-world',
    injectAt: 'body',
    component: App
  })
]);
```
```ts [Svelte]
import { createMakoo, inject } from '@makoojs/core';
import { svelteAdapter } from '@makoojs/svelte';
import App from './injections/hello-world/App.svelte';

const core = createMakoo();
core.apply([
  inject({
    name: 'hello-world',
    injectAt: 'body',
    component: App,
    adapter: svelteAdapter
  })
]);
```
:::

## 下一步

- [构建一个可开关的工具面板](./tutorial.md)：在组件内关闭面板，并通过 Escape 快捷键重新打开。
- [核心概念](./concepts.md)：了解声明、注入对象以及适配器的识别机制。
- [构建与预览](./build.md)：打包生成可分发的 `.user.js` 文件。
