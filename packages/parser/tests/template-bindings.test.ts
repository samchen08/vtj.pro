import { describe, expect, test } from 'vitest';
import { parseVue } from '../src';
import { parseSFC } from '../src/shared';
import { checkAndFixStatePrefix } from '../src/tools/state';
import { parseTemplate } from '../src/vue/template';

describe('Vue 模板绑定解析', () => {
  test('区分远程组件声明和运行时 :is 表达式', async () => {
    const result = await parseVue({
      id: 'cards',
      name: 'Cards',
      project: { name: 'Cards' },
      source: `
<template>
  <component :is="RemoteCard" title="订单" />
  <component :is="PluginCard" />
  <component :is="currentTag" />
</template>
<script setup lang="ts">
import { ref } from 'vue';
import { useProvider } from '@vtj/renderer';
const __provider = useProvider({ id: 'cards', version: '1' });
const RemoteCard = __provider.defineUrlSchemaComponent('https://example.test/card.json');
const PluginCard = __provider.definePluginComponent({
  'type': 'Plugin',
  'urls': ['https://example.test/card.js', 'https://example.test/card.css']
});
const currentTag = ref<string>('div');
</script>`
    });

    expect(result.nodes).toHaveLength(3);
    const [remote, plugin, dynamic] = result.nodes!;
    expect(remote).toMatchObject({
      name: 'RemoteCard',
      from: { type: 'UrlSchema', url: 'https://example.test/card.json' }
    });
    expect(remote.props).toEqual({ title: '订单' });
    expect(plugin).toMatchObject({
      name: 'PluginCard',
      from: {
        type: 'Plugin',
        urls: ['https://example.test/card.js', 'https://example.test/card.css']
      }
    });
    expect(plugin.props?.is).toBeUndefined();
    expect(dynamic.from).toBeFalsy();
    expect(dynamic.props?.is).toEqual({
      type: 'JSExpression',
      value: 'this.currentTag.value'
    });
  });

  test('循环中的具名插槽保留行变量、插槽参数和混合文本', () => {
    const result = parseTemplate(
      'orders',
      'Orders.vue',
      `<OrderList v-for="(row, index) in rows" :key="row.id">
        <template #summary="{ title }">订单 {{ title }} #{{ index }}</template>
      </OrderList>`
    );
    const [list] = result.nodes;
    expect(list.directives).toEqual([
      {
        name: 'vFor',
        value: { type: 'JSExpression', value: 'rows' },
        iterator: { item: 'row', index: 'index' }
      }
    ]);
    expect(list.children).toMatchObject([
      {
        slot: { name: 'summary', params: ['title'] },
        children: {
          children: [
            { name: 'span', children: '订单 ' },
            {
              name: 'span',
              children: { type: 'JSExpression', value: 'title' }
            },
            { name: 'span', children: ' #' },
            {
              name: 'span',
              children: { type: 'JSExpression', value: 'index' }
            }
          ]
        }
      }
    ]);

    const summary = Array.isArray(list.children) ? list.children[0] : undefined;
    expect(result.context[summary?.id ?? '']).toEqual(
      new Set(['row', 'index', 'title'])
    );
  });

  test('修复对象绑定、文本和 HTML 指令的 state 引用，重复修复无改动', () => {
    const source = `
<template>
  <section v-bind="sectionAttrs">
    <h2 v-text="title" />
    <div v-html="description" />
    <div v-bind="state.sectionAttrs" />
  </section>
</template>
<script>
import { defineComponent, reactive } from 'vue';
export default defineComponent({
  setup() {
    const state = reactive({ sectionAttrs: {}, title: '', description: '' });
    return { state };
  }
});
</script>
<style scoped>
section { padding: 8px; }
</style>`;
    const original = parseSFC(source);
    const expectedTemplate = original.template
      .trim()
      .replace('v-bind="sectionAttrs"', 'v-bind="state.sectionAttrs"')
      .replace('v-text="title"', 'v-text="state.title"')
      .replace('v-html="description"', 'v-html="state.description"');

    const result = checkAndFixStatePrefix(source);
    const fixed = parseSFC(result.fixedCode);

    expect(result.fixed).toBe(true);
    expect(fixed.template.trim()).toBe(expectedTemplate);
    expect(fixed.script).toBe(original.script);
    expect(fixed.styles).toEqual(original.styles);
    expect(
      result.changes.map(({ original, fixed }) => [original, fixed])
    ).toEqual([
      ['sectionAttrs', 'state.sectionAttrs'],
      ['title', 'state.title'],
      ['description', 'state.description']
    ]);
    expect(checkAndFixStatePrefix(result.fixedCode)).toMatchObject({
      fixed: false,
      fixedCode: result.fixedCode,
      changes: []
    });
  });
});
