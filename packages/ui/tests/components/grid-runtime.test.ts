import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { defineComponent, h, type PropType } from 'vue';
import { ElMessageBox } from 'element-plus';
import XGrid from '../../src/components/grid/Grid.vue';
import type {
  GridColumns,
  GridCustomInfo,
  GridLoader,
  GridProps
} from '../../src/components/grid/types';

type Row = { id: number; amount?: number; quantity?: number };

const cleanups: (() => void)[] = [];
afterEach(() => {
  cleanups.splice(0).forEach((cleanup) => cleanup());
  vi.restoreAllMocks();
});

const Pagination = defineComponent({
  name: 'ElPagination',
  props: { total: Number, currentPage: Number, pageSize: Number },
  emits: ['change'],
  render: () => h('div')
});

function mountGrid(props: Partial<GridProps> = {}, initial: Row[] = []) {
  let rows = [...initial];
  const receive = async (value: Row[]) => {
    rows = value;
  };
  const api = {
    loadData: vi.fn(receive),
    reloadData: vi.fn(receive),
    scrollTo: vi.fn(),
    recalculate: vi.fn(),
    getTableData: () => ({ fullData: rows }),
    getColumns: vi.fn<() => GridColumns>(() => []),
    getCheckboxRecords: vi.fn(() => initial),
    insertAt: vi.fn(async (row: Row) => {
      rows = [...rows, row];
      return { row };
    }),
    setEditRow: vi.fn(),
    validate: vi.fn(),
    remove: vi.fn(async (records: Row[]) => {
      rows = rows.filter((row) => !records.includes(row));
    })
  };
  const Vxe = defineComponent({
    name: 'VxeGrid',
    inheritAttrs: false,
    props: {
      columns: Array as PropType<GridColumns>,
      filterConfig: Object,
      sortConfig: Object,
      editConfig: Object,
      scrollY: Object,
      showFooter: Boolean,
      footerMethod: Function as PropType<
        (params: { columns: GridColumns; data: Row[] }) => unknown
      >
    },
    emits: [
      'filter-change',
      'sort-change',
      'resizable-change',
      'custom',
      'edit-closed'
    ],
    setup(_, { expose, slots }) {
      expose(api);
      return () => h('div', slots.pager?.());
    }
  });
  const wrapper = mount(XGrid, {
    props,
    global: { stubs: { VxeGrid: Vxe, ElPagination: Pagination } }
  });
  cleanups.push(() => wrapper.unmount());

  return { wrapper, table: wrapper.getComponent(Vxe), api };
}

