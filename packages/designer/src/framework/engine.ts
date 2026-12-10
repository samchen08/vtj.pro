import {
  createApp,
  onUnmounted,
  unref,
  inject,
  shallowReactive,
  ref,
  nextTick,
  triggerRef,
  type ShallowReactive,
  type InjectionKey,
  type MaybeRef,
  type App,
  type Ref
} from 'vue';
import {
  Base,
  ProjectModel,
  BlockModel,
  HistoryModel,
  emitter,
  EVENT_BLOCK_CHANGE,
  EVENT_NODE_CHANGE,
  EVENT_PROJECT_BLOCKS_CHANGE,
  EVENT_PROJECT_PAGES_CHANGE,
  EVENT_PROJECT_DEPS_CHANGE,
  EVENT_PROJECT_CHANGE,
  EVENT_PROJECT_ACTIVED,
  EVENT_PROJECT_PUBLISH,
  EVENT_PROJECT_FILE_PUBLISH,
  EVENT_HISTORY_CHANGE,
  EVENT_HISTORY_LOAD,
  EVENT_PROJECT_GEN_SOURCE,
  type Service,
  type Emitter,
  type ProjectSchema,
  type BlockFile,
  type ProjectModelEvent,
  type PageFile,
  type HistoryItem,
  type HistoryModelEvent,
  type BlockSchema,
  type EnhanceConfig,
  getSourceFilePath
} from '@vtj/core';
import {
  type Context,
  ContextMode,
  Provider,
  Access,
  REMOTE,
  ACCESS,
  type ProvideAdapter
} from '@vtj/renderer';
import { logger, isBoolean, delay } from '@vtj/utils';
import { SkeletonWrapper, type SkeletonWrapperInstance } from '../wrappers';
import { depsManager, widgetManager } from '../managers';
import { Simulator } from './simulator';
import { Assets } from './assets';
import { Report } from './report';
import { OpenApi } from './openapi';
import { State } from './state';
import { ToolRegistry } from './ToolRegistry';
import { message, alert } from '../utils';

export const engineKey: InjectionKey<ShallowReactive<Engine>> =
  Symbol('VtjEngine');

const PROJECT_HISTORY_ID = '__project__';

/**
 * 设计器引擎配置选项
 */
export interface EngineOptions {
  /**
   * 设计器渲染容器
   */
  container: MaybeRef<HTMLElement | undefined>;
  /**
   * 设计器文件服务
   */
  service: Service;
  /**
   * 当前加载的项目信息
   */
  project?: Partial<ProjectSchema>;
  /**
   * 项目依赖，优先于 project 的 dependencies
   */
  dependencies?: Record<string, () => Promise<any>>;
  /**
   * 项目物料，优先于 project 的 dependencies
   */
  materials?: Record<string, () => Promise<any>>;
  /**
   *  依赖库选项配置
   */
  libraryOptions?: Record<string, any>;
  /**
   * 内置物料路径 BasePath
   */
  materialPath?: string;
  /**
   * 全局变量
   */
  globals?: Record<string, any>;
  /**
   * 设计器画布适配
   */
  adapter?: Partial<ProvideAdapter>;
  /**
   * 设计器初始化后执行的回调
   */
  install?: (app: App, engine?: Engine) => void;

  /**
   * 页面路由 base
   */
  pageBasePath?: string;

  /**
   * 页面路由名称
   */
  pageRouteName?: string;
  /**
   * 这个是引擎自己的Access，不是业务应用，应用的在 adapter 中设置
   */
  access?: Access;
  /**
   * 远程服务host
   */
  remote?: string | null;

  /**
   * 授权登录
   */
  auth?: string | (() => Promise<any>);

  /**
   * 开启版本检查
   */
  checkVersion?: boolean;

  /**
   * 开启遥测上报，默认 true
   */
  report?: boolean;

  /**
   * 适配远程接口
   */
  openApi?: OpenApi;

  /**
   * 开启应用整强
   */
  enhance?: boolean | EnhanceConfig;

  /**
   * 关闭页面内嵌到母版功能
   */
  noMask?: boolean;

