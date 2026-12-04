import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeAnalysis, validateApproval } from '../server/requirements.ts';
test('normalizes a proposal with explicit supported stack and no implicit paid checkout', () => {
  const p = normalizeAnalysis({
    summary: '商店',
    questions: [],
    proposal: {
      title: '商店',
      stack: 'worker-d1',
      scope: ['注册', '登录', '下单'],
      auth: 'email-password',
      payments: 'none',
      acceptance: ['真实订单落库'],
    },
  });
  assert.equal(p.phase, 'proposed');
  assert.equal(p.proposal?.stack, 'worker-d1');
  assert.throws(
    () => normalizeAnalysis({ questions: [], proposal: { stack: 'node-postgres' } }),
    /技术栈/
  );
});
test('approval requires proposed phase and exact revision/base version', () => {
  const p = {
    id: 'r1',
    phase: 'proposed',
    baseVersion: 'v1',
    proposal: { stack: 'worker-d1' },
  } as any;
  assert.doesNotThrow(() => validateApproval(p, 'r1', 'v1'));
  assert.throws(() => validateApproval(p, 'old', 'v1'), /方案/);
  assert.throws(() => validateApproval(p, 'r1', 'v2'), /版本/);
  assert.throws(() => validateApproval({ ...p, phase: 'clarifying' }, 'r1', 'v1'), /问题/);
});

test('model cannot self-approve and cannot smuggle real payment into a proposal', () => {
  const state = normalizeAnalysis({
    phase: 'approved',
    questions: [],
    proposal: {
      title: '演示',
      stack: 'frontend',
      scope: ['页面'],
      payments: 'none',
      acceptance: ['可打开'],
    },
  });
  assert.equal(state.phase, 'proposed');
  assert.throws(
    () =>
      normalizeAnalysis({
        questions: [],
        proposal: {
          stack: 'worker-d1',
          payments: 'stripe',
          scope: ['付款'],
          acceptance: ['支付成功'],
        },
      }),
    /支付/
  );
});
