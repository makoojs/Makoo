# Core Instance

The APIs on this page are imported from `@makoojs/core`.

## `createMakoo()`

Creates a Core instance. Each instance has its own injection namespace, DOM observation, and residue locks; same-named injections in different instances are unrelated.

```ts
function createMakoo(): MakooRuntime;
```

Takes no arguments. Component and listener declarations are handed to the instance through [`apply()`](#apply); the adapter a component uses is chosen inside the declaration itself.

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

Accepts a batch of declarations, and after validation registers them and starts them immediately.

```ts
core.apply([
  inject({ name: 'panel', injectAt: 'body', component: Panel }),
  listen({ name: 'escape', listenAt: 'body', type: 'keydown', callback: onKeydown })
]);
```

Order of execution:

1. Validate the batch: it must be non-empty; then each entry is checked in array order — the `kind` must be known, `injectAt` and `listenAt` must be valid CSS selectors, and attached listeners must follow the rules (no duplicate names within the same component, no `reinject`); after every entry passes, no name may conflict with another item in the batch or an existing injection in the instance.
2. If any item fails, an error is thrown synchronously, and nothing in the batch is registered or started.
3. If all pass, each item is registered, at which point `injection()` / `listener()` can find them; they are then started in array order.

| Situation | Error code |
| --- | --- |
| The batch is empty, an entry has an unknown `kind`, a selector is invalid, or an attached listener sets `reinject` | `MAKOO_DECLARATION_INVALID` |
| A name duplicates another item in the batch or an existing injection in the instance, or two attached listeners of the same component share a name | `MAKOO_INJECTION_NAME_CONFLICT` |
| The instance has been disposed | `MAKOO_INSTANCE_DISPOSED` |
| Called synchronously inside a mount, unmount, or cleanup | `MAKOO_CALL_INSIDE_SCOPE_CALLBACK` |

`apply()` has no return value. After registration, get injection objects by name; you can call `apply()` multiple times to add declarations. Problems after starting, such as wait timeouts and mount failures, are not thrown from `apply()` but written to the corresponding injection's `lastError`; see [Error Categories and Handling](../docs/errors.md).

A removed injection's name is free immediately, even while its teardown is still settling: a same-named replacement can be applied right away and stays `idle` until the previous teardown finishes.

### `injection()`

Gets a component or an Each Injection by name. The returned object is flat: control methods, status fields, and `subscribe()` all live on it directly; use `kind` to tell which one it is. For the full shape and semantics, see [Injection Objects, Commands, and Status](./status.md).

```ts
const panel = core.injection('panel');
panel.stop();
panel.start();
console.log(panel.status, panel.lastError);
```

Members that only exist on one kind, such as a component's `attachedListeners` or an Each Injection's `children`, are available after narrowing by `kind`:

```ts
const badges = core.injection('badges');
if (badges.kind === 'component-each') {
  for (const child of badges.children) {
    console.log(child.name, child.status); // 'badges#0' 'mounted'
  }
}
```

`children` lists the mounted Child Injections in document order of their elements, followed by failed Child Injections (unsorted), each kept until a scan observes its element disconnected or the group stops. Each read returns a new array; the entries are the same objects across reads. A Child has `kind: 'component-child'`, only `stop()` and `subscribe()` as methods, and its `name` is a display name like `badges#0`, not a name that `injection()` can look up.

Throws `MAKOO_INJECTION_NOT_FOUND` if the name doesn't exist or belongs to a standalone listener. Repeated calls for the same registration return the same object. The object is bound to the particular registration it was obtained for: after that injection is removed, the old object doesn't act on a same-named injection registered later.

### `listener()`

Gets a standalone listener by name; the same flat shape as above.

```ts
const clicks = core.listener('page-click');
clicks.stop();
console.log(clicks.status); // 'idle' | 'waiting' | 'bound' | 'stopping' | 'failed'
```

Throws `MAKOO_INJECTION_NOT_FOUND` if the name doesn't exist or belongs to a component or an Each Injection. Like `injection()`, the returned object is bound to the particular registration it was obtained for.

### `observe()`

Subscribes to instance-level [observation notices](./status.md#instance-observation) and returns an unsubscribe function.

```ts
const stopObserving = core.observe((notice) => {
  if (notice.type === 'diagnostic') console.warn(notice.name, notice.error);
});
```

- Notices are emitted after the fact they report has been committed.
- When a callback throws, `MAKOO_INSTANCE_OBSERVER_FAILED` is printed and reported as a `diagnostic`, and other callbacks are notified as usual. One exception: a callback that throws while handling a `diagnostic` notice is only printed, to avoid recursion.
- Calling it after the instance has been disposed throws `MAKOO_INSTANCE_DISPOSED`; all subscriptions are cleared once disposal completes.
- This method isn't available inside components. To follow a single injection's status changes, use the injection object's `subscribe()`.

### `dispose()`

Destroys the whole instance: stops and removes all injections, after which the instance no longer accepts new declarations or subscriptions.

```ts
core.dispose();
```

- `dispose()` returns `void` and starts removing every injection in registration order; if one fails to clean up, the rest are still cleaned up.
- The instance is closed immediately on call. `injection-removed` notices are emitted in the order teardowns settle.
- After every removal settles — including injections removed earlier that were still unmounting — an `instance-disposed` notice is emitted and all observation subscriptions are cleared. If any removal ends in failure during this disposal (such as a cleanup failure or an in-flight mount rejecting), the notice carries an aggregate `MAKOO_INSTANCE_CLEANUP_FAILED` in its `error` field, and the error is printed to the console. Failures that had already settled before `dispose()` was called are consumed by removal and don't enter the aggregate.
- Calling `dispose()` synchronously inside a mount, unmount, or cleanup throws `MAKOO_CALL_INSIDE_SCOPE_CALLBACK`. Repeated calls once disposed do nothing.
- Afterwards, `apply()`, `injection()`, `listener()`, and `observe()` throw `MAKOO_INSTANCE_DISPOSED`. Calling `start()` on an injection object obtained earlier throws `MAKOO_INSTANCE_DISPOSED` too, even for injections that disposal itself removed.

You usually don't need to call `dispose()`: when the page reloads or navigates away, the old page ends together with the instance. For when you do need it, see [Hot Updates](../docs/hmr.md).
