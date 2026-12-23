import type { ConfigError } from '@vtj/renderer';
import { cloneDeep } from '@vtj/utils';
import type { Engine } from '../../../../framework';
import { sameJson } from './directTool';
import { functionError, globalTools } from './verification';
import type { ToolCall } from './outputParser';

/** 只信任渲染器定位的字段。模型不能借修复新增接口、改 URL 或关闭模拟。 */
export function configRepair(engine: Engine, error: ConfigError) {
  const project = engine.project.value;
  const { origin, info } = error;
  if (!project || !info) return;
  const action =
    origin.source === 'api' ? 'setApi' : globalTools.get(origin.field);
  if (!action || !engine.toolRegistry.get(action)) return;
  const findApi = () =>
    origin.source === 'api'
      ? project.apis.filter((api) => api.name === origin.name)
      : [];
  const matches = findApi();
  const api = matches.length === 1 ? cloneDeep(matches[0]) : undefined;
  const read = () => {
    if (origin.source === 'api') {
      const matches = findApi();
      return matches.length === 1 && matches[0].mock
        ? matches[0].mockTemplate
        : undefined;
    }
    if (origin.field !== 'css') return project.globals[origin.field];
  };
  const current = read();
  if (current?.type !== 'JSFunction' || current.value !== info) return;
  const before = cloneDeep(current);
  const input = api
    ? { name: api.name, url: api.url, mockTemplate: before }
    : info;
  const hint = engine.toolRegistry.get(action)?.description;
  const prompt = `${hint || ''}\n仅修复以下配置函数，保留原有功能和其他字段。只输出 json 代码块，将函数源码修正后按此格式提交：\n${JSON.stringify({ action, parameters: [input] })}`;
  return {
    prompt,
    action,
    unchanged: () =>
      engine.project.value === project &&
      sameJson(read(), before) &&
      (!api || sameJson(findApi(), [api])),
    applied: (parameters: unknown[]) =>
      api
        ? sameJson(findApi(), [{ ...api, ...(parameters[0] as object) }])
        : read()?.type === 'JSFunction' && read()?.value === parameters[0],
    prepare(call?: ToolCall): unknown[] | undefined {
      if (call?.action !== action || call.parameters.length !== 1) return;
      const [param] = call.parameters;
      const value = api ? param?.mockTemplate?.value : param;
      if (
        typeof value !== 'string' ||
        value === info ||
        functionError(value, !api)
      )
        return;
      if (!api) return [value];
      if (param.name !== api.name || param.mockTemplate.type !== 'JSFunction')
        return;
      const next = { ...api, mockTemplate: { ...before, value } };
      // 允许重复提交未变化的元数据，但从项目快照构造实际参数。
      if (
        !sameJson(
          {
            ...next,
            ...param,
            mockTemplate: { ...before, ...param.mockTemplate }
          },
          next
        )
      )
        return;
      return [
        {
          id: api.id,
          name: api.name,
          url: api.url,
          mockTemplate: next.mockTemplate
        }
      ];
    }
  };
}

/** 忽略刷新产生的堆栈位置和资源版本变化。 */
export function runtimeFingerprint(message: string, error?: ConfigError) {
  return JSON.stringify([
    error?.origin,
    error?.name,
    error?.message ??
      message.split(/\n请检查代码并修复|\n---|\n\s*at /)[0].trim()
  ]);
}
