# 把 Vue 组件交给设计器使用

物料描述告诉设计器怎样识别组件、显示设置器、填入默认结构，并提供可编辑的事件和插槽。Vue 组件本身定义它在应用中如何渲染和运行。

<figure class="wiki-diagram">
  <div tabindex="0" aria-label="技术图解">
    <img src="../diagrams/extension-choices.svg" alt="三种扩展方式分别面向可运行区块、物料描述和编辑器">
  </div>
  <figcaption>横向滑动查看完整图解</figcaption>
</figure>

## 做一个带标题的提示组件

先用 `material` 模板建项目。

```sh
npm create vtj@latest -- -t material
cd vtj-project
npm install
npm run dev
```

参照示例工程的布局，应用组件放在 `src/library/ui/`，物料描述放在 `src/material/description/`。下面的组件片段与模板的 `VExample` 使用同类结构。

```vue
<script setup lang="ts">
  defineOptions({ name: 'VNotice' });
  defineProps<{ title: string }>();
</script>

<template>
  <aside>{{ title }}</aside>
</template>
```

在物料描述中使用相同的组件名字，并给 `title` 配置字符串设置器。

```ts
import type { MaterialDescription } from '@vtj/core';

const notice: MaterialDescription = {
  name: 'VNotice',
  label: '提示块',
  categoryId: 'base',
  props: [{ name: 'title', setters: 'StringSetter' }],
  snippet: { name: 'VNotice', props: { title: '请核对资料' } }
};

export default notice;
```

把组件保存为 `src/library/ui/Notice.vue`，把描述保存为 `src/material/description/Notice.ts`。在模板中补上两处登记，保留原来的示例。

`src/library/ui/index.ts` 负责把组件交给应用与设计器的运行时：

```ts
import VExample from './Example.vue';
import VNotice from './Notice.vue';

export { VExample, VNotice };

export const components = { VExample, VNotice };
```

`src/material/description/index.ts` 负责在组件面板显示描述，并提供属性设置器：

```ts
import type { MaterialDescription } from '@vtj/core';
import Example from './Example';
import Notice from './Notice';

export const descriptions: MaterialDescription[] = [Example, Notice];
```

名称要沿用同一个 `VNotice`。这里的 `categoryId: 'base'` 对应模板已有分类，`snippet.props.title` 是拖入时写入节点的初始值。进入本地调试设计器拖入“提示块”，应先显示“请核对资料”。选中节点改标题，再到预览中确认实际组件收到的是新标题。

## 让物料可安装、可运行

1. 执行 `npm run build`，检查组件库和物料描述是否都生成。
2. 参考模板的 `vtj.config.ts` 核对全局导出名、组件 CSS 与 JS，以及物料描述产物 URL。
3. 在目标项目配置对应依赖与物料，加载设计器测试一次拖放、改属性和预览。再在目标应用测试最终组件的显示和交互。

| 表现                           | 首先核对                                                 |
| ------------------------------ | -------------------------------------------------------- |
| 物料面板中没有组件             | 物料索引、资源路径和组件分类。                           |
| 可以拖入，预览显示空白         | 运行时库是否加载，物料的 `name` 与真实组件导出是否匹配。 |
| 编辑器设置器能改值，应用没变化 | 组件实际 props 是否与物料配置一致，是否重新发布了页面。  |

组件事件、插槽和自定义设置器的完整协议见[低代码物料制作指南](../../guide/base/materials.md)。需要将组件直接交付为低代码区块时，继续看[区块插件](./plugin-system.md)。
