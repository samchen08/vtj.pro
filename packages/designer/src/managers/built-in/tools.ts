import { getBlockImportPath } from '@vtj/core';
import type {
  PageFile,
  BlockFile,
  ApiSchema,
  Dependencie,
  EnvConfig,
  I18nMessage
} from '@vtj/core';
import { delay } from '@vtj/utils';
import { ConfigError } from '@vtj/renderer';
import { APP_LIFE_CYCLE } from '@vtj/uni';
import type { ToolConfig, ToolContext } from '../../framework';
import { getPreviewValidation } from './previewValidation';

const getSkills: ToolConfig = {
  name: 'getSkills',
  description: `获取技能文档, 调用示例：
\`\`\`json  
{
  "action": "getSkills",
  "parameters":["技能ID 1", "技能ID 2"]
}
\`\`\`
  `,
  parameters: [
    {
      name: 'id',
      type: 'string',
      description: '技能ID',
      required: true,
      rest: true
    }
  ],
  createHandler:
    ({ config }) =>
    async (...ids: string[]) => {
      if (config.getSkills) {
        return await config.getSkills(ids);
      }
      return '';
    }
};

const getMenus: ToolConfig = {
  name: 'getMenus',
  description: '获取当前项目的页面菜单树结构',
  parameters: [],
  createHandler:
    ({ project }) =>
    async () => {
      const pages = project.getPageTree() || [];
      return pages.map((page: any) => {
        const {
          id,
          name,
          title,
          layout,
          dir,
          icon,
          filePath,
          routePath,
          children
        } = page;
        return {
          id,
          name,
          title,
          layout,
          dir,
          icon,
          filePath,
          routePath,
          children
        };
      });
    }
};

/**
 * 获取项目页面列表
 */
const getPages: ToolConfig = {
  name: 'getPages',
  description: '获取当前项目的全部页面',
  parameters: [],
  createHandler:
    ({ project }) =>
    async () => {
      const pages = project.getPages() || [];
      return pages.map((page: any) => {
        const { id, name, title, layout, dir, icon, filePath, routePath } =
          page;
        return {
          id,
          name,
          title,
          layout,
          dir,
          icon,
          filePath,
          routePath
        };
      });
    }
};

/** 验证指定页面均直接挂载在目标父页面下。 */
const getPageTreeValidation: ToolConfig = {
  name: 'getPageTreeValidation',
  description: '验证子页面是否直接挂载在指定目录或布局页面下',
  parameters: [
    {
      name: 'parentId',
      type: 'string',
      description: '父页面 ID',
      required: true
    },
    {
      name: 'childIds',
      type: 'array',
      description: '需要验证的子页面 ID 列表',
      required: true,
      items: { type: 'string', required: true }
    }
  ],
  createHandler:
    ({ project }) =>
    async (parentId: string, childIds: string[]) => {
      const parent = project.getPage(parentId) as any;
      if (!parent) throw new Error(`父页面不存在: ${parentId}`);
      const actualIds = new Set(
        (parent.children || []).map((child: PageFile) => child.id)
      );
      const missing = childIds.filter((id) => !actualIds.has(id));
      if (missing.length) {
        throw new Error(`页面树验证失败，缺少子页面: ${missing.join(', ')}`);
      }
      return true;
    }
};

/**
 * 创建页面
 */
const createPage: ToolConfig = {
  name: 'createPage',
  description: `在当前项目新建页面。Web/H5 默认路由为 /page/加短横线小写页面名称，例如 UserList 对应 /page/user-list。菜单只链接真实业务页。有层级的页面，需先创建父级，例如如先创建目录或布局类型的页面。示例：
\`\`\`json      
{
  "action": "createPage",
  "parameters": [
    {
      "name": "Dashboard",
      "title": "仪表盘",
      "icon": "DataAnalysis"
    },
    "2gqoc7vp"
  ]
}
\`\`\`
    `,
  parameters: [
    {
      name: 'page',
      type: 'object',
      description: 'PageFile页面对象',
      required: true,
      properties: {
        name: {
          type: 'string',
          description: '页面名称,如：PageName',
          required: true
        },
        title: {
          type: 'string',
          description: '页面标题',
          required: true
        },
        icon: {
          type: 'string',
          description: '图标,可选ElementPlus图标或 @vtj/icons的图标名称',
          required: false
        },
        dir: {
          type: 'boolean',
          description: '是否目录,目录的子级可以包含目录或页面',
          required: false
        },
        layout: {
          type: 'boolean',
          description:
            '是否布局页面，布局页面的子级是子页面，需要以 RouterView 结合，UniApp平台不支持目录和布局类型',
          required: false
        }
      }
    },
    {
      name: 'parentId',
      type: 'string',
      description: '父页面ID（可选）',
      required: false
    }
  ],
  createHandler:
    ({ project, config }) =>
    async (page: PageFile, parentId?: string) => {
      if (typeof page !== 'object') {
        throw new Error(
          '调用 createPage 工具参数错误，第一个参数要求是 PageFile 对象'
        );
      }
      const platform = project.platform;
      if (platform === 'uniapp') {
        page.dir = false;
        page.layout = false;
      }
      // 容错处理
      const _parentId = parentId || (page as any).parentId;
      if (_parentId && !project.getPage(_parentId)) {
        throw new Error(`父页面不存在: ${_parentId}`);
      }
      const newPage = await project.createPage(
        Object.assign(
          {
            cache: false,
            dir: false,
            layout: false,
            hidden: false,
            icon: '',
            mask: false,
            meta: '',
            needLogin: false,
            pure: true,
            raw: false,
            style: null,
            page: 'page'
          },
          page
        ),
        _parentId
      );
      if (!newPage.dir) {
        project.active(newPage);
        await delay(config.activeDelayMs);
      }
      const { name, title, layout, dir, filePath, routePath } = page;
      return newPage
        ? {
            name,
            title,
            layout,
            dir,
            filePath,
            routePath,
            id: newPage.id
          }
        : null;
    }
};

