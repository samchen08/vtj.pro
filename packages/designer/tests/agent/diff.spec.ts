import { expect, it } from 'vitest';
import {
  applyPatches,
  sourceContext
} from '../../src/components/widgets/agent/utils/diff';
import { parseOutput } from '../../src/components/widgets/agent/utils/outputParser';
import { parsePlanOutput } from '../../src/components/widgets/agent/utils/plan';

const template =
  '<template><div id="west"><div>old</div></div><div id="east">old</div></template>';
const patch = { search: 'old', replace: 'new', scope: 'east' };

it('限定真实模板中的唯一静态 id，不匹配脚本、注释或重复 id', () => {
  const source =
    template + '<script>const sample = \'<div id="east">old</div>\'</script>';
  expect(applyPatches(source, [patch]).source).toBe(
    source.replace('east">old', 'east">new')
  );
  expect(() => applyPatches(template.replace('west', 'east'), [patch])).toThrow(
    '不唯一'
  );
  expect(() =>
    applyPatches(template, [{ ...patch, scope: 'missing' }])
  ).toThrow('不存在');
});

it('拒绝跨范围改动，包括包裹合法修改的大段替换', () => {
  expect(() => applyPatches(template, [patch], ['west'])).toThrow('超出');
  expect(() =>
    applyPatches(
      template,
      [{ search: template, replace: template.replaceAll('old', 'new') }],
      ['east']
    )
  ).toThrow('超出');
  const plan = (scopeIds: string[]) =>
    parsePlanOutput(
      JSON.stringify({
        intent: '编辑',
        safety: 'write',
        steps: [{ type: 'diff', id: 's', description: '编辑', scopeIds }]
      })
    );
  expect(plan(['east']).plan?.steps[0].scopeIds).toEqual(['east']);
  expect(plan(['#bad']).error).toContain('scopeIds');
});

it('保留缩进、兼容换行符，不接受部分有效补丁', () => {
  const text = [
    '```diff',
    '------- SEARCH #east',
    '  old',
    '=======',
    '  new',
    '+++++++ REPLACE',
    '```'
  ].join('\r\n');
  expect(parseOutput(text).patches).toEqual([
    { scope: 'east', search: '  old', replace: '  new' }
  ]);
  expect(
    parseOutput(
      text.replace('+++++++ REPLACE', '+++++++ REPLACE\n------- SEARCH invalid')
    ).type
  ).toBe('unknown');
});

it('大文件节选优先命中任务和失败位置，保留原始缩进', () => {
  const source =
    'unrelated\n'.repeat(12000) +
    '  <label>特殊字段</label>\n' +
    'other\n'.repeat(10000) +
    '    const selectedKey = 1;';
  const context = sourceContext(
    source,
    '编辑特殊字段',
    'const selectedKey = 1;'
  );
  expect(context).toContain('  <label>特殊字段</label>');
  expect(context).toContain('    const selectedKey = 1;');
  expect(context.length).toBeLessThan(35000);
});
