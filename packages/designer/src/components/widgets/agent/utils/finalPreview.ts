import { delay } from '@vtj/utils';
import { getPageRoutePath } from '@vtj/core';
import type { EditorStepResult, VerificationResult } from '../types/agent';
import { auditRoutes, previewablePage, type RouteIssue } from './routeAudit';
import type { ProjectModel } from '@vtj/core';
import type { Engine } from '../../../../framework';
import { isVisible } from '../../../../managers/built-in/previewValidation';
import { executeTool } from './toolExecutor';
import { globalField, verification } from './verification';
import { hasPreviewContent, inViewport } from './styleVerification';

// 使用实际执行的工具和写入目标决定复验范围。局部补丁和独立区块已在
// 写入时核对，未引用该区块的首页不能证明其效果，也不应触发修复。
export function finalPreviewScope(
  project: ProjectModel,
  results: EditorStepResult[]
) {
  let page = false;
  const pages = project.getPages?.() || [];
  for (const result of results) {
    if (!result.done || result.error) continue;
    const tool = result.step.toolName || '';
    if (
      globalField(tool) ||
      [
        'setHomepage',
        'createPage',
        'updatePage',
        'movePage',
        'removePage',
        'setDeps',
        'removeDeps',
        'setUniConfig'
      ].includes(tool)
    )
      return 'application';
    if (result.step.type !== 'vue_code' || project.platform === 'uniapp')
      continue;
    for (const turn of result.turns) {
      const target = pages.find((p) => p.id === turn.dsl?.id);
      if (!target) continue;
      if (target.layout || target.id === project.homepage) return 'application';
      if (previewablePage(target)) page = true;
    }
  }
  return page ? 'pages' : undefined;
}

