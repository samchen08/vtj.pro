import {
  type ApiSchema,
  type MetaSchema,
  type DataSourceSchema
} from '@vtj/core';
import {
  type IRequestConfig,
  merge,
  pathToRegexp,
  pathToRegexpMatch,
  url as urlUtil,
  formDataToJson,
  logger,
  isUrl
} from '@vtj/utils';
import {
  parseExpression,
  isJSFunction,
  parseFunction,
  getMock
} from '../utils';
import { type ProvideAdapter } from './defaults';

export function createSchemaApi(schema: ApiSchema, adapter: ProvideAdapter) {
  const { jsonp, request } = adapter;
  if (schema.method === 'jsonp') {
    return (query: Record<string, any> = {}) =>
      jsonp(schema.url, {
        ...schema.jsonpOptions,
        query
      });
  } else {
    const headers = schema.headers
      ? parseExpression(schema.headers, {}, true)
      : undefined;
    const config: IRequestConfig = {
      url: schema.url,
      method: schema.method,
      settings: {
        ...schema.settings,
        headers
      }
    };
    return (data: any, opts?: IRequestConfig) => {
      delete config.data;
      return request.send(merge(config, opts || {}, { data }));
    };
  }
}

export function createMetaApi(meta: MetaSchema, adapter: ProvideAdapter) {
  const { metaQuery } = adapter;
  if (!metaQuery) return undefined;
  const { code, queryCode } = meta;
  return (data: any, opts?: IRequestConfig) => {
    if (!metaQuery) {
      console.warn('adapter.metaQuery is not defined!');
      return;
    }
    return metaQuery(code, queryCode, data, opts);
  };
}

export function createSchemaApis(
  apis: ApiSchema[] = [],
  meta: MetaSchema[] = [],
  adapter: ProvideAdapter
) {
  const result: Record<string, any> = {};
  for (const api of apis) {
    const handler = createSchemaApi(api, adapter);
    result[api.id] = handler;
    result[api.name] = handler;
  }
  for (const item of meta) {
    result[item.id] = createMetaApi(item, adapter);
  }
  return result;
}

export async function mockApis(
  schemas: ApiSchema[] = [],
  global: any = globalThis
) {
  const Mock = getMock(global);
  if (Mock) {
    mockCleanup(global);
    schemas.forEach((n) => mockApi(Mock, n));
  }
}

export function createMock(source: DataSourceSchema, global: any = globalThis) {
  const mockTemplate =
    isJSFunction(source.mockTemplate) && source.mockTemplate.value
      ? parseFunction(source.mockTemplate, {}, true)
      : undefined;
  const Mock = getMock(global);
  return async (...args: any[]) => {
    let template = {};
    if (mockTemplate) {
      try {
        template = await mockTemplate.apply(mockTemplate, args);
      } catch (e) {
        logger.warn('模拟数据模版异常', e);
      }
    }
    return Mock?.mock(template);
  };
}

export interface MockCallbackOptions {
  /**
   * 请求url
   */
  url: string;
  /**
   * 请求方法类型
   */
  type: string;
  /**
   * 发送数据 playload
   */
  body: string | FormData;
  /**
   * url路径参数，/api/:id  =>  {id}
   */
  query?: Record<string, any>;
  /**
   * url 查询参数，/api/332?name=abc => {name:'abc}
   */
  params?: Record<string, any>;

  /**
   * 发送数据， body 转 json
   */
  data?: any;
}

export function mockApi(Mock: any, schema: ApiSchema) {
  if (!schema.mock) return;
  const { url, mockTemplate, method = 'get', settings = {} } = schema;
  if (url && mockTemplate) {
    try {
      const path = isUrl(url) ? new URL(url).pathname : url;
      const pathRegexp = pathToRegexp(`(.*)${path}`, [], { end: false });
      const regexp = new RegExp(
        pathRegexp.source + '([?#].*)?$',
        pathRegexp.flags
      );
      const match = pathToRegexpMatch(path, { decode: decodeURIComponent });
      const handler = parseExpression(mockTemplate, {}, true, false, false, {
        source: 'api',
        name: schema.name,
        field: 'mockTemplate.value'
      });

      Mock.mock(
        regexp,
        method.toLowerCase(),
        (options: MockCallbackOptions) => {
          // 保持模拟拦截，模板无效时也不能将请求发往真实接口。
          if (!handler) return null;
          const query = urlUtil.parse(options.url) || {};
          const type = settings.type || 'form';
          let data =
            options.body instanceof FormData
              ? formDataToJson(options.body)
              : options.body;

          if (typeof data === 'string') {
            if (type === 'json') {
              try {
                data = JSON.parse(data);
              } catch (e) {
                console.warn('[Mock.mock]', e);
              }
            } else {
              data = urlUtil.parse(data);
            }
          }
          const oPath = isUrl(options.url)
            ? new URL(options.url).pathname
            : options.url.split('?')[0];
          const params = (match(oPath) as any)?.params;
          Object.assign(options, { data, params, query });
          try {
            return Mock.mock(handler(options));
          } catch (e) {
            console.warn('[mockApi]', regexp, options, e);
            return null;
          }
        }
      );
    } catch (e) {
      console.warn('mockApi', e);
    }
  }
}

export function mockCleanup(global: any = globalThis) {
  // 清除已设置的模拟数据配置
  const Mock = getMock(global);
  if (Mock) {
    (Mock as any)._mocked = {};
  }
}
