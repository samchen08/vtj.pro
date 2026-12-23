import { ref } from 'vue';
import { describe, expect, it, vi } from 'vitest';
import { useReplayChat } from '../src/components/widgets/agent/composables/useReplayChat';
import type { ConversationRound } from '../src/components/widgets/agent/types/agent';

describe('useReplayChat', () => {
  it.each([false, true])(
    '兼容旧工具失败记录并以最终重试为准，重试成功 %s',
    async (recovered) => {
      const rounds = ref<ConversationRound[]>([]);
      const step = {
        id: 's',
        type: 'tool_call',
        toolName: 'createPage',
        description: '创建启动页',
        parameters: [{ name: 'Splash' }]
      };
      const attempt = (success: boolean) => ({
        id: success ? 'ok' : 'fail',
        agentRole: 'editor',
        stepId: 's',
        status: 'Success',
        attempt: success ? 2 : 1,
        prompt: '步骤 s: 创建启动页',
        content: '{}',
        toolContent: JSON.stringify({
          action: 'createPage',
          success,
          error: success ? null : '已存在'
        })
      });
      const { loadChatHistory } = useReplayChat(
        {
          getChats: vi.fn(async () => [
            {
              id: 'plan',
              agentRole: 'architect',
              prompt: '生成',
              status: 'Success',
              content: JSON.stringify({
                intent: '生成',
                safety: 'write',
                steps: [step]
              })
            },
            attempt(false),
            ...(recovered ? [attempt(true)] : [])
          ]) as any,
          setStatus: vi.fn()
        },
        rounds
      );
      await loadChatHistory('topic');
      const slot = rounds.value[0].editorResults[0];
      expect(slot.error).toBe(recovered ? null : '已存在');
      expect(slot.turns).toHaveLength(recovered ? 2 : 1);
    }
  );

  it('回放失败的规划时不会把原始输出重新判定为可执行步骤', async () => {
    const rounds = ref<ConversationRound[]>([]);
    const { loadChatHistory } = useReplayChat(
      {
        getChats: vi.fn(async () => [
          {
            id: 'failed',
            agentRole: 'architect',
            status: 'Failed',
            message: '规划校验失败',
            prompt: '上一个任务怎么失败了',
            content: JSON.stringify({
              intent: '错误的写入计划',
              safety: 'write',
              steps: [{ id: 's1', description: '重做', type: 'diff' }]
            })
          }
        ]) as any,
        setStatus: vi.fn()
      },
      rounds
    );
    await loadChatHistory('topic');
    expect(rounds.value[0].architectPlan).toBeNull();
    expect(rounds.value[0].architectError).toBe('规划校验失败');
  });

  it('restores a direct answer without steps', async () => {
    const rounds = ref<ConversationRound[]>([]);
    const answer = 'VTJ 可视化设计器的主要使用流程';
    const content = JSON.stringify({
      intent: '介绍设计器的使用方法',
      contextKeys: [],
      safety: 'readonly',
      answer
    });
    const { loadChatHistory } = useReplayChat(
      {
        getChats: vi.fn(async () => [
          {
            id: 'architect',
            agentRole: 'architect',
            prompt: '设计器如何使用',
            content,
            toolContent: JSON.stringify({
              architectRecords: [
                { stepId: 'architect_attempt_1', content: 'first output' }
              ]
            }),
            status: 'Success'
          }
        ]) as any,
        setStatus: vi.fn()
      },
      rounds
    );

    await loadChatHistory('topic');

    expect(rounds.value[0].architectRecords).toEqual([
      { stepId: 'architect_attempt_1', content: 'first output' }
    ]);
    expect(rounds.value[0].architectAnswer).toBe(answer);
    expect(rounds.value[0].architectPlan?.steps).toEqual([]);
  });

  it('keeps architect preflight and final plan in one round', async () => {
    const rounds = ref<ConversationRound[]>([]);
    const { loadChatHistory } = useReplayChat(
      {
        getChats: vi.fn(async () => [
          {
            id: 'preflight',
            agentRole: 'architect',
            prompt: '创建仪表盘子页面',
            content: JSON.stringify({
              needsContext: { skills: ['page'], queries: ['getMenus'] }
            }),
            status: 'Success'
          },
          {
            id: 'plan',
            agentRole: 'architect',
            prompt: '[规划前预检结果]',
            content: JSON.stringify({
              intent: '创建仪表盘子页面',
              safety: 'readonly',
              steps: [],
              answer: '计划完成'
            }),
            status: 'Success'
          }
        ]) as any,
        setStatus: vi.fn()
      },
      rounds
    );

    await loadChatHistory('topic');

    expect(rounds.value).toHaveLength(1);
    expect(rounds.value[0].userMessage).toBe('创建仪表盘子页面');
    expect(rounds.value[0].architectChatId).toBe('plan');
    expect(rounds.value[0].architectAnswer).toBe('计划完成');
  });

  it('clears the previous conversation before loading an empty topic', async () => {
    const rounds = ref([{ id: 'old' }] as ConversationRound[]);
    const statusText = ref('');
    const statusType = ref<'info' | 'warning' | 'success' | 'danger'>('info');
    const { loadChatHistory } = useReplayChat(
      {
        getChats: vi.fn(async () => []),
        setStatus: vi.fn((message) => {
          statusText.value = message.text;
          statusType.value = message.type;
        })
      },
      rounds
    );

    await loadChatHistory('empty-topic');

    expect(rounds.value).toEqual([]);
    expect(statusType.value).toBe('warning');
  });

  it('restores tool parameters, result metadata and approval', async () => {
    const rounds = ref<ConversationRound[]>([]);
    const statusText = ref('');
    const statusType = ref<'info' | 'warning' | 'success' | 'danger'>('info');
    const chats = [
      {
        id: 'architect',
        agentRole: 'architect',
        prompt: '创建页面',
        content: '{"intent":"创建页面","steps":[]}',
        reasoning: ''
      },
      {
        id: 'editor',
        agentRole: 'editor',
        stepId: 'step_1',
        attempt: 1,
        prompt: '步骤 step_1: 更新页面\n类型: tool_call',
        content:
          '```json\n{"action":"setDataSources","parameters":[{"name":"users"}]}\n```',
        reasoning: '分析',
        status: 'Success',
        toolCallId: 'step_1_setDataSources',
        toolContent: JSON.stringify({
          action: 'setDataSources',
          parameters: [{ name: 'users' }],
          result: true,
          success: true,
          duration: 12,
          direct: { mode: 'on' },
          approval: {
            id: 'approval_1',
            action: 'setDataSources',
            risk: 'write',
            status: 'approved'
          }
        })
      }
    ];
    const { loadChatHistory } = useReplayChat(
      {
        getChats: vi.fn(async () => chats) as any,
        setStatus: vi.fn((message) => {
          statusText.value = message.text;
          statusType.value = message.type;
        })
      },
      rounds
    );

    await loadChatHistory('topic');

    const turn = rounds.value[0].editorResults[0].turns[0];
    expect(turn.toolParams).toEqual([{ name: 'users' }]);
    expect(turn.toolResult).toMatchObject({ success: true, duration: 12 });
    expect(turn.approval?.status).toBe('approved');
    expect(turn.direct).toBe(true);
  });

  it('uses the latest step and summary attempts after retry', async () => {
    const rounds = ref<ConversationRound[]>([]);
    const statusText = ref('');
    const statusType = ref<'info' | 'warning' | 'success' | 'danger'>('info');
    const chats = [
      {
        id: 'architect',
        agentRole: 'architect',
        prompt: '创建页面',
        content:
          '{"intent":"创建页面","safety":"write","steps":[{"id":"step_1","type":"text","description":"生成代码"}]}',
        reasoning: ''
      },
      {
        id: 'failed-step',
        agentRole: 'editor',
        stepId: 'step_1',
        attempt: 1,
        prompt: '步骤 step_1: 生成代码\n类型: text',
        content: '',
        reasoning: '',
        status: 'Error',
        message: '请求失败'
      },
      {
        id: 'retried-step',
        agentRole: 'editor',
        stepId: 'step_1',
        attempt: 2,
        prompt: '步骤 step_1: 生成代码\n类型: text',
        content: '生成成功',
        reasoning: '',
        status: 'Success'
      },
      {
        id: 'failed-summary',
        agentRole: 'editor',
        stepId: 'summary',
        attempt: 1,
        content: '',
        reasoning: '',
        status: 'Error',
        message: '总结失败'
      },
      {
        id: 'retried-summary',
        agentRole: 'editor',
        stepId: 'summary',
        attempt: 2,
        content: '最新总结',
        reasoning: '',
        status: 'Success'
      }
    ];
    const { loadChatHistory } = useReplayChat(
      {
        getChats: vi.fn(async () => chats) as any,
        setStatus: vi.fn((message) => {
          statusText.value = message.text;
          statusType.value = message.type;
        })
      },
      rounds
    );

    await loadChatHistory('topic');

    expect(rounds.value[0].editorResults[0].error).toBeNull();
    expect(rounds.value[0].editorResults[0].turns).toHaveLength(2);
    expect(rounds.value[0].summaryText).toBe('最新总结');
    expect(rounds.value[0].summaryAttempt).toBe(2);
  });

  it('marks cancelled steps as aborted slots for resume', async () => {
    const rounds = ref<ConversationRound[]>([]);
    const statusText = ref('');
    const statusType = ref<'info' | 'warning' | 'success' | 'danger'>('info');
    const chats = [
      {
        id: 'architect',
        agentRole: 'architect',
        prompt: '创建页面',
        content:
          '{"intent":"创建页面","safety":"write","steps":[{"id":"step_1","type":"text","description":"生成代码"},{"id":"step_2","type":"text","description":"补充样式"}]}',
        reasoning: ''
      },
      {
        id: 'done-step',
        agentRole: 'editor',
        stepId: 'step_1',
        attempt: 1,
        prompt: '步骤 step_1: 生成代码\n类型: text',
        content: '代码完成',
        reasoning: '',
        status: 'Success'
      },
      {
        id: 'cancelled-step',
        agentRole: 'editor',
        stepId: 'step_2',
        attempt: 1,
        prompt: '步骤 step_2: 补充样式\n类型: text',
        content: '样式代码',
        reasoning: '',
        status: 'Canceled',
        message: '对话已中断'
      }
    ];
    const { loadChatHistory } = useReplayChat(
      {
        getChats: vi.fn(async () => chats) as any,
        setStatus: vi.fn((message) => {
          statusText.value = message.text;
          statusType.value = message.type;
        })
      },
      rounds
    );

    await loadChatHistory('topic');

    const results = rounds.value[0].editorResults;
    expect(results[0].aborted).toBeUndefined();
    expect(results[1].aborted).toBe(true);
    expect(results[1].error).toBeTruthy();
  });
});
