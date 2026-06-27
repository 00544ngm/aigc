import { readFileSync, existsSync, statSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { Pool, PoolClient } from 'pg';
import { loadLocalEnv } from './env';
import { isWholeNullLiteral, nullableCsvValue, requiredCsvValue, requiredNonBlankCsvValue } from './migrationFieldValues';
import { hashPassword, verifyPassword } from '../src/lib/password';

type CsvRow = Record<string, string>;
type Counts = Record<'auth_users' | 'profiles' | 'api_groups' | 'cross_border_templates' | 'usage_logs', number>;

const INITIAL_PASSWORD = 'Sanhe@2026';
const EXPECTED_COUNTS: Counts = {
  auth_users: 30,
  profiles: 30,
  api_groups: 3,
  cross_border_templates: 4,
  usage_logs: 100,
};

const CSV_DEFINITIONS = {
  authUsers: {
    label: 'auth_users',
    header: ['id', 'email', 'created_at'],
  },
  profiles: {
    label: 'profiles',
    header: [
      'id',
      'email',
      'full_name',
      'role',
      'status',
      'created_at',
      'updated_at',
      'api_group_id',
      'image_base_url',
      'image_api_key',
      'image_default_model',
      'image_models',
      'vision_base_url',
      'vision_api_key',
      'vision_default_model',
      'vision_models',
      'api_note',
    ],
  },
  apiGroups: {
    label: 'api_groups',
    header: [
      'id',
      'name',
      'status',
      'image_base_url',
      'image_api_key',
      'image_default_model',
      'image_models',
      'image_size',
      'image_note',
      'vision_base_url',
      'vision_api_key',
      'vision_default_model',
      'vision_models',
      'vision_note',
      'created_by',
      'updated_by',
      'created_at',
      'updated_at',
    ],
  },
  templates: {
    label: 'cross_border_templates',
    header: [
      'id',
      'name',
      'status',
      'prompt_template',
      'negative_prompt',
      'default_image_count',
      'default_image_ratio',
      'default_image_size',
      'sort_order',
      'created_by',
      'updated_by',
      'created_at',
      'updated_at',
    ],
  },
  usageLogs: {
    label: 'usage_logs',
    header: [
      'id',
      'user_id',
      'email',
      'action',
      'model',
      'image_count',
      'prompt',
      'result_url',
      'metadata',
      'created_at',
      'api_group_id',
      'api_group_name',
      'attempt_count',
    ],
  },
} as const;

type CsvKey = keyof typeof CSV_DEFINITIONS;

function normalizeCsvValue(value: string) {
  return value.replace(/^\uFEFF/, '');
}

function parseCsv(text: string, sourceName: string) {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    const next = text[index + 1];

    if (inQuotes) {
      if (char === '"' && next === '"') {
        field += '"';
        index += 1;
      } else if (char === '"') {
        inQuotes = false;
      } else {
        field += char;
      }
      continue;
    }

    if (char === '"') {
      inQuotes = true;
    } else if (char === ',') {
      row.push(field);
      field = '';
    } else if (char === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else if (char === '\r') {
      if (next === '\n') continue;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += char;
    }
  }

  if (inQuotes) throw new Error(`CSV quotes are not closed: ${sourceName}`);
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  while (rows.length && rows[rows.length - 1].every((value) => value === '')) rows.pop();
  if (rows.length < 1) throw new Error(`CSV is empty: ${sourceName}`);
  return rows;
}

function rowsFromCsv(path: string) {
  const matrix = parseCsv(readFileSync(path, 'utf8'), basename(path));
  const header = matrix[0].map(normalizeCsvValue);
  const dataRows = matrix.slice(1);
  const rows = dataRows.map((values, rowIndex) => {
    if (values.length !== header.length) {
      throw new Error(
        `CSV column count mismatch in ${basename(path)} row ${rowIndex + 2}: expected ${header.length}, got ${values.length}`
      );
    }
    return Object.fromEntries(header.map((column, index) => [column, values[index] ?? '']));
  });
  return { header, rows };
}

function sameHeader(left: readonly string[], right: readonly string[]) {
  return left.length === right.length && left.every((value, index) => value === right[index]);
}

function discoverCsvFiles(args: string[]) {
  const paths = args.filter((arg) => arg !== '--dry-run').map((arg) => resolve(arg));
  if (paths.length === 1 && existsSync(paths[0]) && statSync(paths[0]).isDirectory()) {
    return require('node:fs')
      .readdirSync(paths[0])
      .filter((name: string) => name.toLowerCase().endsWith('.csv'))
      .map((name: string) => join(paths[0], name));
  }
  if (paths.length === 0) {
    const dir = resolve(process.cwd(), 'migration-csv');
    if (existsSync(dir) && statSync(dir).isDirectory()) {
      return require('node:fs')
        .readdirSync(dir)
        .filter((name: string) => name.toLowerCase().endsWith('.csv'))
        .map((name: string) => join(dir, name));
    }
  }
  return paths;
}

function loadInput(args: string[]) {
  const files = discoverCsvFiles(args);
  if (files.length !== 5) {
    throw new Error(`Expected exactly 5 CSV files, got ${files.length}.`);
  }

  const found: Partial<Record<CsvKey, { path: string; rows: CsvRow[] }>> = {};
  for (const file of files) {
    if (!existsSync(file)) throw new Error(`CSV file not found: ${file}`);
    const parsed = rowsFromCsv(file);
    const key = (Object.keys(CSV_DEFINITIONS) as CsvKey[]).find((candidate) =>
      sameHeader(parsed.header, CSV_DEFINITIONS[candidate].header)
    );
    if (!key) throw new Error(`Unrecognized CSV header: ${basename(file)}`);
    if (found[key]) throw new Error(`Duplicate CSV for ${CSV_DEFINITIONS[key].label}.`);
    found[key] = { path: file, rows: parsed.rows };
  }

  for (const key of Object.keys(CSV_DEFINITIONS) as CsvKey[]) {
    if (!found[key]) throw new Error(`Missing CSV for ${CSV_DEFINITIONS[key].label}.`);
  }

  return found as Record<CsvKey, { path: string; rows: CsvRow[] }>;
}

function parseRequiredInt(value: string, label: string) {
  const number = Number(requiredNonBlankCsvValue(value, label));
  if (!Number.isInteger(number)) throw new Error(`Invalid integer for ${label}.`);
  return number;
}

function parseMetadata(value: string, rowId: string) {
  if (!value.trim()) return {};
  try {
    return JSON.parse(value);
  } catch {
    throw new Error(`Invalid metadata JSON in usage_logs row ${rowId}.`);
  }
}

function emailPrefix(email: string) {
  const prefix = requiredNonBlankCsvValue(email, 'auth_users.email').split('@')[0]?.trim().toLowerCase();
  if (!prefix) throw new Error(`Invalid email prefix for one auth user.`);
  return prefix;
}

function createUsernameMap(authRows: CsvRow[]) {
  const grouped = new Map<string, CsvRow[]>();
  for (const row of authRows) {
    const prefix = emailPrefix(row.email);
    const rows = grouped.get(prefix) ?? [];
    rows.push(row);
    grouped.set(prefix, rows);
  }

  const idToUsername = new Map<string, string>();
  const usernameRows: Array<{ id: string; username: string; email: string; created_at: string }> = [];
  const duplicateUsernames: string[] = [];
  for (const [prefix, rows] of grouped) {
    rows.sort((left, right) => {
      const byDate =
        new Date(requiredNonBlankCsvValue(left.created_at, 'auth_users.created_at')).getTime() -
        new Date(requiredNonBlankCsvValue(right.created_at, 'auth_users.created_at')).getTime();
      return (
        byDate ||
        requiredNonBlankCsvValue(left.id, 'auth_users.id').localeCompare(
          requiredNonBlankCsvValue(right.id, 'auth_users.id')
        )
      );
    });
    rows.forEach((row, index) => {
      const id = requiredNonBlankCsvValue(row.id, 'auth_users.id');
      const createdAt = requiredNonBlankCsvValue(row.created_at, 'auth_users.created_at');
      const username = index === 0 ? prefix : `${prefix}${index + 1}`;
      if (index > 0) duplicateUsernames.push(username);
      idToUsername.set(id, username);
      usernameRows.push({
        id,
        username,
        email: requiredNonBlankCsvValue(row.email, 'auth_users.email'),
        created_at: createdAt,
      });
    });
  }
  usernameRows.sort((left, right) => left.username.localeCompare(right.username));
  duplicateUsernames.sort((left, right) => left.localeCompare(right));
  return { idToUsername, usernameRows, duplicateUsernames };
}

function quoteIdentifier(value: string) {
  if (!/^[a-z_][a-z0-9_]*$/i.test(value)) throw new Error(`Invalid identifier: ${value}`);
  return `"${value.replace(/"/g, '""')}"`;
}

async function insertRow(client: PoolClient, table: string, columns: string[], values: unknown[], casts: Record<string, string> = {}) {
  const placeholders = columns.map((column, index) => `$${index + 1}${casts[column] ?? ''}`);
  await client.query(
    `insert into public.${quoteIdentifier(table)} (${columns.map(quoteIdentifier).join(', ')}) values (${placeholders.join(
      ', '
    )})`,
    values
  );
}

async function tableCounts(client: PoolClient): Promise<Counts> {
  const result = await client.query(`
    select 'auth_users' as table_name, count(*)::int as count from public.auth_users
    union all select 'profiles', count(*)::int from public.profiles
    union all select 'api_groups', count(*)::int from public.api_groups
    union all select 'cross_border_templates', count(*)::int from public.cross_border_templates
    union all select 'usage_logs', count(*)::int from public.usage_logs
  `);
  return Object.fromEntries(result.rows.map((row) => [row.table_name, row.count])) as Counts;
}

function assertExpectedCsvCounts(input: Record<CsvKey, { path: string; rows: CsvRow[] }>) {
  const actual = {
    auth_users: input.authUsers.rows.length,
    profiles: input.profiles.rows.length,
    api_groups: input.apiGroups.rows.length,
    cross_border_templates: input.templates.rows.length,
    usage_logs: input.usageLogs.rows.length,
  };
  for (const [table, expected] of Object.entries(EXPECTED_COUNTS)) {
    const got = actual[table as keyof Counts];
    if (got !== expected) throw new Error(`CSV count mismatch for ${table}: expected ${expected}, got ${got}.`);
  }
}

async function validateDatabase(client: PoolClient) {
  const counts = await tableCounts(client);
  for (const [table, expected] of Object.entries(EXPECTED_COUNTS)) {
    const got = counts[table as keyof Counts];
    if (got !== expected) throw new Error(`Imported count mismatch for ${table}: expected ${expected}, got ${got}.`);
  }

  const profileOrphans = await client.query(`
    select count(*)::int as count
    from public.profiles p
    left join public.auth_users u on u.id = p.id
    where u.id is null
  `);
  if (profileOrphans.rows[0].count !== 0) throw new Error('profiles.id has orphan rows.');

  const usageOrphans = await client.query(`
    select count(*)::int as count
    from public.usage_logs l
    left join public.auth_users u on u.id = l.user_id
    where l.user_id is not null and u.id is null
  `);
  if (usageOrphans.rows[0].count !== 0) throw new Error('usage_logs.user_id has orphan rows.');

  const badProfileGroups = await client.query(`
    select count(*)::int as count
    from public.profiles p
    left join public.api_groups g on g.id = p.api_group_id
    where p.api_group_id is not null and g.id is null
  `);
  if (badProfileGroups.rows[0].count !== 0) throw new Error('profiles.api_group_id has broken links.');

  const adminCheck = await client.query(`
    select username, role, status
    from public.profiles
    where username = any($1::text[])
    order by username
  `, [['297449102', 'zengting', 'zyt']]);
  const admins = new Map(adminCheck.rows.map((row) => [row.username, row]));
  for (const username of ['297449102', 'zengting', 'zyt']) {
    const row = admins.get(username);
    if (!row || row.role !== 'admin' || row.status !== 'active') {
      throw new Error(`Admin account validation failed for ${username}.`);
    }
  }

  const loginCandidate = await client.query(`
    select a.username, a.password_hash
    from public.auth_users a
    join public.profiles p on p.id = a.id
    where p.status = 'active' and p.role = 'employee'
    order by a.username
    limit 1
  `);
  if (loginCandidate.rows.length !== 1) throw new Error('No active employee account found for login self-check.');
  const canLogin = await verifyPassword(INITIAL_PASSWORD, loginCandidate.rows[0].password_hash);
  if (!canLogin) throw new Error('Login self-check failed.');

  const profileList = await client.query(`
    select username, role, status, (image_api_key is not null and image_api_key <> '') as has_personal_image_api_key
    from public.profiles
    order by username
  `);

  return {
    counts,
    profileList: profileList.rows as Array<{
      username: string;
      role: string;
      status: string;
      has_personal_image_api_key: boolean;
    }>,
    loginSelfCheckUsername: loginCandidate.rows[0].username as string,
  };
}

async function migrate() {
  loadLocalEnv();
  const dryRun = process.argv.includes('--dry-run');
  const input = loadInput(process.argv.slice(2));
  assertExpectedCsvCounts(input);
  const { idToUsername, usernameRows, duplicateUsernames } = createUsernameMap(input.authUsers.rows);
  const apiGroupIds = new Set(input.apiGroups.rows.map((row) => requiredNonBlankCsvValue(row.id, 'api_groups.id')));
  const badProfileApiGroupUsernames = new Set<string>();
  const badUsageApiGroupUsernames = new Set<string>();
  const passwordHash = await hashPassword(INITIAL_PASSWORD);

  if (!process.env.DATABASE_URL) throw new Error('Missing DATABASE_URL in .env.local or environment.');
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const client = await pool.connect();

  try {
    await client.query('begin');
    const beforeCounts = await tableCounts(client);

    await client.query(`
      truncate table
        public.usage_logs,
        public.profiles,
        public.auth_users,
        public.api_groups,
        public.cross_border_templates
      restart identity
    `);

    for (const row of input.apiGroups.rows) {
      await insertRow(
        client,
        'api_groups',
        [
          'id',
          'name',
          'status',
          'image_base_url',
          'image_api_key',
          'image_default_model',
          'image_models',
          'image_size',
          'image_note',
          'vision_base_url',
          'vision_api_key',
          'vision_default_model',
          'vision_models',
          'vision_note',
          'created_by',
          'updated_by',
          'created_at',
          'updated_at',
        ],
        [
          requiredNonBlankCsvValue(row.id, 'api_groups.id'),
          requiredNonBlankCsvValue(row.name, 'api_groups.name'),
          requiredNonBlankCsvValue(row.status, 'api_groups.status'),
          nullableCsvValue(row.image_base_url, 'api_groups.image_base_url'),
          nullableCsvValue(row.image_api_key, 'api_groups.image_api_key'),
          nullableCsvValue(row.image_default_model, 'api_groups.image_default_model'),
          nullableCsvValue(row.image_models, 'api_groups.image_models'),
          nullableCsvValue(row.image_size, 'api_groups.image_size'),
          nullableCsvValue(row.image_note, 'api_groups.image_note'),
          nullableCsvValue(row.vision_base_url, 'api_groups.vision_base_url'),
          nullableCsvValue(row.vision_api_key, 'api_groups.vision_api_key'),
          nullableCsvValue(row.vision_default_model, 'api_groups.vision_default_model'),
          nullableCsvValue(row.vision_models, 'api_groups.vision_models'),
          nullableCsvValue(row.vision_note, 'api_groups.vision_note'),
          nullableCsvValue(row.created_by, 'api_groups.created_by'),
          nullableCsvValue(row.updated_by, 'api_groups.updated_by'),
          requiredNonBlankCsvValue(row.created_at, 'api_groups.created_at'),
          requiredNonBlankCsvValue(row.updated_at, 'api_groups.updated_at'),
        ]
      );
    }

    for (const row of input.authUsers.rows) {
      const id = requiredNonBlankCsvValue(row.id, 'auth_users.id');
      const username = idToUsername.get(id);
      if (!username) throw new Error(`Missing username mapping for auth user ${id}.`);
      await insertRow(client, 'auth_users', ['id', 'username', 'password_hash', 'created_at'], [
        id,
        requiredNonBlankCsvValue(username, 'auth_users.username'),
        passwordHash,
        requiredNonBlankCsvValue(row.created_at, 'auth_users.created_at'),
      ]);
    }

    for (const row of input.profiles.rows) {
      const id = requiredNonBlankCsvValue(row.id, 'profiles.id');
      const username = idToUsername.get(id);
      if (!username) throw new Error(`Profile has no matching auth user: ${id}.`);
      const apiGroupId = nullableCsvValue(row.api_group_id, 'profiles.api_group_id');
      const validApiGroupId = apiGroupId && apiGroupIds.has(apiGroupId) ? apiGroupId : null;
      if ((apiGroupId && !validApiGroupId) || isWholeNullLiteral(row.api_group_id)) {
        badProfileApiGroupUsernames.add(username);
      }
      await insertRow(
        client,
        'profiles',
        [
          'id',
          'username',
          'full_name',
          'role',
          'status',
          'created_at',
          'updated_at',
          'api_group_id',
          'image_base_url',
          'image_api_key',
          'image_default_model',
          'image_models',
          'vision_base_url',
          'vision_api_key',
          'vision_default_model',
          'vision_models',
          'api_note',
        ],
        [
          id,
          requiredNonBlankCsvValue(username, 'profiles.username'),
          nullableCsvValue(row.full_name, 'profiles.full_name'),
          requiredNonBlankCsvValue(row.role, 'profiles.role'),
          requiredNonBlankCsvValue(row.status, 'profiles.status'),
          requiredNonBlankCsvValue(row.created_at, 'profiles.created_at'),
          requiredNonBlankCsvValue(row.updated_at, 'profiles.updated_at'),
          validApiGroupId,
          nullableCsvValue(row.image_base_url, 'profiles.image_base_url'),
          nullableCsvValue(row.image_api_key, 'profiles.image_api_key'),
          nullableCsvValue(row.image_default_model, 'profiles.image_default_model'),
          nullableCsvValue(row.image_models, 'profiles.image_models'),
          nullableCsvValue(row.vision_base_url, 'profiles.vision_base_url'),
          nullableCsvValue(row.vision_api_key, 'profiles.vision_api_key'),
          nullableCsvValue(row.vision_default_model, 'profiles.vision_default_model'),
          nullableCsvValue(row.vision_models, 'profiles.vision_models'),
          nullableCsvValue(row.api_note, 'profiles.api_note'),
        ]
      );
    }

    const templates = [...input.templates.rows].sort((left, right) =>
      parseRequiredInt(left.sort_order, 'cross_border_templates.sort_order') -
      parseRequiredInt(right.sort_order, 'cross_border_templates.sort_order')
    );
    for (const row of templates) {
      await insertRow(
        client,
        'cross_border_templates',
        [
          'id',
          'name',
          'status',
          'prompt_template',
          'negative_prompt',
          'default_image_count',
          'default_image_ratio',
          'default_image_size',
          'sort_order',
          'created_by',
          'updated_by',
          'created_at',
          'updated_at',
        ],
        [
          requiredNonBlankCsvValue(row.id, 'cross_border_templates.id'),
          requiredNonBlankCsvValue(row.name, 'cross_border_templates.name'),
          requiredNonBlankCsvValue(row.status, 'cross_border_templates.status'),
          requiredCsvValue(row.prompt_template, 'cross_border_templates.prompt_template'),
          requiredCsvValue(row.negative_prompt, 'cross_border_templates.negative_prompt'),
          parseRequiredInt(row.default_image_count, 'cross_border_templates.default_image_count'),
          requiredNonBlankCsvValue(row.default_image_ratio, 'cross_border_templates.default_image_ratio'),
          requiredNonBlankCsvValue(row.default_image_size, 'cross_border_templates.default_image_size'),
          parseRequiredInt(row.sort_order, 'cross_border_templates.sort_order'),
          nullableCsvValue(row.created_by, 'cross_border_templates.created_by'),
          nullableCsvValue(row.updated_by, 'cross_border_templates.updated_by'),
          requiredNonBlankCsvValue(row.created_at, 'cross_border_templates.created_at'),
          requiredNonBlankCsvValue(row.updated_at, 'cross_border_templates.updated_at'),
        ]
      );
    }

    for (const row of input.usageLogs.rows) {
      const id = requiredNonBlankCsvValue(row.id, 'usage_logs.id');
      const userId = nullableCsvValue(row.user_id, 'usage_logs.user_id');
      if (!userId) throw new Error(`Usage log is missing user_id for username mapping: ${id}.`);
      const username = idToUsername.get(userId);
      if (!username) throw new Error(`Usage log has no matching auth user: ${id}.`);
      const apiGroupId = nullableCsvValue(row.api_group_id, 'usage_logs.api_group_id');
      const validApiGroupId = apiGroupId && apiGroupIds.has(apiGroupId) ? apiGroupId : null;
      if (apiGroupId && !validApiGroupId) badUsageApiGroupUsernames.add(username);
      await insertRow(
        client,
        'usage_logs',
        [
          'id',
          'user_id',
          'username',
          'action',
          'model',
          'image_count',
          'prompt',
          'result_url',
          'metadata',
          'created_at',
          'api_group_id',
          'api_group_name',
          'attempt_count',
        ],
        [
          id,
          userId,
          requiredNonBlankCsvValue(username, 'usage_logs.username'),
          requiredNonBlankCsvValue(row.action, 'usage_logs.action'),
          nullableCsvValue(row.model, 'usage_logs.model'),
          parseRequiredInt(row.image_count, 'usage_logs.image_count'),
          nullableCsvValue(row.prompt, 'usage_logs.prompt'),
          nullableCsvValue(row.result_url, 'usage_logs.result_url'),
          JSON.stringify(parseMetadata(row.metadata, id)),
          requiredNonBlankCsvValue(row.created_at, 'usage_logs.created_at'),
          validApiGroupId,
          nullableCsvValue(row.api_group_name, 'usage_logs.api_group_name'),
          parseRequiredInt(row.attempt_count, 'usage_logs.attempt_count'),
        ],
        { metadata: '::jsonb' }
      );
    }

    const validation = await validateDatabase(client);
    if (dryRun) {
      await client.query('rollback');
    } else {
      await client.query('commit');
    }

    const badLinkUsernames = Array.from(new Set([...badProfileApiGroupUsernames, ...badUsageApiGroupUsernames])).sort();
    console.log(
      JSON.stringify(
        {
          mode: dryRun ? 'dry-run-rolled-back' : 'committed',
          csvFiles: Object.fromEntries(
            (Object.keys(input) as CsvKey[]).map((key) => [CSV_DEFINITIONS[key].label, basename(input[key].path)])
          ),
          beforeCounts,
          afterCounts: validation.counts,
          usernameMap: usernameRows.map((row) => ({ id: row.id, username: row.username, created_at: row.created_at })),
          duplicateUsernames,
          nullifiedBadApiGroupUsernames: badLinkUsernames,
          loginSelfCheckUsername: validation.loginSelfCheckUsername,
          profiles: validation.profileList.map((row) => ({
            username: row.username,
            role: row.role,
            status: row.status,
            hasPersonalImageApiKey: row.has_personal_image_api_key,
          })),
        },
        null,
        2
      )
    );
  } catch (error) {
    try {
      await client.query('rollback');
    } catch {
      // Ignore rollback errors so the original error remains visible.
    }
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
}

migrate().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
