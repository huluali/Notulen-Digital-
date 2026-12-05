import React, { useEffect, useRef, useState } from 'react';
import {
  FileAudio,
  FileText,
  Mic,
  Pause,
  Play,
  Plus,
  Square,
  Upload,
  WifiOff,
  X,
} from 'lucide-react';
import { formatDuration, formatWhatsAppDisplay, normalizeWhatsAppNumber } from '../lib/exportDoc';
import type { Participant } from '../types/meeting';

interface AudioRecorderPanelProps {
  isOnline: boolean;
  e2eeEnabled: boolean;
  initialTitle?: string;
  initialDateISO?: string;
  initialLocation?: string;
  initialCalendarEventId?: string;
  initialParticipants?: Participant[];
  onSubmitAudio: (payload: {
    title: string;
    dateISO: string;
    location?: string;
    calendarEventId?: string;
    participants: Participant[];
    audioBlob: Blob;
    durationSeconds: number;
    languageHint: string;
  }) => Promise<void>;
  onSubmitManualTranscript: (payload: {
    title: string;
    dateISO: string;
    location?: string;
    calendarEventId?: string;
    participants: Participant[];
    transcript: string;
    languageHint: string;
  }) => Promise<void>;
}

export const AudioRecorderPanel: React.FC<AudioRecorderPanelProps> = ({
  isOnline,
  e2eeEnabled,
  initialTitle = '',
  initialDateISO,
  initialLocation,
  initialCalendarEventId,
  initialParticipants = [],
  onSubmitAudio,
  onSubmitManualTranscript,
}) => {
  const [mode, setMode] = useState<'record' | 'upload' | 'text'>('record');
  const [title, setTitle] = useState(initialTitle);
  const [participants, setParticipants] = useState<Participant[]>(initialParticipants);
  const [participantInput, setParticipantInput] = useState('');
  const [languageHint, setLanguageHint] = useState('Bahasa Indonesia');

  const [recordingState, setRecordingState] = useState<'idle' | 'recording' | 'paused'>('idle');
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [recordedBlob, setRecordedBlob] = useState<Blob | null>(null);
  const [recordedUrl, setRecordedUrl] = useState<string | null>(null);
  const [uploadedFile, setUploadedFile] = useState<File | null>(null);
  const [manualTranscript, setManualTranscript] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const animFrameRef = useRef<number | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);

  useEffect(() => {
    setTitle(initialTitle);
    setParticipants(initialParticipants);
  }, [initialTitle, initialParticipants]);

  useEffect(() => {
    return () => {
      if (timerRef.current) window.clearInterval(timerRef.current);
      if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
      }
      if (audioCtxRef.current) {
        audioCtxRef.current.close().catch(() => {});
      }
      if (recordedUrl) URL.revokeObjectURL(recordedUrl);
    };
  }, [recordedUrl]);

  const drawIdleWave = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(15, 118, 110, 0.35)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, h / 2);
    ctx.lineTo(w, h / 2);
    ctx.stroke();
  };

  useEffect(() => {
    if (recordingState === 'idle') {
      drawIdleWave();
    }
  }, [recordingState, mode]);

  const startVisualizer = (stream: MediaStream) => {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx || !canvasRef.current) return;

    const audioCtx = new AudioCtx();
    audioCtxRef.current = audioCtx;
    const source = audioCtx.createMediaStreamSource(stream);
    const analyser = audioCtx.createAnalyser();
    analyser.fftSize = 128;
    source.connect(analyser);

    const bufferLength = analyser.frequencyBinCount;
    const dataArray = new Uint8Array(bufferLength);

    const renderFrame = () => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      analyser.getByteFrequencyData(dataArray);
      const w = canvas.width;
      const h = canvas.height;
      ctx.clearRect(0, 0, w, h);

      const barCount = 48;
      const barWidth = w / barCount - 3;
      for (let i = 0; i < barCount; i++) {
        const value = dataArray[Math.floor((i / barCount) * bufferLength)] || 0;
        const barHeight = Math.max(4, (value / 255) * (h - 12));
        const x = i * (barWidth + 3);
        const y = (h - barHeight) / 2;
        ctx.fillStyle = '#0f766e';
        ctx.beginPath();
        ctx.roundRect(x, y, barWidth, barHeight, 3);
        ctx.fill();
      }
      animFrameRef.current = requestAnimationFrame(renderFrame);
    };
    animFrameRef.current = requestAnimationFrame(renderFrame);
  };

  const stopVisualizer = () => {
    if (animFrameRef.current) {
      cancelAnimationFrame(animFrameRef.current);
      animFrameRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
  };

  const startRecording = async () => {
    setErrorMsg(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setErrorMsg('Peramban Anda tidak mendukung perekaman mikrofon secara langsung.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;

      const preferredTypes = [
        'audio/webm;codecs=opus',
        'audio/webm',
        'audio/ogg;codecs=opus',
        'audio/mp4',
      ];
      const supportedType = preferredTypes.find((t) => MediaRecorder.isTypeSupported(t));
      const recorder = supportedType
        ? new MediaRecorder(stream, { mimeType: supportedType })
        : new MediaRecorder(stream);

      chunksRef.current = [];
      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) {
          chunksRef.current.push(e.data);
        }
      };

      recorder.onstop = () => {
        const finalType = recorder.mimeType || 'audio/webm';
        const blob = new Blob(chunksRef.current, { type: finalType });
        if (recordedUrl) URL.revokeObjectURL(recordedUrl);
        setRecordedBlob(blob);
        setRecordedUrl(URL.createObjectURL(blob));
        stream.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
        stopVisualizer();
      };

      mediaRecorderRef.current = recorder;
      recorder.start(500);
      setRecordedBlob(null);
      setElapsedSeconds(0);
      setRecordingState('recording');
      startVisualizer(stream);

      timerRef.current = window.setInterval(() => {
        setElapsedSeconds((prev) => prev + 1);
      }, 1000);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? `Izin mikrofon diperlukan: ${err.message}`
          : 'Gagal mengakses mikrofon.'
      );
    }
  };

  const pauseOrResumeRecording = () => {
    const recorder = mediaRecorderRef.current;
    if (!recorder) return;

    if (recordingState === 'recording' && recorder.state === 'recording') {
      recorder.pause();
      if (timerRef.current) window.clearInterval(timerRef.current);
      setRecordingState('paused');
    } else if (recordingState === 'paused' && recorder.state === 'paused') {
      recorder.resume();
      timerRef.current = window.setInterval(() => {
        setElapsedSeconds((prev) => prev + 1);
      }, 1000);
      setRecordingState('recording');
    }
  };

  const stopRecording = () => {
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state !== 'inactive') {
      recorder.stop();
    }
    setRecordingState('idle');
  };

  const addParticipant = () => {
    const raw = participantInput.trim();
    if (!raw) return;
    const entries = raw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    const next: Participant[] = [...participants];
    for (const entry of entries) {
      const emailMatch = entry.match(/([^<\s]+@[^>\s]+)/);
      const email = emailMatch ? emailMatch[1] : '';
      const digits = normalizeWhatsAppNumber(entry);
      const whatsapp = !email && digits.length >= 9 ? digits : '';

      if (!email && !whatsapp) continue;

      if (email && !next.some((p) => p.email.toLowerCase() === email.toLowerCase())) {
        const namePart = entry.replace(/<[^>]+>/, '').trim();
        next.push({
          name: namePart !== email ? namePart : email.split('@')[0],
          email,
        });
      } else if (whatsapp && !next.some((p) => p.whatsapp === whatsapp)) {
        next.push({
          name: formatWhatsAppDisplay(whatsapp),
          email: '',
          whatsapp,
        });
      }
    }
    setParticipants(next);
    setParticipantInput('');
  };

  const removeParticipant = (key: string) => {
    setParticipants((prev) =>
      prev.filter((p) => (p.email || p.whatsapp || p.name) !== key)
    );
  };

  const handleProcessAudio = async () => {
    const activeBlob = mode === 'record' ? recordedBlob : uploadedFile;
    if (!activeBlob) {
      setErrorMsg('Rekam suara atau pilih berkas audio terlebih dahulu.');
      return;
    }

    setErrorMsg(null);
    setSubmitting(true);
    try {
      await onSubmitAudio({
        title: title.trim() || `Rapat ${new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date())}`,
        dateISO: initialDateISO || new Date().toISOString(),
        location: initialLocation,
        calendarEventId: initialCalendarEventId,
        participants,
        audioBlob: activeBlob,
        durationSeconds: mode === 'record' ? elapsedSeconds : 0,
        languageHint,
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memproses rekaman.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleProcessManualText = async () => {
    if (manualTranscript.trim().length < 15) {
      setErrorMsg('Masukkan minimal beberapa kalimat transkrip rapat untuk diringkas.');
      return;
    }
    setErrorMsg(null);
    setSubmitting(true);
    try {
      await onSubmitManualTranscript({
        title: title.trim() || `Notulen ${new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium' }).format(new Date())}`,
        dateISO: initialDateISO || new Date().toISOString(),
        location: initialLocation,
        calendarEventId: initialCalendarEventId,
        participants,
        transcript: manualTranscript.trim(),
        languageHint,
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal meringkas transkrip.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto max-w-4xl space-y-8">
      <div className="flex flex-col gap-4 border-b border-slate-200 pb-6 dark:border-slate-800 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            Rekam &amp; Susun Notulen Rapat
          </h2>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Rekam suara rapat langsung, unggah berkas audio, atau tempel catatan untuk diringkas otomatis.
          </p>
        </div>

        <div className="inline-flex rounded-lg bg-slate-100 p-1 dark:bg-slate-800/80 shrink-0">
          <button
            type="button"
            onClick={() => setMode('record')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              mode === 'record'
                ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-slate-100'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
            }`}
          >
            <Mic className="h-3.5 w-3.5" />
            <span>Rekam Mikrofon</span>
          </button>
          <button
            type="button"
            onClick={() => setMode('upload')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              mode === 'upload'
                ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-slate-100'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
            }`}
          >
            <Upload className="h-3.5 w-3.5" />
            <span>Unggah Audio</span>
          </button>
          <button
            type="button"
            onClick={() => setMode('text')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              mode === 'text'
                ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-slate-100'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
            }`}
          >
            <FileText className="h-3.5 w-3.5" />
            <span>Teks Transkrip</span>
          </button>
        </div>
      </div>

      {!isOnline && (
        <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50/70 p-4 text-sm text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
          <WifiOff className="mt-0.5 h-4.5 w-4.5 shrink-0" />
          <div>
            <p className="font-medium">Mode Offline Aktif</p>
            <p className="mt-0.5 text-xs opacity-90">
              Anda tetap dapat merekam suara dan menyimpan notulen. Rekaman akan disimpan aman di perangkat
              {e2eeEnabled ? ' dalam format terenkripsi AES-256' : ''} dan otomatis ditranskripsi saat koneksi kembali.
            </p>
          </div>
        </div>
      )}

      <div className="grid gap-6 md:grid-cols-2">
        <div>
          <label
            htmlFor="meeting-title-input"
            className="block text-xs font-medium text-slate-700 dark:text-slate-300"
          >
            Judul Rapat
          </label>
          <input
            id="meeting-title-input"
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Contoh: Rapat Koordinasi Penghulu & Staf KUA"
            className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
          />
        </div>

        <div>
          <label
            htmlFor="meeting-lang-select"
            className="block text-xs font-medium text-slate-700 dark:text-slate-300"
          >
            Bahasa Utama Pembicara
          </label>
          <select
            id="meeting-lang-select"
            value={languageHint}
            onChange={(e) => setLanguageHint(e.target.value)}
            className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
          >
            <option value="Bahasa Indonesia">Bahasa Indonesia</option>
            <option value="Bahasa Indonesia & Inggris (Campuran)">Bahasa Indonesia &amp; Inggris</option>
            <option value="Bahasa Inggris">Bahasa Inggris</option>
          </select>
        </div>
      </div>

      <div>
        <label
          htmlFor="participant-email-input"
          className="block text-xs font-medium text-slate-700 dark:text-slate-300"
        >
          Email atau Nomor WhatsApp Peserta (opsional, peserta juga bisa isi sendiri lewat QR Absensi)
        </label>
        <div className="mt-1.5 flex gap-2">
          <input
            id="participant-email-input"
            type="text"
            value={participantInput}
            onChange={(e) => setParticipantInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                addParticipant();
              }
            }}
            placeholder="staf@kua.go.id atau 081234567890 (pisahkan koma)"
            className="flex-1 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
          />
          <button
            type="button"
            onClick={addParticipant}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Tambah</span>
          </button>
        </div>
        {participants.length > 0 && (
          <div className="mt-2.5 flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-slate-600 dark:text-slate-400">
            {participants.map((p) => {
              const key = p.email || p.whatsapp || p.name;
              const label = p.email || (p.whatsapp ? formatWhatsAppDisplay(p.whatsapp) : p.name);
              return (
                <span key={key} className="inline-flex items-center gap-1.5">
                  <span className="font-medium text-slate-800 dark:text-slate-200">{label}</span>
                  <button
                    type="button"
                    onClick={() => removeParticipant(key)}
                    aria-label={`Hapus ${label}`}
                    className="text-slate-400 hover:text-red-600"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </span>
              );
            })}
          </div>
        )}
      </div>

      {mode === 'record' && (
        <div className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-col items-center text-center">
            <div className="flex items-center gap-3">
              {recordingState === 'recording' && (
                <span className="h-2.5 w-2.5 rounded-full bg-red-600 animate-pulse" aria-hidden="true" />
              )}
              <span className="font-mono text-3xl font-semibold tracking-tight text-slate-900 tabular-nums dark:text-slate-100">
                {formatDuration(elapsedSeconds)}
              </span>
            </div>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              {recordingState === 'recording'
                ? 'Sedang merekam suara rapat...'
                : recordingState === 'paused'
                  ? 'Rekaman dijeda sementara'
                  : recordedBlob
                    ? 'Rekaman siap ditranskripsi dan diringkas'
                    : 'Tekan tombol Mulai Rekam untuk menangkap audio rapat'}
            </p>

            <canvas
              ref={canvasRef}
              width={640}
              height={88}
              className="mt-5 h-22 w-full max-w-2xl rounded-lg bg-slate-50 dark:bg-slate-950"
            />

            <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
              {recordingState === 'idle' ? (
                <button
                  type="button"
                  onClick={() => void startRecording()}
                  className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-5 py-2.5 text-sm font-medium text-white hover:bg-teal-800 transition-colors whitespace-nowrap shrink-0"
                >
                  <Mic className="h-4 w-4" />
                  <span>{recordedBlob ? 'Rekam Ulang' : 'Mulai Rekam'}</span>
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={pauseOrResumeRecording}
                    className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-sm font-medium text-slate-800 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  >
                    {recordingState === 'recording' ? (
                      <>
                        <Pause className="h-4 w-4" />
                        <span>Jeda</span>
                      </>
                    ) : (
                      <>
                        <Play className="h-4 w-4" />
                        <span>Lanjutkan</span>
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={stopRecording}
                    className="inline-flex items-center gap-2 rounded-lg bg-red-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-red-700 transition-colors whitespace-nowrap shrink-0"
                  >
                    <Square className="h-4 w-4" />
                    <span>Selesai Rekam</span>
                  </button>
                </>
              )}
            </div>

            {recordedUrl && recordingState === 'idle' && (
              <div className="mt-6 w-full max-w-xl border-t border-slate-200 pt-5 dark:border-slate-800">
                <audio controls src={recordedUrl} className="w-full" />
              </div>
            )}
          </div>
        </div>
      )}

      {mode === 'upload' && (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center dark:border-slate-700 dark:bg-slate-900">
          <FileAudio className="mx-auto h-9 w-9 text-teal-700 dark:text-teal-400" />
          <p className="mt-3 text-sm font-medium text-slate-900 dark:text-slate-100">
            Pilih berkas rekaman audio rapat
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Mendukung MP3, WAV, WebM, M4A, dan OGG (maks. 25 MB).
          </p>
          <label className="mt-4 inline-flex cursor-pointer items-center gap-2 rounded-lg bg-teal-700 px-4 py-2 text-xs font-medium text-white hover:bg-teal-800 transition-colors">
            <Upload className="h-3.5 w-3.5" />
            <span>Pilih Berkas Audio</span>
            <input
              type="file"
              accept="audio/*,video/webm"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0] ?? null;
                setUploadedFile(file);
                if (file && !title.trim()) {
                  setTitle(file.name.replace(/\.[^.]+$/, ''));
                }
              }}
            />
          </label>
          {uploadedFile && (
            <p className="mt-3 font-mono text-xs text-slate-700 dark:text-slate-300">
              {uploadedFile.name} · {(uploadedFile.size / (1024 * 1024)).toFixed(2)} MB
            </p>
          )}
        </div>
      )}

      {mode === 'text' && (
        <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <label
            htmlFor="manual-transcript-textarea"
            className="block text-xs font-medium text-slate-700 dark:text-slate-300"
          >
            Tempel atau Tulis Transkrip Rapat
          </label>
          <textarea
            id="manual-transcript-textarea"
            rows={8}
            value={manualTranscript}
            onChange={(e) => setManualTranscript(e.target.value)}
            placeholder="Tempel catatan mentah atau transkrip rapat di sini untuk diringkas menjadi poin penting dan tindak lanjut..."
            className="mt-2 w-full rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm leading-relaxed text-slate-900 focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          />
        </div>
      )}

      {errorMsg && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
          {errorMsg}
        </div>
      )}

      <div className="flex items-center justify-end gap-3 border-t border-slate-200 pt-5 dark:border-slate-800">
        {mode === 'text' ? (
          <button
            type="button"
            disabled={submitting || manualTranscript.trim().length < 15}
            onClick={() => void handleProcessManualText()}
            className="rounded-lg bg-teal-700 px-5 py-2.5 text-sm font-medium text-white hover:bg-teal-800 transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            {submitting
              ? 'Menyusun Ringkasan...'
              : isOnline
                ? 'Ringkas Menjadi Notulen'
                : 'Simpan ke Arsip Offline'}
          </button>
        ) : (
          <button
            type="button"
            disabled={
              submitting ||
              recordingState !== 'idle' ||
              (mode === 'record' ? !recordedBlob : !uploadedFile)
            }
            onClick={() => void handleProcessAudio()}
            className="rounded-lg bg-teal-700 px-5 py-2.5 text-sm font-medium text-white hover:bg-teal-800 transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            {submitting
              ? 'Mentranskripsi & Meringkas...'
              : isOnline
                ? 'Transkripsikan & Ringkas Otomatis'
                : 'Simpan ke Antrean Offline'}
          </button>
        )}
      </div>
    </div>
  );
};
