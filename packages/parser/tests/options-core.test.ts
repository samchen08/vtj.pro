import { base64 } from '@vtj/base';
import { generator } from '@vtj/coder';
import type { DataSourceSchema, ProjectSchema } from '@vtj/core';
import { describe, expect, test } from 'vitest';
import { parseVue } from '../src';
import { parseScripts } from '../src/vue/scripts';

const project: ProjectSchema = { name: 'Orders' };

describe('Options API 核心解析', () => {
  test.each([
    ['生成的 SFC', ''],
    [
      '含无效图标导入的 SFC',
      "import { VtjIconDoesNotExist } from '@vtj/icons';"
    ]
  ])('%s 保留 API 引用、自定义测试参数和响应转换', async (_, extraImport) => {
    const loadOrders: DataSourceSchema = {
      name: 'loadOrders',
      type: 'api',
      ref: 'listOrders',
      test: {
        type: 'JSFunction',
        value: "() => this.runApi({ page: 2, tags: ['待审核'] })"
      },
      transform: {
        type: 'JSFunction',
        value: '(res) => res.data.map(({ id }) => String(id))'
      }
    };
    const ordersProject: ProjectSchema = {
      ...project,
      apis: [
        {
          id: 'listOrders',
          name: 'listOrders',
          label: '订单列表',
          url: '/orders',
          mockTemplate: { type: 'JSFunction', value: '() => [{ id: 1 }]' }
        }
      ]
    };
    const source = await generator({
      dsl: {
        id: 'orders',
        name: 'Orders',
        apiMode: 'options',
        nodes: [{ id: 'list', name: 'div' }],
        dataSources: { loadOrders }
      },
      project: ordersProject,
      formatterDisabled: true
    });

    const result = await parseVue({
      id: 'orders',
      name: 'Orders',
      project: ordersProject,
      source: source.replace(/<script\b[^>]*>/, `$&\n${extraImport}`)
    });

    expect(result.dataSources?.loadOrders).toMatchObject({
      ...loadOrders,
      label: '订单列表',
      mockTemplate: ordersProject.apis?.[0].mockTemplate
    });
    expect(result.methods?.loadOrders).toBeUndefined();
  });

  test('恢复带元数据注释的 mock 数据源', () => {
    const mock: DataSourceSchema = {
      name: 'mockOrders',
      type: 'mock',
      label: '示例订单',
      test: { type: 'JSFunction', value: '() => this.runApi({ limit: 2 })' },
      mockTemplate: {
        type: 'JSFunction',
        value: '({ limit }) => ({ items: [], limit })'
      },
      transform: { type: 'JSFunction', value: '(res) => res.items' }
    };
    const result = parseScripts(
      `export default defineComponent({
        methods: {
          async mockOrders(...args) {
            /* @preserve 示例订单数据 */
            // DataSource: ${base64(JSON.stringify(mock))}
            return await this.provider.createMock(${mock.mockTemplate?.value})
              .apply(this, args);
          }
        }
      });`,
      project
    );

    expect(result.dataSources).toEqual({ mockOrders: { ...mock, ref: '' } });
    expect(result.methods?.mockOrders).toBeUndefined();
  });

  test('保留计算属性的 getter、setter 和两种侦听器写法', () => {
    const result = parseScripts(
      `export default defineComponent({
        computed: {
          total: {
            get() { return this.state.quantity * 2; },
            set(value) { this.state.quantity = value / 2; }
          },
          watcher_quantity() { return this.state.quantity; }
        },
        watch: {
          watcher_quantity: {
            immediate: true,
            handler(value) { this.log(value); }
          },
          'state.order': {
            deep: true,
            handler(order) { this.save(order); }
          },
          total(value) { this.update(value); }
        }
      });`,
      project
    );

    expect(result.computed?.total).toMatchObject({
      type: 'JSExpression',
      value: expect.stringMatching(/get\(\).*set\(value\)/s)
    });
    expect(result.computed?.watcher_quantity).toBeUndefined();
    expect(result.watch).toMatchObject([
      {
        id: 'quantity',
        source: {
          value: expect.stringContaining('return this.state.quantity;')
        },
        handler: { value: expect.stringContaining('this.log(value);') },
        immediate: true,
        deep: false
      },
      {
        source: { value: expect.stringContaining('return this.state.order;') },
        handler: { value: expect.stringContaining('this.save(order);') },
        immediate: false,
        deep: true
      },
      {
        source: { value: expect.stringContaining('return this.total;') },
        handler: { value: expect.stringContaining('this.update(value);') },
        immediate: false,
        deep: false
      }
    ]);
  });

  test('提取 state 中的方法和普通方法的解构及默认参数', () => {
    const result = parseScripts(
      `export default defineComponent({
        setup() {
          const state = reactive({
            quantity: 2,
            double(quantity) { return quantity * 2; }
          });
          return { state };
        },
        methods: {
          quote({ quantity }, unitPrice = 4) { return quantity * unitPrice; }
        }
      });`,
      project
    );

    expect(result.state).toMatchObject({
      quantity: { type: 'JSExpression', value: '2' },
      double: {
        type: 'JSExpression',
        value: expect.stringMatching(
          /\(quantity\) => \{\s*return quantity \* 2;/
        )
      }
    });
    expect(result.methods?.quote).toMatchObject({
      type: 'JSFunction',
      value: expect.stringMatching(
        /^\(\{quantity\}, unitPrice=4\) => \{\s*return quantity \* unitPrice;/
      )
    });
  });
});
