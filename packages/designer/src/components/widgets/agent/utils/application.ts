import { upperFirstCamelCase } from '@vtj/utils';
import { parseExpressionAt, tokenizer } from 'acorn';
import {
  getBlockImportPath,
  getPageNamePath,
  getPageRoutePath,
  type PageFile,
  type ProjectModel
} from '@vtj/core';
import type { Engine } from '../../../../framework';
import type { PlanStep, StepMeta } from '../types/agent';

export function planningMeta(
  project?: ProjectModel | null
): StepMeta | undefined {
  if (!project?.getPages) return;
  return {
    stepId: 'architect',
    type: 'architect',
    description: '规划时项目结构',
    projectSnapshot: {
      homepage: project.homepage,
      pages: project.getPages().map((p) => ({
        id: p.id,
        name: p.name,
        title: p.title,
        layout: p.layout,
        route: project.platform === 'uniapp' ? undefined : getPageRoutePath(p)
      })),
      blocks: (project.blocks || []).map((p) => ({
        id: p.id,
        name: p.name,
        title: p.title,
        importPath:
          !p.fromType || p.fromType === 'Schema'
            ? getBlockImportPath(p)
            : undefined
      })),
      apis: (project.apis || []).map(({ id, name }) => ({ id, name }))
    }
  };
}

// 与 ProjectModel 的创建规则一致。重名时退回规划，不能擅自覆盖已有文件。
export function creationIssue(
  steps: PlanStep[],
  project?: ProjectModel | null
) {
  const names = new Map<string, string>();
  const conflicts: string[] = [];
  for (const step of steps) {
    const action = step.toolName;
    if (action !== 'createPage' && action !== 'createBlock') continue;
    const input = step.parameters?.[0] as { name?: unknown } | undefined;
    if (typeof input?.name !== 'string') continue;
    const name = upperFirstCamelCase(input.name);
    const page = action === 'createPage';
    const files = page ? project?.getPages?.() : project?.blocks;
    const existing = files?.find(
      (f) => f.name.toLowerCase() === name.toLowerCase()
    );
    const key = action + ':' + name.toLowerCase();
    if (existing || (page && project?.existPageName?.(name))) {
      conflicts.push(
        step.id +
          ' ' +
          name +
          ' 已存在' +
          (existing ? ' ID=' + existing.id : '')
      );
    } else if (names.has(key)) {
      conflicts.push(
        step.id + ' ' + name + ' 与 ' + names.get(key) + ' 重复创建'
      );
    }
    names.set(key, step.id);
  }
  if (conflicts.length)
    return (
      conflicts.join('，') +
      '。请重新规划，复用现有文件时使用 active 和真实 ID，修正 dependsOn、$ref 和主页引用；不要删除或改名绕过冲突。'
    );
}

export function destinations(project: ProjectModel, steps: PlanStep[] = []) {
  const pages = project.getPages().filter((p) => !p.layout);
  const routes = pages.map((p) => ({
    name: p.name,
    title: p.title,
    path: getPageRoutePath(p)
  }));
  for (const step of steps) {
    if (step.toolName !== 'createPage') continue;
    const page = step.parameters?.[0] as PageFile | undefined;
    if (
      page?.name &&
      typeof page.name === 'string' &&
      !page.dir &&
      !page.layout &&
      !routes.some((r) => r.name === page.name)
    ) {
      routes.push({
        name: page.name,
        title: page.title,
        path: '/page/' + getPageNamePath(page.name)
      });
    }
  }
  return routes;
}

