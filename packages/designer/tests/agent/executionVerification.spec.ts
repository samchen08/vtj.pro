import { ref } from 'vue';
import type { NodeSchema } from '@vtj/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useEditorStep } from '../../src/components/widgets/agent/composables/useEditorStep';
import { useReplayChat } from '../../src/components/widgets/agent/composables/useReplayChat';
import { buildSummaryPrompt } from '../../src/components/widgets/agent/utils/summary';
import type {
  ConversationRound,
  EditorStepResult,
  PlanStep
} from '../../src/components/widgets/agent/types/agent';

const patch = (from: string, to: string) =>
  [
    '```diff',
    '------- SEARCH',
    from,
    '=======',
    to,
    '+++++++ REPLACE',
    '```'
  ].join('\n');

function setup(outputs: string[], mode: 'on' | 'off' = 'on') {
  const current = {
    id: 'page',
    source: '<div>旧</div>',
    nodes: [] as NodeSchema[],
    toDsl() {
      return {
        id: this.id,
        nodes: this.nodes,
        source: this.source,
        __VERSION__: 'version'
      };
    }
  };
  const project = {
    getPages: () => [],
    apis: [],
    blocks: [],
    toDsl: () => ({})
  };
  const execute = vi.fn(async () => true);
  const engine = {
    current: { value: current },
    simulator: {
      rendered: { value: Symbol() },
      renderer: { context: { __id: current.id, __refs: {} } },
      contentWindow: window
    },
    project: { value: project },
    service: {
      genVueContent: vi.fn(async (_p, dsl) => dsl.source),
      parseVue: vi.fn(async (_p, dsl) => dsl),
      getFile: vi.fn(async () => current.toDsl())
    },
    applyAI: vi.fn(async (dsl) => {
      current.source = dsl.source;
      return true;
    }),
    toolRegistry: { get: () => ({ parameters: [] }), execute }
  };
  const saveChat = vi.fn(async (_body: any) => true);
  const requestApproval = vi.fn(async () => true);
  const streamCompletion = vi.fn(async (_t, _c, onChunk) => {
    onChunk(outputs.shift() || '');
    return {
      done: vi.fn(),
      reasoning: '',
      usage: null,
      modelUsed: '',
      reasoningTime: 0
    };
  });
  const { executeEditorStep } = useEditorStep({
    getEngine: () => engine as any,
    getToolDirectMode: () => mode,
    postChat: vi.fn(async () => ({ chat: { id: 'edit' } })),
    saveChat,
    streamCompletion,
    requestApproval,
    setStatus: vi.fn(),
    updateTopic: vi.fn(async () => ({}))
  });
  const slots: EditorStepResult[] = [];
  const run = (step: PlanStep) =>
    executeEditorStep('topic', 'user', step, 0, [step], Date.now(), slots);
  return {
    engine,
    requestApproval,
    streamCompletion,
    execute,
    run,
    slots,
    saveChat
  };
}

const edit: PlanStep = {
  id: 's1',
  type: 'diff',
  description: '修改标题',
  target: 'page',
  verify: ['新']
};

afterEach(() => {
  vi.useRealTimers();
  document.body.innerHTML = '';
});

function simulate(outputs: string[], texts: string[]) {
  const values = setup(outputs);
  const { engine, execute } = values;
  const current = engine.current.value;
  current.nodes = [{ id: 'title', name: 'h1', children: '新' }];
  engine.service.parseVue.mockImplementation(async (_p, dsl) => ({
    ...dsl,
    nodes: current.nodes
  }));
  execute.mockImplementation(async () => {
    engine.simulator.rendered.value = Symbol();
    const el = document.createElement('h1');
    el.dataset.vtj = 'title';
    el.innerText = texts.shift() || '新';
    el.getBoundingClientRect = () => new DOMRect(0, 0, 200, 40);
    document.body.replaceChildren(el);
    return true;
  });
  return values;
}

