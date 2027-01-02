// ROKİ STARS server yükləyicisi. Oyun serveri app.js faylındadır.
// Bu fayl GitHub-dakı son versiyanı özü götürür: yeniləmə üçün Render-də heç nə basmaq lazım deyil.
// Diqqət: GitHub-dakı "main" budağına nə göndərilsə, server onu işə salır.
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { spawn } from 'child_process';
import { fileURLToPath } from 'url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const RAW = process.env.ROKI_UPDATE_URL || 'https://raw.githubusercontent.com/bayramovramal212-coder/roki-server/main/';
const EVERY = Number(process.env.ROKI_UPDATE_MS) || 3 * 60 * 1000;
const FILES = ['app.js', 'sim.js', 'server-battle.js', 'three-lite.js', 'game-bundle.js', 'index.html'];
const LIVE = path.join(HERE, '.live');
const version = dir => { try { return Number(JSON.parse(fs.readFileSync(path.join(dir, 'version.json'), 'utf8')).v) || 0; } catch { return 0; } };
const get = async name => {
  const res = await fetch(`${RAW}${name}?t=${Date.now()}`, { signal: AbortSignal.timeout(30000) });
  if (!res.ok) throw new Error(`${name}: ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
};

let dir = HERE, child = null, next = null, started = 0, stopping = false, checking = false, killer = null;
const bad = new Set();

function start() {
  started = Date.now();
  child = spawn(process.execPath, [path.join(dir, 'app.js')], {
    stdio: ['inherit', 'inherit', 'inherit', 'ipc'],
    env: { ...process.env, ROKI_DATA: process.env.ROKI_DATA || path.join(HERE, 'data.json') }
  });
  console.log(`versiya ${version(dir)} işə düşür`);
  child.on('exit', code => {
    clearTimeout(killer);
    if (stopping) process.exit(code || 0);
    if (next) { dir = next; next = null; return start(); }
    // yeni versiya dərhal çökürsə, paketdəki versiyaya qayıdılır
    if (dir !== HERE && Date.now() - started < 30000) { bad.add(version(dir)); dir = HERE; }
    setTimeout(start, 2000);
  });
}

async function check() {
  if (checking || next || stopping) return;
  checking = true;
  try {
    const manifest = JSON.parse(await get('version.json'));
    const v = Number(manifest.v);
    if (!(v > version(dir)) || bad.has(v)) return;
    const target = path.join(LIVE, String(v));
    fs.mkdirSync(target, { recursive: true });
    for (const f of FILES) {
      const data = await get(f);
      if (crypto.createHash('sha256').update(data).digest('hex') !== manifest.files[f]) throw new Error(`${f} hələ tam yenilənməyib`);
      fs.writeFileSync(path.join(target, f), data);
    }
    fs.writeFileSync(path.join(target, 'version.json'), JSON.stringify(manifest));
    for (const old of fs.readdirSync(LIVE)) if (old !== String(v) && path.join(LIVE, old) !== dir) fs.rmSync(path.join(LIVE, old), { recursive: true, force: true });
    next = target;
    console.log(`yeni versiya ${v} yükləndi`);
    child.connected && child.send({ type: 'drain' }); // davam edən maçlar bitəndən sonra keçir
    killer = setTimeout(() => child.kill(), 6 * 60 * 1000);
  } catch (e) { console.log('yeniləmə yoxlanmadı:', e.message); }
  finally { checking = false; }
}

for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => { stopping = true; child ? child.kill(sig) : process.exit(0); });
start();
if (RAW !== 'off') { setTimeout(check, 4000); setInterval(check, EVERY); }
