import { describe, expect, it, vi } from 'vitest';
import type { ProjectSchema } from '@vtj/core';
import { ContextMode, MemoryService, Provider } from '@vtj/renderer';
import { createUniRoutes } from '../src';

function createProvider(homepage?: string) {
  const project: ProjectSchema = {
    id: 'shop',
    name: 'Shop',
    homepage,
    pages: [
      { id: 'intro', type: 'page', name: 'Intro', title: '介绍' },
      {
        id: 'account',
        type: 'page',
        name: 'Account',
        title: '账户',
        dir: true,
        children: [
          {
            id: 'orders',
            type: 'page',
            name: 'Orders',
            title: '订单',
            filePath: 'account/order-list',
            needLogin: true,
            style: { navigationBarTitleText: '订单列表' }
          }
        ]
      }
    ],
    blocks: [{ id: 'card', type: 'block', name: 'Card', title: '商品卡片' }]
  };
  const service = new MemoryService();
  const provider = new Provider({ service, project, mode: ContextMode.Design });
  return { provider, service };
}

describe('createUniRoutes', () => {
  it('展开嵌套页面并将首页映射到根路径', async () => {
    const { provider, service } = createProvider('orders');
    const orderDsl = {
      id: 'orders',
      name: 'Orders',
      nodes: [{ name: 'view', children: '订单' }]
    };
    await service.saveFile(orderDsl);
    const getDsl = vi.spyOn(provider, 'getDsl');
    const createRenderer = vi.spyOn(provider, 'createDslRenderer');

    const [home, intro, orders, ...rest] = await createUniRoutes(provider);

    expect(rest).toHaveLength(0);
    expect(home).toMatchObject({ id: 'orders', path: '/', home: true });
    expect(intro).toMatchObject({
      id: 'intro',
      path: '/pages/intro',
      home: false
    });
    expect(orders).toMatchObject({
      id: 'orders',
      path: '/pages/account/order-list',
      needLogin: true,
      style: { navigationBarTitleText: '订单列表' }
    });
    expect(getDsl).not.toHaveBeenCalled();

    const page = await home.loader?.();
    expect(page).toBe(createRenderer.mock.results[0].value.renderer);
    expect(createRenderer).toHaveBeenCalledExactlyOnceWith(orderDsl);
    expect(getDsl).toHaveBeenCalledExactlyOnceWith('orders');
  });

  it('自定义路由前缀使用文件 ID，并可包含区块预览路由', async () => {
    const { provider } = createProvider();
    const routes = await createUniRoutes(provider, true, '/preview');

    expect(routes.map(({ id, path }) => [id, path])).toEqual([
      ['intro', '/preview'],
      ['intro', '/preview/intro'],
      ['orders', '/preview/orders'],
      ['card', '/preview/card']
    ]);
    expect(routes[3].style).toEqual({ navigationStyle: 'custom' });
  });

  it('DSL 缺失时延迟加载返回空结果', async () => {
    const { provider } = createProvider('orders');
    const createRenderer = vi.spyOn(provider, 'createDslRenderer');
    const [home] = await createUniRoutes(provider);

    await expect(home.loader?.()).resolves.toBeNull();
    expect(createRenderer).not.toHaveBeenCalled();
  });
});
