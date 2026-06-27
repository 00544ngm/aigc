import { Pool, PoolClient } from 'pg';
import { getAuthSecret, getDatabaseUrl } from './dbConfig';
import { signAuthToken, verifyAuthToken } from './authToken';
import { hashPassword } from './password';

type DbError = { message: string };
type DbResult<T> = { data: T | null; error: DbError | null };
type AuthUserResult = { data: { user: AuthUser | null }; error: DbError | null };
type FilterOperator = '=' | '!=' | '>=' | '<=' | '>' | '<' | 'in';
type Filter = { column: string; operator: FilterOperator; value: unknown };
type Sort = { column: string; ascending: boolean };

type CreateUserInput = {
  username: string;
  password: string;
  user_metadata?: { full_name?: string };
};

export type AuthUser = {
  id: string;
  username: string;
  created_at?: string;
};

const globalForPg = globalThis as unknown as { __sanhePgPool?: Pool };

function getPool() {
  if (!globalForPg.__sanhePgPool) {
    globalForPg.__sanhePgPool = new Pool({ connectionString: getDatabaseUrl() });
  }
  return globalForPg.__sanhePgPool;
}

function dbError(error: unknown): DbError {
  return { message: error instanceof Error ? error.message : String(error) };
}

function normalizeUsername(value: string) {
  return value.trim().toLowerCase();
}

function quoteIdent(identifier: string) {
  if (!/^[a-z_][a-z0-9_]*$/i.test(identifier)) {
    throw new Error(`Invalid SQL identifier: ${identifier}`);
  }
  return `"${identifier.replace(/"/g, '""')}"`;
}

function selectList(columns?: string) {
  if (!columns || columns.trim() === '*') return '*';
  return columns
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean)
    .map(quoteIdent)
    .join(', ');
}

class TableQuery {
  private operation: 'select' | 'insert' | 'update' | 'delete' | null = null;
  private columns = '*';
  private returningColumns: string | null = null;
  private filters: Filter[] = [];
  private sorts: Sort[] = [];
  private rowLimit: number | null = null;
  private payload: any;

  constructor(private pool: Pool, private table: string) {}

  select(columns = '*') {
    if (this.operation === 'insert' || this.operation === 'update') {
      this.returningColumns = columns;
    } else {
      this.operation = 'select';
      this.columns = columns;
    }
    return this;
  }

  insert(values: any) {
    this.operation = 'insert';
    this.payload = values;
    return this;
  }

  update(values: any) {
    this.operation = 'update';
    this.payload = values;
    return this;
  }

  delete() {
    this.operation = 'delete';
    return this;
  }

  async upsert(values: any, options: { onConflict: string }): Promise<DbResult<any>> {
    try {
      const rows = Array.isArray(values) ? values : [values];
      if (!rows.length) return { data: null, error: null };
      const columns = Object.keys(rows[0]).filter((column) => rows[0][column] !== undefined);
      const params: unknown[] = [];
      const valuesSql = rows
        .map((row) => `(${columns.map((column) => `$${params.push(row[column])}`).join(', ')})`)
        .join(', ');
      const conflict = quoteIdent(options.onConflict);
      const updates = columns
        .filter((column) => column !== options.onConflict)
        .map((column) => `${quoteIdent(column)} = excluded.${quoteIdent(column)}`)
        .join(', ');
      const conflictSql = updates ? `do update set ${updates}` : 'do nothing';
      const sql = `insert into ${quoteIdent(this.table)} (${columns.map(quoteIdent).join(
        ', '
      )}) values ${valuesSql} on conflict (${conflict}) ${conflictSql}`;
      await this.pool.query(sql, params);
      return { data: null, error: null };
    } catch (error) {
      return { data: null, error: dbError(error) };
    }
  }

  eq(column: string, value: unknown) {
    this.filters.push({ column, operator: '=', value });
    return this;
  }

  neq(column: string, value: unknown) {
    this.filters.push({ column, operator: '!=', value });
    return this;
  }

  gte(column: string, value: unknown) {
    this.filters.push({ column, operator: '>=', value });
    return this;
  }

  lte(column: string, value: unknown) {
    this.filters.push({ column, operator: '<=', value });
    return this;
  }

  gt(column: string, value: unknown) {
    this.filters.push({ column, operator: '>', value });
    return this;
  }

  lt(column: string, value: unknown) {
    this.filters.push({ column, operator: '<', value });
    return this;
  }

  in(column: string, value: unknown[]) {
    this.filters.push({ column, operator: 'in', value });
    return this;
  }

  order(column: string, options?: { ascending?: boolean }) {
    this.sorts.push({ column, ascending: options?.ascending !== false });
    return this;
  }

  limit(value: number) {
    this.rowLimit = value;
    return this;
  }

  async maybeSingle() {
    const result = await this.execute();
    if (result.error) return result;
    const rows = Array.isArray(result.data) ? result.data : [];
    if (rows.length > 1) return { data: null, error: { message: 'Multiple rows returned' } };
    return { data: rows[0] || null, error: null };
  }

  async single() {
    const result = await this.execute();
    if (result.error) return result;
    const rows = Array.isArray(result.data) ? result.data : [];
    if (rows.length !== 1) return { data: null, error: { message: `Expected exactly one row, got ${rows.length}` } };
    return { data: rows[0], error: null };
  }

