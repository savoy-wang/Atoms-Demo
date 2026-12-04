export type BackendConfig = {
  enabled: boolean;
  currency: 'CNY' | 'USD';
  products: { id: string; name: string; description: string; priceCents: number; stock: number }[];
};
export function validateBackendConfig(value: any): BackendConfig {
  if (!value || value.enabled !== true) {
    throw Error('后端配置必须明确启用');
  }
  if (!['CNY', 'USD'].includes(value.currency || 'CNY')) {
    throw Error('不支持的货币');
  }
  const products = Array.isArray(value.products) ? value.products : [];
  if (products.length > 100) {
    throw Error('最多100个商品');
  }
  const ids = new Set<string>();
  return {
    enabled: true,
    currency: value.currency || 'CNY',
    products: products.map((p: any) => {
      if (typeof p.id !== 'string' || !/^[-\w]{1,60}$/.test(p.id) || ids.has(p.id)) {
        throw Error('商品ID无效或重复');
      }
      ids.add(p.id);
      if (typeof p.name !== 'string' || !p.name.trim() || p.name.length > 100) {
        throw Error('商品名称无效');
      }
      if (!Number.isSafeInteger(p.priceCents) || p.priceCents < 1 || p.priceCents > 100000000) {
        throw Error('价格必须是正整数分');
      }
      if (!Number.isSafeInteger(p.stock) || p.stock < 0 || p.stock > 1000000) {
        throw Error('库存必须是非负整数');
      }
      return {
        id: p.id,
        name: p.name.trim(),
        description: String(p.description || '').slice(0, 600),
        priceCents: p.priceCents,
        stock: p.stock,
      };
    }),
  };
}
class BusinessError extends Error {
  constructor(
    public status: number,
    message: string
  ) {
    super(message);
  }
}
const response = (data: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      ...headers,
    },
  });
const bytes = (n: number) =>
  Array.from(crypto.getRandomValues(new Uint8Array(n)), (b) =>
    b.toString(16).padStart(2, '0')
  ).join('');
