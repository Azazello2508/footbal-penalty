/* 3D-фигура игрока в «🃏 Карточке игрока» (этап 1 внедрения 3D, 02.12.2026). Перенесено из рабочей папки football-bot-3D
   (просмотр/profile.html, шаг 4): фигура в форме клуба с номером, фамилией и эмблемой, вращение пальцем, приближение,
   виды «Лицо / Во весь рост / Спина», стойка с дыханием, движения по кнопке (записи сцены пенальти).

   ПО КНОПКЕ: этот файл подключает только webapp/squad/index.html (p3After) — после нажатия кнопки «3D» в карточке (видна всем
   игрокам, решение владельца 02.12). Пока кнопка не нажата, страница не запрашивает ни three.js, ни модели.

   Что бережём: на видеокарте всегда один игрок (прежний освобождается); скачанные модели — до 4 последних в памяти;
   pixelRatio не больше 2; без карты теней; кадры рисуются, только пока что-то движется (после касания ещё 6 с «дыхания»);
   фигура за экраном или вкладка скрыта — не рисуем. Любая ошибка — onFail(текст): страница возвращает обычную футболку.

   Модели — MODELS_URL (webapp/3d/config.js), файлы <номер>_profile.glb (сжаты meshopt + WebP). Своих моделей у игроков
   пока нет: страница выбирает одно из 10 готовых тел (см. p3Model в index.html). */
import * as THREE from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {RoomEnvironment} from 'three/addons/environments/RoomEnvironment.js';
import * as K3 from '../3d/kit3d.js';
import {MODELS_URL} from '../3d/config.js';

export const GK_AUTO = ['#f97316', '#a855f7', '#06b6d4', '#ec4899', '#84cc16', '#e11d48', '#facc15', '#14b8a6'];      // = GK_AUTO в app/kits.py (сверяет tools/sim/profile_3d_check.py)
const MOVES_URL = new URL('../penalty3d/models/moves.json', import.meta.url).href;      // те же записи, что у сцены пенальти
const MOVES_FIELD = [['⚽ Удар', 'kick_penalty'], ['🪶 Парашют', 'kick_chip']], MOVES_GK = [['🧤 Ловля', 'gk_catch_high'], ['🤸 Прыжок', 'gk_dive_left']];
const VIEWS = [['face', 'Лицо'], ['full', 'Во весь рост'], ['back', 'Спина']];
const REDUCED = !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
const IDLE_MS = 6000, BUF_MAX = 4;
const V = (x, y, z) => new THREE.Vector3(x, y, z);

const CSS = `.p3{position:absolute;inset:0;overflow:hidden;touch-action:none;user-select:none;-webkit-user-select:none}
.p3 canvas{position:absolute;inset:0;width:100%;height:100%;display:block;outline:0}
.p3 .p3load{position:absolute;left:14px;right:14px;bottom:52px;text-align:center;color:#fff;font-size:12px;text-shadow:0 1px 2px rgba(0,0,0,.5);pointer-events:none}
.p3 .p3bar{height:4px;border-radius:2px;background:rgba(255,255,255,.28);overflow:hidden;margin-top:6px}.p3 .p3bar i{display:block;height:100%;width:0;background:#fff;transition:width .15s}
.p3 .p3row{position:absolute;left:0;right:0;display:flex;justify-content:center;gap:6px;padding:0 8px;pointer-events:none}
.p3 .p3views{bottom:8px}.p3 .p3moves{bottom:44px}
.p3 .p3row button{pointer-events:auto;border:1px solid rgba(255,255,255,.35);border-radius:999px;background:rgba(0,0,0,.34);color:#fff;font:600 12px/1 inherit;padding:8px 11px;cursor:pointer;-webkit-backdrop-filter:blur(6px);backdrop-filter:blur(6px)}
.p3 .p3row button.on{background:#fff;color:#111827;border-color:#fff}
.p3 .hidden{display:none}`;

