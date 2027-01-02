// ROKİ STARS serveri: onlayn maçlar (boş yerləri botlar tutur), dost ID-si, istəklər, komanda, Arenalar (klanlar).
// Oyunun özünü də paylayır: http://ÜNVAN:PORT  →  oyun açılır və bu serverə qoşulur.
// Qeyd: parol yoxdur. Hər cihazın ID-si gizli açarla qorunur; data.json server sönəndə qala bilər, pulsuz hostinqlərdə silinə bilər.
import fs from 'fs';
import http from 'http';
import crypto from 'crypto';
import zlib from 'zlib';
import { WebSocketServer } from 'ws';
import { createBattle, CHARACTERS } from './sim.js';

const PORT = process.env.PORT || 8080;
const QUEUE_MS = Number(process.env.ROKI_QUEUE_MS) || 8000;    // başqa oyunçuları gözləmə vaxtı
const START_MS = Number(process.env.ROKI_START_MS ?? 6600);    // klientdə yüklənmə + VS ekranı
const DATA = process.env.ROKI_DATA || new URL('data.json', import.meta.url).pathname;
const MODES = { ko: 6, canalma: 6, football: 6, gems: 10, heist: 10, showdown: 10 };
const PARTY_MAX = 3;

/* ---------- oyun faylı ---------- */
let page = null, pageGz = null;
for (const f of ['public/index.html', 'index.html']) { // qovluqsuz yükləmək də olar
  try { page = fs.readFileSync(new URL(f, import.meta.url)); pageGz = zlib.gzipSync(page); break; } catch { }
}
const web = http.createServer((req, res) => {
  if (req.url === '/health') return res.end('ok');
  if (!page || !/^\/(index\.html)?(\?.*)?$/.test(req.url)) { res.writeHead(404); return res.end('404'); }
  const gz = /gzip/.test(req.headers['accept-encoding'] || '');
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', ...(gz && { 'content-encoding': 'gzip' }) });
  res.end(gz ? pageGz : page);
});
const wss = new WebSocketServer({ server: web, maxPayload: 32768 });

/* ---------- yadda saxlanan məlumat ---------- */
let db = { keys: {}, profiles: {}, friends: {}, inbox: {}, clans: {} };
try { db = { ...db, ...JSON.parse(fs.readFileSync(DATA, 'utf8')) }; } catch { }
let saveT = null;
const save = () => { saveT ||= setTimeout(() => { saveT = null; fs.writeFile(DATA, JSON.stringify(db), () => { }); }, 1000); };

const text = (v, n) => Array.from(String(v ?? '').slice(0, n * 4)).slice(0, n).join(''); // emoji bütöv qalır
const VERSION = 4; // klient köhnə serveri bundan tanıyır
const num = (v, lo, hi, d = 0) => Number.isFinite(+v) ? Math.max(lo, Math.min(hi, +v)) : d;
const send = (ws, data) => { if (ws?.readyState === 1) ws.send(JSON.stringify(data)); };
const isId = id => typeof id === 'string' && /^[ABCDEFGHJKLMNPQRSTUVWXYZ2-9]{10}$/.test(id);
const online = new Map();   // id -> ws
const skinVal = v => ['santa', 'storm', 'legend', 'corsair'].includes(v) ? v : !!v;
const profile = p => ({
  name: text(p.name, 14) || 'Oyunçu', icon: text(p.icon, 2), trophies: num(p.trophies, 0, 1e6),
  brawler: Object.hasOwn(CHARACTERS, p.brawler) ? p.brawler : 'addi', level: Math.round(num(p.level, 1, 11, 1)), skin: skinVal(p.skin)
});
const card = id => ({ id, ...(db.profiles[id] || { name: '?', icon: '01', trophies: 0, brawler: 'addi' }) });
const deliver = (id, msg) => {
  if (!db.keys[id]) return;
  const ws = online.get(id);
  if (ws) return send(ws, msg);
  const box = (db.inbox[id] ||= []).filter(m => !(m.type === msg.type && m.id === msg.id));
  box.push(msg); db.inbox[id] = box.slice(-30); save();
};

