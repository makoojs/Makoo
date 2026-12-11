# Makoo Architecture

Makoo is a runtime framework for userscripts. It mounts frontend components and binds host events onto external web pages, and keeps their lifecycles intact as the host DOM changes.

This document describes Makoo's current runtime architecture: layer boundaries, core concepts, lifecycle and state transitions, operation and notification ordering, and error handling. The code is the source of truth. This document covers stable structures and invariants without coupling to file paths or internal function names. For public API usage, see the documentation site.

Three ideas anchor the runtime:

1. **A Scope tree owns resources and cleanup**: every resource registers on a Scope, ending a parent always tears down its children first, and cleanup errors aggregate up the tree.
2. **match / Appearance is the sole DOM lifecycle primitive**: components, Each Injections, and listeners share one mechanism for target lookup, leave detection, wait timeouts, and residue locks.
3. **Derived state and operation-scoped flush**: no separate state machine is stored; every status read is derived from the Scope tree, and notifications coalesce into a fixed three-phase flush at the outermost operation boundary.

---

## 1. Layers and Dependency Direction

```mermaid
flowchart TD
    User["User code<br/>listen / inject / injectEach declarations"]
    subgraph Core["@makoojs/core"]
        Instance["Core Instance<br/>registry · operations & flush · DOM observer · residue locks · observation"]
        Kinds["Injection Kinds<br/>component · component-each · listener"]
        Injection["Injection Object<br/>identity · status · start/stop/remove · subscribe · kind fields"]
        StateTree["State Tree<br/>root state unit + nested state units"]
        Scope["Scope Tree<br/>ownership · cleanup · supervision"]
        Match["match / Appearance<br/>sole DOM lifecycle primitive"]
        Mount["Mount Layer<br/>component container · container watch"]
    end
    Adapter["MountAdapter<br/>vueAdapter · reactAdapter"]
    Hooks["Framework Hooks<br/>useInjection · useAttachedListener · useListener"]
    CLI["CLI Dev Bridge<br/>wraps createMakoo, subscribes to injections"]
    DOM["Host Page DOM"]

    User -->|apply| Instance
    Instance --> Kinds
    Kinds -->|expose + per-round setup| Injection
    Injection --> StateTree
    StateTree --> Scope
    StateTree --> Match
    Match --> Scope
    Match --> DOM
    Kinds -->|component kinds| Mount
    Mount --> Adapter
    Adapter --> Hooks
    Hooks -.subscribe.-> Injection
    CLI -.subscribe.-> Injection
```

| Layer | Owns | Does not own |
|---|---|---|
| Core Instance | Batch validation and registration; lookup by name; wrapping every entry point in an operation; shared DOM observer and residue locks; instance observation notices; `dispose` | Behavior of any specific injection kind |
| Injection Kinds | Kind-specific declaration validation; public extra fields (`expose`); per-round `setup` (matching, mounting, binding events) | Controls, status derivation, notifications, locks, or Scopes (provided uniformly by the runtime) |
| Injection Object | Flattened public surface: identity, live `status`, `lastError`, controls, `subscribe`, and kind-specific fields | Stored state; every read is derived from the State Tree |
| State Tree | One per top-level injection: a root unit for the injection itself plus nested units for attached listeners or Children; status derivation, deduplicated snapshot notifications, and setup context scoping | Direct DOM access |
| Scope Tree | Lifecycle ownership, cleanup registration, asynchronous teardown ordering, supervision policies, cleanup error aggregation, and reporting phase changes to its owner | DOM or business status |
| match / Appearance | DOM observation, creating an Appearance and child Scope per accepted element, wait timeouts, leave detection, reinject, and residue locks | Mounting or status derivation |
| Mount Layer | Creating the exclusive component container inside the mount target, excluding it from matching, watching for host-side container removal, calling the adapter, and registering unmount and container removal | Frontend framework details |
| MountAdapter | Synchronously mounting and unmounting a component with a specific frontend framework | Lifecycle decisions |

