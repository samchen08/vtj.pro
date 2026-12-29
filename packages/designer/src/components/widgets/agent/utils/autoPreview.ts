import type { BlockSchema, NodeSchema } from '@vtj/core';
import { HTML_TAGS } from '@vtj/renderer';
import { delay } from '@vtj/utils';
import type { Engine } from '../../../../framework';
import { visualError, type VisualCheck } from './styleVerification';
import { hiddenReason, visibilityRules } from './responsiveVisibility';
import {
  isVisible,
  normalizeText
} from '../../../../managers/built-in/previewValidation';

type Target = {
  id: string;
  name: string;
  text: string;
  hint?: string;
  visual?: VisualCheck;
};
type Observation = {
  status: 'passed' | 'mismatch' | 'unavailable' | 'deferred';
  message: string;
};

const visibilityKeys = ['modelValue', 'visible', 'open', 'show'];
const controls = new Set(['button', 'input', 'textarea', 'select', 'ElButton']);

function intentionallyHidden({ name, props, invisible }: NodeSchema) {
  if (invisible || props?.hidden === true || props?.hidden === '') return true;
  if (name === 'input' && props?.type === 'hidden') return true;
  if (['option', 'script', 'style', 'template', 'noscript'].includes(name))
    return true;
  // 仅识别明确的隐藏样式，不在验收逻辑中执行项目表达式。
  const style = props?.style;
  if (!style || typeof style !== 'object') return false;
  if ('display' in style && style.display === 'none') return true;
  if ('visibility' in style && style.visibility === 'hidden') return true;
  return (
    'value' in style &&
    typeof style.value === 'string' &&
    /(?:^|[,{])\s*['"]?(?:display['"]?\s*:\s*['"]none|visibility['"]?\s*:\s*['"]hidden)['"]/i.test(
      style.value
    )
  );
}

// 只断言从 DSL 可以确定的可见内容。条件分支、循环和自定义插槽按实际渲染观察，
// 不要求隐藏分支、延迟挂载的弹窗等同时出现。
export function previewTargets(block: BlockSchema, checks: VisualCheck[] = []) {
  const ids = new Set<string>();
  const required: Target[] = [];
  function visit(nodes: NodeSchema[], stable: boolean) {
    for (const node of nodes) {
      const { id, name, children } = node;
      if (intentionallyHidden(node)) continue;
      if (id) ids.add(id);
      const native = HTML_TAGS.includes(name);
      const fixed =
        stable &&
        !node.slot &&
        !node.directives?.some((d) =>
          [
            'vIf',
            'vElseIf',
            'vElse',
            'vShow',
            'vFor',
            'vHtml',
            'vBind'
          ].includes(String(d.name))
        );
      if (id && fixed && (native || controls.has(name))) {
        const text =
          typeof children === 'string' ? normalizeText(children) : '';
        if (text || controls.has(name)) {
          // 只使用源码中的静态定位信息，不读取页面正文或表单值。
          const cls = node.props?.class;
          const label = node.props?.['aria-label'];
          const hint = [
            typeof cls === 'string' &&
              cls
                .trim()
                .split(/\s+/)
                .map((c) => '.' + c)
                .join(''),
            typeof label === 'string' && `aria-label="${label}"`
          ]
            .filter(Boolean)
            .join(' ')
            .slice(0, 120);
          required.push({ id, name, text, hint });
        }
        if (native && checks.length && typeof node.props?.class === 'string') {
          const classes = node.props.class.split(/\s+/);
          for (const visual of checks) {
            if (classes.includes(visual.name))
              required.push({ id, name, text: '', visual });
          }
        }
      }
      if (Array.isArray(children)) visit(children, fixed && native);
    }
  }
  const roots = (block.nodes || []).filter((n) => !intentionallyHidden(n));
  visit(roots, true);
  // 仅在所有根节点均受显示条件控制时允许延后验证。普通页面空白仍是错误。
  const conditionalOnly =
    roots.length > 0 &&
    roots.every((node) => {
      const directives = node.directives || [];
      if (
        directives.some(
          (d) =>
            ['vIf', 'vShow', 'vElse', 'vElseIf'].includes(String(d.name)) &&
            !/^(true|1)$/.test(d.value?.value?.trim() || '')
        )
      )
        return true;
      if (
        !/(drawer|dialog|modal|popup|popover|overlay|sheet)$/i.test(node.name)
      )
        return false;
      const props = node.props || {};
      if (
        visibilityKeys.some((key) => props[key] === true || props[key] === '')
      )
        return false;
      return (
        visibilityKeys.some((key) => key in props) ||
        directives.some(
          (d) =>
            d.name === 'vModel' &&
            (!d.arg || visibilityKeys.includes(String(d.arg)))
        )
      );
    });
  return {
    ids,
    required,
    conditionalOnly,
    rootIds: new Set(roots.map((n) => n.id))
  };
}

// 纠错后节点 ID 可能重建。以组件类型、文字和个数保留首次验收目标。
export function retainsTargets(original: Target[], next: Target[]) {
  const key = (t: Target) => JSON.stringify([t.name, t.text, t.visual]);
  const counts = new Map<string, number>();
  for (const t of next) counts.set(key(t), (counts.get(key(t)) || 0) + 1);
  return original.every((t) => {
    const count = counts.get(key(t)) || 0;
    counts.set(key(t), count - 1);
    return count > 0;
  });
}

function inspectRendered(
  doc: Document,
  targets: ReturnType<typeof previewTargets>,
  refs: Record<string, unknown>,
  rules: ReturnType<typeof visibilityRules>
): Observation {
  const visible = new Map<string, HTMLElement>();
  const hidden = new Map<string, HTMLElement>();
  const add = (id: string, el: HTMLElement) => {
    if (
      !visible.has(id) &&
      el?.ownerDocument === doc &&
      el.nodeType === 1 &&
      el.isConnected
    ) {
      if (isVisible(el)) visible.set(id, el);
      else hidden.set(id, el);
    }
  };
  for (const el of doc.querySelectorAll<HTMLElement>('[data-vtj]')) {
    const id = el.getAttribute('data-vtj')!;
    if (targets.ids.has(id)) add(id, el);
  }
  let opened = false;
  // 部分组件不透传 HTML 属性，使用设计器维护的组件实例定位实际元素。
  for (const id of targets.ids) {
    if (visible.has(id)) continue;
    const ref = refs[id];
    for (const item of Array.isArray(ref) ? ref : [ref]) {
      if (
        targets.rootIds.has(id) &&
        visibilityKeys.some((key) => item?.$props?.[key] === true)
      )
        opened = true;
      add(id, item?.$el || item);
    }
  }
  let styled = 0;
  let conditional = 0;
  const width = doc.defaultView?.innerWidth;
  for (const target of targets.required) {
    const el = visible.get(target.id) || hidden.get(target.id);
    const label = target.visual
      ? '.' + target.visual.name
      : `${target.name}（${target.id}）${target.hint || ''}`;
    if (!el)
      return {
        status: 'mismatch',
        message: `${label} 未找到已挂载的 DOM 节点`
      };
    if (HTML_TAGS.includes(target.name) && el.localName !== target.name) {
      return { status: 'mismatch', message: `${label} 渲染为其他元素` };
    }
    if (!visible.has(target.id)) {
      const reason = hiddenReason(el, rules);
      if (reason)
        return {
          status: 'mismatch',
          message: `${label} 已挂载但未显示（视口 ${width}px，${reason}）`
        };
      conditional++;
      continue;
    }
    if (target.visual) {
      const issue = visualError(el, target.visual);
      if (issue) return { status: 'mismatch', message: `${label} ${issue}` };
      styled++;
    }
    if (
      target.text &&
      normalizeText(el.innerText ?? el.textContent ?? '') !== target.text
    ) {
      return {
        status: 'mismatch',
        message: `${label} 可见文字与保存内容不一致`
      };
    }
  }
  if (!visible.size && targets.conditionalOnly && !opened) {
    return {
      status: 'deferred',
      message: '条件渲染内容当前不可见，需触发显示后验证交互'
    };
  }
  if (!visible.size)
    return { status: 'mismatch', message: '预览中未找到当前文件的可见节点' };
  return {
    status: 'passed',
    message:
      `预览中有 ${visible.size} 个可见节点，核对了 ${targets.required.length - styled - conditional} 项静态文字或控件` +
      (styled ? `，${styled} 项计算样式` : '') +
      (conditional
        ? `，${conditional} 项在 ${width}px 视口下按响应式规则隐藏`
        : '')
  };
}

/** 只读当前写入的那次模拟器渲染。重试仅等待异步挂载，不重新刷新或操作页面。 */
export async function inspectPreview(
  engine: Engine,
  expected: BlockSchema,
  previous: symbol | undefined,
  signal?: AbortSignal,
  checks: VisualCheck[] = []
): Promise<Observation> {
  const simulator = engine.simulator;
  const project = engine.project.value;
  const targets = previewTargets(expected, checks);
  const rules = visibilityRules(expected.css);
  const unavailable = (message: string): Observation => ({
    status: 'unavailable',
    message
  });
  if (!simulator || !expected.id || !targets.ids.size)
    return unavailable('模拟器或预览目标不可用');
  let result: Observation = unavailable('预览尚未就绪');
  for (let i = 0; i < 9; i++) {
    if (i) await delay(200);
    if (signal?.aborted) throw new Error('Aborted');
    if (
      engine.current.value?.id !== expected.id ||
      project !== engine.project.value
    )
      return unavailable('文件或项目已切换');
    const context = simulator.renderer?.context;
    if (
      simulator.rendered.value === previous ||
      context?.__id !== expected.id
    ) {
      result = unavailable('未收到目标文件本次刷新的渲染结果');
      continue;
    }
    try {
      const doc = simulator.contentWindow?.document;
      if (!doc?.body) {
        result = unavailable('预览文档不可用');
        continue;
      }
      result = inspectRendered(doc, targets, context.__refs || {}, rules);
      if (result.status === 'passed') return result;
    } catch {
      return unavailable('无法读取模拟器中的预览内容');
    }
  }
  return result;
}
