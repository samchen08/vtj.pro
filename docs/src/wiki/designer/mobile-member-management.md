<script setup>
import { withBase } from 'vitepress';
</script>

# 在 H5 和 UniApp 做成员管理

用同一份成员服务，在两个本地 VTJ 项目里搭出移动端成员页。编辑员登录后，每页显示 3 名成员。查询命中后回到第 1 页，编辑保存后刷新当前列表。最后用设计器生成项目文件，构建两个浏览器版本，再构建 UniApp 的微信小程序产物。已有 Web 版的读者可沿用相同的成员接口和数据。 [Web 成员管理实战](../started/member-management.md)

## 1. 在电脑上启动成员服务和两个工程

下载当前版本的 <a :href="withBase('/examples/member-management/members-server.mjs')" download>members-server.mjs</a>，用 Node.js 20 或更高版本在终端运行。服务在 `127.0.0.1:9530` 提供 7 条虚构成员记录，写入只保存在进程内。重启服务可以复原数据。两个页面从各自的“编辑员登录”和“只读登录”按钮获取会话。

```sh
node members-server.mjs
```

在另一个终端创建两个工程，按提示为它们填写不同的目录名。分别进入工程安装依赖。已有对应模板工程的读者从修改代理配置开始。 [脚手架与项目文件](../started/project-setup-and-scaffolding.md)

```sh
npm create vtj@latest -- -t h5
npm create vtj@latest -- -t uniapp
# 在每个工程根目录执行
pnpm install
```

打开两个工程根目录的 `proxy.config.ts`，将下面的代理项合并到各自的 `export default`。模板的 `vite.config.ts` 会在开发服务和构建预览中使用这份代理。这样两个浏览器页面都可以请求相对路径 `/members-demo`，由当前工程转给 9530 端口。

```ts
export default {
  '/members-demo': {
    target: 'http://127.0.0.1:9530',
    changeOrigin: true
  }
};
```

分别执行 `npm run dev`，从各自终端输出的地址进入应用，点击启动页的设计器入口，也可以直接在该地址末尾打开 `/__vtj__/#/`。同时运行两个工程时，以各自终端打印的端口为准。本次示例使用 9582 和 9583。UniApp 模板的 `dev` 会设置 `ENV_TYPE=local`，由此加载 VTJ 本地设计器。 [UniApp 集成](../dev/uni-app-integration.md)

## 2. 从空白页搭建两个移动端页面

两个设计器都从左侧**页面管理 → 新增**创建页面，名称填 `MobileMembers`，标题填「成员管理」。点确定后，在页面树点击新页面的名称，再切到右上的**源码**。

| 页面配置       | H5 模板                                                                                                 | UniApp 模板                                                                                                     |
| -------------- | ------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| 路由           | `/page/mobile-members`                                                                                  | `/pages/mobile-members`                                                                                         |
| 布局和窗口     | 选「页面」，路由 Meta 可以保留 `{}`                                                                     | 页面类型固定，`style` 填 `{"navigationBarTitleText":"成员管理"}`。保留 `needLogin` 关闭，让练习页先显示账号按钮 |
| 粘贴的完整源码 | <a :href="withBase('/examples/designer-workshop/MobileMembersH5.vue')" download>MobileMembersH5.vue</a> | <a :href="withBase('/examples/designer-workshop/MobileMembersUniApp.vue')" download>MobileMembersUniApp.vue</a> |

![H5 新增成员页时显示 /page/mobile-members 和路由 Meta](../assets/designer-mobile/h5-page.webp)

![UniApp 同名页面使用 /pages/mobile-members，并提供 needLogin 和 style](../assets/designer-mobile/uni-page.webp)

把对应 `.vue` 文件全文粘贴进当前页面的**源码**编辑器，点**保存**并确认，再切回**设计**检查布局。两份源码都将搜索框和表单绑定到 `state`，列表按成员 `id` 循环，分页按钮使用服务端返回的页码和总数。H5 使用 HTML 容器、输入框和 `click`。UniApp 使用 `view`、`text`、`input`、`button` 和模板里的 `tap`。转成源码后 VTJ 可能将事件写成 `@click`，UniApp 编译到微信小程序时会生成点击绑定。

