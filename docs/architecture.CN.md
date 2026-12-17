# Makoo 架构

Makoo 是一个面向用户脚本的运行时框架，负责将前端组件与宿主事件接入外部页面，并在页面 DOM 持续变化的过程中维持它们的生命周期。

本文记录 Makoo 当前的运行时架构：分层边界、核心概念、生命周期与状态流转、操作与通知顺序，以及错误体系。所有内容以当前代码为准，只描述稳定的结构与不变量，不耦合具体文件路径或内部函数名。对外 API 用法见文档站。

整个运行时围绕三条主线展开：

1. **Scope 树管理归属与清理**：一切资源都挂在 Scope 上，父级结束必先回收子级，清理错误沿树聚合。
2. **match / Appearance 是唯一的 DOM 原语**：组件、Each 与监听共用同一套目标查找、离开检测、等待超时与残留锁机制。
3. **状态只推导、通知在操作边界合并**：对外不维护独立状态机，每次读取都从 Scope 树实时推导，并在最外层操作结束时按固定阶段 flush。

---

## 1. 分层与依赖方向

```mermaid
flowchart TD
    User["用户代码<br/>listen / inject / injectEach 声明"]
    subgraph Core["@makoojs/core"]
        Instance["Core 实例<br/>注册表 · 操作与 flush · DOM 观察器 · 残留锁 · 实例观察"]
        Kinds["注入种类<br/>component · component-each · listener"]
        Injection["注入对象<br/>身份 · 状态 · start/stop/remove · subscribe · 种类字段"]
        StateTree["状态树<br/>根状态单元 + 嵌套状态单元"]
        Scope["Scope 树<br/>归属 · 清理 · 监督"]
        Match["match / Appearance<br/>唯一的 DOM 生命周期原语"]
        Mount["挂载层<br/>组件容器 · 容器监视"]
    end
    Adapter["MountAdapter<br/>vueAdapter · reactAdapter · preactAdapter · svelteAdapter"]
    Hooks["框架 hooks<br/>useInjection · useAttachedListener · useListener"]
    CLI["CLI 开发桥<br/>包装 createMakoo，订阅注入对象"]
    DOM["宿主页面 DOM"]

    User -->|apply| Instance
    Instance --> Kinds
    Kinds -->|expose + 每轮 setup| Injection
    Injection --> StateTree
    StateTree --> Scope
    StateTree --> Match
    Match --> Scope
    Match --> DOM
    Kinds -->|组件种类| Mount
    Mount --> Adapter
    Adapter --> Hooks
    Hooks -.订阅.-> Injection
    CLI -.订阅.-> Injection
```

| 层 | 职责 | 边界 |
|---|---|---|
| Core 实例 | 整批校验并注册声明；按名查找注入；在操作边界内协调状态变更与通知；托管共享 DOM 观察器与残留锁；分发实例观察通知；执行 dispose | 不关心任何具体注入种类的业务行为 |
| 注入种类 | 校验本类声明；提供对外扩展字段（`expose`）；编写每轮运行的 `setup`（目标匹配、挂载、事件绑定） | 不实现命令、状态推导、通知、锁或 Scope，这些由框架统一承载 |
| 注入对象 | 扁平化的公开对象：身份、实时状态、`lastError`、命令、`subscribe` 与种类字段 | 不单独存储状态；每次访问 `status` 都从状态树推导 |
| 状态树 | 每个顶层注入独占一棵：根状态单元对应注入自身，嵌套状态单元对应附属监听或 Child；负责状态推导、快照去重通知与 setup 上下文归属 | 不直接接触 DOM |
| Scope 树 | 生命周期归属、有序异步启动步骤、清理登记、异步拆除顺序、监督策略、清理错误聚合，以及向拥有者报告阶段变化 | 与 DOM、业务状态解耦 |
| match / Appearance | 监视 DOM，为每个被接受的元素创建 Appearance 与子 Scope；处理等待超时、离开检测、reinject 与残留锁 | 不负责挂载，也不执行状态推导 |
| 挂载层 | 在挂载目标内创建独立容器，排除容器防自匹配，监视容器被宿主移除，等待 adapter 完成挂载并登记卸载与移除容器 | 不含任何前端框架细节 |
| MountAdapter | 用具体前端框架异步完成挂载（`mount` 返回句柄 Promise）与卸载（`unmount` 返回 Promise） | 不做生命周期决策 |

