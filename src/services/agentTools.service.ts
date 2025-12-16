// ===========================================
// AI Agent Tools Service
// ===========================================
// Defines tools/functions the AI can call

import { googleCalendarService } from './googleCalendar.service.js';
import { logger, sanitizePhoneForLog } from '../config/logger.js';
import type { AgentTool, ToolCall, ToolResult } from '../types/calendar.types.js';

// ===========================================
// Tool Definitions
// ===========================================

export const AGENT_TOOLS: AgentTool[] = [
  {
    name: 'get_calendar_events',
    description: 'Get calendar events for a specific date or date range. Use this when the user asks about their schedule, meetings, or appointments.',
    parameters: {
      type: 'object',
      properties: {
        date: {
          type: 'string',
          description: 'The date to get events for in YYYY-MM-DD format. Use "today" for today\'s date, "tomorrow" for tomorrow.',
        },
        days: {
          type: 'string',
          description: 'Number of days to look ahead (default: 1)',
        },
      },
      required: ['date'],
    },
  },
  {
    name: 'create_calendar_event',
    description: 'Create a new calendar event or meeting. Use this when the user wants to schedule something.',
    parameters: {
      type: 'object',
      properties: {
        title: {
          type: 'string',
          description: 'The title/name of the event',
        },
        date: {
          type: 'string',
          description: 'The date in YYYY-MM-DD format',
        },
        startTime: {
          type: 'string',
          description: 'Start time in HH:MM format (24-hour)',
        },
        endTime: {
          type: 'string',
          description: 'End time in HH:MM format (24-hour). If not provided, defaults to 1 hour after start.',
        },
        description: {
          type: 'string',
          description: 'Optional description for the event',
        },
        location: {
          type: 'string',
          description: 'Optional location for the event',
        },
      },
      required: ['title', 'date', 'startTime'],
    },
  },
  {
    name: 'check_availability',
    description: 'Check if a specific time slot is available. Use when the user asks "am I free?" or "do I have anything at X time?"',
    parameters: {
      type: 'object',
      properties: {
        date: {
          type: 'string',
          description: 'The date to check in YYYY-MM-DD format',
        },
        startTime: {
          type: 'string',
          description: 'Start time to check in HH:MM format',
        },
        endTime: {
          type: 'string',
          description: 'End time to check in HH:MM format',
        },
      },
      required: ['date', 'startTime'],
    },
  },
  {
    name: 'find_free_time',
    description: 'Find the next available time slot for a meeting. Use when the user wants to find a free slot.',
    parameters: {
      type: 'object',
      properties: {
        duration: {
          type: 'string',
          description: 'Duration of the meeting in minutes (default: 60)',
        },
        startFrom: {
          type: 'string',
          description: 'Date to start searching from in YYYY-MM-DD format (default: today)',
        },
      },
      required: [],
    },
  },
  {
    name: 'delete_calendar_event',
    description: 'Delete/cancel a calendar event. Use when the user wants to cancel a meeting.',
    parameters: {
      type: 'object',
      properties: {
        eventTitle: {
          type: 'string',
          description: 'The title of the event to delete (will search for matching event)',
        },
        date: {
          type: 'string',
          description: 'The date of the event in YYYY-MM-DD format',
        },
      },
      required: ['eventTitle', 'date'],
    },
  },
  {
    name: 'connect_calendar',
    description: 'Generate a link for the user to connect their Google Calendar. Use when calendar is not connected or user asks to connect.',
    parameters: {
      type: 'object',
      properties: {},
      required: [],
    },
  },
];

// ===========================================
// Tool Executor
// ===========================================

class AgentToolsService {
  /**
   * Get tool definitions for the AI prompt
   */
  getToolDefinitions(): AgentTool[] {
    return AGENT_TOOLS;
  }
  
