import { afterEach, describe, expect, it, vi } from 'vitest';
import { TOOL_CONFIGS } from '../../src/managers/built-in/tools';
import { executeTool } from '../../src/components/widgets/agent/utils/toolExecutor';
import { validatePlan } from '../../src/components/widgets/agent/utils/plan';
import {
  blockInputContext,
  readBackSource,
  sourceError
} from '../../src/components/widgets/agent/utils/verification';

const tool = (name: string) => TOOL_CONFIGS.find((item) => item.name === name)!;
const api = { name: 'orders', url: '/orders', mock: true };
const template = { type: 'JSFunction', value: '() => ({ total: 3 })' };
const edit = { id: 'edit', type: 'diff' as const, description: '调整订单列表' };

afterEach(() => {
  vi.useRealTimers();
  document.body.innerHTML = '';
});

describe('写入验证', () => {
  it.each(['setApi', 'setApis'])(
    '%s 规划时区分更新模拟数据与仅切换开关',
    (toolName) => {
      const step = {
        ...edit,
        type: 'tool_call' as const,
        toolName,
        description: '更新接口模拟数据',
        parameters: toolName === 'setApi' ? [api] : [[api]]
      };
      const plan = { intent: 'test', safety: 'write' as const, steps: [step] };
      expect(validatePlan(plan)[0].message).toContain('mockTemplate');
      step.description = '启用已有模拟，保留 mockTemplate';
      expect(validatePlan(plan)).toEqual([]);
    }
  );

  it('用明确字段阻止遗漏模板和旧模板，支持任意语言的需求', () => {
    const step = {
      id: 'api',
      type: 'tool_call' as const,
      toolName: 'setApi',
      description: 'Update totals',
      verify: ['total'],
      parameters: [{ ...api, mockTemplate: template }]
    };
    const plan = { intent: 'change', safety: 'write' as const, steps: [step] };
    expect(validatePlan(plan)).toEqual([]);
    step.verify = ['total'];
    const similar = {
      ...step,
      parameters: [
        {
          ...api,
          mockTemplate: { ...template, value: '() => ({ subtotal: 3 })' }
        }
      ]
    };
    expect(validatePlan({ ...plan, steps: [similar] })[0].message).toContain(
      'total'
    );
    step.verify = ['subtotal'];
    expect(validatePlan(plan)[0].message).toContain('subtotal');
  });

  it('校对实际返回及项目配置，不把未变化或批量部分写入当成已更新', async () => {
    const config = { ...api, mockTemplate: template };
    const execute = vi.fn(async () => [config]);
    const engine = {
      toolRegistry: { execute },
      project: { value: { apis: [config] } }
    } as any;
    const same = await executeTool(engine, 'setApis', [[config]]);
    expect(same.verification?.evidence).toContain('配置未变化');
    expect(same.verification?.evidence).not.toContain('total');
    const other = { ...config, name: 'stats' };
    const partial = await executeTool(engine, 'setApis', [[config, other]]);
    expect(partial.success).toBe(false);
    expect(partial.verification?.passed).toBe(false);
    const stale = {
      ...config,
      mockTemplate: { ...template, value: '() => 0' }
    };
    execute.mockResolvedValueOnce([stale]);
    expect((await executeTool(engine, 'setApi', [config])).error).toContain(
      'mockTemplate'
    );
    engine.project.value.apis = [stale];
    expect((await executeTool(engine, 'setApi', [config])).error).toContain(
      'mockTemplate'
    );
  });

  it('检查原始修改和保存后源码，拒绝空改动和缺少保留项', () => {
    const before = '<div>列表</div>';
    expect(sourceError(edit, before, before)).toContain('相同');
    expect(sourceError(edit, before, '<!--修改-->\n' + before)).toContain(
      '注释'
    );
    expect(
      sourceError({ ...edit, verify: ['OrderList'] }, before, '<div>新</div>')
    ).toContain('OrderList');
    expect(
      sourceError({ ...edit, verify: ['OrderList'] }, before, '<OrderList/>')
    ).toBeUndefined();
    expect(
      validatePlan({
        intent: '修改',
        safety: 'write',
        steps: [{ ...edit, verify: [' '] }]
      })
    ).toHaveLength(1);
  });

  it('按引用去重读取子区块实际声明，未定义输入也明确提供给 Editor', async () => {
    const getFile = vi.fn(async (id: string) => ({
      id,
      name: id,
      props: id === 'A' ? ['data', { name: 'mode' }] : []
    }));
    const block = (id: string) => ({
      name: id,
      from: { type: 'Schema' as const, id }
    });
    const prompt = await blockInputContext(
      {
        project: { value: { getBlock: () => true, toDsl: () => ({}) } },
        service: { getFile }
      } as any,
      [block('A'), { name: 'div', children: [block('A'), block('B')] }]
    );
    expect(getFile).toHaveBeenCalledTimes(2);
    expect(prompt).toContain('"props":["data","mode"]');
    expect(prompt).toContain('"props":[]');
  });

  it('等待异步落盘，排除版本时间差，不能用其他文件的结果通过验证', async () => {
    vi.useFakeTimers();
    const saved = { id: 'p', name: 'Page', nodes: [], __VERSION__: '2' };
    const getFile = vi
      .fn()
      .mockResolvedValueOnce({ ...saved, nodes: [{}] })
      .mockResolvedValue(saved);
    const engine = {
      current: { value: { id: 'p' } },
      project: { value: { toDsl: () => ({}) } },
      service: { getFile, genVueContent: vi.fn(async () => '<div/>') }
    } as any;
    const result = readBackSource(engine, { ...saved, __VERSION__: 'version' });
    await vi.runAllTimersAsync();
    await expect(result).resolves.toBe('<div/>');
    expect(getFile).toHaveBeenCalledTimes(2);
    engine.current.value.id = 'other';
    await expect(readBackSource(engine, saved)).rejects.toThrow('切换');
    engine.current.value.id = 'p';
    getFile.mockResolvedValue(null);
    const failed = expect(readBackSource(engine, saved)).rejects.toThrow(
      '不一致'
    );
    await vi.runAllTimersAsync();
    await failed;
  });

  it('规划前可跨文件只读检查，不改变焦点，也不能访问项目外文件', async () => {
    const engine = { current: { value: { id: 'page' } } };
    const getFile = vi.fn(async () => ({ id: 'block' }));
    const read = tool('getFileContent').createHandler({
      engine,
      project: { getFile: (id: string) => id === 'block', toDsl: () => ({}) },
      service: { getFile, genVueContent: async () => '<OrderList/>' }
    } as any);
    await expect(read('block')).resolves.toContain('OrderList');
    await expect(read('foreign')).rejects.toThrow();
    expect(getFile).toHaveBeenCalledTimes(1);
    expect(engine.current.value.id).toBe('page');
  });
});