![H5 成员页的源码视图使用 HTML 容器，生成文件路径显示在顶栏](../assets/designer-mobile/h5-source.webp)

![UniApp 成员页的源码视图使用 view 容器，文件位于 src/pages](../assets/designer-mobile/uni-source.webp)

## 3. 在 API 管理登记登录、查询和编辑

在两个工程分别打开左侧 **API管理 → 新增**，按表登记三个接口。备注说明可使用第一列的中文。接口名要与源码里 `this.$apis` 中的调用一致。

| 备注         | 接口名称              | H5 方法 | UniApp 方法 | 接口 URL                    | 发送数据类型 |
| ------------ | --------------------- | ------- | ----------- | --------------------------- | ------------ |
| 成员演示登录 | `mobileMemberSession` | POST    | POST        | `/members-demo/session`     | JSON         |
| 查询成员     | `mobileMemberList`    | GET     | GET         | `/members-demo/members`     | 表单         |
| 编辑成员     | `mobileMemberUpdate`  | PATCH   | POST        | `/members-demo/members/:id` | JSON         |

每个接口进入**请求配置**，打开**原始响应**，关闭**校验成功、注入请求头、开启代理、加载提示、失败提示**，然后保存。原始响应让页面可以从 `response.data` 直接读出服务端正文。“开启代理”控制的是 VTJ 的 API 代理，这里用的是工程的 Vite 代理。

![H5 编辑成员 API 使用 PATCH 和带有 :id 的相对地址](../assets/designer-mobile/h5-api.webp)

![UniApp 编辑成员 API 使用 POST，接口名与路径和 H5 相同](../assets/designer-mobile/uni-api.webp)

![编辑请求开启原始响应，使用 JSON 请求体](../assets/designer-mobile/api-settings.webp)

