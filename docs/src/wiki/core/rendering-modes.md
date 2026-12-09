# 渲染器：把区块 DSL 运行成 Vue 组件

`@vtj/renderer` 从 DSL 创建 Vue 组件定义。组件每挂载一次，就为该实例建立自己的上下文，解析状态、绑定和事件，最后把节点树转换为 Vue 的虚拟节点。应用也可用同一个 Provider 加载已经出码的 Vue 模块。

<figure class="wiki-diagram">
  <div tabindex="0" aria-label="应用加载方式">
    <img src="../diagrams/render-modes.svg" alt="Provider 根据 Runtime 或 Raw 模式加载区块 DSL 或已生成的 Vue 模块">
  </div>
  <figcaption>横向滑动查看完整图解</figcaption>
</figure>

## 1. 先确认页面加载方式

| 入口                       | 载入的内容                                                                                                   | 适合验证                                                           |
| -------------------------- | ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------ |
| 设计视图                   | `ContextMode.Design`，画布 iframe 挂载当前编辑模型序列化后的响应式 DSL。                                     | 选区、拖放、节点结构和设计态绑定。                                 |
| 本地 Web 设计器预览        | 本地 DevTools 的预览页用 Runtime Provider 按文件 ID 加载 DSL。                                               | 输入、事件、分支和接口行为。使用自定义宿主时，由宿主配置预览地址。 |
| 应用 `ContextMode.Runtime` | Provider 通过文件 ID 查项目文件记录。优先读取模块表中的 DSL，再通过 `Service.getFile` 读取。                 | 服务托管的页面 DSL 和嵌入式渲染。                                  |
| 应用 `ContextMode.Raw`     | Provider 根据文件信息查源文件或回退路径对应的 Vue 模块。没有模块时，开发模式可显示启动组件，生产返回空结果。 | Web 脚手架中发布后的 Vue 页面与应用集成。                          |

如果已经拿到完整 DSL，可以直接调用 `provider.createDslRenderer(dsl)`，无需为这次直接渲染注册页面路由。若走 `getRenderComponent(id)`，则先查项目里的文件记录，再按模式加载。直接渲染与按 ID 加载可以用来分别验证 DSL 和文件配置。

## 2. 区块如何变成 Vue 组件

1. **装配环境。** `Provider.createDslRenderer` 合并 Vue、组件表、依赖库、API、模式及覆盖参数，创建区块 loader，再调用 `createRenderer`。
2. **定义组件。** `createRenderer` 从 DSL 声明 Vue props 与 emits，返回 `{ renderer, context, loader }`。根节点只有一个时直接渲染它，多个根节点由一个 `div` 包住。渲染器从这里进入 `nodeRender`。
3. **初始化实例。** 每次异步 `setup` 都创建独立的 `Context`。Options 区块使用 `state` 等字段。Composition 区块还声明 `refs`、`reactives`，在基础上下文就绪后执行 composables，并注册监听、生命周期等。用 `Suspense` 承接区块初始化。
4. **求值和渲染。** `Context` 提供 props、局部状态、方法、注入值和宿主 API。节点的 `JSExpression` 和 `JSFunction` 在相应上下文中解析。设计器调试面板使用返回的共享 `context` 查看同步后的信息，页面内各实例的局部数据由各自的 Context 持有。

父级通过 Vue props 传值。同一个区块定义可以渲染两次并接收不同的 props。区块自己的计数、表单草稿等局部值按实例维护。若希望两个实例共享业务数据，应通过父层、注入或项目 Store 明确传递。

## 3. 一个节点如何处理组件、指令和事件

