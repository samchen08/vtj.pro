import { ref } from 'vue';
import { ConfigError } from '@vtj/renderer';
import type { ApiSchema, GlobalConfig } from '@vtj/core';
import type { ToolParameter } from '../../src/framework';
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
    apis: [] as ApiSchema[],
    globals: {} as GlobalConfig,
    blocks: [],
    toDsl: () => ({})
  };
  const execute = vi.fn(
    async (_action: string, _params: unknown[]): Promise<unknown> => true
  );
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
    toolRegistry: {
      get: () => ({ parameters: [] as ToolParameter[] }),
      execute
    }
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
  const run = (step: PlanStep, request?: string) =>
    executeEditorStep(
      'topic',
      'user',
      step,
      0,
      [step],
      Date.now(),
      slots,
      undefined,
      undefined,
      request
    );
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

it('审批期间出现同名文件时，实际调用前阻止重复写入', async () => {
  const { engine, run, requestApproval, execute } = setup([]);
  engine.toolRegistry.get = () => ({
    parameters: [{ name: 'block', type: 'object', required: true }]
  });
  requestApproval.mockImplementationOnce(async () => {
    Object.assign(engine.project.value, {
      blocks: [{ name: 'PostCard', id: 'original' }]
    });
    return true;
  });
  const result = await run({
    id: 's',
    type: 'tool_call',
    toolName: 'createBlock',
    parameters: [{ name: 'PostCard' }],
    description: '新建卡片'
  });
  expect(result.error).toContain('original');
  expect(execute).not.toHaveBeenCalled();
});

it('模型调用写入工具失败时保留原始错误，不再重复执行', async () => {
  const params = [{ name: 'Splash' }];
  const { execute, run, streamCompletion, saveChat } = setup(
    [JSON.stringify({ action: 'createPage', parameters: params })],
    'off'
  );
  execute.mockRejectedValueOnce(new Error('页面已经存在'));
  const result = await run({
    id: 's',
    type: 'tool_call',
    toolName: 'createPage',
    parameters: params,
    description: '创建启动页'
  });
  expect(result.error).toContain('已经存在');
  expect(execute).toHaveBeenCalledOnce();
  expect(streamCompletion).toHaveBeenCalledOnce();
  expect(saveChat.mock.calls.map(([call]) => call.status)).toEqual([
    'Pending',
    'Error'
  ]);
});

it('工具直调失败以 Error 落库，执行前不能先标成功', async () => {
  const { engine, run, execute, saveChat, slots } = setup([]);
  engine.toolRegistry.get = () => ({
    parameters: [{ name: 'page', type: 'object', required: true }]
  });
  execute.mockRejectedValueOnce(new Error('页面名称【Splash】已经存在'));
  const result = await run({
    id: 's',
    type: 'tool_call',
    toolName: 'createPage',
    parameters: [{ name: 'Splash' }],
    description: '创建启动页'
  });
  expect(result.error).toContain('已经存在');
  expect(slots[0].error).toBe(result.error);
  expect(saveChat.mock.calls.map(([body]) => body.status)).toEqual([
    'Pending',
    'Error'
  ]);
  expect(saveChat.mock.calls[1][0].message).toBe(result.error);
  expect(JSON.parse(saveChat.mock.calls[1][0].toolContent).success).toBe(false);
});

it('页面引用区块缺必填参数，反馈重试且审批前不写入', async () => {
  const source = [
    '```vue',
    '<template><PostCard :avatar="url" /></template>',
    '```'
  ].join('\n');
  const { engine, run, slots, requestApproval } = setup([source, source]);
  const block = {
    id: 'card',
    name: 'PostCard',
    props: [{ name: 'post', required: true }]
  };
  Object.assign(engine.project.value, {
    getBlock: () => block,
    blocks: [block]
  });
  engine.service.getFile.mockResolvedValue(block as any);
  engine.service.parseVue.mockResolvedValue({
    id: 'page',
    nodes: [
      {
        name: 'PostCard',
        from: { type: 'Schema', id: 'card' },
        props: { avatar: 'a' }
      }
    ]
  });
  const result = await run({
    id: 's',
    type: 'vue_code',
    description: '生成社区页面'
  });
  expect(slots[0].turns[0].prompt).toContain('"required":["post"]');
  expect(slots[0].turns[1].prompt).toContain('缺少必填属性 post');
  expect(result.error).toContain('PostCard');
  expect(requestApproval).not.toHaveBeenCalled();
  expect(engine.applyAI).not.toHaveBeenCalled();
});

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

