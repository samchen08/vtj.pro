import { parse, tokenizer } from 'acorn';
import { templateRegions } from './diff';
import { getBlockImportPath } from '@vtj/core';
import type {
  ApiSchema,
  BlockFile,
  BlockSchema,
  NodeSchema,
  GlobalConfig
} from '@vtj/core';
import { delay, upperFirstCamelCase } from '@vtj/utils';
import type { Engine } from '../../../../framework';
import type { PlanStep, VerificationResult } from '../types/agent';
import { sameJson, isStepResultRef } from './directTool';

export const globalTools = new Map<keyof GlobalConfig, string>([
  ['store', 'setGlobalStore'],
  ['access', 'setGlobalAccess'],
  ['axios', 'setGlobalAxios'],
  ['request', 'setGlobalRequestInterceptor'],
  ['response', 'setGlobalResponseInterceptor'],
  ['beforeEach', 'setGlobalBeforeEach'],
  ['afterEach', 'setGlobalAfterEach']
]);

export function globalField(action: string) {
  for (const [field, name] of globalTools) {
    if (action === name) return field;
  }
  if (action === 'setGlobalCss') return 'css';
}

export function globalInputError(
  action: string,
  value: unknown,
  planning = false
) {
  const field = globalField(action);
  if (!field || field === 'css' || (planning && isStepResultRef(value))) return;
  const issue =
    typeof value === 'string' ? functionError(value, true) : '缺少配置函数';
  if (issue) return `globals.${field} ${issue}`;
}

export function apiInputs(action: string, parameters: unknown[]) {
  if (action !== 'setApi' && action !== 'setApis') return [];
  const inputs = action === 'setApis' ? parameters[0] : parameters;
  return Array.isArray(inputs) ? (inputs as ApiSchema[]) : [];
}

/** 只解析，不执行模型提供的表达式。与渲染器一样将源码作为 return 的值。 */
export function functionError(value: string, global = false) {
  try {
    const prefix = global ? '"use strict";' : '';
    const end = global ? '\n' : '';
    const { body } = parse(
      `function check(){${prefix}return ${value.trim()}${end}}`,
      { ecmaVersion: 'latest' }
    );
    const statements =
      body.length === 1 && body[0].type === 'FunctionDeclaration'
        ? body[0].body.body.slice(global ? 1 : 0)
        : [];
    const [statement] = statements;
    const expression =
      statement?.type === 'ReturnStatement' && statement.argument;
    if (
      statements.length !== 1 ||
      !expression ||
      (expression.type !== 'ArrowFunctionExpression' &&
        expression.type !== 'FunctionExpression')
    )
      return '必须是单个函数表达式或箭头函数';
  } catch (error) {
    return `语法错误：${(error as Error).message}`;
  }
}

/** mock 开关和模板是两个独立字段，允许仅启停已有的模拟。 */
export function apiInputError(
  step: PlanStep | undefined,
  inputs: ApiSchema[],
  planning = false
) {
  const keepTemplate =
    /(?:不改|不修改|保留|沿用|不变更).{0,8}(?:模拟数据|mock(?:数据|模板|Template))|(?:模拟数据|mock(?:数据|模板|Template)).{0,5}不变/i.test(
      step?.description || ''
    );
  const updatesData =
    !keepTemplate &&
    /(?:新增|更新|调整|扩展|修改|补充|补齐|生成|设置|替换|填充|增加|创建).{0,40}(?:模拟数据|mock(?:数据|模板|Template))|(?:模拟数据|mock(?:数据|模板|Template)).{0,20}(?:改为|新增|更新|增加)/i.test(
      step?.description || ''
    );
  for (const item of inputs) {
    if (planning && isStepResultRef(item)) continue;
    if (!item || !item.name) return '缺少接口名称';
    const template = item.mockTemplate;
    if (
      planning &&
      (isStepResultRef(template) || isStepResultRef(template?.value))
    )
      continue;
    const markers =
      step?.toolName === 'setApi' && Array.isArray(step.verify)
        ? step.verify
        : [];
    if (
      template === undefined &&
      !markers.length &&
      (!updatesData || item.mock === false)
    )
      continue;
    if (
      template?.type !== 'JSFunction' ||
      typeof template.value !== 'string' ||
      !template.value.trim()
    ) {
      return `${item.name} 更新模拟数据必须提供完整的 mockTemplate（JSFunction 和非空 value）`;
    }
    const issue = functionError(template.value);
    if (issue) return `${item.name}.mockTemplate.value ${issue}`;
    // 核对独立标识符，避免 subtotal 被误认为 total。
    const names = new Set(
      template.value.match(/[$_\p{ID_Start}][$_\p{ID_Continue}]*/gu)
    );
    const missing = markers.filter((marker) =>
      /^[$_\p{ID_Start}][$_\p{ID_Continue}]*$/u.test(marker)
        ? !names.has(marker)
        : !template.value.includes(marker)
    );
    if (missing.length)
      return `${item.name} 模拟模板缺少字段：${missing.join('、')}`;
  }
}

