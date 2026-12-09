# 项目模板

脚手架生成的项目与 VTJ 源码仓库使用不同的启动脚本。在生成目录执行安装和构建，先选择与部署目标对应的模板。

| 模板     | 运行目标                | 构建命令                                   | 页面出码目录 |
| -------- | ----------------------- | ------------------------------------------ | ------------ |
| `app`    | 桌面 Web                | `npm run build:prod`                       | `src/views/` |
| `h5`     | 移动 Web                | `npm run build:prod`                       | `src/views/` |
| `uniapp` | UniApp H5、微信小程序等 | `npm run build`、`npm run build:mp-weixin` | `src/pages/` |

三个模板的复用区块都生成到 `src/components/`。项目与文件 DSL 由设计器保存，默认 Web/H5 放在 `.vtj/`，UniApp 放在 `src/.vtj/`。修改页面路径后，在应用构建前检查出码路径和路由是否对应。 [文件、保存与发布](../../wiki/core/workspace-files.md)

继续配置时，先读 `package.json` 的环境脚本，再从 `vite.config.ts` 追到代理和 DevTools 选项。 [完整模板与工程结构](../../wiki/started/project-setup-and-scaffolding.md) · [部署到站点子路径](../../wiki/dev/deployment.md#配置一遍-web-子路径)
