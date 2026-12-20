import crypto from "node:crypto";

/**
 * Argon2id password hashing.
 *
 * Prefers the native `@node-rs/argon2` binding. Where that binary cannot load
 * (a missing optional dependency, or Windows Application Control / Smart App
 * Control blocking the unsigned .node file) it falls back to the Argon2
 * implementation built into Node (`crypto.argon2`, Node 24.7+). Both produce
 * and read the standard PHC string (`$argon2id$v=19$m=..,t=..,p=..$salt$hash`),
 * so hashes made by either one verify with the other.
 *
 * The native module is loaded lazily, so a route that imports this file never
 * crashes at module load time just because the binding is unavailable.
 */

export type PasswordHashOptions = { memoryCost?: number; timeCost?: number; parallelism?: number };

export const DEFAULT_PASSWORD_OPTIONS = { memoryCost: 19456, timeCost: 2, parallelism: 1 } as const;

type NativeArgon2 = {
  hash: (password: string, options?: PasswordHashOptions) => Promise<string>;
  verify: (hashed: string, password: string) => Promise<boolean>;
};

let nativeArgon2: Promise<NativeArgon2 | null> | undefined;

function loadNative(): Promise<NativeArgon2 | null> {
  nativeArgon2 ??= import("@node-rs/argon2")
    .then((mod) => mod as unknown as NativeArgon2)
    .catch((error: unknown) => {
      console.warn(
        "[password] native @node-rs/argon2 unavailable, using Node's built-in argon2:",
        error instanceof Error ? error.message.split("\n")[0] : error,
      );
      return null;
    });
  return nativeArgon2;
}

type BuiltinArgon2 = (
  algorithm: "argon2d" | "argon2i" | "argon2id",
  params: { message: string | Buffer; nonce: Buffer; parallelism: number; tagLength: number; memory: number; passes: number },
  callback: (err: Error | null, result: Buffer) => void,
) => void;

function builtin(): BuiltinArgon2 {
  const fn = (crypto as unknown as { argon2?: BuiltinArgon2 }).argon2;
  if (typeof fn !== "function") {
    throw new Error(
      "No Argon2 implementation available: @node-rs/argon2 failed to load and this Node version lacks crypto.argon2 (needs Node 24.7+)",
    );
  }
  return fn;
}

function runBuiltin(
  algorithm: "argon2d" | "argon2i" | "argon2id",
  password: string,
  salt: Buffer,
  m: number,
  t: number,
  p: number,
  tagLength: number,
): Promise<Buffer> {
  const fn = builtin();
  return new Promise((resolve, reject) => {
    fn(algorithm, { message: password, nonce: salt, parallelism: p, tagLength, memory: m, passes: t }, (err, out) =>
      err ? reject(err) : resolve(out),
    );
  });
}

const b64 = (buf: Buffer) => buf.toString("base64").replace(/=+$/, "");

async function builtinHash(password: string, options: PasswordHashOptions): Promise<string> {
  const m = options.memoryCost ?? DEFAULT_PASSWORD_OPTIONS.memoryCost;
  const t = options.timeCost ?? DEFAULT_PASSWORD_OPTIONS.timeCost;
  const p = options.parallelism ?? DEFAULT_PASSWORD_OPTIONS.parallelism;
  const salt = crypto.randomBytes(16);
  const tag = await runBuiltin("argon2id", password, salt, m, t, p, 32);
  return `$argon2id$v=19$m=${m},t=${t},p=${p}$${b64(salt)}$${b64(tag)}`;
}

async function builtinVerify(hashed: string, password: string): Promise<boolean> {
  // $argon2id$v=19$m=19456,t=2,p=1$<salt>$<hash>
  const parts = hashed.split("$");
  if (parts.length !== 6 || parts[0] !== "") return false;
  const algorithm = parts[1];
  if (algorithm !== "argon2id" && algorithm !== "argon2i" && algorithm !== "argon2d") return false;
  if (parts[2] !== "v=19") return false;
  const params = Object.fromEntries(parts[3].split(",").map((kv) => kv.split("=") as [string, string]));
  const m = Number(params.m);
  const t = Number(params.t);
  const p = Number(params.p);
  if (![m, t, p].every((n) => Number.isInteger(n) && n > 0)) return false;
  const salt = Buffer.from(parts[4], "base64");
  const expected = Buffer.from(parts[5], "base64");
  if (salt.length < 8 || expected.length < 4) return false;
  const actual = await runBuiltin(algorithm, password, salt, m, t, p, expected.length);
  return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
}

export async function hashPassword(password: string, options: PasswordHashOptions = DEFAULT_PASSWORD_OPTIONS): Promise<string> {
  const native = await loadNative();
  if (native) return native.hash(password, options);
  return builtinHash(password, options);
}

/** Resolves false (never throws) for a malformed hash or wrong password. */
export async function verifyPassword(hashed: string, password: string): Promise<boolean> {
  if (!hashed || typeof hashed !== "string") return false;
  const cleanHash = hashed.trim();
  if (!cleanHash) return false;
  const native = await loadNative();
  try {
    if (native) return await native.verify(cleanHash, password);
    return await builtinVerify(cleanHash, password);
  } catch {
    return false;
  }
}
