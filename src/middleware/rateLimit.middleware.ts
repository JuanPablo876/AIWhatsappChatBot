// ===========================================
// Rate Limiter Middleware
// ===========================================
// Follows Security Blueprint: per-IP and per-route rate limiting

import rateLimit from 'express-rate-limit';
import { config } from '../config/index.js';
import { logger } from '../config/logger.js';

/**
 * General API rate limiter
 */
export const apiLimiter = rateLimit({
  windowMs: config.rateLimit.windowMs,
  max: config.rateLimit.maxRequests,
  message: {
    error: 'Too many requests, please try again later.',
  },
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res, _next, options) => {
    logger.warn('Rate limit exceeded', {
      ip: req.ip,
      path: req.path,
    });
    res.status(429).json(options.message);
  },
});

/**
 * Strict rate limiter for webhook endpoints
 * More generous because Twilio sends legitimate traffic
 */
export const webhookLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: 100, // 100 requests per minute (higher for webhooks)
  message: {
    error: 'Too many webhook requests.',
  },
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => {
    // Use AccountSid for webhook requests if available
    return req.body?.AccountSid || req.ip || 'unknown';
  },
});

/**
 * Very strict rate limiter for sensitive operations
 */
export const strictLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: 5, // 5 requests per minute
  message: {
    error: 'Too many requests to this endpoint.',
  },
  standardHeaders: true,
  legacyHeaders: false,
});
