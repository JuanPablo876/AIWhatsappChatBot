-- ===========================================
-- Supabase Database Migration
-- ===========================================
-- Run this SQL in your Supabase SQL Editor

-- Enable UUID extension
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- ===========================================
-- Conversations Table
-- ===========================================
CREATE TABLE IF NOT EXISTS conversations (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    phone_number TEXT NOT NULL UNIQUE,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW(),
    message_count INTEGER DEFAULT 0,
    summary TEXT,
    metadata JSONB DEFAULT '{}'::jsonb
);

-- Index for fast phone number lookups
CREATE INDEX IF NOT EXISTS idx_conversations_phone_number 
ON conversations(phone_number);

-- ===========================================
-- Messages Table
-- ===========================================
CREATE TABLE IF NOT EXISTS messages (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    conversation_id UUID NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
    role TEXT NOT NULL CHECK (role IN ('user', 'assistant', 'system')),
    content TEXT NOT NULL,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    metadata JSONB DEFAULT '{}'::jsonb
);

-- Index for fast conversation message lookups
CREATE INDEX IF NOT EXISTS idx_messages_conversation_id 
ON messages(conversation_id);

-- Index for chronological ordering
CREATE INDEX IF NOT EXISTS idx_messages_created_at 
ON messages(created_at DESC);

-- Composite index for efficient context retrieval
CREATE INDEX IF NOT EXISTS idx_messages_conversation_created 
ON messages(conversation_id, created_at DESC);

-- ===========================================
-- Helper Functions
-- ===========================================

-- Function to increment message count
CREATE OR REPLACE FUNCTION increment_message_count(conversation_id UUID)
RETURNS void AS $$
BEGIN
    UPDATE conversations 
    SET 
        message_count = message_count + 1,
        updated_at = NOW()
    WHERE id = conversation_id;
END;
$$ LANGUAGE plpgsql;

-- Function to auto-update updated_at
CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Trigger for conversations updated_at
DROP TRIGGER IF EXISTS update_conversations_updated_at ON conversations;
CREATE TRIGGER update_conversations_updated_at
    BEFORE UPDATE ON conversations
    FOR EACH ROW
    EXECUTE FUNCTION update_updated_at_column();

-- ===========================================
-- Row Level Security (Optional but Recommended)
-- ===========================================
-- Uncomment if you want to enable RLS

-- ALTER TABLE conversations ENABLE ROW LEVEL SECURITY;
-- ALTER TABLE messages ENABLE ROW LEVEL SECURITY;

-- Policy for service role (full access)
-- CREATE POLICY "Service role has full access to conversations"
--     ON conversations FOR ALL
--     USING (auth.role() = 'service_role');

-- CREATE POLICY "Service role has full access to messages"
--     ON messages FOR ALL
--     USING (auth.role() = 'service_role');

-- ===========================================
-- Sample Data (Optional - for testing)
-- ===========================================
-- Uncomment to insert test data

-- INSERT INTO conversations (phone_number, metadata)
-- VALUES ('+1234567890', '{"name": "Test User"}'::jsonb);

-- ===========================================
-- Useful Queries
-- ===========================================

-- Get conversation with recent messages
-- SELECT c.*, 
--        (SELECT json_agg(m ORDER BY m.created_at DESC) 
--         FROM (SELECT * FROM messages WHERE conversation_id = c.id LIMIT 10) m) as recent_messages
-- FROM conversations c
-- WHERE c.phone_number = '+1234567890';

-- Get conversation statistics
-- SELECT 
--     COUNT(*) as total_conversations,
--     SUM(message_count) as total_messages,
--     AVG(message_count) as avg_messages_per_conversation
-- FROM conversations;
