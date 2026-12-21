/**
 * 工具执行器
 * 封装 engine.toolRegistry.execute 的调用，提供超时、取消（AbortSignal）、错误处理和结果格式化
 */

import { cloneDeep } from '@vtj/utils';
import { inspectPreview } from './autoPreview';
import type { Engine } from '../../../../framework';
import type { PlanStep, VerificationResult } from '../types/agent';
import {
  apiInputError,
  apiInputs,
  verifyApis,
  verification
} from './verification';

export interface ToolExecResult {
  success: boolean;
  action: string;
  result?: any;
  error?: string;
  /** 执行耗时(ms) */
  duration: number;
  verification?: VerificationResult;
}

/**
 * 执行单个工具调用
 *
 * @param engine   设计器引擎实例
 * @param action   工具名称
 * @param parameters 工具参数数组
 * @param timeoutMs 超时时间(ms)，默认 30000
 * @param signal   取消信号（用户中止工作流时立即中断等待中的工具调用）
 */
export async function executeTool(
  engine: Engine,
  action: string,
  parameters: any[],
  timeoutMs: number = 30000,
  signal?: AbortSignal,
  step?: PlanStep
): Promise<ToolExecResult> {
  const startTime = Date.now();

  // 信号已中止时不再启动工具执行
  if (signal?.aborted) {
    return { success: false, action, error: 'Aborted', duration: 0 };
  }

  const inputs = cloneDeep(apiInputs(action, parameters));
  const stage =
    action === 'getPreviewValidation'
      ? 'preview'
      : action === 'setApi' || action === 'setApis'
        ? 'api'
        : action === 'refresh'
          ? 'runtime'
          : undefined;
  try {
    const before = inputs.map((api) =>
      cloneDeep(
        engine.project.value?.apis.find((item) => item.name === api?.name)
      )
    );
    if (stage === 'api') {
      if (!inputs.length) throw new Error('缺少待写入的接口');
      const issue = step && apiInputError(step, inputs);
      if (issue) throw new Error(issue);
      for (const [index, api] of inputs.entries()) {
        if (api.mock && !api.mockTemplate && !before[index]?.mockTemplate) {
          throw new Error(`${api.name} 启用模拟数据需要有效的 mockTemplate`);
        }
      }
    }
    // 独立刷新同样查看当前画面。写入内的刷新没有 step，由写入流程在读回后核对。
    const target =
      action === 'refresh' && step?.toolName === 'refresh'
        ? engine.current?.value?.toDsl()
        : undefined;
    const previous = target && engine.simulator?.rendered?.value;
    if (target && step?.target && step.target !== target.id) {
      throw new Error('当前文件与刷新目标不一致');
    }
    const result = await withTimeout(
      engine.toolRegistry.execute(action, parameters),
      timeoutMs,
      signal
    );
    const duration = Date.now() - startTime;
    const output: ToolExecResult = { success: true, action, result, duration };
    if (stage === 'api') {
      const evidence = verifyApis(
        inputs,
        result,
        engine.project.value?.apis || [],
        before
      );
      output.verification = verification(stage, duration, evidence);
    } else if (stage === 'preview') {
      if (!result?.visibleCount) throw new Error('未取得预览检查结果');
      output.verification = verification(
        stage,
        duration,
        `已检查预览 DOM：${JSON.stringify(result)}`
      );
    } else if (stage === 'runtime') {
      if (result !== true && typeof result !== 'string')
        throw new Error('未取得运行时检查结果');
      output.verification = verification(
        stage,
        duration,
        result === true ? '刷新期间未捕获运行时错误' : undefined,
        result === true ? undefined : result || '刷新异常'
      );
      if (result === true && target?.nodes?.length) {
        const observed = await inspectPreview(engine, target, previous, signal);
        const error =
          observed.status === 'passed' ? undefined : observed.message;
        output.duration = Date.now() - startTime;
        output.verification = verification(
          'preview',
          output.duration,
          error
            ? output.verification.evidence
            : `${output.verification.evidence}；${observed.message}`,
          error
        );
        output.verification.runtimePassed = true;
        if (error) {
          output.success = false;
          output.error = error;
        }
      }
    }
    return output;
  } catch (e: any) {
    const error = e?.message || String(e);
    const duration = Date.now() - startTime;
    return {
      success: false,
      action,
      error,
      duration,
      ...(stage
        ? { verification: verification(stage, duration, undefined, error) }
        : {})
    };
  }
}

/**
 * 将工具执行结果格式化为 LLM 反馈消息（O: 格式）
 */
export function formatToolFeedback(result: ToolExecResult): string {
  const parts: string[] = [];
  parts.push(`O: 工具执行${result.success ? '成功' : '失败'}`);
  parts.push(`工具: ${result.action}`);

  if (result.success) {
    const resultStr =
      typeof result.result === 'string'
        ? result.result
        : JSON.stringify(result.result, null, 2);
    parts.push(`结果: ${resultStr}`);
  } else {
    parts.push(`错误: ${result.error}`);
  }

  parts.push(`耗时: ${result.duration}ms`);
  return parts.join('\n');
}

/**
 * 给 Promise 添加超时与取消支持
 * 超时或取消时 reject；取消使用 AbortError 便于调用方区分
 */
function withTimeout<T>(
  promise: Promise<T>,
  ms: number,
  signal?: AbortSignal
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error(`工具执行超时 (${ms}ms)`));
    }, ms);

    const onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException('Aborted', 'AbortError'));
    };
    const cleanup = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    };

    if (signal?.aborted) {
      onAbort();
      return;
    }
    signal?.addEventListener('abort', onAbort, { once: true });

    promise
      .then((val) => {
        cleanup();
        resolve(val);
      })
      .catch((err) => {
        cleanup();
        reject(err);
      });
  });
}
