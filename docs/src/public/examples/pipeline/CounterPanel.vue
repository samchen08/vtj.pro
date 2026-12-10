<template>
  <section class="counter-panel">
    <label>
      标题
      <input v-model="label" />
    </label>
    <button type="button" @click="increment">加一</button>
    <p v-if="count > 0">{{ summary }}</p>
    <p v-else>尚未计数</p>
  </section>
</template>

<script lang="ts" setup>
  import { computed, ref } from 'vue';

  const count = ref<number>(0);
  const label = ref('点击次数');
  const summary = computed(() => `${label.value}：${count.value}`);

  function increment() {
    count.value += 1;
  }
</script>

<style scoped>
  .counter-panel {
    padding: 12px;
  }
</style>
