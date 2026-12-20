---
description: 将 Makoo 手动集成到现有 Vite 项目中，配置插件、命令与入口文件。
---

# 接入已有项目

如果已有现成的 Vite 项目，可以按以下步骤手动接入 Makoo。新项目建议直接通过脚手架初始化，见[创建第一个 Makoo 脚本](./getting-started.md)。

环境与版本要求：

- 项目启用 ESM（`package.json` 中设置 `"type": "module"`）
- Node.js：20.19 及以上的 20.x，或 22.12 及以上（不支持 21.x）
- Vite：8.2.2 及以上的 8.x
- 框架版本：Vue `>=3.3`、React 与 React DOM `>=19`、Preact `>=10`，或 Svelte `^5.13.0`

## 1. 安装依赖

::: code-group
```sh [Vue]
pnpm add @makoojs/core @makoojs/vue vue
pnpm add -D @makoojs/cli vite esbuild @vitejs/plugin-vue typescript @types/node vue-tsc
```
```sh [React]
pnpm add @makoojs/core @makoojs/react react react-dom
pnpm add -D @makoojs/cli vite esbuild @vitejs/plugin-react typescript @types/node @types/react @types/react-dom
```
```sh [Preact]
pnpm add @makoojs/core @makoojs/preact preact
pnpm add -D @makoojs/cli vite esbuild @preact/preset-vite typescript @types/node
```
```sh [Svelte]
pnpm add @makoojs/core @makoojs/svelte svelte
pnpm add -D @makoojs/cli vite esbuild @sveltejs/vite-plugin-svelte svelte-check typescript @types/node
```
:::

## 2. 配置 Vite

在 `vite.config.ts` 中注册框架插件与 `makoo()`：

::: code-group
```ts [Vue]
import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';
import { makoo, makooDev } from '@makoojs/cli';

export default defineConfig({
  plugins: [
    vue(),
    makoo({
      entry: './src/main.ts',
      app: { name: 'my-script', version: '0.0.1' },
      monkey: { userscript: { match: ['https://example.com/*'] } }
    }),
    makooDev()
  ]
});
```
```ts [React]
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { makoo, makooDev } from '@makoojs/cli';

export default defineConfig({
  plugins: [
    react(),
    makoo({
      entry: './src/main.ts',
      app: { name: 'my-script', version: '0.0.1' },
      monkey: { userscript: { match: ['https://example.com/*'] } }
    }),
    makooDev()
  ]
});
```
```ts [Preact]
import { defineConfig } from 'vite';
import preact from '@preact/preset-vite';
import { makoo, makooDev } from '@makoojs/cli';

export default defineConfig({
  plugins: [
    preact(),
    makoo({
      entry: './src/main.ts',
      app: { name: 'my-script', version: '0.0.1' },
      monkey: { userscript: { match: ['https://example.com/*'] } }
    }),
    makooDev()
  ]
});
```
```ts [Svelte]
import { defineConfig } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { makoo, makooDev } from '@makoojs/cli';

export default defineConfig({
  plugins: [
    svelte(),
    makoo({
      entry: './src/main.ts',
      app: { name: 'my-script', version: '0.0.1' },
      monkey: { userscript: { match: ['https://example.com/*'] } }
    }),
    makooDev()
  ]
});
```
:::

- `makoo()` 负责脚本打包，并在构建时为导出的 Vue、React 和 Preact 组件打上框架标记，供 `inject()` 和 `injectEach()` 自动识别适配器；Svelte 组件需要在声明中显式传入 `adapter: svelteAdapter`。完整配置项见[项目配置](./configuration.md)。
- `makooDev()` 为可选插件，用于在开发终端查看实时注入状态，详见[本地开发](./development.md)。
- `vite.config.ts` 运行在 Node 环境中，`document`、GM API 等浏览器端代码只能写在 `entry` 入口及其导入的模块内。

## 3. 添加项目命令

在 `package.json` 的 `scripts` 中配置命令：

```json
{
  "dev": "makoo dev",
  "build": "makoo build",
  "preview": "makoo preview"
}
```

## 4. 编写入口

创建 `src/main.ts`：

::: code-group
```ts [Vue]
import { createMakoo, inject } from '@makoojs/core';
import App from './App.vue';

const core = createMakoo();
core.apply([
  inject({ name: 'app', injectAt: 'body', component: App })
]);
```
```ts [React]
import { createMakoo, inject } from '@makoojs/core';
import App from './App';

const core = createMakoo();
core.apply([
  inject({ name: 'app', injectAt: 'body', component: App })
]);
```
```ts [Preact]
import { createMakoo, inject } from '@makoojs/core';
import App from './App';

const core = createMakoo();
core.apply([
  inject({ name: 'app', injectAt: 'body', component: App })
]);
```
```ts [Svelte]
import { createMakoo, inject } from '@makoojs/core';
import { svelteAdapter } from '@makoojs/svelte';
import App from './App.svelte';

const core = createMakoo();
core.apply([
  inject({ name: 'app', injectAt: 'body', component: App, adapter: svelteAdapter })
]);
```
:::

TypeScript 项目还需在 `tsconfig` 包含的声明文件（如 `src/vite-env.d.ts`）中引入 Vite 客户端类型，以支持静态资源导入：

```ts
/// <reference types="vite/client" />
```

Svelte 项目可使用 `svelte-check --tsconfig ./tsconfig.app.json` 检查 `.svelte` 文件，在 `tsconfig.app.json` 中将 `types` 设为 `["svelte", "vite/client"]`，并确保 `include` 覆盖上述声明文件（如 `src/vite-env.d.ts` 或 `env.d.ts`）、`src/**/*.ts` 与 `src/**/*.svelte`。

## 5. 运行

```sh
pnpm dev
```

打开终端打印的本地地址安装开发脚本，再访问 `@match` 匹配的网页，组件即可挂载显示。若未显示，请按[常见问题](./troubleshooting.md)排查。

## 下一步

- [挂载组件](./injection.md)：选取挂载目标并配置组件声明。
- [本地开发](./development.md)：在终端查看注入状态与诊断信息。
- [项目配置](./configuration.md)：配置 userscript 元信息与构建选项。