/**
 * 更新页面信息
 */
const updatePage: ToolConfig = {
  name: 'updatePage',
  description: '更改页面文件元信息',
  parameters: [
    {
      name: 'page',
      type: 'object',
      description: 'PageFile页面对象',
      required: true,
      properties: {
        id: {
          type: 'string',
          description: '页面ID, 必须',
          required: true
        },
        name: {
          type: 'string',
          description: '页面名称,如：PageName',
          required: true
        },
        title: {
          type: 'string',
          description: '页面标题',
          required: true
        },
        icon: {
          type: 'string',
          description: '图标,可选ElementPlus图标或 @vtj/icons的图标名称',
          required: false
        }
      }
    }
  ],
  createHandler:
    ({ project, config }) =>
    async (page: PageFile) => {
      if (typeof page !== 'object') {
        throw new Error(
          '调用 updatePage 工具参数错误，第一个参数要求是 PageFile 对象'
        );
      }
      const newPage = project.updatePage(page);
      await delay(config.activeDelayMs);
      if (newPage) {
        const { name, title, layout, dir, id, filePath, routePath } = newPage;
        return { name, title, layout, dir, id, filePath, routePath };
      }
      throw new Error('页面不存在');
    }
};

const movePage: ToolConfig = {
  name: 'movePage',
  description: '更改页面层级，布局和目录类型的页面可以有子级页面',
  parameters: [
    {
      name: 'id',
      type: 'string',
      description: '需要更改的页面ID',
      required: true
    },
    {
      name: 'parentId',
      type: 'string',
      description: '更改到该页面ID的子级, 为null即移到根目录',
      required: false
    }
  ],
  createHandler:
    ({ project }) =>
    async (id: string, parentId: string) => {
      return project.movePageTo(id, parentId);
    }
};

/**
 * 删除页面
 */
const removePage: ToolConfig = {
  name: 'removePage',
  description:
    '删除页面或目录文件, 如删除目录或布局类型的页面，需先删除子级页面',
  parameters: [
    {
      name: 'id',
      type: 'string',
      description: '页面文件ID',
      required: true
    }
  ],
  createHandler:
    ({ project, config }) =>
    async (id: string) => {
      // 存在性校验：删除不存在的页面返回明确错误，避免"假成功"导致任务目标未达成
      if (!project.getPage(id)) {
        throw new Error(`页面不存在: ${id}，请先调用 getPages 获取真实页面 ID`);
      }
      project.removePage(id);

      await delay(config.activeDelayMs);
      return true;
    }
};

/**
 * 获取区块列表
 */
const getBlocks: ToolConfig = {
  name: 'getBlocks',
  description: '获取当前项目的全部区块组件',
  parameters: [],
  createHandler:
    ({ project }) =>
    async () => {
      const blocks = project.blocks || [];
      return blocks.map((block) => {
        const { id, name, title, category, filePath, fromType } = block;
        return {
          id,
          name,
          title,
          category,
          filePath,
          importPath:
            !fromType || fromType === 'Schema'
              ? getBlockImportPath(block)
              : undefined
        };
      });
    }
};

/**
 * 创建区块
 */
const createBlock: ToolConfig = {
  name: 'createBlock',
  description: '在当前项目新建区块组件',
  parameters: [
    {
      name: 'block',
      type: 'object',
      description: 'BlockFile区块组件对象',
      required: true,
      properties: {
        name: {
          type: 'string',
          description: '区块名称,如：BlockName',
          required: true
        },
        title: {
          type: 'string',
          description: '区块标题',
          required: true
        },
        category: {
          type: 'string',
          description: '区块分类/组',
          required: false
        }
      }
    }
  ],
  createHandler:
    ({ project, config }) =>
    async (block: BlockFile) => {
      if (typeof block !== 'object') {
        throw new Error(
          '调用 createBlock 工具参数错误，第一个参数要求是 BlockFile 对象'
        );
      }
      const newBlock = await project.createBlock(block);
      project.active(newBlock);
      await delay(config.activeDelayMs);
      const { name, title, category, filePath } = block;
      return newBlock
        ? {
            name,
            title,
            category,
            filePath,
            id: newBlock.id
          }
        : null;
    }
};

/**
 * 更新区块
 */
const updateBlock: ToolConfig = {
  name: 'updateBlock',
  description: '更改区块文件元信息',
  parameters: [
    {
      name: 'block',
      type: 'object',
      description: 'BlockFile区块组件对象',
      required: true,
      properties: {
        id: {
          type: 'string',
          description: '区块文件ID，必须',
          required: true
        },
        name: {
          type: 'string',
          description: '区块名称,如：BlockName',
          required: false
        },
        title: {
          type: 'string',
          description: '区块标题',
          required: false
        },
        category: {
          type: 'string',
          description: '区块分类/组',
          required: false
        }
      }
    }
  ],
  createHandler:
    ({ project, config }) =>
    async (block: BlockFile) => {
      const newBlock = project.updateBlock(block);
      await delay(config.activeDelayMs);
      if (newBlock) {
        const { name, title, id, category, filePath } = block;
        return {
          name,
          title,
          category,
          filePath,
          id
        };
      }
      throw new Error('区块文件不存在');
    }
};

/**
 * 删除区块
 */
const removeBlock: ToolConfig = {
  name: 'removeBlock',
  description: '删除区块文件',
  parameters: [
    {
      name: 'id',
      type: 'string',
      description: '区块文件ID',
      required: true
    }
  ],
  createHandler:
    ({ project, config }) =>
    async (id: string) => {
      // 存在性校验：删除不存在的区块返回明确错误，避免"假成功"导致任务目标未达成
      if (!project.getBlock(id)) {
        throw new Error(
          `区块不存在: ${id}，请先调用 getBlocks 获取真实区块 ID`
        );
      }
      project.removeBlock(id);

      await delay(config.activeDelayMs);
      return true;
    }
};

