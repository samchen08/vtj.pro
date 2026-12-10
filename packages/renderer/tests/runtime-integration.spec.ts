import { afterEach, describe, expect, test, vi } from 'vitest';
import {
  createApp,
  defineComponent,
  h,
  inject,
  isRef,
  nextTick,
  ref,
  Suspense,
  type App,
  type VNode
} from 'vue';
import type { BlockSchema, JSExpression } from '@vtj/core';
import {
  clearLoaderCache,
  ContextMode,
  createLoader,
  createRenderer
} from '../src';

const mounted: Array<{ app: App; host: HTMLElement }> = [];

function expression(value: string): JSExpression {
  return { type: 'JSExpression', value };
}

async function settle() {
  for (let i = 0; i < 2; i++) {
    await Promise.resolve();
    await nextTick();
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  await nextTick();
}

async function mount(render: () => VNode, configure?: (app: App) => void) {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const Root = defineComponent({
    render() {
      return h(Suspense, null, { default: render });
    }
  });
  const app = createApp(Root);
  configure?.(app);
  app.mount(host);
  const record = { app, host };
  mounted.push(record);
  await settle();
  return {
    app,
    host,
    unmount() {
      app.unmount();
      mounted.splice(mounted.indexOf(record), 1);
      host.remove();
    }
  };
}

afterEach(() => {
  for (const { app, host } of mounted.splice(0)) {
    app.unmount();
    host.remove();
  }
  clearLoaderCache();
});

describe('renderer runtime integration', () => {
  test('preserves null values in deeply parsed component props', async () => {
    const NullProbe = defineComponent({
      props: ['nullable', 'nested'],
      setup(props) {
        return () =>
          h(
            'span',
            { class: 'null-probe' },
            `${props.nullable === null}:${(props.nested as any).value === null}`
          );
      }
    });
    const dsl = {
      id: 'runtime-null-props',
      name: 'RuntimeNullProps',
      apiMode: 'options',
      state: {},
      computed: {},
      methods: {},
      props: [],
      emits: [],
      watch: [],
      dataSources: {},
      lifeCycles: {},
      nodes: [
        {
          id: 'null-probe',
          name: 'NullProbe',
          props: { nullable: null, nested: { value: null } }
        }
      ]
    } as BlockSchema;
    const { renderer } = createRenderer({
      dsl,
      components: { NullProbe },
      window
    });
    const { host } = await mount(() => h(renderer));

    expect(host.querySelector('.null-probe')?.textContent).toBe('true:true');
  });

  test('restricts template ref access to the exposed list for async setup', async () => {
    const dsl = {
      id: 'runtime-expose-limit',
      name: 'RuntimeExposeLimit',
      apiMode: 'composition',
      state: { count: 1 },
      refs: {},
      reactives: {},
      computed: {},
      methods: {
        hello: {
          type: 'JSFunction',
          value: '() => "world"'
        }
      },
      props: [{ name: 'label', type: 'String' }],
      emits: [],
      expose: ['vtj', 'hello'],
      watch: [],
      dataSources: {},
      composables: [],
      provide: {},
      lifeCycles: {},
      nodes: [
        {
          id: 'expose-limit-node',
          name: 'span',
          children: {
            type: 'JSExpression',
            value: '`${this.label}:${this.state.count}`'
          }
        }
      ]
    } as BlockSchema;
    const { renderer } = createRenderer({
      dsl,
      mode: ContextMode.Runtime,
      window
    });
    let refValue: any = null;
    const { host } = await mount(() =>
      h(renderer, {
        ref: (value: any) => {
          refValue = value;
        },
        label: 'A'
      })
    );

    expect(host.querySelector('span')?.textContent).toBe('A:1');
    // 渲染器区块组件为 async setup，ref 绑定发生在 setup resolve 之前，
    // 需要确认暴露代理（exposeProxy）已生效，仅暴露声明项
    expect(Object.keys(refValue).sort()).toEqual(['hello', 'vtj']);
    expect('state' in refValue).toBe(false);
    expect('label' in refValue).toBe(false);
    expect(refValue.hello()).toBe('world');
  });

  test('creates independent object and array prop defaults per instance', async () => {
    const dsl = {
      id: 'runtime-prop-defaults',
      name: 'RuntimePropDefaults',
      apiMode: 'composition',
      state: {},
      refs: {},
      reactives: {},
      computed: {},
      methods: {},
      props: [
        { name: 'config', type: 'Object', default: { nested: { count: 0 } } },
        { name: 'items', type: 'Array', default: [{ id: 1 }] }
      ],
      emits: [],
      expose: ['config', 'items'],
      watch: [],
      dataSources: {},
      composables: [],
      provide: {},
      lifeCycles: {},
      nodes: []
    } as BlockSchema;
    const { renderer } = createRenderer({ dsl, window });
    let first: any;
    let second: any;
    await mount(() =>
      h('div', [
        h(renderer, { ref: (value: any) => (first = value) }),
        h(renderer, { ref: (value: any) => (second = value) })
      ])
    );

    expect(first.config).not.toBe(second.config);
    expect(first.config.nested).not.toBe(second.config.nested);
    expect(first.items).not.toBe(second.items);
    expect(first.items[0]).not.toBe(second.items[0]);
    first.config.nested.count = 1;
    first.items[0].id = 2;
    expect(second.config.nested.count).toBe(0);
    expect(second.items[0].id).toBe(1);
  });

  test('renders and updates composition refs/computed using the existing .value DSL contract', async () => {
    const dsl = {
      id: 'runtime-composition-value',
      name: 'RuntimeCompositionValue',
      apiMode: 'composition',
      state: {},
      refs: { count: 1 },
      reactives: {},
      computed: {
        double: {
          type: 'JSFunction',
          value: '() => this.count.value * 2'
        }
      },
      methods: {
        increment: {
          type: 'JSFunction',
          value: '() => this.count.value++'
        }
      },
      props: [],
      emits: [],
      watch: [],
      dataSources: {},
      composables: [],
      provide: {},
      lifeCycles: {},
      nodes: [
        {
          id: 'composition-button',
          name: 'button',
          props: {},
          directives: [],
          events: {
            click: {
              name: 'click',
              handler: {
                type: 'JSFunction',
                value: '() => this.increment()'
              }
            }
          },
          children: {
            type: 'JSExpression',
            value: 'this.double.value'
          }
        }
      ]
    } as BlockSchema;
    const { renderer, context } = createRenderer({
      dsl,
      mode: ContextMode.Runtime,
      window
    });
    const { host } = await mount(() => h(renderer));
    const button = host.querySelector('button') as HTMLButtonElement;

    expect(button.textContent).toBe('2');
    expect(isRef((context as any).count)).toBe(true);
    expect(isRef((context as any).double)).toBe(true);

    button.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await settle();

    expect(button.textContent).toBe('4');
    expect((context as any).count.value).toBe(2);
    expect((context as any).double.value).toBe(4);
  });

  test('supports writable computed options using the existing .value DSL contract', async () => {
    const onChange = vi.fn();
    const dsl = {
      id: 'runtime-composition-writable-computed',
      name: 'RuntimeCompositionWritableComputed',
      apiMode: 'composition',
      state: {},
      refs: {
        val: { type: 'JSExpression', value: "''" }
      },
      reactives: {},
      computed: {
        computed1: {
          type: 'JSExpression',
          value: `({
            get() {
              return this.val.value
            },
            set(value) {
              this.val.value = value
              this.$emit('change', value)
            }
          })`
        }
      },
      methods: {},
      props: [],
      emits: [{ name: 'change', params: [] }],
      watch: [],
      dataSources: {},
      composables: [],
      provide: {},
      lifeCycles: {},
      nodes: [
        {
          id: 'writable-computed-input',
          name: 'input',
          props: {},
          directives: [
            {
              name: 'vModel',
              value: {
                type: 'JSExpression',
                value: 'this.computed1.value'
              }
            }
          ],
          events: {},
          children: []
        }
      ]
    } as BlockSchema;
    const { renderer, context } = createRenderer({
      dsl,
      mode: ContextMode.Runtime,
      window
    });
    const { host } = await mount(() => h(renderer, { onChange }));
    const input = host.querySelector('input') as HTMLInputElement;

    expect(input.value).toBe('');
    expect((context as any).val.value).toBe('');
    expect((context as any).computed1.value).toBe('');

    input.value = 'abc';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await settle();

    expect((context as any).val.value).toBe('abc');
    expect((context as any).computed1.value).toBe('abc');
    expect(onChange).toHaveBeenCalledWith('abc');
  });

  test('keeps composition props, watches and lifecycle hooks connected', async () => {
    const onMounted = vi.fn();
    const onUnmounted = vi.fn();
    const current = ref(1);
    const dsl = {
      id: 'runtime-composition-props',
      name: 'RuntimeCompositionProps',
      apiMode: 'composition',
      state: {},
      refs: { watched: 0 },
      reactives: {},
      computed: {},
      methods: {},
      props: [{ name: 'value', type: 'Number' }],
      emits: [],
      watch: [
        {
          source: { type: 'JSFunction', value: '() => this.value' },
          handler: {
            type: 'JSFunction',
            value: '(value) => { this.watched.value = value }'
          },
          immediate: true
        }
      ],
      dataSources: {},
      composables: [],
      provide: {},
      lifeCycles: {
        mounted: {
          type: 'JSFunction',
          value: '() => this.$apis.onMounted()'
        },
        unmounted: {
          type: 'JSFunction',
          value: '() => this.$apis.onUnmounted()'
        }
      },
      nodes: [
        {
          id: 'props-output',
          name: 'span',
          props: {},
          directives: [],
          events: {},
          children: {
            type: 'JSExpression',
            value: '`${this.value}:${this.watched.value}`'
          }
        }
      ]
    } as BlockSchema;
    const { renderer } = createRenderer({
      dsl,
      mode: ContextMode.Runtime,
      apis: { onMounted, onUnmounted },
      window
    });
    const { host, unmount } = await mount(() =>
      h(renderer, { value: current.value })
    );

    expect(host.textContent).toBe('1:1');
    expect(onMounted).toHaveBeenCalledOnce();

    current.value = 3;
    await settle();

    expect(host.textContent).toBe('3:3');

    unmount();
    await settle();

    expect(onUnmounted).toHaveBeenCalledOnce();
  });

  test('isolates composition refs between instances of the same renderer', async () => {
    const dsl = {
      id: 'runtime-composition-isolation',
      name: 'RuntimeCompositionIsolation',
      apiMode: 'composition',
      state: {},
      refs: { count: 0 },
      reactives: {},
      computed: {},
      methods: {
        increment: {
          type: 'JSFunction',
          value: '() => this.count.value++'
        }
      },
      props: [{ name: 'label', type: 'String' }],
      emits: [],
      watch: [],
      dataSources: {},
      composables: [],
      provide: {},
      lifeCycles: {},
      nodes: [
        {
          id: 'isolation-button',
          name: 'button',
          props: {},
          directives: [],
          events: {
            click: {
              name: 'click',
              handler: {
                type: 'JSFunction',
                value: '() => this.increment()'
              }
            }
          },
          children: {
            type: 'JSExpression',
            value: '`${this.label}:${this.count.value}`'
          }
        }
      ]
    } as BlockSchema;
    const { renderer } = createRenderer({
      dsl,
      mode: ContextMode.Runtime,
      window
    });
    const { host } = await mount(() =>
      h('div', [h(renderer, { label: 'A' }), h(renderer, { label: 'B' })])
    );
    const buttons = Array.from(host.querySelectorAll('button'));

    expect(buttons.map((button) => button.textContent)).toEqual(['A:0', 'B:0']);

    buttons[0].dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await settle();

    expect(buttons.map((button) => button.textContent)).toEqual(['A:1', 'B:0']);
  });

  test('provides values and registers hooks before the first setup await', async () => {
    const created = vi.fn();
    const mountedHook = vi.fn();
    const Child = defineComponent({
      setup() {
        const theme = inject('theme', 'missing');
        return () => h('span', theme);
      }
    });
    const dsl = {
      id: 'runtime-composition-provide',
      name: 'RuntimeCompositionProvide',
      apiMode: 'composition',
      state: {},
      refs: {},
      reactives: {},
      computed: {},
      methods: {},
      props: [],
      emits: [],
      watch: [],
      dataSources: {},
      composables: [],
      provide: { theme: 'light' },
      lifeCycles: {
        created: {
          type: 'JSFunction',
          value: 'async () => this.$apis.created()'
        },
        mounted: {
          type: 'JSFunction',
          value: '() => this.$apis.mounted()'
        }
      },
      nodes: [
        {
          id: 'provide-child',
          name: 'Child',
          props: {},
          directives: [],
          events: {},
          children: []
        }
      ]
    } as BlockSchema;
    const { renderer } = createRenderer({
      dsl,
      mode: ContextMode.Runtime,
      components: { Child },
      apis: { created, mounted: mountedHook },
      window
    });
    const { host } = await mount(() => h(renderer));

    expect(host.textContent).toBe('light');
    expect(created).toHaveBeenCalledOnce();
    expect(mountedHook).toHaveBeenCalledOnce();
  });

  test('keeps transform parsing available on the returned context after render', async () => {
    const dsl = {
      id: 'runtime-transform-context',
      name: 'RuntimeTransformContext',
      apiMode: 'composition',
      transform: { expression: '2' },
      state: {},
      refs: {},
      reactives: {},
      computed: {},
      methods: {},
      props: [],
      emits: [],
      watch: [],
      dataSources: {},
      composables: [],
      provide: {},
      lifeCycles: {},
      nodes: [{ id: 'transform-node', name: 'div', children: 'ok' }]
    } as BlockSchema;
    const { renderer, context } = createRenderer({
      dsl,
      mode: ContextMode.Runtime,
      window
    });
    await mount(() => h(renderer));

    expect(
      context.__parseExpression({
        id: 'expression',
        type: 'JSExpression',
        value: '1'
      })
    ).toBe(2);
  });

  test('resolves composable arguments from composition refs', async () => {
    const useEcho = vi.fn((value) => ({ value }));
    const dsl = {
      id: 'runtime-composable-context',
      name: 'RuntimeComposableContext',
      apiMode: 'composition',
      state: {},
      refs: { count: 3 },
      reactives: {},
      computed: {},
      methods: {},
      props: [],
      emits: [],
      watch: [],
      dataSources: {},
      composables: [
        {
          name: 'echo',
          composable: {
            type: 'JSExpression',
            value: 'this.$libs.useEcho'
          },
          args: [{ type: 'JSExpression', value: 'this.count.value' }]
        }
      ],
      provide: {},
      lifeCycles: {},
      nodes: [
        {
          id: 'composable-output',
          name: 'span',
          children: {
            type: 'JSExpression',
            value: 'this.echo.value'
          }
        }
      ]
    } as BlockSchema;
    const { renderer } = createRenderer({
      dsl,
      mode: ContextMode.Runtime,
      libs: { useEcho },
      window
    });
    const { host } = await mount(() => h(renderer));

    expect(useEcho).toHaveBeenCalledWith(3);
    expect(host.textContent).toBe('3');
  });

  test('supports checkbox and native v-model modifiers', async () => {
    const dsl = {
      id: 'runtime-native-model',
      name: 'RuntimeNativeModel',
      apiMode: 'composition',
      state: {},
      refs: { checked: false, text: '' },
      reactives: {},
      computed: {},
      methods: {},
      props: [],
      emits: [],
      watch: [],
      dataSources: {},
      composables: [],
      provide: {},
      lifeCycles: {},
      nodes: [
        {
          id: 'checkbox-model',
          name: 'input',
          props: { type: 'checkbox' },
          directives: [
            {
              name: 'vModel',
              value: { type: 'JSExpression', value: 'this.checked.value' }
            }
          ]
        },
        {
          id: 'text-model',
          name: 'input',
          props: {},
          directives: [
            {
              name: 'vModel',
              value: { type: 'JSExpression', value: 'this.text.value' },
              modifiers: { trim: true, number: true, lazy: true }
            }
          ]
        }
      ]
    } as BlockSchema;
    const { renderer, context } = createRenderer({
      dsl,
      mode: ContextMode.Runtime,
      window
    });
    const { host } = await mount(() => h(renderer));
    const [checkbox, input] = Array.from(host.querySelectorAll('input'));

    checkbox.checked = true;
    checkbox.dispatchEvent(new Event('change', { bubbles: true }));
    input.value = ' 42 ';
    input.dispatchEvent(new Event('change', { bubbles: true }));
    await settle();

    expect((context as any).checked.value).toBe(true);
    expect((context as any).text.value).toBe(42);
  });

  test('loads nested schema components once in a real Vue tree', async () => {
    const child = {
      id: 'nested-child',
      name: 'NestedChild',
      apiMode: 'composition',
      state: {},
      refs: {},
      reactives: {},
      computed: {},
      methods: {},
      props: [{ name: 'label', type: 'String' }],
      emits: [],
      watch: [],
      dataSources: {},
      composables: [],
      provide: {},
      lifeCycles: {},
      nodes: [
        {
          id: 'nested-label',
          name: 'span',
          children: { type: 'JSExpression', value: 'this.label' }
        }
      ]
    } as BlockSchema;
    const getDsl = vi.fn(async () => child);
    const loader = createLoader({
      getDsl,
      getDslByUrl: vi.fn(),
      options: { window }
    });
    const parent = {
      id: 'nested-parent',
      name: 'NestedParent',
      apiMode: 'composition',
      state: {},
      refs: {},
      reactives: {},
      computed: {},
      methods: {},
      props: [],
      emits: [],
      watch: [],
      dataSources: {},
      composables: [],
      provide: {},
      lifeCycles: {},
      nodes: ['A', 'B'].map((label, index) => ({
        id: `nested-child-${index}`,
        name: 'NestedChild',
        from: { type: 'Schema', id: 'nested-child' },
        props: { label }
      }))
    } as BlockSchema;
    const { renderer } = createRenderer({
      dsl: parent,
      loader,
      mode: ContextMode.Runtime,
      window
    });
    const { host } = await mount(() => h(renderer));

    expect(
      Array.from(host.querySelectorAll('span'), (el) => el.textContent)
    ).toEqual(['A', 'B']);
    expect(getDsl).toHaveBeenCalledOnce();
  });

  test('retries a failed schema load after clearing its loader cache', async () => {
    const child = {
      id: 'retry-child',
      name: 'RetryChild',
      apiMode: 'composition',
      state: {},
      refs: {},
      reactives: {},
      computed: {},
      methods: {},
      props: [],
      emits: [],
      watch: [],
      dataSources: {},
      composables: [],
      provide: {},
      lifeCycles: {},
      nodes: [{ id: 'retry-result', name: 'span', children: 'loaded' }]
    } as BlockSchema;
    const getDsl = vi
      .fn<() => Promise<BlockSchema | null>>()
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(child);
    const loader = createLoader({
      getDsl,
      getDslByUrl: vi.fn(),
      options: { window }
    });
    const parent = {
      ...child,
      id: 'retry-parent',
      name: 'RetryParent',
      nodes: [
        {
          id: 'retry-child-node',
          name: 'RetryChild',
          from: { type: 'Schema', id: 'retry-child' }
        }
      ]
    } as BlockSchema;
    const { renderer } = createRenderer({
      dsl: parent,
      loader,
      mode: ContextMode.Runtime,
      window
    });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const first = await mount(() => h(renderer));

    expect(first.host.querySelector('span')).toBeNull();
    first.unmount();
    loader.clear();
    const second = await mount(() => h(renderer));

    expect(second.host.querySelector('span')?.textContent).toBe('loaded');
    expect(getDsl).toHaveBeenCalledTimes(2);
    warn.mockRestore();
  });

  test('tracks nested composition state without subscribing to unused refs', async () => {
    const triggered = vi.fn();
    const dsl = {
      id: 'runtime-nested-reactivity',
      name: 'RuntimeNestedReactivity',
      apiMode: 'composition',
      state: { profile: { name: 'A' } },
      refs: { unused: 0 },
      reactives: { form: { user: { name: 'B' } } },
      computed: {},
      methods: {
        update: {
          type: 'JSFunction',
          value: `() => {
            this.state.profile.name = 'C'
            this.form.user.name = 'D'
          }`
        },
        updateUnused: {
          type: 'JSFunction',
          value: '() => this.unused.value++'
        }
      },
      props: [],
      emits: [],
      watch: [],
      dataSources: {},
      composables: [],
      provide: {},
      lifeCycles: {
        renderTriggered: {
          type: 'JSFunction',
          value: '() => this.$apis.triggered()'
        }
      },
      nodes: [
        {
          id: 'nested-reactivity-output',
          name: 'button',
          events: {
            click: {
              name: 'click',
              handler: { type: 'JSFunction', value: '() => this.update()' }
            }
          },
          children: {
            type: 'JSExpression',
            value: '`${this.state.profile.name}:${this.form.user.name}`'
          }
        }
      ]
    } as BlockSchema;
    const { renderer, context } = createRenderer({
      dsl,
      mode: ContextMode.Runtime,
      apis: { triggered },
      window
    });
    const { host } = await mount(() => h(renderer));
    const button = host.querySelector('button')!;

    expect(button.textContent).toBe('A:B');
    button.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await settle();
    expect(button.textContent).toBe('C:D');

    triggered.mockClear();
    (context as any).updateUnused();
    await settle();
    expect(triggered).not.toHaveBeenCalled();
  });

  test('supports collection, radio, select and named component models', async () => {
    const NamedModel = defineComponent({
      props: ['title', 'titleModifiers'],
      emits: ['update:title'],
      setup(props, { emit }) {
        return () =>
          h(
            'button',
            {
              id: 'named-model',
              onClick: () => emit('update:title', 'next')
            },
            `${props.title}:${!!props.titleModifiers?.trim}`
          );
      }
    });
    const dsl = {
      id: 'runtime-model-matrix',
      name: 'RuntimeModelMatrix',
      apiMode: 'composition',
      state: {},
      refs: { selected: [], radio: 1, multiple: [], title: 'start' },
      reactives: {},
      computed: {},
      methods: {},
      props: [],
      emits: [],
      watch: [],
      dataSources: {},
      composables: [],
      provide: {},
      lifeCycles: {},
      nodes: [
        {
          id: 'array-checkbox',
          name: 'input',
          props: {
            type: 'checkbox',
            value: { type: 'JSExpression', value: '2' }
          },
          directives: [
            {
              name: 'vModel',
              value: { type: 'JSExpression', value: 'this.selected.value' },
              modifiers: { number: true }
            }
          ]
        },
        {
          id: 'radio-model',
          name: 'input',
          props: {
            type: 'radio',
            value: { type: 'JSExpression', value: '2' }
          },
          directives: [
            {
              name: 'vModel',
              value: { type: 'JSExpression', value: 'this.radio.value' },
              modifiers: { number: true }
            }
          ]
        },
        {
          id: 'select-model',
          name: 'select',
          props: { multiple: true },
          directives: [
            {
              name: 'vModel',
              value: { type: 'JSExpression', value: 'this.multiple.value' },
              modifiers: { number: true }
            }
          ],
          children: [1, 2].map((value) => ({
            id: `option-${value}`,
            name: 'option',
            props: { value: { type: 'JSExpression', value: String(value) } },
            children: String(value)
          }))
        },
        {
          id: 'named-component-model',
          name: 'NamedModel',
          directives: [
            {
              name: 'vModel',
              arg: 'title',
              value: { type: 'JSExpression', value: 'this.title.value' },
              modifiers: { trim: true }
            }
          ]
        }
      ]
    } as BlockSchema;
    const { renderer, context } = createRenderer({
      dsl,
      mode: ContextMode.Runtime,
      components: { NamedModel },
      window
    });
    const { host } = await mount(() => h(renderer));
    const inputs = host.querySelectorAll('input');
    const checkbox = inputs[0];
    const radio = inputs[1];
    const select = host.querySelector('select')!;

    checkbox.checked = true;
    checkbox.dispatchEvent(new Event('change', { bubbles: true }));
    radio.checked = true;
    radio.dispatchEvent(new Event('change', { bubbles: true }));
    Array.from(select.options).forEach((option) => (option.selected = true));
    select.dispatchEvent(new Event('change', { bubbles: true }));
    host
      .querySelector('#named-model')!
      .dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await settle();

    expect((context as any).selected.value).toEqual([2]);
    expect((context as any).radio.value).toBe(2);
    expect((context as any).multiple.value).toEqual([1, 2]);
    expect((context as any).title.value).toBe('next');
  });

  test('stops a real nested schema cycle without recursive rendering', async () => {
    const blockA = {
      id: 'cycle-a',
      name: 'CycleA',
      apiMode: 'composition',
      state: {},
      refs: {},
      reactives: {},
      computed: {},
      methods: {},
      props: [],
      emits: [],
      watch: [],
      dataSources: {},
      composables: [],
      provide: {},
      lifeCycles: {},
      nodes: [
        {
          id: 'cycle-a-to-b',
          name: 'CycleB',
          from: { type: 'Schema', id: 'cycle-b' }
        }
      ]
    } as BlockSchema;
    const blockB = {
      ...blockA,
      id: 'cycle-b',
      name: 'CycleB',
      nodes: [
        {
          id: 'cycle-b-to-a',
          name: 'CycleA',
          from: { type: 'Schema', id: 'cycle-a' }
        }
      ]
    } as BlockSchema;
    const getDsl = vi.fn(async (id: string) =>
      id === 'cycle-a' ? blockA : blockB
    );
    const loader = createLoader({
      getDsl,
      getDslByUrl: vi.fn(),
      options: { window }
    });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { renderer } = createRenderer({
      dsl: blockA,
      loader,
      mode: ContextMode.Runtime,
      window
    });

    await mount(() => h(renderer));

    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('检测到区块循环引用')
    );
    expect(getDsl).toHaveBeenCalledTimes(2);
    warn.mockRestore();
  });

  test('isolates options state between instances of the same renderer', async () => {
    const dsl = {
      id: 'runtime-options-isolation',
      name: 'RuntimeOptionsIsolation',
      apiMode: 'options',
      state: { count: 0 },
      computed: {},
      methods: {
        increment: {
          type: 'JSFunction',
          value: '() => this.state.count++'
        }
      },
      props: [{ name: 'label', type: 'String' }],
      emits: [],
      watch: [],
      dataSources: {},
      lifeCycles: {},
      nodes: [
        {
          id: 'options-isolation-button',
          name: 'button',
          events: {
            click: {
              name: 'click',
              handler: { type: 'JSFunction', value: '() => this.increment()' }
            }
          },
          children: {
            type: 'JSExpression',
            value: '`${this.label}:${this.state.count}`'
          }
        }
      ]
    } as BlockSchema;
    const { renderer } = createRenderer({
      dsl,
      mode: ContextMode.Runtime,
      window
    });
    const { host } = await mount(() =>
      h('div', [h(renderer, { label: 'A' }), h(renderer, { label: 'B' })])
    );
    const buttons = Array.from(host.querySelectorAll('button'));

    buttons[0].dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await settle();

    expect(buttons.map((button) => button.textContent)).toEqual(['A:1', 'B:0']);
  });

  test('keeps the latest element ref during a rapid v-if remount', async () => {
    const dsl = {
      id: 'runtime-ref-race',
      name: 'RuntimeRefRace',
      apiMode: 'composition',
      state: {},
      refs: { show: true, target: null },
      reactives: {},
      computed: {},
      methods: {},
      props: [],
      emits: [],
      watch: [],
      dataSources: {},
      composables: [],
      provide: {},
      lifeCycles: {},
      nodes: [
        {
          id: 'ref-race-target',
          name: 'span',
          props: { ref: 'target' },
          directives: [
            {
              name: 'vIf',
              value: { type: 'JSExpression', value: 'this.show.value' }
            }
          ],
          children: 'target'
        }
      ]
    } as BlockSchema;
    const { renderer, context } = createRenderer({
      dsl,
      mode: ContextMode.Runtime,
      window
    });
    const { host } = await mount(() => h(renderer));

    (context as any).show.value = false;
    await nextTick();
    (context as any).show.value = true;
    await settle();

    expect(host.querySelector('span')?.textContent).toBe('target');
    expect((context as any).target.value).toBe(host.querySelector('span'));
    expect(context.$refs.target).toBe(host.querySelector('span'));
  });

  test('reports a runtime composable failure through Vue error handling', async () => {
    const error = new Error('composable failed');
    const onError = vi.fn();
    const dsl = {
      id: 'runtime-composable-error',
      name: 'RuntimeComposableError',
      apiMode: 'composition',
      state: {},
      refs: {},
      reactives: {},
      computed: {},
      methods: {},
      props: [],
      emits: [],
      watch: [],
      dataSources: {},
      composables: [
        {
          name: 'failed',
          composable: {
            type: 'JSExpression',
            value: 'this.$libs.useFail'
          }
        }
      ],
      provide: {},
      lifeCycles: {},
      nodes: [{ id: 'composable-error-node', name: 'div' }]
    } as BlockSchema;
    const { renderer } = createRenderer({
      dsl,
      mode: ContextMode.Runtime,
      libs: {
        useFail() {
          throw error;
        }
      },
      window
    });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    await mount(
      () => h(renderer),
      (app) => {
        app.config.errorHandler = onError;
      }
    );

    expect(onError).toHaveBeenCalledWith(
      error,
      expect.anything(),
      'setup function'
    );
    warn.mockRestore();
  });

  test('preserves the options state/method runtime path', async () => {
    const dsl = {
      id: 'runtime-options',
      name: 'RuntimeOptions',
      apiMode: 'options',
      state: { count: 1 },
      computed: {},
      methods: {
        increment: {
          type: 'JSFunction',
          value: '() => this.state.count++'
        }
      },
      props: [],
      emits: [],
      watch: [],
      dataSources: {},
      lifeCycles: {},
      nodes: [
        {
          id: 'options-button',
          name: 'button',
          props: {},
          directives: [],
          events: {
            click: {
              name: 'click',
              handler: {
                type: 'JSFunction',
                value: '() => this.increment()'
              }
            }
          },
          children: {
            type: 'JSExpression',
            value: 'this.state.count'
          }
        }
      ]
    } as BlockSchema;
    const { renderer } = createRenderer({
      dsl,
      mode: ContextMode.Runtime,
      window
    });
    const { host } = await mount(() => h(renderer));
    const button = host.querySelector('button') as HTMLButtonElement;

    expect(button.textContent).toBe('1');

    button.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await settle();

    expect(button.textContent).toBe('2');
  });

  test('条件分支随 props 切换，并保持相邻条件链独立', async () => {
    const phase = ref('pending');
    const dsl: BlockSchema = {
      id: 'conditional-page',
      name: 'ConditionalPage',
      props: [{ name: 'phase', type: 'String' }],
      nodes: [
        {
          id: 'phase-chain',
          name: 'section',
          props: { class: 'phase-chain' },
          children: [
            {
              id: 'pending',
              name: 'span',
              children: '等待',
              directives: [
                { name: 'v-if', value: expression('this.phase === "pending"') }
              ]
            },
            {
              id: 'ready',
              name: 'span',
              children: '完成',
              directives: [
                {
                  name: 'v-else-if',
                  value: expression('this.phase === "ready"')
                }
              ]
            },
            {
              id: 'failed',
              name: 'span',
              children: '失败',
              directives: [{ name: 'v-else' }]
            }
          ]
        },
        {
          id: 'adjacent-chains',
          name: 'section',
          props: { class: 'adjacent-chains' },
          children: [
            {
              id: 'independent-hidden',
              name: 'span',
              children: '隐藏',
              directives: [{ name: 'v-if', value: expression('false') }]
            },
            {
              id: 'independent-visible',
              name: 'span',
              children: '独立链',
              directives: [{ name: 'v-if', value: expression('true') }]
            },
            {
              id: 'independent-fallback',
              name: 'span',
              children: '独立回退',
              directives: [{ name: 'v-else' }]
            }
          ]
        }
      ]
    };
    const { renderer } = createRenderer({
      dsl,
      mode: ContextMode.Runtime,
      window
    });
    const { host } = await mount(() => h(renderer, { phase: phase.value }));
    const current = () => host.querySelector('.phase-chain')?.textContent;

    expect(current()).toBe('等待');
    phase.value = 'ready';
    await settle();
    expect(current()).toBe('完成');

    phase.value = 'failed';
    await settle();
    expect(current()).toBe('失败');
    expect(host.querySelector('.adjacent-chains')?.textContent).toBe('独立链');
  });

  test('Enter 处理器接收原始事件，并将状态变更传给注册指令', async () => {
    const markUpdated = vi.fn();
    const markMounted = vi.fn();
    const dsl: BlockSchema = {
      id: 'directive-page',
      name: 'DirectivePage',
      state: { label: '初始' },
      methods: {
        commit: {
          type: 'JSFunction',
          value: 'function (key) { this.state.label = key; }'
        }
      },
      nodes: [
        {
          id: 'keyboard-input',
          name: 'input',
          events: {
            keydown: {
              name: 'keydown',
              modifiers: { enter: true },
              handler: { type: 'JSFunction', value: 'this.commit($event.key)' }
            }
          }
        },
        {
          id: 'marked-label',
          name: 'span',
          children: expression('this.state.label'),
          directives: [
            {
              name: 'mark-label',
              value: expression('this.state.label'),
              arg: 'label',
              modifiers: { quiet: true }
            },
            { name: 'missing-label' }
          ]
        },
        {
          id: 'reset-label',
          name: 'button',
          children: '重置',
          events: {
            click: {
              name: 'click',
              handler: {
                type: 'JSFunction',
                value: 'this.state.label = "重置"'
              }
            }
          }
        }
      ]
    };
    const { renderer } = createRenderer({
      dsl,
      mode: ContextMode.Runtime,
      window
    });
    const { host } = await mount(
      () => h(renderer),
      (app) =>
        app.directive('mark-label', {
          mounted: markMounted,
          updated: markUpdated
        })
    );
    const input = host.querySelector('input')!;
    const label = host.querySelector('span');
    expect(markMounted.mock.calls[0].slice(0, 2)).toEqual([
      label,
      expect.objectContaining({
        value: '初始',
        arg: 'label',
        modifiers: { quiet: true }
      })
    ]);

    input.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })
    );
    await settle();
    expect(label?.textContent).toBe('初始');

    input.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })
    );
    await settle();
    expect(label?.textContent).toBe('Enter');
    expect(markUpdated.mock.lastCall?.[1]).toMatchObject({
      value: 'Enter',
      oldValue: '初始'
    });

    host.querySelector('button')!.click();
    await settle();
    expect(label?.textContent).toBe('重置');
  });

  test('作用域插槽更新后，事件读取最新的行数据', async () => {
    const RowHost = defineComponent({
      props: { label: String },
      setup(props, { slots }) {
        return () =>
          h('section', slots.row?.({ record: { label: props.label } }));
      }
    });
    const text = ref('旧记录');
    const select = vi.fn();
    const dsl: BlockSchema = {
      id: 'scoped-row-page',
      name: 'ScopedRowPage',
      props: [{ name: 'label', type: 'String' }],
      emits: ['select'],
      nodes: [
        {
          id: 'row-host',
          name: 'RowHost',
          props: { label: expression('this.label') },
          children: [
            {
              id: 'row-action',
              name: 'button',
              slot: { name: 'row', scope: 'scope' },
              children: expression('this.scope.record.label'),
              events: {
                click: {
                  name: 'click',
                  handler: {
                    type: 'JSFunction',
                    value: '() => this.$emit("select", this.scope.record.label)'
                  }
                }
              }
            }
          ]
        }
      ]
    };
    const { renderer } = createRenderer({
      dsl,
      mode: ContextMode.Runtime,
      components: { RowHost },
      window
    });
    const { host } = await mount(() =>
      h(renderer, { label: text.value, onSelect: select })
    );

    host.querySelector('button')!.click();
    expect(select).toHaveBeenNthCalledWith(1, '旧记录');
    text.value = '新记录';
    await settle();
    const button = host.querySelector('button')!;
    expect(button.textContent).toBe('新记录');
    button.click();
    expect(select).toHaveBeenNthCalledWith(2, '新记录');
  });

  test('插槽出口传递属性，缺少外部插槽时渲染默认子节点', async () => {
    const dsl: BlockSchema = {
      id: 'slot-outlet-page',
      name: 'SlotOutletPage',
      nodes: [
        {
          id: 'caption-outlet',
          name: 'slot',
          props: { name: 'caption', label: '记录详情' },
          children: [
            { id: 'caption-fallback', name: 'em', children: '默认详情' }
          ]
        }
      ]
    };
    const { renderer } = createRenderer({
      dsl,
      mode: ContextMode.Runtime,
      window
    });
    const fallback = await mount(() => h(renderer));
    const provided = await mount(() =>
      h(renderer, null, {
        caption: ({ label }: { label: string }) => h('strong', label)
      })
    );

    expect(fallback.host.querySelector('em')?.textContent).toBe('默认详情');
    expect(provided.host.querySelector('strong')?.textContent).toBe('记录详情');
    expect(provided.host.querySelector('em')).toBeNull();
  });

  test('injects scoped css and adds data-v scope to component root', async () => {
    // 模拟 element-plus ElDatePicker 结构：根元素接收 attrs fallthrough，
    // 内部 .el-date-editor 不携带 scope 属性
    const ElDatePicker = defineComponent({
      name: 'ElDatePicker',
      setup(_: any, { attrs }: any) {
        return () =>
          h(
            'div',
            { class: 'el-tooltip__trigger', ...attrs },
            h('div', { class: 'el-date-editor' }, 'picker')
          );
      }
    });
    const dsl = {
      name: 'ScopedBlock',
      id: 'scoped-block-id',
      apiMode: 'composition',
      state: {},
      refs: {},
      reactives: {},
      computed: {},
      methods: {},
      props: [],
      emits: [],
      expose: [],
      inject: [],
      composables: [],
      provide: {},
      watch: [],
      dataSources: {},
      lifeCycles: {},
      css: ':deep(.el-date-editor) {\n  background-color: red;\n}',
      nodes: [
        {
          id: 'date-picker-node',
          name: 'ElDatePicker',
          from: 'element-plus',
          children: [],
          props: {},
          directives: [],
          events: {}
        }
      ]
    } as BlockSchema;
    const { renderer } = createRenderer({
      dsl,
      mode: ContextMode.Runtime,
      components: { ElDatePicker },
      window
    });
    const { host } = await mount(() => h(renderer));

    // 组件根元素携带 scope 属性（fallthrough），内部元素不携带
    const root = host.querySelector('.el-tooltip__trigger') as HTMLElement;
    const inner = host.querySelector('.el-date-editor') as HTMLElement;
    expect(root.hasAttribute('data-v-scoped-block-id')).toBe(true);
    expect(inner.hasAttribute('data-v-scoped-block-id')).toBe(false);

    // 注入的 scoped CSS 中 :deep() 无父选择器编译为 [scopeId] 前缀后代选择器，
    // 与 Vue 官方 scoped 语义一致，能命中组件内部元素
    const style = document.getElementById(
      'scoped-block-id'
    ) as HTMLStyleElement;
    const selector = Array.from((style.sheet as any).cssRules)
      .map((r: any) => r.selectorText)
      .join('\n');
    expect(selector).toContain('[data-v-scoped-block-id] .el-date-editor');
    expect(inner.matches('[data-v-scoped-block-id] .el-date-editor')).toBe(
      true
    );
  });
});