describe('XGrid 加载与编辑', () => {
  it('分页、过滤和排序更新加载条件，搜索重置页码并重载行', async () => {
    const loader = vi.fn<GridLoader>(({ page }) => ({
      list: [{ id: page ?? 1 }],
      total: 57
    }));
    const { wrapper, table, api } = mountGrid({
      loader,
      pager: true,
      page: 2,
      pageSize: 10
    });
    const pager = wrapper.getComponent(Pagination);
    await flushPromises();

    expect(loader).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ page: 2, pageSize: 10, filters: [], sorts: [] })
    );
    expect(wrapper.vm.getRows()).toEqual([{ id: 2 }]);
    expect(pager.props('total')).toBe(57);
    expect(table.props('filterConfig')).toMatchObject({ remote: true });
    expect(table.props('sortConfig')).toMatchObject({ remote: true });

    pager.vm.$emit('change', 3, 20);
    await flushPromises();
    expect(api.scrollTo).toHaveBeenCalledWith(0, 0);
    expect(loader).toHaveBeenLastCalledWith(
      expect.objectContaining({ page: 3, pageSize: 20 })
    );

    const filters = [{ field: 'status', values: ['open'] }];
    table.vm.$emit('filter-change', { filterList: filters });
    await flushPromises();
    expect(loader).toHaveBeenCalledTimes(3);
    expect(loader).toHaveBeenLastCalledWith(
      expect.objectContaining({ filters })
    );

    const sorts = [{ field: 'amount', order: 'desc' }];
    table.vm.$emit('sort-change', { sortList: sorts });
    await flushPromises();
    expect(loader).toHaveBeenCalledTimes(4);
    expect(loader).toHaveBeenLastCalledWith(
      expect.objectContaining({ filters, sorts })
    );

    await wrapper.vm.search(true);
    expect(loader).toHaveBeenLastCalledWith(
      expect.objectContaining({ page: 2, pageSize: 20, filters, sorts })
    );
    expect(api.reloadData).toHaveBeenCalledExactlyOnceWith([{ id: 2 }]);
    expect(wrapper.emitted('loaded')?.slice(-1)[0]).toEqual([[{ id: 2 }]]);
    await wrapper.setProps({ pager: false });
    await flushPromises();
    expect(api.recalculate).toHaveBeenCalledWith(true);
  });

  it('编辑接口返回选中记录、激活新行，并在删除后报告行集', async () => {
    const original = { id: 1, amount: 10 };
    const newRow = { id: 2, amount: 20 };
    const { wrapper, table, api } = mountGrid(
      { editable: true, virtual: true },
      [original]
    );
    api.getColumns.mockReturnValue([{ type: 'checkbox' }]);
    const confirmed = 'confirm' as Awaited<
      ReturnType<typeof ElMessageBox.confirm>
    >;
    vi.spyOn(ElMessageBox, 'confirm').mockResolvedValue(confirmed);

    expect(table.props('editConfig')).toMatchObject({
      enabled: true,
      mode: 'cell',
      trigger: 'dblclick'
    });
    expect(table.props('scrollY')).toMatchObject({
      enabled: true,
      scrollToTopOnChange: true
    });
    expect(wrapper.vm.getSelected()).toEqual([original]);

    await wrapper.vm.insertActived(newRow);
    expect(api.insertAt).toHaveBeenCalledExactlyOnceWith(newRow, -1);
    expect(api.setEditRow).toHaveBeenCalledExactlyOnceWith(newRow);
    await wrapper.vm.validate();
    expect(api.validate).toHaveBeenCalledExactlyOnceWith([original, newRow]);

    await wrapper.vm.remove([original]);
    expect(api.remove).toHaveBeenCalledExactlyOnceWith([original]);
    expect(wrapper.emitted('editChange')).toEqual([[[newRow]]]);
  });

  it('按字段生成当页合计、平均值和全量总计', () => {
    const columns: GridColumns = [
      { field: 'id' },
      { field: 'amount' },
      { field: 'quantity' }
    ];
    const { table } = mountGrid({
      columns,
      sumFields: ['amount'],
      avgFields: ['quantity'],
      sumAllFields: { amount: 200 }
    });
    const footerMethod = table.props('footerMethod');
    const data = [
      { id: 1, amount: 0.1, quantity: 2 },
      { id: 2, amount: 0.2, quantity: 4 }
    ];

    expect(table.props('showFooter')).toBe(true);
    expect(footerMethod?.({ columns, data })).toEqual([
      ['合计', 0.3, null],
      ['平均', null, 3],
      ['总计', 200, null]
    ]);
  });

  it('恢复列顺序与渲染配置并保存宽度、显隐和固定状态', async () => {
    const source: GridColumns = [{ field: 'name' }, { field: 'amount' }];
    const view: GridCustomInfo = {
      id: 'orders',
      sort: ['amount', 'name'],
      resize: { amount: 120 },
      visible: { name: false },
      fixed: { amount: 'right' }
    };
    const getCustom = vi.fn(async () => view);
    const saveCustom = vi.fn(async (_info: GridCustomInfo) => {});
    const { table } = mountGrid({
      id: 'orders',
      columns: source,
      customable: true,
      getCustom,
      saveCustom,
      editable: true,
      editRenders: { amount: 'XNumber' },
      cellRenders: { name: { name: 'XText' } },
      filterRenders: { name: 'XInput' }
    });
    await flushPromises();

    expect(getCustom).toHaveBeenCalledExactlyOnceWith('orders');
    expect(table.props('columns')).toMatchObject([
      {
        field: 'amount',
        width: 120,
        fixed: 'right',
        editRender: { name: 'XNumber' }
      },
      {
        field: 'name',
        visible: false,
        cellRender: { name: 'XText' },
        filterRender: { name: 'XInput' },
        filters: [{ value: '' }]
      }
    ]);
    expect(source).toEqual([{ field: 'name' }, { field: 'amount' }]);

    table.vm.$emit('resizable-change', {
      column: { field: 'amount', renderWidth: 185 }
    });
    expect(saveCustom).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ resize: { amount: 185 } })
    );
    table.vm.$emit('custom', {
      type: 'confirm',
      $grid: {
        getTableColumn: () => ({
          fullColumn: [
            { field: 'name', visible: true },
            { field: 'amount', visible: false }
          ],
          collectColumn: [{ field: 'name', fixed: 'left' }]
        })
      }
    });
    expect(saveCustom).toHaveBeenCalledTimes(2);
    expect(saveCustom).toHaveBeenLastCalledWith(
      expect.objectContaining({
        id: 'orders',
        resize: { amount: 185 },
        visible: { name: true, amount: false },
        fixed: { name: 'left' }
      })
    );
  });
});
