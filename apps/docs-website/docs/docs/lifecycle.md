---
description: Understand how a Component Injection mounts, detects target removal, runs cleanup in reverse order, and applies residue locks.
---

# Injection Lifecycle

A Component Injection run begins by searching for the mount target and ends when the target leaves the DOM or the injection is stopped. During cleanup, Core first stops attached listeners (or running Child Injections for an Each Injection) and then runs the remaining cleanup callbacks in reverse registration order.

## How a Round Runs

```text
Find the mount target
  ↓
Create a component container
  ↓
Call the adapter's mount() method
  ↓
Wait for the mount Promise to resolve
  ↓
Find and start attached listeners
  ↓
Component status becomes mounted
  ↓
Monitor the mount target and component container in the DOM
```

- **Waiting for the target**: while the target element is not yet in the DOM, a Component Injection stays in `waiting` until the element appears or `timeout` elapses. The timeout is measured from when target lookup starts; DOM mutations do not reset the timer. An Each Injection has no wait timeout and stays in `collecting` when no elements match.
- **Mounting and starting attached listeners**: the component remains in `waiting` while the adapter's `mount()` Promise is pending (for example, the React adapter resolves after the initial render commits). Once `mount()` resolves, the component transitions to `mounted` and starts searching for its attached listener targets. As a result, an attached listener can still be `waiting` after its component is already `mounted`.

## What Counts as a Mount Target Leaving

Once Core matches a target element, it tracks that specific DOM node reference rather than re-evaluating the selector on attribute changes. Any of the following ends the current run:

- The mount target becomes disconnected from the document DOM (including when an ancestor node is removed).
- The host page removes the component container or moves it outside the mount target.
- A listener target becomes disconnected from the document DOM.

If the host page removes and reinserts the element within the same synchronous batch of DOM mutations so that it is still connected when checked, the current run continues uninterrupted. Modifying the target's text, attributes, or `class` does not end the run.

## Cleanup Order

When a component run ends, Core stops target lookup and detachment monitoring, then cleans up in three steps:

1. Stop and unbind all attached listeners (for an Each Injection, stop all running Child Injections first).
2. Run the remaining cleanup callbacks registered during the run in reverse order, including unmounting the component via the adapter and removing the component container.
3. Collect any execution and cleanup errors, then update `status` and `lastError` on the injection object.

Cleanup can be asynchronous:

- When stopping via `stop()`, `remove()`, or `dispose()`, `status` stays `stopping` until all cleanup steps settle.
- During `reinject` recovery after a target is removed from the DOM, `status` stays `waiting` while the previous mount cleans up, and the next lookup starts only after cleanup finishes.
- If one cleanup step throws or rejects, Core still runs the remaining cleanup steps.

## Reasons and Results

| Reason | Result | Status |
| --- | --- | --- |
| `stop()`, cleanup succeeds | Keeps the registration so `start()` can be called again | `stopping` → `idle` |
| `remove()`, cleanup succeeds | Frees the name immediately; emits `injection-removed` once cleanup settles | `stopping` → `idle` |
| Target removed, `reinject` disabled | Records `MAKOO_TARGET_DETACHED` | `failed` |
| Target removed, `reinject` enabled | Cleans up the old mount, then searches for a new target | `waiting` → `mounted` |
| Target removed, `reinject` enabled, wait times out | Records `MAKOO_TARGET_WAIT_TIMEOUT` | `failed` |
| Execution fails, rollback cleanup succeeds | Keeps the registration so `start()` can be called again | `failed` |
| Cleanup fails | Records `MAKOO_INJECTION_CLEANUP_FAILED` and locks affected elements | `failed` |

## When `start()`, `stop()`, and `remove()` Take Effect

- **Calling `start()` during cleanup**: if the previous run (or a removed injection with the same name) is still finishing async cleanup, `start()` is deferred until cleanup settles. If the injection has been removed, stopped, or is already running by then, the deferred start is dropped.
- **Calling `start()` while running**: calling `start()` on an already running injection is a no-op.
- **Calling `stop()`**: cancels any deferred `start()` and ends the current run. If async cleanup is already in progress, `stop()` does not alter its outcome, and `status` remains `stopping` until cleanup settles.
- **Calling `remove()`**: releases the name synchronously and returns `void`; the `injection-removed` notice is emitted after async cleanup settles.
- **Restarting after failure**: `start()` can be called again after an ordinary execution failure; it is also allowed after a cleanup failure, but elements carrying a residue lock are skipped.

