// ===========================================
// Application Entry Point
// ===========================================

import express from 'express';
import helmet from 'helmet';
import { config } from './config/index.js';
import { logger } from './config/logger.js';
import routes from './routes/index.js';
import {
  errorHandler,
  notFoundHandler,
  apiLimiter,
  webhookLimiter,
} from './middleware/index.js';
import { ollamaService } from './services/index.js';

const app = express();

// ===========================================
// Security Middleware (Security Blueprint)
// ===========================================
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'"],
      imgSrc: ["'self'", 'data:', 'https:'],
    },
  },
  crossOriginEmbedderPolicy: false,
}));

// Trust proxy (for rate limiting behind reverse proxy)
app.set('trust proxy', 1);

// ===========================================
// Body Parsing
// ===========================================
// URL-encoded for Twilio webhooks
app.use(express.urlencoded({ extended: true, limit: '1mb' }));
// JSON for API endpoints
app.use(express.json({ limit: '1mb' }));

// ===========================================
// Rate Limiting
// ===========================================
// Apply webhook rate limiter to webhook routes
app.use('/webhook', webhookLimiter);
// Apply general rate limiter to API routes
app.use('/api', apiLimiter);

// ===========================================
// Request Logging
// ===========================================
app.use((req, res, next) => {
  const start = Date.now();
  
  res.on('finish', () => {
    const duration = Date.now() - start;
    
    // Don't log health checks in production
    if (req.path === '/health' && config.nodeEnv === 'production') {
      return;
    }
    
    logger.info('Request completed', {
      method: req.method,
      path: req.path,
      statusCode: res.statusCode,
      duration: `${duration}ms`,
    });
  });
  
  next();
});

// ===========================================
// Routes
// ===========================================
app.use('/', routes);

// ===========================================
// Error Handling
// ===========================================
app.use(notFoundHandler);
app.use(errorHandler);

// ===========================================
// Server Startup
// ===========================================
async function startServer() {
  try {
    // Check Ollama connection
    logger.info('Checking Ollama connection...');
    const ollamaHealth = await ollamaService.healthCheck();
    
    if (!ollamaHealth.healthy) {
      logger.warn('⚠️ Ollama is not available. AI responses will fail.');
      logger.warn(`   Error: ${ollamaHealth.error}`);
      logger.warn('   Make sure Ollama is running: ollama serve');
    } else {
      logger.info(`✅ Ollama connected. Available models: ${ollamaHealth.models?.join(', ')}`);
    }
    
    // Start server
    app.listen(config.port, () => {
      logger.info('🚀 Server started', {
        port: config.port,
        environment: config.nodeEnv,
      });
      
      logger.info('📱 WhatsApp webhook URL:', {
        url: `http://localhost:${config.port}/webhook/whatsapp`,
      });
      
      logger.info('💡 For public URL, use ngrok: npx ngrok http ' + config.port);
    });
  } catch (error) {
    logger.error('Failed to start server', { error });
    process.exit(1);
  }
}

// Handle graceful shutdown
process.on('SIGTERM', () => {
  logger.info('SIGTERM received. Shutting down gracefully...');
  process.exit(0);
});

process.on('SIGINT', () => {
  logger.info('SIGINT received. Shutting down gracefully...');
  process.exit(0);
});

// Handle unhandled rejections
process.on('unhandledRejection', (reason, promise) => {
  logger.error('Unhandled Rejection', { reason, promise });
});

// Start the server
startServer();
