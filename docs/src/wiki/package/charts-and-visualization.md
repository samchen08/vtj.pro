# 图表与可视化

`@vtj/charts` 基于 ECharts，公开导出 `XChart`、`XMapChart` 和用于自定义集成的 hooks。

| 入口                      | 使用场景                                                       |
| ------------------------- | -------------------------------------------------------------- |
| `XChart`                  | 传入 ECharts `option`，用于折线、柱状、饼图等通用图表。        |
| `XMapChart`               | 按地图名称和 GeoJSON 渲染地理数据。可提供 GeoJSON 对象或地址。 |
| `useChart`、`useMapChart` | 需要自行装配图表实例、地图数据和组件生命周期时使用。           |

图表容器需要可计算的尺寸。`XChart` 会把配置更新交给 ECharts，并在卸载时释放实例。使用地图时，按部署环境选取可访问的 GeoJSON 数据源，地图名应与注册时的名称一致。将图表用于设计器时，同时引入组件及物料描述。 [物料指南](../../guide/base/materials.md)

源码入口为 `packages/charts/src/components/Chart.ts`、`MapChart.ts` 和 `packages/charts/src/hooks/useChart.ts`、`useMapChart.ts`。

## 练习 把一组数据画成柱状图

将 `XChart` 放进一个 Vue 页面。先固定图表高度和数据，确认图表能显示，再接入业务 API。初次接入时运行 `npm install @vtj/charts`。

```vue
<script setup lang="ts">
  import { XChart } from '@vtj/charts';

  const option = {
    tooltip: { trigger: 'axis' as const },
    xAxis: { type: 'category' as const, data: ['周一', '周二', '周三'] },
    yAxis: { type: 'value' as const },
    series: [{ type: 'bar' as const, data: [12, 19, 15] }]
  };
</script>

<template>
  <XChart height="240px" :option="option" />
</template>
```

应能看到三根柱子。移动鼠标到柱子上能看到对应的数值。确认显示后，把数据改为响应式来源，再更新 `option` 中的序列。

| 遇到什么             | 先看哪里                                                |
| -------------------- | ------------------------------------------------------- |
| 整个图表空白         | 容器是否在挂载时有非零宽高，`option` 是否实际传给组件。 |
| 坐标轴出现但没有数据 | `series` 类型和数据格式是否匹配，目前有没有取到数据。   |
| 柱状图正常，地图空白 | 检查 GeoJSON 地址、数据格式和地图注册名称。             |

要在设计器里完成同样的图表，先确认项目已登记图表组件及物料。拖入图表后，把示例的 `option` 配置给选中节点，再到预览中核对数据。 [物料安装与管理](../../guide/base/materials.md)
