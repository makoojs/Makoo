---
description: Understand how Vite and framework plugins handle component hot module replacement and full-page reloads during development.
---

# Hot Updates

Makoo does not implement its own HMR runtime; during local development, module updates are handled by Vite and your framework's Vite plugin.

## What Happens by Default

| What changed | How it updates |
| --- | --- |
| Vue single-file component (`.vue`) | `@vitejs/plugin-vue` updates the component in place without re-running the entry |
| React module exporting only components | React Fast Refresh updates the component in place without re-running the entry |
| React module exporting non-component values | The update bubbles up the import chain to the entry and triggers a full-page reload |
| Entry `main.ts` or plain TS/JS modules it imports | Triggers a full-page reload |
| Stylesheets | Updated in place by Vite or the framework plugin |

In Preact and Svelte projects, `@preact/preset-vite` and `@sveltejs/vite-plugin-svelte` handle component HMR, while entry modules and stylesheets follow the same rules above.

Under this default setup:

- **On an in-place component update**: the entry module does not re-execute and `createMakoo()` is not called again.
- **On a full-page reload**: the browser reloads the host page, tearing down the old page along with its Core instance, mounted components, and event listeners; the development script then runs once on the fresh page, creating a single new Core instance.

Because of this, components will not mount twice after a hot update, and you do not need `import.meta.hot.dispose()` in `main.ts` (since the entry module is not an HMR boundary, a dispose callback registered there would never run anyway).

## Why Entry Updates Reload the Whole Page

When a file changes, Vite walks up the import graph looking for a module that calls `import.meta.hot.accept()`. Because `main.ts` sits at the root of the graph and does not accept self-updates by default, Vite falls back to a full-page reload.

In development mode, `vite-plugin-monkey` makes the script load the Vite client first and then your entry module, so Vite's reload refreshes the host page itself.

## Define a Custom Hot Update Boundary

Manual cleanup is required only if you explicitly call `import.meta.hot.accept()` inside a module that creates a Core instance. Accepting the update stops propagation at that module and re-executes it in the same page context, which would create a second Core instance alongside the old one.

If you define a custom HMR boundary there, dispose the previous instance in `import.meta.hot.dispose()`:

```ts
import { createMakoo } from '@makoojs/core';

const core = createMakoo();
// ...call core.apply()

if (import.meta.hot) {
  import.meta.hot.accept();
  import.meta.hot.dispose(() => core.dispose());
}
```

In most projects, keeping `createMakoo()` and `apply()` in a plain entry module and relying on full-page reloads is simpler.

## Configuration and Dependency Changes

After installing or upgrading packages or editing `vite.config.ts`, press `r` in the development terminal if Vite does not restart automatically. After changing userscript header fields such as `@match`, also verify that the development script in your script manager has updated; see [Local Development](./development.md).

## Next Steps

- [Local Development](./development.md): run the dev server and inspect injection status in the terminal.
- [Troubleshooting](./troubleshooting.md): diagnose duplicate mounts and outdated development scripts.
