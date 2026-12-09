# 包与平台

VTJ 的 pnpm workspace 包含 `packages/*`、`platforms/*`、`apps/*`、`create-vtj`、`dev` 和 `docs`。Lerna 按独立版本管理可发布包，Nx 编排批量任务。精确版本和直接依赖见各包的 `package.json`。

## 模块分工

| 模块       | 入口                                                     | 何时使用                                 |
| ---------- | -------------------------------------------------------- | ---------------------------------------- |
| 协议与模型 | `@vtj/core`                                              | 读取项目、区块和节点协议，操作编辑模型。 |
| 渲染与设计 | `@vtj/renderer`、`@vtj/designer`                         | 装配应用运行时或设计器。                 |
| 解析与出码 | `@vtj/parser`、`@vtj/coder`                              | 在 Vue SFC 与区块 DSL 间转换。           |
| 本地开发   | `@vtj/local`、`@vtj/cli`                                 | 装配 Vite、DevTools 和项目文件服务。     |
| 组件及物料 | `@vtj/ui`、`@vtj/icons`、`@vtj/charts`、`@vtj/materials` | 使用 Vue 组件，或向设计器提供物料描述。  |
| 平台集成   | `@vtj/web`、`@vtj/h5`、`@vtj/uni-app`、`@vtj/pro`        | 选择应用运行环境或接入预构建的设计器。   |

应用和模板展示如何组合包。`apps/` 包含示例和开发工程，`create-vtj/templates/` 提供生成新项目时复制的文件。需要查找完整导出时，从包入口或 [API 参考](../../typedoc/modules.md) 查阅。

## 继续阅读

- [应用服务、权限与宿主能力](./application-services.md)
- [设计器](./designer-and-renderer.md) · [渲染器](../core/rendering-modes.md)
- [解析器](../core/vue-parser.md) · [代码生成器](../core/vue-code-generator.md)
- [UI 组件库](./ui-component-library.md)
- [图表与可视化](./charts-and-visualization.md)
- [平台实现](./platform-implementations.md)

## 从需求定位包和示例

修改现有应用入口时，先用 [平台实现](./platform-implementations.md) 找对应的模板 `src/main.ts`。若设计器能保存、应用加载不到页面，沿 [引擎、提供者与服务](../core/engine-provider-and-service.md) 追踪项目 JSON、模块加载和路由。若目标是新增物料，从 [扩展教程](../dev/plugin-system.md) 找示例工程，再查组件实际公开的属性。

看包关系时也可以从一个具体的故障反推。例如 Web 页发布后构建报组件缺失，首先对照应用依赖和生成文件的 import；模板语法在导入时丢失，再进入 `packages/parser` 查对应解析测试。
