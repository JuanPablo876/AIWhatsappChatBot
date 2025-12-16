// ===========================================
// Webhook Controller - Handles Twilio Webhooks
// ===========================================

import { Request, Response } from 'express';
import { z } from 'zod';
import { chatService, twilioService } from '../services/index.js';
import { logger, sanitizePhoneForLog } from '../config/logger.js';
import { config } from '../config/index.js';
import type { TwilioWebhookBody } from '../types/index.js';

// Validation schema for Twilio webhook payload
const twilioWebhookSchema = z.object({
  MessageSid: z.string(),
  AccountSid: z.string(),
  From: z.string(),
  To: z.string(),
  Body: z.string(),
  NumMedia: z.string().optional(),
  MediaContentType0: z.string().optional(),
  MediaUrl0: z.string().optional(),
  ProfileName: z.string().optional(),
  WaId: z.string().optional(),
});

/**
 * Handle incoming WhatsApp messages from Twilio
 */
export async function handleIncomingMessage(
  req: Request,
  res: Response
): Promise<void> {
  try {
    // Validate Twilio signature (Security Blueprint)
    if (config.twilio.validateSignature) {
      const signature = req.headers['x-twilio-signature'] as string;
      const url = `${req.protocol}://${req.get('host')}${req.originalUrl}`;
      
      if (!signature || !twilioService.validateWebhookSignature(signature, url, req.body)) {
        logger.warn('Invalid Twilio signature', {
          url,
          hasSignature: !!signature,
        });
        res.status(403).send('Invalid signature');
        return;
      }
    }
    
    // Validate webhook payload
    const validationResult = twilioWebhookSchema.safeParse(req.body);
    
    if (!validationResult.success) {
      logger.warn('Invalid webhook payload', {
        errors: validationResult.error.errors,
      });
      res.status(400).send('Invalid payload');
      return;
    }
    
    const webhookData = validationResult.data as TwilioWebhookBody;
    
    logger.info('Received WhatsApp message', {
      from: sanitizePhoneForLog(webhookData.From),
      messageSid: webhookData.MessageSid,
    });
    
    // Respond immediately to Twilio (they expect a quick response)
    // We'll process the message asynchronously
    res.status(200).send('<?xml version="1.0" encoding="UTF-8"?><Response></Response>');
    
    // Check if it's a command
    if (chatService.isCommand(webhookData.Body)) {
      const commandResponse = await chatService.handleCommand(
        webhookData.From.replace('whatsapp:', ''),
        webhookData.Body
      );
      
      if (commandResponse) {
        await twilioService.sendMessage({
          to: webhookData.From,
          body: commandResponse,
        });
        return;
      }
    }
    
    // Process the message (this runs async after response)
    await chatService.processIncomingMessage(webhookData);
  } catch (error) {
    logger.error('Error handling webhook', { error });
    
    // Only send error response if we haven't already responded
    if (!res.headersSent) {
      res.status(500).send('Internal server error');
    }
  }
}

/**
 * Handle Twilio status callbacks
 */
export async function handleStatusCallback(
  req: Request,
  res: Response
): Promise<void> {
  try {
    const { MessageSid, MessageStatus, ErrorCode, ErrorMessage } = req.body;
    
    logger.debug('Message status update', {
      messageSid: MessageSid,
      status: MessageStatus,
      errorCode: ErrorCode,
      errorMessage: ErrorMessage,
    });
    
    // Handle failed messages
    if (MessageStatus === 'failed' || MessageStatus === 'undelivered') {
      logger.error('Message delivery failed', {
        messageSid: MessageSid,
        status: MessageStatus,
        errorCode: ErrorCode,
        errorMessage: ErrorMessage,
      });
    }
    
    res.status(200).send('OK');
  } catch (error) {
    logger.error('Error handling status callback', { error });
    res.status(500).send('Internal server error');
  }
}
