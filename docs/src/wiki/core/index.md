# 核心架构

VTJ 用 DSL 表达项目配置、页面和可复用区块。设计器通过模型修改 DSL，文件服务负责保存和读取。运行时用 DSL 构造 Vue 组件，代码生成器也可以将同一份区块 DSL 导出成 Vue 单文件组件（SFC）。

<figure class="wiki-diagram">
  <div tabindex="0" aria-label="技术图解">
    <img src="../diagrams/edit-publish.svg" alt="从画布写入模型、保存 DSL 到生成 Vue 文件">
  </div>
  <figcaption>横向滑动查看完整图解</figcaption>
</figure>

| 层 | 主要职责 | 继续阅读 |
| --- | --- | --- |
| 协议与模型 | 描述项目、区块和节点，维护编辑状态及变更事件。 | [项目模型与区块模型](./project-and-block-models.md) |
| 设计器 | 管理项目、当前编辑文件、模拟器和画布交互。 | [设计器与渲染器](../package/designer-and-renderer.md) |
| 服务与 Provider | 读写项目和文件，装配应用的资源、路由、运行模式与渲染器。 | [引擎、提供者与服务](./engine-provider-and-service.md) |
| 代码转换 | 将 Vue SFC 解析为区块 DSL，将区块 DSL 生成 Vue SFC。 | [代码生成与解析管道](./code-generation-and-parsing-pipeline.md) |

设计视图和运行时可以用相同的区块 DSL。应用采用源码模式时，从构建纳入的 Vue 模块加载页面。选平台和构建目标时参照实际模板入口。 [平台实现](../package/platform-implementations.md)

## 跟着一个文件看四层架构

从[入门教程](../started/index.md)创建的 `Greeting` 开始，打开设计器、代码编辑器和应用页，按以下顺序比较。

1. **改画布。** 改按钮的圆角，画布先通过模型事件更新。
2. **看 DSL。** 在 DSL 视图找到 `Greeting` 的节点树，确认 `ElButton` 的 `props` 变化。项目的页面清单仍指向同一个页面 ID。
3. **执行发布。** 对照发布前后的 `src/views/greeting.vue`，定位对应的属性。这里由代码生成器使用 DSL 产生 Vue 模板。
4. **回到应用。** Web 模板的 Provider 从源码模块加载应用路由对应的组件。若在 DSL 运行时中打开相同区块，Provider 则调用渲染器现场构建组件。

用这个练习定位故障时，先看变化出现在哪一层。画布已经更新而 Vue 文件没变，检查文件发布；Vue 文件已生成但路由为空，再查 Provider 的项目和模块配置。
