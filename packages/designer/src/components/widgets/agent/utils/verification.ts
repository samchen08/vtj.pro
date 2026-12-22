import type { ApiSchema, BlockSchema, NodeSchema } from '@vtj/core';
import { delay } from '@vtj/utils';
import type { Engine } from '../../../../framework';
import type { PlanStep, VerificationResult } from '../types/agent';
import { sameJson, isStepResultRef } from './directTool';

export function apiInputs(action: string, parameters: unknown[]) {
  if (action !== 'setApi' && action !== 'setApis') return [];
  const inputs = action === 'setApis' ? parameters[0] : parameters;
  return Array.isArray(inputs) ? (inputs as ApiSchema[]) : [];
}

/** mock 开关和模板是两个独立字段，允许仅启停已有的模拟。 */
export function apiInputError(step: PlanStep, inputs: ApiSchema[]) {
  const keepTemplate =
    /(?:不改|不修改|保留|沿用|不变更).{0,8}(?:模拟数据|mock(?:数据|模板|Template))|(?:模拟数据|mock(?:数据|模板|Template)).{0,5}不变/i.test(
      step.description
    );
  const updatesData =
    !keepTemplate &&
    /(?:新增|更新|调整|扩展|修改|补充|补齐|生成|设置|替换|填充|增加|创建).{0,40}(?:模拟数据|mock(?:数据|模板|Template))|(?:模拟数据|mock(?:数据|模板|Template)).{0,20}(?:改为|新增|更新|增加)/i.test(
      step.description
    );
  for (const item of inputs) {
    if (isStepResultRef(item)) continue;
    if (!item || !item.name) return '缺少接口名称';
    const template = item.mockTemplate;
    if (isStepResultRef(template)) continue;
    const markers =
      step.toolName === 'setApi' && Array.isArray(step.verify)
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

/** 暴露实际引用区块的输入约定，避免仅凭使用处猜测传参。 */
export async function blockInputContext(
  engine: Engine,
  nodes: NodeSchema[] = []
) {
  const project = engine.project.value;
  if (!project) return '';
  const blocks = new Set<string>();
  function collect(items: NodeSchema[]) {
    for (const { from, children } of items) {
      if (
        typeof from === 'object' &&
        from?.type === 'Schema' &&
        project?.getBlock(from.id)
      ) {
        blocks.add(from.id);
      }
      if (Array.isArray(children)) collect(children);
    }
  }
  collect(nodes);
  if (!blocks.size) return '';
  const projectDsl = project.toDsl();
  // 避免大页面读取全部依赖，深层依赖通过 getFileContent 按需查询。
  const inputs = await Promise.all(
    [...blocks].slice(0, 6).map(async (id) => {
      const block = await engine.service
        .getFile(id, projectDsl)
        .catch(() => null);
      if (block?.id !== id) return { id, error: '未能读取' };
      const props = (block.props || []).map((p) =>
        typeof p === 'string' ? p : p.name
      );
      return { id, name: block.name, props };
    })
  );
  return `\n当前文件引用的区块和实际声明的 props：${JSON.stringify(inputs)}。未声明的参数须核实消费方式，不得只改调用方。`;
}

export function sourceError(step: PlanStep, before: string, after: string) {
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
  const missing = step.verify?.filter((marker) => !content.includes(marker));
  if (missing?.length) return `缺少要求的源码标记：${missing.join('、')}`;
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
