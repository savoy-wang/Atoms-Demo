import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import RequirementsPanel from '../src/RequirementsPanel';
import type { RequirementState } from '../server/requirements';

const state: RequirementState = {
  id: 'followup',
  phase: 'clarifying',
  prompt: '咖啡馆网站',
  baseVersion: null,
  summary: '还需确认菜单分类',
  answers: { stack: 'worker-d1' },
  questions: [{ id: 'category', question: '菜单如何分类？', reason: '', options: ['按品类'] }],
  proposal: null,
};
function render(busy = false, error = '') {
  return renderToStaticMarkup(
    createElement(RequirementsPanel, {
      state,
      busy,
      error,
      onAnswer() {},
      onConfirm() {},
      onRevise() {},
    })
  );
}
test('follow-up questions explicitly acknowledge saved answers and explain disabled submit', () => {
  const html = render();
  assert.match(html, /上一轮回答已保存/);
  assert.match(html, /还需回答 1 个问题/);
  assert.match(html, /还有 1 题未回答/);
});
test('submission progress and failures are visible within the questions panel', () => {
  assert.match(render(true), /正在更新方案/);
  assert.match(render(false, '模型暂时不可用'), /role="alert"[^>]*><span>模型暂时不可用/);
});
