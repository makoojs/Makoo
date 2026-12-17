# 错误体系

Makoo 构造的错误均为 `MakooError`，携带 `code`、`category` 和按错误码可选的 `details`；用户代码或适配器抛出的未捕获外部异常仍可能原样出现在 `lastError` 或 `cause` 中。错误按「在哪一层浮现、由谁处理」而非故障原因划分为五类。各包通过统一的错误表机制声明错误码，其 `createThrowable` 与 `createRecorded` 工厂在类型层分别约束可用错误码为 `configuration` / `control` 与 `execution` / `cleanup`。

| 分类 | 触发场景 | 去向 | Core 错误码 |
|---|---|---|---|
| `configuration` | `inject()`/`injectEach()` 解析适配器失败、声明批量校验失败，或注入种类误用内部 setup 原语 | 在 `setup` 外同步抛给调用方；若在 Scope 的 `setup` 或启动步骤内未捕获，则由该 Scope 捕获并使其失败（不向外抛出） | `MAKOO_ADAPTER_UNRESOLVED`、`MAKOO_DECLARATION_INVALID`、`MAKOO_INJECTION_NAME_CONFLICT`、`MAKOO_CALL_OUTSIDE_SETUP`、`MAKOO_CALL_OUTSIDE_MATCH`、`MAKOO_STATE_NODE_ALREADY_BOUND` |
| `control` | 外部查询或控制调用的名称或状态无效，或在 Scope 回调内调用控制方法 | 同步抛给调用方 | `MAKOO_ATTACHED_LISTENER_NOT_FOUND`、`MAKOO_CALL_INSIDE_SCOPE_CALLBACK`、`MAKOO_INJECTION_NOT_FOUND`、`MAKOO_INJECTION_REMOVED`、`MAKOO_INSTANCE_DISPOSED` |
| `execution` | 导致一轮运行或一次 Child 挂载失败 | 写入 `lastError`，状态转为 `failed`，打印到控制台（附属监听及组拆除期间封口的 Child 不单独打印）；组存活期间封口的 Child 失败额外发 `diagnostic`，不影响组 | `MAKOO_TARGET_WAIT_TIMEOUT`、`MAKOO_TARGET_DETACHED`、`MAKOO_MOUNT_FAILED`、`MAKOO_LISTENER_BIND_FAILED`、`MAKOO_ATTACHED_LISTENER_FAILED` |
| `cleanup` | 拆除步骤抛错，无法确认页面无残留 | 对元素加残留锁；连同执行错误汇总为 `MAKOO_INJECTION_CLEANUP_FAILED` 写入 `lastError`；`dispose` 期间结算的失败进一步汇总为 `MAKOO_INSTANCE_CLEANUP_FAILED` | `MAKOO_UNMOUNT_FAILED`、`MAKOO_CONTAINER_REMOVE_FAILED`、`MAKOO_LISTENER_UNBIND_FAILED`、`MAKOO_MOUNT_CLEANUP_FAILED` 及两个汇总码 |
| `callback` | 外部回调抛错：事件处理函数（含返回的 Promise 被拒绝）、状态订阅者、实例观察者 | 打印到控制台并发 `diagnostic`（处理 `diagnostic` 时观察者抛错不再二次发出）；不改变状态，不中断后续订阅者 | `MAKOO_LISTENER_CALLBACK_FAILED`、`MAKOO_STATE_SUBSCRIBER_FAILED`、`MAKOO_INSTANCE_OBSERVER_FAILED` |

三处细节：

- `MAKOO_INJECTION_CLEANUP_FAILED` 的子错误列表中，导致结束的原始执行失败（若有）排在首位，其余清理错误依次排在后面。
- 当 adapter 挂载中途失败且自身清理也失败（或无法确认清理结果）时，可抛出或 reject 为携带非空 `errors` 列表的 `MAKOO_MOUNT_CLEANUP_FAILED`；Core 会提取其中的清理错误并入当前 Scope 的清理错误列表，再以原始 `cause` 抛出 `MAKOO_MOUNT_FAILED`。由于清理错误非空，该元素会被加残留锁，最终写入 `lastError` 的是 `MAKOO_INJECTION_CLEANUP_FAILED`（其 `errors[0]` 为 `MAKOO_MOUNT_FAILED`）。
- 实例观察者在处理 `diagnostic` 通知时抛错，只打印到控制台，不再二次发出 `diagnostic`，避免递归。
