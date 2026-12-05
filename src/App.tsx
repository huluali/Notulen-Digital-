import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  ArrowLeft,
  Bell,
  Calendar,
  FileText,
  Lock,
  LogOut,
  Menu,
  Mic,
  Moon,
  RefreshCw,
  Search,
  Shield,
  Sun,
  Unlock,
  WifiOff,
  X,
} from 'lucide-react';
import { AttendanceCheckInPage } from './components/AttendanceCheckInPage';
import { AudioRecorderPanel } from './components/AudioRecorderPanel';
import { CalendarSyncView } from './components/CalendarSyncView';
import { GoogleSignInButton } from './components/GoogleSignInButton';
import { MeetingDetailPanel } from './components/MeetingDetailPanel';
import { NotificationCenterView } from './components/NotificationCenterView';
import { PWAInstallButton } from './components/PWAInstallButton';
import { VaultSecurityView } from './components/VaultSecurityView';
import { useOnlineStatus } from './hooks/useOnlineStatus';
import {
  summarizeTranscriptOnServer,
  transcribeAudioOnServer,
} from './lib/aiClient';
import {
  createVaultVerification,
  deriveAesKey,
  generateSalt,
  verifyVaultPassphrase,
} from './lib/crypto';
import {
  clearVaultMeta,
  deleteMeetingFromDB,
  getAllMeetingsFromDB,
  getAudioBlobFromDB,
  getCalendarCache,
  getNotificationPreferences,
  getThemePreference,
  getVaultMeta,
  reencryptAllRecords,
  saveAudioBlobToDB,
  saveCalendarCache,
  saveMeetingToDB,
  saveNotificationPreferences,
  saveThemePreference,
  saveVaultMeta,
} from './lib/db';
import { formatDuration } from './lib/exportDoc';
import { dispatchPushNotification } from './lib/notifications';
import {
  createGoogleCalendarEvent,
  fetchGoogleCalendarEvents,
  getWorkspaceAccessToken,
  initWorkspaceAuth,
  signInWithGoogleWorkspace,
  signOutWorkspace,
} from './lib/workspace';
import type {
  ActiveTab,
  CalendarEventItem,
  MeetingRecord,
  NotificationPreferences,
  Participant,
  VaultMeta,
} from './types/meeting';

