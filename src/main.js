import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import {
  skyVertex,
  skyFragment,
  waterShader,
  lanternVertex,
  lanternFragment,
  haloVertex,
  haloFragment,
} from './shaders.js';
import { createAmbience } from './audio.js';

const PALETTE = {
  abyss: '#060920',
  violet: '#191640',
  plum: '#4a2858',
  ember: '#e2734a',
  moon: '#ffd9b0',
  gold: '#ffc27a',
  lanternEdge: '#ff5a2e',
  ridgeNear: '#140f26',
  ridgeFar: '#4a2c55',
  deep: '#04061a',
};
const C = (hex) => new THREE.Color(hex);

const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const MOTION = reduceMotion ? 0.35 : 1;

// ---------- renderer / scene ----------
const canvas = document.getElementById('scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
const dpr = Math.min(window.devicePixelRatio, 2);
renderer.setPixelRatio(dpr);
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.95;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(55, window.innerWidth / window.innerHeight, 0.1, 8000);
const CAM_BASE = new THREE.Vector3(0, 3.2, 18);
const LOOK_BASE = new THREE.Vector3(0, 15, -90);
camera.position.copy(CAM_BASE);
camera.lookAt(LOOK_BASE);

// ---------- sky ----------
const moonDir = new THREE.Vector3(0.22, 0.072, -1).normalize();
const sky = new THREE.Mesh(
  new THREE.SphereGeometry(3000, 64, 32),
  new THREE.ShaderMaterial({
    vertexShader: skyVertex,
    fragmentShader: skyFragment,
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      uAbyss: { value: C(PALETTE.abyss) },
      uViolet: { value: C(PALETTE.violet) },
      uPlum: { value: C(PALETTE.plum) },
      uEmber: { value: C(PALETTE.ember) },
      uMoon: { value: C(PALETTE.moon) },
      uRidgeNear: { value: C(PALETTE.ridgeNear) },
      uRidgeFar: { value: C(PALETTE.ridgeFar) },
      uMoonDir: { value: moonDir },
      uTime: { value: 0 },
      uMA: { value: new THREE.Vector3(0, 1, 0) },
      uMB: { value: new THREE.Vector3(0, 1, 0) },
      uMP: { value: -1 },
    },
  })
);
sky.renderOrder = -1;
scene.add(sky);

// ---------- water (true planar reflection, distorted procedurally) ----------
const REFLECT_SCALE = 0.5;
const water = new Reflector(new THREE.PlaneGeometry(5000, 5000), {
  textureWidth: window.innerWidth * dpr * REFLECT_SCALE,
  textureHeight: window.innerHeight * dpr * REFLECT_SCALE,
  clipBias: 0.003,
  shader: waterShader,
});
water.rotation.x = -Math.PI / 2;
const wu = water.material.uniforms;
wu.uDeep.value = C(PALETTE.deep);
wu.uHaze.value = C(PALETTE.plum).lerp(C(PALETTE.ember), 0.35).multiplyScalar(0.55);
wu.uRipples.value = Array.from({ length: 8 }, () => new THREE.Vector3(0, 0, -100));
scene.add(water);

// ---------- lanterns ----------
const COUNT = 900;

function lanternGeometry() {
  const pts = [];
  const H = 1.15;
  for (let i = 0; i <= 24; i++) {
    const v = i / 24;
    const r = 0.3 + 0.2 * Math.sin(Math.PI * (v * 0.88 + 0.06));
    pts.push(new THREE.Vector2(r, v * H));
  }
  const g = new THREE.LatheGeometry(pts, 24);
  g.translate(0, -H / 2, 0);
  return g;
}

const geo = lanternGeometry();
const seeds = new Float32Array(COUNT);
const fades = new Float32Array(COUNT);
const fadeAttr = new THREE.InstancedBufferAttribute(fades, 1);
fadeAttr.setUsage(THREE.DynamicDrawUsage);
geo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 1));
geo.setAttribute('aFade', fadeAttr);

const lanternMat = new THREE.ShaderMaterial({
  vertexShader: lanternVertex,
  fragmentShader: lanternFragment,
  side: THREE.DoubleSide,
  transparent: true,
  uniforms: {
    uTime: { value: 0 },
    uCore: { value: C(PALETTE.gold) },
    uEdge: { value: C(PALETTE.lanternEdge) },
  },
});
const lanterns = new THREE.InstancedMesh(geo, lanternMat, COUNT);
lanterns.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
lanterns.frustumCulled = false;
lanterns.renderOrder = 1;
scene.add(lanterns);

