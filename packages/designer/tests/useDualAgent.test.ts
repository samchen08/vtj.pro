import { describe, expect, it, vi } from 'vitest';
import { reactive, ref } from 'vue';
import { useDualAgent } from '../src/components/widgets/agent/composables/useDualAgent';
import type {
  ConversationRound,
  DualAgentApi,
  DualAgentInfrastructure,
  DualAgentState
} from '../src/components/widgets/agent/types/agent';

function createInfra() {
  const token = ref('');
  const model = ref('auto');
  const existingTopicId = ref('');
  const statusText = ref('');
  const statusType = ref<'info' | 'warning' | 'success' | 'danger'>('info');
  const engine = {
    state: {
      streaming: false,
      getLLMById: vi.fn(() => 'llm-info')
    },
    project: { value: { toDsl: () => ({}) } },
    current: { value: { toDsl: () => ({}) } },
    toolRegistry: { generateToolDescriptions: () => [] }
  };
  const infra = {
    token,
    model,
    existingTopicId,
    setTopicId: vi.fn(),
    getEngine: () => engine as any,
    registerTools: vi.fn(),
    abortSse: vi.fn(),
    access: { getData: () => ({ id: 'u1', name: 'Alice' }) } as any,
    statusText,
    statusType,
    setStatus: vi.fn((message: { text: string; type: any }) => {
      statusText.value = message.text;
      statusType.value = message.type;
    })
  };
  return { infra, engine };
}

function createApi(): DualAgentApi {
  return {
    postTopic: vi.fn(async () => ({
      topic: { id: 't1', userId: 'u1' },
      chat: { id: 'c1' }
    })),
    postChat: vi.fn(async () => ({ chat: { id: 'c2' } })),
    executeArchitectPlan: vi.fn(async () => {}),
    retryEditorPlan: vi.fn(async () => {}),
    resumeEditorPlan: vi.fn(async () => {}),
    retrySummary: vi.fn(async () => {})
  };
}

function createState(): DualAgentState {
  return { conversationRounds: ref<ConversationRound[]>([]) };
}

function createRound(): ConversationRound {
  return reactive({
    id: 'r1',
    userMessage: '创建页面',
    architectChatId: 'c1',
    architectPlan: { intent: '旧计划', safety: 'readonly', steps: [] },
    architectAnswer: '旧回答',
    architectStreamText: '旧文本',
    reasoningText: '旧推理',
    editorResults: [
      {
        stepIdx: 0,
        step: { id: 's1', type: 'text', description: '步骤' },
        content: '',
        reasoning: '',
        error: null,
        done: true,
        turns: []
      }
    ],
    summaryText: '旧总结',
    summaryReasoning: '',
    summaryError: '旧错误',
    summaryAttempt: 1
  });
}

