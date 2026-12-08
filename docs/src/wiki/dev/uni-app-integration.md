# UniApp 集成

新项目选择 `uniapp` 模板。仓库中的模板源在 `create-vtj/templates/uniapp`，示例在 `apps/uniapp`。

## 应用装配

1. `src/main.ts` 通过 `createSSRApp` 创建 Vue 应用，装配 `@vtj/uni-app` 提供的 Provider、`LocalService` 和适配器，并接入 UniApp 的请求适配。
2. `vite.config.ts` 通过 `createUniappViteConfig`、UniApp Vite 插件和 VTJ DevTools 装配开发与构建。模板用虚拟模块导入 `src/.vtj` 中的项目数据。
3. UniApp 的页面路由由 `pages.json` 描述。项目模型中的 `uniConfig` 可表达页面配置、`manifest.json` 及全局样式等平台信息。默认的应用入口用 `ContextMode.Raw`，出码路径遵循平台和页面配置。

## 启动与构建

在生成的 UniApp 项目目录中运行。首次安装和环境文件以该模板的 `package.json` 为准。

| 目标 | 开发 | 构建 |
| --- | --- | --- |
| 浏览器 H5 | `npm run dev` | `npm run build` |
| 微信小程序 | `npm run dev:mp-weixin` | `npm run build:mp-weixin` |
| 原生应用产物 | 按模板的目标脚本执行 | `npm run build:app` |

默认 `build` 调用 `h5:prod`。微信小程序产物要在对应开发工具中验证，原生应用还需要相应运行和打包环境。维护目标清单时，以各项目实际脚本及可验证产物为依据。

运行时入口为 `platforms/uni-app/src/index.ts`，UniApp 通用能力位于 `packages/uni/src/`。 [平台实现](../package/platform-implementations.md)

## 练习 让同一个页面先在 H5 出现，再构建小程序

```sh
npm create vtj@latest -- -t uniapp
cd vtj-project
npm install
npm run dev
```

打开终端给出的 H5 地址，从启动页进入设计器。在页面管理建立 `Greeting` 页面，记下表单中的页面路径。用当前项目已注册的 UniApp 容器或文本组件完成一个简单页面，再从设计器发布当前文件。

回到编辑器，检查下面三处文件。

1. `src/.vtj/projects/` 中有该项目和页面记录。
2. `src/pages/greeting.vue` 中出现发布后的页面源码。
3. `src/pages.json` 的 `pages` 中有对应路径。调整页面窗口属性时，可以对照这一项的 `style`。

接着在项目根目录运行下列构建命令。

```sh
npm run build
npm run build:mp-weixin
```

默认模板的 H5 构建产物在 `dist/build/h5`，微信小程序产物在 `dist/build/mp-weixin`。用对应工具打开目标产物，先验证主页和问候页，再检查组件状态与布局。若 H5 正常但小程序表现不同，优先核对所用组件、平台 API 和 `pages.json`。使用 Web 元素、路由或组件库的代码需要按目标端适配。
