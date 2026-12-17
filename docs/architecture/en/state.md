# State Model and Transitions

## Derivation Rules and Error Semantics

Status is never stored separately; every read derives it from the Scope:

1. **Scope is live** (`!isEnded`): returns the active status (`mounted`, `bound`, or `collecting`) when at least one started Appearance exists (or, for a bound Child, its own Appearance Scope has `isStarted`); otherwise returns the waiting status (`waiting` for Components and listeners, `collecting` for Each Injections, `idle` for a Child while mounting).
2. **Scope is ending** (`isEnded && !outcome`): returns `stopping` while teardown is in progress.
3. **Scope is sealed or not started**: returns `failed` if the outcome contains an error or cleanup errors; otherwise returns `idle`.

How controls interact with `lastError` and asynchronous teardown:

- **`start()`**: throws `MAKOO_INSTANCE_DISPOSED` if the instance is disposed (even for injections removed during disposal), `MAKOO_CALL_INSIDE_SCOPE_CALLBACK` inside a scope callback, and `MAKOO_INJECTION_REMOVED` if removed. No-op if already running. If this injection's root Scope is `stopping`, or if a previously removed injection with the same name is still tearing down, `start()` defers until that teardown settles (leaving a newly applied same-name injection in `idle` until then) and launches even if the previous round failed; the deferred start is dropped if the injection is later stopped, removed, or already running. Starting a new round clears `lastError`.
- **`stop()`**: throws `MAKOO_CALL_INSIDE_SCOPE_CALLBACK` inside a scope callback; no-op if already removed. Cancels any pending deferred start. Stops the root Scope if live (moving it to `stopping`); if the root Scope is already `stopping`, leaves the ongoing teardown to settle; if the root Scope has settled in `failed`, consumes that outcome so status returns to `idle` while **keeping `lastError`**.
- **`remove()`**: idempotent; throws `MAKOO_CALL_INSIDE_SCOPE_CALLBACK` inside a scope callback. Marks the injection removed, cancels any deferred start, and **immediately releases its name from the instance registry** so `apply()` can register a same-named replacement immediately. Stops a live root Scope (entering `stopping`) or waits if teardown is already in progress; if neither running nor stopping, consumes any settled outcome (`failed` to `idle`) and finishes removal immediately. `injection-removed` is queued for flush only once teardown has settled.

## Component

```mermaid
stateDiagram-v2
    [*] --> idle
    idle --> waiting: start()
    waiting --> mounted: target appears, mounted, attached listeners started
    mounted --> waiting: target leaves / attached listener failed (appearance unmounts)
    waiting --> stopping: stop() / remove() / wait timeout / mount failed / appearance seals with failure or leave without reinject
    mounted --> stopping: stop() / remove()
    stopping --> idle: clean teardown seals
    stopping --> failed: execution or cleanup error on seal
    failed --> idle: stop() / remove(), lastError kept
    failed --> waiting: start(), lastError cleared
```

`mounted` means the component is mounted and every Attached Listener has started, though an Attached Listener may still be waiting for its own target. Because Attached Listeners live under the Appearance Scope, when an Attached Listener fails (or when the mount target or container leaves), the Appearance Scope ends first while the root Scope stays live, so status moves to `waiting` during unmount. Leave-specific handling runs once the Appearance seals: `reinject` rescans on a clean leave when enabled, otherwise the root Scope enters `stopping` and seals as `failed` (with `MAKOO_ATTACHED_LISTENER_FAILED`, `MAKOO_TARGET_DETACHED`, or cleanup errors). Because the wait clock runs while the ending Appearance tears down, a wait timeout (`MAKOO_TARGET_WAIT_TIMEOUT`) may also move the root Scope into `stopping` before that Appearance seals. After a cleanup failure, `start()` is still allowed and the new round skips residue-locked elements. The diagrams in this document show derived status paths; intermediate transitions within one operation coalesce before subscribers are notified.

## Standalone Listener and Attached Listener

```mermaid
stateDiagram-v2
    [*] --> idle
    idle --> waiting: round starts
    waiting --> bound: target appears, event bound
    bound --> waiting: target leaves (appearance unbinds)
    waiting --> stopping: stop / wait timeout / bind failed / leave without reinject or unbind error on seal
    bound --> stopping: stop
    stopping --> idle: clean teardown seals
    stopping --> failed: execution or cleanup error on seal
    failed --> idle: stop() / remove() (standalone only)
    failed --> waiting: new round starts
```

A Standalone Listener is driven by its own controls and uses its own `reinject`. An Attached Listener has no controls; it starts and stops with each mount of its Component and inherits the Component's `reinject`. If an Attached Listener ends with an execution error while its Component is live, the Component fails with `MAKOO_ATTACHED_LISTENER_FAILED`; if unbinding fails (either during Component teardown or on a target leave), the error folds into the Component's cleanup errors. A throwing event callback does not change listener status.

## Each Injection

```mermaid
stateDiagram-v2
    [*] --> idle
    idle --> collecting: start()
    collecting --> stopping: stop() / remove() / group setup failed
    stopping --> idle: clean teardown seals
    stopping --> failed: Child cleanup failed / group setup failed on seal
    failed --> idle: stop() / remove(), lastError kept
    failed --> collecting: start(), lastError cleared
```

An individual Child failing while the group is live never changes the group's `collecting` status. Whenever a Child seals while the group's root Scope is ending, its cleanup errors fold into `MAKOO_INJECTION_CLEANUP_FAILED` on the group's `lastError`, sealing the group as `failed`.

## Child Injection

```mermaid
stateDiagram-v2
    [*] --> idle: element accepted, mount begins
    idle --> mounted: mount succeeds
    idle --> stopping: mount fails / child.stop() / element or container leaves / group stops
    mounted --> stopping: child.stop() / element or container leaves / group stops
    stopping --> idle: clean teardown seals
    stopping --> failed: mount or cleanup error on seal
    idle --> [*]
    failed --> [*]
```

Children are named `<groupName>#<seq>` with a monotonically increasing, non-reused sequence per group (`[*]` denotes retirement from tracking rather than a status). Because `children` is derived from `appearances()` (started Appearances only), a Child is absent from `children` while its mount is in flight and disappears from `children` the moment its Appearance Scope enters `ending` (before any cleanup or `adapter.unmount` runs), while the Child itself moves to `stopping` and continues notifying its own subscribers. The Child retires only once its Appearance Scope seals and its final notification is delivered in flush. Consequently, when a Child enters `failed`, it is already absent from `children`: while the group is still live, Core logs the error to the console and emits a `diagnostic` notice carrying `name` and `child`; once group teardown has begun, Child failures no longer emit separate diagnostics, and any Child cleanup failures fold into the group's `lastError` (execution-only failures during group teardown remain isolated).
