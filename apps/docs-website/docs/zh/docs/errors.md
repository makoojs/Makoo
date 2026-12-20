---
description: 了解配置、控制、执行、清理和回调五类错误的触发时机、上报渠道与影响范围。
---

# 错误的分类与处置

Makoo 将错误按产生阶段划分为五类：配置错误与控制错误同步抛给调用方，执行错误与清理错误写入对应对象的 `lastError` 并将状态置为 `failed`，回调错误则通过控制台和实例级 `diagnostic` 通知上报。

完整错误码表见[错误 API](../api/errors.md)。

## 配置错误

配置错误在注入启动前同步抛出。例如 `apply()` 检测到名称冲突、非法选择器或无效声明组合时，会直接抛错，且当次传入的整批声明均不会启动：

- 组件缺少可识别的适配器时，`inject()` 和 `injectEach()` 会在调用当场（进入 `apply()` 之前）抛出 `MAKOO_ADAPTER_UNRESOLVED`。可通过 `error.details.status` 区分具体原因：`untagged`、`ambiguous`、`unsupported` 或 `not-installed`。
- 在非 Makoo 挂载的组件中调用框架 hook，会抛出对应框架的上下文错误：`MAKOO_VUE_HOOK_OUTSIDE_COMPONENT`（Vue 下若缺少活跃的 effect scope 则抛出 `MAKOO_VUE_HOOK_OUTSIDE_SCOPE`）、`MAKOO_REACT_HOOK_OUTSIDE_COMPONENT`、`MAKOO_PREACT_HOOK_OUTSIDE_COMPONENT` 或 `MAKOO_SVELTE_HOOK_OUTSIDE_COMPONENT`（Svelte 下仅在非 Makoo 组件树的初始化阶段抛出此错；在组件初始化之外调用时，由 Svelte 自身抛出 `lifecycle_outside_component`）。

根据错误的 `code` 与 `message` 修正声明或配置即可，详见[错误 API](../api/errors.md#配置错误)。

## 控制错误

控制错误发生在调用了当前状态不允许的操作时（如查询未注册的名称，或对已移除的注入调用 `start()`）。这类错误同步抛给调用方，不会写入任何注入的 `lastError`：

- 在 Each 子注入中调用 `useAttachedListener()`，或传入当前组件未声明的监听名称，抛出 `MAKOO_ATTACHED_LISTENER_NOT_FOUND`（`details` 为 `{ name, listener }`）。
- 在适配器 `mount()`、`unmount()` 或清理回调内部同步调用控制方法，抛出 `MAKOO_CALL_INSIDE_SCOPE_CALLBACK`（`details` 为 `{ call }`）。

## 执行错误

执行错误发生在注入启动之后，例如等待目标超时、适配器 `mount()` 失败，或目标节点被移除且未启用 `reinject`。Makoo 会将错误写入该注入对象的 `lastError`，把 `status` 设为 `failed`，同时打印到控制台。

只要随后的回滚清理成功，后续仍可调用 `start()` 重新启动。对已处于 `failed` 的注入调用 `stop()` 会把 `status` 切回 `idle`，而 `lastError` 会保留到下一次调用 `start()` 时清空。

## 清理错误

卸载或回滚清理过程中抛出的错误，会汇总为 `MAKOO_INJECTION_CLEANUP_FAILED` 写入注入对象的 `lastError` 并在控制台打印。该聚合错误本身仍是 `MakooError`，具体的子错误保存在其 `errors` 数组中。

一旦发生清理失败，Core 会为涉事 DOM 元素打上残留锁；后续调用 `start()` 会跳过带锁的元素，刷新页面可清除残留锁。

调用 `core.dispose()` 销毁实例时，Core 会等待所有移除操作（包括此前调用 `remove()` 后仍在异步清理中的注入）完成，然后通过 `observe()` 发送 `instance-disposed` 通知。若销毁期间有任何注入清理失败（包括销毁时仍在进行中的挂载失败后回滚出错），通知会附带聚合错误 `MAKOO_INSTANCE_CLEANUP_FAILED`。

## 回调错误

宿主事件回调、状态订阅回调（`subscribe()`）或实例观察回调（`observe()`）抛出异常时，Makoo 会在控制台报错，并通过 `core.observe()` 发出 `diagnostic` 通知：

- 回调异常不会改变注入的 `status`，也不会写入 `lastError`。
- 单个状态订阅回调抛错不会影响其他订阅者继续收到本轮通知。
- 宿主事件回调抛错不会解绑监听，后续事件仍会正常触发回调。
- Each 子注入的挂载或清理失败只记录在该子注入自身的 `lastError` 中（元素未脱离页面时留在 `children` 内），不会发送 `diagnostic` 通知。

## 读取错误对象

Makoo 抛出或记录的所有错误均为 `MakooError` 实例：

- `code`：稳定的错误码标识
- `cause`：底层代码抛出的原始异常（存在时）
- `errors`：聚合错误所包含的子错误列表

在业务代码中，可通过注入对象的 `lastError` 或 `subscribe()` 响应注入运行状态；如需集中收集回调异常与实例销毁结果，使用 `core.observe()` 监听通知并按 `notice.type` 分发。

## 下一步

- [读取注入状态](./status.md)：订阅状态变化并读取 `lastError`。
- [注入的生命周期](./lifecycle.md)：了解清理失败与残留锁机制。
- [常见问题](./troubleshooting.md)：根据报错现象排查问题。
