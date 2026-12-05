# Core API

`@makoojs/core` 在浏览器中运行：创建 Core 实例、声明组件与监听、读取状态和处理错误。第一次使用请先完成[快速开始](../docs/getting-started.md)。

## 导出索引

### 函数

| 导出 | 用途 | 参考 |
| --- | --- | --- |
| `createMakoo()` | 创建 Core 实例 | [Core 实例](./instance.md#createmakoo) |
| `inject()` | 声明组件 | [声明](./declarations.md#inject) |
| `injectEach()` | 声明 Each 注入：在每个匹配元素上挂载同一个组件 | [声明](./declarations.md#injecteach) |
| `listen()` | 声明宿主监听 | [声明](./declarations.md#listen) |
| `isMakooError()` | 检查一个值是否为 Makoo 错误 | [错误](./errors.md#ismakooerror) |
| `defineMakooErrors()` | 为包或适配器定义类型化错误表 | [适配器契约](./adapters.md#自定义错误表) |

### 类与常量

| 导出 | 用途 | 参考 |
| --- | --- | --- |
| `MakooError` | Makoo 抛出或报告的错误 | [错误](./errors.md#makooerror) |
| `coreErrors` | Core 错误表 | [错误](./errors.md#错误表与类型化错误) |

### 类型

| 类型 | 参考 |
| --- | --- |
| `MakooRuntime` | [Core 实例](./instance.md#makooruntime) |
| `ComponentInjection`、`ComponentEachInjection`、`ChildInjection`、`ListenerInjection`、`Injection` | [注入对象](./status.md#注入对象的形状) |
| `ComponentInput`、`ComponentDeclaration` | [声明](./declarations.md#componentinput) |
| `ComponentEachInput`、`ComponentEachDeclaration` | [声明](./declarations.md#componenteachinput) |
| `ListenerInput`、`ListenerDeclaration` | [声明](./declarations.md#listenerinput) |
| `InjectionDeclaration` | [声明](./declarations.md#injectiondeclaration) |
| `ComponentStatus`、`ComponentEachStatus`、`ChildStatus`、`ListenerStatus` | [状态值](./status.md#状态值) |
| `ListenerView` | [附属监听](./status.md#附属监听) |
| `ObservationNotice`、`ObservationHandler` | [实例观察](./status.md#实例观察) |
| `MountAdapter`、`AdapterMountParams`、`MountedInjection` | [适配器契约](./adapters.md) |
| `ErrorCategory`、`CoreError`、`CoreErrorCode`、`MakooErrorsFor`、`MakooErrorTable` | [错误](./errors.md#错误表与类型化错误) |

## 最小示例

```ts
import { createMakoo, inject } from '@makoojs/core';
import { vueAdapter } from '@makoojs/vue';
import Panel from './Panel.vue';

const core = createMakoo();
core.apply([
  inject({ name: 'panel', injectAt: 'body', adapter: vueAdapter, component: Panel })
]);
```

在 Vue 和 React 组件内使用的 API 见 [Vue](./vue.md) 和 [React](./react.md)。
