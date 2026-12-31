// Tonhöhenerkennung nach dem YIN-Verfahren.
export const freqToMidi = (f) => 69 + 12 * Math.log2(f / 440);
export const midiToFreq = (m) => 440 * 2 ** ((m - 69) / 12);

export function rms(buf) {
  let s = 0;
  for (const v of buf) s += v * v;
  return Math.sqrt(s / buf.length);
}

export function detectPitch(buf, rate, { min = 75, max = 1100, threshold = 0.15 } = {}) {
  const maxLag = Math.min(Math.floor(rate / min), Math.floor(buf.length / 2));
  const minLag = Math.max(2, Math.floor(rate / max));
  const win = buf.length - maxLag - 1;
  const d = new Float32Array(maxLag + 2);
  let sum = 0;
  d[0] = 1;
  for (let lag = 1; lag <= maxLag + 1; lag++) {
    let s = 0;
    for (let i = 0; i < win; i++) { const x = buf[i] - buf[i + lag]; s += x * x; }
    sum += s;
    d[lag] = sum > 0 ? (s * lag) / sum : 1;
  }
  for (let lag = minLag; lag <= maxLag; lag++) {
    if (d[lag] >= threshold) continue;
    while (lag < maxLag && d[lag + 1] < d[lag]) lag++;
    const a = d[lag - 1], b = d[lag], c = d[lag + 1];
    const den = a - 2 * b + c;
    return rate / (lag + (den > 0 ? (a - c) / (2 * den) : 0));
  }
  return null;
}