describe('Editor 验证链', () => {
  it.each(['diff', 'vue_code'] as const)(
    '未规划任何检查时 %s 自动核对预览，只刷新一次',
    async (type) => {
      const code =
        type === 'diff'
          ? patch('<div>旧</div>', '<h1>新</h1>')
          : '\x60\x60\x60vue\n<template><h1>新</h1></template>\n\x60\x60\x60';
      const { run, execute, slots, saveChat } = simulate([code], ['新']);
      const result = await run({ ...edit, type, verify: undefined });
      expect(result.error).toBeNull();
      expect(execute).toHaveBeenCalledTimes(1);
      expect(execute).toHaveBeenCalledWith('refresh', []);
      expect(slots[0].verification).toMatchObject({
        stage: 'preview',
        passed: true
      });
      const last = saveChat.mock.calls.at(-1)![0];
      const { verification } = JSON.parse(last.toolContent);
      expect(verification.evidence).toContain('已读回');
      expect(verification.evidence).toContain('1 项静态文字或控件');
    }
  );

  it.each([true, false])(
    '实际文字不匹配时根据最新文件修复一次，重验结果为 %s',
    async (succeeds) => {
      vi.useFakeTimers();
      const { run, execute, slots, streamCompletion, requestApproval } =
        simulate(
          [
            patch('<div>旧</div>', '<h1>新</h1>'),
            patch('<h1>新</h1>', '<h1 class="fixed">新</h1>')
          ],
          ['旧', succeeds ? '新' : '旧']
        );
      const pending = run(edit);
      await vi.runAllTimersAsync();
      const result = await pending;
      expect(slots[0].turns[1].prompt).toContain('可见文字与保存内容不一致');
      expect(streamCompletion).toHaveBeenCalledTimes(2);
      expect(requestApproval).toHaveBeenCalledTimes(2);
      expect(execute).toHaveBeenCalledTimes(2);
      expect(result.error === null).toBe(succeeds);
      expect(slots[0].verification).toMatchObject({
        stage: 'preview',
        passed: succeeds
      });
    }
  );

  it('不能删除未通过的检查目标来宣告修复', async () => {
    vi.useFakeTimers();
    const { run, engine, requestApproval } = simulate(
      [
        patch('<div>旧</div>', '<h1>新</h1>'),
        patch('<h1>新</h1>', '<p>新</p>')
      ],
      ['旧']
    );
    engine.service.parseVue
      .mockResolvedValueOnce({ id: 'page', source: '<h1>新</h1>' })
      .mockResolvedValueOnce({ id: 'page', source: '<p>新</p>', nodes: [] });
    const pending = run(edit);
    await vi.runAllTimersAsync();
    expect((await pending).error).toContain('移除了');
    expect(requestApproval).toHaveBeenCalledOnce();
  });

  it('未收到新渲染时不使用旧页面，不让模型盲目改写', async () => {
    vi.useFakeTimers();
    const { run, execute, slots, streamCompletion } = simulate(
      [patch('<div>旧</div>', '<h1>新</h1>')],
      []
    );
    execute.mockResolvedValue(true);
    const pending = run(edit);
    await vi.runAllTimersAsync();
    expect((await pending).error).toContain('未收到');
    expect(slots[0].verification?.passed).toBe(false);
    expect(streamCompletion).toHaveBeenCalledOnce();
    expect(execute).toHaveBeenCalledOnce();
  });

  it('拒绝空改动，纠正后读回实际源码，并在回放和总结中区分源码与页面', async () => {
    const { run, slots, engine, saveChat, requestApproval } = setup([
      patch('<div>旧</div>', '<!--新-->\n<div>旧</div>'),
      patch('<div>旧</div>', '<div>新</div>')
    ]);
    const result = await run(edit);
    expect(result.error).toBeNull();
    expect(requestApproval).toHaveBeenCalledTimes(1);
    expect(engine.service.getFile).toHaveBeenCalledTimes(1);
    expect(slots[0].turns[1].prompt).toContain('注释');
    expect(slots[0].verification).toMatchObject({
      stage: 'source',
      passed: true
    });
    const latest = saveChat.mock.calls[saveChat.mock.calls.length - 1][0];
    expect(JSON.parse(latest.toolContent).verification).toEqual(
      slots[0].verification
    );
    const rounds = ref<ConversationRound[]>([]);
    const { loadChatHistory } = useReplayChat(
      {
        setStatus: vi.fn(),
        getChats: vi.fn(async () => [
          {
            agentRole: 'architect',
            id: 'plan',
            content: '{"intent":"改标题","steps":[]}'
          },
          {
            ...latest,
            agentRole: 'editor',
            stepId: edit.id,
            status: 'Success',
            content: result.content,
            stepMeta: { ...edit, stepId: edit.id }
          }
        ]) as any
      },
      rounds
    );
    await loadChatHistory('topic');
    const replay = rounds.value[0].editorResults[0];
    expect(replay.turns[0].type).toBe('diff');
    expect(replay.verification).toEqual(slots[0].verification);
    expect(replay.step.verify).toEqual(['新']);
    const prompt = buildSummaryPrompt('改标题', null, [
      {
        ...edit,
        stepId: 's1',
        content: '',
        tokens: 0,
        duration: 1,
        status: 'completed',
        error: null,
        verification: replay.verification
      }
    ]);
    expect(prompt).toContain('已读回');
    expect(prompt).toContain('页面效果未验证');
  });

  it('解析返回错误数组或转换丢节点时反馈给模型，不能上报完成', async () => {
    const { engine, run, slots, requestApproval } = setup([
      patch('<div>旧</div>', '<div>新</div>'),
      patch('<div>旧</div>', '<div>新</div>'),
      patch('<div>旧</div>', '<span>新</span>')
    ]);
    engine.service.parseVue
      .mockResolvedValueOnce(['不兼容的指令'])
      .mockResolvedValueOnce({ id: 'page', source: '<div>缺</div>' });
    await run(edit);
    expect(slots[0].turns[1].prompt).toContain('不兼容的指令');
    expect(slots[0].turns[2].prompt).toContain('转换后检查未通过');
    expect(requestApproval).toHaveBeenCalledTimes(1);
    expect(engine.applyAI).toHaveBeenCalledTimes(1);
    expect(slots[0].verification?.passed).toBe(true);
    expect(engine.current.value.source).toBe('<span>新</span>');
  });

  it('保存后仍检查实际内容，失败时基于最新文件修复', async () => {
    const { engine, run, slots } = setup([
      patch('<div>旧</div>', '<div>新</div>'),
      patch('<div>缺</div>', '<span>新</span>')
    ]);
    engine.applyAI.mockImplementationOnce(async () => {
      engine.current.value.source = '<div>缺</div>';
      return true;
    });
    const result = await run(edit);
    expect(result.error).toBeNull();
    expect(slots[0].turns[1].prompt).toContain('保存后检查未通过');
    expect(engine.service.getFile).toHaveBeenCalledTimes(2);
    expect(engine.current.value.source).toBe('<span>新</span>');
  });

  it('解析服务返回字符串错误时反馈给模型，不调用写入', async () => {
    const output = patch('<div>旧</div>', '<div>新</div>');
    const { engine, run } = setup([output, output]);
    engine.service.parseVue.mockResolvedValue('语法错误');
    expect((await run(edit)).error).toContain('语法错误');
    expect(engine.applyAI).not.toHaveBeenCalled();
  });

  it('审批期间用户手动改动同一文件，拒绝覆盖', async () => {
    const { run, requestApproval, engine } = setup([
      patch('<div>旧</div>', '<div>新</div>')
    ]);
    requestApproval.mockImplementationOnce(async () => {
      engine.current.value.source = '手动编辑';
      return true;
    });
    expect((await run(edit)).error).toContain('内容已更改');
    expect(engine.applyAI).not.toHaveBeenCalled();
  });

  it('读回失败时即使刷新成功也停止并记录原因', async () => {
    const { run, slots, engine } = setup([
      '```vue\n<template><div>新</div></template>\n```'
    ]);
    engine.service.getFile.mockRejectedValueOnce(new Error('读取失败'));
    const result = await run({ ...edit, type: 'vue_code' });
    expect(result.error).toContain('读取失败');
    expect(slots[0].verification).toMatchObject({
      passed: false,
      stage: 'source'
    });
    expect(slots[0].error).toBe(result.error);
  });

  it('模型重复提交同一无效修改时停止，不反复审批和写入', async () => {
    const noop = patch('<div>旧</div>', '<div>旧</div>');
    const { run, engine, requestApproval, streamCompletion } = setup([
      noop,
      noop
    ]);
    const result = await run({ ...edit, verify: [] });
    expect(result.error).toContain('修改前后源码相同');
    expect(streamCompletion).toHaveBeenCalledTimes(2);
    expect(requestApproval).not.toHaveBeenCalled();
    expect(engine.applyAI).not.toHaveBeenCalled();
  });

  it('补丁包含替换表达式特殊字符时仍逐字保留', async () => {
    const { run, engine } = setup([patch('<div>旧</div>', '<div>新$$</div>')]);
    expect((await run(edit)).error).toBeNull();
    expect(engine.current.value.source).toBe('<div>新$$</div>');
  });

  it('审批期间用户切换了文件，不写入新目标', async () => {
    const { run, requestApproval, engine } = setup([
      patch('<div>旧</div>', '<div>新</div>')
    ]);
    requestApproval.mockImplementationOnce(async () => {
      engine.current.value.id = 'other';
      return true;
    });
    expect((await run(edit)).error).toContain('切换');
    expect(engine.applyAI).not.toHaveBeenCalled();
  });

  it.each(['on', 'off'] as const)(
    '验收失败时禁止模型绕过或重写检查条件（%s）',
    async (mode) => {
      const { run, execute, slots, streamCompletion } = setup(
        ['{"action":"getPreviewValidation","parameters":[]}'],
        mode
      );
      execute.mockRejectedValueOnce(new Error('预览不匹配'));
      const result = await run({
        id: 'v',
        type: 'tool_call',
        toolName: 'getPreviewValidation',
        parameters: [],
        description: '验证页面'
      });
      expect(result.error).toContain('预览不匹配');
      expect(slots[0].verification?.passed).toBe(false);
      expect(streamCompletion).toHaveBeenCalledTimes(mode === 'on' ? 0 : 1);
    }
  );
});
