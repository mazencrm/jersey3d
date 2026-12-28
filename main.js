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
renderer.toneMappingExposure = 1.10;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(38, 1, 0.05, 60);

const loader = new THREE.TextureLoader();
function tex(url, srgb = true) {
  return new Promise((res) => loader.load(url,
    (t) => { if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; res(t); },
    undefined, () => res(null)));
}

/* ------------------------------------------------------------------ shirt */
// CC0 blank football kit (mint.gg), 18,812 tris, shirt + shorts in one mesh.
// The mesh's own UV atlas is scattered, so the print is projected onto it
// cylindrically in the shader instead of being painted into that atlas.
const KIT_YMIN = -0.300;                 // shirt hem, tucked inside the waistband
const KIT_YMAX = 0.945;
const KIT_H = KIT_YMAX - KIT_YMIN;
const KIT_SCALE = 0.66;
const FY = -0.45;          // floor plane: kit hem sits 0.45 above it

function kitGeometry(buf) {
  const NV = 12161, NI = 56436;
  const pos = new Float32Array(buf, 0, NV * 3);
  const nrm = new Float32Array(buf, NV * 12, NV * 3);
  const uvs = new Float32Array(buf, NV * 24, NV * 2);
  const idx = new Uint16Array(buf, NV * 32, NI);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  const g2 = g.toNonIndexed();
  const P = g2.attributes.position.array;
  const n = P.length / 3;
  const k = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) {
    const x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2];
    k[i * 2] = 0.5 + Math.atan2(x, z) / 6.28318530718;
    k[i * 2 + 1] = (y - KIT_YMIN) / KIT_H;
  }
  for (let t = 0; t < n; t += 3) {
    const a = k[t * 2], b = k[(t + 1) * 2], c = k[(t + 2) * 2];
    if (Math.max(a, b, c) - Math.min(a, b, c) > 0.5) {
      for (let j = 0; j < 3; j++) if (k[(t + j) * 2] < 0.5) k[(t + j) * 2] += 1;
    }
  }
  g2.setAttribute('kituv', new THREE.BufferAttribute(k, 2));
  g2.computeBoundingSphere();
  return g2;
}

function kitMaterial(design, nrm) {
  const m = new THREE.MeshStandardMaterial({
    color: 0xffffff, roughness: 0.86, metalness: 0.0,
    envMapIntensity: 0.32, side: THREE.DoubleSide,
    emissive: new THREE.Color(0x0e1a2e), emissiveIntensity: 0.35,
  });
  if (design) { design.wrapS = design.wrapT = THREE.RepeatWrapping; design.minFilter = THREE.LinearMipmapLinearFilter; design.anisotropy = 4; }
  m.onBeforeCompile = (sh) => {
    sh.uniforms.designMap = { value: design };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 kituv;\nvarying vec2 vKitUV;\nvarying vec2 vKitR;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvKitUV = kituv;\nvKitR = vec2(length(position.xz), position.y);');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D designMap;\nvarying vec2 vKitUV;\nvarying vec2 vKitR;')
      .replace('#include <map_fragment>', [
        'float kV = clamp(vKitUV.y, 0.0, 1.0);',
        'vec3 kDesign = texture2D(designMap, vec2(vKitUV.x, kV)).rgb;',
        'vec3 kSleeve = vec3(0.00182, 0.00560, 0.01938);',
        'float kS = smoothstep(0.405, 0.445, vKitR.x) * smoothstep(0.26, 0.34, vKitR.y);',
        'diffuseColor.rgb = mix(kDesign, kSleeve, kS);',
      ].join('\n'));
  };
  return m;
}


function buildSleeveLining() {
  const g = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({
    color: new THREE.Color().setRGB(0.0060, 0.0150, 0.0420),
    emissive: new THREE.Color().setRGB(0.0026, 0.0068, 0.0180),
    roughness: 0.95, metalness: 0.0, side: THREE.DoubleSide,
  });
  for (const s of [1, -1]) {
    const A = new THREE.Vector3(s * 0.395, 0.412, -0.050);
    const B = new THREE.Vector3(s * 0.540, 0.472, -0.096);
    const dir = B.clone().sub(A);
    const len = dir.length();
    const geo = new THREE.CylinderGeometry(0.076, 0.094, len, 22, 1, false);
    const m = new THREE.Mesh(geo, mat);
    m.position.copy(A).add(B).multiplyScalar(0.5);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
    m.scale.set(1.0, 1.0, 0.88);
    m.castShadow = false; m.receiveShadow = true;
    g.add(m);
  }
  return g;
}

