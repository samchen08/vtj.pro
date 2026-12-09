# VTJ 使用与技术手册

VTJ 是一套面向 Vue 3 应用的低代码开发工具。你可以用设计器搭建页面，以 DSL 描述和保存页面行为，再选择直接渲染 DSL 或生成 Vue 源码。它也提供应用脚手架、UI 组件、平台适配、编辑器扩展和 AI 协作能力。

<figure class="wiki-diagram">
  <div tabindex="0" aria-label="技术图解">
    <img src="./diagrams/vtj-overview.svg" alt="VTJ 从设计器和已有 Vue 代码进入 DSL，再连接运行时与 Vue 出码">
  </div>
  <figcaption>横向滑动查看完整图解</figcaption>
</figure>

## 选一条阅读路线

| 你现在想做什么               | 从这里开始                                          | 接下来                                                                                                                                                                                                   |
| ---------------------------- | --------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **第一次使用 VTJ**           | [选一种使用方式](./started/choose-a-workflow.md)    | [做出第一个页面](./started/index.md) → [让页面加载数据](./started/data-page.md) → [提取可复用区块](./started/reusable-blocks.md) → [成员管理实战](./started/member-management.md)                        |
| **跟着在线设计器做成员后台** | [设计器操作手册](./designer/index.md)               | [认识工作区](./designer/workspace.md) → [组织页面与路由](./designer/pages-and-layout.md) → [搭建列表并适配窄屏](./designer/materials-and-styles.md)                                                      |
| **理解内部原理**             | [架构概览](./core/index.md)                         | [项目与区块](./core/project-and-block-models.md) → [设计器](./package/designer-and-renderer.md) → [渲染器](./core/rendering-modes.md) → [解析与出码实战](./core/code-generation-and-parsing-pipeline.md) |
| **接到自己的工程**           | [已有 Vue 项目集成](./started/integration-guide.md) | [选择 Web、H5 或 UniApp](./package/platform-implementations.md) → [发布与部署](./dev/deployment.md)                                                                                                      |
| **想做自己的组件或扩展**     | [选择扩展入口](./dev/index.md)                      | [制作物料](./dev/material-authoring.md) → [区块插件与设计器扩展](./dev/plugin-system.md)                                                                                                                 |
| **希望让 AI 协助改页面**     | [启用智能体与选择模型](./ai/setup-and-models.md)    | [AI 成员管理实战](./ai/member-management-with-agent.md) → [图片与设计稿元数据](./ai/image-and-design-metadata.md) → [宿主接入](./ai/host-integration.md)                                                 |
| **遇到问题或需要查接口**     | [按症状排查](./reference/troubleshooting.md)        | [术语](./reference/glossary.md) · [包与平台](./package/index.md) · [API 参考](../typedoc/modules.md)                                                                                                     |

## 先用一个页面走完流程

问候页面是手册的第一个小项目。它从画布上的按钮开始，在同一个 Web 项目中继续练习数据加载、可复用区块与本地发布。每一步都给出能观察的结果，例如 DSL 字段、文件路径、路由或运行表现。 [开始动手](./started/index.md)

组件配置、设计器面板和平台操作也可查阅 [使用指南](../guide/index.md)。本次校对使用 `vtj` 的 `next` 分支提交 `d6c1dfb46` 和 `vtj-pro` 提交 `572d73b`。脚手架版本和实测环境见各教程的说明。
