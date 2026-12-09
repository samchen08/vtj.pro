<template>
  <main class="member-editor-practice">
    <h1>同一个编辑区块的两种用法</h1>
    <MemberEditor
      v-model="firstName"
      title="第一位成员 · 可编辑"
      @saved="record">
      <template #actions="{ submit }">
        <button type="button" @click="submit">确认第一位成员</button>
      </template>
    </MemberEditor>
    <MemberEditor v-model="secondName" title="第二位成员 · 只读" readonly />
    <p v-if="savedName" role="status">最近提交 {{ savedName }}</p>
  </main>
</template>

<script setup>
  import { ref } from 'vue';
  import MemberEditor from '../components/MemberEditor.vue';

  const firstName = ref('张宁');
  const secondName = ref('林遥');
  const savedName = ref('');

  function record(name) {
    savedName.value = name;
  }
</script>

<style scoped>
  .member-editor-practice {
    max-width: 760px;
    padding: 16px;
  }
</style>
