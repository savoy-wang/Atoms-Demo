import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isConnectionError, displayError, recoveryState } from '../src/generation-recovery';
test('connection failures use recovery instead of raw frontend network errors', () => {
  for (const message of [
    'network error',
    'Failed to fetch',
    'NetworkError when attempting to fetch resource',
    '连接中断',
  ]) {
    assert.equal(isConnectionError(new Error(message)), true);
    assert.equal(displayError(message), '连接暂时不可用，请稍后重试。');
  }
  assert.equal(isConnectionError(new Error('余额不足')), false);
});
test('server job remains waiting until complete, and final failure is shown only after confirmation', () => {
  const recovery = { baseVersion: 'v1', started: 1000, deadline: 601000 };
  assert.equal(
    recoveryState(recovery, { current_version: 'v1', lock_until: 50000 }, 12000),
    'waiting'
  );
  assert.equal(recoveryState(recovery, { current_version: 'v2', lock_until: 0 }, 13000), 'done');
  assert.equal(recoveryState(recovery, { current_version: 'v1', lock_until: 0 }, 2000), 'waiting');
  assert.equal(recoveryState(recovery, { current_version: 'v1', lock_until: 0 }, 12000), 'failed');
});
