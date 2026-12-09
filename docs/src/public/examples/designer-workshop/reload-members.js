async (scenario = 'success') => {
  if (this.busy.value) return;
  this.busy.value = true;
  this.loadNote.value = '正在加载成员…';
  try {
    const fixtures = {
      success: {
        code: 0,
        data: {
          list: [
            { id: 7, name: '方晴', department: '运营' },
            { id: 8, name: '李然', department: '研发' }
          ],
          total: 2
        }
      },
      empty: { code: 0, data: { list: [], total: 0 } },
      failure: { code: 1, data: null }
    };
    const fixture = fixtures[scenario] || fixtures.success;
    const options = {
      baseURL: '',
      url:
        'data:application/json;charset=utf-8,' +
        encodeURIComponent(JSON.stringify(fixture))
    };

    // 练习用延时，便于在预览中看到加载状态。
    await new Promise((resolve) => setTimeout(resolve, 1200));
    const { list, total } = await this.loadWorkshopMembers(undefined, options);
    this.rows.value = list;
    this.keyword.value = '';
    this.appliedKeyword.value = '';
    this.selected.value = '';
    this.loadNote.value = '已加载 ' + total + ' 名成员';
  } catch (error) {
    this.loadNote.value =
      '加载失败：' + (error?.message || '请求异常') + '。可点击刷新成员重试。';
  } finally {
    this.busy.value = false;
  }
}
