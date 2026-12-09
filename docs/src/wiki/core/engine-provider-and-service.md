# Engine、Provider 与 Service

在 Web 设计器里改一句按钮文字，会发生三种不同的操作。Engine 修改并保存编辑模型，预览页的 Provider 读取 DSL 并创建组件，发布时文件服务生成 Vue 文件供应用加载。沿着同一个文件 ID 跟踪这几个动作，就能判断问题出在编辑、文件存储还是应用装配。

| 对象                         | 管理的内容                                                      | 常用入口                                                                   |
| ---------------------------- | --------------------------------------------------------------- | -------------------------------------------------------------------------- |
| `Engine` · `@vtj/designer`   | 设计会话、当前文件、物料、画布与编辑历史。                      | 打开文件、监听模型变更、保存、发布。                                       |
| `Provider` · `@vtj/renderer` | 运行模式、项目资源、组件、业务 API、路由、应用注入和 DSL 缓存。 | `createProvider`、`getRenderComponent`、`createDslRenderer`。              |
| `Service` · `@vtj/core`      | 项目、文件、历史、静态资源、源码转换和发布的接口契约。          | `init`、`getFile`、`saveFile`、`publishFile`。宿主决定实际存储和出码方式。 |

<figure class="wiki-diagram">
  <div tabindex="0" aria-label="设计器和独立应用的启动流程">
    <img src="../diagrams/engine-provider-service.svg" alt="设计器由 Engine 初始化项目并为画布配置 Design Provider；独立应用由 Provider 读取模块表或使用 Service 初始化，随后安装到 Vue 应用">
  </div>
  <figcaption>横向滑动查看完整图解</figcaption>
</figure>

## 设计器初始化

### Engine 建立一场编辑会话

本地设计器的入口在 `platforms/pro/ide/views/index.vue`。它建立 `LocalService`，读取扩展配置，并在 Vue 组件中创建 `Engine`。宿主可以通过扩展选项替换传给 Engine 的 Service 或注入适配器。

1. 构造函数创建 `ContextMode.Design` 的 Provider、`Assets` 与 `Simulator`，绑定项目、区块、节点和历史事件。这个 Provider 等待 Engine 交付项目模型。
2. Engine 调用 `service.init(project, true)`，合并当前平台依赖，把返回的项目包装成 `ProjectModel`，同时交给 `engine.project.value` 和 `engine.provider.project`。
3. Engine 读取项目历史，安排物料映射保存并触发 `engine.ready`。随后挂载设计器骨架。Simulator 另行准备 iframe 的 Vue、脚本和组件表，画布就绪后才有可用的渲染上下文。

接入扩展时，用 `engine.ready(callback)` 读取项目或打开文件。Design Provider 的就绪早于 Engine 装载项目，只有 Engine 完成初始化后才有对应的项目模型。需要读取画布 DOM、当前区块的运行时上下文或物料映射时，等待 Simulator 就绪，再确认当前文件仍是目标文件。

### 激活、保存和恢复文件

| 动作                         | Engine 中的调用链                                                                                                           | 可以查看的对象                                                                                                           |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| 在页面管理打开普通页面       | `EVENT_PROJECT_ACTIVED → activeFile → service.getFile`。读取后再次核对选中的 ID，然后创建当前 `BlockModel` 并读取文件历史。 | `project.currentFile` 是文件记录，`engine.current.value` 是当前可编辑区块，`engine.context.value` 指向画布的渲染上下文。 |
| 改文本、属性、事件等节点数据 | `EVENT_NODE_CHANGE → changeCurrentFile → saveCurrentFile`。把当前区块 `toDsl()` 的结果交给服务保存。                        | 画布节点可能已经变化，独立的保存请求和服务返回值仍需检查。                                                               |
| 增删节点、编辑区块级数据     | `EVENT_BLOCK_CHANGE` 清除当前区块的 Provider DSL 缓存，再调用 `changeFile`。                                                | 查看区块 DSL、引用它的画布和文件历史。区块列表增删改名会清除该 Provider 的整个 DSL 缓存。                                |
| 改项目配置或文件清单         | `EVENT_PROJECT_CHANGE → saveProject`；文件新增、删除、改名还会触发相应文件操作。                                            | 对照项目 JSON 与文件 JSON。项目记录中的路由和文件路径可能分别变化。                                                      |
| 恢复历史版本                 | `loadHistory` 通过 `getHistoryItem` 读取快照。文件历史更新并重写对应 DSL，项目历史更新项目模型和项目记录。                  | 先辨认**项目历史**与**文件历史**；检查恢复后项目配置或页面内容。                                                         |
| 发布当前文件                 | `EVENT_PROJECT_FILE_PUBLISH → publishCurrent → service.publishFile`。                                                       | 该 Web 页面对应的 Vue 文件。后续由应用构建和部署。                                                                       |