  /**
   * 开发工具路径
   */
  devtools?: string;
}

export const SAVE_BLOCK_FILE_FINISH = 'SAVE_BLOCK_FILE_FINISH';

/**
 * 设计器引擎核心类，负责管理设计器的整体生命周期和状态
 * 包括项目管理、文件操作、历史记录、渲染等核心功能
 */
export class Engine extends Base {
  public app?: App; // Vue应用实例
  public skeleton?: SkeletonWrapperInstance | null; // 设计器骨架实例
  public container: MaybeRef<HTMLElement | undefined>; // 设计器挂载容器
  public service: Service; // 文件服务接口
  public assets: Assets; // 资源管理器
  public simulator: Simulator; // 模拟器实例
  public emitter: Emitter = emitter; // 事件发射器
  public project: Ref<ProjectModel | null> = ref(null); // 当前项目模型
  public current: Ref<BlockModel | null> = ref(null); // 当前编辑的区块模型
  public context: Ref<Context | null> = ref(null); // 当前上下文
  public isEmptyCurrent: Ref<boolean> = ref(false); // 当前区块是否为空
  public history: Ref<HistoryModel | null> = ref(null); // 历史记录管理器
  public projectHistory: Ref<HistoryModel | null> = ref(null); // 项目历史记录管理器
  public provider: Provider; // 提供者实例
  public adapter?: Partial<ProvideAdapter>; // 适配器配置
  /**
   * 当current变化时，更新该值，用于通知组件更新
   */
  public changed: Ref<symbol> = ref(Symbol()); // 变更标记
  public access?: Access; // 权限控制器
  public remote?: string | null = null; // 远程服务地址
  public report: Report; // 报告服务
  public checkVersion: boolean = true; // 是否检查版本
  public openApi?: OpenApi; // OpenAPI服务
  public state = new State(); // 引擎状态
  public toolRegistry = new ToolRegistry();
  constructor(public options: EngineOptions) {
    super();
    const {
      container,
      service,
      project = {},
      globals = {},
      dependencies,
      materials,
      materialPath = './',
      libraryOptions = {},
      pageRouteName,
      adapter,
      install,
      access,
      remote = REMOTE,
      checkVersion = true,
      report = true,
      openApi,
      enhance = false
    } = this.options;
    this.container = container;
    this.service = service;
    this.openApi = openApi;
    this.adapter = adapter;
    this.provider = new Provider({
      mode: ContextMode.Design,
      globals,
      project,
      service,
      dependencies,
      materials,
      materialPath,
      libraryOptions,
      adapter,
      pageRouteName,
      install
    });
    this.assets = new Assets(this.service, this.provider);
    this.simulator = new Simulator({
      engine: this,
      materialPath,
      enhance: this.getEnhanceConfig(enhance)
    });
    this.access = access || new Access({ alert, ...ACCESS });
    this.remote = remote;
    this.report = new Report(this.remote, this.access, this.service, report);
    this.checkVersion = checkVersion;
    this.bindEvents();
    this.init(project as ProjectSchema).then(this.render.bind(this));
    onUnmounted(this.dispose.bind(this));
  }
  /**
   * 初始化引擎
   * @param project 项目Schema
   */
  private async init(project: ProjectSchema) {
    const platform = project.platform;
    if (platform) {
      project.dependencies = depsManager.merge(
        project.dependencies || [],
        platform
      );
    }

    const dsl = await this.service.init(project, true).catch((e) => {
      logger.warn('VTJEngine service init fail.', e);
      return null;
    });

    if (dsl) {
      if (dsl.platform === 'uniapp') {
        widgetManager.set('UniConfig', {
          invisible: false
        });
        widgetManager.set('Globals', {
          invisible: true
        });
      }
      if (dsl.platform !== 'web') {
        widgetManager.set('ProjectConfig', {
          invisible: true
        });
      }
      dsl.dependencies = depsManager.merge(
        dsl.dependencies || [],
        dsl.platform
      );
      this.project.value = new ProjectModel(dsl);
      this.provider.project = this.project.value;
      await this.initProjectHistory();
      this.saveMaterials();
      this.triggerReady();
      this.report.setProject(this.project.value);
      this.report.init();
    }
  }
  /**
   * 获取增强配置
   * @param enhance 增强配置或布尔值
   * @returns 增强配置对象
   */
  private getEnhanceConfig(enhance: boolean | EnhanceConfig) {
    if (enhance) {
      const pathname = location.pathname;
      return isBoolean(enhance)
        ? {
            name: 'VTJEnhance',
            urls: [
              `${pathname}enhance/enhance.css`,
              `${pathname}enhance/enhance.umd.js`
            ]
          }
        : enhance;
    }
  }
  /**
   * 检查项目是否被锁定
   * @param slient 是否静默检查
   * @returns 是否被锁定
   */
  private checkLocked(slient?: boolean) {
    const lockedBy = this.project.value?.locked;
    const isLocked = !!lockedBy;
    const info = this.access?.getData();
    if (isLocked && info?.name !== lockedBy) {
      if (!slient) {
        alert(`项目已被[ ${lockedBy} ]锁定，无法更新`);
      }
      return true;
    }
  }

