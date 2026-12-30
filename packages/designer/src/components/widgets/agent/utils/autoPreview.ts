import type { BlockSchema, NodeSchema } from '@vtj/core';
import { HTML_TAGS } from '@vtj/renderer';
import { delay } from '@vtj/utils';
import type { Engine } from '../../../../framework';
import {
  hasPreviewContent,
  inViewport,
  visualError,
  type VisualCheck
} from './styleVerification';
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
  conditional?: boolean;
  signature?: string;
};
type Observation = {
  status: 'passed' | 'mismatch' | 'unavailable' | 'deferred';
  message: string;
};

const visibilityKeys = ['modelValue', 'visible', 'open', 'show'];
const controls = new Set(['button', 'input', 'textarea', 'select', 'ElButton']);

interface PreviewOptions {
  markers?: string[];
  baseline?: ReturnType<typeof capturePreview>;
}

// 自绘浮层的开关属于区块实例，而非内部根元素。只相信布尔属性及已挂载
// 根上的动态显示绑定，不求值项目表达式，也不把普通表单的 v-model 当开关。
function closedBlock(block: BlockSchema, props: Record<string, unknown>) {
  const emits = (block.emits || []).map((e) =>
    typeof e === 'string' ? e : e.name
  );
  const switches = (block.props || []).flatMap((p) => {
    if (typeof p === 'string' || !visibilityKeys.includes(p.name)) return [];
    const types = Array.isArray(p.type) ? p.type : [p.type];
    if (!types.includes('Boolean')) return [];
    if (p.name === 'modelValue' && !emits.includes('close')) return [];
    return [p.name];
  });
  return (
    switches.length > 0 &&
    switches.every((key) => props[key] === false) &&
    !visibilityKeys.some((key) => props[key] === true) &&
    block.nodes?.every((node) =>
      [node.props?.class, node.props?.style].some(
        (v) =>
          v && typeof v === 'object' && 'type' in v && v.type === 'JSExpression'
      )
    )
  );
}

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
export function previewTargets(
  block: BlockSchema,
  checks: VisualCheck[] = [],
  markers: string[] = [],
  uni = false
) {
  const ids = new Set<string>();
  const required: Target[] = [];
  function visit(nodes: NodeSchema[], stable: boolean, parent = '') {
    for (const node of nodes) {
      const { id, name, children } = node;
      if (intentionallyHidden(node)) continue;
      if (id) ids.add(id);
      const native = HTML_TAGS.includes(name);
      const primitive =
        native || (uni && ['View', 'Text', 'view', 'text'].includes(name));
      const signature =
        parent + JSON.stringify([name, node.props, node.directives, node.slot]);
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
      if (id && (primitive || controls.has(name))) {
        const text =
          typeof children === 'string' ? normalizeText(children) : '';
        const marked = !!text && markers.includes(text);
        if ((fixed && (text || controls.has(name))) || marked) {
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
          required.push({
            id,
            name,
            text,
            hint,
            conditional: !fixed,
            signature: signature + JSON.stringify(text)
          });
        }
        if (
          primitive &&
          checks.length &&
          typeof node.props?.class === 'string'
        ) {
          const classes = node.props.class.split(/\s+/);
          for (const visual of checks) {
            if (classes.includes(visual.name))
              required.push({
                id,
                name,
                text: '',
                visual,
                conditional: !fixed
              });
          }
        }
      }
      if (Array.isArray(children))
        visit(children, fixed && primitive, signature);
    }
  }
  const roots = (block.nodes || []).filter((n) => !intentionallyHidden(n));
  visit(roots, true);
  // 仅在所有根节点均受显示条件控制时允许延后验证。普通页面空白仍是错误。
  const conditionalOnly =
    roots.length > 0 &&
    roots.every((node) => {
      const directives = node.directives || [];
      if (directives.some((d) => d.name === 'vFor')) return true;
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
    allowsHidden: roots.every(
      (node) =>
        node.directives?.some((d) => d.name === 'vShow') ||
        visibilityKeys.some((key) => key in (node.props || {})) ||
        node.directives?.some((d) => d.name === 'vModel')
    ),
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

function renderedNodes(
  doc: Document,
  targets: ReturnType<typeof previewTargets>,
  refs: Record<string, unknown>
) {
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
  return { visible, hidden, opened };
}

// diff 只采集首次写入前的同一文件。节点 ID 在转码后可能重建，
// 按祖先、属性、静态内容和实际隐藏原因匹配，限制可豁免的次数。
export function capturePreview(engine: Engine, before: BlockSchema) {
  try {
    const simulator = engine.simulator;
    const context = simulator?.renderer?.context;
    const doc = simulator?.contentWindow?.document;
    if (
      !doc?.body ||
      !before.id ||
      context?.__id !== before.id ||
      engine.current.value?.id !== before.id ||
      !simulator.rendered.value
    )
      return;
    const targets = previewTargets(
      before,
      [],
      [],
      engine.project.value?.platform === 'uniapp'
    );
    const { visible, hidden } = renderedNodes(
      doc,
      targets,
      context.__refs || {}
    );
    const rules = visibilityRules(before.css);
    const existing = new Map<string, number>();
    for (const { id, signature } of targets.required) {
      const el = hidden.get(id);
      if (!el || visible.has(id) || !signature) continue;
      const reason = hiddenReason(el, rules);
      if (!reason) continue;
      const key = signature + reason;
      existing.set(key, (existing.get(key) || 0) + 1);
    }
    return {
      existing,
      visible: visible.size,
      width: doc.defaultView?.innerWidth
    };
  } catch {
    // 无法采集时不使用历史豁免。
    return;
  }
}

function inspectRendered(
  doc: Document,
  targets: ReturnType<typeof previewTargets>,
  refs: Record<string, unknown>,
  rules: ReturnType<typeof visibilityRules>,
  closed: boolean,
  { baseline, markers }: PreviewOptions
): Observation {
  const { visible, hidden, opened } = renderedNodes(doc, targets, refs);
  if (
    !visible.size &&
    !opened &&
    !baseline?.visible &&
    ((targets.conditionalOnly && (!hidden.size || targets.allowsHidden)) ||
      (closed && [...targets.rootIds].every((id) => !!id && hidden.has(id))))
  ) {
    return {
      status: 'deferred',
      message: '条件渲染内容当前不可见，需触发显示后验证交互'
    };
  }
  let styled = 0;
  let conditional = 0;
  let pending = 0;
  let unchanged = 0;
  const width = doc.defaultView?.innerWidth;
  const existing = new Map(
    width === baseline?.width ? baseline?.existing : undefined
  );
  for (const target of targets.required) {
    const el = visible.get(target.id) || hidden.get(target.id);
    if (target.conditional && !visible.has(target.id)) {
      pending++;
      continue;
    }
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
      if (!reason) {
        conditional++;
        continue;
      }
      const key = target.signature + reason;
      const count = existing.get(key);
      if (count && target.signature && !target.visual) {
        existing.set(key, count - 1);
        if (markers?.includes(target.text)) pending++;
        else unchanged++;
        continue;
      }
      return {
        status: 'mismatch',
        message: `${label} 已挂载但未显示（视口 ${width}px，${reason}）`
      };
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
      const transform = doc.defaultView?.getComputedStyle(el).textTransform;
      if (
        transform &&
        transform !== 'none' &&
        normalizeText(el.textContent || '') === target.text
      )
        continue;
      return {
        status: 'mismatch',
        message: `${label} 可见文字与保存内容不一致`
      };
    }
  }
  if (!visible.size)
    return { status: 'mismatch', message: '预览中未找到当前文件的可见节点' };
  if (pending)
    return {
      status: 'deferred',
      message: `${pending} 项目标位于未显示的条件分支，需触发显示后验证`
    };
  if (
    ![...visible.values()].some(
      (el) =>
        inViewport(el) && (targets.required.length || hasPreviewContent(el))
    )
  ) {
    return {
      status: 'deferred',
      message: '已挂载，但视口内未取得可核对的内容'
    };
  }
  return {
    status: 'passed',
    message:
      `预览中有 ${visible.size} 个可见节点，核对了 ${targets.required.length - styled - conditional - unchanged} 项静态文字或控件` +
      (unchanged ? `，${unchanged} 项与修改前一样隐藏` : '') +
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
  checks: VisualCheck[] = [],
  options: PreviewOptions = {}
): Promise<Observation> {
  const simulator = engine.simulator;
  const project = engine.project.value;
  const targets = previewTargets(
    expected,
    checks,
    options.markers,
    project?.platform === 'uniapp'
  );
  const rules = visibilityRules(expected.css);
  const unavailable = (message: string): Observation => ({
    status: 'unavailable',
    message
  });
  const isBlock = project?.currentFile?.type === 'block';
  const baseline = options.baseline;
  if (
    !targets.ids.size &&
    (baseline?.visible || project?.currentFile?.type === 'page')
  )
    return { status: 'mismatch', message: '预览中未找到当前文件的可见节点' };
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
      result = inspectRendered(
        doc,
        targets,
        context.__refs || {},
        rules,
        !!(isBlock && closedBlock(expected, context.$props || {})),
        options
      );
      if (result.status === 'passed') return result;
    } catch {
      return unavailable('无法读取模拟器中的预览内容');
    }
  }
  return result;
}
