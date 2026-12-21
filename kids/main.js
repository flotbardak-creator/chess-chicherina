import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/GLTFLoader.js';
import { OrbitControls } from 'three/addons/OrbitControls.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { audio } from './audio.js';
import { initialState, fromFen, legalMoves, applyMove, status, posKey, chooseMove, sqName } from './chess.js';
import { TASKS, GROUPS } from './lessons.js';
import { solutionsFor, mvName } from './solver.js';

// ---------------------------------------------------------------- настройки
const MODEL_FILES = ['Knight', 'Mage', 'Barbarian', 'Rogue', 'Rogue_Hooded'];
const BODY = /(Body|Head|Head_Hooded|ArmLeft|ArmRight|LegLeft|LegRight)$/;
// какую фигуру играет какой герой, что у него в руках и какого он роста (в клетках)
const PIECES = {
  P: { model: 'Rogue_Hooded', keep: ['Knife', 'Rogue_Cape'], h: 0.82, name: 'Пешка', attack: '1H_Melee_Attack_Slice_Horizontal' },
  N: { model: 'Barbarian', keep: ['1H_Axe', 'Barbarian_Round_Shield', 'Barbarian_Cape'], h: 1.2, name: 'Конь', attack: '1H_Melee_Attack_Chop', jump: true, mask: 'horse' },
  B: { model: 'Mage', keep: ['2H_Staff', 'Mage_Hat', 'Mage_Cape'], h: 1.2, name: 'Слон', attack: 'Spellcast_Shoot', magic: true, hat: 'elephant' },
  R: { model: 'Knight', keep: ['1H_Sword', 'Rectangle_Shield', 'Knight_Cape'], h: 1.15, name: 'Ладья', attack: '1H_Melee_Attack_Chop', hat: 'tower' },
  Q: { model: 'Rogue', keep: ['Knife', 'Knife_Offhand', 'Rogue_Cape'], h: 1.3, name: 'Ферзь', attack: '1H_Melee_Attack_Slice_Horizontal', crown: 'queen' },
  K: { model: 'Knight', keep: ['2H_Sword', 'Knight_Cape'], h: 1.6, name: 'Король', attack: '2H_Melee_Attack_Chop', crown: 'king' },
};
const TEAM = {
  w: { tint: new THREE.Color(1.0, 0.92, 0.66), base: 0xffb81f, ring: 0xffe27a },
  b: { tint: new THREE.Color(0.55, 0.68, 1.0), base: 0x4d6dff, ring: 0x9fb4ff },
};
const SIZE = 0.8;
const TEAM_NAME = { w: 'Солнечные', b: 'Лунные' };
const TEAM_HUE = { w: 44, b: 218 };
const LEVEL_NAMES = { 1: 'Малыш', 2: 'Умник', 3: 'Мудрец' };

// ---------------------------------------------------------------- сцена
const canvas = document.getElementById('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2.5));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.setClearAlpha(0);
const scene = new THREE.Scene();
scene.fog = new THREE.Fog(0xdaf3ff, 30, 95);
const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 200);
const controls = new OrbitControls(camera, canvas);
controls.enablePan = false;
controls.enableDamping = true;
controls.dampingFactor = 0.12;
controls.minPolarAngle = 0.25;
controls.maxPolarAngle = 1.38;
controls.minDistance = 7;
controls.maxDistance = 30;
controls.target.set(0, 0.3, 0);

scene.add(new THREE.HemisphereLight(0xdff2ff, 0x9bd48a, 1.1));
const rim = new THREE.DirectionalLight(0xb8d8ff, 1.0);   // холодная контровая подсветка: фигуры отделяются от фона
rim.position.set(-8, 7, -9); scene.add(rim);
const fill = new THREE.DirectionalLight(0xffd9b0, 0.6);
fill.position.set(-6, 4, 8); scene.add(fill);
const sun = new THREE.DirectionalLight(0xfff1d0, 2.4);
sun.position.set(6, 13, 7);
sun.castShadow = true;
sun.shadow.mapSize.set(3072, 3072);
Object.assign(sun.shadow.camera, { left: -6.2, right: 6.2, top: 6.2, bottom: -6.2, near: 1, far: 40 });
sun.shadow.radius = 3;
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.02;
scene.add(sun);

const toonGrad = (() => {
  const t = new THREE.DataTexture(new Uint8Array([120, 120, 120, 255, 205, 205, 205, 255, 255, 255, 255, 255]), 3, 1, THREE.RGBAFormat);
  t.minFilter = t.magFilter = THREE.NearestFilter; t.needsUpdate = true; return t;
})();
const TMP = new THREE.Vector3();
function cellPos(sq, y = 0) { return new THREE.Vector3((sq & 7) - 3.5, y, 3.5 - (sq >> 3)); }
function pos2sq(x, z) {
  const f = Math.round(x + 3.5), r = Math.round(3.5 - z);
  return f < 0 || f > 7 || r < 0 || r > 7 ? -1 : f + 8 * r;
}

function fitCamera(keepAngles) {
  const w = innerWidth, h = innerHeight, aspect = w / h;
  renderer.setSize(w, h, false);
  camera.aspect = aspect;
  camera.fov = aspect < 0.8 ? 58 : 40;
  const vt = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  const dist = Math.max(12, 5.6 / (vt * Math.min(aspect, 1.6)));
  if (keepAngles) {
    const off = camera.position.clone().sub(controls.target);
    off.setLength(dist);
    camera.position.copy(controls.target).add(off);
  } else {
    const polar = aspect < 0.8 ? 0.5 : 0.66;
    camera.position.set(0, dist * Math.cos(polar), dist * Math.sin(polar));
  }
  camera.updateProjectionMatrix();
  controls.update();
}
fitCamera(false);
addEventListener('resize', () => fitCamera(true));

// ---------------------------------------------------------------- текстуры-«спрайты»
function canvasTex(size, draw) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  draw(c.getContext('2d'), size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
const cloudTex = canvasTex(128, (g, s) => {
  const r = g.createRadialGradient(s / 2, s / 2, 2, s / 2, s / 2, s / 2);
  r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.55, 'rgba(255,255,255,.85)'); r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r; g.fillRect(0, 0, s, s);
});
const starTex = canvasTex(128, (g, s) => {
  g.translate(s / 2, s / 2); g.fillStyle = '#ffe14d'; g.strokeStyle = '#fff6b0'; g.lineWidth = 6; g.beginPath();
  for (let i = 0; i < 10; i++) { const a = i * Math.PI / 5 - Math.PI / 2, r = i % 2 ? 22 : 56; g.lineTo(Math.cos(a) * r, Math.sin(a) * r); }
  g.closePath(); g.fill(); g.stroke();
});
const glowTex = canvasTex(128, (g, s) => {
  const r = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.3, 'rgba(190,150,255,.9)'); r.addColorStop(1, 'rgba(120,80,255,0)');
  g.fillStyle = r; g.fillRect(0, 0, s, s);
});

// ---------------------------------------------------------------- анимации-помощники
const effects = [];
const easeIO = (k) => (k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2);
const lin = (k) => k;
function tween(dur, fn, ease = easeIO) {
  return new Promise((res) => {
    let t = 0;
    effects.push((dt) => {
      t += dt;
      const k = Math.min(1, t / Math.max(dur, 1e-4));
      fn(ease(k), k);
      if (k >= 1) { res(); return true; }
      return false;
    });
  });
}
const wait = (s) => tween(s, () => {}, lin);
const rand = (a, b) => a + Math.random() * (b - a);

function sprite(tex, size, color = 0xffffff, opacity = 1) {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, color, transparent: true, depthWrite: false, opacity, fog: false }));
  s.scale.setScalar(size);
  scene.add(s);
  return s;
}
const popTexCache = {};
function popText(txt, col) {
  const k = txt + col;
  if (!popTexCache[k]) popTexCache[k] = canvasTex(256, (g, s) => {
    g.font = '900 ' + (s * 0.42) + 'px Nunito, Arial Rounded MT Bold, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.lineJoin = 'round'; g.lineWidth = s * 0.09; g.strokeStyle = '#1c1233'; g.strokeText(txt, s / 2, s / 2);
    g.fillStyle = col; g.fillText(txt, s / 2, s / 2);
  });
  return popTexCache[k];
}
function popWord(pos, txt, col = '#ffe14d') {
  const s = sprite(popText(txt, col), 1.2, 0xffffff, 1);
  const p0 = pos.clone(); p0.y += 1.1;
  tween(0.9, (k) => {
    s.position.set(p0.x, p0.y + k * 0.7, p0.z);
    const pop = k < 0.2 ? k / 0.2 * 1.25 : 1.25 - Math.min(0.25, (k - 0.2)); s.scale.setScalar(1.3 * pop);
    s.material.opacity = k < 0.7 ? 1 : 1 - (k - 0.7) / 0.3; s.material.rotation = Math.sin(k * 10) * 0.12;
  }, lin).then(() => { scene.remove(s); s.material.dispose(); });
}
const POPWORDS = ['ПУФ!', 'БАМ!', 'УХ!', 'ТЮК!'];
function poof(pos) {
  audio.poof();
  popWord(pos, POPWORDS[Math.floor(rand(0, POPWORDS.length))], ['#ffe14d', '#ff9ad5', '#8be9ff'][Math.floor(rand(0, 3))]);
  const base = pos.clone(); base.y += 0.55;
  for (let i = 0; i < 9; i++) {
    const s = sprite(cloudTex, 0.4, 0xffffff, 0.95);
    const a = rand(0, 6.28), d = rand(0.1, 0.55), p0 = base.clone().add(new THREE.Vector3(Math.cos(a) * 0.1, rand(-0.2, 0.3), Math.sin(a) * 0.1));
    const dir = new THREE.Vector3(Math.cos(a) * d, rand(0.1, 0.5), Math.sin(a) * d);
    const sz = rand(0.9, 1.5);
    tween(rand(0.6, 0.9), (k) => { s.position.copy(p0).addScaledVector(dir, k); s.scale.setScalar(0.4 + sz * k); s.material.opacity = 0.95 * (1 - k); }, lin)
      .then(() => { scene.remove(s); s.material.dispose(); });
  }
  for (let i = 0; i < 22; i++) {
    const s = sprite(starTex, 0.25, [0xffffff, 0xffd0f0, 0xfff09a, 0xa8f0ff][i % 4], 1);
    const a = rand(0, 6.28), d = rand(0.5, 1.3), vy = rand(0.6, 1.8);
    const p0 = base.clone();
    tween(rand(0.7, 1.1), (k) => {
      s.position.set(p0.x + Math.cos(a) * d * k, p0.y + vy * k - 1.5 * k * k, p0.z + Math.sin(a) * d * k);
      s.scale.setScalar(0.28 * (1 - k * 0.5)); s.material.opacity = 1 - k * k; s.material.rotation = k * 4;
    }, lin).then(() => { scene.remove(s); s.material.dispose(); });
  }
}
function sparks(pos, n = 7) {
  for (let i = 0; i < n; i++) {
    const s = sprite(starTex, 0.3, 0xffffff, 1);
    const a = rand(0, 6.28), d = rand(0.3, 0.7);
    const p0 = pos.clone(); p0.y += 0.7;
    tween(0.45, (k) => { s.position.set(p0.x + Math.cos(a) * d * k, p0.y + 0.4 * k, p0.z + Math.sin(a) * d * k); s.material.opacity = 1 - k; }, lin)
      .then(() => { scene.remove(s); s.material.dispose(); });
  }
}
async function bolt(from, to) {
  const s = sprite(glowTex, 0.7, 0xffffff, 1);
  const a = from.clone(); a.y += 0.9; const b = to.clone(); b.y += 0.7;
  await tween(0.3, (k) => s.position.lerpVectors(a, b, k), lin);
  scene.remove(s); s.material.dispose();
}

