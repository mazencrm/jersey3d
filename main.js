import * as THREE from './three.module.js';

/* ------------------------------------------------------------------ setup */
const params = new URLSearchParams(location.search);
const canvas = document.getElementById('c');
const diagEl = document.getElementById('diag');
const loadEl = document.getElementById('load');
const hintEl = document.getElementById('hint');

const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.94;
renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(38, 1, 0.05, 60);

const loader = new THREE.TextureLoader();
function tex(url, srgb = true) {
  return new Promise((res) => loader.load(url,
    (t) => { if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; res(t); },
    undefined, () => res(null)));
}

/* ------------------------------------------------------------------ shirt */
const H = 0.70;                        // body height, hem to collar
const RX = 0.260, RZ = 0.130;          // half width / half depth at the chest
const ARC = 1.2566;                    // 72 deg: each panel spans this either side of centre

const PROF = [                         // t, width mult, depth mult
  [0.00, 0.900, 0.900],
  [0.28, 0.860, 0.865],
  [0.55, 0.900, 0.900],
  [0.76, 1.000, 1.000],
  [0.88, 0.985, 0.970],
  [0.94, 0.740, 0.800],
  [0.98, 0.470, 0.560],
  [1.00, 0.330, 0.420],
];

function smooth(x, a, b) {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

function profAt(t) {
  for (let i = 1; i < PROF.length; i++) {
    if (t <= PROF[i][0]) {
      const [t0, x0, z0] = PROF[i - 1], [t1, x1, z1] = PROF[i];
      const k = (t - t0) / (t1 - t0);
      const e = k * k * (3 - 2 * k);
      return [x0 + (x1 - x0) * e, z0 + (z1 - z0) * e];
    }
  }
  const last = PROF[PROF.length - 1];
  return [last[1], last[2]];
}

// shoulders slope down away from the neck
function dropAt(t, a) {
  const w = smooth(t, 0.86, 0.945) * (1 - smooth(t, 0.955, 1.0));
  const s = Math.sin(a);
  return 0.045 * s * s * w;
}

// superellipse cross-section: flat chest face, tight corners, so the print
// stays on the face and turns away sharply at the side seam
const SE = 2.6;
function nX(a) { const v = Math.sin(a); return Math.sign(v) * Math.pow(Math.abs(v), 2 / SE); }
function nZ(a) { const v = Math.cos(a); return Math.sign(v) * Math.pow(Math.abs(v), 2 / SE); }

function panelGeo(a0, a1, segs, rings) {
  const pos = [], uv = [], idx = [];
  for (let i = 0; i <= rings; i++) {
    const t = i / rings, y = t * H;
    const [sx, sz] = profAt(t);
    for (let j = 0; j <= segs; j++) {
      const k = j / segs;
      const a = a0 + (a1 - a0) * k;
      pos.push(RX * nX(a) * sx, y - dropAt(t, a), RZ * nZ(a) * sz);
      uv.push(k, t);
    }
  }
  for (let i = 0; i < rings; i++) {
    for (let j = 0; j < segs; j++) {
      const a = i * (segs + 1) + j, b = a + 1, c = a + segs + 1, d = c + 1;
      idx.push(a, b, c, c, b, d);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function tubeGeo(p0, p1, r0, r1, SEG = 26, RINGS = 14) {
  const ax = new THREE.Vector3().subVectors(p1, p0);
  const L = ax.length(); ax.normalize();
  const up = Math.abs(ax.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
  const b1 = new THREE.Vector3().crossVectors(up, ax).normalize();
  const b2 = new THREE.Vector3().crossVectors(ax, b1).normalize();
  const pos = [], uv = [], idx = [];
  for (let i = 0; i <= RINGS; i++) {
    const t = i / RINGS;
    const r = r0 + (r1 - r0) * t;
    const c = new THREE.Vector3().copy(p0).addScaledVector(ax, t * L);
    for (let j = 0; j <= SEG; j++) {
      const a = (j / SEG) * Math.PI * 2;
      const p = c.clone().addScaledVector(b1, Math.cos(a) * r).addScaledVector(b2, Math.sin(a) * r);
      pos.push(p.x, p.y, p.z);
      uv.push(j / SEG, t);
    }
  }
  for (let i = 0; i < RINGS; i++) {
    for (let j = 0; j < SEG; j++) {
      const a = i * (SEG + 1) + j, b = a + 1, c = a + SEG + 1, d = c + 1;
      idx.push(a, b, c, c, b, d);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// one sleeve: a cut cone hung 40 deg off the vertical from the shoulder
function buildSleeve(side, mats) {
  const grp = new THREE.Group();
  const ANG = 0.52;                                    // 30 deg off vertical
  const start = new THREE.Vector3(side * 0.205, H * 0.845, -0.006);
  const dir = new THREE.Vector3(side * Math.sin(ANG), -Math.cos(ANG), 0.075).normalize();
  const end = start.clone().addScaledVector(dir, 0.225);

  const arm = new THREE.Mesh(tubeGeo(start, end, 0.096, 0.089, 26, 12), mats.sleeve);
  arm.castShadow = true;
  grp.add(arm);

  // the inside of the opening is fabric, not a hole
  const lipEnd = end.clone().addScaledVector(dir, -0.052);
  const lip = new THREE.Mesh(tubeGeo(end, lipEnd, 0.088, 0.081, 22, 3), mats.navyInner);
  grp.add(lip);

  // close the opening with fabric so the cuff is not a hole
  const cap = new THREE.Mesh(new THREE.CircleGeometry(0.084, 26), mats.navyInner);
  cap.position.copy(lipEnd);
  cap.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir);
  grp.add(cap);

  // cuff ring at the opening
  const cuff = new THREE.Mesh(new THREE.TorusGeometry(0.089, 0.0110, 9, 30), mats.navyBand);
  cuff.position.copy(end).addScaledVector(dir, -0.004);
  cuff.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir);
  cuff.castShadow = true;
  grp.add(cuff);
  grp.scale.z = 0.74;                                  // flatten the tube so it does not lie over the chest
  return grp;
}

function clothMat(map, nrm, rep) {
  const m = new THREE.MeshStandardMaterial({ map, roughness: 0.93, metalness: 0.0, envMapIntensity: 0.32 });
  if (nrm) {
    const n = nrm.clone();
    n.wrapS = n.wrapT = THREE.RepeatWrapping;
    n.repeat.set(rep || 3, rep || 3);
    n.needsUpdate = true;
    m.normalMap = n;
    m.normalScale = new THREE.Vector2(0.5, 0.5);
  }
  return m;
}

function buildJersey(T, mats) {
  const g = new THREE.Group();

  // front panel: the photo, mapped once, straight on the chest face
  const front = new THREE.Mesh(panelGeo(-ARC, ARC, 28, 40), clothMat(mats.frontTex, mats.nrm, 2.4));
  front.castShadow = true;
  g.add(front);

  // back panel: same, mirrored around the body so the name reads correctly
  const back = new THREE.Mesh(panelGeo(Math.PI - ARC, Math.PI + ARC, 28, 40), clothMat(mats.backTex, mats.nrm, 2.4));
  back.castShadow = true;
  g.add(back);

  // plain fabric gussets close the body between the two panels
  for (const s of [-1, 1]) {
    const a0 = s > 0 ? ARC : -Math.PI + ARC;
    const a1 = s > 0 ? Math.PI - ARC : -ARC;
    const gus = new THREE.Mesh(panelGeo(a0, a1, 14, 40), clothMat(mats.navyTex, mats.nrm, 5));
    gus.castShadow = true;
    g.add(gus);
  }

  g.add(buildSleeve(-1, mats), buildSleeve(1, mats));

  // collar: a closed band of kit colour round the neck
  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.092, 0.017, 10, 44), mats.navyBand);
  collar.rotation.x = Math.PI / 2;
  collar.scale.set(1, 0.70, 1);
  collar.position.y = H - 0.010;
  collar.castShadow = true;
  g.add(collar);

  // hem: a slight curve, narrower than the chest
  const hem = new THREE.Mesh(new THREE.CircleGeometry(0.234, 48), mats.navyInner);
  hem.rotation.x = Math.PI / 2;
  hem.scale.set(1, 0.48, 1);
  hem.position.y = 0.001;
  g.add(hem);

  return g;
}

/* ----------------------------------------------------------------- hanger */
function buildHanger(woodTex) {
  const g = new THREE.Group();
  const wood = new THREE.MeshStandardMaterial({ map: woodTex, color: 0xc39a63, roughness: 0.5, metalness: 0.02 });
  const metal = new THREE.MeshStandardMaterial({ color: 0xd8dde3, roughness: 0.28, metalness: 0.9 });
  const armLen = 0.26;
  for (const s of [-1, 1]) {
    const arm = new THREE.Mesh(new THREE.BoxGeometry(armLen, 0.019, 0.030), wood);
    arm.position.set(s * armLen * 0.46, -armLen * 0.115, 0);
    arm.rotation.z = -s * 0.24;
    arm.castShadow = true;
    g.add(arm);
  }
  const rail = new THREE.Mesh(new THREE.BoxGeometry(0.27, 0.015, 0.024), wood);
  rail.position.set(0, -0.128, 0);
  rail.castShadow = true;
  g.add(rail);
  const neck = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.05, 0.030), wood);
  neck.position.set(0, 0.005, 0);
  g.add(neck);
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.0055, 0.0055, 0.10, 12), metal);
  stem.position.set(0, 0.075, 0);
  g.add(stem);
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0.118, 0), new THREE.Vector3(0, 0.168, 0),
    new THREE.Vector3(0.012, 0.196, 0), new THREE.Vector3(0.040, 0.198, 0),
    new THREE.Vector3(0.055, 0.176, 0),
  ]);
  const hook = new THREE.Mesh(new THREE.TubeGeometry(curve, 24, 0.0058, 8, false), metal);
  hook.castShadow = true;
  g.add(hook);
  return g;
}

