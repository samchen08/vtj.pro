<script setup>
import { withBase } from 'vitepress';
</script>

# 成员管理实战：从零做到可部署

完成后，你会得到一页可查询和分页的成员列表、一个新建与编辑共用的表单，以及编辑员和只读账号。两条路线共用同一套示例 API。按第 2 节[导入 Vue 页面](#_2-在-vtj-设计器建立页面)，或在第 1 节启动 API 后[从空白画布搭建](#canvas)，练习组件物料、接口管理、状态绑定和事件配置。

完成源码导入路线后，可用同一页练习[智能体规划、审批与页面变更](../ai/member-management-with-agent.md)。

想继续搭建业务工程时，可复用本例接口做[多页面后台](./member-admin.md)，或者练习[从 OpenAPI 导入接口并验证重导入后的绑定](./api-import-and-environments.md)。

移动端可以沿用本例服务，分别在设计器中生成页面并验证查询、分页和编辑。 [在 H5 和 UniApp 做成员管理](../designer/mobile-member-management.md)

## 1. 准备 Web 项目与示例文件

准备 Node.js 24。从零练习时，在空目录中执行以下命令。脚手架询问项目名称时输入 `vtj-members-demo`。

```sh
npm create vtj@0.14.1 -- -t app
cd vtj-members-demo
npm install
```

已有运行在 `localhost:9527` 的 VTJ Web 项目时，进入该项目根目录即可。把下面两个文件保存到项目根目录。Vue 文件用于复制到设计器，Node 文件用于启动示例接口。

| 文件                                                                                                      | 作用                                                                   |
| --------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| <a :href="withBase('/examples/member-management/MemberManagement.vue')" download>MemberManagement.vue</a> | Vue 页面，包含搜索、翻页、新建、编辑与账号切换。                       |
| <a :href="withBase('/examples/member-management/members-server.mjs')" download>members-server.mjs</a>     | 零额外依赖的 Node 服务，提供数据、会话、写入校验和可选的静态文件服务。 |

```sh
# 终端一，启动示例 API
node members-server.mjs

# 终端二，启动 VTJ Web 项目
npm run dev -- --port 9527 --strictPort
```

API 监听 `127.0.0.1:9530`。开发时页面从 `9527` 调用该 API，服务允许本机 Web 项目的跨源请求。账号与数据是演示用的，存放在内存中，重启服务会重置数据与会话。

::: details 完整接口服务代码
<<< ../../public/examples/member-management/members-server.mjs{js}
:::

## 2. 在 VTJ 设计器建立页面

1. 在浏览器打开本地设计器 `http://localhost:9527/__vtj__/#/`，在**页面管理**点击 **+**。
2. 类型选**页面**。名称填 `MemberManagement`，标题填“成员管理”。此时表单中的路由应为 `/page/member-management`，点击**确定**。
3. 在页面列表选中“成员管理”，打开右上角的**源码**视图。把编辑器的内容完整替换为下载的 `MemberManagement.vue`，点击源码视图内的**保存**按钮并确认。
4. 切回**设计**。画布出现标题和两个登录按钮时，说明源码已解析成当前页面的 DSL。可以在 **DSL** 视图里看到页面节点、状态和方法。

![在页面管理里新建 MemberManagement 页面并核对路由](../assets/member-management/01-create-page.png)

![在成员管理的源码视图查看并保存导入的 Vue 源码](../assets/member-management/02-source-import.png)

::: details 完整 Vue 页面代码
<<< ../../public/examples/member-management/MemberManagement.vue
:::

从源码视图保存后，VTJ 会根据 DSL 重新组织 Vue 代码。返回源码视图时，代码的变量组织、格式或运行时导入可能与下载文件不同。下一步以实际行为为验收依据。

## 3. 跑通查询与分页

在设计器顶部点击**预览**，点**以编辑员登录**。默认有 7 名成员，每页 3 名。

1. 点击**下一页**，确认列表换了内容，页脚转为第 2 页，总数仍为 7。
2. 输入“研发”并点**查询**，当前页回到第 1 页，结果应包含赵辰、李然和顾言。
3. 输入一个不存在的名字，确认出现“没有匹配成员”。清空搜索框并查询，可回到全量列表。

![成员管理的查询条件、列表和分页位置](../assets/member-management/03-query-page.png)

| 状态           | 在代码里怎样落地                                                                    |
| -------------- | ----------------------------------------------------------------------------------- |
| 搜索框内的文本 | `keyword` 保存编辑中的值，点击查询时才写入 `appliedKeyword`。                       |
| 当前页与总数   | 接口对匹配数据分页，返回 `{ list, total, page }`。其中 `total` 是筛选后的全量总数。 |
| 翻页与筛选     | 翻页沿用已应用的条件。新查询从第 1 页开始。                                         |
| 等待与失败     | `busy` 控制重复操作。失败时状态区显示接口提示，用户可以重试。                       |

在浏览器 Network 中可观察请求 `GET /members-demo/members?keyword=...&page=...&pageSize=3`。先看返回的 `list` 和 `total`，再检查画布或页面中的表格。

## 4. 新建和编辑共用一个表单

1. 点**新建成员**，输入姓名“方晴”、部门“运营”和邮箱 `fang@example.test`，点**保存成员**。应出现“成员已新建”，总数变为 8，新成员排在第一页顶部。
2. 在方晴所在行点**编辑**，把部门改为“研发”。保存后列表应显示更新后的部门，总数仍为 8。
3. 再尝试录入一个已有邮箱。服务返回 `409`，页面保留表单并提示“该邮箱已存在”，便于修改后重试。

![编辑方晴的部门，使用与新建相同的成员表单](../assets/member-management/04-edit-form.png)

新建时 `editingId` 为 0，保存调用 `POST /members-demo/members`；编辑时携带该行的 ID，调用 `PATCH /members-demo/members/:id`。服务端在两种写入中都检查字段及邮箱是否重复。新建后清空搜索条件并回到第一页，编辑后刷新当前页。

## 5. 验证服务端权限

切到**以只读账号登录**。当前身份显示“只读”，你仍可查询和翻页，列表上没有新建或编辑入口。

![只读账号可看到成员和分页，写入入口已隐藏](../assets/member-management/05-readonly.png)

前端入口由接口返回的身份决定，写入权限由服务端依据会话判断。使用下面的 Node 脚本直接请求同一个演示 API，可以在不修改数据的情况下验证授权边界。

```sh
node --input-type=module <<'JS'
import assert from 'node:assert/strict';

const api = 'http://127.0.0.1:9530/members-demo';
assert.equal((await fetch(api + '/members')).status, 401);

const login = await fetch(api + '/session', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ account: 'reader', password: 'vtj-demo' })
});
assert.equal(login.status, 201);
const { token } = await login.json();
const headers = {
  Authorization: 'Bearer ' + token,
  'Content-Type': 'application/json'
};

assert.equal((await fetch(api + '/members', { headers })).status, 200);
for (const [method, path] of [['POST', '/members'], ['PATCH', '/members/1']]) {
  const response = await fetch(api + path, {
    method,
    headers,
    body: JSON.stringify({
      name: '方晴', department: '研发', email: 'fang@example.test'
    })
  });
  assert.equal(response.status, 403);
  console.log(method, path, response.status);
}
JS
```

无会话时列表请求返回 `401`。有只读会话时，查询成功，两个写入请求均返回 `403`。演示账号可公开体验两种身份。实际应用需要替换成真实身份认证、会话过期策略和业务权限。 [应用权限接入](../package/application-services.md)

## 6. 发布文件、构建并以同源方式运行

回到设计器，确认当前选中的是“成员管理”。打开顶部 **发布** 下拉菜单，选择**发布文件**。在项目中查到 `src/views/member-management.vue` 后，先从开发应用地址 `http://localhost:9527/#/page/member-management` 重复一次查询。

![在本地设计器选择发布文件，将当前页面写入 Vue 项目](../assets/member-management/06-publish.png)

接着回到项目根目录：

```sh
npm run build:prod

# 在启动 API 的终端按 Ctrl+C 停止刚才的示例服务，再用同一份服务启动构建产物
node members-server.mjs --dist dist
```

在浏览器打开 [构建后的成员管理](http://127.0.0.1:9530/#/page/member-management)。现在 HTML、静态资源与 `/members-demo` 请求都来自 9530。同源运行时无需开发时的跨源配置。由于重启了演示服务，要重新选择账号，列表也会回到最初的 7 名成员。

![构建后直接打开成员管理路由，确认页面和接口在同一个服务上运行](../assets/member-management/07-deployed.png)

实际部署时，将 `dist/` 放到静态托管，把 API 路径交给业务服务或反向代理。用未登录、只读、编辑员三种会话再走一遍列表和写入。 [发布与部署](../dev/deployment.md)

## 从空白画布搭建成员管理 {#canvas}

第一次用在线设计器时，可以先跟着[设计器操作手册](../designer/index.md)搭出成员后台的页面、筛选栏和表格，再回来接入查询与表单事件。

这一节从一个独立页面开始。保持第 1 节的 Web 项目和 `members-server.mjs` 运行，打开设计器。若刚练过源码路线，可重启示例 API，让数据回到初始 7 条。

### 1. 从组件库放入表格

在**页面管理 → 新增**中选择**页面**，名称填 `MemberManagementVisual`，标题填“成员管理（画布）”，路由为 `/page/member-management-visual`。打开左侧**组件库**，搜索 `ElTable`，拖入空白画布。它会附带三列表头和示例数据。

![在空白画布中拖入组件库的 ElTable 表格](../assets/member-management/visual/01-drag-table.png)

打开左侧**大纲树**，依次选中三个 `ElTableColumn`，在右侧**属性**中把 `label` 和 `prop` 改为 `姓名 / name`、`部门 / department`、`邮箱 / email`。在表格上设 `rowKey` 为 `id`、`emptyText` 为“暂无匹配成员”。第 4 步绑定 `data` 时会替换物料自带的示例行。

### 2. 在 API 管理登记四个接口

点击左侧 **API管理 → 新增**。在**基础信息**填写下表。“备注说明”是必填项，可使用第一列的中文说明。URL 由 `http://127.0.0.1:9530/members-demo` 加上表中的路径组成。

| 备注说明     | 接口名称              | 请求类型 | 路径           | 发送数据类型 |
| ------------ | --------------------- | -------- | -------------- | ------------ |
| 查询成员     | `visualMemberList`    | GET      | `/members`     | 表单         |
| 成员演示登录 | `visualMemberSession` | POST     | `/session`     | JSON         |
| 新建成员     | `visualMemberCreate`  | POST     | `/members`     | JSON         |
| 编辑成员     | `visualMemberUpdate`  | PATCH    | `/members/:id` | JSON         |

![在 API 管理填写查询成员的 GET 方法、调用名称及本地接口 URL](../assets/member-management/visual/02-api-list.png)

在**请求配置**中，四个接口都开启**原始响应**，关闭**校验成功**、**注入请求头**和**开启代理**，再保存。可关闭全局**加载提示**和**失败提示**，由页面状态显示请求进度及错误。下面的页面方法读取 `response.data`，并在登录后为查询和写入传入 `Authorization`。本例 GET 使用“表单”，请求工具会把 `keyword`、`page`、`pageSize` 放入 URL 查询字符串。PATCH 使用 `params.id` 填充 URL 的 `:id`，表单对象作为 JSON 请求体。

![编辑成员接口的请求配置，保留原始响应并以 JSON 发送数据](../assets/member-management/visual/03-api-json.png)

### 3. 创建页面状态与组件方法

点击顶部**页面设置 → 设置**，在**状态数据**点 **+**，名称填 `members`，初始值贴入下方表达式。保留对象外层的圆括号。粘贴后点一下编辑器外，再点**确定**。

```js
({
  token: '',
  role: '',
  busy: false,
  feedback: '',
  keyword: '',
  appliedKeyword: '',
  rows: [],
  page: 1,
  total: 0,
  editId: 0,
  formOpen: false,
  draft: { name: '', department: '', email: '' }
});
```

![在页面设置新增 members 状态数据，包含列表、页码与同一份表单草稿](../assets/member-management/visual/05-state.png)

接着在同一面板的**组件方法**点 **+**，名称填 `memberAction`，把默认函数完整替换为下面的函数。`this.state.members` 读取页面的响应式状态，`this.$apis` 按接口名称调用项目 API。查询从第 1 页开始，翻页沿用上一次提交的关键字。编辑时先复制行字段到 `draft`，取消编辑即可丢弃草稿。保存根据 `editId` 决定调用 POST 还是 PATCH。

::: details 复制完整 memberAction 函数
<<< ../../public/examples/member-management/member-action.js
:::

### 4. 把状态绑定到物料属性

继续从**组件库**拖入下列物料。先放外层 `XContainer`，再通过**大纲树**把已有表格移入该容器。用 `XContainer` 给同一行的控件分组，打开**子组件间隔**，组内控件较多时将 `wrap` 设为 `wrap`。先把表单组的三个输入框及按钮配置好，再设置 `v-if`。随后可在**大纲树**选中未显示的表单或按钮继续编辑。

```text
XContainer（外层，排版方向 column）
├─ XContainer（标题、账号提示、编辑员登录、只读登录）
├─ XContainer（搜索框、查询、新建成员）
├─ ElText（保存或出错提示）
├─ XContainer（姓名、部门、邮箱、保存成员、取消）
├─ ElTable（姓名、部门、邮箱三列）
└─ ElPagination
```

标题和提示用 `ElText`，输入框用 `ElInput`，操作用 `ElButton`。选中组件后，在**属性**中点相应属性旁的**绑定变量**图标，将表达式写进**绑定内容**。按钮文字和输入框的 `placeholder` 可直接填普通文本。

| 组件                                     | 属性或指令                                | 要填的值                                                                                                 |
| ---------------------------------------- | ----------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| 搜索 `ElInput`                           | **指令 → 双向绑定 → v-model: modelValue** | `this.state.members.keyword`                                                                             |
| 姓名、部门、邮箱 `ElInput`               | **指令 → 双向绑定 → v-model: modelValue** | `this.state.members.draft.name`、`this.state.members.draft.department`、`this.state.members.draft.email` |
| `ElTable`                                | `data`                                    | `this.state.members.rows`                                                                                |
| `ElPagination`                           | `currentPage`、`total`                    | `this.state.members.page`、`this.state.members.total`                                                    |
| `ElPagination`                           | `pageSize`、`layout`                      | 数字 `3`，文本 `total, prev, pager, next`                                                                |
| 查询按钮                                 | `disabled`                                | `!this.state.members.role \|\| this.state.members.busy`                                                  |
| 登录、新建、保存、取消、输入框、翻页控件 | `disabled`                                | `this.state.members.busy`                                                                                |
| 新建按钮                                 | **指令 → v-if**                           | `this.state.members.role === 'editor'`                                                                   |
| 表单容器                                 | **指令 → v-if**                           | `this.state.members.formOpen`                                                                            |
| 表单标题 `ElText`                        | **通用属性 → 文本**                       | `this.state.members.editId ? '编辑成员' : '新建成员'`                                                    |
| 反馈 `ElText`                            | **通用属性 → 文本**                       | `this.state.members.feedback`                                                                            |

可把账号提示的**文本**绑定为 `({ editor: '当前身份：编辑员', reader: '当前身份：只读' })[this.state.members.role]`，再加一个 `|| '请先选择账号'` 作为初始提示。部门输入框需要填写“设计”“研发”或“运营”。

![在搜索输入框的指令面板设置 v-model: modelValue，输入内容写入 members.keyword](../assets/member-management/visual/07-input-model.png)

![在 ElTable 的 data 属性中用表达式绑定 members.rows](../assets/member-management/visual/08-grid-binding.png)

### 5. 连接组件事件

选中组件，切换右侧**事件**，点击对应的事件名，在**事件处理函数**中填入完整的箭头函数。输入框的双向绑定会自动写回状态。分页的 `currentPage` 显示接口确认过的页码，用户选页时由 `current-change` 发起查询，收到响应后才更新页码。

| 组件           | 事件             | 处理函数                                     |
| -------------- | ---------------- | -------------------------------------------- |
| 编辑员登录     | `click`          | `() => this.memberAction('login', 'editor')` |
| 只读登录       | `click`          | `() => this.memberAction('login', 'reader')` |
| 查询           | `click`          | `() => this.memberAction('query')`           |
| `ElPagination` | `current-change` | `(page) => this.memberAction('page', page)`  |
| 新建成员       | `click`          | `() => this.memberAction('new')`             |
| `ElTable`      | `row-click`      | `(row) => this.memberAction('edit', row)`    |
| 保存成员       | `click`          | `() => this.memberAction('save')`            |
| 取消           | `click`          | `() => this.memberAction('cancel')`          |

![把查询按钮的 click 事件绑定到 memberAction 的 query 分支](../assets/member-management/visual/09-query-event.png)

![分页组件的 current-change 事件将新页码传入 memberAction](../assets/member-management/visual/10-page-event.png)

### 6. 在预览中逐项验收

点击顶部**预览**并以编辑员登录。先翻到第 2 页，应该看到“陈晓”。在搜索框输入“研发”后点击**查询**，列表应回到第 1 页，显示 3 名成员。

![通过画布搭建的页面以编辑员登录后，可查询、翻页和新建成员](../assets/member-management/visual/11-preview.png)

清空搜索条件并再次查询。点击**新建成员**，填写“方晴 / 运营 / `fang@example.test`”，保存后总数应变为 8。点击方晴所在的表格行，确认三个字段正确回填。把部门改成“研发”并保存，总数保持 8。重复邮箱应保留表单并显示错误。切到只读账号后，确认还能查询，且点击表格行不会打开编辑区。[权限验证脚本](#_5-验证服务端权限)可直接复用。

![从表格点击方晴所在行后，共用表单回填，部门由运营改为研发](../assets/member-management/visual/12-edit.png)

![只读账号查询研发成员，列表显示刚更新的方晴，且页面没有新建入口](../assets/member-management/visual/13-reader.png)

继续出码时，选中本节的页面并点击**发布文件**，生成 `src/views/member-management-visual.vue`。跟着[同源部署步骤](#_6-发布文件、构建并以同源方式运行)构建前，把四个 API 的 URL 改成 `/members-demo/...` 的同源地址。启动 `node members-server.mjs --dist dist` 后，打开 `http://127.0.0.1:9530/#/page/member-management-visual` 验证。

| 现象                                     | 从哪里查                                                                                 |
| ---------------------------------------- | ---------------------------------------------------------------------------------------- |
| 仍然显示表格默认的 Tom                   | 检查绑定的是 `ElTable.data`，确认 `members.rows` 有返回数据。                            |
| 查到了数据但分页不动                     | 同时核对 `total`、`currentPage` 和 `current-change`，确认 GET 请求的 `page` 发生了变化。 |
| 输入时能看到字符，但查询或保存没有拿到值 | 核对输入框的双向绑定是否指向方法读取的同一个状态字段。                                   |
| 保存收到 400、403 或 409                 | 依次核对 JSON 请求体和部门值、账号权限、邮箱是否重复。                                   |

## 找不到结果时先检查什么

| 现象                           | 检查顺序                                                                             |
| ------------------------------ | ------------------------------------------------------------------------------------ |
| 登录后没有成员                 | 两个终端是否都保持运行，Network 中 `session` 与 `members` 请求的端口与状态是否正确。 |
| 源码贴进去了，设计视图没有更新 | 是否点了源码视图的保存并确认，源码是否完整包含模板、脚本和样式。                     |
| 预览正常，应用路由显示空白     | 查看当前文件是否已发布，以及生成的 `src/views/member-management.vue` 是否存在。      |
| 只读账号没有写按钮             | 可以执行第 5 节的脚本确认 API 同样限制写入。                                         |
| 构建后仍请求开发地址           | 确认打开 9530 的应用地址、服务以 `--dist dist` 运行，并加载了本次生成的静态资源。    |
