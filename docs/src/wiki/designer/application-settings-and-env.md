<script setup>
import { withBase } from 'vitepress';
</script>

# 给成员后台配置全局状态、语言和环境

接着[前两批练习](./index.md)，在同一个在线 Web 应用加入「成员后台诊断」。诊断页把全局角色、译文、接口前缀、路由和响应状态放在一起，便于核对各项设置实际在哪里生效。请求复用上一章的 `workshopMembersApi`，读取两条内嵌的虚构记录。 [准备成员样例接口](./api-and-data-sources.md)

## 1. 在应用设置登记全局状态

打开左侧**应用设置**。点击**应用状态「Pinia」**的代码字段，将默认模板替换为下方函数并确定。这样整个应用共享一个 `$store`，切换页面时可以读取相同的状态。

```js
() => ({
  state: () => ({
    demoRole: 'reader',
    lastRoute: '',
    lastFixtureStatus: null
  }),
  actions: {
    toggleDemoRole() {
      this.demoRole = this.demoRole === 'reader' ? 'editor' : 'reader';
    }
  }
})
```

![应用设置面板显示全局状态、Access、请求配置及路由守卫入口](../assets/designer-release/app-settings.webp)

![应用状态 Pinia 编辑器中配置演示角色、最近路由与样例响应状态](../assets/designer-release/pinia-config.webp)

这三个字段用于界面诊断。`demoRole` 用来观察全局状态变化。登录态、路由权限和真正的成员写入权限仍由相应的 Access 与服务端校验负责。取舍配置时可以按以下位置检查。

| 区域                             | 什么时候用                                                                              |
| -------------------------------- | --------------------------------------------------------------------------------------- |
| 应用全局 CSS、应用增强 JS        | 给项目共用样式，或在运行时初始化应用级扩展。单页样式可继续放页面的 CSS 面板。           |
| 应用状态 Pinia                   | 跨页面保留诊断状态或用户界面的偏好。当前页面的筛选草稿可放页面 ref。                    |
| 权限控制 Access                  | 依宿主的 Access、登录态及路由配置判断访问权限。宿主已提供 Access 时会优先使用宿主实例。 |
| 请求配置、请求拦截器、响应拦截器 | 设置默认基地址和超时，统一处理请求与响应。单个 API 的原始响应和参数仍可独立配置。       |
| 前置守卫、后置守卫               | 前置守卫决定是否继续导航，后置守卫适合记录已经完成的导航。                              |

## 2. 让响应和路由更新诊断状态

在**应用设置 → 响应拦截器**填入以下函数。只在 URL 为本例的内嵌 JSON 时记录状态码，函数最后继续返回响应对象。

```js
(res, app) => {
  const store = app.config.globalProperties.$store;
  if (store && String(res.config?.url || '').startsWith('data:application/json')) {
    store.lastFixtureStatus = res.status;
  }
  return res;
}
```

![应用设置中的响应拦截器读取样例请求的状态码并返回响应](../assets/designer-release/response-hook.webp)

在**后置守卫「afterEach」**填入以下函数。它只记录成功完成导航的路径。如果仅需记录导航日志，这类操作可直接放在后置守卫。

```js
(to, from, failure, app) => {
  const store = app.config.globalProperties.$store;
  if (!failure && store) {
    store.lastRoute = to.path;
  }
}
```

![后置守卫配置将成功导航的 to.path 写入 store](../assets/designer-release/route-hook.webp)

## 3. 新增中英文资源和环境变量

1. 打开**国际化资源 → 新增**。简体中文填「成员后台诊断」，English 填 `Member diagnostics`。两列都填完后点击**表格内的「标识」表头**，让当前行退出编辑状态。记录系统为该行生成的「标识」。
2. 点**国际化资源 → 设置**。本例将**默认语言**和**回退语言**都设为简体中文。默认语言控制首次显示，回退语言用于找不到当前语言译文时尝试另一种语言。
3. 打开**环境变量 → 新增**。名称填 `MEMBER_API_BASE`，「开发」填 `/members-demo`，「生产」填 `/api/members`。点击**表格内的「名称」表头**结束该行编辑。再打开面板确认两列仍有值。

![国际化表中同一个资源标识对应已保存的中文和英文文案](../assets/designer-release/i18n-resources.webp)

![国际化设置的默认语言和回退语言均选简体中文](../assets/designer-release/i18n-settings.webp)

![环境变量表中 MEMBER_API_BASE 对应开发和生产的两个示例前缀](../assets/designer-release/env-values.webp)

Provider 初始化时按当前运行环境，从每行读取「开发」或「生产」列，并以「名称」为键放进 `env`。这些值会随项目配置交给浏览器，适合存放接口前缀等公开设置。第二批的样例请求使用固定的内嵌地址。应用接入真实成员接口时，再把前缀用于 URL 或请求基地址。

## 4. 建立诊断页并核对开发预览

在**页面管理 → 新增**创建普通 Web 页面。名称填 `MemberDiagnostics`，标题填「成员后台诊断」，确认路由为 `/page/member-diagnostics`，打开**包含母版**。在新页面的**源码**视图粘贴 <a :href="withBase('/examples/designer-workshop/MemberDiagnostics.vue')" download>MemberDiagnostics.vue</a> 的全部内容，把 `heading()` 中 `this.$t(...)` 的示例标识改为你刚添加的「国际化资源」标识，保存并确认。

::: details 查看完整诊断页

<<< ../../public/examples/designer-workshop/MemberDiagnostics.vue

:::

打开设计器**预览**，然后依次验证以下动作。

| 在预览中操作     | 页面应看到                                                                                  |
| ---------------- | ------------------------------------------------------------------------------------------- |
| 打开诊断路由     | 标题是「成员后台诊断」，接口前缀是 `/members-demo`，最近路由是 `/page/member-diagnostics`。 |
| 点击 English     | 内容区域的标题变成 `Member diagnostics`。示例只绑定了内容标题，菜单名仍使用页面配置。       |
| 点击切换演示角色 | `reader` 变为 `editor`。                                                                    |
| 点击测试读取成员 | 样例响应状态显示 `200`，这来自上面配置的响应拦截器。                                        |

![在线预览使用中文标题、开发前缀和刚进入页面时的 reader 状态](../assets/designer-release/diagnostics-dev.webp)

![切换英文与演示角色后，仍使用开发前缀，并记录了成员请求的 200 响应](../assets/designer-release/diagnostics-en.webp)

如果标题直接显示资源标识，先回国际化表检查译文是否已经结束行编辑，再核对源码里的标识。接口前缀意外为空时，重新打开环境变量面板核对保存结果，确认是通过开发预览打开。生产列会在出码构建后的页面中复验。

继续用同一个诊断页做调试、恢复和交付。 [调试、恢复历史并交付成员后台](./debug-history-and-release.md)
