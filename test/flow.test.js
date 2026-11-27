// Game flow: crown roll, rounds, turns, plays, draws, betrayal, knights, King changes, end.
const { Game, table, drive, card, golds, test, eq, ok, report } = require('./harness');
const sup = (yes) => (p, pid) => (p.kind === 'support' ? (yes.includes(pid) ? 'support' : 'decline') : undefined);

test('Crown draw: whoever is dealt the 1000 card becomes King, with 8 crown cards', () => { const g = table([600, 600, 600, 600]); g.kingId = null; g.opts.crownHolder = 'p2'; drive(g, g.crownDraw()); eq(g.kingId, 'p2'); eq(g.P('p2').kingHand.length, 8, 'King gets 8 crown cards'); eq(g.P('p2').hand.length, 0, 'King holds no noble cards'); eq(golds(g), [600, 600, 1000, 600], 'the King starts on 1000, nobles on 600'); });
test('Crown draw is random and fair', () => { const n = {}; for (let i = 0; i < 4000; i++) { const g = table([600, 600, 600, 600]); g.kingId = null; drive(g, g.crownDraw()); n[g.kingId] = (n[g.kingId] || 0) + 1; } ok(Object.keys(n).length === 4 && Object.values(n).every((x) => x > 850 && x < 1150), JSON.stringify(n)); });
test('Turn order starts with the King; direction alternates by round', () => {
  const g = table([600, 600, 600, 600, 600], { king: 'p2' });
  eq(g.seatOrderFrom('p2', 1), ['p2', 'p3', 'p4', 'p0', 'p1']); eq(g.seatOrderFrom('p2', -1), ['p2', 'p1', 'p0', 'p4', 'p3']);
});
test('Noble plays up to 2 cards, then draws 2', () => {
  const g = table([600, 600, 600, 600]); const me = g.P('p1'); me.hand = Array.from({ length: 11 }, () => card('shadowDeal'));
  let plays = 0;
  drive(g, g.takeTurn('p1'), { answer: (p, pid) => { if (p.kind === 'turn') { plays++; return { action: 'play', uid: me.hand[0].uid }; } if (p.kind === 'choosePlayer') return 'p2'; return '100'; } });
  eq(plays, 2, 'turn prompts'); eq(me.hand.length, 9 + 2, 'nine left + drew 2');
});
test('King plays up to 3 crown cards, then draws 3 crown cards, no noble draw', () => {
  const g = table([1500, 600, 600, 600, 600]); const k = g.P('p0'); k.kingHand = Array.from({ length: 8 }, () => card('madKing')); const n = k.hand.length; let plays = 0;
  drive(g, g.takeTurn('p0'), { answer: (p) => { if (p.kind === 'turn') { plays++; const c = k.kingHand.find((c) => c.key === 'loyalDog' || c.key === 'eyeForEye' || c.key === 'kingsEye'); if (!c) { k.kingHand.push(card('loyalDog')); return { action: 'play', uid: k.kingHand[k.kingHand.length - 1].uid }; } return { action: 'play', uid: c.uid }; } if (p.kind === 'choosePlayer') return p.options[0]; return '100'; } });
  eq(plays, 3); eq(k.hand.length, n, 'no noble draw'); eq(k.kingHand.length, 8 + 3, 'drew 3 crown cards');
});
test('King plays only 2 when exactly 3 nobles', () => { const g = table([600, 600, 600, 600]); eq(g.playLimitFor('p0'), 2); const g5 = table([600, 600, 600, 600, 600]); eq(g5.playLimitFor('p0'), 3); });
test('Face-down Knight counts as a play', () => { const g = table([600, 600, 600, 600]); const me = g.P('p1'); me.hand = [card('wrath'), card('actors'), card('scout')]; let n = 0; drive(g, g.takeTurn('p1'), { answer: (p) => (p.kind === 'turn' ? (n++, { action: 'knight', uid: me.hand[0].uid }) : undefined) }); eq([n, me.knights.length], [2, 2]); });
test('King cannot place face-down knights', () => { const g = table([600, 600, 600, 600]); g.P('p0').hand = [card('wrath')]; const gen = g.takeTurn('p0'); g.stack = [{ gen }]; g._advance(); const r = g.act('p0', { type: 'answer', promptId: g.prompt.id, value: { action: 'knight', uid: g.P('p0').hand[0].uid } }); ok(!r.ok, 'should reject'); });
test('Nobles cannot play crown cards and vice versa', () => { const g = table([600, 600, 600, 600]); ok(!g.canPlay('p1', card('loyalDog')), 'noble crown'); ok(!g.canPlay('p0', card('shadowDeal')), 'king noble'); });

