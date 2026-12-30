import { describe, expect, it, vi, beforeEach } from 'vitest';
import { reactive, ref } from 'vue';
import { ToolRegistry } from '../src/framework';
import { useArchitectPlan } from '../src/components/widgets/agent/composables/useArchitectPlan';
import { buildSummaryPrompt } from '../src/components/widgets/agent/utils/summary';
import type {
  ConversationRound,
  EditorStepResult,
  PlanResult,
  StreamCompletionResult
} from '../src/components/widgets/agent/types/agent';

vi.mock('../src/components/widgets/agent/utils/summary', () => ({
  buildSummaryPrompt: vi.fn(() => 'summary prompt')
}));

beforeEach(() => {
  // 模块级 mock 的调用计数跨用例累积，需要单独清理
  vi.mocked(buildSummaryPrompt).mockClear();
});

function createStreamResult(
  overrides: Partial<StreamCompletionResult> = {}
): StreamCompletionResult {
  return {
    done: vi.fn(),
    reasoning: '',
    usage: null,
    modelUsed: '',
    reasoningTime: 0,
    ...overrides
  };
}

function createDeps(overrides: Record<string, any> = {}) {
  const statusText = ref('');
  const statusType = ref<'info' | 'warning' | 'success' | 'danger'>('info');
  const callLog: [string, any][] = [];
  const deps = {
    streamCompletion: vi.fn(async () => createStreamResult()),
    postChat: vi.fn(async (body: any) => {
      callLog.push(['postChat', body]);
      return { chat: { id: 'summary-chat' } };
    }),
    saveChat: vi.fn(async (body: any) => {
      callLog.push(['saveChat', body]);
      return {};
    }),
    updateTopic: vi.fn(async (body: any) => {
      callLog.push(['updateTopic', body]);
      return {};
    }),
    saveTrace: vi.fn(async (body: any) => {
      callLog.push(['saveTrace', body]);
      return {};
    }),
    setStatus: vi.fn((message: { text: string; type: any }) => {
      statusText.value = message.text;
      statusType.value = message.type;
    }),
    executeEditorStep: vi.fn(async () => ({
      content: '',
      error: null,
      tokens: 0,
      duration: 10
    })),
    ...overrides
  };
  return { ...deps, statusText, statusType, callLog };
}

function createRound(overrides: Partial<ConversationRound> = {}) {
  return reactive<ConversationRound>({
    id: 'round_1',
    userMessage: '消息',
    architectChatId: '',
    architectPlan: null,
    architectAnswer: '',
    architectStreamText: '',
    reasoningText: '',
    editorResults: [],
    summaryText: '',
    summaryReasoning: '',
    summaryError: '',
    summaryAttempt: 0,
    ...overrides
  });
}

const PLAN_JSON = JSON.stringify({
  intent: '创建页面',
  safety: 'write',
  steps: [
    { id: 's1', type: 'text', description: '创建模板' },
    { id: 's2', type: 'diff', description: '修改样式' }
  ]
});

function planStreamResult(): StreamCompletionResult {
  return createStreamResult({ usage: { total_tokens: 20 } });
}