// ---------------------------------------------------------------- доска и сказочный мир
const world = new THREE.Group();
scene.add(world);
const ground = new THREE.Mesh(new THREE.CircleGeometry(90, 64), new THREE.MeshStandardMaterial({ color: 0x8fd96b, roughness: 1 }));
ground.rotation.x = -Math.PI / 2; ground.position.y = -0.31; ground.receiveShadow = true;
world.add(ground);

const cellMats = [new THREE.MeshStandardMaterial({ color: 0xfff0cf, roughness: 0.9 }), new THREE.MeshStandardMaterial({ color: 0x86cf86, roughness: 0.9 })];
const cells = [];
for (let s = 0; s < 64; s++) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(1, 0.2, 1), cellMats[((s & 7) + (s >> 3)) % 2]);
  m.position.copy(cellPos(s, -0.1)); m.receiveShadow = true; world.add(m); cells.push(m);
}
const wood = new THREE.MeshStandardMaterial({ color: 0xb87a43, roughness: 0.8 });
const under = new THREE.Mesh(new THREE.BoxGeometry(8.0, 0.25, 8.0), wood); under.position.y = -0.3; world.add(under);
for (const [w, d, x, z] of [[9.6, 0.8, 0, 4.4], [9.6, 0.8, 0, -4.4], [0.8, 8, 4.4, 0], [0.8, 8, -4.4, 0]]) {
  const f = new THREE.Mesh(new THREE.BoxGeometry(w, 0.32, d), wood);
  f.position.set(x, -0.16, z); f.receiveShadow = true; f.castShadow = true; world.add(f);
}
function label(txt, x, z, rot = 0) {
  const t = canvasTex(64, (g, s) => { g.font = '900 44px Nunito, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#fff1c8'; g.fillText(txt, s / 2, s / 2 + 2); });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.5), new THREE.MeshBasicMaterial({ map: t, transparent: true }));
  m.rotation.x = -Math.PI / 2; m.rotation.z = rot; m.position.set(x, 0.005, z); world.add(m);
}
for (let i = 0; i < 8; i++) {
  const ch = 'abcdefgh'[i];
  label(ch, i - 3.5, 4.4); label(ch, i - 3.5, -4.4, Math.PI);
  label(String(i + 1), -4.4, 3.5 - i, Math.PI / 2); label(String(i + 1), 4.4, 3.5 - i, -Math.PI / 2);
}

function tree(x, z, s = 1) {
  const g = new THREE.Group();
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.2 * s, 0.28 * s, 1.6 * s, 8), new THREE.MeshStandardMaterial({ color: 0x8a5a33 }));
  trunk.position.y = 0.8 * s - 0.3; trunk.castShadow = true; g.add(trunk);
  const col = [0x46b86a, 0x5cc96b, 0x3fae7a][Math.floor(rand(0, 3))];
  for (let i = 0; i < 3; i++) {
    const c = new THREE.Mesh(new THREE.IcosahedronGeometry((1.15 - i * 0.25) * s, 1), new THREE.MeshStandardMaterial({ color: col, flatShading: true }));
    c.position.y = (1.9 + i * 0.85) * s - 0.3; c.castShadow = true; g.add(c);
  }
  g.position.set(x, 0, z); world.add(g);
}
function mushroom(x, z, s = 1) {
  const g = new THREE.Group();
  const st = new THREE.Mesh(new THREE.CylinderGeometry(0.12 * s, 0.16 * s, 0.4 * s, 10), new THREE.MeshStandardMaterial({ color: 0xfff3dc }));
  st.position.y = 0.2 * s - 0.3; g.add(st);
  const cap = new THREE.Mesh(new THREE.SphereGeometry(0.34 * s, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0xff4d5e }));
  cap.position.y = 0.38 * s - 0.3; cap.castShadow = true; g.add(cap);
  for (let i = 0; i < 5; i++) {
    const d = new THREE.Mesh(new THREE.SphereGeometry(0.05 * s, 6, 6), new THREE.MeshBasicMaterial({ color: 0xffffff }));
    const a = i * 1.25, r = 0.22 * s; d.position.set(Math.cos(a) * r, (0.38 + 0.14 + (i % 2) * 0.06) * s - 0.3, Math.sin(a) * r); g.add(d);
  }
  g.position.set(x, 0, z); world.add(g);
}
function bush(x, z, s = 1) {
  const g = new THREE.Group();
  const m = new THREE.MeshToonMaterial({ color: [0x4cc26b, 0x3fae6a, 0x5cd072][Math.floor(rand(0, 3))], gradientMap: toonGrad });
  for (let i = 0; i < 3; i++) {
    const b = new THREE.Mesh(new THREE.IcosahedronGeometry((0.42 - i * 0.07) * s, 1), m);
    b.position.set((i - 1) * 0.4 * s, (0.2 + (i === 1 ? 0.12 : 0)) * s - 0.3, (i % 2) * 0.15 * s); b.castShadow = true; g.add(b);
  }
  for (let i = 0; i < 5; i++) {
    const a = rand(0, 6.28), d = new THREE.Mesh(new THREE.SphereGeometry(0.06 * s, 6, 6), new THREE.MeshBasicMaterial({ color: [0xff5a7a, 0xffd23a, 0xffffff][i % 3] }));
    d.position.set(Math.cos(a) * 0.5 * s, rand(0.25, 0.55) * s - 0.3, Math.sin(a) * 0.35 * s + 0.3); g.add(d);
  }
  g.position.set(x, 0, z); world.add(g);
}
function rock(x, z, s = 1) {
  const r = new THREE.Mesh(new THREE.DodecahedronGeometry(0.35 * s, 0), new THREE.MeshToonMaterial({ color: 0xb9b4c4, gradientMap: toonGrad }));
  r.position.set(x, 0.05 * s - 0.3, z); r.rotation.set(rand(0, 3), rand(0, 3), 0); r.scale.y = 0.7; r.castShadow = true; world.add(r);
}
// угловые столбики с золотыми шариками
for (const [x, z] of [[-4.5, -4.5], [4.5, -4.5], [-4.5, 4.5], [4.5, 4.5]]) {
  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.24, 0.7, 12), wood); post.position.set(x, 0.05, z); post.castShadow = true; world.add(post);
  const orb = new THREE.Mesh(new THREE.SphereGeometry(0.22, 16, 12), new THREE.MeshStandardMaterial({ color: 0xffd23a, metalness: 0.4, roughness: 0.3, emissive: 0x8a5a00, emissiveIntensity: 0.3 }));
  orb.position.set(x, 0.55, z); orb.castShadow = true; world.add(orb);
}
[[-6.5, 4.2], [7, 4.8], [-7.4, -3.6], [7.6, -2.8], [-3.2, -7.2], [3.6, -7.6], [-8.8, 5.5], [9, 6]].forEach(([x, z], i) => bush(x, z, 0.9 + (i % 3) * 0.25));
[[-6.1, 2.6], [6.4, 1.9], [-5.2, -6.6], [5.6, -6.2], [7.8, 7], [-7.6, 6.6], [-6.4, -2.2]].forEach(([x, z], i) => rock(x, z, 0.8 + (i % 3) * 0.35));
const treeSpots = [[-8, -6], [8.5, -5.5], [-10, 1], [10.5, 2], [-7, 8], [7.5, 8.5], [0, -10], [-13, -9], [13, -9], [-12, 8], [12, 9], [4, -12], [-5, -12], [15, 0], [-16, 1]];
treeSpots.forEach(([x, z], i) => tree(x, z, 1 + (i % 3) * 0.18));
[[-5.6, 5.8], [5.8, 5.4], [-6, -5.5], [6.2, -5.2], [-6.8, 0.4], [6.9, -1.4]].forEach(([x, z], i) => mushroom(x, z, 0.9 + (i % 3) * 0.3));
const flowerCols = [0xff7ab8, 0xffe14d, 0xffffff, 0xc58bff, 0xff9a4d];
for (let i = 0; i < 90; i++) {
  const a = rand(0, 6.28), r = rand(6.2, 16);
  const x = Math.cos(a) * r, z = Math.sin(a) * r;
  const f = new THREE.Mesh(new THREE.SphereGeometry(0.1, 6, 6), new THREE.MeshStandardMaterial({ color: flowerCols[i % 5] }));
  f.position.set(x, -0.1, z); world.add(f);
  const st = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.25, 4), new THREE.MeshStandardMaterial({ color: 0x3a9a4a }));
  st.position.set(x, -0.22, z); world.add(st);
}
// радуга
['#ff5a5a', '#ff9d3d', '#ffe14d', '#6fd96b', '#5ab4ff', '#9a7bff'].forEach((c, i) => {
  const r = new THREE.Mesh(new THREE.TorusGeometry(22 - i * 0.9, 0.5, 8, 60, Math.PI), new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.85, fog: false }));
  r.position.set(-6, -3, -38); world.add(r);
});
// облака
const clouds = [];
for (let i = 0; i < 9; i++) {
  const g = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, emissive: 0xffffff, emissiveIntensity: 0.35 });
  for (let j = 0; j < 5; j++) {
    const b = new THREE.Mesh(new THREE.SphereGeometry(rand(0.8, 1.5), 10, 8), mat);
    b.position.set(j * 1.1 - 2.2, rand(-0.2, 0.4), rand(-0.4, 0.4)); g.add(b);
  }
  g.position.set(rand(-35, 35), rand(9, 17), rand(-40, -8)); g.userData.v = rand(0.15, 0.4);
  world.add(g); clouds.push(g);
}

// ---------------------------------------------------------------- загрузка героев
const gltfs = {};
const clipMaps = {};
async function loadModels(onProgress) {
  const loader = new GLTFLoader();
  const part = {};
  await Promise.all(MODEL_FILES.map(async (n) => {
    const g = await loader.loadAsync(`models/${n}.glb`, (e) => {
      part[n] = e.total ? e.loaded / e.total : 0;
      onProgress(Object.values(part).reduce((a, b) => a + b, 0) / MODEL_FILES.length);
    });
    gltfs[n] = g;
    clipMaps[n] = Object.fromEntries(g.animations.map((a) => [a.name, a]));
  }));
  onProgress(1);
}

