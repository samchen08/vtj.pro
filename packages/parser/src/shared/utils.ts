import { parse, compileTemplate } from '@vue/compiler-sfc';
import { parse as babelParse } from '@babel/parser';
import traverse from '@babel/traverse';
import generate, { type GeneratorOptions } from '@babel/generator';
import type { Node } from '@babel/types';
import type { TraverseOptions, Visitor } from '@babel/traverse';
import type { JSExpression, JSFunction, NodeSchema } from '@vtj/core';

export function parseSFC(source: string) {
  const { descriptor, errors } = parse(source);
  const template = descriptor.template?.content || '';
  const isScriptSetup = !!descriptor.scriptSetup;
  const script = (descriptor.scriptSetup || descriptor.script)?.content || '';
  const styles = descriptor.styles.map((s) => s.content);
  return {
    template,
    script,
    styles,
    errors,
    isScriptSetup
  };
}

export function parseScript(script: string) {
  return babelParse(script, { sourceType: 'module', plugins: ['typescript'] });
}

export function traverseAST(
  ast: ReturnType<typeof parseScript>,
  options: TraverseOptions
) {
  const func = (traverse as any).default || traverse;
  return func(ast, options);
}

export function generateCode(
  node: Node,
  shouldPrintComment?: GeneratorOptions['shouldPrintComment']
) {
  if (!node) return '';
  try {
    // 剥离 TypeScript 类型标注（typeAnnotation / returnType / typeParameters）
    // 同时将 TSAsExpression / TSTypeAssertion / TSNonNullExpression 原地转换为纯 JS
    stripTypeAnnotations(node);

    const func = (generate as any).default || generate;

    const generated = func(node, {
      comments: false,
      shouldPrintComment,
      concise: true,
      retainLines: false,
      jsescOption: {
        minimal: true
      }
    }).code;

    return generated;
  } catch (e) {
    console.error('代码生成错误', e);
    return '';
  }
}

/**
 * 递归遍历 AST 节点，删除 TypeScript 类型标注属性
 * 确保 @babel/generator 生成的是纯 JavaScript
 */
/**
 * TS 特定节点类型集合 — 这些节点需要被原地转换为内部 expression
 * 单纯删除 typeAnnotation / typeParameters 等属性不足以保证 @babel/generator 产出纯 JS，
 * 因为生成器看到节点 type 仍是 'TSAsExpression' 等，会尝试输出 as / <T> / ! 等 TS 语法
 */
const TS_EXPRESSION_WRAPPER_TYPES = new Set([
  'TSAsExpression',
  'TSTypeAssertion',
  'TSNonNullExpression'
]);

function stripTypeAnnotations(node: any): void {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    for (const item of node) stripTypeAnnotations(item);
    return;
  }

  // 对 TSAsExpression / TSTypeAssertion / TSNonNullExpression 这类包装节点，
  // 必须原地转换为内部表达式，而不能仅删除 typeAnnotation 属性
  // 否则 @babel/generator 仍会产出如 "[] as " 的残缺 TS 语法
  if (TS_EXPRESSION_WRAPPER_TYPES.has(node.type) && node.expression) {
    const expr = node.expression;
    // 先递归清理内部表达式
    stripTypeAnnotations(expr);
    // 将当前节点原地转换为 expression 的类型
    // 保留原节点的 loc/start/end（避免破坏位置信息）
    const savedMeta = {
      start: node.start,
      end: node.end,
      loc: node.loc
    };
    // 复制 expression 的核心数据属性到当前节点
    for (const key of Object.keys(expr)) {
      if (
        key === 'type' ||
        key === 'loc' ||
        key === 'start' ||
        key === 'end' ||
        key === 'extra' ||
        key === 'leadingComments' ||
        key === 'trailingComments' ||
        key === 'innerComments'
      )
        continue;
      node[key] = expr[key];
    }
    node.type = expr.type;
    node.start = savedMeta.start;
    node.end = savedMeta.end;
    node.loc = savedMeta.loc;
    // 清理残留的 TS 属性
    delete node.typeAnnotation;
    delete node.typeParameters;
    return;
  }

  // 删除 TypeScript 专用 AST 属性
  delete node.typeAnnotation; // : Type 标注
  delete node.returnType; // 函数返回值类型
  delete node.typeParameters; // <T> 泛型参数
  // delete node.optional 仅对 Identifier 执行（TS 函数可选参数标识 ?），
  // 必须跳过 OptionalMemberExpression / OptionalCallExpression，
  // 因为它们的 optional 是 ECMAScript 可选链标志，删除会导致 ?. 丢失
  if (node.type === 'Identifier') {
    delete node.optional; // TS 可选参数 ? (Identifier 上)
  }

  // 递归处理子节点（跳过元数据字段）
  for (const key of Object.keys(node)) {
    if (
      key === 'type' ||
      key === 'loc' ||
      key === 'start' ||
      key === 'end' ||
      key === 'extra' ||
      key === 'leadingComments' ||
      key === 'trailingComments' ||
      key === 'innerComments' ||
      key === 'errors'
    )
      continue;
    stripTypeAnnotations(node[key]);
  }
}

