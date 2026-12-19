# Svelte API

本页的 API 从 `@makoojs/svelte` 导入，要求 Svelte 5。

## `svelteAdapter`

共享的 Svelte 组件适配器。用 `makoo()` 构建时会自动为 Svelte 组件打上此标记；需要覆盖自动识别或组件未被标记时，显式传给声明的 `adapter` 字段。

```ts
const svelteAdapter: SvelteMountAdapter;
```

```ts
import { createMakoo, inject } from '@makoojs/core';
import { svelteAdapter } from '@makoojs/svelte';
import Panel from './Panel.svelte';

const core = createMakoo();
core.apply([
  inject({ name: 'panel', injectAt: 'body', adapter: svelteAdapter, component: Panel })
]);
```

适配器是普通对象，同一个对象服务所有 Core 实例和注入。每次挂载时，它调用 Svelte 的 `mount()` 把组件挂载进组件容器；卸载时返回 Svelte `unmount()` 的 Promise，不使用 `outro` 过渡。

`$effect` 清理函数或 `onDestroy` 抛错时，`unmount()` 会 reject：Core 将其记录为 `MAKOO_UNMOUNT_FAILED`，使该次挂载失败并锁住宿主元素。一个 `onDestroy` 抛错后，后续的 `onDestroy` 不会执行，与直接使用 Svelte 一致。

声明中的 `props` 作为组件的 props 传入。

## Hooks

以下 hooks 只能在 Makoo 挂载的 Svelte 组件树初始化期间调用，子组件也包括在内。在非 Makoo 挂载的 Svelte 组件初始化期间调用时抛出 `MAKOO_SVELTE_HOOK_OUTSIDE_COMPONENT`（在 Svelte 组件初始化之外调用会抛出 Svelte 自身的 `lifecycle_outside_component`）。订阅通过 Svelte 的 `createSubscriber` 管理，在没有响应式读取或组件卸载时自动释放。

### `useInjection()` {#useinjection}

返回该组件所属注入的控制方法。

```ts
function useInjection(): MountedInjection;

type MountedInjection =
  | Pick<ComponentInjection, 'kind' | 'name' | 'remove' | 'stop'>
  | Pick<ChildInjection, 'kind' | 'name' | 'stop'>;
```

```svelte
<script lang="ts">
  import { useInjection } from '@makoojs/svelte';

  const injection = useInjection();
</script>

<button type="button" onclick={injection.stop}>关闭</button>
```

- 顶层组件得到 `{ kind, name, stop, remove }`；Each 子注入只有 `{ kind, name, stop }`；按 `kind` 收窄。
- 返回值有意不带 `status` 和 `subscribe()`：组件只在注入已挂载期间渲染，自身状态没有值得订阅的变化。要读所属注入的状态，在组件外读取：顶层组件通过 `core.injection(name)`；Each 子注入不登记在顶层名称下，按名字在父组的 `children` 中找到它的对象，或持有事先取得的引用。

### `useAttachedListener()` {#useattachedlistener}

返回附属监听的名称和响应式状态。

```ts
function useAttachedListener(name: string | (() => string)): SvelteAttachedListener;

type SvelteAttachedListener = {
  readonly name: string;
  readonly status: ListenerStatus;
};
```

```svelte
<script lang="ts">
  import { useAttachedListener } from '@makoojs/svelte';

  const search = useAttachedListener('search-submit');
</script>

<p>搜索框：{search.status}</p>
```

- 组件未声明该名字的监听时，或在 Each 子注入内调用时（子注入没有附属监听），抛出 `MAKOO_ATTACHED_LISTENER_NOT_FOUND`（来自 `@makoojs/core`）。
- 传入 getter（如 `() => name`）可以跟随名称变化：返回值改变时会重新查找监听；若新名字不存在，读取字段时抛出 `MAKOO_ATTACHED_LISTENER_NOT_FOUND`。
- 通过返回对象读取字段（如 `search.status`），不要在初始化时解构：`status` 是响应式 getter，传入 `() => name` 时 `name` 同样是 getter，解构后会固定在初始值而不会跟随名称切换。`lastError` 不在此视图中；在组件外或通过注入对象读取。

### `useListener()` {#uselistener}

在同一个 Core 实例中查找独立监听，返回带有响应式 `status`、`lastError` getter 和控制方法的对象。

```ts
function useListener(name: string | (() => string)): SvelteListener;

type SvelteListener = Pick<
  ListenerInjection,
  'kind' | 'name' | 'start' | 'stop' | 'remove'
> & {
  readonly status: ListenerStatus;
  readonly lastError: MakooError | undefined;
};
```

```svelte
<script lang="ts">
  import { useListener } from '@makoojs/svelte';

  const shortcut = useListener('shortcut');
</script>

<button
  type="button"
  onclick={() => (shortcut.status === 'idle' ? shortcut.start() : shortcut.stop())}
>
  快捷键：{shortcut.status}
</button>
```

- 没有该名字的独立监听时（名字不存在、属于组件或 Each 注入，或只是附属监听）抛出 `MAKOO_INJECTION_NOT_FOUND`。
- 传入 getter（如 `() => name`）可以跟随名称变化：返回值改变时会重新查找监听；若新名字不存在，读取字段时抛出 `MAKOO_INJECTION_NOT_FOUND`。
- 监听被移除后，视图继续跟随原登记：调用它的 `start()` 会抛出 `MAKOO_INJECTION_REMOVED`。
- 通过返回对象读取字段，不要在初始化时解构：`status` 和 `lastError` 是响应式 getter；传入 `() => name` 时，`name`、`start`、`stop`、`remove` 同样是 getter，解构后会固定在初始监听上而不会跟随名称切换。
- 命令方法作用于监听本身；在组件内停止它不影响组件。
- 组件卸载只释放订阅；监听继续运行。

## 错误码

`svelteErrors` 是 Svelte 适配器的错误表；`SvelteErrorCode` 是其错误码的联合类型，`SvelteError<C>` 按错误码窄化错误。见[错误](./errors.md#错误表与类型化错误)。

| 错误码 | 抛出时机 |
| --- | --- |
| `MAKOO_SVELTE_HOOK_OUTSIDE_COMPONENT` | 在非 Makoo 挂载的 Svelte 组件初始化期间调用了 Makoo hooks |

## 类型

```ts
type SvelteMountComponent = Component<any>;
type SvelteMountProps = Record<string, unknown>;
type SvelteMountRoot = ReturnType<typeof mount>;
type SvelteMountAdapter = MountAdapter<SvelteMountComponent, SvelteMountProps, SvelteMountRoot>;
```

`SvelteAttachedListener` 和 `SvelteListener` 是 hooks 的返回类型；形状见上文。
