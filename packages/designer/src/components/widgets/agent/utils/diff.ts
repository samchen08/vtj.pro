import { NodeTypes, parse, type TemplateChildNode } from '@vue/compiler-dom';
import type { DiffPatch } from './outputParser';

type Region = { id: string; start: number; end: number };

// 使用 Vue 的源码偏移，避免嵌套同名标签、注释或脚本字符串干扰定位。
export function templateRegions(source: string) {
  const tags = new Map<string, number>();
  const regions: Region[] = [];
  function visit(nodes: TemplateChildNode[]) {
    for (const node of nodes) {
      if (node.type !== NodeTypes.ELEMENT) continue;
      tags.set(node.tag, (tags.get(node.tag) || 0) + 1);
      for (const attr of node.props) {
        if (
          attr.type === NodeTypes.ATTRIBUTE &&
          attr.name === 'id' &&
          attr.value
        ) {
          regions.push({
            id: attr.value.content,
            start: node.loc.start.offset,
            end: node.loc.end.offset
          });
        }
      }
      visit(node.children);
    }
  }
  const root = parse(source, { parseMode: 'sfc' });
  const template = root.children.find(
    (node) => node.type === NodeTypes.ELEMENT && node.tag === 'template'
  );
  if (template?.type !== NodeTypes.ELEMENT) throw new Error('无法定位模板');
  visit(template.children);
  return { regions, template: template.loc, tags };
}

function unique(regions: Region[], id: string) {
  const hits = regions.filter((item) => item.id === id);
  if (hits.length !== 1) throw new Error('模板范围 #' + id + ' 不存在或不唯一');
  return hits[0];
}

// 对照修改前后完整模板，连同未授权的相邻节点、属性和顺序一起保护。
function outside(source: string, ids: string[]) {
  const { regions, template } = templateRegions(source);
  const selected = ids
    .map((id) => unique(regions, id))
    .sort((a, b) => a.start - b.start);
  let pos = template.start.offset;
  const parts: string[] = [];
  for (const region of selected) {
    if (region.start < pos) throw new Error('模板范围不能重叠');
    parts.push(source.slice(pos, region.start), region.id);
    pos = region.end;
  }
  parts.push(source.slice(pos, template.end.offset));
  return JSON.stringify(parts);
}

export function applyPatches(
  original: string,
  patches: DiffPatch[],
  scopeIds?: string[]
) {
  let source = original.replace(/\r\n/g, '\n');
  const baseline = scopeIds && outside(source, scopeIds);
  for (const { search, replace, scope } of patches) {
    if (!search.trim()) throw new Error('SEARCH 不能为空');
    const range = scope && unique(templateRegions(source).regions, scope);
    const start = range ? range.start : 0;
    const end = range ? range.end : source.length;
    const hits: number[] = [];
    let offset = start;
    while (
      (offset = source.indexOf(search, offset)) >= 0 &&
      offset + search.length <= end
    ) {
      hits.push(offset);
      offset += search.length;
    }
    if (hits.length !== 1) {
      let regions: Region[] = [];
      if (hits.length) {
        try {
          regions = templateRegions(source).regions;
        } catch {
          // 无有效模板时仍按行号反馈，不猜测父节点。
        }
      }
      const locations = hits.slice(0, 10).map((pos) => {
        const parent = regions
          .filter((r) => r.start <= pos && r.end >= pos + search.length)
          .pop();
        const line = source.slice(0, pos).split('\n').length;
        return '第 ' + line + ' 行' + (parent ? ' #' + parent.id : '');
      });
      const message =
        'SEARCH 块' +
        (hits.length ? '匹配到 ' + hits.length + ' 处' : '未找到匹配');
      return {
        error: [message, ...locations].join('，'),
        search,
        count: hits.length
      };
    }
    const pos = hits[0];
    source = source.slice(0, pos) + replace + source.slice(pos + search.length);
  }
  if (scopeIds && outside(source, scopeIds) !== baseline)
    throw new Error('修改超出计划允许的模板范围，已停止写入');
  return { source };
}

// 保留原始行与缩进，按任务中出现的文案/标识符排序，避免向模型重复发送整份文件。
export function sourceContext(
  source: string,
  task?: string,
  search = '',
  planning = false
) {
  const limit = 32000;
  const fence = (s: string) => '\n```vue\n' + s + '\n```';
  if (!task || source.length <= limit)
    return planning ? source : '\n当前文件源码:' + fence(source);
  const lines = source.split('\n');
  const targets = new Set(
    search
      .split('\n')
      .map((s) => s.trim())
      .filter((s) => s.length > 6)
  );
  const scores = lines.map((line, i) => {
    let score = 0;
    if (targets.has(line.trim())) score += 100;
    for (const term of line.match(
      /[a-zA-Z_$][\w$.-]{2,}|[\u3400-\u9fff]{2,}/g
    ) || []) {
      if (task.includes(term)) score += term.length;
    }
    if (/^\s*(?:<script|<style|import |<template>|id=)/.test(line)) score++;
    return { i, score };
  });
  // 模板命中项附近的绑定名和字面值，可关联到脚本定义和初始数据。
  const related = new Set<string>();
  for (const { i, score } of scores) {
    if (score < 2) continue;
    for (const line of lines.slice(i, i + 3)) {
      for (const match of line.matchAll(
        />\s*([^<>{}\n]{3,80}?)\s*<|(?:\{\{|=")\s*([\w$]{3,})[.\[]/g
      )) {
        related.add(match[1] || match[2]);
      }
    }
  }
  for (const entry of scores) {
    const line = lines[entry.i];
    const name = line.match(/^\s*(?:const|let|function)\s+([\w$]+)/)?.[1];
    if (
      (name && related.has(name)) ||
      [...line.matchAll(/['"]([^'"\n]{3,80})['"]/g)].some((m) =>
        related.has(m[1])
      )
    )
      entry.score += 10;
  }
  const selected = new Set<number>();
  let budget = limit;
  for (const { i, score } of scores.sort((a, b) => b.score - a.score)) {
    if (budget < 100) break;
    const radius = score > 1 ? 15 : 2;
    for (
      let j = Math.max(0, i - radius);
      j <= Math.min(lines.length - 1, i + radius);
      j++
    ) {
      if (selected.has(j) || lines[j].length + 1 > budget) continue;
      selected.add(j);
      budget -= lines[j].length + 1;
    }
  }
  const chunks: string[] = [];
  const indices = [...selected].sort((a, b) => a - b);
  for (let i = 0; i < indices.length; i++) {
    const start = indices[i];
    while (indices[i + 1] === indices[i] + 1) i++;
    const excerpt = lines.slice(start, indices[i] + 1).join('\n');
    chunks.push('\n第 ' + (start + 1) + ' 行起' + fence(excerpt));
  }
  return (
    (planning
      ? '\n当前文件源码节选，各段不连续，仅以明确可见的信息规划，不推断缺失的内容。'
      : '\n当前文件源码节选，各段不连续，勿跨段 SEARCH。缺少目标时调用 getCurrentFileContent。') +
    chunks.join('')
  );
}