/* ----------------------------------------------------------------- shorts */
function buildShorts(mats) {
  const g = new THREE.Group();
  const waistY = 0.40, legLen = 0.34;
  const band = new THREE.Mesh(new THREE.CylinderGeometry(0.206, 0.208, 0.062, 40, 1, false), mats.shortsMat);
  band.position.y = waistY; band.scale.z = 0.60; band.castShadow = true; g.add(band);

  const seat = new THREE.Mesh(new THREE.CylinderGeometry(0.206, 0.200, 0.14, 40, 1, false), mats.shortsMat);
  seat.position.y = waistY - 0.10; seat.scale.z = 0.60; seat.castShadow = true; g.add(seat);

  for (const side of [-1, 1]) {
    const p0 = new THREE.Vector3(side * 0.096, waistY - 0.13, 0);
    const p1 = new THREE.Vector3(side * 0.104, waistY - 0.13 - legLen, 0.004);
    const leg = new THREE.Mesh(tubeGeo(p0, p1, 0.106, 0.098, 24, 8), mats.shortsMat);
    leg.scale.z = 0.80; leg.castShadow = true; g.add(leg);
    // thin kit stripe down the outside of each leg
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.050, legLen + 0.10, 0.020), mats.mint);
    stripe.position.set(side * 0.196, waistY - 0.12 - legLen / 2, 0.010);
    stripe.castShadow = true; g.add(stripe);
  }

  // crotch: a small piece joining the two legs
  const join = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.10, 0.13), mats.shortsMat);
  join.position.set(0, waistY - 0.16, 0); join.castShadow = true; g.add(join);
  return g;
}

