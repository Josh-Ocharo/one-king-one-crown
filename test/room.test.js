// Room-level: real timers, bot scheduling, disconnected humans auto-playing, End game, leaving.
const { Room } = require('../shared/room.js');
const rooms = []; let done = 0; const issues = [];
function mk(i, humans, bots) {
  const r = new Room('R' + i, { timeScale: 0.02, botDelay: [5, 25], onChange: (room) => { if (room.game && room.game.over && !room._counted) { room._counted = true; done++; } } });
  r.settings.negotiationSecs = 30;
  const hs = []; for (let h = 0; h < humans; h++) hs.push(r.join('Human' + h));
  for (let b = 0; b < bots; b++) r.addBot();
  const s = r.start(); if (!s.ok) issues.push('start ' + s.error);
  // humans disconnect -> engine auto-plays them after a short delay
  for (const h of hs) r.game.P(h.id).connected = false, h.connected = false;
  rooms.push(r); return r;
}
for (let i = 0; i < 25; i++) mk(i, i % 3, 4 + (i % 5) - (i % 3));
// End game by host mid-way, and a leave that drops below 4
const eg = mk(100, 1, 4); setTimeout(() => { const r = eg.endGame('host-ended'); if (!r.ok) issues.push('endGame ' + r.error); if (eg.game.endReason !== 'host-ended') issues.push('endReason'); }, 300);
const lv = new Room('LV', { timeScale: 0.02, botDelay: [5, 25], onChange: () => {} }); const a = lv.join('A'), b = lv.join('B'), c = lv.join('C'), d = lv.join('D'); lv.start();
Room.GRACE_MS = 1500;
setTimeout(() => {
  lv.disconnect(c.id); if (lv.game.over) issues.push('a dropped connection ended the game immediately');
  lv.join('C', c.token); if (lv.game.over) issues.push('rejoin broke');
  lv.disconnect(d.id); // drop and never come back
  setTimeout(() => { if (!lv.game.over || lv.game.endReason !== 'not-enough-players') issues.push('grace expiry did not end game'); }, 2500);
}, 200);
const lv2 = new Room('LV2', { timeScale: 0.02, botDelay: [5, 25], onChange: () => {} }); const x = [lv2.join('A'), lv2.join('B'), lv2.join('C'), lv2.join('D')]; lv2.start();
setTimeout(() => { lv2.disconnect(x[3].id, { left: true }); if (!lv2.game.over) issues.push('explicit leave did not end a 4-player game'); }, 200);
const t0 = Date.now();
const iv = setInterval(() => {
  if ((rooms.filter((r) => r !== eg).every((r) => r.game.over) && Date.now() - t0 > 5000) || Date.now() - t0 > 150000) {
    clearInterval(iv);
    const stuck = rooms.filter((r) => !r.game.over && r !== eg).map((r) => `${r.code} round ${r.game.round} ${r.game.prompt && r.game.prompt.kind}`);
    console.log(JSON.stringify({ finished: done, of: 25, secs: ((Date.now() - t0) / 1000).toFixed(1), stuck, issues }));
    rooms.forEach((r) => r.stopTimers()); lv.stopTimers(); lv2.stopTimers(); process.exit(0);
  }
}, 250);