function buildKit(T, mats) {
  const g = new THREE.Group();
  const mesh = new THREE.Mesh(kitGeometry(T.kit), mats.kitMat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  g.add(mesh);
  g.add(buildSleeveLining());
  g.scale.setScalar(KIT_SCALE);
  g.position.y = 0.62;                   // hem of the shorts near the floor line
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

  const seat = new THREE.Mesh(new THREE.CylinderGeometry(0.206, 0.202, 0.15, 40, 1, false), mats.shortsMat);
  seat.position.y = waistY - 0.10; seat.scale.z = 0.60; seat.castShadow = true; g.add(seat);

  for (const side of [-1, 1]) {
    const p0 = new THREE.Vector3(side * 0.096, waistY - 0.13, 0);
    const p1 = new THREE.Vector3(side * 0.104, waistY - 0.13 - legLen, 0.004);
    const leg = new THREE.Mesh(tubeGeo(p0, p1, 0.106, 0.098, 24, 8), mats.shortsMat);
    leg.scale.z = 0.80; leg.castShadow = true; g.add(leg);
    // thin kit stripe lying on the outside of the leg, inside its outline
    const stripe = new THREE.Mesh(new THREE.CylinderGeometry(0.1015, 0.0945, legLen - 0.01, 10, 1, true, -0.34, 0.68), mats.mint);
    stripe.position.set(side * 0.100, waistY - 0.13 - legLen / 2, 0);
    stripe.scale.z = 0.80; stripe.rotation.z = side * 0.017;
    stripe.material.side = THREE.DoubleSide;
    g.add(stripe);
  }

  // crotch piece joining the two legs
  const join = new THREE.Mesh(new THREE.CylinderGeometry(0.10, 0.085, 0.13, 18, 1, false), mats.shortsMat);
  join.position.set(0, waistY - 0.17, 0); join.scale.z = 0.62; join.castShadow = true; g.add(join);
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


/* --------------------------------------------------------------- football */
function buildBall(r) {
  const ico = new THREE.IcosahedronGeometry(r, 3);
  const g = ico.toNonIndexed();
  const P = g.attributes.position;
  const t = (1 + Math.sqrt(5)) / 2;
  const dirs = [];
  for (const a of [-1, 1]) for (const b of [-1, 1]) {
    dirs.push(new THREE.Vector3(0, a * 1, b * t));
    dirs.push(new THREE.Vector3(a * 1, b * t, 0));
    dirs.push(new THREE.Vector3(b * t, 0, a * 1));
  }
  dirs.forEach((d) => d.normalize());
  const col = new Float32Array(P.count * 3);
  const c = new THREE.Vector3();
  const white = new THREE.Color(0xeceae4), black = new THREE.Color(0x14161c);
  for (let f = 0; f < P.count; f += 3) {
    c.set(0, 0, 0);
    for (let k = 0; k < 3; k++) {
      c.x += P.getX(f + k); c.y += P.getY(f + k); c.z += P.getZ(f + k);
    }
    c.normalize();
    let best = -1;
    for (const d of dirs) best = Math.max(best, c.dot(d));
    const isBlack = best > 0.932;
    const cc = isBlack ? black : white;
    for (let k = 0; k < 3; k++) { col[(f + k) * 3] = cc.r; col[(f + k) * 3 + 1] = cc.g; col[(f + k) * 3 + 2] = cc.b; }
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return new THREE.Mesh(g, new THREE.MeshStandardMaterial({
    vertexColors: true, flatShading: true, roughness: 0.55, metalness: 0.02, envMapIntensity: 0.5,
  }));
}


function floorTexture() {
  const cv = document.createElement('canvas');
  cv.width = cv.height = 1024;
  const c = cv.getContext('2d');
  const planks = 8, ph = 1024 / planks;
  for (let i = 0; i < planks; i++) {
    const y = i * ph;
    const b = 96 + Math.round(14 * Math.sin(i * 2.3));
    c.fillStyle = `rgb(${b + 24},${b - 6},${b - 34})`;
    c.fillRect(0, y, 1024, ph);
    for (let g = 0; g < 70; g++) {
      const gy = y + Math.random() * ph;
      c.strokeStyle = `rgba(0,0,0,${0.02 + Math.random() * 0.035})`;
      c.lineWidth = 1 + Math.random();
      c.beginPath();
      c.moveTo(0, gy);
      c.bezierCurveTo(300, gy + (Math.random() - 0.5) * 5, 700, gy + (Math.random() - 0.5) * 5, 1024, gy);
      c.stroke();
    }
    c.fillStyle = 'rgba(0,0,0,0.55)'; c.fillRect(0, y + ph - 3, 1024, 3);
    c.fillStyle = 'rgba(255,224,186,0.06)'; c.fillRect(0, y, 1024, 2);
  }
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

function buildRoom(woodTex) {
  const g = new THREE.Group();
  const slat = slatTexture();
  slat.repeat.set(1, 1);

  // floor
  const floorTex = floorTexture(); floorTex.repeat.set(6, 6);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(26, 26),
    new THREE.MeshStandardMaterial({ map: floorTex, color: 0x7d5c3c, roughness: 0.72, metalness: 0.02 }));
  floor.rotation.x = -Math.PI / 2; floor.position.y = FY; floor.receiveShadow = true;
  g.add(floor);

  // back + side walls (pushed well back so the room reads deep)
  const wallMat = new THREE.MeshStandardMaterial({ color: 0x3a2a1e, roughness: 0.95 });
  const back = new THREE.Mesh(new THREE.PlaneGeometry(18, 3.3), wallMat);
  back.position.set(0, 1.15, -4.40); back.receiveShadow = true; g.add(back);
  const left = new THREE.Mesh(new THREE.PlaneGeometry(7.2, 3.3), wallMat);
  left.rotation.y = Math.PI / 2; left.position.set(-3.15, 1.15, -1.60); left.receiveShadow = true; g.add(left);
  const right = new THREE.Mesh(new THREE.PlaneGeometry(7.2, 3.3), wallMat);
  right.rotation.y = -Math.PI / 2; right.position.set(3.15, 1.15, -1.60); right.receiveShadow = true; g.add(right);
  const ceil = new THREE.Mesh(new THREE.PlaneGeometry(18, 18), new THREE.MeshStandardMaterial({ color: 0x1a130d, roughness: 1 }));
  ceil.rotation.x = Math.PI / 2; ceil.position.y = 2.55; g.add(ceil);

  // lockers: slatted doors with handles, standing against the back wall
  const lockerMat = new THREE.MeshStandardMaterial({ map: slat, color: 0xd2ad80, roughness: 0.66, metalness: 0.05 });
  const metal = new THREE.MeshStandardMaterial({ color: 0x2a2a2c, roughness: 0.45, metalness: 0.75 });
  const LZ = -4.04, LH = 1.58, LW = 0.44, LD = 0.30, LS = 0.462;
  for (let i = 0; i < 9; i++) {
    const x = (i - 4) * LS;
    const box = new THREE.Mesh(new THREE.BoxGeometry(LW, LH, LD), lockerMat);
    box.position.set(x, FY + LH / 2, LZ);
    box.receiveShadow = true;
    g.add(box);
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.010, 0.010, 0.10, 10), metal);
    handle.position.set(x + LW * 0.33, FY + LH * 0.56, LZ + LD / 2 + 0.012);
    g.add(handle);
  }
  // plinth under the lockers
  const plinth = new THREE.Mesh(new THREE.BoxGeometry(9 * LS, 0.08, LD + 0.03),
    new THREE.MeshStandardMaterial({ color: 0x1a1512, roughness: 0.9 }));
  plinth.position.set(0, FY + 0.04, LZ); g.add(plinth);

  // long bench, further back so it reads as depth
  const benchMat = new THREE.MeshStandardMaterial({ map: woodTex, color: 0xb98d5c, roughness: 0.55 });
  const BZ = -2.05, BH = 0.42;
  const seatB = new THREE.Mesh(new THREE.BoxGeometry(3.60, 0.062, 0.40), benchMat);
  seatB.position.set(-0.10, FY + BH, BZ); seatB.receiveShadow = true;
  g.add(seatB);
  for (const sx of [-1.58, 1.28]) {
    const legM = new THREE.Mesh(new THREE.BoxGeometry(0.060, BH - 0.03, 0.34), metal);
    legM.position.set(sx, FY + (BH - 0.03) / 2, BZ); g.add(legM);
  }

  // football with pentagon panels
  const ball = buildBall(0.090);
  ball.position.set(-0.58, FY + 0.090, -1.90); ball.receiveShadow = true;
  g.add(ball);

  // bottle with a label, standing on the bench
  const BX = 0.62, BY = FY + BH + 0.031, BZZ = BZ;
  const bottle = new THREE.Mesh(new THREE.CylinderGeometry(0.030, 0.034, 0.20, 20),
    new THREE.MeshStandardMaterial({ color: 0x63b9a6, roughness: 0.30, metalness: 0.1 }));
  bottle.position.set(BX, BY + 0.10, BZZ); g.add(bottle);
  const label = new THREE.Mesh(new THREE.CylinderGeometry(0.0312, 0.0332, 0.072, 20, 1, true),
    new THREE.MeshStandardMaterial({ color: 0xf2f4f6, roughness: 0.62, side: THREE.DoubleSide }));
  label.position.set(BX, BY + 0.105, BZZ); g.add(label);
  const labelBar = new THREE.Mesh(new THREE.CylinderGeometry(0.0316, 0.0322, 0.016, 20, 1, true),
    new THREE.MeshStandardMaterial({ color: 0x14284f, roughness: 0.7, side: THREE.DoubleSide }));
  labelBar.position.set(BX, BY + 0.105, BZZ); g.add(labelBar);
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.03, 14),
    new THREE.MeshStandardMaterial({ color: 0x1e2b46, roughness: 0.5 }));
  cap.position.set(BX, BY + 0.215, BZZ); g.add(cap);

  // ceiling light line + two soft panels
  const stripMat = new THREE.MeshBasicMaterial({ color: 0xfff1d8 });
  const strip = new THREE.Mesh(new THREE.BoxGeometry(4.20, 0.030, 0.14), stripMat);
  strip.position.set(0, 2.51, -1.55); g.add(strip);
  const panelMat = new THREE.MeshBasicMaterial({ color: 0xfff3dd });
  for (const px of [-2.4, 2.4]) {
    const pnl = new THREE.Mesh(new THREE.PlaneGeometry(1.0, 0.26), panelMat);
    pnl.rotation.x = Math.PI / 2; pnl.position.set(px, 2.53, 0.15); g.add(pnl);
  }
  return g;
}

