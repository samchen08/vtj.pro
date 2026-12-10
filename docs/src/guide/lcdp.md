# 打造专属低代码平台

搭建自己的 VTJ 宿主时，可以先验证保存和预览，再接入编辑器与团队发布。每个阶段都用同一个页面核对文件 ID 和实际读取来源。

1. 在自己的 Vue 应用里挂载一个 DSL 区块，确认运行时、请求适配器和现有路由如何协作。 [Vue 项目集成](../wiki/started/integration-guide.md)
2. 用文件服务托管项目索引和 DSL。完成一轮保存、重启、独立预览和出码，验证保存失败时如何追溯已确认的版本。 [HTTP 文件服务练习](../wiki/dev/remote-file-service.md)
3. 在设计器扩展中接入同一份存储，补上宿主需要的身份、历史、物料和发布能力。 [Engine、Provider 与 Service](../wiki/core/engine-provider-and-service.md)
4. 如需智能体，先用固定响应验证会话、审批与流式回调，再接入自己的模型与持久化。 [智能体宿主接入](../wiki/ai/host-integration.md)

团队协作时，明确设计器的开发稿与访客可访问版本，分别验证两种入口。VTJ.PRO 平台的现有流程可用作对照。 [协作、发布与版本恢复](../wiki/dev/cloud-versions.md)
