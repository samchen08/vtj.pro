<script setup>
import { withBase } from 'vitepress';
</script>

# 解析与出码：沿一个计数器完成往返

同一个 VTJ 区块可以由画布搭建，也可以从 Vue SFC 导入。保存后，区块 DSL 可以在设计器预览和 Runtime 中直接运行，也可以生成 Vue 文件进入应用构建。下面用一个小计数器跟踪同一项交互在各阶段的表示。

<figure class="wiki-diagram">
  <div tabindex="0" aria-label="Vue 与 DSL 往返流程">
    <img src="../diagrams/vue-dsl-roundtrip.svg" alt="手写或生成的 Vue SFC 经 parser 转成区块 DSL；设计器编辑 DSL，renderer 在运行时渲染 DSL，coder 将 DSL 生成 Vue SFC">
  </div>
  <figcaption>横向滑动查看完整图解</figcaption>
</figure>

| 环节           | 当前检查对象                                     | 专题                                          |
| -------------- | ------------------------------------------------ | --------------------------------------------- |
| 画布编辑       | 节点、插槽、绑定和文件历史。                     | [设计器](../package/designer-and-renderer.md) |
| 直接预览或嵌入 | 从 DSL 创建的 Vue 组件、实例状态和事件。         | [渲染器](./rendering-modes.md)                |
| 导入 SFC       | 模板、脚本、样式，以及转换得到的 `BlockSchema`。 | [解析器](./vue-parser.md)                     |
| 生成与发布     | Vue 模板、脚本、依赖导入和实际文件路径。         | [代码生成器](./vue-code-generator.md)         |

## 1. 准备示例 {#counter-lab}

<a :href="withBase('/examples/pipeline/CounterPanel.vue')" download>下载 CounterPanel.vue</a>。它只用 Vue 自带的 `ref`、`computed` 和原生 HTML。初始显示“尚未计数”，点击时显示“点击次数：1”，输入框修改标题后计数保留。

::: details 完整源码
<<< ../../public/examples/pipeline/CounterPanel.vue
:::

## 2. 用同一个页面观察四个环节

1. **解析。** 在练习项目新建低代码页面 `CounterPanel`，在**源码**视图粘贴示例并保存。切到 **DSL**，找到 `apiMode: 'composition'`、`refs.count`、输入节点的 `vModel` 和按钮的 `events.click`。
2. **设计。** 在大纲中选择按钮，改显示文字并复查 DSL。观察按钮事件仍指向 `this.increment`。
3. **渲染。** 在**预览**中点击按钮、改标题、刷新页面，观察计算结果和条件分支。要验证实例是否独立，可以用[运行时双实例练习](./rendering-modes.md)渲染同一份 DSL。
4. **出码。** 打开**源码**确认新的按钮文字，再点**发布文件**。在 Web 应用路由重复输入与点击。此时应用加载的是生成的 Vue 文件。

导入和发布是两次独立操作。在设计器里完成解析后，先用预览确认交互，再发布源码。发布后可以再导入生成文件，按相同的交互步骤核对。

## 3. 用 Node 检查解析、出码与再次解析

在已安装依赖且构建过工作区依赖的 VTJ 仓库根目录运行。示例使用工作区的 `@vtj/parser` 和 `@vtj/coder`，只写入本次创建的临时目录。

```sh
VTJ_PIPELINE_OUT=$(mktemp -d)
export VTJ_PIPELINE_OUT
pnpm --filter @vtj/parser exec node --input-type=module <<'JS'
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { generator } from '@vtj/coder';
import { parseVue } from '@vtj/parser';

const project = { name: 'CounterDemo', platform: 'web', dependencies: [] };
const file = { id: 'counter-panel', name: 'CounterPanel' };
const input = '../../docs/src/public/examples/pipeline/CounterPanel.vue';
const source = await readFile(input, 'utf8');
const dsl = await parseVue({ ...file, source, project });
const generated = await generator({
  dsl,
  project,
  platform: project.platform,
  dependencies: project.dependencies
});
const restored = await parseVue({ ...file, source: generated, project });

for (const block of [dsl, restored]) {
  const button = block.nodes[0].children.find((node) => node.name === 'button');
  assert.equal(block.apiMode, 'composition');
  assert.equal(block.refs.count.value, '0');
  assert.equal(button.events.click.handler.value, 'this.increment');
}

const output = process.env.VTJ_PIPELINE_OUT;
await writeFile(join(output, 'counter-panel.dsl.json'), JSON.stringify(dsl, null, 2));
await writeFile(join(output, 'CounterPanel.generated.vue'), generated);
console.log(output);
JS
```

输出目录包含可独立渲染的 DSL 和重新生成的 Vue。对照下面的访问方式，可以看出运行时上下文和 Vue 模板变量如何互相转换。

| 同一交互               | 区块 DSL                                               | 生成后 Vue                                   |
| ---------------------- | ------------------------------------------------------ | -------------------------------------------- |
| 初始计数               | `refs.count` 保存初值 `0`                              | `const count = ref(0)`                       |
| 标题双向绑定           | 输入节点的 `vModel` 指向 `this.label.value`            | `v-model="label"`                            |
| 点击加一               | 按钮指向 `this.increment`，方法增加 `this.count.value` | `@click="increment"`，方法增加 `count.value` |
| 首次显示和点击后的结果 | `vIf`、`vElse` 与表达式 `this.summary.value`           | `v-if`、`v-else` 与模板插值 `{{ summary }}`  |

迁移业务组件时，在这个检查基础上补齐 props、emits、插槽、第三方依赖及实际交互。出现差异时，根据问题最先出现的阶段选择对应专题。