/**
 * 打开文件
 */
const active: ToolConfig = {
  name: 'active',
  description: '打开一个文件（页面或区块组件）',
  parameters: [
    {
      name: 'id',
      type: 'string',
      description: '文件(页面组件、区块组件)ID',
      required: true
    }
  ],
  createHandler:
    ({ project, config }) =>
    async (id: string) => {
      const file = project.getFile(id);
      if (!file) {
        throw new Error(`文件不存在: ${id}`);
      }
      project.active(file);
      await delay(config.activeDelayMs);
      return true;
    }
};

/**
 * 获取当前打开的文件信息
 */
const getCurrentFile: ToolConfig = {
  name: 'getCurrentFile',
  description: '获取当前打开的文件(页面、区块)元信息',
  parameters: [],
  createHandler:
    ({ project }) =>
    async () => {
      const file = project.currentFile;
      if (file) {
        const { name, title, id } = file;
        return {
          name,
          title,
          id
        };
      }
      throw new Error('当前没有打开的文件');
    }
};

async function readFileSource({ project, service }: ToolContext, id?: string) {
  if (!id || !project.getFile(id)) throw new Error('未找到项目文件');
  const projectDsl = project.toDsl();
  const dsl = await service.getFile(id, projectDsl);
  if (!dsl || dsl.id !== id) throw new Error('无法读取目标文件');
  const content = await service.genVueContent(projectDsl, {
    ...dsl,
    __VERSION__: 'version'
  });
  if (!content) throw new Error('无法查看文件内容，可能文件存在错误');
  return content;
}

const getFileContent: ToolConfig = {
  name: 'getFileContent',
  description: '按项目文件 ID 只读获取页面或区块的最新源码，不切换当前文件',
  parameters: [{ name: 'id', type: 'string', required: true }],
  createHandler: (ctx) => (id: string) => readFileSource(ctx, id)
};

const getCurrentFileContent: ToolConfig = {
  name: 'getCurrentFileContent',
  description: '获取当前打开的文件(页面、区块)内容源码',
  parameters: [],
  createHandler: (ctx) => () =>
    readFileSource(ctx, ctx.engine.current.value?.id)
};

const refresh: ToolConfig = {
  name: 'refresh',
  description:
    '刷新当前文件。true 仅表示等待期间未捕获运行时错误，不验证内容、业务数据、布局或交互',
  parameters: [],
  createHandler:
    ({ engine, config }) =>
    async () => {
      let error: any = null;
      const prevHandler = engine.provider.errorHandler;
      engine.provider.errorHandler = (e) => {
        // 保留最先定位到的配置错误，后续组件的连带错误不能覆盖根因。
        if (!(error instanceof ConfigError)) error = e;
      };
      try {
        engine.simulator.refresh();
        await delay(config.activeDelayMs);
        await delay(1000);
      } catch (cause) {
        if (!(error instanceof ConfigError)) throw cause;
      } finally {
        // 恢复原错误处理器，避免工具执行异常时吞掉设计器错误处理
        engine.provider.errorHandler = prevHandler;
      }
      if (error instanceof ConfigError) return error;
      const messages = error ? [error.info || '', error.stack || ''] : [];
      return error
        ? `运行时报错：\n${error.message}\n请检查代码并修复\n---\n${messages.join('\n')}`
        : true;
    }
};

/**
 * 设置API
 */
const setApi: ToolConfig = {
  name: 'setApi',
  description: `新增或更新项目接口API
  `,
  parameters: [
    {
      name: 'api',
      type: 'object',
      description: 'ApiSchema 对象',
      required: true,
      properties: {
        name: {
          type: 'string',
          description: '接口名称,如：apiName',
          required: true
        },
        label: {
          type: 'string',
          description: '接口描述说明'
        },
        url: {
          type: 'string',
          description: '接口请求url',
          required: true
        },
        method: {
          type: 'string',
          description:
            '接口请求方法, 可选值： get | post | put | delete | patch | jsonp'
        },
        category: {
          type: 'string',
          description: '接口分组名称,用于UI分类展示'
        },
        settings: {
          type: 'object',
          description: '请求设置配置',
          properties: {
            type: {
              type: 'string',
              description:
                '发送数据类型, 可选值：form(表单) | json(JSON) | data(文件/FormData), 默认 form',
              enum: ['form', 'json', 'data']
            },
            loading: {
              type: 'boolean',
              description: '请求时是否显示全局loading动画, 默认 true'
            },
            failMessage: {
              type: 'boolean',
              description: '请求失败时是否弹出错误提示, 默认 true'
            },
            validSuccess: {
              type: 'boolean',
              description:
                '是否校验响应是否成功(调用全局validate函数), 默认 false'
            },
            originResponse: {
              type: 'boolean',
              description: '是否返回原始Axios响应对象(而非data部分), 默认 true'
            },
            injectHeaders: {
              type: 'boolean',
              description: '是否注入请求拦截器中自定义的请求头, 默认 false'
            },
            proxy: {
              type: 'boolean',
              description: '是否开启请求代理, 默认 false'
            }
          }
        },
        headers: {
          type: 'object',
          description: '请求头配置, JSExpression 对象',
          properties: {
            type: {
              type: 'string',
              description: '固定值',
              enum: ['JSExpression']
            },
            value: {
              type: 'string',
              description:
                "JS表达式字符串, 如: \"({'Content-Type': 'application/json'})\""
            }
          }
        },
        mock: {
          type: 'boolean',
          description: '是否开启模拟数据, 默认 false'
        },
        mockTemplate: {
          type: 'object',
          description: '模拟数据模板函数, JSFunction 对象',
          properties: {
            type: {
              type: 'string',
              description: '固定值',
              enum: ['JSFunction']
            },
            value: {
              type: 'string',
              description:
                'JS函数代码字符串, 签名: (req) => template, req包含url/type/data/params/query属性'
            }
          }
        },
        jsonpOptions: {
          type: 'object',
          description: 'jsonp请求配置(仅method为jsonp时有效)',
          properties: {
            jsonpCallback: {
              type: 'string',
              description: '回调函数名'
            },
            jsonpCallbackFunction: {
              type: 'string',
              description: '回调函数'
            },
            timeout: {
              type: 'number',
              description: '超时时间(毫秒)'
            },
            crossorigin: {
              type: 'boolean',
              description: '是否跨域'
            }
          }
        }
      }
    }
  ],
  createHandler({ project, config }) {
    return async (api: ApiSchema) => {
      const result = project.setApi(api);
      await delay(config.activeDelayMs);
      return result;
    };
  }
};

