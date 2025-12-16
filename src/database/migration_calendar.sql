-- ===========================================
-- Calendar Auth Migration
-- ===========================================
-- Run this SQL in your Supabase SQL Editor to add calendar integration

-- ===========================================
-- User Calendar Auth Table
-- ===========================================
-- Stores OAuth tokens for calendar integrations

CREATE TABLE IF NOT EXISTS user_calendar_auth (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    phone_number TEXT NOT NULL,
    provider TEXT NOT NULL CHECK (provider IN ('google', 'microsoft', 'apple')),
    access_token TEXT NOT NULL,
    refresh_token TEXT NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL,
    calendar_id TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW(),
    
    -- Unique constraint: one provider per phone number
    UNIQUE(phone_number, provider)
);

-- Index for fast lookups by phone number
CREATE INDEX IF NOT EXISTS idx_user_calendar_auth_phone 
ON user_calendar_auth(phone_number);

-- Index for finding expired tokens (for cleanup jobs)
CREATE INDEX IF NOT EXISTS idx_user_calendar_auth_expires 
ON user_calendar_auth(expires_at);

-- Trigger for auto-updating updated_at
DROP TRIGGER IF EXISTS update_user_calendar_auth_updated_at ON user_calendar_auth;
CREATE TRIGGER update_user_calendar_auth_updated_at
    BEFORE UPDATE ON user_calendar_auth
    FOR EACH ROW
    EXECUTE FUNCTION update_updated_at_column();

-- ===========================================
-- Security: Encrypt sensitive tokens (Recommended)
-- ===========================================
-- For production, consider using pgcrypto to encrypt tokens:
-- 
-- ALTER TABLE user_calendar_auth 
-- ADD COLUMN access_token_encrypted BYTEA,
-- ADD COLUMN refresh_token_encrypted BYTEA;
--
-- Then use pgp_sym_encrypt/pgp_sym_decrypt with a secret key

-- ===========================================
-- Useful Queries
-- ===========================================

-- Get all connected calendars for a user
-- SELECT provider, calendar_id, created_at 
-- FROM user_calendar_auth 
-- WHERE phone_number = '+1234567890';

-- Find users with expired tokens (for refresh job)
-- SELECT phone_number, provider, expires_at
-- FROM user_calendar_auth
-- WHERE expires_at < NOW();

-- Clean up disconnected/expired tokens (run periodically)
-- DELETE FROM user_calendar_auth
-- WHERE expires_at < NOW() - INTERVAL '30 days';