## Each Injections and Child Injections

An Each Injection continuously scans for matching elements and creates a Child Injection for each match in document order:

- **Element removal and re-matching**: when a matched host element leaves the DOM, its Child Injection unmounts and is removed from `children`. If that element is still connected (or has been reinserted) by the time the old Child finishes cleanup, a new Child Injection is created for it.
- **Child failure**: a Child that fails during mount or cleanup remains in `children` after the mounted Children until its element leaves the DOM or the group stops. A single Child failure does not change the Each Injection's `collecting` status or emit an instance `diagnostic` notice. Execution failures are not retried while the element stays connected, and cleanup failures lock the element until the page reloads.
- **Stopping a Child manually**: after `stop()` is called on a Child Injection, its host element will not be mounted again until the parent Each Injection is stopped and restarted, even if the element leaves and re-enters the DOM.
- **Stopping the group**: stopping or removing an Each Injection stops scanning for matches and unmounts all running Child Injections.

## How Failure Affects the Layer Above

A component run owns its mount target and attached listeners, while an Each Injection owns multiple Child Injections. Lower-layer failures follow one of two rules:

- **Propagates upward**: when the lower layer fails or its cleanup errors, the parent layer's current run also ends in `failed`.
- **Stays independent**: the lower layer enters `failed` on its own while the parent layer and sibling units keep running.

| Lower unit | Rule | Result on failure |
| --- | --- | --- |
| Component mount target (mount failure, target removed without `reinject`, cleanup failure) | Propagates upward | The component run ends in `failed` |
| Attached listener (wait timeout, bind failure, recovery failure, cleanup failure) | Propagates upward | The component ends with `MAKOO_ATTACHED_LISTENER_FAILED` (or `MAKOO_INJECTION_CLEANUP_FAILED` when only cleanup failed) without triggering component `reinject` |
| Standalone listener target | Propagates upward | The standalone listener ends in `failed` |
| Each Child Injection | Stays independent | The Child enters `failed` on its own and remains in `children` while its element is connected; the Each Injection stays `collecting` and other Children keep running |

Exception: when an Each Injection is stopped or removed, cleanup errors from any of its Children are aggregated onto the Each Injection, putting the group into `failed` with `MAKOO_INJECTION_CLEANUP_FAILED`.

Top-level injections are always independent of one another: a failure in one top-level injection never stops other top-level injections.

## Why Cleanup Failure Locks an Element

A cleanup failure means Core cannot verify that the previous component instance, container, or event listeners were removed. Mounting a new instance onto the same DOM element could collide with leftover DOM nodes or event handlers.

To prevent this, Core places a **residue lock** on any DOM element involved in a cleanup failure:

- The injection remains registered and `start()` can still be called, but target lookup skips locked elements.
- Residue locks are scoped by injection name: an element locked for one injection name can still be used by an injection with a different name, and an attached listener lock applies only to that listener under its owning component.
- Residue locks belong to the Core instance: removing an injection and calling `apply()` again with the same name inherits the existing locks for that name. Only reloading the page or creating a new Core instance clears residue locks.

## Who Cleans Up Which Resources

- **Core**: finds targets, monitors target detachment, creates and removes component containers, and binds and unbinds host listeners.
- **Framework adapters** (Vue / React / Preact / Svelte): mount and unmount component instances and release status subscriptions created through Makoo hooks.
- **User components**: clean up their own timers (`setInterval` / `setTimeout`), global event listeners, in-flight requests, and any DOM nodes inserted outside the component container inside the framework's unmount lifecycle hook.

Core does not abort a host event callback that is already executing or roll back side effects performed by that callback.

## Next Steps

- [Handle Node Replacement](./reinject.md): configure automatic recovery when host targets are replaced.
- [Control Injections](./control.md): call `start()`, `stop()`, `remove()`, and `dispose()` in code.
- [Error Categories and Handling](./errors.md): review how the five error categories are reported and handled.
