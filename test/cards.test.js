// Every card's effect vs its printed text. p0 = King, p1.. = nobles. p1 usually plays.
const { table, play, drive, card, golds, test, eq, ok, report, CARDS } = require('./harness');
const pickBy = (map) => (p, pid) => { for (const [re, v] of map) if (re.test(p.title || p.context || '')) return typeof v === 'function' ? v(p, pid) : v; };

// ---------------- noble deck
test('Actors (thank): announce only, no gold change', () => { const g = table([600, 600, 600, 600]); play(g, 'p1', 'actors', { option: 'thank' }); eq(golds(g), [600, 600, 600, 600]); });
test('Actors (laugh): picks a target, no gold change', () => { const g = table([600, 600, 600, 600]); play(g, 'p1', 'actors', { option: 'laugh', answer: () => 'p2' }); eq(golds(g), [600, 600, 600, 600]); });
test('Allies: picked noble chooses you gain 100', () => { const g = table([600, 600, 600, 600]); play(g, 'p1', 'allies', { answer: (p) => (p.kind === 'choosePlayer' ? 'p2' : 'gain') }); eq(golds(g), [600, 700, 600, 600]); });
test('Allies: picked noble chooses you lose 200', () => { const g = table([600, 600, 600, 600]); play(g, 'p1', 'allies', { answer: (p) => (p.kind === 'choosePlayer' ? 'p2' : 'lose') }); eq(golds(g), [600, 400, 600, 600]); });
test('Sub Rosa: can spy on the King\'s noble hand', () => { const g = table([600, 600, 600, 600]); g.P('p0').hand = [card('wrath')]; play(g, 'p1', 'subRosa', { answer: (p) => (p.kind === 'choosePlayer' ? (ok(p.options.includes('p0'), 'king targetable'), 'p0') : undefined), dice: [5] }); eq(g.P('p0').hand.length, 0); });
test('Beggar\'s Blessing: nobles ≤300 gain 200, King excluded', () => { const g = table([100, 300, 400, 0, 301 > 300 ? 500 : 0]); play(g, 'p1', 'beggarsBlessing'); eq(golds(g), [100, 500, 400, 200, 500]); });
test('Bad Blood: you can only pick two OTHER nobles, never yourself', () => {
  const g = table([1500, 600, 600, 600]); const seen = [];
  play(g, 'p1', 'badBlood', { answer: (p) => { if (p.kind === 'choosePlayer') { seen.push(p.options.slice()); return p.options[0]; } } });
  ok(seen.length === 2, 'should ask twice, asked ' + seen.length);
  ok(seen.every((o) => !o.includes('p1')), 'yourself was offered: ' + JSON.stringify(seen));
  ok(seen.every((o) => !o.includes('p0')), 'the King was offered: ' + JSON.stringify(seen));
  const s = g.statuses.find((x) => x.type === 'badBlood'); ok(s && s.a !== 'p1' && s.b !== 'p1' && s.a !== s.b, 'bad feud ' + JSON.stringify(s));
});
test('Bad Blood: holder gains 200 each round until feud ends', () => {
  const g = table([1500, 600, 600, 600]); play(g, 'p1', 'badBlood', { answer: pickBy([[/first noble/, 'p2'], [/feuding/, 'p3']]) });
  drive(g, g.roundStart()); eq(golds(g), [1500, 800, 600, 600], 'after round start');
  const s = g.statuses.find((x) => x.type === 'badBlood'); const r = g.act('p2', { type: 'endBadBlood', id: s.id }); ok(r.ok, 'pay failed ' + r.error);
  eq(golds(g), [1500, 800, 400, 800], 'after p2 pays p3'); drive(g, g.roundStart()); eq(golds(g)[1], 800, 'no more income');
});
test('Council Meeting (vote): all yes → take 100 from King', () => { const g = table([600, 600, 600, 600]); play(g, 'p1', 'councilMeeting', { option: 'vote', answer: () => 'yes' }); eq(golds(g), [500, 700, 600, 600]); });
test('Council Meeting (vote): one no → lose 100 to bank', () => { const g = table([600, 600, 600, 600]); play(g, 'p1', 'councilMeeting', { option: 'vote', answer: (p, pid) => (pid === 'p3' ? 'no' : 'yes') }); eq(golds(g), [600, 500, 600, 600]); });
test('Council Meeting (draw): draws two', () => { const g = table([600, 600, 600, 600]); const n = g.P('p1').hand.length; play(g, 'p1', 'councilMeeting', { option: 'draw' }); eq(g.P('p1').hand.length, n + 2); });
test('Divine Right: roll 5 → +1200', () => { const g = table([600, 300, 600, 600], { round: 3 }); play(g, 'p1', 'divineRight', { dice: [5] }); eq(golds(g)[1], 1500); });
test('Divine Right: roll 4 → nothing', () => { const g = table([600, 300, 600, 600], { round: 3 }); play(g, 'p1', 'divineRight', { dice: [4] }); eq(golds(g)[1], 300); });
test('Divine Right: only playable ≤300 gold in rounds 3–4', () => { const g = table([600, 300, 600, 600], { round: 2 }); ok(!g.canPlay('p1', card('divineRight')), 'round 2'); g.round = 3; ok(g.canPlay('p1', card('divineRight')), 'round 3'); g.P('p1').gold = 400; ok(!g.canPlay('p1', card('divineRight')), '400 gold'); });
test('Grudge: agree → take 200 from chosen noble', () => { const g = table([600, 600, 600, 600]); play(g, 'p1', 'grudge', { answer: pickBy([[/who must agree/, 'p2'], [/whose 200/, 'p3'], [/Do you agree/, 'agree']]) }); eq(golds(g), [600, 800, 600, 400]); });
test('Grudge: disagree → you lose 100', () => { const g = table([600, 600, 600, 600]); play(g, 'p1', 'grudge', { answer: pickBy([[/who must agree/, 'p2'], [/whose 200/, 'p3'], [/Do you agree/, 'refuse']]) }); eq(golds(g), [600, 500, 600, 600]); });
test('Helping Hand: draw 2, +1 play, does not use a play', () => { const g = table([600, 600, 600, 600]); g.playsLeft = 1; const n = g.P('p1').hand.length; play(g, 'p1', 'helpingHand'); eq([g.P('p1').hand.length, g.playsLeft], [n + 2, 2]); ok(CARDS.helpingHand.free, 'free flag'); });
test('Hindsight: correct → +300 when backed noble plays Betrayal', () => {
  const g = table([600, 600, 600, 600]); play(g, 'p1', 'hindsight', { answer: () => 'p2' });
  drive(g, g.betrayalFlow('p2', card('betrayal'), 'p3'), { answer: (p) => (p.kind === 'support' ? 'support' : undefined) });
  eq(golds(g)[1], 900);
});
test('Hindsight: wrong → −100 at end of next round', () => { const g = table([600, 600, 600, 600]); play(g, 'p1', 'hindsight', { answer: () => 'p2' }); drive(g, g.roundEnd()); eq(golds(g)[1], 600, 'not yet'); g.round = 3; drive(g, g.roundEnd()); eq(golds(g)[1], 500); });
test('Icarus: roll 4 → every other noble pays 100', () => { const g = table([600, 600, 600, 600]); play(g, 'p1', 'icarus', { dice: [4] }); eq(golds(g), [600, 800, 500, 500]); });
test('Icarus: roll 3 → you pay each noble 100', () => { const g = table([600, 600, 600, 600]); play(g, 'p1', 'icarus', { dice: [3] }); eq(golds(g), [600, 400, 700, 700]); });
test('Icarus: needs enough gold', () => { const g = table([600, 100, 600, 600]); ok(!g.canPlay('p1', card('icarus')), 'should block at 100'); });
test('Indebted: roll 3 → debtor pays 100 each round; freed by someone paying 200', () => {
  const g = table([1500, 600, 600, 600]); play(g, 'p1', 'indebted', { answer: () => 'p2', dice: [3] });
  drive(g, g.roundStart()); eq(golds(g), [1500, 700, 500, 600]);
  const s = g.statuses.find((x) => x.type === 'indebted'); ok(!g.act('p2', { type: 'freeDebt', id: s.id }).ok, 'debtor cannot free self');
  ok(g.act('p3', { type: 'freeDebt', id: s.id }).ok, 'p3 frees'); eq(golds(g), [1500, 900, 500, 400]);
});
test('Indebted: roll 2 → nothing', () => { const g = table([600, 600, 600, 600]); play(g, 'p1', 'indebted', { answer: () => 'p2', dice: [2] }); eq(g.statuses.length, 0); });
test('Isolation (gold): blocks taking, not Betrayal', () => {
  const g = table([600, 600, 600, 600]); play(g, 'p2', 'isolation', { option: 'gold' });
  play(g, 'p1', 'tithe', { answer: pickBy([[/who decides/, 'p3'], [/give them 100/, 'p2']]) }); eq(golds(g)[2], 600, 'tithe blocked');
  drive(g, g.betrayalFlow('p1', card('betrayal'), 'p2'), { answer: (p) => (p.kind === 'support' ? 'support' : undefined) }); eq(golds(g)[2], 0, 'betrayal goes through');
});
test('Isolation (look): Sub Rosa cannot see hand', () => { const g = table([600, 600, 600, 600]); g.P('p2').hand = [card('wrath')]; play(g, 'p2', 'isolation', { option: 'look' }); const log = play(g, 'p1', 'subRosa', { answer: () => 'p2', dice: [1] }); ok(!log.some((l) => l.startsWith('reveal')), 'should not reveal'); });
test('Knight card: placed face down, blocks one Betrayal then discarded', () => {
  const g = table([600, 600, 600, 600]); play(g, 'p2', 'knight'); eq(g.P('p2').knights.length, 1);
  drive(g, g.betrayalFlow('p1', card('betrayal'), 'p2'), { answer: (p) => (p.kind === 'support' ? 'support' : undefined) });
  eq([golds(g)[2], g.P('p2').knights.length], [600, 0]);
});
test('Loyalty (choose → pay): they pay you 100', () => { const g = table([600, 600, 600, 600]); play(g, 'p1', 'loyalty', { option: 'choose', answer: pickBy([[/pick a player/, 'p2'], [/Loyalty on you/, 'pay']]) }); eq(golds(g), [600, 700, 500, 600]); });
test('Loyalty (choose → king): King pays you 100', () => { const g = table([600, 600, 600, 600]); play(g, 'p1', 'loyalty', { option: 'choose', answer: pickBy([[/pick a player/, 'p2'], [/Loyalty on you/, 'king']]) }); eq(golds(g), [500, 700, 600, 600]); });
test('Loyalty (pledge): player pays King 100', () => { const g = table([600, 600, 600, 600]); play(g, 'p1', 'loyalty', { option: 'pledge', answer: () => 'p3' }); eq(golds(g), [700, 600, 600, 500]); });
test('Meat for Meat: higher roll takes 200', () => { const g = table([600, 600, 600, 600]); play(g, 'p1', 'meatForMeat', { answer: () => 'p2', dice: [5, 2] }); eq(golds(g), [600, 800, 400, 600]); });
test('Meat for Meat: lower roll → nothing', () => { const g = table([600, 600, 600, 600]); play(g, 'p1', 'meatForMeat', { answer: () => 'p2', dice: [2, 5] }); eq(golds(g), [600, 600, 600, 600]); });
test('Meat for Meat: tie rerolls', () => { const g = table([600, 600, 600, 600]); play(g, 'p1', 'meatForMeat', { answer: () => 'p2', dice: [3, 3, 6, 1] }); eq(golds(g), [600, 800, 400, 600]); });
test("People's Champion: all agree + champion wins roll → swaps with King", () => {
  const g = table([1000, 200, 600, 600], { round: 4 }); play(g, 'p1', 'peoplesChampion', { answer: (p) => (p.kind === 'vote' ? 'yes' : 'p1'), dice: [5, 2] });
  eq([g.kingId, golds(g)[0], golds(g)[1]], ['p1', 200, 1000]);
});
test("People's Champion: one refuses → nothing", () => { const g = table([1000, 200, 600, 600], { round: 4 }); play(g, 'p1', 'peoplesChampion', { answer: (p, pid) => (p.kind === 'vote' ? (pid === 'p3' ? 'no' : 'yes') : 'p1') }); eq(g.kingId, 'p0'); });
test("People's Champion: last round only", () => { const g = table([600, 600, 600, 600], { round: 3 }); ok(!g.canPlay('p1', card('peoplesChampion')), 'round 3'); });
test('Royal Bomb: you and every noble lose 800, King untouched', () => { const g = table([600, 900, 600, 1000]); play(g, 'p1', 'royalBomb'); eq(golds(g), [600, 100, 0, 200]); });
test('Royal Bomb: can be given away during negotiation', () => {
  const g = table([600, 600, 600, 600]); const b = card('royalBomb'); g.P('p1').hand = [b];
  g.prompt = { id: 99, kind: 'negotiation', waiting: ['p0', 'p1', 'p2', 'p3'], answers: {}, interruptible: true, deadline: Date.now() + 1e5 };
  ok(g.act('p1', { type: 'bomb', target: 'p2' }).ok, 'give'); ok(g.P('p2').hand.includes(b), 'p2 has it');
});
test('Royal Bomb: discarded if holder becomes King', () => { const g = table([600, 600, 600, 600]); g.P('p1').hand = [card('royalBomb')]; g.makeKing('p1', { swap: true }); ok(!g.P('p1').hand.some((c) => c.key === 'royalBomb'), 'still holding'); });
test('Scout: correct → +300 when backed noble becomes King', () => { const g = table([600, 600, 600, 600]); play(g, 'p1', 'scout', { answer: () => 'p2' }); g.makeKing('p2', { swap: true }); eq(golds(g)[1], 900); });
test('Shadow Deal: give 200 from bank (King allowed)', () => { const g = table([600, 600, 600, 600]); play(g, 'p1', 'shadowDeal', { answer: (p) => (p.kind === 'choosePlayer' ? 'p0' : '200') }); eq(golds(g), [800, 600, 600, 600]); });
test('Sub Rosa: look at hand, roll 4 → steal chosen card', () => { const g = table([600, 600, 600, 600]); const w = card('wrath'); g.P('p2').hand = [w, card('actors')]; play(g, 'p1', 'subRosa', { answer: (p) => (p.kind === 'choosePlayer' ? 'p2' : p.kind === 'chooseCard' ? w.uid : undefined), dice: [4] }); ok(g.P('p1').hand.includes(w), 'stolen'); eq(g.P('p2').hand.length, 1); });
test('Sub Rosa: cannot steal the Royal Bomb', () => { const g = table([600, 600, 600, 600]); g.P('p2').hand = [card('royalBomb')]; play(g, 'p1', 'subRosa', { answer: () => 'p2', dice: [6] }); eq(g.P('p2').hand.length, 1); });
test('Subsidies: 0→+300, 100–300→+200, 400–500→+100, 600+→0', () => { const g = table([0, 0, 200, 500, 600]); play(g, 'p1', 'subsidies'); eq(golds(g), [0, 300, 400, 600, 600]); });
test('Suppress Rebellion: King rolls 2 → you +200, others +100', () => { const g = table([600, 600, 600, 600]); play(g, 'p1', 'suppressRebellion', { dice: [2] }); eq(golds(g), [600, 800, 700, 700]); });
test('Suppress Rebellion: King rolls 4 → nothing', () => { const g = table([600, 600, 600, 600]); play(g, 'p1', 'suppressRebellion', { dice: [4] }); eq(golds(g), [600, 600, 600, 600]); });
test('Tithe: chosen player picks a noble to give you 100', () => { const g = table([600, 600, 600, 600]); play(g, 'p1', 'tithe', { answer: pickBy([[/who decides/, 'p0'], [/give them 100/, 'p3']]) }); eq(golds(g), [600, 700, 600, 500]); });
test('Unprotected: roll 5 → all other knights removed, yours stay', () => { const g = table([600, 600, 600, 600]); play(g, 'p1', 'knight'); play(g, 'p2', 'knight'); play(g, 'p3', 'knight'); play(g, 'p1', 'unprotected', { dice: [5] }); eq(g.players.map((p) => p.knights.length), [0, 1, 0, 0]); });
test('Wrath (sacrifice): you −100, noble −300', () => { const g = table([600, 600, 600, 600]); play(g, 'p1', 'wrath', { option: 'sacrifice', answer: () => 'p2' }); eq(golds(g), [600, 500, 300, 600]); });
test('Wrath (tax): any player −100', () => { const g = table([600, 600, 600, 600]); play(g, 'p1', 'wrath', { option: 'tax', answer: () => 'p0' }); eq(golds(g), [500, 600, 600, 600]); });

