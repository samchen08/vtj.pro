# 项目集成指南

已有 Vue 3 应用可以保留自己的页面、路由和接口。在本地接入设计器，用一个页面验证出码，再选择应用从 Vue 文件还是 DSL 加载内容。 [RuoYi-Vue3 集成示例](https://gitee.com/newgateway/VTJ-RuoYi-Vue3)

## 前提条件

本章以 Vue 3、Vite、Vue Router 和 TypeScript 为例。DevTools 是 Vite 插件。若只需要在代码中渲染 DSL，可先做 [最小运行时练习](../wiki/started/integration-guide.md#最小-web-运行时示例)。

## 集成步骤

### 一、添加依赖包

```sh
npm install @vtj/web
npm install -D @vtj/pro
```

### 二、配置 Vite 插件

把 `createDevTools()` 加到已有插件列表，保留 Vue 插件、代理和现有别名。生成的本地区块如果使用 `@/components/…` 导入，Vite 与 TypeScript 的 `@` 别名都要指向 `src/`。

```ts
import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';
import { createDevTools } from '@vtj/pro/vite';

export default defineConfig({ plugins: [vue(), createDevTools()] });
```

启动开发服务后，在终端给出的应用地址下打开 `/__vtj__/#/`。本地服务会初始化项目配置。先建立并发布问候页面，确认出现 `src/views/greeting.vue`。 [从画布到 Vue 文件](../wiki/started/index.md)

### 三、改造应用入口

下面参考 Web 模板。在原有 `src/main.ts` 中保留业务插件，装配 Raw 模式的 Provider，再挂载原有应用。示例假定项目已有 `App.vue`、Vue Router 和 Sass 支持。

```ts
import { createApp } from 'vue';
import {
  ContextMode,
  createModules,
  createProvider,
  createServiceRequest,
  LocalService,
  NodeEnv,
  notify
} from '@vtj/web';
import '@vtj/web/src/index.scss';
import App from './App.vue';
import router from './router';
import { name } from '../package.json';

const { provider, ready } = createProvider({
  nodeEnv: import.meta.env.DEV ? NodeEnv.Development : NodeEnv.Production,
  mode: ContextMode.Raw,
  project: { id: name },
  modules: createModules(ContextMode.Raw),
  service: new LocalService(createServiceRequest(notify)),
  router,
  enableStaticRoute: true
});

ready
  .then(() => {
    const app = createApp(App);
    app.use(router);
    app.use(provider);
    app.mount('#app');
  })
  .catch((error) => {
    console.error('VTJ 初始化失败', error);
  });
```

项目 ID 要与设计器生成的项目 JSON 对应。现有应用若打算自行注册出码组件的路由，可保留原路由配置并按需调整 Provider 的路由选项。需要把 VTJ 路由挂在已有布局时，参考 [多页面后台实战](../wiki/started/member-admin.md)。

### 四、添加异步支持

DSL 渲染器通过异步 `setup` 初始化。动态加载 VTJ 页面时，可用下面的布局保留加载反馈。要处理错误，可在上层组件用 `onErrorCaptured` 或配置应用的错误处理器。

```vue
<template>
  <Suspense>
    <RouterView />
    <template #fallback>
      <p>正在加载页面…</p>
    </template>
  </Suspense>
</template>
```

### 五、配置 TypeScript

若工程的类型检查会扫描 `.vtj/` 内的草稿，按实际目录收窄 TypeScript 的 `include`，或者把该目录加入现有 `exclude`。继续检查 `src/views/` 和 `src/components/` 中进入应用构建的 Vue 文件。

## 进阶配置

### 二级目录部署

同步设置 Vite 的 `base`、DevTools 的 `staticBase` 和路由基路径。已有 Hash 路由可使用 `createWebHashHistory(import.meta.env.BASE_URL)`。在构建产物分别检查应用深层路由、静态资源和接口。 [完整的子路径配置](../wiki/dev/deployment.md#配置一遍-web-子路径)

### History 路由模式适配

使用 `createWebHistory(import.meta.env.BASE_URL)` 时，静态服务器需要为应用路由回退到入口 HTML。为 Runtime 模式加载相对地址的物料时，可将 Provider 的 `materialPath` 设为相应资源基路径，并核对深层路由中 JS、CSS 的实际请求地址。

### 生产环境部署

- **Raw 模式。** 发布页面和依赖的本地区块，再构建已有 Vue 应用。项目配置和发布的 Vue 模块都要进入构建模块表。
- **Runtime 模式。** 动态读取项目配置和区块 DSL 时，按需提供 `Service.init` 与 `Service.getFile`，并配置依赖资源。 [独立 HTTP 文件服务](../wiki/dev/remote-file-service.md)
- **部署后验收。** 在实际路由验证渲染和接口，把项目编辑与文件写入交由相应的设计器宿主处理。 [发布、构建与部署](../wiki/dev/deployment.md)
