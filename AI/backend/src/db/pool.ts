import { Pool, PoolClient, QueryResult, QueryResultRow } from 'pg';
import { newDb } from 'pg-mem';

export interface DbPool {
  query<T extends QueryResultRow = QueryResultRow>(
    text: string,
    params?: unknown[]
  ): Promise<QueryResult<T>>;
  connect(): Promise<PoolClient>;
  end(): Promise<void>;
}

let activePool: DbPool | null = null;
let isInMemory = false;

export function createPool(): DbPool {
  if (activePool) return activePool;

  const databaseUrl = process.env.DATABASE_URL;
  const forceMemory = process.env.USE_IN_MEMORY_DB === 'true' || !databaseUrl;

  if (forceMemory) {
    isInMemory = true;
    const mem = newDb({ autoCreateForeignKeyIndices: true });
    const { Pool: MemPool } = mem.adapters.createPg();
    activePool = new MemPool() as unknown as DbPool;
    return activePool;
  }

  isInMemory = false;
  const pgPool = new Pool({
    connectionString: databaseUrl,
  });
  activePool = pgPool;
  return pgPool;
}

export function isUsingInMemoryDb(): boolean {
  return isInMemory;
}

export function resetPoolForTests(): void {
  activePool = null;
}

export async function withTransaction<T>(
  pool: DbPool,
  fn: (client: PoolClient) => Promise<T>
): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}
