// ===========================================
// Error Handler Middleware
// ===========================================
// Follows Security Blueprint: consistent error envelopes, no stack traces to clients

import { Request, Response, NextFunction } from 'express';
import { logger } from '../config/logger.js';
import { config } from '../config/index.js';

export interface AppError extends Error {
  statusCode?: number;
  isOperational?: boolean;
}

/**
 * Global error handler middleware
 */
export function errorHandler(
  err: AppError,
  req: Request,
  res: Response,
  _next: NextFunction
): void {
  const statusCode = err.statusCode || 500;
  const isOperational = err.isOperational || false;
  
  // Log the error
  logger.error('Request error', {
    method: req.method,
    path: req.path,
    statusCode,
    error: err.message,
    stack: config.nodeEnv !== 'production' ? err.stack : undefined,
  });
  
  // Don't leak error details in production
  const message = config.nodeEnv === 'production' && !isOperational
    ? 'An unexpected error occurred'
    : err.message;
  
  res.status(statusCode).json({
    error: {
      message,
      ...(config.nodeEnv !== 'production' && { stack: err.stack }),
    },
  });
}

/**
 * 404 Not Found handler
 */
export function notFoundHandler(req: Request, res: Response): void {
  logger.warn('Route not found', {
    method: req.method,
    path: req.path,
  });
  
  res.status(404).json({
    error: {
      message: `Route ${req.method} ${req.path} not found`,
    },
  });
}

/**
 * Create an operational error (safe to show to users)
 */
export function createError(message: string, statusCode: number = 500): AppError {
  const error: AppError = new Error(message);
  error.statusCode = statusCode;
  error.isOperational = true;
  return error;
}
