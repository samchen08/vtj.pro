import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  computed,
  createApp,
  effectScope,
  nextTick,
  ref,
  shallowRef,
  type Ref
} from 'vue';
import {
  BlockModel,
  type JSExpression,
  type MaterialDescription,
  type NodeModel,
  type NodeSchema
} from '@vtj/core';
import { useDirectives } from '../src/components/hooks/useDirectives';
import { useNodeEvents } from '../src/components/hooks/useNodeEvents';
import { useNodeProps } from '../src/components/hooks/useNodeProps';
import type { Assets } from '../src/framework/assets';
import type { DesignHelper } from '../src/framework/designer';
import { engineKey, type Engine } from '../src/framework/engine';
import { confirm } from '../src/utils';

vi.mock('../src/utils', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/utils')>()),
  confirm: vi.fn()
}));

const input: MaterialDescription = {
  name: 'CounterInput',
  props: [
    { name: 'value', defaultValue: 10 },
    { name: 'checked', defaultValue: true },
    { name: 'label', defaultValue: '数量' }
  ],
  events: ['update:value', { name: 'update:checked', params: ['value'] }]
};

const expression = (value: string): JSExpression => ({
  type: 'JSExpression',
  value
});

const cleanups: (() => void)[] = [];
afterEach(() => {
  cleanups.splice(0).forEach((cleanup) => cleanup());
  vi.mocked(confirm).mockReset();
});

function createInspector(nodes: NodeSchema[]) {
  const block = new BlockModel({ name: 'Page', nodes });
  const getBlockMaterial = vi
    .fn<Assets['getBlockMaterial']>()
    .mockResolvedValue(null);
  const engine = {
    current: shallowRef(block),
    assets: { componentMap: new Map([[input.name, input]]), getBlockMaterial }
  } as unknown as Engine;
  const selection: Ref<DesignHelper | null> = ref(null);
  const selected = computed(() => selection.value);
  const el = document.createElement('div');
  const select = (model: BlockModel | NodeModel | null) => {
    selection.value = model
      ? { model, el, rect: el.getBoundingClientRect() }
      : null;
  };
  const app = createApp({});
  app.provide(engineKey, engine);
  const scope = effectScope();
  const inspector = scope.run(() =>
    app.runWithContext(() => ({
      props: useNodeProps(selected),
      events: useNodeEvents(selected),
      directives: useDirectives(selected)
    }))
  )!;
  cleanups.push(() => {
    scope.stop();
    block.dispose();
  });
  return { block, getBlockMaterial, select, ...inspector };
}

describe('节点属性和事件面板', () => {
  it('区分物料属性、通用属性和自定义属性，并保留 0 和 false', () => {
    const { block, props, select } = createInspector([
      {
        name: input.name,
        props: { key: 'counter', value: 0, checked: false, 'data-track': 'qty' }
      }
    ]);
    select(block.nodes[0]);

    expect(props.componentProps.value).toMatchObject([
      { name: 'value', value: 0 },
      { name: 'checked', value: false },
      { name: 'label', value: '数量' }
    ]);
    expect(props.commonProps.value).toContainEqual(
      expect.objectContaining({ name: 'key', value: 'counter' })
    );
    expect(props.customProps.value).toEqual([
      { name: 'data-track', value: 'qty', setters: 'InputSetter' }
    ]);

    select(block);
    expect(props.node.value).toBeNull();
    expect(props.componentProps.value).toEqual([]);
    expect(props.commonProps.value).toEqual([]);
    expect(props.customProps.value).toEqual([]);
  });

  it('编辑文本替换子节点，自定义属性直接写入节点 DSL', () => {
    const { block, props, select } = createInspector([
      { name: 'div', children: [{ name: 'strong', children: '旧内容' }] }
    ]);
    const [node] = block.nodes;
    const [previousChild] = node.children as NodeModel[];
    cleanups.push(() => previousChild.dispose(true));
    select(node);
    expect(props.commonProps.value).toContainEqual(
      expect.objectContaining({ name: 'children', value: '' })
    );

    props.change('children', '新内容');
    props.change('class', 'intro');
    props.addCustom('data-track');
    expect(node.toDsl()).toMatchObject({
      children: '新内容',
      props: { class: 'intro', 'data-track': '' }
    });
    props.removeCustom('data-track');
    expect(node.toDsl().props).toEqual({ class: 'intro' });
  });

  it('加载区块物料的属性和事件，切换回普通组件时使用其声明', async () => {
    const from = { type: 'Schema', id: 'form-block' } as const;
    const handler = { type: 'JSFunction', value: '() => {}' } as const;
    const { block, getBlockMaterial, props, events, select } = createInspector([
      {
        name: 'FormBlock',
        from,
        events: {
          click: { name: 'click', handler },
          keydown: { name: 'keydown', handler },
          submit: { name: 'submit', handler }
        }
      },
      { name: input.name }
    ]);
    getBlockMaterial.mockResolvedValue({
      name: 'FormBlock',
      props: [{ name: 'title', defaultValue: '编辑订单' }],
      events: ['submit', { name: 'close', params: [] }]
    });
    select(block.nodes[0]);

    await vi.waitFor(() =>
      expect(props.componentProps.value).toMatchObject([
        { name: 'title', value: '编辑订单' }
      ])
    );
    expect(getBlockMaterial).toHaveBeenCalledWith(from);
    expect(events.componentEventList.value).toMatchObject([
      { name: 'submit', event: { handler } },
      { name: 'close', event: undefined }
    ]);
    expect(events.mouseEventList.value).toContainEqual(
      expect.objectContaining({
        name: 'click',
        event: expect.objectContaining({ handler })
      })
    );
    expect(events.keyboardEventList.value).toContainEqual(
      expect.objectContaining({
        name: 'keydown',
        event: expect.objectContaining({ handler })
      })
    );

    select(block.nodes[1]);
    await vi.waitFor(() =>
      expect(events.componentEventList.value.map(({ name }) => name)).toEqual([
        'update:value',
        'update:checked'
      ])
    );
    expect(props.componentProps.value.map(({ name }) => name)).toEqual([
      'value',
      'checked',
      'label'
    ]);
  });

  it('旧区块物料晚到时，属性和事件仍对应当前节点', async () => {
    const first = { type: 'Schema', id: 'first-block' } as const;
    const second = { type: 'Schema', id: 'second-block' } as const;
    const { block, getBlockMaterial, props, events, select } = createInspector([
      { name: 'First', from: first },
      { name: 'Second', from: second }
    ]);
    let resolveFirst!: (value: MaterialDescription) => void;
    const pending = new Promise<MaterialDescription>((resolve) => {
      resolveFirst = resolve;
    });
    const currentMaterial = {
      name: 'Second',
      props: [{ name: 'value' }],
      events: ['change']
    };
    getBlockMaterial.mockImplementation((from) =>
      from &&
      typeof from === 'object' &&
      from.type === 'Schema' &&
      from.id === first.id
        ? pending
        : Promise.resolve(currentMaterial)
    );

    select(block.nodes[0]);
    await nextTick();
    expect(getBlockMaterial).toHaveBeenCalledWith(first);
    select(block.nodes[1]);
    await vi.waitFor(() =>
      expect(props.componentProps.value).toMatchObject([{ name: 'value' }])
    );
    resolveFirst({
      name: 'First',
      props: [{ name: 'title' }],
      events: ['submit']
    });
    await pending;
    await nextTick();

    expect(props.componentProps.value).toMatchObject([{ name: 'value' }]);
    expect(events.componentEventList.value.map(({ name }) => name)).toEqual([
      'change'
    ]);
  });
});

