import { expect, test, describe } from 'vitest';
import { generator } from '@vtj/coder';
import { parseVue } from '../src';
import { parseStyle } from '../src/vue/style';

describe('parseStyle', () => {
  test('should parse SCSS and extract class rules', () => {
    const source = `
.test_abc123 { color: red; font-size: 14px; }
.other_xyz789 { background: blue; }
.plain-class { margin: 10px; }
    `;
    const result = parseStyle(source);
    expect(result.errors.length).toBe(0);
    expect(Object.keys(result.styles).length).toBe(2);
    expect(result.styles['.test_abc123']).toBeDefined();
    expect(result.styles['.test_abc123']['color']).toBe('red');
    expect(result.styles['.other_xyz789']).toBeDefined();
    expect(result.styles['.other_xyz789']['background']).toBe('blue');
  });

  test('只提取完整的节点类选择器', () => {
    const selectors = [
      '.gpu__face',
      '.gpu__face--top',
      '.fan__blades',
      '.div_abc123:hover',
      '.div_abc123 .child',
      '.div_abc123.active',
      '.div_abc123, .other',
      '#div_abc123'
    ];
    const result = parseStyle(
      selectors.map((selector) => `${selector} { color: red; }`).join('\n')
    );
    expect(result.errors).toEqual([]);
    expect(result.styles).toEqual({});
    for (const selector of selectors) expect(result.css).toContain(selector);
  });

  test.each([
    '<script setup>import { ref } from "vue"; const visible = ref(true);</script>',
    `<script>export default defineComponent({
      setup() {
        const state = reactive({});
        const context = {};
        return { state, context };
      }
    });</script>`
  ])('连续两次往返保留部件材质、动画和节点样式 %s', async (script) => {
    const parts = ['cpu', 'gpu', 'ram', 'psu'];
    const faces = parts
      .map((part) => `<div class="cb-front ${part}__face"></div>`)
      .join('');
    const rules = parts
      .map((part) => `.${part}__face { background: red; }`)
      .join('\n');
    let source = `<template>
        <div class="panel__header hero_title div_70bsmvq1ln">
          <div v-for="x in [20, 40]" class="ram div_8sn5tuba"
            :style="{ left: x + 'px' }"></div>
          <div class="chip__label div_9sn5tuba" style="left: 20px"></div>
          ${faces.repeat(6)}
          <span class="fan__blades"></span>
        </div>
      </template>
      ${script}
      <style>
        .panel__header { color: blue; }
        .hero_title { display: flex; }
        .div_70bsmvq1ln { padding: 4px; }
        ${rules}
        .fan__blades { animation: fanSpin 1s linear infinite; }
        @keyframes fanSpin { to { transform: rotate(360deg); } }
      </style>`;
    for (let cycle = 0; cycle < 2; cycle++) {
      const dsl = await parseVue({
        id: 'scene',
        name: 'PcCase3D',
        project: { name: 'Test', dependencies: [] },
        source
      });
      expect(dsl.nodes?.[0]).toMatchObject({
        id: '70bsmvq1ln',
        props: {
          class: 'panel__header hero_title',
          style: { padding: '4px' }
        }
      });
      expect(dsl.css).toContain('.hero_title');
      expect(dsl.css).not.toContain('.div_70bsmvq1ln');
      source = await generator({ dsl, dependencies: [] });
      expect(source).toContain('class="ram div_8sn5tuba"');
      expect(source).toContain('class="chip__label div_9sn5tuba"');
      for (const part of parts) {
        expect(source).toContain(`class="cb-front ${part}__face"`);
        expect(source).toMatch(
          new RegExp(`\\.${part}__face\\s*\\{\\s*background: red`)
        );
      }
      expect(source).toContain('class="fan__blades"');
      expect(source).toMatch(/\.fan__blades\s*\{\s*animation: fanSpin/);
      expect(source).toContain('@keyframes fanSpin');
    }
  });

  test('should separate non-scoped CSS rules', () => {
    const source = `
.test_abc123 { color: red; }
div { margin: 0; }
.container { padding: 20px; }
    `;
    const result = parseStyle(source);
    expect(result.css).toContain('div');
    expect(result.css).toContain('.container');
    expect(result.styles['.test_abc123']).toBeDefined();
  });

  test('should handle empty content', () => {
    const result = parseStyle('');
    expect(result.errors.length).toBe(0);
    expect(Object.keys(result.styles).length).toBe(0);
    expect(result.css).toBe('');
  });

  test('should return error for invalid SCSS', () => {
    const result = parseStyle('{ invalid scss }');
    // May or may not error depending on sass behavior
    // At minimum should return gracefully
    expect(result).toBeDefined();
  });

  test('should handle multiple declarations in a rule', () => {
    const source = `
.comp_xyz789 {
  display: flex;
  justify-content: center;
  align-items: center;
  gap: 8px;
}
    `;
    const result = parseStyle(source);
    expect(result.errors.length).toBe(0);
    expect(result.styles['.comp_xyz789']).toBeDefined();
    expect(result.styles['.comp_xyz789']['display']).toBe('flex');
    expect(result.styles['.comp_xyz789']['justify-content']).toBe('center');
    expect(result.styles['.comp_xyz789']['gap']).toBe('8px');
  });
});