/* ------------------------------------------------------------------- room */
function slatTexture() {
  const cv = document.createElement('canvas');
  cv.width = 256; cv.height = 512;
  const c = cv.getContext('2d');
  c.fillStyle = '#5f4529'; c.fillRect(0, 0, 256, 512);
  for (let x = 0; x < 256; x += 18) {
    c.fillStyle = 'rgba(0,0,0,0.45)'; c.fillRect(x, 0, 2, 512);
    c.fillStyle = 'rgba(255,225,185,0.10)'; c.fillRect(x + 2, 0, 3, 512);
  }
  c.strokeStyle = 'rgba(0,0,0,0.6)'; c.lineWidth = 6;
  c.strokeRect(6, 6, 244, 500);
  c.strokeStyle = 'rgba(255,215,170,0.10)'; c.lineWidth = 2;
  c.strokeRect(10, 10, 236, 492);
  c.fillStyle = 'rgba(0,0,0,0.22)'; c.fillRect(0, 0, 256, 26);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

function buildRoom(woodTex) {
  const g = new THREE.Group();
  const slat = slatTexture();
  slat.repeat.set(1, 1);

  // floor
  const floorTex = woodTex.clone(); floorTex.needsUpdate = true;
  floorTex.wrapS = floorTex.wrapT = THREE.RepeatWrapping; floorTex.repeat.set(6, 6);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(14, 14),
    new THREE.MeshStandardMaterial({ map: floorTex, color: 0x59402a, roughness: 0.72, metalness: 0.02 }));
  floor.rotation.x = -Math.PI / 2; floor.position.y = -1.05; floor.receiveShadow = true;
  g.add(floor);

  // back + side walls
  const wallMat = new THREE.MeshStandardMaterial({ color: 0x241a13, roughness: 0.95 });
  const back = new THREE.Mesh(new THREE.PlaneGeometry(14, 5), wallMat);
  back.position.set(0, 1.2, -1.55); g.add(back);
  const left = new THREE.Mesh(new THREE.PlaneGeometry(6, 5), wallMat);
  left.rotation.y = Math.PI / 2; left.position.set(-2.6, 1.2, -0.4); g.add(left);
  const right = new THREE.Mesh(new THREE.PlaneGeometry(6, 5), wallMat);
  right.rotation.y = -Math.PI / 2; right.position.set(2.6, 1.2, -0.4); g.add(right);
  const ceil = new THREE.Mesh(new THREE.PlaneGeometry(14, 14), new THREE.MeshStandardMaterial({ color: 0x15100c, roughness: 1 }));
  ceil.rotation.x = Math.PI / 2; ceil.position.y = 2.1; g.add(ceil);

  // lockers: slatted doors with handles, standing on the floor
  const lockerMat = new THREE.MeshStandardMaterial({ map: slat, color: 0xab8a62, roughness: 0.68, metalness: 0.05 });
  const metal = new THREE.MeshStandardMaterial({ color: 0x2a2a2c, roughness: 0.45, metalness: 0.75 });
  for (let i = 0; i < 7; i++) {
    const w = 0.40, h = 1.95, d = 0.26;
    const x = (i - 3) * 0.415;
    const box = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), lockerMat);
    box.position.set(x, -1.05 + h / 2, -1.40);
    box.castShadow = true; box.receiveShadow = true;
    g.add(box);
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.010, 0.010, 0.10, 10), metal);
    handle.position.set(x + w * 0.33, -1.05 + h * 0.56, -1.40 + d / 2 + 0.012);
    g.add(handle);
  }

  // bench in front of the lockers
  const benchMat = new THREE.MeshStandardMaterial({ map: woodTex, color: 0xb98d5c, roughness: 0.55 });
  const seatB = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.055, 0.34), benchMat);
  seatB.position.set(-0.15, -1.05 + 0.45, -0.92); seatB.castShadow = true; seatB.receiveShadow = true;
  g.add(seatB);
  for (const sx of [-0.95, 0.65]) {
    const legM = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.44, 0.30), metal);
    legM.position.set(sx, -1.05 + 0.22, -0.92); g.add(legM);
  }

  // ball on the floor, bottle on the bench
  const ball = new THREE.Mesh(new THREE.SphereGeometry(0.105, 28, 20),
    new THREE.MeshStandardMaterial({ color: 0xe8e8e4, roughness: 0.62 }));
  ball.position.set(0.92, -1.05 + 0.105, -0.55); ball.castShadow = true; g.add(ball);
  const bottle = new THREE.Mesh(new THREE.CylinderGeometry(0.030, 0.034, 0.20, 18),
    new THREE.MeshStandardMaterial({ color: 0x63b9a6, roughness: 0.28, metalness: 0.1 }));
  bottle.position.set(0.55, -1.05 + 0.55, -0.90); bottle.castShadow = true; g.add(bottle);
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.03, 14),
    new THREE.MeshStandardMaterial({ color: 0x1e2b46, roughness: 0.5 }));
  cap.position.set(0.55, -1.05 + 0.66, -0.90); g.add(cap);

  // ceiling light panels
  const panelMat = new THREE.MeshBasicMaterial({ color: 0xfff3dd });
  for (const px of [-0.9, 0.9]) {
    const p = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.24), panelMat);
    p.rotation.x = Math.PI / 2; p.position.set(px, 2.08, -0.55); g.add(p);
  }
  return g;
}

