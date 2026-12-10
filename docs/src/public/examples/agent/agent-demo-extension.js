(() => {
  const directory = new URL('.', document.currentScript.src);
  const userId = 'wiki-local';
  const ok = (data) => ({ code: 0, success: true, data });
  const action = '重置查询';

  async function buildMemberSource() {
    const response = await fetch(new URL('MemberManagement.vue', directory));
    if (!response.ok) throw new Error('缺少示例 MemberManagement.vue');
    const source = (await response.text()).replaceAll('\r\n', '\n');
    const form = '          查询\n        </button>';
    const method = '  function previousPage() {';
    if (!source.includes(form) || !source.includes(method)) {
      throw new Error('请使用成员管理教程提供的原始 Vue 文件');
    }
    return source
      .replace(
        form,
        `${form}
        <button type="button" :disabled="busy" @click="resetSearch">
          ${action}
        </button>`
      )
      .replace(
        method,
        `  function resetSearch() {
    keyword.value = '';
    return search();
  }

${method}`
      );
  }

  globalThis.VtjAgentDemo = () => {
    const { Access } = globalThis.__VTJ_PRO__;
    const access = new Access({ storageKey: 'vtj-wiki-agent-demo' });
    access.login({
      id: userId,
      name: 'Wiki 本地演练',
      token: userId,
      permissions: {}
    });
    const topics = new Map();
    const chats = new Map();
    let nextId = 0;

    const addChat = (body) => {
      const chat = {
        ...body,
        id: `demo-chat-${++nextId}`,
        agentRole: body.agent,
        userContent: body.prompt,
        status: 'Created',
        createdAt: new Date().toISOString()
      };
      chats.set(chat.id, chat);
      return chat;
    };

    const completion = async (topic, chat) => {
      if (chat.agentRole === 'architect') {
        const canWrite =
          topic.fileName === 'MemberManagement' && chat.prompt.includes(action);
        return JSON.stringify(
          canWrite
            ? {
                intent: '只在当前成员管理页增加重置查询',
                safety: 'write',
                steps: [
                  {
                    id: 'reset',
                    type: 'vue_code',
                    description:
                      '增加重置查询按钮，保留分页、成员表单和权限判断'
                  }
                ]
              }
            : {
                intent: '说明可回放的任务',
                safety: 'readonly',
                steps: [],
                answer:
                  '查询成员使用 GET /members-demo/members，参数为 keyword、page、pageSize。本地演练还可在 MemberManagement 页面回放“重置查询”。'
              }
        );
      }
      if (chat.stepId === 'summary') {
        return '本地回放已完成。请按本轮任务检查页面或工具结果。';
      }
      return '```vue\n' + (await buildMemberSource()) + '\n```';
    };

    return {
      access,
      report: false,
      checkVersion: false,
      remote: location.origin,
      openApi: {
        isLogined: async () => true,
        getDictOptions: async () => [{ label: '本地模拟', value: 'wiki-mock' }],
        getSettings: async () => undefined,
        getHotTopics: async () => ok([]),
        getSkills: async () => ok(''),
        recognitionFile: async (file) => {
          if (!file.type.startsWith('image/')) JSON.parse(await file.text());
          return ok({
            originalName: file.name,
            fileName: file.name,
            title: '成员管理练习参考',
            content:
              '参考图包含标题、查询栏、成员表格和分页。本段描述来自固定回放。'
          });
        },
        postTopic: async (body) => {
          const current = JSON.parse(body.dsl);
          const topic = {
            id: `demo-topic-${++nextId}`,
            userId,
            title: body.prompt.slice(0, 36),
            fileName: current.name,
            model: body.model
          };
          topics.set(topic.id, topic);
          const chat = addChat({ ...body, topicId: topic.id });
          return ok({ topic, chat });
        },
        postChat: async (body) => ok(addChat(body)),
        saveChat: async (body) => {
          Object.assign(chats.get(body.id) || {}, body);
          return ok(true);
        },
        updateTopic: async (body) => {
          Object.assign(topics.get(body.id || body.topicId) || {}, body);
          return ok(true);
        },
        saveTrace: async () => ok(true),
        getTopics: async () => ok([...topics.values()].reverse()),
        getChats: async (topicId) =>
          ok([...chats.values()].filter((chat) => chat.topicId === topicId)),
        removeTopic: async (topicId) => {
          for (const [id, chat] of chats) {
            if (chat.topicId === topicId) chats.delete(id);
          }
          return ok(topics.delete(topicId));
        },
        cancelChat: async (chat) => ok(chat),
        async chatCompletions(topicId, chatId, onChunk, onError) {
          const topic = topics.get(topicId);
          const chat = chats.get(chatId);
          let stopped = false;
          let timer;
          const stop = () => {
            stopped = true;
            clearTimeout(timer);
          };
          try {
            if (!topic || !chat || chat.topicId !== topicId) {
              throw new Error('找不到对应的演练话题或消息');
            }
            const text = await completion(topic, chat);
            let offset = 0;
            const sendNext = () => {
              if (stopped) return;
              if (offset >= text.length) {
                onChunk?.(null, true);
                return;
              }
              onChunk?.({
                id: chatId,
                model: 'wiki-mock',
                object: 'chat.completion.chunk',
                created: Math.floor(Date.now() / 1000),
                choices: [
                  {
                    index: 0,
                    delta: { content: text.slice(offset, offset + 850) }
                  }
                ]
              });
              offset += 850;
              timer = setTimeout(sendNext, 25);
            };
            timer = setTimeout(sendNext, 25);
          } catch (error) {
            onError?.(error, false);
          }
          return stop;
        }
      }
    };
  };
})();
