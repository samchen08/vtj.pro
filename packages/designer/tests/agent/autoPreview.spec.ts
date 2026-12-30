import { afterEach, describe, expect, it, vi } from 'vitest';
import * as Vue from 'vue';
import { ElButton } from 'element-plus';
import { ContextMode, createRenderer } from '@vtj/renderer';
import type { BlockSchema } from '@vtj/core';
import { finalPreview } from '../../src/components/widgets/agent/utils/finalPreview';
import { executeTool } from '../../src/components/widgets/agent/utils/toolExecutor';
import type { Engine } from '../../src/framework';
import {
  inspectPreview,
  previewTargets,
  retainsTargets
} from '../../src/components/widgets/agent/utils/autoPreview';

const block: BlockSchema = {
  id: 'sample',
  name: 'SamplePage',
  nodes: [
    {
      id: 'main',
      name: 'section',
      children: [
        { id: 'title', name: 'h1', children: '订单列表' },
        { id: 'action', name: 'ElButton', children: '添加订单' },
        {
          id: 'later',
          name: 'p',
          children: '已添加',
          directives: [
            { name: 'vIf', value: { type: 'JSExpression', value: 'false' } }
          ]
        }
      ]
    }
  ]
};

function createEngine() {
  return {
    project: { value: {} },
    current: { value: { id: block.id } },
    simulator: {
      contentWindow: window,
      rendered: { value: Symbol() },
      renderer: { context: { __id: block.id, __refs: {} } }
    }
  } as unknown as Engine;
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});

const navbar: BlockSchema = {
  ...block,
  css: `
    .toggle { display: none }
    @media (max-width: 860px) {
      .nav, .actions { display: none }
      .toggle { display: flex }
    }
  `,
  nodes: [
    { id: 'logo', name: 'span', children: 'VTJ' },
    {
      id: 'actions',
      name: 'div',
      props: { class: 'actions' },
      children: [{ id: 'login', name: 'ElButton', children: '登录' }]
    },
    {
      id: 'toggle',
      name: 'button',
      props: { class: 'toggle', 'aria-label': '展开导航' }
    }
  ]
};

function renderNavbar(width: number) {
  vi.useFakeTimers();
  vi.stubGlobal('innerWidth', width);
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query === '(max-width: 860px)' && width <= 860
  }));
  // jsdom 不执行媒体查询，在模拟器文档中提供当前断点的计算样式。
  document.body.innerHTML = `
    <style>${width <= 860 ? '.actions' : '.toggle'} {display:none}</style>
    <span data-vtj="logo">VTJ</span>
    <div class="actions" data-vtj="actions"><button data-vtj="login">登录</button></div>
    <button class="toggle" data-vtj="toggle"></button>`;
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(
    new DOMRect(0, 0, 80, 32)
  );
  return async (expected = navbar) => {
    const pending = inspectPreview(createEngine(), expected, Symbol());
    await vi.runAllTimersAsync();
    return pending;
  };
}

describe('响应式导航验收', () => {
  it.each([390, 860, 861, 1280])(
    '%ipx 只跳过当前断点的隐藏控件或子树',
    async (width) => {
      const check = renderNavbar(width);
      const result = await check();
      expect(result.status).toBe('passed');
      expect(result.message).toContain('2 项静态文字或控件');
      expect(result.message).toContain(
        `1 项在 ${width}px 视口下按响应式规则隐藏`
      );
    }
  );

  it('隐藏按钮仍需挂载，不能通过删除目标来修复', async () => {
    const check = renderNavbar(1280);
    document.querySelector('.toggle')!.remove();
    const result = await check();
    expect(result.status).toBe('mismatch');
    expect(result.message).toContain('未找到已挂载的 DOM');
    expect(result.message).toContain('.toggle aria-label="展开导航"');
    expect(
      retainsTargets(
        previewTargets(navbar).required,
        previewTargets({ ...navbar, nodes: navbar.nodes!.slice(0, 2) }).required
      )
    ).toBe(false);
  });

  it.each([
    '.toggle { display: none }',
    '.toggle { display: none } @media (max-width: 860px) { .other { display: flex } }',
    '.toggle { display: none !important } @media (max-width: 860px) { .toggle { display: flex } }',
    '@media (max-width: 860px) { .toggle { display: none } }',
    '.toggle { display: none } @media print { .toggle { display: block } }'
  ])('意外或永久隐藏不因媒体规则而放行 %s', async (css) => {
    const check = renderNavbar(1280);
    const result = await check({ ...navbar, css });
    expect(result.status).toBe('mismatch');
    expect(result.message).toContain('1280px，display: none');
  });

  it('媒体条件缺少运行时证据时保留检查，内联隐藏也不能豁免', async () => {
    const check = renderNavbar(1280);
    const toggle = document.querySelector<HTMLElement>('.toggle')!;
    toggle.style.display = 'none';
    expect((await check()).status).toBe('mismatch');
    toggle.style.display = '';
    vi.stubGlobal('matchMedia', undefined);
    expect((await check()).status).toBe('mismatch');
  });

  it('通过模拟器自身的 min-width 判断继承自父级的 visibility', async () => {
    const check = renderNavbar(390);
    const matchMedia = vi.fn((query: string) => ({
      matches: query !== '(min-width: 861px)'
    }));
    vi.stubGlobal('matchMedia', matchMedia);
    document.querySelector('style')!.textContent =
      '.actions { visibility: hidden }';
    const css = `.actions { visibility: hidden }
      @media (min-width: 861px) { .actions { visibility: visible } }`;
    expect((await check({ ...navbar, css })).status).toBe('passed');
    expect(matchMedia).toHaveBeenCalledWith('(min-width: 861px)');
  });

  it('父子互斥的断点使控件始终隐藏时拒绝通过', async () => {
    const check = renderNavbar(390);
    document.querySelector('[data-vtj="login"]')!.className = 'login';
    const css =
      navbar.css +
      `
      .login { display: none }
      @media (max-width: 860px) { .login { display: flex } }
    `;
    expect((await check({ ...navbar, css })).status).toBe('mismatch');
  });

  it('响应式隐藏不能掩盖其他祖先隐藏或整页白屏', async () => {
    const check = renderNavbar(390);
    document.querySelector<HTMLElement>('[data-vtj="login"]')!.style.opacity =
      '0';
    expect((await check()).message).toContain('opacity: 0');
    const wide = renderNavbar(1280);
    expect(
      (await wide({ ...navbar, nodes: navbar.nodes!.slice(-1) })).status
    ).toBe('mismatch');
  });
});

