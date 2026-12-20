---
name: makoo-injection-workflow
description: Use when creating, modifying, or debugging Makoo injection composition, host listeners, Vue/React/Preact/Svelte components, injectAt, injectEach, reinject, timeout, HMR, or userscript injection workflows in Makoo projects.
license: MIT
---

# Makoo Injection Workflow

Use this skill when a task involves Makoo injection composition, injection modules, framework adapter resolution, URL matching, or DOM injection strategy.

Also use this skill when the user is working inside a Makoo project and needs to write, modify, or debug a userscript/Tampermonkey-style feature, especially when injecting UI, components, buttons, panels, floating widgets, or page enhancements into a target website. Prefer Makoo injections over scattered manual DOM scripts. If the task is clearly outside the Makoo ecosystem, do not force this skill onto it.

## Start Here

First confirm that the current project is a Makoo project, then read the nearest relevant files:

- `vite.config.ts`: check `makoo(...)`, its `entry`, `autoAdapter` if set, and `monkey.userscript.match`.
- Configured application module: check `createMakoo()`, `apply()`, any explicit `adapter` overrides, and any custom HMR accept/dispose.
- Files related to the target feature: follow the project's existing file layout.
- Neighboring component files: check whether the project uses Vue, React, Preact, or Svelte, TypeScript or JavaScript, and how styles are organized.

Do not invent a new structure without a reason. Prefer the module names, component names, and file layout patterns already used in the project.

## When To Create An Injection Module

Create a new injection module when the request maps to an independent page enhancement unit:

- It has its own DOM target, such as a header button, profile card, floating panel, or page badge.
- It should only run on specific URLs or page areas and needs its own `injectAt`, `reinject`, or attached listeners.
- It has different lifecycle, style, or state boundaries from existing modules.
- It may need to be enabled, disabled, removed, or moved independently later.

Do not create a new module for a small UI or state change inside an existing component. Edit the existing component instead.

## How To Organize An Injection Module Internally

Treat an injection module as a small frontend module and follow the framework's normal conventions and the project's existing layout:

- **Vue**: prefer Single File Components with `<script setup>` and keep component styles local unless shared.
- **React / Preact**: use a component-based structure matching the project's root component naming and placement.
- **Svelte**: use `.svelte` components (Svelte 5 runes) and keep styles in `<style>` unless shared.

Use `createMakoo()`, `inject()`, `injectEach()`, and `listen()` for runtime composition, and keep UI implementation inside framework component files.

## When To Use `injectEach`

Use `injectEach()` when the same component belongs on every element matching a selector, such as a badge on every list row or comment, including rows that load later:

```ts
import { injectEach } from '@makoojs/core';
import RowBadge from './RowBadge.vue';

injectEach({
	name: 'row-badges',
	injectAt: '.feed-item .meta',
	component: RowBadge
});
```

- Do not loop `inject()` over `querySelectorAll` results, and do not add a `MutationObserver` to catch new rows; the Each Injection collects new matches by itself while it runs.
- It has no `timeout`, `reinject`, or `listeners`. Zero matches keeps it `collecting`; a removed element ends that Child, and a reinserted match gets a new Child. Use standalone listeners for host events.
- All Children share the same `props` object; there are no per-element props.
- Inside a Child, `useInjection()` returns only `{ kind: 'component-child', name, stop }` and controls only that Child. `useAttachedListener()` is unavailable inside a Child. Outside, narrow `core.injection(name)` by `kind === 'component-each'` and use `children`.

## How To Declare Listeners

Use `listen()` for a standalone host listener and put it directly in `apply()`:

```ts
core.apply([
	listen({
		name: 'escape-close',
		listenAt: 'body',
		type: 'keydown',
		capture: true,
		callback: onEscape
	})
]);
```

Use `listeners` when a listener belongs to a component:

```ts
import Panel from './Panel.vue';

inject({
	name: 'panel',
	injectAt: 'body',
	component: Panel,
	listeners: [
		listen({ name: 'outside-click', listenAt: 'body', type: 'click', callback: onClick })
	]
});
```

`capture` defaults to `false`. Set it to `true` to run during the DOM capture phase. Attached listeners inherit the component's `reinject` and must not set their own. Keep callbacks in browser-compatible modules.

Outside components, use `core.injection(name)` for Components and Each Injections (narrow by `kind` before using `attachedListeners` or `children`) and `core.listener(name)` for Standalone Listeners. Inside mounted components (Vue, React, Preact, or Svelte), use `useInjection()` to stop the owning injection (and remove it for a top-level Component), `useAttachedListener(name)` for an attached listener's status, and `useListener(name)` for standalone listener controls and reactive state. In an Each Child, `useInjection()` returns only `{ kind: 'component-child', name, stop }`, and `useAttachedListener()` is unavailable.

## Framework Adapters

When building with `makoo()` from `@makoojs/cli`, exported components from Vue, React, and Preact are matched to their adapter (`@makoojs/vue`, `@makoojs/react`, or `@makoojs/preact`) automatically at build time:

