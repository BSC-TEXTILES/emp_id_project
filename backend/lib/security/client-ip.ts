/**
 * Resolves the caller's IP for rate limiting and audit logs.
 *
 * The left-most X-Forwarded-For entries are supplied by the client and can be
 * rotated freely to dodge per-IP limits. Each trusted reverse proxy appends the
 * address it received the connection from, so the trustworthy value is the entry
 * added by our own nearest proxy: counted from the right, TRUST_PROXY_HOPS
 * (default 1) places in.
 *
 * Dependency-free so it can run in middleware as well as in route handlers.
 */
type HeaderSource = { headers: { get(name: string): string | null } };

export function resolveClientIp(req: HeaderSource): string {
  const hops = Math.max(1, Number(process.env.TRUST_PROXY_HOPS ?? 1) || 1);
  const chain = (req.headers.get("x-forwarded-for") ?? "")
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
  if (chain.length) return chain[Math.max(0, chain.length - hops)];
  return req.headers.get("x-real-ip")?.trim() || "unknown";
}
