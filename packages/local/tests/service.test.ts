import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type {
  BlockFile,
  BlockSchema,
  Dependencie,
  PageFile,
  ProjectSchema
} from '@vtj/core';
import { generator } from '@vtj/coder';
import { router } from '../src/controller';
import { parsePresetPlugins, type DevToolsOptions } from '../src/plugin';

vi.mock('@vtj/coder', async (importOriginal) => {
  const coder = await importOriginal<typeof import('@vtj/coder')>();
  return { ...coder, generator: vi.fn(coder.generator) };
});

const options: DevToolsOptions = {
  baseURL: '/__vtj__/api',
  copy: false,
  server: true,
  staticBase: '/preview/',
  staticDir: 'public',
  link: false,
  linkOptions: null,
  vtjDir: '.vtj',
  vtjStaticDir: 'uploads',
  vtjRawDir: '.vtj/vue',
  packagesDir: 'packages',
  devMode: false,
  uploader: '/uploader.json',
  packageName: '@vtj/pro',
  nodeModulesDir: 'node_modules',
  presetPlugins: ['@vtj/plugin-'],
  pluginNodeModulesDir: 'dependencies',
  extensionDir: '',
  materialDirs: []
};

const originalDirectory = process.cwd();
let projectDirectory: string;

function writeJson(file: string, value: unknown) {
  writeFileSync(file, JSON.stringify(value));
}

function readJson(file: string) {
  return JSON.parse(readFileSync(file, 'utf8'));
}

function callApi(type: string, data?: unknown, query = '') {
  return router(
    { url: options.baseURL + query, body: { type, data } },
    options
  );
}

const dependency: Dependencie = {
  package: 'fixture-ui',
  version: '1.0.0',
  library: 'FixtureUI',
  urls: []
};

beforeEach(() => {
  projectDirectory = mkdtempSync(join(tmpdir(), 'vtj-local-test-'));
  process.chdir(projectDirectory);
  mkdirSync('src');
  writeJson('package.json', {
    name: 'fixture-app',
    description: '本地测试项目'
  });
  vi.mocked(generator).mockReset();
});

afterEach(() => {
  process.chdir(originalDirectory);
  rmSync(projectDirectory, { recursive: true, force: true });
});

