# Core 实例

本页的 API 从 `@makoojs/core` 导入。

## `createMakoo()`

创建一个 Core 实例。每个实例有自己的注入命名空间、DOM 观察和残留锁；不同实例中的同名注入互不相干。

```ts
function createMakoo(): MakooRuntime;
```

不接收参数。组件和监听声明通过 [`apply()`](#apply) 交给实例；组件使用哪个适配器在声明内部选择。

## `MakooRuntime`

```ts
interface MakooRuntime {
  apply(declarations: readonly InjectionDeclaration[]): void;
  injection(name: string): ComponentInjection | ComponentEachInjection;
  listener(name: string): ListenerInjection;
  observe(handler: ObservationHandler): () => void;
  dispose(): void;
}
```

### `apply()`

接受一批声明，校验后登记并立即启动它们。

```ts
core.apply([
  inject({ name: 'panel', injectAt: 'body', adapter: vueAdapter, component: Panel }),
  listen({ name: 'escape', listenAt: 'body', type: 'keydown', callback: onKeydown })
]);
```

执行顺序：

1. 校验整批：批次必须非空；然后按数组顺序逐项检查——`kind` 必须已知、`injectAt` 和 `listenAt` 必须是合法的 CSS 选择器、附属监听必须遵守规则（同一组件内不重名、不设置 `reinject`）；全部条目通过后，名字不得与批内其他条目或实例中已有注入冲突。
2. 任何一项失败，同步抛错，整批都不登记、不启动。
3. 全部通过则逐项登记，此时 `injection()` / `listener()` 已能查到；然后按数组顺序启动（若某次登记被同批较早的启动移除或替换，则跳过它）。

| 情况 | 错误码 |
| --- | --- |
| 批次为空、条目 `kind` 未知、选择器非法，或附属监听设置了 `reinject` | `MAKOO_DECLARATION_INVALID` |
| 名字与批内其他条目或实例中已有注入重复，或同一组件的两个附属监听重名 | `MAKOO_INJECTION_NAME_CONFLICT` |
| 实例已销毁 | `MAKOO_INSTANCE_DISPOSED` |

`apply()` 没有返回值。登记后按名字取得注入对象；可以多次调用 `apply()` 追加声明。启动后的问题，如等待超时、挂载失败，不从 `apply()` 抛出，而是写入对应注入的 `lastError`；见[错误的分类与处置](../docs/errors.md)。

已移除注入的名字立即释放，不等注销落定：同名的替代注入可以在与 `remove()` 相同的最外层调用内应用。

### `injection()`

按名字取得组件或 Each 注入。返回的对象是扁平的：控制方法、状态字段和 `subscribe()` 都直接在上面；用 `kind` 区分是哪一种。完整形状和语义见[注入对象、命令与状态](./status.md)。

```ts
const panel = core.injection('panel');
panel.stop();
panel.start();
console.log(panel.status, panel.lastError);
```

只存在于某一种上的成员，如组件的 `attachedListeners` 或 Each 注入的 `children`，按 `kind` 收窄后可用：

```ts
const badges = core.injection('badges');
if (badges.kind === 'component-each') {
  for (const child of badges.children) {
    console.log(child.name, child.status); // 'badges#0' 'mounted'
  }
}
```

`children` 按元素的文档顺序列出活着的子注入。每次读取返回新数组；其中的条目跨读取是同一对象。子注入的 `kind` 是 `'component-child'`，方法只有 `stop()` 和 `subscribe()`，`name` 是形如 `badges#0` 的显示名，不是 `injection()` 能查找的名字。结束或被停止的子注入从 `children` 退休。

名字不存在或属于独立监听时抛出 `MAKOO_INJECTION_NOT_FOUND`。对同一次登记的重复调用返回同一对象。对象绑定的是取得它时的那次登记：该注入被移除后，旧对象不会作用于之后登记的同名注入。

### `listener()`

按名字取得独立监听；形状与上面相同。

```ts
const clicks = core.listener('page-click');
clicks.stop();
console.log(clicks.status); // 'idle' | 'waiting' | 'bound' | 'failed'
```

名字不存在、属于组件或属于 Each 注入时抛出 `MAKOO_INJECTION_NOT_FOUND`。与 `injection()` 一样，返回的对象绑定的是取得它时的那次登记。

### `observe()`

订阅实例级[观察通知](./status.md#实例观察)，返回取消订阅函数。

```ts
const stopObserving = core.observe((notice) => {
  if (notice.type === 'diagnostic') console.warn(notice.name, notice.error);
});
```

- 通知在它报告的事实落定后发出。
- 回调抛错时，打印 `MAKOO_INSTANCE_OBSERVER_FAILED` 并以 `diagnostic` 报告，其他回调照常收到通知。一个例外：在处理 `diagnostic` 通知时抛错的回调只打印，避免递归。
- 实例销毁后调用抛出 `MAKOO_INSTANCE_DISPOSED`；销毁完成时所有订阅被清除。
- 组件内不可用这个方法。要跟踪单个注入的状态变化，用注入对象的 `subscribe()`。

### `dispose()`

销毁整个实例：停止并移除所有注入，之后实例不再接受新声明或订阅。

```ts
core.dispose();
```

- `dispose()` 返回 `void`；它不需要等待任何东西，因为拆除是同步的。
- 实例在调用时立即关闭，然后在一个操作内按登记顺序移除每个注入；某个注入清理失败时，其余的仍然清理。
- 全部结束后，发出 `instance-disposed` 通知。若本次销毁过程中有清理失败，通知的 `error` 字段带有聚合的 `MAKOO_INSTANCE_CLEANUP_FAILED`，错误同时打印到控制台。`dispose()` 调用前就已落定的失败会被移除消费掉，不进入这次聚合。
- 重复调用什么都不做。
- 之后 `apply()`、`injection()`、`listener()` 和 `observe()` 抛出 `MAKOO_INSTANCE_DISPOSED`。对之前取得的注入对象调用 `start()` 同样抛出 `MAKOO_INSTANCE_DISPOSED`，即使该注入就是销毁本身移除的。

通常不需要调用 `dispose()`：页面刷新或离开时，旧页面与实例一起结束。需要它的场景见[热更新](../docs/hmr.md)。
