/* three.js r160 API-nin kiçik bir hissəsi: server döyüşü şəkil çəkmədən hesablayır. */
(() => {
const T = {};
T.FrontSide = 0; T.BackSide = 1; T.DoubleSide = 2; T.LinearFilter = 1006; T.SRGBColorSpace = 'srgb'; T.RepeatWrapping = 1000; T.PCFSoftShadowMap = 2;
class V2 { constructor(x = 0, y = 0) { this.x = x; this.y = y; } set(x, y) { this.x = x; this.y = y; return this; } }
class V3 {
  constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z; }
  set(x, y, z) { this.x = x; this.y = y; this.z = z; return this; }
  setScalar(s) { return this.set(s, s, s); }
  copy(v) { return this.set(v.x, v.y, v.z); }
  clone() { return new V3(this.x, this.y, this.z); }
  add(v) { this.x += v.x; this.y += v.y; this.z += v.z; return this; }
  sub(v) { this.x -= v.x; this.y -= v.y; this.z -= v.z; return this; }
  addScaledVector(v, s) { this.x += v.x * s; this.y += v.y * s; this.z += v.z * s; return this; }
  multiplyScalar(s) { this.x *= s; this.y *= s; this.z *= s; return this; }
  subVectors(a, b) { return this.set(a.x - b.x, a.y - b.y, a.z - b.z); }
  crossVectors(a, b) { return this.set(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x); }
  dot(v) { return this.x * v.x + this.y * v.y + this.z * v.z; }
  length() { return Math.hypot(this.x, this.y, this.z); }
  normalize() { return this.multiplyScalar(1 / (this.length() || 1)); }
  distanceTo(v) { return Math.hypot(this.x - v.x, this.y - v.y, this.z - v.z); }
  lerp(v, a) { this.x += (v.x - this.x) * a; this.y += (v.y - this.y) * a; this.z += (v.z - this.z) * a; return this; }
  applyMatrix4(m) { const e = m.e, { x, y, z } = this; const w = 1 / (e[3] * x + e[7] * y + e[11] * z + e[15]);
    return this.set((e[0] * x + e[4] * y + e[8] * z + e[12]) * w, (e[1] * x + e[5] * y + e[9] * z + e[13]) * w, (e[2] * x + e[6] * y + e[10] * z + e[14]) * w); }
  project(c) { c.updateMatrixWorld(); return this.applyMatrix4(c.matrixWorldInverse).applyMatrix4(c.projectionMatrix); }
  unproject(c) { c.updateMatrixWorld(); return this.applyMatrix4(c.projectionMatrix.clone().invert()).applyMatrix4(c.matrixWorld); }
}
class Euler { constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z; } set(x, y, z) { this.x = x; this.y = y; this.z = z; return this; } copy(e) { return this.set(e.x, e.y, e.z); } }
class Quat {
  constructor() { this.x = 0; this.y = 0; this.z = 0; this.w = 1; }
  setFromEuler(e) { const c1 = Math.cos(e.x / 2), c2 = Math.cos(e.y / 2), c3 = Math.cos(e.z / 2), s1 = Math.sin(e.x / 2), s2 = Math.sin(e.y / 2), s3 = Math.sin(e.z / 2);
    this.x = s1 * c2 * c3 + c1 * s2 * s3; this.y = c1 * s2 * c3 - s1 * c2 * s3; this.z = c1 * c2 * s3 + s1 * s2 * c3; this.w = c1 * c2 * c3 - s1 * s2 * s3; return this; }
  setFromUnitVectors(a, b) { let r = a.dot(b) + 1; if (r < 1e-8) { r = 0; if (Math.abs(a.x) > Math.abs(a.z)) { this.x = -a.y; this.y = a.x; this.z = 0; } else { this.x = 0; this.y = -a.z; this.z = a.y; } }
    else { this.x = a.y * b.z - a.z * b.y; this.y = a.z * b.x - a.x * b.z; this.z = a.x * b.y - a.y * b.x; } this.w = r;
    const l = Math.hypot(this.x, this.y, this.z, this.w); this.x /= l; this.y /= l; this.z /= l; this.w /= l; return this; }
}
class M4 {
  constructor() { this.e = [1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1]; }
  clone() { const m = new M4(); m.e = this.e.slice(); return m; }
  compose(p, q, s) { const { x, y, z, w } = q, x2 = x + x, y2 = y + y, z2 = z + z, xx = x * x2, xy = x * y2, xz = x * z2, yy = y * y2, yz = y * z2, zz = z * z2, wx = w * x2, wy = w * y2, wz = w * z2;
    this.e = [(1 - (yy + zz)) * s.x, (xy + wz) * s.x, (xz - wy) * s.x, 0, (xy - wz) * s.y, (1 - (xx + zz)) * s.y, (yz + wx) * s.y, 0, (xz + wy) * s.z, (yz - wx) * s.z, (1 - (xx + yy)) * s.z, 0, p.x, p.y, p.z, 1]; return this; }
  multiplyMatrices(a, b) { const r = new Array(16); for (let c = 0; c < 4; c++) for (let w = 0; w < 4; w++) r[c * 4 + w] = a.e[w] * b.e[c * 4] + a.e[4 + w] * b.e[c * 4 + 1] + a.e[8 + w] * b.e[c * 4 + 2] + a.e[12 + w] * b.e[c * 4 + 3]; this.e = r; return this; }
  invert() { const m = this.e.slice(), inv = [1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1];
    for (let i = 0; i < 4; i++) { let p = i; for (let r = i + 1; r < 4; r++) if (Math.abs(m[r * 4 + i]) > Math.abs(m[p * 4 + i])) p = r;
      for (let k = 0; k < 4; k++) { [m[i * 4 + k], m[p * 4 + k]] = [m[p * 4 + k], m[i * 4 + k]]; [inv[i * 4 + k], inv[p * 4 + k]] = [inv[p * 4 + k], inv[i * 4 + k]]; }
      const d = m[i * 4 + i] || 1e-12; for (let k = 0; k < 4; k++) { m[i * 4 + k] /= d; inv[i * 4 + k] /= d; }
      for (let r = 0; r < 4; r++) if (r !== i) { const f = m[r * 4 + i]; for (let k = 0; k < 4; k++) { m[r * 4 + k] -= f * m[i * 4 + k]; inv[r * 4 + k] -= f * inv[i * 4 + k]; } } }
    this.e = inv; return this; }
}
const lin = c => c < 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
class Color {
  constructor(v = 0xffffff) { this.set(v); }
  set(v) { if (v instanceof Color) return this.copy(v); if (typeof v === 'string') v = parseInt(v.slice(1), 16); if (typeof v !== 'number' || isNaN(v)) throw new Error('bad color ' + v); return this.setHex(v); }
  setHex(h) { this.r = lin((h >> 16 & 255) / 255); this.g = lin((h >> 8 & 255) / 255); this.b = lin((h & 255) / 255); return this; }
  setRGB(r, g, b) { this.r = r; this.g = g; this.b = b; return this; }
  copy(c) { return this.setRGB(c.r, c.g, c.b); }
  clone() { return new Color().copy(c => c).copy(this); }
}
Color.prototype.clone = function () { const c = new Color(0); c.copy(this); return c; };
class Attr {
  constructor(a, n) { this.array = a; this.itemSize = n; }
  get count() { return this.array.length / this.itemSize; }
  getX(i) { return this.array[i * this.itemSize]; } getY(i) { return this.array[i * this.itemSize + 1]; } getZ(i) { return this.array[i * this.itemSize + 2]; }
  setXYZ(i, x, y, z) { const o = i * this.itemSize; this.array[o] = x; this.array[o + 1] = y; this.array[o + 2] = z; return this; }
}
class F32 extends Attr { constructor(a, n) { super(a instanceof Float32Array ? a : new Float32Array(a), n); } }
class Geo {
  constructor() { this.attributes = {}; this.index = null; this.ver = 0; }
  setAttribute(n, a) { this.attributes[n] = a; return this; }
  setIndex(i) { this.index = Array.isArray(i) ? new Attr(new Uint32Array(i), 1) : i; return this; }
  applyMatrix4(m) { const P = this.attributes.position, N = this.attributes.normal, v = new V3(); const n = m.clone().invert();
    for (let i = 0; i < P.count; i++) { v.set(P.getX(i), P.getY(i), P.getZ(i)).applyMatrix4(m); P.setXYZ(i, v.x, v.y, v.z);
      if (N) { const x = N.getX(i), y = N.getY(i), z = N.getZ(i), e = n.e; v.set(e[0] * x + e[1] * y + e[2] * z, e[4] * x + e[5] * y + e[6] * z, e[8] * x + e[9] * y + e[10] * z).normalize(); N.setXYZ(i, v.x, v.y, v.z); } }
    this.ver++; return this; }
  translate(x, y, z) { return this.applyMatrix4(new M4().compose(new V3(x, y, z), new Quat(), new V3(1, 1, 1))); }
  scale(x, y, z) { return this.applyMatrix4(new M4().compose(new V3(), new Quat(), new V3(x, y, z))); }
  rotateX(a) { return this.applyMatrix4(new M4().compose(new V3(), new Quat().setFromEuler(new Euler(a, 0, 0)), new V3(1, 1, 1))); }
  rotateY(a) { return this.applyMatrix4(new M4().compose(new V3(), new Quat().setFromEuler(new Euler(0, a, 0)), new V3(1, 1, 1))); }
  rotateZ(a) { return this.applyMatrix4(new M4().compose(new V3(), new Quat().setFromEuler(new Euler(0, 0, a)), new V3(1, 1, 1))); }
  clone() { const g = new Geo(); for (const k in this.attributes) { const a = this.attributes[k]; g.attributes[k] = new Attr(a.array.slice(), a.itemSize); } if (this.index) g.index = new Attr(this.index.array.slice(), 1); return g; }
  dispose() {}
}
function param(nu, nv, fn) { const g = new Geo(), pos = [], nor = [], uv = [], idx = [];
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) { const [p, n] = fn(i / nu, j / nv); pos.push(...p); nor.push(...n); uv.push(i / nu, 1 - j / nv); }
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = j * (nu + 1) + i, b = a + nu + 1; idx.push(a, b, a + 1, b, b + 1, a + 1); }
  g.setAttribute('position', new F32(pos, 3)); g.setAttribute('normal', new F32(nor, 3)); g.setAttribute('uv', new F32(uv, 2)); g.setIndex(idx); return g; }
