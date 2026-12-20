# 错误

Makoo 抛出或报告的错误都是 `MakooError` 的实例。每个错误都有错误码 `code`，用于在代码中区分错误种类。错误何时发生、如何处理，见[错误的分类与处置](../docs/errors.md)。

## `MakooError` {#makooerror}

```ts
class MakooError extends Error {
  readonly code: string;
  readonly category?: ErrorCategory;
  readonly details?: unknown;
  readonly errors?: readonly unknown[];
  constructor(message: string, options: { code: string; ... });
}
```

| 字段 | 说明 |
| --- | --- |
| `name` | `'MakooError'` |
| `message` | 说明 Makoo 在对什么做什么，例如 `Failed to mount "panel"` |
| `code` | 错误码；见下表 |
| `category` | 错误所属的投递渠道：`'configuration'`、`'control'`、`'execution'`、`'cleanup'` 或 `'callback'` |
| `details` | 错误码的结构化上下文，例如等待超时的 `{ name, selector, timeout }`；形状跟随错误码 |
| `errors` | 聚合码的子错误；顺序见[聚合错误](#聚合错误) |
| `cause` | 包装的底层错误，例如适配器或事件处理函数抛出的值。Makoo 自己发现的问题没有 `cause`，如超时和目标失效 |

在浏览器控制台展开错误对象，顺着 `cause` 可以找到原始代码位置。

```ts
import { isMakooError } from '@makoojs/core';

try {
  core.injection('panel').start();
} catch (error) {
  if (isMakooError(error) && error.code === 'MAKOO_INJECTION_REMOVED') {
    console.warn('panel 已被移除；启动前需要重新 apply');
  }
}
```

## `isMakooError()` {#ismakooerror}

```ts
function isMakooError(value: unknown): value is MakooError;
```

返回一个值是否带有 Makoo 错误标记。这是有意为之的鸭子类型检查，而不是严格的实例验证。在 userscript 中优先用它而不是 `instanceof MakooError`：打包器可能把类复制到多个 chunk 或插件中，标记检查跨副本可靠，而 `instanceof` 不是。

## 聚合错误

没有单独的聚合错误类。下表中标注为聚合的错误码把子错误放在 `errors` 字段里，`message` 每个直接子错误追加一行。

- `MAKOO_INJECTION_CLEANUP_FAILED` 中，如果这次收尾由执行失败引起，该执行错误排在 `errors` 最前，之后按 Core 收集的顺序是各清理步骤的错误；附属监听的清理错误，以及被组自身拆除所结束的子注入的清理错误，也合并在这里。独立失败的子注入不合并进来——错误留在它自己身上，并继续留在 `children` 里直到其元素断开或组停止。
- `MAKOO_INSTANCE_CLEANUP_FAILED` 的 `errors` 汇总本次销毁拆除期间各注入产生的失败（通常为 `MAKOO_INJECTION_CLEANUP_FAILED`；若 `dispose()` 期间在途的挂载 reject 且无清理错误，则为 `MAKOO_MOUNT_FAILED`），最多两层。`dispose()` 调用前就已落定的失败会被移除消费掉，不再聚合进来。

## 错误分类

`ErrorCategory` 按错误到达你的方式分类：

| 分类 | 到达方式 |
| --- | --- |
| `configuration` | 输入或调用上下文非法，在任何工作开始前发现；同步抛出。对 `apply()` 而言，批内任何声明都不启动 |
| `control` | 同步抛出；当前状态不允许这次调用 |
| `execution` | 结束一轮；写入 `lastError`，状态变为 `failed` |
| `cleanup` | 清理步骤失败；聚合进 `lastError` 或 `instance-disposed` 通知，受影响的元素获得残留锁 |
| `callback` | 只报告到控制台和 `diagnostic` 通知；不改变状态和 `lastError` |

## Core 错误码

所有 Core 错误码都是 `MAKOO_` 前缀的字符串。与字符串字面量比较，例如 `error.code === 'MAKOO_TARGET_WAIT_TIMEOUT'`。需要时可以用类型化形状（`CoreError`、`VueError`、`ReactError`、`PreactError`、`SvelteError`）按错误码窄化 `details`。

### 配置错误

由 `inject()`、`injectEach()` 或 `apply()` 同步抛出；对 `apply()` 而言，同批声明都不启动。

| 错误码 | `details` | 含义 |
| --- | --- | --- |
| `MAKOO_ADAPTER_UNRESOLVED` | `{ name, status: 'untagged' }` \| `{ name, status: 'ambiguous', frameworks, file }` \| `{ name, status: 'not-installed', framework, package, file }` | `inject()` 或 `injectEach()` 省略了 `adapter`，且 `makoo()` 未能为该组件解析出适配器 |
| `MAKOO_DECLARATION_INVALID` | `{ reason }` | `apply()` 收到空数组、条目 `kind` 未知、选择器非法，或附属监听设置了 `reinject` |
| `MAKOO_INJECTION_NAME_CONFLICT` | `{ name, at? }` | 注入重名，或同一组件内附属监听重名（`at` 指出条目位置） |

### 控制错误

当前状态或上下文不允许这次调用；同步抛出。

| 错误码 | `details` | 含义 |
| --- | --- | --- |
| `MAKOO_ATTACHED_LISTENER_NOT_FOUND` | `{ name, listener }` | `useAttachedListener()` 找不到该名字的附属监听，或在 Each 子注入内调用 |
| `MAKOO_CALL_INSIDE_SCOPE_CALLBACK` | `{ call }` | 在挂载、卸载或清理期间同步调用了 `apply()`、`start()`、`stop()`、`remove()` 或 `dispose()` |
| `MAKOO_INJECTION_NOT_FOUND` | `{ name }` | 名字不存在，或属于另一种注入：`injection()` 找到了独立监听，或 `listener()` 找到了组件或 Each 注入 |
| `MAKOO_INJECTION_REMOVED` | `{ name }` | 注入已被移除，不能再启动 |
| `MAKOO_INSTANCE_DISPOSED` | 无 | Core 实例已销毁 |

### 执行失败

结束一轮，写入 `lastError`，状态变为 `failed`。顶层注入之后可以再次 `start()`；失败的子注入将错误留在自己身上，继续留在 `children` 中，直到其元素断开或组停止。

| 错误码 | `details` | 含义 |
| --- | --- | --- |
| `MAKOO_TARGET_WAIT_TIMEOUT` | `{ name, selector, timeout, lockedSkipped? }` | 在 `timeout` 内没找到挂载目标或监听目标；`lockedSkipped` 统计因残留锁被跳过的匹配元素数 |
| `MAKOO_TARGET_DETACHED` | `{ name, selector }` | 挂载目标、组件容器或监听目标失效，且未启用 `reinject` |
| `MAKOO_MOUNT_FAILED` | `{ name }` | 适配器挂载时 reject 或抛错；原始错误在 `cause` 中 |
| `MAKOO_LISTENER_BIND_FAILED` | `{ name }` | 绑定事件时抛错 |
| `MAKOO_ATTACHED_LISTENER_FAILED` | `{ name, listener }` | 附属监听失败结束了所属组件；子错误在 `cause` 中 |

前两个错误码只存在于 `inject()` 和 `listen()`：Each 注入没有等待超时，元素离开页面会让其子注入正常退休，而不是以 `MAKOO_TARGET_DETACHED` 失败。

### 清理失败

Core 无法确认所有资源已释放。受影响的元素获得残留锁：之后仍允许 `start()`，但会跳过这些元素。锁存在于 Core 实例上，按注入名索引（附属监听的锁索引在其所属组件下）：`remove()` 后仍然保留，之后同名应用的注入会继承它们。新建 Core 实例或刷新页面可清除锁。

| 错误码 | `details` | 含义 |
| --- | --- | --- |
| `MAKOO_UNMOUNT_FAILED` | `{ name }` | 适配器卸载时 reject 或抛错 |
| `MAKOO_CONTAINER_REMOVE_FAILED` | `{ name }` | 移除组件容器失败 |
| `MAKOO_LISTENER_UNBIND_FAILED` | `{ name }` | 解绑事件失败 |
| `MAKOO_MOUNT_CLEANUP_FAILED` | `{ name }`，聚合 | 面向适配器契约：挂载失败后适配器释放资源也失败时抛出。Core 把它的 `errors` 合并进这次收尾；`errors` 非空时，`lastError` 中看到的是 `MAKOO_INJECTION_CLEANUP_FAILED`——空的 `errors` 意味着没有未确认的残留，这一轮就以普通的 `MAKOO_MOUNT_FAILED` 结束，不产生残留锁。见[适配器契约](./adapters.md#挂载失败) |
| `MAKOO_INJECTION_CLEANUP_FAILED` | `{ name }`，聚合 | 一个注入一次收尾的汇总 |
| `MAKOO_INSTANCE_CLEANUP_FAILED` | 无，聚合 | `dispose()` 的汇总；通过 `instance-disposed` 通知的 `error` 和控制台报告 |

### 回调错误

Makoo 调用的用户代码抛错；只报告到控制台和 `diagnostic` 通知，不改变状态和 `lastError`。

| 错误码 | `details` | 含义 |
| --- | --- | --- |
| `MAKOO_LISTENER_CALLBACK_FAILED` | `{ name }` | 事件处理函数抛错或返回 rejected Promise |
| `MAKOO_STATE_SUBSCRIBER_FAILED` | `{ owner }` | 状态订阅者抛错 |
| `MAKOO_INSTANCE_OBSERVER_FAILED` | 无 | `observe()` 回调抛错；在处理 `diagnostic` 通知时抛错的回调只打印，避免递归 |

## 框架适配器错误码

框架适配器用同样的机制定义自己的错误码。抛出位置见 [Vue API](./vue.md)、[React API](./react.md)、[Preact API](./preact.md) 和 [Svelte API](./svelte.md)。

| 错误码 | 包 | 含义 |
| --- | --- | --- |
| `MAKOO_VUE_HOOK_OUTSIDE_COMPONENT` | `@makoojs/vue` | 组合式函数无法访问适配器的注入上下文，例如在不是 Makoo 挂载的 Vue 应用中调用 |
| `MAKOO_VUE_HOOK_OUTSIDE_SCOPE` | `@makoojs/vue` | 注入上下文可用但没有活动的 effect 作用域 |
| `MAKOO_VUE_PARTIAL_MOUNT_UNCONFIRMED` | `@makoojs/vue` | `app.mount()` 抛错，Vue 无法卸载构建到一半的组件树；元素因此获得残留锁 |
| `MAKOO_REACT_HOOK_OUTSIDE_COMPONENT` | `@makoojs/react` | 在 Makoo 挂载的 React 树之外的组件中调用 Makoo hooks |
| `MAKOO_PREACT_HOOK_OUTSIDE_COMPONENT` | `@makoojs/preact` | 在 Makoo 挂载的 Preact 树之外的组件中调用 Makoo hooks |
| `MAKOO_SVELTE_HOOK_OUTSIDE_COMPONENT` | `@makoojs/svelte` | 在 Makoo 挂载的 Svelte 树之外的组件中调用 Makoo hooks |

`MAKOO_VUE_PARTIAL_MOUNT_UNCONFIRMED` 是 `cleanup` 错误，其余是 `configuration` 错误，都没有 `details`。

## CLI 错误码

`makooDev()` 在调用时校验选项并同步抛出这些 `configuration` 错误。CLI 的错误表是内部实现，不导出；错误码记录在此供参考。

| 错误码 | `details` | 含义 |
| --- | --- | --- |
| `MAKOO_DEV_PORT_INVALID` | `{ port }` | `port` 不是 1 到 65535 的整数 |
| `MAKOO_DEV_HOST_INVALID` | `{ host }` | `host` 既不是 `'localhost'` 也不是 IPv4/IPv6 字面量 |

## 错误表与类型化错误

每个包用错误表把错误码只定义一次，导出为 `coreErrors`、`vueErrors`、`reactErrors`、`preactErrors` 和 `svelteErrors`。配套的泛型类型按错误码窄化 `MakooError`，包括 `details` 的形状：

```ts
import type { CoreError } from '@makoojs/core';

function describe(error: CoreError<'MAKOO_TARGET_WAIT_TIMEOUT'>) {
  return error.details.selector; // 类型为 string
}
```

- `CoreErrorCode`、`VueErrorCode`、`ReactErrorCode`、`PreactErrorCode`、`SvelteErrorCode`：各包错误码的联合类型。
- `CoreError<C>`、`VueError<C>`、`ReactError<C>`、`PreactError<C>`、`SvelteError<C>`：窄化到错误码 `C` 的 `MakooError`，带精确的 `details`；不传类型参数时是该包所有错误码的联合。
- `defineMakooErrors()`、`MakooErrorTable`、`MakooErrorsFor`：这些表背后的工厂与配套类型，为想定义自己类型化错误表的适配器作者导出；见[适配器契约](./adapters.md)。