/** 只加载宿主提供的同源预览入口。路由就绪后仍需确认实际出现了可见内容。 */
export async function inspectApplication(
  path: string,
  homepage: string,
  signal?: AbortSignal,
  redirect?: string,
  responsive = false
) {
  const url = new URL(path, location.href);
  if (url.origin !== location.origin || !/^https?:$/.test(url.protocol))
    throw new Error('应用预览必须使用同源地址');
  if (signal?.aborted) throw new Error('Aborted');
  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.setAttribute('data-vtj-check', '');
  frame.inert = true;
  frame.style.cssText =
    'position:fixed;left:-20000px;top:0;width:1280px;height:800px;pointer-events:none';
  frame.src = url.href;
  document.body.appendChild(frame);
  try {
    let visibleSince = 0;
    let entered = false;
    let redirected = false;
    let ready = false;
    let waitingForPage = false;
    let mobile = false;
    let deadline = Date.now() + 20000;
    while (Date.now() < deadline) {
      if (signal?.aborted) throw new Error('Aborted');
      const doc = frame.contentDocument;
      // 应用级 Access 可能整页重定向，原文档的状态会随导航丢失。
      if (!doc) throw new Error('无法读取预览文档，请检查是否跳转到其他站点');
      if (doc.URL !== 'about:blank') {
        const current = new URL(doc.URL);
        if (current.pathname !== url.pathname) {
          throw new Error(
            /\/login(?:[/?#]|$)/i.test(current.pathname + current.hash)
              ? '应用跳转到登录页，请检查 Access 登录流程和首页权限'
              : '已离开应用预览入口，请检查路由重定向'
          );
        }
      }
      const state = doc.documentElement?.dataset;
      if (state?.vtjError) throw new Error(state.vtjError);
      const page = state?.vtjPage;
      if (page && homepage && page !== homepage) {
        if (!entered || !redirect) throw new Error('预览未进入指定首页');
        if (page !== redirect) throw new Error('启动页跳转目标错误');
        redirected = true;
      } else if (redirected && page === homepage) {
        throw new Error('启动页跳转后返回原页');
      }
      ready =
        !!page && (state.vtjMounted === undefined || state.vtjMounted === page);
      waitingForPage = !!page && !ready;
      const content = ready && doc.querySelector<HTMLElement>('[data-v-app]');
      const root =
        content &&
        (content.querySelector<HTMLElement>('[data-vtj-page-root]') || content);
      const visible =
        root &&
        [root, ...root.querySelectorAll<HTMLElement>('*')].some(
          (el) => hasPreviewContent(el) && isVisible(el) && inViewport(el)
        );
      if (redirect && !redirected) {
        if (ready && page === homepage) entered = true;
        await delay(200);
        continue;
      }
      if (!visible) visibleSince = 0;
      else if (!visibleSince) visibleSince = Date.now();
      else if (Date.now() - visibleSince >= 1000) {
        if (!responsive || mobile)
          return '已重新加载应用首页，路由就绪且检测到可见内容';
        // 同一独立预览切换宽度，不重复加载应用或改变用户画布。
        frame.style.width = '390px';
        frame.style.height = '844px';
        mobile = true;
        visibleSince = 0;
        deadline = Date.now() + 20000;
      }
      await delay(200);
    }
    if (entered && !redirected) throw new Error('启动页未按预期跳转');
    if (mobile && ready) throw new Error('390px 视口下应用页面没有可见内容');
    throw new Error(
      waitingForPage
        ? '内容页未挂载，请检查布局 RouterView'
        : ready
          ? '应用页面没有可见内容'
          : '应用预览加载超时或首页未就绪'
    );
  } finally {
    frame.remove();
  }
}

export async function finalPreview(
  engine: Engine,
  getPreviewPath?: (project: ProjectModel) => string | undefined,
  signal?: AbortSignal,
  results: EditorStepResult[] = [],
  scope: 'application' | 'pages' = 'application'
): Promise<VerificationResult & { issues?: RouteIssue[] }> {
  const start = Date.now();
  const project = engine.project.value;
  try {
    if (!project) throw new Error('项目未就绪');
    const path = getPreviewPath?.(project);
    const audit =
      results.some((r) => r.turns.some((t) => t.dsl?.id)) &&
      project.platform !== 'uniapp' &&
      project.getPages().length
        ? await auditRoutes(engine, results, signal, scope === 'application')
        : undefined;
    if (audit?.issues.length)
      return {
        ...verification(
          'preview',
          Date.now() - start,
          undefined,
          audit.issues.map((issue) => issue.message).join('，')
        ),
        issues: audit.issues
      };
    if (path) {
      const responsive =
        project.platform === 'web' &&
        results.some(
          (result) =>
            result.done &&
            !result.error &&
            result.turns.some((turn) =>
              /@media\b[^{}]*\bwidth\b/i.test(turn.dsl?.css || '')
            )
        );
      const home =
        project.homepage || project.getPages().find((p) => !p.layout)?.id || '';
      const targets =
        scope === 'application' ? [{ id: home, url: path, label: '首页' }] : [];
      for (const page of audit?.pages || []) {
        if (scope === 'application' && page.id === home) continue;
        const route = getPageRoutePath(page);
        targets.push({
          id: page.id,
          url: path.split('#')[0] + '#' + route,
          label: route
        });
      }
      if (!targets.length) throw new Error('未取得待验收页面');
      for (const target of targets) {
        if (project !== engine.project.value)
          throw new Error('预览期间项目已切换');
        try {
          const redirect = audit?.redirects.get(target.id);
          await inspectApplication(
            target.url,
            target.id,
            signal,
            redirect,
            responsive
          );
          if (redirect) target.label += '（已验证启动跳转）';
        } catch (error) {
          const message = target.label + ' ' + (error as Error).message;
          return {
            ...verification('preview', Date.now() - start, undefined, message),
            issues:
              audit?.written.has(target.id) &&
              /组件渲染失败|没有可见内容|页面组件未加载|启动页跳转目标错误|启动页未按预期跳转/.test(
                message
              )
                ? [{ message, fileId: target.id }]
                : undefined
          };
        }
      }
      const evidence =
        '已独立加载并检查路由和可见内容' +
        (responsive ? '（1280px、390px）' : '') +
        '：' +
        targets.map((t) => t.label).join('、');
      if (project !== engine.project.value)
        throw new Error('预览期间项目已切换');
      return {
        ...verification('preview', Date.now() - start, evidence),
        runtimePassed: true
      };
    }
    // 未提供独立预览入口的宿主或纯区块任务，重新检查本次画布渲染。
    const check = await executeTool(engine, 'refresh', [], 30000, signal, {
      id: 'final_preview',
      type: 'tool_call',
      toolName: 'refresh',
      description: '复验当前画布'
    });
    if (check.verification?.passed === false) return check.verification;
    // 条件根节点未展开时，保留运行时证据，不能升级为可见预览通过。
    if (check.verification?.previewDeferred) return check.verification;
    if (check.verification?.stage !== 'preview')
      throw new Error('未取得最终预览内容');
    return check.verification;
  } catch (error) {
    return verification(
      'preview',
      Date.now() - start,
      undefined,
      (error as Error).message || '应用预览失败'
    );
  }
}