**Dependencies point strictly downward**: Scope knows nothing about the DOM; `match` depends only on the DOM and Scope; injection kinds use `match`, mounting, and cleanup registration only through the setup context and never manipulate Scopes directly; `MountAdapter` sees only the container and the public injection object.

---

## 2. Core Terminology

### Declarations and Injections

- **Core Instance**: the owner of a set of injections and their shared infrastructure (DOM observer, residue locks, instance observers). Same-named injections in different instances are completely isolated.
- **Declaration**: a static configuration created by `listen()`, `inject()`, or `injectEach()`. A declaration does not run by itself.
- **Injection**: a top-level unit registered on a Core Instance with a unique name and full lifecycle controls (`start`, `stop`, `remove`). There are three kinds: Component, Each Injection, and Standalone Listener.
- **Injection Kind**: the implementation of one injection type. It supplies declaration validation, extra public fields, and per-round `setup`; controls, status, notifications, locks, and Scopes are wired by the runtime.
- **Component**: a framework component targeting the first element matching `injectAt`, together with its attached listeners as one top-level injection.
- **Each Injection**: a collection injection that mounts the same framework component onto every element matching `injectAt` (including elements that appear while it runs). It holds one name and one set of controls, and exposes live Children in document order through `children`.
- **Child Injection**: one mount of an Each Injection on a single element. It exposes `status`, `lastError`, `stop`, and `subscribe`, with no `start` or `remove`, and is not registered in the instance name map. Each Child lives once; if the same element matches again later, a new Child is created.
- **Standalone Listener**: a host event listener registered directly on a Core Instance with its own name and controls.
- **Attached Listener**: a host event listener owned by a Component. It starts and ends with each mount of the Component, inherits the Component's `reinject` setting, is exposed read-only via the Component's `attachedListeners`, and escalates failures to its owning Component.

### Lifecycle and DOM

- **Round (Run)**: one span from `start` until all resources of that run finish cleaning up, corresponding to one root Scope. Each Attached Listener also runs one round per Component mount.
- **Scope**: a node in the lifecycle ownership tree. Resources register on a Scope and are released when it ends.
- **Appearance**: the matched span created by `match` for one accepted host element. It holds the element, its child Scope, and two DOM-level verbs: `exclude` (exclude a container from matching) and `leave` (end the appearance as left).
- **Leave**: an Appearance's element disconnects from the DOM, or a Component's container is removed from the DOM or moved out of its mount target. The Appearance ends with reason `left`.
- **Reinject**: in `first` mode, rescanning immediately or resuming waiting after a clean leave instead of failing the round.
- **Mount Target / Component Container**: the mount target is the selected host element; the component container is the dedicated `div` Core creates inside it exclusively for that framework mount.

### Runtime Mechanics

- **Residue Lock**: when cleanup fails, the affected host element is locked so future matches under the same lock key skip it. A top-level injection's lock key is its name; an Attached Listener's lock key is `[componentName, listenerName]`. Locks belong to the Core Instance and outlive individual injections, so removing and re-applying under the same name inherits existing locks.
- **Operation**: every external entry into Core (`apply`, controls, DOM mutation callbacks, wait timeouts, `dispose`) runs inside an operation boundary. Operations may nest; flush runs only when the outermost operation exits.
- **Instance Observation / diagnostic**: `observe` provides a read-only instance-level subscription delivering a closed set of three notices: `injection-removed`, `instance-disposed`, and `diagnostic`. `diagnostic` carries failures outside the caller's control flow: throwing callbacks and standalone Child failures.

---

## 3. Scope Tree: Ownership, Cleanup, and Supervision

Scope is the lifecycle backbone of the runtime, independent of both the DOM and status.

### 3.1 Rules

