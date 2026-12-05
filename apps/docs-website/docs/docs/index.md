---
description: Makoo uses injections to mount components to the page DOM and manage host event listeners and cleanup when pages change.
---

# Makoo Documentation

Makoo adds page features to userscripts through **injections** (mounting components to the page DOM). You write components in Vue or React, then declare where they mount and which host events they listen to. Makoo waits for elements to appear, mounts components, binds events, and cleans up when the site replaces nodes or a feature stops. The development server and userscript build are provided by Vite and `vite-plugin-monkey`.

Tampermonkey, Violentmonkey, and ScriptCat are supported. You need to know JavaScript, CSS selectors, and how to write components in your chosen framework.

## Start Here

For your first time, complete the two tutorials in order:

1. [Create Your First Makoo Script](./getting-started.md): create a project, install the development script, and see your first component on a page.
2. [Build a Toggleable Tool Panel](./tutorial.md): listen to the page title, then close and reopen the panel.

If you already have a Vite project, see [Add Makoo to an Existing Project](./installation.md).

## Read as Needed

| You want to | Read |
| --- | --- |
| Complete a specific task | How-to guides: [Mount Components](./injection.md), [Listen to Page Events](./listeners.md), [Control Injections](./control.md), [Read Injection Status](./status.md), [Handle Node Replacement](./reinject.md) |
| Configure, debug, and release | [Project Configuration](./configuration.md), [Local Development](./development.md), [Build and Preview](./build.md), [Troubleshooting](./troubleshooting.md) |
| Understand why it works this way | [Core Concepts](./concepts.md), [Injection Lifecycle](./lifecycle.md), [Error Categories and Handling](./errors.md), [Hot Updates](./hmr.md) |
| Look up parameters, return values, and types | [API Reference](../api/core.md) |

## When to Use It

When a userscript places components in several locations, listens to events on site elements, and has to deal with asynchronously loaded DOM, node replacement in single-page apps, and resource release, Makoo manages all of this in one place.

If you only change an element once when the page loads, the native DOM API is usually enough.

## Package Roles

| Package | Runs in | Purpose |
| --- | --- | --- |
| `@makoojs/core` | Browser | Create Core instances, declare injections, read status, and control execution |
| `@makoojs/vue` / `@makoojs/react` | Browser | Provide framework adapter objects and hooks for use inside components |
| `@makoojs/cli` | Node | The `makoo()` and `makooDev()` Vite plugins and the `dev` / `build` / `preview` commands |
| `@makoojs/cli/monkey` | Browser | Call the script manager's GM APIs |
| `@makoojs/create-makoo` | Node | Create new projects |
