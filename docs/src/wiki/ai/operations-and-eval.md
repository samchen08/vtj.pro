<script setup>
import { withBase } from 'vitepress';
</script>

# 智能体排障、恢复与评测

智能体一轮任务通常包含多个聊天记录和工具步骤。先找出最后一条完成记录，再决定重试哪一步。若已经写入页面，先保存当前差异，便于检查中断前哪些改动已生效。

## 从症状定位到失败阶段

| 阶段           | 现象                                  | 先核对的证据                                                                                                         |
| -------------- | ------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| 登录与提交     | 无法发送、提示额度用尽                | 登录态、配额、`postTopic` 或 `postChat` 的响应。话题尚未创建时先修复这一层。                                         |
| 附件识别       | 上传完成但识别失败                    | `recognitionFile` 的状态和返回，检查文件类型与后端多模态模型。替换为公开的最小样例再复现。                           |
| 规划           | 只看到文字回答，或计划校验失败        | 当前意图、文件引用、工具名、步骤依赖和参数。文字回答可以是合法结果，需要改页时补充具体目标与验收条件。               |
| 流式补全       | 有话题 ID，迟迟没有增量，或者返回 429 | `chatId` 对应的 SSE 请求及代理缓冲，检查模型状态与限流。设计器有流空闲超时，单次 HTTP 连接建立成功还需核对业务分片。 |
| 工具执行和审批 | 一直等待、拒绝后没有对应变更          | 展开对应步骤，查看写入是否待批、被拒绝或已执行。检查工具参数和实际目标。                                             |
| 应用与预览     | 代码已生成，画布未更新或预览报错      | 查看 Vue/补丁解析、编辑锁、`applyVue`/`applyDiff` 审批以及运行时验证结果。                                           |
| 出码           | 画布正确，应用路由仍显示旧版本        | 发布当前文件，核对生成的 Vue 文件和应用路由。部署后再验证构建产物及请求地址。                                        |

VTJ.PRO 工作台能从话题查聊天记录。`topicId` 指向话题，`chatId` 指向本轮中某条规划、执行或总结消息，`traceId` 串起本次运行的计划和步骤。后台 Trace 面板用于查看终态、耗时、Token、重试和错误。提交复现材料时记录目标页、这三个标识、阶段和错误状态，移除凭据及附件原文。

## 停止、恢复与回滚 {#recover}

点击**停止**会中止当前编排和流式请求，并结束待审批的操作。已经应用的页面改动仍在项目里。先看对话、DSL 或源文件差异，再选择下列动作。

| 断点或失败位置                   | 下一步                                                                                                       |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| 话题或本轮消息创建失败           | 修复登录或提交错误，使用本轮重试入口。                                                                       |
| Architect 有回复但未得到有效计划 | 重试规划，或缩小任务范围后新建一轮。                                                                         |
| 某一个步骤失败或在审批中停止     | 先确认该步骤有无副作用。步骤可重试时从该步骤重试。存在断点时点**恢复**，前端会依据已记录的步骤跳过已完成项。 |
| 变更完成，只有总结失败           | 重试总结，并在预览、DSL 和源码中验收当前结果。                                                               |
| 需要撤回已生效的变更             | 用页面历史、项目检查点或 Git 核对范围。恢复项目描述后，继续检查实际页面 DSL 和已生成的 Vue 文件。            |

