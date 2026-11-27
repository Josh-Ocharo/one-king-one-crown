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
      this.hostId = null;
      this.game = null;
      this.settings = { negotiationSecs: 120 };
      this.botDelay = opts.botDelay || [700, 1800];
      this.timeScale = opts.timeScale || 1;
      this.onChange = opts.onChange || (() => {});
      this._timer = null; this._botTimers = []; this._lastPromptId = null;
      this.idSeq = 0;
    }
    newId() { return 'p' + (++this.idSeq) + Math.random().toString(36).slice(2, 6); }
    usedColors() { return this.members.map((m) => m.color); }
    nextColor() { return COLORS.find((c) => !this.usedColors().includes(c)) || COLORS[this.members.length % COLORS.length]; }

    join(name, token) {
      let m = token && this.members.find((x) => x.token === token);
      if (m) { m.connected = true; m.left = false; clearTimeout(m._grace); if (this.game && this.game.P(m.id)) this.game.P(m.id).connected = true; if (name && !this.game) m.name = name; this.changed(); return m; }
      if (this.game) return null;
      if (this.members.length >= 8) return null;
      m = { id: this.newId(), name: (name || 'Noble').slice(0, 18), bot: false, token: token || Math.random().toString(36).slice(2), connected: true, color: this.nextColor() };
      this.members.push(m);
      if (!this.hostId) this.hostId = m.id;
      this.changed();
      return m;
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
    setSetting(k, v) { if (k === 'negotiationSecs' && [30, 60, 90, 120].includes(v)) this.settings.negotiationSecs = v; this.changed(); }

    start() {
      if (this.game) return { ok: false, error: 'Already started' };
      if (this.members.length < 4) return { ok: false, error: 'Need at least 4 players' };
      this.games = (this.games || 0) + 1;
      this.game = new OKOC.Game(this.members.map((m) => ({ id: m.id, name: m.name, bot: m.bot })), { negotiationSecs: this.settings.negotiationSecs, timeScale: this.timeScale });
      for (const m of this.members) this.game.P(m.id).connected = m.connected;
      this.game.start();
      this.changed();
      return { ok: true };
    }
    restart() { this.stopTimers(); this.game = null; this.members = this.members.filter((m) => m.bot || m.connected); this.changed(); }

    act(pid, action) {
      if (!this.game) return { ok: false, error: 'Not started' };
      const r = this.game.act(pid, action);
      if (r.ok) this.changed();
      return r;
    }

    stopTimers() { clearTimeout(this._timer); this._botTimers.forEach(clearTimeout); this._botTimers = []; }

    changed() {
      if (this.game) this.schedule();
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
              if (pid !== g.kingId && humans.length && Math.random() < 0.35) {
                const to = humans[Math.floor(Math.random() * humans.length)]; const c = pl.hand[Math.floor(Math.random() * pl.hand.length)];
                if (c) g.act(pid, { type: 'offer', to: to.id, uid: c.uid });
              }
              g.act(pid, { type: 'answer', promptId: p.id, value: 'skip' }); this.changed();
            }, lo + Math.random() * (hi - lo)));
            continue;
          }
          const delay = (!pl.connected && !pl.bot) ? 2500 : (p.kind === 'roll' || p.kind === 'crownDraw' ? lo * 0.6 : lo) + Math.random() * (hi - lo);
          this._botTimers.push(setTimeout(() => {
            if (g.prompt !== p || (pid in p.answers && p.kind !== 'negotiation')) return;
            const ans = pl.bot ? OKOC.botAnswer(g, pid, p) : g.defaultAnswer(pid, p);
            const r = g.act(pid, { type: 'answer', promptId: p.id, value: ans });
            if (!r.ok) g.act(pid, { type: 'answer', promptId: p.id, value: p.kind === 'turn' ? { action: 'end' } : g.defaultAnswer(pid, p) });
            this.changed();
          }, delay));
        }
        // spontaneous bot betrayals during interruptible prompts
        if (p.interruptible && g.round >= 2) {
          for (const m of this.members) if (m.bot) {
            this._botTimers.push(setTimeout(() => {
              if (g.prompt !== p) return;
              const a = OKOC.botSpontaneous(g, m.id);
              if (a) { const r = g.act(m.id, a); if (r.ok) this.changed(); }
            }, hi + Math.random() * hi * 2));
          }
        }
      }
    }

    lobbyView(forId) {
      return {
        code: this.code, hostId: this.hostId, you: forId, started: !!this.game, settings: this.settings,
        members: this.members.map((m) => ({ id: m.id, name: m.name, bot: m.bot, connected: m.connected, color: m.color })),
      };
    }
    viewFor(id) {
      const v = { lobby: this.lobbyView(id), now: Date.now(), gameNo: this.games || 0 };
      if (this.game) v.game = this.game.view(id);
      return v;
    }
  }
  Room.GRACE_MS = 120000;
  return { Room, COLORS };
});