function rgb2hsl(r, g, b) {
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
  if (!d) return [0, 0, l];
  const s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
  let h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s, l];
}
function hsl2rgb(h, s, l) {
  const k = (n) => (n + h / 30) % 12, a = s * Math.min(l, 1 - l);
  const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return [f(0), f(8), f(4)];
}
const teamTex = {};
function teamTexture(src, color) {
  const key = src.uuid + color;
  if (teamTex[key] !== undefined) return teamTex[key];
  const img = src.image;
  if (!img || !img.width) return (teamTex[key] = null);
  const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
  const g = c.getContext('2d'); g.drawImage(img, 0, 0);
  const d = g.getImageData(0, 0, c.width, c.height), px = d.data;
  const hue = TEAM_HUE[color];
  for (let i = 0; i < px.length; i += 4) {
    let [h, sat, l] = rgb2hsl(px[i] / 255, px[i + 1] / 255, px[i + 2] / 255);
    // красим яркие «тканевые» цвета; кожа, кожаные ремни, волосы и металл остаются
    if (sat > 0.22 && !(h >= 8 && h <= 50) && l > 0.08) {
      h = hue; sat = Math.min(1, sat * 0.95 + 0.05);
      l = color === 'w' ? Math.min(0.82, l * 0.7 + 0.3) : Math.min(0.8, l * 0.9 + 0.12);
      if (color === 'w') sat = Math.min(1, sat + 0.15);
      const [r, gg, b] = hsl2rgb(h, sat, l);
      px[i] = r * 255; px[i + 1] = gg * 255; px[i + 2] = b * 255;
    }
  }
  g.putImageData(d, 0, 0);
  const t = new THREE.CanvasTexture(c);   // новая текстура: clone() делит картинку с оригиналом
  t.flipY = src.flipY; t.colorSpace = src.colorSpace; t.wrapS = src.wrapS; t.wrapT = src.wrapT;
  t.magFilter = src.magFilter; t.minFilter = src.minFilter; t.anisotropy = 16;
  return (teamTex[key] = t);
}

// чёрная обводка: «вывернутая» копия меша, раздутая вдоль нормалей
function crisp(m) {   // тёмные линии складок и граней: одежда выглядит чётче
  m.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <dithering_fragment>',
      'float crease = clamp(length(fwidth(normal)) * 3.0, 0.0, 1.0);\n gl_FragColor.rgb *= 1.0 - crease * 0.32;\n #include <dithering_fragment>');
  };
  m.customProgramCacheKey = () => 'crisp';
  return m;
}
function outlineMat(w) {
  const m = new THREE.MeshBasicMaterial({ color: 0x1c1233, side: THREE.BackSide, fog: false });
  m.onBeforeCompile = (sh) => { sh.vertexShader = sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n transformed += normalize(normal) * ' + w.toFixed(5) + ';'); };
  m.customProgramCacheKey = () => 'ol' + w.toFixed(5);
  return m;
}
const smoothCache = {};
function smoothGeo(geo) {   // сглаженные нормали: контур без разрывов на рёбрах
  if (smoothCache[geo.uuid]) return smoothCache[geo.uuid];
  const g2 = geo.clone(), pos = g2.attributes.position, nor = g2.attributes.normal;
  const sum = new Map(), key = (i) => Math.round(pos.getX(i) * 2000) + ',' + Math.round(pos.getY(i) * 2000) + ',' + Math.round(pos.getZ(i) * 2000);
  for (let i = 0; i < pos.count; i++) {
    const k = key(i); let a = sum.get(k); if (!a) { a = [0, 0, 0]; sum.set(k, a); }
    a[0] += nor.getX(i); a[1] += nor.getY(i); a[2] += nor.getZ(i);
  }
  const out = new Float32Array(nor.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const a = sum.get(key(i)), l = Math.hypot(a[0], a[1], a[2]) || 1;
    out[i * 3] = a[0] / l; out[i * 3 + 1] = a[1] / l; out[i * 3 + 2] = a[2] / l;
  }
  g2.setAttribute('normal', new THREE.BufferAttribute(out, 3));
  return (smoothCache[geo.uuid] = g2);
}
function addOutline(mesh, worldW) {
  if (mesh.userData.ol || !mesh.geometry || !mesh.geometry.attributes.normal) return;
  const ws = new THREE.Vector3(); mesh.getWorldScale(ws);
  const w = worldW / Math.max(ws.x, 1e-4);
  mesh.geometry.computeBoundingSphere();
  if (mesh.geometry.boundingSphere.radius * ws.x < 0.035) return;   // совсем мелочь (глазки) без контура
  const mat = outlineMat(w);
  let ol;
  const sg = smoothGeo(mesh.geometry);
  if (mesh.isSkinnedMesh) { ol = new THREE.SkinnedMesh(sg, mat); ol.bind(mesh.skeleton, mesh.bindMatrix); }
  else ol = new THREE.Mesh(sg, mat);
  ol.position.copy(mesh.position); ol.quaternion.copy(mesh.quaternion); ol.scale.copy(mesh.scale);
  ol.frustumCulled = false; ol.userData.isOutline = true;
  mesh.userData.ol = ol;
  mesh.parent.add(ol);
}
const teamMats = {};
function teamMat(modelName, color, src) {
  const key = modelName + color + src.uuid;
  if (!teamMats[key]) {
    const tex = src.map ? teamTexture(src.map, color) : null;
    const m = crisp(new THREE.MeshToonMaterial({ gradientMap: toonGrad }));
    if (tex) { m.map = tex; m.color.set(0xffffff); } else m.color.copy(src.color || TEAM[color].tint);
    teamMats[key] = m;
  }
  return teamMats[key];
}
const goldMat = new THREE.MeshStandardMaterial({ color: 0xffd23a, metalness: 0.5, roughness: 0.3, emissive: 0x8a5a00, emissiveIntensity: 0.35 });
const gemRed = new THREE.MeshStandardMaterial({ color: 0xff3b5c, emissive: 0x7a0020, emissiveIntensity: 0.5 });
function makeCrown(kind) {
  const g = new THREE.Group();
  const r = kind === 'king' ? 0.17 : 0.14, h = kind === 'king' ? 0.14 : 0.11;
  const band = new THREE.Mesh(new THREE.CylinderGeometry(r, r * 0.92, h, 16, 1, true), goldMat);
  band.material = goldMat.clone(); band.material.side = THREE.DoubleSide; g.add(band);
  const n = kind === 'king' ? 5 : 4;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const sp = new THREE.Mesh(new THREE.ConeGeometry(r * 0.25, h * 1.1, 6), goldMat);
    sp.position.set(Math.cos(a) * r * 0.92, h * 0.9, Math.sin(a) * r * 0.92); g.add(sp);
    const ball = new THREE.Mesh(new THREE.SphereGeometry(r * 0.12, 8, 6), kind === 'king' ? gemRed : goldMat);
    ball.position.set(Math.cos(a) * r * 0.92, h * 1.5, Math.sin(a) * r * 0.92); g.add(ball);
  }
  if (kind === 'king') {
    const v = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.16, 0.04), goldMat); v.position.y = h * 1.3; // крестик
    const hz = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.04, 0.04), goldMat); hz.position.y = h * 1.45;
    const cr = new THREE.Group(); cr.add(v, hz); cr.position.y = 0.0; g.add(cr);
  }
  return g;
}


function makeHorseHat(color) {
  const coat = color === 'w' ? 0xe3b36a : 0x7d8fc4, mane = color === 'w' ? 0xfff0b0 : 0x26305e, muzzle = color === 'w' ? 0xf6dcae : 0xaab8e6;
  const M = (c, r = 0.8) => new THREE.MeshStandardMaterial({ color: c, roughness: r });
  const g = new THREE.Group();
  const add = (geo, mat, x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) => {
    const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.set(rx, ry, rz); m.scale.set(sx, sy, sz); m.castShadow = true; g.add(m); return m;
  };
  const skull = add(new THREE.SphereGeometry(0.17, 16, 12), M(coat), 0, 0.17, -0.02, 0, 0, 0, 0.92, 1.02, 1.1);
  // морда вперёд и немного вниз
  add(new THREE.CapsuleGeometry(0.085, 0.12, 4, 12), M(coat), 0, 0.11, 0.18, Math.PI / 2 + 0.25, 0, 0);
  add(new THREE.SphereGeometry(0.098, 14, 10), M(muzzle), 0, 0.04, 0.3, 0, 0, 0, 1, 0.9, 1.05);
  for (const sx of [-1, 1]) {
    add(new THREE.SphereGeometry(0.018, 8, 6), M(0x2a1a14), sx * 0.04, 0.06, 0.385);               // ноздри
    add(new THREE.SphereGeometry(0.036, 10, 8), M(0xffffff, 0.4), sx * 0.125, 0.21, 0.09);         // глаза
    add(new THREE.SphereGeometry(0.018, 8, 6), M(0x1a1a1a, 0.3), sx * 0.15, 0.21, 0.115);
    add(new THREE.ConeGeometry(0.045, 0.15, 8), M(coat), sx * 0.085, 0.4, -0.06, -0.15, 0, sx * -0.22); // уши
    add(new THREE.ConeGeometry(0.022, 0.09, 6), M(muzzle), sx * 0.085, 0.395, -0.045, -0.15, 0, sx * -0.22);
  }
  // грива вдоль затылка
  for (let i = 0; i < 6; i++) {
    add(new THREE.BoxGeometry(0.07 - i * 0.004, 0.11, 0.07), M(mane), 0, 0.37 - i * 0.045, -0.12 - i * 0.055, 0.5, 0, 0);
  }
  add(new THREE.BoxGeometry(0.07, 0.1, 0.06), M(mane), 0, 0.37, 0.04, -0.7, 0, 0); // чёлка
  return g;
}

