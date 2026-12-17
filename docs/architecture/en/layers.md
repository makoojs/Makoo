# Layers and Dependency Direction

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
    Adapter["MountAdapter<br/>vueAdapter · reactAdapter · preactAdapter · svelteAdapter"]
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
| Core Instance | Batch validation and registration; lookup by name; coordinating state transitions and notifications inside operations; shared DOM observer and residue locks; instance observation notices; `dispose` | Behavior of any specific injection kind |
| Injection Kinds | Kind-specific declaration validation; public extra fields (`expose`); per-round `setup` (matching, mounting, binding events) | Controls, status derivation, notifications, locks, or Scopes (provided uniformly by the runtime) |
| Injection Object | Flattened public surface: identity, live `status`, `lastError`, controls, `subscribe`, and kind-specific fields | Stored status; `status` is derived from the State Tree on every read |
| State Tree | One per top-level injection: a root unit for the injection itself plus nested units for attached listeners or Children; status derivation, deduplicated snapshot notifications, and setup context scoping | Direct DOM access |
| Scope Tree | Lifecycle ownership, ordered asynchronous start steps, cleanup registration, asynchronous teardown ordering, supervision policies, cleanup error aggregation, and reporting phase changes to its owner | DOM or business status |
| match / Appearance | DOM observation, creating an Appearance and child Scope per accepted element, wait timeouts, leave detection, reinject, and residue locks | Mounting or status derivation |
| Mount Layer | Creating the exclusive component container inside the mount target, excluding it from matching, watching for host-side container removal, awaiting the adapter, and registering unmount and container removal | Frontend framework details |
| MountAdapter | Asynchronously mounting (`mount`, returning a Promise for the handle) and unmounting (`unmount`, returning a Promise) a component with a specific frontend framework | Lifecycle decisions |

**Dependencies point strictly downward**: Scope knows nothing about the DOM; `match` depends only on the DOM and Scope; injection kinds use `match`, mounting, and cleanup registration only through the setup context and never manipulate Scopes directly; `MountAdapter` sees only its mount params (`component`, `props`, `container`, the public injection object, and standalone listener lookup), never internal Core objects.

## Adapters and Higher Layers

- **MountAdapter**: four built-in adapters (`vueAdapter`, `reactAdapter`, `preactAdapter`, `svelteAdapter`) plus any custom `MountAdapter`. Declarations may pass `adapter` explicitly (which always takes precedence) or omit it when using `makoo()`, whose Vite `post` transform tags exported components in both dev and build from their compiled framework runtime imports (modules that import no recognized framework runtime are left untagged; ambiguous, unsupported, or uninstalled frameworks are tagged as unresolved, and that tag is carried into the `details` of `MAKOO_ADAPTER_UNRESOLVED`; disabled via `autoAdapter: false`). `inject()` and `injectEach()` resolve the adapter immediately and throw `MAKOO_ADAPTER_UNRESOLVED` if unresolved. `mount(params)` returns a `Promise<THandle>` awaited by Core without a timeout (resolution timing is defined by each adapter; synchronous throws and rejections surface as `MAKOO_MOUNT_FAILED`); `unmount(handle)` returns a `Promise<void>` awaited by Core without a timeout (throws and rejections surface as `MAKOO_UNMOUNT_FAILED`). `params` provides `component` and `props` from the declaration alongside the Core-created `container`, the owning public injection object (top-level Component or Child), and a lookup function for standalone listeners.
- **Framework Hooks**: all four adapters (Vue, React, Preact, Svelte) expose the same three entry points usable only inside a Makoo-mounted component (calling them in a valid framework component context without Makoo context throws `MAKOO_<FRAMEWORK>_HOOK_OUTSIDE_COMPONENT`; in Vue, `useAttachedListener` and `useListener` also require an active effect scope or throw `MAKOO_VUE_HOOK_OUTSIDE_SCOPE`; looking up an unknown attached listener throws Core's `MAKOO_ATTACHED_LISTENER_NOT_FOUND`):
  - `useInjection()`: returns the mounted injection's control surface (`kind`, `name`, `stop`, plus `remove` for top-level Components).
  - `useAttachedListener(name)`: subscribes to and returns reactive `{ name, status }` (no `lastError`) for one Attached Listener of a top-level Component (not available on Children; in Svelte, also accepts a `() => string` getter evaluated on property reads).
  - `useListener(name)`: returns controls and reactive state for a Standalone Listener in the same Core Instance. Lookup runs once in `setup` for Vue, on name change for React/Preact, and on getter value change in Svelte; after removal, the view remains bound to that original registration rather than switching to a same-name replacement.
- **CLI Dev Bridge**: opt-in via `makooDev()` during Vite `serve` (falls back to passthrough in middleware mode or when bridge startup or client resolution fails). It wraps `createMakoo` in user code, tracks applied injection names, subscribes to each injection object, its attached listeners, and currently listed Children (unsubscribing once a Child leaves `children`, so terminal `stopping`/`failed` Child states are not shown in the TUI), and pushes snapshots from the host page to the local CLI terminal UI (TUI). Core itself exposes no enumeration API.
