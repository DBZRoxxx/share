import { corsHeaders, jsonResponse, rateLimited } from './http'
import { createRateLimiter } from './rate-limit'

/**
 * The pieces every API route repeats: CORS for its methods, a JSON helper,
 * the OPTIONS handler and an optional per-IP rate limit.
 */
export function routeKit(methods: string, rate?: { limit: number; windowMs?: number }) {
  const CORS = corsHeaders(methods)
  const limiter = rate
    ? createRateLimiter({ limit: rate.limit, windowMs: rate.windowMs ?? 60_000 })
    : null
  return {
    CORS,
    json: <T>(body: T, status = 200) => jsonResponse(body, { status, cors: CORS }),
    OPTIONS: () => new Response(null, { status: 204, headers: CORS }),
    /** A 429 response when the caller is over the limit, otherwise null. */
    limit: (request: Request) => (limiter ? rateLimited(request, limiter, CORS) : null),
  }
}