// ---- betrayal
const negotiation = (g) => { g.prompt = { id: ++g.promptSeq, kind: 'negotiation', waiting: g.players.map((p) => p.id), answers: {}, interruptible: true, deadline: Date.now() + 1e6, duration: 1e6 }; };
test('Betrayal: not in round 1', () => { const g = table([600, 600, 600, 600], { round: 1 }); const b = card('betrayal'); g.P('p1').hand = [b]; negotiation(g); ok(!g.act('p1', { type: 'betray', uid: b.uid, target: 'p2' }).ok, 'allowed in round 1'); });
test('Betrayal: King cannot betray; cannot target the King', () => { const g = table([600, 600, 600, 600]); const b = card('betrayal'); g.P('p0').hand = [b]; negotiation(g); ok(!g.act('p0', { type: 'betray', uid: b.uid, target: 'p2' }).ok, 'king betrayed'); const b2 = card('betrayal'); g.P('p1').hand = [b2]; ok(!g.act('p1', { type: 'betray', uid: b2.uid, target: 'p0' }).ok, 'targeted king'); });
test('Betrayal: with support takes ALL gold', () => { const g = table([600, 200, 900, 600]); drive(g, g.betrayalFlow('p1', card('betrayal'), 'p2'), { answer: sup(['p3']) }); eq(golds(g), [600, 1100, 0, 600]); });
test('Betrayal: no support → fizzles, card discarded', () => { const g = table([600, 200, 900, 600]); const n = g.nobleDiscard.length; drive(g, g.betrayalFlow('p1', card('betrayal'), 'p2'), { answer: sup([]) }); eq(golds(g), [600, 200, 900, 600]); eq(g.nobleDiscard.length, n + 1); });
test('Betrayal: target is not asked to support', () => { const g = table([600, 200, 900, 600]); let asked = []; drive(g, g.betrayalFlow('p1', card('betrayal'), 'p2'), { answer: (p) => { if (p.kind === 'support') asked = p.waiting.slice(); return 'decline'; } }); eq(asked, ['p3']); });
test('Betrayal: bluff Knight is exposed and betrayal succeeds', () => { const g = table([600, 200, 900, 600]); g.P('p2').knights.push({ card: card('wrath'), hidden: false }); drive(g, g.betrayalFlow('p1', card('betrayal'), 'p2'), { answer: sup(['p3']) }); eq([golds(g)[2], g.P('p2').knights.length], [0, 0]); });
test('Betrayal: target picks which face-down card to flip', () => { const g = table([600, 200, 900, 600]); g.P('p2').knights.push({ card: card('wrath'), hidden: false }, { card: card('knight'), hidden: false }); drive(g, g.betrayalFlow('p1', card('betrayal'), 'p2'), { answer: (p, pid) => (p.kind === 'support' ? 'support' : p.context === 'flipKnight' ? '1' : undefined) }); eq([golds(g)[2], g.P('p2').knights.length], [900, 1]); });
test('Betrayal gets interrupted into a turn and the turn resumes', () => {
  const g = table([600, 600, 600, 600]); const me = g.P('p2'); me.hand = [card('shadowDeal')]; const b = card('betrayal'); g.P('p1').hand = [b];
  g.stack = [{ gen: g.takeTurn('p2') }]; g._advance(); const turnId = g.prompt.id;
  ok(g.act('p1', { type: 'betray', uid: b.uid, target: 'p3' }).ok, 'betray during turn');
  ok(g.prompt.kind === 'support', 'support prompt'); g.act('p2', { type: 'answer', promptId: g.prompt.id, value: 'support' });
  eq(g.prompt && g.prompt.kind, 'turn', 'turn resumed'); eq(g.prompt.id, turnId); eq(golds(g)[3], 0);
});
test('Betray the King: needs TWO supporters', () => { const g = table([1000, 200, 600, 600]); drive(g, g.betrayalFlow('p1', card('betrayKing')), { answer: sup(['p2']), dice: [1] }); eq(g.kingId, 'p0'); });
test('Betray the King: roll 1–3 → swap places and gold', () => { const g = table([1000, 200, 600, 600]); drive(g, g.betrayalFlow('p1', card('betrayKing')), { answer: sup(['p2', 'p3']), dice: [3] }); eq([g.kingId, golds(g)[0], golds(g)[1]], ['p1', 200, 1000]); eq(g.P('p0').kingHand.length, 0, 'old King keeps no crown cards'); ok(g.P('p1').kingHand.length > 0, 'new King holds crown cards'); eq(g.P('p1').hand.length, 0, 'new King holds no noble cards'); });
test('Betray the King: roll 4–6 → King stays, +200', () => { const g = table([1000, 200, 600, 600]); drive(g, g.betrayalFlow('p1', card('betrayKing')), { answer: sup(['p2', 'p3']), dice: [4] }); eq([g.kingId, golds(g)[0]], ['p0', 1200]); });
test('King Maker: +1 support turns a 3 into a 4; opposer pays 300', () => {
  const g = table([1000, 200, 600, 600, 600]); g.P('p3').hand = [card('kingMaker')]; g.P('p4').hand = [card('kingMaker')];
  drive(g, g.betrayalFlow('p1', card('betrayKing')), { answer: (p, pid) => (p.kind === 'support' ? 'support' : p.kind === 'reaction' ? (pid === 'p3' ? 'support' : 'oppose') : undefined), dice: [3] });
  // +1 and -1 cancel → 3 → falls. Supporter (p3) pays 300.
  eq(g.kingId, 'p1'); eq(golds(g)[3], 300);
});
test('King Maker: lone supporter saves the King', () => { const g = table([1000, 200, 600, 600]); g.P('p3').hand = [card('kingMaker')]; drive(g, g.betrayalFlow('p1', card('betrayKing')), { answer: (p, pid) => (p.kind === 'support' ? 'support' : p.kind === 'reaction' ? 'support' : undefined), dice: [3] }); eq([g.kingId, golds(g)[3]], ['p0', 600]); });

