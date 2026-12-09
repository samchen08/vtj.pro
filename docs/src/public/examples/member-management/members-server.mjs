import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, resolve, sep } from 'node:path';

const host = '127.0.0.1';
const port = 9530;
const prefix = '/members-demo';
const distFlag = process.argv.indexOf('--dist');
const dist =
  distFlag === -1 ? '' : resolve(process.argv[distFlag + 1] || 'dist');

const developmentOrigins = new Set([
  'http://localhost:9527',
  'http://127.0.0.1:9527'
]);
const departments = ['设计', '研发', '运营'];
const accounts = new Map([
  ['editor', 'editor'],
  ['reader', 'reader']
]);
const sessions = new Map();
const members = [
  { id: 1, name: '周楠', department: '运营', email: 'zhou@example.test' },
  { id: 2, name: '顾言', department: '研发', email: 'gu@example.test' },
  { id: 3, name: '沈悦', department: '设计', email: 'shen@example.test' },
  { id: 4, name: '陈晓', department: '运营', email: 'chen@example.test' },
  { id: 5, name: '赵辰', department: '研发', email: 'zhao@example.test' },
  { id: 6, name: '李然', department: '研发', email: 'li@example.test' },
  { id: 7, name: '张宁', department: '设计', email: 'zhang@example.test' }
];
let nextId = members.length + 1;

function json(res, status, body) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  });
  res.end(JSON.stringify(body));
}

async function readJson(req) {
  const chunks = [];
  let length = 0;
  for await (const chunk of req) {
    length += chunk.length;
    if (length > 8192) {
      const error = new Error('请求内容过长');
      error.status = 413;
      throw error;
    }
    chunks.push(chunk);
  }
  try {
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (body && typeof body === 'object' && !Array.isArray(body)) {
      return body;
    }
  } catch {
    // The tutorial accepts only JSON objects.
  }
  const error = new Error('请提交 JSON 对象');
  error.status = 400;
  throw error;
}

function listMembers(search) {
  const keyword = (search.get('keyword') || '').trim().toLowerCase();
  const requestedPage = Math.max(
    1,
    Number.parseInt(search.get('page'), 10) || 1
  );
  const pageSize = Math.min(
    50,
    Math.max(1, Number.parseInt(search.get('pageSize'), 10) || 3)
  );
  const matching = members
    .filter((member) =>
      [member.name, member.department, member.email].some((field) =>
        field.toLowerCase().includes(keyword)
      )
    )
    .sort((a, b) => b.id - a.id);
  const total = matching.length;
  const page = Math.min(
    requestedPage,
    Math.max(1, Math.ceil(total / pageSize))
  );
  const start = (page - 1) * pageSize;
  return { list: matching.slice(start, start + pageSize), total, page };
}

async function api(req, res, resource, search) {
  if (req.headers.origin && developmentOrigins.has(req.headers.origin)) {
    res.setHeader('Access-Control-Allow-Origin', req.headers.origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, OPTIONS');
    res.setHeader(
      'Access-Control-Allow-Headers',
      'Authorization, Content-Type'
    );
  }
  if (req.method === 'OPTIONS') {
    res.writeHead(204).end();
    return;
  }
  if (req.method === 'POST' && resource === '/session') {
    const { account, password } = await readJson(req);
    const role = accounts.get(account);
    if (!role || password !== 'vtj-demo') {
      return json(res, 401, { message: '演示账号或密码不正确' });
    }
    const token = randomUUID();
    sessions.set(token, role);
    return json(res, 201, { token, role });
  }

  const token = req.headers.authorization?.replace(/^Bearer /, '');
  const role = sessions.get(token);
  if (!role) return json(res, 401, { message: '请先登录' });

  if (req.method === 'GET' && resource === '/members') {
    return json(res, 200, listMembers(search));
  }
  const memberPath = /^\/members\/(\d+)$/.exec(resource);
  if (req.method === 'GET' && memberPath) {
    const member = members.find((item) => item.id === Number(memberPath[1]));
    return member
      ? json(res, 200, member)
      : json(res, 404, { message: '成员不存在' });
  }
  const isCreate = req.method === 'POST' && resource === '/members';
  // UniApp can use POST for edits on targets that omit PATCH from uni.request.
  const isEdit = ['PATCH', 'POST'].includes(req.method) && !!memberPath;
  if (!isCreate && !isEdit) return json(res, 404, { message: '没有此接口' });
  if (role !== 'editor') {
    return json(res, 403, { message: '只读账号无权新建或编辑成员' });
  }

  const current = isEdit
    ? members.find((member) => member.id === Number(memberPath[1]))
    : undefined;
  if (isEdit && !current) {
    return json(res, 404, { message: '成员不存在' });
  }
  const input = await readJson(req);
  const name = typeof input.name === 'string' ? input.name.trim() : '';
  const email =
    typeof input.email === 'string' ? input.email.trim().toLowerCase() : '';
  const department = input.department;
  if (
    name.length < 2 ||
    name.length > 40 ||
    !departments.includes(department) ||
    email.length > 254 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
  ) {
    return json(res, 400, { message: '请填写有效的姓名、部门和邮箱' });
  }
  if (
    members.some(
      (member) => member.email === email && member.id !== current?.id
    )
  ) {
    return json(res, 409, { message: '该邮箱已存在' });
  }

  if (current) {
    Object.assign(current, { name, department, email });
    return json(res, 200, current);
  }
  const member = { id: nextId++, name, department, email };
  members.push(member);
  return json(res, 201, member);
}

const mime = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.ico': 'image/x-icon'
};

async function staticFile(req, res, pathname) {
  if (!dist || !['GET', 'HEAD'].includes(req.method)) {
    return json(res, 404, { message: '使用 --dist dist 即可加载构建产物' });
  }
  const relative = decodeURIComponent(
    pathname === '/' ? '/index.html' : pathname
  );
  const file = resolve(dist, '.' + relative);
  if (!file.startsWith(dist + sep)) {
    return json(res, 404, { message: '静态文件不存在' });
  }
  const data = await readFile(file).catch(() => null);
  if (!data) return json(res, 404, { message: '静态文件不存在' });
  res.writeHead(200, {
    'Content-Type': mime[extname(file)] || 'application/octet-stream'
  });
  res.end(req.method === 'HEAD' ? undefined : data);
}

createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://' + host + ':' + port);
    if (url.pathname.startsWith(prefix + '/')) {
      await api(req, res, url.pathname.slice(prefix.length), url.searchParams);
    } else {
      await staticFile(req, res, url.pathname);
    }
  } catch (error) {
    json(res, error.status || 500, {
      message: error.status ? error.message : '演示服务处理失败'
    });
  }
}).listen(port, host, () => {
  console.log('成员管理服务  http://' + host + ':' + port);
  if (dist)
    console.log(
      '应用入口      http://' + host + ':' + port + '/#/page/member-management'
    );
});
