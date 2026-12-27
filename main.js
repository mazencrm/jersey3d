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
renderer.toneMappingExposure = 1.02;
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
const W_F = H * (880 / 1069);         // front cutout aspect
const W_B = H * (723 / 873);          // back cutout aspect
const DEPTH = 0.080;                  // how far the chest bulges

function shellGeometry(w, h, depth) {
  const g = new THREE.PlaneGeometry(w, h, 56, Math.round(56 * h / w));
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const xn = x / w;                                   // -0.5 .. 0.5
    const bend = depth * Math.cos(xn * Math.PI);        // full bulge mid, flat at seams
    p.setZ(i, bend);
  }
  g.computeVertexNormals();
  return g;
}

function shirtMaterial(map) {
  return new THREE.MeshStandardMaterial({
    map, alphaTest: 0.5, transparent: false, side: THREE.FrontSide,
    roughness: 0.93, metalness: 0.0, envMapIntensity: 0.32,
  });
}

function buildJersey(tFront, tBack) {
  const g = new THREE.Group();

  const thick = (map) => new THREE.MeshStandardMaterial({
    map, alphaTest: 0.5, side: THREE.DoubleSide, color: 0x121c33,
    roughness: 1.0, metalness: 0.0, envMapIntensity: 0.15,
  });

  const front = new THREE.Mesh(shellGeometry(W_F, H, DEPTH), shirtMaterial(tFront));
  front.position.set(0, H / 2, 0.020);
  front.castShadow = true;
  g.add(front);
  const frontBack = new THREE.Mesh(shellGeometry(W_F, H, DEPTH), thick(tFront));
  frontBack.position.set(0, H / 2, 0.006);
  g.add(frontBack);

  const backGroup = new THREE.Group();
  backGroup.rotation.y = Math.PI;
  const back = new THREE.Mesh(shellGeometry(W_B, H, DEPTH), shirtMaterial(tBack));
  back.position.set(0, H / 2, 0.020);
  back.castShadow = true;
  backGroup.add(back);
  const backBack = new THREE.Mesh(shellGeometry(W_B, H, DEPTH), thick(tBack));
  backBack.position.set(0, H / 2, 0.006);
  backGroup.add(backBack);
  g.add(backGroup);

  // soft body inside the shell: gives a real profile at 90 degrees
  const bodyMat = new THREE.MeshStandardMaterial({ color: 0x0c1428, roughness: 0.98, metalness: 0.0 });
  const body = new THREE.Mesh(new THREE.SphereGeometry(1, 40, 28), bodyMat);
  body.scale.set(W_F * 0.36, H * 0.47, DEPTH * 0.80);
  body.position.set(0, H * 0.50, 0);
  g.add(body);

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

/* ------------------------------------------------------------------ boot */
window.__errors = [];
window.addEventListener('error', (e) => window.__errors.push(String(e.message || e.error)));
window.addEventListener('unhandledrejection', (e) => window.__errors.push('promise: ' + String(e.reason)));

const files = {
  front: './shirt_front.png',
  back: './shirt_back.png',
  bg: './bg.jpg',
  wood: './wood.jpg',
};

Promise.all(Object.entries(files).map(async ([k, p]) => [k, await tex(p)])).then((pairs) => {
  const T = Object.fromEntries(pairs);

  // room photo as the backdrop and as the ambient light source
  if (T.bg) {
    const envTex = T.bg.clone();
    envTex.mapping = THREE.EquirectangularReflectionMapping;
    envTex.needsUpdate = true;
    scene.background = T.bg;
    scene.backgroundIntensity = 1.15;
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromEquirectangular(envTex).texture;
    pmrem.dispose();
  }

  scene.add(buildJersey(T.front, T.back));

  const hanger = buildHanger(T.wood);
  hanger.position.set(0, H * 0.985, -0.016);
  hanger.scale.setScalar(0.95);
  scene.add(hanger);

  /* lights: soft, cinematic, warm key + cool fill + rim */
  const hemi = new THREE.HemisphereLight(0xbcd6ff, 0x2a1a10, 0.45);
  scene.add(hemi);

  const key = new THREE.SpotLight(0xfff0dd, 26, 8, 0.7, 0.65, 1.6);
  key.position.set(1.15, 1.75, 1.55);
  key.target.position.set(0, 0.45, 0);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  key.shadow.bias = -0.0009;
  scene.add(key, key.target);

  const fill = new THREE.SpotLight(0xbfd9ff, 12, 8, 0.9, 0.8, 1.5);
  fill.position.set(-1.5, 0.9, 1.15);
  fill.target.position.set(0, 0.4, 0);
  scene.add(fill, fill.target);

  const rim = new THREE.SpotLight(0xa8ffe4, 16, 7, 0.8, 0.9, 1.4);
  rim.position.set(-0.7, 1.3, -1.6);
  rim.target.position.set(0, 0.5, 0);
  scene.add(rim, rim.target);

  const rim2 = new THREE.SpotLight(0xffd9a8, 10, 7, 0.8, 0.9, 1.4);
  rim2.position.set(1.1, 1.0, -1.5);
  rim2.target.position.set(0, 0.5, 0);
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
  shadow.position.set(0, -0.30, 0);
  scene.add(shadow);

  start();
});

/* -------------------------------------------------------------- controls */
const state = {
  yaw: params.has('yaw') ? parseFloat(params.get('yaw')) : 0,
  pitch: params.has('pitch') ? parseFloat(params.get('pitch')) : 0.06,
  dist: params.has('dist') ? parseFloat(params.get('dist')) : 1.98,
  yawVel: 0, pitchVel: 0,
  dragging: false, lastX: 0, lastY: 0, lastT: 0,
  idle: 0, pointers: new Map(), pinchStart: 0, pinchDist: 1.62,
  target: new THREE.Vector3(0, 0.38, 0),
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
  camera.position.set(
    Math.sin(state.yaw) * Math.cos(state.pitch) * r,
    state.target.y + Math.sin(state.pitch) * r,
    Math.cos(state.yaw) * Math.cos(state.pitch) * r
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