describe('本地设计器项目 API', () => {
  it('首次初始化创建启动页，再次初始化补齐依赖并刷新预设插件', async () => {
    const installed = '@vtj/plugin-badge';
    const pluginDirectory = join(options.pluginNodeModulesDir!, installed);
    mkdirSync(join(pluginDirectory, 'dist'), { recursive: true });
    writeJson(join(pluginDirectory, 'package.json'), {
      description: '徽章插件'
    });
    writeFileSync(join(pluginDirectory, 'dist/badge.js'), 'export default {};');
    writeFileSync(join(pluginDirectory, 'dist/readme.txt'), 'fixture');
    const pkg = {
      name: 'fixture-app',
      dependencies: { [installed]: '1.0.0', '@vtj/plugin-missing': '1.0.0' }
    };
    writeJson('package.json', {
      ...pkg,
      vtj: { plugins: [{ id: 'old', name: 'OldPlugin', title: '旧插件' }] }
    });
    expect(parsePresetPlugins(options)).toEqual({
      copies: [
        {
          from: join(pluginDirectory, 'dist'),
          to: '@vtj/plugins',
          emptyDir: false
        }
      ],
      staticDirs: [
        { path: '/preview/@vtj/plugins', dir: join(pluginDirectory, 'dist') }
      ]
    });

    const initial = await callApi('init');
    const project: ProjectSchema = initial.data;

    expect(initial.success).toBe(true);
    expect(project).toMatchObject({
      id: 'fixture-app',
      platform: 'web',
      __BASE_PATH__: '/preview/'
    });
    expect(project.pages).toMatchObject([
      { id: project.homepage, name: 'LaunchPage', type: 'page' }
    ]);
    expect(project.blocks).toMatchObject([
      { id: 'old', preset: true, fromType: 'Plugin' },
      {
        id: installed,
        preset: true,
        title: '徽章插件',
        urls: '/preview/@vtj/plugins/badge.js'
      }
    ]);
    await expect(callApi('getFile', project.homepage)).resolves.toMatchObject({
      success: true,
      data: { id: project.homepage, name: 'LaunchPage' }
    });

    const draft: BlockFile = {
      id: 'draft',
      name: 'Draft',
      title: '草稿',
      type: 'block'
    };
    await expect(
      callApi(
        'saveProject',
        { ...project, blocks: [...project.blocks!, draft] },
        '?type=update'
      )
    ).resolves.toMatchObject({ success: true });
    writeJson('package.json', { ...pkg, vtj: { name: '更新后的项目' } });
    const reopened = await callApi('init', { dependencies: [dependency] });

    expect(reopened).toMatchObject({
      success: true,
      data: {
        name: '更新后的项目',
        homepage: project.homepage,
        dependencies: [dependency],
        blocks: [{ id: installed }, draft]
      }
    });
    expect(readJson('.vtj/projects/fixture-app.json')).toMatchObject({
      homepage: project.homepage,
      dependencies: [dependency]
    });
  });

  it('更新 DSL 文件并清理指定历史项和整个历史', async () => {
    await callApi('init');
    const dsl: BlockSchema = {
      id: 'orders',
      name: 'Orders',
      nodes: [{ name: 'div', children: '订单' }]
    };
    const snapshot = { id: 'original', label: '原版', dsl };
    const updated = { ...dsl, nodes: [{ name: 'div', children: '新订单' }] };
    const latest = { id: 'updated', label: '新版', dsl: updated };
    const history = { id: dsl.id, type: 'file', items: [snapshot, latest] };

    await expect(callApi('getFile', dsl.id)).resolves.toMatchObject({
      success: false,
      msg: '文件不存在'
    });
    await expect(callApi('saveFile', dsl)).resolves.toMatchObject({
      success: true
    });
    await expect(callApi('saveFile', updated)).resolves.toMatchObject({
      success: true
    });
    await expect(callApi('getFile', dsl.id)).resolves.toMatchObject({
      success: true,
      data: updated
    });
    expect(readJson('.vtj/files/orders.json')).toEqual(updated);

    await callApi('saveHistory', history);
    await callApi('saveHistoryItem', { fId: dsl.id, item: snapshot });
    await callApi('saveHistoryItem', { fId: dsl.id, item: latest });
    await expect(callApi('getHistory', dsl.id)).resolves.toMatchObject({
      success: true,
      data: history
    });
    await expect(
      callApi('getHistoryItem', { fId: dsl.id, id: snapshot.id })
    ).resolves.toMatchObject({ success: true, data: snapshot });

    await callApi('removeHistoryItem', { fId: dsl.id, ids: [snapshot.id] });
    await expect(
      callApi('getHistoryItem', { fId: dsl.id, id: snapshot.id })
    ).resolves.toMatchObject({ success: false });
    await expect(
      callApi('getHistoryItem', { fId: dsl.id, id: latest.id })
    ).resolves.toMatchObject({ success: true });

    await callApi('removeHistory', dsl.id);
    expect(existsSync('.vtj/histories/orders')).toBe(false);
    expect((await callApi('getHistory', dsl.id)).data).toEqual({});
    await callApi('removeFile', dsl.id);
    await expect(callApi('getFile', dsl.id)).resolves.toMatchObject({
      success: false
    });
  });

  it('整站出码使用页面与区块路径，并保留手写页面', async () => {
    const { data: initial } = await callApi('init');
    const page: PageFile = {
      id: 'orders',
      name: 'Orders',
      title: '订单',
      type: 'page',
      filePath: 'account/orders'
    };
    const raw: PageFile = {
      id: 'manual',
      name: 'Manual',
      title: '手写页',
      type: 'page',
      raw: true,
      filePath: 'manual'
    };
    const card: BlockFile = {
      id: 'card',
      name: 'OrderCard',
      title: '订单卡片',
      type: 'block',
      filePath: 'cards/OrderCard'
    };
    const plugin: BlockFile = {
      id: 'plugin',
      name: 'Plugin',
      title: '外部插件',
      type: 'block',
      fromType: 'Plugin'
    };
    const project: ProjectSchema = {
      ...initial,
      pages: [
        {
          id: 'folder',
          name: 'Folder',
          title: '目录',
          type: 'page',
          dir: true,
          children: [page, raw]
        }
      ],
      blocks: [card, plugin]
    };
    const pageDsl: BlockSchema = {
      id: page.id,
      name: page.name,
      apiMode: 'composition',
      nodes: [{ name: 'OrderCard', from: { type: 'Schema', id: card.id } }]
    };
    await callApi('saveFile', pageDsl);
    await callApi('saveFile', {
      id: card.id,
      name: card.name,
      nodes: [{ name: 'div', children: '订单卡片' }]
    });
    await callApi('saveFile', { id: raw.id, name: raw.name });
    await callApi('saveFile', { id: plugin.id, name: plugin.name });
    await callApi('saveMaterials', {
      project,
      materials: { OrderCard: { name: 'OrderCard' } }
    });
    await expect(
      callApi('createRawPage', { file: raw })
    ).resolves.toMatchObject({ success: true });
    const rawPath = 'src/views/manual.vue';
    expect(existsSync(rawPath)).toBe(true);
    const manual = '<template><p>手写内容</p></template>';
    writeFileSync(rawPath, manual);

    await expect(callApi('publish', project)).resolves.toMatchObject({
      success: true
    });

    expect(readFileSync('src/views/account/orders.vue', 'utf8')).toContain(
      "import OrderCard from '@/components/cards/OrderCard.vue'"
    );
    expect(
      readFileSync('src/components/cards/OrderCard.vue', 'utf8')
    ).toContain('订单卡片');
    expect(readFileSync(rawPath, 'utf8')).toBe(manual);
    expect(existsSync('src/components/plugin.vue')).toBe(false);
    await expect(
      callApi('genVueContent', { project, dsl: pageDsl })
    ).resolves.toMatchObject({
      success: true,
      data: expect.stringContaining('@/components/cards/OrderCard.vue')
    });

    await expect(
      callApi('removeRawPage', { id: raw.id, project })
    ).resolves.toMatchObject({ success: true });
    expect(existsSync(rawPath)).toBe(false);
    expect(existsSync('src/views/account/orders.vue')).toBe(true);
  });

  it('出码失败时保留源码并返回错误，单文件记录缺失也有明确响应', async () => {
    const { data: project } = await callApi('init');
    const page: PageFile = {
      id: 'orders',
      name: 'Orders',
      title: '订单',
      type: 'page',
      filePath: 'orders'
    };
    await expect(
      callApi('publishFile', { project, file: page })
    ).resolves.toMatchObject({ success: false, msg: '文件不存在' });
    await callApi('saveFile', { id: page.id, name: page.name });
    mkdirSync('src/views');
    const source = '<template><div>原文件</div></template>';
    writeFileSync('src/views/orders.vue', source);
    vi.mocked(generator).mockRejectedValueOnce(new Error('测试出码失败'));

    const result = await callApi('publishFile', { project, file: page });

    expect(result).toMatchObject({
      success: false,
      msg: '异常错误',
      data: '测试出码失败'
    });
    expect(readFileSync('src/views/orders.vue', 'utf8')).toBe(source);
    const logs = readdirSync('.vtj/logs');
    expect(logs.length).toBeGreaterThan(0);
    expect(
      logs.map((file) => readJson(join('.vtj/logs', file)))
    ).toContainEqual(
      expect.objectContaining({
        error: expect.objectContaining({ message: '测试出码失败' })
      })
    );
  });

  it('将 Vue 源码解析为 DSL 并报告解析失败', async () => {
    const { data: project } = await callApi('init');
    const file = { id: 'orders', name: 'Orders', project };
    const dsl: BlockSchema = {
      id: file.id,
      name: file.name,
      apiMode: 'composition',
      nodes: [{ name: 'div', children: '订单' }]
    };
    const source = await callApi('genVueContent', { project, dsl });
    expect(source.success).toBe(true);

    await expect(
      callApi('parseVue', { ...file, source: source.data })
    ).resolves.toMatchObject({
      success: true,
      data: dsl
    });
    await expect(
      callApi('parseVue', { ...file, source: '<script setup>const =</script>' })
    ).resolves.toMatchObject({ success: false });
  });
});

