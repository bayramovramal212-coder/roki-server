/* =====================================================================
   1. 3D MODELLƏR
   Hər personaj sadə formalardan yığılır, hissələr (baş, qol, ayaq...)
   tək mesh-ə birləşdirilir və cizgi film konturu (outline) alır.
   Koordinatlar: y = yuxarı, +z = personajın üzü, -x = sağ əli.
   ===================================================================== */
const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const PI = Math.PI;

let _ramp = null;
function toonRamp() {
  if (_ramp) return _ramp;
  const steps = [84, 88, 100, 130, 190, 228, 248, 255];
  const data = new Uint8Array(steps.length * 4);
  steps.forEach((v, i) => data.set([v, v, v, 255], i * 4));
  _ramp = new THREE.DataTexture(data, steps.length, 1);
  _ramp.minFilter = _ramp.magFilter = THREE.LinearFilter;
  _ramp.needsUpdate = true;
  return _ramp;
}

/* ---------- Həndəsə köməkçiləri ---------- */
const sph = (r, w, h) => {
  w = w || (r < 0.05 ? 8 : r < 0.12 ? 10 : r < 0.25 ? 14 : 20);
  return new THREE.SphereGeometry(r, w, h || Math.round(w * 0.75));
};
const dome = (r, cut = PI / 2) => new THREE.SphereGeometry(r, 22, 12, 0, PI * 2, 0, cut);
const cyl = (rt, rb, h, seg = 16, open = false) => new THREE.CylinderGeometry(rt, rb, h, seg, 1, open);
const cone = (r, h, seg = 12) => new THREE.ConeGeometry(r, h, seg);
const tor = (R, r, arc = PI * 2) => new THREE.TorusGeometry(R, r, r < 0.03 ? 5 : 8, R < 0.12 ? 14 : 28, arc);
const lathe = (pts, seg = 26, start = 0, len = PI * 2) =>
  new THREE.LatheGeometry(pts.map(p => new THREE.Vector2(p[0], p[1])), seg, start, len);

/* Küncləri yumrulanmış qutu */
function rbox(w, h, d, rad = 0.06) {
  const g = new THREE.BoxGeometry(w, h, d, 6, 6, 6);
  const P = g.attributes.position, N = g.attributes.normal;
  rad = Math.min(rad, w / 2, h / 2, d / 2);
  const ix = w / 2 - rad, iy = h / 2 - rad, iz = d / 2 - rad;
  const cl = (v, m) => Math.max(-m, Math.min(m, v));
  for (let i = 0; i < P.count; i++) {
    const x = P.getX(i), y = P.getY(i), z = P.getZ(i);
    const cx = cl(x, ix), cy = cl(y, iy), cz = cl(z, iz);
    let nx = x - cx, ny = y - cy, nz = z - cz;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l; ny /= l; nz /= l;
    P.setXYZ(i, cx + nx * rad, cy + ny * rad, cz + nz * rad);
    N.setXYZ(i, nx, ny, nz);
  }
  return g;
}

/* Əyri boru: quyruq, buynuz, qulaq, lent, qılınc tiyəsi */
function tubeGeo(points, radii, { flat = 1, up = [1, 0, 0], seg = 20, radial = 10 } = {}) {
  const pts = points.map(p => V3(...p));
  const at = t => {
    const n = pts.length - 1;
    const i = Math.min(n - 1, Math.floor(t * n)), u = t * n - i;
    const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(n, i + 2)];
    const c = k => 0.5 * (2 * p1[k] + (p2[k] - p0[k]) * u + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * u * u
      + (3 * p1[k] - p0[k] - 3 * p2[k] + p3[k]) * u * u * u);
    return V3(c('x'), c('y'), c('z'));
  };
  const rad = t => {
    const n = radii.length - 1;
    const i = Math.min(n - 1, Math.floor(t * n)), u = t * n - i;
    return radii[i] * (1 - u) + radii[i + 1] * u;
  };
  const pos = [], nor = [], uv = [], idx = [];
  let N = V3(...up);
  for (let i = 0; i <= seg; i++) {
    const t = i / seg, c = at(t), r = rad(t);
    const T = at(Math.min(1, t + 0.01)).sub(at(Math.max(0, t - 0.01))).normalize();
    N.addScaledVector(T, -N.dot(T)).normalize();
    const B = V3().crossVectors(T, N);
    for (let j = 0; j <= radial; j++) {
      const a = j / radial * PI * 2, ca = Math.cos(a), sa = Math.sin(a);
      pos.push(c.x + N.x * ca * r + B.x * sa * r * flat,
               c.y + N.y * ca * r + B.y * sa * r * flat,
               c.z + N.z * ca * r + B.z * sa * r * flat);
      const n = V3(N.x * ca * flat + B.x * sa, N.y * ca * flat + B.y * sa, N.z * ca * flat + B.z * sa).normalize();
      nor.push(n.x, n.y, n.z);
      uv.push(t * 2, j / radial); // naxışlı parça (kefiyə ucu) üçün
    }
  }
  for (let i = 0; i < seg; i++) for (let j = 0; j < radial; j++) {
    const a = i * (radial + 1) + j, b = a + radial + 1;
    idx.push(a, a + 1, b, a + 1, b + 1, b);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

function mergeGeo(items, grow = 0) {
  let nv = 0, ni = 0;
  for (const it of items) {
    nv += it.g.attributes.position.count;
    ni += it.g.index ? it.g.index.count : it.g.attributes.position.count;
  }
  const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), col = new Float32Array(nv * 3);
  const idx = new Uint32Array(ni);
  let v = 0, i = 0;
  for (const it of items) {
    const P = it.g.attributes.position, N = it.g.attributes.normal;
    for (let k = 0; k < P.count; k++) {
      const o = (v + k) * 3;
      const nx = N.getX(k), ny = N.getY(k), nz = N.getZ(k);
      pos[o] = P.getX(k) + nx * grow; pos[o + 1] = P.getY(k) + ny * grow; pos[o + 2] = P.getZ(k) + nz * grow;
      nor[o] = nx; nor[o + 1] = ny; nor[o + 2] = nz;
      col[o] = it.c.r; col[o + 1] = it.c.g; col[o + 2] = it.c.b;
    }
    if (it.g.index) for (let k = 0; k < it.g.index.count; k++) idx[i++] = it.g.index.getX(k) + v;
    else for (let k = 0; k < P.count; k++) idx[i++] = v + k;
    v += P.count;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  return g;
}

/* ---------- Bir bədən hissəsini yığan sinif ---------- */
class Part {
  constructor(pivot = [0, 0, 0]) {
    this.pivot = pivot;
    this.b = { matte: [], shiny: [], glow: [] };
    this.tex = [];
  }
  add(g, color, o = {}) {
    const { p = [0, 0, 0], r = [0, 0, 0], s = 1, q, kind = 'matte', line = true, map } = o;
    const scale = Array.isArray(s) ? V3(...s) : V3(s, s, s);
    const quat = q || new THREE.Quaternion().setFromEuler(new THREE.Euler(r[0], r[1], r[2]));
    g.applyMatrix4(new THREE.Matrix4().compose(V3(...p), quat, scale));
    if (map) this.tex.push({ g, map, line });
    else this.b[kind].push({ g, c: new THREE.Color(color), line });
    return this;
  }
  ball(p, r, color, o = {}) { return this.add(sph(r), color, { ...o, p }); }
  /* iki nöqtə arasında yumru uclu konus: qol, ayaq, barmaq */
  bone(a, b, ra, rb, color, o = {}) {
    const A = V3(...a), B = V3(...b), d = V3().subVectors(B, A), len = d.length();
    const q = new THREE.Quaternion().setFromUnitVectors(V3(0, 1, 0), d.normalize());
    this.add(cyl(rb, ra, len, 14, true), color, { ...o, p: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2], q });
    this.add(sph(ra), color, { ...o, p: a });
    this.add(sph(rb), color, { ...o, p: b });
    return this;
  }
  /* iki nöqtə arasında düz silindr: qolçaq, sarğı */
  band(a, b, t0, t1, ra, rb, color, o = {}) {
    const A = V3(...a), B = V3(...b), d = V3().subVectors(B, A);
    const P = A.clone().addScaledVector(d, t0), Q = A.clone().addScaledVector(d, t1);
    const h = P.distanceTo(Q), m = P.clone().add(Q).multiplyScalar(0.5);
    const q = new THREE.Quaternion().setFromUnitVectors(V3(0, 1, 0), d.normalize());
    return this.add(cyl(rb, ra, h, 16), color, { ...o, p: [m.x, m.y, m.z], q });
  }
  tube(pts, radii, color, o = {}) {
    this.add(tubeGeo(pts, radii, o), color, { kind: o.kind, line: o.line, map: o.map });
    const end = pts[pts.length - 1];
    if (o.cap !== false && (o.flat || 1) === 1) {
      this.ball(pts[0], radii[0], color, o);
      this.ball(end, radii[radii.length - 1], color, o);
    }
    return this;
  }
  /* böyük cizgi film gözü */
  eye(x, y, z, s, iris, o = {}) {
    const nl = { line: false };
    this.add(sph(s), '#ffffff', { p: [x, y, z], s: [1, o.tall || 1.12, 0.6] });
    this.add(sph(s * 0.66), iris, { p: [x, y - s * 0.05, z + s * 0.42], s: [1, 1.1, 0.45], ...nl });
    this.add(sph(s * 0.38), '#140b07', { p: [x, y - s * 0.05, z + s * 0.62], s: [1, 1.1, 0.35], ...nl });
    this.add(sph(s * 0.18), '#ffffff', { p: [x + s * 0.22, y + s * 0.2, z + s * 0.78], kind: 'glow', ...nl });
    this.add(sph(s * 0.09), '#ffffff', { p: [x - s * 0.2, y - s * 0.27, z + s * 0.76], kind: 'glow', ...nl });
    return this;
  }
  smile(p, R, thick, color = '#3a1a12', flip = false, arc = PI * 0.8) {
    const rz = flip ? (PI - arc) / 2 : PI + (PI - arc) / 2;
    return this.add(tor(R, thick, arc), color, { p, r: [0, 0, rz], line: false });
  }
}

function makeMaterials() {
  const o = { vertexColors: true, side: THREE.DoubleSide };
  return {
    matte: new THREE.MeshToonMaterial({ ...o, gradientMap: toonRamp() }),
    shiny: new THREE.MeshPhongMaterial({ ...o, shininess: 55, specular: 0x777777 }),
    glow: new THREE.MeshBasicMaterial({ ...o }),
    line: new THREE.MeshBasicMaterial({ color: 0x2b1810, side: THREE.BackSide })
  };
}

function buildPart(part, mats, outline) {
  const group = new THREE.Group();
  const [px, py, pz] = part.pivot;
  const lineItems = [];
  for (const kind of ['matte', 'shiny', 'glow']) {
    const items = part.b[kind];
    if (!items.length) continue;
    const g = mergeGeo(items);
    g.translate(-px, -py, -pz);
    const mesh = new THREE.Mesh(g, mats[kind]);
    mesh.castShadow = true;
    group.add(mesh);
    lineItems.push(...items.filter(i => i.line));
  }
  for (const t of part.tex) {
    const m = new THREE.MeshToonMaterial({ map: t.map, gradientMap: toonRamp(), side: THREE.DoubleSide });
    mats['tex' + Math.random()] = m;
    t.g.translate(-px, -py, -pz);
    const mesh = new THREE.Mesh(t.g, m);
    mesh.castShadow = true;
    group.add(mesh);
    if (t.line) lineItems.push({ g: t.g.clone().translate(px, py, pz), c: new THREE.Color(0), line: true });
  }
  if (outline && lineItems.length) {
    const g = mergeGeo(lineItems, outline);
    g.translate(-px, -py, -pz);
    group.add(new THREE.Mesh(g, mats.line));
  }
  group.position.set(px, py, pz);
  group.userData.base = [px, py, pz];
  return group;
}

/* ---------- Kefiyə naxışı ---------- */
function checkerTexture(main, back = '#f3e9dc') {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const x = c.getContext('2d');
  x.fillStyle = back; x.fillRect(0, 0, 128, 128);
  x.fillStyle = main;
  for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) {
    if ((i + j) % 2 === 0) x.fillRect(i * 16 + 2, j * 16 + 2, 13, 13);
    else x.fillRect(i * 16 + 6, j * 16 + 6, 5, 5);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(4, 1);
  return t;
}

/* =====================  LONİ — dovşan  ===================== */
function modelLoni(c) {
  const fur = '#e6d0ad', light = '#f8ecd8', pink = c.kiber ? '#313845' : '#e89a92', leather = '#7a4a2a', metal = c.kiber ? '#3c4454' : '#8b929c';
  const legs = {};
  for (const [k, s] of [['legR', -1], ['legL', 1]]) {
    const L = legs[k] = new Part([s * 0.18, 0.66, 0]);
    L.bone([s * 0.17, 0.66, 0], [s * 0.27, 0.4, 0.07], 0.145, 0.1, fur)
     .bone([s * 0.27, 0.4, 0.07], [s * 0.29, 0.15, -0.02], 0.1, 0.085, fur)
     .add(sph(0.17), light, { p: [s * 0.31, 0.1, 0.11], s: [0.95, 0.62, 1.6] });
    for (const dx of [-0.06, 0.02]) L.bone([s * 0.31 + dx + 0.02, 0.17, 0.33], [s * 0.31 + dx + 0.02, 0.1, 0.38], 0.01, 0.01, '#b08f6e', { line: false });
  }
  const torso = new Part([0, 0.72, 0]);
  torso.add(sph(0.27), fur, { p: [0, 0.72, 0], s: [1.05, 0.8, 0.9] })
    .add(lathe([[0.22, 0.68], [0.25, 0.86], [0.27, 1.02], [0.22, 1.3]]), light)
    .add(lathe([[0.29, 0.93], [0.31, 1.12], [0.28, 1.29], [0.17, 1.39], [0.1, 1.42]]), c.vest)
    .add(tor(0.29, 0.042), c.trim, { p: [0, 0.945, 0], r: [PI / 2, 0, 0] })
    .add(tor(0.17, 0.045), c.trim, { p: [0, 1.39, 0.01], r: [PI / 2, 0, 0] })
    .bone([0, 0.97, 0.31], [0, 1.34, 0.24], 0.012, 0.012, '#d7dbe0', { kind: 'shiny', line: false })
    .add(rbox(0.04, 0.09, 0.03, 0.012), '#d7dbe0', { p: [0, 1.24, 0.3], kind: 'shiny' })
    .bone([-0.2, 1.02, 0.235], [-0.12, 1.09, 0.285], 0.014, 0.014, c.trim, { line: false })
    .bone([0.2, 1.02, 0.235], [0.12, 1.09, 0.285], 0.014, 0.014, c.trim, { line: false })
    .add(tor(0.265, 0.055), leather, { p: [0, 0.8, 0], r: [PI / 2, 0, 0], s: [1, 0.95, 1.3] })
    .add(rbox(0.16, 0.11, 0.06, 0.02), '#c9ced6', { p: [0, 0.8, 0.31], kind: 'shiny' })
    .add(rbox(0.13, 0.17, 0.11, 0.035), leather, { p: [0.27, 0.77, 0.17], r: [0, 0.85, 0] })
    .add(rbox(0.11, 0.14, 0.09, 0.03), '#5e361e', { p: [-0.29, 0.78, 0.14], r: [0, -0.9, 0] });
  for (let i = 0; i < 3; i++) torso.add(cyl(0.022, 0.022, 0.1, 8), '#e3ad3a', { p: [-0.11 - i * 0.05, 0.8, 0.31 - i * 0.022], kind: 'shiny' });

  const tail = new Part([0, 0.8, -0.24]);
  tail.ball([0, 0.82, -0.34], 0.16, '#fffaf0').ball([0.09, 0.9, -0.34], 0.1, '#fffaf0').ball([-0.08, 0.78, -0.38], 0.1, '#fffaf0');

  const head = new Part([0, 1.4, 0]);
  head.add(sph(0.45, 26, 20), fur, { p: [0, 1.81, 0], s: [1.04, 0.96, 0.95] })
    .add(sph(0.17), light, { p: [-0.12, 1.66, 0.31], s: [1.05, 0.85, 0.9] })
    .add(sph(0.17), light, { p: [0.12, 1.66, 0.31], s: [1.05, 0.85, 0.9] })
    .add(sph(0.055), pink, { p: [0, 1.735, 0.485], s: [1.25, 0.85, 0.8] })
    .smile([-0.05, 1.67, 0.47], 0.05, 0.011).smile([0.05, 1.67, 0.47], 0.05, 0.011)
    .add(rbox(0.05, 0.07, 0.03, 0.012), '#ffffff', { p: [-0.028, 1.58, 0.435] })
    .add(rbox(0.05, 0.07, 0.03, 0.012), '#ffffff', { p: [0.028, 1.58, 0.435] })
    .eye(-0.17, 1.875, 0.37, 0.125, '#7a4520').eye(0.17, 1.875, 0.37, 0.125, '#7a4520')
    .tube([[-0.3, 2.01, 0.34], [-0.18, 2.055, 0.4], [-0.07, 2.01, 0.43]], [0.02, 0.035, 0.02], '#8a5a36', { line: false })
    .tube([[0.3, 2.01, 0.34], [0.18, 2.055, 0.4], [0.07, 2.01, 0.43]], [0.02, 0.035, 0.02], '#8a5a36', { line: false });
  for (const s of [-1, 1]) {
    head.add(cone(0.09, 0.22, 7), fur, { p: [s * 0.45, 1.67, 0.08], r: [0, 0, -s * 2.0] });
    for (const dy of [0, 0.055]) head.bone([s * 0.2, 1.66 - dy * 0.6, 0.45], [s * 0.45, 1.69 - dy * 1.6, 0.36], 0.005, 0.003, '#8d7a66', { line: false });
    // aviator eynəyi
    head.add(tor(0.11, 0.035), '#a8763e', { p: [s * 0.165, 2.13, 0.355], r: [-0.55, s * 0.3, 0], kind: 'shiny' })
      .add(sph(0.1), '#7fd3ee', { p: [s * 0.165, 2.13, 0.355], r: [-0.55, s * 0.3, 0], s: [1, 1, 0.3], kind: 'shiny', line: false })
      .add(sph(0.025), '#ffffff', { p: [s * 0.165 + 0.03, 2.175, 0.395], kind: 'glow', line: false });
  }
  head.add(tor(0.405, 0.038), leather, { p: [0, 2.085, -0.015], r: [PI / 2 - 0.12, 0, 0] })
    .bone([-0.06, 2.14, 0.38], [0.06, 2.14, 0.38], 0.022, 0.022, '#a8763e');

  // Sağ qulağın ucu qatlanmış
  const earR = new Part([-0.18, 2.15, -0.05]);
  earR.tube([[-0.18, 2.12, -0.05], [-0.29, 2.48, -0.07], [-0.37, 2.76, -0.04], [-0.52, 2.73, 0.07], [-0.62, 2.62, 0.13]], [0.09, 0.14, 0.13, 0.1, 0.02], fur, { flat: 0.45 })
      .tube([[-0.21, 2.22, 0.015], [-0.3, 2.5, 0.0], [-0.37, 2.69, 0.02]], [0.03, 0.08, 0.02], pink, { flat: 0.3, line: false });
  const earL = new Part([0.18, 2.15, -0.05]);
  earL.tube([[0.18, 2.12, -0.05], [0.27, 2.5, -0.08], [0.38, 2.82, -0.09], [0.46, 3.08, -0.1]], [0.09, 0.15, 0.13, 0.015], fur, { flat: 0.45 })
      .tube([[0.2, 2.24, 0.01], [0.28, 2.52, 0.0], [0.39, 2.86, -0.02]], [0.03, 0.085, 0.015], pink, { flat: 0.3, line: false });

  // Qollar və kök blaster
  const armR = new Part([-0.3, 1.25, 0]);
  armR.bone([-0.29, 1.25, 0], [-0.56, 1.05, 0.06], 0.092, 0.075, fur)
    .bone([-0.56, 1.05, 0.06], [-0.55, 1.08, 0.34], 0.075, 0.07, fur)
    .band([-0.56, 1.05, 0.06], [-0.55, 1.08, 0.34], 0.55, 1, 0.085, 0.092, leather)
    .ball([-0.55, 1.09, 0.37], 0.1, leather)
    .bone([-0.55, 1.03, 0.4], [-0.55, 1.2, 0.46], 0.052, 0.058, metal, { kind: 'shiny' })
    .add(rbox(0.2, 0.22, 0.4, 0.06), metal, { p: [-0.55, 1.26, 0.47], kind: 'shiny' })
    .add(rbox(0.22, 0.14, 0.26, 0.05), '#f4802a', { p: [-0.55, 1.29, 0.5] })
    .add(rbox(0.235, 0.05, 0.12, 0.02), '#ffd36b', { p: [-0.55, 1.29, 0.52], kind: 'glow' })
    .add(cyl(0.045, 0.045, 0.3, 10), '#f4802a', { p: [-0.38, 1.3, 0.48], r: [PI / 2, 0, 0] })
    .add(cyl(0.05, 0.05, 0.08, 10), '#49a83c', { p: [-0.38, 1.3, 0.28], r: [PI / 2, 0, 0] });
  for (const x of [-0.66, -0.44]) {
    armR.add(cyl(0.085, 0.125, 0.5, 18), '#ff8a26', { p: [x, 1.42, 0.55], r: [PI / 2, 0, 0] })
      .add(sph(0.085), '#ff8a26', { p: [x, 1.42, 0.8], s: [1, 1, 0.7] })
      .add(tor(0.113, 0.018), '#d9600f', { p: [x, 1.42, 0.45], line: false })
      .add(tor(0.1, 0.015), '#d9600f', { p: [x, 1.42, 0.62], line: false })
      .add(sph(0.045), '#fff1a8', { p: [x, 1.42, 0.865], kind: 'glow', line: false });
    for (const [rx, rz] of [[-2.0, 0.5], [-2.0, -0.5], [-1.3, 0]])
      armR.add(cone(0.05, 0.22, 6), '#49a83c', { p: [x + Math.sin(rz) * 0.07, 1.42 + (rx > -1.5 ? 0.11 : 0.03), 0.24], r: [rx, 0, rz] });
  }
  const armL = new Part([0.3, 1.25, 0]);
  armL.bone([0.29, 1.25, 0], [0.16, 0.99, 0.28], 0.092, 0.075, fur)
    .bone([0.16, 0.99, 0.28], [-0.36, 1.04, 0.5], 0.075, 0.07, fur)
    .band([0.16, 0.99, 0.28], [-0.36, 1.04, 0.5], 0.6, 1, 0.084, 0.092, leather)
    .ball([-0.42, 1.07, 0.52], 0.1, leather)
    .ball([-0.47, 1.12, 0.56], 0.045, fur);

  if (c.kiber) {
    const white = '#dfe7ee', dark = '#343b49', neon = '#2ff3ff', sh = { kind: 'shiny' }, gl = { kind: 'glow', line: false };
    /* zirehli sinə və nüvə */
    torso.add(rbox(0.46, 0.3, 0.16, 0.07), white, { p: [0, 1.18, 0.23], ...sh })
      .add(cyl(0.085, 0.085, 0.06, 6), dark, { p: [0, 1.17, 0.32], r: [PI / 2, 0, 0], ...sh })
      .add(sph(0.055), neon, { p: [0, 1.17, 0.345], s: [1, 1, 0.6], ...gl })
      .add(tor(0.3, 0.016), neon, { p: [0, 1.02, 0], r: [PI / 2, 0, 0], ...gl });
    /* reaktiv çanta */
    for (const s of [-1, 1]) torso.add(cyl(0.11, 0.13, 0.5, 14), white, { p: [s * 0.3, 1.2, -0.33], r: [0, 0, -s * 0.25], ...sh })
      .add(tor(0.125, 0.022), neon, { p: [s * 0.3, 1.2, -0.33], r: [PI / 2, -s * 0.25, 0], ...gl })
      .add(cone(0.095, 0.34, 10), neon, { p: [s * 0.23, 0.8, -0.33], r: [PI, 0, -s * 0.25], ...gl });
    for (const [k, s] of [['legR', -1], ['legL', 1]]) legs[k].add(sph(0.11), white, { p: [s * 0.27, 0.4, 0.11], ...sh })
      .add(cyl(0.12, 0.105, 0.2, 12), dark, { p: [s * 0.29, 0.21, 0.0], ...sh })
      .add(tor(0.112, 0.014), neon, { p: [s * 0.29, 0.27, 0.0], r: [PI / 2, 0, 0], ...gl });
    /* şəffaf görünüşlü vizor */
    head.tube([[-0.37, 1.87, 0.3], [-0.2, 1.88, 0.49], [0, 1.88, 0.515], [0.2, 1.88, 0.49], [0.37, 1.87, 0.3]], [0.015, 0.018, 0.018, 0.018, 0.015], neon, { kind: 'glow', line: false })
      .tube([[-0.37, 1.99, 0.29], [-0.2, 2.0, 0.45], [0, 2.0, 0.48], [0.2, 2.0, 0.45], [0.37, 1.99, 0.29]], [0.012, 0.014, 0.014, 0.014, 0.012], neon, { kind: 'glow', line: false });
    for (const s of [-1, 1]) head.add(cyl(0.085, 0.085, 0.08, 14), dark, { p: [s * 0.45, 1.93, 0.08], r: [0, 0, PI / 2], ...sh })
      .add(sph(0.04), neon, { p: [s * 0.5, 1.93, 0.08], ...gl });
    /* qulaqlarda neon xətlər */
    earL.tube([[0.21, 2.28, 0.085], [0.31, 2.5, 0.05], [0.27, 2.6, 0.08], [0.39, 2.86, 0.03]], [0.016, 0.02, 0.018, 0.008], neon, { kind: 'glow', line: false });
    earR.tube([[-0.22, 2.26, 0.085], [-0.33, 2.48, 0.05], [-0.3, 2.56, 0.08], [-0.44, 2.72, 0.09]], [0.016, 0.02, 0.018, 0.008], neon, { kind: 'glow', line: false });
    /* robot qollar */
    armR.band([-0.29, 1.25, 0], [-0.56, 1.05, 0.06], 0.1, 0.95, 0.12, 0.105, white, sh).ball([-0.3, 1.26, 0], 0.135, white, sh);
    armL.band([0.29, 1.25, 0], [0.16, 0.99, 0.28], 0.1, 0.95, 0.12, 0.105, white, sh).ball([0.3, 1.26, 0], 0.135, white, sh)
      .band([0.16, 0.99, 0.28], [-0.36, 1.04, 0.5], 0.05, 0.62, 0.095, 0.095, dark, sh)
      .band([0.16, 0.99, 0.28], [-0.36, 1.04, 0.5], 0.3, 0.36, 0.105, 0.105, neon, gl);
    armR.add(cyl(0.06, 0.06, 0.34, 10), dark, { p: [-0.55, 1.45, 0.42], r: [PI / 2, 0, 0], ...sh })
      .add(sph(0.045), neon, { p: [-0.55, 1.45, 0.6], ...gl })
      .add(rbox(0.02, 0.06, 0.26, 0.008), neon, { p: [-0.66, 1.27, 0.48], ...gl });
  }
  return { torso, head, armL, armR, ...legs, tail, flapA: earL, flapB: earR };
}

/* =====================  MOKİ — meymun  ===================== */
function modelMoki(c) {
  const fur = '#754526', furD = '#5a321b', skin = '#e0ab78', leather = '#6b4127', gun = '#69707a', gunD = '#3d434c';
  const legs = {};
  for (const [k, s] of [['legR', -1], ['legL', 1]]) {
    const L = legs[k] = new Part([s * 0.17, 0.7, 0]);
    L.bone([s * 0.16, 0.7, 0], [s * 0.31, 0.44, 0.11], 0.11, 0.085, fur)
     .bone([s * 0.31, 0.44, 0.11], [s * 0.31, 0.15, -0.02], 0.085, 0.065, fur)
     .add(sph(0.14), skin, { p: [s * 0.33, 0.09, 0.08], s: [1, 0.6, 1.45] });
    for (let i = 0; i < 4; i++) L.ball([s * 0.33 + (i - 1.5) * 0.065, 0.065, 0.27 - Math.abs(i - 1.5) * 0.025], 0.042, skin);
  }
  const torso = new Part([0, 0.75, 0]);
  torso.add(sph(0.25), fur, { p: [0, 0.76, 0], s: [1.05, 0.8, 0.9] })
    .add(lathe([[0.22, 0.72], [0.23, 0.95], [0.3, 1.18], [0.24, 1.34], [0.08, 1.42]]), fur)
    .add(sph(0.2), skin, { p: [0, 0.88, 0.085], s: [0.9, 0.8, 0.7], line: false })
    .add(lathe([[0.265, 0.9], [0.3, 1.05], [0.335, 1.2], [0.27, 1.35], [0.19, 1.4]]), c.vest)
    .add(tor(0.268, 0.028), c.vestD, { p: [0, 0.91, 0], r: [PI / 2, 0, 0] })
    .bone([0, 0.92, 0.285], [0, 1.2, 0.34], 0.012, 0.012, c.vestD, { line: false })
    .add(tor(0.25, 0.048), leather, { p: [0, 0.81, 0], r: [PI / 2, 0, 0], s: [1, 0.95, 1.4] })
    .add(rbox(0.18, 0.13, 0.05, 0.018), '#d3d7dd', { p: [0, 0.81, 0.29], kind: 'shiny' })
    .add(rbox(0.09, 0.06, 0.055, 0.01), leather, { p: [0, 0.81, 0.295] });
  for (const s of [-1, 1]) {
    for (const [x, a] of [[0.095, 0.3], [0.225, 0.75]]) {
      torso.add(rbox(0.105, 0.14, 0.07, 0.022), c.vest, { p: [s * x, 1.0, Math.cos(a) * 0.315], r: [0, s * a, 0] })
        .add(rbox(0.11, 0.05, 0.08, 0.018), c.vestD, { p: [s * x, 1.06, Math.cos(a) * 0.318], r: [0, s * a, 0] });
    }
    torso.add(rbox(0.12, 0.19, 0.12, 0.04), leather, { p: [s * 0.3, 0.74, 0.07], r: [0, s * 1.2, 0] })
      .add(rbox(0.07, 0.05, 0.03, 0.01), '#c9ced6', { p: [s * 0.18, 1.25, 0.29], kind: 'shiny' });
  }
  torso.add(tor(0.19, 0.072), c.scarf, { p: [0, 1.39, 0.015], r: [PI / 2, 0, 0] })
    .add(cone(0.2, 0.28, 3), c.scarf, { p: [0, 1.28, 0.27], r: [PI - 0.25, PI, 0], s: [1.15, 1, 0.3] })
    .add(cone(0.06, 0.2, 6), c.scarf, { p: [-0.29, 1.43, -0.02], r: [0, 0, 1.9] })
    .add(cone(0.055, 0.18, 6), c.scarf, { p: [-0.28, 1.34, -0.02], r: [0, 0, 2.4] });

  const tail = new Part([0, 0.78, -0.22]);
  tail.tube([[0, 0.78, -0.2], [-0.32, 0.56, -0.38], [-0.66, 0.62, -0.36], [-0.82, 0.92, -0.3], [-0.66, 1.1, -0.28], [-0.52, 0.98, -0.28], [-0.6, 0.86, -0.28]],
    [0.075, 0.066, 0.062, 0.058, 0.053, 0.048, 0.045], fur, { seg: 48 });

  const head = new Part([0, 1.43, 0]);
  head.add(sph(0.47, 26, 20), fur, { p: [0, 1.88, -0.02], s: [1, 0.98, 0.94] })
    .add(sph(0.2), skin, { p: [-0.145, 1.94, 0.27], s: [1, 1.08, 0.72], line: false })
    .add(sph(0.2), skin, { p: [0.145, 1.94, 0.27], s: [1, 1.08, 0.72], line: false })
    .add(sph(0.27, 22, 16), skin, { p: [0, 1.72, 0.25], s: [1.28, 0.9, 1.05] })
    .eye(-0.135, 1.945, 0.385, 0.115, '#6b3a17').eye(0.135, 1.945, 0.385, 0.115, '#6b3a17')
    .tube([[-0.29, 2.1, 0.33], [-0.16, 2.11, 0.43], [-0.035, 2.045, 0.47]], [0.022, 0.042, 0.028], furD, { line: false })
    .tube([[0.29, 2.13, 0.33], [0.16, 2.12, 0.43], [0.035, 2.045, 0.47]], [0.022, 0.042, 0.028], furD, { line: false })
    .add(sph(0.075), '#cd9565', { p: [0, 1.81, 0.515], s: [1.35, 0.75, 0.7], line: false })
    .ball([-0.035, 1.815, 0.565], 0.017, furD, { line: false }).ball([0.035, 1.815, 0.565], 0.017, furD, { line: false })
    // geniş dişli təbəssüm
    .add(sph(0.2), '#4a1d14', { p: [0, 1.655, 0.455], s: [1.12, 0.5, 0.42], line: false })
    .add(sph(0.2), '#ffffff', { p: [0, 1.668, 0.482], s: [1, 0.34, 0.36], line: false });
  for (let i = -2; i <= 2; i++) head.bone([i * 0.065, 1.72, 0.548 - Math.abs(i) * 0.012], [i * 0.065, 1.62, 0.548 - Math.abs(i) * 0.012], 0.0055, 0.0055, '#b9a89a', { line: false });
  head.smile([0, 1.74, 0.515], 0.18, 0.013, '#7a3b22', false, PI * 0.72);
  for (const s of [-1, 1]) {
    head.add(sph(0.19), fur, { p: [s * 0.52, 1.89, -0.04], s: [0.95, 1.08, 0.45] })
      .add(sph(0.13), skin, { p: [s * 0.535, 1.89, 0.03], s: [0.95, 1.08, 0.35], line: false })
      .add(cone(0.08, 0.2, 7), fur, { p: [s * 0.4, 1.68, 0.12], r: [0, 0, -s * 2.1] });
  }
  // tərs qoyulmuş qırmızı kepka
  head.add(dome(0.485, PI * 0.47), c.cap, { p: [0, 2.07, -0.07], r: [-0.22, 0, 0], s: [1, 0.86, 1] })
    .add(tor(0.482, 0.022), c.capD, { p: [0, 2.11, -0.075], r: [PI / 2 - 0.22, 0, 0] })
    .add(sph(0.27), c.capD, { p: [0, 2.01, -0.52], r: [-0.45, 0, 0], s: [1.15, 0.13, 0.9] })
    .add(tor(0.15, 0.033, PI), c.cap, { p: [0, 2.19, 0.37], r: [-0.4, 0, 0] })
    .ball([0, 2.49, -0.17], 0.045, c.capD);
  for (const [x, rz, h] of [[-0.06, 0.35, 0.2], [0.02, -0.1, 0.26], [0.09, -0.55, 0.19]])
    head.add(cone(0.06, h, 7), fur, { p: [x, 2.25, 0.39], r: [0.55, 0, rz] });

  const armR = new Part([-0.3, 1.28, 0]);
  armR.bone([-0.29, 1.28, 0], [-0.66, 1.05, 0.02], 0.1, 0.082, fur)
    .bone([-0.66, 1.05, 0.02], [-0.68, 1.17, 0.33], 0.082, 0.07, fur)
    .add(cone(0.08, 0.18, 7), fur, { p: [-0.71, 0.98, 0.0], r: [0, 0, 2.5] })
    .ball([-0.69, 1.19, 0.38], 0.105, skin)
    .bone([-0.63, 1.2, 0.45], [-0.77, 1.2, 0.45], 0.04, 0.04, skin)
    // avtomat
    .add(rbox(0.15, 0.2, 0.62, 0.045), gun, { p: [-0.71, 1.37, 0.46], kind: 'shiny' })
    .add(rbox(0.11, 0.07, 0.5, 0.02), gunD, { p: [-0.71, 1.49, 0.48], kind: 'shiny' })
    .add(cyl(0.05, 0.05, 0.32, 12), gunD, { p: [-0.71, 1.4, 0.92], r: [PI / 2, 0, 0], kind: 'shiny' })
    .add(cyl(0.075, 0.075, 0.1, 14), gun, { p: [-0.71, 1.4, 1.08], r: [PI / 2, 0, 0], kind: 'shiny' })
    .add(cyl(0.04, 0.04, 0.11, 10), '#111318', { p: [-0.71, 1.4, 1.085], r: [PI / 2, 0, 0], line: false })
    .add(rbox(0.17, 0.11, 0.24, 0.03), '#a5642c', { p: [-0.71, 1.29, 0.66] })
    .add(rbox(0.09, 0.32, 0.13, 0.025), gunD, { p: [-0.71, 1.12, 0.58], r: [-0.32, 0, 0], kind: 'shiny' })
    .add(rbox(0.085, 0.18, 0.09, 0.025), '#8c5124', { p: [-0.71, 1.21, 0.37], r: [0.25, 0, 0] })
    .bone([-0.71, 1.42, 0.16], [-0.71, 1.4, -0.14], 0.026, 0.026, gun, { kind: 'shiny' })
    .bone([-0.71, 1.29, 0.18], [-0.71, 1.29, -0.14], 0.026, 0.026, gun, { kind: 'shiny' })
    .add(rbox(0.09, 0.2, 0.06, 0.02), gunD, { p: [-0.71, 1.34, -0.17], kind: 'shiny' });
  for (let i = 0; i < 3; i++) armR.add(rbox(0.16, 0.035, 0.06, 0.01), '#1c1f25', { p: [-0.71, 1.4, 0.3 + i * 0.12], line: false });

  const armL = new Part([0.3, 1.28, 0]);
  armL.bone([0.29, 1.28, 0], [0.66, 1.07, 0.06], 0.1, 0.082, fur)
    .bone([0.66, 1.07, 0.06], [0.78, 1.32, 0.26], 0.082, 0.068, fur)
    .add(cone(0.08, 0.18, 7), fur, { p: [0.71, 1.0, 0.04], r: [0, 0, -2.5] })
    .ball([0.8, 1.38, 0.29], 0.1, skin);
  for (let i = 0; i < 3; i++) armL.bone([0.77 + i * 0.055, 1.42, 0.3], [0.77 + i * 0.085, 1.56 - i * 0.02, 0.34], 0.036, 0.03, skin);
  armL.bone([0.74, 1.37, 0.34], [0.65, 1.45, 0.43], 0.038, 0.032, skin);

  return { torso, head, armL, armR, ...legs, tail };
}

/* =====================  DURDO — zirehli gərgədan  ===================== */
function modelDurdo(c) {
  const skin = c.hide || '#8d9198', skinD = c.hideD || '#6d7178', ivory = '#e9dfc7', horn = c.volkan ? { kind: 'glow' } : {}, leather = c.volkan ? '#4a2e26' : '#70452a', silver = c.volkan ? '#a79a94' : '#c5cad3';
  const gold = { kind: 'shiny' };
  const legs = {};
  for (const [k, s] of [['legR', -1], ['legL', 1]]) {
    const L = legs[k] = new Part([s * 0.34, 0.82, 0]);
    L.bone([s * 0.33, 0.82, 0], [s * 0.45, 0.45, 0.02], 0.25, 0.2, skin)
     .bone([s * 0.45, 0.45, 0.02], [s * 0.47, 0.18, 0], 0.19, 0.21, skin)
     .add(sph(0.26), skin, { p: [s * 0.48, 0.14, 0.08], s: [1.05, 0.6, 1.25] })
     .add(cyl(0.23, 0.26, 0.24, 8), c.plate, { p: [s * 0.47, 0.29, 0.02], ...gold })
     .add(cyl(0.19, 0.19, 0.1, 6), c.plate, { p: [s * 0.45, 0.49, 0.2], r: [PI / 2, 0, 0], s: [1, 1, 1.15], ...gold })
     .add(cyl(0.13, 0.13, 0.13, 6), c.steel, { p: [s * 0.45, 0.49, 0.22], r: [PI / 2, 0, 0], s: [1, 1, 1.15], ...gold })
     .ball([s * 0.45, 0.49, 0.29], 0.035, silver, gold);
    for (let i = -1; i <= 1; i++) L.add(sph(0.07), ivory, { p: [s * 0.48 + i * 0.13, 0.09, 0.39 - Math.abs(i) * 0.05], s: [1, 1, 0.8] });
  }
  const torso = new Part([0, 0.92, 0]);
  torso.add(sph(0.4), c.steel, { p: [0, 0.92, 0], s: [1.25, 0.72, 0.95] })
    .add(lathe([[0.4, 0.92], [0.42, 1.12], [0.62, 1.48], [0.68, 1.74], [0.45, 1.98], [0.16, 2.05]]), c.steel, { s: [1, 1, 0.72] })
    .add(tor(0.43, 0.085), leather, { p: [0, 1.02, 0], r: [PI / 2, 0, 0], s: [1.02, 0.8, 1.2] })
    .add(rbox(0.32, 0.2, 0.08, 0.03), silver, { p: [0, 1.02, 0.4], ...gold })
    .add(rbox(0.19, 0.09, 0.09, 0.02), '#565c66', { p: [0, 1.02, 0.41], ...gold })
    .add(rbox(0.44, 0.3, 0.16, 0.07), c.plate, { p: [0, 1.27, 0.34], ...gold });
  for (const s of [-1, 1]) {
    torso.add(rbox(0.5, 0.44, 0.22, 0.09), c.plate, { p: [s * 0.26, 1.63, 0.38], r: [-0.12, s * 0.3, -s * 0.07], ...gold })
      .ball([s * 0.41, 1.77, 0.475], 0.05, silver, gold)
      .ball([s * 0.17, 1.27, 0.425], 0.04, silver, gold)
      .tube([[s * 0.42, 1.98, 0.2], [s * 0.5, 1.72, 0.46], [s * 0.47, 1.4, 0.4], [s * 0.36, 1.08, 0.33]], [0.05, 0.055, 0.05, 0.045], leather)
      .bone([s * 0.12, 1.55, 0.53], [s * 0.3, 1.66, 0.52], 0.008, 0.008, '#a9761c', { line: false });
  }
  const head = new Part([0, 1.98, 0.14]);
  head.add(cyl(0.27, 0.36, 0.3, 18), skin, { p: [0, 2.0, 0.08], r: [0.3, 0, 0] })
    .add(sph(0.38, 26, 20), skin, { p: [0, 2.3, 0.18], s: [1.02, 0.94, 0.96] })
    .add(sph(0.29, 22, 16), skin, { p: [0, 2.13, 0.5], s: [1.06, 0.8, 1.1] })
    .add(sph(0.2), skinD, { p: [0, 2.01, 0.55], s: [1.1, 0.4, 1], line: false })
    .smile([0, 1.98, 0.76], 0.13, 0.012, '#3b3338', true, PI * 0.7)
    .tube([[0, 2.16, 0.74], [0, 2.31, 0.91], [0, 2.48, 0.95], [0, 2.6, 0.91]], [0.135, 0.095, 0.05, 0.008], c.volkan ? '#ff8a12' : ivory, horn)
    .tube([[0, 2.43, 0.52], [0, 2.56, 0.59], [0, 2.66, 0.58]], [0.075, 0.045, 0.008], c.volkan ? '#ffb020' : ivory, horn);
  for (const s of [-1, 1]) {
    head.ball([s * 0.09, 2.19, 0.79], 0.033, '#3b3338', { line: false })
      .add(sph(0.1), '#f9f4e8', { p: [s * 0.235, 2.355, 0.47], s: [1.05, 0.85, 0.75] })
      .ball([s * 0.228, 2.345, 0.54], 0.05, '#4a2410', { line: false })
      .ball([s * 0.228, 2.345, 0.578], 0.026, '#120804', { line: false })
      .add(sph(0.017), '#ffffff', { p: [s * 0.228 + 0.018, 2.368, 0.6], kind: 'glow', line: false })
      .tube([[s * 0.39, 2.51, 0.39], [s * 0.25, 2.47, 0.55], [s * 0.09, 2.405, 0.56]], [0.04, 0.062, 0.045], skin)
      .tube([[s * 0.26, 2.54, 0.04], [s * 0.36, 2.74, 0.02], [s * 0.42, 2.9, 0.03]], [0.08, 0.11, 0.012], skin, { flat: 0.55 })
      .tube([[s * 0.29, 2.6, 0.085], [s * 0.36, 2.74, 0.075], [s * 0.405, 2.85, 0.06]], [0.02, 0.062, 0.008], '#c98a8a', { flat: 0.3, line: false })
      .smile([s * 0.2, 2.31, 0.5], 0.08, 0.009, skinD, false, PI * 0.7);
  }
  const arms = {};
  for (const [k, s] of [['armR', -1], ['armL', 1]]) {
    const A = arms[k] = new Part([s * 0.7, 1.76, 0]);
    const sh = [s * 0.76, 1.72, 0], el = [s * 1.02, 1.34, 0.02], wr = [s * 1.1, 0.96, 0.2];
    A.bone(sh, el, 0.21, 0.17, skin).bone(el, wr, 0.19, 0.2, skin)
     .band(el, wr, 0.12, 1.02, 0.22, 0.26, c.steel, gold)
     .band(el, wr, 0.06, 0.22, 0.25, 0.25, c.plate, gold)
     .band(el, wr, 0.86, 1.06, 0.29, 0.29, c.plate, gold)
     .add(rbox(0.4, 0.34, 0.38, 0.14), skin, { p: [s * 1.13, 0.77, 0.25] });
    for (let i = 0; i < 4; i++) A.bone([s * 1.13 + (i - 1.5) * 0.092, 0.76, 0.41], [s * 1.13 + (i - 1.5) * 0.092, 0.64, 0.37], 0.047, 0.045, skin);
    A.bone([s * 0.96, 0.82, 0.3], [s * 0.99, 0.68, 0.4], 0.065, 0.055, skin);
    for (const [x, y, z] of [[1.3, 1.2, 0.14], [1.33, 1.03, 0.2], [1.11, 1.18, 0.3], [1.13, 1.02, 0.4]]) A.ball([s * x, y, z], 0.045, silver, gold);
    // tikanlı çiyinlik
    A.add(dome(0.44, PI * 0.56), c.steel, { p: [s * 0.86, 1.86, 0], r: [0, 0, -s * 0.45], s: [1, 0.95, 1.05], ...gold })
     .add(tor(0.43, 0.065), c.plate, { p: [s * 0.82, 1.8, 0], r: [PI / 2, -s * 0.45, 0], s: [1, 1.05, 1], ...gold })
     .add(tor(0.13, 0.038), c.plate, { p: [s * 0.95, 2.02, 0.375], r: [-0.45, s * 0.35, 0], ...gold })
     .ball([s * 0.95, 2.02, 0.37], 0.085, silver, gold)
     .add(cone(0.095, 0.3, 10), silver, { p: [s * 1.05, 2.33, 0.02], r: [0, 0, -s * 0.45], ...gold })
     .add(cone(0.08, 0.24, 10), silver, { p: [s * 1.3, 2.02, 0.05], r: [0, 0, -s * 1.3], ...gold });
  }
  if (c.volkan) {
    const gl = { kind: 'glow', line: false };
    /* lava çatları: ziqzaq işıqlı xətlər */
    const crack = (part, pts, w = 0.022) => { for (let i = 1; i < pts.length; i++) part.bone(pts[i - 1], pts[i], w, w * 0.8, i % 2 ? '#ff6a00' : '#ffb020', gl); };
    for (const s of [-1, 1]) {
      for (let i = 0; i < 3; i++) torso.add(rbox(0.04, 0.17, 0.03, 0.012), '#ffa21a', { p: [s * (0.2 + i * 0.085), 1.63, 0.515 - i * 0.03], r: [-0.12, s * 0.3, -s * 0.25], ...gl });
      crack(torso, [[s * 0.05, 1.45, 0.46], [s * 0.17, 1.39, 0.45], [s * 0.21, 1.25, 0.43], [s * 0.33, 1.2, 0.34]]);
      head.add(sph(0.052), '#ffd23f', { p: [s * 0.23, 2.345, 0.59], s: [1.1, 0.8, 0.5], ...gl });
      crack(head, [[s * 0.1, 2.62, 0.3], [s * 0.2, 2.55, 0.43], [s * 0.34, 2.47, 0.44]], 0.014);
      crack(head, [[s * 0.33, 2.27, 0.45], [s * 0.27, 2.16, 0.58], [s * 0.31, 2.08, 0.55]], 0.014);
    }
    for (const [k, s] of [['armR', -1], ['armL', 1]]) {
      crack(arms[k], [[s * 0.8, 1.6, 0.2], [s * 0.93, 1.51, 0.22], [s * 0.9, 1.39, 0.2], [s * 1.03, 1.32, 0.19]]);
      crack(arms[k], [[s * 0.98, 1.22, 0.33], [s * 1.13, 1.13, 0.39], [s * 1.04, 1.02, 0.46], [s * 1.16, 0.93, 0.47]]);
      arms[k].add(cone(0.075, 0.26, 10), '#ff8a1a', { p: [s * 1.05, 2.35, 0.02], r: [0, 0, -s * 0.45], ...gl })
        .add(cone(0.06, 0.2, 10), '#ffb020', { p: [s * 1.32, 2.02, 0.05], r: [0, 0, -s * 1.3], ...gl })
        .add(tor(0.43, 0.02), '#ff7a10', { p: [s * 0.8, 1.74, 0], r: [PI / 2, -s * 0.45, 0], s: [1.04, 1.09, 1], ...gl });
    }
    for (const [k, s] of [['legR', -1], ['legL', 1]]) crack(legs[k], [[s * 0.38, 0.76, 0.24], [s * 0.47, 0.67, 0.25], [s * 0.4, 0.6, 0.23]]);
  }
  return { torso, head, ...arms, ...legs };
}

/* =====================  FOXLEN — ovçu tülkü  ===================== */
function modelFoxlen(c) {
  const fur = '#e8691f', white = '#fbf2e6', dark = '#3a1f14', leather = '#754527', wood = '#8a5128', steel = '#7d848e';
  const legs = {};
  for (const [k, s] of [['legR', -1], ['legL', 1]]) {
    const L = legs[k] = new Part([s * 0.17, 0.76, 0]);
    const kn = [s * 0.31, 0.47, 0.07], an = [s * 0.37, 0.15, -0.02];
    L.bone([s * 0.16, 0.76, 0], kn, 0.135, 0.1, fur).bone(kn, an, 0.095, 0.072, fur)
     .band(kn, an, 0.2, 0.98, 0.12, 0.092, leather)
     .band(kn, an, 0.2, 0.3, 0.132, 0.132, '#5a321c')
     .band(kn, an, 0.58, 0.66, 0.112, 0.112, '#b07a45')
     .add(sph(0.14), '#c9551a', { p: [s * 0.39, 0.09, 0.08], s: [1, 0.62, 1.45] });
    for (let i = -1; i <= 1; i++) L.add(cone(0.028, 0.08, 6), dark, { p: [s * 0.39 + i * 0.07, 0.055, 0.29 - Math.abs(i) * 0.025], r: [PI / 2, 0, 0] });
  }
  const torso = new Part([0, 0.8, 0]);
  torso.add(sph(0.23), fur, { p: [0, 0.78, 0], s: [1.05, 0.85, 0.9] })
    .add(lathe([[0.34, 0.66], [0.27, 0.9], [0.25, 1.02], [0.31, 1.22], [0.25, 1.36], [0.11, 1.43]]), c.tunic)
    .add(tor(0.265, 0.048), leather, { p: [0, 0.94, 0], r: [PI / 2, 0, 0], s: [1, 0.96, 1.5] })
    .add(rbox(0.14, 0.13, 0.05, 0.02), '#c9ced6', { p: [0, 0.94, 0.305], kind: 'shiny' })
    .add(rbox(0.07, 0.065, 0.06, 0.008), leather, { p: [0, 0.94, 0.31] })
    .add(rbox(0.13, 0.17, 0.11, 0.035), leather, { p: [0.28, 0.86, 0.14], r: [0, 1.1, 0] })
    .add(rbox(0.11, 0.15, 0.1, 0.03), '#5a321c', { p: [-0.29, 0.86, 0.12], r: [0, -1.1, 0] })
    .tube([[-0.24, 1.34, 0.14], [-0.08, 1.2, 0.315], [0.14, 1.04, 0.3], [0.25, 0.94, 0.17]], [0.045, 0.045, 0.045, 0.045], leather)
    .add(cone(0.14, 0.3, 8), white, { p: [0, 1.3, 0.2], r: [PI + 0.35, 0, 0], s: [1.1, 1, 0.55] })
    .tube([[-0.19, 1.43, 0.11], [-0.11, 1.27, 0.28], [0, 1.17, 0.33]], [0.03, 0.035, 0.02], c.tunicL)
    .tube([[0.19, 1.43, 0.11], [0.11, 1.27, 0.28], [0, 1.17, 0.33]], [0.03, 0.035, 0.02], c.tunicL);
  for (let i = 0; i < 11; i++) {
    const a = i / 11 * PI * 2;
    torso.add(cone(0.1, 0.15, 4), c.tunic, { p: [Math.sin(a) * 0.3, 0.63, Math.cos(a) * 0.3], r: [PI, a, 0], s: [1, 1, 0.4] });
  }
  // ox qabı (Santa kostyumunda yerinə hədiyyə torbası gəlir)
  if (!c.santa) {
  torso.bone([0.1, 0.98, -0.36], [-0.26, 1.46, -0.36], 0.11, 0.135, leather)
    .add(tor(0.135, 0.028), '#b07a45', { p: [-0.262, 1.462, -0.36], r: [PI / 2, 0.64, 0] });
  for (const [dx, dz] of [[-0.06, 0], [0.05, 0.05], [0.02, -0.06]]) {
    const tip = [-0.48 + dx, 1.76 + dx * 0.5, -0.36 + dz];
    torso.bone([-0.24 + dx, 1.44, -0.36 + dz], tip, 0.014, 0.014, wood)
      .add(cone(0.05, 0.19, 4), '#e8ddd0', { p: [tip[0] + 0.02, tip[1] - 0.04, tip[2]], r: [0, 0, 0.64], s: [1, 1, 0.35] });
  }
  }
  const tail = new Part([0, 0.82, -0.2]);
  tail.tube([[0, 0.82, -0.2], [-0.34, 0.62, -0.52], [-0.74, 0.66, -0.55], [-0.96, 0.98, -0.48]], [0.09, 0.21, 0.26, 0.19], fur, { cap: false })
    .tube([[-0.93, 0.93, -0.49], [-1.05, 1.16, -0.45], [-1.07, 1.37, -0.42]], [0.205, 0.14, 0.012], white, { cap: false })
    .add(cone(0.1, 0.22, 7), fur, { p: [-0.63, 0.46, -0.55], r: [0, 0, 2.6] });

  const head = new Part([0, 1.43, 0]);
  head.add(sph(0.44, 26, 20), fur, { p: [0, 1.85, -0.01], s: [1.04, 0.93, 0.92] })
    .add(sph(0.27, 22, 16), white, { p: [0, 1.695, 0.17], s: [1.3, 0.78, 0.98] })
    .tube([[0, 1.79, 0.28], [0, 1.755, 0.5], [0, 1.745, 0.65]], [0.15, 0.1, 0.055], fur)
    .tube([[0, 1.69, 0.28], [0, 1.69, 0.5], [0, 1.715, 0.63]], [0.14, 0.085, 0.04], white)
    .add(sph(0.065), '#1a0f0c', { p: [0, 1.77, 0.69], s: [1.2, 0.95, 0.9], kind: 'shiny' })
    .smile([0.045, 1.665, 0.53], 0.09, 0.011, dark, false, PI * 0.62)
    .eye(-0.165, 1.94, 0.34, 0.11, '#d98a1c', { tall: 0.9 }).eye(0.165, 1.94, 0.34, 0.11, '#d98a1c', { tall: 0.9 })
    .tube([[-0.32, 2.09, 0.3], [-0.18, 2.075, 0.42], [-0.05, 2.01, 0.43]], [0.018, 0.04, 0.025], dark, { line: false })
    .tube([[0.32, 2.09, 0.3], [0.18, 2.075, 0.42], [0.05, 2.01, 0.43]], [0.018, 0.04, 0.025], dark, { line: false });
  for (const s of [-1, 1]) {
    for (const [y, a, l] of [[1.76, 1.75, 0.3], [1.66, 2.15, 0.25]])
      head.add(cone(0.11, l, 6), white, { p: [s * 0.45, y, 0.06], r: [0, 0, -s * a], s: [1, 1, 0.6] });
    head.add(cone(0.2, 0.5, 14), fur, { p: [s * 0.32, 2.34, -0.07], r: [0, 0, -s * 0.36], s: [1, 1, 0.55] })
      .add(cone(0.12, 0.34, 12), white, { p: [s * 0.315, 2.32, 0.015], r: [0, 0, -s * 0.36], s: [1, 1, 0.3], line: false })
      .add(cone(0.075, 0.17, 12), dark, { p: [s * 0.38, 2.5, -0.07], r: [0, 0, -s * 0.36], s: [1.05, 1, 0.62], line: false });
  }
  // lələkli ovçu papağı
  if (!c.santa && !c.pirate) head.add(lathe([[0.345, 2.14], [0.31, 2.27], [0.19, 2.39], [0.01, 2.45]]), c.hat, { p: [0, 0, 0.02] })
    .add(tor(0.36, 0.055), c.hat, { p: [0, 2.15, 0.02], r: [PI / 2 + 0.08, 0, 0] })
    .add(cone(0.2, 0.46, 8), c.hat, { p: [0.02, 2.2, 0.32], r: [PI / 2 - 0.12, 0, 0], s: [1.2, 1, 0.3] })
    .add(tor(0.32, 0.032), leather, { p: [0, 2.235, 0.02], r: [PI / 2 + 0.05, 0, 0] })
    .tube([[-0.29, 2.22, 0.05], [-0.4, 2.45, -0.06], [-0.44, 2.68, -0.22], [-0.42, 2.82, -0.38]], [0.03, 0.1, 0.085, 0.008], '#f1e6d2', { flat: 0.2, up: [0, 0, 1] })
    .tube([[-0.29, 2.22, 0.05], [-0.4, 2.45, -0.06], [-0.44, 2.68, -0.22]], [0.015, 0.018, 0.01], '#8a6a48', { line: false });

  const armR = new Part([-0.3, 1.27, 0]);
  const eR = [-0.52, 1.03, 0.07], hR = [-0.25, 1.09, 0.34];
  armR.bone([-0.29, 1.27, 0], eR, 0.092, 0.075, fur).bone(eR, hR, 0.075, 0.065, fur)
    .band(eR, hR, 0.25, 0.95, 0.092, 0.09, leather)
    .ball(hR, 0.095, leather)
    .ball([-0.31, 1.3, 0.0], 0.13, c.tunic)
    // arbalet
    .add(rbox(0.12, 0.13, 0.82, 0.035), wood, { p: [-0.15, 1.17, 0.6] })
    .add(rbox(0.11, 0.17, 0.3, 0.04), wood, { p: [-0.15, 1.13, 0.13], r: [-0.25, 0, 0] })
    .add(rbox(0.135, 0.05, 0.34, 0.012), steel, { p: [-0.15, 1.245, 0.62], kind: 'shiny' })
    .tube([[-0.68, 1.19, 0.77], [-0.45, 1.2, 0.98], [-0.15, 1.2, 1.04], [0.15, 1.2, 0.98], [0.38, 1.19, 0.77]], [0.022, 0.045, 0.06, 0.045, 0.022], steel, { kind: 'shiny' })
    .bone([-0.68, 1.2, 0.77], [-0.15, 1.27, 0.55], 0.008, 0.008, '#efe6d4', { line: false })
    .bone([0.38, 1.2, 0.77], [-0.15, 1.27, 0.55], 0.008, 0.008, '#efe6d4', { line: false })
    .bone([-0.15, 1.28, 0.55], [-0.15, 1.28, 1.2], 0.016, 0.016, '#d9b98a')
    .add(cone(0.055, 0.17, 4), '#d8dde5', { p: [-0.15, 1.28, 1.28], r: [PI / 2, 0, 0], kind: 'shiny' })
    .add(tor(0.075, 0.016), steel, { p: [-0.15, 1.17, 1.11], r: [0, PI / 2, 0], kind: 'shiny' });

  const armL = new Part([0.3, 1.27, 0]);
  const eL = [0.38, 1.0, 0.3], hL = [-0.08, 1.09, 0.7];
  armL.bone([0.29, 1.27, 0], eL, 0.092, 0.075, fur).bone(eL, hL, 0.075, 0.065, fur)
    .band(eL, hL, 0.3, 0.95, 0.092, 0.09, leather)
    .ball(hL, 0.095, leather)
    .ball([0.31, 1.3, 0.0], 0.13, c.tunic);

  return { torso, head, armL, armR, ...legs, tail };
}

/* =====================  COV — karateçi inək  ===================== */
function modelCov(c) {
  const white = '#f9f6f1', black = '#2f2a2c', pink = '#f2a9a2', horn = '#d9b776', hoof = '#4a3d3b';
  const legs = {};
  for (const [k, s] of [['legR', -1], ['legL', 1]]) {
    const L = legs[k] = new Part([s * 0.22, 0.82, 0]);
    const kn = [s * 0.47, 0.54, 0.08], an = [s * 0.54, 0.26, 0.0];
    L.bone([s * 0.2, 0.82, 0], kn, 0.215, 0.18, c.gi).bone(kn, an, 0.175, 0.15, c.gi)
     .band(kn, an, 0.82, 1.08, 0.165, 0.17, c.gi)
     .bone([s * 0.54, 0.24, 0], [s * 0.55, 0.14, 0.02], 0.085, 0.09, white)
     .add(cyl(0.11, 0.165, 0.17, 16), hoof, { p: [s * 0.55, 0.085, 0.05], s: [1, 1, 1.2] })
     .bone([s * 0.55, 0.15, 0.2], [s * 0.55, 0.02, 0.245], 0.012, 0.012, '#221a19', { line: false });
  }
  const torso = new Part([0, 0.86, 0]);
  torso.add(sph(0.33), c.gi, { p: [0, 0.83, 0], s: [1.05, 0.72, 0.85] })
    .add(lathe([[0.37, 0.72], [0.31, 0.96], [0.39, 1.24], [0.33, 1.42], [0.14, 1.52]]), c.gi, { s: [1, 1, 0.85] })
    .add(cone(0.17, 0.38, 3), white, { p: [0, 1.34, 0.245], r: [PI - 0.14, PI, 0], s: [1, 1, 0.45], line: false })
    .ball([0.04, 1.39, 0.3], 0.05, black, { line: false })
    .tube([[-0.2, 1.51, 0.12], [-0.13, 1.35, 0.31], [0.06, 1.1, 0.33], [0.18, 0.97, 0.27]], [0.04, 0.055, 0.055, 0.045], c.giD)
    .tube([[0.2, 1.51, 0.12], [0.14, 1.36, 0.31], [0.03, 1.17, 0.34]], [0.04, 0.055, 0.04], c.giD)
    .add(tor(0.325, 0.05), c.belt, { p: [0, 0.93, 0], r: [PI / 2, 0, 0], s: [1.02, 0.88, 1.45] })
    .add(rbox(0.14, 0.12, 0.09, 0.035), c.belt, { p: [0, 0.93, 0.33] })
    .tube([[-0.03, 0.91, 0.36], [-0.11, 0.76, 0.39], [-0.17, 0.57, 0.39]], [0.045, 0.055, 0.052], c.belt, { flat: 0.4 })
    .tube([[0.03, 0.91, 0.36], [0.09, 0.74, 0.4], [0.11, 0.59, 0.4]], [0.045, 0.055, 0.052], c.belt, { flat: 0.4 });

  const tail = new Part([0, 0.86, -0.28]);
  tail.tube([[0, 0.86, -0.28], [0.38, 0.62, -0.5], [0.72, 0.64, -0.5], [0.94, 0.88, -0.42]], [0.05, 0.042, 0.038, 0.035], white)
    .add(sph(0.1), black, { p: [0.97, 0.95, -0.4], s: [0.85, 1.35, 0.85] })
    .add(cone(0.075, 0.2, 7), black, { p: [1.01, 1.08, -0.39], r: [0, 0, -0.4] });

  const head = new Part([0, 1.5, 0]);
  head.add(cyl(0.21, 0.27, 0.22, 16), white, { p: [0, 1.54, 0] })
    .add(sph(0.11), black, { p: [-0.19, 1.54, 0.09], s: [0.8, 1.1, 1], line: false })
    .add(sph(0.43, 26, 20), white, { p: [0, 1.96, 0], s: [1, 1, 0.9] })
    .add(sph(0.32, 22, 16), pink, { p: [0, 1.72, 0.31], s: [1.08, 0.72, 0.82] });
  for (const s of [-1, 1]) {
    head.add(sph(0.2), black, { p: [s * 0.22, 2.01, 0.25], r: [0, s * 0.45, -s * 0.35], s: [0.85, 1.15, 0.72], line: false })
      .eye(s * 0.17, 2.0, 0.385, 0.095, '#5b3318', { tall: 0.95 })
      .tube([[s * 0.32, 2.14, 0.34], [s * 0.19, 2.11, 0.45], [s * 0.05, 2.04, 0.45]], [0.025, 0.048, 0.03], black, { line: false })
      .add(sph(0.05), '#8d3d42', { p: [s * 0.12, 1.77, 0.56], s: [0.9, 1.15, 0.5], line: false })
      .tube([[s * 0.37, 2.07, -0.04], [s * 0.6, 2.09, -0.04], [s * 0.79, 1.99, -0.01]], [0.075, 0.14, 0.015], black, { flat: 0.45, up: [0, 1, 0] })
      .tube([[s * 0.45, 2.07, 0.025], [s * 0.6, 2.08, 0.04], [s * 0.72, 2.02, 0.035]], [0.03, 0.085, 0.01], pink, { flat: 0.3, up: [0, 1, 0], line: false })
      .tube([[s * 0.24, 2.3, 0], [s * 0.41, 2.45, 0], [s * 0.45, 2.63, 0.02], [s * 0.38, 2.75, 0.05]], [0.085, 0.065, 0.04, 0.008], horn, { kind: 'shiny' });
  }
  head.smile([0, 1.57, 0.555], 0.09, 0.012, '#8d3d42', true, PI * 0.65);
  for (const [x, rz, h] of [[-0.1, 0.8, 0.24], [0, 0.15, 0.3], [0.1, -0.55, 0.24], [0.04, -1.1, 0.19]])
    head.add(cone(0.09, h, 7), white, { p: [x, 2.42, 0.08], r: [0.35, 0, rz] });
  head.add(tor(0.385, 0.047), c.band, { p: [0, 2.21, 0], r: [PI / 2 - 0.08, 0, 0], s: [1, 0.93, 1.7] })
    .ball([-0.36, 2.19, -0.14], 0.085, c.band);

  const ribbons = new Part([-0.38, 2.19, -0.16]);
  ribbons.tube([[-0.38, 2.19, -0.16], [-0.66, 2.12, -0.3], [-0.86, 1.9, -0.3], [-1.07, 1.89, -0.3]], [0.045, 0.085, 0.075, 0.035], c.band, { flat: 0.18, up: [0, 1, 0] })
    .tube([[-0.38, 2.17, -0.16], [-0.55, 1.98, -0.34], [-0.62, 1.74, -0.34], [-0.79, 1.62, -0.34]], [0.045, 0.075, 0.065, 0.03], c.band, { flat: 0.18, up: [1, 0, 0] });

  const fist = (A, x, y, z) => {
    A.add(rbox(0.23, 0.22, 0.21, 0.09), hoof, { p: [x, y, z] });
    for (let i = -1; i <= 1; i++) A.ball([x + i * 0.068, y + 0.075, z + 0.085], 0.045, hoof);
    A.bone([x - 0.09, y - 0.03, z + 0.09], [x + 0.04, y - 0.05, z + 0.125], 0.042, 0.038, '#5d4d4a');
  };
  const arms = {};
  for (const [k, s, el, wr] of [['armR', -1, [-0.66, 1.1, 0.03], [-0.47, 1.14, 0.36]], ['armL', 1, [0.67, 1.3, 0.18], [0.63, 1.52, 0.5]]]) {
    const A = arms[k] = new Part([s * 0.36, 1.37, 0]);
    A.bone([s * 0.34, 1.37, 0], el, 0.15, 0.125, c.gi).bone(el, wr, 0.12, 0.085, white)
     .band(el, wr, -0.05, 0.62, 0.135, 0.13, c.gi)
     .band(el, wr, 0.72, 1.0, 0.108, 0.105, c.band);
    fist(A, wr[0], wr[1] + 0.035, wr[2] + 0.085);
  }
  return { torso, head, ...arms, ...legs, tail, flapA: ribbons };
}

/* =====================  ADDİ — səhra qəhrəmanı  ===================== */
function modelAddi(c) {
  const skin = '#d5946a', skinD = '#bd7c55', hair = '#34201a', gold = '#f0bc45', leather = '#86502c';
  const g = { kind: 'shiny' };
  const kef = checkerTexture(c.kef);
  const legs = {};
  for (const [k, s] of [['legR', -1], ['legL', 1]]) {
    const L = legs[k] = new Part([s * 0.18, 0.8, 0]);
    L.bone([s * 0.15, 0.8, 0], [s * 0.26, 0.52, 0.02], 0.19, 0.2, c.pants)
     .add(sph(0.215), c.pants, { p: [s * 0.27, 0.48, 0.02], s: [1, 1.05, 0.95] })
     .bone([s * 0.27, 0.44, 0.02], [s * 0.31, 0.3, 0.02], 0.15, 0.09, c.pants)
     .bone([s * 0.31, 0.3, 0.02], [s * 0.32, 0.12, 0.02], 0.105, 0.1, leather)
     .add(tor(0.108, 0.025), '#5e351c', { p: [s * 0.31, 0.3, 0.02], r: [PI / 2, 0, 0] })
     .add(sph(0.13), leather, { p: [s * 0.32, 0.09, 0.11], s: [0.95, 0.68, 1.6] })
     .tube([[s * 0.32, 0.08, 0.24], [s * 0.325, 0.09, 0.37], [s * 0.33, 0.16, 0.43], [s * 0.33, 0.22, 0.39]], [0.075, 0.05, 0.028, 0.014], leather);
  }
  const torso = new Part([0, 0.85, 0]);
  torso.add(sph(0.27), c.pants, { p: [0, 0.8, 0], s: [1.08, 0.8, 0.9] })
    .add(lathe([[0.25, 0.82], [0.25, 1.0], [0.29, 1.2], [0.23, 1.34], [0.09, 1.4]]), '#f6ecd6', { s: [1, 1, 0.9] })
    .add(lathe([[0.275, 0.94], [0.285, 1.08], [0.325, 1.21], [0.265, 1.355], [0.14, 1.41]], 30, 0.5, PI * 2 - 1.0), c.vest, { s: [1, 1, 0.92] })
    .add(cyl(0.268, 0.278, 0.17, 22), c.sash, { p: [0, 0.885, 0], s: [1.02, 1, 0.94] })
    .add(tor(0.272, 0.024), c.sashD, { p: [0, 0.9, 0], r: [PI / 2 + 0.07, 0, 0], s: [1.02, 0.95, 1] })
    .ball([0.2, 0.87, 0.2], 0.085, c.sash)
    .tube([[0.2, 0.86, 0.23], [0.3, 0.7, 0.26], [0.36, 0.5, 0.24]], [0.05, 0.09, 0.075], c.sash, { flat: 0.3 })
    .bone([0, 1.34, 0.205], [0, 1.18, 0.26], 0.008, 0.008, gold, { line: false })
    .add(tor(0.035, 0.009), gold, { p: [0, 1.16, 0.265], line: false });
  for (const s of [-1, 1]) {
    torso.tube([[s * 0.075, 1.405, 0.13], [s * 0.125, 1.28, 0.25], [s * 0.14, 1.1, 0.242], [s * 0.132, 0.96, 0.224]], [0.019, 0.022, 0.022, 0.022], gold, { ...g, line: false })
      .add(tor(0.042, 0.009, PI * 1.6), gold, { p: [s * 0.205, 1.05, 0.21], r: [0, s * 0.7, s > 0 ? 0 : PI], ...g, line: false })
      .add(tor(0.03, 0.008, PI * 1.6), gold, { p: [s * 0.215, 1.17, 0.222], r: [0, s * 0.7, s > 0 ? PI : 0], ...g, line: false })
      .add(tor(0.215, 0.015, PI * 0.6), gold, { p: [0, 0.952, 0], r: [PI / 2, 0, s > 0 ? -0.25 : PI * 0.63], s: [1.32, 1.23, 1], ...g, line: false });
  }
  // boyundakı kefiyə
  torso.add(tor(0.215, 0.105), null, { p: [0, 1.41, 0.0], r: [PI / 2 + 0.16, 0, 0], s: [1.08, 1, 1], map: kef })
    .add(tor(0.175, 0.075), null, { p: [0, 1.48, -0.01], r: [PI / 2 + 0.02, -0.1, 0], map: kef })
    .add(cone(0.22, 0.34, 3), null, { p: [0.02, 1.25, 0.25], r: [PI - 0.3, PI, 0], s: [1.35, 1, 0.3], map: kef });
  const flap = new Part([0.18, 1.43, -0.1]);
  flap.tube([[0.14, 1.43, -0.1], [0.52, 1.52, -0.18], [0.82, 1.4, -0.22], [1.04, 1.16, -0.24]], [0.09, 0.15, 0.18, 0.09], null, { flat: 0.2, up: [0, 1, 0], map: kef });
  const flap2 = new Part([0.1, 1.42, -0.18]);
  flap2.tube([[0.08, 1.42, -0.18], [0.34, 1.22, -0.34], [0.52, 0.98, -0.38], [0.66, 0.8, -0.4]], [0.08, 0.13, 0.14, 0.06], null, { flat: 0.2, up: [0, 1, 0], map: kef });

  const head = new Part([0, 1.45, 0]);
  head.add(cyl(0.11, 0.13, 0.18, 14), skinD, { p: [0, 1.47, 0] })
    .add(sph(0.445, 28, 22), skin, { p: [0, 1.9, 0], s: [1, 0.98, 0.93] })
    .eye(-0.165, 1.9, 0.355, 0.118, '#4d2510').eye(0.165, 1.9, 0.355, 0.118, '#4d2510')
    .tube([[-0.31, 2.035, 0.33], [-0.18, 2.085, 0.4], [-0.06, 2.045, 0.42]], [0.024, 0.042, 0.03], hair, { line: false })
    .tube([[0.31, 2.035, 0.33], [0.18, 2.085, 0.4], [0.06, 2.045, 0.42]], [0.024, 0.042, 0.03], hair, { line: false })
    .add(sph(0.052), skinD, { p: [0, 1.795, 0.42], s: [1.1, 0.85, 0.85], line: false })
    .smile([0, 1.755, 0.392], 0.105, 0.017, '#7b3426', false, PI * 0.7);
  for (const s of [-1, 1]) {
    head.add(sph(0.095), skin, { p: [s * 0.45, 1.86, 0], s: [0.6, 1, 0.85] })
      .add(sph(0.075), '#d97f68', { p: [s * 0.265, 1.77, 0.318], r: [0, s * 0.6, 0], s: [1, 0.6, 0.3], line: false });
  }
  // buruq saçlar (qızıl bucaq paylanması)
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 190; i++) {
    const y = 1 - (i / 189) * 1.65, rr = Math.sqrt(1 - y * y), a = i * 2.39996;
    const x = Math.cos(a) * rr, z = Math.sin(a) * rr;
    const face = z > 0.28 && y < 0.62, forelock = z > 0.2 && y >= 0.62 && y < 0.72;
    const under = y > 0.22 && y < 0.55; // baş sarığının yeri
    if (face || forelock || under || (y < -0.35 && z > -0.2)) continue;
    const R = 0.46 + rnd() * 0.05, p = [x * R, 1.9 + y * R, z * R * 0.94];
    head.ball(p, 0.07 + rnd() * 0.035, i % 4 === 0 ? '#4d3024' : hair, { line: i % 3 === 0 });
    if (i % 3 === 1) head.add(tor(0.065, 0.028, PI * 1.5), hair, { p: [p[0] * 1.1, p[1] + 0.035, p[2] * 1.1], r: [rnd() * 3, rnd() * 3, rnd() * 3] });
  }
  for (const [x, y, z, r] of [[-0.19, 2.25, 0.36, 0.085], [-0.07, 2.29, 0.38, 0.09], [0.08, 2.27, 0.39, 0.08], [0.2, 2.24, 0.34, 0.07], [-0.02, 2.4, 0.26, 0.11], [0.14, 2.37, 0.24, 0.1], [-0.16, 2.36, 0.24, 0.1], [-0.42, 1.96, 0.18, 0.075], [0.42, 1.98, 0.17, 0.075]]) {
    head.ball([x, y, z], r * 0.92, hair).add(tor(r * 0.82, r * 0.34, PI * 1.5), '#4d3024', { p: [x * 1.06, y - 0.03, z + r * 0.6], r: [0, 0, x * 9] });
  }
  for (const [x, y, z, a] of [[-0.5, 2.26, 0.02, 1], [0.51, 2.27, -0.02, -1], [-0.52, 1.99, -0.06, 2], [0.52, 1.97, -0.08, -2], [-0.3, 2.45, -0.05, .6], [0.31, 2.44, -0.1, -.6], [0.02, 2.5, -0.08, 0], [-0.47, 1.74, -0.12, 2.4], [0.47, 1.73, -0.14, -2.4]])
    head.add(tor(0.085, 0.042, PI * 1.45), hair, { p: [x, y, z], r: [0, 0, a] }).ball([x * 0.93, y - 0.01, z], 0.07, hair);
  // alındakı kefiyə sarığı
  head.add(tor(0.415, 0.078), null, { p: [0, 2.14, -0.005], r: [PI / 2 - 0.13, 0, 0], s: [1.02, 0.97, 1.45], map: kef })
    .add(tor(0.415, 0.035), null, { p: [0, 2.22, -0.02], r: [PI / 2 - 0.02, 0.1, 0], s: [1, 0.95, 1.2], map: kef })
    .add(sph(0.11), null, { p: [0.4, 2.12, -0.13], s: [0.8, 1.1, 1], map: kef });

  // qızılı əyri qılınc (sağ əl)
  const armR = new Part([-0.32, 1.3, 0]);
  const sh = [-0.31, 1.3, 0], el = [-0.53, 1.07, 0.02], hd = [-0.63, 0.92, 0.2];
  armR.bone(sh, el, 0.095, 0.075, skin).bone(el, hd, 0.075, 0.062, skin)
    .band(sh, el, 0.45, 0.62, 0.1, 0.096, gold, g)
    .band(el, hd, 0.3, 0.9, 0.092, 0.086, leather)
    .band(el, hd, 0.3, 0.37, 0.1, 0.1, gold, g).band(el, hd, 0.83, 0.9, 0.095, 0.095, gold, g)
    .ball([-0.65, 0.89, 0.23], 0.092, skin)
    .bone([-0.57, 0.96, 0.13], [-0.69, 0.86, 0.29], 0.04, 0.04, '#5a2f1b')
    .ball([-0.555, 0.975, 0.11], 0.058, gold, g)
    .bone([-0.63, 0.77, 0.33], [-0.77, 0.94, 0.27], 0.033, 0.033, gold, g)
    .ball([-0.63, 0.77, 0.33], 0.046, gold, g).ball([-0.77, 0.94, 0.27], 0.046, gold, g)
    .tube([[-0.71, 0.84, 0.31], [-0.9, 0.67, 0.48], [-1.1, 0.57, 0.65], [-1.28, 0.6, 0.77], [-1.42, 0.78, 0.86]],
      [0.065, 0.08, 0.12, 0.15, 0.005], '#f7dc8c', { kind: 'shiny', flat: 0.16, up: [0, 1, 0], seg: 36 })
    .tube([[-0.74, 0.815, 0.34], [-0.92, 0.68, 0.5], [-1.1, 0.6, 0.65], [-1.27, 0.64, 0.77]], [0.012, 0.022, 0.032, 0.006], '#c98f24', { kind: 'shiny', flat: 0.9, line: false, cap: false });

  const armL = new Part([0.32, 1.3, 0]);
  const sL = [0.31, 1.3, 0], eL = [0.61, 1.11, -0.03], hL = [0.36, 0.95, 0.15];
  armL.bone(sL, eL, 0.095, 0.075, skin).bone(eL, hL, 0.075, 0.062, skin)
    .band(eL, hL, 0.28, 0.86, 0.093, 0.086, leather)
    .band(eL, hL, 0.28, 0.35, 0.101, 0.101, gold, g).band(eL, hL, 0.79, 0.86, 0.096, 0.096, gold, g)
    .ball([0.33, 0.93, 0.18], 0.09, skin)
    .ball([-0.0 + 0.31, 1.31, 0], 0.11, skin);
  armR.ball([-0.31, 1.31, 0], 0.11, skin);

  return { torso, head, armL, armR, ...legs, flapA: flap, flapB: flap2 };
}

/* =====================  Personaj cədvəli  ===================== */
const CHARS = {
  loni: { menuRy: 0.3, name: 'LONİ', rarity: 'ENDER', type: 'YANHASAR', build: modelLoni, anim: 'shoot', swing: [0.12, 0.12],
    hp: 3600, speed: 5.2, range: 11, reload: 1.15, superNeed: 3600, proj: 19, desc: 'Sürətli uzaqdan atəş: qoşa kök gülləsi.', sup: 'Kök Yağışı: yelpik şəklində 9 kök.',
    pal: { vest: '#1f9fa8', trim: '#f5862b' }, skin: { name: 'Kiber Loni', price: 79, pal: { kiber: true, vest: '#cfdae4', trim: '#19b8c9' } }, head: 2.0 },
  moki: { menuRy: 0.5, name: 'MOKİ', rarity: 'ENDER', type: 'YANHASAR', build: modelMoki, anim: 'shoot', swing: [0.6, 0.1],
    hp: 3400, speed: 5.1, range: 8.8, reload: 1.35, superNeed: 3800, proj: 21, desc: 'Orta məsafəyə ardıcıl 6 güllə.', sup: 'Güllə Fırtınası: uzun avtomat atəşi.',
    pal: { cap: '#e5383b', capD: '#b3222a', vest: '#6f7f3a', vestD: '#515e29', scarf: '#f7bd24' }, skin: { name: 'Kölgə Komandos', price: 60, pal: { cap: '#2c2f38', capD: '#181a20', vest: '#454b5a', vestD: '#2c303b', scarf: '#e5383b' } }, head: 2.0 },
  durdo: { menuRy: 0.3, name: 'DURDO', rarity: 'ENDER', type: 'AĞIR HASAR', build: modelDurdo, anim: 'smash', swing: [0.55, 0.55],
    hp: 7200, speed: 4.6, range: 3.4, reload: 1.5, superNeed: 4200, desc: 'Yüksək can, yaxından yeri titrədən zərbə.', sup: 'Gərgədan Hücumu: maneələri dağıdıb keçir.',
    pal: { plate: '#e2a72e', steel: '#3d475c' }, skin: { name: 'Volkan Durdo', price: 149, pal: { volkan: true, plate: '#6b5550', steel: '#332b2e', hide: '#4a474f', hideD: '#35323a' } }, head: 2.25 },
  foxlen: { menuRy: 0.25, name: 'FOXLEN', rarity: 'NADİR', type: 'YANHASAR', build: modelFoxlen, anim: 'shoot', swing: [0.08, 0.08],
    hp: 3800, speed: 4.9, range: 14, reload: 1.7, superNeed: 3400, proj: 27, desc: 'Dəqiq və uzaq məsafəli ox.', sup: 'Dəlici Ox: divarlardan və düşmənlərdən keçir.',
    pal: { tunic: '#47742f', tunicL: '#6c9a45', hat: '#47742f' }, skin: { name: 'Gecə Ovçusu', price: 80, pal: { tunic: '#3b347a', tunicL: '#6a62b8', hat: '#3b347a' } }, head: 2.0 },
  cov: { menuRy: 0.25, name: 'COV', rarity: 'NADİR', type: 'SUİKASTÇI', build: modelCov, anim: 'punch', swing: [0.45, 0.45],
    hp: 4400, speed: 5.9, range: 3.8, reload: 1.3, superNeed: 3800, desc: 'Sürətli yaxınlaşma və ikiqat partlayıcı zərbə.', sup: 'Uçan Təpik: hədəfə sıçrayıb partlayış yaradır.',
    pal: { gi: '#f7f5f0', giD: '#d9d5cd', band: '#e02f32', belt: '#262326' }, skin: { name: 'Qara Usta', price: 80, pal: { gi: '#34323d', giD: '#22202a', band: '#ffd23f', belt: '#d32f2f' } }, head: 2.1 },
  addi: { menuRy: 0.1, name: 'ADDİ', rarity: 'EFSANEVİ', type: 'AĞIR HASAR', build: modelAddi, anim: 'slash', swing: [0.55, 0.3],
    hp: 5200, speed: 5.1, range: 3.6, reload: 1.3, superNeed: 4000, desc: 'Geniş qılınc zərbəsi və yüksək dayanıqlılıq.', sup: 'Səhra Qasırğası: fırlanaraq ətrafı biçir.',
    pal: { vest: '#168f8c', sash: '#e8602c', sashD: '#b9441a', pants: '#efe0bd', kef: '#b8332f' }, skin: { name: 'Səhra Şahzadəsi', price: 120, pal: { vest: '#7a2fc0', sash: '#f6b800', sashD: '#c48f00', pants: '#fff6e2', kef: '#2b49b8' } }, head: 2.05 }
};
const ORDER = ['loni', 'moki', 'durdo', 'foxlen', 'cov', 'addi'];

/* =====================  Rig və animasiya  ===================== */
function createFighterModel(id, useSkin = false, outline = 0.026) {
  const def = CHARS[id];
  const pal = useSkin === true ? { ...def.pal, ...def.skin.pal } : def.pal;
  const mats = makeMaterials();
  const parts = typeof useSkin === 'string' && def[useSkin] ? def[useSkin](pal) : def.build(pal);
  const root = new THREE.Group(), body = new THREE.Group();
  root.add(body);
  const p = {};
  for (const key in parts) { p[key] = buildPart(parts[key], mats, outline); body.add(p[key]); }
  return { root, body, p, mats, def, id, phase: 0 };
}

/* s = { walk: 0..1, attack: 0..1 və ya -1, spin, dead } */
function animateModel(m, t, dt, s = {}) {
  const { p, body, def } = m;
  const w = s.walk || 0, k = s.attack ?? -1;
  m.phase += dt * 11 * w;
  const ph = m.phase, breath = Math.sin(t * 2.6);
  for (const key in p) { const o = p[key]; o.rotation.set(0, 0, 0); o.position.set(...o.userData.base); }
  body.rotation.set(0.13 * w, 0, Math.sin(ph) * 0.045 * w);
  body.position.set(0, Math.abs(Math.sin(ph)) * 0.11 * w, 0);

  p.torso.scale.set(1, 1 + breath * 0.012, 1);
  p.head.position.y += breath * 0.014;
  p.head.rotation.z = Math.sin(t * 1.3) * 0.045 * (1 - w);
  p.head.rotation.y = Math.sin(t * 0.7) * 0.09 * (1 - w);
  p.legL.rotation.x = Math.sin(ph) * 0.8 * w;
  p.legR.rotation.x = -Math.sin(ph) * 0.8 * w;
  p.armL.rotation.x = -Math.sin(ph) * def.swing[0] * w;
  p.armR.rotation.x = Math.sin(ph) * def.swing[1] * w;
  p.armL.position.y += breath * 0.012;
  p.armR.position.y += breath * 0.012;
  if (p.tail) p.tail.rotation.y = Math.sin(t * 2.8) * 0.2 + Math.sin(ph) * 0.2 * w;
  if (p.flapA) { p.flapA.rotation.z = Math.sin(t * 3.4) * 0.07 + Math.sin(ph * 2) * 0.12 * w; p.flapA.rotation.x = -0.3 * w; }
  if (p.flapB) { p.flapB.rotation.z = Math.sin(t * 2.3 + 1) * 0.08 + Math.sin(ph * 2) * 0.12 * w; p.flapB.rotation.x = -0.3 * w; }

  if (k >= 0) {
    const hit = Math.sin(Math.min(1, k) * PI);
    if (def.anim === 'shoot') {
      const kick = Math.max(0, 1 - k * 2.2);
      p.armL.position.z -= 0.16 * kick; p.armR.position.z -= 0.16 * kick;
      p.armR.rotation.x -= 0.18 * kick; p.armL.rotation.x -= 0.1 * kick;
      body.rotation.x -= 0.13 * kick;
    } else if (def.anim === 'smash') {
      const up = k < 0.45 ? k / 0.45 : k < 0.62 ? 1 - (k - 0.45) / 0.17 * 1.4 : -0.4 * (1 - (k - 0.62) / 0.38);
      p.armL.rotation.x = p.armR.rotation.x = -2.2 * up;
      body.rotation.x = up > 0 ? -0.2 * up : -0.8 * up;
    } else if (def.anim === 'throw') {
      const wind = k < 0.3 ? k / 0.3 : Math.max(0, 1 - (k - 0.3) / 0.35);
      p.armL.rotation.x = 0.9 * wind - 1.0 * hit; body.rotation.y = -0.5 * wind + 0.4 * hit;
    } else if (def.anim === 'slash') {
      const e = 1 - Math.pow(1 - Math.min(1, k * 1.5), 3);
      body.rotation.y = (-1.0 + 2.6 * e) * (k < 0.75 ? 1 : (1 - k) * 4);
      p.armR.rotation.x = -0.75 * hit; p.armR.rotation.z = -0.5 * hit;
    } else {
      const a = Math.sin(Math.min(1, k * 2) * PI), b = Math.sin(Math.max(0, k * 2 - 1) * PI);
      p.armL.position.z += 0.5 * a; p.armL.rotation.x += 0.15 * a; body.rotation.y = -0.45 * a + 0.55 * b;
      p.armR.position.z += 0.55 * b; p.armR.rotation.x -= 0.3 * b; p.armR.position.x += 0.12 * b;
    }
  }
  if (s.spin) { body.rotation.y = t * 17; p.armR.rotation.z = -1.0; p.armR.rotation.x = -0.4; p.armL.rotation.z = 1.0; }
}

function flashModel(m, v) {
  for (const key in m.mats) {
    const mat = m.mats[key];
    if (mat.emissive) mat.emissive.setRGB(v, v * 0.8, v * 0.7);
  }
}

function fadeModel(m, opacity) {
  if (m.opacity === opacity) return;
  m.opacity = opacity;
  for (const key in m.mats) {
    const mat = m.mats[key];
    mat.transparent = opacity < 1; mat.opacity = opacity; mat.needsUpdate = true;
  }
}

/* =====================================================================
   YENİ KARAKTERLƏR: CORN (Əfsanəvi atıcı), KROX (Nadir tank)
   və SANTA FOXLEN kostyumu
   ===================================================================== */
function plaidTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const x = c.getContext('2d');
  x.fillStyle = '#c3303a'; x.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 128; i += 32) {
    x.fillStyle = 'rgba(30,36,80,.55)'; x.fillRect(i, 0, 12, 128); x.fillRect(0, i, 128, 12);
    x.fillStyle = 'rgba(255,230,200,.45)'; x.fillRect(i + 22, 0, 3, 128); x.fillRect(0, i + 22, 128, 3);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(3, 2);
  return t;
}

/* ---------- CORN ---------- */
function modelCorn(c) {
  const yellow = '#ffcf1f', light = '#ffe14d', leaf = '#5fae2f', leafD = '#3f8a22', denim = '#41679c', denimD = '#2f4d78';
  const glove = '#8a4f26', boot = '#7a4423', straw = '#e3b866', strawD = '#c99a48', wood = '#7a4a28', steel = '#b8c0cc';
  const plaid = plaidTexture();
  const legs = {};
  for (const [k, s] of [['legR', -1], ['legL', 1]]) {
    const L = legs[k] = new Part([s * 0.19, 0.74, 0]);
    L.bone([s * 0.17, 0.74, 0], [s * 0.26, 0.24, 0], 0.15, 0.125, denim)
      .add(cyl(0.155, 0.155, 0.11, 16), '#6b8cbc', { p: [s * 0.265, 0.25, 0] })
      .add(sph(0.175), boot, { p: [s * 0.28, 0.11, 0.08], s: [1, 0.72, 1.4] })
      .add(rbox(0.34, 0.07, 0.46, 0.03), '#4a2a16', { p: [s * 0.28, 0.04, 0.09] });
  }
  const torso = new Part([0, 0.78, 0]);
  torso.add(lathe([[0.3, 0.68], [0.33, 0.86], [0.3, 0.96]]), denim)
    .add(lathe([[0.3, 0.92], [0.33, 1.1], [0.34, 1.25], [0.24, 1.38], [0.12, 1.43]]), null, { map: plaid })
    .add(rbox(0.4, 0.34, 0.09, 0.03), denim, { p: [0, 1.07, 0.3], r: [-0.04, 0, 0] })
    .add(rbox(0.22, 0.16, 0.04, 0.02), denimD, { p: [0, 1.05, 0.355] })
    .add(rbox(0.08, 0.07, 0.02, 0.01), '#8a6a4a', { p: [0.04, 1.01, 0.38], r: [0, 0, 0.4], line: false })
    .add(tor(0.31, 0.03), denimD, { p: [0, 0.93, 0], r: [PI / 2, 0, 0] });
  for (const s of [-1, 1]) {
    torso.tube([[s * 0.17, 1.2, 0.33], [s * 0.2, 1.38, 0.2], [s * 0.19, 1.41, -0.1], [s * 0.05, 1.1, -0.31]], [0.04, 0.04, 0.04, 0.04], denim, { flat: 0.45, up: [1, 0, 0] })
      .ball([s * 0.165, 1.22, 0.355], 0.04, '#e2a72e', { kind: 'shiny' })
      .add(rbox(0.14, 0.17, 0.1, 0.035), glove, { p: [s * 0.32, 0.83, 0.1], r: [0, s * 1.1, 0] });
  }
  // yaşıl yarpaq yaxalıq
  for (const [a, len, up] of [[0.55, 0.55, 0.1], [-0.55, 0.55, 0.1], [1.5, 0.62, 0.02], [-1.5, 0.62, 0.02], [2.6, 0.5, 0.12], [-2.6, 0.5, 0.12]]) {
    const sx = Math.sin(a), cz = Math.cos(a);
    torso.tube([[sx * 0.14, 1.33, cz * 0.14], [sx * 0.36, 1.45, cz * 0.34], [sx * (0.36 + len * 0.5), 1.52 + up, cz * (0.34 + len * 0.3)]], [0.06, 0.13, 0.005], a > 1 || a < -1 ? leafD : leaf, { flat: 0.3, up: [0, 1, 0] });
  }
  const head = new Part([0, 1.45, 0]);
  head.add(lathe([[0.02, 1.34], [0.26, 1.42], [0.36, 1.62], [0.37, 1.95], [0.34, 2.2], [0.24, 2.38], [0.02, 2.46]], 24), yellow);
  // dənələr
  for (let row = 0; row < 9; row++) {
    const y = 1.48 + row * 0.11, R = y < 1.62 ? 0.32 : y < 2.1 ? 0.365 : y < 2.3 ? 0.31 : 0.22;
    for (let i = 0; i < 18; i++) {
      const a = (i + (row % 2) * 0.5) / 18 * PI * 2, face = Math.cos(a) > 0.55 && y > 1.6 && y < 2.12;
      if (face) continue;
      head.add(sph(0.063, 7, 5), (i + row) % 3 ? light : yellow, { p: [Math.sin(a) * R, y, Math.cos(a) * R], s: [1, 0.88, 1], line: false });
    }
  }
  head.eye(-0.125, 1.95, 0.34, 0.11, '#4a2a10').eye(0.125, 1.95, 0.34, 0.11, '#4a2a10')
    .tube([[-0.29, 2.14, 0.3], [-0.16, 2.12, 0.42], [-0.03, 2.05, 0.43]], [0.025, 0.05, 0.03], '#6a3a14', { line: false })
    .tube([[0.29, 2.14, 0.3], [0.16, 2.12, 0.42], [0.03, 2.05, 0.43]], [0.025, 0.05, 0.03], '#6a3a14', { line: false })
    .add(sph(0.15), '#5a1210', { p: [0, 1.72, 0.32], s: [1.25, 0.85, 0.5] })
    .add(rbox(0.27, 0.055, 0.05, 0.02), '#ffffff', { p: [0, 1.79, 0.385], line: false })
    .add(sph(0.08), '#e8606a', { p: [0, 1.66, 0.375], s: [1.3, 0.55, 0.4], line: false });
  // həsir şlyapa
  head.add(cyl(0.68, 0.7, 0.05, 28), straw, { p: [0, 2.3, -0.02], r: [-0.09, 0, 0.04] })
    .add(lathe([[0.34, 2.31], [0.32, 2.53], [0.24, 2.62], [0.02, 2.6]]), straw, { p: [0, 0, -0.04] })
    .add(cyl(0.335, 0.348, 0.1, 24), '#7a4a28', { p: [0, 2.37, -0.04] });
  for (let i = 0; i < 26; i++) {
    const a = i / 26 * PI * 2;
    head.add(cone(0.025, 0.14, 4), strawD, { p: [Math.sin(a) * 0.72, 2.3 + Math.cos(a) * 0.06, Math.cos(a) * 0.72 - 0.02], r: [PI / 2, a, 0], line: false });
  }

  // sağ əl: yaba (üstündə qızıl dənə)
  const armR = new Part([-0.34, 1.3, 0]);
  const sh = [-0.32, 1.3, 0], el = [-0.55, 1.08, 0.08], hd = [-0.66, 1.06, 0.3];
  armR.bone(sh, el, 0.11, 0.09, '#b52c36').ball(el, 0.095, '#b52c36').bone(el, hd, 0.078, 0.07, yellow)
    .ball(hd, 0.12, glove)
    .bone([-0.64, 0.18, 0.36], [-0.7, 1.86, 0.3], 0.035, 0.035, wood)
    .add(rbox(0.4, 0.09, 0.08, 0.03), steel, { p: [-0.71, 1.9, 0.3], kind: 'shiny' });
  for (const dx of [-0.17, -0.057, 0.057, 0.17]) armR.bone([-0.71 + dx, 1.9, 0.3], [-0.71 + dx * 1.15, 2.4, 0.3], 0.024, 0.008, steel, { kind: 'shiny' });
  armR.add(sph(0.09), '#fff27a', { p: [-0.71, 2.18, 0.36], s: [0.85, 1.2, 0.85], kind: 'glow' })
    .tube([[-0.86, 2.02, 0.36], [-0.78, 2.16, 0.4], [-0.9, 2.26, 0.34], [-0.72, 2.36, 0.36]], [0.006, 0.018, 0.014, 0.004], '#ffd23f', { kind: 'glow', line: false });

  // sol əl: bağlamada qarğıdalı
  const armL = new Part([0.34, 1.3, 0]);
  const sL = [0.32, 1.3, 0], eL = [0.6, 1.22, 0.12], hL = [0.72, 1.45, 0.3];
  armL.bone(sL, eL, 0.11, 0.09, '#b52c36').ball(eL, 0.095, '#b52c36').bone(eL, hL, 0.078, 0.07, yellow)
    .ball(hL, 0.12, glove)
    .add(sph(0.18), '#b98b52', { p: [0.73, 1.64, 0.32], s: [1, 0.95, 1] })
    .add(tor(0.14, 0.022), '#8a6234', { p: [0.73, 1.74, 0.32], r: [PI / 2, 0, 0] })
    .add(sph(0.115), yellow, { p: [0.75, 1.94, 0.32], s: [1, 2.1, 1] });
  for (let r = 0; r < 4; r++) for (let i = 0; i < 8; i++) {
    const a = (i + r % 2 * 0.5) / 8 * PI * 2;
    armL.add(sph(0.038, 6, 5), light, { p: [0.75 + Math.sin(a) * 0.105, 1.84 + r * 0.082, 0.32 + Math.cos(a) * 0.105], line: false });
  }
  for (const s of [-1, 1]) armL.tube([[0.73 + s * 0.08, 1.74, 0.32], [0.73 + s * 0.21, 1.82, 0.34], [0.73 + s * 0.28, 1.9, 0.34]], [0.06, 0.06, 0.004], s > 0 ? leaf : '#b98b52', { flat: 0.3, up: [0, 0, 1] });

  return { torso, head, armL, armR, ...legs };
}

/* ---------- KROX ---------- */
function modelKrox(c) {
  const skin = '#2f8f9a', skinD = '#1f6b78', belly = '#cfe3b4', ice = '#bfeaff', iceD = '#7cc8f0';
  const leather = '#8a5630', leatherD = '#5c361c', fur = '#e8d5ad', steel = '#8fa0b4', pants = '#35353f';
  const g = { kind: 'shiny' };
  const spike = (part, p, h, r = [0, 0, 0], color = ice) => part.add(cone(h * 0.32, h, 6), color, { p, r, kind: 'shiny' });
  const legs = {};
  for (const [k, s] of [['legR', -1], ['legL', 1]]) {
    const L = legs[k] = new Part([s * 0.27, 0.72, 0]);
    L.bone([s * 0.22, 0.74, 0], [s * 0.38, 0.45, 0.04], 0.21, 0.17, pants)
      .bone([s * 0.38, 0.45, 0.04], [s * 0.41, 0.17, 0], 0.15, 0.13, leather)
      .add(tor(0.165, 0.055), fur, { p: [s * 0.39, 0.36, 0.02], r: [PI / 2, 0, 0] })
      .add(sph(0.12), steel, { p: [s * 0.39, 0.48, 0.18], s: [1, 1, 0.55], kind: 'shiny' })
      .add(sph(0.19), skin, { p: [s * 0.43, 0.1, 0.11], s: [1.05, 0.6, 1.35] });
    for (let i = -1; i <= 1; i++) L.add(cone(0.045, 0.13, 6), '#e8f4ff', { p: [s * 0.43 + i * 0.1, 0.07, 0.36 - Math.abs(i) * 0.03], r: [PI / 2, 0, 0] });
  }
  const torso = new Part([0, 0.8, 0]);
  torso.add(sph(0.33), pants, { p: [0, 0.78, 0], s: [1.15, 0.75, 0.95] })
    .add(lathe([[0.34, 0.82], [0.34, 1.0], [0.48, 1.28], [0.5, 1.45], [0.34, 1.62], [0.14, 1.68]]), skin, { s: [1, 1, 0.82] })
    .add(sph(0.3), belly, { p: [0, 1.04, 0.14], s: [0.95, 1.05, 0.75] });
  for (const s of [-1, 1]) torso.add(sph(0.22), belly, { p: [s * 0.18, 1.36, 0.26], s: [1, 0.8, 0.65] });
  for (let i = 0; i < 3; i++) torso.add(tor(0.22 - i * 0.012, 0.008, PI * 0.7), '#9fbc88', { p: [0, 1.16 - i * 0.11, 0.19], r: [PI / 2, 0, PI * 0.15], line: false });
  torso.add(tor(0.37, 0.065), leather, { p: [0, 0.89, 0], r: [PI / 2, 0, 0], s: [1.02, 0.86, 1.3] })
    .add(rbox(0.2, 0.17, 0.06, 0.03), steel, { p: [0, 0.89, 0.38], ...g })
    .add(rbox(0.09, 0.07, 0.07, 0.01), leatherD, { p: [0, 0.89, 0.39] })
    .tube([[-0.4, 1.55, 0.2], [-0.15, 1.38, 0.44], [0.18, 1.12, 0.4], [0.34, 0.93, 0.24]], [0.05, 0.055, 0.055, 0.05], leatherD)
    .add(rbox(0.14, 0.13, 0.05, 0.02), steel, { p: [0.02, 1.25, 0.46], r: [0, 0, 0.65], ...g })
    .add(rbox(0.34, 0.42, 0.07, 0.03), leather, { p: [0, 0.66, 0.34], r: [-0.14, 0, 0] })
    .add(rbox(0.36, 0.07, 0.09, 0.03), fur, { p: [0, 0.46, 0.37] });
  for (const s of [-1, 1]) {
    torso.add(rbox(0.16, 0.19, 0.13, 0.04), leatherD, { p: [s * 0.29, 0.83, 0.27], r: [0, s * 0.6, 0] })
      .add(rbox(0.13, 0.36, 0.22, 0.05), leather, { p: [s * 0.37, 0.67, 0.02], r: [0, 0, s * 0.25] });
  }
  // xəz yaxalıq
  for (let i = 0; i < 16; i++) {
    const a = i / 16 * PI * 2, back = Math.cos(a) < -0.3;
    torso.ball([Math.sin(a) * 0.35, 1.6 - Math.max(0, Math.cos(a)) * 0.1, Math.cos(a) * 0.29 - 0.02], back ? 0.15 : 0.1, i % 3 ? fur : '#d9c293');
  }
  for (const [x, y, z, h] of [[-0.14, 1.35, -0.42, 0.2], [0.14, 1.34, -0.42, 0.2], [0, 1.18, -0.42, 0.24], [0, 0.98, -0.38, 0.2]]) spike(torso, [x, y, z], h, [-1.2, 0, 0], iceD);
  // quyruq
  const tail = new Part([0, 0.8, -0.3]);
  tail.tube([[0, 0.82, -0.28], [0.08, 0.5, -0.68], [0.3, 0.2, -0.98], [0.66, 0.16, -1.08]], [0.24, 0.19, 0.11, 0.01], skin)
    .tube([[0, 0.7, -0.24], [0.08, 0.4, -0.63], [0.3, 0.13, -0.93], [0.6, 0.12, -1.04]], [0.11, 0.09, 0.05, 0.005], belly);
  for (const [x, y, z, h] of [[0.01, 0.95, -0.55, 0.2], [0.09, 0.72, -0.8, 0.18], [0.2, 0.5, -0.98, 0.15], [0.36, 0.34, -1.08, 0.12]]) spike(tail, [x, y, z], h, [-0.8, 0, 0]);

  const head = new Part([0, 1.66, 0]);
  head.add(sph(0.32, 22, 18), skin, { p: [0, 1.93, 0.02], s: [1.05, 0.92, 1] })
    .tube([[0, 1.9, 0.16], [0, 1.88, 0.46], [0, 1.9, 0.72]], [0.24, 0.17, 0.14], skin)
    .tube([[0, 1.71, 0.12], [0, 1.66, 0.42], [0, 1.69, 0.66]], [0.2, 0.14, 0.085], belly)
    .add(sph(0.17), '#3a1420', { p: [0, 1.77, 0.36], s: [1.05, 0.5, 1.6], line: false });
  for (const s of [-1, 1]) {
    for (let i = 0; i < 4; i++) {
      const z = 0.4 + i * 0.1, x = s * (0.16 - i * 0.018);
      head.add(cone(0.03, 0.09, 5), '#ffffff', { p: [x, 1.77, z], r: [PI, 0, 0] })
        .add(cone(0.026, 0.075, 5), '#ffffff', { p: [x * 0.92, 1.76, z + 0.05] });
    }
    head.ball([s * 0.07, 2.02, 0.76], 0.055, skin).ball([s * 0.075, 2.05, 0.8], 0.018, '#10262b', { line: false })
      .ball([s * 0.17, 2.1, 0.19], 0.125, skin)
      .add(sph(0.078), '#ffd21f', { p: [s * 0.175, 2.11, 0.29], s: [1, 0.85, 0.6], kind: 'glow' })
      .add(sph(0.026), '#140b07', { p: [s * 0.175, 2.11, 0.34], s: [0.5, 1.5, 0.5], line: false })
      .tube([[s * 0.33, 2.26, 0.14], [s * 0.18, 2.23, 0.3], [s * 0.04, 2.13, 0.33]], [0.035, 0.062, 0.03], skinD);
  }
  spike(head, [0, 2.29, -0.02], 0.22); spike(head, [-0.16, 2.24, -0.1], 0.18, [0, 0, 0.4]); spike(head, [0.16, 2.24, -0.1], 0.18, [0, 0, -0.4]);
  spike(head, [0, 2.12, -0.3], 0.18, [-0.9, 0, 0]);
  spike(head, [0.05, 1.56, 0.58], 0.13, [PI, 0, 0]); spike(head, [-0.07, 1.56, 0.46], 0.09, [PI, 0, 0]);

  // sağ əl: tikanlı buz qırmancı və çiyin zirehi
  const armR = new Part([-0.52, 1.46, 0]);
  const sh = [-0.5, 1.46, 0], el = [-0.82, 1.14, 0.02], hd = [-0.86, 0.92, 0.3];
  armR.bone(sh, el, 0.18, 0.13, skin).bone(el, hd, 0.14, 0.12, skin)
    .band(el, hd, 0.15, 0.85, 0.17, 0.16, steel, g).band(el, hd, 0.02, 0.18, 0.19, 0.19, fur)
    .ball(hd, 0.15, leatherD)
    .add(dome(0.29), steel, { p: [-0.56, 1.55, 0], r: [0, 0, 0.55], kind: 'shiny' })
    .add(tor(0.27, 0.04), '#5f6f85', { p: [-0.56, 1.55, 0], r: [PI / 2, 0.55, 0], ...g })
    .bone([-0.86, 0.98, 0.18], [-0.9, 0.6, 0.55], 0.05, 0.05, leather)
    .add(sph(0.27, 10, 8), iceD, { p: [-0.93, 0.42, 0.68], kind: 'shiny' });
  for (const [x, y, z, h] of [[-0.68, 1.84, 0, 0.26], [-0.84, 1.73, 0.08, 0.22], [-0.54, 1.86, -0.08, 0.18]]) spike(armR, [x, y, z], h, [0, 0, 0.55]);
  for (const d of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1], [0.7, 0.7, 0], [-0.7, 0.7, 0], [-0.7, -0.7, 0], [0.7, -0.7, 0], [0, 0.7, 0.7], [0, -0.7, 0.7]]) {
    const q = new THREE.Quaternion().setFromUnitVectors(V3(0, 1, 0), V3(...d).normalize());
    armR.add(cone(0.075, 0.2, 5), ice, { p: [-0.93 + d[0] * 0.33, 0.42 + d[1] * 0.33, 0.68 + d[2] * 0.33], q, kind: 'shiny' });
  }
  const armL = new Part([0.52, 1.46, 0]);
  const sL = [0.5, 1.46, 0], eL = [0.8, 1.14, 0], hL = [0.82, 0.86, 0.18];
  armL.bone(sL, eL, 0.18, 0.13, skin).bone(eL, hL, 0.14, 0.12, skin)
    .band(eL, hL, 0.18, 0.88, 0.17, 0.155, leather).band(eL, hL, 0.02, 0.2, 0.185, 0.185, fur)
    .ball(hL, 0.15, leatherD);
  for (let i = -1; i <= 1; i++) armL.add(cone(0.035, 0.13, 6), '#e8f4ff', { p: [0.82 + i * 0.085, 0.72, 0.25], r: [PI - 0.3, 0, 0] });
  spike(armL, [0.92, 1.04, 0.08], 0.19, [0, 0, -1.4]); spike(armL, [0.6, 1.64, -0.05], 0.2, [0, 0, -0.5]);

  return { torso, head, armL, armR, ...legs, tail };
}

/* ---------- SANTA FOXLEN ---------- */
function giftBox(part, p, s, color, ribbon = '#ffd23f', kind = 'matte') {
  part.add(rbox(s, s, s, s * 0.08), color, { p, kind })
    .add(rbox(s * 1.04, s * 1.04, s * 0.2, s * 0.02), ribbon, { p, line: false })
    .add(rbox(s * 0.2, s * 1.04, s * 1.04, s * 0.02), ribbon, { p, line: false });
  for (const k of [-1, 1]) part.add(tor(s * 0.16, s * 0.055), ribbon, { p: [p[0] + k * s * 0.14, p[1] + s * 0.6, p[2]], r: [0, 0, k * 0.5] });
}
function candyCane(part, a, b, hook) {
  const A = V3(...a), B = V3(...b);
  for (let i = 0; i < 10; i++) {
    const p = A.clone().lerp(B, i / 10), q = A.clone().lerp(B, (i + 1) / 10);
    part.bone([p.x, p.y, p.z], [q.x, q.y, q.z], 0.05, 0.05, i % 2 ? '#ffffff' : '#d8202c', { line: i % 3 === 0 });
  }
  let prev = b;
  hook.forEach((h, i) => { part.bone(prev, h, 0.05, 0.05, i % 2 ? '#d8202c' : '#ffffff'); prev = h; });
}
function modelSantaFoxlen(c) {
  const red = '#d92430', trim = '#fbf7f0', belt = '#4a2a1a', gold = '#facc15', green = '#2f7d3a', sack = '#b98b52';
  const P = modelFoxlen({ ...c, santa: true, tunic: red, tunicL: red, hat: red });
  // papaq və ox qabı yerinə bayram geyimi
  P.head.add(lathe([[0.33, 2.2], [0.3, 2.36], [0.2, 2.5], [0.1, 2.55]]), red, { p: [0, 0, 0.02] })
    .tube([[0, 2.5, 0.02], [0.18, 2.68, -0.02], [0.42, 2.62, -0.04], [0.54, 2.38, -0.02]], [0.15, 0.12, 0.08, 0.035], red)
    .add(sph(0.095), trim, { p: [0.55, 2.32, -0.02] })
    .add(tor(0.33, 0.085), trim, { p: [0, 2.2, 0.02], r: [PI / 2 + 0.06, 0, 0] });
  P.torso.add(tor(0.31, 0.075), trim, { p: [0, 0.68, 0], r: [PI / 2, 0, 0] })
    .add(tor(0.19, 0.07), trim, { p: [0, 1.38, 0.02], r: [PI / 2 + 0.2, 0, 0] })
    .tube([[0, 1.34, 0.27], [0, 1.18, 0.33], [0, 0.98, 0.3]], [0.055, 0.06, 0.055], trim)
    .add(tor(0.265, 0.05), belt, { p: [0, 0.93, 0], r: [PI / 2, 0, 0], s: [1.03, 1, 1.6] })
    .add(rbox(0.17, 0.14, 0.05, 0.02), gold, { p: [0, 0.93, 0.335], kind: 'shiny' })
    .add(rbox(0.09, 0.07, 0.06, 0.008), belt, { p: [0, 0.93, 0.34] })
    .add(sph(0.32), sack, { p: [0.03, 1.12, -0.52], s: [1, 1.12, 0.9] })
    .add(tor(0.22, 0.035), '#8a6234', { p: [0.03, 1.4, -0.52], r: [PI / 2, 0, 0] });
  giftBox(P.torso, [-0.14, 1.52, -0.5], 0.18, '#2f9d4a');
  giftBox(P.torso, [0.14, 1.57, -0.56], 0.2, '#3a7bd5', '#ff5a5a');
  giftBox(P.torso, [0.05, 1.5, -0.38], 0.15, '#e25bb0');
  for (const [k, x] of [['legR', -1], ['legL', 1]]) {
    const hip = [x * 0.16, 0.76, 0], kn = [x * 0.31, 0.47, 0.07], an = [x * 0.37, 0.15, -0.02];
    P[k].bone(hip, kn, 0.155, 0.13, red).bone(kn, [x * 0.35, 0.3, 0.02], 0.135, 0.125, red)
      .band(kn, an, 0.52, 0.72, 0.145, 0.14, trim)
      .band(kn, an, 0.72, 0.98, 0.13, 0.11, belt);
  }
  const armR = P.armR = new Part([-0.3, 1.27, 0]);
  const eR = [-0.53, 1.04, 0.08], hR = [-0.5, 0.92, 0.36];
  armR.bone([-0.29, 1.27, 0], eR, 0.11, 0.095, red).bone(eR, hR, 0.09, 0.08, red)
    .band(eR, hR, 0.55, 0.85, 0.12, 0.12, trim)
    .ball(hR, 0.115, green).ball([-0.31, 1.3, 0], 0.14, red);
  candyCane(armR, [-0.62, 1.04, 0.22], [-0.32, 0.72, 0.72], [[-0.3, 0.63, 0.8], [-0.36, 0.56, 0.78], [-0.45, 0.58, 0.68]]);
  const armL = P.armL = new Part([0.3, 1.27, 0]);
  const eL = [0.55, 1.06, 0.1], hL = [0.54, 1.18, 0.42];
  armL.bone([0.29, 1.27, 0], eL, 0.11, 0.095, red).bone(eL, hL, 0.09, 0.08, red)
    .band(eL, hL, 0.5, 0.8, 0.12, 0.12, trim)
    .ball(hL, 0.115, green).ball([0.31, 1.3, 0], 0.14, red);
  giftBox(armL, [0.55, 1.4, 0.46], 0.27, '#e02b36', '#ffd23f');
  return P;
}

/* ---------- cədvələ əlavə ---------- */
CHARS.corn = {
  menuRy: 0.15, name: 'CORN', rarity: 'EFSANEVİ', type: 'ATICI', build: modelCorn, anim: 'throw', swing: [0.25, 0.1],
  hp: 3600, speed: 4.9, range: 9, reload: 1.45, superNeed: 4200, lob: { radius: 1.9, time: 0.65 },
  hyper: { dur: 5.5, dmg: 1.45, taken: 1, speed: 1.15, radius: 1.35 },
  desc: 'Qarğıdalını qövslə atır, divarın üstündən keçir.', sup: 'Popkorn Yağışı: 6 partlayış və geri itələmə.',
  gadgetText: 'Qarğıdalı Tarlası: komandaya saniyədə 450 can (5 san).',
  pal: {}, head: 2.1, how: 'Bazarda pulsuz', poster: 'p_corn'
};
CHARS.krox = {
  menuRy: 0.3, name: 'KROX', rarity: 'NADİR', type: 'TANK', build: modelKrox, anim: 'smash', swing: [0.35, 0.35],
  hp: 10000, speed: 5.0, range: 3.3, reload: 1.2, superNeed: 6500, arc: PI / 3,
  hyper: { dur: 5, dmg: 1.3, taken: 0.8, speed: 1.25, radius: 1 },
  desc: 'Ağır buz qırmancı: güclü zərbə və yavaşlatma.', sup: 'Buzlu Sürüşmə: irəli atılır, divarları qırır.',
  gadgetText: 'Şaxtalı Quyruq: 360° zərbə və buz zonası.',
  pal: {}, head: 2.05, how: 'Bazarda 299 Zümrüd', poster: 'p_krox', quote: 'Buz qırılacaq!'
};
ORDER.push('corn', 'krox');
const SANTA = {
  name: 'Santa Foxlen', char: 'foxlen', price: 79, poster: 'p_santa',
  lines: { pick: 'Hədiyyələr hazırdır! Ho ho!', super: 'Sürpriz qutu!', win: 'Ən yaxşı bayram qələbəsi!', loss: 'Qar fırtınasında itdik' }
};
/* variant: false (adi), true (əsas kostyum), 'santa' */
CHARS.foxlen.santa = modelSantaFoxlen;

/* =====================================================================
   KUPA, RANK, KUPA YOLU, SANDIQ EHTİMALLARI VƏ SƏSLƏR
   ===================================================================== */
const START_CHAR = 'addi';
/* Savaş Vakti: 1-ci yerdən 10-cu yerə qədər kupa */
const SHOWDOWN_CUPS = [8, 6, 4, 3, 2, 1, 0, -1, -2, -4];
const ORDINAL = ['1-ci', '2-ci', '3-cü', '4-cü', '5-ci', '6-cı', '7-ci', '8-ci', '9-cu', '10-cu'];
const trophyDelta = (mode, result, rank) => mode === 'showdown' ? SHOWDOWN_CUPS[rank - 1] : result === 'win' ? 8 : result === 'loss' ? -2 : 0;
/* hər karakterin öz rankı (1–30): [lazım olan kupa, mükafat növü, miqdar] */
const RANKS = [
  [20, 'gold', 10], [40, 'gold', 10], [60, 'gold', 15], [100, 'gold', 15], [140, 'power', 50], [180, 'gold', 20],
  [220, 'gold', 20], [260, 'gold', 25], [300, 'gold', 25], [340, 'power', 100], [380, 'gold', 30], [420, 'gold', 30],
  [460, 'gold', 35], [500, 'gold', 35], [540, 'power', 150], [580, 'gold', 40], [620, 'gold', 40], [660, 'gold', 50],
  [700, 'gems', 5], [750, 'power', 200], [800, 'gold', 60], [850, 'gold', 70], [900, 'gold', 80], [950, 'gems', 10],
  [1000, 'power', 400], [1050, 'gold', 100], [1100, 'gold', 120], [1150, 'gold', 150], [1200, 'gems', 20], [1250, 'power', 500]
];
const RANK_TIERS = [['bronze', 'Bronz'], ['silver', 'Gümüş'], ['gold', 'Altın'], ['crystal', 'Kristal'], ['myth', 'Əfsanə']];
const rankOf = cups => { let n = 0; while (n < RANKS.length && cups >= RANKS[n][0]) n++; return n; };
const rankTier = rank => RANK_TIERS[Math.max(0, Math.ceil(rank / 6) - 1)];

const ROAD_MAX = 10000;
const chestR = (k, n = 1) => ({ chest: k, n });
const ROAD = [
  [10, chestR('savas')], [25, chestR('tas')], [50, { char: 'moki' }], [75, chestR('tas')], [80, chestR('savas')],
  [100, { char: 'loni' }], [125, { gold: 1000 }], [150, chestR('savas')], [200, chestR('tas')], [250, { gold: 100 }],
  [300, chestR('savas')], [350, { char: 'cov' }], [375, chestR('tas')], [400, chestR('savas')], [450, { gold: 500 }],
  [500, chestR('savas')], [675, chestR('savas')], [750, { char: 'foxlen' }], [875, { gems: 50 }],
  [900, { gold: 100, gems: 70 }], [1000, { char: 'durdo' }],
  [1100, chestR('savas')], [1200, { gems: 30 }], [1350, chestR('tas')], [1400, chestR('savas')], [1550, { gold: 500 }],
  [1600, { chest: 'savas', n: 1, gold: 500 }], [1750, { gems: 25 }], [1800, { gold: 1000 }], [1950, { gems: 100 }], [2150, { gold: 500 }],
  [2500, chestR('savas')], [2750, chestR('tas')], [3000, { gold: 1000 }], [3250, chestR('ultra')], [4000, { gold: 5000 }],
  [4500, chestR('savas', 3)], [4750, chestR('ultra')], [5000, chestR('ultra', 3)],
  [5075, chestR('savas')], [5100, { gems: 100 }], [5200, { chest: 'ultra', n: 1, gold: 100000 }], [5375, { gems: 1000 }],
  [5400, chestR('ultra', 3)], [5450, chestR('savas')], [5475, chestR('tas')], [5500, { gold: 1000 }], [5575, chestR('tas')],
  [5600, chestR('savas')], [5700, { char: 'bill' }], [5850, chestR('savas')], [5900, { icon: true }], [6000, { gold: 10000 }],
  [6300, { rnd: 'gems' }], [6500, chestR('ultra')], [6700, chestR('savas')], [7000, { gold: 1000 }], [7500, chestR('ultra')],
  [7800, { gold: 100 }], [8000, chestR('savas', 3)], [8500, { rnd: 'goldchest' }], [8750, chestR('ultra')], [8900, { gold: 1000 }],
  [9000, { char: 'geao' }], [9500, { rnd: 'chest' }], [10000, { char: 'scrap' }]
];

/* ---------- səviyyə qaydaları və hiperşarjlar ---------- */
const GADGET_LEVEL = 6, HYPER_LEVEL = 11;
/* dmg: zərər, speed: sürət, taken: alınan zərər (qalxan), range: məsafə, reload: dolma vaxtı, radius: partlayış sahəsi */
const HYPERS = {
  loni: { name: 'Buz Tufanı', dmg: 1.35, speed: 1.2, dur: 5 },
  moki: { name: 'Sürət Zərbəsi', dmg: 1.3, speed: 1.3, dur: 5 },
  durdo: { name: 'Vulkanik Zireh', dmg: 1.4, taken: 0.7, dur: 5.5 },
  addi: { name: 'Dəqiq Nişan', dmg: 1.35, range: 1.25, dur: 5 },
  cov: { name: 'Overdrive', dmg: 1.32, reload: 0.7, dur: 5 },
  foxlen: { name: 'Kölgə Sürüsü', dmg: 1.35, speed: 1.25, dur: 5 },
  corn: { name: 'Bənövşəyi Qarğıdalılar', dmg: 1.45, radius: 1.35, dur: 5.5 },
  krox: { name: 'Aysberq Hücumu', dmg: 1.3, taken: 0.8, dur: 5 }
};
for (const id of ORDER) CHARS[id].hyper = HYPERS[id];
CHARS.durdo.sup = 'Hədəfin üstünə tullanır və yerdə 5 saniyəlik alov qoyur.';
const unlockAt = id => (ROAD.find(([, r]) => r.char === id) || [0])[0];

const CHEST_NAMES = { savas: 'Savaş Sandığı', tas: 'Taş Sandığı', ultra: 'Ultra Sandıq' };
const rollInt = (a, b) => Math.floor(Math.random() * (b - a + 1)) + a;
const CHEST_LOOT = {
  savas: () => {
    const r = Math.random() * 100;
    if (r < 60) return { type: 'gold', amount: rollInt(40, 100) };
    if (r < 92) return { type: 'power', amount: rollInt(10, 30) };
    return { type: 'gems', amount: 2 };
  },
  tas: () => {
    const r = Math.random() * 100;
    if (r < 55) return { type: 'gold', amount: rollInt(80, 180) };
    if (r < 90) return { type: 'power', amount: rollInt(20, 50) };
    return { type: 'gems', amount: 3 };
  },
  ultra: () => {
    const r = Math.random() * 100;
    // karakter yalnız Ultra Sandıqdan və aşağı ehtimalla (pity ilə 8% → 12.8%)
    const chance = ultraCharChance() * 100;
    if (r < chance) return { type: 'character', amount: 1 };
    const rest = (r - chance) / (100 - chance) * 100;
    if (rest < 0.1) return { type: 'pass', amount: 1 };
    if (rest < 19.4) return { type: 'gems', amount: 10 };
    return { type: 'gold', amount: 1000 };
  }
};

/* Ultra Sandıqda karakter şansı */
const ULTRA_CHAR_BASE = 0.08, PITY_STEP = 0.03, PITY_MAX = 0.60;
const ultraCharChance = () => ULTRA_CHAR_BASE * (1 + Math.min((save.ultraPity || 0) * PITY_STEP, PITY_MAX));
/* karakter çıxanda hansı nadirlik: az tapılanın çəkisi azdır (Əfsanəvi ×1.5) */
const RARITY_WEIGHT = { 'NADİR': 0.30, 'ENDER': 0.22, 'EFSANEVİ': 0.11 * 1.5 };
/* bağlı karakterlər arasında hər birinin payı: çəki karakterin öz nadirliyinə görədir */
function charOdds() {
  const locked = ORDER.filter(id => !isUnlocked(id) && !CHARS[id].passOnly); // Ronin yalnız Roki Pass-dan
  const total = locked.reduce((a, id) => a + RARITY_WEIGHT[CHARS[id].rarity], 0);
  return locked.map(id => [id, RARITY_WEIGHT[CHARS[id].rarity] / total]);
}

const VOICE_LINES = {
  corn: { lang: 'en-US', pitch: 1.1, rate: 1.1, lines: ['Pop pop!', 'Harvest time!', 'Butter luck next time!'] },
  krox: { lang: 'tr-TR', pitch: 0.55, rate: 0.9, lines: ['Buz qırılacaq!', 'Donacaqsan!', 'Soyuq gəlir!'] },
  loni: { lang: 'en-US', pitch: 1.45, rate: 1.15, lines: ['Hop in!', 'Carrot lock!', 'Too fast!'] },
  moki: { lang: 'en-US', pitch: 1.25, rate: 1.1, lines: ['Banana blast!', 'Reloading!', 'Monkey business!'] },
  durdo: { lang: 'en-US', pitch: 0.65, rate: 0.92, lines: ['Armor up!', 'Smash time!', 'Unstoppable!'] },
  foxlen: { lang: 'en-US', pitch: 1.15, rate: 1.08, lines: ['Bullseye!', 'Eyes on target!', 'Gotcha!'] },
  cov: { lang: 'en-US', pitch: 0.85, rate: 1.05, lines: ['Hi-yah!', 'Black belt!', 'Strike!'] },
  addi: { lang: 'ar-SA', pitch: 1.2, rate: 1.32, lines: ['يلا بسرعة!', 'هيا نمشي!', 'انطلق!'] }
};
function playCharacterVoice(id, eventType = 'random') {
  if (!('speechSynthesis' in window)) return;
  const cfg = VOICE_LINES[id];
  if (!cfg) return;
  try {
    speechSynthesis.cancel();
    const text = eventType === 'move' && id === 'addi' ? cfg.lines[0] : cfg.lines[Math.floor(Math.random() * cfg.lines.length)];
    const u = new SpeechSynthesisUtterance(text);
    u.lang = cfg.lang; u.pitch = cfg.pitch; u.rate = cfg.rate;
    const v = speechSynthesis.getVoices().find(v => v.lang.toLowerCase().startsWith(cfg.lang.slice(0, 2)));
    if (v) u.voice = v;
    speechSynthesis.speak(u);
  } catch (e) { /* səs mühərriki yoxdur */ }
}

/* =====================================================================
   2. ARENA VƏ MENYU SƏHNƏSİ
   ===================================================================== */
const TILE = 1.5, COLS = 29, ROWS = 19, HW = COLS * TILE / 2, HH = ROWS * TILE / 2;
/* Xəritənin sol yarısı. Sağ yarı nöqtə simmetriyası ilə qurulur (ədalətli).
   W = daş divar, C = taxta qutu, B = kol, A = su */
const MAP_HALF = [
  '.....BBB.......',
  '...........CC..',
  '..W..BB....C...',
  '..W..BB...AAA..',
  '..W.......AAA..',
  '......CC.......',
  'BBB...C...BB...',
  'BB.....W..B....',
  '....W..W.......',
  '....W..........',
  '....W..W.......',
  'BB.....W..B....',
  'BBB...C...BB...',
  '......CC.......',
  '..W.......AAA..',
  '..W..BB...AAA..',
  '..W..BB....C...',
  '...........CC..',
  '.....BBB.......'
];
const buildGrid = () => Array.from({ length: ROWS }, (_, r) =>
  Array.from({ length: COLS }, (_, c) => c < 15 ? MAP_HALF[r][c] : MAP_HALF[ROWS - 1 - r][COLS - 1 - c]));
const cellX = c => (c - 14) * TILE, cellZ = r => (r - 9) * TILE;
const toCol = x => Math.round(x / TILE) + 14, toRow = z => Math.round(z / TILE) + 9;

let _seed = 11;
const srand = () => (_seed = (_seed * 16807) % 2147483647) / 2147483647;

function staticGroup(mats, fill, outline = 0) {
  const part = new Part();
  fill(part);
  return buildPart(part, mats, outline);
}
/* bir şablonu həndəsəni paylaşaraq çoxaldır */
function instance(tpl, x, z) {
  const g = new THREE.Group();
  for (const m of tpl.children) {
    const n = new THREE.Mesh(m.geometry, m.material);
    n.castShadow = m.castShadow;
    g.add(n);
  }
  g.position.set(x, 0, z);
  return g;
}

function addLights(scene, shadows) {
  scene.add(new THREE.HemisphereLight('#fff6e6', '#a8846a', 1.75));
  const sun = new THREE.DirectionalLight('#fff0d2', 2.05);
  sun.position.set(-9, 18, 11);
  if (shadows) {
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    const c = sun.shadow.camera;
    Object.assign(c, { left: -28, right: 28, top: 22, bottom: -22, near: 1, far: 60 });
    if (c.updateProjectionMatrix) c.updateProjectionMatrix();
    sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.03;
  }
  scene.add(sun);
}

function groundTexture(grid) {
  const S = 56, cv = document.createElement('canvas');
  cv.width = COLS * S; cv.height = ROWS * S;
  const x = cv.getContext('2d');
  x.fillStyle = '#e8bb76'; x.fillRect(0, 0, cv.width, cv.height);
  for (let i = 0; i < 2600; i++) {
    x.fillStyle = srand() > 0.5 ? 'rgba(255,232,185,.35)' : 'rgba(170,112,56,.16)';
    x.beginPath(); x.ellipse(srand() * cv.width, srand() * cv.height, 2 + srand() * 7, 1 + srand() * 4, 0, 0, 7); x.fill();
  }
  const stone = (px, py, w, h) => {
    x.fillStyle = 'rgba(150,100,55,.28)'; x.beginPath(); x.roundRect(px, py + 3, w, h, 9); x.fill();
    x.fillStyle = '#e2bf86'; x.beginPath(); x.roundRect(px, py, w, h, 9); x.fill();
  };
  for (let i = 0; i < 46; i++) {
    const px = srand() * (cv.width - 100), py = srand() * (cv.height - 100);
    stone(px, py, 34 + srand() * 14, 30 + srand() * 10);
    if (srand() > 0.4) stone(px + 52, py + 4, 36, 30);
  }
  // mərkəzi dairəvi meydança
  const cx = 14.5 * S, cy = 9.5 * S;
  for (const [ri, ro, n, col] of [[0, 62, 1, '#d9b47c'], [66, 118, 16, '#dcb981'], [122, 180, 24, '#d5ae75']]) {
    for (let i = 0; i < n; i++) {
      const a = i / n * PI * 2, b = (i + 1) / n * PI * 2 - (n > 1 ? 0.035 : 0);
      x.fillStyle = col; x.beginPath(); x.arc(cx, cy, ro, a, b); x.arc(cx, cy, ri, b, a, true); x.closePath(); x.fill();
      x.strokeStyle = 'rgba(132,84,44,.45)'; x.lineWidth = 3; x.stroke();
    }
  }
  // su hovuzları
  const water = [];
  grid.forEach((row, r) => row.forEach((t, c) => { if (t === 'A') water.push([c * S, r * S]); }));
  const layer = (grow, col) => { x.fillStyle = col; for (const [px, py] of water) { x.beginPath(); x.roundRect(px - grow, py - grow, S + grow * 2, S + grow * 2, 14 + grow); x.fill(); } };
  layer(11, '#b98a52'); layer(6, '#f1d9a8'); layer(0, '#2aa6dd'); layer(-9, '#43bdea');
  x.strokeStyle = 'rgba(255,255,255,.65)'; x.lineWidth = 4; x.lineCap = 'round';
  for (const [px, py] of water) { x.beginPath(); x.moveTo(px + 10 + srand() * 10, py + 14 + srand() * 28); x.lineTo(px + 32 + srand() * 14, py + 14 + srand() * 28); x.stroke(); }
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function buildArena(mode, flip) {
  if (mode === 'ko') return buildIceArena();
  if (sportModes(mode)) return buildSportArena(mode, flip);
  if (mode === 'gems') return buildShipArena();
  _seed = 11;
  const scene = new THREE.Scene(), grid = buildGrid(), mats = makeMaterials();
  addLights(scene, true);

  const outer = new THREE.Mesh(new THREE.PlaneGeometry(140, 110), new THREE.MeshToonMaterial({ color: '#c99455', gradientMap: toonRamp() }));
  outer.rotation.x = -PI / 2; outer.position.y = -0.04; scene.add(outer);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(COLS * TILE, ROWS * TILE),
    new THREE.MeshToonMaterial({ map: groundTexture(grid), gradientMap: toonRamp() }));
  ground.rotation.x = -PI / 2; ground.receiveShadow = true; scene.add(ground);

  // divar və qutu şablonları
  const walls = [0, 1].map(v => staticGroup(mats, p => {
    p.add(rbox(1.46, 1.05, 1.46, 0.12), v ? '#c9924f' : '#d29d58', { p: [0, 0.52, 0] })
      .add(rbox(1.5, 0.3, 1.5, 0.1), v ? '#e6bd78' : '#efc984', { p: [0, 1.17, 0] })
      .add(rbox(0.04, 0.55, 0.05, 0.01), '#9a6a39', { p: [v ? -0.3 : 0.25, 0.4, 0.73], line: false })
      .add(rbox(0.26, 0.26, 0.06, 0.03), v ? '#2f9fb0' : '#d9582f', { p: [v ? 0.25 : -0.28, 0.6, 0.73], r: [0, 0, PI / 4], line: false });
  }, 0.035));
  const crate = staticGroup(mats, p => {
    p.add(rbox(1.22, 1.1, 1.22, 0.07), '#b87936', { p: [0, 0.56, 0] });
    for (const y of [0.09, 1.04]) for (const s of [-1, 1]) {
      p.add(rbox(1.32, 0.17, 0.17, 0.04), '#86501f', { p: [0, y, s * 0.57] });
      p.add(rbox(0.17, 0.17, 1.32, 0.04), '#86501f', { p: [s * 0.57, y, 0] });
    }
    for (const s of [-1, 1]) {
      p.add(rbox(0.15, 1.3, 0.09, 0.03), '#996029', { p: [0, 0.56, s * 0.62], r: [0, 0, 0.82] });
      p.add(rbox(0.9, 0.09, 0.15, 0.03), '#996029', { p: [0, 1.13, s * 0.25], line: false });
    }
  }, 0.035);

  // kollar (hündür ot)
  const bushMat = new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: toonRamp() });
  const bushFade = new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: toonRamp(), transparent: true, opacity: 0.45, depthWrite: false });
  const bushGeo = [0, 1, 2].map(() => {
    const items = [];
    for (let i = 0; i < 26; i++) {
      const col = i % 3, row = Math.floor(i / 3);
      const x = ((i % 5) - 2) * 0.3 + (srand() - 0.5) * 0.18, z = (Math.floor(i / 5) - 2) * 0.28 + (srand() - 0.5) * 0.18;
      const h = 0.75 + srand() * 0.5;
      const g = cone(0.17, h, 4);
      g.rotateZ((srand() - 0.5) * 0.35); g.rotateX((srand() - 0.5) * 0.35); g.translate(x, h / 2 - 0.04, z);
      items.push({ g, c: new THREE.Color(['#5cab2b', '#76c339', '#4c9424'][(col + row) % 3]) });
    }
    return mergeGeo(items);
  });

  const walls3d = new Map(), bushes = new Map();
  grid.forEach((row, r) => row.forEach((t, c) => {
    const x = cellX(c), z = cellZ(r), key = r * COLS + c;
    if (t === 'W') { const m = instance(walls[(r + c) % 2], x, z); walls3d.set(key, m); scene.add(m); }
    if (t === 'C') { const m = instance(crate, x, z); walls3d.set(key, m); scene.add(m); }
    if (t === 'B') {
      const m = new THREE.Mesh(bushGeo[(r * 7 + c) % 3], bushMat);
      m.position.set(x, 0, z); bushes.set(key, m); scene.add(m);
    }
  }));

  // ətraf divarları, sütunlar, kaktus və palmalar
  scene.add(staticGroup(mats, p => {
    const block = (x, z, w, h, d, col) => {
      p.add(rbox(w, h, d, 0.14), col, { p: [x, h / 2, z] });
      p.add(rbox(w + 0.08, 0.2, d + 0.08, 0.08), '#eac385', { p: [x, h + 0.08, z] });
    };
    for (let x = -HW + 1; x < HW; x += 2.02) {
      block(x, -HH - 0.8, 1.96, 1.5 + (srand() > 0.6 ? 0.45 : 0), 1.4, srand() > 0.5 ? '#c48c4c' : '#cd9754');
      block(x, HH + 0.7, 1.96, 0.55, 1.1, '#c48c4c');
    }
    for (let z = -HH + 0.9; z < HH; z += 2.02) for (const s of [-1, 1])
      block(s * (HW + 0.75), z, 1.35, 1.1 + (srand() > 0.65 ? 0.5 : 0), 1.96, srand() > 0.5 ? '#c48c4c' : '#cd9754');
    for (const s of [-1, 1]) for (const z of [-HH - 0.8, -6, 6]) {
      const x = s * (HW + 0.8);
      p.add(cyl(0.55, 0.68, 3.1, 14), '#e3bb7c', { p: [x, 1.55, z] })
        .add(rbox(1.55, 0.36, 1.55, 0.1), '#f1d095', { p: [x, 3.2, z] })
        .add(tor(0.62, 0.1), '#2f9fb0', { p: [x, 2.45, z], r: [PI / 2, 0, 0] })
        .add(tor(0.66, 0.1), '#d9582f', { p: [x, 0.7, z], r: [PI / 2, 0, 0] });
    }
    const cactus = (x, z, s) => {
      const g = '#4f9e3c';
      p.bone([x, 0, z], [x, 1.9 * s, z], 0.32 * s, 0.28 * s, g)
        .bone([x, 0.9 * s, z], [x - 0.6 * s, 0.95 * s, z], 0.17 * s, 0.17 * s, g)
        .bone([x - 0.6 * s, 0.95 * s, z], [x - 0.6 * s, 1.55 * s, z], 0.17 * s, 0.15 * s, g)
        .bone([x, 0.65 * s, z], [x + 0.55 * s, 0.7 * s, z], 0.16 * s, 0.16 * s, g)
        .bone([x + 0.55 * s, 0.7 * s, z], [x + 0.55 * s, 1.2 * s, z], 0.16 * s, 0.14 * s, g)
        .ball([x, 2.18 * s, z], 0.13 * s, '#ff6fa5');
    };
    cactus(-HW - 2.6, -10, 1.1); cactus(HW + 2.7, 2, 1.25); cactus(-HW - 2.5, 9, 0.9); cactus(HW + 2.5, -9, 1);
    for (const [x, z] of [[-HW - 3.4, -2], [HW + 3.6, -5], [HW + 3.2, 10], [-10, -HH - 3], [11, -HH - 3.2]]) {
      p.tube([[x, 0, z], [x + 0.3, 1.5, z], [x + 0.45, 3.2, z]], [0.3, 0.22, 0.16], '#9b6a37');
      for (let i = 0; i < 7; i++) {
        const a = i / 7 * PI * 2;
        p.tube([[x + 0.45, 3.2, z], [x + 0.45 + Math.cos(a) * 1.1, 3.6, z + Math.sin(a) * 1.1], [x + 0.45 + Math.cos(a) * 2, 2.8, z + Math.sin(a) * 2]],
          [0.08, 0.45, 0.02], i % 2 ? '#3f9b37' : '#57b23f', { flat: 0.12, up: [-Math.sin(a), 0, Math.cos(a)], line: false });
      }
    }
    for (const [c, r] of [[0, 8], [28, 10], [9, 0], [19, 18]]) {
      p.add(cyl(0.34, 0.3, 0.8, 14), '#a2652d', { p: [cellX(c) - 0.3, 0.4, cellZ(r)] })
        .add(tor(0.345, 0.045), '#57402f', { p: [cellX(c) - 0.3, 0.6, cellZ(r)], r: [PI / 2, 0, 0] })
        .add(tor(0.33, 0.045), '#57402f', { p: [cellX(c) - 0.3, 0.2, cellZ(r)], r: [PI / 2, 0, 0] });
    }
  }, 0.04));

  // mərkəz: brilyant quyusu (Çalalım) və ya daş gerb (Savaş Vakti)
  scene.add(staticGroup(mats, p => {
    {
      p.add(tor(1.05, 0.12), '#b98a50', { p: [0, 0.03, 0], r: [PI / 2, 0, 0], s: [1, 1, 0.4] })
        .add(sph(0.42), '#efe7d4', { p: [0, 0.14, -0.08], s: [1, 0.55, 1] })
        .add(rbox(0.42, 0.14, 0.3, 0.05), '#efe7d4', { p: [0, 0.08, 0.36] })
        .ball([-0.15, 0.33, 0.04], 0.1, '#3a2a20').ball([0.15, 0.33, 0.04], 0.1, '#3a2a20');
    }
  }, 0.03));

  return { scene, grid, walls3d, bushes, bushMat, bushFade, mats };
}


/* =====================================================================
   KORSAN GƏMİSİ: Brilyant Tutma arenası və 3D lobbi göyərtəsi
   ===================================================================== */
/* Xəritənin sol-üst dörddəbiri (sətir 0–9, sütun 0–14); qalanı güzgü kimi qurulur.
   W = tir / çəllək, C = taxta qutu, B = yosun kolu, A = dəniz */
const SHIP_QUARTER = [
  'AAAAAA....W....',
  'AAAA...........',
  'AA.............',
  'A....CC......BB',
  'A....CC..CCB.WW',
  '..W......CBB...',
  '..W......BBB...',
  '.....B.........',
  '.....BW..W.....',
  '.....BW..W.....'
];
function shipGrid() {
  const row = r => { const half = SHIP_QUARTER[r <= 9 ? r : ROWS - 1 - r]; return [...half, ...[...half.slice(0, 14)].reverse()]; };
  return Array.from({ length: ROWS }, (_, r) => row(r));
}

/* taxta döşəmə teksturası */
function plankCanvas(w, h, plank) {
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  const x = cv.getContext('2d');
  for (let y = 0, i = 0; y < h; y += plank, i++) {
    for (let px = -((i * 97) % 220); px < w; px += 220) {
      x.fillStyle = ['#b9814a', '#c08a52', '#b27a44', '#c79259'][Math.floor(srand() * 4)];
      x.fillRect(px, y, 220, plank);
      x.fillStyle = 'rgba(70,38,16,.55)'; x.fillRect(px, y, 3, plank);
      x.fillStyle = 'rgba(60,34,14,.4)'; x.fillRect(px + 12, y + plank / 2 - 2, 4, 4); x.fillRect(px + 202, y + plank / 2 - 2, 4, 4);
    }
    x.fillStyle = 'rgba(70,38,16,.5)'; x.fillRect(0, y, w, 3);
  }
  return [cv, x];
}
function canvasTex(cv) {
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}
function shipGround(grid) {
  const S = 56, W = COLS * S, H = ROWS * S;
  const [cv, x] = plankCanvas(W, H, 28);
  // dəniz (gəmidən kənar xanalar)
  grid.forEach((row, r) => row.forEach((t, c) => {
    if (t !== 'A') return;
    x.fillStyle = '#1c8fa6'; x.fillRect(c * S, r * S, S, S);
    x.fillStyle = 'rgba(220,250,255,.55)'; x.fillRect(c * S + 8 + srand() * 20, r * S + 10 + srand() * 34, 10 + srand() * 20, 4);
  }));
  // gəminin bortu: dənizlə göyərtənin sərhədi
  const deck = (c, r) => r >= 0 && r < ROWS && c >= 0 && c < COLS && grid[r][c] !== 'A';
  grid.forEach((row, r) => row.forEach((t, c) => {
    if (t === 'A') return;
    for (const [dc, dr, ex, ey, ew, eh] of [[-1, 0, 0, 0, 12, S], [1, 0, S - 12, 0, 12, S], [0, -1, 0, 0, S, 12], [0, 1, 0, S - 12, S, 12]]) {
      if (deck(c + dc, r + dr)) continue;
      x.fillStyle = '#5c3218'; x.fillRect(c * S + ex, r * S + ey, ew, eh);
    }
  }));
  const ring = (c, r, rad) => {
    x.lineWidth = 12; x.strokeStyle = '#6d6a66'; x.beginPath(); x.arc((c + 0.5) * S, (r + 0.5) * S, rad * S, 0, PI * 2); x.stroke();
    x.lineWidth = 4; x.strokeStyle = '#c9c5bd'; x.beginPath(); x.arc((c + 0.5) * S, (r + 0.5) * S, rad * S, 0, PI * 2); x.stroke();
  };
  ring(14, 9, 2.6); ring(3, 9, 2.1); ring(25, 9, 2.1);
  // barmaqlıqlar (keçilə bilən dekor)
  for (const [c, r] of [[7, 8.5], [20, 8.5], [16, 0.7], [16, 16.3]]) {
    const px = c * S + 4, py = r * S + 4, side = S * 1.7;
    x.fillStyle = '#4a3322'; x.fillRect(px, py, side, side);
    x.fillStyle = '#1e140c';
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) x.fillRect(px + 8 + i * 22, py + 8 + j * 22, 14, 14);
  }
  return canvasTex(cv);
}

function barrel(p, x, z, s = 1, y = 0) {
  p.add(lathe([[0.42, 0], [0.55, 0.3], [0.56, 0.55], [0.44, 1.02], [0.01, 1.04]]), '#9a6030', { p: [x, y, z], s: [s, s, s] })
    .add(tor(0.52 * s, 0.05 * s), '#3f3a36', { p: [x, y + 0.22 * s, z], r: [PI / 2, 0, 0] })
    .add(tor(0.52 * s, 0.05 * s), '#3f3a36', { p: [x, y + 0.75 * s, z], r: [PI / 2, 0, 0] })
    .add(cyl(0.4 * s, 0.4 * s, 0.05, 14), '#c38b4d', { p: [x, y + 1.05 * s, z], line: false });
}
function cannon(p, x, z, dir) { // dir: lülənin baxdığı tərəf (z oxu)
  p.add(rbox(0.95, 0.35, 1.1, 0.08), '#6e4022', { p: [x, 0.3, z] })
    .bone([x, 0.7, z - dir * 0.4], [x, 0.8, z + dir * 1.15], 0.34, 0.24, '#b98a36', { kind: 'shiny' })
    .add(tor(0.25, 0.07), '#8a6426', { p: [x, 0.8, z + dir * 1.15] })
    .ball([x, 0.7, z - dir * 0.48], 0.2, '#8a6426');
  for (const s of [-1, 1]) p.add(cyl(0.28, 0.28, 0.16, 12), '#3f2a18', { p: [x + s * 0.55, 0.28, z], r: [0, 0, PI / 2] });
}

function buildShipArena() {
  _seed = 23;
  const scene = new THREE.Scene(), grid = shipGrid(), mats = makeMaterials();
  addLights(scene, true);
  const sea = new THREE.Mesh(new THREE.PlaneGeometry(160, 130), new THREE.MeshToonMaterial({ color: '#1c8fa6', gradientMap: toonRamp() }));
  sea.rotation.x = -PI / 2; sea.position.y = -0.06; scene.add(sea);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(COLS * TILE, ROWS * TILE), new THREE.MeshToonMaterial({ map: shipGround(grid), gradientMap: toonRamp() }));
  ground.rotation.x = -PI / 2; ground.receiveShadow = true; scene.add(ground);

  const barrelTpl = staticGroup(mats, p => barrel(p, 0, 0, 1.15), 0.035);
  const beam = horizontal => staticGroup(mats, p => {
    const [w, d] = horizontal ? [1.52, 0.72] : [0.72, 1.52];
    p.add(rbox(w, 0.62, d, 0.14), '#8a5226', { p: [0, 0.36, 0] })
      .add(rbox(w * (horizontal ? 1 : 1.12), 0.18, d * (horizontal ? 1.12 : 1), 0.07), '#b0743a', { p: [0, 0.74, 0] });
  }, 0.035);
  const beamH = beam(true), beamV = beam(false);
  const crate = staticGroup(mats, p => {
    p.add(rbox(1.3, 1.12, 1.3, 0.07), '#d09440', { p: [0, 0.57, 0] });
    for (const s of [-1, 1]) {
      p.add(rbox(1.4, 0.16, 0.18, 0.04), '#94591f', { p: [0, 1.1, s * 0.6] })
        .add(rbox(0.18, 0.16, 1.4, 0.04), '#94591f', { p: [s * 0.6, 1.1, 0] })
        .add(rbox(0.16, 1.5, 0.08, 0.03), '#a86a28', { p: [0, 0.57, s * 0.66], r: [0, 0, 0.8] });
    }
    p.add(rbox(1.15, 0.08, 0.16, 0.03), '#a86a28', { p: [0, 1.15, 0], r: [0, PI / 4, 0], line: false });
  }, 0.035);
  // dəniz yosunu: hündür, ensiz yarpaqlar
  const bushMat = new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: toonRamp() });
  const bushFade = new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: toonRamp(), transparent: true, opacity: 0.45, depthWrite: false });
  const bushGeo = [0, 1, 2].map(() => mergeGeo(Array.from({ length: 34 }, (_, i) => {
    const h = 0.65 + srand() * 0.6, g = cone(0.11, h, 4);
    g.rotateZ((srand() - 0.5) * 0.6); g.rotateX((srand() - 0.5) * 0.6);
    g.translate(((i % 6) - 2.5) * 0.25 + (srand() - 0.5) * 0.14, h / 2 - 0.06, (Math.floor(i / 6) - 2.5) * 0.25 + (srand() - 0.5) * 0.14);
    return { g, c: new THREE.Color(['#3f8f35', '#5fae3c', '#2f7a40'][i % 3]) };
  })));

  const walls3d = new Map(), bushes = new Map(), wall = (c, r) => grid[r]?.[c] === 'W';
  grid.forEach((row, r) => row.forEach((t, c) => {
    const x = cellX(c), z = cellZ(r), key = r * COLS + c;
    let m = null;
    if (t === 'W') m = instance(wall(c - 1, r) || wall(c + 1, r) ? beamH : wall(c, r - 1) || wall(c, r + 1) ? beamV : barrelTpl, x, z);
    if (t === 'C') m = instance(crate, x, z);
    if (m) { walls3d.set(key, m); scene.add(m); }
    if (t === 'B') { const b = new THREE.Mesh(bushGeo[(r * 7 + c) % 3], bushMat); b.position.set(x, 0, z); bushes.set(key, b); scene.add(b); }
  }));

  // bortlar, dor ağacları, toplar, çəlləklər
  scene.add(staticGroup(mats, p => {
    const deck = (c, r) => r >= 0 && r < ROWS && c >= 0 && c < COLS && grid[r][c] !== 'A';
    grid.forEach((row, r) => row.forEach((t, c) => {
      if (t === 'A') return;
      for (const [dc, dr] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
        if (deck(c + dc, r + dr)) continue;
        const h = dr === 1 ? 0.3 : 0.75, x = cellX(c) + dc * (TILE / 2 + 0.2), z = cellZ(r) + dr * (TILE / 2 + 0.2);
        p.add(rbox(dc ? 0.4 : TILE + 0.1, h, dc ? TILE + 0.1 : 0.4, 0.1), '#7a4522', { p: [x, h / 2, z] })
          .add(rbox(dc ? 0.52 : TILE + 0.14, 0.14, dc ? TILE + 0.14 : 0.52, 0.06), '#c08a4c', { p: [x, h + 0.05, z], line: false });
      }
    }));
    const mast = (x, z) => {
      p.add(cyl(0.75, 0.85, 0.5, 16), '#6a6560', { p: [x, 0.25, z] })
        .add(cyl(0.38, 0.5, 4.6, 14), '#a8682f', { p: [x, 2.5, z] })
        .add(tor(0.46, 0.08), '#e0b04a', { p: [x, 1.4, z], r: [PI / 2, 0, 0], kind: 'shiny' });
    };
    mast(0, -HH - 0.9); mast(-HW - 0.9, 0); mast(HW + 0.9, 0);
    for (const x of [-6.5, 6.5]) { cannon(p, x, -HH - 0.5, -1); cannon(p, x, HH + 0.5, 1); }
    for (const [x, z, s] of [[-17.2, -10.4, 1], [17.4, -10.2, 0.9], [-17.4, 10.3, 0.9], [17.2, 10.4, 1], [-HW - 0.9, -5.5, 0.8], [HW + 0.9, 5.5, 0.8]]) barrel(p, x, z, s);
    // xəzinə sandığı və kəndir halqaları
    p.add(rbox(1.2, 0.6, 0.8, 0.08), '#7a4522', { p: [-3.2, 0.3, -HH - 0.9] })
      .add(cyl(0.4, 0.4, 1.2, 14), '#e0b04a', { p: [-3.2, 0.6, -HH - 0.9], r: [0, 0, PI / 2], kind: 'shiny' });
    for (const [x, z] of [[-14, -HH - 0.7], [14, HH + 0.7]]) p.add(tor(0.6, 0.11), '#d9b878', { p: [x, 0.1, z], r: [PI / 2, 0, 0] }).add(tor(0.36, 0.11), '#d9b878', { p: [x, 0.13, z], r: [PI / 2, 0, 0] });
    // brilyant quyusu
    p.add(cyl(1.25, 1.4, 0.16, 24), '#6d6a72', { p: [0, 0.06, 0] })
      .add(cyl(0.72, 0.72, 0.1, 24), '#7a2fc2', { p: [0, 0.17, 0] });
    for (let i = 0; i < 8; i++) {
      const a = i / 8 * PI * 2;
      p.add(rbox(0.42, 0.22, 0.5, 0.07), i % 2 ? '#d99b3a' : '#5a6fd0', { p: [Math.sin(a) * 1.02, 0.2, Math.cos(a) * 1.02], r: [0, a, 0] })
        .add(new THREE.OctahedronGeometry(0.13), i % 2 ? '#d58bff' : '#6fd6ff', { p: [Math.sin(a) * 1.6, 0.12, Math.cos(a) * 1.6], s: [1, 1.4, 1], kind: 'shiny' });
    }
    p.add(new THREE.OctahedronGeometry(0.48), '#c77dff', { p: [0, 0.72, 0], s: [1, 1.2, 1], kind: 'shiny' });
  }, 0.035));

  return { scene, grid, walls3d, bushes, bushMat, bushFade, mats };
}

/* ---------- lobbi: 3D gəmi göyərtəsi ---------- */
function buildMenuScene() {
  _seed = 5;
  const scene = new THREE.Scene(), mats = makeMaterials();
  addLights(scene, false);
  try { // gündüz səması
    const cv = document.createElement('canvas'); cv.width = 4; cv.height = 256;
    const g = cv.getContext('2d'), gr = g.createLinearGradient(0, 0, 0, 256);
    gr.addColorStop(0, '#2f7fe0'); gr.addColorStop(0.2, '#8fd0ff'); gr.addColorStop(0.35, '#e6f6ff'); gr.addColorStop(1, '#1c8fa6');
    g.fillStyle = gr; g.fillRect(0, 0, 4, 256);
    scene.background = canvasTex(cv);
  } catch (e) { scene.background = new THREE.Color('#6fc0f5'); }

  const sea = new THREE.Mesh(new THREE.PlaneGeometry(220, 120), new THREE.MeshToonMaterial({ color: '#1fa0bc', gradientMap: toonRamp() }));
  sea.rotation.x = -PI / 2; sea.position.set(0, -2.2, -62); scene.add(sea);
  const [planks] = plankCanvas(1024, 768, 48);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(22, 16), new THREE.MeshToonMaterial({ map: canvasTex(planks), gradientMap: toonRamp() }));
  floor.rotation.x = -PI / 2; floor.position.set(0, -0.32, 2.6); scene.add(floor);

  scene.add(staticGroup(mats, p => {
    // döyüşçünün dayandığı meydança
    p.add(cyl(1.62, 1.74, 0.26, 40), '#7a4a24', { p: [0, -0.19, 0] })
      .add(cyl(1.45, 1.5, 0.1, 40), '#a8703a', { p: [0, -0.06, 0] })
      .add(tor(0.95, 0.03), '#f2c24a', { p: [0, -0.008, 0], r: [PI / 2, 0, 0], kind: 'shiny', line: false })
      .add(tor(1.62, 0.09), '#f2c24a', { p: [0, -0.07, 0], r: [PI / 2, 0, 0], kind: 'shiny', line: false });
    // arxa bort və məhəccər
    p.add(rbox(22, 0.5, 0.4, 0.08), '#6e3d1c', { p: [0, -0.07, -5.4] })
      .add(rbox(22, 0.2, 0.5, 0.08), '#c08a4c', { p: [0, 0.98, -5.4] });
    for (let x = -10.5; x <= 10.5; x += 0.75) p.add(cyl(0.09, 0.13, 0.8, 8), '#a8682f', { p: [x, 0.52, -5.4] });
    for (const x of [-9, -3, 3, 9]) p.add(rbox(0.36, 1.35, 0.46, 0.08), '#7a4522', { p: [x, 0.36, -5.4] }).ball([x, 1.14, -5.4], 0.18, '#f2c24a');
    // dor ağacları, yelkənlər, kəndirlər
    for (const s of [-1, 1]) {
      p.add(cyl(0.22, 0.34, 9, 12), '#8a5226', { p: [s * 4.9, 4.1, -4.4] })
        .bone([s * 2.9, 5.2, -4.5], [s * 7, 5.2, -4.5], 0.1, 0.1, '#6e3d1c')
        .tube([[s * 4.9, 4.4, -4.62], [s * 4.9, 3.75, -4.2], [s * 4.9, 3.1, -4.55]], [1.5, 1.75, 1.35], '#f3e6c4', { flat: 0.12, up: [0, 0, 1] });
      for (let i = 0; i < 4; i++) p.bone([s * 4.9, 5.6, -4.5], [s * (6.2 + i * 0.75), -0.3, -5.1], 0.025, 0.025, '#5a4326', { line: false });
    }
    for (let i = 0; i < 7; i++) p.bone([5.9 + i * 0.38, 0.6 + i * 0.02, -5.15], [7.2 + i * 0.1, 3.2, -5], 0.02, 0.02, '#5a4326', { line: false });
    barrel(p, -4.1, -3.9, 1); barrel(p, -3.15, -4.45, 0.85); barrel(p, -4.15, -3.9, 0.7, 1.06); barrel(p, 7.4, -2.2, 0.9);
    for (const [x, y, z, s] of [[3.7, 0.18, -4.1, 1], [4.7, 0.08, -3.5, 0.8], [3.9, 1.05, -4.1, 0.65]]) {
      p.add(rbox(s, s, s, 0.06), '#c98a3c', { p: [x, y, z], r: [0, 0.35, 0] })
        .add(rbox(s * 1.08, s * 0.14, s * 1.08, 0.03), '#8a5220', { p: [x, y, z], r: [0, 0.35, 0], line: false });
    }
    cannon(p, -7, -3.2, -1); cannon(p, 7.2, -4.1, -1);
    // xəzinə və sikkələr
    p.add(rbox(1, 0.5, 0.65, 0.08), '#7a4522', { p: [2.5, -0.07, -2.6], r: [0, -0.4, 0] })
      .add(cyl(0.33, 0.33, 1, 14), '#9a5a26', { p: [2.5, 0.2, -2.6], r: [0, -0.4, PI / 2] })
      .add(rbox(0.14, 0.2, 0.7, 0.03), '#f2c24a', { p: [2.5, 0.22, -2.6], r: [0, -0.4, 0], kind: 'shiny' });
    for (let i = 0; i < 14; i++) p.add(cyl(0.1, 0.1, 0.03, 10), '#ffd23f', { p: [1.9 + srand() * 1.2, -0.29 + srand() * 0.04, -2.3 + srand() * 0.7], r: [srand() * 0.3, 0, srand() * 0.3], kind: 'shiny' });
    // uzaq adalar
    for (const [x, z, s] of [[-17, -34, 1.5], [15, -44, 2.1]]) {
      p.add(sph(1.6), '#e8c987', { p: [x, -2.2, z], s: [2.2 * s, 0.55 * s, 1.4 * s] })
        .add(sph(1.2), '#4f9e3c', { p: [x, -1.6 + 0.4 * s, z], s: [1.8 * s, 0.6 * s, s] })
        .tube([[x + s, -1, z], [x + s * 1.4, s, z], [x + s * 1.3, s * 2.4, z]], [0.3 * s, 0.22 * s, 0.16 * s], '#9b6a37');
      for (let i = 0; i < 6; i++) {
        const a = i / 6 * PI * 2, tx = x + s * 1.3, ty = s * 2.4;
        p.tube([[tx, ty, z], [tx + Math.cos(a) * s, ty + 0.4 * s, z + Math.sin(a) * s], [tx + Math.cos(a) * 1.9 * s, ty - 0.4 * s, z + Math.sin(a) * 1.9 * s]], [0.08, 0.4 * s, 0.02], '#3f9b37', { flat: 0.12, up: [-Math.sin(a), 0, Math.cos(a)], line: false });
      }
    }
  }, 0.03));

  const lit = new THREE.MeshBasicMaterial({ vertexColors: true });
  const cloud = (geo, list) => new THREE.Mesh(mergeGeo(list.map(([x, y, z, c]) => ({ g: geo.clone().translate(x, y, z), c: new THREE.Color(c) }))), lit);
  // buludlar və dalğa köpükləri hərəkət edir
  const puff = sph(1, 12, 8);
  const clouds = [[-9, 7.4, -30], [7, 8.6, -34], [19, 6.8, -32]].map(([x, y, z]) => {
    const m = cloud(puff, [[0, 0, 0, '#ffffff'], [1.1, 0.2, 0, '#ffffff'], [-1.1, -0.1, 0, '#ffffff'], [0.4, 0.6, 0, '#ffffff']]);
    m.position.set(x, y, z); scene.add(m);
    return m;
  });
  const foam = sph(0.09, 6, 4);
  const waves = [0, 1].map(k => {
    const m = cloud(foam, Array.from({ length: 70 }, () => [srand() * 60 - 30, -2.15, -8 - srand() * 40, '#dff8ff']));
    m.scale.y = 1; scene.add(m);
    return m;
  });
  scene.userData.tick = t => {
    for (const [i, m] of clouds.entries()) m.position.x = [-9, 7, 19][i] + Math.sin(t * 0.08 + i * 2) * 3;
    for (const [i, m] of waves.entries()) { m.position.x = Math.sin(t * 0.5 + i * PI) * 0.8; m.position.y = Math.sin(t * 1.4 + i * PI) * 0.07; }
  };
  return scene;
}

/* =====================================================================
   BUZ ARENASI (3v3 Nakaut)
   W = buz bloku, R = qarlı qaya, C = yeşik, B = qırov kolu, K = mərkəz kristalı
   ===================================================================== */
const ICE_QUAD = [ // sol-yuxarı rüb; qalanı güzgü simmetriyası ilə
  '...............',
  '...............',
  '.....WW........',
  '....CWBB...WW..',
  '......BB...WB..',
  '.........RW.B..',
  '..........WB...',
  '....W..........',
  '....W.........K',
  '....W........KK'
];
const buildIceGrid = () => Array.from({ length: ROWS }, (_, r) =>
  Array.from({ length: COLS }, (_, c) => ICE_QUAD[r > 9 ? ROWS - 1 - r : r][c > 14 ? COLS - 1 - c : c]));
const onIce = (x, z) => (x / 11.6) ** 2 + (z / 7.8) ** 2 < 1;

function iceGroundTexture() {
  const S = 56, cv = document.createElement('canvas');
  cv.width = COLS * S; cv.height = ROWS * S;
  const x = cv.getContext('2d'), cx = cv.width / 2, cy = cv.height / 2, U = S / TILE;
  x.fillStyle = '#d2e6f5'; x.fillRect(0, 0, cv.width, cv.height);
  for (let i = 0; i < 1900; i++) {
    x.fillStyle = srand() > 0.5 ? 'rgba(255,255,255,.8)' : 'rgba(150,190,225,.18)';
    x.beginPath(); x.ellipse(srand() * cv.width, srand() * cv.height, 3 + srand() * 14, 2 + srand() * 8, 0, 0, 7); x.fill();
  }
  // künclərdə daş döşəmə
  for (const [ox, oy] of [[2, 1], [21, 1], [2, 14], [21, 14]])
    for (let r = 0; r < 4; r++) for (let c = 0; c < 6; c++) {
      if (srand() < 0.2) continue;
      x.fillStyle = 'rgba(128,165,198,.42)'; x.beginPath(); x.roundRect((ox + c) * S + 4, (oy + r) * S + 4, S - 8, S - 8, 10); x.fill();
    }
  // donmuş göl
  const lake = (rx, rz, col) => { x.fillStyle = col; x.beginPath(); x.ellipse(cx, cy, rx * U, rz * U, 0, 0, 7); x.fill(); };
  lake(12.3, 8.5, '#f8fdff'); lake(11.9, 8.1, '#a9dcf0'); lake(11.6, 7.8, '#7fcde6'); lake(8, 5.2, '#90d8ec');
  x.lineCap = 'round';
  x.strokeStyle = 'rgba(255,255,255,.34)'; x.lineWidth = 26;
  for (const [a, b, l] of [[-7, -3, 4], [-4.5, -4, 2.4], [3, 2, 4.5]]) { x.beginPath(); x.moveTo(cx + a * U, cy + (b + l * 0.6) * U); x.lineTo(cx + (a + l) * U, cy + b * U); x.stroke(); }
  x.strokeStyle = 'rgba(255,255,255,.75)'; x.lineWidth = 2;
  for (let i = 0; i < 26; i++) {
    let px = cx + (srand() - 0.5) * 18 * U, py = cy + (srand() - 0.5) * 12 * U;
    x.beginPath(); x.moveTo(px, py);
    for (let k = 0; k < 3; k++) { px += (srand() - 0.5) * 90; py += (srand() - 0.5) * 60; x.lineTo(px, py); }
    x.stroke();
  }
  // komanda nişanları
  for (const [side, col] of [[-1, 'rgba(46,110,190,.55)'], [1, 'rgba(210,66,60,.55)']]) {
    const ex = cx + side * 17.6 * U;
    x.strokeStyle = col; x.fillStyle = col; x.lineWidth = 13;
    for (const d of [0, 1.1]) { x.beginPath(); x.moveTo(ex + side * (d - 0.5) * U, cy - 2.4 * U); x.lineTo(ex + side * (d - 2.2) * U, cy); x.lineTo(ex + side * (d - 0.5) * U, cy + 2.4 * U); x.stroke(); }
    x.beginPath(); x.arc(ex + side * 1.1 * U, cy, 0.55 * U, 0, 7); x.fill();
  }
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

function buildIceArena() {
  _seed = 23;
  const scene = new THREE.Scene(), grid = buildIceGrid(), mats = makeMaterials();
  addLights(scene, true);
  const outer = new THREE.Mesh(new THREE.PlaneGeometry(140, 110), new THREE.MeshToonMaterial({ color: '#b3d3ec', gradientMap: toonRamp() }));
  outer.rotation.x = -PI / 2; outer.position.y = -0.04; scene.add(outer);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(COLS * TILE, ROWS * TILE), new THREE.MeshToonMaterial({ map: iceGroundTexture(), gradientMap: toonRamp() }));
  ground.rotation.x = -PI / 2; ground.receiveShadow = true; scene.add(ground);

  const block = [0, 1].map(v => staticGroup(mats, p => {
    p.add(rbox(1.44, 1.12, 1.44, 0.16), v ? '#66c3e8' : '#78d0ef', { p: [0, 0.56, 0] })
      .add(rbox(1.5, 0.24, 1.5, 0.11), '#f4fbff', { p: [0, 1.2, 0] })
      .add(rbox(0.09, 0.62, 0.05, 0.02), '#d5f4ff', { p: [-0.34, 0.6, 0.73], r: [0, 0, -0.6], line: false })
      .add(rbox(0.06, 0.34, 0.05, 0.02), '#d5f4ff', { p: [-0.12, 0.55, 0.73], r: [0, 0, -0.6], line: false });
    for (const [dx, h] of [[-0.45, 0.3], [0.05, 0.2], [0.48, 0.36]]) p.add(cone(0.09, h, 5), '#dff6ff', { p: [dx, 1.08 - h / 2, 0.73], r: [PI, 0, 0], line: false });
  }, 0.035));
  const rock = staticGroup(mats, p => {
    p.add(sph(0.74, 9, 7), '#74889f', { p: [0, 0.5, 0], s: [1.05, 0.9, 1.05] })
      .add(sph(0.42, 8, 6), '#62758c', { p: [0.42, 0.28, 0.4] })
      .add(sph(0.66, 10, 7), '#f4fbff', { p: [-0.04, 0.93, 0], s: [1.1, 0.5, 1.1] });
  }, 0.035);
  const crate = staticGroup(mats, p => {
    p.add(rbox(1.2, 1.08, 1.2, 0.07), '#8fa6bd', { p: [0, 0.55, 0] });
    for (const y of [0.09, 1.02]) for (const s of [-1, 1]) {
      p.add(rbox(1.3, 0.16, 0.16, 0.04), '#566b84', { p: [0, y, s * 0.56] });
      p.add(rbox(0.16, 0.16, 1.3, 0.04), '#566b84', { p: [s * 0.56, y, 0] });
    }
    p.add(rbox(0.14, 1.24, 0.08, 0.03), '#647b96', { p: [0, 0.55, 0.61], r: [0, 0, 0.8] });
  }, 0.035);

  const bushMat = new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: toonRamp() });
  const bushFade = new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: toonRamp(), transparent: true, opacity: 0.45, depthWrite: false });
  const bushGeo = [0, 1, 2].map(() => {
    const items = [];
    for (let i = 0; i < 26; i++) {
      const x = ((i % 5) - 2) * 0.3 + (srand() - 0.5) * 0.18, z = (Math.floor(i / 5) - 2) * 0.28 + (srand() - 0.5) * 0.18, h = 0.7 + srand() * 0.55;
      const g = cone(0.18, h, 5);
      g.rotateZ((srand() - 0.5) * 0.4); g.rotateX((srand() - 0.5) * 0.4); g.translate(x, h / 2 - 0.04, z);
      items.push({ g, c: new THREE.Color(['#f2fbff', '#cdeaf8', '#a8d6ee'][i % 3]) });
    }
    return mergeGeo(items);
  });

  const walls3d = new Map(), bushes = new Map(), tpl = { R: rock, C: crate };
  grid.forEach((row, r) => row.forEach((t, c) => {
    const x = cellX(c), z = cellZ(r), key = r * COLS + c;
    if (t === 'W' || t === 'R' || t === 'C') { const m = instance(t === 'W' ? block[(r + c) % 2] : tpl[t], x, z); walls3d.set(key, m); scene.add(m); }
    if (t === 'B') { const m = new THREE.Mesh(bushGeo[(r * 7 + c) % 3], bushMat); m.position.set(x, 0, z); bushes.set(key, m); scene.add(m); }
  }));

  scene.add(staticGroup(mats, p => {
    // mərkəzi kristal
    p.add(cyl(1.5, 1.8, 0.24, 20), '#f4fbff', { p: [0, 0.1, 0] });
    const shard = (x, z, s, h, col, rz = 0, rx = 0) => p.add(new THREE.OctahedronGeometry(s), col, { p: [x, h * s * 0.8, z], s: [0.8, h, 0.8], r: [rx, 0.5, rz], kind: 'shiny' });
    shard(0, 0, 0.9, 2.1, '#7fe3ff'); shard(-0.9, 0.3, 0.5, 1.8, '#56c6f2', 0.3); shard(0.9, 0.35, 0.55, 1.7, '#56c6f2', -0.3);
    shard(-0.4, 0.95, 0.34, 1.6, '#a5efff', 0.15, 0.25); shard(0.5, 0.9, 0.3, 1.7, '#a5efff', -0.2, 0.25); shard(0.1, -0.9, 0.45, 1.6, '#56c6f2', 0, -0.3);
    // qar divarları
    const wall = (x, z, w, h, d) => {
      p.add(rbox(w, h, d, 0.16), srand() > 0.5 ? '#79abd4' : '#86b8de', { p: [x, h / 2, z] });
      p.add(rbox(w + 0.12, 0.34, d + 0.12, 0.15), '#f4fbff', { p: [x, h + 0.08, z] });
    };
    for (let x = -HW + 1; x < HW; x += 2.02) { wall(x, -HH - 0.8, 1.96, 1.4 + (srand() > 0.6 ? 0.5 : 0), 1.4); wall(x, HH + 0.7, 1.96, 0.5, 1.1); }
    for (let z = -HH + 0.9; z < HH; z += 2.02) for (const s of [-1, 1]) wall(s * (HW + 0.75), z, 1.35, 1 + (srand() > 0.65 ? 0.5 : 0), 1.96);
    // arxada buzlaq
    for (let i = -5; i <= 5; i++) p.add(new THREE.OctahedronGeometry(1.5 + srand()), i % 2 ? '#8fd0ee' : '#aee2f6', { p: [i * 1.3, 1.5 + srand(), -HH - 3.4 - srand()], s: [0.8, 1.8, 0.8] });
    // məşəllər
    for (const [x, z] of [[-HW - 0.2, -HH + 2], [-HW - 0.2, HH - 3], [HW + 0.2, -HH + 2], [HW + 0.2, HH - 3], [-11, -HH - 0.4], [11, -HH - 0.4]]) {
      p.add(cyl(0.1, 0.13, 2.5, 8), '#6b4a34', { p: [x, 1.25, z] })
        .add(cyl(0.26, 0.15, 0.3, 8), '#3d4658', { p: [x, 2.6, z] })
        .add(cone(0.22, 0.6, 8), '#ff9d1f', { p: [x, 3.02, z], kind: 'glow', line: false })
        .add(cone(0.12, 0.34, 8), '#ffe566', { p: [x, 2.92, z + 0.12], kind: 'glow', line: false });
    }
    // qarlı şamlar
    for (let i = 0; i < 12; i++) {
      const s = i % 2 ? 1 : -1, x = s * (HW + 2.8 + srand() * 2), z = -HH + Math.floor(i / 2) * 5.4 + srand() * 2;
      for (const [y, r] of [[0.9, 1.1], [1.7, 0.85], [2.4, 0.6]]) p.add(cone(r, 1.2, 9), '#3f7d6b', { p: [x, y, z] }).add(cone(r * 0.55, 0.45, 9), '#f4fbff', { p: [x, y + 0.45, z], line: false });
    }
  }, 0.035));

  // yağan qar
  const flake = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.85 }), fg = sph(0.07, 5, 4);
  const snow = Array.from({ length: 140 }, () => {
    const m = new THREE.Mesh(fg, flake);
    m.position.set((srand() - 0.5) * 48, srand() * 9, (srand() - 0.5) * 32);
    scene.add(m);
    return { m, v: 0.8 + srand() * 1.2 };
  });
  return { scene, grid, walls3d, bushes, bushMat, bushFade, snow };
}

/* =====================================================================
   ZƏHƏR BULUDLARI (Savaş Vakti və 3v3 Arena)
   ===================================================================== */
const GAS_MAX = 27, GAS_MIN = 4.5;
function createGas(scene) {
  const group = new THREE.Group(), puffs = [];
  const shapes = [0, 1, 2].map(v => mergeGeo([[0, 0, 0, 0.78], [-0.7, -0.1, 0.2, 0.56], [0.68, -0.08, -0.15, 0.6], [0.1, 0.42, -0.2, 0.5], [v - 1, 0.1, 0.62, 0.38]].map(([x, y, z, r], i) => {
    const g = sph(r, 9, 7); g.translate(x, y, z);
    return { g, c: new THREE.Color(['#6fc41a', '#5aab12', '#8bdc2a'][(i + v) % 3]) };
  })));
  const mat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.56, depthWrite: false });
  const dots = new THREE.MeshBasicMaterial({ color: '#c6f53d' }), dot = sph(0.13, 6, 5);
  let i = 0;
  for (let z = -HH + 0.9; z < HH; z += 2.15) for (let x = -HW + 0.9 + (i % 2) * 1.1; x < HW; x += 2.25) {
    const g = new THREE.Group(), m = new THREE.Mesh(shapes[i % 3], mat);
    g.add(m);
    if (i % 4 === 0) { const d = new THREE.Mesh(dot, dots); d.position.set(0.8, 0.8, 0.3); g.add(d); }
    g.position.set(x, 0.75, z); g.rotation.y = i * 2.4; g.visible = false;
    group.add(g);
    puffs.push({ g, x, z, d: Math.hypot(x, z), ph: i * 1.7, s: 0.85 + (i % 3) * 0.16 });
    i++;
  }
  const flat = (inner, outer, color, opacity) => {
    const geo = new THREE.RingGeometry(inner, outer, 72); geo.rotateX(-PI / 2);
    const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false }));
    m.position.y = 0.1; m.visible = false; group.add(m); return m;
  };
  const veil = flat(1, 9, '#2f8f22', 0.24), edge = flat(1, 1.035, '#b6f22c', 0.95);
  scene.add(group);
  return {
    update(r, t) {
      const on = r < GAS_MAX;
      veil.visible = edge.visible = on;
      veil.scale.set(r, 1, r); edge.scale.set(r, 1, r);
      for (const p of puffs) {
        const k = Math.min(1, (p.d - r) / 1.6);
        p.g.visible = on && k > 0;
        if (!p.g.visible) continue;
        const s = p.s * (0.4 + 0.6 * k) * (1 + Math.sin(t * 2 + p.ph) * 0.09);
        p.g.scale.set(s, s, s);
        p.g.position.set(p.x + Math.sin(t * 0.8 + p.ph) * 0.25, 0.7 + Math.sin(t * 1.6 + p.ph) * 0.18, p.z);
      }
    }
  };
}

/* =====================================================================
   NƏTİCƏ EKRANI: sevinmə / ağlama animasiyası
   ===================================================================== */
let hero = null, heroRenderer = null;
function startHero(id, useSkin, mood) {
  stopHero();
  try {
    heroRenderer = heroRenderer || new THREE.WebGLRenderer({ canvas: $('heroCv'), antialias: true, alpha: true });
    heroRenderer.outputColorSpace = THREE.SRGBColorSpace;
    const scene = new THREE.Scene();
    addLights(scene, false);
    const m = createFighterModel(id, useSkin, 0.022);
    scene.add(m.root);
    const tears = [], geo = sph(0.075, 8, 6), mat = new THREE.MeshBasicMaterial({ color: '#4fc3ff' });
    if (mood === 'loss') for (let i = 0; i < 12; i++) { const t = new THREE.Mesh(geo, mat); scene.add(t); tears.push({ m: t, k: i / 12, s: i % 2 ? 1 : -1 }); }
    const cam = new THREE.PerspectiveCamera(30, 1, 0.1, 50);
    hero = { scene, cam, m, tears, mood, t: 0, w: 0, h: 0 };
  } catch (e) { console.warn('Nəticə animasiyası açılmadı', e); }
}
function stopHero() {
  if (!hero) return;
  hero.scene.traverse(o => { o.geometry?.dispose(); o.material?.dispose?.(); });
  hero = null;
}
function updateHero(dt) {
  if (!hero) return;
  const { m, mood, cam, tears } = hero, t = (hero.t += dt), cv = $('heroCv');
  const w = cv.clientWidth, h = cv.clientHeight;
  if (!w || !h) return;
  if (w !== hero.w || h !== hero.h) { hero.w = w; hero.h = h; heroRenderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2)); heroRenderer.setSize(w, h, false); }
  cam.aspect = w / h; cam.updateProjectionMatrix();
  const d = 7.4 / Math.min(1, cam.aspect * 1.2);
  cam.position.set(0, 2.35, d); cam.lookAt(0, 1.72, 0);
  animateModel(m, t, dt, {});
  const { p, body, def } = m;
  if (mood === 'win') {
    const j = Math.abs(Math.sin(t * 5.2));
    body.position.y = j * 0.55; body.scale.set(1 + (1 - j) * 0.05, 1 - (1 - j) * 0.05, 1 + (1 - j) * 0.05);
    m.root.rotation.y = Math.sin(t * 2.6) * 0.55;
    p.armL.rotation.x = p.armR.rotation.x = -2.3 - Math.sin(t * 10) * 0.35;
    p.armL.rotation.z = 0.35; p.armR.rotation.z = -0.35;
    p.head.rotation.z = Math.sin(t * 5.2) * 0.14;
    p.legL.rotation.x = -j * 0.35; p.legR.rotation.x = j * 0.2;
  } else if (mood === 'loss') {
    m.root.rotation.y = 0;
    m.root.position.x = Math.sin(t * 17) * 0.025;
    body.rotation.x = 0.14 + Math.sin(t * 8) * 0.035;
    p.head.rotation.x = 0.3; p.head.rotation.z = Math.sin(t * 4) * 0.09;
    p.armL.rotation.x = p.armR.rotation.x = -1.5 + Math.sin(t * 8) * 0.16;
    p.armL.rotation.z = -0.3; p.armR.rotation.z = 0.3;
    for (const d2 of tears) {
      const k = (t * 0.9 + d2.k) % 1;
      d2.m.position.set(d2.s * (0.2 + k * 0.75), def.head + 0.05 + k * 0.45 - k * k * 2.3, 0.75);
      const s = 1.25 - k * 0.5;
      d2.m.scale.set(s, s * 1.5, s);
    }
  } else {
    m.root.rotation.y = Math.sin(t * 1.4) * 0.4;
    p.armR.rotation.x = -2.4; p.armR.rotation.z = -0.4 + Math.sin(t * 7) * 0.35;
  }
  heroRenderer.render(hero.scene, cam);
}

/* =====================================================================
   3. DÖYÜŞ: hərəkət, hücum, rejimlər
   ===================================================================== */
const SAFE_HP = 75000;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const rand = (a, b) => a + Math.random() * (b - a);
const BOT_NAMES = { loni: 'Loni', moki: 'Moki', durdo: 'Durdo', foxlen: 'Foxlen', cov: 'Cov', addi: 'Addi' };
/* Bot çətinlik profilləri */
const DIFF = {
  easy:   { label: 'ASAN',  react: [0.40, 0.55], err: 16, lead: 0.25, bush: 0.10, dodge: 0, think: 0.20, dmg: 0.65 },
  normal: { label: 'ORTA',  react: [0.22, 0.32], err: 9,  lead: 0.65, bush: 0.40, dodge: 3, think: 0.15, dmg: 0.82 },
  hard:   { label: 'ÇƏTİN', react: [0.12, 0.18], err: 4,  lead: 0.95, bush: 0.75, dodge: 6, think: 0.10, dmg: 1.0 }
};
const isMelee = def => def.range < 4.5;
/* alov və hiperşarj şəkilləri (yaşıl fonu təmizlənmiş) */
const fxTex = {};
function fxSprite(key, size) {
  if (!fxTex[key]) { fxTex[key] = new THREE.TextureLoader().load(ASSETS[key]); fxTex[key].colorSpace = THREE.SRGBColorSpace; }
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: fxTex[key], transparent: true, depthWrite: false }));
  s.scale.set(size, size, 1);
  return s;
}

class Battle {
  /* opts: { mode: 'gems'|'heist'|'showdown'|'ko'|'football'|'canalma', char, level, skin, difficulty, friendly, sfx, onEnd } */
  constructor(opts) {
    Object.assign(this, opts);
    this.P = DIFF.normal;
    const me = this.roster?.[this.myIndex];
    this.myTeam = me ? me.team : 0;
    Object.assign(this, buildArena(this.mode, this.myTeam === 1));
    this.camera = new THREE.PerspectiveCamera(40, innerWidth / innerHeight, 0.5, 200);
    this.time = 0; this.intro = 2.4; this.over = false;
    this.fighters = []; this.shots = []; this.fx = []; this.pickups = []; this.timers = []; this.floaters = [];
    this.crateHp = new Map(); this.lobs = []; this.zones = [];
    this.teamMode = this.mode !== 'showdown';
    this.gasMode = this.mode === 'showdown' || this.mode === 'ko';
    this.gasR = GAS_MAX; this.round = 1; this.wins = [0, 0]; this.breakT = 0; this.roundMsg = ''; this.botNo = 0;
    this.stats = { kills: 0, damage: 0, gems: 0 };
    this.matchTime = { gems: 180, ko: 90, football: 210, canalma: 180 }[this.mode] || 150;
    if (sportModes(this.mode)) this.score = [0, 0];
    this.safes = [];
    this.matchLeft = this.matchTime; this.hold = false; this.gemT = 3;
    this.sparkGeo = sph(0.12, 6, 5);
    if (this.mode === 'heist') this.buildSafes();
    if (this.mode === 'football') this.buildBall();
    if (this.roster) this.spawnRoster(); else this.spawnFighters();
    this.buildHelpers();
    this.input = { mx: 0, mz: 0, aimX: 0, aimZ: 1, tx: 0, tz: 0, fire: false, aiming: false };
    this.camPos = { x: this.player.x, z: this.player.z };
    this.updateCamera(1);
  }

  /* ---------- qurulum ---------- */
  /* botlar tam təsadüfi seçilir: eyni karakter eyni komandada da təkrarlana bilər */
  spawnFighters() {
    const pick = () => ORDER[Math.floor(Math.random() * ORDER.length)];
    this.layout().forEach(([team, c, r], i) => this.addFighter(i === 0 ? this.char : pick(), team, c, r, i === 0));
  }
  /* doğulma yerləri: [komanda, sütun, sətir] (birinci yer oyunçunundur) */
  layout() {
    const out = [], add = (team, c, r) => out.push([team, c, r]);
    if (this.mode === 'gems') {
      [9, 7, 11, 5, 13].forEach(r => add(0, 3, r));
      [9, 7, 11, 5, 13].forEach(r => add(1, COLS - 4, ROWS - 1 - r));
    } else if (this.mode === 'heist') {
      // sıra 9-da kasa durur, ona görə komandalar yanlarda doğulur
      [8, 7, 11, 5, 13].forEach(r => add(0, 1, r));
      [8, 7, 11, 5, 13].forEach(r => add(1, COLS - 2, ROWS - 1 - r));
    } else if (sportModes(this.mode)) {
      const c = this.mode === 'football' ? 3 : 2, rows = this.mode === 'football' ? [9, 7, 11] : [9, 6, 12];
      rows.forEach(r => add(0, c, r));
      rows.forEach(r => add(1, COLS - 1 - c, r));
    } else if (this.mode === 'ko') {
      [9, 5, 13].forEach(r => add(0, 2, r));
      [9, 5, 13].forEach(r => add(1, COLS - 3, r));
    } else {
      const spots = [[1, 17], [27, 1], [1, 1], [27, 17], [14, 1], [14, 17], [1, 9], [27, 9], [8, 1], [20, 17]];
      for (let i = spots.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [spots[i], spots[j]] = [spots[j], spots[i]]; }
      spots.forEach(([c, r], i) => add(i, c, r));
    }
    return out;
  }

  /* onlayn maç: tərkib serverdən gəlir */
  spawnRoster() {
    this.roster.forEach((s, i) => this.addFighter(s.char, s.team, s.c, s.r, i === this.myIndex, s));
    if (!this.player) this.player = this.fighters[0];
    this.fighters.forEach(f => this.syncModel(f, 0));
  }

  newBot(c, r) { return { state: 'hold', bb: {}, next: Math.random() * 0.15, path: [], pathT: 0, goal: null, strafe: 1, strafeT: 0, seenAt: 0, nextFire: 0, stuck: 0, roam: null, lane: (c + r) % 3 - 1 }; }
  ringColor(f) { return f.isPlayer ? '#5dff5a' : (this.teamMode && f.team === this.myTeam) ? '#37b6ff' : '#ff4545'; }

  addFighter(id, team, c, r, isPlayer, spec) {
    const def = CHARS[id];
    const skin = spec ? spec.skin : isPlayer ? this.skin : false, level = spec ? spec.level : this.level;
    const model = createFighterModel(id, skin, 0.034);
    model.root.scale.setScalar(0.82);
    const lvl = 1 + (level - 1) * 0.05;
    const mul = spec ? (spec.human ? 1 : this.P.dmg) : isPlayer || (this.teamMode && team === 0) ? 1 : this.P.dmg;
    const hp = Math.round(def.hp * lvl);
    const color = this.ringColor({ isPlayer, team });
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.62, 0.8, 32),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.85, depthWrite: false }));
    ring.rotation.x = -PI / 2; ring.position.y = 0.04;
    const holder = new THREE.Group();
    holder.add(model.root, ring);
    this.scene.add(holder);
    const f = {
      id, def, team, isPlayer, level, model, holder, ring, skinV: skin, slowT: 0, slipT: 0, trailT: 0, name: spec ? spec.name : isPlayer ? 'SƏN' : `Bot ${++this.botNo}`,
      human: spec ? spec.human : isPlayer, ctl: null,
      gadget: 3, gadgetCd: 0, hyper: 0, hyperT: 0, ix: 0, iz: 0,
      x: cellX(c), z: cellZ(r), sx: cellX(c), sz: cellZ(r), vx: 0, vz: 0, y: 0,
      hp, maxHp: hp, dmgMul: lvl * mul, speed: def.speed, ammo: 3, reloadP: 0, cool: 0, super: 0,
      alive: true, gems: 0, cubes: 0, yaw: c < COLS / 2 ? PI / 2 : -PI / 2, face: 0, anim: null, dash: null, spin: 0, spinTick: 0,
      flash: 0, lastCombat: -9, revealT: -9, regen: 0, walk: 0, deadT: 0, respawn: 0,
      bot: (spec ? spec.human : isPlayer) ? null : this.newBot(c, r)
    };
    this.fighters.push(f);
    if (isPlayer) this.player = f;
    if (this.player) this.syncModel(f, 0);
    return f;
  }

  buildSafes() {
    const mats = makeMaterials();
    [[0, 3], [1, COLS - 4]].forEach(([team, c]) => {
      const col = team === this.myTeam ? '#2b8fe8' : '#e8464b', face = team === 0 ? 1 : -1;
      const mesh = staticGroup(mats, p => {
        p.add(rbox(1.34, 1.34, 1.34, 0.16), '#9aa6bd', { p: [0, 0.82, 0] })
          .add(rbox(1.46, 0.24, 1.46, 0.08), col, { p: [0, 1.56, 0] })
          .add(rbox(1.46, 0.2, 1.46, 0.08), col, { p: [0, 0.14, 0] })
          .add(rbox(0.12, 0.96, 0.96, 0.05), '#c9d2e2', { p: [face * 0.68, 0.82, 0] })
          .add(tor(0.27, 0.07), '#ffc531', { p: [face * 0.76, 0.82, 0], r: [0, PI / 2, 0] })
          .add(rbox(0.07, 0.5, 0.09, 0.02), '#ffc531', { p: [face * 0.77, 0.82, 0] })
          .add(rbox(0.07, 0.09, 0.5, 0.02), '#ffc531', { p: [face * 0.77, 0.82, 0] })
          .add(rbox(0.6, 0.26, 0.6, 0.06), '#ffc531', { p: [0, 1.8, 0] });
      }, 0.04);
      const ring = new THREE.Mesh(new THREE.RingGeometry(1.05, 1.25, 36), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.8, depthWrite: false }));
      ring.rotation.x = -PI / 2; ring.position.set(cellX(c), 0.05, cellZ(9));
      mesh.position.set(cellX(c), 0, cellZ(9));
      this.scene.add(mesh, ring);
      this.grid[9][c] = 'S';
      this.safes.push({ isSafe: true, team, c, r: 9, x: cellX(c), z: cellZ(9), mesh, hp: SAFE_HP, maxHp: SAFE_HP, shake: 0, hitT: -9 });
    });
  }
  safePct(team) { const s = this.safes[team]; return Math.ceil(s.hp / s.maxHp * 100); }
  hurtSafe(s, amount, src) {
    if (this.over || s.hp <= 0 || s.team === src.team) return;
    amount = Math.round(amount);
    s.hp = Math.max(0, s.hp - amount); s.shake = 0.18; s.hitT = this.time;
    src.lastCombat = src.revealT = this.time;
    this.charge(src, amount);
    if (src.isPlayer) { this.stats.damage += amount; this.floater(`-${amount}`, 'dmg', s.x + rand(-0.4, 0.4), s.z, 2.2); this.sfx?.('hit', s); }
    if (s.hp > 0) return;
    this.spark(s.x, 1, s.z, '#ffc531', 40); this.shockwave(s.x, s.z, 3.5, '#ffd27a');
    s.mesh.visible = false;
    this.finish(s.team === 0 ? 'loss' : 'win');
  }

  buildHelpers() {
    const def = this.player.def;
    const mat = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.24, depthWrite: false, side: THREE.DoubleSide });
    let geo;
    if (def.lob) {
      geo = new THREE.RingGeometry(def.lob.radius - 0.22, def.lob.radius, 36);
      geo.rotateX(-PI / 2);
    } else if (isMelee(def)) {
      const arc = def.arc || (def.anim === 'slash' ? 2.6 : 2.2);
      geo = new THREE.RingGeometry(0.5, def.range, 28, 1, -arc / 2, arc);
      geo.rotateX(-PI / 2); geo.rotateY(-PI / 2);
    } else {
      geo = new THREE.PlaneGeometry(0.85, def.range);
      geo.rotateX(-PI / 2); geo.translate(0, 0, def.range / 2);
    }
    this.aimMesh = new THREE.Mesh(geo, mat);
    this.aimMesh.position.y = 0.08;
    this.aimMesh.visible = false;
    this.scene.add(this.aimMesh);
    this.gasFx = this.gasMode ? createGas(this.scene) : null;
  }

  /* ---------- xəritə ---------- */
  tile(c, r) { return r < 0 || r >= ROWS || c < 0 || c >= COLS ? 'W' : this.grid[r][c]; }
  tileAt(x, z) { return this.tile(toCol(x), toRow(z)); }
  walkable(c, r) { const t = this.tile(c, r); return t === '.' || t === 'B'; }

  moveFighter(f, dx, dz) {
    const R = 0.5, steps = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 0.3));
    for (let s = 0; s < steps; s++) {
      f.x = clamp(f.x + dx / steps, -HW + R, HW - R);
      f.z = clamp(f.z + dz / steps, -HH + R, HH - R);
      const c0 = toCol(f.x), r0 = toRow(f.z);
      for (let r = r0 - 1; r <= r0 + 1; r++) for (let c = c0 - 1; c <= c0 + 1; c++) {
        if (this.walkable(c, r)) continue;
        const cx = cellX(c), cz = cellZ(r), h = TILE / 2;
        const px = clamp(f.x, cx - h, cx + h), pz = clamp(f.z, cz - h, cz + h);
        const ox = f.x - px, oz = f.z - pz, d = Math.hypot(ox, oz);
        if (d >= R) continue;
        if (d > 1e-4) { f.x += ox / d * (R - d); f.z += oz / d * (R - d); }
        else if (Math.abs(f.x - cx) > Math.abs(f.z - cz)) f.x = cx + Math.sign(f.x - cx || 1) * (h + R);
        else f.z = cz + Math.sign(f.z - cz || 1) * (h + R);
      }
    }
  }

  hasLOS(a, b) {
    const d = Math.hypot(b.x - a.x, b.z - a.z), n = Math.ceil(d / 0.35);
    for (let i = 1; i < n; i++) {
      const t = this.tileAt(a.x + (b.x - a.x) * i / n, a.z + (b.z - a.z) * i / n);
      if (t === 'W' || t === 'C' || t === 'R' || t === 'K') return false;
    }
    return true;
  }

  inBush(f) { return this.tileAt(f.x, f.z) === 'B'; }
  canSee(v, t) {
    if (!t.alive) return false;
    if (v.team === t.team) return true;
    if (t.stealthT > 0) return Math.hypot(v.x - t.x, v.z - t.z) < 1.8;
    return !this.inBush(t) || Math.hypot(v.x - t.x, v.z - t.z) < 3 || this.time - t.revealT < 0.9;
  }
  enemiesOf(f) { return this.fighters.filter(e => e.team !== f.team && e.alive); }

  freeCellNear(x, z) {
    const c0 = clamp(toCol(x), 0, COLS - 1), r0 = clamp(toRow(z), 0, ROWS - 1);
    for (let d = 0; d < 8; d++) {
      let best = null, bd = 1e9;
      for (let r = r0 - d; r <= r0 + d; r++) for (let c = c0 - d; c <= c0 + d; c++) {
        if (!this.walkable(c, r)) continue;
        const k = Math.hypot(cellX(c) - x, cellZ(r) - z);
        if (k < bd) { bd = k; best = [c, r]; }
      }
      if (best) return best;
    }
    return [14, 9];
  }

  later(t, fn) { this.timers.push({ t, fn }); }
  floater(text, cls, x, z, y = 2.6) { this.floaters.push({ text, cls, x, y, z }); }

  /* ---------- hücumlar ---------- */
  attack(f, ax, az, dist) {
    if (this.ball?.carrier === f) return this.kick(f, ax, az, false);
    if (!f.alive || f.ammo < 1 || f.cool > 0 || f.dash || f.spin > 0 || f.stunT > 0 || this.intro > 0) return false;
    const l = Math.hypot(ax, az) || 1; ax /= l; az /= l;
    f.ammo--; f.yaw = Math.atan2(ax, az); f.face = 0.45;
    f.revealT = f.lastCombat = this.time; f.stealthT = 0;
    const id = f.id;
    const anim = d => { f.anim = { t: 0, dur: d }; };
    const alive = fn => () => { if (f.alive) fn(); };
    f.cool = 0.45;
    const rm = f.hyperT > 0 ? f.def.hyper.range ?? 1 : 1; // Dəqiq Nişan: uzun zərbə
    if (id === 'loni') {
      for (let i = 0; i < 2; i++) this.later(i * 0.13, alive(() => { anim(0.16); this.shoot(f, ax, az, 'carrot', 430, i ? 0.22 : -0.22); }));
    } else if (id === 'moki') {
      anim(0.55); f.cool = 0.65;
      for (let i = 0; i < 6; i++) this.later(i * 0.085, alive(() => this.shoot(f, ax + az * ((i % 3) - 1) * 0.05, az - ax * ((i % 3) - 1) * 0.05, 'bullet', 230, i % 2 ? 0.1 : -0.1)));
    } else if (id === 'foxlen') {
      anim(0.3); this.shoot(f, ax, az, 'arrow', 1150);
    } else if (id === 'durdo') {
      anim(0.6); f.cool = 0.75;
      this.later(0.32, alive(() => { this.melee(f, ax, az, 3.4, 1.1, 1150); this.shockwave(f.x + ax * 1.7, f.z + az * 1.7, 1.9, '#fff0c0'); }));
    } else if (id === 'addi') {
      anim(0.4); f.cool = 0.55;
      this.later(0.13, alive(() => { this.melee(f, ax, az, 3.6 * rm, 1.3, 1150); this.slashFx(f, ax, az, 3.6 * rm, 2.6); }));
    } else if (id === 'corn') {
      anim(0.5); f.cool = 0.6;
      const d = clamp(dist ?? f.def.range * 0.75, 1.5, f.def.range);
      this.later(0.14, alive(() => this.lob(f, f.x + ax * d, f.z + az * d)));
    } else if (id === 'krox') {
      anim(0.6); f.cool = 0.75;
      this.later(0.3, alive(() => {
        this.melee(f, ax, az, f.def.range, f.def.arc / 2, 1650, e => e.slowT = 1.5);
        this.slashFx(f, ax, az, f.def.range, f.def.arc);
        this.shockwave(f.x + ax * 2, f.z + az * 2, 1.5, '#bfeaff'); this.spark(f.x + ax * 2.2, 0.6, f.z + az * 2.2, '#d9f4ff', 9);
      }));
    } else if (id === 'cov') {
      anim(0.42); f.cool = 0.6;
      f.dash = { dx: ax, dz: az, speed: 12.5, t: 0.16, end: () => {
        this.melee(f, ax, az, 2.5, 1.2, 700); this.spark(f.x + ax * 1.2, 1.3, f.z + az * 1.2, '#ffffff', 6);
        this.later(0.16, alive(() => { this.melee(f, ax, az, 2.6, 1.2, 700); this.spark(f.x + ax * 1.3, 1.0, f.z + az * 1.3, '#ffd23f', 8); }));
      } };
    }
    f.def.atk?.call(this, f, ax, az, anim, alive);
    this.sfx?.(isMelee(f.def) ? 'swing' : 'shot', f);
    return true;
  }

  useSuper(f, ax, az, tx, tz) {
    if (this.ball?.carrier === f) { // top əlindədirsə: güclü zərbə
      if (f.super < 1 || !this.kick(f, ax, az, true)) return false;
      f.super = 0; return true;
    }
    if (!f.alive || f.super < 1 || f.dash || f.spin > 0 || f.stunT > 0 || this.intro > 0) return false;
    const l = Math.hypot(ax, az) || 1; ax /= l; az /= l;
    f.super = 0; f.yaw = Math.atan2(ax, az); f.face = 0.6; f.revealT = f.lastCombat = this.time; f.stealthT = 0;
    f.def.supr?.call(this, f, ax, az, tx, tz);
    const alive = fn => () => { if (f.alive) fn(); };
    this.floater('SÜPER!', 'super', f.x, f.z, 3.4);
    this.sfx?.('super', f);
    if (f.id === 'loni') {
      f.anim = { t: 0, dur: 0.3 };
      for (let i = -4; i <= 4; i++) {
        const a = Math.atan2(ax, az) + i * 0.12;
        this.shoot(f, Math.sin(a), Math.cos(a), 'carrot', 520);
      }
    } else if (f.id === 'moki') {
      f.anim = { t: 0, dur: 1.6 };
      for (let i = 0; i < 20; i++) this.later(i * 0.07, alive(() => {
        f.face = 0.3;
        const a = f.yaw + rand(-0.09, 0.09);
        this.shoot(f, Math.sin(a), Math.cos(a), 'bullet', 250, i % 2 ? 0.14 : -0.14, false);
      }));
    } else if (f.id === 'foxlen') {
      f.anim = { t: 0, dur: 0.35 };
      this.shoot(f, ax, az, 'bolt', 2200);
    } else if (f.id === 'durdo') {
      // Alov Gücü: hədəfə tullanır, endiyi yerdə 5 alov sahəsi qalır
      let dx = tx - f.x, dz = tz - f.z;
      const d = Math.hypot(dx, dz) || 1, m = Math.min(d, 8);
      const [c, r] = this.freeCellNear(f.x + dx / d * m, f.z + dz / d * m);
      f.anim = { t: 0, dur: 0.68 };
      f.dash = { leap: true, x0: f.x, z0: f.z, x1: cellX(c), z1: cellZ(r), t: 0.65, dur: 0.65, end: () => {
        this.burst(f, f.x, f.z, 2.6, 1500, 0.9, '#ffb14a'); this.spark(f.x, 0.6, f.z, '#ffd23f', 16);
        for (const [ox, oz] of [[0, 0], [2.1, 0], [-2.1, 0], [0, 2.1], [0, -2.1]]) this.addFire(f, clamp(f.x + ox, -HW + 0.4, HW - 0.4), clamp(f.z + oz, -HH + 0.4, HH - 0.4));
      } };
    } else if (f.id === 'cov') {
      let dx = tx - f.x, dz = tz - f.z;
      const d = Math.hypot(dx, dz) || 1, m = Math.min(d, 8.5);
      const [c, r] = this.freeCellNear(f.x + dx / d * m, f.z + dz / d * m);
      f.anim = { t: 0, dur: 0.65 };
      f.dash = { leap: true, x0: f.x, z0: f.z, x1: cellX(c), z1: cellZ(r), t: 0.62, dur: 0.62, end: () => {
        this.aoe(f, f.x, f.z, 2.8, 1700); this.shockwave(f.x, f.z, 2.8, '#ff8a5c'); this.spark(f.x, 0.6, f.z, '#ffd23f', 16);
      } };
    } else if (f.id === 'addi') {
      f.spin = 1.9; f.spinTick = 0;
    } else if (f.id === 'corn') {
      f.anim = { t: 0, dur: 0.6 };
      const d = Math.hypot(tx - f.x, tz - f.z), m = Math.min(d, 9.5) / (d || 1);
      const cx = f.x + (tx - f.x) * m, cz = f.z + (tz - f.z) * m, big = f.hyperT > 0 ? f.def.hyper.radius : 1;
      for (let i = 0; i < 6; i++) {
        const a = i / 6 * PI * 2 + this.time, r = i ? (0.25 + (i % 3) * 0.3) * 4.2 : 0;
        const x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r;
        this.later(0.18 + i * 0.14, () => {
          this.burst(f, x, z, 1.7 * big, 920, 1.2, big > 1 ? '#c76bff' : '#fff3b0');
          this.spark(x, 1.2, z, '#fffdf0', 14);
        });
      }
    } else if (f.id === 'krox') {
      f.anim = { t: 0, dur: 0.55 };
      f.dash = { dx: ax, dz: az, speed: 15, t: 7 / 15, hit: new Set(), dmg: 1800, breaks: true, end: () => this.shockwave(f.x, f.z, 2.6, '#bfeaff') };
    }
    return true;
  }

  shoot(f, ax, az, kind, dmg, side = 0, sound = true) {
    const l = Math.hypot(ax, az) || 1; ax /= l; az /= l;
    const g = new THREE.Group();
    const add = (geo, color, z = 0, rx = 0) => {
      const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color }));
      m.position.z = z; m.rotation.x = rx; g.add(m);
    };
    let speed = f.def.proj || 20, range = f.def.range, radius = 0.68, pierce = false, thru = false;
    if (kind === 'carrot') {
      add(cone(0.19, 0.7, 8), '#ff8a1f', 0, PI / 2);
      add(cone(0.14, 0.28, 5), '#4cc23a', -0.45, -PI / 2);
    } else if (kind === 'scrap') {
      add(new THREE.OctahedronGeometry(0.19), '#d9e0ea'); add(tor(0.15, 0.04), '#ffd23f', -0.18);
    } else if (kind === 'powder') {
      add(sph(0.24, 10, 8), '#2c2a33'); add(cone(0.2, 0.6, 7), '#ff8a1f', -0.36, -PI / 2); add(sph(0.11, 8, 6), '#ffd54a', -0.2);
      speed = f.def.proj; radius = 0.75;
    } else if (kind === 'arc') {
      add(new THREE.OctahedronGeometry(0.25), '#8ff7ff'); add(tor(0.3, 0.04), '#ffffff'); add(cone(0.14, 0.6, 5), '#3fc8ff', -0.4, -PI / 2);
    } else if (kind === 'bullet') {
      add(sph(0.15, 8, 6), '#ffd54a');
      add(cone(0.12, 0.55, 6), '#ff9d2e', -0.3, -PI / 2);
    } else if (f.skinV === 'santa') {
      const big = kind === 'bolt' ? 1.7 : 1;
      if (kind === 'bolt') {
        add(rbox(0.7, 0.7, 0.7, 0.07), '#e02b36'); add(rbox(0.74, 0.74, 0.15, 0.02), '#ffd23f'); add(rbox(0.15, 0.74, 0.74, 0.02), '#ffd23f');
        speed = 30; range = 19; radius = 1.0; pierce = true; thru = true;
      } else {
        for (let i = 0; i < 6; i++) add(cyl(0.085, 0.085, 0.16, 7), i % 2 ? '#ffffff' : '#e02b36', -0.4 + i * 0.16, PI / 2);
        const hook = new THREE.Mesh(tor(0.16, 0.085, PI), new THREE.MeshBasicMaterial({ color: '#e02b36' }));
        hook.position.set(0.16, 0, 0.45); hook.rotation.x = PI / 2; g.add(hook);
      }
      g.scale.setScalar(big);
    } else {
      const big = kind === 'bolt' ? 1.9 : 1;
      add(cyl(0.05 * big, 0.05 * big, 1.1 * big, 6), '#7a4a26', 0, PI / 2);
      add(cone(0.17 * big, 0.38 * big, 4), kind === 'bolt' ? '#7ff6ff' : '#e8eef5', 0.65 * big, PI / 2);
      add(cone(0.16 * big, 0.3 * big, 3), '#e63946', -0.5 * big, PI / 2);
      if (kind === 'bolt') { speed = 30; range = 19; radius = 1.0; pierce = true; thru = true; }
    }
    const x = f.x + ax * 0.9 - az * side, z = f.z + az * 0.9 + ax * side;
    g.position.set(x, 1.05, z); g.rotation.y = Math.atan2(ax, az);
    this.scene.add(g);
    this.shots.push({ x: f.x + ax * 0.3, z: f.z + az * 0.3, dx: ax, dz: az, ox: x - (f.x + ax * 0.3), oz: z - (f.z + az * 0.3), speed, range, dist: 0, dmg: dmg * f.dmgMul, owner: f, g, radius, pierce, thru, hit: new Set(), spin: f.skinV === 'santa' });
    if (sound) this.sfx?.('shot', f);
  }

  inArc(f, x, z, ax, az, range, half) {
    const dx = x - f.x, dz = z - f.z, d = Math.hypot(dx, dz);
    if (d > range + 0.35) return false;
    return d < 1.1 || (dx * ax + dz * az) / d >= Math.cos(half);
  }
  melee(f, ax, az, range, half, dmg, onHit) {
    for (const e of this.enemiesOf(f))
      if (!e.dash?.leap && this.inArc(f, e.x, e.z, ax, az, range, half) && this.hasLOS(f, e)) { this.hurt(e, dmg * f.dmgMul, f); onHit?.(e); }
    for (const s of this.safes) if (this.inArc(f, s.x, s.z, ax, az, range + 0.6, half) && this.hasLOS(f, s)) this.hurtSafe(s, dmg * f.dmgMul, f);
    for (const key of [...this.walls3d.keys()]) {
      const c = key % COLS, r = Math.floor(key / COLS);
      if (this.grid[r][c] === 'C' && this.inArc(f, cellX(c), cellZ(r), ax, az, range, half)) this.hitCrate(key, dmg * f.dmgMul);
    }
  }
  aoe(f, x, z, radius, dmg) {
    for (const s of this.safes) if (Math.hypot(s.x - x, s.z - z) <= radius + 0.7) this.hurtSafe(s, dmg * f.dmgMul, f);
    for (const e of this.enemiesOf(f)) if (Math.hypot(e.x - x, e.z - z) <= radius + 0.3) this.hurt(e, dmg * f.dmgMul, f);
    for (const key of [...this.walls3d.keys()]) {
      const c = key % COLS, r = Math.floor(key / COLS);
      if (this.grid[r][c] === 'C' && Math.hypot(cellX(c) - x, cellZ(r) - z) <= radius) this.hitCrate(key, dmg * f.dmgMul);
    }
  }

  /* sahə partlayışı: zərər + geri itələmə */
  burst(f, x, z, radius, dmg, knock, color) {
    const near = this.enemiesOf(f).filter(e => !e.dash?.leap && Math.hypot(e.x - x, e.z - z) <= radius + 0.3);
    this.aoe(f, x, z, radius, dmg);
    for (const e of near) if (e.alive && knock) {
      const d = Math.hypot(e.x - x, e.z - z) || 1;
      this.moveFighter(e, (e.x - x) / d * knock, (e.z - z) / d * knock);
    }
    this.shockwave(x, z, radius, color);
  }

  /* qövslə atılan qarğıdalı: divarların üstündən uçur */
  lob(f, x, z) {
    const hyper = f.hyperT > 0, col = hyper ? '#b14cff' : '#ffd21f';
    const g = new THREE.Group();
    const add = (geo, color, y) => { const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color })); m.position.y = y; g.add(m); return m; };
    add(sph(0.26, 10, 8), col, 0).scale.set(1, 1.9, 1);
    for (const y of [-0.22, 0, 0.22]) add(tor(y ? 0.2 : 0.26, 0.035), hyper ? '#e7b0ff' : '#fff08a', y).rotation.x = PI / 2;
    add(cone(0.27, 0.45, 6), '#4c9d2a', -0.4).rotation.x = PI;
    g.position.set(f.x, 1.4, f.z);
    this.scene.add(g);
    this.lobs.push({ f, g, x0: f.x, z0: f.z, x1: clamp(x, -HW + 0.3, HW - 0.3), z1: clamp(z, -HH + 0.3, HH - 0.3), t: 0, dur: f.def.lob.time, radius: f.def.lob.radius * (hyper ? f.def.hyper.radius : 1), dmg: 1420, color: col });
    this.sfx?.('shot', f);
  }

  addZone(kind, f, x, z, radius, life) {
    const color = kind === 'field' ? '#ffd21f' : '#9fe0ff', g = new THREE.Group();
    const flat = (geo, c, o, y) => { geo.rotateX(-PI / 2); const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: o, depthWrite: false })); m.position.y = y; g.add(m); };
    flat(new THREE.CircleGeometry(radius, 36), color, 0.3, 0.06);
    flat(new THREE.RingGeometry(radius - 0.14, radius, 40), color, 0.95, 0.07);
    for (let i = 0; i < 14; i++) {
      const a = i * 2.4, r = radius * (0.25 + (i % 4) * 0.2);
      const m = new THREE.Mesh(kind === 'field' ? cone(0.16, 0.8, 5) : new THREE.OctahedronGeometry(0.16), new THREE.MeshBasicMaterial({ color: kind === 'field' ? (i % 2 ? '#69b832' : '#ffd21f') : '#e8f8ff' }));
      m.position.set(Math.cos(a) * r, kind === 'field' ? 0.4 : 0.18, Math.sin(a) * r);
      g.add(m);
    }
    g.position.set(x, 0, z);
    this.scene.add(g);
    this.zones.push({ kind, team: f.team, x, z, radius, t: life, g, pop: 0 });
  }

  /* 5 saniyəlik alov: hər saniyə 500 zərər (super dolumuna sayılmır) */
  addFire(f, x, z) {
    const radius = 1.65, g = new THREE.Group();
    const geo = new THREE.CircleGeometry(radius, 30); geo.rotateX(-PI / 2);
    const base = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: '#f97316', transparent: true, opacity: 0.32, depthWrite: false }));
    base.position.y = 0.065; g.add(base);
    const flames = [[0, 0, 2.1], [-0.85, 0.5, 1.4], [0.9, 0.35, 1.5], [0.1, -0.85, 1.3]].map(([ox, oz, s]) => {
      const sp = fxSprite('f_fire', s); sp.position.set(ox, s * 0.45, oz); sp.userData.s = s; g.add(sp); return sp;
    });
    g.position.set(x, 0, z);
    this.scene.add(g);
    this.zones.push({ kind: 'fire', f, team: f.team, x, z, radius, t: 5, g, flames, tick: 0, pop: 0 });
  }

  updateThrown(dt) {
    for (let i = this.lobs.length - 1; i >= 0; i--) {
      const l = this.lobs[i];
      l.t += dt;
      const k = Math.min(1, l.t / l.dur);
      l.g.position.set(l.x0 + (l.x1 - l.x0) * k, 1.2 + Math.sin(k * PI) * 3.6, l.z0 + (l.z1 - l.z0) * k);
      l.g.rotation.x = k * 11;
      if (k < 1) continue;
      this.scene.remove(l.g); this.lobs.splice(i, 1);
      this.burst(l.f, l.x1, l.z1, l.radius, l.dmg, l.knock ?? 0.35, l.color);
      if (l.burn) this.addBurn(l.f, l.x1, l.z1, l.radius, l.burn, 2.5);
      this.spark(l.x1, 0.5, l.z1, l.color, 10);
      if (this.over) return;
    }
    for (let i = this.zones.length - 1; i >= 0; i--) {
      const z = this.zones[i];
      z.t -= dt; z.pop -= dt;
      if (this.stepGadgetZone(z, i, dt)) { if (this.over) return; continue; }
      if (z.kind === 'fire') {
        z.flames.forEach((sp, k) => { const h = 1 + Math.sin(this.time * 11 + k * 2) * 0.12; sp.scale.set(sp.userData.s * (2 - h), sp.userData.s * h, 1); });
        z.tick += dt;
        if (z.tick >= 0.999) {
          z.tick -= 1;
          this.noCharge = true;
          this.aoe(z.f, z.x, z.z, z.radius - 0.3, 500);
          this.noCharge = false;
          if (this.over) return;
        }
      }
      if (z.t <= 0) { this.scene.remove(z.g); this.zones.splice(i, 1); continue; }
      if (z.kind === 'fire') continue;
      const show = z.pop <= 0;
      if (show) z.pop = 0.5;
      for (const f of this.fighters) {
        if (!f.alive || Math.hypot(f.x - z.x, f.z - z.z) > z.radius) continue;
        if (z.kind === 'field' && f.team === z.team && f.hp < f.maxHp) {
          f.hp = Math.min(f.maxHp, f.hp + 450 * dt);
          if (show && f.isPlayer) this.floater('+225', 'heal', f.x, f.z);
        } else if (z.kind === 'ice' && f.team !== z.team) { f.slowT = Math.max(f.slowT, 0.2); f.slipT = 0.2; }
      }
    }
  }

  breakTile(key) {
    const c = key % COLS, r = Math.floor(key / COLS), m = this.walls3d.get(key);
    if (!m) return;
    this.scene.remove(m); this.walls3d.delete(key); this.grid[r][c] = '.';
    this.spark(cellX(c), 0.8, cellZ(r), '#c98a45', 14);
  }
  hitCrate(key, dmg) {
    const c = key % COLS, r = Math.floor(key / COLS);
    const hp = (this.crateHp.get(key) ?? 2400) - dmg;
    this.crateHp.set(key, hp);
    this.spark(cellX(c), 1.1, cellZ(r), '#d99a55', 4);
    if (hp > 0) return;
    this.breakTile(key);
    if (this.mode === 'showdown') this.addPickup('cube', cellX(c), cellZ(r), cellX(c), cellZ(r));
  }

  hurt(t, amount, src) {
    if (!t.alive || this.over) return;
    const crit = src && Math.random() < 0.1;
    this.lastCrit = !!crit;
    if (crit) amount *= 1.3;
    if (src?.hyperT > 0) amount *= src.def.hyper.dmg;
    if (t.hyperT > 0) amount *= t.def.hyper.taken ?? 1;
    amount = Math.round(this.absorb(t, Math.round(amount)));
    t.hp -= amount; t.flash = 0.16; t.lastCombat = t.revealT = this.time;
    if (src) {
      src.lastCombat = this.time;
      this.charge(src, amount);
      if (src.isPlayer) this.stats.damage += Math.min(amount, t.hp + amount);
    }
    const mine = t.isPlayer || src?.isPlayer;
    if (mine || !src) this.floater(`-${amount}`, t.isPlayer ? 'hurt' : 'dmg', t.x + rand(-0.4, 0.4), t.z);
    if (crit && mine) this.floater('KRİTİK!', 'crit', t.x + rand(-0.3, 0.3), t.z, 1.9);
    if (mine) this.sfx?.('hit', t);
    if (t.hp <= 0) this.kill(t, src);
  }

  charge(f, amount) {
    if (this.noCharge) return;
    f.super = Math.min(1, f.super + amount / f.def.superNeed);
    if (f.hyperT <= 0 && f.level >= HYPER_LEVEL) f.hyper = Math.min(1, f.hyper + amount / (f.def.superNeed * 2.2));
  }
  /* Aksesuar: canın 30%-i və tam sursat (döyüşdə 3 dəfə) */
  useGadget(f) {
    if (f.level < GADGET_LEVEL || !f.alive || f.gadget < 1 || f.gadgetCd > 0 || this.intro > 0 || this.over) return false;
    const own = BRAWLER_GADGETS[f.id];
    if (own && !this.brawlerGadget(f)) return false;
    f.gadget--; f.gadgetCd = f.gadgetMax = own ? own.cd : 5;
    if (own) return true;
    if (f.id === 'corn') {
      this.addZone('field', f, f.x, f.z, 3.2, 5);
      if (f.isPlayer) this.sfx?.('gem', f);
      return true;
    }
    if (f.id === 'krox') {
      f.anim = { t: 0, dur: 0.5 }; f.spinV = 0.45;
      const near = this.enemiesOf(f).filter(e => Math.hypot(e.x - f.x, e.z - f.z) <= 3.7);
      this.burst(f, f.x, f.z, 3.4, 1200, 2.1, '#bfeaff');
      for (const e of near) e.slowT = 2;
      this.addZone('ice', f, f.x, f.z, 3.4, 4);
      if (f.isPlayer) this.sfx?.('swing', f);
      return true;
    }
    const heal = Math.round(Math.min(f.maxHp - f.hp, f.maxHp * 0.3));
    f.hp += heal; f.ammo = 3; f.reloadP = 0;
    this.shockwave(f.x, f.z, 1.5, '#7dff7d'); this.spark(f.x, 1.4, f.z, '#8dff8d', 12);
    if (f.isPlayer) { this.floater(`+${heal}`, 'heal', f.x, f.z, 3); this.sfx?.('gem', f); }
    return true;
  }
  /* Hiperşarj: hər karakterin öz gücü (HYPERS), bənövşəyi aura */
  useHyper(f) {
    if (f.level < HYPER_LEVEL || !f.alive || f.hyper < 1 || f.hyperT > 0 || this.intro > 0 || this.over) return false;
    f.hyper = 0; f.hyperT = f.def.hyper.dur;
    if (!f.aura) { f.aura = fxSprite('f_aura', 2.7); f.aura.material.opacity = 0.78; f.holder.add(f.aura); }
    f.aura.visible = true;
    f.ring.material.color.set('#e04cff'); f.ring.scale.set(1.35, 1.35, 1.35);
    this.shockwave(f.x, f.z, 2.6, '#e04cff'); this.spark(f.x, 1.4, f.z, '#f08bff', 20);
    this.floater('HİPERŞARJ!', 'super', f.x, f.z, 3.4); this.sfx?.('super', f);
    return true;
  }
  endHyper(f) { f.hyperT = 0; if (f.aura) f.aura.visible = false; f.ring.material.color.set(this.ringColor(f)); f.ring.scale.set(1, 1, 1); }

  kill(t, src) {
    this.dropShield(t); t.alive = false; t.hp = 0; t.deadT = 0; t.dash = null; t.spin = 0; t.anim = null;
    this.spark(t.x, 1.2, t.z, '#ffffff', 18);
    if (src?.isPlayer) { this.stats.kills++; this.floater('VURULDU!', 'kill', t.x, t.z, 3.2); this.sfx?.('kill', src); }
    if (this.mode === 'gems') {
      for (let i = 0; i < t.gems; i++) this.addPickup('gem', t.x, t.z, t.x + rand(-1.8, 1.8), t.z + rand(-1.8, 1.8));
      t.gems = 0; t.respawn = 4;
    } else if (this.mode === 'heist') {
      t.respawn = 5;
    } else if (this.mode === 'football') {
      t.respawn = 4;
    } else if (this.mode === 'canalma') {
      t.respawn = 3; this.countKill(t, src);
    } else if (this.mode === 'ko') {
      t.respawn = 0; // turun sonunu updateMode yoxlayır
    } else {
      this.addPickup('cube', t.x, t.z, t.x + rand(-1, 1), t.z + rand(-1, 1));
      const left = this.fighters.filter(f => f.alive);
      if (t.isPlayer) this.finish('loss', left.length + 1);
      else if (left.length === 1 && left[0].isPlayer) this.finish('win', 1);
    }
  }

  respawn(f) {
    Object.assign(f, { alive: true, hp: f.maxHp, x: f.sx, z: f.sz, ammo: 3, respawn: 0, lastCombat: this.time });
    f.model.root.rotation.set(0, 0, 0); f.model.root.position.set(0, 0, 0);
    if (f.bot) Object.assign(f.bot, { path: [], state: 'hold', bb: {} });
    this.shockwave(f.x, f.z, 1.4, '#8fe3ff');
  }

  /* ---------- əşyalar (brilyant / güc kubu) ---------- */
  addPickup(kind, x0, z0, x1, z1) {
    const [c, r] = this.freeCellNear(x1, z1);
    if (!this.walkable(toCol(x1), toRow(z1))) { x1 = cellX(c); z1 = cellZ(r); }
    const g = new THREE.Group();
    const geo = kind === 'gem' ? new THREE.OctahedronGeometry(0.34) : rbox(0.46, 0.46, 0.46, 0.08);
    const inner = new THREE.Mesh(geo, new THREE.MeshPhongMaterial({ color: kind === 'gem' ? '#3fd0ff' : '#45e85a', emissive: kind === 'gem' ? '#0b4a78' : '#0d5a1a', shininess: 90, specular: '#ffffff' }));
    const edge = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: '#0d2b4a', side: THREE.BackSide }));
    edge.scale.setScalar(1.16);
    g.add(inner, edge);
    if (kind === 'gem') g.scale.set(1, 1.25, 1);
    g.position.set(x0, 0.6, z0);
    this.scene.add(g);
    this.pickups.push({ kind, x0, z0, x: x1, z: z1, t: 0, g });
  }

  updatePickups(dt) {
    for (let i = this.pickups.length - 1; i >= 0; i--) {
      const p = this.pickups[i];
      p.t += dt;
      const k = Math.min(1, p.t / 0.55);
      p.g.position.set(p.x0 + (p.x - p.x0) * k, 0.55 + Math.sin(k * PI) * 1.8 + (k === 1 ? Math.sin(this.time * 3 + i) * 0.1 : 0), p.z0 + (p.z - p.z0) * k);
      p.g.rotation.y = this.time * 2 + i;
      if (k < 1) continue;
      const f = this.fighters.find(f => f.alive && Math.hypot(f.x - p.x, f.z - p.z) < 1.05);
      if (!f) continue;
      if (p.kind === 'gem') { f.gems++; if (f.isPlayer) this.stats.gems++; }
      else { f.cubes++; const add = Math.round(f.def.hp * 0.1); f.maxHp += add; f.hp += add; f.dmgMul *= 1.08; if (f.isPlayer) this.floater('GÜC +1', 'heal', f.x, f.z); }
      this.spark(p.x, 0.8, p.z, p.kind === 'gem' ? '#8fe9ff' : '#9dff8a', 7);
      if (f.isPlayer) this.sfx?.('gem', f);
      this.scene.remove(p.g);
      this.pickups.splice(i, 1);
    }
  }

  /* ---------- effektlər ---------- */
  spark(x, y, z, color, n) {
    const mat = new THREE.MeshBasicMaterial({ color });
    for (let i = 0; i < n; i++) {
      const m = new THREE.Mesh(this.sparkGeo, mat);
      m.position.set(x, y, z);
      this.scene.add(m);
      const a = Math.random() * PI * 2, v = rand(1.5, 5);
      let vy = rand(1, 5);
      this.fx.push({ m, life: rand(0.25, 0.55), t: 0, step: (e, dt) => {
        vy -= 14 * dt;
        m.position.set(m.position.x + Math.cos(a) * v * dt, Math.max(0.05, m.position.y + vy * dt), m.position.z + Math.sin(a) * v * dt);
        m.scale.setScalar(1 - e.t / e.life);
      } });
    }
  }
  trail(x, z) {
    const m = new THREE.Mesh(this.sparkGeo, new THREE.MeshBasicMaterial({ color: Math.random() < 0.5 ? '#fde047' : '#ffffff' }));
    m.position.set(x, rand(0.3, 1), z);
    this.scene.add(m);
    this.fx.push({ m, life: 0.6, t: 0, own: false, step: (e, dt) => { m.position.y = Math.max(0.05, m.position.y - dt * 0.8); m.scale.setScalar(1 - e.t / e.life); } });
  }
  flatFx(geo, color, x, z, life, step) {
    const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.8, depthWrite: false, side: THREE.DoubleSide }));
    m.position.set(x, 0.2, z);
    this.scene.add(m);
    this.fx.push({ m, life, t: 0, step, own: true });
    return m;
  }
  shockwave(x, z, r, color) {
    const geo = new THREE.RingGeometry(0.75, 1, 36);
    geo.rotateX(-PI / 2);
    this.flatFx(geo, color, x, z, 0.35, e => {
      const k = e.t / e.life;
      e.m.scale.set(r * (0.3 + 0.7 * k), 1, r * (0.3 + 0.7 * k));
      e.m.material.opacity = 0.9 * (1 - k);
    });
  }
  slashFx(f, ax, az, range, arc) {
    const geo = new THREE.RingGeometry(range * 0.55, range, 30, 1, -arc / 2, arc);
    geo.rotateX(-PI / 2); geo.rotateY(-PI / 2);
    const m = this.flatFx(geo, '#fff6d0', f.x, f.z, 0.22, e => {
      e.m.material.opacity = 0.85 * (1 - e.t / e.life);
      e.m.position.set(f.x, 0.9, f.z);
    });
    m.rotation.y = Math.atan2(ax, az);
  }

  /* ---------- əsas dövr ---------- */
  nextRound() {
    this.round++; if (this.mode !== 'football') this.matchLeft = this.matchTime; else this.resetBall(); this.gasR = GAS_MAX; this.intro = 2.4; this.roundMsg = '';
    for (const s of this.shots) this.scene.remove(s.g);
    for (const p of this.pickups) this.scene.remove(p.g);
    for (const l of this.lobs) this.scene.remove(l.g);
    for (const z of this.zones) this.scene.remove(z.g);
    this.shots.length = 0; this.lobs.length = 0; this.zones.length = 0; this.pickups.length = 0; this.timers.length = 0;
    for (const f of this.fighters) {
      this.endHyper(f); this.dropShield(f); f.slowK = 0;
      Object.assign(f, { alive: true, hp: f.maxHp, x: f.sx, z: f.sz, y: 0, ix: 0, iz: 0, ammo: 3, reloadP: 0, cool: 0, gadget: 3, gadgetCd: 0, stunT: 0, stealthT: 0, boostT: 0, nextBonus: 0, slowT: 0, slipT: 0, spinV: 0, dash: null, spin: 0, anim: null, deadT: 0, respawn: 0, lastCombat: -9, yaw: f.sx < 0 ? PI / 2 : -PI / 2 });
      f.model.root.rotation.set(0, f.yaw, 0); f.model.root.position.set(0, 0, 0);
      f.holder.visible = true;
      if (f.bot) Object.assign(f.bot, { path: [], state: 'hold', bb: {}, goal: null, roam: null, nextFire: 0 });
    }
    this.camPos = { x: this.player.x, z: this.player.z };
  }

  update(dt) {
    if (this.snow) for (const s of this.snow) {
      s.m.position.y -= s.v * dt; s.m.position.x += Math.sin(s.m.position.y * 2 + s.v * 9) * dt * 0.4;
      if (s.m.position.y < 0) s.m.position.y = 9;
    }
    this.gasFx?.update(this.gasR, this.time);
    if (this.over) { this.updateFx(dt); this.fighters.forEach(f => this.syncModel(f, dt)); return; }
    this.time += dt;
    if (this.intro > 0) this.intro -= dt;
    if (this.breakT > 0 && (this.breakT -= dt) <= 0) { if (this.endResult) return this.finish(this.endResult); this.nextRound(); }
    const live = this.intro <= 0 && this.breakT <= 0;

    for (let i = this.timers.length - 1; i >= 0; i--) {
      const t = this.timers[i];
      if (!t) continue;
      t.t -= dt;
      if (t.t <= 0) { this.timers.splice(i, 1); t.fn(); }
    }

    for (const f of this.fighters) {
      if (!f.alive) {
        f.deadT += dt;
        if (f.respawn > 0 && (f.respawn -= dt) <= 0) this.respawn(f);
        this.syncModel(f, dt);
        continue;
      }
      const ox = f.x, oz = f.z;
      if (live) this.stepFighter(f, dt);
      f.vx = (f.x - ox) / Math.max(dt, 1e-3); f.vz = (f.z - oz) / Math.max(dt, 1e-3);
      this.syncModel(f, dt);
      if (this.over) return;
    }
    if (live) {
      this.updateShots(dt);
      this.updateThrown(dt);
      this.updatePickups(dt);
      this.updateMode(dt);
    }
    if (this.ball) this.syncBall(dt);
    this.updateFx(dt);
    this.updateCamera(dt);
    this.updateBushes();
  }

  stepTimers(f, dt) {
    f.stunT = Math.max(0, (f.stunT || 0) - dt);
    f.stealthT = Math.max(0, (f.stealthT || 0) - dt);
    f.boostT = Math.max(0, (f.boostT || 0) - dt);
    if (f.buffT > 0 && (f.buffT -= dt) <= 0) { f.dmgMul /= f.buffK; f.buffT = 0; }
  }
  stepFighter(f, dt) {
    f.cool = Math.max(0, f.cool - dt);
    f.face = Math.max(0, f.face - dt);
    f.gadgetCd = Math.max(0, f.gadgetCd - dt);
    if (f.shield > 0 && (f.shieldT -= dt) <= 0) this.dropShield(f);
    this.stepTimers(f, dt);
    f.slowT = Math.max(0, f.slowT - dt); if (!f.slowT) f.slowK = 0; f.slipT = Math.max(0, f.slipT - dt);
    if (f.hyperT > 0 && (f.hyperT -= dt) <= 0) this.endHyper(f);
    if (f.ammo < 3) { f.reloadP += dt / (f.def.reload * (f.hyperT > 0 ? f.def.hyper.reload ?? 1 : 1)); if (f.reloadP >= 1) { f.ammo++; f.reloadP = 0; } }
    if (this.time - f.lastCombat > 3 && f.hp < f.maxHp) {
      const heal = Math.min(f.maxHp - f.hp, f.maxHp * 0.13 * dt);
      f.hp += heal; f.regen += heal;
      if (f.isPlayer && (f.regen >= f.maxHp * 0.13 || (f.hp >= f.maxHp && f.regen > 50))) { this.floater(`+${Math.round(f.regen)}`, 'heal', f.x, f.z); f.regen = 0; }
    } else f.regen = 0;

    let mx = 0, mz = 0;
    const ctl = f.ctl || (f.isPlayer ? this.input : null);
    if (ctl) {
      mx = ctl.mx; mz = ctl.mz;
    } else {
      [mx, mz] = this.botStep(f, dt);
    }
    if (f.stunT > 0) mx = mz = 0;
    const len = Math.hypot(mx, mz);
    if (len > 1) { mx /= len; mz /= len; }

    if (f.dash) {
      const d = f.dash;
      d.t -= dt;
      if (d.leap) {
        const k = clamp(1 - d.t / d.dur, 0, 1);
        f.x = d.x0 + (d.x1 - d.x0) * k; f.z = d.z0 + (d.z1 - d.z0) * k; f.y = Math.sin(k * PI) * 3.2;
      } else {
        if (d.breaks) {
          const c = toCol(f.x + d.dx * 0.9), r = toRow(f.z + d.dz * 0.9), t = this.tile(c, r);
          if (c >= 0 && c < COLS && r >= 0 && r < ROWS && (t === 'W' || t === 'C' || t === 'R')) this.breakTile(r * COLS + c);
        }
        this.moveFighter(f, d.dx * d.speed * dt, d.dz * d.speed * dt);
        if (d.hit) for (const s of this.safes) if (s.team !== f.team && !d.hit.has(s) && Math.hypot(s.x - f.x, s.z - f.z) < 1.9) { d.hit.add(s); this.hurtSafe(s, d.dmg * f.dmgMul, f); }
        if (d.hit) for (const e of this.enemiesOf(f)) if (!d.hit.has(e) && Math.hypot(e.x - f.x, e.z - f.z) < 1.6) {
          d.hit.add(e); this.hurt(e, d.dmg * f.dmgMul, f);
          if (e.alive) this.moveFighter(e, d.dx * 2, d.dz * 2);
        }
      }
      if (d.t <= 0) { f.dash = null; f.y = 0; d.end?.(); }
    } else {
      const sp = f.speed * (f.boostT > 0 ? 1.35 : 1) * (f.spin > 0 ? 1.15 : 1) * (f.hyperT > 0 ? f.def.hyper.speed ?? 1 : 1) * (f.slowT > 0 ? f.slowK || 0.65 : 1);
      const wx = len > 0.05 ? mx * sp : 0, wz = len > 0.05 ? mz * sp : 0;
      // buz üstündə sürət tədricən dəyişir (sürüşmə)
      const grip = (this.mode === 'ko' && onIce(f.x, f.z)) || f.slipT > 0 ? Math.min(1, dt * 3.2) : 1;
      // Santa Foxlen qaçanda qar və qızılı parıltı izi
      if (f.skinV === 'santa' && len > 0.05 && (f.trailT -= dt) <= 0) { f.trailT = 0.07; this.trail(f.x - mx * 0.6 + rand(-0.3, 0.3), f.z - mz * 0.6 + rand(-0.3, 0.3)); }
      f.ix += (wx - f.ix) * grip; f.iz += (wz - f.iz) * grip;
      if (Math.abs(f.ix) + Math.abs(f.iz) > 0.05) this.moveFighter(f, f.ix * dt, f.iz * dt);
    }
    f.walk += ((len > 0.05 && !f.dash ? 1 : 0) - f.walk) * Math.min(1, dt * 12);
    if (f.spin > 0) {
      f.spin -= dt; f.spinTick -= dt; f.revealT = f.lastCombat = this.time;
      if (f.spinTick <= 0) { const sr = 3.2 * (f.hyperT > 0 ? f.def.hyper.range ?? 1 : 1); f.spinTick = 0.24; this.aoe(f, f.x, f.z, sr, 390); this.shockwave(f.x, f.z, sr, '#fff1c4'); }
    }

    if (ctl) {
      const i = ctl;
      if (i.fire && (f.ammo >= 1 || this.ball?.carrier === f)) this.attack(f, i.aimX, i.aimZ, Math.hypot(i.tx - f.x, i.tz - f.z));
      if (i.fire || i.aiming) f.yaw = Math.atan2(i.aimX, i.aimZ);
      else if (f.face <= 0 && len > 0.05) f.yaw = Math.atan2(mx, mz);
    } else if (f.face <= 0 && len > 0.05) f.yaw = Math.atan2(mx, mz);
  }

  syncModel(f, dt) {
    const m = f.model, root = m.root;
    f.holder.position.set(f.x, 0, f.z);
    if (f.aura) {
      f.aura.visible = f.alive && f.hyperT > 0;
      const k = 2.7 * (1 + Math.sin(this.time * 12) * 0.08);
      f.aura.scale.set(k, k, 1); f.aura.position.y = 1.2 + f.y;
    }
    if (!f.alive) {
      const k = Math.min(1, f.deadT / 0.45);
      root.rotation.x = -k * 1.45;
      root.position.y = f.deadT > 0.7 ? -(f.deadT - 0.7) * 1.6 : Math.sin(k * PI) * 0.7;
      f.holder.visible = f.deadT < 1.4;
      f.ring.visible = false;
      return;
    }
    f.ring.visible = true;
    f.holder.visible = f.isPlayer || this.canSee(this.player, f);
    fadeModel(m, f.stealthT > 0 && f.team === this.player.team ? 0.4 : this.inBush(f) && f.team === this.player.team ? 0.62 : 1);
    let d = f.yaw - root.rotation.y;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    root.rotation.y += d * Math.min(1, dt * 18 || 1);
    root.position.y = f.y;
    if (f.spinV > 0) { f.spinV -= dt; root.rotation.y = f.yaw + (1 - Math.max(0, f.spinV) / 0.45) * PI * 2; }
    let attack = -1;
    if (f.anim) { f.anim.t += dt; attack = f.anim.t / f.anim.dur; if (attack >= 1) { f.anim = null; attack = -1; } }
    animateModel(m, this.time + f.team, dt, { walk: f.walk, attack, spin: f.spin > 0 });
    f.flash = Math.max(0, f.flash - dt);
    flashModel(m, f.flash > 0 ? 0.55 : 0);
  }

  updateShots(dt) {
    for (let i = this.shots.length - 1; i >= 0; i--) {
      const s = this.shots[i];
      let dead = false;
      const n = Math.max(1, Math.ceil(s.speed * dt / 0.4));
      for (let k = 0; k < n && !dead; k++) {
        const step = s.speed * dt / n;
        s.x += s.dx * step; s.z += s.dz * step; s.dist += step;
        const c = toCol(s.x), r = toRow(s.z), t = this.tile(c, r);
        const cover = this.zones.find(z => z.kind === 'cover' && z.team !== s.owner.team && z.hp > 0 && Math.hypot(z.x - s.x, z.z - s.z) < z.radius);
        if (cover && !s.thru) { cover.hp -= s.dmg; dead = true; this.spark(s.x, 1, s.z, '#cfd6e0', 4); }
        else if (Math.abs(s.x) > HW || Math.abs(s.z) > HH) dead = true;
        else if (t === 'S') {
          const safe = this.safes.find(o => o.c === c && o.r === r);
          if (safe && safe.team !== s.owner.team && !s.hit.has(safe)) {
            s.hit.add(safe); this.hurtSafe(safe, s.dmg, s.owner); this.spark(s.x, 1.1, s.z, '#ffe27a', 5);
            if (!s.pierce) dead = true;
            if (this.over) return;
          }
        }
        else if (!s.thru && (t === 'W' || t === 'C' || t === 'R' || t === 'K')) {
          if (t === 'C') this.hitCrate(r * COLS + c, s.dmg);
          else this.spark(s.x, 1, s.z, '#f0d29a', 3);
          dead = true;
        }
        for (const e of this.enemiesOf(s.owner)) {
          if (dead) break;
          if (s.hit.has(e) || e.dash?.leap || Math.hypot(e.x - s.x, e.z - s.z) > s.radius) continue;
          s.hit.add(e);
          this.hurt(e, s.dmg, s.owner);
          this.spark(s.x, 1.1, s.z, '#ffe27a', 5);
          const next = s.bounce > 0 && this.enemiesOf(s.owner).filter(o => !s.hit.has(o) && Math.hypot(o.x - e.x, o.z - e.z) < 4.5)
            .sort((a, b) => Math.hypot(a.x - e.x, a.z - e.z) - Math.hypot(b.x - e.x, b.z - e.z))[0];
          if (next) { // qövs növbəti rəqibə sıçrayır
            const l = Math.hypot(next.x - s.x, next.z - s.z) || 1;
            s.dx = (next.x - s.x) / l; s.dz = (next.z - s.z) / l; s.ox = s.oz = 0; s.bounce--; s.dist = 0; s.range = 5.5;
            s.g.rotation.y = Math.atan2(s.dx, s.dz);
          } else if (!s.pierce) dead = true;
          if (this.over) return;
        }
        if (s.dist >= s.range) dead = true;
        if (dead && s.splash) { this.burst(s.owner, s.x, s.z, s.splash, 500, 0.3, '#ffb020'); s.splash = 0; }
      }
      // mərmi silahın ucundan çıxır, sonra nişan xəttinə yaxınlaşır
      const fade = Math.max(0, 1 - s.dist / 3);
      s.g.position.set(s.x + s.ox * fade, 1.05, s.z + s.oz * fade);
      if (s.spin) s.g.rotation.y += dt * 14;
      if (dead) { this.scene.remove(s.g); this.shots.splice(i, 1); }
    }
  }

  updateFx(dt) {
    for (let i = this.fx.length - 1; i >= 0; i--) {
      const e = this.fx[i];
      e.t += dt;
      if (e.t >= e.life) {
        this.scene.remove(e.m);
        if (e.own) { e.m.geometry.dispose(); e.m.material.dispose(); }
        this.fx.splice(i, 1);
      } else e.step(e, dt);
    }
  }

  /* ---------- rejim qaydaları ---------- */
  updateMode(dt) {
    if (this.mode === 'gems') {
      this.gemT -= dt;
      const loose = this.pickups.filter(p => p.kind === 'gem').length;
      if (this.gemT <= 0 && loose < 12) {
        this.gemT = 7;
        const a = Math.random() * PI * 2, d = rand(1.6, 3.2);
        this.addPickup('gem', 0, 0, Math.cos(a) * d, Math.sin(a) * d);
      }
      const sum = t => this.fighters.filter(f => f.team === t).reduce((a, f) => a + f.gems, 0);
      this.score = [sum(0), sum(1)];
      const lead = this.score[0] >= 10 && this.score[0] > this.score[1] ? 0 : this.score[1] >= 10 && this.score[1] > this.score[0] ? 1 : -1;
      if (lead < 0) this.countdown = null;
      else if (!this.countdown || this.countdown.team !== lead) this.countdown = { team: lead, t: 15 };
      else if ((this.countdown.t -= dt) <= 0) return this.finish(lead === 0 ? 'win' : 'loss');
      this.matchLeft -= dt;
      if (this.matchLeft <= 0) this.finish(this.score[0] > this.score[1] ? 'win' : this.score[0] < this.score[1] ? 'loss' : 'draw');
    } else if (this.mode === 'heist') {
      for (const s of this.safes) { s.shake = Math.max(0, s.shake - dt); const k = 1 + s.shake * 0.45; s.mesh.scale.set(k, 2 - k, k); }
      this.matchLeft -= dt;
      if (this.matchLeft <= 0) { const a = this.safes[0].hp, b = this.safes[1].hp; this.finish(a > b ? 'win' : a < b ? 'loss' : 'draw'); }
    } else if (this.mode === 'ko') {
      this.matchLeft -= dt;
      this.updateGas(dt, 40, 0.7, 75);
      if (this.over) return;
      const alive = t => this.fighters.filter(f => f.team === t && f.alive);
      const a = alive(0), b = alive(1);
      if (a.length && b.length && this.matchLeft > 0) return;
      const hp = l => l.reduce((s, f) => s + f.hp / f.maxHp, 0);
      const winner = a.length !== b.length ? (a.length > b.length ? 0 : 1) : hp(a) > hp(b) ? 0 : hp(b) > hp(a) ? 1 : -1;
      if (winner >= 0) this.wins[winner]++;
      if (this.wins[0] >= 2) return this.finish('win');
      if (this.wins[1] >= 2) return this.finish('loss');
      if (this.round >= 5) return this.finish(this.wins[0] > this.wins[1] ? 'win' : this.wins[0] < this.wins[1] ? 'loss' : 'draw');
      this.roundMsg = winner === 0 ? 'TUR BİZİMDİR!' : winner === 1 ? 'TUR RƏQİBİNDİR!' : 'TUR HEÇ-HEÇƏ';
      this.breakT = 2.2;
      this.aimMesh.visible = false;
    } else if (sportModes(this.mode)) {
      if (this.mode === 'football') this.updateBall(dt);
      if (this.over || this.breakT > 0) return;
      this.matchLeft -= dt;
      if (this.matchLeft <= 0) this.finish(this.score[0] > this.score[1] ? 'win' : this.score[0] < this.score[1] ? 'loss' : 'draw');
    } else {
      this.matchLeft -= dt;
      this.updateGas(dt, 20, 0.32, 100);
    }
  }
  /* dairəvi qaz: start saniyədən sonra daralır, late-dən sonra hamıya zərər artır */
  updateGas(dt, start, speed, late) {
    const elapsed = this.matchTime - this.matchLeft;
    if (elapsed > start) this.gasR = Math.max(GAS_MIN, GAS_MAX - (elapsed - start) * speed);
    this.gasT = (this.gasT || 0) - dt;
    if (this.gasT > 0) return;
    this.gasT = 0.5;
    const extra = elapsed > late ? (elapsed - late) * 12 : 0;
    for (const f of this.fighters) if (f.alive && (this.inGas(f.x, f.z) || extra)) { this.hurt(f, (this.inGas(f.x, f.z) ? 380 : 0) + extra, null); if (this.over) return; }
  }
  inGas(x, z, pad = 0) {
    return this.gasMode && this.gasR < GAS_MAX && Math.hypot(x, z) > this.gasR - pad;
  }

  finish(result, rank) {
    if (this.over) return;
    this.over = true;
    this.aimMesh.visible = false;
    this.onEnd({ result, rank, mode: this.mode, friendly: this.friendly });
  }

  updateCamera(dt) {
    const cam = this.camera, asp = innerWidth / innerHeight;
    cam.aspect = asp; cam.updateProjectionMatrix();
    const zoom = clamp(1.45 / asp, 1, 1.9);
    // nakautda oyunçu vurulanda kamera komanda yoldaşını izləyir
    const focus = !this.player.alive && this.mode === 'ko' ? this.fighters.find(f => f.team === this.myTeam && f.alive) || this.player : this.player;
    const view = 6.2 * asp * zoom; // ekranın yerdəki yarım eni: oyunçu kənarda da görünsün
    const tx = HW + 2 > view ? clamp(focus.x, -HW - 2 + view, HW + 2 - view) : 0;
    const tz = clamp(focus.z, -HH + 5, HH - 4.5);
    const k = Math.min(1, dt * 7);
    this.camPos.x += (tx - this.camPos.x) * k; this.camPos.z += (tz - this.camPos.z) * k;
    cam.position.set(this.camPos.x, 16.5 * zoom, this.camPos.z + 11.5 * zoom);
    cam.lookAt(this.camPos.x, 0, this.camPos.z);
    const i = this.input, p = this.player, a = this.aimMesh;
    a.visible = p.alive && (i.aiming || i.fire);
    a.position.x = p.x; a.position.z = p.z; a.rotation.y = Math.atan2(i.aimX, i.aimZ);
    if (p.def.lob) {
      const d = clamp(Math.hypot(i.tx - p.x, i.tz - p.z), 1.5, p.def.range);
      a.position.x += i.aimX * d; a.position.z += i.aimZ * d;
    }
    a.material.color.set(p.ammo >= 1 ? '#ffffff' : '#ff5050');
  }

  updateBushes() {
    const p = this.player;
    for (const [key, m] of this.bushes) {
      const near = p.alive && Math.hypot(cellX(key % COLS) - p.x, cellZ(Math.floor(key / COLS)) - p.z) < 2.3;
      m.material = near ? this.bushFade : this.bushMat;
    }
  }

  dispose() {
    this.scene.traverse(o => {
      o.geometry?.dispose();
      const m = o.material;
      if (m) { m.map?.dispose(); m.dispose(); }
    });
  }
}

/* =====================================================================
   4. BOT AI — 3 qat: Blackboard → Utility AI → FSM + Steering
   ===================================================================== */
Object.assign(Battle.prototype, {
  /* A* (8 istiqamət, küncdən kəsmə yoxdur) */
  findPath(x0, z0, x1, z1) {
    const [sc, sr] = this.freeCellNear(x0, z0), [gc, gr] = this.freeCellNear(x1, z1);
    const start = sr * COLS + sc, goal = gr * COLS + gc;
    const g = new Map([[start, 0]]), from = new Map(), open = new Map([[start, 0]]), closed = new Set();
    while (open.size) {
      let cur = -1, best = 1e9;
      for (const [k, f] of open) if (f < best) { best = f; cur = k; }
      if (cur === goal) break;
      open.delete(cur); closed.add(cur);
      const c = cur % COLS, r = Math.floor(cur / COLS);
      for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
        if (!dr && !dc) continue;
        const nc = c + dc, nr = r + dr, key = nr * COLS + nc;
        if (!this.walkable(nc, nr) || closed.has(key)) continue;
        if (dr && dc && (!this.walkable(c + dc, r) || !this.walkable(c, r + dr))) continue;
        const cost = g.get(cur) + (dr && dc ? 1.414 : 1) + (this.inGas(cellX(nc), cellZ(nr)) ? 4 : 0);
        if (cost >= (g.get(key) ?? 1e9)) continue;
        g.set(key, cost); from.set(key, cur);
        open.set(key, cost + Math.hypot(nc - gc, nr - gr));
      }
    }
    const path = [];
    for (let k = goal; k !== start && from.has(k); k = from.get(k)) path.unshift({ x: cellX(k % COLS), z: cellZ(Math.floor(k / COLS)) });
    return path;
  },

  /* 1-ci və 2-ci qat: sensor + faydalılıq balları (hər 100–200 ms) */
  botThink(f) {
    const b = f.bot, bb = b.bb, P = this.P, now = this.time, def = f.def;
    const dist = o => Math.hypot(o.x - f.x, o.z - f.z);
    let target = null, best = -1e9;
    for (const e of this.enemiesOf(f)) {
      const d = dist(e);
      if (d > 15 || !this.canSee(f, e)) continue;
      const score = -d + (1 - e.hp / e.maxHp) * 6 + (this.hasLOS(f, e) ? 4 : 0) + (e === bb.target ? 1.5 : 0) + (this.mode === 'gems' ? e.gems * 0.5 : 0);
      if (score > best) { best = score; target = e; }
    }
    if (target && target !== bb.target) b.seenAt = now + rand(...P.react);
    bb.target = target;
    if (!target && (this.mode === 'ko' || sportModes(this.mode))) { const e = this.enemiesOf(f)[0]; if (e && !this.inBush(e)) bb.lastSeen = { x: e.x, z: e.z, t: now }; }
    bb.los = !!target && this.hasLOS(f, target);
    if (target) bb.lastSeen = { x: target.x, z: target.z, t: now };
    const d = target ? dist(target) : 99, hp = f.hp / f.maxHp, rich = this.mode === 'gems' && f.gems >= 5;

    // məqsəd əşyası
    let obj = null, objVal = 0;
    const consider = (p, value) => {
      const v = value * (1 - dist(p) / 45);
      if (v > objVal) { objVal = v; obj = p; }
    };
    for (const p of this.pickups) consider(p, p.kind === 'gem' ? 1.0 : 0.85);
    if (this.mode === 'showdown' && d > 7)
      for (const key of this.walls3d.keys()) {
        const c = key % COLS, r = Math.floor(key / COLS);
        if (this.grid[r][c] === 'C') consider({ x: cellX(c), z: cellZ(r), crate: true }, 0.6);
      }
    // yaxınlıqdakı kol
    bb.bush = null;
    if (!target && P.bush > 0) for (const key of this.bushes.keys()) {
      const p = { x: cellX(key % COLS), z: cellZ(Math.floor(key / COLS)) };
      if (dist(p) < def.range * 0.8 && dist(p) > 2 && Math.random() < 0.06) { bb.bush = p; break; }
    }

    const U = {
      retreat: ((1 - hp) * 0.9 + (d < 5 ? 0.25 : 0)) * (hp > 0.65 ? 0.4 : 1) + (rich ? 0.45 : 0),
      objective: obj ? objVal * (0.4 + 0.6 * hp) * (d < 4 ? 0.7 : 1) : 0,
      siege: this.mode === 'heist' ? (d < 6 ? 0.3 : b.lane < 0 && now - this.safes[f.team].hitT < 3 ? 0 : 0.8) * (0.5 + 0.5 * hp) : 0,
      defend: this.mode === 'heist' && b.lane < 0 && now - this.safes[f.team].hitT < 3 ? 0.85 : 0,
      attack: target ? (0.4 + 0.35 * Math.min(1, f.ammo / 3)) * (1 + 0.4 * (1 - target.hp / target.maxHp)) * (0.5 + 0.5 * hp) * (d < def.range * 1.6 ? 1.15 : 0.8)
        : bb.lastSeen && now - bb.lastSeen.t < 2.5 ? 0.32 : 0,
      bush: bb.bush && f.ammo >= 2 ? 0.65 * P.bush : 0,
      hold: 0.25,
      gas: this.inGas(f.x, f.z, 1.6) ? 2 : 0
    };
    if (U[b.state] !== undefined && U[b.state] > 0) U[b.state] += 0.1; // histerezis
    b.state = Object.keys(U).reduce((a, k) => U[k] > U[a] ? k : a, 'hold');

    let goal;
    const plan = this.mode === 'football' && this.footballPlan(f, target);
    if (plan) { b.state = plan.state; goal = plan.goal; }
    else if (b.state === 'retreat') {
      const threat = target || bb.lastSeen || { x: 0, z: 0 };
      let bs = -1e9;
      for (let i = 0; i < 14; i++) {
        const a = i / 14 * PI * 2, p = { x: f.x + Math.cos(a) * 5.5, z: f.z + Math.sin(a) * 5.5 };
        if (!this.walkable(toCol(p.x), toRow(p.z))) continue;
        const sc = Math.hypot(p.x - threat.x, p.z - threat.z) + (this.hasLOS(p, threat) ? 0 : 3) + (this.tileAt(p.x, p.z) === 'B' ? 1.5 : 0)
          - (this.inGas(p.x, p.z, 2) ? 12 : 0) - (rich ? Math.abs(p.x - f.sx) * 0.3 : 0);
        if (sc > bs) { bs = sc; goal = p; }
      }
    } else if (b.state === 'objective') goal = obj;
    else if (b.state === 'attack') goal = target || bb.lastSeen;
    else if (b.state === 'bush') goal = bb.bush;
    else if (b.state === 'siege') goal = this.siegeSpot(f);
    else if (b.state === 'defend') { const s = this.safes[f.team]; goal = { x: s.x + (f.team ? -2.5 : 2.5), z: s.z + (f.id.length % 2 ? 2 : -2) }; }
    else if (b.state === 'gas') goal = { x: b.lane * 1.5, z: b.lane };
    else {
      if (!b.roam || now > b.roam.until || dist(b.roam) < 1.2) {
        const spread = this.mode === 'gems' ? 4 : Math.max(3, Math.min(14, this.gasR * 0.6));
        b.roam = { x: rand(-spread, spread) + (this.mode === 'gems' ? (f.team ? 2 : -2) : 0), z: rand(-spread, spread) * 0.55 + (this.mode === 'gems' ? b.lane * 3 : 0), until: now + rand(2, 4) };
      }
      goal = b.roam;
    }
    goal = goal || { x: 0, z: 0 };
    bb.obj = obj;
    if (!b.goal || now > b.pathT || Math.hypot(goal.x - b.goal.x, goal.z - b.goal.z) > 2) {
      b.path = this.findPath(f.x, f.z, goal.x, goal.z);
      b.pathT = now + rand(0.5, 1);
    }
    b.goal = { x: goal.x, z: goal.z };
  },

  /* düşmən kasasını görən ən yaxın atəş nöqtəsi */
  siegeSpot(f) {
    const s = this.safes[1 - f.team], reach = Math.min(8, isMelee(f.def) ? f.def.range * 0.8 : f.def.range * 0.8);
    let best = s, bd = 1e9;
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
      const p = { x: cellX(c), z: cellZ(r) };
      if (!this.walkable(c, r) || Math.hypot(p.x - s.x, p.z - s.z) > Math.max(reach, 2.2) || !this.hasLOS(p, s)) continue;
      // komanda yoldaşları müxtəlif tərəfdən yaxınlaşsın
      const k = Math.hypot(p.x - f.x, p.z - f.z) + Math.abs(p.z - f.bot.lane * 4) * 0.6;
      if (k < bd) { bd = k; best = p; }
    }
    return best;
  },

  /* 3-cü qat: FSM + Steering + atəş (hər kadr) */
  botStep(f, dt) {
    const b = f.bot, bb = b.bb, P = this.P, now = this.time, def = f.def;
    if ((b.next -= dt) <= 0) { b.next = P.think; this.botThink(f); }
    const t = bb.target && bb.target.alive ? bb.target : null;
    const d = t ? Math.hypot(t.x - f.x, t.z - f.z) : 99;
    let mx = 0, mz = 0;
    if (f.gadget > 0 && f.gadgetCd <= 0 && Math.random() < dt * 0.8 && (f.def.atk ? BRAWLER_GADGETS[f.id].when(f, d) : f.id === 'krox' ? d < 3.2 : f.id === 'addi' || f.id === 'moki' ? d < 9 : f.id === 'loni' ? d < 10 && f.hp < f.maxHp * 0.85 : f.hp < f.maxHp * (f.id === 'corn' ? 0.65 : 0.45) && d < 12)) this.useGadget(f);
    if (f.hyper >= 1 && t && d < 8) this.useHyper(f);

    if (b.state === 'attack' && t && bb.los && d < def.range * 1.15) {
      const ux = (t.x - f.x) / (d || 1), uz = (t.z - f.z) / (d || 1);
      const ideal = isMelee(def) ? 1.8 : def.range * 0.68;
      const radial = d > ideal + 0.6 ? 1 : d < ideal - 1.2 ? -1 : 0; // kiting
      if (now > b.strafeT) { b.strafe = Math.random() < 0.5 ? -1 : 1; b.strafeT = now + rand(0.5, 1.3); }
      const side = isMelee(def) ? 0.35 : 0.8;
      mx = ux * radial - uz * b.strafe * side; mz = uz * radial + ux * b.strafe * side;
    } else {
      while (b.path.length && Math.hypot(b.path[0].x - f.x, b.path[0].z - f.z) < 0.55) b.path.shift();
      const next = b.path[0] || b.goal;
      if (next) {
        const dx = next.x - f.x, dz = next.z - f.z, l = Math.hypot(dx, dz);
        const stop = b.state === 'objective' && bb.obj?.crate ? Math.min(def.range * 0.7, 6) : 0.3;
        if (l > 0.25 && !(b.path.length < 2 && b.goal && Math.hypot(b.goal.x - f.x, b.goal.z - f.z) < stop)) { mx = dx / l; mz = dz / l; }
      }
    }
    // separation
    for (const a of this.fighters) {
      if (a === f || !a.alive || a.team !== f.team) continue;
      const dx = f.x - a.x, dz = f.z - a.z, l = Math.hypot(dx, dz);
      if (l < 1.7 && l > 0.01) { mx += dx / l * (1.7 - l) * 0.7; mz += dz / l * (1.7 - l) * 0.7; }
    }
    // mərmidən yayınma
    if (P.dodge) for (const s of this.shots) {
      if (s.owner.team === f.team) continue;
      const rx = f.x - s.x, rz = f.z - s.z, along = rx * s.dx + rz * s.dz;
      if (along < 0 || along > P.dodge) continue;
      const off = rx * -s.dz + rz * s.dx;
      if (Math.abs(off) < 1) { const sg = off >= 0 ? 1 : -1; mx += -s.dz * sg * 1.2; mz += s.dx * sg * 1.2; break; }
    }
    // ilişib qalma
    if ((mx || mz) && Math.hypot(f.vx, f.vz) < 0.5) {
      b.stuck += dt;
      if (b.stuck > 0.7) { b.stuck = 0; b.goal = null; b.roam = null; b.strafe *= -1; b.next = 0; }
    } else b.stuck = 0;

    if (this.ball?.carrier === f) { this.botKick(f); return [mx, mz]; }
    // kasaya atəş: yaxında təhlükə yoxdursa
    if (this.mode === 'heist' && d > 4.5 && now >= b.nextFire && f.ammo >= 1) {
      const s = this.safes[1 - f.team], ds = Math.hypot(s.x - f.x, s.z - f.z);
      if (ds < (isMelee(def) ? def.range * 0.9 + 0.5 : def.range * 0.95) && this.hasLOS(f, s)) {
        if (f.super >= 1 && f.id !== 'cov') this.useSuper(f, s.x - f.x, s.z - f.z, s.x, s.z);
        else if (this.attack(f, s.x - f.x, s.z - f.z, ds)) b.nextFire = now + rand(0.35, 0.7);
        return b.state === 'siege' ? [0, 0] : [mx, mz];
      }
    }
    // atəş və Süper
    if (t && now >= b.seenAt) {
      const aim = () => {
        const tt = def.lob ? def.lob.time : isMelee(def) ? 0.12 : d / (def.proj || 20);
        const x = t.x + t.vx * tt * P.lead, z = t.z + t.vz * tt * P.lead;
        const a = Math.atan2(x - f.x, z - f.z) + rand(-P.err, P.err) * PI / 180;
        return [Math.sin(a), Math.cos(a), x, z];
      };
      const reach = isMelee(def) ? def.range * 0.9 : def.range * 0.95;
      const superReach = { durdo: 7, cov: 8, addi: 3.5, foxlen: 17, corn: 9, krox: 6.5 }[f.id] || def.superReach || def.range * 0.85;
      if (f.super >= 1 && d < superReach && (bb.los || f.id === 'cov' || f.id === 'foxlen' || f.id === 'corn' || def.lobSuper) && !(isMelee(def) && d > superReach)) {
        const [ax, az, x, z] = aim();
        this.useSuper(f, ax, az, x, z);
      } else if (d <= reach && (bb.los || def.lob) && now >= b.nextFire && (f.ammo >= 2 || d < def.range * 0.6 || t.hp < 1500)) {
        const [ax, az, x, z] = aim();
        if (this.attack(f, ax, az, Math.hypot(x - f.x, z - f.z))) b.nextFire = now + rand(0.35, 0.75) + (this.P.react[0]);
      }
    } else if (!t && f.ammo >= 2 && now >= b.nextFire) {
      const p = b.state === 'objective' && bb.obj?.crate ? bb.obj : b.state === 'bush' ? bb.bush : null;
      if (p && Math.hypot(p.x - f.x, p.z - f.z) < def.range * 0.9) {
        this.attack(f, p.x - f.x, p.z - f.z, Math.hypot(p.x - f.x, p.z - f.z));
        b.nextFire = now + 0.8;
        if (b.state === 'bush') { bb.bush = null; b.state = 'hold'; }
      }
    }
    return [mx, mz];
  }
});

/* =====================================================================
   FUTBOL (3v3, 2 qol) VƏ CAN ALMA (3v3, 10 öldürmə): xəritələr, top, qaydalar
   ===================================================================== */
const TARGET_GOALS = 2, TARGET_KILLS = 10, GOAL_HALF = 3.75;
const sportModes = m => m === 'football' || m === 'canalma';

/* Hər iki xəritənin quruluşu eynidir (göndərilən şəkillərdəki kimi).
   W = daş, C = yeşik, R = çəllək, P = sütun, L = kötük, B = ot */
function buildSportGrid() {
  const g = Array.from({ length: ROWS }, () => Array(COLS).fill('.'));
  const put = (t, r, ...cols) => cols.forEach(c => g[r][c] = t);
  const both = (t, r, ...cols) => cols.forEach(c => { g[r][c] = t; g[r][COLS - 1 - c] = t; });
  both('W', 0, 9, 10); both('W', 1, 10); both('W', 2, 10);
  both('B', 1, 2, 3, 4, 5); both('B', 2, 2, 3); both('B', 3, 2);
  both('R', 3, 5); both('C', 3, 6); both('B', 3, 7, 8);
  both('C', 4, 5); both('W', 4, 6); both('B', 4, 7, 8, 9);
  both('W', 5, 4, 5, 6, 8); both('B', 5, 7);
  both('W', 6, 8, 11, 12); both('B', 6, 9); both('P', 6, 13);
  both('W', 7, 8, 9, 11); both('B', 7, 12, 13); both('W', 8, 11); both('B', 8, 12, 13);
  both('B', 8, 5, 6); both('B', 9, 5, 6); both('B', 10, 5, 6); both('R', 8, 7); both('C', 9, 7);
  both('W', 10, 11); both('B', 10, 12); both('C', 10, 13);
  both('W', 11, 8, 9, 11); both('B', 11, 12, 13); both('W', 12, 8, 11, 12, 13); both('B', 12, 9);
  both('W', 13, 4, 5, 6, 8); both('B', 13, 7);
  both('C', 14, 5); both('W', 14, 6); both('B', 14, 7, 8, 9);
  both('R', 15, 5); both('C', 15, 6); both('B', 15, 7, 8, 1, 2); both('B', 16, 1, 2, 3); both('B', 17, 1, 2, 3, 4);
  both('W', 16, 10); both('W', 17, 10); both('W', 18, 8, 9, 10);
  // nöqtə simmetriyalı hissələr: kötüklər, daş qrupları, yeşiklər
  put('L', 4, 10, 11, 12); put('L', 14, 16, 17, 18);
  put('W', 14, 11, 12); put('P', 14, 13); put('W', 15, 12);
  put('W', 4, 16, 17); put('P', 4, 15); put('W', 3, 16);
  put('C', 1, 12, 13); put('B', 1, 11); put('B', 1, 15, 16, 17);
  put('C', 17, 15, 16); put('B', 17, 11, 12, 13); put('B', 17, 17);
  return g;
}

function sportGround(beach) {
  const S = 56, cv = document.createElement('canvas');
  cv.width = COLS * S; cv.height = ROWS * S;
  const x = cv.getContext('2d'), cx = cv.width / 2, cy = cv.height / 2;
  x.fillStyle = beach ? '#f2cd85' : '#6f9a3d'; x.fillRect(0, 0, cv.width, cv.height);
  for (let i = 0; i < 2600; i++) {
    x.fillStyle = beach ? (srand() > 0.5 ? 'rgba(255,240,200,.45)' : 'rgba(190,135,65,.14)') : (srand() > 0.5 ? 'rgba(160,200,90,.35)' : 'rgba(40,80,25,.2)');
    x.beginPath(); x.ellipse(srand() * cv.width, srand() * cv.height, 2 + srand() * 9, 1 + srand() * 5, 0, 0, 7); x.fill();
  }
  const oval = (px, py, rx, ry) => { x.beginPath(); x.ellipse(px, py, rx, ry, 0, 0, 7); };
  if (beach) { // futbol xətləri
    x.strokeStyle = 'rgba(255,255,255,.85)'; x.lineWidth = 9;
    x.strokeRect(S, S, cv.width - S * 2, cv.height - S * 2);
    x.beginPath(); x.moveTo(cx, S); x.lineTo(cx, cv.height - S); x.stroke();
    oval(cx, cy, S * 3, S * 3); x.stroke();
    for (const [px, d] of [[S, 1], [cv.width - S, -1]]) {
      x.strokeRect(px, cy - S * 4.5, d * S * 4.5, S * 9);
      x.strokeRect(px, cy - S * 2.8, d * S * 2, S * 5.6);
      x.fillStyle = '#fff'; oval(px + d * S * 3.4, cy, 12, 12); x.fill();
    }
    x.fillStyle = '#fff'; oval(cx, cy, 16, 16); x.fill();
  } else {
    // torpaq cığırlar
    x.strokeStyle = 'rgba(196,151,92,.92)'; x.lineWidth = S * 1.6; x.lineCap = x.lineJoin = 'round';
    for (const path of [[[1, 9], [5, 6], [6, 2], [12, 3], [14, 0]], [[1, 9], [5, 12], [6, 16], [12, 15], [14, 19]], [[3.5, 9], [10, 9], [14, 9], [19, 9], [25, 9]],
      [[28, 9], [24, 6], [23, 2], [17, 3], [14, 0]], [[28, 9], [24, 12], [23, 16], [17, 15], [14, 19]]]) {
      x.beginPath(); path.forEach(([c, r], i) => x[i ? 'lineTo' : 'moveTo'](c * S + S / 2, r * S)); x.stroke();
    }
    // mərkəzi su halqası
    x.strokeStyle = '#cdb98a'; x.lineWidth = S * 1.75; oval(cx, cy, S * 5.6, S * 4.6); x.stroke();
    x.strokeStyle = '#2fa7b4'; x.lineWidth = S * 1.25; oval(cx, cy, S * 5.6, S * 4.6); x.stroke();
    x.strokeStyle = 'rgba(160,240,235,.6)'; x.lineWidth = 7; oval(cx, cy, S * 5.35, S * 4.35); x.stroke();
    x.fillStyle = '#c29a63'; oval(cx, cy, S * 3.2, S * 2.6); x.fill();
    for (let i = 0; i < 16; i++) { // nilufərlər
      const a = srand() * 7, px = cx + Math.cos(a) * S * 5.6, py = cy + Math.sin(a) * S * 4.6;
      x.fillStyle = '#4f9a3a'; oval(px, py, 17, 13); x.fill();
      if (srand() > 0.6) { x.fillStyle = '#ffd1e4'; oval(px, py, 8, 8); x.fill(); }
    }
    // komanda dairələri
    for (const [px, col] of [[S * 3, 'rgba(66,135,215,.85)'], [cv.width - S * 3, 'rgba(214,84,70,.85)']]) {
      for (const [ri, ro, n] of [[0, 34, 1], [46, 86, 8], [98, 140, 14]]) for (let i = 0; i < n; i++) {
        const a = i / n * PI * 2, b = (i + 1) / n * PI * 2 - (n > 1 ? 0.09 : 0);
        x.fillStyle = col; x.beginPath(); x.arc(px, cy, ro, a, b); x.arc(px, cy, ri, b, a, true); x.closePath(); x.fill();
      }
    }
  }
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

function buildSportArena(mode, flip) {
  _seed = 31;
  const beach = mode === 'football', scene = new THREE.Scene(), grid = buildSportGrid(), mats = makeMaterials();
  addLights(scene, true);
  const plane = (w, d, mat, px, y, pz) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), mat); m.rotation.x = -PI / 2; m.position.set(px, y, pz); scene.add(m); return m; };
  const flatMat = color => new THREE.MeshToonMaterial({ color, gradientMap: toonRamp() });
  plane(140, 110, flatMat(beach ? '#e9c178' : '#3f6b32'), 0, -0.04, 0);
  plane(COLS * TILE, ROWS * TILE, new THREE.MeshToonMaterial({ map: sportGround(beach), gradientMap: toonRamp() }), 0, 0, 0).receiveShadow = true;
  if (beach) { plane(140, 40, flatMat('#23b4cf'), 0, -0.01, -HH - 24); plane(140, 0.9, flatMat('#e9fbff'), 0, 0, -HH - 3.8); }

  const [stone, stoneCap] = beach ? ['#bda483', '#d6c09c'] : ['#8c9684', '#a9b39c'];
  const block = [0, 1].map(v => staticGroup(mats, p => {
    p.add(rbox(1.44, 0.95, 1.44, 0.2), v ? stone : stoneCap, { p: [0, 0.48, 0] })
      .add(rbox(1.34, 0.26, 1.34, 0.12), stoneCap, { p: [0, 1.04, 0] });
    if (!beach && v) p.add(sph(0.4, 8, 6), '#5f9140', { p: [0.3, 1.14, -0.2], s: [1.2, 0.35, 1], line: false });
  }, 0.035));
  const crate = staticGroup(mats, p => {
    p.add(rbox(1.22, 1.08, 1.22, 0.07), '#d7922f', { p: [0, 0.55, 0] });
    for (const y of [0.09, 1.02]) for (const s of [-1, 1]) {
      p.add(rbox(1.32, 0.17, 0.17, 0.04), '#8a521c', { p: [0, y, s * 0.57] });
      p.add(rbox(0.17, 0.17, 1.32, 0.04), '#8a521c', { p: [s * 0.57, y, 0] });
    }
    p.add(rbox(0.15, 1.28, 0.09, 0.03), '#a5661f', { p: [0, 0.55, 0.62], r: [0, 0, 0.82] });
  }, 0.035);
  const barrel = staticGroup(mats, p => {
    p.add(cyl(0.58, 0.52, 1.15, 12), '#9a5b2b', { p: [0, 0.58, 0] });
    for (const y of [0.25, 0.92]) p.add(tor(0.57, 0.06), '#4c4c55', { p: [0, y, 0], r: [PI / 2, 0, 0] });
    p.add(cyl(0.46, 0.46, 0.08, 12), '#c07d42', { p: [0, 1.19, 0] });
  }, 0.035);
  const pillar = staticGroup(mats, p => {
    for (let i = 0; i < 3; i++) p.add(cyl(0.6, 0.66, beach ? 0.4 : 0.56, 14), i % 2 ? stone : stoneCap, { p: [0, (beach ? 0.2 : 0.28) + i * (beach ? 0.42 : 0.58), 0] });
    p.add(tor(0.3, 0.06), '#6f6a58', { p: [0, beach ? 1.26 : 1.73, 0], r: [PI / 2, 0, 0], line: false });
  }, 0.035);

  const bushMat = new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: toonRamp() });
  const bushFade = new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: toonRamp(), transparent: true, opacity: 0.45, depthWrite: false });
  const bushGeo = [0, 1, 2].map(() => {
    const items = [];
    for (let i = 0; i < 26; i++) {
      const x = ((i % 5) - 2) * 0.3 + (srand() - 0.5) * 0.18, z = (Math.floor(i / 5) - 2) * 0.28 + (srand() - 0.5) * 0.18, h = 0.65 + srand() * 0.45;
      const g = cone(0.18, h, 4);
      g.rotateZ((srand() - 0.5) * 0.35); g.rotateX((srand() - 0.5) * 0.35); g.translate(x, h / 2 - 0.04, z);
      items.push({ g, c: new THREE.Color((beach ? ['#3fa628', '#55c032', '#2f8a22'] : ['#3e9b30', '#58b83d', '#2c7a28'])[i % 3]) });
    }
    return mergeGeo(items);
  });

  const walls3d = new Map(), bushes = new Map(), tpl = { C: crate, R: barrel, P: pillar };
  grid.forEach((row, r) => row.forEach((t, c) => {
    const x = cellX(c), z = cellZ(r), key = r * COLS + c;
    if (t === 'W' || tpl[t]) { const m = instance(t === 'W' ? block[(r + c) % 2] : tpl[t], x, z); walls3d.set(key, m); scene.add(m); }
    if (t === 'B') { const m = new THREE.Mesh(bushGeo[(r * 7 + c) % 3], bushMat); m.position.set(x, 0, z); bushes.set(key, m); scene.add(m); }
  }));

  scene.add(staticGroup(mats, p => {
    // yıxılmış kötüklər
    for (const [r, c] of [[4, 11], [14, 17]]) {
      const x = cellX(c), z = cellZ(r);
      p.add(cyl(0.55, 0.62, 4.3, 12), '#8a5a30', { p: [x, 0.6, z], r: [0, 0.12, PI / 2] });
      for (const s of [-1, 1]) p.add(cyl(0.42, 0.42, 0.08, 12), '#d3a566', { p: [x + s * 2.16, 0.6, z - s * 0.26], r: [0, 0.12, PI / 2], line: false });
      p.add(cyl(0.14, 0.2, 0.8, 8), '#8a5a30', { p: [x + 0.7, 1.15, z + 0.2], r: [0.5, 0, -0.6] });
    }
    const palm = (x, z, h) => {
      for (let i = 0; i < 5; i++) p.add(cyl(0.24 - i * 0.02, 0.3 - i * 0.02, h / 5, 8), i % 2 ? '#a56f3a' : '#94602f', { p: [x + i * i * 0.025, h / 10 + i * h / 5, z] });
      const tx = x + 0.45;
      for (let i = 0; i < 6; i++) {
        const a = i / 6 * PI * 2;
        p.add(sph(0.9, 9, 6), i % 2 ? '#2f9c3c' : '#43b548', { p: [tx + Math.cos(a) * 0.95, h - 0.05, z + Math.sin(a) * 0.95], s: [1.35, 0.16, 0.45], r: [0, -a, -0.28] });
      }
      p.add(sph(0.3, 8, 6), '#7a4a20', { p: [tx, h - 0.15, z] });
    };
    if (beach) {
      for (const x of [-19, -11, -3, 5, 13, 20]) palm(x, -HH - 2.2, 3.2 + srand());
      for (const s of [-1, 1]) for (const z of [-HH + 2, -6, 7, HH - 2]) palm(s * (HW + 3 + srand()), z, 3 + srand());
      // ip çəpəri
      const post = (x, z) => p.add(cyl(0.16, 0.19, 1.1, 8), '#8a5a30', { p: [x, 0.55, z] });
      for (let x = -HW; x <= HW + 0.1; x += 2.9) { post(x, -HH - 0.4); post(x, HH + 0.4); }
      for (const z of [-HH - 0.4, HH + 0.4]) p.add(cyl(0.05, 0.05, COLS * TILE, 6), '#d8b77c', { p: [0, 0.85, z], r: [0, 0, PI / 2], line: false });
      for (const s of [-1, 1]) for (const z of [-12, -9, -6, 6, 9, 12]) post(s * (HW + 0.4), z);
      // qapılar (mavi və qırmızı)
      for (const [s, col] of [[-1, flip ? '#e0433d' : '#2f6fd6'], [1, flip ? '#2f6fd6' : '#e0433d']]) {
        const x0 = s * (HW + 0.15), x1 = s * (HW + 1.8), mid = (x0 + x1) / 2, w = GOAL_HALF * 2;
        for (const z of [-GOAL_HALF, GOAL_HALF]) {
          p.add(cyl(0.17, 0.17, 2.3, 10), col, { p: [x0, 1.15, z] }).add(cyl(0.12, 0.12, 1.3, 8), col, { p: [x1, 0.65, z] })
            .add(cyl(0.09, 0.09, 1.9, 8), col, { p: [mid, 1.8, z], r: [0, 0, s * 1.02] });
          for (const y of [0.45, 0.95]) p.add(rbox(1.6, 0.04, 0.04, 0.01), '#f4f4f4', { p: [mid, y, z], line: false });
        }
        p.add(cyl(0.17, 0.17, w, 10), col, { p: [x0, 2.3, 0], r: [PI / 2, 0, 0] }).add(cyl(0.11, 0.11, w, 8), col, { p: [x1, 1.3, 0], r: [PI / 2, 0, 0] });
        for (let z = -GOAL_HALF + 0.6; z < GOAL_HALF; z += 0.6) p.add(rbox(0.04, 1.3, 0.04, 0.01), '#f4f4f4', { p: [x1, 0.65, z], line: false });
        for (const y of [0.45, 0.9]) p.add(rbox(0.04, 0.04, w, 0.01), '#f4f4f4', { p: [x1, y, 0], line: false });
      }
      // çətir və dəsmallar
      p.add(cyl(0.07, 0.07, 2.2, 6), '#eeeeee', { p: [HW + 2.8, 1.1, -10] }).add(cone(1.6, 0.8, 8), '#ff8b2c', { p: [HW + 2.8, 2.4, -10] }).add(cone(0.9, 0.5, 8), '#ffd23f', { p: [HW + 2.8, 2.7, -10], line: false });
      for (const [x, z, col] of [[HW + 2.6, -6.8, '#2aa6c9'], [-HW - 2.8, -9, '#f06a5a']]) p.add(rbox(2, 0.06, 1.1, 0.02), col, { p: [x, 0.05, z] });
    } else {
      const wall = (x, z, w, h, d) => {
        p.add(rbox(w, h, d, 0.16), srand() > 0.5 ? '#7f8a76' : '#8f9a85', { p: [x, h / 2, z] });
        if (srand() > 0.45) p.add(sph(0.6, 8, 6), '#5b8a3c', { p: [x, h, z], s: [1.2, 0.3, 0.9], line: false });
      };
      for (let x = -HW + 1; x < HW; x += 2.02) { wall(x, -HH - 0.8, 1.96, 1.3 + (srand() > 0.6 ? 0.5 : 0), 1.4); wall(x, HH + 0.7, 1.96, 0.55, 1.1); }
      for (let z = -HH + 0.9; z < HH; z += 2.02) for (const s of [-1, 1]) wall(s * (HW + 0.75), z, 1.35, 0.9 + (srand() > 0.65 ? 0.5 : 0), 1.96);
      // məbədlər
      for (const [s, a, b] of [[-1, '#8d98a0', '#a7b2b8'], [1, '#b5604c', '#cf7a62']]) {
        const x = s * (HW + 4);
        for (let i = 0; i < 4; i++) p.add(rbox(5 - i * 1.1, 0.9, 7 - i * 1.4, 0.15), i % 2 ? b : a, { p: [x, 0.45 + i * 0.9, -1] });
        p.add(rbox(0.3, 1.4, 1.2, 0.08), '#2c2b30', { p: [x - s * 2.45, 0.7, -1] });
      }
      // ağaclar və çiçəklər
      for (let i = -5; i <= 5; i++) {
        const x = i * 4.6 + srand(), z = -HH - 3.6 - srand();
        p.add(cyl(0.45, 0.7, 3.4, 9), '#6e4a2c', { p: [x, 1.7, z] });
        for (const [dx, y, r] of [[0, 3.9, 1.7], [-1.2, 3.3, 1.2], [1.2, 3.4, 1.3]]) p.add(sph(r, 9, 7), ['#2f7a35', '#3c8f3c', '#27692f'][(i + 5 + (dx > 0)) % 3], { p: [x + dx, y, z], s: [1, 0.7, 1] });
      }
      for (const s of [-1, 1]) for (const z of [-11, -7, 6, 10, 13]) palm(s * (HW + 2.6 + srand()), z, 2.4 + srand());
      for (let i = 0; i < 26; i++) {
        const x = (srand() - 0.5) * (COLS * TILE), z = (i % 2 ? HH + 1.9 : -HH - 2) + srand() * 0.6;
        p.add(sph(0.6, 8, 6), '#3c8a35', { p: [x, 0.3, z], s: [1.1, 0.6, 1] });
        if (i % 3 === 0) p.add(sph(0.22, 8, 6), i % 2 ? '#ff5a6e' : '#ffb13d', { p: [x, 0.8, z], line: false });
      }
    }
  }, 0.035));
  return { scene, grid, walls3d, bushes, bushMat, bushFade };
}

/* ---------- top və yeni rejimlərin qaydaları ---------- */
const goalDir = team => team === 0 ? 1 : -1; // hücum istiqaməti

Object.assign(Battle.prototype, {
  nameOf(f) { return f.isPlayer ? nick() : f.name; },
  say2(text) { this.notice = { text, until: this.time + 2.2 }; },

  buildBall() {
    const g = new THREE.Group(), ball = new THREE.Group();
    ball.add(new THREE.Mesh(sph(0.46, 16, 12), new THREE.MeshPhongMaterial({ color: '#ffffff', emissive: '#333333', shininess: 70 })));
    const dark = new THREE.MeshBasicMaterial({ color: '#1a1d2b' });
    for (const [a, b, c] of [[0, 1, 0], [0, -1, 0], [1, 0.3, 0], [-1, -0.3, 0], [0.3, 0.2, 1], [-0.3, -0.2, -1], [-0.6, 0.6, 0.6], [0.6, -0.5, -0.6]]) {
      const l = Math.hypot(a, b, c), m = new THREE.Mesh(sph(0.15, 8, 6), dark);
      m.position.set(a / l * 0.36, b / l * 0.36, c / l * 0.36); ball.add(m);
    }
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.62, 0.8, 30), new THREE.MeshBasicMaterial({ color: '#ffe14a', transparent: true, opacity: 0.95, depthWrite: false }));
    ring.rotation.x = -PI / 2; ring.position.y = 0.09;
    g.add(ball, ring);
    this.scene.add(g);
    this.ball = { g, mesh: ball, ring, x: 0, z: 0, vx: 0, vz: 0, carrier: null, last: null, lock: 0, held: 0, power: false };
    this.resetBall();
  },
  resetBall() {
    const b = this.ball;
    Object.assign(b, { x: 0, z: 0, vx: 0, vz: 0, carrier: null, last: null, lock: 0, held: 0, power: false });
    b.g.position.set(0, 0, 0); b.mesh.position.y = 0.48;
  },
  kick(f, ax, az, power) {
    const b = this.ball;
    if (b.carrier !== f || !f.alive || f.dash || (!power && f.cool > 0) || this.intro > 0) return false;
    const l = Math.hypot(ax, az) || 1; ax /= l; az /= l;
    const speed = power ? 30 : 19;
    Object.assign(b, { carrier: null, last: f, lock: 0.45, x: f.x, z: f.z, vx: ax * speed, vz: az * speed, power });
    f.yaw = Math.atan2(ax, az); f.face = 0.45; f.cool = 0.5; f.anim = { t: 0, dur: 0.3 }; f.revealT = f.lastCombat = this.time;
    this.spark(f.x + ax, 0.4, f.z + az, power ? '#7ff6ff' : '#ffffff', power ? 16 : 6);
    if (power) this.floater('SÜPER!', 'super', f.x, f.z, 3.4);
    this.sfx?.(power ? 'super' : 'swing', f);
    return true;
  },
  solidAt(x, z) { const t = this.tileAt(x, z); return t === 'W' || t === 'C' || t === 'R' || t === 'P' || t === 'L'; },
  updateBall(dt) {
    const b = this.ball;
    b.lock = Math.max(0, b.lock - dt);
    let f = b.carrier;
    if (f && !f.alive) { f = b.carrier = null; b.vx = b.vz = 0; b.lock = 0.2; }
    if (f) {
      b.held += dt; b.last = f;
      b.x = clamp(f.x + Math.sin(f.yaw) * 0.75, -HW + 0.4, HW - 0.4);
      b.z = clamp(f.z + Math.cos(f.yaw) * 0.75, -HH + 0.4, HH - 0.4);
      // topla rəqib qapısına girmək də qoldur
      if (f.x * goalDir(f.team) > HW - 0.9 && Math.abs(f.z) < GOAL_HALF) return this.goal(f.team, f);
    } else {
      const n = Math.max(1, Math.ceil(Math.hypot(b.vx, b.vz) * dt / 0.3)), R = 0.42;
      for (let i = 0; i < n; i++) {
        for (const axis of ['x', 'z']) {
          const v = axis === 'x' ? b.vx : b.vz;
          if (!v) continue;
          const next = b[axis] + v * dt / n, edge = next + Math.sign(v) * R;
          const ex = axis === 'x' ? edge : b.x, ez = axis === 'z' ? edge : b.z;
          if (axis === 'x' && Math.abs(edge) > HW) {
            if (Math.abs(b.z) < GOAL_HALF) {
              const team = edge > 0 ? 0 : 1;
              b.x = Math.sign(edge) * (HW + 0.7);
              if (b.last && b.last.team === team) return this.goal(team, b.last);
              this.say2('Avtoqol sayılmadı!'); this.resetBall(); return;
            }
            b.vx = -b.vx * 0.8;
          } else if (axis === 'z' && Math.abs(edge) > HH) b.vz = -b.vz * 0.8;
          else if (this.solidAt(ex, ez)) {
            const c = toCol(ex), r = toRow(ez), key = r * COLS + c;
            if (b.power && this.walls3d.has(key)) { this.breakTile(key); b[axis] = next; }
            else if (axis === 'x') b.vx = -b.vx * 0.8; else b.vz = -b.vz * 0.8;
          } else b[axis] = next;
        }
      }
      const k = Math.pow(0.22, dt);
      b.vx *= k; b.vz *= k;
      if (Math.hypot(b.vx, b.vz) < 0.4) { b.vx = b.vz = 0; b.power = false; }
      // ən yaxın oyunçu topu götürür
      let best = null, bd = 1.1;
      for (const p of this.fighters) {
        if (!p.alive || p.dash || p.spin > 0 || (p === b.last && b.lock > 0)) continue;
        const d = Math.hypot(p.x - b.x, p.z - b.z);
        if (d < bd) { bd = d; best = p; }
      }
      if (best) { b.carrier = best; b.last = best; b.held = 0; b.vx = b.vz = 0; b.power = false; best.cool = Math.max(best.cool, 0.25); if (best.isPlayer) this.sfx?.('gem', best); }
    }
  },
  syncBall(dt) {
    const b = this.ball, c = b.carrier;
    b.g.position.set(b.x, 0, b.z);
    const sp = c ? Math.hypot(c.vx, c.vz) : Math.hypot(b.vx, b.vz);
    b.mesh.rotation.x += sp * dt * 1.6; b.mesh.rotation.z += sp * dt * 0.7;
    b.ring.material.color.set(!c ? '#ffe14a' : c.isPlayer ? '#5dff5a' : c.team === this.myTeam ? '#37b6ff' : '#ff4545');
  },
  goal(team, scorer) {
    if (this.over || this.breakT > 0) return;
    this.score[team]++; scorer.goals = (scorer.goals || 0) + 1;
    this.ball.carrier = null; this.ball.vx = this.ball.vz = 0;
    this.roundMsg = `${this.nameOf(scorer)} QOL VURDU!`;
    this.breakT = 2.4; this.aimMesh.visible = false; this.notice = null;
    if (this.score[team] >= TARGET_GOALS) this.endResult = team === 0 ? 'win' : 'loss';
    for (const z of [-2, 0, 2]) this.spark(goalDir(team) * (HW - 0.3), 1.2, z, team === 0 ? '#37b6ff' : '#ff4545', 18);
    this.shockwave(goalDir(team) * (HW - 1), 0, 4, '#ffe14a');
    this.sfx?.('super', scorer);
  },
  countKill(victim, src) {
    if (!src || src.team === victim.team) return;
    this.score[src.team]++;
    this.say2(`${this.nameOf(src)} → ${this.nameOf(victim)}`);
    if (this.score[src.team] >= TARGET_KILLS) this.finish(src.team === 0 ? 'win' : 'loss');
  },

  /* botların futbol davranışı */
  footballPlan(f, target) {
    const b = this.ball, c = b.carrier, dir = goalDir(f.team);
    if (c === f) return { state: 'carry', goal: { x: dir * (HW - 0.6), z: clamp(f.z, -2, 2) } };
    if (!c) {
      const dist = p => Math.hypot(p.x - b.x, p.z - b.z);
      const first = this.fighters.filter(p => p.alive && p.team === f.team && p.bot).sort((p, q) => dist(p) - dist(q))[0];
      return first === f || dist(f) < 4 ? { state: 'chase', goal: { x: b.x, z: b.z } } : null;
    }
    if (c.team !== f.team) {
      if (this.canSee(f, c)) { f.bot.bb.target = c; f.bot.bb.los = this.hasLOS(f, c); }
      return { state: 'attack', goal: { x: c.x, z: c.z } };
    }
    if (!target || Math.hypot(target.x - f.x, target.z - f.z) > 6)
      return { state: 'support', goal: { x: clamp(c.x + dir * 4, -HW + 2, HW - 2), z: clamp(c.z + (f.bot.lane || (f.z > c.z ? 1 : -1)) * 4, -HH + 2, HH - 2) } };
    return null;
  },
  /* top botdadırsa: qapıya zərbə, təzyiq altında irəli ötürmə */
  botKick(f) {
    const b = this.ball, dir = goalDir(f.team), now = this.time;
    if (b.held < 0.35 || now < f.bot.nextFire) return;
    const at = { x: dir * (HW - 0.3), z: rand(-2.4, 2.4) };
    const dg = Math.hypot(at.x - f.x, at.z - f.z);
    const near = this.enemiesOf(f).some(e => Math.hypot(e.x - f.x, e.z - f.z) < 3);
    const shot = dg < 11.5 && this.hasLOS(f, at);
    if (!shot && !near && b.held < 3.5) return;
    let ax = at.x - f.x, az = at.z - f.z;
    if (!shot) { ax = dir * 6; az = rand(-4, 4); }
    const power = f.super >= 1 && (shot || near);
    if (power) f.super = 0;
    if (this.kick(f, ax, az, power)) f.bot.nextFire = now + 0.5;
  }
});

/* =====================================================================
   YENİ AKSESUARLAR: Addi (Qum Fırtınası), Moki (Üçlü Füze), Loni (Qalxan)
   ===================================================================== */
const BRAWLER_GADGETS = {
  addi: { name: 'Qum Fırtınası', cd: 16, text: 'Qum Fırtınası: rəqibə fırtına göndərir, yavaşladır və zərər vurur.' },
  moki: { name: 'Üçlü Füze Yağışı', cd: 18, text: 'Üçlü Füze Yağışı: göydən 3 balaca füze düşüb partlayır.' },
  loni: { name: '3000-lik Qalxan', cd: 20, text: '3000-lik Qalxan: 17 saniyə davam edir, 3000 zərər alanda qırılır.' }
};
for (const id in BRAWLER_GADGETS) CHARS[id].gadgetText = BRAWLER_GADGETS[id].text;
const SHIELD_HP = 3000, SHIELD_TIME = 17;

Object.assign(Battle.prototype, {
  gadgetTarget(f) {
    let best = null, bd = 11;
    for (const e of this.enemiesOf(f)) {
      const d = Math.hypot(e.x - f.x, e.z - f.z);
      if (d < bd && this.canSee(f, e)) { bd = d; best = e; }
    }
    return best;
  },
  /* true: istifadə olundu */
  brawlerGadget(f) {
    if (BRAWLER_GADGETS[f.id].use) {
      if (!BRAWLER_GADGETS[f.id].use.call(this, f)) return false;
    } else if (f.id === 'loni') {
      if (f.shield > 0) return false;
      f.shield = SHIELD_HP; f.shieldT = SHIELD_TIME;
      if (!f.bubble) {
        f.bubble = new THREE.Mesh(sph(1.15, 18, 14), new THREE.MeshBasicMaterial({ color: '#6fd8ff', transparent: true, opacity: 0.3, depthWrite: false }));
        f.holder.add(f.bubble);
      }
      f.bubble.visible = true; f.bubble.position.y = 1.05;
      this.shockwave(f.x, f.z, 1.8, '#8fe3ff');
    } else {
      const t = this.gadgetTarget(f);
      if (!t) { if (f.isPlayer) this.floater('Yaxında rəqib yoxdur', 'heal', f.x, f.z, 3); return false; }
      if (f.id === 'addi') this.addStorm(f, t.x, t.z);
      else [0, 1, 2].forEach(i => this.addRocket(f, clamp(t.x + (i - 1) * 1.4, -HW + 0.4, HW - 0.4), clamp(t.z + (i % 2 ? 0.7 : -0.7), -HH + 0.4, HH - 0.4), 0.45 + i * 0.22));
    }
    f.revealT = f.lastCombat = this.time;
    this.sfx?.('super', f);
    return true;
  },
  addStorm(f, x, z) {
    const radius = 3, g = new THREE.Group(), swirl = new THREE.Group();
    const geo = new THREE.CircleGeometry(radius, 36); geo.rotateX(-PI / 2);
    const base = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: '#d9a441', transparent: true, opacity: 0.35, depthWrite: false }));
    base.position.y = 0.07; g.add(base);
    const grain = sph(0.16, 6, 5);
    for (let i = 0; i < 46; i++) {
      const m = new THREE.Mesh(grain, new THREE.MeshBasicMaterial({ color: ['#e9c46a', '#c98f3a', '#f6dfa0'][i % 3], transparent: true, opacity: 0.85 }));
      const a = i * 2.4, r = radius * (0.2 + (i % 5) * 0.19);
      m.position.set(Math.cos(a) * r, 0.25 + (i % 7) * 0.27, Math.sin(a) * r);
      swirl.add(m);
    }
    g.add(swirl);
    g.position.set(f.x, 0, f.z);
    this.scene.add(g);
    this.zones.push({ kind: 'sand', f, team: f.team, x: f.x, z: f.z, x0: f.x, z0: f.z, x1: x, z1: z, radius, age: 0, t: 3.7, g, swirl, tick: 0.4, pop: 0 });
  },
  addRocket(f, x, z, delay) {
    const g = new THREE.Group(), rocket = new THREE.Group();
    const add = (geo, color, y) => { const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color })); m.position.y = y; rocket.add(m); return m; };
    add(cyl(0.2, 0.2, 0.7, 10), '#e8edf5', 0);
    add(cone(0.22, 0.4, 10), '#e3263c', -0.52).rotation.x = PI;
    add(cone(0.14, 0.55, 8), '#ffb020', 0.6);
    const geo = new THREE.RingGeometry(1.7, 2, 32); geo.rotateX(-PI / 2);
    const mark = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: '#ff4545', transparent: true, opacity: 0.8, depthWrite: false }));
    mark.position.y = 0.08;
    rocket.position.y = 10;
    g.add(rocket, mark);
    g.position.set(x, 0, z);
    this.scene.add(g);
    this.zones.push({ kind: 'rocket', f, team: f.team, x, z, radius: 2, t: delay, dur: delay, g, rocket, pop: 0 });
  },
  /* fırtına və füzelər; true: zona burada emal olundu */
  stepGadgetZone(z, i, dt) {
    if (z.kind === 'rocket') {
      z.rocket.position.y = 10 * Math.max(0, z.t / z.dur) + 0.3;
      if (z.t > 0) return true;
      this.scene.remove(z.g); this.zones.splice(i, 1);
      this.burst(z.f, z.x, z.z, z.radius, 950, 0.3, '#ff9d2e'); this.spark(z.x, 0.6, z.z, '#ffd23f', 14);
      return true;
    }
    if (z.kind !== 'sand') return false;
    z.age += dt;
    const k = Math.min(1, z.age / 0.5);
    z.x = z.x0 + (z.x1 - z.x0) * k; z.z = z.z0 + (z.z1 - z.z0) * k;
    z.g.position.set(z.x, 0, z.z); z.swirl.rotation.y += dt * 7;
    for (const e of this.enemiesOf(z.f)) if (Math.hypot(e.x - z.x, e.z - z.z) <= z.radius) { e.slowT = Math.max(e.slowT, 0.2); e.slowK = 0.55; }
    if (k >= 1 && (z.tick += dt) >= 0.7) { z.tick -= 0.7; this.aoe(z.f, z.x, z.z, z.radius - 0.3, 350); }
    if (z.t <= 0) { this.scene.remove(z.g); this.zones.splice(i, 1); }
    return true;
  },
  absorb(t, amount) {
    if (!(t.shield > 0)) return amount;
    const taken = Math.min(t.shield, amount);
    t.shield -= taken;
    if (t.isPlayer) this.floater(`🛡 -${Math.round(taken)}`, 'heal', t.x, t.z, 3);
    if (t.shield <= 0) { this.dropShield(t); this.shockwave(t.x, t.z, 2, '#bfeaff'); this.spark(t.x, 1.3, t.z, '#bfeaff', 16); }
    return amount - taken;
  },
  dropShield(f) { f.shield = 0; f.shieldT = 0; if (f.bubble) f.bubble.visible = false; }
});

/* =====================================================================
   YENİ KARAKTERLƏR: SCRAP, BANDİT BİLL, BART, GEAO-BOLT, RONİN
   + kostyumlar: Polad Ronin (Roki Pass), İldırım Loni
   ===================================================================== */
const SHINY = { kind: 'shiny' }, GLOW = { kind: 'glow', line: false };

/* iki ayaq: bud + baldır + ayaqqabı */
function legsPair({ x = 0.17, hip = 0.74, thigh, shin, boot, sole = '#2a1a12', fat = 1, big = 1 }) {
  const legs = {};
  for (const [k, s] of [['legR', -1], ['legL', 1]]) {
    const L = legs[k] = new Part([s * x, hip, 0]);
    L.bone([s * x * 0.9, hip, 0], [s * (x + 0.07), 0.45, 0.02], 0.14 * fat, 0.11 * fat, thigh)
      .bone([s * (x + 0.07), 0.45, 0.02], [s * (x + 0.09), 0.18, 0], 0.11 * fat, 0.1 * fat, shin)
      .add(sph(0.16 * big), boot, { p: [s * (x + 0.1), 0.11, 0.08], s: [1, 0.72, 1.45] })
      .add(rbox(0.3 * big, 0.06, 0.42 * big, 0.025), sole, { p: [s * (x + 0.1), 0.035, 0.09] });
  }
  return legs;
}
/* qol: çiyin → dirsək → əl; hd qaytarılır ki, silah taxılsın */
function armPart(s, { upper, lower, hand, el, hd, r = 0.095, sh = [0.31, 1.3, 0] }) {
  const A = new Part([s * sh[0], sh[1], sh[2]]);
  const S = [s * sh[0], sh[1], sh[2]], E = [s * el[0], el[1], el[2]], H = [s * hd[0], hd[1], hd[2]];
  A.ball(S, r * 1.15, upper).bone(S, E, r, r * 0.82, upper).ball(E, r * 0.84, upper).bone(E, H, r * 0.8, r * 0.7, lower).ball(H, r * 1.05, hand);
  return [A, H];
}
/* lüləli tapança (kremn və ya revolver) */
function pistol(A, H, metal, wood, mouth = 0.075, len = 0.52) {
  const [x, y, z] = H;
  A.bone([x, y - 0.1, z - 0.06], [x, y + 0.03, z + 0.04], 0.05, 0.055, wood)
    .bone([x, y + 0.07, z - 0.02], [x, y + 0.14, z + len], 0.06, 0.055, metal, SHINY)
    .add(tor(mouth, 0.026), metal, { p: [x, y + 0.14, z + len], ...SHINY })
    .add(cyl(0.085, 0.085, 0.13, 10), metal, { p: [x, y + 0.075, z + 0.1], r: [PI / 2, 0, 0], ...SHINY });
}

/* ---------- SCRAP: yenot korsan ---------- */
function modelScrap(c) {
  const fur = '#8d877f', furD = '#4e4944', face = '#e9e4da', coat = '#2c4a66', gold = '#d9a93a', red = '#c7322f', brown = '#7a4a28', tin = '#b9c0c9', hat = '#2b2f40';
  const legs = legsPair({ hip: 0.72, thigh: '#6b5a48', shin: '#5a3420', boot: '#4a2a18' });
  const torso = new Part([0, 0.8, 0]);
  torso.add(lathe([[0.24, 0.72], [0.27, 0.92], [0.3, 1.15], [0.24, 1.33], [0.1, 1.42]]), '#f2f0ea', { s: [1, 1, 0.88] })
    .add(lathe([[0.36, 0.56], [0.3, 0.8], [0.29, 1.0], [0.33, 1.2], [0.26, 1.34], [0.13, 1.42]], 30, 0.45, PI * 2 - 0.9), coat, { s: [1, 1, 0.94] });
  for (const y of [0.98, 1.1, 1.22]) torso.add(tor(0.285, 0.022, PI * 0.5), '#3f78b5', { p: [0, y, 0], r: [PI / 2, 0, PI * 0.25], s: [1, 0.9, 1], line: false });
  torso.add(tor(0.29, 0.05), brown, { p: [0, 0.86, 0], r: [PI / 2, 0, 0], s: [1.02, 0.92, 1] })
    .add(rbox(0.15, 0.12, 0.05, 0.02), gold, { p: [0, 0.86, 0.29], ...SHINY })
    .tube([[-0.28, 1.34, 0.12], [-0.05, 1.15, 0.3], [0.2, 0.93, 0.25]], [0.04, 0.045, 0.04], brown);
  for (let i = 0; i < 3; i++) torso.add(cyl(0.05, 0.05, 0.12, 8), tin, { p: [-0.14 + i * 0.13, 1.21 - i * 0.11, 0.33], r: [0, 0, 0.7], ...SHINY });
  for (const s of [-1, 1]) torso.tube([[s * 0.2, 1.32, 0.2], [s * 0.23, 1.02, 0.25], [s * 0.3, 0.6, 0.2]], [0.018, 0.018, 0.018], gold, { ...SHINY, line: false });

  const head = new Part([0, 1.45, 0]);
  head.add(sph(0.4, 26, 20), fur, { p: [0, 1.86, 0], s: [1.08, 0.94, 0.94] })
    .add(sph(0.2), face, { p: [0, 1.74, 0.27], s: [1.25, 0.82, 0.95] })
    .add(sph(0.07), '#20150f', { p: [0, 1.81, 0.47], s: [1.2, 0.85, 0.9] })
    .smile([0, 1.7, 0.455], 0.1, 0.016, '#3a1a12', false, PI * 0.75);
  for (const s of [-1, 1]) {
    head.add(sph(0.17), furD, { p: [s * 0.18, 1.93, 0.27], s: [1.15, 0.8, 0.55], r: [0, 0, s * -0.35] })
      .add(sph(0.14), face, { p: [s * 0.17, 2.05, 0.28], s: [1.2, 0.4, 0.55], r: [0, 0, s * -0.3], line: false })
      .add(cone(0.17, 0.3, 14), fur, { p: [s * 0.34, 2.22, -0.02], r: [0, 0, -s * 0.5] })
      .add(cone(0.09, 0.19, 10), '#2f2a27', { p: [s * 0.34, 2.21, 0.06], r: [0.1, 0, -s * 0.5], line: false })
      .add(cone(0.1, 0.26, 8), face, { p: [s * 0.42, 1.73, 0.08], r: [0, 0, s * 2.1] });
  }
  head.eye(0.17, 1.93, 0.37, 0.09, '#2a1a0c')
    .add(sph(0.1), '#3a2418', { p: [-0.17, 1.93, 0.4], s: [1, 1, 0.4] })
    .tube([[-0.42, 2.06, 0.14], [-0.17, 2.0, 0.42], [0.1, 2.12, 0.4], [0.4, 2.12, 0.14]], [0.014, 0.016, 0.014, 0.012], '#2a1a12', { line: false })
    // üçkünc korsan şlyapası
    .add(tor(0.4, 0.07), red, { p: [0, 2.11, -0.02], r: [PI / 2 - 0.1, 0, 0] })
    .add(lathe([[0.62, 2.18], [0.46, 2.2], [0.34, 2.34], [0.27, 2.55], [0.02, 2.58]], 3, PI), hat, { p: [0, 0.02, -0.04], s: [1.15, 1, 1.05] })
    .add(tor(0.66, 0.035), gold, { p: [0, 2.21, -0.04], r: [PI / 2, 0, PI / 2], s: [0.98, 0.9, 1], ...SHINY })
    .add(sph(0.075), '#f3efe4', { p: [0, 2.39, 0.27], s: [1, 1, 0.5] });
  for (const s of [-1, 1]) head.bone([-0.1 * s, 2.29, 0.29], [0.1 * s, 2.39, 0.29], 0.022, 0.022, '#f3efe4', { line: false });
  head.tube([[0.36, 2.06, -0.2], [0.5, 1.93, -0.28], [0.54, 1.75, -0.3]], [0.05, 0.07, 0.01], red, { flat: 0.3 });

  const [armR, hR] = armPart(-1, { upper: coat, lower: coat, hand: furD, el: [0.55, 1.08, 0.08], hd: [0.62, 1.1, 0.3] });
  armR.add(tor(0.085, 0.028), brown, { p: [hR[0] + 0.02, hR[1], hR[2] - 0.09] });
  pistol(armR, hR, gold, brown, 0.13, 0.5);
  for (const [x, y, z] of [[-0.62, 1.36, 0.86], [-0.55, 1.44, 0.92], [-0.69, 1.3, 0.94]]) armR.add(cyl(0.045, 0.045, 0.018, 10), '#ffd23f', { p: [x, y, z], r: [1, 0.3, 0.6], ...SHINY });
  const [armL, hL] = armPart(1, { upper: coat, lower: coat, hand: furD, el: [0.56, 1.1, 0.06], hd: [0.66, 1.16, 0.28] });
  const bx = hL[0] + 0.02, by = hL[1] + 0.17, bz = hL[2] + 0.04; // dəmir qutu bomba
  armL.add(cyl(0.14, 0.12, 0.26, 14), tin, { p: [bx, by, bz], ...SHINY })
    .add(cyl(0.155, 0.155, 0.045, 14), '#8b929c', { p: [bx, by + 0.15, bz], ...SHINY })
    .tube([[bx, by + 0.17, bz], [bx + 0.04, by + 0.27, bz], [bx + 0.11, by + 0.3, bz]], [0.02, 0.018, 0.014], '#8a6a3a')
    .add(sph(0.055), '#ffb020', { p: [bx + 0.13, by + 0.32, bz], ...GLOW });
  for (let i = 0; i < 6; i++) { const a = i / 6 * PI * 2; armL.add(cone(0.035, 0.09, 6), '#dfe4ea', { p: [bx + Math.sin(a) * 0.15, by - 0.02, bz + Math.cos(a) * 0.15], r: [PI / 2, -a + PI, 0], ...SHINY }); }

  const tail = new Part([0, 0.85, -0.25]);
  const path = [[0, 0.85, -0.24], [0.2, 0.62, -0.5], [0.45, 0.6, -0.62], [0.66, 0.78, -0.6], [0.78, 1.02, -0.52]];
  for (let i = 0; i < path.length - 1; i++) tail.bone(path[i], path[i + 1], 0.13 + i * 0.012, 0.142 + i * 0.012, i % 2 ? furD : fur).ball(path[i + 1], 0.142 + i * 0.012, i % 2 ? furD : fur);
  tail.ball(path[4], 0.17, fur).add(tor(0.17, 0.045), red, { p: [0.55, 0.68, -0.62], r: [0.4, 1.1, 0] });
  return { torso, head, armL, armR, ...legs, tail };
}

/* ---------- BANDİT BİLL: siçan şerif ---------- */
function modelBill(c) {
  const fur = '#a99d91', pink = '#eaa9a0', shirt = '#efe6d2', vest = '#8a5a34', cow = '#4a2c18', red = '#cf3b30', jeans = '#365f8c', boot = '#7a4423', hat = '#8b5a30', gold = '#f2bc34', steel = '#aab3be';
  const legs = legsPair({ hip: 0.72, x: 0.16, thigh: jeans, shin: boot, boot, big: 1.05 });
  for (const [k, s] of [['legR', -1], ['legL', 1]]) legs[k].add(cyl(0.035, 0.035, 0.02, 8), '#c9cfd8', { p: [s * 0.3, 0.13, -0.2], r: [0, 0, PI / 2], ...SHINY }).add(tor(0.12, 0.022), cow, { p: [s * 0.25, 0.38, 0.01], r: [PI / 2, 0, 0] });
  const torso = new Part([0, 0.8, 0]);
  torso.add(sph(0.25), jeans, { p: [0, 0.77, 0], s: [1.1, 0.75, 0.92] })
    .add(lathe([[0.24, 0.8], [0.25, 0.98], [0.28, 1.18], [0.22, 1.33], [0.09, 1.4]]), shirt, { s: [1, 1, 0.9] })
    .add(lathe([[0.265, 0.9], [0.285, 1.08], [0.3, 1.2], [0.24, 1.35], [0.13, 1.4]], 30, 0.55, PI * 2 - 1.1), vest, { s: [1, 1, 0.93] });
  for (const [x, y, z, r] of [[-0.21, 1.12, 0.17, 0.065], [0.22, 1.02, 0.15, 0.055], [-0.17, 0.98, 0.2, 0.04], [0.19, 1.22, 0.19, 0.04], [-0.1, 1.1, -0.27, 0.09], [0.14, 1.0, -0.25, 0.07]]) torso.add(sph(r), cow, { p: [x, y, z], s: [1, 0.8, 0.45], line: false });
  torso.add(tor(0.265, 0.045), cow, { p: [0, 0.84, 0], r: [PI / 2, 0, 0], s: [1.02, 0.92, 1] })
    .add(tor(0.085, 0.025, PI * 1.4), gold, { p: [0, 0.83, 0.275], r: [0, 0, -0.2 * PI], ...SHINY })
    .add(rbox(0.16, 0.16, 0.13, 0.015), '#ffd74a', { p: [0.27, 0.8, 0.18], r: [0, 0.7, 0] });
  for (const [x, y] of [[0.25, 0.83], [0.3, 0.77]]) torso.add(sph(0.025), '#c99415', { p: [x, y, 0.27], line: false });
  for (let i = 0; i < 10; i++) { const a = -1.5 + i * 0.33; torso.add(cyl(0.022, 0.022, 0.085, 6), gold, { p: [Math.sin(a) * 0.28, 0.84, Math.cos(a) * 0.255], ...SHINY, line: false }); }
  torso.add(new THREE.OctahedronGeometry(0.07), gold, { p: [0.14, 1.16, 0.27], s: [1.2, 1.2, 0.4], ...SHINY })
    .add(tor(0.14, 0.055), red, { p: [0, 1.4, 0], r: [PI / 2 + 0.2, 0, 0] })
    .add(cone(0.15, 0.24, 3), red, { p: [0, 1.29, 0.19], r: [PI - 0.25, PI, 0], s: [1.3, 1, 0.3] });

  const head = new Part([0, 1.45, 0]);
  head.add(sph(0.37, 26, 20), fur, { p: [0, 1.82, 0], s: [1.04, 0.97, 0.94] })
    .add(sph(0.18), '#ddd3c7', { p: [0, 1.7, 0.27], s: [1.2, 0.85, 1] })
    .add(sph(0.065), '#e0756f', { p: [0, 1.77, 0.46] })
    .smile([0, 1.68, 0.44], 0.095, 0.016, '#3a1a12', false, PI * 0.7)
    .add(rbox(0.04, 0.075, 0.03, 0.008), '#ffffff', { p: [-0.023, 1.57, 0.415] })
    .add(rbox(0.04, 0.075, 0.03, 0.008), '#ffffff', { p: [0.023, 1.57, 0.415] })
    .eye(-0.15, 1.9, 0.31, 0.095, '#1c100a').eye(0.15, 1.9, 0.31, 0.095, '#1c100a')
    .tube([[-0.28, 2.06, 0.3], [-0.15, 2.03, 0.39], [-0.04, 1.97, 0.4]], [0.022, 0.034, 0.02], '#2e2016', { line: false })
    .tube([[0.28, 2.06, 0.3], [0.15, 2.03, 0.39], [0.04, 1.97, 0.4]], [0.022, 0.034, 0.02], '#2e2016', { line: false })
    .add(rbox(0.11, 0.04, 0.02, 0.008), '#e0a870', { p: [0, 1.85, 0.41], r: [0, 0, 0.15] });
  for (const s of [-1, 1]) {
    head.add(sph(0.27), fur, { p: [s * 0.52, 2.2, -0.08], s: [1, 1.05, 0.28], r: [0, s * 0.25, 0] })
      .add(sph(0.2), pink, { p: [s * 0.52, 2.2, -0.03], s: [1, 1.05, 0.2], r: [0, s * 0.25, 0], line: false });
    for (const dy of [-0.03, 0.05]) head.bone([s * 0.13, 1.71 + dy * 0.4, 0.42], [s * 0.5, 1.72 + dy, 0.3], 0.005, 0.003, '#ffffff', { line: false });
  }
  head.add(cyl(0.6, 0.6, 0.045, 28), hat, { p: [0, 2.16, -0.02], r: [-0.08, 0, 0], s: [1, 1, 0.82] })
    .add(lathe([[0.31, 2.17], [0.29, 2.4], [0.22, 2.52], [0.1, 2.49], [0.02, 2.52]]), hat, { p: [0, 0, -0.04] })
    .add(cyl(0.302, 0.315, 0.09, 24), cow, { p: [0, 2.23, -0.04] })
    .add(new THREE.OctahedronGeometry(0.1), gold, { p: [0, 2.26, 0.28], s: [1.2, 1.2, 0.35], ...SHINY });
  for (let i = 0; i < 5; i++) { const a = i / 5 * PI * 2; head.add(cone(0.035, 0.11, 4), gold, { p: [Math.sin(a) * 0.085, 2.26 + Math.cos(a) * 0.085, 0.29], r: [0, 0, -a], s: [1, 1, 0.35], ...SHINY }); }

  const [armR, hR] = armPart(-1, { upper: shirt, lower: shirt, hand: '#6a3c1e', el: [0.52, 1.07, 0.06], hd: [0.63, 1.02, 0.28] });
  pistol(armR, hR, steel, cow, 0.05, 0.42);
  armR.add(tor(0.1, 0.018), '#c9a45c', { p: [hR[0] - 0.02, hR[1] - 0.18, hR[2]], r: [0, 0.4, 0] }).add(tor(0.09, 0.018), '#c9a45c', { p: [hR[0] + 0.02, hR[1] - 0.2, hR[2] + 0.02], r: [0.3, 0.2, 0] });
  const [armL, hL] = armPart(1, { upper: shirt, lower: shirt, hand: '#6a3c1e', el: [0.58, 1.24, 0.12], hd: [0.66, 1.34, 0.34] });
  pistol(armL, hL, gold, cow, 0.065, 0.46);
  const tail = new Part([0, 0.75, -0.22]);
  tail.tube([[0, 0.75, -0.22], [0.1, 0.42, -0.6], [0.45, 0.32, -0.75], [0.8, 0.52, -0.55], [0.92, 0.82, -0.4]], [0.05, 0.042, 0.035, 0.025, 0.01], pink)
    .add(tor(0.05, 0.022), '#c9a45c', { p: [0.62, 0.39, -0.69], r: [0, 1.2, 0] });
  return { torso, head, armL, armR, ...legs, tail };
}

/* ---------- BART: skelet bombaçı ---------- */
function modelBart(c) {
  const bone = '#efe6cf', boneD = '#d6c9a8', leather = '#6e4526', leatherD = '#472b16', pants = '#5a5b48', boot = '#5c3a22', gold = '#d9a93a', hat = '#6b4a2c';
  const legs = legsPair({ hip: 0.74, x: 0.15, thigh: pants, shin: pants, boot, big: 1.08 });
  for (const [k, s] of [['legR', -1], ['legL', 1]]) legs[k].add(tor(0.11, 0.035), '#7a5030', { p: [s * 0.24, 0.28, 0], r: [PI / 2, 0, 0] }).add(rbox(0.11, 0.1, 0.03, 0.01), '#7d6a45', { p: [s * 0.23, 0.55, 0.13], r: [0, 0, 0.3] });
  const torso = new Part([0, 0.8, 0]);
  torso.add(sph(0.23), pants, { p: [0, 0.78, 0], s: [1.1, 0.75, 0.9] })
    .bone([0, 0.82, -0.06], [0, 1.4, -0.04], 0.055, 0.055, boneD);
  for (let i = 0; i < 4; i++) torso.add(tor(0.17 - (i === 3 ? 0.03 : 0), 0.03), bone, { p: [0, 0.98 + i * 0.1, 0], r: [PI / 2, 0, 0], s: [1.1, 0.9, 1] });
  torso.add(lathe([[0.25, 0.9], [0.29, 1.1], [0.31, 1.24], [0.22, 1.37], [0.12, 1.4]], 30, 0.75, PI * 2 - 1.5), leather, { s: [1, 1, 0.95] })
    .add(tor(0.25, 0.055), leatherD, { p: [0, 0.86, 0], r: [PI / 2, 0, 0], s: [1.02, 0.9, 1] })
    .add(rbox(0.17, 0.14, 0.05, 0.02), '#b9bfc8', { p: [0, 0.86, 0.26], ...SHINY })
    .add(new THREE.OctahedronGeometry(0.06), gold, { p: [0, 0.86, 0.3], s: [1, 1, 0.4], ...SHINY })
    .tube([[-0.27, 1.36, 0.12], [-0.02, 1.16, 0.29], [0.24, 0.94, 0.22]], [0.045, 0.05, 0.045], leatherD);
  ['#e8702a', '#4aa8d8', '#9a4ad0', '#e8702a', '#5ac06a'].forEach((col, i) => torso.add(cyl(0.035, 0.035, 0.14, 8), col, { p: [-0.21 + i * 0.1, 1.31 - i * 0.085, 0.3 - Math.abs(i - 2) * 0.02], r: [0, 0, -0.75], ...SHINY }));
  torso.add(rbox(0.46, 0.5, 0.24, 0.09), leatherD, { p: [0, 1.08, -0.34] }); // bel çantası
  const bomb = (p, x, y, z, r, col = '#3b3a48') => p.add(sph(r), col, { p: [x, y, z], ...SHINY }).add(cyl(r * 0.3, r * 0.3, r * 0.35, 8), '#8a8d96', { p: [x, y + r, z] }).add(sph(r * 0.28), '#ffb020', { p: [x + r * 0.2, y + r * 1.4, z], ...GLOW });
  bomb(torso, -0.26, 1.42, -0.36, 0.14); bomb(torso, 0.27, 1.36, -0.34, 0.12, '#e8802a'); bomb(torso, 0.34, 1.05, -0.32, 0.11);
  for (let i = 0; i < 3; i++) torso.add(cyl(0.05, 0.05, 0.3, 8), '#cf3b30', { p: [-0.33 + i * 0.07, 0.95, -0.34], r: [0, 0, 0.3] });

  const head = new Part([0, 1.45, 0]);
  head.add(cyl(0.07, 0.07, 0.14, 8), boneD, { p: [0, 1.46, 0] })
    .add(sph(0.43, 28, 22), bone, { p: [0, 1.94, 0], s: [1.06, 0.96, 0.92] })
    .add(rbox(0.46, 0.2, 0.36, 0.085), bone, { p: [0, 1.62, 0.1] })
    .add(rbox(0.36, 0.075, 0.03, 0.01), '#2a120c', { p: [0, 1.68, 0.285] });
  for (let i = -3; i <= 3; i++) head.add(rbox(0.044, 0.07, 0.035, 0.008), '#fffaf0', { p: [i * 0.052, 1.695, 0.3], line: false });
  for (const [s, col] of [[-1, '#ff6a1a'], [1, '#4dff7c']]) {
    head.add(sph(0.14), '#1a0f0c', { p: [s * 0.17, 1.93, 0.33], s: [1, 1.05, 0.45] })
      .add(sph(0.062), col, { p: [s * 0.17, 1.93, 0.405], ...GLOW });
  }
  head.add(cone(0.05, 0.09, 3), '#2a1a14', { p: [0, 1.8, 0.4], r: [PI, 0, 0] });
  const hair = ['#e8408a', '#f7a21a', '#35b8d8', '#9a4ad0'];
  for (const s of [-1, 1]) for (let i = 0; i < 5; i++) head.add(cone(0.075, 0.32, 5), hair[(i + (s > 0 ? 1 : 0)) % 4], { p: [s * (0.42 + (i % 2) * 0.04), 2.03 - i * 0.095, -0.06 + i * 0.015], r: [0, 0, s * (1.75 + i * 0.22)] });
  head.add(tor(0.42, 0.065), '#c3356e', { p: [0, 2.13, -0.01], r: [PI / 2 - 0.08, 0, 0], s: [1.04, 0.97, 1] });
  for (const s of [-1, 1]) head.add(tor(0.11, 0.035), gold, { p: [s * 0.15, 2.19, 0.37], r: [-0.2, s * 0.3, 0], ...SHINY }).add(sph(0.085), s < 0 ? '#bfeaff' : '#ffb14a', { p: [s * 0.15, 2.19, 0.36], s: [1, 1, 0.4], ...SHINY });
  head.add(lathe([[0.64, 2.26], [0.46, 2.28], [0.36, 2.42], [0.3, 2.62], [0.02, 2.66]], 3, PI), hat, { p: [0, 0.03, -0.06], s: [1.15, 1, 1.05] })
    .add(tor(0.68, 0.035), '#8a6438', { p: [0, 2.3, -0.06], r: [PI / 2, 0, PI / 2], s: [0.98, 0.9, 1] })
    .add(new THREE.OctahedronGeometry(0.11), gold, { p: [0, 2.48, 0.29], s: [1.2, 1.2, 0.35], ...SHINY });

  // sağ əl: kremn tapança; sol əl: yanan bal qabağı bombası
  const [armR, hR] = armPart(-1, { upper: bone, lower: boneD, hand: leatherD, el: [0.54, 1.07, 0.04], hd: [0.62, 1.0, 0.27], r: 0.065 });
  pistol(armR, hR, '#8f97a3', leather, 0.055, 0.44);
  const [armL, hL] = armPart(1, { upper: bone, lower: boneD, hand: leatherD, el: [0.6, 1.24, 0.06], hd: [0.7, 1.52, 0.2], r: 0.065 });
  const [bx, by, bz] = [hL[0], hL[1] + 0.27, hL[2]];
  armL.add(sph(0.24), '#3a3844', { p: [bx, by, bz], ...SHINY }).add(cyl(0.07, 0.07, 0.09, 10), '#8a8d96', { p: [bx, by + 0.24, bz] })
    .tube([[bx, by + 0.27, bz], [bx + 0.02, by + 0.38, bz], [bx + 0.11, by + 0.41, bz]], [0.022, 0.018, 0.014], '#a8804a')
    .add(new THREE.OctahedronGeometry(0.085), '#ffc12a', { p: [bx + 0.14, by + 0.43, bz], ...GLOW });
  for (const s of [-1, 1]) armL.add(cone(0.05, 0.09, 3), '#ff9a1f', { p: [bx + s * 0.085, by + 0.06, bz + 0.225], r: [0.2, 0, 0], s: [1, 1, 0.3], ...GLOW });
  for (let i = -2; i <= 2; i++) armL.add(rbox(0.055, 0.05 + (i % 2 ? 0.03 : 0), 0.02, 0.008), '#ff9a1f', { p: [bx + i * 0.05, by - 0.075 + i * i * 0.012, bz + 0.228], ...GLOW });
  return { torso, head, armL, armR, ...legs };
}

/* ---------- GEAO-BOLT: robot ---------- */
function modelGeao(c) {
  const teal = '#5fa9ac', tealD = '#3f7f86', steel = '#8d949e', dark = '#484d57', red = '#cf4436', yellow = '#f2c230', cyan = '#7fe8ff';
  const legs = {};
  for (const [k, s] of [['legR', -1], ['legL', 1]]) {
    const L = legs[k] = new Part([s * 0.19, 0.74, 0]);
    L.bone([s * 0.16, 0.74, 0], [s * 0.27, 0.48, 0.03], 0.07, 0.065, steel, SHINY).ball([s * 0.27, 0.48, 0.03], 0.1, dark, SHINY)
      .bone([s * 0.27, 0.48, 0.03], [s * 0.31, 0.24, 0], 0.065, 0.065, steel, SHINY)
      .add(cyl(0.11, 0.19, 0.27, 12), teal, { p: [s * 0.32, 0.22, 0] })
      .add(rbox(0.3, 0.12, 0.42, 0.04), dark, { p: [s * 0.32, 0.07, 0.07] })
      .add(sph(0.045), yellow, { p: [s * 0.32, 0.25, 0.17], line: false });
  }
  const torso = new Part([0, 0.8, 0]);
  torso.add(sph(0.2), red, { p: [0, 0.8, 0], s: [1.2, 0.75, 1] })
    .add(cyl(0.12, 0.12, 0.14, 12), dark, { p: [0, 0.95, 0] })
    .add(lathe([[0.2, 0.98], [0.31, 1.08], [0.34, 1.28], [0.27, 1.4], [0.08, 1.45]]), teal, { s: [1, 1, 0.85] })
    .add(rbox(0.46, 0.11, 0.07, 0.03), yellow, { p: [0, 1.07, 0.26] });
  for (let i = -2; i <= 2; i++) torso.add(rbox(0.04, 0.13, 0.02, 0.006), '#2a2a2e', { p: [i * 0.095, 1.07, 0.3], r: [0, 0, 0.55], line: false });
  torso.add(tor(0.11, 0.035), steel, { p: [0, 1.25, 0.28], ...SHINY }).add(sph(0.085), cyan, { p: [0, 1.25, 0.28], s: [1, 1, 0.6], ...GLOW })
    .add(rbox(0.34, 0.38, 0.16, 0.05), dark, { p: [0, 1.17, -0.32] });
  for (const s of [-1, 1]) torso.add(cyl(0.085, 0.085, 0.3, 10), '#b98a52', { p: [s * 0.11, 1.15, -0.43], ...SHINY })
    .add(sph(0.15), red, { p: [s * 0.36, 1.34, 0] })
    .tube([[s * 0.16, 1.3, -0.35], [s * 0.3, 1.45, -0.36], [s * 0.42, 1.52, -0.3]], [0.035, 0.035, 0.035], steel, SHINY);

  const head = new Part([0, 1.45, 0]);
  head.add(cyl(0.09, 0.11, 0.1, 10), dark, { p: [0, 1.47, 0] })
    .add(cyl(0.34, 0.36, 0.4, 24), teal, { p: [0, 1.72, 0] })
    .add(dome(0.34), teal, { p: [0, 1.92, 0] })
    .add(tor(0.35, 0.03), tealD, { p: [0, 1.92, 0], r: [PI / 2, 0, 0] })
    .add(tor(0.23, 0.055), steel, { p: [0, 1.82, 0.32], ...SHINY })
    .add(sph(0.22), '#14222e', { p: [0, 1.82, 0.28], s: [1, 1, 0.5] })
    .add(rbox(0.035, 0.11, 0.02, 0.01), cyan, { p: [-0.085, 1.83, 0.4], ...GLOW })
    .bone([-0.135, 1.875, 0.395], [-0.04, 1.89, 0.395], 0.014, 0.014, cyan, GLOW)
    .bone([0.04, 1.87, 0.395], [0.125, 1.835, 0.4], 0.016, 0.016, cyan, GLOW).bone([0.125, 1.835, 0.4], [0.04, 1.79, 0.395], 0.016, 0.016, cyan, GLOW)
    .add(cyl(0.19, 0.19, 0.08, 16), steel, { p: [0.1, 2.24, -0.02], r: [0, 0, -0.3], ...SHINY })
    .tube([[0.14, 2.27, -0.02], [0.22, 2.4, -0.02], [0.33, 2.43, 0.02]], [0.06, 0.055, 0.05], steel, SHINY)
    .bone([-0.1, 2.22, 0], [-0.17, 2.52, 0], 0.014, 0.012, dark)
    .add(sph(0.06), cyan, { p: [-0.175, 2.56, 0], ...GLOW });
  for (const s of [-1, 1]) head.add(cyl(0.1, 0.1, 0.07, 14), steel, { p: [s * 0.36, 1.8, 0], r: [0, 0, PI / 2], ...SHINY }).add(sph(0.04), dark, { p: [s * 0.4, 1.8, 0] });
  for (let i = 0; i < 14; i++) { const a = i / 14 * PI * 2; head.add(sph(0.018, 5, 4), '#d9dee6', { p: [Math.sin(a) * 0.36, 1.57, Math.cos(a) * 0.36], line: false }); }

  // sağ əl: elektrik topu; sol əl: maqnit qısqac
  const [armR, hR] = armPart(-1, { upper: steel, lower: teal, hand: dark, el: [0.55, 1.12, 0.05], hd: [0.66, 1.24, 0.26], r: 0.08, sh: [0.37, 1.32, 0] });
  const [x, y, z] = [hR[0] - 0.02, hR[1] + 0.16, hR[2]];
  armR.bone([x, y - 0.14, z - 0.1], [x - 0.04, y + 0.18, z + 0.22], 0.14, 0.14, steel, SHINY)
    .bone([x - 0.005, y - 0.04, z - 0.02], [x - 0.012, y + 0.03, z + 0.05], 0.155, 0.155, yellow)
    .bone([x - 0.04, y + 0.18, z + 0.22], [x - 0.055, y + 0.29, z + 0.32], 0.17, 0.17, dark, SHINY)
    .add(sph(0.085), cyan, { p: [x - 0.06, y + 0.34, z + 0.36], ...GLOW })
    .tube([[x - 0.06, y + 0.38, z + 0.38], [x - 0.15, y + 0.45, z + 0.4], [x - 0.08, y + 0.52, z + 0.44], [x - 0.19, y + 0.62, z + 0.46]], [0.022, 0.018, 0.016, 0.004], cyan, GLOW);
  for (let i = 0; i < 3; i++) armR.add(rbox(0.035, 0.1, 0.02, 0.008), cyan, { p: [x - 0.14, y - 0.05 + i * 0.07, z + 0.03 + i * 0.075], ...GLOW });
  const [armL, hL] = armPart(1, { upper: steel, lower: teal, hand: dark, el: [0.6, 1.1, 0.04], hd: [0.72, 0.9, 0.16], r: 0.08, sh: [0.37, 1.32, 0] });
  armL.add(tor(0.14, 0.05, PI), steel, { p: [hL[0], hL[1] - 0.08, hL[2]], ...SHINY });
  for (const s of [-1, 1]) armL.add(rbox(0.1, 0.17, 0.1, 0.02), red, { p: [hL[0] + s * 0.14, hL[1] - 0.16, hL[2]] }).add(rbox(0.1, 0.07, 0.1, 0.01), '#e8edf2', { p: [hL[0] + s * 0.14, hL[1] - 0.28, hL[2]], ...SHINY });
  armL.tube([[hL[0] - 0.1, hL[1] - 0.29, hL[2]], [hL[0] - 0.03, hL[1] - 0.25, hL[2] + 0.02], [hL[0] + 0.02, hL[1] - 0.32, hL[2]], [hL[0] + 0.1, hL[1] - 0.29, hL[2]]], [0.01, 0.014, 0.014, 0.01], cyan, GLOW);
  return { torso, head, armL, armR, ...legs };
}

/* ---------- RONİN: samuray mexanizmi (c.mecha → Polad Ronin kostyumu) ---------- */
function modelRonin(c) {
  const { iron, plate, joint, trim, cloth, eye, blade } = c, m = !!c.mecha;
  const legs = {};
  for (const [k, s] of [['legR', -1], ['legL', 1]]) {
    const L = legs[k] = new Part([s * 0.22, 0.76, 0]);
    L.bone([s * 0.19, 0.76, 0], [s * 0.34, 0.47, 0.02], 0.16, 0.13, iron, SHINY).ball([s * 0.34, 0.47, 0.02], 0.12, joint, SHINY)
      .bone([s * 0.34, 0.47, 0.02], [s * 0.39, 0.16, 0], 0.14, 0.17, m ? plate : iron, SHINY)
      .add(rbox(0.36, 0.15, 0.46, 0.05), iron, { p: [s * 0.4, 0.085, 0.08], ...SHINY })
      .add(rbox(0.22, 0.22, 0.07, 0.03), plate, { p: [s * 0.36, 0.46, 0.14], r: [-0.1, 0, 0] })
      .add(tor(0.15, 0.035), m ? trim : '#b98f54', { p: [s * 0.38, 0.27, 0.01], r: [PI / 2, 0, 0] })
      .add(tor(0.085, 0.016), trim, { p: [s * 0.36, 0.46, 0.185], ...SHINY });
    if (m) L.add(cyl(0.11, 0.11, 0.1, 16), '#23262e', { p: [s * 0.55, 0.3, -0.02], r: [0, 0, PI / 2] }).add(cyl(0.045, 0.045, 0.11, 10), '#c6ccd6', { p: [s * 0.56, 0.3, -0.02], r: [0, 0, PI / 2], ...SHINY });
  }
  const torso = new Part([0, 0.85, 0]);
  torso.add(sph(0.27), joint, { p: [0, 0.82, 0], s: [1.15, 0.75, 0.95] })
    .add(lathe([[0.25, 0.92], [0.4, 1.08], [0.47, 1.3], [0.4, 1.46], [0.16, 1.54]]), iron, { s: [1, 1, 0.82], kind: 'shiny' })
    .add(tor(0.29, 0.065), m ? '#aab1bd' : '#c3a267', { p: [0, 0.95, 0], r: [PI / 2, 0, 0], s: [1.03, 0.9, 1] });
  if (m) { // zireh panelləri və işıqlı nüvə
    torso.add(rbox(0.3, 0.2, 0.1, 0.03), plate, { p: [-0.17, 1.32, 0.34], r: [0, -0.3, 0.12], ...SHINY })
      .add(rbox(0.3, 0.2, 0.1, 0.03), plate, { p: [0.17, 1.32, 0.34], r: [0, 0.3, -0.12], ...SHINY })
      .add(new THREE.OctahedronGeometry(0.11), eye, { p: [0, 1.17, 0.4], s: [1, 1.3, 0.5], ...GLOW });
    for (let i = 0; i < 3; i++) torso.add(rbox(0.26 - i * 0.04, 0.04, 0.05, 0.012), trim, { p: [0, 1.05 - i * 0.06, 0.33 - i * 0.02], ...SHINY });
  } else {
    torso.add(tor(0.11, 0.025), trim, { p: [0, 1.24, 0.385], ...SHINY });
    for (let i = 0; i < 5; i++) { const a = i / 5 * PI * 2; torso.add(sph(0.038), trim, { p: [Math.sin(a) * 0.05, 1.24 + Math.cos(a) * 0.05, 0.39], s: [1, 1, 0.4], ...SHINY, line: false }); }
    torso.ball([0, 0.94, 0.3], 0.085, '#c3a267').tube([[0.02, 0.92, 0.33], [0.09, 0.76, 0.34], [0.11, 0.6, 0.31]], [0.04, 0.035, 0.028], '#c3a267')
      .tube([[-0.02, 0.92, 0.33], [-0.07, 0.78, 0.35], [-0.06, 0.64, 0.33]], [0.04, 0.035, 0.028], '#c3a267');
    for (const s of [-1, 1]) torso.ball([s * 0.25, 1.33, 0.32], 0.05, trim, SHINY).tube([[s * 0.25, 1.3, 0.35], [s * 0.26, 1.15, 0.4], [s * 0.26, 1.04, 0.37]], [0.02, 0.05, 0.02], '#c7322f');
  }
  for (const s of [-1, 0, 1]) torso.add(rbox(0.25, 0.27, 0.06, 0.02), iron, { p: [s * 0.27, 0.72, 0.27 - Math.abs(s) * 0.06], r: [-0.18, s * 0.45, 0], ...SHINY })
    .add(rbox(0.26, 0.07, 0.075, 0.02), plate, { p: [s * 0.28, 0.6, 0.295 - Math.abs(s) * 0.06], r: [-0.18, s * 0.45, 0] });
  torso.add(tor(0.2, 0.095), cloth, { p: [0, 1.52, 0.02], r: [PI / 2 + 0.2, 0, 0], s: [1.08, 1, 1] })
    // arxadakı borulu qazan
    .add(cyl(0.21, 0.21, 0.72, 16), m ? '#c3c8d2' : '#3f6b4f', { p: [0, 1.4, -0.46], r: [0, 0, PI / 2], ...SHINY })
    .add(tor(0.215, 0.035), m ? trim : '#b98f54', { p: [-0.2, 1.4, -0.46], r: [0, PI / 2, 0] })
    .add(tor(0.215, 0.035), m ? trim : '#b98f54', { p: [0.2, 1.4, -0.46], r: [0, PI / 2, 0] });
  for (const s of [-1, 1]) torso.tube([[s * 0.36, 1.42, -0.46], [s * 0.52, 1.55, -0.46], [s * 0.55, 1.85, -0.44]], [0.085, 0.08, 0.075], '#868d98', SHINY)
    .add(sph(0.075), '#cfefff', { p: [s * 0.56, 1.98, -0.43], ...GLOW }).add(sph(0.1), '#e8f8ff', { p: [s * 0.6, 2.12, -0.43], kind: 'glow', line: false });

  const head = new Part([0, 1.55, 0]);
  head.add(sph(0.29, 22, 18), iron, { p: [0, 1.82, 0.03], ...SHINY })
    .add(rbox(0.36, 0.2, 0.14, 0.05), m ? '#c3c8d2' : '#848b96', { p: [0, 1.73, 0.25], ...SHINY })
    .add(rbox(0.4, 0.09, 0.07, 0.025), '#14161c', { p: [0, 1.88, 0.285] });
  for (const s of [-1, 1]) {
    head.add(rbox(0.11, 0.045, 0.02, 0.01), eye, { p: [s * 0.095, 1.885, 0.325], r: [0, 0, s * 0.22], ...GLOW });
    if (m) head.add(rbox(0.07, 0.3, 0.2, 0.025), plate, { p: [s * 0.33, 1.87, 0.02], ...SHINY }).add(cone(0.05, 0.22, 4), trim, { p: [s * 0.33, 2.1, 0.02], ...SHINY });
    else head.add(cone(0.035, 0.13, 8), '#e8d9b0', { p: [s * 0.095, 1.71, 0.33], r: [0.2, 0, s * 0.25] });
  }
  if (!m) head.smile([0, 1.69, 0.325], 0.075, 0.018, '#14161c', true, PI * 0.8);
  else for (let i = -1; i <= 1; i++) head.add(rbox(0.03, 0.11, 0.02, 0.008), '#2a2e38', { p: [i * 0.07, 1.72, 0.325] });
  head.add(dome(0.36), m ? plate : iron, { p: [0, 1.95, 0], ...SHINY })
    .add(tor(0.36, 0.035), trim, { p: [0, 1.96, 0], r: [PI / 2, 0, 0], ...SHINY })
    .add(lathe([[0.37, 1.95], [0.55, 1.72], [0.57, 1.7]], 24, PI * 0.42, PI * 1.16), plate, { kind: 'shiny' });
  if (m) head.add(rbox(0.08, 0.14, 0.5, 0.03), trim, { p: [0, 2.3, -0.02], ...SHINY }).add(new THREE.OctahedronGeometry(0.09), eye, { p: [0, 2.12, 0.34], s: [1, 1, 0.5], ...GLOW });
  else {
    head.add(sph(0.085), trim, { p: [0, 2.14, 0.32], s: [1, 1, 0.45], ...SHINY });
    for (const s of [-1, 1]) head.tube([[s * 0.04, 2.19, 0.33], [s * 0.2, 2.28, 0.31], [s * 0.34, 2.46, 0.26], [s * 0.38, 2.62, 0.22]], [0.055, 0.05, 0.035, 0.004], trim, { flat: 0.35, up: [0, 0, 1], kind: 'shiny' });
  }

  const sh = [0.5, 1.38, 0];
  const armFor = (s, hd) => {
    const [A, H] = armPart(s, { upper: joint, lower: m ? plate : '#3f6b4f', hand: iron, el: [0.66, 1.1, 0.04], hd, r: 0.115, sh });
    for (let i = 0; i < 3; i++) A.add(rbox(0.38 - i * 0.02, 0.1, 0.44 - i * 0.03, 0.04), i === 0 ? plate : iron, { p: [s * (0.57 + i * 0.07), 1.52 - i * 0.11, 0], r: [0, 0, -s * 0.5], ...SHINY })
      .add(rbox(0.385 - i * 0.02, 0.025, 0.445 - i * 0.03, 0.01), trim, { p: [s * (0.555 + i * 0.07), 1.475 - i * 0.11, 0], r: [0, 0, -s * 0.5], line: false });
    A.add(tor(0.125, 0.04), m ? trim : '#c7322f', { p: [s * 0.71, H[1] + 0.08, H[2] * 0.7], r: [PI / 2 - 0.5, 0, 0] });
    if (m) A.add(cyl(0.15, 0.15, 0.12, 18), '#23262e', { p: [s * 0.82, 1.45, -0.02], r: [0, 0, PI / 2] }).add(cyl(0.065, 0.065, 0.13, 12), '#c6ccd6', { p: [s * 0.83, 1.45, -0.02], r: [0, 0, PI / 2], ...SHINY });
    else for (let i = 0; i < 3; i++) A.add(cone(0.04, 0.1, 6), '#cfd5de', { p: [s * 0.79, H[1] + 0.06 + i * 0.1, 0.03], r: [0, 0, -s * PI / 2], ...SHINY });
    return [A, H];
  };
  // sağ əl: enerji katanası
  const [armR, hR] = armFor(-1, [0.72, 0.92, 0.2]);
  const [x, y, z] = hR;
  armR.bone([x + 0.1, y + 0.07, z - 0.14], [x - 0.04, y - 0.03, z + 0.09], 0.045, 0.045, '#1c1c24')
    .add(tor(0.085, 0.03), trim, { p: [x - 0.07, y - 0.05, z + 0.13], r: [0.45, -0.55, 0], ...SHINY })
    .tube([[x - 0.09, y - 0.06, z + 0.16], [x - 0.3, y - 0.2, z + 0.5], [x - 0.48, y - 0.3, z + 0.8], [x - 0.58, y - 0.32, z + 1.02]], [0.075, 0.085, 0.07, 0.006], blade, { kind: 'glow', flat: 0.22, up: [0, 1, 0], seg: 30 })
    .tube([[x - 0.1, y - 0.02, z + 0.18], [x - 0.3, y - 0.14, z + 0.5], [x - 0.48, y - 0.23, z + 0.8]], [0.012, 0.015, 0.006], '#ffffff', GLOW);
  const [armL] = armFor(1, [0.74, 0.96, 0.14]);
  armL.bone([0.62, 0.86, 0.22], [0.98, 1.02, -0.42], 0.05, 0.05, '#20202a').bone([0.6, 0.85, 0.25], [0.5, 0.81, 0.45], 0.042, 0.042, '#1c1c24')
    .add(tor(0.065, 0.022), trim, { p: [0.62, 0.86, 0.22], r: [0.2, -0.5, 0], ...SHINY });
  const flap = new Part([0.12, 1.55, -0.2]);
  flap.tube([[0.12, 1.55, -0.2], [0.48, 1.7, -0.3], [0.8, 1.66, -0.34], [1.0, 1.48, -0.36]], [0.06, 0.1, 0.11, 0.05], cloth, { flat: 0.2, up: [0, 1, 0] });
  // çiyindəki kiçik qurbağa
  torso.add(sph(0.11), '#5cb84a', { p: [-0.5, 1.74, 0.06], s: [1, 0.85, 0.9] }).add(sph(0.075), '#e8e6b0', { p: [-0.5, 1.72, 0.13], s: [1, 0.8, 0.5], line: false });
  for (const s of [-1, 1]) torso.add(sph(0.045), '#5cb84a', { p: [-0.5 + s * 0.055, 1.84, 0.08] }).add(sph(0.022), '#20150f', { p: [-0.5 + s * 0.055, 1.845, 0.12], line: false });
  return { torso, head, armL, armR, ...legs, flapA: flap };
}

/* ---------- İLDIRIM LONİ: fırtına yarışçısı kostyumu ---------- */
function modelStormLoni(c) {
  const fur = '#d9b98c', light = '#f2e2c4', pink = '#f0a7a0', suit = '#25294a', suit2 = '#14b8a6', violet = '#8b5cf6', arc = '#8ff7ff', boot = '#2b2f55';
  const legs = legsPair({ hip: 0.74, thigh: suit, shin: suit2, boot, sole: violet, big: 1.05 });
  for (const [k, s] of [['legR', -1], ['legL', 1]]) legs[k].add(rbox(0.05, 0.22, 0.03, 0.01), arc, { p: [s * 0.31, 0.56, 0.11], r: [0, 0, s * 0.25], ...GLOW });
  const torso = new Part([0, 0.8, 0]);
  torso.add(lathe([[0.22, 0.72], [0.25, 0.92], [0.3, 1.18], [0.23, 1.34], [0.09, 1.41]]), suit, { s: [1, 1, 0.88] })
    .add(tor(0.25, 0.04), violet, { p: [0, 0.86, 0], r: [PI / 2, 0, 0], s: [1.02, 0.9, 1] });
  for (const s of [-1, 1]) torso.tube([[s * 0.24, 1.3, 0.1], [s * 0.14, 1.12, 0.26], [s * 0.04, 0.96, 0.24]], [0.03, 0.035, 0.015], suit2)
    .add(sph(0.12), violet, { p: [s * 0.3, 1.3, 0] });
  torso.add(new THREE.OctahedronGeometry(0.075), arc, { p: [0, 1.2, 0.27], s: [1.3, 1, 0.4], ...GLOW })
    .add(sph(0.13), light, { p: [0, 0.82, -0.3] });
  const head = new Part([0, 1.45, 0]);
  head.add(sph(0.37, 26, 20), fur, { p: [0, 1.8, 0] })
    .add(sph(0.17), light, { p: [0, 1.68, 0.27], s: [1.25, 0.85, 0.95] })
    .add(sph(0.05), '#d9736c', { p: [0, 1.75, 0.45] })
    .smile([0, 1.66, 0.43], 0.09, 0.015, '#4a2218', false, PI * 0.7)
    .add(rbox(0.07, 0.07, 0.03, 0.01), '#ffffff', { p: [0, 1.575, 0.415] })
    .eye(-0.14, 1.87, 0.31, 0.1, '#3a2210').eye(0.14, 1.87, 0.31, 0.1, '#3a2210')
    // alında qaldırılmış yarış eynəyi
    .add(tor(0.355, 0.04), violet, { p: [0, 2.05, 0], r: [PI / 2 - 0.12, 0, 0] });
  for (const s of [-1, 1]) {
    head.add(tor(0.1, 0.035), violet, { p: [s * 0.13, 2.09, 0.31], r: [-0.3, s * 0.3, 0], ...SHINY })
      .add(sph(0.085), arc, { p: [s * 0.13, 2.09, 0.3], s: [1, 1, 0.45], ...SHINY })
      .tube([[s * 0.15, 2.1, -0.04], [s * 0.23, 2.5, -0.06], [s * 0.3, 2.86, -0.1], [s * 0.37, 3.06, -0.16]], [0.095, 0.13, 0.11, 0.02], fur, { flat: 0.45, up: [1, 0, 0] })
      .tube([[s * 0.17, 2.22, 0.015], [s * 0.24, 2.53, 0.005], [s * 0.3, 2.83, -0.045]], [0.035, 0.07, 0.025], pink, { flat: 0.3, up: [1, 0, 0], line: false });
  }
  const armFor = (s, el, hd) => armPart(s, { upper: suit, lower: suit2, hand: violet, el, hd });
  const [armR, hR] = armFor(-1, [0.52, 1.1, 0.06], [0.58, 1.12, 0.3]);
  const [x, y, z] = hR;
  armR.bone([x, y - 0.1, z - 0.05], [x, y + 0.05, z + 0.02], 0.05, 0.055, '#20243c')
    .add(rbox(0.2, 0.17, 0.42, 0.06), violet, { p: [x, y + 0.13, z + 0.12], ...SHINY });
  for (const d of [-0.075, 0.075]) armR.add(cone(0.075, 0.34, 10), '#ff8a1f', { p: [x + d, y + 0.15, z + 0.5], r: [PI / 2, 0, 0] })
    .tube([[x + d, y + 0.15, z + 0.66], [x + d * 2.2, y + 0.24, z + 0.72], [x + d, y + 0.2, z + 0.82]], [0.018, 0.014, 0.003], arc, GLOW);
  const [armL] = armFor(1, [0.55, 1.08, 0], [0.56, 0.86, 0.1]);
  for (const [A, s] of [[armR, -1], [armL, 1]]) A.tube([[s * 0.5, 1.36, 0.08], [s * 0.66, 1.26, 0.1], [s * 0.6, 1.14, 0.12], [s * 0.74, 1.0, 0.14]], [0.012, 0.018, 0.014, 0.003], arc, GLOW);
  return { torso, head, armL, armR, ...legs };
}

/* =====================  Cədvəl  ===================== */
Object.assign(CHARS, {
  scrap: { menuRy: 0.3, name: 'SCRAP', rarity: 'EFSANEVİ', type: 'KORSAN', build: modelScrap, anim: 'shoot', swing: [0.1, 0.1],
    hp: 6400, speed: 5.0, range: 8.6, reload: 1.15, superNeed: 4200, proj: 20, desc: 'Korsan tapançası 3 dəmir parçası səpir.', sup: 'Partlayan TNT: hədəfə TNT atır, güclü partlayış və geri itələmə.',
    pal: {}, head: 2.15, how: 'Kupa Yolu 10000 və ya Ultra Sandıq', reach: 8, superReach: 8.5, lobSuper: true },
  bill: { menuRy: 0.3, name: 'BANDİT BİLL', rarity: 'ENDER', type: 'DƏQİQ ATICI', build: modelBill, anim: 'shoot', swing: [0.1, 0.1],
    hp: 5400, speed: 5.2, range: 11, reload: 1.0, superNeed: 4000, proj: 24, desc: 'İki tapançadan qoşa güllə.', sup: 'Qızıl Yağışı: seçilən sahəyə 8 dalğa qızıl yağır.',
    pal: {}, head: 2.05, how: 'Kupa Yolu 5700 və ya Ultra Sandıq', superReach: 10, lobSuper: true },
  bart: { menuRy: 0.3, name: 'BART', rarity: 'NADİR', type: 'PARTLAYICI', build: modelBart, anim: 'shoot', swing: [0.1, 0.25],
    hp: 5600, speed: 5.0, range: 10.5, reload: 1.1, superNeed: 3900, proj: 22, desc: 'Tək, güclü barıt gülləsi.', sup: 'Ağır Bomba: divarın üstündən atılır, partlayıb yandırır.',
    pal: {}, head: 2.2, how: 'Bazar və ya Ultra Sandıq', superReach: 9, lobSuper: true },
  geao: { menuRy: 0.3, name: 'GEAO-BOLT', rarity: 'NADİR', type: 'KONTROL', build: modelGeao, anim: 'shoot', swing: [0.25, 0.1],
    hp: 5800, speed: 5.0, range: 9.8, reload: 1.05, superNeed: 3900, proj: 19, desc: 'Elektrik qövsü rəqibdən rəqibə sıçrayır.', sup: 'Yüksək Gərginlik: ətrafdakıları vurur və 0.9 san. dondurur.',
    pal: {}, head: 2.1, how: 'Kupa Yolu 9000 və ya Ultra Sandıq', superReach: 3.6 },
  ronin: { menuRy: 0.3, name: 'RONİN', rarity: 'XROMATİK', type: 'SAMURAY', build: modelRonin, anim: 'slash', swing: [0.3, 0.3],
    hp: 6800, speed: 5.5, range: 4.2, reload: 0.95, superNeed: 4200, arc: 2.3, desc: 'Sürətli enerji katanası dalğası.', sup: 'İldırım Kəsimi: irəli atılıb yolundakıları kəsir.',
    pal: { iron: '#3a3f4a', plate: '#b52f2c', joint: '#3f6b4f', trim: '#e8b53a', cloth: '#c7322f', eye: '#6fe8ff', blade: '#8ff0ff' },
    skin: { name: 'Polad Ronin', price: 0, passOnly: true, pal: { mecha: true, iron: '#3b4252', plate: '#e9edf5', joint: '#6d28d9', trim: '#22d3ee', cloth: '#6d28d9', eye: '#ffd23f', blade: '#c4a1ff' } },
    head: 2.25, how: 'Yalnız Roki Pass 50-ci kademə', passOnly: 50, superReach: 5.5 }
});
ORDER.push('bart', 'geao', 'bill', 'scrap', 'ronin');
CHARS.loni.storm = modelStormLoni;
CHARS.ronin.legend = () => modelRonin({ iron: '#2a2140', plate: '#f2b82e', joint: '#123a8c', trim: '#fff2b0', cloth: '#1d6fe0', eye: '#7dffea', blade: '#ffd95a' });
/* əlavə kostyumlar: save[key] === true geyinilib, undefined — alınmayıb */
const ALT_SKINS = {
  addi: [{ key: 'corsairA', view: 'corsair', name: 'Korsan Addi', price: 69 }],
  foxlen: [{ key: 'santa', view: 'santa', name: 'Santa Foxlen', price: 79 }, { key: 'corsairF', view: 'corsair', name: 'Korsan Foxlen', price: 69 }],
  loni: [{ key: 'storm', view: 'storm', name: 'İldırım Loni', price: 149 }],
  ronin: [{ key: 'legend', view: 'legend', name: 'Roki Əfsanə Ronin' }]
};

/* =====================  Hücumlar  ===================== */
const rangeMul = f => f.hyperT > 0 ? f.def.hyper.range ?? 1 : 1;
CHARS.scrap.atk = function (f, ax, az, anim, alive) {
  anim(0.25); f.cool = 0.55;
  for (const [a, side] of [[-0.13, -0.15], [0, 0], [0.13, 0.15]]) {
    const g = Math.atan2(ax, az) + a;
    this.shoot(f, Math.sin(g), Math.cos(g), 'scrap', 680, side, !a);
  }
};
CHARS.bill.atk = function (f, ax, az, anim, alive) {
  f.cool = 0.5;
  for (let i = 0; i < 2; i++) this.later(i * 0.11, alive(() => { anim(0.16); this.shoot(f, ax, az, 'bullet', 740, i ? 0.24 : -0.24); }));
};
CHARS.bart.atk = function (f, ax, az, anim) {
  anim(0.3); f.cool = 0.6;
  const bonus = f.nextBonus || 0;
  f.nextBonus = 0;
  this.shoot(f, ax, az, 'powder', 1380 + bonus);
  if (bonus) this.shots[this.shots.length - 1].splash = 1.8;
};
CHARS.geao.atk = function (f, ax, az, anim) {
  anim(0.3); f.cool = 0.6;
  this.shoot(f, ax, az, 'arc', 960);
  this.shots[this.shots.length - 1].bounce = 2;
};
CHARS.ronin.atk = function (f, ax, az, anim, alive) {
  anim(0.36); f.cool = 0.48;
  const r = f.def.range * rangeMul(f);
  this.later(0.11, alive(() => {
    this.melee(f, ax, az, r, f.def.arc / 2, 1420);
    this.slashFx(f, ax, az, r, f.def.arc);
  }));
};

/* =====================  Superlər  ===================== */
const aimPoint = (f, tx, tz, max) => {
  const m = Math.min(max, Math.hypot(tx - f.x, tz - f.z)) / (Math.hypot(tx - f.x, tz - f.z) || 1);
  return [clamp(f.x + (tx - f.x) * m, -HW + 0.3, HW - 0.3), clamp(f.z + (tz - f.z) * m, -HH + 0.3, HH - 0.3)];
};
CHARS.scrap.supr = function (f, ax, az, tx, tz) {
  f.anim = { t: 0, dur: 0.45 };
  const [x, z] = aimPoint(f, tx, tz, 9);
  this.throwBomb(f, x, z, { dur: 0.9, radius: 3, dmg: 2400, knock: 2.4, color: '#ff9d2e', tnt: true });
};
CHARS.bart.supr = function (f, ax, az, tx, tz) {
  f.anim = { t: 0, dur: 0.45 };
  const [x, z] = aimPoint(f, tx, tz, 10);
  this.throwBomb(f, x, z, { dur: 0.75, radius: 3.2, dmg: 2250, knock: 1, color: '#ff7a3a', burn: 260 });
};
CHARS.bill.supr = function (f, ax, az, tx, tz) {
  f.anim = { t: 0, dur: 0.5 };
  const [x, z] = aimPoint(f, tx, tz, 10);
  this.goldRain(f, x, z);
};
CHARS.geao.supr = function (f) {
  f.anim = { t: 0, dur: 0.5 };
  const radius = 3.9;
  const near = this.enemiesOf(f).filter(e => !e.dash?.leap && Math.hypot(e.x - f.x, e.z - f.z) <= radius + 0.3);
  this.aoe(f, f.x, f.z, radius, 1650);
  for (const e of near) if (e.alive) { e.stunT = 0.9; this.floater('DONDU!', 'super', e.x, e.z, 3); }
  this.shockwave(f.x, f.z, radius, '#8ff7ff'); this.spark(f.x, 1.4, f.z, '#8ff7ff', 20);
};
CHARS.ronin.supr = function (f, ax, az) {
  f.anim = { t: 0, dur: 0.4 };
  f.dash = { dx: ax, dz: az, speed: 19, t: 6 / 19, hit: new Set(), dmg: 2500, end: () => { this.shockwave(f.x, f.z, 2.4, '#8ff0ff'); this.spark(f.x, 1.2, f.z, '#8ff0ff', 14); } };
};

/* =====================  Aksesuarlar  ===================== */
Object.assign(BRAWLER_GADGETS, {
  scrap: {
    name: 'Zibil Səngəri', cd: 16, text: 'Zibil Səngəri: qarşısına 2600 canlı qutu qoyur və 2.5 san. görünməz olur.',
    when: (f, d) => d < 9 && f.hp < f.maxHp * 0.75,
    use(f) {
      const x = f.x + Math.sin(f.yaw) * 1.3, z = f.z + Math.cos(f.yaw) * 1.3;
      this.addCover(f, x, z);
      f.stealthT = 2.5; f.revealT = -9;
      return true;
    }
  },
  bill: {
    name: 'Qızıl Güc', cd: 17, text: 'Qızıl Güc: 4 san. zərər +45% və 1400 qızıl zireh.',
    when: (f, d) => d < f.def.range && f.shield <= 0,
    use(f) { f.buffT = 4; f.buffK = 1.45; f.dmgMul *= 1.45; this.giveShield(f, 1400, 4, '#ffd23f'); return true; }
  },
  bart: {
    name: 'Qığılcım Barutu', cd: 15, text: 'Qığılcım Barutu: növbəti güllə +650 zərər vurur və partlayır.',
    when: (f, d) => d < f.def.range && !f.nextBonus,
    use(f) { if (f.nextBonus) return false; f.nextBonus = 650; this.spark(f.x, 1.3, f.z, '#ffb020', 14); return true; }
  },
  geao: {
    name: 'Bobin Sürətləndirici', cd: 15, text: 'Bobin Sürətləndirici: 3 san. sürət +35% və 2 sursat.',
    when: (f, d) => d < 12 && f.ammo < 2,
    use(f) { f.boostT = 3; f.ammo = Math.min(3, f.ammo + 2); this.shockwave(f.x, f.z, 1.6, '#8ff7ff'); return true; }
  },
  ronin: {
    name: 'Tüstü Pərdəsi', cd: 16, text: 'Tüstü Pərdəsi: 2.2 san. görünməz olur və 1100 can bərpa edir.',
    when: (f, d) => d < 8 && f.hp < f.maxHp * 0.7,
    use(f) {
      const heal = Math.round(Math.min(f.maxHp - f.hp, 1100));
      f.hp += heal; f.stealthT = 2.2; f.revealT = -9;
      this.spark(f.x, 1.2, f.z, '#cfd6e4', 22); this.shockwave(f.x, f.z, 1.9, '#cfd6e4');
      if (f.isPlayer && heal) this.floater(`+${heal}`, 'heal', f.x, f.z, 3);
      return true;
    }
  }
});
for (const id of ['scrap', 'bill', 'bart', 'geao', 'ronin']) CHARS[id].gadgetText = BRAWLER_GADGETS[id].text;
Object.assign(HYPERS, {
  scrap: { name: 'Xəzinə Fırtınası', dmg: 1.35, speed: 1.2, dur: 5 },
  bill: { name: 'Qanun Mənəm', dmg: 1.32, reload: 0.7, dur: 5 },
  bart: { name: 'Cəhənnəm Barutu', dmg: 1.45, speed: 1.15, dur: 5 },
  geao: { name: 'Həddən Artıq Yük', dmg: 1.35, speed: 1.25, taken: 0.8, dur: 5 },
  ronin: { name: 'Polad İradə', dmg: 1.3, speed: 1.25, range: 1.2, dur: 5 }
});
for (const id of ['scrap', 'bill', 'bart', 'geao', 'ronin']) CHARS[id].hyper = HYPERS[id];

/* =====================  Döyüş əlavələri  ===================== */
Object.assign(Battle.prototype, {
  giveShield(f, hp, time, color) {
    f.shield = hp; f.shieldT = time;
    if (!f.bubble) {
      f.bubble = new THREE.Mesh(sph(1.15, 18, 14), new THREE.MeshBasicMaterial({ color: '#6fd8ff', transparent: true, opacity: 0.3, depthWrite: false }));
      f.holder.add(f.bubble);
    }
    f.bubble.material.color?.set(color);
    f.bubble.visible = true; f.bubble.position.y = 1.05;
    this.shockwave(f.x, f.z, 1.8, color);
  },
  /* qövslə atılan partlayıcı */
  throwBomb(f, x, z, o) {
    const g = new THREE.Group();
    const add = (geo, color, y) => { const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color })); m.position.y = y; g.add(m); return m; };
    if (o.tnt) { for (const s of [-0.17, 0, 0.17]) add(cyl(0.1, 0.1, 0.55, 8), '#d8332f', 0).position.x = s; add(tor(0.24, 0.05), '#3a2a1a', 0).rotation.x = PI / 2; }
    else { add(sph(0.36, 14, 10), '#35333f', 0); add(cyl(0.11, 0.11, 0.14, 8), '#9aa0aa', 0.36); }
    add(sph(0.1, 8, 6), '#ffd23f', 0.52);
    g.position.set(f.x, 1.4, f.z);
    this.scene.add(g);
    this.lobs.push({ f, g, x0: f.x, z0: f.z, x1: x, z1: z, t: 0, dur: o.dur, radius: o.radius, dmg: o.dmg, color: o.color, knock: o.knock, burn: o.burn });
    this.sfx?.('shot', f);
  },
  goldRain(f, x, z) {
    const radius = 3.2, big = f.hyperT > 0 ? 1.15 : 1;
    const g = new THREE.Group(), coins = [];
    const ring = new THREE.RingGeometry(radius - 0.15, radius, 40); ring.rotateX(-PI / 2);
    const mark = new THREE.Mesh(ring, new THREE.MeshBasicMaterial({ color: '#ffd23f', transparent: true, opacity: 0.85, depthWrite: false }));
    mark.position.y = 0.08; g.add(mark);
    const geo = cyl(0.2, 0.2, 0.07, 10);
    for (let i = 0; i < 30; i++) {
      const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: i % 3 ? '#ffcf2e' : '#fff0a0' }));
      const a = i * 2.4, r = radius * Math.sqrt((i + 1) / 31);
      m.position.set(Math.cos(a) * r, 0.5 + (i * 0.73) % 4, Math.sin(a) * r);
      g.add(m); coins.push(m);
    }
    g.position.set(x, 0, z);
    this.scene.add(g);
    this.zones.push({ kind: 'rain', f, team: f.team, x, z, radius: radius * big, t: 2.6, tick: 0, waves: 8, g, coins, pop: 0 });
  },
  addBurn(f, x, z, radius, dps, time) {
    const g = new THREE.Group(), geo = new THREE.CircleGeometry(radius, 36); geo.rotateX(-PI / 2);
    const disc = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: '#ff6a1a', transparent: true, opacity: 0.4, depthWrite: false }));
    disc.position.y = 0.07; g.add(disc);
    g.position.set(x, 0, z);
    this.scene.add(g);
    this.zones.push({ kind: 'burn', f, team: f.team, x, z, radius, dps, t: time, tick: 0.5, g, pop: 0 });
  },
  addCover(f, x, z) {
    const g = new THREE.Group();
    const add = (geo, color, y) => { const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color })); m.position.y = y; g.add(m); return m; };
    add(cyl(0.68, 0.56, 1.25, 14), '#8b93a1', 0.63); add(cyl(0.75, 0.75, 0.15, 14), '#aeb6c3', 1.32); add(tor(0.66, 0.06), '#5b6270', 0.35).rotation.x = PI / 2; add(tor(0.69, 0.06), '#5b6270', 0.95).rotation.x = PI / 2;
    add(sph(0.14, 8, 6), '#ffd23f', 1.45);
    g.position.set(x, 0, z);
    this.scene.add(g);
    this.zones.push({ kind: 'cover', f, team: f.team, x, z, radius: 0.85, hp: 2600, t: 6.5, g, pop: 0 });
  }
});
{
  const base = Battle.prototype.stepGadgetZone;
  Battle.prototype.stepGadgetZone = function (z, i, dt) {
    if (z.kind === 'rain') {
      for (const m of z.coins) { m.position.y -= dt * 7; if (m.position.y < 0.2) m.position.y += 4; m.rotation.x += dt * 9; }
      if ((z.tick -= dt) <= 0 && z.waves > 0) { z.tick = 0.3; z.waves--; this.aoe(z.f, z.x, z.z, z.radius - 0.3, 420); this.spark(z.x, 0.4, z.z, '#ffd23f', 6); }
      if (z.t <= 0) { this.scene.remove(z.g); this.zones.splice(i, 1); }
      return true;
    }
    if (z.kind === 'cover') {
      if (z.t <= 0 || z.hp <= 0) { this.scene.remove(z.g); this.zones.splice(i, 1); this.spark(z.x, 0.8, z.z, '#cfd6e0', 12); }
      return true;
    }
    if (z.kind === 'burn') {
      if ((z.tick -= dt) <= 0) { z.tick = 0.5; this.aoe(z.f, z.x, z.z, z.radius - 0.3, z.dps / 2); this.spark(z.x, 0.5, z.z, '#ff9d2e', 8); }
      if (z.t <= 0) { this.scene.remove(z.g); this.zones.splice(i, 1); }
      return true;
    }
    return base.call(this, z, i, dt);
  };
}

/* =====================================================================
   KORSAN KOSTYUMLARI: Korsan Addi və Korsan Foxlen
   ===================================================================== */
/* üçkünc korsan papağı + kəllə nişanı + qırmızı sarğı; y: alnın hündürlüyü */
function tricorn(head, y, hat, gold = '#e0b04a') {
  head.add(tor(0.41, 0.065), '#c7322f', { p: [0, y - 0.04, -0.02], r: [PI / 2 - 0.1, 0, 0] })
    .add(lathe([[0.62, 0], [0.46, 0.02], [0.35, 0.16], [0.28, 0.37], [0.02, 0.41]], 3, PI), hat, { p: [0, y + 0.03, -0.04], s: [1.16, 1, 1.05] })
    .add(tor(0.67, 0.035), gold, { p: [0, y + 0.06, -0.04], r: [PI / 2, 0, PI / 2], s: [0.98, 0.9, 1], ...SHINY })
    .add(sph(0.07), '#f3efe4', { p: [0, y + 0.23, 0.28], s: [1, 1, 0.5] });
  for (const s of [-1, 1]) head.bone([-0.1 * s, y + 0.12, 0.3], [0.1 * s, y + 0.22, 0.3], 0.02, 0.02, gold, { line: false });
  head.tube([[0.36, y - 0.08, -0.2], [0.52, y - 0.22, -0.28], [0.56, y - 0.42, -0.3]], [0.05, 0.07, 0.01], '#c7322f', { flat: 0.3 });
}
/* gözlük sarğısı (x: gözün mərkəzi) */
function eyepatch(head, x, y, z) {
  head.add(sph(0.12), '#1c1a1e', { p: [x, y, z + 0.03], s: [1, 0.95, 0.45] })
    .tube([[x * 2.4, y - 0.02, z - 0.16], [x, y + 0.08, z + 0.05], [-x * 0.4, y + 0.16, z + 0.04], [-x * 2.2, y + 0.18, z - 0.2]], [0.014, 0.016, 0.015, 0.012], '#1c1a1e', { line: false });
}

function modelPirateAddi() {
  const skin = '#d5946a', skinD = '#bd7c55', hair = '#34201a', navy = '#27477a', navyD = '#1c335c', gold = '#f0bc45', red = '#c7322f', white = '#f4efe2', leather = '#86502c';
  const legs = legsPair({ hip: 0.78, x: 0.17, thigh: navyD, shin: '#5a321c', boot: '#5a321c' });
  for (const [k, s] of [['legR', -1], ['legL', 1]]) legs[k].add(tor(0.125, 0.035), leather, { p: [s * 0.25, 0.43, 0.02], r: [PI / 2, 0, 0] }).add(rbox(0.08, 0.06, 0.04, 0.01), gold, { p: [s * 0.27, 0.28, 0.13], ...SHINY });
  const torso = new Part([0, 0.85, 0]);
  torso.add(sph(0.25), navyD, { p: [0, 0.8, 0], s: [1.08, 0.8, 0.9] })
    .add(lathe([[0.24, 0.82], [0.25, 1.0], [0.29, 1.2], [0.23, 1.34], [0.09, 1.4]]), white, { s: [1, 1, 0.9] })
    .add(lathe([[0.3, 0.72], [0.28, 0.94], [0.31, 1.2], [0.26, 1.35], [0.14, 1.41]], 30, 0.5, PI * 2 - 1.0), navy, { s: [1, 1, 0.93] })
    .add(cyl(0.285, 0.29, 0.15, 22), red, { p: [0, 0.89, 0], s: [1.02, 1, 0.94] })
    .add(tor(0.29, 0.035), leather, { p: [0, 0.89, 0], r: [PI / 2, 0, 0], s: [1.03, 0.95, 1] })
    .add(rbox(0.14, 0.11, 0.05, 0.02), gold, { p: [0, 0.89, 0.29], ...SHINY })
    .add(rbox(0.16, 0.18, 0.09, 0.04), leather, { p: [0.29, 0.76, 0.17], r: [0, 0.9, 0] })
    .tube([[-0.25, 1.33, 0.13], [-0.03, 1.15, 0.3], [0.24, 0.96, 0.23]], [0.04, 0.043, 0.04], leather)
    .tube([[-0.2, 0.86, 0.22], [-0.28, 0.66, 0.26], [-0.26, 0.48, 0.24]], [0.05, 0.08, 0.06], red, { flat: 0.3 });
  for (const y of [1.28, 1.2]) torso.add(tor(0.2, 0.018, PI * 0.4), '#3f78b5', { p: [0, y, 0.06], r: [PI / 2, 0, PI * 0.3], line: false });
  for (const s of [-1, 1]) {
    for (const y of [1.18, 1.07, 0.99]) torso.ball([s * 0.15, y, 0.27], 0.028, gold, SHINY);
    // çiyin nişanı (epolet)
    torso.add(cyl(0.16, 0.16, 0.05, 14), gold, { p: [s * 0.33, 1.4, 0], r: [0, 0, -s * 0.25], ...SHINY });
    for (let i = 0; i < 5; i++) torso.bone([s * (0.37 + i * 0.022), 1.37, -0.08 + i * 0.04], [s * (0.43 + i * 0.022), 1.27, -0.08 + i * 0.04], 0.018, 0.014, gold, { line: false });
  }
  const cape = new Part([0, 1.34, -0.2]);
  cape.tube([[0, 1.36, -0.22], [0.04, 1.02, -0.36], [0.1, 0.68, -0.42], [0.14, 0.46, -0.44]], [0.24, 0.34, 0.4, 0.38], navy, { flat: 0.14, up: [0, 0, 1] })
    .tube([[-0.22, 1.3, -0.26], [-0.3, 0.9, -0.42], [-0.28, 0.48, -0.47]], [0.018, 0.02, 0.018], gold, { line: false });

  const head = new Part([0, 1.45, 0]);
  head.add(cyl(0.11, 0.13, 0.18, 14), skinD, { p: [0, 1.47, 0] })
    .add(sph(0.43, 28, 22), skin, { p: [0, 1.9, 0], s: [1, 0.98, 0.93] })
    .eye(0.16, 1.9, 0.345, 0.115, '#4d2510')
    .tube([[-0.31, 2.04, 0.32], [-0.18, 2.08, 0.39], [-0.06, 2.05, 0.41]], [0.022, 0.038, 0.028], hair, { line: false })
    .tube([[0.31, 2.04, 0.32], [0.18, 2.08, 0.39], [0.06, 2.05, 0.41]], [0.022, 0.038, 0.028], hair, { line: false })
    .add(sph(0.05), skinD, { p: [0, 1.795, 0.41], s: [1.1, 0.85, 0.85], line: false })
    .smile([0.02, 1.74, 0.385], 0.1, 0.016, '#7b3426', false, PI * 0.65);
  eyepatch(head, -0.16, 1.9, 0.37);
  for (const s of [-1, 1]) {
    head.add(sph(0.09), skin, { p: [s * 0.43, 1.86, 0], s: [0.6, 1, 0.85] })
      .bone([s * 0.22, 1.77, 0.34], [s * 0.3, 1.72, 0.3], 0.012, 0.012, '#a23a2a', { line: false });
    for (const [x, y, z, r] of [[0.4, 2.06, 0.08, 0.11], [0.43, 1.92, -0.08, 0.12], [0.37, 1.76, -0.17, 0.11], [0.2, 1.72, -0.3, 0.13], [0.24, 2.0, -0.33, 0.16]]) head.ball([s * x, y, z], r, hair);
  }
  head.ball([0, 1.9, -0.32], 0.2, hair).tube([[-0.3, 2.12, 0.3], [-0.12, 2.14, 0.4], [0.02, 2.07, 0.43]], [0.06, 0.055, 0.015], hair);
  tricorn(head, 2.17, navy);

  const [armR, hR] = armPart(-1, { upper: white, lower: navy, hand: skin, el: [0.54, 1.08, 0.04], hd: [0.62, 0.94, 0.24] });
  armR.add(tor(0.085, 0.03), gold, { p: [hR[0] + 0.03, hR[1] + 0.05, hR[2] - 0.08], r: [PI / 2, 0, 0], ...SHINY })
    // lövbərli əyri qılınc
    .bone([-0.58, 0.97, 0.16], [-0.68, 0.89, 0.31], 0.04, 0.04, leather)
    .bone([-0.62, 0.8, 0.35], [-0.76, 0.98, 0.29], 0.032, 0.032, gold, SHINY)
    .tube([[-0.7, 0.86, 0.33], [-0.9, 0.7, 0.5], [-1.1, 0.6, 0.66], [-1.28, 0.62, 0.78], [-1.42, 0.78, 0.86]], [0.065, 0.085, 0.12, 0.13, 0.005], '#cfd8e2', { kind: 'shiny', flat: 0.16, up: [0, 1, 0], seg: 36 })
    .add(tor(0.06, 0.016), gold, { p: [-1.06, 0.66, 0.68], r: [0.9, 0.5, 0], ...SHINY })
    .bone([-1.06, 0.62, 0.69], [-1.16, 0.55, 0.75], 0.018, 0.018, gold, SHINY);
  const [armL] = armPart(1, { upper: white, lower: navy, hand: skin, el: [0.61, 1.12, -0.03], hd: [0.38, 0.96, 0.16] });
  for (const [a, s] of [[armR, -1], [armL, 1]]) for (const y of [1.24, 1.17]) a.add(tor(0.105, 0.02), '#3f78b5', { p: [s * (0.31 + (1.3 - y) * 1.0), y, 0.02], r: [PI / 2, s * 0.7, 0], line: false });
  return { torso, head, armL, armR, ...legs, tail: cape };
}

function modelPirateFoxlen(c) {
  const navy = '#2c4a72', red = '#c7322f', gold = '#e0b04a', white = '#f4efe2', brown = '#3f2a1c';
  const P = modelFoxlen({ ...c, pirate: true, tunic: navy, tunicL: white });
  tricorn(P.head, 2.19, '#3a2a24');
  eyepatch(P.head, 0.165, 1.94, 0.35);
  P.head.add(tor(0.05, 0.012), gold, { p: [-0.43, 2.32, -0.02], ...SHINY });
  P.torso.add(cyl(0.285, 0.29, 0.13, 20), red, { p: [0, 0.9, 0], s: [1.04, 1, 1.02] })
    .add(rbox(0.15, 0.12, 0.05, 0.02), gold, { p: [0, 0.92, 0.33], ...SHINY })
    .add(sph(0.032), '#f3efe4', { p: [0, 0.93, 0.36], s: [1, 1, 0.5] })
    .tube([[0.22, 0.88, 0.22], [0.31, 0.68, 0.27], [0.34, 0.48, 0.24]], [0.05, 0.085, 0.065], red, { flat: 0.3 });
  for (const s of [-1, 1]) {
    for (const y of [1.2, 1.09]) P.torso.ball([s * 0.17, y, 0.28], 0.026, gold, SHINY);
    P.torso.tube([[s * 0.2, 1.34, 0.18], [s * 0.2, 1.05, 0.27], [s * 0.29, 0.66, 0.22]], [0.016, 0.016, 0.016], gold, { ...SHINY, line: false });
  }
  for (const [k, x] of [['legR', -1], ['legL', 1]]) P[k].bone([x * 0.16, 0.76, 0], [x * 0.31, 0.47, 0.07], 0.155, 0.125, brown);
  return P;
}
CHARS.addi.corsair = modelPirateAddi;
CHARS.foxlen.corsair = modelPirateFoxlen;
