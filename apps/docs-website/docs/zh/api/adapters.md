# 适配器契约

组件适配器把前端框架接入 Core 的挂载与卸载。`@makoojs/vue` 和 `@makoojs/react` 各自导出一个适配器对象，在声明中传入：

```ts
inject({ name: 'panel', injectAt: 'body', adapter: vueAdapter, component: Panel });
```

本页列出适配器必须满足的契约，供阅读源码或接入其他框架时参考。类型从 `@makoojs/core` 导入。

## `MountAdapter`

```ts
interface MountAdapter<TComponent = unknown, TProps = unknown, THandle = unknown> {
  mount(params: AdapterMountParams<TComponent, TProps>): THandle;
  unmount(mountHandle: THandle): void;
}
```

| 成员 | 说明 |
| --- | --- |
| `mount(params)` | 同步地把组件挂载进 `params.container`，返回挂载句柄 |
| `unmount(mountHandle)` | 同步地卸载 `mount()` 创建的挂载 |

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

组件挂载期间对自己注入有意义的命令：只有控制方法，没有 `status` 和 `subscribe()`。Vue 和 React 的 `useInjection()` 返回的就是它；见下文[组件侧能力](#组件侧能力)。

## 行为约定

### 挂载

- 只要 `mount()` 不抛错，Core 就不把这次适配器调用本身视为挂载失败，也不等待框架首次渲染或 effect 完成。
- `mount()` 返回后，Core 检查三件事：挂载目标仍连接、组件容器仍连接、容器仍在目标内。任何一项不成立——因为宿主页面移除或移动了它们——这次挂载就被视为立即离开：有 `reinject` 时重新开始查找，否则这一轮以 `MAKOO_TARGET_DETACHED` 结束。Core 不会复查目标是否仍匹配选择器。

### 挂载失败

- 直接抛出原始错误；Core 包装为 `MAKOO_MOUNT_FAILED`，原始值放在 `cause`。
- 抛出前，适配器应释放这次尝试中创建的框架资源。
- 如果释放也失败了，或无法确认全部释放，改抛 `MAKOO_MOUNT_CLEANUP_FAILED`，`cause` 放原始挂载错误，`errors` 放各个释放错误。正规途径是 Core 错误表：

```ts
import { coreErrors } from '@makoojs/core';

throw coreErrors.createRecorded('MAKOO_MOUNT_CLEANUP_FAILED', {
  details: { name: injection.name },
  cause,
  errors: cleanupErrors
});
```

Core 把它视为清理失败。这一轮的 `lastError` 是聚合的 `MAKOO_INJECTION_CLEANUP_FAILED`，它的 `errors` 依次是：

1. `MAKOO_MOUNT_FAILED`（`cause` 为原始挂载错误）
2. 适配器提供的释放错误
3. 之后拆除中产生的错误（如 `MAKOO_CONTAINER_REMOVE_FAILED`）

元素同时获得残留锁：之后的轮次仍然允许启动，但跳过被锁元素；只有新建 Core 实例或刷新页面才能清除锁。

传入的 `errors` 不能为空，至少要有一个错误说明什么资源没能释放或无法确认。空数组等于声明"没有未确认的残留"：这一轮只以普通的 `MAKOO_MOUNT_FAILED` 结束，不产生残留锁。

### 卸载

- `unmount()` 同步执行。无论它正常返回还是抛错，Core 之后都会尝试移除组件容器。
- 抛错时 Core 包装为 `MAKOO_UNMOUNT_FAILED`，计为清理失败。

### 组件侧能力

`injection` 和 `listener` 如何递给组件由适配器决定。Vue 适配器通过 `provide` 递给它的[组合式函数](./vue.md#组合式函数)，React 适配器通过 Context 递给它的 [hooks](./react.md#hooks)。两者都只向组件公开 `MountedInjection` 子集，并把监听状态变成响应式。组件卸载时，适配器应释放组件内创建的状态订阅。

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
