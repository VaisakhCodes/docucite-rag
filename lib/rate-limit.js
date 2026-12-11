export function createRateLimiter(requestLimit) {
  const windowMs = 60_000
  const requestsByIp = new Map()
  let nextSweep = 0

  return function rateLimit(req) {
    // Vercel sets these headers at its ingress. Direct requests fall back to the socket IP.
    const forwarded = req.headers?.['x-vercel-forwarded-for'] ?? req.headers?.['x-forwarded-for']
    const ip = (typeof forwarded === 'string' && forwarded.split(',')[0].trim())
      || req.socket?.remoteAddress || 'unknown'
    const now = Date.now()
    const cutoff = now - windowMs
    if (now >= nextSweep) {
      for (const [key, timestamps] of requestsByIp) {
        if (timestamps.at(-1) <= cutoff) requestsByIp.delete(key)
      }
      nextSweep = now + windowMs
    }
    const recent = (requestsByIp.get(ip) ?? []).filter((time) => time > cutoff)
    if (recent.length >= requestLimit) {
      return Math.ceil((recent[0] + windowMs - now) / 1000)
    }
    recent.push(now)
    requestsByIp.set(ip, recent)
    return 0
  }
}
