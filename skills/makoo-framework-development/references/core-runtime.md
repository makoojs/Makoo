# Core Runtime Lifecycle

Use this file before changing lifecycle, teardown, reinject, or status code in `packages/core` (`runtime/`, `injections/`, `instance/`). It covers where reentry points and guards belong.

## Reentry points

Outside code runs synchronously inside Core only at these points:

- **Adapter `mount` and `unmount`**, called as a start step or cleanup of an Appearance Scope. Until their first `await` they run inside the Scope callback: a control call (`apply`, `start`, `stop`, `remove`, `dispose`) throws `MAKOO_CALL_INSIDE_SCOPE_CALLBACK` (or `MAKOO_INSTANCE_DISPOSED` for `apply` / `start` once the instance is disposed), but they can dispatch DOM events that run listener callbacks synchronously inside the current operation. Code after their first `await` runs on a fresh call stack.
- **State subscribers**, called during flush after the outermost operation. Controls they call open new operations without a nested flush: effects on injections not yet visited in the current notification pass may deliver in that pass, while work for already-visited injections or earlier flush phases runs on the next iteration of the flush loop.
- **Instance observers**, called during flush for `injection-removed`, after the disposal flush for `instance-disposed`, and directly wherever a `diagnostic` is reported, such as a throwing event callback.

Everything else enters on a fresh call stack. MutationObserver delivery and wait timers run inside their own operation. Host-dispatched event callbacks and the promise settlement of async handlers run outside any operation; a control they call opens its own operation.

Between two reentry points, no outside code can change runtime state.

## Placing guards

- Re-check after a reentry point, and only there. A check with no reentry point since the previous check is redundant.
- "Ended" is `scope.isEnded`. Do not mirror it in a flag; derive it from the Scope that owns the work.
- The mount watches its container from before `adapter.mount` is called and ignores the signal once its Scope has ended, so a container removed or moved out of the mount target, even while an async mount is in flight, leaves the Appearance.
- `start()` while the previous round or a removed same-name injection is still tearing down is deferred until that teardown settles, then runs in flush. `stop()` cancels any pending deferred start, ends a live round immediately, and otherwise leaves an in-progress teardown to settle. `remove()` marks the injection removed and releases its name immediately; its removal notice is delivered in flush once teardown settles.
- Status is derived, never stored: commit Scope changes and let flush deliver the derived snapshot. Do not deliver state notifications from inside setup or teardown.

## Proving a guard

For each guard, write a test that drives its reentry point through public behavior. Typical scenarios:

- a state subscriber that calls `stop()` or `remove()` on a specific status;
- an async adapter `mount` that, after its first `await`, removes its mount target, moves the container, or stops its own injection;
- a `start()` issued while the previous round is still tearing down, so the start waits for that teardown and runs in flush;
- a DOM change in the same turn as a stop.

Then confirm the guard is load-bearing: remove it temporarily and check that a test fails. If removing either of two guards survives but removing both fails, they encode one fact: keep the one right after the reentry point and test that one. If no public scenario reaches a guard, it has no trigger; delete it.
