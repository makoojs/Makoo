---
description: Build a panel that can be closed and reopened, with attached-listener status for the page title.
---

# Build a Toggleable Tool Panel

This tutorial builds a tool panel on `https://example.com/`. The panel shows the title listener status, clicking the page title toggles its background color, and after closing the panel you can reopen it with Escape.

Complete [Create Your First Makoo Script](./getting-started.md), confirm that `pnpm dev` is running, and make sure the development script is installed.

## 1. Mount the Panel and Add a Close Button

Create `src/injections/panel/Panel.vue`, or `Panel.tsx` in a React project:

::: code-group
```vue [Panel.vue]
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
```tsx [Panel.tsx]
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
:::

`useInjection()` provides control methods for the injection that owns the current component. Replace `src/main.ts` with the following, keeping the version for your project's framework:

::: code-group
```ts [Vue]
import { createMakoo, inject } from '@makoojs/core';
import { vueAdapter } from '@makoojs/vue';
import Panel from './injections/panel/Panel.vue';

const core = createMakoo();
core.apply([
  inject({
    name: 'panel',
    injectAt: 'body',
    adapter: vueAdapter,
    component: Panel
  })
]);
```
```ts [React]
import { createMakoo, inject } from '@makoojs/core';
import { reactAdapter } from '@makoojs/react';
import Panel from './injections/panel/Panel';

const core = createMakoo();
core.apply([
  inject({
    name: 'panel',
    injectAt: 'body',
    adapter: reactAdapter,
    component: Panel
  })
]);
```
:::

Open `https://example.com/`, confirm that the panel appears, and click Close panel to confirm it disappears. You cannot reopen it with Escape unless you reload the page, because the component is unmounted and cannot start itself. The next step adds the title listener, and the third step adds a standalone listener that can reopen it.

## 2. Listen to the Page Title and Show Its Status

Add `useAttachedListener('title-click')` to the component, then declare the panel with an attached listener:

::: code-group
```vue [Panel.vue]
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
```tsx [Panel.tsx]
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
:::

Update `src/main.ts` with the following, keeping the version for your project's framework:

::: code-group
```ts [Vue]
import { createMakoo, inject, listen } from '@makoojs/core';
import { vueAdapter } from '@makoojs/vue';
import Panel from './injections/panel/Panel.vue';

const core = createMakoo();
core.apply([
  inject({
    name: 'panel',
    injectAt: 'body',
    adapter: vueAdapter,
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
import { reactAdapter } from '@makoojs/react';
import Panel from './injections/panel/Panel';

const core = createMakoo();
core.apply([
  inject({
    name: 'panel',
    injectAt: 'body',
    adapter: reactAdapter,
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
:::

Open `https://example.com/`. The panel should show `Title listener: bound`. Click the page title to toggle its background between yellow and the default color. After closing the panel, click the title again. Its background no longer changes because the attached listener stops with the component.

## 3. Reopen the Panel with Escape

After the panel closes, its component is unmounted and cannot restart itself. Add the standalone listener below to the `core.apply([...])` array after the `inject({...})` declaration, adding a comma after that declaration:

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

Save and wait for the page to reload. Press Escape to toggle the panel between shown and closed. The title listener also starts and stops with the panel.

## Next Steps

- [Control Injections](./control.md): stop, remove, or restart an injection from outside its component.
- [Read Injection Status](./status.md): subscribe to injection status or read standalone listener status.
- [Handle Node Replacement](./reinject.md): recover a component or listener after its target is replaced.
