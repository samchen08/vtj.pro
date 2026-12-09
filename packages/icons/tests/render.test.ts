import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createApp,
  h,
  nextTick,
  reactive,
  ref,
  type App,
  type VNode
} from 'vue';
import {
  Fixed,
  IconsPlugin,
  Setting,
  VtjIconSetting,
  icons,
  svgIcons
} from '../src';
import { install } from '../src/install';

const apps: App[] = [];
afterEach(() => apps.splice(0).forEach((app) => app.unmount()));

function mount(render: () => VNode) {
  const host = document.createElement('div');
  const app = createApp({ render });
  app.mount(host);
  apps.push(app);
  return host;
}

describe('图标渲染', () => {
  it('图标库中每个生成的 SVG 都渲染有效路径并继承当前颜色', () => {
    const entries = Object.entries(svgIcons);
    const host = mount(() =>
      h(
        'div',
        entries.map(([name, icon]) => h(icon, { key: name, 'data-icon': name }))
      )
    );
    const svgs = Array.from(host.querySelectorAll('svg'));

    expect(svgs.map((svg) => svg.dataset.icon)).toEqual(Object.keys(svgIcons));
    for (const svg of svgs) {
      expect(svg.namespaceURI).toBe('http://www.w3.org/2000/svg');
      expect(svg.getAttribute('viewBox')).toBe('0 0 1024 1024');
      expect(svg.getAttribute('width')).toBe('1em');
      expect(svg.getAttribute('height')).toBe('1em');
      const paths = svg.querySelectorAll('path');
      expect(paths.length).toBeGreaterThan(0);
      for (const path of paths) {
        expect(path.getAttribute('d')).toMatch(/^\s*m/i);
        expect(path.getAttribute('fill')).toBe('currentColor');
      }
    }
  });

  it('多路径 SVG 按位置应用自定义颜色并响应更新', async () => {
    const colors = ref(['tomato', 'royalblue']);
    const host = mount(() =>
      h(Fixed, { colors: colors.value, role: 'img', 'aria-label': '固定' })
    );
    const fills = () =>
      Array.from(host.querySelectorAll('path'), (path) =>
        path.getAttribute('fill')
      );

    expect(
      host.querySelector('svg[role="img"]')?.getAttribute('aria-label')
    ).toBe('固定');
    expect(fills()).toEqual(['tomato', 'royalblue', 'currentColor']);

    colors.value = ['seagreen'];
    await nextTick();

    expect(fills()).toEqual(['seagreen', 'currentColor', 'currentColor']);
  });

  it('字体图标渲染正确的类名并透传属性', () => {
    const state = reactive({ icon: VtjIconSetting });
    const host = mount(() =>
      h(state.icon, { class: 'toolbar-icon', 'aria-hidden': 'true' })
    );

    expect(state.icon).toBe(VtjIconSetting);
    const icon = host.querySelector('i.vtj-icon-setting.toolbar-icon');
    expect(icon?.getAttribute('aria-hidden')).toBe('true');
  });
});

describe('图标插件安装', () => {
  it.each([
    { entry: 'ESM', primary: IconsPlugin, secondary: install },
    { entry: 'UMD', primary: install, secondary: IconsPlugin }
  ])(
    '$entry 入口按应用注册图标，重复安装保持幂等',
    ({ primary, secondary }) => {
      const app = createApp({});
      const register = vi.spyOn(app, 'component');

      app.use(primary);
      secondary(app);
      primary(app);

      expect(register).toHaveBeenCalledTimes(Object.keys(icons).length);
      expect(app.component('Fixed')).toBe(Fixed);
      expect(app.component('VtjIconSetting')).toBe(VtjIconSetting);
      expect(app.component('Setting')).toBe(Setting);

      const anotherApp = createApp({});
      anotherApp.use(primary);
      expect(anotherApp.component('Fixed')).toBe(Fixed);
    }
  );
});
