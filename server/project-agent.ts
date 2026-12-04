import {
  applyFiles,
  buildProject,
  safePath,
  starterFiles,
  stripBackend,
  type Files,
} from './project-engine';
import { findPhotos, FONT_CATALOG, installAsset, managedAssetPath } from './assets';
import { installBackend, backendConfig, managedBackendPath } from './fullstack-template';
import type { Proposal } from './requirements';
import type { ModelEnv } from './generator';
export type AgentEvent = {
  tool: string;
  status: 'running' | 'done' | 'error';
  message: string;
  path?: string;
  at: number;
};
const tools = [
  {
    type: 'function',
    function: {
      name: 'configure_backend',
      description:
        '在已确认Worker+D1方案内配置真实注册登录与商品订单后端。不允许付费支付或任意服务端代码。priceCents为整数分、stock为初始库存。会生成真实服务端源码和SQL迁移。',
      parameters: {
        type: 'object',
        properties: {
          currency: { type: 'string', enum: ['CNY', 'USD'] },
          products: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                id: { type: 'string' },
                name: { type: 'string' },
                description: { type: 'string' },
                priceCents: { type: 'integer' },
                stock: { type: 'integer' },
              },
              required: ['id', 'name', 'priceCents', 'stock'],
            },
          },
        },
        required: ['currency', 'products'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'search_assets',
      description: '搜索经过授权核对、无需付费的图片与字体目录。不接入付费素材。',
      parameters: {
        type: 'object',
        properties: { query: { type: 'string' } },
        required: ['query'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'install_asset',
      description:
        '从免费素材白名单下载到工程并保存来源及许可。image返回可import的TS模块；font返回必须导入的CSS；中文字形子集用text。',
      parameters: {
        type: 'object',
        properties: {
          kind: { type: 'string', enum: ['image', 'font'] },
          id: { type: 'string' },
          text: {
            type: 'string',
            description: '字体需要覆盖的标题文字，最多160字符；英文可传字母和数字',
          },
        },
        required: ['kind', 'id'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'list_files',
      description: '列出当前工程的文件路径。',
      parameters: { type: 'object', properties: {}, required: [] },
    },
  },
  {
    type: 'function',
    function: {
      name: 'read_files',
      description: '读取工程文件内容。',
      parameters: {
        type: 'object',
        properties: { paths: { type: 'array', items: { type: 'string' }, maxItems: 12 } },
        required: ['paths'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'write_files',
      description: '创建或更新真实源码文件。一次可写多个完整文件。',
      parameters: {
        type: 'object',
        properties: {
          files: {
            type: 'array',
            items: {
              type: 'object',
              properties: { path: { type: 'string' }, content: { type: 'string' } },
              required: ['path', 'content'],
            },
            maxItems: 30,
          },
        },
        required: ['files'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'delete_file',
      description: '删除不再使用的源码文件。',
      parameters: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'] },
    },
  },
  {
    type: 'function',
    function: {
      name: 'build_project',
      description: '编译和打包当前工程，返回真实构建错误。交付前必须成功构建。',
      parameters: { type: 'object', properties: {}, required: [] },
    },
  },
];
async function turn(env: ModelEnv, messages: any[]) {
  const r = await fetch('https://api.deepseek.com/chat/completions', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      Authorization: `Bearer ${env.DEEPSEEK_API_KEY}`,
    },
    body: JSON.stringify({
      model: env.DEEPSEEK_MODEL || 'deepseek-flash',
      messages,
      tools,
      max_tokens: 16000,
      stream: false,
      thinking: { type: 'disabled' },
    }),
    signal: AbortSignal.timeout(180000),
  });
  if (!r.ok) {
    throw Error(
      `DeepSeek 请求失败（${r.status}）${r.status === 402 ? '：余额不足' : r.status === 429 ? '：请稍后重试' : ''}`
    );
  }
  const data = (await r.json()) as any;
  if (data.choices?.[0]?.finish_reason === 'length') {
    throw Error('模型输出超出长度限制，请简化需求再试');
  }
  const message = data.choices?.[0]?.message;
  if (!message) {
    throw Error('模型未返回有效响应');
  }
  return message;
}
export async function runProjectAgent(
  env: ModelEnv,
  prompt: string,
  plan: string,
  previous: Files | null,
  runtime: string,
  emit: (event: AgentEvent) => Promise<void>,
  legacyHtml = '',
  contract?: Proposal,
  visualRepair = false
) {
  let files = previous ? { ...previous } : starterFiles();
  if (visualRepair && (contract?.stack === 'worker-d1') !== !!backendConfig(files)) {
    throw Error('视觉修订不能改变前后端范围');
  }
  if (!visualRepair && contract?.stack === 'frontend' && backendConfig(files)) {
    files = stripBackend(files);
  }
  files['DESIGN-BRIEF.md'] = plan;
  if (contract) {
    files['PROJECT-PLAN.md'] = '# Confirmed project plan\n\n' + JSON.stringify(contract, null, 2);
  }
  if (!visualRepair && contract?.stack === 'worker-d1' && !backendConfig(files)) {
    files = installBackend(files, { enabled: true, currency: 'CNY', products: [] });
  }
  const events: AgentEvent[] = [];
  let output: ReturnType<typeof buildProject> | null = null,
    writes = 0;
  const event = async (
    tool: string,
    status: AgentEvent['status'],
    message: string,
    path?: string
  ) => {
    const e = { tool, status, message, path, at: Date.now() };
    events.push(e);
    await emit(e);
  };
  await event(
    'initialize',
    'done',
    previous
      ? '已载入现有工程，保留未修改文件'
      : `已初始化 React / TypeScript / Vite 工程（${Object.keys(files).length} 个文件）`
  );
  const system = `你是能操作工程工具的软件开发智能体。你必须通过工具完成真正的多文件React/TypeScript工程，不要输出HTML单文件或仅在文字中展示代码。\n当前项目已初始化标准Vite工程。入口src/main.tsx，根组件src/App.tsx，全局样式src/index.css，存储工具src/lib/storage.ts已提供load/save。先查看文件；按功能创建src/components、src/data、src/types等文件，合理拆分至少两个业务组件。使用write_files写完整文件，修改后必须build_project，遇到构建错误自己修复。成功构建后简短中文交付说明，不要继续重复写文件。\n依赖仅支持react、react-dom、react-dom/client、react/jsx-runtime、lucide-react。不要引入其他npm库、动态import、CSS modules、Tailwind或外部API。图片与字体必须用search_assets和install_asset工具选择无需付费且已核对许可的素材；不能编造外部URL。照片以TS模块导出data URL，必须import后用img显示；font工具生成CSS，必须在src/main.tsx或index.css导入。勿读取或手写嵌入式二进制资源。字体子集只用于指定标题，其他字使用系统fallback。使用普通CSS；不要以SVG示意图替代品牌页的真实摄影。React使用正常import及JSX。导航可用React状态或hash；不依赖路由库。\n任务数据使用import {load,save} from '@/lib/storage'；不要直接使用localStorage。保留原有存储键和数据结构。项目会运行在隔离沙箱，不能访问宿主或网络；交互必须真实可用，不能依赖alert/confirm/prompt。内容按用户语言；涉及虚构商家数据明确是示例。\n设计必须落实DESIGN-BRIEF.md。品牌/店铺/作品展示页要有明确的首屏构图、大图与标题层级、紧凑导航、可见CTA和有节奏的后续内容；不要做成一个巨大的居中圆角卡片，不要所有内容都嵌套卡片。桌面用有意义的左右或非对称布局，手机顺序重排。响应式不能隐藏订单入口、登录或退出等核心操作；窄屏必须保留可用导航或菜单。最大标题要受clamp约束，主内容不能挤到首屏之外。工具/仪表盘则优先任务效率，不要硬塞装饰大图。页脚统一标识示例信息，不要在每个元素重复警告。可以重写main入口以导入授权字体。不得虚构奖项、年份或门店承诺。源码可用@/别名。不要省略文件或用TODO代替功能。`;
  const backendInstructions =
    contract?.stack === 'worker-d1'
      ? '\n本项目已经明确确认全栈Worker+D1。先阅读BACKEND-API.md，通过configure_backend配置商品目录，再调用src/lib/backend.ts的真实backend接口实现注册登录下单与订单列表。密码至少12位，页面显示服务端错误。不得用window.storage模拟登录或订单；购物车本地状态可以保存。下单禁用重复点击，用同一requestId重试，成功状态必须说订单已创建而非已支付。价格以服务端返回为准。server目录、app/backend.json、SQL迁移及工程运行配置由平台生成，不允许手写覆盖，不能引入任意外部服务。导出工程能独立启动真实Worker与D1。'
      : '\n此方案仅前端，不得添加后端、注册、订单或支付，范围变化需重新用户确认。';
  const messages: any[] = [
    { role: 'system', content: system + backendInstructions },
    {
      role: 'user',
      content: `需求：${prompt}\n规划：${plan}\n当前文件：${Object.keys(files).join('\n')}${legacyHtml ? '\n此项目原来是单文件应用，请将其升级为组件化React工程并保留现有功能和存储键。旧HTML参考：\n' + legacyHtml.slice(0, 55000) : ''}`,
    },
  ];
  for (let step = 0; step < 24; step++) {
    if (step === 12 || step === 20) {
      messages.push({
        role: 'user',
        content:
          '请集中补齐必要文件，立即调用build_project验证并交付。无需新增说明文件；不要继续拆分已完成的组件。',
      });
    }
    const message = await turn(env, messages);
    messages.push(message);
    if (!message.tool_calls?.length) {
      if (output && writes) {
        return {
          files,
          html: output.html,
          events,
          summary: message.content || '工程已构建完成',
          buildLog: output.log,
        };
      }
      messages.push({
        role: 'user',
        content:
          '请实际调用write_files实现需求，并调用build_project验证。素材工具失败时更换可用素材或使用已安装资源，不能反复重试同一个失败请求。不要只给说明。',
      });
      continue;
    }
    for (const call of message.tool_calls) {
      const name = call.function.name;
      let result: any;
      try {
        const args = JSON.parse(call.function.arguments || '{}');
        await event(
          name,
          'running',
          name === 'build_project'
            ? '编译 TypeScript / React 并解析模块依赖'
            : name === 'write_files'
              ? '正在写入工程文件'
              : name === 'read_files'
                ? '正在读取源码'
                : name === 'install_asset'
                  ? '下载免费素材并核对许可'
                  : name === 'search_assets'
                    ? '查询免费授权素材目录'
                    : '正在检查工程目录'
        );
        if (name === 'configure_backend') {
          if (contract?.stack !== 'worker-d1' || visualRepair) {
            throw Error('未获该后端变更的用户确认');
          }
          files = installBackend(files, { ...args, enabled: true });
          output = null;
          result = {
            ok: true,
            api: files['BACKEND-API.md'],
            files: Object.keys(files).filter((p) => managedBackendPath(p)),
          };
          await event('backend', 'done', '已生成Worker接口、D1迁移与真实认证/订单SDK');
        } else if (name === 'search_assets') {
          result = {
            photos: findPhotos(String(args.query || '')),
            fonts: FONT_CATALOG,
            policy: '所有素材费用为0。只安装与主题相关的素材，保留授权清单。',
          };
        } else if (name === 'install_asset') {
          const asset = await installAsset(files, args);
          files = asset.files;
          output = null;
          result = { ok: true, path: asset.path, asset: asset.asset };
          await event('asset', 'done', '已安装免费授权素材：' + asset.asset.title, asset.path);
        } else if (name === 'list_files') {
          result = { files: Object.keys(files) };
        } else if (name === 'read_files') {
          if (!Array.isArray(args.paths) || args.paths.length > 12) {
            throw Error('一次最多读取12个文件');
          }
          result = {
            files: Object.fromEntries(
              args.paths.map((path: string) => [
                safePath(path),
                path.startsWith('src/assets/') && path !== 'src/assets/manifest.json'
                  ? '嵌入素材文件：请直接import使用，无需读取二进制内容'
                  : (files[path] ?? '文件不存在'),
              ])
            ),
          };
        } else if (name === 'write_files') {
          if (
            args.files?.some(
              (f: any) =>
                managedAssetPath(files, f.path) ||
                managedBackendPath(f.path) ||
                (contract?.stack === 'worker-d1' &&
                  ['package.json', 'vite.config.ts'].includes(f.path))
            )
          ) {
            throw Error('授权记录由素材工具维护，不允许手写或覆盖');
          }
          files = applyFiles(files, args.files);
          writes += args.files.length;
          output = null;
          for (const file of args.files) {
            await event(
              'write_file',
              'done',
              `已写入 ${file.path}（${file.content.length} 字符）`,
              file.path
            );
          }
          result = { ok: true, written: args.files.map((f: any) => f.path) };
        } else if (name === 'delete_file') {
          if (managedAssetPath(files, args.path) || managedBackendPath(args.path)) {
            throw Error('不允许删除授权记录');
          }
          safePath(args.path);
          delete files[args.path];
          output = null;
          result = { ok: true };
        } else if (name === 'build_project') {
          if (!writes) {
            throw Error('还没有实现用户需求，请先写入业务源码');
          }
          output = buildProject(files, runtime);
          result = { ok: true, log: output.log, modules: output.modules };
        } else {
          throw Error('未知工具');
        }
        await event(name, 'done', name === 'build_project' ? output!.log : '操作完成');
      } catch (e) {
        result = { error: (e as Error).message };
        await event(name, 'error', (e as Error).message);
      }
      messages.push({ role: 'tool', tool_call_id: call.id, content: JSON.stringify(result) });
    }
  }
  if (!output && writes && files['src/App.tsx'] !== starterFiles()['src/App.tsx']) {
    try {
      await event('build_project', 'running', '执行最终收尾构建');
      output = buildProject(files, runtime);
      await event('build_project', 'done', output.log);
    } catch (e) {
      await event('build_project', 'error', (e as Error).message);
    }
  }
  if (output && writes) {
    return {
      files,
      html: output.html,
      events,
      summary: '多文件工程已构建完成',
      buildLog: output.log,
    };
  }
  throw Object.assign(Error('智能体未能在本轮完成工程构建。请缩小需求或重试；现有版本保持不变。'), {
    events,
  });
}