/* ---------- dostlar ---------- */
function presence(ws) {
  if (!ws.id) return;
  send(ws, {
    type: 'presence', list: (db.friends[ws.id] || []).map(id => {
      const other = online.get(id), mutual = (db.friends[id] || []).includes(ws.id);
      return { ...card(id), online: !!other && mutual, busy: mutual && !!other?.match };
    })
  });
}
function setFriend(a, b, on) {
  const list = new Set(db.friends[a] || []);
  on ? list.add(b) : list.delete(b);
  db.friends[a] = [...list].slice(0, 100); save();
}

/* ---------- komanda (party) ---------- */
function partyUpdate(party) {
  const msg = { type: 'party', leader: party.leader.id, members: party.members.map(w => card(w.id)) };
  for (const w of party.members) send(w, msg);
}
function leaveParty(ws) {
  const party = ws.party;
  if (!party) return;
  unqueue(ws);
  ws.party = null;
  party.members = party.members.filter(w => w !== ws);
  send(ws, { type: 'party', leader: null, members: [] });
  if (ws === party.leader || party.members.length < 2) {
    for (const w of party.members) { w.party = null; send(w, { type: 'party', leader: null, members: [] }); }
    party.members = [];
  } else partyUpdate(party);
}

/* ---------- növbə ---------- */
const queues = new Map();   // mode -> { groups: [{ members }], timer, since }
const groupOf = ws => ws.party ? ws.party.members : [ws];
const humansIn = q => q.groups.reduce((a, g) => a + g.members.length, 0);
function queueUpdate(mode) {
  const q = queues.get(mode);
  if (!q) return;
  for (const g of q.groups) for (const w of g.members)
    send(w, { type: 'queue', mode, count: humansIn(q), max: MODES[mode], wait: Math.max(0, q.since + QUEUE_MS - Date.now()) });
}
function unqueue(ws) {
  for (const [mode, q] of queues) {
    const g = q.groups.find(g => g.members.includes(ws));
    if (!g) continue;
    q.groups.splice(q.groups.indexOf(g), 1);
    for (const w of g.members) { w.queued = false; send(w, { type: 'unqueued' }); }
    if (q.groups.length) queueUpdate(mode); else { clearTimeout(q.timer); queues.delete(mode); }
  }
}
function enqueue(ws, mode) {
  if (!ws.id || !MODES[mode] || ws.match || (ws.party && ws.party.leader !== ws)) return;
  unqueue(ws);
  const members = groupOf(ws).filter(w => !w.match);
  members.forEach(w => { unqueue(w); w.queued = true; });
  let q = queues.get(mode);
  if (!q) queues.set(mode, q = { groups: [], since: Date.now(), timer: setTimeout(() => launch(mode), QUEUE_MS) });
  q.groups.push({ members });
  queueUpdate(mode);
  if (humansIn(q) >= MODES[mode]) launch(mode);
}

/* qrupları komandalara təsadüfi bölür (bir komanda dostları ayrılmır, fərq ən çox 2) */
function split(mode, groups) {
  if (mode === 'showdown') return groups.map(() => 0);
  const half = MODES[mode] / 2, all = [];
  for (let mask = 0; mask < 1 << groups.length; mask++) {
    const n = [0, 0], teams = groups.map((g, i) => { const t = mask >> i & 1; n[t] += g.members.length; return t; });
    if (n[0] <= half && n[1] <= half) all.push({ teams, diff: Math.abs(n[0] - n[1]) });
  }
  if (!all.length) return null;
  const fair = all.filter(a => a.diff <= 2), pool = fair.length ? fair : all;
  return pool[Math.floor(Math.random() * pool.length)].teams;
}
function launch(mode) {
  const q = queues.get(mode);
  if (!q) return;
  clearTimeout(q.timer); queues.delete(mode);
  const take = [], rest = [];
  for (const g of q.groups) {
    const fits = take.reduce((a, x) => a + x.members.length, 0) + g.members.length <= MODES[mode] && split(mode, [...take, g]);
    (fits ? take : rest).push(g);
  }
  if (take.length) startMatch(mode, take, split(mode, take));
  if (rest.length) {
    queues.set(mode, { groups: rest, since: Date.now(), timer: setTimeout(() => launch(mode), QUEUE_MS) });
    queueUpdate(mode);
  }
}