describe('预览检查', () => {
  const check = tool('getPreviewValidation').createHandler({
    engine: {
      current: { value: { id: 'page' } },
      simulator: { contentWindow: window }
    }
  } as any);
  const target = {
    fileId: 'page',
    selector: '.card',
    count: 2,
    layout: 'row',
    text: '已提交'
  };

  it('检查可见文字、数量、横排，不泄漏其他内容或把隐藏节点当成成功', async () => {
    document.body.innerHTML = '<div class="card"></div>'.repeat(3);
    const nodes = Array.from(document.querySelectorAll<HTMLElement>('.card'));
    nodes.forEach((node, i) => {
      node.innerText = i === 0 ? '已提交' : '其他内容';
      node.getBoundingClientRect = () => new DOMRect(i * 110, 0, 100, 80);
    });
    nodes[2].style.opacity = '0';
    const result = await check(target);
    expect(result.visibleCount).toBe(2);
    expect(JSON.stringify(result)).not.toContain('其他内容');
    vi.useFakeTimers();
    const mismatch = expect(check({ ...target, text: '提交' })).rejects.toThrow(
      '文字'
    );
    await vi.runAllTimersAsync();
    await mismatch;
    nodes[1].getBoundingClientRect = () => new DOMRect(20, 0, 100, 80);
    const overlap = expect(check(target)).rejects.toThrow('重叠');
    await vi.runAllTimersAsync();
    await overlap;
  });

  it('拒绝跨文件检查、空条件和任意属性选择器', async () => {
    await expect(check({ ...target, fileId: 'another' })).rejects.toThrow(
      '目标文件'
    );
    await expect(check({ fileId: 'page', selector: 'div' })).rejects.toThrow(
      '无效'
    );
    await expect(
      check({ ...target, selector: 'input[value]' })
    ).rejects.toThrow('无效');
  });
});
