# 代码生成器：从区块 DSL 到应用源码

`@vtj/coder` 的 `generator(options)` 返回 Vue SFC 字符串。设计器的源码视图用它显示当前 DSL 对应的 Vue，本地**发布文件**则调用文件服务生成并写入目标路径。写完以后由应用构建加载 Vue 模块。

## 1. 生成前要准备什么

| 入参                       | 用途                                                                                                   |
| -------------------------- | ------------------------------------------------------------------------------------------------------ |
| `dsl`                      | 当前页面或区块的节点、状态、事件及样式。                                                               |
| `project`                  | 建立项目文件索引。内部区块根据 ID 匹配源码路径，例如 `@/components/cards/status-card.vue`。            |
| `componentMap`             | 组件物料表，键是组件名称，用于生成组件导入和处理组件形态。                                             |
| `dependencies`、`platform` | 解析库成员引用、组件依赖与平台行为。例如配置了 easycom 的依赖，出码时按规则省略相应组件的显式 import。 |

独立调用时将 `project`、`dependencies` 和 `platform` 一并传入。生成器有默认参数，单独传入 `project` 不会自动将项目依赖和平台填到其他选项。计数器只用原生标签和 Vue API，可以使用空的物料表。依赖业务区块或组件库的页面应使用真实项目的物料与依赖。

## 2. 生成器如何组织模板、脚本和样式

1. **收集信息。** `generator.ts` 深拷贝 DSL，交给 `Collecter` 遍历节点、属性和代码字段。它收集库成员、循环与插槽作用域、节点样式、远程区块及插件依赖。
2. **整理输出片段。** 根据 `dsl.apiMode` 选择 Options 或 Composition 路径。两条路径均处理模板、组件导入、样式和脚本字段。源码里的 `packages/coder/src/parser/` 是出码片段的解析逻辑。
3. **处理作用域和初始化。** Composition 路径从区块 DSL 建立符号表，把 `this.count.value` 一类访问转成脚本的局部变量引用，模板用 Vue 的自动解包。初始化声明按依赖关系排序，随后生成监听、提供值、生命周期和暴露项。
4. **拼接 SFC。** `templates.ts` 将输出片段组合为模板、脚本和 scoped 样式。生成器默认使用 TypeScript 和 CSS，可通过 `ts`、`scss` 以及 `formatterDisabled` 配置相关输出。最终经过格式化。

| 区块模式                   | 出码后如何组织                                                                                                                    |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| Options 或未设置 `apiMode` | `defineComponent` 配合 VTJ 的 `setup` 模板，初始化 `state` 和 Provider；按 Options 方式组织 methods、computed、watch 和生命周期。 |
| `apiMode: 'composition'`   | `<script setup>` 中生成 `ref`、`reactive`、局部方法与 Vue 宏。模板引用统一使用对应变量名。                                        |

以计数器为例，DSL 的 `refs.count` 生成 `const count = ref(0)`，按钮上的 `this.increment` 生成 `@click="increment"`。条件里的 `this.count.value > 0` 会回到模板里的 `count > 0`。生成文件还包含 `useProvider({ id, version })`；将文件拿到自己的 Vue 应用使用时，要安装并注入 VTJ Provider。 [Vue 项目接入](../started/integration-guide.md)

对含循环与插槽的页面，生成器会把 `this.context.item.id` 恢复为循环作用域中的 `item.id`，把 `slot: { name: 'header', params: ['title'] }` 组织成 `<template #header="{ title }">`。如果该组件的 `from` 是 `{ type: 'Schema', id: 'status-card' }`，且项目中的对应区块 `filePath` 是 `cards/status-card`，出码会使用以下导入。

```ts
import StatusCard from '@/components/cards/status-card.vue';
```

## 3. “看源码”和“发布文件”分别走哪条链路

| 操作                      | 实现与结果                                                                                                                                 |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| 打开设计器**源码**        | 源码面板调用 `Service.genVueContent(project, dsl)` 显示当前区块生成的内容。                                                                |
| 在源码面板**保存**        | `Service.parseVue` 将编辑的文本转换为 DSL，再更新当前模型。这样可以回到设计视图继续编辑。                                                  |
| 点击**发布文件**          | Engine 调 `Service.publishFile`。本地 DevTools 按 ID 读取保存的区块 DSL，载入物料映射，调用 `generator`，再通过 Vue 文件仓储写入目标路径。 |
| 访问发布后的 Web 应用页面 | Web 模板的 Provider 在 Raw 模式用模块表加载 Vue 文件。构建、路由和部署由应用工程管理。                                                     |

本地 Web/H5 页面的目标目录是 `src/views/`，UniApp 页面是 `src/pages/`，复用区块是 `src/components/`。文件路径优先使用 `filePath`，没有配置时使用 ID。页面路由是单独的配置。 [文件结构与发布](./workspace-files.md)

## 4. 用计数器完成一次出码验收

1. 在设计器导入[计数器 SFC](./code-generation-and-parsing-pipeline.md#counter-lab)，确认 DSL 可预览。也可以运行同一页的 Node 命令，得到独立的 `CounterPanel.generated.vue`。
2. 在生成的 Vue 里核对 `v-model="label"`、`@click="increment"`、`ref(0)` 与两条条件分支。区块使用 Composition 时，应得到 `<script setup>`。
3. 在本地设计器点**发布文件**，从页面信息核对生成路径与应用路由。在 Web 模板打开该路由，重复点击、修改标题和刷新动作，确认初始状态和更新规则一致。
4. 把生成的 SFC 再交给解析器，检查 `apiMode`、关键状态和绑定。文件格式、版本标记、部分节点结构会被重新组织，验收标准以行为和构建结果为准。

| 现象                                | 优先检查                                                                                                          |
| ----------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| 生成文件里没找到预期组件导入        | `from`、物料 `componentMap`、依赖包及 easycom 配置。                                                              |
| 区块 import 找不到目标              | `project.blocks`、区块 ID 与 `filePath`，以及构建的 `@/` 别名。缺少项目索引时，生成器可能使用 `./<id>.vue` 回退。 |
| 挂载时报 `Can not find provider`    | 主应用是否调用 `app.use(provider)`。                                                                              |
| 开发环境提示版本不一致              | `useProvider` 对照生成文件里的版本与对应区块 DSL 的 `__VERSION__`。确认 ID 对应正确后重新发布。                   |
| 源码预览正确，磁盘里的 Vue 仍是旧版 | 核对**发布文件**、文件服务读到的 DSL 和实际输出路径。                                                             |

源码从 `packages/coder/src/generator.ts` 进入，收集器在 `collecter.ts`，两种脚本模板在 `templates.ts`。本地发布入口为 `packages/local/src/service.ts` 的 `publishFile`。出码测试见 `packages/coder/tests/generator.test.ts` 和 `composition.test.ts`。

[Vue 导入与解析](./vue-parser.md) · [本地构建与部署](../dev/deployment.md)
