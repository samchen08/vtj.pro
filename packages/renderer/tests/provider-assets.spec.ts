import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp, defineComponent, h, KeepAlive, Suspense } from 'vue';
import { BUILT_IN_VUE, type Dependencie, type ProjectSchema } from '@vtj/core';
import { loadScript } from '@vtj/utils';
import {
  ContextMode,
  MemoryService,
  NodeEnv,
  Provider,
  providerKey,
  useProvider,
  VTJ_RENDERER_VERSION
} from '../src';
import { loadCss } from '../src/utils';

vi.mock('@vtj/utils', async (original) => ({
  ...(await original<typeof import('@vtj/utils')>()),
  loadScript: vi.fn()
}));
vi.mock('../src/utils', async (original) => ({
  ...(await original<typeof import('../src/utils')>()),
  loadCss: vi.fn()
}));

beforeEach(() => {
  vi.stubGlobal('CKEDITOR_VERSION', undefined);
  vi.mocked(loadScript).mockReset().mockResolvedValue(undefined);
  vi.mocked(loadCss).mockReset().mockResolvedValue(undefined);
});

afterEach(() => {
  document.getElementById('global-css')?.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function dependency(
  name: string,
  options: Partial<Dependencie> = {}
): Dependencie {
  return {
    package: name,
    library: name,
    version: '1.0.0',
    enabled: true,
    urls: [],
    ...options
  };
}

describe('Provider 资源加载', () => {
  it('合并预载、按需导入和脚本资源，并按物料别名注册组件', async () => {
    const service = new MemoryService();
    const init = vi.spyOn(service, 'init');
    const LocalCard = defineComponent({ render: () => h('span', '本地卡片') });
    const RemoteRow = defineComponent({ render: () => h('span', '远程行') });
    const install = vi.fn();
    const library = { install, Row: LocalCard };
    const locale = { name: 'zh-cn' };
    const readLibrary = vi.fn(async () => library);
    const readLocale = vi.fn(async () => locale);
    const readMaterial = vi.fn(async () => ({
      default: { components: [{ name: 'LocalCard', alias: 'Row' }] }
    }));
    const remote = { default: { Group: { Row: RemoteRow } } };
    vi.stubGlobal('FixtureLocalUI', undefined);
    vi.stubGlobal('FixtureRuntimeVue', { KeepAlive, Suspense });
    vi.stubGlobal('FixtureRemoteLocale', { name: 'en' });
    vi.mocked(loadScript).mockImplementation(async (url) => {
      if (url.startsWith('/fixtures/remote.js?')) {
        vi.stubGlobal('FixtureRemoteUI', remote);
      }
      if (url.startsWith('/fixtures/remote-materials.js?')) {
        vi.stubGlobal('FixtureRemoteMaterial', {
          components: [{ name: 'RemoteRow', parent: 'Group', alias: 'Row' }]
        });
      }
    });
    const project: ProjectSchema = {
      id: 'assets',
      name: 'Assets',
      dependencies: [
        dependency('FixtureLocalUI', {
          urls: ['local.js'],
          assetsLibrary: 'FixtureLocalMaterial',
          localeLibrary: 'FixtureLocalLocale'
        }),
        dependency('FixtureRuntimeVue', {
          assetsLibrary: BUILT_IN_VUE,
          urls: ['vue.js']
        }),
        dependency('FixtureRemoteUI', {
          urls: ['remote.css', 'remote.js'],
          assetsUrl: 'remote-materials.js',
          assetsLibrary: 'FixtureRemoteMaterial',
          localeLibrary: 'FixtureRemoteLocale'
        }),
        dependency('FixtureDisabled', { enabled: false, urls: ['disabled.js'] })
      ]
    };
    const readProject = vi.fn(async () => project);
    const provider = new Provider({
      service,
      project: { id: project.id },
      mode: ContextMode.Runtime,
      vtjDir: '.fixture',
      materialPath: '/fixtures/',
      modules: { '/src/.fixture/projects/assets.json': readProject },
      dependencies: {
        FixtureLocalUI: readLibrary,
        FixtureLocalLocale: readLocale
      },
      materials: { FixtureLocalMaterial: readMaterial },
      libraryOptions: { FixtureLocalUI: { density: 'compact' } }
    });

    await provider.initialization;

    expect(readProject).toHaveBeenCalledOnce();
    expect(init).not.toHaveBeenCalled();
    expect(readLibrary).toHaveBeenCalledOnce();
    expect(readLocale).toHaveBeenCalledOnce();
    expect(readMaterial).toHaveBeenCalledOnce();
    expect(loadCss).toHaveBeenCalledExactlyOnceWith(
      '/fixtures/remote.css',
      `/fixtures/remote.css?v=${VTJ_RENDERER_VERSION}`
    );
    expect(loadScript).toHaveBeenCalledTimes(2);
    expect(loadScript).toHaveBeenNthCalledWith(
      1,
      `/fixtures/remote.js?v=${VTJ_RENDERER_VERSION}`
    );
    expect(loadScript).toHaveBeenNthCalledWith(
      2,
      `/fixtures/remote-materials.js?v=${VTJ_RENDERER_VERSION}`
    );
    expect(vi.mocked(loadCss).mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(loadScript).mock.invocationCallOrder[0]
    );
    expect(provider.library.FixtureRemoteUI).toBe(remote);
    expect(provider.libraryLocales.FixtureRemoteLocale).toEqual({ name: 'en' });
    expect(provider.components).toMatchObject({
      LocalCard,
      RemoteRow,
      KeepAlive,
      Suspense
    });

    const app = createApp({ render: () => null });
    app.use(provider);
    expect(install).toHaveBeenCalledExactlyOnceWith(app, {
      locale,
      density: 'compact'
    });
  });

  it('生产运行时加载库组件时跳过物料描述文件', async () => {
    const library = { name: 'RuntimeLibrary' };
    vi.stubGlobal('FixtureProductionUI', library);
    const materials = vi.fn();
    const service = new MemoryService();
    const provider = new Provider({
      service,
      project: {
        id: 'production',
        name: 'Production',
        dependencies: [
          dependency('FixtureProductionUI', {
            assetsUrl: 'materials.js',
            assetsLibrary: 'FixtureProductionMaterial'
          })
        ]
      },
      mode: ContextMode.Runtime,
      nodeEnv: NodeEnv.Production,
      materials: { FixtureProductionMaterial: materials }
    });
    await provider.initialization;

    expect(provider.library.FixtureProductionUI).toBe(library);
    expect(materials).not.toHaveBeenCalled();
    expect(loadScript).not.toHaveBeenCalled();
    expect(provider.components).toEqual({});
  });

  it('源码模式优先加载源码，开发期缺失时返回启动页', async () => {
    const source = defineComponent({ render: () => h('main', '生成的源码页') });
    const block = defineComponent({ render: () => h('aside', '区块源码') });
    const startup = defineComponent({ render: () => h('p', '启动') });
    const readSource = vi.fn(async () => ({ default: source }));
    const readBlock = vi.fn(async () => ({ default: block }));
    const readBundled = vi.fn(async () => ({ name: 'Bundled' }));
    const skipBundled = vi.fn(async () => ({ name: 'Unneeded' }));
    vi.stubGlobal('FixtureBundledDependency', undefined);
    vi.stubGlobal('FixtureCachedDependency', { name: 'Cached' });
    const service = new MemoryService();
    const getFile = vi.spyOn(service, 'getFile');
    const project: ProjectSchema = {
      id: 'raw',
      name: 'Raw',
      pages: [
        {
          id: 'home',
          type: 'page',
          name: 'Home',
          title: '首页',
          filePath: 'account/home'
        },
        { id: 'missing', type: 'page', name: 'Missing', title: '未生成' }
      ],
      blocks: [{ id: 'card', type: 'block', name: 'Card', title: '卡片' }]
    };
    const provider = new Provider({
      service,
      project,
      mode: ContextMode.Raw,
      vtjRawDir: '.fixture/vue',
      modules: {
        '/src/views/account/home.vue': readSource,
        '.fixture/vue/card.vue': readBlock
      },
      dependencies: {
        FixtureBundledDependency: readBundled,
        FixtureCachedDependency: skipBundled
      },
      adapter: { startupComponent: startup }
    });
    await provider.initialization;

    const output = vi.fn();
    await expect(provider.getRenderComponent('home', output)).resolves.toBe(
      source
    );
    expect(output).toHaveBeenCalledExactlyOnceWith(project.pages?.[0]);
    await expect(provider.getRenderComponent('card')).resolves.toBe(block);
    await expect(provider.getRenderComponent('missing')).resolves.toBe(startup);
    expect(readBundled).toHaveBeenCalledOnce();
    expect(skipBundled).not.toHaveBeenCalled();
    expect(getFile).not.toHaveBeenCalled();

    provider.nodeEnv = NodeEnv.Production;
    await expect(provider.getRenderComponent('missing')).resolves.toBeNull();
  });

  it('开发期组件版本不匹配时提示重新出码', async () => {
    const service = new MemoryService();
    await service.saveFile({ id: 'source', name: 'Source', __VERSION__: '2' });
    const notify = vi.fn();
    const provider = new Provider({
      service,
      mode: ContextMode.Design,
      adapter: { notify }
    });
    const app = createApp({ render: () => null });
    app.provide(providerKey, provider);

    expect(
      app.runWithContext(() => useProvider({ id: 'source', version: '1' }))
    ).toBe(provider);

    await vi.waitFor(() =>
      expect(notify).toHaveBeenCalledExactlyOnceWith(
        expect.stringContaining('Source'),
        '版本不一致',
        'warning'
      )
    );
  });
});
