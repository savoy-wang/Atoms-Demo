import { createElement } from 'react';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import MarkdownMessage from '../src/MarkdownMessage';

test('renders assistant delivery notes as headings, emphasis, lists, code and GFM tables', () => {
  const html = renderToStaticMarkup(
    createElement(MarkdownMessage, {
      content:
        '## 交付说明\n\n**已完成**\n\n- 菜单来自 `backend.products()`\n- 营业时间\n\n```ts\nconst price = 20;\n```\n\n| 功能 | 状态 |\n| --- | --- |\n| 下单 | 可用 |',
    })
  );
  assert.match(html, /<h2>交付说明<\/h2>/);
  assert.match(html, /<strong>已完成<\/strong>/);
  assert.match(html, /<ul>/);
  assert.match(html, /<li>菜单来自 <code>backend.products\(\)<\/code><\/li>/);
  assert.match(html, /<pre><code class="language-ts">/);
  assert.match(html, /<table>/);
  assert.match(html, /<th>功能<\/th>/);
});
test('does not execute raw HTML, allow unsafe links or load remote tracking images', () => {
  const html = renderToStaticMarkup(
    createElement(MarkdownMessage, {
      content:
        '<script>alert(1)</script>\n\n<img src="https://tracker.test/a" onerror="alert(1)">\n\n[危险](javascript:alert%281%29)\n\n[文档](https://example.com/docs)\n\n![图片](https://tracker.test/pixel)',
    })
  );
  assert.doesNotMatch(html, /<script|<img|javascript:|onerror=/i);
  assert.match(html, /href="https:\/\/example.com\/docs"/);
  assert.match(html, /rel="noopener noreferrer"/);
});

test('renders embedded screenshot JSON as readable advice with collapsed metadata', () => {
  const report = {
    verdict: 'revise',
    summary: '标题和图片可以调整',
    issues: [{ severity: 'high', problem: '主标题过大', fix: '缩小标题字号' }],
    reviewedAt: '2026-12-04T10:00:00Z',
    viewport: { width: 721, height: 604 },
  };
  const html = renderToStaticMarkup(
    createElement(MarkdownMessage, {
      content: '# 已确认简报\n保留原功能\n## 当前截图报告\n' + JSON.stringify(report),
    })
  );
  assert.match(html, /保留原功能/);
  assert.match(html, /优先处理/);
  assert.match(html, /主标题过大/);
  assert.match(html, /修改建议/);
  assert.match(html, /缩小标题字号/);
  assert.match(html, /<details><summary>截图信息/);
  assert.doesNotMatch(html, /<details open|&quot;verdict&quot;|&quot;severity&quot;/);
});

test('malformed report text remains readable without breaking other messages', () => {
  assert.doesNotThrow(() =>
    renderToStaticMarkup(
      createElement(MarkdownMessage, {
        content: '## 当前截图报告\n{"verdict":"revise","issues":null}',
      })
    )
  );
});
