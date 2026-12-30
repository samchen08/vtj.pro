/**
 * Editor 单步骤多轮执行
 * 管理一个计划步骤的工具调用循环（创建 chat → SSE 流 → 输出解析 → 类型分发）
 */
import { menuPaths, newRouteIssue } from '../utils/routeAudit';
import {
  destinations,
  hasCode,
  invalidLocaleWrite
} from '../utils/application';
import { cloneDeep } from '@vtj/utils';
import { getBlockImportPath, type BlockSchema } from '@vtj/core';
import { applyPatches, sourceContext } from '../utils/diff';
import { configRepair, runtimeFingerprint } from '../utils/runtimeRepair';
import {
  readStyles,
  styleLoss,
  visualChecks
} from '../utils/styleVerification';
import type { ToolExecResult } from '../utils/toolExecutor';
import {
  parseOutput,
  executeTool,
  formatToolFeedback,
  pickChat
} from '../utils';
import {
  createEditorTurn,
  getApprovalRisk,
  type ApprovalRisk
} from '../utils/approval';
import { Messages } from '../utils/messages';
import { genId } from '../utils/genId';
import { buildChatSaveBody } from '../utils/chat';
import {
  bindActiveParameters,
  getDirectToolCall,
  isSameToolCall,
  sameJson,
  resolveStepReferences
} from '../utils/directTool';
import {
  blockInputContext,
  blockImportError,
  referenceLoss,
  missingImports,
  blockBindingError,
  emptyClickHandlers,
  globalField,
  readBackSource,
  sourceError,
  verification
} from '../utils/verification';
import {
  capturePreview,
  inspectPreview,
  previewTargets,
  retainsTargets
} from '../utils/autoPreview';
import { MAX_TURNS, TOOL_TIMEOUT_MS } from '../constants';
import type { Engine } from '../../../../framework';
import type {
  PlanStep,
  EditorStepResult,
  StreamCompletionResult,
  StepExecutionResult,
  EditorStepDeps,
  ArchitectPlanDeps,
  VerificationResult,
  SaveChatBody
} from '../types/agent';

const AGENT_SOURCE_VERSION = 'version';
const CODE_STEP_TOOLS = new Set([
  'getSkills',
  'getCurrentFileContent',
  'getFileContent',
  'getApis'
]);

/**
 * 提取最新项目结构摘要（页面/API/区块）
 * 服务端 projectCache 为话题创建时的快照，多步骤执行中项目已被 applyAI 持续修改，
 * 此处以实时项目状态补充，缓解后续步骤对项目现状的认知滞后
 */
function getProjectContext(engine: Engine | null, steps: PlanStep[]): string {
  try {
    if (!engine) return '';
    const project = engine.project.value;
    if (!project) return '';
    const pages = project
      .getPages()
      .map((n) => (n.name && n.id ? `${n.name}(${n.id})` : n.name || n.id));
    const apis = (project.apis || []).map((n) => `${n.name}(${n.url || ''})`);
    const blocks = (project.blocks || []).map((n) => {
      const label = n.name && n.id ? `${n.name}(${n.id})` : n.name || n.id;
      return !n.fromType || n.fromType === 'Schema'
        ? `${label} importPath=${getBlockImportPath(n)}`
        : label;
    });
    const lines: string[] = [];
    if (pages.length) lines.push(`页面: ${pages.join(', ')}`);
    if (project.platform !== 'uniapp') {
      const routes = destinations(project, steps);
      if (routes.length)
        lines.push(
          '应用内容页（含待创建页），菜单使用 $router.push 和下列真实 path，覆盖各业务页，禁止虚构页面或将区块当页面：' +
            JSON.stringify(routes)
        );
    }
    const keys = project.i18n?.messages?.map((item) => item.key);
    if (keys?.length)
      lines.push(
        '切换语言直接赋值 this.$i18n.locale = lang，不要加 .value。可用国际化键：' +
          keys.slice(0, 80).join(', ')
      );
    if (apis.length) lines.push(`API: ${apis.join(', ')}`);
    if (blocks.length) lines.push(`区块: ${blocks.join(', ')}`);
    return lines.length ? `\n当前项目结构:\n${lines.join('\n')}` : '';
  } catch {
    return '';
  }
}

/** 获取当前文件源码（供 LLM 上下文注入），失败返回空串 */
async function getCurrentSourceContext(
  engine: Engine | null,
  task?: string
): Promise<string> {
  try {
    if (!engine) return '';
    const projectDsl = engine.project.value?.toDsl();
    const curDsl = engine.current.value?.toDsl(AGENT_SOURCE_VERSION);
    if (!projectDsl || !curDsl) return '';
    const source = await engine.service.genVueContent(
      projectDsl as any,
      curDsl as any
    );
    if (!source) return '';
    return sourceContext(source, task);
  } catch {
    return '';
  }
}

function getCreatedFiles(engine: Engine, action: string): any[] {
  const project = engine.project.value;
  if (!project) return [];
  return action === 'createPage'
    ? project.getPages()
    : action === 'createBlock'
      ? project.blocks || []
      : [];
}

function findCreatedFile(
  engine: Engine,
  action: string,
  parameters: unknown[],
  previousIds?: Set<string>
): any | null {
  if (action !== 'createPage' && action !== 'createBlock') return null;
  const input = parameters[0] as Record<string, unknown>;
  return (
    getCreatedFiles(engine, action).find(
      (file) =>
        (!previousIds || !previousIds.has(file.id)) &&
        file.name === input.name &&
        file.title === input.title &&
        (action !== 'createBlock' ||
          !input.category ||
          file.category === input.category)
    ) || null
  );
}

function toCreatedResult(file: any): Record<string, unknown> {
  const { id, name, title, layout, dir, category } = file;
  return { id, name, title, layout, dir, category };
}

