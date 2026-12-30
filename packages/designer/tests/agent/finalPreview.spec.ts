import { afterEach, expect, it, vi } from 'vitest';
import {
  finalPreview,
  finalPreviewScope,
  inspectApplication
} from '../../src/components/widgets/agent/utils/finalPreview';
import type { Engine } from '../../src/framework';
import type { EditorStepResult } from '../../src/components/widgets/agent/types/agent';

afterEach(() => {
  vi.useRealTimers();
  expect(document.querySelector('iframe[data-vtj-check]')).toBeNull();
});

it('非首页整页写入仅复验该页，混合计划中的局部编辑不扩大检查范围', async () => {
  vi.useFakeTimers();
  const pages = [
    { id: 'home', name: 'Home', routePath: '/home' },
    { id: 'target', name: 'Report', routePath: '/report' }
  ];
  const project = {
    platform: 'web',
    homepage: 'home',
    getPages: () => pages,
    getFile: (id: string) => pages.find((p) => p.id === id),
    toDsl: () => ({})
  };
  const getFile = vi.fn(async (id: string) => ({ id }));
  const engine = {
    project: { value: project },
    service: { getFile }
  } as unknown as Engine;
  const results = pages.map(({ id }) => ({
    step: { type: id === 'home' ? 'diff' : 'vue_code' },
    done: true,
    turns: [{ dsl: { id } }]
  })) as EditorStepResult[];
  const scope = finalPreviewScope(engine.project.value!, results);
  expect(scope).toBe('pages');
  const pending = finalPreview(
    engine,
    () => '/preview/#/',
    undefined,
    results,
    scope
  );
  await vi.advanceTimersByTimeAsync(0);
  const frame = document.querySelector('iframe')!;
  expect(frame.src).toContain('#/report');
  const doc = frame.contentDocument!;
  doc.write('<html><body><div data-v-app><h1>报表</h1></div></body></html>');
  doc.documentElement.dataset.vtjPage = 'target';
  doc.querySelector('h1')!.getBoundingClientRect = () =>
    new DOMRect(0, 0, 80, 30);
  await vi.advanceTimersByTimeAsync(1400);
  expect((await pending).passed).toBe(true);
  expect(getFile).toHaveBeenCalledOnce();
  expect(getFile).toHaveBeenCalledWith('target', {});
});

it.each([0, 5000])(
  '纯 CSS 动画在视口内才可作为展示证据，横坐标 %i',
  async (left) => {
    vi.useFakeTimers();
    const check = inspectApplication('/preview/', 'home').catch(
      (error: Error) => error.message
    );
    const doc = document.querySelector('iframe')!.contentDocument!;
    doc.write(
      '<html><body><div data-v-app><div style="animation-name:spin;background-color:red"></div></div></body></html>'
    );
    doc.documentElement.dataset.vtjPage = 'home';
    doc.querySelector('div div')!.getBoundingClientRect = () =>
      new DOMRect(left, 0, 80, 30);
    await vi.advanceTimersByTimeAsync(20500);
    expect(await check).toContain(left ? '没有可见内容' : '检测到可见内容');
  }
);

it.each([true, false])(
  '响应式应用复用独立预览，390px 内容可见为 %s',
  async (visible) => {
    vi.useFakeTimers();
    const check = inspectApplication(
      '/preview/',
      'home',
      undefined,
      undefined,
      true
    ).catch((error: Error) => error.message);
    const frame = document.querySelector('iframe')!;
    const doc = frame.contentDocument!;
    doc.write(
      '<html><body><div data-v-app><button>菜单</button></div></body></html>'
    );
    doc.documentElement.dataset.vtjPage = 'home';
    const widths = new Set<string>();
    doc.querySelector('button')!.getBoundingClientRect = () => {
      widths.add(frame.style.width);
      return new DOMRect(
        0,
        0,
        visible || frame.style.width === '1280px' ? 60 : 0,
        40
      );
    };
    await vi.advanceTimersByTimeAsync(23000);
    expect(await check).toContain(
      visible ? '检测到可见内容' : '390px 视口下应用页面没有可见内容'
    );
    expect([...widths]).toEqual(['1280px', '390px']);
  }
);

