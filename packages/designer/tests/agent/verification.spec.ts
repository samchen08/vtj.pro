import { mockApi } from '@vtj/renderer';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TOOL_CONFIGS } from '../../src/managers/built-in/tools';
import { executeTool } from '../../src/components/widgets/agent/utils/toolExecutor';
import { validatePlan } from '../../src/components/widgets/agent/utils/plan';
import {
  blockImportError,
  blockInputContext,
  blockBindingError,
  emptyClickHandlers,
  functionError,
  readBackSource,
  sourceError
} from '../../src/components/widgets/agent/utils/verification';

const tool = (name: string) => TOOL_CONFIGS.find((item) => item.name === name)!;
const api = { name: 'orders', url: '/orders', mock: true };
const template = { type: 'JSFunction', value: '() => ({ total: 3 })' };
const edit = { id: 'edit', type: 'diff' as const, description: '调整订单列表' };

afterEach(() => {
  vi.useRealTimers();
  document.body.innerHTML = '';
});

describe('写入验证', () => {
  it('不重新校验未改变的区块绑定，新增和改动的绑定仍需读取声明', async () => {
    const getFile = vi.fn().mockRejectedValue(new Error('临时不可用'));
    const engine = {
      project: { value: { toDsl: () => ({}), getBlock: () => ({}) } },
      service: { getFile }
    } as unknown as Parameters<typeof blockBindingError>[0];
    const child = {
      id: 'old',
      name: 'RowItem',
      from: { type: 'Schema' as const, id: 'child' },
      props: { title: '旧' }
    };
    const next = { ...child, id: 'new' };
    expect(await blockBindingError(engine, [next], [child])).toBeUndefined();
    expect(getFile).not.toHaveBeenCalled();
    expect(
      await blockBindingError(engine, [{ ...next, props: {} }], [child])
    ).toContain('无法读取');
    expect(await blockBindingError(engine, [next, next], [child])).toContain(
      '无法读取'
    );
  });

  it.each(['setApi', 'setApis'])(
    '%s 规划时区分更新模拟数据与仅切换开关',
    (toolName) => {
      const step = {
        ...edit,
        type: 'tool_call' as const,
        toolName,
        description: '更新接口模拟数据',
        parameters: toolName === 'setApi' ? [api] : [[api]]
      };
      const plan = { intent: 'test', safety: 'write' as const, steps: [step] };
      expect(validatePlan(plan)[0].message).toContain('mockTemplate');
      step.description = '启用已有模拟，保留 mockTemplate';
      expect(validatePlan(plan)).toEqual([]);
    }
  );

  it('用明确字段阻止遗漏模板和旧模板，支持任意语言的需求', () => {
    const step = {
      id: 'api',
      type: 'tool_call' as const,
      toolName: 'setApi',
      description: 'Update totals',
      verify: ['total'],
      parameters: [{ ...api, mockTemplate: template }]
    };
    const plan = { intent: 'change', safety: 'write' as const, steps: [step] };
    expect(validatePlan(plan)).toEqual([]);
    step.verify = ['total'];
    const similar = {
      ...step,
      parameters: [
        {
          ...api,
          mockTemplate: { ...template, value: '() => ({ subtotal: 3 })' }
        }
      ]
    };
    expect(validatePlan({ ...plan, steps: [similar] })[0].message).toContain(
      'total'
    );
    step.verify = ['subtotal'];
    expect(validatePlan(plan)[0].message).toContain('subtotal');
  });

  it('校对实际返回及项目配置，不把未变化或批量部分写入当成已更新', async () => {
    const config = { ...api, mockTemplate: template };
    const execute = vi.fn(async () => [config]);
    const engine = {
      toolRegistry: { execute },
      project: { value: { apis: [config] } }
    } as any;
    const same = await executeTool(engine, 'setApis', [[config]]);
    expect(same.verification?.evidence).toContain('配置未变化');
    expect(same.verification?.evidence).not.toContain('total');
    const other = { ...config, name: 'stats' };
    const partial = await executeTool(engine, 'setApis', [[config, other]]);
    expect(partial.success).toBe(false);
    expect(partial.verification?.passed).toBe(false);
    const stale = {
      ...config,
      mockTemplate: { ...template, value: '() => 0' }
    };
    execute.mockResolvedValueOnce([stale]);
    expect((await executeTool(engine, 'setApi', [config])).error).toContain(
      'mockTemplate'
    );
    engine.project.value.apis = [stale];
    expect((await executeTool(engine, 'setApi', [config])).error).toContain(
      'mockTemplate'
    );
  });

  it('检查原始修改和保存后源码，拒绝空改动和缺少保留项', () => {
    const before = '<div>列表</div>';
    expect(sourceError(edit, before, before)).toContain('相同');
    expect(sourceError(edit, before, '<!--修改-->\n' + before)).toContain(
      '注释'
    );
    expect(
      sourceError({ ...edit, verify: ['OrderList'] }, before, '<div>新</div>')
    ).toContain('OrderList');
    expect(
      sourceError({ ...edit, verify: ['OrderList'] }, before, '<OrderList/>')
    ).toBeUndefined();
    expect(
      validatePlan({
        intent: '修改',
        safety: 'write',
        steps: [{ ...edit, verify: [' '] }]
      })
    ).toHaveLength(1);
  });

  it('区块标记按嵌套 Schema ID 核对，普通标记仍区分大小写', () => {
    const block = {
      id: 'drawer',
      type: 'block' as const,
      name: 'SHDDWDetailDrawerA',
      title: '详情'
    };
    const step = { ...edit, verify: [block.name, 'openDetail'] };
    const node = {
      name: 'ShddwDetailDrawerA',
      from: { type: 'Schema' as const, id: 'other' }
    };
    const context = {
      blocks: [block],
      dsl: {
        id: 'page',
        name: 'Home',
        nodes: [{ name: 'div', children: [node] }]
      }
    };
    expect(
      sourceError(step, '', block.name + ' openDetail', context)
    ).toContain('缺少区块引用');
    node.from.id = block.id;
    expect(
      sourceError(step, '', '<ShddwDetailDrawerA/> opendetail', context)
    ).toBe('缺少要求的源码标记：openDetail');
    expect(
      sourceError(step, '', '<ShddwDetailDrawerA/> openDetail', context)
    ).toBeUndefined();
  });

  it('只检查变更的本地导入，跳过注释、示例字符串及第三方包', () => {
    const context = {
      blocks: [
        {
          id: 'card',
          type: 'block' as const,
          name: 'Card',
          title: '卡片',
          filePath: 'user/Card'
        }
      ],
      dsl: { id: 'page', name: 'Home', nodes: [] }
    };
    const stale = "import Card from '@/components/Card.vue';";
    const before = `<script setup>${stale}</script>`;
    const after = `<script setup lang="ts">
      ${stale}
      // import Missing from '@/components/Missing.vue'
      const example: string = "import Demo from '@/components/Demo.vue'";
      import Button from 'some-library'
    </script>`;
    expect(blockImportError(before, after, context)).toBeUndefined();
    expect(
      blockImportError('', before.replace('Card.vue', 'Card.svg'), context)
    ).toBeUndefined();
    expect(blockImportError('', after, context)).toContain(
      '@/components/user/Card.vue'
    );
    expect(
      blockImportError('', before.replace('Card from', 'Unknown from'), context)
    ).toContain('未找到本地区块');
  });

  it('按引用去重读取子区块实际声明，未定义输入也明确提供给 Editor', async () => {
    const getFile = vi.fn(async (id: string) => ({
      id,
      name: id,
      props: id === 'A' ? ['data', { name: 'mode' }] : []
    }));
    const block = (id: string) => ({
      name: id,
      from: { type: 'Schema' as const, id }
    });
    const prompt = await blockInputContext(
      {
        project: { value: { getBlock: () => true, toDsl: () => ({}) } },
        service: { getFile }
      } as any,
      [block('A'), { name: 'div', children: [block('A'), block('B')] }]
    );
    expect(getFile).toHaveBeenCalledTimes(2);
    expect(prompt).toContain('"props":["data","mode"]');
    expect(prompt).toContain('"props":[]');
  });

  it('新页面生成前读取区块的真实声明，拦截拆散传参和错误双向绑定', async () => {
    const blocks = [
      {
        id: 'card',
        name: 'PostCard',
        props: [{ name: 'post', type: 'Object', required: true, default: {} }]
      },
      {
        id: 'drawer',
        name: 'CommentDrawer',
        props: ['show', 'comments'],
        emits: [{ name: 'update:show' }, 'submit']
      }
    ];
    const engine = {
      project: {
        value: {
          blocks,
          getBlock: (id: string) => blocks.find((b) => b.id === id),
          toDsl: () => ({})
        }
      },
      service: {
        getFile: async (id: string) => blocks.find((b) => b.id === id)
      }
    } as any;
    const prompt = await blockInputContext(engine, [], {
      ...edit,
      type: 'vue_code'
    });
    expect(prompt).toContain('"required":["post"]');
    expect(prompt).toContain('"emits":["update:show","submit"]');
    const card = {
      name: 'PostCard',
      from: { type: 'Schema' as const, id: 'card' }
    };
    const drawer = {
      name: 'CommentDrawer',
      from: { type: 'Schema' as const, id: 'drawer' }
    };
    const broken = [
      { ...card, props: { avatar: 'a', content: 'b' } },
      {
        ...drawer,
        props: { visible: true },
        events: { 'update:visible': {} as any }
      }
    ];
    const issue = await blockBindingError(engine, broken);
    expect(issue).toMatch(
      /PostCard.*必填属性 post.*CommentDrawer.*update:visible.*update:show/
    );
    expect(await blockBindingError(engine, broken, broken)).toBeUndefined();
    expect(
      await blockBindingError(engine, [
        { ...card, props: { post: { avatar: 'a' } } },
        { ...drawer, directives: [{ name: 'vModel', arg: 'show' }] },
        { ...card, directives: [{ name: 'vBind' }] }
      ])
    ).toBeUndefined();
  });

  it('识别只有注释的空点击函数，保留有行为的实现', () => {
    const block = {
      name: 'Mine',
      methods: {
        logout: { type: 'JSFunction' as const, value: '()=>{/* TODO */}' }
      },
      nodes: [
        {
          name: 'div',
          events: {
            click: {
              name: 'click',
              handler: { type: 'JSFunction' as const, value: 'this.logout' }
            }
          }
        }
      ]
    };
    expect(emptyClickHandlers(block)).toEqual(['logout']);
    block.methods.logout.value = '()=>{this.session.clear()}';
    expect(emptyClickHandlers(block)).toEqual([]);
  });

  it('只要求处理纯转发按钮，不强制监听普通可选事件', async () => {
    const block = {
      id: 'b',
      name: 'ScheduleCard',
      emits: ['buy', 'change'],
      props: [{ name: 'schedule', required: true }],
      nodes: [
        {
          name: 'button',
          events: { click: { handler: { value: 'this.handleBuy' } } }
        }
      ],
      methods: {
        handleBuy: {
          value:
            "() => { if (this.sold) { return; } this.$emit('buy', this.schedule); }"
        }
      }
    };
    const engine = {
      project: { value: { getBlock: () => block, toDsl: () => ({}) } },
      service: { getFile: async () => block }
    } as any;
    const node = {
      name: block.name,
      from: { type: 'Schema' as const, id: 'b' }
    };
    expect(await blockBindingError(engine, [node])).toMatch(/schedule.*buy/);
    expect(
      await blockBindingError(engine, [
        { ...node, props: { schedule: {} }, events: { buy: {} as any } }
      ])
    ).toBeUndefined();
    block.methods.handleBuy.value = "()=>{ this.save(); this.$emit('buy'); }";
    expect(
      await blockBindingError(engine, [{ ...node, props: { schedule: {} } }])
    ).toBeUndefined();
  });

  it('等待异步落盘，排除版本时间差，不能用其他文件的结果通过验证', async () => {
    vi.useFakeTimers();
    const saved = { id: 'p', name: 'Page', nodes: [], __VERSION__: '2' };
    const getFile = vi
      .fn()
      .mockResolvedValueOnce({ ...saved, nodes: [{}] })
      .mockResolvedValue(saved);
    const engine = {
      current: { value: { id: 'p' } },
      project: { value: { toDsl: () => ({}) } },
      service: { getFile, genVueContent: vi.fn(async () => '<div/>') }
    } as any;
    const result = readBackSource(engine, { ...saved, __VERSION__: 'version' });
    await vi.runAllTimersAsync();
    await expect(result).resolves.toBe('<div/>');
    expect(getFile).toHaveBeenCalledTimes(2);
    engine.current.value.id = 'other';
    await expect(readBackSource(engine, saved)).rejects.toThrow('切换');
    engine.current.value.id = 'p';
    getFile.mockResolvedValue(null);
    const failed = expect(readBackSource(engine, saved)).rejects.toThrow(
      '不一致'
    );
    await vi.runAllTimersAsync();
    await failed;
  });

  it('getBlocks 只为 Schema 区块返回真实导入路径', async () => {
    const blocks = [
      { id: 'legacy', name: 'OldCard' },
      { id: 'new', name: 'Card', filePath: 'user/Card', fromType: 'Schema' },
      { id: 'external', name: 'Other', fromType: 'UrlSchema' },
      { id: 'plugin', name: 'Plugin', fromType: 'Plugin' }
    ];
    const read = tool('getBlocks').createHandler({
      project: { blocks }
    } as any);
    await expect(read()).resolves.toMatchObject([
      { importPath: '@/components/legacy.vue' },
      { importPath: '@/components/user/Card.vue', filePath: 'user/Card' },
      { importPath: undefined },
      { importPath: undefined }
    ]);
  });

  it('规划前可跨文件只读检查，不改变焦点，也不能访问项目外文件', async () => {
    const engine = { current: { value: { id: 'page' } } };
    const getFile = vi.fn(async () => ({ id: 'block' }));
    const read = tool('getFileContent').createHandler({
      engine,
      project: { getFile: (id: string) => id === 'block', toDsl: () => ({}) },
      service: { getFile, genVueContent: async () => '<OrderList/>' }
    } as any);
    await expect(read('block')).resolves.toContain('OrderList');
    await expect(read('foreign')).rejects.toThrow();
    expect(getFile).toHaveBeenCalledTimes(1);
    expect(engine.current.value.id).toBe('page');
  });
});