// halos: one soft additive glow per lantern so distant ones still read as light
const haloGeo = new THREE.BufferGeometry();
const haloPos = new Float32Array(COUNT * 3);
const haloPosAttr = new THREE.BufferAttribute(haloPos, 3);
haloPosAttr.setUsage(THREE.DynamicDrawUsage);
haloGeo.setAttribute('position', haloPosAttr);
haloGeo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 1));
const haloFadeAttr = new THREE.BufferAttribute(fades, 1);
haloFadeAttr.setUsage(THREE.DynamicDrawUsage);
haloGeo.setAttribute('aFade', haloFadeAttr);
const haloMat = new THREE.ShaderMaterial({
  vertexShader: haloVertex,
  fragmentShader: haloFragment,
  transparent: true,
  depthWrite: false,
  blending: THREE.AdditiveBlending,
  uniforms: {
    uTime: { value: 0 },
    uScale: { value: 1 },
    uGold: { value: C(PALETTE.gold) },
  },
});
const halos = new THREE.Points(haloGeo, haloMat);
halos.frustumCulled = false;
halos.renderOrder = 2;
scene.add(halos);

// per-lantern simulation state
const pos = new Float32Array(COUNT * 3);
const rise = new Float32Array(COUNT);
const age = new Float32Array(COUNT);
const scale = new Float32Array(COUNT);
// bumped whenever a lantern is recycled, so wishes know when their lantern is gone
const gen = new Uint32Array(COUNT);
const TOP = 175;

function spawnAmbient(i, y = 0.15, a = 0) {
  pos[i * 3] = (Math.random() - 0.5) * 420;
  pos[i * 3 + 1] = y;
  pos[i * 3 + 2] = -10 - Math.pow(Math.random(), 0.85) * 420;
  rise[i] = 0.55 + Math.random() * 0.6;
  scale[i] = 0.8 + Math.random() * 0.5;
  age[i] = a;
  seeds[i] = Math.random();
  gen[i]++;
}
for (let i = 0; i < COUNT; i++) spawnAmbient(i, Math.random() * TOP, 10);

const smooth = (e0, e1, x) => {
  const t = Math.min(Math.max((x - e0) / (e1 - e0), 0), 1);
  return t * t * (3 - 2 * t);
};

const mat4 = new THREE.Matrix4();
const quat = new THREE.Quaternion();
const euler = new THREE.Euler();
const vPos = new THREE.Vector3();
const vScale = new THREE.Vector3();

function updateLanterns(t, dt) {
  for (let i = 0; i < COUNT; i++) {
    const i3 = i * 3;
    const s = seeds[i];
    age[i] += dt;
    let y = pos[i3 + 1];
    const lift = Math.min(1, 0.2 + age[i] * 0.4);
    pos[i3] += (Math.sin(t * 0.07 + y * 0.03 + s * 6) * 0.35 + 0.22) * dt * MOTION;
    pos[i3 + 2] += (Math.cos(t * 0.05 + y * 0.02 + s * 3) * 0.22 - 0.12) * dt * MOTION;
    y += rise[i] * lift * dt * MOTION;
    pos[i3 + 1] = y;
    if (y > TOP) spawnAmbient(i);

    fades[i] = smooth(0, 0.9, age[i]) * (1 - smooth(TOP - 60, TOP, pos[i3 + 1]));

    const sc = scale[i];
    euler.set(
      Math.sin(t * 0.7 + s * 37) * 0.09,
      s * Math.PI * 2 + t * 0.08,
      Math.cos(t * 0.6 + s * 23) * 0.09
    );
    quat.setFromEuler(euler);
    vPos.set(pos[i3], pos[i3 + 1] + 0.6 * sc, pos[i3 + 2]);
    vScale.setScalar(sc);
    mat4.compose(vPos, quat, vScale);
    lanterns.setMatrixAt(i, mat4);

    haloPos[i3] = vPos.x;
    haloPos[i3 + 1] = vPos.y - 0.1 * sc;
    haloPos[i3 + 2] = vPos.z;
  }
  lanterns.instanceMatrix.needsUpdate = true;
  fadeAttr.needsUpdate = true;
  haloFadeAttr.needsUpdate = true;
  haloPosAttr.needsUpdate = true;
}

