import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { prepareFreeEnvironment, prepareFreeRuntimeEnvironment, runtimeRestartEnvironment,
  applicationEnvironments } from './start-free.mjs';

const input = Object.freeze({
  RENDER_EXTERNAL_URL: 'https://livestar-fixture.onrender.com',
  DATABASE_URL: 'postgresql://livestar_app:fixture-app-password@database.internal/neondb?sslmode=require',
  DATABASE_MIGRATION_URL: 'postgresql://schema_owner:fixture-owner-password@database.internal/neondb?sslmode=require',
  JWT_SECRET: 'fixture-jwt-not-a-real-signing-secret',
  LIVEKIT_API_KEY: 'fixture-key', LIVEKIT_API_SECRET: 'fixture-media-secret',
  SMTP_USER: 'fixture-mail-user', SMTP_PASSWORD: 'fixture-mail-password',
});

test('free service derives its HTTPS origin from trusted platform configuration', () => {
  const prepared = prepareFreeEnvironment(input);
  assert.equal(prepared.APP_PUBLIC_URL, input.RENDER_EXTERNAL_URL);
  assert.equal(prepared.WEB_ORIGIN, input.RENDER_EXTERNAL_URL);
  assert.equal(prepared.PORT, '10000');
  assert.equal(prepared.API_INTERNAL_URL, 'http://127.0.0.1:4001/api/v1');
  assert.equal(prepared.REDIS_OPTIONAL, 'true');
  assert.equal(prepared.EMAIL_ENABLED, 'false');
  assert.equal(prepared.AUTH_HASH_CONCURRENCY, '1');
  assert.equal(prepared.API_DOCS_ENABLED, 'false');
  assert.equal(input.APP_PUBLIC_URL, undefined, 'Input settings must not be mutated.');
  assert.equal(prepareFreeEnvironment({ ...input, APP_PUBLIC_URL: 'https://another-fixture.onrender.com' }).APP_PUBLIC_URL,
    'https://another-fixture.onrender.com');
});

test('untrusted URL components and public/private port collisions are rejected', () => {
  for (const APP_PUBLIC_URL of ['http://site.onrender.com', 'https://user:fixture-secret@site.onrender.com',
    'https://site.onrender.com/path', 'https://site.onrender.com/?token=fixture-secret', 'https://site.onrender.com/#fragment']) {
    assert.throws(() => prepareFreeEnvironment({ ...input, APP_PUBLIC_URL }), error => {
      assert.ok(!error.message.includes('fixture-secret'));
      return /HTTPS origin/.test(error.message);
    });
  }
  for (const PORT of ['80', '4001', '65536', '10e3', '-1', '']) {
    if (PORT === '') continue; // Empty provider input intentionally selects 10000.
    assert.throws(() => prepareFreeEnvironment({ ...input, PORT }), /PORT/);
  }
  assert.throws(() => prepareFreeEnvironment({ ...input, RENDER_EXTERNAL_URL: undefined }), /APP_PUBLIC_URL/);
});

test('database owner and runtime identities remain separate and errors redact connection values', () => {
  const invalid = [
    { DATABASE_URL: 'postgresql://schema_owner:fixture-private-value@database.internal/neondb' },
    { DATABASE_MIGRATION_URL: 'postgresql://livestar_app:fixture-private-value@database.internal/neondb' },
    { DATABASE_URL: 'postgresql://livestar_app:fixture-private-value@database.internal/otherdb' },
    { DATABASE_URL: 'not-a-url-with-fixture-private-value' },
    { DATABASE_URL: 'postgresql://livestar_app:fixture-private-value@other-project.internal/neondb' },
  ];
  for (const overrides of invalid) assert.throws(() => prepareFreeEnvironment({ ...input, ...overrides }), error => {
    assert.ok(!error.message.includes('fixture-private-value'));
    assert.ok(!error.message.includes('postgresql://'));
    return true;
  });
  const paired = prepareFreeEnvironment({ ...input,
    DATABASE_URL: 'postgresql://livestar_app:fixture-password@ep-same-pooler.us-east-2.aws.neon.tech/neondb',
    DATABASE_MIGRATION_URL: 'postgresql://schema_owner:fixture-password@ep-same.us-east-2.aws.neon.tech/neondb',
  });
  assert.ok(paired.DATABASE_URL.includes('ep-same-pooler'));
  assert.throws(() => prepareFreeEnvironment({ ...input,
    DATABASE_URL: 'postgresql://livestar_app:fixture-password@ep-other-pooler.us-east-2.aws.neon.tech/neondb',
    DATABASE_MIGRATION_URL: 'postgresql://schema_owner:fixture-password@ep-same.us-east-2.aws.neon.tech/neondb',
  }), /same database endpoint/);
});

