import { GoogleGenAI, Type } from '@google/genai';
import crypto from 'crypto';
import 'dotenv/config';
import express, { Request, Response } from 'express';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

const ALLOWED_AUDIO_MIME_PREFIXES = [
  'audio/',
  'video/webm',
  'application/ogg',
];

function isValidAudioMimeType(mimeType: string): boolean {
  const normalized = mimeType.toLowerCase().split(';')[0].trim();
  return ALLOWED_AUDIO_MIME_PREFIXES.some((prefix) =>
    normalized.startsWith(prefix)
  );
}

function normalizeGeminiError(error: unknown): { status: number; message: string } {
  const msg = error instanceof Error ? error.message : String(error);
  if (msg.includes('API_KEY_INVALID') || msg.includes('PERMISSION_DENIED') || msg.includes('403')) {
    return {
      status: 403,
      message: 'Akses Gemini API ditolak. Periksa pengaturan GEMINI_API_KEY di panel Settings > Secrets.',
    };
  }
  if (msg.includes('RESOURCE_EXHAUSTED') || msg.includes('429')) {
    return {
      status: 429,
      message: 'Kuota permintaan AI sementara penuh. Silakan coba lagi beberapa saat lagi.',
    };
  }
  if (msg.includes('NOT_FOUND') || msg.includes('404')) {
    return {
      status: 404,
      message: 'Model AI yang diminta tidak ditemukan atau belum tersedia.',
    };
  }
  return {
    status: 500,
    message: msg || 'Terjadi kesalahan saat memproses permintaan AI.',
  };
}

interface ServerAttendanceEntry {
  id: string;
  name: string;
  role: string;
  email: string;
  whatsapp: string;
  signatureDataUrl?: string;
  checkedInAt: string;
}

interface ServerAttendanceSession {
  sessionId: string;
  hostToken: string;
  meetingId: string;
  meetingTitle: string;
  dateISO: string;
  pinCode?: string;
  active: boolean;
  entries: ServerAttendanceEntry[];
  createdAt: number;
  expiresAt: number;
}

const attendanceSessions = new Map<string, ServerAttendanceSession>();

function pruneExpiredSessions() {
  const now = Date.now();
  for (const [id, session] of attendanceSessions.entries()) {
    if (session.expiresAt < now) {
      attendanceSessions.delete(id);
    }
  }
}

