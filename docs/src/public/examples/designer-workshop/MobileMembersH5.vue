<template>
  <div class="members">
    <div class="heading">成员管理（H5）</div>
    <div class="actions">
      <button type="button" :disabled="state.busy" @click="signIn('editor')">
        编辑员登录
      </button>
      <button type="button" :disabled="state.busy" @click="signIn('reader')">
        只读登录
      </button>
    </div>
    <p>
      {{
        state.role === 'editor'
          ? '当前身份：编辑员'
          : state.role === 'reader'
            ? '当前身份：只读'
            : '请选择演示账号'
      }}
    </p>
    <div class="actions">
      <input
        v-model="state.keyword"
        placeholder="按姓名、部门或邮箱查询"
        aria-label="查询成员" />
      <button
        type="button"
        :disabled="!state.role || state.busy"
        @click="query">
        查询
      </button>
    </div>
    <p v-if="state.feedback" role="status">{{ state.feedback }}</p>
    <div v-if="state.editId" class="editor">
      <p>编辑成员</p>
      <input v-model="state.draft.name" placeholder="姓名" aria-label="姓名" />
      <input
        v-model="state.draft.department"
        placeholder="部门"
        aria-label="部门" />
      <input v-model="state.draft.email" placeholder="邮箱" aria-label="邮箱" />
      <div class="actions">
        <button type="button" :disabled="state.busy" @click="save">
          保存成员
        </button>
        <button type="button" :disabled="state.busy" @click="cancel">
          取消
        </button>
      </div>
    </div>
    <div v-if="state.role">
      <p v-if="!state.rows.length">暂无匹配成员</p>
      <div v-for="member in state.rows" :key="member.id" class="member">
        <div class="identity">
          <p>{{ member.name }} · {{ member.department }}</p>
          <p class="email">{{ member.email }}</p>
        </div>
        <button
          v-if="state.role === 'editor'"
          type="button"
          :disabled="state.busy"
          @click="edit(member)">
          编辑
        </button>
      </div>
      <div class="actions pagination">
        <button
          type="button"
          :disabled="state.busy || state.page <= 1"
          @click="prev">
          上一页
        </button>
        <span
          >第 {{ state.page }} / {{ pageCount }} 页 · 共
          {{ state.total }} 人</span
        >
        <button
          type="button"
          :disabled="state.busy || state.page >= pageCount"
          @click="next">
          下一页
        </button>
      </div>
    </div>
  </div>
</template>

<script>
  import { defineComponent, reactive } from 'vue';
  import { useProvider } from '@vtj/renderer';

  export default defineComponent({
    name: 'MobileMembers',
    setup(props) {
      const provider = useProvider();
      const state = reactive({
        role: '',
        token: '',
        keyword: '',
        appliedKeyword: '',
        rows: [],
        page: 1,
        total: 0,
        pageSize: 3,
        editId: 0,
        draft: { name: '', department: '', email: '' },
        busy: false,
        feedback: ''
      });
      return { state, props, provider };
    },
    computed: {
      pageCount() {
        return Math.max(1, Math.ceil(this.state.total / this.state.pageSize));
      }
    },
    methods: {
      async attempt(task) {
        if (this.state.busy) return;
        Object.assign(this.state, { busy: true, feedback: '' });
        try {
          await task();
        } catch (error) {
          this.state.feedback =
            error?.response?.data?.message || error?.message || '请求失败';
        } finally {
          this.state.busy = false;
        }
      },
      async signIn(account) {
        await this.attempt(async () => {
          const { data } = await this.$apis.mobileMemberSession({
            account,
            password: 'vtj-demo'
          });
          Object.assign(this.state, {
            role: data.role,
            token: data.token,
            editId: 0,
            keyword: '',
            appliedKeyword: '',
            rows: [],
            total: 0,
            page: 1
          });
          await this.load(1, '');
        });
      },
      async load(page, keyword) {
        const { data } = await this.$apis.mobileMemberList(
          { keyword, page, pageSize: this.state.pageSize },
          { headers: { Authorization: 'Bearer ' + this.state.token } }
        );
        Object.assign(this.state, {
          rows: data.list,
          total: data.total,
          page: data.page,
          appliedKeyword: keyword
        });
      },
      query() {
        return this.attempt(() => this.load(1, this.state.keyword.trim()));
      },
      prev() {
        return this.attempt(() =>
          this.load(this.state.page - 1, this.state.appliedKeyword)
        );
      },
      next() {
        return this.attempt(() =>
          this.load(this.state.page + 1, this.state.appliedKeyword)
        );
      },
      edit(member) {
        if (this.state.role !== 'editor') return;
        this.state.editId = member.id;
        this.state.draft = {
          name: member.name,
          department: member.department,
          email: member.email
        };
        this.state.feedback = '';
      },
      cancel() {
        this.state.editId = 0;
      },
      save() {
        if (!this.state.editId || this.state.role !== 'editor') return;
        return this.attempt(async () => {
          await this.$apis.mobileMemberUpdate(
            { ...this.state.draft },
            {
              headers: { Authorization: 'Bearer ' + this.state.token },
              params: { id: this.state.editId }
            }
          );
          this.cancel();
          try {
            await this.load(this.state.page, this.state.appliedKeyword);
            this.state.feedback = '成员已更新';
          } catch {
            this.state.feedback = '成员已更新，列表刷新失败，请重新查询。';
          }
        });
      }
    }
  });
</script>

<style scoped>
  .members {
    max-width: 480px;
    margin: 0 auto;
    padding: 16px;
    color: #17243b;
    box-sizing: border-box;
    line-height: 1.5;
  }
  .heading {
    margin-bottom: 12px;
    font-size: 25px;
    font-weight: 700;
  }
  .actions,
  .member {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
  }
  .member {
    flex-wrap: nowrap;
    justify-content: space-between;
    padding: 8px 0;
    border-bottom: 1px solid #d9e2f1;
  }
  .identity {
    min-width: 0;
  }
  .email {
    overflow-wrap: anywhere;
    color: #4b5d78;
  }
  p {
    margin: 6px 0;
  }
  input {
    box-sizing: border-box;
    min-width: 0;
    padding: 5px 8px;
    height: 36px;
    border: 1px solid #9eafc9;
    border-radius: 6px;
    font-size: 14px;
  }
  .editor {
    display: flex;
    flex-direction: column;
    gap: 8px;
    margin: 8px 0;
    padding: 10px;
    background-color: #edf4ff;
    border-radius: 8px;
  }
  button {
    margin: 0;
    padding: 6px 10px;
    color: #17375e;
    background: #edf4ff;
    border: 1px solid #9eafc9;
    border-radius: 6px;
    font-size: 14px;
    line-height: 1.5;
  }
  button[disabled] {
    opacity: 0.55;
  }
  .pagination {
    margin-top: 10px;
  }
</style>
