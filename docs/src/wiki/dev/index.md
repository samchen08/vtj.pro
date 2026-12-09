# 开发与扩展

<figure class="wiki-diagram">
  <div tabindex="0" aria-label="技术图解">
    <img src="../diagrams/extension-choices.svg" alt="区块插件、组件物料和设计器扩展的入口选择">
  </div>
  <figcaption>横向滑动查看完整图解</figcaption>
</figure>

| 开发任务                             | 建议入口                                              |
| ------------------------------------ | ----------------------------------------------------- |
| 开发 VTJ 源码、查看脚本或调整 Vite   | [CLI 和构建系统](./cli-and-build-system.md)           |
| 将 Vue 组件交付为可安装的区块插件    | [区块插件与设计器扩展](./plugin-system.md#区块插件)   |
| 调整设计器的组件、面板或服务配置     | [区块插件与设计器扩展](./plugin-system.md#设计器扩展) |
| 运行 UniApp 应用、调整页面与构建目标 | [UniApp 集成](./uni-app-integration.md)               |

VTJ 仓库提供独立的示例工程和脚手架模板。查阅 `apps/plugin`、`apps/extension`、`apps/material` 可了解当前仓库中的调试方式，创建独立工程时选择相应的脚手架模板。 [项目设置与脚手架](../started/project-setup-and-scaffolding.md)

## 按结果选择一次练习

- 想检查 Vue 导入是否保持一个行为，先跑 [CLI 和构建系统](./cli-and-build-system.md) 中的 Composition 往返测试。
- 想在宿主安装自己的卡片组件，跟着 [区块插件练习](./plugin-system.md#练习一-修改并构建一个区块插件) 走完本地调试、构建和宿主装载。
- 想得到一个能在小程序工具中打开的产物，从 [UniApp 页面练习](./uni-app-integration.md#练习-让同一个页面先在-h5-出现-再构建小程序) 开始。
