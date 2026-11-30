# Performance Report

Measured on 30 November 2026 against the production build (`npm run build` + `npm start`) on the local development machine (Windows 11, MySQL 8 on localhost, Node.js). 20 sequential warm requests per endpoint, response body fully read.

## Results (after the enhancement)

Latest run (after adding response headers), via `node scripts/benchmark.mjs`:

| Endpoint | Average | p95 | Min |
| --- | --- | --- | --- |
| `GET /login` (server-rendered HTML) | 7.8 ms | 10.4 ms | 6.8 ms |
| `GET /register` (server-rendered HTML) | 12.5 ms | 18.9 ms | 8.9 ms |
| `GET /api/public/registration-options` | 3.5 ms | 4.5 ms | 2.6 ms |
| `GET /dashboard` (authenticated HTML) | 16.4 ms | 19.2 ms | 13.1 ms |
| `GET /dashboard/departments` (authenticated HTML) | 14.3 ms | 16.5 ms | 12.2 ms |
| `GET /api/org/hierarchy` (full tree + counts) | 8.1 ms | 10.2 ms | 6.2 ms |

An earlier run before the header change measured 9.6 / 11.2 / 3.7 / 17.2 / 17.8 / 6.8 ms averages; the variation is noise on a warm local server and is not presented as an improvement.

Method: `fetch` loop with `performance.now()`, cookie from a real login, sorted sample; p95 = 95th percentile.

## Before/after

A true before/after comparison was not possible: the pre-enhancement build had no instrumentation and the database contained no employees when the migration was applied. Rather than invent a baseline, the table above records the post-implementation state and the design choices that keep it fast. **No speed-up percentage is claimed.**

## Optimisations implemented

1. **Hierarchy loader**: four parallel queries (departments, sections, subsections, per-department counts) instead of per-department queries — no N+1.
2. **Places cache**: autocomplete and details responses cached for 10 minutes (max 500 entries), keyed by query/session or place ID; debounce 350 ms and 3-character minimum reduce requests.
3. **Translation resolution**: `React.cache` per request + one query for database overrides; the UI never calls Google at render time.
4. **Pagination**: employee, registration, document and audit lists are paginated server-side.
5. **Indexes**: added on departments(storeId, floorId), subsections(sectionId), floors(locationId), employees(sectionId, subsectionId) and translations(locale); unique constraints back all duplicate checks.
6. **Transactions with row locks** only on writes (approval, transfer, employee code allocation), so reads stay lock-free.
7. **Client filtering** of already-loaded hierarchy data for dependent dropdowns — no request per keystroke.
8. **Loading/empty/error states** and disabled submit buttons; drafts restored locally only.

## Scaling notes

- The in-memory Places cache and rate limiter are per process. With multiple instances, move both to Redis.
- `/api/org/hierarchy` is O(departments+sections+subsections) in memory; with thousands of departments, switch the management UI to paginated/searchable endpoints (the flat endpoints already exist).
- Add a MySQL connection pool size appropriate to the deployment (`connection_limit` in `DATABASE_URL`); default Prisma pool is used today.

## Re-measure

```bash
npm run build && npm start
node scripts/benchmark.mjs
```

The script reads `BASE_URL`, `BENCH_EMAIL`, `BENCH_PASSWORD` and `BENCH_ITERATIONS` from the environment.

Use a production-like dataset (thousands of employees) and a remote MySQL instance for representative numbers.
