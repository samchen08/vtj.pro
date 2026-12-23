import postcss from 'postcss';
import * as sass from 'sass';
export type CSSRules = Record<string, Record<string, string>>;

// coder 生成的节点样式类名为 <节点名>_<base36 ID>，必须整词匹配。
const nodeClassPattern = /^([A-Za-z][A-Za-z0-9-]*)_([a-z0-9]{5,})$/;

function nodeClassId(token: string, name: string) {
  const match = nodeClassPattern.exec(token);
  return match?.[1] === name ? match[2] : undefined;
}

export function extractNodeClass(classes: string[], name: string) {
  for (const [index, token] of classes.entries()) {
    const id = nodeClassId(token, name);
    if (id) {
      classes.splice(index, 1);
      return id;
    }
  }
}

export type NodeStyleResolver = (
  name: string,
  token: string
) => CSSRules[string] | undefined;

export interface ParseStyleResult {
  styles: CSSRules;
  readonly css: string;
  takeStyle: NodeStyleResolver;
  errors: string[];
}

export function parseStyle(content: string): ParseStyleResult {
  const errors: string[] = [];
  const styles: CSSRules = {};
  const rules: { selector?: string; text: string }[] = [];
  const used = new Set<string>();

  try {
    const cssContent =
      sass.compileString(content, { charset: false })?.css || '';
    const root = postcss.parse(cssContent);
    for (const rule of root.nodes) {
      const selector = rule.type === 'rule' ? rule.selector : undefined;
      rules.push({ selector, text: rule.toString() });
      if (rule.type !== 'rule' || !rule.selector.startsWith('.')) continue;
      const token = rule.selector.slice(1);
      if (!nodeClassPattern.test(token)) continue;
      const style = (styles[rule.selector] ??= {});
      for (const decl of rule.nodes) {
        if (decl.type === 'decl') style[decl.prop] = decl.value;
      }
    }
  } catch (e: any) {
    errors.push(`css解析出错了，错误信息：[ ${e.message} ]\n`);
  }
  return {
    errors,
    styles,
    takeStyle(name, token) {
      const selector = `.${token}`;
      if (!nodeClassId(token, name) || !styles[selector]) return;
      used.add(selector);
      return styles[selector];
    },
    // 静态 HTML 片段可能跳过节点属性解析，未回填的规则按原顺序保留。
    get css() {
      return rules
        .filter(({ selector }) => !selector || !used.has(selector))
        .map(({ text }) => text)
        .join('\n');
    }
  };
}