  /**
   * 渲染设计器界面
   */
  private render() {
    const container = unref(this.container);
    if (container) {
      const app = createApp(SkeletonWrapper);
      if (this.options.install) {
        app.use(this.options.install, this);
      }
      app.provide(engineKey, shallowReactive(this));
      app.mount(container);
      this.app = app;
    } else {
      logger.warn('VTJEngine constructor param [ container ] is undefined');
    }
  }

  /**
   * 绑定所有事件监听器
   */
  private bindEvents() {
    emitter.on(EVENT_PROJECT_CHANGE, (e) => this.saveProject(e));
    emitter.on(EVENT_PROJECT_BLOCKS_CHANGE, (e) => this.saveBlockFile(e));
    // 区块文件新增/删除/改名后，Provider 缓存的区块 DSL 需要整体失效
    emitter.on(EVENT_PROJECT_BLOCKS_CHANGE, () =>
      this.provider.clearDslCache()
    );
    emitter.on(EVENT_PROJECT_PAGES_CHANGE, (e) => this.saveBlockFile(e));
    emitter.on(EVENT_PROJECT_DEPS_CHANGE, () => this.saveMaterials());
    emitter.on(EVENT_PROJECT_ACTIVED, (e) => this.activeFile(e));
    emitter.on(EVENT_PROJECT_PUBLISH, () => this.publish());
    emitter.on(EVENT_PROJECT_FILE_PUBLISH, () => this.publishCurrent());
    // 区块内容变更后立即失效其 DSL 缓存，避免下次重建读到旧内容
    emitter.on(EVENT_BLOCK_CHANGE, (e) => this.provider.clearDslCache(e.id));
    emitter.on(EVENT_BLOCK_CHANGE, (e) => this.changeFile(e));
    emitter.on(EVENT_NODE_CHANGE, () => this.changeCurrentFile());
    emitter.on(EVENT_HISTORY_CHANGE, (e) => this.saveHistory(e));
    emitter.on(EVENT_HISTORY_LOAD, (e) => this.loadHistory(e));
    emitter.on(EVENT_PROJECT_GEN_SOURCE, () => this.genSource());
  }

  /**
   * 激活文件处理
   * @param e 项目模型事件
   */
  private async activeFile(e: ProjectModelEvent) {
    await nextTick();
    const project = e.model;
    const file = e.model.currentFile;
    if (file?.id === this.current.value?.id) return;
    if (file) {
      if (project.isPageFile(file) && !!file.raw) {
        return;
      }
      const dsl = await this.service.getFile(file.id, project.toDsl());
      if (project.currentFile?.id !== file.id) return;
      if (dsl) {
        file.dsl = dsl;
      }
    }

    if (file?.dsl) {
      const block = new BlockModel(file.dsl);
      await this.updateCurrent(block);
      await this.initHistory(block);
    } else {
      this.updateCurrent(null);
    }
    triggerRef(this.project);
  }

