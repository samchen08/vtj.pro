# 数据、状态和事件如何连接

[加载成员教程](../started/data-page.md)里，接口地址、数据转换、表格行和按钮事件分别写在不同层。把这些层对齐，可以在画布和出码后的应用中复用同一套业务逻辑。

<figure class="wiki-diagram">
  <div tabindex="0" aria-label="技术图解">
    <img src="../diagrams/data-flow.svg" alt="项目 API、页面数据源、页面状态和组件属性的四层关系">
  </div>
  <figcaption>横向滑动查看完整图解</figcaption>
</figure>

## 四层分别保存什么

| 层             | DSL 或配置位置                                           | 示例                                                        |
| -------------- | -------------------------------------------------------- | ----------------------------------------------------------- |
| 项目 API       | `ProjectSchema.apis`                                     | 命名接口 `membersApi`，保存 GET、URL 和请求选项。           |
| 页面数据源     | `BlockSchema.dataSources`                                | `loadMembers` 通过 `ref` 引用 API 的 ID，把响应转换成数组。 |
| 页面或区块状态 | Options 的 `state`，Composition 的 `refs` 或 `reactives` | `rows` 初始为空数组，等待业务方法赋值。                     |
| 节点属性和事件 | `NodeSchema.props`、`events`                             | 表格的 `data` 读 `rows`，按钮的点击调用刷新方法。           |

Provider 用项目 API 定义创建可调用函数。运行时构建区块时，`createDataSources` 把引用 API 的数据源包装为异步函数，并在响应后执行转换。每个区块实例把这些方法和状态挂到自己的 `Context`。

## 字面值、表达式与函数

`"你好"` 可以直接作为文本。动态值用 `JSExpression` 表示，例如在 Composition DSL 中绑定 `this.message.value`。方法定义可用 `JSFunction`，事件的 `handler` 可以用 `JSExpression` 引用已有方法，也可以提供函数。运行时从当前区块上下文求值。出码后，Vue 模板按模板解包规则访问 ref，例如把 `this.message.value` 转成 `message`。

下面是一个 Composition 区块的最小片段。它适合与渲染器示例对照，把它作为 `createDslRenderer` 的 DSL 参数即可测试。

```json
{
  "id": "counter",
  "name": "Counter",
  "apiMode": "composition",
  "refs": { "count": 0 },
  "methods": {
    "increase": {
      "type": "JSFunction",
      "value": "function () { this.count.value += 1; }"
    }
  },
  "nodes": [
    {
      "id": "counter-button",
      "name": "button",
      "props": { "type": "button" },
      "events": {
        "click": {
          "name": "click",
          "handler": {
            "type": "JSExpression",
            "value": "this.increase"
          }
        }
      },
      "children": {
        "type": "JSExpression",
        "value": "this.count.value"
      }
    }
  ]
}
```

预期初始按钮显示 `0`，连续点击两次变成 `2`。页面中放置两份该区块时，点击其中一份只改变当前实例。

## 选择什么时候加载数据

- 用户操作触发时，绑定按钮或表单提交事件，方便控制请求时机。
- 页面一打开就需要数据时，将同一个业务方法接到适用的挂载生命周期。关注初始化顺序，避免在状态尚未准备时读取。
- 多个实例需要共享数据时，把共享状态交给项目层或宿主应用的 store。组件内部的 `ref` 保留局部用途。

如果响应能返回而状态不更新，先确认方法是否在当前上下文执行，再确认 ref 是否使用 `.value`。换成 Options 模式时，检查对应属性是否处于该模式的状态对象。 [解析与出码](./code-generation-and-parsing-pipeline.md)

## 请求成功开关与返回层级

`原始响应` 决定调用方拿到哪一层数据。设为真时，默认请求工具返回 Axios 响应对象。关闭时，它返回响应正文的 `data` 属性。接口或宿主自定义适配器可能使用不同约定，应以测试时实际看到的结构为准。

例如返回正文 `{ list: [], total: 0 }` 时，可以保留**原始响应**再读取 `response.data.list`。若希望关闭开关，正文应按默认约定包装为 `{ data: { list: [], total: 0 } }`，调用方再从结果读取 `list`。 [实际接口调试](../started/api-import-and-environments.md)

`校验成功` 决定是否调用适配器的业务成功检查。当前默认 `createAdapter` 的检查识别响应正文中的 `code === 0` 或真值 `success`。网络与 HTTP 错误仍走失败分支。在需要提示用户的页面方法中，将加载状态和错误状态分别处理，并在失败后允许重试。

需要分页时，让数据源转换负责统一接口形状，让表格 loader 负责返回 `list` 和 `total`。快速连续筛选或翻页可能发起多个请求。当前 XGrid 的 loader 会应用每次完成的结果。后端响应速度不同时，应在调用层控制并发，例如先禁止重复提交，或用宿主的请求取消机制处理前一次查询。 [分页示例](../started/data-page.md#用-xgrid-接管分页)

源码入口是 `packages/core/src/protocols/schemas/dataSource.ts`、`packages/renderer/src/provider/apis.ts`、`packages/renderer/src/render/context.ts` 和 `block.ts`。请求返回与表格加载分别见 `packages/utils/src/request.ts` 和 `packages/ui/src/components/grid/hooks/useLoader.ts`。
