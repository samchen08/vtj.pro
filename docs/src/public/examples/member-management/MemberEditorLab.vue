<template>
  <main>
    <h1>成员编辑区块验收</h1>
    <MemberEditor ref="first" v-model="firstName" @saved="savedName = $event">
      <template #actions="{ submit }">
        <button type="button" @click="submit">确认第一位成员</button>
      </template>
    </MemberEditor>
    <MemberEditor v-model="secondName" title="第二位成员" readonly />
    <button type="button" @click="first?.resetAttempts()">
      重置第一栏次数
    </button>
    <p v-if="savedName" role="status">最近提交 {{ savedName }}</p>
  </main>
</template>

<script setup>
  import { ref } from 'vue';
  import MemberEditor from './MemberEditor.vue';

  const first = ref(null);
  const firstName = ref('张宁');
  const secondName = ref('李然');
  const savedName = ref('');
</script>
