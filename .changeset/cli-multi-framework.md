---
'@makoojs/cli': minor
---

- feat: tag exported Vue, React, and Preact components in `makoo()` at build time so `inject()` and `injectEach()` can omit `adapter`; Svelte components are not detected and take `adapter: svelteAdapter`

- feat: add the `autoAdapter` option to `makoo()` (default `true`) to turn the tagging off

- feat: show the `stopping` status in the dev terminal

- feat: show Child names in the dev terminal and cap each Each group at 5 Children (20 with `e`), failed ones first

- chore: require `@makoojs/core` `^0.7.0` as a peer dependency