/* ------------------------------------------------------------------ boot */
window.__errors = [];
window.addEventListener('error', (e) => window.__errors.push(String(e.message || e.error)));
window.addEventListener('unhandledrejection', (e) => window.__errors.push('promise: ' + String(e.reason)));

const files = {
  front: './atlas2.webp',
  back: './atlas2.webp',
  sleeve: './p_sleeve.jpg',
  nrm: './normal.jpg',
  wood: './wood.jpg',
  navy: './p_navy.jpg',
};

Promise.all(Object.entries(files).map(async ([k, p]) => [k, await tex(p)])).then((pairs) => {
  const T = Object.fromEntries(pairs);

  // soft studio environment for reflections, plus the built room behind
  const ecv = document.createElement('canvas');
  ecv.width = 256; ecv.height = 128;
  const ex = ecv.getContext('2d');
  const eg = ex.createLinearGradient(0, 0, 0, 128);
  eg.addColorStop(0.0, '#3a2a1c');
  eg.addColorStop(0.45, '#6b5540');
  eg.addColorStop(0.55, '#2a1d14');
  eg.addColorStop(1.0, '#0b0806');
  ex.fillStyle = eg; ex.fillRect(0, 0, 256, 128);
  const envTex = new THREE.CanvasTexture(ecv);
  envTex.mapping = THREE.EquirectangularReflectionMapping;
  envTex.colorSpace = THREE.SRGBColorSpace;
  scene.background = new THREE.Color(0x120d09);
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromEquirectangular(envTex).texture;
  pmrem.dispose();

  const mint = new THREE.MeshStandardMaterial({ color: 0x8ed3bd, roughness: 0.88, metalness: 0.0, envMapIntensity: 0.35, side: THREE.DoubleSide });
  const navy = new THREE.MeshStandardMaterial({ color: 0x18233c, roughness: 0.88, metalness: 0.0, envMapIntensity: 0.3 });
    const sleeveMat = new THREE.MeshStandardMaterial({ map: T.navy, roughness: 0.93, metalness: 0.0, envMapIntensity: 0.3 });
  sleeveMat.map = T.navy.clone(); sleeveMat.map.needsUpdate = true;
  sleeveMat.map.wrapS = sleeveMat.map.wrapT = THREE.RepeatWrapping;
  sleeveMat.map.repeat.set(2, 3);
  const navyInner = new THREE.MeshStandardMaterial({ color: 0x0c1526, roughness: 0.95, metalness: 0.0, envMapIntensity: 0.25, side: THREE.DoubleSide });
  const shortsMat = new THREE.MeshStandardMaterial({ map: T.navy, color: 0xffffff, roughness: 0.92, metalness: 0.0, envMapIntensity: 0.3 });
  shortsMat.map.wrapS = shortsMat.map.wrapT = THREE.RepeatWrapping;
  shortsMat.map.repeat.set(3, 3);
  const atlasF = T.front.clone(); atlasF.needsUpdate = true; atlasF.offset.x = 0.0; atlasF.repeat.x = 0.5;
  const atlasB = T.front.clone(); atlasB.needsUpdate = true; atlasB.offset.x = 0.5; atlasB.repeat.x = 0.5;
  const mats = { sleeve: sleeveMat, nrm: T.nrm, navyBand: navy, navyInner,
    frontTex: atlasF, backTex: atlasB, navyTex: T.navy, shortsMat, mint };
  const model = new THREE.Group();
  scene.add(model);
  window.__model = model;
  model.add(buildJersey(T, mats));

  const hanger = buildHanger(T.wood);
  hanger.position.set(0, H * 0.965, -0.030);
  hanger.scale.setScalar(1.05);
  model.add(hanger);

  // full kit: shorts hanging on their own wooden hanger behind-right
  const shorts = buildShorts(mats);
  shorts.position.set(0.30, 0.02, -0.52);
  shorts.rotation.y = 0.18;
  model.add(shorts);
  const hanger2 = buildHanger(T.wood);
  hanger2.position.set(0.30, 0.40, -0.54);
  hanger2.scale.setScalar(0.80);
  hanger2.rotation.y = 0.18;
  model.add(hanger2);

  scene.add(buildRoom(T.wood));

  /* lights: soft, cinematic, warm key + cool fill + rim */
  const hemi = new THREE.HemisphereLight(0xc9d8ff, 0x3a2618, 0.95);
  scene.add(hemi);

  const key = new THREE.SpotLight(0xfff0dd, 13, 8, 0.7, 0.65, 1.6);
  key.position.set(1.15, 1.75, 1.55);
  key.target.position.set(0, 0.45, 0);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  key.shadow.bias = -0.0009;
  scene.add(key, key.target);

  const fill = new THREE.SpotLight(0xbfd9ff, 7, 8, 0.9, 0.8, 1.5);
  fill.position.set(-1.5, 0.9, 1.15);
  fill.target.position.set(0, 0.4, 0);
  scene.add(fill, fill.target);

  const rim = new THREE.SpotLight(0xa8ffe4, 9, 7, 0.8, 0.9, 1.4);
  rim.position.set(-0.7, 1.3, -1.6);
  rim.target.position.set(0, 0.5, 0);
  scene.add(rim, rim.target);

  const rim2 = new THREE.SpotLight(0xffd9a8, 6, 7, 0.8, 0.9, 1.4);
  rim2.position.set(1.1, 1.0, -1.5);
  rim2.target.position.set(0, 0.5, 0);
  scene.add(rim2, rim2.target);

  const roomLight = new THREE.SpotLight(0xffdcb0, 26, 9, 1.15, 1.0, 1.2);
  roomLight.position.set(0.1, 2.0, -0.75);
  roomLight.target.position.set(0, -0.6, -1.35);
  scene.add(roomLight, roomLight.target);

  // soft contact shadow so the shirt is not floating
  const cv = document.createElement('canvas');
  cv.width = cv.height = 256;
  const cx = cv.getContext('2d');
  const grd = cx.createRadialGradient(128, 128, 6, 128, 128, 126);
  grd.addColorStop(0, 'rgba(0,0,0,0.85)');
  grd.addColorStop(0.45, 'rgba(0,0,0,0.38)');
  grd.addColorStop(1, 'rgba(0,0,0,0)');
  cx.fillStyle = grd; cx.fillRect(0, 0, 256, 256);
  const shTex = new THREE.CanvasTexture(cv);
  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(1.5, 0.62),
    new THREE.MeshBasicMaterial({ map: shTex, transparent: true, depthWrite: false, opacity: 0.75 })
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.set(0, -0.315, 0);
  model.add(shadow);

  start();
});

