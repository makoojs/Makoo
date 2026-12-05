---
description: 从组件内外启动、停止或移除注入，并处理 Each 子注入和实例销毁。
---

# 控制注入

控制注入就是控制组件挂载到网页 DOM 的运行过程。本页介绍如何在 Core 实例外、组件内和 Each 注入中调用控制方法。

## 从组件外启动或停止注入

组件和 Each 注入通过 `core.injection(name)` 取得，独立监听通过 `core.listener(name)` 取得。对象直接提供控制方法：

```ts
const panel = core.injection('panel');

panel.stop();
console.log(panel.status, panel.lastError);

panel.start();
```

`start()`、`stop()` 和 `remove()` 都返回 `void`。调用后可直接读取 `status` 和 `lastError`。不存在的名称会抛出 `MAKOO_INJECTION_NOT_FOUND`。

### 示例：从脚本管理器菜单开关面板

在脚本管理器菜单中注册命令，可以从组件外开关面板：

```ts
import { gmMenu } from '@makoojs/cli/monkey';

gmMenu.register('显示 / 隐藏面板', () => {
  const panel = core.injection('panel');
  if (panel.status === 'idle') panel.start();
  else panel.stop();
});
```

## 在组件内关闭自己

组件内用 `useInjection()` 取得当前注入的控制方法。下面两个版本都在按钮点击时停止所属注入：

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
:::

组件停止后会卸载，不能再从自身调用 `start()`。需要重新打开时，由组件外的代码取得注入对象并调用 `start()`。

## 选择停止还是移除

| 方法 | 结果 |
| --- | --- |
| `stop()` | 结束当前运行，保留登记；之后可以再次 `start()` |
| `remove()` | 结束运行并注销注入；名称可用于之后的新注入 |

`remove()` 立即标记该注入已移除，并在当前调用结束时从实例登记中注销。它不返回等待清理完成的 Promise。清理错误会写入 `lastError` 并报告到控制台。

## 控制 Each 子注入

Each 注入通过 `children` 提供当前子注入的文档顺序列表。重新读取该属性可取得最新列表：

```ts
const badges = core.injection('badges');

if (badges.kind === 'component-each') {
  for (const child of badges.children) {
    console.log(child.name, child.status);
  }
  badges.children[0]?.stop();
}
```

子注入只有 `stop()`，没有 `start()` 或 `remove()`。停止或结束的子注入会从 `children` 移除。被 `stop()` 的子注入所在元素，要等整个 Each 注入停止并重新启动后才会再挂载；其他情况见[注入的生命周期](./lifecycle.md#each-注入和子注入)。

子注入名称的格式为 `组名#序号`，例如 `badges#0`；序号从 0 开始递增，不会重复使用。

Each 注入的 `subscribe()` 不会因 `children` 增减而通知；通知条件见[读取注入状态](./status.md)。

## 更换注入配置

要更改同名注入的配置，先移除旧对象，再应用新声明，并重新查询取得新对象：

以下代码假设 `core` 已创建，`inject`、`Panel` 和 `vueAdapter` 已导入。

```ts
const oldPanel = core.injection('panel');
oldPanel.remove();

core.apply([
  inject({
    name: 'panel',
    injectAt: '#new-container',
    adapter: vueAdapter,
    component: Panel
  })
]);

const newPanel = core.injection('panel');
```

旧对象始终绑定到旧注入，不会转而控制新对象。

## 销毁 Core 实例

调用 `dispose()` 停止并移除实例中的注入：

```ts
core.dispose();
```

`dispose()` 返回 `void`。若清理失败，Core 会在控制台报告错误，并通过 `observe()` 发出 `instance-disposed` 通知。

`dispose()` 可以重复调用，之后的调用不做任何事。销毁后再调用 `apply()`、`injection()`、`listener()` 或 `observe()` 会抛出 `MAKOO_INSTANCE_DISPOSED`。

## 下一步

- [读取注入状态](./status.md)：在组件内外订阅状态，读取错误和附属监听状态。
- [注入的生命周期](./lifecycle.md)：查看停止、移除和清理失败时的状态变化。
- [Core API](../api/core.md)：查询实例方法和注入对象类型。
