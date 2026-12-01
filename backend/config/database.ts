import "./env";
import type { PoolOptions } from "mysql2/promise";

export interface DatabaseConfig {
  host: string;
  port: number;
  user: string;
  password: string;
  database: string;
  connectionLimit: number;
  connectTimeout: number;
}

/**
 * Resolves MySQL connection settings from DB_* environment variables,
 * falling back to parsing DATABASE_URL if provided.
 */
export function getDatabaseConfig(): DatabaseConfig {
  let host = process.env.DB_HOST?.trim() || "";
  let port = Number(process.env.DB_PORT || 3306);
  let user = process.env.DB_USER?.trim() || "";
  let password = process.env.DB_PASSWORD ?? "";
  let database = process.env.DB_NAME?.trim() || "";

  const urlStr = process.env.DATABASE_URL?.trim();
  if ((!host || !user || !password || !database) && urlStr && urlStr.startsWith("mysql://")) {
    try {
      const parsed = new URL(urlStr);
      if (!host) host = parsed.hostname || "localhost";
      if (!process.env.DB_PORT && parsed.port) port = Number(parsed.port);
      if (!user) user = decodeURIComponent(parsed.username || "");
      if (!password && parsed.password) password = decodeURIComponent(parsed.password);
      if (!database) database = parsed.pathname.replace(/^\//, "");
    } catch {
      // Fallback for passwords containing unencoded '@' (e.g. mysql://user:pass@word@host:3306/db)
      const body = urlStr.slice("mysql://".length);
      const atIdx = body.lastIndexOf("@");
      if (atIdx !== -1) {
        const creds = body.slice(0, atIdx);
        const hostDb = body.slice(atIdx + 1);
        const colonIdx = creds.indexOf(":");
        if (colonIdx !== -1) {
          if (!user) user = decodeURIComponent(creds.slice(0, colonIdx));
          if (!password) password = creds.slice(colonIdx + 1);
        }
        const slashIdx = hostDb.indexOf("/");
        const hostPort = slashIdx !== -1 ? hostDb.slice(0, slashIdx) : hostDb;
        const dbPart = slashIdx !== -1 ? hostDb.slice(slashIdx + 1).split("?")[0] : "";
        const [h, p] = hostPort.split(":");
        if (!host && h) host = h;
        if (!process.env.DB_PORT && p) port = Number(p);
        if (!database && dbPart) database = dbPart;
      }
    }
  }

  // "localhost" can resolve to IPv6 ::1, but shared hosts (e.g. Hostinger) grant
  // MySQL users only on 127.0.0.1 / localhost-socket. Force IPv4 loopback.
  if (!host || host === "localhost" || host === "::1") host = "127.0.0.1";

  return {
    host,
    port: Number.isFinite(port) && port > 0 ? port : 3306,
    user: user || "root",
    password,
    database: database || "bsc_hrms",
    connectionLimit: Math.max(2, Number(process.env.DB_CONNECTION_LIMIT || 10)),
    connectTimeout: 10_000,
  };
}

export function buildPoolOptions(): PoolOptions {
  const cfg = getDatabaseConfig();
  return {
    host: cfg.host,
    port: cfg.port,
    user: cfg.user,
    password: cfg.password,
    database: cfg.database,
    connectionLimit: cfg.connectionLimit,
    connectTimeout: cfg.connectTimeout,
    waitForConnections: true,
    queueLimit: 0,
    enableKeepAlive: true,
    keepAliveInitialDelay: 10_000,
    charset: "utf8mb4",
    timezone: "+00:00",
    supportBigNumbers: true,
    bigNumberStrings: false,
  };
}
