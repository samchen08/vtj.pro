import { AxiosError, type AxiosAdapter } from 'axios';
import { afterEach, describe, expect, test, vi } from 'vitest';
import {
  LOCAL_REQUEST_ID,
  Request,
  type IRequestSkipWarn
} from '../src/request';

function reply(
  config: Parameters<AxiosAdapter>[0],
  data: unknown = { data: 'ok' },
  status = 200
) {
  return { config, data, status, statusText: String(status), headers: {} };
}

describe('Request 请求流水线', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  test('先编码路径参数，再生成代理目标和查询参数', async () => {
    const adapter = vi.fn<AxiosAdapter>(async (config) => reply(config));
    const request = new Request({
      adapter,
      settings: {
        proxy: true,
        injectHeaders: true,
        headers: (id, config) => ({ 'X-Query-Path': `${config.url}:${id}` })
      }
    });

    await expect(
      request.send({
        url: '/catalog/:category',
        params: { category: 'home & garden' },
        data: { page: 1, keyword: 'pot' },
        query: { page: 2 },
        settings: { proxyPath: '/gateway/proxy' }
      })
    ).resolves.toBe('ok');

    const [config] = adapter.mock.calls[0];
    expect(config.url).toBe('/gateway/proxy');
    expect(config.params).toEqual({ page: 2, keyword: 'pot' });
    expect(config.headers.get('Target')).toBe(
      `${location.origin}/catalog/home%20%26%20garden`
    );
    expect(config.headers.get('X-Query-Path')).toMatch(
      /^\/catalog\/:category:.+$/
    );
  });

  test('按 Content-Type 序列化 JSON 和表单，并保留查询参数', async () => {
    const adapter = vi.fn<AxiosAdapter>(async (config) => reply(config));
    const request = new Request({ adapter, settings: { type: 'json' } });
    const data = { name: 'a & b', count: 0, enabled: false };

    await request.send({ url: '/catalog', method: 'POST', data });
    await request.send({
      url: '/catalog',
      method: 'patch',
      data,
      query: { preview: true },
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' }
    });

    const [[json], [form]] = adapter.mock.calls;
    expect(json.headers.get('Content-Type')).toBe('application/json');
    expect(JSON.parse(json.data)).toEqual(data);
    expect(form.headers.get('Content-Type')).toBe(
      'application/x-www-form-urlencoded'
    );
    expect(Object.fromEntries(new URLSearchParams(form.data))).toEqual({
      name: 'a & b',
      count: '0',
      enabled: 'false'
    });
    expect(form.params).toEqual({ preview: true });
  });

  test('保留已有 FormData 的文件和重复字段，并将普通对象转成 FormData', async () => {
    const adapter = vi.fn<AxiosAdapter>(async (config) => reply(config));
    const request = new Request({ adapter, settings: { type: 'data' } });
    const file = new File(['hello'], 'note.txt', { type: 'text/plain' });
    const data = new FormData();
    data.append('file', file);
    data.append('tag', 'draft');
    data.append('tag', 'internal');

    await request.send({ url: '/files', method: 'post', data });
    await request.send({
      url: '/files',
      method: 'put',
      data: { file, sequence: 0 }
    });

    const [[upload], [update]] = adapter.mock.calls;
    expect(upload.data).toBe(data);
    expect(upload.data.getAll('tag')).toEqual(['draft', 'internal']);
    expect(upload.data.get('file')).toBe(file);
    expect(update.data).toBeInstanceOf(FormData);
    expect(update.data.get('file')).toBe(file);
    expect(update.data.get('sequence')).toBe('0');
  });

  test('取消指定请求后等待其余请求完成，再关闭加载提示', async () => {
    vi.useFakeTimers();
    const showLoading = vi.fn();
    const hideLoading = vi.fn();
    const adapter = vi
      .fn<AxiosAdapter>()
      .mockImplementationOnce((config) =>
        config.cancelToken!.promise.then((reason) => {
          throw reason;
        })
      )
      .mockImplementationOnce(
        (config) =>
          new Promise((resolve) => {
            setTimeout(() => resolve(reply(config)), 150);
          })
      );
    const request = new Request({
      adapter,
      settings: { loading: true, showLoading, hideLoading }
    });

    const first = request.send({ url: '/first' });
    const [firstId] = Object.keys(request.records);
    const second = request.send({ url: '/second' });
    const cancelled = expect(first).rejects.toMatchObject({
      code: 'ERR_CANCELED',
      message: '取消首个请求'
    });

    await vi.advanceTimersByTimeAsync(99);
    expect(showLoading).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(showLoading).toHaveBeenCalledTimes(1);

    request.cancel(firstId, '取消首个请求');
    await cancelled;
    await vi.advanceTimersByTimeAsync(0);
    expect(
      Object.values(request.records).map(({ config }) => config.url)
    ).toEqual(['/second']);
    expect(hideLoading).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(50);
    await expect(second).resolves.toBe('ok');
    expect(request.records).toEqual({});
    expect(hideLoading).toHaveBeenCalledTimes(1);
    expect(request.isLoading).toBe(false);
  });

  test('业务校验失败和 HTTP 错误都向调用方返回原始错误', async () => {
    const showError = vi.fn();
    const invalid = { code: 'invalid', msg: '库存不足' };
    const body = { message: '服务不可用' };
    const adapter = vi
      .fn<AxiosAdapter>()
      .mockImplementationOnce(async (config) => reply(config, invalid))
      .mockImplementationOnce(async (config) => {
        throw new AxiosError(
          'HTTP 503',
          'ERR_BAD_RESPONSE',
          config,
          undefined,
          reply(config, body, 503)
        );
      });
    const request = new Request({ adapter });
    const settings = { failMessage: true, showError };

    await expect(
      request.send({
        url: '/orders',
        settings: { ...settings, validSuccess: true, validate: () => false }
      })
    ).rejects.toBe(invalid);
    expect(showError).toHaveBeenLastCalledWith('库存不足', invalid);

    const httpRequest = new Request({ adapter, settings });
    const result = httpRequest.send({ url: '/orders' });
    await expect(result).rejects.toMatchObject({
      code: 'ERR_BAD_RESPONSE',
      response: { status: 503, data: body }
    });
    expect(showError).toHaveBeenLastCalledWith(
      '服务不可用',
      expect.any(AxiosError)
    );
  });

  test('移除拦截器后，后续请求和响应不再被改写', async () => {
    const adapter = vi.fn<AxiosAdapter>(async (config) => reply(config));
    const request = new Request({ adapter });
    const stopRequest = request.useRequest((config) => {
      config.headers.set('X-Trace', 'enabled');
      return config;
    });
    const stopResponse = request.useResponse((response) => ({
      ...response,
      data: { data: 'intercepted' }
    }));

    await expect(request.send({ url: '/catalog' })).resolves.toBe(
      'intercepted'
    );
    expect(adapter.mock.calls[0][0].headers.get('X-Trace')).toBe('enabled');

    stopRequest();
    stopResponse();

    await expect(request.send({ url: '/catalog' })).resolves.toBe('ok');
    expect(adapter.mock.calls[1][0].headers.has('X-Trace')).toBe(false);
  });

  test('确认业务警告后按原路径、查询参数和请求体重发一次', async () => {
    const warning = { code: 'review', msg: '确认覆盖草稿' };
    const adapter = vi
      .fn<AxiosAdapter>(async (config) => reply(config))
      .mockImplementationOnce(async (config) => reply(config, warning));
    const callback = vi.fn();
    const complete = vi.fn();
    let confirm: () => void;
    const executor = vi.fn<IRequestSkipWarn['executor']>((resolve) => {
      confirm = () => resolve(undefined);
    });
    const request = new Request({
      adapter,
      settings: {
        type: 'json',
        skipWarn: {
          code: 'review',
          name: 'confirmed',
          executor,
          callback,
          complete
        }
      }
    });

    const result = request.send({
      url: '/drafts/:id',
      method: 'put',
      headers: { 'X-Trace': 'draft' },
      params: { id: 5 },
      query: { revision: 1, tags: ['draft', 'review'] },
      data: { title: 'New title' }
    });
    await vi.waitFor(() => expect(executor).toHaveBeenCalledTimes(1));
    expect(adapter).toHaveBeenCalledTimes(1);
    expect(callback).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ data: warning })
    );
    expect(complete).not.toHaveBeenCalled();

    confirm!();

    await expect(result).resolves.toBe('ok');
    await vi.waitFor(() => expect(complete).toHaveBeenCalledTimes(1));
    expect(adapter).toHaveBeenCalledTimes(2);
    const [[first], [second]] = adapter.mock.calls;
    expect(first.params).toEqual({ revision: 1, tags: ['draft', 'review'] });
    expect(JSON.parse(first.data)).toEqual({ title: 'New title' });
    expect(JSON.parse(second.data)).toEqual({
      title: 'New title',
      confirmed: true
    });
    expect(second).toMatchObject({
      url: '/drafts/5',
      method: 'put',
      params: first.params
    });
    expect(second.headers.get('X-Trace')).toBe('draft');
    expect(first.headers.get(LOCAL_REQUEST_ID)).toEqual(expect.any(String));
    expect(second.headers.get(LOCAL_REQUEST_ID)).not.toBe(
      first.headers.get(LOCAL_REQUEST_ID)
    );
    expect(request.records).toEqual({});
  });

  test('GET 确认重发时在原查询参数上追加确认标记', async () => {
    const adapter = vi
      .fn<AxiosAdapter>(async (config) => reply(config))
      .mockImplementationOnce(async (config) =>
        reply(config, { code: 'review' })
      );
    const request = new Request({
      adapter,
      settings: {
        skipWarn: { code: 'review', executor: (resolve) => resolve(undefined) }
      }
    });

    await expect(
      request.send({
        url: '/drafts',
        data: { revision: 0, format: 'short' },
        query: { revision: 1, include: 'author' }
      })
    ).resolves.toBe('ok');

    expect(adapter).toHaveBeenCalledTimes(2);
    const [[first], [second]] = adapter.mock.calls;
    expect(first.params).toEqual({
      revision: 1,
      format: 'short',
      include: 'author'
    });
    expect(second.params).toEqual({ ...first.params, skipWarn: true });
  });

  test('更换警告处理器后，取消确认会拒绝原请求', async () => {
    const adapter = vi
      .fn<AxiosAdapter>()
      .mockImplementationOnce(async (config) =>
        reply(config, { code: 'old', data: '继续' })
      )
      .mockImplementationOnce(async (config) => reply(config, { code: 'new' }));
    const previous = vi.fn<IRequestSkipWarn['executor']>((resolve) => {
      resolve(undefined);
    });
    const complete = vi.fn();
    const error = new Error('用户取消确认');
    const request = new Request({
      adapter,
      settings: { skipWarn: { code: 'old', executor: previous } }
    });
    request.setConfig({
      settings: {
        skipWarn: {
          code: 'new',
          executor: (_, reject) => reject(error),
          complete
        }
      }
    });

    await expect(request.send({ url: '/drafts' })).resolves.toBe('继续');
    expect(previous).not.toHaveBeenCalled();
    await expect(request.send({ url: '/drafts' })).rejects.toBe(error);
    await vi.waitFor(() => expect(complete).toHaveBeenCalledTimes(1));
    expect(adapter).toHaveBeenCalledTimes(2);
    expect(request.records).toEqual({});
  });
});