export default function App() {
  const isOnline = useOnlineStatus();

  const [checkInSessionId, setCheckInSessionId] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    return new URLSearchParams(window.location.search).get('checkin');
  });

  const [activeTab, setActiveTab] = useState<ActiveTab>('meetings');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [mobileShowDetail, setMobileShowDetail] = useState(false);
  const [theme, setTheme] = useState<'light' | 'dark'>('light');

  const [vaultMeta, setVaultMeta] = useState<VaultMeta | null>(null);
  const [cryptoKey, setCryptoKey] = useState<CryptoKey | null>(null);
  const [encryptedCount, setEncryptedCount] = useState(0);
  const [lockedCount, setLockedCount] = useState(0);
  const [quickUnlockPass, setQuickUnlockPass] = useState('');
  const [quickUnlockError, setQuickUnlockError] = useState<string | null>(null);

  const [meetings, setMeetings] = useState<MeetingRecord[]>([]);
  const [selectedMeetingId, setSelectedMeetingId] = useState<string | null>(null);
  const [filterMode, setFilterMode] = useState<
    'all' | 'completed' | 'offline_queued' | 'calendar'
  >('all');
  const [searchQuery, setSearchQuery] = useState('');
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const [calendarEvents, setCalendarEvents] = useState<CalendarEventItem[]>([]);
  const [calendarSyncedAt, setCalendarSyncedAt] = useState<string | null>(null);
  const [syncingCalendar, setSyncingCalendar] = useState(false);
  const [calendarSyncError, setCalendarSyncError] = useState<string | null>(null);

  const [workspaceUser, setWorkspaceUser] = useState<User | null>(null);
  const [hasWorkspaceToken, setHasWorkspaceToken] = useState(false);

  const [notifPrefs, setNotifPrefs] = useState<NotificationPreferences>({
    enabled: true,
    defaultMinutesBefore: [15, 5],
    defaultTone: 'chime',
    vibrate: true,
    customPrefix: 'Pengingat Rapat',
  });
  const [inAppReminderBanner, setInAppReminderBanner] = useState<{
    title: string;
    body: string;
    event?: CalendarEventItem;
  } | null>(null);

  const [recorderPreset, setRecorderPreset] = useState<{
    title: string;
    dateISO?: string;
    location?: string;
    calendarEventId?: string;
    participants: Participant[];
  }>({ title: '', participants: [] });

  const [syncingQueue, setSyncingQueue] = useState(false);
  const firedReminderIdsRef = useRef<Set<string>>(new Set());

  const loadVaultAndMeetings = useCallback(async (key: CryptoKey | null) => {
    const meta = await getVaultMeta();
    setVaultMeta(meta);
    const res = await getAllMeetingsFromDB(key);
    setMeetings(res.meetings);
    setEncryptedCount(res.encryptedCount);
    setLockedCount(res.lockedCount);
    setSelectedMeetingId((prev) =>
      prev && res.meetings.some((m) => m.id === prev)
        ? prev
        : res.meetings[0]?.id ?? null
    );
  }, []);

  useEffect(() => {
    (async () => {
      const savedTheme = await getThemePreference();
      setTheme(savedTheme);
      document.documentElement.classList.toggle('dark', savedTheme === 'dark');

      const prefs = await getNotificationPreferences();
      setNotifPrefs(prefs);

      const cachedCal = await getCalendarCache();
      setCalendarEvents(cachedCal.events);
      setCalendarSyncedAt(cachedCal.syncedAt);

      await loadVaultAndMeetings(null);
    })();
  }, [loadVaultAndMeetings]);

  useEffect(() => {
    const unsub = initWorkspaceAuth(
      (user, hasToken) => {
        setWorkspaceUser(user);
        setHasWorkspaceToken(hasToken);
      },
      () => {
        setWorkspaceUser(null);
        setHasWorkspaceToken(false);
      }
    );
    return () => unsub();
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setActiveTab('meetings');
        setTimeout(() => searchInputRef.current?.focus(), 40);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const toggleTheme = async () => {
    const next = theme === 'light' ? 'dark' : 'light';
    setTheme(next);
    document.documentElement.classList.toggle('dark', next === 'dark');
    await saveThemePreference(next);
  };

  const handleSignInWorkspace = async () => {
    setCalendarSyncError(null);
    try {
      const { user, accessToken } = await signInWithGoogleWorkspace();
      setWorkspaceUser(user);
      setHasWorkspaceToken(true);
      setSyncingCalendar(true);
      const events = await fetchGoogleCalendarEvents(accessToken, notifPrefs);
      setCalendarEvents(events);
      setCalendarSyncedAt(new Date().toISOString());
      await saveCalendarCache(events);
    } catch (err) {
      setCalendarSyncError(
        err instanceof Error ? err.message : 'Gagal menghubungkan akun Google.'
      );
    } finally {
      setSyncingCalendar(false);
    }
  };

  const handleRefreshCalendar = async () => {
    const token = getWorkspaceAccessToken();
    if (!token) {
      setHasWorkspaceToken(false);
      return;
    }
    setSyncingCalendar(true);
    setCalendarSyncError(null);
    try {
      const events = await fetchGoogleCalendarEvents(token, notifPrefs);
      setCalendarEvents(events);
      setCalendarSyncedAt(new Date().toISOString());
      await saveCalendarCache(events);
    } catch (err) {
      setCalendarSyncError(
        err instanceof Error ? err.message : 'Gagal menyinkronkan jadwal.'
      );
      if (!getWorkspaceAccessToken()) setHasWorkspaceToken(false);
    } finally {
      setSyncingCalendar(false);
    }
  };

  const handleCreateCalendarEvent = async (input: {
    summary: string;
    description: string;
    startISO: string;
    endISO: string;
    attendeeEmails: string[];
  }) => {
    const token = getWorkspaceAccessToken();
    if (!token) {
      throw new Error('Silakan masuk dengan akun Google terlebih dahulu.');
    }
    const created = await createGoogleCalendarEvent(token, input);
    const updated = [...calendarEvents, created].sort(
      (a, b) => new Date(a.startISO).getTime() - new Date(b.startISO).getTime()
    );
    setCalendarEvents(updated);
    await saveCalendarCache(updated);
  };

  const handleEnableVault = async (passphrase: string) => {
    const salt = generateSalt();
    const newKey = await deriveAesKey(passphrase, salt);
    const { checkIv, checkCipher, fingerprint } = await createVaultVerification(
      newKey,
      salt
    );
    await reencryptAllRecords(null, newKey);
    const meta: VaultMeta = {
      id: 'config',
      enabled: true,
      salt,
      checkIv,
      checkCipher,
      fingerprint,
      updatedAt: new Date().toISOString(),
    };
    await saveVaultMeta(meta);
    setCryptoKey(newKey);
    await loadVaultAndMeetings(newKey);
  };

  const handleUnlockVault = async (passphrase: string): Promise<boolean> => {
    if (!vaultMeta) return false;
    const key = await verifyVaultPassphrase(
      passphrase,
      vaultMeta.salt,
      vaultMeta.checkIv,
      vaultMeta.checkCipher
    );
    if (!key) return false;
    setCryptoKey(key);
    await loadVaultAndMeetings(key);
    return true;
  };

  const handleLockVault = () => {
    setCryptoKey(null);
    setMeetings([]);
    setSelectedMeetingId(null);
    setLockedCount(encryptedCount);
  };

  const handleChangePassphrase = async (
    oldPass: string,
    newPass: string
  ): Promise<boolean> => {
    if (!vaultMeta) return false;
    const verifiedOld = await verifyVaultPassphrase(
      oldPass,
      vaultMeta.salt,
      vaultMeta.checkIv,
      vaultMeta.checkCipher
    );
    if (!verifiedOld) return false;

    const newSalt = generateSalt();
    const newKey = await deriveAesKey(newPass, newSalt);
    const { checkIv, checkCipher, fingerprint } = await createVaultVerification(
      newKey,
      newSalt
    );
    await reencryptAllRecords(verifiedOld, newKey);
    const updatedMeta: VaultMeta = {
      id: 'config',
      enabled: true,
      salt: newSalt,
      checkIv,
      checkCipher,
      fingerprint,
      updatedAt: new Date().toISOString(),
    };
    await saveVaultMeta(updatedMeta);
    setCryptoKey(newKey);
    await loadVaultAndMeetings(newKey);
    return true;
  };

  const handleDisableVault = async () => {
    if (cryptoKey) {
      await reencryptAllRecords(cryptoKey, null);
    }
    await clearVaultMeta();
    setCryptoKey(null);
    await loadVaultAndMeetings(null);
  };

  const isVaultLocked = Boolean(vaultMeta?.enabled && !cryptoKey);

  const processMeetingOnline = useCallback(
    async (
      baseRecord: MeetingRecord,
      audioBlob: Blob | null,
      languageHint: string,
      activeKey: CryptoKey | null
    ): Promise<MeetingRecord> => {
      let transcript = baseRecord.transcript;

      if (!transcript.trim() && audioBlob) {
        transcript = await transcribeAudioOnServer(audioBlob, languageHint);
      }

      const summary = await summarizeTranscriptOnServer(
        transcript,
        baseRecord.title,
        baseRecord.participants.map((p) => p.name || p.email)
      );

      const completedRecord: MeetingRecord = {
        ...baseRecord,
        title:
          baseRecord.title.startsWith('Rapat ') && summary.suggestedTitle
            ? summary.suggestedTitle
            : baseRecord.title,
        transcript,
        executiveSummary: summary.executiveSummary,
        keyPoints: summary.keyPoints,
        decisions: summary.decisions,
        actionItems: summary.actionItems,
        topics: summary.topics,
        status: 'completed',
        errorMessage: undefined,
        updatedAt: new Date().toISOString(),
      };

      await saveMeetingToDB(completedRecord, activeKey);
      return completedRecord;
    },
    []
  );

  const handleSubmitAudio = async (payload: {
    title: string;
    dateISO: string;
    location?: string;
    calendarEventId?: string;
    participants: Participant[];
    audioBlob: Blob;
    durationSeconds: number;
    languageHint: string;
  }) => {
    const id = `mtg-${Date.now()}`;
    const nowISO = new Date().toISOString();
    const activeKey = vaultMeta?.enabled ? cryptoKey : null;

    await saveAudioBlobToDB(id, payload.audioBlob, activeKey);

    const draftRecord: MeetingRecord = {
      id,
      title: payload.title,
      dateISO: payload.dateISO,
      durationSeconds: payload.durationSeconds,
      participants: payload.participants,
      calendarEventId: payload.calendarEventId,
      calendarLocation: payload.location,
      transcript: '',
      executiveSummary: '',
      keyPoints: [],
      decisions: [],
      actionItems: [],
      topics: [],
      manualNotes: '',
      status: isOnline ? 'transcribing' : 'offline_queued',
      audioMimeType: payload.audioBlob.type || 'audio/webm',
      hasAudio: true,
      reminders: notifPrefs.defaultMinutesBefore.map((mins, idx) => ({
        id: `rem-${id}-${idx}`,
        minutesBefore: mins,
        tone: notifPrefs.defaultTone,
        vibrate: notifPrefs.vibrate,
      })),
      createdAt: nowISO,
      updatedAt: nowISO,
    };

    if (!isOnline) {
      await saveMeetingToDB(draftRecord, activeKey);
      await loadVaultAndMeetings(activeKey);
      setSelectedMeetingId(id);
      setActiveTab('meetings');
      return;
    }

    try {
      const completed = await processMeetingOnline(
        draftRecord,
        payload.audioBlob,
        payload.languageHint,
        activeKey
      );
      await loadVaultAndMeetings(activeKey);
      setSelectedMeetingId(completed.id);
      setActiveTab('meetings');
    } catch (err) {
      const errored: MeetingRecord = {
        ...draftRecord,
        status: 'error',
        errorMessage:
          err instanceof Error
            ? err.message
            : 'Gagal memproses audio. Anda dapat memproses ulang nanti.',
      };
      await saveMeetingToDB(errored, activeKey);
      await loadVaultAndMeetings(activeKey);
      setSelectedMeetingId(errored.id);
      setActiveTab('meetings');
      throw err;
    }
  };

  const handleSubmitManualTranscript = async (payload: {
    title: string;
    dateISO: string;
    location?: string;
    calendarEventId?: string;
    participants: Participant[];
    transcript: string;
    languageHint: string;
  }) => {
    const id = `mtg-${Date.now()}`;
    const nowISO = new Date().toISOString();
    const activeKey = vaultMeta?.enabled ? cryptoKey : null;

    const draftRecord: MeetingRecord = {
      id,
      title: payload.title,
      dateISO: payload.dateISO,
      durationSeconds: 0,
      participants: payload.participants,
      calendarEventId: payload.calendarEventId,
      calendarLocation: payload.location,
      transcript: payload.transcript,
      executiveSummary: '',
      keyPoints: [],
      decisions: [],
      actionItems: [],
      topics: [],
      manualNotes: '',
      status: isOnline ? 'summarizing' : 'offline_queued',
      hasAudio: false,
      reminders: [],
      createdAt: nowISO,
      updatedAt: nowISO,
    };

    if (!isOnline) {
      await saveMeetingToDB(draftRecord, activeKey);
      await loadVaultAndMeetings(activeKey);
      setSelectedMeetingId(id);
      setActiveTab('meetings');
      return;
    }

    const completed = await processMeetingOnline(
      draftRecord,
      null,
      payload.languageHint,
      activeKey
    );
    await loadVaultAndMeetings(activeKey);
    setSelectedMeetingId(completed.id);
    setActiveTab('meetings');
  };

  const handleUpdateMeeting = async (updated: MeetingRecord) => {
    const activeKey = vaultMeta?.enabled ? cryptoKey : null;
    await saveMeetingToDB(updated, activeKey);
    setMeetings((prev) => prev.map((m) => (m.id === updated.id ? updated : m)));
  };

  const handleDeleteMeeting = async (id: string) => {
    await deleteMeetingFromDB(id);
    const activeKey = vaultMeta?.enabled ? cryptoKey : null;
    await loadVaultAndMeetings(activeKey);
  };

  const handleReprocessMeeting = async (meeting: MeetingRecord) => {
    const activeKey = vaultMeta?.enabled ? cryptoKey : null;
    const blob = meeting.hasAudio
      ? await getAudioBlobFromDB(meeting.id, activeKey)
      : null;
    const updated = await processMeetingOnline(
      meeting,
      blob,
      'Bahasa Indonesia',
      activeKey
    );
    setMeetings((prev) => prev.map((m) => (m.id === updated.id ? updated : m)));
  };

  const syncOfflineQueue = useCallback(async () => {
    if (!isOnline || isVaultLocked || syncingQueue) return;
    const queued = meetings.filter((m) => m.status === 'offline_queued');
    if (queued.length === 0) return;

    setSyncingQueue(true);
    const activeKey = vaultMeta?.enabled ? cryptoKey : null;
    try {
      for (const item of queued) {
        try {
          const blob = item.hasAudio
            ? await getAudioBlobFromDB(item.id, activeKey)
            : null;
          await processMeetingOnline(item, blob, 'Bahasa Indonesia', activeKey);
        } catch (err) {
          await saveMeetingToDB(
            {
              ...item,
              status: 'error',
              errorMessage:
                err instanceof Error ? err.message : 'Gagal sinkronisasi antrean.',
              updatedAt: new Date().toISOString(),
            },
            activeKey
          );
        }
      }
      await loadVaultAndMeetings(activeKey);
    } finally {
      setSyncingQueue(false);
    }
  }, [
    isOnline,
    isVaultLocked,
    syncingQueue,
    meetings,
    vaultMeta?.enabled,
    cryptoKey,
    processMeetingOnline,
    loadVaultAndMeetings,
  ]);

  useEffect(() => {
    if (isOnline && !isVaultLocked) {
      const hasQueue = meetings.some((m) => m.status === 'offline_queued');
      if (hasQueue) {
        void syncOfflineQueue();
      }
    }
  }, [isOnline, isVaultLocked, meetings, syncOfflineQueue]);

  // Customizable push notification scheduler
  useEffect(() => {
    if (!notifPrefs.enabled) return;

    const checkReminders = async () => {
      const now = Date.now();
      for (const ev of calendarEvents) {
        const startMs = new Date(ev.startISO).getTime();
        if (isNaN(startMs)) continue;
        for (const rule of ev.reminders) {
          const uniqueKey = `${ev.id}:${rule.id}`;
          if (rule.firedAt || firedReminderIdsRef.current.has(uniqueKey)) continue;
          const triggerAt = startMs - rule.minutesBefore * 60_000;
          if (now >= triggerAt && now <= startMs + 5 * 60_000) {
            firedReminderIdsRef.current.add(uniqueKey);
            const title = `${notifPrefs.customPrefix}: ${ev.summary}`;
            const body =
              rule.customMessage ||
              `Rapat dimulai dalam ${rule.minutesBefore} menit. Klik untuk menyiapkan notulen.`;
            await dispatchPushNotification({
              title,
              body,
              tag: uniqueKey,
              tone: rule.tone,
              vibrate: rule.vibrate,
            });
            setInAppReminderBanner({ title, body, event: ev });
          }
        }
      }
    };

    const timer = window.setInterval(() => {
      void checkReminders();
    }, 15000);
    void checkReminders();

    return () => window.clearInterval(timer);
  }, [calendarEvents, notifPrefs]);

  const handleSaveNotifPrefs = async (next: NotificationPreferences) => {
    setNotifPrefs(next);
    await saveNotificationPreferences(next);
  };

  const handleUpdateEventReminders = async (
    eventId: string,
    reminders: CalendarEventItem['reminders']
  ) => {
    const nextEvents = calendarEvents.map((ev) =>
      ev.id === eventId ? { ...ev, reminders } : ev
    );
    setCalendarEvents(nextEvents);
    await saveCalendarCache(nextEvents);
  };

  const startMeetingFromCalendarEvent = (ev: CalendarEventItem) => {
    setRecorderPreset({
      title: ev.summary,
      dateISO: ev.startISO,
      location: ev.location,
      calendarEventId: ev.id,
      participants: ev.attendees.map((a) => ({
        name: a.displayName || a.email.split('@')[0],
        email: a.email,
      })),
    });
    setActiveTab('recorder');
  };

  const filteredMeetings = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return meetings.filter((m) => {
      if (filterMode === 'completed' && m.status !== 'completed') return false;
      if (filterMode === 'offline_queued' && m.status !== 'offline_queued')
        return false;
      if (filterMode === 'calendar' && !m.calendarEventId) return false;

      if (!q) return true;
      const haystack = [
        m.title,
        m.executiveSummary,
        m.transcript,
        m.manualNotes,
        ...m.keyPoints,
        ...m.decisions,
        ...m.topics,
        ...m.actionItems.map((a) => `${a.task} ${a.owner}`),
        ...m.participants.map((p) => `${p.name} ${p.email} ${p.whatsapp || ''} ${p.role || ''}`),
      ]
        .join(' ')
        .toLowerCase();

      return haystack.includes(q);
    });
  }, [meetings, filterMode, searchQuery]);

  const selectedMeeting = useMemo(
    () =>
      filteredMeetings.find((m) => m.id === selectedMeetingId) ??
      filteredMeetings[0] ??
      null,
    [filteredMeetings, selectedMeetingId]
  );

  const offlineQueueCount = meetings.filter(
    (m) => m.status === 'offline_queued'
  ).length;

  const primaryNavItems: Array<{
    id: ActiveTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: 'meetings', label: 'Daftar Notulen', icon: FileText },
    { id: 'recorder', label: 'Rekam Rapat', icon: Mic },
    { id: 'calendar', label: 'Jadwal Rapat', icon: Calendar },
  ];

  const settingsNavItems: Array<{
    id: ActiveTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: 'notifications', label: 'Pengingat Push', icon: Bell },
    { id: 'vault', label: 'Keamanan Data', icon: Shield },
  ];

  const allNavItems = [...primaryNavItems, ...settingsNavItems];

  const activeSectionLabel =
    allNavItems.find((n) => n.id === activeTab)?.label ?? 'Daftar Notulen';

  if (checkInSessionId) {
    return (
      <AttendanceCheckInPage
        sessionId={checkInSessionId}
        onExitToApp={() => {
          setCheckInSessionId(null);
          const url = new URL(window.location.href);
          url.searchParams.delete('checkin');
          window.history.replaceState({}, '', url.toString());
        }}
      />
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100 flex">
      {/* Mobile Sidebar Backdrop */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-30 bg-slate-950/50 lg:hidden"
          onClick={() => setMobileMenuOpen(false)}
        />
      )}

      {/* Left Sidebar */}
      <aside
        className={`no-print fixed inset-y-0 left-0 z-40 flex w-64 flex-col border-r border-slate-200 bg-white transition-transform duration-200 dark:border-slate-800 dark:bg-slate-900 lg:static lg:translate-x-0 ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex h-14 sm:h-16 items-center justify-between border-b border-slate-200 px-5 dark:border-slate-800">
          <button
            type="button"
            onClick={() => {
              setActiveTab('meetings');
              setMobileShowDetail(false);
              setMobileMenuOpen(false);
            }}
            className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 dark:text-slate-100"
          >
            Notulen KUA
          </button>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            aria-label="Tutup menu"
            className="rounded-lg p-1 text-slate-500 lg:hidden"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto p-3 space-y-5">
          <div className="space-y-1">
            {primaryNavItems.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setActiveTab(item.id);
                    if (item.id === 'meetings') setMobileShowDetail(false);
                    setMobileMenuOpen(false);
                  }}
                  className={`flex w-full items-center justify-between rounded-lg px-3 py-2.5 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-teal-50 text-teal-800 dark:bg-teal-950/60 dark:text-teal-300'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100'
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    <Icon className="h-4 w-4 shrink-0" />
                    <span>{item.label}</span>
                  </span>
                  {item.id === 'meetings' && offlineQueueCount > 0 && (
                    <span className="font-mono text-xs tabular-nums text-amber-700 dark:text-amber-400">
                      {offlineQueueCount}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          <div className="border-t border-slate-200 pt-4 dark:border-slate-800">
            <p className="px-3 pb-1.5 text-xs font-medium text-slate-400 dark:text-slate-500">
              Pengaturan
            </p>
            <div className="space-y-1">
              {settingsNavItems.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                      active
                        ? 'bg-teal-50 text-teal-800 dark:bg-teal-950/60 dark:text-teal-300'
                        : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </nav>

        <div className="space-y-3 border-t border-slate-200 p-4 dark:border-slate-800">
          {workspaceUser && hasWorkspaceToken ? (
            <div className="flex items-center justify-between gap-2 text-xs">
              <div className="min-w-0">
                <p className="truncate font-medium text-slate-800 dark:text-slate-200">
                  {workspaceUser.displayName || 'Akun Google'}
                </p>
                <p className="truncate text-slate-500">{workspaceUser.email}</p>
              </div>
              <button
                type="button"
                onClick={() => void signOutWorkspace()}
                aria-label="Keluar Google Workspace"
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"
              >
                <LogOut className="h-4 w-4" />
              </button>
            </div>
          ) : (
            <GoogleSignInButton
              compact
              label="Masuk Google"
              onClick={() => void handleSignInWorkspace()}
              disabled={!isOnline}
            />
          )}

          <PWAInstallButton />

          <div className="flex items-center justify-between pt-1">
            <button
              type="button"
              onClick={() => void toggleTheme()}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
            >
              {theme === 'light' ? (
                <>
                  <Moon className="h-3.5 w-3.5" />
                  <span>Mode Gelap</span>
                </>
              ) : (
                <>
                  <Sun className="h-3.5 w-3.5" />
                  <span>Mode Terang</span>
                </>
              )}
            </button>

            {vaultMeta?.enabled && (
              <button
                type="button"
                onClick={() => {
                  if (isVaultLocked) {
                    setActiveTab('vault');
                  } else {
                    handleLockVault();
                  }
                }}
                className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 hover:underline dark:text-teal-400"
              >
                {isVaultLocked ? (
                  <>
                    <Unlock className="h-3.5 w-3.5" />
                    <span>Buka</span>
                  </>
                ) : (
                  <>
                    <Lock className="h-3.5 w-3.5" />
                    <span>Kunci</span>
                  </>
                )}
              </button>
            )}
          </div>

          <p className="border-t border-slate-100 pt-2.5 text-[11px] text-slate-400 dark:border-slate-800 dark:text-slate-500">
            KUA Kecamatan Somba Opu
          </p>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Bar Contract: Breadcrumb | Search | Primary CTA */}
        <header className="no-print sticky top-0 z-20 flex h-14 sm:h-16 items-center justify-between gap-4 border-b border-slate-200 bg-white/95 px-4 backdrop-blur-xs dark:border-slate-800 dark:bg-slate-900/95 sm:px-6">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Buka navigasi"
              className="rounded-lg p-2 text-slate-600 hover:bg-slate-100 lg:hidden dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex items-center gap-2 text-sm whitespace-nowrap shrink-0">
              <span className="hidden text-slate-400 sm:inline">Notulen KUA Somba Opu</span>
              <span className="hidden text-slate-300 sm:inline" aria-hidden="true">
                /
              </span>
              <span className="font-medium text-slate-900 dark:text-slate-100">
                {activeSectionLabel}
              </span>
            </div>
          </div>

          <div className="relative hidden max-w-md flex-1 md:block">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              ref={searchInputRef}
              type="search"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                if (activeTab !== 'meetings') setActiveTab('meetings');
              }}
              placeholder="Cari transkrip, ringkasan, atau peserta... (⌘K)"
              className="w-full rounded-lg border border-slate-200 bg-slate-50 py-1.5 pl-9 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:bg-slate-900"
            />
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {!isOnline && (
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700 dark:text-amber-400 whitespace-nowrap shrink-0">
                <WifiOff className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Mode Offline</span>
              </span>
            )}
            <button
              type="button"
              onClick={() => {
                setRecorderPreset({ title: '', participants: [] });
                setActiveTab('recorder');
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-teal-800 transition-colors whitespace-nowrap shrink-0"
            >
              <Mic className="h-3.5 w-3.5" />
              <span>Rekam Rapat</span>
            </button>
          </div>
        </header>

        {/* Live Reminder Toast Banner */}
        {inAppReminderBanner && (
          <div className="no-print flex flex-wrap items-center justify-between gap-3 border-b border-teal-200 bg-teal-50 px-6 py-3 text-xs text-teal-900 dark:border-teal-900/60 dark:bg-teal-950/60 dark:text-teal-200">
            <div className="flex items-center gap-2.5">
              <Bell className="h-4 w-4 shrink-0" />
              <div>
                <span className="font-semibold">{inAppReminderBanner.title}</span>
                <span className="mx-1.5" aria-hidden="true">·</span>
                <span>{inAppReminderBanner.body}</span>
              </div>
            </div>
            <div className="flex items-center gap-2">
              {inAppReminderBanner.event && (
                <button
                  type="button"
                  onClick={() => {
                    const ev = inAppReminderBanner.event!;
                    setInAppReminderBanner(null);
                    startMeetingFromCalendarEvent(ev);
                  }}
                  className="rounded-md bg-teal-700 px-3 py-1 font-medium text-white hover:bg-teal-800"
                >
                  Mulai Notulen
                </button>
              )}
              <button
                type="button"
                onClick={() => setInAppReminderBanner(null)}
                className="rounded-md px-2 py-1 text-teal-700 hover:bg-teal-100 dark:text-teal-300 dark:hover:bg-teal-900"
              >
                Tutup
              </button>
            </div>
          </div>
        )}

        {/* Viewport Body */}
        <main className="flex-1 p-4 pb-20 sm:p-6 sm:pb-20 lg:p-8 lg:pb-8">
          {activeTab === 'meetings' && (
            <>
              {isVaultLocked ? (
                <div className="mx-auto mt-12 max-w-md rounded-xl border border-slate-200 bg-white p-8 text-center dark:border-slate-800 dark:bg-slate-900">
                  <Lock className="mx-auto h-10 w-10 text-teal-700 dark:text-teal-400" />
                  <h2 className="mt-4 text-lg font-semibold text-slate-900 dark:text-slate-100">
                    Brankas Notulen Terkunci
                  </h2>
                  <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                    Terdapat <span className="font-mono tabular-nums">{lockedCount}</span> notulen terenkripsi AES-256-GCM. Masukkan sandi brankas untuk membukanya.
                  </p>
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      setQuickUnlockError(null);
                      const ok = await handleUnlockVault(quickUnlockPass);
                      if (!ok) {
                        setQuickUnlockError('Sandi brankas tidak cocok.');
                      } else {
                        setQuickUnlockPass('');
                      }
                    }}
                    className="mt-5 space-y-3"
                  >
                    <input
                      type="password"
                      value={quickUnlockPass}
                      onChange={(e) => setQuickUnlockPass(e.target.value)}
                      placeholder="Sandi brankas..."
                      required
                      className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    />
                    {quickUnlockError && (
                      <p className="text-xs text-red-600">{quickUnlockError}</p>
                    )}
                    <button
                      type="submit"
                      className="w-full rounded-lg bg-teal-700 py-2.5 text-xs font-medium text-white hover:bg-teal-800"
                    >
                      Buka Brankas
                    </button>
                  </form>
                </div>
              ) : (
                <div className="grid gap-6 lg:grid-cols-12">
                  {/* Meeting History List & Search */}
                  <section
                    className={`no-print space-y-4 lg:col-span-4 xl:col-span-4 ${
                      mobileShowDetail ? 'hidden lg:block' : 'block'
                    }`}
                  >
                    <div className="md:hidden">
                      <div className="relative">
                        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                        <input
                          type="search"
                          value={searchQuery}
                          onChange={(e) => setSearchQuery(e.target.value)}
                          placeholder="Cari notulen atau transkrip..."
                          className="w-full rounded-lg border border-slate-200 bg-white py-2 pl-9 pr-3 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                        />
                      </div>
                    </div>

                    <div className="flex items-center gap-1 overflow-x-auto rounded-lg bg-slate-100 p-1 dark:bg-slate-800/80">
                      {(
                        [
                          { id: 'all', label: 'Semua' },
                          { id: 'completed', label: 'Selesai' },
                          { id: 'offline_queued', label: 'Antrean' },
                          { id: 'calendar', label: 'Kalender' },
                        ] as const
                      ).map((f) => (
                        <button
                          key={f.id}
                          type="button"
                          onClick={() => setFilterMode(f.id)}
                          className={`rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                            filterMode === f.id
                              ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-slate-100'
                              : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                          }`}
                        >
                          {f.label}
                        </button>
                      ))}
                    </div>

                    {offlineQueueCount > 0 && isOnline && (
                      <button
                        type="button"
                        disabled={syncingQueue}
                        onClick={() => void syncOfflineQueue()}
                        className="flex w-full items-center justify-between rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2 text-xs font-medium text-amber-900 hover:bg-amber-100 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200"
                      >
                        <span>
                          {syncingQueue
                            ? 'Menyinkronkan rekaman offline...'
                            : `${offlineQueueCount} rekaman menunggu transkripsi`}
                        </span>
                        <RefreshCw
                          className={`h-3.5 w-3.5 ${syncingQueue ? 'animate-spin' : ''}`}
                        />
                      </button>
                    )}

                    {filteredMeetings.length === 0 ? (
                      <div className="rounded-xl border border-slate-200 bg-white p-8 text-center dark:border-slate-800 dark:bg-slate-900">
                        <FileText className="mx-auto h-8 w-8 text-slate-400" />
                        <p className="mt-3 text-sm font-medium text-slate-900 dark:text-slate-100">
                          {searchQuery.trim()
                            ? 'Tidak ada hasil yang cocok'
                            : 'Belum Ada Notulen Tersimpan'}
                        </p>
                        <p className="mt-1 text-xs text-slate-500">
                          {searchQuery.trim()
                            ? 'Coba kata kunci lain untuk menelusuri riwayat rapat.'
                            : 'Rekam suara rapat atau sinkronkan jadwal Google Calendar untuk memulai.'}
                        </p>
                        {!searchQuery.trim() && (
                          <button
                            type="button"
                            onClick={() => setActiveTab('recorder')}
                            className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-medium text-white hover:bg-teal-800"
                          >
                            <Mic className="h-3.5 w-3.5" />
                            <span>Mulai Rekaman Pertama</span>
                          </button>
                        )}
                      </div>
                    ) : (
                      <div className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
                        {filteredMeetings.map((m) => {
                          const active = selectedMeeting?.id === m.id;
                          return (
                            <button
                              key={m.id}
                              type="button"
                              onClick={() => {
                                setSelectedMeetingId(m.id);
                                setMobileShowDetail(true);
                              }}
                              className={`block w-full p-4 text-left transition-colors ${
                                active
                                  ? 'bg-teal-50/70 dark:bg-teal-950/30'
                                  : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                                <span className="font-mono tabular-nums">
                                  {new Intl.DateTimeFormat('id-ID', {
                                    day: 'numeric',
                                    month: 'short',
                                    hour: '2-digit',
                                    minute: '2-digit',
                                  }).format(new Date(m.dateISO))}
                                </span>
                                <span className="font-mono tabular-nums">
                                  {formatDuration(m.durationSeconds)}
                                </span>
                              </div>
                              <p className="mt-1 truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                                {m.title}
                              </p>
                              <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                                {m.executiveSummary ||
                                  m.transcript ||
                                  (m.status === 'offline_queued'
                                    ? 'Tersimpan di antrean offline.'
                                    : 'Belum ada ringkasan.')}
                              </p>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </section>

                  {/* Selected Meeting Detail */}
                  <section
                    className={`lg:col-span-8 xl:col-span-8 ${
                      mobileShowDetail ? 'block' : 'hidden lg:block'
                    }`}
                  >
                    {selectedMeeting && (
                      <button
                        type="button"
                        onClick={() => setMobileShowDetail(false)}
                        className="no-print mb-3 inline-flex items-center gap-1.5 text-xs font-medium text-teal-700 hover:underline lg:hidden dark:text-teal-400"
                      >
                        <ArrowLeft className="h-3.5 w-3.5" />
                        <span>Kembali ke Daftar Notulen</span>
                      </button>
                    )}

                    {selectedMeeting ? (
                      <div className="print-container rounded-xl border border-slate-200 bg-white p-5 sm:p-6 dark:border-slate-800 dark:bg-slate-900">
                        <MeetingDetailPanel
                          meeting={selectedMeeting}
                          cryptoKey={vaultMeta?.enabled ? cryptoKey : null}
                          e2eeEnabled={Boolean(vaultMeta?.enabled)}
                          isOnline={isOnline}
                          searchQuery={searchQuery}
                          hasWorkspaceToken={hasWorkspaceToken}
                          workspaceAccessToken={getWorkspaceAccessToken()}
                          onSignInWorkspace={handleSignInWorkspace}
                          onUpdateMeeting={handleUpdateMeeting}
                          onDeleteMeeting={handleDeleteMeeting}
                          onReprocessMeeting={handleReprocessMeeting}
                          onCreateFollowUpEvent={handleCreateCalendarEvent}
                          onOpenCheckInPreview={(sessionId) => setCheckInSessionId(sessionId)}
                        />
                      </div>
                    ) : (
                      <div className="rounded-xl border border-slate-200 bg-white p-12 text-center dark:border-slate-800 dark:bg-slate-900">
                        <p className="text-sm text-slate-500">
                          Pilih salah satu rapat dari daftar atau mulai rekaman baru untuk melihat ringkasan dan transkrip.
                        </p>
                      </div>
                    )}
                  </section>
                </div>
              )}
            </>
          )}

          {activeTab === 'recorder' && (
            <AudioRecorderPanel
              isOnline={isOnline}
              e2eeEnabled={Boolean(vaultMeta?.enabled)}
              initialTitle={recorderPreset.title}
              initialDateISO={recorderPreset.dateISO}
              initialLocation={recorderPreset.location}
              initialCalendarEventId={recorderPreset.calendarEventId}
              initialParticipants={recorderPreset.participants}
              onSubmitAudio={handleSubmitAudio}
              onSubmitManualTranscript={handleSubmitManualTranscript}
            />
          )}

          {activeTab === 'calendar' && (
            <CalendarSyncView
              events={calendarEvents}
              syncedAt={calendarSyncedAt}
              hasWorkspaceToken={hasWorkspaceToken}
              isOnline={isOnline}
              syncing={syncingCalendar}
              syncError={calendarSyncError}
              onSignIn={handleSignInWorkspace}
              onRefreshSync={handleRefreshCalendar}
              onStartMeetingFromEvent={startMeetingFromCalendarEvent}
              onCreateCalendarEvent={handleCreateCalendarEvent}
            />
          )}

          {activeTab === 'notifications' && (
            <NotificationCenterView
              prefs={notifPrefs}
              calendarEvents={calendarEvents}
              onSavePrefs={handleSaveNotifPrefs}
              onUpdateEventReminders={handleUpdateEventReminders}
            />
          )}

          {activeTab === 'vault' && (
            <VaultSecurityView
              vaultMeta={vaultMeta}
              isUnlocked={!isVaultLocked}
              encryptedCount={encryptedCount}
              offlineQueueCount={offlineQueueCount}
              isOnline={isOnline}
              onEnableVault={handleEnableVault}
              onUnlockVault={handleUnlockVault}
              onLockVault={handleLockVault}
              onChangePassphrase={handleChangePassphrase}
              onDisableVault={handleDisableVault}
              onSyncOfflineQueue={syncOfflineQueue}
            />
          )}
        </main>

        {/* Compact Mobile Quick Nav Bar */}
        <nav
          aria-label="Navigasi cepat perangkat seluler"
          className="no-print fixed inset-x-0 bottom-0 z-20 flex h-13 items-center justify-around border-t border-slate-200 bg-white/95 px-2 backdrop-blur-xs lg:hidden dark:border-slate-800 dark:bg-slate-900/95"
        >
          {primaryNavItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setActiveTab(item.id);
                  if (item.id === 'meetings') setMobileShowDetail(false);
                }}
                className={`flex flex-1 flex-col items-center justify-center gap-0.5 py-1 text-[11px] font-medium transition-colors ${
                  active
                    ? 'text-teal-700 dark:text-teal-400'
                    : 'text-slate-500 hover:text-slate-900 dark:text-slate-400'
                }`}
              >
                <Icon className="h-4 w-4" />
                <span className="truncate">{item.id === 'meetings' ? 'Notulen' : item.id === 'recorder' ? 'Rekam' : 'Jadwal'}</span>
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setMobileMenuOpen(true)}
            className="flex flex-1 flex-col items-center justify-center gap-0.5 py-1 text-[11px] font-medium text-slate-500 hover:text-slate-900 dark:text-slate-400"
          >
            <Menu className="h-4 w-4" />
            <span>Menu</span>
          </button>
        </nav>
      </div>
    </div>
  );
}
