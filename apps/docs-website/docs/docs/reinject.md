---
description: Configure how components and listeners recover after a page replaces their mount targets.
---

# Handle Node Replacement

When a single-page app switches views or re-renders a list, it may remove a mount target and create a new element. This page explains how to make components and listeners recover after their targets are replaced.

## Confirm the Target Has Left

Read the injection object's status and error directly:

```ts
const toolbar = core.injection('toolbar');
console.log(toolbar.status, toolbar.lastError?.code);
```

`MAKOO_TARGET_DETACHED` means the mount target or component container has become disconnected from the page. If an attached listener target leaves and cannot be recovered, the owning component ends with `MAKOO_ATTACHED_LISTENER_FAILED`.

## Make the Component Mount Again

Set `reinject: true` in the component declaration:

The following snippet assumes that `core` exists and `inject`, `vueAdapter`, and `Toolbar` are imported.

```ts
inject({
  name: 'toolbar',
  injectAt: '#header .actions',
  adapter: vueAdapter,
  component: Toolbar,
  reinject: true
});
```

After the mount target or component container leaves, Core cleans up the old round and looks for a new target. If the target is temporarily missing, the injection status is `waiting`; after `timeout`, it fails with `MAKOO_TARGET_WAIT_TIMEOUT`.

Remounting creates a new component instance and resets its internal state. Keep data that needs to persist outside the component, then pass it in through props or shared data.

If a replacement target is found immediately after cleanup succeeds, the status may go directly to `mounted` during the same call. Subscribers are not guaranteed to see a temporary `waiting` status.

## Make an Attached Listener Rebind

An attached listener uses its owning component's `reinject` setting and cannot set this field separately. When recovery is enabled on the component and an attached listener's target is replaced, Core looks for the target and binds the listener again. The following snippet assumes `inject`, `listen`, `reactAdapter`, `PlayerPanel`, and `onPlay` are imported:

```ts
inject({
  name: 'player-panel',
  injectAt: 'body',
  adapter: reactAdapter,
  component: PlayerPanel,
  reinject: true,
  listeners: [
    listen({
      name: 'video-play',
      listenAt: 'video',
      type: 'play',
      callback: onPlay
    })
  ]
});
```

If attached-listener recovery fails, the owning component ends with `MAKOO_ATTACHED_LISTENER_FAILED`.

## Make a Standalone Listener Rebind

Set `reinject: true` on the standalone listener:

The following snippet assumes `listen` is imported and `onKey` is defined.

```ts
listen({
  name: 'shortcut',
  listenAt: '#editor',
  type: 'keydown',
  callback: onKey,
  reinject: true
});
```

The status and errors of a standalone listener affect only that listener. By default, recovery is disabled, and when its target leaves it fails with `MAKOO_TARGET_DETACHED`.

## How Each Child Injections Handle Leaving

An Each Injection has no `reinject` or wait timeout. After a Child Injection leaves the page cleanly, it becomes `idle` and retires from `children`. A new matching element that appears later gets a new Child Injection.

If an element is reinserted after leaving the page but before Core observes that it is disconnected, the existing Child Injection continues running. See [Injection Lifecycle](./lifecycle.md).

## Next Steps

- [Read Injection Status](./status.md): observe `status` and `lastError` during recovery.
- [Control Injections](./control.md): manually stop or restart a failed injection.
- [Troubleshooting](./troubleshooting.md): diagnose missing targets and residue locks.
