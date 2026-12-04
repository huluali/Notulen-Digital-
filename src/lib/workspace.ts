import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  User,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';
import type { CalendarEventItem, NotificationPreferences } from '../types/meeting';

export const SCOPES = [
  'https://www.googleapis.com/auth/calendar.events',
  'https://www.googleapis.com/auth/gmail.send',
];

const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
const auth = getAuth(app);

const provider = new GoogleAuthProvider();
SCOPES.forEach((scope) => provider.addScope(scope));
provider.setCustomParameters({ prompt: 'consent select_account' });

let isSigningIn = false;
let cachedAccessToken: string | null = null;

export function initWorkspaceAuth(
  onSignedIn: (user: User, hasToken: boolean) => void,
  onSignedOut: () => void
) {
  return onAuthStateChanged(auth, (user) => {
    if (user) {
      onSignedIn(user, Boolean(cachedAccessToken));
    } else if (!isSigningIn) {
      cachedAccessToken = null;
      onSignedOut();
    }
  });
}

export async function signInWithGoogleWorkspace(): Promise<{
  user: User;
  accessToken: string;
}> {
  try {
    isSigningIn = true;
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('Token akses Google Workspace tidak diterima. Silakan coba masuk ulang.');
    }
    cachedAccessToken = credential.accessToken;
    return { user: result.user, accessToken: cachedAccessToken };
  } finally {
    isSigningIn = false;
  }
}

export function getWorkspaceAccessToken(): string | null {
  return cachedAccessToken;
}

export async function signOutWorkspace(): Promise<void> {
  cachedAccessToken = null;
  await auth.signOut();
}

interface GoogleCalendarApiEvent {
  id: string;
  summary?: string;
  description?: string;
  location?: string;
  hangoutLink?: string;
  start?: { dateTime?: string; date?: string };
  end?: { dateTime?: string; date?: string };
  attendees?: Array<{
    displayName?: string;
    email?: string;
    responseStatus?: string;
  }>;
}

export async function fetchGoogleCalendarEvents(
  accessToken: string,
  prefs: NotificationPreferences
): Promise<CalendarEventItem[]> {
  const now = new Date();
  const timeMin = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000).toISOString();
  const timeMax = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000).toISOString();

  const url = new URL('https://www.googleapis.com/calendar/v3/calendars/primary/events');
  url.searchParams.set('timeMin', timeMin);
  url.searchParams.set('timeMax', timeMax);
  url.searchParams.set('singleEvents', 'true');
  url.searchParams.set('orderBy', 'startTime');
  url.searchParams.set('maxResults', '30');

  const res = await fetch(url.toString(), {
    headers: { Authorization: `Bearer ${accessToken}` },
  });

  if (res.status === 401) {
    cachedAccessToken = null;
    throw new Error('Sesi Google Workspace telah berakhir. Silakan hubungkan kembali akun Google Anda.');
  }
  if (!res.ok) {
    const errBody = await res.json().catch(() => ({}));
    throw new Error(errBody?.error?.message || 'Gagal menyinkronkan jadwal Google Calendar.');
  }

  const data = (await res.json()) as { items?: GoogleCalendarApiEvent[] };
  const items = data.items ?? [];

  return items
    .filter((ev) => Boolean(ev.start?.dateTime || ev.start?.date))
    .map((ev) => {
      const startISO = ev.start?.dateTime || `${ev.start?.date}T09:00:00`;
      const endISO = ev.end?.dateTime || `${ev.end?.date}T10:00:00`;
      return {
        id: ev.id,
        summary: ev.summary || '(Tanpa Judul)',
        description: ev.description,
        location: ev.location || ev.hangoutLink,
        startISO,
        endISO,
        hangoutLink: ev.hangoutLink,
        attendees: (ev.attendees ?? [])
          .filter((a): a is { displayName?: string; email: string; responseStatus?: string } => Boolean(a.email))
          .map((a) => ({
            displayName: a.displayName,
            email: a.email,
            responseStatus: a.responseStatus,
          })),
        reminders: prefs.defaultMinutesBefore.map((mins, idx) => ({
          id: `cal-rem-${ev.id}-${idx}`,
          minutesBefore: mins,
          tone: prefs.defaultTone,
          vibrate: prefs.vibrate,
        })),
      };
    });
}

export async function createGoogleCalendarEvent(
  accessToken: string,
  input: {
    summary: string;
    description: string;
    startISO: string;
    endISO: string;
    attendeeEmails: string[];
  }
): Promise<CalendarEventItem> {
  const res = await fetch(
    'https://www.googleapis.com/calendar/v3/calendars/primary/events',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        summary: input.summary,
        description: input.description,
        start: { dateTime: new Date(input.startISO).toISOString() },
        end: { dateTime: new Date(input.endISO).toISOString() },
        attendees: input.attendeeEmails
          .filter((e) => e.includes('@'))
          .map((email) => ({ email })),
      }),
    }
  );

  if (res.status === 401) {
    cachedAccessToken = null;
    throw new Error('Sesi Google Workspace berakhir. Silakan hubungkan kembali akun Google Anda.');
  }
  if (!res.ok) {
    const errBody = await res.json().catch(() => ({}));
    throw new Error(errBody?.error?.message || 'Gagal membuat jadwal di Google Calendar.');
  }

  const created = (await res.json()) as GoogleCalendarApiEvent;
  return {
    id: created.id,
    summary: created.summary || input.summary,
    description: created.description,
    location: created.location,
    startISO: created.start?.dateTime || input.startISO,
    endISO: created.end?.dateTime || input.endISO,
    attendees: (created.attendees ?? []).map((a) => ({
      displayName: a.displayName,
      email: a.email || '',
      responseStatus: a.responseStatus,
    })),
    reminders: [],
  };
}

function encodeBase64Url(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function encodeRfc2047Subject(subject: string): string {
  const bytes = new TextEncoder().encode(subject);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return `=?UTF-8?B?${btoa(binary)}?=`;
}

export async function sendGmailSummary(
  accessToken: string,
  payload: {
    recipients: string[];
    subject: string;
    plainTextBody: string;
  }
): Promise<{ messageId: string }> {
  const validRecipients = payload.recipients
    .map((r) => r.trim())
    .filter((r) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(r));

  if (validRecipients.length === 0) {
    throw new Error('Minimal satu alamat email peserta yang valid diperlukan.');
  }

  const mimeLines = [
    `To: ${validRecipients.join(', ')}`,
    `Subject: ${encodeRfc2047Subject(payload.subject)}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset="UTF-8"',
    'Content-Transfer-Encoding: base64',
    '',
    btoa(
      Array.from(new TextEncoder().encode(payload.plainTextBody))
        .map((b) => String.fromCharCode(b))
        .join('')
    ),
  ];

  const raw = encodeBase64Url(mimeLines.join('\r\n'));

  const res = await fetch(
    'https://gmail.googleapis.com/gmail/v1/users/me/messages/send',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ raw }),
    }
  );

  if (res.status === 401) {
    cachedAccessToken = null;
    throw new Error('Sesi Google Workspace berakhir. Silakan hubungkan kembali akun Google Anda.');
  }
  if (!res.ok) {
    const errBody = await res.json().catch(() => ({}));
    throw new Error(errBody?.error?.message || 'Gagal mengirim email melalui Gmail.');
  }

  const data = (await res.json()) as { id?: string };
  return { messageId: data.id || 'sent' };
}
