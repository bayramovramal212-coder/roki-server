/* Serverdəki döyüş: nəticəni yalnız server hesablayır, klientlərə vəziyyət + hadisələr gedir */
const r2 = v => Math.round(v * 100) / 100;
{
  THREE.TextureLoader = class { load() { return {}; } };
}
createFighterModel = () => ({ root: new THREE.Group() });
animateModel = () => { }; fadeModel = () => { }; flashModel = () => { };

class ServerBattle extends Battle {
  /* opts: { mode, humans: [{ team, char, level, skin, name }] } */
  spawnFighters() {
    this.ev = []; this.pickupNo = 0;
    const L = this.layout(), taken = new Array(L.length).fill(null);
    const free = team => {
      const list = L.map((s, i) => i).filter(i => !taken[i] && (team === null || L[i][0] === team));
      return list[Math.floor(Math.random() * list.length)];
    };
    this.humanSeats = this.humans.map(h => {
      const i = free(this.mode === 'showdown' ? null : h.team);
      taken[i] = h;
      return i;
    });
    const lvl = Math.round(this.humans.reduce((a, h) => a + h.level, 0) / this.humans.length) || 1;
    let bot = 0;
    this.seats = L.map(([team, c, r], i) => {
      const h = taken[i];
      return h ? { char: h.char, team, c, r, level: h.level, skin: h.skin, name: h.name, human: true }
        : { char: ORDER[Math.floor(Math.random() * ORDER.length)], team, c, r, level: lvl, skin: false, name: `Bot ${++bot}`, human: false };
    });
    this.seats.forEach(s => this.addFighter(s.char, s.team, s.c, s.r, false, s));
    this.player = this.fighters[0];
    for (const i of this.humanSeats) this.fighters[i].ctl = { mx: 0, mz: 0, aimX: 0, aimZ: 1, tx: 0, tz: 0, fire: false, aiming: false };
  }
  idx(f) { return this.fighters.indexOf(f); }
  emit(...e) { this.ev.push(e); }
  /* insan çıxanda yerini bot tutur */
  toBot(i) {
    const f = this.fighters[i];
    f.ctl = null; f.human = false; f.bot = this.newBot(this.seats[i].c, this.seats[i].r);
  }

  /* görüntü yoxdur */
  buildHelpers() { this.aimMesh = { visible: false }; this.gasFx = null; this.snow = null; }
  syncModel() { } updateCamera() { } updateBushes() { } syncBall() { }
  spark() { } trail() { } shockwave() { } slashFx() { } floater() { }
  updateFx() { this.fx.length = 0; }
  nameOf(f) { return f.name; }

