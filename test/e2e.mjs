// TV und Handy in zwei echten Browser-Kontexten, verbunden über WebRTC mit lokalem Vermittler.
// YouTube-Player, YouTube-Suche und LRCLIB sind nachgebildet, das Mikrofon ist ein Oszillator.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { extname } from 'node:path';
import assert from 'node:assert/strict';
import { parseUltraStar } from '../js/ultrastar.js';
import { midiToFreq } from '../js/pitch.js';
import { DEMO } from '../js/demo.js';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const { PeerServer } = require('peer');
const SHOTS = process.env.SHOTS;

const root = new URL('../', import.meta.url);
const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2' };
const web = http.createServer(async (q, r) => {
  try {
    const path = new URL(q.url, 'http://x').pathname;
    const body = await readFile(new URL(`.${path === '/' ? '/index.html' : path}`, root));
    r.writeHead(200, { 'content-type': types[extname(path) || '.html'] ?? 'text/plain' }).end(body);
  } catch { r.writeHead(404).end(); }
}).listen(8123);
PeerServer({ port: 9123, host: '0.0.0.0', path: '/' });

const FAKE_YT = `window.YT={Player:class{constructor(el,o){window.ytOpts=o;this.o=o;this.s=-1;this.b=0;setTimeout(()=>o.videoId==='blockiert00'?o.events.onError({data:150}):o.events.onReady(),50)}
playVideo(){if(this.s!==1){this.s=1;this.a=performance.now()}} pauseVideo(){this.b=this.getRaw();this.s=2}
getRaw(){return this.s===1?this.b+(performance.now()-this.a)/1000:this.b}
getCurrentTime(){return Math.floor(this.getRaw()*4)/4} getDuration(){return 12} getPlayerState(){return this.s}
seekTo(t){this.b=t;this.a=performance.now()} destroy(){}}};onYouTubeIframeAPIReady();`;

const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
const errors = [];
const watch = (p, n) => { p.on('pageerror', (e) => errors.push(`${n}: ${e.message}`)); p.on('console', (m) => { if (m.type() === 'error') errors.push(`${n}: ${m.text()}`); }); };
const base = 'http://localhost:8123/';
const broker = '?broker=localhost:9123';
const shot = async (p, n) => { if (SHOTS) await p.screenshot({ path: `${SHOTS}/${n}.png` }); };
const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });

