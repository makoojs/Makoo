---
description: 启动本地开发服务，安装开发脚本并在终端查看注入状态与诊断信息。
---

# 本地开发

本地开发时，终端运行 Vite 开发服务，浏览器中的脚本管理器在匹配网页上加载开发脚本并拉取本地模块。

## 启动开发服务

```sh
pnpm dev
```

项目的 `dev` 脚本对应 `makoo dev`。需要临时修改端口或 host 时可直接传参，例如 `pnpm exec makoo dev --port 5174`；未指定的参数沿用 `vite.config.ts` 中的配置，完整参数见 [CLI 命令](../api/cli.md)。

## 安装开发脚本

1. 打开终端打印的本地安装地址，在脚本管理器弹出的页面中确认安装。
2. 访问 `monkey.userscript.match` 匹配的目标网页。

开发脚本从本地开发服务加载源码，开发期间需保持 `pnpm dev` 运行。修改 `@match` 等 userscript 头部信息后，请检查脚本管理器中的开发脚本是否已同步更新，必要时重新打开安装地址覆盖安装。

源码修改后的热更新行为见[热更新](./hmr.md)。

## 在终端查看注入状态

在 `vite.config.ts` 的 `plugins` 中保留 `makoo(...)`，再加入 `makooDev()`，即可在开发终端开启实时状态面板（以下以 Vue 为例，其他框架插件见[项目配置](./configuration.md)）：

```ts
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

脚手架生成的项目默认不启用 `makooDev()`，可按需手动添加。该插件仅在开发服务中运行，不影响构建产物：

- 未添加 `makooDev()` 时，终端只打印 Makoo 启动信息（版本号与访问地址），其余输出与原生 Vite 一致。
- 添加 `makooDev()` 后，直接执行 `vite` 也会启用与 `makoo dev` 相同的交互式终端界面。

浏览器页面通过独立的桥接端口向终端上报状态，默认端口为 `9999`。若该端口已被其他开发服务占用，终端会打印警告并跳过状态上报，Vite 服务照常运行；可通过 `makooDev({ port })` 更换端口，详见 [`makooDev()`](../api/vite.md#makoodev)。

打开目标网页后，终端首页的 `Runtime` 行会显示当前已连接的 Core 实例数（同一页面若创建了多个 Core 实例，会分别建立连接）。按 `t` 切换到注入状态页：

```text
Runtime 1/1 · Client 1 · Makoo1

Makoo Injections

STATUS        NAME      KIND
● mounted     panel     component
  ● bound       └ site-button  attached listener
● collecting  cards     component each
  ● failed      └ cards#5      child
    MAKOO_MOUNT_FAILED: Failed to mount "cards#5"
  ● mounted     └ cards#0      child
  ● mounted     └ cards#1      child
  ● mounted     └ cards#2      child
  ● mounted     └ cards#3      child
  … 1 more
● failed      shortcut  standalone listener
  MAKOO_TARGET_WAIT_TIMEOUT: Timed out waiting for listener "shortcut"

9 injections · 6 mounted · 1 collecting · 2 failed
```

面板各项含义：

- **首行**：当前查看的实例序号、客户端标识与实例名称；存在多个实例时按 `n` 切换。
- **顶层注入与附属监听**：每个顶层注入占一行，附属监听缩进显示在所属组件下方；顶层注入处于 `failed` 时，下一行缩进显示 `lastError` 的错误码与消息（超长时截断）。
- **Each 子注入**：每组默认最多展示 5 个子注入（格式为 `└ <组名>#<序号>`），失败的子注入排在前面并附带缩进错误行，超出的部分汇总为 `… N more`。元素仍留在页面上时，失败的子注入会留在 `children` 中并显示在表格里。
- **底部统计**：按状态汇总所有顶层注入及全部子注入（含折叠项），不计入附属监听。
- **Diagnostics**：状态订阅者、`observe()` 回调和宿主事件回调抛出的异常展示在 `Diagnostics` 区域，最多保留最近 5 条。

目标网页刷新时，旧连接断开并自动切换为新页面的连接状态。`makooDev()` 仅被动采集状态，不会启动、停止或移除任何注入；业务代码的 `console.log` 与完整错误堆栈仍需在浏览器控制台查看。

## 终端快捷键

启用 `makooDev()` 并在交互式终端运行时，单键即可触发操作，无需按回车：

| 按键 | 功能 |
| --- | --- |
| `i` | 打开开发脚本安装页（可用时显示） |
| `t` | 在注入状态页与首页之间切换 |
| `n` | 切换到下一个已连接的 Core 实例 |
| `e` | 在注入状态页切换每组子注入的显示上限（5 个 / 20 个） |
| `l` | 在日志页与首页之间切换 |
| `c` | 切换到日志页并清屏 |
| `r` | 重启 Vite 开发服务 |
| `u` | 返回首页查看服务地址 |
| `o` | 在默认浏览器中打开开发服务地址 |
| `h` | 打开或关闭快捷键帮助页 |
| `Esc` | 从帮助页返回上一页，或从其他页面回到首页 |
| `q` / `Ctrl+C` | 退出开发服务 |

其中 `e` 键仅在注入状态页、且存在子注入数量超过 5 个的 Each 组时显示并生效。首页会提示新增的开发日志条数，按 `l` 可查看 Vite 与工具链输出。

## 非交互环境

在 CI 或输出被重定向的非交互终端中，不会渲染多页交互界面：启用 `makooDev()` 时仅在启动时打印一次首页信息，后续只以纯文本输出连接数变化与开发日志，不打印注入状态表。

## 下一步

- [读取注入状态](./status.md)：在浏览器代码中订阅注入状态与错误。
- [常见问题](./troubleshooting.md)：排查脚本连接、挂载状态与诊断报错。