async function sha(text: string) {
  return Array.from(
    new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))),
    (b) => b.toString(16).padStart(2, '0')
  ).join('');
}
async function passwordHash(password: string, salt: string) {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  return Array.from(
    new Uint8Array(
      await crypto.subtle.deriveBits(
        {
          name: 'PBKDF2',
          salt: new TextEncoder().encode(salt),
          iterations: 100000,
          hash: 'SHA-256',
        },
        key,
        256
      )
    ),
    (b) => b.toString(16).padStart(2, '0')
  ).join('');
}
function equal(a: string, b: string) {
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  }
  return diff === 0;
}
export async function handleBusiness(
  request: Request,
  DB: D1Database,
  options: { appId: string; basePath: string; cookieName: string; config: BackendConfig }
): Promise<Response> {
  const { appId, basePath, cookieName, config } = options;
  const url = new URL(request.url);
  const path = url.pathname.slice(basePath.length) || '/';
  const token =
    request.headers
      .get('cookie')
      ?.split(';')
      .map((c) => c.trim())
      .find((c) => c.startsWith(cookieName + '='))
      ?.slice(cookieName.length + 1) || '';
  const cookie = (value: string, maxAge = 604800) =>
    `${cookieName}=${value}; HttpOnly; SameSite=Lax; Path=${basePath}; Max-Age=${maxAge}${url.protocol === 'https:' ? '; Secure' : ''}`;
  try {
    if (!config.enabled) {
      throw new BusinessError(404, '应用未启用后端');
    }
    let data: any = {};
    if (!['GET', 'HEAD'].includes(request.method)) {
      const origin = request.headers.get('origin');
      if (origin && origin !== url.origin) {
        throw new BusinessError(403, '请求来源不匹配');
      }
      if (!request.headers.get('content-type')?.includes('application/json')) {
        throw new BusinessError(415, '需要JSON请求');
      }
      const text = await request.text();
      if (text.length > 30000) {
        throw new BusinessError(413, '请求过大');
      }
      try {
        data = JSON.parse(text);
      } catch {
        throw new BusinessError(400, 'JSON无效');
      }
      if (!data || typeof data !== 'object' || Array.isArray(data)) {
        throw new BusinessError(400, '需要JSON对象');
      }
    }
    const tokenHash = token ? await sha(token) : '';
    const user = tokenHash
      ? await DB.prepare(
          'SELECT u.id,u.email,u.created_at FROM business_sessions s JOIN business_users u ON u.app_id=s.app_id AND u.id=s.user_id WHERE s.app_id=? AND s.token_hash=? AND s.expires_at>?'
        )
          .bind(appId, tokenHash, Date.now())
          .first<{ id: string; email: string; created_at: number }>()
      : null;
    if (path === '/auth/me' && request.method === 'GET') {
      return response({ user });
    }
    if (path === '/auth/logout' && request.method === 'POST') {
      if (tokenHash) {
        await DB.prepare('DELETE FROM business_sessions WHERE app_id=? AND token_hash=?')
          .bind(appId, tokenHash)
          .run();
      }
      return response({ ok: true }, 200, { 'set-cookie': cookie('', 0) });
    }
    if ((path === '/auth/register' || path === '/auth/login') && request.method === 'POST') {
      const email = typeof data.email === 'string' ? data.email.trim().toLowerCase() : '';
      const password = typeof data.password === 'string' ? data.password : '';
      if (
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
        email.length > 254 ||
        password.length < 12 ||
        password.length > 128
      ) {
        throw new BusinessError(400, '请输入有效邮箱及12–128位密码');
      }
      const period = Math.floor(Date.now() / 900000),
        ip = request.headers.get('cf-connecting-ip') || 'local';
      const limitKey = appId + ':' + (await sha(ip + ':' + email)) + ':' + period;
      await DB.prepare('INSERT OR IGNORE INTO business_rate_limits(key,count) VALUES(?,0)')
        .bind(limitKey)
        .run();
      const attempt = await DB.prepare(
        'UPDATE business_rate_limits SET count=count+1 WHERE key=? AND count<20 RETURNING count'
      )
        .bind(limitKey)
        .first();
      if (!attempt) {
        throw new BusinessError(429, '尝试过于频繁，请15分钟后再试');
      }
      let record = await DB.prepare(
        'SELECT id,email,created_at,password_hash,salt FROM business_users WHERE app_id=? AND email=?'
      )
        .bind(appId, email)
        .first<any>();
      if (path === '/auth/register') {
        if (record) {
          throw new BusinessError(409, '邮箱已注册，请登录');
        }
        const salt = bytes(16),
          hash = await passwordHash(password, salt);
        record = { id: crypto.randomUUID(), email, created_at: Date.now() };
        try {
          await DB.prepare(
            'INSERT INTO business_users(app_id,id,email,password_hash,salt,created_at) VALUES(?,?,?,?,?,?)'
          )
            .bind(appId, record.id, email, hash, salt, record.created_at)
            .run();
        } catch {
          throw new BusinessError(409, '邮箱已注册，请登录');
        }
      } else {
        const hash = await passwordHash(
          password,
          record?.salt || '00000000000000000000000000000000'
        );
        if (!record || !equal(hash, record.password_hash)) {
          throw new BusinessError(401, '邮箱或密码错误');
        }
      }
      const next = bytes(32);
      await DB.batch([
        DB.prepare('DELETE FROM business_sessions WHERE app_id=? AND token_hash=?').bind(
          appId,
          tokenHash
        ),
        DB.prepare(
          'INSERT INTO business_sessions(token_hash,app_id,user_id,expires_at) VALUES(?,?,?,?)'
        ).bind(await sha(next), appId, record.id, Date.now() + 604800000),
      ]);
      return response(
        { user: { id: record.id, email: record.email, created_at: record.created_at } },
        path === '/auth/register' ? 201 : 200,
        { 'set-cookie': cookie(next) }
      );
    }
    if (path === '/products' && request.method === 'GET') {
      const inventory = await DB.prepare(
        'SELECT product_id,remaining FROM business_inventory WHERE app_id=?'
      )
        .bind(appId)
        .all<{ product_id: string; remaining: number }>();
      const stock = new Map(inventory.results.map((r) => [r.product_id, r.remaining]));
      return response({
        currency: config.currency,
        products: config.products.map((p) => ({ ...p, stock: stock.get(p.id) ?? p.stock })),
      });
    }
    if (path === '/orders') {
      if (!user) {
        throw new BusinessError(401, '请先登录');
      }
      if (request.method === 'GET') {
        const rows = await DB.prepare(
          'SELECT id,items_json,total_cents,currency,status,created_at FROM business_orders WHERE app_id=? AND user_id=? ORDER BY created_at DESC LIMIT 100'
        )
          .bind(appId, user.id)
          .all<any>();
        return response({
          orders: rows.results.map((r) => ({
            id: r.id,
            items: JSON.parse(r.items_json),
            totalCents: r.total_cents,
            currency: r.currency,
            status: r.status,
            createdAt: r.created_at,
          })),
        });
      }
      if (request.method === 'POST') {
        if (typeof data.requestId !== 'string' || !/^[-\w]{12,100}$/.test(data.requestId)) {
          throw new BusinessError(400, '下单需要有效requestId，以避免重复订单');
        }
        if (!Array.isArray(data.items) || !data.items.length || data.items.length > 50) {
          throw new BusinessError(400, '订单商品无效');
        }
        const amounts = new Map<string, number>();
        for (const item of data.items) {
          if (
            typeof item.productId !== 'string' ||
            !Number.isSafeInteger(item.quantity) ||
            item.quantity < 1 ||
            item.quantity > 100
          ) {
            throw new BusinessError(400, '商品数量无效');
          }
          const count = (amounts.get(item.productId) || 0) + item.quantity;
          if (count > 100) {
            throw new BusinessError(400, '单品数量最多100');
          }
          amounts.set(item.productId, count);
        }
        const canonical = [...amounts].sort(([a], [b]) => a.localeCompare(b));
        const fingerprint = await sha(JSON.stringify(canonical));
        const existing = await DB.prepare(
          'SELECT id,items_json,total_cents,currency,status,created_at,fingerprint FROM business_orders WHERE app_id=? AND user_id=? AND request_key=?'
        )
          .bind(appId, user.id, data.requestId)
          .first<any>();
        if (existing) {
          if (existing.fingerprint !== fingerprint) {
            throw new BusinessError(409, '相同requestId不能用于不同订单');
          }
          return response({
            order: {
              id: existing.id,
              items: JSON.parse(existing.items_json),
              totalCents: existing.total_cents,
              currency: existing.currency,
              status: existing.status,
              createdAt: existing.created_at,
            },
            reused: true,
          });
        }
        const items = canonical.map(([productId, quantity]) => {
          const p = config.products.find((p) => p.id === productId);
          if (!p) {
            throw new BusinessError(400, '商品不存在');
          }
          return { productId, name: p.name, quantity, unitPriceCents: p.priceCents };
        });
        const total = items.reduce((n, i) => n + i.unitPriceCents * i.quantity, 0);
        if (!Number.isSafeInteger(total) || total > 1000000000) {
          throw new BusinessError(400, '订单总额超出限制');
        }
        const id = crypto.randomUUID(),
          createdAt = Date.now();
        try {
          await DB.batch([
            DB.prepare(
              'INSERT INTO business_orders(app_id,id,user_id,request_key,fingerprint,items_json,total_cents,currency,status,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)'
            ).bind(
              appId,
              id,
              user.id,
              data.requestId,
              fingerprint,
              JSON.stringify(items),
              total,
              config.currency,
              'created',
              createdAt
            ),
            ...items.flatMap((item) => {
              const p = config.products.find((p) => p.id === item.productId)!;
              return [
                DB.prepare(
                  'INSERT OR IGNORE INTO business_inventory(app_id,product_id,remaining) VALUES(?,?,?)'
                ).bind(appId, item.productId, p.stock),
                DB.prepare(
                  'UPDATE business_inventory SET remaining=remaining-? WHERE app_id=? AND product_id=?'
                ).bind(item.quantity, appId, item.productId),
              ];
            }),
          ]);
        } catch (e) {
          const replay = await DB.prepare(
            'SELECT id,fingerprint,items_json,total_cents,currency,status,created_at FROM business_orders WHERE app_id=? AND user_id=? AND request_key=?'
          )
            .bind(appId, user.id, data.requestId)
            .first<any>();
          if (replay?.fingerprint === fingerprint) {
            return response({
              order: {
                id: replay.id,
                items: JSON.parse(replay.items_json),
                totalCents: replay.total_cents,
                currency: replay.currency,
                status: replay.status,
                createdAt: replay.created_at,
              },
              reused: true,
            });
          }
          throw new BusinessError(409, '库存不足或订单已变化，请刷新商品后重试');
        }
        return response(
          {
            order: {
              id,
              items,
              totalCents: total,
              currency: config.currency,
              status: 'created',
              createdAt,
            },
            notice: '订单已创建，尚未接入在线支付',
          },
          201
        );
      }
    }
    throw new BusinessError(404, '业务接口不存在');
  } catch (e) {
    return response(
      { error: e instanceof BusinessError ? e.message : '业务服务暂时不可用' },
      e instanceof BusinessError ? e.status : 500
    );
  }
}
