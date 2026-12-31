// Der YouTube-Player meldet seine Position nur in groben Schritten. Diese Uhr läuft dazwischen
// gleichmäßig weiter und bleibt stehen, wenn das Video puffert.
export class MediaClock {
  constructor() { this.reset(); }
  reset() { this.raw = null; this.pos = 0; this.at = 0; this.seen = 0; this.running = false; }
  // raw: gemeldete Sekunden, now: Millisekunden
  update(raw, playing, now) {
    if (raw !== this.raw) {
      const est = this.time(now);
      const err = raw - est;
      this.pos = this.raw === null || !this.running || Math.abs(err) > 0.3 ? raw : est + err * 0.1;
      this.at = now;
      this.raw = raw;
      this.seen = now;
    }
    const run = playing && now - this.seen < 1000;
    if (run !== this.running) { this.pos = this.time(now); this.at = now; this.running = run; }
  }
  time(now) { return this.running ? this.pos + (now - this.at) / 1000 : this.pos; }
}

// Uhrenabgleich Handy -> TV: Die Messung mit der kürzesten Laufzeit ist die genaueste.
export class ClockSync {
  constructor() { this.samples = []; }
  add(sent, remote, received) {
    this.samples.push({ rtt: received - sent, offset: remote - (sent + received) / 2 });
    if (this.samples.length > 12) this.samples.shift();
  }
  get offset() {
    if (!this.samples.length) return null;
    return this.samples.reduce((a, b) => (b.rtt < a.rtt ? b : a)).offset;
  }
}

// Verzögerung aus gemessenen Testtönen: Median, nur wenn die Werte zusammenpassen.
export function latencyFrom(delays) {
  if (delays.length < 3) return null;
  const s = [...delays].sort((a, b) => a - b);
  const mid = s[Math.floor(s.length / 2)];
  return s.filter((d) => Math.abs(d - mid) <= 60).length >= 3 ? Math.round(mid) : null;
}
