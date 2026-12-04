import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { readFile, readdir } from 'node:fs/promises';
test('project management persists names/pins, enforces ownership and removes only the selected project', async () => {
  const mf = new Miniflare(
    convertV4MiniflareOptions({
      modules: true,
      scriptPath: 'dist/server/index.js',
      compatibilityDate: '2025-04-01',
      d1Databases: ['DB'],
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
    const boot = await mf.dispatchFetch('https://studio.test/api/bootstrap');
    const cookie = boot.headers.get('set-cookie')!.split(';')[0];
    const call = (path: string, method = 'GET', data?: unknown, owner = cookie) =>
      mf.dispatchFetch('https://studio.test/api' + path, {
        method,
        headers: { cookie: owner, 'content-type': 'application/json' },
        body: data === undefined ? undefined : JSON.stringify(data),
      });
    const first = (await (await call('/projects', 'POST', { title: '旧名字' })).json()) as any;
    const second = (await (await call('/projects', 'POST', { title: '保留项目' })).json()) as any;
    assert.equal(
      (await call('/projects/' + first.id, 'PATCH', { title: '我的咖啡馆', pinned: true })).status,
      200
    );
    const state = (await (await call('/bootstrap')).json()) as any;
    assert.equal(state.projects[0].id, first.id);
    assert.equal(state.projects[0].title, '我的咖啡馆');
    assert.ok(state.projects[0].pinned_at > 0);
    const detail = (await (await call('/projects/' + first.id)).json()) as any;
    assert.equal(detail.title, '我的咖啡馆');
    assert.equal(detail.title_custom, 1);
    assert.equal(
      (
        await call(
          '/projects/' + first.id,
          'PATCH',
          { title: '越权' },
          'studio_session=00000000-0000-4000-8000-000000000000'
        )
      ).status,
      404
    );
    for (const data of [{ title: '   ' }, { title: 'x'.repeat(61) }, { pinned: 'yes' }, {}]) {
      assert.equal((await call('/projects/' + first.id, 'PATCH', data)).status, 400);
    }
    await db
      .prepare('UPDATE projects SET lock_until=? WHERE id=?')
      .bind(Date.now() + 60000, first.id)
      .run();
    assert.equal((await call('/projects/' + first.id, 'PATCH', { pinned: false })).status, 409);
    assert.equal((await call('/projects/' + first.id, 'DELETE', {})).status, 409);
    assert.equal((await call('/projects/' + second.id)).status, 200);
    assert.equal((await call('/projects', 'POST', { title: '另一项目仍可创建' })).status, 201);
    assert.equal(
      (await call('/projects/' + second.id, 'PATCH', { title: '其它项目可管理' })).status,
      200
    );
    await db.prepare('UPDATE projects SET lock_until=0 WHERE id=?').bind(first.id).run();
    assert.equal((await call('/projects/' + first.id, 'PATCH', { pinned: false })).status, 200);
    assert.equal(((await (await call('/projects/' + first.id)).json()) as any).pinned_at, 0);
    assert.equal((await call('/projects/' + first.id, 'DELETE', {})).status, 200);
    assert.equal((await call('/projects/' + first.id)).status, 404);
    assert.equal((await call('/projects/' + second.id)).status, 200);
  } finally {
    await mf.dispose();
  }
});
