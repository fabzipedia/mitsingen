import { cleanCode, createPeer, newCode, peerId } from './link.js';
import { decodeText, parseUltraStar, youtubeId } from './ultrastar.js';
import { cleanTitle } from './lrc.js';
import { detectPitch, freqToMidi, rms } from './pitch.js';
import { ClockSync } from './clock.js';
import { DEMO } from './demo.js';

const $ = (id) => document.getElementById(id);
const now = () => performance.now();
const read = (k, d) => { try { return JSON.parse(localStorage[k]) ?? d; } catch { return d; } };
const fmt = new Intl.NumberFormat('de-DE');
const client = localStorage.client || (localStorage.client = newCode() + newCode());

let conn, peer, sync = new ClockSync(), retry;
let audio, analyser, buf;
let library = read('library', []); // [{id, title, artist, videoId, videoGap, text}]
let offsets = read('offsets', {});
let gate = +(localStorage.gate ?? 10) / 1000;
let candidate = null; // gewähltes Video vor dem Start
let current = null;   // laufendes Lied: {key, offset}
let lyricHits = [];

function go(v) {
  document.body.dataset.view = v;
  for (const b of $('nav').children) b.dataset.go === v ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current');
  scrollTo(0, 0);
}
let msgTimer;
function say(text) {
  clearTimeout(msgTimer);
  $('msg').textContent = text;
  $('msg').hidden = !text;
  if (text) msgTimer = setTimeout(() => { $('msg').hidden = true; }, 8000);
}
function save(k, v) {
  try { localStorage[k] = JSON.stringify(v); } catch { say('Der Speicher dieses Browsers ist voll.'); }
}
$('nav').onclick = (e) => { const v = e.target.dataset.go; if (v) { say(''); go(v); } };

/* ---------- Verbindung ---------- */
const send = (m) => { if (conn?.open) { conn.send(m); return true; } return false; };
const command = (m) => send(m) || (say('Das Handy ist gerade nicht mit dem TV verbunden.'), false);

$('code').value = cleanCode(location.hash);
$('connect').onclick = async () => {
  const code = cleanCode($('code').value);
  if (code.length !== 6) { say('Der Code hat sechs Zeichen. Er steht auf dem Fernseher.'); return; }
  $('connect').disabled = true;
  try {
    await startMic();
    dial(code);
  } catch (e) {
    say(e.name === 'NotAllowedError' ? 'Ohne Mikrofon geht es nicht. Erlaube den Zugriff in den Browser-Einstellungen.' : e.message);
  }
  $('connect').disabled = false;
};

function dial(code) {
  clearTimeout(retry);
  peer?.destroy();
  $('status').textContent = 'Verbinde …';
  const p = peer = createPeer();
  let stopped = false;
  const again = () => {
    if (p !== peer || stopped) return;
    stopped = true;
    $('status').textContent = 'Getrennt, neuer Versuch …';
    retry = setTimeout(() => dial(code), 2500);
  };
  p.on('open', () => {
    const c = p.connect(peerId(code), { metadata: { client }, reliable: true });
    conn = c;
    const timer = setTimeout(() => { if (!c.open) again(); }, 12000);
    c.on('open', () => { clearTimeout(timer); sync = new ClockSync(); for (let i = 0; i < 6; i++) setTimeout(ping, i * 120); });
    c.on('data', (m) => {
      if (m?.type === 'busy') {
        stopped = true;
        $('status').textContent = 'Nicht verbunden';
        say('Am TV singt schon ein anderes Handy.');
        go('join');
      } else receive(m);
    });
    c.on('close', () => { clearTimeout(timer); again(); });
  });
  p.on('error', (e) => {
    if (e.type === 'peer-unavailable') say('Kein TV mit diesem Code gefunden. Ist die Seite dort geöffnet?');
    again();
  });
  p.on('disconnected', () => { if (!conn?.open) again(); });
}
const ping = () => send({ type: 'ping', sent: now() });
setInterval(ping, 3000);

