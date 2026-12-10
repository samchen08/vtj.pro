# 项目模型与区块模型

<figure class="wiki-diagram">
  <div tabindex="0" aria-label="技术图解">
    <img src="../diagrams/project-schema.svg" alt="项目索引中的 PageFile、BlockFile 与区块 DSL 的对应关系">
  </div>
  <figcaption>横向滑动查看完整图解</figcaption>
</figure>

| 层次 | 持久化类型              | 编辑模型       | 内容                                                                      |
| ---- | ----------------------- | -------------- | ------------------------------------------------------------------------- |
| 项目 | `ProjectSchema`         | `ProjectModel` | 平台、页面树、共用区块索引、首页、依赖、API、全局配置、国际化和环境配置。 |
| 文件 | `PageFile`、`BlockFile` | 由项目模型管理 | 文件 ID、名称、标题、路径、来源。页面另有路由、布局和菜单等属性。         |
| 区块 | `BlockSchema`           | `BlockModel`   | 组件的 API 模式、属性、事件、状态、样式、数据源和节点树。                 |
| 节点 | `NodeSchema`            | `NodeModel`    | 标签或组件名、来源、属性、事件、指令、插槽和子节点。                      |

项目通过文件 ID 关联页面或区块。文件描述可以附带 `dsl`，本地仓储也可以按同一 ID 单独存取区块 DSL。Web/H5 的页面可形成目录树，UniApp 路径用于生成自身的页面配置。 [UniApp 集成](../dev/uni-app-integration.md)

## 状态模式

`BlockSchema.apiMode` 可取 `options` 或 `composition`。`BlockModel` 的缺省值为 `options`，`ProjectModel` 新建页面和区块时显式采用 `composition`。

- Options 模式用 `state`、`methods`、`computed`、`watch` 和 Options 生命周期保存组件逻辑。
- Composition 模式可声明 `refs`、`reactives`、`composables`、`provide` 和初始化 `setup` 代码。组合式 DSL 的表达式与生成后模板中的写法可能不同，转换器负责相应处理。 [代码生成与解析管道](./code-generation-and-parsing-pipeline.md)

## 节点来源

`NodeSchema.from` 支持依赖包名，也支持 `Schema`、`UrlSchema` 和 `Plugin`。本地共用区块通过 ID 引用，外部 DSL 通过 URL 加载，区块插件通过资源 URL 与库名定位组件。 `children` 可以是子节点数组、文本或表达式，`slot` 记录放入上级组件的插槽。 [插件系统](../dev/plugin-system.md)

## 变更如何保存

设计器通过模型 API 编辑数据。项目变更、页面与区块列表变更、区块内容变更和节点变更有各自的事件入口。Engine 订阅这些事件，通过 Service 保存对应的项目或文件。模型的 `toDsl()` 输出可序列化数据，可交给文件服务、渲染器或生成器。

源码入口为 `packages/core/src/protocols/schemas/`、`packages/core/src/models/` 和 `packages/designer/src/framework/engine.ts`。

## 练习 用页面 ID 把项目文件和 DSL 对起来

1. 在 `.vtj/projects/` 打开当前 Web 项目的 JSON，从 `pages` 找到 `name` 为 `Greeting` 的那条记录。记下其中的 `id`、`filePath`、`routePath`。
2. 在 `.vtj/files/` 查找以该 ID 命名的 JSON。这里的 `nodes` 是画布组件树，`name` 是组件名；当按钮嵌在容器里时，沿容器的 `children` 找到它。
3. 在设计器中选中按钮，只改一个属性，比如 `round`。再看 DSL，确认变化落在目标节点的 `props`。
4. 回到页面列表，用页面右侧菜单把同一页保存到区块。项目 JSON 中应新增 `blocks` 条目，同时有独立的区块 ID。页面记录仍保留自己的路由信息。

下面是面板中可能看到的节点片段。完整区块还包含块级元数据和外围容器。

```json
{
  "name": "ElButton",
  "props": {
    "type": "primary",
    "round": true
  },
  "children": "按钮"
}
```

| 字段             | 在哪里用到                                                  |
| ---------------- | ----------------------------------------------------------- |
| 页面 `id`        | 关联项目的页面记录、对应 DSL 文件和当前编辑对象。           |
| 页面 `filePath`  | 决定源码的相对路径，与页面 ID 可以不同。                    |
| 页面 `routePath` | Web/H5 应用的访问路径。                                     |
| 节点 `name`      | 对应原生标签或已注册的 Vue 组件，与页面自身名称是不同层级。 |

想将选择后的内容重用到多个页面，可以把它提取成一个共用区块，再通过区块来源引用。追踪引用问题时，先从引用节点的 `from` 读出目标 ID，再回项目的 `blocks` 查目标文件。