describe('区块引用转换', () => {
  const block = { id: 'umgdp6lp', name: 'SHDDWDetailDrawerA' };
  const path = '@/components/umgdp6lp.vue';
  const wrong = '@/components/SHDDWDetailDrawerA.vue';
  const tag = 'ShddwDetailDrawerA';
  const source = (name: string, from: string) =>
    `<template><h1>新</h1><${name} :row="currentRow" v-model="detailVisible" /></template>
<script setup lang="ts">
import ${name} from '${from}';
</script>`;
  const diff = (name: string, from: string) =>
    patch('<div>旧</div>', source(name, from));

  it('错误路径在审批前反馈，改用 ID 后允许归一化标签并验证读回结果', async () => {
    const { engine, run, slots, requestApproval } = simulate(
      [diff(block.name, wrong), diff(block.name, path)],
      ['新']
    );
    Object.assign(engine.project.value, {
      blocks: [block],
      getBlock: () => block
    });
    engine.service.getFile.mockImplementation(async (id?: string) =>
      id === block.id
        ? { ...block, props: ['row', 'modelValue'] }
        : engine.current.value.toDsl()
    );
    engine.service.parseVue
      .mockResolvedValueOnce({ id: 'page', nodes: [{ name: tag }] })
      .mockResolvedValueOnce({
        id: 'page',
        source: source(tag, path),
        nodes: [
          ...engine.current.value.nodes,
          { name: tag, from: { type: 'Schema', id: block.id } }
        ]
      });
    engine.applyAI.mockImplementation(async (dsl) => {
      engine.current.value.source = dsl.source;
      engine.current.value.nodes = dsl.nodes;
      return true;
    });
    const result = await run({
      ...edit,
      verify: [block.name, 'detailVisible']
    });
    expect(slots[0].turns[0].prompt).toContain('importPath=' + path);
    expect(slots[0].turns[1].prompt).toContain(wrong);
    expect(slots[0].turns[1].prompt).toContain('请使用 ' + path);
    expect(result.error).toBeNull();
    expect(requestApproval).toHaveBeenCalledOnce();
    expect(engine.applyAI).toHaveBeenCalledOnce();
    expect(slots[0].verification?.evidence).toContain('已核对 ' + block.name);
  });

  it('没有 verify 时也拦截重复的错误路径，不能写入', async () => {
    const { engine, run, requestApproval, streamCompletion } = setup([
      diff(block.name, wrong),
      diff(block.name, wrong)
    ]);
    Object.assign(engine.project.value, { blocks: [block] });
    const result = await run({ ...edit, verify: [] });
    expect(result.error).toContain('连续两次');
    expect(result.error).toContain(path);
    expect(streamCompletion).toHaveBeenCalledTimes(2);
    expect(requestApproval).not.toHaveBeenCalled();
    expect(engine.applyAI).not.toHaveBeenCalled();
  });
});

