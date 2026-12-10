import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { resolveConfig, type UserConfig } from 'vite';
import {
  createPluginViteConfig,
  createUniappViteConfig,
  createViteConfig
} from '../src';

afterEach(() => vi.unstubAllEnvs());

describe('Vite 构建配置', () => {
  it('解析多页面入口并按包及共享依赖分包', () => {
    const config = createViteConfig({
      pages: { home: 'index.html', admin: 'admin/index.html' },
      host: '0.0.0.0',
      watchModules: ['@vtj/core'],
      optimizeDeps: ['vue-router'],
      defineConfig: (options) => ({ ...options, publicDir: 'assets' })
    }) as UserConfig;
    const rollup = config.build?.rollupOptions;
    const output = rollup?.output;
    const chunkName = Array.isArray(output) ? undefined : output?.manualChunks;
    if (typeof chunkName !== 'function') throw new Error('缺少分包函数');
    const graph = {
      getModuleInfo: () => null,
      getModuleIds: () => new Set<string>().values()
    };

    expect(rollup?.input).toEqual({
      home: resolve('index.html'),
      admin: resolve('admin/index.html')
    });
    expect(config.publicDir).toBe('assets');
    expect(config.server?.host).toBe(true);
    expect(config.preview?.host).toBe(true);
    expect(config.optimizeDeps).toMatchObject({
      include: ['vue-router'],
      exclude: ['@vtj/core']
    });
    expect(
      chunkName(
        '/app/node_modules/.pnpm/vue/node_modules/@vue/reactivity/index.js',
        graph
      )
    ).toBe('vue');
    expect(chunkName('/app/node_modules/zrender/index.js', graph)).toBe(
      'echarts'
    );
    expect(chunkName('/app/node_modules/lodash-unified/index.js', graph)).toBe(
      'shared'
    );
    expect(chunkName('/app/node_modules/@vueuse/core/index.js', graph)).toBe(
      '@vueuse'
    );
    expect(chunkName('/app/node_modules/@example/widget/index.js', graph)).toBe(
      '@example-widget'
    );
    expect(chunkName('/app/node_modules/vue-router/index.js', graph)).toBe(
      'vue-router'
    );
    expect(chunkName('/app/src/main.ts', graph)).toBeUndefined();
  });

  it('应用构建尊重自定义分包，legacy 插件负责设置编译目标', () => {
    const manualChunks = vi.fn(() => 'shared');
    const config = createViteConfig({
      manualChunks,
      legacy: true,
      buildTarget: 'es2020'
    }) as UserConfig;

    expect(config.build).toMatchObject({
      target: undefined,
      lib: false,
      rollupOptions: { output: { manualChunks } }
    });
  });

  it('库构建按格式命名文件并保留全局外部依赖配置', () => {
    const config = createViteConfig({
      lib: true,
      libFileName: 'fixture',
      cssFileName: 'fixture-style',
      external: ['vue'],
      externalGlobals: { vue: 'Vue' }
    }) as UserConfig;
    const library = config.build?.lib;
    if (!library || typeof library.fileName !== 'function')
      throw new Error('缺少库文件命名函数');
    const filename = library.fileName;

    expect(library.formats?.map((format) => filename(format, 'entry'))).toEqual(
      ['fixture.mjs', 'fixture.cjs', 'fixture.umd.js', 'fixture.iife.js']
    );
    expect(library.cssFileName).toBe('fixture-style');
    expect(config.build?.rollupOptions).toMatchObject({
      external: ['vue'],
      output: { globals: { vue: 'Vue' }, manualChunks: undefined }
    });

    const name = vi.fn((format) => `custom-${format}.js`);
    const override = createViteConfig({
      lib: true,
      libFileName: name
    }) as UserConfig;
    const custom = override.build?.lib;
    if (!custom || typeof custom.fileName !== 'function')
      throw new Error('缺少自定义命名函数');
    expect(custom.fileName('es', 'entry')).toBe('custom-es.js');
    expect(name).toHaveBeenCalledExactlyOnceWith('es');
  });

  it('UniApp 仅在预览模式指定构建输出目录', () => {
    vi.stubEnv('PREVIEW', '');
    const options = {
      outDir: 'dist/preview',
      alias: { '@fixture': resolve('src/fixture') },
      open: false
    };
    const normal = createUniappViteConfig(options) as UserConfig;
    expect(normal.build?.outDir).toBeUndefined();

    vi.stubEnv('PREVIEW', '1');
    const preview = createUniappViteConfig(options) as UserConfig;
    expect(preview.build?.outDir).toBe('dist/preview');
    expect(preview.resolve?.alias).toMatchObject({
      '@fixture': resolve('src/fixture'),
      'axios/lib/core/settle': resolve('node_modules/axios/lib/core/settle'),
      'axios/lib/helpers/buildURL': resolve(
        'node_modules/axios/lib/helpers/buildURL'
      )
    });
    expect(preview.preview?.open).toBe(false);
  });
});

describe('插件包构建', () => {
  it.each([
    { isUmd: false, format: 'es', outputs: ['existing.txt'] },
    {
      isUmd: true,
      format: 'umd',
      outputs: [
        '@vtj__plugin-fixture.css',
        '@vtj__plugin-fixture.json',
        'existing.txt'
      ]
    }
  ] as const)(
    '在 $format 模式按约定处理样式和物料产物',
    async ({ isUmd, format, outputs }) => {
      const cwd = process.cwd();
      const directory = mkdtempSync(join(tmpdir(), 'vtj-plugin-build-'));
      try {
        process.chdir(directory);
        mkdirSync('src');
        mkdirSync('bundle');
        writeFileSync(
          'package.json',
          JSON.stringify({ name: '@vtj/plugin-fixture' })
        );
        writeFileSync('src/material.json', '{"name":"Fixture"}');
        writeFileSync('bundle/style.css', '.fixture {}');
        writeFileSync('bundle/existing.txt', '已有产物');

        const config = createPluginViteConfig({
          isUmd,
          outDir: 'bundle',
          dts: false
        }) as UserConfig;
        expect(config.build).toMatchObject({
          emptyOutDir: !isUmd,
          lib: { formats: [format], name: 'VtjPluginFixture' }
        });
        const resolved = await resolveConfig(
          { ...config, root: directory, configFile: false, envFile: false },
          'build'
        );
        const hook = resolved.plugins.find(
          (plugin) => plugin.name === 'vtj-build-end-plugin'
        )?.closeBundle;
        if (typeof hook !== 'function') throw new Error('缺少插件构建结束钩子');

        await hook.call({} as ThisParameterType<typeof hook>);

        expect(readdirSync('bundle').sort()).toEqual(outputs);
        expect(readFileSync('bundle/existing.txt', 'utf8')).toBe('已有产物');
        if (isUmd) {
          expect(readFileSync('bundle/@vtj__plugin-fixture.css', 'utf8')).toBe(
            '.fixture {}'
          );
          expect(readFileSync('bundle/@vtj__plugin-fixture.json', 'utf8')).toBe(
            '{"name":"Fixture"}'
          );
        }
      } finally {
        process.chdir(cwd);
        rmSync(directory, { recursive: true, force: true });
      }
    }
  );
});
