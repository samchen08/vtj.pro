import { describe, expect, it, vi } from 'vitest';
import type { PageFile, ProjectModel } from '@vtj/core';
import type { Engine } from '../../src/framework';
import type {
  PlanStep,
  EditorStepResult
} from '../../src/components/widgets/agent/types/agent';
import {
  accessPlanIssue,
  destinations,
  verifyLogin
} from '../../src/components/widgets/agent/utils/application';
import {
  auditRoutes,
  menuPaths,
  matchRoutes,
  newRouteIssue,
  repairSteps
} from '../../src/components/widgets/agent/utils/routeAudit';

const login = {
  name: 'Login',
  id: 'login',
  routePath: '/page/login'
} as PageFile;
const project = { getPages: () => [login], toDsl: () => ({}) } as ProjectModel;
const access = (value: string): PlanStep => ({
  type: 'tool_call',
  id: 'auth',
  description: '配置权限',
  toolName: 'setGlobalAccess',
  parameters: [value]
});
const valid = 'app => ({auth:"#/page/login"})';

describe('登录与权限一致性', () => {
  it('不因全局配置要求自动开启登录，也不接受默认平台登录、未知路由和全站白名单', () => {
    expect(accessPlanIssue([access(valid)], '全局配置演示', project)).toContain(
      '未要求'
    );
    expect(accessPlanIssue([access(valid)], '无需登录', project)).toBeTruthy();
    for (const value of [
      'app=>({authKey:"Authorization"})',
      'app=>({auth:"/#/login"})',
      'app=>({auth:"#/page/missing"})',
      'app=>({auth:"#/page/login",whiteList:["/"]})'
    ]) {
      expect(accessPlanIssue([access(value)], '开启登录', project)).toContain(
        '登录页'
      );
    }
    expect(
      accessPlanIssue([access(valid)], '需要登录', project)
    ).toBeUndefined();
  });
  it('新建页面使用真实的默认路由，先有登录页再启用权限', () => {
    const empty = { getPages: () => [] } as unknown as ProjectModel;
    const create: PlanStep = {
      ...access(''),
      toolName: 'createPage',
      parameters: [{ name: 'Login' }]
    };
    expect(destinations(empty, [create])[0].path).toBe('/page/login');
    expect(
      accessPlanIssue([create, access(valid)], '需要登录', empty)
    ).toBeUndefined();
    expect(
      accessPlanIssue([access(valid), create], '需要登录', empty)
    ).toBeTruthy();
  });
  it('写入前读回登录页，无登录逻辑时阻止执行', async () => {
    const getFile = vi
      .fn()
      .mockResolvedValueOnce({ id: 'login' })
      .mockResolvedValueOnce({
        id: 'login',
        methods: {
          submit: {
            type: 'JSFunction',
            value: 'function(){ this.$access.login(res) }'
          }
        }
      });
    const engine = {
      project: { value: project },
      service: { getFile }
    } as unknown as Engine;
    await expect(verifyLogin(engine, valid)).rejects.toThrow('登录流程');
    await expect(verifyLogin(engine, valid)).resolves.toBeUndefined();
  });
});

