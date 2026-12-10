import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync
} from 'node:fs';
import type { ServerResponse } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import serveStatic from 'serve-static';
import {
  resolveConfig,
  type PreviewServer,
  type UserConfig,
  type ViteDevServer
} from 'vite';
import {
  copy,
  copyPlugin,
  createViteConfig,
  envPlugin,
  readJson,
  rm,
  staticPlugin
} from '../src';
import { versionPlugin } from '../src/plugins/version';

vi.mock('serve-static', () => ({ default: vi.fn(() => vi.fn()) }));

let directory: string;

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'vtj-cli-test-'));
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  vi.clearAllMocks();
  rmSync(directory, { recursive: true, force: true });
});

function resolveFixture(config: UserConfig, command: 'serve' | 'build') {
  return resolveConfig(
    { ...config, root: directory, configFile: false, envFile: false },
    command
  );
}

describe('CLI 构建插件', () => {
  it('用环境文件覆盖默认配置，并同时注入两种环境变量访问方式', async () => {
    writeFileSync(
      join(directory, 'env.json'),
      JSON.stringify({ API_BASE: '/default', RETRIES: 2, SHOW_BANNER: true })
    );
    writeFileSync(
      join(directory, 'env.sit.json'),
      JSON.stringify({ API_BASE: '/staging', SHOW_BANNER: false })
    );
    vi.stubEnv('ENV_TYPE', 'sit');
    vi.stubEnv('NODE_ENV', 'production');

    const config = await resolveFixture(
      createViteConfig({ envPath: directory, lib: true }) as UserConfig,
      'build'
    );

    expect(config.define).toMatchObject({
      'process.env': {
        ENV_TYPE: 'sit',
        NODE_ENV: 'production',
        API_BASE: '/staging',
        RETRIES: 2,
        SHOW_BANNER: false
      },
      'import.meta.env.API_BASE': '"/staging"',
      'import.meta.env.RETRIES': '2',
      'import.meta.env.SHOW_BANNER': 'false'
    });
  });

  it('环境配置文件缺失时仍生成 local 模式的默认定义', async () => {
    vi.stubEnv('ENV_TYPE', undefined);

    const config = await resolveFixture(
      { plugins: [envPlugin({ dir: directory })] },
      'serve'
    );

    expect(config.define).toMatchObject({
      'process.env': { ENV_TYPE: 'local' },
      'import.meta.env.ENV_TYPE': '"local"'
    });
  });

  it('按静态资源映射复制到构建目录，并清理指定输出子目录', async () => {
    const publicDir = join(directory, 'public-src');
    const pictures = join(directory, 'pictures');
    const replacement = join(directory, 'replacement');
    const outDir = join(directory, 'bundle');
    for (const dir of [
      publicDir,
      pictures,
      replacement,
      join(outDir, 'assets'),
      join(outDir, 'versioned')
    ]) {
      mkdirSync(dir, { recursive: true });
    }
    writeFileSync(join(publicDir, 'site.txt'), '公共文件');
    writeFileSync(join(pictures, 'logo.txt'), '新图标');
    writeFileSync(join(replacement, 'current.txt'), '新版本');
    writeFileSync(join(outDir, 'assets/keep.txt'), '原资源');
    writeFileSync(join(outDir, 'versioned/obsolete.txt'), '旧版本');
    const config = createViteConfig({
      lib: true,
      outDir,
      staticDirs: [publicDir, { path: '/assets', dir: pictures }],
      copyStatic: true,
      plugins: [
        copyPlugin([{ from: replacement, to: 'versioned', emptyDir: true }])
      ]
    }) as UserConfig;
    const resolved = await resolveFixture(config, 'build');
    const copies = resolved.plugins.filter(
      (plugin) => plugin.name === 'vtj-copy-plugin'
    );
    expect(copies).toHaveLength(2);

    for (const plugin of copies) {
      const hook = plugin.closeBundle;
      if (typeof hook !== 'function') throw new Error('缺少资源复制钩子');
      await hook.call({} as ThisParameterType<typeof hook>);
    }

    expect(readFileSync(join(outDir, 'site.txt'), 'utf8')).toBe('公共文件');
    expect(readFileSync(join(outDir, 'assets/logo.txt'), 'utf8')).toBe(
      '新图标'
    );
    expect(readFileSync(join(outDir, 'assets/keep.txt'), 'utf8')).toBe(
      '原资源'
    );
    expect(readFileSync(join(outDir, 'versioned/current.txt'), 'utf8')).toBe(
      '新版本'
    );
    expect(existsSync(join(outDir, 'versioned/obsolete.txt'))).toBe(false);
  });

  it('为 HTML 标签和上传回调使用同一份带版本的 CDN 路径', async () => {
    const dep = {
      name: 'fixture-lib',
      var: 'FixtureLib',
      path: 'dist/fixture.js'
    };
    const packageDirectory = join(directory, 'dependencies', dep.name);
    mkdirSync(packageDirectory, { recursive: true });
    writeFileSync(
      join(packageDirectory, 'package.json'),
      '{"version":"2.3.4"}'
    );
    const uploader = vi.fn(async () => {});
    const config = createViteConfig({
      lib: true,
      cdn: {
        modules: [dep],
        nodeModulesDir: join(directory, 'dependencies'),
        basePath: 'https://assets.example.invalid/',
        uploader
      }
    }) as UserConfig;
    const resolved = await resolveFixture(config, 'build');
    const transform = resolved.plugins.find(
      (plugin) => plugin.name === 'vite-plugin-cdn-import'
    )?.transformIndexHtml;
    const upload = resolved.plugins.find(
      (plugin) => plugin.name === 'vtj-cdn-uploader'
    )?.buildEnd;
    if (typeof transform !== 'function' || typeof upload !== 'function')
      throw new Error('缺少 CDN 构建钩子');

    const tags = await transform('<html></html>', {
      path: '/',
      filename: join(directory, 'index.html')
    });
    await upload.call({} as ThisParameterType<typeof upload>);

    const expectedUrl =
      'https://assets.example.invalid/fixture-lib/2.3.4/dist/fixture.js';
    expect(tags).toMatchObject([
      { tag: 'script', attrs: { src: expectedUrl } }
    ]);
    expect(uploader).toHaveBeenCalledExactlyOnceWith([
      { ...dep, version: '2.3.4', cdn: expectedUrl }
    ]);
  });

  it('根据 package.json 生成可导入的版本号', () => {
    const output = join(directory, 'version.ts');
    const { name, version } = readJson(resolve('package.json'));

    versionPlugin(output).buildStart();

    const content = readFileSync(output, 'utf8');
    expect(content).toContain(`@name ${name}`);
    expect(content).toContain(`export const version = '${version}';`);
  });
});

