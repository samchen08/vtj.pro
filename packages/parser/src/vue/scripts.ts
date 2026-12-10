import type {
  BlockStatement,
  StringLiteral,
  ObjectExpression,
  ObjectProperty,
  ObjectMethod,
  ArrayExpression,
  CallExpression,
  Identifier,
  Comment
} from '@babel/types';
import { uid } from '@vtj/base';
import { parseScript as toAST, traverseAST, generateCode } from '../shared';
import type {
  BlockState,
  JSFunction,
  BlockWatch,
  BlockProp,
  BlockEmit,
  BlockInject,
  DataSourceSchema,
  ProjectSchema,
  JSExpression
} from '@vtj/core';
import {
  getJSExpression,
  getJSFunction,
  LIFE_CYCLES_LIST,
  extractDataSource
} from './utils';

export interface ImportStatement {
  from: string;
  imports: string[] | string;
}

export interface ParseScriptsResult {
  imports?: ImportStatement[];
  name?: string;
  state?: BlockState;
  methods?: Record<string, JSFunction>;
  computed?: Record<string, JSFunction | JSExpression>;
  watchers?: Record<string, JSFunction>;
  lifeCycles?: Record<string, JSFunction>;
  watch?: BlockWatch[];
  props?: Array<string | BlockProp>;
  emits?: BlockEmit[];
  expose?: string[];
  inject?: BlockInject[];
  handlers?: Record<string, JSFunction>;
  dataSources?: Record<string, DataSourceSchema>;
  directives?: Record<string, JSExpression>;
  errors: string[];
}

export function parseScripts(content: string, project: ProjectSchema) {
  const imports = parseImports(content);
  const result: ParseScriptsResult = {
    imports,
    emits: [],
    errors: []
  };
  const ast = toAST(content);
  traverseAST(ast, {
    ExportDefaultDeclaration(path) {
      const declaration = path.node.declaration;
      if (declaration.type !== 'CallExpression') return;
      const options = declaration.arguments[0];
      if (options?.type !== 'ObjectExpression') return;

      const properties = options.properties.filter(
        (n) => n.type === 'ObjectProperty'
      );
      const methods = options.properties.filter(
        (n) => n.type == 'ObjectMethod'
      );

      const computed = properties.find(
        (n) => (n.key as any).name === 'computed'
      );
      if (computed) {
        result.computed = getMethods(computed.value as ObjectExpression);
        result.watchers = getWatchers(computed.value as ObjectExpression);
      }

      for (const item of properties) {
        const keyName = (item.key as any).name;
        switch (keyName) {
          case 'name':
            result.name = (item.value as StringLiteral).value;
            break;
          case 'methods':
            result.handlers = getEventHandlers(item.value as ObjectExpression);
            result.methods = getDefineMethods(item.value as ObjectExpression);
            result.dataSources = getDataSources(
              item.value as ObjectExpression,
              project
            );
            break;
          case 'watch':
            result.watch = getWatches(
              item.value as ObjectExpression,
              result.watchers
            );
            break;
          case 'props':
            result.props = processProps(item.value as any);
            break;
          case 'inject':
            result.inject = processInject(item.value as any);
            break;
          case 'expose':
            result.expose = processExpose(item.value as any);
            break;
          case 'emits':
            result.emits = processEmitsArray(item.value as any);
            break;
          case 'directives':
            result.directives = processDirectives(item.value as any);
            break;
        }
      }

      for (const item of methods) {
        const keyName = (item.key as any).name;
        switch (keyName) {
          case 'setup':
            result.state = getState(item.body);
            // console.log('setup---', item.body);
            break;
        }
      }

      result.lifeCycles = getLifeCycles(methods);
    },
    CallExpression(path) {
      const emits = processEmits(path.node);
      if (emits.length) {
        for (let item of emits) {
          const isExist = result.emits?.find((n) => n.name === item.name);
          if (!isExist) {
            result.emits?.push(item);
          }
        }
      }
    }
  });

  return result;
}