- **Spawn**: creates a child Scope under a parent and synchronously runs its `setup`. A Scope spawned on an already-ended parent is born ended (reason `stopped`) and never runs its `setup`.
- **Owner**: each Scope tree has one owner, the State Tree. Creating the root supplies two things shared by the whole tree: the operation every asynchronous teardown step runs in, and a `changed` callback invoked whenever any Scope in the tree starts ending or seals.
- **Cleanup registration**: a cleanup may return a Promise. Until a Scope seals, cleanups are pushed onto a stack, so one registered while the Scope is ending still runs before it seals; on a sealed Scope, the registered cleanup runs immediately.
- **Teardown order**: ending a Scope is always asynchronous and proceeds strictly in this order:
  1. mark as ended (preventing re-entry) and call `changed`;
  2. end all child Scopes with reason `stopped` in parallel, and wait until every one has sealed;
  3. run this Scope's own cleanups one at a time in **reverse registration order**, each inside the owner's operation and awaited before the next; a throw or rejection is collected without aborting remaining cleanups.
- **Sealing**: once its teardown has finished, a Scope seals inside the owner's operation, never earlier than the next microtask, so its `setup` frame has always exited. On sealing, in order:
  1. the outcome (`reason`, `error`, `cleanupErrors`) is frozen, the `ended` callback runs, then `changed` is called;
  2. the Scope detaches from its parent, and its cleanup errors join the parent's outcome under the supervision rules. An ending parent's teardown, which waits for its children, then continues by itself.
- **Setup throwing**: if `setup` throws, the Scope ends as `failed` with that error. If `setup` ended its own Scope before throwing, the outcome still fails with the thrown error, unless it already carries one.
- **Supervision** (chosen at spawn time):
  - `escalate`: if a child ends with an error or cleanup errors while its parent is still live, the parent ends as `failed`. An execution error may be mapped during escalation (for example, an Attached Listener failure maps to `MAKOO_ATTACHED_LISTENER_FAILED`), while the child's own outcome keeps the original error; cleanup-only escalation is not mapped.
  - `isolate`: a child ending on its own does not affect a live parent.
  - One invariant holds under both policies: **whenever a parent ends and tears down its children, every child's cleanup errors fold into the parent's outcome**.
- **Transitioning**: while any Scope in the tree is running `setup` or reporting a seal, the whole tree is transitioning. The awaited steps of a teardown are not part of a transition; the ending Scope's status (`stopping`) covers them. Calling `start()` during a transition does not interrupt it; the start is deferred to flush.

### 3.2 Scope Hierarchy by Injection Kind

**Component**

```mermaid
flowchart TD
    CR["Root Scope: one round"] -->|"match first · escalate"| CA["Appearance Scope: mount target<br/>component container · framework mount"]
    CA -->|"attached listener round · escalate<br/>maps failure to ATTACHED_LISTENER_FAILED"| LR["Attached Listener Scope: one round"]
    LR -->|"match first · escalate"| LA["Appearance Scope: listener target<br/>event binding"]
```

**Each Injection**

```mermaid
flowchart TD
    ER["Root Scope: one round"] -->|"match all · isolate"| EA1["Appearance Scope: Child 1"]
    ER -->|"match all · isolate"| EA2["Appearance Scope: Child 2"]
```

**Standalone Listener**

```mermaid
flowchart TD
    SR["Root Scope: one round"] -->|"match first · escalate"| SA["Appearance Scope: listener target<br/>event binding"]
```

Because child Scopes end first and own cleanups run in reverse registration order, ending a Component's Appearance tears resources down in a fixed sequence:

1. all Attached Listener Scopes end (unbinding host events and stopping listener observation);
2. `adapter.unmount` unmounts the framework component;
3. the component container is removed from the DOM;
4. container detachment watching stops;
5. the container is removed from the match exclusion set.

---

## 4. match and Appearance: The Sole DOM Primitive

Components, Each Injections, and listeners do not implement separate DOM tracking; all three delegate to `match`, which operates in `first` or `all` mode:

