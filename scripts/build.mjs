import { build } from 'esbuild';
import { mkdir, writeFile, readFile, copyFile } from 'node:fs/promises';
await mkdir('dist/client', { recursive: true });
await mkdir('dist/server', { recursive: true });
await mkdir('dist/.openai', { recursive: true });
await build({
  entryPoints: ['server/business-runtime.ts'],
  bundle: true,
  minify: false,
  format: 'esm',
  target: 'es2022',
  outfile: 'dist/business-runtime-source.txt',
});
await build({
  entryPoints: ['src/preview-runtime.ts'],
  bundle: true,
  minify: true,
  format: 'iife',
  outfile: 'dist/preview-runtime.js',
  define: { 'process.env.NODE_ENV': '"production"' },
});
await copyFile('dist/preview-runtime.js', 'dist/preview-runtime.txt');
await build({
  entryPoints: ['src/main.tsx'],
  bundle: true,
  minify: true,
  outfile: 'dist/client/app.js',
  define: { 'process.env.NODE_ENV': '"production"' },
  jsx: 'automatic',
});
const js = await readFile('dist/client/app.js', 'utf8');
const css = await readFile('dist/client/app.css', 'utf8');
await writeFile(
  'dist/client/index.html',
  `<!doctype html><html lang="zh-CN"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="description" content="用自然语言构建应用。DeepSeek 驱动，实时预览、持续修改与版本管理。"><title>Atoms Studio · 让想法运行起来</title><style>${css}</style></head><body><div id="root"></div><script type="module">${js.replace(/<\/script/gi, '<\\/script')}</script></body></html>`
);
await build({
  entryPoints: ['server/index.ts'],
  bundle: true,
  minify: true,
  format: 'esm',
  target: 'es2022',
  outfile: 'dist/server/index.js',
  loader: { '.html': 'text', '.txt': 'text', '.sql': 'text' },
});
await copyFile('.openai/hosting.json', 'dist/.openai/hosting.json');
console.log('Built React client + Worker API');
