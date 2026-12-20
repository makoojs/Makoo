---
description: 从组件内外启动、停止或移除注入，管理 Each 子注入并销毁 Core 实例。
---

# 控制注入

注入与独立监听既可以在组件外部通过 Core 实例控制，也可以在组件内部通过框架 hook 停止。

## 从组件外启动或停止注入

通过 `core.injection(name)` 获取组件或 Each 注入对象，通过 `core.listener(name)` 获取独立监听对象，直接调用其控制方法：

```ts
const panel = core.injection('panel');

panel.stop();
console.log(panel.status, panel.lastError);

panel.start();
```

`start()`、`stop()` 和 `remove()` 均返回 `void`，执行结果反映在对象的 `status` 和 `lastError` 上。查询未注册的名称会抛出 `MAKOO_INJECTION_NOT_FOUND`。

### 示例：从脚本管理器菜单开关面板

利用 `gmMenu.register()` 注册菜单项，即可从脚本管理器菜单切换面板显隐：

```ts
import { gmMenu } from '@makoojs/cli/monkey';

gmMenu.register('显示 / 隐藏面板', () => {
  const panel = core.injection('panel');
  if (panel.status === 'idle') panel.start();
  else panel.stop();
});
```

## 在组件内关闭自己

组件内部调用 `useInjection()` 可获取所属注入的控制方法：

::: code-group
```vue [Vue]
<script setup lang="ts">
import { useInjection } from '@makoojs/vue';

const injection = useInjection();
</script>

<template>
  <button type="button" @click="injection.stop()">关闭</button>
</template>
```
```tsx [React]
import { useInjection } from '@makoojs/react';

export default function Panel() {
  const injection = useInjection();
  return <button type="button" onClick={injection.stop}>关闭</button>;
}
```
```tsx [Preact]
import { useInjection } from '@makoojs/preact';

export default function Panel() {
  const injection = useInjection();
  return <button type="button" onClick={injection.stop}>关闭</button>;
}
```
```svelte [Svelte]
<script lang="ts">
import { useInjection } from '@makoojs/svelte';

const injection = useInjection();
</script>

<button type="button" onclick={injection.stop}>关闭</button>
```
:::

调用 `stop()` 后组件随之卸载，无法再从组件内部调用 `start()`。如需重新打开，应由外部代码通过 `core.injection(name).start()` 启动。

## 选择停止还是移除

| 方法 | 结果 |
| --- | --- |
| `stop()` | 停止当前运行并卸载组件，保留注册信息，后续可再次调用 `start()` |
| `remove()` | 停止运行并从实例中注销；名称立即释放，可用于注册新的同名注入 |

`remove()` 立即释放名称并返回 `void`。如果卸载清理是异步的，清理完成前状态保持 `stopping`，清理结束后实例才会发出 `injection-removed` 通知；若清理出错，错误会写入 `lastError` 并输出到控制台。

## 控制 Each 子注入

Each 注入的 `children` 属性返回当前子注入列表（已挂载的子注入按文档顺序排在前面，失败的排在后面）。每次读取 `children` 都会返回最新快照：

```ts
const badges = core.injection('badges');

if (badges.kind === 'component-each') {
  for (const child of badges.children) {
    console.log(child.name, child.status);
  }
  badges.children[0]?.stop();
}
```

子注入仅提供 `stop()`，没有 `start()` 或 `remove()`。随宿主元素移除而卸载或被 `stop()` 的子注入会从 `children` 中移除；失败的子注入则会留在列表中，直到对应的元素脱离页面或整组停止。对某个子注入调用 `stop()` 后，其对应的宿主元素在整组 Each 注入停止并重新启动之前不会再次挂载；其他情况见[注入的生命周期](./lifecycle.md#each-注入和子注入)。

子注入名称格式为 `组名#序号`（如 `badges#0`），序号从 0 开始递增且不复用。

订阅 Each 注入的 `subscribe()` 时，子注入加入或离开 `children` 会触发通知；同一批子注入仅发生 DOM 顺序变化则不会通知，详见[读取注入状态](./status.md)。

## 更换注入配置

要修改某个已注册注入的配置，需先调用 `remove()` 注销旧注入，再通过 `core.apply()` 传入新声明并重新获取注入对象：

```ts
const oldPanel = core.injection('panel');
oldPanel.remove();

core.apply([
  inject({
    name: 'panel',
    injectAt: '#new-container',
    component: Panel
  })
]);

const newPanel = core.injection('panel');
```

旧引用 `oldPanel` 始终指向被移除的那次注册，不会变成新注入的控制柄。新声明可以立即传给 `apply()`，如果旧注入的异步清理尚未结束，新注入会保持 `idle`，待旧注入清理完毕后再启动。

## 销毁 Core 实例

调用 `dispose()` 会停止并移除当前实例下的所有注入：

```ts
core.dispose();
```

`dispose()` 返回 `void`，重复调用会直接忽略。待所有注入（包括此前已调用 `remove()` 但仍在异步清理中的注入）全部清理完毕后，Core 会通过 `observe()` 发出 `instance-disposed` 通知；若有清理失败，控制台会打印聚合错误 `MAKOO_INSTANCE_CLEANUP_FAILED` 并附在通知中。

实例销毁后，继续调用 `apply()`、`injection()`、`listener()` 或 `observe()` 会抛出 `MAKOO_INSTANCE_DISPOSED`。

## 下一步

- [读取注入状态](./status.md)：在组件内外订阅状态变化，读取错误与附属监听状态。
- [注入的生命周期](./lifecycle.md)：了解停止、移除与清理失败时的状态流转。
- [Core API](../api/core.md)：查阅实例方法与注入对象的完整类型签名。
