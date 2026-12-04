# Atoms Studio

使用 DeepSeek 将文字需求转为可交互网页应用。React + TypeScript 客户端、Cloudflare Worker API、D1（SQLite）持久化。

在线体验：[Atoms Studio](https://atoms-studio-wanglu.glovedbottle1.chatgpt.site/)，无需注册。本地与公网数据库独立。

## 本地运行

需要 Node 22.22.1+，推荐使用 `.nvmrc` 指定的 Node 24.15.0（提交前工具链需要此最低版本）。在仓库根目录执行：

```sh
npm ci
cp .dev.vars.example .dev.vars
# 编辑 .dev.vars，填写 DEEPSEEK_API_KEY；按账户可用模型设置 DEEPSEEK_MODEL
npm run db:migrate
npm run dev
```

打开 http://127.0.0.1:8787 。前端修改后执行 `npm run build`，Wrangler 会加载更新的构建文件。

密钥仅在服务端使用，`.dev.vars` 已忽略，不要提交。线上用 Sites 环境变量配置，不能仅靠上传本地 .dev.vars。默认模型 `deepseek-flash`，可通过 `DEEPSEEK_MODEL` 调整。

## 使用流程

输入需求 → 澄清关键问题 → 确认技术与功能方案 → 多文件代码生成与实际构建 → iframe预览和视觉检查。继续发送需求可提出修改并重新确认。版本页可恢复历史代码，下载按钮导出完整ZIP（旧HTML版本仍兼容）。

生成器支持React浏览器应用，以及标准Worker+D1认证/商品/订单全栈工程；不执行任意模型生成的服务端代码，不安装任意外部依赖。预览通过受控接口桥访问平台后端。沙箱阻止访问宿主页面、Cookie、顶层跳转与常规联网资源，但浏览器 CSP 不保证阻断 iframe 自身导航，因此它不是执行任意不受信任代码的完整网络隔离环境。代码检查不等同于业务功能正确性保证，请在预览中体验生成结果。

## 数据

项目、消息、代码版本和应用存储保存在 D1。匿名 HttpOnly cookie 隔离浏览器身份；无需注册，清除 cookie 或换设备后不能找回项目。每个浏览器最多 50 个项目。演示环境每天全站最多 100 次生成、每个会话最多 20 次；失败请求也计数。

生成应用通过 `window.storage.get(key, fallback)`、`window.storage.set(key, value)` 保存 JSON。沙箱窗口通过经过来源窗口校验的消息桥调用后端，每个值限 50KB，项目共 1MB、最多100个键。下载版使用 localStorage，与线上数据独立。回退只改变代码，不回退业务数据。

预览保存先在当前浏览器写入按项目隔离的本地暂存，再异步提交服务器。刷新会恢复未完成保存的数据并重试，联网后也会重试；保存版本号防止迟到的旧请求覆盖新数据。底部显示保存状态，失败时可手动重试。本地暂存也失败时会提示不要刷新；清除站点数据会移除暂存，未使用 storage API 的生成应用状态不在此保护范围。新增迁移 `0007_storage_revision.sql`，已有本地环境需再次执行 `npm run db:migrate`。

## API

- GET `/api/bootstrap`：当前匿名项目与模型配置状态。
- POST `/api/projects`：创建项目，`{title}`。
- GET/DELETE `/api/projects/:id`：读取/删除归属当前会话的项目。
- POST `/api/projects/:id/generate`：`{prompt}`，返回 `stage`/`done`/`failed` SSE 事件。
- POST `/api/projects/:id/restore`：`{versionId}`。
- PUT `/api/projects/:id/storage`：`{key,value}`。

生成锁持续最多10分钟；正常结束会立即释放。断线后服务端尽量完成保存，工作台会轮询恢复；Worker 进程终止时可能无法完成，锁到期后可重试。

## 检查与部署

```sh
npm run build
npm run check
npm test
npm audit
```

集成测试使用 Miniflare 的真实本地 D1，模型响应在测试中被明确模拟，以验证权限、版本、并发与失败路径；不能替代生产模型验收。

GitHub Actions 在 push 和 pull request 时执行干净依赖安装、格式/ESLint/类型检查、构建、测试和全量依赖审计，不需要真实 API Key。不要提交 `.dev.vars`、本地数据库、`node_modules` 或构建产物。

模型临时请求故障（网络、超时、408/425/429/5xx）在后台按递增间隔最多重试 10 次，重试总时长仍受原请求超时约束。认证、余额或请求配置错误不重复重试。需求分析及尚未构建成功的工程失败会显示可操作的最终错误；截图建议失败不阻断交付，也不会冒充检查通过。已有本次成功构建时，模型的最终说明失败会使用简短交付说明保留该构建。

`.openai/hosting.json` 记录 Sites 项目。构建产生 `dist/server/index.js`，前端内联在 Worker 中。D1 schema 统一维护在 `drizzle/*.sql` 和 `drizzle/meta/_journal.json`，线上部署、本地迁移和测试共用这一份。运行 `npm run db:migrate` 时，脚本临时转换为 Wrangler 的历史文件编号，以兼容已有本地数据库，执行后自动清理临时文件；不要直接运行 Wrangler 的 migrations apply 命令。以后 schema 变化应添加新迁移，不能修改已部署迁移。Worker 无需 Node 常驻服务器或文件磁盘。

## 多文件工程（2026-12-04 升级）

新生成结果为完整 React + TypeScript + Vite 工程，源码与预览构建产物分开保存。工程智能体实际调用 list_files/read_files/write_files/delete_file/build_project；执行记录来自真实工具操作。编译器在服务端编译 TS/TSX 并解析相对引用及 @/ 别名，将 React 运行时与组件打包，服务端不执行用户生成的代码。支持的依赖为 React、ReactDOM、Lucide，暂不自动安装任意第三方包。

工程代码页提供文件树、文件及内容搜索、多标签、语法高亮、行号、编辑、保存并构建。构建错误会保留修改供修复，不覆盖上一个成功版本。未保存修改会阻止生成、切换项目或快捷键新建。

下载新项目得到 ZIP，包含 package.json、Vite/TypeScript 配置、入口、样式、组件与数据文件，可解压后独立 npm install / npm run dev / npm run build。旧版 HTML 项目与历史版本仍保留，继续对话时会迁移为 React 工程，旧版下载仍为 HTML。

迁移0002追加版本源码和执行记录字段；不修改旧迁移。源代码编辑生成新版本，回退同时恢复源码与预览构建产物。

## 免费素材与渲染反馈

生成前先形成布局、字体、配色、图片用途和响应式简报，保存为 DESIGN-BRIEF.md。智能体可使用 search_assets / install_asset：图片来自精选 Pexels 免费目录，字体为 Google Fonts 项目提供的 SIL OFL 字体，通过 Fontsource CDN 下载自托管字形分片；不接入付费图库或付费字体。图库为有限白名单，并非任意网页图片搜索。

安装后的图片/字体嵌入工程，预览不必访问外部资源。src/assets/manifest.json 保存来源、许可、下载时间和校验值；ASSET-LICENSES.md 与 licenses/*-OFL.txt 随 ZIP 导出。Pexels 无强制署名要求，清单仍保留原图页与贡献者来源指引；素材不得作为独立图库或字体转售。

新版本在实际 iframe 渲染后截图，通过已配置的 DeepSeek 视觉模型检查构图与布局，报告按版本保存。对明显问题最多自动改进一轮，保留前一版本；也可点击“检查当前页面”或“按报告改进”。检查使用现有模型 API，免费素材不表示模型调用免费。当前审查只覆盖截图中的页面/尺寸，不能代替所有交互测试。截图失败或模型不支持视觉时显示真实失败，不判定通过。

预览运行代码使用 gzip 打包，在支持 DecompressionStream 的现代浏览器中解压后执行；完整导出的 React/Vite 源码不依赖该预览启动方式。

## 需求澄清、方案确认与全栈支持

新的需求先进入持久化澄清流程。系统针对关键不确定项提问，汇总功能、技术栈、假设、限制与验收方式；用户点击“确认方案并开始生成”后，服务器才允许调用代码工具。确认与方案ID和项目基线版本绑定，旧方案或未确认请求返回409。修改需求需要重新确认。视觉修订仅能使用该代码版本保存在数据库中的确认方案，不信任可编辑的Markdown文件，也不能借此启用后端。

第一版可确认的运行目标为React前端或React+Cloudflare Worker+D1。全栈采用受控的可配置后端运行时：邮箱密码注册/登录/退出、HttpOnly会话、服务端计价、库存校验和扣减、幂等下单、个人订单。没有接入在线支付，created状态不是已支付。邮箱验证、找回密码、OAuth、管理员后台及任意自定义服务端代码执行不在此版范围，澄清时会说明。

Studio预览通过经过窗口来源和路径白名单检查的消息桥调用真实业务接口，每个项目独立数据命名空间；业务账户与Studio匿名项目身份分开。密码以独立salt+PBKDF2保存，令牌只存SHA-256摘要。订单/库存使用D1事务批次，库存不足时回滚，金额来自服务端目录，不信任前端提交价格。

完整ZIP附server/index.ts、同一后端runtime源码、SQL迁移、app/backend.json、wrangler.toml和客户端SDK。解压后npm install、npm run db:migrate、npm run dev可在8788端口独立运行。部署需自行创建D1并配置真实database_id，此任务不会发布。平台内预览采用固定受控运行时，导出后可以自行扩展服务端代码；平台不会假装执行任意模型生成的后端。

## 项目管理

侧栏每个项目右侧“…”支持重命名、置顶/取消置顶及删除。元数据保存在D1，手动名称优先于生成方案标题。`PATCH /api/projects/:id`接受`{title?:string,pinned?:boolean}`；名称1–60字符，使用匿名项目所有权和任务锁校验。删除会清理项目全部版本及应用/业务数据，界面必须明确确认。新增本地迁移0007_project_management.sql及对应Drizzle迁移，原有项目无需重建。

## 多项目任务

客户端用ProjectTasks按项目记录生成、分析、截图检查和流式进度。导航不再由全局忙碌状态禁用；后台完成回调校验所属项目，不能切走当前视图或覆盖其它项目草稿。服务端仍对同一项目使用独立任务租约。页面刷新后，本地流记录不保留，但可通过数据库任务锁与结果轮询恢复服务端生成。

## 源码格式

使用 Prettier、ESLint、TypeScript 组成检查流程，按当前 React + Worker 技术栈配置。Prettier 统一 2 空格缩进、100 列宽、单引号、分号和 LF 换行；ESLint 检查未使用变量、Hooks 调用、条件分支及调试语句等。

- `npm run check`：格式检查、ESLint 零警告检查和 TypeScript 类型检查。
- `npm run fix`：自动修复 ESLint 可修复问题并统一排版；不能自动修复的问题仍需手动修改。
- `npm run format` / `npm run format:check`：单独格式化或检查排版。

安装依赖时通过 Husky 启用提交前钩子。lint-staged 对暂存文件执行 ESLint 自动修复和 Prettier；暂存 TypeScript 文件时执行项目类型检查，失败会阻止提交。格式化范围涵盖 src、server、scripts、tests 和根目录配置；密钥、数据库、构建产物及用户生成工程不在本次配置范围内。
