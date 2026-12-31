import test from 'node:test';
import assert from 'node:assert/strict';
import { parseUltraStar, youtubeId, decodeText } from '../js/ultrastar.js';
import { parseLrc, cleanTitle } from '../js/lrc.js';
import { detectPitch, freqToMidi, midiToFreq } from '../js/pitch.js';
import { NoteScorer, FreeScorer, pitchDiff } from '../js/score.js';
import { MediaClock, ClockSync, latencyFrom } from '../js/clock.js';
import { searchError } from '../js/search-error.js';
import { DEMO } from '../js/demo.js';

const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, `${a} ≈ ${b}`);

test('UltraStar: Zeiten, Tonhöhe, Umlaute, relatives Format', () => {
  const s = parseUltraStar('#TITLE:T\r\n#ARTIST:A\r\n#BPM:150,0\r\n#GAP:1000\r\n#VIDEO:a=x,v=abcdefghijk,co=y\r\n#VIDEOGAP:0,5\r\n: 0 4 -3 Hal\r\n* 4 2 0 lo \r\n- 8\r\nF 10 5 2 Welt\r\nE\r\n: 99 1 1 nein');
  assert.equal(s.videoId, 'abcdefghijk');
  assert.equal(s.videoGap, 0.5);
  assert.equal(s.lines.length, 2);
  near(s.lines[0].notes[1].start, 1.4);
  assert.equal(s.lines[0].notes[0].midi, 57);
  assert.equal(s.lines[0].notes[1].text, 'lo ');
  const r = parseUltraStar('#BPM:150\n#RELATIVE:yes\n: 0 4 0 a\n- 8 10\n: 0 4 0 b\nE');
  near(r.lines[1].start, 1);
  const d = parseUltraStar('#BPM:150\nP1\n: 0 4 0 a\nP2\n: 0 4 5 b\nE');
  assert.equal(d.lines.length, 1);
  assert.equal(d.duet, true);
  assert.equal(decodeText(new Uint8Array([0x4b, 0xf6, 0x70, 0x66])), 'Köpf');
  assert.throws(() => parseUltraStar('hallo'), /BPM/);
  assert.equal(parseUltraStar(DEMO).lines.length, 5);
});

test('YouTube-Links', () => {
  for (const u of ['https://www.youtube.com/watch?v=abcdefghijk&t=3', 'https://youtu.be/abcdefghijk?si=1', 'https://m.youtube.com/watch?a=b&v=abcdefghijk', 'https://youtube.com/shorts/abcdefghijk']) assert.equal(youtubeId(u), 'abcdefghijk');
  assert.equal(youtubeId('Bohemian Rhapsody'), null);
  assert.equal(youtubeId('elevenchars'), null);
});

test('LRC und Titel', () => {
  const l = parseLrc('[ar:X]\n[00:01.50]Eins\n[00:03.00]\n[00:10.00][00:20.00]Zwei');
  assert.deepEqual(l.map((x) => [x.start, x.end, x.text]), [[1.5, 3, 'Eins'], [10, 18, 'Zwei'], [20, 28, 'Zwei']]);
  assert.equal(cleanTitle('ABBA - Waterloo (Karaoke Version)'), 'ABBA - Waterloo');
  assert.equal(cleanTitle('Karaoke'), 'Karaoke');
});

test('Tonerkennung auf 0,2 Halbtöne genau, auch mit Obertönen', () => {
  for (const rate of [44100, 48000]) for (let m = 41; m <= 81; m += 5) {
    const f = midiToFreq(m);
    const buf = Float32Array.from({ length: 2048 }, (_, i) => { const p = (2 * Math.PI * f * i) / rate; return 0.1 * Math.sin(p) + 0.12 * Math.sin(2 * p) + 0.05 * Math.sin(3 * p); });
    near(freqToMidi(detectPitch(buf, rate)), m, 0.2);
  }
  assert.equal(detectPitch(Float32Array.from({ length: 2048 }, () => Math.random() - 0.5), 48000), null);
});

test('Punkte nach Noten', () => {
  const lines = parseUltraStar(DEMO).lines;
  const sing = (f) => {
    const s = new NoteScorer(lines);
    for (let t = 0; t < 30; t += 0.03) { const n = s.notes.find((x) => t >= x.start && t < x.end); s.add(t, 0.03, n ? f(n.midi) : null); }
    return s.score;
  };
  assert.equal(sing((m) => m), 10000);
  assert.equal(sing((m) => m - 12), 10000);
  assert.equal(sing((m) => m + 3), 0);
  assert.equal(sing(() => null), 0);
  assert.equal(pitchDiff(59, 60), -1);
  assert.equal(pitchDiff(72, 60), 0);
});

test('Freies Singen', () => {
  const run = (f, lines = [{ start: 1, end: 4 }, { start: 6, end: 9 }]) => {
    const s = new FreeScorer(lines, 10);
    for (let t = 0; t < 10; t += 0.03) s.add(t, 0.03, f(t));
    return s.score;
  };
  assert.equal(run(() => 60), 10000);
  assert.equal(run(() => null), 0);
  assert.equal(run((t) => (t > 4.1 && t < 5.9 ? 60 : null)), 0); // nur in der Pause
  const glide = run((t) => 50 + ((t * 40) % 20));
  assert.ok(glide >= 4500 && glide < 6000, String(glide));
  assert.equal(run(() => 60, []), 10000);
});

test('Uhren', () => {
  const c = new MediaClock();
  for (let n = 0; n <= 5000; n += 16) c.update(Math.floor(n / 250) * 0.25, true, n);
  near(c.time(5000), 5, 0.15);
  for (let n = 5000; n <= 7000; n += 16) c.update(5, true, n); // Puffern
  assert.equal(c.running, false);
  c.update(1, true, 7100); // Sprung
  near(c.time(7100), 1);
  const s = new ClockSync();
  s.add(0, 1100, 200); s.add(300, 1305, 310);
  assert.equal(s.offset, 1000);
  assert.equal(latencyFrom([200, 210, 205, 700]), 205 + 5);
  assert.equal(latencyFrom([100, 300, 500, 700]), null);
});

test('Suchfehler nennen den Grund', () => {
  const err = (detail, reason = 'forbidden') => ({ error: { message: 'Requests are <b>blocked</b>.', errors: [{ reason }], details: detail ? [{ reason: detail }] : [] } });
  const o = 'https://x.github.io';
  assert.match(searchError(403, err('API_KEY_SERVICE_BLOCKED'), o), /API-Einschränkungen/);
  assert.match(searchError(403, err('API_KEY_HTTP_REFERRER_BLOCKED'), o), /https:\/\/x\.github\.io\/\*/);
  assert.match(searchError(403, err('SERVICE_DISABLED', 'accessNotConfigured'), o), /nicht aktiviert/);
  assert.match(searchError(403, err(null, 'quotaExceeded'), o), /Suchkontingent/);
  assert.equal(searchError(403, err('NEU'), o), 'YouTube meldet Fehler 403 (NEU). Requests are blocked.');
  assert.equal(searchError(500, null, o), 'YouTube meldet Fehler 500.');
});
