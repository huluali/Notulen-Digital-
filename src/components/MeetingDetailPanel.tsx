import React, { useEffect, useState } from 'react';
import {
  Bell,
  CalendarPlus,
  Check,
  CheckSquare,
  Copy,
  Download,
  Lock,
  Mail,
  MessageCircle,
  MoreVertical,
  Plus,
  RefreshCw,
  Share2,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import { getAudioBlobFromDB } from '../lib/db';
import {
  buildMeetingPlainText,
  buildMeetingWhatsAppText,
  ExportFormat,
  exportMeetingDocument,
  formatDuration,
  formatWhatsAppDisplay,
  normalizeWhatsAppNumber,
} from '../lib/exportDoc';
import { sendGmailSummary } from '../lib/workspace';
import type {
  MeetingRecord,
  Participant,
  ReminderRule,
  ReminderTone,
} from '../types/meeting';
import { AttendancePanel } from './AttendancePanel';
import { ConfirmationDialog } from './ConfirmationDialog';
import { GoogleSignInButton } from './GoogleSignInButton';

interface MeetingDetailPanelProps {
  meeting: MeetingRecord;
  cryptoKey: CryptoKey | null;
  e2eeEnabled: boolean;
  isOnline: boolean;
  searchQuery: string;
  hasWorkspaceToken: boolean;
  workspaceAccessToken: string | null;
  onSignInWorkspace: () => Promise<void>;
  onUpdateMeeting: (updated: MeetingRecord) => Promise<void>;
  onDeleteMeeting: (id: string) => Promise<void>;
  onReprocessMeeting: (meeting: MeetingRecord) => Promise<void>;
  onCreateFollowUpEvent: (input: {
    summary: string;
    description: string;
    startISO: string;
    endISO: string;
    attendeeEmails: string[];
  }) => Promise<void>;
  onOpenCheckInPreview: (sessionId: string) => void;
}

function highlightText(text: string, query: string): React.ReactNode {
  const q = query.trim();
  if (!q) return text;
  const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const regex = new RegExp(`(${escaped})`, 'gi');
  const parts = text.split(regex);
  return parts.map((part, idx) =>
    regex.test(part) ? (
      <mark
        key={idx}
        className="rounded-xs bg-amber-200/80 px-0.5 text-slate-900 dark:bg-amber-500/40 dark:text-slate-100"
      >
        {part}
      </mark>
    ) : (
      <React.Fragment key={idx}>{part}</React.Fragment>
    )
  );
}

export const MeetingDetailPanel: React.FC<MeetingDetailPanelProps> = ({
  meeting,
  cryptoKey,
  e2eeEnabled,
  isOnline,
  searchQuery,
  hasWorkspaceToken,
  workspaceAccessToken,
  onSignInWorkspace,
  onUpdateMeeting,
  onDeleteMeeting,
  onReprocessMeeting,
  onCreateFollowUpEvent,
  onOpenCheckInPreview,
}) => {
  const [activeSubTab, setActiveSubTab] = useState<
    'summary' | 'actions' | 'attendance' | 'transcript' | 'reminders'
  >('summary');
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [showExportMenu, setShowExportMenu] = useState(false);
  const [showMoreMenu, setShowMoreMenu] = useState(false);
  const [showShareModal, setShowShareModal] = useState(false);
  const [shareChannel, setShareChannel] = useState<'whatsapp' | 'gmail'>('whatsapp');
  const [showFollowUpModal, setShowFollowUpModal] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);

  const [shareRecipients, setShareRecipients] = useState<string[]>(
    meeting.participants.map((p) => p.email).filter(Boolean)
  );
  const [newRecipient, setNewRecipient] = useState('');
  const [shareSubject, setShareSubject] = useState(`Notulen Rapat: ${meeting.title}`);
  const [waIncludeActions, setWaIncludeActions] = useState(true);
  const [waIncludeAttendance, setWaIncludeAttendance] = useState(true);
  const [waCustomMessage, setWaCustomMessage] = useState(() =>
    buildMeetingWhatsAppText(meeting, { includeActions: true, includeAttendance: true })
  );
  const [manualWaNumber, setManualWaNumber] = useState('');
  const [confirmGmailSend, setConfirmGmailSend] = useState(false);
  const [sendingEmail, setSendingEmail] = useState(false);
  const [feedbackMsg, setFeedbackMsg] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const [newActionTask, setNewActionTask] = useState('');
  const [newActionOwner, setNewActionOwner] = useState('');
  const [newActionDue, setNewActionDue] = useState('');

  const [newReminderMinutes, setNewReminderMinutes] = useState(15);
  const [newReminderTone, setNewReminderTone] = useState<ReminderTone>('chime');
  const [newReminderMsg, setNewReminderMsg] = useState('');

  const [followUpTitle, setFollowUpTitle] = useState(`Tindak Lanjut: ${meeting.title}`);
  const [followUpStart, setFollowUpStart] = useState(() => {
    const d = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    d.setMinutes(0, 0, 0);
    return d.toISOString().slice(0, 16);
  });
  const [confirmCalendarCreate, setConfirmCalendarCreate] = useState(false);
  const [creatingEvent, setCreatingEvent] = useState(false);
  const [reprocessing, setReprocessing] = useState(false);

  useEffect(() => {
    setShareRecipients(meeting.participants.map((p) => p.email).filter(Boolean));
    setShareSubject(`Notulen Rapat: ${meeting.title}`);
    setFollowUpTitle(`Tindak Lanjut: ${meeting.title}`);
    setWaCustomMessage(
      buildMeetingWhatsAppText(meeting, {
        includeActions: waIncludeActions,
        includeAttendance: waIncludeAttendance,
      })
    );
    setFeedbackMsg(null);
  }, [meeting, waIncludeActions, waIncludeAttendance]);

  useEffect(() => {
    let revoked = false;
    let currentUrl: string | null = null;

    if (meeting.hasAudio) {
      getAudioBlobFromDB(meeting.id, cryptoKey)
        .then((blob) => {
          if (blob && !revoked) {
            currentUrl = URL.createObjectURL(blob);
            setAudioUrl(currentUrl);
          } else if (!revoked) {
            setAudioUrl(null);
          }
        })
        .catch(() => {
          if (!revoked) setAudioUrl(null);
        });
    } else {
      setAudioUrl(null);
    }

    return () => {
      revoked = true;
      if (currentUrl) URL.revokeObjectURL(currentUrl);
    };
  }, [meeting.id, meeting.hasAudio, cryptoKey]);

  const formattedDate = new Intl.DateTimeFormat('id-ID', {
    dateStyle: 'long',
    timeStyle: 'short',
  }).format(new Date(meeting.dateISO));

  const statusLabel =
    meeting.status === 'completed'
      ? 'Selesai'
      : meeting.status === 'offline_queued'
        ? 'Antrean Offline'
        : meeting.status === 'transcribing'
          ? 'Mentranskripsi...'
          : meeting.status === 'summarizing'
            ? 'Meringkas...'
            : meeting.status === 'error'
              ? 'Perlu Proses Ulang'
              : 'Draf';

  const handleToggleAction = async (actionId: string) => {
    const nextActions = meeting.actionItems.map((item) =>
      item.id === actionId ? { ...item, completed: !item.completed } : item
    );
    await onUpdateMeeting({
      ...meeting,
      actionItems: nextActions,
      updatedAt: new Date().toISOString(),
    });
  };

  const handleAddActionItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newActionTask.trim()) return;
    const nextItem = {
      id: `act-${Date.now()}`,
      task: newActionTask.trim(),
      owner: newActionOwner.trim() || 'Tim',
      dueDate: newActionDue.trim() || 'Fleksibel',
      completed: false,
    };
    await onUpdateMeeting({
      ...meeting,
      actionItems: [...meeting.actionItems, nextItem],
      updatedAt: new Date().toISOString(),
    });
    setNewActionTask('');
    setNewActionOwner('');
    setNewActionDue('');
  };

  const handleAddReminder = async (e: React.FormEvent) => {
    e.preventDefault();
    const mins = Math.max(1, Math.min(1440, Number(newReminderMinutes) || 15));
    const nextRule: ReminderRule = {
      id: `rem-${Date.now()}`,
      minutesBefore: mins,
      tone: newReminderTone,
      vibrate: true,
      customMessage: newReminderMsg.trim() || undefined,
    };
    await onUpdateMeeting({
      ...meeting,
      reminders: [...meeting.reminders, nextRule],
      updatedAt: new Date().toISOString(),
    });
    setNewReminderMsg('');
  };

  const handleRemoveReminder = async (remId: string) => {
    await onUpdateMeeting({
      ...meeting,
      reminders: meeting.reminders.filter((r) => r.id !== remId),
      updatedAt: new Date().toISOString(),
    });
  };

  const handleCopySummary = async () => {
    const plain = buildMeetingPlainText(meeting);
    await navigator.clipboard.writeText(plain);
    setFeedbackMsg({
      type: 'success',
      text: 'Ringkasan notulen disalin ke papan klip.',
    });
  };

  const handleNativeShare = async () => {
    if (!navigator.share) {
      await handleCopySummary();
      return;
    }
    try {
      await navigator.share({
        title: meeting.title,
        text: buildMeetingPlainText(meeting),
      });
    } catch {
      // User cancelled native share
    }
  };

  const handleAddRecipient = () => {
    const email = newRecipient.trim();
    if (!email.includes('@')) return;
    if (!shareRecipients.includes(email)) {
      setShareRecipients((prev) => [...prev, email]);
    }
    setNewRecipient('');
  };

  const executeSendGmail = async () => {
    if (!workspaceAccessToken) return;
    setSendingEmail(true);
    setFeedbackMsg(null);
    try {
      await sendGmailSummary(workspaceAccessToken, {
        recipients: shareRecipients,
        subject: shareSubject,
        plainTextBody: buildMeetingPlainText(meeting),
      });
      await onUpdateMeeting({
        ...meeting,
        sharedAt: new Date().toISOString(),
        sharedRecipients: shareRecipients,
        updatedAt: new Date().toISOString(),
      });
      setConfirmGmailSend(false);
      setShowShareModal(false);
      setFeedbackMsg({
        type: 'success',
        text: `Ringkasan berhasil dikirim melalui Gmail ke ${shareRecipients.length} peserta.`,
      });
    } catch (err) {
      setConfirmGmailSend(false);
      setFeedbackMsg({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal mengirim email via Gmail.',
      });
    } finally {
      setSendingEmail(false);
    }
  };

  const executeCreateFollowUp = async () => {
    setCreatingEvent(true);
    try {
      const start = new Date(followUpStart);
      const end = new Date(start.getTime() + 60 * 60 * 1000);
      await onCreateFollowUpEvent({
        summary: followUpTitle,
        description: `Agenda Tindak Lanjut dari rapat "${meeting.title}".\n\nRingkasan sebelumnya:\n${meeting.executiveSummary}`,
        startISO: start.toISOString(),
        endISO: end.toISOString(),
        attendeeEmails: meeting.participants.map((p) => p.email),
      });
      setConfirmCalendarCreate(false);
      setShowFollowUpModal(false);
      setFeedbackMsg({
        type: 'success',
        text: 'Jadwal tindak lanjut berhasil ditambahkan ke Google Calendar.',
      });
    } catch (err) {
      setConfirmCalendarCreate(false);
      setFeedbackMsg({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal membuat jadwal kalender.',
      });
    } finally {
      setCreatingEvent(false);
    }
  };

  const handleExport = (format: ExportFormat) => {
    setShowExportMenu(false);
    exportMeetingDocument(meeting, format);
  };

  const handleReprocess = async () => {
    setReprocessing(true);
    setFeedbackMsg(null);
    try {
      await onReprocessMeeting(meeting);
      setFeedbackMsg({
        type: 'success',
        text: 'Notulen berhasil diproses dan diperbarui.',
      });
    } catch (err) {
      setFeedbackMsg({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal memproses ulang rekaman.',
      });
    } finally {
      setReprocessing(false);
    }
  };

  return (
    <div className="print-container space-y-6">
      {/* Official Print Letterhead (Visible on Print / PDF Export Only) */}
      <div className="hidden print:block border-b-2 border-teal-700 pb-3 mb-4">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-teal-800">
          Notulen Digital Resmi
        </p>
        <p className="font-display text-base font-bold text-slate-900">
          Kantor Urusan Agama (KUA) Kecamatan Somba Opu
        </p>
      </div>

      {/* Header & Inline Metadata (Zero-Pill Discipline) */}
      <div className="border-b border-slate-200 pb-6 dark:border-slate-800">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div className="min-w-0 flex-1">
            <input
              type="text"
              value={meeting.title}
              aria-label="Judul rapat"
              onChange={(e) =>
                void onUpdateMeeting({
                  ...meeting,
                  title: e.target.value,
                  updatedAt: new Date().toISOString(),
                })
              }
              className="w-full bg-transparent font-display text-2xl font-semibold tracking-tight text-slate-900 focus:outline-none dark:text-slate-100"
            />
            <div className="mt-2 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
              <span className="font-mono tabular-nums">{formattedDate}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">
                Durasi {formatDuration(meeting.durationSeconds)}
              </span>
              <span aria-hidden="true">·</span>
              <span>{meeting.participants.length} peserta</span>
              <span aria-hidden="true">·</span>
              <span
                className={
                  meeting.status === 'offline_queued'
                    ? 'font-medium text-amber-700 dark:text-amber-400'
                    : meeting.status === 'error'
                      ? 'font-medium text-red-600 dark:text-red-400'
                      : 'font-medium text-teal-700 dark:text-teal-400'
                }
              >
                {statusLabel}
              </span>
              {e2eeEnabled && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1 text-slate-600 dark:text-slate-300">
                    <Lock className="h-3 w-3" />
                    <span>Terenkripsi AES-256</span>
                  </span>
                </>
              )}
            </div>
          </div>

          {/* Primary Document Actions */}
          <div className="no-print flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                setShowExportMenu(false);
                setShowMoreMenu(false);
                setShareChannel('whatsapp');
                setShowShareModal(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-teal-800 transition-colors whitespace-nowrap shrink-0"
            >
              <MessageCircle className="h-3.5 w-3.5" />
              <span>Kirim WhatsApp</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setShowExportMenu(false);
                setShowMoreMenu(false);
                setShareChannel('gmail');
                setShowShareModal(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              <Mail className="h-3.5 w-3.5" />
              <span>Email</span>
            </button>

            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setShowMoreMenu(false);
                  setShowExportMenu((prev) => !prev);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Ekspor</span>
              </button>

              {showExportMenu && (
                <div className="absolute right-0 z-30 mt-1.5 w-48 rounded-xl border border-slate-200 bg-white p-1.5 shadow-lg dark:border-slate-700 dark:bg-slate-900">
                  {(
                    [
                      { id: 'pdf', label: 'Cetak / Simpan PDF' },
                      { id: 'doc', label: 'Dokumen Word (.doc)' },
                      { id: 'md', label: 'Markdown (.md)' },
                      { id: 'txt', label: 'Teks Polos (.txt)' },
                      { id: 'json', label: 'Data JSON (.json)' },
                    ] as const
                  ).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleExport(item.id)}
                      className="block w-full rounded-lg px-3 py-2 text-left text-xs font-medium text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setShowExportMenu(false);
                  setShowMoreMenu((prev) => !prev);
                }}
                aria-label="Opsi lainnya"
                className="inline-flex items-center justify-center rounded-lg border border-slate-200 bg-white p-2 text-slate-600 hover:bg-slate-50 transition-colors dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
              >
                <MoreVertical className="h-3.5 w-3.5" />
              </button>

              {showMoreMenu && (
                <div className="absolute right-0 z-30 mt-1.5 w-52 rounded-xl border border-slate-200 bg-white p-1.5 shadow-lg dark:border-slate-700 dark:bg-slate-900">
                  <button
                    type="button"
                    onClick={() => {
                      setShowMoreMenu(false);
                      void handleCopySummary();
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    <Copy className="h-3.5 w-3.5" />
                    <span>Salin Ringkasan</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowMoreMenu(false);
                      setShowFollowUpModal(true);
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    <CalendarPlus className="h-3.5 w-3.5" />
                    <span>Jadwal Lanjutan</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowMoreMenu(false);
                      setShowDeleteConfirm(true);
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/50"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>Hapus Notulen</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>

        {audioUrl && (
          <div className="no-print mt-4">
            <audio controls src={audioUrl} className="h-10 w-full" />
          </div>
        )}

        {(meeting.status === 'offline_queued' || meeting.status === 'error') && (
          <div className="no-print mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50/70 px-4 py-3 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
            <span>
              {meeting.errorMessage ||
                'Rekaman ini disimpan offline dan menunggu koneksi internet untuk transkripsi otomatis.'}
            </span>
            {isOnline && (
              <button
                type="button"
                disabled={reprocessing}
                onClick={() => void handleReprocess()}
                className="inline-flex items-center gap-1.5 rounded-md bg-amber-700 px-3 py-1.5 font-medium text-white hover:bg-amber-800 disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${reprocessing ? 'animate-spin' : ''}`} />
                <span>{reprocessing ? 'Memproses...' : 'Proses Sekarang'}</span>
              </button>
            )}
          </div>
        )}

        {feedbackMsg && (
          <div
            className={`no-print mt-4 rounded-lg border px-4 py-2.5 text-xs ${
              feedbackMsg.type === 'success'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-200'
                : 'border-red-200 bg-red-50 text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300'
            }`}
          >
            {feedbackMsg.text}
          </div>
        )}
      </div>

      {/* Sub-navigation tabs */}
      <div className="no-print flex items-center gap-1 overflow-x-auto rounded-lg bg-slate-100 p-1 dark:bg-slate-800/80">
        {(
          [
            { id: 'summary', label: 'Ringkasan & Poin' },
            { id: 'actions', label: `Tindak Lanjut (${meeting.actionItems.length})` },
            {
              id: 'attendance',
              label: `Absensi (${meeting.participants.filter((p) => p.attendanceStatus === 'present').length}/${meeting.participants.length})`,
            },
            { id: 'transcript', label: 'Transkrip Lengkap' },
            { id: 'reminders', label: `Pengingat (${meeting.reminders.length})` },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveSubTab(tab.id)}
            className={`rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              activeSubTab === tab.id
                ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-slate-100'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Summary & Key Points */}
      {(activeSubTab === 'summary' || typeof window === 'undefined') && (
        <div className="space-y-8">
          <section>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Ringkasan Eksekutif
            </h3>
            <p className="mt-2 text-sm leading-relaxed text-slate-700 dark:text-slate-300">
              {meeting.executiveSummary
                ? highlightText(meeting.executiveSummary, searchQuery)
                : 'Belum ada ringkasan otomatis untuk rapat ini.'}
            </p>
            {meeting.topics.length > 0 && (
              <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
                Topik utama: {meeting.topics.join(' · ')}
              </p>
            )}
          </section>

          <section className="border-t border-slate-200 pt-6 dark:border-slate-800">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Poin-Poin Penting
            </h3>
            {meeting.keyPoints.length > 0 ? (
              <ul className="mt-3 space-y-2.5 text-sm text-slate-700 dark:text-slate-300 list-disc pl-5">
                {meeting.keyPoints.map((pt, idx) => (
                  <li key={idx} className="leading-relaxed">
                    {highlightText(pt, searchQuery)}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-2 text-sm text-slate-500">Belum ada poin pembahasan tercatat.</p>
            )}
          </section>

          {meeting.decisions.length > 0 && (
            <section className="border-t border-slate-200 pt-6 dark:border-slate-800">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Keputusan Rapat
              </h3>
              <ul className="mt-3 space-y-2 text-sm text-slate-700 dark:text-slate-300 list-decimal pl-5">
                {meeting.decisions.map((dec, idx) => (
                  <li key={idx} className="leading-relaxed">
                    {highlightText(dec, searchQuery)}
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section className="border-t border-slate-200 pt-6 dark:border-slate-800">
            <label
              htmlFor="meeting-manual-notes"
              className="block text-sm font-semibold text-slate-900 dark:text-slate-100"
            >
              Catatan Pribadi / Tambahan
            </label>
            <textarea
              id="meeting-manual-notes"
              rows={4}
              value={meeting.manualNotes}
              onChange={(e) =>
                void onUpdateMeeting({
                  ...meeting,
                  manualNotes: e.target.value,
                  updatedAt: new Date().toISOString(),
                })
              }
              placeholder="Tambahkan catatan konteks atau tindak lanjut internal Anda di sini..."
              className="mt-2 w-full rounded-lg border border-slate-200 bg-white p-3 text-sm leading-relaxed text-slate-800 focus:border-teal-600 focus:outline-none dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200"
            />
          </section>
        </div>
      )}

      {/* Action Items */}
      {activeSubTab === 'actions' && (
        <div className="space-y-6">
          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
                <tr>
                  <th className="w-10 px-4 py-3">Status</th>
                  <th className="px-4 py-3">Tugas</th>
                  <th className="px-4 py-3">Penanggung Jawab</th>
                  <th className="px-4 py-3 text-right">Tenggat</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {meeting.actionItems.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="px-4 py-8 text-center text-xs text-slate-500">
                      Belum ada daftar tindak lanjut pada rapat ini.
                    </td>
                  </tr>
                ) : (
                  meeting.actionItems.map((item) => (
                    <tr
                      key={item.id}
                      className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40"
                    >
                      <td className="px-4 py-3">
                        <button
                          type="button"
                          onClick={() => void handleToggleAction(item.id)}
                          aria-label={item.completed ? 'Tandai belum selesai' : 'Tandai selesai'}
                          className="text-teal-700 dark:text-teal-400"
                        >
                          {item.completed ? (
                            <CheckSquare className="h-4.5 w-4.5" />
                          ) : (
                            <Square className="h-4.5 w-4.5 text-slate-400" />
                          )}
                        </button>
                      </td>
                      <td
                        className={`px-4 py-3 ${
                          item.completed
                            ? 'line-through text-slate-400'
                            : 'text-slate-800 dark:text-slate-200'
                        }`}
                      >
                        {highlightText(item.task, searchQuery)}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-400">
                        {item.owner}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs text-slate-500 tabular-nums">
                        {item.dueDate}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <form
            onSubmit={(e) => void handleAddActionItem(e)}
            className="grid gap-3 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 sm:grid-cols-12"
          >
            <input
              type="text"
              value={newActionTask}
              onChange={(e) => setNewActionTask(e.target.value)}
              placeholder="Tugas tindak lanjut baru..."
              className="sm:col-span-5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
            <input
              type="text"
              value={newActionOwner}
              onChange={(e) => setNewActionOwner(e.target.value)}
              placeholder="PIC (mis. Andi)"
              className="sm:col-span-3 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
            <input
              type="text"
              value={newActionDue}
              onChange={(e) => setNewActionDue(e.target.value)}
              placeholder="Tenggat (mis. Jumat)"
              className="sm:col-span-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
            <button
              type="submit"
              className="sm:col-span-2 inline-flex items-center justify-center gap-1 rounded-lg bg-teal-700 px-3 py-2 text-xs font-medium text-white hover:bg-teal-800"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Tambah</span>
            </button>
          </form>
        </div>
      )}

      {/* Digital Attendance Tab */}
      {activeSubTab === 'attendance' && (
        <AttendancePanel
          meeting={meeting}
          isOnline={isOnline}
          onUpdateMeeting={onUpdateMeeting}
          onOpenCheckInPreview={onOpenCheckInPreview}
        />
      )}

      {/* Full Transcript */}
      {activeSubTab === 'transcript' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Transkrip Percakapan
            </h3>
            {isOnline && meeting.transcript.trim().length > 15 && (
              <button
                type="button"
                disabled={reprocessing}
                onClick={() => void handleReprocess()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${reprocessing ? 'animate-spin' : ''}`} />
                <span>Ringkas Ulang AI</span>
              </button>
            )}
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm leading-relaxed whitespace-pre-wrap text-slate-800 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200">
            {meeting.transcript
              ? highlightText(meeting.transcript, searchQuery)
              : 'Transkrip belum tersedia.'}
          </div>
        </div>
      )}

      {/* Per-meeting Push Reminders */}
      {activeSubTab === 'reminders' && (
        <div className="space-y-6">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Pengingat Push Khusus Rapat Ini
            </h3>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Sesuaikan waktu pengingat, nada notifikasi, dan pesan pengingat untuk jadwal rapat ini.
            </p>
          </div>

          {meeting.reminders.length > 0 ? (
            <div className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
              {meeting.reminders.map((rule) => (
                <div
                  key={rule.id}
                  className="flex items-center justify-between gap-4 px-4 py-3 text-sm"
                >
                  <div>
                    <p className="font-medium text-slate-800 dark:text-slate-200">
                      <span className="font-mono tabular-nums">{rule.minutesBefore}</span> menit sebelum mulai
                    </p>
                    <p className="mt-0.5 text-xs text-slate-500">
                      Nada: {rule.tone === 'gentle' ? 'Halus' : rule.tone === 'chime' ? 'Tegas' : 'Hening'}
                      {rule.customMessage ? ` · "${rule.customMessage}"` : ''}
                      {rule.firedAt ? ' · Terkirim' : ''}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleRemoveReminder(rule.id)}
                    aria-label="Hapus pengingat"
                    className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-red-600 dark:hover:bg-slate-800"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs text-slate-500">Belum ada pengingat khusus untuk rapat ini.</p>
          )}

          <form
            onSubmit={(e) => void handleAddReminder(e)}
            className="grid gap-3 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 sm:grid-cols-12"
          >
            <div className="sm:col-span-3">
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                Menit Sebelum
              </label>
              <input
                type="number"
                min={1}
                max={1440}
                value={newReminderMinutes}
                onChange={(e) => setNewReminderMinutes(Number(e.target.value))}
                className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs tabular-nums text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
            <div className="sm:col-span-3">
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                Nada Notifikasi
              </label>
              <select
                value={newReminderTone}
                onChange={(e) => setNewReminderTone(e.target.value as ReminderTone)}
                className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                <option value="chime">Nada Tegas</option>
                <option value="gentle">Nada Halus</option>
                <option value="silent">Hening</option>
              </select>
            </div>
            <div className="sm:col-span-4">
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                Pesan Kustom (Opsional)
              </label>
              <input
                type="text"
                value={newReminderMsg}
                onChange={(e) => setNewReminderMsg(e.target.value)}
                placeholder="Siapkan laporan..."
                className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
            <div className="sm:col-span-2 flex items-end">
              <button
                type="submit"
                className="w-full inline-flex items-center justify-center gap-1 rounded-lg bg-teal-700 px-3 py-2 text-xs font-medium text-white hover:bg-teal-800"
              >
                <Bell className="h-3.5 w-3.5" />
                <span>Simpan</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Share Modal (WhatsApp + Gmail + Clipboard) */}
      {showShareModal && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-950/50 p-4">
          <div className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-xl border border-slate-200 bg-white p-6 shadow-xl dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Bagikan Hasil Rapat ke Peserta
              </h3>
              <button
                type="button"
                onClick={() => setShowShareModal(false)}
                aria-label="Tutup modal bagikan"
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 inline-flex rounded-lg bg-slate-100 p-1 dark:bg-slate-800/80">
              <button
                type="button"
                onClick={() => setShareChannel('whatsapp')}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                  shareChannel === 'whatsapp'
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-slate-100'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400'
                }`}
              >
                <MessageCircle className="h-3.5 w-3.5" />
                <span>Kirim ke WhatsApp</span>
              </button>
              <button
                type="button"
                onClick={() => setShareChannel('gmail')}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                  shareChannel === 'gmail'
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-slate-100'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400'
                }`}
              >
                <Mail className="h-3.5 w-3.5" />
                <span>Kirim via Gmail</span>
              </button>
            </div>

            {shareChannel === 'whatsapp' ? (
              <div className="mt-4 space-y-4">
                <div className="flex flex-wrap gap-4 text-xs text-slate-700 dark:text-slate-300">
                  <label className="inline-flex cursor-pointer items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={waIncludeActions}
                      onChange={(e) => setWaIncludeActions(e.target.checked)}
                      className="h-3.5 w-3.5 accent-teal-700"
                    />
                    <span>Sertakan tindak lanjut</span>
                  </label>
                  <label className="inline-flex cursor-pointer items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={waIncludeAttendance}
                      onChange={(e) => setWaIncludeAttendance(e.target.checked)}
                      className="h-3.5 w-3.5 accent-teal-700"
                    />
                    <span>Sertakan daftar hadir</span>
                  </label>
                </div>

                <div>
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                      Pratinjau Pesan WhatsApp
                    </label>
                    <button
                      type="button"
                      onClick={async () => {
                        await navigator.clipboard.writeText(waCustomMessage);
                        setFeedbackMsg({
                          type: 'success',
                          text: 'Pesan WhatsApp disalin ke papan klip untuk grup atau chat.',
                        });
                      }}
                      className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 hover:underline dark:text-teal-400"
                    >
                      <Copy className="h-3 w-3" />
                      <span>Salin untuk Grup WA</span>
                    </button>
                  </div>
                  <textarea
                    rows={6}
                    value={waCustomMessage}
                    onChange={(e) => setWaCustomMessage(e.target.value)}
                    className="mt-1.5 w-full rounded-lg border border-slate-200 bg-slate-50 p-3 font-sans text-xs leading-relaxed text-slate-900 focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Kirim Langsung ke Nomor WhatsApp Tujuan
                  </label>
                  <div className="mt-1.5 flex gap-2">
                    <input
                      type="tel"
                      value={manualWaNumber}
                      onChange={(e) => setManualWaNumber(e.target.value)}
                      placeholder="Contoh: 081234567890 atau +62812..."
                      className="flex-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    />
                    {normalizeWhatsAppNumber(manualWaNumber).length >= 9 ? (
                      <a
                        href={`https://wa.me/${normalizeWhatsAppNumber(manualWaNumber)}?text=${encodeURIComponent(waCustomMessage)}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={() => {
                          const targetNum = normalizeWhatsAppNumber(manualWaNumber);
                          const existing = meeting.whatsappRecipients || [];
                          void onUpdateMeeting({
                            ...meeting,
                            whatsappSentAt: new Date().toISOString(),
                            whatsappRecipients: existing.includes(targetNum)
                              ? existing
                              : [...existing, targetNum],
                            updatedAt: new Date().toISOString(),
                          });
                        }}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-emerald-800 whitespace-nowrap shrink-0"
                      >
                        <MessageCircle className="h-3.5 w-3.5" />
                        <span>Kirim via WA</span>
                      </a>
                    ) : (
                      <span className="inline-flex items-center rounded-lg border border-slate-200 px-3.5 py-2 text-xs text-slate-400 dark:border-slate-700 whitespace-nowrap shrink-0">
                        Masukkan Nomor
                      </span>
                    )}
                  </div>
                </div>

                <div className="border-t border-slate-200 pt-4 dark:border-slate-800">
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-medium text-slate-700 dark:text-slate-300">
                      Daftar Nomor WhatsApp Peserta
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setShowShareModal(false);
                        setActiveSubTab('attendance');
                      }}
                      className="text-xs font-medium text-teal-700 hover:underline dark:text-teal-400"
                    >
                      Kelola di Tab Absensi
                    </button>
                  </div>

                  {meeting.participants.filter((p) => Boolean(p.whatsapp)).length === 0 ? (
                    <p className="mt-2 text-xs text-slate-500">
                      Belum ada nomor WhatsApp peserta tercatat. Tambahkan di tab Absensi atau ketik nomor tujuan di atas.
                    </p>
                  ) : (
                    <div className="mt-2 divide-y divide-slate-200 rounded-lg border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
                      {meeting.participants
                        .filter((p) => Boolean(p.whatsapp))
                        .map((p, idx) => {
                          const waNum = normalizeWhatsAppNumber(p.whatsapp || '');
                          const sentAlready = (meeting.whatsappRecipients || []).includes(waNum);
                          return (
                            <div
                              key={`${waNum}-${idx}`}
                              className="flex items-center justify-between gap-3 px-3 py-2.5 text-xs"
                            >
                              <div className="min-w-0">
                                <p className="truncate font-medium text-slate-900 dark:text-slate-100">
                                  {p.name || p.email}
                                </p>
                                <p className="font-mono text-slate-500 tabular-nums">
                                  {formatWhatsAppDisplay(waNum)}
                                  {sentAlready ? ' · Terbuka di WA' : ''}
                                </p>
                              </div>
                              <a
                                href={`https://wa.me/${waNum}?text=${encodeURIComponent(waCustomMessage)}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                onClick={() => {
                                  const existing = meeting.whatsappRecipients || [];
                                  if (!existing.includes(waNum)) {
                                    void onUpdateMeeting({
                                      ...meeting,
                                      whatsappSentAt: new Date().toISOString(),
                                      whatsappRecipients: [...existing, waNum],
                                      updatedAt: new Date().toISOString(),
                                    });
                                  }
                                }}
                                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-1.5 font-medium text-white hover:bg-emerald-800 whitespace-nowrap shrink-0"
                              >
                                <MessageCircle className="h-3.5 w-3.5" />
                                <span>Kirim WA</span>
                              </a>
                            </div>
                          );
                        })}
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <div className="mt-4 space-y-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Subjek Email
                  </label>
                  <input
                    type="text"
                    value={shareSubject}
                    onChange={(e) => setShareSubject(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Penerima ({shareRecipients.length} email)
                  </label>
                  <div className="mt-1 flex gap-2">
                    <input
                      type="email"
                      value={newRecipient}
                      onChange={(e) => setNewRecipient(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleAddRecipient();
                        }
                      }}
                      placeholder="peserta@perusahaan.com"
                      className="flex-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    />
                    <button
                      type="button"
                      onClick={handleAddRecipient}
                      className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200"
                    >
                      Tambah
                    </button>
                  </div>

                  {shareRecipients.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-slate-600 dark:text-slate-400">
                      {shareRecipients.map((email) => (
                        <span key={email} className="inline-flex items-center gap-1">
                          <span>{email}</span>
                          <button
                            type="button"
                            onClick={() =>
                              setShareRecipients((prev) => prev.filter((e) => e !== email))
                            }
                            className="text-slate-400 hover:text-red-600"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4 dark:border-slate-800">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleCopySummary()}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200"
                    >
                      <Copy className="h-3.5 w-3.5" />
                      <span>Salin Teks</span>
                    </button>
                    {typeof navigator !== 'undefined' && 'share' in navigator && (
                      <button
                        type="button"
                        onClick={() => void handleNativeShare()}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200"
                      >
                        <Share2 className="h-3.5 w-3.5" />
                        <span>Bagikan OS</span>
                      </button>
                    )}
                  </div>

                  {hasWorkspaceToken ? (
                    <button
                      type="button"
                      disabled={shareRecipients.length === 0 || !isOnline}
                      onClick={() => setConfirmGmailSend(true)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-medium text-white hover:bg-teal-800 disabled:opacity-50"
                    >
                      <Mail className="h-3.5 w-3.5" />
                      <span>Kirim via Gmail</span>
                    </button>
                  ) : (
                    <GoogleSignInButton
                      compact
                      label="Masuk Google untuk Kirim Gmail"
                      onClick={() => void onSignInWorkspace()}
                    />
                  )}
                </div>

                {meeting.sharedAt && (
                  <p className="flex items-center gap-1.5 text-xs text-emerald-700 dark:text-emerald-400">
                    <Check className="h-3.5 w-3.5" />
                    <span>
                      Terakhir dikirim pada{' '}
                      {new Intl.DateTimeFormat('id-ID', {
                        dateStyle: 'medium',
                        timeStyle: 'short',
                      }).format(new Date(meeting.sharedAt))}
                    </span>
                  </p>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Follow-Up Calendar Modal */}
      {showFollowUpModal && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-950/50 p-4">
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xl dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Jadwalkan Rapat Lanjutan di Google Calendar
              </h3>
              <button
                type="button"
                onClick={() => setShowFollowUpModal(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-4 space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Judul Acara
                </label>
                <input
                  type="text"
                  value={followUpTitle}
                  onChange={(e) => setFollowUpTitle(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Waktu Mulai (Durasi 1 jam)
                </label>
                <input
                  type="datetime-local"
                  value={followUpStart}
                  onChange={(e) => setFollowUpStart(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                {hasWorkspaceToken ? (
                  <button
                    type="button"
                    disabled={!isOnline}
                    onClick={() => setConfirmCalendarCreate(true)}
                    className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-medium text-white hover:bg-teal-800 disabled:opacity-50"
                  >
                    Simpan ke Google Calendar
                  </button>
                ) : (
                  <GoogleSignInButton
                    compact
                    label="Masuk Google Calendar"
                    onClick={() => void onSignInWorkspace()}
                  />
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Explicit Confirmation Dialogs for Workspace & Destructive Mutations */}
      <ConfirmationDialog
        open={confirmGmailSend}
        title="Konfirmasi Pengiriman Email Gmail"
        description="Aplikasi akan mengirimkan email ringkasan notulen rapat melalui akun Gmail Anda kepada seluruh penerima berikut:"
        details={[
          `Subjek: ${shareSubject}`,
          ...shareRecipients.map((r) => `Penerima: ${r}`),
        ]}
        confirmLabel="Kirim Email Sekarang"
        loading={sendingEmail}
        onConfirm={() => void executeSendGmail()}
        onCancel={() => setConfirmGmailSend(false)}
      />

      <ConfirmationDialog
        open={confirmCalendarCreate}
        title="Konfirmasi Pembuatan Jadwal Kalender"
        description="Aplikasi akan menambahkan acara rapat tindak lanjut baru ke Google Calendar utama Anda dan mengundang peserta terdaftar."
        details={[
          `Acara: ${followUpTitle}`,
          `Waktu: ${new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(followUpStart))}`,
          `Peserta: ${meeting.participants.length} orang`,
        ]}
        confirmLabel="Buat Jadwal"
        loading={creatingEvent}
        onConfirm={() => void executeCreateFollowUp()}
        onCancel={() => setConfirmCalendarCreate(false)}
      />

      <ConfirmationDialog
        open={showDeleteConfirm}
        title="Hapus Notulen Rapat?"
        description={`Notulen "${meeting.title}" beserta rekaman audio lokalnya akan dihapus secara permanen dari perangkat ini.`}
        confirmLabel="Hapus Permanen"
        tone="danger"
        onConfirm={() => {
          setShowDeleteConfirm(false);
          void onDeleteMeeting(meeting.id);
        }}
        onCancel={() => setShowDeleteConfirm(false)}
      />
    </div>
  );
};
