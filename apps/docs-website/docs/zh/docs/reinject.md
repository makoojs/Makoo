---
description: 配置组件和监听在网页替换挂载目标后的恢复行为。
---

# 应对节点替换

单页应用切换视图或重新渲染列表时，可能移除挂载目标并创建新元素。本页说明如何让组件和监听在目标被替换后恢复。

## 确认目标已经离开

直接读取注入对象的状态和错误：

```ts
const toolbar = core.injection('toolbar');
console.log(toolbar.status, toolbar.lastError?.code);
```

`MAKOO_TARGET_DETACHED` 表示挂载目标或组件容器已与页面断开。附属监听目标离开且不能恢复时，所属组件会以 `MAKOO_ATTACHED_LISTENER_FAILED` 结束。

## 让组件重新挂载

在组件声明中设置 `reinject: true`：

以下片段假设 `core` 已创建，`inject`、`vueAdapter` 和 `Toolbar` 已导入。

```ts
inject({
  name: 'toolbar',
  injectAt: '#header .actions',
  adapter: vueAdapter,
  component: Toolbar,
  reinject: true
});
```

挂载目标或组件容器离开后，Core 清理旧一轮并查找新目标。目标暂时不存在时，注入状态为 `waiting`；超过 `timeout` 后以 `MAKOO_TARGET_WAIT_TIMEOUT` 失败。

重新挂载会创建新的组件实例，组件内部状态会回到初始值。需要保留的数据应放在组件外，再通过 props 或共享数据传入。

如果清理成功后立即找到替代目标，同一次调用中可能直接进入新的 `mounted` 状态。订阅者不会一定看到短暂的 `waiting`。

## 让附属监听重新绑定

附属监听沿用所属组件的 `reinject` 设置，不能单独设置该字段。组件启用恢复后，附属监听目标被替换时，Core 会重新查找并绑定监听。以下片段假设 `inject`、`listen`、`reactAdapter`、`PlayerPanel` 和 `onPlay` 已导入。

```ts
inject({
  name: 'player-panel',
  injectAt: 'body',
  adapter: reactAdapter,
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

若附属监听恢复失败，所属组件会以 `MAKOO_ATTACHED_LISTENER_FAILED` 结束。

## 让独立监听重新绑定

独立监听单独设置 `reinject: true`：

以下片段假设 `listen` 已导入，`onKey` 已定义。

```ts
listen({
  name: 'shortcut',
  listenAt: '#editor',
  type: 'keydown',
  callback: onKey,
  reinject: true
});
```

独立监听状态和错误只影响这个监听。默认不启用恢复时，目标离开会以 `MAKOO_TARGET_DETACHED` 失败。

## Each 子注入如何处理离开

Each 注入没有 `reinject` 或等待超时。子注入干净地离开页面后会转为 `idle` 并从 `children` 退休；之后出现的新匹配元素会得到新的子注入。

如果元素离开页面后、Core 观察到断开前就重新插入，现有子注入会继续运行，不会创建第二个。详见[注入的生命周期](./lifecycle.md)。

## 下一步

- [读取注入状态](./status.md)：观察恢复期间的 `status` 和 `lastError`。
- [控制注入](./control.md)：手动停止或重新启动失败的注入。
- [常见问题](./troubleshooting.md)：排查目标未找到和残留锁。
