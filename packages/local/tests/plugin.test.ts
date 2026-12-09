import { afterEach, describe, expect, it, vi } from 'vitest';
import { join } from 'node:path';
import { resolveConfig, type Plugin } from 'vite';
import {
  createCompositionFixPlugin,
  createDevTools,
  fixAxiosAdapterUploadConflict,
  vtjModulesPlugin
} from '../src';

afterEach(() => vi.unstubAllEnvs());

function transform(plugin: Plugin, code: string, id: string) {
  const hook = plugin.transform;
  if (typeof hook !== 'function') throw new Error('缺少 transform 钩子');
  return hook.call({} as ThisParameterType<typeof hook>, code, id);
}

describe('本地开发 Vite 插件', () => {
  it('保留应用别名，注入开发期别名，并只向指定页面注入一次设计器入口', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    const root = process.cwd();
    const config = await resolveConfig(
      {
        root,
        configFile: false,
        envFile: false,
        base: '/preview/',
        resolve: { alias: [{ find: '@app', replacement: join(root, 'src') }] },
        plugins: createDevTools({
          vtjDir: '.fixture',
          packagesDir: '../',
          devMode: true,
          copy: false,
          copyDevtools: false,
          server: false,
          presetPlugins: [],
          hm: undefined,
          link: 'tools.js',
          linkOptions: { entry: '/design.html', href: '/designer/' }
        })
      },
      'serve'
    );
    expect(config.resolve.alias).toEqual(
      expect.arrayContaining([
        { find: '@app', replacement: join(root, 'src') },
        { find: '$vtj', replacement: join(root, '.fixture') },
        { find: '@vtj/core', replacement: join(root, '../core/src') }
      ])
    );
    const hook = config.plugins.find(
      (plugin) => plugin.name === 'vtj-link-plugin'
    )?.transformIndexHtml;
    if (typeof hook !== 'function') throw new Error('缺少设计器入口 HTML 钩子');
    const html = '<html><body>页面</body></html>';
    const ctx = { path: '/design.html', filename: join(root, 'design.html') };

    const injected = await hook(html, ctx);

    expect(injected).toContain('src="/preview/tools.js"');
    expect(injected).toContain("href: '/designer/'");
    expect(await hook(String(injected), ctx)).toBe(injected);
    expect(await hook(html, { ...ctx, path: '/index.html' })).toBe(html);
  });

  it.each([
    ['development', true],
    ['production', false]
  ] as const)(
    '在 %s 环境加载对应的项目虚拟模块',
    async (mode, includesFiles) => {
      vi.stubEnv('NODE_ENV', mode);
      const { resolveId, load } = vtjModulesPlugin('.fixture');
      if (typeof resolveId !== 'function' || typeof load !== 'function')
        throw new Error('缺少虚拟模块钩子');
      const context = {} as ThisParameterType<typeof resolveId>;
      const options = { attributes: {}, isEntry: false };
      const id = await resolveId.call(
        context,
        'virtual:vtj-modules',
        undefined,
        options
      );
      if (typeof id !== 'string') throw new Error('虚拟模块未解析');

      const source = await load.call(context, id);

      expect(source).toContain('/.fixture/projects/*.json');
      expect(String(source).includes('/.fixture/files/*.json')).toBe(
        includesFiles
      );
      expect(
        await resolveId.call(context, './plain.ts', undefined, options)
      ).toBeUndefined();
      expect(await load.call(context, './plain.ts')).toBeUndefined();
    }
  );

  it('同步修正 VTJ 生成组件的宏声明和引用', async () => {
    const plugin = createCompositionFixPlugin();
    const source = `
<script setup>
const __provider = useProvider();
const __props = defineProps(['title']);
const __emit = defineEmits(['select']);
const select = () => __emit('select', __props.title);
</script>
<template><button @click="__emit('select')">{{ __props.title }}</button></template>
`;
    const result = await transform(plugin, source, '/src/Generated.vue');

    expect(result).toContain("const props = defineProps(['title'])");
    expect(result).toContain("const emit = defineEmits(['select'])");
    expect(result).toContain("emit('select', props.title)");
    expect(result).toContain('@click="emit(\'select\')">{{ props.title }}');
    expect(
      await transform(plugin, String(result), '/src/Generated.vue')
    ).toBeUndefined();
    expect(await transform(plugin, source, '/src/plain.ts')).toBeUndefined();
    expect(
      await transform(
        plugin,
        '<script setup>const __props = defineProps([]);</script>',
        '/src/Manual.vue'
      )
    ).toBeUndefined();
  });

  it('仅转换 UniApp axios 适配器中的上传变量和任务声明', async () => {
    const plugin = fixAxiosAdapterUploadConflict();
    const source =
      'const upload = (config) => config; let task = uni.uploadFile({}); return upload;';
    const adapterPath =
      '/node_modules/@uni-helper/axios-adapter/dist/index.mjs';
    const result = await transform(plugin, source, adapterPath);

    expect(result).toEqual({
      code: 'const uploadRequest = (config) => config; let task = null; task = uni.uploadFile({}); return uploadRequest;',
      map: null
    });
    expect(await transform(plugin, source, '/src/upload.ts')).toBeUndefined();
    expect(
      await transform(plugin, 'export const ready = true;', adapterPath)
    ).toBeUndefined();
  });
});