function receive(m) {
  switch (m?.type) {
    case 'hello':
      $('status').textContent = 'Mit TV verbunden';
      showLatency(m.latency);
      if (document.body.dataset.view === 'join') go('search');
      break;
    case 'pong': sync.add(m.sent, m.tv, now()); break;
    case 'state':
      $('navPlay').hidden = !m.active;
      if (m.active) {
        $('playTitle').textContent = m.title;
        $('playScore').textContent = fmt.format(m.score);
        $('playState').textContent = m.playing ? '' : 'Pausiert oder lädt';
        $('pause').textContent = m.playing ? 'Pause' : 'Weiter';
      }
      break;
    case 'result':
      $('playTitle').textContent = `${m.verdict} – ${m.title}`;
      $('playScore').textContent = fmt.format(m.score);
      $('playState').textContent = 'Fertig gesungen';
      break;
    case 'error': say(m.text); if (document.body.dataset.view === 'play') go('search'); break;
    case 'calibrated':
      $('calibrate').disabled = false;
      $('calibrate').textContent = 'Automatisch messen';
      if (m.latency === null) say(m.reason); else showLatency(m.latency);
      break;
  }
}

/* ---------- Mikrofon ---------- */
async function startMic() {
  if (analyser) { await audio.resume(); return; }
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('Das Mikrofon geht nur über eine https-Adresse.');
  audio = new (window.AudioContext || window.webkitAudioContext)();
  audio.resume();
  // Die Filter für Telefonate verfälschen gesungene Töne.
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
  analyser = audio.createAnalyser();
  analyser.fftSize = 2048;
  buf = new Float32Array(analyser.fftSize);
  audio.createMediaStreamSource(stream).connect(analyser);
  setInterval(listen, 30);
  keepAwake();
}
async function keepAwake() { try { await navigator.wakeLock?.request('screen'); } catch { /* nicht überall erlaubt */ } }
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && analyser) { audio.resume(); keepAwake(); }
});

function listen() {
  analyser.getFloatTimeDomainData(buf);
  const t = now();
  const level = rms(buf);
  const f = level > 0.001 ? detectPitch(buf, audio.sampleRate) : null;
  const raw = f ? freqToMidi(f) : null;
  const midi = level >= gate ? raw : null;
  $('meter').style.transform = `scaleX(${Math.min(1, Math.sqrt(level / 0.3))})`;
  $('meter').classList.toggle('on', midi !== null);
  if (sync.offset !== null) send({ type: 'pitch', t: t + sync.offset, midi, raw });
}

/* ---------- Suche ---------- */
function item({ title, sub, img, onPick, onDelete }) {
  const row = Object.assign(document.createElement('div'), { className: 'item' });
  const pick = Object.assign(document.createElement('button'), { className: 'pick', type: 'button', onclick: onPick });
  if (img) pick.append(Object.assign(document.createElement('img'), { src: img, alt: '', loading: 'lazy' }));
  const text = document.createElement('span');
  text.append(Object.assign(document.createElement('b'), { textContent: title }), Object.assign(document.createElement('small'), { textContent: sub }));
  pick.append(text);
  row.append(pick);
  if (onDelete) {
    const del = Object.assign(document.createElement('button'), { className: 'del', type: 'button', textContent: 'Löschen', onclick: onDelete });
    del.setAttribute('aria-label', `${title} löschen`);
    row.append(del);
  }
  return row;
}
const plain = (html) => new DOMParser().parseFromString(html, 'text/html').body.textContent; // YouTube liefert &amp; usw.
const note = (text) => Object.assign(document.createElement('p'), { textContent: text });

const SEARCH_ERRORS = {
  quotaExceeded: 'Das Suchkontingent für heute ist aufgebraucht. YouTube-Links gehen weiterhin.',
  rateLimitExceeded: 'Das Suchkontingent ist gerade aufgebraucht. YouTube-Links gehen weiterhin.',
  accessNotConfigured: 'Aktiviere in der Google Cloud Console die „YouTube Data API v3“.',
  SERVICE_DISABLED: 'Aktiviere in der Google Cloud Console die „YouTube Data API v3“.',
  API_KEY_INVALID: 'Der API-Schlüssel ist ungültig. Prüfe ihn in den Einstellungen.',
  API_KEY_HTTP_REFERRER_BLOCKED: 'Der API-Schlüssel ist für diese Webadresse nicht freigegeben.',
};