it('路由已就绪但首页白屏，超时后不能通过', async () => {
  vi.useFakeTimers();
  const check = expect(inspectApplication('/preview/', 'home')).rejects.toThrow(
    '没有可见内容'
  );
  const doc = document.querySelector('iframe')!.contentDocument!;
  doc.write('<html><body><div data-v-app></div></body></html>');
  doc.documentElement.dataset.vtjPage = 'home';
  await vi.advanceTimersByTimeAsync(20100);
  await check;
});

it('只检查同源入口且取消后清理临时预览', async () => {
  await expect(inspectApplication('https://example.org/', '')).rejects.toThrow(
    '同源'
  );
  vi.useFakeTimers();
  const controller = new AbortController();
  const check = expect(
    inspectApplication('/preview/', '', controller.signal)
  ).rejects.toThrow('Aborted');
  controller.abort();
  await vi.advanceTimersByTimeAsync(200);
  await check;
});

it('预览到其他页面不能作为首页证据', async () => {
  vi.useFakeTimers();
  const check = expect(inspectApplication('/preview/', 'home')).rejects.toThrow(
    '指定首页'
  );
  const doc = document.querySelector('iframe')!.contentDocument!;
  doc.write('<html><body></body></html>');
  doc.documentElement.dataset.vtjPage = 'other';
  await vi.advanceTimersByTimeAsync(200);
  await check;
});

it('Access 将整个预览重定向到登录页时立即识别，错误不包含回跳参数', async () => {
  vi.useFakeTimers();
  const check = expect(
    inspectApplication('/web/app/preview/#/', 'home')
  ).rejects.toThrow(/^应用跳转到登录页，请检查 Access 登录流程和首页权限$/);
  const frame = document.querySelector('iframe')!;
  frame.src = '/#/login?r=private';
  await vi.advanceTimersByTimeAsync(200);
  await check;
});

it('导航栏可见但内容页未挂载时验收失败', async () => {
  vi.useFakeTimers();
  const check = expect(inspectApplication('/preview/', 'home')).rejects.toThrow(
    '内容页未挂载'
  );
  const doc = document.querySelector('iframe')!.contentDocument!;
  doc.write(
    '<html><body><div data-v-app><button>菜单</button></div></body></html>'
  );
  doc.documentElement.dataset.vtjPage = 'home';
  doc.documentElement.dataset.vtjMounted = '';
  doc.querySelector('button')!.getBoundingClientRect = () =>
    new DOMRect(0, 0, 60, 40);
  await vi.advanceTimersByTimeAsync(20100);
  await check;
});

it.each(['home', 'wrong', 'splash'])(
  '启动页显示 3 秒后实际跳转到 %s 才判定结果',
  async (destination) => {
    vi.useFakeTimers();
    let settled = false;
    const result = inspectApplication('/preview/', 'splash', undefined, 'home')
      .catch((e: Error) => e.message)
      .finally(() => {
        settled = true;
      });
    const doc = document.querySelector('iframe')!.contentDocument!;
    doc.write('<html><body><div data-v-app><h1>启动</h1></div></body></html>');
    const state = doc.documentElement.dataset;
    state.vtjPage = state.vtjMounted = 'splash';
    doc.querySelector('h1')!.getBoundingClientRect = () =>
      new DOMRect(0, 0, 90, 40);
    await vi.advanceTimersByTimeAsync(3000);
    expect(settled).toBe(false);
    state.vtjPage = destination;
    state.vtjMounted = '';
    await vi.advanceTimersByTimeAsync(1400);
    if (destination === 'home') expect(settled).toBe(false);
    state.vtjMounted = destination;
    await vi.advanceTimersByTimeAsync(20100);
    expect(await result).toContain(
      destination === 'home'
        ? '可见内容'
        : destination === 'wrong'
          ? '跳转目标错误'
          : '未按预期跳转'
    );
  }
);