describe('Editor 验证链', () => {
  it.each(['diff', 'vue_code'] as const)(
    '%s 兼容旧计划的自身文件名，提示、转换和读回只要求业务标记',
    async (type) => {
      const source = '<h1>新</h1>';
      const code =
        type === 'diff'
          ? patch('<div>旧</div>', source)
          : ['```vue', '<template>' + source + '</template>', '```'].join('\n');
      const { engine, run, slots, streamCompletion } = simulate([code], ['新']);
      Object.assign(engine.project.value, {
        getFile: () => ({ id: 'page', name: 'SiteNavbar' })
      });
      const step = { ...edit, type, verify: ['SiteNavbar', '新'] };
      expect((await run(step)).error).toBeNull();
      expect(streamCompletion).toHaveBeenCalledOnce();
      expect(slots[0].turns[0].prompt).toContain('当前文件名：SiteNavbar');
      expect(slots[0].turns[0].prompt).toContain('：["新"]');
      expect(slots[0].verification?.evidence).toContain('已核对 新');
      expect(step.verify).toEqual(['SiteNavbar', '新']);
    }
  );

  it.each([
    ['MarketingHome', '组装营销首页'],
    ['SiteNavbar', '显式声明 SiteNavbar 组件名称']
  ])('仍要求 %s 中的引用或明确声明的标记', async (name, description) => {
    const code = patch('<div>旧</div>', '<h1>新</h1>');
    const { engine, run, slots, requestApproval } = setup([code, code]);
    Object.assign(engine.project.value, {
      getFile: () => ({ id: 'page', name })
    });
    await run({ ...edit, description, verify: ['SiteNavbar', '新'] });
    expect(slots[0].turns[1].prompt).toContain(
      '缺少要求的源码标记：SiteNavbar'
    );
    expect(requestApproval).not.toHaveBeenCalled();
  });

  it('转换保留样式但保存后丢失时不能报告成功', async () => {
    const source = '<style>.gpu__face {background:red}</style>';
    const { engine, run, slots } = setup([patch('<div>旧</div>', source)]);
    engine.applyAI.mockImplementationOnce(async () => {
      engine.current.value.source =
        '<style>.dim .gpu__face {background:red}</style>';
      return true;
    });
    const result = await run({ ...edit, verify: ['.gpu__face'] });
    expect(result.error).toContain('读回源码缺少样式');
    expect(slots[0].verification?.passed).toBe(false);
  });

  it('自动预览检查静态装饰节点，第一次背景透明时要求修复', async () => {
    vi.useFakeTimers();
    const first = '<style>.gpu__face {background:red}</style>';
    const next = '<style>.gpu__face {background:blue}</style>';
    const { engine, execute, run, slots } = setup([
      patch('<div>旧</div>', first),
      patch(first, next)
    ]);
    const current = engine.current.value;
    current.nodes = [{ id: 'gpu', name: 'div', props: { class: 'gpu__face' } }];
    engine.service.parseVue.mockImplementation(async (_p, dsl) => ({
      ...dsl,
      nodes: current.nodes
    }));
    execute.mockImplementation(async () => {
      engine.simulator.rendered.value = Symbol();
      const el = document.createElement('div');
      el.dataset.vtj = 'gpu';
      el.className = 'gpu__face';
      el.getBoundingClientRect = () => new DOMRect(0, 0, 30, 20);
      if (current.source === next) el.style.background = 'blue';
      document.body.replaceChildren(el);
      return true;
    });
    const pending = run({ ...edit, verify: ['.gpu__face'] });
    await vi.runAllTimersAsync();
    expect((await pending).error).toBeNull();
    expect(slots[0].turns[1].prompt).toContain('背景透明');
    expect(slots[0].verification?.evidence).toContain('1 项计算样式');
    expect(engine.applyAI).toHaveBeenCalledTimes(2);
  });

  it.each(['diff', 'vue_code'] as const)(
    '%s 无 verify 也拦截转换丢失，补丁变化但同一规则反复丢失只重试一次',
    async (type) => {
      const outputs = ['red', 'blue'].map((color) => {
        const code = `<template><div class="gpu__face"/></template>
          <style>.gpu__face { background: ${color} }</style>`;
        return type === 'diff'
          ? patch('<div>旧</div>', code)
          : ['```vue', code, '```'].join('\n');
      });
      const { engine, run, slots, requestApproval, streamCompletion } =
        setup(outputs);
      engine.service.parseVue.mockResolvedValue({
        id: 'page',
        source: '<style>.is-dim .gpu__face {background:gray}</style>'
      });
      const result = await run({ ...edit, type, verify: [] });
      expect(result.error).toContain('停止自动重试');
      expect(slots[0].turns[1].prompt).toContain('.gpu__face');
      expect(slots[0].turns[1].prompt).toContain('转换');
      expect(slots[0].verification?.passed).toBe(false);
      expect(streamCompletion).toHaveBeenCalledTimes(2);
      expect(requestApproval).not.toHaveBeenCalled();
      expect(engine.applyAI).not.toHaveBeenCalled();
    }
  );

  it('修复轮不能删除上次在转换时丢失的基础规则绕过检查', async () => {
    const base = '<style>.gpu__face { background:red; }</style>';
    const dim = '<style>.is-dim .gpu__face { background:gray; }</style>';
    const { engine, run } = setup([
      patch('<div>旧</div>', base),
      patch('<div>旧</div>', dim)
    ]);
    engine.service.parseVue.mockResolvedValue({ id: 'page', source: dim });
    const result = await run({ ...edit, verify: ['.gpu__face'] });
    expect(result.error).toContain('.gpu__face');
    expect(engine.applyAI).not.toHaveBeenCalled();
  });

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

  it('未收到新渲染时保留已读回的修改，不把旧画面当作通过或回滚依据', async () => {
    vi.useFakeTimers();
    const { run, execute, slots, streamCompletion, engine } = simulate(
      [patch('<div>旧</div>', '<h1>新</h1>')],
      []
    );
    execute.mockResolvedValue(true);
    const pending = run(edit);
    await vi.runAllTimersAsync();
    expect((await pending).error).toBeNull();
    expect(slots[0].verification).toMatchObject({
      stage: 'source',
      passed: true,
      previewDeferred: true,
      runtimePassed: true,
      evidence: expect.stringContaining('未收到')
    });
    expect(engine.applyAI).toHaveBeenCalledOnce();
    expect(engine.current.value.source).toBe('<h1>新</h1>');
    expect(streamCompletion).toHaveBeenCalledOnce();
    expect(execute).toHaveBeenCalledOnce();
  });

  it.each([true, false])(
    '标题修改前已有透明按钮为 %s，仅新引入的异常触发纠错和回滚',
    async (wasHidden) => {
      vi.useFakeTimers();
      const { engine, run, execute, slots, streamCompletion } = simulate(
        [
          patch('<div>旧</div>', '<h1>新</h1>'),
          patch('<h1>新</h1>', '<h1 class="fix">新</h1>')
        ],
        []
      );
      const current = engine.current.value;
      const button = { name: 'button', children: '更多' };
      current.nodes = [
        { id: 'title', name: 'h1', children: '旧' },
        { id: 'old', ...button }
      ];
      const draw = (id: string, hidden: boolean) => {
        document.body.innerHTML = `<h1 data-vtj="title">新</h1>
          <button data-vtj="${id}" style="opacity:${hidden ? 0 : 1}">更多</button>`;
        document.querySelectorAll('h1,button').forEach((node) => {
          node.getBoundingClientRect = () => new DOMRect(0, 0, 60, 20);
        });
      };
      draw('old', wasHidden);
      engine.service.parseVue.mockImplementation(async (_, dsl) => ({
        ...dsl,
        nodes: [
          { id: 'title', name: 'h1', children: '新' },
          { id: 'regenerated', ...button }
        ]
      }));
      engine.applyAI.mockImplementation(async (dsl) => {
        current.source = dsl.source;
        current.nodes = dsl.nodes;
        return true;
      });
      execute.mockImplementation(async () => {
        engine.simulator.rendered.value = Symbol();
        draw('regenerated', true);
        return true;
      });
      const pending = run(edit);
      await vi.runAllTimersAsync();
      const result = await pending;
      expect(streamCompletion).toHaveBeenCalledTimes(wasHidden ? 1 : 2);
      if (wasHidden) {
        expect(result.error).toBeNull();
        expect(engine.applyAI).toHaveBeenCalledOnce();
        expect(slots[0].verification?.evidence).toContain('修改前');
      } else {
        expect(result.error).toContain('已恢复');
        expect(current.source).toBe('<div>旧</div>');
      }
    }
  );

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

describe('运行时错误归因与恢复', () => {
  const name = 'getSalesChart';
  const bad = '(req) => { return { data: { series: [] } }';
  const fixed = bad + ' }';
  const mockTemplate = { type: 'JSFunction' as const, value: fixed };
  const update = { name, mockTemplate };
  const tool = (action: string, ...parameters: unknown[]) =>
    JSON.stringify({ action, parameters });
  const vue = '```vue\n<template><h1>新</h1></template>\n```';
  const code = { ...edit, type: 'vue_code' as const };
  function brokenChart(outputs = [tool('setApi', update)]) {
    const context = simulate([vue, ...outputs], ['新']);
    const { engine, execute } = context;
    const api: ApiSchema = {
      id: 'api-1',
      name,
      url: '/chart',
      mock: true,
      label: '销售',
      mockTemplate: { ...mockTemplate, value: bad }
    };
    engine.project.value.apis.push(api);
    const error = new ConfigError(
      new SyntaxError("Unexpected token ')'"),
      {
        source: 'api',
        name,
        field: 'mockTemplate.value'
      },
      bad
    );
    execute
      .mockResolvedValueOnce(error)
      .mockImplementationOnce(async (_, [input]) => Object.assign(api, input));
    return { ...context, api, error };
  }

  it('修复报错的接口并恢复原 Vue 步骤的读回、预览和审计', async () => {
    const { run, slots, api, execute, requestApproval, engine, saveChat } =
      brokenChart();
    const result = await run(code);
    expect(result.error).toBeNull();
    expect(execute.mock.calls.map(([name]) => name)).toEqual([
      'refresh',
      'setApi',
      'refresh'
    ]);
    expect(requestApproval).toHaveBeenCalledTimes(2);
    expect(slots[0].turns[1].prompt).toContain(
      'getSalesChart.mockTemplate.value'
    );
    expect(slots[0].turns[1].approval?.action).toBe('setApi');
    expect(engine.applyAI).toHaveBeenCalledOnce();
    expect(engine.service.getFile).toHaveBeenCalledOnce();
    expect(api).toMatchObject({
      ...update,
      id: 'api-1',
      label: '销售',
      url: '/chart',
      mock: true
    });
    expect(slots[0].verification).toMatchObject({
      stage: 'preview',
      runtimePassed: true,
      passed: true
    });
    expect(
      JSON.parse(saveChat.mock.calls.at(-1)![0].toolContent)
    ).toMatchObject({
      action: 'setApi',
      verification: { stage: 'preview', passed: true }
    });
  });

  it.each([
    tool('setApi', { ...update, name: 'other' }),
    tool('setApi', { ...update, url: '/other' }),
    tool('setApi', { ...update, mock: false }),
    tool('setApis', [update]),
    tool('setApi', update, update),
    tool('setGlobalStore', '() => ({})'),
    tool('setApi', {
      ...update,
      mockTemplate: { ...mockTemplate, value: '() => {' }
    }),
    vue
  ])('配置修复不能改写其他字段或组件 %s', async (output) => {
    const { run, execute, requestApproval, engine } = brokenChart([
      output,
      output
    ]);
    expect((await run(code)).error).toContain('只能通过 setApi');
    expect(execute).toHaveBeenCalledOnce();
    expect(requestApproval).toHaveBeenCalledOnce();
    expect(engine.applyAI).toHaveBeenCalledTimes(2);
    expect(engine.applyAI.mock.calls[1][0].source).toBe('<div>旧</div>');
  });

  it('拒绝审批或审批期间配置被编辑时不执行写入', async () => {
    for (const allow of [true, false]) {
      const { run, execute, requestApproval, api } = brokenChart();
      requestApproval
        .mockResolvedValueOnce(true)
        .mockImplementationOnce(async () => {
          if (allow) api.label = '手动修改';
          return allow;
        });
      expect((await run(code)).error).toBeTruthy();
      expect(execute).toHaveBeenCalledOnce();
      expect(api.mockTemplate?.value).toBe(bad);
    }
  });

  it.each(['on', 'off'] as const)(
    '独立刷新也可定向修复全局配置（%s）',
    async (mode) => {
      const outputs = [tool('setGlobalBeforeEach', fixed)];
      if (mode === 'off') outputs.unshift(tool('refresh'));
      const { run, engine, execute, slots } = setup(outputs, mode);
      const globals = engine.project.value.globals;
      globals.beforeEach = { ...mockTemplate, value: bad };
      execute
        .mockResolvedValueOnce(
          new ConfigError(
            new SyntaxError('invalid'),
            {
              source: 'global',
              field: 'beforeEach'
            },
            bad
          )
        )
        .mockImplementationOnce(async () => {
          globals.beforeEach = mockTemplate;
          return true;
        });
      const result = await run({
        id: 'r',
        type: 'tool_call',
        description: '刷新',
        toolName: 'refresh',
        parameters: []
      });
      expect(result.error).toBeNull();
      expect(execute.mock.calls.map(([name]) => name)).toEqual([
        'refresh',
        'setGlobalBeforeEach',
        'refresh'
      ]);
      expect(slots[0].verification).toMatchObject({
        stage: 'runtime',
        passed: true
      });
    }
  );

  it('相同异常来自不同配置时分别验证，不重写组件', async () => {
    const { run, engine, error, execute, requestApproval } = brokenChart([
      tool('setApi', update),
      tool('setGlobalAxios', fixed)
    ]);
    const globals = engine.project.value.globals;
    globals.axios = { ...mockTemplate, value: bad };
    execute
      .mockResolvedValueOnce(
        new ConfigError(
          new SyntaxError(error.message),
          { source: 'global', field: 'axios' },
          bad
        )
      )
      .mockImplementationOnce(async () => {
        globals.axios = mockTemplate;
        return true;
      });
    expect((await run(code)).error).toBeNull();
    expect(requestApproval).toHaveBeenCalledTimes(3);
    expect(engine.applyAI).toHaveBeenCalledOnce();
    expect(execute.mock.calls.map(([name]) => name)).toEqual([
      'refresh',
      'setApi',
      'refresh',
      'setGlobalAxios',
      'refresh'
    ]);
  });

  it('运行时消息中的配置名称不能授权跨步骤写入', async () => {
    const { run, engine, execute } = setup([vue, tool('setApi', update), vue]);
    execute.mockResolvedValueOnce(
      'getSalesChart.mockTemplate.value 运行时报错'
    );
    await run(code);
    expect(execute.mock.calls.some(([name]) => name === 'setApi')).toBe(false);
    expect(engine.applyAI).toHaveBeenCalledTimes(2);
    expect(engine.applyAI.mock.calls[1][0].source).toBe('<div>旧</div>');
  });

  it('配置修复后相同错误仍出现时立即停止', async () => {
    const { run, error, execute, streamCompletion } = brokenChart();
    execute.mockResolvedValueOnce(error);
    expect((await run(code)).error).toContain('连续两次');
    expect(streamCompletion).toHaveBeenCalledTimes(2);
  });

  it('不同组件补丁触发同一错误时忽略堆栈变化，仅重试一次', async () => {
    const { run, execute, streamCompletion, slots } = setup([
      patch('<div>旧</div>', '<div>新</div>'),
      patch('<div>新</div>', '<h1>新</h1>')
    ]);
    execute
      .mockResolvedValueOnce('TypeError: missing\n    at a:1')
      .mockResolvedValueOnce('TypeError: missing\n    at a:2');
    expect((await run(edit)).error).toContain('连续两次');
    expect(slots[0].verification?.passed).toBe(false);
    expect(streamCompletion).toHaveBeenCalledTimes(2);
  });
});

describe('全局写入的运行验证', () => {
  const bad = "(axios) => {axios.defaults.baseURL = '/mock'}";
  const good = '(app) => ({timeout: 10000})';
  const step: PlanStep = {
    id: 's26',
    type: 'tool_call',
    description: '设置全局请求',
    toolName: 'setGlobalAxios',
    parameters: [bad]
  };
  const output = (value: string) =>
    JSON.stringify({ action: 'setGlobalAxios', parameters: [value] });
  it.each(['on', 'off'] as const)(
    '第 26 步写入后发现错误，只修复对应配置并重新刷新（%s）',
    async (mode) => {
      const { engine, run, slots, execute, requestApproval } = setup(
        mode === 'on' ? [output(good)] : [output(bad), output(good)],
        mode
      );
      const globals = engine.project.value.globals;
      engine.toolRegistry.get = () => ({
        parameters: [{ name: 'axios', type: 'string' }]
      });
      execute.mockImplementation(async (action, params) => {
        if (action === 'setGlobalAxios')
          globals.axios = { type: 'JSFunction', value: String(params[0]) };
        else {
          engine.simulator.rendered.value = Symbol();
          if (globals.axios?.value === bad)
            return new ConfigError(
              new TypeError('baseURL'),
              { source: 'global', field: 'axios' },
              bad
            );
        }
        return true;
      });
      expect((await run(step)).error).toBeNull();
      expect(execute.mock.calls.map(([a]) => a)).toEqual([
        'setGlobalAxios',
        'refresh',
        'setGlobalAxios',
        'refresh'
      ]);
      expect(globals.axios?.value).toBe(good);
      expect(requestApproval).toHaveBeenCalledTimes(2);
      expect(engine.applyAI).not.toHaveBeenCalled();
      expect(slots[0].verification).toMatchObject({
        passed: true,
        stage: 'runtime'
      });
    }
  );

  it('全局写入后 refresh 返回 true 但画布没有本次渲染时停止', async () => {
    const { engine, run, execute, slots } = setup([output(good)], 'off');
    execute.mockImplementationOnce(async () => {
      engine.project.value.globals.axios = { type: 'JSFunction', value: good };
      return true;
    });
    expect((await run(step)).error).toContain('未收到全局配置写入后的渲染结果');
    expect(slots[0].verification?.passed).toBe(false);
    expect(execute).toHaveBeenCalledTimes(2);
  });

  it('全局步骤不得修复无关的配置或重写页面', async () => {
    const { engine, run, execute, streamCompletion } = setup(
      [output(good)],
      'off'
    );
    const globals = engine.project.value.globals;
    globals.store = { type: 'JSFunction', value: bad };
    execute
      .mockImplementationOnce(async () => {
        globals.axios = { type: 'JSFunction', value: good };
        return true;
      })
      .mockResolvedValueOnce(
        new ConfigError(
          new TypeError('store'),
          { source: 'global', field: 'store' },
          bad
        )
      );
    expect((await run(step)).error).toContain('globals.store');
    expect(streamCompletion).toHaveBeenCalledOnce();
    expect(engine.applyAI).not.toHaveBeenCalled();
  });
});

describe('批量创建后的写入定位', () => {
  it.each(['成功', '未切换', '拒绝'])(
    '已创建多个区块，按直接依赖打开目标：%s',
    async (outcome) => {
      const { engine, slots, execute, streamCompletion, requestApproval, run } =
        setup([]);
      Object.assign(engine.project.value, {
        getFile: (id: string) => ({ id, name: 'AppHeader' })
      });
      slots.push({
        step: {
          id: 'header',
          type: 'tool_call',
          toolName: 'createBlock',
          description: '创建头部'
        },
        stepIdx: 0,
        done: true,
        error: null,
        content: '',
        reasoning: '',
        turns: [
          {
            type: 'tool_call',
            turn: 0,
            content: '',
            reasoning: '',
            toolAction: 'createBlock',
            toolResult: {
              success: true,
              duration: 1,
              result: { id: 'header-id' }
            }
          }
        ]
      });
      requestApproval.mockResolvedValue(outcome !== '拒绝');
      execute.mockImplementation(async (action) => {
        if (action === 'active' && outcome === '成功')
          engine.current.value.id = 'header-id';
        return true;
      });
      await run({
        type: 'vue_code',
        id: 'write',
        description: '生成导航',
        dependsOn: ['header', 'api']
      });
      expect(execute).toHaveBeenCalledTimes(outcome === '拒绝' ? 0 : 1);
      if (outcome === '成功') {
        expect(slots[1].step.target).toBe('header-id');
        expect(slots[1].turns[1].prompt).toContain('AppHeader');
      } else expect(streamCompletion).not.toHaveBeenCalled();
      expect(engine.applyAI).not.toHaveBeenCalled();
    }
  );
});

describe('局部修改和失败恢复', () => {
  const source =
    '<template><div id="a">旧</div><div id="b">旧</div><p>无关</p></template>';
  const repeated = patch('旧', '新');
  it('重复命中后仍提供本轮任务、验收和冲突位置，按父节点重试', async () => {
    const { run, slots, engine } = setup([
      repeated,
      repeated.replace('SEARCH', 'SEARCH #b')
    ]);
    engine.current.value.source = source;
    const result = await run(
      { ...edit, scopeIds: ['b'] },
      '只改第二项，保留第一项'
    );
    const prompt = slots[0].turns[1].prompt;
    for (const text of [
      '只改第二项，保留第一项',
      edit.description,
      '目标: page',
      '["新"]',
      '#a',
      '#b',
      '失败的 SEARCH',
      '旧'
    ])
      expect(prompt).toContain(text);
    expect(result.error).toBeNull();
    expect(engine.current.value.source).toBe(
      source.replace('"b">旧', '"b">新')
    );
    expect(engine.applyAI).toHaveBeenCalledOnce();
  });

  it('拒绝重试偏离原目标和重复冲突，保留定位信息', async () => {
    for (const second of [patch('无关', '新'), repeated]) {
      const { run, slots, engine, requestApproval } = setup([repeated, second]);
      engine.current.value.source = source;
      const result = await run(edit);
      expect(result.error).toMatch(/原冲突片段|匹配到 2 处/);
      expect(slots[0].turns[0].resultSummary).toContain('#b');
      expect(requestApproval).not.toHaveBeenCalled();
      expect(engine.applyAI).not.toHaveBeenCalled();
    }
  });

  it('两次预览失败时还原最初版本，避免保留中途补丁', async () => {
    vi.useFakeTimers();
    const { run, engine, saveChat } = simulate(
      [patch('旧', '新'), patch('新', '新标题')],
      ['错', '错']
    );
    const pending = run(edit);
    await vi.runAllTimersAsync();
    const result = await pending;
    expect(result.error).toContain('已恢复');
    expect(saveChat.mock.calls.at(-1)?.[0]).toMatchObject({
      status: 'Error',
      message: result.error
    });
    expect(engine.current.value.source).toBe('<div>旧</div>');
    expect(engine.applyAI).toHaveBeenCalledTimes(3);
  });

  it('读回期间出现用户修改时不覆盖', async () => {
    const { run, engine } = setup([patch('旧', '新')]);
    engine.service.getFile.mockImplementationOnce(async () => {
      engine.current.value.source = '用户修改';
      throw new Error('文件已变更');
    });
    const result = await run(edit);
    expect(result.error).toContain('未自动恢复');
    expect(engine.current.value.source).toBe('用户修改');
    expect(engine.applyAI).toHaveBeenCalledOnce();
  });

  it('转换丢失本地导入时即使未设置 verify 也不写入', async () => {
    const { engine, run, requestApproval } = setup([
      patch('旧', '新'),
      patch('旧', '新')
    ]);
    Object.assign(engine.project.value, {
      blocks: [{ id: 'card', name: 'ProductCard' }]
    });
    const nodes = [
      { name: 'ProductCard', from: { type: 'Schema' as const, id: 'card' } }
    ];
    engine.current.value.nodes = nodes;
    engine.service.parseVue.mockImplementation(async (_, dsl) => ({
      ...dsl,
      nodes
    }));
    const result = await run({ ...edit, verify: [] });
    expect(result.error).toContain('缺少区块导入');
    expect(requestApproval).not.toHaveBeenCalled();
  });

  it('延迟显示的根组件只确认源码读回，不盲目修复或声称交互通过', async () => {
    vi.useFakeTimers();
    const { engine, run, slots, streamCompletion } = simulate(
      [patch('旧', '新')],
      []
    );
    engine.current.value.nodes = [
      { id: 'layer', name: 'SideDrawer', directives: [{ name: 'vModel' }] }
    ];
    const pending = run(edit);
    await vi.runAllTimersAsync();
    expect((await pending).error).toBeNull();
    expect(streamCompletion).toHaveBeenCalledOnce();
    expect(slots[0].verification).toMatchObject({
      stage: 'source',
      passed: true
    });
    expect(slots[0].verification?.evidence).toContain('需触发显示');
  });

  it('无验收标记也要防止区块在解析时退化成未关联的标签', async () => {
    const { engine, run, requestApproval } = setup([
      patch('旧', '新'),
      patch('旧', '新')
    ]);
    engine.current.value.nodes = [
      { name: 'Item', from: { type: 'Schema', id: 'item' } }
    ];
    engine.service.parseVue.mockResolvedValue({
      id: 'page',
      nodes: [{ name: 'Item' }]
    });
    expect((await run({ ...edit, verify: [] })).error).toContain('丢失 Schema');
    expect(requestApproval).not.toHaveBeenCalled();
  });
});
