// ===========================================
// OAuth Controller - Handles OAuth Callbacks
// ===========================================

import { Request, Response } from 'express';
import { googleCalendarService } from '../services/googleCalendar.service.js';
import { twilioService } from '../services/twilio.service.js';
import { logger } from '../config/logger.js';

/**
 * Handle Google OAuth callback
 */
export async function handleGoogleCallback(
  req: Request,
  res: Response
): Promise<void> {
  try {
    const { code, state, error } = req.query;
    
    // Handle OAuth errors
    if (error) {
      logger.warn('OAuth error', { error });
      res.status(400).send(`
        <html>
          <head><title>Authorization Failed</title></head>
          <body style="font-family: sans-serif; text-align: center; padding: 50px;">
            <h1>❌ Authorization Failed</h1>
            <p>Error: ${error}</p>
            <p>Please try again from WhatsApp by sending /calendar</p>
          </body>
        </html>
      `);
      return;
    }
    
    if (!code || !state) {
      res.status(400).send('Missing authorization code or state');
      return;
    }
    
    // Exchange code for tokens
    const result = await googleCalendarService.handleCallback(
      code as string,
      state as string
    );
    
    // Send confirmation to WhatsApp
    if (result.success && result.phoneNumber) {
      await twilioService.sendMessage({
        to: `whatsapp:${result.phoneNumber}`,
        body: `✅ *Google Calendar Connected!*\n\nYour calendar is now linked. Try saying:\n• "What's on my calendar today?"\n• "Schedule a meeting tomorrow at 2pm"\n• "Am I free on Friday afternoon?"`,
      });
    }
    
    // Show success page
    res.status(200).send(`
      <html>
        <head>
          <title>Calendar Connected!</title>
          <style>
            body {
              font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
              text-align: center;
              padding: 50px;
              background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
              min-height: 100vh;
              margin: 0;
              display: flex;
              align-items: center;
              justify-content: center;
            }
            .card {
              background: white;
              border-radius: 20px;
              padding: 40px;
              box-shadow: 0 20px 60px rgba(0,0,0,0.3);
              max-width: 400px;
            }
            h1 { color: #333; margin-bottom: 20px; }
            p { color: #666; line-height: 1.6; }
            .emoji { font-size: 60px; margin-bottom: 20px; }
            .close-hint { margin-top: 20px; font-size: 14px; color: #999; }
          </style>
        </head>
        <body>
          <div class="card">
            <div class="emoji">🎉</div>
            <h1>Calendar Connected!</h1>
            <p>Your Google Calendar has been successfully linked to WhatsApp.</p>
            <p>You can now manage your calendar by chatting with the bot!</p>
            <p class="close-hint">You can close this window and return to WhatsApp.</p>
          </div>
        </body>
      </html>
    `);
  } catch (error) {
    logger.error('OAuth callback error', { error });
    res.status(500).send(`
      <html>
        <head><title>Error</title></head>
        <body style="font-family: sans-serif; text-align: center; padding: 50px;">
          <h1>❌ Something went wrong</h1>
          <p>Please try again from WhatsApp by sending /calendar</p>
        </body>
      </html>
    `);
  }
}

/**
 * Check calendar connection status
 */
export async function checkCalendarStatus(
  req: Request,
  res: Response
): Promise<void> {
  try {
    const { phoneNumber } = req.params;
    
    if (!phoneNumber) {
      res.status(400).json({ error: 'Phone number required' });
      return;
    }
    
    const isConnected = await googleCalendarService.isConnected(phoneNumber);
    
    res.status(200).json({
      phoneNumber,
      calendarConnected: isConnected,
      provider: isConnected ? 'google' : null,
    });
  } catch (error) {
    logger.error('Error checking calendar status', { error });
    res.status(500).json({ error: 'Failed to check calendar status' });
  }
}

/**
 * Disconnect calendar
 */
export async function disconnectCalendar(
  req: Request,
  res: Response
): Promise<void> {
  try {
    const { phoneNumber } = req.params;
    
    if (!phoneNumber) {
      res.status(400).json({ error: 'Phone number required' });
      return;
    }
    
    await googleCalendarService.disconnect(phoneNumber);
    
    res.status(200).json({
      success: true,
      message: 'Calendar disconnected',
    });
  } catch (error) {
    logger.error('Error disconnecting calendar', { error });
    res.status(500).json({ error: 'Failed to disconnect calendar' });
  }
}
