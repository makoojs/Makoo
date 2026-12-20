# 适配器契约

组件适配器把前端框架接入 Core 的挂载与卸载。`@makoojs/vue`、`@makoojs/react`、`@makoojs/preact` 和 `@makoojs/svelte` 各自导出一个适配器对象。用 `makoo()` 构建时会自动给导出的 Vue、React 和 Preact 组件打上适配器标记；Svelte 组件不会被标记，需要传入 `adapter: svelteAdapter`。任何声明都可以显式传入 `adapter`：

```ts
inject({ name: 'panel', injectAt: 'body', adapter: vueAdapter, component: Panel });
```

本页列出适配器必须满足的契约，供阅读源码或接入其他框架时参考。类型从 `@makoojs/core` 导入。

## `MountAdapter`

```ts
interface MountAdapter<TComponent = unknown, TProps = unknown, THandle = unknown> {
  mount(params: AdapterMountParams<TComponent, TProps>): Promise<THandle>;
  unmount(mountHandle: THandle): Promise<void>;
}
```

| 成员 | 说明 |
| --- | --- |
| `mount(params)` | 把组件挂载进 `params.container`，完成后兑现为挂载句柄 |
| `unmount(mountHandle)` | 卸载 `mount()` 兑现出的挂载，拆除完成后兑现 |

Core 只保存挂载句柄而不读取其内容，卸载时原样传回 `unmount()`。

类型参数会流入声明：声明传入 `MountAdapter<TComponent, TProps>` 时，它的 `component` 和 `props` 字段对着 `TComponent` 和 `TProps` 做类型检查。自定义适配器应精确地标注自己的类型，让不匹配的组件在编译期被抓住。

## `AdapterMountParams`

```ts
interface AdapterMountParams<TComponent = unknown, TProps = unknown> {
  component: TComponent;
  injection: ComponentInjection | ChildInjection;
  props: TProps | undefined;
  container: HTMLElement;
  listener(name: string): ListenerInjection;
}
```

| 字段 | 说明 |
| --- | --- |
| `component` | 声明中的 `component` |
| `props` | 声明中的 `props`，未提供时为 `undefined` |
| `container` | Core 为这次挂载创建的组件容器 |
| `injection` | 所属的注入对象：顶层组件就是 `core.injection(name)` 返回的对象；Each 注入下的挂载是 `children` 中对应的子注入对象 |
| `listener(name)` | 在同一实例中查找独立监听，返回它的扁平对象 |

名字不存在、属于组件或 Each 注入、或只是附属监听时，`listener(name)` 抛出 `MAKOO_INJECTION_NOT_FOUND`。

## `MountedInjection`

```ts
type MountedInjection =
  | Pick<ComponentInjection, 'kind' | 'name' | 'remove' | 'stop'>
  | Pick<ChildInjection, 'kind' | 'name' | 'stop'>;
```

