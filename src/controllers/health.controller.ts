// ===========================================
// Health Controller - Health Check Endpoints
// ===========================================

import { Request, Response } from 'express';
import { ollamaService, supabaseService } from '../services/index.js';
import { logger } from '../config/logger.js';
import { config } from '../config/index.js';

interface HealthStatus {
  status: 'healthy' | 'degraded' | 'unhealthy';
  timestamp: string;
  version: string;
  services: {
    ollama: { status: string; model?: string; error?: string };
    supabase: { status: string; error?: string };
  };
}

/**
 * Basic health check endpoint
 */
export async function healthCheck(_req: Request, res: Response): Promise<void> {
  res.status(200).json({
    status: 'ok',
    timestamp: new Date().toISOString(),
  });
}

/**
 * Detailed health check with service status
 */
export async function detailedHealthCheck(
  _req: Request,
  res: Response
): Promise<void> {
  const health: HealthStatus = {
    status: 'healthy',
    timestamp: new Date().toISOString(),
    version: '1.0.0',
    services: {
      ollama: { status: 'unknown' },
      supabase: { status: 'unknown' },
    },
  };
  
  // Check Ollama
  try {
    const ollamaHealth = await ollamaService.healthCheck();
    if (ollamaHealth.healthy) {
      health.services.ollama = {
        status: 'healthy',
        model: config.ollama.model,
      };
    } else {
      health.services.ollama = {
        status: 'unhealthy',
        error: ollamaHealth.error,
      };
      health.status = 'degraded';
    }
  } catch (error) {
    health.services.ollama = {
      status: 'unhealthy',
      error: error instanceof Error ? error.message : 'Unknown error',
    };
    health.status = 'degraded';
  }
  
  // Check Supabase
  try {
    const client = supabaseService.getClient();
    const { error } = await client.from('conversations').select('id').limit(1);
    
    if (error) {
      health.services.supabase = {
        status: 'unhealthy',
        error: error.message,
      };
      health.status = 'degraded';
    } else {
      health.services.supabase = { status: 'healthy' };
    }
  } catch (error) {
    health.services.supabase = {
      status: 'unhealthy',
      error: error instanceof Error ? error.message : 'Unknown error',
    };
    health.status = 'degraded';
  }
  
  // Determine overall status
  const allUnhealthy = Object.values(health.services).every(
    (s) => s.status === 'unhealthy'
  );
  if (allUnhealthy) {
    health.status = 'unhealthy';
  }
  
  const statusCode = health.status === 'healthy' ? 200 : health.status === 'degraded' ? 200 : 503;
  
  res.status(statusCode).json(health);
}

/**
 * Readiness check (for Kubernetes)
 */
export async function readinessCheck(_req: Request, res: Response): Promise<void> {
  try {
    // Quick check - just verify services are reachable
    const ollamaHealth = await ollamaService.healthCheck();
    
    if (!ollamaHealth.healthy) {
      res.status(503).json({
        ready: false,
        reason: 'Ollama not available',
      });
      return;
    }
    
    res.status(200).json({ ready: true });
  } catch (error) {
    logger.error('Readiness check failed', { error });
    res.status(503).json({
      ready: false,
      reason: error instanceof Error ? error.message : 'Unknown error',
    });
  }
}
