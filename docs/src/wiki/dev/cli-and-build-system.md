# CLI 和构建系统

| 工具            | 作用                                                                                                                                    |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `create-vtj`    | 选择和复制模板，生成新项目。                                                                                                            |
| `@vtj/cli`      | 提供 `createViteConfig`、`createUniappViteConfig`、`createPluginViteConfig` 等构建配置。它的 `vtj` 二进制提供 `copy` 和 `rm` 文件操作。 |
| `@vtj/local`    | 提供 `createDevTools`，装配 Vite 中间件、静态资源、别名和项目文件服务。                                                                 |
| pnpm、Lerna、Nx | 管理 workspace 依赖，执行包级构建、测试和发布流程。                                                                                     |

## 在源码仓库中验证

从仓库根目录执行。调试某个包时，优先执行该包对应的任务。

```sh
pnpm run dev
pnpm --filter @vtj/parser test
pnpm --filter @vtj/parser build
pnpm run docs:build
```

`dev` 从 `dev/` 启动 Web 联调。 `docs:build` 先运行 TypeDoc，再构建 VitePress。根目录的 `test` 和 `build` 通过 Lerna 运行非私有包的任务，`test:all` 会包含有测试脚本的私有工作区。

## 在生成的项目中配置 Vite

以实际模板的 `vite.config.ts` 和 `package.json` 为准。Web、H5、UniApp 和区块插件选择不同的配置入口。项目切换部署环境时，同时核对脚本的 `ENV_TYPE`、对应环境文件和输出目录。 [项目设置与脚手架](../started/project-setup-and-scaffolding.md) · [平台实现](../package/platform-implementations.md)

源码入口为 `packages/cli/src/vite/index.ts`、`packages/cli/bin/vtj.js`、`packages/local/src/plugin.ts` 和根目录 `package.json`。

## 实操 只调试一个包

例如你改了 SFC 导入规则，先进入 VTJ 源码仓库，从对应包的往返测试开始。运行以下两条命令。

```sh
pnpm --filter @vtj/parser exec vitest run tests/composition-roundtrip.test.ts
pnpm --filter @vtj/parser build
```

第一条验证解析和再生成行为，第二条更新包构建产物。若问题只在应用里出现，再执行 `pnpm run app:dev`，用[第一个页面](../started/index.md)做最小复现。遇到构建问题时，先确认是包类型检查失败、Vite 加载失败，还是某个平台应用运行失败。

## 实操 修改并预览文档

```sh
pnpm run docs:dev
pnpm run docs:build
```

开发服务用来检查侧栏与 Markdown 页面，正式构建同时生成 TypeDoc。修改 Wiki 链接或标题后，要打开目标页、点一次新链接并确认锚点能定位。部署到子路径时，站点还会使用 `/vtj/` 作为 base，文档之间优先使用相对路径。
