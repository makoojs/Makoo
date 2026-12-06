# 注入对象、命令与状态

每个注入对象都是扁平的：控制方法（`start`、`stop`、`remove`）、状态字段（`status`、`lastError`）和 `subscribe()` 都在同一个对象上。组件外用 [`core.injection(name)`](./instance.md#injection) 查找组件或 Each 注入，用 [`core.listener(name)`](./instance.md#listener) 查找独立监听。组件内可以通过 [Vue](./vue.md) 或 [React](./react.md) API 使用控制方法和监听状态。

注入对象是冻结的。它们的 getter 总是报告当前值，所以在页面或注入变化后，两次读取同一属性可能得到不同结果。

## 注入对象的形状

```ts
type ComponentInjection = {
  readonly kind: 'component';
  readonly name: string;
  readonly status: ComponentStatus;
  readonly lastError: MakooError | undefined;
  readonly attachedListeners: Readonly<Record<string, ListenerView | undefined>>;
  start(): void;
  stop(): void;
  remove(): void;
  subscribe(fn: () => void): () => void;
};

type ComponentEachInjection = {
  readonly kind: 'component-each';
  readonly name: string;
  readonly status: ComponentEachStatus;
  readonly lastError: MakooError | undefined;
  readonly children: readonly ChildInjection[];
  start(): void;
  stop(): void;
  remove(): void;
  subscribe(fn: () => void): () => void;
};

type ChildInjection = {
  readonly kind: 'component-child';
  readonly name: string;
  readonly status: ChildStatus;
  readonly lastError: MakooError | undefined;
  stop(): void;
  subscribe(fn: () => void): () => void;
};

type ListenerInjection = {
  readonly kind: 'listener';
  readonly name: string;
  readonly status: ListenerStatus;
  readonly lastError: MakooError | undefined;
  start(): void;
  stop(): void;
  remove(): void;
  subscribe(fn: () => void): () => void;
};

type Injection = ComponentInjection | ComponentEachInjection | ListenerInjection;
```

对象绑定的是取得它时的那次登记。该注入被移除、同名新注入被应用后，旧对象仍然指向旧注入；要控制新注入需重新查找。

## 控制方法

`start()`、`stop()` 和 `remove()` 返回 `void`。运行结果不会通过抛错传达：结果写入 `status` 和 `lastError`，失败同时打印到控制台。

本节描述顶层注入的命令。子注入只有 `stop()`，语义更简单；见 [Each 子注入](#each-子注入)。

### `start()`

请求该注入运行。新一轮真正开始时，之前的 `lastError` 被清除。

- 对正在运行的注入调用没有任何效果。"运行中"覆盖所有存活的一轮，包括仍在 `waiting` 查找目标的组件，以及零匹配仍在 `collecting` 的 Each 注入。
- 在一轮正在启动或清理时调用，请求会被推迟：当前操作落定后启动。若届时注入已在运行、这一轮以执行失败或清理失败结束、注入在此期间被移除，或 `stop()` 先于它调用，推迟的启动会被放弃。
- 普通执行失败后可以再次 `start()`。清理失败后也允许 `start()`，但带残留锁的元素会被跳过；见[注入的生命周期](../docs/lifecycle.md#为什么清理失败要锁住元素)。

| 情况 | 错误码 |
| --- | --- |
| 注入已被移除 | `MAKOO_INJECTION_REMOVED` |
| 所属 Core 实例已销毁 | `MAKOO_INSTANCE_DISPOSED` |

### `stop()`

结束当前一轮并清理资源，保留登记；之后可以再次 `start()`。

- 停止意图立即生效：等待中的目标查找被取消。
- 组件的一轮先停止附属监听，再卸载框架组件并移除组件容器，按此顺序。Each 注入先停止收集，再逐个结束仍在运行的子注入。
- 对已经结束的一轮调用会消费结果：`failed` 状态变为 `idle`，但 `lastError` 保留。对 `idle` 的注入调用什么都不做。
- 若清理已经开始，`stop()` 不会改变这次清理的结果。
- 对已移除的注入调用不抛错；由于移除已经结束了这一轮，通常也没有可停止的东西。
- 清理失败不会抛出。失败写入 `lastError` 为 `MAKOO_INJECTION_CLEANUP_FAILED`，状态变为 `failed`，受影响的元素获得残留锁。

### `remove()`

结束运行并注销注入，名字释放给之后的 `apply()`。

- 注入立即被标记为已移除，并在当前最外层调用结束时从实例中注销。存活一轮的拆除在调用内同步执行，因此 `remove()` 返回时清理已经执行过；清理失败被记录而不是抛出。
- `remove()` 是幂等的：重复调用什么都不做。
- 与 `stop()` 一样，`remove()` 会消费已落定的结果：此前 `failed` 的注入随后读出为 `idle`，但 `lastError` 保留。
- 名字在 `remove()` 调用后即释放，因此同名的替代注入可以在同一个最外层调用内应用。
- 注销后，Core 实例发出 `injection-removed` 通知。
- 移除后，这个对象永远属于旧注入：`start()` 抛出 `MAKOO_INJECTION_REMOVED`，`stop()` 什么都不做。
- 被移除的注入在实例上保留它的残留锁。用相同名字应用新注入会继承这些锁。

## 读取状态

| 成员 | 说明 |
| --- | --- |
| `status` | 当前状态字符串；见[状态值](#状态值) |
| `lastError` | 最近一次失败一轮的错误，保留到下一轮真正开始 |
| `subscribe(fn)` | 订阅状态变化；返回取消订阅函数 |

```ts
const panel = core.injection('panel');
const unsubscribe = panel.subscribe(() => {
  console.log(panel.status, panel.lastError);
});
```

`subscribe()` 遵循以下规则：

- 回调不接收参数；在回调里读取注入对象上的当前值。
- `subscribe()` 不会立即用当前值调用回调；订阅者第一次收到通知是在下一次变化时。
- 只有当 `(status, lastError)` 与上次投递相比发生变化时才通知订阅者。
- 通知在最外层调用（例如 `start()`、`stop()` 或 `apply()`）返回之前同步发送，此时这次调用造成的变化都已完成。同一次调用中的多次变化合并为一次通知，订阅者可能跳过中间值。
- 移除注入时，若 `(status, lastError)` 发生了变化，订阅者会在这次调用返回前收到最后一次通知。之后不再有通知。
- Each 注入的 `subscribe()` 只报告它自己的 `status` 和 `lastError`；`children` 增减不触发通知。要跟踪子注入的结果，订阅各个子注入。
- 订阅者抛错时，Core 打印 `MAKOO_STATE_SUBSCRIBER_FAILED`、发出 `diagnostic` 通知，其余订阅者照常收到通知。

## 状态值

### `ComponentStatus` {#componentstatus}

```ts
type ComponentStatus = 'idle' | 'waiting' | 'mounted' | 'failed';
```

| 状态 | 含义 |
| --- | --- |
| `idle` | 未运行：尚未启动或已停止 |
| `waiting` | 正在查找挂载目标或正在挂载；也是 `reinject` 重新查找期间的状态 |
| `mounted` | 挂载的启动完成：适配器的挂载调用已返回、附属监听已启动，且挂载仍然存活 |
| `failed` | 上一轮以执行失败或清理失败结束；原因见 `lastError` |

被移除的注入在一轮干净结束时读出为 `idle`，但清理失败时读出为 `failed`；移除不会掩盖失败。`mounted` 不意味着框架完成了首次渲染，也不意味着附属监听已绑定；组件 `mounted` 时附属监听可能仍是 `waiting`。

### `ComponentEachStatus` {#componenteachstatus}

```ts
type ComponentEachStatus = 'idle' | 'collecting' | 'failed';
```

| 状态 | 含义 |
| --- | --- |
| `idle` | 未运行：尚未启动或已停止 |
| `collecting` | 运行中：子注入挂载在当前匹配上，新出现的匹配继续被收集；没有匹配时保持该状态 |
| `failed` | 组级失败；见 `lastError` |

子注入停止或失败不改变 Each 注入的状态。唯一的例外：当 Each 注入自身被停止或移除时，子注入的清理错误会汇总进来，使它以 `MAKOO_INJECTION_CLEANUP_FAILED` 进入 `failed`。

### `ChildStatus` {#childstatus}

```ts
type ChildStatus = 'idle' | 'mounted' | 'failed';
```

| 状态 | 含义 |
| --- | --- |
| `idle` | 无失败结束：被停止，或干净地离开——元素断开连接，或宿主页面移除了组件容器、把它移出了挂载目标 |
| `mounted` | 已挂载在元素上 |
| `failed` | 挂载或清理失败 |

`children` 中列出的子注入总是 `mounted`；`idle` 和 `failed` 要在子注入退休后通过持有的对象引用观察，或在 `subscribe()` 回调中观察。子注入没有适配器之外可观察的 `waiting` 阶段：它在挂载完成后才进入 `children`。

### `ListenerStatus` {#listenerstatus}

```ts
type ListenerStatus = 'idle' | 'waiting' | 'bound' | 'failed';
```

| 状态 | 含义 |
| --- | --- |
| `idle` | 未运行：尚未启动或已停止 |
| `waiting` | 正在查找监听目标；也是 `reinject` 重新查找期间的状态 |
| `bound` | 事件已绑定到监听目标 |
| `failed` | 等待超时、绑定失败、目标离开且未恢复，或清理失败 |

宿主事件触发不改变监听状态；事件处理函数抛出的错误以诊断报告，不触碰 `status` 和 `lastError`。

## 附属监听

组件通过 `attachedListeners` 公开它的附属监听，一个按监听名索引的冻结记录：

```ts
type ListenerView = {
  readonly status: ListenerStatus;
  readonly lastError: MakooError | undefined;
  subscribe(fn: () => void): () => void;
};
```

```ts
const panel = core.injection('panel');
if (panel.kind === 'component') {
  const submit = panel.attachedListeners['search-submit'];
  if (submit) console.log(submit.status);
}
```

- 记录在登记时固定。读取未声明的名字得到 `undefined`，而不是抛错。
- `ListenerView` 除 `subscribe()` 外只读：附属监听没有自己的命令。它在组件每次挂载完成后启动、该次挂载结束时停止，因此有 `reinject` 时会在每个新目标上重新启动；组件还在 `waiting` 等待第一个目标时，附属监听也尚未开始查找。
- 附属监听失败向上传递：组件这一轮以 `MAKOO_ATTACHED_LISTENER_FAILED` 失败结束；若只是监听的清理失败，则为 `MAKOO_INJECTION_CLEANUP_FAILED`。

## Each 子注入

Each 注入通过 `children` 公开当前活着的子注入，按元素的文档顺序排列。每次读取返回新数组；其中的条目跨读取是同一对象。

```ts
const badges = core.injection('badges');
if (badges.kind === 'component-each') {
  for (const child of badges.children) {
    console.log(child.name, child.status);
  }
  badges.children[0]?.stop();
}
```

- 子注入名称格式为 `组名#序号`，例如 `badges#0`；序号从 0 开始递增，永不复用。该名称是显示名，不是 `injection()` 的查找键。
- 子注入只有 `stop()` 和 `subscribe()`。它只活一次：没有 `start()`，因为组会自己挂载新子注入；也没有 `remove()`，因为它不登记在顶层名称下。
- 结束的子注入从 `children` 退休：干净离开（`idle`）、失败（`failed`）或被停止。持有引用的对象仍可读取，它的订阅者会收到最后一次通知。
- 退休规则按原因不同；见[注入的生命周期](../docs/lifecycle.md#each-注入和子注入)。简言之：
  - 干净离开后，元素可以立即再次匹配，产生新的子注入。
  - 执行失败后，元素在这一轮组运行期间留在页面上时不再重试；元素离开页面或组重启后恢复资格。
  - 清理失败后，元素还会获得残留锁：即使组重启、同名重新应用也仍然被跳过，直到刷新页面。
  - 被 `stop()` 后，元素在这一轮组运行剩余的时间里被跳过，即使离开又回到页面；组重启后可以再次匹配。

## 实例观察

[`core.observe()`](./instance.md#observe) 的回调接收观察通知：

```ts
type ObservationNotice =
  | {
      type: 'injection-removed';
      name: string;
      injection: ComponentInjection | ComponentEachInjection | ListenerInjection;
    }
  | { type: 'instance-disposed'; error?: MakooError }
  | { type: 'diagnostic'; name?: string; child?: string; error: MakooError };

type ObservationHandler = (notice: ObservationNotice) => void;
```

| 通知 | 发出时机 |
| --- | --- |
| `injection-removed` | 顶层注入离开实例登记；`injection` 是离开的注入对象 |
| `instance-disposed` | `dispose()` 处理完所有注入；每个实例只发一次。有一个或多个移除在本次销毁过程中产生清理失败时，`error` 是聚合的 `MAKOO_INSTANCE_CLEANUP_FAILED` |
| `diagnostic` | 不经过调用方控制流的失败报告：抛错的状态订阅者或事件处理函数、独立失败的子注入，或抛错的观察者回调（在处理 `diagnostic` 通知时抛错的回调只打印，避免递归） |

`diagnostic` 通知中，`name` 是所属的顶层注入（没有注入拥有该失败时省略，例如观察者回调错误），`child` 在失败属于某个子注入时给出子注入名。

各个注入的状态变化不出现在实例观察中；使用它们的 `subscribe()`。
