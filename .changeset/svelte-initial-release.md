---
'@makoojs/svelte': minor
---

- feat: add the Svelte adapter `svelteAdapter` and the `useInjection()`, `useAttachedListener(name)`, and `useListener(name)` helpers; Svelte components are not detected at build time, so declarations pass `adapter: svelteAdapter`
