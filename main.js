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
const H = 0.72;                       // shirt height in metres
const NECK = 0.086;
const W_F = 0.55;                     // shoulder width reference for the hanger
const W_B = 0.55;
const DEPTH = 0.155;                  // half-depth of the body

// radius profile: hem -> waist -> chest -> shoulder -> neck
const PROFILE = [
  [0.00, 0.262, 0.170],
  [0.14, 0.246, 0.158],
  [0.42, 0.220, 0.142],
  [0.62, 0.242, 0.155],
  [0.80, 0.258, 0.166],
  [0.90, 0.238, 0.158],
  [0.96, 0.150, 0.120],
  [1.00, 0.088, 0.080],
];

function radiusAt(t) {
  for (let i = 1; i < PROFILE.length; i++) {
    if (t <= PROFILE[i][0]) {
      const [t0, x0, z0] = PROFILE[i - 1];
      const [t1, x1, z1] = PROFILE[i];
      const k = (t - t0) / (t1 - t0);
      const e = k * k * (3 - 2 * k);
      return [x0 + (x1 - x0) * e, z0 + (z1 - z0) * e];
    }
  }
  return [PROFILE[PROFILE.length - 1][1], PROFILE[PROFILE.length - 1][2]];
}

function buildTorso(mats) {
  const RINGS = 46, SEG = 64;
  const pos = [], uv = [], idx = [];
  for (let i = 0; i <= RINGS; i++) {
    const t = i / RINGS;
    const y = t * H;
    const [rx, rz] = radiusAt(t);
    for (let j = 0; j <= SEG; j++) {
      const a = (j / SEG) * Math.PI * 2 - Math.PI / 2;  // j=0 at the left seam, front spans the first half
      const fold = 1 + 0.004 * Math.sin(a * 6 + t * 9); // faint cloth ripple
      pos.push(Math.sin(a) * rx * fold, y, Math.cos(a) * rz * fold);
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
  // cap the far end so the body is closed
  const capStart = pos.length / 3;
  pos.push(p1.x, p1.y, p1.z); uv.push(0.5, 1);
  for (let j = 0; j <= SEG; j++) {
    const a = (j / SEG) * Math.PI * 2;
    const p = new THREE.Vector3().copy(p1).addScaledVector(b1, Math.cos(a) * r1).addScaledVector(b2, Math.sin(a) * r1);
    pos.push(p.x, p.y, p.z); uv.push(j / SEG, 1);
  }
  for (let j = 0; j < SEG; j++) idx.push(capStart, capStart + 1 + j, capStart + 2 + j);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function buildSleeve(side, mats) {
  // sleeve grows out of the shoulder and falls down-outward; the first ring
  // sits inside the torso so the seam is closed from every angle
  const p0 = new THREE.Vector3(side * 0.140, H * 0.845, 0.0);
  const p1 = new THREE.Vector3(side * 0.285, H * 0.330, 0.020);
  const g = tubeGeo(p0, p1, 0.088, 0.070, 26, 18);
  const m = new THREE.Mesh(g, mats.sleeve);
  m.castShadow = true;
  m.material.side = THREE.DoubleSide;
  const grp = new THREE.Group();
  grp.add(m);
  const inner = new THREE.Mesh(tubeGeo(p1, new THREE.Vector3().copy(p1).addScaledVector(new THREE.Vector3().subVectors(p0, p1).normalize(), 0.045), 0.070, 0.066, 20, 3), mats.navyBand);
  inner.material = mats.navyBand;
  grp.add(inner);
  // cuff band at the sleeve opening
  const dir = new THREE.Vector3().subVectors(p1, p0).normalize();
  const cuff = new THREE.Mesh(new THREE.TorusGeometry(0.073, 0.009, 8, 28), mats.navyBand);
  cuff.position.copy(p1).addScaledVector(dir, -0.004);
  cuff.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir);
  cuff.castShadow = true;
  grp.add(cuff);
  return grp;
}

function shirtMaterial(map, nrm) {
  const m = new THREE.MeshStandardMaterial({
    map, roughness: 0.93, metalness: 0.0, envMapIntensity: 0.35,
    side: THREE.FrontSide,
  });
  if (nrm) {
    nrm.wrapS = nrm.wrapT = THREE.RepeatWrapping;
    nrm.repeat.set(3, 3);
    m.normalMap = nrm;
    m.normalScale = new THREE.Vector2(0.55, 0.55);
  }
  return m;
}

function buildJersey(tFront, tBack, mats) {
  const g = new THREE.Group();
  const geo = buildTorso(mats);
  const body = new THREE.Mesh(geo, shirtMaterial(tFront, mats.nrm));
  body.castShadow = true;
  g.add(body);

  g.add(buildSleeve(-1, mats), buildSleeve(1, mats));

  // collar ring
  const collar = new THREE.Mesh(
    new THREE.TorusGeometry(0.098, 0.016, 10, 40),
    new THREE.MeshStandardMaterial({ color: 0x0d1730, roughness: 0.9 })
  );
  collar.rotation.x = Math.PI / 2;
  collar.position.y = H - 0.004;
  collar.scale.set(1, 0.92, 1);
  collar.castShadow = true;
  g.add(collar);

  // close the hem
  const hem = new THREE.Mesh(
    new THREE.CircleGeometry(0.252, 48),
    new THREE.MeshStandardMaterial({ color: 0x0a1224, roughness: 1 })
  );
  hem.rotation.x = Math.PI / 2;
  hem.scale.set(1, 0.66, 1);
  hem.position.y = 0.001;
  g.add(hem);

  return g;
}

/* ----------------------------------------------------------------- hanger */
function buildHanger(woodTex) {
  const g = new THREE.Group();
  const wood = new THREE.MeshStandardMaterial({ map: woodTex, color: 0xc39a63, roughness: 0.5, metalness: 0.02 });
  const metal = new THREE.MeshStandardMaterial({ color: 0xd8dde3, roughness: 0.28, metalness: 0.9 });

  // two sloped arms meeting under the hook
  const armLen = W_F * 0.46;
  for (const s of [-1, 1]) {
    const arm = new THREE.Mesh(new THREE.BoxGeometry(armLen, 0.019, 0.030), wood);
    arm.position.set(s * armLen * 0.46, -armLen * 0.115, 0);
    arm.rotation.z = -s * 0.24;
    arm.castShadow = true;
    g.add(arm);
  }
  // lower rail
  const rail = new THREE.Mesh(new THREE.BoxGeometry(W_F * 0.50, 0.015, 0.024), wood);
  rail.position.set(0, -0.128, 0);
  rail.castShadow = true;
  g.add(rail);

  // neck block + stem
  const neck = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.05, 0.030), wood);
  neck.position.set(0, 0.005, 0);
  g.add(neck);

  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.0055, 0.0055, 0.10, 12), metal);
  stem.position.set(0, 0.075, 0);
  g.add(stem);

  // hook: a real J curve
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0.118, 0),
    new THREE.Vector3(0, 0.168, 0),
    new THREE.Vector3(0.012, 0.196, 0),
    new THREE.Vector3(0.040, 0.198, 0),
    new THREE.Vector3(0.055, 0.176, 0),
  ]);
  const hook = new THREE.Mesh(new THREE.TubeGeometry(curve, 24, 0.0058, 8, false), metal);
  hook.castShadow = true;
  g.add(hook);

  return g;
}

