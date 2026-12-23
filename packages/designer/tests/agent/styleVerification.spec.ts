import { describe, expect, it } from 'vitest';
import {
  readStyles,
  styleLoss,
  visualChecks
} from '../../src/components/widgets/agent/utils/styleVerification';

const css = (value: string) => readStyles(`<style scoped>${value}</style>`);
const frames = '@keyframes fanSpin { to { transform: rotate(360deg); } }';
const fan = '.fan__blades { animation: fanSpin 1s linear infinite; }';

describe('样式转换核对', () => {
  it('条件覆盖、注释、模板和脚本中的同名字符串都不能替代基础规则', () => {
    const before = css('.gpu__face { background: red; }');
    const after = readStyles(`<template><div class="gpu__face"/></template>
      <script>const s = '<style>.gpu__face {background:red}</style>'</script>
      <style>/* .gpu__face {background:red} */
      .is-dim .gpu__face {background:red}
      .gpu__face--top {background:red}</style>`);
    expect(styleLoss(before, after)).toContain('.gpu__face');
    expect(styleLoss(before, css('.gpu__face {color: red}'))).toContain(
      'background'
    );
    expect(
      styleLoss(before, css('.gpu__face,.other { background: #f00 }'))
    ).toBeUndefined();
  });

  it('分别检查动画声明、名称和关键帧', () => {
    const before = css(fan + frames);
    expect(styleLoss(before, css(fan))).toContain('@keyframes fanSpin');
    expect(styleLoss(before, css(frames))).toContain('.fan__blades');
    expect(
      styleLoss(before, css(fan.replace('fanSpin', 'blink') + frames))
    ).toContain('fanSpin');
    expect(styleLoss(before, css(frames + fan))).toBeUndefined();
    expect(visualChecks(before, ['.fan__blades'])).toEqual([
      { name: 'fan__blades', background: false, animations: ['fanSpin'] }
    ]);
  });

  it('跳过嵌套条件和明确透明的背景，不把普通文本识别为样式', () => {
    const styles = css(
      '.a {background:transparent} @media (width > 300px) { .b {background:red} }'
    );
    expect(visualChecks(styles, ['a', 'b'])).toEqual([]);
    expect(readStyles('<template>.a {color:red}</template>').size).toBe(0);
  });
});
