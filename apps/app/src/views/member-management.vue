<template>
  <section class="members">
    <header class="members-header">
      <div>
        <p class="members-kicker">VTJ 实战</p>
        <h1>成员管理</h1>
        <p class="members-subtitle">查询、新建和编辑团队成员资料。</p>
      </div>
      <div class="members-accounts">
        <span class="members-role"> {{ accountLabel }}</span>
        <button type="button" :disabled="busy" @click="signInEditor">
          以编辑员登录
        </button>
        <button type="button" :disabled="busy" @click="signInReader">
          以只读账号登录
        </button>
      </div>
    </header>
    <p v-if="feedback" class="members-feedback" role="status">
      {{ feedback }}
    </p>
    <p v-if="!role" class="members-empty">
      先选择一个演示账号。两个账号都能查询，编辑员还可以写入。
    </p>
    <div v-if="role" class="members-panel" :aria-busy="busy">
      <form class="members-search" @submit.prevent="search">
        <label>
          <span> 搜索成员</span>
          <input v-model="keyword" placeholder="姓名、部门或邮箱"
        /></label>
        <button class="members-primary" type="submit" :disabled="busy">
          查询
        </button>
        <button type="button" :disabled="busy" @click="resetSearch">
          重置查询
        </button>
        <button
          v-if="canWrite"
          type="button"
          :disabled="busy"
          @click="beginCreate">
          新建成员
        </button>
      </form>
      <form v-if="formOpen" class="members-form" @submit.prevent="saveMember">
        <h2>
          {{ formTitle }}
        </h2>
        <div class="members-fields">
          <label>
            <span> 姓名</span>
            <input v-model="draftName" required="" minlength="2" maxlength="40"
          /></label>
          <label>
            <span> 部门</span>
            <select v-model="draftDepartment">
              <option value="设计">设计</option>
              <option value="研发">研发</option>
              <option value="运营">运营</option>
            </select></label
          >
          <label>
            <span> 邮箱</span>
            <input v-model="draftEmail" type="email" required=""
          /></label>
        </div>
        <div class="members-actions">
          <button class="members-primary" type="submit" :disabled="busy">
            保存成员
          </button>
          <button type="button" :disabled="busy" @click="closeForm">
            取消
          </button>
        </div>
      </form>
      <div class="members-table">
        <table>
          <thead>
            <tr>
              <th scope="col">姓名</th>
              <th scope="col">部门</th>
              <th scope="col">邮箱</th>
              <th v-if="canWrite" scope="col">操作</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="(member, index) in rows" :key="member.id">
              <td>
                {{ member.name }}
              </td>
              <td>
                {{ member.department }}
              </td>
              <td>
                {{ member.email }}
              </td>
              <td v-if="canWrite">
                <button
                  type="button"
                  :disabled="busy"
                  @click="beginEdit(member)">
                  编辑
                </button>
              </td>
            </tr>
          </tbody>
        </table>
        <p v-if="!rows.length && !busy" class="members-empty">没有匹配成员。</p>
      </div>
      <footer class="members-pager">
        <span>
          <span>
            <span> 共</span>
            <span> {{ total }}</span>
            <span> 名成员 · 第</span>
            <span> {{ page }}</span>
            <span> /</span>
            <span> {{ pageCount }}</span>
            <span> 页</span></span
          ></span
        >
        <div class="members-actions">
          <button
            type="button"
            :disabled="busy || page <= 1"
            @click="previousPage">
            上一页
          </button>
          <button
            type="button"
            :disabled="busy || page >= pageCount"
            @click="nextPage">
            下一页
          </button>
        </div>
      </footer>
    </div>
  </section>