let S = null;      // сцена: создаётся при первом mount, уничтожается destroy()

function build() {
  if (!document.getElementById('p3css')) { const st = document.createElement('style'); st.id = 'p3css'; st.textContent = CSS; document.head.appendChild(st); }
  const el = document.createElement('div'); el.className = 'p3';
  el.innerHTML = `<canvas aria-label="3D-фигура игрока"></canvas><div class="p3load hidden"><span>Загружаем 3D-игрока…</span><div class="p3bar"><i></i></div></div>` +
    `<div class="p3row p3moves"></div><div class="p3row p3views">` + VIEWS.map(([k, t]) => `<button type="button" data-p3view="${k}">${t}</button>`).join('') + `</div>`;
  const canvas = el.querySelector('canvas');
  const R = new THREE.WebGLRenderer({canvas, antialias: true, alpha: true, powerPreference: 'default'});
  R.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
  R.toneMapping = THREE.ACESFilmicToneMapping; R.outputColorSpace = THREE.SRGBColorSpace;
  const scene = new THREE.Scene();
  const pm = new THREE.PMREMGenerator(R); scene.environment = pm.fromScene(new RoomEnvironment(R), 0.04).texture; pm.dispose();
  scene.add(new THREE.HemisphereLight(0xdbe7ff, 0x3a3226, 0.9));
  const key = new THREE.DirectionalLight(0xfff2e0, 2.1); key.position.set(2.2, 4, 3); scene.add(key);
  const rim = new THREE.DirectionalLight(0x9ec5ff, 1.3); rim.position.set(-3, 2.5, -3); scene.add(rim);
  const fill = new THREE.DirectionalLight(0xffffff, 0.45); fill.position.set(0, 1.4, -4); scene.add(fill);
  {   // мягкая тень под ногами — одна картинка вместо карты теней (дешевле на телефоне)
    const cv = document.createElement('canvas'); cv.width = cv.height = 128; const g = cv.getContext('2d');
    const gr = g.createRadialGradient(64, 64, 4, 64, 64, 62); gr.addColorStop(0, 'rgba(0,0,0,.55)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
    const blob = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 1.1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({map: new THREE.CanvasTexture(cv), transparent: true, depthWrite: false}));
    blob.position.y = 0.002; scene.add(blob);
  }
  const cam = new THREE.PerspectiveCamera(30, 1, 0.05, 30);
  const controls = new OrbitControls(cam, canvas);
  Object.assign(controls, {enablePan: false, enableDamping: true, dampingFactor: 0.12, rotateSpeed: 0.9, zoomSpeed: 0.8,
    minDistance: 0.45, maxDistance: 5.2, minPolarAngle: Math.PI * 0.3, maxPolarAngle: Math.PI * 0.6});
  const kitCv = document.createElement('canvas'); kitCv.width = kitCv.height = 2048;
  const s = {el, canvas, R, scene, cam, controls, kitCv, kitTex: K3.kitTexture(THREE, kitCv, R), buf: new Map(), abort: null, seq: 0,
    cur: {key: null, obj: null, rig: null, h: 1.8, t: 0, move: null, gk: false}, view: 'full', tween: null, data: null, onFail: null,
    awakeUntil: 0, running: false, visible: !document.hidden, onScreen: true, lastT: 0, lastDraw: 0, frames: 0, dead: false, moves: null, loader: null, W: {}};
  s.math = {ql: new THREE.Quaternion(), qa: new THREE.Quaternion(), qb: new THREE.Quaternion(), I: new THREE.Quaternion(), br: new THREE.Quaternion(), sw: new THREE.Quaternion(),
    p: V(0, 0, 0), v1: V(0, 0, 0), v2: V(0, 0, 0), v3: V(0, 0, 0), AX: V(1, 0, 0), AY: V(0, 1, 0), AZ: V(0, 0, 1), PI: mkPose(), PC: mkPose(), PF: mkPose()};
  controls.addEventListener('start', () => { s.tween = null; wake(Infinity); markView(null); });
  controls.addEventListener('end', () => { s.awakeUntil = performance.now() + IDLE_MS; });
  controls.addEventListener('change', () => wake(300));
  el.addEventListener('click', e => {
    const v = e.target.closest('[data-p3view]'), m = e.target.closest('[data-p3move]');
    if (v) { e.stopPropagation(); setView(v.dataset.p3view); }
    else if (m) { e.stopPropagation(); if (s.cur.rig && s.moves) { s.cur.move = {name: m.dataset.p3move, t: 0}; renderMoves(); wake(Infinity); } }
  });
  canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); if (S === s) failed('видеокарта телефона остановила 3D'); });      // свою сцену destroy() гасит сам — это не сбой
  s.onVis = () => { s.visible = !document.hidden; if (s.visible) wake(IDLE_MS); };
  document.addEventListener('visibilitychange', s.onVis);
  s.io = new IntersectionObserver(es => { s.onScreen = es[es.length - 1].isIntersecting; if (s.onScreen) { resize(); wake(IDLE_MS); } }, {threshold: 0.05});
  s.io.observe(el);
  s.ro = new ResizeObserver(() => resize()); s.ro.observe(el);
  return s;
}