function makeHorseMask(color) {
  const coat = color === 'w' ? 0xe3b36a : 0x7d8fc4, inner = color === 'w' ? 0xb8803c : 0x56669a;
  const mane = color === 'w' ? 0xfff0b0 : 0x26305e, muzzle = color === 'w' ? 0xf6dcae : 0xaab8e6;
  const M = (c, r = 0.8, side = THREE.FrontSide) => new THREE.MeshStandardMaterial({ color: c, roughness: r, side });
  const g = new THREE.Group();
  const add = (geo, mat, x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) => {
    const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.set(rx, ry, rz); m.scale.set(sx, sy, sz); m.castShadow = true; g.add(m); return m;
  };
  // «капюшон» головы коня: охватывает макушку, затылок и виски, лицо спереди открыто
  const shell = add(new THREE.SphereGeometry(0.58, 28, 18, Math.PI / 2 + 0.9, Math.PI * 2 - 1.8, 0, Math.PI * 0.55), M(coat, 0.8, THREE.DoubleSide), 0, 0.1, -0.06, 0, 0, 0, 1, 0.95, 1.02);
  // лошадиная морда: лоб-пластина, идущая вверх-вперёд, и широкий плоский храп с ноздрями спереди
  const plate = add(new THREE.SphereGeometry(0.3, 18, 14), M(coat), 0, 0.62, 0.3, -0.55, 0, 0, 0.8, 1.45, 0.62);   // вытянутая морда (овал)
  add(new THREE.SphereGeometry(0.3, 14, 10), M(muzzle), 0, 0.82, 0.62, -0.2, 0, 0, 1.08, 0.72, 0.62);            // широкий храп, шире переносицы
  add(new THREE.BoxGeometry(0.1, 0.5, 0.04), M(0xfff6e4), 0, 0.68, 0.43, -0.55, 0, 0);                         // белая полоска по морде
  for (const sx of [-1, 1]) {
    add(new THREE.SphereGeometry(0.045, 8, 6), M(0x2a1a14), sx * 0.13, 0.86, 0.78, 0, 0, 0, 1, 1.4, 0.6);       // ноздри
    add(new THREE.SphereGeometry(0.08, 12, 10), M(0xffffff, 0.4), sx * 0.25, 0.56, 0.33);                         // глаза спереди
    add(new THREE.SphereGeometry(0.048, 10, 8), M(0x1a1a1a, 0.3), sx * 0.26, 0.55, 0.405);
    add(new THREE.SphereGeometry(0.02, 6, 6), M(0xffffff, 0.3), sx * 0.255, 0.575, 0.465);
    add(new THREE.ConeGeometry(0.17, 0.5, 10), M(coat), sx * 0.26, 0.9, -0.12, -0.12, 0, sx * -0.2);
    add(new THREE.ConeGeometry(0.095, 0.34, 8), M(inner), sx * 0.26, 0.87, -0.08, -0.12, 0, sx * -0.2);
    add(new THREE.BoxGeometry(0.06, 0.34, 0.2), M(muzzle), sx * 0.44, 0.2, 0.4, 0.3, 0, 0);
  }
  // грива по затылку вниз к шее
  for (let i = 0; i < 6; i++) add(new THREE.BoxGeometry(0.26 - i * 0.015, 0.32, 0.2), M(mane), 0, 0.82 - i * 0.2, -0.28 - i * 0.07, 0.35, 0, 0);
  add(new THREE.BoxGeometry(0.24, 0.3, 0.18), M(mane), 0, 0.84, 0.22, -0.5, 0, 0);                        // чёлка
  return g;
}
function makeElephantHat(color) {
  const skin = color === 'w' ? 0xd2c7b6 : 0x8190b8, inner = color === 'w' ? 0xffc0cf : 0xc9a4e8;
  const M = (c, r = 0.8) => new THREE.MeshStandardMaterial({ color: c, roughness: r });
  const g = new THREE.Group();
  const add = (geo, mat, x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) => {
    const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.set(rx, ry, rz); m.scale.set(sx, sy, sz); m.castShadow = true; g.add(m); return m;
  };
  add(new THREE.SphereGeometry(0.17, 16, 12), M(skin), 0, 0.17, -0.01, 0, 0, 0, 1, 1.05, 1.05);
  for (const sx of [-1, 1]) {
    add(new THREE.SphereGeometry(0.17, 14, 10), M(skin), sx * 0.2, 0.22, -0.04, 0, sx * 0.45, 0, 0.22, 1, 0.95);          // большие уши
    add(new THREE.SphereGeometry(0.13, 12, 8), M(inner), sx * 0.215, 0.22, -0.03, 0, sx * 0.45, 0, 0.18, 0.95, 0.9);
    add(new THREE.SphereGeometry(0.034, 10, 8), M(0xffffff, 0.4), sx * 0.1, 0.2, 0.15);                                     // глаза
    add(new THREE.SphereGeometry(0.017, 8, 6), M(0x1a1a1a, 0.3), sx * 0.115, 0.2, 0.175);
    add(new THREE.ConeGeometry(0.022, 0.16, 8), M(0xfff6e0, 0.4), sx * 0.075, 0.08, 0.2, Math.PI / 2 + 0.35, 0, 0);          // бивни
  }
  // хобот, поднятый вверх (слон трубит)
  const curve = new THREE.CatmullRomCurve3([new THREE.Vector3(0, 0.15, 0.15), new THREE.Vector3(0, 0.1, 0.27), new THREE.Vector3(0, 0.17, 0.37), new THREE.Vector3(0, 0.3, 0.38), new THREE.Vector3(0, 0.38, 0.32)]);
  const trunk = new THREE.Mesh(new THREE.TubeGeometry(curve, 18, 0.05, 10), M(skin)); trunk.castShadow = true; g.add(trunk);
  add(new THREE.SphereGeometry(0.052, 10, 8), M(inner), 0, 0.385, 0.315);
  return g;
}
function makeTowerHat(color) {
  const stone = new THREE.MeshStandardMaterial({ color: 0xc9c2b6, roughness: 0.9 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x4b4458, roughness: 0.8 });
  const team = new THREE.MeshStandardMaterial({ color: TEAM[color].base, roughness: 0.5 });
  const g = new THREE.Group();
  const add = (geo, mat, x, y, z, ry = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.y = ry; m.castShadow = true; g.add(m); return m; };
  add(new THREE.CylinderGeometry(0.17, 0.19, 0.3, 14), stone, 0, 0.15, 0);
  add(new THREE.CylinderGeometry(0.2, 0.2, 0.07, 14), stone, 0, 0.32, 0);
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2;
    add(new THREE.BoxGeometry(0.07, 0.07, 0.06), stone, Math.cos(a) * 0.19, 0.39, Math.sin(a) * 0.19, -a + Math.PI / 2);
  }
  add(new THREE.BoxGeometry(0.06, 0.1, 0.02), dark, 0, 0.2, 0.19);
  add(new THREE.BoxGeometry(0.05, 0.08, 0.02), dark, 0.11, 0.12, 0.14, -0.6);
  add(new THREE.TorusGeometry(0.18, 0.02, 6, 20), team, 0, 0.06, 0).rotation.x = Math.PI / 2;
  add(new THREE.CylinderGeometry(0.008, 0.008, 0.2, 6), dark, 0, 0.5, 0);
  const flag = new THREE.Mesh(new THREE.PlaneGeometry(0.12, 0.08), new THREE.MeshStandardMaterial({ color: TEAM[color].base, side: THREE.DoubleSide }));
  flag.position.set(0.06, 0.55, 0); g.add(flag);
  return g;
}
const HATS = {
  horse: { f: makeHorseHat, s: 1.25, drop: 0.02, back: 0, figurine: true },
  elephant: { f: makeElephantHat, s: 1.3, drop: 0.02, back: 0, figurine: true },
  tower: { f: makeTowerHat, s: 1.9, drop: 0.1, back: 0 },
};

// ---------------------------------------------------------------- фигуры
const pieces = new Set();
const pieceAt = new Array(64).fill(null);
const pickList = [];
const heightCache = {};
function modelHeight(name) {
  if (heightCache[name]) return heightCache[name];
  const m = SkeletonUtils.clone(gltfs[name].scene);
  const rm = [];
  m.traverse((o) => { if (o.isMesh && !BODY.test(o.name)) rm.push(o); });
  rm.forEach((o) => o.removeFromParent());
  m.updateMatrixWorld(true);
  const b = new THREE.Box3().setFromObject(m, true);
  heightCache[name] = (b.max.y - b.min.y) || 1.8;
  return heightCache[name];
}
const idleAngle = (color) => (color === 'w' ? Math.PI : 0);

