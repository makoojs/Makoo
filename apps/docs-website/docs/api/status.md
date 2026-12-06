# Injection Objects, Commands, and Status

Every injection object is flat: control methods (`start`, `stop`, `remove`), status fields (`status`, `lastError`), and `subscribe()` all live on the same object. Outside components, a component or Each Injection is looked up with [`core.injection(name)`](./instance.md#injection) and a standalone listener with [`core.listener(name)`](./instance.md#listener). Inside components, control methods and listener status are available through the [Vue](./vue.md) or [React](./react.md) APIs.

Injection objects are frozen. Their getters always report current values, so reading a property twice may give different results after the page or the injection changes.

## Injection Object Shapes

```ts
type ComponentInjection = {
  readonly kind: 'component';
  readonly name: string;
  readonly status: ComponentStatus;
  readonly lastError: MakooError | undefined;
  readonly attachedListeners: Readonly<Record<string, ListenerView | undefined>>;
  start(): void;
  stop(): void;
  remove(): void;
  subscribe(fn: () => void): () => void;
};

type ComponentEachInjection = {
  readonly kind: 'component-each';
  readonly name: string;
  readonly status: ComponentEachStatus;
  readonly lastError: MakooError | undefined;
  readonly children: readonly ChildInjection[];
  start(): void;
  stop(): void;
  remove(): void;
  subscribe(fn: () => void): () => void;
};

type ChildInjection = {
  readonly kind: 'component-child';
  readonly name: string;
  readonly status: ChildStatus;
  readonly lastError: MakooError | undefined;
  stop(): void;
  subscribe(fn: () => void): () => void;
};

type ListenerInjection = {
  readonly kind: 'listener';
  readonly name: string;
  readonly status: ListenerStatus;
  readonly lastError: MakooError | undefined;
  start(): void;
  stop(): void;
  remove(): void;
  subscribe(fn: () => void): () => void;
};

type Injection = ComponentInjection | ComponentEachInjection | ListenerInjection;
```

The object is bound to the particular registration it was obtained for. After that injection is removed and a new one is applied under the same name, the old object still refers to the old injection; look it up again to control the new one.

## Control Methods

`start()`, `stop()`, and `remove()` return `void`. They never throw run results at you: outcomes are written to `status` and `lastError`, and failures are also printed to the console.

This section describes the commands of a top-level injection. A Child Injection has only `stop()`, with simpler semantics; see [Each Children](#each-children).

### `start()`

Requests that this injection run. When a new round actually begins, the previous `lastError` is cleared.

- Calling it on a running injection has no effect. "Running" covers every live round, including a component still `waiting` for its target and an Each Injection `collecting` with zero matches.
- Calling it while the round is mid setup or cleanup defers the request: the start runs when the current operation settles. The deferred start is discarded if the injection is already running by then, if the round ends with an execution or cleanup failure, if the injection is removed meanwhile, or if `stop()` is called before it runs.
- After an execution failure, `start()` begins a new round. After a cleanup failure, `start()` is still allowed, but elements carrying a residue lock are skipped; see [Injection Lifecycle](../docs/lifecycle.md#why-cleanup-failure-locks-an-element).

| Situation | Error code |
| --- | --- |
| The injection has been removed | `MAKOO_INJECTION_REMOVED` |
| The owning Core instance has been disposed | `MAKOO_INSTANCE_DISPOSED` |

### `stop()`

Ends the current round and cleans up its resources, keeping the registration. You can call `start()` again afterwards.

- The stop intent takes effect immediately: pending target searches are cancelled.
- A component round stops its attached listeners first, then unmounts the framework component and removes the component container, in that order. An Each Injection stops collecting, then ends every Child still running.
- Calling it on a round that already ended consumes the outcome: a `failed` status becomes `idle`, while `lastError` is kept. Calling it on an `idle` injection does nothing.
- If cleanup is already in progress, `stop()` does not change that cleanup's result.
- Calling it on a removed injection does not throw; since removal already ended the round, there is normally nothing left to stop.
- Cleanup failures are not thrown. They are written to `lastError` as `MAKOO_INJECTION_CLEANUP_FAILED`, the status becomes `failed`, and the affected elements receive a residue lock.

### `remove()`

Ends the round and unregisters the injection, freeing the name for a later `apply()`.

- The injection is marked as removed immediately, and unregistered from the instance when the current outermost call ends. Teardown of a live round runs synchronously inside the call, so cleanup has already executed when `remove()` returns; cleanup failures are recorded, not thrown.
- `remove()` is idempotent: repeated calls do nothing.
- Like `stop()`, `remove()` consumes a settled outcome: a previously `failed` injection reads as `idle` afterwards, keeping its `lastError`.
- The name is free as soon as `remove()` is called, so a same-named replacement can be applied inside the same outermost call.
- After unregistration, the Core instance emits an `injection-removed` notice.
- After removal, this object belongs to the old injection forever: `start()` throws `MAKOO_INJECTION_REMOVED`, and `stop()` does nothing.
- A removed injection keeps its residue locks on the instance. Applying a new injection under the same name inherits them.

## Reading Status

| Member | Description |
| --- | --- |
| `status` | The current status string; see [Status Values](#status-values) |
| `lastError` | The error of the most recent failed round, kept until the next round actually starts |
| `subscribe(fn)` | Subscribes to status changes; returns an unsubscribe function |

```ts
const panel = core.injection('panel');
const unsubscribe = panel.subscribe(() => {
  console.log(panel.status, panel.lastError);
});
```

`subscribe()` follows these rules:

- The callback receives no arguments; read the current values from the injection object inside it.
- `subscribe()` does not invoke the callback with the current values; a subscriber is first notified at the next change.
- Subscribers are notified only when `(status, lastError)` changes since the last delivery.
- Notifications are sent synchronously before the outermost call (for example `start()`, `stop()`, or `apply()`) returns, after that call's changes have completed. Multiple changes in the same call are coalesced into one notification, so subscribers may skip transient values.
- When an injection is removed, subscribers receive a final notification before that call returns only if `(status, lastError)` changed. There are no further notifications afterwards.
- An Each Injection's `subscribe()` reports only its own `status` and `lastError`; changes to `children` do not trigger a notification. Subscribe to individual Child Injections for their outcomes.
- When a subscriber throws, Core prints `MAKOO_STATE_SUBSCRIBER_FAILED`, emits a `diagnostic` notice, and notifies the other subscribers as usual.

## Status Values

### `ComponentStatus` {#componentstatus}

```ts
type ComponentStatus = 'idle' | 'waiting' | 'mounted' | 'failed';
```

| Status | Meaning |
| --- | --- |
| `idle` | Not running: not started yet or stopped |
| `waiting` | Looking for the mount target or mounting into it; also the status while `reinject` searches again |
| `mounted` | The mount setup completed: the adapter's mount call returned, the attached listeners were started, and the mount is still live |
| `failed` | The last round ended in an execution or cleanup failure; see `lastError` |

A removed injection reads `idle` if its round ended cleanly, but `failed` if its cleanup failed; removal doesn't hide a failure. `mounted` does not mean the framework finished its first render, nor that attached listeners are bound; an attached listener can still be `waiting` while the component is `mounted`.

### `ComponentEachStatus` {#componenteachstatus}

```ts
type ComponentEachStatus = 'idle' | 'collecting' | 'failed';
```

| Status | Meaning |
| --- | --- |
| `idle` | Not running: not started yet or stopped |
| `collecting` | Running: Children are mounted on current matches and new matches are collected as they appear; stays here even when nothing matches |
| `failed` | A group-level failure; see `lastError` |

Children stopping or failing does not change the Each Injection's status. The one exception: when the Each Injection itself is stopped or removed, Child cleanup errors aggregate into it, ending it as `failed` with `MAKOO_INJECTION_CLEANUP_FAILED`.

### `ChildStatus` {#childstatus}

```ts
type ChildStatus = 'idle' | 'mounted' | 'failed';
```

| Status | Meaning |
| --- | --- |
| `idle` | Ended without failure: stopped, or its appearance left cleanly — the element disconnected, or the host page removed the component container or moved it out of the mount target |
| `mounted` | Mounted on its element |
| `failed` | Mounting or cleanup failed |

A Child listed in `children` is always `mounted`; `idle` and `failed` are observed by holding the Child object after it retires, or in a `subscribe()` callback. A Child has no `waiting` phase visible outside the adapter: it enters `children` only after its mount completed.

### `ListenerStatus` {#listenerstatus}

```ts
type ListenerStatus = 'idle' | 'waiting' | 'bound' | 'failed';
```

| Status | Meaning |
| --- | --- |
| `idle` | Not running: not started yet or stopped |
| `waiting` | Looking for the listener target; also the status while `reinject` searches again |
| `bound` | The event listener is attached to the target |
| `failed` | Wait timeout, bind failure, target left without recovery, or cleanup failure |

Host events firing do not change the listener status, and errors thrown by the event handler are reported as diagnostics without touching `status` or `lastError`.

## Attached Listeners

A component exposes its attached listeners through `attachedListeners`, a frozen record keyed by listener name:

```ts
type ListenerView = {
  readonly status: ListenerStatus;
  readonly lastError: MakooError | undefined;
  subscribe(fn: () => void): () => void;
};
```

```ts
const panel = core.injection('panel');
if (panel.kind === 'component') {
  const submit = panel.attachedListeners['search-submit'];
  if (submit) console.log(submit.status);
}
```

- The record is fixed at registration time. Reading a name that was not declared gives `undefined` rather than throwing.
- A `ListenerView` is read-only except for `subscribe()`: an attached listener has no commands of its own. It starts after each mount of the component and stops when that mount ends, so with `reinject` it starts again on every new target; while the component is still `waiting` for its first target, its attached listeners haven't started searching either.
- An attached listener failure propagates upward: the component's round ends as `failed` with `MAKOO_ATTACHED_LISTENER_FAILED`, or with `MAKOO_INJECTION_CLEANUP_FAILED` when only the listener's cleanup failed.

## Each Children

An Each Injection exposes its live Child Injections through `children`, in document order of their elements. Each read returns a new array; the entries are the same objects across reads.

```ts
const badges = core.injection('badges');
if (badges.kind === 'component-each') {
  for (const child of badges.children) {
    console.log(child.name, child.status);
  }
  badges.children[0]?.stop();
}
```

- Child names use the format `groupName#sequence`, for example `badges#0`; the sequence starts at 0, increases, and is never reused. The name is a display name, not a lookup key for `injection()`.
- A Child has only `stop()` and `subscribe()`. It runs once: there is no `start()` because the group mounts Children by itself, and no `remove()` because it is not registered under a top-level name.
- A Child that ends retires from `children`: it leaves cleanly (`idle`), fails (`failed`), or is stopped. The object stays readable if you hold a reference, and its subscribers receive a final notification.
- Retirement rules differ by cause; see [Injection Lifecycle](../docs/lifecycle.md#each-injections-and-child-injections). In short:
  - After a clean leave, the element can match again immediately, producing a new Child.
  - After an execution failure, the element is not retried while it stays on the page during the same group run; it becomes eligible again when it leaves the page or when the group restarts.
  - After a cleanup failure, the element additionally receives a residue lock: it stays skipped even across group restarts and same-name re-applications, until the page reloads.
  - After `stop()`, the element is skipped for the rest of the group run even if it leaves and returns; it can match again once the group restarts.

## Instance Observation

The callback of [`core.observe()`](./instance.md#observe) receives observation notices:

```ts
type ObservationNotice =
  | {
      type: 'injection-removed';
      name: string;
      injection: ComponentInjection | ComponentEachInjection | ListenerInjection;
    }
  | { type: 'instance-disposed'; error?: MakooError }
  | { type: 'diagnostic'; name?: string; child?: string; error: MakooError };

type ObservationHandler = (notice: ObservationNotice) => void;
```

| Notice | When it is emitted |
| --- | --- |
| `injection-removed` | A top-level injection left the instance registry; `injection` is the injection object that left |
| `instance-disposed` | `dispose()` has processed all injections; emitted once per instance. `error` is the aggregate `MAKOO_INSTANCE_CLEANUP_FAILED` when one or more removals produced cleanup failures during this disposal |
| `diagnostic` | A failure reported outside the caller's control flow: a throwing status subscriber or event handler, a Child Injection that failed on its own, or a throwing observer callback (one that throws while handling a `diagnostic` notice is only printed, to avoid recursion) |

For a `diagnostic` notice, `name` is the owning top-level injection (omitted when no injection owns the failure, such as an observer callback error), and `child` names the Child Injection when the failure belongs to one.

Status changes of individual injections don't appear in instance observation; use their `subscribe()`.