describe('系统预览验收', () => {
  it('目标节点有尺寸、有文字仍需核对实际背景、透明度和动画名称', async () => {
    vi.useFakeTimers();
    const engine = createEngine();
    const expected = {
      ...block,
      nodes: [{ id: 'fan', name: 'div', props: { class: 'fan__blades' } }]
    };
    document.body.innerHTML =
      '<div data-vtj="fan" class="fan__blades">风扇</div><div data-vtj="other"></div>';
    const fan = document.querySelector<HTMLElement>('.fan__blades')!;
    fan.getBoundingClientRect = () => new DOMRect(0, 0, 40, 40);
    const check = async () => {
      const result = inspectPreview(engine, expected, Symbol(), undefined, [
        { name: 'fan__blades', background: true, animations: ['fanSpin'] }
      ]);
      await vi.runAllTimersAsync();
      return result;
    };
    expect((await check()).message).toContain('背景');
    fan.style.backgroundColor = 'red';
    fan.style.animationName = 'other';
    expect((await check()).message).toContain('fanSpin');
    fan.style.animationName = 'fanSpin';
    expect((await check()).status).toBe('passed');
    fan.style.opacity = '0';
    expect((await check()).status).toBe('mismatch');
    fan.style.opacity = '1';
    fan.getBoundingClientRect = () => new DOMRect();
    expect((await check()).status).toBe('mismatch');
  });

  it('使用 VTJ Design 模式渲染并核对标题和 ElButton，跳过条件分支且不触发点击', async () => {
    const engine = createEngine();
    const { renderer, context } = createRenderer({
      Vue,
      window,
      mode: ContextMode.Design,
      dsl: block,
      components: { ElButton }
    });
    const root = document.createElement('div');
    document.body.appendChild(root);
    const app = Vue.createApp({
      render: () => Vue.h(Vue.Suspense, [Vue.h(renderer)])
    });
    app.mount(root);
    try {
      await vi.waitFor(() => expect(root.querySelector('button')).toBeTruthy());
      engine.simulator.renderer!.context = context;
      const click = vi.fn();
      root.querySelector('button')!.addEventListener('click', click);
      // jsdom 没有布局引擎，只模拟尺寸，节点及标识来自真实渲染器。
      vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(
        new DOMRect(0, 0, 100, 30)
      );
      expect(previewTargets(block).required.map((n) => n.name)).toEqual([
        'h1',
        'ElButton'
      ]);
      expect(root.querySelector('[data-vtj="title"]')?.textContent).toBe(
        '订单列表'
      );
      expect(root.querySelector('[data-vtj="later"]')).toBeNull();
      const result = await inspectPreview(engine, block, Symbol());
      expect(result.status).toBe('passed');
      expect(result.message).toContain('2 项');
      expect(result.message).not.toContain('订单列表');
      expect(click).not.toHaveBeenCalled();
    } finally {
      app.unmount();
    }
  });

  it('等待当前文件的挂载完成，隐藏节点和其他页面内容不能替代目标', async () => {
    vi.useFakeTimers();
    const engine = createEngine();
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(
      new DOMRect(0, 0, 100, 30)
    );
    document.body.innerHTML =
      '<h1 data-vtj="title">订单列表</h1><button data-vtj="foreign">添加订单</button>';
    const pending = inspectPreview(engine, block, Symbol());
    await vi.advanceTimersByTimeAsync(200);
    document.body.insertAdjacentHTML(
      'beforeend',
      '<button data-vtj="action">添加订单</button>'
    );
    await vi.runAllTimersAsync();
    expect((await pending).status).toBe('passed');
    document.querySelector<HTMLElement>('[data-vtj="action"]')!.style.display =
      'none';
    const hidden = inspectPreview(engine, block, Symbol());
    await vi.runAllTimersAsync();
    expect((await hidden).status).toBe('mismatch');
  });

  it('不强制显示显式隐藏的节点或子树', () => {
    const targets = previewTargets({
      ...block,
      nodes: [
        { id: 'hidden', name: 'input', props: { type: 'hidden' } },
        {
          id: 'sub',
          name: 'section',
          props: {
            style: { type: 'JSExpression', value: "({display:'none'})" }
          },
          children: [{ id: 'a', name: 'h3', children: '隐藏' }]
        },
        { id: 'show', name: 'button', children: '提交' }
      ]
    });
    expect([...targets.ids]).toEqual(['show']);
    expect(targets.required).toHaveLength(1);
  });

  it('独立刷新也利用同一次渲染检查实际页面', async () => {
    const engine = createEngine();
    const execute = vi.fn(async () => {
      engine.simulator.rendered.value = Symbol();
      document.body.innerHTML =
        '<h1 data-vtj="title">订单列表</h1><button data-vtj="action">添加订单</button>';
      return true;
    });
    Object.assign(engine, {
      toolRegistry: { execute },
      current: { value: { id: block.id, toDsl: () => block } }
    });
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(
      new DOMRect(0, 0, 100, 30)
    );
    const result = await executeTool(engine, 'refresh', [], 1000, undefined, {
      id: 'check',
      type: 'tool_call',
      toolName: 'refresh',
      description: '刷新预览'
    });
    expect(result.verification).toMatchObject({
      stage: 'preview',
      passed: true,
      runtimePassed: true
    });
    expect(execute).toHaveBeenCalledOnce();
  });

  it('切换文件或取消后不再继续核对', async () => {
    vi.useFakeTimers();
    const engine = createEngine();
    const previous = engine.simulator.rendered.value;
    const controller = new AbortController();
    const check = expect(
      inspectPreview(engine, block, previous, controller.signal)
    ).rejects.toThrow('Aborted');
    controller.abort();
    await vi.runAllTimersAsync();
    await check;
    engine.current.value = null;
    expect((await inspectPreview(engine, block, previous)).status).toBe(
      'unavailable'
    );
  });
});

