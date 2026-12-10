import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { computed, createApp, ref, shallowRef } from 'vue';
import { useClipboard } from '@vueuse/core';
import { ElMessage } from 'element-plus';
import { BlockModel, type NodeModel, type NodeSchema } from '@vtj/core';
import { storage } from '@vtj/utils';
import { hotkeysTrigger, useHotkeys } from '../src/components/hooks/useHotkeys';
import type { DesignHelper } from '../src/framework/designer';
import { engineKey, type Engine } from '../src/framework/engine';

vi.mock('@vueuse/core', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@vueuse/core')>()),
  useClipboard: vi.fn()
}));

const cleanups: (() => void)[] = [];
beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(ElMessage, 'success').mockImplementation(() => ({ close: vi.fn() }));
});
afterEach(() => {
  cleanups.splice(0).forEach((cleanup) => cleanup());
  storage.remove('Designer_Clipboard__', { type: 'session' });
  vi.useRealTimers();
  vi.restoreAllMocks();
});

async function setupHotkeys(schema: NodeSchema) {
  const block = new BlockModel({ name: 'Page', nodes: [schema] });
  const text = ref('');
  const copy = vi.fn(async (value?: string) => {
    text.value = value || '';
  });
  vi.mocked(useClipboard).mockReturnValue({
    text,
    copy,
    copied: ref(false),
    isSupported: computed(() => true)
  });
  const el = document.createElement('div');
  const selected = shallowRef<DesignHelper | null>({
    model: block.nodes[0],
    el,
    rect: el.getBoundingClientRect()
  });
  const iframeHotkeys = Object.assign(vi.fn(), { unbind: vi.fn() });
  const engine = {
    current: shallowRef(block),
    simulator: {
      ready: (callback: () => void) => callback(),
      contentWindow: { hotkeys: iframeHotkeys },
      designer: shallowRef({
        selected,
        setSelected: (value: null) => {
          selected.value = value;
        }
      })
    }
  } as unknown as Engine;
  const app = createApp({
    setup() {
      useHotkeys();
      return () => null;
    }
  });
  app.provide(engineKey, engine);
  app.mount(el);
  cleanups.push(() => {
    app.unmount();
    block.dispose();
  });
  await vi.advanceTimersByTimeAsync(100);
  return { block, text, selected, copy };
}

describe('设计器剪贴板快捷键', () => {
  it('复制并粘贴子树时更新全树 ID，保留插槽和事件', async () => {
    const handler = {
      type: 'JSFunction',
      value: '() => this.submit()'
    } as const;
    const source: NodeSchema = {
      id: 'panel',
      name: 'div',
      slot: { name: 'details', params: ['row'] },
      children: [
        {
          id: 'action',
          name: 'button',
          events: { click: { name: 'click', handler } },
          children: [{ id: 'caption', name: 'span', children: '提交' }]
        }
      ]
    };
    const { block, copy, selected } = await setupHotkeys(source);
    const original = block.nodes[0].toDsl();
    hotkeysTrigger('ctrl+c');
    expect(copy).toHaveBeenCalledWith(JSON.stringify(original));
    hotkeysTrigger('ctrl+v');

    expect(block.nodes).toHaveLength(2);
    const [first, pasted] = block.nodes;
    const [button] = pasted.children as NodeModel[];
    const [caption] = button.children as NodeModel[];
    expect(
      new Set(['panel', 'action', 'caption', pasted.id, button.id, caption.id])
        .size
    ).toBe(6);
    expect(first.toDsl()).toEqual(original);
    expect(pasted.toDsl()).toMatchObject({
      slot: source.slot,
      children: [
        { events: { click: { handler } }, children: [{ children: '提交' }] }
      ]
    });
    expect(selected.value).toBeNull();
  });

  it('仍可粘贴包含属性声明的整页 DSL', async () => {
    const { block, text } = await setupHotkeys({ name: 'div' });
    const [previous] = block.nodes;
    cleanups.push(() => previous.dispose(true));
    const schema = new BlockModel({
      name: 'OrderPage',
      props: [{ name: 'title', type: 'String' }],
      nodes: [{ name: 'h1', children: '订单' }]
    });
    text.value = JSON.stringify(schema.toDsl());
    schema.dispose();

    hotkeysTrigger('ctrl+v');

    expect(block.toDsl()).toMatchObject({
      name: 'OrderPage',
      props: [{ name: 'title', type: 'String' }],
      nodes: [{ name: 'h1', children: '订单' }]
    });
  });

  it.each([
    '普通文本',
    '{"name":',
    '{"metadata":true}',
    '{"name":"div","children":[null]}'
  ])('忽略无法识别的剪贴板内容 %s', async (content) => {
    const { block, text, selected } = await setupHotkeys({ name: 'div' });
    const before = block.nodes.map((node) => node.toDsl());
    text.value = content;

    expect(() => hotkeysTrigger('ctrl+v')).not.toThrow();

    expect(block.nodes.map((node) => node.toDsl())).toEqual(before);
    expect(selected.value?.model).toBe(block.nodes[0]);
  });
});
