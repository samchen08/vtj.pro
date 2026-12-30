/**
 * Architect 规划执行
 * 调用 Architect → 解析计划 → 保存 → 分流（直接回复 or Editor 执行）→ 总结
 */
import type {
  PlanResult,
  StepRecord,
  EditorStepResult,
  ConversationRound,
  ArchitectPlanDeps,
  StreamCompletionResult,
  PlanningContextRequest
} from '../types/agent';
import type { AgentStatusMessage } from '../utils/messages';
import {
  mergeWriteRefresh,
  parsePlanOutput,
  splitImportIssue
} from '../utils/plan';
import { isDiagnosticQuestion } from '../utils/resume';
import { deriveError } from '../utils/export';
import { sourceContext } from '../utils/diff';
import { pickChat } from '../utils/response';
import { Messages } from '../utils/messages';
import { buildSummaryPrompt } from '../utils/summary';
import { buildChatSaveBody } from '../utils/chat';
import {
  accessPlanIssue,
  creationIssue,
  planningMeta
} from '../utils/application';
import { repairSteps } from '../utils/routeAudit';
import { finalPreview, finalPreviewScope } from '../utils/finalPreview';
import { executeTool } from '../utils/toolExecutor';
import { validateToolParameters } from '../utils/directTool';

/** Architect 输出无效时的自动重试次数上限（大模型偶发输出空白/异常，重试一次通常可恢复） */
const MAX_ARCHITECT_RETRIES = 1;