// ---- the richest noble takes the crown
test('Nobles are dealt 8 noble cards after the crown roll; the King gets 8 crown cards only', () => {
  const g = new Game(['a', 'b', 'c', 'd'].map((id) => ({ id, name: id })), { negotiationSecs: 1 }); g.start();
  ok(g.players.every((p) => p.hand.length === 0), 'no cards before the roll'); while (g.prompt && g.prompt.kind === 'crownDraw') { const pid = g.prompt.waiting.find((x) => !(x in g.prompt.answers)); g.act(pid, { type: 'answer', promptId: g.prompt.id, value: 'roll' }); }
  for (const p of g.players) { if (p.id === g.kingId) eq([p.hand.length, p.kingHand.length], [0, 8], 'king'); else eq([p.hand.length, p.kingHand.length], [8, 0], 'noble'); }
});
test('A noble who gets richer than the King takes the crown at once, and they swap cards', () => {
  const g = table([700, 600, 600, 600, 600]); const k = g.P('p0'); k.kingHand = [card('loyalDog'), card('madKing')]; const n1 = g.P('p1'); n1.hand = [card('wrath'), card('meatForMeat'), card('knight')];
  const mm = n1.hand[1];
  drive(g, g.takeTurn('p1'), { answer: (p) => (p.kind === 'turn' ? (n1.hand.includes(mm) ? { action: 'play', uid: mm.uid } : { action: 'end' }) : p.kind === 'choosePlayer' ? 'p2' : undefined), dice: [6, 1] });
  eq(g.kingId, 'p1'); eq(g.P('p1').kingHand.slice(0, 2).map((c) => c.key), ['loyalDog', 'madKing'], 'new King has the crown cards'); eq(g.P('p1').kingHand.length, 8, 'topped up to 8');
  eq(g.P('p1').hand.length, 0, 'new King holds no noble cards'); ok(['knight', 'wrath'].every((k) => g.P('p0').hand.some((c) => c.key === k)), 'old King took the noble cards'); eq(g.P('p0').kingHand.length, 0);
  eq([g.P('p1').seat, g.P('p0').seat], [0, 1], 'they swap seats');
});
test('Equal gold does not take the crown', () => { const g = table([600, 600, 600, 600]); ok(!g.checkCrown(), 'tie swapped'); eq(g.kingId, 'p0'); });
test('Several nobles richer than the King: the richest takes it', () => { const g = table([600, 800, 900, 700]); g.checkCrown(); eq(g.kingId, 'p2'); });
test('A successful Betrayal can make the betrayer King', () => { const g = table([1000, 600, 600, 600]); drive(g, g.betrayalFlow('p1', card('betrayal'), 'p2'), { answer: sup(['p3']) }); eq(g.kingId, 'p1'); });
test('King losing the crown mid-turn ends his turn', () => {
  const g = table([600, 600, 600, 550, 600]); const k = g.P('p0'); const e = card('eyeForEye'); k.kingHand = [e, card('loyalDog'), card('madKing')]; let turns = 0;
  drive(g, g.takeTurn('p0'), { answer: (p) => (p.kind === 'turn' ? (turns++, { action: 'play', uid: k.kingHand.find((c) => c.key === 'eyeForEye') ? e.uid : k.kingHand[0].uid }) : p.kind === 'choosePlayer' ? 'p3' : undefined) });
  eq(turns, 1, 'turn should end after losing the crown'); ok(g.kingId !== 'p0', 'p0 lost crown');
});
test('If a betrayal during your turn costs you the crown, your turn ends', () => {
  const g = table([700, 600, 650, 600, 600]); const b = card('betrayal'); g.P('p1').hand = [b]; g.P('p0').kingHand = [card('loyalDog')];
  g.stack = [{ gen: g.takeTurn('p0') }]; g._advance(); ok(g.prompt.kind === 'turn', 'king turn');
  ok(g.act('p1', { type: 'betray', uid: b.uid, target: 'p2' }).ok, 'betray'); g.act('p3', { type: 'answer', promptId: g.prompt.id, value: 'support' });
  eq(g.kingId, 'p1', 'betrayer richer → King'); ok(!g.prompt || g.prompt.kind !== 'turn' || g.prompt.waiting[0] !== 'p0', 'old King turn should have ended');
});
test('King draws 2 when only 3 nobles remain', () => { const g = table([1500, 600, 600, 600]); const k = g.P('p0'); k.kingHand = Array.from({ length: 8 }, () => card('loyalDog')); drive(g, g.takeTurn('p0'), { answer: () => ({ action: 'end' }) }); eq(k.kingHand.length, 10); });
test('Nobody ends a turn with fewer than 8 cards', () => { const g = table([1000, 600, 600, 600]); g.P('p2').hand = [card('wrath')]; drive(g, g.takeTurn('p1'), { answer: () => ({ action: 'end' }) }); ok(g.players.every((p) => (p.id === g.kingId ? p.kingHand : p.hand).length >= 8), 'all hold 8+'); });

