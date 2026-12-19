# React API

本页的 API 从 `@makoojs/react` 导入。

## `reactAdapter`

共享的 React 组件适配器。用 `makoo()` 构建时会自动为 React 组件打上此标记；需要覆盖自动识别或组件未被标记时，显式传给声明的 `adapter` 字段。

```ts
const reactAdapter: ReactMountAdapter;
```

```ts
import { createMakoo, inject } from '@makoojs/core';
import { reactAdapter } from '@makoojs/react';
import Panel from './Panel';

const core = createMakoo();
core.apply([
  inject({ name: 'panel', injectAt: 'body', adapter: reactAdapter, component: Panel })
]);
```

适配器是普通对象，同一个对象服务所有 Core 实例和注入。每次挂载时，它在组件容器上调用 `createRoot()`，用 `root.render()` 渲染组件，并在首次 commit 完成后兑现。卸载时调用 `root.unmount()`。

首次 commit 期间出现未捕获错误（例如首次渲染中 hook 抛错）时，适配器会通过 `onUncaughtError` 捕获它，调用 `root.unmount()` 清理并以该错误 reject，由 Core 记录为 `MAKOO_MOUNT_FAILED`（若 `root.unmount()` 也抛错，适配器以 `MAKOO_MOUNT_CLEANUP_FAILED` reject，Core 将其记录为 `MAKOO_INJECTION_CLEANUP_FAILED`）。首次 commit 之后、后续渲染中的未捕获错误会通过 `reportError()` 报告，不会让这次挂载失败；需要兜底 UI 时请使用 Error Boundary。

声明中的 `props` 作为组件的 props 传入。

## Hooks

以下 hooks 只能在 Makoo 挂载的 React 组件树中调用，子组件也包括在内；在这样的树之外的组件中调用时抛出 `MAKOO_REACT_HOOK_OUTSIDE_COMPONENT`。所有订阅在组件卸载时自动释放。

### `useInjection()` {#useinjection}

返回该组件所属注入的控制方法。

```ts
function useInjection(): MountedInjection;

type MountedInjection =
  | Pick<ComponentInjection, 'kind' | 'name' | 'remove' | 'stop'>
  | Pick<ChildInjection, 'kind' | 'name' | 'stop'>;
```

```tsx
import { useInjection } from '@makoojs/react';

export default function Panel() {
  const injection = useInjection();
  return <button type="button" onClick={injection.stop}>关闭</button>;
}
```

- 顶层组件得到 `{ kind, name, stop, remove }`；Each 子注入只有 `{ kind, name, stop }`；按 `kind` 收窄。
- 返回值有意不带 `status` 和 `subscribe()`：组件只在注入已挂载期间渲染，自身状态没有值得订阅的变化。要读所属注入的状态，在组件外读取：顶层组件通过 `core.injection(name)`；Each 子注入不登记在顶层名称下，按名字在父组的 `children` 中找到它的对象，或持有事先取得的引用。
- 引用在一次挂载的正常重渲染间不变且不创建订阅，可以放进 effect 依赖。

### `useAttachedListener()` {#useattachedlistener}

返回附属监听的名称和响应式状态。

```ts
function useAttachedListener(name: string): ReactAttachedListener;

type ReactAttachedListener = {
  readonly name: string;
  readonly status: ListenerStatus;
};
```

```tsx
import { useAttachedListener } from '@makoojs/react';

export default function Panel() {
  const { status: searchStatus } = useAttachedListener('search-submit');
  return <p>搜索框：{searchStatus}</p>;
}
```

- 组件未声明该名字的监听时，或在 Each 子注入内调用时（子注入没有附属监听），抛出 `MAKOO_ATTACHED_LISTENER_NOT_FOUND`（来自 `@makoojs/core`）。
- 状态变化时组件重新渲染。`lastError` 不在此视图中；在组件外或通过注入对象读取。

### `useListener()` {#uselistener}

在同一个 Core 实例中查找独立监听，返回带响应式状态和错误值的对象。

```ts
function useListener(name: string): ReactListener;

type ReactListener = Pick<
  ListenerInjection,
  'kind' | 'name' | 'status' | 'lastError' | 'start' | 'stop' | 'remove'
>;
```

```tsx
import { useListener } from '@makoojs/react';

export default function ShortcutToggle() {
  const shortcut = useListener('shortcut');

  return (
    <button type="button" onClick={() => (shortcut.status === 'idle' ? shortcut.start() : shortcut.stop())}>
      快捷键：{shortcut.status}
    </button>
  );
}
```

- 没有该名字的独立监听时（名字不存在、属于组件或 Each 注入，或只是附属监听）抛出 `MAKOO_INJECTION_NOT_FOUND`。
- 查找在首次调用时执行，之后仅在 `name` 变化时重新查找。监听被移除后，视图继续跟随原登记：调用它的 `start()` 会抛出 `MAKOO_INJECTION_REMOVED`。
- `status` 或 `lastError` 变化时组件重新渲染。
- 命令方法作用于监听本身；在组件内停止它不影响组件。
- 组件卸载只释放订阅；监听继续运行。

## 错误码

`reactErrors` 是 React 适配器的错误表；`ReactErrorCode` 是其错误码的联合类型，`ReactError<C>` 按错误码窄化错误。见[错误](./errors.md#错误表与类型化错误)。

| 错误码 | 抛出时机 |
| --- | --- |
| `MAKOO_REACT_HOOK_OUTSIDE_COMPONENT` | 在 Makoo 挂载的 React 树之外调用 Makoo hooks |

## 类型

```ts
type ReactMountComponent = ComponentType<any>;
type ReactMountProps = Record<string, unknown>;
type ReactMountRoot = Root;
type ReactMountAdapter = MountAdapter<ReactMountComponent, ReactMountProps, ReactMountRoot>;
```

`ReactAttachedListener` 和 `ReactListener` 是 hooks 的返回类型；形状见上文。
