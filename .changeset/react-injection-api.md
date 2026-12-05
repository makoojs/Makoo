---
'@makoojs/react': minor
---

- breaking: replace the `createReactAdapter()` factory with the shared `reactAdapter` object, passed directly in declarations as `adapter: reactAdapter`; the adapter registry is removed

- breaking: replace `useComponentCommand`, `useComponentStatus`, and `useComponentStatusHandle` with `useInjection()`, which exposes the injection's commands only (`stop`, plus `remove` outside an Each child) and no longer subscribes to status or accepts selectors

- breaking: replace `useAttachedListenerStatus(name)` with `useAttachedListener(name)`, returning `{ name, status }` without selector overloads

- breaking: rename `useGlobalListener` to `useListener` and return reactive `status` and `lastError` alongside the `start`/`stop`/`remove` commands

- breaking: replace the `ReactErrorCode` constants object with the `reactErrors` error table and the `ReactError`/`ReactErrorCode` types; error codes are now `MAKOO_`-prefixed

- breaking: require `@makoojs/core` `^0.6.0` as a peer dependency
