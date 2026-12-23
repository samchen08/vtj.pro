import type { GlobalConfig, JSExpression, JSFunction } from '@vtj/core';
import { logger } from '@vtj/utils';
import { Interpreter } from 'eval5';

const canUseNewFunction = (() => {
  try {
    new Function('return 1')();
    return true;
  } catch {
    return false;
  }
})();

export function triggerError(err: any) {
  if (typeof globalThis === 'undefined') return;
  const win: any = (globalThis as any)[0] || globalThis;
  if (win.__simulator__) {
    try {
      const handler = win.__simulator__.engine.provider.errorHandler;
      if (handler) {
        handler(err);
      }
    } catch (_e) {}
  }
}

function evalByInterpreter(code: string, self: any) {
  const interpreter = new Interpreter(self, {
    rootContext: self,
    globalContextInFunction: self
  });
  return interpreter.evaluate(`(function($scope){ ${code} }).call(this, this)`);
}

export type ConfigErrorSource =
  | { source: 'api'; name: string; field: 'mockTemplate.value' }
  | { source: 'global'; field: keyof GlobalConfig };

/** 将配置错误和组件错误分开报告，保留原始异常和触发时的配置。 */
export class ConfigError extends Error {
  constructor(
    error: unknown,
    readonly origin: ConfigErrorSource,
    readonly info: string
  ) {
    super(error instanceof Error ? error.message : String(error));
    if (error instanceof Error) {
      this.name = error.name;
      this.stack = error.stack;
    }
  }
}

export function parseExpression(
  str: JSExpression | JSFunction,
  self: any,
  thisRequired: boolean = false,
  throwError: boolean = false,
  noWith: boolean = false,
  origin?: ConfigErrorSource
) {
  try {
    const contextArr = ['"use strict";', 'var __self = $scope;'];
    contextArr.push('return ');
    let tarStr: string = (str.value || '').trim();
    tarStr = contextArr.join('\n') + tarStr;
    const code = noWith
      ? `\n${tarStr}\n`
      : `with(${thisRequired ? '{}' : '$scope || {}'}) { ${tarStr} }`;
    const result = canUseNewFunction
      ? new Function('$scope', code).call(self, self)
      : evalByInterpreter(code, self);
    if (!origin)
      return typeof result === 'function' ? result.bind(self) : result;
    if (typeof result !== 'function') throw new TypeError('配置必须为函数');
    const value = str.value;
    const report = (err: unknown): never => {
      triggerError(new ConfigError(err, origin, value));
      throw err;
    };
    return (...args: unknown[]) => {
      try {
        const output = result.apply(self, args);
        return output instanceof Promise ? output.catch(report) : output;
      } catch (err) {
        report(err);
      }
    };
  } catch (err: any) {
    logger.error('parseExpression.error', err, str, self?.__self ?? self);
    if (origin) {
      triggerError(new ConfigError(err, origin, str.value));
      if (throwError) throw err;
      return;
    }
    if (err) {
      err.info = str.value;
    }
    triggerError(err);
    if (throwError) {
      throw err;
    }
  }
}

export function parseFunction(
  str: JSFunction,
  self: any,
  thisRequired = false,
  throwError = false,
  noWith: boolean = false
) {
  const fn = parseExpression(str, self, thisRequired, throwError, noWith);
  if (typeof fn !== 'function') {
    logger.error(
      'parseFunction.error',
      'not a function',
      str,
      self?.__self ?? self
    );
    if (throwError) {
      throw new Error(`"${str.value}" not a function`);
    }
  }
  return fn as Function;
}

export function isJSExpression(data: any): data is JSExpression {
  return data && data.type === 'JSExpression';
}

export function isJSFunction(x: any): x is JSFunction {
  return typeof x === 'object' && x && x.type === 'JSFunction';
}

export function isJSCode(data: unknown): data is JSExpression | JSFunction {
  return isJSExpression(data) || isJSFunction(data);
}

export function JSCodeToString(data: unknown) {
  if (isJSCode(data)) {
    if (data.value.startsWith('{')) {
      return `(${data.value})`;
    }
    return data.value;
  } else {
    return JSON.stringify(data);
  }
}