/* ----------------------------------------------------------------- shorts */
function buildShorts(woodTex, mint, navy) {
  const g = new THREE.Group();
  const waistY = 0.34, legLen = 0.25;
  // waistband (closed ring)
  const band = new THREE.Mesh(new THREE.CylinderGeometry(0.142, 0.145, 0.055, 40, 1, false), navy);
  band.position.y = waistY; band.scale.z = 0.66; band.castShadow = true; g.add(band);
  const seat = new THREE.Mesh(new THREE.CylinderGeometry(0.145, 0.158, 0.15, 40, 1, false), navy);
  seat.position.y = waistY - 0.10; seat.scale.z = 0.66; seat.castShadow = true; g.add(seat);
  // two closed legs
  for (const side of [-1, 1]) {
    const p0 = new THREE.Vector3(side * 0.076, waistY - 0.16, 0);
    const p1 = new THREE.Vector3(side * 0.086, waistY - 0.16 - legLen, 0.004);
    const leg = new THREE.Mesh(tubeGeo(p0, p1, 0.086, 0.092, 24, 10), navy);
    leg.castShadow = true; leg.material = navy.clone(); leg.material.side = THREE.DoubleSide;
    g.add(leg);
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.016, legLen + 0.06, 0.115), mint);
    stripe.position.set(side * 0.160, waistY - 0.14 - legLen / 2, 0.0);
    stripe.castShadow = true;
    g.add(stripe);
  }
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
  const navy = new THREE.MeshStandardMaterial({ color: 0x121c33, roughness: 0.85, metalness: 0.0, envMapIntensity: 0.3 });
    const sleeveMat = new THREE.MeshStandardMaterial({ map: T.sleeve, roughness: 0.9, metalness: 0.0, envMapIntensity: 0.35, side: THREE.DoubleSide });
  const mats = { sleeve: sleeveMat, nrm: T.nrm, navyBand: navy };
  const model = new THREE.Group();
  scene.add(model);
  window.__model = model;
  model.add(buildJersey(T.front, T.back, mats));

  const hanger = buildHanger(T.wood);
  hanger.position.set(0, H * 0.965, -0.030);
  hanger.scale.setScalar(1.05);
  model.add(hanger);

  // full kit: shorts hanging on their own wooden hanger behind-right
  const shorts = buildShorts(T.wood, mint, navy);
  shorts.position.set(0.46, 0.02, -0.34);
  shorts.rotation.y = -0.22;
  model.add(shorts);
  const hanger2 = buildHanger(T.wood);
  hanger2.position.set(0.46, 0.40, -0.36);
  hanger2.scale.setScalar(0.80);
  hanger2.rotation.y = -0.22;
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
  dist: params.has('dist') ? parseFloat(params.get('dist')) : 2.95,
  yawVel: 0, pitchVel: 0,
  dragging: false, lastX: 0, lastY: 0, lastT: 0,
  idle: 0, pointers: new Map(), pinchStart: 0, pinchDist: 1.62,
  target: new THREE.Vector3(0, 0.40, 0),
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
