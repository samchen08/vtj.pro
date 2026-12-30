import parse from 'postcss/lib/parse';

type Styles = Map<string, Map<string, string>>;
export interface VisualCheck {
  name: string;
  background: boolean;
  animations: string[];
}

// 只比较可以稳定对应的顶层规则。嵌套 SCSS 和媒体条件由编译器展开，
// 不允许条件规则或类名子串代替顶层规则。解析 CSS 不挂载样式或加载资源。
export function readStyles(source: string): Styles {
  const rules: Styles = new Map();
  const sfc = source.replace(
    /<!--[\s\S]*?-->|<script\b[^>]*>[\s\S]*?<\/script>/gi,
    ''
  );
  for (const [, css] of sfc.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)) {
    try {
      const root = parse(css, { from: undefined, map: false });
      for (const rule of root.nodes) {
        if (rule.type === 'atrule' && rule.name === 'keyframes') {
          rules.set('@keyframes ' + rule.params, new Map());
          continue;
        }
        if (rule.type !== 'rule') continue;
        for (const selector of rule.selectors) {
          if (!/^\.[\w-]+(?:\s+\.[\w-]+)*$/.test(selector)) continue;
          const props = rules.get(selector) || new Map<string, string>();
          for (const decl of rule.nodes) {
            if (
              decl.type === 'decl' &&
              decl.value &&
              !decl.value.includes('$')
            ) {
              props.set(decl.prop, decl.value);
            }
          }
          if (props.size) rules.set(selector, props);
        }
      }
    } catch {
      // 非标准预处理器语法无法可靠对比，仍由 Vue 转 DSL 返回编译错误。
    }
  }
  return rules;
}

function animations(styles: Styles, props: Map<string, string>) {
  const value = props.get('animation-name') || props.get('animation') || '';
  if (!value) return [];
  return (value.match(/[\w-]+/g) || []).filter((name) =>
    styles.has('@keyframes ' + name)
  );
}

const critical =
  /^(background(?:-color|-image)?|border(?:-color|-width|-style)?|box-shadow|animation(?:-name)?|opacity|transform)$/;

export function styleLoss(expected: Styles, actual: Styles) {
  const missing: string[] = [];
  for (const [selector, props] of expected) {
    const saved = actual.get(selector);
    if (!saved) {
      missing.push(selector);
      continue;
    }
    for (const key of props.keys()) {
      if (critical.test(key) && !saved.has(key))
        missing.push(selector + ' ' + key);
    }
    const names = animations(actual, saved);
    for (const name of animations(expected, props)) {
      if (!names.includes(name)) missing.push(selector + ' animation ' + name);
    }
  }
  if (missing.length) return missing.sort().slice(0, 10).join('、');
}

const transparent =
  /^(?:transparent|(?:rgba|hsla)\([^)]*,\s*0(?:\.0+)?%?\)|(?:rgba?|hsla?)\([^)]*\/\s*0(?:\.0+)?%?\)|#[\da-f]{3}0|#[\da-f]{6}00)$/i;

/** 空容器本身不能证明内容已展示。图片、控件和 CSS 绘制也可以提供证据。 */
export function hasPreviewContent(el: HTMLElement) {
  if (
    el.matches('img,svg,canvas,button,input,textarea,select,video') ||
    Array.from(el.childNodes).some(
      (n) => n.nodeType === 3 && n.textContent?.trim()
    )
  )
    return true;
  const style = el.ownerDocument.defaultView?.getComputedStyle(el);
  return (
    !!style &&
    ((!!style.backgroundImage && style.backgroundImage !== 'none') ||
      (!!style.boxShadow && style.boxShadow !== 'none') ||
      (!!style.animationName &&
        style.animationName !== 'none' &&
        !!style.backgroundColor &&
        !transparent.test(style.backgroundColor)))
  );
}

export function inViewport(el: HTMLElement) {
  const rect = el.getBoundingClientRect();
  const view = el.ownerDocument.defaultView;
  return (
    !!view &&
    rect.bottom > 0 &&
    rect.right > 0 &&
    rect.top < view.innerHeight &&
    rect.left < view.innerWidth
  );
}

/** 只对验收标记指向的、确定应绘制的类要求运行时证据。 */
export function visualChecks(styles: Styles, markers: string[] = []) {
  const checks: VisualCheck[] = [];
  for (const [selector, props] of styles) {
    if (!/^\.[\w-]+$/.test(selector)) continue;
    const name = selector.slice(1);
    const names = animations(styles, props);
    if (!markers.some((m) => m === selector || m === name || names.includes(m)))
      continue;
    const background = [
      'background',
      'background-color',
      'background-image'
    ].some((key) => {
      const value = props.get(key);
      return (
        value &&
        !transparent.test(value) &&
        !/^(none|inherit|initial|unset|var\()/i.test(value)
      );
    });
    if (background || names.length)
      checks.push({ name, background, animations: names });
  }
  return checks;
}

export function visualError(el: HTMLElement, target: VisualCheck) {
  const style = el.ownerDocument.defaultView?.getComputedStyle(el);
  if (!style) return '未获取到计算样式';
  if (
    target.background &&
    (!style.backgroundImage || style.backgroundImage === 'none') &&
    (!style.backgroundColor || transparent.test(style.backgroundColor))
  ) {
    return '背景透明且无背景图';
  }
  const names = style.animationName?.split(/\s*,\s*/) || [];
  for (const name of target.animations) {
    if (!names.includes(name)) return '缺少动画 ' + name;
  }
}
