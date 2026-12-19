# Declarations

The APIs on this page are imported from `@makoojs/core`. `inject()`, `injectEach()`, and `listen()` create declaration objects without accessing the DOM, registering, or starting anything. `inject()` and `injectEach()` resolve `adapter` immediately when called; remaining validation and startup happen when declarations are passed to [`core.apply()`](./instance.md#apply).

## `inject()`

Declares a component: mounts a framework component into an element of the host page.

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

| Field | Type | Default | Description |
| --- | --- | --- | --- |
| `name` | `string` | Required | Injection name, unique among the top-level injections of the same Core instance |
| `injectAt` | `string` | Required | CSS selector of the mount target |
| `adapter` | `MountAdapter<TComponent, TProps>` | Build-time tag from `makoo()` | Adapter object that mounts the component (such as `vueAdapter` or `reactAdapter`); pass explicitly to override detection or when `makoo()` cannot tag the component |
| `component` | `TComponent` | Required | The framework component to mount |
| `props` | `TProps` | `undefined` | Props passed as-is to the root component |
| `timeout` | `number` | `15000` | Wait budget for each search for the mount target, in milliseconds |
| `reinject` | `boolean` | `false` | Whether to search and mount again after the mount target or component container becomes invalid; also determines whether attached listeners can recover |
| `listeners` | Array of `listen()` declarations | `[]` | Attached listeners, started and stopped with each mount of the component |

When `adapter` is omitted, `inject()` reads the tag written by `makoo()` at build time. If neither an explicit `adapter` nor a resolved tag is present, `inject()` throws `MAKOO_ADAPTER_UNRESOLVED` immediately. When `adapter` is passed explicitly, `TComponent` and `TProps` are inferred from it so `component` and `props` are type-checked against that adapter:

```ts
import { inject } from '@makoojs/core';
import { vueAdapter } from '@makoojs/vue';
import Toolbar from './Toolbar.vue';

const toolbar = inject({ name: 'toolbar', injectAt: '#header', adapter: vueAdapter, component: Toolbar });
```

### Field Constraints

- `injectAt` must be a valid CSS selector; `apply()` throws `MAKOO_DECLARATION_INVALID` when it is not.
- Attached listener names are unique within the owning component and may match top-level injection names.
- Attached listeners can't set `reinject`; they use the component's `reinject`.

When an attached listener sets `reinject`, `apply()` throws `MAKOO_DECLARATION_INVALID`; duplicate attached listener names throw `MAKOO_INJECTION_NAME_CONFLICT`.

### Mount Position

Core uses the first matching element that isn't skipped (for example by a residue lock) as the mount target, appends a `div` at its end as the component container, and mounts the component in that container. When the component stops, Core unmounts the component and removes the container, without touching the mount target's original content.

The target or container "becoming invalid" — what `reinject` reacts to — means the target disconnected, or the container was removed or moved out of the target. An element that stays connected but stops matching the selector does not count as invalid: matching is evaluated when searching, not re-checked continuously.

Makoo doesn't copy or freeze `props`. Vue shallow-copies root props, so for the component to see outside changes, pass a `reactive()` or `ref()` as a property of `props`, for example `props: { state }`.

## `injectEach()`

Declares an Each Injection: mounts the same framework component on every element matching `injectAt`, including elements that match later.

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

| Field | Type | Default | Description |
| --- | --- | --- | --- |
| `name` | `string` | Required | Injection name, unique among the top-level injections of the same Core instance |
| `injectAt` | `string` | Required | CSS selector; every matching element gets its own Child Injection |
| `adapter` | `MountAdapter<TComponent, TProps>` | Build-time tag from `makoo()` | Adapter object that mounts the component; pass explicitly to override detection or when `makoo()` cannot tag the component |
| `component` | `TComponent` | Required | The framework component to mount on each element |
| `props` | `TProps` | `undefined` | Props passed as-is to every mounted component; all of them receive the same object |

`injectEach()` has no `timeout`, `reinject`, or `listeners`. Like `inject()`, it resolves `adapter` immediately (throwing `MAKOO_ADAPTER_UNRESOLVED` on failure), and an explicit `adapter` drives the type checking of `component` and `props`.

### Matching and Mounting

- On start, every current match is mounted in document order. While running, elements that start matching later are mounted too, until the Each Injection is stopped or removed.
- There is no wait timeout: when nothing matches, the status stays `collecting` instead of failing.
- Each element gets its own component container at its end, exactly like `inject()`. An element is mounted at most once at a time.
- What happens after a Child ends depends on how it ended: after a clean leave the element can match again immediately; after an execution failure the element is not retried while it stays on the page, but becomes eligible again when it leaves the page or when the group restarts; after a cleanup failure the element carries a residue lock and stays skipped until the page reloads; after `stop()` the element is skipped until the group restarts. See [Injection Lifecycle](../docs/lifecycle.md#each-injections-and-child-injections).
- While the group keeps running, a Child Injection's failure doesn't affect the Each Injection or other Children. The exception: when the group itself is stopped or removed, Child cleanup errors aggregate into it.

To control the Children, see [`injection()`](./instance.md#injection) and [Each Children](./status.md#each-children).

## `listen()`

Declares a host listener: binds a native event on an element of the host page.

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

Putting the return value directly into `apply()` makes it a standalone listener; putting it into `inject()`'s `listeners` makes it an attached listener.

### `ListenerInput` {#listenerinput}

| Field | Type | Default | Description |
| --- | --- | --- | --- |
| `name` | `string` | Required | Injection name; attached listeners only need to be unique within the owning component |
| `listenAt` | `string` | Required | CSS selector of the listener target |
| `type` | `string` | Required | Event type, such as `'click'` |
| `callback` | `(this: Element, event: Event) => unknown` | Required | Event handler |
| `capture` | `boolean` | `false` | Whether to fire in the capture phase |
| `timeout` | `number` | `15000` | Wait budget for each search for the listener target, in milliseconds |
| `reinject` | `boolean` | `false` | Whether to search and bind again after the listener target becomes invalid; only standalone listeners can set it |

`listenAt` must be a valid CSS selector, checked at `apply()` time like `injectAt`.

### Event Handler

- The listener is bound to the first matching element that isn't skipped (for example by a residue lock). `this` is that element, and `event` is the native event object.
- When the callback throws synchronously or returns a rejected Promise, Core prints a `MAKOO_LISTENER_CALLBACK_FAILED` error and emits a `diagnostic` notice; the listener stays bound, and neither `status` nor `lastError` changes.
- The listener target can only be read through `this` when the callback is a regular `function`; with arrow functions, use `event.currentTarget`.

## Declaration Types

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

The element type of the array accepted by `apply()`:

```ts
type InjectionDeclaration =
  | ListenerDeclaration
  | ComponentDeclaration
  | ComponentEachDeclaration;
```

Don't mutate a declaration after applying it: registrations hold the same object, and later rounds read it again, so mutation can affect future restarts. To change selectors, timeouts, or other settings, `remove()` first and then `apply()` the new declaration.