function parseImports(_script: string) {
  const importRegex = /import\s+{(.+?)}\s+from\s+['"](.+?)['"]/g;
  const importDefaultRegex = /import\s+(.+?)\s+from\s+['"](.+?)['"]/g;
  const blockRegex = /^{(.+?)}$/;
  const imports: ImportStatement[] = [];
  let match;
  const script = _script.replace(/\n/g, ' ');
  while ((match = importRegex.exec(script)) !== null) {
    const from =
      match[2] === '@element-plus/icons-vue' ? '@vtj/icons' : match[2];
    imports.push({
      from,
      imports: match[1].split(',').map((s) => s.trim())
    });
  }

  while ((match = importDefaultRegex.exec(script)) !== null) {
    const defaults = match[1];
    const from = match[2];
    if (defaults && !blockRegex.test(defaults)) {
      imports.push({
        from,
        imports: defaults
      });
    }
  }

  return imports;
}

function findStateExpression(block: BlockStatement) {
  for (const n of block.body) {
    if (n.type === 'VariableDeclaration' && n.kind == 'const') {
      const { id, init } = n.declarations[0];
      if (
        id.loc?.identifierName === 'state' &&
        init?.type === 'CallExpression' &&
        init.callee.loc?.identifierName === 'reactive'
      ) {
        return init.arguments[0] as ObjectExpression;
      }
    }
  }
  return null;
}

function getState(block: BlockStatement) {
  const stateExpression = findStateExpression(block);
  if (!stateExpression) return {};
  const state: BlockState = {};
  for (const item of stateExpression.properties) {
    if (item.type === 'ObjectProperty') {
      const { key, value } = item as ObjectProperty;
      if (key.type === 'Identifier') {
        const code = generateCode(value);
        state[key.name] = getJSExpression(code);
      }
    } else if (item.type === 'ObjectMethod') {
      const { key, params, body } = item as ObjectMethod;
      if (key.type === 'Identifier') {
        const bodyCode = generateCode(body);
        const paramsCode = params
          .map((n) => {
            return (n as any).name || 'none';
          })
          .join(',');
        const code = `(${paramsCode}) => ${bodyCode}`;
        state[key.name] = getJSExpression(code);
      }
    }
  }
  return state;
}

function getFunction(item: ObjectMethod) {
  const { key, async, params, body } = item;
  const paramsStr = params
    ?.map((n: any) => {
      if (n.type === 'ObjectPattern') {
        const pattern = n.properties
          .map((n: any) => n.key?.name || n.name)
          .join(',');
        return `{${pattern}}`;
      }
      if (n.type === 'AssignmentPattern') {
        return n.left.name + '=' + (n.right?.extra?.raw || 'null');
      }
      return n.name;
    })
    .join(', ');
  if (key.type === 'Identifier') {
    const name = key.name;

    // 处理 ObjectProperty 形式：computed1: { get() {...}, set(v) {...} }
    const value = (item as any).value;
    if (value && value.type === 'ObjectExpression') {
      const code = generateCode(value);
      const watcher = name.startsWith('watcher_');
      const id = watcher ? name.replace('watcher_', '') : '';
      return {
        id,
        name,
        watcher,
        exp: getJSExpression(code)
      };
    }

    let code = '{}';
    if (body) {
      code = generateCode(body) || '{}';
    }
    if (value && value.type === 'CallExpression') {
      let valueContent = generateCode(value) || '';
      valueContent = valueContent.replace('function () {', '() => {');
      code = `{ return (${valueContent})}`;
    }
    const asyncContent = async ? 'async ' : '';
    const content = `${asyncContent}(${paramsStr}) => ${code}`;
    const watcher = name.startsWith('watcher_');
    const id = watcher ? name.replace('watcher_', '') : '';

    return {
      id,
      name,
      watcher,
      exp: getJSFunction(content)
    };
  }
  return undefined;
}

function isDataSourceTemplate(value: string): boolean {
  // 仅识别标准数据源模板（coder 出码结构）：
  // 1. return await this.provider.apis['xxx'].apply(...).then(...)
  // 2. return await this.provider.createMock.apply(...)
  // 非标准写法（直接调用、函数体含业务逻辑等）不采集为数据源，
  // 作为普通方法保留完整逻辑，避免 transform 信息丢失
  return (
    /return\s+await\s+this\.provider\.apis\['[\w]*'\]\s*\.apply/.test(value) ||
    /return\s+await\s+this\.provider\.createMock/.test(value)
  );
}

function getMethods(expression: ObjectExpression) {
  if (!expression) return {};
  const methods: Record<string, JSFunction | JSExpression> = {};
  for (const item of expression.properties) {
    const method = getFunction(item as ObjectMethod);
    if (method && !method.watcher && !isDataSourceTemplate(method.exp.value)) {
      methods[method.name] = method.exp;
    }
  }
  return methods;
}

function getDataSources(expression: ObjectExpression, project: ProjectSchema) {
  if (!expression) return {};
  const sources: Record<string, DataSourceSchema> = {};
  const idRegex = /apis\['([\w]*)'\]/;

  // 提取 .then() 参数的函数：通过括号匹配精确定位
  const extractThenCallback = (code: string): string | null => {
    const thenIndex = code.indexOf('.then(');
    if (thenIndex === -1) return null;

    let depth = 1;
    let pos = thenIndex + 6; // .then( 的左括号位置

    while (pos < code.length && depth > 0) {
      const char = code[pos];
      if (char === '(') depth++;
      else if (char === ')') depth--;
      pos++;
    }

    return code.substring(thenIndex + 6, pos - 1).trim();
  };

  for (const item of expression.properties) {
    const method = getFunction(item as ObjectMethod);
    const bodyNode = (item as any).body.body?.[0];
    const comments: Comment[] = bodyNode?.leadingComments || [];
    const dataSource = comments
      .map(({ value }) => extractDataSource(value))
      .find(Boolean);

    if (method && isDataSourceTemplate(method.exp.value)) {
      if (method.exp.value.includes('this.provider.apis')) {
        const matches = method.exp.value.match(idRegex) || [];
        const id = matches[1];
        if (!id) continue;
        // API 未在项目 apis 中命中时降级采集：不静默丢弃数据源，
        // 由设计器侧人工修正 ref 或补齐 API 定义，出码仅依赖 ref 不受影响
        const api = findApi(project, id);
        const transform = extractThenCallback(method.exp.value);
        sources[method.name] = {
          ref: id,
          name: method.name,
          test: dataSource?.test || {
            type: 'JSFunction',
            value: '() => this.runApi({\n    /* 在这里可输入接口参数  */\n})'
          },
          type: 'api',
          label: api?.label || '',
          transform: {
            type: 'JSFunction',
            value: transform || '(res) => {\n    return res;\n}'
          },
          mockTemplate: api?.mockTemplate
        };
      }

      if (method.exp.value.includes('this.provider.createMock')) {
        const argumentNode = bodyNode?.declarations?.[0]?.init?.arguments?.[0];

        const transform = extractThenCallback(method.exp.value);
        sources[method.name] = {
          ref: '',
          name: method.name,
          test: dataSource?.test || {
            type: 'JSFunction',
            value: '() => this.runApi({\n    /* 在这里可输入接口参数  */\n})'
          },
          type: 'mock',
          label: dataSource?.label || '',
          transform: dataSource?.transform || {
            type: 'JSFunction',
            value: transform || '(res) => {\n    return res;\n}'
          },
          mockTemplate: dataSource?.mockTemplate || {
            type: 'JSFunction',
            value: argumentNode ? generateCode(argumentNode) : ''
          }
        };
      }
    }
  }
  return sources;
}

function getDefineMethods(expression: ObjectExpression) {
  const methods = getMethods(expression);
  const regex = /\_([\w]{5,})$/;
  const result: Record<string, JSFunction> = {};
  for (const key of Object.keys(methods)) {
    if (!regex.test(key)) {
      const m = methods[key];
      if (m) {
        result[key] = m as JSFunction;
      }
    }
  }
  return result;
}

function getEventHandlers(expression: ObjectExpression) {
  if (!expression) return {};
  const methods: Record<string, JSFunction> = {};
  const regex = /\_([\w]{5,})$/;
  for (const item of expression.properties) {
    const key = (item as any).key.name;
    if (regex.test(key)) {
      try {
        if ((item as any).body.body[0]?.argument) {
          const content = generateCode(
            (item as any).body.body[0].argument.callee.object
          );
          methods[key] = getJSFunction(content);
        } else {
          methods[key] = getFunction(item as any)?.exp as JSFunction;
        }
      } catch (e) {
        console.warn(e);
      }
    }
  }
  return methods;
}

function getWatchers(expression: ObjectExpression) {
  if (!expression) return {};
  const watchers: Record<string, JSFunction> = {};
  for (const item of expression.properties) {
    const method = getFunction(item as ObjectMethod);
    if (method && method.watcher) {
      watchers[method.name] = method.exp as JSFunction;
    }
  }
  return watchers;
}

function getBooleanValue(properties: ObjectProperty[], name: string) {
  return !!getStringValue(properties, name);
}

function getStringValue(properties: ObjectProperty[], name: string) {
  const node = properties?.find(
    (n) => (n as any).key?.name === name
  ) as ObjectProperty;
  return (node?.value as any)?.value;
}

function getFunctionExp(
  properties: Array<ObjectProperty | ObjectMethod>,
  name: string
) {
  const node = properties?.find(
    (n) => (n as any).key?.name === name
  ) as ObjectMethod;
  if (node) {
    const func = getFunction(node);
    return func?.exp;
  }
  return undefined;
}

function getWatches(
  expression: ObjectExpression,
  watchers: Record<string, JSFunction> = {}
) {
  const watches: BlockWatch[] = [];
  for (const item of expression.properties) {
    const { key, value } = item as ObjectProperty;
    const name = (key as StringLiteral).value || (key as Identifier).name || '';
    if (watchers[name]) {
      const properties = (value as ObjectExpression)
        .properties as ObjectProperty[];

      watches.push({
        id: name.replace('watcher_', ''),
        source: watchers[name],
        deep: getBooleanValue(properties, 'deep'),
        immediate: getBooleanValue(properties, 'immediate'),
        handler: getFunctionExp(properties, 'handler') as JSFunction
      });
    } else {
      if (item.type === 'ObjectMethod') {
        watches.push({
          id: uid(),
          source: {
            type: 'JSFunction',
            value: `() => { return this.${name}; }`
          },
          deep: false,
          immediate: false,
          handler: getFunction(item as ObjectMethod)?.exp as JSFunction
        });
      }

      if (item.type === 'ObjectProperty') {
        const properties = (value as ObjectExpression)
          .properties as ObjectProperty[];
        watches.push({
          id: uid(),
          source: {
            type: 'JSFunction',
            value: `() => { return this.${name}; }`
          },
          deep: getBooleanValue(properties, 'deep'),
          immediate: getBooleanValue(properties, 'immediate'),
          handler: getFunctionExp(properties, 'handler') as JSFunction
        });
      }
    }
  }
  // console.log(expression, watchers);
  return watches;
}

function getLifeCycles(methods: ObjectMethod[]) {
  const lifeCycles: Record<string, JSFunction> = {};
  for (const item of methods) {
    const key = (item.key as any).name;
    if (LIFE_CYCLES_LIST.includes(key)) {
      const func = getFunction(item as ObjectMethod);
      if (func) {
        lifeCycles[func.name] = func.exp as JSFunction;
      }
    }
  }
  return lifeCycles;
}

function getPropDataType(properties: ObjectProperty[]) {
  const node = properties?.find(
    (n) => (n as any).key?.name === 'type'
  ) as ObjectProperty;
  if (!node) return undefined;
  if (node.value.type === 'ArrayExpression') {
    return node.value.elements.map((n: any) => n.name);
  } else {
    return (node.value as any).name;
  }
}

function getPropDefault(properties: ObjectProperty[]) {
  const node = properties?.find(
    (n) => (n as any).key?.name === 'default'
  ) as ObjectProperty;
  if (!node) return undefined;

  return getJSExpression(generateCode(node.value));
}

function processProps(expression: ObjectExpression | ArrayExpression) {
  if (!expression) return [];
  let props: Array<string | BlockProp> = [];
  if (expression.type === 'ArrayExpression') {
    props = expression.elements.map((n: any) => n.value);
  } else if (expression.type === 'ObjectExpression') {
    props = expression.properties?.map((n: any) => {
      const { key, value } = n as ObjectProperty;
      const properties = (value as any).properties || [];
      return {
        name: (key as any).name,
        required: getBooleanValue(properties, 'required'),
        type: getPropDataType(properties),
        default: getPropDefault(properties)
      };
    });
  }

  return props;
}

function processEmits(expression: CallExpression): BlockEmit[] {
  const emits: BlockEmit[] = [];
  if (expression.callee.type === 'MemberExpression') {
    const property = expression.callee.property as any;

    if (property?.name === '$emit') {
      const [name, ...params] = (expression.arguments || []).map(
        (n: any) => n.value || n.name
      );
      if (name) {
        emits.push({
          name,
          params: params.filter((n) => !!n)
        });
      }
    }
  }
  return emits;
}

function processInject(
  expression: ObjectExpression | ArrayExpression
): BlockInject[] {
  let inject: BlockInject[] = [];
  if (expression.type === 'ObjectExpression') {
    inject = expression.properties?.map((n) => {
      const { key, value } = n as ObjectProperty;
      const properties = (value as any).properties;
      const name = (key as any).name;
      const from = getStringValue(properties, 'from');
      const defaults = getPropDefault(properties);
      return {
        name,
        from: from || name,
        default: defaults
      };
    });
  }
  // console.log(expression);
  return inject;
}

function processExpose(expression: ArrayExpression) {
  if (expression && expression.elements) {
    return expression.elements
      .map((n) => {
        return n?.type === 'StringLiteral' ? n.value : '';
      })
      .filter((n) => !!n);
  }
  return [];
}

function processEmitsArray(expression: ArrayExpression): BlockEmit[] {
  if (expression && expression.elements) {
    return expression.elements
      .map((n) => {
        return n?.type === 'StringLiteral' && n.value
          ? { name: n.value, params: [] }
          : null;
      })
      .filter((n) => !!n) as BlockEmit[];
  }
  return [];
}

function findApi(project: ProjectSchema, id: string) {
  return (project.apis || []).find((n) => n.id === id || n.name === id);
}

function processDirectives(expression: ObjectExpression) {
  if (!expression?.properties) return {};
  const map: Record<string, JSExpression> = {};
  for (const item of expression.properties) {
    const { key, value } = item as any;
    if (key?.name && value?.name) {
      map[key.name] = map[key.name.toLowerCase()] = {
        type: 'JSExpression',
        value: value.name
      };
    }
  }

  return map;
}
