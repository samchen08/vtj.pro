# 发布、构建与部署

这个流程接续[第一个页面](../started/index.md)。先确认代码已经进到项目，再为目标环境重新构建。设计器的预览、本地应用和线上产物，各自都能独立验证。

<figure class="wiki-diagram">
  <div tabindex="0" aria-label="技术图解">
    <img src="../diagrams/deployment-flow.svg" alt="从 DSL、Vue 源码、构建到 Web 或 UniApp 交付的流程">
  </div>
  <figcaption>横向滑动查看完整图解</figcaption>
</figure>

## Web 和 H5

在生成的应用目录中依次完成下面的操作。

1. 在设计器中发布改动过的页面和依赖的共用区块，确认源码文件已生成。
2. 本地打开对应路由，验证基本交互、数据加载和空状态。
3. 运行 `npm run build:prod`，查看输出目录，再运行 `npm run preview` 使用本地预览服务检查产物。
4. 将构建产物交给目标静态站点。发布后验证入口、一个深层路由、一个静态资源和一次真实 API 请求。

## 部署到子目录

假设应用从 `/office/` 访问。分别核对这三个地方，避免链接能打开而资源 404。

| 层       | 检查项                                                                                                                          |
| -------- | ------------------------------------------------------------------------------------------------------------------------------- |
| 资源路径 | Vite 的 `base` 应与站点路径匹配，DevTools 或运行时的静态资源前缀也要一致。仓库示例见 `apps/app/vite.config.ts`。                |
| 应用路由 | 默认 Web/H5 模板用哈希路由，页面地址可以形如 `/office/#/page/greeting`。切换 History 后，应在静态托管层为应用路由回退到入口页。 |
| 业务接口 | 核对环境配置、请求地址、代理和部署域名。开发服务的本地代理需要在部署环境由相应路由或反向代理提供。                              |

### 配置一遍 Web 子路径

下面沿用 Web 模板的 `vite.config.ts`，保留项目已有代理。将 Vite 与 DevTools 的基路径都设为 `/office/`。

```ts
import { createViteConfig } from '@vtj/cli';
import { createDevTools } from '@vtj/local';
import proxy from './proxy.config';

const base = '/office/';

export default createViteConfig({
  base,
  proxy,
  plugins: [createDevTools({ staticBase: base })]
});
```

在 `src/router/index.ts` 中保留路由项，将 `history` 配置为 `createWebHashHistory(import.meta.env.BASE_URL)`。如果已使用 [成员数据样例](../started/data-page.md)中的 `public` 资源，子路径部署时把 API 地址改为 `/office/vtj-demo/members.json`，并发布页面后重新构建。

应用部署以后，分别查下面四项。验收时建议直接刷新路由页，避免仅验证了已经加载过的页面。

| 检查                           | 预期                                                                                     |
| ------------------------------ | ---------------------------------------------------------------------------------------- |
| 打开 `/office/`                | 返回应用入口 HTML。                                                                      |
| 打开 `/office/#/page/greeting` | 路由进入已发布的问候页面。                                                               |
| 查看浏览器加载的 JS、CSS       | 静态资源从 `/office/` 取回。JS 请求应返回脚本，HTTP 200 但响应是入口 HTML 仍会加载失败。 |
| 打开样例 JSON 或访问业务 API   | 静态 JSON 在子路径下可访问。业务 API 按部署环境使用已配置的服务地址。                    |

DevTools 可将设计器静态文件一并复制到构建产物。静态站点上的 `__devtools__` 目录只提供相应资源。Vite 的本地项目保存与出码中间件由开发或预览服务运行，在线编辑另需可用的宿主文件服务。

## UniApp

UniApp 模板在目标项目目录运行对应脚本。H5 产物可在浏览器检查，微信小程序产物需要相应开发工具，原生目标还需要对应的运行和打包环境。Web/H5 中的 Vue Router、UI 组件和原生浏览器 API 各有平台适用范围。

[UniApp 从 H5 到微信小程序的教程](./uni-app-integration.md) · [平台矩阵](../package/platform-implementations.md)

## 管理环境与访问

公开部署只包含面向访问者的资源和配置。签名密钥、外部服务密钥和真实数据库连接放在受保护的服务端。需要登录或角色校验的业务接口，应由后端检查访问权限。VTJ 应用的菜单、路由守卫及能力开关提供界面体验和入口控制。

[应用权限和请求接入](../package/application-services.md) · [VTJ.PRO 协作、发布与版本恢复](./cloud-versions.md) · [构建与运行故障排查](../reference/troubleshooting.md)
