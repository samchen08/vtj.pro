<template>
  <main class="member-practice">
    <h1>成员交互练习</h1>
    <form class="member-actions" @submit.prevent="search">
      <label>
        姓名或部门
        <ElInput v-model:modelValue="keyword" placeholder="输入研发试一试" />
      </label>
      <button type="submit">查询</button>
      <button type="button" @click="showHints = !showHints">切换说明</button>
    </form>
    <p v-show="showHints">清空输入框可恢复全部成员。</p>
    <p>共 {{ visibleRows.length }} 名匹配成员</p>
    <table v-if="visibleRows.length">
      <thead>
        <tr>
          <th>姓名</th>
          <th>部门</th>
          <th>操作</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="member in visibleRows" :key="member.id">
          <td>{{ member.name }}</td>
          <td>{{ member.department }}</td>
          <td>
            <button type="button" @click="selectMember(member)">
              查看 {{ member.name }}
            </button>
          </td>
        </tr>
      </tbody>
    </table>
    <p v-else>暂无匹配成员</p>
    <p v-if="selected" role="status">已选择 {{ selected }}</p>
  </main>
</template>

<script setup>
  import { computed, ref, watch } from 'vue';
  import { ElInput } from 'element-plus';

  const keyword = ref('');
  const appliedKeyword = ref('');
  const showHints = ref(false);
  const selected = ref('');
  const rows = ref([
    { id: 1, name: '张宁', department: '研发' },
    { id: 2, name: '林遥', department: '设计' },
    { id: 3, name: '陈晓', department: '运营' }
  ]);

  const visibleRows = computed(() =>
    rows.value.filter(
      (member) =>
        member.name.includes(appliedKeyword.value) ||
        member.department.includes(appliedKeyword.value)
    )
  );

  function search() {
    appliedKeyword.value = keyword.value.trim();
    selected.value = '';
  }

  function selectMember(member) {
    selected.value = member.name;
  }

  watch(keyword, (text) => {
    if (!text.trim()) {
      appliedKeyword.value = '';
      selected.value = '';
    }
  });
</script>

<style scoped>
  .member-practice {
    max-width: 760px;
    padding: 16px;
  }
  .member-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 12px;
  }
  .member-practice table {
    width: 100%;
    border-collapse: collapse;
  }
  .member-practice th,
  .member-practice td {
    padding: 8px;
    border-bottom: 1px solid #d7dce4;
    text-align: left;
  }
</style>