describe('预览检查', () => {
  const check = tool('getPreviewValidation').createHandler({
    engine: {
      current: { value: { id: 'page' } },
      simulator: { contentWindow: window }
    }
  } as any);
  const target = {
    fileId: 'page',
    selector: '.card',
    count: 2,
    layout: 'row',
    text: '已提交'
  };

  it('检查可见文字、数量、横排，不泄漏其他内容或把隐藏节点当成成功', async () => {
    document.body.innerHTML = '<div class="card"></div>'.repeat(3);
    const nodes = Array.from(document.querySelectorAll<HTMLElement>('.card'));
    nodes.forEach((node, i) => {
      node.innerText = i === 0 ? '已提交' : '其他内容';
      node.getBoundingClientRect = () => new DOMRect(i * 110, 0, 100, 80);
    });
    nodes[2].style.opacity = '0';
    const result = await check(target);
    expect(result.visibleCount).toBe(2);
    expect(JSON.stringify(result)).not.toContain('其他内容');
    vi.useFakeTimers();
    const mismatch = expect(check({ ...target, text: '提交' })).rejects.toThrow(
      '文字'
    );
    await vi.runAllTimersAsync();
    await mismatch;
    nodes[1].getBoundingClientRect = () => new DOMRect(20, 0, 100, 80);
    const overlap = expect(check(target)).rejects.toThrow('重叠');
    await vi.runAllTimersAsync();
    await overlap;
  });

  it('拒绝跨文件检查、空条件和任意属性选择器', async () => {
    await expect(check({ ...target, fileId: 'another' })).rejects.toThrow(
      '目标文件'
    );
    await expect(check({ fileId: 'page', selector: 'div' })).rejects.toThrow(
      '无效'
    );
    await expect(
      check({ ...target, selector: 'input[value]' })
    ).rejects.toThrow('无效');
  });
});

