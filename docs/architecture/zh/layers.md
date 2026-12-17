# 分层与依赖方向

```mermaid
flowchart TD
    User["用户代码<br/>listen / inject / injectEach 声明"]
    subgraph Core["@makoojs/core"]
        Instance["Core 实例<br/>注册表 · 操作与 flush · DOM 观察器 · 残留锁 · 实例观察"]
        Kinds["注入种类<br/>component · component-each · listener"]
        Injection["注入对象<br/>身份 · 状态 · start/stop/remove · subscribe · 种类字段"]
        StateTree["状态树<br/>根状态单元 + 嵌套状态单元"]
        Scope["Scope 树<br/>归属 · 清理 · 监督"]
        Match["match / Appearance<br/>唯一的 DOM 生命周期原语"]
        Mount["挂载层<br/>组件容器 · 容器监视"]
    end
    Adapter["MountAdapter<br/>vueAdapter · reactAdapter · preactAdapter · svelteAdapter"]
    Hooks["框架 hooks<br/>useInjection · useAttachedListener · useListener"]
    CLI["CLI 开发桥<br/>包装 createMakoo，订阅注入对象"]
    DOM["宿主页面 DOM"]

    User -->|apply| Instance
    Instance --> Kinds
    Kinds -->|expose + 每轮 setup| Injection
    Injection --> StateTree
    StateTree --> Scope
    StateTree --> Match
    Match --> Scope
    Match --> DOM
    Kinds -->|组件种类| Mount
    Mount --> Adapter
    Adapter --> Hooks
    Hooks -.订阅.-> Injection
    CLI -.订阅.-> Injection
```

| 层 | 职责 | 边界 |
|---|---|---|
| Core 实例 | 整批校验并注册声明；按名查找注入；在操作边界内协调状态变更与通知；托管共享 DOM 观察器与残留锁；分发实例观察通知；执行 dispose | 不关心任何具体注入种类的业务行为 |
| 注入种类 | 校验本类声明；提供对外扩展字段（`expose`）；编写每轮运行的 `setup`（目标匹配、挂载、事件绑定） | 不实现命令、状态推导、通知、锁或 Scope，这些由框架统一承载 |
| 注入对象 | 扁平化的公开对象：身份、实时状态、`lastError`、命令、`subscribe` 与种类字段 | 不单独存储状态；每次访问 `status` 都从状态树推导 |
| 状态树 | 每个顶层注入独占一棵：根状态单元对应注入自身，嵌套状态单元对应附属监听或 Child；负责状态推导、快照去重通知与 setup 上下文归属 | 不直接接触 DOM |
| Scope 树 | 生命周期归属、有序异步启动步骤、清理登记、异步拆除顺序、监督策略、清理错误聚合，以及向拥有者报告阶段变化 | 与 DOM、业务状态解耦 |
| match / Appearance | 监视 DOM，为每个被接受的元素创建 Appearance 与子 Scope；处理等待超时、离开检测、reinject 与残留锁 | 不负责挂载，也不执行状态推导 |
| 挂载层 | 在挂载目标内创建独立容器，排除容器防自匹配，监视容器被宿主移除，等待 adapter 完成挂载并登记卸载与移除容器 | 不含任何前端框架细节 |
| MountAdapter | 用具体前端框架异步完成挂载（`mount` 返回句柄 Promise）与卸载（`unmount` 返回 Promise） | 不做生命周期决策 |

**依赖只能单向向下**：Scope 不知道 DOM 的存在；match 只依赖 DOM 与 Scope；注入种类只能通过 setup 上下文调用 match、挂载与清理登记，不能直接操纵 Scope；MountAdapter 只接触挂载参数（`component`、`props`、`container`、公开的注入对象与独立监听查询函数），不接触任何 Core 内部对象。

## 适配器与上层集成

- **MountAdapter**：四个内置适配器（`vueAdapter`、`reactAdapter`、`preactAdapter`、`svelteAdapter`）以及自定义 `MountAdapter`。声明中可以显式传入 `adapter`（始终优先）；使用 `makoo()` 时也可省略，其 Vite `post` transform 会在开发与构建阶段按编译后模块导入的框架运行时为导出组件打标签（未导入已识别框架运行时的模块不打标签；识别为歧义、不支持或未安装框架时写入未解析标签，该标签会并入 `MAKOO_ADAPTER_UNRESOLVED` 的 `details`；可通过 `autoAdapter: false` 关闭）。`inject()` 和 `injectEach()` 会立即解析适配器，无法解析时同步抛出 `MAKOO_ADAPTER_UNRESOLVED`。`mount(params)` 返回 `Promise<THandle>`，由 Core 无超时等待（具体落定时机由各适配器定义；同步抛错与 reject 均作为 `MAKOO_MOUNT_FAILED` 上报）；`unmount(handle)` 返回 `Promise<void>`，由 Core 无超时等待（抛错与 reject 作为 `MAKOO_UNMOUNT_FAILED` 上报）。`params` 传入声明中的 `component`、`props`，以及 Core 创建的 `container`、所属公开注入对象（顶层组件或 Child）和按名查询独立监听的函数。
- **框架 hooks**：Vue、React、Preact、Svelte 四个适配器均提供相同的三个组件内入口，仅在被 Makoo 挂载的组件上下文中可用（在合法的框架组件上下文中但缺少 Makoo 上下文时抛各自适配器的 `MAKOO_<FRAMEWORK>_HOOK_OUTSIDE_COMPONENT`；Vue 的 `useAttachedListener` 与 `useListener` 还要求处于活跃的 effect scope 内，否则抛 `MAKOO_VUE_HOOK_OUTSIDE_SCOPE`；查询不存在的附属监听统一抛 Core 的 `MAKOO_ATTACHED_LISTENER_NOT_FOUND`）：
  - `useInjection()`：返回当前挂载所属注入的控制面（`kind`、`name`、`stop`，顶层组件额外包含 `remove`）。
  - `useAttachedListener(name)`：订阅并返回顶层组件某个附属监听的响应式视图 `{ name, status }`（不含 `lastError`，Child 中不可用；Svelte 中还支持传入 `() => string` getter，在读取属性时求值）。
  - `useListener(name)`：返回同一 Core 实例下某个独立监听的命令与响应式状态。Vue 在 `setup` 时查找一次，React / Preact 在传入名称变化时重新查找，Svelte 在传入的 getter 返回值变化时重新查找；该监听被移除后，视图仍保持指向原有注册，不会自动切换到同名新注册。
- **CLI 开发桥**：需通过 `makooDev()` 显式启用，仅在 Vite `serve` 阶段生效（middleware 模式或桥启动、客户端解析失败时退化为纯转发）。它包装用户代码中的 `createMakoo`，记录已 `apply` 的注入名称，订阅每个注入对象、其附属监听及当前在 `children` 中的 Child（Child 移出 `children` 后即取消订阅，因此 TUI 不展示 Child 终态 `stopping`/`failed`），将宿主页面中的状态快照推送给本地 CLI 终端界面（TUI）。Core 本身不暴露枚举注入的接口。