describe('useArchitectPlan.executeArchitectPlan', () => {
  it('模型重复提交写计划时按现有失败记录回答，保存只读结果供回放', async () => {
    const deps = createDeps({
      getPreviousRound: () =>
        createRound({ architectError: 'active 参数不合法' }),
      streamCompletion: vi.fn(async (_t, _c, onChunk) => {
        onChunk(PLAN_JSON);
        return planStreamResult();
      })
    });
    const prompt = '上一个任务怎么失败了';
    const round = createRound({ userMessage: prompt });
    await useArchitectPlan(deps).executeArchitectPlan(
      'topic',
      'chat',
      'user',
      'trace',
      prompt,
      round
    );
    expect(deps.executeEditorStep).not.toHaveBeenCalled();
    expect(round.architectAnswer).toContain('未执行任何编辑步骤');
    expect(round.architectAnswer).toContain('active 参数不合法');
    const saved = deps.saveChat.mock.calls[1][0];
    expect(saved.status).toBe('Success');
    expect(JSON.parse(saved.content)).toMatchObject({
      steps: [],
      safety: 'readonly'
    });
  });

  it('追问失败原因时拦截写入计划，只接受纠正后的回答', async () => {
    const outputs = [PLAN_JSON, '{"answer":"规划校验失败，未执行写入。"}'];
    const deps = createDeps({
      streamCompletion: vi.fn(async (_t, _c, onChunk) => {
        onChunk(outputs.shift());
        return planStreamResult();
      })
    });
    const prompt = '上一个任务怎么失败了';
    const round = createRound({ userMessage: prompt });
    await useArchitectPlan(deps).executeArchitectPlan(
      'topic',
      'chat',
      'user',
      'trace',
      prompt,
      round
    );
    expect(deps.executeEditorStep).not.toHaveBeenCalled();
    expect(round.architectAnswer).toContain('规划校验失败');
    expect(round.architectRecords?.[0].error).toContain('answer');
    expect(round.architectPlan?.steps).toEqual([]);
    expect(deps.saveTrace.mock.calls[0][0]).toMatchObject({
      retries: 1,
      errorCategory: undefined,
      finalStatus: 'completed'
    });
    expect(round.checkpointId).toBeUndefined();
  });

  it('合并写入后的例行刷新并重定向依赖，存储、执行与回放计划一致', async () => {
    const original = {
      intent: '创建两个页面',
      safety: 'write',
      steps: [
        { id: 'a', type: 'code', description: '生成内容' },
        {
          id: 'f',
          type: 'tool_call',
          toolName: 'refresh',
          description: '刷新',
          dependsOn: ['a'],
          parameters: []
        },
        {
          id: 'g',
          type: 'tool_call',
          toolName: 'refresh',
          description: '再次刷新',
          dependsOn: ['f'],
          parameters: []
        },
        { id: 'b', type: 'diff', description: '调整内容', dependsOn: ['g'] },
        {
          id: 'check',
          type: 'tool_call',
          toolName: 'getPreviewValidation',
          description: '检查特定布局',
          parameters: [{}]
        },
        {
          id: 'f2',
          type: 'tool_call',
          toolName: 'refresh',
          description: '刷新',
          dependsOn: ['b', 'check'],
          parameters: []
        },
        {
          id: 'next',
          type: 'tool_call',
          toolName: 'createPage',
          description: '新建页面',
          dependsOn: ['f2'],
          parameters: [{}]
        },
        {
          id: 'standalone',
          type: 'tool_call',
          toolName: 'refresh',
          description: '刷新新文件',
          parameters: []
        }
      ]
    };
    const deps = createDeps({
      streamCompletion: vi.fn(async (_topic, chat, onChunk) => {
        onChunk(chat === 'chat' ? JSON.stringify(original) : '已生成。');
        return planStreamResult();
      })
    });
    const round = createRound();
    await useArchitectPlan(deps).executeArchitectPlan(
      'topic',
      'chat',
      'user',
      'trace',
      '消息',
      round
    );
    const steps = round.architectPlan!.steps;
    expect(steps.map((s) => s.id)).toEqual([
      'a',
      'b',
      'check',
      'next',
      'standalone'
    ]);
    expect(steps[1].dependsOn).toEqual(['a']);
    expect(steps[3].dependsOn).toEqual(['b', 'check']);
    expect(deps.executeEditorStep).toHaveBeenCalledTimes(5);
    const saved = deps.callLog.find(([name]) => name === 'saveChat')![1];
    expect(JSON.parse(saved.content)).toEqual(round.architectPlan);
    expect(JSON.parse(saved.toolContent).architectRecords[0].content).toContain(
      '再次刷新'
    );
    expect(deps.saveTrace.mock.calls[0][0].planJson).toEqual(
      round.architectPlan
    );
  });

  it('exits early without any API call when already canceled', async () => {
    const controller = new AbortController();
    controller.abort();
    const deps = createDeps();
    const round = createRound();
    const { executeArchitectPlan } = useArchitectPlan(deps);

    await executeArchitectPlan(
      'topic',
      'chat',
      'user',
      'trace',
      '消息',
      round,
      controller.signal
    );

    expect(deps.callLog).toHaveLength(0);
    expect(deps.statusText.value).toBe('已取消');
    expect(deps.statusType.value).toBe('info');
  });

  it.each(['绑定追踪', '保存无效规划'])(
    '%s时取消不会启动额外生成或累计重试',
    async (phase) => {
      const controller = new AbortController();
      const deps = createDeps();
      const round = createRound();
      const beforeStream = phase === '绑定追踪';
      const api = beforeStream ? deps.updateTopic : deps.saveChat;
      api.mockImplementationOnce(async () => {
        controller.abort();
        return {};
      });
      await useArchitectPlan(deps).executeArchitectPlan(
        'topic',
        'chat',
        'user',
        'trace',
        '消息',
        round,
        controller.signal
      );
      expect(deps.streamCompletion).toHaveBeenCalledTimes(beforeStream ? 0 : 1);
      expect(round.architectRetryCount || 0).toBe(0);
      expect(deps.saveTrace).not.toHaveBeenCalled();
      expect(deps.statusText.value).toBe('已取消');
    }
  );

  it('marks the topic as failed after retry when no valid plan json is returned', async () => {
    const deps = createDeps({
      streamCompletion: vi.fn(async (_t: string, _c: string, onChunk: any) => {
        onChunk?.('plain text without plan json');
        return planStreamResult();
      })
    });
    const round = createRound();
    const { executeArchitectPlan } = useArchitectPlan(deps);

    await executeArchitectPlan('topic', 'chat', 'user', 'trace', '消息', round);

    expect(round.architectPlan).toBeNull();
    // 输出无效时自动重试一次，重试仍无效才标记失败
    expect(round.architectRetryCount).toBe(1);
    // 与 Messages.planInvalid 当前产品文案保持一致
    expect(deps.statusText.value).toContain('未生成有效计划');
    expect(deps.statusType.value).toBe('danger');
    expect(deps.callLog.map(([name]) => name)).toEqual([
      'updateTopic',
      'saveChat',
      'saveChat',
      'updateTopic',
      'saveTrace'
    ]);
    // 第一次保存为 Failed 标记的无效输出（供后端识别重试场景），第二次保存最终流式输出
    expect(deps.callLog[1][1].status).toBe('Failed');
    expect(deps.callLog[1][1].attempt).toBe(1);
    expect(deps.callLog[1][1].content).toBe('plain text without plan json');
    expect(deps.callLog[1][1].tokens).toBe(20);
    expect(deps.callLog[2][1].attempt).toBe(2);
    expect(deps.callLog[2][1].tokens).toBe(20);
    const updateBody = deps.callLog.find(
      ([name, body]) => name === 'updateTopic' && body.status === 'failed'
    )![1];
    expect(updateBody.status).toBe('failed');
    const traceBody = deps.callLog.find(([name]) => name === 'saveTrace')![1];
    expect(traceBody.finalStatus).toBe('failed');
    expect(traceBody.retries).toBe(1);
    expect(traceBody.planJson).toBeNull();
    expect(traceBody.stepsJson).toHaveLength(2);
    expect(traceBody.stepsJson[0]).toMatchObject({
      stepId: 'architect_attempt_1',
      status: 'failed',
      error: expect.stringContaining('未生成有效计划'),
      tokens: 20
    });
    expect(traceBody.stepsJson[1]).toMatchObject({
      stepId: 'architect_attempt_2',
      status: 'failed',
      tokens: 20
    });
    expect(deps.statusText.value).toContain('已自动重试 1 次');
  });

  it('续作时在任何写入前汇总资源重名并拒绝仍冲突的重试计划', async () => {
    const plan = JSON.stringify({
      intent: '完善',
      safety: 'write',
      steps: ['Splash', 'post-card', 'NewBlock', 'new-block'].map(
        (name, i) => ({
          id: 's' + i,
          type: 'tool_call',
          description: '新建' + name,
          toolName: i ? 'createBlock' : 'createPage',
          parameters: [{ name }]
        })
      )
    });
    const project = {
      getPages: () => [{ name: 'Splash', id: 'splash-id' }],
      blocks: [{ name: 'PostCard', id: 'post-id' }]
    };
    const deps = createDeps({
      getEngine: () => ({ project: { value: project } }),
      streamCompletion: vi.fn(async (_t, _c, onChunk) => {
        onChunk(plan);
        return planStreamResult();
      })
    });
    const round = createRound();
    await useArchitectPlan(deps).executeArchitectPlan(
      'topic',
      'chat',
      'user',
      'trace',
      '完善',
      round
    );
    expect(deps.executeEditorStep).not.toHaveBeenCalled();
    expect(deps.streamCompletion).toHaveBeenCalledTimes(2);
    expect(round.architectRecords?.[0].error).toMatch(
      /splash-id.*post-id.*重复创建.*active/
    );
  });

  it('项目在规划时切换，拒绝向新项目提交旧计划', async () => {
    const project = { value: { id: 'original' } };
    const deps = createDeps({
      getEngine: () => ({ project }),
      streamCompletion: vi.fn(async (_t, _c, onChunk) => {
        project.value = { id: 'other' };
        onChunk(PLAN_JSON);
        return planStreamResult();
      })
    });
    const round = createRound();
    await useArchitectPlan(deps).executeArchitectPlan(
      'topic',
      'chat',
      'user',
      'trace',
      '创建页面',
      round
    );
    expect(round.architectError).toContain('项目已切换');
    expect(deps.executeEditorStep).not.toHaveBeenCalled();
  });

  it('sends every validation issue to the architect retry', async () => {
    const registry = new ToolRegistry();
    registry.register({
      name: 'createPage',
      description: '创建页面',
      parameters: [{ name: 'page', type: 'object', required: true }],
      handler: async () => true
    });
    const invalidPlan = JSON.stringify({
      intent: '创建多个页面',
      safety: 'write',
      steps: Array.from({ length: 5 }, (_, index) => ({
        id: `create_${index + 1}`,
        type: 'tool_call',
        description: `创建页面 ${index + 1}`,
        toolName: 'createPage'
      }))
    });
    const deps = createDeps({
      streamCompletion: vi.fn(async (_t: string, _c: string, onChunk: any) => {
        onChunk?.(invalidPlan);
        return planStreamResult();
      }),
      getEngine: () => ({ toolRegistry: registry })
    });
    const round = createRound();
    const { executeArchitectPlan } = useArchitectPlan(deps);

    await executeArchitectPlan('topic', 'chat', 'user', 'trace', '消息', round);

    const retrySave = deps.callLog.find(
      ([name, body]) => name === 'saveChat' && body.status === 'Failed'
    )![1];
    expect(retrySave.message).toContain('steps[4].parameters');
    expect(round.architectError).not.toContain('steps[4].parameters');
  });

  it('answers directly when the plan has no steps', async () => {
    const deps = createDeps({
      streamCompletion: vi.fn(async (_t: string, _c: string, onChunk: any) => {
        onChunk?.(
          '```json\n' +
            JSON.stringify({
              intent: '打招呼',
              safety: 'readonly',
              steps: [],
              answer: '你好，我是 AI'
            }) +
            '\n```'
        );
        return planStreamResult();
      })
    });
    const round = createRound();
    const { executeArchitectPlan } = useArchitectPlan(deps);

    await executeArchitectPlan('topic', 'chat', 'user', 'trace', '消息', round);

    expect(round.architectAnswer).toBe('你好，我是 AI');
    expect(deps.statusText.value).toBe('Architect 直接回答');
    const updateBodies = deps.callLog.filter(
      ([name]) => name === 'updateTopic'
    );
    // 分流前会先更新一次 executing，最终更新才是 completed
    expect(updateBodies[updateBodies.length - 1][1].status).toBe('completed');
    const traceBody = deps.callLog.find(([name]) => name === 'saveTrace')![1];
    expect(traceBody.finalStatus).toBe('completed');
    expect(traceBody.stepsJson).toEqual([
      expect.objectContaining({
        stepId: 'architect_attempt_1',
        status: 'completed',
        tokens: 20
      })
    ]);
  });

  it.each(['success', 'repeat', 'failure', 'invalid'])(
    'handles preflight after an invalid plan: %s',
    async (scenario) => {
      const invalid = JSON.stringify({
        intent: '修改标题',
        safety: 'readonly',
        steps: [
          {
            id: 's1',
            type: 'tool_call',
            description: '读取菜单',
            toolName: 'getMenus',
            parameters: [123]
          }
        ]
      });
      const preflight = JSON.stringify({
        needsContext: { skills: ['tools'], queries: [] }
      });
      const outputs = [
        invalid,
        preflight,
        scenario === 'repeat'
          ? preflight
          : scenario === 'invalid'
            ? 'invalid output'
            : JSON.stringify({
                intent: '完成',
                safety: 'readonly',
                answer: '完成'
              })
      ];
      const execute = vi.fn(async () => {
        if (scenario === 'failure') throw new Error('技能服务不可用');
        return 'tool docs';
      });
      const tools: Record<string, any> = {
        getSkills: {
          parameters: [
            { name: 'id', type: 'string', required: true, rest: true }
          ]
        },
        getMenus: { parameters: [] }
      };
      const deps = createDeps({
        streamCompletion: vi.fn(async (_t, _c, onChunk) => {
          onChunk(outputs.shift());
          return planStreamResult();
        }),
        getEngine: () => ({
          toolRegistry: {
            get: (name: string) => tools[name],
            execute
          }
        })
      });
      const round = createRound();
      await useArchitectPlan(deps).executeArchitectPlan(
        'topic',
        'chat',
        'user',
        'trace',
        '修改标题',
        round
      );
      expect(execute).toHaveBeenCalledTimes(1);
      expect(round.architectRecords?.[0].error).toContain('getMenus');
      expect(round.architectRecords?.[1].content).toBe(preflight);
      expect(round.architectError).not.toContain('steps[0].parameters');
      if (scenario === 'success') {
        expect(round.architectPlan?.answer).toBe('完成');
        expect(round.architectError).toBe('');
      } else {
        expect(round.architectPlan).toBeNull();
        expect(round.architectError).toContain(
          scenario === 'repeat'
            ? '预检最多执行一次'
            : scenario === 'failure'
              ? '技能服务不可用'
              : '计划'
        );
      }
      const saved = deps.callLog
        .filter(([kind]) => kind === 'saveChat')
        .pop()![1];
      expect(JSON.parse(saved.toolContent).architectRecords).toEqual(
        JSON.parse(JSON.stringify(round.architectRecords))
      );
      expect(saved.status).toBe(scenario === 'success' ? 'Success' : 'Failed');
    }
  );

  it('collects read-only context before producing the final plan', async () => {
    const streamCompletion = vi
      .fn()
      .mockImplementationOnce(async (_t: string, _c: string, onChunk: any) => {
        onChunk?.(
          JSON.stringify({
            needsContext: {
              skills: ['tools', 'page'],
              queries: [
                'getMenus',
                { action: 'getFileContent', parameters: ['test'] }
              ]
            }
          })
        );
        return planStreamResult();
      })
      .mockImplementationOnce(async (_t: string, _c: string, onChunk: any) => {
        onChunk?.(
          JSON.stringify({
            intent: '信息已确认',
            safety: 'readonly',
            steps: [],
            answer: '已完成规划'
          })
        );
        return planStreamResult();
      });
    const execute = vi.fn(async (action: string) =>
      action === 'getSkills'
        ? 'page docs'
        : action === 'getFileContent'
          ? 'ordinary line\n'.repeat(12000) + '<h2>消息</h2>'
          : []
    );
    const tools: Record<string, any> = {
      getSkills: {
        name: 'getSkills',
        parameters: [{ name: 'id', type: 'string', required: true, rest: true }]
      },
      getFileContent: {
        name: 'getFileContent',
        parameters: [{ name: 'id', type: 'string', required: true }]
      },
      getMenus: { name: 'getMenus', parameters: [] }
    };
    const deps = createDeps({
      streamCompletion,
      getEngine: () => ({
        toolRegistry: {
          get: (name: string) => tools[name],
          execute
        }
      })
    });
    const round = createRound({ architectChatId: 'chat' });
    const { executeArchitectPlan } = useArchitectPlan(deps);

    await executeArchitectPlan('topic', 'chat', 'user', 'trace', '消息', round);

    expect(execute).toHaveBeenNthCalledWith(1, 'getSkills', ['tools', 'page']);
    expect(execute).toHaveBeenNthCalledWith(2, 'getMenus', []);
    expect(deps.postChat).toHaveBeenCalledWith(
      expect.objectContaining({
        agent: 'architect',
        stepId: 'preflight',
        prompt: expect.stringContaining('page docs')
      })
    );
    const preflightPrompt = vi.mocked(deps.postChat).mock.calls[0][0].prompt;
    expect(preflightPrompt.length).toBeLessThan(40000);
    expect(preflightPrompt).toContain('<h2>消息</h2>');
    expect(preflightPrompt).toContain('源码节选');
    expect(preflightPrompt).toContain('[本轮原始需求]\n消息');
    expect(preflightPrompt.indexOf('[本轮原始需求]')).toBeGreaterThan(
      preflightPrompt.indexOf('[规划前预检结果]')
    );
    expect(streamCompletion).toHaveBeenNthCalledWith(
      2,
      'topic',
      'summary-chat',
      expect.any(Function),
      expect.any(Function)
    );
    expect(round.architectAnswer).toBe('已完成规划');
    expect(deps.saveTrace.mock.calls[0][0].retries).toBe(0);
    const traceBody = deps.callLog.find(([name]) => name === 'saveTrace')![1];
    expect(traceBody.stepsJson).toEqual([
      expect.objectContaining({
        stepId: 'architect_preflight',
        status: 'completed',
        tokens: 20
      }),
      expect.objectContaining({
        stepId: 'architect_context',
        status: 'completed',
        content: expect.stringContaining('page docs')
      }),
      expect.objectContaining({
        stepId: 'architect_attempt_2',
        status: 'completed',
        tokens: 20
      })
    ]);
  });

  it('本轮耗时包含规划，只累计本轮各步骤的实际纠错', async () => {
    const now = vi.spyOn(Date, 'now').mockReturnValue(1000);
    try {
      const deps = createDeps({
        streamCompletion: vi.fn(async (_t, _c, onChunk) => {
          now.mockReturnValue(1600);
          onChunk(PLAN_JSON);
          return planStreamResult();
        }),
        executeEditorStep: vi.fn(async (_t, _u, _s, i) => ({
          content: 'ok',
          error: null,
          tokens: 3,
          duration: 0,
          retries: i + 1
        }))
      });
      await useArchitectPlan(deps).executeArchitectPlan(
        't',
        'c',
        'u',
        'new',
        '需求',
        createRound()
      );
      expect(deps.saveTrace.mock.calls[0][0]).toMatchObject({
        totalDuration: 600,
        totalTokens: 46,
        retries: 3,
        planRevisions: 0
      });
    } finally {
      now.mockRestore();
    }
  });

  it.each(['', '规划失败'])(
    '重新规划区分取消恢复和失败重试 %s',
    async (architectError) => {
      const deps = createDeps({
        streamCompletion: vi.fn(async (_t, _c, onChunk) => {
          onChunk('{"answer":"答复"}');
          return planStreamResult();
        })
      });
      await useArchitectPlan(deps).executeArchitectPlan(
        't',
        'c',
        'u',
        'new',
        '需求',
        createRound({ architectError, architectRetryCount: 8 }),
        undefined,
        true
      );
      expect(deps.saveTrace.mock.calls[0][0].retries).toBe(
        architectError ? 1 : 0
      );
    }
  );

  it('executes all steps, generates a summary and completes the topic', async () => {
    const checkpointHistory = {
      items: [] as Array<{ id: string }>,
      add: vi.fn(() => checkpointHistory.items.unshift({ id: 'checkpoint' }))
    };
    const deps = createDeps({
      streamCompletion: vi
        .fn()
        .mockImplementationOnce(
          async (_t: string, _c: string, onChunk: any) => {
            onChunk?.('```json\n' + PLAN_JSON + '\n```');
            return planStreamResult();
          }
        )
        .mockImplementationOnce(
          async (_t: string, _c: string, onChunk: any) => {
            onChunk?.('总结内容');
            return createStreamResult({ usage: { total_tokens: 30 } });
          }
        ),
      executeEditorStep: vi.fn(async () => ({
        content: '执行成功',
        error: null,
        tokens: 5,
        duration: 100
      })),
      getEngine: () => ({
        project: { value: { toDsl: () => ({ id: 'project' }) } },
        projectHistory: { value: checkpointHistory }
      })
    });
    const round = createRound();
    const { executeArchitectPlan } = useArchitectPlan(deps);

    await executeArchitectPlan('topic', 'chat', 'user', 'trace', '消息', round);

    expect(deps.executeEditorStep).toHaveBeenCalledTimes(2);
    expect(round.architectPlan?.intent).toBe('创建页面');
    expect(round.summaryText).toBe('总结内容');
    expect(buildSummaryPrompt).toHaveBeenCalledTimes(1);
    expect(deps.statusText.value).toBe('全部 2 个步骤执行完成');
    expect(deps.statusType.value).toBe('success');

    expect(deps.callLog.map(([name]) => name)).toEqual([
      'updateTopic',
      'saveChat',
      'updateTopic',
      'postChat',
      'saveChat',
      'updateTopic',
      'saveTrace'
    ]);
    expect(deps.callLog[0][1]).toMatchObject({
      traceId: 'trace',
      status: 'planning'
    });
    const executingBody = deps.callLog[2][1];
    expect(executingBody.status).toBe('executing');
    expect(deps.callLog[5][1].status).toBe('completed');
    const traceBody = deps.callLog[6][1];
    expect(traceBody.finalStatus).toBe('completed');
    expect(traceBody.stepsJson).toHaveLength(3);
    expect(traceBody.stepsJson[0]).toMatchObject({
      stepId: 'architect_attempt_1',
      status: 'completed',
      tokens: 20
    });
    expect(traceBody.stepsJson[1]).toMatchObject({
      stepId: 's1',
      status: 'completed',
      tokens: 5
    });
    expect(traceBody.totalTokens).toBe(60);
    expect(checkpointHistory.add).toHaveBeenCalledOnce();
    expect(traceBody.checkpointId).toBe('checkpoint');
  });

  it('总结保存失败仍计入已生成的用量，不把未重试的失败算作重试', async () => {
    const deps = createDeps({
      streamCompletion: vi.fn(async (_t, _c, onChunk) => {
        onChunk(PLAN_JSON);
        return planStreamResult();
      }),
      saveChat: vi.fn(async (body) => {
        if (body.id === 'summary-chat') throw new Error('总结保存失败');
      })
    });
    await useArchitectPlan(deps).executeArchitectPlan(
      'topic',
      'chat',
      'user',
      'trace',
      '需求',
      createRound()
    );
    const trace = deps.saveTrace.mock.calls[0][0];
    expect(trace).toMatchObject({
      totalTokens: 40,
      retries: 0,
      finalStatus: 'failed'
    });
    expect(trace.stepsJson.at(-1)).toMatchObject({
      stepId: 'summary',
      status: 'failed',
      tokens: 20
    });
  });

  it('marks the topic as failed when a step reports an error', async () => {
    const deps = createDeps({
      streamCompletion: vi.fn(async (_t: string, _c: string, onChunk: any) => {
        onChunk?.('```json\n' + PLAN_JSON + '\n```');
        return planStreamResult();
      }),
      executeEditorStep: vi.fn(async () => ({
        content: '',
        error: '语法错误',
        tokens: 0,
        duration: 50
      }))
    });
    const round = createRound();
    const { executeArchitectPlan } = useArchitectPlan(deps);

    await executeArchitectPlan('topic', 'chat', 'user', 'trace', '消息', round);

    expect(deps.executeEditorStep).toHaveBeenCalledTimes(1);
    expect(deps.statusText.value).toBe('第 1 步执行失败，可从此步骤重试');
    expect(deps.statusType.value).toBe('danger');
    const failedUpdates = deps.callLog.filter(
      ([name, body]) => name === 'updateTopic' && body.status === 'failed'
    );
    expect(failedUpdates).toHaveLength(1);
    const traceBody = deps.callLog.find(([name]) => name === 'saveTrace')![1];
    expect(traceBody.finalStatus).toBe('failed');
    expect(traceBody.stepsJson).toHaveLength(2);
    expect(traceBody.stepsJson[0].stepId).toBe('architect_attempt_1');
    expect(traceBody.stepsJson[1].status).toBe('failed');
  });

  it('retries from the failed step and keeps completed step records', async () => {
    const round = createRound();
    round.architectPlan = JSON.parse(PLAN_JSON);
    round.editorResults = [
      {
        stepIdx: 0,
        step: round.architectPlan!.steps[0],
        content: '已完成',
        reasoning: '',
        error: null,
        done: true,
        turns: [],
        tokens: 3,
        duration: 20
      },
      {
        stepIdx: 1,
        step: round.architectPlan!.steps[1],
        content: '',
        reasoning: '',
        error: '生成失败',
        done: true,
        turns: []
      }
    ];
    const deps = createDeps({
      streamCompletion: vi.fn(async (_t: string, _c: string, onChunk: any) => {
        onChunk?.('重试后的总结');
        return createStreamResult();
      }),
      executeEditorStep: vi.fn(async (...args: any[]) => {
        const retrySlot = args[8] as EditorStepResult;
        retrySlot.error = null;
        retrySlot.done = true;
        retrySlot.content = '重试成功';
        return { content: '重试成功', error: null, tokens: 5, duration: 30 };
      })
    });
    const { retryEditorPlan } = useArchitectPlan(deps);

    await retryEditorPlan('topic', 'user', 'trace-retry', '消息', round, 1);

    expect(deps.executeEditorStep).toHaveBeenCalledTimes(1);
    expect(round.editorResults[0].content).toBe('已完成');
    expect(round.editorResults[1].error).toBeNull();
    const traceBody = deps.callLog.find(([name]) => name === 'saveTrace')![1];
    expect(traceBody).toMatchObject({ retries: 1, totalTokens: 5 });
    expect(traceBody.stepsJson[0]).toMatchObject({ tokens: 0, duration: 0 });
    expect(traceBody.stepsJson.map((item: any) => item.status)).toEqual([
      'completed',
      'completed'
    ]);
  });

  it('stops the step loop when canceled mid-execution', async () => {
    const controller = new AbortController();
    const deps = createDeps({
      streamCompletion: vi.fn(async (_t: string, _c: string, onChunk: any) => {
        onChunk?.('```json\n' + PLAN_JSON + '\n```');
        return planStreamResult();
      }),
      executeEditorStep: vi.fn(async () => {
        controller.abort();
        return { content: '', error: null, tokens: 0, duration: 10 };
      })
    });
    const round = createRound();
    const { executeArchitectPlan } = useArchitectPlan(deps);

    await executeArchitectPlan(
      'topic',
      'chat',
      'user',
      'trace',
      '消息',
      round,
      controller.signal
    );

    expect(deps.executeEditorStep).toHaveBeenCalledTimes(1);
    expect(deps.statusText.value).toBe('已取消（已完成 1/2 步）');
    expect(buildSummaryPrompt).not.toHaveBeenCalled();
    const names = deps.callLog.map(([name]) => name);
    expect(names).not.toContain('postChat');
  });

  it('marks the topic and trace as failed when summary generation fails', async () => {
    const deps = createDeps({
      streamCompletion: vi
        .fn()
        .mockImplementationOnce(
          async (_t: string, _c: string, onChunk: any) => {
            onChunk?.('```json\n' + PLAN_JSON + '\n```');
            return planStreamResult();
          }
        )
        .mockImplementationOnce(
          async (_t: string, _c: string, onChunk: any) => {
            onChunk?.('部分总结');
            return createStreamResult();
          }
        ),
      postChat: vi.fn(async () => {
        throw new Error('network down');
      })
    });
    const round = createRound();
    const { executeArchitectPlan } = useArchitectPlan(deps);

    await executeArchitectPlan('topic', 'chat', 'user', 'trace', '消息', round);

    expect(round.summaryError).toBe('network down');
    const updateBodies = deps.callLog.filter(
      ([name]) => name === 'updateTopic'
    );
    expect(updateBodies[updateBodies.length - 1][1].status).toBe('failed');
    const traceBody = deps.callLog.find(([name]) => name === 'saveTrace')![1];
    expect(traceBody.finalStatus).toBe('failed');
    expect(traceBody.stepsJson.at(-1)).toMatchObject({
      stepId: 'summary',
      status: 'failed',
      error: 'network down'
    });
  });
});