  /**
   * Format tools for Ollama system prompt
   */
  getToolsPrompt(): string {
    const toolDescriptions = AGENT_TOOLS.map(tool => {
      const params = Object.entries(tool.parameters.properties)
        .map(([name, prop]) => `  - ${name}: ${prop.description}`)
        .join('\n');
      
      return `**${tool.name}**: ${tool.description}\nParameters:\n${params}`;
    }).join('\n\n');
    
    return `You have access to the following tools to help users with their calendar:

${toolDescriptions}

When you need to use a tool, respond with a JSON block in this exact format:
\`\`\`tool
{"name": "tool_name", "arguments": {"param1": "value1"}}
\`\`\`

After the tool result, continue the conversation naturally. If the calendar is not connected, use the connect_calendar tool first.

For dates, interpret natural language:
- "today" = current date
- "tomorrow" = next day
- "next Monday" = upcoming Monday
- "in 3 days" = 3 days from now

Current date/time for reference: ${new Date().toISOString()}`;
  }
  
  /**
   * Parse tool calls from AI response
   */
  parseToolCalls(response: string): ToolCall[] {
    const toolCalls: ToolCall[] = [];
    
    // Look for ```tool blocks
    const toolBlockRegex = /```tool\s*\n?([\s\S]*?)\n?```/g;
    let match;
    
    while ((match = toolBlockRegex.exec(response)) !== null) {
      try {
        const parsed = JSON.parse(match[1].trim());
        if (parsed.name && typeof parsed.arguments === 'object') {
          toolCalls.push(parsed as ToolCall);
        }
      } catch (error) {
        logger.warn('Failed to parse tool call', { content: match[1] });
      }
    }
    
    // Also look for inline JSON tool calls
    const inlineRegex = /\{"name":\s*"(\w+)",\s*"arguments":\s*(\{[^}]+\})\}/g;
    while ((match = inlineRegex.exec(response)) !== null) {
      try {
        const toolCall = {
          name: match[1],
          arguments: JSON.parse(match[2]),
        };
        // Avoid duplicates
        if (!toolCalls.some(tc => tc.name === toolCall.name)) {
          toolCalls.push(toolCall);
        }
      } catch {
        // Ignore parse errors
      }
    }
    
