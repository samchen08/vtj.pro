<script setup>
import { withBase } from 'vitepress';
</script>

# 把 API 与页面数据源接进列表

接着[成员交互练习](./state-and-events.md)，保留搜索和循环，将 `rows` 切换到页面数据源的返回值。用在线设计器分别验证项目 API 的响应、数据源转换，以及预览里的加载、成功、空结果、异常和重试。

练习用 `data:` 地址让浏览器直接读取内嵌的两条虚构记录，方便在线复现。完整正文可下载 <a :href="withBase('/examples/designer-workshop/members.json')" download>members.json</a> 查看。业务环境可将它换成有读取权限的 HTTP 接口。需要本地练习查询、分页、写入与权限时，使用[成员管理实战里的示例服务](../started/member-management.md)。

## 1. 在 API 管理验证原始响应

打开左侧**API管理 → 新增**，请求类型选 **GET**，接口名称填 `workshopMembersApi`，备注说明填「成员列表练习」，接口 URL 粘贴下面一整行。

```text
data:application/json;charset=utf-8;base64,eyJjb2RlIjowLCJkYXRhIjp7Imxpc3QiOlt7ImlkIjo3LCJuYW1lIjoi5pa55pm0IiwiZGVwYXJ0bWVudCI6Iui/kOiQpSJ9LHsiaWQiOjgsIm5hbWUiOiLmnY7nhLYiLCJkZXBhcnRtZW50Ijoi56CU5Y+RIn1dLCJ0b3RhbCI6Mn19
```

在**请求配置**开启**原始响应**，关闭**校验成功、开启代理、注入请求头、加载提示、失败提示**。预览内会由页面方法显示加载与失败状态。进入**接口测试**，运行默认的 `() => this.runApi({})`，看到外层响应的 `status: 200`，正文 `data` 中包含方晴、李然与 `total: 2`。关闭结果，返回**基础信息**保存接口。

![项目 API 的请求配置开启原始响应，关闭自动提示和代理](../assets/designer-interactions/api-settings.webp)

![在线接口测试的原始响应内有方晴、李然和 total 2](../assets/designer-interactions/api-response.webp)

## 2. 在页面数据源统一输出结构

在「成员交互练习」打开**页面设置 → 数据源 → 请求方法 → 新增**。数据类型选 **API**，引用「成员列表练习 [workshopMembersApi]」。选择后调用名称会自动填上接口名，把它改成 `loadWorkshopMembers`。备注可保留默认。转换函数填：

```js
(res) => {
  const payload = res.data;
  if (payload?.code !== 0 || !Array.isArray(payload?.data?.list)) {
    throw new Error('返回的成员列表格式有误');
  }
  return payload.data;
}
```

点击**运行测试用例**。结果现在只包含 `{ list, total }`，应有两条记录。关闭结果，点**确定**。页面方法可以用 `this.loadWorkshopMembers()` 得到转换后的对象。真实 GET 接口可在测试用例传 `{ keyword: '研发', page: 2, pageSize: 10 }`，再核对接口实际读取的参数。内嵌地址只用于固定响应，分页参数在第 5 节的模拟数据中验证。

![页面数据源引用 workshopMembersApi，转换函数规范成 list 和 total](../assets/designer-interactions/data-source.webp)

![数据源测试结果保留两条成员记录和 total 字段，已去除响应外壳](../assets/designer-interactions/source-result.webp)

## 3. 让页面响应成功、空结果和错误

在**页面设置 → 设置**新增两个 **响应式: ref**。`busy` 初值填 `false`，`loadNote` 初值填 `'尚未刷新数据'`。再在**组件方法**新增 `reloadMembers`，把下方完整函数贴入编辑器。

::: details 复制 reloadMembers 处理函数

<<< ../../public/examples/designer-workshop/reload-members.js

:::

函数用 `busy` 阻止并发点击。成功才替换 `rows`，空数组会清掉旧行，失败则保留已有记录。`finally` 统一恢复按钮。演练特意留了短暂延时，以便看到加载状态。