it('只延后条件根节点的交互验收，常规空白和强制打开的弹层仍不通过', async () => {
  vi.useFakeTimers();
  const modal = { id: 'popup', name: 'SampleModal', props: { open: false } };
  for (const [nodes, status] of [
    [[modal], 'deferred'],
    [
      [{ id: 'panel', name: 'SideDrawer', directives: [{ name: 'vModel' }] }],
      'deferred'
    ],
    [
      [
        {
          id: 'branch',
          name: 'div',
          directives: [
            { name: 'vIf', value: { type: 'JSExpression', value: 'true' } }
          ]
        }
      ],
      'mismatch'
    ],
    [[{ ...modal, props: { open: true } }], 'mismatch'],
    [
      [{ id: 'branch', name: 'div', directives: [{ name: 'vIf' }] }],
      'deferred'
    ],
    [[modal, { id: 'main', name: 'section' }], 'mismatch']
  ] as const) {
    const pending = inspectPreview(
      createEngine(),
      { ...block, nodes: [...nodes] as BlockSchema['nodes'] },
      Symbol()
    );
    await vi.runAllTimersAsync();
    expect((await pending).status).toBe(status);
  }
});

it('最终复验保留条件组件的待交互状态，不把普通刷新当作可见性通过', async () => {
  vi.useFakeTimers();
  const engine = createEngine();
  const target = {
    ...block,
    nodes: [
      { id: 'layer', name: 'SideDrawer', directives: [{ name: 'vModel' }] }
    ]
  };
  Object.assign(engine, {
    current: { value: { id: block.id, toDsl: () => target } },
    toolRegistry: {
      execute: async () => {
        engine.simulator.rendered.value = Symbol();
        return true;
      }
    }
  });
  const pending = finalPreview(engine);
  await vi.runAllTimersAsync();
  expect(await pending).toMatchObject({
    stage: 'runtime',
    passed: true,
    previewDeferred: true
  });
  target.nodes = [];
  const unavailable = await finalPreview(engine);
  expect(unavailable.passed).toBe(false);
});