function safeEqualString(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

async function startServer() {
  const app = express();

  app.use(express.json({ limit: '35mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      hasGeminiKey: Boolean(process.env.GEMINI_API_KEY),
    });
  });

  app.post('/api/transcribe', async (req: Request, res: Response) => {
    try {
      if (!process.env.GEMINI_API_KEY) {
        return res.status(503).json({
          error: 'GEMINI_API_KEY belum dikonfigurasi pada server. Tambahkan kunci di Settings > Secrets.',
        });
      }

      const { audioBase64, mimeType, languageHint } = req.body as {
        audioBase64?: unknown;
        mimeType?: unknown;
        languageHint?: unknown;
      };

      if (typeof audioBase64 !== 'string' || audioBase64.trim().length < 16) {
        return res.status(400).json({ error: 'Data rekaman audio tidak valid atau terlalu pendek.' });
      }

      const rawMime = typeof mimeType === 'string' && mimeType.trim() ? mimeType.trim() : 'audio/webm';
      if (!isValidAudioMimeType(rawMime)) {
        return res.status(400).json({ error: 'Format mimeType audio tidak didukung.' });
      }

      const cleanMime = rawMime.split(';')[0].trim();
      const langNote =
        typeof languageHint === 'string' && languageHint.trim()
          ? languageHint.trim()
          : 'Bahasa Indonesia (atau sesuai bahasa pembicara)';

      const response = await ai.models.generateContent({
        model: 'gemini-3.5-transcribe',
        contents: {
          parts: [
            {
              inlineData: {
                mimeType: cleanMime,
                data: audioBase64,
              },
            },
            {
              text: `Transkripsikan rekaman rapat ini secara akurat dan rapi dalam ${langNote}. Jika ada pergantian pembicara atau jeda topik yang jelas, pisahkan per paragraf dan berikan label pembicara bila terdengar jelas (misalnya Pembicara 1, Pembicara 2). Jangan mengarang konten yang tidak terdengar.`,
            },
          ],
        },
      });

      const transcript = (response.text ?? '').trim();
      if (!transcript) {
        return res.status(422).json({
          error: 'Tidak ada suara ucapan yang terdeteksi dari rekaman ini.',
        });
      }

      return res.json({ transcript });
    } catch (error) {
      const normalized = normalizeGeminiError(error);
      return res.status(normalized.status).json({ error: normalized.message });
    }
  });

  app.post('/api/summarize', async (req: Request, res: Response) => {
    try {
      if (!process.env.GEMINI_API_KEY) {
        return res.status(503).json({
          error: 'GEMINI_API_KEY belum dikonfigurasi pada server. Tambahkan kunci di Settings > Secrets.',
        });
      }

      const { transcript, meetingTitle, participants } = req.body as {
        transcript?: unknown;
        meetingTitle?: unknown;
        participants?: unknown;
      };

      if (typeof transcript !== 'string' || transcript.trim().length < 10) {
        return res.status(400).json({ error: 'Teks transkrip terlalu singkat untuk diringkas.' });
      }

      const safeTitle = typeof meetingTitle === 'string' ? meetingTitle.trim().slice(0, 180) : '';
      const safeParticipants = Array.isArray(participants)
        ? participants
            .filter((p): p is string => typeof p === 'string' && p.trim().length > 0)
            .slice(0, 30)
        : [];

      const prompt = [
        'Analisis transkrip rapat berikut dan susun notulen terstruktur dalam Bahasa Indonesia yang profesional, ringkas, dan jelas.',
        safeTitle ? `Judul rapat: ${safeTitle}` : '',
        safeParticipants.length > 0 ? `Daftar peserta: ${safeParticipants.join(', ')}` : '',
        '',
        'Transkrip Rapat:',
        transcript.trim().slice(0, 120000),
      ]
        .filter(Boolean)
        .join('\n');

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: prompt,
        config: {
          systemInstruction:
            'Anda adalah asisten notulis profesional. Ekstrak fakta, keputusan, dan tindak lanjut secara akurat dari transkrip tanpa menambahkan asumsi di luar konteks rapat.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              suggestedTitle: {
                type: Type.STRING,
                description: 'Judul rapat yang ringkas dan deskriptif jika belum ada.',
              },
              executiveSummary: {
                type: Type.STRING,
                description: 'Ringkasan eksekutif 2-4 kalimat yang merangkum tujuan dan hasil utama rapat.',
              },
              keyPoints: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
                description: 'Daftar poin-poin pembahasan penting selama rapat.',
              },
              decisions: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
                description: 'Daftar keputusan final yang disepakati peserta rapat.',
              },
              actionItems: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    task: { type: Type.STRING, description: 'Deskripsi tugas atau tindak lanjut.' },
                    owner: { type: Type.STRING, description: 'Penanggung jawab (PIC) atau "Tim" jika tidak disebut.' },
                    dueDate: { type: Type.STRING, description: 'Tenggat waktu jika disebut, atau "Menunggu konfirmasi".' },
                  },
                },
                description: 'Daftar rencana tindak lanjut beserta penanggung jawab.',
              },
              topics: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
                description: '3-5 topik atau kata kunci utama rapat.',
              },
            },
          },
        },
      });

      const rawJson = (response.text ?? '{}').trim();
      const parsed = JSON.parse(rawJson) as {
        suggestedTitle?: string;
        executiveSummary?: string;
        keyPoints?: string[];
        decisions?: string[];
        actionItems?: Array<{ task?: string; owner?: string; dueDate?: string }>;
        topics?: string[];
      };

      return res.json({
        suggestedTitle: parsed.suggestedTitle || safeTitle || 'Notulen Rapat',
        executiveSummary: parsed.executiveSummary || '',
        keyPoints: Array.isArray(parsed.keyPoints) ? parsed.keyPoints : [],
        decisions: Array.isArray(parsed.decisions) ? parsed.decisions : [],
        actionItems: Array.isArray(parsed.actionItems)
          ? parsed.actionItems.map((item, idx) => ({
              id: `act-${Date.now()}-${idx}`,
              task: item.task || '',
              owner: item.owner || 'Belum ditentukan',
              dueDate: item.dueDate || 'Fleksibel',
              completed: false,
            }))
          : [],
        topics: Array.isArray(parsed.topics) ? parsed.topics : [],
      });
    } catch (error) {
      const normalized = normalizeGeminiError(error);
      return res.status(normalized.status).json({ error: normalized.message });
    }
  });

  // Digital Attendance Session Endpoints
  app.post('/api/attendance/session', (req: Request, res: Response) => {
    pruneExpiredSessions();
    const { meetingId, meetingTitle, dateISO, pinCode } = req.body as {
      meetingId?: unknown;
      meetingTitle?: unknown;
      dateISO?: unknown;
      pinCode?: unknown;
    };

    if (typeof meetingId !== 'string' || typeof meetingTitle !== 'string' || !meetingTitle.trim()) {
      return res.status(400).json({ error: 'Judul dan ID rapat diperlukan untuk membuka sesi absensi.' });
    }

    const sessionId = crypto.randomBytes(6).toString('hex');
    const hostToken = crypto.randomBytes(16).toString('hex');
    const cleanPin =
      typeof pinCode === 'string' && pinCode.trim().length > 0
        ? pinCode.trim().slice(0, 12)
        : undefined;

    const now = Date.now();
    const session: ServerAttendanceSession = {
      sessionId,
      hostToken,
      meetingId: meetingId.slice(0, 80),
      meetingTitle: meetingTitle.trim().slice(0, 180),
      dateISO: typeof dateISO === 'string' ? dateISO : new Date().toISOString(),
      pinCode: cleanPin,
      active: true,
      entries: [],
      createdAt: now,
      expiresAt: now + 24 * 60 * 60 * 1000,
    };

    attendanceSessions.set(sessionId, session);
    return res.json({
      sessionId,
      hostToken,
      pinRequired: Boolean(cleanPin),
      active: true,
    });
  });

  app.get('/api/attendance/session/:sessionId', (req: Request, res: Response) => {
    pruneExpiredSessions();
    const session = attendanceSessions.get(req.params.sessionId);
    if (!session) {
      return res.status(404).json({ error: 'Sesi absensi tidak ditemukan atau sudah kedaluwarsa.' });
    }
    return res.json({
      sessionId: session.sessionId,
      meetingTitle: session.meetingTitle,
      dateISO: session.dateISO,
      pinRequired: Boolean(session.pinCode),
      active: session.active,
    });
  });

  app.post('/api/attendance/session/:sessionId/checkin', (req: Request, res: Response) => {
    pruneExpiredSessions();
    const session = attendanceSessions.get(req.params.sessionId);
    if (!session) {
      return res.status(404).json({ error: 'Sesi absensi tidak ditemukan atau sudah kedaluwarsa.' });
    }
    if (!session.active) {
      return res.status(403).json({ error: 'Sesi absensi untuk rapat ini sudah ditutup oleh penyelenggara.' });
    }

    const { name, role, email, whatsapp, signatureDataUrl, pinCode } = req.body as {
      name?: unknown;
      role?: unknown;
      email?: unknown;
      whatsapp?: unknown;
      signatureDataUrl?: unknown;
      pinCode?: unknown;
    };

    if (session.pinCode) {
      const providedPin = typeof pinCode === 'string' ? pinCode.trim() : '';
      if (!providedPin || !safeEqualString(providedPin, session.pinCode)) {
        return res.status(403).json({ error: 'PIN absensi tidak sesuai.' });
      }
    }

    if (typeof name !== 'string' || name.trim().length < 2) {
      return res.status(400).json({ error: 'Nama lengkap peserta wajib diisi.' });
    }

    const cleanEmail = typeof email === 'string' ? email.trim().slice(0, 120) : '';
    const cleanRole = typeof role === 'string' ? role.trim().slice(0, 80) : '';
    const rawWa = typeof whatsapp === 'string' ? whatsapp.replace(/[^\d]/g, '') : '';
    const cleanWa = rawWa.startsWith('0')
      ? `62${rawWa.slice(1)}`
      : rawWa.startsWith('8')
        ? `62${rawWa}`
        : rawWa.slice(0, 16);

    let safeSignature: string | undefined;
    if (
      typeof signatureDataUrl === 'string' &&
      signatureDataUrl.startsWith('data:image/png;base64,') &&
      signatureDataUrl.length <= 220000
    ) {
      safeSignature = signatureDataUrl;
    }

    const entry: ServerAttendanceEntry = {
      id: `att-${crypto.randomBytes(4).toString('hex')}`,
      name: name.trim().slice(0, 100),
      role: cleanRole,
      email: cleanEmail,
      whatsapp: cleanWa,
      signatureDataUrl: safeSignature,
      checkedInAt: new Date().toISOString(),
    };

    session.entries.push(entry);
    return res.json({
      ok: true,
      entry: {
        id: entry.id,
        name: entry.name,
        checkedInAt: entry.checkedInAt,
      },
    });
  });

  app.get('/api/attendance/session/:sessionId/entries', (req: Request, res: Response) => {
    pruneExpiredSessions();
    const session = attendanceSessions.get(req.params.sessionId);
    if (!session) {
      return res.status(404).json({ error: 'Sesi absensi tidak ditemukan.' });
    }
    const token = req.header('x-host-token') || '';
    if (!token || !safeEqualString(token, session.hostToken)) {
      return res.status(403).json({ error: 'Token penyelenggara tidak valid.' });
    }
    return res.json({
      sessionId: session.sessionId,
      active: session.active,
      entries: session.entries,
    });
  });

  app.delete('/api/attendance/session/:sessionId', (req: Request, res: Response) => {
    const session = attendanceSessions.get(req.params.sessionId);
    if (!session) {
      return res.status(404).json({ error: 'Sesi absensi tidak ditemukan.' });
    }
    const token = req.header('x-host-token') || '';
    if (!token || !safeEqualString(token, session.hostToken)) {
      return res.status(403).json({ error: 'Token penyelenggara tidak valid.' });
    }
    session.active = false;
    return res.json({ ok: true });
  });

  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Notula server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