/**
 * 获取项目可用API清单
 */
const getApis: ToolConfig = {
  name: 'getApis',
  description: '获取当前项目可用的APIs',
  parameters: [],
  createHandler({ project, config }) {
    return async () => {
      await delay(config.activeDelayMs);
      return project.apis;
    };
  }
};

/**
 * 批量新增或更新API
 */
const setApis: ToolConfig = {
  name: 'setApis',
  description: '批量新增或更新项目接口API',
  parameters: [
    {
      name: 'apis',
      type: 'array',
      description: 'ApiSchema 对象数组',
      required: true,
      items: {
        type: 'object',
        description: 'ApiSchema 对象',
        required: true,
        properties: {
          name: {
            type: 'string',
            description: '接口名称,如：apiName',
            required: true
          },
          label: {
            type: 'string',
            description: '接口描述说明'
          },
          url: {
            type: 'string',
            description: '接口请求url',
            required: true
          },
          method: {
            type: 'string',
            description:
              '接口请求方法, 可选值： get | post | put | delete | patch | jsonp'
          },
          category: {
            type: 'string',
            description: '接口分组名称,用于UI分类展示'
          },
          settings: {
            type: 'object',
            description: '请求设置配置',
            properties: {
              type: {
                type: 'string',
                description:
                  '发送数据类型, 可选值：form(表单) | json(JSON) | data(文件/FormData), 默认 form',
                enum: ['form', 'json', 'data']
              },
              loading: {
                type: 'boolean',
                description: '请求时是否显示全局loading动画, 默认 true'
              },
              failMessage: {
                type: 'boolean',
                description: '请求失败时是否弹出错误提示, 默认 true'
              },
              validSuccess: {
                type: 'boolean',
                description:
                  '是否校验响应是否成功(调用全局validate函数), 默认 false'
              },
              originResponse: {
                type: 'boolean',
                description:
                  '是否返回原始Axios响应对象(而非data部分), 默认 true'
              },
              injectHeaders: {
                type: 'boolean',
                description: '是否注入请求拦截器中自定义的请求头, 默认 false'
              },
              proxy: {
                type: 'boolean',
                description: '是否开启请求代理, 默认 false'
              }
            }
          },
          headers: {
            type: 'object',
            description: '请求头配置, JSExpression 对象',
            properties: {
              type: {
                type: 'string',
                description: '固定值',
                enum: ['JSExpression']
              },
              value: {
                type: 'string',
                description:
                  "JS表达式字符串, 如: \"({'Content-Type': 'application/json'})\""
              }
            }
          },
          mock: {
            type: 'boolean',
            description: '是否开启模拟数据, 默认 false'
          },
          mockTemplate: {
            type: 'object',
            description: '模拟数据模板函数, JSFunction 对象',
            properties: {
              type: {
                type: 'string',
                description: '固定值',
                enum: ['JSFunction']
              },
              value: {
                type: 'string',
                description:
                  'JS函数代码字符串, 签名: (req) => template, req包含url/type/data/params/query属性'
              }
            }
          },
          jsonpOptions: {
            type: 'object',
            description: 'jsonp请求配置(仅method为jsonp时有效)',
            properties: {
              jsonpCallback: {
                type: 'string',
                description: '回调函数名'
              },
              jsonpCallbackFunction: {
                type: 'string',
                description: '回调函数'
              },
              timeout: {
                type: 'number',
                description: '超时时间(毫秒)'
              },
              crossorigin: {
                type: 'boolean',
                description: '是否跨域'
              }
            }
          }
        }
      }
    }
  ],
  createHandler({ project, config }) {
    return async (apis: ApiSchema[]) => {
      if (!Array.isArray(apis)) {
        throw new Error('调用 setApis 工具参数错误，参数要求是 ApiSchema 数组');
      }
      const results = [];
      for (const api of apis) {
        results.push(project.setApi(api));
      }
      await delay(config.activeDelayMs);
      return results;
    };
  }
};

/**
 * 删除API
 */
const removeApi: ToolConfig = {
  name: 'removeApi',
  description: '删除API',
  parameters: [
    {
      name: 'name',
      type: 'string',
      description: 'API名称或ID',
      required: true
    }
  ],
  createHandler:
    ({ project, config }) =>
    async (name: string) => {
      // 存在性校验：按名称或 ID 匹配，删除不存在的 API 返回明确错误
      const exists = (project.apis || []).some(
        (n: ApiSchema) => n.name === name || n.id === name
      );
      if (!exists) {
        throw new Error(
          `API 不存在: ${name}，请先调用 getApis 获取真实 API 名称或 ID`
        );
      }
      project.removeApi(name);
      await delay(config.activeDelayMs);
      return true;
    }
};

/**
 * 批量删除API
 */
