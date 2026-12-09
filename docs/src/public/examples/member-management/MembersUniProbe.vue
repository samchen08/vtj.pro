<template>
  <view>
    <text>成员查询</text>
    <button :disabled="busy" @click="load">以只读账号查询</button>
    <view v-if="error">{{ error }}</view>
    <view v-if="total !== null">共 {{ total }} 名成员</view>
    <view v-for="member in members" :key="member.id">
      {{ member.name }} · {{ member.department }}
    </view>
  </view>
</template>

<script setup>
  import { ref } from 'vue';

  const apiBase = import.meta.env.VITE_MEMBERS_DEMO_URL || '/members-demo';
  const busy = ref(false);
  const members = ref([]);
  const total = ref(null);
  const error = ref('');

  function request(path, options = {}) {
    return new Promise((resolve, reject) => {
      uni.request({
        url: apiBase + path,
        ...options,
        success(response) {
          if (response.statusCode >= 200 && response.statusCode < 300) {
            return resolve(response.data);
          }
          reject(new Error(response.data?.message || '请求失败'));
        },
        fail(cause) {
          reject(new Error(cause.errMsg || '网络请求失败'));
        }
      });
    });
  }

  async function load() {
    if (busy.value) return;
    busy.value = true;
    error.value = '';
    try {
      const { token } = await request('/session', {
        method: 'POST',
        header: { 'Content-Type': 'application/json' },
        data: { account: 'reader', password: 'vtj-demo' }
      });
      const result = await request('/members?page=1&pageSize=3', {
        header: { Authorization: 'Bearer ' + token }
      });
      members.value = result.list;
      total.value = result.total;
    } catch (cause) {
      error.value = cause.message;
    } finally {
      busy.value = false;
    }
  }
</script>
