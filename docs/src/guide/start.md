# VTJ.PRO 快速上手

准备 Node.js 24 和 npm。从项目的上一级目录运行下面的命令。脚手架会询问项目名，直接回车使用 `vtj-project`。若填写了其他名称，进入实际生成的目录。

```sh
npm create vtj@latest -- -t app
cd vtj-project
npm install
npm run dev
```

Web 模板默认开发端口是 `9527`。端口被占用时，按终端实际输出的地址访问。看到启动页后，点击设计入口，也可以在开发地址后加 `/__vtj__/#/`。

![新建 Web 项目启动后出现的 VTJ 启动页](../assets/startup.png)

应用入口用于查看已发布的页面。进入设计器后，从**页面管理**新建页面，在画布放入组件，点**预览**确认交互，再用**发布文件**生成 Vue 源码。 [跟着截图完成第一个页面](../wiki/started/index.md)

| 目标                      | 入口                                                                                        |
| ------------------------- | ------------------------------------------------------------------------------------------- |
| 新建移动 Web 项目         | `npm create vtj@latest -- -t h5`                                                            |
| 新建 UniApp 项目          | `npm create vtj@latest -- -t uniapp` · [各端调试与构建](../wiki/dev/uni-app-integration.md) |
| 为已有 Vue 项目加入设计器 | [项目集成指南](./integration.md)                                                            |
| 查询目录、环境和构建脚本  | [项目模板](./base/project-template.md)                                                      |

安装或启动遇到问题时，先确认所在目录的 `package.json` 和 Node.js 版本。应用可以打开、设计器返回 404 时，检查 Vite 是否处于开发模式并已加载 DevTools。 [更多故障排查](../wiki/reference/troubleshooting.md)
