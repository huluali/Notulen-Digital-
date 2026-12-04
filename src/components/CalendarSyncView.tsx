import React, { useState } from 'react';
import { Calendar, Clock, MapPin, Mic, Plus, RefreshCw, Users, X } from 'lucide-react';
import type { CalendarEventItem } from '../types/meeting';
import { ConfirmationDialog } from './ConfirmationDialog';
import { GoogleSignInButton } from './GoogleSignInButton';

interface CalendarSyncViewProps {
  events: CalendarEventItem[];
  syncedAt: string | null;
  hasWorkspaceToken: boolean;
  isOnline: boolean;
  syncing: boolean;
  syncError: string | null;
  onSignIn: () => Promise<void>;
  onRefreshSync: () => Promise<void>;
  onStartMeetingFromEvent: (event: CalendarEventItem) => void;
  onCreateCalendarEvent: (input: {
    summary: string;
    description: string;
    startISO: string;
    endISO: string;
    attendeeEmails: string[];
  }) => Promise<void>;
}

export const CalendarSyncView: React.FC<CalendarSyncViewProps> = ({
  events,
  syncedAt,
  hasWorkspaceToken,
  isOnline,
  syncing,
  syncError,
  onSignIn,
  onRefreshSync,
  onStartMeetingFromEvent,
  onCreateCalendarEvent,
}) => {
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [confirmCreate, setConfirmCreate] = useState(false);
  const [creating, setCreating] = useState(false);
  const [newSummary, setNewSummary] = useState('');
  const [newDescription, setNewDescription] = useState('');
  const [newStart, setNewStart] = useState(() => {
    const d = new Date(Date.now() + 2 * 60 * 60 * 1000);
    d.setMinutes(0, 0, 0);
    return d.toISOString().slice(0, 16);
  });
  const [newAttendees, setNewAttendees] = useState('');

  const handleConfirmCreate = async () => {
    setCreating(true);
    try {
      const start = new Date(newStart);
      const end = new Date(start.getTime() + 60 * 60 * 1000);
      const attendeeEmails = newAttendees
        .split(',')
        .map((e) => e.trim())
        .filter((e) => e.includes('@'));

      await onCreateCalendarEvent({
        summary: newSummary.trim() || 'Rapat Tim',
        description: newDescription.trim(),
        startISO: start.toISOString(),
        endISO: end.toISOString(),
        attendeeEmails,
      });
      setConfirmCreate(false);
      setShowCreateModal(false);
      setNewSummary('');
      setNewDescription('');
      setNewAttendees('');
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="flex flex-col gap-4 border-b border-slate-200 pb-6 dark:border-slate-800 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            Sinkronisasi Google Calendar
          </h2>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Hubungkan Google Calendar untuk menarik agenda rapat, daftar peserta, serta memulai rekaman notulen langsung dari jadwal.
          </p>
          {syncedAt && (
            <p className="mt-2 font-mono text-xs text-slate-500 tabular-nums">
              Terakhir disinkronkan:{' '}
              {new Intl.DateTimeFormat('id-ID', {
                dateStyle: 'medium',
                timeStyle: 'short',
              }).format(new Date(syncedAt))}
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {hasWorkspaceToken ? (
            <>
              <button
                type="button"
                disabled={syncing || !isOnline}
                onClick={() => void onRefreshSync()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} />
                <span>{syncing ? 'Menyinkronkan...' : 'Sinkronkan Sekarang'}</span>
              </button>
              <button
                type="button"
                disabled={!isOnline}
                onClick={() => setShowCreateModal(true)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-teal-800 disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Jadwal Baru</span>
              </button>
            </>
          ) : (
            <GoogleSignInButton
              onClick={() => void onSignIn()}
              disabled={!isOnline}
              label="Sign in with Google"
            />
          )}
        </div>
      </div>

      {syncError && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
          {syncError}
        </div>
      )}

      {events.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-10 text-center dark:border-slate-800 dark:bg-slate-900">
          <Calendar className="mx-auto h-10 w-10 text-slate-400" />
          <h3 className="mt-3 text-base font-semibold text-slate-900 dark:text-slate-100">
            {hasWorkspaceToken
              ? 'Tidak Ada Jadwal Rapat Terdekat'
              : 'Hubungkan Google Calendar Anda'}
          </h3>
          <p className="mx-auto mt-1 max-w-md text-xs leading-relaxed text-slate-500 dark:text-slate-400">
            {hasWorkspaceToken
              ? 'Klik Sinkronkan Sekarang untuk memuat jadwal rapat dari 7 hari terakhir hingga 30 hari ke depan.'
              : 'Masuk dengan akun Google untuk melihat daftar jadwal rapat dan menyimpannya dalam tembolok offline.'}
          </p>
        </div>
      ) : (
        <div className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
          {events.map((ev) => {
            const start = new Date(ev.startISO);
            const end = new Date(ev.endISO);
            const isPast = end.getTime() < Date.now();
            return (
              <div
                key={ev.id}
                className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                    <span className="inline-flex items-center gap-1 font-mono tabular-nums text-teal-700 dark:text-teal-400">
                      <Clock className="h-3.5 w-3.5" />
                      {new Intl.DateTimeFormat('id-ID', {
                        dateStyle: 'medium',
                        timeStyle: 'short',
                      }).format(start)}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{isPast ? 'Selesai' : 'Mendatang'}</span>
                    {ev.attendees.length > 0 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="inline-flex items-center gap-1">
                          <Users className="h-3.5 w-3.5" />
                          <span className="tabular-nums">{ev.attendees.length} peserta</span>
                        </span>
                      </>
                    )}
                  </div>
                  <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                    {ev.summary}
                  </h3>
                  {ev.location && (
                    <p className="flex items-center gap-1.5 text-xs text-slate-500 truncate">
                      <MapPin className="h-3.5 w-3.5 shrink-0" />
                      <span className="truncate">{ev.location}</span>
                    </p>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => onStartMeetingFromEvent(ev)}
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-medium text-white hover:bg-teal-800 transition-colors whitespace-nowrap shrink-0"
                >
                  <Mic className="h-3.5 w-3.5" />
                  <span>Mulai Notulen</span>
                </button>
              </div>
            );
          })}
        </div>
      )}

      {showCreateModal && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-950/50 p-4">
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xl dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Buat Jadwal Rapat Baru
              </h3>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-4 space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Judul Rapat
                </label>
                <input
                  type="text"
                  value={newSummary}
                  onChange={(e) => setNewSummary(e.target.value)}
                  placeholder="Sinkronisasi Mingguan Produk"
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Waktu Mulai (Durasi 1 jam)
                </label>
                <input
                  type="datetime-local"
                  value={newStart}
                  onChange={(e) => setNewStart(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Email Peserta (pisahkan dengan koma)
                </label>
                <input
                  type="text"
                  value={newAttendees}
                  onChange={(e) => setNewAttendees(e.target.value)}
                  placeholder="andi@tim.com, siti@tim.com"
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Agenda Singkat
                </label>
                <textarea
                  rows={3}
                  value={newDescription}
                  onChange={(e) => setNewDescription(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setConfirmCreate(true)}
                  className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-medium text-white hover:bg-teal-800"
                >
                  Tambahkan ke Google Calendar
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      <ConfirmationDialog
        open={confirmCreate}
        title="Konfirmasi Buat Acara Google Calendar"
        description="Aplikasi akan membuat acara rapat baru di Google Calendar utama Anda dan mengirim undangan kepada peserta yang tercantum."
        details={[
          `Judul: ${newSummary.trim() || 'Rapat Tim'}`,
          `Mulai: ${new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(newStart))}`,
        ]}
        confirmLabel="Buat Acara"
        loading={creating}
        onConfirm={() => void handleConfirmCreate()}
        onCancel={() => setConfirmCreate(false)}
      />
    </div>
  );
};
