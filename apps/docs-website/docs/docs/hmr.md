---
description: Learn how Vite and framework plugins update a Makoo page during development.
---

# Hot Updates

How does the script in the browser update after you change code during development? The short answer is that Makoo does not handle hot updates. Vite and the framework plugins do. This page explains why that is enough and the one case where you need to clean up yourself.

## What Happens by Default

| What changed | How it updates |
| --- | --- |
| A Vue single-file component | `@vitejs/plugin-vue` updates it in place inside the component, without re-running the entry |
| A React module that only exports components | React Fast Refresh updates it in place, without re-running the entry |
| A React module that exports non-component content | The update propagates up the dependency chain to the entry, and the whole page reloads |
| The entry `main.ts` or an ordinary module it imports | The whole page reloads |
| Styles | Vite or the framework plugin updates the styles |

On a full page reload, the browser destroys the old page, including the old Core instance, components, and event bindings. The development script runs again on the new page, creating one new instance. When a component updates in place, the entry does not run again, and `createMakoo()` is not called again.

In the default flow, a component does not mount twice after a hot update, and the entry does not need `import.meta.hot.dispose()`. Even if you write it, the entry is not a hot update boundary, so this callback is not called.

## Why Entry Updates Reload the Whole Page

When Vite receives a file change, it walks up the import chain looking for a module that can accept the update. The entry has no importer and doesn't accept updates itself, so Vite tells the browser to reload the whole page.

In development mode, `vite-plugin-monkey` makes the script load the Vite client first and then your entry. The browser reload is therefore a reload of the host page itself. Everything on the old page ends with it.

## Define a Custom Hot Update Boundary

You need to clean up yourself only if you write `import.meta.hot.accept()` and create a Core instance in that module. The update then stops at this module. When the module runs again, it creates a second instance while the old one is still running.

In that case, destroy the old instance in the same module:

```ts
import { createMakoo } from '@makoojs/core';

const core = createMakoo();
// ...apply injection declarations

if (import.meta.hot) {
  import.meta.hot.accept();
  import.meta.hot.dispose(() => core.dispose());
}
```

Makoo does not generate this code for you. Put `createMakoo()` and `apply()` in an ordinary entry module so the default full page reload handles updates.

## Configuration and Dependency Changes

After installing or upgrading dependencies, or changing `vite.config.ts`, check whether Vite restarts automatically. If you need to restart manually, press `r` in the development terminal. After changing script metadata such as `@match`, also confirm that the development script in the script manager has been updated. See [Local Development](./development.md).

## Next Steps

- [Local Development](./development.md): view the development server and terminal status page.
- [Troubleshooting](./troubleshooting.md): diagnose duplicate mounts and development scripts that have not updated.
