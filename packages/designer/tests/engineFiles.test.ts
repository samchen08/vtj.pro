import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp, nextTick } from 'vue';
import type {
  BlockSchema,
  HistoryItem,
  PageFile,
  ProjectModel,
  ProjectModelEvent
} from '@vtj/core';
import { Access, MemoryService } from '@vtj/renderer';
import { Engine } from '../src/framework/engine';
import { alert, message } from '../src/utils';

vi.mock('../src/wrappers', () => ({ SkeletonWrapper: { render: () => null } }));
vi.mock('../src/utils', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/utils')>()),
  alert: vi.fn(),
  message: vi.fn()
}));

const cleanups: (() => void)[] = [];

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  cleanups.splice(0).forEach((cleanup) => cleanup());
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.clearAllMocks();
  vi.restoreAllMocks();
});

async function createEngine(locked = '') {
  const page: PageFile = {
    id: 'orders',
    type: 'page',
    name: 'Orders',
    title: '订单',
    filePath: 'orders',
    routePath: '/page/orders'
  };
  const original: BlockSchema = {
    id: page.id,
    name: page.name,
    nodes: [{ id: 'heading', name: 'h1', children: '订单' }]
  };
  const service = new MemoryService();
  await service.saveFile(original);
  const createRawPage = vi
    .spyOn(service, 'createRawPage')
    .mockResolvedValue(true);
  const removeRawPage = vi
    .spyOn(service, 'removeRawPage')
    .mockResolvedValue(true);
  const publishFile = vi.spyOn(service, 'publishFile').mockResolvedValue(true);
  const genSource = vi
    .spyOn(service, 'genSource')
    .mockResolvedValue('/project.zip');
  const access = new Access({});
  vi.spyOn(access, 'getData').mockReturnValue({
    name: 'editor',
    token: 'test',
    permissions: []
  });
  let engine!: Engine;
  const host = createApp({
    setup() {
      engine = new Engine({
        container: document.createElement('div'),
        service,
        access,
        report: false,
        project: {
          id: 'project',
          name: 'Project',
          platform: 'web',
          locked,
          pages: [
            {
              id: 'folder',
              type: 'page',
              name: 'Folder',
              title: '目录',
              dir: true,
              children: [page]
            }
          ]
        }
      });
      return () => null;
    }
  });
  host.mount(document.createElement('div'));
  cleanups.push(() => host.unmount());
  await new Promise<void>((resolve) => engine.ready(resolve));
  await nextTick();
  const project = engine.project.value!;

  return {
    engine,
    project,
    service,
    page,
    original,
    createRawPage,
    removeRawPage,
    publishFile,
    genSource
  };
}

async function activate(engine: Engine, project: ProjectModel, id: string) {
  project.active(project.getPage(id)!);
  await vi.waitFor(() => expect(engine.history.value?.id).toBe(id));
}

function waitForFileSave(engine: Engine) {
  return new Promise<ProjectModelEvent>((resolve) =>
    engine.onSaveBlockFileFinish(resolve)
  );
}

async function saveSnapshot(
  service: MemoryService,
  id: string,
  dsl: BlockSchema
) {
  const snapshot = { id: 'snapshot', label: '历史版本', dsl };
  await service.saveHistory({ id, type: 'file', items: [snapshot] });
  await service.saveHistoryItem(id, snapshot);
  return snapshot;
}

