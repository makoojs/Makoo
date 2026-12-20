---
description: 在 vite.config.ts 中配置 Makoo 插件、userscript 元信息与构建选项。
---

# 项目配置

在 `vite.config.ts` 中通过 `makoo()` 配置浏览器入口、应用元信息与 userscript 构建项（组件与监听声明写在浏览器入口文件中，见[挂载组件](./injection.md)）。

以下示例使用 Vue，其他框架请替换为对应的 Vite 插件：

| 框架 | Vite 插件 |
| --- | --- |
| Vue | `@vitejs/plugin-vue` |
| React | `@vitejs/plugin-react` |
| Preact | `@preact/preset-vite` |
| Svelte | `@sveltejs/vite-plugin-svelte` |

```ts [vite.config.ts]
import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';
import { makoo, makooDev } from '@makoojs/cli';

export default defineConfig({
  server: { port: 5173 },
  build: { outDir: 'dist' },
  plugins: [
    vue(),
    makoo({
      entry: './src/main.ts',
      app: {
        name: 'my-script',
        version: '0.0.1',
        description: 'Tools for example.com'
      },
      monkey: {
        userscript: {
          namespace: 'npm/makoo',
          match: ['https://example.com/*']
        }
      }
    }),
    makooDev()
  ]
});
```

## 应用元信息

`app` 为必填项，其中的 `name` 与 `version` 用于生成 userscript 的 `@name` 和 `@version`，`description` 为可选项。

`monkey.userscript` 用于配置 `namespace`、`match`、权限声明（`@grant`、`@connect`）及外部资源等 userscript 头部字段。

## 页面匹配与元素选择器

`monkey.userscript.match` 决定脚本管理器在哪些网址加载该脚本（例如 `https://example.com/*`）；应用代码中的 `injectAt` 和 `listenAt` 则是进入页面后用于查找宿主 DOM 节点的 CSS 选择器。

修改 `monkey.userscript` 中的元信息后，需确认脚本管理器中的脚本头部已同步更新，详见[本地开发](./development.md)。

## 入口和项目目录

`entry` 指定浏览器端入口文件，支持绝对路径或相对路径。相对路径基于 `makoo()` 的 `root` 解析；未指定 `root` 时基于当前进程工作目录（`process.cwd()`）。

如果从非项目根目录启动命令，建议显式保持 Vite 的 `root` 与 `makoo()` 的 `root` 一致。例如当配置文件位于项目根目录时，可用 `fileURLToPath(new URL('.', import.meta.url))` 获取该目录并同时传给 Vite 和 `makoo()`。

`document`、GM API 等浏览器接口只能在 `entry` 及其导入的模块中调用，切勿在 Node 执行的 `vite.config.ts` 中运行。

## 开发与构建选项

| 配置项 | 所在位置 |
| --- | --- |
| 开发服务端口、host、strictPort | Vite 顶层 `server` |
| 输出目录、JS 压缩 | Vite 顶层 `build` |
| 预览服务端口、host | Vite 顶层 `preview` |
| 产物文件名、`.meta.js` 生成、外部依赖 | `makoo()` 的 `monkey.build` |
| 是否自动打开安装页、开发脚本名称前缀 | `makoo()` 的 `monkey.server` |
| 构建时自动识别组件适配器（Vue、React、Preact） | `makoo()` 的 `autoAdapter`（默认 `true`） |
| 开发终端注入状态面板 | 在 `plugins` 中加入 `makooDev()` |

- source map、静态资源目录、CORS 等底层选项由 `vite-plugin-monkey` 接管固定，在 Vite 顶层配置中修改不会生效；构建产物默认不压缩 JS。详见[由 vite-plugin-monkey 决定的设置](../api/vite.md#由-vite-plugin-monkey-决定的设置)。
- 开发脚本名称默认为 `server:${app.name}`（如 `server:my-script`）。向 `monkey.server.prefix` 传入函数可自定义前缀，传入字符串则会直接作为完整的开发脚本名称，详见[默认值与字段约束](../api/vite.md#默认值与字段约束)。
- 临时覆盖端口或目录可通过 CLI 参数传入，例如 `pnpm exec makoo dev --port 5174`，未传入的选项沿用配置文件，详见 [CLI 命令](../api/cli.md)。

## 同时使用 React 和 Preact

在同一项目中混用 React 与 Preact 组件时，由于两个 Vite 插件默认都会处理所有 `.jsx` 和 `.tsx` 文件，需补充以下两项配置：

```ts [vite.config.ts]
import react from '@vitejs/plugin-react';
import preact from '@preact/preset-vite';

export default defineConfig({
  plugins: [
    react(),
    preact({ reactAliasesEnabled: false }),
    makoo({ /* ... */ })
  ]
});
```

```tsx [src/ReactBadge.tsx]
/** @jsxImportSource react */
import { useState } from 'react';

export default function ReactBadge() {
  const [count, setCount] = useState(0);
  return <button onClick={() => setCount(count + 1)}>{count}</button>;
}
```

- `reactAliasesEnabled: false`：关闭 `@preact/preset-vite` 将 `react` 和 `react-dom` 重定向到 `preact/compat` 的默认别名。若保持默认值 `true`，项目中的所有 React 组件实际会运行在 Preact 上，并被识别为 Preact 组件。
- 在每个 React 组件文件顶部添加 `/** @jsxImportSource react */`，指定该文件的 JSX 编译为 React 元素。若缺少该注释，JSX 会编译为 Preact 元素，而文件中导入的 hooks 来自 React，导致 `inject()` 抛出 `MAKOO_ADAPTER_UNRESOLVED`（`status` 为 `'ambiguous'`）；此时即使显式传入 `adapter: reactAdapter` 也无法正常工作，因为 React 无法渲染 Preact 元素。

Preact 组件文件保持原样即可，无需额外配置。

## 外部依赖与权限

`monkey.build.externalGlobals` 可将依赖提取为通过 `@require` 加载的外部全局变量，配合 `cdn` 工具函数生成 CDN 地址。该配置仅在 `makoo build` 时生效，`pnpm dev` 始终加载本地安装的依赖。

`monkey.build.autoGrant` 默认为 `true`，构建时会扫描代码中用到的 GM API 并自动写入 `.user.js` 的 `@grant`。由于开发脚本固定声明 `@grant *`，开发阶段可用的 GM API 在打包后仍建议核对产物头部的 `@grant` 列表。GM API 的导入方式见 [Userscript API](../api/monkey.md)。

完整的配置字段、默认值与类型定义见 [Vite 插件参考](../api/vite.md)。
