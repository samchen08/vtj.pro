<script setup>
import { withBase } from 'vitepress';
</script>

# OpenAPI 导入与接口变更

[成员管理实战](./member-management.md#canvas)逐个配置了接口。已有 OpenAPI 文档时，可以批量生成接口草稿。这个练习会导入同一份文件两次，分别检验调用名称、API ID 和页面数据源引用。

## 1. 导入接口草稿

启动成员管理的示例服务，下载 <a :href="withBase('/examples/member-management/members.openapi.json')" download>members.openapi.json</a>。在练习项目打开 **API 管理 → OpenAPI / Swagger**，选择 JSON 文件。在**导入 OpenAPI/Swagger API**表格中勾选备注为**演示登录**、**查询成员**、**查询成员详情**、**新建成员**和**编辑成员**的五行，检查后再点**确定导入**。

![本地设计器导入预览列出五个接口，详情和编辑路径中的成员 ID 显示为 :id](../assets/member-management/openapi-import-preview.png)

| 导入时能得到的配置 | 导入后还要检查的配置 |
| --- | --- |
| 从 `paths` 提取请求方法和路径，`{id}` 转成 `:id`。 | 检查服务地址。示例的 `servers` 提供了地址说明，当前导入器保存的是路径本身。 |
| 从方法和路径生成调用名称，`tags` 和 `summary` 分别进入分组、备注。 | 用调用名称与旧项目对照，尤其是再次导入时。 |
| 从对应操作的媒体类型识别表单、JSON 或文件请求。 | 在**请求配置**和**测试**中传真实的测试参数、请求头和请求体。 |
| 默认开启**原始响应**，关闭**校验成功**。 | 确认业务代码读的是 `response.data`。启用成功校验前先对齐服务端的响应契约。 |

导入后，在本地联调可把 `http://127.0.0.1:9530` 加到路径前面。也可通过 Vite 的开发代理保留 `/members-demo/…` 相对地址。生产采用同源部署或独立的接口域名时，先用真实部署地址验证路径和授权，再访问发布后的页面。开发代理的转发规则应在目标部署环境有对应配置。

## 2. 一次登录后验证读取和写入

1. 在演示登录接口的**测试**处提交 `{"account":"reader","password":"vtj-demo"}`，预期 HTTP `201`。从测试响应取本次演示会话的 token。
2. 测试查询接口，用 `Authorization: Bearer <演示 token>`，查询条件填 `keyword=研发`、`page=1`、`pageSize=3`。初始预期为 `response.data.total === 3`。
3. 查询详情或编辑时，给 `params.id` 传成员 ID。详情应返回成员对象。只读会话执行编辑时，预期 HTTP `403`。需要比较成功写入时，使用 [原教程的编辑员步骤](./member-management.md#_4-新建和编辑共用一个表单)。
4. 在区块设置创建一个引用“查询成员”的页面数据源，返回转换可用 `(response) => response.data.list`。在画布中将方法结果写入表格状态，然后在预览和发布后的应用分别检查。

## 3. 重导入前核对文件引用

当前仓库源码在导入时分配新 ID，同名 API 更新会合并入新记录。手写方法若按调用名称访问，仍可能正常。已经保存到区块 DSL 的 `dataSources.*.ref` 使用原来的 ID，需要检查是否已经失去对应的项目 API。

1. 导入前保存一次项目 DSL 或记录目标 API 的 `name`、`id` 和页面数据源中的 `ref`。
2. 在练习项目重新导入同名接口，再对照项目 JSON 和区块 JSON。当前实现可以观察到名称保持、ID 变化。
3. 在数据源面板重新选择目标接口并保存。回看 DSL，确认 `ref` 与项目 API 的新 ID 相同。存在多处引用时，逐个确认，并复验已发布页面。
4. 只需调整 URL 或请求配置时，可以编辑已有 API，并在保存后检查 ID 与引用。批量变更建议在练习副本试导入一轮。

已有代码复现使用 `ProjectModel.setApis` 更新同名接口，并用渲染器创建数据源。变更前数据源返回 7 条的总数，变更后名称调用仍成功，旧 ID 引用失败。

源码入口为 `packages/designer/src/components/hooks/useSwagger.ts`、`packages/core/src/models/project.ts` 的 `setApi` 和 `packages/renderer/src/render/block.ts` 的 `createDataSources`。 [数据、状态和事件](../core/data-and-events.md) · [部署与请求路径](../dev/deployment.md)
