import { NextRequest, NextResponse } from "next/server";
import { Ratelimit } from "@upstash/ratelimit";
import { Redis } from "@upstash/redis";

/**
 * Rate limiting backed by Upstash Redis when configured, with an in-memory
 * fallback for local development. The in-memory fallback is single-instance
 * only (it resets on every serverless cold start and is not shared across
 * instances) — production MUST set UPSTASH_REDIS_REST_URL and
 * UPSTASH_REDIS_REST_TOKEN.
 */
interface RateLimitConfig {
  limit: number;
  windowMs: number; // milliseconds
}

const RATE_LIMITS: Record<string, RateLimitConfig> = {
  "send-otp": { limit: 3, windowMs: 60_000 }, // 3 per minute
  "verify-otp": { limit: 5, windowMs: 60_000 }, // 5 per minute
  "auth-social": { limit: 5, windowMs: 60_000 }, // 5 social sign-ins per minute
  "api-general": { limit: 120, windowMs: 60_000 }, // 120 per minute
  "api-write": { limit: 30, windowMs: 60_000 }, // 30 writes per minute
  "api-search": { limit: 60, windowMs: 60_000 }, // 60 searches per minute
};

// In-memory fallback store (dev only — see header comment).
const memoryStore = new Map<string, { count: number; resetAt: number }>();

function getIdentifier(req: NextRequest): string {
  const forwarded = req.headers.get("x-forwarded-for");
  const ip =
    forwarded?.split(",")[0]?.trim() ?? req.headers.get("x-real-ip") ?? "unknown";
  return ip;
}

let redisClient: Redis | null = null;
function getRedis(): Redis | null {
  if (redisClient) return redisClient;
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) return null;
  try {
    redisClient = new Redis({ url, token });
    return redisClient;
  } catch {
    return null;
  }
}

const limiters = new Map<string, Ratelimit>();
function getLimiter(key: string): Ratelimit | null {
  const redis = getRedis();
  if (!redis) return null;
  let limiter = limiters.get(key);
  if (!limiter) {
    const cfg = RATE_LIMITS[key];
    limiter = new Ratelimit({
      redis,
      limiter: Ratelimit.slidingWindow(cfg.limit, `${cfg.windowMs} ms`),
      prefix: `ratelimit:${key}`,
    });
    limiters.set(key, limiter);
  }
  return limiter;
}

function getRateLimitConfig(key: string): RateLimitConfig {
  return RATE_LIMITS[key] || RATE_LIMITS["api-general"];
}

async function memoryCheck(key: string): Promise<{ allowed: boolean; retryAfter?: number }> {
  const cfg = getRateLimitConfig(key);
  const now = Date.now();
  const entry = memoryStore.get(key);
  if (!entry || now > entry.resetAt) {
    memoryStore.set(key, { count: 1, resetAt: now + cfg.windowMs });
    return { allowed: true };
  }
  if (entry.count >= cfg.limit) {
    return { allowed: false, retryAfter: Math.ceil((entry.resetAt - now) / 1000) };
  }
  entry.count++;
  return { allowed: true };
}

export async function rateLimitCheck(
  req: NextRequest,
  key: string
): Promise<{ allowed: boolean; retryAfter?: number }> {
  const limiter = getLimiter(key);
  const identifier = `${key}:${getIdentifier(req)}`;
  if (!limiter) return memoryCheck(identifier);
  const { success, reset } = await limiter.limit(identifier);
  if (success) return { allowed: true };
  return { allowed: false, retryAfter: Math.max(0, Math.ceil((reset - Date.now()) / 1000)) };
}

export function rateLimitResponse(retryAfter: number): NextResponse {
  return NextResponse.json(
    { error: "Too many requests", message: `Please wait ${retryAfter}s before trying again.` },
    {
      status: 429,
      headers: {
        "Retry-After": String(retryAfter),
        "X-RateLimit-Reset": String(retryAfter),
      },
    }
  );
}

/**
 * Adds the same security headers as root middleware.ts (same values;
 * middleware cannot import this module safely on the Edge).
 */
export function addSecurityHeaders(res: NextResponse): NextResponse {
  res.headers.set("X-Content-Type-Options", "nosniff");
  res.headers.set("X-Frame-Options", "DENY");
  res.headers.set("X-XSS-Protection", "1; mode=block");
  res.headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  res.headers.set("Permissions-Policy", "camera=(), microphone=(), geolocation=(self)");
  res.headers.set(
    "Content-Security-Policy",
    [
      "default-src 'self'",
      "script-src 'self' 'unsafe-eval' 'unsafe-inline' https://apis.google.com", // needed for Next.js + Firebase Auth (gapi)
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      "font-src 'self' https://fonts.gstatic.com",
      "img-src 'self' data: blob: https://res.cloudinary.com https://nominatim.openstreetmap.org https://*.tile.openstreetmap.org https://*.tile.opentopomap.org https://*.basemaps.cartocdn.com https://lh3.googleusercontent.com https://graph.facebook.com https://platform-lookaside.fbsbx.com https://*.fbcdn.net",
      "connect-src 'self' wss: https://api.cloudinary.com https://exchangeratesapi.io https://*.googleapis.com",
      "frame-src 'self' https://*.firebaseapp.com",
      "frame-ancestors 'none'",
    ].join("; ")
  );
  return res;
}
