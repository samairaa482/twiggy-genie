import fs from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import pg from 'pg';
import { config } from '../config.js';
import { SCHEMA_SQL } from './schema.js';

export interface QueryResult<T = Record<string, unknown>> {
  rows: T[];
  rowCount: number;
}

interface DbDriver {
  kind: 'pg' | 'pglite';
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<QueryResult<T>>;
  exec(sql: string): Promise<void>;
  close(): Promise<void>;
}

let driver: DbDriver | null = null;
let initPromise: Promise<DbDriver> | null = null;

async function createDriver(): Promise<DbDriver> {
  if (config.databaseUrl) {
    const pool = new pg.Pool({
      connectionString: config.databaseUrl,
      max: 10,
      ssl:
        config.databaseUrl.includes('localhost') || config.databaseUrl.includes('127.0.0.1')
          ? undefined
          : { rejectUnauthorized: false },
    });

    // Quick connectivity check
    const client = await pool.connect();
    client.release();

    const pgDriver: DbDriver = {
      kind: 'pg',
      async query<T>(sql: string, params: unknown[] = []): Promise<QueryResult<T>> {
        const res = await pool.query(sql, params);
        return { rows: res.rows as T[], rowCount: res.rowCount ?? res.rows.length };
      },
      async exec(sql: string): Promise<void> {
        await pool.query(sql);
      },
      async close(): Promise<void> {
        await pool.end();
      },
    };
    await pgDriver.exec(SCHEMA_SQL);
    console.log('[db] Connected to external PostgreSQL (DATABASE_URL)');
    return pgDriver;
  }

  // Zero-config embedded PostgreSQL (PGlite WASM)
  const useMemory = process.env.PGLITE_DATA_DIR === 'memory';
  if (!useMemory) {
    fs.mkdirSync(config.pgliteDataDir, { recursive: true });
  }
  const pglite = useMemory ? new PGlite() : new PGlite(config.pgliteDataDir);
  await pglite.waitReady;

  const pgliteDriver: DbDriver = {
    kind: 'pglite',
    async query<T>(sql: string, params: unknown[] = []): Promise<QueryResult<T>> {
      const res = await pglite.query<T>(sql, params);
      return { rows: res.rows, rowCount: res.affectedRows ?? res.rows.length };
    },
    async exec(sql: string): Promise<void> {
      await pglite.exec(sql);
    },
    async close(): Promise<void> {
      await pglite.close();
    },
  };

  await pgliteDriver.exec(SCHEMA_SQL);
  console.log(
    useMemory
      ? '[db] Using in-memory embedded PostgreSQL (PGlite)'
      : `[db] Using embedded PostgreSQL (PGlite) at ${config.pgliteDataDir}`
  );
  return pgliteDriver;
}

export async function getDb(): Promise<DbDriver> {
  if (driver) return driver;
  if (!initPromise) {
    initPromise = createDriver().then((d) => {
      driver = d;
      return d;
    });
  }
  return initPromise;
}

export async function query<T = Record<string, unknown>>(
  sql: string,
  params: unknown[] = []
): Promise<QueryResult<T>> {
  const db = await getDb();
  return db.query<T>(sql, params);
}

export async function queryOne<T = Record<string, unknown>>(
  sql: string,
  params: unknown[] = []
): Promise<T | null> {
  const res = await query<T>(sql, params);
  return res.rows[0] ?? null;
}

export async function closeDb(): Promise<void> {
  if (driver) {
    await driver.close();
    driver = null;
    initPromise = null;
  }
}

export function getDbKind(): string {
  return driver?.kind ?? (config.databaseUrl ? 'pg' : 'pglite');
}
