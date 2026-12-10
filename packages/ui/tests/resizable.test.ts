import { afterEach, describe, expect, it, vi } from 'vitest';
import { mount } from '@vue/test-utils';
import { defineComponent, h, nextTick, ref, withDirectives } from 'vue';
import {
  vResizable,
  type ResizableOptions
} from '../src/directives/vResizable';

const cleanups: (() => void)[] = [];
afterEach(() => {
  cleanups.splice(0).forEach((cleanup) => cleanup());
  vi.restoreAllMocks();
});

function mountPanel(initial: ResizableOptions) {
  const options = ref(initial);
  const panel = defineComponent(
    () => () => withDirectives(h('div'), [[vResizable, options.value]])
  );
  const wrapper = mount(panel, { attachTo: document.body });
  cleanups.push(() => wrapper.unmount());
  const element = wrapper.element as HTMLElement;
  vi.spyOn(element, 'getClientRects').mockReturnValue([
    new DOMRect(100, 80, 200, 120)
  ] as unknown as DOMRectList);
  return { element, options };
}

async function move(x: number, y: number) {
  window.dispatchEvent(new MouseEvent('mousemove', { clientX: x, clientY: y }));
  await nextTick();
}

function mouse(type: 'mousedown' | 'mouseup') {
  document.dispatchEvent(new MouseEvent(type));
}

describe('vResizable', () => {
  it('东南角缩放受最大尺寸限制，并在鼠标释放后结束操作', async () => {
    const onStart = vi.fn();
    const onResizing = vi.fn();
    const onEnd = vi.fn();
    const { element } = mountPanel({
      maxWidth: 260,
      maxHeight: 150,
      onStart,
      onResizing,
      onEnd
    });
    await nextTick();

    await move(299, 199);
    expect(document.body.style.cursor).toBe('se-resize');
    mouse('mousedown');
    expect(element.classList.contains('is-se-resizing')).toBe(true);
    expect(onStart).toHaveBeenCalledExactlyOnceWith('se', expect.any(Object));

    await move(500, 290);
    expect(element.style.width).toBe('260px');
    expect(element.style.height).toBe('150px');
    expect(onResizing).toHaveBeenCalledWith('se', expect.any(Object));
    mouse('mouseup');
    expect(onEnd).toHaveBeenCalledExactlyOnceWith('se', expect.any(Object));
    expect(element.classList.contains('is-resizing')).toBe(false);

    await move(501, 291);
    expect(document.body.style.cursor).toBe('');
    expect(document.body.classList.contains('user-select-none')).toBe(false);
  });

  it('西北角同时更新位置和尺寸，禁用后解除鼠标监听', async () => {
    const onStart = vi.fn();
    const { element, options } = mountPanel({ onStart });
    await nextTick();
    await move(101, 81);
    mouse('mousedown');

    await move(120, 100);
    expect(element.style.left).toBe('120px');
    expect(element.style.top).toBe('100px');
    expect(element.style.width).toBe('180px');
    expect(element.style.height).toBe('100px');
    mouse('mouseup');

    options.value = { disabled: true, onStart };
    await nextTick();
    expect(document.body.style.cursor).toBe('');
    await move(102, 82);
    mouse('mousedown');
    expect(onStart).toHaveBeenCalledOnce();
    expect(element.classList.contains('is-resizing')).toBe(false);
  });
});
