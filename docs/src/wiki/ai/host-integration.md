<script setup>
import { withBase } from 'vitepress';
</script>

# 接入智能体宿主与自定义工具

设计器通过 `EngineOptions.openApi` 调用宿主。已在 VTJ.PRO 平台使用智能体时，平台已提供这层适配。直接嵌入 `Engine` 或自行托管服务时，可先用本地回放确认 UI 和服务契约，再替换为真实持久化、认证和模型流。

## 运行不需要模型的本地演练 {#local-lab}

在一个独立的 Web 练习项目中使用下面的文件。先按[成员管理实战](../started/member-management.md)创建并导入原始 `MemberManagement` 页面，保持开发服务和示例 API 在 `9527`、`9530` 运行。

1. 在 Web 项目根目录新建 `agent-demo/`，将 <a :href="withBase('/examples/agent/agent-demo-extension.js')" download>agent-demo-extension.js</a> 和 <a :href="withBase('/examples/member-management/MemberManagement.vue')" download>原始 MemberManagement.vue</a> 放进去。
2. 在现有 `vite.config.ts` 中给 `createDevTools` 传入 `extensionDir: './agent-demo'`，保留其他配置及当前项目使用的导入路径。现有 `plugins` 项的写法如下。

```ts
plugins: [createDevTools({ extensionDir: './agent-demo' })];
```

3. 将以下 `vtj` 配置合并到 `package.json`。项目若已安装其他扩展，另开一个练习项目装这个样例，以免替换其扩展配置。

```json
{
  "vtj": {
    "extension": {
      "urls": ["@vtj/extension/agent-demo-extension.js"],
      "library": "VtjAgentDemo"
    }
  }
}
```

4. 重启开发服务并刷新设计器。打开**智能体**并选择“本地模拟”，发送“读取成员接口约定”，应收到关于 `keyword`、`page` 和 `pageSize` 的说明。按[AI 成员管理实战](./member-management-with-agent.md)在原始页面再发一轮“重置查询”任务，检查 `applyVue` 审批、页面变化和预览。需要试停止时可在等待写入审批时点**停止**。

本地适配器用独立的浏览器状态、模拟凭据和内存会话。回复、附件描述和写入候选均来自固定回放。重载后对话记录会清空，已经保存的页面变更仍可见。练习结束后从练习工程移除这段扩展配置，换回实际宿主的适配器。

如果端口 `9527` 已被其他项目占用，可在当前练习项目的 `proxy.config.ts` 中加入 `'/members-demo': { target: 'http://127.0.0.1:9530' }`，然后用 `npm run dev -- --port 9528 --strictPort` 启动。原始成员页在这个端口使用相对 API 地址，由 Vite 代理转发。

::: details 查看完整回放扩展
<<< ../../public/examples/agent/agent-demo-extension.js
:::

## 实现适配器的哪些部分

直接创建 `Engine` 时传入 `openApi` 和 `access`。通过设计器扩展接入时，扩展工厂也可以返回这两个选项。`OpenApi` 声明为可选的方法在内置设计器中可能回退到远程 API。独立宿主应逐项验证启用的流程，特别是登录、历史列表及配额提示。

| 流程         | 宿主入口                                                                                     | 返回与验证                                                                                                                                      |
| ------------ | -------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| 登录与初始化 | `Access`、`isLogined`、`getDictOptions`、`getSettings`                                       | 提供当前会话，加载可选模型与平台设置。                                                                                                          |
| 创建与续聊   | `postTopic`、`postChat`                                                                      | `postTopic` 返回 `{ topic, chat }`，次轮用 `topicId` 新建 `chat`。稳定的 ID 供流式请求与历史关联。                                              |
| 推送增量     | `chatCompletions(topicId, chatId, onChunk, onError)`                                         | 通过 `choices[0].delta.content` 发送文本。推理内容和用量可独立传递。完成调用 `onChunk(null, true)`，出错调用 `onError(error)`，并返回停止函数。 |
| 持久化及取消 | `saveChat`、`updateTopic`、`saveTrace`、`getTopics`、`getChats`、`removeTopic`、`cancelChat` | 保存会话与执行状态，重开对话能回放完成状态。取消时中止传输并同步该条消息。                                                                      |
| 附件与技能   | `recognitionFile`、`getSkills`、`getHotTopics`                                               | 识别响应提供标题和描述，技能按平台与编码读取。热门需求可返回空数组。                                                                            |

多数业务请求使用 `{ code, success, message?, data }` 包装。接入真正的 SSE 时，宿主负责缓冲跨网络分片的 `data:` 行，解析后再调用回调。设计器的 `useSSEStream` 负责累计增量、空闲超时和连接中止。可以先用包含中文的分片、仅 usage 的最后一帧、主动取消和异常结束验证传输。

在 VTJ 仓库可对照 `packages/designer/src/framework/openapi.ts` 和 `components/hooks/useOpenApi.ts`。VTJ.PRO 的 `frontend/src/extension/openApi.ts` 是平台适配，后端补全入口位于 `backend/src/business/open/open.controller.ts`。

## 注册一个无参只读工具

在能访问 `engine` 的宿主初始化处注册。源码中的扩展 `install` 回调可收到第二个参数 `engine`。如果由宿主直接创建引擎，也可在 `engine.ready` 中注册。一个可跑的处理函数如下。

```js
engine.toolRegistry.register({
  name: 'getMemberDemoContract',
  description: '返回成员演示服务的列表接口和查询参数',
  parameters: [],
  handler: async () => ({
    method: 'GET',
    path: '/members-demo/members',
    query: ['keyword', 'page', 'pageSize']
  })
});

console.log(await engine.toolRegistry.execute('getMemberDemoContract', []));
```

使用模型时，可以要求“调用 `getMemberDemoContract` 后介绍接口约定”。检查工具运行记录是否出现真实返回值，模型文字里提到工具名不足以证明调用发生。新增写入工具时显式声明 `risk: 'write'`，删除类使用 `risk: 'destructive'`。Handler 应自行验证目标和权限，审批和后端授权分别在各自边界执行。注册器会检查参数，工具名和参数定义也会进入模型上下文。

[设计器扩展的加载方式](../dev/plugin-system.md) · [按阶段排查宿主错误](./operations-and-eval.md)
