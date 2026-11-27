// Usage: node tools/card-values.js 6000  → prints [card, average effect, times played]; paste the results into CARD_VALUE in shared/engine.js
// How much does playing each card help, on average? Position = my gold minus the richest other player's gold
// (the richest takes the crown). Measured from just before the play until the next turn starts.
const { Game, botAnswer, botSpontaneous, CARDS } = require('../shared/engine.js');
const N = +process.argv[2] || 6000;
const acc = {}; const add = (k, v) => { const a = acc[k] || (acc[k] = { n: 0, s: 0 }); a.n++; a.s += v; };
const pos = (g, id) => g.P(id).gold - Math.max(...g.players.filter((q) => q.id !== id).map((q) => q.gold));
for (let gi = 0; gi < N; gi++) {
  const n = 4 + (gi % 5);
  const g = new Game(Array.from({ length: n }, (_, i) => ({ id: 'p' + i, name: 'P' + i, bot: true })), { negotiationSecs: 1 });
  g.start(); let guard = 0; let open = null;
  while (!g.over && guard++ < 6000) {
    const p = g.prompt; if (!p) break;
    if (open && p.kind === 'turn' && p.id !== open.pid0) { add(open.key, pos(g, open.who) - open.before); open = null; }
    if (p.interruptible && Math.random() < 0.25) { const b = 'p' + Math.floor(Math.random() * n); const a = botSpontaneous(g, b); if (a) { const c = g.P(b).hand.find((x) => x.uid === a.uid); const before = pos(g, b); if (g.act(b, a).ok && c) { /* betrayals measured once settled */ open = open || { key: 'betray:' + c.key, who: b, before, pid0: p.id }; } continue; } }
    if (p.kind === 'negotiation') { g.timeout(p.id); continue; }
    const pid = p.waiting.find((x) => !(x in p.answers)); if (!pid) { g.timeout(p.id); continue; }
    const ans = botAnswer(g, pid, p);
    if (p.kind === 'turn' && ans && (ans.action === 'play' || ans.action === 'knight')) {
      if (open) { add(open.key, pos(g, open.who) - open.before); open = null; }
      const hand = pid === g.kingId ? g.P(pid).kingHand : g.P(pid).hand; const c = hand.find((x) => x.uid === ans.uid);
      if (c) open = { key: (ans.action === 'knight' ? 'knight:' : '') + c.key + (ans.option ? ':' + ans.option : ''), who: pid, before: pos(g, pid), pid0: -1 };
    }
    const r = g.act(pid, { type: 'answer', promptId: p.id, value: ans });
    if (!r.ok) g.act(pid, { type: 'answer', promptId: p.id, value: { action: 'end' } });
    if (open && open.pid0 === -1) open.pid0 = g.prompt && g.prompt.id;
  }
}
const out = Object.entries(acc).filter(([, a]) => a.n >= 30).map(([k, a]) => [k, Math.round(a.s / a.n), a.n]).sort((x, y) => y[1] - x[1]);
console.log(JSON.stringify(out));
