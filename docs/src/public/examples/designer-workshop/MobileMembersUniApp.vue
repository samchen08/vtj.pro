<template>
  <view class="members">
    <view class="heading">成员管理（UniApp）</view>
    <view class="actions">
      <button size="mini" :disabled="state.busy" @tap="signIn('editor')">
        编辑员登录
      </button>
      <button size="mini" :disabled="state.busy" @tap="signIn('reader')">
        只读登录
      </button>
    </view>
    <view class="detail">{{
      state.role === 'editor'
        ? '当前身份：编辑员'
        : state.role === 'reader'
          ? '当前身份：只读'
          : '请选择演示账号'
    }}</view>
    <view class="actions">
      <input
        v-model="state.keyword"
        placeholder="按姓名、部门或邮箱查询"
        aria-label="查询成员" />
      <button size="mini" :disabled="!state.role || state.busy" @tap="query">
        查询
      </button>
    </view>
    <view class="detail" v-if="state.feedback">{{ state.feedback }}</view>
    <view v-if="state.editId" class="editor">
      <view class="detail">编辑成员</view>
      <input v-model="state.draft.name" placeholder="姓名" aria-label="姓名" />
      <input
        v-model="state.draft.department"
        placeholder="部门"
        aria-label="部门" />
      <input v-model="state.draft.email" placeholder="邮箱" aria-label="邮箱" />
      <view class="actions">
        <button size="mini" :disabled="state.busy" @tap="save">保存成员</button>
        <button size="mini" :disabled="state.busy" @tap="cancel">取消</button>
      </view>
    </view>
    <view v-if="state.role">
      <view class="detail" v-if="!state.rows.length">暂无匹配成员</view>
      <view v-for="member in state.rows" :key="member.id" class="member">
        <view class="identity">
          <view class="detail"
            >{{ member.name }} · {{ member.department }}</view
          >
          <view class="detail email">{{ member.email }}</view>
        </view>
        <button
          v-if="state.role === 'editor'"
          size="mini"
          :disabled="state.busy"
          @tap="edit(member)">
          编辑
        </button>
      </view>
      <view class="actions pagination">
        <button
          size="mini"
          :disabled="state.busy || state.page <= 1"
          @tap="prev">
          上一页
        </button>
        <text
          >第 {{ state.page }} / {{ pageCount }} 页 · 共
          {{ state.total }} 人</text
        >
        <button
          size="mini"
          :disabled="state.busy || state.page >= pageCount"
          @tap="next">
          下一页
        </button>
      </view>
    </view>
  </view>
</template>

<script>
  import { defineComponent, reactive } from 'vue';
  import { useProvider } from '@vtj/uni-app';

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
  .detail {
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
  button::after {
    border: 0;
  }
  button[disabled] {
    opacity: 0.55;
  }
  .pagination {
    margin-top: 10px;
  }
</style>