| Dimension | `first` | `all` |
|---|---|---|
| Used by | Component, Standalone Listener, Attached Listener | Each Injection |
| Concurrent live Appearances | At most 1 | 1 per accepted element |
| Supervision | `escalate` (a failed Appearance or cleanup failure fails the round) | `isolate` (one Child failing leaves other Children and the group running) |
| Wait timeout | Yes, 15s default, configurable via `timeout` | None; 0 matches stays collecting |
| After a clean leave | Rescans immediately if `reinject` is enabled; otherwise fails the round with `MAKOO_TARGET_DETACHED` | Ends that Child; if the element reconnects later, a new Child can be created |
| Appearance stops itself | Ends only that Appearance; the next scan may match the element again (no public API stops it alone) | Element will not be rematched in this round (even if it leaves and returns) until the group restarts |
| Appearance fails | Fails the round | Element is marked failed and not retried until it disconnects from the DOM |

Shared behaviors across both modes:

- **Single observer**: a Core Instance creates one `MutationObserver` watching `childList` and `attributes` (text-only changes are ignored). Each batch of mutations dispatches to all subscribed `match` instances inside one operation; each `match` also performs an initial synchronous scan on start.
- **Element filtering**: scans skip elements that already have a live or failed entry, elements inside an excluded container (preventing a component from matching its own container), and residue-locked elements. If `first` mode times out while locked elements were skipped, the timeout error's `details` includes `lockedSkipped`.
- **Leave detection**: checks only whether the element is still connected to the DOM (`isConnected`); it does not re-check selector matching. For components and Children, if the host removes the container or moves it outside the mount target (including synchronously during mount), `leave` is triggered as well.
- **Wait clock**: armed only when entering a wait; scans during a wait do not reset it. The timer clears as soon as a live Appearance exists, and starts a fresh round if the target later leaves and `reinject` resumes waiting.
- **Cleanup failure and locking**: any Appearance ending with cleanup errors always residue-locks its element. In `first` mode, cleanup failure does not trigger `reinject`; it escalates and fails the round.
- **When an Appearance is live**: only after `setup` finishes with the Scope still alive; while mount is executing synchronously, it is not yet live.

---

## 5. State Model and Transitions

### 5.1 Derivation Rules and Error Semantics

Status is never stored separately; every read derives it from the Scope:

1. **Scope is live**: returns the active status (`mounted`, `bound`, or `collecting`) when at least one live Appearance exists (or the Child has finished mounting); otherwise returns `waiting`. Each Injection does not distinguish waiting from active and stays `collecting` while running.
2. **Scope is ended or not started**: returns `failed` if the outcome contains an error or cleanup errors; otherwise returns `idle`.

How controls interact with `lastError`:

- **`start()`**: clears `lastError` when starting a new round. No-op if already running; defers to flush if the Scope tree is transitioning; throws `MAKOO_INJECTION_REMOVED` if removed; throws `MAKOO_INSTANCE_DISPOSED` if the instance is disposed.
- **`stop()`**: stops the root Scope if live; if the root Scope is already settled in `failed`, consumes that outcome so status returns to `idle` while **keeping `lastError`**; if mid-teardown, acts as a no-op and lets the in-flight teardown settle naturally. Also cancels any pending deferred start.
- **`remove()`**: idempotent. Marks the injection removed and cancels any deferred start; stops a live round or consumes a settled outcome; queues registry removal and `injection-removed` for flush. Even mid-teardown, `remove()` takes effect immediately without waiting for teardown to finish.

### 5.2 Component

```mermaid
stateDiagram-v2
    [*] --> idle
    idle --> waiting: start()
    waiting --> mounted: target appears, mounted, attached listeners started
    mounted --> waiting: target leaves with reinject
    waiting --> failed: wait timeout / mount failed
    mounted --> failed: target leaves without reinject / attached listener failed / cleanup failed
    waiting --> idle: stop()
    mounted --> idle: stop(), clean teardown
    mounted --> failed: stop(), cleanup failed
    failed --> idle: stop(), lastError kept
    failed --> waiting: start(), lastError cleared
```