function failed(text) { const f = S && S.onFail; destroy(); if (f) f(text); }

async function loaderOf() {      // распаковщик meshopt — один раз
  if (S.loader) return S.loader;
  const l = new GLTFLoader(), m = await import('../3d/decoders/meshopt_decoder.module.js');
  await m.MeshoptDecoder.ready; l.setMeshoptDecoder(m.MeshoptDecoder);
  return S && (S.loader = l);
}
async function fetchGLB(model, onProg) {      // файл скачивается один раз (в памяти — до BUF_MAX последних)
  const s = S;
  if (s.buf.has(model)) { const b = s.buf.get(model); s.buf.delete(model); s.buf.set(model, b); return b; }
  if (s.abort) s.abort.abort();
  const ac = s.abort = new AbortController();
  const r = await fetch(MODELS_URL + encodeURIComponent(model + '_profile.glb'), {signal: ac.signal});
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const total = +r.headers.get('content-length') || 0, rd = r.body && r.body.getReader && !r.headers.get('content-encoding') ? r.body.getReader() : null;
  let buf;
  if (rd && total) {
    const out = new Uint8Array(total); let got = 0;
    for (;;) { const {done, value} = await rd.read(); if (done) break; if (got + value.length > total) throw new Error('размер файла не совпал'); out.set(value, got); got += value.length; onProg(got, total); }
    buf = out.buffer;
  } else buf = await r.arrayBuffer();
  if (s.abort === ac) s.abort = null;
  s.buf.set(model, buf); while (s.buf.size > BUF_MAX) s.buf.delete(s.buf.keys().next().value);
  return buf;
}
function disposeObj(root, keep) {
  const seen = new Set();
  root.traverse(o => {
    if (o.geometry) o.geometry.dispose();
    if (o.skeleton) o.skeleton.dispose();
    for (const m of o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : []) {
      if (o.userData.orig) for (const om of o.userData.orig) om.dispose();
      for (const k in m) { const v = m[k]; if (v && v.isTexture && v !== keep && !seen.has(v)) { seen.add(v); const d = v.source && v.source.data; v.dispose(); if (d && d.close) d.close(); } }
      m.dispose();
    }
  });
}

/* скелет и движения: записи сцены пенальти переносятся на скелет модели (52 кости с именами Mixamo) */
const boneKey = n => n.replace(/^mixamorig\d*[:_]?/i, '');
const REC2MX = {pelvis: 'Hips', spine_01: 'Spine', spine_02: 'Spine1', spine_03: 'Spine2', neck_01: 'Neck', Head: 'Head',
  clavicle_l: 'LeftShoulder', upperarm_l: 'LeftArm', lowerarm_l: 'LeftForeArm', hand_l: 'LeftHand',
  clavicle_r: 'RightShoulder', upperarm_r: 'RightArm', lowerarm_r: 'RightForeArm', hand_r: 'RightHand',
  thigh_l: 'LeftUpLeg', calf_l: 'LeftLeg', foot_l: 'LeftFoot', ball_l: 'LeftToeBase',
  thigh_r: 'RightUpLeg', calf_r: 'RightLeg', foot_r: 'RightFoot', ball_r: 'RightToeBase'};
