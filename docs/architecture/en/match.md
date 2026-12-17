# match and Appearance: The Sole DOM Primitive

Components, Each Injections, and listeners do not implement separate DOM tracking; all three delegate to `match`, which operates in `first` or `all` mode:

| Dimension | `first` | `all` |
|---|---|---|
| Used by | Component, Standalone Listener, Attached Listener | Each Injection |
| Concurrent live Appearances | At most 1 | 1 per accepted element |
| Supervision | `escalate` (a failed Appearance or cleanup failure fails the round) | `isolate` (one Child failing leaves other Children and the group running) |
| Wait timeout | Yes, 15s default, configurable via `timeout` | None; 0 matches stays collecting |
| After a clean leave | Once the Appearance seals, rescans immediately if `reinject` is enabled; otherwise fails the round with `MAKOO_TARGET_DETACHED` | Ends that Child; if the element reconnects later, a new Child can be created |
| Appearance stops itself | Ends only that Appearance; the next scan may match the element again (no public API stops it alone) | Element will not be rematched in this round (even if it leaves and returns) until the group restarts |
| Appearance fails | Fails the round | Element is marked failed and not retried until it disconnects from the DOM |

Shared behaviors across both modes:

- **Single observer**: a Core Instance creates one `MutationObserver` watching `childList` and `attributes` (text-only changes are ignored). Each batch of mutations dispatches to all subscribed `match` instances inside one operation; each `match` also performs an initial synchronous scan on start.
- **Element filtering**: scans select eligible matches, skipping disconnected elements, elements that already have an entry (live, ending, or failed), elements individually stopped in the current round (`all` mode), elements inside an excluded container (preventing a component from matching its own container), and residue-locked elements. Per-round failed and stopped marks are scoped to that `match` instance (a failed mark clears once the element is observed disconnected), whereas residue locks belong to the Core Instance and persist across rounds and re-applies. In `first` mode, an ending Appearance stays in `entries` until it seals, so no new target is mounted while the previous mount is still unmounting; after a clean leave, reinject rescanning or `MAKOO_TARGET_DETACHED` runs only once the Appearance seals. If `first` mode times out and the most recent scan skipped locked elements, the timeout error's `details` includes `lockedSkipped` with that scan's count.
- **Leave detection**: checks only whether the element is still connected to the DOM (`isConnected`); it does not re-check selector matching. For components and Children, the Mount Layer watches for host-side container removal or relocation outside the mount target (including while an asynchronous mount is in flight) and feeds that signal into the same Appearance via `leave()`.
- **Wait clock**: armed whenever no non-ended Appearance exists while the Scope is live (so an in-flight mount does not trigger a wait timeout, whereas an ending Appearance during teardown does allow the wait clock to run); scans while a timer is already running do not reset it. The timer clears on a scan that finds a live Appearance or during Scope cleanup; if it fires while the Scope is already ending, the callback returns without failing the Scope again.
- **Cleanup failure and locking**: any Appearance ending with cleanup errors always residue-locks its element. In `first` mode, cleanup failure does not trigger `reinject`; it escalates and fails the round.
- **When an Appearance is started**: `appearances()` (which drives active status and Each's `children`) includes an Appearance only once its Scope is started (`isStarted`, meaning every start step including asynchronous `mount` has finished with the Scope still live). While a mount is in flight, the Appearance is not yet in `appearances()`.
