import type { Files } from './project-engine';
export type Asset = {
  id: string;
  kind: 'image' | 'font';
  title: string;
  cost: 0;
  license: string;
  licenseUrl: string;
  sourceUrl: string;
  author: string;
  path?: string;
  family?: string;
  sha256?: string;
  downloadedAt?: string;
  subsetText?: string;
};
export const PHOTO_CATALOG: Asset[] = [
  {
    id: 'coffee-latte',
    kind: 'image',
    title: '咖啡拉花与陶瓷杯 · coffee latte cafe',
    cost: 0,
    license: 'Pexels License',
    licenseUrl: 'https://www.pexels.com/license/',
    sourceUrl: 'https://www.pexels.com/photo/302899/',
    author: 'Pexels contributor — see source page',
  },
  {
    id: 'cafe-interior',
    kind: 'image',
    title: '咖啡馆室内空间 · cafe coffee interior restaurant',
    cost: 0,
    license: 'Pexels License',
    licenseUrl: 'https://www.pexels.com/license/',
    sourceUrl: 'https://www.pexels.com/photo/1855214/',
    author: 'Pexels contributor — see source page',
  },
  {
    id: 'restaurant-interior',
    kind: 'image',
    title: '餐厅空间 · restaurant food dining interior',
    cost: 0,
    license: 'Pexels License',
    licenseUrl: 'https://www.pexels.com/license/',
    sourceUrl: 'https://www.pexels.com/photo/260922/',
    author: 'Pexels contributor — see source page',
  },
  {
    id: 'green-forest',
    kind: 'image',
    title: '森林绿意 · forest nature green outdoor travel',
    cost: 0,
    license: 'Pexels License',
    licenseUrl: 'https://www.pexels.com/license/',
    sourceUrl: 'https://www.pexels.com/photo/247431/',
    author: 'Pexels contributor — see source page',
  },
  {
    id: 'home-workspace',
    kind: 'image',
    title: '工作室书桌 · workspace office desk productivity studio',
    cost: 0,
    license: 'Pexels License',
    licenseUrl: 'https://www.pexels.com/license/',
    sourceUrl: 'https://www.pexels.com/photo/667838/',
    author: 'Pexels contributor — see source page',
  },
];
export const FONT_CATALOG: Asset[] = [
  {
    id: 'noto-serif-sc',
    kind: 'font',
    title: '中文衬线标题 · Noto Serif SC',
    family: 'Noto Serif SC',
    cost: 0,
    license: 'SIL OFL 1.1',
    licenseUrl: 'https://raw.githubusercontent.com/google/fonts/main/ofl/notoserifsc/OFL.txt',
    sourceUrl: 'https://github.com/google/fonts/tree/main/ofl/notoserifsc',
    author: 'Google / Noto font project',
  },
  {
    id: 'dm-sans',
    kind: 'font',
    title: '现代无衬线 · DM Sans',
    family: 'DM Sans',
    cost: 0,
    license: 'SIL OFL 1.1',
    licenseUrl: 'https://raw.githubusercontent.com/google/fonts/main/ofl/dmsans/OFL.txt',
    sourceUrl: 'https://github.com/google/fonts/tree/main/ofl/dmsans',
    author: 'The DM Sans Project Authors',
  },
];
const imageIds: Record<string, number> = {
  'coffee-latte': 302899,
  'cafe-interior': 1855214,
  'restaurant-interior': 260922,
  'green-forest': 247431,
  'home-workspace': 667838,
};
export function findPhotos(query: string) {
  const words = query
    .toLowerCase()
    .split(/[\s,，]+/)
    .filter(Boolean);
  const tokens = words.flatMap((w) =>
    /咖啡/.test(w)
      ? [w, 'coffee', 'cafe']
      : /餐厅|美食/.test(w)
        ? [w, 'restaurant']
        : /工作|办公|效率/.test(w)
          ? [w, 'workspace']
          : /自然|旅游|户外/.test(w)
            ? [w, 'nature']
            : w
  );
  return PHOTO_CATALOG.map((item) => ({
    item,
    score: tokens.filter((w) => item.title.toLowerCase().includes(w)).length,
  }))
    .filter((x) => !tokens.length || x.score)
    .sort((a, b) => b.score - a.score)
    .map((x) => x.item);
}
export function assetManifest(files: Files): Asset[] {
  try {
    return JSON.parse(files['src/assets/manifest.json'] || '[]');
  } catch {
    return [];
  }
}
async function bounded(url: string, limit: number, fetcher: typeof fetch) {
  const r = await fetcher(url, { redirect: 'manual', signal: AbortSignal.timeout(20000) });
  if (!r.ok) {
    throw Error('免费素材下载失败（' + r.status + '），可更换素材后重试');
  }
  const reader = r.body!.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    size += value.length;
    if (size > limit) {
      await reader.cancel();
      throw Error('素材超过大小限制，请选择更小素材');
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const c of chunks) {
    bytes.set(c, offset);
    offset += c.length;
  }
  return { bytes, type: r.headers.get('content-type') || '' };
}
function base64(bytes: Uint8Array) {
  let raw = '';
  for (let i = 0; i < bytes.length; i += 8192) {
    raw += String.fromCharCode(...bytes.subarray(i, i + 8192));
  }
  return btoa(raw);
}
async function checksum(bytes: Uint8Array) {
  return Array.from(
    new Uint8Array(await crypto.subtle.digest('SHA-256', bytes as BufferSource)),
    (b) => b.toString(16).padStart(2, '0')
  ).join('');
}
export async function installAsset(
  original: Files,
  input: { kind: string; id: string; text?: string },
  fetcher: typeof fetch = fetch
) {
  const item = (
    input.kind === 'image' ? PHOTO_CATALOG : input.kind === 'font' ? FONT_CATALOG : []
  ).find((a) => a.id === input.id);
  if (!item) {
    throw Error('素材不在免费授权白名单中');
  }
  const files = { ...original };
  let path: string, hash: string, subsetText: string | undefined;
  if (item.kind === 'image') {
    const photo = await bounded(
      `https://images.pexels.com/photos/${imageIds[item.id]}/pexels-photo-${imageIds[item.id]}.jpeg?auto=compress&cs=tinysrgb&w=800&q=45`,
      140000,
      fetcher
    );
    if (!photo.type.includes('image/')) {
      throw Error('图片响应类型无效');
    }
    path = `src/assets/${item.id}.ts`;
    files[path] =
      `// ${item.license} — ${item.sourceUrl}\nexport default ${JSON.stringify('data:image/jpeg;base64,' + base64(photo.bytes))};\n`;
    hash = await checksum(photo.bytes);
  } else {
    subsetText = Array.from(
      new Set(
        (input.text || 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789').slice(
          0,
          160
        )
      )
    ).join('');
    const weight = item.id === 'dm-sans' ? 400 : 600;
    const styleUrl = `https://cdn.jsdelivr.net/npm/@fontsource/${item.id}/${weight}.css`;
    const response = await bounded(styleUrl, 140000, fetcher);
    const sheet = new TextDecoder().decode(response.bytes);
    const points = Array.from(subsetText).map((c) => c.codePointAt(0)!);
    const covers = (block: string) => {
      const range = block.match(/unicode-range:([^;]+)/)?.[1];
      if (!range) {
        return true;
      }
      return [...range.matchAll(/U\+([0-9A-F?]+)(?:-([0-9A-F]+))?/gi)].some((m) => {
        const low = parseInt(m[1].replace(/\?/g, '0'), 16),
          high = m[2] ? parseInt(m[2], 16) : parseInt(m[1].replace(/\?/g, 'F'), 16);
        return points.some((p) => p >= low && p <= high);
      });
    };
    const blocks = (sheet.match(/@font-face\s*\{[^}]+\}/g) || []).filter(covers);
    if (!blocks.length) {
      throw Error('字体子集未覆盖请求文字');
    }
    let css = blocks.join('\n');
    const urls = [...css.matchAll(/url\(([^)]+)\)/g)].map((m) => m[1].replace(/["']/g, ''));
    if (!urls.length || urls.length > 12) {
      throw Error('标题字集过多，请将字体限制在主标题');
    }
    let combined = '';
    for (const relative of [...new Set(urls)]) {
      const source = new URL(relative, styleUrl);
      if (
        source.hostname !== 'cdn.jsdelivr.net' ||
        !source.pathname.startsWith('/npm/@fontsource/')
      ) {
        throw Error('字体来源无效');
      }
      const font = await bounded(source.href, 90000, fetcher);
      const data = 'data:font/woff2;base64,' + base64(font.bytes);
      css = css.split(relative).join(data);
      combined += await checksum(font.bytes);
    }
    const licenseUrl = item.licenseUrl.replace(
      'https://raw.githubusercontent.com/google/fonts/main/',
      'https://cdn.jsdelivr.net/gh/google/fonts@main/'
    );
    const license = await bounded(licenseUrl, 16000, fetcher);
    const licenseText = new TextDecoder().decode(license.bytes);
    if (!licenseText.includes('SIL OPEN FONT LICENSE')) {
      throw Error('未能核实字体OFL许可，不安装');
    }
    files[`licenses/${item.id}-OFL.txt`] = licenseText;
    path = `src/assets/font-${item.id}.css`;
    if (css.length > 500000) {
      throw Error('字体子集过大，请仅选4至6字的品牌标题，或使用DM Sans');
    }
    files[path] = css;
    hash = combined;
  }
  const asset = {
    ...item,
    path,
    sha256: hash,
    downloadedAt: new Date().toISOString(),
    ...(subsetText ? { subsetText } : {}),
  };
  const manifest = assetManifest(files).filter((a) => a.id !== item.id);
  manifest.push(asset);
  files['src/assets/manifest.json'] = JSON.stringify(manifest, null, 2);
  files['ASSET-LICENSES.md'] =
    '# Free licensed assets\n\nAll listed image/font assets cost 0. Model API usage is separate.\n\n' +
    manifest
      .map(
        (a) =>
          `## ${a.title}\n- Source: ${a.sourceUrl}\n- Credit: ${a.author}\n- License: ${a.license} (${a.licenseUrl})\n- Local source: ${a.path}\n- Retrieved: ${a.downloadedAt}\n- SHA-256: ${a.sha256}\n${a.kind === 'image' ? '- Pexels: use within this project; do not sell unaltered photos or redistribute as a stock-photo collection. No endorsement is implied.\n' : '- OFL license/copyright text is included under licenses/. Font must not be sold by itself.\n'}${a.subsetText ? '- Font subset glyphs: ' + a.subsetText + '\n' : ''}`
      )
      .join('\n');
  return { files, path, asset };
}

export function managedAssetPath(files: Files, path: string) {
  return (
    path === 'ASSET-LICENSES.md' ||
    path === 'src/assets/manifest.json' ||
    path.startsWith('licenses/') ||
    assetManifest(files).some((asset) => asset.path === path)
  );
}
