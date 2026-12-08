# 代码生成与解析管道

`@vtj/parser` 的 `parseVue` 将单个 Vue SFC 转成 `BlockSchema`。`@vtj/coder` 的 `generator` 把区块 DSL 变回 SFC。导入和出码需要项目的平台和组件依赖信息，结果可在设计器中渲染或按应用目标构建。

## Vue SFC → DSL

`parseVue({ id, name, source, project })` 先校验并按规则修正源码，再读取 SFC、处理脚本中的 TypeScript 和解析样式。随后按 `sfc.isScriptSetup` 分流。

| 源码形态 | 解析路径 | DSL 重点 |
| --- | --- | --- |
| Options API | Options 路径 | `state`、方法、计算属性、监听器及 Options 生命周期。 |
| `<script setup>` | Composition 路径 | `refs`、`reactives`、组合函数、宏和初始化代码。 |

两条路径都会解析模板节点、指令、属性、事件和插槽。Options 路径会检查 `setup()` 是否符合 VTJ 低代码模板结构，导入已有 Options 组件时可先以同类区块的出码结果为参考。导入遇到校验错误时会返回诊断，应先修正源码，再检查转换后的节点和交互。

## DSL → Vue SFC

`generator({ dsl, project, platform, dependencies, componentMap })` 根据 DSL 和依赖收集模板、脚本、样式及导入信息。`dsl.apiMode === 'composition'` 时生成 `<script setup>`，其他区块使用 Options 路径。传入项目可帮助解析项目内区块的源码路径。平台影响组件及导入的生成方式。

## 最小往返示例

```ts
import { generator } from '@vtj/coder';
import { parseVue } from '@vtj/parser';

const project = { name: 'demo' };
const dsl = await parseVue({
  id: 'greeting',
  name: 'Greeting',
  source: [
    '<template><div>{{ message }}</div></template>',
    '<script setup>',
    "import { ref } from 'vue';",
    "const message = ref('Hello VTJ');",
    '</script>',
    '<style scoped>div { color: #333; }</style>'
  ].join('\n'),
  project
});
const source = await generator({ dsl, project, platform: 'web' });
```

往返时以模板行为、数据绑定和构建结果验收。格式化、类型剥离、依赖注入和代码生成都会改变源码文本。页面含自定义组合函数、项目依赖或平台组件时，务必用真实项目上下文验证。

源码入口为 `packages/parser/src/vue/index.ts` 和 `packages/coder/src/generator.ts`。组合函数依赖与往返行为分别有 `packages/parser/tests/composition-dependencies-roundtrip.test.ts` 和 `packages/parser/tests/composition-roundtrip.test.ts` 可查。

## 用示例检查导入结果

运行上面的代码后，先看 `dsl.apiMode` 是否为 `composition`。然后看 `dsl.refs.message`、节点树和生成的 `source`。生成结果应包含响应式变量及显示它的模板。把生成的 `source` 再交给 `parseVue`，确认区块依旧是 Composition 模式，文本还在。

要做第二次实验，把源模板中的 `<div>` 改为 `<button>`，再给它加一个点击方法及绑定。检查方法是否进入 DSL，事件是否进入对应节点。最终在 Vue 项目中运行生成文件验证点击行为。若组件使用项目已有的组合函数或第三方组件，按原来的模块路径和依赖配置验证。

## 迁移手写 SFC 时怎么划分

先找一个依赖少的叶子组件，复制到练习页里导入。保留原项目上下文，尤其是当前平台、共用区块路径和 UI 依赖。用真实组件验证三件事，包含至少一次用户交互和一次应用构建。

| 组件里有什么 | 应该怎样验收 |
| --- | --- |
| props、emits 或 `v-model` | 对照 DSL 的属性与事件，再通过父组件传值并确认回写。 |
| `ref`、computed、watch 或生命周期 | 验证初值、一次状态变更、挂载及卸载效果。 |
| 导入的 composable、跨包组件或共用区块 | 核对生成文件中的 import、初始化顺序和目标平台的运行效果。 |
| 页面级数据源 | 对照是否被识别成数据源或保留为普通方法。已有导入测试覆盖标准 API 包装和非标准调用的回退。 |
| 原生平台 API 或复杂手写逻辑 | 先在目标端跑一遍。若来回转换不能保留所需行为，可把该逻辑封装在手写 Vue 组件或 composable 中，用区块或物料接入。 |

两条出码路径都会重新组织代码和导入。如果 Options SFC 的错误集中在 `setup()`，对照 `packages/coder/src/templates.ts` 中当前生成的结构。校验器检查普通脚本中的 `setup()` 结构，`<script setup>` 走自己的解析路径。先缩小到可导入的文件，再一次加入一类行为。

## 从设计器导入真实文件

先挑一个单独的页面或区块，保留原 SFC 作为对照。打开测试页面的**源码视图**，粘贴完整 SFC，点击该视图的**保存**并确认转换。完成后切回 DSL 或设计视图核对以下四项。

- 根标签、指令和插槽的结构。
- props、emits、事件处理和表单绑定。
- `ref`、`reactive`、组合函数和生命周期。
- 样式作用域、第三方组件及其导入路径。

设计器保存的是可编辑的 DSL。导入失败时，先用更小的 SFC 保留出问题的语法，查清是结构校验、组件依赖还是转换边界。已有 Options 组件可拿一个同类区块生成的 Options SFC 作对照，尤其检查 `setup()`。渲染正常后再发布该文件，通过实际应用路由复查。

| 表现 | 检查位置 |
| --- | --- |
| 报 SFC 结构或 setup 校验失败 | 查看模板、脚本和样式是否完整，Options 的 setup 是否符合模板约定。 |
| 设计器中组件标签存在，画布没有显示 | 核对项目依赖、组件映射和物料，确认目标组件是当前平台可用的组件。 |
| 文件生成了，构建时区块导入找不到 | 查看项目内区块的 `filePath`、项目上下文以及生成文件中的实际 import。 |
