<script setup>
import { withBase } from 'vitepress';
</script>

# 多页面后台实战

接着[成员管理实战](./member-management.md)，把列表和详情放到共享后台布局下。练习验证导航、详情直达、刷新和路由权限。现有示例 API 继续负责认证以及写入权限。

想先在在线设计器里练习页面树和导航，可以跟做[组织成员后台的页面与路由](../designer/pages-and-layout.md)。

## 1. 准备同一个成员接口

下载最新的 <a :href="withBase('/examples/member-management/members-server.mjs')" download>members-server.mjs</a>，执行 `node members-server.mjs`。这个版本增加了 `GET /members-demo/members/:id`。它沿用列表接口的演示会话，找不到该成员时返回 `404`。

准备一个独立的 Vue 3、Vite 和 Vue Router 练习项目。如果从空目录开始，先用 Node.js 22.12 或更新版本执行：

```sh
mkdir -p member-office/src
cd member-office
npm init -y
npm install vue@3 vue-router@4 @vtj/web
npm install -D vite
npm pkg set scripts.dev=vite 'scripts.build=vite build'
```

把 <a :href="withBase('/examples/member-management/admin-main.js')" download>admin-main.js</a> 放到 `src/main.js`，在项目根目录创建 `index.html`。

```html
<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="UTF-8" />
    <title>成员后台练习</title>
  </head>
  <body>
    <div id="app"></div>
    <script type="module" src="/src/main.js"></script>
  </body>
</html>
```

本地开发运行 `npm run dev -- --port 9527 --strictPort`。如果已在这个端口运行成员管理设计器，可用同源方式验收。在练习目录先执行 `npm run build`，再用 `node members-server.mjs --dist dist` 启动示例服务，打开 `http://127.0.0.1:9530/#/members`。同一个示例服务已经启动时，先停止它再启动带静态目录的版本。

::: details 完整 Web 入口
<<< ../../public/examples/member-management/admin-main.js
:::

## 2. 看清页面树和布局

示例用 `Provider` 的 Raw 模式和 `enableStaticRoute`，模块表模拟应用已收集到的 Vue 页面。对应到设计器，可以把成员列表和详情放在母版的子页面中，再发布所需页面与母版。母版内部要有 `RouterView`，示例还在外层保留持续显示的导航。

| 文件 ID                | 配置                                                            | 对应地址                      |
| ---------------------- | --------------------------------------------------------------- | ----------------------------- |
| `office-shell`         | `layout: true`；`children` 挂列表和详情。                       | 导航在两个业务页面之间保留。  |
| `office-members`       | `routePath: '/members'`；示例设为首页。                         | `/#/members`                  |
| `office-member-detail` | `routePath: '/member-detail'`，`hidden: true`，`cache: false`。 | `/#/member-detail?memberId=7` |

静态路径依次取显式 `routePath`、按 `filePath` 推导的路径、ID 路径。显式路径或文件路径存在时，静态路由会生成 ID 形式的兼容别名。Provider 将页面 ID 写到 `route.meta.__vtj__`，Access 据此检查页面权限。示例菜单由布局显式定义，详情链接在列表行生成。接入自动菜单时，再检查宿主怎样消费 `hidden`。

详情组件从 `useRoute().query.memberId` 读取查询参数。同一个详情组件打开另一条记录时，监听参数并取消上一次请求。刷新时会按 URL 重新加载成员。本例用查询参数兼容静态路由的 ID 别名。仅在自定义路径中新增动态参数时，要检查 ID 别名能否保留相同参数。若宿主使用 `KeepAlive`，`PageContainer` 会在 `cache: false` 的页面重新激活时更新组件 key。

## 3. 分别检查路由权限和接口权限

| 入口                                                       | 检查结果                                              |
| ---------------------------------------------------------- | ----------------------------------------------------- |
| 未登录直达 `/#/member-detail?memberId=7`                   | 跳到登录页。                                          |
| 编辑员打开第一条记录，再刷新和返回                         | 详情解析当前 ID，刷新仍能查询，返回后共享导航仍可用。 |
| 只读账号进入列表，再直接访问 `/#/member-detail?memberId=7` | 列表隐藏详情链接，Access 将直接访问导向无权限页。     |
| 同一只读会话查询和尝试编辑                                 | 查询由演示 API 授权，直接写入返回 `403`。             |
| 编辑员访问 `/#/member-detail?memberId=9999`                | 路由能匹配详情页，业务请求显示“成员不存在”。          |

实际构建后用 Chrome 验证了未登录跳转、编辑员打开详情并刷新，以及只读账号直接访问时进入无权限页。另用同一示例 API 验证了只读会话写入返回 `403`。

![Web 构建产物刷新成员详情后，仍显示张宁的资料和共享导航](../assets/member-management/member-admin-detail.png)

示例有意让只读账号只使用列表界面，演示 API 给它保留读取成员的权限。接入生产时，按业务策略为每个受限读取和写入接口实现服务端校验。示例的写权限可沿用[成员管理的验收脚本](./member-management.md#_5-验证服务端权限)。

实际应用有自己的后台布局时，可以在 Provider 配置 `routeAppendTo` 追加 VTJ 路由，并检查布局名称、页面元数据与权限码。Element Admin 集成另有项目菜单映射。源码入口为 `packages/renderer/src/provider/{routes,page}.ts`、`packages/renderer/src/plugins/access.ts`，以及 `platforms/web/src/integrations/element-admin.ts`。 [Engine、Provider 与 Service](../core/engine-provider-and-service.md)