test('web child receives no backend credentials and API is bound only to its private port', () => {
  const { api, web } = applicationEnvironments(prepareFreeEnvironment(input));
  assert.equal(api.PORT, '4001');
  assert.equal(api.API_HOST, '127.0.0.1');
  assert.equal(api.DATABASE_URL, input.DATABASE_URL);
  assert.equal(api.DATABASE_MIGRATION_URL, undefined);
  assert.equal(web.PORT, '10000');
  for (const key of ['DATABASE_URL', 'DATABASE_MIGRATION_URL', 'REDIS_URL', 'JWT_SECRET', 'LIVEKIT_API_KEY',
    'LIVEKIT_API_SECRET', 'SMTP_USER', 'SMTP_PASSWORD']) assert.equal(web[key], undefined, key);
  assert.equal(api.NODE_OPTIONS, '--max-old-space-size=128');
  assert.equal(web.NODE_OPTIONS, '--max-old-space-size=128');
});

test('runtime restart uses a fresh environment and rejects any owner key', () => {
  const prepared = prepareFreeEnvironment(input);
  const clean = runtimeRestartEnvironment({ ...prepared, UNUSED: undefined });
  assert.equal(Object.hasOwn(clean, 'DATABASE_MIGRATION_URL'), false);
  assert.equal(Object.hasOwn(clean, 'UNUSED'), false);
  assert.equal(prepared.DATABASE_MIGRATION_URL, input.DATABASE_MIGRATION_URL);
  assert.equal(prepareFreeRuntimeEnvironment(clean).DATABASE_URL, input.DATABASE_URL);
  for (const value of ['', undefined, input.DATABASE_MIGRATION_URL]) {
    assert.throws(() => prepareFreeRuntimeEnvironment({ ...clean, DATABASE_MIGRATION_URL: value }),
      /Runtime startup must not receive DATABASE_MIGRATION_URL/);
  }
  assert.throws(() => prepareFreeRuntimeEnvironment({ ...clean, DATABASE_URL: input.DATABASE_MIGRATION_URL }),
    /must use livestar_app/);
  assert.throws(() => prepareFreeRuntimeEnvironment({ ...clean, APP_PUBLIC_URL: 'http://example.test' }), /HTTPS origin/);
  assert.throws(() => prepareFreeRuntimeEnvironment({ ...clean, PORT: '4001' }), /PORT/);
});

// These fixtures never load application code, run real npm/SQL, inherit the
// operator's credentials, or contact a database. Only the private readiness
// listener uses a socket. The Linux regression reads synthetic process envs.
const canExec = process.platform === 'linux' && typeof process.execve === 'function';
const ownerMarker = 'synthetic-owner-proc-marker-for-startup-regression';