describe('useArchitectPlan.resumeEditorPlan', () => {
  it('resumes from the aborted slot and reuses it', async () => {
    const round = createRound();
    round.architectPlan = JSON.parse(PLAN_JSON);
    const abortedSlot: EditorStepResult = {
      stepIdx: 1,
      step: round.architectPlan!.steps[1],
      content: '部分流内容',
      reasoning: '',
      error: null,
      done: true,
      aborted: true,
      turns: []
    };
    round.editorResults = [
      {
        stepIdx: 0,
        step: round.architectPlan!.steps[0],
        content: '已完成',
        reasoning: '',
        error: null,
        done: true,
        turns: [],
        tokens: 3,
        duration: 20
      },
      abortedSlot
    ];
    const deps = createDeps({
      streamCompletion: vi.fn(async (_t: string, _c: string, onChunk: any) => {
        onChunk?.('恢复后的总结');
        return createStreamResult();
      }),
      executeEditorStep: vi.fn(async (...args: any[]) => {
        const retrySlot = args[8] as EditorStepResult;
        // 与真实实现一致：续跑前重置槽位并清除取消标记
        retrySlot.aborted = false;
        retrySlot.content = '续跑成功';
        retrySlot.done = true;
        return { content: '续跑成功', error: null, tokens: 5, duration: 30 };
      })
    });
    const { resumeEditorPlan } = useArchitectPlan(deps);

    await resumeEditorPlan('topic', 'user', 'trace-resume', '消息', round);

    // 已完成步骤不再执行，仅续跑被取消的步骤，且复用原槽位
    expect(deps.executeEditorStep).toHaveBeenCalledTimes(1);
    const stepArgs = (deps.executeEditorStep as any).mock.calls[0];
    expect(stepArgs[3]).toBe(1);
    // reactive 数组读取返回 proxy，与数组内元素为同一引用
    expect(stepArgs[8]).toBe(round.editorResults[1]);
    expect(round.editorResults).toHaveLength(2);
    expect(round.editorResults[0].content).toBe('已完成');
    expect(round.editorResults[1].content).toBe('续跑成功');
    expect(round.editorResults[1].aborted).toBe(false);
    // 续跑完成后正常生成总结并保存 trace
    expect(buildSummaryPrompt).toHaveBeenCalledTimes(1);
    const traceBody = deps.callLog.find(([name]) => name === 'saveTrace')![1];
    expect(traceBody.finalStatus).toBe('completed');
    expect(traceBody.retries).toBe(0);
    expect(traceBody.stepsJson).toHaveLength(2);
    const updateBodies = deps.callLog.filter(
      ([name]) => name === 'updateTopic'
    );
    expect(updateBodies.at(-1)![1].status).toBe('completed');
  });

  it('continues from the next step when no aborted slot exists', async () => {
    const round = createRound();
    round.architectPlan = JSON.parse(PLAN_JSON);
    round.editorResults = [
      {
        stepIdx: 0,
        step: round.architectPlan!.steps[0],
        content: '已完成',
        reasoning: '',
        error: null,
        done: true,
        turns: []
      }
    ];
    const deps = createDeps({
      streamCompletion: vi.fn(async (_t: string, _c: string, onChunk: any) => {
        onChunk?.('恢复总结');
        return createStreamResult();
      }),
      executeEditorStep: vi.fn(async () => ({
        content: '续跑',
        error: null,
        tokens: 5,
        duration: 10
      }))
    });
    const { resumeEditorPlan } = useArchitectPlan(deps);

    await resumeEditorPlan('topic', 'user', 'trace-resume', '消息', round);

    expect(deps.executeEditorStep).toHaveBeenCalledTimes(1);
    const stepArgs = (deps.executeEditorStep as any).mock.calls[0];
    expect(stepArgs[3]).toBe(1);
    expect(stepArgs[8]).toBeUndefined();
    expect(deps.statusText.value).toBe('全部 2 个步骤执行完成');
  });

  it('only regenerates the summary when all steps are done', async () => {
    const round = createRound();
    round.architectPlan = JSON.parse(PLAN_JSON);
    round.editorResults = [
      {
        stepIdx: 0,
        step: round.architectPlan!.steps[0],
        content: '完成1',
        reasoning: '',
        error: null,
        done: true,
        turns: []
      },
      {
        stepIdx: 1,
        step: round.architectPlan!.steps[1],
        content: '完成2',
        reasoning: '',
        error: null,
        done: true,
        turns: []
      }
    ];
    const deps = createDeps({
      streamCompletion: vi.fn(async (_t: string, _c: string, onChunk: any) => {
        onChunk?.('补充总结');
        return createStreamResult({ usage: { total_tokens: 9 } });
      })
    });
    const { resumeEditorPlan } = useArchitectPlan(deps);

    await resumeEditorPlan('topic', 'user', 'trace-resume', '消息', round);

    // 不执行任何步骤，仅补生成总结
    expect(deps.executeEditorStep).not.toHaveBeenCalled();
    expect(round.summaryText).toBe('补充总结');
    expect(buildSummaryPrompt).toHaveBeenCalledTimes(1);
    const traceBody = deps.callLog.find(([name]) => name === 'saveTrace')![1];
    expect(traceBody.finalStatus).toBe('completed');
    expect(traceBody.retries).toBe(0);
    expect(traceBody.stepsJson).toHaveLength(2);
    expect(deps.statusText.value).toBe('任务总结已生成');
    expect(deps.statusType.value).toBe('success');
  });

  it('throws when the plan has no steps', async () => {
    const round = createRound();
    round.architectPlan = {
      intent: '直接回答',
      safety: 'readonly',
      steps: []
    };
    const deps = createDeps();
    const { resumeEditorPlan } = useArchitectPlan(deps);

    await expect(
      resumeEditorPlan('topic', 'user', 'trace-resume', '消息', round)
    ).rejects.toThrow('没有可恢复的计划');
    expect(deps.executeEditorStep).not.toHaveBeenCalled();
  });
});

