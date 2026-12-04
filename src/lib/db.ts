import {
  decryptBinary,
  decryptJSON,
  encryptBinary,
  encryptJSON,
} from './crypto';
import type {
  CalendarEventItem,
  MeetingRecord,
  NotificationPreferences,
  VaultMeta,
} from '../types/meeting';

const DB_NAME = 'notula_vault_db';
const DB_VERSION = 1;

const STORES = {
  VAULT: 'vault_meta',
  MEETINGS: 'meetings',
  AUDIO: 'audio_blobs',
  CALENDAR: 'calendar_cache',
  SETTINGS: 'settings',
} as const;

export interface StoredMeetingRow {
  id: string;
  encrypted: boolean;
  iv?: string;
  ciphertext?: string;
  plain?: MeetingRecord;
  updatedAt: string;
}

export interface StoredAudioRow {
  id: string;
  encrypted: boolean;
  iv?: string;
  mimeType: string;
  data: ArrayBuffer;
}

function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORES.VAULT)) {
        db.createObjectStore(STORES.VAULT, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORES.MEETINGS)) {
        db.createObjectStore(STORES.MEETINGS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORES.AUDIO)) {
        db.createObjectStore(STORES.AUDIO, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORES.CALENDAR)) {
        db.createObjectStore(STORES.CALENDAR, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORES.SETTINGS)) {
        db.createObjectStore(STORES.SETTINGS, { keyPath: 'id' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function getRecord<T>(storeName: string, key: string): Promise<T | null> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const req = tx.objectStore(storeName).get(key);
    req.onsuccess = () => resolve((req.result as T) ?? null);
    req.onerror = () => reject(req.error);
  });
}

async function putRecord<T>(storeName: string, value: T): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).put(value);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function deleteRecord(storeName: string, key: string): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).delete(key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function getAllRecords<T>(storeName: string): Promise<T[]> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const req = tx.objectStore(storeName).getAll();
    req.onsuccess = () => resolve((req.result as T[]) ?? []);
    req.onerror = () => reject(req.error);
  });
}

export async function getVaultMeta(): Promise<VaultMeta | null> {
  return getRecord<VaultMeta>(STORES.VAULT, 'config');
}

export async function saveVaultMeta(meta: VaultMeta): Promise<void> {
  await putRecord(STORES.VAULT, meta);
}

export async function clearVaultMeta(): Promise<void> {
  await deleteRecord(STORES.VAULT, 'config');
}

export async function saveMeetingToDB(
  meeting: MeetingRecord,
  cryptoKey: CryptoKey | null
): Promise<void> {
  if (cryptoKey) {
    const { iv, ciphertext } = await encryptJSON(cryptoKey, meeting);
    const row: StoredMeetingRow = {
      id: meeting.id,
      encrypted: true,
      iv,
      ciphertext,
      updatedAt: meeting.updatedAt,
    };
    await putRecord(STORES.MEETINGS, row);
  } else {
    const row: StoredMeetingRow = {
      id: meeting.id,
      encrypted: false,
      plain: meeting,
      updatedAt: meeting.updatedAt,
    };
    await putRecord(STORES.MEETINGS, row);
  }
}

export async function getAllMeetingsFromDB(
  cryptoKey: CryptoKey | null
): Promise<{ meetings: MeetingRecord[]; encryptedCount: number; lockedCount: number }> {
  const rows = await getAllRecords<StoredMeetingRow>(STORES.MEETINGS);
  const meetings: MeetingRecord[] = [];
  let encryptedCount = 0;
  let lockedCount = 0;

  for (const row of rows) {
    if (row.encrypted) {
      encryptedCount++;
      if (cryptoKey && row.iv && row.ciphertext) {
        try {
          const decoded = await decryptJSON<MeetingRecord>(
            cryptoKey,
            row.iv,
            row.ciphertext
          );
          meetings.push(decoded);
        } catch {
          lockedCount++;
        }
      } else {
        lockedCount++;
      }
    } else if (row.plain) {
      meetings.push(row.plain);
    }
  }

  meetings.sort(
    (a, b) => new Date(b.dateISO).getTime() - new Date(a.dateISO).getTime()
  );

  return { meetings, encryptedCount, lockedCount };
}

export async function getRawMeetingRows(): Promise<StoredMeetingRow[]> {
  return getAllRecords<StoredMeetingRow>(STORES.MEETINGS);
}

