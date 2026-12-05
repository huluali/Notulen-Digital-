import type { ActionItem } from '../types/meeting';

export function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

export async function transcribeAudioOnServer(
  audioBlob: Blob,
  languageHint = 'Bahasa Indonesia'
): Promise<string> {
  const audioBase64 = await blobToBase64(audioBlob);
  const res = await fetch('/api/transcribe', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      audioBase64,
      mimeType: audioBlob.type || 'audio/webm',
      languageHint,
    }),
  });

  if (res.status === 413) {
    throw new Error(
      'Ukuran file audio terlalu besar untuk batas upload serverless Vercel (maksimal ~3,3 MB file / 4,5 MB payload). Rekam segmen lebih singkat atau gunakan file audio terkompresi (.mp3/.ogg/.webm).'
    );
  }

  const data = (await res.json().catch(() => ({}))) as {
    transcript?: string;
    error?: string;
  };

  if (!res.ok) {
    throw new Error(data.error || 'Gagal mentranskripsikan rekaman suara.');
  }

  return data.transcript || '';
}

export interface SummarizedMinutes {
  suggestedTitle: string;
  executiveSummary: string;
  keyPoints: string[];
  decisions: string[];
  actionItems: ActionItem[];
  topics: string[];
}

export async function summarizeTranscriptOnServer(
  transcript: string,
  meetingTitle?: string,
  participants?: string[]
): Promise<SummarizedMinutes> {
  const res = await fetch('/api/summarize', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      transcript,
      meetingTitle,
      participants,
    }),
  });

  const data = (await res.json().catch(() => ({}))) as Partial<SummarizedMinutes> & {
    error?: string;
  };

  if (!res.ok) {
    throw new Error(data.error || 'Gagal membuat ringkasan notulen.');
  }

  return {
    suggestedTitle: data.suggestedTitle || meetingTitle || 'Notulen Rapat',
    executiveSummary: data.executiveSummary || '',
    keyPoints: Array.isArray(data.keyPoints) ? data.keyPoints : [],
    decisions: Array.isArray(data.decisions) ? data.decisions : [],
    actionItems: Array.isArray(data.actionItems) ? data.actionItems : [],
    topics: Array.isArray(data.topics) ? data.topics : [],
  };
}
