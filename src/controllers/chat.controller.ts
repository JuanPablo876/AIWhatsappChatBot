// ===========================================
// Chat Controller - API Endpoints for Chat
// ===========================================

import { Request, Response } from 'express';
import { z } from 'zod';
import { chatService, supabaseService } from '../services/index.js';
import { logger, sanitizePhoneForLog } from '../config/logger.js';

// Validation schemas
const sendMessageSchema = z.object({
  phoneNumber: z.string().min(10),
  message: z.string().min(1).max(4096),
});

const getHistorySchema = z.object({
  phoneNumber: z.string().min(10),
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().positive().max(100).default(50),
});

/**
 * Send a message to a conversation (for testing/admin)
 */
export async function sendMessage(req: Request, res: Response): Promise<void> {
  try {
    const validation = sendMessageSchema.safeParse(req.body);
    
    if (!validation.success) {
      res.status(400).json({
        error: 'Invalid request',
        details: validation.error.errors,
      });
      return;
    }
    
    const { phoneNumber, message } = validation.data;
    
    logger.info('API: Processing message', {
      phone: sanitizePhoneForLog(phoneNumber),
    });
    
    const result = await chatService.processMessageWithoutSending(phoneNumber, message);
    
    res.status(200).json({
      success: true,
      conversationId: result.conversationId,
      response: result.response,
    });
  } catch (error) {
    logger.error('API: Error sending message', { error });
    res.status(500).json({
      error: 'Failed to process message',
      message: error instanceof Error ? error.message : 'Unknown error',
    });
  }
}

/**
 * Get conversation history
 */
export async function getConversationHistory(
  req: Request,
  res: Response
): Promise<void> {
  try {
    const validation = getHistorySchema.safeParse({
      phoneNumber: req.params.phoneNumber,
      page: req.query.page,
      pageSize: req.query.pageSize,
    });
    
    if (!validation.success) {
      res.status(400).json({
        error: 'Invalid request',
        details: validation.error.errors,
      });
      return;
    }
    
    const { phoneNumber, page, pageSize } = validation.data;
    
    // Get conversation
    const conversation = await supabaseService.getOrCreateConversation(phoneNumber);
    
    // Get history
    const { messages, total } = await supabaseService.getConversationHistory(
      conversation.id,
      page,
      pageSize
    );
    
    res.status(200).json({
      conversationId: conversation.id,
      phoneNumber,
      messages,
      pagination: {
        page,
        pageSize,
        total,
        totalPages: Math.ceil(total / pageSize),
      },
    });
  } catch (error) {
    logger.error('API: Error getting history', { error });
    res.status(500).json({
      error: 'Failed to get conversation history',
      message: error instanceof Error ? error.message : 'Unknown error',
    });
  }
}

/**
 * Clear conversation history
 */
export async function clearConversation(
  req: Request,
  res: Response
): Promise<void> {
  try {
    const phoneNumber = req.params.phoneNumber;
    
    if (!phoneNumber || phoneNumber.length < 10) {
      res.status(400).json({ error: 'Invalid phone number' });
      return;
    }
    
    await chatService.clearConversation(phoneNumber);
    
    res.status(200).json({
      success: true,
      message: 'Conversation cleared',
    });
  } catch (error) {
    logger.error('API: Error clearing conversation', { error });
    res.status(500).json({
      error: 'Failed to clear conversation',
      message: error instanceof Error ? error.message : 'Unknown error',
    });
  }
}

/**
 * Get conversation info
 */
export async function getConversationInfo(
  req: Request,
  res: Response
): Promise<void> {
  try {
    const phoneNumber = req.params.phoneNumber;
    
    if (!phoneNumber || phoneNumber.length < 10) {
      res.status(400).json({ error: 'Invalid phone number' });
      return;
    }
    
    const info = await chatService.getConversationInfo(phoneNumber);
    
    res.status(200).json(info);
  } catch (error) {
    logger.error('API: Error getting conversation info', { error });
    res.status(500).json({
      error: 'Failed to get conversation info',
      message: error instanceof Error ? error.message : 'Unknown error',
    });
  }
}
