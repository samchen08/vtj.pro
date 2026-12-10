# 项目设置与脚手架

脚手架用模板预先组装 Vue 入口、平台适配器和构建脚本。先选项目用途，再根据实际模板选择安装和开发命令。首次操作建议用 Node.js 24。

## 选择模板

```sh
# 交互选择
npm create vtj@latest

# 直接选择移动 Web 模板
npm create vtj@latest -- -t h5
```

| 标识        | 从哪里开始                                    | 对应模板目录                     |
| ----------- | --------------------------------------------- | -------------------------------- |
| `app`       | 在浏览器开发桌面 Web 页面，使用 `@vtj/web`。  | `create-vtj/templates/app`       |
| `h5`        | 在浏览器开发移动端 Web 页面，使用 `@vtj/h5`。 | `create-vtj/templates/h5`        |
| `uniapp`    | 用 UniApp 构建 H5 或小程序等目标。            | `create-vtj/templates/uniapp`    |
| `plugin`    | 把 Vue 组件交付为低代码区块插件。             | `create-vtj/templates/plugin`    |
| `material`  | 为组件库编写设计器可识别的物料描述。          | `create-vtj/templates/material`  |
| `extension` | 改造设计器部件或替换设计器服务。              | `create-vtj/templates/extension` |
| `library`   | 开发通用类库。                                | `create-vtj/templates/library`   |

`-t` 与 `--template` 都指定模板。脚手架接着询问包名，将它用作生成目录和 `package.json` 中的 `name`。使用空目录可直接生成。如果选择与已有非空目录同名的项目，CLI 会询问是否清空，换个名字即可保留原项目。

## 认识刚生成的项目

以 Web 项目为例，第一次打开项目时，可以从这四个位置读起。

```text
vtj-project/
  package.json          项目名、依赖和可用命令
  vite.config.ts        组合 VTJ 的 Vite 配置与 DevTools
  src/main.ts           创建应用，安装 Provider、路由和平台能力
  src/router/index.ts   Vue Router 和原有路由
```

在设计器打开项目后，DevTools 会写入项目配置。编辑并发布一个页面后，再看下表中的新增文件。

| 你看到的文件                   | 如何理解                                                       |
| ------------------------------ | -------------------------------------------------------------- |
| `.vtj/projects/<项目 ID>.json` | 项目描述，里面有页面、区块索引及配置信息。                     |
| `.vtj/files/<页面 ID>.json`    | 对应页面或区块的 DSL。设计器与 DSL 运行时可以读取它。          |
| `src/views/greeting.vue`       | 问候页面的默认 Web 出码文件，实际路径取决于页面的 `filePath`。 |
| `src/components/` 中的出码文件 | 发布本地共用区块后生成的 Vue 组件。                            |

表中前两个目录适用于默认 Web 和 H5 模板。UniApp 的项目与区块 JSON 位于 `src/.vtj/`，页面出码位于 `src/pages/`。各平台可从实际模板和文件配置确认路径。 [平台实现](../package/platform-implementations.md)

## 调整环境与构建

先打开模板的 `package.json` 查看 `scripts`。Web 的 `dev` 会设置 `ENV_TYPE=local`；`build:prod` 使用 `ENV_TYPE=live`。要改开发代理，从 `proxy.config.ts` 找到当前 Vite 代理配置，再查看 `vite.config.ts` 如何传入。修改代理后重新启动开发服务，先确认浏览器请求地址，再查代理转发结果。

Web、H5 模板沿用 `createViteConfig` 的默认开发端口 `9527`，默认构建预览端口为 `3010`。遇到端口占用或自定义配置，以终端实际显示的地址为准。

| 想做什么               | 使用哪个入口                                                   |
| ---------------------- | -------------------------------------------------------------- |
| Web 或 H5 生产构建     | `npm run build:prod`。H5 模板的默认 `build` 通过 pnpm 调用它。 |
| 构建 UniApp 的 H5 产物 | 在 UniApp 项目目录运行 `npm run build`。                       |
| 构建微信小程序         | 在 UniApp 项目目录运行 `npm run build:mp-weixin`。             |
| 查看打包结果           | 用各模板的预览脚本或目标端工具加载构建产物。                   |

## 遇到问题时

- CLI 提示模板名无效，先核对模板表。对照源码时查看 `create-vtj/src/options.ts`。
- 缺少启动脚本，确认当前位于生成后的项目目录。VTJ 源码仓库的根目录脚本和生成项目的脚本不同。
- 应用能开、设计器入口返回 404，先运行开发脚本，并确认生成项目的 Vite 配置仍启用了 DevTools。
- 想看脚手架具体改了哪些文件，从 `create-vtj/src/index.ts` 和 `generator.ts` 追踪参数校验、模板复制与包名替换。

[创建第一个问候页面](./index.md) · [接入已有 Vue 应用](./integration-guide.md)
