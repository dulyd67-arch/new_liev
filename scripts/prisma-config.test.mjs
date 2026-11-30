import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';

// Resolve the candidate packages from the chosen project/stage, not from this
// script's location. No database connection, migration or engine is executed.
const projectRequire = createRequire(resolve(process.cwd(), 'package.json'));
const configEntry = projectRequire.resolve('@prisma/config');
const configRequire = createRequire(configEntry);
const { defineConfig, loadConfigFromFile } = projectRequire('@prisma/config');
const { deepmerge } = configRequire('deepmerge-ts');

async function fixture(t, contents) {
  const directory = await mkdtemp(join(tmpdir(), 'livestar-prisma-config-smoke-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  await writeFile(join(directory, 'package.json'), JSON.stringify({ private: true, type: 'commonjs' }));
  const configFile = join(directory, 'prisma.config.cjs');
  await writeFile(configFile, contents);
  return { directory, configFile };
}

test('defineConfig preserves existing schema and migration/seed configuration', () => {
  const config = defineConfig({
    schema: './schema.prisma',
    migrations: { path: './migrations', seed: 'node ./seed.cjs' },
  });
  assert.equal(config.schema, './schema.prisma');
  assert.equal(config.migrations.path, './migrations');
  assert.equal(config.migrations.seed, 'node ./seed.cjs');
});

test('the scoped deepmerge replacement preserves nested merging without changing its inputs', () => {
  const left = { migrations: { path: './migrations', metadata: { base: true } }, schema: './schema.prisma' };
  const right = { migrations: { seed: 'node ./seed.cjs', metadata: { addition: true } } };
  const merged = deepmerge(left, right);
  assert.deepEqual(merged, {
    schema: './schema.prisma',
    migrations: { path: './migrations', seed: 'node ./seed.cjs', metadata: { base: true, addition: true } },
  });
  assert.deepEqual(left, { migrations: { path: './migrations', metadata: { base: true } }, schema: './schema.prisma' });
  assert.deepEqual(right, { migrations: { seed: 'node ./seed.cjs', metadata: { addition: true } } });
});

test('loadConfigFromFile reads trusted CJS and resolves its paths with the installed dependencies', async t => {
  const { directory, configFile } = await fixture(t, `module.exports = ${JSON.stringify({
    schema: './schema.prisma',
    migrations: { path: './migrations', seed: 'node ./seed.cjs' },
  })};\n`);
  const result = await loadConfigFromFile({ configRoot: directory, configFile });
  assert.equal(result.error, undefined, result.error?._tag);
  assert.equal(result.resolvedPath, configFile);
  assert.equal(result.config.loadedFromFile, configFile);
  assert.equal(result.config.schema, join(directory, 'schema.prisma'));
  assert.equal(result.config.migrations.path, join(directory, 'migrations'));
  assert.equal(result.config.migrations.seed, 'node ./seed.cjs');
});

test('Effect-based configuration validation still rejects a malformed schema value', async t => {
  const { directory, configFile } = await fixture(t, 'module.exports = { schema: 123 };\n');
  const result = await loadConfigFromFile({ configRoot: directory, configFile });
  assert.equal(result.error?._tag, 'ConfigFileSyntaxError');
  assert.equal(result.config, undefined);
});
