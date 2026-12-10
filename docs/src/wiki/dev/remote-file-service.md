<script setup>
import { withBase } from 'vitepress';
</script>

# 用 HTTP 文件服务加载和保存 DSL

[Engine、Provider 与 Service](../core/engine-provider-and-service.md)解释了编辑器何时读写文件。本练习把一个区块放到本地 HTTP 服务，在终端完成保存与回读，再用独立浏览器预览验证缓存，并检查保存失败后用于出码的 DSL。

## 1. 启动只包含一个练习项目的服务

下载 <a :href="withBase('/examples/service/remote-files-server.mjs')" download>remote-files-server.mjs</a>，保存到任意练习目录。运行以下命令，传入用于存放示例数据的目录。

```sh
node remote-files-server.mjs ./remote-data
```

该服务仅监听 `127.0.0.1:9540`，首次启动写入一份问候区块。后续重启使用已保存的文件，服务的项目和文件范围固定为 `remote-demo` 与 `remote-greeting`。

| 方法 | 路径                                          | 返回                                                           |
| ---- | --------------------------------------------- | -------------------------------------------------------------- |
| GET  | `/projects/remote-demo`                       | 项目索引。                                                     |
| GET  | `/projects/remote-demo/files/remote-greeting` | 已保存的区块 DSL。                                             |
| PUT  | 同一文件路径                                  | 校验区块 ID 和节点数组，持久化完成后返回 `{ "saved": true }`。 |

## 2. 让 Provider 从 HTTP 读文件

另开一个终端，在依赖已构建的 VTJ 源码仓库根目录执行如下 Node 示例。这个实现继承 `BaseService`，替换练习路径真正使用的三个接口。终端示例通过 HTTP 发起调用，同源浏览器托管可以沿用同样的契约。

```sh
pnpm --filter @vtj/renderer exec node --input-type=module <<'JS'
import assert from 'node:assert/strict';
import { BaseService, ContextMode, createProvider } from '@vtj/renderer';

const base = 'http://127.0.0.1:9540/projects/';
const projectId = 'remote-demo';
const fileId = 'remote-greeting';

async function readJson(path, options) {
  const response = await fetch(base + path, options);
  const body = await response.json();
  if (!response.ok) throw new Error(body.message);
  return body;
}

class RemoteFiles extends BaseService {
  init(project) {
    return readJson(encodeURIComponent(project.id));
  }

  getFile(id, project) {
    return readJson(`${encodeURIComponent(project.id)}/files/${encodeURIComponent(id)}`);
  }

  async saveFile(dsl, project) {
    const result = await readJson(
      `${encodeURIComponent(project.id)}/files/${encodeURIComponent(dsl.id)}`,
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(dsl)
      }
    );
    return result.saved === true;
  }
}

const service = new RemoteFiles();
const { provider, ready } = createProvider({
  mode: ContextMode.Runtime,
  project: { id: projectId },
  service
});
await ready;

const original = structuredClone(await provider.getDsl(fileId));
assert.equal(original.id, fileId);
console.log('开始时读取:', original.nodes[0].children);
const updated = structuredClone(original);
updated.nodes[0].children = '服务器已保存的新文字';
assert.equal(await service.saveFile(updated, provider.project), true);
await assert.rejects(service.saveFile({ ...updated, nodes: null }, provider.project));
assert.deepEqual(await service.getFile(fileId, provider.project), updated);

assert.equal((await provider.getDsl(fileId)).nodes[0].children, original.nodes[0].children);
provider.clearDslCache(fileId);
assert.equal((await provider.getDsl(fileId)).nodes[0].children, updated.nodes[0].children);
console.log('清除缓存后:', updated.nodes[0].children);
JS
```

第一次输出的初始值是“来自远程文件服务”。在服务终端停止并用**同一个数据目录**重启，再跑 Node 示例，开头应读到“服务器已保存的新文字”。无效保存被拒绝后，直接回读应仍是最后一次成功保存的 DSL。

本地已实际重启服务验证上述流程，两次从 HTTP 读到的初始值依次是原始文本与持久化后的新文本。

## 3. 用独立浏览器入口验证缓存 {#standalone-preview}

把 <a :href="withBase('/examples/service/remote-preview.html')" download>remote-preview.html</a> 保存为一个独立 Vite 练习项目的 `index.html`。项目依赖为 `vue@3`、`vue-router@4`、`@vtj/renderer` 和 `vite`。可以复用[多页面后台练习的项目初始化命令](../started/member-admin.md)。在 `vite.config.mjs` 中配置同源代理：

