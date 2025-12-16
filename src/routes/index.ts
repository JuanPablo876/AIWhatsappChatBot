// ===========================================
// Express Routes
// ===========================================

import { Router } from 'express';
import {
  handleIncomingMessage,
  handleStatusCallback,
  healthCheck,
  detailedHealthCheck,
  readinessCheck,
  sendMessage,
  getConversationHistory,
  clearConversation,
  getConversationInfo,
  handleGoogleCallback,
  checkCalendarStatus,
  disconnectCalendar,
} from '../controllers/index.js';

const router = Router();

// ===========================================
// Health Check Routes
// ===========================================
router.get('/health', healthCheck);
router.get('/health/detailed', detailedHealthCheck);
router.get('/ready', readinessCheck);

// ===========================================
// Twilio Webhook Routes
// ===========================================
router.post('/webhook/whatsapp', handleIncomingMessage);
router.post('/webhook/status', handleStatusCallback);

// ===========================================
// OAuth Routes (Google Calendar)
// ===========================================
router.get('/oauth/google/callback', handleGoogleCallback);
router.get('/api/calendar/:phoneNumber/status', checkCalendarStatus);
router.delete('/api/calendar/:phoneNumber', disconnectCalendar);

// ===========================================
// Chat API Routes (for testing/admin)
// ===========================================
router.post('/api/chat/send', sendMessage);
router.get('/api/chat/:phoneNumber/history', getConversationHistory);
router.get('/api/chat/:phoneNumber/info', getConversationInfo);
router.delete('/api/chat/:phoneNumber', clearConversation);

export default router;
