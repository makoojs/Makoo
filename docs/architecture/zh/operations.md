# 操作、flush 与实例关闭

## 三阶段 flush

所有状态变动入口都包裹在操作中。嵌套操作只增加深度计数，不提前分发通知；只有最外层操作结束时，才进入 flush 循环，按固定三个阶段处理就绪任务，直到不再有就绪任务：

```mermaid
sequenceDiagram
    participant Op as 最外层操作
    participant F as flush
    participant Sub as 状态订阅者
    participant Obs as 实例观察者
    Op->>F: 最外层操作退出
    loop 直到三类就绪任务全部处理完毕
        F->>F: ① 依次在独立操作中执行就绪的推迟 start
        F->>Obs: ② 为已结算的移除发送 injection-removed
        F->>Sub: ③ 按注册顺序通知有变化的注入
        Sub-->>F: 订阅者中的命令产生新任务
    end
    F->>Obs: 若本次为 dispose 且所有移除均已结算，发送 instance-disposed
```

- **阶段 ① 推迟的 start**：因自身根 Scope 处于 `stopping` 或同名已移除注入仍在拆除而被延后的 `start()`，各自在独立操作中尝试执行。前置拆除尚未结束的任务会按原顺序留在队列中等待后续 flush（不会导致当前循环空转）。解除阻塞后，若注入已被 `stop()`、已移除或已经运行，则放弃推迟启动。
- **阶段 ② 已结算的移除通知**：为拆除完成的已移除注入发出 `injection-removed`（同时携带 `name` 与被移除的 `injection` 对象，便于观察者区分正在结算的旧注册与同名新注册；其名称在 `remove()` 时已同步从注册表释放）。已发出移除通知的注入在阶段 ③ 仍会经过最后一次投递检查（快照变化时通知订阅者），之后才从通知表移除。
- **阶段 ③ 状态通知**：按注入注册顺序遍历被标脏的注入。每个注入先通知根状态单元，再按创建顺序通知其附属监听或 Child 的状态单元。每个状态单元仅在快照与上次投递不同时才调用订阅者：嵌套单元比较 `(status, lastError)`，根单元比较 `(status, lastError, Object.values(expose))`（其中数组字段如 Each 的 `children` 按长度与成员引用逐项比较）。已退役的 Child 完成最后一次投递检查后被丢弃。

## 合并与重入

同一操作内的多次中间切换会在 flush 前合并。订阅者在 flush 期间同步执行，通过 getter 读取的是实时值而非全局冻结视图；快照按状态单元生成，仅用于变更去重。订阅者内部调用命令会开启新的操作而不触发嵌套 flush：若目标注入在阶段 ③ 尚未遍历到，其变化可能在本轮遍历中投递；已遍历注入或更早阶段产生的新任务则在同一次 flush 的下一轮循环中处理。

## 批量 apply 与 dispose

- **`apply(declarations)`**：在单个操作内执行，先对整批声明做全量校验（非空、已知 `kind`、合法选择器、无重名、附属监听无重名且未设 `reinject`）。任一条不通过则整批拒绝，不做任何注册；校验通过后先整批注册，再逐个调用 `start()`（注册后的启动错误，如在 Scope 回调内调用 `apply()`，不会回滚注册）。已 `remove()` 的注入名称立即可被复用；若旧的同名注入仍在拆除，新注入会立即注册并保持 `idle`，把启动推迟到旧注入结算之后。
- **`dispose()`**：幂等，处于 Scope 回调内抛 `MAKOO_CALL_INSIDE_SCOPE_CALLBACK`。先将实例标记为已关闭（此后 `apply`、`injection`、`listener`、`observe` 与 `start` 均抛 `MAKOO_INSTANCE_DISPOSED`），再在一个最外层操作中按注册顺序对全部已注册注入调用 `remove()`。关闭过程会一并等待此前已移除但尚未拆除完毕的注入；移除通知按各注入的结算顺序发出，而非固定按注册顺序。阶段 ② 会收集本次关闭期间结算为 `failed` 的注入错误（已结算的旧失败在 `remove()` 时会被消费为 `idle`，因此不会被混入本次关闭错误）。待所有进行中的移除都结算完毕，flush 结束时若有收集到的失败则汇总为 `MAKOO_INSTANCE_CLEANUP_FAILED` 打印到控制台并随 `instance-disposed` 的可选 `error` 字段发出，最后清空全部实例观察者。
