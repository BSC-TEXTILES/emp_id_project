import { afterEach, describe, expect, it } from "vitest";
import { cleanEnvValue, getDatabaseConfig, parseDatabaseUrl } from "../config/database";

const KEYS = ["DB_HOST", "DB_PORT", "DB_USER", "DB_PASSWORD", "DB_NAME", "DATABASE_URL"] as const;
const saved = Object.fromEntries(KEYS.map((k) => [k, process.env[k]]));

function setEnv(values: Partial<Record<(typeof KEYS)[number], string>>) {
  for (const k of KEYS) delete process.env[k];
  Object.assign(process.env, values);
}

afterEach(() => {
  for (const k of KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
});

describe("cleanEnvValue", () => {
  it("strips wrapping quotes, whitespace and CR", () => {
    expect(cleanEnvValue(' "p@ss word" \r')).toBe("p@ss word");
    expect(cleanEnvValue("'abc'")).toBe("abc");
    expect(cleanEnvValue('"abc')).toBe('"abc');
    expect(cleanEnvValue(undefined)).toBe("");
  });
});

describe("parseDatabaseUrl", () => {
  it("decodes an encoded password", () => {
    expect(parseDatabaseUrl("mysql://u:Pa%40ss@127.0.0.1:3307/db")).toMatchObject({
      user: "u",
      password: "Pa@ss",
      rawPassword: "Pa%40ss",
      host: "127.0.0.1",
      port: 3307,
      database: "db",
    });
  });

  it("tolerates an unencoded @ in the password", () => {
    expect(parseDatabaseUrl("mysql://u:Pa@ss@host/db?x=1")).toMatchObject({ password: "Pa@ss", host: "host", database: "db" });
  });
});

describe("getDatabaseConfig password candidates", () => {
  it("uses a quoted DB_PASSWORD without its quotes and falls back to DATABASE_URL", () => {
    setEnv({ DB_USER: "u", DB_NAME: "db", DB_PASSWORD: '"wrong"', DATABASE_URL: "mysql://u:Right%40Pw@localhost:3306/db" });
    const cfg = getDatabaseConfig();
    expect(cfg.password).toBe("wrong");
    expect(cfg.passwordCandidates).toEqual(["wrong", "Right@Pw", "Right%40Pw"]);
    expect(cfg.host).toBe("127.0.0.1");
  });

  it("adds the decoded form of a URL-encoded DB_PASSWORD", () => {
    setEnv({ DB_PASSWORD: "Pw%402026" });
    expect(getDatabaseConfig().passwordCandidates).toEqual(["Pw%402026", "Pw@2026"]);
  });

  it("fills missing DB_* fields from DATABASE_URL", () => {
    setEnv({ DATABASE_URL: "mysql://app:secret@db.local:3310/hrms" });
    const cfg = getDatabaseConfig();
    expect(cfg).toMatchObject({ user: "app", password: "secret", host: "db.local", port: 3310, database: "hrms" });
  });
});