export function useArchitectPlan(deps: ArchitectPlanDeps) {
  const {
    streamCompletion,
    postChat,
    saveChat,
    updateTopic,
    saveTrace,
    setStatus,
    getEngine,
    executeEditorStep
  } = deps;

  async function collectPlanningContext(
    request: PlanningContextRequest,
    userMessage: string,
    signal?: AbortSignal,
    onResult?: (content: string) => void
  ): Promise<string> {
    const engine = getEngine?.();
    if (!engine) throw new Error('规划前预检失败：设计器引擎不可用');
    const calls = [
      ...(request.skills?.length
        ? [{ action: 'getSkills', parameters: request.skills }]
        : []),
      ...(request.queries || []).map((query) =>
        typeof query === 'string'
          ? { action: query, parameters: [] }
          : { action: query.action, parameters: query.parameters || [] }
      )
    ];
    const results = [];
    for (const call of calls) {
      const tool = engine.toolRegistry.get(call.action);
      if (
        !tool ||
        tool.risk ||
        !call.action.startsWith('get') ||
        !validateToolParameters(call.parameters, tool.parameters)
      ) {
        throw new Error(`规划前预检不允许调用: ${call.action}`);
      }
      const result = await executeTool(
        engine,
        call.action,
        call.parameters,
        undefined,
        signal
      );
      results.push({
        action: call.action,
        success: result.success,
        result:
          ['getFileContent', 'getCurrentFileContent'].includes(call.action) &&
          typeof result.result === 'string'
            ? sourceContext(result.result, userMessage, '', true)
            : result.result,
        error: result.error
      });
      onResult?.(JSON.stringify(results, null, 2));
      if (!result.success) {
        throw new Error(`规划前预检失败：${call.action}: ${result.error}`);
      }
    }
    return JSON.stringify(results, null, 2);
  }

  const toStepRecord = (result: EditorStepResult): StepRecord => ({
    stepId: result.step.id,
    type: result.step.type,
    description: result.step.description,
    status: result.error ? 'failed' : 'completed',
    content: result.content,
    error: result.error,
    tokens: result.tokens || 0,
    duration: result.duration || 0,
    verification: result.verification
  });

  function createCheckpoint(traceId: string): string | undefined {
    try {
      const engine = getEngine?.();
      const project = engine?.project.value;
      const history = engine?.projectHistory.value;
      if (!project || !history) return;
      history.add(project.toDsl(), `AI 任务检查点 ${traceId}`);
      return history.items[0]?.id;
    } catch (error) {
      console.warn('[useArchitectPlan] 创建检查点失败', error);
      return;
    }
  }

  function classifyError(steps: StepRecord[]): string | undefined {
    // 规划纠错后可能已恢复，按最后一次未通过的检查或步骤归因。
    const last = [...steps]
      .reverse()
      .find((step) => step.error || step.verification?.passed === false);
    if (last?.verification?.passed === false) return last.verification.stage;
    const error = last?.error || '';
    if (!error) return;
    if (/拒绝|审批/.test(error)) return 'approval_rejected';
    if (/refresh|运行时/.test(error)) return 'runtime';
    if (/计划|architect/i.test(error)) return 'plan';
    if (/超时/.test(error)) return 'timeout';
    return 'execution';
  }

  async function generateSummary(
    topicId: string,
    userId: string,
    userMessage: string,
    round: ConversationRound,
    records: StepRecord[],
    signal?: AbortSignal
  ): Promise<number> {
    setStatus(Messages.generatingSummary);
    let tokens = 0;

    try {
      const summaryChatRes = await postChat({
        topicId,
        prompt: buildSummaryPrompt(userMessage, round.architectPlan, records),
        agent: 'editor',
        stepId: 'summary',
        attempt: ++round.summaryAttempt,
        userId: userId || '',
        userName: ''
      });
      const { chatId: summaryChatId } = pickChat(summaryChatRes);
      const summaryResult = await streamCompletion(
        topicId,
        summaryChatId,
        (text) => {
          round.summaryText += text;
        },
        (reasoning) => {
          round.summaryReasoning += reasoning;
        }
      );
      tokens = summaryResult.usage?.total_tokens || 0;
      if (signal?.aborted) return tokens;

      await saveChat(
        buildChatSaveBody({
          id: summaryChatId,
          topicId,
          userId,
          content: round.summaryText,
          result: summaryResult,
          tokens
        })
      );
    } catch (e: any) {
      round.summaryError = e.message || String(e);
      console.error('[useArchitectPlan]', '总结生成失败', {
        topicId,
        attempt: round.summaryAttempt,
        error: e.message,
        stack: e.stack
      });
    }
    return tokens;
  }

  /**
   * 收尾：更新 topic 状态 + 保存 trace（executeArchitectPlan / executeEditorPlan 共用）
   */
  async function finalizeFlow(opts: {
    topicId: string;
    traceId: string;
    status: 'failed' | 'completed';
    planJson?: PlanResult | null;
    stepsJson: StepRecord[];
    totalTokens: number;
    retries: number;
    startTime: number;
    model?: string;
    checkpointId?: string;
  }) {
    await updateTopic({
      id: opts.topicId,
      status: opts.status,
      traceId: opts.traceId
    });
    const verifications = opts.stepsJson
      .map((step) => step.verification)
      .filter((item) => !!item);
    await saveTrace({
      traceId: opts.traceId,
      topicId: opts.topicId,
      planJson: opts.planJson ?? null,
      stepsJson: opts.stepsJson,
      finalStatus: opts.status,
      totalTokens: opts.totalTokens,
      totalDuration: Math.max(0, Date.now() - opts.startTime),
      retries: opts.retries,
      planRevisions: opts.stepsJson.filter((s) => s.type === 'replan').length,
      model: opts.model,
      agentMode: 'dual',
      promptVersion: 'architect-editor-v3',
      toolSchemaVersion: '2',
      checkpointId: opts.checkpointId,
      // 仅源码读回或运行时检查不能作为页面效果通过的证据。
      verificationPassed:
        verifications.some((v) => !v.passed) ||
        (opts.status === 'failed' &&
          opts.stepsJson.some((step) => step.type === 'replan'))
          ? false
          : !verifications.some(
                (v) => v.stage === 'source' || v.previewDeferred
              ) &&
              verifications.some(
                (v) => v.stage === 'preview' || v.stage === 'api'
              ) &&
              opts.status === 'completed'
            ? true
            : undefined,
      errorCategory:
        opts.status === 'failed' ? classifyError(opts.stepsJson) : undefined
    });
  }

  async function executeEditorPlan(
    topicId: string,
    userId: string,
    traceId: string,
    userMessage: string,
    round: ConversationRound,
    startStep: number,
    initial: { startTime?: number; totalTokens?: number; retries?: number },
    signal?: AbortSignal,
    retrySlot?: EditorStepResult,
    architectRecords: StepRecord[] = [],
    successMessage?: AgentStatusMessage
  ) {
    const startTime = initial.startTime ?? Date.now();
    const steps = round.architectPlan?.steps || [];
    // 续跑和手动重试保留已完成步骤作为上下文，费用和耗时只记本次执行。
    const records = round.editorResults.slice(0, startStep).map((slot) => ({
      ...toStepRecord(slot),
      tokens: 0,
      duration: 0
    }));
    let totalTokens = initial.totalTokens ?? 0;
    let retries = initial.retries ?? 0;
    let failedStep = -1;

    const previousReasoning = round.summaryReasoning;
    const previousSummary =
      !round.summaryError && startStep === steps.length
        ? round.summaryText
        : '';
    round.summaryText = '';
    round.summaryReasoning = '';
    round.summaryError = '';
    round.finalVerification = undefined;
    const plan = round.architectPlan;
    const engine = getEngine?.();
    const project = engine?.project?.value;
    // 到达计划末尾才验收，按诊断追加一轮步骤，继续走相同的审批、重试和持久化流程。
    for (let i = startStep; i <= steps.length; i++) {
      if (signal?.aborted) {
        setStatus(Messages.cancelledWithProgress(i, steps.length));
        return;
      }

      if (i === steps.length) {
        if (
          !engine ||
          !plan ||
          plan.safety === 'readonly' ||
          !(
            project?.getPages?.().length ||
            engine.current?.value?.nodes?.length ||
            records.some((item) => item.verification?.stage === 'preview')
          )
        )
          break;
        const scope =
          project && finalPreviewScope(project, round.editorResults);
        if (!scope) break;
        setStatus({
          text:
            scope === 'application'
              ? '正在验证应用首页、菜单和内容页'
              : '正在验证已修改的页面',
          type: 'info'
        });
        const check = await finalPreview(
          engine,
          deps.getPreviewPath,
          signal,
          round.editorResults,
          scope
        );
        if (signal?.aborted) return;
        round.finalVerification = check;
        const error = check.passed
          ? null
          : '最终预览失败：' + check.errors.join('，');
        const fixes =
          error && check.issues && project === engine.project.value
            ? repairSteps(check.issues, steps)
            : [];
        if (fixes.length) {
          // 修复前证据独立保存，最终状态由复验决定。
          architectRecords.push({
            stepId: 'final_preview_attempt',
            type: 'replan',
            description: '最终验收未通过，追加修复计划',
            status: 'completed',
            content: error!,
            error: null,
            tokens: 0,
            duration: check.duration
          });
          round.architectRecords = architectRecords;
          setStatus({
            text: '验收未通过，正在重新规划并修复',
            type: 'warning'
          });
          await updateTopic({
            id: topicId,
            status: 'executing',
            planJson: { ...plan, steps: [...steps, ...fixes] },
            traceId
          });
          steps.push(...fixes);
        } else {
          records.push({
            stepId: 'final_preview',
            type: 'verification',
            description: '验证最终预览',
            status: check.passed ? 'completed' : 'failed',
            content: check.evidence || '',
            verification: check,
            error,
            tokens: 0,
            duration: check.duration
          });
          if (error) round.summaryError = error;
          break;
        }
      }
      if (signal?.aborted) return;
      if (
        steps[i].id.startsWith('final_fix_') &&
        (!project || project !== getEngine?.()?.project.value)
      ) {
        round.summaryError = '项目已切换，停止自动修复';
        break;
      }
      const stepResult = await executeEditorStep(
        topicId,
        userId,
        steps[i],
        i,
        steps,
        Date.now(),
        round.editorResults,
        signal,
        i === startStep ? retrySlot : undefined,
        round.userMessage || userMessage
      );
      const slot =
        (i === startStep && retrySlot) ||
        round.editorResults[round.editorResults.length - 1];
      if (slot) {
        slot.tokens = stepResult.tokens;
        slot.duration = stepResult.duration;
      }
      totalTokens += stepResult.tokens;
      retries += stepResult.retries ?? 0;
      records.push(
        slot
          ? toStepRecord(slot)
          : {
              stepId: steps[i].id,
              type: steps[i].type,
              description: steps[i].description,
              status: stepResult.error ? 'failed' : 'completed',
              content: stepResult.content,
              error: stepResult.error,
              tokens: stepResult.tokens,
              duration: stepResult.duration
            }
      );

      if (stepResult.error) {
        failedStep = i;
        break;
      }
    }

    if (signal?.aborted) {
      setStatus(Messages.cancelled);
      return;
    }

    if (previousSummary && startStep === steps.length && !round.summaryError) {
      round.summaryText = previousSummary;
      round.summaryReasoning = previousReasoning;
    } else if (failedStep < 0 && !round.summaryError) {
      const summaryStart = Date.now();
      const tokens = await generateSummary(
        topicId,
        userId,
        userMessage,
        round,
        records,
        signal
      );
      totalTokens += tokens;
      if (
        round.summaryError &&
        records[records.length - 1]?.status !== 'failed'
      ) {
        records.push({
          stepId: 'summary',
          type: 'summary',
          description: '生成任务总结',
          status: 'failed',
          content: round.summaryText,
          error: round.summaryError,
          tokens,
          duration: Date.now() - summaryStart
        });
      }
    }

    if (signal?.aborted) {
      setStatus(Messages.cancelled);
      return;
    }

    const status =
      failedStep >= 0 || round.summaryError ? 'failed' : 'completed';
    await finalizeFlow({
      topicId,
      traceId,
      status,
      planJson: round.architectPlan,
      stepsJson: [...architectRecords, ...records],
      totalTokens,
      retries,
      startTime,
      model: round.modelUsed,
      checkpointId: round.checkpointId
    });

    if (failedStep >= 0) {
      setStatus(Messages.stepFailed(failedStep + 1));
    } else if (round.summaryError) {
      setStatus(Messages.summaryFailed(round.summaryError));
    } else {
      setStatus(successMessage || Messages.allStepsDone(steps.length));
    }
  }

  /**
   * 执行 Architect 规划 → Editor 步骤 → 总结 的完整流程
   */
  async function executeArchitectPlan(
    topicId: string,
    architectChatId: string,
    userId: string,
    traceId: string,
    userMessage: string,
    round: ConversationRound,
    signal?: AbortSignal,
    replan = false
  ) {
    const startTime = Date.now();
    if (signal?.aborted) {
      setStatus(Messages.cancelled);
      return;
    }
    // 在第一次请求前绑定追踪，否则规划中断可能错补到上一轮。
    await updateTopic({
      id: topicId,
      traceId,
      // 首轮保留 planning，以便首次生成计划时更新标题。
      status:
        replan || deps.getPreviousRound?.(round) ? 'executing' : 'planning'
    });
    if (signal?.aborted) {
      setStatus(Messages.cancelled);
      return;
    }
    const manualRetry = replan && round.architectError ? 1 : 0;
    const planningProject = getEngine?.()?.project?.value;
    if (replan && planningProject) {
      await saveChat({
        id: architectChatId,
        topicId,
        userId,
        stepMeta: planningMeta(planningProject)
      });
    }
    let totalTokens = 0;
    let activeArchitectChatId = architectChatId;
    const architectRecords: StepRecord[] = [];
    round.architectRecords = architectRecords;
    round.architectRetryCount = 0;

    const recordArchitect = (
      stepId: string,
      description: string,
      content: string,
      result: StreamCompletionResult | null,
      startedAt: number,
      error: string | null
    ) => {
      architectRecords.push({
        stepId,
        type: 'architect',
        reasoning: round.reasoningText,
        description,
        status: error ? 'failed' : 'completed',
        content,
        error,
        tokens: result?.usage?.total_tokens || 0,
        duration: Date.now() - startedAt
      });
    };

    /** 检查是否已取消，若取消则提前退出 */
    function isCancelled(): boolean {
      return signal?.aborted ?? false;
    }

    // ── Architect 流式规划（含自动重试：大模型偶发输出空白/无效内容） ──
    setStatus(Messages.architectPlanning);
    round.architectStreamText = '';
    round.reasoningText = '';
    round.architectError = '';

    /** 流式拉取 Architect 输出（复用同一 chat 重发） */
    const streamArchitect = () =>
      streamCompletion(
        topicId,
        activeArchitectChatId,
        (text) => {
          round.architectStreamText += text;
        },
        (r) => {
          round.reasoningText += r;
        }
      );

    // 保存最后一次流式结果（保存 chat 时使用，含 usage 统计）
    let planResult: StreamCompletionResult | null = null;
    let architectStartedAt = Date.now();
    planResult = await streamArchitect();
    totalTokens += planResult.usage?.total_tokens || 0;

    let plan: PlanResult | null = null;
    let planError: string | undefined;
    let retryCount = 0;
    let preflightUsed = false;
    let attempt = 0;
    const diagnostic = isDiagnosticQuestion(round.userMessage || userMessage);

    // 每次输出走同一分流，重试中首次请求预检也可以继续规划。
    while (!isCancelled()) {
      const parsed = parsePlanOutput(
        round.architectStreamText,
        getEngine?.()?.toolRegistry
      );
      plan = parsed.plan;
      planError = parsed.preflight
        ? preflightUsed
          ? '规划前预检最多执行一次'
          : undefined
        : parsed.error;
      if (
        diagnostic &&
        !parsed.preflight &&
        (typeof plan?.answer !== 'string' ||
          !plan.answer.trim() ||
          plan.steps.length ||
          plan.safety !== 'readonly')
      ) {
        planError =
          '用户仅询问原因或状态。根据已有记录只输出 {"answer":"说明"}，不要规划执行步骤。';
        plan = null;
      } else if (plan) {
        const current = getEngine?.()?.project?.value;
        const issue =
          plan.safety !== 'readonly' && planningProject?.id !== current?.id
            ? '规划期间项目已切换，请在当前项目中重新发起任务'
            : splitImportIssue(plan.steps) ||
              creationIssue(plan.steps, current) ||
              accessPlanIssue(plan.steps, userMessage, current);
        if (issue) {
          planError = issue;
          plan = null;
        }
      }
      attempt++;
      const isPreflight = !!parsed.preflight && !preflightUsed;
      recordArchitect(
        isPreflight ? 'architect_preflight' : `architect_attempt_${attempt}`,
        isPreflight ? '生成规划前预检请求' : `生成执行计划（第 ${attempt} 次）`,
        round.architectStreamText,
        planResult,
        architectStartedAt,
        plan || isPreflight ? null : planError || Messages.planInvalid.text
      );

      if (isPreflight) {
        preflightUsed = true;
        const contextStartedAt = Date.now();
        let context = '';
        try {
          context = await collectPlanningContext(
            parsed.preflight!,
            userMessage,
            signal,
            (content) => {
              context = content;
            }
          );
        } catch (error) {
          if (isCancelled()) break;
          planError = error instanceof Error ? error.message : String(error);
        }
        architectRecords.push({
          stepId: 'architect_context',
          type: 'preflight',
          description: '获取规划上下文',
          status: planError ? 'failed' : 'completed',
          content: context,
          error: planError || null,
          tokens: 0,
          duration: Date.now() - contextStartedAt
        });
        if (isCancelled() || planError) break;
        await saveChat({
          ...buildChatSaveBody({
            id: activeArchitectChatId,
            topicId,
            userId,
            content: round.architectStreamText,
            result: planResult,
            tokens: planResult?.usage?.total_tokens || 0
          }),
          toolContent: JSON.stringify({ architectRecords })
        });
        const chatRes = await postChat({
          topicId,
          prompt:
            `[规划前预检结果]\n${context}\n\n` +
            `[本轮原始需求]\n${userMessage}\n\n` +
            '请基于以上真实信息输出最终计划 JSON。不要再次请求预检。',
          agent: 'architect',
          stepId: 'preflight',
          stepMeta: planningMeta(getEngine?.()?.project?.value),
          attempt: 1,
          userId: userId || '',
          userName: ''
        });
        activeArchitectChatId = pickChat(chatRes).chatId;
        round.architectChatId = activeArchitectChatId;
      } else {
        if (plan || retryCount >= MAX_ARCHITECT_RETRIES) break;
        try {
          await saveChat({
            ...buildChatSaveBody({
              id: activeArchitectChatId,
              topicId,
              userId,
              content: round.architectStreamText || ' ',
              message:
                (!diagnostic && parsed.correction) ||
                planError ||
                Messages.planInvalid.text,
              result: planResult,
              tokens: planResult?.usage?.total_tokens || 0,
              attempt: retryCount + 1,
              status: 'Failed'
            }),
            toolContent: JSON.stringify({ architectRecords })
          });
        } catch (error) {
          console.error(
            '[useArchitectPlan] 保存无效 Architect 输出失败',
            error
          );
        }
      }
      if (isCancelled()) break;
      if (!isPreflight) {
        round.architectRetryCount = ++retryCount;
        setStatus(
          Messages.architectRetrying(retryCount, MAX_ARCHITECT_RETRIES + 1)
        );
      }
      round.architectStreamText = '';
      round.reasoningText = '';
      architectStartedAt = Date.now();
      planResult = await streamArchitect();
      totalTokens += planResult.usage?.total_tokens || 0;
    }

    // 检查取消信号：SSE 流被中断后不应继续执行后续操作
    if (isCancelled()) {
      setStatus(Messages.cancelled);
      return;
    }

    // 保存实际运行的步骤，保证回放、重试和断点序号一致。原始计划保留在 architectRecords 中。
    round.architectPlan = plan && mergeWriteRefresh(plan);
    // 模型纠错后仍要求写入时，只回显已记录的错误，避免追问本身再次变成失败任务。
    if (
      diagnostic &&
      !plan &&
      retryCount &&
      architectRecords[architectRecords.length - 1]?.type === 'architect'
    ) {
      const previous = deps.getPreviousRound?.(round);
      const error =
        previous && (deriveError(previous) || previous.summaryError);
      if (previous && error) {
        const stage =
          previous.architectError && !previous.editorResults.length
            ? '上一轮在规划阶段失败，未执行任何编辑步骤。'
            : '上一轮记录了以下错误。';
        round.architectPlan = {
          intent: '解释上一轮失败原因',
          answer: stage + error.slice(0, 500),
          safety: 'readonly',
          steps: []
        };
      }
    }
    round.modelUsed = planResult?.modelUsed;

    // ── 保存 Architect chat（保存最终一次流式输出） ──
    await saveChat({
      ...buildChatSaveBody({
        id: activeArchitectChatId,
        topicId,
        userId,
        content:
          round.architectPlan !== plan
            ? JSON.stringify(round.architectPlan)
            : round.architectStreamText || ' ',
        message: round.architectPlan
          ? ''
          : planError || Messages.planInvalid.text,
        status: round.architectPlan ? 'Success' : 'Failed',
        result: planResult,
        tokens: planResult?.usage?.total_tokens || 0,
        attempt: retryCount + 1
      }),
      toolContent: JSON.stringify({ architectRecords })
    });

    // ── 计划为空 → 记录错误并标记失败 ──
    if (!round.architectPlan) {
      // 优先反馈大模型自报的错误（如缺少关键信息），否则使用通用文案
      round.architectError = planError || Messages.planInvalid.text;
      setStatus(Messages.architectFailed(round.architectError, retryCount));
      await finalizeFlow({
        topicId,
        traceId,
        status: 'failed',
        stepsJson: architectRecords,
        totalTokens,
        retries: manualRetry + retryCount,
        startTime,
        model: round.modelUsed
      });
      return;
    }

    // 更新 topic 为 executing
    await updateTopic({
      id: topicId,
      planJson: round.architectPlan,
      status: 'executing',
      traceId
    });

    // ── 分流：无步骤 → 直接回复 ──
    const steps = round.architectPlan.steps;
    if (
      steps?.length &&
      round.architectPlan.safety !== 'readonly' &&
      !round.checkpointId
    ) {
      round.checkpointId = createCheckpoint(traceId);
    }
    if (!steps || steps.length === 0) {
      const answer =
        round.architectPlan.answer || round.architectPlan.intent || '(无回复)';
      round.architectAnswer = answer;
      setStatus(Messages.architectAnswered);
      await finalizeFlow({
        topicId,
        traceId,
        status: 'completed',
        planJson: round.architectPlan,
        stepsJson: architectRecords,
        totalTokens,
        retries: manualRetry + retryCount,
        startTime,
        model: round.modelUsed
      });
      return;
    }

    setStatus(Messages.planGenerated(round.architectPlan.intent));
    await executeEditorPlan(
      topicId,
      userId,
      traceId,
      userMessage,
      round,
      0,
      { startTime, totalTokens, retries: manualRetry + retryCount },
      signal,
      undefined,
      architectRecords
    );
  }

  async function retryEditorPlan(
    topicId: string,
    userId: string,
    traceId: string,
    userMessage: string,
    round: ConversationRound,
    stepIndex: number,
    signal?: AbortSignal
  ) {
    const retrySlot = round.editorResults[stepIndex];
    if (!round.architectPlan || !retrySlot?.error) {
      throw new Error(Messages.stepNotRetryable.text);
    }

    round.editorResults.splice(stepIndex + 1);
    round.finalVerification = undefined;
    round.summaryText = '';
    round.summaryReasoning = '';
    round.summaryError = '';
    await updateTopic({ id: topicId, status: 'executing', traceId });
    await executeEditorPlan(
      topicId,
      userId,
      traceId,
      userMessage,
      round,
      stepIndex,
      { retries: 1 },
      signal,
      retrySlot
    );
  }

  async function retrySummary(
    topicId: string,
    userId: string,
    traceId: string,
    userMessage: string,
    round: ConversationRound,
    signal?: AbortSignal
  ) {
    const plan = round.architectPlan;
    const recheck =
      plan &&
      plan.safety !== 'readonly' &&
      round.summaryText &&
      round.editorResults.length === plan.steps.length &&
      round.editorResults.some((r) => r.turns.some((t) => t.dsl?.id));
    if (!round.architectPlan || (!round.summaryError && !recheck)) {
      throw new Error(Messages.summaryNotRetryable.text);
    }
    if (round.editorResults.some((item) => item.error))
      throw new Error(Messages.summaryNotRetryable.text);
    await updateTopic({ id: topicId, status: 'executing', traceId });
    await executeEditorPlan(
      topicId,
      userId,
      traceId,
      userMessage,
      round,
      round.architectPlan.steps.length,
      { retries: round.summaryError ? 1 : 0 },
      signal,
      undefined,
      [],
      Messages.summaryRegenerated
    );
  }

  /**
   * 从取消断点恢复 Editor 执行：
   * - 步骤执行中取消（存在 aborted 槽位或步骤未跑完）→ 从断点步骤续跑
   * - 步骤已全部完成但总结缺失（总结阶段取消）→ 仅重新生成总结
   */
  async function resumeEditorPlan(
    topicId: string,
    userId: string,
    traceId: string,
    userMessage: string,
    round: ConversationRound,
    signal?: AbortSignal
  ) {
    const steps = round.architectPlan?.steps || [];
    if (!steps.length) throw new Error(Messages.planNotResumable.text);

    const results = round.editorResults;
    const last = results[results.length - 1];

    // 取消时正在执行的步骤：替换该未完成槽位并从它续跑
    let startStep = results.length;
    let retrySlot: EditorStepResult | undefined;
    if (last?.aborted) {
      startStep = results.length - 1;
      retrySlot = last;
    }

    // 步骤已全部完成，仅总结缺失（总结阶段取消）
    if (startStep >= steps.length) {
      setStatus(Messages.resumedSummary);
      await updateTopic({ id: topicId, status: 'executing', traceId });
      await executeEditorPlan(
        topicId,
        userId,
        traceId,
        userMessage,
        round,
        startStep,
        {},
        signal,
        undefined,
        [],
        Messages.summaryGenerated
      );
      return;
    }

    // 从断点步骤续跑（跳过已完成步骤，retrySlot 复用未完成槽位）
    await updateTopic({ id: topicId, status: 'executing', traceId });
    setStatus(Messages.resumingStep(startStep + 1, steps.length));
    await executeEditorPlan(
      topicId,
      userId,
      traceId,
      userMessage,
      round,
      startStep,
      {},
      signal,
      retrySlot
    );
  }

  return {
    executeArchitectPlan,
    retryEditorPlan,
    retrySummary,
    resumeEditorPlan
  };
}
