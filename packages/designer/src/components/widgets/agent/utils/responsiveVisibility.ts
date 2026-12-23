import parse from 'postcss/lib/parse';

type Property = 'display' | 'visibility';
type Rule = {
  selector: string;
  prop: Property;
  hidden: boolean;
  important: boolean;
  specificity: number;
  media?: { query: string; min: boolean; width: number };
};

// 只采信当前文件中能独立判断的类选择器和宽度条件。保留基础规则，
// 否则无法区分默认隐藏的小屏入口和所有宽度都被隐藏的控件。
export function visibilityRules(css = '') {
  const rules: Rule[] = [];
  if (!/@media\b/i.test(css)) return rules;
  try {
    parse(css, { from: undefined }).walkRules((rule) => {
      let media: Rule['media'];
      const parent = rule.parent;
      if (
        parent?.type === 'atrule' &&
        parent.name === 'media' &&
        parent.parent?.type === 'root'
      ) {
        const query = parent.params.trim();
        const match =
          /^(?:screen\s+and\s+)?\(\s*(min|max)-width\s*:\s*([\d.]+)px\s*\)$/i.exec(
            query
          );
        if (!match || !(Number(match[2]) > 0)) return;
        media = {
          query,
          min: match[1].toLowerCase() === 'min',
          width: Number(match[2])
        };
      } else if (parent?.type !== 'root') return;
      for (const selector of rule.selectors) {
        if (!/^\.[a-z_][\w-]*(?:\s*\.[a-z_][\w-]*)*$/i.test(selector)) continue;
        for (const decl of rule.nodes) {
          if (decl.type !== 'decl') continue;
          const { prop, value } = decl;
          if (prop !== 'display' && prop !== 'visibility') continue;
          if (
            prop === 'display'
              ? !/^(none|block|inline|inline-block|flex|inline-flex|grid|inline-grid|table|list-item)$/i.test(
                  value
                )
              : !/^(hidden|visible)$/i.test(value)
          )
            continue;
          rules.push({
            selector,
            prop,
            media,
            hidden: /^(none|hidden)$/i.test(value),
            important: !!decl.important,
            specificity: selector.split('.').length - 1
          });
        }
      }
    });
  } catch {
    return [];
  }
  // 优先匹配 !important、高权重以及同权重下较晚的声明。
  return rules
    .reverse()
    .sort(
      (a, b) =>
        Number(b.important) - Number(a.important) ||
        b.specificity - a.specificity
    );
}

function hiddenAt(rules: Rule[], prop: Property, width: number) {
  return rules.find(
    (r) =>
      r.prop === prop &&
      (!r.media ||
        (r.media.min ? width >= r.media.width : width <= r.media.width))
  )?.hidden;
}

/** 仅当实际隐藏可由当前文件的断点规则解释时返回 undefined。 */
export function hiddenReason(el: HTMLElement, rules: Rule[]) {
  const view = el.ownerDocument.defaultView;
  if (!view) return '无法读取计算样式';
  let conditional = false;
  // 子节点与所有祖先必须能在同一参考视口下显示。
  let widths = [390, 1280];
  for (let node: HTMLElement | null = el; node; node = node.parentElement) {
    const style = view.getComputedStyle(node);
    const current = node;
    const matching = rules.filter((rule) => current.matches(rule.selector));
    widths = widths.filter(
      (width) =>
        !hiddenAt(matching, 'display', width) &&
        !hiddenAt(matching, 'visibility', width)
    );
    const responsive = (prop: Property) =>
      !current.style[prop] &&
      view.matchMedia &&
      matching.some((r) => r.prop === prop && r.media) &&
      matching.find(
        (r) =>
          r.prop === prop &&
          (!r.media || view.matchMedia(r.media.query).matches)
      )?.hidden;
    const prefix = node === el ? '' : '父元素 ';
    if (node.hidden) return prefix + 'hidden';
    if (style.opacity === '0') return prefix + 'opacity: 0';
    if (style.display === 'none') {
      if (!responsive('display')) return prefix + 'display: none';
      conditional = true;
    }
    // visibility 会继承，在实际隐藏的祖先处核对规则。
    if (
      style.visibility === 'hidden' &&
      (!node.parentElement ||
        view.getComputedStyle(node.parentElement).visibility !== 'hidden')
    ) {
      if (!responsive('visibility')) return prefix + 'visibility: hidden';
      conditional = true;
    }
  }
  if (!conditional) return '元素尺寸为零';
  if (!widths.length)
    return 'display: none 或 visibility: hidden 在两种参考宽度下均生效';
}
