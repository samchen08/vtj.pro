# AI 集成架构

设计器中的 Agent 在当前项目上下文中规划和执行改动。前端负责会话编排、工具审批、内容应用与界面反馈。宿主通过 `OpenApi` 提供会话、流式补全、附件识别和记录接口。实际模型与服务配置由宿主提供。

先从[启用智能体](./setup-and-models.md)确认入口，再走一遍[成员管理实战](./member-management-with-agent.md)。希望自己接入服务时，从[可运行的宿主回放](./host-integration.md#local-lab)起步。

## 一轮任务的执行路径

<figure class="wiki-diagram">
  <div tabindex="0" aria-label="技术图解">
    <img src="../diagrams/agent-workflow.svg" alt="用户输入经 Architect 和 Editor，到工具审批与画布变更">
  </div>
  <figcaption>横向滑动查看完整图解</figcaption>
</figure>

1. **提交。** 新任务创建话题，后续对话在原有话题下创建消息。图片和 JSON 附件通过识别接口获得描述，描述可进入任务上下文。前端保留本轮显示所需的附件快照。
2. **规划。** Architect 可以直接回答，也可以生成包含步骤、风险和依赖的计划。需要查找真实页面或区块 ID 时可先请求一次只读预检，再根据查询结果生成计划。步骤引用上游结果时应声明直接依赖。
3. **执行。** Editor 按计划处理步骤，从模型的流式响应中解析工具请求、Vue 内容或补丁。工具由 Engine 的 `ToolRegistry` 登记，执行结果可作为后续步骤的上下文。
4. **应用。** 写入类操作按风险策略进入审批。Vue 内容或补丁经解析后，批准时由 `Engine.applyAI` 更新页面 DSL，并可根据运行反馈检查结果。Raw 模式的应用仍需发布当前文件。
5. **汇总。** 流程根据步骤结果生成摘要，保留可恢复的会话状态和执行轨迹。

## 审批、流式响应和恢复

| 场景 | 客户端行为 |
| --- | --- |
| 工具发起读写 | 根据工具声明或默认规则判断风险。手动模式等待用户选择，开启**替我审批**会通过待处理和后续审批。应用 Vue 或补丁属于写入操作。 |
| 接收 SSE | `useSSEStream` 调用 `chatCompletions`，分发增量文本、推理内容及用量，处理流完成、空闲超时和中止。 |
| 用户停止 | 取消本轮流程与流式请求，跟踪中的会话消息由 API 层尝试标记为已取消。 |
| 请求或步骤失败 | 支持按失败阶段重试提交、规划、步骤或摘要。存在可恢复断点时，可从已记录的状态继续。 |

## 排查入口

| 关注点 | 在 `packages/designer/src/` 中查看 |
| --- | --- |
| 组件装配及宿主契约 | `components/widgets/agent/index.vue`、`framework/openapi.ts` |
| 会话、附件与传输 | `useAgentApi.ts`、`useFileRecognition.ts`、`useSSEStream.ts` |
| 任务编排 | `useDualAgent.ts`、`useArchitectPlan.ts`、`useEditorStep.ts` |
| 应用变更 | `framework/engine.ts` 中的 `applyAI`，以及 Agent 的工具和审批实现 |

上表中 composable 文件位于 `components/widgets/agent/composables/`。Vue SFC 和 DSL 的转换规则见[代码生成与解析管道](../core/code-generation-and-parsing-pipeline.md)。平台整体设计见[AI 智能体白皮书](../../service/ai-agent-whitepaper.md)。

## 从输入理解后端如何组装上下文

图片与 JSON 先通过附件识别获得描述。页面引用和当前文件用于定位对象，查询工具的返回用于确认实际实体。VTJ.PRO 再按角色组织消息，将话题内的历史摘要、按平台选取的技能摘要和召回的项目记忆加入请求。参与请求的数据和项目文件都应符合宿主的权限约束。 [图片与设计稿](./image-and-design-metadata.md) · [项目记忆与技能](./context-and-memory.md)

## 对照界面定位执行失败

| 你看到什么 | 怎么继续 |
| --- | --- |
| 计划没有步骤，只返回文字 | 当前轮可能是澄清或只读回答。补充目标文件和预期结果，再请求一次具体变更。 |
| 停在审批，画布没有变化 | 展开执行步骤，查看待批准的动作。对未预期的文件或操作选择拒绝，可在下轮缩小修改范围。 |
| 生成了内容，应用失败 | 先看页面是否处于可写状态，再在对应步骤中查看解析、验证或应用错误。若有可重试的步骤，从该处继续。 |
| 中止后再打开对话 | 先核对已完成步骤和画布状态。界面提供继续入口且存在可恢复断点时，按断点继续。 |
| 画布改了，浏览器中的应用页没改 | 进入应用路由之前发布当前文件。Agent 编辑、画布预览和本地应用出码各有入口。 |

排查宿主接入时，用 `topicId` 对应话题，用 `chatId` 对应消息和流式补全，用 `traceId` 串起执行。 [分阶段排障与评测](./operations-and-eval.md)
