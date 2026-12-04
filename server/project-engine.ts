import { gzipSync } from 'fflate';
import { transform } from 'sucrase';
import { parse, type Node } from 'acorn';
export type Files = Record<string, string>;
export type FileChange = { path: string; content: string };
export function safePath(path: string) {
  if (
    !/^(?:src\/[\w./-]+\.(?:tsx?|jsx?|css|json|svg)|public\/[\w./-]+\.(?:svg|json)|index\.html|package\.json|tsconfig\.json|vite\.config\.ts|README\.md|ASSET-LICENSES\.md|DESIGN-BRIEF\.md|licenses\/[\w.-]+\.txt|server\/[\w./-]+\.ts|migrations\/[\w.-]+\.sql|app\/backend\.json|wrangler\.toml|BACKEND-API\.md|PROJECT-PLAN\.md)$/.test(
      path
    ) ||
    path.includes('..') ||
    path.includes('//')
  ) {
    throw Error('不允许的文件路径：' + path);
  }
  return path;
}
export function starterFiles(): Files {
  return {
    'package.json': JSON.stringify(
      {
        name: 'generated-app',
        version: '1.0.0',
        private: true,
        type: 'module',
        scripts: { dev: 'vite', build: 'tsc && vite build', preview: 'vite preview' },
        dependencies: { react: '^19.0.0', 'react-dom': '^19.0.0', 'lucide-react': '^0.468.0' },
        devDependencies: {
          vite: '^6.0.0',
          typescript: '^5.7.0',
          '@types/react': '^19.0.0',
          '@types/react-dom': '^19.0.0',
        },
      },
      null,
      2
    ),
    'index.html':
      '<!doctype html><html lang="zh-CN"><head><meta charset="UTF-8"/><meta name="viewport" content="width=device-width,initial-scale=1.0"/><title>我的应用</title></head><body><div id="root"></div><script type="module" src="/src/main.tsx"></script></body></html>',
    'vite.config.ts':
      "import {defineConfig} from 'vite';\nimport {fileURLToPath,URL} from 'node:url';\nexport default defineConfig({resolve:{alias:{'@':fileURLToPath(new URL('./src',import.meta.url))}}});\n",
    'tsconfig.json': JSON.stringify(
      {
        compilerOptions: {
          target: 'ES2022',
          lib: ['ES2022', 'DOM', 'DOM.Iterable'],
          module: 'ESNext',
          moduleResolution: 'Bundler',
          jsx: 'react-jsx',
          strict: false,
          skipLibCheck: true,
          noEmit: true,
          allowImportingTsExtensions: true,
          resolveJsonModule: true,
          allowSyntheticDefaultImports: true,
          esModuleInterop: true,
          baseUrl: '.',
          paths: { '@/*': ['src/*'] },
        },
        include: ['src'],
      },
      null,
      2
    ),
    'src/main.tsx':
      "import React from 'react';\nimport {createRoot} from 'react-dom/client';\nimport App from './App';\nimport './index.css';\ncreateRoot(document.getElementById('root')!).render(<App/>);\n",
    'src/App.tsx': 'export default function App(){return null;}\n',
    'src/index.css':
      '*{box-sizing:border-box}body{margin:0;font-family:system-ui,sans-serif}button,input,textarea{font:inherit}\n',
    'src/lib/storage.ts': `const namespace='generated-app:';\nexport function load<T>(key:string,fallback:T):T {try{const store=(window as any).storage;if(store)return store.get(key,fallback);return JSON.parse(localStorage.getItem(namespace+key)||'null')??fallback;}catch{return fallback;}}\nexport function save(key:string,value:unknown){const store=(window as any).storage;if(store)store.set(key,value);else localStorage.setItem(namespace+key,JSON.stringify(value));}\n`,
    'README.md':
      '# Generated application\n\nRun `npm install` then `npm run dev`. Build with `npm run build`.\n\nReact + TypeScript + Vite. App data uses the Studio storage bridge in preview, and localStorage when running independently.\n',
  };
}
export function applyFiles(files: Files, changes: FileChange[]): Files {
  if (!Array.isArray(changes) || changes.length > 60) {
    throw Error('一次最多写入60个文件');
  }
  const next = { ...files };
  for (const file of changes) {
    safePath(file.path);
    if (
      typeof file.content !== 'string' ||
      file.content.length > (file.path.startsWith('src/assets/') ? 240000 : 100000)
    ) {
      throw Error('文件内容无效或超过100KB：' + file.path);
    }
    next[file.path] = file.content;
  }
  if (Object.keys(next).length > 80 || JSON.stringify(next).length > 1200000) {
    throw Error('工程总量超过1.2MB，请减少图片或字体素材后再构建');
  }
  return next;
}
const PACKAGES = ['react', 'react-dom', 'react-dom/client', 'react/jsx-runtime', 'lucide-react'];
export function resolveImport(from: string, specifier: string, files: Files) {
  if (PACKAGES.includes(specifier)) {
    return specifier;
  }
  let path = specifier.startsWith('@/')
    ? 'src/' + specifier.slice(2)
    : specifier.startsWith('.')
      ? from.split('/').slice(0, -1).join('/') + '/' + specifier
      : '';
  if (!path) {
    throw Error(`${from}: 不支持的依赖 ${specifier}。当前支持 React、ReactDOM 和 Lucide。`);
  }
  const parts: string[] = [];
  for (const p of path.split('/')) {
    if (p === '..') {
      parts.pop();
    } else if (p && p !== '.') {
      parts.push(p);
    }
  }
  path = parts.join('/');
  for (const candidate of [
    path,
    ...[
      '.tsx',
      '.ts',
      '.jsx',
      '.js',
      '.css',
      '.json',
      '.svg',
      '/index.tsx',
      '/index.ts',
      '/index.jsx',
      '/index.js',
    ].map((e) => path + e),
  ]) {
    if (Object.hasOwn(files, candidate)) {
      return candidate;
    }
  }
  throw Error(`${from}: 找不到模块 ${specifier}`);
}
export function buildProject(files: Files, runtime = '') {
  for (const path of Object.keys(files)) {
    safePath(path);
  }
  for (const key of ['package.json', 'index.html', 'src/main.tsx', 'src/App.tsx']) {
    if (!files[key]) {
      throw Error('项目缺少 ' + key);
    }
  }
  try {
    JSON.parse(files['package.json']);
  } catch {
    throw Error('package.json 格式无效');
  }
  // Explicit anchors keep a successful build from silently omitting styles or startup code.
  const scaffold = files['index.html']
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '');
  if (
    !/<head\b[^>]*>/i.test(scaffold) ||
    !/<\/head\s*>/i.test(scaffold) ||
    !/<body\b[^>]*>/i.test(scaffold) ||
    !/<\/body\s*>/i.test(scaffold) ||
    !/<[a-z][^>]*\sid\s*=\s*(?:"root"|'root'|root(?=[\s>]))[^>]*>/i.test(scaffold)
  ) {
    throw Error('index.html 需要完整的 <head>...</head>、<body>...</body> 和 id="root" 挂载元素');
  }
  const modules: string[] = [],
    factories: string[] = [],
    css: string[] = [];
  const visit = (path: string) => {
    if (modules.includes(path)) {
      return;
    }
    modules.push(path);
    const source = files[path];
    if (path.endsWith('.css')) {
      let styles = source;
      styles = styles.replace(
        /@import\s+(?:url\(['"]?([^'")]+)['"]?\)|['"]([^'"]+)['"])\s*;/gi,
        (_match, a, b) => {
          const spec = a || b;
          const resolved = resolveImport(path, spec, files);
          if (!resolved.endsWith('.css')) {
            throw Error('CSS仅能引用本地CSS');
          }
          visit(resolved);
          return '';
        }
      );
      if (/@import|url\s*\(\s*['"]?https?:/i.test(styles)) {
        throw Error(path + ': 预览不允许远程样式资源');
      }
      css.push(styles);
      factories.push(`${JSON.stringify(path)}:function(require,module){module.exports={};}`);
      return;
    }
    if (path.endsWith('.json') || path.endsWith('.svg')) {
      factories.push(
        `${JSON.stringify(path)}:function(require,module){module.exports=${path.endsWith('.json') ? JSON.stringify(JSON.parse(source)) : JSON.stringify('data:image/svg+xml,' + encodeURIComponent(source))};}`
      );
      return;
    }
    let code: string;
    try {
      code = transform(source, {
        transforms: ['typescript', 'jsx', 'imports'],
        jsxRuntime: 'automatic',
        production: true,
        preserveDynamicImport: true,
        filePath: path,
      }).code;
    } catch (e) {
      throw Error(`${path}: ${(e as Error).message}`, { cause: e });
    }
    const specs = new Set<string>();
    const inspect = (node: Node) => {
      if (node.type === 'ImportExpression') {
        throw Error(path + ': 请使用静态 import，不支持动态 import');
      }
      const expression = node as Node & {
        callee?: { type: string; name?: string };
        arguments?: { type: string; value?: unknown }[];
      };
      if (
        node.type === 'CallExpression' &&
        expression.callee?.type === 'Identifier' &&
        expression.callee.name === 'require'
      ) {
        const args = expression.arguments || [];
        if (args.length !== 1 || args[0].type !== 'Literal' || typeof args[0].value !== 'string') {
          throw Error(path + ': require 仅支持静态字符串依赖');
        }
        specs.add(args[0].value);
      }
      for (const value of Object.values(node)) {
        for (const child of Array.isArray(value) ? value : [value]) {
          if (child && typeof child === 'object' && typeof child.type === 'string') {
            inspect(child as Node);
          }
        }
      }
    };
    try {
      inspect(parse(code, { ecmaVersion: 'latest', sourceType: 'script' }));
    } catch (e) {
      throw Error(`${path}: ${(e as Error).message}`, { cause: e });
    }
    const deps: Record<string, string> = {};
    for (const spec of specs) {
      const resolved = resolveImport(path, spec, files);
      deps[spec] = resolved;
      if (!PACKAGES.includes(resolved)) {
        visit(resolved);
      }
    }
    factories.push(
      `${JSON.stringify(path)}:function(__require,module,exports){const require=(s)=>__require((${JSON.stringify(deps)})[s]||s);\n${code}\n}`
    );
  };
  visit('src/main.tsx');
  if (files['app/backend.json'] && !modules.includes('src/lib/backend.ts')) {
    throw Error('全栈工程必须调用真实后端SDK，不能以本地状态模拟注册、登录或下单');
  }
  const linked = `(()=>{const external=window.__studioRuntime;const factories={${factories.join(',\n')}};const cache={};const require=(id)=>{if(external&&Object.prototype.hasOwnProperty.call(external,id))return external[id];if(cache[id])return cache[id].exports;if(!factories[id])throw Error('找不到模块 '+id);const module={exports:{}};cache[id]=module;factories[id](require,module,module.exports);return module.exports;};require('src/main.tsx');})();`;
  const code = runtime + '\n;' + linked;
  const packed = gzipSync(new TextEncoder().encode(code));
  let binary = '';
  for (let i = 0; i < packed.length; i += 8192) {
    binary += String.fromCharCode(...packed.subarray(i, i + 8192));
  }
  const encoded = btoa(binary);
  const boot = `<script id="studio-bundle" type="application/octet-stream">${encoded}</script><script type="module">try{const bytes=Uint8Array.from(atob(document.getElementById('studio-bundle').textContent),c=>c.charCodeAt(0));const code=await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).text();const script=document.createElement('script');script.textContent=code;document.body.append(script);}catch(e){document.getElementById('root').textContent='应用启动失败：'+e.message;parent.postMessage({type:'studio:error',message:e.message},'*');}</script>`;
  const html = scaffold
    .replace(
      /<\/head\s*>/i,
      () => `<style>${css.join('\n').replace(/<\/style/gi, '<\\/style')}</style></head>`
    )
    .replace(/<\/body\s*>/i, () => boot + '</body>');
  if (html.length + JSON.stringify(files).length > 1850000) {
    throw Error('源码与构建产物合计超出数据库大小限制，请减少图片数量或字体子集');
  }
  if (html.length > 1900000) {
    throw Error('构建产物超过1.9MB限制');
  }
  return {
    html,
    code,
    modules,
    log: `构建成功：${modules.length} 个源码模块，${css.length} 个样式文件。已编译 TS/TSX、解析依赖并打包 React 运行时。`,
  };
}

export function stripBackend(files: Files): Files {
  const next = { ...files };
  for (const path of Object.keys(next)) {
    if (
      path.startsWith('server/') ||
      path.startsWith('migrations/') ||
      ['app/backend.json', 'wrangler.toml', 'BACKEND-API.md', 'src/lib/backend.ts'].includes(path)
    ) {
      delete next[path];
    }
  }
  const pkg = JSON.parse(next['package.json']);
  pkg.scripts = {
    ...pkg.scripts,
    dev: 'vite',
    build: 'tsc && vite build',
    preview: 'vite preview',
  };
  delete pkg.scripts['db:migrate'];
  delete pkg.scripts['dev:frontend'];
  if (pkg.devDependencies) {
    delete pkg.devDependencies.wrangler;
  }
  next['package.json'] = JSON.stringify(pkg, null, 2);
  next['vite.config.ts'] = starterFiles()['vite.config.ts'];
  return next;
}
