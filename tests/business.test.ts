import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { readFile } from 'node:fs/promises';
import { handleBusiness, validateBackendConfig } from '../server/business-runtime.ts';
test('real auth/orders isolate apps, trust server prices, enforce stock, idempotency and logout', async () => {
  const mf = new Miniflare(
    convertV4MiniflareOptions({
      modules: true,
      script: 'export default {fetch(){return new Response("ok")}}',
      d1Databases: ['DB'],
    })
  );
  try {
    const DB = await mf.getD1Database('DB');
    for (const sql of (await readFile('drizzle/0004_business.sql', 'utf8'))
      .split(';')
      .map((s) => s.trim())
      .filter(Boolean)) {
      await DB.prepare(sql).run();
    }
    const config = validateBackendConfig({
      enabled: true,
      currency: 'CNY',
      products: [{ id: 'coffee', name: '咖啡', priceCents: 2000, stock: 3 }],
    });
    let cookie = '';
    async function call(path: string, method = 'GET', data?: unknown, app = 'one') {
      const r = await handleBusiness(
        new Request('https://shop.test/api' + path, {
          method,
          headers: { 'content-type': 'application/json', cookie, origin: 'https://shop.test' },
          body: data ? JSON.stringify(data) : undefined,
        }),
        DB,
        { appId: app, basePath: '/api', cookieName: 'test_session', config }
      );
      if (r.headers.has('set-cookie')) {
        cookie = r.headers.get('set-cookie')!.split(';')[0];
      }
      return r;
    }
    assert.equal(
      (
        await call('/orders', 'POST', {
          items: [{ productId: 'coffee', quantity: 1 }],
          requestId: 'request-unauth',
        })
      ).status,
      401
    );
    const registered = await call('/auth/register', 'POST', {
      email: 'buyer@example.com',
      password: 'test-strong-password',
    });
    assert.equal(registered.status, 201);
    assert.ok(cookie);
    const wrongApp = await call('/auth/me', 'GET', undefined, 'two');
    assert.equal(((await wrongApp.json()) as any).user, null);
    const order = await call('/orders', 'POST', {
      items: [{ productId: 'coffee', quantity: 2, priceCents: 1 }],
      requestId: 'order-attempt-001',
    });
    assert.equal(order.status, 201);
    const first = (await order.json()) as any;
    assert.equal(first.order.totalCents, 4000);
    assert.equal(first.order.status, 'created');
    const replay = await call('/orders', 'POST', {
      items: [{ productId: 'coffee', quantity: 2 }],
      requestId: 'order-attempt-001',
    });
    assert.equal(((await replay.json()) as any).order.id, first.order.id);
    const stock = await call('/orders', 'POST', {
      items: [{ productId: 'coffee', quantity: 2 }],
      requestId: 'order-attempt-002',
    });
    assert.equal(stock.status, 409);
    const orders = await call('/orders');
    assert.equal(((await orders.json()) as any).orders.length, 1);
    const remain = await DB.prepare(
      'SELECT remaining FROM business_inventory WHERE app_id=? AND product_id=?'
    )
      .bind('one', 'coffee')
      .first<{ remaining: number }>();
    assert.equal(remain!.remaining, 1);
    await call('/auth/logout', 'POST', {});
    assert.equal((await call('/orders')).status, 401);
    const login = await call('/auth/login', 'POST', {
      email: 'buyer@example.com',
      password: 'test-strong-password',
    });
    assert.equal(login.status, 200);
    await call('/auth/register', 'POST', {
      email: 'another@example.com',
      password: 'another-strong-password',
    });
    const otherOrders = await call('/orders');
    assert.equal(((await otherOrders.json()) as any).orders.length, 0);
    const hash = await DB.prepare('SELECT password_hash FROM business_users WHERE app_id=?')
      .bind('one')
      .first<any>();
    assert.notEqual(hash.password_hash, 'test-strong-password');
  } finally {
    await mf.dispose();
  }
});
