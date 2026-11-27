// Spectators: they watch the table but never see a hand, and they're seated in the next game.
const { Room } = require('../shared/room.js');
let pass = 0, fail = 0; const t = (n, f) => { try { f(); pass++; } catch (e) { fail++; console.log('FAIL', n, e.message); } };
const ok = (c, m) => { if (!c) throw new Error(m || 'not ok'); };
const mk = () => { const r = new Room('ABCD', { botDelay: [1e9, 1e9] }); const a = r.join('Ann', 'ta'), b = r.join('Ben', 'tb'); r.addBot(); r.addBot(); r.start(); return { r, a, b }; };
t('joining mid-game makes you a spectator', () => { const { r } = mk(); const s = r.join('Cat', 'tc'); ok(s && s.spectator); ok(r.viewFor(s.id).lobby.spectating); ok(r.viewFor('x') && true); });
t('a spectator never receives a hand, a crown hand, offers or private prompt data', () => {
  const { r } = mk(); const s = r.join('Cat', 'tc'); const v = r.viewFor(s.id).game;
  ok(v.hand.length === 0 && v.kingHand.length === 0, 'hand leaked'); ok(v.offers.length === 0);
  ok(v.players.every((p) => p.knights.every((k) => k.hidden)), 'knight leaked');
  const json = JSON.stringify(v); for (const p of r.game.players) for (const c of p.hand) ok(!json.includes(c.uid), 'card uid leaked ' + c.uid);
  if (v.prompt) ok(!v.prompt.cards && !v.prompt.options || v.prompt.kind === 'vote' || v.prompt.kind === 'reaction', 'prompt data leaked');
});
t('spectators cannot act', () => { const { r } = mk(); const s = r.join('Cat', 'tc'); ok(!r.act(s.id, { type: 'answer', promptId: r.game.prompt.id, value: 'flip' }).ok); });
t('a player can switch to watching; a bot takes the seat and the game carries on', () => {
  const { r, b } = mk(); const s = r.watch(b.id); ok(s && s.spectator); const m = r.members.find((x) => x.id === b.id);
  ok(m.bot && m.standIn && r.game.P(b.id).bot, 'seat not botted'); ok(!r.game.over, 'game ended'); ok(r.viewFor(s.id).game.hand.length === 0, 'old hand visible');
  ok(r.join('Ben', 'tb').id === s.id, 'rejoining with the same link returns the spectator');
});
t('spectators who want a seat are seated in the next game; stand-in bots step aside', () => {
  const { r, b } = mk(); const s = r.watch(b.id); const c = r.join('Cat', 'tc'); r.game.endEarly('host-ended'); r.restart();
  const names = r.members.map((m) => m.name); ok(names.includes('Ben') && names.includes('Cat'), names.join()); ok(!r.members.some((m) => m.standIn)); ok(r.spectators.length === 0);
});
t('"just watching" spectators stay spectators', () => { const { r } = mk(); const c = r.join('Cat', 'tc'); r.setSeatNext(c.id, false); r.game.endEarly('x'); r.restart(); ok(!r.members.some((m) => m.name === 'Cat')); ok(r.spectators.length === 1); });
t('a full table seats spectators by replacing bots, never people', () => {
  const r = new Room('Q', { botDelay: [1e9, 1e9] }); r.join('A', 'a'); r.join('B', 'b'); for (let i = 0; i < 6; i++) r.addBot(); r.start(); r.join('C', 'c'); r.game.endEarly('x'); r.restart();
  ok(r.members.length === 8 && r.members.some((m) => m.name === 'C') && r.members.filter((m) => !m.bot).length === 3);
});
t('the host switching to watch hands host to another player', () => { const { r, a } = mk(); r.watch(a.id); ok(r.hostId !== a.id && r.members.some((m) => m.id === r.hostId && !m.bot)); });
console.log(pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
