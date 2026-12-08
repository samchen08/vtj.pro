# 设计器与渲染器

`@vtj/designer` 管理编辑环境，`@vtj/renderer` 把区块 DSL 转成 Vue 组件。预览和运行时复用渲染器，画布还会注入设计工具和编辑上下文。

## 设计器怎样更新画布

1. `Engine` 载入项目和当前文件，创建 Provider、资源管理器与 `Simulator`。
2. `Simulator` 准备 iframe、依赖与渲染环境。设计器内部 `Renderer` 将区块挂载到画布。
3. `Designer` 处理鼠标选择、拖放目标、插槽选择与落点，把操作写回 `BlockModel` 和 `NodeModel`。
4. 渲染层处理模型变更并更新画布。引擎同时负责保存变更，区块修改会使相关 DSL 缓存失效。

画布编辑入口可从 `packages/designer/src/framework/designer.ts`、`simulator.ts`、`renderer.ts` 追踪。 [项目模型与区块模型](../core/project-and-block-models.md)

## 渲染器怎样实例化区块

`Provider.createDslRenderer` 装配当前模式、组件、依赖、API 和区块加载器。底层 `createRenderer` 返回 Vue 组件及上下文访问入口。每个区块实例创建自己的 `Context`，解析本实例的 props、状态与表达式。复用组件定义时，各实例的数据仍各自维护。

区块加载器解析本地 Schema、远程 Schema 或插件引用。渲染器沿组件树检查区块的间接循环引用。Provider 缓存成功读取的区块 DSL，供画布渲染器重建时复用。

源码入口为 `packages/renderer/src/render/block.ts`、`context.ts`、`loader.ts` 和 `packages/renderer/src/provider/provider.ts`。 [渲染模式与服务](../core/engine-provider-and-service.md) · [最小运行时示例](../started/integration-guide.md)

## 在画布上复现一次更新

准备一个空页面和一个可复用区块，把同一区块放进页面两次，再分别选中它们。设计器中的节点被选择后会显示辅助框；切换到预览，查看正常运行效果。

修改区块里的按钮文本，再返回引用页面。可以分别检查下面三个位置。

1. **设计器节点树。** 查看当前节点的选择、层级和插槽归属。拖放位置不符预期时，先确认投放的是子节点还是同级节点。
2. **区块和页面数据。** 区块的 DSL 更新，引用页通过区块 ID 关联它。若调试时读到了旧内容，检查设计器是否接收到区块变更事件及 Provider 缓存是否失效。
3. **运行时组件。** 两处引用复用组件定义，并各自持有上下文。一个实例的 props 与局部状态应独立于另一个实例。

定位画布偶发刷新时，从 Designer 的选择和拖放事件开始，沿 Engine 当前区块、Simulator、Provider 与 loader 查找重建点。设计视图、预览和应用源码模式的加载入口见 [Provider 模式](../core/engine-provider-and-service.md#provider-模式)。