function join(list) { const g = new Geo(), pos = [], nor = [], uv = [], idx = []; let v = 0;
  for (const s of list) { pos.push(...s.attributes.position.array); nor.push(...s.attributes.normal.array); uv.push(...s.attributes.uv.array); for (const i of s.index.array) idx.push(i + v); v += s.attributes.position.count; }
  g.setAttribute('position', new F32(pos, 3)); g.setAttribute('normal', new F32(nor, 3)); g.setAttribute('uv', new F32(uv, 2)); g.setIndex(idx); return g; }
const PI = Math.PI;
T.SphereGeometry = function (r = 1, w = 32, h = 16, ps = 0, pl = PI * 2, ts = 0, tl = PI) { return param(w, h, (u, v) => { const phi = ps + u * pl, th = ts + v * tl; const n = [-Math.cos(phi) * Math.sin(th), Math.cos(th), Math.sin(phi) * Math.sin(th)]; return [n.map(c => c * r), n]; }); };
function disc(ri, ro, seg, y, ny, ts = 0, tl = PI * 2) { return param(seg, 1, (u, v) => { const a = ts + u * tl, r = ny > 0 ? (v ? ro : ri) : (v ? ri : ro); return [[Math.sin(a) * r, y, Math.cos(a) * r], [0, ny, 0]]; }); }
T.CylinderGeometry = function (rt = 1, rb = 1, h = 1, s = 32, hs = 1, open = false) { const slope = (rb - rt) / h;
  const side = param(s, 1, (u, v) => { const a = u * PI * 2, r = v ? rb : rt, n = new V3(Math.sin(a), slope, Math.cos(a)).normalize(); return [[Math.sin(a) * r, v ? -h / 2 : h / 2, Math.cos(a) * r], [n.x, n.y, n.z]]; });
  if (open) return side; const l = [side]; if (rt > 0) l.push(disc(0, rt, s, h / 2, 1)); if (rb > 0) l.push(disc(0, rb, s, -h / 2, -1)); return join(l); };
