// Illa Zero — cooperative battle royale (original game). three.js r128 + PeerJS.
(() => {
'use strict';
const $ = id => document.getElementById(id);
const loadMsg = $('loadMsg');
try { if ('serviceWorker' in navigator && (location.protocol === 'https:' || /^(localhost|127\.0\.0\.1)$/.test(location.hostname))) navigator.serviceWorker.register('sw.js').catch(() => {}); } catch (e) {}
let deferredInstall = null;
addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferredInstall = e; $('install').hidden = false; });
$('install').onclick = async () => { if (!deferredInstall) return; deferredInstall.prompt(); try { await deferredInstall.userChoice; } catch (e) {} deferredInstall = null; $('install').hidden = true; };
if (!window.THREE) { loadMsg.textContent = "No s'ha pogut carregar el motor 3D. Comprova la connexió i torna-ho a provar."; return; }

// ================= utils =================
const store = {
  get(k, d) { try { const v = localStorage.getItem('iz_' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem('iz_' + k, JSON.stringify(v)); } catch (e) {} }
};
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const angDiff = (a, b) => { let d = b - a; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2; return d; };
const fmtT = s => { s = Math.max(0, Math.ceil(s)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
let seed = 1;
const rnd = () => { seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const R = (a, b) => a + rnd() * (b - a);
const pick = a => a[Math.floor(rnd() * a.length)];
const MR = (a, b) => a + Math.random() * (b - a);
const mpick = a => a[Math.floor(Math.random() * a.length)];
const gauss = () => (Math.random() + Math.random() + Math.random() - 1.5) / 1.5;
const isTouch = matchMedia('(pointer: coarse)').matches;
if (isTouch) document.body.classList.add('touch');
function lin(hex) { return new THREE.Color(hex).convertSRGBToLinear(); }

// ================= quality =================
const QUALS = {
  ultra: { dpr: 2, shadow: 4096, sh: 85, grassW: 190, grassS: .8, trees: 4600, msaa: 8, terrain: 384, rocks: 900, bushes: 2600, lodD: 160, treeD: 280 },
  alta: { dpr: 1.5, shadow: 2048, sh: 70, grassW: 150, grassS: 1.0, trees: 3400, msaa: 4, terrain: 320, rocks: 700, bushes: 1900, lodD: 120, treeD: 210 },
  mitjana: { dpr: 1, shadow: 2048, sh: 55, grassW: 110, grassS: 1.35, trees: 2300, msaa: 4, terrain: 256, rocks: 500, bushes: 1200, lodD: 90, treeD: 150 },
  baixa: { dpr: .8, shadow: 1024, sh: 45, grassW: 70, grassS: 1.9, trees: 1400, msaa: 0, terrain: 200, rocks: 350, bushes: 700, lodD: 60, treeD: 100 }
};
let qName = store.get('q', isTouch ? 'mitjana' : 'alta'); if (!QUALS[qName]) qName = 'alta';
const Q = QUALS[qName];
$('qual').value = qName;
$('qual').onchange = e => { store.set('q', e.target.value); loadMsg.textContent = 'Canviant la qualitat…'; setTimeout(() => location.reload(), 50); };
let sens = store.get('sens', 1); $('sens').value = sens; $('sens').oninput = e => { sens = +e.target.value; store.set('sens', sens); };
$('name').value = store.get('name', 'Jugador' + Math.floor(Math.random() * 90 + 10));
$('size').value = String(store.get('size', 50));

// ================= renderer =================
const canvas = $('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
const DPR = qName === 'ultra' ? Math.min(2, Math.max(devicePixelRatio || 1, 1.5)) : Math.min(devicePixelRatio || 1, Q.dpr);
renderer.setPixelRatio(DPR);
renderer.setSize(innerWidth, innerHeight, false);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.outputEncoding = THREE.sRGBEncoding;
const ANISO = renderer.capabilities.getMaxAnisotropy();
const scene = new THREE.Scene();
const FOGC = lin(0xb9cad6);
scene.fog = new THREE.FogExp2(FOGC, 0.0008);
const camera = new THREE.PerspectiveCamera(70, innerWidth / innerHeight, 0.1, 5000);
const uTime = { value: 0 };

// sky
const SUN = new THREE.Vector3(0.42, 0.62, 0.36).normalize();
const skyMat = new THREE.ShaderMaterial({
  side: THREE.BackSide, depthWrite: false,
  uniforms: { sunDir: { value: SUN }, uTime },
  vertexShader: 'varying vec3 vD; void main(){ vD=position; vec4 p=projectionMatrix*modelViewMatrix*vec4(position,1.); gl_Position=p.xyww; }',
  fragmentShader: `uniform vec3 sunDir; uniform float uTime; varying vec3 vD;
  float hs(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
  float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hs(i),hs(i+vec2(1,0)),f.x),mix(hs(i+vec2(0,1)),hs(i+vec2(1,1)),f.x),f.y);}
  float fb(vec2 p){float v=0.,a=.5;for(int i=0;i<5;i++){v+=a*vn(p);p*=2.02;a*=.5;}return v;}
  void main(){ vec3 d=normalize(vD); float h=d.y;
    vec3 zen=vec3(.2,.42,.82), hor=vec3(.74,.84,.93);
    vec3 col=mix(hor,zen,pow(smoothstep(0.,.65,h),.6));
    col=mix(col,vec3(.55,.64,.7),smoothstep(0.,-.25,h));
    float s=max(dot(d,sunDir),0.);
    col+=vec3(1.,.86,.62)*pow(s,10.)*.45;
    if(h>0.){ vec2 uv=d.xz/(h+.12)*1.4+vec2(uTime*.004,0.);
      float c=fb(uv); c=smoothstep(.5,.78,c)*smoothstep(.02,.14,h);
      float c2=fb(uv*2.+3.); vec3 cc=mix(vec3(.78,.82,.88),vec3(1.,.98,.95),c2*.6+pow(s,3.)*.4);
      col=mix(col,cc,c*.85); }
    col=pow(col,vec3(2.2));
    col+=vec3(1.,.92,.8)*smoothstep(.9992,.9997,s)*30.;
    gl_FragColor=vec4(col,1.);
    #include <tonemapping_fragment>
    #include <encodings_fragment>
  }`
});
const sky = new THREE.Mesh(new THREE.SphereGeometry(4000, 32, 16), skyMat);
sky.frustumCulled = false; sky.renderOrder = -10; scene.add(sky);
{
  const pm = new THREE.PMREMGenerator(renderer), es = new THREE.Scene();
  es.add(new THREE.Mesh(new THREE.SphereGeometry(50, 32, 16), skyMat));
  const gd = new THREE.Mesh(new THREE.PlaneGeometry(300, 300).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x4a5a40 })); gd.position.y = -2; es.add(gd);
  scene.environment = pm.fromScene(es, 0.02).texture; pm.dispose();
}
scene.add(new THREE.HemisphereLight(0xc4d8ff, 0x5b5040, 0.7));
const sun = new THREE.DirectionalLight(0xfff1dc, 2.7);
sun.castShadow = true; sun.shadow.mapSize.set(Q.shadow, Q.shadow);
Object.assign(sun.shadow.camera, { left: -Q.sh, right: Q.sh, top: Q.sh, bottom: -Q.sh, near: 1, far: 900 });
sun.shadow.bias = -0.0003; sun.shadow.normalBias = 0.04;
scene.add(sun, sun.target);

// ================= textures =================
function ctex(w, h, fn, srgb = true, rep = true) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; fn(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); if (srgb) t.encoding = THREE.sRGBEncoding;
  t.anisotropy = ANISO; if (rep) t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
}
let NS = 9187;
function hash2(x, z) { let h = (Math.imul(x | 0, 374761393) + Math.imul(z | 0, 668265263) + NS) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16; return (h >>> 0) / 4294967296; }
function vnoise(x, z, per) {
  let xi = Math.floor(x), zi = Math.floor(z); const xf = x - xi, zf = z - zi, u = xf * xf * (3 - 2 * xf), v = zf * zf * (3 - 2 * zf);
  let x1 = xi + 1, z1 = zi + 1;
  if (per) { xi = ((xi % per) + per) % per; zi = ((zi % per) + per) % per; x1 = x1 % per; z1 = z1 % per; }
  const a = hash2(xi, zi), b = hash2(x1, zi), c = hash2(xi, z1), d = hash2(x1, z1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function fbm(x, z, o = 5) { let s = 0, a = .5, f = 1, n = 0; for (let i = 0; i < o; i++) { s += a * vnoise(x * f, z * f); n += a; a *= .5; f *= 2.03; } return s / n; }
function tileH(x, z, base) { let s = 0, a = .5, n = 0; for (let i = 0, p = base; i < 4; i++, p *= 2) { s += a * vnoise(x * p, z * p, p); n += a; a *= .5; } return s / n; }
function normalTex(size, base, str) {
  return ctex(size, size, (g, w, h) => {
    const hh = new Float32Array(w * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) hh[y * w + x] = tileH(x / w, y / h, base);
    const id = g.createImageData(w, h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const dx = (hh[y * w + (x + 1) % w] - hh[y * w + (x - 1 + w) % w]) * str, dy = (hh[((y + 1) % h) * w + x] - hh[((y - 1 + h) % h) * w + x]) * str;
      const l = Math.hypot(dx, dy, 1), i = (y * w + x) * 4;
      id.data[i] = (-dx / l * .5 + .5) * 255; id.data[i + 1] = (-dy / l * .5 + .5) * 255; id.data[i + 2] = (1 / l * .5 + .5) * 255; id.data[i + 3] = 255;
    }
    g.putImageData(id, 0, 0);
  }, false);
}
function noiseTex(size, base, lo, hi, tint = [1, 1, 1], srgb = false) {
  return ctex(size, size, (g, w, h) => {
    const id = g.createImageData(w, h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const v = lo + (hi - lo) * tileH(x / w, y / h, base) + (Math.random() - .5) * 10, i = (y * w + x) * 4; id.data[i] = v * tint[0]; id.data[i + 1] = v * tint[1]; id.data[i + 2] = v * tint[2]; id.data[i + 3] = 255; }
    g.putImageData(id, 0, 0);
  }, srgb);
}
const groundN = normalTex(256, 8, 6), groundD = noiseTex(256, 16, 200, 255);
const waterN = normalTex(256, 4, 3);
const plasterT = noiseTex(128, 8, 215, 250, [1, 1, 1], true);
const roofT = ctex(128, 128, (g, w, h) => { g.fillStyle = '#d8d8d8'; g.fillRect(0, 0, w, h); for (let y = 0; y < h; y += 16) { g.fillStyle = '#9a9a9a'; g.fillRect(0, y + 13, w, 3); for (let x = (y / 16 % 2) * 8; x < w; x += 16) { g.fillStyle = 'rgba(0,0,0,.12)'; g.fillRect(x, y, 2, 14); } } });
const woodT = ctex(128, 128, (g, w, h) => { for (let y = 0; y < h; y += 16) { g.fillStyle = `rgb(${120 + Math.random() * 30},${82 + Math.random() * 20},${52 + Math.random() * 14})`; g.fillRect(0, y, w, 15); g.fillStyle = 'rgba(0,0,0,.35)'; g.fillRect(0, y + 15, w, 1); g.fillRect(Math.random() * w, y, 1, 15); } });
const metalT = ctex(128, 128, (g, w, h) => { for (let x = 0; x < w; x += 8) { const gr = g.createLinearGradient(x, 0, x + 8, 0); gr.addColorStop(0, '#8d9396'); gr.addColorStop(.5, '#c3c8cb'); gr.addColorStop(1, '#7c8285'); g.fillStyle = gr; g.fillRect(x, 0, 8, h); } });
const crateT = ctex(128, 128, (g, w, h) => { g.fillStyle = '#9b7243'; g.fillRect(0, 0, w, h); g.fillStyle = '#6e4f2c'; g.fillRect(0, 0, w, 12); g.fillRect(0, h - 12, w, 12); g.fillRect(0, 0, 12, h); g.fillRect(w - 12, 0, 12, h); g.save(); g.translate(w / 2, h / 2); g.rotate(Math.PI / 4); g.fillRect(-90, -6, 180, 12); g.restore(); });
const stoneT = noiseTex(128, 16, 120, 200, [1, .97, .92], true);
const concT = noiseTex(128, 8, 150, 190, [1, 1, 1], true);
const radialT = ctex(64, 64, (g, w, h) => { const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(.35, 'rgba(255,255,255,.5)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, w, h); }, false, false);
const grassT = ctex(128, 128, (g, w, h) => {
  g.clearRect(0, 0, w, h);
  for (let i = 0; i < 26; i++) { const x = 6 + Math.random() * (w - 12), lean = (Math.random() - .5) * 26, top = 8 + Math.random() * 40, wd = 3 + Math.random() * 3;
    const gr = g.createLinearGradient(0, h, 0, top); gr.addColorStop(0, '#3f5a1f'); gr.addColorStop(1, Math.random() < .3 ? '#c9c56a' : '#9cbf4c'); g.fillStyle = gr;
    g.beginPath(); g.moveTo(x - wd, h); g.quadraticCurveTo(x + lean * .3, (h + top) / 2, x + lean, top); g.quadraticCurveTo(x + lean * .3 + wd * .4, (h + top) / 2, x + wd, h); g.fill(); }
}, true, false);
// photographic CC0 textures (ambientCG), shipped in assets/tex
const TL = new THREE.TextureLoader();
const TX = {};
for (const k of ['grass', 'dirt', 'rock', 'sand', 'road', 'plaster', 'roof', 'floor', 'steel', 'conc', 'crate', 'stone']) {
  for (const [suf, srgb] of [['', true], ['N', false]]) { const t = TL.load('assets/tex/' + k + (srgb ? '_c' : '_n') + '.jpg'); if (srgb) t.encoding = THREE.sRGBEncoding; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = ANISO; TX[k + suf] = t; }
}

// ================= geometry helpers =================
function merge(list) {
  let n = 0; for (const g of list) n += g.attributes.position.count;
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), uv = new Float32Array(n * 2), col = new Float32Array(n * 3).fill(1); let o = 0;
  for (const g of list) {
    const c = g.attributes.position.count;
    pos.set(g.attributes.position.array, o * 3); nor.set(g.attributes.normal.array, o * 3);
    if (g.attributes.uv) uv.set(g.attributes.uv.array, o * 2);
    if (g.attributes.color) col.set(g.attributes.color.array, o * 3);
    o += c; g.dispose();
  }
  const m = new THREE.BufferGeometry();
  m.setAttribute('position', new THREE.BufferAttribute(pos, 3)); m.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  m.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); m.setAttribute('color', new THREE.BufferAttribute(col, 3));
  m.computeBoundingSphere(); return m;
}
function ni(g) { const n = g.index ? g.toNonIndexed() : g; if (n !== g) g.dispose(); return n; }
function paint(g, c) { const a = new Float32Array(g.attributes.position.count * 3); for (let i = 0; i < a.length; i += 3) { a[i] = c.r; a[i + 1] = c.g; a[i + 2] = c.b; } g.setAttribute('color', new THREE.BufferAttribute(a, 3)); return g; }
function shareGeo(base, center, radius) { const g = new THREE.BufferGeometry(); for (const k in base.attributes) g.setAttribute(k, base.attributes[k]); if (base.index) g.setIndex(base.index); g.boundingSphere = new THREE.Sphere(center || new THREE.Vector3(), radius); return g; }
const WHITE = new THREE.Color(1, 1, 1);

// ================= terrain =================
const WORLD = 1800, HW = WORLD / 2, GN = Q.terrain, GS = WORLD / GN, G1 = GN + 1, ISL = 640;
const TOWNS = [
  { name: 'Port Salat', x: -330, z: 280, r: 70 }, { name: 'Mas de la Pedra', x: 110, z: -60, r: 62 },
  { name: 'Vilanova del Turó', x: 290, z: 250, r: 78 }, { name: 'Base Aèria', x: -240, z: -300, r: 92, base: true },
  { name: 'Les Salines', x: 360, z: -300, r: 66 }, { name: 'Pineda Alta', x: -20, z: 400, r: 58 },
  { name: 'Molí Vell', x: -430, z: -10, r: 52 }, { name: 'Can Boira', x: 470, z: 30, r: 50 }
];
const ROADS = [[0, 6], [0, 5], [5, 2], [2, 1], [1, 4], [1, 3], [3, 6], [1, 6], [2, 7], [7, 4]];
function rawH(x, z) {
  const d = Math.hypot(x, z), coast = ISL + (fbm(x * .0025 + 7.3, z * .0025 + 3.1, 4) - .5) * 300;
  const m = 1 - smooth(coast - 140, coast, d);
  const n = fbm(x * .0026 + 1.7, z * .0026 - 2.2, 6);
  const rid = 1 - Math.abs(fbm(x * .0017 + 11, z * .0017 - 4, 4) * 2 - 1);
  const land = 2.2 + Math.pow(n, 1.7) * 85 + Math.pow(rid, 4) * 60 * smooth(.35, .65, n) + fbm(x * .02, z * .02, 3) * 3;
  return land * m - (1 - m) * 28;
}
for (const t of TOWNS) { for (let k = 0; k < 30 && rawH(t.x, t.z) < 4; k++) { t.x *= .94; t.z *= .94; } t.h = clamp(rawH(t.x, t.z), 4, 42); }
function segDist(px, pz, ax, az, bx, bz) { const vx = bx - ax, vz = bz - az, t = clamp(((px - ax) * vx + (pz - az) * vz) / (vx * vx + vz * vz), 0, 1); return Math.hypot(px - ax - vx * t, pz - az - vz * t); }
function roadDist(x, z) { let m = 1e9; for (const [a, b] of ROADS) m = Math.min(m, segDist(x, z, TOWNS[a].x, TOWNS[a].z, TOWNS[b].x, TOWNS[b].z)); return m; }
function townDist(x, z) { let m = 1e9, tt = null; for (const t of TOWNS) { const d = Math.hypot(x - t.x, z - t.z) - t.r; if (d < m) { m = d; tt = t; } } return m; }
const HT = new Float32Array(G1 * G1), GRASS = new Float32Array(G1 * G1);
for (let iz = 0; iz < G1; iz++) for (let ix = 0; ix < G1; ix++) {
  const x = -HW + ix * GS, z = -HW + iz * GS; let h = rawH(x, z);
  for (const t of TOWNS) { const d = Math.hypot(x - t.x, z - t.z); if (d < t.r + 60) h = lerp(h, t.h, 1 - smooth(t.r, t.r + 60, d)); }
  const rd = roadDist(x, z); if (rd < 14 && h > 1) h = lerp(h, h * .97, 1 - rd / 14);
  HT[iz * G1 + ix] = h;
}
function terrainH(x, z) {
  const fx = (x + HW) / GS, fz = (z + HW) / GS;
  if (fx < 0 || fz < 0 || fx >= GN || fz >= GN) return -28;
  const ix = Math.floor(fx), iz = Math.floor(fz), u = fx - ix, v = fz - iz, i = iz * G1 + ix;
  const ha = HT[i], hb = HT[i + G1], hc = HT[i + G1 + 1], hd = HT[i + 1];
  return u + v <= 1 ? ha + (hd - ha) * u + (hb - ha) * v : hc + (hb - hc) * (1 - u) + (hd - hc) * (1 - v);
}
function grassAt(x, z) { const ix = Math.round((x + HW) / GS), iz = Math.round((z + HW) / GS); if (ix < 0 || iz < 0 || ix > GN || iz > GN) return 0; return GRASS[iz * G1 + ix]; }
{
  const geo = new THREE.PlaneGeometry(WORLD, WORLD, GN, GN).rotateX(-Math.PI / 2);
  const pos = geo.attributes.position, cols = new Float32Array(pos.count * 3), spl = new Float32Array(pos.count * 4);
  for (let i = 0; i < pos.count; i++) {
    const ix = i % G1, iz = Math.floor(i / G1), h = HT[i]; pos.setY(i, h);
    const x = -HW + ix * GS, z = -HW + iz * GS;
    const hx = HT[iz * G1 + Math.min(GN, ix + 1)] - HT[iz * G1 + Math.max(0, ix - 1)], hz = HT[Math.min(GN, iz + 1) * G1 + ix] - HT[Math.max(0, iz - 1) * G1 + ix];
    const slope = Math.hypot(hx, hz) / (2 * GS), n = fbm(x * .012, z * .012, 3);
    // layer weights, by priority: sand, road/town, rock, dirt; grass gets what is left
    const sand = 1 - smooth(1.2, 2.8, h);
    const td = townDist(x, z), rd = roadDist(x, z);
    let road = Math.max(td < 12 ? smooth(12, -6, td) * .92 : 0, rd < 5.5 ? smooth(5.5, 2.5, rd) : 0) * (1 - sand);
    let rock = smooth(.5, .85, slope) * (1 - sand - road);
    let dirt = clamp(smooth(.56, .78, fbm(x * .018 + 9, z * .018 - 3, 3)) * .75 + smooth(48, 85, h) * .55, 0, 1) * Math.max(0, 1 - sand - road - rock);
    const g = Math.max(0, 1 - sand - road - rock - dirt);
    GRASS[i] = clamp(g + dirt * .35, 0, 1);
    spl[i * 4] = dirt; spl[i * 4 + 1] = rock; spl[i * 4 + 2] = sand; spl[i * 4 + 3] = road;
    // large-scale tint breaks texture tiling: greener lowlands, drier highlands
    const t = .82 + n * .36, dry = smooth(35, 80, h) * .25;
    cols[i * 3] = t * (1 + dry * .3); cols[i * 3 + 1] = t * (1 - dry * .05); cols[i * 3 + 2] = t * (1 - dry * .35);
    if (h < 0) { cols[i * 3] *= .75; cols[i * 3 + 1] *= .8; cols[i * 3 + 2] *= .8; }
  }
  geo.setAttribute('color', new THREE.BufferAttribute(cols, 3)); geo.setAttribute('splat', new THREE.BufferAttribute(spl, 4)); geo.computeVertexNormals();
  TX.grass.repeat.set(WORLD / 4, WORLD / 4); // 4 m per tile; every layer samples relative to this uv
  const tm = new THREE.MeshStandardMaterial({ vertexColors: true, map: TX.grass, normalMap: TX.grassN, normalScale: new THREE.Vector2(1.1, 1.1), roughness: .96 });
  tm.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, { tDirt: { value: TX.dirt }, tRock: { value: TX.rock }, tSand: { value: TX.sand }, tRoad: { value: TX.road }, nDirt: { value: TX.dirtN }, nRock: { value: TX.rockN }, nRoad: { value: TX.roadN } });
    sh.vertexShader = 'attribute vec4 splat; varying vec4 vSplat; varying vec3 vWP; varying vec3 vWN;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vSplat = splat; vWP = (modelMatrix * vec4(transformed, 1.)).xyz; vWN = normalize(mat3(modelMatrix) * objectNormal);');
    sh.fragmentShader = 'uniform sampler2D tDirt; uniform sampler2D tRock; uniform sampler2D tSand; uniform sampler2D tRoad; uniform sampler2D nDirt; uniform sampler2D nRock; uniform sampler2D nRoad; varying vec4 vSplat; varying vec3 vWP; varying vec3 vWN;\n' + sh.fragmentShader
      .replace('#include <map_fragment>', `
      vec4 sp = clamp(vSplat, 0., 1.); float wg = max(0., 1. - sp.x - sp.y - sp.z - sp.w);
      vec3 cg = mix(sRGBToLinear(texture2D(map, vUv)).rgb, sRGBToLinear(texture2D(map, vUv * .173 + .31)).rgb, .45);
      vec3 cd = mix(sRGBToLinear(texture2D(tDirt, vUv * .8)).rgb, sRGBToLinear(texture2D(tDirt, vUv * .21)).rgb, .3);
      vec3 cs = sRGBToLinear(texture2D(tSand, vUv * .6)).rgb;
      vec3 cw = sRGBToLinear(texture2D(tRoad, vUv * 1.1)).rgb;
      vec3 bw = pow(abs(normalize(vWN)), vec3(4.)); bw /= bw.x + bw.y + bw.z; vec3 P = vWP / 7.;
      vec3 cr = sRGBToLinear(texture2D(tRock, P.zy)).rgb * bw.x + sRGBToLinear(texture2D(tRock, P.xz)).rgb * bw.y + sRGBToLinear(texture2D(tRock, P.xy)).rgb * bw.z;
      diffuseColor.rgb *= cg * wg + cd * sp.x + cr * sp.y + cs * sp.z + cw * sp.w;`)
      .replace('#include <normal_fragment_maps>', `
      vec3 mapN = (texture2D(normalMap, vUv).xyz * 2. - 1.) * wg + (texture2D(nDirt, vUv * .8).xyz * 2. - 1.) * (sp.x + sp.z) + (texture2D(nRock, vUv * .45).xyz * 2. - 1.) * sp.y + (texture2D(nRoad, vUv * 1.1).xyz * 2. - 1.) * sp.w;
      mapN.xy *= normalScale; normal = perturbNormal2Arb(-vViewPosition, normal, mapN, faceDirection);`);
  };
  const m = new THREE.Mesh(geo, tm);
  m.receiveShadow = true; m.castShadow = true; scene.add(m);
  waterN.repeat.set(90, 90);
  const water = new THREE.Mesh(new THREE.PlaneGeometry(9000, 9000).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: lin(0x1f6b86), roughness: .04, metalness: .15, normalMap: waterN, normalScale: new THREE.Vector2(.35, .35), transparent: true, opacity: .8 }));
  water.receiveShadow = true; scene.add(water);
}