try {
  const tv = await (await browser.newContext({ viewport: { width: 960, height: 540 } })).newPage();
  watch(tv, 'TV');
  await tv.route('https://www.youtube.com/iframe_api', (r) => r.fulfill({ contentType: 'text/javascript', body: FAKE_YT }));
  await tv.goto(base + broker);
  await shot(tv, 'tv-start');
  await tv.keyboard.press('Enter');
  await tv.getByText('Warte auf dein Handy').waitFor();
  await shot(tv, 'tv-pair');
  const code = await tv.locator('#code').textContent();

  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await ctx.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      const a = new AudioContext(); const o = a.createOscillator(); const g = a.createGain(); const d = a.createMediaStreamDestination();
      g.gain.value = 0; o.connect(g).connect(d); o.start();
      window.sing = (f) => { if (f) o.frequency.value = f; g.gain.value = f ? 0.3 : 0; };
      return d.stream;
    };
  });
  const phone = await ctx.newPage();
  watch(phone, 'Handy');
  await phone.route('https://www.googleapis.com/**', (r) => {
    const u = new URL(r.request().url());
    assert.equal(u.searchParams.get('videoEmbeddable'), 'true');
    if (u.searchParams.get('key') !== 'gut') return r.fulfill({ status: 400, json: { error: { errors: [{ reason: 'badRequest' }], details: [{ reason: 'API_KEY_INVALID' }] } } });
    const v = (id, title) => ({ id: { videoId: id }, snippet: { title, channelTitle: 'Karaoke &amp; mehr', thumbnails: {} } });
    return r.fulfill({ json: { items: [v('abcdefghijk', 'Band &amp; Co - Lied &lt;b&gt; (Karaoke Version)'), v('blockiert00', 'Gesperrt')] } });
  });
  await phone.route('https://lrclib.net/**', (r) => r.fulfill({ json: [{ artistName: 'Band & Co', trackName: 'Lied', duration: 12, syncedLyrics: '[00:01.00]Erste Zeile\n[00:04.00]Zweite Zeile\n[00:07.00]' }] }));
  await phone.goto(`${base}handy.html${broker}#${code}`);
  await shot(phone, 'handy-join');
  await phone.locator('#connect').click();
  await phone.locator('#search').waitFor({ state: 'visible' });
  console.log('ok Kopplung');

  // Demo-Lied: singt genau das, was der TV anzeigt (plus eingestellte Verzögerung)
  const notes = parseUltraStar(DEMO).lines.flatMap((l) => l.notes);
  const perform = async (shift, shotName) => {
    await phone.locator('nav [data-go=library]').click();
    if (shotName) await shot(phone, 'handy-noten');
    await phone.getByRole('button', { name: /Alle meine Entchen Demo/ }).click();
    await tv.locator('#sing').waitFor({ state: 'visible' });
    const t0 = Date.now() + 100;
    let last = null, took = false;
    while (await tv.evaluate(() => document.body.dataset.view) === 'sing') {
      const t = (Date.now() - t0) / 1000 - 0.15;
      const n = notes.find((x) => t >= x.start && t < x.end);
      const f = n ? midiToFreq(n.midi - 12 + shift) : 0;
      if (f !== last) { await phone.evaluate((v) => window.sing(v), f); last = f; }
      if (shotName && !took && t > 6.3) { took = true; await shot(tv, shotName); await shot(phone, 'handy-play'); }
      await wait(10);
    }
    await phone.evaluate(() => window.sing(0));
    return +(await tv.locator('#finalScore').textContent()).replace(/\D/g, '');
  };
  const good = await perform(0, 'tv-sing');
  await shot(tv, 'tv-result');
  const bad = await perform(4);
  console.log(`   richtig gesungen: ${good}, falsch gesungen: ${bad}`);
  assert.ok(good > 8500 && bad < 1000);
  console.log('ok Punkte nach Noten');

  // Suche
  await phone.locator('nav [data-go=search]').click();
  await phone.locator('#q').fill('Lied');
  await phone.locator('#searchForm button').click();
  await phone.locator('#settings').waitFor({ state: 'visible' });
  await phone.locator('#key').fill('falsch');
  await phone.locator('#saveKey').click();
  await phone.locator('#searchForm button').click();
  await phone.getByText('Der API-Schlüssel ist ungültig').waitFor();
  await phone.locator('nav [data-go=settings]').click();
  await shot(phone, 'handy-settings');
  await phone.locator('#key').fill('gut');
  await phone.locator('#saveKey').click();
  await phone.locator('#searchForm button').click();
  await phone.getByText('Band & Co - Lied <b> (Karaoke Version)').waitFor();
  await shot(phone, 'handy-search');
  await phone.getByText('Band & Co - Lied').click();
  await phone.waitForFunction(() => document.querySelector('#pLyrics').value === '0');
  await shot(phone, 'handy-prepare');
  await phone.locator('#start').click();
  await tv.getByText('Erste Zeile').waitFor();
  assert.equal(await tv.evaluate(() => window.ytOpts.videoId), 'abcdefghijk');
  await phone.evaluate(() => window.sing(220));
  await wait(2500);
  await phone.locator('#later').click();
  assert.equal(await phone.locator('#offset').textContent(), '0,1 s');
  await phone.locator('#pause').click();
  await phone.locator('#pause', { hasText: 'Weiter' }).waitFor();
  const a = await tv.locator('#score').textContent();
  await wait(700);
  assert.equal(await tv.locator('#score').textContent(), a);
  assert.notEqual(a, '0');
  await shot(tv, 'tv-frei');
  await phone.locator('#stop').click();
  console.log('ok Suche, Liedtext, freies Singen, Pause');

  // Gesperrtes Video
  await phone.getByText('Gesperrt').click();
  await phone.locator('#start').click();
  await phone.getByText('darf nur auf YouTube selbst laufen').waitFor();
  await tv.locator('#pair').waitFor({ state: 'visible' });
  console.log('ok gesperrtes Video');

  // Notendatei mit Video, in alter Kodierung
  await phone.evaluate(() => window.sing(0));
  await phone.locator('nav [data-go=library]').click();
  await phone.locator('#file').setInputFiles({ name: 'x.txt', mimeType: 'text/plain', buffer: Buffer.from('#TITLE:Köpfchen\n#ARTIST:Test\n#BPM:100\n#GAP:500\n#VIDEO:v=abcdefghijk\n#VIDEOGAP:0,5\n: 0 20 9 La\nE', 'latin1') });
  await phone.getByText('Köpfchen').click();
  await tv.getByText('Test – Köpfchen').waitFor();
  assert.equal(await phone.locator('#offset').textContent(), '0,5 s');
  await phone.locator('#stop').click();
  console.log('ok Notenimport');

  // Automatische Messung: Der Test hört die Töne des TV und singt sie 200 ms später nach.
  await phone.locator('nav [data-go=settings]').click();
  await tv.evaluate(() => {
    window.beeps = [];
    const start = OscillatorNode.prototype.start;
    OscillatorNode.prototype.start = function s(at) { window.beeps.push(Date.now() + (at - this.context.currentTime) * 1000); return start.call(this, at); };
  });
  await phone.locator('#calibrate').click();
  await tv.waitForFunction(() => window.beeps.length === 5);
  await phone.evaluate((list) => list.forEach((b) => {
    setTimeout(() => window.sing(880), b + 200 - Date.now());
    setTimeout(() => window.sing(0), b + 400 - Date.now());
  }), await tv.evaluate(() => window.beeps));
  await phone.locator('#calibrate', { hasText: 'Automatisch' }).waitFor({ timeout: 12000 });
  const ms = parseInt(await phone.locator('#latencyOut').textContent(), 10);
  console.log(`   gemessen: ${ms} ms bei 200 ms Vorgabe plus Mikrofonweg`);
  assert.ok(ms >= 190 && ms <= 340);
  console.log('ok Verzögerung messen');

  // Zweites Handy wird abgewiesen, TV-Neustart mit gleichem Code verbindet das erste wieder
  const other = await ctx.browser().newContext();
  await other.addInitScript(() => { navigator.mediaDevices.getUserMedia = async () => new AudioContext().createMediaStreamDestination().stream; });
  const p2 = await other.newPage();
  await p2.goto(`${base}handy.html${broker}#${code}`);
  await p2.locator('#connect').click();
  await p2.getByText('singt schon ein anderes Handy').waitFor();
  await other.close();
  await tv.reload();
  await tv.keyboard.press('Enter');
  await tv.getByText('Handy ist verbunden').waitFor({ timeout: 40000 });
  assert.equal(await tv.locator('#code').textContent(), code);
  console.log('ok zweites Handy, Wiederverbinden');

  assert.deepEqual(errors.filter((e) => !/400/.test(e)), []);
  console.log('Alles bestanden');
} catch (e) {
  console.error(e, errors);
  process.exitCode = 1;
} finally {
  await browser.close();
  web.close();
  process.exit();
}