export function verifyApis(
  inputs: ApiSchema[],
  result: unknown,
  apis: ApiSchema[],
  before: (ApiSchema | undefined)[]
) {
  const returned = Array.isArray(result) ? result : [result];
  const evidence: string[] = [];
  for (const [i, input] of inputs.entries()) {
    const api = apis.find((item) => item.name === input.name);
    const response = returned[i];
    const changes: string[] = [];
    for (const key of Object.keys(input) as (keyof ApiSchema)[]) {
      if (!sameJson(before[i]?.[key], input[key])) changes.push(key);
      if (
        !api ||
        !response ||
        !sameJson(api[key], input[key]) ||
        !sameJson(response[key], input[key])
      ) {
        throw new Error(`接口读回不一致：${input.name}.${key}`);
      }
    }
    evidence.push(
      `${input.name}（${changes.length ? '变更 ' + changes.join('、') : '配置未变化'}）`
    );
  }
  return `已核对工具返回与项目接口配置：${evidence.join('，')}。未请求接口`;
}

function walkNodes(nodes: NodeSchema[], visit: (node: NodeSchema) => void) {
  for (const node of nodes) {
    visit(node);
    if (Array.isArray(node.children)) walkNodes(node.children, visit);
  }
}

function blockUses(nodes: NodeSchema[], engine?: Engine) {
  const project = engine?.project.value;
  const uses = new Map<string, NodeSchema[]>();
  walkNodes(nodes, (node) => {
    const from = node.from;
    if (
      typeof from !== 'object' ||
      from?.type !== 'Schema' ||
      (engine && !project?.getBlock?.(from.id))
    )
      return;
    const items = uses.get(from.id) || [];
    items.push(node);
    uses.set(from.id, items);
  });
  return uses;
}

// 只检查解析得到的直接方法引用。保留带修饰符的空处理器（如阻止冒泡）。
export function emptyClickHandlers(block: BlockSchema) {
  const names = new Set<string>();
  walkNodes(block.nodes || [], (node) => {
    const event = node.events?.click;
    if (!event || Object.keys(event.modifiers || {}).length) return;
    const name = /^this\.([\w$]+)$/.exec(
      event.handler?.value?.trim() || ''
    )?.[1];
    if (!name || !block.methods?.[name]) return;
    const body = handlerExpression(block.methods[name].value);
    if (body?.type === 'BlockStatement' && !body.body.length) names.add(name);
  });
  return [...names];
}

function handlerExpression(source: string) {
  try {
    const statement = parse('(' + source + ')', { ecmaVersion: 'latest' })
      .body[0];
    if (statement.type !== 'ExpressionStatement') return;
    const fn = statement.expression;
    if (
      fn.type === 'ArrowFunctionExpression' ||
      fn.type === 'FunctionExpression'
    )
      return fn.body;
  } catch {
    // 无法静态确定行为时不做绑定断言。
  }
}

