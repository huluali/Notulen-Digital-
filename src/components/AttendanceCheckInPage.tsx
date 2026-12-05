import React, { useEffect, useState } from 'react';
import { CheckCircle2, Clock, UserCheck } from 'lucide-react';
import { SignaturePad } from './SignaturePad';

interface AttendanceCheckInPageProps {
  sessionId: string;
  onExitToApp: () => void;
}

interface SessionPublicMeta {
  sessionId: string;
  meetingTitle: string;
  dateISO: string;
  pinRequired: boolean;
  active: boolean;
}

export const AttendanceCheckInPage: React.FC<AttendanceCheckInPageProps> = ({
  sessionId,
  onExitToApp,
}) => {
  const [meta, setMeta] = useState<SessionPublicMeta | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [name, setName] = useState('');
  const [role, setRole] = useState('');
  const [email, setEmail] = useState('');
  const [whatsapp, setWhatsapp] = useState('');
  const [pinCode, setPinCode] = useState('');
  const [signatureDataUrl, setSignatureDataUrl] = useState<string | undefined>(
    undefined
  );

  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [confirmedEntry, setConfirmedEntry] = useState<{
    name: string;
    checkedInAt: string;
  } | null>(null);

  useEffect(() => {
    (async () => {
      try {
        const res = await fetch(`/api/attendance/session/${encodeURIComponent(sessionId)}`);
        const data = (await res.json()) as Partial<SessionPublicMeta> & {
          error?: string;
        };
        if (!res.ok) {
          setLoadError(data.error || 'Sesi absensi tidak ditemukan.');
        } else {
          setMeta(data as SessionPublicMeta);
        }
      } catch {
        setLoadError('Tidak dapat terhubung ke server absensi.');
      } finally {
        setLoading(false);
      }
    })();
  }, [sessionId]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);
    setSubmitting(true);
    try {
      const res = await fetch(
        `/api/attendance/session/${encodeURIComponent(sessionId)}/checkin`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name,
            role,
            email,
            whatsapp,
            pinCode,
            signatureDataUrl,
          }),
        }
      );
      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        entry?: { name: string; checkedInAt: string };
      };
      if (!res.ok || !data.entry) {
        setSubmitError(data.error || 'Gagal mencatat kehadiran.');
        return;
      }
      setConfirmedEntry(data.entry);
    } catch {
      setSubmitError('Gagal mengirim data kehadiran.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 px-4 py-10 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <div className="mx-auto max-w-lg space-y-6">
        <div className="flex items-center justify-between">
          <span className="font-display text-lg font-bold tracking-tight">
            Notulen KUA Somba Opu
          </span>
          <button
            type="button"
            onClick={onExitToApp}
            className="text-xs font-medium text-teal-700 hover:underline dark:text-teal-400"
          >
            Buka Aplikasi Notulen
          </button>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900 sm:p-8">
          {loading ? (
            <p className="text-sm text-slate-500">Memuat informasi sesi rapat...</p>
          ) : loadError ? (
            <div className="space-y-3 text-center py-6">
              <p className="text-sm font-medium text-red-600">{loadError}</p>
              <button
                type="button"
                onClick={onExitToApp}
                className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-medium text-white hover:bg-teal-800"
              >
                Kembali ke Beranda
              </button>
            </div>
          ) : confirmedEntry ? (
            <div className="space-y-4 py-4 text-center">
              <CheckCircle2 className="mx-auto h-12 w-12 text-teal-700 dark:text-teal-400" />
              <h1 className="font-display text-xl font-semibold text-slate-900 dark:text-slate-100">
                Kehadiran Tercatat
              </h1>
              <p className="text-sm text-slate-600 dark:text-slate-300">
                Terima kasih, <strong>{confirmedEntry.name}</strong>. Kehadiran Anda pada rapat{' '}
                <strong>{meta?.meetingTitle}</strong> telah dicatat pada{' '}
                <span className="font-mono tabular-nums">
                  {new Intl.DateTimeFormat('id-ID', {
                    timeStyle: 'medium',
                  }).format(new Date(confirmedEntry.checkedInAt))}
                </span>
                .
              </p>
              <p className="text-xs text-slate-500">
                Jika Anda mencantumkan email atau nomor WhatsApp, penyelenggara dapat mengirimkan ringkasan notulen langsung setelah rapat selesai.
              </p>
            </div>
          ) : meta ? (
            <form onSubmit={(e) => void handleSubmit(e)} className="space-y-5">
              <div className="border-b border-slate-200 pb-4 dark:border-slate-800">
                <p className="flex items-center gap-1.5 text-xs font-medium text-teal-700 dark:text-teal-400">
                  <UserCheck className="h-3.5 w-3.5" />
                  <span>Absensi Digital Peserta Rapat</span>
                </p>
                <h1 className="mt-1.5 font-display text-xl font-semibold text-slate-900 dark:text-slate-100">
                  {meta.meetingTitle}
                </h1>
                <p className="mt-1 flex items-center gap-1.5 font-mono text-xs text-slate-500 tabular-nums">
                  <Clock className="h-3.5 w-3.5" />
                  <span>
                    {new Intl.DateTimeFormat('id-ID', {
                      dateStyle: 'full',
                      timeStyle: 'short',
                    }).format(new Date(meta.dateISO))}
                  </span>
                </p>
              </div>

              {!meta.active ? (
                <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
                  Sesi absensi untuk rapat ini telah ditutup oleh penyelenggara.
                </p>
              ) : (
                <>
                  <div className="space-y-4">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                        Nama Lengkap *
                      </label>
                      <input
                        type="text"
                        required
                        minLength={2}
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        placeholder="Contoh: Budi Santoso"
                        className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                      />
                    </div>

                    <div className="grid gap-4 sm:grid-cols-2">
                      <div>
                        <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                          Jabatan / Unsur
                        </label>
                        <input
                          type="text"
                          value={role}
                          onChange={(e) => setRole(e.target.value)}
                          placeholder="Penghulu / Penyuluh / Staf"
                          className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                          Nomor WhatsApp
                        </label>
                        <input
                          type="tel"
                          value={whatsapp}
                          onChange={(e) => setWhatsapp(e.target.value)}
                          placeholder="081234567890"
                          className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2 font-mono text-sm text-slate-900 focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                        Alamat Email
                      </label>
                      <input
                        type="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="staf@kua.go.id"
                        className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                      />
                    </div>

                    {meta.pinRequired && (
                      <div>
                        <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                          PIN Rapat *
                        </label>
                        <input
                          type="text"
                          required
                          value={pinCode}
                          onChange={(e) => setPinCode(e.target.value)}
                          placeholder="Masukkan PIN dari penyelenggara"
                          className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2 font-mono text-sm text-slate-900 focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                        />
                      </div>
                    )}

                    <SignaturePad onChange={setSignatureDataUrl} />
                  </div>

                  {submitError && (
                    <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
                      {submitError}
                    </p>
                  )}

                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full rounded-lg bg-teal-700 py-2.5 text-sm font-medium text-white hover:bg-teal-800 transition-colors disabled:opacity-50"
                  >
                    {submitting ? 'Mencatat Kehadiran...' : 'Konfirmasi Kehadiran'}
                  </button>
                </>
              )}
            </form>
          ) : null}
        </div>
      </div>
    </div>
  );
};