**依赖只能单向向下**：Scope 不知道 DOM 的存在；match 只依赖 DOM 与 Scope；注入种类只能通过 setup 上下文调用 match、挂载与清理登记，不能直接操纵 Scope；MountAdapter 只接触挂载参数（`component`、`props`、`container`、公开的注入对象与独立监听查询函数），不接触任何 Core 内部对象。

---

## 2. 核心术语

### 声明与注入

- **Core 实例**：一组注入及其共享基础设施（DOM 观察器、残留锁、实例观察者）的拥有者。不同实例中的同名注入完全隔离。
- **声明**：由 `listen()`、`inject()`、`injectEach()` 构造的配置对象。声明是静态描述，本身不启动运行。
- **注入**：注册在 Core 实例下的顶层运行单位，拥有唯一名称与完整命令（`start`、`stop`、`remove`），分为组件、Each 注入、独立监听三种。
- **注入种类**：一种注入的实现单元，只需提供声明校验、对外字段和每轮 `setup`；命令、状态、通知、锁与 Scope 由运行时统一装配。
- **组件**：面向第一个匹配 `injectAt` 元素的框架组件，连同它的附属监听构成一个顶层注入。
- **Each 注入**：面向所有匹配 `injectAt` 元素的集合型注入（含运行期间新出现的元素），对外只占一个名字、一套命令，通过 `children` 暴露当前已挂载的 Child 列表（按文档顺序）。
- **Child 注入**：Each 注入在单个元素上的一次挂载，对外提供 `status`、`lastError`、`stop` 和 `subscribe`，没有 `start` 和 `remove`，也不进入实例名称表。每个 Child 仅生效一次；同一元素再次被匹配时生成新的 Child。
- **独立监听**：直接注册在 Core 实例下的宿主事件监听，拥有独立的名称与命令。
- **附属监听**：归属于某个组件的宿主事件监听，随组件每次挂载启动和结束。它继承组件的 `reinject`，对外仅通过组件的 `attachedListeners` 只读可见；自身失败会上报给组件。

### 生命周期与 DOM

- **一轮运行**：一次 `start` 到该轮全部资源清理完毕的完整跨度，对应一个根 Scope。附属监听在组件的每次挂载内也各自运行一轮。
- **Scope**：生命周期归属树上的节点。所有资源登记在 Scope 上，随 Scope 结束而回收。
- **Appearance**：match 为单个被接受的宿主元素建立的匹配区间，持有该元素、对应的子 Scope，以及 `exclude`（排除容器）和 `leave`（标记离开）两个 DOM 级动作。
- **离开**：Appearance 对应的宿主元素断开 DOM，或组件容器被宿主移走、移出挂载目标。干净离开以原因 `left` 结束该 Appearance；若封口前在途启动步骤或上报的子 Scope 发生执行失败，结局转为 `failed`。
- **reinject**：`first` 模式下目标干净离开后不报错，而是立即重新扫描或继续等待目标。
- **挂载目标 / 组件容器**：挂载目标是宿主页面上被选中的元素；组件容器是 Core 在其内部新建的专用 `div`，框架组件只挂载在这个容器内。

### 运行时机制

- **残留锁**：清理失败时，受影响的宿主元素会被加锁，之后同一锁键下的匹配将跳过该元素。顶层注入的锁键是注入名，附属监听的锁键是「组件名 + 监听名」。残留锁挂在 Core 实例上，生命周期长于单次注入，移除后同名重新 `apply` 会继承既有锁。
- **操作**：Core 中会引发状态变更的入口（`apply`、生效的控制命令、DOM 变化回调、等待超时、`dispose`）均在操作边界内执行；只读查询、`observe` 与推迟 `start()` 的入队不进入操作。操作允许嵌套，仅在最外层操作退出时执行 flush。
- **实例观察 / diagnostic**：`observe` 提供只读的实例级订阅，只分发三种通知：`injection-removed`、`instance-disposed` 和 `diagnostic`。其中 `diagnostic` 专门承载不经过调用方控制流的失败报告，包括回调抛错与组存活期间封口的 Child 失败。