`mounted` means the component is mounted and every Attached Listener has started, though an Attached Listener may still be waiting for its own target; if it later times out or fails to bind, the Component becomes `failed`. On a clean leave with `reinject`, the rescan runs inside the same operation: if another target is already present, subscribers see only `mounted` and never the transient `waiting`. After a cleanup failure, `start()` is still allowed and the new round skips residue-locked elements.

### 5.3 Standalone Listener and Attached Listener

```mermaid
stateDiagram-v2
    [*] --> idle
    idle --> waiting: round starts
    waiting --> bound: target appears, event bound
    bound --> waiting: target leaves with reinject
    waiting --> failed: wait timeout / bind failed
    bound --> failed: target leaves without reinject / unbind failed
    waiting --> idle: stop
    bound --> idle: stop, clean teardown
    bound --> failed: stop, cleanup failed
    failed --> idle: stop() (standalone only)
    failed --> waiting: new round starts
```

A Standalone Listener is driven by its own controls and uses its own `reinject`. An Attached Listener has no controls; it starts and stops with each mount of its Component and inherits the Component's `reinject`. If an Attached Listener fails while its Component is live, the Component fails with `MAKOO_ATTACHED_LISTENER_FAILED`; if unbinding fails during Component teardown, the error folds into the Component's cleanup errors. A throwing event callback does not change listener status.

### 5.4 Each Injection

```mermaid
stateDiagram-v2
    [*] --> idle
    idle --> collecting: start()
    collecting --> idle: stop(), clean teardown
    collecting --> failed: Child cleanup failed on stop()/remove() / group setup failed
    failed --> idle: stop(), lastError kept
    failed --> collecting: start(), lastError cleared
```

An individual Child failing on its own never changes the group's `collecting` status. Only when the group itself stops or is removed do Child cleanup errors aggregate into `MAKOO_INJECTION_CLEANUP_FAILED` on the group's `lastError`, moving the group to `failed`.

### 5.5 Child Injection

```mermaid
stateDiagram-v2
    [*] --> idle: element accepted, mount begins
    idle --> mounted: mount succeeds
    idle --> failed: mount fails
    mounted --> failed: cleanup fails on child.stop() / leave / group stop
    mounted --> idle: child.stop() / element leaves / group stops (clean teardown)
    idle --> [*]
    failed --> [*]
```

Children are named `<groupName>#<seq>` with a monotonically increasing, non-reused sequence per group. As soon as its Appearance ends, a Child leaves the group's `children` list and retires after receiving its final notification in the current flush. Consequently, when a Child enters `failed`, it is already absent from `children`: while the group is still live, Core logs the error to the console and emits a `diagnostic` notice carrying `name` and `child`; during group teardown, Child cleanup failures fold into the group's `lastError` instead of emitting separate diagnostics.

---

## 6. Operations, Flush, and Instance Disposal

### 6.1 Three-Phase Flush

Every state-changing entry runs inside an operation. Nested operations only increment depth and never flush early; when the outermost operation exits, flush loops through three fixed phases until all queues are empty:

```mermaid
sequenceDiagram
    participant Op as Outermost Operation
    participant F as Flush
    participant Reg as Instance Registry
    participant Sub as State Subscribers
    participant Obs as Instance Observers
    Op->>F: outermost operation exits
    loop until all queues are empty
        F->>F: ① run deferred starts, each in its own operation
        F->>Reg: ② unregister removed injections
        F->>Obs: emit injection-removed
        F->>Sub: ③ notify changed injections in registration order
        Sub-->>F: subscriber calls enqueue new work
    end
    F->>Obs: on dispose: emit instance-disposed
```

- **Phase ① Deferred starts**: runs starts that were deferred while a Scope tree was transitioning, each inside its own operation. A deferred start is dropped if the injection has since been removed, is already running, or ended its previous round with errors.
- **Phase ② Unregister and removal notices**: removes the injection from the registry only if the registry still holds that exact object (protecting a same-named replacement applied in the same operation), then synchronously emits `injection-removed`. Removed injections stay tracked through Phase ③ so they still receive their final state notification before being untracked.
- **Phase ③ State notifications**: iterates dirty injections in registration order. For each injection, the root state unit delivers first, followed by its nested units (attached listeners or Children) in creation order. A unit notifies its subscribers only when `(status, lastError)` differs from the last delivered snapshot. Retired Children are dropped after their final delivery.

