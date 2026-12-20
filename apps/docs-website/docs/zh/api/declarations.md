# 声明

本页的 API 从 `@makoojs/core` 导入。`inject()`、`injectEach()` 和 `listen()` 创建声明对象，不访问 DOM、不登记、不启动任何东西。`inject()` 和 `injectEach()` 在调用当场解析 `adapter`；其余校验与启动在把声明传给 [`core.apply()`](./instance.md#apply) 时进行。

## `inject()`

声明一个组件：把框架组件挂载进宿主页面的一个元素。

```ts
function inject<TComponent = unknown, TProps = unknown>(
  input: ComponentInput<TComponent, TProps>
): ComponentDeclaration<TComponent, TProps>;
```

```ts
import { inject, listen } from '@makoojs/core';
import Toolbar from './Toolbar.vue';

const toolbar = inject({
  name: 'toolbar',
  injectAt: '#header',
  component: Toolbar,
  props: { compact: true },
  timeout: 30000,
  reinject: true,
  listeners: [
    listen({ name: 'search-submit', listenAt: '#search', type: 'submit', callback: onSubmit })
  ]
});
```

### `ComponentInput` {#componentinput}

| 字段 | 类型 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `name` | `string` | 必填 | 注入名，在同一个 Core 实例的顶层注入中唯一 |
| `injectAt` | `string` | 必填 | 挂载目标的 CSS 选择器 |
| `adapter` | `MountAdapter<TComponent, TProps>` | `makoo()` 构建时识别的适配器 | 挂载该组件的适配器对象（如 `vueAdapter`、`reactAdapter`）；需要覆盖自动识别或组件未被标记时显式传入 |
| `component` | `TComponent` | 必填 | 要挂载的框架组件 |
| `props` | `TProps` | `undefined` | 原样传给根组件的 props |
| `timeout` | `number` | `15000` | 每次查找挂载目标的等待预算，毫秒 |
| `reinject` | `boolean` | `false` | 挂载目标或组件容器失效后是否重新查找并挂载；同时决定附属监听能否恢复 |
| `listeners` | `listen()` 声明数组 | `[]` | 附属监听，随组件的每次挂载启动和停止 |

省略 `adapter` 时，`inject()` 读取 `makoo()` 在构建时写入组件的标记；既没有显式传入 `adapter`、也没有可用的构建标记时，调用当场抛出 `MAKOO_ADAPTER_UNRESOLVED`。显式传入 `adapter` 时，`TComponent` 和 `TProps` 从该适配器推断，`component` 和 `props` 会对着适配器的类型做检查：

```ts
import { inject } from '@makoojs/core';
import { vueAdapter } from '@makoojs/vue';
import Toolbar from './Toolbar.vue';

const toolbar = inject({ name: 'toolbar', injectAt: '#header', adapter: vueAdapter, component: Toolbar });
```

### 字段约束

- `injectAt` 必须是合法的 CSS 选择器；不合法时 `apply()` 抛出 `MAKOO_DECLARATION_INVALID`。
- 附属监听名在所属组件内唯一，可以与顶层注入重名。
- 附属监听不能设置 `reinject`；它们使用组件的 `reinject`。

附属监听设置 `reinject` 时，`apply()` 抛出 `MAKOO_DECLARATION_INVALID`；附属监听重名抛出 `MAKOO_INJECTION_NAME_CONFLICT`。

### 挂载位置

Core 用第一个未被跳过的匹配元素作为挂载目标（例如，带有残留锁的元素会被跳过），在其末尾追加一个 `div` 作为组件容器，并把组件挂载进这个容器。组件停止时，Core 卸载组件并移除容器，不触碰挂载目标原有的内容。

`reinject` 所响应的目标或容器"失效"，指的是目标断开连接，或容器被移除、被移出目标。元素保持连接但不再匹配选择器不算失效：匹配只在查找时求值，不会持续复查。

Makoo 不复制也不冻结 `props`。Vue 会浅拷贝根 props，所以要让组件看到外部变化，需要把 `reactive()` 或 `ref()` 作为 `props` 的属性传入，例如 `props: { state }`。

## `injectEach()`

声明一个 Each 注入：在每个匹配 `injectAt` 的元素上挂载同一个框架组件，包括之后才开始匹配的元素。

```ts
function injectEach<TComponent = unknown, TProps = unknown>(
  input: ComponentEachInput<TComponent, TProps>
): ComponentEachDeclaration<TComponent, TProps>;
```

```ts
import { injectEach } from '@makoojs/core';
import Badge from './Badge.vue';

const badges = injectEach({
  name: 'badges',
  injectAt: '.comment .author',
  component: Badge,
  props: { compact: true }
});
```

### `ComponentEachInput` {#componenteachinput}

| 字段 | 类型 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `name` | `string` | 必填 | 注入名，在同一个 Core 实例的顶层注入中唯一 |
| `injectAt` | `string` | 必填 | CSS 选择器；每个匹配元素得到自己的子注入 |
| `adapter` | `MountAdapter<TComponent, TProps>` | `makoo()` 构建时识别的适配器 | 挂载该组件的适配器对象；需要覆盖自动识别或组件未被标记时显式传入 |
| `component` | `TComponent` | 必填 | 在每个元素上挂载的框架组件 |
| `props` | `TProps` | `undefined` | 原样传给每个挂载组件的 props；它们收到同一个对象 |

`injectEach()` 没有 `timeout`、`reinject` 或 `listeners`。与 `inject()` 一样，它在调用当场解析 `adapter`（失败时抛 `MAKOO_ADAPTER_UNRESOLVED`），显式传入 `adapter` 时由适配器驱动 `component` 和 `props` 的类型检查。

### 匹配与挂载

- 启动时，当前所有匹配按文档顺序挂载。运行期间，之后才开始匹配的元素也会被挂载，直到 Each 注入被停止或移除。
- 没有等待超时：没有匹配时状态保持 `collecting`，而不是失败。
- 每个元素在其末尾得到自己的组件容器，与 `inject()` 完全相同。一个元素同一时间最多挂载一次。
- 子注入结束后发生什么取决于结束方式：干净离开后元素可以立即再次匹配；执行失败后元素在留在页面期间不再重试，但离开页面或组重启后恢复资格；清理失败后元素带上残留锁，直到刷新页面都被跳过；被 `stop()` 后元素在组重启前被跳过。见[注入的生命周期](../docs/lifecycle.md#each-注入和子注入)。
- 组继续运行期间，子注入的失败不影响 Each 注入和其他子注入。例外情况：组自身被停止或移除时，子注入的清理错误会汇总进组。

控制子注入见 [`injection()`](./instance.md#injection) 和 [Each 子注入](./status.md#each-子注入)。

## `listen()`

声明一个宿主监听：在宿主页面的元素上绑定原生事件。

```ts
function listen(input: ListenerInput): ListenerDeclaration;
```

```ts
import { listen } from '@makoojs/core';

const escape = listen({
  name: 'escape',
  listenAt: 'body',
  type: 'keydown',
  capture: true,
  callback(event) {
    if (event instanceof KeyboardEvent && event.key === 'Escape') console.log('Escape');
  }
});
```

把返回值直接放进 `apply()` 就是独立监听；放进 `inject()` 的 `listeners` 就是附属监听。

### `ListenerInput` {#listenerinput}

| 字段 | 类型 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `name` | `string` | 必填 | 注入名；附属监听只需在所属组件内唯一 |
| `listenAt` | `string` | 必填 | 监听目标的 CSS 选择器 |
| `type` | `string` | 必填 | 事件类型，如 `'click'` |
| `callback` | `(this: Element, event: Event) => unknown` | 必填 | 事件处理函数 |
| `capture` | `boolean` | `false` | 是否在捕获阶段触发 |
| `timeout` | `number` | `15000` | 每次查找监听目标的等待预算，毫秒 |
| `reinject` | `boolean` | `false` | 监听目标失效后是否重新查找并绑定；只有独立监听能设置 |

`listenAt` 必须是合法的 CSS 选择器，与 `injectAt` 一样在 `apply()` 时校验。

### 事件处理函数

- 监听绑定在第一个未被跳过的匹配元素上（例如，带有残留锁的元素会被跳过）。`this` 是该元素，`event` 是原生事件对象。
- 回调同步抛错或返回 rejected Promise 时，Core 打印 `MAKOO_LISTENER_CALLBACK_FAILED` 错误并发出 `diagnostic` 通知；监听保持绑定，`status` 和 `lastError` 都不变。
- 只有当回调是普通 `function` 时才能通过 `this` 读取监听目标；箭头函数请用 `event.currentTarget`。

## 声明类型

```ts
type ComponentDeclaration<TComponent = unknown, TProps = unknown> = Readonly<
  ComponentInput<TComponent, TProps> & {
    adapter: MountAdapter<TComponent, TProps>;
    kind: 'component';
  }
>;

type ComponentEachDeclaration<TComponent = unknown, TProps = unknown> = Readonly<
  ComponentEachInput<TComponent, TProps> & {
    adapter: MountAdapter<TComponent, TProps>;
    kind: 'component-each';
  }
>;

type ListenerDeclaration = Readonly<ListenerInput & { kind: 'listener' }>;
```

### `InjectionDeclaration` {#injectiondeclaration}

`apply()` 接受的数组的元素类型：

```ts
type InjectionDeclaration =
  | ListenerDeclaration
  | ComponentDeclaration
  | ComponentEachDeclaration;
```

声明应用后不要修改它：登记持有的是同一个对象，之后每一轮会重新读取，修改可能影响未来的重启。要修改选择器、超时或其他设置，先 `remove()` 再 `apply()` 新声明。
