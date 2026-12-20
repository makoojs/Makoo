---
name: makoo-best-practices
description: Use when building, reviewing, or refactoring Makoo-powered userscript projects and an agent needs high-level guidance for browser entries, injections, host listeners, framework adapters (Vue, React, Preact, Svelte), DOM mounting, reinjection, HMR, or Vue plugin setup.
license: MIT
---

# Makoo Best Practices

Use this skill when working on a downstream project that uses Makoo to build userscripts or injection-based page enhancements. It is a high-level guardrail for idiomatic Makoo usage.

Do not use this skill for developing the Makoo framework/monorepo itself; use the Makoo framework development skill for that. For detailed entry and module decisions, also use the Makoo injection workflow skill.

## Core Rule

`createMakoo()`, `inject()`, `injectEach()`, and `listen()` handle runtime composition, while framework components own the UI. A project typically organizes files like this:

```txt
src
|-- main.ts
`-- injections
    `-- toolbar-button
        |-- App.tsx
        `-- style.css
```

Create a Core Instance, declare injections with `inject()`, `injectEach()`, and `listen()`, then pass them to `apply()`. Point `makoo({ entry })` at the application module.

Do not use `querySelector()` plus `appendChild()` and framework mount calls as the primary injection flow. Small DOM reads inside components are still fine for measurement, focus management, or host-page interop.

## Compose Injections Explicitly

```ts
import { createMakoo, inject, listen } from '@makoojs/core';
import ToolbarButton from './injections/toolbar-button/App';

const core = createMakoo();

core.apply([
	inject({
		name: 'toolbar-button',
		injectAt: '.toolbar',
		component: ToolbarButton,
		timeout: 5000,
		reinject: true,
		listeners: [
			listen({
				name: 'toolbar-click',
				listenAt: '.toolbar',
				type: 'click',
				callback: onToolbarClick
			})
		]
	}),
	listen({
		name: 'escape-close',
		listenAt: 'body',
		type: 'keydown',
		callback: onEscape
	})
]);
```

Keep `name` stable. Put wait duration in `timeout`, recovery in `reinject`, and component-owned host listeners in `listeners`. Standalone listeners go directly in `apply()` via `listen()`.

When the same component belongs on every matching element (list rows, comments, cards), use `injectEach({ name, injectAt, component, props })` instead of looping `inject()` or running your own `MutationObserver`. It mounts current and later matches, has no `timeout` / `reinject` / `listeners`, and each mounted component controls only its own Child Injection.

Control and status live on the instance: `core.injection(name)` for Components and Each Injections (narrow by `kind`) and `core.listener(name)` for Standalone Listeners. Inside a mounted component, use `useInjection()` to stop the owning injection (and remove it for a top-level Component), `useAttachedListener(name)` for an attached listener's status, and `useListener(name)` for standalone listener controls and reactive state.

## Put Component Logic In Framework Files

Use a framework component as the UI boundary and follow the project's existing file layout and naming.

Keep component state, effects, event handling, rendering, and UI composition in framework files.

Keep imperative DOM creation out of runtime composition code.

## Framework Adapters

When building with `makoo()` from `@makoojs/cli`, exported components from Vue, React, and Preact are wired to their matching adapter (`@makoojs/vue`, `@makoojs/react`, or `@makoojs/preact`) automatically at build time. Mixed-framework projects work the same way as long as each framework's dependency, adapter package, and Vite plugin are installed:

```ts
import { createMakoo, inject } from '@makoojs/core';
import ReactPanel from './ReactPanel';
import VuePanel from './VuePanel.vue';

const core = createMakoo();
core.apply([
	inject({ name: 'vue-panel', injectAt: 'body', component: VuePanel }),
	inject({ name: 'react-panel', injectAt: '.toolbar', component: ReactPanel })
]);
```

Pass `adapter` explicitly only when automatic detection cannot apply:

- Mounting a Svelte component: Svelte is not detected, always pass `adapter: svelteAdapter` from `@makoojs/svelte`.
- Building without `makoo()`, or with `autoAdapter: false`.
- Using a custom `MountAdapter`.
- Exporting a component indirectly (for example, a destructured export or one assigned after declaration), or importing runtimes from multiple frameworks in the same module.

In those cases `inject()` and `injectEach()` throw `MAKOO_ADAPTER_UNRESOLVED` unless `adapter` is provided.

Do not call framework mount APIs directly (`createApp`, `createRoot`, `render`, `mount`) as the primary injection flow. Configure userscript external globals only for dependencies that are actually externalized.

## Vue Plugin Setup

Register shared Vue plugins before `apply()`:

```ts
import { createMakoo, inject } from '@makoojs/core';
import { VuePlugin } from '@makoojs/vue';
import { createPinia } from 'pinia';
import Panel from './Panel.vue';

VuePlugin.use(createPinia());

const core = createMakoo();
core.apply([
	inject({ name: 'panel', injectAt: 'body', component: Panel })
]);
```

Import `VuePlugin` from `@makoojs/vue` so registration and the adapter share the same instance. Plugins registered after a mount do not retroactively install on already mounted apps. Use `VuePlugin.clear()` in tests or special runtimes when shared plugin state must be reset.

## Keep URL And DOM Rules Separate

- `monkey.userscript.match` controls where the userscript manager loads the script.
- Browser routing code controls which feature declarations enter `apply()`.
- `injectAt` selects the DOM target where a component mounts.

Do not encode URL rules in `injectAt` or use DOM selectors as URL routing.

## Use `reinject` And `timeout` Deliberately

Keep defaults unless the page behavior requires a change:

- Use `timeout` when the target node appears late.
- Use `reinject: true` when the host page removes and rebuilds the mount or listener target and the injection must recover.
- Keep `reinject` off for stable targets or body-mounted floating UI that controls its own visibility.
- Attached listeners inherit the component's `reinject`; they must not set their own.

Do not use `timeout` as a retry loop. Do not enable `reinject` everywhere by default.

## Respect Vite HMR

Makoo does not manage HMR. Leave cleanup to Vite and the framework plugins:

- Editing a framework component updates in place through the framework's Vite plugin; the entry does not re-run.
- Editing the entry or a non-boundary module triggers a full page reload; the old Core Instance dies with the page.

Do not add `import.meta.hot.dispose(() => core.dispose())` in the normal entry. Only dispose manually if you opt into a custom `import.meta.hot.accept()` boundary that recreates the Core Instance.

Restart the dev server for Vite plugin, alias, or package-resolution changes.

## Review Checklist

- `makoo({ entry })` points to the intended application module.
- The entry creates a Core Instance and calls `apply()`; components own UI behavior.
- Injections use `name`, `component`, and top-level `timeout` / `reinject` / `listeners`.
- Explicit `adapter` is passed only when mounting a Svelte component, building outside `makoo()`, using `autoAdapter: false`, exporting indirectly, or supplying a custom adapter.
- Per-element repeated UI uses `injectEach()`.
- Mixed-framework projects have each framework's dependency, adapter package, and Vite plugin configured.
- Listener `capture` is chosen deliberately and explicit `false` is preserved.
- Callbacks stay browser-bundleable.
- `monkey.userscript.match` covers every target page.
- `injectAt`, `reinject`, and `timeout` each serve their distinct purpose.
- No routine HMR dispose unless a custom accept boundary recreates the instance.