```ts
import { createMakoo, inject } from '@makoojs/core';
import ReactPanel from './ReactPanel';
import ProfileCard from './ProfileCard.vue';

const core = createMakoo();

core.apply([
	inject({ name: 'profile-card', injectAt: '.profile', component: ProfileCard }),
	inject({ name: 'react-panel', injectAt: 'body', component: ReactPanel })
]);
```

Pass `adapter` explicitly when automatic detection does not cover the component:

- Mounting a Svelte component: Svelte is not detected, always pass `adapter: svelteAdapter` from `@makoojs/svelte`.
- Building without `makoo()`, or with `autoAdapter: false`.
- Using a custom `MountAdapter`.
- Exporting a component indirectly (such as a destructured export or one assigned after declaration), or importing runtimes from more than one framework in the same module.

Otherwise `inject()` and `injectEach()` throw `MAKOO_ADAPTER_UNRESOLVED`.

Mixed-framework projects need each framework's dependency, adapter package, and Vite plugin installed. Configure userscript external globals only for dependencies that are externalized.

Keep framework-specific code in component files, adapter packages, or application code, outside `packages/core`.

## How To Set `injectAt`

`injectAt` is the CSS selector for the mount target. Choose it with these rules:

- Do not use `document` or `window`; they are global objects, not injection target selectors.
- Prefer stable, semantic selectors that can be found again after host DOM updates.
- Use the smallest necessary selector for UI attached to an existing area.
- Use `body` for floating panels, global widgets, toasts, and similar page-level UI.
- If the target may appear after startup, adjust `timeout` instead of polling in the component.

## URL Matching

Use `monkey.userscript.match` in `vite.config.ts` to decide which pages load the userscript.
For feature-specific routing inside one userscript, use ordinary browser code before choosing which declarations to pass to `apply()`.

## When To Use `reinject`

Use `reinject` when the target DOM can be removed and rebuilt by the host page and the injection should recover.

Enable `reinject: true` when:

- SPA route changes, list refreshes, or tab switches destroy and rebuild the target node.
- A page framework removes the target node and later creates a matching node.
- Scrolling or filtering removes and recreates the target container.

Keep `reinject` off when:

- The target node is stable.
- The module only needs one mount.
- A global floating UI injected into `body` controls its own visibility.
- Reinjection could cause duplicated requests, duplicated work, or meaningful performance cost.

For components, `reinject` recovers the whole component mount when the mount target or component container becomes invalid. When only an attached listener's target is replaced and the component has `reinject: true`, only that listener recovers; the framework component and other listeners stay. Standalone listeners set their own `reinject`.

## When To Adjust `timeout`

`timeout` is the number of milliseconds to wait for the `injectAt` or `listenAt` target to appear.

Guidance:

- Usually keep the default.
- If the page structure appears synchronously or is very stable, keep the default and avoid extra configuration.
- If the target is rendered late by async APIs, lazy loading, route changes, or third-party scripts, increase `timeout`, such as `10000`.
- If the target only appears after a user action, first check whether the module should inject into a more stable parent container instead of endlessly increasing `timeout`.
- Do not use `timeout` as a retry mechanism. Use `reinject` when the target repeatedly disappears and reappears.

## Control, Status, And HMR

Outside components, use `core.injection(name)` for Components and Each Injections (narrow by `kind` before using `attachedListeners` or `children`) and `core.listener(name)` for Standalone Listeners. Inside components, use `useInjection()`, `useAttachedListener(name)`, and `useListener(name)` from the matching adapter package.

Makoo does not manage HMR. Prefer the default entry flow so Vite full-reloads on entry changes and framework plugins update components in place. Do not add routine `import.meta.hot.dispose` cleanup.

Only dispose manually when you opt into a custom accept boundary that recreates the Core Instance:

```ts
const core = createMakoo();
// ...apply

if (import.meta.hot) {
	import.meta.hot.accept();
	import.meta.hot.dispose(() => core.dispose());
}
```

## Implementation Checklist

Before finishing injection work, check:

- `vite.config.ts` points `entry` to the intended application module.
- Runtime creation and `apply()` composition are explicit in application code; explicit `adapter` is only passed when automatic detection cannot apply.
- New module files follow the project's existing layout and use stable names.
- `injectAt` is a target DOM selector, not a URL or business condition.
- `monkey.userscript.match` covers every page where the script should load.
- `timeout`, `reinject`, and attached listeners sit on the declaration (attached listeners under `listeners`).
- Repeated per-element UI uses `injectEach()`, not a loop of `inject()` calls or a hand-written observer.
- Standalone listeners use `listen()` in `apply()` and preserve an explicit `capture: false` when that matters.
- Callbacks remain browser-bundleable.
- No routine HMR dispose unless a custom accept boundary recreates the instance.
- If the project mixes frameworks, each framework's dependency, adapter package, and Vite plugin are configured. External globals are required only for dependencies the userscript externalizes.
