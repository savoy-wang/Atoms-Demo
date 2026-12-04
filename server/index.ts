import page from '../dist/client/index.html';
import { db, uid, type Env } from './db';
import { handleBusiness } from './business-runtime';
import { backendConfig, installBackend, managedBackendPath } from './fullstack-template';
import { readRequirements, requirementsAction } from './requirements-api';
import type { Proposal } from './requirements';
import { managedAssetPath } from './assets';
import { reviewRendered, validateCapture } from './visual-review';
import { runProjectAgent } from './project-agent';
import { buildProject, applyFiles } from './project-engine';
import runtime from '../dist/preview-runtime.txt';
export class HttpError extends Error {
  constructor(
    public status: number,
    message: string
  ) {
    super(message);
  }
}
const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
async function body(request: Request) {
  if (Number(request.headers.get('content-length') || 0) > 1800000) {
    throw new HttpError(413, '请求内容太大');
  }
  const text = await request.text();
  if (text.length > 1800000) {
    throw new HttpError(413, '请求内容太大');
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new HttpError(400, '请求需要有效 JSON');
  }
}
export async function handle(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const url = new URL(request.url);
  if (!url.pathname.startsWith('/api/')) {
    return new Response(page, {
      headers: {
        'content-type': 'text/html; charset=utf-8',
        'x-content-type-options': 'nosniff',
        'referrer-policy': 'same-origin',
        'x-frame-options': 'SAMEORIGIN',
      },
    });
  }
  let fresh = false;
  let owner = request.headers
    .get('cookie')
    ?.match(/(?:^|;\s*)studio_session=([\da-f-]{36})(?:;|$)/)?.[1];
  if (!owner) {
    owner = uid();
    fresh = true;
  }
  try {
    if (!['GET', 'HEAD'].includes(request.method)) {
      const origin = request.headers.get('origin');
      if (origin && origin !== url.origin) {
        throw new HttpError(403, '请求来源不匹配');
      }
      if (!request.headers.get('content-type')?.includes('application/json')) {
        throw new HttpError(415, '请使用 JSON 请求');
      }
    }
    const store = db(env);
    let result: Response;
    const business = url.pathname.match(/^\/api\/apps\/([\da-f-]{36})(\/.*)$/);
    if (business) {
      const p = await store.owned(business[1], owner);
      if (!p) {
        throw new HttpError(404, '应用不存在');
      }
      const row = p.current_version
        ? await env.DB.prepare(
            'SELECT json_extract(files_json, ?) AS config FROM versions WHERE id=? AND project_id=?'
          )
            .bind('$."app/backend.json"', p.current_version, business[1])
            .first<{ config: string | null }>()
        : null;
      const config = row?.config ? backendConfig({ 'app/backend.json': row.config }) : null;
      if (!config) {
        throw new HttpError(404, '此项目未启用真实后端');
      }
      return handleBusiness(request, env.DB, {
        appId: business[1],
        basePath: '/api/apps/' + business[1],
        cookieName: 'business_' + business[1].replace(/-/g, ''),
        config,
      });
    }
    if (url.pathname === '/api/bootstrap' && request.method === 'GET') {
      result = json({
        projects: await store.projects(owner),
        configured: !!env.DEEPSEEK_API_KEY,
        model: env.DEEPSEEK_MODEL || 'deepseek-flash',
      });
    } else if (url.pathname === '/api/projects' && request.method === 'POST') {
      const data = await body(request);
      const title =
        String(data.title || '未命名应用')
          .trim()
          .slice(0, 60) || '未命名应用';
      const count = await env.DB.prepare('SELECT count(*) AS n FROM projects WHERE owner=?')
        .bind(owner)
        .first<{ n: number }>();
      if ((count?.n || 0) >= 50) {
        throw new HttpError(429, '最多保存 50 个项目，请先删除不需要的项目');
      }
      const id = uid(),
        now = Date.now();
      await env.DB.prepare(
        'INSERT INTO projects(id,owner,title,created_at,updated_at) VALUES(?,?,?,?,?)'
      )
        .bind(id, owner, title, now, now)
        .run();
      result = json(await store.detail(id, owner), 201);
    } else {
      const match = url.pathname.match(
        /^\/api\/projects\/([\da-f-]{36})(?:\/(generate|restore|storage|files|review|requirements|approve))?$/
      );
      if (!match) {
        throw new HttpError(404, '接口不存在');
      }
      const [, id, action] = match;
      const project = await store.owned(id, owner);
      if (!project) {
        throw new HttpError(404, '项目不存在，或不属于当前浏览器');
      }
      if (!action && request.method === 'GET') {
        result = json(await store.detail(id, owner));
      } else if (!action && request.method === 'PATCH') {
        const data = await body(request);
        if (
          !data ||
          typeof data !== 'object' ||
          Array.isArray(data) ||
          Object.keys(data).some((k) => !['title', 'pinned'].includes(k))
        ) {
          throw new HttpError(400, '仅支持修改项目名称和置顶状态');
        }
        const sets: string[] = [],
          values: (string | number)[] = [];
        const now = Date.now();
        if (Object.hasOwn(data, 'title')) {
          if (
            typeof data.title !== 'string' ||
            !data.title.trim() ||
            data.title.trim().length > 60
          ) {
            throw new HttpError(400, '项目名称需为1–60个字符');
          }
          sets.push('title=?', 'title_custom=1', 'updated_at=?');
          values.push(data.title.trim(), now);
        }
        if (Object.hasOwn(data, 'pinned')) {
          if (typeof data.pinned !== 'boolean') {
            throw new HttpError(400, '置顶状态无效');
          }
          sets.push('pinned_at=?');
          values.push(data.pinned ? now : 0);
        }
        if (!sets.length) {
          throw new HttpError(400, '没有需要修改的内容');
        }
        const changed = await env.DB.prepare(
          `UPDATE projects SET ${sets.join(',')} WHERE id=? AND owner=? AND lock_until<=?`
        )
          .bind(...values, id, owner, now)
          .run();
        if (!changed.meta.changes) {
          throw new HttpError(409, '请等待当前任务完成后再管理项目');
        }
        result = json(
          await env.DB.prepare(
            'SELECT id,title,pinned_at,updated_at FROM projects WHERE id=? AND owner=?'
          )
            .bind(id, owner)
            .first()
        );
      } else if (!action && request.method === 'DELETE') {
        if (project.lock_until > Date.now()) {
          throw new HttpError(409, '生成期间不能删除项目');
        }
        await env.DB.batch(
          ['visual_reviews', 'project_requirements', 'messages', 'versions', 'app_storage']
            .map((table) => env.DB.prepare(`DELETE FROM ${table} WHERE project_id=?`).bind(id))
            .concat(
              ['business_orders', 'business_sessions', 'business_users', 'business_inventory'].map(
                (table) => env.DB.prepare(`DELETE FROM ${table} WHERE app_id=?`).bind(id)
              )
            )
            .concat([
              env.DB.prepare('DELETE FROM business_rate_limits WHERE key LIKE ?').bind(id + ':%'),
              env.DB.prepare('DELETE FROM projects WHERE id=? AND owner=?').bind(id, owner),
            ])
        );
        result = json({ ok: true });
      } else if (action === 'restore' && request.method === 'POST') {
        const data = await body(request);
        const version = await env.DB.prepare('SELECT id FROM versions WHERE id=? AND project_id=?')
          .bind(String(data.versionId), id)
          .first();
        if (!version) {
          throw new HttpError(404, '版本不存在');
        }
        const changed = await env.DB.prepare(
          'UPDATE projects SET current_version=?,updated_at=? WHERE id=? AND lock_until<=?'
        )
          .bind(data.versionId, Date.now(), id, Date.now())
          .run();
        if (!changed.meta.changes) {
          throw new HttpError(409, '请等待当前生成完成再回退');
        }
        result = json(await store.detail(id, owner));
      } else if (action === 'storage' && request.method === 'PUT') {
        const data = await body(request);
        if (!data || typeof data !== 'object' || Array.isArray(data)) {
          throw new HttpError(400, '存储请求需要 JSON 对象');
        }
        const revision = Object.hasOwn(data, 'revision') ? data.revision : 0;
        if (!Number.isSafeInteger(revision) || revision < 0) {
          throw new HttpError(400, '存储版本需为非负安全整数');
        }
        const key = data.key;
        const encoded = JSON.stringify(data.value);
        if (typeof key !== 'string' || key.length > 100 || !encoded || encoded.length > 50000) {
          throw new HttpError(400, '存储数据格式无效或超过 50KB');
        }
        const size = await env.DB.prepare(
          'SELECT count(*) AS n,coalesce(sum(length(value)),0) AS size FROM app_storage WHERE project_id=? AND key<>?'
        )
          .bind(id, key)
          .first<{ n: number; size: number }>();
        if ((size?.n || 0) >= 100 || (size?.size || 0) + encoded.length > 1000000) {
          throw new HttpError(413, '项目存储空间已满');
        }
        const saved = await env.DB.batch<{ revision: number; value: string }>([
          env.DB.prepare(
            'INSERT INTO app_storage(project_id,key,value,revision) VALUES(?,?,?,?) ON CONFLICT(project_id,key) DO UPDATE SET value=excluded.value,revision=excluded.revision WHERE excluded.revision>app_storage.revision OR (excluded.revision=0 AND app_storage.revision=0)'
          ).bind(id, key, encoded, revision),
          env.DB.prepare(
            'SELECT revision,value FROM app_storage WHERE project_id=? AND key=?'
          ).bind(id, key),
        ]);
        const stored = saved[1].results[0];
        result = json({ ok: true, revision: stored.revision, value: JSON.parse(stored.value) });
      } else if ((action === 'requirements' || action === 'approve') && request.method === 'POST') {
        const data = await body(request);
        try {
          result = json(
            await requirementsAction(request, env, id, owner, data, action === 'approve')
          );
        } catch (e) {
          throw new HttpError(409, (e as Error).message);
        }
      } else if (action === 'review' && request.method === 'POST') {
        const data = await body(request);
        if (!env.DEEPSEEK_API_KEY) {
          throw new HttpError(503, '未配置模型密钥');
        }
        if (data.versionId !== project.current_version) {
          throw new HttpError(409, '版本已变化，请重新截图');
        }
        if (project.lock_until > Date.now()) {
          throw new HttpError(409, '请等待生成完成再检查');
        }
        try {
          validateCapture(data);
        } catch (e) {
          throw new HttpError(400, (e as Error).message);
        }
        const current = await store.detail(id, owner);
        if (!current?.files) {
          throw new HttpError(400, '旧版HTML请先升级为工程再使用视觉检查');
        }
        const day = new Date().toISOString().slice(0, 10),
          usageKey = `visual:${owner}:${day}`;
        await env.DB.prepare('INSERT OR IGNORE INTO api_usage(key,count) VALUES(?,0)')
          .bind(usageKey)
          .run();
        const allowed = await env.DB.prepare(
          'UPDATE api_usage SET count=count+1 WHERE key=? AND count<20 RETURNING count'
        )
          .bind(usageKey)
          .first();
        if (!allowed) {
          throw new HttpError(429, '今日视觉检查次数已达20次');
        }
        let review;
        try {
          review = await reviewRendered(
            env,
            data,
            current.files['DESIGN-BRIEF.md'] || '按应用用途评价视觉与可用性'
          );
        } catch (e) {
          console.warn('Optional visual review unavailable:', (e as Error).message);
          return json({ unavailable: true, deliveryImpact: 'none' });
        }
        await env.DB.prepare(
          'INSERT INTO visual_reviews(version_id,project_id,result_json,created_at) VALUES(?,?,?,?) ON CONFLICT(version_id) DO UPDATE SET result_json=excluded.result_json,created_at=excluded.created_at'
        )
          .bind(data.versionId, id, JSON.stringify(review), Date.now())
          .run();
        result = json(review);
      } else if (action === 'files' && request.method === 'PUT') {
        const data = await body(request);
        if (project.current_version !== data.baseVersion) {
          throw new HttpError(409, '当前版本已变化，请重新打开项目再保存');
        }
        const current = await store.detail(id, owner);
        if (!current?.files) {
          throw new HttpError(400, '旧版单文件项目请先通过对话升级');
        }
        let files;
        try {
          if (
            data.files?.some(
              (f: any) => managedAssetPath(current.files, f.path) || managedBackendPath(f.path)
            )
          ) {
            throw Error('授权素材及许可记录只读，请通过素材工具更新');
          }
          files = applyFiles(current.files, data.files);
        } catch (e) {
          throw new HttpError(400, (e as Error).message);
        }
        const config = backendConfig(files);
        if (config) {
          files = installBackend(files, config);
        }
        let built;
        try {
          built = buildProject(files, runtime);
        } catch (e) {
          throw new HttpError(422, (e as Error).message);
        }
        const version = uid(),
          time = Date.now(),
          editLabel = data.files.length ? '手动编辑源码并构建' : '重新构建工程';
        const saved = await env.DB.batch([
          env.DB.prepare(
            'INSERT INTO versions(id,project_id,html,prompt,plan,created_at,files_json,events_json,approved_plan_json) SELECT ?,?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM projects WHERE id=? AND current_version=? AND lock_until<=?)'
          ).bind(
            version,
            id,
            built.html,
            editLabel,
            built.log,
            time,
            JSON.stringify(files),
            JSON.stringify([
              { tool: 'build_project', status: 'done', message: built.log, at: time },
            ]),
            current.contract ? JSON.stringify(current.contract) : null,
            id,
            data.baseVersion,
            time
          ),
          env.DB.prepare(
            'UPDATE projects SET current_version=?,updated_at=? WHERE id=? AND current_version=? AND lock_until<=? AND EXISTS(SELECT 1 FROM versions WHERE id=?)'
          ).bind(version, time, id, data.baseVersion, time, version),
        ]);
        if (!saved[1].meta.changes) {
          throw new HttpError(409, '项目正在生成或版本已变化，请稍后重试');
        }
        result = json(await store.detail(id, owner));
      } else if (action === 'generate' && request.method === 'POST') {
        const data = await body(request);
        const visualRepair = data.mode === 'visual-repair';
        const requirement = await readRequirements(env, id);
        let contract: Proposal | undefined;
        let prompt: string;
        if (visualRepair) {
          if (!project.current_version || data.versionId !== project.current_version) {
            throw new HttpError(409, '预览版本已变化，请重新检查');
          }
          const current = await store.detail(id, owner);
          if (!current?.files || !current.review) {
            throw new HttpError(409, '请先完成当前版本的视觉检查');
          }
          contract = current.contract || undefined;
          if (!contract) {
            contract = {
              title: project.title,
              stack: backendConfig(current.files) ? 'worker-d1' : 'frontend',
              scope: ['保留现有功能，仅修正视觉'],
              auth: backendConfig(current.files) ? 'email-password' : 'none',
              payments: 'none',
              acceptance: ['不改变业务逻辑和数据'],
              assumptions: [],
              limitations: [],
              design: '根据当前截图报告改进',
            };
          }
          prompt =
            '只按实际截图报告改进视觉，保留功能和后端配置：' + JSON.stringify(current.review);
        } else {
          if (
            !requirement ||
            requirement.id !== data.requirementId ||
            requirement.phase !== 'approved'
          ) {
            throw new HttpError(409, '请先澄清需求并明确确认技术方案，尚未开始生成代码');
          }
          if (requirement.baseVersion !== project.current_version) {
            throw new HttpError(409, '项目版本已变化，请重新确认方案');
          }
          contract = requirement.proposal!;
          prompt =
            requirement.prompt +
            '\n用户已确认方案：' +
            JSON.stringify(contract) +
            '\n补充答案：' +
            JSON.stringify(requirement.answers);
        }
        if (!env.DEEPSEEK_API_KEY) {
          throw new HttpError(503, '尚未配置 DeepSeek API Key，请配置服务端密钥后重试。');
        }
        const token = uid(),
          now = Date.now();
        const lock = await env.DB.prepare(
          'UPDATE projects SET lock_until=?,generation_token=? WHERE id=? AND lock_until<=? AND current_version IS ?'
        )
          .bind(now + 600000, token, id, now, project.current_version)
          .run();
        if (!lock.meta.changes) {
          throw new HttpError(409, '这个项目正在生成，请等待完成后再修改');
        }
        try {
          if (!visualRepair) {
            const claim = await env.DB.prepare(
              "UPDATE project_requirements SET phase='generating' WHERE project_id=? AND id=? AND phase='approved' AND (base_version IS ?)"
            )
              .bind(id, requirement!.id, project.current_version)
              .run();
            if (!claim.meta.changes) {
              throw new HttpError(409, '确认方案已变化，请刷新');
            }
          }
          const day = new Date().toISOString().slice(0, 10);
          for (const [key, limit] of [
            [`global:${day}`, 100],
            [`${owner}:${day}`, 20],
          ] as const) {
            await env.DB.prepare('INSERT OR IGNORE INTO api_usage(key,count) VALUES(?,0)')
              .bind(key)
              .run();
            const used = await env.DB.prepare(
              'UPDATE api_usage SET count=count+1 WHERE key=? AND count<? RETURNING count'
            )
              .bind(key, limit)
              .first();
            if (!used) {
              throw new HttpError(429, '今日 Demo 生成额度已用完，请明天再试');
            }
          }
          await env.DB.prepare(
            'INSERT INTO messages(id,project_id,role,content,created_at) VALUES(?,?,?,?,?)'
          )
            .bind(
              uid(),
              id,
              'user',
              visualRepair
                ? '按当前视觉报告改进'
                : `已确认方案：${contract!.title}。开始生成工程。`,
              now
            )
            .run();
        } catch (e) {
          await env.DB.prepare(
            'UPDATE projects SET lock_until=0,generation_token=NULL WHERE id=? AND generation_token=?'
          )
            .bind(id, token)
            .run();
          if (!visualRepair) {
            await env.DB.prepare(
              "UPDATE project_requirements SET phase='approved' WHERE project_id=? AND id=? AND phase='generating'"
            )
              .bind(id, requirement!.id)
              .run();
          }
          throw e;
        }
        const stream = new TransformStream();
        const writer = stream.writable.getWriter();
        const encoder = new TextEncoder();
        const emit = async (type: string, value: unknown) => {
          try {
            await writer.write(
              encoder.encode(`event: ${type}\ndata: ${JSON.stringify(value)}\n\n`)
            );
          } catch {
            /* client disconnected; keep saving result */
          }
        };
        const task = (async () => {
          try {
            await emit('stage', { stage: 'plan', message: '正在落实已确认的功能与设计方案' });
            const previous = project.current_version
              ? await env.DB.prepare(
                  'SELECT html,files_json FROM versions WHERE id=? AND project_id=?'
                )
                  .bind(project.current_version, id)
                  .first<{ html: string; files_json: string | null }>()
              : null;
            const plan = [
              '# 已确认的设计与功能简报',
              contract!.title,
              '## 视觉方向',
              contract!.design,
              '## 功能范围',
              ...contract!.scope.map((s) => '- ' + s),
              '## 验收要点',
              ...contract!.acceptance.map((s) => '- ' + s),
              '## 已确认假设',
              ...contract!.assumptions.map((s) => '- ' + s),
              '## 范围之外',
              ...contract!.limitations.map((s) => '- ' + s),
              visualRepair
                ? '## 当前截图报告\n' + JSON.stringify((await store.detail(id, owner!))?.review)
                : '',
            ].join('\n');
            await emit('stage', { stage: 'build', message: '工程智能体正在编写应用', plan });
            const generated = await runProjectAgent(
              env,
              prompt,
              plan,
              previous?.files_json ? JSON.parse(previous.files_json) : null,
              runtime,
              async (event) => {
                const lease = await env.DB.prepare(
                  'UPDATE projects SET lock_until=? WHERE id=? AND generation_token=? AND lock_until>?'
                )
                  .bind(Date.now() + 600000, id, token, Date.now())
                  .run();
                if (!lease.meta.changes) {
                  throw Error('生成租约已失效，请重新打开项目后再试');
                }
                await emit('tool', event);
              },
              previous?.files_json ? '' : previous?.html || '',
              contract,
              visualRepair
            );
            const html = generated.html;
            await emit('stage', { stage: 'check', message: generated.buildLog });
            const versionId = uid(),
              time = Date.now();
            const saved = await env.DB.batch([
              env.DB.prepare(
                'INSERT INTO versions(id,project_id,html,prompt,plan,created_at,files_json,events_json,approved_plan_json) SELECT ?,?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM projects WHERE id=? AND generation_token=? AND lock_until>?)'
              ).bind(
                versionId,
                id,
                html,
                prompt,
                plan,
                time,
                JSON.stringify(generated.files),
                JSON.stringify(generated.events),
                contract ? JSON.stringify(contract) : null,
                id,
                token,
                time
              ),
              env.DB.prepare(
                'UPDATE projects SET current_version=?,updated_at=?,lock_until=0,generation_token=NULL WHERE id=? AND generation_token=? AND EXISTS(SELECT 1 FROM versions WHERE id=?)'
              ).bind(versionId, time, id, token, versionId),
              env.DB.prepare(
                'INSERT INTO messages(id,project_id,role,content,created_at) SELECT ?,?,?,?,? WHERE EXISTS(SELECT 1 FROM projects WHERE id=? AND current_version=?)'
              ).bind(
                uid(),
                id,
                'assistant',
                `${generated.summary}\n\n${generated.buildLog}`,
                time,
                id,
                versionId
              ),
            ]);
            if (!saved[1].meta.changes) {
              throw Error('项目生成租约已变化，当前结果未覆盖已有版本');
            }
            if (!visualRepair) {
              await env.DB.prepare(
                "UPDATE project_requirements SET phase='completed',updated_at=? WHERE project_id=? AND id=?"
              )
                .bind(Date.now(), id, requirement!.id)
                .run();
            }
            await emit('done', await store.detail(id, owner!));
          } catch (e) {
            const message =
              (e as Error).name === 'TimeoutError'
                ? 'DeepSeek 响应超时，请稍后重试。'
                : (e as Error).message;
            await env.DB.batch([
              env.DB.prepare(
                'UPDATE projects SET lock_until=0,generation_token=NULL WHERE id=? AND generation_token=?'
              ).bind(id, token),
              env.DB.prepare(
                'INSERT INTO messages(id,project_id,role,content,created_at) VALUES(?,?,?,?,?)'
              ).bind(uid(), id, 'error', message, Date.now()),
            ]);
            if (!visualRepair) {
              await env.DB.prepare(
                "UPDATE project_requirements SET phase='approved' WHERE project_id=? AND id=? AND phase='generating'"
              )
                .bind(id, requirement!.id)
                .run();
            }
            await emit('failed', { message, events: (e as any).events });
          } finally {
            try {
              await writer.close();
            } catch {}
          }
        })();
        ctx.waitUntil(task);
        result = new Response(stream.readable, {
          headers: {
            'content-type': 'text/event-stream',
            'cache-control': 'no-cache, no-transform',
            'x-accel-buffering': 'no',
          },
        });
      } else {
        throw new HttpError(405, '不支持的操作');
      }
    }
    if (fresh) {
      result.headers.append(
        'set-cookie',
        `studio_session=${owner}; HttpOnly; SameSite=Lax; Path=/; Max-Age=31536000${url.protocol === 'https:' ? '; Secure' : ''}`
      );
    }
    result.headers.set('x-content-type-options', 'nosniff');
    return result;
  } catch (e) {
    const response = json(
      { error: e instanceof HttpError ? e.message : '服务暂时不可用，请稍后重试' },
      e instanceof HttpError ? e.status : 500
    );
    return response;
  }
}
export default { fetch: handle };
