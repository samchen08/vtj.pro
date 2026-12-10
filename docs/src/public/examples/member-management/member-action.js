async function memberAction(action, value) {
  const vm = this.state.members;
  const api = this.$apis;
  const opts = () => ({ headers: { Authorization: 'Bearer ' + vm.token } });
  const load = async (page, keyword = vm.appliedKeyword) => {
    const response = await api.visualMemberList(
      { keyword, page, pageSize: 3 },
      opts()
    );
    const { list, total, page: currentPage } = response.data;
    Object.assign(vm, { rows: list, total, page: currentPage });
    vm.appliedKeyword = keyword;
  };

  if (vm.busy) return;
  if (action === 'new' || action === 'edit') {
    if (vm.role !== 'editor') return;
    vm.editId = action === 'edit' ? value.id : 0;
    vm.draft = vm.editId
      ? { name: value.name, department: value.department, email: value.email }
      : { name: '', department: '', email: '' };
    vm.formOpen = true;
    vm.feedback = '';
    return;
  }
  if (action === 'cancel') {
    vm.formOpen = false;
    return;
  }
  if (action !== 'login' && !vm.token) return;
  if (action === 'save' && vm.role !== 'editor') return;

  vm.busy = true;
  vm.feedback = '';
  let saved = false;
  try {
    if (action === 'login') {
      const { data } = await api.visualMemberSession({
        account: value,
        password: 'vtj-demo'
      });
      Object.assign(vm, {
        token: data.token,
        role: data.role,
        formOpen: false,
        keyword: '',
        appliedKeyword: '',
        rows: [],
        total: 0,
        page: 1
      });
      await load(1);
    } else if (action === 'query') {
      await load(1, vm.keyword.trim());
    } else if (action === 'page') {
      if (value !== vm.page) await load(value);
    } else if (action === 'save') {
      const body = { ...vm.draft };
      if (vm.editId) {
        await api.visualMemberUpdate(body, {
          ...opts(),
          params: { id: vm.editId }
        });
      } else {
        await api.visualMemberCreate(body, opts());
      }
      saved = true;
      vm.formOpen = false;
      if (!vm.editId) vm.keyword = '';
      await (vm.editId ? load(vm.page) : load(1, ''));
      vm.feedback = vm.editId ? '成员已更新' : '成员已新建';
    }
  } catch (error) {
    vm.feedback = saved
      ? '成员已保存，列表刷新失败，请重新查询。'
      : error?.response?.data?.message || error?.message || '请求失败，请重试';
  } finally {
    vm.busy = false;
  }
}