// 只有按钮的唯一动作是发出事件时，才能断定缺少监听会导致按钮无效。
// 不要求调用方处理所有可选事件，也不执行生成代码。
function buttonEvents(block: BlockSchema) {
  const required = new Set<string>();
  walkNodes(block.nodes || [], (node) => {
    if (
      !/button$/i.test(node.name) ||
      node.props?.disabled === true ||
      node.props?.type === 'submit' ||
      node.props?.to ||
      node.props?.href
    )
      return;
    const click = node.events?.click?.handler?.value?.trim();
    if (!click) return;
    const method = /^this\.([\w$]+)$/.exec(click)?.[1];
    const source = method ? block.methods?.[method]?.value : click;
    if (!source || !source.includes('$emit')) return;
    const body = handlerExpression(source);
    if (!body) return;
    let call = body.type === 'BlockStatement' ? undefined : body;
    if (body.type === 'BlockStatement') {
      const statements = body.body.slice();
      const last = statements.pop();
      if (
        statements.some(
          (s) =>
            s.type !== 'IfStatement' ||
            s.alternate ||
            !(
              s.consequent.type === 'ReturnStatement' ||
              (s.consequent.type === 'BlockStatement' &&
                s.consequent.body.length === 1 &&
                s.consequent.body[0].type === 'ReturnStatement')
            )
        )
      )
        return;
      if (last?.type === 'ExpressionStatement') call = last.expression;
    }
    if (
      call?.type !== 'CallExpression' ||
      call.callee.type !== 'MemberExpression' ||
      call.callee.object.type !== 'ThisExpression' ||
      call.callee.property.type !== 'Identifier' ||
      call.callee.property.name !== '$emit'
    )
      return;
    const event = call.arguments[0];
    if (event?.type === 'Literal' && typeof event.value === 'string')
      required.add(event.value);
  });
  return [...required];
}

function blockContract(block: BlockSchema) {
  const nameOf = (p: string | { name: string }) =>
    typeof p === 'string' ? p : p.name;
  return {
    id: block.id,
    name: block.name,
    props: (block.props || []).map(nameOf),
    required: (block.props || []).flatMap((p) =>
      typeof p !== 'string' && p.required ? [p.name] : []
    ),
    emits: (block.emits || []).map(nameOf),
    buttonEvents: buttonEvents(block)
  };
}

/** 新建页面尚无节点，优先读取本步依赖、描述中点名及当前文件实际引用的区块。 */
export async function blockInputContext(
  engine: Engine,
  nodes: NodeSchema[] = [],
  step?: PlanStep,
  dependencies: string[] = []
) {
  const project = engine.project.value;
  if (!project) return '';
  const blocks = new Set(blockUses(nodes, engine).keys());
  const candidates = (project.blocks || []).filter(
    (b) =>
      (!b.fromType || b.fromType === 'Schema') &&
      b.id !== engine.current?.value?.id
  );
  for (const b of candidates) {
    if (
      dependencies.includes(b.id) ||
      step?.description.includes(b.name) ||
      (b.title && step?.description.includes(b.title))
    )
      blocks.add(b.id);
  }
  if (step?.type === 'vue_code' && candidates.length <= 6)
    for (const b of candidates) blocks.add(b.id);
  if (!blocks.size) return '';
  const projectDsl = project.toDsl();
  const inputs = await Promise.all(
    [...blocks].slice(0, 6).map(async (id) => {
      const block = await engine.service
        .getFile(id, projectDsl)
        .catch(() => null);
      return block?.id === id
        ? blockContract(block)
        : { id, error: '未能读取' };
    })
  );
  return (
    '\n区块实际声明（传入 required 属性，按 emits 绑定事件，buttonEvents 必须有响应）：' +
    JSON.stringify(inputs)
  );
}

const normalize = (key: string) =>
  key.replace(/-([a-z])/g, (_, c) => c.toUpperCase());

function bindingErrors(nodes: NodeSchema[], block: BlockSchema) {
  const { required, props, emits, buttonEvents } = blockContract(block);
  const errors: string[] = [];
  for (const node of nodes) {
    const inputs = new Set(Object.keys(node.props || {}).map(normalize));
    const events = new Set(Object.keys(node.events || {}).map(normalize));
    const directives = node.directives || [];
    if (
      directives.some(
        (d) =>
          d.name === 'vBind' ||
          d.name === 'vOn' ||
          (d.name === 'vModel' && typeof d.arg === 'object')
      )
    )
      continue;
    for (const d of directives) {
      if (d.name !== 'vModel') continue;
      const key = normalize(
        (typeof d.arg === 'string' && d.arg) || 'modelValue'
      );
      inputs.add(key);
      events.add('update:' + key);
    }
    for (const key of required) {
      if (!inputs.has(normalize(key))) errors.push('缺少必填属性 ' + key);
    }
    const updates = emits.filter((e) => e.startsWith('update:'));
    for (const event of events) {
      if (
        event.startsWith('update:') &&
        updates.length &&
        !updates.map(normalize).includes(event)
      )
        errors.push(
          event +
            ' 未声明，请核对 ' +
            updates.join('、') +
            ' 和对应属性 ' +
            props.join('、')
        );
    }
    for (const event of buttonEvents) {
      if (
        !events.has(normalize(event)) &&
        !inputs.has('on' + event[0]?.toUpperCase() + event.slice(1))
      )
        errors.push('按钮只发出 ' + event + ' 事件，缺少监听');
    }
  }
  return errors;
}

