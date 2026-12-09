<script setup>
import { withBase } from 'vitepress';
</script>

# 从页面提取一个可复用区块

以问候页为起点，把一个带标题的卡片抽到区块。目标是在同一个页面使用两次，传入不同标题，并能在区块内部修改共用样式。

<figure class="wiki-diagram">
  <div tabindex="0" aria-label="技术图解">
    <img src="../diagrams/project-schema.svg" alt="项目页面与可复用区块以 ID 关联 DSL 的关系">
  </div>
  <figcaption>横向滑动查看完整图解</figcaption>
</figure>

## 创建共用区块

1. 在**区块管理**新增一个本地设计区块，名称填写 `GreetingCard`。也可以从 [问候页面](./index.md) 的页面菜单执行**保存到区块**，再删去不需要共用的内容。
2. 打开区块的画布。保留一个外层容器和文本节点，在区块设置的定义区新增一个字符串属性 `title`。
3. 选中文本节点，把文本绑定到 `this.$props.title`。先提供一个便于识别的属性默认值，再在区块预览中检查。
4. 回到页面，从区块库把 `GreetingCard` 拖入两次。分别选中两个实例，给 `title` 填入“上午好”和“下午好”。

![区块管理中显示设计、引用与插件三类区块](../../assets/designer/12/1.png)

现在可以到 DSL 视图比较两个引用。引用节点自身有属性值，`from` 里的 Schema ID 指向同一个目标区块。修改区块内部共用样式后，两处引用都应使用新的样式，各自的标题依然由页面传入。

## 给区块留下可扩展的接口

| 想把什么交给使用者   | 怎样表达                                 |
| -------------------- | ---------------------------------------- |
| 标题、颜色、是否只读 | 定义 props，给字段选择清晰的默认值。     |
| 点击按钮后的业务动作 | 让区块发出事件，在引用页绑定处理方法。   |
| 头部或尾部用不同内容 | 定义和使用插槽，让引用页填入自己的节点。 |

动手验证时，最先检查两个实例的属性和局部状态是否彼此独立。然后发布区块与引用页面，确认本地 Web 源码中的区块位于 `src/components/`，引用页能构建并显示两份不同标题。

## 什么时候用哪种区块

- **本地设计区块。** 与当前项目一起维护，可继续在画布编辑。
- **外部 DSL 引用。** 通过 URL 读取另一份区块 DSL。使用方需要能访问该资源及相关依赖。
- **区块插件。** 使用已经构建的 Vue 组件和静态资源，适合交付需要手写逻辑的组件。 [区块插件练习](../dev/plugin-system.md)

引用找不到时，先查 `from` 的类型和引用 ID，再查目标区块的发布文件或 URL。 [项目与文件协议](../core/project-and-block-models.md)

## 进阶练习 把表单做成有契约的区块

用 <a :href="withBase('/examples/member-management/MemberEditor.vue')" download>MemberEditor.vue</a> 对照上一个成员编辑表单。这个区块只维护自己的提交次数，姓名由父页通过 `v-model` 传入，保存动作通过 `saved` 事件交给宿主。可先在一个 Vue 页面验证契约，再在**区块管理**创建 `MemberEditor`，完整导入源码并在 DSL 核对下面四项。

| 区块对外接口                        | 父页怎么消费                                | 检查位置                                         |
| ----------------------------------- | ------------------------------------------- | ------------------------------------------------ |
| `modelValue` 与 `update:modelValue` | 用 `v-model` 绑定单个父级值。               | 区块 `props`、`emits` 和父节点的 `vModel` 指令。 |
| `saved`                             | 接收经过清理的名称，再决定是否提交到 API。  | 引用节点的 `events`，以及实际页面的保存行为。    |
| 带 `submit` 参数的 `actions` 插槽   | 使用页面自己的按钮触发区块提交。            | 插槽名称、参数和引用页节点的 `slot.params`。     |
| `resetAttempts`                     | 父级通过组件 ref 重置这一个实例的提交次数。 | 区块的 `expose` 与生成代码的 `expose`。          |

下载 <a :href="withBase('/examples/member-management/MemberEditorLab.vue')" download>MemberEditorLab.vue</a>，它是可直接挂载的父页，包含两个区块实例。例子里的父页只记录最近提交的名字。用于真实表单时，在父页发起请求，并由 API 检查业务权限。

::: details 查看父页完整代码
<<< ../../public/examples/member-management/MemberEditorLab.vue
:::

本例使用 VTJ 支持的 Options SFC，父级 Vue 应用需要安装 Provider。迁移使用 `defineEmits` 的 Composition 组件时，用目标工程实际的编译链构建一次。生成的 `__emit` 可能和 Vue 编译器的内部变量冲突，当前 DevTools 已集成 `createCompositionFixPlugin()`，会在编译前处理这类命名。单独使用 `@vitejs/plugin-vue` 的工程需验证同一份产物。 [集成到 Vue 项目](./integration-guide.md)

本例已完成 Vue 源码导入、DSL 检查、重新出码和编译。原始组件与生成组件都用同一个父页测试，双向绑定、`saved`、带参插槽、实例状态隔离、只读状态和 `resetAttempts` 均通过。

### 用父页验收出码后的交互 {#published-contract}

1. 在设计器发布成员编辑区块，查看实际生成文件，一般位于 `src/components/`。把父页加到使用 Vue 插件的 Vite 项目中，让 `MemberEditorLab.vue` 的 import 指向生成文件。在一个已安装 VTJ Provider 的应用中挂载该页。若同时导入父页到设计器，在 DSL 核对两个引用的 `from.type` 均为 `Schema`，且指向同一个区块 ID。
2. 用父页的构建产物输入“方晴”，点**确认第一位成员**。检查父页显示“最近提交 方晴”，第一栏次数为 1。第二栏仍为“李然”，次数为 0，默认保存按钮禁用。
3. 点**重置第一栏次数**，确认通过 ref 调用的暴露方法只把第一栏次数归零。若按钮可点却无反应，先看插槽的 `submit` 参数和 `saved` 绑定。若父级 ref 上找不到方法，核对发布 SFC 的 `expose`。

::: details 独立 Vue 项目的挂载入口

```js
import { createApp } from 'vue';
import { ContextMode, MemoryService, createProvider } from '@vtj/renderer';
import MemberEditorLab from './MemberEditorLab.vue';

const { provider, ready } = createProvider({
  mode: ContextMode.Raw,
  service: new MemoryService(),
  project: { id: 'member-editor-lab', name: 'MemberEditorLab', platform: 'web' }
});
ready
  .then(() => {
    createApp(MemberEditorLab).use(provider).mount('#app');
  })
  .catch((error) => {
    console.error('不能加载区块练习', error);
  });
```

:::

![父页使用出码后的 MemberEditor，第一栏完成保存并通知父页，第二栏保持只读](../assets/member-management/member-editor-contract.png)

实测使用 `@vtj/coder` 生成 `MemberEditor.vue`，把它与下载的父页一起进行 Vite 构建，再用 Chrome 完成上述交互。 [解析区块引用](../core/vue-parser.md)
