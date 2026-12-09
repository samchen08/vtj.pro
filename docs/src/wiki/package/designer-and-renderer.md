# 设计器：从画布操作到区块 DSL

在画布上拖动按钮、修改属性或绑定事件，`@vtj/designer` 把操作写到区块和节点模型，再把更新后的 DSL 交给画布和文件服务。用下面的练习，可以分别检查画布里的元素、已保存的 DSL 和发布后的 Vue 文件。

<figure class="wiki-diagram">
  <div tabindex="0" aria-label="画布修改和发布流程">
    <img src="../diagrams/edit-publish.svg" alt="画布操作修改节点模型，由 Engine 和 Service 保存 DSL，发布时生成对应 Vue 文件">
  </div>
  <figcaption>横向滑动查看完整图解</figcaption>
</figure>

## 1. 打开文件时，谁负责什么

| 源码对象                | 负责什么                                                                                                                                                              | 调试时看什么                                                                                              |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| `Engine`                | 用 `Service.init` 载入项目，装配设计态 Provider、`Assets`、`Simulator` 与设计器骨架。激活普通页面或区块时，通过文件 ID 读取 DSL、创建 `BlockModel` 并初始化文件历史。 | `project.currentFile` 是文件记录，`engine.current.value` 是当前编辑模型。源码页面走独立入口。             |
| `Simulator`             | 在 iframe 准备 Vue、依赖脚本、样式和组件表，建立画布环境。                                                                                                            | `createEnv` 中的 `components`、`library` 和 `apis`。第三方组件缺失时，在画布 iframe 内查资源。            |
| `Designer`              | 管理悬停、选区、拖放和插入位置，将用户操作提交到模型。                                                                                                                | 目标节点 ID、父节点、落点类型和插槽。                                                                     |
| 设计器内部的 `Renderer` | 将 `block.toDsl()` 变为响应式数据，调用 `Provider.createDslRenderer`，用 iframe 的 Vue 和组件表创建画布应用。                                                         | `renderer.ts` 中的 `render`、`syncNodes`。区块如何变成 Vue 渲染树见[渲染器](../core/rendering-modes.md)。 |

组件物料中的 `snippet` 提供初始节点结构、属性和子节点。由 `Assets` 管理的物料描述用于面板、插槽和投放规则，Simulator 装入的 Vue 组件才负责显示和响应事件。组件在物料面板可见却无法渲染时，应分别核对两处配置。 [物料制作](../dev/material-authoring.md)

## 2. 拖放如何更新树

1. **定目标。** `Designer.getHelper` 从画布事件路径查找 VTJ 元素，通过 `data-vtj` 或元素上的 `__vtj__` 找到 `NodeModel`。计算当前位置落在目标中间还是边缘，决定是插入子节点还是同级节点。
2. **定插槽。** `resolveSlots` 合并物料声明和组件实例通过 `$vtjDynamicSlots()` 暴露的动态插槽。默认插槽且无参数时可以省略 `slot` 字段。命名插槽或带参数的插槽应在 DSL 里保留相应归属。
3. **改模型。** 从物料面板拖入时，`createNodeDsl` 合并 `snippet`、组件名和 `from`，再由 `BlockModel.addNode` 插入。移动现有节点时调用 `BlockModel.move`，移动前后的节点 ID 可以用来核对同一个节点。
4. **刷新选区。** 异步区块的 DOM 可能稍后才出现，设计器在投放后会再次校正选区位置。排查父子关系优先看大纲与 DSL，再看画布边框。

拖放校验会拒绝把节点放进自身或其后代。组件容器还可通过物料的 `parentIncludes` 和 `childIncludes` 约束结构。使用【添加组件】时，设计器也会验证当前文件、目标是否仍存在，以及选择的插槽是否有效。

动手时，可先在[成员管理的空白画布教程](../started/member-management.md#canvas)拖入布局容器、输入框和表格。给其中一个输入框添加状态绑定，然后检查节点的父级、`from`、`props` 和 `directives`。下图展示了输入框的双向绑定设置。

![成员管理画布中为输入框配置 v-model 双向绑定](../assets/member-management/visual/07-input-model.png)

## 3. 一次修改如何刷新、保存和发布

| 动作                              | 画布行为                                                                                              | 文件行为                                                                 |
| --------------------------------- | ----------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| 修改节点属性、事件或指令          | `EVENT_NODE_CHANGE` 触发 `syncNodes()`，用最新的完整节点树更新响应式 DSL。                            | Engine 调用 `saveCurrentFile`，序列化当前区块并交给 `Service.saveFile`。 |
| 增删节点、跨父级移动、改变插槽    | 当前文件收到 `EVENT_BLOCK_CHANGE`。区块级属性快照一致时同步整棵节点树，旧父节点下的子节点也会被移除。 | Engine 使该区块的 DSL 缓存失效，并保存区块。                             |
| 改区块状态、方法、样式或 API 模式 | 区块级属性与快照不同，设计器在活动画布中卸载并重建应用。此时局部运行状态会重新初始化。                | 区块及其历史依照引擎与服务的配置保存。                                   |
| 在**源码**视图点**保存**          | 先调用 `Service.parseVue`。解析成功后用 `BlockModel.update` 更新当前区块。                            | 保存更新后的区块 DSL。进入源码视图时看到的内容来自 `genVueContent`。     |
| 点**发布文件**                    | 保留当前文件，等待宿主服务完成发布。                                                                  | 本地宿主读取已保存的 DSL 与物料，生成并写入对应 Vue 文件。               |

项目历史与文件历史分别记录。要撤销某页变更时，先确认处于该页的文件历史。项目可见的锁定也会阻止 Engine 执行保存或发布。 [文件、保存与发布](../core/workspace-files.md)

## 4. 在画布上复现一次更新

1. 新建一个低代码页面，名称填 `CounterPanel`。在**源码**视图导入[计数器示例](../core/code-generation-and-parsing-pipeline.md#counter-lab)，保存后切到**设计**。
2. 在大纲选择“加一”按钮，在右侧属性面板的**通用属性 → 文本**改为“计数 +1”。回到 **DSL** 视图，确认该节点的 `children` 已更新，`events.click.handler` 仍指向 `this.increment`。
3. 在顶部开启**响应事件**，点一次按钮，检查显示“点击次数：1”。再用本地 Web **预览**验证初始值、输入和点击。若在画布只看到选框，先核对响应事件开关。
4. 打开**源码**视图确认生成预览中的按钮文字已变化。点击**发布文件**后，到 `src/views/counter-panel.vue` 核对模板和 `increment`，再从应用路由访问。实际文件位置取决于页面的文件路径和平台配置。

| 症状                         | 优先检查                                                                         |
| ---------------------------- | -------------------------------------------------------------------------------- |
| 拖进去后节点成了兄弟节点     | 大纲中的父节点与目标落点。检查插槽选择，以及容器是否允许该子组件。               |
| 节点在大纲有记录，画布不可见 | 节点 `invisible`、条件指令、画布依赖和组件表。                                   |
| 同一区块引用仍显示旧内容     | 核对引用的区块 ID、保存结果，以及 `EVENT_BLOCK_CHANGE` 后 Provider 的 DSL 缓存。 |
| DSL 已更新，应用仍显示旧版   | 核对**发布文件**是否成功，以及应用路由使用的源码模块。                           |

源码入口集中在 `packages/designer/src/framework/{engine,simulator,designer,renderer}.ts`。属性快照比较在相邻的 `renderer-utils.ts`，源码编辑入口在 `components/widgets/raw/index.vue`，跨父级移动有 `packages/designer/tests/crossParentMove.test.ts` 可对照。