---

## 3. Scope 树：归属、清理与监督

Scope 是整个框架的生命周期骨架，独立于 DOM 与状态存在。

### 3.1 基本规则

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

### 3.2 三种注入的 Scope 层级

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

---

## 4. match 与 Appearance：唯一的 DOM 原语

组件、Each 与监听不各自实现独立的 DOM 追踪逻辑，全部委托给 `match`。它提供 `first` 和 `all` 两种模式：

| 维度 | `first` | `all` |
|---|---|---|
| 使用者 | 组件、独立监听、附属监听 | Each 注入 |
| 并发存活的 Appearance | 最多 1 个 | 每个被接受的元素各 1 个 |
| 监督策略 | `escalate`（单次 Appearance 失败或清理失败即令本轮失败） | `isolate`（单个 Child 失败不影响其他 Child 与组） |
| 等待超时 | 有，默认 15 秒，可用 `timeout` 覆盖 | 无，0 个匹配时持续收集 |
| 干净离开后 | Appearance 封口后，开启 `reinject` 时立即重新扫描，否则本轮以 `MAKOO_TARGET_DETACHED` 失败 | 该 Child 结束；元素后续重新接入 DOM 时可创建新 Child |
| Appearance 自身停止 | 只结束本次 Appearance，下次扫描仍可再次匹配该元素（公开 API 不会单独停止它） | 本轮内不再匹配该元素（即使离开后重返），直到组重新 `start` |
| Appearance 失败 | 令本轮失败 | 元素记为失败且不重试，直到该元素离开 DOM 后才解除记录 |

两种模式共享以下行为：

- **统一观察**：整个 Core 实例只创建一个 `MutationObserver`，监听 `childList` 与 `attributes`（忽略纯文本变化）。每批 DOM 变动都在同一个操作内分发给所有订阅中的 `match`；`match` 启动时会先同步扫描一次。
- **元素过滤**：扫描选取合格匹配，跳过已断开 DOM 的元素、已有记录（存活、正在结束或失败）的元素、本轮内被单独停止的元素（`all` 模式）、位于被排除容器内的元素（防止组件匹配到自身容器），以及被残留锁锁住的元素。失败记录与单轮停止记录仅属于本次 `match`（失败记录在观察到元素断开后解除），残留锁则属于 Core 实例并跨轮次及同名重新 `apply` 持续生效。`first` 模式下，正在结束的 Appearance 在封口前仍留在记录中，所以前一次卸载未完成时不会挂载新目标；干净离开后的 `reinject` 重扫或 `MAKOO_TARGET_DETACHED` 也在 Appearance 封口后才执行。若 `first` 模式等待超时且最近一次扫描有元素因锁被跳过，超时错误的 `details` 会附带该次扫描的 `lockedSkipped` 计数。
- **离开判定**：只检查元素是否仍连接在 DOM 中（`isConnected`），不重新校验选择器是否继续匹配。对于组件和 Child，挂载层额外监视组件容器被宿主移除或移出挂载目标（包括异步挂载进行期间被移走），并通过 `leave()` 将该信号汇入同一个 Appearance。
- **等待计时器**：Scope 存活且没有未结束的 Appearance 时启动（因此挂载进行中不会触发等待超时，而旧 Appearance 处于拆除中时计时器会运行），计时期间的 DOM 扫描不会重置计时。扫描发现存活的 Appearance 时或在 Scope 的清理阶段清除计时器；若计时器在 Scope 已开始结束时先触发，回调直接返回，不会令 Scope 再次失败。
- **清理失败与加锁**：任意 Appearance 结束时只要产生清理错误，该元素一律加入残留锁。`first` 模式下此时不会触发 `reinject`，而是直接上报使本轮失败。
- **已启动判定**：对外 `appearances()`（驱动活跃状态与 Each 的 `children`）只包含已启动的 Appearance（`scope.isStarted`，即含异步 `mount` 在内的全部启动步骤已完成且 Scope 仍存活）；挂载进行中该 Appearance 尚未进入 `appearances()`。