const FACE = { Knight: { y: -0.195, x: 0.18, z: 0.47 }, Mage: { y: -0.005, x: 0.18, z: 0.47 }, Barbarian: { y: -0.065, x: 0.17, z: 0.47 }, Rogue: { y: -0.085, x: 0.18, z: 0.47 } };
const emblemTex = {};
function getEmblem(color) {
  if (emblemTex[color]) return emblemTex[color];
  return (emblemTex[color] = canvasTex(256, (g, s) => {
    const c = s / 2;
    g.lineJoin = 'round';
    if (color === 'w') {   // солнышко
      g.fillStyle = '#ffd23a'; g.strokeStyle = '#2a1a05'; g.lineWidth = 12;
      for (let i = 0; i < 10; i++) { const a = i * Math.PI / 5; g.beginPath(); g.moveTo(c + Math.cos(a - 0.17) * 70, c + Math.sin(a - 0.17) * 70); g.lineTo(c + Math.cos(a) * 118, c + Math.sin(a) * 118); g.lineTo(c + Math.cos(a + 0.17) * 70, c + Math.sin(a + 0.17) * 70); g.closePath(); g.stroke(); g.fill(); }
      g.beginPath(); g.arc(c, c, 74, 0, 6.3); g.fillStyle = '#ffe97a'; g.stroke(); g.fill();
    } else {               // месяц со звёздочкой
      g.fillStyle = '#cfe0ff'; g.strokeStyle = '#0b1230'; g.lineWidth = 12;
      g.beginPath(); g.arc(c, c, 100, 0, 6.3); g.fill(); g.stroke();
      g.globalCompositeOperation = 'destination-out'; g.beginPath(); g.arc(c + 46, c - 20, 84, 0, 6.3); g.fill(); g.globalCompositeOperation = 'source-over';
      g.beginPath(); g.arc(c, c, 100, 0.9, 5.3); g.stroke();
      g.fillStyle = '#ffe97a'; g.strokeStyle = '#0b1230'; g.lineWidth = 6; g.beginPath();
      for (let i = 0; i < 10; i++) { const r = i % 2 ? 12 : 28, a = -Math.PI / 2 + i * Math.PI / 5; g.lineTo(c + 62 + Math.cos(a) * r, c - 6 + Math.sin(a) * r); }
      g.closePath(); g.fill(); g.stroke();
    }
  }));
}
function addEmblems(model, cfg, color, sc, g) {
  const mat = () => new THREE.MeshBasicMaterial({ map: getEmblem(color), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
  // на щитах: с обеих сторон, плоскость ложится на самую тонкую ось щита
  model.traverse((o) => {
    if (!o.isMesh || !/Shield/.test(o.name) || o.userData.isOutline) return;
    o.geometry.computeBoundingBox();
    const bb = o.geometry.boundingBox, sz = bb.getSize(new THREE.Vector3()), ct = bb.getCenter(new THREE.Vector3());
    const axes = ['x', 'y', 'z'].sort((a, b) => sz[a] - sz[b]), n = axes[0], u = axes[1];
    const ws = new THREE.Vector3(); o.getWorldScale(ws);
    const size = Math.min(sz[axes[1]], sz[axes[2]]) * 0.62;
    for (const sg of [-1, 1]) {
      const pl = new THREE.Mesh(new THREE.PlaneGeometry(size, size), mat());
      pl.userData.noOutline = true; pl.position.copy(ct); pl.position[n] += sg * (sz[n] / 2 + 0.002 / ws.x);
      if (n === 'x') pl.rotation.y = sg * Math.PI / 2; else if (n === 'y') pl.rotation.x = -sg * Math.PI / 2; else pl.rotation.y = sg > 0 ? 0 : Math.PI;
      o.add(pl);
    }
  });
  // на груди: ищем поверхность лучом спереди
  g.updateMatrixWorld(true);
  const body = []; model.traverse((o) => { if (o.isMesh && /Body$/.test(o.name) && !o.userData.isOutline) body.push(o); });
  if (!body.length) return;
  const bb = new THREE.Box3(); body.forEach((b) => bb.expandByObject(b, true));
  const c = bb.getCenter(new THREE.Vector3());
  const ray = new THREE.Raycaster(new THREE.Vector3(c.x, bb.min.y + (bb.max.y - bb.min.y) * (cfg.model === 'Rogue_Hooded' ? 0.5 : 0.5), bb.max.z + 1), new THREE.Vector3(0, 0, -1), 0, 3);
  const hit = ray.intersectObjects(body, false)[0];
  if (!hit) return;
  const bone = model.getObjectByName('chest') || model.getObjectByName('spine'); if (!bone) return;
  const pl = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat()); pl.userData.noOutline = true;
  const wp = hit.point.clone(); wp.z += 0.004;
  bone.add(pl); pl.position.copy(bone.worldToLocal(wp));
  const bq = new THREE.Quaternion(); bone.getWorldQuaternion(bq); pl.quaternion.copy(bq.invert());
  pl.scale.setScalar((cfg.model === 'Rogue_Hooded' ? 0.2 : 0.26) / (sc * bone.getWorldScale(new THREE.Vector3()).x / sc) / 1);
}
const eyeTex = {};
function getEyeTex(lashes) {
  const k = lashes ? 1 : 0;
  return eyeTex[k] || (eyeTex[k] = canvasTex(256, (g, s) => {
    const cx = s / 2, cy = s * 0.55;
    g.fillStyle = '#ffffff'; g.beginPath(); g.ellipse(cx, cy, s * 0.4, s * 0.46, 0, 0, 6.3); g.fill();
    g.fillStyle = '#6b3b1c'; g.beginPath(); g.ellipse(cx, cy + 6, s * 0.3, s * 0.36, 0, 0, 6.3); g.fill();
    g.fillStyle = '#c47a3a'; g.beginPath(); g.ellipse(cx, cy + 26, s * 0.24, s * 0.2, 0, 0, 6.3); g.fill();
    g.fillStyle = '#120a08'; g.beginPath(); g.ellipse(cx, cy + 6, s * 0.16, s * 0.2, 0, 0, 6.3); g.fill();
    g.fillStyle = '#fff'; g.beginPath(); g.ellipse(cx + 22, cy - 30, 20, 24, 0, 0, 6.3); g.fill();
    g.beginPath(); g.ellipse(cx - 24, cy + 40, 9, 9, 0, 0, 6.3); g.fill();
    g.strokeStyle = '#1c0f0a'; g.lineCap = 'round'; g.lineWidth = lashes ? 18 : 13;
    g.beginPath(); g.ellipse(cx, cy, s * 0.4, s * 0.46, 0, Math.PI * 1.08, Math.PI * 1.92); g.stroke();
    if (lashes) { g.lineWidth = 12; g.beginPath(); g.moveTo(cx + s * 0.36, cy - s * 0.2); g.lineTo(cx + s * 0.47, cy - s * 0.3); g.moveTo(cx + s * 0.28, cy - s * 0.32); g.lineTo(cx + s * 0.37, cy - s * 0.44); g.stroke(); }
  }));
}
function addFace(model, cfg, color, sc) {
  if (cfg.model === 'Rogue_Hooded') return;
  const head = model.getObjectByName('head');
  const box = new THREE.Box3();
  model.traverse((o) => { if (o.isMesh && /Head/.test(o.name) && !o.userData.isOutline) box.expandByObject(o, true); });
  const hw = box.getSize(new THREE.Vector3()).x / sc;
  const hp = new THREE.Vector3(); head.getWorldPosition(hp);
  const grp = new THREE.Group();
  head.add(grp);
  const bc = box.getCenter(new THREE.Vector3());
  grp.position.copy(head.worldToLocal(bc.clone()));
  const hq = new THREE.Quaternion(); head.getWorldQuaternion(hq); grp.quaternion.copy(hq.invert());
  grp.scale.setScalar(hw);
  const F = FACE[cfg.model];
  const headMeshes = []; model.traverse((o) => { if (o.isMesh && /Head/.test(o.name) && !o.userData.isOutline) { if (o.skeleton) o.skeleton.update(); headMeshes.push(o); } });
  model.updateMatrixWorld(true);
  const hwW = box.getSize(new THREE.Vector3()).x;
  const mk = (geo, mat, x, y, z, sx = 1, sy = 1, sz = 1) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.scale.set(sx, sy, sz); m.userData.noOutline = true; grp.add(m); return m; };
  const white = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const pink = new THREE.MeshBasicMaterial({ color: 0xff7f9a, transparent: true, opacity: 0.6, depthWrite: false });
  for (const sx of [-1, 1]) {
    // нарисованный глаз: ищем поверхность лица лучом и кладём плоскость чуть над ней
    const w0 = bc.clone(); w0.x += sx * F.x * hwW; w0.y += F.y * hwW; w0.z = bc.z + hwW * 2;
    const rc = new THREE.Raycaster(w0, new THREE.Vector3(0, 0, -1), 0, hwW * 4);
    const hit = rc.intersectObjects(headMeshes, false)[0];
    const lp = hit ? grp.worldToLocal(hit.point.clone()) : new THREE.Vector3(sx * F.x, F.y, F.z);
    const eye = new THREE.Mesh(new THREE.PlaneGeometry(0.15, 0.19), new THREE.MeshBasicMaterial({ map: getEyeTex(cfg.model === 'Rogue'), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6 }));
    eye.userData.noOutline = true; eye.position.set(lp.x, lp.y, lp.z + 0.012); grp.add(eye);
    mk(new THREE.SphereGeometry(0.06, 12, 8), pink, sx * (F.x + 0.07), F.y - 0.11, F.z - 0.03, 1, 0.6, 0.35);   // румянец
  }
  // шарфик цвета команды на шее
  const sc2 = new THREE.MeshToonMaterial({ color: TEAM[color].ring, gradientMap: toonGrad });
  const sf = mk(new THREE.TorusGeometry(0.33, 0.085, 8, 18), sc2, 0, -0.52, 0.02); sf.rotation.x = Math.PI / 2; sf.userData.noOutline = false;
  const tail = mk(new THREE.BoxGeometry(0.14, 0.34, 0.07), sc2, 0.2, -0.72, 0.3); tail.rotation.z = 0.15; tail.userData.noOutline = false;
}
function createPiece(type, color, sq) {
  const cfg = PIECES[type];
  const model = SkeletonUtils.clone(gltfs[cfg.model].scene);
  const keep = new Set(cfg.keep);
  const rm = [];
  model.traverse((o) => { if (o.isMesh && !BODY.test(o.name) && !keep.has(o.name)) rm.push(o); });
  rm.forEach((o) => o.removeFromParent());
  model.traverse((o) => {
    if (o.isMesh) { o.material = teamMat(cfg.model, color, o.material); o.castShadow = true; o.frustumCulled = false; }
  });
  const sc = cfg.h * SIZE / modelHeight(cfg.model);
  model.scale.setScalar(sc);
  const g = new THREE.Group();
  g.add(model);
  model.position.y = 0.045;
  if (cfg.crown || cfg.hat || cfg.mask) {
    g.updateMatrixWorld(true);
    const head = model.getObjectByName('head');
    const box = new THREE.Box3();
    model.traverse((o) => { if (o.isMesh && /(Head|Helmet|Hat)/.test(o.name)) box.expandByObject(o, true); });
    const hp = new THREE.Vector3(); head.getWorldPosition(hp);
    const H = cfg.hat ? HATS[cfg.hat] : null;
    const headW = box.getSize(new THREE.Vector3()).x / sc;
    const bc = box.getCenter(new THREE.Vector3());
    let top = new THREE.Vector3(H ? bc.x : hp.x, box.max.y - (H ? H.drop : 0.02) * sc, H ? bc.z - H.back * sc : hp.z);
    if (cfg.mask) top = bc.clone();
    let deco;
    if (cfg.mask) { deco = makeHorseMask(color); deco.scale.setScalar(headW * 0.95); }
    else if (cfg.crown) { deco = makeCrown(cfg.crown); deco.scale.setScalar(cfg.crown === 'king' ? 1.9 : 1.6); }
    else {
      deco = H.f(color);
      if (H.figurine) {   // фигурка на шапке: маленькая золотая подставка под ней
        const pedestal = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.12, 0.035, 16), goldMat);
        pedestal.position.y = -0.012; pedestal.castShadow = true; deco.add(pedestal);
      }
      deco.scale.setScalar(H.s);
    }
    head.add(deco);
    deco.position.copy(head.worldToLocal(top));
    const hq = new THREE.Quaternion(); head.getWorldQuaternion(hq);
    deco.quaternion.copy(hq.invert());
  }
  addFace(model, cfg, color, sc);
  addEmblems(model, cfg, color, sc, g);
  // подставка цвета команды
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.4, 0.09, 32), new THREE.MeshStandardMaterial({ color: TEAM[color].base, roughness: 0.5 }));
  base.position.y = 0.0; base.receiveShadow = true; g.add(base);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.385, 0.03, 8, 32), new THREE.MeshStandardMaterial({ color: TEAM[color].ring, roughness: 0.4 }));
  rim.rotation.x = Math.PI / 2; rim.position.y = 0.045; g.add(rim);
  const proxy = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.4, 1.5, 8), new THREE.MeshBasicMaterial({ visible: false }));
  proxy.position.y = 0.7; g.add(proxy);
  g.position.copy(cellPos(sq));
  g.rotation.y = idleAngle(color);
  scene.add(g);
  g.updateMatrixWorld(true);
  const outlined = [];
  g.traverse((o) => { if (o.isMesh && !o.userData.isOutline && o !== proxy && o !== rim) outlined.push(o); });
  for (const o of outlined) {
    if (o.material && o.material.isMeshStandardMaterial) {
      const c = o.material.color.clone(), side = o.material.side;
      o.material = crisp(new THREE.MeshToonMaterial({ color: c, gradientMap: toonGrad, side, emissive: o.material.emissive, emissiveIntensity: o.material.emissiveIntensity }));
    }
    if (!o.userData.noOutline) addOutline(o, o.parent === g ? 0.014 : 0.011);
  }
  const p = { type, color, sq, sc, group: g, model, mixer: new THREE.AnimationMixer(model), clips: clipMaps[cfg.model], cur: null, cfg, proxy };
  proxy.userData.piece = p;
  pickList.push(proxy);
  pieces.add(p);
  pieceAt[sq] = p;
  play(p, 'Idle', { time: rand(0, 2) });
  return p;
}
function removePiece(p) {
  pieces.delete(p);
  if (pieceAt[p.sq] === p) pieceAt[p.sq] = null;
  const i = pickList.indexOf(p.proxy); if (i >= 0) pickList.splice(i, 1);
  scene.remove(p.group);
}
function play(p, name, { loop = true, fade = 0.18, speed = 1, time = 0 } = {}) {
  const clip = p.clips[name] || p.clips.Idle;
  const a = p.mixer.clipAction(clip);
  a.reset();
  a.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, loop ? Infinity : 1);
  a.clampWhenFinished = !loop;
  a.timeScale = speed;
  a.time = time;
  if (p.cur && p.cur !== a) a.crossFadeFrom(p.cur, fade, false);
  a.play();
  p.cur = a;
  return clip;
}
async function once(p, name, speed = 1, back = true) {
  const clip = play(p, name, { loop: false, speed });
  await wait(clip.duration / speed * 0.96);
  if (back) play(p, 'Idle');
}
function face(p, ang, dur = 0.2) {
  const a0 = p.group.rotation.y;
  let d = ((ang - a0 + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
  return tween(dur, (k) => { p.group.rotation.y = a0 + d * k; });
}
async function walkTo(p, target, speed = 2.6) {
  const from = p.group.position.clone();
  const dx = target.x - from.x, dz = target.z - from.z;
  const dist = Math.hypot(dx, dz);
  if (dist < 0.01) return;
  await face(p, Math.atan2(dx, dz), 0.18);
  play(p, 'Walking_A', { speed: 1.1 });
  let stepAt = 0;
  await tween(dist / speed, (k) => {
    p.group.position.x = from.x + dx * k; p.group.position.z = from.z + dz * k;
    if (k * dist >= stepAt) { audio.step(); stepAt += 0.42; }
  }, lin);
}
async function jumpTo(p, target) {
  const from = p.group.position.clone();
  const dx = target.x - from.x, dz = target.z - from.z;
  const dist = Math.hypot(dx, dz);
  await face(p, Math.atan2(dx, dz), 0.15);
  const dur = Math.max(0.85, dist * 0.32);
  audio.jump();
  const clip = p.clips.Jump_Full_Short;
  play(p, 'Jump_Full_Short', { loop: false, speed: clip.duration / dur });
  await tween(dur, (k) => {
    p.group.position.x = from.x + dx * k; p.group.position.z = from.z + dz * k;
    p.group.position.y = Math.sin(k * Math.PI) * 0.9;
  }, lin);
  p.group.position.y = 0;
  audio.land(); squash(p, 0.25);
}
function squash(p, amt = 0.2, dur = 0.35) {
  const sc = p.sc; p.sq_t = (p.sq_t || 0) + 1;
  tween(dur, (k) => {
    const e = Math.exp(-4 * k) * Math.cos(k * 14);   // затухающая пружинка
    p.model.scale.set(sc * (1 + amt * 0.6 * e), sc * (1 - amt * e), sc * (1 + amt * 0.6 * e));
  }, lin).then(() => { p.sq_t--; p.model.scale.setScalar(sc); });
}
async function settle(p) { play(p, 'Idle'); await face(p, idleAngle(p.color), 0.25); }

async function captureSeq(att, vic, targetSq) {
  const vpos = vic.group.position.clone();
  const tpos = cellPos(targetSq);
  if (att.cfg.jump) {
    await jumpTo(att, tpos);
    audio.hit(); sparks(vpos, 6); play(vic, 'Hit_A', { loop: false });
    await wait(0.25);
    poof(vpos); removePiece(vic);
    await settle(att);
    return;
  }
  const from = att.group.position;
  const dir = new THREE.Vector3(vpos.x - from.x, 0, vpos.z - from.z).normalize();
  const stand = vpos.clone().addScaledVector(dir, -0.95);
  const dStand = Math.hypot(stand.x - from.x, stand.z - from.z);
  if (dStand > 0.2) await walkTo(att, stand);
  await face(att, Math.atan2(vpos.x - att.group.position.x, vpos.z - att.group.position.z), 0.15);
  const clip = play(att, att.cfg.attack, { loop: false });
  const total = clip.duration;
  await wait(total * 0.38);
  if (att.cfg.magic) await bolt(att.group.position, vpos);
  audio.hit(); sparks(vpos, 8);
  play(vic, 'Hit_B', { loop: false, fade: 0.08 });
  await wait(Math.max(0.35, total * 0.3));
  poof(vpos); removePiece(vic);
  await wait(Math.max(0.1, total * 0.3));
  await walkTo(att, tpos);
  await settle(att);
}

async function movePiece(p, m, victim) {
  const tpos = cellPos(m.to);
  if (victim) await captureSeq(p, victim, m.to);
  else if (p.cfg.jump) { await jumpTo(p, tpos); await settle(p); }
  else { await walkTo(p, tpos); await settle(p); }
}

// ---------------------------------------------------------------- игра
let human = 'w';
let snaps = [];
let state, hist, curStatus, level = 2, busy = true, selected = null, lastTiles = [], gameId = 0;
const $ = (id) => document.getElementById(id);
const ring = new THREE.Mesh(new THREE.RingGeometry(0.42, 0.55, 40), new THREE.MeshBasicMaterial({ color: 0xffe14d, transparent: true, opacity: 0.95, side: THREE.DoubleSide }));
ring.rotation.x = -Math.PI / 2; ring.visible = false; scene.add(ring);

// ---- подсказки: точки на клетках, куда можно пойти
let lesson = null;
let hintsOn = true;
try { hintsOn = localStorage.getItem('chess-hints') !== '0'; } catch (e) {}
const hintMarks = [];
const dotGeo = new THREE.CircleGeometry(0.17, 24);
const dotRimGeo = new THREE.RingGeometry(0.17, 0.22, 24);
const capGeo = new THREE.RingGeometry(0.42, 0.55, 32);
function clearHints() { hintMarks.forEach((m) => scene.remove(m)); hintMarks.length = 0; }
function showHints(p) {
  clearHints();
  if (!(lesson ? lesson.task.dots : hintsOn) || !p || !curStatus) return;
  const seen = new Set();
  for (const m of curStatus.moves) {
    if (m.from !== p.sq || seen.has(m.to)) continue;
    seen.add(m.to);
    const g = new THREE.Group();
    if (m.cap) {
      const r = new THREE.Mesh(capGeo, new THREE.MeshBasicMaterial({ color: 0xff4d5e, transparent: true, opacity: 0.95, depthWrite: false, side: THREE.DoubleSide }));
      g.add(r);
    } else {
      const d = new THREE.Mesh(dotGeo, new THREE.MeshBasicMaterial({ color: 0x35c95f, transparent: true, opacity: 0.95, depthWrite: false, side: THREE.DoubleSide }));
      const rim = new THREE.Mesh(dotRimGeo, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, depthWrite: false, side: THREE.DoubleSide }));
      g.add(d, rim);
    }
    g.rotation.x = -Math.PI / 2;
    g.position.copy(cellPos(m.to, 0.03));
    g.renderOrder = 5;
    scene.add(g); hintMarks.push(g);
  }
}

