---
'@makoojs/vue': minor
---

- breaking: replace the `createVueAdapter()` factory with the shared `vueAdapter` object, passed directly in declarations as `adapter: vueAdapter`; the adapter registry is removed

- breaking: replace `useMakooComponent()` with three composables: `useInjection()` for the injection's commands, `useAttachedListener(name)` for an attached listener's reactive status, and `useListener(name)` for a standalone listener's reactive status, error, and commands

- breaking: replace the `VueErrorCode` constants object with the `vueErrors` error table and the `VueError`/`VueErrorCode` types; error codes are now `MAKOO_`-prefixed

- breaking: require `@makoojs/core` `^0.6.0` as a peer dependency
