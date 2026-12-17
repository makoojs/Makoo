# Scope Tree: Ownership, Cleanup, and Supervision

Scope is the lifecycle backbone of the runtime, independent of both the DOM and status.

## Rules

- **Spawn and start steps**: creates a child Scope under a parent and runs its start steps in registration order, starting with the synchronous `setup` callback and continuing through any synchronous or asynchronous steps registered via `onStart`. Each step runs inside the owner's operation; leading synchronous steps finish before creation returns, while any step returning a Promise is awaited before the next runs. Once every start step finishes with the Scope still live, the Scope becomes started (`isStarted`) and invokes `changed` (steps registered via `onStart` after this point do not run); if the Scope ends while starting, remaining start steps are skipped. A Scope spawned on an already-ended parent is born ended (reason `stopped`) and never runs its `setup`.
- **Owner**: each Scope tree has one owner, the State Tree. Creating the root supplies three services shared by the whole tree: the instance-level scope-callback depth counter and operation (used for every start step and asynchronous teardown step), plus a per-injection `changed` callback invoked whenever any Scope in the tree finishes starting, starts ending, or seals.
- **Cleanup registration**: a cleanup may return a Promise. Until a Scope seals, cleanups are pushed onto a stack, so one registered while the Scope is ending still runs before it seals; on a sealed Scope, the registered cleanup is invoked immediately without awaiting, error collection, or callback-depth counting.
- **Teardown order**: ending a Scope is always asynchronous and proceeds strictly in this order:
  1. mark as ended (preventing re-entry) and call `changed`;
  2. end all child Scopes with reason `stopped` in parallel, and wait until every one has sealed;
  3. if the Scope has not finished starting, wait for its in-flight start step to settle (so an in-flight mount can finish registering its unmount before cleanups run);
  4. run this Scope's own cleanups one at a time in **reverse registration order**, each inside the owner's operation and awaited without a timeout before the next; a throw or rejection is collected without aborting remaining cleanups.
- **Sealing**: once its teardown has finished, a Scope seals inside the owner's operation, never earlier than the next microtask, so its `setup` frame has always exited. On sealing, in order:
  1. the outcome (`reason`, `error`, `cleanupErrors`) is fixed as a sealed snapshot, the `ended` callback runs, then `changed` is called;
  2. the Scope detaches from its parent, and its cleanup errors join the parent's outcome under the supervision rules. An ending parent waiting on its children then resumes its own teardown.
- **Start step throwing**: if `setup` or any start step throws or rejects, the Scope ends as `failed` with that error. If the step ended its own Scope before failing, the outcome still fails with that error, unless it already carries one.
- **Supervision** (chosen at spawn time):
  - `escalate`: if a child seals with an execution error or cleanup errors while its parent is live, the parent ends as `failed`; if the parent is already `ending` without an execution error, an escalating child sealing with an execution error also upgrades the parent's pending outcome to `failed`. An execution error may be mapped during escalation (for example, an Attached Listener failure maps to `MAKOO_ATTACHED_LISTENER_FAILED`), while the child's own outcome keeps the original error; cleanup-only escalation is not mapped.
  - `isolate`: a child ending on its own does not affect a live parent.
  - One invariant holds under both policies: **whenever a child seals while its parent is ending, its cleanup errors fold into the parent's outcome**.
- **No control calls inside scope callbacks**: while any scope callback of that Core Instance is on the stack (`setup`, the synchronous portion of each start step including `adapter.mount` before its first `await`, the synchronous portion of each cleanup including `adapter.unmount` before its first `await`, or seal reporting), calling `start()`, `stop()`, or `remove()` on any injection (including a Child's `stop()`), or `dispose()`, throws `MAKOO_CALL_INSIDE_SCOPE_CALLBACK`. Code after an `await` inside an async start step or cleanup is no longer on that stack and is not restricted.

## Scope Hierarchy by Injection Kind

**Component**

```mermaid
flowchart TD
    CR["Root Scope: one round"] -->|"match first · escalate"| CA["Appearance Scope: mount target<br/>component container · framework mount"]
    CA -->|"attached listener round · escalate<br/>maps failure to ATTACHED_LISTENER_FAILED"| LR["Attached Listener Scope: one round"]
    LR -->|"match first · escalate"| LA["Appearance Scope: listener target<br/>event binding"]
```

**Each Injection**

```mermaid
flowchart TD
    ER["Root Scope: one round"] -->|"match all · isolate"| EA1["Appearance Scope: Child 1"]
    ER -->|"match all · isolate"| EA2["Appearance Scope: Child 2"]
```

**Standalone Listener**

```mermaid
flowchart TD
    SR["Root Scope: one round"] -->|"match first · escalate"| SA["Appearance Scope: listener target<br/>event binding"]
```

Because child Scopes end first and own cleanups run in reverse registration order, ending a Component's Appearance tears resources down in a fixed sequence:

1. all Attached Listener Scopes end (unbinding host events and stopping listener observation);
2. `adapter.unmount` unmounts the framework component;
3. the component container is removed from the DOM;
4. container detachment watching stops;
5. the container is removed from the match exclusion set.
