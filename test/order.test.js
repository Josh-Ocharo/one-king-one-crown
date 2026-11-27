// Checks the turn order every round matches the official round tracker:
// round 1 clockwise, round 2 anticlockwise, round 3 clockwise, round 4 anticlockwise,
// always starting from the King's seat, one turn per seat. When the crown changes hands the two players
// swap seats (published rules), so turns are counted by seat.
const { Game, botAnswer } = require('../shared/engine.js');
let games = 0, rounds = 0, bad = [];
for (let gi = 0; gi < 2000; gi++) {
  const n = 4 + (gi % 5);
  const g = new Game(Array.from({ length: n }, (_, i) => ({ id: 'p' + i, name: 'P' + i, bot: true })), { negotiationSecs: 1 });
  const orig = g.takeTurn.bind(g); const seen = {};
  g.takeTurn = function* (pid) { (seen[g.round] = seen[g.round] || { kingSeat: g.P(g.kingId).seat, dir: g.dir, seats: [] }).seats.push(g.P(pid).seat); yield* orig(pid); };
  g.start(); let k = 0;
  while (!g.over && k++ < 8000) {
    const p = g.prompt;
    if (p.kind === 'negotiation') { g.timeout(p.id); continue; }
    const pid = p.waiting.find((x) => !(x in p.answers)); if (!pid) { g.timeout(p.id); continue; }
    const r = g.act(pid, { type: 'answer', promptId: p.id, value: botAnswer(g, pid, p) });
    if (!r.ok) g.act(pid, { type: 'answer', promptId: p.id, value: { action: 'end' } });
  }
  games++;
  for (const r of [1, 2, 3, 4]) {
    const s = seen[r]; if (!s) { bad.push(`game ${gi} round ${r} had no turns`); continue; }
    rounds++;
    const wantDir = r % 2 ? 1 : -1;
    if (s.dir !== wantDir) bad.push(`game ${gi} round ${r} dir ${s.dir}`);
    const want = Array.from({ length: n }, (_, i) => ((s.kingSeat + wantDir * i) % n + n) % n);
    if (want.join() !== s.seats.join()) bad.push(`game ${gi} round ${r}: seats ${s.seats} want ${want}`);
  }
}
console.log(JSON.stringify({ games, rounds, problems: bad.length, sample: bad.slice(0, 5) }));
process.exit(bad.length ? 1 : 0);
