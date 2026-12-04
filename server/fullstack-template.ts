import type { Files } from './project-engine';
import { validateBackendConfig, type BackendConfig } from './business-runtime';
import runtimeSource from '../dist/business-runtime-source.txt';
import schema from '../drizzle/0004_business.sql';
export function backendConfig(files: Files): BackendConfig | null {
  try {
    return files['app/backend.json']
      ? validateBackendConfig(JSON.parse(files['app/backend.json']))
      : null;
  } catch {
    return null;
  }
}
export function managedBackendPath(path: string) {
  return (
    path.startsWith('server/') ||
    path.startsWith('migrations/') ||
    path === 'wrangler.toml' ||
    path === 'app/backend.json' ||
    path === 'BACKEND-API.md' ||
    path === 'PROJECT-PLAN.md' ||
    path === 'src/lib/backend.ts'
  );
}
export function installBackend(files: Files, value: any): Files {
  const config = validateBackendConfig(value);
  const next = { ...files };
  next['app/backend.json'] = JSON.stringify(config, null, 2);
  next['server/runtime.ts'] = runtimeSource;
  next['server/index.ts'] =
    `import {handleBusiness,validateBackendConfig} from './runtime';\nimport settings from '../app/backend.json';\nexport default {async fetch(request:Request,env:any){const path=new URL(request.url).pathname;if(path.startsWith('/api/'))return handleBusiness(request,env.DB,{appId:'app',basePath:'/api',cookieName:'app_session',config:validateBackendConfig(settings)});return env.ASSETS.fetch(request);}};\n`;
  next['migrations/0001_business.sql'] = schema;
  next['wrangler.toml'] =
    'name = "generated-fullstack-app"\nmain = "server/index.ts"\ncompatibility_date = "2025-04-01"\n[assets]\ndirectory = "./dist/client"\nbinding = "ASSETS"\nnot_found_handling = "single-page-application"\nrun_worker_first = true\n[[d1_databases]]\nbinding = "DB"\ndatabase_name = "generated-app"\ndatabase_id = "local-generated-app"\nmigrations_dir = "migrations"\n';
  const pkg = JSON.parse(next['package.json']);
  pkg.scripts = {
    ...pkg.scripts,
    dev: 'npm run build && wrangler dev --ip 127.0.0.1 --port 8788',
    'db:migrate': 'wrangler d1 migrations apply DB --local',
    'dev:frontend': 'vite',
  };
  pkg.devDependencies = { ...pkg.devDependencies, wrangler: '^4.171.0' };
  pkg.engines = { ...pkg.engines, node: '>=22.22.1' };
  next['package.json'] = JSON.stringify(pkg, null, 2);
  next['vite.config.ts'] =
    "import {defineConfig} from 'vite';\nimport {fileURLToPath,URL} from 'node:url';\nexport default defineConfig({build:{outDir:'dist/client'},resolve:{alias:{'@':fileURLToPath(new URL('./src',import.meta.url))}}});\n";
  next['src/lib/backend.ts'] =
    `async function request<T=any>(path:string,method='GET',body?:unknown):Promise<T>{const bridge=(window as any).backend;if(bridge&&parent!==window)return bridge.request(path,method,body);const response=await fetch('/api'+path,{method,credentials:'same-origin',headers:{'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});const result=await response.json();if(!response.ok)throw Error(result.error||'请求失败');return result;}\nexport const backend={request,me:()=>request('/auth/me'),register:(email:string,password:string)=>request('/auth/register','POST',{email,password}),login:(email:string,password:string)=>request('/auth/login','POST',{email,password}),logout:()=>request('/auth/logout','POST',{}),products:()=>request('/products'),orders:()=>request('/orders'),createOrder:(items:{productId:string;quantity:number}[],requestId:string=crypto.randomUUID())=>request('/orders','POST',{items,requestId})};\n`;
  next['BACKEND-API.md'] =
    '# Real backend API\n\nReact + Worker + D1. Import {backend} from "@/lib/backend".\n\n- await backend.me() => {user:null|{id,email}}\n- await backend.register(email,password), backend.login(email,password) => {user}; password12–128 chars; registration also signs in.\n- await backend.logout()\n- await backend.products() => {currency,products:[{id,name,description,priceCents,stock}]}\n- await backend.createOrder([{productId,quantity}],requestId) => {order:{id,items,totalCents,currency,status,createdAt}}; status created means NOT PAID. requestId stays the same across retries to prevent duplicates.\n- await backend.orders() => {orders:[...]}, only current user records.\n\nSessions use HttpOnly cookies; passwords salted PBKDF2; server validates catalog prices and inventory. Inventory initializes on first order and persists across project source versions. No online payment/email verification/password reset/admin panel in this version. Studio preview uses per-project namespaces and the same runtime source exported here. Do not replace these calls with localStorage or fake success.\n';
  next['README.md'] =
    '# Generated full-stack application\n\nReact + TypeScript + Cloudflare Worker + D1. Requires Node 22.22.1+ (Node 24 recommended).\n\n1. npm install\n2. npm run db:migrate\n3. npm run dev\n\nOpen http://127.0.0.1:8788. npm run build produces dist/client. Worker serves static assets and /api. No account is required for Studio; business accounts belong to this generated app.\n\nBefore deploying independently, create a D1 database and replace the placeholder database_id in wrangler.toml. No deploy is performed by npm run dev. Backend contract and limitations: BACKEND-API.md. Source plan: PROJECT-PLAN.md. Assets and font licenses: ASSET-LICENSES.md if present.\n';
  return next;
}
