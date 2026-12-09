export default [
  {
    text: 'VTJ 使用与技术手册',
    base: '/wiki',
    items: [
      { text: '手册首页', link: '/' },
      {
        text: '设计器操作手册',
        link: '/designer/',
        collapsed: false,
        items: [
          { text: '从空白项目认识工作区', link: '/designer/workspace' },
          { text: '组织成员后台的页面与路由', link: '/designer/pages-and-layout' },
          { text: '用物料搭建列表并适配窄屏', link: '/designer/materials-and-styles' },
          { text: '用状态、指令和事件做成员筛选', link: '/designer/state-and-events' },
          { text: '把 API 与页面数据源接进列表', link: '/designer/api-and-data-sources' },
          { text: '把成员表单做成可复用区块', link: '/designer/blocks-templates-and-deps' },
          {
            text: '配置全局状态、语言和环境',
            link: '/designer/application-settings-and-env'
          },
          {
            text: '调试、恢复历史并交付',
            link: '/designer/debug-history-and-release'
          },
          {
            text: '四种环境的功能入口',
            link: '/designer/platform-entry-matrix'
          },
          {
            text: 'H5 与 UniApp 成员管理',
            link: '/designer/mobile-member-management'
          }
        ]
      },
      {
        text: '入门与实战',
        link: '/started/choose-a-workflow',
        collapsed: false,
        items: [
          { text: '认识 VTJ 与选型', link: '/started/choose-a-workflow' },
          { text: '创建第一个页面', link: '/started/' },
          { text: '脚手架与项目文件', link: '/started/project-setup-and-scaffolding' },
          { text: '做一个会加载数据的页面', link: '/started/data-page' },
          { text: '成员管理实战', link: '/started/member-management' },
          { text: '多页面后台实战', link: '/started/member-admin' },
          { text: 'OpenAPI 导入与接口变更', link: '/started/api-import-and-environments' },
          { text: '复用页面与区块', link: '/started/reusable-blocks' }
        ]
      },
      {
        text: '技术原理',
        link: '/core/',
        collapsed: true,
        items: [
          { text: '核心架构', link: '/core/' },
          { text: '项目、区块与节点', link: '/core/project-and-block-models' },
          { text: '引擎、Provider 与服务', link: '/core/engine-provider-and-service' },
          { text: '设计器：画布与模型', link: '/package/designer-and-renderer' },
          { text: '渲染器：实例、节点与加载模式', link: '/core/rendering-modes' },
          { text: '数据、状态与事件', link: '/core/data-and-events' },
          { text: '解析与出码往返实战', link: '/core/code-generation-and-parsing-pipeline' },
          { text: '解析器：Vue 导入 DSL', link: '/core/vue-parser' },
          { text: '代码生成器：DSL 与 Vue 发布', link: '/core/vue-code-generator' },
          { text: '文件、保存与发布', link: '/core/workspace-files' }
        ]
      },
      {
        text: '工程与平台',
        link: '/package/platform-implementations',
        collapsed: true,
        items: [
          { text: '集成到 Vue 项目', link: '/started/integration-guide' },
          { text: '平台选择与运行时', link: '/package/platform-implementations' },
          { text: 'CLI 和构建系统', link: '/dev/cli-and-build-system' },
          { text: 'UniApp 集成', link: '/dev/uni-app-integration' },
          { text: '发布、构建与部署', link: '/dev/deployment' },
          { text: 'VTJ.PRO 协作与版本管理', link: '/dev/cloud-versions' },
          { text: '用 HTTP 文件服务加载 DSL', link: '/dev/remote-file-service' },
          { text: '应用服务与权限', link: '/package/application-services' }
        ]
      },
      {
        text: '组件与扩展',
        link: '/dev/',
        collapsed: true,
        items: [
          { text: '选择扩展方式', link: '/dev/' },
          { text: 'UI 组件库', link: '/package/ui-component-library' },
          { text: '图表与可视化', link: '/package/charts-and-visualization' },
          { text: '物料制作', link: '/dev/material-authoring' },
          { text: '区块插件与设计器扩展', link: '/dev/plugin-system' }
        ]
      },
      {
        text: 'AI 协作',
        link: '/ai/setup-and-models',
        collapsed: true,
        items: [
          { text: '启用智能体与选择模型', link: '/ai/setup-and-models' },
          { text: '跟着一次任务使用智能体', link: '/ai/working-with-agent' },
          { text: 'AI 成员管理实战', link: '/ai/member-management-with-agent' },
          { text: '图片与设计稿元数据', link: '/ai/image-and-design-metadata' },
          { text: '智能体架构', link: '/ai/' },
          { text: '上下文、技能与项目记忆', link: '/ai/context-and-memory' },
          { text: '宿主接入与自定义工具', link: '/ai/host-integration' },
          { text: '排障、恢复与评测', link: '/ai/operations-and-eval' }
        ]
      },
      {
        text: '参考与排错',
        link: '/reference/troubleshooting',
        collapsed: true,
        items: [
          { text: '故障排查', link: '/reference/troubleshooting' },
          { text: '术语与入口', link: '/reference/glossary' },
          { text: '包与工作区', link: '/package/' }
        ]
      }
    ]
  },
  {
    text: '专栏',
    items: [
      {
        text: '入门指南',
        link: 'https://juejin.cn/column/7615379311379283995'
      },
      {
        text: '深入探究',
        link: 'https://juejin.cn/column/7615538630096764962'
      },
      {
        text: '平台揭秘',
        link: 'https://juejin.cn/column/7618920576732921882'
      }
    ]
  }
];
