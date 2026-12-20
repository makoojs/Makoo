---
description: 按脚本安装、注入状态、监听异常与清理失败等现象排查常见问题。
---

# 常见问题

脚本未按预期工作时，建议先确认本地开发服务、脚本安装状态与 `@match` 网址匹配，再结合注入对象的 `status`、`lastError` 和浏览器控制台定位原因。

## 查看注入错误

在浏览器入口订阅注入对象，可实时打印其状态和错误：

```ts
const panel = core.injection('panel');
const unsubscribe = panel.subscribe(() => {
  console.log('panel:', panel.status, panel.lastError);
});
```

如需捕获事件回调或状态订阅回调抛出的异常，可订阅实例级观察通知：

```ts
const unsubscribeDiagnostics = core.observe((notice) => {
  if (notice.type === 'diagnostic') console.error(notice.error);
});
```

排查完毕后调用返回的取消订阅函数即可。浏览器控制台同样会打印执行与清理错误；展开 `MakooError` 可查看底层 `cause` 及聚合错误的 `errors` 数组。完整错误码见[错误 API](../api/errors.md)。

## 开发服务没有启动

查看终端输出的第一条报错：确认项目依赖已安装、`entry` 指向的入口文件存在，且命令在项目根目录下执行。若提示端口占用，更换端口或结束占用进程。

`makooDev()` 默认使用独立于 Vite 的 `9999` 桥接端口。该端口被占用时 Vite 仍可正常提供服务，但终端无法显示注入状态，可通过 `makooDev({ port: 9998 })` 指定其他端口。

## 安装页打开了，网页上却没有组件

本地安装地址仅用于向脚本管理器注册脚本。安装并启用脚本后，需访问 `@match` 匹配的业务网页才能看到组件。若修改过 `@match`，请确认脚本管理器中的脚本头部已更新。

## 脚本没有运行

- 打开浏览器右上角的脚本管理器扩展菜单，确认脚本在当前页面已启用并处于运行列表。
- 检查浏览器控制台是否有模块加载失败或入口抛出的未捕获异常。
- 开发模式下确认终端的 `pnpm dev` 仍在运行。

## `apply()` 抛出错误

`apply()` 检测到配置错误（如名称冲突、选择器语法非法、无效声明对象）时会同步抛出异常，且整批声明均不会启动。

如果在调用 `inject()` 或 `injectEach()` 时直接抛出 `MAKOO_ADAPTER_UNRESOLVED`（发生在进入 `core.apply()` 之前），可检查 `error.details.status`：

