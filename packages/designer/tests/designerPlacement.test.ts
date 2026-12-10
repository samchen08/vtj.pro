import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { effectScope, nextTick, ref, shallowRef } from 'vue';
import {
  BlockModel,
  NodeModel,
  ProjectModel,
  type MaterialDescription,
  type MaterialSlot,
  type NodeSchema,
  type PlatformType
} from '@vtj/core';
import type { Assets } from '../src/framework/assets';
import { Designer, type VtjElement } from '../src/framework/designer';
import type { Engine } from '../src/framework/engine';

interface SlotDialog {
  onClose: () => void;
  onSubmit: (slot: MaterialSlot) => void;
}

const showSlots = vi.hoisted(() => vi.fn<(dialog: SlotDialog) => void>());
vi.mock('../src/components', () => ({
  SlotsPicker: {
    props: ['name', 'slots', 'onClose', 'onSubmit'],
    setup(props: SlotDialog) {
      showSlots(props);
      return () => null;
    }
  }
}));

const cleanups: (() => void)[] = [];

beforeEach(() => {
  showSlots.mockClear();
  vi.useFakeTimers();
});

afterEach(async () => {
  cleanups.splice(0).forEach((cleanup) => cleanup());
  await nextTick();
  vi.clearAllTimers();
  vi.useRealTimers();
});

function createDesigner(
  nodes: NodeSchema[],
  materials: MaterialDescription[] = [],
  platform: PlatformType = 'web'
) {
  const block = new BlockModel({ id: 'page', name: 'Page', nodes });
  const current = shallowRef(block);
  const assets = {
    componentMap: new Map(materials.map((item) => [item.name, item])),
    getBlockMaterial: vi
      .fn<Assets['getBlockMaterial']>()
      .mockResolvedValue(null),
    clearCaches: vi.fn()
  };
  const changed = ref(Symbol());
  const refs: Record<string, unknown> = {};
  const refresh = vi.fn();
  const engine = {
    current,
    assets,
    changed,
    project: shallowRef({ platform }),
    simulator: { renderer: { context: { __refs: refs } }, refresh },
    state: { outlineEnabled: false }
  } as unknown as Engine;
  const frame = document.createElement('iframe');
  document.body.appendChild(frame);
  const scope = effectScope();
  const designer = scope.run(
    () => new Designer(engine, frame.contentWindow!, ref([]))
  )!;
  cleanups.push(() => {
    designer.dispose();
    scope.stop();
    block.dispose();
    frame.remove();
  });

  return { designer, block, current, assets, refs, refresh, changed };
}