组件挂载期间对自己注入有意义的命令：只有控制方法，没有 `status` 和 `subscribe()`。各框架适配器的 `useInjection()` 返回的就是它；见下文[组件侧能力](#组件侧能力)。

## 行为约定

### 挂载

- `mount()` 返回一个 Promise，在框架完成挂载后兑现为挂载句柄。Core 不对这个 Promise 设超时。
- Promise 未落定期间（且这次挂载未因 `stop()`、`remove()`、`dispose()` 或宿主离开而进入拆除），组件保持 `waiting`，Each 子注入保持 `idle`。
- Core 从调用 `mount()` 之前就开始监视挂载目标与组件容器。即使在 `mount()` 尚未落定期间，只要宿主页面移除了目标或容器，或把容器挪出了目标，Core 都会等 `mount()` 落定后执行卸载（若其成功）并按离开处理：对 `inject()`，开启 `reinject` 时重新查找，否则以 `MAKOO_TARGET_DETACHED` 结束本轮；对 `injectEach()`，元素断开则子注入退休，仅容器被移出而元素仍连接时会立即重新匹配。Core 不会复查目标是否仍匹配选择器。
- 在 `mount()` 同步部分（第一个 `await` 之前）调用控制方法（`apply`、`start`、`stop`、`remove`、`dispose`）会抛出 `MAKOO_CALL_INSIDE_SCOPE_CALLBACK`。

### 挂载失败

- 直接以原始错误 reject（或同步抛出）；Core 包装为 `MAKOO_MOUNT_FAILED`，原始值放在 `cause`。
- reject 前，适配器应释放这次尝试中创建的框架资源。
- 如果释放也失败了，或无法确认全部释放，改用 `MAKOO_MOUNT_CLEANUP_FAILED` reject，`cause` 放原始挂载错误，`errors` 放各个释放错误。正规途径是 Core 错误表：

```ts
import { coreErrors } from '@makoojs/core';

throw coreErrors.createRecorded('MAKOO_MOUNT_CLEANUP_FAILED', {
  details: { name: injection.name },
  cause,
  errors: cleanupErrors
});
```

Core 把它视为清理失败。这一轮的 `lastError` 是聚合的 `MAKOO_INJECTION_CLEANUP_FAILED`，它的 `errors` 依次是：

1. `MAKOO_MOUNT_FAILED`（`cause` 取自 `MAKOO_MOUNT_CLEANUP_FAILED` 的 `cause`）
2. 适配器提供的释放错误
3. 之后拆除中产生的错误（如 `MAKOO_CONTAINER_REMOVE_FAILED`）

元素同时获得残留锁：之后的轮次仍然允许启动，但跳过被锁元素；只有新建 Core 实例或刷新页面才能清除锁。

传入的 `errors` 不能为空，至少要有一个错误说明什么资源没能释放或无法确认。空数组等于声明"没有未确认的残留"：这一轮只以普通的 `MAKOO_MOUNT_FAILED` 结束，不产生残留锁。

### 卸载

- `unmount()` 返回一个 Promise。无论它正常兑现、reject 还是同步抛错，Core 之后都会尝试移除组件容器。
- Promise 未落定期间，组件在离开拆除（宿主离开或附属监听失败上报）时为 `waiting`，在自身结束（`stop()`、`remove()`、`dispose()`）时为 `stopping`；Each 子注入始终为 `stopping`。
- reject 或同步抛错会包装为 `MAKOO_UNMOUNT_FAILED`，计为清理失败。
- 在 `unmount()` 同步部分（第一个 `await` 之前）调用控制方法会抛出 `MAKOO_CALL_INSIDE_SCOPE_CALLBACK`。

### 组件侧能力

`injection` 和 `listener` 如何递给组件由适配器决定。内置适配器各自使用框架的上下文机制（[Vue](./vue.md#组合式函数) 用 `provide`，[React](./react.md#hooks) 和 [Preact](./preact.md#hooks) 用 Context，[Svelte](./svelte.md#hooks) 通过 `mount()` 的 `context` 选项传入并由 `getContext` 读取），只向组件公开 `MountedInjection` 子集，并把监听状态变成响应式。组件卸载时，适配器应释放组件内创建的状态订阅。

## 自定义错误表

适配器可以用与各包相同的工厂定义自己的类型化错误码：

```ts
import { defineMakooErrors, type MakooErrorTable } from '@makoojs/core';

const myErrorTable = {
  MAKOO_MY_MOUNT_UNCONFIRMED: {
    category: 'cleanup',
    aggregate: true,
    message: () => 'Cannot confirm cleanup after mount failed'
  }
} satisfies MakooErrorTable;

export const myErrors = defineMakooErrors(myErrorTable);
```

三个构造器的输入都是单对象，`details`、`cause`、`errors` 并列，没有位置参数：`create('CODE', { details: { name }, cause })`。`defineMakooErrors()` 返回三个构造器：`create` 覆盖所有错误码；`createThrowable` 类型上只接受 `configuration`/`control` 码，`createRecorded` 只接受 `execution`/`cleanup` 码。它们在编译期限定每个构造器接受哪些分类，而不限定创建出的错误实际用在哪里——上面的挂载失败契约本身就是抛出 recorded `cleanup` 错误的例子。这样创建的错误在 `code` 之外带有 `category`、`details` 和可选的 `errors`；行必须声明 `aggregate: true`，其构造器才能在编译期接受 `errors`。见[错误](./errors.md)。