  /**
   * 处理文件变更
   * @param e 区块模型
   */
  private async changeFile(e: BlockModel) {
    if (this.checkLocked()) return;
    await nextTick();
    const dsl = e.toDsl();
    this.service.saveFile(dsl, this.project.value?.toDsl());
    this.updateCurrent(e);
    if (this.state.autoHistory) {
      this.history.value?.add(dsl);
      triggerRef(this.history);
    }
  }

  private changeCurrentFile() {
    this.saveCurrentFile();
    if (this.current.value && this.state.autoHistory) {
      this.history.value?.add(this.current.value.toDsl());
      triggerRef(this.history);
    }
  }

  private async updateCurrent(
    block: BlockModel | null,
    isTrigger: boolean = true
  ) {
    this.current.value = block;
    await nextTick();
    this.context.value = this.simulator.renderer?.context || null;
    this.isEmptyCurrent.value = this.current.value?.nodes.length === 0;
    this.changed.value = Symbol();
    if (isTrigger) {
      triggerRef(this.context);
    }
  }

  /**
   * 保存项目
   * @param e 项目模型事件
   */
  private async saveProject(e: ProjectModelEvent) {
    if (this.checkLocked()) return;
    const project = e.model;
    const dsl = project.toDsl();
    const saved = await this.service.saveProject(dsl, e.type);
    if (saved && this.state.autoHistory) {
      this.projectHistory.value?.add(dsl);
    }
    triggerRef(this.project);
  }

  /**
   * 保存区块文件
   * @param e 项目模型事件
   */
  private async saveBlockFile(e: ProjectModelEvent) {
    if (this.checkLocked()) return;
    const type = e.type;
    const project = e.model;
    const projectDsl = project.toDsl();
    if (type === 'create') {
      const file = e.data as BlockFile | PageFile;
      if (project.isPageFile(file) && !!file.raw) {
        await this.service.createRawPage(file, projectDsl);
        message(
          `源码文件已经生成：/${getSourceFilePath(file, project.platform)}`,
          'success'
        );
      } else {
        file.dsl && (await this.service.saveFile(file.dsl, projectDsl));
      }
    }

    if (type === 'update') {
      const file = e.data as BlockFile | PageFile;
      const previous = e.previous;
      if (project.isPageFile(file) && (file.dir || file.raw)) {
        return;
      }
      const dsl = await this.service.getFile(file.id, projectDsl);
      if (dsl) {
        dsl.name = file.name;
        Object.assign(dsl, file.dsl || {});
        await this.service.saveFile(dsl, projectDsl);
        if (
          previous &&
          getSourceFilePath(previous, project.platform) !==
            getSourceFilePath(file, project.platform)
        ) {
          await this.service.removeRawPage(
            previous.id,
            projectDsl,
            previous
          );
          await this.service.publishFile(projectDsl, file);
        }
      }
    }

    if (type === 'delete') {
      const file = e.data as BlockFile | PageFile;
      if (file && project.isPageFile(file) && !!file.raw) {
        await this.service.removeRawPage(file.id, projectDsl, file);
      } else {
        if (file && !(file as PageFile).dir) {
          await this.service.removeFile(file.id, projectDsl);
          await this.service.removeRawPage(file.id, projectDsl, file);
          await this.service.removeHistory(file.id, projectDsl);
        }
      }
    }

    if (type === 'clone') {
      const { source, target } = e.data;
      const dsl = await this.service.getFile(source.id, projectDsl);
      if (dsl) {
        dsl.id = target.id;
        dsl.name = target.name;
        await this.service.saveFile(dsl, projectDsl);
      }
    }
    triggerRef(this.project);
    this.emitter.emit(SAVE_BLOCK_FILE_FINISH, e);
  }

  onSaveBlockFileFinish(callback: (e: ProjectModelEvent) => void) {
    const _callback = (e: any) => {
      callback(e);
      this.emitter.off(SAVE_BLOCK_FILE_FINISH, _callback);
    };
    this.emitter.on(SAVE_BLOCK_FILE_FINISH, _callback);
  }