// ================= collision grid =================
const CG = 16, grid = new Map();
const gk = (ix, iz) => (ix + 2000) * 4096 + (iz + 2000);
function addGrid(o, x0, x1, z0, z1) { for (let ix = Math.floor(x0 / CG); ix <= Math.floor(x1 / CG); ix++) for (let iz = Math.floor(z0 / CG); iz <= Math.floor(z1 / CG); iz++) { const k = gk(ix, iz); let l = grid.get(k); if (!l) grid.set(k, l = []); l.push(o); } }
function addBoxCol(x0, x1, y0, y1, z0, z1, mat) { addGrid({ t: 0, x0, x1, y0, y1, z0, z1, mat, rs: 0 }, x0, x1, z0, z1); }
function addCircle(x, z, r, y0, y1, mat) { addGrid({ t: 1, x, z, r, y0, y1, mat, rs: 0 }, x - r, x + r, z - r, z + r); }
function addFloor(x0, x1, z0, z1, y) { addGrid({ t: 2, x0, x1, z0, z1, y, rs: 0 }, x0, x1, z0, z1); }

// ================= buildings =================
const L = { wall: [], roof: [], floor: [], conc: [], metal: [], crate: [], stone: [], rust: [] };
const lootPts = [];
function addBox(list, x0, x1, y0, y1, z0, z1, col, us = 2, collide = true, mat = 'wall') {
  const w = x1 - x0, h = y1 - y0, d = z1 - z0; const g = new THREE.BoxGeometry(w, h, d), uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) { const f = Math.floor(i / 4); const du = f < 2 ? d : w, dv = f < 2 ? h : f < 4 ? d : h; uv.setXY(i, uv.getX(i) * du / us, uv.getY(i) * dv / us); }
  g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2); list.push(paint(ni(g), col || WHITE));
  if (collide) addBoxCol(x0, x1, y0, y1, z0, z1, mat);
}
function wall(axis, a0, a1, c, y, H, T, opens, col, list, mat) {
  opens.sort((p, q) => p.c - q.c); let cur = a0;
  const seg = (a, b, ya, yb) => { if (b - a < .05 || yb - ya < .05) return; if (axis === 'x') addBox(list, a, b, y + ya, y + yb, c - T / 2, c + T / 2, col, 2, true, mat); else addBox(list, c - T / 2, c + T / 2, y + ya, y + yb, a, b, col, 2, true, mat); };
  for (const o of opens) { const a = a0 + o.c - o.w / 2, b = a0 + o.c + o.w / 2; seg(cur, a, 0, H); seg(a, b, 0, o.y0); seg(a, b, o.y1, H); cur = b; }
  seg(cur, a1, 0, H);
}
function roofGeo(x0, x1, z0, z1, y, hr, col) {
  const alongX = (x1 - x0) >= (z1 - z0); let P;
  if (alongX) { const zc = (z0 + z1) / 2; P = { A: [x0, y, z0], B: [x1, y, z0], C: [x1, y + hr, zc], D: [x0, y + hr, zc], E: [x0, y, z1], F: [x1, y, z1] }; }
  else { const xc = (x0 + x1) / 2; P = { A: [x0, y, z0], B: [x0, y, z1], C: [xc, y + hr, z1], D: [xc, y + hr, z0], E: [x1, y, z0], F: [x1, y, z1] }; }
  const pos = [], uv = [], len = alongX ? x1 - x0 : z1 - z0, sl = Math.hypot(hr, (alongX ? z1 - z0 : x1 - x0) / 2);
  const quad = (a, b, c2, d, ul, vl) => { pos.push(...a, ...b, ...c2, ...a, ...c2, ...d); uv.push(0, 0, ul, 0, ul, vl, 0, 0, ul, vl, 0, vl); };
  const tri = (a, b, c2) => { pos.push(...a, ...b, ...c2); uv.push(0, 0, 1, 0, .5, 1); };
  quad(P.A, P.B, P.C, P.D, len / 2, sl / 2); quad(P.F, P.E, P.D, P.C, len / 2, sl / 2); tri(P.A, P.D, P.E); tri(P.B, P.F, P.C);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.computeVertexNormals();
  return paint(g, col);
}
const WALLC = [0xe8dcc8, 0xdcc6a2, 0xc9d3d6, 0xe3c9b5, 0xc4cbb2, 0xf0ece4].map(lin), ROOFC = [0x9a4330, 0x5a4a48, 0x7a3a2c, 0x4b5560, 0x8a5a3a].map(lin);
const CRATEC = WHITE;
function crate(x, z, y, s) { addBox(L.crate, x - s / 2, x + s / 2, y, y + s, z - s / 2, z + s / 2, CRATEC, s, true, 'wood'); }
function house(cx, cz, y, w, d) {
  const x0 = cx - w / 2, x1 = cx + w / 2, z0 = cz - d / 2, z1 = cz + d / 2, T = .3, H = 3.2, fy = y + .3;
  const wc = pick(WALLC), rc = pick(ROOFC);
  addBox(L.conc, x0 - .15, x1 + .15, y - 4, fy, z0 - .15, z1 + .15, WHITE, 2, true, 'conc');
  addBox(L.floor, x0 + T, x1 - T, fy, fy + .03, z0 + T, z1 - T, WHITE, 2, false);
  addFloor(x0 - .15, x1 + .15, z0 - .15, z1 + .15, fy + .03);
  const door = Math.floor(rnd() * 4), door2 = rnd() < .35 ? (door + 2) % 4 : -1;
  for (let s = 0; s < 4; s++) {
    const len = s < 2 ? w : d - 2 * T, opens = [], n = Math.max(1, Math.floor(len / 3.6));
    for (let k = 0; k < n; k++) { const c = (k + .5) * len / n; if (c > 1.1 && c < len - 1.1) opens.push({ c, w: 1.2, y0: 1, y1: 2.1 }); }
    if (s === door || s === door2) { const mid = len / 2 + R(-1, 1); for (let k = opens.length - 1; k >= 0; k--) if (Math.abs(opens[k].c - mid) < 1.6) opens.splice(k, 1); opens.push({ c: mid, w: 1.4, y0: 0, y1: 2.3 }); }
    if (s === 0) wall('x', x0, x1, z0 + T / 2, fy, H, T, opens, wc, L.wall, 'wall');
    else if (s === 1) wall('x', x0, x1, z1 - T / 2, fy, H, T, opens, wc, L.wall, 'wall');
    else if (s === 2) wall('z', z0 + T, z1 - T, x0 + T / 2, fy, H, T, opens, wc, L.wall, 'wall');
    else wall('z', z0 + T, z1 - T, x1 - T / 2, fy, H, T, opens, wc, L.wall, 'wall');
  }
  addBox(L.wall, x0, x1, fy + H, fy + H + .15, z0, z1, wc, 2, true, 'wall');
  L.roof.push(roofGeo(x0 - .5, x1 + .5, z0 - .5, z1 + .5, fy + H + .15, R(1.5, 2.3), rc));
  const n = 2 + (rnd() < .5 ? 1 : 0); for (let k = 0; k < n; k++) lootPts.push([R(x0 + 1, x1 - 1), fy + .03, R(z0 + 1, z1 - 1)]);
  if (rnd() < .5) { const s = R(1, 1.3); crate(rnd() < .5 ? x0 - 1.6 : x1 + 1.6, R(z0 + 1, z1 - 1), y, s); }
}
function warehouse(cx, cz, y, w, d) {
  const x0 = cx - w / 2, x1 = cx + w / 2, z0 = cz - d / 2, z1 = cz + d / 2, T = .3, H = 6.5, fy = y + .2, alongX = w >= d;
  addBox(L.conc, x0 - .2, x1 + .2, y - 4, fy, z0 - .2, z1 + .2, WHITE, 2, true, 'conc');
  addFloor(x0 - .2, x1 + .2, z0 - .2, z1 + .2, fy);
  const mc = lin(pick([0x8aa0a8, 0x9a8f7a, 0x7d8f7a, 0xb0b4b0]));
  for (let s = 0; s < 4; s++) {
    const len = s < 2 ? w : d - 2 * T, opens = [], short = alongX ? s >= 2 : s < 2;
    if (short) opens.push({ c: len / 2, w: 5, y0: 0, y1: 4.6 });
    else { for (let c = 3; c < len - 2; c += 5) opens.push({ c, w: 2.4, y0: 4.6, y1: 5.6 }); opens.push({ c: len * R(.3, .7), w: 1.4, y0: 0, y1: 2.3 }); }
    if (s === 0) wall('x', x0, x1, z0 + T / 2, fy, H, T, opens, mc, L.metal, 'metal');
    else if (s === 1) wall('x', x0, x1, z1 - T / 2, fy, H, T, opens, mc, L.metal, 'metal');
    else if (s === 2) wall('z', z0 + T, z1 - T, x0 + T / 2, fy, H, T, opens, mc, L.metal, 'metal');
    else wall('z', z0 + T, z1 - T, x1 - T / 2, fy, H, T, opens, mc, L.metal, 'metal');
  }
  addBox(L.metal, x0 - .3, x1 + .3, fy + H, fy + H + .3, z0 - .3, z1 + .3, mc, 3, true, 'metal');
  for (let k = 0; k < 5; k++) { const s = R(1.1, 1.6), x = R(x0 + 2, x1 - 2), z = R(z0 + 2, z1 - 2); crate(x, z, fy, s); if (rnd() < .4) crate(x, z, fy + s, s * .9); }
  const n = 4 + Math.floor(rnd() * 3); for (let k = 0; k < n; k++) lootPts.push([R(x0 + 1.5, x1 - 1.5), fy, R(z0 + 1.5, z1 - 1.5)]);
}
function wreck(x, z, y, alongX) {
  const w = alongX ? 4.2 : 1.8, d = alongX ? 1.8 : 4.2, c = lin(pick([0x7a4a2a, 0x5a6a6a, 0x6a3a2a]));
  addBox(L.rust, x - w / 2, x + w / 2, y + .3, y + 1.1, z - d / 2, z + d / 2, c, 2, true, 'metal');
  const cw = alongX ? 2 : 1.6, cd = alongX ? 1.6 : 2; addBox(L.rust, x - cw / 2, x + cw / 2, y + 1.1, y + 1.7, z - cd / 2, z + cd / 2, c, 2, true, 'metal');
}
seed = 4242;
for (const t of TOWNS) {
  const sp = t.base ? 30 : 23;
  for (let gx = -t.r; gx <= t.r; gx += sp) for (let gz = -t.r; gz <= t.r; gz += sp) {
    const x = t.x + gx + R(-3, 3), z = t.z + gz + R(-3, 3);
    if (Math.hypot(gx, gz) > t.r - 10 || rnd() < .22) continue;
    if (t.base ? rnd() < .65 : rnd() < .12) warehouse(x, z, t.h, rnd() < .5 ? R(18, 24) : R(12, 16), rnd() < .5 ? R(12, 16) : R(18, 24));
    else house(x, z, t.h, R(8, 12.5), R(8, 12.5));
  }
  for (let k = 0; k < 3; k++) { const a = R(0, 6.28), r = R(8, t.r * .7); wreck(t.x + Math.cos(a) * r * .3, t.z + Math.sin(a) * r * .3 + R(-5, 5), t.h, rnd() < .5); }
  for (let k = 0; k < 6; k++) { const a = R(0, 6.28), r = R(5, t.r); const x = t.x + Math.cos(a) * r, z = t.z + Math.sin(a) * r; lootPts.push([x, terrainH(x, z), z]); }
}
// field walls and outdoor loot
for (let k = 0, n = 0; n < 90 && k < 2000; k++) {
  const x = R(-ISL, ISL), z = R(-ISL, ISL), h = terrainH(x, z);
  if (h < 3 || townDist(x, z) < 15) continue;
  const len = R(5, 12), ax = rnd() < .5; let lo = 1e9; for (let s = -len / 2; s <= len / 2; s += 1) lo = Math.min(lo, terrainH(ax ? x + s : x, ax ? z : z + s));
  if (ax) addBox(L.stone, x - len / 2, x + len / 2, lo - 1, lo + 1.15, z - .35, z + .35, WHITE, 2, true, 'stone'); else addBox(L.stone, x - .35, x + .35, lo - 1, lo + 1.15, z - len / 2, z + len / 2, WHITE, 2, true, 'stone');
  if (rnd() < .4) lootPts.push([x + (ax ? 0 : 1.2), terrainH(x + (ax ? 0 : 1.2), z + (ax ? 1.2 : 0)), z + (ax ? 1.2 : 0)]);
  n++;
}
for (let k = 0, n = 0; n < 140 && k < 3000; k++) { const x = R(-ISL, ISL), z = R(-ISL, ISL), h = terrainH(x, z); if (h < 2.5) continue; lootPts.push([x, h, z]); n++; }
{
  const mk = (list, map, extra = {}) => { if (!list.length) return; const m = new THREE.Mesh(merge(list), new THREE.MeshStandardMaterial(Object.assign({ map, vertexColors: true, roughness: .85 }, extra))); m.castShadow = m.receiveShadow = true; scene.add(m); };
  const nm = (t, s = 1) => ({ normalMap: t, normalScale: new THREE.Vector2(s, s) });
  mk(L.wall, TX.plaster, Object.assign(nm(TX.plasterN, .8), { roughness: .9 })); mk(L.roof, TX.roof, Object.assign(nm(TX.roofN), { side: THREE.DoubleSide, roughness: .7 }));
  mk(L.floor, TX.floor, Object.assign(nm(TX.floorN), { roughness: .6 })); mk(L.conc, TX.conc, nm(TX.concN));
  mk(L.metal, TX.steel, Object.assign(nm(TX.steelN), { metalness: .55, roughness: .45 })); mk(L.crate, TX.crate, nm(TX.crateN));
  mk(L.stone, TX.stone, Object.assign(nm(TX.stoneN, 1.3), { roughness: .95 })); mk(L.rust, TX.steel, Object.assign(nm(TX.steelN), { metalness: .35, roughness: .7 }));
}

// ================= vegetation =================
// Instances are grouped in chunks. Each chunk has a cheap far version ('lo') and, once the
// CC0 models are loaded, a detailed near version ('hi'); vegLOD() swaps them by distance.
const VCH = 160, vegMap = new Map();
function vegChunk(x, z) { const ix = Math.floor((x + HW) / VCH), iz = Math.floor((z + HW) / VCH), k = ix * 1000 + iz; let c = vegMap.get(k); if (!c) vegMap.set(k, c = { cx: (ix + .5) * VCH - HW, cz: (iz + .5) * VCH - HW, hi: [], lo: [], st: -1 }); return c; }
function chunked(base, mat, items, cast, receive, colors, tag, mul = 1, dy = 0) {
  const groups = new Map();
  items.forEach((it, i) => { const c = vegChunk(it.x, it.z); let g = groups.get(c); if (!g) groups.set(c, g = []); g.push(i); });
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), s = new THREE.Vector3(), tc = new THREE.Color();
  for (const [vc, idx] of groups) {
    let cx = 0, cz = 0, y0 = 1e9, y1 = -1e9; for (const i of idx) { cx += items[i].x; cz += items[i].z; y0 = Math.min(y0, items[i].y); y1 = Math.max(y1, items[i].y); }
    cx /= idx.length; cz /= idx.length; const cy = (y0 + y1) / 2;
    let rad = 0; for (const i of idx) rad = Math.max(rad, Math.hypot(items[i].x - cx, items[i].z - cz));
    const im = new THREE.InstancedMesh(shareGeo(base, new THREE.Vector3(0, 0, 0), rad + (y1 - y0) / 2 + 25), mat, idx.length);
    im.position.set(cx, cy, cz);
    idx.forEach((i, k) => { const it = items[i], sc = it.s * mul; e.set(it.rx || 0, it.ry || 0, it.rz || 0); q.setFromEuler(e); v.set(it.x - cx, it.y + dy * it.s - cy, it.z - cz); s.set((it.sx || it.s) * mul, (it.sy || it.s) * mul, (it.sz || it.s) * mul); im.setMatrixAt(k, m4.compose(v, q, s));
      if (colors === 'tint') { const t = .86 + hash2(it.x * 10 | 0, it.z * 10 | 0) * .28; im.setColorAt(k, tc.setRGB(t * 1.03, t, t * .94)); } else if (colors) im.setColorAt(k, it.c.clone().convertSRGBToLinear()); });
    im.castShadow = cast; im.receiveShadow = receive; scene.add(im);
    if (tag === 'hi') { vc.hi.push(im); im.visible = false; vc.st = -1; } else if (tag === 'lo') vc.lo.push(im);
  }
}
let vegX = 1e9, vegZ = 1e9;
function vegLOD(x, z) {
  if (Math.abs(x - vegX) + Math.abs(z - vegZ) < 10) return; vegX = x; vegZ = z;
  for (const c of vegMap.values()) {
    const st = c.hi.length && Math.hypot(c.cx - x, c.cz - z) - VCH * .71 < Q.treeD ? 1 : 0; if (st === c.st) continue;
    c.st = st; for (const m of c.hi) m.visible = st === 1; for (const m of c.lo) m.visible = st === 0;
  }
}
const VEG = {};
seed = 777;
{
  const pines = [], oaks = [], rocks = [], bushes = [];
  const slopeAt = (x, z) => Math.hypot(terrainH(x + 2, z) - terrainH(x - 2, z), terrainH(x, z + 2) - terrainH(x, z - 2)) / 4;
  for (let k = 0; k < Q.trees * 14 && pines.length + oaks.length < Q.trees; k++) {
    const x = R(-ISL - 60, ISL + 60), z = R(-ISL - 60, ISL + 60), h = terrainH(x, z);
    if (h < 3.2 || slopeAt(x, z) > .85 || townDist(x, z) < 14 || roadDist(x, z) < 6) continue;
    const f = fbm(x * .006 + 50, z * .006, 3); if (rnd() > smooth(.4, .6, f) * .95 + .02) continue;
    const s = R(.75, 1.35), it = { x, y: h - .2, z, s, ry: R(0, 6.28), c: new THREE.Color().setHSL(R(.22, .32), R(.35, .55), R(.2, .32)), v: Math.floor(rnd() * 7) };
    (h > 45 || rnd() < .5 ? pines : oaks).push(it); addCircle(x, z, .35 * s, h - 1, h + 6 * s, 'wood');
  }
  for (let k = 0; k < Q.rocks * 10 && rocks.length < Q.rocks; k++) {
    const x = R(-ISL, ISL), z = R(-ISL, ISL), h = terrainH(x, z); if (h < 1 || townDist(x, z) < 6 || roadDist(x, z) < 4) continue;
    const s = Math.pow(rnd(), 2) * 3 + .4; rocks.push({ x, y: h - s * .25, z, s, sx: s * R(.8, 1.4), sy: s * R(.6, 1), sz: s * R(.8, 1.4), rx: R(-.3, .3), ry: R(0, 6), c: new THREE.Color().setHSL(.08, .06, R(.3, .45)), v: Math.floor(rnd() * 8) });
    if (s > .8) addCircle(x, z, s * .9, h - 1, h + s * .8, 'stone');
  }
  for (let k = 0; k < Q.bushes * 8 && bushes.length < Q.bushes; k++) {
    const x = R(-ISL, ISL), z = R(-ISL, ISL), h = terrainH(x, z); if (h < 2.5 || townDist(x, z) < 4 || roadDist(x, z) < 4 || slopeAt(x, z) > .8) continue;
    const s = R(.6, 1.3); bushes.push({ x, y: h, z, s, sx: s * R(.9, 1.4), sy: s * R(.7, 1), sz: s * R(.9, 1.4), ry: R(0, 6), c: new THREE.Color().setHSL(R(.2, .3), R(.35, .5), R(.18, .28)), v: Math.floor(rnd() * 3) });
  }
  // small near-only detail: plants, flowers, stumps and fallen logs (more of them under trees)
  const plants = [];
  for (let k = 0; k < Q.bushes * 12 && plants.length < Q.bushes * 1.6; k++) {
    let x, z; if (rnd() < .45 && oaks.length) { const t = pick(rnd() < .5 ? oaks : pines.length ? pines : oaks); x = t.x + R(-6, 6); z = t.z + R(-6, 6); } else { x = R(-ISL, ISL); z = R(-ISL, ISL); }
    const h = terrainH(x, z); if (h < 2.5 || townDist(x, z) < 3 || roadDist(x, z) < 3.5 || slopeAt(x, z) > .7) continue;
    const r = rnd(), v = r < .35 ? 0 : r < .6 ? 1 : r < .85 ? 2 : r < .94 ? 3 : 4;
    plants.push({ x, y: h - .03, z, s: v >= 3 ? R(1.2, 1.6) : R(.9, 1.6), ry: R(0, 6.28), v });
  }
  Object.assign(VEG, { pines, oaks, rocks, bushes, plants });
  const trunk = (r, h) => { const g = new THREE.CylinderGeometry(r * .65, r, h, 7); g.translate(0, h / 2, 0); return ni(g); };
  const wobble = (g, amt) => { const p = g.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), n = Math.sin(x * 3.1 + y * 1.7) * Math.cos(z * 2.3 + y) * amt; p.setXYZ(i, x * (1 + n), y, z * (1 + n)); } g.computeVertexNormals(); return g; };
  const pineCrown = merge([[2.3, 3.6, 3.2], [1.8, 3.2, 5.0], [1.2, 2.8, 6.8]].map(([r, h, y]) => { const g = new THREE.ConeGeometry(r, h, 9, 2); g.translate(0, y, 0); return ni(wobble(g, .12)); }));
  const oakCrown = merge([[2.2, 0, 4.6, 0], [1.7, 1.2, 4.1, .6], [1.8, -1, 4.3, -.5], [1.5, .2, 5.6, -.2]].map(([r, x, y, z]) => { const g = new THREE.IcosahedronGeometry(r, 1); g.translate(x, y, z); return ni(wobble(g, .1)); }));
  const barkM = new THREE.MeshStandardMaterial({ color: lin(0x4b3a2b), roughness: 1 });
  const leafM = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: .85 });
  chunked(trunk(.3, 3.2), barkM, pines, true, true, false, 'lo'); chunked(pineCrown, leafM, pines, true, true, true, 'lo');
  chunked(trunk(.32, 3.4), barkM, oaks, true, true, false, 'lo'); chunked(oakCrown, leafM, oaks, true, true, true, 'lo');
  const rockG = wobble(new THREE.DodecahedronGeometry(1, 1), .18);
  chunked(rockG, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: .9, normalMap: groundN, normalScale: new THREE.Vector2(1.5, 1.5) }), rocks, true, true, true, 'lo');
  const bushG = wobble(new THREE.IcosahedronGeometry(1, 1), .2); bushG.translate(0, .6, 0);
  chunked(bushG, leafM, bushes, true, true, true, 'lo');
}
// detailed CC0 nature models (Quaternius), used for the near chunks
function buildNatureHi(geos) {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .85 });
  const rockMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .92, color: lin(0xb8b2a8) });
  const by = (list, n, fn) => { for (let v = 0; v < n; v++) { const sub = list.filter(it => it.v % n === v); if (sub.length) fn(v, sub); } };
  const pine = ['PineTree_1', 'PineTree_2', 'PineTree_3', 'PineTree_4', 'PineTree_5'], oak = ['CommonTree_1', 'CommonTree_2', 'CommonTree_3', 'CommonTree_4', 'CommonTree_5', 'BirchTree_1', 'BirchTree_2'];
  const rock = ['Rock_1', 'Rock_2', 'Rock_3', 'Rock_4', 'Rock_5', 'Rock_6', 'Rock_Moss_1', 'Rock_Moss_2'], bush = ['Bush_1', 'Bush_2', 'BushBerries_1'], plant = ['Plant_1', 'Plant_2', 'Flowers', 'TreeStump', 'WoodLog_Moss'];
  by(VEG.pines, 5, (v, sub) => geos[pine[v]] && chunked(geos[pine[v]], mat, sub, true, true, 'tint', 'hi', 3.1, .15));
  by(VEG.oaks, 7, (v, sub) => geos[oak[v]] && chunked(geos[oak[v]], mat, sub, true, true, 'tint', 'hi', 3.0, .15));
  by(VEG.rocks, 8, (v, sub) => geos[rock[v]] && chunked(geos[rock[v]], rockMat, sub, true, true, 'tint', 'hi', 1.7, .12));
  by(VEG.bushes, 3, (v, sub) => geos[bush[v]] && chunked(geos[bush[v]], mat, sub, true, true, 'tint', 'hi', 1.15, 0));
  by(VEG.plants, 5, (v, sub) => geos[plant[v]] && chunked(geos[plant[v]], mat, sub, v >= 3, true, 'tint', 'hi', 1, 0));
  vegX = 1e9;
}