describe('useDualAgent', () => {
  it('validates token before starting a new conversation', async () => {
    const { infra } = createInfra();
    const api = createApi();
    const state = createState();
    const { startDualAgent } = useDualAgent(infra, api, state, () => 'hi');

    await startDualAgent();

    expect(infra.statusText.value).toBe('请先获取 Token');
    expect(infra.statusType.value).toBe('danger');
    expect(api.postTopic).not.toHaveBeenCalled();
    expect(api.postChat).not.toHaveBeenCalled();
    expect(api.executeArchitectPlan).not.toHaveBeenCalled();
  });

  it('validates the prompt before starting a new conversation', async () => {
    const { infra } = createInfra();
    infra.token.value = 'tk';
    const api = createApi();
    const state = createState();
    const { startDualAgent } = useDualAgent(infra, api, state);

    await startDualAgent();

    expect(infra.statusText.value).toBe('请输入消息或上传文件');
    expect(api.postTopic).not.toHaveBeenCalled();
  });

  it('starts a new topic and runs the architect plan', async () => {
    const { infra, engine } = createInfra();
    infra.token.value = 'tk';
    const api = createApi();
    const state = createState();
    const { running, startDualAgent } = useDualAgent(
      infra,
      api,
      state,
      () => '创建一个页面'
    );

    await startDualAgent();

    const topicCall = (api.postTopic as any).mock.calls[0]!;
    expect(topicCall[0]).toMatchObject({
      model: 'auto',
      prompt: '创建一个页面',
      agent: 'architect',
      userId: 'u1',
      userName: 'Alice'
    });
    expect(infra.setTopicId).toHaveBeenCalledWith('t1');
    expect(state.conversationRounds.value).toHaveLength(1);
    expect(state.conversationRounds.value[0].architectChatId).toBe('c1');
    expect(api.executeArchitectPlan).toHaveBeenCalledTimes(1);
    const planCall = (api.executeArchitectPlan as any).mock.calls[0];
    expect(planCall[0]).toBe('t1');
    expect(planCall[1]).toBe('c1');
    expect(planCall[2]).toBe('u1');
    expect(planCall[4]).toBe('创建一个页面');
    expect(running.value).toBe(false);
    expect(engine.state.streaming).toBe(false);
    expect(infra.registerTools).toHaveBeenCalledTimes(1);
  });

  it('requires a topic id before continuing a conversation', async () => {
    const { infra } = createInfra();
    infra.token.value = 'tk';
    const api = createApi();
    const state = createState();
    const { continueConversation } = useDualAgent(
      infra,
      api,
      state,
      () => '追加问题'
    );

    await continueConversation();

    expect(infra.statusText.value).toBe('请输入 Topic ID');
    expect(api.postTopic).not.toHaveBeenCalled();
    expect(api.postChat).not.toHaveBeenCalled();
  });

  it('续聊携带实时结构，不携带区块源码和接口配置', async () => {
    const { infra, engine } = createInfra();
    infra.token.value = 'token';
    infra.existingTopicId.value = 'topic';
    Object.assign(engine.project.value, {
      homepage: 's',
      getPages: () => [{ id: 's', name: 'Splash', routePath: '/start' }],
      blocks: [
        {
          id: 'b',
          name: 'PostCard',
          filePath: 'PostCard',
          dsl: { code: 'private' }
        }
      ],
      apis: [{ id: 'a', name: 'list', headers: 'private' }]
    });
    const api = createApi();
    await useDualAgent(
      infra,
      api,
      createState(),
      () => '完善应用'
    ).continueConversation();
    const { stepMeta } = vi.mocked(api.postChat).mock.calls[0][0];
    expect(stepMeta?.projectSnapshot).toMatchObject({
      homepage: 's',
      pages: [{ name: 'Splash', id: 's', route: '/start' }],
      blocks: [
        { id: 'b', name: 'PostCard', importPath: '@/components/PostCard.vue' }
      ],
      apis: [{ name: 'list' }]
    });
    expect(JSON.stringify(stepMeta)).not.toContain('private');
  });

  it('继续旧话题已失败的同名创建时重新规划，不能盲目执行同一工具', async () => {
    const { infra, engine } = createInfra();
    infra.token.value = 'token';
    infra.existingTopicId.value = 'topic';
    Object.assign(engine.project.value, {
      getPages: () => [{ id: 's', name: 'Splash' }]
    });
    const api = createApi();
    const state = createState();
    const round = createRound();
    round.editorResults[0].error = '页面名称【Splash】已经存在';
    round.editorResults[0].turns = [
      {
        turn: 0,
        type: 'tool_call',
        content: '',
        reasoning: '',
        toolAction: 'createPage',
        toolParams: [{ name: 'Splash' }]
      }
    ];
    state.conversationRounds.value.push(round);
    await useDualAgent(
      infra,
      api,
      state,
      () => '继续上次未完成的任务'
    ).continueConversation();
    expect(api.retryEditorPlan).not.toHaveBeenCalled();
    expect(api.executeArchitectPlan).toHaveBeenCalledOnce();
    expect(
      vi.mocked(api.postChat).mock.calls[0][0].stepMeta?.projectSnapshot
        ?.pages[0].id
    ).toBe('s');
  });

  it('continues a conversation on the existing topic', async () => {
    const { infra } = createInfra();
    infra.token.value = 'tk';
    infra.existingTopicId.value = 't-9';
    const api = createApi();
    const state = createState();
    const { continueConversation } = useDualAgent(
      infra,
      api,
      state,
      () => '继续修改'
    );

    await continueConversation();

    const chatCall = (api.postChat as any).mock.calls[0]!;
    expect(chatCall[0]).toMatchObject({
      topicId: 't-9',
      prompt: '继续修改',
      agent: 'architect'
    });
    expect(state.conversationRounds.value).toHaveLength(1);
    expect(state.conversationRounds.value[0].architectChatId).toBe('c2');
    const planCall = (api.executeArchitectPlan as any).mock.calls[0];
    expect(planCall[0]).toBe('t-9');
  });

  it('abortAll cancels the flow controller and aborts SSE', async () => {
    const { infra } = createInfra();
    infra.token.value = 'tk';
    const api = createApi();
    // 保持 executeArchitectPlan 未完成，以便在流程运行中触发 abort
    let release: () => void = () => {};
    api.executeArchitectPlan = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          release = resolve;
        })
    );
    const state = createState();
    const { startDualAgent, abortAll } = useDualAgent(
      infra,
      api,
      state,
      () => '任务'
    );

    const promise = startDualAgent();
    await new Promise((r) => setTimeout(r, 0));
    abortAll();

    expect(infra.abortSse).toHaveBeenCalledTimes(1);
    const signal = (api.executeArchitectPlan as any).mock.calls[0][6];
    expect(signal.aborted).toBe(true);
    release();
    await promise;
  });

  it('rejects retry when no round exists', async () => {
    const { infra } = createInfra();
    infra.token.value = 'tk';
    const api = createApi();
    const state = createState();
    const { retryLastRound } = useDualAgent(infra, api, state, () => '');

    await retryLastRound();

    expect(infra.statusText.value).toBe('没有可重试的轮次');
    expect(api.executeArchitectPlan).not.toHaveBeenCalled();
  });

  it('rejects retry when the topic id is missing', async () => {
    const { infra } = createInfra();
    infra.token.value = 'tk';
    const api = createApi();
    const state = createState();
    state.conversationRounds.value.push(createRound());
    const { retryLastRound } = useDualAgent(infra, api, state, () => '');

    await retryLastRound();

    expect(infra.statusText.value).toBe('缺少 Topic ID，无法重试');
    expect(api.executeArchitectPlan).not.toHaveBeenCalled();
  });

  it('retries the last round with reset state', async () => {
    const { infra } = createInfra();
    infra.token.value = 'tk';
    infra.existingTopicId.value = 't-9';
    const api = createApi();
    const state = createState();
    const round = createRound();
    round.summaryError = '';
    state.conversationRounds.value.push(round);
    const { retryLastRound } = useDualAgent(infra, api, state, () => '');

    await retryLastRound();

    expect(round.architectPlan).toBeNull();
    expect(round.architectAnswer).toBe('');
    expect(round.architectStreamText).toBe('');
    expect(round.editorResults).toHaveLength(0);
    expect(round.summaryText).toBe('');
    expect(round.summaryError).toBe('');
    expect(api.executeArchitectPlan).toHaveBeenCalledTimes(1);
    const planCall = (api.executeArchitectPlan as any).mock.calls[0];
    expect(planCall[0]).toBe('t-9');
    expect(planCall[1]).toBe('c1');
    expect(planCall[4]).toBe('创建页面');
  });

  it('retries only the failed editor step', async () => {
    const { infra } = createInfra();
    infra.token.value = 'tk';
    infra.existingTopicId.value = 't-9';
    const api = createApi();
    const state = createState();
    const round = createRound();
    round.summaryError = '';
    round.editorResults[0].error = '执行失败';
    state.conversationRounds.value.push(round);
    const { retryLastRound } = useDualAgent(infra, api, state, () => '');

    await retryLastRound();

    expect(api.retryEditorPlan).toHaveBeenCalledTimes(1);
    expect(api.executeArchitectPlan).not.toHaveBeenCalled();
    expect((api.retryEditorPlan as any).mock.calls[0][5]).toBe(0);
  });

  it('retries only summary generation when the summary failed', async () => {
    const { infra } = createInfra();
    infra.token.value = 'tk';
    infra.existingTopicId.value = 't-9';
    const api = createApi();
    const state = createState();
    const round = createRound();
    state.conversationRounds.value.push(round);
    const { retryLastRound } = useDualAgent(infra, api, state, () => '');

    await retryLastRound();

    expect(api.retrySummary).toHaveBeenCalledTimes(1);
    expect(api.executeArchitectPlan).not.toHaveBeenCalled();
  });

  it('exposes flow errors through the status text', async () => {
    const { infra, engine } = createInfra();
    infra.token.value = 'tk';
    const api = createApi();
    api.postTopic = vi.fn(async () => {
      throw new Error('接口失败');
    });
    const state = createState();
    const { running, startDualAgent } = useDualAgent(
      infra,
      api,
      state,
      () => '任务'
    );

    await startDualAgent();

    expect(infra.statusText.value).toBe('错误: 接口失败');
    expect(infra.statusType.value).toBe('danger');
    expect(running.value).toBe(false);
    expect(engine.state.streaming).toBe(false);
  });

  it('retries a failed initial request with the original prompt and request id', async () => {
    const { infra } = createInfra();
    infra.token.value = 'tk';
    const api = createApi();
    (api.postTopic as any)
      .mockRejectedValueOnce(new Error('网络异常'))
      .mockResolvedValueOnce({
        topic: { id: 't1', userId: 'u1' },
        chat: { id: 'c1' }
      });
    const state = createState();
    const promptBuilder = vi
      .fn()
      .mockReturnValueOnce('原始请求')
      .mockReturnValue('');
    const { startDualAgent, retryLastRound } = useDualAgent(
      infra,
      api,
      state,
      promptBuilder
    );

    await startDualAgent();
    await retryLastRound();

    expect(api.postTopic).toHaveBeenCalledTimes(2);
    const [firstBody] = (api.postTopic as any).mock.calls[0];
    const [retryBody] = (api.postTopic as any).mock.calls[1];
    expect(retryBody.prompt).toBe('原始请求');
    expect(retryBody.requestId).toBe(firstBody.requestId);
    expect(state.conversationRounds.value).toHaveLength(1);
  });

  it('retries a failed continue submission even when old rounds exist', async () => {
    const { infra } = createInfra();
    infra.token.value = 'tk';
    infra.existingTopicId.value = 't-1';
    const api = createApi();
    (api.postChat as any)
      .mockRejectedValueOnce(new Error('网络异常'))
      .mockResolvedValueOnce({ chat: { id: 'c2' } });
    const state = createState();
    state.conversationRounds.value.push(createRound());
    const { continueConversation, retryLastRound, userMessage } = useDualAgent(
      infra,
      api,
      state,
      () => '修改按钮颜色'
    );
    userMessage.value = '修改按钮颜色';

    await continueConversation();

    // 提交阶段失败：轮次未新增、用户输入保留、旧轮次不被误当作重试目标
    expect(api.postChat).toHaveBeenCalledTimes(1);
    expect(state.conversationRounds.value).toHaveLength(1);
    expect(userMessage.value).toBe('修改按钮颜色');
    expect(infra.statusText.value).toContain('网络异常');

    await retryLastRound();

    // 应重新提交本次请求，而非重试旧轮次（旧轮次 summaryError 非空，修复前会错走 retrySummary）
    expect(api.postChat).toHaveBeenCalledTimes(2);
    expect(api.retrySummary).not.toHaveBeenCalled();
    // 重试成功后按新轮次正常执行规划（仅 1 次，不重复触发旧轮次的重试）
    expect(api.executeArchitectPlan).toHaveBeenCalledTimes(1);
    const [firstBody] = (api.postChat as any).mock.calls[0];
    const [retryBody] = (api.postChat as any).mock.calls[1];
    expect(retryBody.prompt).toBe('修改按钮颜色');
    expect(retryBody.requestId).toBe(firstBody.requestId);
    expect(state.conversationRounds.value).toHaveLength(2);
  });

  it('does not resubmit when execution fails after the round was created', async () => {
    const { infra } = createInfra();
    infra.token.value = 'tk';
    infra.existingTopicId.value = 't-9';
    const api = createApi();
    api.executeArchitectPlan = vi
      .fn()
      .mockRejectedValueOnce(new Error('规划失败'))
      .mockResolvedValue(undefined);
    const state = createState();
    const { startDualAgent, retryLastRound } = useDualAgent(
      infra,
      api,
      state,
      () => '创建页面'
    );

    await startDualAgent();

    expect(api.postTopic).toHaveBeenCalledTimes(1);
    expect(state.conversationRounds.value).toHaveLength(1);
    expect(infra.statusText.value).toContain('规划失败');

    await retryLastRound();

    // 执行阶段失败只重跑规划，不重复提交话题/消息
    expect(api.postTopic).toHaveBeenCalledTimes(1);
    expect(api.postChat).not.toHaveBeenCalled();
    expect(api.executeArchitectPlan).toHaveBeenCalledTimes(2);
    expect(state.conversationRounds.value).toHaveLength(1);
  });

  it('clears the user message after a successful submission', async () => {
    const { infra } = createInfra();
    infra.token.value = 'tk';
    const api = createApi();
    const state = createState();
    const { startDualAgent, userMessage } = useDualAgent(
      infra,
      api,
      state,
      () => '创建页面'
    );
    userMessage.value = '创建页面';

    await startDualAgent();

    expect(userMessage.value).toBe('');
  });

  it('marks cancelled after abortAll and resets it on a new flow', async () => {
    const { infra } = createInfra();
    infra.token.value = 'tk';
    const api = createApi();
    // 第一次流程保持 executeArchitectPlan 未完成，以便在流程运行中触发 abort；
    // 后续调用立即完成（useDualAgent 内部已解构引用，不能替换整个 mock）
    let release: () => void = () => {};
    api.executeArchitectPlan = vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise<void>((resolve) => {
            release = resolve;
          })
      )
      .mockImplementation(async () => {});
    const state = createState();
    const { startDualAgent, abortAll, cancelled } = useDualAgent(
      infra,
      api,
      state,
      () => '任务'
    );

    const promise = startDualAgent();
    await new Promise((r) => setTimeout(r, 0));
    expect(cancelled.value).toBe(false);
    abortAll();
    release();
    await promise;
    expect(cancelled.value).toBe(true);

    // 新一轮流程开始并正常结束后，取消状态复位
    await startDualAgent();
    expect(cancelled.value).toBe(false);
  });

  it('uses the custom label when resuming the architect round', async () => {
    const { infra } = createInfra();
    infra.token.value = 'tk';
    infra.existingTopicId.value = 't-9';
    const api = createApi();
    const state = createState();
    const round = createRound();
    round.summaryError = '';
    state.conversationRounds.value.push(round);
    const { retryLastRound } = useDualAgent(infra, api, state, () => '');

    await retryLastRound('恢复');

    expect(infra.statusText.value).toBe('恢复 Architect 规划...');
    expect(api.executeArchitectPlan).toHaveBeenCalledTimes(1);
    const planCall = (api.executeArchitectPlan as any).mock.calls[0];
    expect(planCall[1]).toBe('c1');
  });

  it('rejects resume when no round exists', async () => {
    const { infra } = createInfra();
    infra.token.value = 'tk';
    const api = createApi();
    const state = createState();
    const { resumeLastRound } = useDualAgent(infra, api, state, () => '');

    await resumeLastRound();

    expect(infra.statusText.value).toBe('没有可恢复的轮次');
    expect(api.resumeEditorPlan).not.toHaveBeenCalled();
    expect(api.executeArchitectPlan).not.toHaveBeenCalled();
  });

  it('resumes the architect planning when canceled during planning', async () => {
    const { infra } = createInfra();
    infra.token.value = 'tk';
    infra.existingTopicId.value = 't-9';
    const api = createApi();
    const state = createState();
    const round = createRound();
    round.architectPlan = null;
    round.editorResults = [];
    state.conversationRounds.value.push(round);
    const { resumeLastRound } = useDualAgent(infra, api, state, () => '');

    await resumeLastRound();

    expect(infra.statusText.value).toBe('恢复 Architect 规划...');
    expect(api.executeArchitectPlan).toHaveBeenCalledTimes(1);
    expect(api.resumeEditorPlan).not.toHaveBeenCalled();
    const planCall = (api.executeArchitectPlan as any).mock.calls[0];
    expect(planCall[1]).toBe('c1');
  });

  it('resumes from the editor breakpoint when canceled mid-execution', async () => {
    const { infra } = createInfra();
    infra.token.value = 'tk';
    infra.existingTopicId.value = 't-9';
    const api = createApi();
    const state = createState();
    const round = createRound();
    round.summaryError = '';
    round.architectPlan = {
      intent: '创建页面',
      safety: 'write',
      steps: [{ id: 's1', type: 'text', description: '步骤' }]
    };
    round.editorResults[0].aborted = true;
    round.editorResults[0].content = '部分流内容';
    state.conversationRounds.value.push(round);
    const { resumeLastRound } = useDualAgent(infra, api, state, () => '');

    await resumeLastRound();

    expect(api.resumeEditorPlan).toHaveBeenCalledTimes(1);
    expect(api.executeArchitectPlan).not.toHaveBeenCalled();
    const resumeCall = (api.resumeEditorPlan as any).mock.calls[0];
    expect(resumeCall[0]).toBe('t-9');
    // 第 5 个参数为 reactive round，architectPlan 保留已生成的计划
    expect(resumeCall[4].architectPlan.intent).toBe('创建页面');
  });
});