describe('独立区块及条件内容', () => {
  const panel: BlockSchema = {
    id: block.id,
    name: 'InventoryLookup',
    props: [{ name: 'visible', type: ['Boolean'], default: false }],
    emits: ['update:visible', 'close'],
    nodes: [
      {
        id: 'layer',
        name: 'View',
        props: { class: { type: 'JSExpression', value: 'this.layerClass' } },
        children: [
          { id: 'caption', name: 'Text', children: '库存' },
          {
            id: 'tab',
            name: 'View',
            directives: [
              {
                name: 'vIf',
                value: { type: 'JSExpression', value: 'this.active' }
              }
            ],
            children: [{ id: 'code', name: 'Text', children: '批次号' }]
          }
        ]
      }
    ]
  };

  function prepare(open: boolean, type = 'block') {
    vi.useFakeTimers();
    const engine = createEngine();
    Object.assign(engine.project.value!, {
      currentFile: { type },
      platform: 'uniapp'
    });
    Object.assign(engine.simulator.renderer!.context, {
      $props: { visible: open }
    });
    document.body.innerHTML =
      '<div data-vtj="layer" style="opacity:0"><span data-vtj="caption">库存</span></div>';
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(
      new DOMRect(0, 0, 100, 35)
    );
    return async (dsl = panel, markers: string[] = []) => {
      const result = inspectPreview(engine, dsl, Symbol(), undefined, [], {
        markers
      });
      await vi.runAllTimersAsync();
      return (await result).status;
    };
  }

  it('布尔显示属性控制的动态根允许关闭，已打开、普通页面和普通表单仍检查白屏', async () => {
    expect(await prepare(false)()).toBe('deferred');
    expect(await prepare(true)()).toBe('mismatch');
    expect(await prepare(false, 'page')()).toBe('mismatch');
    expect(
      await prepare(false)({
        ...panel,
        props: [{ name: 'modelValue', type: 'Boolean', default: false }],
        emits: ['update:modelValue']
      })
    ).toBe('mismatch');
    const web = {
      ...panel,
      nodes: [
        {
          ...panel.nodes![0],
          name: 'div',
          children: [{ id: 'caption', name: 'h2', children: '库存' }]
        }
      ]
    };
    expect(await prepare(false)(web)).toBe('deferred');
  });

  it('其他节点可见不代表未激活标签的内容已验收，展开后核对实际文字', async () => {
    const check = prepare(true);
    const root = document.querySelector<HTMLElement>('[data-vtj="layer"]')!;
    root.style.opacity = '1';
    expect(await check(panel, ['批次号'])).toBe('deferred');
    root.insertAdjacentHTML('beforeend', '<span data-vtj="code">错误</span>');
    expect(await check(panel, ['批次号'])).toBe('mismatch');
    root.lastElementChild!.textContent = '批次号';
    expect(await check(panel, ['批次号'])).toBe('passed');
  });

  it('空循环可延后，已挂载的透明节点不能用 v-if 掩盖', async () => {
    const check = prepare(false);
    expect(
      await check({
        ...block,
        nodes: [{ id: 'empty', name: 'li', directives: [{ name: 'vFor' }] }]
      })
    ).toBe('deferred');
    expect(
      await check({
        ...block,
        nodes: [{ id: 'layer', name: 'div', directives: [{ name: 'vIf' }] }]
      })
    ).toBe('mismatch');
  });

  it('空容器和完全移出视口的内容都不足以证明显示成功', async () => {
    const check = prepare(true);
    document.body.innerHTML = '<div data-vtj="layer"></div>';
    expect(
      await check({ ...block, nodes: [{ name: 'div', id: 'layer' }] })
    ).toBe('deferred');
    const el = document.body.firstElementChild!;
    el.getBoundingClientRect = () => new DOMRect(5000, 0, 100, 30);
    el.textContent = '内容';
    expect(
      await check({
        ...block,
        nodes: [{ name: 'div', id: 'layer', children: '内容' }]
      })
    ).toBe('deferred');
  });

  it('独立刷新缺少新渲染时只保留运行时证据，切换文件时仍须停止', async () => {
    vi.useFakeTimers();
    const engine = createEngine();
    Object.assign(engine, {
      current: { value: { id: block.id, toDsl: () => block } },
      toolRegistry: { execute: async () => true }
    });
    const check = finalPreview(engine);
    await vi.runAllTimersAsync();
    expect(await check).toMatchObject({
      stage: 'runtime',
      passed: true,
      previewDeferred: true
    });
    const switched = finalPreview(engine);
    engine.current.value = null;
    await vi.runAllTimersAsync();
    expect((await switched).passed).toBe(false);
  });
});
