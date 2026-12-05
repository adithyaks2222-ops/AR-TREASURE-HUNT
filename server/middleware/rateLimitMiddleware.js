/**
 * Bounded in-memory sliding-window rate limiter middleware.
 *
 * Production Note:
 * This limiter is process-local. For horizontally scaled multi-instance deployments,
 * configure a shared Redis-backed rate limiter store and explicit `trust proxy` settings.
 */
const DEFAULT_MAX_KEYS = 10000;
const CLEANUP_INTERVAL_REQUESTS = 100;

const sanitizeIp = (req) => {
  const raw = req.ip || req.socket?.remoteAddress || '';
  if (typeof raw !== 'string') return 'unknown';
  const trimmed = raw.trim();
  if (!trimmed) return 'unknown';
  return trimmed.slice(0, 64);
};

const createRateLimiter = ({
  windowMs = 15 * 60 * 1000,
  max = 20,
  maxKeys = DEFAULT_MAX_KEYS,
  keyByUser = false,
  message = 'Too many requests, please try again later.',
} = {}) => {
  const hits = new Map();
  let requestsSinceSweep = 0;

  const sweepExpired = (now) => {
    const windowStart = now - windowMs;
    for (const [k, timestamps] of hits.entries()) {
      const active = timestamps.filter((ts) => ts > windowStart);
      if (active.length === 0) {
        hits.delete(k);
      } else if (active.length !== timestamps.length) {
        hits.set(k, active);
      }
    }
  };

  const limiter = (req, res, next) => {
    const now = Date.now();
    const windowStart = now - windowMs;

    requestsSinceSweep += 1;
    if (requestsSinceSweep >= CLEANUP_INTERVAL_REQUESTS) {
      requestsSinceSweep = 0;
      sweepExpired(now);
    }

    const ip = sanitizeIp(req);
    const key =
      keyByUser && req.user?.id ? `user:${String(req.user.id)}:${ip}` : `ip:${ip}`;

    if (!hits.has(key) && hits.size >= maxKeys) {
      sweepExpired(now);
      if (hits.size >= maxKeys) {
        const oldestKey = hits.keys().next().value;
        if (oldestKey !== undefined) {
          hits.delete(oldestKey);
        }
      }
    }

    const timestamps = (hits.get(key) || []).filter((ts) => ts > windowStart);

    if (timestamps.length >= max) {
      const retryAfterSeconds = Math.ceil((timestamps[0] + windowMs - now) / 1000);
      res.setHeader('Retry-After', String(Math.max(retryAfterSeconds, 1)));
      return res.status(429).json({
        success: false,
        message,
      });
    }

    timestamps.push(now);
    // Re-insert to maintain approximate LRU ordering in Map
    hits.delete(key);
    hits.set(key, timestamps);
    return next();
  };

  limiter._getStoreSize = () => hits.size;
  limiter._sweepExpired = () => sweepExpired(Date.now());

  return limiter;
};

module.exports = { createRateLimiter };
