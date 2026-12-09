import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { effectScope, nextTick, ref, shallowRef } from 'vue';
import {
  BlockModel,
  type MaterialDescription,
  type NodeModel,
  type NodeSchema,
  type PlatformType
} from '@vtj/core';
import type { Assets } from '../src/framework/assets';
import { Designer } from '../src/framework/designer';
import type { Engine } from '../src/framework/engine';

vi.mock('../src/components', () => ({ SlotsPicker: { render: () => null } }));

const cleanups: (() => void)[] = [];

beforeEach(() => {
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
