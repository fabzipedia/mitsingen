// Zeitgestempelter Liedtext (LRC) -> [{start, end, text}]
export function parseLrc(text) {
  const marks = [];
  for (const raw of String(text ?? '').split(/\r?\n/)) {
    const stamps = [...raw.matchAll(/\[(\d+):(\d+(?:[.:]\d+)?)\]/g)];
    const words = raw.replace(/\[[^\]]*\]/g, '').trim();
    for (const s of stamps) marks.push({ start: +s[1] * 60 + parseFloat(s[2].replace(':', '.')), text: words });
  }
  marks.sort((a, b) => a.start - b.start);
  return marks
    .map((m, i) => ({ ...m, end: Math.min(marks[i + 1]?.start ?? Infinity, m.start + 8) }))
    .filter((m) => m.text && m.end > m.start);
}

// "Artist - Song (Karaoke Version) [HD]" -> "Artist - Song"
export function cleanTitle(title) {
  const t = String(title)
    .replace(/[([][^)\]]*(karaoke|official|lyrics?|video|audio|instrumental|version|remaster|hd|4k)[^)\]]*[)\]]/gi, ' ')
    .replace(/\b(karaoke|instrumental|official (music )?video|lyrics?|with lyrics|sing king)\b/gi, ' ')
    .replace(/[|•].*$/, ' ')
    .replace(/\s+/g, ' ').replace(/^[\s\-–]+|[\s\-–]+$/g, '');
  return t || String(title).trim();
}
