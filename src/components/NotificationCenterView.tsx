import React, { useState } from 'react';
import { Bell, BellRing, Plus, Trash2, Volume2 } from 'lucide-react';
import {
  dispatchPushNotification,
  getNotificationPermission,
  playReminderTone,
  requestNotificationPermission,
} from '../lib/notifications';
import type {
  CalendarEventItem,
  NotificationPreferences,
  ReminderTone,
} from '../types/meeting';

interface NotificationCenterViewProps {
  prefs: NotificationPreferences;
  calendarEvents: CalendarEventItem[];
  onSavePrefs: (next: NotificationPreferences) => Promise<void>;
  onUpdateEventReminders: (
    eventId: string,
    reminders: CalendarEventItem['reminders']
  ) => Promise<void>;
}

const PRESET_MINUTES = [5, 10, 15, 30, 60];

export const NotificationCenterView: React.FC<NotificationCenterViewProps> = ({
  prefs,
  calendarEvents,
  onSavePrefs,
  onUpdateEventReminders,
}) => {
  const [permission, setPermission] = useState(getNotificationPermission());
  const [customMinute, setCustomMinute] = useState('');
  const [testNotice, setTestNotice] = useState<string | null>(null);

  const handleRequestPermission = async () => {
    const result = await requestNotificationPermission();
    setPermission(result);
  };

  const handleToggleDefaultMinute = (minute: number) => {
    const exists = prefs.defaultMinutesBefore.includes(minute);
    const nextMinutes = exists
      ? prefs.defaultMinutesBefore.filter((m) => m !== minute)
      : [...prefs.defaultMinutesBefore, minute].sort((a, b) => b - a);
    void onSavePrefs({ ...prefs, defaultMinutesBefore: nextMinutes });
  };

  const handleAddCustomMinute = () => {
    const parsed = parseInt(customMinute, 10);
    if (isNaN(parsed) || parsed < 1 || parsed > 1440) return;
    if (!prefs.defaultMinutesBefore.includes(parsed)) {
      const nextMinutes = [...prefs.defaultMinutesBefore, parsed].sort((a, b) => b - a);
      void onSavePrefs({ ...prefs, defaultMinutesBefore: nextMinutes });
    }
    setCustomMinute('');
  };

  const handleTestNotification = async () => {
    const perm = permission === 'granted' ? 'granted' : await requestNotificationPermission();
    setPermission(perm);
    const dispatched = await dispatchPushNotification({
      title: `${prefs.customPrefix}: Uji Pengingat Rapat`,
      body: 'Notifikasi jadwal rapat aktif. Anda siap memulai perekaman notulen.',
      tag: 'notula-test-notification',
      tone: prefs.defaultTone,
      vibrate: prefs.vibrate,
    });
    setTestNotice(
      dispatched
        ? 'Notifikasi push berhasil dikirim ke perangkat Anda.'
        : 'Suara pengingat diputar. Aktifkan izin notifikasi browser untuk menampilkan pop-up sistem.'
    );
  };

  const upcomingEvents = calendarEvents.filter(
    (ev) => new Date(ev.startISO).getTime() > Date.now() - 60 * 60 * 1000
  );

  return (
    <div className="mx-auto max-w-4xl space-y-8">
      <div className="flex flex-col gap-4 border-b border-slate-200 pb-6 dark:border-slate-800 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            Sistem Pengingat Push Kustom
          </h2>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Atur waktu pengingat bawaan, nada peringatan, dan aturan khusus untuk setiap jadwal rapat.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {permission !== 'granted' && permission !== 'unsupported' && (
            <button
              type="button"
              onClick={() => void handleRequestPermission()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              <Bell className="h-3.5 w-3.5" />
              <span>Izinkan Notifikasi Browser</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => void handleTestNotification()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-teal-800 whitespace-nowrap shrink-0"
          >
            <BellRing className="h-3.5 w-3.5" />
            <span>Uji Notifikasi</span>
          </button>
        </div>
      </div>

      {testNotice && (
        <div className="rounded-lg border border-teal-200 bg-teal-50 px-4 py-2.5 text-xs text-teal-900 dark:border-teal-900/60 dark:bg-teal-950/40 dark:text-teal-200">
          {testNotice}
        </div>
      )}

      {/* Global Notification Configuration */}
      <section className="space-y-6 rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Pengaturan Pengingat Bawaan
            </h3>
            <p className="mt-0.5 text-xs text-slate-500">
              Status izin peramban:{' '}
              <span className="font-medium text-slate-700 dark:text-slate-300">
                {permission === 'granted'
                  ? 'Diizinkan'
                  : permission === 'denied'
                    ? 'Diblokir (ubah di pengaturan situs)'
                    : permission === 'unsupported'
                      ? 'Tidak didukung peramban ini'
                      : 'Belum diaktifkan'}
              </span>
            </p>
          </div>
          <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300">
            <input
              type="checkbox"
              checked={prefs.enabled}
              onChange={(e) => void onSavePrefs({ ...prefs, enabled: e.target.checked })}
              className="h-4 w-4 rounded accent-teal-700"
            />
            <span>Aktifkan Pengingat Otomatis</span>
          </label>
        </div>

        <div className="border-t border-slate-200 pt-5 dark:border-slate-800">
          <p className="text-xs font-medium text-slate-700 dark:text-slate-300">
            Waktu Pengingat Sebelum Rapat Dimulai
          </p>
          <div className="mt-2.5 flex flex-wrap items-center gap-2">
            {PRESET_MINUTES.map((mins) => {
              const active = prefs.defaultMinutesBefore.includes(mins);
              return (
                <button
                  key={mins}
                  type="button"
                  onClick={() => handleToggleDefaultMinute(mins)}
                  className={`rounded-lg border px-3 py-1.5 font-mono text-xs tabular-nums transition-colors ${
                    active
                      ? 'border-teal-700 bg-teal-700 text-white'
                      : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                  }`}
                >
                  -{mins} mnt
                </button>
              );
            })}
            {prefs.defaultMinutesBefore
              .filter((m) => !PRESET_MINUTES.includes(m))
              .map((mins) => (
                <button
                  key={mins}
                  type="button"
                  onClick={() => handleToggleDefaultMinute(mins)}
                  className="rounded-lg border border-teal-700 bg-teal-700 px-3 py-1.5 font-mono text-xs tabular-nums text-white"
                >
                  -{mins} mnt ×
                </button>
              ))}
          </div>

          <div className="mt-3 flex max-w-xs gap-2">
            <input
              type="number"
              min={1}
              max={1440}
              value={customMinute}
              onChange={(e) => setCustomMinute(e.target.value)}
              placeholder="Menit kustom (mis. 45)"
              className="flex-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
            <button
              type="button"
              onClick={handleAddCustomMinute}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Tambah</span>
            </button>
          </div>
        </div>

        <div className="grid gap-5 border-t border-slate-200 pt-5 dark:border-slate-800 sm:grid-cols-2">
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Nada Peringatan
            </label>
            <div className="mt-1.5 flex gap-2">
              <select
                value={prefs.defaultTone}
                onChange={(e) =>
                  void onSavePrefs({
                    ...prefs,
                    defaultTone: e.target.value as ReminderTone,
                  })
                }
                className="flex-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                <option value="chime">Nada Tegas (Harmonik 3-Nada)</option>
                <option value="gentle">Nada Halus (2-Nada Lembut)</option>
                <option value="silent">Hening (Tanpa Suara)</option>
              </select>
              <button
                type="button"
                onClick={() => playReminderTone(prefs.defaultTone)}
                aria-label="Putar pratinjau nada"
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200"
              >
                <Volume2 className="h-3.5 w-3.5" />
                <span>Dengar</span>
              </button>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Judul Awalan Notifikasi
            </label>
            <input
              type="text"
              value={prefs.customPrefix}
              onChange={(e) =>
                void onSavePrefs({ ...prefs, customPrefix: e.target.value })
              }
              className="mt-1.5 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          </div>
        </div>
      </section>

      {/* Per-event customization */}
      <section className="space-y-4">
        <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          Kustomisasi Pengingat Per Jadwal Kalender ({upcomingEvents.length})
        </h3>
        {upcomingEvents.length === 0 ? (
          <p className="text-xs text-slate-500">
            Sinkronkan Google Calendar untuk menyesuaikan pengingat push per jadwal rapat yang akan datang.
          </p>
        ) : (
          <div className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
            {upcomingEvents.map((ev) => (
              <div key={ev.id} className="p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {ev.summary}
                    </p>
                    <p className="font-mono text-xs text-slate-500 tabular-nums">
                      {new Intl.DateTimeFormat('id-ID', {
                        dateStyle: 'medium',
                        timeStyle: 'short',
                      }).format(new Date(ev.startISO))}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      void onUpdateEventReminders(ev.id, [
                        ...ev.reminders,
                        {
                          id: `cal-rem-${Date.now()}`,
                          minutesBefore: 10,
                          tone: prefs.defaultTone,
                          vibrate: prefs.vibrate,
                        },
                      ])
                    }
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200"
                  >
                    <Plus className="h-3 w-3" />
                    <span>Tambah Pengingat</span>
                  </button>
                </div>

                {ev.reminders.length > 0 && (
                  <div className="space-y-2">
                    {ev.reminders.map((r) => (
                      <div
                        key={r.id}
                        className="flex flex-wrap items-center gap-2 text-xs"
                      >
                        <input
                          type="number"
                          min={1}
                          max={1440}
                          value={r.minutesBefore}
                          onChange={(e) =>
                            void onUpdateEventReminders(
                              ev.id,
                              ev.reminders.map((item) =>
                                item.id === r.id
                                  ? { ...item, minutesBefore: Number(e.target.value) || 5 }
                                  : item
                              )
                            )
                          }
                          className="w-20 rounded-md border border-slate-200 bg-slate-50 px-2 py-1 font-mono tabular-nums dark:border-slate-700 dark:bg-slate-950"
                        />
                        <span className="text-slate-500">menit sebelum ·</span>
                        <select
                          value={r.tone}
                          onChange={(e) =>
                            void onUpdateEventReminders(
                              ev.id,
                              ev.reminders.map((item) =>
                                item.id === r.id
                                  ? { ...item, tone: e.target.value as ReminderTone }
                                  : item
                              )
                            )
                          }
                          className="rounded-md border border-slate-200 bg-slate-50 px-2 py-1 dark:border-slate-700 dark:bg-slate-950"
                        >
                          <option value="chime">Nada Tegas</option>
                          <option value="gentle">Nada Halus</option>
                          <option value="silent">Hening</option>
                        </select>
                        <input
                          type="text"
                          value={r.customMessage || ''}
                          placeholder="Pesan kustom..."
                          onChange={(e) =>
                            void onUpdateEventReminders(
                              ev.id,
                              ev.reminders.map((item) =>
                                item.id === r.id
                                  ? { ...item, customMessage: e.target.value }
                                  : item
                              )
                            )
                          }
                          className="flex-1 min-w-40 rounded-md border border-slate-200 bg-slate-50 px-2 py-1 dark:border-slate-700 dark:bg-slate-950"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            void onUpdateEventReminders(
                              ev.id,
                              ev.reminders.filter((item) => item.id !== r.id)
                            )
                          }
                          aria-label="Hapus aturan pengingat"
                          className="p-1 text-slate-400 hover:text-red-600"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