export function useEditorStep(deps: EditorStepDeps) {
  const {
    streamCompletion,
    postChat,
    saveChat: saveRemoteChat,
    updateTopic,
    getEngine,
    setStatus,
    requestApproval,
    getToolDirectMode
  } = deps;

  /** 查询工具显式声明的风险等级，未声明时按规则推断 */
  function riskOf(action: string): ApprovalRisk | null {
    const engine = getEngine();
    const declared = engine?.toolRegistry.get(action)?.risk;
    return getApprovalRisk(action, declared ?? null);
  }

  async function approve(
    turnInfo: EditorStepResult['turns'][0],
    action: string,
    risk: ApprovalRisk
  ): Promise<boolean> {
    const id = genId('approval');
    turnInfo.approval = {
      id,
      action,
      risk,
      status: 'pending'
    };
    setStatus(Messages.awaitingApproval(action, risk));
    const allowed = await requestApproval(id);
    turnInfo.approval.status = allowed ? 'approved' : 'rejected';
    setStatus(
      allowed
        ? Messages.executingAction(action)
        : Messages.actionRejected(action)
    );
    return allowed;
  }

  /**
   * 在流回调中将内容追加到正确目标
   */
  function appendContent(
    turn: number,
    targetSlot: EditorStepResult,
    turnInfo: EditorStepResult['turns'][0],
    text: string
  ) {
    if (turn === 0) targetSlot.content += text;
    turnInfo.content += text;
  }

  /**
   * 轻量重试：保存失败后重试一次（服务端按 id 合并更新，幂等）
   */
  async function saveWithRetry<T>(
    fn: () => Promise<T>
  ): Promise<T | undefined> {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        return await fn();
      } catch (e) {
        if (attempt === 0) continue;
        throw e;
      }
    }
  }

  /**
   * 保存助手聊天记录
   */
  async function saveChat(
    edChatId: string,
    topicId: string,
    userId: string,
    content: string,
    result: StreamCompletionResult | null,
    tokens: number,
    status = 'Success'
  ) {
    const body = buildChatSaveBody({
      id: edChatId,
      topicId,
      userId,
      status,
      content,
      result,
      tokens
    });
    try {
      await saveWithRetry(() => saveRemoteChat(body));
    } catch (e) {
      // 保存聊天记录失败不影响主流程
      console.error('[useEditorStep]', '保存 chat 记录失败', {
        chatId: edChatId,
        topicId,
        status,
        error: (e as Error)?.message || String(e)
      });
    }
  }

  /**
   * 回写工具执行结果到 chat.toolContent / toolCallId
   * 替代 userContent 中的"前序步骤结果"累加，由后端 createMessages 注入为独立消息
   */
  async function saveChatToolContent(
    chatId: string,
    topicId: string,
    userId: string,
    action: string,
    parameters: unknown[],
    result: {
      success: boolean;
      result?: any;
      error?: string;
      duration: number;
      verification?: VerificationResult;
    },
    approval: EditorStepResult['turns'][0]['approval'],
    stepId: string,
    direct?: {
      mode: 'shadow' | 'on';
      matched?: boolean;
    }
  ) {
    try {
      await saveWithRetry(() =>
        saveRemoteChat({
          id: chatId,
          topicId,
          userId,
          ...(!result.success || result.verification?.passed === false
            ? {
                status: 'Error',
                message:
                  result.error ||
                  result.verification?.errors.join('\n') ||
                  '工具执行失败'
              }
            : { status: 'Success' }),
          toolCallId: `${stepId}_${action}`,
          toolContent: JSON.stringify({
            action,
            parameters,
            result: result.result,
            success: result.success,
            error: result.error,
            duration: result.duration,
            verification: result.verification,
            approval,
            direct
          })
        })
      );
    } catch {
      // 保存 toolContent 失败不影响主流程
    }
  }

  /**
   * 回写代码产出物到 chat.vue / chat.dsl / chat.source
   */
  async function saveChatArtifacts(
    chatId: string,
    topicId: string,
    userId: string,
    vueCode: string,
    dslObj: Record<string, any>,
    sourceCode?: string
  ) {
    try {
      const body: SaveChatBody = {
        id: chatId,
        topicId,
        userId,
        status: 'Pending',
        vue: vueCode,
        dsl: JSON.stringify(dslObj)
      };
      if (sourceCode !== undefined) {
        body.source = sourceCode;
      }
      await saveWithRetry(() => saveRemoteChat(body));
    } catch {
      // 保存 artifacts 失败不影响主流程
    }
  }

  /**
   * 执行一个 Editor 步骤（含多轮工具调用循环）
   */
  type Snapshot = {
    engine: Engine;
    project: Engine['project']['value'];
    before: BlockSchema;
    applied: BlockSchema;
    slot: EditorStepResult;
  };

  // 同一步多次纠错共用首次写入前的快照。只恢复仍由本步骤持有的版本。
  async function restore(snapshot: Snapshot) {
    const { engine, project, before, applied } = snapshot;
    const unchanged = () =>
      getEngine() === engine &&
      engine.project.value === project &&
      engine.current.value?.id === applied.id &&
      sameJson(engine.current.value?.toDsl(AGENT_SOURCE_VERSION), applied);
    if (!unchanged()) return '文件或项目已变化，未自动恢复';
    try {
      // 读回同时比对持久化版本，避免覆盖其他会话的保存。
      await readBackSource(engine, applied);
      if (!unchanged()) return '文件或项目已变化，未自动恢复';
      if (!(await engine.applyAI(cloneDeep(before))))
        return '文件已锁定，未自动恢复';
      await readBackSource(engine, before);
      return '已恢复本步骤写入前的文件';
    } catch (error) {
      return '未能确认快照恢复：' + (error as Error).message;
    }
  }

  type Transaction = {
    snapshot?: Snapshot;
    lastChat?: string;
    retries: number;
  };

  const executeEditorStep: ArchitectPlanDeps['executeEditorStep'] = async (
    ...args
  ) => {
    const transaction: Transaction = { retries: 0 };
    const [topicId, userId, step, , , , , signal] = args;
    const result = await runStep(transaction, ...args);
    result.retries = transaction.retries;
    const snapshot = transaction.snapshot;
    if (!result.error || signal?.aborted) return result;
    if (snapshot) {
      const { slot } = snapshot;
      const outcome = await restore(snapshot);
      result.error += (result.error.endsWith('。') ? '' : '。') + outcome;
      slot.error = result.error;
      if (slot.verification) {
        slot.verification.passed = false;
        slot.verification.errors = [result.error];
      }
    }
    if (transaction.lastChat && ['diff', 'vue_code'].includes(step.type)) {
      const body: SaveChatBody = {
        id: transaction.lastChat,
        topicId,
        userId,
        status: 'Error',
        message: result.error
      };
      try {
        await saveWithRetry(() => saveRemoteChat(body));
      } catch (error) {
        console.error('[useEditorStep] 保存最终失败原因失败', error);
      }
    }
    return result;
  };

  async function runStep(
    transaction: Transaction,
    topicId: string,
    userId: string,
    step: PlanStep,
    stepIdx: number,
    allSteps: PlanStep[],
    stepStart: number,
    editorResults: EditorStepResult[],
    signal?: AbortSignal,
    retrySlot?: EditorStepResult,
    userMessage?: string
  ): Promise<StepExecutionResult> {
    let totalTokens = 0;
    const isCancelled = () => signal?.aborted ?? false;
    const cancelResult = (slot?: EditorStepResult) => {
      if (slot) {
        slot.done = true;
        // 标记取消产生的未完成槽位，供断点恢复定位
        slot.aborted = true;
      }
      return okResult('', totalTokens, stepStart);
    };

    /** 审批拒绝收尾：取消则标记断点槽位，否则写失败结果 */
    function buildRejection(
      slot: EditorStepResult,
      message: string,
      content: string
    ): StepExecutionResult | null {
      // 停止打断审批：按取消处理并标记断点槽位，供恢复时定位
      if (isCancelled()) return cancelResult(slot);
      slot.error = message;
      slot.done = true;
      return errResult(message, totalTokens, stepStart, content);
    }

    if (isCancelled()) return cancelResult();

    setStatus(
      Messages.editorExecuting(step.description, stepIdx + 1, allSteps.length)
    );

    await updateTopic({
      id: topicId,
      currentStepId: step.id,
      status: 'executing'
    });
    if (isCancelled()) return cancelResult();

    // 重试保留旧轮次；首次执行创建新展示槽位
    const attemptOffset = retrySlot
      ? Math.max(-1, ...retrySlot.turns.map((item) => item.turn)) + 1
      : 0;
    if (retrySlot) {
      retrySlot.content = '';
      retrySlot.reasoning = '';
      retrySlot.error = null;
      retrySlot.done = false;
      retrySlot.verification = undefined;
      // 续跑成功后清除取消标记，避免残留影响后续断点定位
      retrySlot.aborted = false;
    } else {
      editorResults.push({
        stepIdx,
        step,
        content: '',
        reasoning: '',
        error: null,
        done: false,
        turns: []
      });
    }
    const slot = retrySlot || editorResults[editorResults.length - 1];
    const exposeTurn = (turnInfo: EditorStepResult['turns'][0]) => {
      if (!slot.turns.includes(turnInfo)) slot.turns.push(turnInfo);
    };

    const stop = (message: string) => {
      slot.error = message;
      slot.done = true;
      if (slot.verification) {
        slot.verification.passed = false;
        slot.verification.errors = [message];
      }
      return errResult(message, totalTokens, stepStart);
    };

    const initialEngine = getEngine();
    const initialProject = initialEngine?.project?.value;
    // 批量创建后当前画布通常是最后一个文件。写代码前先按创建结果定位。
    if (
      initialEngine &&
      initialProject &&
      (step.type === 'vue_code' || step.type === 'diff')
    ) {
      const deps = editorResults.filter((result) =>
        step.dependsOn?.includes(result.step.id)
      );
      const created = deps.filter((result) =>
        ['createPage', 'createBlock'].includes(result.step.toolName || '')
      );
      let target = step.target;
      if (
        !target &&
        created.length &&
        !deps.some((result) => result.step.toolName === 'active')
      ) {
        const bound = bindActiveParameters(
          {
            ...step,
            toolName: 'active',
            parameters: []
          },
          editorResults,
          initialEngine
        );
        if (typeof bound.parameters?.[0] !== 'string')
          return stop('无法唯一确定代码目标，请指定文件或先打开目标');
        target = bound.parameters[0];
      }
      if (target && target !== initialEngine.current?.value?.id) {
        if (!initialProject.getFile?.(target))
          return stop('计划目标文件不存在，已停止写入');
        const turn = createEditorTurn(attemptOffset);
        turn.type = 'tool_call';
        turn.toolAction = 'active';
        turn.toolParams = [target];
        turn.direct = true;
        exposeTurn(turn);
        if (!(await approve(turn, 'active', 'write'))) {
          return buildRejection(slot, Messages.userRejectedTool.text, '')!;
        }
        if (isCancelled()) return cancelResult(slot);
        if (initialProject !== getEngine()?.project.value)
          return stop('项目已切换，停止打开文件');
        const activation = await executeTool(
          initialEngine,
          'active',
          [target],
          TOOL_TIMEOUT_MS,
          signal
        );
        turn.toolResult = activation;
        if (isCancelled()) return cancelResult(slot);
        if (
          !activation.success ||
          initialEngine.current?.value?.id !== target ||
          initialEngine.project.value !== initialProject
        )
          return stop('未能打开计划目标文件，已停止写入');
      }
      if (target) {
        step = { ...step, target };
        slot.step = step;
      }
    }
    const initialFileId = initialEngine?.current?.value?.id;
    const targetId = step.target || initialFileId;
    const file = targetId && initialProject?.getFile?.(targetId);
    // 兼容旧计划。自身文件名由项目标识确认，明确点名的源码要求仍保留。
    if (
      (step.type === 'vue_code' || step.type === 'diff') &&
      file &&
      file.id === initialFileId &&
      file.name &&
      step.verify?.includes(file.name) &&
      !step.description.includes(file.name)
    ) {
      step = { ...step, verify: step.verify.filter((v) => v !== file.name) };
      slot.step = step;
    }
    // 构建步骤提示词（工具结果上下文已由后端 createMessages 从 toolContent 注入）
    let stepPrompt =
      `步骤 ${step.id}: ${step.description}\n` +
      `类型: ${step.type}\n` +
      (step.target ? `目标: ${step.target}\n` : '') +
      (step.toolName ? `工具: ${step.toolName}\n` : '');

    // 注入最新项目结构摘要（服务端 projectCache 为话题创建时快照，实时状态在此补充）
    if (step.target && file) {
      stepPrompt += '当前文件名：' + file.name + '\n';
    }
    const projectContext = getProjectContext(
      initialEngine,
      allSteps.slice(stepIdx + 1)
    );
    if (projectContext) {
      stepPrompt += projectContext;
    }

    if (step.verify?.length) {
      stepPrompt += `\n${step.toolName === 'setApi' ? '模拟模板须包含以下字段' : '保存后核对以下标记，区块名按实际 Schema 引用验收'}（按实际功能实现，不得只补注释）：${JSON.stringify(step.verify)}`;
    }

    const codeStep = step.type === 'diff' || step.type === 'vue_code';
    if (codeStep && userMessage) {
      stepPrompt +=
        '\n[本轮原始需求]\n' +
        userMessage +
        '\n仅执行当前步骤，保留其他区域及其引用。';
    }
    if (step.type === 'diff') {
      if (!step.target && targetId) stepPrompt += '\n目标: ' + targetId;
      if (step.scopeIds)
        stepPrompt += '\n模板修改范围：' + JSON.stringify(step.scopeIds);
      stepPrompt +=
        '\n重复片段可用 ------- SEARCH #父节点静态id 限定唯一范围，其余格式不变。未明确目标时不可猜测或批量替换。';
    }
    const task =
      step.type === 'diff'
        ? [
            step.description,
            userMessage,
            ...(step.scopeIds || []),
            ...(step.verify || [])
          ].join('\n')
        : undefined;
    const retryPrompt = stepPrompt;
    if (step.type === 'diff') {
      stepPrompt += await getCurrentSourceContext(getEngine(), task);
    }
    if (initialEngine && (step.type === 'diff' || step.type === 'vue_code')) {
      const dependencies = editorResults.flatMap((result) =>
        step.dependsOn?.includes(result.step.id) && result.done && !result.error
          ? result.turns.flatMap((turn) => (turn.dsl?.id ? [turn.dsl.id] : []))
          : []
      );
      stepPrompt += await blockInputContext(
        initialEngine,
        initialEngine.current?.value?.toDsl?.().nodes,
        step,
        dependencies
      );
    }

    // ── 多轮循环 ──
    const ctx: { needsRefreshVerify?: boolean } = {};
    // 仅在下一次生成真正开始时计数，耗尽轮数或中途取消不产生额外重试。
    let feedback: { prompt: string; failed: boolean } | undefined;
    const retryWith = (prompt: string) => {
      feedback = { prompt, failed: true };
    };
    const toolFeedback = (result: ToolExecResult) => {
      feedback = {
        prompt: formatToolFeedback(result),
        failed: !result.success
      };
    };
    const configuredMode = getToolDirectMode?.() || 'off';
    const directMode = ['off', 'shadow', 'on'].includes(configuredMode)
      ? configuredMode
      : 'off';
    const engine = directMode === 'off' ? null : getEngine();
    let runtimeStep: PlanStep;
    try {
      const boundStep =
        directMode === 'off'
          ? step
          : bindActiveParameters(step, editorResults, engine);
      runtimeStep = resolveStepReferences(boundStep, editorResults);
    } catch (e: any) {
      const message = e?.message || String(e);
      slot.error = message;
      slot.done = true;
      return errResult(message, totalTokens, stepStart);
    }
    if (runtimeStep.parameters) {
      stepPrompt += `\n参数: ${JSON.stringify(runtimeStep.parameters)}`;
    }
    const plannedCall =
      directMode === 'off' ? null : getDirectToolCall(runtimeStep, engine);
    let directAttempts = 0;
    // 只允许针对已观察到的差异自动纠正一次。重新写入仍需经过审批。
    let previewRepair: ReturnType<typeof previewTargets> | undefined;
    let baseline: ReturnType<typeof capturePreview>;
    let conversionFailure: string | undefined;
    let lastConflict: string | undefined;
    let conflictAnchor = '';
    let requiredStyles: ReturnType<typeof readStyles> | undefined;

    const globalWrite = globalField(step.toolName || '');
    let repair: ReturnType<typeof configRepair>;
    let lastFailure: string | undefined;
    let rejectedRepairs = 0;
    type Outcome = StepExecutionResult | 'retry';
    let resumeApplied: (() => Promise<Outcome>) | undefined;
    async function runtimeFailure(result: ToolExecResult): Promise<Outcome> {
      const message =
        result.verification?.errors[0] || result.error || '刷新失败';
      if (!result.success) return stop(message);
      const key = runtimeFingerprint(message, result.configError);
      if (key === lastFailure) {
        return stop(
          `连续两次出现相同运行时错误，已停止自动重试。请检查错误来源后重新规划。\n${message}`
        );
      }
      lastFailure = key;
      ctx.needsRefreshVerify = true;
      const engine = getEngine();
      if (
        !engine ||
        engine.project?.value !== initialProject ||
        engine.current?.value?.id !== initialFileId
      )
        return stop('项目或文件已切换，停止修复');
      if (result.configError) {
        if (
          step.type === 'tool_call' &&
          step.toolName !== 'refresh' &&
          (!globalWrite ||
            result.configError.origin.source !== 'global' ||
            result.configError.origin.field !== globalWrite)
        )
          return stop(message);
        if (
          step.id.startsWith('final_fix_') ||
          (result.configError.origin.source === 'global' &&
            result.configError.origin.field === 'access')
        )
          return stop(message);
        repair = configRepair(engine, result.configError);
        if (!repair)
          return stop(`无法确认原配置或修复工具，已停止写入。\n${message}`);
        retryWith(`O: ${message}\n${repair.prompt}`);
      } else {
        if (globalWrite) return stop(message);
        const source = await getCurrentSourceContext(engine, task);
        retryWith(
          `O: refresh 检测到运行时错误${source}\n\n错误信息:\n${message}\n\n请根据上述错误信息和源码，分析错误原因并修复代码。`
        );
      }
      return 'retry';
    }

    async function refreshAfterRepair(): Promise<Outcome> {
      if (resumeApplied) return resumeApplied();
      const result = await executeTool(
        getEngine()!,
        'refresh',
        [],
        TOOL_TIMEOUT_MS,
        signal,
        runtimeStep
      );
      if (isCancelled()) return cancelResult(slot);
      slot.verification = result.verification;
      if (!result.verification?.passed) return runtimeFailure(result);
      slot.done = true;
      return okResult(slot.content, totalTokens, stepStart, {
        action: 'refresh',
        result: true
      });
    }

    /**
     * vue_code / diff 共用尾部：审批 → 应用 → 回写产物 → 验证
     * @returns StepExecutionResult（完成/失败）或 'retry'（需继续修复循环）
     */
    async function approveAndApply(opts: {
      ti: EditorStepResult['turns'][0];
      content: string;
      edChatId: string;
      action: 'applyVue' | 'applyDiff';
      rejectMessage: string;
      engine: Engine;
      vueCode: string;
      dsl: any;
      base?: BlockSchema;
      getOriginalSource: () => Promise<string>;
    }): Promise<Outcome> {
      const { engine, ti, edChatId } = opts;
      const fileId = step.target || initialFileId;
      let resuming = false;
      async function recordCheck(check: VerificationResult) {
        // 修复轮由工具分支保存最终验收，首轮保留原始故障信息。
        if (resuming) return;
        ti.resultSummary = [check.evidence, ...check.errors]
          .filter(Boolean)
          .join('\n');
        await saveChatToolContent(
          edChatId,
          topicId,
          userId,
          opts.action,
          [],
          {
            success: check.passed,
            result: check.passed ? check.evidence : undefined,
            error: check.errors[0],
            verification: check,
            duration: check.duration
          },
          ti.approval,
          step.id
        );
      }
      const fail = async (
        message: string,
        retry = false,
        previewEvidence?: string
      ) => {
        slot.verification = verification(
          previewEvidence ? 'preview' : 'source',
          Date.now() - stepStart,
          previewEvidence,
          message
        );
        if (previewEvidence) slot.verification.runtimePassed = true;
        await recordCheck(slot.verification);
        if (
          retry &&
          !slot.turns.some(
            (turn) =>
              turn.turn !== ti.turn &&
              turn.content === opts.content &&
              turn.resultSummary === message
          )
        ) {
          const source = await getCurrentSourceContext(engine, task);
          retryWith(
            `O: ${message}\n请按原需求基于最新源码修正，不要重复提交同一修改。${source}`
          );
          return 'retry' as const;
        }
        slot.error = message;
        slot.done = true;
        return errResult(message, totalTokens, stepStart, opts.content);
      };
      if (Array.isArray(opts.dsl) || typeof opts.dsl === 'string') {
        const reason = Array.isArray(opts.dsl) ? opts.dsl.join('\n') : opts.dsl;
        return fail(`Vue 转 DSL 失败：${reason}`, true);
      }
      if (!opts.dsl?.id) {
        return fail(
          `Vue 转 DSL 失败：${opts.dsl?.message || '未返回有效文件'}`
        );
      }
      const onTarget = () =>
        getEngine() === engine &&
        fileId &&
        opts.dsl?.id === fileId &&
        engine.current.value?.id === fileId &&
        engine.project.value === initialProject;
      if (!onTarget()) return fail('当前文件与计划目标不一致，已停止写入');
      const styles = readStyles(opts.vueCode);
      const checks = visualChecks(styles, step.verify);
      if (requiredStyles) {
        const missing = styleLoss(requiredStyles, styles);
        if (missing)
          return fail(`修复移除了待验证样式：${missing}，已停止写入`);
      }
      if (
        previewRepair &&
        !retainsTargets(
          previewRepair.required,
          previewTargets(
            opts.dsl,
            checks,
            step.verify,
            initialProject?.platform === 'uniapp'
          ).required
        )
      ) {
        return fail('修复移除了原有的预览检查目标，已停止写入');
      }
      if (
        step.id.startsWith('final_fix_') &&
        menuPaths(engine.current.value!.toDsl()).length &&
        !menuPaths(opts.dsl).length
      ) {
        return fail('修复清空了导航，请保留菜单并替换为实际路由', true);
      }
      if (
        step.id.startsWith('final_fix_') &&
        invalidLocaleWrite(engine.current.value!.toDsl().methods) &&
        !hasCode(opts.dsl.methods, /\$i18n \. locale = /)
      ) {
        return fail('必须保留语言切换并直接给 this.$i18n.locale 赋值', true);
      }
      const beforeApproval = cloneDeep(
        engine.current.value!.toDsl(AGENT_SOURCE_VERSION)
      );
      if (opts.base && !sameJson(beforeApproval, opts.base))
        return fail('解析期间文件内容已更改，已停止写入');
      if (
        transaction.snapshot &&
        !sameJson(transaction.snapshot.applied, beforeApproval)
      )
        return fail('修复期间文件发生变化，停止写入');
      const previousEmpty =
        step.type === 'diff' ? emptyClickHandlers(beforeApproval) : [];
      const empty = emptyClickHandlers(opts.dsl).filter(
        (name) => !previousEmpty.includes(name)
      );
      if (empty.length)
        return fail(
          '点击处理函数为空，请实现实际行为：' + empty.join('、'),
          true
        );
      const bindingError = await blockBindingError(
        engine,
        opts.dsl.nodes,
        step.type === 'diff' ? beforeApproval.nodes : []
      );
      if (bindingError) return fail(bindingError, true);
      const originalSource = await opts.getOriginalSource();
      const blocks = initialProject?.blocks || [];
      const context = { blocks, dsl: opts.dsl };
      const conversionError = (problem: string) => {
        if (problem === conversionFailure) {
          return fail(
            `连续两次转换后检查未通过：${problem}。已停止自动重试，请检查 Vue 转 DSL 和出码过程。`
          );
        }
        conversionFailure = problem;
        return fail(`转换后检查未通过：${problem}`, true);
      };
      const importError = blockImportError(
        originalSource,
        opts.vueCode,
        context
      );
      if (importError) return conversionError(importError);
      if (step.type === 'diff') {
        const loss = referenceLoss(beforeApproval, opts.dsl, opts.vueCode);
        if (loss) return conversionError(loss);
      }
      // 计划中尚有页面结构调整时，在最终验收时按最新路由表统一检查。
      if (
        initialProject &&
        initialProject.platform !== 'uniapp' &&
        (step.type === 'diff' ||
          initialProject.currentFile?.type === 'block') &&
        !allSteps.some((s) =>
          ['createPage', 'updatePage', 'movePage', 'removePage'].includes(
            s.toolName || ''
          )
        )
      ) {
        const before = transaction.snapshot?.before || beforeApproval;
        const issue = newRouteIssue(
          before,
          opts.dsl,
          initialProject.getPages()
        );
        if (issue) return fail(issue, true);
        if (
          initialProject.i18n?.messages?.length &&
          !invalidLocaleWrite(before.methods) &&
          invalidLocaleWrite(opts.dsl.methods)
        ) {
          return fail('语言切换应直接给 this.$i18n.locale 赋值', true);
        }
      }
      const issue = sourceError(step, originalSource, opts.vueCode, context);
      if (issue) return fail(issue, true);
      // 在审批前试出码，区分模型未生成和 Vue → DSL → Vue 转换丢失。
      if (
        (step.verify?.length || styles.size || blocks.length) &&
        initialProject
      ) {
        const converted = await engine.service.genVueContent(
          initialProject.toDsl(),
          {
            ...opts.dsl,
            __VERSION__: AGENT_SOURCE_VERSION
          }
        );
        if (!converted) return fail('转换后无法生成源码，已停止写入');
        const lost = styleLoss(styles, readStyles(converted));
        const problem = lost
          ? `提交源码中存在、转换后缺失的样式：${lost}`
          : missingImports(converted, context) ||
            sourceError(step, originalSource, converted, context);
        if (problem) {
          if (lost) requiredStyles = styles;
          return conversionError(problem);
        }
        conversionFailure = undefined;
      }
      if (isCancelled()) return cancelResult(slot);
      if (!onTarget()) return fail('目标文件已切换，已停止写入');
      // turn 已在多轮循环开头入列（exposeTurn），此处无需重复
      // applyVue / applyDiff 非注册工具，风险恒为 write（见 getApprovalRisk 兜底规则）
      if (!(await approve(opts.ti, opts.action, 'write'))) {
        if (isCancelled()) return cancelResult(slot);
        return fail(opts.rejectMessage);
      }
      if (isCancelled()) return cancelResult(slot);

      if (!onTarget()) return fail('审批期间目标文件已切换，已停止写入');
      if (
        !sameJson(
          beforeApproval,
          engine.current.value!.toDsl(AGENT_SOURCE_VERSION)
        )
      ) {
        return fail('审批期间文件内容已更改，已停止写入以保留新修改');
      }
      if (step.type === 'diff' && !transaction.snapshot)
        baseline = capturePreview(engine, beforeApproval);
      const applied = await opts.engine.applyAI(opts.dsl);
      if (!applied) return fail(Messages.lockedProject.text);
      if (isCancelled()) return cancelResult(slot);

      if (!onTarget()) return fail('目标已切换，无法验证本次写入');
      const expected = cloneDeep(
        engine.current.value!.toDsl(AGENT_SOURCE_VERSION)
      );
      if (codeStep) {
        transaction.snapshot = {
          engine,
          project: engine.project.value,
          before: transaction.snapshot?.before || beforeApproval,
          applied: expected,
          slot
        };
      }
      conflictAnchor = '';
      lastConflict = undefined;
      ti.vue = opts.vueCode;
      ti.dsl = opts.dsl;
      ti.resultSummary = '已应用，等待检查';

      // 回写产出的 Vue 源码和 DSL 到 chat（source 记录改前源码）
      await saveChatArtifacts(
        opts.edChatId,
        topicId,
        userId,
        opts.vueCode,
        opts.dsl,
        originalSource
      );

      // 配置修复后从同一个验收点继续，不重复写入组件，也不跳过源码和预览检查。
      resumeApplied = () => {
        resuming = true;
        return verifyApplied();
      };
      return verifyApplied();

      async function verifyApplied(): Promise<Outcome> {
        if (!onTarget()) return fail('目标已切换，无法验证本次写入');
        const previous = engine.simulator?.rendered?.value;
        const result = await executeTool(
          engine,
          'refresh',
          [],
          TOOL_TIMEOUT_MS,
          signal
        );
        if (isCancelled()) return cancelResult(slot);
        slot.verification = result.verification;
        let outcome: Outcome | undefined;
        if (!result.verification?.passed) {
          outcome = await runtimeFailure(result);
        } else {
          lastFailure = undefined;
          try {
            const saved = await readBackSource(engine, expected, signal);
            if (isCancelled()) return cancelResult(slot);
            const missing = styleLoss(styles, readStyles(saved));
            if (missing)
              return fail(`保存后检查未通过，读回源码缺少样式：${missing}`);
            const issue =
              referenceLoss(opts.dsl, expected) ||
              missingImports(saved, { blocks, dsl: expected }) ||
              sourceError(step, originalSource, saved, {
                blocks,
                dsl: expected
              });
            if (issue) return fail(`保存后检查未通过：${issue}`, true);
            const markers = step.verify?.length
              ? `，已核对 ${step.verify.join('、')}`
              : '';
            const evidence = `${expected.name || fileId} 已读回，源码有变化${markers}；刷新期间未捕获运行时错误`;
            ti.vue = saved;
            const preview = await inspectPreview(
              engine,
              expected,
              previous,
              signal,
              checks,
              { baseline, markers: step.verify }
            );
            if (isCancelled()) return cancelResult(slot);
            if (
              !onTarget() ||
              !sameJson(
                expected,
                engine.current.value!.toDsl(AGENT_SOURCE_VERSION)
              )
            ) {
              return fail(
                '检查期间文件发生变化，请重新确认预览',
                false,
                evidence
              );
            }
            if (preview.status === 'mismatch') {
              const retry = !previewRepair;
              previewRepair ??= previewTargets(
                expected,
                checks,
                step.verify,
                initialProject?.platform === 'uniapp'
              );
              return fail(
                `预览与保存内容不符：${preview.message}。请保留原内容并修复显示问题。`,
                retry,
                evidence
              );
            }
            // 已确认的显示错误不能靠让复验失去目标来绕过。首次预览暂不可用时
            // 保留已读回且运行正常的写入，不能用旧画面证明成功或失败。
            if (previewRepair && preview.status !== 'passed') {
              return fail(
                `预览检查未完成：${preview.message}`,
                false,
                evidence
              );
            }
            slot.verification = verification(
              preview.status === 'passed' ? 'preview' : 'source',
              Date.now() - stepStart,
              `${evidence}；${preview.message}`
            );
            slot.verification.runtimePassed = true;
            if (preview.status !== 'passed')
              slot.verification.previewDeferred = true;
          } catch (e) {
            if (isCancelled()) return cancelResult(slot);
            return fail(`保存后检查失败：${(e as Error).message}`);
          }
        }
        await recordCheck(slot.verification!);
        if (outcome) return outcome;

        slot.content = opts.content;
        slot.done = true;
        return okResult(opts.content, totalTokens, stepStart);
      }
    }

    // 直调仍先创建并保存 editor chat，保留额度、审计和步骤归属。
    if (directMode === 'on' && plannedCall) {
      const attempt = attemptOffset;
      const ti = createEditorTurn(attempt);
      const content = JSON.stringify(plannedCall);
      ti.type = 'tool_call';
      ti.direct = true;
      ti.prompt = stepPrompt;
      ti.content = content;
      ti.toolAction = plannedCall.action;
      ti.toolParams = plannedCall.parameters;
      exposeTurn(ti);

      let chatRes: any;
      try {
        chatRes = await postChat({
          topicId,
          prompt: stepPrompt,
          agent: 'editor',
          stepId: step.id,
          stepMeta: {
            stepId: step.id,
            type: step.type,
            description: step.description,
            target: step.target,
            toolName: step.toolName,
            parameters: plannedCall.parameters,
            verify: step.verify
          },
          attempt: attempt + 1,
          userId: userId || '',
          userName: ''
        });
      } catch (e: any) {
        slot.error = Messages.chatCreateFailed(e.message).text;
        slot.done = true;
        return errResult(slot.error, totalTokens, stepStart);
      }

      directAttempts = 1;
      const edChatId = pickChat(chatRes).chatId;
      await saveChat(edChatId, topicId, userId, content, null, 0, 'Pending');
      if (isCancelled()) return cancelResult(slot);

      const risk = riskOf(plannedCall.action);
      if (risk && !(await approve(ti, plannedCall.action, risk))) {
        ti.toolResult = {
          success: false,
          error: '用户拒绝执行',
          duration: 0
        };
        await saveChatToolContent(
          edChatId,
          topicId,
          userId,
          plannedCall.action,
          plannedCall.parameters,
          ti.toolResult,
          ti.approval,
          step.id,
          { mode: 'on' }
        );
        const rejected = buildRejection(
          slot,
          Messages.userRejectedTool.text,
          content
        );
        if (rejected) return rejected;
      }
      if (isCancelled()) return cancelResult(slot);

      const engine = getEngine()!;
      if (
        (step.id.startsWith('final_fix_') ||
          step.toolName === 'setGlobalAccess') &&
        engine.project.value !== initialProject
      )
        return stop('项目已切换，停止写入');
      const createAction =
        plannedCall.action === 'createPage' ||
        plannedCall.action === 'createBlock';
      const previousIds = createAction
        ? new Set(
            getCreatedFiles(engine, plannedCall.action).map((file) => file.id)
          )
        : undefined;

      // 仅在上一次直调因超时/取消而结果不确定时查重，避免再次创建。
      const uncertainRetry = retrySlot?.turns.some(
        (turn) =>
          turn.toolAction === plannedCall.action &&
          !turn.toolResult?.success &&
          /超时|Aborted/.test(turn.toolResult?.error || '')
      );
      const existing =
        createAction && uncertainRetry
          ? findCreatedFile(engine, plannedCall.action, plannedCall.parameters)
          : null;
      let execResult = existing
        ? {
            success: true,
            action: plannedCall.action,
            result: toCreatedResult(existing),
            duration: 0
          }
        : await executeTool(
            engine,
            plannedCall.action,
            cloneDeep(plannedCall.parameters),
            TOOL_TIMEOUT_MS,
            signal,
            runtimeStep
          );

      // createPage/createBlock 报错但实体已落盘时，按成功恢复，不二次创建。
      if (!execResult.success && createAction) {
        const created = findCreatedFile(
          engine,
          plannedCall.action,
          plannedCall.parameters,
          previousIds
        );
        if (created) {
          execResult = {
            success: true,
            action: plannedCall.action,
            result: toCreatedResult(created),
            duration: execResult.duration
          };
        }
      }

      if ('verification' in execResult) {
        slot.verification = execResult.verification;
        ti.resultSummary =
          slot.verification?.evidence || slot.verification?.errors.join('\n');
      }
      ti.toolResult = execResult;
      await saveChatToolContent(
        edChatId,
        topicId,
        userId,
        plannedCall.action,
        plannedCall.parameters,
        execResult,
        ti.approval,
        step.id,
        { mode: 'on' }
      );
      if (isCancelled()) return cancelResult(slot);

      if (execResult.success) {
        if (
          (plannedCall.action === 'refresh' || globalWrite) &&
          typeof execResult.result === 'string'
        ) {
          const outcome = await runtimeFailure(execResult);
          if (outcome !== 'retry') return outcome;
          slot.content = '';
        } else {
          slot.content = content;
          slot.done = true;
          return okResult(content, totalTokens, stepStart, {
            action: plannedCall.action,
            result: execResult.result
          });
        }
      } else {
        // 写入调用可能已经部分生效，禁止切回 Editor 让 LLM 重复执行。
        if (risk || slot.verification?.passed === false) {
          slot.error = execResult.error || '工具执行结果未知';
          slot.done = true;
          return errResult(slot.error, totalTokens, stepStart, content);
        }
        toolFeedback(execResult);
        slot.content = '';
      }
    }

    for (let turn = 0; turn < MAX_TURNS; turn++) {
      if (isCancelled()) return cancelResult(slot);
      const attempt = attemptOffset + directAttempts + turn;
      const ti = createEditorTurn(attempt);

      // 提前 push，确保首轮流式过程也能立即展示
      exposeTurn(ti);

      // 确定本轮 prompt
      let prompt: string;
      const retry = feedback?.failed;
      if (feedback) {
        prompt = codeStep
          ? retryPrompt + '\n\n' + feedback.prompt
          : feedback.prompt;
        feedback = undefined;
      } else if (turn === 0) {
        prompt = stepPrompt;
      } else {
        prompt = '继续';
      }
      ti.prompt = prompt;

      // 创建 chat
      let chatRes: any;
      try {
        chatRes = await postChat({
          topicId,
          prompt,
          agent: 'editor',
          stepId: step.id,
          stepMeta: {
            stepId: step.id,
            type: step.type,
            description: step.description,
            target: step.target,
            toolName: step.toolName,
            verify: step.verify,
            scopeIds: step.scopeIds,
            parameters: runtimeStep.parameters
          },
          attempt: attempt + 1,
          userId: userId || '',
          userName: ''
        });
      } catch (e: any) {
        console.error('[useEditorStep]', '创建 chat 失败', {
          topicId,
          stepId: step.id,
          stepIdx,
          attempt: attempt + 1,
          error: e?.message || String(e)
        });
        slot.error = Messages.chatCreateFailed(e.message).text;
        slot.done = true;
        return errResult(slot.error!, totalTokens, stepStart);
      }

      const edChatId = pickChat(chatRes).chatId;
      transaction.lastChat = edChatId;
      if (isCancelled()) return cancelResult(slot);

      // 流式调用 LLM
      if (retry) transaction.retries++;
      let result: StreamCompletionResult;
      try {
        result = await streamCompletion(
          topicId,
          edChatId,
          (text) => appendContent(turn, slot, ti, text),
          (r) => {
            ti.reasoning += r;
            slot.reasoning += r;
          }
        );
        if (isCancelled()) return cancelResult(slot);

        const fullContent =
          (turn === 0 ? slot.content : ti.content) || '(空输出)';
        const stepTokens = result.usage?.total_tokens || 0;
        totalTokens += stepTokens;

        const parsed = parseOutput(fullContent);
        const pending = repair;
        if (pending) {
          const params = pending.prepare(parsed.tool);
          if (!params || !parsed.tool) {
            ti.type = 'unknown';
            ti.resultSummary = `只能通过 ${pending.action} 修复已定位的配置函数，请检查参数范围和语法`;
            await saveChat(
              edChatId,
              topicId,
              userId,
              fullContent,
              result,
              stepTokens,
              'Error'
            );
            if (++rejectedRepairs >= 2) return stop(ti.resultSummary);
            retryWith(`O: ${ti.resultSummary}\n${pending.prompt}`);
            continue;
          }
          parsed.tool.parameters = params;
        }

        // 代码步骤不能用普通文本冒充成功，否则会在未应用任何修改时继续 refresh。
        const expectedCodeType =
          step.type === 'diff' || step.type === 'vue_code' ? step.type : null;
        const compatibleToolCall =
          parsed.type === 'tool_call' &&
          !!parsed.tool &&
          (!!pending || CODE_STEP_TOOLS.has(parsed.tool.action));
        if (
          expectedCodeType &&
          parsed.type !== expectedCodeType &&
          !compatibleToolCall
        ) {
          const isPlainText =
            parsed.error === '未找到代码块' && fullContent.length > 0;
          ti.type = isPlainText ? 'text' : 'unknown';
          ti.content = fullContent;
          exposeTurn(ti);
          slot.content = fullContent;
          await saveChat(
            edChatId,
            topicId,
            userId,
            fullContent,
            result,
            stepTokens,
            'Error'
          );
          ti.resultSummary = parsed.error || '输出格式与步骤类型不匹配';
          retryWith(
            `O: 输出格式与步骤类型不匹配\n当前步骤要求输出 ${expectedCodeType}，实际输出 ${parsed.type}。\n\n请按 ${expectedCodeType} 格式重新输出，不要只返回说明文本。`
          );
          continue;
        }

        // 工具步骤不能用任意代码替代。仅运行时失败后的修复允许提交补丁。
        if (
          step.type === 'tool_call' &&
          !ctx.needsRefreshVerify &&
          (parsed.type === 'vue_code' || parsed.type === 'diff')
        ) {
          await saveChat(
            edChatId,
            topicId,
            userId,
            fullContent,
            result,
            stepTokens,
            'Error'
          );
          retryWith(
            `O: 当前步骤只允许调用工具 ${step.toolName}，不能用代码替代。`
          );
          continue;
        }
        // 不允许把失败的验收改成另一个更容易通过的条件。
        if (
          (step.toolName === 'getPreviewValidation' ||
            step.toolName === 'setGlobalAccess' ||
            (step.id.startsWith('final_fix_') && step.toolName)) &&
          (!parsed.tool ||
            !isSameToolCall(
              {
                action: step.toolName,
                parameters: runtimeStep.parameters || []
              },
              parsed.tool.action,
              parsed.tool.parameters
            ))
        ) {
          slot.error =
            step.toolName === 'getPreviewValidation'
              ? '预览检查与计划中的目标或条件不符'
              : '与计划指定工具或参数不符';
          slot.done = true;
          await saveChat(
            edChatId,
            topicId,
            userId,
            fullContent,
            result,
            stepTokens,
            'Error'
          );
          return errResult(slot.error, totalTokens, stepStart);
        }

        // ── 类型分发 ──
        if (parsed.type === 'tool_call' && parsed.tool) {
          ti.type = 'tool_call';
          ti.content = fullContent;
          if (
            parsed.tool.action === 'setGlobalAccess' &&
            step.toolName !== 'setGlobalAccess'
          )
            return stop('禁止计划外启用登录校验');
          ti.toolAction = parsed.tool.action;
          ti.toolParams = parsed.tool.parameters;
          if (
            !pending &&
            step.toolName &&
            step.toolName !== parsed.tool.action &&
            riskOf(parsed.tool.action)
          ) {
            await saveChat(
              edChatId,
              topicId,
              userId,
              fullContent,
              result,
              stepTokens,
              'Error'
            );
            retryWith(`O: 计划指定 ${step.toolName}，禁止调用其他写入工具。`);
            continue;
          }
          const shadowDirect =
            directMode === 'shadow' && plannedCall
              ? {
                  mode: 'shadow' as const,
                  matched: isSameToolCall(
                    plannedCall,
                    parsed.tool.action,
                    parsed.tool.parameters
                  )
                }
              : undefined;
          if (shadowDirect) {
            console.info('[useEditorStep] 直调影子比对', {
              stepId: step.id,
              action: plannedCall?.action,
              matched: shadowDirect.matched
            });
          }

          await saveChat(
            edChatId,
            topicId,
            userId,
            fullContent,
            result,
            stepTokens,
            'Pending'
          );

          // 深拷贝参数，防止 toolRegistry.execute 内部修改原对象
          const execParams = cloneDeep(parsed.tool.parameters);
          const risk = riskOf(parsed.tool.action);
          if (risk) exposeTurn(ti);
          if (risk && !(await approve(ti, parsed.tool.action, risk))) {
            ti.toolResult = {
              success: false,
              error: '用户拒绝执行',
              duration: 0
            };
            await saveChatToolContent(
              edChatId,
              topicId,
              userId,
              parsed.tool.action,
              parsed.tool.parameters,
              ti.toolResult,
              ti.approval,
              step.id,
              shadowDirect
            );
            exposeTurn(ti);
            const rejected = buildRejection(
              slot,
              Messages.userRejectedTool.text,
              fullContent
            );
            if (rejected) return rejected;
          }
          if (isCancelled()) return cancelResult(slot);
          const active = getEngine()!;
          if (
            (step.id.startsWith('final_fix_') ||
              step.toolName === 'setGlobalAccess') &&
            active.project.value !== initialProject
          )
            return stop('项目已切换，停止写入');
          if (
            pending &&
            (!pending.unchanged() ||
              active !== initialEngine ||
              active.current?.value?.id !== initialFileId)
          ) {
            const message = '项目、文件或原配置已变更，停止修复以保留新修改';
            const failed = stop(message);
            ti.toolResult = { success: false, duration: 0, error: message };
            await saveChatToolContent(
              edChatId,
              topicId,
              userId,
              pending.action,
              execParams,
              { ...ti.toolResult, verification: slot.verification },
              ti.approval,
              step.id
            );
            return failed;
          }
          const execResult = await executeTool(
            active,
            parsed.tool.action,
            execParams,
            TOOL_TIMEOUT_MS,
            signal,
            pending ? undefined : runtimeStep,
            !!pending && !globalWrite
          );
          let resumed: Outcome | undefined;
          if (pending && !isCancelled()) {
            repair = undefined;
            rejectedRepairs = 0;
            if (
              !execResult.success ||
              !pending.applied(parsed.tool.parameters) ||
              active.project.value !== initialProject ||
              active.current?.value?.id !== initialFileId
            ) {
              resumed = stop(execResult.error || '修复后的配置读回不一致');
            } else if (globalWrite) {
              slot.verification = execResult.verification;
              if (!slot.verification?.passed)
                resumed = await runtimeFailure(execResult);
              else {
                slot.done = true;
                resumed = okResult(fullContent, totalTokens, stepStart, {
                  action: pending.action,
                  result: true
                });
              }
            } else {
              resumed = await refreshAfterRepair();
            }
            execResult.verification = slot.verification;
            if (resumed !== 'retry' && resumed.error) {
              execResult.success = false;
              execResult.error = resumed.error;
            }
          }
          if (execResult.verification) {
            slot.verification = execResult.verification;
            ti.resultSummary =
              slot.verification.evidence || slot.verification.errors.join('\n');
          }
          if (isCancelled()) return cancelResult(slot);

          ti.toolResult = {
            success: execResult.success,
            result: execResult.result,
            error: execResult.error,
            duration: execResult.duration
          };

          // 回写工具执行结果到 toolContent，供后续步骤的 LLM 上下文使用
          await saveChatToolContent(
            edChatId,
            topicId,
            userId,
            parsed.tool.action,
            parsed.tool.parameters,
            execResult,
            ti.approval,
            step.id,
            shadowDirect
          );

          exposeTurn(ti);

          if (resumed === 'retry') continue;
          if (resumed) return resumed;
          // 已发出的写操作可能部分生效，不能由模型盲目重放。
          if (!execResult.success && (risk || execResult.verification)) {
            slot.error = execResult.error || '验证失败';
            slot.done = true;
            return errResult(slot.error, totalTokens, stepStart, fullContent);
          }

          // tool_call 类型步骤：成功则立即结束
          if (step.type === 'tool_call' && execResult.success) {
            // refresh 工具特殊处理：result 为字符串（非 true）表示检测到运行时错误，需反馈给 LLM 修复
            if (
              (parsed.tool.action === 'refresh' ||
                (globalWrite && parsed.tool.action === step.toolName)) &&
              typeof execResult.result === 'string'
            ) {
              const outcome = await runtimeFailure(execResult);
              if (outcome !== 'retry') return outcome;
              continue;
            }

            // 若步骤指定了目标工具（step.toolName），且当前调用的不是目标工具，
            // 说明 LLM 正在为修复错误而调用辅助工具（如 getCurrentFileContent），
            // 此时不应结束步骤，而是继续循环让 LLM 完成修复
            if (step.toolName && parsed.tool.action !== step.toolName) {
              toolFeedback(execResult);
              continue;
            }

            slot.content = fullContent;
            slot.done = true;
            return okResult(fullContent, totalTokens, stepStart, {
              action: parsed.tool.action,
              result: execResult.result
            });
          }

          // 工具执行后，将反馈传给下一轮
          toolFeedback(execResult);
          continue;
        }

        if (parsed.type === 'vue_code' && parsed.code) {
          ti.type = 'vue_code';
          ti.content = fullContent;

          await saveChat(
            edChatId,
            topicId,
            userId,
            fullContent,
            result,
            stepTokens,
            'Pending'
          );

          try {
            const engine = getEngine()!;
            const projectDsl = engine.project.value?.toDsl();
            if (!projectDsl) throw new Error(Messages.projectNotReady.text);

            const curDsl = cloneDeep(
              engine.current.value?.toDsl(AGENT_SOURCE_VERSION)
            );
            const blockDsl = await engine.service.parseVue(projectDsl as any, {
              id: curDsl?.id || 'ai_gen',
              name: curDsl?.name || 'AiGenFile',
              source: parsed.code
            });

            const outcome = await approveAndApply({
              ti,
              content: fullContent,
              edChatId,
              action: 'applyVue',
              rejectMessage: Messages.userRejectedVue.text,
              engine,
              vueCode: parsed.code,
              dsl: blockDsl,
              base: curDsl,
              getOriginalSource: async () => {
                try {
                  return (
                    (await engine.service.genVueContent(
                      projectDsl as any,
                      curDsl as any
                    )) || ''
                  );
                } catch {
                  return '';
                }
              }
            });
            if (outcome === 'retry') continue;
            return outcome;
          } catch (e: any) {
            // 必须回写槽位错误与完成标记，否则上层 toStepRecord 会丢失失败信息
            console.error('[useEditorStep]', 'Vue→DSL 转换失败', {
              topicId,
              stepId: step.id,
              stepIdx,
              turn,
              error: e.message
            });
            const message = Messages.vueToDslFailed(e.message).text;
            await saveChatToolContent(
              edChatId,
              topicId,
              userId,
              'applyVue',
              [],
              {
                success: false,
                error: message,
                duration: Date.now() - stepStart
              },
              ti.approval,
              step.id
            );
            slot.error = message;
            slot.done = true;
            return errResult(message, totalTokens, stepStart, fullContent);
          }
        }

        if (
          parsed.type === 'diff' &&
          parsed.patches &&
          parsed.patches.length > 0
        ) {
          ti.type = 'diff';
          ti.content = fullContent;

          await saveChat(
            edChatId,
            topicId,
            userId,
            fullContent,
            result,
            stepTokens,
            'Pending'
          );

          try {
            const engine = getEngine()!;
            const projectDsl = engine.project.value?.toDsl();
            const curDsl = cloneDeep(
              engine.current.value?.toDsl(AGENT_SOURCE_VERSION)
            );
            if (!projectDsl || !curDsl)
              throw new Error(Messages.fileNotReady.text);

            const originalVue = await engine.service.genVueContent(
              projectDsl as any,
              curDsl as any
            );
            if (!originalVue) throw new Error(Messages.sourceUnavailable.text);

            const patched = applyPatches(
              originalVue,
              parsed.patches,
              step.scopeIds
            );
            if (patched.error !== undefined) {
              const message = patched.error;
              ti.resultSummary = message;
              await saveChatToolContent(
                edChatId,
                topicId,
                userId,
                'applyDiff',
                [],
                {
                  success: false,
                  error: message,
                  duration: Date.now() - stepStart
                },
                ti.approval,
                step.id
              );
              if (lastConflict === message + patched.search) {
                return stop('重复的补丁定位错误，已停止重试：' + message);
              }
              lastConflict = message + patched.search;
              if (patched.count > 1) conflictAnchor ||= patched.search;
              retryWith(
                [
                  'O: diff 执行失败，' + message,
                  '失败的 SEARCH：',
                  patched.search.slice(0, 4000),
                  '整组补丁未写入。请补充唯一上下文或限定父节点，重新提交完整补丁，只修改原任务。',
                  sourceContext(originalVue, task, patched.search)
                ].join('\n')
              );
              continue;
            }
            const modifiedVue = patched.source;
            if (
              conflictAnchor &&
              !parsed.patches.some(
                ({ search, replace }) =>
                  search !== replace &&
                  (search.includes(conflictAnchor) ||
                    conflictAnchor.includes(search))
              )
            ) {
              throw new Error('重试未覆盖原冲突片段，已停止无关写入');
            }
            const newDsl = await engine.service.parseVue(projectDsl as any, {
              id: curDsl?.id || 'ai_gen',
              name: curDsl?.name || 'AiGenFile',
              source: modifiedVue
            });
            const outcome = await approveAndApply({
              ti,
              content: fullContent,
              edChatId,
              action: 'applyDiff',
              rejectMessage: Messages.userRejectedDiff.text,
              engine,
              vueCode: modifiedVue,
              dsl: newDsl,
              base: curDsl,
              getOriginalSource: async () => originalVue
            });
            if (outcome === 'retry') continue;
            return outcome;
          } catch (e: any) {
            const message = Messages.diffApplyFailed(e.message).text;
            await saveChatToolContent(
              edChatId,
              topicId,
              userId,
              'applyDiff',
              [],
              {
                success: false,
                error: message,
                duration: Date.now() - stepStart
              },
              ti.approval,
              step.id
            );
            ti.resultSummary = message;
            // 必须回写槽位错误与完成标记，否则上层 toStepRecord 会丢失失败信息
            console.error('[useEditorStep]', 'Diff 应用失败', {
              topicId,
              stepId: step.id,
              stepIdx,
              turn,
              error: e.message
            });
            slot.error = message;
            slot.done = true;
            return errResult(message, totalTokens, stepStart, fullContent);
          }
        }

        // 文本输出 / 未知
        const isText =
          parsed.error === '未找到代码块' && fullContent.length > 0;
        ti.type = isText ? 'text' : 'unknown';
        ti.content = fullContent;
        exposeTurn(ti);
        slot.content = fullContent;

        const unknownError =
          step.type === 'tool_call'
            ? parsed.error || '无法识别输出格式'
            : isText
              ? null
              : parsed.error || '无法识别输出格式';
        // tool_call 步骤输出格式无法识别：反馈 LLM 重试（与 vue_code/diff 解析失败一致），
        // 避免一次格式错误直接判死；重试期间不标记完成
        if (step.type === 'tool_call' && unknownError) {
          await saveChat(
            edChatId,
            topicId,
            userId,
            fullContent,
            result,
            stepTokens,
            'Error'
          );
          retryWith(
            `O: 输出格式无法识别\n错误信息:\n${unknownError}\n\n请重新输出工具调用 JSON，格式为 {\"action\": \"工具名\", \"parameters\": [...]}，parameters 必须为数组（无参数时为空数组 []）。`
          );
          continue;
        }

        // 未知输出须回写槽位错误，保证导出/trace 与状态条一致（否则误记为完成）
        slot.done = true;
        if (unknownError) slot.error = unknownError;

        await saveChat(
          edChatId,
          topicId,
          userId,
          fullContent,
          result,
          stepTokens,
          isText ? 'Success' : 'Error'
        );

        return {
          content: fullContent,
          error: unknownError,
          tokens: totalTokens,
          duration: Date.now() - stepStart
        };
      } catch (e: any) {
        // 本轮兜底错误：记录步骤上下文便于排查（SSE 中断/超时/异常均落于此）
        console.error('[useEditorStep]', '步骤执行失败', {
          topicId,
          stepId: step.id,
          stepIdx,
          turn,
          error: e?.message || String(e),
          stack: e?.stack
        });
        slot.error = e?.message || String(e);
        ti.resultSummary = slot.error || '流式请求失败';
        slot.done = true;
        return errResult(ti.resultSummary, totalTokens, stepStart);
      }
    }

    // 超过 MAX_TURNS
    const lastTurn = slot.turns[slot.turns.length - 1];
    const maxTurnsError = [
      Messages.maxTurnsReached(MAX_TURNS).text,
      lastTurn?.toolResult?.success
        ? undefined
        : lastTurn?.resultSummary || slot.verification?.errors[0]
    ]
      .filter(Boolean)
      .join('。');
    slot.error = maxTurnsError;
    slot.done = true;
    return errResult(maxTurnsError, totalTokens, stepStart);
  }

  return { executeEditorStep };
}

// ── 内部辅助 ──

function okResult(
  content: string,
  tokens: number,
  start: number,
  toolResult?: StepExecutionResult['toolResult']
): StepExecutionResult {
  return {
    content,
    error: null,
    tokens,
    duration: Date.now() - start,
    toolResult: toolResult ?? null
  };
}

function errResult(
  error: string,
  tokens: number,
  start: number,
  content = ''
): StepExecutionResult {
  return { content, error, tokens, duration: Date.now() - start };
}
