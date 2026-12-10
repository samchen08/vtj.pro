import { afterEach, describe, expect, it, vi } from 'vitest';
import * as Vue from 'vue';
import type { JSFunction } from '@vtj/core';
import { createUniAppComponent, injectUniRoutes, setupUniApp } from '../src';

type InjectedRoute = {
  path: string;
  alias: string;
  meta: Record<string, unknown>;
  component: Vue.Component;
};

const apps: Vue.App[] = [];
afterEach(() => apps.splice(0).forEach((app) => app.unmount()));

function mount(app: Vue.App) {
  const host = document.createElement('div');
  app.mount(host);
  apps.push(app);
  return host;
}

const PageShell = Vue.defineComponent({
  setup(_, { slots }) {
    return () => Vue.h('main', slots.page?.());
  }
});

describe('setupUniApp', () => {
  it('注入 H5 运行时和页面配置，并将查询参数传入异步页面', async () => {
    const scope: { document: Document; __uniRoutes?: InjectedRoute[] } = {
      document: document.implementation.createHTMLDocument('UniApp')
    };
    const root = Vue.defineComponent(
      () => () => Vue.h(scope.__uniRoutes![0].component)
    );
    const orderPage = Vue.defineComponent({
      props: { orderId: String },
      setup: (props) => () => Vue.h('p', `订单 ${props.orderId}`)
    });
    const loader = vi.fn(async () => orderPage as Vue.DefineComponent);
    const view = Vue.defineComponent(() => () => Vue.h('div'));
    const uni = { showModal: vi.fn() };
    const UniH5 = {
      uni,
      View: view,
      plugin: vi.fn(),
      setupApp: vi.fn((component: Vue.Component) => component),
      getApp: () => ({ $route: { query: { orderId: '42' } } }),
      setupPage: vi.fn((component: Vue.Component) => component),
      PageComponent: PageShell
    };
    const app = setupUniApp({
      Vue,
      App: root,
      UniH5,
      window: scope,
      css: '.order { color: red; }',
      manifestJson: {
        appid: 'orders-app',
        h5: { router: { mode: 'history', base: '/shop/' } }
      },
      pagesJson: {
        tabBar: { list: [{ pagePath: 'pages/orders', text: '订单' }] }
      },
      routes: [
        {
          id: 'orders',
          path: '/',
          home: true,
          loader,
          needLogin: true,
          style: {
            navigationBarTextStyle: 'white',
            navigationBarTitleText: '订单',
            enablePullDownRefresh: true
          },
          meta: { layout: 'mobile' }
        }
      ],
      enhance: {
        type: 'JSFunction',
        value:
          "(app) => { app.config.globalProperties.$appLabel = '订单应用'; }"
      }
    });

    expect(UniH5.setupApp).toHaveBeenCalledExactlyOnceWith(root);
    expect(UniH5.plugin).toHaveBeenCalledExactlyOnceWith(app);
    expect(app.component('View')).toBe(view);
    expect(app.config.globalProperties.$appLabel).toBe('订单应用');
    expect(scope).toMatchObject({
      uni,
      wx: uni,
      __uniLayout: {},
      __UNI_FEATURE_PULL_DOWN_REFRESH__: true,
      __UNI_FEATURE_TABBAR__: true,
      __UNI_FEATURE_ROUTER_MODE__: 'history',
      __uniConfig: {
        appId: 'orders-app',
        router: { mode: 'history', routerBase: '/shop/' }
      }
    });
    expect(scope.document.getElementById('orders-app')?.textContent).toBe(
      '.order { color: red; }'
    );
    expect(scope.__uniRoutes?.[0]).toMatchObject({
      path: '/',
      alias: '/',
      meta: {
        route: 'pages/orders',
        isTabBar: true,
        tabBarIndex: 0,
        isEntry: true,
        isQuit: true,
        navigationBar: { titleColor: '#ffffff', titleText: '订单' },
        layout: 'mobile'
      }
    });
    expect(loader).not.toHaveBeenCalled();

    const host = mount(app);

    await vi.waitFor(() => expect(host.textContent).toBe('订单 42'));
    expect(loader).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ id: 'orders', needLogin: true })
    );
    expect(UniH5.setupPage).toHaveBeenCalledExactlyOnceWith(orderPage);
  });

  it('缺少 H5 运行时时直接挂载 Vue 应用', () => {
    const root = Vue.defineComponent(() => () => Vue.h('p', 'Vue 预览'));
    const scope = {};

    const host = mount(
      setupUniApp({ Vue, App: root, UniH5: undefined, window: scope })
    );

    expect(host.textContent).toBe('Vue 预览');
    expect(scope).toEqual({});
  });
});

describe('injectUniRoutes', () => {
  it('支持静态页面，并用路由顺序补齐入口和退出标记', async () => {
    const scope: { __uniRoutes?: InjectedRoute[] } = {};
    const component = Vue.defineComponent({
      render: () => Vue.h('p', '静态帮助页')
    }) as Vue.DefineComponent;
    const setupPage = vi.fn((page: Vue.Component) => page);
    injectUniRoutes(
      Vue,
      { PageComponent: PageShell, getApp: () => undefined, setupPage },
      [
        { id: 'help', path: '/pages/help', component },
        { id: 'settings', path: '/pages/settings', component }
      ],
      { tabBar: { list: [{ pagePath: '/pages/settings' }] } },
      scope
    );
    const [help, settings] = scope.__uniRoutes!;

    expect(help.meta).toMatchObject({
      isTabBar: false,
      tabBarIndex: -1,
      isEntry: true,
      isQuit: true,
      route: '/pages/help'
    });
    expect(settings.meta).toMatchObject({
      isTabBar: true,
      tabBarIndex: 0,
      isEntry: false,
      isQuit: false,
      route: '/pages/settings'
    });
    const host = mount(Vue.createApp(help.component));
    await vi.waitFor(() => expect(host.textContent).toBe('静态帮助页'));
    expect(setupPage).toHaveBeenCalledExactlyOnceWith(component);
  });
});

describe('createUniAppComponent', () => {
  it('只把已配置的应用生命周期交给解析器', () => {
    const onLaunch: JSFunction = { type: 'JSFunction', value: '() => "启动"' };
    const onShow: JSFunction = { type: 'JSFunction', value: '() => "显示"' };
    const launch = vi.fn();
    const show = vi.fn();
    const parser = vi
      .fn()
      .mockReturnValueOnce(launch)
      .mockReturnValueOnce(show);

    const component = createUniAppComponent(
      {
        onLaunch,
        onShow,
        onHide: undefined,
        css: '.page {}',
        enhance: onLaunch
      },
      parser
    );

    expect(parser.mock.calls).toEqual([[onLaunch], [onShow]]);
    expect(component).toEqual({ onLaunch: launch, onShow: show });
  });
});
