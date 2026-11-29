/**
 * Shared protections for the chatbot API routes: in-memory rate limiting,
 * same-origin enforcement and client IP extraction. Server-side only.
 *
 * The limiter is per serverless instance (Vercel Fluid compute keeps instances
 * warm and shared, so it is effective against chat loops and casual abuse).
 * For hard guarantees under heavy attack, add Vercel WAF rate-limit rules or a
 * Redis-backed limiter — the interface below stays the same.
 */
import type { NextApiRequest } from 'next'

type Bucket = { timestamps: number[] }

const buckets = new Map<string, Bucket>()
let lastSweep = Date.now()

function sweep(now: number, windowMs: number) {
  if (now - lastSweep < 60_000) return
  lastSweep = now
  for (const [key, bucket] of buckets) {
    bucket.timestamps = bucket.timestamps.filter((t) => now - t < windowMs)
    if (bucket.timestamps.length === 0) buckets.delete(key)
  }
}

export type RateLimitRule = { limit: number; windowMs: number }

/**
 * Sliding-window limiter. Returns `{ ok: false, retryAfter }` (seconds) when any rule is exceeded.
 */
export function rateLimit(key: string, rules: RateLimitRule[]): { ok: true } | { ok: false; retryAfter: number } {
  const now = Date.now()
  const longest = Math.max(...rules.map((r) => r.windowMs))
  sweep(now, longest)

  const bucket = buckets.get(key) || { timestamps: [] }
  bucket.timestamps = bucket.timestamps.filter((t) => now - t < longest)

  for (const rule of rules) {
    const inWindow = bucket.timestamps.filter((t) => now - t < rule.windowMs)
    if (inWindow.length >= rule.limit) {
      const oldest = Math.min(...inWindow)
      const retryAfter = Math.max(1, Math.ceil((rule.windowMs - (now - oldest)) / 1000))
      buckets.set(key, bucket)
      return { ok: false, retryAfter }
    }
  }

  bucket.timestamps.push(now)
  buckets.set(key, bucket)
  return { ok: true }
}

export function getClientIp(req: NextApiRequest): string {
  const fwd = req.headers['x-forwarded-for']
  const first = Array.isArray(fwd) ? fwd[0] : fwd?.split(',')[0]
  const real = req.headers['x-real-ip']
  return (first || (Array.isArray(real) ? real[0] : real) || req.socket.remoteAddress || 'unknown').trim()
}

/**
 * Only accept browser requests that originate from this site. Requests without
 * an Origin/Referer (curl, server-to-server) fall through to rate limiting.
 * Extra origins (custom domains, staging) can be allowed via ALLOWED_ORIGINS.
 */
export function isAllowedOrigin(req: NextApiRequest): boolean {
  const originHeader = (req.headers.origin as string | undefined) || (req.headers.referer as string | undefined)
  if (!originHeader) return true

  let originHost: string
  try {
    originHost = new URL(originHeader).host
  } catch {
    return false
  }

  const host = (req.headers['x-forwarded-host'] as string | undefined) || req.headers.host || ''
  const allowed = new Set<string>([host, ...host.split(',').map((h) => h.trim())].filter(Boolean))

  for (const extra of (process.env.ALLOWED_ORIGINS || '').split(',')) {
    const value = extra.trim()
    if (!value) continue
    try {
      allowed.add(new URL(value.includes('://') ? value : `https://${value}`).host)
    } catch {
      /* ignore malformed entries */
    }
  }

  return allowed.has(originHost)
}