---

## 5. 状态模型与流转

### 5.1 推导规则与错误语义

注入与 Child 的状态不单独存储，每次读取都按同一规则从 Scope 推导：

1. **Scope 存活**（`!isEnded`）：存在至少一个已启动的 Appearance（或对已绑定的 Child 而言，其自身 Appearance Scope 的 `isStarted` 为真）时为活跃态（`mounted` / `bound` / `collecting`），否则为等待态（组件与监听为 `waiting`，Each 注入为 `collecting`，Child 在挂载进行中为 `idle`）。
2. **Scope 正在结束**（`isEnded && !outcome`）：拆除尚未完成时为 `stopping`。
3. **Scope 已封口或未启动**：结局包含执行错误或清理错误时为 `failed`，否则为 `idle`。

命令与 `lastError`、异步拆除的交互规则：

- **`start()`**：实例已关闭时抛 `MAKOO_INSTANCE_DISPOSED`（包括关闭时刚被移除的注入）；处于 Scope 回调内抛 `MAKOO_CALL_INSIDE_SCOPE_CALLBACK`；注入已移除时抛 `MAKOO_INJECTION_REMOVED`。注入正在运行则无操作。若自身根 Scope 正在 `stopping`，或同名的已移除注入仍在拆除，则推迟到拆除结算后再启动（新 `apply` 的同名注入在此期间保持 `idle`），即使上一轮失败也会启动；若注入随后被 `stop()`、被移除或已经运行，则放弃推迟启动。新一轮启动时清空 `lastError`。
- **`stop()`**：处于 Scope 回调内抛 `MAKOO_CALL_INSIDE_SCOPE_CALLBACK`；注入已移除时无操作。会取消尚未执行的推迟启动。若当前轮正在运行则停止根 Scope（进入 `stopping`）；若根 Scope 已处于 `stopping`，则等待当前拆除完成；若根 Scope 已结算为 `failed`，则消费该结局使状态回到 `idle`，同时**保留 `lastError`**。
- **`remove()`**：幂等，处于 Scope 回调内抛 `MAKOO_CALL_INSIDE_SCOPE_CALLBACK`。标记注入已移除、取消推迟启动，并**立即从实例注册表释放名称**，因此可立即以同名重新 `apply()`。若当前轮存活则停止根 Scope（进入 `stopping`），若已在拆除则等待其完成；既未运行也未在拆除时，消费已结算的结局（`failed` 回到 `idle`）并立即完成移除。`injection-removed` 只在拆除全部结算后才排入 flush。

### 5.2 组件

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

组件进入 `mounted` 表示自身挂载完成且附属监听均已启动，但附属监听此时可能仍在等待各自的目标。由于附属监听挂在 Appearance Scope 下，附属监听失败（或挂载目标、容器离开）时，先结束的是 Appearance Scope 而根 Scope 仍存活，因此卸载期间状态先变为 `waiting`。离开的专属处理在 Appearance 封口后执行：干净离开且开启 `reinject` 时重新扫描，否则根 Scope 进入 `stopping` 并封口为 `failed`（携带 `MAKOO_ATTACHED_LISTENER_FAILED`、`MAKOO_TARGET_DETACHED` 或清理错误）。由于旧 Appearance 拆除期间等待计时器会运行，等待超时（`MAKOO_TARGET_WAIT_TIMEOUT`）也可能在旧 Appearance 封口前就令根 Scope 进入 `stopping`。清理失败后允许再次 `start()`，新一轮会自动跳过被残留锁锁住的元素。5.2–5.5 节的状态图描述推导状态路径，同一次操作内的中间状态会在通知订阅者前合并。

