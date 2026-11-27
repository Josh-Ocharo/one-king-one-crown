// Thousands of full games with random bot play. Checks invariants every step.
const { Game, botAnswer, botSpontaneous, CARDS } = require('../shared/engine.js');
const N = +process.argv[2] || 3000;
const stats = { awards: {}, sample: null, games: 0, errors: 0, stalls: 0, betrayals: 0, kingChanges: 0, plays: {}, winnersRichest: 0, steps: 0, byPlayers: {} };
const problems = [];
const origErr = console.error; console.error = (...a) => { stats.errors++; if (problems.length < 10) problems.push(a.map(String).join(' ').slice(0, 300)); };
for (let gi = 0; gi < N; gi++) {
  const n = 4 + (gi % 5);
  const g = new Game(Array.from({ length: n }, (_, i) => ({ id: 'p' + i, name: 'P' + i, bot: true })), { negotiationSecs: 1 });
  g.start(); let guard = 0; let lastKing = null;
  while (!g.over && guard++ < 6000) {
    const p = g.prompt; if (!p) { problems.push('no prompt mid-game'); break; }
    if (p.interruptible && Math.random() < 0.25) { const b = 'p' + Math.floor(Math.random() * n); const a = botSpontaneous(g, b); if (a) { if (g.act(b, a).ok) stats.betrayals++; continue; } }
    if (Math.random() < 0.15 && g.round >= 1) { // out-of-turn actions humans can do
      const s = g.statuses.find((s) => s.type === 'badBlood' || s.type === 'indebted');
      if (s) { const who = s.type === 'badBlood' ? s.a : g.players.find((q) => q.id !== s.debtor).id; g.act(who, { type: s.type === 'badBlood' ? 'endBadBlood' : 'freeDebt', id: s.id }); }
      if (p.kind === 'negotiation') { const holder = g.players.find((q) => q.hand.some((c) => c.key === 'royalBomb')); if (holder) g.act(holder.id, { type: 'bomb', target: g.otherNobles(holder.id)[0], mode: Math.random() < .5 ? 'discard' : undefined }); }
    }
    if (p.kind === 'negotiation') { g.timeout(p.id); continue; }
    const pid = p.waiting.find((x) => !(x in p.answers)); if (!pid) { g.timeout(p.id); continue; }
    if (Math.random() < 0.04) { g.timeout(p.id); continue; }
    const r = g.act(pid, { type: 'answer', promptId: p.id, value: botAnswer(g, pid, p) });
    if (!r.ok) { if (p.kind !== 'turn') { stats.errors++; problems.push(`rejected ${p.kind} ${r.error} "${p.title}"`); } g.act(pid, { type: 'answer', promptId: p.id, value: { action: 'end' } }); }
    stats.steps++;
    if (g.kingId !== lastKing) { if (lastKing) stats.kingChanges++; lastKing = g.kingId; }
    for (const q of g.players) if (!(q.gold >= 0 && q.gold <= 2000 && q.gold % 50 === 0)) { stats.errors++; problems.push('bad gold ' + q.gold); }
    if (g.kingId && g.P(g.kingId).knights.length) { stats.errors++; problems.push('King has knights'); }
  }
  if (!g.over) { stats.stalls++; problems.push(`stalled n=${n} round ${g.round} ${g.prompt && g.prompt.kind}`); continue; }
  stats.games++; stats.byPlayers[n] = (stats.byPlayers[n] || 0) + 1;
  const total = g.nobleDeck.length + g.nobleDiscard.length + g.players.reduce((a, q) => a + q.hand.length + q.knights.filter((k) => CARDS[k.card.key].deck === 'noble').length, 0) + g.statuses.filter((s) => s.card).length;
  const ktotal = g.kingDeck.length + g.kingDiscard.length + g.players.reduce((a, q) => a + q.kingHand.length + q.knights.filter((k) => CARDS[k.card.key].deck === 'king').length, 0);
  if (total !== 74 || ktotal !== 25) { stats.errors++; problems.push(`card count noble=${total} king=${ktotal}`); }
  for (const l of g.log) { const m = l.text.match(/ plays (.+)\.$/); if (m) stats.plays[m[1]] = (stats.plays[m[1]] || 0) + 1; }
  // awards: the winner always gets one, nobody gets two (besides the winner's own), every line is filled in
  const aw = g.view('p0').awards || [];
  if (!aw.length || aw[0].key !== 'lastKing' || aw[0].pid !== g.winner) { stats.errors++; problems.push('awards: no Last King'); }
  const others = aw.slice(1).map((a) => a.pid).filter((id) => id !== g.winner);
  if (new Set(others).size !== others.length) { stats.errors++; problems.push('awards: someone got two'); }
  for (const a of aw) { if (!a.line || /undefined|NaN/.test(a.line)) { stats.errors++; problems.push('awards: bad line ' + a.line); } stats.awards[a.key] = (stats.awards[a.key] || 0) + 1; }
  if (gi === 7) stats.sample = aw.map((a) => `${a.title}: ${g.name(a.pid)} - ${a.line}`);
  if (g.P(g.winner).gold >= Math.max(...g.players.map((q) => q.gold))) stats.winnersRichest++; // ties count: equal gold can't take the crown
}
console.error = origErr;
console.log(JSON.stringify({ awards: stats.awards, sample: stats.sample, games: stats.games, stalls: stats.stalls, errors: stats.errors, steps: stats.steps, betrayals: stats.betrayals, kingChanges: stats.kingChanges, byPlayers: stats.byPlayers, distinctCardsPlayed: Object.keys(stats.plays).length, kingAlsoRichest: (stats.winnersRichest / stats.games * 100).toFixed(0) + '%' }));
if (problems.length) console.log([...new Set(problems)].slice(0, 15).join('\n'));