/* -------------------------------------------------------------- controls */
const state = {
  yaw: params.has('yaw') ? parseFloat(params.get('yaw')) : 0,
  pitch: params.has('pitch') ? parseFloat(params.get('pitch')) : 0.06,
  dist: params.has('dist') ? parseFloat(params.get('dist')) : 2.72,
  yawVel: 0, pitchVel: 0,
  dragging: false, lastX: 0, lastY: 0, lastT: 0,
  idle: 0, pointers: new Map(), pinchStart: 0, pinchDist: 1.62,
  target: new THREE.Vector3(0, 0.35, 0),
};

canvas.addEventListener('pointerdown', (e) => {
  canvas.setPointerCapture?.(e.pointerId);
  state.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (state.pointers.size === 1) {
    state.dragging = true; state.lastX = e.clientX; state.lastY = e.clientY; state.lastT = performance.now();
    state.yawVel = state.pitchVel = 0;
    canvas.classList.add('dragging');
  } else if (state.pointers.size === 2) {
    const [a, b] = [...state.pointers.values()];
    state.pinchStart = Math.hypot(a.x - b.x, a.y - b.y);
    state.pinchDist = state.dist;
  }
  state.idle = 0;
  hintEl?.classList.add('gone');
});

canvas.addEventListener('pointermove', (e) => {
  const p = state.pointers.get(e.pointerId);
  if (!p) return;
  p.x = e.clientX; p.y = e.clientY;
  if (state.pointers.size === 2) {
    const [a, b] = [...state.pointers.values()];
    const d = Math.hypot(a.x - b.x, a.y - b.y);
    if (state.pinchStart > 0) {
      state.dist = THREE.MathUtils.clamp(state.pinchDist * (state.pinchStart / d), 0.95, 3.2);
    }
    return;
  }
  if (!state.dragging) return;
  const now = performance.now();
  const dt = Math.max(8, now - state.lastT) / 1000;
  const dx = e.clientX - state.lastX;
  const dy = e.clientY - state.lastY;
  const k = 2.4 / Math.max(320, window.innerHeight);
  state.yaw += dx * k;
  state.pitch = THREE.MathUtils.clamp(state.pitch - dy * k * 0.55, -0.55, 0.55);
  state.yawVel = (dx * k) / dt;
  state.pitchVel = (-dy * k * 0.55) / dt;
  state.lastX = e.clientX; state.lastY = e.clientY; state.lastT = now;
  state.idle = 0;
});

