import qrcode from '../vendor/qrcode.mjs';
import { createPeer, newCode, peerId } from './link.js';
import { parseUltraStar } from './ultrastar.js';
import { parseLrc } from './lrc.js';
import { NoteScorer, FreeScorer, verdict } from './score.js';
import { MediaClock, latencyFrom } from './clock.js';
import { youtubePlayer, synthPlayer, tone } from './players.js';

const $ = (id) => document.getElementById(id);
const now = () => performance.now();
const fmt = new Intl.NumberFormat('de-DE');
const view = (v) => { document.body.dataset.view = v; };

let code = localStorage.tvCode || (localStorage.tvCode = newCode());
let latency = +(localStorage.latency ?? 150);
let peer, phone, clientId;
let session = null; // laufendes Lied
let loadId = 0;
let calib = null;
const clock = new MediaClock();

const send = (m) => { if (phone?.open) phone.send(m); };
const fail = (text) => { send({ type: 'error', text }); $('notice').textContent = text; };

/* ---------- Kopplung ---------- */
$('go').onclick = () => { showPair(); connect(); };

function showPair() {
  const url = new URL('handy.html', location.href);
  url.search = location.search;
  url.hash = code;
  const qr = qrcode(0, 'M');
  qr.addData(url.href);
  qr.make();
  $('qr').innerHTML = qr.createSvgTag({ cellSize: 4, margin: 0, scalable: true });
  $('code').textContent = code;
  pairStatus();
  view('pair');
}

function pairStatus(text) {
  const on = !!phone?.open;
  $('pairTitle').textContent = on ? 'Handy ist verbunden' : 'Handy verbinden';
  $('pairStatus').textContent = text ?? (on ? 'Such dir auf dem Handy ein Lied aus.' : 'Warte auf dein Handy …');
}

function connect() {
  pairStatus('Verbindung wird vorbereitet …');
  peer = createPeer(peerId(code));
  peer.on('open', () => pairStatus());
  peer.on('disconnected', () => setTimeout(() => { if (!peer.destroyed && peer.disconnected) peer.reconnect(); }, 2000));
  peer.on('error', (e) => {
    if (e.type === 'unavailable-id') { // Code noch belegt, etwa durch einen zweiten Tab
      peer.destroy();
      code = localStorage.tvCode = newCode();
      showPair();
      connect();
    } else {
      pairStatus('Keine Verbindung zum Vermittlungsdienst. Prüfe das Internet.');
      if (peer.destroyed) setTimeout(connect, 4000);
    }
  });
  peer.on('connection', (c) => {
    c.on('open', () => {
      const id = c.metadata?.client;
      if (phone?.open && id !== clientId) {
        c.send({ type: 'busy' });
        setTimeout(() => c.close(), 500);
        return;
      }
      const old = phone;
      phone = c;
      clientId = id;
      old?.close();
      c.on('data', (m) => { if (c === phone) receive(m); });
      pairStatus();
      send({ type: 'hello', latency });
      sendState();
    });
    c.on('close', () => { if (c === phone) { phone = null; pairStatus(); if (session) $('notice').textContent = 'Handy getrennt'; } });
  });
}

/* ---------- Nachrichten vom Handy ---------- */
function receive(m) {
  switch (m?.type) {
    case 'ping': send({ type: 'pong', sent: m.sent, tv: now() }); break;
    case 'pitch': onPitch(m); break;
    case 'load': load(m).catch((e) => { stop(); fail(e.message); }); break;
    case 'pause': togglePause(); break;
    case 'restart': restart(); break;
    case 'stop': stop(); break;
    case 'offset': if (session) session.offset = +m.value || 0; break;
    case 'latency': latency = localStorage.latency = Math.max(0, Math.min(800, +m.value || 0)); break;
    case 'calibrate': calibrate(); break;
  }
}

