<template>
  <section>
    <h2>{{ title }}</h2>
    <label>
      成员姓名
      <input
        :value="modelValue"
        :readonly="readonly"
        @input="updateName"
      />
    </label>
    <p>提交次数 {{ state.attempts }}</p>
    <slot name="actions" :submit="submit">
      <button type="button" :disabled="readonly" @click="submit">
        保存
      </button>
    </slot>
  </section>
</template>

<script>
  import { useProvider } from '@vtj/renderer';
  import { defineComponent, reactive } from 'vue';

  export default defineComponent({
    name: 'MemberEditor',
    props: {
      title: { type: String, default: '编辑成员' },
      modelValue: { type: String, default: '' },
      readonly: { type: Boolean, default: false }
    },
    emits: ['update:modelValue', 'saved'],
    expose: ['resetAttempts'],
    setup(props) {
      const provider = useProvider();
      const state = reactive({ attempts: 0 });
      return { state, props, provider };
    },
    methods: {
      updateName(event) {
        if (this.readonly) return;
        this.$emit('update:modelValue', event.target.value);
      },
      submit() {
        const name = this.modelValue.trim();
        if (!name || this.readonly) return;
        this.state.attempts += 1;
        this.$emit('saved', name);
      },
      resetAttempts() {
        this.state.attempts = 0;
      }
    }
  });
</script>

<style scoped>
  section {
    padding: 12px;
  }
</style>