### 6.2 Coalescing and Re-entrancy

Multiple transitions within one operation coalesce so subscribers observe only the final consistent snapshot at flush time. Subscribers run synchronously during flush; any control calls they make enter new operations whose effects are processed in the next iteration of the same flush loop without nested flushes.

### 6.3 Batch apply and dispose

- **`apply(declarations)`**: runs in one operation and validates the entire batch first (non-empty, known `kind`, valid selectors, no duplicate names, no duplicate attached listener names, no `reinject` on attached listeners). If any declaration fails validation, nothing is registered. Names of injections removed earlier in the same operation are immediately available for reuse. Registered injections start in order; if an earlier start synchronously removes or replaces a later registration, that later one is skipped.
- **`dispose()`**: idempotent. Marks the instance disposed (after which `apply`, `injection`, `listener`, `observe`, and `start` throw `MAKOO_INSTANCE_DISPOSED`), then removes every registered injection in registration order inside one outermost operation. Phase ② collects `lastError` from injections that ended `failed` during this disposal (previously settled failures were consumed to `idle` by `remove()`, so they are not mixed in). After flush completes, any collected failures aggregate into `MAKOO_INSTANCE_CLEANUP_FAILED`, log via `console.error`, and travel on `instance-disposed`; finally all instance observers are cleared.

---

## 7. Error Model

All errors are `MakooError` instances carrying `code`, `category`, and `details`. Categories reflect where an error surfaces and who must act on it, rather than what broke. Every package defines its error table through the same helper, which constrains throw sites to `configuration` / `control` codes and status-recording sites to `execution` / `cleanup` codes at compile time.

| Category | When | Destination | Core Error Codes |
|---|---|---|---|
| `configuration` | Batch declaration validation fails, or an injection kind misuses internal setup primitives | Thrown synchronously to caller; if thrown inside a Scope's `setup`, that Scope also fails | `MAKOO_DECLARATION_INVALID`, `MAKOO_INJECTION_NAME_CONFLICT`, `MAKOO_CALL_OUTSIDE_SETUP`, `MAKOO_CALL_OUTSIDE_MATCH`, `MAKOO_STATE_NODE_ALREADY_BOUND` |
| `control` | External lookup or control call is invalid for the name or state | Thrown synchronously to caller | `MAKOO_ATTACHED_LISTENER_NOT_FOUND`, `MAKOO_INJECTION_NOT_FOUND`, `MAKOO_INJECTION_REMOVED`, `MAKOO_INSTANCE_DISPOSED` |
| `execution` | Ends a round or a Child mount | Written to `lastError`, status becomes `failed`, logged to console; standalone Child failure also emits `diagnostic` without affecting its group | `MAKOO_TARGET_WAIT_TIMEOUT`, `MAKOO_TARGET_DETACHED`, `MAKOO_MOUNT_FAILED`, `MAKOO_LISTENER_BIND_FAILED`, `MAKOO_ATTACHED_LISTENER_FAILED` |
| `cleanup` | A teardown step throws, leaving Core unable to confirm no residue remains | Residue-locks the element; aggregated with any execution error into `MAKOO_INJECTION_CLEANUP_FAILED` on `lastError`; further aggregated into `MAKOO_INSTANCE_CLEANUP_FAILED` on `dispose` | `MAKOO_UNMOUNT_FAILED`, `MAKOO_CONTAINER_REMOVE_FAILED`, `MAKOO_LISTENER_UNBIND_FAILED`, `MAKOO_MOUNT_CLEANUP_FAILED`, plus the two aggregate codes |
| `callback` | External code called by Core throws: event handlers (sync throw or rejected Promise), state subscribers, instance observers | Logged to console and emitted as `diagnostic`; status stays unchanged and remaining subscribers still run | `MAKOO_LISTENER_CALLBACK_FAILED`, `MAKOO_STATE_SUBSCRIBER_FAILED`, `MAKOO_INSTANCE_OBSERVER_FAILED` |