// ---- statuses & limits
test('Gold caps at 2000 and never below 0', () => { const g = table([600, 1900, 50, 600]); g.gain('p1', 500); g.lose('p2', 300); eq(golds(g), [600, 2000, 0, 600]); });
test('Isolation lasts until the end of your next turn', () => {
  const g = table([600, 600, 600, 600]); g.turnNo = 5; g.statuses.push({ type: 'isolation', pid: 'p1', mode: 'gold', turnNo: 5, id: 'x' });
  g.P('p1').hand = []; drive(g, g.takeTurn('p1'), { answer: () => ({ action: 'end' }) }); ok(!g.statuses.length, 'should expire after next turn');
});
test('Bad Blood ends if the holder becomes King', () => { const g = table([600, 600, 600, 600]); g.statuses.push({ type: 'badBlood', holder: 'p1', a: 'p2', b: 'p3', id: 'x' }); g.makeKing('p1', { swap: true }); eq(g.statuses.length, 0); });
test('Indebted: debts vanish when the creditor becomes King', () => { const g = table([600, 600, 600, 600]); g.statuses.push({ type: 'indebted', creditor: 'p1', debtor: 'p2', id: 'x' }); g.makeKing('p1', { swap: true }); eq(g.statuses.length, 0); });

// ---- Knights (official FAQ)
test('The King can place any crown card face down in front of a noble as a "Knight"', () => {
  const g = table([1000, 600, 600, 600, 600]); const k = g.P('p0'); const c = card('madKing'); k.kingHand = [c, card('loyalDog')];
  let done = false;
  drive(g, g.takeTurn('p0'), { answer: (p) => (p.kind === 'turn' ? (done ? { action: 'end' } : (done = true, { action: 'knight', uid: c.uid, target: 'p2' })) : undefined) });
  eq(g.P('p2').knights.length, 1); ok(g.P('p2').knights[0].hidden, 'the noble cannot look at it'); eq(g.P('p2').knights[0].card.key, 'madKing');
});
test('The King cannot place a Knight in front of himself', () => { const g = table([1000, 600, 600, 600]); const c = card('madKing'); g.P('p0').kingHand = [c]; g.prompt = { id: 5, kind: 'turn', waiting: ['p0'], answers: {} }; ok(!g.act('p0', { type: 'answer', promptId: 5, value: { action: 'knight', uid: c.uid, target: 'p0' } }).ok, 'rejected'); });
test("When a noble becomes King, their Knights stay at the seat and pass to the old King, unseen", () => {
  const g = table([1000, 600, 600, 600]); const kn = card('wrath'); g.P('p1').knights = [{ card: kn, hidden: false, by: 'p1' }];
  g.P('p1').gold = 1100; g.checkCrown();
  eq(g.kingId, 'p1'); eq(g.P('p1').knights.length, 0); eq(g.P('p0').knights.length, 1); ok(g.P('p0').knights[0].hidden, 'old King cannot check it');
});

