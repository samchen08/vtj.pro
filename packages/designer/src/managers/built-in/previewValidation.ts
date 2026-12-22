import { delay } from '@vtj/utils';
import type { ToolConfig } from '../../framework';

interface PreviewCheck {
  fileId: string;
  selector: string;
  text?: string;
  count?: number;
  layout?: 'row' | 'column';
}

export function isVisible(node: HTMLElement) {
  const rect = node.getBoundingClientRect();
  if (!rect.width || !rect.height || !node.isConnected) return false;
  for (let el: HTMLElement | null = node; el; el = el.parentElement) {
    const style = el.ownerDocument.defaultView?.getComputedStyle(el);
    if (
      el.hidden ||
      style?.display === 'none' ||
      style?.visibility === 'hidden' ||
      style?.opacity === '0'
    )
      return false;
  }
  return true;
}

export const normalizeText = (value: string) =>
  value.replace(/\s+/g, ' ').trim();

// 只检查指定目标，不向模型发送页面全文、表单值或 DOM 快照。
function inspect(doc: Document, check: PreviewCheck) {
  const { selector, text, count, layout } = check;
  const nodes = Array.from(doc.querySelectorAll<HTMLElement>(selector)).filter(
    isVisible
  );
  if (!nodes.length || (count !== undefined && nodes.length !== count)) {
    return `匹配到 ${nodes.length} 个可见元素`;
  }
  if (
    text !== undefined &&
    !nodes.some(
      (el) => normalizeText(el.innerText || '') === normalizeText(text)
    )
  ) {
    return '未找到完全匹配的可见文字';
  }
  if (layout) {
    const horizontal = layout === 'row';
    const rects = nodes
      .map((el) => el.getBoundingClientRect())
      .sort((a, b) => (horizontal ? a.left - b.left : a.top - b.top));
    const start = horizontal ? 'top' : 'left';
    const end = horizontal ? 'bottom' : 'right';
    if (
      rects.length < 2 ||
      Math.max(...rects.map((r) => r[start])) >=
        Math.min(...rects.map((r) => r[end])) ||
      rects.some(
        (r, i) =>
          i > 0 &&
          (horizontal
            ? rects[i - 1].right > r.left
            : rects[i - 1].bottom > r.top)
      )
    ) {
      return '元素未按指定方向并排或区域重叠';
    }
  }
  return {
    fileId: check.fileId,
    selector,
    text,
    count,
    layout,
    visibleCount: nodes.length
  };
}

export const getPreviewValidation: ToolConfig = {
  name: 'getPreviewValidation',
  description:
    '只读检查当前模拟器中的可见 DOM 元素，至少提供 text、count、layout 之一。不能验证画布内部、点击或接口响应。',
  parameters: [
    {
      name: 'check',
      type: 'object',
      required: true,
      properties: {
        fileId: {
          type: 'string',
          required: true,
          description: '预期当前文件 ID'
        },
        selector: {
          type: 'string',
          required: true,
          description: '标签、.类名、#id 或用空格分隔的后代选择器'
        },
        text: {
          type: 'string',
          description: '至少一个目标的完整可见文字（忽略多余空白）'
        },
        count: { type: 'number', description: '可见元素个数，正整数' },
        layout: {
          type: 'string',
          enum: ['row', 'column'],
          description: '至少两个目标水平或垂直并排，互不覆盖'
        }
      }
    }
  ],
  createHandler:
    ({ engine }) =>
    async (check: PreviewCheck) => {
      const { fileId, selector, count, text, layout } = check;
      if (
        !fileId ||
        typeof selector !== 'string' ||
        selector.length > 160 ||
        !selector
          .split(' ')
          .every((part) => /^[.#]?[a-zA-Z_][\w-]*$/.test(part)) ||
        (count === undefined && text === undefined && layout === undefined) ||
        (count !== undefined && (!Number.isSafeInteger(count) || count < 1)) ||
        (text !== undefined &&
          (typeof text !== 'string' || !text.trim() || text.length > 200)) ||
        (layout !== undefined && !['row', 'column'].includes(layout))
      ) {
        throw new Error('预览检查参数无效');
      }
      let reason = '模拟器尚未就绪';
      for (let attempt = 0; attempt < 8; attempt++) {
        if (attempt) await delay(200);
        if (engine.current.value?.id !== fileId) {
          throw new Error('预览检查的目标文件与当前文件不一致');
        }
        const doc = engine.simulator.contentWindow?.document;
        if (!doc?.body) continue;
        const result = inspect(doc, check);
        if (typeof result !== 'string') return result;
        reason = result;
      }
      throw new Error(`预览检查未通过（${selector}）：${reason}`);
    }
};
