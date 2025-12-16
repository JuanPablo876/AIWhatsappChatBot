// ===========================================
// Supabase Service - Database Operations
// ===========================================
// Handles conversation persistence and message history

import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { v4 as uuidv4 } from 'uuid';
import { config } from '../config/index.js';
import { logger, sanitizePhoneForLog } from '../config/logger.js';
import type { Conversation, Message, OllamaMessage } from '../types/index.js';

class SupabaseService {
  private client: SupabaseClient;
  
  constructor() {
    this.client = createClient(
      config.supabase.url,
      config.supabase.serviceRoleKey, // Use service role for server-side operations
      {
        auth: {
          autoRefreshToken: false,
          persistSession: false,
        },
      }
    );
    
    logger.info('Supabase client initialized');
  }
  
  // ===========================================
  // Conversation Management
  // ===========================================
  
  /**
   * Get or create a conversation for a phone number
   */
  async getOrCreateConversation(phoneNumber: string): Promise<Conversation> {
    try {
      // Try to find existing conversation
      const { data: existing, error: findError } = await this.client
        .from('conversations')
        .select('*')
        .eq('phone_number', phoneNumber)
        .single();
      
      if (existing && !findError) {
        logger.debug('Found existing conversation', {
          conversationId: existing.id,
          phone: sanitizePhoneForLog(phoneNumber),
        });
        return existing as Conversation;
      }
      
      // Create new conversation
      const newConversation = {
        id: uuidv4(),
        phone_number: phoneNumber,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
        message_count: 0,
        summary: null,
        metadata: {},
      };
      
      const { data: created, error: createError } = await this.client
        .from('conversations')
        .insert(newConversation)
        .select()
        .single();
      
      if (createError) {
        logger.error('Failed to create conversation', { error: createError });
        throw createError;
      }
      
      logger.info('Created new conversation', {
        conversationId: created.id,
        phone: sanitizePhoneForLog(phoneNumber),
      });
      
      return created as Conversation;
    } catch (error) {
      logger.error('Error in getOrCreateConversation', { error });
      throw error;
    }
  }
  
  /**
   * Update conversation metadata
   */
  async updateConversation(
    conversationId: string,
    updates: Partial<Conversation>
  ): Promise<void> {
    const { error } = await this.client
      .from('conversations')
      .update({
        ...updates,
        updated_at: new Date().toISOString(),
      })
      .eq('id', conversationId);
    
    if (error) {
      logger.error('Failed to update conversation', { conversationId, error });
      throw error;
    }
  }
  
  // ===========================================
  // Message Management
  // ===========================================
  
  /**
   * Save a message to the database
   */
  async saveMessage(
    conversationId: string,
    role: 'user' | 'assistant' | 'system',
    content: string,
    metadata?: Record<string, unknown>
  ): Promise<Message> {
    const message = {
      id: uuidv4(),
      conversation_id: conversationId,
      role,
      content,
      created_at: new Date().toISOString(),
      metadata: metadata || null,
    };
    
    const { data, error } = await this.client
      .from('messages')
      .insert(message)
      .select()
      .single();
    
    if (error) {
      logger.error('Failed to save message', { conversationId, role, error });
      throw error;
    }
    
    // Update message count
    try {
      await this.client.rpc('increment_message_count', {
        conversation_id: conversationId,
      });
    } catch {
      // Fallback if RPC doesn't exist
      await this.incrementMessageCountFallback(conversationId);
    }
    
    logger.debug('Message saved', {
      messageId: data.id,
      conversationId,
      role,
    });
    
    return data as Message;
  }
  
  /**
   * Fallback method to increment message count
   */
  private async incrementMessageCountFallback(conversationId: string): Promise<void> {
    const { data } = await this.client
      .from('conversations')
      .select('message_count')
      .eq('id', conversationId)
      .single();
    
    if (data) {
      await this.client
        .from('conversations')
        .update({ message_count: (data.message_count || 0) + 1 })
        .eq('id', conversationId);
    }
  }
  
  /**
   * Get recent messages for context (chat persistence)
   */
  async getRecentMessages(
    conversationId: string,
    limit: number = config.chat.maxContextMessages
  ): Promise<OllamaMessage[]> {
    const { data, error } = await this.client
      .from('messages')
      .select('role, content')
      .eq('conversation_id', conversationId)
      .order('created_at', { ascending: false })
      .limit(limit);
    
    if (error) {
      logger.error('Failed to get recent messages', { conversationId, error });
      throw error;
    }
    
    // Reverse to get chronological order and format for Ollama
    const messages = (data || [])
      .reverse()
      .map((m) => ({
        role: m.role as 'user' | 'assistant' | 'system',
        content: m.content,
      }));
    
    logger.debug('Retrieved messages for context', {
      conversationId,
      count: messages.length,
    });
    
    return messages;
  }
  
  /**
   * Get conversation history with pagination
   */
  async getConversationHistory(
    conversationId: string,
    page: number = 1,
    pageSize: number = 50
  ): Promise<{ messages: Message[]; total: number }> {
    const offset = (page - 1) * pageSize;
    
    const { data, error, count } = await this.client
      .from('messages')
      .select('*', { count: 'exact' })
      .eq('conversation_id', conversationId)
      .order('created_at', { ascending: true })
      .range(offset, offset + pageSize - 1);
    
    if (error) {
      logger.error('Failed to get conversation history', { conversationId, error });
      throw error;
    }
    
    return {
      messages: (data || []) as Message[],
      total: count || 0,
    };
  }
  
  /**
   * Delete old messages (for cleanup/GDPR)
   */
  async deleteOldMessages(
    conversationId: string,
    keepCount: number = 100
  ): Promise<number> {
    // Get IDs of messages to keep
    const { data: keepMessages } = await this.client
      .from('messages')
      .select('id')
      .eq('conversation_id', conversationId)
      .order('created_at', { ascending: false })
      .limit(keepCount);
    
    const keepIds = (keepMessages || []).map((m) => m.id);
    
    if (keepIds.length === 0) return 0;
    
    // Delete older messages
    const { data: deleted, error } = await this.client
      .from('messages')
      .delete()
      .eq('conversation_id', conversationId)
      .not('id', 'in', `(${keepIds.join(',')})`)
      .select('id');
    
    if (error) {
      logger.error('Failed to delete old messages', { conversationId, error });
      throw error;
    }
    
    const deletedCount = deleted?.length || 0;
    if (deletedCount > 0) {
      logger.info('Deleted old messages', { conversationId, count: deletedCount });
    }
    
    return deletedCount;
  }
  
  /**
   * Get Supabase client for advanced queries
   */
  getClient(): SupabaseClient {
    return this.client;
  }
}

// Export singleton instance
export const supabaseService = new SupabaseService();
