import { createRouterMatcher, START_LOCATION } from 'vue-router';
import { flattenPages, getPageRoutePath, type PageFile } from '@vtj/core';
import { hasCode, invalidLocaleWrite } from './application';
import { sameJson } from './directTool';
import type { Engine } from '../../../../framework';
import type { EditorStepResult, PlanStep } from '../types/agent';

export interface RouteIssue {
  message: string;
  fileId?: string;
  homepage?: string;
}

export function menuPaths(dsl: unknown) {
  const paths = new Set<string>();
  const add = (raw: string) => {
    const path = raw.replace(/^#/, '').split(/[?#]/)[0];
    if (/^\/(?!\/)/.test(path) && !/[\$`{}]/.test(path)) paths.add(path);
  };
  // 文件、接口等业务对象也有 path 和 index。仅从导航绑定、菜单数据
  // 或显式路由调用提取地址，不能据普通字段产生自动修复计划。
  function visit(item: unknown, key = '', binding = '', menu = false) {
    const routeField = (name: string, parent: string) =>
      (menu && /^(path|to|route|index)$/.test(name)) ||
      (name === 'to' && (!parent || parent === 'props'));
    if (typeof item === 'string') {
      if (routeField(key, binding) || (key === 'href' && item.startsWith('#/')))
        add(item);
      // 绑定的菜单数组、计算属性和事件在 DSL 中保存为表达式或函数。
      if (key !== 'value') return;
      if (
        (menu || binding === 'to') &&
        /^(path|to|route|index)$/.test(binding) &&
        /^['"`].+['"`]$/.test(item)
      )
        add(item.slice(1, -1));
      const jump =
        /(?:\brouter|\b__router)\s*\.\s*(?:replace|push)\s*\(\s*(?:\{\s*['"]?path['"]?\s*:\s*)?['"`](#?\/[^'"`\s]*)['"`](?!\s*\+)/g;
      if (
        item.includes('router') &&
        hasCode(
          { type: 'JSExpression', value: item },
          /(?:\$router|__router|router) \. (?:push|replace) \(/
        )
      ) {
        for (const match of item.matchAll(jump)) add(match[1]);
      }
      if (menu) {
        const path =
          /\b(?:path|to|route|index)['"]?\s*:\s*['"`](#?\/[^'"`\s]*)['"`](?!\s*\+)/g;
        for (const match of item.matchAll(path)) add(match[1]);
      }
    } else if (item && typeof item === 'object') {
      for (const [name, value] of Object.entries(item)) {
        const nav =
          /^(?:(?:menu|nav|navigation|tab|link)(?:s|List|Items|Data)?|routes)$/i.test(
            name
          ) ||
          (name === 'props' &&
            'name' in item &&
            /(?:MenuItem|RouterLink|TabBarItem)$/i.test(String(item.name)));
        visit(value, name, key, menu || nav);
      }
    }
  }
  visit(dsl);
  return [...paths];
}

export function previewablePage(page: PageFile) {
  return !page.layout && !page.hidden && !getPageRoutePath(page).includes(':');
}

export function matchRoutes(pages: PageFile[]) {
  const router = createRouterMatcher(
    pages
      .filter((p) => !p.layout)
      .map((page) => ({
        path: getPageRoutePath(page),
        name: page.id,
        ...(page.routePath || page.filePath
          ? { alias: '/page/' + page.id }
          : {}),
        component: {}
      })),
    {}
  );
  return (path: string) =>
    path === '/' ? '/' : router.resolve({ path }, START_LOCATION).name;
}

/** 单文件编辑不启动全站复验，但仍需拦截本次新引入的失效导航。 */
export function newRouteIssue(
  before: unknown,
  after: unknown,
  pages: PageFile[]
) {
  if (!pages.length) return;
  const existing = new Set(menuPaths(before));
  const added = menuPaths(after).filter((path) => !existing.has(path));
  if (!added.length) return;
  const matches = matchRoutes(pages);
  const missing = added.filter((path) => !matches(path));
  if (missing.length) return '新增导航路由不存在 ' + missing.join('、');
}

export async function auditRoutes(
  engine: Engine,
  results: EditorStepResult[],
  signal?: AbortSignal,
  application = true
) {
  const project = engine.project.value!;
  const pages = project.getPages();
  const issues: RouteIssue[] = [];
  const versions = new Map<string, Record<string, unknown>>();
  const fullPages = new Set<string>();
  for (const result of results) {
    for (const turn of result.turns) {
      if (!turn.dsl?.id || result.error || !result.done) continue;
      if (
        result.step?.type === 'vue_code' &&
        pages.some((p) => p.id === turn.dsl?.id)
      )
        fullPages.add(turn.dsl.id);
      versions.set(turn.dsl.id, turn.dsl);
    }
  }
  const written = application ? new Set(versions.keys()) : fullPages;
  const home = pages.find((page) => page.id === project.homepage);
  if (application && (home?.layout || (project.homepage && !home))) {
    const child = (home ? flattenPages(home.children) : pages).find(
      previewablePage
    );
    issues.push({
      message: '首页没有指向可展示的内容页',
      homepage:
        child &&
        written.has(child.id) &&
        (written.has(project.homepage) ||
          results.some((r) => r.step.toolName === 'setHomepage'))
          ? child.id
          : undefined
    });
  }
  const matches = matchRoutes(pages);
  const redirects = new Map<string, string>();
  const schema = project.toDsl();
  const menus: { id: string; paths: string[] }[] = [];
  const targets = pages.filter((p) => written.has(p.id) && previewablePage(p));
  for (const id of written) {
    if (signal?.aborted || engine.project.value !== project)
      throw new Error('预览已取消或项目已切换');
    const file = project.getFile(id);
    if (!file) throw new Error('验收文件已不存在，停止自动修复');
    const dsl = await engine.service.getFile(id, schema);
    if (dsl?.id !== id) throw new Error('无法读回菜单所属文件 ' + file.name);
    const previous = versions.get(id)!;
    const saved = dsl as unknown as Record<string, unknown>;
    if (
      [
        'nodes',
        'methods',
        'computed',
        'refs',
        'state',
        'lifeCycles',
        'reactives'
      ].some(
        (key) =>
          previous[key] !== undefined && !sameJson(previous[key], saved[key])
      )
    ) {
      throw new Error(file.name + ' 在写入后已更改，停止自动修复以保留新修改');
    }
    const paths = menuPaths(dsl);
    // 只为有定时跳转且目标唯一的启动页追加实测，不将普通页面的可选导航当作自动跳转。
    if (
      /splash|启动页/i.test(file.name + ' ' + (file.title || '')) &&
      hasCode(dsl.lifeCycles, /\bsetTimeout \(/) &&
      hasCode(
        [dsl.lifeCycles, dsl.methods],
        /(?:\$router|__router|router) \. (?:push|replace) \(/
      )
    ) {
      const paths = menuPaths([dsl.lifeCycles, dsl.methods]);
      const target = paths.length === 1 && matches(paths[0]);
      if (typeof target === 'string' && target !== '/' && target !== id)
        redirects.set(id, target);
    }
    if (project.i18n?.messages?.length && invalidLocaleWrite(dsl.methods)) {
      issues.push({
        fileId: id,
        message:
          '语言切换写入了已经解包的 $i18n.locale.value。仅将该赋值改为 this.$i18n.locale = lang（沿用原参数名），保留 Store 更新与所有词条和菜单。'
      });
    }
    if (
      home?.layout &&
      id === home.id &&
      home.children?.length &&
      !/router-?view/i.test(JSON.stringify(dsl.nodes))
    ) {
      issues.push({
        fileId: id,
        message: '布局缺少 RouterView，须保留导航并挂载业务子页面'
      });
    }
    if (/sidebar|sidemenu|navigation|navmenu/i.test(file.name) && paths.length)
      menus.push({ id, paths });
    const missing = paths.filter((path) => !matches(path));
    if (missing.length)
      issues.push({
        message: file.name + ' 菜单路由不存在 ' + missing.join('、'),
        fileId: id
      });
  }
  // 仅对能唯一定位的主菜单检查遗漏，避免把详情页、登录页或旧页面强行加入菜单。
  if (
    application &&
    menus.length === 1 &&
    targets.length > 1 &&
    !project.globals?.access
  ) {
    const [menu] = menus;
    const linked = new Set(menu.paths.map(matches));
    const absent = targets.filter(
      (p) =>
        !linked.has(p.id) &&
        !(linked.has('/') && p.id === project.homepage) &&
        !/login|detail|redirect|error|404|sign(in|up)/i.test(p.name)
    );
    if (absent.length) {
      const message =
        '菜单缺少入口 ' + absent.map((p) => getPageRoutePath(p)).join('、');
      const issue = issues.find((i) => i.fileId === menu.id);
      if (issue) issue.message += '，' + message;
      else issues.push({ message, fileId: menu.id });
    }
  }
  return { issues, written, pages: targets, redirects };
}

/** 按定位结果生成最小追加计划。没有可靠目标或需要改变权限时，保留失败。 */
export function repairSteps(
  issues: RouteIssue[],
  steps: PlanStep[]
): PlanStep[] {
  if (
    steps.some((step) => step.id.startsWith('final_fix_')) ||
    issues.some((issue) => !issue.fileId && !issue.homepage) ||
    issues.length > 5
  )
    return [];
  const fixes: PlanStep[] = [];
  for (const issue of issues) {
    if (issue.homepage) {
      fixes.push({
        id: 'final_fix_home',
        type: 'tool_call',
        toolName: 'setHomepage',
        parameters: [issue.homepage],
        description: '修复首页，进入布局下的实际内容页'
      });
    } else if (issue.fileId) {
      const id = 'final_fix_' + fixes.length;
      if (fixes.some((s) => s.target === issue.fileId)) continue;
      fixes.push(
        {
          id: id + '_open',
          type: 'tool_call',
          toolName: 'active',
          parameters: [issue.fileId],
          description: '打开最终验收定位的文件'
        },
        {
          id,
          type: 'diff',
          target: issue.fileId,
          dependsOn: [id + '_open'],
          description:
            '根据最终验收诊断修复当前文件。保留业务功能、有效菜单和权限。菜单须使用真实业务页路由，纠正失效链接，不得清空导航。诊断数据：' +
            JSON.stringify(
              issues
                .filter((i) => i.fileId === issue.fileId)
                .map((i) => i.message.slice(0, 500))
            )
        }
      );
    }
  }
  return fixes;
}
