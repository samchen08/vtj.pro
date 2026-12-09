# 区块插件与设计器扩展

区块插件向项目提供可复用的 Vue 组件。设计器扩展用于调整编辑器本身，例如改变部件、安装额外能力或替换服务。物料描述提供组件的属性、事件和插槽等可编辑信息。

## 区块插件

使用 `create-vtj` 的 `plugin` 模板，仓库实现见 `apps/plugin`。插件入口默认导出 Vue 组件。开发模式使用 Vite 和 DevTools 调试，`build` 组合模块与 UMD 构建。

宿主可以在 `package.json` 的 `vtj.plugins` 中声明预设插件。字段以 `BlockFile` 和示例为准，主要包括 `id`、`name`、`title`、`library`、`urls`。多个资源地址在该字段中使用逗号分隔。`PluginRepository` 还能按 DevTools 配置的依赖包名前缀发现预设插件。

运行时根据节点的 `Plugin` 来源加载资源，并用库名定位输出。构建后需在实际宿主里验证 JS、CSS 和组件均被加载。

## 设计器扩展

使用 `extension` 模板，仓库实现见 `apps/extension`。扩展入口导出一个工厂，接收 `VTJConfig` 并返回 `ExtensionOutput`。扩展可返回 `service` 和 `install` 等选项。宿主通过扩展配置提供资源 `urls` 和 UMD 导出名 `library`。 [设计器扩展使用指南](../../guide/extension.md)

## 物料

使用 `material` 模板对组件库编写设计器元数据。区块插件和设计器扩展各自有构建与加载入口，物料描述按组件实际公开的属性、事件和插槽维护。可先完成[提示组件物料的实操](./material-authoring.md)。 [物料指南](../../guide/base/materials.md)

## 练习一 修改并构建一个区块插件

```sh
npm create vtj@latest -- -t plugin
cd vtj-project
npm install
npm run dev
```

1. 打开生成项目的 `src/component/Example.vue`。先改一个可见的默认文本，在开发页确认源组件发生变化。
2. 阅读 `src/index.ts` 和 `src/component/index.ts`，从默认导出跟到 Vue 组件。对照 `src/material.json`，理解 props、events 与 slots 的配置如何提供给设计器。
3. 运行 `npm test`，再运行 `npm run build`。在 `dist/` 检查 ESM 和 UMD 文件；产物文件名可以从项目的 `package.json` 导出配置反查。
4. 在宿主项目中装载插件，拖入一个测试区块。除了检查显示，还要检查样式、一个属性和一个事件。若安装后没有出现在项目中，检查预设发现规则、资源 URL 和 UMD 全局库名。

使用仓库检验示例时，可直接在 VTJ 根目录执行 `pnpm run plugin:dev` 和 `pnpm run plugin:test`。

## 练习二 修改设计器扩展中的 Logo

```sh
npm create vtj@latest -- -t extension
cd vtj-project
npm install
npm run dev
```

打开生成的 `src/index.ts`，找到 `widgetManager.set('Logo', …)`，改成项目中可访问的图片地址。开发入口使用 `vite.dev.config.ts`，从打开的本地调试应用进入设计器，确认左上角 Logo 更新。

开发验证完成后执行 `npm run build`。核对 `package.json` 中 `vtj.extension.urls`、`vtj.extension.library` 与产物。把资源接入宿主配置后，改了宿主的 `package.json` 要重启开发服务。样式能加载而 JS 没生效时，分别检查 UMD 文件的网络响应、全局库名、扩展工厂是否执行。
