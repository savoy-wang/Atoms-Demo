import { test } from 'node:test';
import assert from 'node:assert/strict';
import { StorageJournal } from '../src/storage-journal';
function localStore() {
  const data = new Map<string, string>();
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
    removeItem: (key: string) => {
      data.delete(key);
    },
  };
}
test('tasks and sorting restore synchronously across repeated refreshes before server save', async () => {
  const local = localStore();
  const first = new StorageJournal(local);
  first.stage('a', 'tasks', [{ id: 1, title: '刚新增任务' }]);
  first.stage('a', 'sort', 'created-desc');
  for (let i = 0; i < 3; i++) {
    const restored = new StorageJournal(local);
    assert.deepEqual(restored.merge('a', { tasks: [], sort: 'default' }), {
      tasks: [{ id: 1, title: '刚新增任务' }],
      sort: 'created-desc',
    });
    assert.equal(restored.status('a').pending, 2);
  }
  const recovered = new StorageJournal(local);
  const revisions: Record<string, number> = {};
  await recovered.flush('a', async (key, value, revision) => {
    revisions[key] = revision;
    return { revision, value };
  });
  assert.equal(recovered.status('a').pending, 0);
  assert.equal(
    recovered.merge('a', { tasks: [], sort: 'default' }).sort,
    'created-desc',
    'stale GET cannot erase acknowledged cache'
  );
  assert.equal(
    recovered.merge('a', { tasks: [], sort: 'new-server' }, revisions).sort,
    'new-server'
  );
  assert.deepEqual(recovered.merge('b', { tasks: [] }), { tasks: [] });
});
test('late acknowledgement cannot discard a newer local edit; failed writes remain retryable', async () => {
  const local = localStore(),
    journal = new StorageJournal(local);
  journal.stage('a', 'tasks', ['old']);
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let sent = 0;
  const saving = journal.flush('a', async (_key, value, revision) => {
    sent++;
    if (sent === 1) {
      await gate;
    }
    return { revision, value };
  });
  await Promise.resolve();
  journal.stage('a', 'tasks', ['new']);
  release();
  await saving;
  assert.equal(sent, 2);
  assert.deepEqual(new StorageJournal(local).merge('a', {}).tasks, ['new']);
  journal.stage('a', 'sort', 'title');
  await assert.rejects(
    journal.flush('a', async () => {
      throw Error('offline');
    }),
    /offline/
  );
  assert.equal(journal.status('a').pending, 1);
  await journal.flush('a', async (_key, value, revision) => ({ value, revision }));
  assert.equal(journal.status('a').pending, 0);
  journal.clear('a');
  assert.deepEqual(journal.merge('a', {}), {});
});
test('empty flush does not block later writes; unavailable local storage never reports saved', async () => {
  const journal = new StorageJournal(localStore());
  await journal.flush('a', async (_key, value, revision) => ({ value, revision }));
  journal.stage('a', 'sort', 'date');
  let sends = 0;
  await journal.flush('a', async (_key, value, revision) => {
    sends++;
    return { value, revision };
  });
  assert.equal(sends, 1);
  const broken = new StorageJournal({
    getItem: () => null,
    setItem() {
      throw Error('quota');
    },
    removeItem() {},
  });
  assert.throws(() => broken.stage('a', 'tasks', ['task']), /quota/);
});