describe('菜单与首页', () => {
  const pages = [
    { id: 'd', name: 'Dashboard', routePath: '/page/dashboard' },
    { id: 'u', name: 'Users', routePath: '/page/users' }
  ] as PageFile[];
  it('局部编辑仅拦截新增的失效导航，保留已有问题和动态路由', () => {
    const link = (to: string) => ({ name: 'RouterLink', props: { to } });
    const original = [link('/historical')];
    expect(
      newRouteIssue(original, [...original, link('/page/users')], pages)
    ).toBeUndefined();
    expect(
      newRouteIssue(original, [...original, link('/unknown')], pages)
    ).toBe('新增导航路由不存在 /unknown');
    expect(
      newRouteIssue(
        original,
        [{ value: "this.$router.push('/page/' + id)" }],
        pages
      )
    ).toBeUndefined();
  });
  it('匹配别名、动态参数、查询串和菜单函数，跳过外链、动态表达式及 API URL', () => {
    const matches = matchRoutes([
      ...pages,
      { id: 'p', routePath: '/product/:id' } as PageFile
    ]);
    expect(matches('/page/d')).toBe('d');
    expect(matches('/product/1')).toBe('p');
    expect(
      menuPaths({
        to: '/page/d?q=1',
        href: '#/page/users',
        url: '/api/news',
        value:
          "function(){this.$router.push('/product/1');return [{path:'/page/users'},{path:'https://example.org'}]}"
      })
    ).toEqual(['/page/d', '/page/users', '/product/1']);
  });

  it('业务路径不能产生路由修复计划，明确的路由跳转和菜单项仍检查', async () => {
    const dsl = {
      id: 'files',
      refs: {
        file: {
          type: 'JSExpression',
          value: "({path:'/uploads/manual.pdf', index:'/docs'})"
        }
      },
      state: { file: { path: '/api/download', to: '/tmp', route: '/stored' } },
      methods: {
        help: {
          value:
            "function(){ /* this.$router.push('/comment') */ return \"router.push('/example')\" }"
        }
      },
      nodes: [{ name: 'Image', props: { path: '/images/a.png' } }]
    };
    const app = {
      homepage: 'd',
      getPages: () => pages,
      getFile: () => ({ id: 'files', name: 'FileList' }),
      toDsl: () => ({})
    };
    const audit = await auditRoutes(
      {
        project: { value: app },
        service: { getFile: async () => dsl }
      } as unknown as Engine,
      [{ done: true, turns: [{ dsl }] }] as EditorStepResult[]
    );
    expect(audit.issues).toEqual([]);
    expect(repairSteps(audit.issues, [])).toEqual([]);
    expect(
      menuPaths({
        ...dsl,
        nodes: [{ name: 'RouterLink', props: { to: '/orders' } }],
        state: { menuItems: [{ path: '/users' }] },
        methods: {
          open: {
            value: "function(){ this.$router.push({path: '/settings'}); }"
          }
        }
      }).sort()
    ).toEqual(['/orders', '/settings', '/users']);
  });
  it('复现上轮布局首页和侧栏三条错误路由，仅追加一次有目标的修复', async () => {
    const layout = { id: 'l', layout: true, children: pages };
    const app = {
      homepage: 'l',
      getPages: () => [layout, ...pages],
      getFile: (id: string) => ({ id, name: id === 's' ? 'AppSidebar' : id }),
      toDsl: () => ({})
    };
    const service = {
      getFile: async (id: string) => ({
        id,
        nodes: [{ name: 'RouterView' }],
        computed: {
          menu: {
            value:
              id === 's'
                ? "function(){return [{path:'/page/dashboard'},{path:'/page/table-demo'},{path:'/page/chart-demo'},{path:'/page/user-list'}]}"
                : ''
          }
        }
      })
    };
    const results = ['s', 'd', 'u', 'l'].map((id) => ({
      done: true,
      turns: [{ dsl: { id } }]
    })) as EditorStepResult[];
    const { issues } = await auditRoutes(
      { project: { value: app }, service } as unknown as Engine,
      results
    );
    expect(issues[0].homepage).toBe('d');
    expect(issues[1].fileId).toBe('s');
    for (const path of ['table-demo', 'chart-demo', 'user-list', '/page/users'])
      expect(issues[1].message).toContain(path);
    const fixes = repairSteps(issues, []);
    expect(fixes.map((s) => s.toolName || s.type)).toEqual([
      'setHomepage',
      'active',
      'diff'
    ]);
    expect(fixes[2].target).toBe('s');
    expect(repairSteps(issues, fixes)).toEqual([]);
    expect(repairSteps([{ message: '守卫拦截' }], [])).toEqual([]);
  });
});

