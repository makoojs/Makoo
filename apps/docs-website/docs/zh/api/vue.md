# Vue API

本页的 API 从 `@makoojs/vue` 导入。

## `vueAdapter`

共享的 Vue 组件适配器，传给组件声明的 `adapter` 字段。

```ts
const vueAdapter: VueMountAdapter;
```

```ts
import { createMakoo, inject } from '@makoojs/core';
import { vueAdapter } from '@makoojs/vue';
import Panel from './Panel.vue';

const core = createMakoo();
core.apply([
  inject({ name: 'panel', injectAt: 'body', adapter: vueAdapter, component: Panel })
]);
```

适配器是普通对象，同一个对象服务所有 Core 实例和注入。每次挂载时，它调用 `createApp(component, props)` 创建独立的 Vue 应用，安装 [`VuePlugin`](#vueplugin) 中登记的插件，然后挂载进组件容器。卸载时调用 `app.unmount()`。

声明中的 `props` 作为根组件的 props 传入，组件用 `defineProps()` 接收。

## 组合式函数

以下组合式函数只能在 Makoo 挂载的 Vue 应用内同步调用；子组件得到的是同一个所属注入。没有适配器的注入上下文时抛出 `MAKOO_VUE_HOOK_OUTSIDE_COMPONENT`。`useAttachedListener()` 和 `useListener()` 会创建订阅，因此还要求活动的 effect 作用域，例如组件的 `setup`；没有时抛出 `MAKOO_VUE_HOOK_OUTSIDE_SCOPE`。`useInjection()` 不创建订阅，不要求 effect 作用域。

组合式函数创建的订阅在调用方作用域结束时自动释放，包括组件卸载时。释放订阅不会停止任何注入或监听。

### `useInjection()` {#useinjection}

返回该组件所属注入的控制方法。

```ts
function useInjection(): MountedInjection;

type MountedInjection =
  | Pick<ComponentInjection, 'kind' | 'name' | 'remove' | 'stop'>
  | Pick<ChildInjection, 'kind' | 'name' | 'stop'>;
```

```vue
<script setup lang="ts">
import { useInjection } from '@makoojs/vue';

const injection = useInjection();
</script>

<template>
  <button type="button" @click="injection.stop()">关闭</button>
</template>
```

- 顶层组件得到 `{ kind, name, stop, remove }`；Each 子注入只有 `{ kind, name, stop }`；按 `kind` 收窄。
- 返回值有意不带 `status` 和 `subscribe()`：组件只在注入已挂载期间渲染，自身状态没有值得订阅的变化。要读所属注入的状态，在组件外读取：顶层组件通过 `core.injection(name)`；Each 子注入不登记在顶层名称下，按名字在父组的 `children` 中找到它的对象，或持有事先取得的引用。
- 这些方法只作用于所属注入。`stop()` 或 `remove()` 之后组件被卸载，进一步的控制必须在组件外进行。

### `useAttachedListener()` {#useattachedlistener}

返回附属监听的名称和响应式状态。

```ts
function useAttachedListener(name: string): VueAttachedListener;

type VueAttachedListener = {
  readonly name: string;
  readonly status: Readonly<Ref<ListenerStatus>>;
};
```

```vue
<script setup lang="ts">
import { useAttachedListener } from '@makoojs/vue';

const { status: searchStatus } = useAttachedListener('search-submit');
</script>

<template>
  <p>搜索框：{{ searchStatus }}</p>
</template>
```

- 组件未声明该名字的监听时，或在 Each 子注入内调用时（子注入没有附属监听），抛出 `MAKOO_VUE_LISTENER_NOT_FOUND`。
- `status` ref 只读，跟踪监听直到作用域销毁。`lastError` 不在此视图中；在组件外或通过注入对象读取。

### `useListener()` {#uselistener}

在同一个 Core 实例中查找独立监听，返回带响应式状态和错误 ref 的对象。

```ts
function useListener(name: string): VueListener;

type VueListener = Pick<ListenerInjection, 'kind' | 'name' | 'remove' | 'start' | 'stop'> & {
  readonly status: Readonly<Ref<ListenerStatus>>;
  readonly lastError: Readonly<Ref<MakooError | undefined>>;
};
```

```vue
<script setup lang="ts">
import { useListener } from '@makoojs/vue';

const { status: escapeStatus, start, stop } = useListener('escape');
</script>

<template>
  <button type="button" @click="escapeStatus === 'idle' ? start() : stop()">
    快捷键：{{ escapeStatus }}
  </button>
</template>
```

- 没有该名字的独立监听时（名字不存在、属于组件或 Each 注入，或只是附属监听）抛出 `MAKOO_INJECTION_NOT_FOUND`。
- 查找只在组合式函数首次调用时发生一次。监听之后被移除并以同名重新应用时，返回的对象仍指向已移除的那次登记：它的 `start()` 抛出 `MAKOO_INJECTION_REMOVED`，ref 也继续跟随旧登记。
- 命令方法作用于监听本身；在组件内停止它不影响组件。
- 组件卸载只释放订阅；监听继续运行。

组合式函数返回的 ref 位于普通对象上，而模板只对顶层变量自动解包。先把它们解构为顶层常量（如上面的 `escapeStatus`）；模板里 `escape.status` 这样的嵌套表达式读到的是 ref 对象而不是它的值。

## `VuePlugin`

登记要安装进每个 Makoo Vue 应用的插件，例如 Pinia、Vue Router 或组件库。

```ts
const VuePlugin: {
  use<T extends Plugin>(plugin: T): void;
  usePlugins(...plugins: Plugin[]): void;
  getPlugins(): Plugin[];
  clear(): void;
};
```

| 方法 | 说明 |
| --- | --- |
| `use(plugin)` | 登记插件；同一个插件实例只登记一次 |
| `usePlugins(...plugins)` | 登记多个插件 |
| `getPlugins()` | 返回已登记插件的副本 |
| `clear()` | 清空登记 |

```ts
import { createPinia } from 'pinia';
import { VuePlugin } from '@makoojs/vue';

VuePlugin.use(createPinia());
```

每次挂载时读取当前登记并安装进新应用；已挂载的应用不会获得之后登记的插件，`clear()` 也只影响之后的挂载，因此原则上在 `core.apply()` 之前登记插件。`VuePlugin` 是模块级全局登记处，作用于所有 Core 实例。多个应用共享同一个 Pinia 实例时，这些组件读写同一个 store。

## 错误码

`vueErrors` 是 Vue 适配器的错误表；`VueErrorCode` 是其错误码的联合类型，`VueError<C>` 按错误码窄化错误。见[错误](./errors.md#错误表与类型化错误)。

| 错误码 | 抛出或报告时机 |
| --- | --- |
| `MAKOO_VUE_HOOK_OUTSIDE_COMPONENT` | 组合式函数在没有 Makoo Vue 适配器注入上下文时调用 |
| `MAKOO_VUE_HOOK_OUTSIDE_SCOPE` | 注入上下文可用但没有活动的 effect 作用域，例如在插件中通过 `app.runWithContext()` 调用 |
| `MAKOO_VUE_LISTENER_NOT_FOUND` | `useAttachedListener()` 找不到该名字的附属监听 |
| `MAKOO_VUE_PARTIAL_MOUNT_UNCONFIRMED` | Vue 挂载中途失败且无法确认清理 |

失败发生在 `app.mount()` 开始之后时（例如某个子组件的 `setup` 抛错），Vue 无法卸载半成品组件树。适配器释放它创建的订阅，然后抛出 `MAKOO_MOUNT_CLEANUP_FAILED`，`errors` 中放入 `MAKOO_VUE_PARTIAL_MOUNT_UNCONFIRMED`。之后按[适配器契约](./adapters.md#挂载失败)处理：注入的 `lastError` 是聚合的 `MAKOO_INJECTION_CLEANUP_FAILED`，包含 `MAKOO_MOUNT_FAILED` 和这个未确认清理的错误，元素获得残留锁。如果错误发生在插件安装期间（`app.mount()` 之前），原始错误直接作为挂载失败报告，注入可以再次启动。

## 类型

```ts
type VueMountComponent = Component;
type VueMountProps = Record<string, unknown>;
type VueMountHandle = App<Element>;
type VueMountAdapter = MountAdapter<VueMountComponent, VueMountProps, VueMountHandle>;
```

`VueAttachedListener` 和 `VueListener` 是组合式函数的返回类型；形状见上文。
