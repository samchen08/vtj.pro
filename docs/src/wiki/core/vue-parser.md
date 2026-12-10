# 解析器：把 Vue 单文件组件导入设计器

`@vtj/parser` 的 `parseVue({ id, name, source, project })` 接收完整的 Vue SFC 和项目上下文，返回一个 `BlockSchema`。适合把已有页面导入画布继续编辑，也可以用来检查生成的 Vue 能否再次还原成 DSL。用[计数器示例](./code-generation-and-parsing-pipeline.md#counter-lab)可以观察解析前后的状态、模板和事件。

## 1. 从输入到区块

| 阶段           | 源码入口                                                | 产物或失败信号                                                                                             |
| -------------- | ------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| 编译和结构校验 | `compileValidator`、`ComponentValidator`                | 检查模板编译、脚本语法与输入完整性。普通脚本还检查 `setup()` 是否符合低代码模板约定。                      |
| 规则修正与拆分 | `AutoFixer`、`parseSFC`、`stripTypeScript`              | 修正已知问题，通过 Vue 编译器取得模板和脚本；剥离脚本的 TypeScript 类型标注等语法。                        |
| 分析样式       | `parseStyle`                                            | Sass 和 PostCSS 读取样式，将符合生成节点样式类规则的声明还原成节点样式，其他 CSS 进入区块 `css`。          |
| 脚本分流       | `parseScripts` 或 `parseScriptSetup`                    | 提取属性、状态、方法、计算属性、监听及生命周期。组合式路径另有 `refs`、`reactives`、`composables` 等字段。 |
| 模板与上下文   | `parseTemplate`，随后 `patchCode` 或 `compositionPatch` | 遍历 Vue 模板 AST，构造节点和绑定；根据符号以及循环、插槽作用域，把表达式转换为 DSL 上下文的访问形式。     |
| 输出           | `new BlockModel(dsl).toDsl()`                           | 返回设计器可以编辑、文件服务可以保存的区块。                                                               |

`<script setup>` 决定走 Composition 路径，并明确写入 `apiMode: 'composition'`。普通脚本沿用 Options 路径，建议拿同类区块的生成结果对照 `setup()` 结构。导入时粘贴完整的 SFC，文件带样式时一并保留。结构、模板或样式错误可以使 `parseVue` 拒绝并返回诊断数组。

## 2. 在 DSL 里找回原来的绑定

计数器包含输入、点击和条件分支。执行[往返脚本](./code-generation-and-parsing-pipeline.md#counter-lab)，打开生成的 `counter-panel.dsl.json`，按下表定位。

| SFC 输入                            | 解析后的位置                                                                                        |
| ----------------------------------- | --------------------------------------------------------------------------------------------------- |
| `const count = ref<number>(0)`      | `refs.count` 是初值为 `0` 的 `JSExpression`。                                                       |
| `computed(() => …)`                 | `computed.summary` 是 `JSFunction`，函数从 `this.label.value` 与 `this.count.value` 读值。          |
| `<input v-model="label">`           | 输入节点的 `directives` 包含 `vModel`，表达式为 `this.label.value`。                                |
| `@click="increment"`                | 按钮的 `events.click.handler` 引用 `this.increment`，函数体在 `methods.increment`。                 |
| `v-if="count > 0"`、`v-else`        | 两个相邻的段落节点分别带 `vIf` 和 `vElse`。有值时由 `children` 中的 `this.summary.value` 显示摘要。 |
| `.counter-panel { padding: 12px; }` | 类名保存到节点 `props.class`，规则保存到区块 `css`。                                                |

解析器会区分方法引用、函数调用和内联语句。比如计数器把 `increment` 保存为方法引用；写成 `increment()` 时，事件处理器保存为调用表达式。修改源码后，可用这种差异检查实际读到的事件形态。

Composition 路径建立反向符号表，识别哪些名字来自 `ref`、`reactive`、方法、props 或 composable。属于 `v-for` 或作用域插槽的局部名写成 `this.context.*`。解析结果可能重建节点 ID、补足文本节点或调整代码格式，验收时比较绑定与交互。

例如输入 `<StatusCard v-for="item in items" :key="item.id">`，内部用 `<template #header="{ title }">` 提供标题。解析后在卡片节点找到 `vFor.iterator.item` 和 `props.key` 的 `this.context.item.id`；在标题子节点找到 `slot.name: 'header'`、`slot.params: ['title']` 和 `this.context.title`。这样可以区分循环项、插槽参数和区块自己的状态。

## 3. 项目上下文怎样影响解析

- **依赖及平台。** 项目的 `dependencies` 和 `platform` 用于依赖库、组件来源和平台标签的识别。导入真实页面时传入页面所在项目的配置。
- **本地复用区块。** `resolveProjectBlockImport` 根据当前页面的源码路径解析相对导入，也识别 `@/components/…`。匹配项目区块的源码路径后，节点会用 `from: { type: 'Schema', id: ... }` 保存引用。因此迁移前应先注册区块及其文件路径。
- **数据源与手写逻辑。** 规范的 API 包装可以解析为 `dataSources`，解析器测试还覆盖了非标准调用留在普通方法的回退。迁移时核对调用参数、触发时机、返回数据与错误处理。复杂组合函数或依赖宿主运行时的逻辑，可以保留在手写组件或 composable 中，再从 VTJ 页面接入。

迁移只用 TypeScript 泛型声明的 props 时，要特别检查区块的 `props`。当前解析路径先剥离类型，`defineProps<{ title: string }>()` 会得到空的声明列表。可以在导入用的 SFC 中写成运行时对象，并检查类型和默认值进入了 DSL。

```ts
const props = defineProps({
  title: { type: String, default: '标签' }
});
```

顶层变量也是导入边界。当前解析器会拒绝 `const text = 'hello'` 这样的直接字符串声明；如果模板要绑定这个值，可在导入版 SFC 中用 `const text = ref('hello')`，并从 Vue 导入 `ref`，然后在 DSL 的 `refs.text` 检查初值。

## 4. 在设计器里完成一次导入

1. 在练习项目建立普通低代码页面 `CounterPanel`，打开**源码**，将示例 SFC 完整粘贴进去，点**保存**并确认。
2. 在 **DSL** 中检查 `apiMode`、`refs`、按钮事件和两条分支。出现解析错误时，先修复通知里第一条诊断。还可以单独执行 `parseVue` 缩小到出错文件。
3. 在**预览**确认初始为“尚未计数”，点击显示“点击次数：1”，编辑输入后摘要也更新。
4. 迁移真实页面时再增加一轮 props、emits、插槽以及初始化行为的验收。一次只增加一类依赖或语法，有问题时在最小文件里复现。

| 现象                            | 检查入口                                                                               |
| ------------------------------- | -------------------------------------------------------------------------------------- |
| 普通脚本提示 `setup` 不符合要求 | 对照 `packages/coder/src/templates.ts` 的 Options 模板。                               |
| 组合式脚本提示无法处理顶层变量  | 查看诊断里的 AST 类型，核对该声明是否可以表达为 `ref`、`reactive`、`computed` 或函数。 |
| 导入后只有标签，组件无法运行    | 核对组件注册、项目依赖及节点 `from`，本地复用区块核对 `filePath`。                     |
| 表单值、循环项或插槽参数不更新  | 检查指令的表达式和作用域，确认 `ref`、props 和 `this.context` 对应正确。               |
| 样式解析报错                    | 缩小到样式段，检查 Sass/CSS 语法与外部样式依赖。                                       |

源码从 `packages/parser/src/vue/index.ts` 进入。模板、脚本与导入路径分别见相邻的 `template.ts`、`scripts.ts` / `scriptSetup.ts`、`file.ts`。项目区块导入和 Composition 往返有 `packages/parser/tests/file-import.test.ts`、`composition-roundtrip.test.ts` 与 `composition-dependencies-roundtrip.test.ts` 可对照。

[生成 Vue 源码](./vue-code-generator.md) · [在运行时验证解析后的 DSL](./rendering-modes.md)
