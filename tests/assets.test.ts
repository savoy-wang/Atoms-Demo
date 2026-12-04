import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  findPhotos,
  PHOTO_CATALOG,
  FONT_CATALOG,
  installAsset,
  assetManifest,
} from '../server/assets.ts';
import { starterFiles, buildProject } from '../server/project-engine.ts';
test('asset search returns only no-cost licensed catalogue entries', () => {
  assert.ok(findPhotos('咖啡 coffee').length);
  for (const p of PHOTO_CATALOG) {
    assert.equal(p.cost, 0);
    assert.ok(p.licenseUrl.startsWith('https://www.pexels.com/'));
    assert.ok(p.sourceUrl);
    assert.ok(p.author);
  }
  for (const f of FONT_CATALOG) {
    assert.equal(f.license, 'SIL OFL 1.1');
    assert.equal(f.cost, 0);
  }
});
test('unknown assets are rejected; installed image retains provenance and compiles', async () => {
  await assert.rejects(
    () => installAsset(starterFiles(), { kind: 'image', id: 'https://evil.example/test' }, fetch),
    /素材/
  );
  const fake: typeof fetch = async (_input, init) => {
    assert.equal(init?.redirect, 'manual');
    return new Response(new Uint8Array([255, 216, 255, 217]), {
      headers: { 'content-type': 'image/jpeg' },
    });
  };
  const result = await installAsset(
    starterFiles(),
    { kind: 'image', id: PHOTO_CATALOG[0].id },
    fake
  );
  assert.equal(assetManifest(result.files).length, 1);
  assert.ok(result.files['ASSET-LICENSES.md'].includes('Pexels'));
  assert.ok(result.files[result.path].includes('data:image/jpeg;base64,'));
  const built = buildProject({
    ...result.files,
    'src/App.tsx': `import image from './assets/${PHOTO_CATALOG[0].id}';export default function App(){return <img src={image} alt="咖啡"/>}`,
  });
  assert.match(built.code, /data:image\/jpeg;base64/);
});

test('font install embeds a no-cost font and exports its original OFL text', async () => {
  const license = 'Copyright Font Authors\nSIL OPEN FONT LICENSE Version 1.1';
  const fake: typeof fetch = async (input, init) => {
    assert.equal(init?.redirect, 'manual');
    const url = String(input);
    if (url.endsWith('/400.css')) {
      return new Response(
        "@font-face{font-family:'DM Sans';src:url(./files/dm.woff2) format('woff2');unicode-range:U+0000-00FF;}"
      );
    }
    if (url.endsWith('.woff2')) {
      return new Response(new Uint8Array([119, 79, 70, 50]), {
        headers: { 'content-type': 'font/woff2' },
      });
    }
    return new Response(license);
  };
  const result = await installAsset(
    starterFiles(),
    { kind: 'font', id: 'dm-sans', text: 'Cafe' },
    fake
  );
  assert.equal(result.files['licenses/dm-sans-OFL.txt'], license);
  assert.match(result.files[result.path], /data:font\/woff2;base64/);
  assert.equal(assetManifest(result.files)[0].cost, 0);
  assert.ok(result.files['ASSET-LICENSES.md'].includes('SIL OFL'));
});