打开编辑文件使用的是 Engine 的 `service.getFile`。渲染嵌套区块时才会经过设计态 Provider 的读取缓存。源自 `raw` 记录的页面走源码文件流程。画布如何响应节点树和区块级变更见[设计器](../package/designer-and-renderer.md)，文件路径见[文件、保存与发布](./workspace-files.md)。

## Provider 模式

### 独立应用先加载项目，再安装到 Vue

`createProvider(options)` 返回 `{ provider, onReady, ready }`。独立应用的 Provider 从模块表查项目 JSON，匹配不到就调用 `service.init(project)`。它先装配环境变量。Raw 加载宿主显式提供的依赖，Runtime 还会读取项目依赖配置。随后根据项目的 `apis` 和 `meta` 创建业务 API。Web 与 H5 传入 Vue Router 时还会注册路由，UniApp 走自己的页面配置。

`await ready` 可以捕获独立启动阶段的错误。使用模板的 `onReady(callback)` 也可以安排挂载，回调在 Provider 就绪时触发。随后用 `app.use(provider)` 向 Vue 安装库插件、提供注入和全局属性，组件才能用 `useProvider()`，也能使用 `$apis` 等宿主能力。启动 Promise 结束与 Vue 应用完成安装是两个时点。

### 给定文件 ID，最终会加载什么

| 模式      | 页面如何取得组件                                                                                                                 | 常见入口                                            |
| --------- | -------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------- |
| `Design`  | 画布取 Engine 当前区块的响应式 DSL，调用 `createDslRenderer` 并接入设计器标记。                                                  | 本地设计器的**设计**视图。                          |
| `Runtime` | `getRenderComponent(id)` 查项目文件记录，再从 `getDsl(file.id)` 取 DSL 并创建组件。                                              | 本地 Web 的**预览**页或依赖服务动态加载页面的应用。 |
| `Raw`     | `getRenderComponent(id)` 通过文件路径在模块表内找 Vue 模块，取模块的 `default`。找不到时开发环境可显示启动组件，生产返回空结果。 | Web 脚手架运行已发布的 Vue 页面。                   |
| `VNode`   | 底层创建虚拟节点时使用的上下文模式。                                                                                             | 渲染器辅助逻辑。                                    |

应用按 ID 加载时，Provider 都先检查项目是否有对应的页面或区块记录。业务页面只有一份 Vue 文件或一份 DSL，仍需能从项目索引定位；已有完整 DSL 时，直接调用 `createDslRenderer(dsl)` 可以单独验证渲染。

自己提供模块表时，核对键和值的形状。默认 `vtjDir` 下，项目查找 `.vtj/projects/<项目 ID>.json` 或 `/src/.vtj/projects/<项目 ID>.json`，区块则查对应 `files` 路径。命中的项目或 DSL 加载器应返回解析后的 Schema。Raw 模块加载器使用 Vue 模块的 `default`，例如 `/src/views/probe-page.vue` 对应的动态导入。

