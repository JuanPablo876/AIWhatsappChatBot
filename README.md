# 🤖 WhatsApp Ollama Bot

A WhatsApp chatbot powered by **Ollama** (local AI), **Twilio** (messaging), and **Supabase** (database).

## 🏗️ Architecture

```
┌─────────────┐     ┌──────────────┐     ┌─────────────┐     ┌──────────────┐
│   WhatsApp  │────▶│    Twilio    │────▶│   Backend   │────▶│    Ollama    │
│    User     │◀────│   Webhook    │◀────│  (Express)  │◀────│   Local AI   │
└─────────────┘     └──────────────┘     └─────────────┘     └──────────────┘
                                                │
                                                ▼
                                         ┌──────────────┐
                                         │   Supabase   │
                                         │ (PostgreSQL) │
                                         └──────────────┘
```

## ✨ Features

- 🤖 **Local AI** - Powered by Ollama (llama3, mistral, etc.)
- 💬 **Chat Persistence** - Full conversation history stored in Supabase
- 🔒 **Security** - Rate limiting, webhook signature validation, input sanitization
- 📊 **Context Window** - Configurable message history for AI context
- 🛠️ **Commands** - `/clear`, `/help`, `/info` for user control
- 🔄 **Async Processing** - Non-blocking message handling
- 📝 **Logging** - Structured logging with Winston

## 🚀 Quick Start

### Prerequisites

1. **Node.js 18+**
2. **Ollama** running locally
3. **Twilio account** with WhatsApp sandbox
4. **Supabase project**

### 1. Install Dependencies

```bash
npm install
```

### 2. Configure Environment

```bash
cp .env.example .env
```

Edit `.env` with your credentials:

```env
# Twilio (https://console.twilio.com)
TWILIO_ACCOUNT_SID=your_account_sid
TWILIO_AUTH_TOKEN=your_auth_token
TWILIO_WHATSAPP_NUMBER=whatsapp:+14155238886

# Supabase (https://supabase.com/dashboard)
SUPABASE_URL=https://your-project.supabase.co
SUPABASE_ANON_KEY=your_anon_key
SUPABASE_SERVICE_ROLE_KEY=your_service_role_key

# Ollama
OLLAMA_BASE_URL=http://localhost:11434
OLLAMA_MODEL=llama3
```

### 3. Setup Database

Run the migration SQL in your Supabase SQL Editor:

```bash
npm run db:migrate
```

Or copy the contents of `src/database/migration.sql` directly into Supabase.

### 4. Start Ollama

```bash
# Pull a model if you haven't already
ollama pull llama3

# Start Ollama server
ollama serve
```

### 5. Start the Server

```bash
# Development (with hot reload)
npm run dev

# Production
npm run build
npm start
```

### 6. Expose Webhook (for local development)

```bash
# Using ngrok
npx ngrok http 3000
```

Copy the ngrok URL (e.g., `https://abc123.ngrok.io`)

### 7. Configure Twilio Webhook

1. Go to [Twilio Console](https://console.twilio.com)
2. Navigate to **Messaging** → **Try it out** → **Send a WhatsApp message**
3. Set the webhook URL to: `https://your-ngrok-url.ngrok.io/webhook/whatsapp`
4. Set status callback to: `https://your-ngrok-url.ngrok.io/webhook/status`

## 📚 API Endpoints

### Health Checks

| Endpoint | Method | Description |
|----------|--------|-------------|
| `/health` | GET | Basic health check |
| `/health/detailed` | GET | Detailed service status |
| `/ready` | GET | Readiness probe (K8s) |

### Webhooks (Twilio)

| Endpoint | Method | Description |
|----------|--------|-------------|
| `/webhook/whatsapp` | POST | Incoming WhatsApp messages |
| `/webhook/status` | POST | Message status callbacks |

### Chat API (Admin/Testing)

| Endpoint | Method | Description |
|----------|--------|-------------|
| `/api/chat/send` | POST | Send test message |
| `/api/chat/:phone/history` | GET | Get conversation history |
| `/api/chat/:phone/info` | GET | Get conversation info |
| `/api/chat/:phone` | DELETE | Clear conversation |

## 💬 User Commands

Users can send these commands in WhatsApp:

- `/clear` - Clear conversation history
- `/help` - Show available commands
- `/info` - Show conversation info

## ⚙️ Configuration

### Environment Variables

| Variable | Default | Description |
|----------|---------|-------------|
| `PORT` | 3000 | Server port |
| `NODE_ENV` | development | Environment mode |
| `OLLAMA_MODEL` | llama3 | Ollama model to use |
| `OLLAMA_TIMEOUT` | 120000 | AI request timeout (ms) |
| `MAX_CONTEXT_MESSAGES` | 15 | Messages to include in context |
| `SYSTEM_PROMPT` | (see .env.example) | AI system prompt |
| `RATE_LIMIT_WINDOW_MS` | 60000 | Rate limit window |
| `RATE_LIMIT_MAX_REQUESTS` | 20 | Max requests per window |
| `VALIDATE_TWILIO_SIGNATURE` | true | Validate webhook signatures |

### Changing the AI Model

Edit `.env`:

```env
OLLAMA_MODEL=mistral
# or
OLLAMA_MODEL=codellama
# or
OLLAMA_MODEL=llama3:70b
```

Available models: https://ollama.ai/library

## 🔒 Security Features

Based on the Security Blueprint:

- ✅ **Rate Limiting** - Per-IP and per-route limits
- ✅ **Webhook Validation** - Twilio signature verification
- ✅ **Input Validation** - Zod schema validation
- ✅ **Security Headers** - Helmet middleware
- ✅ **Structured Logging** - No PII/secrets in logs
- ✅ **Error Handling** - No stack traces to clients

## 📁 Project Structure

```
src/
├── config/           # Configuration & logger
├── controllers/      # Request handlers
├── database/         # Migration scripts
├── middleware/       # Express middleware
├── routes/           # API routes
├── services/         # Business logic
│   ├── chat.service.ts      # Main orchestrator
│   ├── ollama.service.ts    # AI integration
│   ├── supabase.service.ts  # Database operations
│   └── twilio.service.ts    # WhatsApp messaging
├── types/            # TypeScript types
└── index.ts          # Entry point
```

## 🔮 Future Enhancements (n8n Ready)

The architecture is designed for easy n8n integration:

```typescript
// Add webhook call in chat.service.ts
await fetch('http://n8n:5678/webhook/whatsapp-message', {
  method: 'POST',
  body: JSON.stringify({ phoneNumber, message, response }),
});
```

This enables:
- CRM integrations
- Appointment scheduling
- Email notifications
- Multi-step business workflows

## 🐛 Troubleshooting

### Ollama not connecting

```bash
# Check if Ollama is running
curl http://localhost:11434/api/tags

# Start Ollama
ollama serve
```

### Twilio webhook not working

1. Check ngrok is running and URL is correct
2. Verify Twilio webhook configuration
3. Check logs for signature validation errors
4. Set `VALIDATE_TWILIO_SIGNATURE=false` for testing

### Database errors

1. Run migration SQL in Supabase SQL Editor
2. Verify `SUPABASE_SERVICE_ROLE_KEY` is correct
3. Check Row Level Security policies if enabled

## 📄 License

MIT
