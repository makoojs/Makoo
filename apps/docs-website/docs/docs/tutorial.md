---
description: Build a tool panel that can be closed and reopened, displaying attached listener status for the page heading.
---

# Build a Toggleable Tool Panel

Building on [Create Your First Makoo Script](./getting-started.md), we will create a tool panel on `https://example.com/` that displays the status of a heading listener, toggles the heading's background color on click, and reopens with Escape after being closed.

Before starting, make sure `pnpm dev` is running and the development script is installed in your browser.

## 1. Mount the Panel and Add a Close Button

Create a panel component under `src/injections/panel/` (`Panel.vue` for Vue, `Panel.tsx` for React or Preact, `Panel.svelte` for Svelte):

::: code-group
```vue [Vue]
<script setup lang="ts">
import { useInjection } from '@makoojs/vue';

const { stop } = useInjection();
</script>

<template>
  <aside class="panel">
    <p>Tool panel</p>
    <button type="button" @click="stop">Close panel</button>
  </aside>
</template>
```
```tsx [React]
import { useInjection } from '@makoojs/react';

export default function Panel() {
  const { stop } = useInjection();
  return (
    <aside className="panel">
      <p>Tool panel</p>
      <button type="button" onClick={stop}>Close panel</button>
    </aside>
  );
}
```
```tsx [Preact]
import { useInjection } from '@makoojs/preact';

export default function Panel() {
  const { stop } = useInjection();
  return (
    <aside class="panel">
      <p>Tool panel</p>
      <button type="button" onClick={stop}>Close panel</button>
    </aside>
  );
}
```
```svelte [Svelte]
<script lang="ts">
import { useInjection } from '@makoojs/svelte';

const injection = useInjection();
</script>

<aside class="panel">
  <p>Tool panel</p>
  <button type="button" onclick={injection.stop}>Close panel</button>
</aside>
```
:::

`useInjection()` returns the control methods for the injection that owns the current component. Declare the panel injection in `src/main.ts`:

::: code-group
```ts [Vue]
import { createMakoo, inject } from '@makoojs/core';
import Panel from './injections/panel/Panel.vue';

const core = createMakoo();
core.apply([
  inject({
    name: 'panel',
    injectAt: 'body',
    component: Panel
  })
]);
```
```ts [React]
import { createMakoo, inject } from '@makoojs/core';
import Panel from './injections/panel/Panel';

const core = createMakoo();
core.apply([
  inject({
    name: 'panel',
    injectAt: 'body',
    component: Panel
  })
]);
```
```ts [Preact]
import { createMakoo, inject } from '@makoojs/core';
import Panel from './injections/panel/Panel';

const core = createMakoo();
core.apply([
  inject({
    name: 'panel',
    injectAt: 'body',
    component: Panel
  })
]);
```
```ts [Svelte]
import { createMakoo, inject } from '@makoojs/core';
import { svelteAdapter } from '@makoojs/svelte';
import Panel from './injections/panel/Panel.svelte';

const core = createMakoo();
core.apply([
  inject({
    name: 'panel',
    injectAt: 'body',
    component: Panel,
    adapter: svelteAdapter
  })
]);
```
:::

Open `https://example.com/`, verify that the panel appears, and click Close panel to unmount it. Once unmounted, a component cannot restart itself from inside, so pressing Escape cannot reopen the panel yet unless you reload the page. Step 2 adds the heading listener, and Step 3 adds a standalone listener to reopen the panel.

## 2. Listen to the Page Title and Show Its Status

Call `useAttachedListener('title-click')` in the panel component to read the attached listener's status:

::: code-group
```vue [Vue]
<script setup lang="ts">
import { useAttachedListener, useInjection } from '@makoojs/vue';

const { stop } = useInjection();
const { status: titleStatus } = useAttachedListener('title-click');
</script>

<template>
  <aside class="panel">
    <p>Title listener: {{ titleStatus }}</p>
    <button type="button" @click="stop">Close panel</button>
  </aside>
</template>
```
```tsx [React]
import { useAttachedListener, useInjection } from '@makoojs/react';

export default function Panel() {
  const { stop } = useInjection();
  const { status: titleStatus } = useAttachedListener('title-click');
  return (
    <aside className="panel">
      <p>Title listener: {titleStatus}</p>
      <button type="button" onClick={stop}>Close panel</button>
    </aside>
  );
}
```
```tsx [Preact]
import { useAttachedListener, useInjection } from '@makoojs/preact';

export default function Panel() {
  const { stop } = useInjection();
  const { status: titleStatus } = useAttachedListener('title-click');
  return (
    <aside class="panel">
      <p>Title listener: {titleStatus}</p>
      <button type="button" onClick={stop}>Close panel</button>
    </aside>
  );
}
```
```svelte [Svelte]
<script lang="ts">
import { useAttachedListener, useInjection } from '@makoojs/svelte';

const injection = useInjection();
const titleListener = useAttachedListener('title-click');
</script>

<aside class="panel">
  <p>Title listener: {titleListener.status}</p>
  <button type="button" onclick={injection.stop}>Close panel</button>
</aside>
```
:::