$('searchForm').onsubmit = async (e) => {
  e.preventDefault();
  $('q').blur();
  const q = $('q').value.trim();
  if (!q) return;
  const id = youtubeId(q);
  if (id) { prepare({ videoId: id, title: '' }); return; }
  if (/^https?:/i.test(q)) { say('Das ist kein Link zu einem YouTube-Video.'); return; }
  const key = localStorage.ytKey;
  if (!key) { say('Für die Suche brauchst du einen kostenlosen API-Schlüssel.'); go('settings'); return; }
  say('');
  $('results').replaceChildren(note('Suche läuft …'));
  try {
    const params = new URLSearchParams({
      part: 'snippet', type: 'video', videoEmbeddable: 'true', videoSyndicated: 'true', maxResults: '15',
      q: $('karaokeOnly').checked && !/karaoke/i.test(q) ? `${q} karaoke` : q, key,
    });
    const res = await fetch(`https://www.googleapis.com/youtube/v3/search?${params}`);
    const data = await res.json();
    if (!res.ok) {
      const reasons = [...(data.error?.details ?? []), ...(data.error?.errors ?? [])].map((x) => x.reason);
      throw new Error(SEARCH_ERRORS[reasons.find((r) => SEARCH_ERRORS[r])] ?? `YouTube meldet Fehler ${res.status}.`);
    }
    const rows = data.items.filter((v) => v.id?.videoId).map((v) => {
      const title = plain(v.snippet.title);
      return item({ title, sub: plain(v.snippet.channelTitle), img: v.snippet.thumbnails?.medium?.url, onPick: () => prepare({ videoId: v.id.videoId, title }) });
    });
    $('results').replaceChildren(...(rows.length ? rows : [note('Nichts gefunden. Versuche es mit weniger Wörtern.')]));
  } catch (err) {
    $('results').replaceChildren();
    say(err instanceof TypeError ? 'Die Suche ist nicht erreichbar. Prüfe das Internet.' : err.message);
  }
};

/* ---------- Lied vorbereiten ---------- */
const words = (s) => cleanTitle(s).toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N} ]/gu, '').split(/\s+/).filter((w) => w.length > 1);
function matches(song, video) {
  if (song.videoId === video.videoId) return true;
  const have = new Set(words(video.title));
  const need = words(song.title);
  const by = words(song.artist);
  return need.length > 0 && need.every((w) => have.has(w)) && by.some((w) => have.has(w));
}

function prepare(video) {
  say('');
  candidate = video;
  lyricHits = [];
  $('pTitle').value = cleanTitle(video.title);
  $('pLyrics').replaceChildren(new Option('Ohne Text', ''));
  $('pNotes').replaceChildren(new Option('Freiem Singen (geschätzt)', ''), ...library.map((s) => new Option(`Noten: ${s.artist} – ${s.title}`, s.id)));
  $('pNotes').value = library.find((s) => matches(s, video))?.id ?? '';
  $('pNotes').onchange();
  go('prepare');
  if (video.title && !$('pNotes').value) findLyrics();
}
$('pNotes').onchange = () => { $('lyricsBox').hidden = !!$('pNotes').value; };
$('cancel').onclick = () => go('search');

$('findLyrics').onclick = () => findLyrics();
async function findLyrics() {
  const q = $('pTitle').value.trim();
  const video = candidate;
  if (!q) { say('Gib zuerst Interpret und Titel ein.'); return; }
  $('findLyrics').disabled = true;
  $('findLyrics').textContent = 'Suche Liedtext …';
  try {
    const res = await fetch(`https://lrclib.net/api/search?${new URLSearchParams({ q })}`);
    if (!res.ok) throw new Error();
    const hits = (await res.json()).filter((x) => x.syncedLyrics).slice(0, 10);
    if (video !== candidate) return;
    lyricHits = hits;
    $('pLyrics').replaceChildren(new Option('Ohne Text', ''), ...hits.map((x, i) => {
      const d = Math.round(x.duration ?? 0);
      return new Option(`${x.artistName} – ${x.trackName} (${Math.floor(d / 60)}:${String(d % 60).padStart(2, '0')})`, i);
    }));
    if (hits.length) $('pLyrics').value = '0';
    else say('Kein Liedtext gefunden. Kürze den Titel oder singe ohne Text.');
  } catch {
    say('Der Liedtext-Dienst ist nicht erreichbar. Singen geht trotzdem.');
  } finally {
    $('findLyrics').disabled = false;
    $('findLyrics').textContent = 'Liedtext suchen';
  }
}