  /**
   * 保存物料资源
   */
  private async saveMaterials() {
    await nextTick();
    this.simulator.ready(() => {
      const project = this.project.value;
      if (project) {
        // this.assets.load([]);
        const map = this.assets.componentMap;
        this.service.saveMaterials(project.toDsl(), map);
      }
    });
  }

  private saveCurrentFile() {
    if (this.checkLocked()) return;
    const current = this.current.value;
    if (current) {
      this.updateCurrent(current);
      this.service.saveFile(current.toDsl(), this.project.value?.toDsl());
    }
  }

  /**
   * 初始化历史记录
   * @param block 区块模型
   */
  private async initHistory(block: BlockModel | null) {
    if (block) {
      const dsl = await this.service
        .getHistory(block.id, this.project.value?.toDsl())
        .catch(() => null);
      if (this.current.value?.id !== block.id) return;
      this.history.value = new HistoryModel({
        ...dsl,
        id: block.id,
        type: 'file'
      });
    } else {
      this.history.value = null;
    }
  }

  /**
   * 初始化项目历史记录
   */
  private async initProjectHistory() {
    const projectDsl = this.project.value?.toDsl();
    if (!projectDsl) return;
    const dsl = await this.service
      .getHistory(PROJECT_HISTORY_ID, projectDsl)
      .catch(() => null);
    this.projectHistory.value = new HistoryModel({
      ...dsl,
      id: PROJECT_HISTORY_ID,
      type: 'project'
    });
  }

  /**
   * 保存历史记录
   * @param e 历史模型事件
   */
  private async saveHistory(e: HistoryModelEvent) {
    if (this.checkLocked(true)) return;
    const type = e.type;
    const history = e.model;
    const projectDsl = this.project.value?.toDsl();
    if (type === 'create' || type === 'update') {
      await this.service.saveHistoryItem(
        history.id as string,
        e.data,
        projectDsl
      );
    }
    if (type === 'delete') {
      await this.service.removeHistoryItem(
        history.id as string,
        e.data as string[],
        projectDsl
      );
    }

    if (type === 'clear') {
      await this.service.removeHistoryItem(
        history.id as string,
        e.data,
        projectDsl
      );
    }

    const dsl = history.toDsl();
    await this.service.saveHistory(dsl, projectDsl);
    if (history.type === 'project') {
      triggerRef(this.projectHistory);
    } else {
      triggerRef(this.history);
    }
  }

  /**
   * 加载历史记录
   * @param e 历史模型事件
   */
  private async loadHistory(e: HistoryModelEvent) {
    if (this.checkLocked()) return;
    const history = e.model;
    const data = e.data as HistoryItem;
    const project = this.project.value;
    const current = this.current.value;
    const projectDsl = project?.toDsl();
    const isCurrentFile = () =>
      this.project.value === project &&
      this.current.value === current &&
      current?.id === history.id &&
      project?.currentFile?.id === history.id;
    try {
      const item = await this.service.getHistoryItem(
        history.id,
        data.id,
        projectDsl
      );
      if (!item?.dsl || this.project.value !== project) return;
      if (history.type === 'project') {
        await this.loadProjectHistory(item.dsl as ProjectSchema);
        triggerRef(this.projectHistory);
      } else {
        if (!isCurrentFile()) return;
        const dsl = item.dsl as BlockSchema;
        const saved = await this.service.saveFile(dsl, projectDsl);
        if (!saved) throw new Error('Save file history fail');
        this.provider.clearDslCache(history.id);
        if (!isCurrentFile()) return;
        await this.updateCurrent(new BlockModel(dsl));
        triggerRef(this.history);
      }
      message('已载入历史记录', 'success');
    } catch (e) {
      logger.warn('VTJEngine load history fail.', e);
      message('载入历史记录失败', 'warning');
    }
  }

