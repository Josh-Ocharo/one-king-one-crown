/*
 * Room controller — lobby, timers and bots around a Game.
 * Works in Node (server) and in the browser (solo mode).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./engine.js'));
  else root.OKOCRoom = factory(root.OKOC);
})(typeof self !== 'undefined' ? self : this, function (OKOC) {
  'use strict';
  const BOT_NAMES = ['Lady Morwen', 'Sir Aldric', 'Baron Vex', 'Countess Ilse', 'Duke Harrow', 'Lord Fenwick', 'Dame Oriel', 'Earl Corvin', 'Marquis Thane', 'Lady Sable'];
  const COLORS = ['#e0b84f', '#c94f4f', '#5aa9a0', '#8f7ae0', '#e08a4f', '#6fa8dc', '#d672b0', '#9cc069'];

  class Room {
    constructor(code, opts = {}) {
      this.code = code;
      this.members = []; // {id, name, bot, token, connected, color}
      // Spectators see only what everyone at the table can see: never a hand. They're seated in the next game.
      this.spectators = []; // {id, name, token, connected, seatNext}
      this.hostId = null;
      this.game = null;
      this.settings = { negotiationSecs: 120, botLevel: 'normal' };
      this.botDelay = opts.botDelay || [700, 1800];
      this.timeScale = opts.timeScale || 1;
      this.onChange = opts.onChange || (() => {});
      this._timer = null; this._botTimers = []; this._lastPromptId = null;
      this.idSeq = 0;
      // Pacing: bots wait until the phones have finished showing what just happened (the round card,
      // a banner, a card flying in) before they act. Tests run with a tiny timeScale and skip it.
      this.pace = opts.pace != null ? opts.pace : (this.timeScale < 1 ? 0 : 1);
      this._holdUntil = 0; this._bannerEnd = 0; this._evSeq = 0;
    }
    // how long each kind of moment stays on screen (ms), matching the animations in public/client.js
    noteEvents() {
      const g = this.game; if (!g || !this.pace) return;
      const now = Date.now(); let hold = this._holdUntil;
      for (const e of g.events) {
        if (e.seq <= this._evSeq) continue; this._evSeq = e.seq;
        let d = 0;
        switch (e.type) {
          case 'round': d = 2700; this._bannerEnd = now; break;                 // "Round ONE" card
          case 'crown': d = 3200; break;                                         // crown flies across + banner
          case 'crownFlip': d = 1600; break;                                     // turning over the King card
          case 'banner': { const long = ['social', 'betray', 'crown', 'bomb'].includes(e.kind); // banners queue one after another
            if (['betray', 'crown', 'bomb', 'social', 'block', 'announce'].includes(e.kind)) { this._bannerEnd = Math.max(this._bannerEnd, now) + (long ? 3100 : 2500); d = this._bannerEnd - now; }
            break; }
          case 'betray': d = 2200; break;
          case 'play': d = 1500; break;                                          // the card flies to the middle and can be read
          case 'roll': d = 1900; break;
          case 'turn': d = 1300; break;                                          // whose turn it is now
          case 'plague': case 'madKing': case 'bomb': d = 2200; break;
          case 'swapSeats': case 'swapGold': case 'swapCards': case 'heist': d = 1600; break;
          default: d = 0;
        }
        hold = Math.max(hold, now + d * this.pace);
      }
      this._holdUntil = hold;
    }
    waitMs() { return Math.max(0, this._holdUntil - Date.now()); }
    newId() { return 'p' + (++this.idSeq) + Math.random().toString(36).slice(2, 6); }
    usedColors() { return this.members.map((m) => m.color); }
    nextColor() { return COLORS.find((c) => !this.usedColors().includes(c)) || COLORS[this.members.length % COLORS.length]; }

    join(name, token) {
      let m = token && this.members.find((x) => x.token === token && !x.standIn);
      if (m) { m.connected = true; m.left = false; clearTimeout(m._grace); if (this.game && this.game.P(m.id)) this.game.P(m.id).connected = true; if (name && !this.game) m.name = name; this.changed(); return m; }
      const s = token && this.spectators.find((x) => x.token === token);
      if (s) { s.connected = true; clearTimeout(s._grace); this.changed(); return s; }
      // a game in progress or a full table: come in and watch
      if (this.game || this.members.length >= 8) return this.addSpectator(name, token);
      m = { id: this.newId(), name: (name || 'Noble').slice(0, 18), bot: false, token: token || Math.random().toString(36).slice(2), connected: true, color: this.nextColor() };
      this.members.push(m);
      if (!this.hostId) this.hostId = m.id;
      this.changed();
      return m;
    }
    addSpectator(name, token) {
      if (this.spectators.length >= Room.MAX_SPECTATORS) return null;
      const s = { id: 's' + (++this.idSeq) + Math.random().toString(36).slice(2, 6), name: (name || 'Noble').slice(0, 18), token: token || Math.random().toString(36).slice(2), connected: true, spectator: true, seatNext: true };
      this.spectators.push(s); if (!this.hostId) this.hostId = s.id;
      this.changed(); return s;
    }
    spectator(id) { return this.spectators.find((s) => s.id === id); }
    // A player steps out to watch. Mid-game a bot takes over their seat so the game carries on.
    watch(id) {
      const m = this.members.find((x) => x.id === id && !x.bot); if (!m) return null;
      const s = { id: 's' + (++this.idSeq) + Math.random().toString(36).slice(2, 6), name: m.name, token: m.token, connected: true, spectator: true, seatNext: true };
      clearTimeout(m._grace);
      if (this.game && !this.game.over) {
        m.bot = true; m.standIn = s.id; m.token = null; m.connected = true; m.left = false;
        this.game.setBot(m.id, true, `${m.name} steps away to watch. A bot plays their seat.`);
        this._lastPromptId = null; // let the bot answer anything it's waiting on
      } else {
        this.members = this.members.filter((x) => x !== m);
      }
      this.spectators.push(s);
      if (this.hostId === id) { const h = this.members.find((x) => !x.bot && x.connected); this.hostId = h ? h.id : s.id; }
      this.changed(); return s;
    }
    setSeatNext(id, on) {
      const s = this.spectator(id); if (!s) return;
      s.seatNext = !!on;
      // between games there's no need to wait: take a free seat now
      if (on && !this.game && this.members.length < 8) {
        this.spectators = this.spectators.filter((x) => x !== s);
        this.members.push({ id: s.id, name: s.name, bot: false, token: s.token, connected: true, color: this.nextColor() });
      }
      this.changed();
    }
    addBot() {
      if (this.game || this.members.length >= 8) return null;
      const used = this.members.map((m) => m.name);
      const name = BOT_NAMES.find((n) => !used.includes(n)) || 'Bot ' + (this.members.length + 1);
      const m = { id: this.newId(), name, bot: true, connected: true, color: this.nextColor() };
      this.members.push(m); this.changed(); return m;
    }
    remove(id) {
      if (this.game) return;
      this.members = this.members.filter((m) => m.id !== id);
      if (this.hostId === id) { const h = this.members.find((m) => !m.bot); this.hostId = h ? h.id : null; }
      this.changed();
    }
    disconnect(id, opts = {}) {
      const sp = this.spectator(id);
      if (sp) {
        if (opts.left) this.spectators = this.spectators.filter((x) => x !== sp);
        else { sp.connected = false; clearTimeout(sp._grace); sp._grace = setTimeout(() => { if (!sp.connected) { this.spectators = this.spectators.filter((x) => x !== sp); this.changed(); } }, Room.GRACE_MS); }
        if (this.hostId === id) { const h = this.members.find((x) => !x.bot && x.connected) || this.spectators.find((x) => x.connected); this.hostId = h ? h.id : null; }
        this.changed(); return;
      }
      const m = this.members.find((x) => x.id === id); if (!m) return;
      m.connected = false;
      if (this.game && this.game.P(id)) this.game.P(id).connected = false;
      if (this.hostId === id) {
        const h = this.members.find((x) => !x.bot && x.connected);
        if (h) this.hostId = h.id;
      }
      if (this.game && !this.game.over) {
        // Phones drop the connection when the screen locks or the page reloads. Only an explicit
        // leave counts at once; a dropped connection gets a grace period to come back.
        clearTimeout(m._grace);
        if (opts.left) m.left = true;
        else m._grace = setTimeout(() => { if (!m.connected) { m.left = true; if (this.checkEnoughPlayers()) return; this.changed(); } }, Room.GRACE_MS);
        if (this.checkEnoughPlayers()) return;
      }
      if (!this.game) { this.members = this.members.filter((x) => x.id !== id); if (this.hostId === id) { const h = this.members.find((x) => !x.bot); this.hostId = h ? h.id : null; } }
      this.changed();
    }
    checkEnoughPlayers() {
      if (this.game && !this.game.over && this.members.filter((x) => !x.left).length < 4) { this.endGame('not-enough-players'); return true; }
      return false;
    }
    endGame(reason = 'host-ended') {
      if (!this.game || this.game.over) return { ok: false, error: 'Game is already over' };
      this.stopTimers();
      this.game.endEarly(reason);
      this.changed();
      return { ok: true };
    }
    setSetting(k, v) {
      if (k === 'negotiationSecs' && [30, 60, 90, 120].includes(v)) this.settings.negotiationSecs = v;
      if (k === 'botLevel' && OKOC.BOT_LEVELS.includes(v)) this.settings.botLevel = v;
      this.changed();
    }

    start() {
      if (this.game) return { ok: false, error: 'Already started' };
      if (this.members.length < 4) return { ok: false, error: 'Need at least 4 players' };
      this.games = (this.games || 0) + 1;
      this.game = new OKOC.Game(this.members.map((m) => ({ id: m.id, name: m.name, bot: m.bot })), { negotiationSecs: this.settings.negotiationSecs, timeScale: this.timeScale });
      for (const m of this.members) this.game.P(m.id).connected = m.connected;
      // a fresh game: its events count from zero, and the "Draw for the crown" screen gets a moment first
      this._evSeq = 0; this._bannerEnd = 0; this._holdUntil = Date.now() + 1800 * this.pace;
      this.game.start();
      this.changed();
      return { ok: true };
    }
    restart() {
      this.stopTimers(); this.game = null;
      // stand-in bots step aside, connected players stay, and spectators who want a seat take the free ones
      this.members = this.members.filter((m) => !m.standIn && (m.bot || m.connected));
      for (const s of this.spectators.filter((x) => x.connected && x.seatNext)) {
        if (this.members.length >= 8) { const b = this.members.findIndex((m) => m.bot); if (b < 0) break; this.members.splice(b, 1); }
        this.members.push({ id: s.id, name: s.name, bot: false, token: s.token, connected: true, color: this.nextColor() });
        this.spectators = this.spectators.filter((x) => x !== s);
      }
      this.spectators = this.spectators.filter((x) => x.connected);
      if (!this.members.some((m) => m.id === this.hostId)) { const h = this.members.find((m) => !m.bot) || this.spectators[0]; this.hostId = h ? h.id : null; }
      this.changed();
    }

    act(pid, action) {
      if (!this.game) return { ok: false, error: 'Not started' };
      if (!this.game.P(pid)) return { ok: false, error: 'You’re watching this game' };
      const r = this.game.act(pid, action);
      if (r.ok) this.changed();
      return r;
    }

    stopTimers() { clearTimeout(this._timer); this._botTimers.forEach(clearTimeout); this._botTimers = []; }

    changed() {
      if (this.game) { this.noteEvents(); this.schedule(); }
      this.onChange(this);
    }

    schedule() {
      const g = this.game; const p = g.prompt;
      if (!p || g.over) { this.stopTimers(); return; }
      if (p.id === this._lastPromptId && !p._dirty) {
        // same prompt: only (re)schedule bots who still need to answer
      }
      clearTimeout(this._timer);
      const wait = Math.max(0, p.deadline - Date.now());
      const pidAtSchedule = p.id;
      this._timer = setTimeout(() => { if (g.timeout(pidAtSchedule)) this.changed(); }, wait + 50);

      if (p.id !== this._lastPromptId) {
        this._botTimers.forEach(clearTimeout); this._botTimers = [];
        this._lastPromptId = p.id;
        const [lo, hi] = this.botDelay;
        for (const pid of p.waiting) {
          const pl = g.P(pid);
          const needsAuto = pl.bot || (!pl.connected && p.kind !== 'negotiation');
          if (!needsAuto) continue;
          if (p.kind === 'negotiation' && pl.bot) {
            this._botTimers.push(setTimeout(() => {
              if (g.prompt !== p) return;
              // now and then a bot noble proposes a card swap to a human noble, so negotiation feels alive
              const humans = g.players.filter((q) => !q.bot && q.connected && q.id !== g.kingId);
              if (pid !== g.kingId && humans.length && Math.random() < (this.settings.botLevel === 'easy' ? 0.15 : 0.35)) {
                const to = humans[Math.floor(Math.random() * humans.length)]; const c = pl.hand[Math.floor(Math.random() * pl.hand.length)];
                if (c) g.act(pid, { type: 'offer', to: to.id, uid: c.uid });
              }
              g.act(pid, { type: 'answer', promptId: p.id, value: 'skip' }); this.changed();
            }, this.waitMs() + lo + Math.random() * (hi - lo)));
            continue;
          }
          const delay = this.waitMs() + ((!pl.connected && !pl.bot) ? 2500 : (p.kind === 'roll' || p.kind === 'crownDraw' ? lo * 0.6 : lo) + Math.random() * (hi - lo));
          const answer = () => {
            if (g.prompt !== p || (pid in p.answers && p.kind !== 'negotiation')) return;
            // something new is still on screen (another player's card, a banner): wait for it
            if (this.waitMs() > 60) { this._botTimers.push(setTimeout(answer, this.waitMs() + 150)); return; }
            const ans = pl.bot ? OKOC.botAnswer(g, pid, p, this.settings.botLevel) : g.defaultAnswer(pid, p);
            const r = g.act(pid, { type: 'answer', promptId: p.id, value: ans });
            if (!r.ok) g.act(pid, { type: 'answer', promptId: p.id, value: p.kind === 'turn' ? { action: 'end' } : g.defaultAnswer(pid, p) });
            this.changed();
          };
          this._botTimers.push(setTimeout(answer, delay));
        }
        // spontaneous bot betrayals during interruptible prompts
        if (p.interruptible && g.round >= 2) {
          for (const m of this.members) if (m.bot) {
            this._botTimers.push(setTimeout(() => {
              if (g.prompt !== p || this.waitMs() > 60) return;
              const a = OKOC.botSpontaneous(g, m.id, this.settings.botLevel);
              if (a) { const r = g.act(m.id, a); if (r.ok) this.changed(); }
            }, this.waitMs() + hi + Math.random() * hi * 2));
          }
        }
      }
    }

    // Everything needed to bring this table back after a server restart (the game is rebuilt by replaying its journal).
    snapshot() {
      const keep = (o, ks) => Object.fromEntries(ks.filter((k) => o[k] !== undefined).map((k) => [k, o[k]]));
      const g = this.game;
      return {
        v: 1, at: Date.now(), code: this.code, hostId: this.hostId, settings: this.settings, games: this.games || 0, idSeq: this.idSeq,
        members: this.members.map((m) => keep(m, ['id', 'name', 'bot', 'token', 'color', 'standIn', 'left'])),
        spectators: this.spectators.map((s) => keep(s, ['id', 'name', 'token', 'seatNext'])),
        game: g ? { players: g.initPlayers, opts: g.opts, journal: g.journal, digest: g.digest() } : null,
      };
    }
    static restore(snap, opts = {}) {
      if (!snap || snap.v !== 1 || !snap.code) return null;
      const r = new Room(snap.code, opts);
      r.hostId = snap.hostId; r.settings = Object.assign(r.settings, snap.settings || {}); r.games = snap.games || 0; r.idSeq = snap.idSeq || 0;
      // everyone counts as here for now; the server marks anyone who doesn't come back as disconnected
      r.members = (snap.members || []).map((m) => Object.assign({}, m, { connected: true }));
      r.spectators = (snap.spectators || []).map((s) => Object.assign({}, s, { connected: true, spectator: true }));
      if (snap.game) {
        let g = null; try { g = OKOC.Game.replay(snap.game); } catch (e) { g = null; }
        if (!g || g.digest() !== snap.game.digest) return null; // the replay didn't come out identical: don't guess
        for (const m of r.members) { const gp = g.P(m.id); if (gp) gp.connected = true; }
        r.game = g;
      }
      return r;
    }

    lobbyView(forId) {
      return {
        code: this.code, hostId: this.hostId, you: forId, started: !!this.game, settings: this.settings,
        members: this.members.map((m) => ({ id: m.id, name: m.name, bot: m.bot, connected: m.connected, color: m.color, standIn: !!m.standIn })),
        spectators: this.spectators.filter((s) => s.connected).map((s) => ({ id: s.id, name: s.name, seatNext: s.seatNext })),
        spectating: !!this.spectator(forId),
      };
    }
    viewFor(id) {
      const v = { lobby: this.lobbyView(id), now: Date.now(), gameNo: this.games || 0 };
      if (this.game) v.game = this.game.view(id);
      return v;
    }
  }
  Room.GRACE_MS = 120000;
  Room.MAX_SPECTATORS = 20;
  return { Room, COLORS };
});
