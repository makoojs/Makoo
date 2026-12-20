---
'@makoojs/core': minor
---

- breaking: make the `MountAdapter` contract asynchronous: `mount` returns `Promise<THandle>` and `unmount` returns `Promise<void>`; Core awaits both without a timeout, a Component stays `waiting` (an Each Child `idle`) until `mount` settles, and teardown waits for a pending `mount` before unmounting

- breaking: finish `stop()`, `remove()`, and `dispose()` asynchronously; they still return `void`, but the injection stays in the new `stopping` status until its unmount settles, and a `start()` issued meanwhile runs after that

- breaking: add `stopping` to the Component, Each, Child, and Listener status unions

- breaking: emit `injection-removed` only after the injection's teardown finishes, and `instance-disposed` only after every removal has finished; the name stops resolving as soon as `remove()` is called

- breaking: throw `MAKOO_CALL_INSIDE_SCOPE_CALLBACK` when `apply()`, `start()`, `stop()`, `remove()`, a Child's `stop()`, or `dispose()` is called inside a scope callback (setup or the synchronous part of a cleanup)

- breaking: keep failed Children in an Each Injection's `children` until their element leaves; they no longer emit a `diagnostic` notice, and the notice drops its `child` field

- feat: make `adapter` optional in `inject()` and `injectEach()`; without it the adapter comes from the tag `makoo()` writes on the component at build time, and an unresolvable component throws `MAKOO_ADAPTER_UNRESOLVED` at the call with `details.status` `untagged`, `ambiguous`, or `not-installed`

- feat: start a same-name injection applied while the removed one is still stopping only after that teardown finishes

- feat: notify injection subscribers when a field the injection exposes changes, such as an Each Injection's `children`

- feat: add `MAKOO_ATTACHED_LISTENER_NOT_FOUND`, thrown by the framework packages when a component asks for an attached listener its injection does not declare