describe('CLI 静态资源与文件命令', () => {
  it('开发和预览服务使用相同的静态目录前缀和响应头', async () => {
    const publicDir = join(directory, 'public');
    const assetsDir = join(directory, 'assets');
    const plugin = staticPlugin([
      publicDir,
      { path: '/assets', dir: assetsDir }
    ]);
    const devUse = vi.fn();
    const previewUse = vi.fn();
    const { configureServer, configurePreviewServer } = plugin;
    if (
      typeof configureServer !== 'function' ||
      typeof configurePreviewServer !== 'function'
    ) {
      throw new Error('缺少静态资源中间件钩子');
    }

    await configureServer({
      middlewares: { use: devUse }
    } as unknown as ViteDevServer);
    await configurePreviewServer({
      middlewares: { use: previewUse }
    } as unknown as PreviewServer);

    for (const use of [devUse, previewUse]) {
      expect(use.mock.calls).toEqual([
        ['/', expect.any(Function)],
        ['/assets', expect.any(Function)]
      ]);
    }
    const options = expect.objectContaining({
      setHeaders: expect.any(Function)
    });
    expect(serveStatic).toHaveBeenNthCalledWith(1, publicDir, options);
    expect(serveStatic).toHaveBeenNthCalledWith(2, assetsDir, options);
    expect(serveStatic).toHaveBeenNthCalledWith(3, publicDir, options);
    expect(serveStatic).toHaveBeenNthCalledWith(4, assetsDir, options);
    const response = { setHeader: vi.fn() };
    vi.mocked(serveStatic).mock.calls[0][1]?.setHeaders?.(
      response as unknown as ServerResponse,
      '',
      {}
    );
    expect(response.setHeader).toHaveBeenCalledExactlyOnceWith(
      'Access-Control-Allow-Origin',
      '*'
    );
  });

  it('复制、读取和删除指定 JSON 文件', () => {
    const source = join(directory, 'source.json');
    const destination = join(directory, 'output', 'data.json');
    writeFileSync(source, '{"ready":true}');

    copy(source, destination);
    expect(readJson(destination)).toEqual({ ready: true });
    rm(destination);

    expect(existsSync(destination)).toBe(false);
    expect(existsSync(source)).toBe(true);
  });
});