```js
import { defineConfig } from 'vite';

export default defineConfig({
  server: {
    proxy: { '/projects': 'http://127.0.0.1:9540' }
  }
});
```

1. 用新的数据目录启动文件服务，运行 `npm run dev -- --port 9541 --strictPort`，打开终端给出的浏览器地址。页面先显示“来自远程文件服务”。
2. 保持页面打开，在另一终端运行第 2 节的保存示例。成功保存后，浏览器点**使用当前缓存**，应继续显示初始文本。
3. 点**清缓存并重读**，浏览器重新请求同一个文件，渲染出“服务器已保存的新文字”。直接刷新整个浏览器页面也会创建新的 Provider 并读到同一内容。

浏览器入口以 `ContextMode.Runtime` 启动，`getRenderComponent` 先定位项目中的页面，再通过 `Service.getFile` 加载 DSL。渲染器使用异步 `setup`，示例用 `Suspense` 挂载它。浏览器里的 Provider 和第 2 节终端里的 Provider 各维护自己的内存缓存。

![独立 Runtime 预览清除缓存并重新读取后，显示服务器已保存的新文字](../assets/remote-file-service-preview.png)

## 4. 保存失败后确认可出码的 DSL {#confirmed-source}

完成第 2 节的有效保存后，在 VTJ 仓库根目录运行以下命令。脚本先读取当前已确认的 DSL，再尝试保存带有错误 ID 的草稿。收到 `400` 后，它从服务重新读取，并核对内容相同才调用实际的 VTJ 生成器。输出只写入新建的临时目录。

```sh
vtj_remote_out=$(mktemp -d)
VTJ_REMOTE_OUT="$vtj_remote_out" pnpm --filter @vtj/coder exec node --input-type=module <<'JS'
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { generator } from '@vtj/coder';

const url = 'http://127.0.0.1:9540/projects/remote-demo/files/remote-greeting';
async function readSaved() {
  const response = await fetch(url);
  assert.equal(response.status, 200);
  return response.json();
}

const confirmed = await readSaved();
const draft = structuredClone(confirmed);
draft.id = 'wrong-file';
draft.nodes[0].children = '这段草稿没有保存';
const rejected = await fetch(url, {
  method: 'PUT',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(draft)
});
assert.equal(rejected.status, 400);

const persisted = await readSaved();
assert.deepEqual(persisted, confirmed);
const project = {
  id: 'remote-demo', name: 'RemoteDemo', platform: 'web', dependencies: []
};
const source = await generator({
  dsl: persisted, project, platform: 'web', dependencies: []
});
assert.ok(source.includes(persisted.nodes[0].children));
assert.ok(!source.includes(draft.nodes[0].children));

const output = join(process.env.VTJ_REMOTE_OUT, 'RemoteGreeting.vue');
await writeFile(output, source);
const digest = createHash('sha256').update(JSON.stringify(persisted)).digest('hex');
console.log('保存结果:', rejected.status, '出码输入 SHA-256:', digest);
console.log('生成文件:', output);
JS
```

实测错误草稿返回 `400`。浏览器清缓存后仍读到最后一次成功保存的文字，生成的 `RemoteGreeting.vue` 也包含同一段文字。

选择发布哪个版本属于宿主的业务流程。保存被拒绝时，界面应保留草稿并提示重试。若操作者确认要发布上一个成功版本，按其保存凭据读取持久化快照。脚本用回读比对和摘要帮助检查出码输入，在协作环境可使用后端分配的不可变版本 ID，并让发布请求明确携带该 ID。

## 5. 接入真正的设计器宿主时核对入口

练习服务覆盖项目读取和单文件持久化。接入集成环境时，先在设计器扩展传入服务，并让独立预览的 Provider 指向相同存储，核对项目 ID、文件 ID 和用户身份。继续支持新建页面、历史、源码转换及发布时，按对应入口实现并逐项验收。基类部分方法仍有本地 DevTools 默认请求，宿主应明确控制可用操作。

示例的文件替换以最后一次成功写入为准。团队环境也要验证版本冲突、权限与历史恢复。当前源码中，`Engine.publishCurrent()` 调用 `Service.publishFile`，宿主可在这里检查发布请求引用的已保存版本。

[完整文件服务契约](../core/engine-provider-and-service.md) · [发布与部署](./deployment.md)