Update `src/main.ts` to attach the `title-click` listener to the `panel` declaration:

::: code-group
```ts [Vue]
import { createMakoo, inject, listen } from '@makoojs/core';
import Panel from './injections/panel/Panel.vue';

const core = createMakoo();
core.apply([
  inject({
    name: 'panel',
    injectAt: 'body',
    component: Panel,
    listeners: [
      listen({
        name: 'title-click',
        listenAt: 'h1',
        type: 'click',
        callback(event) {
          const title = event.currentTarget;
          if (!(title instanceof HTMLElement)) return;
          title.style.backgroundColor = title.style.backgroundColor ? '' : 'yellow';
        }
      })
    ]
  })
]);
```
```ts [React]
import { createMakoo, inject, listen } from '@makoojs/core';
import Panel from './injections/panel/Panel';

const core = createMakoo();
core.apply([
  inject({
    name: 'panel',
    injectAt: 'body',
    component: Panel,
    listeners: [
      listen({
        name: 'title-click',
        listenAt: 'h1',
        type: 'click',
        callback(event) {
          const title = event.currentTarget;
          if (!(title instanceof HTMLElement)) return;
          title.style.backgroundColor = title.style.backgroundColor ? '' : 'yellow';
        }
      })
    ]
  })
]);
```
```ts [Preact]
import { createMakoo, inject, listen } from '@makoojs/core';
import Panel from './injections/panel/Panel';

const core = createMakoo();
core.apply([
  inject({
    name: 'panel',
    injectAt: 'body',
    component: Panel,
    listeners: [
      listen({
        name: 'title-click',
        listenAt: 'h1',
        type: 'click',
        callback(event) {
          const title = event.currentTarget;
          if (!(title instanceof HTMLElement)) return;
          title.style.backgroundColor = title.style.backgroundColor ? '' : 'yellow';
        }
      })
    ]
  })
]);
```
```ts [Svelte]
import { createMakoo, inject, listen } from '@makoojs/core';
import { svelteAdapter } from '@makoojs/svelte';
import Panel from './injections/panel/Panel.svelte';

const core = createMakoo();
core.apply([
  inject({
    name: 'panel',
    injectAt: 'body',
    component: Panel,
    adapter: svelteAdapter,
    listeners: [
      listen({
        name: 'title-click',
        listenAt: 'h1',
        type: 'click',
        callback(event) {
          const title = event.currentTarget;
          if (!(title instanceof HTMLElement)) return;
          title.style.backgroundColor = title.style.backgroundColor ? '' : 'yellow';
        }
      })
    ]
  })
]);
```
:::

Return to `https://example.com/`. The panel displays `Title listener: bound`. Clicking the `<h1>` heading toggles its background between yellow and the default color. After you click Close panel, clicking the heading leaves its background unchanged because the attached listener unbinds when the component stops.

## 3. Reopen the Panel with Escape

To handle keyboard shortcuts while the panel is unmounted, register a standalone listener on the Core instance. Add the `listen()` declaration below as the second item in `core.apply([...])` in `src/main.ts`:

```ts
listen({
  name: 'toggle-panel',
  listenAt: 'body',
  type: 'keydown',
  callback(event) {
    if (!(event instanceof KeyboardEvent) || event.key !== 'Escape') return;
    const panel = core.injection('panel');
    if (panel.kind !== 'component') return;
    if (panel.status === 'idle') panel.start();
    else panel.stop();
  }
})
```

Save the file and wait for the page to reload. Pressing Escape toggles the panel open and closed, and the heading listener starts and stops along with it.

## Next Steps

- [Control Injections](./control.md): start, stop, or remove injections from outside a component.
- [Read Injection Status](./status.md): subscribe to injection status changes or read standalone listener status.
- [Handle Node Replacement](./reinject.md): automatically remount components or rebind listeners when host nodes are replaced.
