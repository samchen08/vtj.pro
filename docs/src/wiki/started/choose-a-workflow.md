# 认识 VTJ 与选择使用方式

VTJ 面向用 Vue 3 开发应用的团队。页面可以先在设计器中组合组件，再用 DSL 运行时加载。需要交给现有 Vue 工程构建时，可发布成 Vue 单文件组件（SFC）。已经写好的 SFC 也可以尝试导入设计器，按支持的语法恢复结构与绑定。

<figure class="wiki-diagram">
  <div tabindex="0" aria-label="技术图解">
    <img src="../diagrams/vtj-overview.svg" alt="VTJ 设计器、SFC 和智能体通过区块 DSL 衔接渲染和出码">
  </div>
  <figcaption>横向滑动查看完整图解</figcaption>
</figure>

## 先理解手里的四种成果

| 成果 | 内容 | 怎么验证 |
| --- | --- | --- |
| 项目配置 | 页面和区块索引、依赖、API、平台和全局设置。 | 打开设计器，确认项目、首页和资源可用。 |
| 区块 DSL | 节点树、状态、传参、事件、数据源与样式。 | 在 DSL 视图和画布预览核对页面行为。 |
| Vue 源码 | 发布后生成的页面或区块 Vue 文件。 | 查看 Git diff，运行源项目和生产构建。 |
| 部署产物 | Vite 或 UniApp 构建后的分发文件。 | 用浏览器或对应目标端工具实际打开。 |

## 选出与你项目最接近的入口

| 目标 | 第一个动作 | 合适的阅读入口 |
| --- | --- | --- |
| 给新业务做页面 | 先建 Web 项目，把一页从画布发布到应用。 | [第一个页面](./index.md) |
| 在已有 Vue 项目用 VTJ | 先在既有组件中渲染一个 DSL 区块，再决定是否接入本地设计器。 | [Vue 项目集成](./integration-guide.md) |
| 给运营团队共享在线编辑 | 明确宿主、项目持久化、账号与权限。验证一轮编辑、保存和读取。 | [服务边界](../core/engine-provider-and-service.md) |
| 做移动端 | 普通移动网页选 H5，需要 UniApp 目标时选 `uniapp` 模板。 | [平台选择](../package/platform-implementations.md) |
| 开发自己的物料或扩展 | 决定是交付组件、描述数据还是更改设计器本身。 | [扩展开发](../dev/index.md) |
| 借助智能体编辑 | 先用可回滚的样例页做一轮有明确范围的修改。 | [AI 实操](../ai/working-with-agent.md) |

研究技术实现时，可以从[项目与区块模型](../core/project-and-block-models.md)入手。发现设计器和应用页显示不同时，先判断当前视图在读 DSL、源码，还是上一次构建的产物。 [渲染路径](../core/rendering-modes.md)
