# Makoo Architecture

Makoo is a runtime framework for userscripts. It mounts frontend components and binds host events onto external web pages, and keeps their lifecycles intact as the host DOM changes.

These documents describe Makoo's current runtime architecture: layer boundaries, core concepts, lifecycle and state transitions, operation and notification ordering, and error handling. The code is the source of truth. They cover stable structures and invariants without coupling to file paths or internal function names. For public API usage, see the documentation site.

Three ideas anchor the runtime:

1. **A Scope tree owns resources and cleanup**: every resource registers on a Scope, ending a parent always tears down its children first, and cleanup errors aggregate up the tree.
2. **match / Appearance is the sole DOM lifecycle primitive**: components, Each Injections, and listeners share one mechanism for target lookup, leave detection, wait timeouts, and residue locks.
3. **Derived state and operation-scoped flush**: no separate state machine is stored; every status read is derived from the Scope tree, and notifications coalesce into a fixed three-phase flush at the outermost operation boundary.

## Documents

| File | Read before changing |
|---|---|
| [layers.md](layers.md) | package boundaries, dependency direction, adapters, and higher layers |
| [scope.md](scope.md) | resource ownership, cleanup, and supervision |
| [match.md](match.md) | DOM matching, leave detection, wait timeouts, and residue locks |
| [state.md](state.md) | status derivation and the transitions of each injection kind |
| [operations.md](operations.md) | operations, flush order, notifications, `apply()`, and `dispose()` |
| [errors.md](errors.md) | error codes, categories, and where errors surface |

## Core Terminology

### Declarations and Injections

- **Core Instance**: the owner of a set of injections and their shared infrastructure (DOM observer, residue locks, instance observers). Same-named injections in different instances are completely isolated.
- **Declaration**: a static configuration created by `listen()`, `inject()`, or `injectEach()`. A declaration does not run by itself.
- **Injection**: a top-level unit registered on a Core Instance with a unique name and full lifecycle controls (`start`, `stop`, `remove`). There are three kinds: Component, Each Injection, and Standalone Listener.
- **Injection Kind**: the implementation of one injection type. It supplies declaration validation, extra public fields, and per-round `setup`; controls, status, notifications, locks, and Scopes are wired by the runtime.
- **Component**: a framework component targeting the first element matching `injectAt`, together with its attached listeners as one top-level injection.
- **Each Injection**: a collection injection that mounts the same framework component onto every element matching `injectAt` (including elements that appear while it runs). It holds one name and one set of controls, and exposes currently mounted Children in document order through `children`.
- **Child Injection**: one mount of an Each Injection on a single element. It exposes `status`, `lastError`, `stop`, and `subscribe`, with no `start` or `remove`, and is not registered in the instance name map. Each Child lives once; if the same element matches again later, a new Child is created.
- **Standalone Listener**: a host event listener registered directly on a Core Instance with its own name and controls.
- **Attached Listener**: a host event listener owned by a Component. It starts and ends with each mount of the Component, inherits the Component's `reinject` setting, is exposed read-only via the Component's `attachedListeners`, and escalates failures to its owning Component.

### Lifecycle and DOM

- **Round (Run)**: one span from `start` until all resources of that run finish cleaning up, corresponding to one root Scope. Each Attached Listener also runs one round per Component mount.
- **Scope**: a node in the lifecycle ownership tree. Resources register on a Scope and are released when it ends.
- **Appearance**: the matched span created by `match` for one accepted host element. It holds the element, its child Scope, and two DOM-level verbs: `exclude` (exclude a container from matching) and `leave` (end the appearance as left).
- **Leave**: an Appearance's element disconnects from the DOM, or a Component's container is removed from the DOM or moved out of its mount target. A clean leave ends the Appearance with reason `left`; if an in-flight start step or an escalating child fails before sealing, the outcome becomes `failed`.
- **Reinject**: in `first` mode, rescanning immediately or resuming waiting after a clean leave instead of failing the round.
- **Mount Target / Component Container**: the mount target is the selected host element; the component container is the dedicated `div` Core creates inside it exclusively for that framework mount.

### Runtime Mechanics

- **Residue Lock**: when cleanup fails, the affected host element is locked so future matches under the same lock key skip it. A top-level injection's lock key is its name; an Attached Listener's lock key is `[componentName, listenerName]`. Locks belong to the Core Instance and outlive individual injections, so removing and re-applying under the same name inherits existing locks.
- **Operation**: state-changing entries into Core (`apply`, active controls, DOM mutation callbacks, wait timeouts, `dispose`) run inside an operation boundary; read-only lookups, `observe`, and queueing a deferred `start()` do not enter an operation. Operations may nest; flush runs only when the outermost operation exits.
- **Instance Observation / diagnostic**: `observe` provides a read-only instance-level subscription delivering a closed set of three notices: `injection-removed`, `instance-disposed`, and `diagnostic`. `diagnostic` carries failures outside the caller's control flow: throwing callbacks and Child failures that seal while their group is live.

## Key Design Trade-offs

- **Derived status over a state machine**: computing `status` directly from the Scope tree's liveness and outcome prevents status from drifting out of sync with real resources.
- **One DOM primitive and one shared observer**: DOM matching and host-element leave detection live in `match` (with the Mount Layer feeding container-detachment signals into the same Appearance), backed by a single `MutationObserver` per Core Instance.
- **Residue locks instead of permanently closing injections**: when cleanup fails, Core cannot guarantee a clean host element, so it locks that element to prevent double-mounting; the injection itself can still be restarted and will skip locked elements.
- **Callback errors decoupled from run status**: event handlers, state subscribers, and instance observers are external code; their failures surface via `console.error` and `diagnostic` (without re-emitting on observer failures during `diagnostic`) without corrupting status or stopping the run.
- **Console as the sole error log sink**: Core ships no logger and no `onError` callback. Recorded errors are printed as Error objects via `console.error`; programmatic consumers read `lastError` and `diagnostic`.
- **Coalesced notifications at operation boundaries**: transitions within one operation coalesce before flush (including `stopping` while asynchronous teardown is in progress), and subscribers are never called mid-operation or via nested flushes.
- **Isolated Children under Each**: a mount or cleanup failure on one element stays contained to that Child and does not disrupt sibling elements.
- **Adapter resolution**: declarations may set `adapter` explicitly; otherwise `makoo()` tags exported components in dev and build from framework runtime imports in their compiled modules, and Core resolves the tag in `inject()` / `injectEach()`, failing synchronously with `MAKOO_ADAPTER_UNRESOLVED` when it cannot resolve. There is no global registry.
- **Setup context scoped per State Tree**: implicit tracking of the current Scope during setup lives inside each injection's State Tree closure rather than a module global, so cross-injection misuse throws `MAKOO_CALL_OUTSIDE_SETUP`.
- **No framework-managed HMR**: hot updates are left to Vite and the framework plugins; Core, CLI, and templates do not add custom HMR disposal logic.
