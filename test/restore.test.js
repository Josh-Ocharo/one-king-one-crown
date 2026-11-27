// Restoring after a server restart: snapshot games at random moments, rebuild them by replaying the
// journal, and check the rebuilt game is identical in every detail. Some rebuilt games then carry on
// in place of the original and must still finish normally.
const { Room } = require('../shared/room.js');

const strip = (o) => JSON.parse(JSON.stringify(o, (k, v) => (k === 'deadline' || k === 't' || k === 'connected' || k === 'gen' || k === 'saved' ? undefined : v)));
function state(g) {
  return strip({
    players: g.players, kingId: g.kingId, round: g.round, dir: g.dir, phase: g.phase, turnId: g.turnId, playsLeft: g.playsLeft, turnNo: g.turnNo,
    statuses: g.statuses, offers: g.offers, nobleDeck: g.nobleDeck, kingDeck: g.kingDeck, nobleDiscard: g.nobleDiscard, kingDiscard: g.kingDiscard,
    lastCard: g.lastCard, winner: g.winner, over: g.over, endReason: g.endReason, stats: g.stats, awards: g.awards, standings: g.standings,
    log: g.log, events: g.events, seq: g.seq, promptSeq: g.promptSeq, stackDepth: g.stack.length,
    prompt: g.prompt && { id: g.prompt.id, kind: g.prompt.kind, waiting: g.prompt.waiting, answers: g.prompt.answers, options: g.prompt.options, cards: g.prompt.cards, title: g.prompt.title },
  });
}
// the views players actually see must match too (this is what the phones render)
const views = (r) => strip(r.members.map((m) => r.game.view(m.id)));

let checks = 0, finished = 0; const issues = []; const live = [];
const onChange = (room) => { if (room.game && room.game.over && !room._counted) { room._counted = true; finished++; } };
function mk(i) {
  const r = new Room('T' + i, { timeScale: 0.02, botDelay: [4, 20], onChange });
  r.settings.negotiationSecs = 30;
  const humans = i % 3; const hs = [];
  for (let h = 0; h < humans; h++) hs.push(r.join('Human' + h));
  for (let b = 0; b < 4 + (i % 5) - Math.min(humans, 2) + (humans ? 1 : 0); b++) r.addBot();
  while (r.members.length < 4) r.addBot();
  if (!r.start().ok) issues.push('start failed ' + r.code);
  // the first human stays "connected" but never answers (timeouts and bot offers end up in the journal);
  // the second drops and is auto-played; a third player steps out to watch mid-game (a bot takes the seat)
  if (hs[1]) { hs[1].connected = false; r.game.P(hs[1].id).connected = false; }
  if (i % 4 === 0 && hs[0]) setTimeout(() => { if (!r.game.over) r.watch(hs[0].id); }, 120 + i * 7);
  live.push(r); return r;
}
for (let i = 0; i < 36; i++) mk(i);

function check(r, swap) {
  const snap = JSON.parse(JSON.stringify(r.snapshot())); // as if it went over the network and back
  const back = Room.restore(snap, { timeScale: 0.02, botDelay: [4, 20], onChange });
  checks++;
  if (!back) { issues.push(`${r.code}: restore refused (round ${r.game.round}, ${r.game.journal.length} steps)`); return; }
  const a = JSON.stringify(state(r.game)), b = JSON.stringify(state(back.game));
  if (a !== b) { let i = 0; while (a[i] === b[i]) i++; issues.push(`${r.code}: state differs near …${a.slice(Math.max(0, i - 60), i + 40)}… vs …${b.slice(Math.max(0, i - 60), i + 40)}…`); return; }
  if (JSON.stringify(views(r)) !== JSON.stringify(views(back))) { issues.push(`${r.code}: player views differ`); return; }
  if (JSON.stringify(strip(r.lobbyView(r.hostId))) !== JSON.stringify(strip(back.lobbyView(r.hostId)))) issues.push(`${r.code}: lobby differs`);
  if (swap) { // the old server "dies"; the rebuilt table carries on
    r.stopTimers(); r._dead = true;
    const k = live.indexOf(r); live[k] = back; back._swapped = true; back.changed();
  }
}
// a tampered or diverging journal must be refused, not half-restored
setTimeout(() => {
  const r = live[3]; const snap = JSON.parse(JSON.stringify(r.snapshot()));
  const acts = snap.game.journal.filter((e) => e.m === 'act');
  if (acts.length) { const e = acts[Math.floor(acts.length / 2)]; e.a = { type: 'answer', promptId: -1, value: 'nonsense' }; }
  snap.game.digest = 'x' + snap.game.digest;
  if (Room.restore(snap, {})) issues.push('a tampered snapshot was accepted');
  checks++;
}, 900);

const t0 = Date.now(); let swaps = 0;
const iv = setInterval(() => {
  for (const r of live) if (r.game && !r.game.over && Math.random() < 0.5) check(r, !r._swapped && Math.random() < 0.15 && ++swaps);
  const done = live.every((r) => r.game.over);
  if (done || Date.now() - t0 > 170000) {
    clearInterval(iv);
    for (const r of live) if (r.game.over) check(r, false); // finished games restore too
    const stuck = live.filter((r) => !r.game.over).map((r) => `${r.code} round ${r.game.round} ${r.game.prompt && r.game.prompt.kind}`);
    const swapped = live.filter((r) => r._swapped).length;
    console.log(JSON.stringify({ games: live.length, finished: live.filter((r) => r.game.over).length, restoredAndCarriedOn: swapped, checks, stuck, issues: issues.slice(0, 8), issueCount: issues.length }));
    live.forEach((r) => r.stopTimers());
    process.exit(issues.length || stuck.length ? 1 : 0);
  }
}, 140);
