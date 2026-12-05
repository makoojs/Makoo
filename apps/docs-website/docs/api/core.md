# Core API

`@makoojs/core` runs in the browser: it creates Core instances, declares components and listeners, reads status, and handles errors. If this is your first time, complete the [Quick Start](../docs/getting-started.md) first.

## Export Index

### Functions

| Export | Purpose | Reference |
| --- | --- | --- |
| `createMakoo()` | Create a Core instance | [Core Instance](./instance.md#createmakoo) |
| `inject()` | Declare a component | [Declarations](./declarations.md#inject) |
| `injectEach()` | Declare an Each Injection: one component on every matching element | [Declarations](./declarations.md#injecteach) |
| `listen()` | Declare a host listener | [Declarations](./declarations.md#listen) |
| `isMakooError()` | Check whether a value is a Makoo error | [Errors](./errors.md#ismakooerror) |
| `defineMakooErrors()` | Define a typed error table for a package or adapter | [Adapter Contract](./adapters.md#custom-error-tables) |

### Classes and Constants

| Export | Purpose | Reference |
| --- | --- | --- |
| `MakooError` | Errors thrown or reported by Makoo | [Errors](./errors.md#makooerror) |
| `coreErrors` | The core error table | [Errors](./errors.md#error-tables-and-typed-errors) |

### Types

| Type | Reference |
| --- | --- |
| `MakooRuntime` | [Core Instance](./instance.md#makooruntime) |
| `ComponentInjection`, `ComponentEachInjection`, `ChildInjection`, `ListenerInjection`, `Injection` | [Injection Objects](./status.md#injection-object-shapes) |
| `ComponentInput`, `ComponentDeclaration` | [Declarations](./declarations.md#componentinput) |
| `ComponentEachInput`, `ComponentEachDeclaration` | [Declarations](./declarations.md#componenteachinput) |
| `ListenerInput`, `ListenerDeclaration` | [Declarations](./declarations.md#listenerinput) |
| `InjectionDeclaration` | [Declarations](./declarations.md#injectiondeclaration) |
| `ComponentStatus`, `ComponentEachStatus`, `ChildStatus`, `ListenerStatus` | [Status Values](./status.md#status-values) |
| `ListenerView` | [Attached Listeners](./status.md#attached-listeners) |
| `ObservationNotice`, `ObservationHandler` | [Instance Observation](./status.md#instance-observation) |
| `MountAdapter`, `AdapterMountParams`, `MountedInjection` | [Adapter Contract](./adapters.md) |
| `ErrorCategory`, `CoreError`, `CoreErrorCode`, `MakooErrorsFor`, `MakooErrorTable` | [Errors](./errors.md#error-tables-and-typed-errors) |

## Minimal Example

```ts
import { createMakoo, inject } from '@makoojs/core';
import { vueAdapter } from '@makoojs/vue';
import Panel from './Panel.vue';

const core = createMakoo();
core.apply([
  inject({ name: 'panel', injectAt: 'body', adapter: vueAdapter, component: Panel })
]);
```

For the APIs used inside Vue and React components, see [Vue](./vue.md) and [React](./react.md).
