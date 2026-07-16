import sql, { type ConnectionPool, type Request } from "mssql";
import type { AppConfig } from "./config.js";

// @types/mssql doesn't declare the per-request `timeout` override, even
// though the underlying driver supports it (https://www.npmjs.com/package/mssql#requesttimeout).
type RequestWithTimeout = Request & { timeout?: number };

let poolPromise: Promise<ConnectionPool> | null = null;

export function getPool(config: AppConfig): Promise<ConnectionPool> {
  if (!poolPromise) {
    const pool = new sql.ConnectionPool({
      server: config.db.server,
      port: config.db.port,
      database: config.db.database,
      user: config.db.user,
      password: config.db.password,
      connectionTimeout: config.db.connectTimeoutMs,
      requestTimeout: config.db.requestTimeoutMs,
      options: {
        encrypt: config.db.encrypt,
        trustServerCertificate: config.db.trustServerCertificate,
        // JTL-Wawi is read from a fixed Mandant DB; no need for MARS.
      },
      pool: {
        max: 5,
        min: 0,
        idleTimeoutMillis: 30_000,
      },
    });
    poolPromise = pool.connect().catch((err) => {
      // Allow retrying a fresh connect on the next call after a failure.
      poolPromise = null;
      throw err;
    });
  }
  return poolPromise;
}

export async function closePool(): Promise<void> {
  if (poolPromise) {
    const pool = await poolPromise.catch(() => null);
    poolPromise = null;
    await pool?.close();
  }
}

export interface QueryResult {
  columns: string[];
  rows: Record<string, unknown>[];
  truncated: boolean;
  rowCount: number;
}

/**
 * Runs an already-validated read-only SQL statement, streaming rows so we
 * can stop pulling data (and cancel the request) once maxRows is exceeded
 * instead of buffering an unbounded result set in memory.
 */
export function runQuery(
  pool: ConnectionPool,
  sqlText: string,
  opts: { maxRows: number; timeoutMs: number }
): Promise<QueryResult> {
  return new Promise((resolve, reject) => {
    const request = pool.request() as RequestWithTimeout;
    request.stream = true;
    request.timeout = opts.timeoutMs;

    const rows: Record<string, unknown>[] = [];
    let columns: string[] = [];
    let truncated = false;
    let settled = false;

    const settleResolve = (result: QueryResult) => {
      if (settled) return;
      settled = true;
      resolve(result);
    };
    const settleReject = (err: unknown) => {
      if (settled) return;
      settled = true;
      reject(err);
    };

    request.on("recordset", (recordset) => {
      columns = Object.keys(recordset);
    });

    request.on("row", (row) => {
      if (rows.length >= opts.maxRows) {
        truncated = true;
        request.cancel();
        return;
      }
      rows.push(row);
    });

    request.on("error", (err) => {
      // A cancel() after hitting maxRows surfaces as an error too; treat
      // that specific case as a normal (truncated) completion.
      if (truncated) return;
      settleReject(err);
    });

    request.on("done", () => {
      settleResolve({ columns, rows, truncated, rowCount: rows.length });
    });

    request.query(sqlText);
  });
}
