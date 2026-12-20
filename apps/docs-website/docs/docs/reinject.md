---
description: Configure reinject so components and listeners automatically recover when the host page replaces their target elements.
---

# Handle Node Replacement

When a single-page app switches routes or re-renders a list, it often destroys existing DOM nodes and inserts new ones. By default, an injection fails when its target element is removed from the DOM; setting `reinject: true` tells Makoo to look for a replacement target and recover automatically.

## Confirm the Target Has Left

Inspect `status` and `lastError` on the injection object:

```ts
const toolbar = core.injection('toolbar');
console.log(toolbar.status, toolbar.lastError?.code);
```

- `MAKOO_TARGET_DETACHED`: the mount target (or listener target) was removed from the page DOM, or the host page removed or moved the component container out of the mount target.
- `MAKOO_ATTACHED_LISTENER_FAILED`: an attached listener's target was removed without recovery enabled, stopping the owning component.

## Make the Component Mount Again

Set `reinject: true` on the component declaration:

```ts
inject({
  name: 'toolbar',
  injectAt: '#header .actions',
  component: Toolbar,
  reinject: true
});
```

When the mount target or component container leaves the DOM, Core unmounts and cleans up the old component, then searches for a new element matching `injectAt`:

- While cleaning up the old mount, waiting for a new target, and awaiting the adapter's `mount()` Promise, `status` stays `waiting`.
- Once the new target is found and mounted, `status` returns to `mounted`; if no target appears before `timeout`, the injection enters `failed` with `MAKOO_TARGET_WAIT_TIMEOUT`.

Remounting creates a fresh component instance and resets local component state. Keep state that must survive remounts outside the component and pass it in via `props` or an external store.

## Make an Attached Listener Rebind

Attached listeners inherit their owning component's `reinject` setting and cannot configure `reinject` separately. When the component has `reinject: true` and an attached listener's target is replaced, Core automatically searches for the new target and rebinds the event:

```ts
inject({
  name: 'player-panel',
  injectAt: 'body',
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

If an attached listener times out or fails while rebinding, the owning component stops with `MAKOO_ATTACHED_LISTENER_FAILED`.

## Make a Standalone Listener Rebind

Set `reinject: true` directly on a standalone `listen()` declaration:

```ts
listen({
  name: 'shortcut',
  listenAt: '#editor',
  type: 'keydown',
  callback: onKey,
  reinject: true
});
```

A standalone listener's recovery and failure affect only that listener. Without `reinject: true`, removing its target from the DOM causes the listener to fail with `MAKOO_TARGET_DETACHED`.

## How Each Child Injections Handle Leaving

Each Injections do not use `reinject` or a wait timeout; instead, they continuously watch the DOM for matching elements:

- When a matched element is removed from the DOM, its Child Injection unmounts and is removed from `children`.
- When the old Child finishes cleanup, if that element is still connected (or has been reinserted), the Each Injection creates a new Child Injection for it.
- If an element is reinserted before Core observes that it is disconnected, the existing Child Injection continues running. See [Injection Lifecycle](./lifecycle.md#each-injections-and-child-injections).

## Next Steps

- [Read Injection Status](./status.md): observe `status` and `lastError` during recovery.
- [Control Injections](./control.md): manually stop or restart a failed injection.
- [Troubleshooting](./troubleshooting.md): diagnose missing targets and residue locks.
