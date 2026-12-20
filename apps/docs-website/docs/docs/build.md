---
description: Bundle an installable userscript and verify the production output on target pages with the preview server.
---

# Build and Preview

Once local development is complete, run `makoo build` to bundle a `.user.js` file and `makoo preview` to install and test the built script on target pages.

## Build Script

```sh
pnpm build
```

Your project's `build` script runs `makoo build`. Scaffolded TypeScript projects run a type check first (`vue-tsc -b`, `svelte-check`, or `tsc -b`) and abort the build if type errors are found.

Default framework bundling in scaffolded projects:

- **Vue / React**: production output loads the framework via `@require` (Vue from jsDelivr, React from `umd-react`), whereas development uses your locally installed packages.
- **Preact / Svelte**: production output bundles the framework directly into the userscript.

See [External Dependencies and Permissions](./configuration.md#external-dependencies-and-permissions) to customize external globals.

Vite's `build.outDir` controls the output directory (`dist` by default). The output file name defaults to `${app.name}.user.js` (for example `dist/my-script.user.js` when `app.name` is `'my-script'`) and can be customized via `monkey.build.fileName`. A companion `.meta.js` file is emitted only when metadata file generation is configured.

## Check the Metadata

Inspect the userscript header at the top of the generated `.user.js` file and verify that:

- `@name` and `@version` match your release
- `@match` covers all target URLs
- `@grant`, `@connect`, `@require`, and `@resource` include all required permissions and assets

Because the development script always declares `@grant *` while production `@grant` entries are inferred from your bundle, always check the generated `.user.js` header when using GM APIs (see [Project Configuration](./configuration.md)).

## Preview and Install

```sh
pnpm preview
```

`makoo preview` serves the build output directory locally:

- When the directory contains a single `.user.js`, opening the printed URL redirects straight to that file and triggers your script manager's install prompt.
- When multiple `.user.js` files exist, the page lists them for selection.

Before testing the production script, disable the corresponding development script (`server:...`) in your script manager so the two scripts do not mount duplicate components. Production output runs standalone without the local dev server.

## Custom Directories and Debug Builds

```sh
pnpm exec makoo build --outDir release
pnpm exec makoo preview --outDir release
```

Pass the same `--outDir` to both `build` and `preview`. `preview` does not compile source files; rebuild first whenever you change source code.

Production JS is left unminified by default so you can inspect the output directly when debugging build-only issues (`vite-plugin-monkey` disables source maps, so `--sourcemap` has no effect). Pass `--minify` when you want a smaller bundle:

```sh
pnpm exec makoo build --minify
```

See [CLI Commands](../api/cli.md) for all CLI flags.

## Distribution

Host the generated `.user.js` file on a static site, GitHub Releases, or a userscript hosting service. When users open the `.user.js` URL, their script manager prompts them to install it.