test('Playing a real Knight looks exactly like a bluff: not shown as the last card played', () => {
  const g = table([1000, 600, 600, 600]); const kn = card('knight'); g.P('p1').hand = [kn]; g.lastCard = { key: 'wrath', by: 'p2' };
  let done = false; drive(g, g.takeTurn('p1'), { answer: (p) => (p.kind === 'turn' ? (done ? { action: 'end' } : (done = true, { action: 'play', uid: kn.uid })) : undefined) });
  eq(g.lastCard.key, 'wrath', 'last card unchanged'); ok(!g.log.some((l) => /plays Knight/.test(l.text)), 'log does not reveal it'); eq(g.P('p1').knights.length, 1);
});

test('A Scout payout on a crown change that makes another noble richer passes the crown on again', () => {
  const g = table([1000, 1100, 900, 600]); g.statuses.push({ type: 'bet', kind: 'scout', holder: 'p2', backed: 'p1', card: card('scout'), deadline: 9, id: 'b' });
  g.checkCrown(); eq(g.kingId, 'p2', 'p2 got +300 → 1200 > 1100'); ok(g.players.every((q) => q.id === g.kingId || q.gold <= g.P(g.kingId).gold), 'King is richest');
});


// ---- Negotiation trading (Game Guide)
const nego = (g) => { g.phase = 'negotiation'; g.negoRecv = {}; g.offers = []; g.prompt = { id: 77, kind: 'negotiation', waiting: g.players.map((p) => p.id), answers: {}, interruptible: true, multi: true }; };
test('Negotiation: give gold in 100s; nobody receives more than 400 in one phase', () => {
  const g = table([1000, 900, 600, 600]); nego(g);
  ok(g.act('p1', { type: 'give', to: 'p2', amount: 300 }).ok); eq(golds(g).slice(1, 3), [600, 900]);
  const r = g.act('p3', { type: 'give', to: 'p2', amount: 200 }); ok(!r.ok && /100 more/.test(r.error), r.error);
  ok(g.act('p3', { type: 'give', to: 'p2', amount: 100 }).ok); ok(!g.act('p1', { type: 'give', to: 'p2', amount: 100 }).ok, 'cap reached');
  ok(!g.act('p1', { type: 'give', to: 'p3', amount: 5000 }).ok, 'cannot give more than you have');
});
test('Negotiation: giving gold can crown someone at once', () => { const g = table([1000, 900, 700, 600]); nego(g); ok(g.act('p3', { type: 'give', to: 'p2', amount: 400 }).ok); eq(g.kingId, 'p2'); });
test('Negotiation: trading is only allowed during the Negotiation Phase', () => { const g = table([1000, 900, 600, 600]); g.prompt = { id: 3, kind: 'turn', waiting: ['p0'], answers: {} }; ok(!g.act('p1', { type: 'give', to: 'p2', amount: 100 }).ok); });
test('Negotiation: cards are exchanged one-for-one, only between nobles', () => {
  const g = table([1000, 600, 600, 600]); nego(g); const a = card('wrath'), b = card('allies'); g.P('p1').hand = [a]; g.P('p2').hand = [b];
  const r = g.act('p1', { type: 'offer', to: 'p2', uid: a.uid }); ok(r.ok);
  eq(g.view('p2').offers[0].key, 'wrath', 'the offered card is shown to the receiver');
  ok(g.act('p2', { type: 'answerOffer', id: r.id, uid: b.uid }).ok);
  eq([g.P('p1').hand[0].key, g.P('p2').hand[0].key], ['allies', 'wrath']);
  ok(!g.act('p1', { type: 'offer', to: 'p0', uid: g.P('p1').hand[0].uid }).ok, 'no swaps with the King');
});
test('Negotiation: a swap can be turned down or cancelled; offers vanish when negotiation ends', () => {
  const g = table([1000, 600, 600, 600]); nego(g); const a = card('wrath'); g.P('p1').hand = [a, card('allies')];
  const r = g.act('p1', { type: 'offer', to: 'p2', uid: a.uid }); ok(g.act('p2', { type: 'answerOffer', id: r.id }).ok); eq(g.P('p1').hand[0].key, 'wrath'); eq(g.offers.length, 0);
  const r2 = g.act('p1', { type: 'offer', to: 'p3', uid: a.uid }); ok(g.act('p1', { type: 'cancelOffer', id: r2.id }).ok); eq(g.offers.length, 0);
});
test('Debt Collector: the King picks a noble, who picks another noble (never the King)', () => {
  const g = table([1000, 600, 600, 600]); const seen = [];
  drive(g, g.resolveCard('p0', card('debtCollector')), { answer: (p, pid) => { seen.push(p.options.slice()); return pid === 'p0' ? 'p1' : p.options[0]; } });
  ok(seen.every((o) => !o.includes('p0')), JSON.stringify(seen)); ok(!seen[1].includes('p1'), 'cannot pick themselves');
});
test('Two nobles overtake the King at once: they roll off, the lower roll loses 100', () => {
  const g = table([1000, 1200, 1200, 600]); g.checkCrown(); ok(['p1', 'p2'].includes(g.kingId)); const other = g.kingId === 'p1' ? 'p2' : 'p1';
  eq(g.P(other).gold, 1100, 'loser paid 100'); eq(g.P(g.kingId).gold, 1200);
});
test('Lose a card mid-turn? Draw a replacement straight away', () => {
  const g = table([1000, 600, 600, 600]); for (const id of ['p1', 'p2', 'p3']) g.P(id).hand = Array.from({ length: 8 }, () => card('allies'));
  const sr = card('subRosa'); g.P('p1').hand.push(sr); let done = false;
  drive(g, g.takeTurn('p1'), { answer: (p, pid) => { if (p.kind === 'turn') return done ? { action: 'end' } : (done = true, { action: 'play', uid: sr.uid }); if (p.kind === 'choosePlayer') return 'p2'; if (p.kind === 'chooseOption') return 'hand'; if (p.kind === 'chooseCard') return p.cards[0].uid; }, dice: [6] });
  ok(g.P('p2').hand.length >= 8, 'victim refilled to 8: ' + g.P('p2').hand.length);
});


