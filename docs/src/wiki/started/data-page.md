# 做一个会加载数据的页面

接着[第一个页面](./index.md)练习。目标是在 Web 项目中显示两条成员记录，按按钮重新加载，然后把同一页面发布为 Vue 文件。先用本地 JSON 走通流程，再换成业务接口。

<figure class="wiki-diagram">
  <div tabindex="0" aria-label="技术图解">
    <img src="../diagrams/data-flow.svg" alt="项目 API 经页面数据源和状态传递到组件">
  </div>
  <figcaption>横向滑动查看完整图解</figcaption>
</figure>

## 准备响应样例

在本地 Web 项目创建 `public/vtj-demo/members.json`。默认基路径是 `/`，启动项目后应可在同一个地址下打开 `/vtj-demo/members.json`。

```json
{
  "code": 0,
  "data": {
    "list": [
      { "id": 1, "name": "张三", "role": "设计" },
      { "id": 2, "name": "李四", "role": "开发" }
    ],
    "total": 2
  }
}
```

先在浏览器直接打开该地址确认 JSON 可访问。项目部署到子路径时，根据实际资源基路径调整 URL。

## 登记项目 API 和页面数据源

1. 在设计器的 **API管理** 面板新增 GET 接口。调用名称填写 `membersApi`，URL 填 `/vtj-demo/members.json`，保持 **原始响应** 开启。
2. 在当前页面的**页面设置 → 数据源**中新增一项，类型选 **API**，引用 `membersApi`。保存前把调用名称改为 `loadMembers`，备注可填写“读取成员”。
3. 在转换函数中填写 `(res) => res.data.data.list`。外层 `res.data` 是 Axios 响应的正文，里面的 `data` 来自 JSON 样例。
4. 保留测试用例中的 `() => this.runApi({})`，点击**运行测试用例**。应看到包含张三和李四的数组。

![页面的数据源编辑界面，包含 API 引用、转换函数与测试用例](../../assets/designer/11/4.png)

如果你已经关闭了**原始响应**，默认请求工具会返回正文里的业务 `data`，转换函数应改为 `(data) => data.list`。以测试用例显示的返回结构为准。

## 把响应绑定到组件

在 Composition 模式页面的设置中新增三个 ref，`rows` 初值为 `[]`，`loading` 初值为 `false`，`loadError` 初值为空字符串。再添加一个组件方法 `refreshMembers`。

```js
async function () {
  if (this.loading.value) return;
  this.loading.value = true;
  this.loadError.value = '';
  try {
    this.rows.value = await this.loadMembers();
  } catch (error) {
    this.loadError.value = error?.message || '成员加载失败，请重试';
  } finally {
    this.loading.value = false;
  }
}
```

1. 从物料中拖入 XGrid，配置两个字段列 `name` 和 `role`。字段名应和 JSON 的键一致。
2. 将 XGrid 的 `data` 属性绑定到 `this.rows.value`。使用绑定器的表达式模式。
3. 配置一个“加载成员”按钮，将点击绑定到 `refreshMembers`，把按钮的 `loading` 绑定到 `this.loading.value`。添加文本节点，内容绑定到 `this.loadError.value`。打开预览，点击按钮后表格应显示两行。
4. 发布当前文件，在应用的实际路由再点一次按钮。随后将练习接口的 URL 临时改为一个不存在的 JSON 路径，确认失败时按钮恢复可用并显示提示，已有表格数据仍然保留。把 URL 改回后可继续重试。
5. 需要打开页面时自动加载，可以把同一个方法接到挂载生命周期。刷新页面，检查请求只发出一次。

## 从本地样例换成真实 API

保持表格接收的数组结构，将项目 API 换成业务地址，并在数据源转换函数里对齐实际响应。先把正常响应、空列表和错误响应试一遍，再接入搜索与分页。

| 要验证的响应                   | 页面应该发生什么                                                                      |
| ------------------------------ | ------------------------------------------------------------------------------------- |
| `data.list` 有两条记录         | 表格显示两行。重复加载后仍是两行。                                                    |
| `data.list` 是空数组           | 表格显示空状态，上次的旧行被清除。                                                    |
| 网络断开、超时或 HTTP 请求失败 | 请求进入失败处理。页面退出加载状态，并给用户可重试的提示。                            |
| HTTP 成功但业务返回失败        | 检查 API 的**校验成功**及请求适配器的成功判定。需要页面识别的失败不能当成空列表处理。 |

### 用 XGrid 接管分页

上面的教程把数据存到 `rows`，适合一次取回的列表。分页表格可让 XGrid 通过 `loader` 管理加载结果。下面的 Vue 示例沿用两条本地成员数据，每页一条。可在 Web 工程中把它作为一个普通页面组件打开。

```vue
<script setup lang="ts">
  import { XGrid, type GridLoader } from '@vtj/ui';

  const members = [
    { id: 1, name: '张三', role: '设计' },
    { id: 2, name: '李四', role: '开发' }
  ];
  const columns = [
    { field: 'name', title: '姓名' },
    { field: 'role', title: '职责' }
  ];

  const loadPage: GridLoader = ({ page = 1, pageSize = 1 }) => {
    const start = (page - 1) * pageSize;
    return {
      list: members.slice(start, start + pageSize),
      total: members.length
    };
  };
</script>

<template>
  <XGrid
    pager
    :page-size="1"
    :page-sizes="[1, 2]"
    :columns="columns"
    :loader="loadPage" />
</template>
```

打开后首页应显示张三，点下一页后显示李四，总条数保持为 2。在设计器中可用同一思路，把 XGrid 设为分页模式，将 `loader` 绑定到返回 `{ list, total }` 的页面方法。

接上真实接口时，将 `state.page`、`state.pageSize` 及搜索条件映射成后端参数。若接口按 `offset` 分页，可用 `(page - 1) * pageSize` 转换。数据源转换函数应保留该页的 `list` 与全量匹配记录的 `total`。搜索条件变化后可调用表格的 `search()`，它会先把页码设为初始页，再发起加载。用 `loader` 驱动的表格继续由它接管加载，避免同时用另一个按钮方法改同一份表格数据。

| 症状                   | 检查入口                                                                  |
| ---------------------- | ------------------------------------------------------------------------- |
| 数据源测试就失败       | 在浏览器直接访问 URL，再检查项目 API 的地址、代理和请求配置。             |
| 测试返回对象，表格为空 | 确认转换函数返回数组，`rows` 实际被赋值，字段能对应到表头。               |
| 预览成功而应用初始为空 | 检查是否发布了当前文件，是否执行了加载方法，生产环境中 URL 是否仍可访问。 |

[项目 API 与页面上下文原理](../core/data-and-events.md) · [组件数据加载方式](../../ui/grid.md) · [成员管理完整实战](./member-management.md)