export function isJSExpression(data: any): data is JSExpression {
  return !!data && data.type === 'JSExpression';
}

export function isJSFunction(x: any): x is JSFunction {
  return typeof x === 'object' && !!x && x.type === 'JSFunction';
}

export function isJSCode(data: unknown): data is JSExpression | JSFunction {
  return !!isJSExpression(data) || !!isJSFunction(data);
}

export function isNodeSchema(
  node: NodeSchema | JSExpression | string | null
): node is NodeSchema {
  return !!node && !isJSExpression(node) && typeof node !== 'string';
}

function shouldPreserveScriptComment(comment: string) {
  return /DataSource:|@license|@preserve/.test(comment);
}

export function transformScript(script: string, visitor: Visitor) {
  try {
    const ast = parseScript(script);
    traverseAST(ast, visitor);
    const code = generateCode(ast, shouldPreserveScriptComment);
    return code || '';
  } catch (e) {
    return '';
  }
}

/**
 * 将 TypeScript 代码转为 JavaScript（剥离类型标注）
 * 使用 @babel/traverse 执行 AST 变换，后续解析以纯 JS 为基础
 */
export function stripTypeScript(script: string): string {
  if (!script) return '';
  try {
    const ast = parseScript(script);

    traverseAST(ast, {
      // TS as 断言 / <T> 断言 / 非空断言 → 只保留表达式本身
      TSAsExpression: (path: any) => {
        path.replaceWith(path.node.expression);
      },
      TSTypeAssertion: (path: any) => {
        path.replaceWith(path.node.expression);
      },
      TSNonNullExpression: (path: any) => {
        path.replaceWith(path.node.expression);
      },

      // TS 类型声明整体移除
      TSInterfaceDeclaration: (path: any) => {
        path.remove();
      },
      TSTypeAliasDeclaration: (path: any) => {
        path.remove();
      },
      TSModuleDeclaration: (path: any) => {
        path.remove();
      },
      TSEnumDeclaration: (path: any) => {
        path.remove();
      },

      // 退出节点时统一删除残留的 TS 属性
      exit: (path: any) => {
        const node = path.node;
        if (!node) return;
        delete node.typeAnnotation;
        delete node.returnType;
        delete node.typeParameters;
        // delete node.optional 仅对 Identifier 执行（TS 函数可选参数 ?），
        // 跳过 OptionalMemberExpression / OptionalCallExpression，
        // 因为它们的 optional 是 ECMAScript 可选链标志
        if (node.type === 'Identifier') {
          delete node.optional;
        }
      }
    } as TraverseOptions);

    return generateCode(ast, shouldPreserveScriptComment) || '';
  } catch {
    return script;
  }
}

export function compileValidator(
  source: string,
  filename: string
): string[] | null {
  const errors: string[] = [];

  // 1. 检查 Vue SFC 基本结构
  try {
    const { descriptor, errors: sfcErrors } = parse(source);

    // 添加 Vue 编译器的错误
    if (sfcErrors && sfcErrors.length > 0) {
      sfcErrors.forEach((error) => {
        // 处理不同类型的错误对象
        const errorMessage = error.message || String(error);
        const loc = (error as any).loc;
        if (loc && loc.start) {
          errors.push(
            `Vue SFC 错误: ${errorMessage} (位置: ${loc.start.line}:${loc.start.column})`
          );
        } else {
          errors.push(`Vue SFC 错误: ${errorMessage}`);
        }
      });
    }

    // 2. 检查模板编译错误
    if (descriptor.template) {
      try {
        const templateResult = compileTemplate({
          id: 'validation',
          filename,
          source: descriptor.template.content,
          isProd: false
        });

        if (templateResult.errors && templateResult.errors.length > 0) {
          templateResult.errors.forEach((error) => {
            // 处理不同类型的错误对象
            const errorMessage =
              typeof error === 'string' ? error : error.message;
            const loc = typeof error === 'string' ? null : (error as any).loc;
            if (loc && loc.start) {
              errors.push(
                `模板编译错误: ${errorMessage} (位置: ${loc.start.line}:${loc.start.column})`
              );
            } else {
              errors.push(`模板编译错误: ${errorMessage}`);
            }
          });
        }
      } catch (templateError: any) {
        errors.push(`模板编译错误: ${templateError.message}`);
      }
    }

    // 3. 检查脚本语法错误
    const scriptContent = (descriptor.scriptSetup || descriptor.script)
      ?.content;
    if (scriptContent) {
      try {
        // 使用现有的 parseScript 函数检查语法
        parseScript(scriptContent);
      } catch (scriptError: any) {
        errors.push(`脚本语法错误: ${scriptError.message}`);
      }
    }

    // 4. 检查样式语法错误
    // 暂不实现样式校验
  } catch (parseError: any) {
    errors.push(`Vue SFC 解析错误: ${parseError.message}`);
  }

  // 返回结果
  return errors.length > 0 ? errors : null;
}
