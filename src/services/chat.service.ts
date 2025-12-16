// ===========================================
// Chat Service - Main Orchestrator
// ===========================================
// Coordinates Supabase, Ollama, Twilio, and Tools for the chat flow

import { supabaseService } from './supabase.service.js';
import { ollamaService } from './ollama.service.js';
import { twilioService } from './twilio.service.js';
import { agentToolsService } from './agentTools.service.js';
import { config } from '../config/index.js';
import { logger, sanitizePhoneForLog } from '../config/logger.js';
import type { ProcessMessageResult, TwilioWebhookBody } from '../types/index.js';

class ChatService {
  /**
   * Process an incoming WhatsApp message
   * This is the main entry point for the chat flow
   */
  async processIncomingMessage(
    webhookData: TwilioWebhookBody
  ): Promise<ProcessMessageResult> {
    const { From: from, Body: body, MessageSid: messageSid } = webhookData;
    
    const phoneNumber = from.replace('whatsapp:', '');
    
    logger.info('Processing incoming message', {
      phone: sanitizePhoneForLog(phoneNumber),
      messageSid,
      bodyLength: body.length,
    });
    
    try {
      // 1. Get or create conversation
      const conversation = await supabaseService.getOrCreateConversation(phoneNumber);
      
      // 2. Save user message to database
      await supabaseService.saveMessage(
        conversation.id,
        'user',
        body,
        { twilio_sid: messageSid }
      );
      
      // 3. Get conversation history for context
      const history = await supabaseService.getRecentMessages(
        conversation.id,
        config.chat.maxContextMessages
      );
      
      // 4. Generate AI response with tools
      logger.debug('Generating AI response with tools', {
        conversationId: conversation.id,
        historyLength: history.length,
      });
      
      // Build enhanced system prompt with tools
      const toolsPrompt = agentToolsService.getToolsPrompt();
      const enhancedSystemPrompt = `${config.chat.systemPrompt}\n\n${toolsPrompt}`;
      
      let { response: aiResponse, metadata } = await ollamaService.generateResponse(
        body,
        history.slice(0, -1),
        enhancedSystemPrompt
      );
      
      // 5. Check for tool calls and execute them
      const toolCalls = agentToolsService.parseToolCalls(aiResponse);
      
      if (toolCalls.length > 0) {
        logger.info('Tool calls detected', {
          conversationId: conversation.id,
          tools: toolCalls.map(t => t.name),
        });
        
        // Execute tools and get results
        const toolResults = [];
        for (const toolCall of toolCalls) {
          const result = await agentToolsService.executeTool(phoneNumber, toolCall);
          toolResults.push({ tool: toolCall.name, result });
        }
        
        // Generate follow-up response with tool results
        const toolResultsText = toolResults.map(tr => {
          if (tr.result.success) {
            return `Tool "${tr.tool}" result: ${JSON.stringify(tr.result.data)}`;
          } else {
            return `Tool "${tr.tool}" error: ${tr.result.error}`;
          }
        }).join('\n');
        
        // Get AI to generate a natural response based on tool results
        const followUpPrompt = `The user asked: "${body}"\n\nYou called tools and got these results:\n${toolResultsText}\n\nNow provide a helpful, natural response to the user based on these results. Do not include any tool JSON in your response.`;
        
        const followUp = await ollamaService.generateResponse(
          followUpPrompt,
          [],
          'You are a helpful assistant. Provide a clear, friendly response based on the tool results. Format dates and times nicely. If there\'s an auth URL, include it as a clickable link.'
        );
        
        aiResponse = followUp.response;
        metadata = { ...metadata, ...followUp.metadata, tools_used: toolCalls.map(t => t.name) };
      }
      
      // 6. Clean up any remaining tool blocks from response
      aiResponse = this.cleanResponse(aiResponse);
      
      // 7. Save AI response to database
      await supabaseService.saveMessage(
        conversation.id,
        'assistant',
        aiResponse,
        metadata
      );
      
      // 8. Send response via WhatsApp
      const sendResult = await twilioService.sendMessage({
        to: from,
        body: aiResponse,
      });
      
      if (!sendResult.success) {
        logger.error('Failed to send WhatsApp response', {
          conversationId: conversation.id,
          error: sendResult.error,
        });
        return {
          success: false,
          error: `Failed to send response: ${sendResult.error}`,
          conversationId: conversation.id,
        };
      }
      
      logger.info('Message processed successfully', {
        conversationId: conversation.id,
        phone: sanitizePhoneForLog(phoneNumber),
        responseTimeMs: metadata.response_time_ms,
      });
      
      return {
        success: true,
        response: aiResponse,
        conversationId: conversation.id,
      };
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Unknown error';
      
      logger.error('Error processing message', {
        phone: sanitizePhoneForLog(phoneNumber),
        error: errorMessage,
      });
      
      // Try to send an error message to the user
      try {
        await twilioService.sendMessage({
          to: from,
          body: '⚠️ Sorry, I encountered an error processing your message. Please try again in a moment.',
        });
      } catch (sendError) {
        logger.error('Failed to send error message', { error: sendError });
      }
      
      return {
        success: false,
        error: errorMessage,
      };
    }
  }
  