- `untagged`：组件定义处缺少构建时标记。请从定义模块直接导出该组件，或显式传入 `adapter`（`makoo()` 构建时不会为 Svelte 组件打标记，始终需要传入 `adapter: svelteAdapter`）。
- `ambiguous`：同一模块内检测到了多个框架的组件标记。请拆分模块，或显式传入 `adapter`。若项目同时使用了 React 和 Preact，该报错通常由 JSX 编译配置引起，显式传入 `adapter` 无法解决，请按[同时使用 React 和 Preact](./configuration.md#同时使用-react-和-preact)调整配置。
- `not-installed`：缺少对应的框架适配器包，按 `details.package` 提示安装即可。

识别规则详见[适配器的识别](./concepts.md#适配器的识别)。

## 组件没有出现

读取注入对象的 `status` 和 `lastError`：

- `waiting`：尚未在页面中找到匹配 `injectAt` 的节点，或适配器的 `mount()` Promise 尚未完成。可在控制台执行 `document.querySelector('你的 injectAt')` 验证选择器。
- `failed` 且错误码为 `MAKOO_TARGET_WAIT_TIMEOUT`：目标节点在超时时间内未出现。请核对 `injectAt` 选择器或调大 `timeout`。
- `failed` 且错误码为 `MAKOO_MOUNT_FAILED`：组件挂载过程中抛错。展开 `lastError.cause` 查看组件内部抛出的原始异常。
- `failed` 且错误码为 `MAKOO_ATTACHED_LISTENER_FAILED`：附属监听超时或失败导致所属组件停止，原因保存在 `lastError` 中。
- `mounted`：组件已挂载到 DOM。请检查宿主页面样式是否遮挡或隐藏了组件，以及组件容器是否挂在预期的宿主节点下。
- 对于 Each 注入，挂载失败的子注入在宿主元素未脱离页面时会留在 `children` 中（可通过各子注入的 `lastError` 查看原因），不会触发实例级 `diagnostic` 通知。

若错误码为 `MAKOO_INJECTION_CLEANUP_FAILED`，表示卸载清理失败，具体错误列表位于 `lastError.errors`。

## 组件挂载后又消失

当挂载目标或组件容器从页面移除时，未启用 `reinject` 的注入会以 `MAKOO_TARGET_DETACHED` 进入 `failed`。若宿主页面属于单页应用或会局部重建节点，请在组件声明中设置 `reinject: true`，详见[应对节点替换](./reinject.md)。

目标被移除并触发 `reinject` 恢复期间，注入在清理旧挂载时保持 `waiting`；而通过 `stop()`、`remove()` 或 `dispose()` 停止运行期间，异步清理完成前状态保持 `stopping`。若状态长时间停留在这两个值，请检查自定义适配器的 `unmount()` Promise 或清理函数是否未 resolve。

## 监听没有触发

- `waiting`：尚未找到匹配 `listenAt` 的目标节点。
- `failed` 且错误码为 `MAKOO_TARGET_WAIT_TIMEOUT`：监听目标在等待时限内未出现。
- `failed` 且错误码为 `MAKOO_TARGET_DETACHED`：监听目标已从页面移除，且未启用 `reinject: true`。
- `bound` 但点击无反应：确认事件确实触发在目标节点或其后代上；若宿主页面在捕获或目标阶段调用了 `stopPropagation()`，可尝试在 `listen()` 中设置 `capture: true`。
- 回调执行中途报错：查看控制台的 `MAKOO_LISTENER_CALLBACK_FAILED`。回调抛错不会解绑监听，也不会写入 `lastError`。

此外，附属监听在所属组件完成挂载后才开始查找目标；组件处于 `waiting` 期间，附属监听不会绑定。

## 组件 hook 抛错

- `MAKOO_ATTACHED_LISTENER_NOT_FOUND`：在 Each 子注入中调用了 `useAttachedListener(name)`，或传入的名称未在当前组件的 `listeners` 中声明。
- `MAKOO_INJECTION_NOT_FOUND`：`useListener(name)` 只用于读取独立监听；传入不存在的名称或附属监听名称时会抛出此错。
- 在非 Makoo 挂载的组件或组件初始化上下文之外调用 hook，会抛出对应框架的上下文错误，详见[错误的分类与处置](./errors.md)。

## 清理失败后，组件会跳过该元素

当卸载清理出错（`MAKOO_INJECTION_CLEANUP_FAILED`）时，Core 无法确认旧组件、容器或事件是否已干净移除，因此会给涉事 DOM 元素加上**残留锁**，防止新组件与残留资源重叠。

修复清理问题后，虽然仍可调用 `start()`，但带残留锁的元素会被跳过。残留锁按注入名称隔离（移除后再用同名 `apply()` 也会继承该锁，不同名称的注入则不受影响），刷新页面或新建 Core 实例可清除残留锁。

## 组件或回调触发两次

- 检查脚本管理器是否同时启用了开发脚本（`server:...`）和正式构建脚本，测试时只保留其一。
- 确认入口模块中 `createMakoo()` 和 `apply()` 只执行了一次。
- 若在包含 `createMakoo()` 的模块中手动编写了 `import.meta.hot.accept()`，需在 `import.meta.hot.dispose()` 中调用 `core.dispose()` 销毁旧实例，详见[热更新](./hmr.md)。

## GM API 不可用

请从浏览器端代码中导入 `@makoojs/cli/monkey`，不要在 `vite.config.ts` 中调用。若开发脚本可用而正式构建产物不可用，请检查构建产物 `.user.js` 头部是否包含对应的 `@grant` 声明（开发脚本固定为 `@grant *`）。

## Preview 显示旧内容

`makoo preview` 不会重新编译源码。修改代码后请先执行 `pnpm build`，再执行 `pnpm preview`，并确认两者的 `outDir` 一致且脚本管理器已更新安装最新产物。

## 下一步

- [本地开发](./development.md)：在终端查看实时注入状态与诊断信息。
- [应对节点替换](./reinject.md)：配置节点替换后的自动重挂载与重绑定。
- [读取注入状态](./status.md)：订阅 `status`、`lastError` 与监听状态。
