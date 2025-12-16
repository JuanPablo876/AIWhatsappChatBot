// ===========================================
// Twilio Service - WhatsApp Messaging
// ===========================================
// Handles sending and receiving WhatsApp messages via Twilio

import twilio from 'twilio';
import { config } from '../config/index.js';
import { logger, sanitizePhoneForLog } from '../config/logger.js';
import type { SendMessageOptions, SendMessageResult } from '../types/index.js';

class TwilioService {
  private client: twilio.Twilio;
  private whatsappNumber: string;
  
  constructor() {
    this.client = twilio(config.twilio.accountSid, config.twilio.authToken);
    this.whatsappNumber = config.twilio.whatsappNumber;
    
    logger.info('Twilio service initialized', {
      whatsappNumber: this.whatsappNumber,
    });
  }
  
  /**
   * Send a WhatsApp message
   */
  async sendMessage(options: SendMessageOptions): Promise<SendMessageResult> {
    try {
      // Ensure phone number has WhatsApp prefix
      const to = options.to.startsWith('whatsapp:')
        ? options.to
        : `whatsapp:${options.to}`;
      
      logger.debug('Sending WhatsApp message', {
        to: sanitizePhoneForLog(to),
        bodyLength: options.body.length,
        hasMedia: !!options.mediaUrl?.length,
      });
      
      // WhatsApp has a character limit, truncate if needed
      let body = options.body;
      if (body.length > 4096) {
        body = body.substring(0, 4090) + '...[truncated]';
        logger.warn('Message truncated due to length', {
          originalLength: options.body.length,
        });
      }
      
      const message = await this.client.messages.create({
        from: this.whatsappNumber,
        to,
        body,
        ...(options.mediaUrl && { mediaUrl: options.mediaUrl }),
      });
      
      logger.info('WhatsApp message sent', {
        sid: message.sid,
        to: sanitizePhoneForLog(to),
        status: message.status,
      });
      
      return {
        success: true,
        sid: message.sid,
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      logger.error('Failed to send WhatsApp message', {
        to: sanitizePhoneForLog(options.to),
        error: message,
      });
      
      return {
        success: false,
        error: message,
      };
    }
  }
  
  /**
   * Send a typing indicator (simulated delay)
   * Note: WhatsApp Business API doesn't support typing indicators directly,
   * but we can add a small delay to simulate natural response time
   */
  async simulateTyping(durationMs: number = 1000): Promise<void> {
    await new Promise((resolve) => setTimeout(resolve, Math.min(durationMs, 3000)));
  }
  
  /**
   * Validate Twilio webhook signature (Security Blueprint)
   */
  validateWebhookSignature(
    signature: string,
    url: string,
    params: Record<string, string>
  ): boolean {
    if (!config.twilio.validateSignature) {
      logger.warn('Twilio signature validation is disabled');
      return true;
    }
    
    try {
      const isValid = twilio.validateRequest(
        config.twilio.authToken,
        signature,
        url,
        params
      );
      
      if (!isValid) {
        logger.warn('Invalid Twilio webhook signature');
      }
      
      return isValid;
    } catch (error) {
      logger.error('Error validating Twilio signature', { error });
      return false;
    }
  }
  
  /**
   * Send multiple messages (for long responses)
   */
  async sendLongMessage(
    to: string,
    text: string,
    maxChunkSize: number = 4000
  ): Promise<SendMessageResult[]> {
    const results: SendMessageResult[] = [];
    
    // Split into chunks at word boundaries
    const chunks = this.splitTextIntoChunks(text, maxChunkSize);
    
    for (let i = 0; i < chunks.length; i++) {
      const chunk = chunks[i];
      const prefix = chunks.length > 1 ? `(${i + 1}/${chunks.length}) ` : '';
      
      const result = await this.sendMessage({
        to,
        body: prefix + chunk,
      });
      
      results.push(result);
      
      // Small delay between messages to maintain order
      if (i < chunks.length - 1) {
        await new Promise((resolve) => setTimeout(resolve, 500));
      }
    }
    
    return results;
  }
  
  /**
   * Split text into chunks at word boundaries
   */
  private splitTextIntoChunks(text: string, maxChunkSize: number): string[] {
    if (text.length <= maxChunkSize) {
      return [text];
    }
    
    const chunks: string[] = [];
    let currentChunk = '';
    
    const words = text.split(' ');
    
    for (const word of words) {
      if ((currentChunk + ' ' + word).length > maxChunkSize) {
        if (currentChunk) {
          chunks.push(currentChunk.trim());
          currentChunk = word;
        } else {
          // Word itself is longer than max chunk size
          chunks.push(word.substring(0, maxChunkSize));
          currentChunk = word.substring(maxChunkSize);
        }
      } else {
        currentChunk += (currentChunk ? ' ' : '') + word;
      }
    }
    
    if (currentChunk) {
      chunks.push(currentChunk.trim());
    }
    
    return chunks;
  }
  
  /**
   * Get message status
   */
  async getMessageStatus(messageSid: string): Promise<string> {
    try {
      const message = await this.client.messages(messageSid).fetch();
      return message.status;
    } catch (error) {
      logger.error('Failed to get message status', { messageSid, error });
      throw error;
    }
  }
  
  /**
   * Get Twilio client for advanced operations
   */
  getClient(): twilio.Twilio {
    return this.client;
  }
}

// Export singleton instance
export const twilioService = new TwilioService();
