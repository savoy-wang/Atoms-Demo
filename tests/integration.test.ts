import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { Miniflare, convertV4MiniflareOptions, Response } from 'miniflare';
import { MockAgent, fetch } from 'undici';

test('D1 ownership, real file tools/build, manual edits, version restore, storage and failure recovery', async () => {
  const agent = new MockAgent();
  agent.disableNetConnect();
  const mf = new Miniflare(
    convertV4MiniflareOptions({
      modules: true,
      scriptPath: 'dist/server/index.js',
      compatibilityDate: '2025-04-01',
      d1Databases: ['DB'],
      bindings: { DEEPSEEK_API_KEY: 'test-only' },
      outboundService: async (request) => {
        const result = await fetch(request, { dispatcher: agent });
        return new Response(await result.arrayBuffer(), {
          status: result.status,
          headers: result.headers,
        });
      },
    })
  );
  try {
    const db = await mf.getD1Database('DB');
    for (const path of (await readdir('drizzle')).filter((path) => path.endsWith('.sql')).sort()) {
      for (const sql of (await readFile('drizzle/' + path, 'utf8'))
        .split(';')
        .map((s) => s.trim())
        .filter(Boolean)) {
        await db.prepare(sql).run();
      }
    }
    const a = await mf.dispatchFetch('https://studio.test/api/bootstrap');
    const cookie = a.headers.get('set-cookie')!.split(';')[0];
    assert.equal(((await a.json()) as any).configured, true);
    async function call(path: string, method = 'GET', data?: unknown, owner = cookie) {
      return mf.dispatchFetch('https://studio.test/api' + path, {
        method,
        headers: { cookie: owner, 'content-type': 'application/json' },
        body: data === undefined ? undefined : JSON.stringify(data),
      });
    }
    const create = await call('/projects', 'POST', { title: '测试项目' });
    assert.equal(create.status, 201);
    const p = (await create.json()) as any;
    assert.equal(
      (
        await call(
          '/projects/' + p.id,
          'GET',
          undefined,
          'studio_session=00000000-0000-4000-8000-000000000000'
        )
      ).status,
      404
    );
    assert.equal(
      (await call('/projects/' + p.id + '/generate', 'POST', { prompt: 'x' })).status,
      409
    );
    const pool = agent.get('https://api.deepseek.com');
    const reply = (content: string) => ({
      choices: [{ message: { role: 'assistant', content }, finish_reason: 'stop' }],
    });
    function generated(title: string) {
      pool.intercept({ path: '/chat/completions', method: 'POST' }).reply(200, {
        choices: [
          {
            finish_reason: 'tool_calls',
            message: {
              role: 'assistant',
              content: null,
              tool_calls: [
                {
                  id: 'write1',
                  type: 'function',
                  function: {
                    name: 'write_files',
                    arguments: JSON.stringify({
                      files: [
                        {
                          path: 'src/App.tsx',
                          content: `import {Menu} from './components/Menu';export default function App(){return <Menu/>}`,
                        },
                        {
                          path: 'src/components/Menu.tsx',
                          content: `export function Menu(){return <button>${title}</button>}`,
                        },
                      ],
                    }),
                  },
                },
              ],
            },
          },
        ],
      });
      pool.intercept({ path: '/chat/completions', method: 'POST' }).reply(200, {
        choices: [
          {
            finish_reason: 'tool_calls',
            message: {
              role: 'assistant',
              content: null,
              tool_calls: [
                {
                  id: 'build1',
                  type: 'function',
                  function: { name: 'build_project', arguments: '{}' },
                },
              ],
            },
          },
        ],
      });
      // The artifact is already built: a failed optional final narration must not lose it.
      pool.intercept({ path: '/chat/completions', method: 'POST' }).reply(402, {});
    }
    const proposal = {
      summary: '确认React前端范围',
      questions: [],
      proposal: {
        title: '测试工程',
        stack: 'frontend',
        scope: ['待办'],
        auth: 'none',
        payments: 'none',
        acceptance: ['可操作'],
        assumptions: [],
        limitations: ['不含后端'],
        design: '简洁',
      },
    };
    pool.intercept({ path: '/chat/completions', method: 'POST' }).reply(
      200,
      reply(
        JSON.stringify({
          summary: '选择技术栈',
          questions: [
            {
              id: 'stack',
              question: '使用前端还是全栈？',
              reason: '影响运行环境',
              options: ['React前端', 'Worker+D1'],
            },
          ],
        })
      )
    );
    const questions = (await (
      await call('/projects/' + p.id + '/requirements', 'POST', { prompt: '做一个待办' })
    ).json()) as any;
    assert.equal(questions.phase, 'clarifying');
    assert.equal(
      (await call('/projects/' + p.id + '/approve', 'POST', { requirementId: questions.id }))
        .status,
      409
    );
    const before = (await (await call('/projects/' + p.id)).json()) as any;
    assert.equal(before.files, null);
    assert.equal(before.requirements.id, questions.id);
    assert.equal(before.messages[0].id, questions.anchorMessageId);
    pool
      .intercept({ path: '/chat/completions', method: 'POST' })
      .reply(200, reply(JSON.stringify(proposal)));
    const ready = (await (
      await call('/projects/' + p.id + '/requirements', 'POST', {
        requirementId: questions.id,
        answers: { stack: 'React前端' },
      })
    ).json()) as any;
    assert.equal(ready.phase, 'proposed');
    assert.equal(
      (await call('/projects/' + p.id + '/generate', 'POST', { requirementId: ready.id })).status,
      409
    );
    assert.equal(
      (await call('/projects/' + p.id + '/approve', 'POST', { requirementId: questions.id }))
        .status,
      409
    );
    assert.equal(
      (await call('/projects/' + p.id, 'PATCH', { title: '用户自己的名称' })).status,
      200
    );
    assert.equal(
      (await call('/projects/' + p.id + '/approve', 'POST', { requirementId: ready.id })).status,
      200
    );
    assert.equal(((await (await call('/projects/' + p.id)).json()) as any).title, '用户自己的名称');
    generated('Todo');
    const generatedResponse = await call('/projects/' + p.id + '/generate', 'POST', {
      requirementId: ready.id,
    });
    const stream = await generatedResponse.text();
    assert.match(stream, /event: done/);
    assert.match(stream, /write_file/);
    assert.match(stream, /构建成功/);
    assert.match(stream, /build_project/);
    assert.doesNotMatch(stream, /event: failed|DeepSeek 请求失败|余额不足/);
    const first = (await (await call('/projects/' + p.id)).json()) as any;
    assert.equal(first.contract.stack, 'frontend');
    assert.equal(first.versions.length, 1);
    assert.ok(first.files['src/components/Menu.tsx']);
    assert.ok(first.files['src/components/Menu.tsx'].includes('Todo'));
    assert.equal(first.lock_until, 0);
    const storage = '/projects/' + p.id + '/storage';
    const writeStorage = async (data: unknown) => await (await call(storage, 'PUT', data)).json();
    assert.deepEqual(await writeStorage({ key: 'revision-test', value: 'legacy' }), {
      ok: true,
      revision: 0,
      value: 'legacy',
    });
    assert.deepEqual(await writeStorage({ key: 'revision-test', value: 'legacy updated' }), {
      ok: true,
      revision: 0,
      value: 'legacy updated',
    });
    const latestStorage = { ok: true, revision: 200, value: { latest: true } };
    assert.deepEqual(
      await writeStorage({ key: 'revision-test', value: latestStorage.value, revision: 200 }),
      latestStorage
    );
    for (const revision of [100, 200, undefined]) {
      assert.deepEqual(
        await writeStorage({ key: 'revision-test', value: 'stale or replayed', revision }),
        latestStorage
      );
    }
    assert.deepEqual(await writeStorage({ key: 'revision-test', value: 'newer', revision: 201 }), {
      ok: true,
      revision: 201,
      value: 'newer',
    });
    for (const revision of [-1, 0.5, Number.MAX_SAFE_INTEGER + 1, '200', null]) {
      assert.equal(
        (await call(storage, 'PUT', { key: 'revision-test', value: 'bad', revision })).status,
        400
      );
    }
    assert.deepEqual(
      ((await (await call('/projects/' + p.id)).json()) as any).storage['revision-test'],
      'newer'
    );
    assert.equal(
      ((await (await call('/projects/' + p.id)).json()) as any).storageRevisions['revision-test'],
      201
    );
    await call(storage, 'PUT', { key: 'todos', value: ['task'] });
    assert.deepEqual(((await (await call('/projects/' + p.id)).json()) as any).storage.todos, [
      'task',
    ]);
    assert.equal(
      (
        await call('/projects/' + p.id + '/storage', 'PUT', {
          key: 'huge',
          value: 'a'.repeat(50001),
        })
      ).status,
      400
    );
    assert.equal(
      (
        await call('/projects/' + p.id + '/files', 'PUT', {
          baseVersion: first.current_version,
          files: [{ path: 'PROJECT-PLAN.md', content: '{"stack":"worker-d1"}' }],
        })
      ).status,
      400
    );
    const invalid = await call('/projects/' + p.id + '/files', 'PUT', {
      baseVersion: first.current_version,
      files: [{ path: 'src/App.tsx', content: 'export default function {' }],
    });
    assert.equal(invalid.status, 422);
    const edited = await call('/projects/' + p.id + '/files', 'PUT', {
      baseVersion: first.current_version,
      files: [
        {
          path: 'src/components/Menu.tsx',
          content: 'export function Menu(){return <button>Edited</button>}',
        },
      ],
    });
    assert.equal(edited.status, 200);
    const second = (await edited.json()) as any;
    assert.equal(second.versions.length, 2);
    assert.ok(second.files['src/components/Menu.tsx'].includes('Edited'));
    pool.intercept({ path: '/chat/completions', method: 'POST' }).reply(402, {});
    const unavailableReview = await call('/projects/' + p.id + '/review', 'POST', {
      versionId: second.current_version,
      screenshot: 'data:image/jpeg;base64,AAAA',
      metrics: { width: 721, height: 604 },
    });
    assert.equal(unavailableReview.status, 200);
    assert.deepEqual(await unavailableReview.json(), { unavailable: true, deliveryImpact: 'none' });
    assert.equal(((await (await call('/projects/' + p.id)).json()) as any).review, null);
    assert.equal(
      (
        await call('/projects/' + p.id + '/files', 'PUT', {
          baseVersion: first.current_version,
          files: [],
        })
      ).status,
      409
    );
    pool
      .intercept({ path: '/chat/completions', method: 'POST' })
      .reply(200, reply(JSON.stringify(proposal)));
    const next = (await (
      await call('/projects/' + p.id + '/requirements', 'POST', { prompt: '换成蓝色' })
    ).json()) as any;
    await call('/projects/' + p.id + '/approve', 'POST', { requirementId: next.id });
    await db
      .prepare('UPDATE projects SET lock_until=? WHERE id=?')
      .bind(Date.now() + 60000, p.id)
      .run();
    assert.equal(
      (await call('/projects/' + p.id + '/generate', 'POST', { requirementId: next.id })).status,
      409
    );
    assert.equal(
      (await call('/projects/' + p.id + '/restore', 'POST', { versionId: first.current_version }))
        .status,
      409
    );
    await db.prepare('UPDATE projects SET lock_until=0 WHERE id=?').bind(p.id).run();
    pool.intercept({ path: '/chat/completions', method: 'POST' }).reply(402, {});
    const failed = await call('/projects/' + p.id + '/generate', 'POST', {
      requirementId: next.id,
    });
    assert.match(await failed.text(), /event: failed/);
    const after = (await (await call('/projects/' + p.id)).json()) as any;
    assert.equal(after.requirements.phase, 'approved');
    assert.equal(after.lock_until, 0);
    assert.equal(after.current_version, second.current_version);
    const restored = (await (
      await call('/projects/' + p.id + '/restore', 'POST', { versionId: first.current_version })
    ).json()) as any;
    assert.ok(restored.files['src/components/Menu.tsx'].includes('Todo'));
    assert.doesNotMatch(restored.files['src/components/Menu.tsx'], /Edited/);
    assert.equal(restored.versions.length, 2);
    assert.deepEqual(restored.storage.todos, ['task']);
    assert.equal((await call('/projects/' + p.id, 'DELETE', {})).status, 200);
    assert.equal((await call('/projects/' + p.id)).status, 404);
  } finally {
    await mf.dispose();
    await agent.close();
  }
});