async function startupFixture(t, mode = 'success', { runtime = false, owner = true } = {}) {
  const directory = await mkdtemp(join(tmpdir(), 'livestar-startup-'));
  const eventsPath = join(directory, 'events.jsonl');
  const entry = join(directory, 'scripts/start-free.mjs');
  for (const path of ['scripts', 'bin', 'apps/api/dist/streams', 'apps/web/.next', 'node_modules/next/dist/bin']) {
    await mkdir(join(directory, path), { recursive: true });
  }
  await copyFile(new URL('./start-free.mjs', import.meta.url), entry);
  await writeFile(eventsPath, '');
  await writeFile(join(directory, 'fixture.cjs'), `
    const fs = require('node:fs');
    const marker = ${JSON.stringify(ownerMarker)};
    exports.mode = process.env.STARTUP_TEST_MODE;
    exports.event = (name, extra = {}) => {
      let parentProcOwner = false;
      try { parentProcOwner = fs.readFileSync('/proc/' + process.ppid + '/environ').includes(marker); } catch {}
      fs.appendFileSync(process.env.STARTUP_TEST_EVENTS, JSON.stringify({
        name, pid: process.pid, ppid: process.ppid,
        owner: Object.hasOwn(process.env, 'DATABASE_MIGRATION_URL'),
        procOwner: fs.readFileSync('/proc/self/environ').includes(marker), parentProcOwner,
        runtimeDb: Object.hasOwn(process.env, 'DATABASE_URL'),
        jwt: Object.hasOwn(process.env, 'JWT_SECRET'), ...extra,
      }) + '\\n');
    };
  `);
  const prelude = `const {event, mode} = require(${JSON.stringify(join(directory, 'fixture.cjs'))});\n`;
  await writeFile(join(directory, 'apps/api/dist/config.js'), prelude + `
    exports.parseEnvironment = () => {
      event('validation');
      if (mode === 'validation-fail') {
        const error = new Error('Synthetic configuration rejected.');
        error.name = 'EnvironmentValidationError'; throw error;
      }
    };
  `);
  await writeFile(join(directory, 'apps/api/dist/streams/livekit.service.js'),
    'exports.LiveKitService = class { onModuleInit() {} };');
  await writeFile(join(directory, 'bin/npm'), '#!/usr/bin/env node\n' + prelude + `
    if (mode === 'setup-hold') {
      process.on('SIGTERM', () => { event('migration-stopped'); process.exit(0); });
      setInterval(() => {}, 1000);
    }
    // Publish readiness only after the fixture can record a shutdown signal.
    event('migration', {args: process.argv.slice(2)});
    console.error('synthetic-private-deployment-output');
    if (mode === 'migration-fail') process.exit(9);
  `, { mode: 0o700 });
  await writeFile(join(directory, 'apps/api/dist/main.js'), prelude + `
    const server = require('node:http').createServer((request, response) => {
      response.writeHead(200); response.end('ready');
    });
    event('api');
    process.on('SIGTERM', () => { event('api-stopped'); server.close(() => process.exit(0)); });
    process.on('SIGUSR2', () => process.exit(7));
    server.listen(4001, '127.0.0.1', () => event('api-ready'));
  `);
  await writeFile(join(directory, 'node_modules/next/dist/bin/next'), prelude + `
    event('web');
    process.on('SIGTERM', () => { event('web-stopped'); process.exit(0); });
    setInterval(() => {}, 1000);
  `);
  await writeFile(join(directory, 'apps/web/.next/BUILD_ID'), 'synthetic-build');
  await writeFile(join(directory, 'launch.mjs'), `
    import { startFreeService, runtimeRestartEnvironment } from './scripts/start-free.mjs';
    import fixture from './fixture.cjs';
    const {event, mode} = fixture;
    const replace = process.execve;
    if (mode === 'unsupported') process.execve = undefined;
    else process.execve = (file, args, env) => {
      event('before-exec', {restartOwner: Object.hasOwn(env, 'DATABASE_MIGRATION_URL')});
      delete process.env.DATABASE_MIGRATION_URL;
      event('after-delete');
      if (mode === 'exec-fail') throw new Error(${JSON.stringify(ownerMarker)});
      return replace(file, args, env);
    };
    startFreeService(mode === 'runtime-dirty' ? runtimeRestartEnvironment(process.env) : process.env,
      {runtimeOnly: mode === 'runtime-dirty'}).catch(error => {
        console.error(error.message); process.exitCode = 1;
      });
  `);
  const env = {
    ...input, PATH: `${join(directory, 'bin')}:${dirname(process.execPath)}`,
    STARTUP_TEST_EVENTS: eventsPath, STARTUP_TEST_MODE: mode,
    DATABASE_MIGRATION_URL: `postgresql://schema_owner:${ownerMarker}@database.internal/neondb`,
  };
  if (!owner) delete env.DATABASE_MIGRATION_URL;
  const child = spawn(process.execPath, runtime ? [entry, '--runtime-after-setup'] : [join(directory, 'launch.mjs')],
    { cwd: directory, env, stdio: ['ignore', 'pipe', 'pipe'] });
  let output = '';
  child.stdout.on('data', chunk => { output += chunk; });
  child.stderr.on('data', chunk => { output += chunk; });
  const closed = new Promise(resolveClosed => child.once('close', (code, signal) => resolveClosed({ code, signal })));
  const events = async () => (await readFile(eventsPath, 'utf8')).trim().split('\n').filter(Boolean).map(line => JSON.parse(line));
  const until = async predicate => {
    const deadline = Date.now() + 10_000;
    while (Date.now() < deadline) {
      const recorded = await events();
      const match = predicate(recorded);
      if (match) return match;
      if (child.exitCode !== null || child.signalCode !== null) assert.fail(`Fixture exited early: ${output}`);
      await new Promise(resolveDelay => setTimeout(resolveDelay, 20));
    }
    assert.fail(`Fixture startup timed out: ${output}`);
  };
  const exit = async () => {
    let timer;
    try {
      return await Promise.race([closed, new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('Fixture shutdown timed out.')), 8000);
      })]);
    } finally { clearTimeout(timer); }
  };
  t.after(async () => {
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGTERM');
    try { await exit(); }
    finally {
      // Also clean up detached fixture descendants if an assertion exposed a
      // supervisor shutdown regression.
      for (const { pid } of await events()) {
        try { process.kill(pid, 'SIGKILL'); } catch {}
      }
      try { child.kill('SIGKILL'); } catch {}
      await rm(directory, { recursive: true, force: true });
    }
  });
  return { child, events, until, exit, output: () => output };
}