describe('Mock 模板静态校验', () => {
  const broken = {
    ...api,
    name: 'getSalesChart',
    mockTemplate: {
      ...template,
      value: '(req) => { return { data: { series: [] } }'
    }
  };

  it.each(['setApi', 'setApis'])(
    '%s 规划和执行均拦截缺少闭合括号的函数',
    async (action) => {
      const execute = vi.fn();
      const engine = {
        project: { value: { apis: [] } },
        toolRegistry: { execute }
      } as any;
      const parameters =
        action === 'setApi'
          ? [broken]
          : [[{ ...api, mockTemplate: template }, broken]];
      const step = {
        ...edit,
        type: 'tool_call' as const,
        toolName: action,
        parameters
      };
      const issues = validatePlan({
        intent: 'test',
        safety: 'write',
        steps: [step]
      });
      expect(issues[0].message).toContain('getSalesChart.mockTemplate.value');
      const result = await executeTool(engine, action, parameters);
      expect(result.verification?.passed).toBe(false);
      expect(result.error).toContain('语法错误');
      expect(execute).not.toHaveBeenCalled();
    }
  );

  it('启用已保存的错误模板也要检查，关闭模拟时不阻止', async () => {
    const execute = vi.fn(async () => ({ ...broken, mock: false }));
    const engine = {
      project: { value: { apis: [{ ...broken, mock: false }] } },
      toolRegistry: { execute }
    } as any;
    const name = broken.name;
    expect(
      (await executeTool(engine, 'setApi', [{ name, mock: true }])).error
    ).toContain('语法错误');
    expect(execute).not.toHaveBeenCalled();
    expect(
      (await executeTool(engine, 'setApi', [{ name, mock: false }])).success
    ).toBe(true);
  });

  it('不执行表达式，拒绝非函数、立即调用和额外语句', () => {
    const probe = vi.fn();
    vi.stubGlobal('probe', probe);
    try {
      for (const value of [
        '123',
        'probe()',
        '(() => probe())()',
        '() => {}; probe()',
        '() => {}, probe()'
      ]) {
        expect(functionError(value)).toBeTruthy();
      }
      for (const value of [
        'function(req){return req?.data};',
        'async () => ({ data: [] })',
        '() => probe()',
        '(x) => { return {series: []} }'
      ]) {
        expect(functionError(value)).toBeUndefined();
      }
      expect(probe).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

it('从实际渲染器到 refresh 保留首个配置错误，恢复原错误处理器', async () => {
  vi.useFakeTimers();
  const previous = vi.fn();
  const provider = { errorHandler: previous };
  const value = '(req) => { return { data: { series: [] } }';
  const engine = {
    provider,
    simulator: {
      refresh() {
        mockApi(
          { mock: vi.fn() },
          {
            id: 'sales',
            name: 'getSalesChart',
            url: '/chart',
            mock: true,
            mockTemplate: { type: 'JSFunction', value }
          }
        );
        provider.errorHandler(new Error('组件后续报错'));
      }
    },
    toolRegistry: { execute: vi.fn() }
  };
  vi.stubGlobal('__simulator__', { engine });
  try {
    const refresh = tool('refresh').createHandler({
      engine,
      config: { activeDelayMs: 0 }
    } as any);
    engine.toolRegistry.execute.mockImplementation(() => refresh());
    const pending = executeTool(engine as any, 'refresh', []);
    await vi.runAllTimersAsync();
    const result = await pending;
    expect(result.configError?.info).toBe(value);
    expect(result.verification).toMatchObject({
      stage: 'runtime',
      passed: false,
      origin: {
        source: 'api',
        name: 'getSalesChart',
        field: 'mockTemplate.value'
      }
    });
    expect(result.result).toContain('getSalesChart.mockTemplate.value');
    expect(provider.errorHandler).toBe(previous);
  } finally {
    vi.unstubAllGlobals();
  }
});

describe('全局函数契约', () => {
  const step = {
    id: 'axios',
    type: 'tool_call' as const,
    toolName: 'setGlobalAxios',
    description: '设置全局请求'
  };
  it('规划和写入均拒绝逗号拼接的两个函数', async () => {
    const parameters = ['(res) => res, (error) => Promise.reject(error)'];
    const toolName = 'setGlobalResponseInterceptor';
    expect(
      validatePlan({
        intent: '设置',
        safety: 'write',
        steps: [{ ...step, toolName, parameters }]
      })[0].message
    ).toContain('globals.response');
    const execute = vi.fn();
    const result = await executeTool(
      { toolRegistry: { execute } } as any,
      toolName,
      parameters
    );
    expect(result.success).toBe(false);
    expect(execute).not.toHaveBeenCalled();
  });
  it('空项目没有画布时也使用实际的 Vue app 初始化配置，定位 defaults 错误', async () => {
    const { Provider } = await import('@vtj/renderer');
    const value =
      "(axios)=>{axios.defaults.baseURL='/api';axios.defaults.timeout=10000}";
    const project = { globals: { axios: { type: 'JSFunction', value } } };
    const engine = {
      project: { value: project },
      current: { value: null },
      provider: { initGlobals: Provider.prototype.initGlobals },
      toolRegistry: { execute: vi.fn(async () => true) }
    };
    const result = await executeTool(
      engine as any,
      step.toolName,
      [value],
      3000,
      undefined,
      step
    );
    expect(result.verification).toMatchObject({
      passed: false,
      origin: { source: 'global', field: 'axios' }
    });
    expect(result.configError?.info).toBe(value);
    expect(tool(step.toolName).description).toContain('Vue');
    expect(tool(step.toolName).parameters[0].description).toContain('=> ({');
  });
});