/* ---------- maç ---------- */
const matches = new Set();
function startMatch(mode, groups, teams) {
  const sockets = [], humans = [];
  groups.forEach((g, i) => g.members.forEach(ws => {
    const p = db.profiles[ws.id];
    sockets.push(ws); humans.push({ team: teams[i], char: p.brawler, level: p.level, skin: p.skin, name: p.name });
  }));
  let battle;
  try { battle = createBattle({ mode, humans }); }
  catch (e) { console.error(e); for (const ws of sockets) { ws.queued = false; send(ws, { type: 'unqueued' }); } return; }
  const match = { battle, seats: new Map(), inputAt: new Map(), timer: null };
  battle.intro = 0.6;
  matches.add(match);
  sockets.forEach((ws, i) => {
    ws.queued = false; ws.match = match; match.seats.set(ws, battle.humanSeats[i]);
    send(ws, { type: 'match', mode, you: battle.humanSeats[i], roster: battle.seats, delay: START_MS });
  });
  let last = 0, n = 0;
  const step = () => {
    const now = Date.now();
    let dt = Math.min(0.2, (now - last) / 1000);
    last = now;
    try {
      for (const [ws, seat] of match.seats) // əlaqəsi donan oyunçu dayanır
        if (now - (match.inputAt.get(ws) || 0) > 1000) { const c = battle.fighters[seat].ctl; if (c) c.mx = c.mz = 0, c.fire = false; }
      while (dt > 1e-4 && !battle.over) { const d = Math.min(0.03, dt); battle.tick(d); dt -= d; }
    } catch (e) { console.error(e); return endMatch(match); }
    if (++n % 2 && !battle.over) return;
    const msg = JSON.stringify({ type: 's', ts: now, s: battle.snapshot(), ev: battle.ev, ...(battle.over && { end: battle.winner }) });
    battle.ev = [];
    for (const ws of match.seats.keys()) if (ws.readyState === 1 && ws.bufferedAmount < 2e5) ws.send(msg);
    if (battle.over || battle.time > 420) endMatch(match);
  };
  match.timer = setTimeout(() => { last = Date.now(); match.timer = setInterval(step, 25); }, START_MS);
}
function endMatch(match) {
  clearTimeout(match.timer); clearInterval(match.timer);
  for (const ws of match.seats.keys()) ws.match = null;
  match.seats.clear();
  matches.delete(match);
}
function leaveMatch(ws) {
  const m = ws.match;
  if (!m) return;
  ws.match = null;
  const seat = m.seats.get(ws);
  m.seats.delete(ws);
  if (!m.seats.size) return endMatch(m);
  if (seat !== undefined) m.battle.toBot(seat);
}
function input(ws, d) {
  const m = ws.match, c = m && m.battle.fighters[m.seats.get(ws)]?.ctl;
  if (!c) return;
  m.inputAt.set(ws, Date.now());
  c.mx = num(d.mx, -1, 1); c.mz = num(d.mz, -1, 1);
  c.aimX = num(d.ax, -1, 1); c.aimZ = num(d.az, -1, 1, 1);
  c.tx = num(d.tx, -60, 60); c.tz = num(d.tz, -60, 60);
  c.fire = !!d.f; c.aiming = !!d.a;
}
function action(ws, d) {
  const m = ws.match, b = m?.battle, f = b?.fighters[m.seats.get(ws)];
  if (!f || !f.ctl || b.over || b.breakT > 0) return;
  const now = Date.now();
  if (now - (ws.lastAct || 0) < 60) return;
  ws.lastAct = now;
  const ax = num(d.ax, -20, 20), az = num(d.az, -20, 20, 1), tx = num(d.tx, -60, 60), tz = num(d.tz, -60, 60);
  if (d.k === 'atk') b.attack(f, ax, az, num(d.d, 0, 20, 3));
  else if (d.k === 'sup') b.useSuper(f, ax, az, tx, tz);
  else if (d.k === 'gad') b.useGadget(f);
  else if (d.k === 'hyp') b.useHyper(f);
}

