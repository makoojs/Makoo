---
description: Integrate Makoo into an existing Vite project by configuring the Vite plugins, scripts, and entry file.
---

# Add Makoo to an Existing Project

Follow these steps to integrate Makoo into an existing Vite project manually. For a brand-new project, use the interactive scaffold in [Create Your First Makoo Script](./getting-started.md).

Requirements:

- ESM enabled (`"type": "module"` in `package.json`)
- Node.js: 20.x at 20.19 or later, or 22.12 or later (21.x is not supported)
- Vite: 8.x at 8.2.2 or later
- Framework: Vue `>=3.3`, React and React DOM `>=19`, Preact `>=10`, or Svelte `^5.13.0`

## 1. Install Dependencies

::: code-group
```sh [Vue]
pnpm add @makoojs/core @makoojs/vue vue
pnpm add -D @makoojs/cli vite esbuild @vitejs/plugin-vue typescript @types/node vue-tsc
```
```sh [React]
pnpm add @makoojs/core @makoojs/react react react-dom
pnpm add -D @makoojs/cli vite esbuild @vitejs/plugin-react typescript @types/node @types/react @types/react-dom
```
```sh [Preact]
pnpm add @makoojs/core @makoojs/preact preact
pnpm add -D @makoojs/cli vite esbuild @preact/preset-vite typescript @types/node
```
```sh [Svelte]
pnpm add @makoojs/core @makoojs/svelte svelte
pnpm add -D @makoojs/cli vite esbuild @sveltejs/vite-plugin-svelte svelte-check typescript @types/node
```
:::

## 2. Configure Vite

Register your framework plugin and `makoo()` in `vite.config.ts`:

::: code-group
```ts [Vue]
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
```ts [React]
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { makoo, makooDev } from '@makoojs/cli';

export default defineConfig({
  plugins: [
    react(),
    makoo({
      entry: './src/main.ts',
      app: { name: 'my-script', version: '0.0.1' },
      monkey: { userscript: { match: ['https://example.com/*'] } }
    }),
    makooDev()
  ]
});
```
```ts [Preact]
import { defineConfig } from 'vite';
import preact from '@preact/preset-vite';
import { makoo, makooDev } from '@makoojs/cli';

export default defineConfig({
  plugins: [
    preact(),
    makoo({
      entry: './src/main.ts',
      app: { name: 'my-script', version: '0.0.1' },
      monkey: { userscript: { match: ['https://example.com/*'] } }
    }),
    makooDev()
  ]
});
```
```ts [Svelte]
import { defineConfig } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { makoo, makooDev } from '@makoojs/cli';

export default defineConfig({
  plugins: [
    svelte(),
    makoo({
      entry: './src/main.ts',
      app: { name: 'my-script', version: '0.0.1' },
      monkey: { userscript: { match: ['https://example.com/*'] } }
    }),
    makooDev()
  ]
});
```
:::

- `makoo()` bundles the userscript and tags exported Vue, React, and Preact components at build time so `inject()` and `injectEach()` can resolve their adapters automatically; Svelte declarations pass `adapter: svelteAdapter` explicitly. See [Project Configuration](./configuration.md) for all options.
- `makooDev()` is optional and adds a live injection status view to the development terminal; see [Local Development](./development.md).
- `vite.config.ts` runs in Node. Browser-only APIs such as `document` and GM APIs belong in your `entry` module and the files it imports.

## 3. Add Project Scripts

Add the CLI commands to `scripts` in `package.json`:

```json
{
  "dev": "makoo dev",
  "build": "makoo build",
  "preview": "makoo preview"
}
```

## 4. Write the Entry

Create `src/main.ts`:

::: code-group
```ts [Vue]
import { createMakoo, inject } from '@makoojs/core';
import App from './App.vue';

const core = createMakoo();
core.apply([
  inject({ name: 'app', injectAt: 'body', component: App })
]);
```
```ts [React]
import { createMakoo, inject } from '@makoojs/core';
import App from './App';

const core = createMakoo();
core.apply([
  inject({ name: 'app', injectAt: 'body', component: App })
]);
```
```ts [Preact]
import { createMakoo, inject } from '@makoojs/core';
import App from './App';

const core = createMakoo();
core.apply([
  inject({ name: 'app', injectAt: 'body', component: App })
]);
```
```ts [Svelte]
import { createMakoo, inject } from '@makoojs/core';
import { svelteAdapter } from '@makoojs/svelte';
import App from './App.svelte';

const core = createMakoo();
core.apply([
  inject({ name: 'app', injectAt: 'body', component: App, adapter: svelteAdapter })
]);
```
:::

For TypeScript projects, include Vite's client type declarations in a `.d.ts` file covered by `tsconfig` (such as `src/vite-env.d.ts`) so static asset imports type-check cleanly:

```ts
/// <reference types="vite/client" />
```

In Svelte projects, run `svelte-check --tsconfig ./tsconfig.app.json` to check `.svelte` files, set `types` to `["svelte", "vite/client"]` in `tsconfig.app.json`, and ensure `include` covers your declaration file (such as `src/vite-env.d.ts` or `env.d.ts`), `src/**/*.ts`, and `src/**/*.svelte`.

## 5. Run

```sh
pnpm dev
```

Open the local URL printed in the terminal to install the development script, then visit a page matched by `@match` to see the mounted component. If nothing appears, check [Troubleshooting](./troubleshooting.md).

## Next Steps

- [Mount Components](./injection.md): select mount targets and configure component declarations.
- [Local Development](./development.md): inspect injection status and diagnostics in the terminal.
- [Project Configuration](./configuration.md): customize userscript metadata and build options.