| DSL 数据                           | `nodeRender` 中发生的事                                                                                   | 例子                                                      |
| ---------------------------------- | --------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| `name`、`from`                     | 原生标签直接渲染。组件按 loader 返回值、组件表或 Vue 应用注册查找。                                       | `button` 走原生元素，`from.type: 'Schema'` 触发区块加载。 |
| `props`、`events`                  | 递归解析属性中的表达式和函数。事件从 `handler` 与修饰符构造 Vue 监听器。                                  | `events.click.handler` 指向计数器的 `this.increment`。    |
| `vIf`、`vElseIf`、`vElse`、`vShow` | 条件分支在相邻兄弟节点中查找。`vShow` 调整显示样式。                                                      | 计数为 0 时渲染“尚未计数”，点击后切到计算结果。           |
| `vFor`、带参数插槽                 | 为每次循环和作用域插槽创建子上下文，表达式通过 `this.context` 使用当前项或插槽参数。                      | 列表行可以访问 `this.context.item`。                      |
| `vModel`                           | 原生控件按标签、输入类型和修饰符绑定。Vue 组件用相应 prop 和 `update:` 事件处理回写。                     | 原生输入框修改计数器标题。                                |
| `css`、`invisible`                 | 区块 CSS 以区块 ID 做作用域处理。`invisible` 节点提前退出渲染。设计态元素可附带 `data-vtj` 用于定位模型。 | 调试时可用 DOM 验证作用域属性和条件分支。                 |

`Schema` 按 ID 读取项目区块，`UrlSchema` 通过请求适配器读取远程 DSL，`Plugin` 加载插件组件。这三类嵌套引用由异步组件包装，当前 loader 配置为 `suspensible: false`，各自加载。Provider 缓存获取成功的 DSL，loader 还维护组件定义相关缓存。区块实例沿祖先链检查重复的区块 ID，例如 A 引用 B、B 再引用 A 时会中止递归。同一级的多个 A 实例可以各自挂载。

## 4. 练习 在同一应用挂载两个计数器

先用[往返实验](./code-generation-and-parsing-pipeline.md#counter-lab)生成 `counter-panel.dsl.json`。在一个已配好 Vue 3 和 Vite 的 Web 测试项目中，将 JSON 放到 `src/`，执行 `npm install @vtj/web @vtj/core`。下面的 `src/main.ts` 使用同一份 DSL 创建一个可复用组件，假定 `index.html` 内有 `<div id="app"></div>`。

```ts
import { createApp, h, Suspense } from 'vue';
import { ContextMode, createProvider, MemoryService } from '@vtj/web';
import type { BlockSchema } from '@vtj/core';
import schema from './counter-panel.dsl.json';

const { provider, onReady } = createProvider({
  mode: ContextMode.Runtime,
  project: { id: 'counter-demo', name: 'Counter demo' },
  service: new MemoryService()
});

onReady(() => {
  const { renderer } = provider.createDslRenderer(schema as BlockSchema);
  const app = createApp({
    render: () =>
      h(Suspense, null, {
        default: () => h('main', [h(renderer), h(renderer)]),
        fallback: () => h('p', '正在加载区块…')
      })
  });

  app.use(provider);
  app.mount('#app');
});
```

进入页面时，两处都显示“尚未计数”。只点击第一个“加一”，第一个变为“点击次数：1”。修改第一个输入框为“已提交”，第一个显示“已提交：1”。第二个还是默认输入和“尚未计数”。刷新应用后两个区块都从初始状态开始。

| 症状                         | 排查入口                                                                                  |
| ---------------------------- | ----------------------------------------------------------------------------------------- |
| 报异步 setup 缺少 Suspense   | 确认承载区块的祖先提供 `Suspense`，并确认 Provider 完成初始化后才挂载。                   |
| 按 ID 渲染为空               | 依次查文件记录、模块表、服务、组件名和 `from`。可先用 DSL 直接渲染确认节点本身。          |
| 循环中的每一行都显示相同数据 | 检查 `vFor.iterator`、模板表达式里的 `this.context` 以及插槽参数。                        |
| Raw 页面找不到或仍是旧版     | 看当前发布的 Vue 文件是否进入模块表，核对 `filePath` 和平台，确认应用已重新构建或热更新。 |

源码入口为 `packages/renderer/src/provider/provider.ts` 以及 `packages/renderer/src/render/{block,context,node,loader}.ts`。实例独立性、表达式及异步加载的例子可在 `packages/renderer/tests/runtime-integration.spec.ts` 中对照。