describe('Designer 组件插入', () => {
  it('解析物料和动态插槽，按选中的插槽插入独立节点', async () => {
    const panel: MaterialDescription = {
      name: 'Panel',
      slots: ['default', { name: 'row', params: ['record'] }],
      childIncludes: ['Badge']
    };
    const badge: MaterialDescription = {
      name: 'Badge',
      package: 'badges',
      parentIncludes: ['Panel'],
      snippet: { id: 'template', children: [{ id: 'icon', name: 'Icon' }] }
    };
    const { designer, block, assets, refs, refresh, changed } = createDesigner(
      [{ id: 'panel', name: 'Panel' }],
      [panel, { name: 'Icon', package: 'icons' }]
    );
    refs.panel = [{ $vtjDynamicSlots: () => ['toolbar'] }];
    const target = block.nodes[0];
    const before = changed.value;

    await expect(designer.getAvailableSlots(target)).resolves.toEqual([
      { name: 'default', params: [] },
      { name: 'row', params: ['record'] },
      { name: 'toolbar', params: [] }
    ]);
    const row = await designer.addComponent(badge, target, {
      slot: { name: 'row' }
    });
    const toolbar = await designer.addComponent(badge, target, {
      slot: { name: 'toolbar' }
    });

    expect(target.toDsl().children).toMatchObject([
      {
        name: 'Badge',
        from: 'badges',
        slot: { name: 'row', params: ['record'] },
        children: [{ name: 'Icon', from: 'icons' }]
      },
      { name: 'Badge', slot: { name: 'toolbar', params: [] } }
    ]);
    expect(row?.id).not.toBe('template');
    expect(row?.id).not.toBe(toolbar?.id);
    const rowChildren = row?.children as NodeModel[];
    const toolbarChildren = toolbar?.children as NodeModel[];
    expect(rowChildren[0].id).not.toBe('icon');
    expect(rowChildren[0].id).not.toBe(toolbarChildren[0].id);
    expect(badge.snippet).toEqual({
      id: 'template',
      children: [{ id: 'icon', name: 'Icon' }]
    });
    expect(assets.clearCaches).toHaveBeenCalledTimes(2);
    expect(designer.selected.value?.model.id).toBe(toolbar?.id);
    expect(changed.value).not.toBe(before);
    expect(refresh).not.toHaveBeenCalled();
  });

  it.each(['div', 'Panel'])(
    '向 %s 插入时省略无参数的默认插槽',
    async (name) => {
      const { designer, block } = createDesigner(
        [{ name }],
        [{ name: 'Panel', slots: ['default'] }]
      );
      const target = block.nodes[0];

      const node = await designer.addComponent({ name: 'span' }, target);

      expect(node?.slot).toBeUndefined();
      expect(target.toDsl().children).toMatchObject([{ name: 'span' }]);
    }
  );

  it('多插槽组件要求显式选择有效的插槽', async () => {
    const { designer, block, assets } = createDesigner(
      [{ name: 'Panel' }],
      [{ name: 'Panel', slots: ['header', 'footer'] }]
    );
    const target = block.nodes[0];

    await expect(
      designer.addComponent({ name: 'span' }, target)
    ).rejects.toThrow('请选择目标插槽');
    await expect(
      designer.addComponent({ name: 'span' }, target, {
        slot: { name: 'missing' }
      })
    ).rejects.toThrow('请选择有效的目标插槽');
    expect(target.children).toEqual([]);
    expect(assets.clearCaches).not.toHaveBeenCalled();
  });

  it.each(['locked', 'invisible'] as const)(
    '祖先节点处于 %s 状态时拒绝插入',
    async (state) => {
      const { designer, block } = createDesigner([
        { name: 'div', [state]: true, children: [{ name: 'section' }] }
      ]);
      const [target] = block.nodes[0].children as NodeModel[];

      await expect(
        designer.addComponent({ name: 'span' }, target)
      ).rejects.toThrow('目标组件或父组件已锁定或隐藏');
      expect(target.children).toEqual([]);
    }
  );

  it('异步检查期间切换文件会取消本次插入', async () => {
    const { designer, block, current, assets } = createDesigner([
      { name: 'div' }
    ]);
    const pending = designer.addComponent({ name: 'span' }, block.nodes[0]);
    const replacement = new BlockModel({ id: 'other', name: 'Other' });
    current.value = replacement;

    await expect(pending).rejects.toThrow('当前文件已切换或锁定');
    expect(block.nodes[0].children).toEqual([]);
    expect(replacement.nodes).toEqual([]);
    expect(assets.clearCaches).not.toHaveBeenCalled();
  });

  it('异步检查期间关闭插入入口会保留原有节点树', async () => {
    const { designer, block, assets } = createDesigner([]);
    let active = true;
    const pending = designer.addComponent({ name: 'span' }, block, {
      isActive: () => active
    });
    active = false;

    await expect(pending).resolves.toBeNull();
    expect(block.nodes).toEqual([]);
    expect(assets.clearCaches).not.toHaveBeenCalled();
  });

  it('拦截循环拖放和不符合物料约束的放置', async () => {
    const { designer, block } = createDesigner(
      [
        { name: 'div', children: [{ name: 'section' }] },
        { name: 'Panel' },
        { name: 'img' }
      ],
      [{ name: 'Panel', childIncludes: ['Badge'], slots: ['default'] }]
    );
    const [parent, panel, image] = block.nodes;
    const [child] = parent.children as NodeModel[];
    designer.setDragging({ name: 'div' });
    designer.setDraggingNode(parent);

    await expect(designer.allowDrop(parent)).resolves.toBe(false);
    await expect(designer.allowDrop(child)).resolves.toBe(false);
    await expect(
      designer.allowDrop(panel, 'inner', { name: 'span' })
    ).resolves.toBe(false);
    await expect(
      designer.allowDrop(panel, 'inner', {
        name: 'Badge',
        parentIncludes: ['Other']
      })
    ).resolves.toBe(false);
    await expect(
      designer.allowDrop(panel, 'inner', { name: 'Badge' })
    ).resolves.toBe(true);
    await expect(designer.canAddComponent(image)).resolves.toBe(false);
  });

  it('UniApp 插入组件后刷新画布', async () => {
    const { designer, block, refresh } = createDesigner([], [], 'uniapp');

    await designer.addComponent({ name: 'view' }, block);

    expect(block.toDsl().nodes).toMatchObject([{ name: 'view' }]);
    expect(refresh).toHaveBeenCalledOnce();
  });
});