    return toolCalls;
  }
  
  /**
   * Execute a tool call
   */
  async executeTool(phoneNumber: string, toolCall: ToolCall): Promise<ToolResult> {
    logger.info('Executing tool', {
      phone: sanitizePhoneForLog(phoneNumber),
      tool: toolCall.name,
    });
    
    try {
      switch (toolCall.name) {
        case 'get_calendar_events':
          return await this.executeGetEvents(phoneNumber, toolCall.arguments);
        
        case 'create_calendar_event':
          return await this.executeCreateEvent(phoneNumber, toolCall.arguments);
        
        case 'check_availability':
          return await this.executeCheckAvailability(phoneNumber, toolCall.arguments);
        
        case 'find_free_time':
          return await this.executeFindFreeTime(phoneNumber, toolCall.arguments);
        
        case 'delete_calendar_event':
          return await this.executeDeleteEvent(phoneNumber, toolCall.arguments);
        
        case 'connect_calendar':
          return await this.executeConnectCalendar(phoneNumber);
        
        default:
          return { success: false, error: `Unknown tool: ${toolCall.name}` };
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      logger.error('Tool execution failed', { tool: toolCall.name, error: message });
      return { success: false, error: message };
    }
  }
  
  // ===========================================
  // Tool Implementations
  // ===========================================
  
  private async executeGetEvents(
    phoneNumber: string,
    args: Record<string, unknown>
  ): Promise<ToolResult> {
    // Check if connected
    const connected = await googleCalendarService.isConnected(phoneNumber);
    if (!connected) {
      return {
        success: false,
        error: 'Calendar not connected. Please connect your Google Calendar first.',
      };
    }
    
    const dateStr = String(args.date || 'today');
    const days = parseInt(String(args.days || '1'), 10);
    
    const startDate = this.parseDate(dateStr);
    const endDate = new Date(startDate);
    endDate.setDate(endDate.getDate() + days);
    endDate.setHours(23, 59, 59);
    
    const events = await googleCalendarService.getEvents(
      phoneNumber,
      startDate.toISOString(),
      endDate.toISOString()
    );
    
    if (events.length === 0) {
      return {
        success: true,
        data: { message: 'No events found for this period.', events: [] },
      };
    }
    
    const formattedEvents = events.map(e => ({
      title: e.summary,
      time: this.formatEventTime(e),
      location: e.location || 'No location',
    }));
    
    return {
      success: true,
      data: { events: formattedEvents, count: events.length },
    };
  }
  
  private async executeCreateEvent(
    phoneNumber: string,
    args: Record<string, unknown>
  ): Promise<ToolResult> {
    const connected = await googleCalendarService.isConnected(phoneNumber);
    if (!connected) {
      return {
        success: false,
        error: 'Calendar not connected. Please connect your Google Calendar first.',
      };
    }
    
    const date = this.parseDate(String(args.date));
    const [startHour, startMin] = String(args.startTime).split(':').map(Number);
    
    const startDateTime = new Date(date);
    startDateTime.setHours(startHour, startMin, 0);
    
    let endDateTime: Date;
    if (args.endTime) {
      const [endHour, endMin] = String(args.endTime).split(':').map(Number);
      endDateTime = new Date(date);
      endDateTime.setHours(endHour, endMin, 0);
    } else {
      endDateTime = new Date(startDateTime.getTime() + 60 * 60 * 1000); // 1 hour default
    }
    
    const event = await googleCalendarService.createEvent(phoneNumber, {
      summary: String(args.title),
      description: args.description ? String(args.description) : undefined,
      location: args.location ? String(args.location) : undefined,
      startDateTime: startDateTime.toISOString(),
      endDateTime: endDateTime.toISOString(),
    });
    
    return {
      success: true,
      data: {
        message: `Event "${event.summary}" created successfully!`,
        event: {
          title: event.summary,
          time: this.formatEventTime(event),
          link: event.htmlLink,
        },
      },
    };
  }
  
  private async executeCheckAvailability(
    phoneNumber: string,
    args: Record<string, unknown>
  ): Promise<ToolResult> {
    const connected = await googleCalendarService.isConnected(phoneNumber);
    if (!connected) {
      return {
        success: false,
        error: 'Calendar not connected.',
      };
    }
    
    const date = this.parseDate(String(args.date));
    const [startHour, startMin] = String(args.startTime).split(':').map(Number);
    
    const startDateTime = new Date(date);
    startDateTime.setHours(startHour, startMin, 0);
    
    let endDateTime: Date;
    if (args.endTime) {
      const [endHour, endMin] = String(args.endTime).split(':').map(Number);
      endDateTime = new Date(date);
      endDateTime.setHours(endHour, endMin, 0);
    } else {
      endDateTime = new Date(startDateTime.getTime() + 60 * 60 * 1000);
    }
    
    const freeBusy = await googleCalendarService.getFreeBusy(
      phoneNumber,
      startDateTime.toISOString(),
      endDateTime.toISOString()
    );
    
    const isFree = freeBusy.busy.length === 0;
    
    return {
      success: true,
      data: {
        available: isFree,
        message: isFree
          ? `You are free from ${args.startTime} to ${args.endTime || 'one hour later'}.`
          : `You have conflicts during this time.`,
        conflicts: freeBusy.busy,
      },
    };
  }
  
  private async executeFindFreeTime(
    phoneNumber: string,
    args: Record<string, unknown>
  ): Promise<ToolResult> {
    const connected = await googleCalendarService.isConnected(phoneNumber);
    if (!connected) {
      return {
        success: false,
        error: 'Calendar not connected.',
      };
    }
    
    const duration = parseInt(String(args.duration || '60'), 10);
    const startFrom = args.startFrom ? this.parseDate(String(args.startFrom)).toISOString() : undefined;
    
    const slot = await googleCalendarService.findNextAvailableSlot(
      phoneNumber,
      duration,
      startFrom
    );
    
    if (!slot) {
      return {
        success: true,
        data: { message: 'No available slots found in the next 7 days.' },
      };
    }
    
    const start = new Date(slot.start);
    const end = new Date(slot.end);
    
    return {
      success: true,
      data: {
        message: `Next available ${duration}-minute slot:`,
        slot: {
          date: start.toLocaleDateString(),
          startTime: start.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          endTime: end.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        },
      },
    };
  }
  
  private async executeDeleteEvent(
    phoneNumber: string,
    args: Record<string, unknown>
  ): Promise<ToolResult> {
    const connected = await googleCalendarService.isConnected(phoneNumber);
    if (!connected) {
      return {
        success: false,
        error: 'Calendar not connected.',
      };
    }
    
    const date = this.parseDate(String(args.date));
    const endDate = new Date(date);
    endDate.setHours(23, 59, 59);
    
    // Find the event by title
    const events = await googleCalendarService.getEvents(
      phoneNumber,
      date.toISOString(),
      endDate.toISOString(),
      50
    );
    
    const eventTitle = String(args.eventTitle).toLowerCase();
    const matchingEvent = events.find(e =>
      e.summary.toLowerCase().includes(eventTitle)
    );
    
    if (!matchingEvent) {
      return {
        success: false,
        error: `No event found matching "${args.eventTitle}" on ${date.toLocaleDateString()}`,
      };
    }
    
    await googleCalendarService.deleteEvent(phoneNumber, matchingEvent.id);
    
    return {
      success: true,
      data: {
        message: `Event "${matchingEvent.summary}" has been deleted.`,
      },
    };
  }
  
  private async executeConnectCalendar(phoneNumber: string): Promise<ToolResult> {
    const authUrl = googleCalendarService.getAuthUrl(phoneNumber);
    
    return {
      success: true,
      data: {
        message: 'Please click the link below to connect your Google Calendar:',
        authUrl,
        instructions: 'After authorizing, you\'ll be able to manage your calendar through WhatsApp.',
      },
    };
  }
  
  // ===========================================
  // Helper Methods
  // ===========================================
  
  private parseDate(dateStr: string): Date {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    
    const lower = dateStr.toLowerCase().trim();
    
    if (lower === 'today') {
      return today;
    }
    
    if (lower === 'tomorrow') {
      const tomorrow = new Date(today);
      tomorrow.setDate(tomorrow.getDate() + 1);
      return tomorrow;
    }
    
    // Check for "next X" pattern
    const nextDayMatch = lower.match(/next\s+(monday|tuesday|wednesday|thursday|friday|saturday|sunday)/);
    if (nextDayMatch) {
      const days = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
      const targetDay = days.indexOf(nextDayMatch[1]);
      const currentDay = today.getDay();
      let daysUntil = targetDay - currentDay;
      if (daysUntil <= 0) daysUntil += 7;
      
      const nextDate = new Date(today);
      nextDate.setDate(nextDate.getDate() + daysUntil);
      return nextDate;
    }
    
    // Check for "in X days" pattern
    const inDaysMatch = lower.match(/in\s+(\d+)\s+days?/);
    if (inDaysMatch) {
      const daysAhead = parseInt(inDaysMatch[1], 10);
      const futureDate = new Date(today);
      futureDate.setDate(futureDate.getDate() + daysAhead);
      return futureDate;
    }
    
    // Try to parse as ISO date
    const parsed = new Date(dateStr);
    if (!isNaN(parsed.getTime())) {
      return parsed;
    }
    
    // Default to today
    return today;
  }
  
  private formatEventTime(event: { start: { dateTime?: string; date?: string }; end: { dateTime?: string; date?: string } }): string {
    if (event.start.date) {
      return 'All day';
    }
    
    const start = new Date(event.start.dateTime!);
    const end = new Date(event.end.dateTime!);
    
    const options: Intl.DateTimeFormatOptions = {
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    };
    
    return `${start.toLocaleTimeString([], options)} - ${end.toLocaleTimeString([], options)}`;
  }
}

// Export singleton
export const agentToolsService = new AgentToolsService();