async function load(m) {
  stop();
  const id = ++loadId;
  const notes = m.notes ? parseUltraStar(m.notes) : null;
  const lines = notes?.lines ?? parseLrc(m.lyrics);
  const scorer = notes ? new NoteScorer(lines) : new FreeScorer(lines);
  $('title').textContent = m.title;
  $('mode').textContent = notes ? 'Jeder getroffene Ton zählt' : 'Freies Singen, Punkte geschätzt';
  $('notice').textContent = '';
  $('score').textContent = '0';
  $('now').textContent = $('next').textContent = '';
  view('sing');
  const events = {
    onEnd: () => { if (id === loadId) finish(); },
    onError: (t) => { if (id === loadId) { stop(); fail(t); } },
  };
  $('video').hidden = !m.videoId;
  const player = m.videoId ? await youtubePlayer($('video'), m.videoId, events) : synthPlayer(notes, events);
  if (id !== loadId) { player.destroy(); return; } // inzwischen beendet oder anderes Lied
  clock.reset();
  session = { player, scorer, lines, notes: !!notes, title: m.title, offset: +m.offset || 0, trace: [], last: null, line: undefined };
  sendState();
  // Manche Browser verweigern den Start ohne Tastendruck.
  setTimeout(() => {
    if (id === loadId && session && !session.player.playing() && clock.time(now()) === 0) $('notice').textContent = 'Drücke OK auf der Fernbedienung.';
  }, 5000);
}

function togglePause() {
  if (!session) return;
  if (session.player.playing()) session.player.pause(); else session.player.play();
  $('notice').textContent = '';
}

function restart() {
  if (!session) return;
  session.scorer.reset();
  session.trace = [];
  session.last = null;
  clock.reset();
  session.player.restart();
}

function stop() {
  loadId++;
  session?.player.destroy();
  session = null;
  if (document.body.dataset.view !== 'start') { pairStatus(); view('pair'); }
  sendState();
}

function finish() {
  if (!session) return;
  const { title, notes, scorer } = session;
  const score = scorer.score;
  stop();
  $('resultTitle').textContent = title;
  $('verdict').textContent = verdict(score);
  $('finalScore').textContent = fmt.format(score);
  $('resultMode').textContent = notes ? 'von 10.000 Punkten' : 'von 10.000 Punkten, geschätzt ohne Noten';
  view('result');
  send({ type: 'result', title, score, verdict: verdict(score) });
}

function sendState() {
  send({ type: 'state', active: !!session, title: session?.title, playing: !!session?.player.playing(), score: session?.scorer.score ?? 0 });
}
setInterval(() => { if (session) sendState(); }, 500);

/* ---------- Singen ---------- */
function onPitch({ t, midi, raw }) {
  if (calib) calib.samples.push({ t, midi: raw });
  const s = session;
  if (!s || !clock.running || !Number.isFinite(t)) return;
  const at = clock.time(t) - s.offset - latency / 1000;
  const dt = s.last === null ? 0.03 : Math.max(0, Math.min(0.1, at - s.last));
  s.last = at;
  if (!s.notes) s.scorer.setDuration(s.player.duration());
  const r = s.scorer.add(at, dt, Number.isFinite(midi) ? midi : null);
  if (r.note || !s.notes) s.trace.push({ t: at, midi: r.midi, hit: r.hit });
  if (s.trace.length > 600) s.trace.shift();
}

/* ---------- Verzögerung messen ---------- */
function calibrate() {
  if (calib || session) { send({ type: 'calibrated', latency: null, reason: 'Beende zuerst das Lied.' }); return; }
  const ctx = new AudioContext();
  calib = { samples: [], beeps: [] };
  const done = () => {
    const delays = calib.beeps.flatMap((b) => {
      const s = calib.samples.find((x) => x.t >= b && x.t < b + 850 && x.midi != null && Math.abs(x.midi - 81) < 0.7);
      return s ? [s.t - b] : [];
    });
    calib = null;
    ctx.close();
    const value = latencyFrom(delays);
    if (value !== null) latency = localStorage.latency = Math.min(800, value);
    send({ type: 'calibrated', latency: value === null ? null : latency, reason: 'Die Töne waren nicht klar zu hören. Mach den TV lauter und halte das Handy näher heran.' });
  };
  ctx.resume().then(() => {
    for (let i = 0; i < 5; i++) {
      const at = ctx.currentTime + 0.6 + i * 1.1;
      tone(ctx, 880, at, 0.2, 0.4);
      calib.beeps.push(now() + (at - ctx.currentTime) * 1000);
    }
    setTimeout(done, 6300);
  });
}

