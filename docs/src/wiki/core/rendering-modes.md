# 渲染、预览与源码模式

同一个项目可以出现在设计器、运行时应用和出码后的 Vue 工程里。判断当前显示从哪里来，是定位“画布正常、应用打不开”最有效的第一步。

<figure class="wiki-diagram">
  <div tabindex="0" aria-label="技术图解">
    <img src="../diagrams/render-modes.svg" alt="Provider 根据 Runtime 或 Raw 模式分别加载 DSL 和 Vue 模块">
  </div>
  <figcaption>横向滑动查看完整图解</figcaption>
</figure>

## 设计器如何呈现一个区块

Engine 持有当前区块的编辑模型，Simulator 提供画布环境。在设计视图中，渲染器根据 DSL 创建节点，同时让设计器关联画布元素、节点模型、选区和拖放位置。预览用于检查当前 DSL 的页面行为。

修改节点后，可先在设计视图确认属性变化，再打开预览检查事件是否真正执行。单独打开应用入口时，应核对它使用哪种 Provider 模式。

## 两种应用加载方式

| 模式 | Provider 查找什么 | 什么时候使用 |
| --- | --- | --- |
| `ContextMode.Runtime` | 项目文件记录对应的区块 DSL。可由模块表或服务提供，再经 loader 和渲染器构造 Vue 组件。 | 嵌入可动态加载的 DSL，或用服务托管页面协议。 |
| `ContextMode.Raw` | 文件记录规范化后的源码路径、模块表中的 Vue 文件。 | 已发布为 Vue 源码，并由应用本身构建的页面。 |

应用模板默认使用 Raw。若已注册页面记录却没有对应源码模块，开发时可能显示启动组件，生产中可返回空组件。若 Runtime 下区块为空，先检查 DSL 是否存在，再检查它引用的组件或区块能否加载。

运行时实例都有自己的 `Context`，用于读取 props、表达式、refs、方法和数据源。复用一个区块的组件定义时，不同实例仍各自保存局部状态。Vue 渲染树中的 `Suspense` 承接异步区块初始化。

## 用一次变更验证路径

1. 在设计器内修改按钮文本，检查当前 DSL 预览会显示新文本。
2. 打开 Web 模板的应用路由。再次**发布文件**以后对照 Vue 源码和应用渲染结果。
3. 在独立 Runtime 示例中替换 DSL 文本，验证直接渲染时不需要生成对应页面文件。 [可执行的接入示例](../started/integration-guide.md)

源码入口是 `packages/renderer/src/provider/provider.ts` 的 `getRenderComponent` 和 `createDslRenderer`，以及 `packages/renderer/src/render/block.ts` 的 `createRenderer`。
