import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { QualityBar } from '../src/QualityPanel';
test('visual report is labelled as AI advice with timestamp, scope and a close control', () => {
  const html = renderToStaticMarkup(
    createElement(QualityBar, {
      review: {
        verdict: 'revise',
        summary: '图片需要调整',
        issues: [],
        reviewedAt: '2026-12-04T05:00:00Z',
        viewport: { width: 380, height: 489 },
      },
      busy: false,
      error: '',
      disabled: false,
      onReview() {},
      onFix() {},
      onClose() {},
    } as any)
  );
  assert.match(html, /AI 截图建议/);
  assert.match(html, /关闭视觉报告/);
  assert.match(html, /上次截图/);
  assert.match(html, /datetime="2026-12-04T05:00:00Z"/i);
  assert.match(html, /不会随滚动自动更新/);
  assert.match(html, /380/);
});