// 只接受可静态核对的配置。不要在规划和权限检查期间执行模型生成的函数。
function authPath(value: unknown) {
  if (typeof value !== 'string') return;
  try {
    const fn = parseExpressionAt('(' + value + '\n)', 0, {
      ecmaVersion: 'latest'
    });
    if (
      fn.type !== 'FunctionExpression' &&
      fn.type !== 'ArrowFunctionExpression'
    )
      return;
    const body =
      fn.body.type === 'BlockStatement'
        ? fn.body.body.find((item) => item.type === 'ReturnStatement')?.argument
        : fn.body;
    if (body?.type !== 'ObjectExpression') return;
    let path: string | undefined;
    for (const prop of body.properties) {
      if (prop.type !== 'Property' || prop.computed) return;
      const key =
        prop.key.type === 'Identifier'
          ? prop.key.name
          : prop.key.type === 'Literal'
            ? prop.key.value
            : undefined;
      if (key === 'auth') {
        if (
          prop.value.type !== 'Literal' ||
          typeof prop.value.value !== 'string'
        )
          return;
        path = prop.value.value;
      }
      if (key === 'isAuth') return;
      if (
        key === 'whiteList' &&
        (prop.value.type !== 'ArrayExpression' ||
          prop.value.elements.some(
            (v) =>
              v?.type !== 'Literal' ||
              typeof v.value !== 'string' ||
              v.value === '/' ||
              !v.value
          ))
      )
        return;
    }
    return path;
  } catch {
    return;
  }
}

export function accessPlanIssue(
  steps: PlanStep[],
  message: string,
  project?: ProjectModel | null
) {
  for (const [index, step] of steps.entries()) {
    if (step.toolName !== 'setGlobalAccess') continue;
    if (
      !/(登录|登陆|鉴权|认证|权限|\b(?:auth|login|access|sso|sign[ -]?in)\b)/i.test(
        message
      ) ||
      /(?:无需|不需要|不要|禁止|免)(?:启用|设置)?(?:登录|登陆|鉴权|认证|权限)/.test(
        message
      )
    ) {
      return '未要求应用登录，不要调用 setGlobalAccess，保留项目原有权限。';
    }
    const auth = authPath(step.parameters?.[0]);
    if (auth?.startsWith('https://') && message.includes(auth)) continue;
    if (
      !project ||
      !auth?.startsWith('#/') ||
      !destinations(project, steps.slice(0, index)).some(
        (r) => '#' + r.path === auth
      )
    ) {
      return 'setGlobalAccess 前须先创建并实现应用登录页，调用 $access.login 后跳转。auth 使用该页实际地址如 "#/page/login"，禁止使用平台 /#/login 或全站白名单。';
    }
  }
}

// 只检查可执行的 DSL 片段，排除注释、字符串和界面上的示例文本。
export function hasCode(value: unknown, pattern: RegExp): boolean {
  if (!value || typeof value !== 'object') return false;
  const part = value as { type?: string; value?: unknown };
  if (
    (part.type === 'JSFunction' || part.type === 'JSExpression') &&
    typeof part.value === 'string'
  ) {
    try {
      const source = part.value;
      const tokens = Array.from(
        tokenizer(part.value, { ecmaVersion: 'latest' })
      );
      const code = tokens
        .map((t) =>
          t.type.label === 'name' ? source.slice(t.start, t.end) : t.type.label
        )
        .join(' ');
      return pattern.test(code);
    } catch {
      return false;
    }
  }
  return Object.values(value).some((v) => hasCode(v, pattern));
}

export function invalidLocaleWrite(methods: unknown) {
  return (
    hasCode(methods, /\$i18n \. locale \. value = /) &&
    !hasCode(methods, /\$i18n \. locale = /)
  );
}

/** 即使计划中存在登录页，也要在写入前确认已经保存了登录逻辑。 */
export async function verifyLogin(engine: Engine, value: unknown) {
  const project = engine.project.value;
  const path = authPath(value);
  if (path?.startsWith('https://')) return;
  const page = project
    ?.getPages()
    .find((p) => !p.layout && '#' + getPageRoutePath(p) === path);
  if (!project || !page) throw new Error('Access 未指向应用内可用的登录页');
  const saved = await engine.service.getFile(page.id, project.toDsl());
  if (
    saved?.id !== page.id ||
    !hasCode(
      [saved.methods, saved.lifeCycles, saved.nodes],
      /(?:^| )\$?access (?:\?)?\. login \(/i
    ) ||
    engine.project.value !== project
  ) {
    throw new Error('请先在登录页实现并保存 $access.login 登录流程');
  }
}
