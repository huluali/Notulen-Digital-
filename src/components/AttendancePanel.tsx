import React, { useCallback, useEffect, useState } from 'react';
import QRCode from 'qrcode';
import {
  Check,
  Copy,
  MessageCircle,
  Plus,
  QrCode,
  RefreshCw,
  Trash2,
  UserCheck,
  UserPlus,
  X,
} from 'lucide-react';
import {
  formatWhatsAppDisplay,
  normalizeWhatsAppNumber,
} from '../lib/exportDoc';
import type {
  AttendanceStatus,
  MeetingRecord,
  Participant,
} from '../types/meeting';
import { SignaturePad } from './SignaturePad';

interface AttendancePanelProps {
  meeting: MeetingRecord;
  isOnline: boolean;
  onUpdateMeeting: (updated: MeetingRecord) => Promise<void>;
  onOpenCheckInPreview: (sessionId: string) => void;
}

interface ServerCheckInEntry {
  id: string;
  name: string;
  role: string;
  email: string;
  whatsapp: string;
  signatureDataUrl?: string;
  checkedInAt: string;
}

export const AttendancePanel: React.FC<AttendancePanelProps> = ({
  meeting,
  isOnline,
  onUpdateMeeting,
  onOpenCheckInPreview,
}) => {
  const [pinInput, setPinInput] = useState('');
  const [openingSession, setOpeningSession] = useState(false);
  const [syncingEntries, setSyncingEntries] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);
  const [sessionError, setSessionError] = useState<string | null>(null);

  const [showKioskModal, setShowKioskModal] = useState(false);
  const [kioskName, setKioskName] = useState('');
  const [kioskRole, setKioskRole] = useState('');
  const [kioskEmail, setKioskEmail] = useState('');
  const [kioskWhatsapp, setKioskWhatsapp] = useState('');
  const [kioskSignature, setKioskSignature] = useState<string | undefined>(
    undefined
  );

  const session = meeting.attendanceSession;
  const checkInUrl = session
    ? `${window.location.origin}/?checkin=${encodeURIComponent(session.sessionId)}`
    : '';

  useEffect(() => {
    if (!checkInUrl) {
      setQrDataUrl(null);
      return;
    }
    QRCode.toDataURL(checkInUrl, {
      width: 220,
      margin: 2,
      color: { dark: '#0f172a', light: '#ffffff' },
    })
      .then(setQrDataUrl)
      .catch(() => setQrDataUrl(null));
  }, [checkInUrl]);

  const syncServerEntries = useCallback(async () => {
    if (!session?.sessionId || !session.hostToken || !isOnline) return;
    setSyncingEntries(true);
    try {
      const res = await fetch(
        `/api/attendance/session/${encodeURIComponent(session.sessionId)}/entries`,
        {
          headers: { 'x-host-token': session.hostToken },
        }
      );
      if (!res.ok) return;
      const data = (await res.json()) as {
        active: boolean;
        entries: ServerCheckInEntry[];
      };

      const merged = [...meeting.participants];
      let changed = false;

      for (const entry of data.entries) {
        const cleanWa = normalizeWhatsAppNumber(entry.whatsapp);
        const matchIdx = merged.findIndex(
          (p) =>
            (entry.email && p.email.toLowerCase() === entry.email.toLowerCase()) ||
            (cleanWa && normalizeWhatsAppNumber(p.whatsapp || '') === cleanWa) ||
            p.name.toLowerCase() === entry.name.toLowerCase()
        );

        if (matchIdx >= 0) {
          const existing = merged[matchIdx];
          if (
            existing.attendanceStatus !== 'present' ||
            existing.checkedInAt !== entry.checkedInAt
          ) {
            merged[matchIdx] = {
              ...existing,
              name: entry.name || existing.name,
              role: entry.role || existing.role,
              email: entry.email || existing.email,
              whatsapp: cleanWa || existing.whatsapp,
              attendanceStatus: 'present',
              checkedInAt: entry.checkedInAt,
              signatureDataUrl: entry.signatureDataUrl || existing.signatureDataUrl,
            };
            changed = true;
          }
        } else {
          merged.push({
            name: entry.name,
            role: entry.role,
            email: entry.email,
            whatsapp: cleanWa,
            attendanceStatus: 'present',
            checkedInAt: entry.checkedInAt,
            signatureDataUrl: entry.signatureDataUrl,
          });
          changed = true;
        }
      }

      if (changed) {
        await onUpdateMeeting({
          ...meeting,
          participants: merged,
          updatedAt: new Date().toISOString(),
        });
      }
    } finally {
      setSyncingEntries(false);
    }
  }, [session, isOnline, meeting, onUpdateMeeting]);

  useEffect(() => {
    if (!session?.active || !isOnline) return;
    void syncServerEntries();
    const interval = window.setInterval(() => {
      void syncServerEntries();
    }, 6000);
    return () => window.clearInterval(interval);
  }, [session?.active, session?.sessionId, isOnline, syncServerEntries]);

  const handleOpenRemoteSession = async () => {
    setSessionError(null);
    setOpeningSession(true);
    try {
      const res = await fetch('/api/attendance/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          meetingId: meeting.id,
          meetingTitle: meeting.title,
          dateISO: meeting.dateISO,
          pinCode: pinInput.trim() || undefined,
        }),
      });
      const data = (await res.json()) as {
        sessionId?: string;
        hostToken?: string;
        pinRequired?: boolean;
        error?: string;
      };
      if (!res.ok || !data.sessionId || !data.hostToken) {
        setSessionError(data.error || 'Gagal membuka sesi absensi.');
        return;
      }
      await onUpdateMeeting({
        ...meeting,
        attendanceSession: {
          sessionId: data.sessionId,
          hostToken: data.hostToken,
          pinRequired: Boolean(data.pinRequired),
          pinCode: pinInput.trim() || undefined,
          active: true,
          createdAt: new Date().toISOString(),
        },
        updatedAt: new Date().toISOString(),
      });
    } catch {
      setSessionError('Tidak dapat terhubung ke server untuk membuat tautan absensi.');
    } finally {
      setOpeningSession(false);
    }
  };

  const handleCloseRemoteSession = async () => {
    if (!session) return;
    if (isOnline) {
      await fetch(`/api/attendance/session/${encodeURIComponent(session.sessionId)}`, {
        method: 'DELETE',
        headers: { 'x-host-token': session.hostToken },
      }).catch(() => {});
    }
    await onUpdateMeeting({
      ...meeting,
      attendanceSession: { ...session, active: false },
      updatedAt: new Date().toISOString(),
    });
  };

  const handleCopyLink = async () => {
    if (!checkInUrl) return;
    await navigator.clipboard.writeText(checkInUrl);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2000);
  };

  const handleKioskSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!kioskName.trim()) return;
    const cleanWa = normalizeWhatsAppNumber(kioskWhatsapp);
    const nowISO = new Date().toISOString();
    const nextParticipant: Participant = {
      name: kioskName.trim(),
      role: kioskRole.trim() || undefined,
      email: kioskEmail.trim(),
      whatsapp: cleanWa || undefined,
      attendanceStatus: 'present',
      checkedInAt: nowISO,
      signatureDataUrl: kioskSignature,
    };

    await onUpdateMeeting({
      ...meeting,
      participants: [...meeting.participants, nextParticipant],
      updatedAt: nowISO,
    });

    setKioskName('');
    setKioskRole('');
    setKioskEmail('');
    setKioskWhatsapp('');
    setKioskSignature(undefined);
    setShowKioskModal(false);
  };

  const updateParticipantStatus = async (
    idx: number,
    status: AttendanceStatus
  ) => {
    const next = meeting.participants.map((p, i) =>
      i === idx
        ? {
            ...p,
            attendanceStatus: status,
            checkedInAt:
              status === 'present'
                ? p.checkedInAt || new Date().toISOString()
                : p.checkedInAt,
          }
        : p
    );
    await onUpdateMeeting({
      ...meeting,
      participants: next,
      updatedAt: new Date().toISOString(),
    });
  };

  const updateParticipantWhatsapp = async (idx: number, rawWa: string) => {
    const cleanWa = normalizeWhatsAppNumber(rawWa);
    const next = meeting.participants.map((p, i) =>
      i === idx ? { ...p, whatsapp: cleanWa || undefined } : p
    );
    await onUpdateMeeting({
      ...meeting,
      participants: next,
      updatedAt: new Date().toISOString(),
    });
  };

  const removeParticipant = async (idx: number) => {
    await onUpdateMeeting({
      ...meeting,
      participants: meeting.participants.filter((_, i) => i !== idx),
      updatedAt: new Date().toISOString(),
    });
  };

  const presentCount = meeting.participants.filter(
    (p) => p.attendanceStatus === 'present'
  ).length;

  const waInviteHref = checkInUrl
    ? `https://wa.me/?text=${encodeURIComponent(
        `Silakan isi absensi digital untuk rapat "${meeting.title}" melalui tautan berikut:\n${checkInUrl}${
          session?.pinCode ? `\nPIN Rapat: ${session.pinCode}` : ''
        }`
      )}`
    : '#';

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Absensi Digital Peserta ({presentCount}/{meeting.participants.length} Hadir)
          </h3>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Peserta dapat melakukan check-in melalui QR/tautan dari ponsel masing-masing atau langsung di perangkat ini (mendukung offline).
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowKioskModal(true)}
          className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-teal-800 transition-colors whitespace-nowrap shrink-0"
        >
          <UserPlus className="h-3.5 w-3.5" />
          <span>Absensi di Perangkat Ini</span>
        </button>
      </div>

      {/* Remote QR / Link Check-in Session */}
      <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-5 dark:border-slate-800 dark:bg-slate-950/60">
        {!session || !session.active ? (
          <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
            <div className="space-y-1">
              <p className="flex items-center gap-1.5 text-sm font-semibold text-slate-900 dark:text-slate-100">
                <QrCode className="h-4 w-4 text-teal-700 dark:text-teal-400" />
                <span>Tautan &amp; Kode QR Absensi Mandiri</span>
              </p>
              <p className="text-xs text-slate-600 dark:text-slate-400">
                Buat tautan check-in agar peserta dapat mengisi kehadiran, tanda tangan, dan nomor WhatsApp dari ponsel mereka.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <input
                type="text"
                value={pinInput}
                onChange={(e) => setPinInput(e.target.value)}
                placeholder="PIN opsional (mis. 4820)"
                maxLength={12}
                className="w-40 rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              />
              <button
                type="button"
                disabled={!isOnline || openingSession}
                onClick={() => void handleOpenRemoteSession()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0 dark:bg-slate-100 dark:text-slate-900"
              >
                <QrCode className="h-3.5 w-3.5" />
                <span>{openingSession ? 'Membuka...' : 'Buka Sesi Absensi'}</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-5 sm:flex-row sm:items-center">
            {qrDataUrl && (
              <div className="shrink-0 self-center rounded-lg border border-slate-200 bg-white p-2 dark:border-slate-700">
                <img
                  src={qrDataUrl}
                  alt="Kode QR Absensi Rapat"
                  className="h-32 w-32"
                />
              </div>
            )}

            <div className="min-w-0 flex-1 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-semibold text-teal-700 dark:text-teal-400">
                  Sesi Absensi Aktif
                  {session.pinCode ? ` · PIN: ${session.pinCode}` : ''}
                </p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={syncingEntries || !isOnline}
                    onClick={() => void syncServerEntries()}
                    className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
                  >
                    <RefreshCw
                      className={`h-3 w-3 ${syncingEntries ? 'animate-spin' : ''}`}
                    />
                    <span>Segarkan</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleCloseRemoteSession()}
                    className="text-xs font-medium text-red-600 hover:underline dark:text-red-400"
                  >
                    Tutup Sesi
                  </button>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <input
                  type="text"
                  readOnly
                  value={checkInUrl}
                  className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-mono text-xs text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                />
                <button
                  type="button"
                  onClick={() => void handleCopyLink()}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  {copiedLink ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-600" />
                      <span>Tersalin</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      <span>Salin Tautan</span>
                    </>
                  )}
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <a
                  href={waInviteHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-medium text-emerald-800 hover:bg-emerald-100 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300"
                >
                  <MessageCircle className="h-3.5 w-3.5" />
                  <span>Bagikan Tautan via WhatsApp</span>
                </a>
                <button
                  type="button"
                  onClick={() => onOpenCheckInPreview(session.sessionId)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  <UserCheck className="h-3.5 w-3.5" />
                  <span>Buka Form Check-in</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {sessionError && (
          <p className="mt-3 text-xs text-red-600">{sessionError}</p>
        )}
      </div>

      {/* Attendance Table */}
      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-slate-200 bg-slate-50 font-medium text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
            <tr>
              <th className="px-4 py-3">Peserta</th>
              <th className="px-4 py-3">Nomor WhatsApp</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Paraf</th>
              <th className="px-4 py-3 text-right">Check-in</th>
              <th className="w-10 px-3 py-3" />
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
            {meeting.participants.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                  Belum ada peserta terdaftar. Buka sesi absensi atau klik Absensi di Perangkat Ini untuk mencatat kehadiran.
                </td>
              </tr>
            ) : (
              meeting.participants.map((p, idx) => (
                <tr
                  key={`${p.email || p.name}-${idx}`}
                  className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
                >
                  <td className="px-4 py-3">
                    <p className="font-semibold text-slate-900 dark:text-slate-100">
                      {p.name || p.email}
                    </p>
                    <p className="text-slate-500">
                      {[p.role, p.email].filter(Boolean).join(' · ') || 'Peserta'}
                    </p>
                  </td>
                  <td className="px-4 py-3">
                    <input
                      type="tel"
                      defaultValue={p.whatsapp ? formatWhatsAppDisplay(p.whatsapp) : ''}
                      onBlur={(e) => void updateParticipantWhatsapp(idx, e.target.value)}
                      placeholder="+628..."
                      className="w-36 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 font-mono text-xs text-slate-800 focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
                    />
                  </td>
                  <td className="px-4 py-3">
                    <select
                      value={p.attendanceStatus || 'absent'}
                      onChange={(e) =>
                        void updateParticipantStatus(
                          idx,
                          e.target.value as AttendanceStatus
                        )
                      }
                      className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-800 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
                    >
                      <option value="present">Hadir</option>
                      <option value="excused">Izin</option>
                      <option value="absent">Belum Hadir</option>
                    </select>
                  </td>
                  <td className="px-4 py-3">
                    {p.signatureDataUrl ? (
                      <img
                        src={p.signatureDataUrl}
                        alt={`Tanda tangan ${p.name}`}
                        className="h-7 w-16 rounded border border-slate-200 bg-white object-contain dark:border-slate-700"
                      />
                    ) : (
                      <span className="text-slate-400">-</span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-500">
                    {p.checkedInAt
                      ? new Intl.DateTimeFormat('id-ID', {
                          timeStyle: 'short',
                        }).format(new Date(p.checkedInAt))
                      : '-'}
                  </td>
                  <td className="px-3 py-3 text-right">
                    <button
                      type="button"
                      onClick={() => void removeParticipant(idx)}
                      aria-label={`Hapus ${p.name}`}
                      className="rounded p-1 text-slate-400 hover:text-red-600"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* On-Device Kiosk Check-in Modal (Offline-ready) */}
      {showKioskModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xl dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Catat Absensi Peserta
              </h3>
              <button
                type="button"
                onClick={() => setShowKioskModal(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={(e) => void handleKioskSubmit(e)} className="mt-4 space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Nama Lengkap *
                </label>
                <input
                  type="text"
                  required
                  value={kioskName}
                  onChange={(e) => setKioskName(e.target.value)}
                  placeholder="Contoh: Siti Rahmawati"
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Jabatan / Unsur
                  </label>
                  <input
                    type="text"
                    value={kioskRole}
                    onChange={(e) => setKioskRole(e.target.value)}
                    placeholder="Penghulu / Penyuluh / Staf"
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Nomor WhatsApp
                  </label>
                  <input
                    type="tel"
                    value={kioskWhatsapp}
                    onChange={(e) => setKioskWhatsapp(e.target.value)}
                    placeholder="081234567890"
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Email (Opsional)
                </label>
                <input
                  type="email"
                  value={kioskEmail}
                  onChange={(e) => setKioskEmail(e.target.value)}
                  placeholder="staf@kua.go.id"
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>

              <SignaturePad onChange={setKioskSignature} height={110} />

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowKioskModal(false)}
                  className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700 dark:border-slate-700 dark:text-slate-200"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-medium text-white hover:bg-teal-800"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Simpan Kehadiran</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