### 5.3 独立监听与附属监听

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

### 5.4 Each 注入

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

### 5.5 Child 注入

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

---

## 6. 操作、flush 与实例关闭

### 6.1 三阶段 flush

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

### 6.2 合并与重入

同一操作内的多次中间切换会在 flush 前合并。订阅者在 flush 期间同步执行，通过 getter 读取的是实时值而非全局冻结视图；快照按状态单元生成，仅用于变更去重。订阅者内部调用命令会开启新的操作而不触发嵌套 flush：若目标注入在阶段 ③ 尚未遍历到，其变化可能在本轮遍历中投递；已遍历注入或更早阶段产生的新任务则在同一次 flush 的下一轮循环中处理。

### 6.3 批量 apply 与 dispose

- **`apply(declarations)`**：在单个操作内执行，先对整批声明做全量校验（非空、已知 `kind`、合法选择器、无重名、附属监听无重名且未设 `reinject`）。任一条不通过则整批拒绝，不做任何注册；校验通过后先整批注册，再逐个调用 `start()`（注册后的启动错误，如在 Scope 回调内调用 `apply()`，不会回滚注册）。已 `remove()` 的注入名称立即可被复用；若旧的同名注入仍在拆除，新注入会立即注册并保持 `idle`，把启动推迟到旧注入结算之后。
- **`dispose()`**：幂等，处于 Scope 回调内抛 `MAKOO_CALL_INSIDE_SCOPE_CALLBACK`。先将实例标记为已关闭（此后 `apply`、`injection`、`listener`、`observe` 与 `start` 均抛 `MAKOO_INSTANCE_DISPOSED`），再在一个最外层操作中按注册顺序对全部已注册注入调用 `remove()`。关闭过程会一并等待此前已移除但尚未拆除完毕的注入；移除通知按各注入的结算顺序发出，而非固定按注册顺序。阶段 ② 会收集本次关闭期间结算为 `failed` 的注入错误（已结算的旧失败在 `remove()` 时会被消费为 `idle`，因此不会被混入本次关闭错误）。待所有进行中的移除都结算完毕，flush 结束时若有收集到的失败则汇总为 `MAKOO_INSTANCE_CLEANUP_FAILED` 打印到控制台并随 `instance-disposed` 的可选 `error` 字段发出，最后清空全部实例观察者。

---

## 7. 错误体系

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

---

## 8. 适配器与上层集成

- **MountAdapter**：四个内置适配器（`vueAdapter`、`reactAdapter`、`preactAdapter`、`svelteAdapter`）以及自定义 `MountAdapter`。声明中可以显式传入 `adapter`（始终优先）；使用 `makoo()` 时也可省略，其 Vite `post` transform 会在开发与构建阶段按编译后模块导入的框架运行时为导出组件打标签（未导入已识别框架运行时的模块不打标签；识别为歧义、不支持或未安装框架时写入未解析标签，该标签会并入 `MAKOO_ADAPTER_UNRESOLVED` 的 `details`；可通过 `autoAdapter: false` 关闭）。`inject()` 和 `injectEach()` 会立即解析适配器，无法解析时同步抛出 `MAKOO_ADAPTER_UNRESOLVED`。`mount(params)` 返回 `Promise<THandle>`，由 Core 无超时等待（具体落定时机由各适配器定义；同步抛错与 reject 均作为 `MAKOO_MOUNT_FAILED` 上报）；`unmount(handle)` 返回 `Promise<void>`，由 Core 无超时等待（抛错与 reject 作为 `MAKOO_UNMOUNT_FAILED` 上报）。`params` 传入声明中的 `component`、`props`，以及 Core 创建的 `container`、所属公开注入对象（顶层组件或 Child）和按名查询独立监听的函数。
- **框架 hooks**：Vue、React、Preact、Svelte 四个适配器均提供相同的三个组件内入口，仅在被 Makoo 挂载的组件上下文中可用（在合法的框架组件上下文中但缺少 Makoo 上下文时抛各自适配器的 `MAKOO_<FRAMEWORK>_HOOK_OUTSIDE_COMPONENT`；Vue 的 `useAttachedListener` 与 `useListener` 还要求处于活跃的 effect scope 内，否则抛 `MAKOO_VUE_HOOK_OUTSIDE_SCOPE`；查询不存在的附属监听统一抛 Core 的 `MAKOO_ATTACHED_LISTENER_NOT_FOUND`）：
  - `useInjection()`：返回当前挂载所属注入的控制面（`kind`、`name`、`stop`，顶层组件额外包含 `remove`）。
  - `useAttachedListener(name)`：订阅并返回顶层组件某个附属监听的响应式视图 `{ name, status }`（不含 `lastError`，Child 中不可用；Svelte 中还支持传入 `() => string` getter，在读取属性时求值）。
  - `useListener(name)`：返回同一 Core 实例下某个独立监听的命令与响应式状态。Vue 在 `setup` 时查找一次，React / Preact 在传入名称变化时重新查找，Svelte 在传入的 getter 返回值变化时重新查找；该监听被移除后，视图仍保持指向原有注册，不会自动切换到同名新注册。
