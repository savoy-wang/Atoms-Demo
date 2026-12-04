import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateHtml, extractHtml } from '../server/generator.ts';
import { previewDocument } from '../server/preview.ts';

test('model code extraction accepts fences but rejects missing document/scripts', () => {
  const html =
    '<!doctype html><html><head><title>App</title></head><body><button>Go</button><script>let n=0</script></body></html>';
  assert.equal(extractHtml('```html\n' + html + '\n```'), html);
  assert.deepEqual(validateHtml(html), []);
  assert.ok(validateHtml('<div>static</div>').length);
  assert.ok(validateHtml(html.replace('let n=0', 'const =')).length);
});

test('preview imposes CSP and installs storage bridge before generated scripts', () => {
  const out = previewDocument(
    '<!doctype html><html><head></head><body><script>window.x=1</script></body></html>',
    { x: 1 }
  );
  assert.match(out, /connect-src data:/);
  assert.match(out, /window\.storage/);
  assert.ok(out.indexOf('window.storage') < out.indexOf('window.x=1'));
  assert.ok(
    !previewDocument('<html><head></head><body></body></html>', {
      x: '</script><script>bad()',
    }).includes('</script><script>bad()')
  );
});

test('preview restores angle brackets without corrupting persisted JSON', async () => {
  const { runInNewContext } = await import('node:vm');
  const document = previewDocument('<html><body></body></html>', { text: 'a<b </script> café' });
  const script = document.match(/<script>([\s\S]*?)<\/script>/)![1];
  const window: any = { addEventListener() {} };
  runInNewContext(script, {
    window,
    parent: { postMessage() {} },
    document: { addEventListener() {} },
  });
  assert.equal(window.storage.get('text'), 'a<b </script> café');
});

test('hosting manifest declares D1 binding as a string', async () => {
  const { readFile } = await import('node:fs/promises');
  const manifest = JSON.parse(await readFile('.openai/hosting.json', 'utf8'));
  assert.equal(manifest.d1, 'DB');
});

test('refresh is protected until the parent acknowledges durable local staging', async () => {
  const { runInNewContext } = await import('node:vm');
  const listeners: Record<string, (event: any) => void> = {};
  const sent: any[] = [];
  const parent = { postMessage: (message: any) => sent.push(message) };
  const window: any = {
    addEventListener: (name: string, fn: (event: any) => void) => {
      listeners[name] = fn;
    },
  };
  const script = previewDocument('<html></html>').match(/<script>([\s\S]*?)<\/script>/)![1];
  runInNewContext(script, { window, parent, document: { addEventListener() {} } });
  window.storage.set('tasks', ['new task']);
  let blocked = false;
  listeners.beforeunload({
    preventDefault() {
      blocked = true;
    },
  });
  assert.equal(blocked, true);
  listeners.message({ source: {}, data: { type: 'studio:store-staged', id: sent[0].id } });
  blocked = false;
  listeners.beforeunload({
    preventDefault() {
      blocked = true;
    },
  });
  assert.equal(blocked, true, 'foreign window cannot acknowledge saving');
  listeners.message({ source: parent, data: { type: 'studio:store-staged', id: sent[0].id } });
  blocked = false;
  listeners.beforeunload({
    preventDefault() {
      blocked = true;
    },
  });
  assert.equal(blocked, false);
});
