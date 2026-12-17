# match 与 Appearance：唯一的 DOM 原语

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
