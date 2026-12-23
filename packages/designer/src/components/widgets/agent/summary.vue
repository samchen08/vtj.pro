<template>
  <section v-if="text || error" class="summary-message">
    <div class="summary-head">
      <span class="assistant-avatar">AI</span>
      <strong>{{ previewFailed ? '最终预览' : '任务总结' }}</strong>
      <ElButton
        v-if="retryable && recheck && !error"
        link
        type="primary"
        size="small"
        @click="$emit('retry')"
        >重新验收并修复</ElButton
      >
      <span v-if="error" class="summary-error">{{
        previewFailed ? '未通过' : '生成失败'
      }}</span>
    </div>
    <div class="assistant-content">
      <div v-if="error" class="error-block">
        <span>{{ previewFailed ? error : '总结生成失败：' + error }}</span>
        <ElButton
          v-if="retryable"
          link
          type="primary"
          size="small"
          @click="$emit('retry')">
          {{ previewFailed ? '重新验证' : '重新生成' }}
        </ElButton>
      </div>
      <details
        v-if="reasoning"
        :key="detailsCommand"
        class="reasoning"
        :open="detailsCommand > 0">
        <summary>查看总结分析</summary>
        <pre ref="reasoningPreRef">{{ reasoning }}</pre>
      </details>
      <StreamMarkdown
        v-if="summary.body"
        class="answer-content"
        :content="summary.body"
        :code="code"
        @click="(...args) => $emit('view', ...args)"></StreamMarkdown>
      <details
        v-if="details"
        :key="`checks-${detailsCommand}`"
        class="reasoning checks"
        :open="detailsCommand > 0">
        <summary>查看验证详情</summary>
        <pre>{{ details }}</pre>
      </details>
    </div>
  </section>
</template>

<script lang="ts" setup>
  import { computed, ref, toRef, onUnmounted } from 'vue';
  import { splitSummary } from './utils/summary';
  import { ElButton } from 'element-plus';
  import StreamMarkdown from './stream-markdown.vue';
  import { useContentAutoScroll } from './composables/useAutoScroll';

  const props = defineProps<{
    text: string;
    checks?: string[];
    reasoning: string;
    error: string;
    code: boolean;
    detailsCommand: number;
    retryable: boolean;
    recheck?: boolean;
  }>();
  defineEmits<{
    view: [source: string, language: string];
    retry: [];
  }>();

  const previewFailed = computed(() => props.error?.startsWith('最终预览失败'));
  const summary = computed(() => splitSummary(props.text));
  const details = computed(() =>
    [...(props.checks || []), summary.value.technical]
      .filter(Boolean)
      .join('\n\n')
  );

  // ── 流式内容自动滚到底部 ──
  const reasoningPreRef = ref<HTMLElement>();
  const { dispose } = useContentAutoScroll(
    toRef(props, 'reasoning'),
    reasoningPreRef
  );
  onUnmounted(() => dispose());
</script>

<style lang="scss" scoped>
  .summary-message {
    margin: 14px 0 0;
  }

  .summary-head {
    display: flex;
    align-items: center;
    gap: 7px;
    margin-bottom: 8px;
    font-size: 12px;
  }

  .assistant-avatar {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 24px;
    height: 24px;
    border-radius: 50%;
    color: var(--el-color-primary);
    background: var(--el-color-primary-light-8);
    font-size: 9px;
    font-weight: 600;
  }

  .checks {
    margin: 6px 0 0;
  }

  .summary-error {
    margin-left: auto;
    font-size: 11px;
    color: var(--el-color-danger);
  }

  .assistant-content {
    margin-left: 31px;
    padding: 9px 10px;
    border-radius: var(--el-border-radius-base);
    background: var(--el-color-success-light-9);
  }

  .error-block {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    margin-bottom: 8px;
    color: var(--el-color-danger);
  }

  .reasoning {
    margin-bottom: 8px;
    color: var(--el-text-color-secondary);
    font-size: 11px;

    summary {
      cursor: pointer;
    }

    pre {
      max-height: 220px;
      padding: 8px;
      overflow: auto;
      border: 1px solid var(--el-border-color-lighter);
      border-radius: var(--el-border-radius-base);
      color: var(--el-text-color-regular);
      background: var(--el-bg-color);
      white-space: pre-wrap;
      margin-top: 10px;
    }
  }

  .answer-content {
    color: var(--el-text-color-primary);
    font-size: 12px;
    line-height: 1.65;
  }
</style>
