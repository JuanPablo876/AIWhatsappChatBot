// ===========================================
// Google Calendar Service
// ===========================================

import { google, calendar_v3 } from 'googleapis';
import { OAuth2Client } from 'google-auth-library';
import { config } from '../config/index.js';
import { logger, sanitizePhoneForLog } from '../config/logger.js';
import { supabaseService } from './supabase.service.js';
import type {
  CalendarEvent,
  CreateEventParams,
  UpdateEventParams,
  CalendarFreeBusy,
  UserCalendarAuth,
} from '../types/calendar.types.js';

class GoogleCalendarService {
  private oauth2Client: OAuth2Client;
  
  constructor() {
    this.oauth2Client = new google.auth.OAuth2(
      config.google?.clientId || process.env.GOOGLE_CLIENT_ID,
      config.google?.clientSecret || process.env.GOOGLE_CLIENT_SECRET,
      config.google?.redirectUri || process.env.GOOGLE_REDIRECT_URI
    );
    
    logger.info('Google Calendar service initialized');
  }
  
  // ===========================================
  // OAuth Flow
  // ===========================================
  
  /**
   * Generate OAuth URL for user authorization
   */
  getAuthUrl(phoneNumber: string): string {
    const scopes = [
      'https://www.googleapis.com/auth/calendar.readonly',
      'https://www.googleapis.com/auth/calendar.events',
    ];
    
    // Encode phone number in state for callback
    const state = Buffer.from(JSON.stringify({ phoneNumber })).toString('base64');
    
    const url = this.oauth2Client.generateAuthUrl({
      access_type: 'offline',
      scope: scopes,
      state,
      prompt: 'consent', // Force consent to get refresh token
    });
    
    logger.debug('Generated OAuth URL', { phone: sanitizePhoneForLog(phoneNumber) });
    
    return url;
  }
  
  /**
   * Exchange authorization code for tokens
   */
  async handleCallback(code: string, state: string): Promise<{ phoneNumber: string; success: boolean }> {
    try {
      // Decode state to get phone number
      const { phoneNumber } = JSON.parse(Buffer.from(state, 'base64').toString());
      
      // Exchange code for tokens
      const { tokens } = await this.oauth2Client.getToken(code);
      
      if (!tokens.access_token || !tokens.refresh_token) {
        throw new Error('Missing tokens in OAuth response');
      }
      
      // Calculate expiry time
      const expiresAt = new Date(Date.now() + (tokens.expiry_date || 3600000)).toISOString();
      
      // Store tokens in database
      await this.saveUserAuth(phoneNumber, {
        phone_number: phoneNumber,
        provider: 'google',
        access_token: tokens.access_token,
        refresh_token: tokens.refresh_token,
        expires_at: expiresAt,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      });
      
      logger.info('OAuth callback successful', { phone: sanitizePhoneForLog(phoneNumber) });
      
      return { phoneNumber, success: true };
    } catch (error) {
      logger.error('OAuth callback failed', { error });
      throw error;
    }
  }
  
  /**
   * Get authenticated client for a user
   */
  private async getAuthenticatedClient(phoneNumber: string): Promise<OAuth2Client | null> {
    const auth = await this.getUserAuth(phoneNumber);
    
    if (!auth) {
      return null;
    }
    
    const client = new google.auth.OAuth2(
      config.google?.clientId || process.env.GOOGLE_CLIENT_ID,
      config.google?.clientSecret || process.env.GOOGLE_CLIENT_SECRET,
      config.google?.redirectUri || process.env.GOOGLE_REDIRECT_URI
    );
    
    client.setCredentials({
      access_token: auth.access_token,
      refresh_token: auth.refresh_token,
    });
    
    // Check if token needs refresh
    const expiresAt = new Date(auth.expires_at);
    if (expiresAt <= new Date()) {
      try {
        const { credentials } = await client.refreshAccessToken();
        
        // Update stored tokens
        await this.updateUserAuth(phoneNumber, {
          access_token: credentials.access_token!,
          expires_at: new Date(credentials.expiry_date || Date.now() + 3600000).toISOString(),
        });
        
        client.setCredentials(credentials);
        logger.debug('Refreshed access token', { phone: sanitizePhoneForLog(phoneNumber) });
      } catch (error) {
        logger.error('Failed to refresh token', { phone: sanitizePhoneForLog(phoneNumber), error });
        return null;
      }
    }
    
    return client;
  }
  
  // ===========================================
  // Calendar Operations
  // ===========================================
  
  /**
   * Check if user has connected their calendar
   */
  async isConnected(phoneNumber: string): Promise<boolean> {
    const auth = await this.getUserAuth(phoneNumber);
    return !!auth;
  }
  
  /**
   * Get today's events
   */
  async getTodayEvents(phoneNumber: string): Promise<CalendarEvent[]> {
    const now = new Date();
    const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const endOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59);
    
