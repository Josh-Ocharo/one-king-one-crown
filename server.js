// One King One Crown — online multiplayer server.
// Unofficial fan adaptation of One King One Crown by Yancey International (onecrown.store).
// Non-commercial. Game content used under CC BY-NC-SA 4.0; this adaptation is shared under the same licence.
const path = require('path');
const os = require('os');
const http = require('http');
const express = require('express');
const { Server } = require('socket.io');
const QRCode = require('qrcode');
const { Room } = require('./shared/room.js');

const PORT = parseInt(process.env.PORT || '3000', 10);
// Online (e.g. Render) we have a public address; at home we fall back to the laptop's Wi-Fi address.
const PUBLIC_URL = (process.env.PUBLIC_URL || process.env.RENDER_EXTERNAL_URL || '').replace(/\/$/, '');
const app = express();
app.disable('x-powered-by');
const server = http.createServer(app);
// Small messages only; same-site browsers only when we know our public address.
const io = new Server(server, { maxHttpBufferSize: 16 * 1024, pingTimeout: 30000, cors: { origin: PUBLIC_URL || '*' } });

// ---------------------------------------------------------------- anti-spam
// Limits are per IP address. On Render, Cloudflare sits in front and sets True-Client-IP, which a
// visitor can't fake (X-Forwarded-For can be faked there, so it's never trusted). Locally: the socket address.
const LIMITS = {
  connPerIp: 30,          // open connections from one address (a busy house or school can share one)
  roomsPerIp: 4,          // tables one address can have open at once
  roomsTotal: 1000,       // tables on the whole server
  createPerMin: 6,        // new tables per address per minute
  joinPerMin: 40,         // join attempts per address per minute (stops guessing room codes)
  eventsPerSec: 15,       // messages per connection per second (sustained)
  eventsBurst: 40,        // ...with this much burst
  httpPerMin: 300,        // page/API requests per address per minute
};
const BEHIND_CDN = !!process.env.RENDER || process.env.TRUST_CDN_IP === '1';
const ipOf = (h, fallback) => { const x = BEHIND_CDN && h && (h['true-client-ip'] || h['cf-connecting-ip']); return String(x || fallback || '').trim() || 'unknown'; };
const conns = new Map();                 // ip -> open connection count
const roomOwner = new Map();             // room code -> ip that created it
const windows = new Map();               // `${kind}:${ip}` -> { n, t }
function overLimit(kind, ip, max, ms = 60000) {
  const k = kind + ':' + ip, now = Date.now(); let w = windows.get(k);
  if (!w || now - w.t > ms) { w = { n: 0, t: now }; windows.set(k, w); }
  return ++w.n > max;
}
setInterval(() => { const now = Date.now(); for (const [k, w] of windows) if (now - w.t > 120000) windows.delete(k); }, 60000).unref();
const roomsOf = (ip) => { let n = 0; for (const [code, o] of roomOwner) if (o === ip && rooms.has(code)) n++; return n; };
const cleanName = (n) => String(n == null ? '' : n).replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 18);

app.use((req, res, next) => {
  if (overLimit('http', ipOf(req.headers, req.socket.remoteAddress), LIMITS.httpPerMin)) return res.status(429).send('Too many requests. Wait a minute and try again.');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'same-origin');
  next();
});
// Search engines: allow everything, point at the sitemap (uses the public address when online).
app.get('/robots.txt', (req, res) => res.type('text/plain').send(`User-agent: *\nAllow: /\n${PUBLIC_URL ? `Sitemap: ${PUBLIC_URL}/sitemap.xml\n` : ''}`));
app.get('/sitemap.xml', (req, res) => res.type('application/xml').send(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>${PUBLIC_URL || ''}/</loc><changefreq>weekly</changefreq></url></urlset>\n`));
app.get('/healthz', (req, res) => res.json({ ok: true, rooms: rooms.size }));

app.use('/shared', express.static(path.join(__dirname, 'shared'), { setHeaders: (res) => res.setHeader('Cache-Control', 'no-cache') }));
app.use(express.static(path.join(__dirname, 'public'), { setHeaders: (res) => res.setHeader('Cache-Control', 'no-cache') }));

function lanAddresses() {
  const out = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const a of list || []) {
      if (a.family !== 'IPv4' || a.internal || a.address.startsWith('169.254.')) continue;
      out.push(a.address);
    }
  }
  return out.sort((a, b) => lanPriority(a) - lanPriority(b));
}
function lanPriority(ip) {
  if (ip.startsWith('192.168.')) return 0;
  if (ip.startsWith('10.')) return 1;
  const second = Number(ip.split('.')[1]);
  if (ip.startsWith('172.') && second >= 16 && second <= 31) return 2;
  return 3;
}
app.get('/api/info', async (req, res) => {
  if (PUBLIC_URL) return res.json({ online: true, base: PUBLIC_URL, lan: [] });
  const ips = lanAddresses();
  const base = ips.length ? `http://${ips[0]}:${port}` : `http://localhost:${port}`;
  res.json({ online: false, lan: ips.map((ip) => `http://${ip}:${port}`), base });
});
app.get('/api/qr', async (req, res) => {
  try {
    const u = String(req.query.u || '');
    // only make QR codes for links to this game
    const ok = u.length <= 200 && (PUBLIC_URL ? u.startsWith(PUBLIC_URL + '/') || u === PUBLIC_URL : /^https?:\/\/[^/]+\/?/.test(u));
    if (!ok) return res.status(400).end();
    const svg = await QRCode.toString(u, { type: 'svg', margin: 1, color: { dark: '#0b0b0c', light: '#f3efe6' } });
    res.type('image/svg+xml').send(svg);
  } catch (e) { res.status(400).end(); }
});

