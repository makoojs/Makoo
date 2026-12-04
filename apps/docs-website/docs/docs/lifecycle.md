---
description: Learn about a Component Injection round, target removal, cleanup order, and residue locks.
---

# Injection Lifecycle

A Component Injection round starts by finding the mount target and ends when the target leaves or the injection is stopped. Cleanup first stops attached listeners, or Child Injections for an Each Injection, then runs the other cleanup work registered during the round in reverse order.

## How a Round Runs

```text
Find the mount target
  ↓
Create a component container
  ↓
Call the adapter to mount the component
  ↓
Find and start attached listeners
  ↓
Component status is mounted
  ↓
Keep checking the mount target and component container
```

When the target does not exist, a Component Injection stays `waiting` and keeps looking until it finds the target or the wait times out. An Each Injection has no wait limit and stays `collecting` when there are no matches.

The wait timeout is measured from when target lookup begins. Changes to the page DOM do not reset the countdown.

`mounted` means the adapter's mount call has returned. It does not mean that the framework has completed its first render. Attached listeners start looking for their targets after the component mounts, so an attached listener can still be `waiting` while the component is `mounted`.

## What Counts as a Mount Target Leaving

After finding a target, Core tracks that element itself. It does not replace the target when the selector or its attributes change. The following events end the current round:

- The mount target becomes disconnected from the page DOM, including when one of its ancestors is removed.
- The component container is removed or moved out of the mount target.
- A listener target becomes disconnected from the page DOM.

If an element is removed and reinserted during the same batch of DOM changes, it is still connected when checked, so the current round continues. Changes to the target's text, attributes, or class do not count as leaving.

## Cleanup Order

When a component round ends, Core stops searching and checking for removal, then cleans up in this order:

1. Stop and unbind attached listeners. For an Each Injection, first end every Child Injection that is still running.
2. Run the other cleanup work for the component's round in reverse registration order, including unmounting the component through the adapter and removing the component container.
3. Collect execution errors and cleanup errors, then update the injection status.

If one cleanup step fails, Core still attempts the remaining steps. The next round starts only after cleanup ends.

## Reasons and Results

| Reason | Result | Status |
| --- | --- | --- |
| `stop()`, cleanup succeeds | Keep the injection registered so it can be started again | `idle` |
| `remove()`, cleanup succeeds | Unregister the injection and free its name | `idle` |
| Target leaves, `reinject` is disabled | End with `MAKOO_TARGET_DETACHED` | `failed` |
| Target leaves, `reinject` is enabled | Look for the target again; wait if it is not found | `waiting` or `mounted` |
| Target leaves, `reinject` is enabled, and the wait times out | End with `MAKOO_TARGET_WAIT_TIMEOUT` | `failed` |
| Execution fails, cleanup succeeds | Keep the registration so it can be started again | `failed` |
| Cleanup fails | Record `MAKOO_INJECTION_CLEANUP_FAILED` and lock the affected elements | `failed` |

Cleanup failure sets a residue lock. A later `start()` is allowed, but skips locked elements. Reloading the page clears the locks.

After a clean leave, if a replacement target is found immediately, subscribers may see only the final `mounted` status and not a temporary `waiting` status. This is still a new round.

## When `start()`, `stop()`, and `remove()` Take Effect

- If `start()` is called while a round is starting or cleaning up, the request waits until the current call finishes. If the round ends with an execution failure or cleanup failure, the deferred start request is discarded.
- Calling `start()` on a running injection has no effect.
- Calling `stop()` cancels a deferred start that has not run yet.
- Calling `stop()` on a running injection ends the current round. If cleanup has started, `stop()` does not change the result of that cleanup.
- `remove()` marks the injection as removed immediately, then unregisters it from the instance when the current call ends. It does not wait for the cleanup result.
- After an ordinary execution failure, `start()` can be called again. `start()` is also allowed after cleanup failure, but it skips elements with residue locks.

## Each Injections and Child Injections

An Each Injection keeps looking for all current matches and creates a Child Injection for each element in document order. It has no wait timeout and stays `collecting` when there are no elements.

- After a Child Injection leaves the page cleanly, it becomes `idle` and retires from the `children` list; if the element returns to the page, it gets a new Child Injection.
- When a Child Injection fails while running, it produces a diagnostic and retires from `children`. It does not change the Each Injection's status. It will not be mounted again while the element remains on the page; when the element leaves and returns, it gets a new Child Injection.
- After `stop()` is called on a Child Injection, its element is not mounted again until the Each Injection is stopped and restarted, even if the element leaves and returns.
- Ending an Each Injection stops looking for matches and cleans up all Child Injections that are still running.

## How Failure Affects the Layer Above

A component round contains its mount target and attached listeners, and an Each Injection round contains multiple Child Injections. When a lower layer fails, one of two rules applies:

- **Propagates upward**: when the lower layer fails or its cleanup errors, the current round of the layer above also ends as `failed`.
- **Stays independent**: the lower layer ends on its own, and the layer above and the other lower layers at the same level keep running.

| Lower layer | Rule | Result when the lower layer fails |
| --- | --- | --- |
| A component's mount target (mount failure, target leaves without `reinject`, cleanup failure) | Propagates upward | The component's round ends as `failed` |
| An attached listener (wait timeout, bind failure, recovery failure, cleanup failure) | Propagates upward | The component ends with `MAKOO_ATTACHED_LISTENER_FAILED`; with only a cleanup failure, it is `MAKOO_INJECTION_CLEANUP_FAILED`. `reinject` is not triggered |
| A standalone listener's target | Propagates upward | The standalone listener's round ends as `failed` |
| A Child Injection | Stays independent | The Child Injection ends on its own and emits a diagnostic; the Each Injection stays `collecting`, and other Child Injections keep running |

Exception: when an Each Injection is stopped or removed, Child Injection cleanup errors are aggregated into the Each Injection, which enters `failed` with `MAKOO_INJECTION_CLEANUP_FAILED`.

Top-level injections stay independent of each other: one injection failing does not end other injections.

## Why Cleanup Failure Locks an Element

Cleanup failure means Core cannot confirm that the old component, container, or event bindings have been removed. Mounting on the same element again could overlap with leftover resources.

Core therefore adds a **residue lock** to elements involved in cleanup failure. The injection itself is not closed, and `start()` is still allowed, but it skips locked elements. Fix the cleanup problem and reload the page to clear the lock.

Residue locks are keyed by injection name: an element locked for one name can still be mounted by an injection with another name. An attached listener's lock applies only to that attached listener under its owning component. Locks belong to a Core instance. If an injection is removed and applied again with the same name, the new injection inherits those locks. Only creating a new Core instance or reloading the page clears them.

## Who Cleans Up Which Resources

- Core finds targets, checks whether they leave, creates and removes component containers, and binds and unbinds host listeners.
- The Vue or React adapter mounts and unmounts components.
- Framework adapters release subscriptions created through Makoo hooks.
- Components release their own timers, global events, requests, and nodes inserted into the page in framework unmount hooks.

Core does not interrupt an event callback that has already started, or undo business side effects that the callback has already produced.

## Next Steps

- [Handle Node Replacement](./reinject.md): configure how components and listeners recover after targets are replaced.
- [Control Injections](./control.md): start, stop, and remove injections in code.
- [Error Categories and Handling](./errors.md): see how execution and cleanup errors are handled.
