import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { createServerClient } from '../serverClient';
import { runPostgresSchema } from '../postgresSchema';

const databaseUrl =
  process.env.DATABASE_URL || 'postgres://sanhe_aigc_user:Aa4453287@127.0.0.1:5432/sanhe_aigc';

test('server client creates users and reads profiles with the Supabase-style query subset', async () => {
  process.env.DATABASE_URL = databaseUrl;
  process.env.AUTH_SECRET = 'test-secret';
  await runPostgresSchema();

  const client = createServerClient();
  const username = `test-${randomUUID()}`.replace(/-/g, '_').slice(0, 32);
  const { data: created, error: createError } = await client.auth.admin.createUser({
    username,
    password: 'Aa4453287',
    user_metadata: { full_name: 'Test User' },
  });

  assert.equal(createError, null);
  assert.equal(created?.user.username, username);

  const { error: profileError } = await client.from('profiles').upsert(
    {
      id: created!.user.id,
      username,
      full_name: 'Test User',
      role: 'employee',
      status: 'active',
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'id' }
  );

  assert.equal(profileError, null);

  const { data: profile, error } = await client
    .from('profiles')
    .select('id,username,full_name,role,status')
    .eq('id', created!.user.id)
    .maybeSingle();

  assert.equal(error, null);
  assert.deepEqual(profile, {
    id: created!.user.id,
    username,
    full_name: 'Test User',
    role: 'employee',
    status: 'active',
  });

  await client.from('auth_users').delete().eq('id', created!.user.id);
});

test('server client rejects unfiltered mutations and keeps Supabase-style row helpers strict', async () => {
  process.env.DATABASE_URL = databaseUrl;
  process.env.AUTH_SECRET = 'test-secret';

  const table = `zztest_adapter_${randomUUID().replace(/-/g, '_')}`;
  const pool = new Pool({ connectionString: databaseUrl });

  await pool.query(`
    create table public.${table} (
      id uuid primary key default gen_random_uuid(),
      name text not null unique,
      status text not null default 'new',
      score integer not null default 0,
      created_at timestamptz not null default now()
    )
  `);

  try {
    const client = createServerClient();
    const { error: insertError } = await client
      .from(table)
      .insert([
        { name: 'alpha', status: 'new', score: 1 },
        { name: 'beta', status: 'new', score: 3 },
        { name: 'gamma', status: 'done', score: 5 },
      ]);
    assert.equal(insertError, null);

    const { data: filteredRows, error: filterError } = await client
      .from(table)
      .select('name,status,score')
      .neq('status', 'archived')
      .gte('score', 2)
      .lte('score', 5)
      .in('name', ['beta', 'gamma'])
      .order('score', { ascending: false })
      .limit(1);
    assert.equal(filterError, null);
    assert.deepEqual(filteredRows, [{ name: 'gamma', status: 'done', score: 5 }]);

    const unfilteredUpdate = await client.from(table).update({ status: 'unsafe' });
    assert.match(unfilteredUpdate.error?.message || '', /filter/i);

    const unfilteredDelete = await client.from(table).delete();
    assert.match(unfilteredDelete.error?.message || '', /filter/i);

    const multiMaybeSingle = await client.from(table).select('name').maybeSingle();
    assert.equal(multiMaybeSingle.data, null);
    assert.match(multiMaybeSingle.error?.message || '', /multiple/i);

    const multiSingle = await client.from(table).select('name').single();
    assert.equal(multiSingle.data, null);
    assert.match(multiSingle.error?.message || '', /exactly one/i);

    const emptySingle = await client.from(table).select('name').eq('name', 'missing').single();
    assert.equal(emptySingle.data, null);
    assert.match(emptySingle.error?.message || '', /exactly one/i);

    const { data: updated, error: updateError } = await client
      .from(table)
      .update({ status: 'checked' })
      .eq('name', 'alpha')
      .select('name,status')
      .single();
    assert.equal(updateError, null);
    assert.deepEqual(updated, { name: 'alpha', status: 'checked' });

    const filteredDelete = await client.from(table).delete().eq('name', 'beta');
    assert.equal(filteredDelete.error, null);
  } finally {
    await pool.query(`drop table if exists public.${table}`);
    await pool.end();
  }
});

test('server client rejects duplicate usernames at the database layer', async () => {
  process.env.DATABASE_URL = databaseUrl;
  process.env.AUTH_SECRET = 'test-secret';
  await runPostgresSchema();

  const client = createServerClient();
  const username = `zztest_dup_${randomUUID().replace(/-/g, '_')}`.slice(0, 40);

  try {
    const first = await client.auth.admin.createUser({ username, password: 'Aa4453287' });
    assert.equal(first.error, null);

    const duplicate = await client.auth.admin.createUser({ username, password: 'Aa4453287' });
    assert.equal(duplicate.data, null);
    assert.match(duplicate.error?.message || '', /registered|duplicate|unique/i);
  } finally {
    await client.from('auth_users').delete().eq('username', username);
  }
});
