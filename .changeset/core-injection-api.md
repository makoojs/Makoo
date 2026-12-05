---
'@makoojs/core': minor
---

- breaking: pass adapter objects in declarations (`adapter: vueAdapter`) instead of registering adapters by name; `useAdapter()` and the adapter registry are removed, along with the `MAKOO_ADAPTER_*` error codes

- breaking: replace the `command(name)` and `statusHandle(name)` lookups with `injection(name)` and `listener(name)`, which return the flattened injection objects directly

- breaking: flatten injection objects to `kind`/`name`/`status`/`lastError`/`start()`/`stop()`/`remove()`/`subscribe()`; the `command`/`statusHandle` bags, `StateView`, and `getSnapshot()` are removed

- breaking: make `stop()`, `remove()`, and `dispose()` synchronous and return `void`; failures surface through `lastError`, `observe()` notices, and aggregated errors instead of rejections

- breaking: replace the `MakooErrorCode` constants object and `MakooAggregateError` with the `coreErrors` error table, `defineMakooErrors`, and `isMakooError()`; every error carries a readable `category` and typed `details`, and aggregates carry a typed `errors` array

- breaking: restructure the error codes: detach and wait failures unify into `MAKOO_TARGET_DETACHED` and `MAKOO_TARGET_WAIT_TIMEOUT` for both components and listeners, and `MAKOO_LISTENER_NOT_FOUND`/`MAKOO_INJECTION_CLOSED` are removed

- breaking: drop the `Makoo` prefix from declaration and input types (`MakooComponentInput` is now `ComponentInput`, and likewise for the other kinds)

- breaking: rework the `MountAdapter` contract around the flattened injection object; a mount failure with unconfirmed cleanup must throw `MAKOO_MOUNT_CLEANUP_FAILED` with a non-empty `errors` array, which residue-locks the element

- feat: add `injectEach` for mounting one Child Injection per matching element with continuous collection; a failing Child is isolated from the group, and a Child whose element leaves ends quietly without an error

- feat: skip residue-locked elements in future matching and report the count as `lockedSkipped` in `MAKOO_TARGET_WAIT_TIMEOUT` details; locks survive `remove()` and are inherited by same-named re-applied injections

- feat: escalate cleanup failures anywhere in an injection's scope tree, ending it `failed` with a `MAKOO_INJECTION_CLEANUP_FAILED` aggregate

- feat: report throwing event handlers, status subscribers, and observer handlers through the `diagnostic` observation notice instead of failing the injection; the binding or subscription stays alive

- fix: deliver the final status notification when `remove()` consumes a settled outcome
