import type { MeetingRecord } from '../types/meeting';

function formatMeetingDate(iso: string): string {
  try {
    return new Intl.DateTimeFormat('id-ID', {
      dateStyle: 'full',
      timeStyle: 'short',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function formatDuration(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function normalizeWhatsAppNumber(raw: string): string {
  const digits = raw.replace(/[^\d]/g, '');
  if (!digits) return '';
  if (digits.startsWith('0')) {
    return `62${digits.slice(1)}`;
  }
  if (digits.startsWith('8')) {
    return `62${digits}`;
  }
  return digits;
}

export function formatWhatsAppDisplay(raw: string): string {
  const norm = normalizeWhatsAppNumber(raw);
  if (!norm) return '';
  return `+${norm}`;
}

export function buildMeetingWhatsAppText(
  meeting: MeetingRecord,
  options: { includeActions?: boolean; includeAttendance?: boolean } = {}
): string {
  const { includeActions = true, includeAttendance = true } = options;
  const presentParticipants = meeting.participants.filter(
    (p) => p.attendanceStatus === 'present'
  );

  const blocks: string[] = [
    '*NOTULEN DIGITAL KUA SOMBA OPU*',
    `*${meeting.title}*`,
    `Tanggal: ${formatMeetingDate(meeting.dateISO)}`,
    `Durasi: ${formatDuration(meeting.durationSeconds)}`,
    '',
    '*Ringkasan Eksekutif*',
    meeting.executiveSummary || 'Belum ada ringkasan.',
  ];

  if (meeting.keyPoints.length > 0) {
    blocks.push('', '*Poin-Poin Penting*');
    meeting.keyPoints.forEach((pt, idx) => blocks.push(`${idx + 1}. ${pt}`));
  }

  if (meeting.decisions.length > 0) {
    blocks.push('', '*Keputusan Rapat*');
    meeting.decisions.forEach((dec, idx) => blocks.push(`• ${dec}`));
  }

  if (includeActions && meeting.actionItems.length > 0) {
    blocks.push('', '*Daftar Tindak Lanjut*');
    meeting.actionItems.forEach((item) => {
      const icon = item.completed ? '[Selesai]' : '[Terbuka]';
      blocks.push(`• ${icon} ${item.task} — PIC: *${item.owner}* (${item.dueDate})`);
    });
  }

  if (includeAttendance && presentParticipants.length > 0) {
    blocks.push('', `*Daftar Hadir (${presentParticipants.length} peserta)*`);
    presentParticipants.forEach((p, idx) => {
      const rolePart = p.role ? ` (${p.role})` : '';
      blocks.push(`${idx + 1}. ${p.name || p.email}${rolePart}`);
    });
  }

  if (meeting.manualNotes.trim()) {
    blocks.push('', '*Catatan Tambahan*', meeting.manualNotes.trim());
  }

  return blocks.join('\n');
}

export function buildMeetingPlainText(meeting: MeetingRecord): string {
  const presentList = meeting.participants.filter(
    (p) => p.attendanceStatus === 'present'
  );
  const lines: string[] = [
    'NOTULEN DIGITAL KUA KECAMATAN SOMBA OPU',
    `Agenda Rapat: ${meeting.title}`,
    `Tanggal & Waktu: ${formatMeetingDate(meeting.dateISO)}`,
    `Durasi Rekaman: ${formatDuration(meeting.durationSeconds)}`,
    meeting.calendarLocation ? `Lokasi / Tautan: ${meeting.calendarLocation}` : '',
    meeting.participants.length > 0
      ? `Peserta: ${meeting.participants.map((p) => (p.name ? `${p.name}${p.email ? ` <${p.email}>` : ''}` : p.email)).join(', ')}`
      : '',
    presentList.length > 0
      ? `Kehadiran Digital: ${presentList.length} dari ${meeting.participants.length} peserta hadir`
      : '',
    '',
    'RINGKASAN EKSEKUTIF',
    meeting.executiveSummary || 'Belum ada ringkasan.',
    '',
  ];

  if (meeting.keyPoints.length > 0) {
    lines.push('POIN-POIN PENTING');
    meeting.keyPoints.forEach((pt, idx) => lines.push(`${idx + 1}. ${pt}`));
    lines.push('');
  }

  if (meeting.decisions.length > 0) {
    lines.push('KEPUTUSAN RAPAT');
    meeting.decisions.forEach((dec, idx) => lines.push(`${idx + 1}. ${dec}`));
    lines.push('');
  }

  if (meeting.actionItems.length > 0) {
    lines.push('TINDAK LANJUT (ACTION ITEMS)');
    meeting.actionItems.forEach((item, idx) => {
      const mark = item.completed ? '[Selesai]' : '[Terbuka]';
      lines.push(`${idx + 1}. ${mark} ${item.task} — PIC: ${item.owner} (Tenggat: ${item.dueDate})`);
    });
    lines.push('');
  }

  if (meeting.manualNotes.trim()) {
    lines.push('CATATAN TAMBAHAN');
    lines.push(meeting.manualNotes.trim());
    lines.push('');
  }

  if (meeting.transcript.trim()) {
    lines.push('TRANSKRIP LENGKAP');
    lines.push(meeting.transcript.trim());
  }

  return lines.filter((line, i, arr) => !(line === '' && arr[i - 1] === '')).join('\n');
}

export function buildMeetingMarkdown(meeting: MeetingRecord): string {
  const md: string[] = [
    `# ${meeting.title}`,
    '',
    '_Notulen Digital KUA Kecamatan Somba Opu_',
    '',
    `- **Tanggal:** ${formatMeetingDate(meeting.dateISO)}`,
    `- **Durasi:** ${formatDuration(meeting.durationSeconds)}`,
    meeting.calendarLocation ? `- **Lokasi:** ${meeting.calendarLocation}` : '',
    meeting.participants.length > 0
      ? `- **Peserta:** ${meeting.participants.map((p) => (p.name ? `${p.name} (${p.email})` : p.email)).join(', ')}`
      : '',
    '',
    '## Ringkasan Eksekutif',
    meeting.executiveSummary || '_Belum ada ringkasan._',
    '',
  ];

  if (meeting.keyPoints.length > 0) {
    md.push('## Poin-Poin Penting');
    meeting.keyPoints.forEach((p) => md.push(`- ${p}`));
    md.push('');
  }

  if (meeting.decisions.length > 0) {
    md.push('## Keputusan Rapat');
    meeting.decisions.forEach((d) => md.push(`- ${d}`));
    md.push('');
  }

  if (meeting.actionItems.length > 0) {
    md.push('## Daftar Tindak Lanjut');
    md.push('| Status | Tugas | Penanggung Jawab | Tenggat |');
    md.push('| --- | --- | --- | --- |');
    meeting.actionItems.forEach((a) => {
      md.push(`| ${a.completed ? 'Selesai' : 'Terbuka'} | ${a.task.replace(/\|/g, '/')} | ${a.owner} | ${a.dueDate} |`);
    });
    md.push('');
  }

  const presentMd = meeting.participants.filter(
    (p) => p.attendanceStatus === 'present'
  );
  if (presentMd.length > 0) {
    md.push('## Daftar Hadir Digital');
    md.push('| Nama | Jabatan | Email / WhatsApp | Waktu Check-in |');
    md.push('| --- | --- | --- | --- |');
    presentMd.forEach((p) => {
      const contact = [p.email, p.whatsapp ? formatWhatsAppDisplay(p.whatsapp) : '']
        .filter(Boolean)
        .join(' / ');
      const time = p.checkedInAt
        ? new Intl.DateTimeFormat('id-ID', { timeStyle: 'short' }).format(
            new Date(p.checkedInAt)
          )
        : '-';
      md.push(`| ${p.name || '-'} | ${p.role || '-'} | ${contact || '-'} | ${time} |`);
    });
    md.push('');
  }

  if (meeting.manualNotes.trim()) {
    md.push('## Catatan Tambahan');
    md.push(meeting.manualNotes.trim());
    md.push('');
  }

  if (meeting.transcript.trim()) {
    md.push('## Transkrip Lengkap');
    md.push(meeting.transcript.trim());
  }

  return md.filter(Boolean).join('\n');
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function buildMeetingWordDocHtml(meeting: MeetingRecord): string {
  const actionRows = meeting.actionItems
    .map(
      (item) => `
      <tr>
        <td style="border:1px solid #cbd5e1;padding:6px 10px;">${item.completed ? 'Selesai' : 'Terbuka'}</td>
        <td style="border:1px solid #cbd5e1;padding:6px 10px;">${escapeHtml(item.task)}</td>
        <td style="border:1px solid #cbd5e1;padding:6px 10px;">${escapeHtml(item.owner)}</td>
        <td style="border:1px solid #cbd5e1;padding:6px 10px;">${escapeHtml(item.dueDate)}</td>
      </tr>`
    )
    .join('');

  return `<!DOCTYPE html>
<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" lang="id">
<head>
<meta charset="utf-8" />
<title>${escapeHtml(meeting.title)}</title>
<style>
  body { font-family: Calibri, Arial, sans-serif; color: #0f172a; line-height: 1.5; margin: 28px; }
  .inst-header { border-bottom: 2px solid #0f766e; padding-bottom: 10px; margin-bottom: 18px; }
  .inst-kicker { color: #0f766e; font-size: 9.5pt; font-weight: bold; letter-spacing: 0.04em; text-transform: uppercase; margin: 0; }
  .inst-name { color: #0f172a; font-size: 13pt; font-weight: bold; margin: 2px 0 0; }
  h1 { color: #0f766e; font-size: 18pt; margin-bottom: 6px; }
  h2 { color: #1e293b; font-size: 13pt; margin-top: 18px; border-bottom: 1px solid #e2e8f0; padding-bottom: 4px; }
  p, li { font-size: 10.5pt; }
  .meta { color: #475569; font-size: 10pt; margin-bottom: 16px; }
  table { border-collapse: collapse; width: 100%; margin-top: 8px; }
  th { background: #f1f5f9; text-align: left; border: 1px solid #cbd5e1; padding: 6px 10px; font-size: 10pt; }
</style>
</head>
<body>
  <div class="inst-header">
    <p class="inst-kicker">Notulen Digital Resmi</p>
    <p class="inst-name">Kantor Urusan Agama (KUA) Kecamatan Somba Opu</p>
  </div>
  <h1>${escapeHtml(meeting.title)}</h1>
  <div class="meta">
    Tanggal: ${escapeHtml(formatMeetingDate(meeting.dateISO))} &middot; Durasi: ${escapeHtml(formatDuration(meeting.durationSeconds))}
    ${meeting.participants.length > 0 ? `<br/>Peserta: ${escapeHtml(meeting.participants.map((p) => p.name || p.email).join(', '))}` : ''}
  </div>
  <h2>Ringkasan Eksekutif</h2>
  <p>${escapeHtml(meeting.executiveSummary || 'Belum ada ringkasan.')}</p>
  ${
    meeting.keyPoints.length > 0
      ? `<h2>Poin-Poin Penting</h2><ul>${meeting.keyPoints.map((p) => `<li>${escapeHtml(p)}</li>`).join('')}</ul>`
      : ''
  }
  ${
    meeting.decisions.length > 0
      ? `<h2>Keputusan Rapat</h2><ul>${meeting.decisions.map((d) => `<li>${escapeHtml(d)}</li>`).join('')}</ul>`
      : ''
  }
  ${
    meeting.actionItems.length > 0
      ? `<h2>Daftar Tindak Lanjut</h2>
         <table>
           <thead><tr><th>Status</th><th>Tugas</th><th>Penanggung Jawab</th><th>Tenggat</th></tr></thead>
           <tbody>${actionRows}</tbody>
         </table>`
      : ''
  }
  ${
    meeting.participants.some((p) => p.attendanceStatus === 'present')
      ? `<h2>Daftar Hadir Digital</h2>
         <table>
           <thead><tr><th>Nama</th><th>Jabatan</th><th>Email / WhatsApp</th><th>Waktu Check-in</th></tr></thead>
           <tbody>${meeting.participants
             .filter((p) => p.attendanceStatus === 'present')
             .map(
               (p) => `<tr>
                 <td style="border:1px solid #cbd5e1;padding:6px 10px;">${escapeHtml(p.name || '-')}</td>
                 <td style="border:1px solid #cbd5e1;padding:6px 10px;">${escapeHtml(p.role || '-')}</td>
                 <td style="border:1px solid #cbd5e1;padding:6px 10px;">${escapeHtml([p.email, p.whatsapp ? formatWhatsAppDisplay(p.whatsapp) : ''].filter(Boolean).join(' / ') || '-')}</td>
                 <td style="border:1px solid #cbd5e1;padding:6px 10px;">${p.checkedInAt ? escapeHtml(new Intl.DateTimeFormat('id-ID', { timeStyle: 'short' }).format(new Date(p.checkedInAt))) : '-'}</td>
               </tr>`
             )
             .join('')}</tbody>
         </table>`
      : ''
  }
  ${
    meeting.manualNotes.trim()
      ? `<h2>Catatan Tambahan</h2><p>${escapeHtml(meeting.manualNotes).replace(/\n/g, '<br/>')}</p>`
      : ''
  }
  ${
    meeting.transcript.trim()
      ? `<h2>Transkrip Lengkap</h2><p>${escapeHtml(meeting.transcript).replace(/\n/g, '<br/>')}</p>`
      : ''
  }
</body>
</html>`;
}

function triggerDownload(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function slugifyTitle(title: string): string {
  return (
    title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 50) || 'notulen-rapat'
  );
}

export type ExportFormat = 'md' | 'txt' | 'doc' | 'json' | 'pdf';

export function exportMeetingDocument(
  meeting: MeetingRecord,
  format: ExportFormat
): void {
  const baseName = `${slugifyTitle(meeting.title)}-${meeting.dateISO.slice(0, 10)}`;

  if (format === 'pdf') {
    window.print();
    return;
  }
  if (format === 'md') {
    triggerDownload(`${baseName}.md`, buildMeetingMarkdown(meeting), 'text/markdown;charset=utf-8');
    return;
  }
  if (format === 'txt') {
    triggerDownload(`${baseName}.txt`, buildMeetingPlainText(meeting), 'text/plain;charset=utf-8');
    return;
  }
  if (format === 'doc') {
    triggerDownload(`${baseName}.doc`, buildMeetingWordDocHtml(meeting), 'application/msword;charset=utf-8');
    return;
  }
  if (format === 'json') {
    triggerDownload(`${baseName}.json`, JSON.stringify(meeting, null, 2), 'application/json;charset=utf-8');
  }
}