function banner(txt, ms = 1400) {
  const b = $('banner'); b.textContent = txt; b.classList.add('on');
  clearTimeout(banner.t); banner.t = setTimeout(() => b.classList.remove('on'), ms);
}
function toast(txt, ms = 1600) {
  const t = $('toast'); t.textContent = txt; t.classList.add('on');
  clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('on'), ms);
}
const aiColor = () => (human === 'w' ? 'b' : 'w');
// маленький значок хода: ☀️ / 🌙 и короткая подпись
function setTurn(label, color) {
  const t = $('turn');
  $('turnIcon').textContent = color === 'w' ? '☀️' : color === 'b' ? '🌙' : '🏁';
  $('turnTxt').textContent = label;
  t.classList.toggle('moon', color === 'b');
  t.classList.toggle('mine', color === human && state && state.turn === human);
}

function clearBoard() {
  for (const p of [...pieces]) removePiece(p);
  pieceAt.fill(null);
  lastTiles.forEach((t) => scene.remove(t)); lastTiles = [];
  confetti.visible = false;
  select(null);
}
function buildPieces() { for (let s = 0; s < 64; s++) if (state.b[s]) createPiece(state.b[s][1], state.b[s][0], s); }
function newGame() {
  leaveLesson();
  gameId++; snaps = [];
  clearBoard();
  state = initialState();
  buildPieces();
  hist = [posKey(state)];
  curStatus = status(state, hist);
  fitCamera(false);
  if (human === 'b') { camera.position.z *= -1; controls.update(); }   // доска повёрнута к игроку
  $('start').classList.add('hidden'); $('end').classList.add('hidden');
  $('hud').classList.remove('hidden');
  banner('Начинаем!', 1000);
  nextTurn();
}

function select(p) {
  if (selected && selected !== p) selected.group.position.y = 0;
  selected = p;
  showHints(p);
  ring.visible = !!p;
  if (p) { squash(p, 0.22, 0.4); audio.select(); ring.position.set(p.group.position.x, 0.03, p.group.position.z); $('pname').textContent = p.cfg.name; $('pname').classList.remove('hidden'); }
  else $('pname').classList.add('hidden');
}

function markLast(m) {
  lastTiles.forEach((t) => scene.remove(t)); lastTiles = [];
  for (const s of [m.from, m.to]) {
    const t = new THREE.Mesh(new THREE.PlaneGeometry(0.96, 0.96), new THREE.MeshBasicMaterial({ color: m.piece[0] === 'w' ? 0xffc83a : 0x6f8cff, transparent: true, opacity: 0.45 }));
    t.rotation.x = -Math.PI / 2; t.position.copy(cellPos(s, 0.012)); scene.add(t); lastTiles.push(t);
  }
}