在 Web 中，`enableStaticRoute` 可以根据项目页面生成静态路由，`routeAppendTo` 可指定加入哪个已有布局。页面容器优先用 `route.meta.__vtj__`、其次用路由参数取文件 ID，首页则可通过项目首页配置定位。遇到“某一条路由打不开”时，先检查路由元数据、文件 ID 和页面记录，再检查 `filePath` 与构建后的模块键。 [渲染器与加载模式](./rendering-modes.md)

### 三处缓存意味着什么

| 层级                   | 保存什么                                                                                                       | 更新后怎样验证                                                                                                       |
| ---------------------- | -------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `LocalService.getFile` | 在同一个 `LocalService` 实例内合并同一文件 ID 的并行读取。请求结束即清掉记录。                                 | 连续打开、关闭、再打开已保存文件，核对服务读到的新内容。                                                             |
| `Provider.getDsl`      | 成功读取的区块 DSL，按文件 ID 缓存。缓存未命中时查模块表，再回退 `service.getFile`；服务读不到的结果可以重试。 | 用同一个 Provider 调 `clearDslCache(id)` 后再次读取。清除缓存后如果仍使用模块表里的 JSON，要核对它的内容是否已更新。 |
| 渲染器 loader          | 嵌套区块的加载结果和异步组件定义。                                                                             | 已挂载的旧实例可重新打开预览或重建。清除 Provider 缓存只影响后续查找。                                               |

`getDslByUrl` 使用单独的 URL 请求缓存。`clearDslCache(id)` 作用于本地文件 ID 对应的缓存。不同项目采用同一个自定义服务实例时，应用仍需用项目范围区分文件记录。切换项目前后应验证同 ID 文件的读取结果。

## 服务实现

### 文件服务与业务接口

`Service` 定义的是 VTJ 项目文件能力。页面查询成员或提交表单时，调用的是 Provider 装配的 `$apis` 或 `adapter.request`。如果修改了应用里的业务 API 地址，先查项目 API 配置和请求适配器。保存页面遇到失败时，查文件服务。

| 实现             | 适合的场景                               | 数据与能力                                                                                |
| ---------------- | ---------------------------------------- | ----------------------------------------------------------------------------------------- |
| `LocalService`   | 本地 Vite 开发和设计器。                 | 调用 DevTools 中间件，由本地仓储保存项目、DSL、物料及历史。源码转换和发布也转给本地服务。 |
| `MemoryService`  | 嵌入示例、单元测试、验证加载流程。       | 项目和文件存在实例内，重新创建实例后失去数据。`createMemoryService()` 返回共享实例。      |
| `StorageService` | 同源浏览器内的原型。                     | 数据写入浏览器本地存储。不同浏览器各自保留。                                              |
| 自定义实现       | 团队在线编辑、受控存储或运行时页面托管。 | 按宿主实际调用补齐读取、保存、历史、静态文件和发布。服务端按项目验证身份与权限。          |

`MemoryService` 和 `StorageService` 都继承 `BaseService`，其中部分转换和发布方法仍走默认的本地 HTTP 实现。用这两个服务做纯运行时原型时，直接操作它们已提供的项目和文件方法。要在原型中启用源码与发布功能，需要接上对应服务。可选的 `getBackendCapabilities` 与 `getBackendDraft` 用来声明独立的后端建模能力，草稿与前端项目 DSL 分开。

### LocalService 怎样将保存写到磁盘

`LocalService.saveFile(dsl)` 从 `BaseService` 的请求函数发出默认地址 `POST /__vtj__/api/saveFile.json`，JSON 请求体形如 `{ "type": "saveFile", "data": { … } }`。DevTools 根据请求体的 `type` 交给 controller，再由本地服务的 JSON 仓储按 DSL 的 ID 写入区块目录。替换应用基路径或 DevTools 配置时，以实际请求地址为准。

