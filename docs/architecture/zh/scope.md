# Scope 树：归属、清理与监督

Scope 是整个框架的生命周期骨架，独立于 DOM 与状态存在。

## 基本规则

- **派生（spawn）与启动步骤**：在父 Scope 下创建子 Scope 并按登记顺序执行启动步骤——同步的 `setup` 回调作为第一步，后续可通过 `onStart` 追加同步或异步步骤。每个步骤都在拥有者的操作内运行：首个 Promise 之前的同步步骤会在创建返回前完成，返回 Promise 的步骤会等待其落定后再执行下一步。所有启动步骤顺利完成且 Scope 仍存活时，Scope 进入已启动态（`isStarted`）并调用 `changed`（此后通过 `onStart` 追加的步骤不会运行）；若 Scope 在启动中途结束，剩余启动步骤将被跳过。若父 Scope 已经结束，子 Scope 出生即处于结束态（原因 `stopped`），`setup` 不会执行。
- **拥有者**：每棵 Scope 树有唯一的拥有者，即状态树。创建根 Scope 时传入三项整棵树共享的服务：实例级的 Scope 回调嵌套深度计数与操作（供每个启动步骤与异步拆除步骤运行），以及单注入级的 `changed` 回调。树内任意 Scope 完成启动、开始结束或封口时都会调用 `changed`。
- **清理登记**：清理函数可以返回 Promise。Scope 封口之前，清理函数都压入栈，所以结束过程中登记的清理函数也会在封口前执行；在已封口的 Scope 上登记清理函数会立即同步调用，不等待其 Promise、不收集错误，也不计入回调深度。
- **拆除顺序**：Scope 结束一律是异步的，严格按以下顺序推进：
  1. 标记为已结束（防止重入），并调用 `changed`；
  2. 以 `stopped` 并行结束全部子 Scope，并等待它们全部封口；
  3. 若本 Scope 尚未完成启动，等待在途的启动步骤落定（确保在途挂载先完成并来得及登记卸载，再进入清理）；
  4. 按**登记逆序**逐个执行自身清理函数，每个都在拥有者的操作里执行，无超时等待它结束后再执行下一个；抛错或 reject 会被收集，不中断后续清理。
- **封口（seal）**：拆除结束后，Scope 在拥有者的操作里封口，最早也在下一个微任务，所以封口时 `setup` 帧一定已经退出。封口时按以下顺序推进：
  1. 结局（`reason`、`error`、`cleanupErrors`）固定为封口快照（不再追加），`ended` 回调触发，然后调用 `changed`；
  2. Scope 从父级名下摘除，清理错误按监督规则汇入父级结局。等待子 Scope 的父级随后继续自身的拆除流程。
- **启动步骤抛错**：`setup` 或任意启动步骤抛错或 reject 都会使当前 Scope 以 `failed` 结束并带上该错误。如果该步骤先主动结束了自身 Scope 再失败，结局仍会以该错误转为 `failed`，除非结局已经带有错误。
- **监督策略**（在 spawn 时指定）：
  - `escalate`：子 Scope 带有执行错误或清理错误封口时，若父 Scope 存活则使其以 `failed` 结束；若父 Scope 已处于 `ending` 且尚无执行错误，带执行错误封口的子 Scope 同样会将其待定结局升级为 `failed`。执行错误可在上报时映射为上层错误（例如附属监听失败映射为 `MAKOO_ATTACHED_LISTENER_FAILED`），子 Scope 自身结局仍保留原始错误；纯清理错误上报时不经过映射。
  - `isolate`：子 Scope 独自结束，不影响存活的父 Scope。
  - 两种策略有一个共同不变量：**只要子 Scope 在父 Scope 处于结束过程中封口，其清理错误都会汇入父 Scope 的结局**。
- **Scope 回调内禁止调用控制方法**：当该 Core 实例的任意 Scope 回调位于调用栈上时（`setup`、各启动步骤的同步阶段含 `adapter.mount` 首个 `await` 之前、各清理函数的同步阶段含 `adapter.unmount` 首个 `await` 之前，以及封口上报阶段），调用任何注入的 `start()`、`stop()`、`remove()`（含 Child 的 `stop()`）或 `dispose()`，都会抛出 `MAKOO_CALL_INSIDE_SCOPE_CALLBACK`。异步启动步骤或清理函数中 `await` 之后的代码已不在该调用栈上，不受限制。

## 三种注入的 Scope 层级

**组件**

```mermaid
flowchart TD
    CR["根 Scope：一轮运行"] -->|"match first · escalate"| CA["Appearance Scope：挂载目标<br/>组件容器 · 框架挂载"]
    CA -->|"附属监听一轮 · escalate<br/>失败映射为 ATTACHED_LISTENER_FAILED"| LR["附属监听 Scope：一轮运行"]
    LR -->|"match first · escalate"| LA["Appearance Scope：监听目标<br/>事件绑定"]
```

**Each 注入**

```mermaid
flowchart TD
    ER["根 Scope：一轮运行"] -->|"match all · isolate"| EA1["Appearance Scope：Child 1"]
    ER -->|"match all · isolate"| EA2["Appearance Scope：Child 2"]
```

**独立监听**

```mermaid
flowchart TD
    SR["根 Scope：一轮运行"] -->|"match first · escalate"| SA["Appearance Scope：监听目标<br/>事件绑定"]
```

由于遵循「先结束子 Scope，再逆序执行自身清理」的规则，一次组件挂载在 Appearance 结束时的拆除顺序是确定的：

1. 所有附属监听的 Scope 结束（解绑宿主事件、取消监听观察）；
2. 调用 `adapter.unmount` 卸载框架组件；
3. 从 DOM 移除组件容器；
4. 停止对组件容器的脱离监视；
5. 取消对该容器的匹配排除。