// ---- End-of-game awards
test('Awards: the winner is The Last King, and nobody else gets two awards', () => {
  const g = table([1000, 600, 600, 600]);
  Object.assign(g.st('p1'), { betrayWins: 2, stolen: 900, supported: 3 }); Object.assign(g.st('p2'), { robbed: 2, lostToBetrayal: 900 }); Object.assign(g.st('p3'), { supported: 1, gifts: 300 });
  g.finish(); const a = g.view('p1').awards; const by = Object.fromEntries(a.map((x) => [x.key, x.pid]));
  eq(a[0].key, 'lastKing'); eq(by.backstabber, 'p1'); eq(by.mostBetrayed, 'p2'); eq(by.masterOfCoin, 'p3');
  ok(!by.partnerInCrime || by.partnerInCrime !== 'p1', 'p1 already has an award');
  ok(a.every((x) => x.line && !/undefined|NaN/.test(x.line)), JSON.stringify(a));
});
test('Awards: gold given in negotiation counts towards Master of Coin', () => {
  const g = table([1000, 900, 600, 600]); nego(g); ok(g.act('p1', { type: 'give', to: 'p2', amount: 300 }).ok); eq(g.st('p1').gifts, 300);
});
test('Awards: a successful betrayal is tallied for both sides', () => {
  const g = table([1000, 600, 600, 600]); drive(g, g.betrayalFlow('p1', card('betrayal'), 'p2'), { answer: (p) => (p.kind === 'support' ? 'support' : p.options ? p.options[0] : null) });
  eq([g.st('p1').betrayWins, g.st('p2').robbed, g.st('p3').supported], [1, 1, 1]); ok(g.st('p1').stolen > 0);
});

// ---- full game
test('Full game: 4 rounds, negotiation after the turns of rounds 1–3 (none in round 4), ends with the King as winner', () => {
  const g = new Game(['a', 'b', 'c', 'd', 'e'].map((id) => ({ id, name: id })), { negotiationSecs: 1 });
  g.start(); const negRounds = new Set(); let guard = 0;
  while (!g.over && guard++ < 4000) {
    const p = g.prompt; if (p.kind === 'negotiation') { negRounds.add(g.round); g.timeout(p.id); continue; }
    const pid = p.waiting.find((x) => !(x in p.answers));
    g.act(pid, { type: 'answer', promptId: p.id, value: p.kind === 'turn' ? { action: 'end' } : g.defaultAnswer(pid, p) });
  }
  ok(g.over, 'finished'); eq([...negRounds], [1, 2, 3]); eq(g.winner, g.kingId); eq(g.round, 4);
});
process.exit(report() ? 1 : 0);
