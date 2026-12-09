# UI 组件库

`@vtj/ui` 提供基于 Vue 3 和 Element Plus 的业务组件。常用入口包括 `XForm`、`XQueryForm`、`XGrid`、`XPicker` 以及弹窗和布局组件。

## 在 Vue 中使用

通过包入口按需导入组件，使用包公开的样式路径 `@vtj/ui/dist/style.css`。独立接入时，按应用的 Element Plus 方案加载所需样式。已有 VTJ 项目通常在平台入口统一加载样式。

组件的属性、事件、插槽和示例由[组件文档](../../ui/index.md)维护。表单、表格和检索选择分别见 [XForm](../../ui/form.md)、[XGrid](../../ui/grid.md) 和 [XPicker](../../ui/picker.md)。

## 在设计器中使用

设计器读取物料描述以生成可拖拽组件和配置面板。要注册可编辑的 VTJ UI 组件，同时配置运行时组件依赖和对应物料。自定义组件可沿用 `material` 模板的开发路径。 [物料指南](../../guide/base/materials.md) · [插件与扩展](../dev/plugin-system.md)

源码入口为 `packages/ui/src/index.ts` 和 `packages/ui/src/components/index.ts`。包提供的样式路径和模块格式以 `packages/ui/package.json` 为准。

## 练习 做一个人员选择器

在已有 Vue 页面中试一个最小选择器，先用固定数据。用 `npm install @vtj/ui element-plus vxe-table@~4.6.17` 安装依赖，再把下面内容保存为一个 Vue 组件。应用入口已经统一加载这些样式时，组件中可省略重复导入。

```vue
<script setup lang="ts">
  import { ref } from 'vue';
  import { XPicker } from '@vtj/ui';
  import 'element-plus/dist/index.css';
  import 'vxe-table/es/style.css';
  import '@vtj/ui/dist/style.css';

  const userId = ref<number>();
  const columns = [
    { field: 'id', title: '编号' },
    { field: 'name', title: '姓名' }
  ];

  async function loadUsers() {
    return {
      list: [
        { id: 1, name: '张三' },
        { id: 2, name: '李四' }
      ],
      total: 2
    };
  }
</script>

<template>
  <XPicker
    v-model="userId"
    value-key="id"
    label-key="name"
    :columns="columns"
    :loader="loadUsers" />
  <p>已选编号：{{ userId ?? '未选择' }}</p>
</template>
```

点击输入框左侧的省略号打开选择弹窗，双击“李四”这一行。输入框应显示姓名，下方应显示编号 `2`。如果弹窗有行但输入框标签异常，检查 `label-key` 指向的字段；如果保存的值与业务 ID 不一致，检查 `value-key`。接入后台时，将 `loadUsers` 换成返回 `list` 和 `total` 的异步加载函数，分页或搜索使用 loader 收到的状态。

要扩展成多选，可以在选择器上加入 `multiple` 并用数组保存选中值。包含查询项、分页和多选的可运行示例见 [XPicker 组件文档](../../ui/picker.md)。
