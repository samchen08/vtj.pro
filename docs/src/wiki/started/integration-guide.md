# 集成指南

已有 Vue 应用可以先验证 DSL 渲染，再按需求接入设计器和出码。运行时负责加载并渲染页面，Vite DevTools 提供本地开发所需的项目服务和构建集成。

## 最小 Web 运行时示例

在已配置 `@vitejs/plugin-vue` 的 Vue 3 和 Vite 项目中安装 `@vtj/web`。下面的入口可放到一个 Vue 3 测试项目的 `src/main.ts` 中，页面需要有 `<div id="app"></div>`。启动后应看到 `Hello VTJ`。

```sh
npm install @vtj/web
```

```ts
import { createApp, h, Suspense } from 'vue';
import { ContextMode, createProvider, MemoryService } from '@vtj/web';

const { provider, onReady } = createProvider({
  mode: ContextMode.Runtime,
  service: new MemoryService(),
  project: { id: 'vtj-demo', name: 'vtj-demo' }
});

onReady(() => {
  const { renderer } = provider.createDslRenderer({
    name: 'HelloVtj',
    nodes: [{ name: 'div', children: 'Hello VTJ' }]
  });
  const app = createApp({
    render: () => h(Suspense, null, { default: () => h(renderer) })
  });
  app.use(provider);
  app.mount('#app');
});
```

`MemoryService` 只在当前实例中保存数据，适合验证渲染。`createProvider` 返回 `provider`、`onReady` 和初始化 Promise `ready`。DSL 渲染器的 `setup` 是异步的，在 Vue 渲染树中使用 `Suspense` 承接它。

## 接入设计与出码

1. 在当前 Vite 配置中接入 `createDevTools()`。Web 脚手架在 `create-vtj/templates/app/vite.config.ts` 给出了组合方式。
2. 应用入口复用已有的 Vue 应用和路由。需要读写本地项目时，通过 `@vtj/web` 的 `LocalService` 与 `createServiceRequest` 使用 DevTools 暴露的服务。
3. 需要运行已出码的文件时，参考模板用 `ContextMode.Raw`、`createModules()` 和项目 ID 装配 Provider，并在 `onReady` 中完成注册和挂载。路由是否追加到现有布局由 `routeAppendTo` 等 Provider 选项决定。
4. 跨平台迁移时，用 H5 或 UniApp 模板的入口取代 Web 专用装配。UniApp 需要 `createSSRApp` 和平台 API，路由由 UniApp 配置管理。

需要替换持久化时，按 `@vtj/core` 的 `Service` 契约实现项目、文件、历史以及发布所需方法。视图层的加载、通知、请求等适配通过 Provider 的 `adapter` 注入。 [引擎、提供者与服务](../core/engine-provider-and-service.md) · [接入现有 Vue 项目的操作指南](../../guide/integration.md)

## 练习一 把区块接入自己的页面

先用上面的示例确认挂载成功，再将原来的 `App.vue` 恢复为入口组件。把 `provider.createDslRenderer(...).renderer` 提取到定义区块的模块，或通过应用的 Vue 注入和运行时钩子使用同一个 Provider。在需要该区块的页面，把返回的组件放进 `Suspense`。原有路由和页面也继续由你的应用维护。

可以做两个小改动来验证接入。

1. 在节点上添加 `props: { class: 'greeting' }`，并检查浏览器 DOM 中是否出现该类名。
2. 将 `children` 改为“你好，VTJ”。重新加载后，页面应显示新文本。如果原页面还在、新区块为空，先确认 Provider 是否就绪，再检查区块渲染位置是否放在 `Suspense` 中。

## 练习二 让已有 Vite 项目打开本地设计器

在既有 Vite 配置中保留原来的 Vue 插件、别名和代理，再加上 DevTools。下面是适合最小 Vue/Vite 项目的完整配置；已有配置的项目只需把新增导入和插件项合并进去。

```sh
npm install -D @vtj/pro
```

```ts
import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';
import { createDevTools } from '@vtj/pro/vite';

export default defineConfig({
  plugins: [vue(), createDevTools()]
});
```

重新启动开发服务器，访问本地地址下的 `/__vtj__/#/`。本地设计器的项目在 DevTools 中初始化。可以照[入门教程](./index.md)创建并发布 `Greeting`，用生成的 `src/views/greeting.vue` 接入应用。

已有应用可以选择自己注册这个 Vue 文件的路由。希望用 VTJ 的项目配置生成路由时，参考 Web 模板在 Provider 中传入现有 `router`、`createModules()` 和与项目配置一致的 ID，再决定是否用 `routeAppendTo` 将生成路由加到已有布局。

| 症状                               | 检查顺序                                                                                              |
| ---------------------------------- | ----------------------------------------------------------------------------------------------------- |
| 现有应用正常，`/__vtj__/` 返回 404 | 当前是否为 Vite 开发服务，插件是否被环境条件排除，实际部署基路径是否加到了地址。                      |
| 设计器正常，目标路由没有内容       | 是否已发布对应文件，项目 ID 能否加载到配置，源码路径是否被模块表收集。                                |
| 换了数据服务后页面一直等待         | 先检查 `service.init` 是否返回项目描述，再检查 `getFile` 和区块 ID。可以对 `ready` Promise 捕获错误。 |
