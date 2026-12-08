<script setup>
import { withBase } from 'vitepress';
</script>

# 用 HTTP 文件服务加载和保存 DSL

[Engine、Provider 与 Service](../core/engine-provider-and-service.md)解释了编辑器何时读写文件。本练习把一个区块放到独立的本地 HTTP 服务，用同一个 Provider 验证读取、保存、缓存失效和重启后的持久化。

## 1. 启动只包含一个练习项目的服务

下载 <a :href="withBase('/examples/service/remote-files-server.mjs')" download>remote-files-server.mjs</a>，保存到任意练习目录。运行以下命令，传入用于存放示例数据的目录。

```sh
node remote-files-server.mjs ./remote-data
```

该服务仅监听 `127.0.0.1:9540`，首次启动写入一份问候区块。后续重启使用已保存的文件，服务的项目和文件范围固定为 `remote-demo` 与 `remote-greeting`。

| 方法 | 路径 | 返回 |
| --- | --- | --- |
| GET | `/projects/remote-demo` | 项目索引。 |
| GET | `/projects/remote-demo/files/remote-greeting` | 已保存的区块 DSL。 |
| PUT | 同一文件路径 | 校验区块 ID 和节点数组，持久化完成后返回 `{ "saved": true }`。 |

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

## 3. 接入真正的设计器宿主时核对入口

练习服务覆盖项目读取和单文件持久化。接入集成环境时，先在设计器扩展传入服务，并让独立预览的 Provider 指向相同存储，核对项目 ID、文件 ID 和用户身份。继续支持新建页面、历史、源码转换及发布时，按对应入口实现并逐项验收。基类部分方法仍有本地 DevTools 默认请求，宿主应明确控制可用操作。

示例的文件替换以最后一次成功写入为准。团队环境要根据实际保存协议验证版本冲突、权限与历史恢复。生产发布应读取已确认持久化的版本，并记录生成产物使用的版本号。

[完整文件服务契约](../core/engine-provider-and-service.md) · [发布与部署](./deployment.md)
