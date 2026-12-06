---
description: 创建 Makoo 项目，把第一个组件注入并挂载到网页 DOM。
---

# 创建第一个 Makoo 脚本

本教程会创建一个 Makoo 项目，在浏览器中安装开发脚本，并在 `https://example.com/` 上看到第一个组件。这里的**注入**就是把组件挂载到网页元素上。

## 1. 创建项目并启动开发服务

准备 Node.js 20.19 及以上的 20.x，或 22.12 及以上版本、pnpm，以及已启用的脚本管理器。

运行脚手架：

```sh
pnpm dlx @makoojs/create-makoo
```

按提示填写项目名 `makoo-project`、匹配网址 `https://example.com/*`，选择 TypeScript 和 Vue 或 React，其余选项保持默认。安装依赖时选择确认。然后启动开发服务：

```sh
cd makoo-project
pnpm dev
```

如果没有在脚手架中安装依赖，先运行 `pnpm install`。

## 2. 在目标网页安装并检查脚本

终端会打印一个本地地址。打开它，在脚本管理器弹出的页面中确认安装。安装页只负责安装脚本，不是组件运行的位置。

安装后打开 `https://example.com/`。页面中央应出现带计数按钮的 Makoo 卡片。开发期间保持 `pnpm dev` 运行。

如果卡片没有出现，先检查地址栏是否匹配 `https://example.com/*`，再查看浏览器控制台。更多排查步骤见[常见问题](./troubleshooting.md)。

## 3. 修改组件并观察更新

打开 `src/injections/hello-world/App.vue`，或 React 项目中的 `App.tsx`。把标题 `Makoo` 改成 `Hello Makoo` 并保存。

回到目标网页，确认标题已更新。默认开发流程由 Vite 和框架插件处理热更新。

## 4. 查看入口中的组件声明

打开 `src/main.ts`。脚手架把适配器对象直接传给 `inject()`，不需要先注册适配器：

::: code-group
```ts [Vue]
import { createMakoo, inject } from '@makoojs/core';
import { vueAdapter } from '@makoojs/vue';
import App from './injections/hello-world/App.vue';

const core = createMakoo();
core.apply([
  inject({
    name: 'hello-world',
    injectAt: 'body',
    adapter: vueAdapter,
    component: App
  })
]);
```
```ts [React]
import { createMakoo, inject } from '@makoojs/core';
import { reactAdapter } from '@makoojs/react';
import App from './injections/hello-world/App';

const core = createMakoo();
core.apply([
  inject({
    name: 'hello-world',
    injectAt: 'body',
    adapter: reactAdapter,
    component: App
  })
]);
```
:::

保存文件后，页面仍应显示新标题。你已经在真实网页上运行了第一个组件注入。

## 下一步

- [构建一个可开关的工具面板](./tutorial.md)：给组件加关闭按钮，并用 Escape 键重新打开。
- [核心概念](./concepts.md)：了解声明、注入和适配器对象。
- [构建与预览](./build.md)：生成可分发的 `.user.js`。
