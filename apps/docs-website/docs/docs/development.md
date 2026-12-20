---
description: Run the local dev server, install the development script, and inspect injection status and diagnostics in the terminal.
---

# Local Development

During local development, Vite runs the dev server in your terminal while the browser's script manager loads the development script on matching pages and fetches modules from the local server.

## Start the Development Server

```sh
pnpm dev
```

Your project's `dev` script runs `makoo dev`. Pass CLI flags for one-off overrides such as `pnpm exec makoo dev --port 5174`; any omitted flags fall back to `vite.config.ts`. For all flags, see [CLI Commands](../api/cli.md).

## Install the Development Script

1. Open the local install URL printed in the terminal and confirm installation in your script manager.
2. Open a target page matched by `monkey.userscript.match`.

Because the development script loads code from the local server, keep `pnpm dev` running while developing. After changing userscript header fields such as `@match`, verify that the development script has updated in your script manager, or reopen the install URL to reinstall it.

For how code edits update the page, see [Hot Updates](./hmr.md).

## View Injection Status in the Terminal

Keep `makoo(...)` in the `plugins` array of `vite.config.ts` and add `makooDev()` to enable the live status view in the terminal (shown below with Vue; see [Project Configuration](./configuration.md) for other frameworks):

```ts
import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';
import { makoo, makooDev } from '@makoojs/cli';

export default defineConfig({
  plugins: [
    vue(),
    makoo({
      entry: './src/main.ts',
      app: { name: 'my-script', version: '0.0.1' },
      monkey: { userscript: { match: ['https://example.com/*'] } }
    }),
    makooDev()
  ]
});
```

Scaffolded projects do not include `makooDev()` by default; add it when you want terminal inspection. It runs only in the dev server and has no effect on production builds:

- Without `makooDev()`, the terminal prints Makoo's startup banner (version and URLs) followed by standard Vite output and shortcuts.
- With `makooDev()`, running `vite` directly shows the same interactive terminal UI as `makoo dev`.

The browser page reports status over a dedicated bridge port (`9999` by default). If another dev server already occupies that port, the terminal prints a warning and disables status reporting while Vite continues running; pass a custom port via `makooDev({ port })`. See [`makooDev()`](../api/vite.md#makoodev).

Once you open a matching page, the `Runtime` line on the terminal home screen displays the number of connected Core instances (a single page with multiple Core instances opens one connection per instance). Press `t` to open the injections view:

```text
Runtime 1/1 · Client 1 · Makoo1

Makoo Injections

STATUS        NAME      KIND
● mounted     panel     component
  ● bound       └ site-button  attached listener
● collecting  cards     component each
  ● failed      └ cards#5      child
    MAKOO_MOUNT_FAILED: Failed to mount "cards#5"
  ● mounted     └ cards#0      child
  ● mounted     └ cards#1      child
  ● mounted     └ cards#2      child
  ● mounted     └ cards#3      child
  … 1 more
● failed      shortcut  standalone listener
  MAKOO_TARGET_WAIT_TIMEOUT: Timed out waiting for listener "shortcut"

9 injections · 6 mounted · 1 collecting · 2 failed
```

How to read the view:

- **Header line**: shows the active instance index, client ID, and instance name; press `n` to cycle through multiple Core instances.
- **Top-level injections and attached listeners**: each top-level injection occupies one row, with attached listeners indented beneath their owning component. When a top-level injection is `failed`, an indented line below it shows the `lastError` code and message (truncated when long).
- **Each Child Injections**: each `injectEach()` group shows up to 5 Child rows (`└ <group>#<sequence>`) by default, listing failed Children (and their indented error lines) before mounted Children, with any remaining count summarized as `… N more`. Failed Children stay in `children` while their elements remain connected and appear in the table.
- **Summary line**: totals top-level injections and all Children (including collapsed rows) by status; attached listeners are excluded from the count.
- **Diagnostics**: exceptions thrown by status subscribers, `observe()` callbacks, and host event callbacks appear under `Diagnostics` (up to the 5 most recent entries).

When the page reloads, the previous connection closes and the terminal switches to the new page automatically. `makooDev()` is read-only and never starts, stops, or removes injections; inspect `console.log` output and full error objects in the browser console.

## Terminal Shortcuts

When running in an interactive terminal with `makooDev()`, press keys directly without pressing Enter:

| Key | Action |
| --- | --- |
| `i` | Open the development script install page (shown when available) |
| `t` | Toggle between the injections view and the home screen |
| `n` | Switch to the next connected Core instance |
| `e` | Toggle the Child row limit per Each group between 5 and 20 (on the injections view) |
| `l` | Toggle between the logs view and the home screen |
| `c` | Open the logs view and clear the screen |
| `r` | Restart the Vite dev server |
| `u` | Return to the home screen to view URLs |
| `o` | Open the dev server URL in the default browser |
| `h` | Toggle the keyboard shortcuts help screen |
| `Esc` | Return to the previous screen from help, or back to the home screen from other views |
| `q` / `Ctrl+C` | Quit the dev server |

The `e` shortcut is shown and active only on the injections view when at least one Each group has more than 5 Children. The home screen badges new dev log entries; press `l` to inspect Vite and toolchain logs.

## Non-Interactive Environments

When stdout is redirected or running in CI, interactive views are disabled. With `makooDev()` enabled, the home banner prints once at startup, followed by plain-text lines for connection count changes and dev logs (the injection table is omitted).

## Next Steps

- [Read Injection Status](./status.md): subscribe to injection status and errors in browser code.
- [Troubleshooting](./troubleshooting.md): diagnose connection issues, mount status, and diagnostics.