function endPointer(e) {
  state.pointers.delete(e.pointerId);
  if (state.pointers.size < 2) state.pinchStart = 0;
  if (state.pointers.size === 0) {
    state.dragging = false;
    canvas.classList.remove('dragging');
  }
}
canvas.addEventListener('pointerup', endPointer);
canvas.addEventListener('pointercancel', endPointer);
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  state.dist = THREE.MathUtils.clamp(state.dist + e.deltaY * 0.0016, 0.95, 3.2);
  state.idle = 0;
}, { passive: false });

/* ----------------------------------------------------------------- render */
let clock = null;
let fpsAcc = 0, fpsN = 0, fpsVal = 0;

function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);

function diag() {
  const o = {
    yaw: +state.yaw.toFixed(3), pitch: +state.pitch.toFixed(3), dist: +state.dist.toFixed(3),
    fps: Math.round(fpsVal), errors: window.__errors || [], ready: true,
    tris: renderer.info.render.triangles, calls: renderer.info.render.calls,
    ms: Math.round(performance.now()), build: 'v5',
    testYaw: window.__testYaw === undefined ? null : +window.__testYaw.toFixed(3),
  };
  window.__diag = o;
  if (diagEl) diagEl.textContent = JSON.stringify(o);
  document.title = 'yaw ' + o.yaw.toFixed(2) + ' · fps ' + o.fps;
}