$('start').onclick = () => {
  const song = library.find((s) => s.id === $('pNotes').value);
  const lyrics = song ? null : lyricHits[$('pLyrics').value]?.syncedLyrics ?? null;
  play({ videoId: candidate.videoId, title: $('pTitle').value.trim() || 'YouTube-Video', song, lyrics });
};

function play({ videoId, title, song, lyrics }) {
  const key = `${videoId ?? 'demo'}|${song?.id ?? (lyrics ? 'text' : '')}`;
  // VIDEOGAP gilt nur für das Video, zu dem die Noten gehören.
  const offset = offsets[key] ?? (song?.videoId && song.videoId === videoId ? song.videoGap : 0);
  if (!command({ type: 'load', videoId, title, notes: song?.text ?? null, lyrics, offset })) return;
  current = { key, offset };
  $('playTitle').textContent = title;
  $('playScore').textContent = '0';
  showOffset();
  go('play');
}

/* ---------- Während des Lieds ---------- */
$('pause').onclick = () => command({ type: 'pause' });
$('restart').onclick = () => command({ type: 'restart' });
$('stop').onclick = () => { if (command({ type: 'stop' })) go('search'); };
const showOffset = () => { $('offset').textContent = `${(current?.offset ?? 0).toLocaleString('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 2 })} s`; };
function shift(d) {
  if (!current) return;
  const value = Math.round((current.offset + d) * 100) / 100;
  if (!command({ type: 'offset', value })) return;
  current.offset = offsets[current.key] = value;
  save('offsets', offsets);
  showOffset();
}
$('earlier').onclick = () => shift(-0.1);
$('later').onclick = () => shift(0.1);

/* ---------- Noten ---------- */
$('file').onchange = async () => {
  const problems = [];
  for (const f of $('file').files) {
    try {
      const text = decodeText(await f.arrayBuffer());
      const s = parseUltraStar(text);
      library = library.filter((x) => x.title !== s.title || x.artist !== s.artist);
      library.push({ id: newCode() + newCode(), title: s.title, artist: s.artist, videoId: s.videoId, videoGap: s.videoGap, text });
    } catch (e) { problems.push(`${f.name}: ${e.message}`); }
  }
  $('file').value = '';
  library.sort((a, b) => a.artist.localeCompare(b.artist, 'de') || a.title.localeCompare(b.title, 'de'));
  save('library', library);
  showLibrary();
  if (problems.length) say(problems.join(' '));
};

function showLibrary() {
  const demo = item({
    title: 'Alle meine Entchen', sub: 'Demo ohne YouTube, gut zum Testen',
    onPick: () => play({ videoId: null, title: 'Alle meine Entchen', song: { id: 'demo', text: DEMO } }),
  });
  $('songs').replaceChildren(demo, ...library.map((s) => item({
    title: s.title, sub: `${s.artist}${s.videoId ? '' : ' · Video noch suchen'}`,
    onPick: () => {
      if (s.videoId) { play({ videoId: s.videoId, title: `${s.artist} – ${s.title}`, song: s }); return; }
      $('q').value = `${s.artist} ${s.title}`;
      $('karaokeOnly').checked = false; // Noten passen meist zur Originalaufnahme
      go('search');
      $('searchForm').requestSubmit();
    },
    onDelete: () => {
      if (!confirm(`„${s.title}“ löschen?`)) return;
      library = library.filter((x) => x !== s);
      save('library', library);
      showLibrary();
    },
  })));
}
showLibrary();

/* ---------- Einstellungen ---------- */
$('key').value = localStorage.ytKey ?? '';
$('saveKey').onclick = () => {
  localStorage.ytKey = $('key').value.trim();
  if (localStorage.ytKey) go('search');
};
function showLatency(v) { $('latency').value = v; $('latencyOut').textContent = `${v} ms`; }
showLatency(150);
$('latency').oninput = () => { const value = +$('latency').value; showLatency(value); command({ type: 'latency', value }); };
$('calibrate').onclick = () => {
  if (!command({ type: 'calibrate' })) return;
  $('calibrate').disabled = true;
  $('calibrate').textContent = 'Messung läuft …';
};
$('gate').value = gate * 1000;
$('gate').oninput = () => { localStorage.gate = $('gate').value; gate = +$('gate').value / 1000; };
