#!/usr/bin/env node
/**
 * Simple endpoint benchmark for the production build.
 *
 *   npm run build && npm start
 *   node scripts/benchmark.mjs
 *
 * Environment:
 *   BASE_URL        default http://127.0.0.1:3000
 *   BENCH_EMAIL     default admin@bsctextiles.com
 *   BENCH_PASSWORD  default Admin@12345
 *   BENCH_ITERATIONS default 20
 *
 * Prints average / p95 / min latency per endpoint. Read-only requests only.
 */
const base = process.env.BASE_URL || "http://127.0.0.1:3000";
const email = process.env.BENCH_EMAIL || "admin@bsctextiles.com";
const password = process.env.BENCH_PASSWORD || "Admin@12345";
const iterations = Number(process.env.BENCH_ITERATIONS || 20);

const login = await fetch(base + "/api/auth/login", {
  method: "POST",
  headers: { "content-type": "application/json", "x-requested-with": "bsc-hrms", "x-forwarded-for": "127.0.0.1" },
  body: JSON.stringify({ email, password }),
});
if (!login.ok) {
  console.error(`Login failed with HTTP ${login.status}. Set BENCH_EMAIL / BENCH_PASSWORD.`);
  process.exit(1);
}
const cookie = (login.headers.getSetCookie() || []).map((value) => value.split(";")[0]).join("; ");

async function bench(name, path, auth) {
  const times = [];
  let status = 0;
  for (let i = 0; i < iterations; i += 1) {
    const started = performance.now();
    const response = await fetch(base + path, { headers: auth ? { cookie } : {} });
    await response.text();
    times.push(performance.now() - started);
    status = response.status;
  }
  times.sort((a, b) => a - b);
  const average = times.reduce((sum, value) => sum + value, 0) / times.length;
  const p95 = times[Math.max(0, Math.ceil(times.length * 0.95) - 1)];
  console.log(
    `${name.padEnd(36)} ${String(status).padEnd(4)} avg ${average.toFixed(1).padStart(6)} ms  p95 ${p95
      .toFixed(1)
      .padStart(6)} ms  min ${times[0].toFixed(1).padStart(6)} ms`,
  );
}

console.log(`Benchmarking ${base} (${iterations} iterations each)\n`);
await bench("GET /login (HTML)", "/login", false);
await bench("GET /register (HTML)", "/register", false);
await bench("GET /api/public/registration-options", "/api/public/registration-options", false);
await bench("GET /dashboard (auth HTML)", "/dashboard", true);
await bench("GET /dashboard/departments (auth HTML)", "/dashboard/departments", true);
await bench("GET /api/org/hierarchy", "/api/org/hierarchy", true);