/* ---------- Arenalar (klanlar) ---------- */
const CLAN_MAX = 30, CLANS_MAX = 500;
const isTag = t => typeof t === 'string' && /^#[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{4,8}$/.test(t);
const clanOf = id => Object.values(db.clans).find(c => c.members[id]);
const snapshot = p => ({ name: text(p?.name, 14) || 'Oyunçu', icon: text(p?.icon, 2), trophies: num(p?.trophies, 0, 1e6), brawler: Object.hasOwn(CHARACTERS, p?.brawler) ? p.brawler : 'addi' });
const chatLine = m => ({ sender: text(m?.sender, 14), icon: text(m?.icon, 2), text: text(m?.text, 160), time: text(m?.time, 5) });
const clanCfg = d => ({ emblem: Math.round(num(d.emblem, 0, 17)), type: Math.round(num(d.ctype ?? d.type, 0, 1)), need: Math.round(num(d.need, 0, 1e5)) });
const clanView = c => ({ ...c, members: Object.entries(c.members).map(([id, p]) => ({ id, ...p, online: online.has(id) })) });
function clanPush(c) {
  const msg = { type: 'clan', clan: clanView(c) };
  for (const id of Object.keys(c.members)) send(online.get(id), msg);
}
function clanLeave(id) {
  const c = clanOf(id);
  if (!c) return;
  delete c.members[id];
  const rest = Object.keys(c.members);
  if (!rest.length) delete db.clans[c.tag];
  else { if (c.leader === id) c.leader = rest[0]; clanPush(c); }
  save();
}
function newTag() {
  const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let tag;
  do tag = '#' + Array.from({ length: 6 }, () => abc[crypto.randomInt(abc.length)]).join(''); while (db.clans[tag]);
  return tag;
}
/* pulsuz hostinqdə server yenidən başlayanda məlumat silinə bilər: üzvün nüsxəsindən bərpa edilir */
function clanRestore(id, have) {
  if (!have || !isTag(have.tag) || db.clans[have.tag] || Object.keys(db.clans).length >= CLANS_MAX) return null;
  const members = {};
  for (const m of (Array.isArray(have.members) ? have.members : []).slice(0, CLAN_MAX))
    if (isId(m?.id) && !clanOf(m.id)) members[m.id] = snapshot(m);
  if (!members[id]) return null;
  const c = { tag: have.tag, name: text(have.name, 18) || 'ARENA', ...clanCfg(have), leader: members[have.leader] ? have.leader : id, members, messages: (Array.isArray(have.messages) ? have.messages : []).slice(-15).map(chatLine) };
  db.clans[c.tag] = c; save();
  return c;
}
const clanHandlers = {
  clan_sync(ws, d) {
    let c = clanOf(ws.id) || clanRestore(ws.id, d.clan);
    if (!c) return send(ws, { type: 'clan', clan: null });
    c.members[ws.id] = snapshot(db.profiles[ws.id]); save();
    clanPush(c);
  },
  clan_list(ws, d) {
    const q = text(d.q, 18).trim().toLowerCase();
    const list = Object.values(db.clans).filter(c => !q || c.name.toLowerCase().includes(q) || c.tag.toLowerCase().includes(q))
      .map(c => ({ tag: c.tag, name: c.name, emblem: c.emblem, type: c.type, need: c.need, count: Object.keys(c.members).length, trophies: Object.values(c.members).reduce((a, p) => a + p.trophies, 0) }))
      .sort((a, b) => b.trophies - a.trophies).slice(0, 40);
    send(ws, { type: 'clan_list', list });
  },
  clan_create(ws, d) {
    const name = text(d.name, 18).trim();
    if (name.length < 3) return send(ws, { type: 'clan_err', why: 'name' });
    if (Object.keys(db.clans).length >= CLANS_MAX || Date.now() - (ws.lastClan || 0) < 5000) return send(ws, { type: 'clan_err', why: 'limit' });
    ws.lastClan = Date.now();
    clanLeave(ws.id);
    const c = { tag: newTag(), name, ...clanCfg(d), leader: ws.id, members: { [ws.id]: snapshot(db.profiles[ws.id]) }, messages: [] };
    db.clans[c.tag] = c; save();
    send(ws, { type: 'clan_joined' });
    clanPush(c);
  },
  clan_join(ws, d) {
    const c = isTag(d.tag) && db.clans[d.tag];
    const fail = why => send(ws, { type: 'clan_err', why });
    if (!c) return fail('gone');
    if (c.members[ws.id]) return;
    if (c.type) return fail('closed');
    if (Object.keys(c.members).length >= CLAN_MAX) return fail('full');
    const p = snapshot(db.profiles[ws.id]);
    if (p.trophies < c.need) return fail('cups');
    clanLeave(ws.id);
    c.members[ws.id] = p; save();
    send(ws, { type: 'clan_joined' });
    clanPush(c);
  },
  clan_leave(ws) { clanLeave(ws.id); send(ws, { type: 'clan', clan: null }); },
  clan_cfg(ws, d) {
    const c = clanOf(ws.id);
    if (!c || c.leader !== ws.id) return;
    const name = text(d.name, 18).trim();
    if (name.length >= 3) c.name = name;
    Object.assign(c, clanCfg({ ...d, emblem: d.emblem ?? c.emblem })); save();
    clanPush(c);
  },
  clan_chat(ws, d) {
    const c = clanOf(ws.id), now = Date.now();
    if (!c || now - (ws.lastChat || 0) < 700) return; // spam qarşısı
    ws.lastChat = now;
    const p = db.profiles[ws.id];
    const message = chatLine({ sender: p.name, icon: p.icon, text: d.text, time: d.time });
    if (!message.text) return;
    c.messages = [...c.messages, message].slice(-50); save();
    for (const id of Object.keys(c.members)) send(online.get(id), { type: 'clan_chat', message });
  }
};

