// ===========================================
// Calendar Types
// ===========================================

export interface CalendarEvent {
  id: string;
  summary: string;
  description?: string;
  location?: string;
  start: {
    dateTime?: string;
    date?: string;
    timeZone?: string;
  };
  end: {
    dateTime?: string;
    date?: string;
    timeZone?: string;
  };
  attendees?: Array<{
    email: string;
    displayName?: string;
    responseStatus?: 'needsAction' | 'declined' | 'tentative' | 'accepted';
  }>;
  htmlLink?: string;
  status?: 'confirmed' | 'tentative' | 'cancelled';
}

export interface CreateEventParams {
  summary: string;
  description?: string;
  location?: string;
  startDateTime: string; // ISO format
  endDateTime: string;   // ISO format
  attendeeEmails?: string[];
  timeZone?: string;
}

export interface UpdateEventParams {
  eventId: string;
  summary?: string;
  description?: string;
  location?: string;
  startDateTime?: string;
  endDateTime?: string;
}

export interface CalendarFreeBusy {
  start: string;
  end: string;
  busy: Array<{
    start: string;
    end: string;
  }>;
}

export interface UserCalendarAuth {
  phone_number: string;
  provider: 'google' | 'microsoft';
  access_token: string;
  refresh_token: string;
  expires_at: string;
  calendar_id?: string;
  created_at: string;
  updated_at: string;
}

// Tool/Function calling types for AI
export interface AgentTool {
  name: string;
  description: string;
  parameters: {
    type: 'object';
    properties: Record<string, {
      type: string;
      description: string;
      enum?: string[];
    }>;
    required: string[];
  };
}

export interface ToolCall {
  name: string;
  arguments: Record<string, unknown>;
}

export interface ToolResult {
  success: boolean;
  data?: unknown;
  error?: string;
}
