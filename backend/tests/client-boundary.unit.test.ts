import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

/**
 * Browser bundles must never contain server code. Every "use client" file in
 * the frontend may import from @bsc/backend only modules that are pure: this
 * test follows those imports transitively through backend/ and fails if any
 * of them reaches the database, crypto, sessions or private environment.
 */
const ROOT = path.resolve(__dirname, "..", "..");
const FRONTEND_SRC = path.join(ROOT, "frontend", "src");
const BACKEND = path.join(ROOT, "backend");

const FORBIDDEN_MODULES = ["lib/db", "lib/crypto", "lib/auth", "lib/jwt", "database/connection"].map((m) =>
  path.join(BACKEND, m),
);
const FORBIDDEN_PACKAGES = ["mysql2", "bcryptjs", "bcrypt", "argon2", "node:crypto", "crypto", "fs", "node:fs", "next/headers"];

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (/\.(tsx?|mts)$/.test(entry.name)) out.push(full);
  }
  return out;
}

function runtimeImports(source: string): string[] {
  const specs: string[] = [];
  const re = /^\s*(?:import|export)\s+(?!type\b)(?:[^"';]*?\sfrom\s+)?["']([^"']+)["']/gm;
  for (const match of source.matchAll(re)) specs.push(match[1]!);
  return specs;
}

function resolveBackend(spec: string, fromFile: string): string | null {
  let base: string;
  if (spec.startsWith("@bsc/backend/")) base = path.join(BACKEND, spec.slice("@bsc/backend/".length));
  else if (spec.startsWith(".")) base = path.resolve(path.dirname(fromFile), spec);
  else return null;
  for (const candidate of [base, `${base}.ts`, `${base}.tsx`, path.join(base, "index.ts")]) {
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) return candidate;
  }
  return null;
}

function violationsFor(entry: string): string[] {
  const problems: string[] = [];
  const seen = new Set<string>();
  const stack: Array<{ file: string; chain: string[] }> = [];
  for (const spec of runtimeImports(fs.readFileSync(entry, "utf8"))) {
    if (!spec.startsWith("@bsc/backend/")) continue;
    const resolved = resolveBackend(spec, entry);
    if (resolved) stack.push({ file: resolved, chain: [spec] });
  }
  while (stack.length) {
    const { file, chain } = stack.pop()!;
    if (seen.has(file)) continue;
    seen.add(file);
    const noExt = file.replace(/\.(tsx?|mts)$/, "").replace(/[\\/]index$/, "");
    if (FORBIDDEN_MODULES.includes(noExt)) {
      problems.push(`${chain.join(" -> ")} reaches server module ${path.relative(ROOT, file)}`);
      continue;
    }
    const source = fs.readFileSync(file, "utf8");
    if (/process\.env\.(?!NODE_ENV\b)[A-Z_]+/.test(source)) {
      problems.push(`${chain.join(" -> ")} reads private environment in ${path.relative(ROOT, file)}`);
    }
    for (const spec of runtimeImports(source)) {
      if (FORBIDDEN_PACKAGES.includes(spec)) {
        problems.push(`${chain.join(" -> ")} imports server package "${spec}" in ${path.relative(ROOT, file)}`);
        continue;
      }
      const next = resolveBackend(spec, file);
      if (next) stack.push({ file: next, chain: [...chain, spec] });
    }
  }
  return problems;
}

describe("client/server boundary", () => {
  const clientFiles = walk(FRONTEND_SRC).filter((f) => /^\s*["']use client["']/.test(fs.readFileSync(f, "utf8")));

  it("finds the client components to check", () => {
    expect(clientFiles.length).toBeGreaterThan(50);
  });

  it("no client component pulls server-only backend code into the browser bundle", () => {
    const problems = clientFiles.flatMap((f) => violationsFor(f).map((p) => `${path.relative(ROOT, f)}: ${p}`));
    expect(problems).toEqual([]);
  });
});
