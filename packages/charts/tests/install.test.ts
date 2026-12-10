import { expect, test, vi } from 'vitest';
import { createApp } from 'vue';
import { install, XChart, XMapChart } from '../src/install';

test('安装插件时只注册一次图表组件', () => {
  const app = createApp({});
  const component = vi.spyOn(app, 'component');

  install(app);
  install(app);

  expect(component).toHaveBeenCalledTimes(2);
  expect(app.component('XChart')).toBe(XChart);
  expect(app.component('XMapChart')).toBe(XMapChart);
});
