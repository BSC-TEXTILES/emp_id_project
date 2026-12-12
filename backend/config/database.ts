import "./env";
import type { PoolOptions } from "mysql2/promise";

export interface DatabaseConfig {
  host: string;
  port: number;
  user: string;
  password: string;
  /**
   * Every distinct password the environment could mean, most likely first.
   * Hosting panels often keep pasted quotes or a URL-encoded copy (`%40` for `@`),
   * so the pool falls back through these on `ER_ACCESS_DENIED_ERROR`.
   */
  passwordCandidates: string[];
  database: string;
  connectionLimit: number;
  connectTimeout: number;
}

/** Trims a raw env value and strips one layer of wrapping quotes. */
export function cleanEnvValue(value: string | undefined | null): string {
  if (value == null) return "";
  let v = value.replace(/\r/g, "").trim();
  if (v.length >= 2 && ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'")))) {
    v = v.slice(1, -1);
  }
  return v;
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

interface UrlParts {
  host?: string;
  port?: number;
  user?: string;
  password?: string;
  rawPassword?: string;
  database?: string;
}

/** Parses mysql://user:pass@host:port/db, tolerating an unencoded '@' in the password. */
export function parseDatabaseUrl(urlStr: string): UrlParts | null {
  if (!urlStr.startsWith("mysql://")) return null;
  const body = urlStr.slice("mysql://".length);
  const atIdx = body.lastIndexOf("@");
  if (atIdx === -1) return null;
  const creds = body.slice(0, atIdx);
  const hostDb = body.slice(atIdx + 1);
  const colonIdx = creds.indexOf(":");
  const rawUser = colonIdx === -1 ? creds : creds.slice(0, colonIdx);
  const rawPassword = colonIdx === -1 ? undefined : creds.slice(colonIdx + 1);
  const slashIdx = hostDb.indexOf("/");
  const hostPort = slashIdx !== -1 ? hostDb.slice(0, slashIdx) : hostDb;
  const dbPart = slashIdx !== -1 ? hostDb.slice(slashIdx + 1).split("?")[0] : "";
  const [h, p] = hostPort.split(":");
  return {
    host: h || undefined,
    port: p ? Number(p) : undefined,
    user: rawUser ? safeDecode(rawUser) : undefined,
    password: rawPassword !== undefined ? safeDecode(rawPassword) : undefined,
    rawPassword,
    database: dbPart ? safeDecode(dbPart) : undefined,
  };
}

/**
 * Resolves MySQL connection settings from DB_* environment variables,
 * falling back to parsing DATABASE_URL if provided.
 */
export function getDatabaseConfig(): DatabaseConfig {
  let host = cleanEnvValue(process.env.DB_HOST);
  let port = Number(cleanEnvValue(process.env.DB_PORT) || 3306);
  let user = cleanEnvValue(process.env.DB_USER);
  const envPassword = process.env.DB_PASSWORD == null ? undefined : cleanEnvValue(process.env.DB_PASSWORD);
  let database = cleanEnvValue(process.env.DB_NAME);

  const url = parseDatabaseUrl(cleanEnvValue(process.env.DATABASE_URL));
  if (url) {
    if (!host && url.host) host = url.host;
    if (!cleanEnvValue(process.env.DB_PORT) && url.port) port = url.port;
    if (!user && url.user) user = url.user;
    if (!database && url.database) database = url.database;
  }

  const candidates: string[] = [];
  const add = (value: string | undefined) => {
    if (value !== undefined && !candidates.includes(value)) candidates.push(value);
  };
  if (envPassword) {
    add(envPassword);
    if (/%[0-9a-f]{2}/i.test(envPassword)) add(safeDecode(envPassword));
  }
  if (url) {
    add(url.password);
    add(url.rawPassword);
  }
  if (candidates.length === 0) add(envPassword ?? "");

  // "localhost" can resolve to IPv6 ::1, but shared hosts (e.g. Hostinger) grant
  // MySQL users only on 127.0.0.1 / localhost-socket. Force IPv4 loopback.
  if (!host || host === "localhost" || host === "::1") host = "127.0.0.1";

  return {
    host,
    port: Number.isFinite(port) && port > 0 ? port : 3306,
    user: user || "root",
    password: candidates[0],
    passwordCandidates: candidates,
    database: database || "bsc_hrms",
    connectionLimit: Math.max(2, Number(process.env.DB_CONNECTION_LIMIT || 10)),
    connectTimeout: 10_000,
  };
}

/**
 * Describes which environment values supplied the database credentials, without
 * revealing them, so an `Access denied` deployment can be diagnosed from the log.
 */
export function describeCredentialSources(): string {
  const parts: string[] = [];
  const envPassword = cleanEnvValue(process.env.DB_PASSWORD);
  const url = cleanEnvValue(process.env.DATABASE_URL);
  parts.push(envPassword ? `DB_PASSWORD set (${envPassword.length} chars)` : "DB_PASSWORD empty");
  parts.push(url ? `DATABASE_URL set (${url.length} chars)` : "DATABASE_URL empty");
  parts.push(`DB_USER=${cleanEnvValue(process.env.DB_USER) || "(unset)"}`);
  parts.push(`DB_HOST=${cleanEnvValue(process.env.DB_HOST) || "(unset)"}`);
  parts.push(`DB_NAME=${cleanEnvValue(process.env.DB_NAME) || "(unset)"}`);
  return parts.join(", ");
}

function isLoopbackHost(host: string): boolean {
  return host === "127.0.0.1" || host === "localhost" || host === "::1" || host.startsWith("/");
}

function isTruthy(value: string | undefined): boolean {
  const v = cleanEnvValue(value).toLowerCase();
  return v === "true" || v === "1" || v === "yes";
}

export function buildPoolOptions(passwordIndex = 0): PoolOptions & { maxAllowedPacket?: number } {
  const cfg = getDatabaseConfig();
  const password = cfg.passwordCandidates[passwordIndex] ?? cfg.password;
  const rawMaxPacket = Number(process.env.DB_MAX_ALLOWED_PACKET || 64 * 1024 * 1024);
  const maxAllowedPacket = Number.isSafeInteger(rawMaxPacket) && rawMaxPacket >= 1024 * 1024 ? rawMaxPacket : 64 * 1024 * 1024;
  return {
    host: cfg.host,
    port: cfg.port,
    user: cfg.user,
    password,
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
    maxAllowedPacket,
    // MySQL 8 users default to caching_sha2_password, which needs the server's
    // RSA key on a non-TLS connection. Over loopback there is no network path to
    // attack, and shared hosts (Hostinger) serve MySQL on 127.0.0.1 without TLS.
    // For a remote database the key is only fetched when explicitly allowed.
    allowPublicKeyRetrieval: isLoopbackHost(cfg.host) || isTruthy(process.env.DB_ALLOW_PUBLIC_KEY_RETRIEVAL),
  };
}
