import mysql, {
  type Pool,
  type PoolConnection,
  type ResultSetHeader,
  type RowDataPacket,
} from "mysql2/promise";
import { buildPoolOptions, describeCredentialSources, getDatabaseConfig } from "../config/database";

const globalForMysql = globalThis as unknown as {
  mysqlPool?: Pool;
  shutdownHookRegistered?: boolean;
  passwordIndex?: number;
  deniedLogged?: boolean;
};

function isAccessDenied(error: unknown): boolean {
  return Boolean(
    error && typeof error === "object" && (error as { code?: unknown }).code === "ER_ACCESS_DENIED_ERROR",
  );
}

/**
 * After MySQL rejects password candidate `failedIndex`, switch the pool to the
 * next candidate from the environment. Returns false when none is left (the
 * index then wraps to the first candidate so a later request starts over).
 */
async function rotateCredentials(failedIndex: number): Promise<boolean> {
  // Another request already rotated past the password that failed here.
  if ((globalForMysql.passwordIndex ?? 0) !== failedIndex) return true;
  const { passwordCandidates, user, host, database } = getDatabaseConfig();
  const next = failedIndex + 1;
  await closePool().catch(() => undefined);
  if (next >= passwordCandidates.length) {
    globalForMysql.passwordIndex = 0;
    if (!globalForMysql.deniedLogged) {
      globalForMysql.deniedLogged = true;
      console.error(
        `[db] MySQL rejected all ${passwordCandidates.length} configured password(s) for '${user}'@'${host}' on database '${database}'.`,
      );
      console.error(`[db] Credential sources: ${describeCredentialSources()}.`);
      console.error(
        "[db] Fix: open hPanel -> Databases -> MySQL Databases, set a new password for that user (letters and digits only), " +
          "then put the same value in DB_PASSWORD without quotes (or update DATABASE_URL) and restart the app.",
      );
    }
    return false;
  }
  globalForMysql.passwordIndex = next;
  console.warn(
    `[db] access denied with password candidate ${next} of ${passwordCandidates.length}; trying candidate ${next + 1}.`,
  );
  return true;
}

function isTransientDisconnect(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const code = (error as { code?: unknown }).code;
  return code === "ECONNRESET" || code === "PROTOCOL_CONNECTION_LOST" || code === "EPIPE";
}

/** Runs a pool operation, retrying through the password candidates on access denied and once on stale-connection resets. */
async function withCredentialRetry<T>(fn: (pool: Pool) => Promise<T>): Promise<T> {
  const maxAttempts = getDatabaseConfig().passwordCandidates.length + 2;
  let retriedDisconnect = false;
  for (let attempt = 1; ; attempt++) {
    const index = globalForMysql.passwordIndex ?? 0;
    try {
      return await fn(getPool());
    } catch (error) {
      if (!retriedDisconnect && isTransientDisconnect(error)) {
        retriedDisconnect = true;
        await closePool().catch(() => undefined);
        continue;
      }
      if (attempt < maxAttempts && isAccessDenied(error) && (await rotateCredentials(index))) continue;
      throw error;
    }
  }
}

/**
 * Returns the singleton mysql2/promise connection pool.
 */
export function getPool(): Pool {
  if (!globalForMysql.mysqlPool) {
    globalForMysql.mysqlPool = mysql.createPool(buildPoolOptions(globalForMysql.passwordIndex ?? 0));
    // The driver reads and writes DATETIME values as UTC (`timezone: "+00:00"`), so the
    // session must agree: otherwise NOW() and CURRENT_TIMESTAMP column defaults follow
    // the server's zone (e.g. IST) and come back hours in the future. Commands on a
    // connection run in order, so this runs before any query that uses it.
    globalForMysql.mysqlPool.pool.on("connection", (connection) => {
      connection.query("SET time_zone = '+00:00'");
    });
    if (!globalForMysql.shutdownHookRegistered && typeof process !== "undefined") {
      globalForMysql.shutdownHookRegistered = true;
      const shutdown = async () => {
        await closePool().catch(() => undefined);
      };
      process.once("SIGTERM", shutdown);
      process.once("SIGINT", shutdown);
    }
  }
  return globalForMysql.mysqlPool;
}

export const pool = new Proxy({} as Pool, {
  get(_target, prop) {
    const instance = getPool();
    const value = (instance as unknown as Record<string | symbol, unknown>)[prop];
    return typeof value === "function" ? value.bind(instance) : value;
  },
});

export type QueryExecutor = Pick<PoolConnection, "query" | "execute">;

/**
 * Runs a parameterized SELECT query and returns typed rows.
 */
export async function query<T extends RowDataPacket[] | Record<string, unknown>[] = RowDataPacket[]>(
  sql: string,
  params: unknown[] = [],
  conn?: QueryExecutor,
): Promise<T> {
  const [rows] = conn
    ? await conn.query<RowDataPacket[]>(sql, params)
    : await withCredentialRetry((p) => p.query<RowDataPacket[]>(sql, params));
  return rows as unknown as T;
}

/**
 * Runs a parameterized SELECT query and returns the first row or null.
 */
export async function queryOne<T = RowDataPacket>(
  sql: string,
  params: unknown[] = [],
  conn?: QueryExecutor,
): Promise<T | null> {
  const rows = await query<RowDataPacket[]>(sql, params, conn);
  return (rows[0] as unknown as T) ?? null;
}

/**
 * Runs a parameterized INSERT / UPDATE / DELETE / DDL statement.
 */
export async function execute(
  sql: string,
  params: unknown[] = [],
  conn?: QueryExecutor,
): Promise<ResultSetHeader> {
  const [result] = conn
    ? await conn.query<ResultSetHeader>(sql, params)
    : await withCredentialRetry((p) => p.query<ResultSetHeader>(sql, params));
  return result;
}

/**
 * Executes a callback inside a MySQL transaction with automatic commit/rollback
 * and guaranteed connection release.
 */
export async function withTransaction<T>(fn: (conn: PoolConnection) => Promise<T>): Promise<T> {
  const conn = await withCredentialRetry((p) => p.getConnection());
  try {
    await conn.beginTransaction();
    const result = await fn(conn);
    await conn.commit();
    return result;
  } catch (error) {
    await conn.rollback().catch(() => undefined);
    throw error;
  } finally {
    conn.release();
  }
}

/**
 * Verifies MySQL connectivity and returns latency in milliseconds.
 */
export async function checkDatabaseHealth(): Promise<{ ok: boolean; latencyMs: number; error?: string }> {
  const start = Date.now();
  try {
    await query("SELECT 1 AS ok");
    return { ok: true, latencyMs: Date.now() - start };
  } catch (error) {
    return {
      ok: false,
      latencyMs: Date.now() - start,
      error: error instanceof Error ? error.message : "Database health check failed",
    };
  }
}

/**
 * Gracefully closes the MySQL connection pool.
 */
export async function closePool(): Promise<void> {
  if (globalForMysql.mysqlPool) {
    const current = globalForMysql.mysqlPool;
    globalForMysql.mysqlPool = undefined;
    await current.end();
  }
}
