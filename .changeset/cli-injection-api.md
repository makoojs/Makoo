---
'@makoojs/cli': minor
---

- breaking: remove the makooDev plugin's session surface (`api.session`, `bindDevSession`, `InlineConfigWithSession`); page runtime state now travels over the devframe bridge and stays inside the plugin

- breaking: drop zod runtime validation of the makoo config; malformed fields are no longer reported up front

- feat: take over the dev terminal inside `makooDev()`, in both interactive and non-TTY modes

- feat: report page runtime to the terminal over the devframe bridge (default `127.0.0.1:9999`), rendering one row per `injectEach` child

- feat: validate `makooDev()` options with coded errors `MAKOO_DEV_PORT_INVALID` and `MAKOO_DEV_HOST_INVALID`, and export the `MakooDevOptions` type

- fix: fall back to `__dirname` and `__filename` in the cjs bundle when loading the CLI version and starting the dev bridge

- fix: render full error cause chains in the dev terminal instead of a single cause

- chore: require `@makoojs/core` `^0.6.0` as a peer dependency
