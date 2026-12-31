// Liest UltraStar-Textdateien. Alle Zeiten im Ergebnis sind Sekunden ab Liedbeginn.
const num = (s) => parseFloat(String(s ?? '').replace(',', '.')) || 0;

export function decodeText(buffer) {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buffer);
  } catch {
    return new TextDecoder('windows-1252').decode(buffer); // viele ältere Dateien
  }
}

export function youtubeId(text) {
  const s = String(text ?? '').trim();
  const m = s.match(/(?:youtu\.be\/|\/(?:embed|shorts|live)\/|(?:^|[?&,\s])v=)([\w-]{11})(?![\w-])/);
  return m ? m[1] : null;
}

export function parseUltraStar(text) {
  const head = {};
  const lines = [];
  let line = [];
  let base = 0; // Bezugspunkt für #RELATIVE:YES
  let voice = 1;
  const flush = () => { if (line.length) lines.push(line); line = []; };

  for (const raw of text.replace(/^\uFEFF/, '').split(/\r\n|\r|\n/)) {
    if (raw.startsWith('#')) {
      const i = raw.indexOf(':');
      if (i > 0) head[raw.slice(1, i).trim().toUpperCase()] = raw.slice(i + 1).trim();
      continue;
    }
    const p = raw.match(/^P\s*(\d)/);
    if (p) { flush(); voice = +p[1]; base = 0; continue; }
    if (/^E\s*$/.test(raw)) break;
    if (voice !== 1) continue; // Duette: im Prototyp nur die erste Stimme
    const brk = raw.match(/^-\s*(-?\d+)(?:\s+(-?\d+))?/);
    if (brk) {
      flush();
      if (/^yes$/i.test(head.RELATIVE ?? '')) base += +(brk[2] ?? brk[1]);
      continue;
    }
    const n = raw.match(/^([:*FRG])\s*(-?\d+)\s+(\d+)\s+(-?\d+)(?: (.*))?$/);
    if (n) line.push({ type: n[1], beat: base + +n[2], beats: +n[3], midi: 60 + +n[4], text: n[5] ?? '' });
  }
  flush();

  const bpm = num(head.BPM);
  if (!(bpm > 0)) throw new Error('In der Datei fehlt eine gültige #BPM-Angabe.');
  if (!lines.length) throw new Error('In der Datei stehen keine Noten.');
  const beat = 60 / (bpm * 4);
  const gap = num(head.GAP) / 1000;
  const timed = lines.map((l) => {
    const notes = l.map((n) => ({
      type: n.type, midi: n.midi, text: n.text,
      start: gap + n.beat * beat, end: gap + (n.beat + n.beats) * beat,
    }));
    return { start: notes[0].start, end: notes.at(-1).end, notes };
  });
  return {
    title: head.TITLE || 'Ohne Titel',
    artist: head.ARTIST || '',
    videoId: youtubeId(head.VIDEOURL) || youtubeId(head.VIDEO),
    videoGap: num(head.VIDEOGAP),
    duet: voice > 1,
    lines: timed,
  };
}
