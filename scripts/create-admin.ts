import { loadLocalEnv } from './env';
import { createServerClient } from '../src/lib/serverClient';
import { runPostgresSchema } from '../src/lib/postgresSchema';
import { hashPassword } from '../src/lib/password';

loadLocalEnv();

const username = (process.env.ADMIN_USERNAME || 'admin').trim().toLowerCase();
const password = process.env.ADMIN_PASSWORD || 'Aa4453287';
const fullName = process.env.ADMIN_FULL_NAME || '管理员';

async function main() {
  await runPostgresSchema();

  const client = createServerClient();
  const { data: existingRows, error: existingError } = await client
    .from('auth_users')
    .select('id,username,created_at')
    .eq('username', username)
    .limit(1);

  if (existingError) throw new Error(existingError.message);

  let user = Array.isArray(existingRows) ? existingRows[0] : null;

  if (!user) {
    const { data: created, error } = await client.auth.admin.createUser({
      username,
      password,
      user_metadata: { full_name: fullName },
    });
    if (error || !created?.user) throw new Error(error?.message || 'Create admin failed');
    user = created.user;
  } else {
    const password_hash = await hashPassword(password);
    const { error } = await client
      .from('auth_users')
      .update({ password_hash, updated_at: new Date().toISOString() })
      .eq('id', user.id);
    if (error) throw new Error(error.message);
  }

  const now = new Date().toISOString();
  const { error: profileError } = await client.from('profiles').upsert(
    {
      id: user.id,
      username,
      full_name: fullName,
      role: 'admin',
      status: 'active',
      created_at: user.created_at || now,
      updated_at: now,
    },
    { onConflict: 'id' }
  );

  if (profileError) throw new Error(profileError.message);

  console.log(`Admin account is ready: ${username}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