到大纲树选中交互页的 `main`，用**添加**放入一个 `div`，给它 `class = member-actions` 复用上一章的布局。选中该容器，添加三个 `ElButton` 和一个 `ElText`，按下表设置。按钮名字填**属性 → 通用属性 → 文本**，事件选**事件 → 组件事件 → click**。表里用到的动态属性都在属性旁点击**绑定变量**填写。

| 控件                 | 事件或属性      | 填写值                                |
| -------------------- | --------------- | ------------------------------------- |
| 刷新成员             | `click`         | `() => this.reloadMembers()`          |
| 刷新成员             | `loading`       | `this.busy.value`                     |
| 演练空结果           | `click`         | `() => this.reloadMembers('empty')`   |
| 演练失败             | `click`         | `() => this.reloadMembers('failure')` |
| 演练空结果、演练失败 | `disabled`      | `this.busy.value`                     |
| `ElText`             | 通用属性 → 文本 | `this.loadNote.value`                 |

## 4. 在同一次预览中做四次验收

1. 点击**刷新成员**，看到加载提示，随后列表变成方晴和李然两条。
2. 点击**演练失败**，示例返回业务错误。原来的两条记录保留，页面提示可重试，按钮恢复可用。
3. 再点**刷新成员**，页面恢复「已加载 2 名成员」。
4. 点击**演练空结果**，页面变为「暂无匹配成员」与「已加载 0 名成员」。成功的空列表会覆盖旧数据。

![刷新的异步过程中按钮显示加载，另外两个演练按钮被禁用](../assets/designer-interactions/request-loading.webp)

![返回异常响应后，页面提示可重试并保留已加载的两条成员记录](../assets/designer-interactions/request-failure.webp)

![同一次预览中点击刷新重试成功，页面恢复两条成员和成功提示](../assets/designer-interactions/request-retry.webp)

![空列表响应测试通过，之前的表格被替换为暂无匹配成员](../assets/designer-interactions/request-empty.webp)

在线实测中，接口测试通过，但预览中的首次请求曾返回 404。在线运行时带默认请求基地址，演练函数在单次调用中为 `data:` 显式传入 `baseURL: ''`。每一种场景都传入对应的 URL，让重试回到正常响应。接真实接口时，可把请求改为 `this.loadWorkshopMembers({ keyword, page, pageSize })`，移除演练 URL、延时和故障按钮。表格采集 `list`，分页条使用服务端返回的 `total`。

### 试试进页自动刷新

在**页面设置 → 设置 → 生命周期**新增 `onMounted`，函数填 `() => this.reloadMembers()`。重新打开预览，不点击按钮也会看到「正在加载成员…」，随后显示两条记录。本例主线保留手动刷新，练习完可移除这一项。

![页面生命周期选择 onMounted，函数调用 reloadMembers](../assets/designer-interactions/mounted-load.webp)

## 5. 接口未就绪时试用页面模拟数据

仍在**数据源 → 请求方法 → 新增**。数据类型选**模拟数据**，调用名称填 `mockWorkshopMembers`，备注填「成员分页模拟」。Mock 模版填下方函数。

```js
({ page = 1, pageSize = 1 } = {}) => {
  const rows = [
    { id: 7, name: '方晴', department: '运营' },
    { id: 8, name: '李然', department: '研发' }
  ];
  const start = (page - 1) * pageSize;
  return { list: rows.slice(start, start + pageSize), total: rows.length };
}
```

测试用例填 `() => this.runApi({ page: 2, pageSize: 1 })` 并运行。只返回李然，`total` 仍为 2。Mock 与真实数据源可以并存，页面方法选其中一个调用。切换时沿用 `{ list, total }`，表格和分页的绑定可以复用。

![页面模拟数据用第 2 页、每页 1 条的参数测试，返回李然与总数 2](../assets/designer-interactions/mock-result.webp)

继续把成员表单变成可在不同页面使用的组件。 [把成员表单做成可复用区块](./blocks-templates-and-deps.md)