const removeApis: ToolConfig = {
  name: 'removeApis',
  description: '批量删除API',
  parameters: [
    {
      name: 'apis',
      type: 'array',
      description: 'API名称或ID数组',
      required: true,
      items: {
        type: 'string',
        description: 'API名称或ID'
      }
    }
  ],
  createHandler:
    ({ project, config }) =>
    async (apis: string[]) => {
      if (!Array.isArray(apis)) {
        throw new Error(
          '调用 removeApis 工具参数错误，参数要求是 name 字符串数组'
        );
      }
      // 存在性校验：先全量校验再删除，任一 API 不存在则整体失败，避免部分删除的"假成功"
      const missing = apis.filter(
        (name) =>
          !(project.apis || []).some(
            (n: ApiSchema) => n.name === name || n.id === name
          )
      );
      if (missing.length) {
        throw new Error(
          `以下 API 不存在: ${missing.join(', ')}，请先调用 getApis 获取真实 API 名称或 ID`
        );
      }
      for (const name of apis) {
        project.removeApi(name);
      }
      await delay(config.activeDelayMs);
      return true;
    }
};

/**
 * 获取项目依赖
 */
const getDeps: ToolConfig = {
  name: 'getDeps',
  description: '获取当前项目依赖包列表',
  parameters: [],
  createHandler:
    ({ project }) =>
    async () => {
      return project.dependencies || [];
    }
};

/**
 * 批量新增或更新依赖
 */
const setDeps: ToolConfig = {
  name: 'setDeps',
  description: '批量新增或更新项目依赖包，不会操作 official: true 的内置依赖',
  parameters: [
    {
      name: 'deps',
      type: 'array',
      description: 'Dependencie 依赖对象数组',
      required: true,
      items: {
        type: 'object',
        description: 'Dependencie 依赖对象',
        required: true,
        properties: {
          package: {
            type: 'string',
            description: '包名, 如：vue、element-plus',
            required: true
          },
          version: {
            type: 'string',
            description: '版本号, 如：latest、^3.4.0',
            required: true
          },
          library: {
            type: 'string',
            description: '库导出名称, 如：Vue、ElementPlus',
            required: true
          },
          urls: {
            type: 'array',
            description: '加载资源URL数组',
            required: true,
            items: {
              type: 'string',
              description: '资源URL, 如：@vtj/materials/deps/vue/index.umd.js'
            }
          },
          platform: {
            type: 'array',
            description:
              '支持平台, 可选值：web | h5 | uniapp, 不填则所有平台通用',
            items: {
              type: 'string',
              enum: ['web', 'h5', 'uniapp']
            }
          },
          required: {
            type: 'boolean',
            description: '是否必须依赖, 默认 false'
          },
          enabled: {
            type: 'boolean',
            description: '是否启用, 默认 true'
          },
          localeLibrary: {
            type: 'string',
            description: '语言包库导出名称'
          },
          assetsUrl: {
            type: 'string',
            description: '资产配置URL'
          },
          assetsLibrary: {
            type: 'string',
            description: '资产配置导出名称'
          },
          easycom: {
            type: 'object',
            description: 'UniApp easycom 自动导入配置',
            properties: {
              key: {
                type: 'string',
                description: '组件匹配规则, 如：^El[A-Z]',
                required: true
              },
              value: {
                type: 'string',
                description:
                  '组件路径, 如：element-plus/lib/components/\\$1/index',
                required: true
              }
            }
          }
        }
      }
    }
  ],
  createHandler:
    ({ project }) =>
    async (deps: Dependencie[]) => {
      if (!Array.isArray(deps)) {
        throw new Error(
          '调用 setDeps 工具参数错误，参数要求是 Dependencie 数组'
        );
      }
      const skipped: string[] = [];
      for (const dep of deps) {
        const existing = project.dependencies.find(
          (n: Dependencie) => n.package === dep.package
        );
        if (existing?.official) {
          skipped.push(dep.package);
          continue;
        }
        project.setDeps(dep);
      }
      if (skipped.length > 0) {
        return {
          success: true,
          skipped,
          message: `以下 official 依赖不可修改，已跳过：${skipped.join(', ')}`
        };
      }
      return true;
    }
};

/**
 * 批量删除依赖
 */
const removeDeps: ToolConfig = {
  name: 'removeDeps',
  description: '批量删除项目依赖包，不会删除 official: true 的内置依赖',
  parameters: [
    {
      name: 'packages',
      type: 'array',
      description: '依赖包名数组',
      required: true,
      items: {
        type: 'string',
        description: '依赖包名'
      }
    }
  ],
  createHandler:
    ({ project }) =>
    async (packages: string[]) => {
      if (!Array.isArray(packages)) {
        throw new Error(
          '调用 removeDeps 工具参数错误，参数要求是 package 字符串数组'
        );
      }
      const skipped: string[] = [];
      for (const pkg of packages) {
        const existing = project.dependencies.find(
          (n: Dependencie) => n.package === pkg
        );
        if (!existing) {
          continue;
        }
        if (existing.official) {
          skipped.push(pkg);
          continue;
        }
        project.removeDeps(existing);
      }
      if (skipped.length > 0) {
        return {
          success: true,
          skipped,
          message: `以下 official 依赖不可删除，已跳过：${skipped.join(', ')}`
        };
      }
      return true;
    }
};

/**
 * 设置应用主页
 */
const setHomepage: ToolConfig = {
  name: 'setHomepage',
  description:
    '将实际展示内容的页面 ID 设置为应用首页。布局包含 RouterView 时选择其下的默认子页面',
  parameters: [
    {
      name: 'id',
      type: 'string',
      description: '页面ID',
      required: true
    }
  ],
  createHandler:
    ({ project, config }) =>
    async (id: string) => {
      project.setHomepage(id);
      await delay(config.activeDelayMs);
      return true;
    }
};

/**
 * 设置全局样式
 */
const setGlobalCss: ToolConfig = {
  name: 'setGlobalCss',
  description: '设置应用的全局css代码',
  parameters: [
    {
      name: 'css',
      type: 'string',
      description: 'css代码',
      required: true
    }
  ],
  createHandler:
    ({ project, config }) =>
    async (css: string) => {
      const platform = project.platform;
      if (platform === 'uniapp') {
        project.setUniConfig('css', css as any);
      } else {
        project.setGloblas('css', css);
      }
      await delay(config.activeDelayMs);
      return true;
    }
};