T.ConeGeometry = function (r = 1, h = 1, s = 32) { return T.CylinderGeometry(0, r, h, s, 1, false); };
T.TorusGeometry = function (R = 1, r = 0.4, rs = 12, ts = 48, arc = PI * 2) { return param(ts, rs, (u, v) => { const a = u * arc, b = -v * PI * 2; const n = [Math.cos(b) * Math.cos(a), Math.cos(b) * Math.sin(a), Math.sin(b)]; return [[(R + r * Math.cos(b)) * Math.cos(a), (R + r * Math.cos(b)) * Math.sin(a), r * Math.sin(b)], n]; }); };
T.LatheGeometry = function (pts, s = 12, ps = 0, pl = PI * 2) { const n = pts.length - 1; const g = param(s, n, (u, v) => { const j = Math.round(v * n), a = ps + u * pl, p = pts[j]; const p0 = pts[Math.max(0, j - 1)], p1 = pts[Math.min(n, j + 1)]; let dx = p1.y - p0.y, dy = -(p1.x - p0.x); const l = Math.hypot(dx, dy) || 1; dx /= l; dy /= l; return [[p.x * Math.sin(a), p.y, p.x * Math.cos(a)], [dx * Math.sin(a), dy, dx * Math.cos(a)]]; }); const I = g.index.array; for (let i = 0; i < I.length; i += 3) { const t = I[i + 1]; I[i + 1] = I[i + 2]; I[i + 2] = t; } return g; };
T.BoxGeometry = function (w = 1, h = 1, d = 1, ws = 1, hs = 1, ds = 1) { const faces = [];
  const face = (ax, sign, ua, va, us, vs, du, dv, nu, nv) => param(nu, nv, (u, v) => { const p = [0, 0, 0], n = [0, 0, 0]; p[ax] = sign; p[ua] = (u - 0.5) * du * us; p[va] = (0.5 - v) * dv * vs; n[ax] = Math.sign(sign); return [p, n]; });
  faces.push(face(0, w / 2, 2, 1, -1, 1, d, h, ds, hs), face(0, -w / 2, 2, 1, 1, 1, d, h, ds, hs), face(1, h / 2, 0, 2, 1, -1, w, d, ws, ds), face(1, -h / 2, 0, 2, 1, 1, w, d, ws, ds), face(2, d / 2, 0, 1, 1, 1, w, h, ws, hs), face(2, -d / 2, 0, 1, -1, 1, w, h, ws, hs));
  return join(faces); };
