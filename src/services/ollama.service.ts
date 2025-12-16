// ===========================================
// Ollama Service - Local AI Integration
// ===========================================
// Handles communication with Ollama for AI responses

import { config } from '../config/index.js';
import { logger } from '../config/logger.js';
import type { OllamaMessage, OllamaChatResponse, OllamaOptions } from '../types/index.js';

class OllamaService {
  private baseUrl: string;
  private model: string;
  private timeout: number;
  
  constructor() {
    this.baseUrl = config.ollama.baseUrl;
    this.model = config.ollama.model;
    this.timeout = config.ollama.timeout;
    
    logger.info('Ollama service initialized', {
      baseUrl: this.baseUrl,
      model: this.model,
    });
  }
  
  /**
   * Check if Ollama is running and model is available
   */
  async healthCheck(): Promise<{ healthy: boolean; models?: string[]; error?: string }> {
    try {
      const response = await fetch(`${this.baseUrl}/api/tags`, {
        method: 'GET',
        signal: AbortSignal.timeout(5000),
      });
      
      if (!response.ok) {
        return { healthy: false, error: `Ollama responded with ${response.status}` };
      }
      
      const data = await response.json() as { models: Array<{ name: string }> };
      const models = data.models?.map((m) => m.name) || [];
      const hasModel = models.some((m) => m.includes(this.model));
      
      if (!hasModel) {
        logger.warn(`Model ${this.model} not found. Available: ${models.join(', ')}`);
      }
      
      return { healthy: true, models };
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      logger.error('Ollama health check failed', { error: message });
      return { healthy: false, error: message };
    }
  }
  
  /**
   * Generate a chat response with conversation context
   */
  async chat(
    messages: OllamaMessage[],
    options?: OllamaOptions
  ): Promise<{ response: string; metadata: Record<string, unknown> }> {
    const startTime = Date.now();
    
    try {
      logger.debug('Sending chat request to Ollama', {
        model: this.model,
        messageCount: messages.length,
      });
      
      const response = await fetch(`${this.baseUrl}/api/chat`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: this.model,
          messages,
          stream: false,
          options: {
            temperature: 0.7,
            top_p: 0.9,
            num_predict: 500, // Limit response length for WhatsApp
            ...options,
          },
        }),
        signal: AbortSignal.timeout(this.timeout),
      });
      
      if (!response.ok) {
        const errorText = await response.text();
        throw new Error(`Ollama error: ${response.status} - ${errorText}`);
      }
      
      const data = await response.json() as OllamaChatResponse;
      const responseTime = Date.now() - startTime;
      
      logger.debug('Received Ollama response', {
        model: this.model,
        responseTimeMs: responseTime,
        promptTokens: data.prompt_eval_count,
        responseTokens: data.eval_count,
      });
      
      return {
        response: data.message.content,
        metadata: {
          model: data.model,
          response_time_ms: responseTime,
          prompt_tokens: data.prompt_eval_count,
          response_tokens: data.eval_count,
          total_duration_ms: data.total_duration ? data.total_duration / 1_000_000 : undefined,
        },
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      logger.error('Ollama chat error', { error: message });
      
      // Check if it's a timeout
      if (message.includes('timeout') || message.includes('aborted')) {
        throw new Error('AI response timed out. Please try again.');
      }
      
      // Check if Ollama is not running
      if (message.includes('ECONNREFUSED')) {
        throw new Error('AI service is not available. Please ensure Ollama is running.');
      }
      
      throw new Error(`AI error: ${message}`);
    }
  }
  
  /**
   * Generate a response with system prompt and conversation history
   */
  async generateResponse(
    userMessage: string,
    conversationHistory: OllamaMessage[] = [],
    systemPrompt?: string
  ): Promise<{ response: string; metadata: Record<string, unknown> }> {
    // Build messages array with system prompt
    const messages: OllamaMessage[] = [];
    
    // Add system prompt
    const system = systemPrompt || config.chat.systemPrompt;
    messages.push({
      role: 'system',
      content: system,
    });
    
    // Add conversation history
    messages.push(...conversationHistory);
    
    // Add current user message
    messages.push({
      role: 'user',
      content: userMessage,
    });
    
    return this.chat(messages);
  }
  
  /**
   * Pull a model if not available (useful for setup)
   */
  async pullModel(modelName?: string): Promise<void> {
    const model = modelName || this.model;
    
    logger.info(`Pulling model: ${model}`);
    
    try {
      const response = await fetch(`${this.baseUrl}/api/pull`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ name: model }),
      });
      
      if (!response.ok) {
        throw new Error(`Failed to pull model: ${response.status}`);
      }
      
      // Stream the pull progress
      const reader = response.body?.getReader();
      if (reader) {
        const decoder = new TextDecoder();
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          
          const text = decoder.decode(value);
          const lines = text.split('\n').filter(Boolean);
          
          for (const line of lines) {
            try {
              const progress = JSON.parse(line);
              if (progress.status) {
                logger.info(`Pull progress: ${progress.status}`);
              }
            } catch {
              // Ignore parse errors for progress lines
            }
          }
        }
      }
      
      logger.info(`Model ${model} pulled successfully`);
    } catch (error) {
      logger.error('Failed to pull model', { model, error });
      throw error;
    }
  }
  
  /**
   * Get current model name
   */
  getModel(): string {
    return this.model;
  }
  
  /**
   * Set model dynamically
   */
  setModel(model: string): void {
    this.model = model;
    logger.info(`Ollama model changed to: ${model}`);
  }
}

// Export singleton instance
export const ollamaService = new OllamaService();
