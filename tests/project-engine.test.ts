import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildProject, starterFiles, applyFiles, stripBackend } from '../server/project-engine.ts';

test('compiles real React project, links relative TSX and CSS, keeps source files separate', () => {
  const files = applyFiles(starterFiles(), [
    {
      path: 'src/App.tsx',
      content:
        "import {Menu} from './components/Menu'; export default function App(){return <Menu/>}",
    },
    {
      path: 'src/components/Menu.tsx',
      content: 'export function Menu(){return <button>菜单</button>}',
    },
  ]);
  const result = buildProject(files);
  assert.match(result.html, /<div id="root"/);
  assert.match(result.code, /菜单/);
  assert.ok(result.modules.includes('src/components/Menu.tsx'));
  assert.ok(files['package.json']);
  assert.ok(files['vite.config.ts']);
});
test('rejects traversal, secret files, missing imports and syntax errors', () => {
  assert.throws(() => applyFiles(starterFiles(), [{ path: '../escape.ts', content: 'x' }]), /路径/);
  assert.throws(() => applyFiles(starterFiles(), [{ path: '.env', content: 'key' }]), /路径/);
  assert.throws(
    () =>
      buildProject({
        ...starterFiles(),
        'src/App.tsx': "import x from './missing'; export default x",
      }),
    /missing/
  );
  assert.throws(
    () => buildProject({ ...starterFiles(), 'src/App.tsx': 'export default function {' }),
    /src\/App.tsx/
  );
});

test('HTML assembly preserves JavaScript replacement tokens verbatim', async () => {
  const files = {
    ...starterFiles(),
    'src/App.tsx': `export default function App(){return <p>{'literal$&'}</p>}`,
  };
  const runtime = `window.token="$& $' $\u0060";`;
  const result = buildProject(files, runtime);
  assert.ok(result.code.includes(runtime));
  assert.ok(result.code.includes('literal$&'));
  const { gunzipSync } = await import('fflate');
  const encoded = result.html.match(
    /id="studio-bundle" type="application\/octet-stream">([^<]+)/
  )![1];
  assert.equal(
    new TextDecoder().decode(gunzipSync(Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0)))),
    result.code
  );
});

test('resolves local font CSS imports while rejecting remote CSS', () => {
  const files = {
    ...starterFiles(),
    'src/index.css': "@import './assets/font-test.css';\nbody{color:#222}",
    'src/assets/font-test.css': '@font-face{font-family:Demo;src:url(data:font/woff2;base64,AAAA)}',
  };
  assert.ok(buildProject(files).modules.includes('src/assets/font-test.css'));
  assert.throws(
    () => buildProject({ ...files, 'src/index.css': "@import 'https://paid.example/font.css';" }),
    /远程|依赖/
  );
});

test('explicit frontend downgrade removes backend runtime/config but retains frontend source', () => {
  const files = {
    ...starterFiles(),
    'app/backend.json': '{}',
    'server/index.ts': 'runtime',
    'migrations/0001.sql': 'SQL',
    'wrangler.toml': 'config',
    'src/lib/backend.ts': 'sdk',
  };
  const next = stripBackend(files);
  assert.equal(next['app/backend.json'], undefined);
  assert.equal(next['server/index.ts'], undefined);
  assert.equal(next['src/lib/backend.ts'], undefined);
  assert.ok(next['src/App.tsx']);
  assert.equal(JSON.parse(next['package.json']).scripts.dev, 'vite');
});

test('permits licensed assets beyond old frontend budget and keeps an overall bound', () => {
  const files = { ...starterFiles(), 'src/assets/font-demo.css': 'a'.repeat(650000) };
  assert.ok(
    applyFiles(files, [{ path: 'src/components/Test.tsx', content: 'export const Test=()=>null;' }])
  );
  assert.throws(
    () => applyFiles({ ...files, 'src/assets/image.ts': 'b'.repeat(600000) }, []),
    /1.2MB/
  );
});

test('rejects missing HTML injection anchors or root instead of reporting an empty build', () => {
  const template = starterFiles()['index.html'];
  for (const html of [
    '<div id="root"></div>',
    template.replace('</body>', ''),
    template.replace('</head>', ''),
    template.replace('id="root"', 'id="other"'),
    template.replace('</body>', '<!-- </body> -->'),
  ]) {
    assert.throws(
      () => buildProject({ ...starterFiles(), 'index.html': html }),
      /index.html.*root/
    );
  }
  const built = buildProject({
    ...starterFiles(),
    'index.html': template.replace('</body>', '</body >').replace('</head>', '</head >'),
  });
  assert.match(built.html, /studio-bundle/);
  assert.match(built.html, /<style>/);
});

test('examines actual dependency expressions while allowing code examples in strings and comments', () => {
  const source = `
// require('unsupported-comment') and import('unsupported-comment')
const examples = ["require('axios')", 'import(foo)', \`require('template-example')\`];
export default function App(){return <p>{examples.join(' ')}</p>}
`;
  assert.match(buildProject({ ...starterFiles(), 'src/App.tsx': source }).code, /axios/);
  for (const code of [
    "import axios from 'axios'; export default axios",
    "const axios = require('axios'); export default axios",
  ]) {
    assert.throws(
      () => buildProject({ ...starterFiles(), 'src/App.tsx': code }),
      /不支持的依赖 axios/
    );
  }
  assert.throws(
    () => buildProject({ ...starterFiles(), 'src/App.tsx': "export default import('./App')" }),
    /不支持动态 import/
  );
  assert.throws(
    () =>
      buildProject({
        ...starterFiles(),
        'src/App.tsx': "const name='react'; export default require(name)",
      }),
    /require 仅支持静态字符串/
  );
});