| 要找的内容                   | 本地默认 Web 位置或可观测结果                                                                     |
| ---------------------------- | ------------------------------------------------------------------------------------------------- |
| `init` / `saveProject`       | `.vtj/projects/<项目 ID>.json`。本地 `init` 优先使用宿主 `package.json` 的 `vtj.id`，否则用包名。 |
| `getFile` / `saveFile`       | `.vtj/files/<文件 ID>.json`。内容是区块 DSL。                                                     |
| `saveMaterials`              | `.vtj/materials/<项目 ID>.json`。生成器可以用这里的物料映射解析组件来源。                         |
| `genVueContent` / `parseVue` | 分别返回 Vue 源码文本和区块 DSL。源码视图用它们显示或导入当前区块。                               |
| `publishFile`                | 按 ID 读取已保存的 DSL，以项目和物料上下文出码，写入 `src/views/` 或 `src/components/`。          |

中间件的 JSON 响应包括 `code`、`success`、`msg`、`data`。本地客户端以 `code === 0` 判成功，正常返回解包后的 `data`。有些失败响应的 HTTP 状态仍是 200。`LocalService.init` 捕获请求错误后返回空对象，`saveFile` 捕获后返回 `false`。所以看到空项目，或画布显示了修改结果时，可以用调用响应和实际文件确认存储到了哪一步。

## 练习 追踪编辑、保存和读取

### 在 Web 设计器里查一次完整链路