  /**
   * Process a message without sending a response (for testing/batch processing)
   */
  async processMessageWithoutSending(
    phoneNumber: string,
    userMessage: string
  ): Promise<{ response: string; conversationId: string }> {
    // 1. Get or create conversation
    const conversation = await supabaseService.getOrCreateConversation(phoneNumber);
    
    // 2. Save user message
    await supabaseService.saveMessage(conversation.id, 'user', userMessage);
    
    // 3. Get history
    const history = await supabaseService.getRecentMessages(conversation.id);
    
    // 4. Generate response
    const { response, metadata } = await ollamaService.generateResponse(
      userMessage,
      history.slice(0, -1)
    );
    
    // 5. Save AI response
    await supabaseService.saveMessage(conversation.id, 'assistant', response, metadata);
    
    return {
      response,
      conversationId: conversation.id,
    };
  }
  
  /**
   * Clear conversation history for a phone number
   */
  async clearConversation(phoneNumber: string): Promise<void> {
    const conversation = await supabaseService.getOrCreateConversation(phoneNumber);
    
    // Delete all messages
    const client = supabaseService.getClient();
    await client
      .from('messages')
      .delete()
      .eq('conversation_id', conversation.id);
    
    // Update conversation
    await supabaseService.updateConversation(conversation.id, {
      message_count: 0,
      summary: null,
    });
    
    logger.info('Conversation cleared', {
      conversationId: conversation.id,
      phone: sanitizePhoneForLog(phoneNumber),
    });
  }
  
  /**
   * Get conversation summary
   */
  async getConversationInfo(phoneNumber: string): Promise<{
    conversationId: string;
    messageCount: number;
    createdAt: string;
    lastMessage?: string;
  }> {
    const conversation = await supabaseService.getOrCreateConversation(phoneNumber);
    const { messages } = await supabaseService.getConversationHistory(
      conversation.id,
      1,
      1
    );
    
    return {
      conversationId: conversation.id,
      messageCount: conversation.message_count,
      createdAt: conversation.created_at,
      lastMessage: messages[0]?.content,
    };
  }
  
  /**
   * Handle special commands (e.g., /clear, /help, /calendar)
   */
  async handleCommand(
    phoneNumber: string,
    command: string
  ): Promise<string | null> {
    const cmd = command.toLowerCase().trim();
    
    switch (cmd) {
      case '/clear':
      case '/reset':
        await this.clearConversation(phoneNumber);
        return '🗑️ Conversation history cleared. Let\'s start fresh!';
      
      case '/help':
        return `📚 *Available Commands*\n\n` +
          `/clear - Clear conversation history\n` +
          `/calendar - Connect Google Calendar\n` +
          `/help - Show this help message\n` +
          `/info - Show conversation info\n\n` +
          `📅 *Calendar Features*\n` +
          `• "What's on my calendar today?"\n` +
          `• "Schedule a meeting tomorrow at 3pm"\n` +
          `• "Am I free on Friday?"\n` +
          `• "Cancel my 3pm meeting"\n\n` +
          `Just send a message to chat with me!`;
      
      case '/info':
        const info = await this.getConversationInfo(phoneNumber);
        return `📊 *Conversation Info*\n\n` +
          `Messages: ${info.messageCount}\n` +
          `Started: ${new Date(info.createdAt).toLocaleDateString()}`;
      
      case '/calendar':
        // Trigger calendar connection
        const { googleCalendarService } = await import('./googleCalendar.service.js');
        const isConnected = await googleCalendarService.isConnected(phoneNumber);
        if (isConnected) {
          return `✅ Your Google Calendar is already connected!\n\nTry asking:\n• "What's on my calendar today?"\n• "Schedule a meeting tomorrow at 2pm"`;
        }
        const authUrl = googleCalendarService.getAuthUrl(phoneNumber);
        return `📅 *Connect Google Calendar*\n\nClick the link below to connect:\n${authUrl}\n\nAfter authorizing, you'll be able to manage your calendar through WhatsApp!`;
      
      default:
        return null; // Not a command
    }
  }
  
  /**
   * Check if message is a command
   */
  isCommand(message: string): boolean {
    return message.trim().startsWith('/');
  }
  
  /**
   * Clean up AI response by removing tool blocks
   */
  private cleanResponse(response: string): string {
    // Remove tool blocks
    let cleaned = response.replace(/```tool\s*\n?[\s\S]*?\n?```/g, '');
    
    // Remove inline tool JSON
    cleaned = cleaned.replace(/\{"name":\s*"\w+",\s*"arguments":\s*\{[^}]+\}\}/g, '');
    
    // Clean up extra whitespace
    cleaned = cleaned.replace(/\n{3,}/g, '\n\n').trim();
    
    return cleaned;
  }
}

// Export singleton instance
export const chatService = new ChatService();
