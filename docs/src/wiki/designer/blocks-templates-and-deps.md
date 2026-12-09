<script setup>
import { withBase } from 'vitepress';
</script>

# 把成员表单做成可复用区块

在同一个成员后台创建 `MemberEditor`，让引用页决定标题、初始姓名、是否只读，以及保存后做什么。先在一页使用两个实例，再到第一批搭好的成员详情页放入同一区块，观察它们各自的状态。

## 1. 定义一个本地设计区块

1. 打开左侧**区块管理 → 新增**。类型选**设计**，名称填 `MemberEditor`，标题填「成员编辑表单」。
2. 点击区块卡片打开文件。进入**源码**，粘贴 <a :href="withBase('/examples/member-management/MemberEditor.vue')" download>MemberEditor.vue</a> 并保存。该示例沿用已有实战的区块，源码面板显示它在本项目对应 `src/components/MemberEditor.vue`。
3. 回到**设计**，点顶部**页面设置 → 定义**，逐项核对属性、事件、插槽和暴露方法。区块内根据 `readonly` 控制输入框和保存，局部提交次数属于单个区块实例。

![在线区块管理新建 MemberEditor 时选择设计类型](../assets/designer-interactions/new-block.webp)

| 在定义面板核对什么                | 引用页如何使用                                                     |
| --------------------------------- | ------------------------------------------------------------------ |
| `title`、`readonly`               | 填不同的标题或启用只读，可以复用同一个表单。                       |
| `modelValue`、`update:modelValue` | 组成双向绑定。输入改名时，父页接收并保存自己的值。                 |
| `saved`                           | 区块提交时发送清理过的姓名。实际业务可由引用页调用不同的写入 API。 |
| `actions`                         | 带 `submit` 参数的具名插槽。父页可用自己的按钮触发区块内的提交。   |
| `resetAttempts`                   | 向宿主暴露的方法。需要从父级调用时，给实例设置组件 ref。           |

![区块定义显示 title、modelValue、readonly、saved 和 actions](../assets/designer-interactions/block-contract.webp)

## 2. 在同一页放两个实例

在**页面管理 → 新增**创建 `MemberEditorPractice`，标题「成员编辑复用」，开启**包含母版**。在新页面的**源码**视图导入 <a :href="withBase('/examples/designer-workshop/MemberEditorPractice.vue')" download>MemberEditorPractice.vue</a>。

::: details 查看引用页完整代码

<<< ../../public/examples/designer-workshop/MemberEditorPractice.vue

:::

源码从 `../components/MemberEditor.vue` 引用当前项目内的区块。若你给区块选了其他名称或分组，以区块的源码面板显示的路径为准。回到**设计 → 大纲树**，应有两个 `MemberEditor` 节点。第一个节点下有 `#actions`，选中该实例，右侧**事件**能看到 `saved`。在**属性**可改变标题或只读状态，实例的配置保存在引用页。

![引用页的大纲树中有两个 MemberEditor，第一个实例下面有 actions 插槽，右侧可看到 saved 事件](../assets/designer-interactions/block-instances.webp)

打开在线预览，在第一栏输入「方晴」，点击**确认第一位成员**。第一栏提交次数变为 1，父页显示「最近提交 方晴」。第二栏仍是林遥、次数 0，默认保存按钮禁用。这里的提交用于验证区块契约，示例页面把结果写回自己的状态。

![预览显示第一栏已提交方晴并回传父页，第二栏仍是独立的只读实例](../assets/designer-interactions/block-preview.webp)

## 3. 把同一区块用到成员详情

回到第一批的「成员详情」页。可从**区块管理**把「成员编辑表单」卡片拖到页面，也可以用源码引用。这个演示在详情页导入了下方文件，保留资料文本，再增加只读实例。用自己的详情页跟做时，可以把区块的 import 和 `<MemberEditor ... />` 加进已有源码。

::: details 详情页的可复制源码

<<< ../../public/examples/designer-workshop/MemberDetailReuse.vue

:::

若完整导入这个详情页示例，保存后选中原有资料的 `ElText`，按[上一批的路由 Meta 步骤](./pages-and-layout.md#route-meta)恢复文本绑定。预览详情应看到原来的资料、`members` 路由归类和「详情页 · 只读」的表单。详情实例初始是张宁且提交次数为 0，前一页的提交记录由前一页自己维护。

![同一个成员编辑区块在成员详情页处于只读状态，资料和路由归类仍然显示](../assets/designer-interactions/block-cross-page.webp)

如果源码导入后只有空白，先看区块是否已创建并保存，再核对 import 指向实际区块路径。在父页的 DSL 中，两处本地引用的 `from.type` 应是 `Schema`，对应同一个 `from.id`。对于 `actions` 无法触发提交的情况，先核对插槽名称、参数 `submit` 和父页按钮事件。

## 4. 分清组件库、区块、模板和依赖

| 需要做什么                           | 去哪里                                                                                      |
| ------------------------------------ | ------------------------------------------------------------------------------------------- |
| 放入通用表格、按钮或输入框           | 在**组件库**查找物料。                                                                      |
| 在多个页面复用一个有属性和事件的表单 | 在**区块管理**创建本地设计区块。外部 DSL 用**引用**，已经构建的组件及资源用**插件**。       |
| 用一份现成的布局或页面内容作为起点   | 打开在线设计器的**模板**面板，按「我的／共享」与名称查找。                                  |
| 检查物料依赖的运行库或资源是否可用   | 打开**依赖管理**，核对包名、版本、导出名称、资源 URL 和物料配置，点击已有条目查看详细配置。 |

![在线设计器左侧的模板面板提供我的、共享和搜索入口](../assets/designer-interactions/template-panel.webp)

![依赖管理展示宿主提供的组件库和第三方资源条目](../assets/designer-interactions/dependency-panel.webp)

当设计画布能选中组件但预览内容为空，先检查区块引用类型和资源路径，再检查依赖版本、脚本加载和导出名称。内置库和自定义依赖的可编辑项会有所差异。需要把区块交付给其他应用时，可继续练习[区块插件与设计器扩展](../dev/plugin-system.md)或[发布后的组件契约验收](../started/reusable-blocks.md#published-contract)。

下一章给同一成员后台加上全局状态、国际化和环境变量。 [给成员后台配置全局状态、语言和环境](./application-settings-and-env.md)