const MX_NEXT = {Hips: 'Spine', Spine: 'Spine1', Spine1: 'Spine2', Spine2: 'Neck', Neck: 'Head',
  LeftShoulder: 'LeftArm', LeftArm: 'LeftForeArm', LeftForeArm: 'LeftHand', LeftHand: 'LeftHandMiddle1',
  RightShoulder: 'RightArm', RightArm: 'RightForeArm', RightForeArm: 'RightHand', RightHand: 'RightHandMiddle1',
  LeftUpLeg: 'LeftLeg', LeftLeg: 'LeftFoot', LeftFoot: 'LeftToeBase', RightUpLeg: 'RightLeg', RightLeg: 'RightFoot', RightFoot: 'RightToeBase'};
function buildRig(root) {
  root.updateMatrixWorld(true);
  const bones = {}, parent = {}, order = []; let top = null;
  root.traverse(o => { if (o.isBone && !(o.parent && o.parent.isBone) && !top) top = o; });
  if (!top) return null;
  (function walk(b, p) { const k = boneKey(b.name); bones[k] = b; parent[k] = p; order.push(k); for (const c of b.children) if (c.isBone) walk(c, k); })(top, null);
  const bindQ = {}, bindPos = {}, bindLocal = {}, rootInvQ = root.getWorldQuaternion(new THREE.Quaternion()).invert();
  for (const k of order) {
    bindQ[k] = rootInvQ.clone().multiply(bones[k].getWorldQuaternion(new THREE.Quaternion()));
    bindPos[k] = root.worldToLocal(bones[k].getWorldPosition(V(0, 0, 0)));
    bindLocal[k] = bones[k].quaternion.clone();
  }
  const tp = top.parent;
  return {bones, top: boneKey(top.name), order, parent, bindQ, bindPos, bindLocal,
    topQ: rootInvQ.clone().multiply(tp.getWorldQuaternion(new THREE.Quaternion())), topPos: root.worldToLocal(tp.getWorldPosition(V(0, 0, 0))),
    topScale: tp.getWorldScale(V(0, 0, 0)).x / root.getWorldScale(V(0, 0, 0)).x, q0: null,
    hipsRest: (bindPos.Hips || bindPos[boneKey(top.name)]).clone()};
}
async function loadMoves() {      // не загрузились — фигура просто стоит, кнопок движений нет
  const s = S, r = await fetch(MOVES_URL);
  if (!r.ok) throw new Error('moves.json: HTTP ' + r.status);
  const d = await r.json(); d.idx = {};
  d.bones.forEach((b, i) => { if (REC2MX[b]) d.idx[REC2MX[b]] = i; });
  for (const k in d.clips) { const c = d.clips[k]; c.q = Float32Array.from(c.q, v => v / 10000); c.h = Float32Array.from(c.h); c.dur = (c.n - 1) / c.fps; }
  if (S === s) { s.moves = d; renderMoves(); }
}
function rigQ0(rig) {
  if (rig.q0) return rig.q0;
  const q0 = {}, M = S.moves;
  for (const k in M.idx) {
    const to = V(...M.dir[M.idx[k]]).normalize(); let from = null;
    if (MX_NEXT[k] && rig.bindPos[MX_NEXT[k]]) from = rig.bindPos[MX_NEXT[k]].clone().sub(rig.bindPos[k]);
    else if (/ToeBase$/.test(k)) { from = rig.bindPos[k].clone().sub(rig.bindPos[k.replace('ToeBase', 'Foot')]); from.y = 0; }
    q0[k] = from && from.lengthSq() > 1e-8 ? new THREE.Quaternion().setFromUnitVectors(from.normalize(), to) : new THREE.Quaternion();
  }
  if (q0.Neck) q0.Head = q0.Neck;
  return (rig.q0 = q0);
}
function applyDeltas(rig, D, hips) {      // D[k] — поворот кости в пространстве персонажа от её покоя (нет — как в покое)
  const m = S.math, W = S.W;
  for (const k of rig.order) {
    const b = rig.bones[k], p = rig.parent[k], pw = p ? W[p] : rig.topQ, w = W[k] || (W[k] = new THREE.Quaternion()), d = D[k];
    if (d) { w.copy(d).multiply(rig.bindQ[k]); m.ql.copy(pw).invert().multiply(w); } else { m.ql.copy(rig.bindLocal[k]); w.copy(pw).multiply(m.ql); }
    b.quaternion.copy(m.ql);
  }
  if (hips && rig.bones[rig.top]) rig.bones[rig.top].position.copy(m.p.copy(hips).sub(rig.topPos).applyQuaternion(m.qa.copy(rig.topQ).invert()).divideScalar(rig.topScale));
}
function mkPose() { return {D: {}, pool: {}, hips: V(0, 0, 0)}; }
const DQ = (P, k) => (P.D[k] = P.pool[k] || (P.pool[k] = new THREE.Quaternion()));
const clearP = P => { for (const k in P.D) P.D[k] = null; };
function restDir(rig, k) { const c = rig.dirs || (rig.dirs = {}); return c[k] || (c[k] = rig.bindPos[MX_NEXT[k]].clone().sub(rig.bindPos[k]).normalize()); }
/* стойка: руки вдоль тела, лёгкое дыхание (грудь) и покачивание (вес с ноги на ногу), голова чуть «живая» */
function idlePose(rig, t, P) {
  const m = S.math;
  clearP(P);
  const calm = REDUCED ? 0 : 1, br = Math.sin(t * Math.PI * 2 / 4.2) * calm, sw = Math.sin(t * Math.PI * 2 / 7.5) * calm;
  m.br.setFromAxisAngle(m.AX, 0.018 * br);                   // вдох — грудь чуть назад
  m.sw.setFromAxisAngle(m.AZ, 0.012 * sw);                   // перенос веса
  DQ(P, 'Hips').copy(m.sw);
  for (const k of ['Spine', 'Spine1', 'Spine2', 'LeftShoulder', 'RightShoulder', 'Neck']) DQ(P, k).copy(m.br);
  DQ(P, 'Head').setFromAxisAngle(m.AY, 0.06 * Math.sin(t * 0.37) * calm).premultiply(m.br);
  for (const [sd, sg] of [['Left', 1], ['Right', -1]]) {
    if (!rig.bindPos[sd + 'Arm'] || !rig.bindPos[sd + 'ForeArm'] || !rig.bindPos[sd + 'Hand']) continue;
    const tg = m.v1.set(0.17 * sg, -1, 0.03).normalize().applyQuaternion(m.br);
    const arm = DQ(P, sd + 'Arm').setFromUnitVectors(restDir(rig, sd + 'Arm'), tg);
    const tf = m.v2.copy(tg).applyAxisAngle(m.AX, -0.28 - 0.02 * br);
    const cur = m.v3.copy(restDir(rig, sd + 'ForeArm')).applyQuaternion(arm);
    const fa = DQ(P, sd + 'ForeArm').setFromUnitVectors(cur, tf).multiply(arm);
    DQ(P, sd + 'Hand').copy(fa);
  }
  P.hips.copy(rig.hipsRest); P.hips.x += 0.008 * sw; P.hips.y += 0.002 * br;
}
function clipPose(rig, name, t, P) {      // запись на месте (без смещения таза по полю)
  const M = S.moves, m = S.math, c = M.clips[name], q0 = rigQ0(rig), nb = M.bones.length;
  const f = Math.max(0, Math.min(c.n - 1, t * c.fps)), f0 = Math.floor(f), f1 = Math.min(c.n - 1, f0 + 1), u = f - f0;
  clearP(P);
  for (const k in M.idx) {
    if (!rig.bindQ[k]) continue;
    const i = M.idx[k], a = (f0 * nb + i) * 4, b = (f1 * nb + i) * 4;
    const q = DQ(P, k).set(c.q[a], c.q[a + 1], c.q[a + 2], c.q[a + 3]);
    m.qb.set(c.q[b], c.q[b + 1], c.q[b + 2], c.q[b + 3]); q.slerp(m.qb, u); q.multiply(q0[k]);
  }
  const kk = rig.hipsRest.y / c.hipsY;
  P.hips.set(rig.hipsRest.x, (c.h[f0 * 3 + 1] + (c.h[f1 * 3 + 1] - c.h[f0 * 3 + 1]) * u) * kk, rig.hipsRest.z);
}
function blendPose(A, B, w, out) {
  const I = S.math.I;
  clearP(out);
  for (const k of new Set([...Object.keys(A.D), ...Object.keys(B.D)])) {
    const a = A.D[k], b = B.D[k]; if (!a && !b) continue;
    DQ(out, k).copy(a || I).slerp(b || I, w);
  }
  out.hips.copy(A.hips).lerp(B.hips, w);
}

