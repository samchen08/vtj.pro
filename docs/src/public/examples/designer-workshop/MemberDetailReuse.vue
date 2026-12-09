<template>
  <section>
    <ElText type="primary">张宁 · 研发 · zhang@example.test</ElText>
    <MemberEditor title="详情页 · 只读" model-value="张宁" readonly />
  </section>
</template>

<script setup>
  import { ElText } from 'element-plus';
  import MemberEditor from '../components/MemberEditor.vue';
</script>
