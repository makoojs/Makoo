# 贡献指南

欢迎参与 Makoo 的开发。下面是日常协作和提 PR 前需要了解的基本约定。

## 开发环境

仓库使用 pnpm workspace 管理：

```bash
pnpm install
```

常用命令：

```bash
pnpm build
pnpm test
pnpm docs:build
pnpm changeset
```

## 项目结构

- `packages/core`：框架无关的运行时核心
- `packages/cli`：CLI 命令、配置解析、Vite 插件与 userscript 集成
- `packages/vue`：Vue 适配器与 `VuePlugin`
- `packages/react`：React 适配器
- `packages/preact`：Preact 适配器
- `packages/svelte`：Svelte 适配器
- `packages/create-makoo`：项目脚手架
- `apps/docs-website`：VitePress 文档站

改代码时请守住各包的边界，不要把某个框架特有的逻辑写进 `packages/core`。

## 提 PR 前的本地检查

CI 会跑构建、测试和文档构建，但请先在本地过一遍再提，省得来回折腾。

改了代码，至少跑一遍：

```bash
pnpm test
```

动了公开 API、CLI 行为、构建产物、导出字段或包依赖，先构建再测：

```bash
pnpm build
pnpm test
```

改了文档，先验证构建，再起本地服务点开页面看一遍排版、导航和链接：

```bash
pnpm docs:build
pnpm docs:dev
```

## 分支命名

分支名统一用 `<type>/<short-description>`，简短英文，单词间用 `-` 连接：

```text
feat/vue-plugin-options
fix/cli-config-resolution
docs/getting-started
ci/changesets-release
```

常用类型：

- `feat`：新功能
- `fix`：修 bug
- `docs`：文档
- `test`：测试
- `refactor`：不改行为的重构
- `chore`：工具、配置、依赖或维护
- `ci`：CI/CD

## Commit Message

使用 Conventional Commits（`<type>: <summary>`），类型与分支一致，用简短英文说明实际改动：

```text
feat: add vue plugin options
fix: resolve cli config path
docs: update getting started guide
ci: add changesets release workflow
```

## Issue 与 Pull Request

提 PR 不要求先建 issue，小修、文档和维护改动直接提就行。如果这次 PR 解决的是已有 issue，在描述里加上：

```text
Closes #123
```

PR 标题同样遵循 Conventional Commits：

```text
feat: add vue plugin options
fix: resolve cli config path
docs: update getting started guide
```

描述请按 `.github` 下的 PR 模板填写。PR 由维护者 review，合并前请确认 CI 通过、Changeset 与改动范围一致。

## Changeset

如果改动会影响 npm 包使用者，提交前跑一下：

```bash
pnpm changeset
```

一般需要加 Changeset 的情况：修包里的 bug、加新功能、改公开 API 或 CLI 行为，或者动了构建产物、导出字段、包依赖。

只改测试、只改文档、调整内部 CI/工具配置，或者不影响发布包行为的重构，不需要加。

发布包有改动但没带 `.changeset/*.md` 时，CI 只会提醒，不会直接打断流程。`Version Packages` PR 由 Changesets 自动生成，不需要手动补 Changeset。

## 版本与发布

Makoo 用 Changesets 管版本、CHANGELOG 和 npm 发布：

1. 功能 PR 合进 `main`。
2. Release workflow 自动创建或更新 `Version Packages` PR。
3. 核对并合并 `Version Packages` PR 后，CI 会自动构建、测试并发布需要更新的包。

除非正在处理 Changesets 生成的版本 PR，不要手动改 `package.json` 里的版本号。

## 文档

文档源码在 `apps/docs-website/docs`，由 GitHub Pages workflow 自动部署。改完后请跑 `pnpm docs:build`，并在浏览器里实际确认过页面效果再提交。