function renderMoves() {
  if (!S) return;
  const box = S.el.querySelector('.p3moves'), ok = S.moves && S.cur.rig;
  box.innerHTML = !ok ? '' : (S.cur.gk ? MOVES_GK : MOVES_FIELD).filter(([, k]) => S.moves.clips[k])
    .map(([t, k]) => `<button type="button" data-p3move="${k}"${S.cur.move && S.cur.move.name === k ? ' class="on"' : ''}>${t}</button>`).join('');
}
function progress(got, total) {
  const mb = v => (v / 1048576).toFixed(1).replace('.', ',');
  S.el.querySelector('.p3bar i').style.width = Math.round(100 * got / total) + '%';
  S.el.querySelector('.p3load span').textContent = `Загружаем 3D-игрока… ${mb(got)} из ${mb(total)} МБ`;
}
async function load() {
  const s = S, d = s.data, seq = ++s.seq, ld = s.el.querySelector('.p3load');
  const slow = setTimeout(() => { if (S === s && seq === s.seq) ld.classList.remove('hidden'); }, 120);      // из памяти — без мигания полосы
  s.el.querySelector('.p3bar i').style.width = '0'; s.el.querySelector('.p3load span').textContent = 'Загружаем 3D-игрока…';
  try {
    const [buf, loader] = await Promise.all([fetchGLB(d.model, (g, t) => { if (S === s && seq === s.seq) progress(g, t); }), loaderOf()]);
    if (S !== s || seq !== s.seq) return;
    const gl = await loader.parseAsync(buf, MODELS_URL);
    if (S !== s || seq !== s.seq) { disposeObj(gl.scene, s.kitTex); return; }
    const obj = gl.scene, crest = d.crest ? await K3.crestImage(d.crest) : null;
    if (S !== s || seq !== s.seq) { disposeObj(obj, s.kitTex); return; }
    // вратарь — как в игре: своя вратарская форма или яркий цвет
    K3.drawKit(s.kitCv, d.gk ? K3.keeperKit(d.kit, d.kit, GK_AUTO) : d.kit, {number: d.number, name: d.name, crest});
    s.kitTex.needsUpdate = true;
    obj.traverse(o => { if (o.isMesh) { o.userData.orig = Array.isArray(o.material) ? o.material.slice() : [o.material]; o.frustumCulled = false;
      for (const m of o.userData.orig) m.envMapIntensity = 0.45; } });
    K3.applyKit(obj, s.kitTex);
    obj.traverse(o => { if (o.isMesh) { const now = Array.isArray(o.material) ? o.material : [o.material]; o.userData.orig = o.userData.orig.filter(m => !now.includes(m)); } });
    const rig = buildRig(obj);      // заодно обновляет матрицы костей — без этого рамка модели со скелетом неверна
    const box = new THREE.Box3().setFromObject(obj, true); obj.position.y = -box.min.y;
    const first = !s.cur.obj;
    if (s.cur.obj) { s.scene.remove(s.cur.obj); disposeObj(s.cur.obj, s.kitTex); }      // прежний игрок — убрать с видеокарты
    Object.assign(s.cur, {obj, rig, h: box.max.y - box.min.y, key: d.key, move: null, gk: !!d.gk, t: 0});
    s.scene.add(obj);
    clearTimeout(slow); ld.classList.add('hidden');
    resize(); setView(s.view, first); renderMoves(); wake(IDLE_MS);
  } catch (e) {
    clearTimeout(slow);
    if (e.name === 'AbortError' || S !== s || seq !== s.seq) return;
    failed('3D-игрок не загрузился (' + (e.message || e) + ')');
  }
}

