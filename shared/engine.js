/*
 * One King One Crown — digital adaptation (fan-made, non-commercial).
 * Original game by Yancey International (onecrown.store), print-and-play edition licensed CC BY-NC-SA 4.0.
 * This adaptation is released under the same licence.
 *
 * Shared game engine: runs on the server (Node) and in the browser (solo mode).
 * Card effects are generator functions that `yield` prompts and receive answers.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.OKOC = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const MAX_GOLD = 2000;
  const START_GOLD = 600;  // nobles start on 600
  const KING_GOLD = 1000;  // the King's tracker card starts on 1000
  const START_HAND = 8; // everyone holds 8 (published rules / video playthrough)
  const KING_START = 8; // crown cards the King holds when first crowned
  const MIN_HAND = 8;
  const NEGO_CAP = 400;  // most gold anyone can RECEIVE in one negotiation phase (Game Guide)   // "You can hold more than 8 cards but not less than 8" (official FAQ)
  const NOBLE_DRAW = 2;
  const NOBLE_PLAYS = 2;

  const T = { turn: 90, choose: 40, support: 12, reaction: 12, roll: 20, vote: 30, reveal: 25, text: 45 };

  // Randomness: inside a game's own calls this is that game's seeded generator, so a game can be
  // replayed exactly from its seed and its journal (used to bring games back after a server restart).
  // Everywhere else (bots deciding what to do) it's plain Math.random.
  let RAND = Math.random;
  function seeded(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
  const rnd = (n) => Math.floor(RAND() * n);
  const d6 = () => 1 + rnd(6);
  const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = rnd(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const pick = (a) => a[rnd(a.length)];
  const ROUND_NAMES = ['', 'One', 'Two', 'Three', 'Four'];

  // ---------------------------------------------------------------- cards
  // icon keys map to SVG glyphs in the client.
  const CARDS = {
    // ---------- NOBLE DECK (74)
    actors: { name: 'Actors', deck: 'noble', count: 3, icon: 'mask',
      options: [
        { id: 'thank', label: 'Thank the King', text: 'Everyone must thank the king for their glorious rule, however horrible and cruel it might have been.' },
        { id: 'laugh', label: 'Mockery', text: 'Everyone must laugh at the player of your choice.' }] },
    allies: { name: 'Allies', deck: 'noble', count: 3, icon: 'heart',
      text: 'Pick a noble. They choose if you gain 100 gold or lose 200 to the bank. Other players can convince them to take the second option.' },
    badBlood: { name: 'Bad Blood', deck: 'noble', count: 3, icon: 'rift',
      text: 'Pick two other nobles. You gain 200 gold from the bank at the beginning of every round until one of them gives the other 200 gold. They can make this payment out of turn.' },
    beggarsBlessing: { name: "Beggar's Blessing", deck: 'noble', count: 3, icon: 'bowl',
      text: 'All nobles with 300 gold or lower gain 200.' },
    betrayal: { name: 'Betrayal', deck: 'noble', count: 4, icon: 'daggers', betrayal: true,
      text: "Take all gold from another noble. Requires vocal support from another noble after it's played or it has no effect. Not playable in the first round." },
    betrayKing: { name: 'Betray the King', deck: 'noble', count: 2, icon: 'daggersCrown', betrayal: true,
      text: "The King rolls: 1–3, you switch places and gold. 4–6, they remain King and gain 200 gold from the bank. Requires vocal support from TWO players. Not playable in the first round." },
    councilMeeting: { name: 'Council Meeting', deck: 'noble', count: 3, icon: 'table',
      options: [
        { id: 'vote', label: 'Call a vote', text: 'If all players vote yes, you take 100 gold from the king. If one votes no, you lose 100 to the bank.' },
        { id: 'draw', label: 'Praise & draw', text: 'Draw two cards, but you must praise the king.' }] },
    divineRight: { name: 'Divine Right', deck: 'noble', count: 1, icon: 'sword',
      text: 'If you roll 5+: you gain 1200 gold. Play only if you have 300 gold or less. Can only be played in the last 2 rounds.' },
    grudge: { name: 'Grudge', deck: 'noble', count: 2, icon: 'door',
      text: 'Pick a player. They have to agree to you taking 200 gold from the noble of your choice. If they disagree, you lose 100 gold to the bank.' },
    helpingHand: { name: 'Helping Hand', deck: 'noble', count: 3, icon: 'arrow', free: true,
      text: 'Draw 2 extra cards and play an extra card. This card does not count towards your plays.' },
    hindsight: { name: 'Hindsight', deck: 'noble', count: 2, icon: 'arc',
      text: 'Back a specific noble to play the "Betrayal" card before the end of the next round. If correct, gain 300 gold from the bank. If not, lose 100.' },
    icarus: { name: 'Icarus', deck: 'noble', count: 2, icon: 'sun',
      text: 'If you roll 4–6, all nobles must pay you 100 gold. If you fail, you must pay each noble 100 gold. You can only play this card if you can afford it.' },
    indebted: { name: 'Indebted', deck: 'noble', count: 2, icon: 'chain',
      text: 'If you roll 3–6, a noble has to pay you 100 gold at the beginning of every round until another player frees them by paying you 200. Any debts are gone if you become king.' },
    isolation: { name: 'Isolation', deck: 'noble', count: 3, icon: 'arch',
      options: [
        { id: 'look', label: 'Hide your hand', text: 'No one can look at your cards until the end of your next turn.' },
        { id: 'gold', label: 'Guard your gold', text: 'No one can take gold from you until the end of your next turn. This does not apply to Betrayal.' }] },
    kingMaker: { name: 'King Maker', deck: 'noble', count: 2, icon: 'handCrown', reaction: true,
      text: 'Play out of turn when anyone plays "Betray the King". Support (+1 to the King\'s roll) or oppose (−1). If your side fails, pay 300 gold to the bank.' },
    knight: { name: 'Knight', deck: 'noble', count: 2, icon: 'helm',
      text: 'Place this card FACE DOWN in front of you to protect you from one Betrayal. Placing a knight down counts as a card played.' },
    loyalty: { name: 'Loyalty', deck: 'noble', count: 3, icon: 'scales',
      options: [
        { id: 'choose', label: 'Their choice', text: 'Pick a player. They choose whether to pay you 100 gold or force the king to pay you.' },
        { id: 'pledge', label: 'Forced pledge', text: 'Force a player to pay the king 100 gold and pledge their loyalty to them.' }] },
    meatForMeat: { name: 'Meat for Meat', deck: 'noble', count: 4, icon: 'meat',
      text: 'You and another noble roll. If you roll higher, you collect 200 from them.' },
    peoplesChampion: { name: "People's Champion", deck: 'noble', count: 1, icon: 'hands',
      text: 'Nominate a noble as King. If all other nobles agree, they roll against the current King to take the throne (and swap gold). Can only be played in the last round.' },
    royalBomb: { name: 'Royal Bomb', deck: 'noble', count: 1, icon: 'bomb',
      text: 'You and everyone else (excluding the king) lose 800 gold. Cannot be stolen. Can only be given away or discarded during the Negotiation Phase. Discarded if you become king.' },
    scout: { name: 'Scout', deck: 'noble', count: 2, icon: 'tree',
      text: "Back a noble to become king by the end of the next round. If you're correct, earn 300 gold from the bank. If you're wrong, lose 100." },
    shadowDeal: { name: 'Shadow Deal', deck: 'noble', count: 5, icon: 'coins',
      text: 'Give another player 100 or 200 gold (you pick) from the bank. You can give it to the king.' },
    subRosa: { name: 'Sub Rosa', deck: 'noble', count: 5, icon: 'dots',
      text: "Look at any player's hand or one face-down knight card (pick one). If you roll 4 or higher, you take a card from their hand." },
    subsidies: { name: 'Subsidies', deck: 'noble', count: 3, icon: 'stacks',
      text: 'All nobles get gold: no gold → 300; 100–300 → 200; 400–500 → 100.' },
    suppressRebellion: { name: 'Suppress Rebellion', deck: 'noble', count: 2, icon: 'fist',
      text: 'If the king pathetically rolls 1–3, the bank gives you 200 gold and every other noble 100 gold.' },
    tithe: { name: 'Tithe', deck: 'noble', count: 2, icon: 'scroll',
      text: 'Pick a player. They must pick a noble to give you 100 gold.' },
    unprotected: { name: 'Unprotected', deck: 'noble', count: 2, icon: 'axe',
      text: 'If you roll 5–6, all face-down knights in play are removed except yours.' },
    wrath: { name: 'Wrath', deck: 'noble', count: 4, icon: 'flame',
      options: [
        { id: 'sacrifice', label: 'Sacrifice', text: 'You lose 100 gold, but a noble of your choice loses 300.' },
        { id: 'tax', label: 'Small tax', text: 'Make a player lose 100 gold to the bank.' }] },

    // ---------- KING DECK (25)
    blackPlague: { name: 'Black Plague', deck: 'king', count: 1, icon: 'plague',
      text: 'All nobles pair up and each roll a die. If either noble in a pair rolls a 1, both lose 200 gold. An odd noble out rolls alone.' },
    eyeForEye: { name: 'Eye for an Eye', deck: 'king', count: 1, icon: 'eye',
      text: 'You lose 100 gold to the bank, but a player of your choice loses 300.' },
    bendKnee: { name: 'Bend the Knee', deck: 'king', count: 2, icon: 'kneel',
      text: "Force a player to thank you for everything you've done for them. If they refuse, they pay the bank 300 gold. If they can't afford to, they must thank you." },
    kHelpingHand: { name: 'Helping Hand', deck: 'king', count: 1, icon: 'arrow', free: true,
      text: 'Draw two, then play an extra card. This card does not count towards your plays.' },
    kKnight: { name: 'Knight', deck: 'king', count: 1, icon: 'helm',
      text: 'Place this card face down in front of a player to protect them from one Betrayal. They can\'t look at it.' },
    anchor: { name: 'Anchor', deck: 'king', count: 2, icon: 'anchor',
      text: 'A player loses 200 gold to the bank, or lets a player of your choice lose 100 to you.' },
    loyalDog: { name: 'Loyal Dog', deck: 'king', count: 3, icon: 'dog',
      text: 'Give a player 100–300 gold (you pick) from the bank, but they must say "Thank you my king, I pledge my loyalty to you my king."' },
    madKing: { name: 'Mad King', deck: 'king', count: 1, icon: 'fire',
      text: 'Everyone rolls. Whoever rolls a 1 loses 300 to the bank. You roll as well — if you roll a 1 you lose 500.' },
    debtCollector: { name: 'Debt Collector', deck: 'king', count: 2, icon: 'sack',
      text: 'Pick a player. This player picks someone to lose 200 gold to the bank.', note: 'Official FAQ: only nobles can be picked, never the King.' },
    royalParrot: { name: 'Royal Parrot', deck: 'king', count: 2, icon: 'cage',
      text: 'A player of your choice pays the bank 100 gold, then repeats a sentence you give them in a high-pitched voice. 300 to the bank if they refuse.' },
    shiftingTides: { name: 'Shifting Tides', deck: 'king', count: 1, icon: 'wave',
      text: 'Pick two nobles. They can only take gold from each other until your next turn. This does not include Betrayal.' },
    snakes: { name: 'Snakes', deck: 'king', count: 1, icon: 'snake',
      text: 'Pick a player and announce it. All nobles vote by raising their hand. If even one noble raises their hand, the chosen player loses 300 gold to the bank.' },
    kSubRosa: { name: 'Sub Rosa', deck: 'king', count: 2, icon: 'eyes',
      text: "Look at a noble's hand. If you roll 4 or higher, you can also discard one of their cards." },
    scapegoat: { name: 'Scapegoat', deck: 'king', count: 1, icon: 'wanted',
      text: 'Each noble votes on another noble to lose 300 gold to the bank. A tie is decided by a dice roll.' },
    kingsEye: { name: "King's Eye", deck: 'king', count: 2, icon: 'castle',
      text: 'Protect a player until your next turn. If a noble looks at their cards or takes gold from them, that noble pays the bank 100 gold.' },
    weRideTogether: { name: 'We Ride Together', deck: 'king', count: 2, icon: 'horse',
      text: 'Pick two players. Whoever rolls lower loses 200 gold to the bank. After both roll, they can agree to lose 100 each instead. Roll again on a tie.' },
  };
  for (const k in CARDS) CARDS[k].key = k;

  const PARROT_LINES = ['I am a magnificent little bird', 'The King is wise and beautiful', 'Polly wants a cracker and a crown', 'I love paying taxes', 'Long live the King!'];

  function buildDeck(deck, g) {
    const out = [];
    for (const k in CARDS) if (CARDS[k].deck === deck) for (let i = 0; i < CARDS[k].count; i++) out.push({ uid: 'c' + (++g._uid) + RAND().toString(36).slice(2, 6), key: k });
    return shuffle(out);
  }

  // ---------------------------------------------------------------- Game
  class Game {
    constructor(players, opts = {}) {
      // players: [{id, name, bot}]
      this.opts = Object.assign({ negotiationSecs: 120, timeScale: 1 }, opts);
      if (!Number.isInteger(this.opts.seed)) this.opts.seed = Math.floor(Math.random() * 4294967296);
      this._rng = seeded(this.opts.seed); this._uid = 0;
      this.initPlayers = players.map((p) => ({ id: p.id, name: p.name, bot: !!p.bot }));
      this.journal = []; // every call that changes the game, in order: replaying it rebuilds the game exactly
      const prev = RAND; RAND = this._rng;
      this.players = players.map((p, i) => ({
        id: p.id, name: p.name, bot: !!p.bot, seat: i, gold: START_GOLD,
        hand: [], kingHand: [], knights: [], connected: true,
      }));
      this.byId = {}; for (const p of this.players) this.byId[p.id] = p;
      this.nobleDeck = buildDeck('noble', this); this.nobleDiscard = [];
      this.kingDeck = buildDeck('king', this); this.kingDiscard = [];
      this.kingId = null; this.round = 0; this.dir = 1; this.phase = 'setup';
      this.turnId = null; this.playsLeft = 0; this.turnNo = 0;
      this.statuses = []; this.log = []; this.events = []; this.seq = 0;
      this.stack = []; this.prompt = null; this.promptSeq = 0;
      this.lastCard = null; this.winner = null; this.over = false; this.endReason = null;
      this.listeners = [];
      // per-player tallies for the end-of-game awards
      this.stats = {}; for (const p of this.players) this.stats[p.id] = { crownTurns: 0, seized: 0, rebellions: 0, betrayals: 0, betrayWins: 0, stolen: 0, robbed: 0, lostToBetrayal: 0, supported: 0, blocks: 0, bluffsCaught: 0, gifts: 0, peak: START_GOLD, biggestDrop: 0 };
      RAND = prev;
    }
    // Run fn with this game's own randomness, and note the call in the journal.
    _run(entry, fn) {
      const prev = RAND; RAND = this._rng;
      try { const r = fn(); if (entry && (entry.m !== 'timeout' || r)) this.journal.push(entry); return r; } finally { RAND = prev; }
    }
    start() { return this._run({ m: 'start' }, () => this._start()); }
    act(pid, a) { return this._run({ m: 'act', p: pid, a: a == null ? a : JSON.parse(JSON.stringify(a)) }, () => this._act(pid, a)); }
    timeout(promptId) { return this._run({ m: 'timeout', id: promptId }, () => this._timeout(promptId)); }
    endEarly(reason) { return this._run({ m: 'end', r: reason }, () => this._endEarly(reason)); }
    // the room hands a seat to a bot (a player stepped out to watch)
    setBot(pid, on, note) { return this._run({ m: 'bot', p: pid, on: !!on, t: note || null }, () => { const p = this.P(pid); if (p) { p.bot = !!on; p.connected = true; } if (note) this.say(note, 'dim'); }); }
    // Rebuild a game from its starting players, options and journal. Returns null if anything doesn't add up.
    static replay(data) {
      const g = new Game(data.players, data.opts);
      for (const e of data.journal || []) {
        if (e.m === 'start') g.start(); else if (e.m === 'act') g.act(e.p, e.a); else if (e.m === 'timeout') g.timeout(e.id);
        else if (e.m === 'end') g.endEarly(e.r); else if (e.m === 'bot') g.setBot(e.p, e.on, e.t); else return null;
      }
      return g;
    }
    // a fingerprint of everything that matters, to check a replay came out the same
    digest() {
      const s = JSON.stringify([this.seq, this.promptSeq, this.round, this.phase, this.kingId, this.turnId, this.over, this.winner,
        this.players.map((p) => [p.id, p.gold, p.hand.map((c) => c.uid), p.kingHand.map((c) => c.uid), p.knights.length]),
        this.nobleDeck.length, this.kingDeck.length, this.statuses.length, this.prompt && this.prompt.id]);
      let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
      return (h >>> 0).toString(36) + '.' + s.length;
    }
    st(id) { return this.stats[id] || (this.stats[id] = { crownTurns: 0, seized: 0, rebellions: 0, betrayals: 0, betrayWins: 0, stolen: 0, robbed: 0, lostToBetrayal: 0, supported: 0, blocks: 0, bluffsCaught: 0, gifts: 0, peak: 0, biggestDrop: 0 }); }
    noteGold(id, before) { const p = this.P(id); if (!p) return; const s = this.st(id); s.peak = Math.max(s.peak, p.gold); if (before - p.gold > s.biggestDrop) s.biggestDrop = before - p.gold; }

    // ------------------------------------------------ basics
    P(id) { return this.byId[id]; }
    _endEarly(reason) {
      if (this.over) return;
      this.prompt = null;
      this.phase = 'over';
      this.over = true;
      this.endReason = reason;
      this.winner = this.kingId;
      this.standings = this.players.slice().sort((a, b) => b.gold - a.gold).map((p) => ({ id: p.id, name: p.name, gold: p.gold, king: p.id === this.kingId }));
      this.awards = this.computeAwards();
      this.emit({ type: 'gameOver', winner: this.winner, reason });
    }
    name(id) { return id === 'bank' ? 'the Bank' : (this.byId[id] ? this.byId[id].name : '?'); }
    isKing(id) { return id === this.kingId; }
    nobles() { return this.players.filter((p) => p.id !== this.kingId).map((p) => p.id); }
    others(id) { return this.players.filter((p) => p.id !== id).map((p) => p.id); }
    otherNobles(id) { return this.nobles().filter((x) => x !== id); }
    seatsFrom(startSeat, dir) { const n = this.players.length; return Array.from({ length: n }, (_, i) => ((startSeat + dir * i) % n + n) % n); }
    seatOrderFrom(startId, dir) {
      const n = this.players.length; const start = this.P(startId).seat; const out = [];
      for (let i = 0; i < n; i++) out.push(this.players[((start + dir * i) % n + n) % n].id);
      return out;
    }
    emit(ev) { ev.seq = ++this.seq; ev.t = Date.now(); this.events.push(ev); if (this.events.length > 80) this.events.shift(); }
    say(text, kind = 'info') { this.log.push({ seq: ++this.seq, text, kind, round: this.round }); if (this.log.length > 150) this.log.shift(); }
    announce(title, text, kind = 'announce', extra = {}) { this.emit(Object.assign({ type: 'banner', title, text, kind }, extra)); this.say(title + (text ? ' — ' + text : ''), kind); }

    // ------------------------------------------------ cards
    drawNoble(id, n) {
      const p = this.P(id); let got = 0;
      for (let i = 0; i < n; i++) {
        if (!this.nobleDeck.length) { if (!this.nobleDiscard.length) break; this.nobleDeck = shuffle(this.nobleDiscard); this.nobleDiscard = []; this.say('The noble deck is reshuffled.', 'dim'); }
        p.hand.push(this.nobleDeck.pop()); got++;
      }
      if (got) this.emit({ type: 'draw', pid: id, n: got, deck: 'noble' });
    }
    drawKing(id, n) {
      const p = this.P(id); let got = 0;
      for (let i = 0; i < n; i++) {
        if (!this.kingDeck.length) { if (!this.kingDiscard.length) break; this.kingDeck = shuffle(this.kingDiscard); this.kingDiscard = []; }
        p.kingHand.push(this.kingDeck.pop()); got++;
      }
      if (got) this.emit({ type: 'draw', pid: id, n: got, deck: 'king' });
    }
    discard(card) { if (!card) return; (CARDS[card.key].deck === 'king' ? this.kingDiscard : this.nobleDiscard).push(card); }
    removeFromHand(id, uid) {
      const p = this.P(id);
      for (const arr of [p.hand, p.kingHand]) { const i = arr.findIndex((c) => c.uid === uid); if (i >= 0) return arr.splice(i, 1)[0]; }
      return null;
    }
    findCard(id, uid) { const p = this.P(id); return p.hand.find((c) => c.uid === uid) || p.kingHand.find((c) => c.uid === uid); }

    // ------------------------------------------------ gold
    setGold(id, v) { const p = this.P(id); const before = p.gold; p.gold = Math.max(0, Math.min(MAX_GOLD, v)); this.noteGold(id, before); }
    gain(id, amt, why) {
      if (amt <= 0) return 0; const p = this.P(id); const before = p.gold; this.setGold(id, p.gold + amt);
      const d = p.gold - before; this.emit({ type: 'gold', from: 'bank', to: id, amount: amt, delta: d });
      this.say(`${p.name} gains ${amt} gold${why ? ' (' + why + ')' : ''}.`, 'gold');
      return d;
    }
    lose(id, amt, why) {
      if (amt <= 0) return 0; const p = this.P(id); const d = Math.min(p.gold, amt);
      if (d <= 0) { this.say(`${p.name} has no gold left to lose${why ? ' (' + why + ')' : ''}.`, 'dim'); return 0; }
      this.setGold(id, p.gold - d);
      this.emit({ type: 'gold', from: id, to: 'bank', amount: d });
      this.say(`${p.name} loses ${d} gold${why ? ' (' + why + ')' : ''}.`, 'loss');
      return d;
    }
    pay(from, to, amt, why) { // voluntary / forced payment (not "taking")
      const a = this.P(from); const b = this.P(to); const d = Math.min(a.gold, amt); if (d <= 0) return 0;
      this.setGold(from, a.gold - d); this.setGold(to, b.gold + d);
      this.emit({ type: 'gold', from, to, amount: d });
      this.say(`${a.name} pays ${b.name} ${d} gold${why ? ' (' + why + ')' : ''}.`, 'gold');
      return d;
    }
    // `by` = who is taking (for protections). Returns amount moved.
    take(from, to, amt, opts = {}) {
      const by = opts.by || to; const betrayal = !!opts.betrayal;
      const iso = this.statuses.find((s) => s.type === 'isolation' && s.pid === from && s.mode === 'gold');
      if (iso && !betrayal) { this.announce('Isolated', `${this.name(from)}'s gold is guarded by Isolation.`, 'block'); this.emit({ type: 'shield', pid: from }); return 0; }
      const tides = this.statuses.find((s) => s.type === 'tides' && (s.a === by || s.b === by));
      if (tides && !betrayal) { const partner = tides.a === by ? tides.b : tides.a; if (from !== partner) { this.announce('Shifting Tides', `${this.name(by)} can only take gold from ${this.name(partner)}.`, 'block'); return 0; } }
      const d = this.pay(from, to, amt, opts.why);
      this.kingsEyeCheck(from, by, 'took gold from');
      return d;
    }
    kingsEyeCheck(target, by, verb) {
      if (!by || by === this.kingId || by === target) return;
      const eye = this.statuses.find((s) => s.type === 'kingsEye' && s.pid === target);
      if (eye) { this.announce("King's Eye", `${this.name(by)} ${verb} ${this.name(target)} under the King's protection.`, 'block'); this.lose(by, 100, "King's Eye"); }
    }

    // ------------------------------------------------ prompts (generator helpers)
    *ask(pid, kind, data) { const r = yield Object.assign({ kind, waiting: [pid] }, data); return r[pid]; }
    *choosePlayer(pid, options, title, extra = {}) {
      options = options.filter((x) => this.P(x));
      if (!options.length) return null;
      return yield* this.ask(pid, 'choosePlayer', Object.assign({ title, options, timeout: T.choose }, extra));
    }
    *chooseOption(pid, title, options, extra = {}) {
      return yield* this.ask(pid, 'chooseOption', Object.assign({ title, options, timeout: T.choose }, extra));
    }
    *rollDice(pids, title, extra = {}) { return yield Object.assign({ kind: 'roll', waiting: pids.slice(), title, timeout: T.roll }, extra); }
    *roll1(pid, title, extra) { const r = yield* this.rollDice([pid], title, extra); return r[pid]; }
    *vote(pids, title, options, extra = {}) {
      if (!pids.length) return {};
      return yield Object.assign({ kind: 'vote', waiting: pids.slice(), title, options, timeout: T.vote }, extra);
    }
    *reveal(pid, cards, title, extra = {}) { return yield* this.ask(pid, 'reveal', Object.assign({ title, cards: cards.map((c) => ({ uid: c.uid, key: c.key })), timeout: T.reveal }, extra)); }
    *chooseCard(pid, cards, title, extra = {}) {
      if (!cards.length) return null;
      return yield* this.ask(pid, 'chooseCard', Object.assign({ title, cards: cards.map((c) => ({ uid: c.uid, key: c.key })), timeout: T.choose }, extra));
    }
    *textPrompt(pid, title, extra = {}) { return yield* this.ask(pid, 'text', Object.assign({ title, timeout: T.text }, extra)); }
    *rollOff(a, b, title) { // returns {winner, loser, rolls}
      for (;;) {
        const r = yield* this.rollDice([a, b], title);
        if (r[a] !== r[b]) return r[a] > r[b] ? { winner: a, loser: b, rolls: r } : { winner: b, loser: a, rolls: r };
        this.announce('Tie!', 'Roll again.', 'dim');
      }
    }

    // ------------------------------------------------ flow
    _start() {
      this.stack = [{ gen: this.mainFlow() }];
      this._advance(undefined);
    }

    *mainFlow() {
      this.phase = 'crown';
      this.announce('Draw for the Crown', 'Everyone is dealt a character card face down. Whoever gets the King card (marked 1000) is the first King.', 'round');
      yield* this.crownDraw();
      for (const id of this.nobles()) this.drawNoble(id, START_HAND);
      for (let r = 1; r <= 4; r++) {
        this.round = r; this.dir = r % 2 ? 1 : -1;
        this.phase = 'roundStart';
        this.emit({ type: 'round', round: r, dir: this.dir });
        this.say(`— Round ${ROUND_NAMES[r]} —`, 'round');
        // Turn order for this round: the King's seat first, then round the table in this round's direction.
        this.turnSeats = this.seatsFrom(this.P(this.kingId).seat, this.dir); this.turnsTakenN = 0; this.orderPreview = false;
        yield* this.roundStart();
        this.phase = 'turns';
        // Turns go by SEAT. When the crown changes hands the two players swap seats (and cards),
        // and play simply continues with whoever sits in the next seat.
        this.turnSeats = this.seatsFrom(this.P(this.kingId).seat, this.dir); this.turnsTakenN = 0;
        for (let i = 0; i < this.turnSeats.length && !this.over; i++) {
          this.turnsTakenN = i + 1;
          yield* this.takeTurn(this.players[this.turnSeats[i]].id);
        }
        // Each round has two phases: Playing, then Negotiation (Game Guide). The final round has no
        // negotiation: the game ends after the last card is played in round four (official FAQ).
        if (r < 4 && !this.over) {
          this.phase = 'negotiation'; this.negoRecv = {}; this.offers = [];
          // show next round's order while people negotiate
          this.turnSeats = this.seatsFrom(this.P(this.kingId).seat, -this.dir); this.turnsTakenN = 0; this.orderPreview = true;
          this.say('Negotiation: trade gold, swap cards, make deals. Nothing is binding.', 'info');
          yield { kind: 'negotiation', waiting: this.players.map((p) => p.id), title: 'Negotiation Phase', timeout: this.opts.negotiationSecs, interruptible: true, multi: true };
          for (const o of this.offers) this.emit({ type: 'offerGone', id: o.id });
          this.offers = []; this.orderPreview = false;
        }
        yield* this.roundEnd();
      }
      this.finish();
    }

    // The first King is chosen like the boxed game: the money-tracker cards are dealt out at random
    // and whoever gets the King card (1000) starts as King. Everyone flips their own card.
    *crownDraw() {
      const ids = this.players.map((p) => p.id);
      const holder = this.opts.crownHolder && ids.includes(this.opts.crownHolder) ? this.opts.crownHolder : ids[rnd(ids.length)];
      yield { kind: 'crownDraw', waiting: ids.slice(), title: 'Draw for the Crown', timeout: T.roll, holder };
      // The tracker cards: everyone's is marked at 600, the King's at 1000.
      this.P(holder).gold = KING_GOLD;
      this.emit({ type: 'goldSet', pid: holder, gold: KING_GOLD });
      this.makeKing(holder, { swap: false, first: true });
      this.say(`${this.name(holder)} starts with ${KING_GOLD} gold; everyone else starts with ${START_GOLD}.`, 'gold');
    }

    *roundStart() {
      for (const s of this.statuses.filter((s) => s.type === 'badBlood')) this.gain(s.holder, 200, 'Bad Blood');
      for (const s of this.statuses.filter((s) => s.type === 'indebted')) this.pay(s.debtor, s.creditor, 100, 'debt');
      this.checkCrown();
    }

    // A noble with more gold than the King takes the crown at once (the richest, if several).
    checkCrown() {
      if (!this.kingId || this.over) return false;
      const old = this.kingId; const kg = this.P(old).gold;
      const richer = this.nobles().filter((x) => this.P(x).gold > kg);
      if (!richer.length) return false;
      const max = Math.max(...richer.map((x) => this.P(x).gold));
      const top = richer.filter((x) => this.P(x).gold === max);
      let next = top[0];
      if (top.length > 1) {
        // Two (or more) players become King at the same time: they roll, the lowest roll loses 100 gold.
        let pool = top.slice(), rolls;
        for (let guard = 0; guard < 20; guard++) {
          rolls = {}; for (const x of pool) rolls[x] = 1 + rnd(6);
          const hi = Math.max(...pool.map((x) => rolls[x])); const best = pool.filter((x) => rolls[x] === hi);
          if (best.length === 1) { next = best[0]; break; }
          pool = best; next = best[0];
        }
        const lo = Math.min(...top.map((x) => rolls[x] || 7)); const loser = top.find((x) => x !== next && rolls[x] === lo) || top.find((x) => x !== next);
        this.emit({ type: 'crownTie', rolls, winner: next, loser });
        this.announce('Two claims to the crown', `${top.map((x) => `${this.name(x)} rolls ${rolls[x] || '–'}`).join(', ')}. ${this.name(next)} takes it; ${this.name(loser)} loses 100.`, 'crown');
        this.lose(loser, 100, 'crown roll-off');
      }
      this.announce('The crown changes hands', `${this.name(next)} now has more gold than King ${this.name(old)} and takes the throne.`, 'crown', { target: next });
      this.makeKing(next, { swap: false });
      this.checkCrown(); // crowning can pay out bets (e.g. Scout) that make another noble richer still
      return true;
    }

    *roundEnd() {
      const due = this.statuses.filter((s) => s.type === 'bet' && s.deadline <= this.round);
      for (const s of due) {
        this.statuses.splice(this.statuses.indexOf(s), 1); this.discard(s.card);
        this.say(`${this.name(s.holder)}'s ${s.kind === 'hindsight' ? 'Hindsight' : 'Scout'} bet on ${this.name(s.backed)} failed.`, 'loss');
        this.lose(s.holder, 100, 'lost bet');
      }
    }

    settleOffer(o, uid) {
      this.offers.splice(this.offers.indexOf(o), 1); this.emit({ type: 'offerGone', id: o.id });
      const a = this.P(o.from), b = this.P(o.to);
      if (!uid) { this.say(`${b.name} turns down ${a.name}'s card swap.`, 'dim'); return { ok: true }; }
      const ca = a.hand.find((x) => x.uid === o.uid), cb = b.hand.find((x) => x.uid === uid);
      if (!ca || !cb || this.kingId === a.id || this.kingId === b.id) { this.say('The card swap falls through.', 'dim'); return { ok: false, error: 'Those cards are no longer available' }; }
      a.hand.splice(a.hand.indexOf(ca), 1); b.hand.splice(b.hand.indexOf(cb), 1); a.hand.push(cb); b.hand.push(ca);
      // anything else these two cards were promised in is off
      for (const x of this.offers.filter((x) => x.uid === ca.uid || x.uid === cb.uid)) { this.offers.splice(this.offers.indexOf(x), 1); this.emit({ type: 'offerGone', id: x.id }); }
      this.emit({ type: 'deal', kind: 'swap', from: a.id, to: b.id });
      this.announce('A deal is struck', `${a.name} and ${b.name} swap a card.`, 'info');
      return { ok: true };
    }
    botAnswerOffer(o) {
      const b = this.P(o.to); const pool = b.hand.filter((x) => x.key !== 'royalBomb' || RAND() < 0.3);
      this.settleOffer(o, RAND() < 0.55 && pool.length ? pick(pool).uid : null);
    }

    // Nobody holds fewer than 8 cards (King: crown cards, nobles: noble cards).
    topUpHands(except) {
      for (const q of this.players) {
        if (q.id === except) continue;
        if (q.id === this.kingId) { if (q.kingHand.length < MIN_HAND) this.drawKing(q.id, MIN_HAND - q.kingHand.length); }
        else if (q.hand.length < MIN_HAND) this.drawNoble(q.id, MIN_HAND - q.hand.length);
      }
    }

    // End-of-game awards: each picks the top player for one tally (ties: richest at the end).
    // Everyone gets at most one award besides the winner's crown, so more people get a moment.
    computeAwards() {
      const nm = (id) => this.name(id), out = [], used = new Set();
      const rank = (f) => this.players.map((p) => ({ id: p.id, v: f(this.st(p.id), p) })).filter((x) => x.v > 0).sort((a, b) => b.v - a.v || this.P(b.id).gold - this.P(a.id).gold);
      const add = (key, title, f, line, opts = {}) => {
        const r = rank(f).filter((x) => opts.allowWinner || !used.has(x.id))[0]; if (!r || (opts.min && r.v < opts.min)) return;
        used.add(r.id); out.push({ key, title, pid: r.id, value: r.v, line: line(r.v, this.st(r.id), r.id) });
      };
      if (this.winner) { used.add(this.winner); out.push({ key: 'lastKing', title: 'The Last King', pid: this.winner, value: this.P(this.winner).gold, line: `Held the crown at the end with ${this.P(this.winner).gold} gold.` }); }
      const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
      const times = (n) => (n === 1 ? 'once' : n === 2 ? 'twice' : `${n} times`);
      add('kingslayer', 'Kingslayer', (s) => s.seized * 10 + s.rebellions * 5, (v, s) => s.rebellions ? `Overthrew the King in open rebellion${s.rebellions > 1 ? `, ${times(s.rebellions)}` : ''}.` : `Took the crown ${times(s.seized)}.`, { allowWinner: true });
      add('backstabber', 'The Backstabber', (s) => s.stolen + s.betrayWins, (v, s) => `${plural(s.betrayWins, 'successful betrayal')}, ${s.stolen} gold stolen.`);
      add('mostBetrayed', 'Most Betrayed', (s) => s.lostToBetrayal + s.robbed, (v, s) => `Robbed ${times(s.robbed)}, ${s.lostToBetrayal} gold gone.`);
      add('longestReign', 'Longest Reign', (s) => s.crownTurns, (v) => `Ruled for ${plural(v, 'turn')}.`, { min: 2 });
      add('masterOfCoin', 'Master of Coin', (s) => s.gifts, (v) => `Handed out ${v} gold in deals.`, { min: 100 });
      add('partnerInCrime', 'Partner in Crime', (s) => s.supported, (v) => `Backed ${plural(v, 'betrayal')}.`);
      add('ironWall', 'The Iron Wall', (s) => s.blocks, (v) => `${plural(v, 'Knight')} turned away a betrayal.`);
      add('caughtBluffing', 'Caught Bluffing', (s) => s.bluffsCaught, (v) => `${plural(v, 'fake Knight')} exposed.`);
      add('hardestFall', 'The Hardest Fall', (s) => s.biggestDrop, (v) => `Lost ${v} gold in one blow.`, { min: 300 });
      return out;
    }

    finish() {
      this.checkCrown(); // the King is always the richest player when the game ends
      this.phase = 'over'; this.over = true; this.prompt = null;
      const standings = this.players.slice().sort((a, b) => b.gold - a.gold).map((p) => ({ id: p.id, name: p.name, gold: p.gold, king: p.id === this.kingId }));
      this.winner = this.kingId; this.standings = standings; this.awards = this.computeAwards();
      this.emit({ type: 'gameOver', winner: this.kingId });
      this.say(`${this.name(this.kingId)} ends the game as King and wins.`, 'round');
    }

    playLimitFor(pid) { return pid === this.kingId ? (this.nobles().length === 3 ? 2 : 3) : NOBLE_PLAYS; }

    *takeTurn(pid) {
      this.turnId = pid; this.turnNo++;
      if (pid === this.kingId) this.st(pid).crownTurns++;
      const p = this.P(pid);
      // statuses that last "until your next turn"
      this.statuses = this.statuses.filter((s) => !((s.type === 'kingsEye' || s.type === 'tides') && s.by === pid));
      const wasKing = pid === this.kingId;
      this.playsLeft = this.playLimitFor(pid);
      const draws = this.playsLeft;
      this.emit({ type: 'turn', pid, king: wasKing });
      this.say(`${p.name}'s turn${wasKing ? ' (King)' : ''}.`, 'turn');
      while (!this.over && this.playsLeft > 0) {
        const ans = yield { kind: 'turn', waiting: [pid], title: 'Your turn', timeout: T.turn, interruptible: true, wasKing };
        if ((pid === this.kingId) !== wasKing) { this.say(`${p.name}'s turn ends as the crown changes hands.`, 'dim'); break; }
        if (!ans || ans.action === 'end') break;
        if (ans.action === 'knight') {
          const card = this.removeFromHand(pid, ans.uid); if (!card) continue;
          if (wasKing) {
            // the King places it in front of a noble of his choice; that noble can't look at it
            const tp = this.P(ans.target); tp.knights.push({ card, hidden: true, by: pid, fromKing: true });
            this.playsLeft--;
            this.emit({ type: 'knight', pid: tp.id, from: pid }); this.say(`The King places a card face down in front of ${tp.name} — a Knight?`, 'info');
          } else {
            p.knights.push({ card, hidden: false, by: pid });
            this.playsLeft--;
            this.emit({ type: 'knight', pid }); this.say(`${p.name} places a card face down — a Knight?`, 'info');
          }
          if (this.checkCrown() || (pid === this.kingId) !== wasKing) break;
          continue;
        }
        if (ans.action === 'play') {
          const card = this.removeFromHand(pid, ans.uid); if (!card) continue;
          const def = CARDS[card.key];
          if (!def.free) this.playsLeft--;
          // A real Knight goes down face down, exactly like a bluff, so nobody can tell the difference.
          const secret = card.key === 'knight' || card.key === 'kKnight';
          if (!secret) {
            this.lastCard = { key: card.key, by: pid };
            this.emit({ type: 'play', pid, key: card.key, option: ans.option || null });
            this.say(`${p.name} plays ${def.name}.`, 'play');
          }
          const keep = yield* this.resolveCard(pid, card, ans.option);
          this.topUpHands(pid); // anyone who lost a card draws a replacement instantly
          if (!keep) this.discard(card);
          this.checkCrown();
          if ((pid === this.kingId) !== wasKing) { this.say(`${p.name}'s turn ends as the crown changes hands.`, 'dim'); break; }
        }
      }
      if (this.over) return;
      // end of turn: the King draws as many crown cards as he may play (3), nobles draw 2 noble cards.
      // If the crown changed hands mid-turn, the cards were swapped instead, so nobody draws.
      if ((pid === this.kingId) === wasKing) { if (wasKing) this.drawKing(pid, draws); else this.drawNoble(pid, NOBLE_DRAW); }
      this.topUpHands();
      this.checkCrown();
      this.statuses = this.statuses.filter((s) => !(s.type === 'isolation' && s.pid === pid && s.turnNo < this.turnNo));
      this.turnId = null;
    }

    // ------------------------------------------------ validation helpers (used by client too)
    canPlay(pid, card) {
      const def = CARDS[card.key]; if (!def) return false;
      const p = this.P(pid); const king = pid === this.kingId;
      if (king !== (def.deck === 'king')) return false;
      if (def.betrayal || def.reaction) return false;
      switch (card.key) {
        case 'divineRight': return this.round >= 3 && p.gold <= 300;
        case 'peoplesChampion': return this.round === 4;
        case 'icarus': return p.gold >= 100 * this.otherNobles(pid).length;
        default: return true;
      }
    }
    canBetray(pid, card) {
      if (!card || !CARDS[card.key].betrayal) return false;
      if (pid === this.kingId || this.round < 2 || this.over) return false;
      if (!this.prompt || !this.prompt.interruptible) return false;
      if (!this.P(pid).hand.find((c) => c.uid === card.uid)) return false;
      if (card.key === 'betrayal') return this.otherNobles(pid).length > 0;
      return !!this.kingId;
    }

    // ------------------------------------------------ card resolution (returns true to keep card off discard)
    *resolveCard(pid, card, option) {
      const g = this; const k = card.key; const me = this.P(pid);
      const opt = option || (CARDS[k].options ? CARDS[k].options[0].id : null);
      switch (k) {
        // ---------------- noble cards
        case 'actors': {
          if (opt === 'thank') { this.announce('Actors', 'Everyone must thank the King for their glorious rule, however horrible and cruel it might have been.', 'social'); }
          else { const t = yield* this.choosePlayer(pid, this.others(pid), 'Who must everyone laugh at?'); if (t) this.announce('Actors', `Everyone must laugh at ${this.name(t)}.`, 'social', { target: t }); }
          return false;
        }
        case 'allies': {
          const t = yield* this.choosePlayer(pid, this.otherNobles(pid), 'Pick a noble'); if (!t) return false;
          const c = yield* this.chooseOption(t, `${me.name} played Allies. You decide their fate.`, [{ id: 'gain', label: `${me.name} gains 100` }, { id: 'lose', label: `${me.name} loses 200` }], { context: 'allies' });
          if (c === 'lose') { this.announce('Allies', `${this.name(t)} decides ${me.name} loses 200.`, 'loss'); this.lose(pid, 200, 'Allies'); }
          else { this.announce('Allies', `${this.name(t)} is a true ally.`, 'gold'); this.gain(pid, 100, 'Allies'); }
          return false;
        }
        case 'badBlood': {
          // two OTHER nobles: you profit from someone else's feud, never your own (a house rule for this adaptation)
          const others = this.nobles().filter((x) => x !== pid);
          const a = yield* this.choosePlayer(pid, others, 'Bad Blood: pick the first noble'); if (!a) return false;
          const b = yield* this.choosePlayer(pid, others.filter((x) => x !== a), `Bad Blood: pick who ${this.name(a)} is feuding with`); if (!b) return false;
          this.statuses.push({ type: 'badBlood', holder: pid, a, b, id: 's' + (++this.seq) });
          this.announce('Bad Blood', `${this.name(a)} and ${this.name(b)} are feuding. ${me.name} earns 200 every round until one pays the other 200.`, 'social');
          return false;
        }
        case 'beggarsBlessing': {
          const poor = this.nobles().filter((x) => this.P(x).gold <= 300);
          this.announce("Beggar's Blessing", poor.length ? poor.map((x) => this.name(x)).join(', ') + (poor.length === 1 ? ' receives 200.' : ' each receive 200.') : 'No noble is poor enough.', 'gold');
          for (const x of poor) this.gain(x, 200, "Beggar's Blessing");
          return false;
        }
        case 'councilMeeting': {
          if (opt === 'draw') { this.announce('Council Meeting', `${me.name} draws two cards — and must now praise the King.`, 'social'); this.drawNoble(pid, 2); return false; }
          const voters = this.others(pid);
          const r = yield* this.vote(voters, `${me.name} calls a Council Meeting: take 100 from the King?`, [{ id: 'yes', label: 'Yes' }, { id: 'no', label: 'No' }]);
          const nos = voters.filter((x) => r[x] !== 'yes');
          if (!nos.length) { this.announce('Council Meeting', 'Unanimous! The council takes from the King.', 'gold'); this.take(this.kingId, pid, 100, { by: pid }); }
          else { this.announce('Council Meeting', `${nos.map((x) => this.name(x)).join(', ')} voted no.`, 'loss'); this.lose(pid, 100, 'Council Meeting'); }
          return false;
        }
        case 'divineRight': {
          const v = yield* this.roll1(pid, 'Divine Right — roll 5 or 6 for 1200 gold');
          if (v >= 5) { this.announce('Divine Right', `${me.name} is blessed by the heavens!`, 'gold'); this.gain(pid, 1200, 'Divine Right'); }
          else this.announce('Divine Right', 'The heavens are silent.', 'dim');
          return false;
        }
        case 'grudge': {
          const judge = yield* this.choosePlayer(pid, this.others(pid), 'Grudge: who must agree?'); if (!judge) return false;
          const victim = yield* this.choosePlayer(pid, this.otherNobles(pid), 'Grudge: whose 200 gold do you want?'); if (!victim) return false;
          const c = yield* this.chooseOption(judge, `${me.name} wants to take 200 from ${this.name(victim)}. Do you agree?`, [{ id: 'agree', label: 'Agree' }, { id: 'refuse', label: 'Disagree' }], { context: 'grudge' });
          if (c === 'agree') { this.announce('Grudge', `${this.name(judge)} agrees.`, 'gold'); this.take(victim, pid, 200, { by: pid }); }
          else { this.announce('Grudge', `${this.name(judge)} refuses.`, 'loss'); this.lose(pid, 100, 'Grudge'); }
          return false;
        }
        case 'helpingHand': case 'kHelpingHand': {
          if (k === 'helpingHand') this.drawNoble(pid, 2); else this.drawKing(pid, 2);
          this.playsLeft += 1; this.announce('Helping Hand', `${me.name} draws two and gains an extra play.`, 'info');
          return false;
        }
        case 'hindsight': case 'scout': {
          const t = yield* this.choosePlayer(pid, k === 'scout' ? this.otherNobles(pid).concat([pid]).filter((x) => x !== this.kingId) : this.nobles(), k === 'scout' ? 'Scout: who will be King by the end of next round?' : 'Hindsight: who will play Betrayal before the end of next round?');
          if (!t) return false;
          this.statuses.push({ type: 'bet', kind: k, holder: pid, backed: t, deadline: Math.min(4, this.round + 1), card, id: 's' + (++this.seq) });
          this.announce(CARDS[k].name, `${me.name} backs ${this.name(t)}.`, 'info');
          return true;
        }
        case 'icarus': {
          const v = yield* this.roll1(pid, 'Icarus — roll 4–6 to fly');
          const ns = this.otherNobles(pid);
          if (v >= 4) { this.announce('Icarus', `${me.name} soars! Every noble pays 100.`, 'gold'); for (const x of ns) this.take(x, pid, 100, { by: pid }); }
          else { this.announce('Icarus', `${me.name} flew too close to the sun.`, 'loss'); for (const x of ns) this.pay(pid, x, 100, 'Icarus'); }
          return false;
        }
        case 'indebted': {
          const t = yield* this.choosePlayer(pid, this.otherNobles(pid), 'Indebted: who will owe you?'); if (!t) return false;
          const v = yield* this.roll1(pid, `Indebted — roll 3–6 to chain ${this.name(t)}`);
          if (v >= 3) { this.statuses.push({ type: 'indebted', creditor: pid, debtor: t, id: 's' + (++this.seq) }); this.announce('Indebted', `${this.name(t)} owes ${me.name} 100 every round until someone pays 200 to free them.`, 'loss'); }
          else this.announce('Indebted', 'The chains slip.', 'dim');
          return false;
        }
        case 'isolation': {
          this.statuses = this.statuses.filter((s) => !(s.type === 'isolation' && s.pid === pid));
          this.statuses.push({ type: 'isolation', pid, mode: opt, turnNo: this.turnNo, id: 's' + (++this.seq) });
          this.announce('Isolation', opt === 'look' ? `No one may look at ${me.name}'s cards.` : `No one may take ${me.name}'s gold (except by Betrayal).`, 'info');
          return false;
        }
        case 'knight': {
          me.knights.push({ card, hidden: false, by: pid }); this.emit({ type: 'knight', pid });
          this.say(`${me.name} places a card face down — a Knight?`, 'info');
          return true;
        }
        case 'loyalty': {
          if (opt === 'choose') {
            const t = yield* this.choosePlayer(pid, this.others(pid), 'Loyalty: pick a player'); if (!t) return false;
            const c = yield* this.chooseOption(t, `${me.name} played Loyalty on you`, [{ id: 'pay', label: `Pay ${me.name} 100` }, { id: 'king', label: 'Make the King pay' }], { context: 'loyalty' });
            if (c === 'pay' || t === this.kingId) this.pay(t, pid, 100, 'Loyalty'); else this.pay(this.kingId, pid, 100, 'Loyalty');
          } else {
            const t = yield* this.choosePlayer(pid, this.nobles(), 'Who must pledge loyalty to the King?'); if (!t) return false;
            this.pay(t, this.kingId, 100, 'Loyalty');
            this.announce('Loyalty', `${this.name(t)} must pledge their loyalty to King ${this.name(this.kingId)}.`, 'social', { target: t });
          }
          return false;
        }
        case 'meatForMeat': {
          const t = yield* this.choosePlayer(pid, this.otherNobles(pid), 'Meat for Meat: challenge a noble'); if (!t) return false;
          const r = yield* this.rollOff(pid, t, `Meat for Meat — ${me.name} vs ${this.name(t)}`);
          if (r.winner === pid) this.take(t, pid, 200, { by: pid }); else this.announce('Meat for Meat', `${this.name(t)} holds firm.`, 'dim');
          return false;
        }
        case 'peoplesChampion': {
          const champ = yield* this.choosePlayer(pid, this.nobles(), "People's Champion: nominate a noble for King"); if (!champ) return false;
          const voters = this.nobles().filter((x) => x !== pid && x !== champ);
          const r = yield* this.vote(voters, `Crown ${this.name(champ)} as the People's Champion?`, [{ id: 'yes', label: 'Agree' }, { id: 'no', label: 'Refuse' }]);
          if (voters.some((x) => r[x] !== 'yes')) { this.announce("People's Champion", 'The nobles are divided. No challenge.', 'dim'); return false; }
          const ro = yield* this.rollOff(champ, this.kingId, `${this.name(champ)} challenges the King!`);
          if (ro.winner === champ) { this.announce("People's Champion", `${this.name(champ)} takes the throne!`, 'crown'); this.makeKing(champ, { swap: true }); }
          else this.announce("People's Champion", 'The King repels the challenge.', 'dim');
          return false;
        }
        case 'royalBomb': {
          this.emit({ type: 'bomb' });
          this.announce('Royal Bomb', 'Every noble loses 800 gold!', 'bomb');
          for (const x of this.nobles()) this.lose(x, 800, 'Royal Bomb');
          return false;
        }
        case 'shadowDeal': {
          const t = yield* this.choosePlayer(pid, this.others(pid), 'Shadow Deal: who receives gold?'); if (!t) return false;
          const a = yield* this.chooseOption(pid, `How much for ${this.name(t)}?`, [{ id: '100', label: '100' }, { id: '200', label: '200' }]);
          this.gain(t, a === '200' ? 200 : 100, 'Shadow Deal');
          return false;
        }
        case 'subRosa': case 'kSubRosa': {
          const king = k === 'kSubRosa';
          const targets = king ? this.nobles().filter((x) => x !== pid) : this.others(pid);
          const t = yield* this.choosePlayer(pid, targets, 'Sub Rosa: spy on whom?'); if (!t) return false;
          const tp = this.P(t);
          const isolated = this.statuses.some((s) => s.type === 'isolation' && s.pid === t && s.mode === 'look');
          let mode = 'hand';
          if (!king && tp.knights.length) {
            mode = yield* this.chooseOption(pid, `Look at ${tp.name}'s…`, [{ id: 'hand', label: 'Hand', disabled: isolated }, { id: 'knight', label: 'A face-down Knight' }]);
          }
          if (mode === 'hand' && isolated) { this.announce('Isolated', `${tp.name}'s hand is hidden.`, 'block'); }
          else if (mode === 'hand') {
            this.kingsEyeCheck(t, pid, 'spied on');
            this.emit({ type: 'peek', pid, target: t });
            yield* this.reveal(pid, t === this.kingId ? tp.kingHand : tp.hand, `${tp.name}'s hand`);
          } else {
            const kn = tp.knights[rnd(tp.knights.length)];
            this.emit({ type: 'peek', pid, target: t, knight: true });
            yield* this.reveal(pid, [kn.card], `${tp.name}'s face-down card`, { note: kn.card.key === 'knight' || kn.card.key === 'kKnight' ? 'A real Knight.' : 'A bluff!' });
          }
          const v = yield* this.roll1(pid, king ? 'Roll 4+ to discard one of their cards' : 'Roll 4+ to steal a card');
          if (v < 4) { this.announce('Sub Rosa', 'Nothing more.', 'dim'); return false; }
          const pool = tp.hand.filter((c) => c.key !== 'royalBomb');
          if (!pool.length) { if (t === this.kingId) this.announce('Sub Rosa', "Crown cards can't be stolen.", 'dim'); return false; }
          let uid;
          if (mode === 'hand' && !isolated) uid = yield* this.chooseCard(pid, pool, king ? `Discard one of ${tp.name}'s cards` : `Take one of ${tp.name}'s cards`);
          if (!uid) uid = pick(pool).uid;
          const c = this.removeFromHand(t, uid); if (!c) return false;
          if (king) { this.discard(c); this.announce('Sub Rosa', `The King discards one of ${tp.name}'s cards.`, 'loss'); this.emit({ type: 'cardDiscard', pid: t }); }
          else { me.hand.push(c); this.announce('Sub Rosa', `${me.name} steals a card from ${tp.name}.`, 'loss'); this.emit({ type: 'cardSteal', from: t, to: pid }); }
          return false;
        }
        case 'subsidies': {
          this.announce('Subsidies', 'The bank props up the poor.', 'gold');
          for (const x of this.nobles()) { const gd = this.P(x).gold; const amt = gd === 0 ? 300 : gd <= 300 ? 200 : gd <= 500 ? 100 : 0; if (amt) this.gain(x, amt, 'Subsidies'); }
          return false;
        }
        case 'suppressRebellion': {
          const v = yield* this.roll1(this.kingId, `Suppress Rebellion — King, roll! 1–3 rewards the nobles`);
          if (v <= 3) { this.announce('Suppress Rebellion', 'The King rolls pathetically!', 'gold'); this.gain(pid, 200, 'Suppress Rebellion'); for (const x of this.otherNobles(pid)) this.gain(x, 100, 'Suppress Rebellion'); }
          else this.announce('Suppress Rebellion', 'The rebellion is crushed.', 'dim');
          return false;
        }
        case 'tithe': {
          const t = yield* this.choosePlayer(pid, this.others(pid), 'Tithe: who decides?'); if (!t) return false;
          const n = yield* this.choosePlayer(t, this.otherNobles(pid), `${me.name}'s Tithe: pick a noble to give them 100`, { context: 'tithe' });
          if (n) this.take(n, pid, 100, { by: pid });
          return false;
        }
        case 'unprotected': {
          const v = yield* this.roll1(pid, 'Unprotected — roll 5–6 to strip all knights');
          if (v >= 5) {
            let n = 0; for (const p of this.players) if (p.id !== pid) { for (const kn of p.knights) { this.discard(kn.card); n++; } p.knights = []; }
            this.emit({ type: 'unprotected', pid }); this.announce('Unprotected', `${n} face-down card${n === 1 ? '' : 's'} swept away.`, 'loss');
          } else this.announce('Unprotected', 'The knights stand firm.', 'dim');
          return false;
        }
        case 'wrath': {
          if (opt === 'sacrifice') {
            const t = yield* this.choosePlayer(pid, this.otherNobles(pid), 'Wrath: who loses 300?'); if (!t) return false;
            this.lose(pid, 100, 'Wrath'); this.lose(t, 300, 'Wrath');
          } else {
            const t = yield* this.choosePlayer(pid, this.others(pid), 'Wrath: who loses 100?'); if (!t) return false;
            this.lose(t, 100, 'Wrath');
          }
          return false;
        }

        // ---------------- king cards
        case 'blackPlague': {
          const ns = this.seatOrderFrom(pid, this.dir).filter((x) => x !== pid);
          this.emit({ type: 'plague' });
          const r = yield* this.rollDice(ns, 'Black Plague — every noble rolls');
          for (let i = 0; i < ns.length; i += 2) {
            const a = ns[i], b = ns[i + 1];
            if (b === undefined) { if (r[a] === 1) this.lose(a, 200, 'Black Plague'); }
            else if (r[a] === 1 || r[b] === 1) { this.lose(a, 200, 'Black Plague'); this.lose(b, 200, 'Black Plague'); }
          }
          return false;
        }
        case 'eyeForEye': {
          const t = yield* this.choosePlayer(pid, this.others(pid), 'Eye for an Eye: who loses 300?'); if (!t) return false;
          this.lose(pid, 100, 'Eye for an Eye'); this.lose(t, 300, 'Eye for an Eye');
          return false;
        }
        case 'bendKnee': {
          const t = yield* this.choosePlayer(pid, this.others(pid), 'Who must bend the knee?'); if (!t) return false;
          const c = yield* this.chooseOption(t, `King ${me.name} demands you thank them for everything they've done for you.`, [{ id: 'thank', label: 'Thank the King' }, { id: 'refuse', label: 'Refuse (pay 300)', disabled: this.P(t).gold < 300 }], { context: 'bendKnee' });
          if (c === 'refuse' && this.P(t).gold >= 300) { this.announce('Bend the Knee', `${this.name(t)} refuses to kneel!`, 'loss'); this.lose(t, 300, 'refused to kneel'); }
          else this.announce('Bend the Knee', `${this.name(t)} must now thank the King for everything.`, 'social', { target: t });
          return false;
        }
        case 'kKnight': {
          const t = yield* this.choosePlayer(pid, this.others(pid), 'Place a Knight to protect…'); if (!t) return false;
          this.P(t).knights.push({ card, hidden: true, by: pid, fromKing: true }); this.emit({ type: 'knight', pid: t, from: pid });
          this.say(`The King places a card face down in front of ${this.name(t)} — a Knight?`, 'info');
          return true;
        }
        case 'anchor': {
          const a = yield* this.choosePlayer(pid, this.others(pid), 'Anchor: who must choose?'); if (!a) return false;
          const b = yield* this.choosePlayer(pid, this.others(pid).filter((x) => x !== a), `Anchor: who would pay you 100 if ${this.name(a)} lets them?`); if (!b) return false;
          const c = yield* this.chooseOption(a, `Anchor: lose 200 to the bank, or let ${this.name(b)} lose 100 to the King?`, [{ id: 'self', label: 'I lose 200' }, { id: 'other', label: `${this.name(b)} pays 100` }], { context: 'anchor' });
          if (c === 'other') this.pay(b, pid, 100, 'Anchor'); else this.lose(a, 200, 'Anchor');
          return false;
        }
        case 'loyalDog': {
          const t = yield* this.choosePlayer(pid, this.others(pid), 'Loyal Dog: reward whom?'); if (!t) return false;
          const a = yield* this.chooseOption(pid, `How much for ${this.name(t)}?`, [{ id: '100', label: '100' }, { id: '200', label: '200' }, { id: '300', label: '300' }]);
          this.gain(t, parseInt(a || '100', 10), 'Loyal Dog');
          this.announce('Loyal Dog', `${this.name(t)} must say: "Thank you my king, I pledge my loyalty to you my king."`, 'social', { target: t });
          return false;
        }
        case 'madKing': {
          this.emit({ type: 'madKing' });
          const all = this.players.map((p) => p.id);
          const r = yield* this.rollDice(all, 'Mad King — everyone rolls. A 1 costs dearly.');
          for (const x of all) if (r[x] === 1) this.lose(x, x === pid ? 500 : 300, 'Mad King');
          return false;
        }
        case 'debtCollector': {
          // Official FAQ: the King can't be picked; only nobles.
          const t = yield* this.choosePlayer(pid, this.nobles().filter((x) => x !== pid), 'Debt Collector: pick a noble'); if (!t) return false;
          const v = yield* this.choosePlayer(t, this.nobles().filter((x) => x !== t), 'Debt Collector: pick another noble to lose 200', { context: 'debtCollector' });
          if (v) this.lose(v, 200, 'Debt Collector');
          return false;
        }
        case 'royalParrot': {
          const t = yield* this.choosePlayer(pid, this.others(pid), 'Royal Parrot: who squawks?'); if (!t) return false;
          let line = yield* this.textPrompt(pid, `What must ${this.name(t)} repeat in a high-pitched voice?`);
          line = String(line || pick(PARROT_LINES)).slice(0, 120);
          const c = yield* this.chooseOption(t, `Pay 100, then squeak: "${line}"`, [{ id: 'comply', label: 'Squawk (pay 100)' }, { id: 'refuse', label: 'Refuse (pay 300)' }], { context: 'parrot' });
          if (c === 'refuse') { this.lose(t, 300, 'refused the Parrot'); }
          else { this.lose(t, 100, 'Royal Parrot'); this.announce('Royal Parrot', `${this.name(t)} squeaks: "${line}"`, 'social', { target: t }); }
          return false;
        }
        case 'shiftingTides': {
          const a = yield* this.choosePlayer(pid, this.nobles(), 'Shifting Tides: first noble'); if (!a) return false;
          const b = yield* this.choosePlayer(pid, this.nobles().filter((x) => x !== a), 'Shifting Tides: second noble'); if (!b) return false;
          this.statuses.push({ type: 'tides', a, b, by: pid, id: 's' + (++this.seq) });
          this.announce('Shifting Tides', `${this.name(a)} and ${this.name(b)} can only take gold from each other.`, 'info');
          return false;
        }
        case 'snakes': {
          const t = yield* this.choosePlayer(pid, this.others(pid), 'Snakes: name the accused'); if (!t) return false;
          this.announce('Snakes', `The King accuses ${this.name(t)}. Raise a hand to condemn them.`, 'social', { target: t });
          const voters = this.nobles().filter((x) => x !== t);
          const r = yield* this.vote(voters, `Condemn ${this.name(t)}? One raised hand costs them 300.`, [{ id: 'raise', label: 'Raise hand' }, { id: 'keep', label: 'Keep hand down' }]);
          const raised = voters.filter((x) => r[x] === 'raise');
          if (raised.length) { this.announce('Snakes', `${raised.map((x) => this.name(x)).join(', ')} raised a hand.`, 'loss'); this.lose(t, 300, 'Snakes'); }
          else this.announce('Snakes', 'No hand was raised.', 'dim');
          return false;
        }
        case 'scapegoat': {
          const ns = this.nobles();
          const byVoter = {}; for (const v of ns) byVoter[v] = ns.filter((x) => x !== v).map((x) => ({ id: x, label: this.name(x), player: x }));
          const r = yield* this.vote(ns, 'Scapegoat — vote for a noble to lose 300', null, { optionsBy: byVoter });
          const tally = {}; for (const v of ns) if (r[v]) tally[r[v]] = (tally[r[v]] || 0) + 1;
          const max = Math.max(0, ...Object.values(tally));
          let top = Object.keys(tally).filter((x) => tally[x] === max);
          if (!top.length) top = ns.slice();
          while (top.length > 1) {
            this.announce('Scapegoat', `Tie between ${top.map((x) => this.name(x)).join(', ')} — lowest roll loses.`, 'dim');
            const rr = yield* this.rollDice(top, 'Scapegoat tie — lowest roll is the scapegoat');
            const mn = Math.min(...top.map((x) => rr[x])); top = top.filter((x) => rr[x] === mn);
          }
          this.announce('Scapegoat', `${this.name(top[0])} is the scapegoat.`, 'loss', { target: top[0] });
          this.lose(top[0], 300, 'Scapegoat');
          return false;
        }
        case 'kingsEye': {
          const t = yield* this.choosePlayer(pid, this.others(pid), "King's Eye: protect whom?"); if (!t) return false;
          this.statuses = this.statuses.filter((s) => !(s.type === 'kingsEye' && s.pid === t));
          this.statuses.push({ type: 'kingsEye', pid: t, by: pid, id: 's' + (++this.seq) });
          this.announce("King's Eye", `${this.name(t)} is under the King's protection.`, 'info');
          return false;
        }
        case 'weRideTogether': {
          const a = yield* this.choosePlayer(pid, this.others(pid), 'We Ride Together: first rider'); if (!a) return false;
          const b = yield* this.choosePlayer(pid, this.others(pid).filter((x) => x !== a), 'We Ride Together: second rider'); if (!b) return false;
          const ro = yield* this.rollOff(a, b, `We Ride Together — ${this.name(a)} vs ${this.name(b)}`);
          const r = yield* this.vote([a, b], `${this.name(ro.loser)} rolled lower. Split the loss (100 each) instead?`, [{ id: 'split', label: 'Split 100 each' }, { id: 'no', label: 'No deal' }]);
          if (r[a] === 'split' && r[b] === 'split') { this.announce('We Ride Together', 'They share the burden.', 'info'); this.lose(a, 100, 'We Ride Together'); this.lose(b, 100, 'We Ride Together'); }
          else this.lose(ro.loser, 200, 'We Ride Together');
          return false;
        }
      }
      return false;
    }

    // ------------------------------------------------ betrayal (interrupt)
    *betrayalFlow(pid, card, target) {
      const me = this.P(pid);
      const isKingB = card.key === 'betrayKing';
      if (isKingB) target = this.kingId;
      this.lastCard = { key: card.key, by: pid };
      this.emit({ type: 'betray', pid, target, key: card.key }); this.st(pid).betrayals++;
      this.announce(isKingB ? 'Betray the King' : 'Betrayal', isKingB ? `${me.name} moves against King ${this.name(target)}! Two players must support it.` : `${me.name} betrays ${this.name(target)}! Another noble must support it.`, 'betray', { pid, target });
      // hindsight bets
      if (!isKingB) for (const s of this.statuses.filter((s) => s.type === 'bet' && s.kind === 'hindsight' && s.backed === pid)) {
        this.statuses.splice(this.statuses.indexOf(s), 1); this.discard(s.card);
        this.announce('Hindsight', `${this.name(s.holder)} called it!`, 'gold'); this.gain(s.holder, 300, 'Hindsight');
      }
      const need = isKingB ? 2 : 1;
      const eligible = isKingB ? this.players.map((p) => p.id).filter((x) => x !== pid && x !== target) : this.nobles().filter((x) => x !== pid && x !== target);
      const sup = eligible.length ? yield { kind: 'support', waiting: eligible.slice(), title: isKingB ? `Support ${me.name} against the King?` : `Support ${me.name}'s betrayal of ${this.name(target)}?`, need, betrayer: pid, target, cardKey: card.key, timeout: T.support } : {};
      const supporters = Object.keys(sup).filter((x) => sup[x] === 'support');
      this.discard(card);
      if (supporters.length < need) { this.announce('No support', `The ${isKingB ? 'rebellion' : 'betrayal'} fizzles.`, 'dim'); this.emit({ type: 'fizzle', pid }); return; }
      for (const x of supporters) this.st(x).supported++;
      this.say(`${supporters.map((x) => this.name(x)).join(' & ')} ${supporters.length > 1 ? 'support' : 'supports'} it.`, 'betray');
      if (!isKingB) {
        const tp = this.P(target);
        if (tp.knights.length) {
          let idx = 0;
          if (tp.knights.length > 1) {
            const opts = tp.knights.map((kn, i) => ({ id: String(i), label: kn.hidden ? 'Card placed by the King' : CARDS[kn.card.key].name }));
            const c = yield* this.chooseOption(target, 'Flip which face-down card?', opts, { context: 'flipKnight' });
            idx = Math.max(0, Math.min(tp.knights.length - 1, parseInt(c || '0', 10)));
          }
          const kn = tp.knights.splice(idx, 1)[0]; this.discard(kn.card);
          const real = kn.card.key === 'knight' || kn.card.key === 'kKnight';
          this.emit({ type: 'flip', pid: target, key: kn.card.key, real });
          if (real) { this.st(target).blocks++; this.announce('Knight!', `${tp.name}'s Knight blocks the betrayal.`, 'block'); return; }
          this.st(target).bluffsCaught++;
          this.announce('Bluff!', `${tp.name}'s "Knight" was ${CARDS[kn.card.key].name}.`, 'betray');
        }
        this.emit({ type: 'heist', from: target, to: pid });
        const got = this.take(target, pid, tp.gold, { by: pid, betrayal: true, why: 'Betrayal' });
        this.st(pid).betrayWins++; this.st(pid).stolen += got; this.st(target).robbed++; this.st(target).lostToBetrayal += got;
        this.checkCrown();
        return;
      }
      // Betray the King — King Maker window
      const holders = this.players.filter((p) => p.hand.some((c) => c.key === 'kingMaker')).map((p) => p.id);
      let mods = [];
      if (holders.length) {
        const r = yield { kind: 'reaction', waiting: holders, title: 'King Maker: back a side?', options: [{ id: 'support', label: 'Support the King (+1)' }, { id: 'oppose', label: 'Oppose the King (−1)' }, { id: 'pass', label: 'Stay out' }], timeout: T.reaction, betrayer: pid };
        for (const h of holders) if (r[h] === 'support' || r[h] === 'oppose') {
          const km = this.P(h).hand.find((c) => c.key === 'kingMaker'); if (!km) continue;
          this.removeFromHand(h, km.uid); this.discard(km);
          mods.push({ pid: h, side: r[h] === 'support' ? 1 : -1 });
          this.emit({ type: 'play', pid: h, key: 'kingMaker' });
          this.announce('King Maker', `${this.name(h)} ${r[h] === 'support' ? 'supports' : 'opposes'} the King.`, 'info');
        }
      }
      const raw = yield* this.roll1(this.kingId, 'Betray the King — King, roll! 4–6 keeps your crown', { mods: mods.reduce((a, m) => a + m.side, 0) });
      const total = raw + mods.reduce((a, m) => a + m.side, 0);
      if (total <= 3) {
        this.announce('The King falls!', `${me.name} seizes the crown (roll ${total}).`, 'crown');
        for (const m of mods) if (m.side === 1) this.lose(m.pid, 300, 'King Maker');
        this.st(pid).betrayWins++; this.st(pid).rebellions++;
        this.makeKing(pid, { swap: true });
      } else {
        this.announce('The King endures', `Roll ${total}. The King gains 200.`, 'crown');
        this.gain(this.kingId, 200, 'survived a rebellion');
        for (const m of mods) if (m.side === -1) this.lose(m.pid, 300, 'King Maker');
      }
      this.checkCrown();
    }

    makeKing(pid, { swap, first } = {}) {
      const old = this.kingId; const np = this.P(pid);
      const bomb = np.hand.findIndex((c) => c.key === 'royalBomb'); if (bomb >= 0) { this.discard(np.hand.splice(bomb, 1)[0]); this.say('The Royal Bomb is defused by the crown.', 'dim'); }
      if (old && swap) { const op = this.P(old); const g1 = op.gold, g2 = np.gold; op.gold = g2; np.gold = g1; this.noteGold(old, g1); this.noteGold(pid, g2); this.emit({ type: 'swapGold', a: old, b: pid }); this.say(`${op.name} and ${np.name} swap gold.`, 'gold'); }
      if (old) {
        // the two swap cards: the new King takes the crown cards, the old King takes the noble cards
        const op = this.P(old); const crown = op.kingHand;
        op.kingHand = []; op.hand = op.hand.concat(np.hand); np.hand = []; np.kingHand = crown;
        this.emit({ type: 'swapCards', a: old, b: pid });
        if (!np.kingHand.length) this.drawKing(pid, KING_START);
        // ...and seats: the new King sits in the King's chair, the old King takes the noble's seat
        const si = op.seat, sj = np.seat; this.players[si] = np; this.players[sj] = op; np.seat = si; op.seat = sj;
        this.emit({ type: 'swapSeats', a: old, b: pid });
      } else {
        for (const c of np.hand) this.discard(c); np.hand = [];
        this.drawKing(pid, KING_START);
      }
      this.kingId = pid;
      this.emit({ type: 'crown', from: old || null, to: pid }); if (old && !first) this.st(pid).seized++;
      if (!first) this.say(`${np.name} is the new King.`, 'crown'); else this.announce('A King is crowned', `${np.name} takes the throne.`, 'crown', { target: pid });
      // become-king cleanup
      // Knights stay where they lie. The old King, who now sits in that seat, inherits them but can't check
      // whether they're real (official FAQ). On the very first crowning there is no one to inherit them.
      if (old && old !== pid) { const op = this.P(old); for (const kn of np.knights) op.knights.push({ card: kn.card, hidden: true, by: kn.by, fromKing: kn.fromKing }); }
      else for (const kn of np.knights) this.discard(kn.card);
      np.knights = [];
      if (this.offers) for (const o of this.offers.filter((o) => [o.from, o.to].includes(pid) || [o.from, o.to].includes(old))) { this.offers.splice(this.offers.indexOf(o), 1); this.emit({ type: 'offerGone', id: o.id }); }
      this.statuses = this.statuses.filter((s) => {
        if (s.type === 'badBlood' && s.holder === pid) return false;
        if (s.type === 'indebted' && (s.creditor === pid || s.debtor === pid)) return false;
        if (s.type === 'isolation' && s.pid === pid) return false;
        if (s.type === 'tides' && (s.a === pid || s.b === pid)) return false;
        if (s.type === 'bet' && s.kind === 'scout' && s.backed === pid) { this.discard(s.card); this.announce('Scout', `${this.name(s.holder)} foresaw it!`, 'gold'); this.gain(s.holder, 300, 'Scout'); return false; }
        if (s.type === 'bet' && s.holder === pid) { this.discard(s.card); return false; }
        return true;
      });
    }

    // ------------------------------------------------ engine core
    _advance(value) {
      for (;;) {
        const top = this.stack[this.stack.length - 1];
        if (!top) { this.prompt = null; return; }
        let r;
        try { r = top.gen.next(value); }
        catch (e) { console.error('[engine] effect error', e); this.say('Something went wrong resolving that card; skipping.', 'dim'); r = { done: true }; }
        if (r.done) {
          this.stack.pop();
          if (top.interrupt) {
            const s = top.saved;
            // the crown changed hands during the interruption: that player's turn is over
            if (s && s.kind === 'turn' && (s.waiting[0] === this.kingId) !== s.wasKing) { this.prompt = s; s.answers[s.waiting[0]] = { action: 'end' }; this._resolvePrompt(); return; }
            this._setPrompt(s, true); return;
          }
          value = r.value; continue;
        }
        this._setPrompt(r.value); return;
      }
    }
    _setPrompt(p, resumed) {
      if (!p) { this.prompt = null; return; }
      if (!resumed) {
        p.id = ++this.promptSeq; p.answers = {};
        p.waiting = (p.waiting || []).filter((x) => this.P(x));
        const secs = (p.timeout || 30) * (this.opts.timeScale || 1);
        p.deadline = Date.now() + secs * 1000;
        p.duration = secs * 1000;
        if (p.kind === 'turn') p.playsLeft = this.playsLeft;
        if (!p.waiting.length) { // nobody to ask
          this.prompt = p; this._resolvePrompt(); return;
        }
      } else {
        // resumed after an interrupt — extend deadlines a bit so nobody loses their turn
        const extra = p.kind === 'negotiation' ? 0 : 20000;
        p.deadline = Math.max(p.deadline, Date.now() + extra);
        if (p.kind === 'turn') p.playsLeft = this.playsLeft;
      }
      this.prompt = p;
    }
    _isComplete(p) {
      if (p.kind === 'support') {
        const sup = Object.values(p.answers).filter((v) => v === 'support').length;
        if (sup >= p.need) return true;
      }
      if (p.kind === 'negotiation') return p.waiting.every((x) => p.answers[x] === 'skip');
      return p.waiting.every((x) => x in p.answers);
    }
    _resolvePrompt() {
      const p = this.prompt; if (!p) return;
      const result = p.kind === 'turn' ? p.answers[p.waiting[0]] : p.answers;
      this.prompt = null;
      this._advance(result);
    }

    // default answers (timeouts / bots use similar logic)
    defaultAnswer(pid, p) {
      switch (p.kind) {
        case 'turn': return { action: 'end' };
        case 'roll': return 'roll';
        case 'crownDraw': return 'flip';
        case 'choosePlayer': return pick(p.options);
        case 'chooseOption': { const en = p.options.filter((o) => !o.disabled); return (en[0] || p.options[0]).id; }
        case 'vote': { const opts = p.optionsBy ? p.optionsBy[pid] : p.options; return opts && opts.length ? (p.optionsBy ? pick(opts).id : opts[opts.length - 1].id) : null; }
        case 'support': return 'decline';
        case 'reaction': return 'pass';
        case 'reveal': return 'ok';
        case 'chooseCard': return pick(p.cards).uid;
        case 'text': return pick(PARROT_LINES);
        case 'negotiation': return 'skip';
      }
      return null;
    }

    _timeout(promptId) {
      const p = this.prompt; if (!p || p.id !== promptId || this.over) return false;
      if (p.kind === 'negotiation') { this._resolvePrompt(); return true; }
      for (const x of p.waiting) if (!(x in p.answers)) this._answer(x, p, this.defaultAnswer(x, p), true);
      if (this.prompt === p) this._resolvePrompt();
      return true;
    }

    _answer(pid, p, value, auto) {
      if (p.kind === 'roll') {
        const v = d6(); p.answers[pid] = v;
        this.emit({ type: 'roll', pid, value: v, promptId: p.id, mods: p.mods || 0 });
        this.say(`${this.name(pid)} rolls ${v}${p.mods ? ` (${p.mods > 0 ? '+' : ''}${p.mods})` : ''}.`, 'roll');
        return true;
      }
      if (p.kind === 'crownDraw') {
        const crown = pid === p.holder; p.answers[pid] = crown ? 'crown' : 'gold';
        this.emit({ type: 'crownFlip', pid, crown, promptId: p.id });
        this.say(crown ? `${this.name(pid)} turns over the King card!` : `${this.name(pid)} turns over a noble card.`, crown ? 'crown' : 'dim');
        return true;
      }
      p.answers[pid] = value;
      if (p.kind === 'support' && value === 'support') { this.emit({ type: 'support', pid, betrayer: p.betrayer }); }
      if (p.kind === 'vote' && !p.secret) this.emit({ type: 'voted', pid });
      return true;
    }

    // ------------------------------------------------ public action API
    // returns {ok, error}
    _act(pid, a) {
      if (this.over) return { ok: false, error: 'Game over' };
      const me = this.P(pid); if (!me || !a) return { ok: false, error: 'Unknown player' };
      const p = this.prompt;

      // ---- out-of-turn actions
      if (a.type === 'betray') {
        const card = me.hand.find((c) => c.uid === a.uid);
        if (!this.canBetray(pid, card)) return { ok: false, error: "You can't play that now" };
        let target = a.target;
        if (card.key === 'betrayal' && !(this.otherNobles(pid).includes(target))) return { ok: false, error: 'Pick a noble to betray' };
        this.removeFromHand(pid, card.uid);
        const saved = this.prompt; this.prompt = null;
        this.stack.push({ gen: this.betrayalFlow(pid, card, target), interrupt: true, saved });
        this._advance(undefined);
        return { ok: true };
      }
      const quiet = !p || p.interruptible;
      if ((a.type === 'endBadBlood' || a.type === 'freeDebt') && !quiet) return { ok: false, error: 'Wait until the current card is resolved' };
      if (a.type === 'endBadBlood') {
        const s = this.statuses.find((s) => s.type === 'badBlood' && s.id === a.id && (s.a === pid || s.b === pid));
        if (!s) return { ok: false, error: 'No such feud' };
        if (me.gold < 200) return { ok: false, error: 'You need 200 gold' };
        const other = s.a === pid ? s.b : s.a;
        this.pay(pid, other, 200, 'ending Bad Blood');
        this.statuses.splice(this.statuses.indexOf(s), 1);
        this.announce('Bad Blood ends', `${me.name} pays ${this.name(other)} 200. The feud is over.`, 'info');
        this.checkCrown();
        return { ok: true };
      }
      if (a.type === 'freeDebt') {
        const s = this.statuses.find((s) => s.type === 'indebted' && s.id === a.id);
        if (!s || s.debtor === pid) return { ok: false, error: 'Someone else must free you' };
        if (me.gold < 200) return { ok: false, error: 'You need 200 gold' };
        if (s.creditor === pid) { this.statuses.splice(this.statuses.indexOf(s), 1); this.announce('Debt forgiven', `${me.name} forgives ${this.name(s.debtor)}.`, 'info'); return { ok: true }; }
        this.pay(pid, s.creditor, 200, 'freeing a debtor');
        this.statuses.splice(this.statuses.indexOf(s), 1);
        this.announce('Freed', `${me.name} frees ${this.name(s.debtor)} from debt.`, 'info');
        this.checkCrown();
        return { ok: true };
      }
      if (a.type === 'bomb') { // give away / discard during negotiation
        if (!p || p.kind !== 'negotiation') return { ok: false, error: 'Only during the Negotiation Phase' };
        const card = me.hand.find((c) => c.key === 'royalBomb'); if (!card) return { ok: false, error: 'No bomb' };
        if (a.mode === 'discard') { this.removeFromHand(pid, card.uid); this.discard(card); this.announce('Royal Bomb', `${me.name} defuses a Royal Bomb.`, 'info'); this.topUpHands(); return { ok: true }; }
        if (!this.nobles().includes(a.target) || a.target === pid) return { ok: false, error: 'Give it to a noble' };
        this.removeFromHand(pid, card.uid); this.P(a.target).hand.push(card);
        this.emit({ type: 'cardSteal', from: pid, to: a.target });
        this.announce('Royal Bomb', `${me.name} hands a Royal Bomb to ${this.name(a.target)}.`, 'bomb');
        this.topUpHands();
        return { ok: true };
      }

      // ---- Negotiation Phase trading (Game Guide): trade gold; exchange cards one-for-one.
      // Nothing is binding. A player can't RECEIVE more than 400 gold in one negotiation phase.
      if (a.type === 'give' || a.type === 'offer' || a.type === 'answerOffer' || a.type === 'cancelOffer') {
        if (!p || p.kind !== 'negotiation') return { ok: false, error: 'Only during the Negotiation Phase' };
        this.offers = this.offers || []; this.negoRecv = this.negoRecv || {};
      }
      if (a.type === 'give') {
        const to = this.P(a.to); const amt = Math.floor((+a.amount || 0) / 100) * 100;
        if (!to || to.id === pid) return { ok: false, error: 'Pick another player' };
        if (amt < 100) return { ok: false, error: 'Give at least 100' };
        if (amt > me.gold) return { ok: false, error: "You don't have that much" };
        const room = NEGO_CAP - (this.negoRecv[to.id] || 0);
        if (amt > room) return { ok: false, error: room > 0 ? `${to.name} can only receive ${room} more this negotiation` : `${to.name} can't receive more gold this negotiation` };
        const moved = this.pay(pid, to.id, amt, 'deal'); this.st(pid).gifts += moved;
        this.negoRecv[to.id] = (this.negoRecv[to.id] || 0) + moved;
        this.emit({ type: 'deal', kind: 'gold', from: pid, to: to.id, amount: moved });
        this.checkCrown();
        return { ok: true };
      }
      if (a.type === 'offer') {
        // card swaps happen between nobles (the King only holds crown cards)
        if (pid === this.kingId || a.to === this.kingId) return { ok: false, error: 'The King only holds crown cards, so he can’t swap cards' };
        const to = this.P(a.to); if (!to || to.id === pid) return { ok: false, error: 'Pick another noble' };
        const card = me.hand.find((x) => x.uid === a.uid); if (!card) return { ok: false, error: 'Card not in hand' };
        if (this.offers.some((o) => o.from === pid && o.to === to.id)) return { ok: false, error: 'You already have an offer out to them' };
        if (this.offers.some((o) => o.uid === card.uid)) return { ok: false, error: 'That card is already on offer' };
        const o = { id: 'o' + (++this.seq), from: pid, to: to.id, uid: card.uid };
        this.offers.push(o);
        this.emit({ type: 'offer', id: o.id, from: pid, to: to.id });
        this.say(`${me.name} offers ${to.name} a card swap.`, 'info');
        if (to.bot) this.botAnswerOffer(o);
        return { ok: true, id: o.id };
      }
      if (a.type === 'cancelOffer') {
        const o = this.offers.find((x) => x.id === a.id && x.from === pid); if (!o) return { ok: false, error: 'No such offer' };
        this.offers.splice(this.offers.indexOf(o), 1); this.emit({ type: 'offerGone', id: o.id });
        return { ok: true };
      }
      if (a.type === 'answerOffer') {
        const o = this.offers.find((x) => x.id === a.id && x.to === pid); if (!o) return { ok: false, error: 'That offer is gone' };
        return this.settleOffer(o, a.uid || null);
      }

      // ---- prompt answers
      if (a.type !== 'answer') return { ok: false, error: 'Unknown action' };
      if (!p || (a.promptId && a.promptId !== p.id)) return { ok: false, error: 'That decision has passed' };
      if (!p.waiting.includes(pid)) return { ok: false, error: 'Not your decision' };
      if (p.kind === 'roll' && pid in p.answers) return { ok: false, error: 'Already rolled' };
      if (p.kind !== 'negotiation' && pid in p.answers) return { ok: false, error: 'Already answered' };
      const v = a.value;
      // validation
      switch (p.kind) {
        case 'turn': {
          if (!v || !['play', 'knight', 'end'].includes(v.action)) return { ok: false, error: 'Bad move' };
          if (v.action !== 'end') {
            const card = this.findCard(pid, v.uid); if (!card) return { ok: false, error: 'Card not in hand' };
            if (v.action === 'play') {
              if (!this.canPlay(pid, card)) return { ok: false, error: "You can't play that card now" };
              const def = CARDS[card.key]; if (def.options && !def.options.some((o) => o.id === v.option)) return { ok: false, error: 'Pick an option' };
            }
            if (v.action === 'knight') {
              if (pid === this.kingId) { if (!this.nobles().includes(v.target)) return { ok: false, error: 'Pick a noble to place it in front of' }; if (!me.kingHand.includes(card)) return { ok: false, error: 'Card not in hand' }; }
              else if (!me.hand.includes(card)) return { ok: false, error: 'Card not in hand' };
            }
          }
          break;
        }
        case 'choosePlayer': if (!p.options.includes(v)) return { ok: false, error: 'Invalid choice' }; break;
        case 'chooseOption': { const o = p.options.find((o) => o.id === v); if (!o || o.disabled) return { ok: false, error: 'Invalid choice' }; break; }
        case 'vote': { const opts = p.optionsBy ? p.optionsBy[pid] : p.options; if (!opts.some((o) => o.id === v)) return { ok: false, error: 'Invalid vote' }; break; }
        case 'chooseCard': if (!p.cards.some((c) => c.uid === v)) return { ok: false, error: 'Invalid card' }; break;
        case 'support': if (!['support', 'decline'].includes(v)) return { ok: false, error: 'Invalid' }; break;
        case 'reaction': if (!['support', 'oppose', 'pass'].includes(v)) return { ok: false, error: 'Invalid' }; if (v !== 'pass' && !me.hand.some((c) => c.key === 'kingMaker')) return { ok: false, error: 'No King Maker' }; break;
        case 'negotiation': if (v !== 'skip' && v !== 'unskip') return { ok: false, error: 'Invalid' }; break;
        case 'text': break;
      }
      if (p.kind === 'negotiation') { if (v === 'unskip') delete p.answers[pid]; else p.answers[pid] = 'skip'; }
      else this._answer(pid, p, p.kind === 'text' ? String(v || '').slice(0, 120) : v);
      if (this._isComplete(p)) this._resolvePrompt();
      return { ok: true };
    }

    // ------------------------------------------------ redacted view
    view(pid) {
      const me = this.P(pid); const p = this.prompt;
      const statusLabel = (s) => {
        switch (s.type) {
          case 'badBlood': return { id: s.id, type: s.type, pids: [s.a, s.b], holder: s.holder, label: 'Bad Blood', text: `${this.name(s.a)} ⟷ ${this.name(s.b)} feud · ${this.name(s.holder)} earns 200/round` };
          case 'indebted': return { id: s.id, type: s.type, pids: [s.debtor], holder: s.creditor, label: 'Indebted', text: `${this.name(s.debtor)} owes ${this.name(s.creditor)} 100/round` };
          case 'isolation': return { id: s.id, type: s.type, pids: [s.pid], label: s.mode === 'look' ? 'Hidden hand' : 'Gold guarded', text: `${this.name(s.pid)} · Isolation` };
          case 'kingsEye': return { id: s.id, type: s.type, pids: [s.pid], label: "King's Eye", text: `${this.name(s.pid)} is protected by the King` };
          case 'tides': return { id: s.id, type: s.type, pids: [s.a, s.b], label: 'Shifting Tides', text: `${this.name(s.a)} & ${this.name(s.b)} may only take from each other` };
          case 'bet': return { id: s.id, type: s.type, pids: [s.holder], backed: s.backed, label: s.kind === 'scout' ? 'Scout' : 'Hindsight', text: `${this.name(s.holder)} backs ${this.name(s.backed)} (until end of round ${s.deadline})` };
        }
        return null;
      };
      const v = {
        you: pid, phase: this.phase, round: this.round, dir: this.dir, kingId: this.kingId, turnId: this.turnId,
        playsLeft: this.playsLeft, over: this.over, winner: this.winner, endReason: this.endReason, standings: this.standings || null, awards: this.over ? (this.awards || []) : null,
        lastCard: this.lastCard,
        offers: (this.offers || []).filter((o) => o.from === pid || o.to === pid).map((o) => {
          const card = (this.P(o.from).hand.find((x) => x.uid === o.uid) || {});
          return { id: o.id, from: o.from, to: o.to, uid: o.uid, key: card.key || null }; // the offered card is shown to both sides
        }),
        negoRoom: this.phase === 'negotiation' ? Object.fromEntries(this.players.map((q) => [q.id, NEGO_CAP - ((this.negoRecv || {})[q.id] || 0)])) : null,
        order: this.turnSeats ? (() => { const ids = this.turnSeats.map((s) => this.players[s].id); return { ids, taken: this.phase === 'turns' ? ids.slice(0, this.turnsTakenN || 0) : [], live: this.phase === 'turns', next: !!this.orderPreview, dir: this.orderPreview ? -this.dir : this.dir }; })() : null,
        decks: { noble: this.nobleDeck.length, king: this.kingDeck.length, nobleDiscard: this.nobleDiscard.length },
        players: this.players.map((q) => ({
          id: q.id, name: q.name, bot: q.bot, seat: q.seat, gold: q.gold, connected: q.connected,
          handCount: q.hand.length, kingHandCount: q.kingHand.length,
          knights: q.knights.map((kn) => (q.id === pid && !kn.hidden ? { key: kn.card.key } : { hidden: true, byKing: !!kn.fromKing })),
        })),
        hand: me ? me.hand.map((c) => ({ uid: c.uid, key: c.key, playable: this.prompt && this.prompt.kind === 'turn' && this.prompt.waiting[0] === pid && this.canPlay(pid, c), betray: this.canBetray(pid, c) })) : [],
        kingHand: me ? me.kingHand.map((c) => ({ uid: c.uid, key: c.key, playable: this.prompt && this.prompt.kind === 'turn' && this.prompt.waiting[0] === pid && this.canPlay(pid, c) })) : [],
        statuses: this.statuses.map(statusLabel).filter(Boolean),
        log: this.log.slice(-60),
        events: this.events.slice(-40),
        prompt: null,
      };
      if (p) {
        const vp = { id: p.id, kind: p.kind, title: p.title, waiting: p.waiting, deadline: p.deadline, duration: p.duration, forMe: p.waiting.includes(pid) && (p.kind === 'negotiation' || !(pid in p.answers)) };
        vp.answered = Object.keys(p.answers);
        if (p.kind === 'roll') vp.rolls = Object.assign({}, p.answers), vp.mods = p.mods || 0;
        if (p.kind === 'crownDraw') vp.flips = Object.assign({}, p.answers); // only flipped cards are shown
        if (p.kind === 'support') { vp.need = p.need; vp.betrayer = p.betrayer; vp.target = p.target; vp.cardKey = p.cardKey; vp.supporters = Object.keys(p.answers).filter((x) => p.answers[x] === 'support'); }
        if (p.kind === 'negotiation') vp.skips = Object.keys(p.answers);
        if (p.kind === 'turn') vp.playsLeft = this.playsLeft;
        if (p.kind === 'vote' || p.kind === 'reaction') vp.options = p.optionsBy ? (p.optionsBy[pid] || []) : p.options;
        if (vp.forMe) {
          if (p.options && p.kind !== 'vote') vp.options = p.options;
          if (p.cards) vp.cards = p.cards;
          if (p.note) vp.note = p.note;
          if (p.context) vp.context = p.context;
        }
        v.prompt = vp;
      }
      return v;
    }
  }

  // ---------------------------------------------------------------- bot brain
  // How much each card (and card option) helps the player who plays it, on average: measured over 6,000
  // simulated games as the change in (my gold − the richest other player's gold) by the next turn.
  // Ruthless bots use it to pick their plays. Regenerate with tools/card-values.js after rule changes.
  const CARD_VALUE = {"divineRight":430,"loyalty:choose":179,"suppressRebellion":97,"meatForMeat":91,"tithe":90,"scapegoat":87,"anchor":84,"snakes":64,"wrath:tax":63,"subsidies":63,"royalParrot":46,"weRideTogether":45,"grudge":44,"blackPlague":34,"beggarsBlessing":32,"peoplesChampion":21,"debtCollector":19,"bendKnee":14,"badBlood":13,"indebted":5,"hindsight":1,"scout":1,"councilMeeting:draw":1,"actors:laugh":1,"kKnight":0,"shiftingTides":0,"kSubRosa":0,"unprotected":0,"knight":0,"kingsEye":0,"subRosa":-1,"isolation:look":-1,"actors:thank":-1,"helpingHand":-2,"isolation:gold":-3,"kHelpingHand":-4,"shadowDeal":-16,"eyeForEye":-27,"icarus":-36,"allies":-48,"madKing":-73,"loyalDog":-74,"councilMeeting:vote":-86,"wrath:sacrifice":-96,"loyalty:pledge":-116,"royalBomb":-127};
  const cardValue = (key, opt) => { const a = CARD_VALUE[key + ':' + opt], b = CARD_VALUE[key]; return a != null ? a : b != null ? b : 0; };
  // Bot levels: 'easy' (gentle, random), 'normal' (the original bots), 'ruthless' (plays to win).
  const BOT_LEVELS = ['easy', 'normal', 'ruthless'];

  function botAnswer(game, pid, p, level) {
    if (level === 'easy') return botEasy(game, pid, p);
    if (level === 'ruthless') { const r = botRuthless(game, pid, p); if (r !== undefined) return r; }
    return botNormal(game, pid, p);
  }
  function botEasy(game, pid, p) {
    const me = game.P(pid);
    switch (p.kind) {
      case 'turn': {
        const king = pid === game.kingId; const hand = king ? me.kingHand : me.hand;
        const playable = hand.filter((c) => game.canPlay(pid, c));
        if (!king && me.knights.length === 0 && Math.random() < 0.12 && me.hand.length) return { action: 'knight', uid: pick(me.hand).uid };
        if (!playable.length || Math.random() < 0.3) return { action: 'end' };
        const c = pick(playable); const def = CARDS[c.key];
        return { action: 'play', uid: c.uid, option: def.options ? pick(def.options).id : undefined };
      }
      case 'choosePlayer': return pick(p.options);
      case 'chooseOption': { const en = p.options.filter((o) => !o.disabled); return pick(en.length ? en : p.options).id; }
      case 'vote': { const opts = p.optionsBy ? p.optionsBy[pid] : p.options; return pick(opts).id; }
      case 'support': return Math.random() < 0.25 ? 'support' : 'decline';
    }
    return botNormal(game, pid, p);
  }
  function botRuthless(game, pid, p) {
    const me = game.P(pid);
    const gold = (id) => game.P(id).gold;
    const richest = (ids) => ids.slice().sort((a, b) => gold(b) - gold(a))[0];
    const poorest = (ids) => ids.slice().sort((a, b) => gold(a) - gold(b))[0];
    switch (p.kind) {
      case 'turn': {
        const king = pid === game.kingId; const hand = king ? me.kingHand : me.hand;
        const playable = hand.filter((c) => game.canPlay(pid, c));
        // a noble with no knight guards themselves first, using the card they'd least like to play
        if (!king && me.knights.length === 0 && me.hand.length > 1 && (p.playsLeft == null || p.playsLeft >= 1) && Math.random() < 0.7) {
          const kn = me.hand.find((c) => c.key === 'knight') || me.hand.filter((c) => !CARDS[c.key].betrayal).sort((a, b) => cardValue(a.key) - cardValue(b.key))[0];
          if (kn) return { action: 'knight', uid: kn.uid };
        }
        let best = null;
        for (const c of playable) {
          const def = CARDS[c.key];
          const opts = def.options ? def.options.map((o) => o.id) : [undefined];
          for (const o of opts) { const v = cardValue(c.key, o) + Math.random() * 6; if (!best || v > best.v) best = { c, o, v }; }
        }
        // only play what helps (or is harmless and draws/looks at cards); otherwise stop
        if (!best || best.v < -4) return { action: 'end' };
        return { action: 'play', uid: best.c.uid, option: best.o };
      }
      case 'choosePlayer': {
        const t = (p.title || '').toLowerCase();
        // good things go to whoever is least of a threat; bad things to the richest
        if (/protect|reward|receives|knight|backs|scout|hindsight|nominate|decides|who must agree/.test(t)) return poorest(p.options);
        return Math.random() < 0.9 ? richest(p.options) : pick(p.options);
      }
      case 'vote': {
        const opts = p.optionsBy ? p.optionsBy[pid] : p.options;
        if (p.optionsBy) return (Math.random() < 0.9 ? opts.find((o) => o.id === richest(opts.map((x) => x.id))) || pick(opts) : pick(opts)).id;
        return undefined;
      }
      case 'support': {
        // back a rebellion against a King who is ahead of me; don't help someone richer than me take the crown
        const b = p.betrayer && game.P(p.betrayer);
        if (p.target === pid) return 'decline';
        if (b && gold(p.betrayer) > gold(pid) + 200) return 'decline';
        return Math.random() < 0.65 ? 'support' : 'decline';
      }
    }
    return undefined;
  }
  function botNormal(game, pid, p) {
    const me = game.P(pid);
    const richest = (ids) => ids.slice().sort((a, b) => game.P(b).gold - game.P(a).gold)[0];
    const poorest = (ids) => ids.slice().sort((a, b) => game.P(a).gold - game.P(b).gold)[0];
    switch (p.kind) {
      case 'turn': {
        const king = pid === game.kingId;
        const hand = king ? me.kingHand : me.hand;
        const playable = hand.filter((c) => game.canPlay(pid, c));
        if (!king && me.knights.length === 0 && Math.random() < 0.35 && me.hand.length) {
          const kn = me.hand.find((c) => c.key === 'knight') || me.hand.find((c) => !game.canPlay(pid, c) && !CARDS[c.key].betrayal) || pick(me.hand);
          return { action: 'knight', uid: kn.uid };
        }
        if (!playable.length || Math.random() < 0.08) return { action: 'end' };
        let c = playable.find((c) => c.key === 'helpingHand' || c.key === 'kHelpingHand');
        if (!c) { const nonBomb = playable.filter((c) => c.key !== 'royalBomb' || me.gold < 300); c = pick(nonBomb.length ? nonBomb : playable); }
        const def = CARDS[c.key];
        return { action: 'play', uid: c.uid, option: def.options ? pick(def.options).id : undefined };
      }
      case 'roll': return 'roll';
      case 'crownDraw': return 'flip';
      case 'choosePlayer': {
        const t = (p.title || '').toLowerCase();
        if (/protect|reward|receives|knight|backs|scout|hindsight|nominate|decides|who must agree/.test(t)) return Math.random() < 0.5 ? poorest(p.options) : pick(p.options);
        return Math.random() < 0.6 ? richest(p.options) : pick(p.options);
      }
      case 'chooseOption': {
        const en = p.options.filter((o) => !o.disabled);
        if (p.context === 'flipKnight') { const i = game.P(pid).knights.findIndex((kn) => kn.card.key === 'knight' || kn.card.key === 'kKnight'); return String(Math.max(0, i)); }
        if (p.context === 'bendKnee' || p.context === 'parrot') return Math.random() < 0.8 ? en[0].id : en[en.length - 1].id;
        return pick(en).id;
      }
      case 'vote': {
        const opts = p.optionsBy ? p.optionsBy[pid] : p.options;
        if (p.optionsBy) return (Math.random() < 0.6 ? opts.find((o) => o.id === richest(opts.map((x) => x.id))) : pick(opts)).id;
        return pick(opts).id;
      }
      case 'support': return Math.random() < 0.4 ? 'support' : 'decline';
      case 'reaction': return pick(['support', 'oppose', 'pass']);
      case 'reveal': return 'ok';
      case 'chooseCard': return pick(p.cards).uid;
      case 'text': return pick(PARROT_LINES);
      case 'negotiation': return 'skip';
    }
    return null;
  }
  // a bot may spontaneously betray during interruptible prompts
  function botSpontaneous(game, pid, level) {
    const me = game.P(pid); if (!me || pid === game.kingId) return null;
    const cards = me.hand.filter((c) => game.canBetray(pid, c));
    if (!cards.length || Math.random() > (level === 'easy' ? 0.08 : level === 'ruthless' ? 0.45 : 0.25)) return null;
    const c = pick(cards);
    if (c.key === 'betrayal') {
      const ts = game.otherNobles(pid).filter((x) => game.P(x).gold > 0);
      if (!ts.length) return null;
      const t = ts.sort((a, b) => game.P(b).gold - game.P(a).gold)[0];
      return { type: 'betray', uid: c.uid, target: t };
    }
    return { type: 'betray', uid: c.uid };
  }

  return { Game, CARDS, botAnswer, botSpontaneous, BOT_LEVELS, MAX_GOLD, START_GOLD, KING_GOLD, ROUND_NAMES, PARROT_LINES };
});
