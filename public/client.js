/* One King One Crown — client. Works online (Socket.IO) or solo (engine in the browser). */
(function () {
  'use strict';
  const { CARDS, ROUND_NAMES } = window.OKOC;
  const ONLINE = typeof window.io === 'function';

  // ------------------------------------------------------------------ error reports
  // If something breaks in a player's browser, send one line to the server so it shows up in Render's logs
  // ("client-error"). Only what broke, where, and the kind of device: no names, codes or game details.
  if (ONLINE) {
    const VER = (/[?&]v=(\w+)/.exec((document.currentScript || {}).src || '') || [])[1] || '';
    const ua = navigator.userAgent;
    const dev = (/iPhone/.test(ua) ? 'iPhone' : /iPad|Macintosh.*Mobile/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android' : /Mac/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : 'Other')
      + ' ' + (/Edg/.test(ua) ? 'Edge' : /CriOS|Chrome/.test(ua) ? 'Chrome' : /FxiOS|Firefox/.test(ua) ? 'Firefox' : /Safari/.test(ua) ? 'Safari' : 'browser')
      + ((/OS (\d+)_/.exec(ua) || /Android (\d+)/.exec(ua) || [])[1] ? ' ' + (/OS (\d+)_/.exec(ua) || /Android (\d+)/.exec(ua))[1] : '');
    const sent = new Set(); let count = 0;
    const report = (msg, at) => {
      msg = String(msg || '').slice(0, 240);
      if (!msg || /^Script error\.?$/.test(msg) || /ResizeObserver loop/.test(msg)) return; // noise browsers make on their own
      const key = msg + '|' + at; if (sent.has(key) || count >= 8) return; sent.add(key); count++;
      const body = JSON.stringify({ msg, at, dev, v: VER, screen: (window.App && App.screen) || '', phase: (window.App && App.v && App.v.phase) || '' });
      try { if (!(navigator.sendBeacon && navigator.sendBeacon('/api/err', body))) fetch('/api/err', { method: 'POST', body, keepalive: true }).catch(() => {}); } catch (e) {}
    };
    addEventListener('error', (e) => {
      if (!e.filename || new URL(e.filename, location.href).origin !== location.origin) return; // browser extensions and other sites
      report(e.message, `${e.filename.split('/').pop().split('?')[0]}:${e.lineno}:${e.colno}`);
    });
    addEventListener('unhandledrejection', (e) => { const r = e.reason; report(r && (r.message || String(r)), r && r.stack ? (/\/([\w.-]+\.js)[^:]*:(\d+):(\d+)/.exec(r.stack) || []).slice(1).join(':') : ''); });
  }
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => Array.from(el.querySelectorAll(s));
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const store = { get(k, d) { try { const v = localStorage.getItem('okoc.' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } }, set(k, v) { try { localStorage.setItem('okoc.' + k, JSON.stringify(v)); } catch (e) {} }, del(k) { try { localStorage.removeItem('okoc.' + k); } catch (e) {} } };
  const reduceMotion = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  // ------------------------------------------------------------------ sound and haptics
  // Both can be switched off (Sound & vibration, from the speaker button). Saved on this device.
  const FX = { sound: store.get('sound', true), haptics: store.get('haptics', true), ctx: null, vol: null };
  // Haptics: Android uses the Vibration API. iPhones don't support it, but Safari (iOS 18+) gives a tap
  // when a native switch toggles, so we flick a hidden one. Best effort; does nothing elsewhere.
  let iosSwitch = null;
  function iosTap() {
    try {
      if (!iosSwitch) { const l = document.createElement('label'); l.setAttribute('aria-hidden', 'true'); l.style.cssText = 'position:fixed;left:-99px;top:0;opacity:0;pointer-events:none'; const i = document.createElement('input'); i.type = 'checkbox'; i.setAttribute('switch', ''); l.appendChild(i); document.body.appendChild(l); iosSwitch = l; }
      iosSwitch.click();
    } catch (e) {}
  }
  const buzz = (p) => {
    if (!FX.haptics) return;
    try {
      if (navigator.vibrate) navigator.vibrate(p);
    } catch (e) {}
  };
  // iPhone: Safari only allows the switch tap inside a real tap, so it can't buzz for other players' moves.
  // Give a light tap when you press a button or a card instead.
  if (!navigator.vibrate) addEventListener('click', (e) => { if (FX.haptics && e.isTrusted && e.target.closest && e.target.closest('button, .card, [role="button"], a.btn')) iosTap(); }, { capture: true, passive: true });
  function audio() {
    if (!FX.sound) return null;
    try {
      if (!FX.ctx) { const A = window.AudioContext || window.webkitAudioContext; if (!A) return null; FX.ctx = new A(); FX.vol = FX.ctx.createGain(); FX.vol.gain.value = 0.5; FX.vol.connect(FX.ctx.destination); }
      if (FX.ctx.state === 'suspended') FX.ctx.resume();
      return FX.ctx;
    } catch (e) { return null; }
  }
  // browsers only allow sound after a tap: wake the audio on the first one
  // (on every tap, not just the first: iPhones pause it after calls, Siri or switching apps)
  ['pointerdown', 'keydown', 'touchend'].forEach((ev) => addEventListener(ev, () => { if (FX.sound && (!FX.ctx || FX.ctx.state !== 'running')) audio(); }, { passive: true, capture: true }));
  document.addEventListener('visibilitychange', () => { if (!document.hidden && FX.ctx && FX.ctx.state !== 'running') FX.ctx.resume().catch(() => {}); });
  function tone(freq, start, dur, { type = 'sine', vol = 0.25, to = null, attack = 0.005 } = {}) {
    const a = audio(); if (!a) return; const t = a.currentTime + start;
    const o = a.createOscillator(), g = a.createGain(); o.type = type; o.frequency.setValueAtTime(freq, t); if (to) o.frequency.exponentialRampToValueAtTime(to, t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(FX.vol); o.start(t); o.stop(t + dur + 0.02);
  }
  function noise(start, dur, { vol = 0.2, freq = 2000, q = 1, type = 'bandpass', to = null } = {}) {
    const a = audio(); if (!a) return; const t = a.currentTime + start;
    const n = Math.max(1, Math.floor(a.sampleRate * dur)), buf = a.createBuffer(1, n, a.sampleRate), d = buf.getChannelData(0); for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    const s = a.createBufferSource(); s.buffer = buf; const f = a.createBiquadFilter(); f.type = type; f.frequency.setValueAtTime(freq, t); if (to) f.frequency.exponentialRampToValueAtTime(to, t + dur); f.Q.value = q;
    const g = a.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(FX.vol); s.start(t); s.stop(t + dur);
  }
  const SFX = {
    coin(n = 1) { for (let k = 0; k < Math.min(n, 4); k++) { const s = k * 0.07; tone(1975, s, 0.18, { vol: 0.12 }); tone(2637, s + 0.02, 0.22, { vol: 0.08 }); } },
    card() { noise(0, 0.16, { vol: 0.18, freq: 1800, to: 700, q: 0.8 }); },
    turn() { tone(784, 0, 0.22, { type: 'triangle', vol: 0.18 }); tone(1175, 0.12, 0.35, { type: 'triangle', vol: 0.16 }); },
    crown() { [523, 659, 784, 1047].forEach((f, k) => tone(f, k * 0.11, 0.5, { type: 'triangle', vol: 0.16 })); tone(1568, 0.44, 0.7, { vol: 0.06 }); },
    betray() { tone(110, 0, 0.35, { type: 'sawtooth', vol: 0.12, to: 55 }); noise(0, 0.3, { vol: 0.2, freq: 900, to: 200, type: 'lowpass' }); tone(740, 0.05, 0.25, { type: 'square', vol: 0.05, to: 370 }); },
    block() { [523, 1046, 1568, 2093].forEach((f, k) => tone(f * (1 + k * 0.004), 0, 0.45, { type: 'square', vol: 0.035 })); noise(0, 0.08, { vol: 0.15, freq: 4000 }); },
    bluff() { tone(392, 0, 0.18, { type: 'triangle', vol: 0.14 }); tone(311, 0.16, 0.18, { type: 'triangle', vol: 0.14 }); tone(233, 0.32, 0.4, { type: 'triangle', vol: 0.14, to: 200 }); },
    dice() { for (let k = 0; k < 5; k++) noise(k * 0.06 + Math.random() * 0.02, 0.04, { vol: 0.22, freq: 2500 + Math.random() * 1500, q: 2 }); },
    bomb() { noise(0, 0.9, { vol: 0.5, freq: 600, to: 60, type: 'lowpass' }); tone(70, 0, 0.8, { type: 'sine', vol: 0.3, to: 35 }); },
    round() { tone(659, 0, 0.6, { vol: 0.1 }); tone(988, 0.02, 0.8, { vol: 0.06 }); },
    flip() { noise(0, 0.07, { vol: 0.15, freq: 3000, q: 1.5 }); },
    award() { [1047, 1319, 1568, 2093].forEach((f, k) => tone(f, k * 0.06, 0.35, { vol: 0.08 })); },
    win() { this.crown(); [784, 988, 1175, 1568].forEach((f, k) => tone(f, 0.6 + k * 0.09, 0.6, { type: 'triangle', vol: 0.1 })); },
    tick() { tone(1400, 0, 0.05, { type: 'square', vol: 0.04 }); },
  };
  const play = (name, ...a) => { try { if (FX.sound && SFX[name]) SFX[name](...a); } catch (e) {} };
  // Its own small panel so it works on every screen (home, lobby and in game), not just at the table.
  function openSoundSettings() {
    $$('.fx-modal').forEach((x) => x.remove());
    const row = (k, label, sub) => `<label class="fx-row"><span><b>${label}</b><small>${sub}</small></span><input type="checkbox" role="switch" data-fx="${k}" ${FX[k] ? 'checked' : ''}></label>`;
    const el = document.createElement('div'); el.className = 'fx-modal'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'Sound and vibration');
    el.innerHTML = `<div class="fx-panel"><h2>Sound & vibration</h2>${row('sound', 'Sound effects', /iPhone|iPad/.test(navigator.userAgent) ? 'Coins, cards, the crown and betrayals. Silent mode on an iPhone mutes them.' : 'Coins, cards, the crown and betrayals.')}${row('haptics', 'Vibration', navigator.vibrate ? 'Little buzzes for your turn and big moments.' : 'On iPhone: a light tap when you press buttons (iOS 18+). iPhones don\'t let websites vibrate for other players\' moves.')}<button class="btn wide" data-x>Done</button></div>`;
    const close = () => { el.remove(); removeEventListener('keydown', onKey); };
    const onKey = (e) => { if (e.key === 'Escape') close(); };
    el.onclick = (e) => { if (e.target === el) close(); };
    document.body.appendChild(el); addEventListener('keydown', onKey);
    $$('[data-fx]', el).forEach((i) => i.onchange = () => {
      FX[i.dataset.fx] = i.checked; store.set(i.dataset.fx, i.checked); updateFxButtons();
      if (i.dataset.fx === 'sound' && i.checked) play('coin', 2); if (i.dataset.fx === 'haptics' && i.checked) buzz(40);
    });
    $('[data-x]', el).onclick = close; $('[data-fx]', el).focus();
  }
  addEventListener('click', (e) => { const b = e.target.closest && e.target.closest('[data-fxbtn],[data-fxbtn-text]'); if (b) openSoundSettings(); });
  function fxIcon() {
    const on = FX.sound;
    return `<svg viewBox="0 0 24 24"><path d="M4 9h4l5-4v14l-5-4H4z" fill="#000"/>${on ? '<path d="M16 8.5a5 5 0 0 1 0 7M18.5 6a8.5 8.5 0 0 1 0 12" fill="none" stroke="#000" stroke-width="2.2" stroke-linecap="round"/>' : '<path d="M16 9l5 6M21 9l-5 6" stroke="#000" stroke-width="2.2" stroke-linecap="round"/>'}</svg>`;
  }
  function updateFxButtons() { $$('[data-fxbtn]:not([data-fxbtn-text])').forEach((b) => { b.innerHTML = fxIcon(); b.setAttribute('aria-label', `Sound & vibration (sound ${FX.sound ? 'on' : 'off'}, vibration ${FX.haptics ? 'on' : 'off'})`); }); }

  // ------------------------------------------------------------------ art
  let figSeq = 0;
  function figureSVG(king) {
    const id = 'f' + (++figSeq);
    if (king) {
      return `<svg viewBox="0 0 50 58" aria-hidden="true"><path d="M4 58V21L9.5 3 15 21l5-18 5 18 5-18 5 18 5.5-18L46 21v37z" fill="#000"/>
        <g><circle cx="17" cy="35" r="4.4" fill="#fbfaf6"/><circle class="pupil" cx="17" cy="35" r="2" fill="#000"/><rect class="lid" x="12" y="30.3" width="10" height="9.4" fill="#000"/></g>
        <g><circle cx="33" cy="35" r="4.4" fill="#fbfaf6"/><circle class="pupil" cx="33" cy="35" r="2" fill="#000"/><rect class="lid" x="28" y="30.3" width="10" height="9.4" fill="#000"/></g></svg>`;
    }
    return `<svg viewBox="0 0 50 58" aria-hidden="true"><path d="M4 47V23a21 21 0 0 1 42 0v24l-4.5 11-4.6-11-4.6 11L25 47l-4.6 11-4.6-11-4.6 11z" fill="#000"/>
      <g><ellipse cx="17" cy="27" rx="5.6" ry="3.6" fill="#fbfaf6"/><circle class="pupil" cx="17" cy="27" r="2.1" fill="#000"/><rect class="lid" x="11" y="23" width="12" height="8" fill="#000"/></g>
      <g><ellipse cx="33" cy="27" rx="5.6" ry="3.6" fill="#fbfaf6"/><circle class="pupil" cx="33" cy="27" r="2.1" fill="#000"/><rect class="lid" x="27" y="23" width="12" height="8" fill="#000"/></g></svg>`;
  }
  const crownSVG = (fill = '#d9ab2e') => `<svg viewBox="0 0 48 36"><path d="M3 34V10l9 9 6-16 6 16 6-16 6 16 9-9v24z" fill="${fill}" stroke="#000" stroke-width="2.5" stroke-linejoin="round"/></svg>`;
  const coinSVG = () => `<svg class="coin" viewBox="0 0 20 20"><circle cx="10" cy="10" r="8.5" fill="#d9ab2e" stroke="#000" stroke-width="2"/><circle cx="10" cy="10" r="4.2" fill="none" stroke="#000" stroke-width="1.6"/></svg>`;
  const dirSVG = () => `<svg class="dirsvg" viewBox="0 0 24 24"><path d="M19 12a7 7 0 1 1-2.05-4.95" fill="none" stroke="#000" stroke-width="2.6" stroke-linecap="round"/><path d="M14 4.5l4.6 1.9-1.6 4.7" fill="none" stroke="#000" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  const glassSVG = () => `<svg class="glass" viewBox="0 0 34 46"><path d="M3 2h28M3 44h28M6 2c0 14 22 14 22 21S6 30 6 44M28 2c0 14-22 14-22 21s22 7 22 21" fill="none" stroke="#000" stroke-width="3" stroke-linecap="round"/><path d="M11 39c3-4 9-4 12 0z" fill="#000"/></svg>`;
  const ICON = {
    react: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 5h16v11H9l-5 4z"/><path d="M9 10.5h.01M15 10.5h.01"/></svg>',
    logbook: '<svg viewBox="0 0 24 24"><path d="M5 4h11l3 3v13H5z" fill="none" stroke="#000" stroke-width="2.2" stroke-linejoin="round"/><path d="M8.5 10h7M8.5 14h7M8.5 18h4" stroke="#000" stroke-width="2.2" stroke-linecap="round"/></svg>',
    book: '<svg viewBox="0 0 24 24"><path d="M12 6c-2.5-2-6-2-8-1v14c2-1 5.5-1 8 1 2.5-2 6-2 8-1V5c-2-1-5.5-1-8 1zM12 6v14" fill="none" stroke="#000" stroke-width="2.2" stroke-linejoin="round"/></svg>',
    close: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18" stroke="#000" stroke-width="2.6" stroke-linecap="round"/></svg>',
    exit: '<svg viewBox="0 0 24 24"><path d="M10 4H5v16h5" fill="none" stroke="#000" stroke-width="2.4" stroke-linejoin="round"/><path d="M14 8l4 4-4 4M18 12H9" fill="none" stroke="#000" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    back: '<svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7" fill="none" stroke="#000" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    shield: '<svg viewBox="0 0 64 64"><path d="M32 4l24 9v17c0 15-10 25-24 30C18 55 8 45 8 30V13z" fill="#fbfaf6" stroke="#000" stroke-width="4"/><path d="M22 32l7 7 14-15" fill="none" stroke="#000" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  };

  // card illustrations — simple ink glyphs, 60x60
  const B = '#000', W = '#fbfaf6';
  const hood = (x, y, s = 1, eye = W) => `<g transform="translate(${x} ${y}) scale(${s})"><path d="M0 24V10a10 10 0 0 1 20 0v14z" fill="${B}"/><ellipse cx="6" cy="11" rx="2.6" ry="1.7" fill="${eye}"/><ellipse cx="14" cy="11" rx="2.6" ry="1.7" fill="${eye}"/><circle cx="6" cy="11" r="1" fill="${B}"/><circle cx="14" cy="11" r="1" fill="${B}"/></g>`;
  const kingH = (x, y, s = 1) => `<g transform="translate(${x} ${y}) scale(${s})"><path d="M0 26V8l3.3-8L6.7 8 10 0l3.3 8L16.7 0 20 8v18z" fill="${B}"/><circle cx="6" cy="15" r="2" fill="${W}"/><circle cx="14" cy="15" r="2" fill="${W}"/></g>`;
  const G = {
    mask: hood(2, 30) + hood(38, 30) + `<circle cx="30" cy="32" r="13" fill="${W}" stroke="${B}" stroke-width="3"/><path d="M23 30q2-3 4 0M33 30q2-3 4 0" stroke="${B}" stroke-width="2.4" fill="none" stroke-linecap="round"/><path d="M23 36q7 8 14 0" fill="${B}"/>`,
    heart: `<path d="M18 22c-5-8-15-3-11 5l11 10 11-10c4-8-6-13-11-5z" fill="${B}"/>` + hood(34, 26, 1.1) + `<path d="M8 40h20v18H8z" fill="${B}"/><circle cx="14" cy="47" r="2" fill="${W}"/><circle cx="22" cy="47" r="2" fill="${W}"/><text x="44" y="22" font-size="16" font-weight="900" font-family="Archivo" text-anchor="middle">?</text>`,
    rift: `<path d="M6 22h22l-4 8 5 8-5 8 4 12H6z" fill="${B}"/><path d="M54 22H32l4 8-5 8 5 8-4 12h22z" fill="${B}"/><circle cx="13" cy="33" r="2.4" fill="${W}"/><circle cx="21" cy="33" r="2.4" fill="${W}"/><circle cx="39" cy="33" r="2.4" fill="${W}"/><circle cx="47" cy="33" r="2.4" fill="${W}"/>`,
    bowl: `<path d="M6 20h16v38H6z" fill="${B}"/><circle cx="11" cy="28" r="2" fill="${W}"/><circle cx="17" cy="28" r="2" fill="${W}"/>` + hood(30, 20, 1.3) + `<rect x="27" y="37" width="33" height="22" fill="#bbb" stroke="${B}" stroke-width="2"/><g font-weight="900" font-family="Archivo, sans-serif" text-anchor="middle" fill="${B}"><text x="43.5" y="44" font-size="5.4">WILL</text><text x="43.5" y="50" font-size="5.4">BETRAY</text><text x="43.5" y="56" font-size="4.6">FOR MONEY</text></g>`,
    daggers: `<path d="M30 30c-8-10-24-8-20 4 3 8 20 18 20 18s17-10 20-18c4-12-12-14-20-4z" fill="#888"/><path d="M12 10l34 38M48 10L14 48" stroke="${B}" stroke-width="4" stroke-linecap="round"/><path d="M8 6l8 2-2 6zM52 6l-8 2 2 6z" fill="${B}"/>`,
    daggersCrown: `<path d="M30 32c-8-10-24-8-20 4 3 8 20 18 20 18s17-10 20-18c4-12-12-14-20-4z" fill="#888"/><path d="M14 14l32 36M46 14L14 50M30 8v40" stroke="${B}" stroke-width="4" stroke-linecap="round"/>` + kingH(22, 30, .8),
    table: kingH(4, 26, 1.3) + `<path d="M32 46h12M34 46v10M42 46v10" stroke="${B}" stroke-width="3"/>` + hood(44, 40, .6) + hood(52, 40, .6),
    sword: `<path d="M30 4v34" stroke="${B}" stroke-width="5"/><path d="M22 14h16" stroke="${B}" stroke-width="4"/><ellipse cx="30" cy="46" rx="16" ry="7" fill="#ccc"/><ellipse cx="22" cy="44" rx="8" ry="6" fill="#ccc"/><ellipse cx="38" cy="44" rx="8" ry="6" fill="#ccc"/>` + [6, 14, 22, 30, 38, 46].map((x) => `<rect x="${x}" y="52" width="6" height="6" fill="${B}"/>`).join(''),
    door: `<path d="M6 14h22v44H6z" fill="${B}"/><path d="M10 42l4 8" stroke="${W}" stroke-width="2"/>` + hood(30, 20, 1.4),
    arrow: hood(4, 18, 1.8) + `<path d="M42 38h16M52 33l6 5-6 5" stroke="${B}" stroke-width="3" fill="none" stroke-linecap="round"/>`,
    arc: `<path d="M8 42q22-20 44 0l-4 8q-18-14-36 0z" fill="${B}"/>`,
    sun: `<circle cx="30" cy="18" r="9" fill="#ccc"/>` + Array.from({ length: 12 }, (_, i) => { const a = i * Math.PI / 6; return `<path d="M${30 + Math.cos(a) * 11} ${18 + Math.sin(a) * 11}L${30 + Math.cos(a) * 15} ${18 + Math.sin(a) * 15}" stroke="#bbb" stroke-width="2"/>`; }).join('') + `<path d="M24 58V24a6 6 0 0 1 12 0v34z" fill="${B}"/>` + [4, 13, 41, 50].map((x) => `<rect x="${x}" y="46" width="8" height="12" fill="${B}"/>`).join(''),
    chain: `<circle cx="18" cy="42" r="14" fill="${B}"/><path d="M30 46h6M38 44l4 4M44 42h4" stroke="${B}" stroke-width="4" stroke-linecap="round"/><path d="M48 58V20a5 5 0 0 1 10 0v38z" fill="${B}"/>`,
    arch: hood(2, 30, 1.2) + hood(36, 30, 1.2) + `<path d="M22 58V36a8 8 0 0 1 16 0v22" fill="none" stroke="${B}" stroke-width="2.2" stroke-dasharray="3 3"/>`,
    handCrown: `<path d="M4 18c10-4 22-4 34 0l14-2 2 4-12 4H10z" fill="${B}"/>` + [12, 20, 28].map((x) => `<path d="M${x} 24l2 4v2" stroke="${B}" stroke-width="2"/>`).join('') + [6, 24, 42].map((x) => `<rect x="${x}" y="42" width="12" height="14" fill="${B}"/><circle cx="${x + 4}" cy="48" r="1.6" fill="${W}"/><circle cx="${x + 8}" cy="48" r="1.6" fill="${W}"/>`).join('') + kingH(26, 30, .5),
    helm: `<path d="M14 22a16 16 0 0 1 32 0v24c0 6-6 10-16 10s-16-4-16-10z" fill="#aaa" stroke="${B}" stroke-width="2.5"/><path d="M14 30h32" stroke="${B}" stroke-width="3"/><path d="M20 36h20v8H20z" fill="${B}"/><path d="M24 38v4M28 38v4M32 38v4M36 38v4" stroke="#aaa" stroke-width="1.5"/><circle cx="24" cy="33" r="1.6" fill="${W}"/><circle cx="36" cy="33" r="1.6" fill="${W}"/>`,
    scales: `<path d="M30 10v44M10 22h40M22 56h16" stroke="${B}" stroke-width="3.5"/><path d="M4 36q6 6 12 0zM44 36q6 6 12 0z" fill="${B}"/><path d="M10 22l-6 14M10 22l6 14M50 22l-6 14M50 22l6 14" stroke="${B}" stroke-width="1.5"/>`,
    meat: `<ellipse cx="28" cy="36" rx="22" ry="18" fill="#aaa"/><circle cx="38" cy="30" r="7" fill="${W}"/><circle cx="38" cy="30" r="3.5" fill="#aaa"/>`,
    hands: `<rect x="10" y="14" width="40" height="14" rx="3" fill="#888"/><circle cx="20" cy="21" r="2.5" fill="${W}"/>` + [10, 22, 34, 46].map((x) => `<path d="M${x} 58V30l4-4 4 4v28z" fill="${B}"/>`).join(''),
    bomb: `<circle cx="30" cy="32" r="6" fill="none" stroke="${B}" stroke-width="3"/>` + [0, 120, 240].map((r) => `<g transform="rotate(${r} 30 32)"><path d="M30 26a11 11 0 1 1 -10 -6" fill="none" stroke="${B}" stroke-width="5"/></g>`).join('') + `<circle cx="30" cy="32" r="18" fill="none" stroke="${B}" stroke-width="2.5"/>`,
    tree: kingH(2, 24, 1.5) + `<path d="M46 58V34l-6-8M46 40l7-8M46 34l-2-10" stroke="${B}" stroke-width="2.5" fill="none" stroke-linecap="round"/>`,
    coins: `<path d="M6 54h36l-18-6z" fill="${B}"/>` + [0, 1, 2].map((i) => `<ellipse cx="14" cy="${48 - i * 4}" rx="7" ry="3" fill="#ccc" stroke="${B}" stroke-width="1.2"/>`).join('') + `<path d="M38 56V14a7 7 0 0 1 14 0v42z" fill="${B}"/><circle cx="42" cy="18" r="1.5" fill="${W}"/><circle cx="48" cy="18" r="1.5" fill="${W}"/>`,
    dots: [[12, 16, 4], [28, 10, 5], [46, 18, 4], [20, 32, 6], [40, 34, 3], [10, 48, 5], [32, 50, 6], [50, 46, 4]].map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${B}"/>`).join(''),
    stacks: [[8, 2], [26, 4], [44, 7]].map(([x, n]) => Array.from({ length: n }, (_, i) => `<ellipse cx="${x + 6}" cy="${56 - i * 4}" rx="7" ry="3" fill="#ddd" stroke="${B}" stroke-width="1.2"/>`).join('') + `<path d="M${x + 3} ${54 - n * 4 - 12}v12h6v-12a3 3 0 0 0-6 0" fill="${B}"/>`).join(''),
    fist: `<path d="M18 12h22a8 8 0 0 1 8 8v18c0 8-8 12-14 12H22c-6 0-10-4-10-10V18z" fill="${B}"/><path d="M20 22h22M20 30h22M20 38h20" stroke="${W}" stroke-width="1.5"/>` + Array.from({ length: 9 }, (_, i) => `<rect x="${3 + i * 6}" y="52" width="5" height="6" fill="${B}"/>`).join(''),
    scroll: `<text x="30" y="20" font-size="9" font-family="Georgia,serif" font-style="italic" text-anchor="middle">Deed of Tithe</text><path d="M10 28h40M10 34h40M10 40h34M10 46h40M10 52h26" stroke="${B}" stroke-width="1.6"/>`,
    axe: `<path d="M8 10v48" stroke="${B}" stroke-width="3"/><path d="M8 12q14 4 10 14L8 22z" fill="${B}"/>` + [[18, 28], [32, 26], [46, 28]].map(([x, y]) => `<path d="M${x} ${y + 30}V${y + 8}a6 6 0 0 1 12 0v22z" fill="#aaa" stroke="${B}" stroke-width="1.8"/><path d="M${x + 2} ${y + 16}h8" stroke="${B}" stroke-width="2"/>`).join(''),
    flame: `<path d="M8 58c-4-12 6-14 4-24 8 6 4 14 10 16-2-8 4-14 2-22 10 8 10 18 8 30z" fill="#ccc"/><path d="M52 58c4-12-6-14-4-24-8 6-4 14-10 16 2-8-4-14-2-22-10 8-10 18-8 30z" fill="#ccc"/><path d="M16 58V30a14 14 0 0 1 28 0v28z" fill="${B}"/><ellipse cx="24" cy="36" rx="3.6" ry="2.4" fill="${W}"/><ellipse cx="36" cy="36" rx="3.6" ry="2.4" fill="${W}"/>`,
    plague: `<path d="M14 20a10 10 0 0 1 20 0v4l18 12-18-2v24H14z" fill="#999"/><circle cx="22" cy="22" r="3" fill="${B}"/><path d="M14 18h20l-2-8H16z" fill="${B}"/>`,
    eye: `<path d="M4 30q26-26 52 0-26 26-52 0z" fill="${W}" stroke="${B}" stroke-width="3"/><circle cx="30" cy="30" r="10" fill="${B}"/><circle cx="34" cy="26" r="3" fill="${W}"/>`,
    kneel: `<path d="M12 22l40-6v8l-40 6z" fill="${B}"/><path d="M22 58V40a8 8 0 0 1 16 0v18z" fill="${B}"/><circle cx="27" cy="44" r="1.5" fill="${W}"/><circle cx="33" cy="44" r="1.5" fill="${W}"/>`,
    anchor: `<rect x="2" y="30" width="56" height="28" rx="4" fill="#999"/><path d="M14 30V12a5 5 0 0 1 10 0v18" fill="${B}"/><path d="M20 30q6 10 16 12" stroke="${B}" stroke-width="2.5" stroke-dasharray="3 2" fill="none"/><rect x="34" y="38" width="10" height="16" rx="1" fill="#666" transform="rotate(-24 39 46)"/>`,
    dog: kingH(4, 24, 1.4) + `<path d="M42 58V48l-4-4 2-6 4 4h6l4-4 2 6-4 4v10z" fill="${B}"/><circle cx="46" cy="46" r="1.2" fill="${W}"/><circle cx="50" cy="46" r="1.2" fill="${W}"/>`,
    fire: `<path d="M4 58c-2-14 8-18 6-30 10 8 6 18 14 20-2-10 6-16 4-26 12 10 14 22 10 36 8-6 6-14 12-20 6 10 6 18 4 20z" fill="${B}"/>` + [16, 24, 32, 40].map((x) => `<rect x="${x}" y="50" width="5" height="8" fill="${W}" stroke="${B}"/>`).join(''),
    sack: `<path d="M10 58V20a10 10 0 0 1 20 0v38z" fill="${B}"/><path d="M34 58V28h22v30z" fill="${B}"/><path d="M28 42c-6 0-8 10 0 12s8-12 0-12z" fill="#999" stroke="${B}" stroke-width="1.5"/>`,
    cage: `<path d="M14 54V26q16-20 32 0v28" fill="none" stroke="${B}" stroke-width="2.5"/>` + [20, 26, 34, 40].map((x) => `<path d="M${x} 54V22" stroke="${B}" stroke-width="1.6"/>`).join('') + `<path d="M10 54h40v4H10z" fill="${B}"/><circle cx="30" cy="8" r="3" fill="none" stroke="${B}" stroke-width="2"/><path d="M27 52V40a3 3 0 0 1 6 0v12z" fill="${B}"/>`,
    wave: `<path d="M2 40q14-8 28 0t28 0v18H2z" fill="#999"/><rect x="18" y="26" width="8" height="18" fill="${B}"/><rect x="34" y="26" width="8" height="18" fill="${B}"/>`,
    snake: `<path d="M8 54c0-16 22-10 22-26 0-10-12-12-14-6" fill="none" stroke="${B}" stroke-width="6" stroke-linecap="round"/><path d="M34 54c0-12 18-8 18-20 0-8-8-10-12-6" fill="none" stroke="${B}" stroke-width="6" stroke-linecap="round"/><circle cx="18" cy="20" r="5" fill="${B}"/><circle cx="42" cy="28" r="5" fill="${B}"/>`,
    eyes: [[12, 14, 1], [36, 10, 1.2], [24, 30, .8], [46, 30, 1], [10, 44, .9], [34, 48, 1.1]].map(([x, y, s]) => `<g transform="translate(${x} ${y}) scale(${s})"><path d="M-9 0q9-8 18 0-9 8-18 0z" fill="${B}"/><circle r="2.6" fill="${W}"/></g>`).join(''),
    wanted: `<path d="M14 8h32l2 50H12z" fill="#555"/><text x="30" y="17" fill="${W}" font-size="6.5" font-family="Georgia,serif" text-anchor="middle">WANTED</text><path d="M22 52V34a8 8 0 0 1 16 0v18z" fill="${B}"/><circle cx="27" cy="36" r="1.6" fill="${W}"/><circle cx="33" cy="36" r="1.6" fill="${W}"/>`,
    castle: kingH(20, 14, 1) + `<rect x="18" y="38" width="24" height="20" fill="${B}"/>` + [2, 9, 46, 53].map((x) => `<rect x="${x}" y="50" width="6" height="8" fill="${B}"/>`).join(''),
    horse: `<path d="M4 58V40q4-10 14-12l6-10 6 4 2 6h20v22H40V48H16v10z" fill="${B}"/><rect x="34" y="20" width="7" height="16" fill="${B}"/><rect x="44" y="20" width="7" height="16" rx="3.5" fill="${B}"/>`,
  };
  const glyph = (k) => `<svg viewBox="0 0 60 60">${G[k] || G.dots}</svg>`;
  const nobleBack = () => `<svg viewBox="0 0 100 140" preserveAspectRatio="none"><rect width="100" height="140" fill="${W}"/>${[0, 1, 2, 3].map((r) => [0, 1, 2].map((c) => hood(10 + c * 30, 8 + r * 33, 1.15)).join('')).join('')}</svg>`;
  const kingBack = () => `<svg viewBox="0 0 100 140" preserveAspectRatio="none"><rect width="100" height="140" fill="${W}"/><path d="M14 132V40l9-28 9 28 9-28 9 28 9-28 9 28 9-28 9 28v92z" fill="${B}"/><circle cx="38" cy="86" r="7" fill="${W}"/><circle cx="62" cy="86" r="7" fill="${W}"/></svg>`;

  function cardHTML(key, opts = {}) {
    const d = CARDS[key];
    if (!d) return '';
    const k = d.deck === 'king';
    let text = d.text ? esc(d.text) : (d.options || []).map((o) => esc(o.text)).join('<div class="or"><span>or</span></div>');
    return `<div class="card ${k ? 'k' : ''} ${opts.compact ? 'compact' : ''} ${d.name.length > 11 || Math.max(...d.name.split(' ').map((w) => w.length)) >= 10 ? 'lt' : ''} ${opts.cls || ''}" data-key="${key}" ${opts.uid ? `data-uid="${opts.uid}"` : ''} ${opts.style ? `style="${opts.style}"` : ''}>
      ${k ? `<div class="deckmark">${crownSVG()}</div>` : ''}
      <div class="ti">${esc(d.name)}</div><div class="tx">${text}</div><div class="ic">${k ? glyph(d.icon).replace(/#000/g, '@@').replace(/#fbfaf6/g, '#000').replace(/@@/g, '#fbfaf6') : glyph(d.icon)}</div></div>`;
  }
  const backHTML = (deck, style = '') => `<div class="card back" style="${style}">${deck === 'king' ? kingBack() : nobleBack()}</div>`;
  function dieHTML(v, cls = '') {
    const pips = { 1: [5], 2: [1, 9], 3: [1, 5, 9], 4: [1, 3, 7, 9], 5: [1, 3, 5, 7, 9], 6: [1, 3, 4, 6, 7, 9] }[v] || [];
    return `<div class="die ${cls}">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map((i) => `<i style="${pips.includes(i) ? 'visibility:visible' : ''}"></i>`).join('')}</div>`;
  }
  function setDie(el, v) { const pips = { 1: [5], 2: [1, 9], 3: [1, 5, 9], 4: [1, 3, 7, 9], 5: [1, 3, 5, 7, 9], 6: [1, 3, 4, 6, 7, 9] }[v] || []; $$('i', el).forEach((i, n) => { i.style.visibility = pips.includes(n + 1) ? 'visible' : 'hidden'; }); }

  // ------------------------------------------------------------------ network
  const App = { screen: 'home', v: null, lobby: null, me: null, lastSeq: 0, offset: 0, net: null, ui: {}, mode: null };
  window.App = App;

  class OnlineNet {
    constructor() {
      this.s = window.io({ transports: ['websocket', 'polling'] });
      this.s.on('state', (v) => App.onState(v));
      this.s.on('react', (x) => showReaction(x));
      // a sealed copy of the table, kept in case the server restarts (only the server can open it)
      this.s.on('snap', (x) => { if (!x || !x.code || !x.blob) return; store.set('snap', { code: x.code, blob: x.blob });
        if (x.restarting) { this.restarting = true; const p = pill(); p.textContent = 'The server is updating. Your game will carry on in a moment.'; p.className = 'on'; } });
      this.s.on('connect', () => { const sess = store.get('session'); if (sess && App.screen !== 'home' && !this._rj) this.rejoin(sess); });
      // A clear, lasting notice while the connection is down (a dropped signal, or a free server waking up).
      let t1, t2; const pill = () => $('#conn') || document.body.appendChild(Object.assign(document.createElement('div'), { id: 'conn', role: 'status' }));
      const down = () => { clearTimeout(t1); clearTimeout(t2);
        t1 = setTimeout(() => { const p = pill(); p.textContent = this.restarting ? 'The server is updating. Your game will carry on in a moment.' : 'Reconnecting…'; p.className = 'on'; }, this.restarting ? 0 : 1500);
        t2 = setTimeout(() => { pill().textContent = 'Still reconnecting. If nobody has played for a while, the server can take up to a minute to wake up.'; }, 9000); };
      this.s.on('disconnect', down); this.s.on('connect_error', () => { if (!t1) down(); });
      this.s.on('connect', () => { this.everConnected = true; clearTimeout(t1); clearTimeout(t2); t1 = t2 = null; this.restarting = false; const p = $('#conn'); if (p && p.className === 'on') { p.className = ''; toast('Reconnected'); } });
    }
    // Wait for the connection (a free server that's been asleep can take up to a minute to wake).
    ready(ms = 90000) {
      if (this.s.connected) return Promise.resolve(true);
      return new Promise((res) => {
        const p = () => $('#conn') || document.body.appendChild(Object.assign(document.createElement('div'), { id: 'conn', role: 'status' }));
        const w = setTimeout(() => { const el = p(); el.textContent = this.everConnected ? 'Reconnecting…' : 'Waking the server… The first visit after a quiet spell can take up to a minute.'; el.className = 'on'; }, 1200);
        const done = (ok) => { clearTimeout(w); clearTimeout(t); this.s.off('connect', on); const el = $('#conn'); if (el && !this.restarting && this.s.connected) el.className = ''; res(ok); };
        const on = () => done(true); const t = setTimeout(() => done(false), ms);
        this.s.on('connect', on);
      });
    }
    async call(ev, p) {
      if (!(await this.ready())) return { ok: false, error: 'Can’t reach the server. Check your signal and try again.' };
      const r = await new Promise((res) => { const t = setTimeout(() => res({ ok: false, error: 'The server didn’t respond. Try again in a moment.' }), 10000); this.s.emit(ev, p, (x) => { clearTimeout(t); res(x || { ok: true }); }); });
      // the server says we're not at a table any more: try to sit back down once, otherwise go home
      if (r && !r.ok && r.error === 'No room' && !['join', 'restore', 'create', 'peek', 'leave'].includes(ev)) { this.lost(); return { ok: false, quiet: true }; }
      return r;
    }
    lost() {
      if (this._lost) return; this._lost = true;
      const sess = store.get('session');
      const home = (msg) => { store.del('session'); store.del('snap'); history.replaceState(null, '', location.pathname); if (App.screen !== 'home') App.go('home'); if (msg) toast(msg); };
      (sess ? this.rejoin(sess) : Promise.resolve({ ok: false })).then((x) => { if (!x.ok && App.screen !== 'home') home(sess ? null : 'You’ve left that game.'); }).finally(() => { this._lost = false; });
    }
    rejoin(sess) { if (this._rj) return this._rj; this._rj = this._rejoin(sess).finally(() => { this._rj = null; }); return this._rj; }
    async _rejoin(sess) {
      const join = () => this.call('join', { code: sess.code, token: sess.token, name: store.get('name', '') });
      let r = await join();
      // the table is gone because the server restarted: hand back our sealed copy and join again
      const snap = store.get('snap');
      if (!r.ok && r.error === 'Room not found' && snap && snap.code === sess.code) {
        const rr = await this.call('restore', { blob: snap.blob });
        if (rr.ok) r = await join(); else r = rr;
      }
      if (!r.ok) {
        store.del('session'); store.del('snap'); history.replaceState(null, '', location.pathname); App.go('home');
        toast(r.error === 'Room not found' || r.error === 'That game has ended' ? 'That game has ended.' : r.error);
      }
      return r;
    }
    act(a) { return this.call('act', a); }
  }
  class SoloNet {
    constructor(name, bots, saved, guided) {
      this.pending = false;
      this.guided = !!(saved ? saved.guided : guided);
      // with the guide on, bots take their time and you get longer to decide, so there's time to read
      const opts = Object.assign({ onChange: () => this.push() }, this.guided ? { botDelay: [1800, 3400], timeScale: 1.6 } : {});
      if (saved) { // carry on a game the phone closed (it's rebuilt by replaying it exactly)
        this.room = window.OKOCRoom.Room.restore(saved.snap, opts);
        this.me = saved.me; return;
      }
      this.room = new window.OKOCRoom.Room('SOLO', opts);
      this.room.settings.negotiationSecs = this.guided ? 90 : 45;
      this.me = this.room.join(name).id;
      for (let i = 0; i < bots; i++) this.room.addBot();
    }
    static resume(saved) { try { const n = new SoloNet(null, 0, saved); return n.room && n.room.game && n.room.game.P(n.me) ? n : null; } catch (e) { return null; } }
    push() { if (this.pending) return; this.pending = true; setTimeout(() => { this.pending = false; App.onState(this.room.viewFor(this.me)); }, 0); this.save(); }
    // Keep the game on this phone so it survives the page closing (switching apps, a flat battery, the Tube).
    save() {
      if (this._saveT) return;
      this._saveT = setTimeout(() => {
        this._saveT = null; const g = this.room.game;
        if (g && !g.over && App.net === this) store.set('solo', { v: 1, me: this.me, at: Date.now(), round: g.round, guided: this.guided, snap: this.room.snapshot() });
        else if (!g || g.over) store.del('solo');
      }, 1500);
    }
    call(ev, p) {
      const r = this.room;
      switch (ev) {
        case 'start': return Promise.resolve(r.start());
        case 'addBot': r.addBot(); return Promise.resolve({ ok: true });
        case 'kick': r.remove(p.id); return Promise.resolve({ ok: true });
        case 'setting': r.setSetting(p.key, p.value); return Promise.resolve({ ok: true });
        case 'rematch': r.restart(); return Promise.resolve(r.start());
        case 'endGame': r.endGame('host-ended'); return Promise.resolve({ ok: true });
        case 'act': return Promise.resolve(r.act(this.me, p));
        case 'leave': r.stopTimers(); clearTimeout(this._saveT); this._saveT = null; store.del('solo'); return Promise.resolve({ ok: true });
      }
      return Promise.resolve({ ok: false });
    }
    act(a) { return this.call('act', a); }
  }

  async function send(a) {
    const r = await App.net.act(a);
    if (r && !r.ok && r.error) toast(r.error);
    return r;
  }

  // ------------------------------------------------------------------ anonymous stats (GoatCounter: no cookies, no personal data)
  // Only on the online site; the solo file has no tracking. Each event counts once per visitor per game.
  const tracked = new Set();
  function track(name, title, once) {
    try {
      if (once) { if (tracked.has(once)) return; tracked.add(once); }
      if (window.goatcounter && window.goatcounter.count) window.goatcounter.count({ path: name, title: title || name, event: true });
    } catch (e) { /* stats must never break the game */ }
  }

  // ------------------------------------------------------------------ state routing
  App.onState = function (v) {
    App.offset = (v.now || Date.now()) - Date.now();
    App.lobby = v.lobby; App.me = v.lobby.you; App.spectating = !!v.lobby.spectating;
    noticeSpectators(v.lobby);
    if (v.game) {
      const first = App.screen !== 'game' || !App.v;
      App.v = v.game;
      if (first) { App.lastSeq = Math.max(0, ...v.game.events.map((e) => e.seq)); if (!App.v.round) App.lastSeq = 0; App.go('game');
        track(App.mode === 'solo' ? 'played-solo' : 'played-online', App.mode === 'solo' ? 'Played a game against bots' : 'Played a game with friends', 'start:' + (v.lobby.code || 'solo') + ':' + (v.gameNo || 0));
      }
      if (v.game.over) store.del('snap');
      if (v.game.over) track('finished-game', 'Finished a game', 'over:' + (v.lobby.code || 'solo') + ':' + (v.gameNo || 0));
      renderGame();
    } else {
      App.v = null;
      if (App.screen !== 'lobby') App.go('lobby'); else renderLobby();
    }
  };
  const now = () => Date.now() + App.offset;

  App.go = function (screen) {
    App.screen = screen;
    if (screen !== 'game') { closeReactions(); $$('.react-bubble').forEach((b) => b.remove()); }
    if (screen !== 'game') Coach.hide();
    closeSheet(true); $('#fx').innerHTML = ''; $('.end') && $('.end').remove();
    if (screen === 'home') renderHome();
    if (screen === 'lobby') renderLobby();
    if (screen === 'game') buildGame();
  };

  // ------------------------------------------------------------------ toasts
  function toast(msg, ms = 2600) {
    if (!msg || [...$$('#toasts .toast')].some((t) => t.textContent === msg)) return; // never stack the same message
    const el = document.createElement('div'); el.className = 'toast'; el.textContent = msg;
    $('#toasts').appendChild(el); setTimeout(() => el.remove(), ms);
  }

  // ------------------------------------------------------------------ home
  function renderHome() {
    const name = store.get('name', '');
    const params = new URLSearchParams(location.search);
    const roomQ = (params.get('room') || '').toUpperCase();
    let bots = store.get('bots', 4);
    let botLevel = store.get('botLevel', 'normal'); if (!BOT_LEVEL_NAMES[botLevel]) botLevel = 'normal';
    const guided = store.get('guide', !store.get('guidedDone', false)); // on for a first game, then remembered
    if (ONLINE && roomQ.length === 4) return renderJoin(roomQ, name);
    const saved = store.get('solo'); const resumable = !!(saved && saved.v === 1 && saved.snap && Date.now() - saved.at < 7 * 86400000);
    $('#app').innerHTML = `
      <main class="home">
        <div class="mast">
          <h1 class="wordmark display"><span>One King</span><span class="row2"><span>One Crown</span><span class="crownmark fig" id="homeFig">${figureSVG(true)}</span></span></h1>
          <p class="tag">Scheme, bluff and betray your way to the throne. Four rounds. One crown. Everyone is lying.</p>
        </div>
        <div class="panel">
          <div class="field"><label for="nm">Your name</label><input id="nm" maxlength="18" autocomplete="nickname" placeholder="Lady Ashcombe" value="${esc(name)}"></div>
          ${ONLINE ? `
            <button class="btn wide" id="create">Host a game</button>
            <div class="row"><input id="code" class="field code-input" maxlength="4" placeholder="CODE" value="${esc(roomQ)}" style="height:52px;border-radius:999px;border:2px solid #000;background:#fbfaf6;font-size:18px;font-weight:900;padding:0 12px;min-width:0"><button class="btn ghost" id="join">Join</button></div>
            <div class="divider">or practise alone</div>` : ''}
          <div class="field"><label>Bots at your table</label><div class="bots-pick" id="bots">${[3, 4, 5, 6, 7].map((n) => `<button data-n="${n}" class="${n === bots ? 'on' : ''}">${n}</button>`).join('')}</div></div>
          <div class="field"><label>How cunning are the bots?</label><div class="bots-pick" id="botLevel">${Object.entries(BOT_LEVEL_NAMES).map(([k, t]) => `<button data-l="${k}" class="${k === botLevel ? 'on' : ''}">${t}</button>`).join('')}</div></div>
          <label class="rx-toggle guide-toggle"><span><b>Guide me through it</b><br><span class="sub">The King explains each card and phase as you play</span></span><input type="checkbox" id="guide" ${guided ? 'checked' : ''}><i></i></label>
          ${resumable ? `<button class="btn wide" id="resume">Continue your game against bots</button>` : ''}
          <button class="btn ${ONLINE || resumable ? 'ghost' : ''} wide" id="solo">${resumable ? 'New game against bots' : 'Play against bots'}</button>
          <button class="btn ghost small" id="rulesBtn" style="justify-self:center;box-shadow:none;text-decoration:underline">New here? Learn to play</button>
          <button class="btn ghost small fx-link" data-fxbtn-text>Sound & vibration</button>
        </div>
        <p class="foot">Unofficial fan adaptation of <a href="https://onecrown.store" target="_blank" rel="noopener">One King One Crown</a> by Yancey International. Adapted for digital play. Free and non-commercial, with anonymous visit counts (no cookies). Shared under <a href="https://creativecommons.org/licenses/by-nc-sa/4.0/" target="_blank" rel="noopener">CC BY-NC-SA 4.0</a>.</p>
      </main>`;
    startBlinking();
    const getName = () => {
      let n = $('#nm').value.trim();
      if (!n) { n = ['Lord Ashby', 'Lady Wren', 'Sir Percival', 'Lady Marlowe', 'Lord Fitch', 'Dame Hollis'][Math.floor(Math.random() * 6)]; $('#nm').value = n; }
      store.set('name', n); return n;
    };
    $('#bots').onclick = (e) => { const b = e.target.closest('button'); if (!b) return; bots = +b.dataset.n; store.set('bots', bots); $$('#bots button').forEach((x) => x.classList.toggle('on', x === b)); };
    $('#botLevel').onclick = (e) => { const b = e.target.closest('button'); if (!b) return; botLevel = b.dataset.l; store.set('botLevel', botLevel); $$('#botLevel button').forEach((x) => x.classList.toggle('on', x === b)); };
    $('#guide').onchange = (e) => store.set('guide', e.target.checked);
    $('#solo').onclick = () => {
      store.del('solo'); App.mode = 'solo';
      const g = $('#guide').checked; if (g) Coach.start(); else Coach.stop();
      App.net = new SoloNet(getName(), bots, null, g); App.net.room.settings.botLevel = botLevel; App.net.call('start').then(() => App.net.push());
    };
    if ($('#resume')) $('#resume').onclick = () => {
      const n = SoloNet.resume(store.get('solo'));
      if (!n) { store.del('solo'); toast('Sorry, that game couldn’t be picked up again.'); return renderHome(); }
      App.mode = 'solo'; App.net = n; if (n.guided) Coach.start(); else Coach.stop(); n.room.changed();
    };
    $('#rulesBtn').onclick = openKingTour;
    if (ONLINE) {
      $('#create').onclick = () => goOnline('create', { name: getName() });
      $('#join').onclick = () => { const c = $('#code').value.trim().toUpperCase(); if (c.length !== 4) return toast('Enter the 4-letter room code'); goOnline('join', { code: c, name: getName() }); };
      $('#code').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('#join').click(); });
    }
  }

  const BOT_LEVEL_NAMES = { easy: 'Easy', normal: 'Normal', ruthless: 'Ruthless' };
  async function goOnline(ev, payload) {
    if (!(App.net instanceof OnlineNet)) App.net = App.onlineNet || (App.onlineNet = new OnlineNet());
    App.mode = 'online';
    Coach.stop();
    if (navigator.onLine === false) { toast('You’re offline. Games with friends need a connection, but you can play against bots.'); return { ok: false }; }
    if (App._going) return { ok: false }; // one tap is enough while the server wakes up
    App._going = true; $$('#create, #join, #joinBtn').forEach((b) => b.setAttribute('aria-busy', 'true'));
    let r; try { r = await App.net.call(ev, payload); } finally { App._going = false; $$('[aria-busy]').forEach((b) => b.removeAttribute('aria-busy')); }
    if (!r.ok) { toast(r.error === 'Room not found' ? 'There’s no game with that code right now.' : r.error === 'That game has ended' ? 'That game has ended.' : (r.error || 'Could not join')); return r; }
    store.set('session', { code: r.code, token: r.token });
    history.replaceState(null, '', location.pathname + '?room=' + r.code);
    if (r.spectating) toast('A game is in progress. You’re watching, and you’ll be seated in the next game.');
    return r;
  }

  // Shown when someone scans the host's QR code: one name field, one button.
  function renderJoin(code, name) {
    $('#app').innerHTML = `
      <main class="home">
        <div class="mast">
          <p class="tag" style="margin:0 0 6px">You've been summoned to court</p>
          <h1 class="wordmark display"><span class="row2"><span>${esc(code)}</span><span class="crownmark fig">${figureSVG(true)}</span></span></h1>
        </div>
        <form class="panel" id="joinForm">
          <div class="field"><label for="nm">Your name at the table</label><input id="nm" maxlength="18" autocomplete="nickname" placeholder="Lady Ashcombe" value="${esc(name)}"></div>
          <button class="btn wide" type="submit" id="join">Join the game</button>
          <button class="btn ghost small" type="button" id="notThis" style="justify-self:center;box-shadow:none;text-decoration:underline">Host or practise instead</button>
        </form>
        <p class="foot">Unofficial fan adaptation of <a href="https://onecrown.store" target="_blank" rel="noopener">One King One Crown</a> by Yancey International · <a href="https://creativecommons.org/licenses/by-nc-sa/4.0/" target="_blank" rel="noopener">CC BY-NC-SA 4.0</a></p>
      </main>`;
    startBlinking();
    // make sure the table is still open before asking for a name
    const net = App.onlineNet || (App.onlineNet = new OnlineNet());
    net.call('peek', { code, token: (store.get('session') || {}).token }).then((r) => {
      if (!$('#joinForm')) return;
      if (r && r.ok && r.open === false) { history.replaceState(null, '', location.pathname); renderHome(); toast(r.error === 'That game has ended' ? `That game (${code}) has ended.` : `There’s no game with the code ${code} right now.`); }
    });
    if (!name) setTimeout(() => $('#nm') && $('#nm').focus(), 300);
    $('#joinForm').onsubmit = async (e) => {
      e.preventDefault();
      const n = $('#nm').value.trim(); if (!n) { toast('Enter your name'); return $('#nm').focus(); }
      store.set('name', n);
      $('#join').disabled = true;
      const r = await goOnline('join', { code, name: n });
      if (!r.ok) { $('#join').disabled = false; if (/not found|ended/i.test(r.error || '')) { history.replaceState(null, '', location.pathname); renderHome(); } }
    };
    $('#notThis').onclick = () => { history.replaceState(null, '', location.pathname); renderHome(); };
  }


  // ------------------------------------------------------------------ lobby
  let lobbyInfo = null;
  async function renderLobby() {
    const L = App.lobby; if (!L) return;
    const host = L.hostId === App.me;
    const n = L.members.length;
    if (App.mode === 'online' && !lobbyInfo) { try { lobbyInfo = await (await fetch('/api/info')).json(); } catch (e) { lobbyInfo = { base: location.origin }; } }
    const base = (lobbyInfo && lobbyInfo.base) || location.origin;
    const joinUrl = `${base}/?room=${L.code}`;
    $('#app').innerHTML = `
      <main class="lobby">
        <div class="top"><button class="icon-btn" id="leave" aria-label="Leave">${ICON.back}</button><button class="icon-btn" data-fxbtn aria-label="Sound & vibration" style="margin-left:auto">${fxIcon()}</button><button class="icon-btn" id="rulesBtn" aria-label="How to play">${ICON.book}</button></div>
        ${App.mode === 'online' ? `
          <div class="room-code display">${esc(L.code)}</div>
          <p class="hint">${lobbyInfo && lobbyInfo.online ? 'Everyone plays on their own phone. Send them the link, or let them scan the code.' : 'Everyone joins on their own phone. Same Wi-Fi as the host laptop.'}</p>
          <div class="join-box"><img alt="QR code to join" src="/api/qr?u=${encodeURIComponent(joinUrl)}"><div><div class="url">${esc(joinUrl.replace(/^https?:\/\//, '')).replace('/?room=', '<wbr>/?room=')}</div><div class="sub">Scan, or open the address and enter code ${esc(L.code)}.</div></div></div>` : `<div class="room-code display" style="font-size:56px">Your court</div><p class="hint">You against ${n - 1} scheming bots.</p>`}
          <button class="btn small ghost" id="shareLink" style="margin:10px auto 16px;display:block">${navigator.share ? 'Share link' : 'Copy link'}</button>
        <div class="members">
          ${L.members.map((m) => `<div class="member"><div class="fig" style="--c:${m.color}">${figureSVG(false)}</div><div class="nm">${esc(m.name)}</div><div class="tagline">${m.id === L.hostId ? 'Host' : m.bot ? 'Bot' : m.connected ? 'Ready' : 'Away'}${m.id === App.me ? ' · you' : ''}</div><span style="position:absolute;left:12px;top:12px;width:10px;height:10px;border-radius:50%;background:${m.color}"></span>${host && m.id !== App.me ? `<button class="x" data-kick="${m.id}" aria-label="Remove ${esc(m.name)}">×</button>` : ''}</div>`).join('')}
          ${host && n < 8 ? `<button class="member empty" id="addBot">+ Add a bot</button>` : ''}
        </div>
        ${(L.spectators || []).length ? `<p class="watching-line">${EYE}<span>Watching: ${L.spectators.map((s) => esc(s.id === App.me ? 'you' : s.name)).join(', ')}</span></p>` : ''}
        ${L.spectating ? `<div class="actions" style="margin-top:12px"><button class="btn wide" id="sitDown" ${n >= 8 ? 'disabled' : ''}>${n >= 8 ? 'Table is full' : 'Take a seat'}</button></div>` : ''}
        ${L.members.some((m) => m.bot && !m.standIn) ? (host ? `<div class="settings">Bots <span class="seg" id="botLvl">${Object.entries(BOT_LEVEL_NAMES).map(([k, t]) => `<button data-l="${k}" class="${(L.settings.botLevel || 'normal') === k ? 'on' : ''}">${t}</button>`).join('')}</span></div>` : `<p class="hint" style="text-align:center">Bots: ${BOT_LEVEL_NAMES[L.settings.botLevel || 'normal']}</p>`) : ''}
        ${host ? `<div class="settings">Negotiation time <span class="seg" id="nego">${[30, 60, 90, 120].map((s) => `<button data-s="${s}" class="${L.settings.negotiationSecs === s ? 'on' : ''}">${({ 30: '30s', 60: '1 min', 90: '90s', 120: '2 min' })[s]}</button>`).join('')}</span></div>` : ''}
        <div class="actions">
          ${host ? `<button class="btn wide" id="start" ${n < 4 ? 'disabled' : ''}>${n < 4 ? `Need ${4 - n} more to start` : `Start with ${n} players`}</button>` : `<p class="hint" style="text-align:center">Waiting for the host to start…</p>`}
        </div>
      </main>`;
    $$('.member .fig').forEach((f) => (f.style.setProperty('--lx', 0)));
    startBlinking();
    $('#leave').onclick = () => { App.net.call('leave'); store.del('session'); history.replaceState(null, '', location.pathname); App.go('home'); };
    $('#rulesBtn').onclick = () => openWalkthrough(true);
    const sd = $('#sitDown'); if (sd) sd.onclick = () => App.net.call('seatNext', { on: true });
    const sl = $('#shareLink'); if (sl) sl.onclick = async () => {
      try { if (navigator.share) await navigator.share({ title: 'One King One Crown', text: `Join my table: code ${L.code}`, url: joinUrl }); else { await navigator.clipboard.writeText(joinUrl); toast('Link copied'); } }
      catch (e) { if (e && e.name !== 'AbortError') toast(joinUrl); }
    };
    const ab = $('#addBot'); if (ab) ab.onclick = () => App.net.call('addBot');
    $$('[data-kick]').forEach((b) => (b.onclick = () => App.net.call('kick', { id: b.dataset.kick })));
    const bl = $('#botLvl'); if (bl) bl.onclick = (e) => { const b = e.target.closest('button'); if (b) App.net.call('setting', { key: 'botLevel', value: b.dataset.l }); };
    const ng = $('#nego'); if (ng) ng.onclick = (e) => { const b = e.target.closest('button'); if (b) App.net.call('setting', { key: 'negotiationSecs', value: +b.dataset.s }); };
    const st = $('#start'); if (st) st.onclick = async () => { const r = await App.net.call('start'); if (!r.ok) toast(r.error); };
  }

  // ------------------------------------------------------------------ blinking eyes
  let blinkTimer = null;
  function startBlinking() {
    if (blinkTimer || reduceMotion) return;
    const tick = () => {
      const figs = $$('.fig'); if (figs.length) { const f = figs[Math.floor(Math.random() * figs.length)]; f.classList.add('blink'); setTimeout(() => f.classList.remove('blink'), 140); }
      blinkTimer = setTimeout(tick, 400 + Math.random() * 1400);
    };
    tick();
  }

  // ------------------------------------------------------------------ game skeleton
  let tableRO = null;
  function watchTable() {
    if (tableRO) tableRO.disconnect(); const tb = $('#table'); if (!tb || !window.ResizeObserver) return;
    let q = 0; tableRO = new ResizeObserver(() => { if (q) return; q = requestAnimationFrame(() => { q = 0; const L = App.ui.layout; if (App.v && $('#game') && L && (tb.clientWidth !== L.w || tb.clientHeight !== L.h)) renderSeats(App.v); }); });
    tableRO.observe(tb);
  }
  function buildGame() {
    $('#app').innerHTML = `
      <div class="game" id="game">
        <div class="timebar" id="timebar"><i></i></div>
        <header class="hdr">
          <div class="phase"><div class="t" id="phT"></div><div class="s" id="phS"></div></div>
          <button class="watchers hidden" id="watchers" aria-label="Spectators"></button>
          <button class="icon-btn" id="leaveGame" aria-label="${App.lobby.hostId === App.me ? 'End game' : 'Leave game'}" title="${App.lobby.hostId === App.me ? 'End game' : 'Leave game'}">${ICON.exit}</button>
          <button class="icon-btn" data-fxbtn aria-label="Sound & vibration">${fxIcon()}</button>
          <button class="icon-btn" id="logBtn" aria-label="Game log">${ICON.logbook}</button>
          <button class="icon-btn" id="rulesBtn" aria-label="How to play">${ICON.book}</button>
        </header>
        <div class="ticker" id="ticker" aria-live="polite"></div>
        <div class="order-rail" id="orderRail" aria-label="Turn order this round"></div>
        <div class="table-wrap"><div class="table" id="table">
          <div class="oval"></div>
          <div class="flow" id="flow" aria-hidden="true"></div>
          <div class="center" id="center">
            <div class="pile" id="pileNoble">${backHTML('noble')}<div class="cnt" id="cntN"></div></div>
            <div class="last-slot" id="lastSlot" role="button" tabindex="-1" aria-label="Last card played"><div class="empty"></div></div>
            <div style="display:flex;flex-direction:column;align-items:center;gap:16px"><div class="pile" id="pileKing" style="width:38px;height:53px">${backHTML('king', '--cw:38px')}<div class="cnt" id="cntK"></div></div><div class="bank" id="bank" title="The Bank">${coinSVG().replace('class="coin"', 'style="width:30px;height:30px"')}</div></div>
          </div>
          <div class="nego hidden" id="nego"><div>${glassSVG()}</div><div class="clock num" id="negoClock"></div><div class="lbl" id="negoLbl">Negotiate out loud</div></div>
          <div id="seats"></div>
        </div></div>
        <div class="status-strip" id="statuses"></div>
        <div class="me" id="meBar">
          <div class="fig" id="meFig"></div>
          <div class="who"><div class="nm" id="meName"></div><div class="role" id="meRole"></div></div>
          <div class="my-knights" id="myKnights"></div>
          <button class="react-btn" id="reactBtn" aria-label="Send a reaction" aria-haspopup="true" hidden>${ICON.react}</button>
          <div class="gold"><div class="v num" id="meGold"></div><div class="bar"><i id="meGoldBar"></i></div></div>
        </div>
        <div class="actionbar" id="actionbar"></div>
        <div class="hand-wrap"><div class="hand-label" id="handLabel"></div><div class="hand-tabs" id="handTabs"></div><div class="hand" id="hand"></div></div>
      </div>
      <div id="banners" aria-live="assertive"></div>
      <div class="sheet-veil" id="veil"></div>
      <div class="sheet" id="sheet" role="dialog" aria-modal="true"></div>
      <aside class="drawer" id="logDrawer"><div class="dh"><h2 class="display">Chronicle</h2><button class="icon-btn" data-close>${ICON.close}</button></div><div class="db" id="logBody"></div></aside>`;
    $('#logBtn').onclick = () => { renderLog(); $('#logDrawer').classList.add('on'); };
    $('#rulesBtn').onclick = () => openWalkthrough(true);
    // End/leave asks first, in-app (browser confirm() is blocked on some phones and in the Claude link)
    $('#leaveGame').onclick = () => {
      if (App.spectating) {
        openSheet(`<h2>Stop watching?</h2><p class="sub">You can come back with the same link.</p><div class="opts"><button class="btn wide" data-yes>Leave table</button><button class="btn ghost wide" data-x>Keep watching</button></div>`, 'info');
        $('#sheet [data-x]').onclick = () => closeSheet();
        $('#sheet [data-yes]').onclick = () => { closeSheet(); App.net.call('leave'); store.del('session'); history.replaceState(null, '', location.pathname); App.go('home'); };
        return;
      }
      if (App.mode === 'online' && App.v && !App.v.over) {
        const host = App.lobby.hostId === App.me;
        openSheet(`<h2>Leave this game?</h2><p class="sub">Watch instead: a bot plays your seat, you keep watching, and you’re seated again in the next game.</p>
          <div class="opts"><button class="btn wide" data-watch>Watch instead</button>
          <button class="btn blood wide" data-yes>${host ? 'End the game for everyone' : 'Leave the table'}</button>
          <button class="btn ghost wide" data-x>Keep playing</button></div>`, 'info');
        $('#sheet [data-x]').onclick = () => closeSheet();
        $('#sheet [data-watch]').onclick = async () => { closeSheet(); const r = await App.net.call('watch'); if (r && r.ok) toast('You’re watching. A bot is playing your seat.'); else if (r) toast(r.error); };
        $('#sheet [data-yes]').onclick = async () => {
          closeSheet();
          if (host) { const r = await App.net.call('endGame'); if (r && r.ok === false) toast(r.error); return; }
          App.net.call('leave'); store.del('session'); history.replaceState(null, '', location.pathname); App.go('home');
        };
        return;
      }
      const host = App.lobby.hostId === App.me;
      openSheet(`<h2>${host ? 'End the game for everyone?' : 'Leave this game?'}</h2><p class="sub">${host ? 'Everyone sees the final standings straight away.' : 'Your seat plays itself until you rejoin with the same link.'}</p><div class="opts"><button class="btn blood wide" data-yes>${host ? 'End game' : 'Leave game'}</button><button class="btn ghost wide" data-x>Keep playing</button></div>`, 'info', 'leave');
      $('#sheet [data-x]').onclick = () => closeSheet();
      $('#sheet [data-yes]').onclick = async () => {
        closeSheet();
        if (host) { const r = await App.net.call('endGame'); if (r && r.ok === false) toast(r.error); return; }
        App.net.call('leave'); store.del('session'); history.replaceState(null, '', location.pathname); App.go('home');
      };
    };
    $('#logDrawer [data-close]').onclick = () => $('#logDrawer').classList.remove('on');
    $('#veil').onclick = () => { if (App.ui.sheetMode === 'inspect' || App.ui.sheetMode === 'info') closeSheet(); };
    RX.seenStatus = new Set(); RX.primed = false; RX.last = {}; RX.active = 0;
    App.ui = { seatEls: {}, handEls: {}, sheetMode: null, sheetKey: null, handTab: null, selected: null, gold: {} };
    startBlinking();
    startTicker();
    watchTable();
    $('#reactBtn').onclick = () => ($('#reactPop') ? closeReactions() : openReactions());
  }

  // ------------------------------------------------------------------ game render
  const P = (id) => App.v.players.find((p) => p.id === id);
  const nm = (id) => (id === App.me ? 'You' : (P(id) || {}).name || '?');
  const colorOf = (id) => { const m = App.lobby.members.find((x) => x.id === id); return m ? m.color : '#888'; };

  function renderGame() {
    const v = App.v; if (!v || !$('#game')) return;
    renderHeader(v); renderSeats(v); renderCenter(v); renderStatuses(v); renderOrder(v);
    $('#game').classList.toggle('spectating', !!App.spectating);
    renderWatchers();
    if (App.spectating) { renderWatchingBar(v); $('#hand').innerHTML = ''; } else { renderMe(v); renderHand(v); renderPrompt(v); renderOffers(v); }
    renderActionbar(v);
    aimEyes(v);
    processEvents(v.events);
    coachState(v);
    renderTicker(v); // fills in the negotiation countdown, so measure after it
    // the status bar, prompt text and order rail can change the table's size after the seats were placed:
    // if it changed, place the seats again; then keep the middle clear of them
    const tbl = $('#table'), L = App.ui.layout;
    if (tbl && L && (tbl.clientWidth !== L.w || tbl.clientHeight !== L.h)) renderSeats(v); else fitMiddle();
    reactToStatuses(v);
    if (v.over && !$('.end') && !App.ui.endPending) { App.ui.endPending = true; setTimeout(showEnd, 2200); }
    if ($('#logDrawer').classList.contains('on')) renderLog();
  }

  function renderHeader(v) {
    const roundTxt = v.round ? `Round ${v.round} of 4 · ${v.dir < 0 ? 'anticlockwise' : 'clockwise'}` : '';
    let t = '', s = '';
    const p = v.prompt;
    if (v.over) {
      t = 'The game is over';
      s = v.endReason === 'not-enough-players' ? 'Not enough players remained' : `${nm(v.winner)} ${v.winner === App.me ? 'win' : 'wins'} the crown`;
    }
    else if (v.phase === 'crown') { t = 'Draw for the crown'; s = 'Whoever gets the King card is King'; }
    else if (v.phase === 'negotiation') { t = 'Negotiation'; s = `End of round ${v.round} · round ${v.round + 1} goes ${v.dir > 0 ? 'anticlockwise' : 'clockwise'}`; }
    else if (v.turnId) { const k = v.turnId === v.kingId; t = v.turnId === App.me ? (k ? 'Your turn, Your Majesty' : 'Your turn') : `${nm(v.turnId)}'s turn`; s = (k && v.turnId !== App.me ? 'The King · ' : '') + roundTxt; }
    else s = roundTxt;
    $('#phT').textContent = t; $('#phS').textContent = s;
  }

  function seatLayout(v) {
    const others = []; const n = v.players.length;
    const meIdx = v.players.findIndex((p) => p.id === App.me);
    if (meIdx < 0) others.push(...v.players); // spectators: everyone sits round the table
    else for (let i = 1; i < n; i++) others.push(v.players[(meIdx + i) % n]);
    // Seats go round the actual table area, spaced evenly by distance (not angle) so that
    // wide laptops and narrow phones both keep players apart; crowded tables shrink the seats.
    const k = others.length; const pos = {};
    const tb = $('#table'); const W = tb ? tb.clientWidth : 360, H = tb ? tb.clientHeight : 420;
    const big = W >= 700 && H >= 420;
    const sw = big ? 96 : 84, sh = big ? 110 : 96;
    const rx = Math.max(40, W / 2 - sw / 2 - 4), ry = Math.max(30, H / 2 - sh / 2 - 2);
    const cx = W / 2, cy = H / 2;
    const wide = k >= 6 && !big; // crowded phone tables use a little more of the ring
    const a0 = (wide ? 140 : 150) * Math.PI / 180, a1 = (wide ? 400 : 390) * Math.PI / 180, N = 240; const pts = [0]; let prev = null;
    for (let i = 0; i <= N; i++) { const a = a0 + (a1 - a0) * i / N; const pt = [cx + Math.cos(a) * rx, cy + Math.sin(a) * ry]; if (prev) pts.push(pts[pts.length - 1] + Math.hypot(pt[0] - prev[0], pt[1] - prev[1])); prev = pt; }
    const total = pts[pts.length - 1];
    const at = (d) => { let i = pts.findIndex((x) => x >= d); if (i < 0) i = N; const a = a0 + (a1 - a0) * i / N; return { x: cx + Math.cos(a) * rx, y: cy + Math.sin(a) * ry }; };
    others.forEach((p, i) => { pos[p.id] = k === 1 ? { x: cx, y: cy - ry } : at(total * i / (k - 1)); });
    // short, crowded tables (phones held sideways): judge spacing by a seat's full footprint (name and gold included)
    const tight = k >= 6 && H < 380; const fw = tight ? sw * 1.3 : sw, fh = tight ? sh * 1.35 : sh;
    let minGap = Infinity; for (let i = 1; i < k; i++) { const a = pos[others[i - 1].id], b = pos[others[i].id]; minGap = Math.min(minGap, Math.max(Math.abs(a.x - b.x) / fw, Math.abs(a.y - b.y) / fh)); }
    const scale = k < 2 ? 1 : Math.max(tight ? .5 : .6, Math.min(1, minGap * 0.98));
    return { others, pos, scale };
  }

  function seatBadges(v, p) {
    const out = [];
    for (const s of v.statuses) {
      if (!s.pids.includes(p.id)) continue;
      const map = { badBlood: ['Feud', 'b'], indebted: ['Debt', 'b'], isolation: [s.label === 'Hidden hand' ? 'Hidden' : 'Guarded', ''], kingsEye: ['Eye', 'g'], tides: ['Tides', ''], bet: [s.label, ''] };
      const m = map[s.type]; if (m) out.push(`<span class="badge ${m[1]}">${esc(m[0])}</span>`);
    }
    return out.slice(0, 3).join('');
  }

  function renderSeats(v) {
    const { others, pos, scale } = seatLayout(v);
    const wrap = $('#seats'); const els = App.ui.seatEls;
    const tbl = $('#table'); if (tbl) { tbl.classList.toggle('crowded', others.length >= 6 && tbl.clientWidth < 700); }
    const p = v.prompt;
    const waitingOn = p ? p.waiting.filter((x) => !(p.answered || []).includes(x)) : [];
    const pickable = p && p.forMe && p.kind === 'choosePlayer' ? p.options : [];
    for (const id in els) if (!others.find((o) => o.id === id)) { els[id].remove(); delete els[id]; }
    for (const q of others) {
      let el = els[q.id];
      if (!el) { el = document.createElement('div'); el.className = 'seat'; el.dataset.id = q.id; el.innerHTML = `<div class="fig"></div><div class="nm"></div><div class="gd num"></div><div class="knights"></div><div class="chips"></div><div class="hand-n"></div><div class="mark"></div>`; wrap.appendChild(el); els[q.id] = el; el.onclick = () => onSeatTap(q.id); }
      const isK = q.id === v.kingId;
      if (el.dataset.k !== String(isK)) { el.dataset.k = String(isK); $('.fig', el).innerHTML = figureSVG(isK) + `<span class="ring"></span>`; }
      el.style.left = pos[q.id].x + 'px'; el.style.top = pos[q.id].y + 'px'; el.style.setProperty('--s', scale);
      el.style.setProperty('--c', colorOf(q.id));
      el.classList.toggle('king', isK); el.classList.toggle('turn', v.turnId === q.id); el.classList.toggle('off', !q.connected && !q.bot);
      el.classList.toggle('pickable', pickable.includes(q.id));
      $('.nm', el).textContent = q.name + (q.connected || q.bot ? '' : ' (away)');
      setGold($('.gd', el), q.id, q.gold, true);
      $('.knights', el).innerHTML = q.knights.map(() => `<span class="mini-card"></span>`).join('');
      $('.chips', el).innerHTML = seatBadges(v, q);
      $('.hand-n', el).textContent = isK ? q.kingHandCount : q.handCount;
      let mark = '';
      const rr = (App.ui.recentRolls || {})[q.id];
      if (p && p.kind === 'roll' && p.rolls && p.rolls[q.id]) mark = `<div class="die-chip">${dieHTML(p.rolls[q.id], 'small')}</div>`;
      if (p && p.kind === 'crownDraw' && p.flips && p.flips[q.id]) mark = `<div class="cd-chip ${p.flips[q.id]}">${p.flips[q.id] === 'crown' ? crownSVG() : coinSVG()}</div>`;
      else if (rr && Date.now() - rr.t < 4500) mark = `<div class="die-chip">${dieHTML(rr.v, 'small')}</div>`;
      else if (p && p.kind === 'negotiation') mark = (p.skips || []).includes(q.id) ? `<span class="tick">✓</span>` : '';
      else if (waitingOn.includes(q.id) && p.kind !== 'turn') mark = `<span class="wait-dot"><i></i><i></i><i></i></span>`;
      else if (p && (p.answered || []).includes(q.id) && p.waiting.length > 1) mark = `<span class="tick">✓</span>`;
      const mk = $('.mark', el); if (mk.innerHTML !== mark) mk.innerHTML = mark;
    }
    const tb = $('#table'); App.ui.layout = { pos, scale, w: tb ? tb.clientWidth : 0, h: tb ? tb.clientHeight : 0 }; fitMiddle();
  }

  // The cards in the middle must never sit under a player. On short screens (Safari's toolbars, a status
  // banner, a big table) shrink the middle a little and nudge it up or down until every seat is clear.
  // Nothing in the middle of the table (the card piles, the negotiation timer) may ever cover a player:
  // names and gold above all. Each middle element is shrunk a little and nudged up or down until every
  // seat is clear, and as a last resort the seats themselves get smaller.
  function fitMiddle() {
    const L = App.ui.layout, tb = $('#table'); if (!L || !tb) return;
    const { pos, scale } = L; const H = tb.clientHeight;
    const extents = (el, s) => { const R = el.getBoundingClientRect(), mx = (R.left + R.right) / 2, my = (R.top + R.bottom) / 2; let l = 0, r = 0, t = 0, b = 0;
      for (const ch of [el, ...el.querySelectorAll('*')]) { const q = ch.getBoundingClientRect(); if (!q.width || !q.height) continue; l = Math.min(l, (q.left - mx) / s); r = Math.max(r, (q.right - mx) / s); t = Math.min(t, (q.top - my) / s); b = Math.max(b, (q.bottom - my) / s); }
      return { l, r, t, b }; };
    const seats = Object.keys(pos).map((id) => { const el = App.ui.seatEls[id]; if (!el) return null; el.style.setProperty('--s', scale); return { el, p: pos[id], e: extents(el, scale) }; }).filter(Boolean);
    let seatK = 1;
    for (const ce of ['#center', '#nego'].map((q) => $(q)).filter((x) => x && x.offsetWidth && !x.classList.contains('hidden'))) {
      const cur = new DOMMatrix(getComputedStyle(ce).transform).a || 1;
      const C = extents(ce, cur); const cx = ce.offsetLeft, cy = ce.offsetTop;
      const clear = (s, dy, k) => { const l = cx + C.l * s, r = cx + C.r * s, t = cy + dy + C.t * s, b = cy + dy + C.b * s;
        if (t < 0 || b > H) return false; const ss = scale * k;
        return seats.every(({ p, e }) => p.x + e.r * ss + 4 <= l || p.x + e.l * ss - 4 >= r || p.y + e.b * ss + 4 <= t || p.y + e.t * ss - 4 >= b); };
      const dys = [0]; for (let d = 4; d <= H / 2; d += 4) dys.push(d, -d);
      let best = null;
      outer: for (const k of [1, 0.9, 0.8, 0.7, 0.6].filter((x) => x <= seatK)) for (let s = 1; s >= 0.5; s = Math.round((s - 0.05) * 100) / 100) for (const dy of dys) if (clear(s, dy, k)) { best = { s, dy, k }; break outer; }
      if (!best) best = { s: 0.5, dy: 0, k: 0.6 };
      seatK = Math.min(seatK, best.k);
      const tr = best.s === 1 && best.dy === 0 ? '' : `translate(-50%, calc(-50% + ${best.dy}px)) scale(${best.s})`;
      if (ce.style.transform !== tr) ce.style.transform = tr;
    }
    if (seatK !== 1) for (const { el } of seats) el.style.setProperty('--s', (scale * seatK).toFixed(3));
  }

  // The big title (and the room code in the lobby) is sized so its widest line, "One Crown" plus the crown,
  // fits the screen exactly. Re-fitted when the page's font finishes loading (it's much wider than the
  // stand-in font), when the screen size changes, and whenever a screen with a title appears.
  function fitWordmark() {
    for (const h of $$('.wordmark')) {
      const avail = h.clientWidth; if (!avail) continue;
      const cur = parseFloat(getComputedStyle(h).fontSize) || 60;
      let wide = 0; for (const line of h.children) wide = Math.max(wide, line.getBoundingClientRect().width);
      if (!wide) continue;
      const size = Math.max(24, Math.min(92, Math.floor(cur * avail / wide * 0.97)));
      if (Math.abs(size - cur) >= 1) h.style.fontSize = size + 'px';
    }
  }
  addEventListener('resize', () => requestAnimationFrame(fitWordmark));
  if (document.fonts) {
    document.fonts.addEventListener && document.fonts.addEventListener('loadingdone', () => requestAnimationFrame(fitWordmark));
    if (document.fonts.ready) document.fonts.ready.then(() => requestAnimationFrame(fitWordmark));
  }
  { let q = 0; new MutationObserver(() => { if (q) return; q = requestAnimationFrame(() => { q = 0; if (document.querySelector('.wordmark:not([data-fit])')) { $$('.wordmark').forEach((h) => { h.dataset.fit = '1'; }); fitWordmark(); } }); }).observe(document.getElementById('app') || document.body, { childList: true, subtree: true }); }

  function setGold(el, id, val, small) {
    const prev = App.ui.gold[id];
    App.ui.gold[id] = val;
    const html = (n) => (small ? coinSVG() : coinSVG()) + `<span>${n}</span>`;
    if (prev === undefined || prev === val || reduceMotion) { el.innerHTML = html(val); return; }
    const t0 = performance.now(), d = 700;
    const step = (t) => { const k = Math.min(1, (t - t0) / d); const e = 1 - Math.pow(1 - k, 3); el.innerHTML = html(Math.round(prev + (val - prev) * e)); if (k < 1 && App.ui.gold[id] === val) requestAnimationFrame(step); };
    requestAnimationFrame(step);
  }

  function renderCenter(v) {
    $('#cntN').textContent = v.decks.noble; $('#cntK').textContent = v.decks.king;
    const slot = $('#lastSlot');
    const key = v.lastCard ? v.lastCard.key : null;
    if (slot.dataset.key !== String(key) && !App.ui.flyingToCenter) { slot.dataset.key = String(key); slot.innerHTML = key ? cardHTML(key, { compact: true }) : '<div class="empty"></div>'; }
    const nego = $('#nego'); const p = v.prompt;
    const isN = p && p.kind === 'negotiation';
    nego.classList.toggle('hidden', !isN); $('#center').style.opacity = isN ? '0' : '1';
    // The last card played can be tapped to read what it does.
    const tappable = !!key && !isN; slot.classList.toggle('tappable', tappable); slot.tabIndex = tappable ? 0 : -1;
    slot.setAttribute('aria-label', key ? `Last card played: ${CARDS[key].name}. Tap to read it.` : 'No card played yet');
    if (!slot.onclick) { slot.onclick = () => openLastCard(); slot.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openLastCard(); } }; }
    if (isN) $('#negoLbl').textContent = `Negotiate out loud · ${(p.skips || []).length}/${v.players.length} ready`;
    // draw the countdown now (the ticking timer updates it), so the middle is measured at its real size
    if (isN && !$('#negoClock').textContent) { const s = Math.ceil(Math.max(0, p.deadline - now()) / 1000); $('#negoClock').textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; }
  }

  // ------------------------------------------------------------------ spectators
  // Players get a quiet eye in the header (tap for names) and a soft note when someone starts watching.
  const EYE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12z" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="12" cy="12" r="3.2" fill="currentColor"/></svg>';
  let seenWatchers = null;
  function noticeSpectators(lobby) {
    const list = (lobby && lobby.spectators) || []; const ids = new Set(list.map((s) => s.id));
    if (seenWatchers && App.screen === 'game') for (const s of list) if (!seenWatchers.has(s.id) && s.id !== App.me) toast(`${s.name} is watching`);
    seenWatchers = ids;
  }
  function renderWatchers() {
    const b = $('#watchers'); if (!b) return; const list = (App.lobby.spectators || []).filter((s) => s.id !== App.me);
    b.classList.toggle('hidden', !list.length); b.innerHTML = EYE + `<span>${list.length}</span>`;
    b.title = list.length ? 'Watching: ' + list.map((s) => s.name).join(', ') : '';
    b.onclick = () => openSheet(`<h2>Watching</h2><p class="sub">Spectators see the table, gold and played cards. They never see anyone’s hand.</p><div class="opts">${list.map((s) => `<div class="watch-row">${EYE}<b>${esc(s.name)}</b><span>${s.seatNext ? 'joins next game' : 'just watching'}</span></div>`).join('')}</div><div class="opts" style="margin-top:10px"><button class="btn ghost wide" data-x>Close</button></div>`, 'info'), setTimeout(() => { const x = $('#sheet [data-x]'); if (x) x.onclick = () => closeSheet(); });
  }
  function renderWatchingBar(v) {
    const f = $('#meFig'); if (f.dataset.k !== 'watch') { f.dataset.k = 'watch'; f.className = 'fig watch-eye'; f.innerHTML = EYE; }
    $('#meName').textContent = 'You’re watching';
    $('#meRole').textContent = 'You can’t see anyone’s hand';
    $('#myKnights').innerHTML = ''; $('#meGold').textContent = ''; $('#meGoldBar').style.width = '0';
  }

  function renderMe(v) {
    const rb = $('#reactBtn'); if (rb) rb.hidden = !canReact();
    const me = P(App.me); if (!me) return;
    const isK = me.id === v.kingId;
    const f = $('#meFig');
    if (f.dataset.k !== String(isK)) { f.dataset.k = String(isK); f.innerHTML = figureSVG(isK); f.className = 'fig'; }
    $('#meName').textContent = me.name;
    $('#meRole').textContent = (isK ? 'The King' : 'Noble') + (myOrderNote(v) ? ' · ' + myOrderNote(v) : '');
    setGold($('#meGold'), me.id, me.gold, false);
    $('#meGoldBar').style.width = Math.min(100, me.gold / 20) + '%';
    $('#myKnights').innerHTML = me.knights.map((k) => (k.hidden ? backHTML('king', '--cw:26px') : `<div title="Face-down: ${esc(CARDS[k.key].name)}">${cardHTML(k.key, { compact: true, style: '--cw:26px;opacity:.85' })}</div>`)).join('');
  }

  // ------------------------------------------------------------------ turn order
  // Who plays when this round: the King first, then round the table (clockwise in rounds 1 and 3,
  // anticlockwise in 2 and 4). The rail lists everyone in that order and marks where you sit in it.
  const ordinal = (n) => n + (['th', 'st', 'nd', 'rd'][(n % 100 > 10 && n % 100 < 14) ? 0 : (n % 10 < 4 ? n % 10 : 0)] || 'th');
  function myOrderNote(v) {
    const o = v.order; if (!o || !App.me) return '';
    const i = o.ids.indexOf(App.me); if (i < 0) return '';
    if (!o.live) return `you go ${ordinal(i + 1)}${o.next ? ' next round' : ''}`;
    if (v.turnId === App.me) return 'your turn';
    const done = o.taken.includes(App.me);
    if (done) return 'done this round';
    const cur = o.taken.length ? o.ids.indexOf(o.taken[o.taken.length - 1]) : -1;
    const away = i - cur; return away === 1 ? "you're next" : `${away} turns away`;
  }
  function renderOrder(v) {
    const rail = $('#orderRail'), flow = $('#flow'); if (!rail) return;
    const o = v.order;
    const key = o ? [v.round, o.dir, o.next, o.ids.join(), o.taken.join(), o.live, v.turnId, v.kingId].join('|') : '';
    if (rail.dataset.key === key) return; rail.dataset.key = key;
    if (!o) { rail.innerHTML = ''; rail.classList.remove('on'); if (flow) flow.innerHTML = ''; return; }
    rail.classList.add('on');
    const cw = (o.dir || v.dir) > 0;
    // Only who's playing now and who's next.
    const short = (id) => (id === App.me ? 'You' : P(id) ? P(id).name.split(' ').slice(-1)[0] : '');
    const pill = (lbl, id, cls) => `<span class="o ${cls} ${id === App.me ? 'me' : ''}" data-pid="${id}"><small>${lbl}</small>${esc(short(id))}</span>`;
    const ci = o.live ? o.ids.indexOf(v.turnId) : -1;
    let html, said;
    if (o.live && ci >= 0) {
      const nx = o.ids[ci + 1];
      // last turn of the round: no second pill, just a quiet note of what comes next
      html = pill('Now', v.turnId, 'now') + (nx ? '<i class="sep" aria-hidden="true"></i>' + pill('Next', nx, '') : `<span class="o-after">${v.round < 4 ? 'then negotiation' : 'last turn of the game'}</span>`);
      said = `Now: ${v.turnId === App.me ? 'you' : P(v.turnId).name}. Next: ${nx ? (nx === App.me ? 'you' : P(nx).name) : v.round < 4 ? 'negotiation' : 'game ends'}.`;
    } else {
      const [a, b] = o.ids;
      html = (o.next ? '<span class="nx">Next round</span>' : '') + pill('First', a, '') + (b ? '<i class="sep" aria-hidden="true"></i>' + pill('Then', b, '') : '');
      said = `${o.next ? 'Next round' : 'This round'}: ${a === App.me ? 'you' : P(a).name} first, then ${b === App.me ? 'you' : P(b) ? P(b).name : ''}.`;
    }
    rail.innerHTML = html; rail.setAttribute('aria-label', said);
    // only the player whose turn it is stays solid; everyone else fades
    const live = !!(o.live && v.turnId);
    $('#table').classList.toggle('turn-focus', live);
    const mf = $('#meFig'); if (mf) mf.classList.toggle('idle', live && v.turnId !== App.me);
    // faint arrows round the table rim showing which way play travels
    if (flow) {
      const r = flow.getBoundingClientRect(); const rx = r.width / 2 || 1, ry = r.height / 2 || 1;
      flow.innerHTML = [205, 335, 90].map((deg) => {
        const a = deg * Math.PI / 180;
        const x = 50 + 50 * Math.cos(a), y = 50 + 50 * Math.sin(a);
        // direction of travel along the rim (screen y points down, so increasing angle = clockwise)
        const tx = -rx * Math.sin(a) * (cw ? 1 : -1), ty = ry * Math.cos(a) * (cw ? 1 : -1);
        const rot = Math.atan2(ty, tx) * 180 / Math.PI;
        return `<i style="left:${x.toFixed(2)}%;top:${y.toFixed(2)}%;transform:translate(-50%,-50%) rotate(${rot.toFixed(1)}deg)"><svg viewBox="0 0 12 12"><path d="M3 2l5 4-5 4"/></svg></i>`;
      }).join('');
    }
  }

  function renderStatuses(v) {
    const el = $('#statuses');
    const items = v.statuses.map((s) => {
      let act = '';
      if (s.type === 'badBlood' && s.pids.includes(App.me)) act = `<button data-act="endBadBlood" data-id="${s.id}">Pay 200 to end</button>`;
      if (s.type === 'indebted' && !s.pids.includes(App.me)) act = `<button data-act="freeDebt" data-id="${s.id}">${s.holder === App.me ? 'Forgive' : 'Free for 200'}</button>`;
      return `<span class="status-chip"><b>${esc(s.label)}</b> ${esc(s.text)}${act}</span>`;
    }).join('');
    if (el.dataset.h !== items) { el.dataset.h = items; el.innerHTML = items; }
    el.classList.toggle('hidden', !items);
    el.onclick = (e) => { const b = e.target.closest('button[data-act]'); if (b) send({ type: b.dataset.act, id: b.dataset.id }); };
  }

  function renderActionbar(v) {
    const bar = $('#actionbar'); const p = v.prompt;
    let html = '';
    if (v.over) html = '';
    else if (App.spectating) {
      const me = (App.lobby.spectators || []).find((s) => s.id === App.me);
      html = `<div class="msg">${me && me.seatNext ? 'You’ll be seated in the next game.' : 'Just watching.'}</div><button class="btn small ghost" id="seatNext">${me && me.seatNext ? 'Just watch' : 'Play next game'}</button>`;
    }
    else if (p && p.kind === 'turn' && p.forMe) html = `<div class="msg">${v.kingId === App.me ? 'Play your crown cards.' : 'Play a card, or place one face down as a Knight.'} ${v.playsLeft} left.</div><button class="btn small" id="endTurn">End turn</button>`;
    else if (p && p.kind === 'negotiation') {
      const ready = (p.skips || []).includes(App.me);
      const out = (v.offers || []).find((o) => o.from === App.me);
      html = out ? `<div class="msg">Swap offered to ${esc(nm(out.to))}…</div><button class="btn small ghost" id="cancelOffer">Cancel</button>`
        : `<div class="msg">Make deals. Nothing is binding.</div><button class="btn small" id="trade">Trade</button>`;
      html += `<button class="btn small ${ready ? 'ghost' : ''}" id="ready">${ready ? 'Not ready' : "I'm ready"}</button>`;
    } else if (p && !p.forMe) {
      const left = p.waiting.filter((x) => !(p.answered || []).includes(x));
      const who = left.length > 2 ? `${left.length} players` : left.map(nm).join(' & ');
      if (p.kind === 'support') html = `<div class="msg">${esc(nm(p.betrayer))} needs ${p.need} supporter${p.need > 1 ? 's' : ''} · ${p.supporters.length}/${p.need}</div>`;
      else if (p.kind === 'turn') html = `<div class="msg">${esc(nm(p.waiting[0]))} is deciding… ${v.round >= 2 && v.hand.some((c) => c.betray) ? 'You can still betray.' : ''}</div>`;
      else if (who) html = `<div class="msg">Waiting for ${esc(who)}…</div>`;
    }
    if (bar.dataset.h !== html) { bar.dataset.h = html; bar.innerHTML = html; }
    const et = $('#endTurn'); if (et) et.onclick = () => { send({ type: 'answer', promptId: p.id, value: { action: 'end' } }); };
    const sn = $('#seatNext'); if (sn) sn.onclick = () => { const me = (App.lobby.spectators || []).find((s) => s.id === App.me); App.net.call('seatNext', { on: !(me && me.seatNext) }); };
    const tr = $('#trade'); if (tr) tr.onclick = () => openTrade(null);
    const co = $('#cancelOffer'); if (co) co.onclick = () => { const o = (App.v.offers || []).find((x) => x.from === App.me); if (o) send({ type: 'cancelOffer', id: o.id }); };
    const rd = $('#ready'); if (rd) rd.onclick = () => send({ type: 'answer', promptId: p.id, value: (p.skips || []).includes(App.me) ? 'unskip' : 'skip' });
  }

  function renderTicker(v) {
    const t = $('#ticker'); if (!t) return;
    const last = v.log.slice().reverse().find((l) => !['dim', 'roll', 'turn', 'round'].includes(l.kind));
    const txt = last ? last.text : '';
    if (t.dataset.t === txt) return;
    t.dataset.t = txt; t.textContent = txt; t.className = 'ticker ' + (last ? last.kind : '');
    if (!reduceMotion) t.animate([{ opacity: 0, transform: 'translateY(-4px)' }, { opacity: 1, transform: 'none' }], { duration: 260 });
  }

  // ---------------- hand
  function renderHand(v) {
    const isK = v.kingId === App.me;
    const tabs = $('#handTabs');
    // The King holds only crown cards; nobles hold only noble cards.
    App.ui.handTab = isK ? 'king' : 'noble'; tabs.innerHTML = ''; tabs.dataset.h = '';
    const cards = App.ui.handTab === 'king' ? v.kingHand : v.hand;
    $('#handLabel').textContent = cards.length ? '' : (App.ui.handTab === 'king' ? 'No crown cards' : 'No cards in hand');
    const hand = $('#hand'); const els = App.ui.handEls; const keep = new Set(cards.map((c) => c.uid));
    for (const uid in els) if (!keep.has(uid)) { const e = els[uid]; delete els[uid]; e.remove(); }
    // Cards sit in a row that scrolls sideways when there are too many to fit. Each card always
    // shows at least ~70px, enough to read its name and to tap the right one.
    let row = $('#handRow', hand); if (!row) { row = document.createElement('div'); row.id = 'handRow'; row.className = 'hand-row'; hand.appendChild(row); }
    const W = hand.clientWidth || 360; const n = cards.length;
    const cw = (row.firstElementChild && row.firstElementChild.offsetWidth) || (W >= 760 ? 112 : 92);
    const fit = n > 1 ? (W - 28 - cw) / (n - 1) : cw;
    // Cards never cover each other's titles; extra cards scroll sideways instead.
    const step = Math.round(Math.max(cw - 2, Math.min(cw + 8, fit)));
    const myTurn = v.prompt && v.prompt.kind === 'turn' && v.prompt.forMe;
    cards.forEach((c, i) => {
      let el = els[c.uid];
      if (!el) {
        const tmp = document.createElement('div'); tmp.innerHTML = cardHTML(c.key, { uid: c.uid, compact: true }); el = tmp.firstElementChild;
        el.style.opacity = '0'; el.style.transform = 'translateY(60px)';
        els[c.uid] = el;
        el.onclick = () => openInspect(c.uid);
        el.setAttribute('role', 'button'); el.setAttribute('tabindex', '0'); el.setAttribute('aria-label', CARDS[c.key].name);
        el.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openInspect(c.uid); } };
        requestAnimationFrame(() => requestAnimationFrame(() => { el.style.opacity = '1'; }));
      }
      if (row.children[i] !== el) row.insertBefore(el, row.children[i] || null);
      const rot = n > 1 ? (i - (n - 1) / 2) * Math.min(2, 10 / n) : 0;
      const lift = App.ui.selected === c.uid ? -18 : 0;
      el.style.zIndex = i + 1;
      el.style.marginLeft = i ? (step - cw) + 'px' : '0';
      el.style.transform = `translateY(${lift}px) rotate(${rot}deg)`;
      const live = myTurn ? (c.playable || (!isK && App.ui.handTab === 'noble')) : c.betray;
      el.classList.toggle('dim', !live && (myTurn || v.prompt && v.prompt.kind === 'negotiation'));
      el.classList.toggle('betrayable', !!c.betray);
      el.classList.toggle('lift', !!(myTurn && c.playable));
    });
  }

  // ---------------- eyes
  function centerOf(el) { const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }
  function aimEyes(v) {
    const p = v.prompt;
    let focus = v.turnId;
    if (p && p.kind !== 'negotiation') { const left = p.waiting.filter((x) => !(p.answered || []).includes(x)); if (left.length === 1) focus = left[0]; }
    if (p && p.kind === 'support') focus = p.betrayer;
    const fEl = focus === App.me ? $('#meFig') : App.ui.seatEls[focus] && $('.fig', App.ui.seatEls[focus]);
    const figs = Object.entries(App.ui.seatEls).map(([id, el]) => [id, $('.fig', el)]).concat([[App.me, $('#meFig')]]);
    const fc = fEl ? centerOf(fEl) : centerOf($('#center'));
    for (const [id, f] of figs) {
      if (!f) continue;
      let dx = 0, dy = 0;
      if (id !== focus) { const c = centerOf(f); dx = fc.x - c.x; dy = fc.y - c.y; const L = Math.hypot(dx, dy) || 1; dx = dx / L * 2.4; dy = dy / L * 1.6; }
      else { dy = 1.4; }
      f.style.setProperty('--lx', dx.toFixed(2)); f.style.setProperty('--ly', dy.toFixed(2));
    }
  }

  function onSeatTap(id) {
    const p = App.v.prompt;
    if (p && p.forMe && p.kind === 'choosePlayer' && p.options.includes(id)) { answer(p, id); return; }
    const q = P(id); if (!q) return;
    if (p && p.kind === 'negotiation' && id !== App.me && !App.spectating) { openTrade(id); return; }
    const st = App.v.statuses.filter((s) => s.pids.includes(id));
    openInfo(`<h2>${esc(q.name)}${id === App.v.kingId ? ' — the King' : ''}</h2><p class="sub">${q.gold} gold · ${q.handCount} noble card${q.handCount === 1 ? '' : 's'}${id === App.v.kingId ? ` · ${q.kingHandCount} crown cards` : ''} · ${q.knights.length} face-down</p>${st.map((s) => `<p class="sub"><b>${esc(s.label)}:</b> ${esc(s.text)}</p>`).join('')}`);
  }

  // ------------------------------------------------------------------ negotiation trading
  // Game Guide: trade gold, swap cards one-for-one, nothing binding; nobody RECEIVES more than 400 per negotiation.
  function openTrade(id) {
    const v = App.v; const p = v.prompt; if (!p || p.kind !== 'negotiation') return;
    const me = P(App.me); const amKing = v.kingId === App.me;
    if (!id) {
      const ids = v.players.map((q) => q.id).filter((x) => x !== App.me);
      openSheet(`<h2>Trade with…</h2><p class="sub">Give gold, or swap a card one-for-one. Deals aren’t binding.</p><div class="opts">${playerOpts(ids)}</div><div class="opts" style="margin-top:10px"><button class="btn ghost wide" data-x>Close</button></div>`, 'info', 'tradePick');
      $$('#sheet [data-pid]').forEach((b) => b.onclick = () => openTrade(b.dataset.pid));
      $('#sheet [data-x]').onclick = () => closeSheet(); return;
    }
    const room = Math.max(0, (v.negoRoom || {})[id] ?? 400);
    const amts = [100, 200, 300, 400].filter((a) => a <= Math.min(room, me.gold));
    const canSwap = !amKing && id !== v.kingId && !(v.offers || []).some((o) => o.from === App.me);
    const swapWhy = amKing ? 'The King only holds crown cards, so he can’t swap.' : id === v.kingId ? 'The King only holds crown cards, so you can’t swap with him.' : 'You already have a swap on offer.';
    let html = `<h2>Deal with ${esc(nm(id))}</h2>
      <h3 class="t-h">Give gold</h3>
      ${amts.length ? `<div class="gold-row">${amts.map((a) => `<button class="btn small" data-give="${a}">${a}</button>`).join('')}</div>` : ''}
      <p class="sub">${room <= 0 ? `${esc(nm(id))} has had 400 this negotiation, the most anyone can receive.` : `They can receive ${room} more this negotiation (400 max each).`}</p>
      <h3 class="t-h">Swap a card</h3>`;
    html += canSwap ? `<p class="sub">Pick one of yours. They see it and choose one of theirs to swap, or turn you down.</p><div class="card-row">${v.hand.map((c) => `<button data-swap="${c.uid}">${cardHTML(c.key)}</button>`).join('')}</div>` : `<p class="sub">${swapWhy}</p>`;
    openSheet(html + `<div class="opts" style="margin-top:10px"><button class="btn ghost wide" data-x>Close</button></div>`, 'info', 'trade' + id);
    $$('#sheet [data-give]').forEach((b) => b.onclick = () => send({ type: 'give', to: id, amount: +b.dataset.give }).then((r) => { if (r && r.ok) { closeSheet(); toast(`You gave ${nm(id)} ${b.dataset.give} gold`); } }));
    $$('#sheet [data-swap]').forEach((b) => b.onclick = () => send({ type: 'offer', to: id, uid: b.dataset.swap }).then((r) => { if (r && r.ok) { closeSheet(); toast(`Swap offered to ${nm(id)}`); } }));
    $('#sheet [data-x]').onclick = () => closeSheet();
  }
  // An incoming swap offer: see their card, pick one of yours or decline.
  function renderOffers(v) {
    const o = (v.offers || []).find((x) => x.to === App.me);
    const key = o ? 'offer' + o.id : null;
    if (!o) { if (String(App.ui.sheetKey || '').startsWith('offer')) closeSheet(); return; }
    if (App.ui.sheetKey === key || App.ui.sheetMode === 'prompt' || /^trade/.test(App.ui.sheetKey || '')) return;
    openSheet(`<h2>${esc(nm(o.from))} offers a swap</h2><p class="sub">They give you this card:</p><div class="card-row">${o.key ? `<div>${cardHTML(o.key)}</div>` : ''}</div><div class="offer-ask"><p class="sub">Tap one of yours to swap for it.</p><button class="btn small ghost" data-no>Decline</button></div><div class="card-row">${v.hand.map((c) => `<button data-mine="${c.uid}">${cardHTML(c.key)}</button>`).join('')}</div>`, 'info', key);
    buzz(30);
    $$('#sheet [data-mine]').forEach((b) => b.onclick = () => { send({ type: 'answerOffer', id: o.id, uid: b.dataset.mine }); closeSheet(); });
    $('#sheet [data-no]').onclick = () => { send({ type: 'answerOffer', id: o.id }); closeSheet(); };
  }

  // ------------------------------------------------------------------ sheet
  function openSheet(html, mode, key, peek) {
    const sh = $('#sheet'); if (!sh) return;
    App.ui.sheetMode = mode; App.ui.sheetKey = key;
    sh.innerHTML = `<div class="grab"></div>` + html;
    sh.classList.add('on'); sh.classList.toggle('peek', !!peek);
    $('#veil').classList.toggle('on', mode !== 'promptLight');
  }
  function closeSheet(instant) {
    const sh = $('#sheet'); if (!sh) return;
    sh.classList.remove('on', 'peek'); $('#veil') && $('#veil').classList.remove('on');
    App.ui.sheetMode = null; App.ui.sheetKey = null;
    if (App.ui.selected) { App.ui.selected = null; if (App.v && !instant) renderHand(App.v); }
  }
  // Keyboard: Escape closes a card preview/info sheet or an open drawer (prompts that need an answer stay).
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    const dr = document.querySelector('.drawer.on'); if (dr) { const x = dr.querySelector('[data-close]'); if (x) x.click(); return; }
    if (['inspect', 'info'].includes(App.ui && App.ui.sheetMode)) closeSheet();
  });
  function openInfo(html) { openSheet(html + `<div class="opts" style="margin-top:10px"><button class="btn ghost wide" data-x>Close</button></div>`, 'info', 'info'); $('#sheet [data-x]').onclick = () => closeSheet(); }

  function answer(p, value) {
    App.ui.answeredPrompt = p.id;
    send({ type: 'answer', promptId: p.id, value }).then((r) => { if (r && !r.ok) App.ui.answeredPrompt = null; });
    if (p.kind !== 'roll') closeSheet();
  }

  function timerHTML() { return `<div class="timer"><i data-timer></i></div>`; }

  function playerOpts(ids, extra = () => '') {
    return ids.map((id) => { const q = P(id); return `<button class="player-opt" data-pid="${id}"><span class="fig">${figureSVG(id === App.v.kingId)}</span><span class="n">${esc(nm(id))}${id === App.v.kingId ? ' <span class="tag">KING</span>' : ''}</span><span class="g num">${q ? q.gold : ''}</span>${extra(id)}</button>`; }).join('');
  }

  const HELP = {
    flipKnight: "You're being betrayed. Flip one face-down card: a real Knight blocks it, anything else is exposed as a bluff.",
    grudge: 'If you disagree, they lose 100 gold to the bank instead.',
    bendKnee: 'Refusing costs you 300 gold.',
    parrot: 'Squawking costs 100. Refusing costs 300.',
    tithe: 'The noble you pick gives them 100 gold.',
    debtCollector: 'The noble you pick loses 200 gold to the bank.',
    anchor: 'Either you lose 200 to the bank, or the other player pays the King 100.',
    loyalty: 'Paying costs you 100. Or make the King pay instead.',
    allies: 'Others may try to talk you into the second option.',
  };
  function renderPrompt(v) {
    const p = v.prompt;
    const mine = p && p.forMe && !['turn', 'negotiation'].includes(p.kind) && App.ui.answeredPrompt !== p.id;
    if (App.ui.rollSticky) return; // finishing a dice animation
    if (!mine) {
      if (App.ui.sheetMode === 'prompt') closeSheet();
      if (App.ui.sheetMode === 'inspect') refreshInspect();
      return;
    }
    const key = 'p' + p.id;
    if (App.ui.sheetKey === key) return;
    let html = '';
    let title = `<h2>${esc(p.title || '')}</h2>`;
    switch (p.kind) {
      case 'choosePlayer':
        html = title + `<p class="sub">${HELP[p.context] || 'Tap a name, or a seat at the table.'}</p>` + timerHTML() + `<div class="opts">${playerOpts(p.options)}</div>`; break;
      case 'chooseOption':
        html = title + (HELP[p.context] ? `<p class="sub">${HELP[p.context]}</p>` : '') + timerHTML() + `<div class="opts">${p.options.map((o) => `<button class="btn wide ${o.id === 'refuse' || o.id === 'lose' || o.id === 'no' ? 'ghost' : ''}" data-o="${esc(o.id)}" ${o.disabled ? 'disabled' : ''}>${esc(o.label)}</button>`).join('')}</div>`; break;
      case 'vote': case 'reaction':
        html = title + `<p class="sub">${p.kind === 'reaction' ? 'You hold a King Maker card. If your side loses, you pay 300.' : 'Everyone votes at once.'}</p>` + timerHTML() + `<div class="opts">${(p.options || []).map((o) => o.player ? playerOpts([o.player]).replace('data-pid', `data-o="${esc(o.id)}" data-pid`) : `<button class="btn wide ${['no', 'keep', 'pass', 'refuse'].includes(o.id) ? 'ghost' : ''}" data-o="${esc(o.id)}">${esc(o.label)}</button>`).join('')}</div>`; break;
      case 'support': {
        const kb = p.cardKey === 'betrayKing';
        html = `<h2>${esc(nm(p.betrayer))} ${kb ? 'moves against the King' : 'betrays ' + esc(nm(p.target))}</h2><p class="sub">${kb ? 'Two players must speak up for it, or it fails.' : 'One noble must speak up for it, or it fails.'} ${p.supporters.length}/${p.need} so far.</p>` + timerHTML() + `<div class="opts"><button class="btn blood wide" data-o="support">Support it</button><button class="btn ghost wide" data-o="decline">Stay silent</button></div>`; break;
      }
      case 'roll':
        // say what the roll is for: the card being resolved, in its own words
        { const lk = v.lastCard && v.lastCard.key, d = lk && CARDS[lk];
          if (d && String(p.title || '').startsWith(d.name)) title += `<p class="sub">${esc(d.text || (d.options || []).map((o) => o.text).join(' Or: '))}</p>`; }
        html = title + `<div class="roll-zone"><div class="big" id="bigDie" role="button" aria-label="Roll the die">${dieHTML(Math.ceil(Math.random() * 6), 'big')}</div><button class="btn wide" id="rollBtn">Roll</button></div>`; break;
      case 'crownDraw':
        html = title + `<p class="sub">Everyone has been dealt a character card face down. Whoever turns over the King card (1000) is the first King. Everyone else starts on 600.</p><div class="cd-zone"><div class="cd-flip" id="cdCard" role="button" tabindex="0" aria-label="Turn over your card"><div class="cd-in"><div class="cd-back">${backHTML('king', '--cw:132px')}</div><div class="cd-face" id="cdFace"></div></div></div><button class="btn wide" id="cdBtn">Turn it over</button></div>`; break;
      case 'reveal':
        html = title + (p.note ? `<p class="sub"><b>${esc(p.note)}</b></p>` : '') + `<div class="card-row">${(p.cards || []).map((c) => cardHTML(c.key)).join('') || '<p class="sub">Empty hand.</p>'}</div><div class="opts"><button class="btn wide" data-o="ok">Got it</button></div>`; break;
      case 'chooseCard':
        html = title + timerHTML() + `<div class="card-row">${p.cards.map((c) => `<button data-o="${c.uid}">${cardHTML(c.key)}</button>`).join('')}</div>`; break;
      case 'text':
        html = title + timerHTML() + `<input class="text-in" id="txt" maxlength="120" placeholder="I am a magnificent little bird"><div class="opts"><button class="btn wide" id="txtGo">Send</button></div>`; break;
      default: html = title;
    }
    openSheet(html, 'prompt', key);
    buzz(30);
    const sh = $('#sheet');
    $$('[data-o]', sh).forEach((b) => (b.onclick = () => answer(p, b.dataset.o)));
    $$('.player-opt[data-pid]:not([data-o])', sh).forEach((b) => (b.onclick = () => answer(p, b.dataset.pid)));
    if (p.kind === 'roll') {
      const go = () => {
        if (App.ui.rolling) return; App.ui.rolling = p.id;
        const d = $('#bigDie .die'); d.classList.add('rolling'); $('#rollBtn').disabled = true;
        const spin = setInterval(() => setDie(d, 1 + Math.floor(Math.random() * 6)), 90);
        App.ui.rollSpin = spin;
        App.ui.rollSticky = true;
        // safety net: never leave the dice panel stuck open
        clearTimeout(App.ui.rollGuard);
        App.ui.rollGuard = setTimeout(() => { if (App.ui.rollSticky) { clearInterval(App.ui.rollSpin); App.ui.rollSticky = false; App.ui.rolling = null; closeSheet(); if (App.v) renderGame(); } }, 6000);
        send({ type: 'answer', promptId: p.id, value: 'roll' }).then((r) => { if (r && !r.ok) { clearInterval(spin); App.ui.rollSticky = false; App.ui.rolling = null; closeSheet(); } });
        buzz(20);
      };
      $('#bigDie').onclick = go; $('#rollBtn').onclick = go;
    }
    if (p.kind === 'crownDraw') {
      const go = () => {
        if (App.ui.rolling) return; App.ui.rolling = p.id; App.ui.rollSticky = true;
        $('#cdBtn').disabled = true; $('#cdCard').classList.add('lift');
        clearTimeout(App.ui.rollGuard);
        App.ui.rollGuard = setTimeout(() => { if (App.ui.rollSticky) { App.ui.rollSticky = false; App.ui.rolling = null; closeSheet(); if (App.v) renderGame(); } }, 6000);
        send({ type: 'answer', promptId: p.id, value: 'flip' }).then((r) => { if (r && !r.ok) { App.ui.rollSticky = false; App.ui.rolling = null; closeSheet(); } });
        buzz(20);
      };
      $('#cdCard').onclick = go; $('#cdBtn').onclick = go;
      $('#cdCard').onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } };
    }
    if (p.kind === 'text') { $('#txtGo').onclick = () => answer(p, $('#txt').value.trim()); $('#txt').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('#txtGo').click(); }); }
  }
  // turn over my crown-draw card when its event arrives
  // The printed money-tracker card: 0–2000 in steps of 100. Nobles' cards are marked at 600, the King's at 1000.
  // face-down character card: plain back, so nothing gives the 1000 away
  function trackerBack() { return '<div class="tracker tk-back"><div class="tk-back-in"><b></b><b></b><b></b></div></div>'; }
  const trackerFace = (crown) => { const mark = crown ? 1000 : 600; let cells = ''; for (let v = 0; v <= 2000; v += 100) cells += `<span class="${v === mark ? 'on' : ''}">${v}</span>`; return `<div class="tracker ${crown ? 'crown' : ''}"><div class="tk-grid">${cells}</div></div>`; };
  function landMyFlip(crown) {
    const box = $('#cdCard'); if (!box) { App.ui.rollSticky = false; App.ui.rolling = null; return; }
    $('#cdFace').innerHTML = trackerFace(crown);
    setTimeout(() => {
      box.classList.add('flipped'); buzz(crown ? [30, 60, 30, 60, 60] : 20);
      const btn = $('#cdBtn'); if (btn) btn.outerHTML = `<div class="roll-said display">${crown ? "1000. You're the King!" : '600. Not the King.'}</div>`;
      setTimeout(() => { App.ui.rollSticky = false; App.ui.rolling = null; closeSheet(); renderGame(); }, crown ? 2800 : 2000);
    }, 250);
  }
  // land my die when my roll event arrives
  function landMyRoll(value) {
    const d = $('#bigDie .die'); clearInterval(App.ui.rollSpin);
    if (!d) { App.ui.rollSticky = false; App.ui.rolling = null; return; }
    setTimeout(() => {
      d.classList.remove('rolling'); setDie(d, value); d.classList.add('land');
      if (value === 1) d.classList.add('blood');
      buzz([20, 40, 20]);
      const btn = $('#rollBtn'); if (btn) btn.outerHTML = `<div class="roll-said display">You rolled ${value}</div>`;
      setTimeout(() => { App.ui.rollSticky = false; App.ui.rolling = null; closeSheet(); renderGame(); }, 2600);
    }, 450);
  }

  // ---------------- card inspector
  function inspectState(uid) {
    const v = App.v; const c = v.hand.concat(v.kingHand).find((x) => x.uid === uid); if (!c) return null;
    const def = CARDS[c.key]; const p = v.prompt;
    const myTurn = p && p.kind === 'turn' && p.forMe;
    const isK = v.kingId === App.me;
    const acts = []; let why = '';
    if (c.betray) {
      if (c.key === 'betrayal') acts.push({ id: 'betray', label: 'Betray a noble…', cls: 'blood' });
      else acts.push({ id: 'betrayKing', label: 'Betray the King', cls: 'blood' });
    }
    if (myTurn && c.playable) {
      if (def.options) def.options.forEach((o) => acts.push({ id: 'play:' + o.id, label: o.label, opt: o.text }));
      else acts.push({ id: 'play', label: c.key === 'knight' ? 'Place Knight face down' : 'Play card' });
    }
    if (myTurn && isK && v.kingHand.includes(c) && c.key !== 'kKnight') acts.push({ id: 'kingKnight', label: 'Place face down in front of a noble', cls: 'ghost', sub: "Counts as a play. They can't look at it, so it can pass for a Knight. Only a real Knight blocks a Betrayal." });
    if (myTurn && !isK && v.hand.includes(c) && c.key !== 'knight') acts.push({ id: 'knight', label: 'Place face down as a Knight', cls: 'ghost', sub: 'Counts as a play. Only a real Knight blocks a Betrayal — anything else is a bluff.' });
    if (c.key === 'royalBomb' && p && p.kind === 'negotiation') { acts.push({ id: 'giveBomb', label: 'Give the bomb away…', cls: 'blood' }); acts.push({ id: 'defuse', label: 'Discard it', cls: 'ghost' }); }
    if (!acts.length) {
      if (def.betrayal && v.round < 2) why = 'Betrayals open in round two.';
      else if (def.betrayal && isK) why = 'The King cannot betray.';
      else if (def.betrayal) why = 'Wait for a quiet moment — a turn or the negotiation.';
      else if (def.reaction) why = 'Played automatically when someone betrays the King.';
      else if (!myTurn) why = 'Not your turn.';
      else if (isK && def.deck === 'noble') why = 'As King you play crown cards.';
      else if (c.key === 'divineRight') why = 'Rounds three and four only, with 300 gold or less.';
      else if (c.key === 'peoplesChampion') why = 'Final round only.';
      else if (c.key === 'icarus') why = 'You need enough gold to pay every noble 100.';
    }
    return { c, def, acts, why };
  }
  function openLastCard() {
    const v = App.v; if (!v || !v.lastCard || !$('#lastSlot').classList.contains('tappable')) return;
    if (App.ui.sheetMode === 'prompt') { const s = $('#sheet'); if (s && !reduceMotion) s.animate([{ transform: 'translateY(0)' }, { transform: 'translateY(-10px)' }, { transform: 'translateY(0)' }], { duration: 300 }); return; }
    const { key, by } = v.lastCard; const who = by === App.me ? 'You' : (v.players.find((q) => q.id === by) || {}).name;
    openSheet(`<div class="inspect last-info"><p class="sub" style="margin:0 0 4px;text-align:center">${who ? `Played by <b>${esc(who)}</b>` : 'Last card played'}</p>${cardHTML(key)}<div class="acts"><button class="btn ghost wide" data-x>Close</button></div></div>`, 'info', 'last' + key);
    $('#sheet [data-x]').onclick = () => closeSheet();
  }
  function openInspect(uid) {
    const st = inspectState(uid); if (!st) return;
    if (App.ui.rollSticky) { clearInterval(App.ui.rollSpin); clearTimeout(App.ui.rollGuard); App.ui.rollSticky = false; App.ui.rolling = null; closeSheet(true); }
    if (App.ui.sheetMode === 'prompt') { const s = $('#sheet'); if (s && !reduceMotion) s.animate([{ transform: 'translateY(0)' }, { transform: 'translateY(-10px)' }, { transform: 'translateY(0)' }], { duration: 300 }); return; }
    App.ui.selected = uid; renderHand(App.v);
    // Two-choice cards: each choice is its own button showing exactly what it does.
    const hasOpts = st.acts.some((a) => a.opt);
    const actHTML = (a) => a.opt
      ? `<button class="opt-btn" data-a="${a.id}"><span class="opt-k">Play this</span><b>${esc(a.label)}</b><span>${esc(a.opt)}</span></button>`
      : `<button class="btn wide ${a.cls || ''}" data-a="${a.id}">${esc(a.label)}</button>${a.sub ? `<div class="why" style="margin-top:-4px">${esc(a.sub)}</div>` : ''}`;
    const html = `<div class="inspect ${hasOpts ? 'has-opts' : ''}">${cardHTML(st.c.key, { compact: hasOpts })}${hasOpts ? '<p class="sub" style="margin:0;text-align:center">Choose one:</p>' : ''}<div class="acts">${st.acts.map(actHTML).join('')}${st.why ? `<div class="why">${esc(st.why)}</div>` : ''}<button class="btn ghost wide" data-a="close" style="box-shadow:none">Close</button></div></div>`;
    openSheet(html, 'inspect', 'i' + uid + st.acts.map((a) => a.id).join());
    bindInspect(uid);
  }
  function refreshInspect() { const uid = App.ui.selected; if (!uid) return; const st = inspectState(uid); if (!st) return closeSheet(); const key = 'i' + uid + st.acts.map((a) => a.id).join(); if (key !== App.ui.sheetKey) openInspect(uid); }
  function bindInspect(uid) {
    $$('#sheet [data-a]').forEach((b) => (b.onclick = () => {
      const a = b.dataset.a; const p = App.v.prompt;
      if (a === 'close') return closeSheet();
      if (a === 'play' || a.startsWith('play:')) { send({ type: 'answer', promptId: p.id, value: { action: 'play', uid, option: a.split(':')[1] } }); flyFromHand(uid); return closeSheet(); }
      if (a === 'knight') { send({ type: 'answer', promptId: p.id, value: { action: 'knight', uid } }); return closeSheet(); }
      if (a === 'kingKnight') {
        const nobles = App.v.players.filter((q) => q.id !== App.v.kingId).map((q) => q.id);
        openSheet(`<h2>In front of whom?</h2><p class="sub">They won't know if it's a real Knight.</p><div class="opts">${playerOpts(nobles)}</div><button class="btn ghost wide" style="margin-top:10px;box-shadow:none" data-x>Cancel</button>`, 'inspect', 'pickKnight');
        $$('#sheet .player-opt').forEach((x) => (x.onclick = () => { send({ type: 'answer', promptId: p.id, value: { action: 'knight', uid, target: x.dataset.pid } }); closeSheet(); }));
        $('#sheet [data-x]').onclick = () => closeSheet();
        return;
      }
      if (a === 'betrayKing') { send({ type: 'betray', uid }); return closeSheet(); }
      if (a === 'defuse') { send({ type: 'bomb', mode: 'discard' }); return closeSheet(); }
      if (a === 'betray' || a === 'giveBomb') {
        const nobles = App.v.players.filter((q) => q.id !== App.v.kingId && q.id !== App.me).map((q) => q.id);
        openSheet(`<h2>${a === 'betray' ? 'Betray whom?' : 'Give the bomb to…'}</h2><p class="sub">${a === 'betray' ? 'Take all their gold — if another noble supports you and no Knight stands in the way.' : 'They will hold the threat now.'}</p><div class="opts">${playerOpts(nobles)}</div><button class="btn ghost wide" style="margin-top:10px;box-shadow:none" data-x>Cancel</button>`, 'inspect', 'pick' + a);
        $$('#sheet .player-opt').forEach((x) => (x.onclick = () => { send(a === 'betray' ? { type: 'betray', uid, target: x.dataset.pid } : { type: 'bomb', target: x.dataset.pid }); closeSheet(); }));
        $('#sheet [data-x]').onclick = () => closeSheet();
      }
    }));
  }

  // ------------------------------------------------------------------ timers
  let tickerOn = false;
  function startTicker() {
    if (tickerOn) return; tickerOn = true;
    const loop = () => {
      const v = App.v;
      if (v && $('#game')) {
        const p = v.prompt;
        const bar = $('#timebar i');
        if (p && p.deadline) {
          const left = Math.max(0, p.deadline - now()); const k = p.duration ? left / p.duration : 0;
          bar.style.transform = `scaleX(${k})`; $('#timebar').classList.toggle('urgent', left < 8000 && (p.forMe || p.kind === 'negotiation'));
          $$('[data-timer]').forEach((t) => (t.style.transform = `scaleX(${k})`));
          if (p.kind === 'negotiation') { const s = Math.ceil(left / 1000); $('#negoClock').textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; }
        } else bar.style.transform = 'scaleX(0)';
      }
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }

  // ------------------------------------------------------------------ FX
  const fx = () => $('#fx');
  // Cards travel under banners so a landing card never covers banner text.
  const fxLow = () => {
    let l = $('#fxLow'); const bn = $('#banners');
    if (!l) l = Object.assign(document.createElement('div'), { id: 'fxLow' });
    if (bn && l.nextSibling !== bn) bn.parentNode.insertBefore(l, bn); // same stacking context, just under the banners
    else if (!bn && !l.isConnected) document.body.appendChild(l);
    return l;
  };
  function posOf(id) {
    if (!id || id === 'bank') { const b = $('#bank'); return b ? centerOf(b) : { x: innerWidth / 2, y: innerHeight / 2 }; }
    if (id === App.me) return centerOf($('#meFig'));
    const el = App.ui.seatEls[id]; return el ? centerOf($('.fig', el)) : { x: innerWidth / 2, y: innerHeight / 3 };
  }
  function figEl(id) { return id === App.me ? $('#meFig') : App.ui.seatEls[id] && $('.fig', App.ui.seatEls[id]); }
  function anim(el, kf, opts) { if (reduceMotion) { const last = kf[kf.length - 1]; Object.assign(el.style, last); return Promise.resolve(); } return el.animate(kf, Object.assign({ fill: 'forwards', easing: 'cubic-bezier(.2,.8,.2,1)' }, opts)).finished.catch(() => {}); }
  function floatText(text, at, cls) {
    const el = document.createElement('div'); el.className = 'float-num ' + cls; el.textContent = text; el.style.left = at.x + 'px'; el.style.top = at.y - 30 + 'px'; fx().appendChild(el);
    anim(el, [{ transform: 'translate(-50%,-30%) scale(.6)', opacity: 0 }, { transform: 'translate(-50%,-80%) scale(1.1)', opacity: 1, offset: .25 }, { transform: 'translate(-50%,-180%) scale(1)', opacity: 0 }], { duration: 2400 }).then(() => el.remove());
  }
  function coins(from, to, amount) {
    const a = posOf(from), b = posOf(to);
    const n = Math.max(1, Math.min(14, Math.round(amount / 100)));
    for (let i = 0; i < n; i++) {
      const c = document.createElement('div'); c.className = 'coin-p'; c.style.left = a.x + 'px'; c.style.top = a.y + 'px'; fx().appendChild(c);
      const dx = b.x - a.x, dy = b.y - a.y; const lift = -60 - Math.random() * 40; const jx = (Math.random() - .5) * 30;
      setTimeout(() => anim(c, [{ transform: 'translate(0,0) scale(.4)', opacity: 0 }, { transform: `translate(${dx * .5 + jx}px,${dy * .5 + lift}px) scale(1.15)`, opacity: 1, offset: .5 }, { transform: `translate(${dx}px,${dy}px) scale(.7)`, opacity: .9 }], { duration: 760, easing: 'cubic-bezier(.4,0,.2,1)' }).then(() => c.remove()), i * 55);
    }
    if (from !== 'bank') floatText('−' + amount, a, 'down');
    if (to !== 'bank') setTimeout(() => floatText('+' + amount, b, 'up'), 600);
    const fe = figEl(to); if (fe && to !== 'bank') setTimeout(() => anim(fe, [{ transform: 'scale(1)' }, { transform: 'scale(1.12)' }, { transform: 'scale(1)' }], { duration: 380, fill: 'none' }), 700);
  }
  // Two face-down cards cross the table: a one-for-one swap struck during negotiation.
  function swapBacks(a, b) {
    const pa = posOf(a), pb = posOf(b); if (!pa || !pb) return;
    [[pa, pb], [pb, pa]].forEach(([s, t], i) => {
      const w = 44, h = 62; const el = document.createElement('div'); el.className = 'fly-card';
      el.style.left = (s.x - w / 2) + 'px'; el.style.top = (s.y - h / 2) + 'px'; el.style.width = w + 'px'; el.style.height = h + 'px';
      el.innerHTML = backHTML('noble', `--cw:${w}px`); fxLow().appendChild(el);
      const dx = t.x - s.x, dy = t.y - s.y;
      anim(el, [{ transform: 'translate(0,0) rotate(0)' }, { transform: `translate(${dx / 2}px,${dy / 2 + (i ? 26 : -26)}px) rotate(${i ? -12 : 12}deg) scale(1.15)` }, { transform: `translate(${dx}px,${dy}px) rotate(0)` }], { duration: 750, easing: 'cubic-bezier(.4,0,.2,1)' }).then(() => el.remove());
    });
  }
  function flyCard(key, from, toEl, flip = true) {
    const a = from.x !== undefined ? from : posOf(from);
    const tr = toEl.getBoundingClientRect();
    const w = tr.width || 76, h = tr.height || 106;
    const wrap = document.createElement('div'); wrap.className = 'fly-card';
    wrap.style.left = (a.x - w / 2) + 'px'; wrap.style.top = (a.y - h / 2) + 'px'; wrap.style.width = w + 'px'; wrap.style.height = h + 'px';
    wrap.innerHTML = `<div class="flip" style="width:${w}px;height:${h}px"><div class="bk">${backHTML(CARDS[key].deck, `--cw:${w}px`)}</div><div class="face">${cardHTML(key, { compact: true, style: `--cw:${w}px` })}</div></div>`;
    fxLow().appendChild(wrap);
    const dx = tr.left - (a.x - w / 2), dy = tr.top - (a.y - h / 2);
    App.ui.flyingToCenter = true;
    requestAnimationFrame(() => { if (flip) wrap.classList.add('flipped'); });
    return anim(wrap, [{ transform: 'translate(0,0) scale(.5) rotate(-8deg)', opacity: .6 }, { transform: `translate(${dx * .6}px,${dy * .6 - 30}px) scale(1.25) rotate(4deg)`, opacity: 1, offset: .55 }, { transform: `translate(${dx}px,${dy}px) scale(1) rotate(0)`, opacity: 1 }], { duration: 650 }).then(() => {
      App.ui.flyingToCenter = false;
      const slot = $('#lastSlot'); if (slot && toEl === slot) { slot.dataset.key = key; slot.innerHTML = cardHTML(key, { compact: true }); }
      wrap.remove();
    });
  }
  function flyFromHand(uid) { const el = App.ui.handEls[uid]; if (el) { App.ui.fromHand = { uid, at: centerOf(el), t: Date.now() }; } }
  function crownFly(from, to) {
    const b = posOf(to); const a = from ? posOf(from) : { x: innerWidth / 2, y: -40 };
    const c = document.createElement('div'); c.className = 'fly-crown'; c.innerHTML = crownSVG(); c.style.left = a.x + 'px'; c.style.top = a.y + 'px'; fx().appendChild(c);
    anim(c, [{ transform: 'translate(0,0) scale(1)' }, { transform: `translate(${(b.x - a.x) / 2}px,${(b.y - a.y) / 2 - 80}px) scale(1.8) rotate(-10deg)`, offset: .5 }, { transform: `translate(${b.x - a.x}px,${b.y - a.y - 34}px) scale(1)` }], { duration: 1100 }).then(() => anim(c, [{ opacity: 1 }, { opacity: 0 }], { duration: 400, delay: 500 }).then(() => c.remove()));
  }
  function shake() { const g = $('#game'); if (!g || reduceMotion) return; g.classList.remove('shake'); void g.offsetWidth; g.classList.add('shake'); setTimeout(() => g.classList.remove('shake'), 520); }
  function overlay(cls, kf, dur) { const el = document.createElement('div'); el.className = cls; fx().appendChild(el); anim(el, kf, { duration: dur }).then(() => el.remove()); return el; }
  function shieldPop(id) { const a = posOf(id); const el = document.createElement('div'); el.className = 'shield-pop'; el.innerHTML = ICON.shield; el.style.left = a.x + 'px'; el.style.top = a.y + 'px'; fx().appendChild(el); anim(el, [{ transform: 'scale(.2)', opacity: 0 }, { transform: 'scale(1.3)', opacity: 1, offset: .3 }, { transform: 'scale(1)', opacity: 1, offset: .7 }, { transform: 'scale(1.1)', opacity: 0 }], { duration: 1400 }).then(() => el.remove()); }

  // banners run one at a time
  const bannerQ = []; let bannerBusy = false;
  const BIG = new Set(['betray', 'crown', 'bomb', 'social', 'block', 'announce']);
  function banner(ev) { if (!BIG.has(ev.kind)) return; bannerQ.push(ev); if (bannerQ.length > 2) bannerQ.splice(0, bannerQ.length - 2); if (!bannerBusy) nextBanner(); }
  async function nextBanner() {
    if (App.ui.roundShowing) { bannerBusy = false; return; }
    const ev = bannerQ.shift(); if (!ev) { bannerBusy = false; return; }
    bannerBusy = true;
    const el = document.createElement('div'); el.className = 'banner ' + (ev.kind || '');
    el.innerHTML = `<h3 class="display">${esc(ev.title)}</h3>${ev.text ? `<p>${esc(ev.text)}</p>` : ''}`;
    ($('#banners') || fx()).appendChild(el);
    const long = ['social', 'betray', 'crown', 'bomb'].includes(ev.kind);
    await anim(el, [{ transform: 'translate(-50%,-40%) scale(.85)', opacity: 0 }, { transform: 'translate(-50%,-50%) scale(1)', opacity: 1 }], { duration: 260 });
    await sleep(long ? 2600 : 2000);
    await anim(el, [{ opacity: 1 }, { transform: 'translate(-50%,-60%) scale(.97)', opacity: 0 }], { duration: 220 });
    el.remove(); nextBanner();
  }
  async function roundCard(r, dir) {
    bannerQ.length = 0; $$('#fx .banner').forEach((b) => b.remove()); App.ui.roundShowing = true;
    const el = document.createElement('div'); el.className = 'round-card'; el.style.position = 'fixed';
    el.innerHTML = `<div class="in"><div class="small">${r === 4 ? 'Final round' : 'Round'}</div><div class="big display">${ROUND_NAMES[r]}</div><div class="dirx" style="transform:${dir < 0 ? 'scaleX(-1)' : 'none'}">${dirSVG()}</div></div>`;
    ($('#banners') || fx()).appendChild(el);
    await anim(el, [{ opacity: 0 }, { opacity: 1 }], { duration: 250 });
    const big = $('.big', el); anim(big, [{ transform: 'scale(1.3)', letterSpacing: '.2em' }, { transform: 'scale(1)', letterSpacing: '-.01em' }], { duration: 900 });
    anim($('.dirx', el), [{ transform: `${dir < 0 ? 'scaleX(-1) ' : ''}rotate(0)` }, { transform: `${dir < 0 ? 'scaleX(-1) ' : ''}rotate(360deg)` }], { duration: 1200 });
    await sleep(1500);
    await anim(el, [{ opacity: 1 }, { opacity: 0 }], { duration: 350 });
    el.remove(); App.ui.roundShowing = false; if (bannerQ.length && !bannerBusy) nextBanner();
  }

  // ------------------------------------------------------------------ character reactions
  // Short, event-driven reactions on the hooded figures: they play for ~2s and snap back.
  // Restraint by design: at most 2 at once, a 10s cooldown per figure, group reactions at most
  // every 12s, an on/off switch in the rule book, and none at all with reduced motion.
  const RX = { active: 0, last: {}, groupAt: 0, seenStatus: new Set() };
  const reactionsOn = () => !reduceMotion && store.get('reactions', true) !== false;
  const SICK = '#8fbf4a', BLUE = '#7fb7e6', PINK = '#e8838f', GOLDC = '#d9ab2e';
  function eyeY(pid) { return App.v && App.v.kingId === pid ? 35 : 27; }
  const patch = (E) => `<rect x="8" y="${E - 6.5}" width="34" height="13" fill="#000"/>`;
  const REACT = {
    coin: (E) => ({ svg: patch(E) + [17, 33].map((x) => `<g class="rx-spin" style="transform-origin:${x}px ${E}px"><circle cx="${x}" cy="${E}" r="5.4" fill="${GOLDC}" stroke="#fbfaf6" stroke-width="1.2"/><circle cx="${x}" cy="${E}" r="2.4" fill="none" stroke="#000" stroke-width="1"/></g>`).join(''), fig: 'bounce' }),
    cry: (E) => ({ svg: patch(E) + [17, 33].map((x) => `<path d="M${x - 5} ${E - 1}q5 4 10 0" stroke="#fbfaf6" stroke-width="2" fill="none" stroke-linecap="round"/><path class="rx-tear" style="animation-delay:${x === 33 ? .35 : 0}s" d="M${x} ${E + 3}q-2.4 4 0 6q2.4-2 0-6z" fill="${BLUE}"/>`).join(''), fig: 'droop' }),
    nervous: (E) => ({ svg: patch(E) + [17, 33].map((x) => `<ellipse cx="${x}" cy="${E}" rx="5.8" ry="4.2" fill="#fbfaf6"/><circle class="rx-dart" cx="${x}" cy="${E}" r="2" fill="#000"/>`).join('') + `<path class="rx-sweat" d="M44 8q-3 5 0 7q3-2 0-7z" fill="${BLUE}"/>`, fig: 'jitter' }),
    dagger: (E) => ({ svg: [17, 33].map((x) => `<path d="M${x - 5} ${E}h10" stroke="#000" stroke-width="7"/><path d="M${x - 5} ${E + .5}h10" stroke="#fbfaf6" stroke-width="2" stroke-linecap="round"/>`).join('') + `<g class="rx-dagger"><path d="M46 44l14-26" stroke="#000" stroke-width="3.5" stroke-linecap="round"/><path d="M49 44l-2-6 6-2" stroke="#000" stroke-width="3" fill="none"/><path d="M58 20l3-6" stroke="#cfd6dc" stroke-width="2.5" stroke-linecap="round"/><path class="rx-glint" d="M61 12l1.2 2.6 2.6 1.2-2.6 1.2-1.2 2.6-1.2-2.6-2.6-1.2 2.6-1.2z" fill="#fff"/></g>`, fig: 'sly' }),
    shield: (E) => ({ svg: [17, 33].map((x) => `<path d="M${x - 5} ${E - 6}h10v6h-10z" fill="#000"/><path d="M${x - 4.5} ${E + 1}q4.5-5 9 0" stroke="#fbfaf6" stroke-width="2" fill="none" stroke-linecap="round"/>`).join('') + `<g class="rx-pop" style="transform-origin:25px 46px"><path d="M25 32l13 5v9c0 8-6 13-13 15-7-2-13-7-13-15v-9z" fill="#fbfaf6" stroke="#000" stroke-width="2.4"/><path d="M19 46l4 4 8-8" fill="none" stroke="#000" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></g>`, fig: 'bounce' }),
    busted: (E) => ({ svg: [17, 33].map((x) => `<ellipse cx="${x}" cy="${E + 6.5}" rx="4" ry="2" fill="${PINK}" opacity=".9"/>`).join('') + `<text class="rx-pop" x="25" y="-4" text-anchor="middle" font-family="Archivo, sans-serif" font-weight="900" font-size="16" fill="#a3201a" style="transform-origin:25px -8px">!</text>`, fig: 'jitter' }),
    dizzy: (E) => ({ svg: patch(E) + [17, 33].map((x) => `<g class="rx-spin" style="transform-origin:${x}px ${E}px"><path d="M${x} ${E}m-4 0a4 4 0 1 1 4 4a2.6 2.6 0 1 1 -2.6-2.6a1.2 1.2 0 1 1 1.2 1.2" fill="none" stroke="#fbfaf6" stroke-width="1.6"/></g>`).join('') + `<g class="rx-crownoff"><path d="M14 4V-6l5 4 3-8 3 8 3-8 3 8 5-4V4z" fill="${GOLDC}" stroke="#000" stroke-width="1.6" stroke-linejoin="round"/></g>`, fig: 'wobble' }),
    crowned: (E) => ({ svg: patch(E) + [17, 33].map((x) => `<path d="M${x - 5.5} ${E + 2.5}q5.5-7 11 0" stroke="#fbfaf6" stroke-width="2.6" fill="none" stroke-linecap="round"/>`).join('') + [[3, 4, 0], [46, 10, .3], [45, 40, .6], [2, 34, .9]].map(([x, y, d]) => `<path class="rx-twinkle" style="animation-delay:${d}s;transform-origin:${x}px ${y}px" d="M${x} ${y - 4}l1 3 3 1-3 1-1 3-1-3-3-1 3-1z" fill="${GOLDC}"/>`).join(''), fig: 'puff' }),
    laugh: (E) => ({ svg: patch(E) + [17, 33].map((x) => `<path d="M${x - 5} ${E + 2}q5-7 10 0" stroke="#fbfaf6" stroke-width="2.2" fill="none" stroke-linecap="round"/>`).join('') + `<text class="rx-ha" x="40" y="2" font-family="Archivo, sans-serif" font-weight="900" font-size="12" fill="#000" stroke="#fbfaf6" stroke-width=".6" paint-order="stroke">HA</text>`, fig: 'giggle' }),
    blush: (E) => ({ svg: [17, 33].map((x) => `<ellipse cx="${x}" cy="${E + 6.5}" rx="4.5" ry="2.2" fill="${PINK}"/>`).join(''), fig: 'shrink' }),
    bow: () => ({ svg: '', fig: 'bow' }),
    parrot: () => ({ svg: `<g class="rx-land"><path d="M28 -2c-1-6 5-9 9-6 3 2 2 5 0 6l4 2-5 1c-2 4-7 4-8-3z" fill="#2e8b57" stroke="#000" stroke-width="1.2"/><path d="M37 -7l4 1-3 2z" fill="#e0b84f" stroke="#000" stroke-width=".8"/><circle cx="34.5" cy="-6" r="1" fill="#000"/><path d="M27 1l-4 6M30 3l-1 5" stroke="#c23b3b" stroke-width="2" stroke-linecap="round"/></g><g class="rx-pop" style="transform-origin:50px -14px"><rect x="40" y="-24" width="40" height="13" rx="6" fill="#fbfaf6" stroke="#000" stroke-width="1.4"/><text x="60" y="-14.5" text-anchor="middle" font-family="Archivo, sans-serif" font-weight="900" font-size="7.5" fill="#000">SQUAWK!</text></g>`, fig: 'jitter' }),
    soot: (E) => ({ svg: patch(E) + [17, 33].map((x) => `<path d="M${x - 3.5} ${E - 3.5}l7 7M${x + 3.5} ${E - 3.5}l-7 7" stroke="#fbfaf6" stroke-width="2" stroke-linecap="round"/>`).join('') + [[8, 8, 0], [26, 0, .2], [42, 8, .4]].map(([x, y, d]) => `<circle class="rx-smoke" style="animation-delay:${d}s" cx="${x}" cy="${y}" r="6" fill="#8d8a84"/>`).join(''), fig: 'shrink' }),
    chained: () => ({ svg: `<g class="rx-drop"><circle cx="-6" cy="54" r="7" fill="#000"/><path d="M1 52h6M8 50l3 3M11 51h5" stroke="#000" stroke-width="2.4" stroke-linecap="round"/></g>`, fig: 'droop' }),
    queasy: (E) => ({ svg: patch(E) + [17, 33].map((x) => `<g class="rx-spin" style="transform-origin:${x}px ${E}px;animation-duration:1.6s"><path d="M${x} ${E}m-3.6 0a3.6 3.6 0 1 1 3.6 3.6a2.2 2.2 0 1 1 -2.2-2.2" fill="none" stroke="${SICK}" stroke-width="1.8" stroke-linecap="round"/></g>`).join('') + `<path d="M19 ${E + 9}q3-3 6 0t6 0" stroke="${SICK}" stroke-width="2" fill="none" stroke-linecap="round"/>` + [[4, 20, 0], [46, 14, .35], [0, 40, .7], [48, 38, 1]].map(([x, y, d]) => `<circle class="rx-miasma" style="animation-delay:${d}s" cx="${x}" cy="${y}" r="5" fill="${SICK}"/>`).join(''), fig: 'sway' }),
    beak: (E) => ({ svg: [17, 33].map((x) => `<circle cx="${x}" cy="${E}" r="6" fill="#2b2a28" stroke="#c9a24a" stroke-width="2"/><path d="M${x - 2.5} ${E - 2}l2-1.5" stroke="#fbfaf6" stroke-width="1.4" stroke-linecap="round"/>`).join('') + `<g class="rx-beak" style="transform-origin:25px ${E + 4}px"><path d="M21 ${E + 3}q4-2 8 0l25 15q2 2-1 2l-25-6q-6-2-7-11z" fill="#efe8d8" stroke="#000" stroke-width="1.6" stroke-linejoin="round"/><path d="M27 ${E + 6}l20 10" stroke="#000" stroke-width=".8" opacity=".5"/></g>`, fig: 'puff' }),
    sick: (E) => ({ svg: patch(E) + [17, 33].map((x) => `<path d="M${x - 3.5} ${E - 3.5}l7 7M${x + 3.5} ${E - 3.5}l-7 7" stroke="${SICK}" stroke-width="2.2" stroke-linecap="round"/>`).join('') + [0, .5, 1].map((d) => `<g class="rx-fly" style="animation-delay:-${d}s"><circle cx="25" cy="-4" r="1.6" fill="#000"/><ellipse cx="24" cy="-6" rx="1.6" ry="1" fill="#fbfaf6" stroke="#000" stroke-width=".4"/></g>`).join(''), fig: 'topple' }),
    angry: (E) => ({ svg: patch(E) + [17, 33].map((x) => `<circle cx="${x}" cy="${E}" r="4.2" fill="#c23b3b"/><path d="M${x - 6} ${E - 6}l12 ${x < 25 ? 3 : -3}" stroke="#000" stroke-width="2.4"/>`).join('') + [[12, 0], [38, .25]].map(([x, d]) => `<circle class="rx-steam" style="animation-delay:${d}s" cx="${x}" cy="-2" r="4" fill="#cfcac0"/>`).join(''), fig: 'rage' }),
  };
  const FIGANIM = {
    sway: [[{ transform: 'rotate(0)' }, { transform: 'rotate(-5deg) translateX(-2px)' }, { transform: 'rotate(5deg) translateX(2px)' }, { transform: 'rotate(0)' }], 1000, 2],
    topple: [[{ transform: 'none' }, { transform: 'rotate(-18deg) translateY(5px)', offset: .25 }, { transform: 'rotate(-18deg) translateY(5px)', offset: .8 }, { transform: 'none' }], 2200],
    bounce: [[{ transform: 'translateY(0)' }, { transform: 'translateY(-9px) scale(1.06)' }, { transform: 'translateY(0)' }, { transform: 'translateY(-5px)' }, { transform: 'translateY(0)' }], 900],
    droop: [[{ transform: 'none' }, { transform: 'translateY(4px) scaleY(.92)', offset: .2 }, { transform: 'translateY(4px) scaleY(.92)', offset: .85 }, { transform: 'none' }], 2200],
    jitter: [[{ transform: 'translateX(0)' }, { transform: 'translateX(-2px)' }, { transform: 'translateX(2px)' }, { transform: 'translateX(-2px)' }, { transform: 'translateX(0)' }], 420, 3],
    sly: [[{ transform: 'none' }, { transform: 'translateX(-3px) rotate(-4deg)', offset: .25 }, { transform: 'translateX(-3px) rotate(-4deg)', offset: .8 }, { transform: 'none' }], 2000],
    wobble: [[{ transform: 'rotate(0)' }, { transform: 'rotate(-10deg)' }, { transform: 'rotate(8deg)' }, { transform: 'rotate(-6deg)' }, { transform: 'rotate(0)' }], 1300],
    puff: [[{ transform: 'scale(1)' }, { transform: 'scale(1.12) translateY(-4px)', offset: .3 }, { transform: 'scale(1.1) translateY(-4px)', offset: .8 }, { transform: 'scale(1)' }], 2000],
    giggle: [[{ transform: 'translateY(0) rotate(0)' }, { transform: 'translateY(-3px) rotate(-3deg)' }, { transform: 'translateY(0) rotate(3deg)' }, { transform: 'translateY(-3px) rotate(-2deg)' }, { transform: 'translateY(0) rotate(0)' }], 500, 4],
    shrink: [[{ transform: 'scale(1)' }, { transform: 'scale(.88)', offset: .2 }, { transform: 'scale(.9)', offset: .85 }, { transform: 'scale(1)' }], 2000],
    bow: [[{ transform: 'none' }, { transform: 'translateY(6px) rotate(-16deg) scaleY(.9)', offset: .25 }, { transform: 'translateY(6px) rotate(-16deg) scaleY(.9)', offset: .75 }, { transform: 'none' }], 1800],
    rage: [[{ transform: 'translateX(0) scale(1.04)' }, { transform: 'translateX(-2px) scale(1.06)' }, { transform: 'translateX(2px) scale(1.06)' }, { transform: 'translateX(0) scale(1.04)' }], 180, 9],
  };
  function react(pid, type, opt = {}) {
    if (!reactionsOn() || !REACT[type]) return false;
    const f = figEl(pid); if (!f || !f.isConnected) return false;
    const now = Date.now();
    if (!opt.force && !opt.group) {
      if (RX.active >= 2) return false;
      if (now - (RX.last[pid] || 0) < 10000) return false;
    }
    const cur = f.querySelector('.rx');
    if (cur) { if (!opt.force) return false; cur.remove(); } // a big moment replaces a small one
    RX.last[pid] = now; RX.active++;
    const r = REACT[type](eyeY(pid));
    const el = document.createElement('div'); el.className = 'rx rx-' + type;
    el.innerHTML = `<svg viewBox="0 0 50 58" aria-hidden="true">${r.svg}</svg>`;
    f.appendChild(el);
    const [kf, dur, iter] = FIGANIM[r.fig] || FIGANIM.bounce;
    const svg = f.querySelector('svg');
    const targets = [svg, el];
    targets.forEach((t) => t && t.animate(kf, { duration: dur, iterations: iter || 1, easing: 'ease-in-out' }));
    const life = Math.max(1900, dur * (iter || 1));
    setTimeout(() => el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 260, fill: 'forwards' }), life - 260);
    setTimeout(() => { el.remove(); RX.active = Math.max(0, RX.active - 1); }, life);
    return true;
  }
  window.__okocReact = (pid, type) => react(pid, type, { force: true });
  function groupReact(pids, type, force) {
    const now = Date.now(); if (!force && now - RX.groupAt < 12000) return;
    RX.groupAt = now;
    pids.forEach((p, i) => setTimeout(() => react(p, type, { group: true, force }), i * 90));
  }
  function reactTo(e) {
    const v = App.v; if (!v) return;
    const nobles = v.players.filter((q) => q.id !== v.kingId).map((q) => q.id);
    switch (e.type) {
      case 'plague':
        RX.plagueUntil = Date.now() + 25000;
        if (v.kingId) react(v.kingId, 'beak', { force: true });
        setTimeout(() => groupReact(nobles, 'queasy', true), 400);
        break;
      case 'gold':
        if (Date.now() < (RX.plagueUntil || 0) && e.to === 'bank' && e.from !== v.kingId) { react(e.from, 'sick', { force: true }); break; }
        if (e.amount >= 300 && e.to !== 'bank') react(e.to, 'coin');
        if (e.amount >= 300 && e.from !== 'bank') react(e.from, 'cry');
        break;
      case 'betray': react(e.pid, 'dagger'); react(e.target, e.key === 'betrayKing' ? 'angry' : 'nervous', { force: true }); break;
      case 'flip': setTimeout(() => react(e.pid, e.real ? 'shield' : 'busted', { force: true }), 700); break;
      case 'crown': if (e.from) { react(e.from, 'dizzy', { force: true }); setTimeout(() => react(e.to, 'crowned', { force: true }), 900); } break;
      case 'bomb': groupReact(nobles, 'soot'); break;
      case 'banner': {
        const t = e.target;
        if (e.title === 'Actors' && t) { groupReact(v.players.map((q) => q.id).filter((x) => x !== t), 'laugh'); react(t, 'blush', { force: true }); }
        else if (e.title === 'Actors') groupReact(nobles, 'bow');
        else if (t && (e.title === 'Bend the Knee' || e.title === 'Loyal Dog' || e.title === 'Loyalty') && e.kind === 'social') react(t, 'bow', { force: true });
        else if (t && e.title === 'Royal Parrot') react(t, 'parrot', { force: true });
        else if (t && e.title === 'Snakes' && e.kind === 'social') react(t, 'nervous');
        else if (e.title === 'Council Meeting' && e.kind === 'gold' && v.kingId) react(v.kingId, 'angry');
        break;
      }
    }
  }
  function reactToStatuses(v) {
    for (const s of v.statuses) {
      if (RX.seenStatus.has(s.id)) continue;
      RX.seenStatus.add(s.id);
      if (RX.primed && s.type === 'indebted') react(s.pids[0], 'chained');
    }
    RX.primed = true;
  }

  // One sound per event, kept quiet; coins are throttled so a busy moment doesn't turn into a slot machine.
  let lastCoin = 0;
  function soundFor(e) {
    // haptics for moments that are about you (betrayals and your turn already buzz elsewhere)
    if (e.type === 'crown' && (e.to === App.me || e.from === App.me)) buzz(e.to === App.me ? [30, 60, 30, 60, 80] : [120]);
    if (e.type === 'heist' && e.from === App.me) buzz([80, 50, 160]);
    if (e.type === 'flip' && e.pid === App.me) buzz(e.real ? [20, 30, 20] : [100]);
    if (!FX.sound) return;
    switch (e.type) {
      case 'gold': { const t = Date.now(); if (t - lastCoin < 140) return; lastCoin = t; play('coin', e.amount >= 400 ? 3 : e.amount >= 200 ? 2 : 1); break; }
      case 'play': case 'cardSteal': case 'cardDiscard': play('card'); break;
      case 'deal': if (e.kind === 'swap') { play('card'); setTimeout(() => play('card'), 160); } break;
      case 'roll': play('dice'); break;
      case 'crownFlip': play(e.crown ? 'crown' : 'flip'); break;
      case 'crown': play('crown'); break;
      case 'betray': play('betray'); break;
      case 'bomb': play('bomb'); break;
      case 'flip': play(e.real ? 'block' : 'bluff'); break;
      case 'shield': play('block'); break;
      case 'turn': if (e.pid === App.me) play('turn'); break;
      case 'round': play('round'); break;
      case 'gameOver': play(e.winner === App.me ? 'win' : 'crown'); break;
    }
  }
  // ------------------------------------------------------------------ quick reactions
  // For friends playing apart: a fixed set of reactions (nothing typed), shown as a bubble over the sender.
  const REACTIONS = [['deal', 'Deal?'], ['yes', 'Deal!'], ['no', 'No deal'], ['trust', 'Trust me'], ['liar', 'Liar!'], ['eyes', '👀'], ['laugh', '😂'], ['crown', '👑']];
  const REACT_LABEL = Object.fromEntries(REACTIONS);
  function canReact() { return App.mode === 'online' && App.v && App.v.players && App.v.players.some((p) => p.id === App.me) && !(App.lobby && App.lobby.spectating); }
  function openReactions() {
    closeReactions();
    const pop = document.createElement('div'); pop.className = 'react-pop'; pop.id = 'reactPop'; pop.setAttribute('role', 'menu'); pop.setAttribute('aria-label', 'Reactions');
    pop.innerHTML = REACTIONS.map(([k, t]) => `<button role="menuitem" data-r="${k}" class="${t.length <= 2 ? 'emo' : ''}">${t}</button>`).join('');
    document.body.appendChild(pop);
    const b = $('#reactBtn').getBoundingClientRect();
    pop.style.bottom = Math.round(innerHeight - b.top + 8) + 'px';
    requestAnimationFrame(() => pop.classList.add('on'));
    pop.onclick = async (e) => {
      const t = e.target.closest('[data-r]'); if (!t) return;
      closeReactions();
      const r = await App.net.call('react', { r: t.dataset.r });
      if (r && !r.ok && r.error === 'Slow down') toast('One reaction at a time.');
    };
    setTimeout(() => addEventListener('pointerdown', outside, true), 0);
  }
  function outside(e) { if (!e.target.closest('#reactPop, #reactBtn')) closeReactions(); }
  function closeReactions() { removeEventListener('pointerdown', outside, true); const p = $('#reactPop'); if (p) p.remove(); }
  function showReaction({ pid, r } = {}) {
    if (!REACT_LABEL[r] || App.screen !== 'game') return;
    const anchor = pid === App.me ? $('#meFig') : App.ui.seatEls && App.ui.seatEls[pid] && $('.fig', App.ui.seatEls[pid]);
    if (!anchor) return;
    const old = document.querySelector(`.react-bubble[data-pid="${pid}"]`); if (old) old.remove();
    const el = document.createElement('div'); el.className = 'react-bubble' + (REACT_LABEL[r].length <= 2 ? ' emo' : ''); el.dataset.pid = pid; el.textContent = REACT_LABEL[r];
    document.body.appendChild(el);
    const a = anchor.getBoundingClientRect();
    el.style.left = Math.round(Math.min(innerWidth - el.offsetWidth / 2 - 6, Math.max(el.offsetWidth / 2 + 6, a.left + a.width / 2))) + 'px';
    el.style.top = Math.round(Math.max(6, a.top - el.offsetHeight - 6)) + 'px';
    requestAnimationFrame(() => el.classList.add('on'));
    setTimeout(() => { el.classList.remove('on'); setTimeout(() => el.remove(), 300); }, 2800);
    const who = pid === App.me ? 'You' : ((P(pid) || {}).name || 'Someone');
    const live = $('#reactLive') || document.body.appendChild(Object.assign(document.createElement('div'), { id: 'reactLive', className: 'sr-only' }));
    live.setAttribute('aria-live', 'polite'); live.textContent = `${who}: ${REACT_LABEL[r]}`;
    if (pid !== App.me) play('tick');
  }

  // ------------------------------------------------------------------ first-game guide
  // The King talks a new player through their first game against bots: each phase the first time it
  // comes up, and every card the first time anyone plays it. One tip at a time; tap "Got it" to move on.
  const Coach = {
    on: false, seen: new Set(), q: [], cur: null,
    start() { this.on = true; this.seen = new Set(); this.q = []; this.cur = null; this.hide(); },
    stop() { this.on = false; this.q = []; this.cur = null; this.hide(); },
    say(key, html, card) {
      if (!this.on || this.seen.has(key)) return; this.seen.add(key);
      if (card) { this.q = this.q.filter((x) => !x.card); if (this.cur && this.cur.card) this.cur = null; }
      this.q.push({ html, card }); if (!this.cur) this.next();
    },
    next() { this.cur = this.q.shift() || null; if (this.cur) this.show(this.cur.html); else this.hide(); },
    show(html) {
      let el = $('#coach');
      if (!el) {
        el = document.createElement('div'); el.id = 'coach'; el.className = 'coach'; el.setAttribute('role', 'status'); el.setAttribute('aria-live', 'polite');
        el.innerHTML = `<div class="coach-fig fig">${figureSVG(true)}</div><div class="coach-body"><p></p><div class="coach-btns"><button class="btn small" data-ok>Got it</button><button class="coach-off" data-off>Turn off tips</button></div></div>`;
        document.body.appendChild(el);
        $('[data-ok]', el).onclick = () => this.next();
        $('[data-off]', el).onclick = () => { this.stop(); store.set('guide', false); const s = App.net && App.net.save && App.net; if (s) { s.guided = false; } toast('Tips are off. You can turn the guide back on from the home screen.'); };
      }
      $('p', el).innerHTML = html;
      // sit just under the game's header so Leave, sound, log and rules stay reachable
      const hd = $('#phT') && $('#phT').closest('header, .hdr, .top, .bar'); const b = hd ? hd.getBoundingClientRect().bottom : 0;
      el.style.top = b > 0 && b < innerHeight / 3 ? Math.round(b + 6) + 'px' : '';
      requestAnimationFrame(() => el.classList.add('on'));
    },
    hide() { const el = $('#coach'); if (el) { el.classList.remove('on'); setTimeout(() => { if (!this.cur && el.parentNode) el.remove(); }, 300); } },
  };
  const cardLine = (key, option) => { const d = CARDS[key]; if (!d) return ''; const o = option && d.options ? d.options.find((x) => x.id === option) : null; return (o ? `${o.label}: ${o.text}` : d.text || (d.options ? d.options.map((x) => `${x.label}: ${x.text}`).join(' Or ') : '')); };
  function coachEvent(e) {
    if (!Coach.on) return;
    const who = (id) => (id === App.me ? 'You' : esc((P(id) || {}).name || 'Someone'));
    if (e.type === 'crown' && !e.from) Coach.say('crowned', e.to === App.me
      ? '<b>You’re the King!</b> You hold crown cards and play up to three a turn. Stay the richest: the moment a noble has more gold than you, they take the crown.'
      : `<b>${who(e.to)} is the first King.</b> You’re a noble: you hold noble cards and play up to two a turn. Get more gold than the King and the crown is yours.`);
    else if (e.type === 'crown' && e.from) Coach.say('seized', `<b>The crown changes hands!</b> ${who(e.to)} ${e.to === App.me ? 'have' : 'has'} more gold than the King, so the crown and the crown cards go to them.`);
    else if (e.type === 'play' && e.key && CARDS[e.key]) Coach.say('card:' + e.key, `<b>${who(e.pid)} ${e.pid === App.me ? 'play' : 'plays'} ${esc(CARDS[e.key].name)}.</b> ${esc(cardLine(e.key, e.option))}`, true);
    else if (e.type === 'knight') Coach.say('knight', '<b>A card goes face down: a Knight?</b> Nobody can tell if it’s real. A real Knight blocks a betrayal; a bluff does nothing. You can do this too, with any card.');
    else if (e.type === 'betray') Coach.say('betray', `<b>Betrayal!</b> ${who(e.pid)} ${e.pid === App.me ? 'turn' : 'turns'} on someone. It needs backing from the court, and a real Knight can block it.`);
    else if (e.type === 'round' && e.round === 2) Coach.say('round2', '<b>Round two.</b> Play now goes the other way round the table, and from now on nobles can call a Betrayal.');
    else if (e.type === 'round' && e.round === 4) Coach.say('round4', '<b>The final round.</b> No negotiation this time: whoever is King when the last turn ends wins.');
    else if (e.type === 'gameOver') { Coach.say('over', '<b>That’s the game!</b> Whoever is King at the end wins. Fancy another? Next time you can switch the guide off on the home screen.'); store.set('guidedDone', true); }
  }
  function coachState(v) {
    if (!Coach.on || !v) return;
    const p = v.prompt; if (!p) return;
    if (p.kind === 'crownDraw' && p.forMe) Coach.say('crownDraw', '<b>Welcome to court.</b> First, who’s King? Everyone turns over a card. Whoever finds the King card starts with the crown and 1000 gold; everyone else starts on 600. Tap your card to flip it.');
    if (p.kind === 'turn' && v.turnId === App.me) Coach.say(v.kingId === App.me ? 'turnKing' : 'turnNoble', v.kingId === App.me
      ? '<b>Your turn, Your Majesty.</b> Tap a crown card to read it, then play it. You can play up to three, then you draw three. Tap <b>End turn</b> when you’re done.'
      : '<b>Your turn.</b> Tap a card to read it, then play it. You can play up to two, then you draw two. You can also put any card face down as a Knight to guard against betrayals.');
    if (p.kind === 'negotiation') Coach.say('nego', '<b>Negotiation.</b> Between rounds everyone can talk, swap cards and give gold. With friends this happens out loud. Tap a player to deal, or <b>Ready</b> when you’re done.');
    if (p.kind === 'support' && p.forMe) Coach.say('support', '<b>Do you back this betrayal?</b> It only succeeds with enough support. Back it if it helps you; decline if it doesn’t.');
    if (p.kind === 'roll' && p.forMe) Coach.say('roll', '<b>Dice time.</b> Some cards are settled by a roll of the die. Tap to roll.');
    if (p.kind === 'vote' && p.forMe) Coach.say('vote', '<b>A vote.</b> Pick an option. The most votes wins.');
    if ((p.kind === 'choosePlayer' || p.kind === 'chooseOption' || p.kind === 'chooseCard') && p.forMe) Coach.say('choose', '<b>Your choice.</b> The card needs you to pick. Read the question at the top of the panel, then choose.');
  }

  function processEvents(events) {
    const fresh = events.filter((e) => e.seq > App.lastSeq);
    if (!fresh.length) return;
    App.lastSeq = Math.max(...fresh.map((e) => e.seq));
    let delay = 0;
    const tooOld = (e) => now() - e.t > 9000;
    for (const e of fresh) {
      if (tooOld(e) && e.type !== 'gameOver') continue;
      coachEvent(e);
      const at = delay;
      const run = (fn) => setTimeout(fn, at);
      if (['gold', 'betray', 'flip', 'crown', 'bomb', 'banner', 'plague'].includes(e.type)) setTimeout(() => reactTo(e), at + (e.type === 'gold' ? 650 : 150));
      setTimeout(() => soundFor(e), at);
      switch (e.type) {
        case 'gold': run(() => coins(e.from, e.to, e.amount)); delay += 140; break;
        case 'deal': if (e.kind === 'swap') { run(() => swapBacks(e.from, e.to)); delay += 300; } else if (e.to === App.me) run(() => toast(`${nm(e.from)} gave you ${e.amount} gold`)); break;
        case 'play': {
          run(() => {
            const fh = App.ui.fromHand && Date.now() - App.ui.fromHand.t < 4000 && e.pid === App.me ? App.ui.fromHand.at : null;
            App.ui.fromHand = null;
            flyCard(e.key, fh || e.pid, $('#lastSlot'));
          });
          delay += 500; break;
        }
        case 'roll':
          App.ui.recentRolls = App.ui.recentRolls || {}; App.ui.recentRolls[e.pid] = { v: e.value, t: Date.now() };
          clearTimeout(App.ui.rollClear); App.ui.rollClear = setTimeout(() => App.v && $('#game') && renderSeats(App.v), 4600);
          if (e.pid === App.me && App.ui.rolling) landMyRoll(e.value);
          else run(() => { const f = figEl(e.pid); if (f) anim(f, [{ transform: 'rotate(0)' }, { transform: 'rotate(-8deg)' }, { transform: 'rotate(8deg)' }, { transform: 'rotate(0)' }], { duration: 400, fill: 'none' }); });
          break;
        case 'crownFlip':
          if (e.pid === App.me && App.ui.rolling) landMyFlip(e.crown);
          else run(() => { const f = figEl(e.pid); if (f) anim(f, e.crown ? [{ transform: 'scale(1)' }, { transform: 'scale(1.18) translateY(-6px)' }, { transform: 'scale(1)' }] : [{ transform: 'rotate(0)' }, { transform: 'rotate(-6deg)' }, { transform: 'rotate(0)' }], { duration: e.crown ? 700 : 350, fill: 'none' }); });
          clearTimeout(App.ui.rollClear); App.ui.rollClear = setTimeout(() => App.v && $('#game') && renderSeats(App.v), 4600);
          break;
        case 'crown': run(() => crownFly(e.from, e.to)); delay += 400; break;
        case 'betray': run(() => {
          buzz([60, 40, 120]);
          overlay('vignette', [{ opacity: 0 }, { opacity: 1, offset: .2 }, { opacity: 0 }], 1600);
          const s = overlay('slash', [{ transform: 'rotate(-18deg) scaleX(0)', opacity: 1 }, { transform: 'rotate(-18deg) scaleX(1)', opacity: 1, offset: .35 }, { transform: 'rotate(-18deg) scaleX(1)', opacity: 0 }], 1100);
          shake();
        }); delay += 300; break;
        case 'bomb': run(() => { buzz([200, 60, 200]); overlay('flash', [{ opacity: 1 }, { opacity: 0 }], 700); shake(); setTimeout(shake, 300); }); break;
        case 'flip': run(() => { const f = figEl(e.pid); if (f) flyCard(e.key, e.pid, f, true); if (e.real) setTimeout(() => shieldPop(e.pid), 500); }); delay += 600; break;
        case 'shield': run(() => shieldPop(e.pid)); break;
        case 'knight': run(() => { const f = figEl(e.pid); const kn = f && f.parentElement && ($('.knights', f.parentElement) || $('#myKnights')); if (f) anim(f, [{ transform: 'translateY(0)' }, { transform: 'translateY(-6px)' }, { transform: 'translateY(0)' }], { duration: 360, fill: 'none' }); }); break;
        case 'support': run(() => floatText('Supports!', posOf(e.pid), 'down')); break;
        case 'fizzle': run(() => floatText('No support', posOf(e.pid), 'down')); break;
        case 'peek': run(() => floatText('👁', posOf(e.target), 'up')); break;
        case 'cardSteal': run(() => { const a = posOf(e.from), b = posOf(e.to); const c = document.createElement('div'); c.className = 'fly-card'; c.innerHTML = backHTML('noble', '--cw:34px'); c.style.left = a.x - 17 + 'px'; c.style.top = a.y - 24 + 'px'; fx().appendChild(c); anim(c, [{ transform: 'translate(0,0)' }, { transform: `translate(${b.x - a.x}px,${b.y - a.y}px) rotate(20deg)` }], { duration: 700 }).then(() => c.remove()); }); break;
        case 'banner': run(() => banner(e)); break;
        case 'round': run(() => roundCard(e.round, e.dir)); delay += 1200; break;
        case 'turn': if (e.pid === App.me) run(() => { buzz(40); const b = $('#actionbar .btn') || $('#actionbar'); if (b && !reduceMotion) b.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.06)' }, { transform: 'scale(1)' }], { duration: 500 }); }); break;
        case 'swapGold': break;
        case 'gameOver': break;
      }
    }
  }

  // ------------------------------------------------------------------ end screen
  function showEnd() {
    App.ui.endPending = false;
    const v = App.v; if (!v || !v.over || $('.end')) return;
    const host = App.lobby.hostId === App.me;
    const el = document.createElement('div'); el.className = 'end';
    const endedEarly = v.endReason;
    el.innerHTML = `<div class="crownbig">${crownSVG('#f6d878')}</div><h1 class="display">${endedEarly === 'not-enough-players' ? 'Game ended early' : v.endReason === 'host-ended' ? 'Game ended by the host' : v.winner === App.me ? 'Long live you' : esc(nm(v.winner))}</h1><div class="sub">${endedEarly === 'not-enough-players' ? 'There are not enough players to continue.' : v.endReason === 'host-ended' ? 'The host ended the game.' : v.winner === App.me ? 'You end the game wearing the crown.' : 'ends the game wearing the crown.'}</div>
      <div class="standings">${(v.standings || []).map((s) => `<div class="s ${s.id === v.winner ? 'w' : ''}"><span>${s.king ? '♛ ' : ''}${esc(s.id === App.me ? s.name + ' (you)' : s.name)}</span><span class="g">${s.gold}</span></div>`).join('')}</div>
      ${(v.awards || []).length > 1 ? `<button class="btn wide gold" id="awardsBtn">See the awards</button>` : ''}
      <div style="display:grid;gap:10px;width:100%;max-width:380px;margin-top:10px">${host ? `<button class="btn wide" id="again">Play again</button>` : `<p class="sub">${App.spectating ? 'You’ll be seated if the host starts another game. ' : ''}Waiting for the host to start another game…</p>`}${App.tv ? '' : '<button class="btn ghost wide" id="home">Leave table</button>'}</div>`;
    document.body.appendChild(el);
    if (!reduceMotion) for (let i = 0; i < 40; i++) { const c = document.createElement('div'); c.className = 'confetti'; c.style.left = Math.random() * 100 + '%'; c.style.background = ['#d9ab2e', '#f6d878', '#fbfaf6', '#9a6e14'][i % 4]; el.appendChild(c); c.animate([{ transform: `translateY(0) rotate(0)` }, { transform: `translateY(${innerHeight + 60}px) rotate(${720 * Math.random()}deg)` }], { duration: 2400 + Math.random() * 2400, delay: Math.random() * 1200, easing: 'cubic-bezier(.3,.6,.6,1)', fill: 'forwards' }); }
    const ab = $('#awardsBtn', el); if (ab) ab.onclick = () => { track('viewed-awards', 'Opened the awards'); showAwards(v); };
    const ag = $('#again', el); if (ag) ag.onclick = async () => { el.remove(); const r = await App.net.call('rematch'); if (App.mode === 'solo') { App.screen = 'x'; App.net.push(); } else if (r && r.ok === false) toast(r.error); };
    if ($('#home', el)) $('#home', el).onclick = () => { App.net.call('leave'); store.del('session'); el.remove(); history.replaceState(null, '', location.pathname); App.go('home'); };
  }

  // ------------------------------------------------------------------ end-of-game awards (optional, skippable)
  function awardCard(a, v) {
    const who = a.pid === App.me ? 'You' : nm(a.pid);
    return `<div class="aw-card ${a.key === 'lastKing' ? 'king' : ''} ${a.pid === App.me ? 'mine' : ''}">
      <div class="aw-fig fig">${figureSVG(a.key === 'lastKing')}</div>
      <div class="aw-t">${esc(a.title)}</div><div class="aw-n">${esc(who)}</div><div class="aw-l">${esc(a.line)}</div></div>`;
  }
  function showAwards(v) {
    const list = v.awards || []; if (!list.length) return;
    let i = 0;
    const el = document.createElement('div'); el.className = 'awards'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'Awards');
    const close = () => { el.remove(); document.removeEventListener('keydown', onKey); };
    const onKey = (e) => { if (e.key === 'Escape') close(); else if (e.key === 'ArrowRight' || e.key === ' ') step(); };
    const summary = () => {
      el.innerHTML = `<div class="aw-head"><h2>The Chronicle</h2><button class="btn small ghost" data-close>Done</button></div>
        <div class="aw-grid">${list.map((a) => awardCard(a, v)).join('')}</div>
        <div class="aw-actions"><button class="btn wide" data-share>${navigator.share ? 'Share the result' : 'Save the result image'}</button></div>`;
      $('[data-close]', el).onclick = close; $('[data-share]', el).onclick = () => shareResult(v);
    };
    const step = () => {
      if (i >= list.length) return summary();
      const a = list[i++];
      el.innerHTML = `<div class="aw-head"><span class="aw-count">${i} of ${list.length}</span><button class="btn small ghost" data-skip>Skip</button></div>
        <div class="aw-stage">${awardCard(a, v)}</div>
        <div class="aw-actions"><button class="btn wide" data-next>${i < list.length ? 'Next award' : 'See them all'}</button></div>`;
      const card = $('.aw-card', el); if (!reduceMotion) anim(card, [{ transform: 'rotateY(90deg) scale(.9)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 450, easing: 'cubic-bezier(.2,.8,.2,1.1)' });
      play('award'); if (a.pid === App.me) buzz([20, 40, 20]);
      $('[data-next]', el).onclick = step; $('[data-skip]', el).onclick = summary;
    };
    document.body.appendChild(el); document.addEventListener('keydown', onKey); step();
  }

  // A result card people can post: drawn on a canvas in the game's style, then shared or saved.
  async function shareResult(v) {
    track('shared-result', 'Shared or saved a result card');
    try { await document.fonts.load('900 60px Archivo'); await document.fonts.load('700 30px Archivo'); } catch (e) {}
    const W = 1080, H = 1350, cv = document.createElement('canvas'); cv.width = W; cv.height = H; const x = cv.getContext('2d');
    const F = (w, s) => `${w} ${s}px Archivo, Inter, system-ui, sans-serif`;
    x.fillStyle = '#e2dfd8'; x.fillRect(0, 0, W, H);
    // header
    x.fillStyle = '#000'; x.font = F(900, 92); x.textBaseline = 'alphabetic';
    x.fillText('ONE KING', 72, 170); x.fillText('ONE CROWN', 72, 262);
    // the site's crowned-coin mark
    const real = (id) => ((v.standings || []).find((s) => s.id === id) || {}).name || nm(id);
    x.save(); x.translate(W - 72 - 170, 88); x.scale(1.7, 1.7);
    x.fillStyle = '#c9a227'; x.beginPath(); x.arc(50, 52, 33, 0, 7); x.fill();
    x.strokeStyle = '#000'; x.lineWidth = 4; x.beginPath(); x.arc(50, 52, 25, 0, 7); x.stroke();
    x.fillStyle = '#000'; x.fill(new Path2D('M33 60V42l8 8 9-13 9 13 8-8v18z')); x.restore();
    // winner banner
    const list = v.awards || [], win = list[0];
    x.fillStyle = '#000'; roundRect(x, 72, 310, W - 144, 170, 34); x.fill();
    x.fillStyle = '#c9a227'; x.font = F(800, 30); x.fillText('THE LAST KING', 112, 368);
    x.fillStyle = '#f6f4ee'; x.font = F(900, 64); x.fillText(fit(x, win ? real(win.pid) : '', W - 360), 112, 440);
    x.fillStyle = '#c9a227'; x.font = F(900, 44); const g = win ? `${v.standings.find((s) => s.id === win.pid).gold} ◎` : ''; x.fillText(g, W - 112 - x.measureText(g).width, 440);
    // awards
    let y = 560;
    for (const a of list.slice(1, 6)) {
      x.fillStyle = '#000'; x.font = F(900, 40); x.fillText(a.title, 72, y);
      x.font = F(700, 34); x.fillStyle = '#5c5a55'; const who = fit(x, real(a.pid), 380); x.fillText(who, W - 72 - x.measureText(who).width, y);
      x.font = F(500, 30); x.fillStyle = '#3a3935'; x.fillText(fit(x, a.line, W - 144), 72, y + 44);
      y += 118;
    }
    // final gold, if there's room
    if (y < H - 230) {
      x.fillStyle = '#5c5a55'; x.font = F(800, 26); x.fillText('FINAL GOLD', 72, y + 6);
      x.font = F(600, 28); x.fillStyle = '#000';
      const row = (v.standings || []).map((s) => `${real(s.id)} ${s.gold}`).join('  ·  ');
      let line = '', ly = y + 48;
      for (const part of row.split('  ·  ')) { const t = line ? line + '  ·  ' + part : part; if (x.measureText(t).width > W - 144 && line) { x.fillText(line, 72, ly); ly += 40; line = part; if (ly > H - 170) break; } else line = t; }
      if (line && ly <= H - 170) x.fillText(line, 72, ly);
    }
    // footer
    x.fillStyle = '#000'; x.fillRect(0, H - 140, W, 140);
    x.fillStyle = '#f6f4ee'; x.font = F(800, 34); const url = (location.protocol.startsWith('http') && !/localhost|^\d/.test(location.hostname) ? location.host : 'one-king-one-crown-a645.onrender.com');
    x.fillText(fit(x, 'Play free: ' + url, W - 144), 72, H - 78);
    x.fillStyle = '#9b978d'; x.font = F(500, 24); x.fillText('Unofficial fan adaptation of One King One Crown by Yancey International', 72, H - 38);
    const blob = await new Promise((r) => cv.toBlob(r, 'image/png'));
    const file = new File([blob], 'one-king-one-crown-result.png', { type: 'image/png' });
    try {
      if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: 'One King One Crown', text: win ? `${real(win.pid)} took the crown. Play free: https://${url}` : '' }); return; }
    } catch (e) { if (e && e.name === 'AbortError') return; }
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = file.name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    toast('Result image saved');
  }
  function roundRect(x, l, t, w, h, r) { x.beginPath(); x.moveTo(l + r, t); x.arcTo(l + w, t, l + w, t + h, r); x.arcTo(l + w, t + h, l, t + h, r); x.arcTo(l, t + h, l, t, r); x.arcTo(l, t, l + w, t, r); x.closePath(); }
  function fit(x, s, max) { s = String(s); if (x.measureText(s).width <= max) return s; while (s.length > 1 && x.measureText(s + '…').width > max) s = s.slice(0, -1); return s + '…'; }

  // ------------------------------------------------------------------ log + rules
  function renderLog() {
    const v = App.v; if (!v) return;
    $('#logBody').innerHTML = v.log.slice().reverse().map((l) => `<div class="log-item ${l.kind}">${esc(l.text)}</div>`).join('');
  }
  function knock() {
    if (!FX.sound) return;
    try {
      const AudioContext = window.AudioContext || window.webkitAudioContext;
      if (!AudioContext) return;
      const ctx = new AudioContext();
      [0, 0.13].forEach((delay) => {
        const osc = ctx.createOscillator(); const gain = ctx.createGain();
        osc.type = 'triangle'; osc.frequency.value = 115;
        gain.gain.setValueAtTime(0.0001, ctx.currentTime + delay);
        gain.gain.exponentialRampToValueAtTime(0.18, ctx.currentTime + delay + 0.008);
        gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + delay + 0.09);
        osc.connect(gain); gain.connect(ctx.destination);
        osc.start(ctx.currentTime + delay); osc.stop(ctx.currentTime + delay + 0.1);
      });
      setTimeout(() => ctx.close(), 500);
    } catch (e) {}
  }
  function doorTransition(done, closing = false) {
    let d = $('#doorTransition');
    if (!d) {
      d = document.createElement('div'); d.id = 'doorTransition'; d.className = 'door-transition';
      d.innerHTML = `<div class="door-king fig">${figureSVG(true)}</div><div class="door-hand">☝</div><div class="door-panel left"></div><div class="door-panel right"></div>`;
      document.body.appendChild(d);
    }
    d.classList.remove('closing', 'open', 'knocking');
    if (closing) {
      d.classList.add('open', 'closing');
      requestAnimationFrame(() => requestAnimationFrame(() => d.classList.remove('open')));
      setTimeout(() => { d.remove(); if (done) done(); }, 520);
      return;
    }
    knock();
    d.classList.add('knocking');
    setTimeout(() => { d.classList.add('open'); if (done) done(); }, 680);
  }
  function openWalkthrough(noDoor) {
    let d = $('#rulesDrawer');
    if (!d) {
      d = document.createElement('aside'); d.className = 'drawer'; d.id = 'rulesDrawer';
      const nobleKeys = Object.keys(CARDS).filter((k) => CARDS[k].deck === 'noble');
      const kingKeys = Object.keys(CARDS).filter((k) => CARDS[k].deck === 'king');
      d.innerHTML = `<div class="dh"><h2 class="display">Rule book</h2><button class="icon-btn" data-close aria-label="Close walk through">${ICON.close}</button></div><div class="db rules walkthrough"><label class="rx-toggle"><span><b>Character reactions</b><br><span class="sub">Hooded figures react to big moments</span></span><input type="checkbox" id="rxToggle" ${store.get('reactions', true) !== false ? 'checked' : ''}><i></i></label>
        <div class="king-greeting"><div class="king-greeting-fig fig">${figureSVG(true)}</div><p><strong>Ah, welcome.</strong> I am the King. For now. Let me show you how not to lose your crown before the tea gets cold.</p></div>
        <h3>1. Gather the court</h3><p>Bring together 4–8 players. The King starts with 1000 gold and everyone else with 600. After the crown is decided, every noble gets eight noble cards and the King gets eight crown cards. Nobody ever holds fewer than eight: at the end of each turn, hands are topped back up. Gold is power, gossip, and occasionally the price of refusing to kneel.</p>
        <h3>2. Someone wears the crown</h3><p>Everyone is dealt a character card face down. Whoever turns over the King card, marked 1000, is the first King. I recommend looking regal while you do it. The King only ever holds crown cards: he plays three a turn, then draws three from the crown deck.</p>
        <h3>The richest noble takes the crown</h3><p>The moment any noble has more gold than the King, they swap: the noble becomes King and takes the crown cards, and the old King takes their noble cards. If several nobles are richer, the richest wins it. Equal gold is not enough.</p>
        <h3>3. Every round has a little theatre</h3><p>Each round has two phases. First the playing phase: players take turns, starting with the King. Rounds alternate clockwise and anticlockwise. Then, in rounds one to three, up to two minutes of negotiation. Tap <b>Trade</b> or a player to give gold (nobody can receive more than 400 per negotiation) or swap a card one-for-one. Deals are never binding. Round four has no negotiation: the game ends with the last card. When the crown changes hands, the old and new King swap seats as well as cards, and play carries on from the next seat.</p>
        <h3>4. Play your cards</h3><p>Nobles hold only noble cards. They may play up to two, then draw two from the noble deck. Cards can move gold, steal cards, protect friends, or make wonderfully inconvenient demands. Crown cards let the King be generous, terrifying, or both.</p>
        <h3>5. Trust nobody (especially the quiet one)</h3><p>From round two, nobles may call Betrayal during a turn or negotiation. It needs support from the court. Any card can also be placed face down in front of you as a Knight, using one of your plays. Nobody can tell if it's real, which is the point: it makes people think twice about betraying you, and it's a handy way to hide a card you can't use yet. When betrayal comes, flip one. A real Knight blocks it; a bluff does nothing and the betrayal succeeds. Sub Rosa can peek at a face-down card and Unprotected clears them away. The King can also place a card face down in front of a noble he wants to protect, and that noble can't look at it.</p>
        <h3>6. Say the ridiculous things</h3><p>Some cards ask you to thank the King, make a speech, or squeak like a parrot. The app announces the command. The table decides whether you performed it convincingly. I, naturally, am always impressed.</p>
        <h3>7. Claim the ending</h3><p>After four rounds, whoever is King wins — and since the richest noble always takes the crown, the King is the richest player. Collect gold, scheme boldly, and remember: a noble who says “trust me” is usually holding a card that says otherwise.</p>
        <details><summary>Show the full card library</summary><h3>Noble cards</h3><div class="grid">${nobleKeys.map((k) => cardHTML(k)).join('')}</div><h3>Crown cards</h3><div class="grid">${kingKeys.map((k) => cardHTML(k)).join('')}</div></details>
        <p class="credits">One King One Crown is by Yancey International (<a href="https://onecrown.store" target="_blank" rel="noopener">onecrown.store</a>). Its print-and-play edition is shared under <a href="https://creativecommons.org/licenses/by-nc-sa/4.0/" target="_blank" rel="noopener">CC BY-NC-SA 4.0</a>. This is an unofficial, free, fan-made adaptation: the rules and card text are adapted for digital play, with new artwork, animations and online play. It is shared under the same licence and is not endorsed by Yancey International.</p>
      </div>`;
      document.body.appendChild(d);
      $('[data-close]', d).onclick = () => doorTransition(() => d.classList.remove('on'), true);
      const tg = $('#rxToggle', d); if (tg) tg.onchange = () => { store.set('reactions', tg.checked); toast(tg.checked ? 'Reactions on' : 'Reactions off'); };
    }
    if (noDoor === true) requestAnimationFrame(() => d.classList.add('on'));
    else doorTransition(() => requestAnimationFrame(() => d.classList.add('on')));
  }

  // ------------------------------------------------------------------ the King's walkthrough
  // An interactive tour narrated by the King. Each step has a line of dialogue and a small live demo.
  function openKingTour() {
    if ($('#tour')) return;
    const say = (s) => s;
    const hoodRow = (n) => Array.from({ length: n }, () => `<span class="fig t-hood">${figureSVG(false)}</span>`).join('');
    const steps = [
      { title: 'An audience with the King',
        text: say("Ah. A new peasant. I am the King. You are… not. Let me explain how you might, very unwisely, try to change that."),
        stage: () => `<div class="t-throne"><div class="t-crown-drop">${crownSVG()}</div><span class="fig t-bigking">${figureSVG(true)}</span></div>` },
      { title: 'How to win',
        text: say("Four rounds. Whoever wears this crown when round four ends wins. Gold is lovely too — mostly as something for me to take."),
        stage: () => `<div class="t-rounds">${['I', 'II', 'III', 'IV'].map((r, i) => `<span class="r" style="animation-delay:${i * .35}s">${r}</span>`).join('')}</div><div class="t-mini-crown">${crownSVG()}</div>` },
      { title: 'Your gold',
        text: say("I start with 1000 gold. You start with 600. It stops at 2000, because the bank has feelings. And if any noble ever has more gold than me, they take my crown on the spot. So stay poor. It suits you."),
        stage: () => `<div class="t-gold num"><span class="t-coin">${coinSVG()}</span><span id="tGold">0</span></div><div class="t-rain" id="tRain"></div>`,
        enter: (el) => { countUp($('#tGold', el), 600); coinRain($('#tRain', el)); } },
      { title: 'Draw for the crown',
        text: say("At the start, everyone is dealt a character card face down. One of them is the King card, marked 1000. Everyone else gets 600. I always get the King card. Entirely random. Go on, turn yours over."),
        stage: () => `<div class="cd-flip" id="tCd" role="button" tabindex="0" aria-label="Turn over your card"><div class="cd-in"><div class="cd-back">${backHTML('king', '--cw:120px')}</div><div class="cd-face" id="tCdFace"></div></div></div><button class="btn small" id="tCdBtn">Turn it over</button>`,
        enter: (el, api) => {
          let done = false;
          const go = () => {
            if (done) return; done = true;
            const crown = Math.random() < 0.2;
            $('#tCdFace', el).innerHTML = trackerFace(crown);
            $('#tCd', el).classList.add('flipped'); buzz(30);
            $('#tCdBtn', el).textContent = crown ? '1000: the King!' : '600 gold'; $('#tCdBtn', el).disabled = true;
            api.say(crown ? "The crown? For you? Clearly the deck has been tampered with. I'll be having it inspected." : "Gold. How lovely for you. The crown remains comfortably on my head, where it was always going to be.");
          };
          $('#tCd', el).onclick = go; $('#tCdBtn', el).onclick = go;
          $('#tCd', el).onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } };
        } },
      { title: 'Negotiation',
        text: say("After each of the first three rounds come two minutes of negotiation. Give gold, swap cards, promise things you have no intention of doing. Nothing is binding, like your loyalty."),
        stage: () => `<div class="t-court">${['Trust me.', 'Deal?', '…'].map((q, i) => `<div class="t-noble" style="animation-delay:${i * .5}s"><span class="t-quip">${q}</span><span class="fig t-hood">${figureSVG(false)}</span></div>`).join('')}</div><div class="t-glass">${glassSVG()}</div>` },
      { title: 'Taking a turn',
        text: say("Each round everyone takes one turn, starting with me, obviously. Nobles play two noble cards and draw two. I play three crown cards and draw three. Because I am the King."),
        stage: () => `<div class="t-fan">${cardHTML('shadowDeal', { compact: true })}${cardHTML('wrath', { compact: true })}<span class="t-plus">+</span>${cardHTML('loyalDog', { compact: true })}</div><p class="t-cap">Nobles: play 2, draw 2 · The King: play 3, draw 3</p>` },
      { title: 'Knights and bluffs',
        text: say("Any card can go face down in front of you as a ‘Knight’. Nobody knows if it’s real, so would-be traitors think twice before betraying you. A real Knight blocks one Betrayal. A fake blocks nothing, but it does look terribly convincing. Tap it."),
        stage: () => `<div class="t-flip" id="tFlip" role="button" tabindex="0" aria-label="Flip the face-down card"><div class="t-flip-in"><div class="t-back">${backHTML('noble', '--cw:120px')}</div><div class="t-face" id="tFace"></div></div></div><p class="t-cap">Costs one of your plays. Great for hiding a card you can’t use.</p>`,
        enter: (el, api) => {
          let done = false;
          $('#tFlip', el).onclick = () => {
            if (done) return; done = true;
            const real = Math.random() < 0.5;
            $('#tFace', el).innerHTML = cardHTML(real ? 'knight' : 'royalBomb', { compact: true, style: '--cw:120px' });
            $('#tFlip', el).classList.add('flipped'); buzz(25);
            setTimeout(() => {
              if (real) { const s = document.createElement('div'); s.className = 't-shield'; s.innerHTML = ICON.shield; $('#tFlip', el).appendChild(s); }
              api.say(real ? "A real Knight. The betrayal is blocked and the Knight is spent. How tediously honest of you. Mind you, Sub Rosa can peek at it, and Unprotected sweeps them all away." : "A Royal Bomb pretending to be a Knight. Exposed, and the betrayal goes through. Still, it kept them guessing, and it got that bomb out of your hand. I do the same for nobles I favour.");
            }, 550);
          };
        } },
      { title: 'Betrayal',
        text: say("From round two, a noble may betray another and take ALL their gold. It only works if another noble speaks up in support. Disgusting. I adore it. Press the button."),
        stage: () => `<div class="t-heist"><div class="t-side" id="tVictim"><span class="fig t-hood">${figureSVG(false)}</span><b class="num" id="tVg">700</b></div>${cardHTML('betrayal', { compact: true, style: '--cw:84px' })}<div class="t-side" id="tThief"><span class="fig t-hood">${figureSVG(false)}</span><b class="num" id="tTg">200</b></div></div><button class="btn blood small" id="tSupport">Support it</button>`,
        enter: (el, api) => {
          $('#tSupport', el).onclick = () => {
            $('#tSupport', el).disabled = true; buzz([60, 40, 120]);
            el.classList.add('t-red'); setTimeout(() => el.classList.remove('t-red'), 900);
            const a = $('#tVictim', el).getBoundingClientRect(), b = $('#tThief', el).getBoundingClientRect();
            for (let i = 0; i < 7; i++) {
              const c = document.createElement('div'); c.className = 'coin-p'; c.style.position = 'fixed';
              c.style.left = a.left + a.width / 2 + 'px'; c.style.top = a.top + 30 + 'px'; document.body.appendChild(c);
              setTimeout(() => anim(c, [{ transform: 'translate(0,0) scale(.5)', opacity: 0 }, { transform: `translate(${(b.left - a.left) / 2}px,-70px) scale(1.1)`, opacity: 1, offset: .5 }, { transform: `translate(${b.left - a.left}px,0) scale(.8)`, opacity: 1 }], { duration: 750 }).then(() => c.remove()), i * 70);
            }
            countUp($('#tVg', el), 0, 700); countUp($('#tTg', el), 900, 200);
            api.say("Seven hundred gold, gone. Friendship is temporary. Gold is… also temporary, actually, now that I think about it.");
          };
        } },
      { title: 'Betray the King',
        text: say("Betray the King needs TWO supporters. Then I roll. One to three, you take my throne and my gold. Four to six, I keep both and the bank pays me for my trouble. Go on. Roll for me."),
        stage: () => `<div class="t-duel"><span class="fig t-hood">${figureSVG(false)}</span>${cardHTML('betrayKing', { compact: true, style: '--cw:84px' })}<span class="fig t-bigking t-small">${figureSVG(true)}</span></div><div class="t-die small" id="tKDie">${dieHTML(4, 'big')}</div><button class="btn small" id="tKRoll">Roll for the King</button>`,
        enter: (el, api) => {
          let rolled = false;
          $('#tKRoll', el).onclick = () => {
            if (rolled) return; rolled = true;
            const d = $('#tKDie .die', el); d.classList.add('rolling');
            const spin = setInterval(() => setDie(d, 1 + Math.floor(Math.random() * 6)), 80);
            setTimeout(() => {
              clearInterval(spin); const v = 1 + Math.floor(Math.random() * 6);
              d.classList.remove('rolling'); setDie(d, v); d.classList.add('land');
              $('#tKRoll', el).textContent = 'The King rolled ' + v; $('#tKRoll', el).disabled = true;
              api.say(v <= 3 ? "…A " + v + ". This is a simulation. It does not count. Guards? GUARDS." : "A " + v + ". The crown stays exactly where it belongs. Two hundred gold for my emotional damages, please.");
            }, 1000);
          };
        } },
      { title: 'The silly bits',
        text: say("Some cards make you thank me, laugh at someone, or squeak a sentence like a parrot. The app announces it. Your friends enforce it. I will be listening very closely."),
        stage: () => `<div class="t-fan t-social">${cardHTML('royalParrot', { compact: true })}${cardHTML('bendKnee', { compact: true })}${cardHTML('actors', { compact: true })}</div><div class="t-squawk">“I am a magnificent little bird”</div>` },
      { title: 'On your phone',
        text: say("Tap any card to read it. Glowing cards can be played now. Red-edged cards can betray. The little book is the chronicle of everything you missed while gossiping."),
        stage: () => `<div class="t-fan">${cardHTML('tithe', { compact: true, cls: 'lift' })}${cardHTML('betrayal', { compact: true, cls: 'betrayable' })}${cardHTML('scout', { compact: true, cls: 'dim' })}</div><div class="t-legend"><span><i class="k1"></i>Playable</span><span><i class="k2"></i>Can betray</span><span><i class="k3"></i>Not now</span></div>` },
      { title: 'Now go',
        text: say("That is everything. Now go forth, scheme, and fail gloriously. Long live me."),
        stage: () => `<div class="t-throne"><div class="t-crown-drop">${crownSVG()}</div><span class="fig t-bigking">${figureSVG(true)}</span></div>`,
        final: true },
    ];

    let i = 0; let typer = null; let speech = '';
    const el = document.createElement('div'); el.id = 'tour'; el.className = 'tour'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', 'How to play, narrated by the King');
    el.innerHTML = `<div class="t-top"><div class="t-pips">${steps.map(() => '<i></i>').join('')}</div><button class="btn ghost small t-skip" data-x>Skip</button></div>
      <div class="t-stage" id="tStage"></div>
      <div class="t-bottom"><h2 class="t-title display" id="tTitle"></h2>
        <div class="t-talk"><span class="fig t-narrator" id="tNarr">${figureSVG(true)}</span><div class="t-bubble" id="tBubble" aria-live="polite"><p id="tText"></p></div></div>
        <div class="t-nav" id="tNav"></div></div>`;
    document.body.appendChild(el);
    startBlinking();

    const api = { say: (t) => type(t) };
    function type(t) {
      speech = t; clearInterval(typer); const p = $('#tText', el); const n = $('#tNarr', el);
      if (reduceMotion) { p.textContent = t; return; }
      let k = 0; p.textContent = ''; n.classList.add('talking');
      typer = setInterval(() => { k += 2; p.textContent = t.slice(0, k); if (k >= t.length) { clearInterval(typer); n.classList.remove('talking'); } }, 22);
    }
    function finishTyping() { clearInterval(typer); $('#tText', el).textContent = speech; $('#tNarr', el).classList.remove('talking'); }
    function show(n) {
      i = Math.max(0, Math.min(steps.length - 1, n)); const s = steps[i];
      $$('.t-pips i', el).forEach((p, k) => p.classList.toggle('on', k <= i));
      $('#tTitle', el).textContent = s.title;
      const st = $('#tStage', el); st.innerHTML = `<div class="t-scene">${s.stage()}</div>`;
      $$('.fig', st).forEach((f) => f.style.setProperty('--ly', '1'));
      type(s.text);
      $('#tNav', el).innerHTML = s.final
        ? `<button class="btn wide" data-a="bots">Play against bots</button><div class="row"><button class="btn ghost" data-a="rules">Full rules & cards</button><button class="btn ghost" data-x>Done</button></div>`
        : `<div class="row">${i ? '<button class="btn ghost" data-a="back">Back</button>' : ''}<button class="btn" data-a="next">${i === 0 ? 'Begin' : 'Next'}</button></div>`;
      bind();
      if (s.enter) s.enter(st, api);
    }
    function close(after) { clearInterval(typer); doorTransition(() => { el.remove(); if (after) after(); }, true); }
    function bind() {
      $$('[data-x]', el).forEach((b) => (b.onclick = () => close()));
      $$('[data-a]', el).forEach((b) => (b.onclick = () => {
        const a = b.dataset.a;
        if (a === 'next') show(i + 1);
        if (a === 'back') show(i - 1);
        if (a === 'rules') close(() => openWalkthrough(true));
        if (a === 'bots') close(() => { if (App.screen === 'home' && $('#solo')) $('#solo').click(); else toast('Leave this table to start a bot game from the home screen.'); });
      }));
    }
    $('#tBubble', el).onclick = finishTyping;
    el.addEventListener('keydown', (e) => { if (e.key === 'ArrowRight' && !steps[i].final) show(i + 1); if (e.key === 'ArrowLeft') show(i - 1); if (e.key === 'Escape') close(); });
    doorTransition(() => { show(0); setTimeout(() => { const b = $('[data-a="next"]', el); if (b) b.focus(); }, 50); });
  }
  function countUp(node, to, from = 0) {
    if (!node) return; const t0 = performance.now(); const d = 900;
    const step = (t) => { const k = Math.min(1, (t - t0) / d); node.textContent = Math.round(from + (to - from) * (1 - Math.pow(1 - k, 3))); if (k < 1) requestAnimationFrame(step); };
    requestAnimationFrame(step);
  }
  function coinRain(box) {
    if (!box || reduceMotion) return;
    for (let i = 0; i < 14; i++) {
      const c = document.createElement('div'); c.className = 'coin-p'; c.style.left = (8 + Math.random() * 84) + '%'; c.style.top = '-10px'; box.appendChild(c);
      anim(c, [{ transform: 'translateY(0) rotate(0)', opacity: 0 }, { opacity: 1, offset: .15 }, { transform: `translateY(${120 + Math.random() * 60}px) rotate(${Math.random() * 360}deg)`, opacity: 0 }], { duration: 1100 + Math.random() * 600, delay: i * 70 }).then(() => c.remove());
    }
  }

  // ------------------------------------------------------------------ boot
  window.addEventListener('resize', () => { if (App.v && $('#game')) { const rl = $('#orderRail'); if (rl) rl.dataset.key = ''; renderOrder(App.v); renderSeats(App.v); renderHand(App.v); aimEyes(App.v); } });
  // Keep the game's files on the phone: opens instantly next time, and solo works offline.
  if (ONLINE && 'serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
    addEventListener('load', () => { navigator.serviceWorker.register('/sw.js').catch(() => {}); });
  }
  // Safari keeps a frozen copy of the page for the Back button. When it brings one back, check with the
  // server again instead of showing a table we may already have left.
  addEventListener('pageshow', (e) => {
    if (!e.persisted || App.mode !== 'online') return;
    const sess = store.get('session');
    if (!sess) { history.replaceState(null, '', location.pathname); App.go('home'); return; }
    if (App.net && App.net.rejoin) App.net.rejoin(sess);
  });
  function boot() {
    const sess = store.get('session');
    if (ONLINE && sess) {
      App.mode = 'online'; App.net = App.onlineNet = new OnlineNet();
      App.screen = 'connecting';
      App.net.rejoin(sess).then((r) => { if (!r.ok) renderHome(); });
      $('#app').innerHTML = '<main class="home"><div class="mast"><h1 class="wordmark display"><span>Rejoining</span></h1><p class="tag">Taking you back to your table…</p><button class="btn ghost" id="giveUp" hidden style="margin-top:22px">Back to the start</button></div></main>';
      // a sleeping server can take a while; after a bit, offer a way out instead of throwing the seat away
      setTimeout(() => { const b = $('#giveUp'); if (b && App.screen === 'connecting') { b.hidden = false; b.onclick = () => { store.del('session'); App.go('home'); }; } }, 8000);
    } else App.go('home');
  }
  boot();
})();