async function doMove(m) {
  busy = true;
  if (m.piece[0] === human) snaps.push({ state, hist: hist.slice() });
  const myGame = gameId;
  select(null);
  const p = pieceAt[m.from];
  const victim = m.cap ? pieceAt[m.capSq] : null;
  pieceAt[m.from] = null;
  if (victim) pieceAt[m.capSq] = null;
  markLast(m);
  // ход ладьи при рокировке идёт параллельно с королём
  const jobs = [];
  let rook = null, rookTo = -1;
  if (m.castle) {
    const home = m.piece[0] === 'w' ? 0 : 56;
    const rf = m.castle === 'K' ? home + 7 : home, rt = m.castle === 'K' ? home + 5 : home + 3;
    rook = pieceAt[rf]; rookTo = rt; pieceAt[rf] = null;
  }
  p.sq = m.to;
  if (victim) victim.sq = -1;
  jobs.push(movePiece(p, m, victim));
  if (rook) { rook.sq = rookTo; jobs.push((async () => { await walkTo(rook, cellPos(rookTo)); await settle(rook); })()); }
  await Promise.all(jobs);
  if (myGame !== gameId) return;
  pieceAt[m.to] = p;
  if (rook) pieceAt[rookTo] = rook;
  if (m.promo) {
    const pos = p.group.position.clone();
    poof(pos); removePiece(p);
    const q = createPiece(m.promo, m.piece[0], m.to);
    sparks(pos, 10);
    audio.promo();
    banner('Пешка стала ' + ({ Q: 'Ферзём', R: 'Ладьёй', B: 'Слоном', N: 'Конём' })[m.promo] + '!', 1500);
    once(q, 'Cheer', 1);
  }
  state = applyMove(state, m);
  hist.push(posKey(state));
  curStatus = status(state, hist);
  afterMove();
}

function afterMove() {
  if (lesson) return lessonAfter();
  if (curStatus.over) return finish();
  if (curStatus.check) {
    banner('Шах!', 1300);
    audio.check();
    const k = [...pieces].find((q) => q.type === 'K' && q.color === state.turn);
    if (k) once(k, 'Block', 1);
  }
  nextTurn();
}
function nextTurn() {
  if (state.turn === human) {
    if (lesson && lesson.needSols) { lesson.sols = solutionsFor(lesson.task, state, 2); lesson.needSols = false; }
    setTurn(curStatus.check ? 'Шах!' : 'Твой ход', human);
    busy = false;
  } else {
    busy = true;
    setTurn('Думает…', state.turn);
    const myGame = gameId;
    setTimeout(() => {
      if (myGame !== gameId) return;
      doMove(chooseMove(state, level));
    }, 600);
  }
}

function finish() {
  busy = true;
  const s = curStatus;
  setTurn('Конец', null);
  let title, text, icon;
  const winColor = s.winner, iWon = winColor === human;
  if (s.result === 'mate') {
    if (iWon) { title = 'Победа!'; text = 'Мат! Король соперника проиграл. Ты настоящий шахматист!'; icon = '🏆'; audio.win(); }
    else { title = TEAM_NAME[winColor] + ' выиграли'; text = 'Мат. В следующий раз получится! Попробуй ещё раз.'; icon = winColor === 'b' ? '🌙' : '☀️'; audio.lose(); }
    for (const q of pieces) {
      if (q.color === winColor) { play(q, 'Cheer', { speed: rand(0.9, 1.15), time: rand(0, 0.6) }); }
      else if (q.type === 'K') play(q, 'Lie_Idle');
    }
    if (iWon) startConfetti();
    banner(iWon ? 'Мат! Победа!' : 'Мат!', 2500);
  } else {
    title = 'Ничья'; icon = '🤝';
    text = s.result === 'stalemate' ? 'Пат: ходов нет, но королю не шах. Это ничья.' : s.reason === 'material' ? 'Фигур слишком мало, чтобы поставить мат. Ничья.' : s.reason === '50' ? 'Долго ничего не происходило. Ничья.' : 'Позиция повторилась три раза. Ничья.';
    banner('Ничья!', 2000);
    audio.draw();
  }
  $('endicon').textContent = icon; $('endtitle').textContent = title; $('endtext').textContent = text;
  setTimeout(() => $('end').classList.remove('hidden'), 3200);
}

// ---------------------------------------------------------------- конфетти
const confetti = (() => {
  const n = 220, geo = new THREE.BufferGeometry();
  const pos = new Float32Array(n * 3), col = new Float32Array(n * 3), vel = new Float32Array(n);
  const pal = [0xff5a5a, 0xffd23a, 0x6fd96b, 0x5ab4ff, 0xc58bff, 0xff8fd0].map((c) => new THREE.Color(c));
  for (let i = 0; i < n; i++) { const c = pal[i % pal.length]; col.set([c.r, c.g, c.b], i * 3); vel[i] = rand(1.2, 2.6); }
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const pts = new THREE.Points(geo, new THREE.PointsMaterial({ size: 0.22, vertexColors: true, fog: false }));
  pts.frustumCulled = false; pts.visible = false; pts.userData = { pos, vel, n };
  scene.add(pts);
  return pts;
})();
function startConfetti() {
  const { pos, n } = confetti.userData;
  for (let i = 0; i < n; i++) pos.set([rand(-7, 7), rand(5, 14), rand(-7, 7)], i * 3);
  confetti.visible = true;
}

// ---------------------------------------------------------------- выбор при превращении
function showPromo(cands) {
  busy = true;
  const box = $('promoBtns'); box.innerHTML = '';
  const label = { Q: ['👸', 'Ферзь'], R: ['🛡️', 'Ладья'], B: ['🧙', 'Слон'], N: ['🐴', 'Конь'] };
  for (const m of cands) {
    const b = document.createElement('button');
    b.className = 'lvl'; b.innerHTML = '<b>' + label[m.promo][0] + '</b><span>' + label[m.promo][1] + '</span>';
    b.onclick = () => { $('promo').classList.add('hidden'); humanMove(m); };
    box.appendChild(b);
  }
  $('promo').classList.remove('hidden');
}
$('promoCancel').onclick = () => { $('promo').classList.add('hidden'); busy = false; };

// ---------------------------------------------------------------- касания
let down = null;
canvas.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY, t: performance.now() }; });
canvas.addEventListener('pointerup', (e) => {
  if (!down) return;
  const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y), dt = performance.now() - down.t;
  down = null;
  if (moved < 8 && dt < 600) onTap(e.clientX, e.clientY);
});
const ray = new THREE.Raycaster();
const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
function onTap(cx, cy) {
  if (busy || !state || state.turn !== human) return;
  ray.setFromCamera(new THREE.Vector2((cx / innerWidth) * 2 - 1, -(cy / innerHeight) * 2 + 1), camera);
  const hit = ray.intersectObjects(pickList, false)[0];
  const pSq = hit ? hit.object.userData.piece.sq : -1;                          // клетка фигуры под пальцем
  const gSq = ray.ray.intersectPlane(plane, TMP) ? pos2sq(TMP.x, TMP.z) : -1;   // клетка на земле под пальцем
  const legal = (to) => to >= 0 && selected && curStatus.moves.some((mv) => mv.from === selected.sq && mv.to === to);
  let sq = -1;
  if (selected && legal(pSq)) sq = pSq;       // ход важнее выбора: клетку за фигурой тоже можно нажать
  else if (selected && legal(gSq)) sq = gSq;
  else if (pSq >= 0) sq = pSq;
  else sq = gSq;
  if (sq < 0) { select(null); return; }
  const here = pieceAt[sq];
  if (here && here.color === human && !(selected && legal(sq))) { select(here === selected ? null : here); return; }
  if (!selected) return;
  const cands = curStatus.moves.filter((mv) => mv.from === selected.sq && mv.to === sq);
  const m = cands[0];
  if (cands.length > 1) showPromo(cands);
  else if (m) humanMove(m);
  else {
    const p = selected;
    audio.bonk();
    toast(p.type === 'K' && curStatus.check ? 'Королю там шах!' : curStatus.check ? 'Нужно спасти короля от шаха!' : 'Так ходить нельзя');
    const x0 = p.group.position.x;
    tween(0.35, (k) => { p.group.position.x = x0 + Math.sin(k * 24) * 0.07 * (1 - k); });
  }
}

// ---------------------------------------------------------------- кнопки
$('rot').onclick = () => {
  const off = camera.position.clone().sub(controls.target);
  const a0 = Math.atan2(off.x, off.z), r = Math.hypot(off.x, off.z), y = off.y;
  tween(0.9, (k) => { const a = a0 + Math.PI * k; camera.position.set(controls.target.x + Math.sin(a) * r, controls.target.y + y, controls.target.z + Math.cos(a) * r); controls.update(); });
};
$('undo').onclick = () => {
  if (busy || !state || state.turn !== human) { toast('Подожди, ход ещё идёт'); return; }
  const sn = snaps.pop();
  if (!sn) { toast('Пока нечего отменять'); return; }
  gameId++;
  clearBoard();
  state = sn.state; hist = sn.hist; curStatus = status(state, hist);
  buildPieces();
  busy = false;
  setTurn('Твой ход', human);
  audio.undo();
  toast('Ход отменён');
};
const bulb = $('hint');
const syncBulb = () => { bulb.style.opacity = hintsOn ? '1' : '0.45'; bulb.title = hintsOn ? 'Подсказки включены' : 'Подсказки выключены'; };
syncBulb();
bulb.onclick = () => {
  hintsOn = !hintsOn; syncBulb();
  try { localStorage.setItem('chess-hints', hintsOn ? '1' : '0'); } catch (e) {}
  showHints(selected);
  toast(hintsOn ? 'Подсказки включены' : 'Подсказки выключены', 1200);
};
$('menu').onclick = () => { busy = true; gameId++; if (lesson) openLearn(); else $('start').classList.remove('hidden'); };
$('again').onclick = () => newGame();
$('tomenu').onclick = () => { $('end').classList.add('hidden'); $('start').classList.remove('hidden'); };
document.querySelectorAll('.lvl').forEach((b) => { b.onclick = () => { audio.init(); level = +b.dataset.l; newGame(); }; });
document.querySelectorAll('.side').forEach((b) => {
  b.onclick = () => { human = b.dataset.s; document.querySelectorAll('.side').forEach((x) => x.classList.toggle('on', x === b)); };
});
const snd = $('snd');
const syncSnd = () => { const m = audio.mode; snd.textContent = m === 2 ? '🔊' : m === 1 ? '🔉' : '🔇'; snd.title = m === 2 ? 'Звуки и музыка' : m === 1 ? 'Только звуки' : 'Без звука'; };
syncSnd();
snd.onclick = () => {
  audio.init(); audio.setMode(audio.mode === 0 ? 2 : audio.mode - 1); syncSnd();
  toast(audio.mode === 2 ? 'Звуки и музыка' : audio.mode === 1 ? 'Только звуки' : 'Без звука', 1200);
};


