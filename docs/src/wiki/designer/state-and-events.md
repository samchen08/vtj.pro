<script setup>
import { withBase } from 'vitepress';
</script>

# 用状态、指令和事件做成员筛选

接着[第一批成员后台](./index.md)练习。这次在同一个 Web 应用增加「成员交互练习」页。输入条件只改变输入框，提交后才筛选，点击某一行的按钮会把当前成员交给页面方法。先用三条示例记录跑通，再在下一章换成接口结果。

## 1. 建立练习页

在**页面管理 → 新增**创建普通页面。名称填 `MemberInteractions`，标题填「成员交互练习」，打开**包含母版**。选中新页面后，切换工作区右上的**源码**，粘贴 <a :href="withBase('/examples/designer-workshop/MemberInteractions.vue')" download>MemberInteractions.vue</a> 的完整内容。点击源码面板的**保存**并确认，看到「保存成功」后切回**设计**。

::: details 查看完整 Vue 示例

<<< ../../public/examples/designer-workshop/MemberInteractions.vue

:::

![在线设计器的源码视图中粘贴成员交互示例，等待保存为页面 DSL](../assets/designer-interactions/import-page.webp)

导入之后可以逐个在面板里修改配置。若想复用第一批画布里的表格和输入框，可先按下文核对状态与绑定，再参考[成员管理实战的画布搭建步骤](../started/member-management.md#canvas)把同样的绑定用在 `ElTable` 和 `ElInput` 上。

## 2. 从页面设置找出数据和动作

点击顶部**页面设置 → 设置**。源码使用 Composition API，所以可看到**响应式: ref**、**响应式: reactive** 等入口。本例的值集中在以下几处。

| 位置        | 本例内容                                                     | 使用时机                                                                                                                |
| ----------- | ------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------- |
| 响应式: ref | `rows`、`keyword`、`appliedKeyword`、`showHints`、`selected` | 记录会变化的列表、输入、已提交的筛选条件和界面状态。在绑定器里读写 `this.keyword.value` 之类的值。                      |
| 计算属性    | `visibleRows`                                                | 根据 `rows` 和 `appliedKeyword` 派生匹配列表。组件循环绑定 `this.visibleRows.value`。                                   |
| 组件方法    | `search`、`selectMember`                                     | 一个处理提交，一个接收当前行并更新选中项。                                                                              |
| 侦听器      | 监听 `keyword`                                               | 输入清空时同步清除已提交条件和选中项。输入其他内容仍需主动提交。                                                        |
| 生命周期    | 本例由用户提交触发                                           | 需要进页自动加载时，在 Composition 页面选 `onMounted` 调用加载方法。使用 Options API 的页面有自己的生命周期与状态面板。 |

![页面设置中列出了关键 ref、计算属性及用于筛选的两个组件方法](../assets/designer-interactions/page-state.webp)

若直接在面板搭建，把输入值与已提交值分开。输入框给 `keyword`，`search` 再把清理后的字符串赋给 `appliedKeyword`。如果计算属性直接读取 `keyword`，每次输入都会触发筛选。

## 3. 拆看同一页的四种绑定

打开左侧**大纲树**。导入后的节点仍能在右侧配置，定位不到隐藏节点时先展开大纲。

1. 选 `ElInput`。在**属性**中查看占位符「输入研发试一试」，它是普通文本。切到**指令 → 双向绑定**，展开 `v-model: modelValue`，核对绑定变量是 `this.keyword.value`。双向绑定既需要读值，也需要可写的目标。
2. 选中显示说明的 `p`，在**指令**核对 `v-show`。说明区域经常显隐，所以使用同一个节点。表格和空结果则使用 `v-if`、`v-else`，分别展示两种互斥结果。
3. 展开表格的 `tbody`，选中数据行的 `tr`。在**指令 → 循环**核对循环数据使用 `visibleRows`，迭代变量名是 `member`。再到**属性 → 通用属性 → key**核对绑定取当前行的 `member.id`。使用稳定 ID，筛选或排序后 Vue 才能跟踪同一条记录。
4. 选表单，在**事件**核对 `submit` 和 `prevent`。再选数据行下的「查看」按钮，核对 `click` 把当前 `member` 传给 `selectMember`。循环变量只在当前行和其子节点可用，在 VTJ 表达式里可写成 `this.context.member`。

![从 ElInput 的双向绑定打开绑定器，编辑器显示 this.keyword.value](../assets/designer-interactions/input-binding.webp)

![表格的数据行以 member 为迭代变量，循环数据使用表达式](../assets/designer-interactions/loop-settings.webp)

普通值旁的**绑定变量**图标会打开表达式编辑器。像占位符这样固定的文本可直接填写，要跟随状态变化的布尔值和文本则用表达式。修改事件时把函数完整填入编辑器，保留事件要接收的参数。

源码使用显式的 `v-model:modelValue`。导入省略参数的 `v-model` 时，预览可能仍可读写，设计器的具名栏位却会留空。需要从面板继续维护时，在源码声明 `modelValue` 参数再导入。

## 4. 在预览里验证输入、显示和事件

| 在预览中操作                     | 可观察结果                                |
| -------------------------------- | ----------------------------------------- |
| 刚打开页面                       | 表格显示张宁、林遥、陈晓三人。            |
| 输入「研发」，点击查询           | 只剩张宁，计数为 1。                      |
| 点「查看张宁」，再点「切换说明」 | 页面显示「已选择 张宁」和清空输入的说明。 |
| 改为「无人」并查询               | 表格切换为「暂无匹配成员」。              |
| 清空整个输入框                   | 侦听器恢复三条原始记录，并清除选中提示。  |

![在线预览筛选后只剩张宁，行按钮回传成员，说明区域已切换为显示](../assets/designer-interactions/filter-preview.webp)

![查询不存在的成员时切换为空结果，匹配数显示 0](../assets/designer-interactions/filter-empty.webp)

如果输入后列表不更新，先检查提交的是不是 `appliedKeyword`。点击行按钮没显示人名时，检查当前事件是否还位于 `tr` 的循环下，以及绑定器中的迭代变量名是否一致。

继续把真实的请求结果接入同一份 `rows`。 [把 API 与页面数据源接进列表](./api-and-data-sources.md)