function drawNode(
  designer: Designer,
  model: NodeModel,
  parent = designer.document!.body
) {
  const el: VtjElement = parent.ownerDocument.createElement('div');
  el.__vtj__ = model.id;
  el.setAttribute(`data-v-${designer.engine.current.value!.id}`, '');
  parent.appendChild(el);
  vi.spyOn(el, 'getBoundingClientRect').mockReturnValue(
    new DOMRect(20, 30, 100, 80)
  );
  return el;
}

function dispatch(el: HTMLElement, type: string, clientX = 70, clientY = 70) {
  const event = new MouseEvent(type, {
    bubbles: true,
    cancelable: true,
    clientX,
    clientY
  });
  el.dispatchEvent(event);
  return event;
}

describe('Designer 画布交互', () => {
  it('从嵌套 DOM 选中节点，切换文件时清除选择', async () => {
    const { designer, block } = createDesigner([
      {
        id: 'panel',
        name: 'div',
        children: [
          { id: 'title', name: 'span' },
          { id: 'action', name: 'button' }
        ]
      }
    ]);
    const [panel] = block.nodes;
    const [, action] = panel.children as NodeModel[];
    const parent = drawNode(designer, panel);
    const el = drawNode(designer, action, parent);
    const text = el.ownerDocument.createElement('span');
    el.append(text);

    dispatch(text, 'mouseover');
    expect(designer.hover.value?.model.id).toBe(action.id);
    const click = dispatch(text, 'click');
    await nextTick();

    expect(click.defaultPrevented).toBe(true);
    expect(designer.hover.value).toBeNull();
    expect(designer.selected.value?.path?.map(({ id }) => id)).toEqual([
      action.id,
      panel.id,
      block.id
    ]);
    expect(designer.selected.value?.indexes).toEqual([1, 0, 0]);

    const project = new ProjectModel({ name: 'Project' });
    project.active({
      id: 'another-page',
      name: 'AnotherPage',
      title: '另一页面',
      type: 'page'
    });
    expect(designer.selected.value).toBeNull();
  });

  it.each([
    ['left', 25, 70],
    ['right', 115, 70],
    ['top', 70, 35],
    ['bottom', 70, 105],
    ['inner', 70, 70]
  ])('识别节点上的 %s 拖放区域', (type, x, y) => {
    const { designer, block } = createDesigner([{ name: 'div' }]);
    const el = drawNode(designer, block.nodes[0]);

    dispatch(el, 'mouseover', x, y);

    expect(designer.hover.value?.type).toBe(type);
    expect(designer.hover.value?.model.id).toBe(block.nodes[0].id);
  });

  it('拖到另一容器时把原节点移动到目标插槽', async () => {
    const { designer, block, assets, refresh } = createDesigner(
      [
        {
          id: 'from',
          name: 'Panel',
          children: [{ id: 'field', name: 'Field', slot: { name: 'old' } }]
        },
        { id: 'to', name: 'Panel' }
      ],
      [
        { name: 'Panel', slots: [{ name: 'row', params: ['record'] }] },
        { name: 'Field', parentIncludes: ['Panel'] }
      ]
    );
    const [source, target] = block.nodes;
    const [field] = source.children as NodeModel[];
    const fieldEl = drawNode(designer, field, drawNode(designer, source));
    const targetEl = drawNode(designer, target);

    dispatch(fieldEl, 'dragstart');
    const over = dispatch(targetEl, 'dragover');
    await vi.waitFor(() =>
      expect(designer.dropping.value?.model.id).toBe(target.id)
    );
    expect(over.defaultPrevented).toBe(true);
    dispatch(targetEl, 'drop');
    await vi.waitFor(() =>
      expect(designer.selected.value?.model.id).toBe(field.id)
    );

    expect(source.children).toEqual([]);
    expect(target.toDsl().children).toMatchObject([
      { id: field.id, name: 'Field', slot: { name: 'row', params: ['record'] } }
    ]);
    expect(designer.dropping.value).toBeNull();
    expect(assets.clearCaches).toHaveBeenCalledOnce();
    expect(refresh).not.toHaveBeenCalled();
    dispatch(fieldEl, 'dragend');
    expect(designer.draggingNode).toBeNull();
    expect(designer.dragging).toBeNull();
  });

  it.each(['取消', '切换文件后确认'])(
    '等待插槽选择时%s，保留节点树和注册表',
    async (action) => {
      const { designer, block, current, assets } = createDesigner(
        [{ name: 'Panel' }],
        [{ name: 'Panel', slots: ['header', 'footer'] }]
      );
      const next = new BlockModel({ id: 'next', name: 'Next' });
      cleanups.push(() => next.dispose());
      const nodesBefore = Object.keys(NodeModel.nodes).sort();
      const before = block.nodes.map((node) => node.toDsl());
      designer.setDragging({
        name: 'Badge',
        snippet: { children: [{ name: 'span' }] }
      });
      const target = drawNode(designer, block.nodes[0]);
      dispatch(target, 'dragover');
      await vi.waitFor(() => expect(designer.dropping.value).not.toBeNull());
      dispatch(target, 'drop');
      await vi.waitFor(() => expect(showSlots).toHaveBeenCalledOnce());

      const [dialog] = showSlots.mock.calls[0];
      if (action === '取消') {
        dialog.onClose();
      } else {
        current.value = next;
        dialog.onSubmit({ name: 'footer' });
      }
      await vi.waitFor(() => expect(designer.dropping.value).toBeNull());

      expect(block.nodes.map((node) => node.toDsl())).toEqual(before);
      expect(next.nodes).toEqual([]);
      expect(Object.keys(NodeModel.nodes).sort()).toEqual(nodesBefore);
      expect(assets.clearCaches).not.toHaveBeenCalled();
    }
  );

  it('画布尺寸变化后更新选中边框和循环节点的轮廓', async () => {
    const { designer, block, refs } = createDesigner([{ name: 'div' }]);
    const [node] = block.nodes;
    const first = drawNode(designer, node);
    const second = drawNode(designer, node);
    const firstRect = new DOMRect(30, 40, 90, 60);
    const secondRect = new DOMRect(30, 120, 90, 60);
    await designer.setSelected(node);
    vi.mocked(first.getBoundingClientRect).mockReturnValue(firstRect);
    vi.mocked(second.getBoundingClientRect).mockReturnValue(secondRect);
    refs[node.id] = [first, { $el: second }];
    designer.engine.state.outlineEnabled = true;

    designer.contentWindow.dispatchEvent(new Event('resize'));
    await vi.advanceTimersByTimeAsync(100);

    expect(designer.selected.value?.rect).toEqual(firstRect);
    expect(designer.lines.value).toEqual([firstRect, secondRect]);
  });
});