function start() {
  resize();
  clock = new THREE.Clock();
  loadEl?.classList.add('gone');
  setTimeout(() => hintEl?.classList.add('gone'), 5200);
  requestAnimationFrame(tick);
  setTimeout(diag, 1800);
}

function tick() {
  requestAnimationFrame(tick);
  const dt = Math.min(0.05, clock.getDelta());
  fpsAcc += dt; fpsN++;
  if (fpsAcc > 0.5) { fpsVal = fpsN / fpsAcc; fpsAcc = 0; fpsN = 0; }

  if (!state.dragging) {
    state.yaw += state.yawVel * dt;
    state.pitch = THREE.MathUtils.clamp(state.pitch + state.pitchVel * dt, -0.55, 0.55);
    const damp = Math.exp(-3.2 * dt);
    state.yawVel *= damp; state.pitchVel *= damp;
    state.idle += dt;
    if (state.idle > 2.4 && Math.abs(state.yawVel) < 0.05) state.yaw += 0.16 * dt;
  }

  const r = state.dist;
  if (window.__model) window.__model.rotation.y = state.yaw;
  camera.position.set(
    Math.sin(state.pitch) * 0.10 * r,
    state.target.y + Math.sin(state.pitch) * r,
    Math.cos(state.pitch) * r
  );
  camera.lookAt(state.target);
  renderer.render(scene, camera);
}

/* self test: synthetic drag should rotate the shirt */
function selfTest() {
  const opts = { bubbles: true, pointerId: 1, pointerType: 'touch', isPrimary: true };
  canvas.dispatchEvent(new PointerEvent('pointerdown', { ...opts, clientX: 200, clientY: 400 }));
  for (let i = 1; i <= 26; i++) {
    canvas.dispatchEvent(new PointerEvent('pointermove', { ...opts, clientX: 200 - i * 10, clientY: 400 + i * 0.6 }));
  }
  canvas.dispatchEvent(new PointerEvent('pointerup', { ...opts, clientX: -60, clientY: 415 }));
  window.__testYaw = state.yaw;
}
if (params.has('test')) setTimeout(selfTest, 900);
