export type AttendanceStatus = 'present' | 'excused' | 'absent';

export interface Participant {
  name: string;
  email: string;
  whatsapp?: string;
  role?: string;
  attendanceStatus?: AttendanceStatus;
  checkedInAt?: string;
  signatureDataUrl?: string;
}

export interface ActionItem {
  id: string;
  task: string;
  owner: string;
  dueDate: string;
  completed: boolean;
}

export type MeetingStatus =
  | 'completed'
  | 'offline_queued'
  | 'transcribing'
  | 'summarizing'
  | 'draft'
  | 'error';

export type ReminderTone = 'gentle' | 'chime' | 'silent';

export interface ReminderRule {
  id: string;
  minutesBefore: number;
  tone: ReminderTone;
  vibrate: boolean;
  customMessage?: string;
  firedAt?: string;
}

export interface AttendanceSessionInfo {
  sessionId: string;
  hostToken: string;
  pinRequired: boolean;
  pinCode?: string;
  active: boolean;
  createdAt: string;
}

export interface MeetingRecord {
  id: string;
  title: string;
  dateISO: string;
  durationSeconds: number;
  participants: Participant[];
  calendarEventId?: string;
  calendarLocation?: string;
  transcript: string;
  executiveSummary: string;
  keyPoints: string[];
  decisions: string[];
  actionItems: ActionItem[];
  topics: string[];
  manualNotes: string;
  status: MeetingStatus;
  errorMessage?: string;
  audioMimeType?: string;
  hasAudio: boolean;
  reminders: ReminderRule[];
  attendanceSession?: AttendanceSessionInfo;
  sharedAt?: string;
  sharedRecipients?: string[];
  whatsappSentAt?: string;
  whatsappRecipients?: string[];
  createdAt: string;
  updatedAt: string;
}

export interface CalendarEventItem {
  id: string;
  summary: string;
  description?: string;
  location?: string;
  startISO: string;
  endISO: string;
  hangoutLink?: string;
  attendees: Array<{
    displayName?: string;
    email: string;
    responseStatus?: string;
  }>;
  reminders: ReminderRule[];
}

export interface NotificationPreferences {
  enabled: boolean;
  defaultMinutesBefore: number[];
  defaultTone: ReminderTone;
  vibrate: boolean;
  customPrefix: string;
}

export interface VaultMeta {
  id: 'config';
  enabled: boolean;
  salt: string;
  checkIv: string;
  checkCipher: string;
  fingerprint: string;
  updatedAt: string;
}

export type ActiveTab =
  | 'meetings'
  | 'recorder'
  | 'calendar'
  | 'notifications'
  | 'vault';
