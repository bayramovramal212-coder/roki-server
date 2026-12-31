// Oyunun öz döyüş kodunu serverdə işlədir (game-bundle.js build.py ilə yaradılır).
import fs from 'fs';
import vm from 'vm';

const dir = new URL('.', import.meta.url);
const read = f => fs.readFileSync(new URL(f, dir), 'utf8');

/* brauzer əvəzediciləri: server heç nə çəkmir */
const nothing = new Proxy(function () { }, {
  get: (t, k) => k === Symbol.toPrimitive ? () => 0 : k === 'width' || k === 'height' ? 1 : nothing,
  set: () => true, apply: () => nothing, construct: () => nothing
});
const canvas = () => ({ width: 1, height: 1, getContext: () => nothing, toDataURL: () => '', style: {} });
const sandbox = {
  console, Math, Date, JSON, innerWidth: 1280, innerHeight: 720, performance,
  document: { createElement: canvas, createElementNS: canvas }
};
sandbox.window = sandbox; sandbox.self = sandbox; sandbox.globalThis = sandbox;
vm.createContext(sandbox);
vm.runInContext(read('three-lite.js'), sandbox, { filename: 'three-lite.js' });
vm.runInContext("'use strict';\nconst ASSETS = {};\n" + read('game-bundle.js') + '\n' + read('server-battle.js'), sandbox, { filename: 'game.js' });

export const createBattle = sandbox.createBattle;
export const CHARACTERS = sandbox.ROKI_CHARS;