1. 打开练习项目中的[计数器页面](./code-generation-and-parsing-pipeline.md#counter-lab)。在浏览器 Network 开启保留日志，筛选 `__vtj__/api`。打开页面时找到 `getFile`，记录 ID 和返回的按钮文本。
2. 从画布把按钮改成“计数 +1”。确认 `saveFile` 的请求体带原来的 ID 和新文本，响应 `code` 为 0，再查看落盘的区块 JSON。
3. 切换到另一页再返回，确认读出的 DSL 已更新。打开设计器预览测试点击与输入。刷新独立预览页，再查看该页启动时读取了哪一份项目和区块。
4. 点**发布文件**，对照 `publishFile` 的 `data.file.id`、`filePath` 和输出文件。打开 Web 应用路由，核对 Vue 模块是否有新文本和对应事件。

### 在 Node 中对比 Runtime、Raw 和 DSL 缓存

在依赖已构建的 VTJ 仓库根目录执行。示例用内存服务记录实际读取次数，分别检查 Runtime 的模块优先级、缓存，以及 Raw 的 Vue 组件入口。

```sh
pnpm --filter @vtj/renderer exec node --input-type=module <<'JS'
import assert from 'node:assert/strict';
import { ContextMode, createProvider, MemoryService } from '@vtj/renderer';

class ProbeService extends MemoryService {
  reads = [];

  getFile(id) {
    this.reads.push(id);
    return super.getFile(id);
  }
}

const service = new ProbeService();
const id = 'probe-page';
const project = {
  id: 'provider-probe',
  name: 'ProviderProbe',
  platform: 'web',
  pages: [{ id, type: 'page', name: 'ProbePage', filePath: 'probe-page' }]
};

const bundledDsl = {
  id,
  name: 'BundledProbe',
  nodes: [{ name: 'div', children: '来自模块表' }]
};
const bundled = createProvider({
  service,
  project,
  mode: ContextMode.Runtime,
  modules: {
    [`.vtj/projects/${project.id}.json`]: async () => project,
    [`.vtj/files/${id}.json`]: async () => bundledDsl
  }
});
await bundled.ready;
assert.equal(bundled.provider.project, project);
assert.equal(await bundled.provider.getDsl(id), bundledDsl);
assert.deepEqual(service.reads, []);

await service.saveFile({
  id,
  name: 'ProbePage',
  nodes: [{ name: 'div', children: '来自 DSL' }]
});

const runtime = createProvider({ service, project, mode: ContextMode.Runtime });
await runtime.ready;
assert.ok(await runtime.provider.getRenderComponent(id));
assert.ok(await runtime.provider.getRenderComponent(id));
assert.deepEqual(service.reads, [id]);

runtime.provider.clearDslCache(id);
assert.ok(await runtime.provider.getRenderComponent(id));
assert.deepEqual(service.reads, [id, id]);

const publishedComponent = { name: 'PublishedProbe', render: () => null };
const raw = createProvider({
  service,
  project,
  mode: ContextMode.Raw,
  modules: {
    '/src/views/probe-page.vue': async () => ({ default: publishedComponent })
  }
});
await raw.ready;
assert.equal(await raw.provider.getRenderComponent(id), publishedComponent);
assert.deepEqual(service.reads, [id, id]);

console.log('模块表优先；Runtime 按缓存读取；Raw 加载 Vue 模块');
JS
```

这个实验检查组件的加载来源。要查看 DSL 渲染后的 DOM、事件和实例状态，继续做[运行时双实例计数器](./rendering-modes.md)。

## 将文件服务换成自己的实现

先按宿主要提供的功能列出调用，再从最小链路接起。运行时通常只需要项目和文件读取，设计器还需要编辑、历史和发布能力。

| 宿主要提供的功能         | 实现并验收什么                                                                                                         |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------- |
| 运行时动态载入           | `init` 能按项目返回索引，`getFile` 能按项目和文件 ID 返回 DSL。验证至少一个页面与它引用的区块。                        |
| 设计器编辑               | 在设计器扩展传入服务，覆盖项目、文件及历史方法。验证改动、关闭再打开、重启后读取与历史恢复。                           |
| 源码编辑与发布           | 接上 `genVueContent`、`parseVue`、`publishFile` 或整项目的 `publish`。核对生成结果、发布路径，以及应用实际加载的版本。 |
| 项目文件与业务请求都要换 | 文件请求实现 `Service`，业务请求配置 Provider 的 `adapter`。两条链路分别验证请求目标、凭据和失败反馈。                 |

本地 Web 预览入口会独立创建 `LocalService`。如果在设计器扩展里给 Engine 传入了自定义服务，预览入口也需要能读到同一份项目与文件。接入时分别打开设计器和独立预览，比较两个入口的项目 ID、文件 ID 及读取来源。

宿主有异步存储时，让保存完成的响应对应可读取的新版本，发布读取已确认保存的版本。编辑界面先更新、存储写入随后完成是当前 Engine 的调用方式。需要验证连续修改时的保存顺序、首次写入失败后的恢复，以及同一个文件在两个会话中的行为。

### 按第一处异常排查

| 症状                                   | 先看什么                                                                                 |
| -------------------------------------- | ---------------------------------------------------------------------------------------- |
| 设计器启动后项目是空的                 | `init` 的 JSON 响应、项目 ID 和平台。LocalService 请求失败时可能交给 Engine 一个空对象。 |
| 画布刚改就生效，重开后恢复旧值         | Engine 是否发了 `saveFile`，服务是否成功写入正确 ID，刷新后读到哪份 JSON。               |
| 直接渲染 DSL 正常，路由打不开          | Provider 的项目记录、路由元数据与 `filePath`，以及 Raw 模式的源模块键。                  |
| 修改区块后其他引用仍显示旧内容         | 当前 Provider 的 DSL 缓存、嵌套 loader 的组件，以及模块表里的 JSON 是否已更新。          |
| 已出码的组件报 `Can not find provider` | 当前 Vue 应用是否在挂载前 `app.use(provider)`。iframe 或多应用应核对出问题的那一个实例。 |
| 发布成功后应用仍跑旧版                 | 对照真实输出路径、Raw 模块表和本次部署的构建产物。                                       |

源码入口为 `packages/designer/src/framework/engine.ts` 的 `init`、`activeFile`、`bindEvents`，以及 `packages/renderer/src/provider/provider.ts` 的 `load`、`install` 和 `getRenderComponent`。文件契约见 `packages/core/src/protocols/service.ts`。本地请求可从 `packages/renderer/src/services/{base,local}.ts` 追到 `packages/local/src/{plugin,controller,service}.ts`。

[接入 Vue 项目](../started/integration-guide.md) · [源码生成](./vue-code-generator.md) · [部署流程](../dev/deployment.md)

要验证远程保存和应用重启后的读取，可以直接运行[HTTP 文件服务练习](../dev/remote-file-service.md)。