/**
 * 获取应用全局css
 */
const getGlobalCss: ToolConfig = {
  name: 'getGlobalCss',
  description: '获取应用的全局css代码',
  parameters: [],
  createHandler:
    ({ project, config }) =>
    async () => {
      await delay(config.activeDelayMs);
      const platform = project.platform;
      if (platform === 'uniapp') {
        project.uniConfig.css || '';
      } else {
        return project.globals.css || '没有全局CSS';
      }
    }
};

/**
 * 设置应用全局状态
 */
const setGlobalStore: ToolConfig = {
  name: 'setGlobalStore',
  description:
    '设置全局 Pinia 状态，(app) => ({ state, getters, actions })，app 为 Vue 应用',
  parameters: [
    {
      name: 'store',
      type: 'string',
      description: `pinia store js代码, 代码样例：
\`\`\`javascript      
(app) => {
  return {
    state: () => {
      return {
        // 在这里定义状态
      }
    },
    getters: {
        // 在这里编写getter函数
    },
    actions: {
       // 在这里编写action函数
    }
  }
}
\`\`\`
store的代码是一个js函数，函数接收的app参数是 Vue的应用实例，函数返回一个标准 Pinia Store。
你可以调用 getSkills 工具或取 pinia 的用法
      `,
      required: true
    }
  ],
  createHandler:
    ({ project, config }) =>
    async (store: string) => {
      project.setGloblas('store', {
        type: 'JSFunction',
        value: store
      });
      await delay(config.activeDelayMs);
      return true;
    }
};

/**
 * 获取应用全局状态
 */
const getGlobalStore: ToolConfig = {
  name: 'getGlobalStore',
  description: '获取应用的全局状态(Pinia Store)',
  parameters: [],
  createHandler:
    ({ project, config }) =>
    async () => {
      await delay(config.activeDelayMs);
      return project.globals.store?.value || '当前没有配置全局状态';
    }
};

/**
 * 配置权限控制插件
 */
const setGlobalAccess: ToolConfig = {
  name: 'setGlobalAccess',
  description:
    '启用应用级登录与权限校验，(app) => AccessOptions。仅在明确要求登录时使用，须先创建登录页并实现 $access.login 和跳转。无登录需求的 Mock 演示不要调用',
  parameters: [
    {
      name: 'access',
      type: 'string',
      description:
        'app 为 Vue 应用。例如 (app) => ({ auth: "#/page/login", authKey: "Authorization" })，须使用项目实际登录地址，不能放宽既有权限',
      required: true
    }
  ],
  createHandler:
    ({ project, config }) =>
    async (access: string) => {
      project.setGloblas('access', {
        type: 'JSFunction',
        value: access
      });
      await delay(config.activeDelayMs);
      return true;
    }
};

/**
 * 查看权限配置
 */
const getGlobalAccess: ToolConfig = {
  name: 'getGlobalAccess',
  description: '查看权限控制插件配置项',
  parameters: [],
  createHandler:
    ({ project, config }) =>
    async () => {
      await delay(config.activeDelayMs);
      return project.globals.access?.value || '当前没有配置权限控制插件';
    }
};

/**
 * 查看全局请求配置
 */
const getGlobalAxios: ToolConfig = {
  name: 'getGlobalAxios',
  description: '查看Axios请求工具配置项',
  parameters: [],
  createHandler:
    ({ project, config }) =>
    async () => {
      await delay(config.activeDelayMs);
      return project.globals.axios?.value || '当前没有配置请求工具';
    }
};

/**
 * 配置全局请求
 */
const setGlobalAxios: ToolConfig = {
  name: 'setGlobalAxios',
  description:
    '设置请求默认配置，(app) => IRequestOptions，app 为 Vue 应用，必须同步返回配置对象，禁止写入 app.defaults',
  parameters: [
    {
      name: 'axios',
      type: 'string',
      description:
        '例如 (app) => ({ timeout: 10000, settings: { originResponse: true } })。模拟数据无需外部 baseURL',
      required: true
    }
  ],
  createHandler:
    ({ project, config }) =>
    async (axios: string) => {
      project.setGloblas('axios', {
        type: 'JSFunction',
        value: axios
      });
      await delay(config.activeDelayMs);
      return true;
    }
};

/**
 * 设置请求拦截器
 */
const setGlobalRequestInterceptor: ToolConfig = {
  name: 'setGlobalRequestInterceptor',
  description: '设置请求拦截器，(req, app) => req，返回请求配置',
  parameters: [
    {
      name: 'request',
      type: 'string',
      description:
        '例如 (req, app) => { req.headers["X-Lang"] = "zh-CN"; return req }，app 为 Vue 应用',
      required: true
    }
  ],
  createHandler:
    ({ project, config }) =>
    async (request: string) => {
      project.setGloblas('request', {
        type: 'JSFunction',
        value: request
      });
      await delay(config.activeDelayMs);
      return true;
    }
};

/**
 * 查看请求拦截器
 */
const getGlobalRequestInterceptor: ToolConfig = {
  name: 'getGlobalRequestInterceptor',
  description: '查看全局Axios全局请求拦截器',
  parameters: [],
  createHandler:
    ({ project, config }) =>
    async () => {
      await delay(config.activeDelayMs);
      return project.globals.request?.value || '当前没有配置请求拦截器';
    }
};

/**
 * 设置响应拦截器
 */
const setGlobalResponseInterceptor: ToolConfig = {
  name: 'setGlobalResponseInterceptor',
  description: '设置响应拦截器，(res, app) => res，返回完整响应',
  parameters: [
    {
      name: 'response',
      type: 'string',
      description:
        '例如 (res, app) => { if (res.status === 401) console.warn("未登录"); return res }，只传一个函数',
      required: true
    }
  ],
  createHandler:
    ({ project, config }) =>
    async (response: string) => {
      project.setGloblas('response', {
        type: 'JSFunction',
        value: response
      });
      await delay(config.activeDelayMs);
      return true;
    }
};

