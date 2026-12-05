---
description: Learn where configuration, control, execution, cleanup, and callback errors are reported and how they affect injections.
---

# Error Categories and Handling

Makoo groups errors into five categories based on when they occur. Synchronous errors are thrown to the caller; errors during a run may be written to `lastError`; callback errors are reported through the console and instance diagnostics.

For all error codes, see the [Errors API](../api/errors.md).

## Configuration Errors

Configuration errors occur when `apply()` validates declarations, for example name conflicts, invalid selectors, or invalid declaration combinations. The error is thrown synchronously, and none of the declarations in the batch start. Check the error object's `code` and `message`, correct the declaration, and apply it again.

## Control Errors

Control errors occur when a requested action is not allowed, for example looking up a name that does not exist, calling `start()` on an injection that has been removed, or calling a framework hook outside a component context. The error is thrown synchronously and is not written to another injection's `lastError`.

## Execution Errors

Execution errors occur after an injection starts, for example when waiting for a target times out, an adapter mount fails, or a target leaves without recovery enabled. Makoo writes the error to the corresponding object's `lastError`, sets its status to `failed`, and prints the error to the console.

If the round's cleanup succeeds, you can start the injection again. Calling `stop()` changes the ended `failed` status to `idle` but keeps `lastError` until the next start.

## Cleanup Errors

Errors during cleanup are aggregated into the injection's `lastError` as `MAKOO_INJECTION_CLEANUP_FAILED` and reported to the console. The aggregate error is still a `MakooError`; child errors are stored in its `errors` property.

Core adds a residue lock to the affected elements. A later `start()` is still allowed, but skips elements with a lock. Reloading the page clears these locks. If cleanup fails during `dispose()`, Core prints the aggregate error and sends an `instance-disposed` notice with `error` through `observe()`; `dispose()` itself returns `void`.

## Callback Errors

When an event handler, status subscriber, or instance observer callback throws, Makoo reports the error to the console and sends a `diagnostic` notice through `observe()`. A callback error does not change injection status or write to `lastError`.

A throwing state subscriber does not prevent the other subscribers from receiving the notification.

After an event handler throws, the listener stays bound and later events still call the handler. An error that affects only the current invocation does not end a component or listener round.

## Read an Error Object

Errors reported by Makoo use `MakooError`. `code` identifies the error, and `cause` keeps the original error when another piece of code threw it; aggregate errors list child errors in `errors`.

To respond to a run result in code, read the injection object's `lastError` or use `subscribe()` to observe `status` and `lastError`. To receive callback diagnostics centrally, use `core.observe()` and check the notice's `type`.

## Next Steps

- [Read Injection Status](./status.md): subscribe to status and read `lastError`.
- [Injection Lifecycle](./lifecycle.md): learn about cleanup failures and residue locks.
- [Troubleshooting](./troubleshooting.md): locate errors from browser symptoms.
