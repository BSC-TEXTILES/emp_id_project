import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { adaptiveRateLimiter, clientIdentity } from "../lib/security/rate-limiter";

let ipCounter = 0;
/** A fresh network address per test, so in-memory counters never collide. */
function freshIp(): string {
  ipCounter += 1;
  return `203.0.113.${ipCounter}`;
}

function req(path: string, { ip, session, method = "GET" }: { ip: string; session?: string; method?: string }): NextRequest {
  const headers = new Headers({ "x-forwarded-for": ip });
  if (session) headers.set("cookie", `bsc_session=${session}`);
  return new NextRequest(`http://127.0.0.1:3000${path}`, { method, headers });
}

async function statuses(make: () => NextRequest, times: number): Promise<number[]> {
  const out: number[] = [];
  for (let i = 0; i < times; i++) out.push((await adaptiveRateLimiter(make()))?.status ?? 200);
  return out;
}

const token = (n: number) => `session-token-${String(n).padStart(24, "0")}`;

describe("proxy rate limiter", () => {
  it("counts signed-in traffic per session, not per shared office IP", async () => {
    const office = freshIp();
    // One colleague uses up their own allowance on an endpoint...
    const first = await statuses(() => req("/api/notifications", { ip: office, session: token(1) }), 101);
    expect(first.slice(0, 100).every((s) => s === 200)).toBe(true);
    expect(first[100]).toBe(429);
    // ...and a colleague behind the same IP is unaffected.
    const second = await statuses(() => req("/api/notifications", { ip: office, session: token(2) }), 5);
    expect(second.every((s) => s === 200)).toBe(true);
  });

  it("lets a whole office sign in from one IP (more than the old limit of 5)", async () => {
    const office = freshIp();
    const results = await statuses(() => req("/api/auth/login", { ip: office, method: "POST" }), 30);
    expect(results.every((s) => s === 200)).toBe(true);
  });

  it("still stops a login flood from one network address", async () => {
    const attacker = freshIp();
    const results = await statuses(() => req("/api/auth/login", { ip: attacker, method: "POST" }), 61);
    expect(results.slice(0, 60).every((s) => s === 200)).toBe(true);
    expect(results[60]).toBe(429);
  });

  it("does not let rotating fake session cookies bypass the network ceiling", async () => {
    const attacker = freshIp();
    let n = 1000;
    const results = await statuses(() => req("/api/employees", { ip: attacker, session: token(n++) }), 1501);
    expect(results[1499]).toBe(200);
    expect(results[1500]).toBe(429);
  });

  it("keeps only a hash of the session token as the key", () => {
    const id = clientIdentity(req("/api/x", { ip: freshIp(), session: token(7) }));
    expect(id.startsWith("s:")).toBe(true);
    expect(id).not.toContain(token(7));
    expect(clientIdentity(req("/api/x", { ip: "198.51.100.9" }))).toBe("ip:198.51.100.9");
  });
});