/**
 * 查看响应拦截器
 */
const getGlobalResponseInterceptor: ToolConfig = {
  name: 'getGlobalResponseInterceptor',
  description: '查看全局Axios全局响应拦截器',
  parameters: [],
  createHandler:
    ({ project, config }) =>
    async () => {
      await delay(config.activeDelayMs);
      return project.globals.response?.value || '当前没有配置响应拦截器';
    }
};

/**
 * 查看路由前置守卫
 */
const getGlobalBeforeEach: ToolConfig = {
  name: 'getGlobalBeforeEach',
  description: '查看全局前置路由守卫',
  parameters: [],
  createHandler:
    ({ project, config }) =>
    async () => {
      await delay(config.activeDelayMs);
      return project.globals.beforeEach?.value || '当前没有全局前置路由守卫';
    }
};

/**
 * 查看路由后置守卫
 */
const getGlobalAfterEach: ToolConfig = {
  name: 'getGlobalAfterEach',
  description: '查看全局后置路由守卫',
  parameters: [],
  createHandler:
    ({ project, config }) =>
    async () => {
      await delay(config.activeDelayMs);
      return project.globals.afterEach?.value || '当前没有全局后置路由守卫';
    }
};

/**
 * 设置路由后置守卫
 */
const setGlobalBeforeEach: ToolConfig = {
  name: 'setGlobalBeforeEach',
  description:
    '设置前置路由守卫，(to, from, next, app) => void，每个分支调用一次 next',
  parameters: [
    {
      name: 'value',
      type: 'string',
      description: '例如 (to, from, next, app) => { next() }，app 为 Vue 应用',
      required: true
    }
  ],
  createHandler:
    ({ project, config }) =>
    async (value: string) => {
      project.setGloblas('beforeEach', {
        type: 'JSFunction',
        value: value
      });
      await delay(config.activeDelayMs);
      return true;
    }
};

/**
 * 设置路由后置守卫
 */
const setGlobalAfterEach: ToolConfig = {
  name: 'setGlobalAfterEach',
  description: '设置后置路由守卫，(to, from, failure, app) => void，无需返回值',
  parameters: [
    {
      name: 'value',
      type: 'string',
      description:
        '例如 (to, from, failure, app) => { if (failure) console.warn(failure) }，没有 next',
      required: true
    }
  ],
  createHandler:
    ({ project, config }) =>
    async (value: string) => {
      project.setGloblas('afterEach', {
        type: 'JSFunction',
        value: value
      });
      await delay(config.activeDelayMs);
      return true;
    }
};

const getSelectedPath: ToolConfig = {
  name: 'getNodeSelected',
  description:
    '获取当前页面选中的节点路径，用于定位当前选中的页面元素，路径最后一个是选中的元素名称',
  parameters: [],
  createHandler:
    ({ engine }) =>
    async () => {
      const designer = engine.simulator.designer.value;
      if (!designer) return null;
      const { path, indexes = [] } = designer.selected.value || {};
      if (!path) return null;
      return path
        .map((n, i) => {
          return `${n.name}[${indexes[i]}]`;
        })
        .reverse()
        .join('>');
    }
};

const getEnv: ToolConfig = {
  name: 'getEnv',
  description: '获取环境变量列表',
  parameters: [],
  createHandler:
    ({ project }) =>
    async () => {
      return project.env || [];
    }
};

const createEnv: ToolConfig = {
  name: 'createEnv',
  description: '新增环境变量',
  parameters: [
    {
      name: 'page',
      type: 'object',
      description: 'PageFile页面对象',
      required: true,
      properties: {
        name: {
          type: 'string',
          description: '变量名称, 如：BASE_URL',
          required: true
        },
        development: {
          type: 'string',
          description: '在开发环境中的值',
          required: true
        },
        production: {
          type: 'string',
          description: '在生产环境中的值',
          required: true
        }
      }
    }
  ],
  createHandler:
    ({ project }) =>
    async (config: EnvConfig) => {
      const env = [...project.env, config];
      project.setEnv(env);
      return true;
    }
};

const removeEnv: ToolConfig = {
  name: 'removeEnv',
  description: '删除环境变量',
  parameters: [
    {
      name: 'name',
      type: 'string',
      description: '环境变量名',
      required: true
    }
  ],
  createHandler:
    ({ project }) =>
    async (name: string) => {
      // 存在性校验：删除不存在的环境变量返回明确错误，避免"假成功"
      if (!(project.env || []).some((n: EnvConfig) => n.name === name)) {
        throw new Error(`环境变量不存在: ${name}`);
      }
      const env = (project.env || []).filter((n) => n.name !== name);
      project.setEnv(env);
      return true;
    }
};

const getI18nMessage: ToolConfig = {
  name: 'getI18nMessage',
  description: '获取 vue-i18n 的 message 中英对照词条',
  parameters: [],
  createHandler:
    ({ project }) =>
    async () => {
      return project.i18n.messages || [];
    }
};

const createI18nMessage: ToolConfig = {
  name: 'createI18nMessage',
  description: '新增 vue-i18n 的 message 中英对照词条，支持批量创建',
  parameters: [
    {
      name: 'messages',
      type: 'array',
      description: 'message词条数组',
      required: true,
      items: {
        type: 'object',
        description: 'message词条',
        required: true,
        properties: {
          key: {
            type: 'string',
            description: '词条Key',
            required: true
          },
          'zh-CN': {
            type: 'string',
            description: '中文内容',
            required: true
          },
          en: {
            type: 'string',
            description: '英文内容',
            required: true
          }
        }
      }
    }
  ],
  createHandler:
    ({ project }) =>
    async (messages: I18nMessage[]) => {
      if (!Array.isArray(messages)) {
        throw new Error(
          '调用 createI18nMessage 工具参数错误，参数要求是 I18nMessage 数组'
        );
      }
      for (const message of messages) {
        project.i18n.messages?.push(message);
      }
      project.setI18n(project.i18n);
      return true;
    }
};

