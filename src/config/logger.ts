// ===========================================
// Winston Logger Configuration
// ===========================================
// Follows Security Blueprint: structured logs, no PII in logs

import winston from 'winston';
import { config } from './index.js';

const { combine, timestamp, printf, colorize, errors } = winston.format;

// Custom log format
const logFormat = printf(({ level, message, timestamp, stack, ...metadata }) => {
  let log = `${timestamp} [${level}]: ${message}`;
  
  // Add metadata if present (excluding sensitive fields)
  const safeMetadata = { ...metadata };
  delete safeMetadata.authToken;
  delete safeMetadata.password;
  delete safeMetadata.token;
  
  if (Object.keys(safeMetadata).length > 0) {
    log += ` ${JSON.stringify(safeMetadata)}`;
  }
  
  // Add stack trace for errors
  if (stack) {
    log += `\n${stack}`;
  }
  
  return log;
});

// Create logger instance
export const logger = winston.createLogger({
  level: process.env.LOG_LEVEL || 'info',
  format: combine(
    timestamp({ format: 'YYYY-MM-DD HH:mm:ss' }),
    errors({ stack: true }),
    logFormat
  ),
  defaultMeta: { service: 'whatsapp-bot' },
  transports: [
    // Console transport with colors for development
    new winston.transports.Console({
      format: combine(
        colorize({ all: true }),
        timestamp({ format: 'YYYY-MM-DD HH:mm:ss' }),
        logFormat
      ),
    }),
  ],
});

// Add file transport in production
if (config.nodeEnv === 'production') {
  logger.add(
    new winston.transports.File({
      filename: 'logs/error.log',
      level: 'error',
      maxsize: 5242880, // 5MB
      maxFiles: 5,
    })
  );
  logger.add(
    new winston.transports.File({
      filename: 'logs/combined.log',
      maxsize: 5242880,
      maxFiles: 5,
    })
  );
}

// Helper to sanitize phone numbers in logs (Security Blueprint)
export function sanitizePhoneForLog(phone: string): string {
  if (!phone || phone.length < 8) return '***';
  return `${phone.slice(0, 4)}****${phone.slice(-2)}`;
}
