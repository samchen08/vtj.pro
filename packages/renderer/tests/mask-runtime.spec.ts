import { expect, it, vi } from 'vitest';
import { createApp, defineComponent, h, nextTick } from 'vue';
import { createMemoryHistory, createRouter } from 'vue-router';
import type { ProjectSchema } from '@vtj/core';
import {
  Access,
  ACCESS_KEY,
  ContextMode,
  HOMEPAGE_ROUTE_NAME,
  MemoryService,
  PAGE_ROUTE_NAME,
  Provider,
  providerKey,
  useMask
} from '../src';

it('useMask 跟随实际路由切换页面布局，并按权限过滤菜单', async () => {
  const project: ProjectSchema = {
    id: 'mask-runtime',
    name: 'MaskRuntime',
    homepage: 'home',
    config: { title: '工作台', logo: '/brand.svg', themeSwitchable: true },
    pages: [
      {
        id: 'home',
        name: 'Home',
        title: '首页',
        type: 'page',
        mask: true,
        pure: true
      },
      {
        id: 'reports',
        name: 'Reports',
        title: '报表',
        type: 'page',
        dir: true,
        children: [
          {
            id: 'orders',
            name: 'Orders',
            title: '订单',
            type: 'page',
            mask: true
          },
          {
            id: 'internal',
            name: 'Internal',
            title: '内部报表',
            type: 'page',
            mask: false
          }
        ]
      }
    ]
  };
  const provider = new Provider({
    service: new MemoryService(),
    project,
    mode: ContextMode.Design
  });
  const access = new Access({});
  vi.spyOn(access, 'can').mockImplementation(
    (code) => code === 'home' || code === 'orders'
  );
  const component = defineComponent({ render: () => null });
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      {
        path: '/',
        name: HOMEPAGE_ROUTE_NAME,
        component,
        meta: { pure: false }
      },
      { path: '/page/:id', name: PAGE_ROUTE_NAME, component },
      {
        path: '/internal',
        name: 'static',
        component,
        meta: { __vtj__: 'internal', pure: true }
      },
      { path: '/standalone', name: 'custom', component, meta: { mask: true } }
    ]
  });
  await router.push('/');
  let mask!: ReturnType<typeof useMask>;
  let allMenus!: ReturnType<typeof useMask>['menus'];
  const app = createApp({
    setup() {
      mask = useMask({ menuPathPrefix: '/workspace', pageRouteName: 'views' });
      allMenus = useMask({ disableMenusFilter: true }).menus;
      return () => h('div');
    }
  });
  app.use(router);
  app.provide(providerKey, provider);
  app.provide(ACCESS_KEY, access);
  app.mount(document.createElement('div'));

  try {
    expect(mask).toMatchObject({
      title: '工作台',
      logo: '/brand.svg',
      themeSwitchable: true
    });
    expect(mask.menus).toMatchObject([
      { id: 'home', url: '/workspace/views/home' },
      {
        id: 'reports',
        children: [{ id: 'orders', url: '/workspace/views/orders' }]
      }
    ]);
    expect(allMenus[1].children?.map((item) => item.id)).toEqual([
      'orders',
      'internal'
    ]);
    expect([mask.disabled.value, mask.pure.value]).toEqual([false, false]);

    await router.push('/page/home');
    await nextTick();
    expect([mask.disabled.value, mask.pure.value]).toEqual([false, true]);

    await router.push('/internal');
    await nextTick();
    expect([mask.disabled.value, mask.pure.value]).toEqual([true, true]);

    await router.push('/standalone');
    await nextTick();
    expect([mask.disabled.value, mask.pure.value]).toEqual([false, false]);
  } finally {
    app.unmount();
  }
});
