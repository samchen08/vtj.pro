import { afterEach, describe, expect, it, vi } from 'vitest';
import * as Vue from 'vue';
import { BlockModel, NodeModel } from '@vtj/core';
import { Access, ContextMode, MemoryService, Provider } from '@vtj/renderer';
import type { Designer } from '../src/framework/designer';
import { Renderer } from '../src/framework/renderer';
import { Report } from '../src/framework/report';

const cleanups: (() => void)[] = [];
afterEach(() => cleanups.splice(0).forEach((cleanup) => cleanup()));

async function renderPage() {
  const block = new BlockModel({
    id: 'page-move',
    name: 'MovePage',
    nodes: [
      {
        id: 'root-a',
        name: 'div',
        children: [{ id: 'child-1', name: 'span', children: '节点' }]
      },
      { id: 'root-b', name: 'div', children: [] }
    ]
  });
  const host = document.createElement('div');
  document.body.appendChild(host);
  const service = new MemoryService();
  const provider = new Provider({ service, mode: ContextMode.Design });
  const report = new Report(null, new Access({}), service, false);
  const designer = {
    engine: {
      skeleton: {
        getRegion: () => ({ regionRef: { isDesignerActive: () => true } })
      }
    },
    selected: Vue.shallowRef(null)
  } as unknown as Designer;
  const renderer = new Renderer(
    {
      window,
      Vue,
      VueRouter: undefined,
      library: {},
      materials: {},
      components: {},
      apis: {},
      container: host,
      globals: {},
      libraryLocaleMap: {},
      locales: {}
    },
    service,
    provider,
    report,
    null,
    designer
  );
  cleanups.push(() => {
    renderer.dispose();
    block.dispose();
    host.remove();
  });
  const [child] = block.nodes[0].children as NodeModel[];
  const renderedChild = () => host.querySelector('[data-vtj="child-1"]');
  renderer.render(block, {
    id: block.id,
    name: block.name,
    title: '移动页面',
    type: 'page'
  });
  await vi.waitFor(() => expect(renderedChild()).not.toBeNull());
  return { block, renderer, host, child, renderedChild };
}

describe('Renderer 画布同步', () => {
  it('跨父级移动后只在目标容器渲染节点', async () => {
    const { block, renderer, host, child, renderedChild } = await renderPage();
    const app = renderer.app;
    expect(renderedChild()?.parentElement?.dataset.vtj).toBe('root-a');

    block.move(child, block.nodes[1], 'inner');
    await Vue.nextTick();

    expect(host.querySelectorAll('[data-vtj="child-1"]')).toHaveLength(1);
    expect(renderedChild()?.parentElement?.dataset.vtj).toBe('root-b');
    expect(renderer.app).toBe(app);
  });

  it('节点属性变更就地同步，区块样式变更重建画布', async () => {
    const { block, renderer, host, child, renderedChild } = await renderPage();
    const app = renderer.app;

    child.setProp('title', '更新提示');
    await Vue.nextTick();

    expect(renderedChild()?.getAttribute('title')).toBe('更新提示');
    expect(renderer.app).toBe(app);

    block.setCss('.page { color: red; }');
    await vi.waitFor(() => expect(renderedChild()).not.toBeNull());

    expect(renderer.app).not.toBe(app);
    expect(host.childElementCount).toBe(1);
    expect(renderedChild()?.getAttribute('title')).toBe('更新提示');
  });

  it('忽略其它区块的变更', async () => {
    const { renderer, renderedChild } = await renderPage();
    const app = renderer.app;
    const other = new BlockModel({ id: 'another-page', name: 'AnotherPage' });
    cleanups.push(() => other.dispose());

    other.addNode(new NodeModel({ id: 'unrelated', name: 'div' }));
    await Vue.nextTick();

    expect(renderer.app).toBe(app);
    expect(renderedChild()?.textContent).toBe('节点');
  });
});
