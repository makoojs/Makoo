---
description: 配置 reinject 让组件与监听在宿主页面替换目标节点后自动恢复。
---

# 应对节点替换

单页应用在切换路由或重渲染列表时，常常会销毁原有的 DOM 节点并创建新节点。默认情况下，目标节点脱离页面会导致注入失败；启用 `reinject: true` 后，Makoo 会在目标节点被替换时自动重新查找并恢复。

## 确认目标已经离开

直接读取注入对象的 `status` 和 `lastError`：

```ts
const toolbar = core.injection('toolbar');
console.log(toolbar.status, toolbar.lastError?.code);
```

- `MAKOO_TARGET_DETACHED`：挂载目标（或监听目标）已从页面 DOM 移除，或者组件容器被宿主页面删除、移出了挂载目标。
- `MAKOO_ATTACHED_LISTENER_FAILED`：附属监听的目标节点被移除且未启用恢复，导致所属组件一并停止。

## 让组件重新挂载

在组件声明中设置 `reinject: true`：

```ts
inject({
  name: 'toolbar',
  injectAt: '#header .actions',
  component: Toolbar,
  reinject: true
});
```

当挂载目标或组件容器脱离页面时，Core 会先卸载并清理旧组件，再按 `injectAt` 查找新目标：

- 在清理旧组件、等待新目标出现以及等待适配器 `mount()` Promise 完成期间，注入状态保持 `waiting`。
- 找到新目标并完成挂载后，状态回到 `mounted`；若在 `timeout` 时限内未找到新目标，则以 `MAKOO_TARGET_WAIT_TIMEOUT` 进入 `failed`。

重新挂载会创建全新的组件实例，组件内部状态会重置。需要跨挂载保留的数据应存放在组件外部，通过 `props` 或外部状态模块传入。

## 让附属监听重新绑定

附属监听直接沿用所属组件的 `reinject` 配置，无需也不能单独设置。当组件开启 `reinject: true` 后，若附属监听的目标节点被宿主页面替换，Core 会自动重新查找目标并绑定事件：

```ts
inject({
  name: 'player-panel',
  injectAt: 'body',
  component: PlayerPanel,
  reinject: true,
  listeners: [
    listen({
      name: 'video-play',
      listenAt: 'video',
      type: 'play',
      callback: onPlay
    })
  ]
});
```

如果附属监听在恢复时等待超时或绑定失败，所属组件会以 `MAKOO_ATTACHED_LISTENER_FAILED` 停止。

## 让独立监听重新绑定

独立监听直接在自身的 `listen()` 声明上设置 `reinject: true`：

```ts
listen({
  name: 'shortcut',
  listenAt: '#editor',
  type: 'keydown',
  callback: onKey,
  reinject: true
});
```

独立监听的恢复与失败只影响自身。未设置 `reinject: true` 时，目标节点脱离页面会使该监听以 `MAKOO_TARGET_DETACHED` 进入 `failed`。

## Each 子注入如何处理离开

Each 注入不配置 `reinject` 或等待超时，而是持续监听页面上所有匹配元素：

- 当某个已挂载元素从页面移除时，对应的子注入随之卸载并移出 `children`。
- 旧子注入清理完毕时，如果对应的元素仍连接在页面上（或已重新插回页面），Each 注入会为它创建新的子注入。
- 如果元素在 Core 观察到断开前就已重新插回页面，现有子注入会继续运行。详见[注入的生命周期](./lifecycle.md#each-注入和子注入)。

## 下一步

- [读取注入状态](./status.md)：订阅恢复过程中的 `status` 与 `lastError`。
- [控制注入](./control.md)：手动停止或重启失败的注入。
- [常见问题](./troubleshooting.md)：排查目标查找超时与残留锁。
