import { describe, expect, it, vi } from 'vitest';
import type {
  Material,
  NodeFromPlugin,
  NodeFromSchema,
  NodeFromUrlSchema
} from '@vtj/core';
import { ContextMode, MemoryService, Provider } from '@vtj/renderer';
import { Assets } from '../src/framework/assets';

function createAssets() {
  const service = new MemoryService();
  const project = { id: 'project' };
  const provider = new Provider({ service, project, mode: ContextMode.Design });
  return { assets: new Assets(service, provider), service, provider, project };
}

function createMaterial(name: string, order: number): Material {
  return {
    name,
    order,
    version: '1.0.0',
    library: name,
    label: name,
    categories: [{ id: 'basic', category: '基础' }],
    components: [{ name, categoryId: 'basic', package: name }]
  };
}

describe('Assets', () => {
  it('按顺序组织可见物料，隐藏组件仍可供已存在的节点使用', () => {
    const { assets } = createAssets();
    const first = createMaterial('FirstLibrary', 10);
    const second = createMaterial('SecondLibrary', 20);
    const hidden = { ...createMaterial('HiddenLibrary', 30), hidden: true };
    const privateComponent = {
      name: 'PrivateItem',
      categoryId: 'basic',
      hidden: true
    };
    first.components.push(privateComponent);

    assets.load([second, hidden, first]);

    const ownGroups = assets.groups.value.filter((group) =>
      [first.name, second.name, hidden.name].includes(group.name)
    );
    expect(ownGroups.map((group) => group.name)).toEqual([
      first.name,
      second.name
    ]);
    expect(ownGroups[0]).toMatchObject({
      count: 1,
      children: [
        { name: 'basic', count: 1, components: [{ name: first.name }] }
      ]
    });
    expect(assets.componentMap.get(privateComponent.name)).toEqual(
      privateComponent
    );
    expect(assets.componentMap.get(hidden.name)).toEqual(hidden.components[0]);

    assets.load([second]);
    expect(assets.componentMap.has(first.name)).toBe(false);
  });

  it('从区块 DSL 提取属性设置器、事件和插槽，清缓存后读取最新数据', async () => {
    const { assets, service, project } = createAssets();
    const from: NodeFromSchema = { type: 'Schema', id: 'panel' };
    const slots = [{ name: 'row', params: ['record'] }];
    const emits = [{ name: 'change', params: ['value'] }];
    await service.saveFile({
      id: from.id,
      name: 'Panel',
      props: ['title', { name: 'value', type: ['String', 'Number'] }],
      slots,
      emits
    });
    const getFile = vi.spyOn(service, 'getFile');

    const material = await assets.getBlockMaterial(from);

    expect(material).toMatchObject({
      id: from.id,
      name: 'Panel',
      from,
      props: [
        { name: 'title' },
        {
          name: 'value',
          type: ['String', 'Number'],
          setters: expect.arrayContaining(['InputSetter', 'NumberSetter'])
        }
      ],
      slots,
      events: emits
    });
    expect(assets.componentMap.get('Panel')).toBe(material);
    expect(getFile).toHaveBeenCalledExactlyOnceWith(from.id, project);

    await service.saveFile({ id: from.id, name: 'Panel' });
    await expect(assets.getBlockMaterial(from)).resolves.toMatchObject({
      slots
    });
    expect(getFile).toHaveBeenCalledOnce();
    assets.clearCaches();
    await expect(assets.getBlockMaterial(from)).resolves.toMatchObject({
      childIncludes: false,
      props: []
    });
    expect(getFile).toHaveBeenCalledTimes(2);
  });

  it('远程区块读取失败后可以重试，并复用成功加载的 DSL', async () => {
    const { assets, provider } = createAssets();
    const from: NodeFromUrlSchema = {
      type: 'UrlSchema',
      url: '/fixtures/panel.json'
    };
    const getDsl = vi
      .spyOn(provider, 'getDslByUrl')
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ name: 'RemotePanel' });

    await expect(assets.getBlockMaterial(from)).resolves.toBeNull();
    await expect(assets.getBlockMaterial(from)).resolves.toMatchObject({
      name: 'RemotePanel',
      from
    });
    await expect(assets.getBlockMaterial(from)).resolves.toMatchObject({
      name: 'RemotePanel',
      from
    });
    expect(getDsl).toHaveBeenCalledTimes(2);
    expect(getDsl).toHaveBeenLastCalledWith(from.url);
  });

  it('插件物料按区块名称注册并关联插件来源', async () => {
    const { assets, service } = createAssets();
    const from: NodeFromPlugin = {
      type: 'Plugin',
      urls: ['/fixtures/library.js']
    };
    const getPluginMaterial = vi
      .spyOn(service, 'getPluginMaterial')
      .mockResolvedValueOnce({ name: 'PluginPanel', slots: ['default'] })
      .mockResolvedValueOnce(null);

    const material = await assets.getBlockMaterial(from, 'AliasPanel');
    expect(getPluginMaterial).toHaveBeenCalledWith(from);
    expect(material).toEqual({ name: 'AliasPanel', from, slots: ['default'] });
    expect(assets.componentMap.get('AliasPanel')).toBe(material);

    await expect(
      assets.getBlockMaterial(from, 'MissingPanel')
    ).resolves.toBeNull();
    expect(assets.componentMap.has('MissingPanel')).toBe(false);
  });
});
