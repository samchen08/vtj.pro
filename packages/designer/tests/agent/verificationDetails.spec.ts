import { describe, expect, it, vi } from 'vitest';
import { createApp, h, nextTick } from 'vue';
import SummaryCard from '../../src/components/widgets/agent/summary.vue';
import EditorStepCard from '../../src/components/widgets/agent/editor-step.vue';
import type { EditorStepResult } from '../../src/components/widgets/agent/types/agent';

vi.mock('../../src/components/widgets/agent/stream-markdown.vue', () => ({
  default: { props: ['content'], template: '<p>{{content}}</p>' }
}));

const common = { retryable: true, code: false, detailsCommand: 0 };
const evidence = 'HelloWorld 已读回，源码有变化；刷新期间未捕获运行时错误';

describe('验证记录只在详情中展示', () => {
  it('总结正文和标题不显示技术状态，历史报告可以展开查看', async () => {
    const root = document.createElement('div');
    const app = createApp(SummaryCard, {
      ...common,
      reasoning: '',
      error: '',
      checks: [evidence],
      text: '已创建欢迎页面。\n已验证：源码读回确认变化。\n页面效果未验证'
    });
    app.mount(root);
    try {
      await nextTick();
      expect(root.querySelector('.summary-head')?.textContent).toBe(
        'AI任务总结'
      );
      expect(root.querySelector('.answer-content')?.textContent).toBe(
        '已创建欢迎页面。'
      );
      const details = root.querySelector('details')!;
      expect(details.open).toBe(false);
      details.querySelector('summary')!.click();
      expect(details.open).toBe(true);
      expect(details.textContent).toContain(evidence);
      expect(details.textContent).toContain('页面效果未验证');
    } finally {
      app.unmount();
    }
  });
  it.each([true, false])(
    '步骤状态与验证详情分离，保留重试入口（通过 %s）',
    async (passed) => {
      const error = passed ? null : 'h1（id）可见文字与保存内容不一致';
      const step: EditorStepResult = {
        stepIdx: 0,
        step: { id: 's', type: 'diff', description: '创建欢迎页面' },
        verification: {
          stage: 'preview',
          passed,
          evidence,
          duration: 10,
          errors: error ? [error] : []
        },
        error,
        content: '',
        reasoning: '',
        done: true,
        turns: [
          {
            turn: 0,
            type: 'diff',
            content: '',
            reasoning: '',
            resultSummary: error || evidence
          }
        ]
      };
      const root = document.createElement('div');
      const app = createApp({
        render: () => h(EditorStepCard, { ...common, step })
      });
      app.mount(root);
      try {
        await nextTick();
        expect(
          root.querySelector('.editor-step > .approval-result')
        ).toBeNull();
        expect(
          root
            .querySelector('.el-collapse-item__header')
            ?.getAttribute('aria-expanded')
        ).toBe('false');
        expect(root.querySelector('.turn-details')?.textContent).toContain(
          error || evidence
        );
        if (error) {
          expect(root.querySelector('.error-block')?.textContent).not.toContain(
            error
          );
          expect(root.querySelector('.error-block')?.textContent).toContain(
            '从此步骤重试'
          );
        }
      } finally {
        app.unmount();
      }
    }
  );
});