/* камера: «Лицо» / «Во весь рост» / «Спина» — плавный перелёт */
function viewPose(v, h) {
  if (v === 'face') return {t: V(0, h * 0.915, 0), p: V(Math.sin(0.28) * 0.82, h * 0.93, Math.cos(0.28) * 0.82)};
  if (v === 'back') return {t: V(0, h * 0.7, 0), p: V(Math.sin(-0.2) * 1.75, h * 0.78, -Math.cos(-0.2) * 1.75)};
  const d = h * 3.05; return {t: V(0, h * 0.4, 0), p: V(Math.sin(0.35) * d, h * 0.47, Math.cos(0.35) * d)};      // фигура выше середины: внизу кнопки
}
function markView(v) { if (S) S.el.querySelectorAll('[data-p3view]').forEach(b => b.classList.toggle('on', b.dataset.p3view === v)); }
function setView(v, instant) {
  const s = S; s.view = v; markView(v);
  const to = viewPose(v, s.cur.h);
  if (instant || REDUCED) { s.tween = null; s.controls.target.copy(to.t); s.cam.position.copy(to.p); s.controls.update(); wake(IDLE_MS); return; }
  s.tween = {t0: performance.now(), dur: 650, fromT: s.controls.target.clone(), fromP: s.cam.position.clone(), to}; wake(Infinity);
}