练习时可在[本地回放](./host-integration.md#local-lab)的写入审批处点**停止**，检查“重置查询”尚未出现。保持当前浏览器会话，再用**恢复**继续验证。回放会话存于内存，真实宿主跨刷新恢复还依赖其历史消息和步骤记录。

![本地回放在写入审批处停止后显示已取消与恢复入口](../assets/agent/05-recover.png)

## 运行一次评测报告 {#eval}

以下命令在 **VTJ.PRO 平台源码仓库**根目录执行。<a :href="withBase('/examples/agent/eval-results.json')" download>下载评测结果样例</a>，示例将它保存为 `./eval-results.json`。命令读取内置用例 `modify-page-01` 和样例结果，生成 `report.json` 与 `junit.xml`。

```sh
node ./scripts/agent-eval.mjs \
  --case modify-page-01 \
  --results ./eval-results.json \
  --output ./temp/agent-eval-wiki
```

样例应得到 `1/1` 通过。再从结果的 `steps` 删除 `{"action":"refresh"}`，保留计划中的验证步骤，重跑后在 `report.json` 可看到 `required_tool:refresh` 失败。这个对照说明评测从已记录步骤取工具调用，计划写了“验证预览”还需要一步实际验证。样例报告检查的是评测逻辑，实际模型效果需要来自项目运行的 Trace 或执行器输出。

接入自己的执行器时，可用 `--command` 或环境变量 `VTJ_EVAL_COMMAND`，脚本把每个用例以 JSON 写到执行器的 stdin，并读取 stdout 的 JSON 结果。真实评测应记录实际步骤、页面断言、用量、耗时及终态。全量回归可加 `--gate`，有同版本基准时用 `--baseline` 比较；门禁阈值从 `_docs/evals/gate.json` 读取。普通报告完成后要查看通过数或 `report.json` 的断言状态，门禁失败则会设置非零退出码。

## 复查真实附件任务 {#layout-eval}

<a :href="withBase('/examples/agent/real-layout-eval.json')" download>下载成员布局真实运行记录</a>，保存为 `real-layout-eval.json`。该文件把本次的执行卡片和人工预览结果整理成一个独立用例，供同一评测脚本读取。

```sh
node ./scripts/agent-eval.mjs \
  --dataset ./real-layout-eval.json \
  --results ./real-layout-eval.json \
  --output ./temp/agent-eval-layout
```

本次得到 `1/1` 通过。评测检查实际执行的 `active` 和 `refresh`，并读取人工验收记录中的桌面、窄屏及查询断言。该样例只计算这次任务的功能结果，Token、耗时和线上门禁要用带完整指标的真实 Trace。 [附件原件与真实预览](./image-and-design-metadata.md)

### 用同一份记录验证功能门禁 {#layout-gate}

下面只修改一份结果副本，模拟**桌面和查询都通过，手机输入框没有换行**。保留原始用例、模型记录和步骤。门禁配置只看这个单用例的功能通过率。

```sh
vtj_eval_out=$(mktemp -d)
node - "$vtj_eval_out" <<'JS'
const fs = require('node:fs');
const dir = process.argv[2];
const record = JSON.parse(fs.readFileSync('./real-layout-eval.json', 'utf8'));
record.results[0].assertions.narrow_query_stack = false;
fs.writeFileSync(dir + '/failed-results.json', JSON.stringify(record));
fs.writeFileSync(dir + '/gate.json', JSON.stringify({ minSuccessRate: 100 }));
JS

node ./scripts/agent-eval.mjs \
  --dataset ./real-layout-eval.json --results ./real-layout-eval.json \
  --gate --config "$vtj_eval_out/gate.json" --output "$vtj_eval_out/pass"

node ./scripts/agent-eval.mjs \
  --dataset ./real-layout-eval.json --results "$vtj_eval_out/failed-results.json" \
  --gate --config "$vtj_eval_out/gate.json" --output "$vtj_eval_out/fail"
echo "门禁退出码 $?, 报告目录 $vtj_eval_out"
```

实际运行的原始记录为 `1/1`、退出码 `0`。对照记录为 `0/1`、退出码 `1`，`fail/report.json` 指出 `narrow_query_stack` 失败，`fail/junit.xml` 也有对应失败项。`refresh` 在两份记录里均通过，因为工具步骤记录了刷新。页面能刷新与窄屏布局符合要求是两条独立的验收条件。

[智能体架构](./index.md) · [项目记忆与召回](./context-and-memory.md)