// ---------- releasing lanterns ----------
const raycaster = new THREE.Raycaster();
const waterPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const ndc = new THREE.Vector2();
const hit = new THREE.Vector3();
let rippleIdx = 0;
let released = 0;
const countEl = document.getElementById('count');
const hintEl = document.getElementById('hint');

function pointOnWater(x, y) {
  ndc.set(x, y);
  raycaster.setFromCamera(ndc, camera);
  const p = raycaster.ray.intersectPlane(waterPlane, hit);
  if (p && p.distanceTo(camera.position) < 520) {
    // keep fresh lanterns from spawning right in the viewer's face
    const d = p.distanceTo(camera.position);
    if (d < 32) p.sub(camera.position).setY(0).normalize().multiplyScalar(32).add(camera.position).setY(0);
    return p;
  }
  // aimed at the sky: drop it onto the water further out along the same heading
  const d = raycaster.ray.direction;
  const flat = new THREE.Vector2(d.x, d.z).normalize();
  return hit.set(camera.position.x + flat.x * 140, 0, camera.position.z + flat.y * 140);
}

function release(point) {
  let idx = 0;
  for (let i = 1; i < COUNT; i++) if (pos[i * 3 + 1] > pos[idx * 3 + 1]) idx = i;

  pos[idx * 3] = point.x + (Math.random() - 0.5) * 0.8;
  pos[idx * 3 + 1] = 0.05;
  pos[idx * 3 + 2] = point.z + (Math.random() - 0.5) * 0.8;
  rise[idx] = 0.75 + Math.random() * 0.35;
  scale[idx] = 0.95 + Math.random() * 0.3;
  seeds[idx] = Math.random();
  geo.attributes.aSeed.needsUpdate = true;
  haloGeo.attributes.aSeed.needsUpdate = true;
  age[idx] = 0;
  gen[idx]++;

  wu.uRipples.value[rippleIdx].set(point.x, point.z, timer.getElapsed() * MOTION);
  rippleIdx = (rippleIdx + 1) % 8;

  released++;
  countEl.textContent = `${released} lantern${released === 1 ? '' : 's'} released`;
  hintEl.classList.add('quiet');

  vPos.set(point.x, 0, point.z).project(camera);
  ambience.chime(vPos.x);
  return idx;
}

const pointer = { x: 0, y: 0, sx: 0, sy: 0, down: false, last: 0 };

canvas.addEventListener('pointermove', (e) => {
  pointer.x = (e.clientX / window.innerWidth) * 2 - 1;
  pointer.y = -(e.clientY / window.innerHeight) * 2 + 1;
});
canvas.addEventListener('pointerdown', (e) => {
  pointer.x = (e.clientX / window.innerWidth) * 2 - 1;
  pointer.y = -(e.clientY / window.innerHeight) * 2 + 1;
  pointer.down = true;
  pointer.last = timer.getElapsed();
  canvas.setPointerCapture(e.pointerId);
  release(pointOnWater(pointer.x, pointer.y));
});
const stop = () => (pointer.down = false);
canvas.addEventListener('pointerup', stop);
canvas.addEventListener('pointercancel', stop);
window.addEventListener('blur', stop);

window.addEventListener('keydown', (e) => {
  if (e.code !== 'Space' && e.code !== 'Enter') return;
  if (e.target.closest?.('form, button, input')) return;
  e.preventDefault();
  release(pointOnWater((Math.random() - 0.5) * 0.8, -0.35 - Math.random() * 0.4));
});

// ---------- wishes: your words ride up with the lantern, then dissolve ----------
const wishForm = document.getElementById('wish');
const wishInput = document.getElementById('wish-input');
const wishLayer = document.getElementById('wishes');
const wishes = [];
const WISH_LIFE = 14;

wishForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const text = wishInput.value.trim();
  if (!text) {
    wishInput.focus();
    return;
  }
  const idx = release(pointOnWater((Math.random() - 0.5) * 0.5, -0.5 - Math.random() * 0.2));
  const el = document.createElement('div');
  el.className = 'wish';
  el.textContent = text;
  wishLayer.appendChild(el);
  wishes.push({ el, idx, gen: gen[idx], born: timer.getElapsed() });
  countEl.textContent = `“${text}” released`;
  wishInput.value = '';
});