describe('本地 UniApp 配置', () => {
  it('读取应用源码，并在删除页面后保留手写路由与 easycom 规则', async () => {
    writeJson('package.json', {
      name: 'fixture-uni',
      vtj: { name: '移动订单', description: '订单应用', platform: 'uniapp' }
    });
    const manual = {
      path: 'pages/manual',
      style: { navigationBarTitleText: '手写页' }
    };
    const existingPages = [
      manual,
      { path: 'pages/removed', vtj: true },
      {
        path: 'pages/account/orders',
        style: { navigationBarTitleText: '旧标题' }
      }
    ];
    writeJson('src/pages.json', {
      pages: existingPages,
      easycom: { custom: { '^old-(.*)': '@/components/old-$1.vue' } }
    });
    writeJson('src/manifest.json', {
      name: '旧名称',
      appid: '__UNI__OLD',
      versionName: '2.0.0'
    });
    writeFileSync(
      'src/App.vue',
      `
<script setup lang="ts">
import { onLaunch } from '@dcloudio/uni-app';
onLaunch(() => { console.log('启动订单应用'); });
</script>
<style>.orders { color: red; }</style>
`
    );

    const { data: initial, success } = await callApi('init');
    const project: ProjectSchema = initial;
    expect(success).toBe(true);
    expect(project.uniConfig).toMatchObject({
      manifestJson: {
        name: '移动订单',
        appid: '__UNI__FIXTUREUNI',
        description: '订单应用',
        versionName: '2.0.0'
      },
      pagesJson: { pages: existingPages },
      css: expect.stringContaining('.orders'),
      onLaunch: {
        type: 'JSFunction',
        value: expect.stringContaining('启动订单应用')
      }
    });
    expect(existsSync(`src/.vtj/files/${project.homepage}.json`)).toBe(true);
    const orders: PageFile = {
      id: 'orders',
      name: 'Orders',
      title: '订单',
      filePath: 'account/orders',
      type: 'page',
      needLogin: true,
      style: { navigationBarTitleText: '订单首页' }
    };
    const updated: ProjectSchema = {
      ...project,
      homepage: orders.id,
      pages: [
        { id: 'intro', name: 'Intro', title: '介绍', type: 'page' },
        {
          id: 'folder',
          name: 'Folder',
          title: '目录',
          type: 'page',
          dir: true,
          children: [orders]
        }
      ],
      dependencies: [
        {
          ...dependency,
          easycom: { key: '^fixture-(.*)', value: 'fixture-ui/$1.vue' }
        }
      ]
    };

    await expect(
      callApi('saveProject', updated, '?type=update')
    ).resolves.toMatchObject({ success: true });
    expect(readJson('src/pages.json')).toMatchObject({ pages: existingPages });
    await expect(
      callApi('saveProject', updated, '?type=delete')
    ).resolves.toMatchObject({ success: true });

    expect(readJson('src/pages.json')).toMatchObject({
      pages: [
        {
          path: 'pages/account/orders',
          style: { navigationBarTitleText: '订单首页' },
          needLogin: true,
          vtj: true
        },
        {
          path: 'pages/intro',
          style: { navigationBarTitleText: '介绍' },
          vtj: true
        },
        manual
      ],
      easycom: {
        custom: {
          '^old-(.*)': '@/components/old-$1.vue',
          '^fixture-(.*)': 'fixture-ui/$1.vue'
        }
      }
    });
    expect(readJson('src/manifest.json')).toMatchObject({
      appid: '__UNI__FIXTUREUNI',
      versionName: '2.0.0'
    });
    const app = readFileSync('src/App.vue', 'utf8');
    expect(app).toContain("import { onLaunch } from '@dcloudio/uni-app'");
    expect(app).toContain('启动订单应用');
    expect(app).toContain('.orders');
  });
});
