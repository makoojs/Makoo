---
description: 打包生成可安装的 userscript，并通过本地预览服务在目标网页上验证产物。
---

# 构建与预览

完成本地开发后，使用 `makoo build` 打包生成 `.user.js` 脚本，并通过 `makoo preview` 在目标网页上安装和验证构建产物。

## 构建脚本

```sh
pnpm build
```

项目的 `build` 脚本对应 `makoo build`。脚手架生成的 TypeScript 项目会在打包前先执行类型检查（`vue-tsc -b`、`svelte-check` 或 `tsc -b`），类型检查未通过时不会生成产物。

各框架脚手架的默认打包方式：

- **Vue / React**：构建产物默认通过 `@require` 从外部加载框架（Vue 使用 jsDelivr，React 使用 `umd-react`），开发模式则使用本地安装的依赖。
- **Preact / Svelte**：构建产物默认将框架代码一并打包进脚本内。

外部依赖的配置方式见[外部依赖与权限](./configuration.md#外部依赖与权限)。

输出目录由 Vite 的 `build.outDir` 控制（默认为 `dist`）；脚本文件名默认为 `${app.name}.user.js`（例如 `app.name: 'my-script'` 对应 `dist/my-script.user.js`），可通过 `monkey.build.fileName` 自定义。仅当显式配置生成 metadata 文件时，才会额外输出 `.meta.js`。

## 检查元信息

打开生成的 `.user.js` 头部，核对以下 userscript metadata 字段：

- `@name` 与 `@version` 是否正确
- `@match` 是否覆盖目标页面
- `@grant`、`@connect`、`@require` 和 `@resource` 是否齐全

开发脚本固定声明 `@grant *`，而正式产物中的 `@grant` 由构建阶段自动扫描推导，因此用到了 GM API 时请以构建产物头部的 `@grant` 列表为准（详见[项目配置](./configuration.md)）。

## 预览并安装

```sh
pnpm preview
```

`makoo preview` 会为构建输出目录启动本地静态服务：

- 输出目录中只有一个 `.user.js` 时，访问终端打印的地址会直接跳转到该脚本，触发脚本管理器安装界面。
- 存在多个 `.user.js` 时，页面会列出所有脚本供选择。

在脚本管理器中验证正式构建产物前，请先停用对应的开发脚本（`server:...`），以免两份脚本同时运行造成组件重复挂载。正式产物不依赖本地开发服务。

## 自定义目录与调试构建

```sh
pnpm exec makoo build --outDir release
pnpm exec makoo preview --outDir release
```

`build` 与 `preview` 需指定相同的输出目录。修改源码后若未重新执行 `build`，`preview` 提供安装的仍是旧产物。

为方便排查打包后的运行问题，构建产物的 JS 默认不压缩（`vite-plugin-monkey` 固定关闭 source map，`--sourcemap` 不生效）。需要减小产物体积时，可通过 `--minify` 开启压缩：

```sh
pnpm exec makoo build --minify
```

全部命令行参数见 [CLI 命令](../api/cli.md)。

## 分发

将构建生成的 `.user.js` 文件托管到静态站点、GitHub Releases 或脚本站即可分发。用户打开 `.user.js` 链接时，浏览器中的脚本管理器会自动弹出安装页面。