/* цикл: рисуем, только когда нужно */
function wake(ms) {
  const s = S; if (!s) return;
  s.awakeUntil = Math.max(s.awakeUntil, ms === Infinity ? Infinity : performance.now() + ms);
  if (!s.running && s.visible && s.onScreen && s.el.isConnected) { s.running = true; s.lastT = performance.now(); requestAnimationFrame(frame); }
}
function resize() {
  const s = S; if (!s) return;
  const w = s.el.clientWidth, h = s.el.clientHeight; if (!w || !h) return;
  if (s.w === w && s.h === h) return;
  s.w = w; s.h = h; s.R.setSize(w, h, false); s.cam.aspect = w / h; s.cam.updateProjectionMatrix(); wake(200);
}
const ease = x => x < .5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2;
function frame(now) {
  const s = S; if (!s) return;
  if (!s.visible || !s.onScreen || !s.el.isConnected) { s.running = false; return; }
  const dt = Math.min(0.1, (now - s.lastT) / 1000); s.lastT = now;
  const busy = s.tween || s.cur.move || s.awakeUntil === Infinity;
  if (!busy && now - s.lastDraw < 31) { requestAnimationFrame(frame); return; }      // одно «дыхание» без касаний — 30 кадров в секунду хватает
  s.lastDraw = now;
  if (s.tween) {
    const u = Math.min(1, (now - s.tween.t0) / s.tween.dur), e = ease(u);
    s.controls.target.lerpVectors(s.tween.fromT, s.tween.to.t, e); s.cam.position.lerpVectors(s.tween.fromP, s.tween.to.p, e);
    if (u >= 1) { s.tween = null; s.awakeUntil = now + IDLE_MS; }
  }
  s.controls.update();
  const c = s.cur, m = s.math;
  if (c.rig) {
    c.t += dt; idlePose(c.rig, c.t, m.PI);
    let P = m.PI;
    if (c.move && s.moves && s.moves.clips[c.move.name]) {
      const cl = s.moves.clips[c.move.name], mv = c.move; mv.t += dt;
      const T = cl.dur, w = Math.min(1, mv.t / 0.2, Math.max(0, (T + 0.35 - mv.t) / 0.35));
      clipPose(c.rig, mv.name, Math.min(mv.t, T), m.PC); blendPose(m.PI, m.PC, w, m.PF); P = m.PF;
      if (mv.t > T + 0.35) { c.move = null; renderMoves(); s.awakeUntil = now + IDLE_MS; }
    }
    applyDeltas(c.rig, P.D, P.hips);
  }
  s.R.render(s.scene, s.cam); s.frames++;
  if (now < s.awakeUntil || s.tween || c.move) requestAnimationFrame(frame); else s.running = false;
}