查询传 `keyword`、`page` 和 `pageSize`，响应使用 `{ list, total, page }`。登录接口返回 `token` 和 `role`，查询和编辑把 token 放在 `Authorization: Bearer ...`。编辑传 `params.id` 替换 URL 中的 `:id`，将姓名、部门和邮箱作为 JSON 正文。H5 的 PATCH 和 UniApp 的 POST 在示例服务复用同一套成员校验与编辑员权限。微信小程序的 `uni.request` 方法列表支持 POST，因此 UniApp 路线保留这个写法。 [uni.request 各平台方法支持](https://uniapp.dcloud.net.cn/api/request/request.html)

## 4. 在两个设计器的预览中走完业务流程

选中成员页，点顶部**预览**并按下表操作。可用浏览器开发者工具的 Network 面板核对请求方法、查询参数和响应状态。

| 操作                              | 两端应看到的结果                                                                        |
| --------------------------------- | --------------------------------------------------------------------------------------- |
| 点「编辑员登录」                  | 第 1 页共 3 条，为张宁、李然、赵辰。总数 7，只有下一页可点                              |
| 点「下一页」                      | 请求 `page=2&pageSize=3`，显示陈晓、沈悦、顾言，页码为 `2 / 3`                          |
| 在第 2 页输入「设计」再点「查询」 | 发出 `keyword=设计` 与 `page=1`，列表只保留张宁和沈悦，总数变为 2                       |
| 点成员行的「编辑」，改姓名后保存  | H5 用 PATCH，UniApp 用 POST，均返回 `200`。表单关闭，列表以原关键词重新查询并显示新姓名 |
| 点「只读登录」                    | 仍可以查询和翻页，列表不再显示编辑按钮。服务端对只读账号提交的两种写入请求均返回 `403`  |

![H5 设计器预览筛选设计部门后回到第 1 页，并显示两名成员](../assets/designer-mobile/h5-query.webp)

![UniApp 设计器预览第 2 页，仍显示总数 7](../assets/designer-mobile/uni-page2.webp)

![在 UniApp 设计器预览中编辑沈悦并准备保存](../assets/designer-mobile/uni-edit.webp)

想核对筛选后的翻页，可以搜 `example.test` 并点「下一页」。两份浏览器构建产物的第 2 页请求都保留了 `keyword=example.test`，响应总数仍为 7。输入框里的草稿要等点「查询」才会成为新的分页条件。

如果登录请求返回 404 或响应正文是 HTML，先检查工程的代理文件是否已加载，再确认 9530 端口的示例服务还在运行。如果只匹配到一条或姓名和截图不同，检查是否在另一端改过数据。两个应用复用了同一个内存数据集，练习之间可以重启成员服务。

## 5. 在两个项目生成源码并构建

退出预览，回到编辑中的成员页，打开右上**发布 → 发布文件**，核对生成文件路径。接着执行一次**整站发布**，生成工程其余页面和项目配置。在一个新建的 UniApp 工程里，本次单发成员页后 `src/pages.json` 已引用 VTJ 的启动页，但启动页的 `.vue` 要等整站发布才能补齐。构建前若报告 `pages/<id>.vue` 缺失，先整站发布再构建。

![H5 本地发布菜单提供发布文件和整站发布](../assets/designer-mobile/h5-publish.webp)

![UniApp 源码视图显示 src/pages 下的生成路径和右上的本地发布菜单](../assets/designer-mobile/uni-publish.webp)

| 环节           | H5 模板                        | UniApp 模板                                                                                          |
| -------------- | ------------------------------ | ---------------------------------------------------------------------------------------------------- |
| 成员页生成文件 | `src/views/mobile-members.vue` | `src/pages/mobile-members.vue`                                                                       |
| 页面路由检查   | 打开 `/#/page/mobile-members`  | 检查 `src/pages.json` 有 `pages/mobile-members` 和页面 `style`，浏览器打开 `/#/pages/mobile-members` |
| 浏览器目标构建 | `npm run build:prod` → `dist/` | `npm run h5:prod` → `dist/build/h5/`                                                                 |
| 启动构建预览   | `npm run preview`              | `npm run preview:h5`                                                                                 |
| 微信小程序目标 | 使用 UniApp 工程               | `npm run build:mp-weixin` → `dist/build/mp-weixin/`                                                  |

构建成功后，保持成员服务运行，再用表中的预览脚本打开各自的浏览器构建产物。按第 4 节复验。发布到静态托管时，需要由部署服务把 `/members-demo` 转给成员服务，或改成实际业务 API。Vite 的代理只在启动 Vite 服务时生效。 [发布、构建与部署](../dev/deployment.md)

UniApp 小程序端使用自己的网络适配器。准备在小程序运行时，要把三个 API 的相对地址改为设备可达的 HTTPS 地址，配置请求域名白名单，在 **UniApp 配置 → manifest.json** 填写对应平台的 AppID，并重新整站发布及构建。浏览器的 Vite 代理留给本地浏览器流程。 [uni.request 的小程序域名要求](https://uniapp.dcloud.net.cn/api/request/request.html)

## 6. 本次验收结果

| 验收环境                          | 实测结果                                                                                                                                                              |
| --------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| H5 设计器预览与浏览器构建产物     | 首页 3 条，第 2 页 3 条，筛选「设计」回第 1 页并得到 2 条。PATCH 编辑张宁返回 `200`，刷新后显示新姓名。只读写入返回 `403`                                             |
| UniApp 设计器预览与浏览器构建产物 | 同样走完查询、翻页和筛选。POST 编辑沈悦返回 `200`，刷新后显示新姓名。只读写入返回 `403`                                                                               |
| UniApp 微信小程序构建             | 编译成功。`app.json` 注册了 `pages/mobile-members`，该页生成 `.js`、`.json`、`.wxml` 和 `.wxss`。验收范围为构建与产物检查，真机编辑流程还需用小程序可达的业务服务验证 |

![H5 浏览器构建产物筛选设计成员，并提示张宁的编辑已保存](../assets/designer-mobile/h5-build.webp)

![UniApp 浏览器构建产物显示窗口标题、筛选后的两名成员和沈悦的编辑结果](../assets/designer-mobile/uni-build.webp)

本次用仓库模板和已有依赖构建，两个浏览器产物共用同一个本机示例服务。其他平台面板入口可继续查表。 [在线 Web、本地 Web、H5 与 UniApp 功能入口](./platform-entry-matrix.md)
