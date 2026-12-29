import { describe, expect, test } from 'vitest';
import { parseVue } from '../src';
import { generator } from '@vtj/coder';

const project = {
  name: 'Test',
  pages: [
    {
      id: 'page-1',
      type: 'page' as const,
      name: 'HomePage',
      title: 'Home',
      filePath: 'system/HomePage'
    }
  ],
  blocks: [
    {
      id: 'block-1',
      type: 'block' as const,
      name: 'UserCard',
      title: 'Card',
      filePath: 'user/UserCard'
    }
  ]
};

describe('schema block imports', () => {
  test('keeps block ids through DSL to Vue to DSL conversion', async () => {
    const source = await generator({
      dsl: {
        id: 'page-1',
        name: 'HomePage',
        apiMode: 'composition',
        nodes: [
          {
            id: 'node-1',
            name: 'UserCard',
            from: { type: 'Schema', id: 'block-1' }
          }
        ]
      },
      project,
      formatterDisabled: true
    });
    const result = await parseVue({
      project,
      id: 'page-1',
      name: 'HomePage',
      source
    });
    expect(result.nodes?.[0].from).toEqual({
      type: 'Schema',
      id: 'block-1'
    });
  });

  test('resolves alias imports back to stable block ids', async () => {
    const result = await parseVue({
      project,
      id: 'page-1',
      name: 'HomePage',
      source: `<template><UserCard /></template>
        <script setup lang="ts">
        import UserCard from '@/components/user/UserCard.vue';
        </script>`
    });
    expect(result.nodes?.[0].from).toEqual({
      type: 'Schema',
      id: 'block-1'
    });
  });

  test('keeps legacy id imports compatible', async () => {
    const result = await parseVue({
      project,
      id: 'page-1',
      name: 'HomePage',
      source: `<template><UserCard /></template>
        <script setup lang="ts">
        import UserCard from './block-1.vue';
        </script>`
    });
    expect(result.nodes?.[0].from).toEqual({
      type: 'Schema',
      id: 'block-1'
    });
  });

  test('does not treat unregistered local components as schema blocks', async () => {
    const result = await parseVue({
      project,
      id: 'page-1',
      name: 'HomePage',
      source: `<template><SearchForm /></template>
        <script setup lang="ts">
        import SearchForm from './SearchForm.vue';
        </script>`
    });
    expect(result.nodes?.[0].from).toBeFalsy();
  });
});

test.each([
  [undefined, '@/components/umgdp6lp.vue'],
  ['SHDDWDetailDrawerA', '@/components/SHDDWDetailDrawerA.vue'],
  ['survey/Detail', '@/components/survey/Detail.vue']
])(
  'keeps drawer bindings and Schema ID across round trips for filePath %s',
  async (filePath, path) => {
    const block = {
      id: 'umgdp6lp',
      type: 'block' as const,
      title: '点位详情',
      name: 'SHDDWDetailDrawerA',
      filePath
    };
    const options = {
      project: { ...project, blocks: [block] },
      id: 'page-1',
      name: 'HomePage'
    };
    const dsl = await parseVue({
      ...options,
      source: `<template>
      <button @click="openDetail(row)">详细地址</button>
      <SHDDWDetailDrawerA v-model:modelValue="detailVisible" :row="currentRow" />
    </template>
    <script setup lang="ts">
      import { ref } from 'vue';
      import SHDDWDetailDrawerA from '${path}';
      const row = ref({});
      const currentRow = ref(null);
      const detailVisible = ref(false);
      const openDetail = (value) => {
        currentRow.value = value;
        detailVisible.value = true;
      };
    </script>`
    });
    const source = await generator({ dsl, project: options.project });
    expect(source).toContain(`import ShddwDetailDrawerA from '${path}'`);
    expect(source).toContain('@click="openDetail(row)"');
    expect(source).toContain('v-model:modelValue="detailVisible"');
    expect(source).toContain(':row="currentRow"');
    expect(source).toContain('detailVisible.value = true');
    const saved = await parseVue({ ...options, source });
    expect(saved.nodes?.[1]).toMatchObject({
      name: 'ShddwDetailDrawerA',
      from: { type: 'Schema', id: block.id }
    });
  }
);
