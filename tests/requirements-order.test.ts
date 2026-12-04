import { test } from 'node:test';
import assert from 'node:assert/strict';
import { requirementsAnchor } from '../src/requirements-order';
test('places the current questions after their request, before later delivery messages', () => {
  const messages = [
    { id: 'old', role: 'user', content: '旧需求' },
    { id: 'request', role: 'user', content: '做一个记账应用' },
    { id: 'delivery', role: 'assistant', content: '生成完成' },
  ];
  assert.equal(
    requirementsAnchor(messages, { prompt: '做一个记账应用', anchorMessageId: 'request' }),
    1
  );
  assert.equal(requirementsAnchor(messages, { prompt: '做一个记账应用' }), 1);
});
test('legacy follow-up questions follow the last matching answer acknowledgement', () => {
  const messages = [
    { id: 'request', role: 'user', content: '做一个记账应用' },
    { id: 'answer', role: 'assistant', content: '已收到补充信息，正在更新方案。' },
    { id: 'generation', role: 'user', content: '开始生成' },
  ];
  assert.equal(requirementsAnchor(messages, { prompt: '做一个记账应用' }), 1);
  assert.equal(requirementsAnchor([], { prompt: 'missing' }), -1);
});
