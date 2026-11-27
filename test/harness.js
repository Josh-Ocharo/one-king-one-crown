// Test harness: drives single card effects / flows with scripted answers and forced dice.
const path = require('path');
const OKOC = require(path.join(__dirname, '../shared/engine.js'));
const { Game, CARDS } = OKOC;
const realRandom = Math.random;
let uid = 0;
function card(key) { return { uid: 't' + (++uid), key }; }

// players: array of gold values; p0 is King unless kingId given
function table(golds, { king = 'p0', round = 2 } = {}) {
  const g = new Game(golds.map((_, i) => ({ id: 'p' + i, name: 'P' + i })), { negotiationSecs: 1 });
  g.players.forEach((p, i) => { p.gold = golds[i]; p.hand = []; p.kingHand = []; });
  g.kingId = king; g.round = round; g.dir = 1; g.phase = 'turns'; g.turnId = null;
  return g;
}
// answers: function(prompt, pid) -> value | undefined. dice: array of forced values consumed in order.
function drive(g, gen, { answer = () => undefined, dice = [], interrupt = false, maxSteps = 500 } = {}) {
  const log = [];
  g.stack = [{ gen }];
  g._advance(undefined);
  let steps = 0;
  while (g.prompt && steps++ < maxSteps) {
    const p = g.prompt;
    log.push(p.kind + ':' + (p.title || ''));
    const pending = p.waiting.filter((x) => !(x in p.answers));
    if (!pending.length) { g._resolvePrompt(); continue; }
    const pid = pending[0];
    let v;
    if (p.kind === 'roll') {
      const d = dice.length ? dice.shift() : 3;
      // the game rolls with its own seeded generator: load the die for this one roll
      const own = g._rng; Math.random = g._rng = () => (d - 1) / 6 + 0.001;
      const r = g.act(pid, { type: 'answer', promptId: p.id, value: 'roll' });
      Math.random = realRandom; g._rng = own;
      if (!r.ok) throw new Error('roll rejected: ' + r.error);
      continue;
    }
    v = answer(p, pid);
    if (v === undefined) v = g.defaultAnswer(pid, p);
    if (p.kind === 'support' && v === undefined) v = 'decline';
    const r = g.act(pid, { type: 'answer', promptId: p.id, value: v });
    if (!r.ok) throw new Error(`answer rejected (${p.kind} "${p.title}" by ${pid} = ${JSON.stringify(v)}): ${r.error}`);
  }
  if (steps >= maxSteps) throw new Error('did not finish');
  return log;
}
function play(g, pid, key, opts = {}) {
  const c = card(key);
  return drive(g, g.resolveCard(pid, c, opts.option), opts);
}
// gold by player id (p0, p1, ...) — seats can change when the crown changes hands
const golds = (g) => g.players.slice().sort((a, b) => +a.id.slice(1) - +b.id.slice(1)).map((p) => p.gold);
let pass = 0, fail = 0; const failures = [];
function test(name, fn) {
  try { fn(); pass++; }
  catch (e) { fail++; failures.push(name + ' — ' + e.message); }
}
function eq(actual, expected, what = '') {
  const a = JSON.stringify(actual), b = JSON.stringify(expected);
  if (a !== b) throw new Error(`${what} expected ${b}, got ${a}`);
}
function ok(cond, what) { if (!cond) throw new Error(what); }
function report() {
  console.log(`\n${pass} passed, ${fail} failed`);
  for (const f of failures) console.log('  ✗ ' + f);
  return fail;
}
module.exports = { OKOC, Game, CARDS, table, drive, play, card, golds, test, eq, ok, report };
