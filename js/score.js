export const MAX = 10000;

// Abstand in Halbtönen ohne Rücksicht auf die Oktave (-6 .. 6)
export const pitchDiff = (a, b) => { const d = (((a - b) % 12) + 12) % 12; return d > 6 ? d - 12 : d; };

// Punkte für getroffene Töne. Braucht Noten.
export class NoteScorer {
  constructor(lines, tolerance = 1) {
    this.tolerance = tolerance;
    this.notes = lines.flatMap((l) => l.notes).filter((n) => n.type !== 'F' && n.end > n.start)
      .map((n) => ({ ...n, hit: 0, weight: (n.end - n.start) * (n.type === '*' || n.type === 'G' ? 2 : 1) }))
      .sort((a, b) => a.start - b.start);
    this.total = this.notes.reduce((s, n) => s + n.weight, 0);
  }
  reset() { for (const n of this.notes) n.hit = 0; }
  // t: Liedzeit des Messwerts, dt: Dauer, midi: Tonhöhe oder null
  add(t, dt, midi) {
    const n = this.notes.find((x) => t >= x.start && t < x.end);
    if (!n || midi == null) return { note: n ?? null, hit: false, midi };
    const diff = pitchDiff(midi, n.midi);
    const hit = n.type === 'R' || n.type === 'G' || Math.abs(diff) <= this.tolerance;
    if (hit) n.hit += dt;
    return { note: n, hit, midi: n.midi + diff };
  }
  get score() {
    if (!this.total) return 0;
    // 85 % einer Note reichen für volle Punkte: Einsatz und Silbenwechsel haben nie eine klare Tonhöhe.
    const got = this.notes.reduce((s, n) => s + n.weight * Math.min(1, n.hit / ((n.end - n.start) * 0.85)), 0);
    return Math.round((MAX * got) / this.total);
  }
}

// Schätzung ohne Noten: Wird im richtigen Moment gesungen, und stehen die Töne?
export class FreeScorer {
  constructor(lines, duration = 0) {
    this.timed = lines.length > 0;
    this.duration = duration;
    this.segs = lines.map((l) => ({ start: l.start, end: l.end, voiced: 0, steady: 0 }));
    if (!this.timed) this.setDuration(duration);
    this.recent = [];
  }
  setDuration(d) {
    if (this.timed || !(d > 0) || (d === this.duration && this.segs.length)) return;
    this.duration = d;
    this.segs = Array.from({ length: Math.ceil(d / 5) }, (_, i) => ({ start: i * 5, end: i * 5 + 5, voiced: 0, steady: 0 }));
  }
  reset() { this.recent = []; for (const s of this.segs) s.voiced = s.steady = 0; }
  add(t, dt, midi) {
    if (midi == null) { this.recent = []; return { note: null, hit: false, midi }; }
    this.recent.push({ t, midi });
    while (this.recent.length && t - this.recent[0].t > 0.2) this.recent.shift();
    const first = this.recent[0];
    const steady = t - first.t > 0.1 && this.recent.every((r) => Math.abs(r.midi - midi) < 0.5);
    const seg = this.segs.find((s) => t >= s.start && t < s.end);
    if (seg) { seg.voiced += dt; if (steady) seg.steady += dt; }
    return { note: null, hit: !!seg && steady, midi };
  }
  get score() {
    if (!this.segs.length) return 0;
    const got = this.segs.reduce((sum, s) => {
      const len = s.end - s.start;
      return sum + 0.5 * Math.min(1, s.voiced / (len * 0.5)) + 0.5 * Math.min(1, s.steady / (len * 0.35));
    }, 0);
    // Ohne Text ist unbekannt, wo Pausen sind: 60 % gesungene Abschnitte gelten als voll.
    return Math.round(MAX * Math.min(1, got / (this.segs.length * (this.timed ? 1 : 0.6))));
  }
}

export function verdict(score) {
  if (score >= 9000) return 'Superstar';
  if (score >= 7000) return 'Bühnenreif';
  if (score >= 5000) return 'Richtig gut';
  if (score >= 2500) return 'Schon warm gesungen';
  return 'Noch mal!';
}
