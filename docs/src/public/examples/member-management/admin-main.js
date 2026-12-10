import {
  Access,
  ContextMode,
  MemoryService,
  createProvider
} from '@vtj/web';
import { createApp, defineComponent, h, ref, Suspense, watch } from 'vue';
import {
  createRouter,
  createWebHashHistory,
  RouterLink,
  RouterView,
  useRoute
} from 'vue-router';

const apiBase = location.port === '9527'
  ? 'http://127.0.0.1:9530/members-demo'
  : '/members-demo';

const link = (to, label) => h(RouterLink, { to }, () => label);
const textPage = (title) => ({ render: () => h('h1', title) });

const router = createRouter({
  history: createWebHashHistory(),
  routes: [
    { path: '/login', component: { render: () => h(Login) } },
    { path: '/unauthorized', component: textPage('无权限访问该页面') }
  ]
});

const access = new Access({
  storageKey: 'vtj-wiki-members-admin',
  auth: () => router.replace('/login'),
  isAuth: (to) => to.path === '/login',
  whiteList: ['/unauthorized'],
  unauthorized: '/unauthorized',
  alert: async (message) => console.info(message)
});

async function request(path, options = {}) {
  const token = access.getToken();
  const response = await fetch(apiBase + path, {
    ...options,
    headers: {
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
      ...options.headers
    }
  });
  const body = await response.json();
  if (response.status === 401 && path !== '/session') {
    access.clear();
    await router.replace('/login');
  }
  if (!response.ok) throw new Error(body.message || '请求失败');
  return body;
}

const Login = defineComponent({
  setup() {
    const error = ref('');
    async function login(account) {
      error.value = '';
      try {
        const { token, role } = await request('/session', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ account, password: 'vtj-demo' })
        });
        const permissions = ['office-members'];
        if (role === 'editor') permissions.push('office-member-detail');
        access.login({ token, permissions });
        await router.replace('/members');
      } catch (problem) {
        error.value = problem.message;
      }
    }
    return () => h('main', [
      h('h1', '成员后台演示'),
      h('button', { onClick: () => login('editor') }, '以编辑员登录'),
      h('button', { onClick: () => login('reader') }, '以只读账号登录'),
      error.value && h('p', { role: 'alert' }, error.value)
    ]);
  }
});

const Shell = defineComponent({
  setup() {
    function logout() {
      access.clear();
      router.replace('/login');
    }
    return () => h('main', [
      h('nav', [
        link('/members', '成员列表'),
        ' · ',
        h('button', { onClick: logout }, '退出登录')
      ]),
      h(Suspense, null, {
        default: () => h(RouterView),
        fallback: () => h('p', '正在加载页面…')
      })
    ]);
  }
});

const List = defineComponent({
  setup() {
    const rows = ref([]);
    const error = ref('');
    request('/members?page=1&pageSize=3')
      .then((result) => { rows.value = result.list; })
      .catch((problem) => { error.value = problem.message; });

    return () => h('section', [
      h('h1', '成员列表'),
      error.value && h('p', { role: 'alert' }, error.value),
      h('ul', rows.value.map((row) => h('li', { key: row.id }, [
        `${row.name} · ${row.department} `,
        access.can('office-member-detail')
          ? link({ name: 'office-member-detail', query: { memberId: row.id } }, '详情')
          : null
      ])))
    ]);
  }
});

const Detail = defineComponent({
  setup() {
    const route = useRoute();
    const member = ref(null);
    const error = ref('');
    watch(() => route.query.memberId, async (id, _oldId, onCleanup) => {
      const controller = new AbortController();
      onCleanup(() => controller.abort());
      member.value = null;
      error.value = '';
      try {
        member.value = await request('/members/' + encodeURIComponent(id), {
          signal: controller.signal
        });
      } catch (problem) {
        if (!controller.signal.aborted) error.value = problem.message;
      }
    }, { immediate: true });
    return () => h('section', [
      h('h1', '成员详情'),
      member.value && h('p',
        `${member.value.name} · ${member.value.department} · ${member.value.email}`),
      error.value && h('p', { role: 'alert' }, error.value),
      link('/members', '返回列表')
    ]);
  }
});

const { provider, ready } = createProvider({
  service: new MemoryService(),
  mode: ContextMode.Raw,
  router,
  adapter: { access },
  enableStaticRoute: true,
  project: {
    id: 'member-office-demo',
    name: 'MemberOfficeDemo',
    platform: 'web',
    homepage: 'office-members',
    pages: [{
      id: 'office-shell', type: 'page', name: 'OfficeShell',
      title: '成员后台', filePath: 'office-shell', layout: true,
      children: [
        {
          id: 'office-members', type: 'page', name: 'OfficeMembers',
          title: '成员列表', filePath: 'office-members', routePath: '/members'
        },
        {
          id: 'office-member-detail', type: 'page', name: 'OfficeMemberDetail',
          title: '成员详情', filePath: 'office-member-detail',
          routePath: '/member-detail', hidden: true, cache: false
        }
      ]
    }]
  },
  modules: {
    '/src/views/office-shell.vue': async () => ({ default: Shell }),
    '/src/views/office-members.vue': async () => ({ default: List }),
    '/src/views/office-member-detail.vue': async () => ({ default: Detail })
  }
});

ready.then(() => {
  const app = createApp({
    render: () => h(Suspense, null, { default: () => h(RouterView) })
  });
  app.use(provider);
  app.use(router);
  app.mount('#app');
}).catch((error) => {
  document.querySelector('#app').textContent = error.message;
});
