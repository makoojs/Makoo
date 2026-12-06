---
description: 从脚本安装、注入状态、监听错误和清理失败等现象定位问题。
---

# 常见问题

脚本没有按预期工作时，先确认开发服务、脚本安装和网址匹配，再检查注入状态与浏览器控制台。

## 查看注入错误

在浏览器入口中订阅注入对象，观察当前状态和错误：

```ts
const panel = core.injection('panel');
const unsubscribe = panel.subscribe(() => {
  console.log('panel:', panel.status, panel.lastError);
});
```

需要查看回调诊断时，订阅实例通知：

```ts
const unsubscribeDiagnostics = core.observe((notice) => {
  if (notice.type === 'diagnostic') console.error(notice.error);
});
```

完成排查后调用返回的取消订阅函数。浏览器控制台也会显示执行和清理错误；展开 `MakooError` 可查看 `cause` 和聚合错误的 `errors`。错误码见[错误 API](../api/errors.md)。

## 开发服务没有启动

查看终端的第一条错误。确认依赖已安装、入口文件存在，并且命令是在项目目录中运行。端口被占用时，换一个端口或关闭占用它的进程。

`makooDev()` 使用独立于 Vite 的桥接端口，默认是 `9999`。端口被占用时，Vite 服务仍可运行，但终端不会显示注入状态。可以为 `makooDev({ port: 9998 })` 指定另一个端口。

## 安装页打开了，网页上却没有组件

安装页只用于安装脚本。确认脚本管理器已完成安装并启用了脚本，然后打开 `@match` 匹配的网址。修改 `@match` 后，检查脚本管理器中的脚本元信息是否已更新。

## 脚本没有运行

- 打开脚本管理器的弹出菜单，确认当前网页上脚本处于运行状态。
- 查看浏览器控制台是否有模块加载失败或入口抛出的错误。
- 确认 `pnpm dev` 仍在运行，开发脚本需要从它加载代码。

## `apply()` 抛出错误

配置错误会在 `apply()` 时同步抛出，整批声明都不会启动。检查错误的 `code`，并确认声明名称唯一、选择器有效，且传入的声明由 `inject()`、`injectEach()` 或 `listen()` 创建。

适配器直接作为对象传入声明，例如 `adapter: vueAdapter`。如果组件类型与适配器不匹配，检查 `component` 和 `adapter` 是否来自同一个框架。

## 组件没有出现

读取注入对象的 `status` 和 `lastError`：

- `waiting`：尚未找到挂载目标。在控制台用 `document.querySelector('你的 injectAt')` 检查选择器。
- `failed` 和 `MAKOO_TARGET_WAIT_TIMEOUT`：目标在等待时限内没有出现。检查 `injectAt`，或调整 `timeout`。
- `failed` 和 `MAKOO_MOUNT_FAILED`：组件挂载时出错。展开错误的 `cause` 查看组件代码中的原始异常。
- `failed` 和 `MAKOO_ATTACHED_LISTENER_FAILED`：附属监听失败使组件这一轮结束。检查 `lastError` 中的原因。
- `mounted`：组件已挂载。检查宿主 CSS 是否遮挡或隐藏了组件，以及组件容器是否位于预期挂载目标内。

清理失败时，错误码为 `MAKOO_INJECTION_CLEANUP_FAILED`，子错误列在 `lastError.errors` 中。

## 组件挂载后又消失

挂载目标或组件容器与页面断开时，未启用 `reinject` 的注入会以 `MAKOO_TARGET_DETACHED` 失败。需要自动恢复时，给组件声明设置 `reinject: true`，见[应对节点替换](./reinject.md)。

## 监听没有触发

- `waiting`：监听目标尚未出现，检查 `listenAt`。
- `failed` 和 `MAKOO_TARGET_WAIT_TIMEOUT`：监听目标在等待时限内没有出现。
- `failed` 和 `MAKOO_TARGET_DETACHED`：目标离开页面，且没有启用恢复。
- `bound` 但回调没有执行：确认事件发生在目标或其后代上；网站阻止事件冒泡时，可尝试 `capture: true`。
- 回调执行后报错：检查控制台中的 `MAKOO_LISTENER_CALLBACK_FAILED`。监听仍保持绑定，回调错误不会写入 `lastError`。

附属监听在组件挂载后才开始查找目标。组件处于 `waiting` 时，附属监听尚未绑定。

## 组件 hook 抛错

`useAttachedListener(name)` 在 Each 子注入中调用，或名称不属于当前组件时，会抛出 `MAKOO_VUE_LISTENER_NOT_FOUND` 或 `MAKOO_REACT_LISTENER_NOT_FOUND`。确认名称与组件声明中的附属监听一致，并在组件 hook 的顶层调用。

`useListener(name)` 用于读取独立监听。找不到该名称或该名称是附属监听时，会抛出 `MAKOO_INJECTION_NOT_FOUND`。

## 清理失败后，组件不再挂到同一个元素上

清理失败会为相关元素添加**残留锁**，以免新组件与旧资源重叠。错误对象的错误码为 `MAKOO_INJECTION_CLEANUP_FAILED`，具体清理错误位于 `MakooError.errors`。

修复清理问题后可以调用 `start()`。启动仍然允许，但带残留锁的元素会被跳过。刷新页面会清除残留锁。

锁按注入名称区分。移除后用相同名称重新 `apply()` 不会清除锁；换一个名称的注入不受影响。

Vue 组件在挂载过程中抛错（例如子组件的 `setup` 抛错）时，Core 无法确认 Vue 已完全清理，该元素同样被加锁。此时 `lastError.code` 为 `MAKOO_INJECTION_CLEANUP_FAILED`，`lastError.errors` 中包含 `MAKOO_MOUNT_FAILED`（其 `cause` 是原始挂载错误）和 `MAKOO_VUE_PARTIAL_MOUNT_UNCONFIRMED`。修复组件错误后刷新页面。

## 组件或回调触发两次

- 在脚本管理器中只启用一份脚本，例如开发脚本和构建产物不要同时启用。
- 确认 `createMakoo()` 和 `apply()` 只在入口中执行一次。
- 如果自定义了 Vite 热更新边界，按[热更新](./hmr.md)说明在旧实例销毁时调用 `dispose()`。

## GM API 不可用

从浏览器代码中导入 `@makoojs/cli/monkey`，不要在 `vite.config.ts` 中调用。确认脚本管理器在当前页面运行了脚本，并且构建产物的 metadata 声明了所需权限。开发脚本固定声明 `@grant *`，构建后不可用时检查对应的 `@grant`。

## Preview 显示旧内容

`preview` 不会编译源码。先重新运行 `build`，再运行 `preview`，并确认两者使用相同的 `outDir`，脚本管理器运行的是新构建的脚本。

## 下一步

- [本地开发](./development.md)：在终端查看注入和诊断。
- [应对节点替换](./reinject.md)：配置目标离开后的恢复行为。
- [读取注入状态](./status.md)：订阅 `status`、`lastError` 和监听状态。
