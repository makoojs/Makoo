---
description: Makoo mounts frontend components into the host page DOM and manages host event listeners and cleanup as pages change.
---

# Makoo Documentation

Makoo is a userscript development framework for Tampermonkey, Violentmonkey, and ScriptCat. You write components in Vue, React, Preact, or Svelte, then declare where they mount and which host events they listen to. Makoo waits for target elements to appear, mounts your components, binds events, and cleans up when the host page replaces nodes or a feature stops. Local development and userscript builds run on Vite and `vite-plugin-monkey`.

Before starting, you should be familiar with JavaScript, CSS selectors, and writing components in your chosen framework.

## Start Here

If you are new to Makoo, walk through these two tutorials in order:

1. [Create Your First Makoo Script](./getting-started.md): scaffold a project, install the development script, and mount your first component on a page.
2. [Build a Toggleable Tool Panel](./tutorial.md): listen to a host element, close the panel from inside the component, and reopen it with a keyboard shortcut.

To integrate Makoo into an existing Vite setup, see [Add Makoo to an Existing Project](./installation.md).

## Read as Needed

| You want to | Read |
| --- | --- |
| Complete a specific task | How-to guides: [Mount Components](./injection.md), [Listen to Page Events](./listeners.md), [Control Injections](./control.md), [Read Injection Status](./status.md), [Handle Node Replacement](./reinject.md) |
| Configure, debug, and release | [Project Configuration](./configuration.md), [Local Development](./development.md), [Build and Preview](./build.md), [Troubleshooting](./troubleshooting.md) |
| Understand why it works this way | [Core Concepts](./concepts.md), [Injection Lifecycle](./lifecycle.md), [Error Categories and Handling](./errors.md), [Hot Updates](./hmr.md) |
| Look up parameters, return values, and types | [API Reference](../api/core.md) |

## When to Use It

Makoo fits userscripts that mount interactive UI across multiple locations, listen to events on host elements, and need reliable handling for async DOM rendering, node replacement in single-page apps, and cleanup.

If a script only tweaks an element once on page load, native DOM APIs are usually simpler.

## Package Roles

| Package | Runs in | Purpose |
| --- | --- | --- |
| `@makoojs/core` | Browser | Create Core instances, declare injections, inspect status, and control execution |
| `@makoojs/vue` / `@makoojs/react` / `@makoojs/preact` / `@makoojs/svelte` | Browser | Framework mount adapters and in-component hooks |
| `@makoojs/cli` | Node | `makoo()` and `makooDev()` Vite plugins, plus the `dev`, `build`, and `preview` commands |
| `@makoojs/cli/monkey` | Browser | Call the script manager's GM APIs |
| `@makoojs/create-makoo` | Node | Create new projects |
