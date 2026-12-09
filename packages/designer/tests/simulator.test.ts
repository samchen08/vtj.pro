import { afterEach, describe, expect, it, vi } from 'vitest';
import * as Vue from 'vue';
import {
  BlockModel,
  ProjectModel,
  type Dependencie,
  type Material,
  type PlatformType
} from '@vtj/core';
import { Access, ContextMode, MemoryService, Provider } from '@vtj/renderer';
import { Assets } from '../src/framework/assets';
import type { Engine } from '../src/framework/engine';
import { Report } from '../src/framework/report';
import { Simulator } from '../src/framework/simulator';

vi.mock('../src/components', () => ({ SlotsPicker: { render: () => null } }));

const cleanups: (() => void)[] = [];
afterEach(() => {
  cleanups.splice(0).forEach((cleanup) => cleanup());
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function createSimulator(platform: PlatformType = 'web') {
  const frame = document.createElement('iframe');
  document.body.append(frame);
  const frameWindow = frame.contentWindow!;
  frameWindow.Vue = Vue;

  const project = new ProjectModel({
    id: 'preview',
    name: 'Preview',
    platform,
    apis: [{ id: 'listOrders', name: 'orders', url: '/orders' }]
  });
  const service = new MemoryService();
  const provider = new Provider({ service, project, mode: ContextMode.Design });
  const assets = new Assets(service, provider);
  const report = new Report(null, new Access({}), service, false);
  const current = Vue.shallowRef<BlockModel | null>(null);
  const reload = vi.fn();
  const engine = {
    project: Vue.shallowRef(project),
    current,
    service,
    provider,
    assets,
    report,
    state: { outlineEnabled: false },
    skeleton: { getRegion: () => ({ regionRef: { reload } }) }
  } as unknown as Engine;
  const scope = Vue.effectScope();
  vi.stubGlobal('Mock', Reflect.get(window, 'Mock'));
  const simulator = scope.run(
    () =>
      new Simulator({
        engine,
        materialPath: '/assets/',
        enhance: {
          name: 'enhancePreview',
          urls: ['/preview.css', '/preview.js']
        }
      })
  )!;
  cleanups.push(() => {
    scope.stop();
    simulator.dispose();
    current.value?.dispose();
    frame.remove();
  });
  return {
    simulator,
    scope,
    frame,
    frameWindow,
    project,
    provider,
    assets,
    current,
    reload
  };
}

describe('Simulator 画布环境', () => {
  it.each([
    ['web', '#app {'],
    ['uniapp', '::-webkit-scrollbar']
  ] as const)('为 %s 注入资源并在依赖变更时重建画布', async (platform, css) => {
    const { simulator, scope, frame, frameWindow } = createSimulator(platform);
    const write = vi
      .spyOn(frameWindow.document, 'write')
      .mockImplementation(() => {});
    const deps = Vue.ref<Dependencie[]>([]);
    scope.run(() =>
      simulator.init(
        Vue.shallowRef(frame),
        deps,
        Vue.ref([]),
        Vue.ref([]),
        Vue.ref({}),
        Vue.ref({}),
        Vue.ref({}),
        Vue.ref({})
      )
    );
    expect(write).not.toHaveBeenCalled();

    deps.value.push({
      package: 'sample-widgets',
      version: '1.0.0',
      enabled: true,
      library: 'Widgets',
      localeLibrary: 'WidgetsLocale',
      assetsLibrary: 'WidgetsMaterial',
      assetsUrl: 'widgets-material.js',
      urls: ['widgets.prod.js', 'widgets.css']
    });
    await Vue.nextTick();

    expect(simulator.contentWindow).toBe(frameWindow);
    expect(frameWindow.__simulator__).toBe(simulator);
    expect(write).toHaveBeenCalledOnce();
    const [html] = write.mock.calls[0];
    for (const resource of [
      css,
      '/assets/widgets.js?',
      '/assets/widgets.css?',
      '/assets/widgets-material.js?',
      '/preview.js?',
      '/preview.css?',
      '"Widgets":"WidgetsLocale"'
    ]) {
      expect(html).toContain(resource);
    }

    const previous = simulator.designer.value!;
    const dispose = vi.spyOn(previous, 'dispose');
    deps.value[0].urls.push('theme.css');
    await Vue.nextTick();

    expect(dispose).toHaveBeenCalledOnce();
    expect(simulator.designer.value).not.toBe(previous);
    expect(write).toHaveBeenCalledTimes(2);
    expect(write.mock.calls[1][0]).toContain('/assets/theme.css?');
  });

  it('装配物料、组件、语言包和 API，完成后渲染当前页面', async () => {
    const {
      simulator,
      frameWindow,
      project,
      provider,
      assets,
      current,
      reload
    } = createSimulator();
    const badge = Vue.defineComponent({
      render: () => Vue.h('span', '订单徽标')
    });
    const material: Material = {
      name: 'OrdersMaterial',
      library: 'OrdersMaterial',
      version: '1.0.0',
      order: 1,
      label: '订单物料',
      categories: [{ id: 'orders', category: '订单' }],
      components: [
        {
          name: 'OrderBadge',
          alias: 'Badge',
          parent: 'Orders',
          package: 'orders',
          categoryId: 'orders'
        }
      ]
    };
    const locale = { title: '订单' };
    const enhance = vi.fn();
    Object.assign(frameWindow, {
      Widgets: { Orders: { Badge: badge } },
      WidgetsLocale: locale,
      OrdersMaterial: { default: material },
      enhancePreview: enhance
    });
    simulator.contentWindow = frameWindow;
    const block = new BlockModel({
      id: 'orders',
      name: 'Orders',
      nodes: [{ id: 'badge', name: 'OrderBadge', from: 'orders' }]
    });
    project.currentFile = {
      id: block.id,
      name: block.name,
      title: '订单',
      type: 'page'
    };
    current.value = block;
    const ready = vi.fn();
    const oldRendered = simulator.rendered.value;
    simulator.ready(ready);

    await simulator.emitReady(
      ['Widgets'],
      ['OrdersMaterial'],
      { OrdersMaterial: 'Widgets' },
      { Widgets: 'WidgetsLocale' }
    );

    expect(ready).toHaveBeenCalledOnce();
    expect(simulator.isReady).toBe(true);
    expect(simulator.rendered.value).not.toBe(oldRendered);
    expect(reload).toHaveBeenCalledOnce();
    expect(assets.componentMap.get('OrderBadge')).toMatchObject({
      alias: 'Badge'
    });
    const renderer = simulator.renderer!;
    expect(renderer.env.components.OrderBadge).toBe(badge);
    expect(renderer.env.locales.Widgets).toBe(locale);
    expect(renderer.env.enhance).toBe(enhance);
    expect(enhance).toHaveBeenCalledExactlyOnceWith(renderer.app, provider);
    expect(renderer.env.apis).toBe(provider.apis);
    expect(provider.apis.orders).toBe(provider.apis.listOrders);
    await vi.waitFor(() =>
      expect(frameWindow.document.body.textContent).toContain('订单徽标')
    );
  });
});