/* ---------- mesajlar ---------- */
const handlers = {
  ping: (ws, d) => send(ws, { type: 'pong', t: d.t }),

  hello(ws, d) {
    const id = d.id, key = text(d.key, 64);
    if (!isId(id) || key.length < 16) return;
    const hash = crypto.createHash('sha256').update(key).digest('hex');
    if (db.keys[id] && db.keys[id] !== hash) return send(ws, { type: 'hello_bad' });
    db.keys[id] = hash;
    const first = ws.id !== id;
    if (first && ws.id) return;
    const old = online.get(id);
    if (old && old !== ws) { send(old, { type: 'hello_bad', other: true }); old.close(); }
    ws.id = id; online.set(id, ws);
    db.profiles[id] = profile(d);
    if (Array.isArray(d.friends)) db.friends[id] = [...new Set(d.friends.filter(f => isId(f) && f !== id))].slice(0, 100);
    save();
    if (first) {
      send(ws, { type: 'hello_ok', v: VERSION });
      for (const m of db.inbox[id] || []) send(ws, m);
      delete db.inbox[id];
    }
    presence(ws);
    if (ws.party) partyUpdate(ws.party);
  },
  who: ws => presence(ws),
  /* dünya reytinqi: ən çox kubok */
  top(ws) {
    if (!ws.id) return;
    const all = Object.entries(db.profiles).sort((a, b) => b[1].trophies - a[1].trophies);
    send(ws, { type: 'top', rank: all.findIndex(([id]) => id === ws.id) + 1, list: all.slice(0, 50).map(([id]) => ({ ...card(id), online: online.has(id) })) });
  },
  search(ws, d) {
    const id = text(d.id, 10);
    send(ws, db.profiles[id] ? { type: 'found', p: { ...card(id), online: online.has(id) } } : { type: 'notfound', id });
  },
  freq(ws, d) {
    if (!ws.id || d.id === ws.id || !db.keys[d.id]) return;
    deliver(d.id, { type: 'freq', id: ws.id, p: card(ws.id) });
    ws.asked.add(d.id);
  },
  fres(ws, d) {
    if (!ws.id || !isId(d.id) || !db.keys[d.id] || d.id === ws.id) return;
    if (d.ok) { setFriend(ws.id, d.id, true); setFriend(d.id, ws.id, true); deliver(d.id, { type: 'fadd', id: ws.id, p: card(ws.id) }); }
    else deliver(d.id, { type: 'fdec', id: ws.id, p: card(ws.id) });
    presence(ws);
    if (online.has(d.id)) presence(online.get(d.id));
  },
  unfriend(ws, d) {
    if (!ws.id || !isId(d.id)) return;
    setFriend(ws.id, d.id, false);
    if ((db.friends[d.id] || []).includes(ws.id)) { setFriend(d.id, ws.id, false); deliver(d.id, { type: 'unfriend', id: ws.id }); }
    if (ws.party?.members.some(w => w.id === d.id)) leaveParty(ws.party.leader === ws ? online.get(d.id) : ws);
  },

  invite(ws, d) {
    const other = online.get(d.id);
    const fail = why => send(ws, { type: 'invite_fail', why });
    if (!ws.id || !other || other === ws || !(db.friends[d.id] || []).includes(ws.id) || !(db.friends[ws.id] || []).includes(d.id)) return fail('offline');
    if (ws.party && ws.party.leader !== ws) return fail('leader');
    if (ws.party && ws.party.members.length >= PARTY_MAX) return fail('full');
    if (other.party || other.match) return fail('busy');
    other.invites.add(ws.id);
    send(other, { type: 'invite', p: card(ws.id) });
  },
  ires(ws, d) {
    if (!ws.invites.delete(d.id)) return;
    const host = online.get(d.id);
    if (!d.ok) return send(host, { type: 'invite_no', p: card(ws.id) });
    if (!host || ws.party || ws.match || (host.party && (host.party.leader !== host || host.party.members.length >= PARTY_MAX))) return send(ws, { type: 'invite_fail', why: 'busy' });
    unqueue(ws); unqueue(host);
    const party = host.party || (host.party = { leader: host, members: [host] });
    party.members.push(ws); ws.party = party;
    partyUpdate(party);
  },
  pleave: ws => leaveParty(ws),

  queue: (ws, d) => enqueue(ws, d.mode),
  unqueue: ws => unqueue(ws),
  in: input,
  act: action,
  leave_match: ws => leaveMatch(ws)
};
for (const [type, fn] of Object.entries(clanHandlers)) handlers[type] = (ws, d) => ws.id && db.profiles[ws.id] && fn(ws, d);

