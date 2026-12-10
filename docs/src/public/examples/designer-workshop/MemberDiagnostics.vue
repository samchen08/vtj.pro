<template>
  <main class="member-diagnostics">
    <h1>{{ heading }}</h1>
    <div class="diagnostic-actions">
      <button type="button" @click="setLanguage('zh-CN')">简体中文</button>
      <button type="button" @click="setLanguage('en')">English</button>
      <button type="button" @click="toggleDemoRole">切换演示角色</button>
      <button type="button" @click="readFixture">测试读取成员</button>
    </div>
    <p>演示角色：{{ demoRole }}</p>
    <p>接口前缀：{{ apiBase }}</p>
    <p>最近路由：{{ recentRoute }}</p>
    <p role="status">样例响应状态：{{ fixtureStatus }}</p>
    <p>交付标记：成员配置 A</p>
  </main>
</template>

<script>
  import { defineComponent, reactive } from 'vue';
  import { useProvider } from '@vtj/renderer';

  export default defineComponent({
    name: 'MemberDiagnostics',
    setup(props) {
      const provider = useProvider();
      const state = reactive({});
      return { state, props, provider };
    },
    computed: {
      heading() {
        return this.$t('48s2w2k0n');
      },
      demoRole() {
        return this.$store?.demoRole || '未配置';
      },
      apiBase() {
        return (
          (this.$provider || this.provider).env.MEMBER_API_BASE || '未配置'
        );
      },
      recentRoute() {
        return this.$store?.lastRoute || '尚未导航';
      },
      fixtureStatus() {
        return this.$store?.lastFixtureStatus ?? '尚未请求';
      }
    },
    methods: {
      setLanguage(locale) {
        this.$i18n.locale = locale;
      },
      toggleDemoRole() {
        this.$store.toggleDemoRole();
      },
      async readFixture() {
        await this.$apis.workshopMembersApi(undefined, { baseURL: '' });
      }
    }
  });
</script>

<style scoped>
  .member-diagnostics {
    padding: 16px;
  }
  .diagnostic-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 12px;
  }
  p {
    margin: 10px 0;
  }
</style>