it('只识别实际的全局语言赋值错误，避免把示例、局部 ref 或注释判成错误', async () => {
  const { invalidLocaleWrite } =
    await import('../../src/components/widgets/agent/utils/application');
  const code = (value: string) => ({
    switchLang: { type: 'JSFunction', value }
  });
  expect(
    invalidLocaleWrite(code('(lang)=>{ this.$i18n.locale.value = lang; }'))
  ).toBe(true);
  expect(
    invalidLocaleWrite(code('(lang)=>{ this.$i18n.locale = lang; }'))
  ).toBe(false);
  expect(
    invalidLocaleWrite(
      code(
        '(lang)=>{ locale.value=lang; /* this.$i18n.locale.value = lang */ }'
      )
    )
  ).toBe(false);
  expect(
    invalidLocaleWrite(code('()=> "this.$i18n.locale.value = lang"'))
  ).toBe(false);
});

it('验收能定位语言切换的目标文件，快照过期时不覆盖用户改动', async () => {
  const methods = {
    changeLang: {
      type: 'JSFunction',
      value: '(lang) => {this.$i18n.locale.value = lang}'
    }
  };
  const dsl = { id: 'appheader', methods };
  const engine = {
    project: {
      value: {
        homepage: 'home',
        getPages: () => [{ id: 'home', name: 'Home' }],
        toDsl: () => ({}),
        getFile: () => ({ name: 'AppHeader' }),
        i18n: { messages: [{ key: 'home' }] }
      }
    },
    service: { getFile: async () => dsl }
  } as unknown as Engine;
  const results = [
    { done: true, turns: [{ dsl: { ...dsl } }] }
  ] as EditorStepResult[];
  const { issues } = await auditRoutes(engine, results);
  expect(issues[0].fileId).toBe('appheader');
  expect(issues[0].message).toContain('语言切换');
  dsl.methods = {
    changeLang: {
      type: 'JSFunction',
      value: '(lang) => {this.$i18n.locale = lang}'
    }
  };
  await expect(auditRoutes(engine, results)).rejects.toThrow('保留新修改');
});

it('检查启动页和导航的真实跳转，修正路径后识别需要等待的定时跳转', async () => {
  const pages = [
    { name: 'Splash', id: 's', routePath: '/page/splash' },
    { name: 'Home', id: 'h', routePath: '/page/home' },
    { name: 'Schedule', id: 't', routePath: '/page/schedule' }
  ];
  const project = {
    homepage: 's',
    getPages: () => pages,
    toDsl: () => ({}),
    getFile: (id: string) =>
      pages.find((p) => p.id === id) || { name: 'MainTabBar', id }
  };
  const splash = {
    id: 's',
    lifeCycles: {
      onMounted: {
        type: 'JSFunction',
        value: '()=>setTimeout(()=>this.goHome(),3000)'
      }
    },
    methods: {
      goHome: {
        type: 'JSFunction',
        value: "()=>__router.replace('/page/index')"
      }
    }
  };
  const tab = { id: 'b', refs: { tabs: [{ path: '/page/tour' }] } };
  const engine = {
    project: { value: project },
    service: { getFile: async (id: string) => (id === 's' ? splash : tab) }
  } as unknown as Engine;
  const results = ['s', 'b'].map((id) => ({
    done: true,
    turns: [{ dsl: { id } }]
  })) as EditorStepResult[];
  const { issues } = await auditRoutes(engine, results);
  expect(issues.map((i) => i.message).join(' ')).toMatch(
    /page\/index.*page\/tour/
  );
  splash.methods.goHome.value = "()=>this.$router.replace('/page/home')";
  tab.refs.tabs[0].path = '/page/schedule';
  const audit = await auditRoutes(engine, results);
  expect(audit.issues).toEqual([]);
  expect(audit.redirects.get('s')).toBe('h');
});
