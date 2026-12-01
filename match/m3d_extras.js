/* Шаг 6г: то, что 2D-сцена игры рисует вокруг игры, — теперь и в 3D. Всё читается из того же состояния сцены (логика не меняется):
   боковые судьи ARS (бег вдоль бровки, флажок; поднятый — ar.flag), врачи medic.crew (бегут, на коленях у лежащего, носилки
   при тяжёлой травме — medic.cam), стюарды STEWARDS (лицом к трибунам), фотографы SNAPPERS за воротами (на колене, вспышки —
   flashes), файеры и дымовые шашки flares (места на трибунах — по доле круга frac, как вспышки), линия офсайда offLine,
   табло замены subBoard у тоннеля, монитор VAR (ref.monitor, MONITOR). Люди — наши модели шага 3 в другой форме/жилете. */
export function build(C, H) {
  const {THREE, X3, Z3, K, clamp, lerp, scene} = C, {makeFig, figs, A, K3} = H;
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const STAFF = new Map(), on = {ar: 0, med: 0, stew: 0, snap: 0, flare: 0, off: 0, sub: 0, var: 0, fan: 0};
  const OUT = {list: [], on};
  const glowTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d');
    const r = g.createRadialGradient(32, 32, 0, 32, 32, 32); r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(.3, 'rgba(255,240,220,.6)'); r.addColorStop(1, 'rgba(255,220,200,0)');
    g.fillStyle = r; g.fillRect(0, 0, 64, 64); const t = new THREE.CanvasTexture(c); return t; })();
  /* шаг 6д: одежда персонала — не футбольная форма: длинные рукава и брюки (дорисовываются на развёртке поверх формы),
     сигнальный жилет стюарда с надписью, красная куртка врача с крестом, жилет «PHOTO» у фотографов */
  const KITS = {ar: {s: '#facc15', sh: '#111827', so: '#111827', co: '#111827'},
    med: {s: '#dc2626', sh: '#1e293b', so: '#1e293b', co: '#f8fafc', p: 'sleeves', c2: '#f8fafc', long: '#dc2626', pants: '#1e293b', num: '+', name: 'МЕДИК'},
    stew: {s: '#bef264', sh: '#1f2937', so: '#1f2937', co: '#cbd5e1', p: 'hoops', c2: '#d4d4d8', long: '#1f2937', pants: '#111827', name: 'СТЮАРД'},
    fanR: {s: '#ef4444', sh: '#1e3a8a', so: '#1e3a8a'},
    snap: {s: '#fde047', sh: '#334155', so: '#334155', co: '#0f172a', long: '#334155', pants: '#1e293b', name: 'PHOTO', num: 'P'}};
  const LY = K3.KIT_LAYOUT;
  function paintStaff(cv, kind) {
    const k = KITS[kind]; K3.drawKit(cv, k, {number: k.num ?? null, name: k.name || null});
    const g = cv.getContext('2d'), W = cv.width;
    const fill = (name, col, v0, v1) => { const [x0, y0, x1, y1] = LY[name]; g.fillStyle = col; g.fillRect(x0 * W, (y0 + (y1 - y0) * v0) * W, (x1 - x0) * W, (y1 - y0) * (v1 - v0) * W); };
    if (k.long) { fill('armL', k.long, 0, .9); fill('armR', k.long, 0, .9); }
    if (k.pants) { fill('legL', k.pants, 0, .98); fill('legR', k.pants, 0, .98); }
  }
  function staff(k, kind, modelIdx) {
    let f = STAFF.get(k);
    if (!f) {
      f = makeFig({refFig: true, t: 2, s: 60 + modelIdx, n: 0, bench: true, model: modelIdx});
      if (!f) return null;
      f.key = k; f.staff = kind; STAFF.set(k, f); figs.set(k, f);
      paintStaff(f.cvk, kind); f.tex.needsUpdate = true; f.kitKey = 'staff';
      if (kind === 'stew' || kind === 'snap') f.obj.traverse(o => { if (o.isMesh) o.castShadow = false; });
      f.root.updateMatrixWorld(true);                            // масштаб костей (модель в сантиметрах) — для предметов в руке
      if (kind === 'ar') {                                       // флажок в правой руке
        const h = f.bones.RightHand; if (h) { const g = new THREE.Group();
          const pole = new THREE.Mesh(new THREE.CylinderGeometry(.012, .012, .62, 6), new THREE.MeshLambertMaterial({color: 0x111827})); pole.position.y = -.16;
          const cv = document.createElement('canvas'); cv.width = 16; cv.height = 16; const x = cv.getContext('2d');
          for (let i = 0; i < 4; i++) { x.fillStyle = (i + (i >> 1)) % 2 ? '#facc15' : '#dc2626'; x.fillRect((i % 2) * 8, (i >> 1) * 8, 8, 8); }
          const tx = new THREE.CanvasTexture(cv); tx.magFilter = THREE.NearestFilter; tx.colorSpace = THREE.SRGBColorSpace;
          const cl = new THREE.Mesh(new THREE.PlaneGeometry(.42, .32), new THREE.MeshBasicMaterial({map: tx, side: THREE.DoubleSide, toneMapped: false}));
          cl.position.set(.21, -.38, 0); g.add(pole, cl); g.scale.setScalar(1 / (h.getWorldScale(V(0, 0, 0)).x || 1)); h.add(g); f.flag = g; } }
      if (kind === 'snap') {                                     // фотоаппарат у лица
        const h = f.bones.Head; if (h) { const cam = new THREE.Mesh(new THREE.BoxGeometry(.14, .1, .12), new THREE.MeshLambertMaterial({color: 0x0b0f19}));
          cam.position.set(0, .05, .14); cam.scale.setScalar(1 / (h.getWorldScale(V(0, 0, 0)).x || 1)); h.add(cam); } }
    }
    f.used = true; return f;
  }
  // поставить фигуру: позиция (ед. поля), курс (рад поля), поза; скорость — по сдвигу
  function place(f, x2, y2, ang, pz, now, dt, every) {
    const x = X3(x2), z = Z3(y2), vx = f.px !== undefined ? (x - f.px) / Math.max(dt, .001) : 0, vz = f.pz !== undefined ? (z - f.pz) / Math.max(dt, .001) : 0;
    f.px = x; f.pz = z; f.x = x; f.z = z; f.yaw = A.yawOf(ang);
    f.cnt = (f.cnt || 0) + 1;
    if ((!every || (every < 99 ? f.cnt % every === 0 : f.cnt < 3)) || pz !== f.lpz) A.animate(C, f, {t: 2, s: 70, n: 0, vx: vx / 60 / K, vy: vz / 60 / K}, {down: false, active: false, v: 0, pz}, now, dt * (every || 1));
    f.lpz = pz;
    f.root.position.set(x, 0, z); f.root.rotation.y = f.yaw + (f.an.yawAdd || 0); f.root.visible = true;
  }

  const _qa = new THREE.Quaternion(), _qb = new THREE.Quaternion(), _qc = new THREE.Quaternion(), _up = V(-.12, 1, .08).normalize();
  function flagUp(f, up, dt) {
    f.upW = lerp(f.upW || 0, up ? 1 : 0, Math.min(1, dt * 7));
    if (f.flag) { f.flag.rotation.z = lerp(0, Math.PI, f.upW); f.flag.position.y = lerp(0, .02, f.upW); }   // флажок — по ходу руки вверх
    if (f.upW < .01) return;
    const R = f.rig, B = f.bones, arm = B.RightArm, fore = B.RightForeArm, hand = B.RightHand; if (!arm || !fore) return;
    f.root.updateMatrixWorld(true);
    const rest = R.bindPos.RightForeArm.clone().sub(R.bindPos.RightArm).normalize();
    _qa.setFromUnitVectors(rest, _up);                                         // в осях фигуры: кость руки — вверх
    const want = f.root.getWorldQuaternion(_qb).multiply(_qa).multiply(R.bindQ.RightArm);
    const local = arm.parent.getWorldQuaternion(_qc).invert().multiply(want);
    arm.quaternion.slerp(local, f.upW); fore.quaternion.slerp(R.bindLocal.RightForeArm, f.upW); if (hand) hand.quaternion.slerp(R.bindLocal.RightHand, f.upW);
  }
  /* ---------------- предметы ---------------- */
  const bags = [], crossTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 32; const x = c.getContext('2d'); x.fillStyle = '#f8fafc'; x.fillRect(0, 0, 32, 32); x.fillStyle = '#dc2626'; x.fillRect(12, 4, 8, 24); x.fillRect(4, 12, 24, 8); return new THREE.CanvasTexture(c); })();
  // носилки с красным крестом
  const stretcher = new THREE.Group();
  { const bed = new THREE.Mesh(new THREE.BoxGeometry(.62, .06, 1.95), new THREE.MeshLambertMaterial({color: 0xe2e8f0})); bed.position.y = .32;
    const cv = document.createElement('canvas'); cv.width = cv.height = 32; const x = cv.getContext('2d'); x.fillStyle = '#e2e8f0'; x.fillRect(0, 0, 32, 32); x.fillStyle = '#dc2626'; x.fillRect(12, 4, 8, 24); x.fillRect(4, 12, 24, 8);
    const cross = new THREE.Mesh(new THREE.PlaneGeometry(.3, .3), new THREE.MeshBasicMaterial({map: new THREE.CanvasTexture(cv)})); cross.rotation.x = -Math.PI / 2; cross.position.set(0, .36, .7);
    for (const sx of [-1, 1]) { const rail = new THREE.Mesh(new THREE.CylinderGeometry(.02, .02, 2.3, 6), new THREE.MeshLambertMaterial({color: 0x64748b})); rail.rotation.x = Math.PI / 2; rail.position.set(sx * .33, .34, 0); stretcher.add(rail); }
    stretcher.add(bed, cross); stretcher.visible = false; scene.add(stretcher); }
  // шаг 6л: файер на газоне — красная палочка с белым концом
  const stick = new THREE.Mesh(new THREE.CylinderGeometry(.025, .025, .3, 6).rotateZ(Math.PI / 2), new THREE.MeshLambertMaterial({color: 0x991b1b}));
  stick.visible = false; scene.add(stick);
  // линия офсайда (пунктир) и точка, где стоял пойманный
  const dashTex = (() => { const c = document.createElement('canvas'); c.width = 64; c.height = 4; const g = c.getContext('2d'); g.fillStyle = '#facc15'; g.fillRect(0, 0, 38, 4); const t = new THREE.CanvasTexture(c); t.wrapS = THREE.RepeatWrapping; return t; })();
  const offM = new THREE.Mesh(new THREE.PlaneGeometry(1, .12), new THREE.MeshBasicMaterial({map: dashTex, transparent: true, depthWrite: false, toneMapped: false}));
  offM.rotation.x = -Math.PI / 2; offM.position.y = .025; offM.renderOrder = 3; offM.visible = false; scene.add(offM);
  const offDot = new THREE.Mesh(new THREE.CircleGeometry(.2, 16).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({color: 0xef4444, transparent: true, depthWrite: false, toneMapped: false}));
  offDot.position.y = .03; offDot.visible = false; scene.add(offDot);
  // табло замены на стойке у тоннеля
  const subCv = document.createElement('canvas'); subCv.width = 256; subCv.height = 224; const subTex = new THREE.CanvasTexture(subCv); subTex.colorSpace = THREE.SRGBColorSpace;
  const subB = new THREE.Group();
  { const scr = new THREE.Mesh(new THREE.PlaneGeometry(1.0, .88), new THREE.MeshBasicMaterial({map: subTex, toneMapped: false, transparent: true, side: THREE.DoubleSide})); scr.position.y = 2.0;
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(.03, .03, 1.6, 6), new THREE.MeshLambertMaterial({color: 0x64748b})); pole.position.y = .8;
    subB.add(scr, pole); subB.rotation.y = Math.PI / 2; subB.visible = false; scene.add(subB); subB.scr = scr; }
  let subKey = '';
  // монитор VAR на стойке
  const varCv = document.createElement('canvas'); varCv.width = 128; varCv.height = 96; const varTex = new THREE.CanvasTexture(varCv); varTex.colorSpace = THREE.SRGBColorSpace;
  const varM = new THREE.Group();
  { const fr = new THREE.Mesh(new THREE.BoxGeometry(.75, .55, .08), new THREE.MeshLambertMaterial({color: 0x0b1220})); fr.position.y = 1.55;
    const scr = new THREE.Mesh(new THREE.PlaneGeometry(.66, .46), new THREE.MeshBasicMaterial({map: varTex, toneMapped: false})); scr.position.set(0, 1.55, .045);
    const roof = new THREE.Mesh(new THREE.BoxGeometry(.85, .05, .3), new THREE.MeshLambertMaterial({color: 0x1e293b})); roof.position.set(0, 1.86, .08);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(.035, .035, 1.3, 6), new THREE.MeshLambertMaterial({color: 0x334155})); pole.position.y = .65;
    varM.add(fr, scr, roof, pole); varM.rotation.y = -Math.PI / 2; varM.visible = false; scene.add(varM); }
  // огни: файеры, шашки, вспышки фотографов — спрайты
  const pool = [];
  function spr(i, col, x, y, z, s, a) {
    let m = pool[i];
    if (!m) { m = new THREE.Sprite(new THREE.SpriteMaterial({map: glowTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, fog: false})); m.renderOrder = 8; scene.add(m); pool[i] = m; }
    m.material.color.set(col); m.material.opacity = a; m.position.set(x, y, z); m.scale.setScalar(s); m.visible = true; return m;
  }
  const smokeMat = new THREE.SpriteMaterial({map: glowTex, transparent: true, depthWrite: false, toneMapped: false});
  const smokes = [];
  function smoke(i, col, x, y, z, s, a) {
    let m = smokes[i]; if (!m) { m = new THREE.Sprite(smokeMat.clone()); m.renderOrder = 7; scene.add(m); smokes[i] = m; }
    m.material.color.set(col); m.material.opacity = a; m.position.set(x, y, z); m.scale.setScalar(s); m.visible = true;
  }
  /* шаг 6л: файер. Почему был «зеленовато-белым»: (1) по данным сцены игры четверть файеров зелёные, часть жёлтые (lightFlares: 25 %
     #22c55e, ~15 % #facc15, остальные #ef4444) — это не ошибка цвета; (2) красный рисовался четырьмя аддитивными спрайтами поверх
     светлой толпы: красный канал упирался в 1, а белое ядро (×до 3 на общем плане) и тёплый #ffd7a0 добавляли зелёный и синий —
     пятно уходило в бело-розовое, рядом с зелёными — в зеленовато-белое. Теперь: тело пламени — обычное (не аддитивное) смешивание
     цветом файера (оттенок не выгорает), ядро — маленькое, не растёт с расстоянием сильнее ×1,6; всё аддитивное (ореол, отсвет на
     трибуне, газоне, щитах) — чистым тоном (насыщенность 1), он не может дать белый. Искры — одни точки на все файеры (1 вызов),
     дым у пламени подсвечен цветом файера. Настоящих источников света нет (на телефоне дорого): отсвет — плоское пятно по уклону
     трибуны над головами (толпа и кресла под ним краснеют), на газоне — круг. */
  const pureCache = new Map(), _sc = new THREE.Color();
  const pureCol = hex => { let c = pureCache.get(hex); if (!c) { c = new THREE.Color(hex); const h = {}; c.getHSL(h); c.setHSL(h.h, 1, .5); pureCache.set(hex, c); } return c; };
  const brightCol = hex => { const k = 'b' + hex; let c = pureCache.get(k); if (!c) { c = new THREE.Color(hex); const h = {}; c.getHSL(h); c.setHSL(h.h, 1, .56); pureCache.set(k, c); } return c; };
  const coreCol = hex => { const k = 'c' + hex; let c = pureCache.get(k); if (!c) { c = new THREE.Color(1, 1, 1).lerp(pureCol(hex), .28); pureCache.set(k, c); } return c; };   // раскалённое ядро — почти белое с оттенком файера
  const lightQ = () => { try { return typeof lightNow === 'function' ? lightNow() : 'night'; } catch (e) { return 'night'; } };
  const flameTex = (() => { const c = document.createElement('canvas'); c.width = 64; c.height = 128; const g = c.getContext('2d');
    g.save(); g.translate(32, 92); g.scale(1, 2.4); const r = g.createRadialGradient(0, 0, 0, 0, 0, 30);
    r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(.45, 'rgba(255,255,255,.85)'); r.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = r; g.beginPath(); g.arc(0, 0, 30, 0, 7); g.fill(); g.restore();
    const t = new THREE.CanvasTexture(c); return t; })();
  const FP = OUT.fp = {core: [], body: [], halo: [], deck: [], pool: []};   // OUT.fp — для проверки (сколько спрайтов видно)
  function fsp(kind, i) {                                        // спрайты пламени по видам (у каждого вида своё смешивание)
    let m = FP[kind][i]; if (m) { m.visible = true; return m; }
    const add = kind !== 'body';
    m = new THREE.Sprite(new THREE.SpriteMaterial({map: kind === 'body' ? flameTex : glowTex, transparent: true, depthWrite: false, toneMapped: false, fog: false,
      blending: add ? THREE.AdditiveBlending : THREE.NormalBlending}));
    m.renderOrder = kind === 'halo' ? 8 : kind === 'core' ? 10 : 9; scene.add(m); FP[kind][i] = m; return m;
  }
  const deckGeo = new THREE.PlaneGeometry(1, 1), poolGeo = new THREE.CircleGeometry(.5, 24).rotateX(-Math.PI / 2);
  const _m4 = new THREE.Matrix4(), _t = V(0, 0, 0), _u = V(0, 0, 0), _n = V(0, 0, 0);
  function deck(kind, i) {                                       // отсвет: пятно по уклону трибуны (deck) или на газоне (pool), аддитивно чистым тоном
    let m = FP[kind][i]; if (m) { m.visible = true; return m; }
    m = new THREE.Mesh(kind === 'deck' ? deckGeo : poolGeo, new THREE.MeshBasicMaterial({map: glowTex, transparent: true, depthWrite: false, toneMapped: false, fog: false, blending: THREE.AdditiveBlending}));
    m.renderOrder = 6; m.frustumCulled = true; scene.add(m); FP[kind][i] = m; return m;
  }
  // искры: одна система точек на все файеры (позиции считаются здесь, 1 вызов отрисовки)
  let sSeed = 7; const srnd = () => (sSeed = sSeed * 16807 % 2147483647) / 2147483647;   // свой генератор: искры не сдвигают Math.random логики
  const SPK = {n: 160, p: [], acc: new WeakMap()};
  const spkG = new THREE.BufferGeometry(), spkPos = new Float32Array(SPK.n * 3);
  spkG.setAttribute('position', new THREE.BufferAttribute(spkPos, 3)); spkG.setDrawRange(0, 0);
  const spkM = new THREE.PointsMaterial({color: 0xff7a3d, map: glowTex, size: .14, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, fog: false});
  const sparks = new THREE.Points(spkG, spkM); sparks.frustumCulled = false; sparks.renderOrder = 9; sparks.visible = false; scene.add(sparks);
  function emit(src, x, y, z, rate, dt, spread) {               // rate — искр в секунду
    const a = (SPK.acc.get(src) || 0) + rate * dt; let k = Math.floor(a); SPK.acc.set(src, a - k);
    while (k-- > 0 && SPK.p.length < SPK.n) { const an = srnd() * 6.283, h = (.6 + srnd() * 1.6) * spread;
      SPK.p.push({x, y, z, vx: Math.cos(an) * h, vz: Math.sin(an) * h, vy: (1.6 + srnd() * 2.4) * spread, life: .35 + srnd() * .5, t: 0}); }
  }
  function stepSparks(dt, sz) {
    let j = 0;
    for (const s of SPK.p) { s.t += dt; if (s.t >= s.life) continue; s.vy -= 6.5 * dt; s.x += s.vx * dt; s.y += s.vy * dt; s.z += s.vz * dt; SPK.p[j++] = s; }
    SPK.p.length = j;
    for (let i = 0; i < j; i++) { const s = SPK.p[i]; spkPos[i * 3] = s.x; spkPos[i * 3 + 1] = s.y; spkPos[i * 3 + 2] = s.z; }
    spkG.setDrawRange(0, j); spkG.attributes.position.needsUpdate = j > 0; sparks.visible = j > 0; spkM.size = sz;
  }
  // трибуна в точке файера: касательная, «вверх по уклону», нормаль (к полю и вверх)
  const deckAt = new WeakMap();
  function deckBasis(fl) {
    let b = deckAt.get(fl); if (b) return b;
    const fr = typeof frac === 'function' ? frac(fl) : 0, T = C.stad.TIERS[0], q = C.stad.ring(T.d0 + 4 * T.depth, fr);
    _t.set(q.nz, 0, -q.nx).normalize(); _u.set(q.nx * T.depth, T.rise, q.nz * T.depth).normalize(); _n.crossVectors(_t, _u).normalize();
    if (_n.y < 0) { _n.negate(); _t.negate(); }
    b = {q: new THREE.Quaternion().setFromRotationMatrix(_m4.makeBasis(_t, _u, _n)), n: _n.clone(), u: _u.clone()}; deckAt.set(fl, b); return b;
  }
  // огонь: тело (цвет файера), ядро, ореол, искры; k — сила (0…1), s — масштаб на общем плане
  function fire(i, col, x, y, z, k, s, now, seed, dt, src) {
    const fk = .82 + .3 * Math.sin(now / 37 + seed * 9) * Math.sin(now / 53 + seed * 7), fs = Math.min(s, 2.2), night = lightQ() !== 'day';
    const b = fsp('body', i); b.material.color.copy(brightCol(col)); b.material.opacity = .95 * k; b.position.set(x, y + .45 * fs * fk, z); b.scale.set(.8 * fs * fk, 1.9 * fs * fk, 1);
    const c = fsp('core', i); c.material.color.copy(coreCol(col)); c.material.opacity = k; c.position.set(x, y, z); c.scale.setScalar(.75 * Math.min(s, 1.8) * fk);
    const h = fsp('halo', i); h.material.color.copy(pureCol(col)); h.material.opacity = (night ? .75 : .68) * k * fk; h.position.set(x, y + .2, z); h.scale.setScalar(3.4 * s);
    emit(src, x, y + .1, z, 34 * k, dt, 1);
  }
  /* шаг 6л: выбежавший болельщик — обычная одежда (не форма): голый торс, джинсы, кроссовки; шарф в цветах клуба над головой
     на бегу и на шее, когда поймали; бег с поднятыми руками (запись celebrate_arms_up поверх бега — поза 'plane'). */
  const scfCv = document.createElement('canvas'); scfCv.width = 128; scfCv.height = 16; const scfTex = new THREE.CanvasTexture(scfCv); scfTex.colorSpace = THREE.SRGBColorSpace;
  const scfMat = new THREE.MeshLambertMaterial({map: scfTex, side: THREE.DoubleSide, transparent: true, alphaTest: .3, emissive: 0x222222, emissiveMap: scfTex});
  const scfHeld = new THREE.Mesh(new THREE.PlaneGeometry(1, .2), scfMat), scfEnd = new THREE.Mesh(new THREE.PlaneGeometry(.17, .62), scfMat);
  const scfRing = new THREE.Mesh(new THREE.TorusGeometry(.105, .04, 6, 14).rotateX(Math.PI / 2), scfMat);
  for (const m of [scfHeld, scfEnd, scfRing]) { m.visible = false; m.castShadow = false; scene.add(m); }
  function fanLook(f, team) {
    const tm = S && S.teams[team] || {shirt: '#ef4444', shorts: '#f8fafc'}, a = tm.shirt, b = K3.dist(tm.shirt, tm.shorts || '#f8fafc') > 120 ? tm.shorts : (K3.dist(a, '#f8fafc') > 150 ? '#f8fafc' : '#111827');
    const g = f.cvk.getContext('2d'), Wc = f.cvk.width;
    g.clearRect(0, 0, Wc, Wc);                                   // прозрачно = кожа (торс и руки голые)
    const denim = (x0, y0, x1, y1) => { g.fillStyle = '#2f5185'; g.fillRect(x0 * Wc, y0 * Wc, (x1 - x0) * Wc, (y1 - y0) * Wc);
      g.fillStyle = 'rgba(160,190,230,.22)'; for (let i = 0; i < 6; i++) g.fillRect((x0 + (x1 - x0) * (i / 6 + .02)) * Wc, y0 * Wc, (x1 - x0) * Wc / 14, (y1 - y0) * Wc); };
    { const [x0, y0, x1, y1] = LY.torso, v = (.98 + .15) / 1.4; denim(x0, y0 + (y1 - y0) * v, x1, y1); g.fillStyle = '#3b2412'; g.fillRect(x0 * Wc, (y0 + (y1 - y0) * v) * Wc, (x1 - x0) * Wc, Wc * .008); }   // джинсы и ремень
    for (const nm of ['legL', 'legR']) { const [x0, y0, x1, y1] = LY[nm]; denim(x0, y0, x1, y0 + (y1 - y0) * .98); }
    const s = scfCv.getContext('2d'); s.clearRect(0, 0, 128, 16);
    for (let i = 0; i < 8; i++) { s.fillStyle = i % 2 ? b : a; s.fillRect(8 + i * 14, 0, 14, 16); }
    for (let i = 0; i < 8; i++) { s.fillStyle = a; s.fillRect(i, i % 2 ? 0 : 2, 1, 14); s.fillRect(127 - i, i % 2 ? 0 : 2, 1, 14); }   // бахрома
    scfTex.needsUpdate = true; f.tex.needsUpdate = true;
  }
  const _a = V(0, 0, 0), _b = V(0, 0, 0), _c = V(0, 0, 0), _x = V(0, 0, 0), _y = V(0, 0, 0), _z = V(0, 0, 0);
  function scarfOn(f, held, now) {
    const B = f.bones; if (!B.LeftHand || !B.RightHand || !B.Neck) return;
    f.root.updateMatrixWorld(true);
    const L = B.LeftHand.getWorldPosition(_a), R = B.RightHand.getWorldPosition(_b), N = B.Neck.getWorldPosition(_c), d = L.distanceTo(R);
    scfHeld.visible = scfEnd.visible = scfRing.visible = false;
    const yaw = f.root.rotation.y, fwd = _z.set(Math.sin(yaw), 0, Math.cos(yaw));
    if (held && d > .3 && Math.min(L.y, R.y) > N.y - .1) {       // растянут между поднятыми руками
      _x.subVectors(R, L).normalize(); _y.set(0, 1, 0).addScaledVector(_x, -_x.y).normalize(); _z.crossVectors(_x, _y);
      scfHeld.quaternion.setFromRotationMatrix(_m4.makeBasis(_x, _y, _z)); scfHeld.position.addVectors(L, R).multiplyScalar(.5); scfHeld.position.y -= .04;
      scfHeld.scale.set(d + .3, 1, 1); scfHeld.visible = true;
    } else if (held) {                                           // одной рукой — машет, конец по ветру назад
      const w = Math.sin(now / 90) * .35; _x.set(-fwd.x, -.5, -fwd.z).normalize(); _x.x += w * fwd.z; _x.z -= w * fwd.x; _x.normalize();
      _y.set(fwd.z, 0, -fwd.x); _z.crossVectors(_x, _y).normalize(); _y.crossVectors(_z, _x);
      scfHeld.quaternion.setFromRotationMatrix(_m4.makeBasis(_x, _y, _z)); scfHeld.position.copy(R).addScaledVector(_x, .5); scfHeld.scale.set(1.1, 1, 1); scfHeld.visible = true;
    } else {                                                     // на шее: кольцо и конец на груди
      scfRing.position.copy(N); scfRing.position.y -= .03; scfRing.visible = true;
      scfEnd.position.copy(N).addScaledVector(fwd, .13); scfEnd.position.y -= .3; scfEnd.rotation.set(0, yaw, 0); scfEnd.visible = true;
    }
  }
  const flareAt = new WeakMap();
  function standPos(p) {                                       // точка трибуны 2D → место в нижнем ярусе 3D (по доле круга)
    let v = flareAt.get(p); if (v) return v;
    const fr = typeof frac === 'function' ? frac(p) : 0, h = Math.abs(Math.round(p.x * 7 + p.y * 13)) % 9;
    const T = C.stad.TIERS[0], q = C.stad.ring(T.d0 + (h + .5) * T.depth, fr);
    v = V(q.x, T.y0 + h * T.rise + .9, q.z); flareAt.set(p, v); return v;
  }
  C.standPos = standPos;

  /* ---------------- запекание позы скелетной модели в обычную сетку и инстансы (стюарды, фотографы) ---------------- */
  const BAKED = {done: false, pySt: null};
  function bakeFig(kind, clip, frac, model) {
    const f = makeFig({refFig: true, t: 2, s: 99, n: 0, bench: true, model: model ?? (kind === 'stew' ? 4 : 7)});
    if (!f) return null;
    paintStaff(f.cvk, kind); f.tex.needsUpdate = true;
    f.root.position.set(0, 0, 0); f.root.rotation.set(0, 0, 0);
    if (clip) C.posePreset({rig: f.rig, bones: f.bones}, clip, frac);
    f.root.updateMatrixWorld(true);
    const out = [], v = V(0, 0, 0), head = f.bones.Head ? f.bones.Head.getWorldPosition(V(0, 0, 0)) : V(0, 1.6, 0);
    f.obj.traverse(o => {
      if (!o.isSkinnedMesh) return;
      const g0 = o.geometry, pos = g0.attributes.position, n = pos.count, arr = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) { v.fromBufferAttribute(pos, i); o.applyBoneTransform(i, v); v.applyMatrix4(o.matrixWorld); arr[i * 3] = v.x; arr[i * 3 + 1] = v.y; arr[i * 3 + 2] = v.z; }
      const g = new THREE.BufferGeometry();
      for (const [nm, at] of Object.entries(g0.attributes)) if (!/^(position|normal|skinIndex|skinWeight|tangent)$/.test(nm)) g.setAttribute(nm, at);
      g.setAttribute('position', new THREE.BufferAttribute(arr, 3)); if (g0.index) g.setIndex(g0.index); g.computeVertexNormals();
      out.push({g, m: o.material});
    });
    scene.remove(f.root);
    return {parts: out, head};
  }
  function inst(b, n) { return b.parts.map(({g, m}) => { const im = new THREE.InstancedMesh(g, m, n); im.frustumCulled = false; im.castShadow = false; scene.add(im); return im; }); }
  const camMat = new THREE.MeshLambertMaterial({color: 0x1f2937}), lensMat = new THREE.MeshStandardMaterial({color: 0x0b0f19, metalness: .6, roughness: .25});
  const _d = new THREE.Object3D();
  function placeStewards(hideNearMon, hide) {
    const L = BAKED.stewL; let i = 0; BAKED.nearMon = 0;
    STEWARDS.forEach((s, k) => {
      if (hide && hide.includes(s)) { _d.position.set(0, -50, 0); _d.scale.setScalar(.001); _d.updateMatrix(); for (const im of L) im.setMatrixAt(i, _d.matrix); i++; return; }   // этот стюард бежит за болельщиком (отдельной фигурой)
      const ang = s.x < 30 ? Math.PI : s.x > FW() - 30 ? 0 : s.y < 30 ? -Math.PI / 2 : Math.PI / 2;
      const nearMon = typeof MONITOR !== 'undefined' && Math.hypot(s.x - MONITOR.x, s.y - MONITOR.y) < 40;   // монитор VAR стоит у этого стюарда — стюард отходит
      _d.position.set(X3(s.x), 0, Z3(s.y + (nearMon && hideNearMon ? 70 : 0))); _d.rotation.set(0, A.yawOf(ang), 0); _d.scale.setScalar(1); _d.updateMatrix();
      for (const im of L) im.setMatrixAt(i, _d.matrix); i++;
      if (nearMon) BAKED.nearMon++;
    });
    for (const im of L) { im.instanceMatrix.needsUpdate = true; im.computeBoundingSphere(); im.frustumCulled = true; }
  }
  function buildBaked() {
    BAKED.done = true;
    if (typeof STEWARDS !== 'undefined' && STEWARDS.length) {
      const b = bakeFig('stew', 'idle_breathing', .3);
      if (b) { const ims = inst(b, STEWARDS.length), grp = new THREE.Group(); for (const im of ims) { scene.remove(im); grp.add(im); } scene.add(grp);
        BAKED.stew = grp; BAKED.stewL = ims; BAKED.nStew = STEWARDS.length; placeStewards(false); }
    }
    if (typeof SNAPPERS !== 'undefined' && SNAPPERS.length) {
      // три позы: на колене, присел, стоит — с фотоаппаратом у лица (корпус, объектив)
      const poses = [['pray_knees', .55, 7], ['sad_defeat', .5, 2], ['idle_breathing', .3, 12]].map(([c, fr, md]) => bakeFig('snap', c, fr, md));   // шаг 6е: три разные модели — разные лица, кожа, волосы
      BAKED.snap = []; BAKED.nSnap = SNAPPERS.length;
      poses.forEach((b, pi) => {
        if (!b) return;
        for (const top of [true, false]) {                       // по воротам — отдельные инстансы, вне кадра не рисуются
        const mine = SNAPPERS.map((s, i) => [s, i]).filter(([s, i]) => i % 3 === pi && s.top === top); if (!mine.length) continue;
        const ims = inst(b, mine.length), body = new THREE.InstancedMesh(new THREE.BoxGeometry(.13, .09, .1), camMat, mine.length), lens = new THREE.InstancedMesh(new THREE.CylinderGeometry(.034, .04, .14, 10).rotateX(Math.PI / 2), lensMat, mine.length);
        mine.forEach(([s], j) => {
          const yaw = s.top ? 0 : Math.PI;            // лицом к полю
          _d.position.set(X3(s.x), 0, Z3(s.y)); _d.rotation.set(0, yaw, 0); _d.updateMatrix(); for (const im of ims) im.setMatrixAt(j, _d.matrix);
          // шаг 6е: камера у правого глаза (сбоку, лицо видно) или — у части стоящих — на груди
          const chest = pi === 2 && j % 2 === 1, rx = Math.cos(yaw), rz = -Math.sin(yaw), side = chest ? 0 : -.075;
          const fx = Math.sin(yaw), fz = Math.cos(yaw), hx = X3(s.x) + fx * (chest ? .16 : .15) + rx * side, hz = Z3(s.y) + fz * (chest ? .16 : .15) + rz * side, hy = b.head.y + (chest ? -.42 : .03);
          _d.position.set(hx, hy, hz); _d.updateMatrix(); body.setMatrixAt(j, _d.matrix);
          _d.position.set(hx + fx * .12, hy, hz + fz * .12); _d.updateMatrix(); lens.setMatrixAt(j, _d.matrix);
        });
        for (const m of [...ims, body, lens]) { m.instanceMatrix.needsUpdate = true; m.computeBoundingSphere(); m.frustumCulled = true; scene.add(m); BAKED.snap.push(m); }
        }
      });
    }
  }
  /* шаг 6о: стюарды и фотографы (запечённые фигуры, ~5 тыс. треугольников каждый, на экране — 10–20 точек) на ступени качества ≥ 1 —
     упрощённая сетка (C.lodGeo из m3d.js; те же вершины, ~30 % треугольников) */
  function bakedLod() {
    if (!C.lodGeo || !C.lodOn) return;
    const all = [...(BAKED.stewL || []), ...(BAKED.snap || [])], want = C.lodOn(), k = want + ':' + all.length;
    if (BAKED.lodK === k) return;
    let ok = true;
    for (const im of all) { const g0 = im.userData.g0 || (im.userData.g0 = im.geometry);
      if (!want) { im.geometry = g0; continue; }
      if (g0.attributes.position.count < 200) continue;              // корпус и объектив фотоаппарата — и так мелкие
      const g = C.lodGeo(g0); if (g) im.geometry = g; else ok = false; }
    if (ok || !want) BAKED.lodK = k;
  }
  OUT.update = (now, dt, tier) => {
    bakedLod();
    for (const k in on) on[k] = 0;
    const list = OUT.list = [];
    let si = 0, mi = 0;
    scfHeld.visible = scfEnd.visible = scfRing.visible = false;
    // боковые судьи
    if (typeof ARS !== 'undefined' && S && !(typeof halfOn === 'function' && halfOn())) ARS.forEach((ar, i) => {
      const f = staff('ar:' + i, 'ar', 3 + i); if (!f) return;
      const vy = ar.vy || 0, up = ar.flag && now < ar.flag.until;
      const ang = vy > 6 ? Math.PI / 2 : vy < -6 ? -Math.PI / 2 : (ar.side > 0 ? Math.PI : 0);
      place(f, ar.x, ar.y, ang, null, now, dt);
      flagUp(f, up, dt);
      if (f.flag) { if (!f.flag.base) f.flag.base = f.flag.scale.x; const cd = C.camera.position.distanceTo(f.root.position); f.flag.scale.setScalar(f.flag.base * clamp(cd / 14, 1, 2.6)); }   // шаг 6ж: на общем плане флажок различим                                           // шаг 6е: при офсайде — рука с флажком вертикально вверх (поворот костей поверх стойки)
      on.ar++; list.push({k: 'ar', x: ar.x, y: ar.y, up: !!up});
    });
    // врачи и носилки
    stretcher.visible = false;
    for (const b of bags) b.visible = false;
    if (typeof medic !== 'undefined' && medic) {
      const m0 = medic, fr = (now - m0.t0) / m0.dur;
      m0.crew.forEach((c, i) => {
        if (c.x < TUNNEL.x + 6) return;
        const f = staff('med:' + i, 'med', 5 + i); if (!f) return;
        place(f, c.x, c.y, c.f.ang || 0, c.pz === 'knees' ? 'kneel' : c.pz === 'carry' ? 'carry' : null, now, dt);
        const bag = bags[i] || (bags[i] = (() => { const m = new THREE.Mesh(new THREE.BoxGeometry(.38, .24, .2), new THREE.MeshLambertMaterial({color: 0xdc2626})); const cr = new THREE.Mesh(new THREE.PlaneGeometry(.12, .12), new THREE.MeshBasicMaterial({map: crossTex})); cr.position.set(0, .125, 0); cr.rotation.x = -Math.PI / 2; m.add(cr); scene.add(m); return m; })());
        bag.visible = c.pz === 'knees'; if (bag.visible) { const yw = f.yaw + Math.PI / 2; bag.position.set(f.x + Math.sin(yw) * .55, .12, f.z + Math.cos(yw) * .55); bag.rotation.y = yw; }
        on.med++; list.push({k: 'med', x: c.x, y: c.y});
      });
      if (m0.heavy && typeof MED !== 'undefined' && fr > MED.arrive * .8) {
        stretcher.visible = true; stretcher.position.set(X3(m0.cam.x), 0, Z3(m0.cam.y)); stretcher.rotation.y = A.yawOf(m0.p.ang || 0);
        list.push({k: 'stretcher', x: m0.cam.x, y: m0.cam.y});
      }
    }
    // шаг 6е: болельщик на поле (fan, invaderPos) и двое стюардов, которые его ловят и уводят — те же формулы, что drawInvader 2D
    if (typeof fan !== 'undefined' && fan && typeof invaderPos === 'function' && now - fan.t0 <= 5800) {
      const fa = fan, age = now - fa.t0, p = invaderPos(now);
      const f = staff('fan', 'fanR', 9); if (f) {
        // шаг 6л: не в форме, а в обычной одежде — голый торс, джинсы, шарф клуба над головой (на бегу) и на шее (когда поймали)
        if (f.kitKey !== 'fan' + fa.team) { f.kitKey = 'fan' + fa.team; fanLook(f, fa.team); }
        const pv = f.fanPrev || p, ang = Math.hypot(p.x - pv.x, p.y - pv.y) > .05 ? Math.atan2(p.y - pv.y, p.x - pv.x) : (f.fanAng || 0); f.fanPrev = p; f.fanAng = ang;
        place(f, p.x, p.y, ang, p.ph === 'down' ? 'crouch' : p.ph === 'run' ? 'plane' : null, now, dt);   // бег с поднятыми руками (шарф над головой), не как у игроков
        scarfOn(f, p.ph === 'run', now);
        on.fan = 1; list.push({k: 'fan', x: p.x, y: p.y});
      }
      (chaseOf(now) || []).forEach((s, i) => {
        const side = i ? 1 : -1; let x = s.x, y = s.y;
        if (age > 900 && age < 2400) { const k = (age - 900) / 1500, tg = invaderPos(fa.t0 + 2400); x = lerp(s.x, tg.x + side * 9, k * k); y = lerp(s.y, tg.y + side * 4, k * k); }
        else if (age >= 2400) { x = p.x + side * 9; y = p.y + side * 3; }
        const g = staff('chase:' + i, 'stew', 4 + i); if (!g) return;
        const pv = g.chPrev || {x, y}, moving = Math.hypot(x - pv.x, y - pv.y) > .05; g.chPrev = {x, y};
        const ang = moving ? Math.atan2(y - pv.y, x - pv.x) : (s.x < 30 ? Math.PI : s.x > FW() - 30 ? 0 : s.y < 30 ? -Math.PI / 2 : Math.PI / 2);
        place(g, x, y, ang, age >= 2400 && age < 3000 ? 'kick' : null, now, dt);
      });
    }
    // стюарды и фотографы — запечённые позы, инстансами (шаг 6д: один-два вызова отрисовки на всех вместо 2 на каждого)
    if (tier > 1 && !BAKED.done) buildBaked();
    if (BAKED.stew) { BAKED.stew.visible = tier > 1; const mon = ref && ref.monitor && now <= ref.monitor.until;
      const ch0 = chaseOf(now), ch = BAKED.pySt ? [...(ch0 || []), BAKED.pySt] : ch0, ck = ch ? ch.map(s => STEWARDS.indexOf(s)).join() : '';   // шаг 6л: + стюард, уносящий файер с газона
      if (mon !== BAKED.monHid || ck !== BAKED.chK) { BAKED.monHid = mon; BAKED.chK = ck; placeStewards(mon, ch); } if (tier > 1) on.stew = BAKED.nStew; }
    if (BAKED.snap) { for (const m of BAKED.snap) m.visible = tier > 1; if (tier > 1) on.snap = BAKED.nSnap; }
    for (const fl of (typeof flashes !== 'undefined' ? flashes : [])) {          // вспышки фотографов
      const a = 1 - (now - fl.t0) / 140; if (a <= 0) continue;
      spr(si++, '#ffffff', X3(fl.x), 1.0, Z3(fl.y), 1.4, a);
    }
    // файеры и шашки на трибунах (шаг 6л: насыщенный цвет, искры, подсвеченный дым, отсвет на трибуне)
    let fi = 0, di = 0, gi = 0;
    const night = lightQ() !== 'day', dusk = lightQ() === 'dusk';
    for (const fl of (typeof flares !== 'undefined' ? flares : [])) {
      const age = now - fl.t0; if (age < 0) continue;
      const P = standPos(fl), k = age / fl.life, col = fl.col || '#ef4444';
      const dsc = clamp(C.camera.position.distanceTo(P) / 20, 1, 3);   // шаг 6ж: на общем плане зарево крупнее
      const up = Math.min(1, age / 250), out = clamp((1 - k) / .08, 0, 1), on1 = up * out;   // разгорается за 0,25 с, гаснет за последние 8 %
      if (k < 1) {
        if (!fl.bomb) {
          fire(fi++, col, P.x, P.y + 1.6, P.z, on1, dsc, now, P.x + P.z, dt, fl);   // шаг 6е: факел в поднятой руке — над головами
          const B = deckBasis(fl), d = deck('deck', di++), off = 2.1, fk = .85 + .15 * Math.sin(now / 41 + P.x * 5);
          d.position.set(P.x + B.n.x * off - B.u.x * .4, P.y - .9 + B.n.y * off, P.z + B.n.z * off - B.u.z * .4); d.quaternion.copy(B.q);
          d.scale.set(8, 7, 1); d.material.color.copy(pureCol(col)); d.material.opacity = (night ? (dusk ? .42 : .5) : .3) * on1 * fk;
        }
        on.flare++; list.push({k: 'flare', x: fl.x, y: fl.y}); }
      const sk = Math.min(1, age / (fl.life + 2500));
      if (sk < 1) for (let j = 0; j < (fl.bomb ? 3 : 2) && mi < 120; j++) {
        // дым: нижний клуб у пламени подсвечен цветом файера, пока горит; выше — серый
        const lit = !fl.bomb && j === 0 && k < 1 ? .7 * on1 : 0, sc = fl.bomb ? fl.col : lit ? _sc.set('#a8a29e').lerp(brightCol(col), lit) : '#a8a29e';
        smoke(mi++, sc, P.x - P.x * .02 * j, P.y + (lit ? 2.6 : 2.2) + sk * 5.5 + j * 1.0, P.z - P.z * .02 * j, (fl.bomb ? 3.8 : 2.6) * (1 + sk * 2), (1 - sk) * (fl.bomb ? .55 : lit ? .5 : .38) * Math.min(1, age / 400));
      }
    }
    // шаг 6л: файер на газоне (pyro — «На поле пиротехника!»): летит с трибуны, горит на траве, стюард уносит — как drawPyro 2D
    let pyroSt = null;
    if (typeof pyro !== 'undefined' && pyro) {
      const p = pyro, age = now - p.t0, FLY = 650, PICK = 3700, GONE = 4600;
      if (age <= 8000) {
        const st = p.st || {x: p.x < FW() / 2 ? 6 : FW() - 6, y: p.y};
        const dsc = clamp(C.camera.position.distanceTo(V(X3(p.x), 0, Z3(p.y))) / 20, 1, 3);
        let fx = X3(p.x), fz = Z3(p.y), fy = .12;
        if (age < FLY) { const k = age / FLY; fx = X3(lerp(p.from.x, p.x, k)); fz = Z3(lerp(p.from.y, p.y, k)); fy = .3 + Math.sin(Math.PI * k) * 4.5; }
        let g = null;
        if (age > 2400 && age < GONE + 1800) {                     // стюард в жилете: бежит к файеру, поднимает, уносит
          const run = clamp((age - 2400) / (PICK - 2400), 0, 1), back = clamp((age - PICK) / (GONE - PICK), 0, 1);
          const sx = age < PICK ? lerp(st.x, p.x - 10, run) : lerp(p.x - 10, st.x, back), sy = age < PICK ? lerp(st.y, p.y, run) : lerp(p.y, st.y, back);
          g = staff('pyro', 'stew', 6);
          if (g) { const pv = g.pyPrev || {x: sx, y: sy}, mv = Math.hypot(sx - pv.x, sy - pv.y) > .05; g.pyPrev = {x: sx, y: sy};
            place(g, sx, sy, mv ? Math.atan2(sy - pv.y, sx - pv.x) : (g.pyAng || 0), null, now, dt); if (mv) g.pyAng = Math.atan2(sy - pv.y, sx - pv.x); }
          if (p.st) pyroSt = p.st;
        }
        if (age > PICK && g && g.bones.RightHand) { const h = g.bones.RightHand.getWorldPosition(_u); fx = h.x; fy = h.y + .05; fz = h.z; }
        stick.visible = age >= FLY && age < PICK; if (stick.visible) { stick.position.set(fx, .04, fz); stick.rotation.y = p.ang || 0; }
        if (age < GONE) {
          const on1 = age < FLY ? .6 : 1;
          fire(fi++, '#ef4444', fx, fy + .15, fz, on1, dsc, now, p.ang || 0, dt, p);
          const pl = deck('pool', gi++); pl.position.set(fx, .03, fz); pl.scale.setScalar((age < FLY ? 3 : 6.5) * (.92 + .08 * Math.sin(now / 45)));
          pl.material.color.copy(pureCol('#ef4444')); pl.material.opacity = (night ? .55 : .3) * on1;
          if (age >= FLY && mi < 120) { const sk = ((age - FLY) % 2200) / 2200; smoke(mi++, '#b8a29e', fx + sk * 1.2, fy + .8 + sk * 3.5, fz, 1.4 * (1 + sk * 1.6), .34 * (1 - sk)); }
        }
        on.flare++; list.push({k: 'pyro', x: p.x, y: p.y});
      }
    } else stick.visible = false;
    if (typeof pyro === 'undefined' || !pyro) stick.visible = false;
    stepSparks(dt, .07 + .05 * Math.min(clamp(C.camera.position.length() / 25, 1, 3), 2.4));
    for (const [kind, n] of [['core', fi], ['body', fi], ['halo', fi], ['deck', di], ['pool', gi]]) for (let i = n; i < FP[kind].length; i++) FP[kind][i].visible = false;
    if (pyroSt !== BAKED.pySt) { BAKED.pySt = pyroSt; BAKED.chK = null; }      // стюард с файером на время эпизода уходит из неподвижных
    for (let i = si; i < pool.length; i++) pool[i].visible = false;
    for (let i = mi; i < smokes.length; i++) smokes[i].visible = false;
    // линия офсайда
    offM.visible = offDot.visible = false;
    if (typeof offLine !== 'undefined' && offLine && now <= offLine.until) {
      const L = offLine, grow = clamp((now - L.t0) / 450, 0, 1), fade = clamp((L.until - now) / 600, 0, 1), w = 25 * (C.FS || 1) * grow;   // шаг 6з: во всю ширину поля
      offM.visible = w > .05; offM.scale.set(w, 1, 1); offM.position.set(0, .025, Z3(L.y)); offM.material.opacity = .85 * fade; dashTex.repeat.set(w / .5, 1);
      offDot.visible = true; offDot.position.set(X3(L.x), .03, Z3(L.ay)); offDot.material.opacity = fade;
      on.off++; list.push({k: 'off', y: L.y});
    }
    // табло замены
    subB.visible = false;
    if (typeof subBoard !== 'undefined' && subBoard && now <= subBoard.until) {
      const b = subBoard, k = b.no + '|' + b.ni;
      if (k !== subKey) { subKey = k; const g = subCv.getContext('2d'); g.clearRect(0, 0, 256, 224); g.fillStyle = '#0b0f19'; g.fillRect(4, 4, 248, 216); g.strokeStyle = '#94a3b8'; g.lineWidth = 6; g.strokeRect(4, 4, 248, 216);
        g.font = '900 86px "Trebuchet MS",sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#ef4444'; g.fillText('▼' + b.no, 128, 62); g.fillStyle = '#22c55e'; g.fillText('▲' + b.ni, 128, 162); subTex.needsUpdate = true; }
      subB.visible = true; subB.position.set(X3(TUNNEL.x + 34), 0, Z3(TUNNEL.y - 30));
      on.sub++; list.push({k: 'sub', no: b.no, ni: b.ni});
    }
    // монитор VAR
    varM.visible = false;
    if (ref && ref.monitor && now <= ref.monitor.until && typeof MONITOR !== 'undefined') {
      const g = varCv.getContext('2d'), fl = .55 + .25 * Math.sin(now / 90);
      g.fillStyle = `rgb(${Math.round(30 * fl)},${Math.round(110 * fl)},${Math.round(150 * fl)})`; g.fillRect(0, 0, 128, 96);
      g.fillStyle = '#22c55e'; g.fillRect(0, 56, 128, 40); g.fillStyle = '#fff'; g.fillRect(40 + Math.sin(now / 400) * 12, 50, 6, 14); g.fillRect(80, 52, 6, 14);
      g.font = 'bold 18px sans-serif'; g.fillStyle = '#e2e8f0'; g.fillText('VAR', 46, 22); varTex.needsUpdate = true;
      varM.visible = true; varM.position.set(X3(MONITOR.x), 0, Z3(MONITOR.y));
      on.var++; list.push({k: 'var', x: MONITOR.x, y: MONITOR.y});
    }
  };
  const far = s => { const c = C.camera.position; return Math.hypot(c.x - X3(s.x), c.z - Z3(s.y)) > 24 * (C.FS || 1); };   // шаг 6з: общие планы дальше в FS раз
  const chaseCache = new WeakMap();
  function chaseOf(now) {                                        // кто ловит болельщика — как f.chasers в drawInvader (двое ближайших к месту поимки)
    if (typeof fan === 'undefined' || !fan || now - fan.t0 > 5800 || typeof STEWARDS === 'undefined') return null;
    let c = chaseCache.get(fan); if (c) return c;
    const tgt = {x: fan.x0 + fan.dir * 330, y: fan.y}, d = q => Math.hypot(q.x - tgt.x, q.y - tgt.y);
    c = fan.chasers || STEWARDS.slice().sort((a, b) => d(a) - d(b)).slice(0, 2); chaseCache.set(fan, c); return c;
  }
  const FW = () => typeof W !== 'undefined' ? W : 600;
  return OUT;
}