test('exec replaces the owner-bearing kernel environment before API/web startup and preserves signal shutdown',
  { skip: !canExec }, async t => {
    const fixture = await startupFixture(t);
    await fixture.until(events => events.some(event => event.name === 'web'));
    const events = await fixture.events();
    assert.deepEqual(events.map(event => event.name),
      ['validation', 'migration', 'before-exec', 'after-delete', 'api', 'api-ready', 'web']);
    assert.deepEqual(events.find(event => event.name === 'migration').args, ['run', 'db:deploy']);
    const before = events.find(event => event.name === 'before-exec');
    const deleted = events.find(event => event.name === 'after-delete');
    assert.equal(before.owner, true);
    assert.equal(before.procOwner, true);
    assert.equal(before.restartOwner, false);
    assert.equal(deleted.owner, false);
    assert.equal(deleted.procOwner, true, 'delete alone must reproduce the original /proc exposure');
    for (const name of ['api', 'web']) {
      const event = events.find(event => event.name === name);
      assert.equal(event.ppid, fixture.child.pid, 'exec must retain the supervisor PID');
      assert.equal(event.owner, false);
      assert.equal(event.procOwner, false);
      assert.equal(event.parentProcOwner, false, 'same-UID children must not recover the owner from the supervisor');
      assert.equal(event.runtimeDb, name === 'api');
      assert.equal(event.jwt, name === 'api');
    }
    assert.ok(!fixture.output().includes(ownerMarker));
    assert.ok(!fixture.output().includes('synthetic-private-deployment-output'));
    fixture.child.kill('SIGTERM');
    assert.deepEqual(await fixture.exit(), { code: 0, signal: null });
    const stopped = (await fixture.events()).map(event => event.name);
    assert.ok(stopped.includes('api-stopped'));
    assert.ok(stopped.includes('web-stopped'));
  });

test('runtime mode rejects owner input before any setup or server starts', { skip: !canExec }, async t => {
  const fixture = await startupFixture(t, 'success', { runtime: true });
  assert.deepEqual(await fixture.exit(), { code: 1, signal: null });
  assert.deepEqual(await fixture.events(), []);
  assert.match(fixture.output(), /Runtime startup must not receive DATABASE_MIGRATION_URL/);
  const dirty = await startupFixture(t, 'runtime-dirty');
  assert.equal((await dirty.exit()).code, 1, 'sanitizing an input object must not bypass the actual process environment check');
  assert.deepEqual(await dirty.events(), []);
});

test('unsupported exec fails before validation/SQL, and exec failure starts no server or spawn fallback',
  { skip: !canExec }, async t => {
    const unsupported = await startupFixture(t, 'unsupported');
    assert.equal((await unsupported.exit()).code, 1);
    assert.deepEqual(await unsupported.events(), []);
    assert.match(unsupported.output(), /requires process.execve/);
    const failed = await startupFixture(t, 'exec-fail');
    assert.equal((await failed.exit()).code, 1);
    assert.deepEqual((await failed.events()).map(event => event.name),
      ['validation', 'migration', 'before-exec', 'after-delete']);
    assert.match(failed.output(), /Could not replace the setup process/);
    assert.ok(!failed.output().includes(ownerMarker));
  });

test('validation and database deployment failure never start a runtime server', { skip: !canExec }, async t => {
  for (const mode of ['validation-fail', 'migration-fail']) {
    const fixture = await startupFixture(t, mode);
    assert.equal((await fixture.exit()).code, 1);
    assert.deepEqual((await fixture.events()).map(event => event.name),
      mode === 'validation-fail' ? ['validation'] : ['validation', 'migration']);
    assert.match(fixture.output(), mode === 'validation-fail' ? /Synthetic configuration rejected/ : /Database deployment failed \(exit 9\)/);
    assert.ok(!fixture.output().includes('synthetic-private-deployment-output'));
  }
});

test('SIGTERM during setup stops migration without exec or server startup', { skip: !canExec }, async t => {
  const fixture = await startupFixture(t, 'setup-hold');
  await fixture.until(events => events.some(event => event.name === 'migration'));
  fixture.child.kill('SIGTERM');
  assert.deepEqual(await fixture.exit(), { code: 0, signal: null });
  assert.deepEqual((await fixture.events()).map(event => event.name), ['validation', 'migration', 'migration-stopped']);
});

test('runtime API failure terminates its web sibling and preserves failure status', { skip: !canExec }, async t => {
  const fixture = await startupFixture(t);
  await fixture.until(events => events.some(event => event.name === 'web'));
  const api = (await fixture.events()).find(event => event.name === 'api');
  process.kill(api.pid, 'SIGUSR2');
  assert.deepEqual(await fixture.exit(), { code: 7, signal: null });
  assert.ok((await fixture.events()).some(event => event.name === 'web-stopped'));
  assert.match(fixture.output(), /API exited unexpectedly \(code 7\)/);
});
