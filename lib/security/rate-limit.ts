import { createAdminClient } from "@/lib/supabase/admin";
import { logger } from "@/lib/logger";

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  resetAt: Date;
}

// In-memory fallback used in tests or when service role key is absent
const memoryBuckets = new Map<string, { count: number; windowStartMs: number }>();

function checkMemoryLimit(bucketKey: string, limit: number, windowMs: number): RateLimitResult {
  const now = Date.now();
  const windowStartMs = Math.floor(now / windowMs) * windowMs;
  const key = `${bucketKey}:${windowStartMs}`;
  const current = memoryBuckets.get(key);
  const nextCount = (current?.count ?? 0) + 1;
  memoryBuckets.set(key, { count: nextCount, windowStartMs });

  // Opportunistic cleanup
  if (memoryBuckets.size > 500) {
    for (const [entryKey, entry] of memoryBuckets.entries()) {
      if (now - entry.windowStartMs > windowMs * 2) {
        memoryBuckets.delete(entryKey);
      }
    }
  }

  return {
    allowed: nextCount <= limit,
    remaining: Math.max(0, limit - nextCount),
    resetAt: new Date(windowStartMs + windowMs),
  };
}

/**
 * DB-backed fixed-window rate limiter using the `rate_limits` table.
 * Gracefully falls back to in-memory limiting if service credentials are unavailable.
 */
export async function checkRateLimit(
  bucketKey: string,
  limit: number,
  windowSeconds: number
): Promise<RateLimitResult> {
  const windowMs = windowSeconds * 1000;
  const windowStartMs = Math.floor(Date.now() / windowMs) * windowMs;
  const windowStartIso = new Date(windowStartMs).toISOString();
  const resetAt = new Date(windowStartMs + windowMs);

  if (!process.env.SUPABASE_SERVICE_ROLE_KEY || !process.env.NEXT_PUBLIC_SUPABASE_URL) {
    return checkMemoryLimit(bucketKey, limit, windowMs);
  }

  try {
    const admin = createAdminClient();
    const { data: existing, error: selectError } = await admin
      .from("rate_limits")
      .select("count")
      .eq("bucket_key", bucketKey)
      .eq("window_start", windowStartIso)
      .maybeSingle();

    if (selectError) {
      logger.warn("rate_limit_select_failed", { error: selectError.message });
      return checkMemoryLimit(bucketKey, limit, windowMs);
    }

    const nextCount = ((existing as { count: number } | null)?.count ?? 0) + 1;
    const { error: upsertError } = await admin.from("rate_limits").upsert(
      {
        bucket_key: bucketKey,
        window_start: windowStartIso,
        count: nextCount,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "bucket_key,window_start" }
    );

    if (upsertError) {
      logger.warn("rate_limit_upsert_failed", { error: upsertError.message });
      return checkMemoryLimit(bucketKey, limit, windowMs);
    }

    return {
      allowed: nextCount <= limit,
      remaining: Math.max(0, limit - nextCount),
      resetAt,
    };
  } catch (err) {
    logger.warn("rate_limit_fallback", { error: err instanceof Error ? err.message : "unknown" });
    return checkMemoryLimit(bucketKey, limit, windowMs);
  }
}