const removeI18nMessage: ToolConfig = {
  name: 'removeI18nMessage',
  description: '删除 vue-i18n 的 message 词条，支持批量删除',
  parameters: [
    {
      name: 'keys',
      type: 'array',
      description: '词条标识key数组',
      required: true,
      items: {
        type: 'string',
        description: '词条标识key'
      }
    }
  ],
  createHandler:
    ({ project }) =>
    async (keys: string[]) => {
      if (!Array.isArray(keys)) {
        throw new Error(
          '调用 removeI18nMessage 工具参数错误，参数要求是 key 字符串数组'
        );
      }
      // 存在性校验：先全量校验再删除，任一词条不存在则整体失败，避免部分删除的"假成功"
      const missing = keys.filter(
        (key) => !(project.i18n.messages || []).some((n) => n.key === key)
      );
      if (missing.length) {
        throw new Error(`以下词条不存在: ${missing.join(', ')}`);
      }
      project.i18n.messages = project.i18n.messages?.filter(
        (n) => !keys.includes(n.key)
      );
      project.setI18n(project.i18n);
      return true;
    }
};

const setUniConfig: ToolConfig = {
  name: 'setUniConfig',
  description:
    '设置uniapp全局配置，包括pages.json，manifest.json 应用配置，全局css，App.vue 应用生命周期等',
  parameters: [
    {
      name: 'key',
      type: 'string',
      enum: ['manifestJson', 'pagesJson', 'css', 'enhance', ...APP_LIFE_CYCLE],
      description: '配置类型名称, 名称只能从枚举值中取',
      required: true
    },
    {
      name: 'value',
      type: 'string',
      description: `配置内容`,

      required: true
    }
  ],
  createHandler:
    ({ project }) =>
    async (key: any, value: any) => {
      if (key === 'css') {
        project.setUniConfig(key, value || undefined);
      } else if (['manifestJson', 'pagesJson'].includes(key)) {
        if (value) {
          project.setUniConfig(key, value ? JSON.parse(value) : undefined);
        }
      } else {
        project.setUniConfig(
          key,
          value ? ({ type: 'JSFunction', value } as any) : undefined
        );
      }

      return true;
    }
};

const getUniConfig: ToolConfig = {
  name: 'getUniConfig',
  description:
    '获取uniapp全局配置，包括pages.json，manifest.json 应用配置，全局css，App.vue 应用生命周期等',
  parameters: [
    {
      name: 'key',
      type: 'string',
      enum: ['manifestJson', 'pagesJson', 'css', ...APP_LIFE_CYCLE],
      description: '配置类型名称, 名称只能从枚举值中取',
      required: true
    }
  ],
  createHandler:
    ({ project }) =>
    async (key: any) => {
      const uniConfig: Record<string, any> = project.uniConfig || {};
      if (key === 'css') {
        return uniConfig.css || '';
      } else if (['manifestJson', 'pagesJson'].includes(key)) {
        const value = uniConfig[key];
        return value ? JSON.stringify(value, null, 2) : null;
      } else {
        return uniConfig[key]?.value;
      }
    }
};
/**
 * 工具风险等级声明
 * 未声明的读取类工具（get 开头或 refresh）默认免审批，其余写操作默认按 write 处理
 */
const TOOL_RISKS: Record<string, 'write' | 'destructive'> = {
  createPage: 'write',
  updatePage: 'write',
  movePage: 'write',
  removePage: 'destructive',
  createBlock: 'write',
  updateBlock: 'write',
  removeBlock: 'destructive',
  active: 'write',
  setApi: 'write',
  setApis: 'write',
  removeApi: 'destructive',
  removeApis: 'destructive',
  setDeps: 'write',
  removeDeps: 'destructive',
  setHomepage: 'write',
  setGlobalCss: 'write',
  setGlobalStore: 'write',
  setGlobalAccess: 'write',
  setGlobalAxios: 'write',
  setGlobalRequestInterceptor: 'write',
  setGlobalResponseInterceptor: 'write',
  setGlobalBeforeEach: 'write',
  setGlobalAfterEach: 'write',
  createEnv: 'write',
  removeEnv: 'destructive',
  createI18nMessage: 'write',
  removeI18nMessage: 'destructive',
  setUniConfig: 'write'
};

export const TOOL_CONFIGS: ToolConfig[] = [
  getSkills,
  getMenus,
  getPages,
  getPageTreeValidation,
  getBlocks,
  createPage,
  updatePage,
  movePage,
  removePage,
  createBlock,
  updateBlock,
  removeBlock,
  active,
  getCurrentFile,
  getCurrentFileContent,
  getFileContent,
  getPreviewValidation,
  refresh,
  setApi,
  getApis,
  setApis,
  removeApi,
  removeApis,
  getDeps,
  setDeps,
  removeDeps,
  setHomepage,
  setGlobalCss,
  getGlobalCss,
  setGlobalStore,
  getGlobalStore,
  setGlobalAccess,
  getGlobalAccess,
  getGlobalAxios,
  setGlobalAxios,
  setGlobalRequestInterceptor,
  getGlobalRequestInterceptor,
  getGlobalResponseInterceptor,
  setGlobalResponseInterceptor,
  getGlobalBeforeEach,
  getGlobalAfterEach,
  setGlobalBeforeEach,
  setGlobalAfterEach,
  getSelectedPath,
  getEnv,
  createEnv,
  removeEnv,
  getI18nMessage,
  createI18nMessage,
  removeI18nMessage,
  setUniConfig,
  getUniConfig
].map((tool) =>
  TOOL_RISKS[tool.name] ? { ...tool, risk: TOOL_RISKS[tool.name] } : tool
);
