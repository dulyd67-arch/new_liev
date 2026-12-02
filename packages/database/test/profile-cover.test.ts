import 'dotenv/config';
import { requireLocalTestDatabase } from './local-test-database';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test, { after, before } from 'node:test';
import { Pool, type PoolClient } from 'pg';

const pool = new Pool({ connectionString: requireLocalTestDatabase(process.env.DATABASE_MIGRATION_URL), max: 3, statement_timeout: 10_000 });
before(async () => {
  const result = await pool.query("SELECT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='user_profiles_cover_key_size' AND conrelid='public.user_profiles'::regclass) AS installed");
  assert.equal(result.rows[0].installed, true, 'Apply the additive profile cover migration before testing.');
});
after(async () => { await pool.end(); });

async function asApp<T>(operation: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN'); await client.query('SET LOCAL ROLE livestar_app');
    const result = await operation(client); await client.query('COMMIT'); return result;
  } catch (error) { await client.query('ROLLBACK'); throw error; }
  finally { client.release(); }
}

async function fixture(): Promise<string> {
  const id = randomUUID();
  await pool.query('INSERT INTO public.users(id,email,updated_at) VALUES($1,$2,now())', [id, `profile-cover-${id}@integration.invalid`]);
  await pool.query('INSERT INTO public.user_profiles(user_id,username,display_name) VALUES($1,$2,$3)', [id, `cover_${id.replaceAll('-', '').slice(0, 24)}`, 'Cover database fixture']);
  return id;
}

async function images(id: string) {
  return (await pool.query('SELECT avatar_key,cover_key FROM public.user_profiles WHERE user_id=$1', [id])).rows[0];
}

test('cover grants remain column-scoped without expanding account, role or financial writes', async () => {
  const result = await pool.query(`SELECT
    has_column_privilege('livestar_app','public.user_profiles','cover_key','UPDATE') AS cover,
    has_column_privilege('livestar_app','public.user_profiles','avatar_key','UPDATE') AS avatar,
    has_column_privilege('livestar_app','public.user_profiles','username','UPDATE') AS username,
    has_column_privilege('livestar_app','public.user_profiles','user_id','UPDATE') AS user_id,
    has_table_privilege('livestar_app','public.user_profiles','UPDATE') AS whole_table,
    has_table_privilege('livestar_app','public.user_roles','INSERT') AS grant_roles,
    has_table_privilege('livestar_app','public.wallet_ledger','INSERT') AS financial_write,
    has_function_privilege('livestar_app','public.clear_deleted_profile_cover()','EXECUTE') AS invoke_trigger`);
  assert.deepEqual(result.rows[0], { cover: true, avatar: true, username: false, user_id: false, whole_table: false, grant_roles: false, financial_write: false, invoke_trigger: false });
});

test('runtime stores and removes a bounded cover independently of the existing avatar', async () => {
  const id = await fixture();
  const cover = `data:image/webp;base64,${Buffer.alloc(48 * 1024, 1).toString('base64')}`;
  await asApp(client => client.query("UPDATE public.user_profiles SET avatar_key='avatar-fixture',cover_key=$2 WHERE user_id=$1", [id, cover]));
  assert.deepEqual(await images(id), { avatar_key: 'avatar-fixture', cover_key: cover });
  await asApp(client => client.query('UPDATE public.user_profiles SET cover_key=NULL WHERE user_id=$1', [id]));
  assert.deepEqual(await images(id), { avatar_key: 'avatar-fixture', cover_key: null });
});

test('oversized cover bytes reject the entire paired image update atomically', async () => {
  const id = await fixture();
  await asApp(client => client.query("UPDATE public.user_profiles SET avatar_key='old-avatar',cover_key='old-cover' WHERE user_id=$1", [id]));
  for (const oversized of ['a'.repeat(65561), 'ع'.repeat(32781)]) {
    await assert.rejects(() => asApp(client => client.query("UPDATE public.user_profiles SET avatar_key='new-avatar',cover_key=$2 WHERE user_id=$1", [id, oversized])), (error: Error & { code?: string; constraint?: string }) => {
      assert.equal(error.code, '23514'); assert.equal(error.constraint, 'user_profiles_cover_key_size'); return true;
    });
    assert.deepEqual(await images(id), { avatar_key: 'old-avatar', cover_key: 'old-cover' });
  }
});

test('account deletion clears both images and prevents restoring deleted cover data', async () => {
  const id = await fixture();
  await asApp(client => client.query("UPDATE public.user_profiles SET avatar_key='avatar-fixture',cover_key='cover-fixture' WHERE user_id=$1", [id]));
  await asApp(client => client.query('SELECT public.request_account_deletion($1)', [id]));
  assert.deepEqual(await images(id), { avatar_key: null, cover_key: null });
  const user = (await pool.query('SELECT id,status,deleted_at FROM public.users WHERE id=$1', [id])).rows[0];
  assert.equal(user.id, id); assert.equal(user.status, 'DELETION_PENDING'); assert.ok(user.deleted_at);
  // The existing RPC and runtime role execute the trigger without a new
  // SECURITY DEFINER function or grants broadening access to the rest of a row.
  await asApp(client => client.query("UPDATE public.user_profiles SET cover_key='cannot-restore' WHERE user_id=$1", [id]));
  assert.equal((await images(id)).cover_key, null);
});
