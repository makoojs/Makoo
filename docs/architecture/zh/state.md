# 状态模型与流转

## 推导规则与错误语义

注入与 Child 的状态不单独存储，每次读取都按同一规则从 Scope 推导：

1. **Scope 存活**（`!isEnded`）：存在至少一个已启动的 Appearance（或对已绑定的 Child 而言，其自身 Appearance Scope 的 `isStarted` 为真）时为活跃态（`mounted` / `bound` / `collecting`），否则为等待态（组件与监听为 `waiting`，Each 注入为 `collecting`，Child 在挂载进行中为 `idle`）。
2. **Scope 正在结束**（`isEnded && !outcome`）：拆除尚未完成时为 `stopping`。
3. **Scope 已封口或未启动**：结局包含执行错误或清理错误时为 `failed`，否则为 `idle`。

命令与 `lastError`、异步拆除的交互规则：

- **`start()`**：实例已关闭时抛 `MAKOO_INSTANCE_DISPOSED`（包括关闭时刚被移除的注入）；处于 Scope 回调内抛 `MAKOO_CALL_INSIDE_SCOPE_CALLBACK`；注入已移除时抛 `MAKOO_INJECTION_REMOVED`。注入正在运行则无操作。若自身根 Scope 正在 `stopping`，或同名的已移除注入仍在拆除，则推迟到拆除结算后再启动（新 `apply` 的同名注入在此期间保持 `idle`），即使上一轮失败也会启动；若注入随后被 `stop()`、被移除或已经运行，则放弃推迟启动。新一轮启动时清空 `lastError`。
- **`stop()`**：处于 Scope 回调内抛 `MAKOO_CALL_INSIDE_SCOPE_CALLBACK`；注入已移除时无操作。会取消尚未执行的推迟启动。若当前轮正在运行则停止根 Scope（进入 `stopping`）；若根 Scope 已处于 `stopping`，则等待当前拆除完成；若根 Scope 已结算为 `failed`，则消费该结局使状态回到 `idle`，同时**保留 `lastError`**。
- **`remove()`**：幂等，处于 Scope 回调内抛 `MAKOO_CALL_INSIDE_SCOPE_CALLBACK`。标记注入已移除、取消推迟启动，并**立即从实例注册表释放名称**，因此可立即以同名重新 `apply()`。若当前轮存活则停止根 Scope（进入 `stopping`），若已在拆除则等待其完成；既未运行也未在拆除时，消费已结算的结局（`failed` 回到 `idle`）并立即完成移除。`injection-removed` 只在拆除全部结算后才排入 flush。

## 组件

```mermaid
stateDiagram-v2
    [*] --> idle
    idle --> waiting: start()
    waiting --> mounted: 目标出现，挂载完成且附属监听已启动
    mounted --> waiting: 目标离开 / 附属监听失败（Appearance 开始卸载）
    waiting --> stopping: stop() / remove() / 等待超时 / 挂载失败 / Appearance 失败或无 reinject 离开后封口
    mounted --> stopping: stop() / remove()
    stopping --> idle: 清理成功并封口
    stopping --> failed: 封口时带执行错误或清理错误
    failed --> idle: stop() / remove()，保留 lastError
    failed --> waiting: start()，清空 lastError
```

组件进入 `mounted` 表示自身挂载完成且附属监听均已启动，但附属监听此时可能仍在等待各自的目标。由于附属监听挂在 Appearance Scope 下，附属监听失败（或挂载目标、容器离开）时，先结束的是 Appearance Scope 而根 Scope 仍存活，因此卸载期间状态先变为 `waiting`。离开的专属处理在 Appearance 封口后执行：干净离开且开启 `reinject` 时重新扫描，否则根 Scope 进入 `stopping` 并封口为 `failed`（携带 `MAKOO_ATTACHED_LISTENER_FAILED`、`MAKOO_TARGET_DETACHED` 或清理错误）。由于旧 Appearance 拆除期间等待计时器会运行，等待超时（`MAKOO_TARGET_WAIT_TIMEOUT`）也可能在旧 Appearance 封口前就令根 Scope 进入 `stopping`。清理失败后允许再次 `start()`，新一轮会自动跳过被残留锁锁住的元素。本文的状态图描述推导状态路径，同一次操作内的中间状态会在通知订阅者前合并。

## 独立监听与附属监听

```mermaid
stateDiagram-v2
    [*] --> idle
    idle --> waiting: 开始一轮
    waiting --> bound: 目标出现且事件已绑定
    bound --> waiting: 目标离开（Appearance 开始解绑）
    waiting --> stopping: 停止 / 等待超时 / 绑定失败 / 无 reinject 离开或封口时解绑失败
    bound --> stopping: 停止
    stopping --> idle: 清理成功并封口
    stopping --> failed: 封口时带执行错误或清理错误
    failed --> idle: stop() / remove()（仅独立监听）
    failed --> waiting: 开始新一轮
```

独立监听由自身命令驱动，`reinject` 来自自身声明。附属监听没有命令，随组件的每次挂载启动和结束，`reinject` 继承自所属组件；附属监听在组件存活期间发生执行失败时，会将组件推入 `failed`（`MAKOO_ATTACHED_LISTENER_FAILED`），若解绑阶段出错（无论发生在组件拆除期间还是目标离开时），错误均汇入组件的清理错误。事件回调抛错不影响监听状态。

## Each 注入

```mermaid
stateDiagram-v2
    [*] --> idle
    idle --> collecting: start()
    collecting --> stopping: stop() / remove() / 组级 setup 失败
    stopping --> idle: 清理成功并封口
    stopping --> failed: 封口时有 Child 清理失败 / 组级 setup 失败
    failed --> idle: stop() / remove()，保留 lastError
    failed --> collecting: start()，清空 lastError
```

单个 Child 在组存活期间自行失败不会改变组的 `collecting` 状态。只要 Child 在组的根 Scope 已进入结束过程后封口，其清理错误都会汇总为 `MAKOO_INJECTION_CLEANUP_FAILED` 写入组的 `lastError`，令组在封口时进入 `failed`。

## Child 注入

```mermaid
stateDiagram-v2
    [*] --> idle: 元素被接受，开始挂载
    idle --> mounted: 挂载完成
    idle --> stopping: 挂载失败 / 自身 stop() / 元素或容器离开 / 组停止
    mounted --> stopping: 自身 stop() / 元素或容器离开 / 组停止
    stopping --> idle: 清理成功并封口
    stopping --> failed: 封口时带挂载或清理错误
    idle --> [*]
    failed --> [*]
```

Child 的名称为 `组名#序号`（组内单调递增，不复用；图中 `[*]` 表示退出追踪而非一种状态）。因为 `children` 直接由 `appearances()`（仅含已启动的 Appearance）推导，Child 在挂载进行中尚不在 `children` 里，且在 Appearance Scope 进入 `ending` 的瞬间就会立刻从 `children` 移出（早于任何清理函数与 `adapter.unmount` 执行），而 Child 自身进入 `stopping` 并继续向订阅者推送状态变化；直到 Appearance Scope 封口并在 flush 中完成最后一次通知，Child 才彻底退役。因此 Child 进入 `failed` 时已不在 `children` 中：若此时组仍存活，Core 会将该失败打印到控制台并发出携带 `name` 与 `child` 的 `diagnostic`；一旦组已开始拆除，Child 失败均不再单独发 `diagnostic`，其中清理失败会归并进组的 `lastError`（仅执行失败则按 `isolate` 保持隔离）。
