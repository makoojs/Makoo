---
description: Understand when configuration, control, execution, cleanup, and callback errors occur, how they are reported, and how they affect injections.
---

# Error Categories and Handling

Makoo groups errors into five categories based on when they occur: configuration and control errors are thrown synchronously to the caller, execution and cleanup errors are recorded on `lastError` with `status` set to `failed`, and callback errors are reported to the console and emitted as instance `diagnostic` notices.

For the full list of error codes, see the [Errors API](../api/errors.md).

## Configuration Errors

Configuration errors are thrown synchronously before any injection starts. When `apply()` detects duplicate names, invalid selectors, or invalid declaration combinations, it throws immediately and starts none of the declarations in that batch:

- When a component has no resolvable adapter, `inject()` and `injectEach()` throw `MAKOO_ADAPTER_UNRESOLVED` at the call site (before `apply()`). Check `error.details.status` to distinguish `untagged`, `ambiguous`, `unsupported`, and `not-installed`.
- Calling a Makoo hook outside a component mounted by its adapter throws `MAKOO_VUE_HOOK_OUTSIDE_COMPONENT` (or `MAKOO_VUE_HOOK_OUTSIDE_SCOPE` in Vue when no effect scope is active), `MAKOO_REACT_HOOK_OUTSIDE_COMPONENT`, `MAKOO_PREACT_HOOK_OUTSIDE_COMPONENT`, or `MAKOO_SVELTE_HOOK_OUTSIDE_COMPONENT` (in Svelte, this error applies when initializing a component outside a Makoo tree; outside component initialization, Svelte throws its own `lifecycle_outside_component`).

Inspect the error's `code` and `message` to fix the declaration or configuration; see [Configuration Errors](../api/errors.md#configuration-errors).

## Control Errors

Control errors are thrown synchronously when an operation is invalid in the current state (such as looking up an unknown name or calling `start()` on a removed injection). They never modify any injection's `lastError`:

- Calling `useAttachedListener()` inside an Each Child Injection or with an undeclared listener name throws `MAKOO_ATTACHED_LISTENER_NOT_FOUND` (`details`: `{ name, listener }`).
- Calling a control method synchronously inside an adapter's `mount()`, `unmount()`, or cleanup callback throws `MAKOO_CALL_INSIDE_SCOPE_CALLBACK` (`details`: `{ call }`).

## Execution Errors

Execution errors happen after an injection starts, such as when target lookup times out, an adapter's `mount()` rejects, or a target element is removed from the DOM without `reinject`. Makoo stores the error on the object's `lastError`, sets `status` to `failed`, and logs the error to the console.

If rollback cleanup succeeds, you can call `start()` again to retry. Calling `stop()` on a `failed` injection resets `status` to `idle` while preserving `lastError` until the next `start()`.

## Cleanup Errors

Errors thrown during unmount or rollback cleanup are aggregated into `MAKOO_INJECTION_CLEANUP_FAILED`, written to `lastError`, and logged to the console. The aggregate error is a `MakooError` whose individual child errors are stored in `errors`.

When cleanup fails, Core places a residue lock on the affected DOM elements. Subsequent `start()` calls are allowed, but locked elements are skipped until the page reloads.

When `core.dispose()` is called, Core waits for all removals (including any earlier `remove()` calls still finishing async cleanup) to settle before emitting `instance-disposed` through `observe()`. If any cleanup fails during disposal (including rollback errors after an in-flight mount rejects), the notice carries an aggregate `MAKOO_INSTANCE_CLEANUP_FAILED` error.

## Callback Errors

When a host event handler, status subscriber (`subscribe()`), or instance observer (`observe()`) throws, Makoo logs the error to the console and emits a `diagnostic` notice via `core.observe()`:

- Callback errors never change `status` or overwrite `lastError`.
- A throwing status subscriber does not prevent remaining subscribers from receiving the current notification.
- A throwing host event handler leaves the listener bound so subsequent events still invoke the callback.
- When an Each Child Injection fails during mount or cleanup, the error is recorded on that Child's `lastError` (and the Child stays in `children` while its element remains connected) without emitting an instance `diagnostic` notice.

## Read an Error Object

Every error thrown or recorded by Makoo is a `MakooError` instance:

- `code`: stable error code identifier
- `cause`: the underlying error thrown by user or framework code, when present
- `errors`: child errors collected on an aggregate error

To react to injection outcomes in code, read `lastError` or subscribe with `subscribe()`. To collect callback diagnostics and disposal results centrally, register an observer with `core.observe()` and branch on `notice.type`.

## Next Steps

- [Read Injection Status](./status.md): subscribe to status changes and inspect `lastError`.
- [Injection Lifecycle](./lifecycle.md): understand cleanup failures and residue locks.
- [Troubleshooting](./troubleshooting.md): diagnose errors from browser symptoms.