  attack(f, ax, az, dist) {
    const ball = this.ball?.carrier === f;
    const ok = super.attack(f, ax, az, dist);
    if (ok && !ball) this.emit('atk', this.idx(f), r2(ax), r2(az), dist === undefined ? null : r2(dist));
    return ok;
  }
  useSuper(f, ax, az, tx, tz) {
    const ball = this.ball?.carrier === f;
    const ok = super.useSuper(f, ax, az, tx, tz);
    if (ok && !ball) this.emit('sup', this.idx(f), r2(ax), r2(az), r2(tx), r2(tz));
    return ok;
  }
  useGadget(f) {
    const t = this.gadgetTarget(f);
    const ok = super.useGadget(f);
    if (ok) this.emit('gad', this.idx(f), t ? r2(t.x) : null, t ? r2(t.z) : null);
    return ok;
  }
  useHyper(f) { const ok = super.useHyper(f); if (ok) this.emit('hyp', this.idx(f)); return ok; }
  kick(f, ax, az, power) { const ok = super.kick(f, ax, az, power); if (ok) this.emit('kick', this.idx(f), r2(ax), r2(az), !!power); return ok; }
  hurt(t, amount, src) {
    const before = t.hp, shield = t.shield || 0;
    if (!t.alive || this.over) return;
    this.lastCrit = false;
    this.hitting = { t, src, before, shield };
    super.hurt(t, amount, src);
    this.flushHit();
  }
  flushHit() {
    const h = this.hitting;
    if (!h) return;
    this.hitting = null;
    this.emit('hit', this.idx(h.t), Math.round(h.before - Math.max(0, h.t.hp) + h.shield - (h.t.shield || 0)), h.src ? this.idx(h.src) : -1, this.lastCrit ? 1 : 0);
  }
  hurtSafe(s, amount, src) {
    const before = s.hp;
    super.hurtSafe(s, amount, src);
    if (s.hp < before) this.emit('safe', s.team, before - s.hp, this.idx(src));
  }
  kill(t, src) {
    this.flushHit();
    this.emit('die', this.idx(t), src ? this.idx(src) : -1);
    super.kill(t, src);
    if (this.mode !== 'showdown' || this.over) return;
    const left = this.fighters.filter(f => f.alive);
    if (t.human) this.emit('out', this.idx(t), left.length + 1);
    if (left.length === 1 && left[0].human) this.emit('out', this.idx(left[0]), 1);
    if (left.length <= 1 || !left.some(f => f.human)) this.finish('draw');
  }
  breakTile(key) { if (this.walls3d.has(key)) this.emit('brk', key); super.breakTile(key); }
  respawn(f) { super.respawn(f); this.emit('spawn', this.idx(f)); }
  nextRound() { super.nextRound(); this.emit('round'); }
  goal(team, scorer) {
    if (this.over || this.breakT > 0) return;
    super.goal(team, scorer);
    this.emit('goal', team, this.idx(scorer));
  }
  say2(text) { if (!this.counting) this.emit('msg', text); }
  countKill(victim, src) {
    if (src && src.team !== victim.team) this.emit('say', this.idx(src), this.idx(victim));
    this.counting = true; super.countKill(victim, src); this.counting = false;
  }
  addPickup(kind, x0, z0, x1, z1) { super.addPickup(kind, x0, z0, x1, z1); this.pickups[this.pickups.length - 1].id = ++this.pickupNo; }
  /* winner: 0 | 1 komanda, -1 heç-heçə */
  finish(result) {
    if (this.over) return;
    this.over = true;
    this.winner = result === 'win' ? 0 : result === 'loss' ? 1 : -1;
  }

  tick(dt) {
    const wasBreak = this.breakT > 0;
    this.update(dt);
    if (this.mode === 'ko' && !wasBreak && this.breakT > 0) this.emit('tur', this.roundMsg.includes('BİZİM') ? 0 : this.roundMsg.includes('RƏQİB') ? 1 : -1);
  }
  snapshot() {
    return {
      f: this.fighters.map(f => [r2(f.x), r2(f.z), r2(f.yaw), Math.ceil(f.hp), f.maxHp, f.alive ? 1 : 0, f.ammo, r2(f.reloadP), r2(f.super), r2(f.hyper),
        r2(f.hyperT), f.gadget, r2(f.gadgetCd), Math.ceil(f.shield || 0), f.gems, f.cubes, r2(f.slowT), r2(f.walk), f.gadgetMax || 5]),
      t: r2(this.time), in: r2(this.intro), br: r2(this.breakT), ml: r2(this.matchLeft), g: r2(this.gasR),
      sc: this.score, w: this.wins, rd: this.round, cd: this.countdown ? { team: this.countdown.team, t: r2(this.countdown.t) } : null,
      b: this.ball ? [r2(this.ball.x), r2(this.ball.z), r2(this.ball.vx), r2(this.ball.vz), this.ball.carrier ? this.idx(this.ball.carrier) : -1] : null,
      s: this.safes.map(s => s.hp),
      p: this.pickups.map(p => [p.id, p.kind === 'gem' ? 1 : 0, r2(p.x), r2(p.z)])
    };
  }
}

var createBattle = opts => new ServerBattle({ ...opts, onEnd: () => { } });
var ROKI_CHARS = CHARS;
