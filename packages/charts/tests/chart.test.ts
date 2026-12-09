import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createApp,
  h,
  nextTick,
  reactive,
  ref,
  shallowRef,
  Suspense,
  type App,
  type VNode
} from 'vue';
import { init, registerMap, type ECharts, type EChartsOption } from 'echarts';
import { useResizeObserver } from '@vueuse/core';
import { XChart, XMapChart } from '../src';

vi.mock('echarts', () => ({ init: vi.fn(), registerMap: vi.fn() }));
vi.mock('@vueuse/core', () => ({ useResizeObserver: vi.fn() }));

const chart = {
  on: vi.fn(),
  off: vi.fn(),
  setOption: vi.fn(),
  resize: vi.fn(),
  dispose: vi.fn(),
  showLoading: vi.fn(),
  hideLoading: vi.fn()
};
let app: App | undefined;

function mount(render: () => VNode) {
  const host = document.createElement('div');
  app = createApp({ render });
  app.mount(host);
  return host;
}

function unmount() {
  app?.unmount();
  app = undefined;
}

beforeEach(() => {
  vi.mocked(init).mockReturnValue(chart as unknown as ECharts);
});

afterEach(() => {
  unmount();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('XChart', () => {
  it('初始化实例并同步尺寸、深层配置和事件，卸载时清理资源', async () => {
    const title = reactive({ text: '旧标题' });
    const option = shallowRef<EChartsOption | undefined>({ title });
    const width = ref('60%');
    const chartRef = ref<InstanceType<typeof XChart>>();
    const onClick = vi.fn();
    const host = mount(() =>
      h(XChart, {
        ref: chartRef,
        width: width.value,
        option: option.value,
        onClick
      })
    );
    const element = host.querySelector<HTMLElement>('.x-chart');

    expect(init).toHaveBeenCalledExactlyOnceWith(element);
    expect(element?.style.width).toBe('60%');
    expect(element?.style.height).toBe('400px');
    expect(chartRef.value?.getEChart()).toBe(chart);
    expect(chart.on).toHaveBeenCalledWith('click', onClick);
    expect(chart.setOption).toHaveBeenCalledWith({ title: { text: '旧标题' } });

    title.text = '新标题';
    width.value = '80%';
    await nextTick();
    expect(chart.setOption).toHaveBeenCalledTimes(2);
    expect(chart.setOption).toHaveBeenLastCalledWith({
      title: { text: '新标题' }
    });
    expect(element?.style.width).toBe('80%');

    option.value = undefined;
    await nextTick();
    expect(chart.setOption).toHaveBeenLastCalledWith({});
    expect(init).toHaveBeenCalledOnce();

    unmount();
    expect(chart.off).toHaveBeenCalledExactlyOnceWith('click');
    expect(chart.dispose).toHaveBeenCalledOnce();
  });

  it('合并连续的容器尺寸变化', () => {
    vi.useFakeTimers();
    mount(() => h(XChart));
    const [, resize] = vi.mocked(useResizeObserver).mock.calls[0];
    const observer = {
      observe: vi.fn(),
      unobserve: vi.fn(),
      disconnect: vi.fn()
    };

    expect(chart.setOption).toHaveBeenCalledExactlyOnceWith({});
    resize([], observer);
    vi.advanceTimersByTime(100);
    resize([], observer);
    vi.advanceTimersByTime(149);
    expect(chart.resize).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);
    expect(chart.resize).toHaveBeenCalledOnce();
  });
});

describe('XMapChart', () => {
  it('注册内联 GeoJSON 并将地图名应用到 geo 和地图系列', async () => {
    const geoJson = { type: 'FeatureCollection', features: [] };
    const option = { geo: {}, series: [{ type: 'map' }, { type: 'bar' }] };
    const onReady = vi.fn();
    const chartRef = ref<InstanceType<typeof XMapChart>>();
    const host = mount(() =>
      h(Suspense, null, {
        default: () =>
          h(XMapChart, {
            ref: chartRef,
            name: 'city',
            geoJson,
            option,
            onReady
          })
      })
    );

    await vi.waitFor(() =>
      expect(onReady).toHaveBeenCalledExactlyOnceWith(geoJson)
    );
    expect(registerMap).toHaveBeenCalledExactlyOnceWith('city', geoJson);
    expect(chart.setOption).toHaveBeenLastCalledWith({
      geo: { map: 'city' },
      series: [{ type: 'map', map: 'city' }, { type: 'bar' }]
    });
    expect(chartRef.value?.getEChart()).toBe(chart);
    expect(host.querySelector('.x-chart.x-map-chart')).toBeInstanceOf(
      HTMLElement
    );
  });

  it('远程地图加载失败时结束加载状态，后续有效数据仍可注册', async () => {
    const initial = { type: 'FeatureCollection', features: [] };
    const remote = {
      type: 'FeatureCollection',
      features: [],
      name: '远程地图'
    };
    const fetchMap = vi
      .fn()
      .mockRejectedValueOnce(new Error('网络不可用'))
      .mockResolvedValueOnce(new Response(JSON.stringify(remote)));
    vi.stubGlobal('fetch', fetchMap);
    const geoJson = shallowRef<string | object>(initial);
    const name = ref('city');
    const onReady = vi.fn();
    mount(() =>
      h(Suspense, null, {
        default: () =>
          h(XMapChart, { name: name.value, geoJson: geoJson.value, onReady })
      })
    );
    await vi.waitFor(() =>
      expect(onReady).toHaveBeenCalledExactlyOnceWith(initial)
    );
    chart.showLoading.mockClear();
    chart.hideLoading.mockClear();

    geoJson.value = '/maps/missing.json';
    await vi.waitFor(() => expect(chart.hideLoading).toHaveBeenCalledOnce());
    expect(fetchMap).toHaveBeenNthCalledWith(1, '/maps/missing.json');
    expect(chart.showLoading).toHaveBeenCalledOnce();
    expect(registerMap).toHaveBeenCalledOnce();
    expect(onReady).toHaveBeenCalledOnce();

    name.value = 'remote-city';
    geoJson.value = '/maps/remote.json';
    await vi.waitFor(() => expect(onReady).toHaveBeenNthCalledWith(2, remote));
    expect(fetchMap).toHaveBeenNthCalledWith(2, '/maps/remote.json');
    expect(registerMap).toHaveBeenNthCalledWith(2, 'remote-city', remote);
    expect(chart.hideLoading).toHaveBeenCalledTimes(2);
  });
});