const wishPos = new THREE.Vector3();
function updateWishes(t) {
  for (let w = wishes.length - 1; w >= 0; w--) {
    const wish = wishes[w];
    const a = t - wish.born;
    if (a > WISH_LIFE || gen[wish.idx] !== wish.gen) {
      wish.el.remove();
      wishes.splice(w, 1);
      continue;
    }
    const i3 = wish.idx * 3;
    wishPos.set(pos[i3], pos[i3 + 1] + 1.7 * scale[wish.idx], pos[i3 + 2]).project(camera);
    const x = (wishPos.x * 0.5 + 0.5) * window.innerWidth;
    const y = (-wishPos.y * 0.5 + 0.5) * window.innerHeight;
    const dissolve = smooth(WISH_LIFE * 0.45, WISH_LIFE, a);
    wish.el.style.transform = `translate(${x}px, ${y}px) translate(-50%, -100%)`;
    wish.el.style.opacity = wishPos.z < 1 ? smooth(0, 1.2, a) * (1 - dissolve) : 0;
    wish.el.style.letterSpacing = `${0.04 + dissolve * 0.5}em`;
    wish.el.style.filter = `blur(${dissolve * 4}px)`;
  }
}

// ---------- shooting stars ----------
const su = sky.material.uniforms;
const meteor = { start: 0, dur: 1 };
function dirFrom(az, el) {
  return new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el));
}
function planMeteor(start) {
  meteor.start = start;
  meteor.dur = 0.8 + Math.random() * 0.7;
  const az = (Math.random() - 0.5) * 1.6;
  const el = 0.3 + Math.random() * 0.35;
  const sweep = (Math.random() < 0.5 ? -1 : 1) * (0.25 + Math.random() * 0.25);
  su.uMA.value.copy(dirFrom(az, el));
  su.uMB.value.copy(dirFrom(az + sweep, el - 0.12 - Math.random() * 0.1));
}
planMeteor(4 + Math.random() * 4);
function updateMeteor(t) {
  if (reduceMotion) return;
  const p = (t - meteor.start) / meteor.dur;
  if (p > 1) planMeteor(t + 5 + Math.random() * 10);
  su.uMP.value = p >= 0 && p <= 1 ? p : -1;
}

// ---------- sound ----------
const ambience = createAmbience();
const soundBtn = document.getElementById('sound');
soundBtn.addEventListener('click', () => {
  const on = ambience.toggle();
  soundBtn.setAttribute('aria-pressed', String(on));
  soundBtn.textContent = on ? 'Sound on' : 'Sound off';
});

// ---------- post ----------
const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(window.innerWidth, window.innerHeight), 0.62, 0.55, 0.72);
composer.addPass(bloom);
composer.addPass(new OutputPass());

function resize() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h);
  composer.setSize(w, h);
  water.getRenderTarget().setSize(w * dpr * REFLECT_SCALE, h * dpr * REFLECT_SCALE);
  haloMat.uniforms.uScale.value = (h * dpr) / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)));
}
window.addEventListener('resize', resize);
resize();

// ---------- loop ----------
const timer = new THREE.Timer();
timer.connect(document);
const look = new THREE.Vector3();

renderer.setAnimationLoop(() => {
  timer.update();
  const dt = Math.min(timer.getDelta(), 0.05);
  const t = timer.getElapsed();

  if (pointer.down && t - pointer.last > 0.13) {
    pointer.last = t;
    release(pointOnWater(pointer.x + (Math.random() - 0.5) * 0.02, pointer.y));
  }

  updateLanterns(t, dt);
  updateWishes(t);
  updateMeteor(t);

  if (!reduceMotion) {
    pointer.sx += (pointer.x - pointer.sx) * 0.03;
    pointer.sy += (pointer.y - pointer.sy) * 0.03;
    camera.position.set(
      CAM_BASE.x + Math.sin(t * 0.04) * 3 + pointer.sx * 2.5,
      CAM_BASE.y + Math.sin(t * 0.11) * 0.25 + pointer.sy * 0.8,
      CAM_BASE.z
    );
    look.set(LOOK_BASE.x + pointer.sx * 14, LOOK_BASE.y + pointer.sy * 6, LOOK_BASE.z);
    camera.lookAt(look);
  }

  sky.material.uniforms.uTime.value = t;
  wu.uTime.value = t * MOTION;
  lanternMat.uniforms.uTime.value = t;
  haloMat.uniforms.uTime.value = t;

  composer.render();
});