  /**
   * 加载项目历史记录
   */
  private async loadProjectHistory(dsl: ProjectSchema) {
    const currentProject = this.project.value;
    if (
      !currentProject ||
      !dsl.__VTJ_PROJECT__ ||
      dsl.id !== currentProject.id
    ) {
      throw new Error('Invalid project history');
    }

    const currentFileId = currentProject.currentFile?.id;
    const project = new ProjectModel({
      ...dsl,
      locked: currentProject.locked,
      __BASE_PATH__: currentProject.__BASE_PATH__,
      __UID__: currentProject.__UID__
    });
    const currentFile = currentFileId
      ? project.getFile(currentFileId)
      : undefined;
    if (currentFile) {
      currentFile.dsl = this.current.value?.toDsl();
      project.active(currentFile, true);
    }

    const saved = await this.service.saveProject(project.toDsl(), 'update');
    if (!saved) {
      throw new Error('Save project history fail');
    }

    this.project.value = project;
    this.provider.project = project;
    this.report.setProject(project);
    if (!currentFile) {
      await this.updateCurrent(null);
      this.history.value = null;
    }
    triggerRef(this.project);
  }

  /**
   * 发布项目
   */
  private async publish() {
    if (this.checkLocked()) return;
    const project = this.project.value;
    if (project) {
      const dsl = {
        ...project.toDsl(),
        pages: project.getPages()
      };
      const ret = await this.service.publish(dsl);
      if (ret) {
        message('整站发布成功', 'success');
      }
    }
  }

  /**
   * 生成源代码
   * @returns 生成的源代码
   */
  public async genSource() {
    if (this.checkLocked()) return;
    const project = this.project.value;
    if (project) {
      const dsl = {
        ...project.toDsl(),
        pages: project.getPages()
      };
      return dsl ? await this.service.genSource(dsl) : undefined;
    }
  }

  /**
   * 应用AI生成的DSL
   * @param dsl 区块Schema
   * @returns 是否成功应用（项目被锁定或非本人锁定时返回 false）
   */
  public async applyAI(dsl: BlockSchema) {
    if (this.checkLocked()) return false;
    const current = this.current.value;
    if (current && current.id === dsl.id) {
      // 复用当前实例更新，避免新建 BlockModel 造成全局实例累积
      current.update(dsl);
    } else {
      const block = new BlockModel(dsl);
      block.update(dsl);
    }
    return true;
  }

  /**
   * 发布当前文件
   */
  private async publishCurrent() {
    if (this.checkLocked()) return;
    const project = this.project.value;
    const current = project?.currentFile;
    if (project && current) {
      const dsl = {
        ...project.toDsl(),
        pages: project.getPages()
      };

      const ret = await this.service.publishFile(dsl, current);
      if (ret) {
        message('发布成功', 'success');
      }
    }
  }

  /**
   * 销毁引擎，清理资源
   */
  dispose() {
    this.emitter.all.clear();
    this.simulator.dispose();
    if (this.app) {
      this.app.unmount();
      this.container = undefined;
    }
  }

  /**
   * 打开指定文件
   * @param fileId 文件ID
   */
  async openFile(fileId?: string) {
    const project = this.project.value;
    if (!project) return;
    const apps = this.skeleton?.getRegion('Apps');
    let id = fileId || project.homepage;
    const pages = project.getPages();
    if (!id) {
      id = pages[0]?.id;
    }
    if (!project || !apps || !id) return;

    const page = project.getPage(id);
    if (page && !page.raw) {
      apps.regionRef?.setActive('Pages');
      this.simulator.ready(async () => {
        project.active(page);
        await delay(1000);
        this.simulator.designer.value?.setSelected(this.current.value);
      });
    }

    const block = project.getBlock(id);
    if (block) {
      apps.regionRef?.setActive('Blocks');
      this.simulator?.ready(async () => {
        project.active(block);
        await delay(1000);
        this.simulator.designer.value?.setSelected(this.current.value);
      });
    }
  }
}

/**
 * 在Vue组件中使用引擎的hook
 * @returns 引擎实例
 */
export function useEngine() {
  const engine = inject(engineKey, null);
  if (!engine) {
    logger.error('VTJEngine is not exist');
  }
  return engine as ShallowReactive<Engine>;
}
