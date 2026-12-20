---
description: Configure Makoo Vite plugins, userscript metadata, and build options in vite.config.ts.
---

# Project Configuration

Configure your browser entry, app metadata, and userscript build options through `makoo()` in `vite.config.ts` (component and listener declarations live in the browser entry; see [Mount Components](./injection.md)).

The example below uses Vue; swap in the matching Vite plugin for your framework:

| Framework | Vite plugin |
| --- | --- |
| Vue | `@vitejs/plugin-vue` |
| React | `@vitejs/plugin-react` |
| Preact | `@preact/preset-vite` |
| Svelte | `@sveltejs/vite-plugin-svelte` |

```ts [vite.config.ts]
import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';
import { makoo, makooDev } from '@makoojs/cli';

export default defineConfig({
  server: { port: 5173 },
  build: { outDir: 'dist' },
  plugins: [
    vue(),
    makoo({
      entry: './src/main.ts',
      app: {
        name: 'my-script',
        version: '0.0.1',
        description: 'Tools for example.com'
      },
      monkey: {
        userscript: {
          namespace: 'npm/makoo',
          match: ['https://example.com/*']
        }
      }
    }),
    makooDev()
  ]
});
```

## App Metadata

`app` is required: `name` and `version` populate the userscript's `@name` and `@version`, while `description` is optional.

`monkey.userscript` configures remaining userscript header fields such as `namespace`, `match`, permissions (`@grant`, `@connect`), and external resources.

## Page Matching and Element Selectors

`monkey.userscript.match` controls which URLs the script manager loads your script on (for example `https://example.com/*`). Inside your app code, `injectAt` and `listenAt` are CSS selectors used to locate DOM elements on the loaded page.

After editing `monkey.userscript` metadata, verify that the installed script header in your script manager has updated; see [Local Development](./development.md).

## Entry and Project Directory

`entry` points to the browser entry file and accepts either an absolute or relative path. Relative paths resolve against `root` on `makoo()`, or against `process.cwd()` when `root` is omitted.

If you launch commands from outside the project directory, keep Vite's top-level `root` and `makoo({ root })` aligned. For example, when `vite.config.ts` sits in the project root, resolve `fileURLToPath(new URL('.', import.meta.url))` and pass it to both Vite and `makoo()`.

Browser-only globals such as `document` and GM APIs must only run inside `entry` and the modules it imports, never inside `vite.config.ts`.

## Development and Build Options

| Option | Location |
| --- | --- |
| Dev server port, host, strictPort | Top-level Vite `server` |
| Output directory, JS minification | Top-level Vite `build` |
| Preview server port, host | Top-level Vite `preview` |
| Output file name, `.meta.js` output, external globals | `monkey.build` in `makoo()` |
| Auto-open install page, dev script name prefix | `monkey.server` in `makoo()` |
| Build-time adapter auto-detection (Vue, React, Preact) | `autoAdapter` in `makoo()` (default `true`) |
| Terminal injection status view | Add `makooDev()` to `plugins` |

- Source maps, the assets directory, CORS, and related bundler settings are fixed by `vite-plugin-monkey` and cannot be overridden in top-level Vite config; build output is unminified by default. See [Settings Determined by vite-plugin-monkey](../api/vite.md#settings-determined-by-vite-plugin-monkey).
- The development script name defaults to `server:${app.name}` (for example `server:my-script`). Pass a function to `monkey.server.prefix` to customize the prefix, or pass a string to replace the entire development script name; see [Defaults and Field Constraints](../api/vite.md#defaults-and-field-constraints).
- Override ports or output directories for a single run via CLI flags such as `pnpm exec makoo dev --port 5174`; omitted flags fall back to `vite.config.ts`. See [CLI Commands](../api/cli.md).

## Using React and Preact Together

When a project mixes React and Preact components, both Vite plugins process every `.jsx` and `.tsx` file by default. Add the following two settings so each framework compiles its own JSX:

```ts [vite.config.ts]
import react from '@vitejs/plugin-react';
import preact from '@preact/preset-vite';

export default defineConfig({
  plugins: [
    react(),
    preact({ reactAliasesEnabled: false }),
    makoo({ /* ... */ })
  ]
});
```

```tsx [src/ReactBadge.tsx]
/** @jsxImportSource react */
import { useState } from 'react';

export default function ReactBadge() {
  const [count, setCount] = useState(0);
  return <button onClick={() => setCount(count + 1)}>{count}</button>;
}
```

- `reactAliasesEnabled: false`: disables `@preact/preset-vite`'s default aliasing of `react` and `react-dom` to `preact/compat`. When left at `true`, every React component in the project runs on Preact and is detected as a Preact component.
- `/** @jsxImportSource react */` at the top of each React component file: compiles that file's JSX to React elements. Without this pragma, JSX compiles to Preact elements while hooks still come from React, causing `inject()` to throw `MAKOO_ADAPTER_UNRESOLVED` with `status: 'ambiguous'`; passing `adapter: reactAdapter` will not work either because React cannot render Preact elements.

Preact component files require no extra configuration.

## External Dependencies and Permissions

`monkey.build.externalGlobals` externalizes packages into `@require` globals, and `cdn` helpers generate their CDN URLs. This applies only during `makoo build`; `pnpm dev` always serves your locally installed packages.

`monkey.build.autoGrant` defaults to `true`, scanning your bundle at build time to infer GM permissions and write them into the `.user.js` header. Because the development script always declares `@grant *`, verify the generated `@grant` list in your production output whenever you use GM APIs. For GM helpers, see [Userscript API](../api/monkey.md).

For all options, defaults, and exported types, see the [Vite Plugin Reference](../api/vite.md).
