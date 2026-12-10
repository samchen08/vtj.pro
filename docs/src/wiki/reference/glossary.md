# 术语与入口

| 术语     | 在 VTJ 中表示什么                                                   | 去哪里看                                                        |
| -------- | ------------------------------------------------------------------- | --------------------------------------------------------------- |
| 项目     | 应用级配置与文件索引，有平台、首页、依赖、API 和全局设置。          | [项目模型](../core/project-and-block-models.md)                 |
| 页面     | 带有访问路径的文件记录，可与区块 DSL 关联。                         | [第一个页面](../started/index.md)                               |
| 区块     | 可复用的组件单元，可由 DSL、外部引用或插件提供。                    | [复用教程](../started/reusable-blocks.md)                       |
| 节点     | 区块中一个标签或组件的描述，包含属性、事件、指令、子节点和来源。    | [项目、区块和节点](../core/project-and-block-models.md)         |
| DSL      | VTJ 的可序列化页面和区块描述，用于编辑、渲染、出码。                | [架构概览](../core/index.md)                                    |
| SFC      | Vue 单文件组件，即含模板、脚本和样式的 `.vue` 文件。                | [解析与出码](../core/code-generation-and-parsing-pipeline.md)   |
| 物料     | 设计器识别组件、设置器、属性和可插槽结构所需的描述及资源。          | [物料制作](../dev/material-authoring.md)                        |
| Provider | 装配项目、依赖、API、路由和加载方式的应用运行时对象。               | [引擎、服务与 Provider](../core/engine-provider-and-service.md) |
| 数据源   | 定义在页面或区块里的可调用异步数据入口，可引用项目 API 并转换结果。 | [数据、状态和事件](../core/data-and-events.md)                  |
| 出码     | 生成 Vue 源文件的过程。                                             | [保存与发布](../core/workspace-files.md)                        |
| DevTools | 本地 Vite 集成，为设计器提供项目入口、文件服务和静态资源等能力。    | [CLI 和构建系统](../dev/cli-and-build-system.md)                |

同一个“发布”入口在不同宿主可表示发布当前文件、整站生成、发布模板或平台部署。从实际菜单与成果文件判断执行了哪一种。 [发布、构建与部署](../dev/deployment.md)

[包与工作区索引](../package/index.md) · [TypeDoc API 参考](../../typedoc/modules.md)
