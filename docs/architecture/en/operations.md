# Operations, Flush, and Instance Disposal

## Three-Phase Flush

Every state-changing entry runs inside an operation. Nested operations only increment depth and never flush early; when the outermost operation exits, flush loops through three fixed phases until no ready work remains:

```mermaid
sequenceDiagram
    participant Op as Outermost Operation
    participant F as Flush
    participant Sub as State Subscribers
    participant Obs as Instance Observers
    Op->>F: outermost operation exits
    loop until no ready work remains
        F->>F: ① run ready deferred starts, each in its own operation
        F->>Obs: ② emit injection-removed for settled removals
        F->>Sub: ③ notify changed injections in registration order
        Sub-->>F: subscriber calls enqueue new work
    end
    F->>Obs: on dispose (once all removals have settled): emit instance-disposed
```

- **Phase ① Deferred starts**: runs starts deferred while this injection's root Scope was `stopping` or a removed same-name injection was still tearing down, each inside its own operation. A task whose blocker has not settled stays queued in order for a later flush (without keeping the current loop spinning). Once unblocked, a deferred start is dropped if the injection has since been stopped, removed, or is already running.
- **Phase ② Settled removal notices**: emits `injection-removed` (carrying both `name` and the removed `injection` object so observers can distinguish a settling removal from a same-name replacement) for injections whose removal teardown has finished; their names were already released from the registry synchronously during `remove()`. Announced injections stay tracked through Phase ③ for a final delivery check (notifying subscribers if their snapshot changed) before being untracked.
- **Phase ③ State notifications**: iterates dirty injections in registration order. For each injection, the root state unit delivers first, followed by its nested units (attached listeners or Children) in creation order. A unit notifies its subscribers only when its snapshot differs from the last delivered snapshot: `(status, lastError)` for nested units, and `(status, lastError, Object.values(expose))` for root units (with array fields such as Each's `children` compared by length and member identity). Retired Children are dropped after their final delivery check.

## Coalescing and Re-entrancy

Multiple transitions within one operation coalesce before flush runs. Subscribers run synchronously during flush and read live getters rather than a globally frozen snapshot; snapshots are computed per state unit solely for change deduplication. Control calls made inside a subscriber enter new operations without triggering nested flushes: effects on injections not yet visited in Phase ③ may deliver within the current pass, while work for already-visited injections or earlier phases runs on the next iteration of the same flush loop.

## Batch apply and dispose

- **`apply(declarations)`**: runs in one operation and validates the entire batch first (non-empty, known `kind`, valid selectors, no duplicate names, no duplicate attached listener names, no `reinject` on attached listeners). If any declaration fails validation, nothing is registered; once validated, all declarations register and then each calls `start()` (a start-time error, such as calling `apply()` inside a scope callback, does not roll back registration). Names of injections removed earlier are immediately available for reuse; if a removed injection with the same name is still tearing down, the new injection registers immediately, stays in `idle`, and defers its start until the old one settles.
- **`dispose()`**: idempotent; throws `MAKOO_CALL_INSIDE_SCOPE_CALLBACK` inside a scope callback. Marks the instance disposed (after which `apply`, `injection`, `listener`, `observe`, and `start` throw `MAKOO_INSTANCE_DISPOSED`), then starts `remove()` on every registered injection in registration order inside one outermost operation. Disposal waits for both these removals and any earlier removals still tearing down; removal notices follow settlement order rather than registration order. Phase ② collects `lastError` from each settling removal that ends `failed` during disposal (previously settled failures were consumed to `idle` by `remove()`, so they are not mixed in). Once all pending removals have settled, the post-flush hook aggregates any collected failures into `MAKOO_INSTANCE_CLEANUP_FAILED`, logs via `console.error`, emits `instance-disposed` (with an optional `error` field carrying that aggregate when non-empty), and clears all instance observers.