T.PlaneGeometry = function (w = 1, h = 1, ws = 1, hs = 1) { return param(ws, hs, (u, v) => [[(u - 0.5) * w, (0.5 - v) * h, 0], [0, 0, 1]]); };
T.RingGeometry = function (ri = 0.5, ro = 1, s = 32, ps = 1, ts = 0, tl = PI * 2) { return param(s, 1, (u, v) => { const a = ts + u * tl, r = v ? ro : ri; return [[Math.cos(a) * r, Math.sin(a) * r, 0], [0, 0, 1]]; }); };
T.CircleGeometry = function (r = 1, s = 32, ts = 0, tl = PI * 2) { return T.RingGeometry(0, r, s, 1, ts, tl); };
T.OctahedronGeometry = function (r = 1) { const g = new Geo(), pos = [], nor = [], uv = [], idx = []; let k = 0;
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) { const t = [[sx * r, 0, 0], [0, sy * r, 0], [0, 0, sz * r]]; if (sx * sy * sz < 0) [t[1], t[2]] = [t[2], t[1]]; const n = new V3(sx, sy, sz).normalize(); for (const p of t) { pos.push(...p); nor.push(n.x, n.y, n.z); uv.push(0, 0); idx.push(k++); } }
  g.setAttribute('position', new F32(pos, 3)); g.setAttribute('normal', new F32(nor, 3)); g.setAttribute('uv', new F32(uv, 2)); g.setIndex(idx); return g; };