const rooms = new Map();
function makeCode() {
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  for (;;) { let c = ''; for (let i = 0; i < 4; i++) c += A[Math.floor(Math.random() * A.length)]; if (!rooms.has(c)) return c; }
}
// Only visit the sockets in this room (not every socket on the server), and build each
// player's view once even if they have the game open in two tabs.
function roomSockets(code) {
  const ids = io.of('/').adapter.rooms.get(code); const out = [];
  if (ids) for (const id of ids) { const s = io.of('/').sockets.get(id); if (s && s.data.room === code) out.push(s); }
  return out;
}
function broadcast(room) {
  const views = new Map();
  for (const s of roomSockets(room.code)) {
    const pid = s.data.pid;
    if (!views.has(pid)) views.set(pid, room.viewFor(pid));
    s.emit('state', views.get(pid));
  }
}
function getRoom(code) { return rooms.get(String(code || '').toUpperCase()); }

io.use((socket, next) => {
  const ip = ipOf(socket.handshake.headers, socket.handshake.address); socket.data.ip = ip;
  if ((conns.get(ip) || 0) >= LIMITS.connPerIp) return next(new Error('Too many connections from your network'));
  next();
});

io.on('connection', (socket) => {
  const reply = (cb, v) => { if (typeof cb === 'function') cb(v); };
  const ip = socket.data.ip; conns.set(ip, (conns.get(ip) || 0) + 1);
  // token bucket per connection: steady flooding gets a warning, then the connection is closed
  let tokens = LIMITS.eventsBurst, last = Date.now(), strikes = 0;
  socket.use(([ev, ...args], next) => {
    const now = Date.now(); tokens = Math.min(LIMITS.eventsBurst, tokens + (now - last) / 1000 * LIMITS.eventsPerSec); last = now;
    if (tokens >= 1) { tokens--; return next(); }
    const cb = args[args.length - 1]; if (typeof cb === 'function') cb({ ok: false, error: 'Slow down a little' });
    if (++strikes > 200) socket.disconnect(true);
  });
  // a connection sits at one table at a time: leaving one for another frees the old seat
  const leaveCurrent = () => {
    const old = getRoom(socket.data.room); if (!old) return;
    socket.leave(old.code);
    if (![...roomSockets(old.code)].some((s) => s !== socket && s.data.pid === socket.data.pid)) old.disconnect(socket.data.pid);
    socket.data.room = null; socket.data.pid = null; scheduleCleanup(old);
  };

  socket.on('create', ({ name, token } = {}, cb) => {
    if (overLimit('create', ip, LIMITS.createPerMin)) return reply(cb, { ok: false, error: 'You’re making tables too quickly. Wait a minute.' });
    if (rooms.size >= LIMITS.roomsTotal) return reply(cb, { ok: false, error: 'The server is full right now. Try again soon.' });
    leaveCurrent();
    if (roomsOf(ip) >= LIMITS.roomsPerIp) return reply(cb, { ok: false, error: 'Your network already has several tables open. Close one first.' });
    const code = makeCode();
    roomOwner.set(code, ip);
    // Coalesce: one action can change the room several times in a tick; send one update.
    const room = new Room(code, { onChange: (r) => { if (r._bq) return; r._bq = true; setImmediate(() => { r._bq = false; broadcast(r); }); } });
    rooms.set(code, room);
    joinRoom(socket, room, name, token, cb);
  });
  socket.on('join', ({ code, name, token } = {}, cb) => {
    if (overLimit('join', ip, LIMITS.joinPerMin)) return reply(cb, { ok: false, error: 'Too many tries. Wait a minute.' });
    const room = getRoom(code);
    if (room && socket.data.room && socket.data.room !== room.code) leaveCurrent();
    if (!room) return reply(cb, { ok: false, error: 'Room not found' });
    joinRoom(socket, room, name, token, cb);
  });
  function joinRoom(socket, room, name, token, cb) {
    const m = room.join(cleanName(name) || 'Noble', typeof token === 'string' ? token.slice(0, 64) : undefined);
    if (!m) return reply(cb, { ok: false, error: 'This table is full, even for spectators.' });
    socket.data.room = room.code; socket.data.pid = m.id;
    socket.join(room.code);
    reply(cb, { ok: true, code: room.code, pid: m.id, token: m.token, spectating: !!m.spectator });
    socket.emit('state', room.viewFor(m.id));
  }
  const withRoom = (fn) => (payload, cb) => {
    const room = getRoom(socket.data.room);
    if (!room) return reply(cb, { ok: false, error: 'No room' });
    try { reply(cb, fn(room, payload || {}) || { ok: true }); }
    catch (e) { console.error(e); reply(cb, { ok: false, error: 'Server error' }); }
  };
  const hostOnly = (fn) => withRoom((room, p) => (room.hostId !== socket.data.pid ? { ok: false, error: 'Host only' } : fn(room, p)));
  socket.on('addBot', hostOnly((room) => { room.addBot(); }));
  socket.on('kick', hostOnly((room, p) => { room.remove(p.id); }));
  socket.on('setting', hostOnly((room, p) => { room.setSetting(p.key, p.value); }));
  socket.on('start', hostOnly((room) => room.start()));
  socket.on('rematch', hostOnly((room) => { room.restart(); }));
  socket.on('endGame', hostOnly((room) => room.endGame()));
  socket.on('act', withRoom((room, a) => (socket.data.pid ? room.act(socket.data.pid, a) : { ok: false, error: 'Watching only' })));
  // step out of the game to watch; a bot takes the seat until the next game
  socket.on('watch', withRoom((room) => {
    const old = socket.data.pid; const s = room.watch(old); if (!s) return { ok: false, error: 'You can’t watch from here' };
    for (const x of roomSockets(room.code)) if (x.data.pid === old) x.data.pid = s.id;
    return { ok: true, pid: s.id, token: s.token };
  }));
  socket.on('seatNext', withRoom((room, p) => { room.setSeatNext(socket.data.pid, !!p.on); }));
  socket.on('leave', withRoom((room) => { room.disconnect(socket.data.pid, { left: true }); socket.leave(room.code); socket.data.room = null; scheduleCleanup(room); }));

  socket.on('disconnect', () => {
    const n = (conns.get(ip) || 1) - 1; if (n > 0) conns.set(ip, n); else conns.delete(ip);
    const room = getRoom(socket.data.room); if (!room) return;
    const pid = socket.data.pid;
    // only mark disconnected if no other socket holds this player
    for (const s of roomSockets(room.code)) if (s !== socket && s.data.pid === pid) return;
    room.disconnect(pid);
    scheduleCleanup(room);
  });
});
// Tables nobody is sitting at are closed: lobbies after 2 minutes, games after 10.
function scheduleCleanup(room) {
  if (room.members.some((m) => !m.bot && m.connected) || room.spectators.some((s) => s.connected)) return;
  clearTimeout(room._gc);
  room._gc = setTimeout(() => {
    if (room.members.some((m) => !m.bot && m.connected) || room.spectators.some((s) => s.connected)) return;
    room.stopTimers(); rooms.delete(room.code); roomOwner.delete(room.code);
  }, (room.game ? 10 : 2) * 60 * 1000);
  if (room._gc.unref) room._gc.unref();
}

