import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ProjectTasks } from '../src/project-tasks';
test('independent project tasks stay active when another task finishes or fails', () => {
  const tasks = new ProjectTasks();
  assert.equal(tasks.begin('a', 'generation'), true);
  assert.equal(tasks.begin('b', 'analysis'), true);
  assert.equal(tasks.begin('a', 'review'), false);
  tasks.patch('a', {
    stage: 'build',
    toolEvents: [{ tool: 'write', status: 'done', message: 'A only', at: 1 }],
  });
  tasks.patch('b', { error: 'B only' });
  assert.equal(tasks.get('a').error, '');
  assert.equal(tasks.get('b').toolEvents.length, 0);
  tasks.finish('a', 'generation');
  assert.equal(tasks.isWorking('a'), false);
  assert.equal(tasks.isWorking('b'), true);
  assert.equal(tasks.get('b').error, 'B only');
});
test('creating a project transfers draft activity without affecting a new draft', () => {
  const tasks = new ProjectTasks();
  tasks.begin('draft:0', 'analysis');
  tasks.patch('draft:0', { analysisRetry: { prompt: '完整需求，不使用截断项目标题' } });
  tasks.begin('draft:1', 'analysis');
  tasks.move('draft:0', 'saved-project');
  assert.equal(tasks.isWorking('draft:0'), false);
  assert.equal(tasks.isWorking('saved-project'), true);
  assert.deepEqual(tasks.get('saved-project').analysisRetry, {
    prompt: '完整需求，不使用截断项目标题',
  });
  assert.equal(tasks.get('draft:1').analysisRetry, null);
  tasks.finish('saved-project', 'analysis');
  assert.equal(tasks.isWorking('draft:1'), true);
});