/* ------------------------------------------------------------------ boot */
window.__errors = [];
window.addEventListener('error', (e) => window.__errors.push(String(e.message || e.error)));
window.addEventListener('unhandledrejection', (e) => window.__errors.push('promise: ' + String(e.reason)));

const files = {
  kit: './kit.bin',
  design: './design.webp?v=27',
  wood: './wood.jpg',
  navy: './p_navy.jpg',
};

function bin(url) {
  return fetch(url).then((r) => r.arrayBuffer()).catch(() => null);
}

Promise.all([
  tex(files.design), tex(files.wood), tex(files.navy), bin(files.kit),
]).then(([design, wood, navyTex, kitBuf]) => {
  const T = { design, wood, navy: navyTex, kit: kitBuf };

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
  if (T.design) { T.design.wrapS = THREE.RepeatWrapping; T.design.wrapT = THREE.ClampToEdgeWrapping; }
  const kitMat = kitMaterial(T.design);
  const mats = { kitMat };
  const model = new THREE.Group();
  scene.add(model);
  window.__model = model;
  model.add(buildKit(T, mats));

  const hanger = buildHanger(T.wood);
  hanger.position.set(0, 1.10, -0.02);
  hanger.scale.setScalar(0.92);
  model.add(hanger);

  scene.add(buildRoom(T.wood));

  /* lights: soft room lighting - big soft key, cool fill, gentle rims */
  scene.add(new THREE.AmbientLight(0x36465f, 0.95));
  const hemi = new THREE.HemisphereLight(0xcfdcff, 0x402c1b, 1.45);
  scene.add(hemi);

  // three low ceiling lamps along the strip fake a long area light
  for (const lx of [-1.5, 0, 1.5]) {
    const lamp = new THREE.SpotLight(0xfff2dd, 4.0, 14, 1.2, 1.0, 0.8);
    lamp.position.set(lx, 2.45, -1.55);
    lamp.target.position.set(lx * 0.55, FY, -1.0);
    scene.add(lamp, lamp.target);
  }

  // key: wide, fully soft-edged, the only shadow caster
  const key = new THREE.SpotLight(0xfff4e6, 4.6, 14, 1.05, 1.0, 1.5);
  key.position.set(0.85, 2.45, 1.55);
  key.target.position.set(0, 0.45, 0);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.radius = 10;
  key.shadow.bias = -0.0012;
  key.shadow.camera.near = 0.5; key.shadow.camera.far = 12;
  scene.add(key, key.target);

  // wall wash so the locker room reads, not a black void
  const wash = new THREE.SpotLight(0xffe9c9, 15, 14, 1.25, 1.0, 1.2);
  wash.position.set(0, 2.10, -1.30);
  wash.target.position.set(0, -0.20, -4.10);
  scene.add(wash, wash.target);

  // even, shadowless floor light - no blotches on the wood
  const floorFill = new THREE.DirectionalLight(0xffe8cc, 1.00);
  floorFill.position.set(0.4, 3.0, 1.2);
  floorFill.target.position.set(0, FY, -0.4);
  scene.add(floorFill, floorFill.target);

  const fill = new THREE.SpotLight(0xc6dcff, 2.2, 12, 1.2, 1.0, 1.4);
  fill.position.set(-2.6, 1.30, 1.70);
  fill.target.position.set(0, 0.40, 0);
  scene.add(fill, fill.target);

  const rim = new THREE.SpotLight(0xbfffe8, 3.4, 10, 1.0, 1.0, 1.3);
  rim.position.set(-1.5, 1.60, -2.60);
  rim.target.position.set(0, 0.50, 0);
  scene.add(rim, rim.target);

  const rim2 = new THREE.SpotLight(0xffe0b8, 2.4, 10, 1.0, 1.0, 1.3);
  rim2.position.set(1.9, 1.20, -2.40);
  rim2.target.position.set(0, 0.50, 0);
  scene.add(rim2, rim2.target);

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
  yaw: params.has('yaw') ? parseFloat(params.get('yaw')) : 0.42,
  pitch: params.has('pitch') ? parseFloat(params.get('pitch')) : 0.161,
  dist: params.has('dist') ? parseFloat(params.get('dist')) : 3.15,
  yawVel: 0, pitchVel: 0,
  dragging: false, lastX: 0, lastY: 0, lastT: 0,
  idle: 0, pointers: new Map(), pinchStart: 0, pinchDist: 1.62,
  userDist: params.has('dist'),
  target: new THREE.Vector3(0, 0.62, 0),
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
      state.userDist = true;
      state.dist = THREE.MathUtils.clamp(state.pinchDist * (state.pinchStart / d), 0.95, 3.6);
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
  state.userDist = true;
  state.dist = THREE.MathUtils.clamp(state.dist + e.deltaY * 0.0016, 0.95, 3.6);
  state.idle = 0;
}, { passive: false });

