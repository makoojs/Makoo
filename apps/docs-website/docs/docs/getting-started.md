---
description: Scaffold a Makoo project and mount your first component into the page DOM.
---

# Create Your First Makoo Script

Walk through scaffolding a Makoo project, installing the development script in your browser, and mounting your first component on `https://example.com/`.

## 1. Create a Project and Start the Development Server

Prerequisites: Node.js 20.19 or later in the 20.x line, or 22.12 or later, pnpm, and an enabled script manager in your browser.

Run the project scaffold:

```sh
pnpm dlx @makoojs/create-makoo
```

Enter `makoo-project` for the project name and `https://example.com/*` for the match URL, select TypeScript and your preferred framework (Vue, React, Preact, or Svelte), keep the remaining defaults, and confirm dependency installation. Then start the dev server:

```sh
cd makoo-project
pnpm dev
```

If you skipped dependency installation during scaffolding, run `pnpm install` before `pnpm dev`.

## 2. Install the Script on the Target Page and Check It

`pnpm dev` prints a local URL for the development script. Open that URL in your browser and confirm installation in your script manager (this page only installs the script; your component does not run here).

Next, open `https://example.com/`. A Makoo card with a counter button appears in the center of the page. Keep `pnpm dev` running while developing.

If the card does not show up, verify that the URL matches `https://example.com/*` and check the browser console, or follow [Troubleshooting](./troubleshooting.md).

## 3. Edit the Component and Observe the Update

Open the component file under `src/injections/hello-world/` (`App.vue` for Vue, `App.tsx` for React or Preact, `App.svelte` for Svelte). Change the heading from `Makoo` to `Hello Makoo` and save.

Switch back to `https://example.com/` and confirm that the heading has updated. Vite and your framework plugin handle hot updates automatically.

## 4. Read the Component Declaration in the Entry

Open `src/main.ts`. In Vue, React, and Preact projects, the `makoo()` Vite plugin tags exported components at build time so `inject()` can resolve the adapter automatically without `adapter`; Svelte components are not tagged at build time, so the Svelte entry passes `svelteAdapter` explicitly:

::: code-group
```ts [Vue]
import { createMakoo, inject } from '@makoojs/core';
import App from './injections/hello-world/App.vue';

const core = createMakoo();
core.apply([
  inject({
    name: 'hello-world',
    injectAt: 'body',
    component: App
  })
]);
```
```ts [React]
import { createMakoo, inject } from '@makoojs/core';
import App from './injections/hello-world/App.tsx';

const core = createMakoo();
core.apply([
  inject({
    name: 'hello-world',
    injectAt: 'body',
    component: App
  })
]);
```
```ts [Preact]
import { createMakoo, inject } from '@makoojs/core';
import App from './injections/hello-world/App.tsx';

const core = createMakoo();
core.apply([
  inject({
    name: 'hello-world',
    injectAt: 'body',
    component: App
  })
]);
```
```ts [Svelte]
import { createMakoo, inject } from '@makoojs/core';
import { svelteAdapter } from '@makoojs/svelte';
import App from './injections/hello-world/App.svelte';

const core = createMakoo();
core.apply([
  inject({
    name: 'hello-world',
    injectAt: 'body',
    component: App,
    adapter: svelteAdapter
  })
]);
```
:::

## Next Steps

- [Build a Toggleable Tool Panel](./tutorial.md): close a component from inside and reopen it with Escape.
- [Core Concepts](./concepts.md): understand declarations, injection objects, and adapter resolution.
- [Build and Preview](./build.md): bundle a distributable `.user.js` file.