</template>
<script lang="ts" setup>
  // @ts-nocheck
  import { useProvider } from '@vtj/renderer';
  import { ref, computed } from 'vue';

  const __provider = useProvider({ id: '1s21q69b', version: '1796734676770' });

  const role = ref('');
  const token = ref('');
  const keyword = ref('');
  const appliedKeyword = ref('');
  const rows = ref([]);
  const page = ref(1);
  const total = ref(0);
  const busy = ref(false);
  const feedback = ref('');
  const formOpen = ref(false);
  const editingId = ref(0);
  const draftName = ref('');
  const draftDepartment = ref('设计');
  const draftEmail = ref('');
  const canWrite = computed(() => role.value === 'editor');
  const accountLabel = computed(() => {
    if (role.value === 'editor') return '当前身份：编辑员';
    if (role.value === 'reader') return '当前身份：只读';
    return '未登录';
  });
  const pageCount = computed(() => Math.max(1, Math.ceil(total.value / 3)));
  const formTitle = computed(() => (editingId.value ? '编辑成员' : '新建成员'));
  const requestApi = async (path, method, input) => {
    const apiBase =
      location.port === '9527'
        ? 'http://127.0.0.1:9530/members-demo'
        : '/members-demo';
    const response = await fetch(apiBase + path, {
      method,
      headers: {
        Authorization: 'Bearer ' + token.value,
        ...(input ? { 'Content-Type': 'application/json' } : {})
      },
      body: input ? JSON.stringify(input) : undefined
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.message);
    return result;
  };
  const loadPage = async (targetPage) => {
    const search = new URLSearchParams({
      keyword: appliedKeyword.value,
      page: String(targetPage),
      pageSize: '3'
    });
    const result = await requestApi('/members?' + search.toString(), 'GET');
    rows.value = result.list;
    total.value = result.total;
    page.value = result.page;
  };
  const signIn = async (account) => {
    busy.value = true;
    feedback.value = '';
    try {
      const session = await requestApi('/session', 'POST', {
        account,
        password: 'vtj-demo'
      });
      role.value = session.role;
      token.value = session.token;
      keyword.value = '';
      appliedKeyword.value = '';
      rows.value = [];
      total.value = 0;
      page.value = 1;
      formOpen.value = false;
      await loadPage(1);
    } catch (error) {
      feedback.value = error.message;
    } finally {
      busy.value = false;
    }
  };
  const signInEditor = () => {
    return signIn('editor');
  };
  const signInReader = () => {
    return signIn('reader');
  };
  const goToPage = async (targetPage) => {
    busy.value = true;
    feedback.value = '';
    try {
      await loadPage(targetPage);
    } catch (error) {
      feedback.value = error.message;
    } finally {
      busy.value = false;
    }
  };
  const search = () => {
    appliedKeyword.value = keyword.value.trim();
    return goToPage(1);
  };
  const resetSearch = () => {
    if (busy.value) return;
    keyword.value = '';
    appliedKeyword.value = '';
    return search();
  };
  const previousPage = () => {
    return goToPage(page.value - 1);
  };
  const nextPage = () => {
    return goToPage(page.value + 1);
  };
  const beginCreate = () => {
    if (!canWrite.value) return;
    editingId.value = 0;
    draftName.value = '';
    draftDepartment.value = '设计';
    draftEmail.value = '';
    feedback.value = '';
    formOpen.value = true;
  };
  const beginEdit = (member) => {
    if (!canWrite.value) return;
    editingId.value = member.id;
    draftName.value = member.name;
    draftDepartment.value = member.department;
    draftEmail.value = member.email;
    feedback.value = '';
    formOpen.value = true;
  };
  const closeForm = () => {
    formOpen.value = false;
  };
  const saveMember = async () => {
    if (!canWrite.value || busy.value) return;
    busy.value = true;
    feedback.value = '';
    const id = editingId.value;
    try {
      await requestApi(
        id ? '/members/' + id : '/members',
        id ? 'PATCH' : 'POST',
        {
          name: draftName.value,
          department: draftDepartment.value,
          email: draftEmail.value
        }
      );
    } catch (error) {
      feedback.value = error.message;
      busy.value = false;
      return;
    }
    formOpen.value = false;
    if (!id) {
      keyword.value = '';
      appliedKeyword.value = '';
    }
    try {
      await loadPage(id ? page.value : 1);
      feedback.value = id ? '成员已更新。' : '成员已新建。';
    } catch (error) {
      feedback.value = '成员已保存，请重新查询。' + error.message;
    } finally {
      busy.value = false;
    }
  }
</script>
<style lang="css" scoped>
  .members {
    box-sizing: border-box;
    max-width: 1040px;
    margin: 0 auto;
    padding: 24px;
    color: #20334d;
    font:
      14px/1.55 system-ui,
      sans-serif;
  }
  .members-header,
  .members-accounts,
  .members-search,
  .members-pager,
  .members-actions {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 10px;
  }
  .members-header,
  .members-pager {
    justify-content: space-between;
  }
  .members h1 {
    margin: 4px 0 0;
    font-size: 30px;
    line-height: 1.2;
  }
  .members h2 {
    margin: 0 0 8px;
    font-size: 17px;
  }
  .members-kicker {
    margin: 0;
    color: #1b5cca;
    font-weight: 650;
  }
  .members-subtitle {
    margin: 4px 0 0;
    color: #536785;
  }
  .members-role {
    padding: 4px 9px;
    border-radius: 5px;
    background: #edf4ff;
    color: #234b8c;
  }
  .members-panel {
    margin-top: 16px;
    border: 1px solid #dce6f2;
    border-radius: 9px;
    background: #fff;
  }
  .members-search,
  .members-pager {
    padding: 12px 16px;
  }
  .members-search {
    align-items: end;
  }
  .members-table {
    overflow-x: auto;
  }
  .members table {
    width: 100%;
    border-collapse: collapse;
    text-align: left;
    white-space: nowrap;
  }
  .members th,
  .members td {
    padding: 8px 16px;
    border-top: 1px solid #e5edf6;
  }
  .members th {
    background: #f4f8fc;
  }
  .members-form {
    margin: 0 16px 12px;
    padding: 12px;
    border: 1px solid #cfdff4;
    border-radius: 6px;
    background: #f5f9ff;
  }
  .members-fields {
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
    margin-bottom: 10px;
  }
  .members label {
    display: grid;
    gap: 3px;
  }
  .members input,
  .members select,
  .members button {
    min-height: 32px;
    box-sizing: border-box;
    padding: 4px 8px;
    border: 1px solid #a9bbd4;
    border-radius: 5px;
    background: #fff;
    color: #20334d;
    font: inherit;
  }
  .members button {
    padding-inline: 11px;
    cursor: pointer;
  }
  .members button:disabled {
    opacity: 0.5;
    cursor: default;
  }
  .members .members-primary {
    border-color: #1b5cca;
    background: #1b5cca;
    color: #fff;
  }
  .members-feedback {
    margin: 12px 0 0;
    padding: 7px 11px;
    background: #edf4ff;
    color: #234b8c;
  }
  .members-empty {
    margin: 0;
    padding: 14px 16px;
    color: #536785;
  }
</style>
