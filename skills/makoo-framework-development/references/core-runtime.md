# Core Runtime Lifecycle

Use this file before changing lifecycle, teardown, reinject, or status code in `packages/core` (`runtime/`, `injections/`, `instance/`). `docs/architecture/en/` describes the model; this file covers where guards belong.

## Reentry points

Outside code runs synchronously inside Core only at these points:

- **Adapter `mount` and `unmount`**, called inside an Appearance Scope's setup or teardown. They can call any control on any injection, and can dispatch DOM events that run listener callbacks synchronously inside the current operation.
- **State subscribers**, called during flush after the outermost operation. Controls they call open new operations, processed in the next flush iteration.
- **Instance observers**, called during flush for `injection-removed`, after the disposal flush for `instance-disposed`, and directly wherever a `diagnostic` is reported, such as a throwing event callback.

Everything else enters on a fresh call stack. MutationObserver delivery and wait timers run inside their own operation. Host-dispatched event callbacks and the promise settlement of async handlers run outside any operation; a control they call opens its own operation.

Between two reentry points, no outside code can change runtime state.

## Placing guards

- Re-check after a reentry point, and only there. A check with no reentry point since the previous check is redundant.
- "Ended" is `scope.isEnded`. Do not mirror it in a flag; derive it from the Scope that owns the work.
- After adapter `mount` returns, the mount re-checks that the container is still connected inside the mount target, because `mount` can move or remove it.
- A `match` scan stops as soon as its Scope has ended, because spawning an Appearance runs setup, which can stop the round.
- `start()` during a Scope transition is deferred to flush instead of interrupting setup or teardown. `stop()` ends a live round immediately and is a no-op mid-teardown. `remove()` marks the injection removed immediately and unregisters it at flush.
- Status is derived, never stored: commit Scope changes and let flush deliver the derived snapshot. Do not deliver state notifications from inside setup or teardown.

## Proving a guard

For each guard, write a test that drives its reentry point through public behavior. Typical scenarios:

- a state subscriber that calls `stop()` or `remove()` on a specific status;
- an adapter `mount` that removes its mount target, moves the container, or stops its own injection;
- an adapter `mount` that calls `stop()` and then `start()` on its own injection, so the start is deferred to flush;
- a DOM change in the same turn as a stop.

Then confirm the guard is load-bearing: remove it temporarily and check that a test fails. If removing either of two guards survives but removing both fails, they encode one fact: keep the one right after the reentry point and test that one. If no public scenario reaches a guard, it has no trigger; delete it.