describe('节点指令面板', () => {
  it('根据相邻节点识别条件分支并更新当前指令', () => {
    const condition = expression('visible');
    const { block, directives, select } = createInspector([
      { name: 'div', directives: [{ name: 'vIf', value: condition }] },
      {
        name: 'div',
        directives: [{ name: 'vElseIf', value: expression('loading') }]
      },
      { name: 'div', directives: [{ name: 'vElse' }] }
    ]);
    const [first, middle, last] = block.nodes;
    select(first);
    expect(directives.branchVisiable.value).toBe(false);
    expect(directives.hasNextBranch.value).toBe(true);

    select(middle);
    expect(directives.branchVisiable.value).toBe(true);
    expect(directives.hasNextBranch.value).toBe(true);
    const id = directives.vElseIf.value.id;
    const updated = expression('hasResults');
    directives.onValueChange('vElseIf', updated);
    expect(middle.toDsl().directives).toMatchObject([
      { id, name: 'vElseIf', value: updated }
    ]);

    select(last);
    expect(directives.branchVisiable.value).toBe(true);
    expect(directives.hasNextBranch.value).toBe(false);
  });

  it('分别编辑循环数据源和两个迭代器名称', () => {
    const { block, directives, select } = createInspector([{ name: 'div' }]);
    const [node] = block.nodes;
    select(node);
    const rows = expression('orders');
    directives.onForChange('value', rows);
    directives.onForChange('item', 'order');
    directives.onForChange('index', 'position');
    expect(node.toDsl().directives).toMatchObject([
      {
        name: 'vFor',
        value: rows,
        iterator: { item: 'order', index: 'position' }
      }
    ]);

    directives.onForChange('value', null);
    expect(node.directives).toEqual([]);
  });

  it('根据 update 事件提供 v-model 选项，并只修改对应属性的绑定', () => {
    const initial = expression('form.quantity');
    const { block, directives, select } = createInspector([
      {
        name: input.name,
        directives: [{ name: 'vModel', arg: 'value', value: initial }]
      }
    ]);
    const [node] = block.nodes;
    select(node);
    expect(directives.vModels.value).toMatchObject([
      { name: 'vModel', arg: 'value', value: initial },
      { name: 'vModel', arg: 'checked', value: undefined }
    ]);

    const checked = expression('form.checked');
    directives.onModelChange('1', checked);
    directives.onModelChange('0', null);
    expect(node.toDsl().directives).toMatchObject([
      { name: 'vModel', arg: 'checked', value: checked }
    ]);
  });

  it('自定义指令可编辑，并在用户确认后移除', async () => {
    const { block, directives, select } = createInspector([
      {
        name: 'div',
        directives: [{ name: 'vShow', value: expression('show') }]
      }
    ]);
    const [node] = block.nodes;
    select(node);
    expect(directives.customDirectives.value).toEqual([]);

    directives.onAddCustom();
    const [custom] = directives.customDirectives.value;
    const change = directives.onCustomChange(custom);
    change('name', 'vFocus');
    change('value', expression('autoFocus'));
    expect(directives.customDirectives.value).toMatchObject([
      { name: 'vFocus', value: expression('autoFocus') }
    ]);

    vi.mocked(confirm).mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    await directives.onRemoveCustom(custom);
    expect(directives.customDirectives.value).toHaveLength(1);
    await directives.onRemoveCustom(custom);
    expect(directives.customDirectives.value).toEqual([]);
    expect(node.directives.map(({ name }) => name)).toEqual(['vShow']);
  });
});
