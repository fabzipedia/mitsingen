/* global YT */
import { midiToFreq } from './pitch.js';

// Beide Player haben dieselbe Schnittstelle: time(), duration(), playing(), play(), pause(), restart(), destroy()

let api;
function loadApi() {
  api ??= new Promise((resolve, reject) => {
    const fail = () => { api = null; reject(new Error('YouTube ist nicht erreichbar.')); };
    const timer = setTimeout(fail, 15000);
    window.onYouTubeIframeAPIReady = () => { clearTimeout(timer); resolve(); };
    const s = document.createElement('script');
    s.src = 'https://www.youtube.com/iframe_api';
    s.onerror = () => { clearTimeout(timer); fail(); };
    document.head.append(s);
  });
  return api;
}

const YT_ERRORS = {
  2: 'Der YouTube-Link ist ungültig.',
  5: 'Dieses Gerät kann das Video nicht abspielen.',
  100: 'Das Video gibt es nicht mehr oder es ist privat.',
  101: 'Dieses Video darf nur auf YouTube selbst laufen. Wähle eine andere Version.',
  150: 'Dieses Video darf nur auf YouTube selbst laufen. Wähle eine andere Version.',
  153: 'YouTube lehnt diesen Browser ab. Versuche einen anderen TV-Browser.',
};

export async function youtubePlayer(box, videoId, { onEnd, onError }) {
  await loadApi();
  const el = document.createElement('div');
  box.replaceChildren(el);
  let p;
  await new Promise((resolve) => {
    p = new YT.Player(el, {
      videoId, width: '100%', height: '100%',
      playerVars: { autoplay: 1, controls: 0, disablekb: 1, rel: 0, playsinline: 1, iv_load_policy: 3, origin: location.origin },
      events: {
        onReady: () => { p.playVideo(); resolve(); },
        onStateChange: (e) => { if (e.data === 0) onEnd(); },
        onError: (e) => { onError(YT_ERRORS[e.data] ?? `YouTube-Fehler ${e.data}.`); resolve(); },
      },
    });
  });
  return {
    time: () => p.getCurrentTime?.() ?? 0,
    duration: () => p.getDuration?.() ?? 0,
    playing: () => p.getPlayerState?.() === 1,
    play: () => p.playVideo(),
    pause: () => p.pauseVideo(),
    restart: () => { p.seekTo(0, true); p.playVideo(); },
    destroy: () => { p.destroy(); box.replaceChildren(); },
  };
}

export function tone(ctx, freq, at, length, volume = 0.25, out = ctx.destination) {
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = 'triangle';
  o.frequency.value = freq;
  g.gain.setValueAtTime(0, at);
  g.gain.linearRampToValueAtTime(volume, at + 0.015);
  g.gain.setValueAtTime(volume, at + Math.max(0.02, length - 0.04));
  g.gain.linearRampToValueAtTime(0, at + length);
  o.connect(g).connect(out);
  o.start(at);
  o.stop(at + length + 0.02);
}

// Spielt die Melodie der Noten selbst (für das Demo-Lied).
export function synthPlayer(song, { onEnd }) {
  let ctx, t0, timer;
  const end = song.lines.at(-1).end + 1.5;
  const start = () => {
    clearInterval(timer);
    ctx?.close();
    ctx = new AudioContext();
    t0 = ctx.currentTime + 0.1;
    for (const n of song.lines.flatMap((l) => l.notes)) tone(ctx, midiToFreq(n.midi), t0 + n.start, n.end - n.start);
    // Zwei Takte vorzählen
    const beat = 0.6;
    for (let t = song.lines[0].start - 4 * beat, i = 0; i < 4; i++, t += beat) if (t >= 0) tone(ctx, 1500, t0 + t, 0.04, 0.1);
    timer = setInterval(() => { if (ctx.currentTime - t0 >= end) { clearInterval(timer); onEnd(); } }, 100);
  };
  start();
  return {
    time: () => Math.max(0, ctx.currentTime - t0),
    duration: () => end,
    playing: () => ctx.state === 'running',
    play: () => ctx.resume(),
    pause: () => ctx.suspend(),
    restart: start,
    destroy: () => { clearInterval(timer); ctx.close(); },
  };
}