// ---------------- king deck (p0 plays)
test('Black Plague: a 1 in a pair costs both 200', () => { const g = table([600, 600, 600, 600, 600]); play(g, 'p0', 'blackPlague', { dice: [1, 4, 3, 5] }); eq(golds(g), [600, 400, 400, 600, 600]); });
test('Eye for an Eye: King −100, target −300', () => { const g = table([600, 600, 600, 600]); play(g, 'p0', 'eyeForEye', { answer: () => 'p2' }); eq(golds(g), [500, 600, 300, 600]); });
test('Bend the Knee: refuse → pay 300', () => { const g = table([600, 600, 600, 600]); play(g, 'p0', 'bendKnee', { answer: (p) => (p.kind === 'choosePlayer' ? 'p1' : 'refuse') }); eq(golds(g)[1], 300); });
test("Bend the Knee: can't afford → must thank", () => { const g = table([600, 200, 600, 600]); play(g, 'p0', 'bendKnee', { answer: (p) => (p.kind === 'choosePlayer' ? 'p1' : (p.options.find((o) => !o.disabled) || {}).id) }); eq(golds(g)[1], 200); });
test('King Helping Hand: draw 2 crown cards, +1 play', () => { const g = table([600, 600, 600, 600]); g.playsLeft = 3; play(g, 'p0', 'kHelpingHand'); eq([g.P('p0').kingHand.length, g.playsLeft], [2, 4]); });
test("King's Knight: protects target from one Betrayal", () => { const g = table([600, 600, 600, 600]); play(g, 'p0', 'kKnight', { answer: () => 'p2' }); drive(g, g.betrayalFlow('p1', card('betrayal'), 'p2'), { answer: (p) => (p.kind === 'support' ? 'support' : undefined) }); eq(golds(g)[2], 600); });
test('Anchor: A chooses to lose 200', () => { const g = table([600, 600, 600, 600]); play(g, 'p0', 'anchor', { answer: pickBy([[/who must choose/, 'p1'], [/who would pay/, 'p2'], [/lose 200/, 'self']]) }); eq(golds(g), [600, 400, 600, 600]); });
test('Anchor: A makes B pay King 100', () => { const g = table([600, 600, 600, 600]); play(g, 'p0', 'anchor', { answer: pickBy([[/who must choose/, 'p1'], [/who would pay/, 'p2'], [/lose 200/, 'other']]) }); eq(golds(g), [700, 600, 500, 600]); });
test('Loyal Dog: give 300 from bank', () => { const g = table([600, 600, 600, 600]); play(g, 'p0', 'loyalDog', { answer: (p) => (p.kind === 'choosePlayer' ? 'p2' : '300') }); eq(golds(g)[2], 900); });
test('Mad King: 1s cost nobles 300, King 500', () => { const g = table([600, 600, 600, 600]); play(g, 'p0', 'madKing', { dice: [1, 1, 2, 3] }); eq(golds(g), [100, 300, 600, 600]); });
test('Debt Collector: noble picks another noble to lose 200', () => { const g = table([600, 600, 600, 600]); play(g, 'p0', 'debtCollector', { answer: (p, pid) => (pid === 'p0' ? 'p1' : 'p3') }); eq(golds(g), [600, 600, 600, 400]); });
test('Royal Parrot: comply → pay 100', () => { const g = table([600, 600, 600, 600]); play(g, 'p0', 'royalParrot', { answer: (p) => (p.kind === 'choosePlayer' ? 'p1' : p.kind === 'text' ? 'Squawk' : 'comply') }); eq(golds(g)[1], 500); });
test('Royal Parrot: refuse → pay 300', () => { const g = table([600, 600, 600, 600]); play(g, 'p0', 'royalParrot', { answer: (p) => (p.kind === 'choosePlayer' ? 'p1' : p.kind === 'text' ? 'Squawk' : 'refuse') }); eq(golds(g)[1], 300); });
test('Shifting Tides: pair may only take from each other', () => {
  const g = table([600, 600, 600, 600, 600]); play(g, 'p0', 'shiftingTides', { answer: pickBy([[/first noble/, 'p1'], [/second noble/, 'p2']]) });
  play(g, 'p1', 'meatForMeat', { answer: () => 'p3', dice: [6, 1] }); eq(golds(g)[3], 600, 'blocked vs p3');
  play(g, 'p1', 'meatForMeat', { answer: () => 'p2', dice: [6, 1] }); eq(golds(g)[2], 400, 'allowed vs p2');
});
test('Snakes: one raised hand → target −300', () => { const g = table([600, 600, 600, 600]); play(g, 'p0', 'snakes', { answer: (p, pid) => (p.kind === 'choosePlayer' ? 'p1' : pid === 'p2' ? 'raise' : 'keep') }); eq(golds(g)[1], 300); });
test('Snakes: no hands → nothing', () => { const g = table([600, 600, 600, 600]); play(g, 'p0', 'snakes', { answer: (p) => (p.kind === 'choosePlayer' ? 'p1' : 'keep') }); eq(golds(g)[1], 600); });
test("King's Sub Rosa: roll 4 → discard one of their cards", () => { const g = table([600, 600, 600, 600]); g.P('p1').hand = [card('wrath'), card('actors')]; play(g, 'p0', 'kSubRosa', { answer: (p) => (p.kind === 'choosePlayer' ? 'p1' : undefined), dice: [4] }); eq(g.P('p1').hand.length, 1); });
test('Scapegoat: most votes loses 300', () => { const g = table([600, 600, 600, 600]); play(g, 'p0', 'scapegoat', { answer: (p, pid) => (pid === 'p3' ? 'p1' : 'p3') }); eq(golds(g), [600, 600, 600, 300]); });
test('Scapegoat: tie decided by dice (lowest loses)', () => { const g = table([600, 600, 600, 600]); play(g, 'p0', 'scapegoat', { answer: (p, pid) => ({ p1: 'p2', p2: 'p3', p3: 'p1' })[pid], dice: [5, 6, 2] }); eq(golds(g).filter((x) => x === 300).length, 1); });
test("King's Eye: noble taking from protected pays bank 100", () => { const g = table([600, 600, 600, 600]); play(g, 'p0', 'kingsEye', { answer: () => 'p2' }); play(g, 'p1', 'meatForMeat', { answer: () => 'p2', dice: [6, 1] }); eq(golds(g), [600, 700, 400, 600]); });
test("King's Eye: expires at the King's next turn", () => { const g = table([600, 600, 600, 600]); play(g, 'p0', 'kingsEye', { answer: () => 'p2' }); const t = g.takeTurn('p0'); t.next(); ok(!g.statuses.some((s) => s.type === 'kingsEye'), 'still active'); });
test('We Ride Together: lower roll loses 200', () => { const g = table([600, 600, 600, 600]); play(g, 'p0', 'weRideTogether', { answer: (p) => (p.kind === 'vote' ? 'no' : p.title.includes('first') ? 'p1' : 'p2'), dice: [2, 5] }); eq(golds(g), [600, 400, 600, 600]); });
test('We Ride Together: both agree → 100 each', () => { const g = table([600, 600, 600, 600]); play(g, 'p0', 'weRideTogether', { answer: (p) => (p.kind === 'vote' ? 'split' : p.title.includes('first') ? 'p1' : 'p2'), dice: [2, 5] }); eq(golds(g), [600, 500, 500, 600]); });

// ---------------- every card has a test
const tested = new Set(require('fs').readFileSync(__filename, 'utf8').match(/'(\w+)'/g).map((s) => s.slice(1, -1)));
const untested = Object.keys(CARDS).filter((k) => !tested.has(k) && !['betrayal', 'betrayKing', 'kingMaker'].includes(k));
test('coverage: every card has a test', () => eq(untested, []));
process.exit(report() ? 1 : 0);
