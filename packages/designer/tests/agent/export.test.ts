import { afterEach, expect, it, vi } from 'vitest';
import { exportConversation } from '../../src/components/widgets/agent/utils/export';
import type { ConversationRound } from '../../src/components/widgets/agent/types/agent';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it('exports all architect attempts and preflight results', () => {
  let exported = '';
  vi.useFakeTimers();
  vi.stubGlobal(
    'Blob',
    class {
      constructor(parts: string[]) {
        exported = parts.join('');
      }
    }
  );
  vi.stubGlobal('URL', {
    createObjectURL: () => 'blob:export',
    revokeObjectURL: vi.fn()
  });
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  const records = [
    { stepId: 'architect_attempt_1', content: 'invalid', error: 'parameters' },
    { stepId: 'architect_preflight', content: '{"needsContext":{}}' },
    { stepId: 'architect_context', content: 'tool docs' }
  ];
  exportConversation('topic', 'model', [
    {
      userMessage: '修改 label',
      architectRecords: records,
      editorResults: [],
      architectStreamText: '{"needsContext":{}}',
      architectError: '预检失败'
    } as unknown as ConversationRound,
    {
      userMessage: '续作',
      architectPlan: { steps: [] },
      editorResults: [false, true].map((success) => ({
        step: { id: 's', description: '创建' },
        done: true,
        error: null,
        turns: [false, success].map((ok) => ({
          toolAction: 'createPage',
          toolResult: { success: ok, error: ok ? undefined : '已存在' }
        }))
      }))
    } as unknown as ConversationRound,
    {
      userMessage: '生成应用',
      architectPlan: { steps: [] },
      editorResults: [],
      finalVerification: {
        passed: false,
        stage: 'preview',
        errors: ['登录跳转']
      },
      summaryError: '最终预览失败：登录跳转'
    } as unknown as ConversationRound
  ]);
  expect(JSON.parse(exported).rounds[0].architectRecords).toEqual(records);
  expect(JSON.parse(exported).rounds[1]).toMatchObject({
    error: '步骤「创建」: 已存在',
    steps: [
      { status: 'failed', error: '已存在' },
      { status: 'completed', error: null }
    ]
  });
  expect(JSON.parse(exported).rounds[2]).toMatchObject({
    error: '最终预览失败：登录跳转',
    finalVerification: { passed: false, stage: 'preview' }
  });
  vi.runAllTimers();
});
