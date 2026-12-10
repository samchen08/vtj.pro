import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Loader, PluginBuild } from 'esbuild';
import { resolveConfig, type UserConfig } from 'vite';
import { createViteConfig } from '../src';
import { babelPlugin, esbuildPluginBabel } from '../src/plugins/babel';

let directory: string;
const script = 'export const enabled = (options) => options?.enabled ?? false;';

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'vtj-babel-test-'));
});

afterEach(() => {
  rmSync(directory, { recursive: true, force: true });
});

function resolveFixture(config: UserConfig, command: 'serve' | 'build') {
  return resolveConfig(
    { ...config, root: directory, configFile: false, envFile: false },
    command
  );
}

function registeredLoad<Build extends Pick<PluginBuild, 'onLoad'>>(plugin: {
  setup: (build: Build) => void | Promise<void>;
}) {
  const onLoad = vi.fn<PluginBuild['onLoad']>();
  plugin.setup({ onLoad } as unknown as Build);
  expect(onLoad).toHaveBeenCalledOnce();
  return onLoad.mock.calls[0];
}

function fileArgs(path: string) {
  return {
    path,
    namespace: 'file',
    suffix: '',
    pluginData: undefined,
    with: {}
  };
}

describe('Babel 编译', () => {
  it('按构建目标转换 JavaScript，并跳过过滤器以外的文件', async () => {
    const config = createViteConfig({
      lib: true,
      babel: true,
      targets: ['ie 11']
    }) as UserConfig;
    const resolved = await resolveFixture(config, 'build');
    const transform = resolved.plugins.find(
      (plugin) => plugin.name === 'babel-plugin'
    )?.transform;
    if (typeof transform !== 'function') throw new Error('缺少 Babel 转换钩子');
    const context = {} as ThisParameterType<typeof transform>;

    const output = await transform.call(
      context,
      script,
      join(directory, 'fixture.js')
    );

    expect(output).toMatchObject({
      code: expect.stringContaining('export var enabled')
    });
    expect(output).toMatchObject({
      code: expect.not.stringMatching(/\?\.|\?\?/)
    });
    expect(
      await transform.call(context, script, join(directory, 'fixture.ts'))
    ).toBeUndefined();
  });

  it('依赖预构建使用指定过滤器和加载器，并传递转换错误', async () => {
    const filter = /\.fixture$/;
    const loader = vi.fn((): Loader => 'js');
    const resolved = await resolveFixture(
      {
        plugins: [
          babelPlugin({
            filter,
            loader,
            babelConfig: {
              babelrc: false,
              configFile: false,
              sourceMaps: true,
              presets: [
                ['@babel/preset-env', { targets: 'ie 11', modules: false }]
              ]
            }
          })
        ]
      },
      'serve'
    );
    const plugin = resolved.optimizeDeps.esbuildOptions?.plugins?.find(
      (item) => item.name === 'babel'
    );
    if (!plugin) throw new Error('缺少 esbuild Babel 插件');
    const [options, load] = registeredLoad(plugin);
    const input = join(directory, 'input.fixture');
    writeFileSync(input, script);

    const output = await load(fileArgs(input));

    expect(options.filter).toBe(filter);
    expect(loader).toHaveBeenCalledExactlyOnceWith(input);
    expect(output).toMatchObject({
      contents: expect.stringContaining('export var enabled'),
      loader: 'js'
    });
    expect(output).toMatchObject({
      contents: expect.not.stringMatching(/\?\.|\?\?/)
    });

    const invalid = join(directory, 'invalid.fixture');
    writeFileSync(invalid, 'const = ;');
    await expect(load(fileArgs(invalid))).rejects.toThrow('Unexpected token');
  });

  it('Babel 忽略的依赖保留原始源文件与配置的加载器', async () => {
    const file = join(directory, 'ignored.js');
    writeFileSync(file, script);
    const [, load] = registeredLoad(
      esbuildPluginBabel({
        config: { babelrc: false, configFile: false, ignore: [/ignored\.js$/] },
        loader: 'js'
      })
    );

    await expect(load(fileArgs(file))).resolves.toEqual({
      contents: script,
      loader: 'js'
    });
  });
});
