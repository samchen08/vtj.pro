# 文件、保存与发布

在设计器里按下保存、预览、发布文件和构建应用，得到的是不同阶段的成果。可以依次查看 DSL、Vue 文件和构建产物，确定本次修改到了哪一步。

<figure class="wiki-diagram">
  <div tabindex="0" aria-label="技术图解">
    <img src="../diagrams/edit-publish.svg" alt="画布操作修改模型，文件服务保存 DSL，发布生成 Vue SFC">
  </div>
  <figcaption>横向滑动查看完整图解</figcaption>
</figure>

## 默认本地目录

| 内容           | Web / H5                        | UniApp                                   |
| -------------- | ------------------------------- | ---------------------------------------- |
| 项目索引       | `.vtj/projects/<项目 ID>.json`  | `src/.vtj/projects/<项目 ID>.json`       |
| 页面和区块 DSL | `.vtj/files/<文件 ID>.json`     | `src/.vtj/files/<文件 ID>.json`          |
| 页面出码       | `src/views/<filePath>.vue`      | `src/pages/<filePath>.vue`               |
| 共用区块出码   | `src/components/<filePath>.vue` | `src/components/<filePath>.vue`          |
| 目标产物       | `dist/`                         | 随目标和脚本变化，例如 `dist/build/h5`。 |

`filePath` 可以与 ID 不同。已有工程或宿主可通过文件协议、Vite 配置和服务实现使用不同的存放方式。查找源码时优先看文件记录和实际路径。 [模型与文件索引](./project-and-block-models.md)

## 保存有什么效果

画布将操作写入节点或区块模型，引擎监听变更并调用 Service。当前画布显示内存中的编辑内容，本地设计器的独立预览按文件 ID 读取保存的 DSL。保存失败时，两处可能出现差异。历史面板可用于检查或恢复编辑状态，团队也可以用 Git 审查本地 DSL 与出码文件。

对于使用文件服务的项目，是否持久保存、如何隔离项目以及如何保存历史，取决于所接入的服务。如要更换宿主，先试一次“保存 → 重启 → 再打开”。

## 发布和构建有什么效果

本地**发布文件**按 ID 读取已保存的区块 DSL，并生成选中页面或区块的 Vue 源码。**整站发布**先处理本地区块，再处理可发布页面。UniApp 整站发布还会同步页面配置。若本地代码和 DSL 都是团队维护的成果，先约定生成文件的维护入口，再决定如何修改。

应用构建消费源码和相关配置。更新了 DSL 但应用读的是 Raw 模块时，需要重新发布。已经发布但线上没变化时，再核对部署的构建产物。 [部署流程](../dev/deployment.md)

## 生成文件与手写代码怎样一起维护

本地文件服务发布同一页面时，会用同一路径对应的生成结果重写 Vue 文件。直接在该文件中写的逻辑，如果还没有同步回 DSL，下次出码时会被覆盖。需要长期手写的逻辑可以放在另外的组件、composable 或源码页面中，再让可视化页面引用它。

整站发布会处理可出码的页面和本地 Schema 区块，跳过标记为 `raw` 的页面、外部 DSL 引用和插件区块。调整已有文件的路径时，设计器可能移除原生成文件并在新路径生成。团队评审时同时看项目索引、区块 DSL 与 Vue 文件的差异。

### 一次发布前检查

1. 从项目里的页面记录确认 `id`、`filePath` 和 `routePath`，对应到区块 JSON 与 Vue 文件。
2. 查生成 Vue 文件的改动和外部依赖，确认手写逻辑在独立文件或已经同步进 DSL。
3. 先发布有变更的区块和引用页，再比较出码结果。模板默认忽略日志与历史记录，Git 评审关注项目、区块 DSL 和所需源码。
4. 打开应用路由验收。文件改名时，验证旧入口如何处理，同时检查其他页面对区块的新路径引用。

源码入口为 `packages/local/src/service.ts` 的 `publishFile`、`publish`，以及 `packages/designer/src/framework/engine.ts` 的文件变更处理。