/* ----------------------------------------------------------------- render */
let clock = null;
let fpsAcc = 0, fpsN = 0, fpsVal = 0;
let fps2 = 0;
function measureFps() {
  let n = 0;
  const t0 = performance.now();
  const step = () => {
    n++;
    const el = performance.now() - t0;
    if (el < 2000) requestAnimationFrame(step);
    else { fps2 = n / (el / 1000); window.__fps2 = +fps2.toFixed(1); diag(); }
  };
  requestAnimationFrame(step);
}

function fitDist() {
  const a = Math.max(0.34, window.innerWidth / Math.max(1, window.innerHeight));
  const tanY = Math.tan(camera.fov * Math.PI / 360);
  const byH = 1.26 / (0.565 * 2 * tanY);    // kit is 1.26 tall; hold it at ~56% of frame height
  const byW = 0.86 / (2 * tanY * a);
  return Math.min(3.8, Math.max(1.6, Math.max(byH, byW)));
}

function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  if (!state.userDist) state.dist = fitDist();
}
window.addEventListener('resize', resize);

function diag() {
  const o = {
    yaw: +state.yaw.toFixed(3), pitch: +state.pitch.toFixed(3), dist: +state.dist.toFixed(3),
    fps: Math.round(fpsVal), errors: window.__errors || [], ready: true,
    tris: renderer.info.render.triangles, calls: renderer.info.render.calls,
    ms: Math.round(performance.now()), build: 'v6',
    fps2: window.__fps2 === undefined ? 0 : window.__fps2,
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
  setTimeout(measureFps, 2600);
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
