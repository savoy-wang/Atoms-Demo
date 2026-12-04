import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readWorkspaceLocation, workspaceUrl } from '../src/workspace-location';
const id = '11111111-2222-4333-8444-555555555555';
test('restores a project and its workspace view from the URL', () => {
  assert.deepEqual(
    readWorkspaceLocation('?project=' + id + '&panel=code&device=mobile&view=preview'),
    { projectId: id, panel: 'code', device: 'mobile', mobileTab: 'preview' }
  );
  assert.deepEqual(readWorkspaceLocation('?project=invalid&panel=bad&device=bad'), {
    projectId: null,
    panel: 'preview',
    device: 'desktop',
    mobileTab: 'chat',
  });
});
test('project navigation creates refreshable URLs and home clears only workspace parameters', () => {
  const url = workspaceUrl('http://localhost/?keep=1', {
    projectId: id,
    panel: 'assets',
    device: 'mobile',
    mobileTab: 'preview',
  });
  assert.equal(new URL(url).searchParams.get('project'), id);
  assert.equal(new URL(url).searchParams.get('panel'), 'assets');
  const home = new URL(
    workspaceUrl(url, { projectId: null, panel: 'preview', device: 'desktop', mobileTab: 'chat' })
  );
  assert.equal(home.search, '?keep=1');
});