/* ---------- Anzeige ---------- */
const canvas = $('lane');
const g = canvas.getContext('2d');

function showLyrics(s, t) {
  // Aktuelle Zeile bis kurz nach ihrem Ende, dann schon die nächste
  let i = s.lines.findIndex((l) => t < l.end + 0.3);
  if (i < 0) i = s.lines.length;
  const line = s.lines[i];
  const textOf = (l) => (l ? l.text ?? l.notes.map((n) => n.text.replace(/~/g, '')).join('').trim() : '');
  if (s.line !== i) {
    s.line = i;
    $('next').textContent = textOf(s.lines[i + 1]);
    $('now').replaceChildren(...(line?.notes
      ? line.notes.map((n) => Object.assign(document.createElement('span'), { textContent: n.text.replace(/~/g, '') }))
      : [Object.assign(document.createElement('span'), { textContent: textOf(line) })]));
  }
  if (line) [...$('now').children].forEach((el, k) => el.classList.toggle('done', t >= (line.notes?.[k].start ?? line.start)));
  return line;
}

function draw(s, t, line) {
  const w = canvas.clientWidth, h = canvas.clientHeight, dpr = devicePixelRatio || 1;
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, w, h);
  const notes = line?.notes;
  const from = notes ? line.start - 0.5 : t - 6;
  const to = notes ? line.end + 0.5 : t + 2;
  const trace = s.trace.filter((p) => p.midi != null && p.t >= from && p.t <= to);
  const pitches = notes ? notes.map((n) => n.midi) : trace.map((p) => p.midi);
  if (pitches.length) {
    let lo = Math.min(...pitches), hi = Math.max(...pitches);
    const pad = Math.max(3, (14 - (hi - lo)) / 2);
    lo -= pad; hi += pad;
    const x = (v) => ((v - from) / (to - from)) * w;
    const y = (m) => h - ((m - lo) / (hi - lo)) * h;
    const row = h / (hi - lo);
    for (const n of notes ?? []) {
      g.fillStyle = n.type === '*' || n.type === 'G' ? '#a98a2c' : '#4d7f86';
      g.globalAlpha = n.type === 'F' ? 0.4 : 1;
      g.beginPath();
      g.roundRect(x(n.start), y(n.midi) - row, Math.max(4, x(n.end) - x(n.start) - 2), row * 2, row);
      g.fill();
    }
    g.globalAlpha = 1;
    for (const p of trace) {
      g.fillStyle = p.hit ? '#ffd23f' : '#ff7a59';
      g.fillRect(x(p.t), y(Math.max(lo, Math.min(hi, p.midi))) - row * 0.45, Math.max(3, w * 0.006), row * 0.9);
    }
    g.fillStyle = '#f6f1e3';
    if (t >= from) g.fillRect(x(t), 0, 2, h);
  }
}

function frame() {
  requestAnimationFrame(frame);
  const s = session;
  if (!s) return;
  const n = now();
  clock.update(s.player.time(), s.player.playing(), n);
  const t = clock.time(n) - s.offset;
  draw(s, t, showLyrics(s, t));
  $('score').textContent = fmt.format(s.scorer.score);
}
frame();

/* ---------- Fernbedienung ---------- */
addEventListener('keydown', (e) => {
  if (!['Enter', ' ', 'MediaPlayPause'].includes(e.key) || document.body.dataset.view === 'start') return;
  e.preventDefault();
  if (session) togglePause();
  else if (document.body.dataset.view === 'result') { pairStatus(); view('pair'); }
});