// grass: a window of instances around the camera that re-centres as you move
const grass = (() => {
  const g = new THREE.BufferGeometry(); const P = [], U = [];
  for (let k = 0; k < 3; k++) { const a = k * Math.PI / 3, cx = Math.cos(a) * .55, cz = Math.sin(a) * .55; P.push(-cx, 0, -cz, cx, 0, cz, cx, .75, cz, -cx, 0, -cz, cx, .75, cz, -cx, .75, -cz); U.push(0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1); }
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(new Array(P.length).fill(0).map((_, i) => i % 3 === 1 ? 1 : 0), 3));
  const mat = new THREE.MeshStandardMaterial({ map: grassT, alphaTest: .45, side: THREE.DoubleSide, roughness: .9 });
  mat.onBeforeCompile = sh => {
    sh.uniforms.uTime = uTime;
    sh.vertexShader = 'uniform float uTime;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
    #ifdef USE_INSTANCING
      vec4 wp = instanceMatrix * vec4(0.,0.,0.,1.);
    #else
      vec4 wp = vec4(0.);
    #endif
      float sw = sin(uTime*1.7 + wp.x*.31 + wp.z*.23)*.13 + sin(uTime*3.3 + wp.x*.9)*.04;
      transformed.x += sw*uv.y; transformed.z += sw*.6*uv.y;`);
  };
  const W = Q.grassW, S = Q.grassS, n = Math.ceil(W / S), count = n * n;
  const im = new THREE.InstancedMesh(shareGeo(g, new THREE.Vector3(), W * .75), mat, count);
  im.receiveShadow = true; im.frustumCulled = true; scene.add(im);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), v = new THREE.Vector3(), s = new THREE.Vector3(), col = new THREE.Color();
  let lx = 1e9, lz = 1e9;
  return {
    update(x, z) {
      if (Math.hypot(x - lx, z - lz) < 9) return;
      const cx = Math.round(x / S) * S, cz = Math.round(z / S) * S; lx = x; lz = z;
      im.position.set(cx, terrainH(cx, cz), cz); let k = 0;
      for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
        const gx = Math.round(cx / S) - (n >> 1) + i, gz = Math.round(cz / S) - (n >> 1) + j;
        const h1 = hash2(gx * 7 + 3, gz * 13 + 1), h2 = hash2(gx * 11 + 5, gz * 3 + 9);
        const wx = gx * S + (h1 - .5) * S, wz = gz * S + (h2 - .5) * S, d = Math.hypot(wx - x, wz - z);
        const gm = grassAt(wx, wz), fade = smooth(W / 2, W / 2 - 18, d);
        let sc = h1 < gm * 1.05 ? (.75 + h2 * .7) * fade : 0;
        if (sc < .05) { im.setMatrixAt(k++, m4.makeScale(0, 0, 0)); continue; }
        const wy = terrainH(wx, wz);
        q.setFromAxisAngle(up, h1 * 6.28); v.set(wx - cx, wy - im.position.y, wz - cz); s.set(sc, sc * (.55 + h2 * .4), sc);
        im.setMatrixAt(k, m4.compose(v, q, s)); im.setColorAt(k, col.setHSL(.2 + h2 * .07, .42, .44 + h1 * .1).convertSRGBToLinear()); k++;
      }
      im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true;
    }
  };
})();

// ================= raycast & movement =================
let stamp = 1;
function rayBox(ox, oy, oz, dx, dy, dz, b) {
  let t0 = 0, t1 = 1e9;
  const ax = (o, d, lo, hi) => { if (Math.abs(d) < 1e-9) return o >= lo && o <= hi; let a = (lo - o) / d, c = (hi - o) / d; if (a > c) { const t = a; a = c; c = t; } if (a > t0) t0 = a; if (c < t1) t1 = c; return t0 <= t1; };
  if (!ax(ox, dx, b.x0, b.x1) || !ax(oy, dy, b.y0, b.y1) || !ax(oz, dz, b.z0, b.z1)) return -1; return t0;
}
function rayCyl(ox, oy, oz, dx, dy, dz, cx, cz, r, y0, y1) {
  const fx = ox - cx, fz = oz - cz, a = dx * dx + dz * dz; if (a < 1e-9) return -1;
  const b = 2 * (fx * dx + fz * dz), c = fx * fx + fz * fz - r * r, disc = b * b - 4 * a * c; if (disc < 0) return -1;
  const t = (-b - Math.sqrt(disc)) / (2 * a); if (t < 0) return -1; const y = oy + dy * t; return y >= y0 && y <= y1 ? t : -1;
}
function raySph(ox, oy, oz, dx, dy, dz, cx, cy, cz, r) { const fx = ox - cx, fy = oy - cy, fz = oz - cz, b = fx * dx + fy * dy + fz * dz, c = fx * fx + fy * fy + fz * fz - r * r, disc = b * b - c; if (disc < 0) return -1; const t = -b - Math.sqrt(disc); return t >= 0 ? t : -1; }
const HIT = { d: 0, kind: 0, c: null, part: '', mat: '' };
// kind: 0 none, 1 obstacle, 3 character, 4 terrain, 5 water
function raycast(ox, oy, oz, dx, dy, dz, maxD, shooter, withChars) {
  let best = maxD, kind = 0, hc = null, part = '', mat = '';
  if (withChars) for (const c of chars) {
    if (!c.hittable || c === shooter || (shooter && shooter.real && c.real)) continue;
    if (Math.abs(c.x - ox) > best + 2 || Math.abs(c.z - oz) > best + 2) continue;
    const hy = c.y + c.headY;
    let t = raySph(ox, oy, oz, dx, dy, dz, c.x, hy, c.z, .16); if (t >= 0 && t < best) { best = t; kind = 3; hc = c; part = 'head'; }
    t = rayCyl(ox, oy, oz, dx, dy, dz, c.x, c.z, c.downed ? .45 : .3, c.y, c.y + c.headY - .15); if (t >= 0 && t < best) { best = t; kind = 3; hc = c; part = 'body'; }
  }
  const st = ++stamp, step = CG * .5;
  for (let s = 0; s <= best + step; s += step) {
    const ss = Math.min(s, best), ix = Math.floor((ox + dx * ss) / CG), iz = Math.floor((oz + dz * ss) / CG);
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
      const l = grid.get(gk(ix + a, iz + b)); if (!l) continue;
      for (const o of l) { if (o.rs === st || o.t === 2) continue; o.rs = st;
        const t = o.t === 0 ? rayBox(ox, oy, oz, dx, dy, dz, o) : rayCyl(ox, oy, oz, dx, dy, dz, o.x, o.z, o.r, o.y0, o.y1);
        if (t >= 0 && t < best) { best = t; kind = 1; hc = null; mat = o.mat; } }
    }
    if (s > best) break;
  }
  let prev = 0;
  for (let t = 1.5; t < best + 1.5; t += t < 60 ? 1.5 : 3) {
    const tt = Math.min(t, best), y = oy + dy * tt, g = terrainH(ox + dx * tt, oz + dz * tt);
    if (y < Math.max(g, 0)) {
      let a = prev, b = tt; for (let i = 0; i < 7; i++) { const m = (a + b) / 2; if (oy + dy * m < Math.max(terrainH(ox + dx * m, oz + dz * m), 0)) b = m; else a = m; }
      best = b; kind = g < 0 ? 5 : 4; hc = null; break;
    }
    prev = tt; if (tt >= best) break;
  }
  HIT.d = best; HIT.kind = kind; HIT.c = hc; HIT.part = part; HIT.mat = mat; return HIT;
}
function groundAt(x, z, y) {
  let g = terrainH(x, z); const l = grid.get(gk(Math.floor(x / CG), Math.floor(z / CG)));
  if (l) for (const o of l) if (o.t === 2 && x >= o.x0 && x <= o.x1 && z >= o.z0 && z <= o.z1 && o.y > g && o.y <= y + .7) g = o.y;
  return g;
}
function collideChar(c) {
  const r = .38, feet = c.y, head = c.y + c.headY + .15, st = ++stamp, ix = Math.floor(c.x / CG), iz = Math.floor(c.z / CG);
  for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
    const l = grid.get(gk(ix + a, iz + b)); if (!l) continue;
    for (const o of l) {
      if (o.rs === st || o.t === 2) continue; o.rs = st;
      if (o.t === 0) {
        if (o.y1 <= feet + .45 || o.y0 >= head) continue;
        const px = clamp(c.x, o.x0, o.x1), pz = clamp(c.z, o.z0, o.z1), nx = c.x - px, nz = c.z - pz, d = Math.hypot(nx, nz);
        if (d >= r) continue;
        if (d < 1e-5) { const p = [c.x - o.x0, o.x1 - c.x, c.z - o.z0, o.z1 - c.z], m = Math.min(...p), k = p.indexOf(m); if (k === 0) c.x = o.x0 - r; else if (k === 1) c.x = o.x1 + r; else if (k === 2) c.z = o.z0 - r; else c.z = o.z1 + r; continue; }
        c.x += nx / d * (r - d); c.z += nz / d * (r - d);
      } else {
        if (o.y1 <= feet + .3 || o.y0 >= head) continue;
        const nx = c.x - o.x, nz = c.z - o.z, d = Math.hypot(nx, nz), rr = r + o.r; if (d >= rr || d < 1e-5) continue;
        c.x += nx / d * (rr - d); c.z += nz / d * (rr - d);
      }
    }
  }
}
function physChar(c, wx, wz, dt, jump) {
  const k = c.onGround || c.swim ? 10 : 1.6;
  c.vx += (wx - c.vx) * Math.min(1, dt * k); c.vz += (wz - c.vz) * Math.min(1, dt * k);
  c.x += c.vx * dt; c.z += c.vz * dt; collideChar(c);
  const dd = Math.hypot(c.x, c.z); if (dd > 860) { c.x *= 860 / dd; c.z *= 860 / dd; }
  let g = groundAt(c.x, c.z, c.y); c.swim = g < -1.3; if (c.swim) g = -1.3;
  if (jump && c.onGround && !c.swim && !c.downed) { c.vy = 5.6; c.onGround = false; }
  c.vy -= 20 * dt; c.y += c.vy * dt;
  if (c.y <= g) { c.y = g; c.vy = 0; c.onGround = true; }
  else if (c.onGround && c.y - g < .6 && c.vy <= 0) { c.y = g; c.vy = 0; }
  else c.onGround = false;
}

// ================= weapons =================
const WEAP = {
  fist: { name: 'Punys', dmg: 16, rate: .5, melee: true, range: 1.9, slot: -1, rank: 0 },
  p9: { name: 'Pistola P9', ammo: '9mm', dmg: 24, rate: .19, mag: 15, auto: false, spread: .012, range: 130, recoil: .014, reload: 1.4, slot: 2, rank: 1, snd: [1900, .1, .55] },
  smg: { name: 'Subfusell Vespa', ammo: '9mm', dmg: 19, rate: .072, mag: 30, auto: true, spread: .022, range: 120, recoil: .009, reload: 1.9, slot: 0, rank: 3, snd: [2300, .08, .5] },
  ar: { name: 'Fusell AR-7', ammo: '5.56', dmg: 28, rate: .098, mag: 30, auto: true, spread: .011, range: 320, recoil: .015, reload: 2.2, slot: 0, rank: 4, snd: [1300, .13, .7] },
  sg: { name: 'Escopeta Tro', ammo: '12', dmg: 15, pellets: 8, rate: .85, mag: 5, auto: false, spread: .075, range: 50, recoil: .06, reload: 3, slot: 0, rank: 3, snd: [700, .26, .9] },
  sr: { name: 'Franctirador Falcó', ammo: '7.62', dmg: 90, rate: 1.25, mag: 5, auto: false, spread: .0015, range: 800, recoil: .07, reload: 2.8, slot: 0, rank: 4, scope: true, snd: [600, .35, 1] }
};
const WIDS = ['fist', 'p9', 'smg', 'ar', 'sg', 'sr'];
const AMMO_TYPES = ['9mm', '5.56', '12', '7.62'];
const gunGeos = {};
{
  const M = (c) => lin(c);
  const b = (w, h, d, x, y, z, c, rx = 0) => { const g = new THREE.BoxGeometry(w, h, d); g.rotateX(rx); g.translate(x, y, z); return paint(ni(g), M(c)); };
  const cy = (r, l, x, y, z, c) => { const g = new THREE.CylinderGeometry(r, r, l, 10); g.rotateX(Math.PI / 2); g.translate(x, y, z); return paint(ni(g), M(c)); };
  const BLK = 0x1d1f22, MET = 0x3a3d41, WOOD = 0x6b4426, TAN = 0x8a7a5a;
  gunGeos.ar = { g: merge([b(.07, .11, .5, 0, .03, .1, MET), cy(.017, .38, 0, .05, .53, BLK), b(.075, .08, .26, 0, .04, .34, TAN), b(.06, .12, .26, 0, .0, -.27, TAN), b(.05, .17, .08, 0, -.09, .14, BLK, .25), b(.045, .12, .06, 0, -.07, -.02, BLK, -.3), b(.03, .05, .12, 0, .11, .1, BLK)]), m: .72 };
  gunGeos.smg = { g: merge([b(.07, .11, .36, 0, .03, .05, BLK), cy(.018, .16, 0, .05, .3, MET), b(.04, .2, .06, 0, -.1, .12, BLK), b(.045, .12, .06, 0, -.07, -.06, BLK, -.3), b(.02, .06, .2, 0, .03, -.24, MET)]), m: .38 };
  gunGeos.sg = { g: merge([b(.07, .1, .38, 0, .02, .05, MET), cy(.024, .56, 0, .06, .5, BLK), b(.065, .07, .2, 0, .0, .42, WOOD), b(.06, .13, .3, 0, -.01, -.3, WOOD)]), m: .78 };
  gunGeos.sr = { g: merge([b(.07, .1, .5, 0, .02, .08, BLK), cy(.016, .62, 0, .04, .63, MET), b(.065, .14, .4, 0, -.02, -.34, 0x4a5a3a), cy(.032, .34, 0, .14, .08, BLK), b(.05, .1, .06, 0, -.07, .05, BLK)]), m: .94 };
  gunGeos.p9 = { g: merge([b(.035, .05, .2, 0, .04, .1, BLK), b(.032, .12, .06, 0, -.03, .02, BLK, -.25)]), m: .2 };
}
const gunMat = new THREE.MeshStandardMaterial({ vertexColors: true, metalness: .55, roughness: .45 });

// ================= human model =================
function capG(r, len, seg = 8) { const pts = []; for (let i = 0; i <= 5; i++) { const a = -Math.PI / 2 + i / 5 * Math.PI / 2; pts.push(new THREE.Vector2(Math.cos(a) * r + 1e-4, Math.sin(a) * r - len / 2)); } for (let i = 0; i <= 5; i++) { const a = i / 5 * Math.PI / 2; pts.push(new THREE.Vector2(Math.cos(a) * r + 1e-4, Math.sin(a) * r + len / 2)); } return new THREE.LatheGeometry(pts, seg); }
const HG = {
  torso: capG(.17, .26, 12), head: new THREE.SphereGeometry(.12, 14, 10), upLeg: capG(.085, .3), loLeg: capG(.072, .3), upArm: capG(.058, .2), loArm: capG(.052, .2),
  hand: new THREE.SphereGeometry(.05, 8, 6), boot: new THREE.BoxGeometry(.12, .1, .26), pack: new THREE.BoxGeometry(.3, .38, .16), vest: new THREE.BoxGeometry(.38, .36, .28),
  helm: new THREE.SphereGeometry(.15, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), hair: new THREE.SphereGeometry(.126, 12, 8, 0, Math.PI * 2, 0, Math.PI * .55), lod: capG(.26, 1.2, 8),
  canopy: new THREE.SphereGeometry(3.2, 20, 8, 0, Math.PI * 2, 0, Math.PI / 2.3), line: new THREE.CylinderGeometry(.01, .01, 3.6, 3)
};
HG.lod.translate(0, .86, 0);
{ // gear for the detailed characters: rounded helmet with a rim, plate-carrier vest, backpack
  const h = new THREE.SphereGeometry(.152, 18, 10, 0, Math.PI * 2, 0, Math.PI * .56); const rim = new THREE.TorusGeometry(.148, .012, 6, 24); rim.rotateX(Math.PI / 2); rim.translate(0, -.03, 0);
  HG.helmM = merge([ni(h), ni(rim)]);
  const v = new THREE.BoxGeometry(.43, .38, .33, 2, 2, 2), p = v.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i), z = p.getZ(i); p.setX(i, x * (1 - Math.abs(z) * .35)); p.setZ(i, z * (1 - Math.abs(x) * .45)); } v.computeVertexNormals();
  const pouch = (x) => { const g = new THREE.BoxGeometry(.08, .1, .05); g.translate(x, -.12, .18); return ni(g); };
  HG.vestM = merge([ni(v), pouch(-.11), pouch(0), pouch(.11)]);
  const pk = new THREE.BoxGeometry(.3, .4, .15, 2, 2, 1); const roll = new THREE.CylinderGeometry(.06, .06, .32, 10); roll.rotateZ(Math.PI / 2); roll.translate(0, .23, -.01);
  HG.packM = merge([ni(pk), ni(roll)]);
}
const MAT = { boot: new THREE.MeshStandardMaterial({ color: lin(0x241f1b), roughness: .9 }), gear: new THREE.MeshStandardMaterial({ color: lin(0x4b5338), roughness: .85 }), vest2: new THREE.MeshStandardMaterial({ color: lin(0x2e3a40), roughness: .7 }), pack: new THREE.MeshStandardMaterial({ color: lin(0x5a5238), roughness: .9 }), line: new THREE.MeshBasicMaterial({ color: 0x222222 }) };
const SHIRTS = [0x55643a, 0x8b7d5c, 0x2b3a55, 0x5e6266, 0x222428, 0x8c3a2e, 0xd8d4ca, 0x3f6b4a, 0x6b4f7a, 0xb5763a], PANTS = [0x2c2f33, 0x6e6450, 0x31445f, 0x1b1c1e, 0x4b5338, 0x5b4a3a], SKINS = [0xf1c9a5, 0xd9a47c, 0xa8724a, 0x6e4a32, 0xe8b894], HAIRS = [0x2a1d14, 0x5a3a22, 0x1a1a1a, 0xb08a50, 0x7a3a1a];
function sm(c) { return new THREE.MeshStandardMaterial({ color: lin(c), roughness: .85 }); }
function makeHuman(look) { return AS.body ? makeHumanM(look) : makeHumanP(look); }
function poseHuman(c, dt, d) { return c.m.model ? poseHumanM(c, dt, d) : poseHumanP(c, dt, d); }
function makeHumanP(look) {
  const ms = { shirt: sm(look.shirt), pants: sm(look.pants), skin: sm(look.skin), hair: sm(look.hair) };
  const root = new THREE.Group(), rig = new THREE.Group(); root.add(rig);
  const add = (geo, mat, par, x, y, z, cast = true) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = cast; par.add(m); return m; };
  const hips = new THREE.Group(); hips.position.y = .95; rig.add(hips);
  const legs = [], knees = [];
  for (const s of [1, -1]) { const th = new THREE.Group(); th.position.x = s * .11; hips.add(th); add(HG.upLeg, ms.pants, th, 0, -.225, 0); const kn = new THREE.Group(); kn.position.y = -.45; th.add(kn); add(HG.loLeg, ms.pants, kn, 0, -.21, 0); add(HG.boot, MAT.boot, kn, 0, -.44, .05); legs.push(th); knees.push(kn); }
  const spine = new THREE.Group(); spine.position.y = .05; hips.add(spine);
  add(HG.torso, ms.shirt, spine, 0, .26, 0).scale.set(1.2, 1, .78);
  const vest = add(HG.vest, MAT.gear, spine, 0, .28, 0); vest.visible = false;
  add(HG.pack, MAT.gear, spine, 0, .3, -.2);
  const neck = new THREE.Group(); neck.position.y = .58; spine.add(neck);
  add(HG.head, ms.skin, neck, 0, .1, 0); add(HG.hair, ms.hair, neck, 0, .12, -.01);
  const helm = add(HG.helm, MAT.gear, neck, 0, .13, 0); helm.visible = false;
  const arms = [], elbows = [];
  for (const s of [1, -1]) { const sh = new THREE.Group(); sh.position.set(s * .23, .47, 0); spine.add(sh); add(HG.upArm, ms.shirt, sh, 0, -.14, 0); const el = new THREE.Group(); el.position.y = -.28; sh.add(el); add(HG.loArm, ms.shirt, el, 0, -.13, 0); add(HG.hand, ms.skin, el, 0, -.27, 0); arms.push(sh); elbows.push(el); }
  const mount = new THREE.Group(); mount.position.set(-.1, .37, .3); spine.add(mount);
  const gun = new THREE.Mesh(gunGeos.ar.g, gunMat); gun.castShadow = true; gun.visible = false; mount.add(gun);
  const chute = new THREE.Group(); chute.position.y = 4.4; chute.visible = false; root.add(chute);
  const cm = new THREE.Mesh(HG.canopy, new THREE.MeshStandardMaterial({ color: lin(look.chute || 0xff8a1f), roughness: .7, side: THREE.DoubleSide })); cm.scale.y = .5; chute.add(cm);
  for (const [x, z] of [[2.4, 0], [-2.4, 0], [0, 2.4], [0, -2.4]]) { const l = new THREE.Mesh(HG.line, MAT.line); l.position.set(x * .45, -1.8, z * .45); l.lookAt(x * .9, 0, z * .9); l.rotateX(Math.PI / 2); chute.add(l); }
  const lod = new THREE.Mesh(HG.lod, ms.shirt); lod.visible = false; root.add(lod);
  scene.add(root);
  return { root, rig, hips, legs, knees, spine, neck, arms, elbows, mount, gun, vest, helm, chute, lod, gunId: null };
}
function setGun(c, wid) { const m = c.m; if (m.gunId === wid) return; m.gunId = wid; if (!wid || wid === 'fist') { m.gun.visible = false; return; } m.gun.geometry = gunGeos[wid].g; m.gun.visible = true; m.mount.position.set(wid === 'p9' ? -.02 : -.1, wid === 'p9' ? .42 : .37, wid === 'p9' ? .46 : .3); }
function poseHumanP(c, dt, camDist) {
  const m = c.m;
  m.root.visible = c.visible !== false && c.state !== 'plane' && !(c === me && scoped);
  if (!m.root.visible) return;
  const far = camDist > Q.lodD && c.alive;
  m.rig.visible = !far; m.lod.visible = far;
  m.root.position.set(c.x, c.y, c.z); m.root.rotation.set(0, c.yaw, 0);
  m.helm.visible = c.helmet > 0; m.vest.visible = c.vest > 0; m.vest.material = c.vest === 2 ? MAT.vest2 : MAT.gear;
  setGun(c, c.alive && !c.downed ? c.wid : null);
  m.chute.visible = c.state === 'chute';
  if (far) { m.lod.scale.y = c.crouch ? .7 : 1; return; }
  if (!c.alive) { if (c.flash) c.flash.visible = false; c.deadT = (c.deadT || 0) + dt; m.rig.rotation.x = -Math.min(1, c.deadT * 2.5) * 1.5; m.rig.position.y = Math.min(1, c.deadT * 2.5) * .15; return; }
  m.rig.rotation.x = 0; m.rig.position.y = 0;
  if (c.state === 'fall') { m.rig.rotation.x = 1.25; m.hips.position.y = .95; m.arms[0].rotation.set(0, 0, 1.3); m.arms[1].rotation.set(0, 0, -1.3); m.elbows[0].rotation.x = m.elbows[1].rotation.x = 0; m.legs.forEach((l, i) => l.rotation.set(.3, 0, i ? -.2 : .2)); m.knees.forEach(k => k.rotation.x = .5); m.spine.rotation.x = 0; return; }
  if (c.state === 'chute') { m.hips.position.y = .95; m.arms.forEach((a, i) => a.rotation.set(-2.8, 0, i ? -.3 : .3)); m.elbows.forEach(e => e.rotation.x = -.2); m.legs.forEach((l, i) => l.rotation.set(-.2 + Math.sin(uTime.value * 2 + i) * .15, 0, 0)); m.knees.forEach(k => k.rotation.x = .3); m.spine.rotation.x = 0; return; }
  if (c.downed) { m.rig.rotation.x = 1.35; m.rig.position.y = .25; m.hips.position.y = .5; c.phase += Math.hypot(c.vx, c.vz) * dt * 3; m.arms.forEach((a, i) => a.rotation.set(-2.6 + Math.sin(c.phase + i * 3) * .5, 0, 0)); m.legs.forEach((l, i) => l.rotation.set(Math.sin(c.phase + i * 3) * .3, 0, 0)); return; }
  const sp = Math.hypot(c.vx, c.vz), fwd = c.vx * Math.sin(c.yaw) + c.vz * Math.cos(c.yaw), dir = fwd >= -.3 ? 1 : -1;
  c.phase += sp * dt * 2.3 * dir; const amt = Math.min(1, sp / 3.5), cr = c.crT = lerp(c.crT || 0, c.crouch ? 1 : 0, Math.min(1, dt * 10));
  m.hips.position.y = lerp(.95, .63, cr) + (c.onGround ? Math.abs(Math.sin(c.phase)) * .03 * amt : 0);
  for (let i = 0; i < 2; i++) { const ph = c.phase + (i ? Math.PI : 0); m.legs[i].rotation.set(Math.sin(ph) * .62 * amt - cr * 1.1 - (c.onGround ? 0 : .5), 0, 0); m.knees[i].rotation.x = (1 - Math.cos(ph)) * .45 * amt + cr * 1.9 + (c.onGround ? 0 : .8); }
  const p = c.pitch || 0; m.spine.rotation.set(-p * .7 + cr * .2, 0, 0); m.neck.rotation.x = -p * .3;
  const w = c.wid;
  if (!w || w === 'fist') { const pu = c.punchT > 0 ? Math.sin(c.punchT / .3 * Math.PI) : 0; m.arms[0].rotation.set(-Math.sin(c.phase) * .5 * amt - .3, 0, .15); m.arms[1].rotation.set(Math.sin(c.phase) * .5 * amt - .3 - pu * 1.2, 0, -.15); m.elbows[0].rotation.x = m.elbows[1].rotation.x = -.6 + pu * .5; }
  else if (w === 'p9') { m.arms[1].rotation.set(-1.45, 0, .38); m.arms[0].rotation.set(-1.4, 0, -.48); m.elbows[0].rotation.x = m.elbows[1].rotation.x = -.15; }
  else { m.arms[1].rotation.set(-1.15, 0, .2); m.elbows[1].rotation.x = -.95; m.arms[0].rotation.set(-1.4, 0, -.62); m.elbows[0].rotation.x = -.3; }
  if (c.recoilT > 0) m.mount.position.z = (w === 'p9' ? .46 : .3) - c.recoilT * .5;
}

// ================= assets: CC0 characters, animations, guns, nature =================
// Characters: Quaternius "Universal Base Characters" + "Universal Animation Library" (CC0).
// Guns and nature: Quaternius "Low Poly Animated Guns" and "Ultimate Nature Pack" (CC0).
const AS = { body: null };
const UPPER_RX = /^(spine_02|spine_03|neck_01|Head|clavicle_|upperarm_|lowerarm_|hand_|index_|middle_|pinky_|ring_|thumb_)/;
const CL = { full: {}, up: {}, lo: {} };
const GRIP = {}; // gun-in-right-hand local matrices
const GEAR = {}; // helmet/vest/pack local matrices per gender
const HAIRS_M = ['hair_buzzed', 'hair_simpleparted', 'hair_buzzed', 'hair_simpleparted', 'hair_long'], HAIRS_F = ['hair_long', 'hair_buns', 'hair_buzzedfemale', 'hair_simpleparted', 'hair_long'];
// gun-local grip point [y, z], and barrel height for the muzzle flash (geometry is centred, muzzle towards +Z)
const GUN_FIT = { ar: [-.02, -.09, .035], smg: [-.04, -.026, .02], sg: [-.01, -.12, .045], sr: [-.02, -.177, .03], p9: [-.03, -.055, .045] };
async function loadAssets(progress) {
  const G = new THREE.GLTFLoader(), ld = u => G.loadAsync(u);
  const tex = (u, srgb) => { const t = TL.load(u); if (srgb) t.encoding = THREE.sRGBEncoding; t.flipY = false; t.anisotropy = Math.min(4, ANISO); return t; };
  const [male, female, anims, guns, nature, ...hairs] = await Promise.all(['assets/char/male.gltf', 'assets/char/female.gltf', 'assets/models/anims.glb', 'assets/models/guns.glb', 'assets/models/nature.glb',
    ...['hair_buzzed', 'hair_simpleparted', 'hair_long', 'hair_buns', 'hair_buzzedfemale', 'hair_beard'].map(n => 'assets/char/' + n + '.gltf')].map(u => ld(u).then(r => { progress(); return r; })));
  // nature
  const ng = {}; nature.scene.traverse(o => { if (o.isMesh) { o.updateMatrixWorld(true); const g = o.geometry.clone(); g.applyMatrix4(o.matrixWorld); ng[o.name] = g; } });
  buildNatureHi(ng);
  // guns
  guns.scene.traverse(o => { if (!o.isMesh) return; const g = o.geometry; g.computeBoundingBox(); const f = GUN_FIT[o.name]; if (!f) return; gunGeos[o.name] = { g, m: g.boundingBox.max.z, fy: f[2], gy: f[0], gz: f[1] }; });
  // animation clips, split into upper and lower body so locomotion and aiming can mix
  for (const c of anims.animations) { CL.full[c.name] = c; const up = c.clone(), lo = c.clone(); up.tracks = c.tracks.filter(t => UPPER_RX.test(t.name)); lo.tracks = c.tracks.filter(t => !UPPER_RX.test(t.name)); CL.up[c.name] = up; CL.lo[c.name] = lo; }
  // characters
  const hairSrc = {}; ['hair_buzzed', 'hair_simpleparted', 'hair_long', 'hair_buns', 'hair_buzzedfemale', 'hair_beard'].forEach((n, i) => { hairs[i].scene.traverse(o => { if (o.isMesh && !hairSrc[n]) { o.updateMatrixWorld(true); const g = o.geometry.clone(); g.applyMatrix4(o.matrixWorld); hairSrc[n] = { g, two: /2/.test(o.material.name) }; } }); });
  const htex = [[tex('assets/char/hair1_c.jpg', true), tex('assets/char/hair1_n.jpg')], [tex('assets/char/hair2_c.jpg', true), tex('assets/char/hair2_n.jpg')]];
  AS.hairTex = htex; AS.eyeTex = tex('assets/char/eye_c.png', true);
  AS.body = {};
  for (const [key, gl] of [['m', male], ['f', female]]) {
    const scene0 = gl.scene; let body = null; scene0.traverse(o => { if (o.isSkinnedMesh && /Superhero|SuperHero/i.test(o.material.name + o.name)) body = o; });
    if (!body) scene0.traverse(o => { if (o.isSkinnedMesh && !body && o.geometry.attributes.position.count > 3000) body = o; });
    // clothing regions from the dominant skinning bones: x shirt, y trousers, z boots, w gloves (skin elsewhere)
    const bones = body.skeleton.bones.map(b => b.name), si = body.geometry.attributes.skinIndex, sw = body.geometry.attributes.skinWeight, n = si.count, reg = new Float32Array(n * 4);
    const cls = bones.map(b => /^(spine_0[123]|clavicle_|upperarm_|lowerarm_)/.test(b) ? 0 : /^(pelvis|root|thigh_|calf_)/.test(b) ? 1 : /^(foot_|ball_)/.test(b) ? 2 : /^(hand_|index_|middle_|pinky_|ring_|thumb_)/.test(b) ? 3 : 4);
    const nf = sw.normalized ? (sw.array instanceof Uint8Array ? 255 : 65535) : 1;
    for (let i = 0; i < n; i++) for (let k = 0; k < 4; k++) { const w = sw.array[i * 4 + k] / nf; if (w <= 0) continue; const r = cls[si.array[i * 4 + k]]; if (r < 4) reg[i * 4 + r] += w; }
    body.geometry.setAttribute('region', new THREE.BufferAttribute(reg, 4));
    body.geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, .9, 0), 1.5);
    scene0.updateMatrixWorld(true);
    const bone = nm => { let b = null; scene0.traverse(o => { if (o.isBone && o.name === nm) b = o; }); return b; };
    const head = bone('Head'), sp3 = bone('spine_03'), inv = b => new THREE.Matrix4().copy(b.matrixWorld).invert();
    const hp = head.getWorldPosition(new THREE.Vector3()), cp = sp3.getWorldPosition(new THREE.Vector3()), fem = key === 'f';
    const at = (b, x, y, z, sx = 1, sy = 1, sz = 1) => inv(b).multiply(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion(), new THREE.Vector3(sx, sy, sz)));
    GEAR[key] = { helm: at(head, hp.x, hp.y + .085, hp.z + .005, fem ? .95 : 1, .92, 1.1), vest: at(sp3, cp.x, cp.y - .07, cp.z + .03, fem ? .9 : 1, 1, fem ? .95 : 1), pack: at(sp3, cp.x, cp.y - .06, cp.z - (fem ? .17 : .2), .82, .82, .8) };
    const hairG = {}; const ih = inv(head); for (const h in hairSrc) { const g = hairSrc[h].g.clone(); g.applyMatrix4(ih); hairG[h] = { g, two: hairSrc[h].two }; }
    AS.body[key] = { scene: scene0, hair: hairG, tc: tex('assets/char/' + (fem ? 'female' : 'male') + '_c.jpg', true), tn: tex('assets/char/' + (fem ? 'female' : 'male') + '_n.jpg') };
    // gun grip: pose a copy in the aim stance, then express "gun pointing forward, grip in the palm" in the hand's frame
    if (key === 'm') {
      const ref = THREE.SkeletonUtils.clone(scene0), mx = new THREE.AnimationMixer(ref); mx.clipAction(CL.full.Pistol_Aim_Neutral).play(); mx.update(.05); ref.updateMatrixWorld(true);
      let hand = null, mid = null; ref.traverse(o => { if (o.name === 'hand_r') hand = o; if (o.name === 'middle_01_r') mid = o; });
      const palm = hand.getWorldPosition(new THREE.Vector3()).lerp(mid.getWorldPosition(new THREE.Vector3()), .55); palm.y -= .015;
      const hinv = new THREE.Matrix4().copy(hand.matrixWorld).invert();
      for (const id in GUN_FIT) { const f = GUN_FIT[id]; GRIP[id] = hinv.clone().multiply(new THREE.Matrix4().makeTranslation(palm.x, palm.y - f[0], palm.z - f[1])); }
    }
  }
}
const OUT = { shirt: [0x4b5a32, 0x5f6248, 0x2a344a, 0x1d1e20, 0x5c6064, 0x7a2a24, 0xc9c8c2, 0x34503a, 0x3e3226, 0x3b5d7a, 0x6b6a3a, 0x8c8f93, 0x26402e], pants: [0x2c2f33, 0x4a4636, 0x31445f, 0x1b1c1e, 0x4b5338, 0x3d3a33, 0x5a5f66, 0x2f3a2a], boots: [0x2a221b, 0x161616, 0x4a3a2a, 0x3a3226], glove: [0x1d1d1d, 0x2a2a26, -1, -1],
  skin: [[1.12, 1.04, .98], [1, .94, .9], [.78, .64, .55], [.52, .4, .33], [.92, .8, .7], [.66, .52, .42]], hair: [[.35, .3, .27], [.7, .52, .38], [1.5, 1.2, .8], [.18, .16, .15], [1.15, .6, .38], [1.1, 1.08, 1.05]] };
function bodyMaterial(B, look) {
  const mt = new THREE.MeshStandardMaterial({ map: B.tc, normalMap: B.tn, roughness: .72, skinning: true });
  const u = { cShirt: { value: lin(look.shirtM) }, cPants: { value: lin(look.pantsM) }, cBoots: { value: lin(look.boots) }, cGlove: { value: look.glove < 0 ? new THREE.Color(-1, 0, 0) : lin(look.glove) }, cSkin: { value: new THREE.Color().fromArray(look.skinT) } };
  mt.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = 'attribute vec4 region; varying vec4 vReg;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vReg = region;');
    sh.fragmentShader = 'uniform vec3 cShirt; uniform vec3 cPants; uniform vec3 cBoots; uniform vec3 cGlove; uniform vec3 cSkin; varying vec4 vReg;\n' + sh.fragmentShader
      .replace('#include <map_fragment>', `#include <map_fragment>
      vec4 rg = vReg; if (cGlove.r < 0.) rg.w = 0.;
      float cw = smoothstep(.42, .58, rg.x + rg.y + rg.z + rg.w);
      vec3 cc = (cShirt * rg.x + cPants * rg.y + cBoots * rg.z + max(cGlove, 0.) * rg.w) / max(.001, rg.x + rg.y + rg.z + rg.w);
      float fab = .9 + .2 * fract(sin(dot(floor(vUv * 512.), vec2(12.9898, 78.233))) * 43758.5453);
      diffuseColor.rgb = mix(diffuseColor.rgb * cSkin, cc * fab, cw);`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n roughnessFactor = mix(roughnessFactor, .93, cw);')
      .replace('#include <normal_fragment_maps>', `vec3 mapN = texture2D(normalMap, vUv).xyz * 2.0 - 1.0; mapN.xy *= normalScale * mix(1., .22, cw);
      normal = perturbNormal2Arb(-vViewPosition, normal, mapN, faceDirection);`);
  };
  return mt;
}
function makeHumanM(look) {
  const B = AS.body[look.fem ? 'f' : 'm'], root = new THREE.Group(), model = THREE.SkeletonUtils.clone(B.scene); root.add(model);
  let body = null, head = null, hand = null, sp3 = null;
  model.traverse(o => {
    if (o.isBone) { if (o.name === 'Head') head = o; else if (o.name === 'hand_r') hand = o; else if (o.name === 'spine_03') sp3 = o; }
    if (!o.isMesh) return;
    if (o.geometry.attributes.region) { body = o; o.material = bodyMaterial(B, look); }
    else if (/Eye/i.test(o.material.name)) o.material = new THREE.MeshStandardMaterial({ map: AS.eyeTex, roughness: .2, skinning: true });
    else o.material = new THREE.MeshStandardMaterial({ color: new THREE.Color().fromArray(look.hairT).multiplyScalar(.12), roughness: .9, skinning: true });
    o.castShadow = true; o.frustumCulled = true;
  });
  const hm = (name) => { const h = B.hair[name]; if (!h) return; const ht = AS.hairTex[h.two ? 1 : 0]; const mesh = new THREE.Mesh(h.g, new THREE.MeshStandardMaterial({ map: ht[0], normalMap: ht[1], color: new THREE.Color().fromArray(look.hairT), roughness: .8, side: THREE.DoubleSide })); mesh.castShadow = true; head.add(mesh); };
  hm(look.hairStyle); if (look.beard) hm('hair_beard');
  const G = GEAR[look.fem ? 'f' : 'm'], fix = (mesh, bone, mat) => { mesh.matrixAutoUpdate = false; mesh.matrix.copy(mat); mesh.castShadow = true; bone.add(mesh); return mesh; };
  const helm = fix(new THREE.Mesh(HG.helmM, MAT.gear), head, G.helm); helm.visible = false;
  const vest = fix(new THREE.Mesh(HG.vestM, MAT.gear), sp3, G.vest); vest.visible = false;
  fix(new THREE.Mesh(HG.packM, MAT.pack), sp3, G.pack);
  const mount = new THREE.Group(); mount.matrixAutoUpdate = false; hand.add(mount);
  const gun = new THREE.Mesh(gunGeos.ar.g, gunMat); gun.castShadow = true; gun.visible = false; mount.add(gun);
  const chute = new THREE.Group(); chute.position.y = 4.4; chute.visible = false; root.add(chute);
  const cm = new THREE.Mesh(HG.canopy, new THREE.MeshStandardMaterial({ color: lin(look.chute || 0xff8a1f), roughness: .7, side: THREE.DoubleSide })); cm.scale.y = .5; chute.add(cm);
  for (const [x, z] of [[2.4, 0], [-2.4, 0], [0, 2.4], [0, -2.4]]) { const l = new THREE.Mesh(HG.line, MAT.line); l.position.set(x * .45, -1.8, z * .45); l.lookAt(x * .9, 0, z * .9); l.rotateX(Math.PI / 2); chute.add(l); }
  const lod = new THREE.Mesh(HG.lod, sm(look.shirt)); lod.visible = false; root.add(lod);
  scene.add(root);
  return { model: true, root, rig: model, body, mount, gun, vest, helm, chute, lod, gunId: null, mixer: new THREE.AnimationMixer(model), acts: new Map(), tg: new Map(), acc: 0, fr: 0, shadow: true, dead: false, punch: false, reload: false, airT: 0 };
}
function setGunM(c, wid) { const m = c.m; if (m.gunId === wid) return; m.gunId = wid; if (!wid || wid === 'fist' || !GRIP[wid]) { m.gun.visible = false; return; } m.gun.geometry = gunGeos[wid].g; m.gun.visible = true; m.mount.matrix.copy(GRIP[wid]); }
function actM(m, slot, name) { const k = slot + name; let a = m.acts.get(k); if (!a) { a = m.mixer.clipAction(CL[slot][name]); a.w = 0; a.setEffectiveWeight(0); a.play(); m.acts.set(k, a); } return a; }
function poseHumanM(c, dt, camDist) {
  const m = c.m;
  m.root.visible = c.visible !== false && c.state !== 'plane' && !(c === me && scoped);
  if (!m.root.visible) return;
  m.root.position.set(c.x, c.y, c.z); m.root.rotation.set(0, c.yaw, 0);
  const far = camDist > Q.lodD * 2.4 && c.alive && c.state === 'ground';
  m.rig.visible = !far; m.lod.visible = far;
  m.chute.visible = c.state === 'chute';
  m.helm.visible = c.helmet > 0; m.vest.visible = c.vest > 0; m.vest.material = c.vest === 2 ? MAT.vest2 : MAT.gear;
  const healing = c.healT > 0 || c.netHeal, reloading = c.reloadT > 0 || c.netReload;
  setGunM(c, c.alive && !c.downed && c.state === 'ground' && !healing && !c.swim ? c.wid : null);
  if (far) { m.lod.scale.y = c.crouch ? .7 : 1; return; }
  const sh = camDist < 45; if (m.shadow !== sh) { m.shadow = sh; m.rig.traverse(o => { if (o.isMesh) o.castShadow = sh; }); }
  m.airT = c.onGround || c.state !== 'ground' ? 0 : m.airT + dt;
  m.acc += dt; const every = camDist > Q.lodD ? 3 : camDist > 35 ? 2 : 1; if (++m.fr % every && c !== me) return; const t = m.acc; m.acc = 0;
  const tg = m.tg; tg.clear();
  const set = (slot, name, w = 1, ts = 1) => { const a = actM(m, slot, name); tg.set(a, (tg.get(a) || 0) + w); a.timeScale = ts; return a; };
  const sp = Math.hypot(c.vx, c.vz), fwd = c.vx * Math.sin(c.yaw) + c.vz * Math.cos(c.yaw), dir = fwd < -.4 ? -1 : 1;
  m.rig.position.y = 0;
  if (!c.alive) { const a = set('full', 'Death01'); if (!m.dead) { m.dead = true; a.reset(); a.setLoop(THREE.LoopOnce); a.clampWhenFinished = true; a.w = .6; } }
  else if (c.state === 'fall') { set('full', 'Swim_Fwd_Loop', 1, .6); m.rig.position.y = .6; }
  else if (c.state === 'chute') set('full', 'Swim_Idle_Loop', 1, .7);
  else if (c.downed) set('full', 'Swim_Fwd_Loop', 1, sp > .2 ? 1.1 : .12);
  else if (c.swim) { set('full', sp > .6 ? 'Swim_Fwd_Loop' : 'Swim_Idle_Loop'); m.rig.position.y = sp > .6 ? 1.05 : .1; }
  else if (healing && sp < .8) set('full', 'Fixing_Kneeling');
  else if (m.airT > .18) set('full', 'Jump_Loop');
  else {
    const lo = c.crouch ? (sp < .4 ? 'Crouch_Idle_Loop' : 'Crouch_Fwd_Loop') : sp < .4 ? 'Idle_Loop' : sp < 3.3 ? 'Walk_Loop' : sp < 5.6 ? 'Jog_Fwd_Loop' : 'Sprint_Loop';
    const nom = { Crouch_Fwd_Loop: 1.7, Walk_Loop: 1.55, Jog_Fwd_Loop: 3.9, Sprint_Loop: 6.3 }[lo], ts = nom ? dir * clamp(sp / nom, .5, 1.6) : 1;
    const gun = c.wid && c.wid !== 'fist' && m.gun.visible;
    if (!gun) {
      if (c.punchT > 0) { set('lo', lo, 1, ts); const a = set('up', 'Punch_Jab', 1, 1.6); if (!m.punch) { m.punch = true; a.reset(); a.setLoop(THREE.LoopOnce); a.clampWhenFinished = true; } }
      else { m.punch = false; set('full', lo, 1, ts); }
    } else if (reloading) {
      set('lo', lo, 1, ts); const a = set('up', 'Pistol_Reload', 1, 1.67 / (WEAP[c.wid].reload || 2)); if (!m.reload) { m.reload = true; a.reset(); a.setLoop(THREE.LoopOnce); a.clampWhenFinished = true; }
    } else {
      m.reload = false;
      const raised = (c === me ? aiming() : c.netAim || (c.ai && c.ai.mode === 'fight')) || now - (c.lastShot || -9) < 2;
      if (lo === 'Sprint_Loop' && !raised) set('full', lo, 1, ts);
      else {
        set('lo', lo, 1, ts);
        if (raised) { const p = c.pitch || 0, up = clamp(p / .75, 0, 1), dn = clamp(-p / .75, 0, 1); set('up', 'Pistol_Aim_Neutral', 1 - up - dn); if (up) set('up', 'Pistol_Aim_Up', up); if (dn) set('up', 'Pistol_Aim_Down', dn); }
        else set('up', 'Pistol_Aim_Down'); // low ready
      }
    }
  }
  if (c.alive) m.dead = false;
  const k = Math.min(1, t * 11);
  for (const a of m.acts.values()) { const w = tg.get(a) || 0; a.w += (w - a.w) * k; if (a.w < .002 && w === 0) a.w = 0; a.setEffectiveWeight(a.w); }
  m.mixer.update(t);
  if (c.recoilT > 0 && m.gun.visible) m.gun.position.z = -c.recoilT * .45; else m.gun.position.z = 0;
}

// ================= particles, tracers, flashes =================
function Particles(n, color, additive, grow, grav, drag) {
  const geo = new THREE.BufferGeometry(), pos = new Float32Array(n * 3), sz = new Float32Array(n), al = new Float32Array(n);
  const pa = new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage), sa = new THREE.BufferAttribute(sz, 1).setUsage(THREE.DynamicDrawUsage), aa = new THREE.BufferAttribute(al, 1).setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('position', pa); geo.setAttribute('aSize', sa); geo.setAttribute('aAlpha', aa);
  const mat = new THREE.ShaderMaterial({ uniforms: { color: { value: color }, scale: { value: 400 } }, transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    vertexShader: 'attribute float aSize; attribute float aAlpha; uniform float scale; varying float vA; void main(){ vA=aAlpha; vec4 mv=modelViewMatrix*vec4(position,1.); gl_PointSize=aSize*scale/max(-mv.z,.1); gl_Position=projectionMatrix*mv; }',
    fragmentShader: 'uniform vec3 color; varying float vA; void main(){ float d=length(gl_PointCoord-.5); float a=smoothstep(.5,.0,d)*vA; if(a<.01) discard; gl_FragColor=vec4(color,a); }' });
  const pts = new THREE.Points(geo, mat); pts.frustumCulled = false; scene.add(pts);
  const v = new Float32Array(n * 3), life = new Float32Array(n), max = new Float32Array(n).fill(1), s0 = new Float32Array(n); let head = 0, alive = 0;
  return { mat,
    add(x, y, z, vx, vy, vz, l, s) { const i = head; head = (head + 1) % n; pos[i * 3] = x; pos[i * 3 + 1] = y; pos[i * 3 + 2] = z; v[i * 3] = vx; v[i * 3 + 1] = vy; v[i * 3 + 2] = vz; life[i] = max[i] = l; s0[i] = s; alive = 1; },
    update(dt) { if (!alive) return; let any = 0;
      for (let i = 0; i < n; i++) { if (life[i] <= 0) { al[i] = 0; continue; } any = 1; life[i] -= dt; const k = 1 - Math.max(0, life[i]) / max[i];
        v[i * 3 + 1] -= grav * dt; const dr = Math.max(0, 1 - drag * dt); v[i * 3] *= dr; v[i * 3 + 1] *= dr; v[i * 3 + 2] *= dr;
        pos[i * 3] += v[i * 3] * dt; pos[i * 3 + 1] += v[i * 3 + 1] * dt; pos[i * 3 + 2] += v[i * 3 + 2] * dt;
        sz[i] = s0[i] * (1 + k * grow); al[i] = grow > 0 ? (1 - k) * Math.min(1, k * 8) * .6 : 1 - k; }
      alive = any; pa.needsUpdate = sa.needsUpdate = aa.needsUpdate = true; } };
}
const dust = Particles(300, new THREE.Vector3(.55, .5, .42), false, 4, -.3, 2.5);
const sparks = Particles(200, new THREE.Vector3(6, 3.5, 1.2), true, 0, 14, .8);
const blood = Particles(200, new THREE.Vector3(.35, .03, .03), false, 2, 6, 2);
const splash = Particles(150, new THREE.Vector3(.8, .9, .95), false, 2, 12, 1);
const TR = 48, trMesh = [];
{
  const g = new THREE.BoxGeometry(1, 1, 1); g.translate(0, 0, .5);
  const mt = new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 3.6, 1.6), toneMapped: false, transparent: true, opacity: .85, blending: THREE.AdditiveBlending, depthWrite: false });
  for (let i = 0; i < TR; i++) { const m = new THREE.Mesh(g, mt); m.visible = false; m.frustumCulled = false; scene.add(m); trMesh.push({ m, t: 0 }); }
}
let trHead = 0;
function tracer(x0, y0, z0, x1, y1, z1) {
  const t = trMesh[trHead]; trHead = (trHead + 1) % TR; const len = Math.hypot(x1 - x0, y1 - y0, z1 - z0); if (len < 1) return;
  const f = MR(.15, .45); t.m.position.set(x0 + (x1 - x0) * f, y0 + (y1 - y0) * f, z0 + (z1 - z0) * f); t.m.lookAt(x1, y1, z1);
  t.m.scale.set(.03, .03, Math.min(len * (1 - f), MR(6, 14))); t.m.visible = true; t.t = .05;
}
const flashMat = new THREE.MeshBasicMaterial({ map: radialT, color: new THREE.Color(6, 3.5, 1.2), toneMapped: false, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
const flashG = new THREE.PlaneGeometry(.5, .5);
const flashLight = new THREE.PointLight(0xffb060, 0, 14, 2); scene.add(flashLight);
function muzzle(c) {
  if (!c.m.gun.visible || !c.m.rig.visible) return; if (!c.flash) { c.flash = new THREE.Group(); const a = new THREE.Mesh(flashG, flashMat), b = new THREE.Mesh(flashG, flashMat); b.rotation.y = Math.PI / 2; c.flash.add(a, b); c.m.mount.add(c.flash); }
  c.flash.position.set(0, gunGeos[c.wid] && gunGeos[c.wid].fy != null ? gunGeos[c.wid].fy : .05, gunGeos[c.wid] ? gunGeos[c.wid].m + .05 : .5); c.flash.visible = true; c.flash.rotation.z = Math.random() * 3; c.flashT = .04;
  if (c === me) { flashLight.intensity = 3; c.m.mount.getWorldPosition(flashLight.position); }
}
// damage numbers
const numsEl = $('nums'), nums = [];
for (let i = 0; i < 14; i++) { const s = document.createElement('span'); s.hidden = true; numsEl.appendChild(s); nums.push({ el: s, t: 0, p: new THREE.Vector3() }); }
let numHead = 0;
function dmgNum(x, y, z, v, head) { const n = nums[numHead]; numHead = (numHead + 1) % nums.length; n.p.set(x, y, z); n.t = .9; n.el.textContent = Math.round(v); n.el.className = head ? 'hd' : ''; n.el.hidden = false; }

// ================= zone =================
const PHASES = [{ w: 80, s: 45, r: 430, dps: 1 }, { w: 60, s: 40, r: 260, dps: 2 }, { w: 50, s: 35, r: 150, dps: 4 }, { w: 40, s: 30, r: 80, dps: 7 }, { w: 30, s: 25, r: 35, dps: 10 }, { w: 20, s: 20, r: 0, dps: 15 }];
const zone = { ph: 0, mode: 'wait', t: 0, cx: 0, cz: 0, r: 950, ox: 0, oz: 0, or: 950, nx: 0, nz: 0, nr: 430, dps: .5 };
const zoneMesh = new THREE.Mesh((() => { const g = new THREE.CylinderGeometry(1, 1, 1, 160, 1, true); g.translate(0, .5, 0); return g; })(), new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { uTime },
  vertexShader: 'varying vec3 vW; varying float vY; void main(){ vY=position.y; vec4 w=modelMatrix*vec4(position,1.); vW=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }',
  fragmentShader: 'uniform float uTime; varying vec3 vW; varying float vY; void main(){ float s=fract(vW.y*.08-uTime*.25); float a=.16+.18*smoothstep(.85,1.,s); a*=1.-smoothstep(.55,1.,vY); gl_FragColor=vec4(.3,.6,1.,a); }'
}));
zoneMesh.frustumCulled = false; zoneMesh.position.y = -60; scene.add(zoneMesh);
function pickNext() {
  const P = PHASES[zone.ph]; if (!P) return; const room = Math.max(0, zone.r - P.r);
  for (let k = 0; k < 40; k++) { const a = Math.random() * 6.28, d = Math.sqrt(Math.random()) * Math.min(room, zone.ph === 0 ? 260 : room); const x = zone.cx + Math.cos(a) * d, z = zone.cz + Math.sin(a) * d; if (terrainH(x, z) > 1 || k === 39) { zone.nx = x; zone.nz = z; break; } }
  zone.nr = P.r;
}
function zoneUpdate(dt) {
  const P = PHASES[zone.ph]; if (!P) return; zone.t += dt;
  if (zone.mode === 'wait') { if (zone.t >= P.w) { zone.mode = 'shrink'; zone.t = 0; zone.ox = zone.cx; zone.oz = zone.cz; zone.or = zone.r; zone.dps = P.dps; } }
  else { const k = Math.min(1, zone.t / P.s); zone.cx = lerp(zone.ox, zone.nx, k); zone.cz = lerp(zone.oz, zone.nz, k); zone.r = lerp(zone.or, zone.nr, k);
    if (k >= 1) { zone.ph++; zone.mode = 'wait'; zone.t = 0; pickNext(); } }
}
const zoneLeft = () => { const P = PHASES[zone.ph]; if (!P) return 0; return zone.mode === 'wait' ? P.w - zone.t : P.s - zone.t; };

// ================= plane =================
const plane = (() => {
  const g = new THREE.Group(), mt = new THREE.MeshStandardMaterial({ color: lin(0x8c9496), metalness: .5, roughness: .45 }), dk = new THREE.MeshStandardMaterial({ color: lin(0x2b3035), roughness: .6 });
  const fus = new THREE.Mesh(new THREE.CylinderGeometry(2.3, 1.6, 28, 16).rotateX(Math.PI / 2), mt); g.add(fus);
  const nose = new THREE.Mesh(new THREE.SphereGeometry(2.3, 16, 10), mt); nose.position.z = 14; nose.scale.z = 1.4; g.add(nose);
  const wing = new THREE.Mesh(new THREE.BoxGeometry(40, .5, 5), mt); wing.position.set(0, 1, 2); g.add(wing);
  const tail = new THREE.Mesh(new THREE.BoxGeometry(12, .4, 3), mt); tail.position.set(0, 1, -13); g.add(tail);
  const fin = new THREE.Mesh(new THREE.BoxGeometry(.4, 6, 4), mt); fin.position.set(0, 4, -13); g.add(fin);
  const props = [];
  for (const x of [-12, -6, 6, 12]) { const e = new THREE.Mesh(new THREE.CylinderGeometry(.9, .9, 4, 12).rotateX(Math.PI / 2), dk); e.position.set(x, .5, 4); g.add(e); const p = new THREE.Mesh(new THREE.BoxGeometry(5, .3, .1), dk); p.position.set(x, .5, 6.1); g.add(p); props.push(p); }
  g.traverse(o => { if (o.isMesh) o.castShadow = true; }); g.visible = false; scene.add(g);
  return { g, props, ax: 0, az: 0, bx: 0, bz: 0, y: 290, speed: 85, t0: 0, len: 1, active: false,
    pos(t) { const k = clamp(t * this.speed / this.len, 0, 1); return [lerp(this.ax, this.bx, k), lerp(this.az, this.bz, k), k]; } };
})();

// ================= characters =================
const chars = []; let me = null; let scoped = false;
const BOT_NAMES = ['Llop', 'Kira', 'Tòfol', 'Neus_77', 'Rocaferm', 'Mixa', 'Pau.exe', 'Bruixa', 'Garrí', 'Senglar', 'Iris', 'Nil_F', 'Txema', 'Gavina', 'Roc', 'Marina', 'Xènia', 'Cargol', 'Bombó', 'Pixel', 'Duna', 'Teix', 'Ona', 'Àlex_R', 'Sergi', 'Merla', 'Fura', 'Brut', 'Laia_K', 'Gripau', 'Ventura', 'Saig', 'Albi', 'Ferro', 'Cuca', 'Martí', 'Zenit', 'Rusc', 'Teia', 'Boira', 'Escorpí', 'Nyu', 'Vesper', 'Trons', 'Gerd', 'Pruna', 'Xiscu', 'Lince', 'Mora', 'Quim', 'Raig', 'Sorra', 'Tempesta', 'Uri', 'Vela', 'Xop', 'Zuri', 'Arç', 'Bàlsam', 'Corb'];
function newChar(id, name, real, look) {
  return { id, name, real, look, m: makeHuman(look), x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, yaw: 0, pitch: 0, hp: 100, alive: true, downed: false, bleed: 0, helmet: 0, vest: 0,
    slots: [null, null, null], cur: -1, wid: 'fist', ammo: { '9mm': 0, '5.56': 0, '12': 0, '7.62': 0 }, band: 0, kit: 0, state: 'plane', onGround: false, crouch: false, swim: false,
    headY: 1.62, kills: 0, dmg: 0, phase: 0, lastShot: 0, reloadT: 0, healT: 0, punchT: 0, recoilT: 0, hittable: false, visible: true, place: 0, ai: null, tx: 0, ty: 0, tz: 0 };
}
function randomLook(i) { // deterministic per roster slot, so every peer sees the same people
  const h = k => hash2(i * 31 + k, k * 17 + 5), P = (a, k) => a[Math.floor(h(k) * a.length) % a.length], fem = h(1) < .45;
  return { shirt: SHIRTS[i % SHIRTS.length], pants: PANTS[(i * 7) % PANTS.length], skin: SKINS[(i * 3) % SKINS.length], hair: HAIRS[(i * 5) % HAIRS.length], chute: [0xff8a1f, 0x42d9ff, 0xffd23a, 0xe0e0e0, 0x8a3ab9][i % 5],
    fem, hairStyle: P(fem ? HAIRS_F : HAIRS_M, 2), beard: !fem && h(3) < .3, hairT: P(OUT.hair, 4), skinT: P(OUT.skin, 6), boots: P(OUT.boots, 7), glove: P(OUT.glove, 8), shirtM: P(OUT.shirt, 9), pantsM: P(OUT.pants, 10) };
}
const cw = c => c.cur >= 0 && c.slots[c.cur] ? c.slots[c.cur] : null;
function updHeadY(c) { c.headY = c.downed ? .45 : c.crouch ? 1.2 : c.m && c.m.model ? 1.69 : 1.62; c.hittable = c.alive && (c.state === 'ground'); }

// ================= loot =================
const loot = new Map(); let lootSeq = 1;
const LOOT_GEO = {
  ammo: (() => { const g = new THREE.BoxGeometry(.32, .2, .22); g.translate(0, .1, 0); return g; })(),
  band: (() => { const g = new THREE.CylinderGeometry(.08, .08, .14, 10); g.rotateZ(Math.PI / 2); g.translate(0, .08, 0); return g; })(),
  kit: (() => { const g = new THREE.BoxGeometry(.36, .14, .26); g.translate(0, .07, 0); return g; })(),
  vest: (() => { const g = new THREE.BoxGeometry(.5, .14, .4); g.translate(0, .07, 0); return g; })(),
  helm: (() => { const g = new THREE.SphereGeometry(.17, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2); return g; })()
};
const AMMO_COL = { '9mm': 0xd9b63a, '5.56': 0x4f8a3a, '12': 0xb23a2a, '7.62': 0x3a5aa0 };
const LOOT_MAT = { ammo: {}, band: new THREE.MeshStandardMaterial({ color: lin(0xf2ede2), roughness: .9 }), kit: new THREE.MeshStandardMaterial({ color: lin(0xe9e9e9), roughness: .5, emissive: lin(0x330000) }), vest1: MAT.gear, vest2: MAT.vest2, helm1: MAT.gear, helm2: MAT.vest2 };
for (const a of AMMO_TYPES) LOOT_MAT.ammo[a] = new THREE.MeshStandardMaterial({ color: lin(AMMO_COL[a]), roughness: .6, metalness: .2 });
const LOOT_NAME = it => it.k === 'w' ? WEAP[it.s].name : it.k === 'a' ? 'Munició ' + it.s + ' ×' + it.n : it.k === 'h' ? (it.s === 'kit' ? 'Farmaciola' : 'Bena ×' + it.n) : it.k === 'v' ? 'Armilla nivell ' + it.s : 'Casc nivell ' + it.s;
function lootMesh(it) {
  let m;
  if (it.k === 'w') { m = new THREE.Mesh(gunGeos[it.s].g, gunMat); m.rotation.set(0, Math.random() * 6, Math.PI / 2); m.position.y = .05; const g = new THREE.Group(); g.add(m); m = g; }
  else if (it.k === 'a') m = new THREE.Mesh(LOOT_GEO.ammo, LOOT_MAT.ammo[it.s]);
  else if (it.k === 'h') m = new THREE.Mesh(LOOT_GEO[it.s], LOOT_MAT[it.s]);
  else if (it.k === 'v') m = new THREE.Mesh(LOOT_GEO.vest, LOOT_MAT['vest' + it.s]);
  else m = new THREE.Mesh(LOOT_GEO.helm, LOOT_MAT['helm' + it.s]);
  m.position.set(it.x, it.y + .02, it.z); if (it.k !== 'w') m.rotation.y = Math.random() * 6;
  m.traverse(o => { if (o.isMesh) o.castShadow = true; }); m.visible = false; scene.add(m); return m;
}
function addLoot(it) { if (!it.id) it.id = lootSeq++; else lootSeq = Math.max(lootSeq, it.id + 1); it.mesh = lootMesh(it); loot.set(it.id, it); return it; }
function removeLoot(id) { const it = loot.get(id); if (!it) return null; scene.remove(it.mesh); loot.delete(id); return it; }
function rollItem() {
  const r = Math.random();
  if (r < .28) { const w = mpick(['p9', 'p9', 'smg', 'smg', 'ar', 'ar', 'ar', 'sg', 'sr']); return { k: 'w', s: w, n: 1 }; }
  if (r < .62) { const a = mpick(['9mm', '9mm', '5.56', '5.56', '5.56', '12', '7.62']); return { k: 'a', s: a, n: a === '12' ? 10 : a === '7.62' ? 10 : 30 }; }
  if (r < .8) return Math.random() < .7 ? { k: 'h', s: 'band', n: 3 } : { k: 'h', s: 'kit', n: 1 };
  if (r < .9) return { k: 'v', s: Math.random() < .7 ? 1 : 2, n: 1 };
  return { k: 'm', s: Math.random() < .7 ? 1 : 2, n: 1 };
}
function genLoot() {
  const out = [];
  for (const p of lootPts) { const it = rollItem(); it.x = p[0]; it.y = p[1]; it.z = p[2]; out.push(it);
    if (it.k === 'w' && WEAP[it.s].ammo) { const a = WEAP[it.s].ammo; out.push({ k: 'a', s: a, n: a === '12' || a === '7.62' ? 10 : 30, x: p[0] + MR(-.6, .6), y: p[1], z: p[2] + MR(-.6, .6) }); } }
  return out;
}
function dropDeathLoot(c) {
  const out = []; let a = 0; const put = it => { it.x = c.x + Math.cos(a) * .9; it.z = c.z + Math.sin(a) * .9; it.y = groundAt(it.x, it.z, c.y + .5); a += 1.1; out.push(it); };
  for (const s of c.slots) if (s) put({ k: 'w', s: s.id, n: 1 });
  if (!c.real && c.wid !== 'fist' && !c.slots.some(Boolean)) put({ k: 'w', s: c.wid, n: 1 });
  for (const t of AMMO_TYPES) if (c.ammo[t] > 0) put({ k: 'a', s: t, n: c.ammo[t] });
  if (!c.real && c.wid !== 'fist') put({ k: 'a', s: WEAP[c.wid].ammo, n: 30 });
  if (c.kit > 0) put({ k: 'h', s: 'kit', n: c.kit }); if (c.band > 0) put({ k: 'h', s: 'band', n: c.band });
  if (c.vest) put({ k: 'v', s: c.vest, n: 1 }); if (c.helmet) put({ k: 'm', s: c.helmet, n: 1 });
  return out;
}
function applyItem(c, it) { // returns item to drop (swapped weapon) or null
  if (it.k === 'a') c.ammo[it.s] += it.n;
  else if (it.k === 'h') { if (it.s === 'kit') c.kit += it.n; else c.band += it.n; }
  else if (it.k === 'v') c.vest = Math.max(c.vest, it.s);
  else if (it.k === 'm') c.helmet = Math.max(c.helmet, it.s);
  else if (it.k === 'w') {
    const w = WEAP[it.s]; let slot = w.slot === 2 ? 2 : (!c.slots[0] ? 0 : !c.slots[1] ? 1 : (c.cur === 0 || c.cur === 1 ? c.cur : 0));
    const old = c.slots[slot]; c.slots[slot] = { id: it.s, mag: c.real ? 0 : w.mag };
    if (c.real) { const need = w.mag, have = c.ammo[w.ammo], take = Math.min(need, have); c.slots[slot].mag = take; c.ammo[w.ammo] -= take; }
    c.cur = slot; c.wid = it.s;
    if (old) { if (c.real) c.ammo[WEAP[old.id].ammo] += old.mag; return { k: 'w', s: old.id, n: 1 }; }
  }
  return null;
}
const better = (c, it) => it.k === 'a' || it.k === 'h' || (it.k === 'v' && it.s > c.vest) || (it.k === 'm' && it.s > c.helmet);

// ================= audio =================
let AC = null, master = null, noiseBuf = null, planeSnd = null, windSnd = null;
function initAudio() {
  if (AC) { if (AC.state === 'suspended') AC.resume(); return; }
  try {
    AC = new (window.AudioContext || window.webkitAudioContext)(); master = AC.createGain(); master.gain.value = .8; master.connect(AC.destination);
    noiseBuf = AC.createBuffer(1, AC.sampleRate * 2, AC.sampleRate); const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const loopN = (type, f) => { const s = AC.createBufferSource(); s.buffer = noiseBuf; s.loop = true; const fl = AC.createBiquadFilter(); fl.type = type; fl.frequency.value = f; const g = AC.createGain(); g.gain.value = 0; s.connect(fl).connect(g).connect(master); s.start(); return g; };
    windSnd = loopN('lowpass', 700);
    const o1 = AC.createOscillator(), o2 = AC.createOscillator(); o1.type = o2.type = 'sawtooth'; o1.frequency.value = 62; o2.frequency.value = 64.5;
    const f = AC.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 380; planeSnd = AC.createGain(); planeSnd.gain.value = 0; o1.connect(f); o2.connect(f); f.connect(planeSnd).connect(master); o1.start(); o2.start();
  } catch (e) { AC = null; }
}
let sndBudget = 0;
function sndShot(wid, x, y, z) {
  if (!AC || sndBudget > 10) return; const w = WEAP[wid]; if (!w || !w.snd) return;
  const d = Math.hypot(x - camera.position.x, y - camera.position.y, z - camera.position.z); if (d > 600) return; sndBudget++;
  const t = AC.currentTime, [fq, dec, vol] = w.snd, near = 1 / (1 + d / 25);
  const s = AC.createBufferSource(); s.buffer = noiseBuf; s.playbackRate.value = .8 + Math.random() * .3;
  const fl = AC.createBiquadFilter(); fl.type = 'lowpass'; fl.frequency.value = lerp(500, fq * 2.5, near);
  const g = AC.createGain(); g.gain.setValueAtTime(vol * Math.max(.04, near), t); g.gain.exponentialRampToValueAtTime(.001, t + dec * (1 + d / 120));
  let node = s.connect(fl).connect(g);
  if (AC.createStereoPanner) { const p = AC.createStereoPanner(); const ang = Math.atan2(x - camera.position.x, z - camera.position.z); const right = new THREE.Vector3(); camera.getWorldDirection(right); const cy = Math.atan2(right.x, right.z); p.pan.value = clamp(-Math.sin(ang - cy), -1, 1) * .8; node = node.connect(p); }
  node.connect(master); s.start(t); s.stop(t + 1.2);
  if (d < 60) { const o = AC.createOscillator(); o.frequency.setValueAtTime(120, t); o.frequency.exponentialRampToValueAtTime(40, t + .15); const og = AC.createGain(); og.gain.setValueAtTime(vol * .6 * near, t); og.gain.exponentialRampToValueAtTime(.001, t + .18); o.connect(og).connect(master); o.start(t); o.stop(t + .2); }
}
function sndTick(f = 1800, v = .12, d = .05) { if (!AC) return; const t = AC.currentTime, o = AC.createOscillator(), g = AC.createGain(); o.type = 'square'; o.frequency.value = f; g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(.001, t + d); o.connect(g).connect(master); o.start(t); o.stop(t + d + .02); }
function sndStep(v) { if (!AC) return; const t = AC.currentTime, s = AC.createBufferSource(); s.buffer = noiseBuf; const f = AC.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 500; const g = AC.createGain(); g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(.001, t + .08); s.connect(f).connect(g).connect(master); s.start(t, Math.random()); s.stop(t + .1); }

// ================= network =================
const NET = { mode: 'solo', peer: null, conns: new Map(), host: null, pid: 0, lobby: [], started: false };
const hasPeer = !!window.Peer;
function send(conn, msg) { try { if (conn && conn.open) conn.send(msg); } catch (e) {} }
function bcast(msg, except) { for (const [, p] of NET.conns) if (p.conn !== except) send(p.conn, msg); }
function toHost(msg) { if (NET.mode === 'client') send(NET.host, msg); else hostMsg(msg, null); }
function connOf(pid) { for (const [, p] of NET.conns) if (p.pid === pid) return p.conn; return null; }
function genCode() { const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; let s = ''; for (let i = 0; i < 5; i++) s += A[Math.floor(Math.random() * A.length)]; return s; }
function lobbyRender() {
  const ul = $('plist'); ul.textContent = '';
  for (const p of NET.lobby) { const li = document.createElement('li'); const a = document.createElement('span'); a.textContent = p.name + (p.pid === NET.pid ? ' (tu)' : ''); const b = document.createElement('span'); b.className = 'small'; b.textContent = p.pid === 0 ? 'Amfitrió' : 'Connectat'; li.append(a, b); ul.appendChild(li); }
  $('lobbyMsg').textContent = NET.mode === 'host' ? NET.lobby.length + ' de 10 jugadors. Comparteix el codi amb els teus amics.' : "Esperant que l'amfitrió comenci la partida…";
}
function startHost() {
  initAudio(); const code = genCode(); NET.mode = 'host'; NET.pid = 0; NET.lobby = [{ pid: 0, name: myName() }]; NET.nextPid = 1;
  $('lobby').hidden = false; $('roomCode').textContent = '·····'; $('lobbyRole').textContent = 'Codi de la sala'; $('start').hidden = false; $('lobbyMsg').textContent = 'Creant la sala…';
  const peer = NET.peer = new Peer('illazero-' + code);
  peer.on('open', () => { NET.lobby[0].peer = peer.id; $('roomCode').textContent = code; lobbyRender(); voice.attachPeer(peer); });
  peer.on('error', e => { $('lobbyMsg').textContent = 'Error de connexió: ' + (e.type || e) + '. Torna-ho a provar.'; });
  peer.on('connection', conn => {
    conn.on('data', d => hostMsg(d, conn));
    conn.on('close', () => { const p = NET.conns.get(conn.peer); if (!p) return; NET.conns.delete(conn.peer); NET.lobby = NET.lobby.filter(x => x.pid !== p.pid); if (!NET.started) { lobbyRender(); bcast({ t: 'lobby', players: NET.lobby }); } else { const c = chars.find(c => c.real && c.pid === p.pid); if (c && c.alive) { c.alive = false; c.hittable = false; c.visible = false; feed(c.name + " s'ha desconnectat"); bcast({ t: 'feed', s: c.name + " s'ha desconnectat" }); checkEnd(); } } });
  });
}
function startJoin() {
  const code = $('code').value.trim().toUpperCase(); if (code.length < 4) { $('lobby').hidden = false; $('lobbyMsg').textContent = 'Escriu el codi de 5 lletres de la sala.'; return; }
  initAudio(); NET.mode = 'client'; $('lobby').hidden = false; $('start').hidden = true; $('roomCode').textContent = code; $('lobbyRole').textContent = 'Connectant a la sala'; $('lobbyMsg').textContent = 'Connectant…';
  const peer = NET.peer = new Peer();
  peer.on('open', () => {
    voice.attachPeer(peer);
    const conn = NET.host = peer.connect('illazero-' + code, { reliable: true });
    conn.on('open', () => send(conn, { t: 'hello', name: myName(), peer: peer.id }));
    conn.on('data', clientMsg);
    conn.on('close', () => { if (state === 'play' || NET.started) { showMsg("L'amfitrió s'ha desconnectat", 'La partida ha acabat'); setTimeout(() => location.reload(), 3000); } else $('lobbyMsg').textContent = "S'ha tancat la connexió amb la sala."; });
  });
  peer.on('error', e => { $('lobbyMsg').textContent = e.type === 'peer-unavailable' ? "No s'ha trobat cap sala amb aquest codi." : 'Error de connexió: ' + (e.type || e); });
}
function hostMsg(d, conn) {
  if (!d || typeof d !== 'object') return;
  const p = conn ? NET.conns.get(conn.peer) : null;
  if (d.t === 'hello' && conn) {
    if (NET.started || NET.lobby.length >= 10) { send(conn, { t: 'full' }); setTimeout(() => conn.close(), 500); return; }
    const pid = NET.nextPid++; NET.conns.set(conn.peer, { conn, pid, peer: String(d.peer || conn.peer) }); NET.lobby.push({ pid, name: String(d.name || 'Jugador').slice(0, 14), peer: String(d.peer || conn.peer) });
    send(conn, { t: 'welcome', pid }); bcast({ t: 'lobby', players: NET.lobby }); lobbyRender(); return;
  }
  if (!NET.started) return;
  const c = p ? chars.find(c => c.real && c.pid === p.pid) : me;
  if (!c) return;
  switch (d.t) {
    case 'st': if (Array.isArray(d.s) && c !== me) applyState(c, d.s); break;
    case 'hit': { const v = chars[d.id | 0]; if (v && !v.real) damage(v, +d.dmg || 0, d.part === 'head' ? 'head' : 'body', c, WEAP[d.w] ? d.w : 'p9'); break; }
    case 'shot': if (conn) { bcast({ t: 'shot', a: d.a, by: c.id }, conn); showShot(d.a, c); } break;
    case 'pick': { const it = loot.get(d.id | 0); if (!it) { send(conn, { t: 'deny', id: d.id }); break; } removeLoot(it.id); bcast({ t: 'lootRm', id: it.id }); if (conn) send(conn, { t: 'grant', it: strip(it) }); break; }
    case 'drop': { if (!d.it) break; const it = addLoot({ k: d.it.k, s: d.it.s, n: d.it.n | 0, x: +d.it.x, y: +d.it.y, z: +d.it.z }); bcast({ t: 'lootAdd', items: [strip(it)] }); break; }
    case 'down': if (c !== me) { c.downed = true; c.hp = 100; } feedAll(c.name + ' està ferit greu' + (d.by ? ' (' + d.by + ')' : '')); break;
    case 'dead': if (c !== me) { c.alive = false; c.hittable = false; c.place = aliveCount(); } feedAll(c.name + ' ha estat eliminat' + (d.by ? ' per ' + d.by : '')); if (Array.isArray(d.drop)) { const items = d.drop.slice(0, 20).map(x => addLoot({ k: x.k, s: x.s, n: x.n | 0, x: +x.x, y: +x.y, z: +x.z })); bcast({ t: 'lootAdd', items: items.map(strip) }); } checkEnd(); break;
    case 'revive': { const tgt = chars[d.id | 0]; if (!tgt || !tgt.real) break; if (tgt === me) gotRevived(); else send(connOf(tgt.pid), { t: 'revived' }); feedAll(c.name + ' ha reanimat ' + tgt.name); break; }
  }
}
const strip = it => ({ id: it.id, k: it.k, s: it.s, n: it.n, x: +it.x.toFixed(2), y: +it.y.toFixed(2), z: +it.z.toFixed(2) });
function clientMsg(d) {
  if (!d || typeof d !== 'object') return;
  switch (d.t) {
    case 'welcome': NET.pid = d.pid | 0; $('lobbyRole').textContent = 'Connectat a la sala'; break;
    case 'full': $('lobbyMsg').textContent = 'La sala és plena o la partida ja ha començat.'; break;
    case 'lobby': NET.lobby = Array.isArray(d.players) ? d.players : []; lobbyRender(); voice.syncPeers(); break;
    case 'start': beginMatch(d); break;
    case 'snap': applySnap(d); break;
    case 'shot': { const c = chars[d.by | 0]; if (c && c !== me) showShot(d.a, c); break; }
    case 'bshots': if (Array.isArray(d.a)) for (const s of d.a) { const c = chars[s[0] | 0]; if (c) showShot(s.slice(1), c); } break;
    case 'dmg': hurtMe(+d.amt || 0, d.part, d.by, d.fx, d.fz); break;
    case 'grant': if (d.it) { pendingPick.delete(d.it.id); const it = removeLoot(d.it.id); gainItem(d.it); } break;
    case 'deny': pendingPick.delete(d.id); break;
    case 'lootRm': removeLoot(d.id | 0); break;
    case 'lootAdd': if (Array.isArray(d.items)) for (const x of d.items) if (!loot.has(x.id)) addLoot(x); break;
    case 'feed': feed(String(d.s)); break;
    case 'revived': gotRevived(); break;
    case 'end': endMatch(!!d.win); break;
  }
}
function feedAll(s) { feed(s); bcast({ t: 'feed', s }); }
const myName = () => ($('name').value.trim() || 'Jugador').slice(0, 14);

// state packing: [x,y,z,yaw,pitch,flags,widIdx,hp,helmet,vest,state]
const STATES = ['plane', 'fall', 'chute', 'ground'];
function packState(c) { return [Math.round(c.x * 100) / 100, Math.round(c.y * 100) / 100, Math.round(c.z * 100) / 100, Math.round(c.yaw * 100) / 100, Math.round(c.pitch * 100) / 100, (c.crouch ? 1 : 0) | (c.alive ? 0 : 2) | (c.downed ? 4 : 0) | (c.swim ? 8 : 0) | (c.reloadT > 0 ? 16 : 0) | (c.healT > 0 ? 32 : 0) | ((c === me ? aiming() : c.ai && c.ai.mode === 'fight') ? 64 : 0), WIDS.indexOf(c.wid), Math.round(c.hp), c.helmet, c.vest, STATES.indexOf(c.state)]; }
function applyState(c, s) {
  c.tx = +s[0]; c.ty = +s[1]; c.tz = +s[2]; c.tyaw = +s[3]; c.pitch = +s[4]; const f = s[5] | 0; c.crouch = !!(f & 1); c.downed = !!(f & 4); c.swim = !!(f & 8); c.netReload = !!(f & 16); c.netHeal = !!(f & 32); c.netAim = !!(f & 64);
  if (f & 2) { if (c.alive) { c.alive = false; } } c.wid = WIDS[s[6] | 0] || 'fist'; c.hp = +s[7]; c.helmet = s[8] | 0; c.vest = s[9] | 0; const st = STATES[s[10] | 0] || 'ground';
  if (c.state !== st && st !== 'plane') { c.x = c.tx; c.y = c.ty; c.z = c.tz; } c.state = st; c.net = true; updHeadY(c);
}
let snapAcc = 0, stAcc = 0;
function hostSnapshot(dt) {
  snapAcc += dt; if (snapAcc < .1 || !NET.conns.size) return; snapAcc = 0;
  const b = [], p = [];
  for (const c of chars) { if (c.real) p.push([c.id, ...packState(c)]); else if (c.alive || (c.deadT || 0) < 1) b.push([c.id, ...packState(c)]); }
  bcast({ t: 'snap', b, p, z: [zone.ph, zone.mode === 'wait' ? 0 : 1, Math.round(zone.t * 10) / 10, Math.round(zone.cx), Math.round(zone.cz), Math.round(zone.r), Math.round(zone.nx), Math.round(zone.nz), zone.nr, Math.round(zone.ox), Math.round(zone.oz), Math.round(zone.or)], al: aliveCount() });
  if (botShots.length) { bcast({ t: 'bshots', a: botShots }); botShots.length = 0; }
}
function applySnap(d) {
  if (Array.isArray(d.b)) for (const s of d.b) { const c = chars[s[0] | 0]; if (c && !c.real) { const was = c.alive; applyState(c, s.slice(1)); if (was && !c.alive) { c.hittable = false; } } }
  if (Array.isArray(d.p)) for (const s of d.p) { const c = chars[s[0] | 0]; if (c && c.real && c !== me) applyState(c, s.slice(1)); }
  if (Array.isArray(d.z)) { const z = d.z; zone.ph = z[0]; zone.mode = z[1] ? 'shrink' : 'wait'; zone.t = z[2]; zone.cx = z[3]; zone.cz = z[4]; zone.r = z[5]; zone.nx = z[6]; zone.nz = z[7]; zone.nr = z[8]; zone.ox = z[9]; zone.oz = z[10]; zone.or = z[11]; zone.dps = (PHASES[Math.max(0, zone.ph - (zone.mode === 'wait' ? 1 : 0))] || PHASES[0]).dps; }
  if (typeof d.al === 'number') netAlive = d.al;
}
let netAlive = 0;

// ================= voice chat =================
const voice = (() => {
  let peer = null, local = null, silent = null, mic = null, talking = false, openMic = false;
  const calls = new Map(), meters = new Map();
  function silentStream() { if (silent) return silent; if (!AC) initAudio(); if (!AC || !AC.createMediaStreamDestination) return null; const d = AC.createMediaStreamDestination(); silent = d.stream; return silent; }
  function stream() { return local || silentStream(); }
  function hookCall(call) {
    calls.set(call.peer, call);
    call.on('stream', rs => {
      let a = document.getElementById('va_' + call.peer); if (!a) { a = document.createElement('audio'); a.id = 'va_' + call.peer; a.autoplay = true; a.playsInline = true; document.body.appendChild(a); }
      a.srcObject = rs; a.play().catch(() => {});
      try { if (AC) { const src = AC.createMediaStreamSource(rs), an = AC.createAnalyser(); an.fftSize = 256; src.connect(an); meters.set(call.peer, { an, buf: new Uint8Array(an.frequencyBinCount) }); } } catch (e) {}
    });
    call.on('close', () => { calls.delete(call.peer); meters.delete(call.peer); });
  }
  return {
    attachPeer(p) { peer = p; p.on('call', call => { const s = stream(); call.answer(s || undefined); hookCall(call); }); },
    syncPeers() { // the peer with the smaller id calls the other
      if (!peer || !peer.id) return; const s = stream(); if (!s) return;
      for (const pl of NET.lobby) { const pidPeer = pl.pid === 0 && NET.host ? NET.host.peer : pl.peer; if (!pidPeer || pidPeer === peer.id || calls.has(pidPeer)) continue; if (peer.id < pidPeer) hookCall(peer.call(pidPeer, s)); }
    },
    hostSync() { if (!peer) return; const s = stream(); if (!s) return; for (const [, p] of NET.conns) if (!calls.has(p.peer) && peer.id < p.peer) hookCall(peer.call(p.peer, s)); },
    async enable() {
      if (local) { this.toggleOpen(); return true; }
      try { initAudio(); local = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }); }
      catch (e) { showMsg('Micròfon no disponible', location.protocol === 'https:' || location.hostname === 'localhost' ? 'Has denegat el permís o no hi ha micròfon' : 'Cal obrir el joc amb https'); return false; }
      mic = local.getAudioTracks()[0]; mic.enabled = false;
      for (const [, call] of calls) { try { const snd = call.peerConnection.getSenders().find(s => s.track && s.track.kind === 'audio'); if (snd) snd.replaceTrack(mic); } catch (e) {} }
      if (NET.mode === 'host') this.hostSync(); else this.syncPeers();
      try { const src = AC.createMediaStreamSource(local), an = AC.createAnalyser(); an.fftSize = 256; src.connect(an); meters.set('me', { an, buf: new Uint8Array(an.frequencyBinCount) }); } catch (e) {}
      $('voiceBtn').hidden = false; $('tTalk').hidden = !isTouch; updBtn(); return true;
    },
    talk(on) { talking = on; if (mic) mic.enabled = on || openMic; updBtn(); },
    toggleOpen() { openMic = !openMic; if (mic) mic.enabled = openMic || talking; updBtn(); },
    level(peerId) { const m = meters.get(peerId); if (!m) return 0; m.an.getByteFrequencyData(m.buf); let s = 0; for (const v of m.buf) s += v; return s / m.buf.length; },
    get on() { return !!local; }, get live() { return !!mic && mic.enabled; }
  };
  function updBtn() { const b = $('voiceBtn'); b.textContent = openMic ? 'Micròfon obert · clic per tancar' : (talking ? 'Parlant…' : 'Veu: T per parlar · clic per obrir'); b.classList.toggle('on', !!mic && mic.enabled); }
})();
$('micLobby').onclick = async () => { if (await voice.enable()) $('micLobby').textContent = 'Micròfon a punt (T per parlar)'; };
$('pMic').onclick = () => voice.enable();
$('voiceBtn').onclick = () => voice.toggleOpen();

// ================= combat =================
const botShots = [];
const _v = new THREE.Vector3();
function spreadDir(dx, dy, dz, s) {
  const ux = -dz, uz = dx, ul = Math.hypot(ux, uz) || 1; const a = gauss() * s, b = gauss() * s;
  let x = dx + ux / ul * a, y = dy + b, z = dz + uz / ul * a; const l = Math.hypot(x, y, z); return [x / l, y / l, z / l];
}
function impactFx(kind, x, y, z, mat) {
  if (kind === 5) { for (let i = 0; i < 8; i++) splash.add(x, .05, z, MR(-1, 1), MR(2, 5), MR(-1, 1), .6, .25); return; }
  if (kind === 3) { for (let i = 0; i < 6; i++) blood.add(x, y, z, MR(-1.5, 1.5), MR(-.5, 1.5), MR(-1.5, 1.5), .4, .2); return; }
  if (kind === 1 && (mat === 'metal')) for (let i = 0; i < 6; i++) sparks.add(x, y, z, MR(-4, 4), MR(0, 5), MR(-4, 4), .25, .08);
  for (let i = 0; i < 4; i++) dust.add(x, y, z, MR(-.8, .8), MR(.3, 1.6), MR(-.8, .8), MR(.5, 1), .25);
}
// fire one trigger pull; returns array of segments for network
function fire(c, ox, oy, oz, dx, dy, dz, spread) {
  const w = WEAP[c.wid], segs = [], pel = w.pellets || 1;
  for (let p = 0; p < pel; p++) {
    const [x, y, z] = spreadDir(dx, dy, dz, spread);
    const h = raycast(ox, oy, oz, x, y, z, w.range, c, true);
    const ex = ox + x * h.d, ey = oy + y * h.d, ez = oz + z * h.d;
    if (h.kind) impactFx(h.kind, ex, ey, ez, h.mat);
    if (h.c) onHit(c, h.c, w.dmg, h.part, c.wid, ex, ey, ez);
    if (p < 3) { segs.push(+ox.toFixed(2), +oy.toFixed(2), +oz.toFixed(2), +ex.toFixed(2), +ey.toFixed(2), +ez.toFixed(2), h.kind); tracer(ox, oy, oz, ex, ey, ez); }
  }
  sndShot(c.wid, ox, oy, oz); muzzle(c); c.recoilT = .08; c.lastShot = now;
  alertBots(ox, oz, c, w.range > 200 ? 160 : 110);
  return segs;
}
function showShot(a, c) {
  if (!Array.isArray(a) || !c) return;
  const wid = WIDS[a[a.length - 1] | 0]; if (wid) c.wid = wid;
  for (let i = 0; i + 6 < a.length; i += 7) { tracer(a[i], a[i + 1], a[i + 2], a[i + 3], a[i + 4], a[i + 5]); if (a[i + 6]) impactFx(a[i + 6], a[i + 3], a[i + 4], a[i + 5], 'x'); }
  sndShot(c.wid, a[0], a[1], a[2]); muzzle(c); c.recoilT = .08;
}
function onHit(shooter, victim, dmg, part, wid, x, y, z) {
  if (shooter === me) { hitMarker(part === 'head'); dmgNum(x, y, z, dmg * (part === 'head' ? (wid === 'sr' ? 2.5 : 2) : 1) * armorK(victim, part), part === 'head'); }
  if (NET.mode === 'client') { if (shooter === me && !victim.real) toHost({ t: 'hit', id: victim.id, dmg, part, w: wid }); return; }
  damage(victim, dmg, part, shooter, wid);
}
function armorK(v, part) { return part === 'head' ? (v.helmet === 2 ? .55 : v.helmet === 1 ? .7 : 1) : (v.vest === 2 ? .6 : v.vest === 1 ? .7 : 1); }
function damage(v, dmg, part, att, wid) { // host authority (bots); routes hits on real players
  if (!v.alive) return;
  if (v.real) {
    if (v === me) hurtMe(dmg, part, att ? att.name : '', att ? att.x : null, att ? att.z : null, wid);
    else send(connOf(v.pid), { t: 'dmg', amt: dmg, part, by: att ? att.name : '', fx: att ? att.x : null, fz: att ? att.z : null, w: wid });
    return;
  }
  const amt = dmg * (part === 'head' ? (wid === 'sr' ? 2.5 : 2) : 1) * armorK(v, part);
  v.hp -= amt; if (att) { att.dmg += amt; if (v.ai && att !== v) { v.ai.target = att; v.ai.seen = now; v.ai.hurtT = now; } }
  if (v.hp <= 0) killBot(v, att, wid);
}
function killBot(v, att, wid) {
  v.alive = false; v.hittable = false; v.hp = 0; v.place = aliveCount() + 1; v.deadT = 0;
  if (att) att.kills++;
  const items = dropDeathLoot(v).map(addLoot); if (NET.mode === 'host') bcast({ t: 'lootAdd', items: items.map(strip) });
  const msg = att ? att.name + ' [' + WEAP[wid || 'fist'].name + '] ' + v.name : v.name + ' ha mort a la zona';
  feedAll(msg);
  checkEnd();
}
function aliveCount() { return chars.filter(c => c.alive).length; }
// local player damage
let hurtFlash = 0; const hurtDirs = [];
function hurtMe(dmg, part, by, fx, fz, wid) {
  if (!me.alive || me.state !== 'ground') return;
  const amt = dmg * (part === 'head' ? (wid === 'sr' ? 2.5 : 2) : 1) * (part === 'zone' ? 1 : armorK(me, part));
  me.hp -= amt; hurtFlash = Math.min(1, hurtFlash + amt / 40); me.lastHurt = now;
  if (fx != null) hurtDirs.push({ a: Math.atan2(fx - me.x, fz - me.z), t: 1.2 });
  if (me.healT > 0) { me.healT = 0; showMsg('Curació interrompuda'); }
  if (me.hp <= 0) {
    if (me.downed) { meDie(by); return; }
    const mates = chars.some(c => c.real && c !== me && c.alive && !c.downed);
    if (mates) { me.downed = true; me.hp = 100; me.bleedBy = by; updHeadY(me); showMsg('Estàs ferit greu', 'Un company et pot reanimar'); toHost({ t: 'down', by }); }
    else meDie(by);
  }
}
function meDie(by) {
  me.alive = false; me.hittable = false; me.downed = false; me.hp = 0; me.place = NET.mode === 'client' ? netAlive : aliveCount() + 1; me.deadT = 0; me.killer = by;
  const drop = dropDeathLoot(me).map(strip); me.slots = [null, null, null]; for (const t of AMMO_TYPES) me.ammo[t] = 0; me.kit = me.band = 0;
  if (NET.mode === 'client') toHost({ t: 'dead', by, drop }); else { hostMsg({ t: 'dead', by, drop }, null); }
  showMsg('Has estat eliminat', by ? 'per ' + by : '');
  setTimeout(() => { if (state === 'play' && !chars.some(c => c.real && c.alive)) return; if (state === 'play') showMsg('Mode espectador', 'Segueixes els teus companys'); }, 2500);
}
function gotRevived() { if (!me.downed) return; me.downed = false; me.hp = 30; updHeadY(me); showMsg("T'han reanimat"); }
function checkEnd() {
  if (NET.mode === 'client' || state !== 'play') return;
  const reals = chars.filter(c => c.real && c.alive), bots = chars.filter(c => !c.real && c.alive);
  if (reals.length && reals.every(c => c.downed)) return; // downed bleed out decides
  if (!reals.length) { bcast({ t: 'end', win: false }); endMatch(false); }
  else if (!bots.length) { bcast({ t: 'end', win: true }); endMatch(true); }
}

// ================= bots AI =================
function alertBots(x, z, src, r) { for (const b of chars) if (!b.real && b.alive && b.ai && b !== src && !b.ai.target) { const d = Math.hypot(b.x - x, b.z - z); if (d < r) { b.ai.investigate = { x, z, t: now }; } } }
function canSee(a, b, maxD) {
  const ey = a.y + a.headY, ty = b.y + b.headY - .25, dx = b.x - a.x, dy = ty - ey, dz = b.z - a.z, d = Math.hypot(dx, dy, dz);
  if (d > maxD || d < .1) return false; const h = raycast(a.x, ey, a.z, dx / d, dy / d, dz / d, d, a, false); return h.d >= d - .3;
}
function botThink(b) {
  const ai = b.ai, w = WEAP[b.wid], sight = w.range > 300 ? 260 : 170;
  // target acquisition
  if (ai.target && (!ai.target.alive || Math.hypot(ai.target.x - b.x, ai.target.z - b.z) > sight * 1.3 || now - ai.seen > 5)) ai.target = null;
  if (!ai.target || Math.random() < .3) {
    let best = null, bd = sight;
    for (const c of chars) { if (c === b || !c.hittable) continue; const d = Math.hypot(c.x - b.x, c.z - b.z); if (d >= bd) continue;
      const fx = Math.sin(b.yaw), fz = Math.cos(b.yaw), dot = ((c.x - b.x) * fx + (c.z - b.z) * fz) / (d || 1);
      if (dot < -.2 && d > 25) continue; if (canSee(b, c, sight)) { best = c; bd = d; } }
    if (best && best !== ai.target) { ai.target = best; ai.react = now + .3 + (1 - ai.skill) * .7; }
    if (best) ai.seen = now;
  } else if (canSee(b, ai.target, sight)) ai.seen = now;
  // goals
  const zr = zone.mode === 'shrink' || zoneLeft() < 25 ? zone.nr : zone.r, zcx = zone.mode === 'shrink' || zoneLeft() < 25 ? zone.nx : zone.cx, zcz = zone.mode === 'shrink' || zoneLeft() < 25 ? zone.nz : zone.cz;
  const outZone = Math.hypot(b.x - zcx, b.z - zcz) > zr * .85 + 5;
  if (ai.target && b.wid === 'fist' && Math.hypot(ai.target.x - b.x, ai.target.z - b.z) > 14 && now - (ai.hurtT || -9) > 3) ai.target = null;
  if (ai.target && now - ai.seen < 2.5) { ai.mode = 'fight'; return; }
  if (b.hp < 60 && (b.kit || b.band) && now - (b.lastHurt || 0) > 3) { ai.mode = 'heal'; return; }
  if (outZone) { const a = Math.random() * 6.28, r = Math.random() * zr * .5; ai.goal = { x: zcx + Math.cos(a) * r, z: zcz + Math.sin(a) * r }; ai.mode = 'move'; ai.run = true; return; }
  if (ai.investigate && now - ai.investigate.t < 8) { ai.goal = { x: ai.investigate.x, z: ai.investigate.z }; ai.mode = 'move'; ai.run = false; return; }
  const wantLoot = b.wid === 'fist' || (zone.ph < 2 && (b.vest < 1 || b.helmet < 1 || WEAP[b.wid].rank < 4));
  if (wantLoot) { let bi = null, bd = b.wid === 'fist' ? 160 : 70;
    for (const it of loot.values()) { if (it.claim && it.claim !== b && it.claim.alive) continue; const d = Math.abs(it.x - b.x) + Math.abs(it.z - b.z); if (d >= bd) continue;
      const use = it.k === 'w' ? WEAP[it.s].rank > WEAP[b.wid].rank : it.k === 'v' ? it.s > b.vest : it.k === 'm' ? it.s > b.helmet : it.k === 'h' ? b.kit + b.band < 4 : false;
      if (use) { bi = it; bd = d; } }
    if (bi) { bi.claim = b; ai.loot = bi; ai.goal = { x: bi.x, z: bi.z }; ai.mode = 'loot'; ai.run = b.wid === 'fist'; return; } }
  if (ai.mode !== 'move' || !ai.goal || Math.hypot(ai.goal.x - b.x, ai.goal.z - b.z) < 3) {
    for (let k = 0; k < 10; k++) { const a = Math.random() * 6.28, r = Math.sqrt(Math.random()) * zr * .7, x = zcx + Math.cos(a) * r, z = zcz + Math.sin(a) * r; if (terrainH(x, z) > 1.5) { ai.goal = { x, z }; break; } }
    ai.mode = 'move'; ai.run = Math.random() < .3;
  }
}
function botUpdate(b, dt) {
  const ai = b.ai; ai.think -= dt; if (ai.think <= 0) { ai.think = .3 + Math.random() * .25; botThink(b); }
  if (b.reloadT > 0) { b.reloadT -= dt; if (b.reloadT <= 0) b.mag = WEAP[b.wid].mag; }
  let wx = 0, wz = 0, sp = 0, jump = false;
  const moveTo = (x, z, s) => { const dx = x - b.x, dz = z - b.z, d = Math.hypot(dx, dz); if (d < .8) return d; wx = dx / d * s; wz = dz / d * s; b.yaw += angDiff(b.yaw, Math.atan2(dx, dz)) * Math.min(1, dt * 6); return d; };
  b.crouch = false;
  if (ai.mode === 'fight' && ai.target) {
    const t = ai.target, dx = t.x - b.x, dz = t.z - b.z, d = Math.hypot(dx, dz), w = WEAP[b.wid];
    const want = Math.atan2(dx, dz); b.yaw += angDiff(b.yaw, want) * Math.min(1, dt * (3 + ai.skill * 6));
    b.pitch = lerp(b.pitch, Math.atan2(t.y + t.headY - .3 - (b.y + b.headY), d), Math.min(1, dt * 6));
    ai.strafeT -= dt; if (ai.strafeT <= 0) { ai.strafeT = MR(.8, 2); ai.strafe = mpick([-1, 1, 0]); ai.crouchFight = Math.random() < .25 && d > 30; }
    const rx = -Math.cos(b.yaw), rz = Math.sin(b.yaw);
    if (b.wid === 'fist') { moveTo(t.x, t.z, 6); if (d < 1.8 && now - b.lastShot > .5) { b.lastShot = now; b.punchT = .3; if (Math.abs(angDiff(b.yaw, want)) < .5) { if (NET.mode !== 'client') damage(t, WEAP.fist.dmg, 'body', b, 'fist'); } } }
    else {
      const range = w.range * .7;
      if (d > range) moveTo(t.x, t.z, 5); else if (d < 8 && b.wid !== 'sg') { wx = -dx / d * 2; wz = -dz / d * 2; }
      wx += rx * ai.strafe * 2.6; wz += rz * ai.strafe * 2.6; b.crouch = ai.crouchFight;
      if (b.hp < 30 && (b.kit || b.band) && d > 25) { wx = -dx / d * 5; wz = -dz / d * 5; }
      const aimed = Math.abs(angDiff(b.yaw, want)) < .12, vis = now - ai.seen < .4;
      if (aimed && vis && now > ai.react && b.reloadT <= 0 && now - b.lastShot > w.rate * (w.auto ? 1 : 1.6) && d < w.range) {
        if (ai.burst <= 0 && w.auto) { if (now < ai.burstWait) return physChar(b, wx, wz, dt, false); ai.burst = Math.floor(MR(3, 7)); }
        if (b.mag <= 0) { b.reloadT = w.reload * 1.2; }
        else {
          b.mag--; ai.burst--; if (ai.burst <= 0) ai.burstWait = now + MR(.25, .7);
          const ey = b.y + b.headY - .1, ty = t.y + (t.downed ? .3 : t.headY - .35), ddx = t.x - b.x, ddy = ty - ey, ddz = t.z - b.z, l = Math.hypot(ddx, ddy, ddz);
          const err = .012 + (1 - ai.skill) * .06 + l * .00012 + Math.min(.03, Math.hypot(t.vx, t.vz) * .004) + (t.crouch ? -.004 : 0);
          const segs = fire(b, b.x, ey, b.z, ddx / l, ddy / l, ddz / l, err + w.spread * .5);
          if (NET.mode === 'host' && segs.length) { segs.push(WIDS.indexOf(b.wid)); botShots.push([b.id, ...segs]); }
        }
      }
    }
  } else if (ai.mode === 'heal') { if (b.healT <= 0) b.healT = 3; b.healT -= dt; b.crouch = true; if (b.healT <= 0) { if (b.kit) { b.kit--; b.hp = 100; } else { b.band--; b.hp = Math.min(75, b.hp + 25); } ai.mode = 'move'; } b.pitch = 0; }
  else if (ai.mode === 'loot' && ai.loot) {
    const it = ai.loot; if (!loot.has(it.id)) { ai.loot = null; ai.mode = 'move'; }
    else if (moveTo(it.x, it.z, ai.run ? 6 : 4.4) < 1.4) {
      removeLoot(it.id); if (NET.mode === 'host') bcast({ t: 'lootRm', id: it.id });
      if (it.k === 'w') { b.wid = it.s; b.mag = WEAP[it.s].mag; } else applyItem(b, it);
      ai.loot = null; ai.mode = 'move'; ai.think = 0;
    }
    b.pitch = lerp(b.pitch, 0, dt * 3);
  } else if (ai.goal) { moveTo(ai.goal.x, ai.goal.z, ai.run ? 6.2 : 4.4); b.pitch = lerp(b.pitch, 0, dt * 3); }
  // stuck handling
  ai.stuckT += dt; if (ai.stuckT > 1.2) { const m = Math.hypot(b.x - ai.sx, b.z - ai.sz); if (m < .6 && Math.hypot(wx, wz) > 1) { ai.detour = 1.2; ai.dside = Math.random() < .5 ? 1 : -1; jump = true; } ai.sx = b.x; ai.sz = b.z; ai.stuckT = 0; }
  if (ai.detour > 0) { ai.detour -= dt; const l = Math.hypot(wx, wz) || 1, ox = wx, oz = wz; wx = -oz * ai.dside + ox * .3; wz = ox * ai.dside + oz * .3; }
  if (b.crouch) { wx *= .5; wz *= .5; }
  updHeadY(b); physChar(b, wx, wz, dt, jump);
  if (b.punchT > 0) b.punchT -= dt;
}

// ================= drop (plane / freefall / chute) =================
function dropUpdate(c, dt, steerX, steerZ, open) {
  if (c.state === 'fall') {
    c.vy = Math.max(-48, c.vy - 18 * dt); c.vx = lerp(c.vx, steerX * 26, dt * 1.5); c.vz = lerp(c.vz, steerZ * 26, dt * 1.5);
    c.x += c.vx * dt; c.y += c.vy * dt; c.z += c.vz * dt;
    if (open || c.y - groundAt(c.x, c.z, 1e4) < 115) { c.state = 'chute'; c.vy = -8; }
  } else if (c.state === 'chute') {
    c.vy = lerp(c.vy, -6.5, dt * 2); c.vx = lerp(c.vx, steerX * 12, dt * 1.2); c.vz = lerp(c.vz, steerZ * 12, dt * 1.2);
    c.x += c.vx * dt; c.y += c.vy * dt; c.z += c.vz * dt;
    const g = groundAt(c.x, c.z, c.y); if (c.y <= g + .05) { c.y = Math.max(g, -1.3); c.state = 'ground'; c.vy = 0; c.onGround = true; updHeadY(c); }
  }
  const d = Math.hypot(c.x, c.z); if (d > 850) { c.x *= 850 / d; c.z *= 850 / d; }
}

// ================= HUD =================
const feedEl = $('feed');
function feed(s) { const li = document.createElement('li'); li.textContent = s; if (me && s.includes(me.name)) li.className = 'me'; feedEl.prepend(li); while (feedEl.children.length > 5) feedEl.lastChild.remove(); setTimeout(() => { li.style.opacity = 0; setTimeout(() => li.remove(), 600); }, 6000); }
let msgT = 0;
function showMsg(t, sub, dur = 2) { const m = $('msg'); m.textContent = t; if (sub) { const s = document.createElement('small'); s.textContent = sub; m.appendChild(s); } m.classList.add('on'); msgT = dur; }
let hitT = 0; function hitMarker(head) { const h = $('hitm'); h.classList.add('on'); h.classList.toggle('head', head); hitT = .12; sndTick(head ? 2600 : 1900, .1); }
let mapImg = null;
function buildMapImage() {
  const c = document.createElement('canvas'); c.width = c.height = 512; const g = c.getContext('2d'), id = g.createImageData(512, 512);
  for (let y = 0; y < 512; y++) for (let x = 0; x < 512; x++) {
    const wx = (x / 512) * WORLD - HW, wz = (y / 512) * WORLD - HW, h = terrainH(wx, wz), i = (y * 512 + x) * 4;
    let r, gg, b;
    if (h < 0) { const k = clamp(-h / 20, 0, 1); r = 60 - k * 30; gg = 130 - k * 50; b = 160 - k * 40; }
    else if (h < 2) { r = 220; gg = 205; b = 160; }
    else { const s = Math.hypot(terrainH(wx + 4, wz) - terrainH(wx - 4, wz), terrainH(wx, wz + 4) - terrainH(wx, wz - 4)) / 8; const sh = clamp(1 - (terrainH(wx + 4, wz - 4) - h) * .06, .7, 1.2);
      r = (95 + h * .8) * sh; gg = (125 + h * .4) * sh; b = (70 + h * .3) * sh; if (s > .7) { r = gg = b = 130 * sh; } if (roadDist(wx, wz) < 4) { r = 150; gg = 125; b = 90; } }
    id.data[i] = r; id.data[i + 1] = gg; id.data[i + 2] = b; id.data[i + 3] = 255;
  }
  g.putImageData(id, 0, 0);
  for (const o of grid.values()) for (const b of o) if (b.t === 0 && b.mat !== 'stone' && b.mat !== 'wood') { g.fillStyle = b.mat === 'metal' ? '#9aa4a8' : '#cfc3ad'; g.fillRect((b.x0 + HW) / WORLD * 512, (b.z0 + HW) / WORLD * 512, Math.max(1, (b.x1 - b.x0) / WORLD * 512), Math.max(1, (b.z1 - b.z0) / WORLD * 512)); }
  mapImg = c;
}
const W2M = (v, size) => (v + HW) / WORLD * size;
function drawZoneOn(g, size, ox, oy, sc) {
  const P = (x, z) => [(W2M(x, size) - ox) * sc, (W2M(z, size) - oy) * sc];
  g.lineWidth = 2; let [x, y] = P(zone.cx, zone.cz); g.strokeStyle = '#4aa8ff'; g.beginPath(); g.arc(x, y, zone.r / WORLD * size * sc, 0, 7); g.stroke();
  [x, y] = P(zone.nx, zone.nz); g.strokeStyle = '#fff'; g.setLineDash([6, 5]); g.beginPath(); g.arc(x, y, zone.nr / WORLD * size * sc, 0, 7); g.stroke(); g.setLineDash([]);
}
function drawMini() {
  const cv = $('minimap'), g = cv.getContext('2d'), S = cv.width, view = 360, sc = S / (view / WORLD * 512);
  const cx = W2M(me.x, 512) - (view / WORLD * 512) / 2, cy = W2M(me.z, 512) - (view / WORLD * 512) / 2;
  g.fillStyle = '#1f4f63'; g.fillRect(0, 0, S, S); g.drawImage(mapImg, cx, cy, view / WORLD * 512, view / WORLD * 512, 0, 0, S, S);
  g.save(); g.scale(sc, sc); g.translate(-cx, -cy); g.lineWidth = 2 / sc;
  g.strokeStyle = '#4aa8ff'; g.beginPath(); g.arc(W2M(zone.cx, 512), W2M(zone.cz, 512), zone.r / WORLD * 512, 0, 7); g.stroke();
  g.strokeStyle = '#fff'; g.setLineDash([4 / sc, 3 / sc]); g.beginPath(); g.arc(W2M(zone.nx, 512), W2M(zone.nz, 512), zone.nr / WORLD * 512, 0, 7); g.stroke(); g.setLineDash([]);
  if (plane.active) { g.strokeStyle = 'rgba(255,255,255,.6)'; g.beginPath(); g.moveTo(W2M(plane.ax, 512), W2M(plane.az, 512)); g.lineTo(W2M(plane.bx, 512), W2M(plane.bz, 512)); g.stroke(); }
  for (const c of chars) if (c.real && c !== me && c.alive) { g.fillStyle = c.downed ? '#ff4d4d' : '#42d9ff'; g.beginPath(); g.arc(W2M(c.x, 512), W2M(c.z, 512), 4 / sc, 0, 7); g.fill(); }
  g.restore();
  g.save(); g.translate(S / 2, S / 2); g.rotate(Math.atan2(Math.sin(me.yaw), -Math.cos(me.yaw))); g.fillStyle = '#ff8a1f'; g.strokeStyle = '#000'; g.beginPath(); g.moveTo(0, -11); g.lineTo(7, 8); g.lineTo(0, 4); g.lineTo(-7, 8); g.closePath(); g.fill(); g.stroke(); g.restore();
}
function drawBigMap() {
  const cv = $('bigmap'), g = cv.getContext('2d'), S = cv.width, sc = S / 512;
  g.drawImage(mapImg, 0, 0, S, S); drawZoneOn(g, 512, 0, 0, sc);
  g.font = '600 26px Teko, sans-serif'; g.textAlign = 'center';
  for (const t of TOWNS) { const x = W2M(t.x, S), y = W2M(t.z, S); g.fillStyle = 'rgba(0,0,0,.55)'; g.fillText(t.name, x + 1, y + 1); g.fillStyle = '#fff'; g.fillText(t.name, x, y); }
  if (plane.active) { g.strokeStyle = 'rgba(255,255,255,.8)'; g.setLineDash([10, 8]); g.lineWidth = 2; g.beginPath(); g.moveTo(W2M(plane.ax, S), W2M(plane.az, S)); g.lineTo(W2M(plane.bx, S), W2M(plane.bz, S)); g.stroke(); g.setLineDash([]); }
  for (const c of chars) if (c.real && c.alive) { g.fillStyle = c === me ? '#ff8a1f' : '#42d9ff'; g.beginPath(); g.arc(W2M(c.x, S), W2M(c.z, S), 7, 0, 7); g.fill(); g.fillStyle = '#fff'; g.font = '700 16px Barlow'; g.fillText(c.name, W2M(c.x, S), W2M(c.z, S) - 12); }
}
function drawCompass() {
  const cv = $('compass'), g = cv.getContext('2d'), W = cv.width, H = cv.height; g.clearRect(0, 0, W, H);
  const bear = (Math.atan2(Math.sin(me.yaw), -Math.cos(me.yaw)) * 180 / Math.PI + 360) % 360, span = 120, pxd = W / span;
  g.fillStyle = 'rgba(14,19,23,.45)'; g.fillRect(0, 0, W, H); g.textAlign = 'center'; g.fillStyle = '#fff';
  const lab = { 0: 'N', 45: 'NE', 90: 'E', 135: 'SE', 180: 'S', 225: 'SO', 270: 'O', 315: 'NO' };
  for (let d = Math.floor((bear - span / 2) / 15) * 15; d <= bear + span / 2; d += 15) {
    const x = W / 2 + (d - bear) * pxd, dd = (d % 360 + 360) % 360;
    g.fillRect(x - 1, 0, 2, lab[dd] != null ? 14 : 8);
    g.font = lab[dd] != null ? '600 30px Teko' : '500 22px Teko'; g.globalAlpha = lab[dd] != null ? 1 : .7; g.fillText(lab[dd] || dd, x, 44); g.globalAlpha = 1;
  }
  for (const c of chars) if (c.real && c !== me && c.alive) { const b = (Math.atan2(c.x - me.x, -(c.z - me.z)) * 180 / Math.PI + 360) % 360; let dd = b - bear; dd = ((dd + 540) % 360) - 180; if (Math.abs(dd) < span / 2) { g.fillStyle = '#42d9ff'; g.beginPath(); g.arc(W / 2 + dd * pxd, 58, 6, 0, 7); g.fill(); } }
  g.fillStyle = '#ff8a1f'; g.beginPath(); g.moveTo(W / 2 - 8, H); g.lineTo(W / 2 + 8, H); g.lineTo(W / 2, H - 10); g.fill();
}
function drawIndicator(dt) {
  const cv = $('ind'), g = cv.getContext('2d'), S = cv.width; g.clearRect(0, 0, S, S);
  for (let i = hurtDirs.length - 1; i >= 0; i--) { const h = hurtDirs[i]; h.t -= dt; if (h.t <= 0) { hurtDirs.splice(i, 1); continue; }
    const rel = angDiff(me.yaw, h.a); g.save(); g.translate(S / 2, S / 2); g.rotate(-rel); g.strokeStyle = `rgba(255,60,50,${Math.min(1, h.t)})`; g.lineWidth = 10; g.beginPath(); g.arc(0, 0, S / 2 - 12, -Math.PI / 2 - .3, -Math.PI / 2 + .3); g.stroke(); g.restore(); }
}
const hpFill = $('hpFill'), hpLag = $('hpLag'); let hpLagV = 100;
function updateHUD(dt) {
  const w = cw(me), wd = WEAP[me.wid];
  hpLagV = Math.max(me.hp, hpLagV - dt * 30); hpFill.style.width = clamp(me.hp, 0, 100) + '%'; hpLag.style.width = clamp(hpLagV, 0, 100) + '%';
  $('hpBar').classList.toggle('low', me.hp < 30 || me.downed);
  $('helm').textContent = 'Casc ' + (me.helmet || ''); $('helm').classList.toggle('off', !me.helmet); $('vest').textContent = 'Armilla ' + (me.vest || ''); $('vest').classList.toggle('off', !me.vest);
  $('mag').textContent = w ? w.mag : '—'; $('reserve').textContent = w ? '/ ' + me.ammo[wd.ammo] : ''; $('wname').textContent = me.reloadT > 0 ? 'Recarregant…' : wd.name;
  [...$('weapons').children].forEach((el, i) => { const s = me.slots[i]; el.classList.toggle('cur', me.cur === i); el.firstChild.textContent = s ? WEAP[s.id].name.split(' ')[0] : '—'; el.lastChild.textContent = s ? s.mag + ' · ' + WEAP[s.id].ammo : (i === 2 ? 'Pistola' : 'Buit'); });
  $('hBand').textContent = 'Bena ×' + me.band; $('hKit').textContent = 'Farmaciola ×' + me.kit;
  $('alive').textContent = NET.mode === 'client' ? netAlive : aliveCount(); $('kills').textContent = me.kills;
  const zl = zoneLeft(), dz = Math.hypot(me.x - zone.cx, me.z - zone.cz) - zone.r, zi = $('zoneInfo');
  zi.textContent = me.state === 'plane' ? 'Prem Espai per saltar' : (dz > 0 ? 'Fora de la zona · ' + Math.round(dz) + ' m' : (zone.mode === 'wait' ? (PHASES[zone.ph] ? 'La zona es tanca en ' + fmtT(zl) : 'Zona final') : 'La zona es tanca · ' + fmtT(zl)));
  zi.classList.toggle('out', dz > 0);
  // crosshair spread
  const sp = currentSpread() * innerHeight * 1.2 + 6; $('cl').style.left = (-sp - 9) + 'px'; $('cr').style.left = sp + 'px'; $('ct').style.top = (-sp - 9) + 'px'; $('cb').style.top = sp + 'px';
  $('cross').style.display = scoped || me.state !== 'ground' || !me.alive ? 'none' : 'block'; $('scope').hidden = !scoped;
  if (hitT > 0) { hitT -= dt; if (hitT <= 0) $('hitm').classList.remove('on'); }
  if (msgT > 0) { msgT -= dt; if (msgT <= 0) $('msg').classList.remove('on'); }
  for (const n of nums) { if (n.t <= 0) continue; n.t -= dt; n.p.y += dt * .8; _v.copy(n.p).project(camera); if (n.t <= 0 || _v.z > 1) { n.el.hidden = true; continue; } n.el.style.left = (_v.x * .5 + .5) * innerWidth + 'px'; n.el.style.top = (-_v.y * .5 + .5) * innerHeight + 'px'; n.el.style.opacity = Math.min(1, n.t * 2); }
  // squad
  const sq = $('squad'); const reals = chars.filter(c => c.real);
  if (reals.length > 1) { if (sq.children.length !== reals.length) { sq.textContent = ''; for (const c of reals) { const li = document.createElement('li'); li.innerHTML = '<span class="spk"></span><span class="nm"></span><i></i>'; li.querySelector('.nm').textContent = c.name; sq.appendChild(li); } }
    reals.forEach((c, i) => { const li = sq.children[i]; li.className = !c.alive ? 'dead' : c.downed ? 'down' : ''; li.querySelector('i').style.width = clamp(c.hp, 0, 100) + '%'; const lv = c === me ? voice.level('me') * (voice.live ? 1 : 0) : voice.level(c.peer); li.querySelector('.spk').classList.toggle('on', lv > 18); }); }
  drawCompass(); drawMini(); drawIndicator(dt);
}

// ================= input =================
const keys = {}; let mouseDown = false, aimHeld = false, lookDX = 0, lookDY = 0, locked = false, wheel = 0;
const touchIn = { mx: 0, mz: 0, fire: false, aim: false, jump: false, crouchTap: false, sprint: false };
addEventListener('keydown', e => {
  if (e.target && e.target.tagName === 'INPUT') return;
  if (['Space', 'Tab', 'ArrowUp', 'ArrowDown'].includes(e.code)) e.preventDefault();
  if (e.repeat) return; keys[e.code] = true; onKey(e.code);
});
addEventListener('keyup', e => { keys[e.code] = false; if (e.code === 'KeyT') voice.talk(false); if (e.code === 'KeyE') useHeld = false; });
addEventListener('blur', () => { for (const k in keys) keys[k] = false; mouseDown = false; aimHeld = false; });
canvas.addEventListener('mousedown', e => {
  if (state !== 'play' || isTouch) return; initAudio();
  if (!locked) { try { const p = canvas.requestPointerLock(); if (p && p.catch) p.catch(() => {}); } catch (err) {} }
  if (e.button === 0) { mouseDown = true; triggerPull = true; } if (e.button === 2) aimHeld = true;
});
addEventListener('mouseup', e => { if (e.button === 0) mouseDown = false; if (e.button === 2) aimHeld = false; });
addEventListener('contextmenu', e => { if (state === 'play') e.preventDefault(); });
addEventListener('mousemove', e => { if (state !== 'play') return; if (locked || (e.buttons & 4)) { lookDX += e.movementX; lookDY += e.movementY; } else if (e.buttons && !isTouch) { lookDX += e.movementX; lookDY += e.movementY; } });
addEventListener('wheel', e => { if (state === 'play') wheel += Math.sign(e.deltaY); }, { passive: true });
document.addEventListener('pointerlockchange', () => { const was = locked; locked = document.pointerLockElement === canvas; if (was && !locked && state === 'play' && !mapOpen) setPause(true); });
let triggerPull = false, useHeld = false, mapOpen = false;
function onKey(code) {
  if (state === 'end') return;
  if (state === 'pause') { if (code === 'Escape') setPause(false); return; }
  if (state !== 'play') return;
  if (code === 'Escape') { if (mapOpen) toggleMap(false); else setPause(true); }
  else if (code === 'KeyM' || code === 'Tab') toggleMap(!mapOpen);
  else if (code === 'KeyT') voice.talk(true);
  if (!me || !me.alive) return;
  if (code === 'KeyC' || code === 'ControlLeft') me.crouch = !me.crouch;
  else if (code === 'KeyR') startReload();
  else if (code === 'KeyE' || code === 'KeyF') { useHeld = true; tryUse(); }
  else if (code === 'Digit1') selectSlot(0); else if (code === 'Digit2') selectSlot(1); else if (code === 'Digit3') selectSlot(2);
  else if (code === 'KeyX') selectSlot(-1);
  else if (code === 'Digit4') startHeal('band'); else if (code === 'Digit5' || code === 'KeyH') startHeal(code === 'KeyH' ? (me.kit ? 'kit' : 'band') : 'kit');
  else if (code === 'KeyV') shoulder = -shoulder;
  else if (code === 'Space' && me.state === 'plane') jumpOut(me);
  else if (code === 'Space' && me.state === 'fall') openChute = true;
}
let shoulder = 1, openChute = false;
function toggleMap(on) { mapOpen = on; $('map').hidden = !on; if (on) { drawBigMap(); if (locked) document.exitPointerLock(); } }
$('map').onclick = () => toggleMap(false);
function setPause(p) { if (state !== 'play' && state !== 'pause') return; state = p ? 'pause' : 'play'; $('pause').hidden = !p; if (!p && !isTouch) { try { const q = canvas.requestPointerLock(); if (q && q.catch) q.catch(() => {}); } catch (e) {} } }
$('resume').onclick = () => setPause(false);
$('pQuit').onclick = () => location.reload();
$('again').onclick = () => location.reload();
$('hBand').onclick = () => startHeal('band'); $('hKit').onclick = () => startHeal('kit');
[...$('weapons').children].forEach((el, i) => el.onclick = () => selectSlot(i));
// touch controls
if (isTouch) {
  const joy = $('joy'), knob = joy.firstElementChild; const roles = new Map();
  const bind = (id, on, off) => { const b = $(id); b.addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); initAudio(); b.classList.add('on'); roles.set(e.pointerId, { r: 'btn', id, x: e.clientX, y: e.clientY }); on(); try { b.setPointerCapture(e.pointerId); } catch (er) {} }); const end = e => { b.classList.remove('on'); roles.delete(e.pointerId); off && off(); }; b.addEventListener('pointerup', end); b.addEventListener('pointercancel', end); b.addEventListener('pointermove', e => { const r = roles.get(e.pointerId); if (r && (id === 'tFire' || id === 'tFire2' || id === 'tAim')) { lookDX += (e.clientX - r.x) * 2.2; lookDY += (e.clientY - r.y) * 2.2; r.x = e.clientX; r.y = e.clientY; } }); };
  bind('tFire', () => { touchIn.fire = true; triggerPull = true; }, () => touchIn.fire = false);
  bind('tFire2', () => { touchIn.fire = true; triggerPull = true; }, () => touchIn.fire = false);
  bind('tAim', () => { touchIn.aim = !touchIn.aim; });
  bind('tJump', () => { if (me.state === 'plane') jumpOut(me); else if (me.state === 'fall') openChute = true; else touchIn.jump = true; });
  bind('tCrouch', () => { me.crouch = !me.crouch; });
  bind('tReload', () => startReload());
  bind('tUse', () => { useHeld = true; tryUse(); }, () => useHeld = false);
  bind('tMap', () => toggleMap(!mapOpen)); bind('tPause', () => setPause(true));
  bind('tTalk', () => voice.talk(true), () => voice.talk(false));
  canvas.addEventListener('pointerdown', e => {
    if (state !== 'play') return; initAudio();
    if (e.clientX < innerWidth * .42) { roles.set(e.pointerId, { r: 'joy', ox: e.clientX, oy: e.clientY }); joy.hidden = false; joy.style.left = e.clientX + 'px'; joy.style.top = e.clientY + 'px'; knob.style.transform = ''; }
    else roles.set(e.pointerId, { r: 'look', x: e.clientX, y: e.clientY });
  });
  addEventListener('pointermove', e => {
    const r = roles.get(e.pointerId); if (!r) return;
    if (r.r === 'joy') { let dx = e.clientX - r.ox, dy = e.clientY - r.oy; const l = Math.hypot(dx, dy), m = 55; if (l > m) { dx *= m / l; dy *= m / l; } knob.style.transform = `translate(${dx}px,${dy}px)`; touchIn.mx = dx / m; touchIn.mz = -dy / m; touchIn.sprint = l > 70 && dy < -40; }
    else if (r.r === 'look') { lookDX += (e.clientX - r.x) * 2.2; lookDY += (e.clientY - r.y) * 2.2; r.x = e.clientX; r.y = e.clientY; }
  });
  const endP = e => { const r = roles.get(e.pointerId); if (!r) return; if (r.r === 'joy') { touchIn.mx = touchIn.mz = 0; touchIn.sprint = false; joy.hidden = true; } if (r.r !== 'btn') roles.delete(e.pointerId); };
  addEventListener('pointerup', endP); addEventListener('pointercancel', endP);
}
let padPrev = {};
function readPad() {
  try { const pads = navigator.getGamepads ? navigator.getGamepads() : []; for (const gp of pads) { if (!gp || !gp.connected) continue;
    const dz = v => Math.abs(v) < .15 ? 0 : v, B = i => gp.buttons[i] || { pressed: false, value: 0 }, edge = i => { const p = B(i).pressed, w = padPrev[i]; padPrev[i] = p; return p && !w; };
    const out = { mx: dz(gp.axes[0] || 0), mz: -dz(gp.axes[1] || 0), lx: dz(gp.axes[2] || 0), ly: dz(gp.axes[3] || 0), fire: B(7).value > .4, aim: B(6).value > .4, sprint: B(10).pressed };
    if (edge(7)) triggerPull = true; if (edge(0)) onKey(me.state === 'ground' ? '_jump' : 'Space'); if (edge(1)) onKey('KeyC'); if (edge(2)) onKey('KeyR'); if (edge(3)) { selectSlot(me.cur === 0 ? 1 : 0); } if (edge(5)) { useHeld = true; tryUse(); } if (!B(5).pressed && padPrev[5] === false) useHeld = false; if (edge(9)) onKey('Escape'); if (edge(8)) onKey('KeyM'); if (edge(4)) onKey('KeyH');
    out.jump = B(0).pressed; return out; } } catch (e) {} return null;
}

// ================= player actions =================
let now = 0;
function selectSlot(i) { if (!me || me.downed) return; if (i >= 0 && !me.slots[i]) return; me.cur = i; me.wid = i >= 0 ? me.slots[i].id : 'fist'; me.reloadT = 0; aimHeld = false; touchIn.aim = false; }
function startReload() { const w = cw(me); if (!w || me.reloadT > 0) return; const d = WEAP[w.id]; if (w.mag >= d.mag || me.ammo[d.ammo] <= 0) return; me.reloadT = d.reload; sndTick(600, .08, .04); }
function startHeal(kind) { if (me.downed || me.state !== 'ground') return; if (kind === 'kit' ? !me.kit : !me.band) { showMsg(kind === 'kit' ? 'No tens farmacioles' : 'No tens benes', '', 1.2); return; } if (kind === 'band' && me.hp >= 75) { showMsg('Les benes només curen fins a 75', '', 1.4); return; } if (me.hp >= 100) return; me.healT = kind === 'kit' ? 6 : 3; me.healKind = kind; me.healMax = me.healT; }
const pendingPick = new Set();
function nearbyLoot(r) { let best = null, bd = r; for (const it of loot.values()) { if (pendingPick.has(it.id)) continue; const d = Math.hypot(it.x - me.x, it.z - me.z) + Math.abs(it.y - me.y) * .5; if (d < bd) { bd = d; best = it; } } return best; }
function nearbyMate() { for (const c of chars) if (c.real && c !== me && c.alive && c.downed && Math.hypot(c.x - me.x, c.z - me.z) < 2.2) return c; return null; }
let reviveT = 0, reviveTgt = null;
function tryUse() { if (!me.alive || me.downed || me.state !== 'ground') return; if (nearbyMate()) return; const it = nearbyLoot(2.4); if (it) requestPick(it); }
function requestPick(it) {
  if (NET.mode === 'client') { pendingPick.add(it.id); toHost({ t: 'pick', id: it.id }); return; }
  removeLoot(it.id); if (NET.mode === 'host') bcast({ t: 'lootRm', id: it.id }); gainItem(it);
}
function gainItem(it) {
  const prevW = me.wid, drop = applyItem(me, it);
  showMsg(LOOT_NAME(it), '', 1); sndTick(1200, .06, .05);
  if (drop) { drop.x = me.x + Math.sin(me.yaw) * .8; drop.z = me.z + Math.cos(me.yaw) * .8; drop.y = groundAt(drop.x, drop.z, me.y + .5); if (NET.mode === 'client') toHost({ t: 'drop', it: drop }); else { const n = addLoot(drop); if (NET.mode === 'host') bcast({ t: 'lootAdd', items: [strip(n)] }); } }
  if (it.k === 'a') { const w = cw(me); if (w && w.mag === 0) startReload(); }
}
function autoPickup() { // ammo/heals/better armour picked automatically when walked over
  for (const it of loot.values()) { if (pendingPick.has(it.id)) continue; if (Math.abs(it.x - me.x) > 1.6 || Math.abs(it.z - me.z) > 1.6 || Math.abs(it.y - me.y) > 1.2) continue;
    if (it.k === 'w') continue; if (it.k === 'a' && !me.slots.some(s => s && WEAP[s.id].ammo === it.s) && me.ammo[it.s] > 60) continue;
    if (better(me, it)) { requestPick(it); return; } }
}
function currentSpread() {
  const w = WEAP[me.wid]; if (!w || w.melee) return .01;
  let s = w.spread * (aiming() ? .35 : 1); const sp = Math.hypot(me.vx, me.vz); s *= 1 + sp * .18; if (me.crouch) s *= .7; if (!me.onGround) s *= 3; return s + me.bloom;
}
const aiming = () => (aimHeld || touchIn.aim || (pad && pad.aim)) && me.state === 'ground' && !me.downed && me.reloadT <= 0 && me.healT <= 0 && me.wid !== 'fist';
let pad = null;
function jumpOut(c) { if (c.state !== 'plane' || !plane.active) return; const [x, z] = plane.pos(now - plane.t0); c.x = x; c.z = z; c.y = plane.y - 4; c.state = 'fall'; c.vy = -5; c.vx = (plane.bx - plane.ax) / plane.len * 20; c.vz = (plane.bz - plane.az) / plane.len * 20; if (c === me) { showMsg('Caiguda lliure', 'Espai: obrir el paracaigudes', 2.5); } }

// ================= camera =================
const cam = { yaw: 0, pitch: -.1, dist: 3.1, fov: 70 };
const camT = new THREE.Vector3(), camP = new THREE.Vector3();
function updateCamera(dt) {
  let tgt = me;
  if (!me.alive) { const mates = chars.filter(c => c.real && c.alive); if (mates.length) tgt = mates[0]; }
  if (me.state === 'plane') {
    const [x, z] = plane.pos(now - plane.t0); const r = 38;
    camera.position.set(x - Math.sin(cam.yaw) * Math.cos(cam.pitch) * r, plane.y + 6 - Math.sin(cam.pitch) * r, z - Math.cos(cam.yaw) * Math.cos(cam.pitch) * r);
    camera.lookAt(x, plane.y, z); setFov(70, dt); return;
  }
  const ads = tgt === me && aiming(); const w = WEAP[me.wid]; scoped = ads && w.scope;
  const eyeY = tgt.y + (tgt.downed ? .6 : tgt.crouch ? 1.25 : 1.62);
  const fy = Math.cos(cam.pitch), dx = Math.sin(cam.yaw) * fy, dy = Math.sin(cam.pitch), dz = Math.cos(cam.yaw) * fy, rx = -Math.cos(cam.yaw), rz = Math.sin(cam.yaw);
  if (scoped) { camera.position.set(tgt.x + dx * .3, eyeY, tgt.z + dz * .3); camera.lookAt(camera.position.x + dx, camera.position.y + dy, camera.position.z + dz); setFov(14, dt * 4); return; }
  const fall = tgt.state === 'fall' || tgt.state === 'chute';
  const dist = fall ? 7 : ads ? 1.4 : 3.1, side = fall ? 0 : (ads ? .5 : .62) * shoulder;
  cam.dist = lerp(cam.dist, dist, Math.min(1, dt * 10));
  camT.set(tgt.x + rx * side, eyeY + (fall ? 1 : .12), tgt.z + rz * side);
  camP.set(camT.x - dx * cam.dist, camT.y - dy * cam.dist, camT.z - dz * cam.dist);
  // camera collision
  const ox = tgt.x, oy = eyeY, oz = tgt.z, vx = camP.x - ox, vy = camP.y - oy, vz = camP.z - oz, l = Math.hypot(vx, vy, vz);
  if (l > .1) { const h = raycast(ox, oy, oz, vx / l, vy / l, vz / l, l + .3, null, false); if (h.kind) { const k = Math.max(.15, h.d - .3) / l; camP.set(ox + vx * k, oy + vy * k, oz + vz * k); } }
  camera.position.copy(camP); camera.lookAt(camP.x + dx, camP.y + dy, camP.z + dz);
  setFov(ads ? 52 : 72, dt);
}
function setFov(f, dt) { cam.fov = lerp(cam.fov, f, Math.min(1, dt * 8)); if (Math.abs(camera.fov - cam.fov) > .02) { camera.fov = cam.fov; camera.updateProjectionMatrix(); } }

// ================= post-processing =================
let composer = null, finalPass = null;
try {
  if (THREE.EffectComposer && THREE.UnrealBloomPass) {
    const gl2 = renderer.capabilities.isWebGL2, pars = { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, format: THREE.RGBAFormat, type: gl2 ? THREE.HalfFloatType : THREE.UnsignedByteType };
    const rt = gl2 && Q.msaa && THREE.WebGLMultisampleRenderTarget ? new THREE.WebGLMultisampleRenderTarget(innerWidth * DPR, innerHeight * DPR, pars) : new THREE.WebGLRenderTarget(innerWidth * DPR, innerHeight * DPR, pars);
    if (rt.samples !== undefined) rt.samples = Math.min(Q.msaa, renderer.capabilities.maxSamples || 4);
    composer = new THREE.EffectComposer(renderer, rt); composer.setPixelRatio(DPR); composer.setSize(innerWidth, innerHeight);
    composer.addPass(new THREE.RenderPass(scene, camera));
    composer.addPass(new THREE.UnrealBloomPass(new THREE.Vector2(innerWidth / 2, innerHeight / 2), .32, .45, .9));
    finalPass = new THREE.ShaderPass({ uniforms: { tDiffuse: { value: null }, uDmg: { value: 0 }, uLow: { value: 0 } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      fragmentShader: `uniform sampler2D tDiffuse; uniform float uDmg; uniform float uLow; varying vec2 vUv;
      void main(){ vec3 c=LinearTosRGB(texture2D(tDiffuse,vUv)).rgb; float l=dot(c,vec3(.299,.587,.114));
        c=mix(vec3(l),c,1.12-uLow*.9); c=(c-.5)*1.06+.5; vec2 q=vUv-.5; c*=mix(.8,1.,smoothstep(.8,.25,length(q*vec2(1.,.85))));
        c=mix(c,vec3(.55,0.,0.),smoothstep(.25,.75,length(q))*uDmg*.75); gl_FragColor=vec4(c,1.); }` });
    composer.addPass(finalPass);
  }
} catch (e) { composer = null; }
addEventListener('resize', () => { renderer.setSize(innerWidth, innerHeight, false); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); if (composer) composer.setSize(innerWidth, innerHeight); });

// ================= match flow =================
let state = 'title', matchT = 0;
function setupRoster(roster) {
  for (const c of chars) scene.remove(c.m.root); chars.length = 0;
  roster.forEach((r, i) => { const c = newChar(i, r.name, r.real, randomLook(r.li != null ? r.li : i + 3)); c.pid = r.pid; c.peer = r.peer; if (!r.real) c.ai = { skill: r.skill || .5, think: Math.random(), mode: 'move', goal: null, target: null, seen: -9, react: 0, strafeT: 0, strafe: 0, burst: 0, burstWait: 0, stuckT: 0, sx: 0, sz: 0, detour: 0, dside: 1, jumpAt: r.jumpAt, land: r.land }; c.mag = 0; c.bloom = 0; chars.push(c); });
  me = chars.find(c => c.real && c.pid === NET.pid);
}
function hostStart() {
  if (NET.started) return; NET.started = true; const total = +$('size').value; store.set('size', total);
  const reals = NET.mode === 'host' ? NET.lobby : [{ pid: 0, name: myName() }];
  const roster = reals.map((p, i) => ({ name: p.name, real: true, pid: p.pid, peer: p.peer || (p.pid === 0 && NET.peer ? NET.peer.id : null), li: i }));
  const names = BOT_NAMES.slice().sort(() => Math.random() - .5);
  for (let i = roster.length; i < total; i++) { const t = Math.random() < .75 ? mpick(TOWNS) : null; const land = t ? [t.x + MR(-t.r, t.r) * .8, t.z + MR(-t.r, t.r) * .8] : [MR(-450, 450), MR(-450, 450)];
    roster.push({ name: names[i % names.length] + (i >= names.length ? '_' + i : ''), real: false, skill: MR(.25, .9), jumpAt: MR(.08, .9), land }); }
  const a = Math.random() * 6.28, off = MR(-250, 250), dx = Math.cos(a), dz = Math.sin(a);
  const pl = { ax: -dx * 950 - dz * off, az: -dz * 950 + dx * off, bx: dx * 950 - dz * off, bz: dz * 950 + dx * off };
  const items = genLoot();
  const msg = { t: 'start', roster, plane: pl, loot: items.map((it, i) => ({ id: i + 1, k: it.k, s: it.s, n: it.n, x: +it.x.toFixed(2), y: +it.y.toFixed(2), z: +it.z.toFixed(2) })) };
  if (NET.mode === 'host') bcast(msg);
  beginMatch(msg);
}
function beginMatch(d) {
  NET.started = true; setupRoster(d.roster || []);
  if (!me) { showMsg('Error: no ets a la partida'); return; }
  for (const it of loot.values()) scene.remove(it.mesh); loot.clear(); lootSeq = 1;
  for (const x of d.loot || []) addLoot(x);
  Object.assign(plane, d.plane); plane.len = Math.hypot(plane.bx - plane.ax, plane.bz - plane.az); plane.t0 = now; plane.active = true; plane.g.visible = true;
  Object.assign(zone, { ph: 0, mode: 'wait', t: -30, cx: 0, cz: 0, r: 950, nr: 430 }); pickNext();
  for (const c of chars) { c.state = 'plane'; c.x = plane.ax; c.z = plane.az; c.y = plane.y; c.hittable = false; }
  cam.yaw = Math.atan2(plane.bx - plane.ax, plane.bz - plane.az);
  $('title').hidden = true; $('hud').hidden = false; $('touch').hidden = !isTouch; state = 'play'; matchT = 0;
  if (!isTouch) { try { const p = canvas.requestPointerLock(); if (p && p.catch) p.catch(() => {}); } catch (e) {} }
  showMsg('Prem Espai per saltar', isTouch ? 'Botó SALT' : 'Mou el ratolí per mirar', 3);
  if (voice.on) { if (NET.mode === 'host') voice.hostSync(); else voice.syncPeers(); }
}
function endMatch(win) {
  if (state === 'end') return; state = 'end'; if (locked) document.exitPointerLock();
  $('end').hidden = false; $('endTitle').textContent = win ? 'Victòria!' : 'Derrota';
  $('endSub').textContent = win ? "L'equip ha sobreviscut a l'illa." : "Tot l'equip ha caigut.";
  $('sPlace').textContent = '#' + (me.alive ? 1 : me.place || '?'); $('sKills').textContent = me.kills; $('sDmg').textContent = Math.round(me.dmg);
}
$('solo').onclick = () => { initAudio(); NET.mode = 'solo'; hostStart(); };
$('host').onclick = () => { if (!hasPeer) return; startHost(); };
$('join').onclick = () => { if (!hasPeer) return; startJoin(); };
$('start').onclick = () => { if (NET.mode === 'host') hostStart(); };
$('leave').onclick = () => location.reload();

// ================= main update =================
let stepAcc = 0;
function updateMe(dt) {
  pad = readPad();
  const lx = lookDX + (pad ? pad.lx * 900 * dt : 0), ly = lookDY + (pad ? pad.ly * 600 * dt : 0); lookDX = lookDY = 0;
  const k = .0022 * sens * (scoped ? .22 : aiming() ? .6 : 1);
  cam.yaw -= lx * k; cam.pitch = clamp(cam.pitch - ly * k, -1.35, 1.2);
  if (wheel && me.alive) { const order = [0, 1, 2].filter(i => me.slots[i]); if (order.length) { const i = order.indexOf(me.cur); selectSlot(order[(i + (wheel > 0 ? 1 : -1) + order.length * 4) % order.length] ?? order[0]); } } wheel = 0;
  let mx = (keys.KeyD ? 1 : 0) - (keys.KeyA ? 1 : 0) + touchIn.mx + (pad ? pad.mx : 0), mz = (keys.KeyW ? 1 : 0) - (keys.KeyS ? 1 : 0) + touchIn.mz + (pad ? pad.mz : 0);
  const ml = Math.hypot(mx, mz); if (ml > 1) { mx /= ml; mz /= ml; }
  const fx = Math.sin(cam.yaw), fz = Math.cos(cam.yaw), rx = -Math.cos(cam.yaw), rz = Math.sin(cam.yaw);
  const wx = fx * mz + rx * mx, wz = fz * mz + rz * mx;
  if (me.state === 'plane') { const [x, z] = plane.pos(now - plane.t0); me.x = x; me.z = z; me.y = plane.y; if (now - plane.t0 > plane.len / plane.speed - 1) jumpOut(me); return; }
  if (!me.alive) return;
  if (me.state === 'fall' || me.state === 'chute') { me.yaw = cam.yaw; dropUpdate(me, dt, wx, wz, openChute); openChute = false; return; }
  me.yaw = cam.yaw; me.pitch = cam.pitch;
  const sprint = (keys.ShiftLeft || touchIn.sprint || (pad && pad.sprint)) && mz > .5 && !aiming() && !me.crouch;
  let speed = me.downed ? 1 : me.swim ? 2.6 : me.crouch ? 2.3 : sprint ? 6.4 : aiming() ? 3 : 4.6;
  if (me.healT > 0) speed = Math.min(speed, 1.5);
  if (sprint && me.crouch) me.crouch = false;
  updHeadY(me);
  physChar(me, wx * speed, wz * speed, dt, (keys.Space || touchIn.jump || (pad && pad.jump)) && !me.downed); touchIn.jump = false;
  // steps
  const sp = Math.hypot(me.vx, me.vz); if (me.onGround && sp > 1.5) { stepAcc += dt * sp; if (stepAcc > (sprint ? 2.2 : 1.7)) { stepAcc = 0; sndStep(sprint ? .12 : .07); } }
  // zone
  if (Math.hypot(me.x - zone.cx, me.z - zone.cz) > zone.r && matchT > 5) hurtMe(zone.dps * dt, 'zone', 'la zona');
  if (!me.alive) return;
  if (me.downed) { me.hp -= dt * 100 / 40; if (me.hp <= 0) meDie(me.bleedBy); return; }
  // heal / reload
  if (me.healT > 0) { me.healT -= dt; if (me.healT <= 0) { if (me.healKind === 'kit' && me.kit > 0) { me.kit--; me.hp = 100; } else if (me.band > 0) { me.band--; me.hp = Math.min(75, me.hp + 15); } showMsg('Curat', '', .8); } }
  if (me.reloadT > 0) { me.reloadT -= dt; if (me.reloadT <= 0) { const w = cw(me); if (w) { const d = WEAP[w.id], t = Math.min(d.mag - w.mag, me.ammo[d.ammo]); w.mag += t; me.ammo[d.ammo] -= t; sndTick(900, .08, .04); } } }
  me.bloom = Math.max(0, me.bloom - dt * .08);
  if (me.punchT > 0) me.punchT -= dt; if (me.recoilT > 0) me.recoilT -= dt;
  // fire
  const w = WEAP[me.wid], fireHeld = mouseDown || touchIn.fire || (pad && pad.fire);
  if (me.healT <= 0 && !me.swim) {
    if (w.melee) { if (triggerPull && now - me.lastShot > w.rate) { me.lastShot = now; me.punchT = .3; for (const c of chars) { if (!c.hittable || c === me || c.real) continue; const dx = c.x - me.x, dz = c.z - me.z, d = Math.hypot(dx, dz); if (d < w.range && (dx * fx + dz * fz) / d > .6) { onHit(me, c, w.dmg, 'body', 'fist', c.x, c.y + 1.3, c.z); break; } } } }
    else if (me.reloadT <= 0 && (w.auto ? fireHeld : triggerPull) && now - me.lastShot >= w.rate) {
      const s = cw(me);
      if (s.mag <= 0) { startReload(); if (me.reloadT <= 0) sndTick(300, .05, .03); }
      else {
        s.mag--;
        const ad = aiming();
        // aim ray from camera centre, bullet from eye toward that point
        const cdx = Math.sin(cam.yaw) * Math.cos(cam.pitch), cdy = Math.sin(cam.pitch), cdz = Math.cos(cam.yaw) * Math.cos(cam.pitch);
        const ah = raycast(camera.position.x, camera.position.y, camera.position.z, cdx, cdy, cdz, w.range, me, true);
        const ax = camera.position.x + cdx * ah.d, ay = camera.position.y + cdy * ah.d, az = camera.position.z + cdz * ah.d;
        const ox = me.x + rx * .25 * shoulder, oy = me.y + me.headY - .1, oz = me.z + rz * .25 * shoulder;
        let dx = ax - ox, dy = ay - oy, dz = az - oz; const l = Math.hypot(dx, dy, dz); dx /= l; dy /= l; dz /= l;
        const segs = fire(me, ox, oy, oz, dx, dy, dz, currentSpread());
        segs.push(WIDS.indexOf(me.wid));
        if (NET.mode !== 'solo') { if (NET.mode === 'client') toHost({ t: 'shot', a: segs }); else bcast({ t: 'shot', a: segs, by: me.id }); }
        me.bloom = Math.min(.05, me.bloom + w.recoil * .35);
        cam.pitch = Math.min(1.2, cam.pitch + w.recoil * (ad ? .55 : .8) * MR(.8, 1.2)); cam.yaw += MR(-.5, .5) * w.recoil * .5;
        if (s.mag === 0 && me.ammo[w.ammo] > 0) setTimeout(startReload, 150);
      }
    }
  }
  triggerPull = false;
  autoPickup();
  // revive
  const mate = nearbyMate();
  if (mate && useHeld) { if (reviveTgt !== mate) { reviveTgt = mate; reviveT = 0; } reviveT += dt; if (reviveT >= 4) { toHost({ t: 'revive', id: mate.id }); mate.downed = false; reviveT = 0; reviveTgt = null; } }
  else { reviveT = 0; reviveTgt = null; }
  // prompts
  const it = nearbyLoot(2.4), pr = $('prompt');
  if (mate) { pr.hidden = false; pr.innerHTML = '<kbd>E</kbd>'; pr.append('Mantén per reanimar ' + mate.name); }
  else if (it && it.k === 'w' && !me.downed) { pr.hidden = false; pr.innerHTML = '<kbd>E</kbd>'; pr.append('Agafar ' + LOOT_NAME(it)); }
  else if (it && !me.downed) { pr.hidden = false; pr.innerHTML = '<kbd>E</kbd>'; pr.append(LOOT_NAME(it)); }
  else pr.hidden = true;
  if (isTouch) { $('tUse').hidden = !(mate || it); $('tUse').textContent = mate ? 'REVIU' : 'AGAFA'; }
  const pg = $('prog'); if (reviveT > 0) { pg.hidden = false; $('progTxt').textContent = 'Reanimant ' + mate.name; $('progBar').style.width = (reviveT / 4 * 100) + '%'; } else if (me.healT > 0) { pg.hidden = false; $('progTxt').textContent = me.healKind === 'kit' ? 'Farmaciola' : 'Bena'; $('progBar').style.width = ((1 - me.healT / me.healMax) * 100) + '%'; } else if (me.reloadT > 0) { pg.hidden = false; $('progTxt').textContent = 'Recarregant'; $('progBar').style.width = ((1 - me.reloadT / WEAP[me.wid].reload) * 100) + '%'; } else pg.hidden = true;
}
function updateOthers(dt) {
  const host = NET.mode !== 'client';
  for (const c of chars) {
    if (c === me) continue;
    if (c.real || !host) { // networked: smooth toward target
      if (!c.net) continue; const k = Math.min(1, dt * 12);
      if (c.state === 'plane') { c.visible = false; continue; } c.visible = c.alive || (c.deadT || 0) < 600;
      const dx = c.tx - c.x, dz = c.tz - c.z; c.vx = lerp(c.vx, dx * 10, k * .5); c.vz = lerp(c.vz, dz * 10, k * .5);
      c.x += dx * k; c.y += (c.ty - c.y) * k; c.z += dz * k; c.yaw += angDiff(c.yaw, c.tyaw) * k; c.onGround = true;
      if (c.flashT > 0) { c.flashT -= dt; if (c.flashT <= 0 && c.flash) c.flash.visible = false; } if (c.recoilT > 0) c.recoilT -= dt;
      continue;
    }
    if (!c.alive) continue;
    if (c.state === 'plane') { if (plane.active && (now - plane.t0) * plane.speed / plane.len >= c.ai.jumpAt) jumpOut(c); else { c.visible = false; continue; } }
    c.visible = true;
    if (c.state === 'fall' || c.state === 'chute') { const dx = c.ai.land[0] - c.x, dz = c.ai.land[1] - c.z, d = Math.hypot(dx, dz) || 1; c.yaw = Math.atan2(dx, dz); dropUpdate(c, dt, d > 5 ? dx / d : 0, d > 5 ? dz / d : 0, false); if (c.state === 'ground') { c.hittable = true; c.ai.think = 0; } continue; }
    if (c.flashT > 0) { c.flashT -= dt; if (c.flashT <= 0 && c.flash) c.flash.visible = false; } if (c.recoilT > 0) c.recoilT -= dt;
    botUpdate(c, dt);
    if (Math.hypot(c.x - zone.cx, c.z - zone.cz) > zone.r && matchT > 5) { c.hp -= zone.dps * dt; c.lastHurt = now; if (c.hp <= 0) killBot(c, null, 'fist'); }
  }
}
let last = performance.now(), titleA = 0;
function frame(t) {
  requestAnimationFrame(frame);
  const dt = Math.min(.05, (t - last) / 1000); last = t; now += dt; uTime.value = now; sndBudget = 0;
  if (state === 'title') {
    titleA += dt * .03; const x = Math.cos(titleA) * 260, z = Math.sin(titleA) * 260; camera.position.set(x, 95, z); camera.lookAt(x * .2, 20, z * .2); grass.update(x * .25, z * .25);
    if (camera.fov !== 60) { camera.fov = 60; camera.updateProjectionMatrix(); }
  }
  if (state === 'play' || state === 'pause' || state === 'end') {
    matchT += dt;
    if (state !== 'end') {
      if (NET.mode !== 'client') { if (matchT > 1) zoneUpdate(dt); }
      else if (zone.mode === 'wait' || zone.mode === 'shrink') zone.t += dt;
      if (state !== 'end') updateMe(dt);
      updateOthers(dt);
      if (NET.mode === 'host') hostSnapshot(dt);
      if (NET.mode === 'client' && me) { stAcc += dt; if (stAcc > .066) { stAcc = 0; toHost({ t: 'st', s: packState(me) }); } }
    }
    // plane
    if (plane.active) { const [x, z, k] = plane.pos(now - plane.t0); plane.g.position.set(x, plane.y, z); plane.g.rotation.y = Math.atan2(plane.bx - plane.ax, plane.bz - plane.az); for (const p of plane.props) p.rotation.z += dt * 40; if (k >= 1 && chars.every(c => c.state !== 'plane')) { plane.active = false; plane.g.visible = false; } }
    if (AC && planeSnd) { const d = plane.active ? camera.position.distanceTo(plane.g.position) : 1e4; planeSnd.gain.value = clamp(1 - d / 600, 0, 1) * .25; windSnd.gain.value = me && (me.state === 'fall') ? .25 : me && me.state === 'chute' ? .08 : 0; }
    if (me) updateCamera(dt);
    for (const c of chars) poseHuman(c, dt, camera.position.distanceTo(c.m.root.position));
    for (const it of loot.values()) it.mesh.visible = Math.abs(it.x - camera.position.x) < 90 && Math.abs(it.z - camera.position.z) < 90;
    if (me) { grass.update(camera.position.x, camera.position.z); updateHUD(dt); }
    zoneMesh.scale.set(Math.max(1, zone.r), 700, Math.max(1, zone.r)); zoneMesh.position.x = zone.cx; zoneMesh.position.z = zone.cz;
    hurtFlash = Math.max(0, hurtFlash - dt * 1.5);
    if (finalPass) { finalPass.uniforms.uDmg.value = Math.max(hurtFlash, me && me.alive && me.hp < 30 ? .35 : 0); finalPass.uniforms.uLow.value = me && me.downed ? 1 : me && me.alive ? clamp((40 - me.hp) / 40, 0, 1) * .5 : 0; }
  }
  for (const tr of trMesh) if (tr.t > 0) { tr.t -= dt; if (tr.t <= 0) tr.m.visible = false; }
  if (flashLight.intensity > 0) flashLight.intensity = Math.max(0, flashLight.intensity - dt * 60);
  dust.update(dt); sparks.update(dt); blood.update(dt); splash.update(dt);
  const ps = renderer.domElement.height / (2 * Math.tan(camera.fov * Math.PI / 360)); dust.mat.uniforms.scale.value = sparks.mat.uniforms.scale.value = blood.mat.uniforms.scale.value = splash.mat.uniforms.scale.value = ps;
  sun.position.set(camera.position.x + SUN.x * 400, SUN.y * 400 + camera.position.y * .2, camera.position.z + SUN.z * 400); sun.target.position.set(camera.position.x, camera.position.y * .2, camera.position.z);
  sky.position.copy(camera.position); vegLOD(camera.position.x, camera.position.z);
  if (waterN) waterN.offset.set(now * .004, now * .003);
  if (composer) composer.render(); else renderer.render(scene, camera);
}
buildMapImage();
requestAnimationFrame(frame);
const ready = () => { loadMsg.textContent = hasPeer ? 'Illa a punt. Juga sol o crea una sala per jugar amb amics.' : "Illa a punt. El multijugador no s'ha pogut carregar (sense connexió)."; $('solo').disabled = false; $('host').disabled = !hasPeer; $('join').disabled = !hasPeer; };
{
  let done = 0; const total = 11; loadMsg.textContent = 'Carregant personatges i models… 0%';
  if (window.THREE && THREE.GLTFLoader && THREE.SkeletonUtils) loadAssets(() => { done++; loadMsg.textContent = 'Carregant personatges i models… ' + Math.round(done / total * 100) + '%'; })
    .then(ready).catch(e => { console.warn('assets', e); AS.body = null; ready(); });
  else ready();
}
window.__iz = { chars, get me() { return me; }, zone, loot, NET, plane, AS, CL, GRIP };
$('name').onchange = () => store.set('name', myName());
})();
