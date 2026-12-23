/** 仅追问原因或进度时，即使模型返回修改计划也不能继续执行。 */
export function isDiagnosticQuestion(text: string) {
  const question = text.trim();
  const cause =
    /失败|报错|错误|出错|没成功|没完成|未完成|没生效|不生效|中断/.test(
      question
    ) &&
    /为什么|为何|怎么|如何|原因|解释|分析|排查|诊断|哪里|哪一步/.test(question);
  const progress =
    /到哪(?:一?步|里|了)|(?:进度|进展|状态)(?:如何|怎样|怎么样|呢|[?？])|什么状态|执行完了吗|完成了吗/.test(
      question
    );
  if (!cause && !progress) return false;
  if (
    /不要(?:修改|执行|重试|改动)|只(?:需|要)?(?:解释|分析|说明|回答)/.test(
      question
    )
  ) {
    return true;
  }
  const action =
    /(?:^|并且?|然后|顺便|请|帮我|直接|[，。？！,?!\n])\s*(?:继续|重新|再|自动)?(?:修复|修好|修改|更新|创建|新建|删除|添加|重试|执行|生成|完成)(?!到哪|完了|了吗|失败|错误|进度|状态)/;
  return !action.test(question);
}

/**
 * 续跑意图识别（纯函数）
 * 判定用户输入是否为"继续执行上一轮没完成的计划"类表述。
 * 命中后前端将其映射为断点恢复/失败重试（resumeLastRound / retryLastRound），
 * 而非新建 Architect 规划轮——修复"继续执行"时模型因无断点上下文而从头重复执行的问题。
 */
export function isResumeIntent(text: string): boolean {
  const t = text.trim();
  if (!t || isDiagnosticQuestion(t)) return false;
  // 前缀必须是"继续/接着/恢复"
  if (!/^(继续|接着|恢复)/.test(t)) return false;
  // 必须携带续跑语义要素之一：
  // - 时间词（上一轮/上次/之前/刚才…）：明确指向已有轮次
  // - 完成类动词（完成/做完/执行完…，含"没/未"否定）：任务未完结
  // - 计划类名词（计划/任务/步骤/工作/进度…）：指向具体执行单元
  return (
    /(上一轮|上一|上次|之前|先前|刚才|上回)/.test(t) ||
    /(未|没)?(完成|做完|执行完)/.test(t) ||
    /(计划|任务|步骤|工作|进度|事项)/.test(t)
  );
}
