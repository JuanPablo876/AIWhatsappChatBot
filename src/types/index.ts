// ===========================================
// Type Definitions
// ===========================================

// Database Types (Supabase)
export interface Conversation {
  id: string;
  phone_number: string;
  created_at: string;
  updated_at: string;
  message_count: number;
  summary: string | null;
  metadata: Record<string, unknown> | null;
}

export interface Message {
  id: string;
  conversation_id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  created_at: string;
  metadata: MessageMetadata | null;
}

export interface MessageMetadata {
  tokens_used?: number;
  model?: string;
  response_time_ms?: number;
  twilio_sid?: string;
}

// Twilio Types
export interface TwilioWebhookBody {
  MessageSid: string;
  AccountSid: string;
  From: string;
  To: string;
  Body: string;
  NumMedia: string;
  MediaContentType0?: string;
  MediaUrl0?: string;
  ProfileName?: string;
  WaId?: string;
}

export interface SendMessageOptions {
  to: string;
  body: string;
  mediaUrl?: string[];
}

export interface SendMessageResult {
  success: boolean;
  sid?: string;
  error?: string;
}

// Ollama Types
export interface OllamaMessage {
  role: 'user' | 'assistant' | 'system';
  content: string;
}

export interface OllamaChatRequest {
  model: string;
  messages: OllamaMessage[];
  stream?: boolean;
  options?: OllamaOptions;
}

export interface OllamaOptions {
  temperature?: number;
  top_p?: number;
  top_k?: number;
  num_predict?: number;
  stop?: string[];
}

export interface OllamaChatResponse {
  model: string;
  created_at: string;
  message: OllamaMessage;
  done: boolean;
  total_duration?: number;
  load_duration?: number;
  prompt_eval_count?: number;
  prompt_eval_duration?: number;
  eval_count?: number;
  eval_duration?: number;
}

// Chat Service Types
export interface ChatContext {
  conversationId: string;
  phoneNumber: string;
  messages: OllamaMessage[];
}

export interface ProcessMessageResult {
  success: boolean;
  response?: string;
  conversationId?: string;
  error?: string;
}

// Config Types
export interface AppConfig {
  port: number;
  nodeEnv: string;
  twilio: TwilioConfig;
  supabase: SupabaseConfig;
  ollama: OllamaConfig;
  chat: ChatConfig;
  rateLimit: RateLimitConfig;
  google?: GoogleConfig;
}

export interface TwilioConfig {
  accountSid: string;
  authToken: string;
  whatsappNumber: string;
  validateSignature: boolean;
}

export interface SupabaseConfig {
  url: string;
  anonKey: string;
  serviceRoleKey: string;
}

export interface GoogleConfig {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
}

export interface OllamaConfig {
  baseUrl: string;
  model: string;
  timeout: number;
}

export interface ChatConfig {
  maxContextMessages: number;
  systemPrompt: string;
}

export interface RateLimitConfig {
  windowMs: number;
  maxRequests: number;
}