export async function deleteMeetingFromDB(id: string): Promise<void> {
  await deleteRecord(STORES.MEETINGS, id);
  await deleteRecord(STORES.AUDIO, id);
}

export async function saveAudioBlobToDB(
  id: string,
  blob: Blob,
  cryptoKey: CryptoKey | null
): Promise<void> {
  const arrayBuffer = await blob.arrayBuffer();
  const mimeType = blob.type || 'audio/webm';
  if (cryptoKey) {
    const { iv, ciphertext } = await encryptBinary(cryptoKey, arrayBuffer);
    const row: StoredAudioRow = {
      id,
      encrypted: true,
      iv,
      mimeType,
      data: ciphertext,
    };
    await putRecord(STORES.AUDIO, row);
  } else {
    const row: StoredAudioRow = {
      id,
      encrypted: false,
      mimeType,
      data: arrayBuffer,
    };
    await putRecord(STORES.AUDIO, row);
  }
}

export async function getAudioBlobFromDB(
  id: string,
  cryptoKey: CryptoKey | null
): Promise<Blob | null> {
  const row = await getRecord<StoredAudioRow>(STORES.AUDIO, id);
  if (!row) return null;
  if (row.encrypted) {
    if (!cryptoKey || !row.iv) return null;
    const plainBuffer = await decryptBinary(cryptoKey, row.iv, row.data);
    return new Blob([plainBuffer], { type: row.mimeType });
  }
  return new Blob([row.data], { type: row.mimeType });
}

export async function reencryptAllRecords(
  oldKey: CryptoKey | null,
  newKey: CryptoKey | null
): Promise<number> {
  const meetingRows = await getAllRecords<StoredMeetingRow>(STORES.MEETINGS);
  let migrated = 0;

  for (const row of meetingRows) {
    let record: MeetingRecord | null = null;
    if (row.encrypted && oldKey && row.iv && row.ciphertext) {
      record = await decryptJSON<MeetingRecord>(oldKey, row.iv, row.ciphertext);
    } else if (!row.encrypted && row.plain) {
      record = row.plain;
    }
    if (record) {
      await saveMeetingToDB(record, newKey);
      migrated++;
    }
  }

  const audioRows = await getAllRecords<StoredAudioRow>(STORES.AUDIO);
  for (const audioRow of audioRows) {
    let buffer: ArrayBuffer | null = null;
    if (audioRow.encrypted && oldKey && audioRow.iv) {
      buffer = await decryptBinary(oldKey, audioRow.iv, audioRow.data);
    } else if (!audioRow.encrypted) {
      buffer = audioRow.data;
    }
    if (buffer) {
      const blob = new Blob([buffer], { type: audioRow.mimeType });
      await saveAudioBlobToDB(audioRow.id, blob, newKey);
    }
  }

  return migrated;
}

export async function saveCalendarCache(events: CalendarEventItem[]): Promise<void> {
  await putRecord(STORES.CALENDAR, {
    id: 'events',
    events,
    syncedAt: new Date().toISOString(),
  });
}

export async function getCalendarCache(): Promise<{
  events: CalendarEventItem[];
  syncedAt: string | null;
}> {
  const cached = await getRecord<{
    id: string;
    events: CalendarEventItem[];
    syncedAt: string;
  }>(STORES.CALENDAR, 'events');
  return cached
    ? { events: cached.events, syncedAt: cached.syncedAt }
    : { events: [], syncedAt: null };
}

const DEFAULT_PREFS: NotificationPreferences = {
  enabled: true,
  defaultMinutesBefore: [15, 5],
  defaultTone: 'chime',
  vibrate: true,
  customPrefix: 'Pengingat Rapat',
};

export async function getNotificationPreferences(): Promise<NotificationPreferences> {
  const row = await getRecord<{ id: string; value: NotificationPreferences }>(
    STORES.SETTINGS,
    'notifications'
  );
  return row?.value ?? DEFAULT_PREFS;
}

export async function saveNotificationPreferences(
  prefs: NotificationPreferences
): Promise<void> {
  await putRecord(STORES.SETTINGS, { id: 'notifications', value: prefs });
}

export async function getThemePreference(): Promise<'light' | 'dark'> {
  const row = await getRecord<{ id: string; value: 'light' | 'dark' }>(
    STORES.SETTINGS,
    'theme'
  );
  return row?.value ?? 'light';
}

export async function saveThemePreference(theme: 'light' | 'dark'): Promise<void> {
  await putRecord(STORES.SETTINGS, { id: 'theme', value: theme });
}
