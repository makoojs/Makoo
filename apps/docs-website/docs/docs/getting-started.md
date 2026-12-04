---
description: Create a Makoo project, inject the first component, and mount it to the page DOM.
---

# Create Your First Makoo Script

This tutorial creates a Makoo project, installs the development script in the browser, and shows the first component on `https://example.com/`. An **injection** is how a component is mounted to a page element.

## 1. Create a Project and Start the Development Server

Prepare Node.js 20.19 or later in the 20.x line, or 22.12 or later, pnpm, and an enabled script manager.

Run the scaffold:

```sh
pnpm dlx @makoojs/create-makoo
```

Enter the project name `makoo-project` and match URL `https://example.com/*`, then choose TypeScript and Vue or React. Keep the other options at their defaults. Confirm dependency installation. Then start the development server:

```sh
cd makoo-project
pnpm dev
```

If you did not install dependencies in the scaffold, run `pnpm install` first.

## 2. Install the Script on the Target Page and Check It

The terminal prints a local address. Open it and confirm the installation on the page shown by the script manager. The install page is only for installing the script, not where the component runs.

After installation, open `https://example.com/`. A Makoo card with a counter button should appear in the center of the page. Keep `pnpm dev` running during development.

If the card does not appear, first check that the address bar matches `https://example.com/*`, then check the browser console. See [Troubleshooting](./troubleshooting.md) for more steps.

## 3. Edit the Component and Observe the Update

Open `src/injections/hello-world/App.vue`, or `App.tsx` in a React project. Change the title `Makoo` to `Hello Makoo` and save.

Return to the target page and confirm that the title has updated. Vite and the framework plugins handle hot updates in the default development flow.

## 4. Read the Component Declaration in the Entry

Open `src/main.ts`. The scaffold passes the adapter object directly to `inject()` without registering the adapter first:

::: code-group
```ts [Vue]
import { createMakoo, inject } from '@makoojs/core';
import { vueAdapter } from '@makoojs/vue';
import App from './injections/hello-world/App.vue';

const core = createMakoo();
core.apply([
  inject({
    name: 'hello-world',
    injectAt: 'body',
    adapter: vueAdapter,
    component: App
  })
]);
```
```ts [React]
import { createMakoo, inject } from '@makoojs/core';
import { reactAdapter } from '@makoojs/react';
import App from './injections/hello-world/App';

const core = createMakoo();
core.apply([
  inject({
    name: 'hello-world',
    injectAt: 'body',
    adapter: reactAdapter,
    component: App
  })
]);
```
:::

Save the file and confirm that the page still shows the updated title. You have run your first component injection on a real page.

## Next Steps

- [Build a Toggleable Tool Panel](./tutorial.md): add a close button and reopen the panel with Escape.
- [Core Concepts](./concepts.md): learn about declarations, injections, and adapter objects.
- [Build and Preview](./build.md): produce a distributable `.user.js`.