// Never let one bad message take the whole table down.
process.on('uncaughtException', (e) => console.error('[error]', e && e.stack || e));
process.on('unhandledRejection', (e) => console.error('[error]', e && e.stack || e));

let port = PORT, tries = 0;
server.on('error', (e) => {
  if (e.code === 'EADDRINUSE' && tries < 10) { console.log(`  Port ${port} is busy, trying ${port + 1}…`); tries++; port++; setTimeout(() => server.listen(port), 200); return; }
  console.error(e.code === 'EACCES' ? `  No permission to use port ${port}. Try: set PORT=3000` : e); process.exit(1);
});
const [major] = process.versions.node.split('.').map(Number);
if (major < 18) console.log(`\n  ⚠  Node ${process.versions.node} is old. Install Node 18 or newer from nodejs.org if anything misbehaves.`);
server.listen(port, () => {
  const PORT = port;
  console.log('\n  👑  One King One Crown is running\n');
  if (PUBLIC_URL) { console.log(`  Online at:  ${PUBLIC_URL}\n`); return; }
  console.log(`  On this laptop:   http://localhost:${PORT}`);
  for (const ip of lanAddresses()) console.log(`  On your phones:   http://${ip}:${PORT}   (same Wi-Fi)`);
  console.log('\n  Press Ctrl+C to stop.\n');
});
