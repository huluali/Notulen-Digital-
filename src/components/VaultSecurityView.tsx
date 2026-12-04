import React, { useState } from 'react';
import { Download, KeyRound, Lock, RefreshCw, ShieldCheck, Unlock } from 'lucide-react';
import { getRawMeetingRows } from '../lib/db';
import type { VaultMeta } from '../types/meeting';
import { ConfirmationDialog } from './ConfirmationDialog';

interface VaultSecurityViewProps {
  vaultMeta: VaultMeta | null;
  isUnlocked: boolean;
  encryptedCount: number;
  offlineQueueCount: number;
  isOnline: boolean;
  onEnableVault: (passphrase: string) => Promise<void>;
  onUnlockVault: (passphrase: string) => Promise<boolean>;
  onLockVault: () => void;
  onChangePassphrase: (oldPass: string, newPass: string) => Promise<boolean>;
  onDisableVault: () => Promise<void>;
  onSyncOfflineQueue: () => Promise<void>;
}

export const VaultSecurityView: React.FC<VaultSecurityViewProps> = ({
  vaultMeta,
  isUnlocked,
  encryptedCount,
  offlineQueueCount,
  isOnline,
  onEnableVault,
  onUnlockVault,
  onLockVault,
  onChangePassphrase,
  onDisableVault,
  onSyncOfflineQueue,
}) => {
  const [passphrase, setPassphrase] = useState('');
  const [confirmPassphrase, setConfirmPassphrase] = useState('');
  const [oldPass, setOldPass] = useState('');
  const [newPass, setNewPass] = useState('');
  const [unlockPass, setUnlockPass] = useState('');
  const [statusMsg, setStatusMsg] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmDisable, setConfirmDisable] = useState(false);

  const e2eeEnabled = Boolean(vaultMeta?.enabled);

  const handleEnable = async (e: React.FormEvent) => {
    e.preventDefault();
    if (passphrase.length < 8) {
      setStatusMsg({ type: 'error', text: 'Sandi brankas minimal 8 karakter.' });
      return;
    }
    if (passphrase !== confirmPassphrase) {
      setStatusMsg({ type: 'error', text: 'Konfirmasi sandi tidak cocok.' });
      return;
    }
    setBusy(true);
    setStatusMsg(null);
    try {
      await onEnableVault(passphrase);
      setPassphrase('');
      setConfirmPassphrase('');
      setStatusMsg({
        type: 'success',
        text: 'Enkripsi end-to-end AES-256-GCM aktif. Seluruh data dan rekaman lokal telah dienkripsi.',
      });
    } catch (err) {
      setStatusMsg({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal mengaktifkan enkripsi.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setStatusMsg(null);
    try {
      const ok = await onUnlockVault(unlockPass);
      if (!ok) {
        setStatusMsg({ type: 'error', text: 'Sandi brankas tidak valid.' });
      } else {
        setUnlockPass('');
        setStatusMsg({ type: 'success', text: 'Brankas berhasil dibuka.' });
      }
    } finally {
      setBusy(false);
    }
  };

  const handleChangePass = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPass.length < 8) {
      setStatusMsg({ type: 'error', text: 'Sandi baru minimal 8 karakter.' });
      return;
    }
    setBusy(true);
    setStatusMsg(null);
    try {
      const ok = await onChangePassphrase(oldPass, newPass);
      if (!ok) {
        setStatusMsg({ type: 'error', text: 'Sandi lama tidak cocok.' });
      } else {
        setOldPass('');
        setNewPass('');
        setStatusMsg({
          type: 'success',
          text: 'Sandi brankas diperbarui dan seluruh rekaman telah dienkripsi ulang.',
        });
      }
    } finally {
      setBusy(false);
    }
  };

  const handleExportEncryptedBackup = async () => {
    const rows = await getRawMeetingRows();
    const payload = {
      exportedAt: new Date().toISOString(),
      vaultMeta,
      meetings: rows,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `notula-cadangan-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="mx-auto max-w-4xl space-y-8">
      <div className="border-b border-slate-200 pb-6 dark:border-slate-800">
        <h2 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
          Brankas Enkripsi End-to-End &amp; Sinkronisasi Offline
        </h2>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          Lindungi transkrip, ringkasan, dan rekaman suara sensitif dengan kunci kriptografi AES-256-GCM yang hanya tersimpan di memori perangkat Anda.
        </p>
      </div>

      {statusMsg && (
        <div
          className={`rounded-lg border px-4 py-3 text-xs ${
            statusMsg.type === 'success'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-200'
              : 'border-red-200 bg-red-50 text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300'
          }`}
        >
          {statusMsg.text}
        </div>
      )}

      {/* Cryptographic Overview */}
      <div className="grid gap-4 sm:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <p className="text-xs text-slate-500">Status Enkripsi Lokal</p>
          <p className="mt-2 flex items-center gap-2 text-base font-semibold text-slate-900 dark:text-slate-100">
            <ShieldCheck
              className={`h-4.5 w-4.5 ${
                e2eeEnabled ? 'text-teal-700 dark:text-teal-400' : 'text-slate-400'
              }`}
            />
            <span>{e2eeEnabled ? 'AES-256-GCM Aktif' : 'Belum Diaktifkan'}</span>
          </p>
          <p className="mt-1 font-mono text-xs text-slate-500 tabular-nums">
            {vaultMeta?.fingerprint ? `ID: ${vaultMeta.fingerprint}` : 'PBKDF2-SHA256 · 310.000x'}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <p className="text-xs text-slate-500">Notulen Terenkripsi</p>
          <p className="mt-2 font-mono text-2xl font-semibold text-slate-900 tabular-nums dark:text-slate-100">
            {encryptedCount}
          </p>
          <p className="mt-1 text-xs text-slate-500">Tersimpan di IndexedDB perangkat</p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <p className="text-xs text-slate-500">Antrean Transkripsi Offline</p>
          <p className="mt-2 font-mono text-2xl font-semibold text-slate-900 tabular-nums dark:text-slate-100">
            {offlineQueueCount}
          </p>
          <div className="mt-2">
            {offlineQueueCount > 0 && isOnline ? (
              <button
                type="button"
                onClick={() => void onSyncOfflineQueue()}
                className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 hover:underline dark:text-teal-400"
              >
                <RefreshCw className="h-3 w-3" />
                <span>Proses Antrean Sekarang</span>
              </button>
            ) : (
              <p className="text-xs text-slate-500">
                {offlineQueueCount === 0 ? 'Semua notulen tersinkron' : 'Menunggu koneksi internet'}
              </p>
            )}
          </div>
        </div>
      </div>

      {!e2eeEnabled ? (
        <form
          onSubmit={(e) => void handleEnable(e)}
          className="space-y-4 rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900"
        >
          <div className="flex items-center gap-2.5">
            <KeyRound className="h-4.5 w-4.5 text-teal-700 dark:text-teal-400" />
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Aktifkan Enkripsi End-to-End
            </h3>
          </div>
          <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
            Buat sandi brankas pribadi Anda. Sandi ini tidak pernah dikirim ke server; kunci kriptografi diturunkan langsung di browser untuk mengenkripsi semua teks dan audio rapat.
          </p>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Sandi Brankas (min. 8 karakter)
              </label>
              <input
                type="password"
                value={passphrase}
                onChange={(e) => setPassphrase(e.target.value)}
                required
                minLength={8}
                className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Konfirmasi Sandi
              </label>
              <input
                type="password"
                value={confirmPassphrase}
                onChange={(e) => setConfirmPassphrase(e.target.value)}
                required
                minLength={8}
                className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={busy}
            className="rounded-lg bg-teal-700 px-5 py-2.5 text-xs font-medium text-white hover:bg-teal-800 disabled:opacity-50"
          >
            {busy ? 'Mengenkripsi Data...' : 'Aktifkan & Enkripsi Semua Data'}
          </button>
        </form>
      ) : !isUnlocked ? (
        <form
          onSubmit={(e) => void handleUnlock(e)}
          className="space-y-4 rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900"
        >
          <div className="flex items-center gap-2.5">
            <Lock className="h-4.5 w-4.5 text-amber-600" />
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Brankas Terkunci
            </h3>
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-400">
            Masukkan sandi brankas Anda untuk mendekripsi dan mengakses riwayat notulen rapat.
          </p>
          <div className="flex max-w-md gap-2">
            <input
              type="password"
              value={unlockPass}
              onChange={(e) => setUnlockPass(e.target.value)}
              placeholder="Masukkan sandi brankas..."
              required
              className="flex-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
            <button
              type="submit"
              disabled={busy}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-medium text-white hover:bg-teal-800 disabled:opacity-50"
            >
              <Unlock className="h-3.5 w-3.5" />
              <span>Buka</span>
            </button>
          </div>
        </form>
      ) : (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Brankas Terbuka dalam Sesi Ini
              </h3>
              <p className="mt-0.5 text-xs text-slate-500">
                Kunci kembali brankas saat Anda meninggalkan perangkat untuk menghapus kunci dekripsi dari memori.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => void handleExportEncryptedBackup()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Ekspor Cadangan Terenkripsi</span>
              </button>
              <button
                type="button"
                onClick={onLockVault}
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900"
              >
                <Lock className="h-3.5 w-3.5" />
                <span>Kunci Brankas</span>
              </button>
            </div>
          </div>

          <form
            onSubmit={(e) => void handleChangePass(e)}
            className="space-y-4 rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900"
          >
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Ganti Sandi Brankas
            </h3>
            <div className="grid gap-4 sm:grid-cols-2">
              <input
                type="password"
                value={oldPass}
                onChange={(e) => setOldPass(e.target.value)}
                placeholder="Sandi lama"
                required
                className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
              <input
                type="password"
                value={newPass}
                onChange={(e) => setNewPass(e.target.value)}
                placeholder="Sandi baru (min. 8 karakter)"
                required
                minLength={8}
                className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <button
                type="submit"
                disabled={busy}
                className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-medium text-white hover:bg-teal-800 disabled:opacity-50"
              >
                Perbarui Sandi &amp; Enkripsi Ulang
              </button>
              <button
                type="button"
                onClick={() => setConfirmDisable(true)}
                className="text-xs font-medium text-red-600 hover:underline dark:text-red-400"
              >
                Nonaktifkan Enkripsi E2EE
              </button>
            </div>
          </form>
        </div>
      )}

      <ConfirmationDialog
        open={confirmDisable}
        title="Nonaktifkan Enkripsi End-to-End?"
        description="Semua notulen dan rekaman audio akan didekripsi dan disimpan dalam format standar lokal tanpa sandi brankas."
        confirmLabel="Nonaktifkan Enkripsi"
        tone="danger"
        onConfirm={() => {
          setConfirmDisable(false);
          void onDisableVault();
        }}
        onCancel={() => setConfirmDisable(false)}
      />
    </div>
  );
};