class Mat { constructor(o = {}) { this.color = new Color(0xffffff); this.opacity = 1; this.transparent = false; this.side = 0; this.depthWrite = true; this.depthTest = true; this.vertexColors = false; this.map = null;
  if (this.lit) this.emissive = new Color(0);
  for (const k in o) { if (k === 'color' || k === 'specular' || k === 'emissive') this[k] = new Color(o[k]); else this[k] = o[k]; } }
  clone() { const m = new this.constructor(); Object.assign(m, this); m.color = this.color.clone(); if (this.emissive) m.emissive = this.emissive.clone(); return m; }
  dispose() {} }
class Basic extends Mat {} Basic.prototype.mode = 0;
class Toon extends Mat {} Toon.prototype.mode = 1; Toon.prototype.lit = true;
class Phong extends Mat {} Phong.prototype.mode = 2; Phong.prototype.lit = true;
class Lambert extends Mat {} Lambert.prototype.mode = 3; Lambert.prototype.lit = true;
class Tex { constructor() { this.wrapS = this.wrapT = 0; this.repeat = new V2(1, 1); this.needsUpdate = false; } dispose() {} }
class CanvasTex extends Tex { constructor(c) { super(); this.image = c; } }
class DataTex extends Tex { constructor(d, w, h) { super(); this.data = d; } }
class Obj {
  constructor() { this.position = new V3(); this.rotation = new Euler(); this.scale = new V3(1, 1, 1); this.children = []; this.visible = true; this.userData = {}; this.matrixWorld = new M4(); this.parent = null; this.renderOrder = 0; this.quaternion = null; }
  add(...o) { for (const c of o) { if (c.parent) c.parent.remove(c); c.parent = this; this.children.push(c); } return this; }
  remove(...o) { for (const c of o) { const i = this.children.indexOf(c); if (i >= 0) { this.children.splice(i, 1); c.parent = null; } } return this; }
  traverse(f) { f(this); this.children.forEach(c => c.traverse(f)); }
  local() { return new M4().compose(this.position, this.quaternion || new Quat().setFromEuler(this.rotation), this.scale); }
  updateMatrixWorld() { this.matrixWorld = this.parent ? new M4().multiplyMatrices(this.parent.matrixWorld, this.local()) : this.local(); this.children.forEach(c => c.updateMatrixWorld()); }
}
class Mesh extends Obj { constructor(g, m) { super(); this.geometry = g; this.material = m; } }
class Light extends Obj { constructor(c, i = 1) { super(); this.color = new Color(c); this.intensity = i; this.target = new Obj(); this.shadow = { mapSize: new V2(), camera: {}, bias: 0, normalBias: 0 }; } }
class Hemi extends Light { constructor(sky, ground, i) { super(sky, i); this.ground = new Color(ground); } }
class Dir extends Light {}
class Cam extends Obj {
  constructor(fov, aspect, near, far) { super(); Object.assign(this, { fov, aspect, near, far }); this.projectionMatrix = new M4(); this.matrixWorldInverse = new M4(); this.updateProjectionMatrix(); this.target = null; }
  updateProjectionMatrix() { const t = this.near * Math.tan(this.fov * PI / 360), r = t * this.aspect, n = this.near, f = this.far; this.projectionMatrix.e = [n / r, 0, 0, 0, 0, n / t, 0, 0, 0, 0, -(f + n) / (f - n), -1, 0, 0, -2 * f * n / (f - n), 0]; }
  lookAt(x, y, z) { const tg = x instanceof V3 ? x : new V3(x, y, z); const fz = this.position.clone().sub(tg).normalize(), fx = new V3().crossVectors(new V3(0, 1, 0), fz).normalize(), fy = new V3().crossVectors(fz, fx); this.look = [fx, fy, fz]; }
  updateMatrixWorld() { const [x, y, z] = this.look || [new V3(1, 0, 0), new V3(0, 1, 0), new V3(0, 0, 1)], p = this.position; this.matrixWorld.e = [x.x, x.y, x.z, 0, y.x, y.y, y.z, 0, z.x, z.y, z.z, 0, p.x, p.y, p.z, 1]; this.matrixWorldInverse = this.matrixWorld.clone().invert(); }
}
const VS = `attribute vec3 position,normal,color;attribute vec2 uv;uniform mat4 uVP,uM;uniform vec2 uRep;varying vec3 vN,vC,vW;varying vec2 vU;
void main(){vec4 w=uM*vec4(position,1.);vW=w.xyz;vN=mat3(uM)*normal;vC=color;vU=uv*uRep;gl_Position=uVP*w;}`;
const FS = `precision highp float;varying vec3 vN,vC,vW;varying vec2 vU;uniform vec3 uColor,uEm,uSun,uSunC,uSky,uGnd,uCam;uniform float uOp,uVC,uMap;uniform int uMode;uniform sampler2D uTex;
vec3 srgb(vec3 c){return mix(c*12.92,1.055*pow(c,vec3(1./2.4))-.055,step(.0031308,c));}
vec3 tolin(vec3 c){return mix(c/12.92,pow((c+.055)/1.055,vec3(2.4)),step(.04045,c));}
float ramp(float x){float t=clamp(x,0.,1.)*7.;float v[8];v[0]=84.;v[1]=88.;v[2]=100.;v[3]=130.;v[4]=190.;v[5]=228.;v[6]=248.;v[7]=255.;float r=0.;for(int i=0;i<7;i++){if(t>=float(i))r=mix(v[i],v[i+1],clamp(t-float(i),0.,1.));}return r/255.;}
void main(){vec3 base=uColor;if(uVC>.5)base*=vC;float a=uOp;if(uMap>.5){vec4 t=texture2D(uTex,vU);base*=tolin(t.rgb);a*=t.a;}
vec3 col=base;if(uMode>0){vec3 n=normalize(vN);if(!gl_FrontFacing)n=-n;float d=dot(n,uSun);vec3 direct=uMode==1?vec3(ramp(d*.5+.5)):vec3(max(d,0.));vec3 hemi=mix(uGnd,uSky,n.y*.5+.5);
col=base*(direct*uSunC+hemi)/3.14159+uEm;if(uMode==2){vec3 h=normalize(uSun+normalize(uCam-vW));col+=pow(max(dot(n,h),0.),55.)*.22*uSunC/3.14159;}}
gl_FragColor=vec4(srgb(clamp(col,0.,1.)),a);}`;
T.WebGLRenderer = class {
  constructor(o = {}) { this.domElement = o.canvas || document.createElement('canvas'); this.shadowMap = {}; this.pr = 1; const gl = this.gl = this.domElement.getContext('webgl2', { antialias: true, alpha: true, preserveDrawingBuffer: true });
    const sh = (t, s) => { const x = gl.createShader(t); gl.shaderSource(x, s); gl.compileShader(x); if (!gl.getShaderParameter(x, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(x)); return x; };
    const p = this.prog = gl.createProgram(); gl.attachShader(p, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, FS));
    ['position', 'normal', 'color', 'uv'].forEach((n, i) => gl.bindAttribLocation(p, i, n)); gl.linkProgram(p); gl.useProgram(p);
    this.u = {}; for (const n of 'uVP uM uRep uColor uEm uSun uSunC uSky uGnd uCam uOp uVC uMap uMode'.split(' ')) this.u[n] = gl.getUniformLocation(p, n);
    this.bufs = new WeakMap(); this.texs = new WeakMap(); this.info = { calls: 0 }; }
  setPixelRatio(p) { this.pr = p; }
  setSize(w, h, style) { this.domElement.width = w * this.pr; this.domElement.height = h * this.pr; if (style !== false) { this.domElement.style.width = w + 'px'; this.domElement.style.height = h + 'px'; } }
  setClearColor() {}
  dispose() {} forceContextLoss() {}
  buf(g) { let b = this.bufs.get(g); if (b && b.ver === g.ver) return b; const gl = this.gl; b = { ver: g.ver, a: {} };
    for (const [n, i] of [['position', 0], ['normal', 1], ['color', 2], ['uv', 3]]) { const a = g.attributes[n]; if (!a) continue; const x = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, x); gl.bufferData(gl.ARRAY_BUFFER, a.array, gl.STATIC_DRAW); b.a[i] = [x, a.itemSize]; }
    const ix = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ix); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, g.index.array instanceof Uint32Array ? g.index.array : new Uint32Array(g.index.array), gl.STATIC_DRAW); b.ix = ix; b.n = g.index.array.length; this.bufs.set(g, b); return b; }
  tex(t) { let x = this.texs.get(t); if (x && !t.needsUpdate) return x; const gl = this.gl; x = x || gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, x); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, t.image); gl.generateMipmap(gl.TEXTURE_2D);
    if (!t.wrapS) { gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); } t.needsUpdate = false; this.texs.set(t, x); return x; }
  render(scene, cam) { const gl = this.gl, u = this.u; scene.updateMatrixWorld(); cam.updateMatrixWorld();
    const vp = new M4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); const op = [], tr = []; let sun = new V3(0, 1, 0), sunC = [0, 0, 0], sky = [0, 0, 0], gnd = [0, 0, 0];
    const walk = o => { if (!o.visible) return; if (o instanceof Mesh) (o.material.transparent ? tr : op).push(o); if (o instanceof Dir) { sun = o.position.clone().sub(o.target.position).normalize(); sunC = [o.color.r, o.color.g, o.color.b].map(c => c * o.intensity); } if (o instanceof Hemi) { sky = [o.color.r, o.color.g, o.color.b].map(c => c * o.intensity); gnd = [o.ground.r, o.ground.g, o.ground.b].map(c => c * o.intensity); } o.children.forEach(walk); };
    walk(scene); const dist = m => Math.hypot(m.matrixWorld.e[12] - cam.position.x, m.matrixWorld.e[13] - cam.position.y, m.matrixWorld.e[14] - cam.position.z);
    tr.sort((a, b) => (a.renderOrder - b.renderOrder) || (dist(b) - dist(a)));
    gl.viewport(0, 0, this.domElement.width, this.domElement.height);
    const bg = scene.background; if (bg && bg.image) { if (this._bg !== bg) { this._bg = bg; this.domElement.style.background = `url(${bg.image.toDataURL()}) 0 0/100% 100%`; } } else if (this._bg) { this._bg = null; this.domElement.style.background = ''; }
    if (bg && bg.r !== undefined) { const s = c => c <= .0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - .055; gl.clearColor(s(bg.r), s(bg.g), s(bg.b), 1); } else gl.clearColor(0, 0, 0, 0);
    if (bg && bg.r !== undefined) {}  gl.depthMask(true); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); gl.enable(gl.DEPTH_TEST);
    gl.useProgram(this.prog); gl.uniformMatrix4fv(u.uVP, false, vp.e); gl.uniform3f(u.uSun, sun.x, sun.y, sun.z); gl.uniform3fv(u.uSunC, sunC); gl.uniform3fv(u.uSky, sky); gl.uniform3fv(u.uGnd, gnd); gl.uniform3f(u.uCam, cam.position.x, cam.position.y, cam.position.z);
    this.info.calls = op.length + tr.length;
    for (const m of [...op, ...tr]) { const mt = m.material, b = this.buf(m.geometry);
      for (let i = 0; i < 4; i++) { if (b.a[i]) { gl.bindBuffer(gl.ARRAY_BUFFER, b.a[i][0]); gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, b.a[i][1], gl.FLOAT, false, 0, 0); } else { gl.disableVertexAttribArray(i); gl.vertexAttrib3f(i, 1, 1, 1); } }
      let mw = m.matrixWorld;
      if (m.isSprite) { const c = cam.matrixWorld.e, w = mw.e, sx = m.scale.x, sy = m.scale.y; mw = new M4(); mw.e = [c[0] * sx, c[1] * sx, c[2] * sx, 0, c[4] * sy, c[5] * sy, c[6] * sy, 0, c[8], c[9], c[10], 0, w[12], w[13], w[14], 1]; }
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, b.ix); gl.uniformMatrix4fv(u.uM, false, mw.e); gl.uniform3f(u.uColor, mt.color.r, mt.color.g, mt.color.b);
      const em = mt.emissive || { r: 0, g: 0, b: 0 }; gl.uniform3f(u.uEm, em.r, em.g, em.b); gl.uniform1f(u.uOp, mt.transparent ? mt.opacity : 1); gl.uniform1f(u.uVC, mt.vertexColors ? 1 : 0); gl.uniform1i(u.uMode, mt.mode);
      gl.uniform1f(u.uMap, mt.map ? 1 : 0); if (mt.map) { gl.bindTexture(gl.TEXTURE_2D, this.tex(mt.map)); gl.uniform2f(u.uRep, mt.map.repeat.x, mt.map.repeat.y); } else gl.uniform2f(u.uRep, 1, 1);
      if (mt.side === 2) gl.disable(gl.CULL_FACE); else { gl.enable(gl.CULL_FACE); gl.cullFace(mt.side === 1 ? gl.FRONT : gl.BACK); }
      if (mt.transparent) { gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); } else gl.disable(gl.BLEND);
      gl.depthMask(mt.depthWrite); if (mt.depthTest) gl.enable(gl.DEPTH_TEST); else gl.disable(gl.DEPTH_TEST);
      gl.drawElements(gl.TRIANGLES, b.n, gl.UNSIGNED_INT, 0); }
  }
};
class Sprite extends Mesh { constructor(m) { super(T._plane || (T._plane = new T.PlaneGeometry(1, 1)), m); m.mode = 0; m.side = 2; this.isSprite = true; } }
T.Sprite = Sprite; T.SpriteMaterial = class extends Basic {};
T.TextureLoader = class { load(url) { const t = new Tex(); t.wrapS = t.wrapT = 0; const c = document.createElement('canvas'); c.width = c.height = 1; t.image = c; t.needsUpdate = true; const i = new Image(); i.onload = () => { t.image = i; t.needsUpdate = true; }; i.src = url; return t; } };
Object.assign(T, { Vector2: V2, Vector3: V3, Euler, Quaternion: Quat, Matrix4: M4, Color, BufferAttribute: Attr, Float32BufferAttribute: F32, BufferGeometry: Geo,
  MeshBasicMaterial: Basic, MeshToonMaterial: Toon, MeshPhongMaterial: Phong, MeshLambertMaterial: Lambert, CanvasTexture: CanvasTex, DataTexture: DataTex,
  Object3D: Obj, Group: class extends Obj {}, Scene: class extends Obj {}, Mesh, HemisphereLight: Hemi, DirectionalLight: Dir, PerspectiveCamera: Cam });
window.THREE = T;
})();
