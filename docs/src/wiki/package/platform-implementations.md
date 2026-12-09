# 平台实现

先按应用目标选择运行时包和脚手架模板。设计器集成、运行时适配和应用构建分别有各自的入口。

| 目标     | 运行时包       | 脚手架模板 | 示例工程      |
| -------- | -------------- | ---------- | ------------- |
| Web      | `@vtj/web`     | `app`      | `apps/app`    |
| 移动 Web | `@vtj/h5`      | `h5`       | `apps/h5`     |
| UniApp   | `@vtj/uni-app` | `uniapp`   | `apps/uniapp` |

## 应用入口的差异

- **Web。** `@vtj/web` 导出渲染相关接口并提供 Element Plus 适配。应用模板使用 Vue Router、`LocalService` 和 `ContextMode.Raw`，在 Provider 就绪后安装应用插件。
- **H5。** `@vtj/h5` 提供 Vant 的通知、加载等适配。模板同样使用 Vue Router，移动端的组件和样式取自 H5 包。
- **UniApp。** `@vtj/uni-app` 组合渲染器、核心协议与 `@vtj/uni`。模板使用 `createSSRApp`、UniApp 请求适配器及自身的页面配置。 [UniApp 集成](../dev/uni-app-integration.md)

`@vtj/pro` 提供预构建的设计器及 Vite 接入入口。仓库中的 `platforms/pro-uni` 是私有的 UniApp 设计器工程。

## 按实际目标验证

| 范围        | 在 VTJ 仓库根目录运行                                                                             | 能验证什么                 |
| ----------- | ------------------------------------------------------------------------------------------------- | -------------------------- |
| 平台包      | `pnpm --filter @vtj/web build`、`pnpm --filter @vtj/h5 build`、`pnpm --filter @vtj/uni-app build` | 各平台包的类型检查。       |
| Web 示例    | `pnpm run app:dev`、`pnpm run app:build`                                                          | Web 应用的本地启动与构建。 |
| H5 示例     | `pnpm run h5:dev`、`pnpm run h5:build`                                                            | H5 应用的本地启动与构建。  |
| UniApp 示例 | `pnpm run uniapp:dev`、`pnpm run uniapp:build`                                                    | 默认联调入口与 H5 构建。   |

脚手架项目应在生成目录内执行自身的脚本。UniApp 脚本覆盖多个编译目标，每个目标的实际运行还取决于相应平台的开发工具和项目配置。 [项目设置与脚手架](../started/project-setup-and-scaffolding.md)

## 先用同一个练习找平台差异

先在 Web 模板完成 [问候页面](../started/index.md)，再另建 H5 或 UniApp 项目复现同样的可见内容。每做完一端，按下表对照项目入口和发布文件。

| 比较项         | Web / H5                                         | UniApp                                     |
| -------------- | ------------------------------------------------ | ------------------------------------------ |
| Vue 应用创建   | `createApp`，现有模板使用 Vue Router。           | `createSSRApp`，页面由 UniApp 配置管理。   |
| 页面源码       | 默认在 `src/views/`。                            | 默认在 `src/pages/`。                      |
| 同一个按钮需求 | 选择目标项目已注册的 Element Plus 或 Vant 组件。 | 选择目标项目可用的 UniApp 组件。           |
| 验收入口       | 通过浏览器应用路由访问。                         | 先在 H5 验证，再用目标端工具检查构建产物。 |

比较路由时，从设计器新增页面的表单复制当前平台给出的路径。新建项目后就验证一次组件和出码流程，比等整个页面迁移完成才检查更容易定位问题。