    return this.getEvents(phoneNumber, startOfDay.toISOString(), endOfDay.toISOString());
  }
  
  /**
   * Get events for a date range
   */
  async getEvents(
    phoneNumber: string,
    timeMin: string,
    timeMax: string,
    maxResults: number = 10
  ): Promise<CalendarEvent[]> {
    const client = await this.getAuthenticatedClient(phoneNumber);
    
    if (!client) {
      throw new Error('Calendar not connected. Please connect your Google Calendar first.');
    }
    
    const calendar = google.calendar({ version: 'v3', auth: client });
    
    try {
      const response = await calendar.events.list({
        calendarId: 'primary',
        timeMin,
        timeMax,
        maxResults,
        singleEvents: true,
        orderBy: 'startTime',
      });
      
      const events = response.data.items || [];
      
      logger.debug('Retrieved calendar events', {
        phone: sanitizePhoneForLog(phoneNumber),
        count: events.length,
      });
      
      return events.map(this.mapGoogleEvent);
    } catch (error) {
      logger.error('Failed to get calendar events', { error });
      throw new Error('Failed to retrieve calendar events');
    }
  }
  
  /**
   * Create a new event
   */
  async createEvent(phoneNumber: string, params: CreateEventParams): Promise<CalendarEvent> {
    const client = await this.getAuthenticatedClient(phoneNumber);
    
    if (!client) {
      throw new Error('Calendar not connected. Please connect your Google Calendar first.');
    }
    
    const calendar = google.calendar({ version: 'v3', auth: client });
    
    const event: calendar_v3.Schema$Event = {
      summary: params.summary,
      description: params.description,
      location: params.location,
      start: {
        dateTime: params.startDateTime,
        timeZone: params.timeZone || 'America/New_York',
      },
      end: {
        dateTime: params.endDateTime,
        timeZone: params.timeZone || 'America/New_York',
      },
      attendees: params.attendeeEmails?.map(email => ({ email })),
    };
    
    try {
      const response = await calendar.events.insert({
        calendarId: 'primary',
        requestBody: event,
        sendUpdates: params.attendeeEmails?.length ? 'all' : 'none',
      });
      
      logger.info('Created calendar event', {
        phone: sanitizePhoneForLog(phoneNumber),
        eventId: response.data.id,
        summary: params.summary,
      });
      
      return this.mapGoogleEvent(response.data);
    } catch (error) {
      logger.error('Failed to create event', { error });
      throw new Error('Failed to create calendar event');
    }
  }
  
  /**
   * Update an existing event
   */
  async updateEvent(phoneNumber: string, params: UpdateEventParams): Promise<CalendarEvent> {
    const client = await this.getAuthenticatedClient(phoneNumber);
    
    if (!client) {
      throw new Error('Calendar not connected');
    }
    
    const calendar = google.calendar({ version: 'v3', auth: client });
    
    // Get existing event first
    const existing = await calendar.events.get({
      calendarId: 'primary',
      eventId: params.eventId,
    });
    
    const updatedEvent: calendar_v3.Schema$Event = {
      ...existing.data,
      summary: params.summary || existing.data.summary,
      description: params.description || existing.data.description,
      location: params.location || existing.data.location,
    };
    
    if (params.startDateTime) {
      updatedEvent.start = {
        dateTime: params.startDateTime,
        timeZone: existing.data.start?.timeZone,
      };
    }
    
    if (params.endDateTime) {
      updatedEvent.end = {
        dateTime: params.endDateTime,
        timeZone: existing.data.end?.timeZone,
      };
    }
    
    try {
      const response = await calendar.events.update({
        calendarId: 'primary',
        eventId: params.eventId,
        requestBody: updatedEvent,
      });
      
      logger.info('Updated calendar event', {
        phone: sanitizePhoneForLog(phoneNumber),
        eventId: params.eventId,
      });
      
      return this.mapGoogleEvent(response.data);
    } catch (error) {
      logger.error('Failed to update event', { error });
      throw new Error('Failed to update calendar event');
    }
  }
  
  /**
   * Delete an event
   */
  async deleteEvent(phoneNumber: string, eventId: string): Promise<void> {
    const client = await this.getAuthenticatedClient(phoneNumber);
    
    if (!client) {
      throw new Error('Calendar not connected');
    }
    
    const calendar = google.calendar({ version: 'v3', auth: client });
    
    try {
      await calendar.events.delete({
        calendarId: 'primary',
        eventId,
      });
      
      logger.info('Deleted calendar event', {
        phone: sanitizePhoneForLog(phoneNumber),
        eventId,
      });
    } catch (error) {
      logger.error('Failed to delete event', { error });
      throw new Error('Failed to delete calendar event');
    }
  }
  
  /**
   * Check free/busy status
   */
  async getFreeBusy(
    phoneNumber: string,
    timeMin: string,
    timeMax: string
  ): Promise<CalendarFreeBusy> {
    const client = await this.getAuthenticatedClient(phoneNumber);
    
    if (!client) {
      throw new Error('Calendar not connected');
    }
    
    const calendar = google.calendar({ version: 'v3', auth: client });
    
    try {
      const response = await calendar.freebusy.query({
        requestBody: {
          timeMin,
          timeMax,
          items: [{ id: 'primary' }],
        },
      });
      
      const busy = response.data.calendars?.primary?.busy || [];
      
      return {
        start: timeMin,
        end: timeMax,
        busy: busy.map(b => ({
          start: b.start || '',
          end: b.end || '',
        })),
      };
    } catch (error) {
      logger.error('Failed to get free/busy', { error });
      throw new Error('Failed to check availability');
    }
  }
  
  /**
   * Find next available slot
   */
  async findNextAvailableSlot(
    phoneNumber: string,
    durationMinutes: number = 60,
    startFrom?: string
  ): Promise<{ start: string; end: string } | null> {
    const start = startFrom ? new Date(startFrom) : new Date();
    const end = new Date(start.getTime() + 7 * 24 * 60 * 60 * 1000); // Search next 7 days
    
    const freeBusy = await this.getFreeBusy(
      phoneNumber,
      start.toISOString(),
      end.toISOString()
    );
    
    // Simple slot finding - check every 30 minutes
    const slotDuration = durationMinutes * 60 * 1000;
    let current = new Date(start);
    
    // Round to next 30 minutes
    current.setMinutes(Math.ceil(current.getMinutes() / 30) * 30, 0, 0);
    
    while (current < end) {
      const slotEnd = new Date(current.getTime() + slotDuration);
      
      // Check if slot is during business hours (9 AM - 6 PM)
      const hour = current.getHours();
      if (hour >= 9 && hour < 18) {
        // Check if slot conflicts with any busy period
        const hasConflict = freeBusy.busy.some(busy => {
          const busyStart = new Date(busy.start);
          const busyEnd = new Date(busy.end);
          return current < busyEnd && slotEnd > busyStart;
        });
        
        if (!hasConflict) {
          return {
            start: current.toISOString(),
            end: slotEnd.toISOString(),
          };
        }
      }
      
      // Move to next 30-minute slot
      current = new Date(current.getTime() + 30 * 60 * 1000);
    }
    
    return null;
  }
  
  // ===========================================
  // Database Operations for Auth
  // ===========================================
  
  private async getUserAuth(phoneNumber: string): Promise<UserCalendarAuth | null> {
    const client = supabaseService.getClient();
    
    const { data, error } = await client
      .from('user_calendar_auth')
      .select('*')
      .eq('phone_number', phoneNumber)
      .eq('provider', 'google')
      .single();
    
    if (error || !data) {
      return null;
    }
    
    return data as UserCalendarAuth;
  }
  
  private async saveUserAuth(_phoneNumber: string, auth: UserCalendarAuth): Promise<void> {
    const client = supabaseService.getClient();
    
    const { error } = await client
      .from('user_calendar_auth')
      .upsert(auth, { onConflict: 'phone_number,provider' });
    
    if (error) {
      logger.error('Failed to save user auth', { error });
      throw error;
    }
  }
  
  private async updateUserAuth(
    phoneNumber: string,
    updates: Partial<UserCalendarAuth>
  ): Promise<void> {
    const client = supabaseService.getClient();
    
    const { error } = await client
      .from('user_calendar_auth')
      .update({ ...updates, updated_at: new Date().toISOString() })
      .eq('phone_number', phoneNumber)
      .eq('provider', 'google');
    
    if (error) {
      logger.error('Failed to update user auth', { error });
      throw error;
    }
  }
  
  /**
   * Disconnect calendar (revoke access)
   */
  async disconnect(phoneNumber: string): Promise<void> {
    const auth = await this.getUserAuth(phoneNumber);
    
    if (auth) {
      // Revoke token with Google
      try {
        await this.oauth2Client.revokeToken(auth.access_token);
      } catch {
        // Ignore revoke errors
      }
      
      // Delete from database
      const client = supabaseService.getClient();
      await client
        .from('user_calendar_auth')
        .delete()
        .eq('phone_number', phoneNumber)
        .eq('provider', 'google');
      
      logger.info('Disconnected calendar', { phone: sanitizePhoneForLog(phoneNumber) });
    }
  }
  
  // ===========================================
  // Helper Methods
  // ===========================================
  
  private mapGoogleEvent(event: calendar_v3.Schema$Event): CalendarEvent {
    return {
      id: event.id || '',
      summary: event.summary || 'No title',
      description: event.description || undefined,
      location: event.location || undefined,
      start: {
        dateTime: event.start?.dateTime || undefined,
        date: event.start?.date || undefined,
        timeZone: event.start?.timeZone || undefined,
      },
      end: {
        dateTime: event.end?.dateTime || undefined,
        date: event.end?.date || undefined,
        timeZone: event.end?.timeZone || undefined,
      },
      attendees: event.attendees?.map(a => ({
        email: a.email || '',
        displayName: a.displayName || undefined,
        responseStatus: a.responseStatus as any,
      })),
      htmlLink: event.htmlLink || undefined,
      status: event.status as any,
    };
  }
}

// Export singleton instance
export const googleCalendarService = new GoogleCalendarService();
