type Bucket = { count: number; resetAt: number };

const buckets = new Map<string, Bucket>();

/**
 * Simple in-process fixed-window limiter. Adequate for a single-node deployment;
 * use a shared store (Redis) when running multiple instances.
 */
export function rateLimit(key: string, limit: number, windowMs: number): { ok: boolean; retryAfter: number } {
  const now = Date.now();
  const bucket = buckets.get(key);
  if (!bucket || bucket.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return { ok: true, retryAfter: 0 };
  }
  if (bucket.count >= limit) {
    return { ok: false, retryAfter: Math.ceil((bucket.resetAt - now) / 1000) };
  }
  bucket.count += 1;
  return { ok: true, retryAfter: 0 };
}

/**
 * Gives back one attempt, for requests that failed for a server-side reason
 * (for example the database being unreachable) rather than through the user.
 */
export function rateLimitRefund(key: string): void {
  const bucket = buckets.get(key);
  if (bucket && bucket.count > 0) bucket.count -= 1;
}

export function rateLimitKey(...parts: string[]): string {
  return parts.join("|");
}

// Periodically drop expired buckets so the map does not grow forever.
setInterval(() => {
  const now = Date.now();
  for (const [key, value] of buckets) {
    if (value.resetAt <= now) buckets.delete(key);
  }
}, 5 * 60_000).unref?.();
