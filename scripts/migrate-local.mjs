import { mkdtemp, readFile, writeFile, mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const temporary = await mkdtemp(join(tmpdir(), 'atoms-migrations-'));
try {
  const migrations = join(temporary, 'sql');
  await mkdir(migrations);
  const journal = JSON.parse(await readFile(join(root, 'drizzle/meta/_journal.json'), 'utf8'));
  for (const entry of journal.entries) {
    // Preserve the names already recorded by Wrangler in local d1_migrations.
    const name =
      entry.idx === 0
        ? '0001'
        : `${String(entry.idx + 1).padStart(4, '0')}_${entry.tag.split('_').slice(1).join('_')}`;
    const sql = await readFile(join(root, 'drizzle', `${entry.tag}.sql`), 'utf8');
    await writeFile(join(migrations, `${name}.sql`), sql);
  }
  const config = (await readFile(join(root, 'wrangler.toml'), 'utf8'))
    .replace(/^main = .*$/m, `main = ${JSON.stringify(join(root, 'dist/server/index.js'))}`)
    .replace(/^migrations_dir = .*$/m, `migrations_dir = ${JSON.stringify(migrations)}`);
  const configPath = join(temporary, 'wrangler.toml');
  await writeFile(configPath, config);
  const args = process.argv.slice(2);
  const persistence = args.some((arg) => arg === '--persist-to' || arg.startsWith('--persist-to='))
    ? []
    : ['--persist-to', join(root, '.wrangler/state')];
  const result = spawnSync(
    process.execPath,
    [
      join(root, 'node_modules/wrangler/bin/wrangler.js'),
      'd1',
      'migrations',
      'apply',
      'DB',
      '--local',
      '--config',
      configPath,
      ...persistence,
      ...args,
    ],
    { cwd: root, stdio: 'inherit' }
  );
  if (result.error) {
    throw result.error;
  }
  process.exitCode = result.status ?? 1;
} finally {
  await rm(temporary, { recursive: true, force: true });
}