describe('Engine 文件管理', () => {
  it('打开页面后复用当前模型应用 DSL，并同步文件、历史和渲染缓存', async () => {
    const { engine, project, service, page, original } = await createEngine();
    expect(engine.projectHistory.value?.id).toBe('__project__');
    await activate(engine, project, page.id);
    await expect(engine.provider.getDsl(page.id)).resolves.toMatchObject(
      original
    );
    const current = engine.current.value;
    const updated = {
      ...original,
      nodes: [{ id: 'heading', name: 'h1', children: '订单列表' }]
    };

    await expect(engine.applyAI(updated)).resolves.toBe(true);
    await vi.waitFor(() =>
      expect(engine.history.value?.items[0].dsl).toMatchObject(updated)
    );

    expect(engine.current.value).toBe(current);
    expect(engine.isEmptyCurrent.value).toBe(false);
    await expect(service.getFile(page.id)).resolves.toMatchObject(updated);
    await expect(engine.provider.getDsl(page.id)).resolves.toMatchObject(
      updated
    );
  });

  it('载入文件历史后将快照恢复到当前模型和存储', async () => {
    const { engine, project, service, page, original } = await createEngine();
    const previous = {
      ...original,
      nodes: [{ id: 'heading', name: 'h1', children: '历史标题' }]
    };
    const snapshot = await saveSnapshot(service, page.id, previous);
    await activate(engine, project, page.id);
    await expect(engine.provider.getDsl(page.id)).resolves.toMatchObject(
      original
    );

    engine.history.value?.load(snapshot.id);

    await vi.waitFor(() =>
      expect(service.getFile(page.id)).resolves.toMatchObject(previous)
    );
    expect(engine.current.value?.toDsl()).toMatchObject(previous);
    await expect(engine.provider.getDsl(page.id)).resolves.toMatchObject(
      previous
    );
  });

  it('切换到其他页面后忽略迟到的文件历史快照', async () => {
    const { engine, project, service, page, original } = await createEngine();
    const snapshot = await saveSnapshot(service, page.id, {
      ...original,
      nodes: []
    });
    const other: PageFile = {
      id: 'reports',
      type: 'page',
      name: 'Reports',
      title: '报表'
    };
    const otherDsl: BlockSchema = {
      id: other.id,
      name: other.name,
      nodes: [{ name: 'h1', children: '报表' }]
    };
    project.pages.push(other);
    await service.saveFile(otherDsl);
    await activate(engine, project, page.id);

    let resolveHistory!: (value: HistoryItem) => void;
    const pending = new Promise<HistoryItem>((resolve) => {
      resolveHistory = resolve;
    });
    const read = vi
      .spyOn(service, 'getHistoryItem')
      .mockReturnValueOnce(pending);
    const save = vi.spyOn(service, 'saveFile');
    engine.history.value!.load(snapshot.id);
    expect(read).toHaveBeenCalledWith(page.id, snapshot.id, expect.anything());

    await activate(engine, project, other.id);
    resolveHistory(snapshot);
    await vi.advanceTimersByTimeAsync(0);

    expect(project.currentFile?.id).toBe(other.id);
    expect(engine.current.value?.toDsl()).toMatchObject(otherDsl);
    expect(engine.history.value?.id).toBe(other.id);
    expect(save).not.toHaveBeenCalled();
  });

  it.each(['false', 'reject'])(
    '保存历史快照失败（%s）时保留当前页面并提示失败',
    async (failure) => {
      const { engine, project, service, page, original } = await createEngine();
      const snapshot = await saveSnapshot(service, page.id, {
        ...original,
        nodes: []
      });
      await activate(engine, project, page.id);
      const current = engine.current.value;
      const save = vi.spyOn(service, 'saveFile');
      if (failure === 'reject') {
        save.mockRejectedValueOnce(new Error('写入失败'));
      } else {
        save.mockResolvedValueOnce(false);
      }

      engine.history.value!.load(snapshot.id);
      await vi.advanceTimersByTimeAsync(0);

      expect(save).toHaveBeenCalledOnce();
      expect(engine.current.value).toBe(current);
      expect(engine.current.value?.toDsl()).toMatchObject(original);
      await expect(service.getFile(page.id)).resolves.toMatchObject(original);
      expect(message).toHaveBeenCalledWith('载入历史记录失败', 'warning');
      expect(message).not.toHaveBeenCalledWith('已载入历史记录', 'success');
    }
  );

  it('页面改名后保存 DSL 并清理原路径再生成新文件', async () => {
    const { engine, project, service, page, removeRawPage, publishFile } =
      await createEngine();
    const saved = waitForFileSave(engine);

    project.updatePage({ ...page, name: 'OrderList' });
    await saved;

    await expect(service.getFile(page.id)).resolves.toMatchObject({
      id: page.id,
      name: 'OrderList'
    });
    expect(removeRawPage).toHaveBeenCalledExactlyOnceWith(
      page.id,
      expect.objectContaining({ id: 'project' }),
      expect.objectContaining({ filePath: 'orders' })
    );
    expect(publishFile).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ id: 'project' }),
      expect.objectContaining({ id: page.id, filePath: 'order-list' })
    );
    expect(removeRawPage.mock.invocationCallOrder[0]).toBeLessThan(
      publishFile.mock.invocationCallOrder[0]
    );
  });

  it('复制页面保留内容，删除副本时清理文件和历史', async () => {
    const { engine, project, service, page, original, removeRawPage } =
      await createEngine();
    const cloned = waitForFileSave(engine);

    project.clonePage(project.getPage(page.id)!, 'folder');
    await cloned;

    const copy = project.getPages().find((item) => item.id !== page.id)!;
    const copiedDsl = await service.getFile(copy.id);
    expect(copiedDsl).toMatchObject({
      id: copy.id,
      name: copy.name,
      nodes: original.nodes
    });
    const snapshot = { id: 'copy-version', label: '副本历史', dsl: copiedDsl };
    await service.saveHistory({ id: copy.id, type: 'file', items: [snapshot] });
    await service.saveHistoryItem(copy.id, snapshot);
    const removed = waitForFileSave(engine);

    project.removePage(copy.id);
    await removed;

    expect(removeRawPage).toHaveBeenCalledWith(
      copy.id,
      expect.any(Object),
      expect.objectContaining({ id: copy.id })
    );
    await expect(service.getFile(copy.id)).rejects.toBeNull();
    await expect(service.getHistory(copy.id)).resolves.toMatchObject({
      items: []
    });
    await expect(service.getFile(page.id)).resolves.toMatchObject(original);
  });

  it('源码页面通过源码服务创建和删除', async () => {
    const { engine, project, service, page, createRawPage, removeRawPage } =
      await createEngine();
    await activate(engine, project, page.id);
    const created = waitForFileSave(engine);

    const raw = await project.createPage({
      id: 'raw',
      type: 'page',
      name: 'RawPage',
      title: '源码页',
      raw: true
    });
    await created;

    expect(createRawPage).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ id: raw.id, raw: true }),
      expect.any(Object)
    );
    await expect(service.getFile(raw.id)).rejects.toBeNull();
    const removed = waitForFileSave(engine);

    project.removePage(raw.id);
    await removed;

    expect(removeRawPage).toHaveBeenCalledExactlyOnceWith(
      raw.id,
      expect.any(Object),
      expect.objectContaining({ raw: true })
    );
    expect(engine.current.value?.id).toBe(page.id);
  });

  it('他人锁定时拒绝应用 DSL 和出码，锁定者可以按平铺页面出码', async () => {
    const { engine, project, service, page, original, genSource } =
      await createEngine('another-user');
    await activate(engine, project, page.id);

    await expect(engine.applyAI({ ...original, nodes: [] })).resolves.toBe(
      false
    );
    await expect(engine.genSource()).resolves.toBeUndefined();
    expect(genSource).not.toHaveBeenCalled();
    expect(alert).toHaveBeenCalledWith(expect.stringContaining('another-user'));
    expect(engine.current.value?.toDsl()).toMatchObject(original);
    await expect(service.getFile(page.id)).resolves.toMatchObject(original);

    project.locked = 'editor';
    await expect(engine.genSource()).resolves.toBe('/project.zip');
    expect(genSource).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        pages: [expect.objectContaining({ id: page.id })]
      })
    );
  });
});
