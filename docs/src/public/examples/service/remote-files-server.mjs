import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { resolve } from 'node:path';

const root = resolve(process.argv[2] || '.vtj-service-demo');
const filePath = resolve(root, 'remote-greeting.json');
const project = {
  id: 'remote-demo',
  name: 'RemoteDemo',
  platform: 'web',
  pages: [{
    id: 'remote-greeting', name: 'RemoteGreeting', type: 'page',
    filePath: 'remote-greeting'
  }]
};
const initial = {
  id: 'remote-greeting',
  name: 'RemoteGreeting',
  nodes: [{ name: 'p', children: '来自远程文件服务' }]
};

await mkdir(root, { recursive: true });
try {
  await writeFile(filePath, JSON.stringify(initial), { flag: 'wx' });
} catch (error) {
  if (error.code !== 'EEXIST') throw error;
}

function send(response, status, result) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  response.end(JSON.stringify(result));
}

createServer(async (request, response) => {
  try {
    if (request.method === 'GET' && request.url === '/projects/remote-demo') {
      return send(response, 200, project);
    }

    if (request.url !== '/projects/remote-demo/files/remote-greeting') {
      return send(response, 404, { message: '项目或文件不存在' });
    }

    if (request.method === 'GET') {
      return send(response, 200, JSON.parse(await readFile(filePath, 'utf8')));
    }

    if (request.method !== 'PUT') {
      return send(response, 405, { message: '方法不支持' });
    }

    const chunks = [];
    let size = 0;
    for await (const chunk of request) {
      size += chunk.length;
      if (size > 65536) {
        return send(response, 413, { message: '示例 DSL 不能超过 64 KiB' });
      }
      chunks.push(chunk);
    }

    let dsl;
    try {
      dsl = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    } catch {
      return send(response, 400, { message: '请输入 JSON' });
    }
    if (dsl?.id !== initial.id || !Array.isArray(dsl.nodes)) {
      return send(response, 400, { message: '文件 ID 或 nodes 不符合本例约定' });
    }

    const temporaryPath = resolve(root, randomUUID() + '.tmp');
    await writeFile(temporaryPath, JSON.stringify(dsl, null, 2));
    await rename(temporaryPath, filePath);
    return send(response, 200, { saved: true });
  } catch (error) {
    console.error(error);
    return send(response, 500, { message: '文件处理失败' });
  }
}).listen(9540, '127.0.0.1', () => {
  console.log('http://127.0.0.1:9540', filePath);
});