  then<TResult1 = DbResult<any[]>, TResult2 = never>(
    onfulfilled?: ((value: DbResult<any[]>) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: any) => TResult2 | PromiseLike<TResult2>) | null
  ) {
    return this.execute().then(onfulfilled, onrejected);
  }

  private addWhere(params: unknown[]) {
    if (!this.filters.length) return '';
    const clauses = this.filters.map((filter) => {
      if (filter.operator === 'in') {
        const values = Array.isArray(filter.value) ? filter.value : [];
        if (!values.length) return 'false';
        params.push(values);
        return `${quoteIdent(filter.column)} = any($${params.length})`;
      }
      params.push(filter.value);
      return `${quoteIdent(filter.column)} ${filter.operator} $${params.length}`;
    });
    return ` where ${clauses.join(' and ')}`;
  }

  private addOrderAndLimit() {
    const order = this.sorts.length
      ? ` order by ${this.sorts
          .map((sort) => `${quoteIdent(sort.column)} ${sort.ascending ? 'asc' : 'desc'}`)
          .join(', ')}`
      : '';
    const limit = this.rowLimit ? ` limit ${Math.max(1, Math.floor(this.rowLimit))}` : '';
    return `${order}${limit}`;
  }

  private async execute(): Promise<DbResult<any[]>> {
    try {
      const operation = this.operation || 'select';
      if (operation === 'select') return await this.executeSelect();
      if (operation === 'insert') return await this.executeInsert();
      if (operation === 'update') return await this.executeUpdate();
      return await this.executeDelete();
    } catch (error) {
      return { data: null, error: dbError(error) };
    }
  }

  private async executeSelect() {
    const params: unknown[] = [];
    const sql = `select ${selectList(this.columns)} from ${quoteIdent(this.table)}${this.addWhere(
      params
    )}${this.addOrderAndLimit()}`;
    const result = await this.pool.query(sql, params);
    return { data: result.rows, error: null };
  }

  private async executeInsert() {
    const rows = Array.isArray(this.payload) ? this.payload : [this.payload];
    if (!rows.length) return { data: [], error: null };
    const columns = Object.keys(rows[0]).filter((column) => rows[0][column] !== undefined);
    const params: unknown[] = [];
    const valuesSql = rows
      .map((row) => `(${columns.map((column) => `$${params.push(row[column])}`).join(', ')})`)
      .join(', ');
    const returning = this.returningColumns ? ` returning ${selectList(this.returningColumns)}` : '';
    const sql = `insert into ${quoteIdent(this.table)} (${columns.map(quoteIdent).join(', ')}) values ${valuesSql}${returning}`;
    const result = await this.pool.query(sql, params);
    return { data: this.returningColumns ? result.rows : null, error: null };
  }

  private async executeUpdate() {
    if (!this.filters.length) throw new Error('Refusing unfiltered update; add at least one filter condition.');
    const columns = Object.keys(this.payload).filter((column) => this.payload[column] !== undefined);
    const params: unknown[] = [];
    const setSql = columns.map((column) => `${quoteIdent(column)} = $${params.push(this.payload[column])}`).join(', ');
    const returning = this.returningColumns ? ` returning ${selectList(this.returningColumns)}` : '';
    const sql = `update ${quoteIdent(this.table)} set ${setSql}${this.addWhere(params)}${returning}`;
    const result = await this.pool.query(sql, params);
    return { data: this.returningColumns ? result.rows : null, error: null };
  }

  private async executeDelete() {
    if (!this.filters.length) throw new Error('Refusing unfiltered delete; add at least one filter condition.');
    const params: unknown[] = [];
    const sql = `delete from ${quoteIdent(this.table)}${this.addWhere(params)}`;
    await this.pool.query(sql, params);
    return { data: null, error: null };
  }
}

export function createServerClient() {
  const pool = getPool();

  return {
    auth: {
      async getUser(token: string): Promise<AuthUserResult> {
        try {
          const verified = verifyAuthToken(token, getAuthSecret());
          if (!verified) return { data: { user: null }, error: { message: 'Invalid token' } };
          const result = await pool.query(
            'select id, username, created_at from public.auth_users where id = $1 and username = $2 limit 1',
            [verified.id, verified.username]
          );
          const user = result.rows[0] || null;
          if (!user) return { data: { user: null }, error: { message: 'Invalid token' } };
          return { data: { user }, error: null };
        } catch (error) {
          return { data: { user: null }, error: dbError(error) };
        }
      },
      admin: {
        async createUser(input: CreateUserInput): Promise<DbResult<{ user: AuthUser }>> {
          try {
            const username = normalizeUsername(input.username);
            const passwordHash = await hashPassword(input.password);
            const result = await pool.query(
              'insert into public.auth_users (username, password_hash) values ($1, $2) returning id, username, created_at',
              [username, passwordHash]
            );
            return { data: { user: result.rows[0] }, error: null };
          } catch (error: any) {
            const message = error?.code === '23505' ? 'User already registered' : error?.message || String(error);
            return { data: null, error: { message } };
          }
        },
      },
    },
    from(table: string) {
      return new TableQuery(pool, table);
    },
    async withTransaction<T>(callback: (client: PoolClient) => Promise<T>) {
      const transaction = await pool.connect();
      try {
        await transaction.query('begin');
        const result = await callback(transaction);
        await transaction.query('commit');
        return result;
      } catch (error) {
        await transaction.query('rollback');
        throw error;
      } finally {
        transaction.release();
      }
    },
    signUser(user: AuthUser) {
      return signAuthToken({ id: user.id, username: user.username }, getAuthSecret());
    },
  };
}
