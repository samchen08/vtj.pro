# 引擎、提供者与服务

| 名称 | 所属包 | 职责 |
| --- | --- | --- |
| `Engine` | `@vtj/designer` | 初始化设计项目，维护当前编辑文件、资产、模拟器与历史记录，响应设计器事件。 |
| `Provider`、`createProvider` | `@vtj/renderer` | 初始化应用项目、资源、API 和路由，获取 DSL 或源码模块，提供渲染上下文。 |
| `Service` | `@vtj/core` | 约定项目和区块的读写、历史管理、转换与出码接口。 |

## 设计器初始化

`Engine` 创建 `ContextMode.Design` 的 Provider，并调用 `service.init(project, true)` 加载设计项目。成功后将项目包装为 `ProjectModel`，交给 Provider，初始化项目历史并挂载设计器。项目、区块和节点的变更事件由引擎协调载入、保存和出码。模拟器负责为画布准备渲染环境。

设计模式下的 Provider 使用引擎提供的项目。应用独立启动时，`createProvider(options)` 返回 Provider 实例、`onReady` 回调入口和 `ready` Promise。Provider 优先加载模块表内的项目 JSON，否则调用服务初始化。完成资源与 API 初始化后，Web 和 H5 还会处理 Vue Router 路由。 [集成示例](../started/integration-guide.md)

## Provider 模式

| 模式 | 行为 |
| --- | --- |
| `Design` | 供设计器使用，配合画布和模拟器。 |
| `Runtime` | 加载区块 DSL，由渲染器构建 Vue 组件。 |
| `Raw` | 应用通过模块表查找对应 Vue 文件。开发时缺少源码可显示平台启动组件。 |
| `VNode` | 为底层渲染节点提供虚拟节点上下文。 |

`Provider.getDsl(id)` 先查实例内缓存，再从模块表或 `service.getFile` 加载。成功结果按区块 ID 缓存，供同一个 Provider 下的渲染器重建复用。设计器在区块内容变更及区块文件集合变更时失效相应缓存。

## 服务实现

- `LocalService` 位于 `@vtj/renderer`，通过 `createServiceRequest` 调用本地 DevTools 中间件。Web、H5 和 UniApp 的应用模板都使用这一入口。
- `@vtj/local` 提供 `createDevTools`。它在开发端安装 Vite 中间件和文件仓储，也向构建过程提供资源拷贝与路径配置。
- `MemoryService` 和 `StorageService` 也由渲染器包导出。前者的存储生命周期与实例一致，后者使用浏览器存储。
- 自定义服务应实现宿主流程实际调用的 `Service` 方法。后端建模能力通过可选的 `getBackendCapabilities` 和 `getBackendDraft` 声明，草稿与前端项目 DSL 分开保存。

源码入口为 `packages/designer/src/framework/engine.ts`、`packages/renderer/src/provider/provider.ts`、`packages/renderer/src/services/` 和 `packages/core/src/protocols/service.ts`。

## 练习 追踪编辑、保存和读取

打开已经发布的问候页面，在设计器中修改按钮。打开浏览器开发者工具的网络面板，筛选本地 `__vtj__/api` 请求。DevTools 的请求体使用 `type` 表示操作，使用 `data` 携带项目、区块或查询目标。按操作顺序对照下表。

| 你做的动作 | 对应方法 | 可观测结果 |
| --- | --- | --- |
| 第一次打开本地设计器 | `service.init(project, true)` | 项目 JSON 初始化，设计器拿到项目并建立模型。 |
| 修改当前区块的节点 | `service.saveFile(dsl, project)` | 区块 JSON 更新；项目页面清单仍指向同一个 ID。 |
| 切换到另一个区块再返回 | `getFile` 或 Provider 内的缓存路径 | 画布恢复该文件的内容。重复引用区块时，网络面板里的请求数可能更少。 |
| 发布当前文件 | `service.publishFile(project, file)` | 本地中间件调用生成器，写入对应的 `.vue` 文件。 |

需要调试单次请求时，可从 `packages/renderer/src/services/local.ts` 跟到 `packages/local/src/controller.ts`，再进入 `packages/local/src/service.ts` 和相应 `repository/`。检查响应中的 `success`、`code` 和 `msg`，HTTP 成功只表示中间件已返回响应。

## 将文件服务换成自己的实现

先决定宿主会触发哪些操作，再替换实现。只渲染项目时，优先接好项目加载、DSL 加载和依赖装配。支持在设计器编辑时，加上文件和项目保存、历史与发布。把权限校验放在服务端接口，界面上的可用性配置只负责呈现操作入口。

验证替换时打开一个既有页面，修改后离开再返回，最后发布并重启服务后再次打开。这样能分别覆盖读取、持久化和出码。
