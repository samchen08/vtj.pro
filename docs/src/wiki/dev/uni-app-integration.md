<script setup>
import { withBase } from 'vitepress';
</script>

# UniApp 集成

新项目选择 `uniapp` 模板。仓库中的模板源在 `create-vtj/templates/uniapp`，示例在 `apps/uniapp`。

## 应用装配

1. `src/main.ts` 通过 `createSSRApp` 创建 Vue 应用，装配 `@vtj/uni-app` 提供的 Provider、`LocalService` 和适配器，并接入 UniApp 的请求适配。
2. `vite.config.ts` 通过 `createUniappViteConfig`、UniApp Vite 插件和 VTJ DevTools 装配开发与构建。模板用虚拟模块导入 `src/.vtj` 中的项目数据。
3. UniApp 的页面路由由 `pages.json` 描述。项目模型中的 `uniConfig` 可表达页面配置、`manifest.json` 及全局样式等平台信息。默认的应用入口用 `ContextMode.Raw`，出码路径遵循平台和页面配置。

## 启动与构建

在生成的 UniApp 项目目录中运行。首次安装和环境文件以该模板的 `package.json` 为准。

| 目标         | 开发                    | 构建                      |
| ------------ | ----------------------- | ------------------------- |
| 浏览器 H5    | `npm run dev`           | `npm run build`           |
| 微信小程序   | `npm run dev:mp-weixin` | `npm run build:mp-weixin` |
| 原生应用产物 | 按模板的目标脚本执行    | `npm run build:app`       |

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

## 跨端练习 用同一 API 查询成员

先用 [成员管理实战](../started/member-management.md)中的 Node 服务作为 Web 的对照。将 <a :href="withBase('/examples/member-management/MembersUniProbe.vue')" download>MembersUniProbe.vue</a> 保存到 UniApp 项目的 `src/pages/members-probe.vue`。在练习项目的 `src/pages.json` 把以下条目加入 `pages`。如果已经通过设计器生成这个路径，使用已有条目并保留项目的配置。

```json
{
  "path": "pages/members-probe",
  "style": { "navigationBarTitleText": "成员查询" }
}
```

从新模板开始时，先按上一节打开设计器并初始化项目，确认 `src/.vtj/projects/` 已生成该项目的 JSON。应用入口通过模板的虚拟模块读取这份项目数据。构建提示找不到项目时，先检查这里的项目 ID 与入口使用的 ID 是否一致。

页面通过 `uni.request` 用只读演示账号换取会话，然后请求 `/members?page=1&pageSize=3`。H5 可以用同源代理，也可在已允许跨源的开发环境里通过 `VITE_MEMBERS_DEMO_URL` 传完整的接口前缀。要复用仓库 API 默认的开发跨源配置，可从 H5 开发入口使用端口 `9527`，例如以 `VITE_MEMBERS_DEMO_URL=http://127.0.0.1:9530/members-demo npm run dev:h5 -- --port 9527` 启动。

微信小程序真机联调需要设备可访问的 HTTPS 演练服务，并配置对应的请求域名。将下面的域名替换为自己的演练服务再构建。页面里的账号和口令只适用于配套示例接口。

```sh
VITE_MEMBERS_DEMO_URL=https://members.example.com/members-demo npm run build:mp-weixin
```

| 验收项     | 预期                                                                                   |
| ---------- | -------------------------------------------------------------------------------------- |
| Web 对照   | 编辑员或只读账号初始化时共 7 名成员。                                                  |
| H5 页面    | 点击“以只读账号查询”后显示 7 人总数及首屏 3 行。重复点击时，加载中的按钮不可用。       |
| 小程序构建 | `app.json` 注册 `pages/members-probe`，产物中有该页的 `.js`、`.wxml` 和 `.json` 文件。 |
| 请求失败   | 页面显示错误信息，按钮恢复可操作，便于复查接口地址。                                   |

本例已通过 H5 和微信小程序构建。用本地成员 API 在 Chrome 打开 H5 构建产物，点击查询后显示 7 名成员和首屏 3 行。

![UniApp H5 构建产物使用只读账号查询，返回 7 人及首屏 3 条记录](../assets/member-management/h5-members-probe.png)

### 在微信开发者工具复测同一条请求 {#wechat-simulator}

1. 启动成员示例 API。针对本机模拟器，在 UniApp 练习目录运行 `VITE_MEMBERS_DEMO_URL=http://127.0.0.1:9530/members-demo npm run build:mp-weixin`。接口前缀在构建时写入产物，换地址后要重新构建。
2. 在微信开发者工具打开**导入项目**，选择 `dist/build/mp-weixin`。使用练习项目的 AppID，后端选**不使用云服务**。打开工具栏**普通编译 → 添加编译模式**，将启动页面设为 `pages/members-probe`。
3. 在模拟器点**以只读账号查询**。在调试器检查 `POST /session` 返回 `201`，随后 `GET /members?page=1&pageSize=3` 返回 `200`。在页面核对总数与首屏姓名。网络面板没有请求时，先检查启动页和当前产物。请求能发出但失败时，再看地址、协议和目标环境的请求域名配置。

实测在微信开发者工具 `2.02.2609232` 的 iPhone 12/13 模拟器中执行查询，显示总数 7 和张宁、李然、赵辰三行。本机回环地址用于本机模拟器。真机验收应使用设备能访问的 HTTPS 地址，核对小程序后台的请求域名并重新构建。

![微信开发者工具中的成员查询页已调通本地接口，显示 7 名成员和首屏 3 行](../assets/member-management/wechat-members-probe.png)