wss.on('connection', ws => {
  ws.invites = new Set(); ws.asked = new Set(); ws.budget = 120; ws.alive = true;
  ws.on('error', () => { });
  ws.on('pong', () => ws.alive = true);
  ws.on('message', raw => {
    if (--ws.budget < 0) return; // saniyədə ən çox 60 mesaj
    let data;
    try { data = JSON.parse(raw.toString()); } catch { return; }
    if (!data || typeof data !== 'object' || !Object.hasOwn(handlers, data.type)) return;
    try { handlers[data.type](ws, data); } catch (e) { console.error(data.type, e); }
  });
  ws.on('close', () => {
    leaveMatch(ws); unqueue(ws); leaveParty(ws);
    if (ws.id && online.get(ws.id) === ws) { online.delete(ws.id); const c = clanOf(ws.id); if (c) clanPush(c); }
  });
});
setInterval(() => { for (const ws of wss.clients) ws.budget = Math.min(120, ws.budget + 60); }, 1000);
setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.alive) { ws.terminate(); continue; }
    ws.alive = false; ws.ping();
  }
}, 15000);

const SELF = process.env.RENDER_EXTERNAL_URL;
if (SELF) setInterval(() => fetch(SELF + '/health').catch(() => { }), 10 * 60 * 1000);

/* yeni versiya gəlib: maçlar bitən kimi çıx, yükləyici yenisini açacaq */
if (process.send) {
  process.on('message', m => { if (m?.type === 'drain') setInterval(() => { if (!matches.size) { try { fs.writeFileSync(DATA, JSON.stringify(db)); } catch { } process.exit(0); } }, 1000); });
  process.on('disconnect', () => process.exit(0));
}
web.listen(PORT, () => console.log(`ROKİ STARS server işləyir: http://localhost:${PORT}`));