// 从解析后的 Schema 引用读取真实声明。局部修改不因未触碰的历史问题被阻断。
export async function blockBindingError(
  engine: Engine,
  nodes: NodeSchema[] = [],
  before: NodeSchema[] = []
) {
  const uses = blockUses(nodes, engine);
  const project = engine.project.value;
  if (!project || !uses.size) return;
  const previous = blockUses(before, engine);
  const schema = project.toDsl();
  const issues: string[] = [];
  const bindings = ({ props, events, directives }: NodeSchema) => ({
    props,
    events,
    directives
  });
  for (const [id, items] of uses) {
    const prior = previous.get(id) || [];
    if (sameJson(prior.map(bindings), items.map(bindings))) continue;
    const block = await engine.service.getFile(id, schema).catch(() => null);
    if (block?.id !== id || project !== engine.project.value)
      return '无法读取引用区块 ' + id + ' 的声明，停止写入';
    const old = bindingErrors(prior, block);
    for (const issue of bindingErrors(items, block)) {
      const i = old.indexOf(issue);
      if (i >= 0) old.splice(i, 1);
      else issues.push(block.name + ' ' + issue);
    }
  }
  if (issues.length) return [...new Set(issues)].join('，');
}

// 使用词法分析跳过注释和字符串，并兼容带 TS 类型的 setup 脚本。
function localImports(source: string) {
  const imports = new Map<string, string>();
  for (const match of source.matchAll(
    /<!--[\s\S]*?-->|<script\b[^>]*>([\s\S]*?)<\/script>/gi
  )) {
    if (!match[1]) continue;
    try {
      const tokens = tokenizer(match[1], { ecmaVersion: 'latest' });
      for (const token of tokens) {
        if (token.type.label !== 'import') continue;
        const name = tokens.getToken();
        if (name.type.label !== 'name') continue;
        const from = tokens.getToken();
        if (match[1].slice(from.start, from.end) !== 'from') continue;
        const path = tokens.getToken();
        if (path.type.label !== 'string') continue;
        const value = match[1].slice(path.start + 1, path.end - 1);
        if (/^(?:@|\.{1,2})\/.*\.vue(?:[?#]|$)/i.test(value))
          imports.set(match[1].slice(name.start, name.end), value);
      }
    } catch {
      // 脚本语法由 Vue 解析器检查，保留已识别的导入。
    }
  }
  return imports;
}

type BlockContext = { blocks: BlockFile[]; dsl: BlockSchema };

function schemaBlocks({ blocks, dsl }: BlockContext) {
  return blocks.filter(
    (b) => b.id !== dsl.id && (!b.fromType || b.fromType === 'Schema')
  );
}

// 只检查新增或改动的本地导入，避免历史文件中的无关引用阻塞局部修改。
export function blockImportError(
  before: string,
  after: string,
  context: BlockContext
) {
  if (!after.includes('import')) return;
  const imports = localImports(after);
  if (!imports.size) return;
  const previous = localImports(before);
  const candidates = schemaBlocks(context);
  const uses = blockUses(context.dsl.nodes || []);
  for (const [name, path] of imports) {
    if (previous.get(name) === path) continue;
    const tag = upperFirstCamelCase(name);
    const file = path.split(/[?#]/)[0];
    const block =
      candidates.find((b) => getBlockImportPath(b) === file) ||
      candidates.find(
        (b) => b.name === name || upperFirstCamelCase(b.name) === tag
      );
    if (block) {
      if (!uses.get(block.id)?.some((node) => node.name === tag))
        return `区块 ${name} 导入 ${path} 未关联到 Schema ${block.id}，请使用 ${getBlockImportPath(block)} 并确保模板标签与导入变量一致`;
    } else if (
      file.startsWith('@/components/') &&
      ![...uses.values()].some((nodes) => nodes.some((n) => n.name === tag))
    ) {
      return `未找到本地区块 ${name}（${path}），请核对实时项目结构中的 importPath`;
    }
  }
}

// 局部改动不能让仍在模板中的旧组件失去关联。显式移除标签时允许删除引用。
export function referenceLoss(
  before: BlockSchema,
  after: BlockSchema,
  intended?: string
) {
  const previous = blockUses(before.nodes || []);
  const current = blockUses(after.nodes || []);
  let tags: Map<string, number> | undefined;
  const unbound = new Set<string>();
  walkNodes(after.nodes || [], (node) => {
    if (typeof node.from !== 'object' || node.from?.type !== 'Schema')
      unbound.add(node.name);
  });
  for (const [id, nodes] of previous) {
    if ((current.get(id)?.length || 0) >= nodes.length) continue;
    // 读回时不允许任何丢失。解析时仅放行补丁确实删掉的标签。
    const lost = nodes.find((n) => {
      if (unbound.has(n.name) || intended === undefined) return true;
      tags ??= templateRegions(intended).tags;
      const count =
        current.get(id)?.filter((item) => item.name === n.name).length || 0;
      return (tags.get(n.name) || 0) > count;
    });
    if (lost)
      return '原有区块 ' + lost.name + ' 丢失 Schema 关联（' + id + '）';
  }
}

// 试出码和读回时再次检查关联，避免标签保留但 import 消失。
export function missingImports(source: string, context: BlockContext) {
  const uses = blockUses(context.dsl.nodes || []);
  if (!uses.size) return;
  const paths = new Set(localImports(source).values());
  for (const block of schemaBlocks(context)) {
    if (uses.has(block.id) && !paths.has(getBlockImportPath(block)))
      return '缺少区块导入 ' + getBlockImportPath(block);
  }
}

export function sourceError(
  step: PlanStep,
  before: string,
  after: string,
  context?: BlockContext
) {
  if (!after.trim()) return '目标文件源码为空';
  if (before.trim() === after.trim()) return '修改前后源码相同';
  // HTML 注释在 Vue → DSL 中会丢失，不能据此判断 UI 已修改。
  const strip = (s: string) =>
    s
      .replace(/<!--[\s\S]*?-->/g, '')
      .replace(/^\s*\n/gm, '')
      .trim();
  const content = strip(after);
  if (strip(before) === content && !/注释|comment/i.test(step.description)) {
    return '仅注释或空行发生变化';
  }
  if (!step.verify?.length) return;
  const candidates = context ? schemaBlocks(context) : [];
  const uses = blockUses(context?.dsl.nodes || []);
  // 模板标签的连续大写字母会被归一化，区块标记按实际引用的 ID 验收。
  const missing: string[] = [];
  for (const marker of step.verify) {
    const block = candidates.find(
      (b) => b.name === marker || upperFirstCamelCase(b.name) === marker
    );
    if (block) {
      if (!uses.has(block.id))
        return `缺少区块引用 ${marker}（${block.id}），请使用 ${getBlockImportPath(block)} 并在模板中引用`;
    } else if (!content.includes(marker)) missing.push(marker);
  }
  if (missing.length) return `缺少要求的源码标记：${missing.join('、')}`;
}

/** 事件驱动保存可能晚于运行时刷新，避免把旧文件当作本次产物。 */
export async function readBackSource(
  engine: Engine,
  expected: BlockSchema,
  signal?: AbortSignal
) {
  const id = expected.id;
  const project = engine.project.value;
  if (!project || !id) throw new Error('没有可读回的目标文件');
  const projectDsl = project.toDsl();
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt) await delay(250);
    if (signal?.aborted) throw new Error('Aborted');
    if (engine.current.value?.id !== id || engine.project.value !== project) {
      throw new Error('文件或项目已切换，停止验证');
    }
    const saved = await engine.service.getFile(id, projectDsl);
    if (
      !saved ||
      !sameJson({ ...saved, __VERSION__: expected.__VERSION__ }, expected)
    ) {
      continue;
    }
    const source = await engine.service.genVueContent(projectDsl, {
      ...saved,
      __VERSION__: expected.__VERSION__
    });
    if (engine.current.value?.id !== id || engine.project.value !== project) {
      throw new Error('文件或项目已切换，停止验证');
    }
    return source;
  }
  throw new Error('保存后的 DSL 与本次写入不一致，不能确认修改已保存');
}

export function verification(
  stage: VerificationResult['stage'],
  duration: number,
  evidence?: string,
  error?: string
): VerificationResult {
  return {
    stage,
    duration,
    passed: !error,
    errors: error ? [error] : [],
    evidence
  };
}