/* ---------------- что вызывает страница ---------------- */
/* Показать игрока в host (пустой блок нужного размера). data: {key — что показываем (сменился — перерисовать), model — номер
   модели, kit — комплект формы игры, number, name, crest, gk}. onFail(текст) — 3D не получилось, сцена уже убрана. */
export function mount(host, data, onFail) {
  try {
    if (!S) { S = build(); loadMoves().catch(() => {}); }
    S.onFail = onFail || null;
    if (S.el.parentNode !== host) host.appendChild(S.el);
    for (const c of [...host.children]) if (c !== S.el) c.remove();      // надпись «Загружаем 3D…» страницы
    resize();
    const same = S.data && S.data.key === data.key && JSON.stringify([S.data.kit, S.data.number, S.data.name, S.data.crest, S.data.model]) === JSON.stringify([data.kit, data.number, data.name, data.crest, data.model]);
    S.data = data;
    if (!same) { if (S.cur.key !== data.key) S.view = 'full'; load(); } else wake(IDLE_MS);
  } catch (e) { const f = onFail; destroy(); if (f) f('этот телефон не показывает 3D'); }
}
/* Убрать сцену совсем и освободить видеокарту (карточка закрыта, 3D выключили). */
export function destroy() {
  const s = S; if (!s) return;
  S = null; s.dead = true; s.seq++;
  try {
    if (s.abort) s.abort.abort();
    document.removeEventListener('visibilitychange', s.onVis); s.io.disconnect(); s.ro.disconnect();
    if (s.cur.obj) { s.scene.remove(s.cur.obj); disposeObj(s.cur.obj, s.kitTex); }
    s.scene.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) { if (o.material.map) o.material.map.dispose(); o.material.dispose(); } });
    if (s.scene.environment) s.scene.environment.dispose();
    s.kitTex.dispose(); s.controls.dispose(); s.R.dispose(); s.R.forceContextLoss();
  } catch (e) { /* уже нечего освобождать */ }
  s.el.remove();
}
export function redraw() { if (S) { S.controls.update(); S.R.render(S.scene, S.cam); } }      // для проверки: кадр прямо сейчас (холст WebGL читается только сразу после рисования)
export function state() {      // для проверки (tools/sim/profile_3d_check.py)
  return S ? {key: S.cur.key, loaded: !!S.cur.obj, frames: S.frames, running: S.running, view: S.view, h: +S.cur.h.toFixed(3), moves: !!S.moves,
    tri: S.R.info.render.triangles, geo: S.R.info.memory.geometries, tex: S.R.info.memory.textures, files: S.buf.size} : null;
}