// ---------------------------------------------------------------- обучение: уроки и задачи
let prog = {};
try { prog = JSON.parse(localStorage.getItem('chess-learn') || '{}'); } catch (e) {}
const saveProg = () => { try { localStorage.setItem('chess-learn', JSON.stringify(prog)); } catch (e) {} };
const starStr = (n) => '⭐'.repeat(n) + '☆'.repeat(3 - n);
const taskMarks = [];
function clearTaskMarks() { taskMarks.forEach((m) => scene.remove(m)); taskMarks.length = 0; }
function addMark(sq, color, big) {
  const g = new THREE.Group();
  const ringM = new THREE.Mesh((big ? new THREE.RingGeometry(0.43, 0.56, 32) : new THREE.RingGeometry(0.28, 0.42, 32)), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.95, depthWrite: false, side: THREE.DoubleSide }));
  ringM.rotation.x = -Math.PI / 2; ringM.position.y = 0.04; g.add(ringM);
  const st = new THREE.Sprite(new THREE.SpriteMaterial({ map: starTex, color, transparent: true, depthWrite: false, fog: false }));
  st.scale.setScalar(0.5); g.userData.base = big ? 1.9 : 0.8; st.position.y = g.userData.base; g.add(st); g.userData.star = st;
  g.position.copy(cellPos(sq)); g.userData.ring = ringM;
  scene.add(g); taskMarks.push(g);
}
function buildLearnList() {
  const box = $('learnList'); box.innerHTML = '';
  let total = 0, got = 0;
  for (const gr of GROUPS) {
    const h = document.createElement('div'); h.className = 'lgroup';
    h.innerHTML = '<b>' + gr.icon + ' ' + gr.name + '</b><span>' + gr.note + '</span>';
    box.appendChild(h);
    const row = document.createElement('div'); row.className = 'lrow';
    TASKS.forEach((t, i) => {
      if (t.group !== gr.id) return;
      total += 3; const st = prog[t.id] || 0; got += st;
      const b = document.createElement('button'); b.className = 'ltask' + (st ? ' done' : '');
      b.innerHTML = '<b>' + t.title + '</b><span>' + (st ? starStr(st) : 'ещё не решена') + '</span>';
      b.onclick = () => startTask(i);
      row.appendChild(b);
    });
    box.appendChild(row);
  }
  $('learnTotal').textContent = '⭐ ' + got + ' из ' + total;
}
function openLearn() {
  leaveLesson(true);
  buildLearnList();
  $('taskEnd').classList.add('hidden'); $('end').classList.add('hidden'); $('promo').classList.add('hidden');
  $('hud').classList.add('hidden'); $('start').classList.add('hidden'); $('learn').classList.remove('hidden');
}
function leaveLesson(keepBoard) {
  lesson = null; clearTaskMarks();
  $('task').classList.add('hidden'); $('taskEnd').classList.add('hidden');
  $('undo').classList.remove('hidden'); $('hint').classList.remove('hidden');
  if (!keepBoard) confetti.visible = false;
}
function startTask(i) {
  const t = TASKS[i];
  gameId++; snaps = [];
  clearBoard(); clearTaskMarks();
  state = fromFen(t.fen);
  human = state.turn;
  lesson = { i, task: t, stage: 1, attempts: 0, hint: 0, done: false, sols: null, needSols: false };
  buildPieces();
  hist = [posKey(state)]; curStatus = status(state, hist);
  if (t.kind !== 'goal') lesson.sols = solutionsFor(t, state, 1);
  fitCamera(false);
  if (human === 'b') { camera.position.z *= -1; controls.update(); }
  $('learn').classList.add('hidden'); $('start').classList.add('hidden'); $('end').classList.add('hidden'); $('taskEnd').classList.add('hidden');
  $('hud').classList.remove('hidden'); $('undo').classList.add('hidden'); $('hint').classList.add('hidden');
  $('taskTitle').textContent = t.title; $('taskText').textContent = t.text;
  $('taskHint').classList.toggle('hidden', t.kind === 'goal');
  $('task').classList.remove('hidden');
  if (t.kind === 'goal') for (const n of t.targets) addMark('abcdefgh'.indexOf(n[0]) + 8 * (+n[1] - 1), 0xffc83a);
  setTurn(t.group === 'learn' ? 'Урок' : 'Задача', human);
  busy = false;
}
function flagOK(m, f) { return f === 'castle' ? !!m.castle : f === 'ep' ? !!m.ep : f === 'promo' ? !!m.promo : true; }
function humanMove(m) {
  if (!lesson) return doMove(m);
  const t = lesson.task;
  const ok = t.kind === 'goal' ? t.targets.includes(sqName(m.to)) && flagOK(m, t.flag) : lesson.sols.includes(mvName(m));
  if (!ok) {
    lesson.attempts++; busy = false;
    audio.bonk(); toast(t.wrong, 3000);
    const p = pieceAt[m.from];
    if (p) { const x0 = p.group.position.x; tween(0.35, (k) => { p.group.position.x = x0 + Math.sin(k * 24) * 0.07 * (1 - k); }); }
    return;
  }
  if (t.kind === 'goal' || t.kind === 'tactic') lesson.done = true;
  else if (t.kind === 'mate2' && lesson.stage === 1) { lesson.stage = 2; lesson.needSols = true; }
  doMove(m);
}
function lessonAfter() {
  const t = lesson.task;
  if (lesson.done || (curStatus.result === 'mate' && curStatus.winner === human)) return lessonSuccess();
  if (curStatus.over) { toast('Что-то пошло не так. Попробуем заново!', 2500); return setTimeout(() => lesson && startTask(lesson.i), 1800); }
  if (curStatus.check) { banner('Шах!', 1000); audio.check(); }
  nextTurn();
}
function lessonSuccess() {
  busy = true;
  const t = lesson.task;
  const stars = lesson.attempts === 0 && !lesson.hint ? 3 : lesson.attempts <= 1 ? 2 : 1;
  prog[t.id] = Math.max(prog[t.id] || 0, stars); saveProg();
  audio.win();
  for (const q of pieces) { if (q.color === human) play(q, 'Cheer', { speed: rand(0.9, 1.15), time: rand(0, 0.6) }); else if (q.type === 'K' && curStatus.result === 'mate') play(q, 'Lie_Idle'); }
  clearHints(); clearTaskMarks();
  startConfetti();
  banner(stars === 3 ? 'Отлично!' : 'Верно!', 1800);
  $('task').classList.add('hidden');
  $('teStars').textContent = starStr(stars);
  $('teTitle').textContent = 'Верно!';
  $('teText').textContent = t.done;
  const nxt = TASKS[lesson.i + 1];
  $('teNext').classList.toggle('hidden', !nxt);
  $('teNext').textContent = nxt ? 'Дальше: ' + nxt.title : '';
  setTimeout(() => lesson && $('taskEnd').classList.remove('hidden'), 1500);
}
$('learnBtn').onclick = () => { audio.init(); openLearn(); };
$('learnBack').onclick = () => { $('learn').classList.add('hidden'); $('start').classList.remove('hidden'); };
$('teNext').onclick = () => startTask(lesson.i + 1);
$('teAgain').onclick = () => startTask(lesson.i);
$('teList').onclick = () => openLearn();
$('taskRestart').onclick = () => lesson && startTask(lesson.i);
$('taskHint').onclick = () => {
  if (!lesson || !lesson.sols || busy) return;
  lesson.hint++; clearTaskMarks();
  const from = lesson.sols.map((n) => 'abcdefgh'.indexOf(n[0]) + 8 * (+n[1] - 1));
  addMark(from[0], 0x9fdcff, true);
  toast('Ходить нужно этой фигурой', 2200);
};

// ---------------------------------------------------------------- цикл
const clock = new THREE.Clock();
let paused = false;
function frame(dt, time) {
  for (let i = effects.length - 1; i >= 0; i--) if (effects[i](dt)) effects.splice(i, 1);
  for (const p of pieces) {
    p.mixer.update(dt);
    if (p !== selected && p.cur === 'Idle' && !p.sq_t) { const b = Math.sin(time * 2.2 + p.sq) * 0.012; p.model.scale.set(p.sc * (1 - b * 0.6), p.sc * (1 + b), p.sc * (1 - b * 0.6)); }
  }
  if (selected) {
    selected.group.position.y = Math.abs(Math.sin(time * 5)) * 0.1;
    ring.scale.setScalar(1 + Math.sin(time * 6) * 0.06);
  }
  for (const h of hintMarks) h.scale.setScalar(1 + Math.sin(time * 5) * 0.12);
  for (const g of taskMarks) { g.userData.ring.scale.setScalar(1 + Math.sin(time * 5) * 0.1); g.userData.star.position.y = g.userData.base + Math.sin(time * 3) * 0.1; }
  for (const c of clouds) { c.position.x += c.userData.v * dt; if (c.position.x > 40) c.position.x = -40; }
  if (confetti.visible) {
    const { pos, vel, n } = confetti.userData;
    for (let i = 0; i < n; i++) { pos[i * 3 + 1] -= vel[i] * dt; pos[i * 3] += Math.sin(time * 2 + i) * 0.01; if (pos[i * 3 + 1] < 0) pos[i * 3 + 1] = rand(8, 14); }
    confetti.geometry.attributes.position.needsUpdate = true;
  }
  controls.update();
  renderer.render(scene, camera);
}
function loop() {
  if (!paused) frame(Math.min(clock.getDelta(), 0.05), clock.elapsedTime);
  requestAnimationFrame(loop);
}

// для автотестов: ручное управление временем
function loadFen(f) {
  gameId++; snaps = []; clearBoard(); state = fromFen(f);
  for (let s = 0; s < 64; s++) if (state.b[s]) createPiece(state.b[s][1], state.b[s][0], s);
  hist = [posKey(state)]; curStatus = status(state, hist); busy = false;
  $('start').classList.add('hidden'); $('hud').classList.remove('hidden');
}
window.__game = {
  setHuman(c) { human = c; }, audio,
  get hints() { return hintMarks.length; },
  loadFen,
  pause() { paused = true; }, step(dt = 1 / 30, n = 1) { for (let i = 0; i < n; i++) frame(dt, performance.now() / 1000); },
  startTask, get lesson() { return lesson; }, humanMove, TASKS, prog,
  get state() { return state; }, get pieces() { return pieces; }, pieceAt, doMove, newGame, setLevel(l) { level = l; },
  get status() { return curStatus; }, scene, camera, controls, THREE, createPiece, select, cellPos, finish, set curStatus(v) { curStatus = v; },
};

// ---------------------------------------------------------------- старт
loadModels((k) => { $('loadbar').firstElementChild.style.width = Math.round(k * 100) + '%'; })
  .then(() => {
    $('loadwrap').classList.add('hidden'); $('levels').classList.remove('hidden'); $('learnBtn').classList.remove('hidden'); $('sides').classList.remove('hidden');
    // красивая стартовая расстановка за меню
    state = initialState();
    for (let s = 0; s < 64; s++) if (state.b[s]) createPiece(state.b[s][1], state.b[s][0], s);
    hist = [posKey(state)]; curStatus = status(state, hist);
    document.body.dataset.ready = '1';
  })
  .catch((e) => { $('loadtxt').textContent = 'Не удалось загрузить героев. Обнови страницу.'; console.error(e); });
if (location.pathname.indexOf('/kids') >= 0) $('toMain').classList.remove('hidden');
loop();