describe('最终应用预览', () => {
  it.each(['diff', 'vue_code', 'setApi'])(
    '%s 局部编辑或接口配置不因无关首页失败，也不提升待验证状态',
    async (kind) => {
      const step: PlanResult['steps'][number] = {
        id: 'edit',
        description: '编辑',
        type: kind === 'diff' || kind === 'vue_code' ? kind : 'tool_call',
        toolName: kind === 'setApi' ? kind : undefined
      };
      const round = createRound({
        architectPlan: { intent: '局部修改', safety: 'write', steps: [step] },
        editorResults: [
          {
            step,
            stepIdx: 0,
            done: true,
            error: null,
            content: '',
            reasoning: '',
            turns:
              kind === 'setApi'
                ? []
                : [
                    {
                      turn: 0,
                      type: kind,
                      content: '',
                      reasoning: '',
                      dsl: { id: kind === 'diff' ? 'home' : 'block' }
                    }
                  ],
            verification: {
              stage: kind === 'setApi' ? 'api' : 'source',
              previewDeferred: kind !== 'setApi',
              passed: true,
              errors: [],
              duration: 1
            }
          }
        ]
      });
      const project = {
        platform: 'web',
        homepage: 'home',
        getPages: () => [{ id: 'home' }]
      };
      const getPreviewPath = vi.fn(() => {
        throw new Error('首页需要登录');
      });
      const deps = createDeps({
        getEngine: () => ({ project: { value: project } }),
        getPreviewPath
      });
      await useArchitectPlan(deps).resumeEditorPlan(
        'topic',
        'u',
        'trace',
        '消息',
        round
      );
      expect(getPreviewPath).not.toHaveBeenCalled();
      expect(deps.saveTrace).toHaveBeenCalledWith(
        expect.objectContaining({
          finalStatus: 'completed',
          verificationPassed: kind === 'setApi' ? true : undefined
        })
      );
    }
  );

  it('先通过页面预览再写全局配置，独立预览失败必须撤销成功判定；重试总结重新验收', async () => {
    const steps: PlanResult['steps'] = [
      { id: 's21', type: 'vue_code', description: '生成首页' },
      {
        id: 's26',
        type: 'tool_call',
        toolName: 'setGlobalAxios',
        description: '写入全局请求'
      }
    ];
    const round = createRound({
      architectPlan: { intent: '生成应用', safety: 'write', steps },
      editorResults: steps.map((step, stepIdx) => ({
        step,
        stepIdx,
        done: true,
        error: null,
        turns: [],
        content: '',
        reasoning: '',
        verification: {
          stage: stepIdx ? 'runtime' : 'preview',
          passed: true,
          errors: [],
          duration: 1
        }
      }))
    });
    const getPreviewPath = vi.fn(() => '/web/demo/preview/#/');
    const project = { homepage: 'home', getPages: () => [{ id: 'home' }] };
    const deps = createDeps({
      getEngine: () => ({ project: { value: project } }),
      getPreviewPath
    });
    const { resumeEditorPlan, retrySummary } = useArchitectPlan(deps);
    vi.useFakeTimers();
    try {
      const run = resumeEditorPlan('topic', 'user', 'trace', '消息', round);
      await vi.advanceTimersByTimeAsync(0);
      const frame = document.querySelector('iframe')!;
      frame.contentDocument!.write('<html><body></body></html>');
      frame.contentDocument!.documentElement.dataset.vtjError = '初始化异常';
      await vi.advanceTimersByTimeAsync(200);
      await run;
      expect(round.summaryError).toContain('最终预览失败');
      expect(deps.postChat).not.toHaveBeenCalled();
      expect(deps.saveTrace).toHaveBeenCalledWith(
        expect.objectContaining({
          finalStatus: 'failed',
          verificationPassed: false,
          errorCategory: 'preview'
        })
      );
      expect(document.querySelector('iframe')).toBeNull();
      const retry = retrySummary('topic', 'user', 'trace2', '消息', round);
      await vi.advanceTimersByTimeAsync(0);
      const doc = document.querySelector('iframe')!.contentDocument!;
      doc.write('<html><body></body></html>');
      doc.documentElement.dataset.vtjPage = 'home';
      doc.body.innerHTML = '<div data-v-app><h1>首页</h1></div>';
      doc.querySelector('h1')!.getBoundingClientRect = () =>
        new DOMRect(0, 0, 120, 36);
      await vi.advanceTimersByTimeAsync(1400);
      await retry;
      expect(getPreviewPath).toHaveBeenCalledTimes(2);
      expect(deps.saveTrace).toHaveBeenLastCalledWith(
        expect.objectContaining({
          finalStatus: 'completed',
          retries: 1,
          verificationPassed: true
        })
      );
      expect(document.querySelector('iframe')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('最终验收后重新规划', () => {
  it.each(['成功', '仍失败', '拒绝', '取消'])('修复%s', async (outcome) => {
    const page = { id: 'home', name: 'Home', routePath: '/page/home' };
    const project = {
      homepage: 'home',
      getPages: () => [page],
      getFile: () => page,
      toDsl: () => ({})
    };
    let path = '/page/bad';
    const service = {
      getFile: async () => ({ id: 'home', nodes: [{ props: { to: path } }] })
    };
    const step: PlanResult['steps'][number] = {
      id: 's1',
      type: 'vue_code',
      description: '首页'
    };
    const round = createRound({
      architectPlan: { intent: '创建应用', safety: 'write', steps: [step] },
      editorResults: [
        {
          step,
          stepIdx: 0,
          content: '',
          reasoning: '',
          done: true,
          error: null,
          turns: [
            {
              turn: 0,
              type: 'vue_code',
              reasoning: '',
              content: '',
              dsl: { id: 'home' }
            }
          ]
        }
      ]
    });
    const abort = new AbortController();
    const deps = createDeps({
      getEngine: () => ({ project: { value: project }, service }),
      getPreviewPath: () => '/preview/#/',
      executeEditorStep: vi.fn(async (_t, _u, fix, i) => {
        if (outcome === '取消') abort.abort();
        if (fix.type === 'diff' && outcome === '成功') path = '/page/home';
        const error = outcome === '拒绝' ? '用户拒绝执行' : null;
        round.editorResults.push({
          step: fix,
          stepIdx: i,
          done: true,
          error,
          turns: [],
          content: '',
          reasoning: ''
        });
        return { error, tokens: 4, duration: 1, content: '' };
      })
    });
    vi.useFakeTimers();
    try {
      const run = useArchitectPlan(deps).resumeEditorPlan(
        'topic',
        'u',
        'trace',
        '消息',
        round,
        abort.signal
      );
      await vi.advanceTimersByTimeAsync(0);
      if (outcome === '成功') {
        const doc = document.querySelector('iframe')!.contentDocument!;
        doc.write(
          '<html><body><div data-v-app><button>已修复</button></div></body></html>'
        );
        doc.documentElement.dataset.vtjPage = 'home';
        doc.querySelector('button')!.getBoundingClientRect = () =>
          new DOMRect(0, 0, 100, 30);
        await vi.advanceTimersByTimeAsync(1500);
      }
      await run;
      expect(round.architectPlan?.steps.map((s) => s.type)).toEqual([
        'vue_code',
        'tool_call',
        'diff'
      ]);
      expect(deps.executeEditorStep).toHaveBeenCalledTimes(
        ['拒绝', '取消'].includes(outcome) ? 1 : 2
      );
      expect(deps.postChat).toHaveBeenCalledTimes(outcome === '成功' ? 1 : 0);
      if (outcome === '取消') expect(deps.saveTrace).not.toHaveBeenCalled();
      else {
        const trace = deps.callLog.find(([name]) => name === 'saveTrace')![1];
        expect(trace.finalStatus).toBe(
          outcome === '成功' ? 'completed' : 'failed'
        );
        expect(trace.stepsJson[0].content).toContain('/page/bad');
        expect(trace.planRevisions).toBe(1);
        if (outcome !== '拒绝')
          expect(trace.verificationPassed).toBe(outcome === '成功');
      }
    } finally {
      vi.useRealTimers();
    }
  });
});