- **CLI 开发桥**：需通过 `makooDev()` 显式启用，仅在 Vite `serve` 阶段生效（middleware 模式或桥启动、客户端解析失败时退化为纯转发）。它包装用户代码中的 `createMakoo`，记录已 `apply` 的注入名称，订阅每个注入对象、其附属监听及当前在 `children` 中的 Child（Child 移出 `children` 后即取消订阅，因此 TUI 不展示 Child 终态 `stopping`/`failed`），将宿主页面中的状态快照推送给本地 CLI 终端界面（TUI）。Core 本身不暴露枚举注入的接口。

---

## 9. 核心设计取舍

- **状态派生而非状态机**：`status` 直接从 Scope 树的存活状态与结局推导，防止状态字段与真实资源脱节。
- **单一 DOM 原语与共享观察器**：DOM 匹配与宿主元素离开检测收敛在 `match` 一处（挂载层将容器脱离信号汇入同一个 Appearance），整个 Core 实例共用单个 `MutationObserver`。
- **清理失败以残留锁隔离，而非永久关闭注入**：清理失败后 Core 无法确认宿主元素上没有残留，因此锁住该元素避免二次污染；注入本身仍可再次 `start()`，新轮次会自动跳过被锁元素。
- **回调异常与运行状态解耦**：事件回调、状态订阅者与实例观察者不属于框架代码，它们的异常只通过控制台和 `diagnostic` 暴露（观察者处理 `diagnostic` 时抛错不再二次发出），不污染注入状态，也不中断运行。
- **控制台是唯一的错误日志出口**：Core 不内置日志库，也不提供 `onError` 回调。记录类错误直接通过 `console.error` 输出错误对象本身；程序化消费错误统一通过 `lastError` 与 `diagnostic`。
- **操作边界合并通知**：同一操作内的多次状态切换在 flush 前合并（包括异步拆除进行中的 `stopping`），订阅者不会在操作执行中途被调用，也不会触发嵌套 flush。
- **Each 下 Child 相互隔离**：单个元素的挂载或清理失败只影响对应 Child，不波及同组其他元素。
- **Adapter 解析**：声明可以显式设置 `adapter`；否则 `makoo()` 会在开发与构建阶段根据组件编译后模块导入的框架运行时为导出组件添加标签，Core 在 `inject()` / `injectEach()` 中解析该标签，无法解析时同步抛出 `MAKOO_ADAPTER_UNRESOLVED`。不存在全局注册表。
- **setup 上下文按状态树隔离**：setup 期间隐式追踪当前所在 Scope，但状态存放在每个注入各自的状态树闭包内而非模块全局变量中，跨注入误用会直接抛出 `MAKOO_CALL_OUTSIDE_SETUP`。
- **不介入 HMR**：热更新由 Vite 与各框架插件自行处理，Core、CLI 与模板不编写自定义热更新销毁逻辑。
