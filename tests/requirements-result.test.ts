import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyAnalyzedRequirements } from '../src/requirements-result';
import { requirementsAnchor } from '../src/requirements-order';
import type { RequirementState } from '../server/requirements';
const requirement: RequirementState = {
  id: 'new-round',
  anchorMessageId: 'saved-message',
  phase: 'clarifying',
  prompt: '完整需求内容，不能使用截断标题代替',
  baseVersion: null,
  summary: '补充问题',
  answers: { first: '回答' },
  questions: [{ id: 'second', question: '下一题', reason: '', options: [] }],
  proposal: null,
};
const project = {
  id: 'created-project',
  requirements: null as RequirementState | null,
  lock_until: 123,
  messages: [{ id: 'old', role: 'user', content: '之前的需求' }],
  files: { 'src/App.tsx': 'existing code' },
};
test('committed answer result remains usable without a project refresh', () => {
  const saved = applyAnalyzedRequirements(project, requirement, {
    requirementId: 'old-round',
    answers: { first: '回答' },
  });
  assert.equal(saved.requirements?.id, 'new-round');
  assert.equal(saved.lock_until, 0);
  assert.equal(saved.files, project.files);
  assert.equal(saved.id, project.id);
  assert.equal(saved.messages.at(-1)?.role, 'assistant');
  assert.equal(requirementsAnchor(saved.messages, requirement), 1);
  assert.equal(project.messages.length, 1);
});
test('draft analysis preserves full prompt and does not duplicate its saved anchor', () => {
  const saved = applyAnalyzedRequirements(project, requirement, { prompt: requirement.prompt });
  assert.equal(saved.messages.at(-1)?.content, requirement.prompt);
  assert.equal(saved.messages.at(-1)?.role, 'user');
  assert.deepEqual(applyAnalyzedRequirements(saved, requirement, {}).messages, saved.messages);
});