Three nuances:

- In `MAKOO_INJECTION_CLEANUP_FAILED`, the original execution error (if any) comes first in `errors`, followed by each cleanup error.
- When an adapter fails mid-mount and its own partial cleanup also fails (or cannot be confirmed), it may throw `MAKOO_MOUNT_CLEANUP_FAILED`; Core folds those cleanup errors into the Scope's cleanup errors and throws `MAKOO_MOUNT_FAILED` with the original `cause`. Because cleanup errors are non-empty, the element is residue-locked and `lastError` becomes `MAKOO_INJECTION_CLEANUP_FAILED` with `MAKOO_MOUNT_FAILED` first in `errors`.
- If an instance observer throws while handling a `diagnostic` notice, Core logs the error and does not emit another `diagnostic`, preventing recursion.

---

## 8. Adapters and Higher Layers

- **MountAdapter**: passed directly as an object in declarations (such as `vueAdapter` or `reactAdapter`), typing `component` and `props` from the adapter. `mount(params)` synchronously mounts into `params.container` and returns a handle; `unmount(handle)` tears it down. `params` forwards `component`, `props`, the owning public injection object (top-level Component or Child), and a lookup function for standalone listeners.
- **Framework Hooks**: Vue and React adapters each expose three hooks usable only inside a Makoo-mounted component:
  - `useInjection()`: returns the mounted injection's control surface (`kind`, `name`, `stop`, plus `remove` for top-level Components).
  - `useAttachedListener(name)`: subscribes to and returns reactive state for one Attached Listener of the current Component.
  - `useListener(name)`: returns controls and reactive state for a Standalone Listener in the same Core Instance.
- **CLI Dev Bridge**: active only during development. It wraps `createMakoo` in user code, tracks applied injection names, subscribes directly to each injection object along with its attached listeners and Children, and pushes snapshots from the host page to the local CLI terminal UI (TUI). Core itself exposes no enumeration API.

---

## 9. Key Design Trade-offs

- **Derived status over a state machine**: computing status directly from the Scope tree's liveness and outcome prevents status from ever drifting out of sync with real resources.
- **One DOM primitive and one shared observer**: all DOM matching and leave detection live in `match`, backed by a single `MutationObserver` per Core Instance.
- **Residue locks instead of permanently closing injections**: when cleanup fails, Core cannot guarantee a clean host element, so it locks that element to prevent double-mounting; the injection itself can still be restarted and will skip locked elements.
- **Callback errors decoupled from run status**: event handlers, state subscribers, and instance observers are external code; their failures surface via `console.error` and `diagnostic` without corrupting status or stopping the run.
- **Console as the sole error log sink**: Core ships no logger and no `onError` callback. Recorded errors are printed as Error objects via `console.error`; programmatic consumers read `lastError` and `diagnostic`.
- **Coalesced notifications at operation boundaries**: subscribers always observe a consistent final state and are never called mid-teardown.
- **Isolated Children under Each**: a mount or cleanup failure on one element stays contained to that Child and does not disrupt sibling elements.
- **Adapter resolution**: declarations may set `adapter` explicitly; otherwise `makoo()` tags components at build time from framework runtime imports in their compiled modules, and Core resolves the tag in `inject()` / `injectEach()`, failing synchronously with `MAKOO_ADAPTER_UNRESOLVED` when it cannot resolve. There is no global registry.
- **Setup context scoped per State Tree**: implicit tracking of the current Scope during setup lives inside each injection's State Tree closure rather than a module global, so cross-injection misuse throws `MAKOO_CALL_OUTSIDE_SETUP`.
- **No framework-managed HMR**: hot updates are left to Vite and the framework plugins; Core, CLI, and templates do not add custom HMR disposal logic.
