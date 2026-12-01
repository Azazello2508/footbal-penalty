/* Шаг 6п: стадион снаружи и простая округа — для облёта дрона в перерыве (лёгкий вариант).
   Файл НЕ грузится при старте матча: m3d.js подключает его, когда начался перерыв (в первом кадре матча и в сцене пенальти
   его нет). Всё, что здесь строится, неподвижно и каждый кадр ничего не считает:
     • фасад чаши (стена по внешнему краю крыши: панели, окна, полоса цвета хозяев) — 1 вызов отрисовки;
     • крыша сверху (мембрана со швами по фермам) — 1 вызов;
     • плакаты на прямых сторонах фасада (те же шесть, что в 2D: клубы, лига, фан-зона) — 1 вызов, картинка рисуется на холсте;
     • входы с козырьками, главный вход, кромка крыши в цвете клуба — 1 вызов;
     • земля: ближняя (площадь, кольцевая дорога, 4 проспекта, газоны, дорожки, название клуба на площади; ночью — пятна света
       от фонарей и свечение у стадиона; днём — тень чаши) и дальняя (поля, перелески, продолжение проспектов; ночью — далёкие
       огоньки) — 2 вызова, обе — картинки на холсте;
     • деревья — простые фигуры, все одним вызовом (инстансы);
     • огни фонарей вдоль дорог (ночь и закат) — точки, 1 вызов.
   Домов, парковок и машин нет (решение владельца: сначала лёгкий вариант). Свет и погода — те же, что у стадиона. */
export async function build(C, stad) {
  const {THREE, clamp, lerp, scene, renderer} = C;
  const ring = stad.ring, RD = stad.ROOF, {A0, B0, R0} = stad.BOWL, light = stad.light, sky = stad.sky;
  const lite = C.Qt && C.Qt.lvl >= 2;                              // облегчённые ступени качества — картинка земли вдвое меньше, деревьев меньше
  const pause = () => { work += performance.now() - tw; return new Promise(r => setTimeout(() => { tw = performance.now(); r(); }, 0)); };          // между тяжёлыми шагами отдаём кадр — без длинной остановки
  let seed = 6021; const R = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const grp = new THREE.Group(); grp.visible = false; scene.add(grp);
  const trash = []; let dead = false, work = 0, tw = performance.now();   // work — сколько мс заняла сама постройка (без пауз между шагами)
  const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  function canvasTex(w, h, draw, rep) {
    const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = aniso;
    if (rep) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rep[0], rep[1]); }
    trash.push(t); return t;
  }
  const hex = h => { const n = parseInt(String(h).replace('#', ''), 16) || 0; return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
  const blend = (a, b, t) => { const A = hex(a), B = hex(b); return '#' + A.map((v, i) => Math.round(v + (B[i] - v) * t).toString(16).padStart(2, '0')).join(''); };
  const home = (typeof S !== 'undefined' && S && S.teams[0].shirt) || '#dc2626', away = (typeof S !== 'undefined' && S && S.teams[1].shirt) || '#2563eb';
  const names = typeof S !== 'undefined' && S ? S.teams.map(t => String(t.name || '')) : ['Хозяева', 'Гости'];

  /* ---------------- цвета округи по свету матча (как OUT_PAL 2D-сцены) и погоде ---------------- */
  const PAL0 = {
    night: {grass: '#12301c', hi: 'rgba(40,92,50,.30)', lo: 'rgba(3,12,7,.35)', road: '#2b313c', line: 'rgba(226,232,240,.45)', plaza: '#3f4556', tile: 'rgba(0,0,0,.20)', walk: '#5a6376', bed: '#1b4a2a', glow: 1, tree: [.50, .78, .52], wall: '#8b93a3', roof: '#aab3c2'},
    dusk: {grass: '#35522f', hi: 'rgba(120,128,70,.26)', lo: 'rgba(10,26,14,.30)', road: '#3b404c', line: 'rgba(226,232,240,.55)', plaza: '#5c6170', tile: 'rgba(0,0,0,.16)', walk: '#787e8d', bed: '#2c6236', glow: .5, tree: [.62, .80, .50], wall: '#b9aaa6', roof: '#d9cfcf'},
    day: {grass: '#587648', hi: 'rgba(140,160,96,.22)', lo: 'rgba(34,66,34,.26)', road: '#5f646e', line: 'rgba(248,250,252,.8)', plaza: '#a5acb8', tile: 'rgba(0,0,0,.10)', walk: '#b6bdc8', bed: '#3f8a45', glow: 0, tree: [.62, .92, .52], wall: '#c9d0da', roof: '#eef2f6'}};
  const P = Object.assign({}, PAL0[light] || PAL0.night);
  if (sky === 'snow') { for (const k of ['grass', 'bed']) P[k] = blend(P[k], light === 'night' ? '#8794a8' : '#e3eaf0', .72); for (const k of ['plaza', 'walk', 'road']) P[k] = blend(P[k], light === 'night' ? '#8794a8' : '#e3eaf0', .3); P.tree = [.85, .92, .9]; P.roof = blend(P.roof, '#ffffff', .6); }
  if (sky === 'rain') for (const k of ['grass', 'plaza', 'walk', 'road']) P[k] = blend(P[k], '#0b1018', .2);
  if (sky === 'fog') for (const k of ['grass', 'plaza', 'walk', 'road']) P[k] = blend(P[k], '#8a929c', .25);

  /* ---------------- размеры: d — отступ наружу от внутреннего края чаши (как ring стадиона); стена — у края крыши ---------------- */
  const DF = RD.d1 - .05, YF = RD.y1 - .15;                         // фасад: отступ и высота
  const D_PLAZA = DF + 24, D_ROAD0 = D_PLAZA + 2, D_ROAD1 = D_ROAD0 + 11, D_WALK = D_ROAD1 + 2;   // площадь, кольцевая дорога, тротуар
  const AV = 12, AVW = 2.6;                                         // проспект: ширина дороги и тротуара
  const la = 2 * (A0 - R0), lb = 2 * (B0 - R0);
  const sOf = (d, u) => u / (2 * la + 2 * lb + 2 * Math.PI * (R0 + d));   // доля обхода по длине дуги
  const gateS = d => { const r = R0 + d, q = Math.PI * r / 2, a = [0, la / 2 + q / 2, la / 2 + q + lb / 2, la / 2 + q + lb + q / 2].map(u => sOf(d, u)); return [...a, ...a.map(s => s + .5)]; };
  const dOf = (x, z) => { const qx = Math.abs(x) - (A0 - R0), qz = Math.abs(z) - (B0 - R0); return (qx > 0 && qz > 0 ? Math.hypot(qx, qz) : Math.max(qx, qz)) - R0; };   // отступ точки от края чаши
  // парковки — четыре, у проспектов сразу за кольцевой: [x0, z0, ширина, глубина]
  const LX = A0 + D_WALK + 16, LZ = B0 + D_WALK + 16, LOTS = [[LX, 13, 84, 44], [-LX - 84, -57, 84, 44], [13, LZ, 44, 84], [-57, -LZ - 84, 44, 84]];
  const onRoad = (x, z, m) => { const d = dOf(x, z); return d < D_WALK + m || Math.abs(x) < AV / 2 + AVW + m || Math.abs(z) < AV / 2 + AVW + m
    || LOTS.some(([x0, z0, w, h]) => x > x0 - m - 2 && x < x0 + w + m + 2 && z > z0 - m - 2 && z < z0 + h + m + 2); };
  // стоящие машины: ряды парами, заполнено ~3/4
  const CARC = ['#e2e8f0', '#94a3b8', '#1f2937', '#b91c1c', '#1d4ed8', '#a16207', '#0f766e', '#f8fafc', '#111827'];
  const parked = [];
  for (const [x0, z0, w, h] of LOTS) { const alongX = w > h, L = alongX ? w : h, D = alongX ? h : w;
    for (let r = 4; r + 5 < D; r += 13.5) for (const rr of [0, 5.2]) for (let u = 3; u < L - 3; u += 2.75) { if (R() > (lite ? .3 : .5)) continue;
      parked.push(alongX ? {x: x0 + u, z: z0 + r + rr + 2.3, a: Math.PI / 2 + (R() < .5 ? Math.PI : 0)} : {x: x0 + r + rr + 2.3, z: z0 + u, a: R() < .5 ? Math.PI : 0}); } }
  // люди: кучки у входов, ручейки через площадь, у шатров фан-зоны
  const people = [];
  { const put = (x, z) => people.push([x, z, R()]);
    gateS(DF).forEach((s, i) => { const n = i === 4 ? 70 : 34;
      for (let k = 0; k < n; k++) { const lane = k < n * .45, d = lane ? DF + 4 + R() * 19 : DF + 1.5 + R() * R() * 9, p = ring(d, s), w = (R() + R() - 1) * (lane ? 1.6 : 7); put(p.x - p.nz * w, p.z + p.nx * w); } });
    for (let k = 0; k < (lite ? 60 : 170); k++) { const p = ring(DF + 3 + R() * 20, R()); put(p.x, p.z); }
    for (const sd of [-1, 1]) for (let k = 0; k < 40; k++) put(sd * (6 + R() * 22), -(B0 + DF + 9 + R() * 9));   // у шатров
  }
  // тени облаков (день и закат): большие мягкие пятна — одни и те же на ближней и дальней земле
  const clouds = []; if (light !== 'night' && sky !== 'fog') for (let i = 0; i < 16; i++) clouds.push([(R() - .5) * 1500, (R() - .5) * 1500, 70 + R() * 130, .6 + R() * .8, R() * 3]);


  /* ---------------- деревья: где стоят (нужно и для теней на земле) ---------------- */
  const GI = 440, GO = 2000;                                        // ближняя и дальняя земля, м
  const trees = [];
  { // k: 0 — лиственное (крона из двух-трёх комьев), 1 — ель; растут рощами разной густоты и поодиночке, а не ровной россыпью
    const add = (x, z, s, k) => trees.push({x, z, s, c: R(), k});
    for (let i = 0, n = 0, want = lite ? 130 : 250; i < 500 && n < want; i++) {
      const an = R() * 6.2832, rr = 100 + Math.sqrt(R()) * 255, gx = Math.cos(an) * rr, gz = Math.sin(an) * rr;
      const cnt = 1 + Math.floor(R() * R() * 16), sp = 5 + cnt * 1.5, kind = R() < .28 ? 1 : 0;
      for (let m = 0; m < cnt; m++) { const x = gx + (R() + R() - 1) * sp, z = gz + (R() + R() - 1) * sp; if (onRoad(x, z, 4)) continue;
        add(x, z, 1.7 + R() * R() * 3.2 + (m ? 0 : .8), R() < .85 ? kind : 1 - kind); n++; }
    }
    for (let u = D_WALK + B0 + 12; u < 330; u += lite ? 20 : 12) for (const sd of [-1, 1]) {   // аллеи вдоль проспектов (чуть неровные)
      const o = AV / 2 + AVW + 3.2, j = () => (R() - .5) * 1.6, sz = () => 2.7 + R() * .8;
      add(sd * o + j(), u + j(), sz(), 0); add(sd * o + j(), -u + j(), sz(), 0);
      if (u > D_WALK + A0 + 12) { add(u + j(), sd * o + j(), sz(), 0); add(-u + j(), sd * o + j(), sz(), 0); }
    }
    for (let i = 0, n = lite ? 26 : 44; i < n; i++) { const p = ring(D_WALK + 5, i / n); if (!(Math.abs(p.x) < 16 || Math.abs(p.z) < 16)) add(p.x, p.z, 2.6 + R() * .8, i % 5 === 2 ? 1 : 0); }   // кольцо вокруг дороги
  }
  /* ---------------- фонари: где стоят (пятна света на земле + точки-огни) ---------------- */
  const lamps = [];
  if (P.glow) {
    for (let i = 0, n = 26; i < n; i++) { const p = ring(D_PLAZA + .8, (i + .5) / n); lamps.push([p.x, p.z]); }
    for (let i = 0, n = 12; i < n; i++) { const p = ring(DF + 11, (i + .5) / n); lamps.push([p.x, p.z]); }
    for (let u = 24; u < 400; u += 27) for (const sd of [-1, 1]) { const o = AV / 2 + 1.2;
      lamps.push([sd * o, B0 + D_WALK + u], [sd * o, -(B0 + D_WALK + u)], [A0 + D_WALK + u, sd * o], [-(A0 + D_WALK + u), sd * o]); }
  }

  if (P.glow) for (const [x0, z0, w, h] of LOTS) for (const fx of [.2, .5, .8]) for (const fz of [.25, .75]) lamps.push([x0 + w * fx, z0 + h * fz]);
  /* ---------------- земля: одна функция рисует и ближнюю (подробно), и дальнюю (крупно) ---------------- */
  const sun = light === 'night' ? null : light === 'dusk' ? [80, 30] : [30, 14];   // куда падает тень (от солнца стадиона), м на 62 м высоты (закат — длиннее)
  // зерно: случайные серые точки двух размеров, наложенные умножением и осветлением
  const noiseCv = (() => { const c = document.createElement('canvas'); c.width = c.height = 256; const x = c.getContext('2d'), im = x.createImageData(256, 256);
    for (let i = 0; i < 256 * 256; i++) { const v = 150 + Math.floor(R() * 105); im.data.set([v, v, v, 255], i * 4); } x.putImageData(im, 0, 0); return c; })();
  function grain(g, N, a) {
    g.save(); g.globalCompositeOperation = 'multiply'; g.globalAlpha = a; g.fillStyle = g.createPattern(noiseCv, 'repeat'); g.fillRect(0, 0, N, N);
    g.scale(5.3, 5.3); g.globalAlpha = a * .7; g.fillRect(0, 0, N / 5.3 + 1, N / 5.3 + 1); g.restore();
  }
  function drawGround(g, N, G, inner) {
    const k = N / G, X = x => (x + G / 2) * k, Z = z => (z + G / 2) * k;
    const rp = d => { g.beginPath(); for (let i = 0; i < 180; i++) { const p = ring(d, i / 180); if (i) g.lineTo(X(p.x), Z(p.z)); else g.moveTo(X(p.x), Z(p.z)); } g.closePath(); };
    g.fillStyle = P.grass; g.fillRect(0, 0, N, N);
    for (let i = 0, n = inner ? 700 : 900; i < n; i++) {             // газон не одним цветом: светлые и тёмные пятна разного размера
      const x = R() * N, y = R() * N, r = (inner ? 4 + R() * R() * 46 : 20 + R() * R() * 150) * k, gr = g.createRadialGradient(x, y, 0, x, y, r), c = R() < .5 ? P.hi : P.lo;
      gr.addColorStop(0, c); gr.addColorStop(1, c.replace(/[\d.]+\)$/, '0)')); g.fillStyle = gr; g.fillRect(x - r, y - r, 2 * r, 2 * r);
    }
    if (!inner) {
      for (let i = 0; i < 70; i++) {                                 // поля и кварталы зелени вдали — лоскутами
        const w = (70 + R() * 190) * k, h = (60 + R() * 170) * k, x = R() * N, y = R() * N;
        g.save(); g.translate(x, y); g.rotate((R() - .5) * .5); g.fillStyle = R() < .5 ? P.hi : P.lo; g.fillRect(-w / 2, -h / 2, w, h); g.restore();
      }
      for (let i = 0; i < 170; i++) {                                // перелески — тёмные пятна
        const x = R() * N, y = R() * N, r = (25 + R() * 70) * k, gr = g.createRadialGradient(x, y, 0, x, y, r);
        gr.addColorStop(0, 'rgba(8,30,14,.5)'); gr.addColorStop(.7, 'rgba(8,30,14,.32)'); gr.addColorStop(1, 'rgba(8,30,14,0)'); g.fillStyle = gr; g.fillRect(x - r, y - r, 2 * r, 2 * r);
      }
      g.fillStyle = P.road;                                          // дальние улицы — тонкие
      for (const o of [-520, 520]) { g.fillRect(0, Z(o) - 4 * k, N, 8 * k); g.fillRect(X(o) - 4 * k, 0, 8 * k, N); }
      if (P.glow) for (let i = 0; i < 900; i++) {                    // ночью — далёкие огоньки (окна и фонари города), гуще вдоль улиц
        let x = R() * N, y = R() * N; const o = [-520, 520][Math.floor(R() * 2)];
        if (R() < .45) { if (R() < .5) x = X(o + (R() - .5) * 70); else y = Z(o + (R() - .5) * 70); }
        if (Math.hypot(x - N / 2, y - N / 2) < 300 * k) continue;
        g.fillStyle = `rgba(255,${200 + Math.floor(R() * 40)},${130 + Math.floor(R() * 70)},${((.25 + R() * .5) * P.glow).toFixed(2)})`; g.fillRect(x, y, 1.6, 1.6);
      }
    }
    if (inner) for (const t of trees) {                              // под деревьями трава темнее (и ночью тоже) — рощи читаются пятнами, а не точками
      if (Math.abs(t.x) > G / 2 || Math.abs(t.z) > G / 2) continue; const r = t.s * 2.1 * k, gr = g.createRadialGradient(X(t.x), Z(t.z), 0, X(t.x), Z(t.z), r);
      gr.addColorStop(0, 'rgba(10,30,14,.34)'); gr.addColorStop(1, 'rgba(10,30,14,0)'); g.fillStyle = gr; g.fillRect(X(t.x) - r, Z(t.z) - r, 2 * r, 2 * r); }
    if (inner && sun) { const sl = Math.hypot(sun[0], sun[1]) / 62, an = Math.atan2(sun[1], sun[0]); g.fillStyle = 'rgba(0,0,0,.30)';   // тени деревьев — вытянуты от солнца
      for (const t of trees) { if (Math.abs(t.x) > G / 2 || Math.abs(t.z) > G / 2) continue; const len = t.s * 3.1 * sl + t.s * .9;
        g.beginPath(); g.ellipse(X(t.x + Math.cos(an) * len * .75), Z(t.z + Math.sin(an) * len * .75), len * k, t.s * .9 * k, an, 0, 7); g.fill(); } }
    if (inner) { g.strokeStyle = P.walk; g.lineWidth = 3 * k; g.lineCap = 'round';   // дорожки в парке — по диагоналям и дугой
      const cs = gateS(D_WALK);
      for (const [sx, sz, ci] of [[1, -1, 1], [1, 1, 3], [-1, 1, 5], [-1, -1, 7]]) { const p = ring(D_WALK, cs[ci]);
        g.beginPath(); g.moveTo(X(p.x), Z(p.z)); g.quadraticCurveTo(X(p.x + sx * 60), Z(p.z + sz * 20), X(sx * 215), Z(sz * 150)); g.stroke();
        g.beginPath(); g.moveTo(X(p.x + sx * 38), Z(p.z + sz * 22)); g.quadraticCurveTo(X(sx * 120), Z(sz * 150), X(sx * 60), Z(sz * 215)); g.stroke(); } }
    // проспекты: тротуар, дорога, прерывистая осевая
    const e = G / 2;
    g.fillStyle = P.walk; g.fillRect(X(-AV / 2 - AVW), 0, (AV + 2 * AVW) * k, N); g.fillRect(0, Z(-AV / 2 - AVW), N, (AV + 2 * AVW) * k);
    g.fillStyle = P.road; g.fillRect(X(-AV / 2), 0, AV * k, N); g.fillRect(0, Z(-AV / 2), N, AV * k);
    g.strokeStyle = P.line; g.lineWidth = Math.max(1, .3 * k); g.setLineDash([4 * k, 6 * k]);
    g.beginPath(); g.moveTo(X(0), 0); g.lineTo(X(0), N); g.moveTo(0, Z(0)); g.lineTo(N, Z(0)); g.stroke(); g.setLineDash([]);
    const cloudSh = () => { for (const [x, z, r, e, a] of clouds) { g.save(); g.translate(X(x), Z(z)); g.rotate(a); g.scale(1, e);
      const gr = g.createRadialGradient(0, 0, 0, 0, 0, r * k); gr.addColorStop(0, 'rgba(8,20,30,.26)'); gr.addColorStop(.6, 'rgba(8,20,30,.18)'); gr.addColorStop(1, 'rgba(8,20,30,0)'); g.fillStyle = gr; g.fillRect(-r * k, -r * k, 2 * r * k, 2 * r * k); g.restore(); } };
    if (!inner) { cloudSh(); grain(g, N, .35); return; }
    for (const [x0, z0, w, h] of LOTS) {                             // парковки: асфальт, разметка мест, въезд с проспекта
      g.fillStyle = blend(P.road, '#000000', .1); g.fillRect(X(x0), Z(z0), w * k, h * k);
      const alongX = w > h; g.fillStyle = blend(P.road, '#000000', .1);
      if (alongX) g.fillRect(X(x0 + w / 2 - 3), Z(z0 > 0 ? 0 : z0 + h), 6 * k, (z0 > 0 ? z0 : -(z0 + h)) * k); else g.fillRect(X(x0 > 0 ? 0 : x0 + w), Z(z0 + h / 2 - 3), (x0 > 0 ? x0 : -(x0 + w)) * k, 6 * k);
      g.strokeStyle = P.line; g.lineWidth = Math.max(1, .14 * k); g.beginPath(); const L = alongX ? w : h, D = alongX ? h : w;
      for (let r = 4; r + 5 < D; r += 13.5) for (let u = 3 - 1.37; u < L - 1.5; u += 2.75) { if (alongX) { g.moveTo(X(x0 + u), Z(z0 + r)); g.lineTo(X(x0 + u), Z(z0 + r + 9.8)); } else { g.moveTo(X(x0 + r), Z(z0 + u)); g.lineTo(X(x0 + r + 9.8), Z(z0 + u)); } }
      g.stroke(); g.strokeStyle = P.walk; g.lineWidth = .5 * k; g.strokeRect(X(x0), Z(z0), w * k, h * k);
      if (sun) { g.fillStyle = 'rgba(0,0,0,.28)'; for (const c of parked) if (c.x > x0 - 1 && c.x < x0 + w + 1 && c.z > z0 - 1 && c.z < z0 + h + 1) g.fillRect(X(c.x - 1 + sun[0] * .03), Z(c.z - 1 + sun[1] * .03) , 2.6 * k, 2.6 * k); }
    }
    // вокруг стадиона: тротуар → кольцевая дорога → бордюр → площадь
    g.fillStyle = P.walk; rp(D_WALK); g.fill();
    g.fillStyle = P.road; rp(D_ROAD1); g.fill();
    g.fillStyle = P.walk; rp(D_ROAD0); g.fill();
    g.fillStyle = P.plaza; rp(D_PLAZA); g.fill();
    g.save(); rp(D_PLAZA); g.clip(); g.strokeStyle = P.tile; g.lineWidth = 1; g.beginPath();   // плитка площади
    for (let v = -e; v <= e; v += 4) { g.moveTo(X(v), 0); g.lineTo(X(v), N); g.moveTo(0, Z(v)); g.lineTo(N, Z(v)); } g.stroke(); g.restore();
    g.strokeStyle = P.line; g.lineWidth = Math.max(1, .3 * k); g.setLineDash([4 * k, 6 * k]); rp((D_ROAD0 + D_ROAD1) / 2); g.stroke(); g.setLineDash([]);
    g.lineWidth = Math.max(1, .2 * k); rp(D_ROAD0 + .5); g.stroke(); rp(D_ROAD1 - .5); g.stroke();
    g.fillStyle = light === 'day' ? 'rgba(255,255,255,.75)' : 'rgba(226,232,240,.5)';       // «зебры» там, где проспекты подходят к площади
    for (let i = -5; i <= 5; i++) for (const sd of [-1, 1]) {
      g.fillRect(X(i * 1.9 - .5), Z(sd * (B0 + (D_ROAD0 + D_ROAD1) / 2) - 3.4), 1 * k, 6.8 * k);
      g.fillRect(X(sd * (A0 + (D_ROAD0 + D_ROAD1) / 2) - 3.4), Z(i * 1.9 - .5), 6.8 * k, 1 * k); }
    for (const s of gateS(DF)) {                                     // светлые дорожки от входов через площадь
      const a = ring(DF + 1, s), b = ring(D_PLAZA - 1, s); g.strokeStyle = 'rgba(255,255,255,.10)'; g.lineWidth = 5 * k; g.lineCap = 'butt'; g.beginPath(); g.moveTo(X(a.x), Z(a.z)); g.lineTo(X(b.x), Z(b.z)); g.stroke(); }
    { const gs = gateS(DF); for (let i = 0; i < 8; i++) {            // клумбы между входами
        const p = ring(DF + 13, (gs[i] + (gs[(i + 1) % 8] + (i === 7 ? 1 : 0))) / 2); g.save(); g.translate(X(p.x), Z(p.z)); g.rotate(Math.atan2(p.nz, p.nx) + Math.PI / 2);
        g.fillStyle = P.bed; g.beginPath(); g.ellipse(0, 0, 7 * k, 1.9 * k, 0, 0, 7); g.fill();
        g.fillStyle = blend(home, '#ffffff', .15); g.globalAlpha = light === 'night' ? .35 : .6; g.beginPath(); g.ellipse(0, 0, 4.6 * k, .8 * k, 0, 0, 7); g.fill(); g.restore(); } }
    g.strokeStyle = home; g.globalAlpha = light === 'night' ? .5 : .75; g.lineWidth = 1.3 * k; rp(DF + 4.5); g.stroke(); g.globalAlpha = 1;   // полоса цвета хозяев вокруг чаши
    // название клуба хозяев на площади перед главным входом (читается со стороны, откуда взлетает дрон)
    { const txt = names[0].toUpperCase(), zc = B0 + DF + 15.5; let fs = 9 * k; g.font = `900 ${fs}px "Trebuchet MS",sans-serif`;
      const w = g.measureText(txt).width, mw = 2 * (A0 - R0 + 16) * k; if (w > mw) { fs *= mw / w; g.font = `900 ${fs}px "Trebuchet MS",sans-serif`; }
      g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = home; g.globalAlpha = light === 'night' ? .7 : .9; g.fillText(txt, X(0), Z(zc));
      g.globalAlpha = .5; g.lineWidth = Math.max(1, .18 * k); g.strokeStyle = '#ffffff'; g.strokeText(txt, X(0), Z(zc)); g.globalAlpha = 1; }
    cloudSh();
    grain(g, N, inner ? .5 : .35);                                   // фактура: асфальт, плитка и трава не «заливка одним цветом»
    if (sun) { g.save(); g.translate(sun[0] * .36 * k, sun[1] * .36 * k); g.shadowColor = 'rgba(0,0,0,.6)'; g.shadowBlur = 6 * k; g.fillStyle = 'rgba(0,0,0,.38)'; rp(DF); g.fill(); g.restore(); }   // тень чаши
    g.save(); g.shadowColor = 'rgba(0,0,0,.5)'; g.shadowBlur = 5 * k; g.strokeStyle = 'rgba(0,0,0,.22)'; g.lineWidth = 4 * k; rp(DF + 1); g.stroke(); g.restore();   // у подножия стены темнее
    g.fillStyle = '#161b25'; rp(DF - 1); g.fill();                   // под самим стадионом
    if (P.glow) {                                                    // ночь/закат: свет у стадиона и пятна под фонарями
      g.globalCompositeOperation = 'lighter';
      g.save(); g.shadowColor = `rgba(255,236,200,${.55 * P.glow})`; g.shadowBlur = 16 * k; g.strokeStyle = `rgba(255,236,200,${.16 * P.glow})`; g.lineWidth = 7 * k; rp(DF + 3); g.stroke(); g.stroke(); g.restore();
      for (const [x, z] of lamps) { if (Math.abs(x) > e || Math.abs(z) > e) continue; const r = 11 * k, gr = g.createRadialGradient(X(x), Z(z), 0, X(x), Z(z), r);
        gr.addColorStop(0, `rgba(255,214,150,${.42 * P.glow})`); gr.addColorStop(.4, `rgba(255,214,150,${.16 * P.glow})`); gr.addColorStop(1, 'rgba(255,214,150,0)'); g.fillStyle = gr; g.fillRect(X(x) - r, Z(z) - r, 2 * r, 2 * r); }
      g.globalCompositeOperation = 'source-over';
    }
  }
  const NI = lite ? 1024 : 2048;
  const texI = canvasTex(NI, NI, (g, N) => drawGround(g, N, GI, true)); await pause();
  const texO = canvasTex(1024, 1024, (g, N) => drawGround(g, N, GO, false)); await pause();
  const gmat = t => new THREE.MeshBasicMaterial({map: t});
  const gO = new THREE.Mesh(new THREE.PlaneGeometry(GO, GO).rotateX(-Math.PI / 2), gmat(texO)); gO.position.y = -.3; grp.add(gO);
  const gI = new THREE.Mesh(new THREE.PlaneGeometry(GI, GI).rotateX(-Math.PI / 2), gmat(texI)); gI.position.y = -.06; grp.add(gI);

  /* ---------------- склейка деталей (цвет — в вершинах) ---------------- */
  const _m4 = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler();
  function part(geo, color, pos, rot) {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    _m4.compose(V(...(pos || [0, 0, 0])), _q.setFromEuler(_e.set(...(rot || [0, 0, 0]))), V(1, 1, 1)); g.applyMatrix4(_m4);
    const c = new THREE.Color(color), n = g.attributes.position.count, arr = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b; }
    g.setAttribute('color', new THREE.BufferAttribute(arr, 3)); for (const a of Object.keys(g.attributes)) if (!['position', 'normal', 'color'].includes(a)) g.deleteAttribute(a);
    return g;
  }
  function merge(parts) {
    let n = 0; for (const p of parts) n += p.attributes.position.count;
    const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), col = new Float32Array(n * 3); let o = 0;
    for (const p of parts) { pos.set(p.attributes.position.array, o * 3); nor.set(p.attributes.normal.array, o * 3); col.set(p.attributes.color.array, o * 3); o += p.attributes.position.count; p.dispose(); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    return g;
  }
  function strip(N, at0, at1, uRep, nrm, flip) {                           // лента по кольцу: at0/at1(s) → [x, y, z]; u — вдоль, v — поперёк
    const pos = [], uv = [], nor = [], idx = [];
    for (let j = 0; j <= N; j++) { const s = j / N, a = at0(s), b = at1(s); pos.push(...a, ...b); uv.push(s * uRep, 0, s * uRep, 1); if (nrm) { const n = nrm(s); nor.push(...n, ...n); }
      if (j < N) { if (flip) idx.push(j * 2, j * 2 + 1, j * 2 + 2, j * 2 + 1, j * 2 + 3, j * 2 + 2); else idx.push(j * 2, j * 2 + 2, j * 2 + 1, j * 2 + 1, j * 2 + 2, j * 2 + 3); } }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
    if (nrm) g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); else g.computeVertexNormals();
    return g;
  }

  /* ---------------- фасад: стена по краю крыши; картинка секции (4 пролёта по 6 м) повторяется по кругу ---------------- */
  const perim = 2 * la + 2 * lb + 2 * Math.PI * (R0 + DF), REP = Math.round(perim / 24);
  const ROWS = [[.14, .21], [.34, .41], [.54, .61], [.72, .78]];   // ряды окон (доля высоты сверху)
  const facTex = canvasTex(512, 512, (g, W, H) => {
    g.fillStyle = P.wall; g.fillRect(0, 0, W, H);
    const gr = g.createLinearGradient(0, 0, 0, H); gr.addColorStop(0, 'rgba(255,255,255,.10)'); gr.addColorStop(1, 'rgba(0,0,0,.22)'); g.fillStyle = gr; g.fillRect(0, 0, W, H);
    g.fillStyle = home; g.fillRect(0, 0, W, H * .075); g.fillStyle = 'rgba(0,0,0,.25)'; g.fillRect(0, H * .075, W, 4);   // полоса цвета хозяев под крышей
    for (const [a, b] of ROWS) { g.fillStyle = light === 'day' ? '#5b7591' : '#1b2433'; g.fillRect(0, H * a, W, H * (b - a)); g.fillStyle = 'rgba(255,255,255,.14)'; g.fillRect(0, H * a, W, 3); }
    g.fillStyle = blend(P.wall, '#000000', .45); g.fillRect(0, H * .86, W, H * .14);          // цоколь
    for (let i = 0; i < 4; i++) { const x = i * W / 4; g.fillStyle = blend(P.wall, '#ffffff', .25); g.fillRect(x - 7, H * .075, 14, H); g.fillStyle = 'rgba(0,0,0,.28)'; g.fillRect(x + 7, H * .075, 3, H);
      g.fillStyle = blend(P.wall, '#ffffff', .25); g.fillRect(x - 7 + W, H * .075, 14, H); }
    g.fillStyle = 'rgba(0,0,0,.10)'; for (let i = 0; i < 16; i++) g.fillRect(i * W / 16, H * .09, 1, H * .77);   // швы панелей
    for (const [a, b] of ROWS) { const rg = g.createLinearGradient(0, H * a, 0, H * b); rg.addColorStop(0, light === 'day' ? 'rgba(190,220,245,.45)' : 'rgba(120,140,170,.18)'); rg.addColorStop(1, 'rgba(0,0,0,.25)'); g.fillStyle = rg; g.fillRect(0, H * a, W, H * (b - a));   // стекло отражает небо
      g.fillStyle = 'rgba(0,0,0,.35)'; g.fillRect(0, H * b, W, 5); for (let i = 0; i < 16; i++) { g.fillStyle = 'rgba(0,0,0,.45)'; g.fillRect(i * W / 16, H * a, 2, H * (b - a)); if (R() < .3) { g.fillStyle = 'rgba(0,0,0,.18)'; g.fillRect(i * W / 16, H * a, W / 16, H * (b - a)); } } }
    { const ao = g.createLinearGradient(0, 0, 0, H); ao.addColorStop(0, 'rgba(0,0,0,.5)'); ao.addColorStop(.16, 'rgba(0,0,0,0)'); ao.addColorStop(.8, 'rgba(0,0,0,0)'); ao.addColorStop(1, 'rgba(0,0,0,.3)'); g.fillStyle = ao; g.fillRect(0, 0, W, H); }   // под козырьком и у земли темнее
    grain(g, W, .4);
  }, [REP, 1]);
  const facGlow = canvasTex(256, 256, (g, W, H) => {                 // что светится само (ночь, закат): окна и полоса клуба
    g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
    const hc = hex(home); g.fillStyle = `rgb(${hc.map(v => Math.round(v * .5)).join()})`; g.fillRect(0, 0, W, H * .075);
    for (const [a, b] of ROWS) for (let i = 0; i < 16; i++) { if (R() < .32) continue; const v = .45 + R() * .55; g.fillStyle = `rgb(${Math.round(255 * v)},${Math.round(214 * v)},${Math.round(150 * v)})`; g.fillRect(i * W / 16 + 2, H * a + 1, W / 16 - 4, H * (b - a) - 2); }
  }, [REP, 1]);
  const facMat = new THREE.MeshLambertMaterial({map: facTex, emissiveMap: facGlow, emissive: new THREE.Color(1, 1, 1).multiplyScalar(P.glow * .9)});
  if (light === 'night') facMat.color.setScalar(1.6);               // ночью стена не тонет в черноте (подсветка с площади)
  const fac = new THREE.Mesh(strip(200, s => { const p = ring(DF, s); return [p.x, 0, p.z]; }, s => { const p = ring(DF, s); return [p.x, YF, p.z]; }, 1, s => { const p = ring(DF, s); return [p.nx, 0, p.nz]; }, true), facMat);
  grp.add(fac);

  /* ---------------- крыша сверху: мембрана со швами по фермам (56 ферм — как у стадиона), у проёма — светлее ---------------- */
  const roofTex = canvasTex(256, 256, (g, W, H) => {                  // 4 пролёта между фермами на картинку (не все одинаковые)
    const gr = g.createLinearGradient(0, 0, 0, H); gr.addColorStop(0, blend(P.roof, '#5b6b80', .28)); gr.addColorStop(.07, blend(P.roof, '#5b6b80', .28)); gr.addColorStop(.09, P.roof); gr.addColorStop(.72, blend(P.roof, '#8fa3b8', .12)); gr.addColorStop(.74, blend(P.roof, '#bcd3e6', .55)); gr.addColorStop(1, blend(P.roof, '#bcd3e6', .7));
    g.fillStyle = gr; g.fillRect(0, 0, W, H);                        // v=1 (верх картинки) — внешний край, низ — у проёма
    g.fillStyle = 'rgba(40,52,70,.5)'; for (let i = 0; i < 4; i++) { g.fillRect(i * 64, 0, 2, H); g.fillRect(i * 64 + 62, 0, 2, H); if (R() < .6) { g.fillStyle = `rgba(40,52,70,${(.04 + R() * .06).toFixed(2)})`; g.fillRect(i * 64, 0, 64, H); g.fillStyle = 'rgba(40,52,70,.5)'; } }
    g.fillStyle = 'rgba(40,52,70,.16)'; for (const v of [.3, .52, .74]) g.fillRect(0, H * v, W, 2);
    for (let i = 0; i < 26; i++) { g.fillStyle = `rgba(60,70,84,${(.03 + R() * .07).toFixed(3)})`; g.fillRect(R() * W, R() * H, 2 + R() * 10, 6 + R() * 60); }   // потёки, заплаты
    grain(g, 256, .3);
  }, [14, 1]);
  const roof = new THREE.Mesh(strip(168, s => { const p = ring(RD.d0 - .15, s); return [p.x, RD.y0 + .14, p.z]; }, s => { const p = ring(RD.d1 + .7, s); return [p.x, RD.y1 + .2, p.z]; }, 1),
    new THREE.MeshLambertMaterial({map: roofTex, emissive: light === 'night' ? 0x1c222d : 0x000000}));
  grp.add(roof);

  /* ---------------- входы, главный вход, кромка крыши — одной сеткой ---------------- */
  { const parts = [], gs = gateS(DF);
    gs.forEach((s, i) => { const p = ring(DF + .25, s), c = ring(DF + 1.7, s), ry = Math.atan2(p.nx, p.nz), main = i === 4;
      parts.push(part(new THREE.BoxGeometry(main ? 15 : 5.2, main ? 5.6 : 4.2, .9), '#0b0f17', [p.x, main ? 2.8 : 2.1, p.z], [0, ry, 0]));
      if (!main) parts.push(part(new THREE.BoxGeometry(7, .35, 3.4), home, [c.x, 4.7, c.z], [0, ry, 0])); });
    // объём фасада: вертикальные рёбра-пилоны через каждые ~5 м (кроме мест под плакаты) и два выступающих пояса-галереи
    const POST = [[0, B0 + DF, 10.5], [0, -(B0 + DF), 10.5], [A0 + DF, -8, 8.5], [A0 + DF, 8, 8.5], [-(A0 + DF), 8, 8.5], [-(A0 + DF), -8, 8.5]];
    for (let j = 0, N = 64; j < N; j++) { const p = ring(DF + .55, (j + .5) / N); if (POST.some(([x, z, r]) => Math.hypot(p.x - x, p.z - z) < r)) continue;
      parts.push(part(new THREE.BoxGeometry(.55, YF - 1.2, 1.3), blend(P.wall, '#ffffff', .12), [p.x, (YF - 1.2) / 2, p.z], [0, Math.atan2(p.nx, p.nz), 0])); }
    const belt = (d0, d1, y, th, col) => { for (let j = 0, N = 96; j < N; j++) { const a0 = ring(d0, j / N), b0 = ring(d0, (j + 1) / N), a1 = ring(d1, j / N), b1 = ring(d1, (j + 1) / N), g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute([a0.x, y, a0.z, a1.x, y, a1.z, b1.x, y, b1.z, a0.x, y, a0.z, b1.x, y, b1.z, b0.x, y, b0.z,
          a1.x, y - th, a1.z, b1.x, y - th, b1.z, b1.x, y, b1.z, a1.x, y - th, a1.z, b1.x, y, b1.z, a1.x, y, a1.z], 3));
        const nx = (a1.nx + b1.nx) / 2, nz = (a1.nz + b1.nz) / 2; g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, nx, 0, nz, nx, 0, nz, nx, 0, nz, nx, 0, nz, nx, 0, nz, nx, 0, nz], 3));
        parts.push(part(g, col)); } };
    belt(DF, DF + 2.6, 5.4, .6, blend(P.wall, '#ffffff', .2)); belt(DF, DF + 1.5, YF * .845, .45, blend(P.wall, '#000000', .12));   // верхний пояс — выше плакатов
    // шатры фан-зоны (за дальними воротами), флаги у главного входа, автобусы команд и телевизионная передвижка у служебной стороны
    { const zt = -(B0 + DF + 13), cols = [home, '#f8fafc', away, home, '#f8fafc', away];
      cols.forEach((c, i) => { const x = (i - 2.5) * 9.5 + (i > 2 ? 6 : -6); parts.push(part(new THREE.ConeGeometry(3.6, 2.2, 4, 1, true), c, [x, 3.6, zt], [0, Math.PI / 4, 0]));
        for (const [dx, dz] of [[-2.4, -2.4], [2.4, -2.4], [2.4, 2.4], [-2.4, 2.4]]) parts.push(part(new THREE.BoxGeometry(.14, 2.5, .14), '#e5e7eb', [x + dx, 1.25, zt + dz])); });
      for (let i = 0; i < 8; i++) { const x = (i - 3.5) * 5.2, z = B0 + DF + 12.5, c = i % 2 ? '#f8fafc' : home;
        parts.push(part(new THREE.CylinderGeometry(.09, .09, 9, 4), '#cbd5e1', [x, 4.5, z])); parts.push(part(new THREE.PlaneGeometry(2.6, 1.6), c, [x + 1.35, 8.1, z], [0, .25, 0])); }
      const xb = -(A0 + DF + 7);
      for (const [z, c] of [[-9, home], [6, away]]) { parts.push(part(new THREE.BoxGeometry(2.6, 3.0, 11.5), c, [xb, 1.75, z])); parts.push(part(new THREE.BoxGeometry(2.65, .9, 10.6), '#0f172a', [xb, 2.35, z])); parts.push(part(new THREE.BoxGeometry(2.4, .12, 11), '#e5e7eb', [xb, 3.3, z])); }
      parts.push(part(new THREE.BoxGeometry(2.5, 2.9, 7.5), '#f1f5f9', [xb - 5, 1.65, 20])); parts.push(part(new THREE.CylinderGeometry(1.1, .2, .6, 8), '#cbd5e1', [xb - 5, 3.5, 21.5], [.5, 0, 0])); }
    const zc = B0 + DF;                                              // главный вход — со стороны, откуда взлетает дрон: широкий козырёк на колоннах, ступени
    parts.push(part(new THREE.BoxGeometry(19, .55, 7.5), home, [0, 6.4, zc + 3.6]));
    parts.push(part(new THREE.BoxGeometry(19.4, .2, 7.9), '#e5e7eb', [0, 6.78, zc + 3.6]));
    for (const x of [-8.6, -3, 3, 8.6]) parts.push(part(new THREE.CylinderGeometry(.3, .3, 6.2, 6), '#cbd5e1', [x, 3.1, zc + 6.6]));
    parts.push(part(new THREE.BoxGeometry(21, .3, 9), '#9aa3b2', [0, .1, zc + 4.4]));
    for (let j = 0, N = 120; j < N; j++) {                           // кромка крыши (вертикальная лента в цвете клуба)
      const a = ring(RD.d1 + .7, j / N), b = ring(RD.d1 + .7, (j + 1) / N), y1 = RD.y1 + .2, y0 = y1 - 1.5, g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute([a.x, y0, a.z, b.x, y0, b.z, b.x, y1, b.z, a.x, y0, a.z, b.x, y1, b.z, a.x, y1, a.z], 3));
      const nx = (a.nx + b.nx) / 2, nz = (a.nz + b.nz) / 2; g.setAttribute('normal', new THREE.Float32BufferAttribute([nx, 0, nz, nx, 0, nz, nx, 0, nz, nx, 0, nz, nx, 0, nz, nx, 0, nz], 3));
      parts.push(part(g, blend(home, '#0b0f17', .15))); }
    const m = new THREE.Mesh(merge(parts), new THREE.MeshLambertMaterial({vertexColors: true, side: THREE.DoubleSide, emissive: light === 'night' ? 0x2a2a2a : light === 'dusk' ? 0x161616 : 0x000000}));
    grp.add(m); }
  await pause();

  /* ---------------- плакаты на прямых сторонах фасада: шесть картинок 2D-сцены на одном холсте ---------------- */
  const PW = 480, PH = 270, pcv = document.createElement('canvas'); pcv.width = PW * 3; pcv.height = PH * 2;
  const ptex = new THREE.CanvasTexture(pcv); ptex.colorSpace = THREE.SRGBColorSpace; ptex.anisotropy = aniso; trash.push(ptex);
  const LIST = [[home, '«' + names[0] + '»', 'ДОМА МЫ СИЛЬНЕЕ', 0], ['#1d4ed8', 'ЛИГА ДРУЗЕЙ', 'СЕЗОН · КАЖДЫЙ МАТЧ ВЖИВУЮ'], ['#047857', 'ФАН-ЗОНА', 'ВХОД С ПЛОЩАДИ · ОТКРЫТО'],
    [away, '«' + names[1] + '»', 'ДОБРО ПОЖАЛОВАТЬ, ГОСТИ', 1], ['#b91c1c', 'ФУТБОЛ 7×7', 'ТАКТИКА · ЗАМЕНЫ · ХАРАКТЕР'], ['#7c3aed', 'ТАКТИКА РЕШАЕТ', 'ВЫБИРАЙ СХЕМУ В ПЕРЕРЫВЕ']];
  function drawPosters(crests) {
    const x = pcv.getContext('2d');
    LIST.forEach(([col, big, small, team], i) => {
      x.save(); x.translate((i % 3) * PW, Math.floor(i / 3) * PH); x.beginPath(); x.rect(0, 0, PW, PH); x.clip();
      const gr = x.createLinearGradient(0, 0, PW, PH); gr.addColorStop(0, blend(col, '#ffffff', .3)); gr.addColorStop(1, blend(col, '#000000', .25)); x.fillStyle = gr; x.fillRect(0, 0, PW, PH);
      x.fillStyle = 'rgba(255,255,255,.08)'; for (let k = -PH; k < PW; k += 46) { x.beginPath(); x.moveTo(k, PH); x.lineTo(k + PH, 0); x.lineTo(k + PH + 22, 0); x.lineTo(k + 22, PH); x.fill(); }
      let tx = PW / 2; const cr = team !== undefined && crests && crests[team];
      if (cr) { const h = 170, w = h * (cr.width || 1) / (cr.height || 1); x.drawImage(cr, 99 - w / 2, 50, w, h); tx = 330; }
      x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillStyle = '#fff'; x.shadowColor = 'rgba(0,0,0,.5)'; x.shadowBlur = 6;
      let fs = 84; x.font = `900 ${fs}px "Trebuchet MS",sans-serif`;
      while (x.measureText(big).width > (cr ? 280 : 450) && fs > 24) { fs -= 4; x.font = `900 ${fs}px "Trebuchet MS",sans-serif`; }
      x.fillText(big, tx, 118); x.font = `bold ${cr ? 18 : 24}px "Trebuchet MS",sans-serif`; x.fillStyle = 'rgba(255,255,255,.9)'; x.fillText(small, tx, 205);
      x.shadowBlur = 0; x.strokeStyle = '#0b1120'; x.lineWidth = 14; x.strokeRect(0, 0, PW, PH); x.strokeStyle = 'rgba(255,255,255,.7)'; x.lineWidth = 5; x.strokeRect(9, 9, PW - 18, PH - 18);
      x.restore();
    });
    ptex.needsUpdate = true;
  }
  drawPosters(null);
  if (typeof S !== 'undefined' && S && C.K3 && C.K3.crestImage) Promise.all(S.teams.map(t => t.crest ? C.K3.crestImage(t.crest).catch(() => null) : null)).then(a => { if (!dead && a.some(Boolean)) drawPosters(a); }).catch(() => {});
  { const pos = [], uv = [], idx = []; let vi = 0;
    const put = (cx, cz, nx, nz, w, i) => { const h = w * PH / PW, y0 = 8.2, rx = nz, rz = -nx, o = .22, c = i % 3, r = Math.floor(i / 3);
      for (const [sx, sy] of [[-1, 0], [1, 0], [1, 1], [-1, 1]]) { pos.push(cx + nx * o + rx * sx * w / 2, y0 + sy * h, cz + nz * o + rz * sx * w / 2); uv.push((c + (sx + 1) / 2) / 3, 1 - (r + 1 - sy) / 2); }
      idx.push(vi, vi + 1, vi + 2, vi, vi + 2, vi + 3); vi += 4; };
    put(0, B0 + DF, 0, 1, 17, 0); put(0, -(B0 + DF), 0, -1, 17, 3);
    put(A0 + DF, -8, 1, 0, 14, 1); put(A0 + DF, 8, 1, 0, 14, 4); put(-(A0 + DF), 8, -1, 0, 14, 2); put(-(A0 + DF), -8, -1, 0, 14, 5);
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
    const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({map: ptex, side: THREE.DoubleSide})); m.material.color.setScalar(light === 'day' ? .92 : light === 'dusk' ? .85 : .8); grp.add(m); }

  /* ---------------- деревья: два вида, каждый — одним вызовом (инстансы). Лиственное — крона из трёх сглаженных комьев разного размера
     (не «шарик на палочке»), ель — два яруса конусов. Цвет в вершинах темнеет книзу и к стволу (как тень внутри кроны); у каждого
     дерева свой оттенок, рост и поворот ---------------- */
  { const shade = (g, y0, y1, lo, hi, cx, cy, cz) => {             // сглаженные нормали от центра кома + затемнение книзу
      const q = g.index ? g.toNonIndexed() : g, P_ = q.attributes.position, n = P_.count, nor = new Float32Array(n * 3), col = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) { const x = P_.getX(i), y = P_.getY(i), z = P_.getZ(i), l = Math.hypot(x - cx, y - cy, z - cz) || 1;
        nor.set([(x - cx) / l, (y - cy) / l * .8 + .2, (z - cz) / l], i * 3); const k = lo + (hi - lo) * clamp((y - y0) / (y1 - y0), 0, 1); col.set([k, k, k], i * 3); }
      q.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); q.setAttribute('color', new THREE.BufferAttribute(col, 3)); for (const a of Object.keys(q.attributes)) if (!['position', 'normal', 'color'].includes(a)) q.deleteAttribute(a);
      return q; };
    const blob = (r, ry, x, y, z) => { const g = new THREE.IcosahedronGeometry(1, 0); g.rotateY(x * 7 + z * 3); g.scale(r, ry, r); g.translate(x, y, z); return shade(g, .9, 3.4, .4, .96, x, y - .3, z); };
    const trunk = (h, r) => part(new THREE.CylinderGeometry(r * .7, r, h, 5, 1, true), '#3a2a1e', [0, h / 2, 0]);
    const gD = merge([blob(1.0, .95, .12, 2.25, 0), blob(.8, .72, -.55, 1.8, .3), trunk(1.5, .15)]);
    const cone = (r, h, y) => { const g = new THREE.ConeGeometry(r, h, 7, 1, true); g.translate(0, y + h / 2, 0); return shade(g, .5, 3.9, .45, 1.0, 0, y, 0); };
    const gC = merge([cone(.95, 1.9, .55), cone(.68, 1.7, 1.75), trunk(.7, .12)]);
    const mk = (g, k, tint) => { const L = trees.filter(t => t.k === k); if (!L.length) return;
      const m = new THREE.InstancedMesh(g, new THREE.MeshLambertMaterial({vertexColors: true, emissive: light === 'night' ? 0x050f08 : 0x000000}), L.length);
      const o = new THREE.Object3D(), c = new THREE.Color();
      L.forEach((t, i) => { o.position.set(t.x, 0, t.z); o.rotation.y = t.c * 6.28; const w = t.s * (k ? .82 : 1) * (.85 + ((t.c * 7) % 1) * .3); o.scale.set(w, t.s * (k ? 1.25 : .9 + t.c * .3), w); o.updateMatrix(); m.setMatrixAt(i, o.matrix);
        const v = ((t.c * 13) % 1), au = sky !== 'snow' && v > .9 ? .5 : 0;        // изредка желтоватое дерево
        c.setRGB(P.tree[0] * (tint[0] + v * .1 + au * .3), P.tree[1] * (tint[1] + v * .16), P.tree[2] * (tint[2] + v * .08)); m.setColorAt(i, c); });
      m.instanceMatrix.needsUpdate = true; m.frustumCulled = false; grp.add(m); };
    mk(gD, 0, [.19, .30, .15]); mk(gC, 1, [.11, .23, .16]); }

  /* ---------------- огни фонарей (ночь, закат): точки одним вызовом ---------------- */
  if (lamps.length) {
    const gl = canvasTex(64, 64, g => { const r = g.createRadialGradient(32, 32, 0, 32, 32, 32); r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(.25, 'rgba(255,226,170,.6)'); r.addColorStop(1, 'rgba(255,214,150,0)'); g.fillStyle = r; g.fillRect(0, 0, 64, 64); });
    const pos = new Float32Array(lamps.length * 3); lamps.forEach(([x, z], i) => pos.set([x, 6, z], i * 3));
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const pts = new THREE.Points(g, new THREE.PointsMaterial({map: gl, color: 0xffe2b0, size: 7.5, sizeAttenuation: true, transparent: true, opacity: .95 * (light === 'dusk' ? .6 : 1), depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false}));
    pts.frustumCulled = false; pts.renderOrder = 4; grp.add(pts);
  }
  /* ---------------- машины: все одним вызовом (инстансы): стоят на парковках и едут по кольцевой и проспектам (положение — в update) ---------------- */
  const RM = (D_ROAD0 + D_ROAD1) / 2, RP = 2 * la + 2 * lb + 2 * Math.PI * (R0 + RM);
  const movers = [];
  for (let i = 0, n = lite ? 14 : 30; i < n; i++) movers.push({ring: 1, dir: i % 2 ? 1 : -1, s: (i + R() * .7) / n, v: (9 + R() * 4) / RP});
  for (let i = 0, n = lite ? 12 : 26; i < n; i++) movers.push({ax: i % 2, dir: i % 4 < 2 ? 1 : -1, u: R(), v: 11 + R() * 5});
  let carMesh = null, headPts = null; const _o = new THREE.Object3D(), NP = parked.length;
  { const body = new THREE.BoxGeometry(1.75, .75, 4.2); body.translate(0, .62, 0); const cab = new THREE.BoxGeometry(1.55, .6, 2.1); cab.translate(0, 1.28, -.15);
    const g = merge([part(body, '#ffffff'), part(cab, '#3b4658')]);
    carMesh = new THREE.InstancedMesh(g, new THREE.MeshLambertMaterial({vertexColors: true, emissive: light === 'night' ? 0x1b1b1b : 0x000000}), NP + movers.length);
    const c = new THREE.Color();
    parked.forEach((p, i) => { _o.position.set(p.x, 0, p.z); _o.rotation.y = p.a; _o.updateMatrix(); carMesh.setMatrixAt(i, _o.matrix); carMesh.setColorAt(i, c.set(CARC[Math.floor(R() * CARC.length)])); });
    movers.forEach((m, i) => carMesh.setColorAt(NP + i, c.set(CARC[Math.floor(R() * CARC.length)])));
    carMesh.frustumCulled = false; grp.add(carMesh);
    if (P.glow) { const pos = new Float32Array(movers.length * 3), hg = new THREE.BufferGeometry(); hg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      const gl = canvasTex(32, 32, g2 => { const r = g2.createRadialGradient(16, 16, 0, 16, 16, 16); r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(.4, 'rgba(255,244,214,.45)'); r.addColorStop(1, 'rgba(255,244,214,0)'); g2.fillStyle = r; g2.fillRect(0, 0, 32, 32); });
      headPts = new THREE.Points(hg, new THREE.PointsMaterial({map: gl, color: 0xfff4d6, size: 5.5, sizeAttenuation: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false}));
      headPts.frustumCulled = false; headPts.renderOrder = 4; grp.add(headPts); } }
  let lastUp = -1;
  function update(now) {                                             // машины едут: только пока округа видна; раз в 2 кадра хватает
    if (now - lastUp < 30) return; const t = now / 1000; lastUp = now;
    const E = GI / 2 - 4;
    movers.forEach((m, i) => { let x, z, a;
      if (m.ring) { const s = (((m.s + m.dir * m.v * t) % 1) + 1) % 1, p = ring(RM - m.dir * 2.7, s); x = p.x; z = p.z; a = Math.atan2(-p.nz * m.dir, p.nx * m.dir); }
      else { const span = 2 * E - 2 * ((m.ax ? A0 : B0) + D_WALK + 6); let u = (((m.u + m.dir * m.v * t / span) % 1) + 1) % 1; u = u * span; const half = span / 2, edge = (m.ax ? A0 : B0) + D_WALK + 6;
        const w = u < half ? -(edge + half - u) : edge + (u - half), ln = m.dir * 2.9;   // едут по обе стороны от стадиона, у кольцевой «уходят» на неё
        if (m.ax) { x = w; z = ln; a = m.dir > 0 ? Math.PI / 2 : -Math.PI / 2; } else { x = -ln; z = w; a = m.dir > 0 ? 0 : Math.PI; } }
      _o.position.set(x, 0, z); _o.rotation.y = a; _o.updateMatrix(); carMesh.setMatrixAt(NP + i, _o.matrix);
      if (headPts) headPts.geometry.attributes.position.setXYZ(i, x + Math.sin(a) * 2.6, .8, z + Math.cos(a) * 2.6); });
    carMesh.instanceMatrix.needsUpdate = true; if (headPts) headPts.geometry.attributes.position.needsUpdate = true;
  }
  update(performance.now());

  /* ---------------- люди на площади: точки в цветах клубов, одним вызовом ---------------- */
  { const pos = new Float32Array(people.length * 3), col = new Float32Array(people.length * 3), c = new THREE.Color(), dim = light === 'night' ? .55 : light === 'dusk' ? .8 : 1;
    people.forEach(([x, z, r], i) => { pos.set([x, 1.1, z], i * 3); c.set(r < .5 ? home : r < .68 ? away : r < .85 ? '#f1f5f9' : '#1f2937').multiplyScalar(dim); col.set([c.r, c.g, c.b], i * 3); });
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const dot = canvasTex(16, 16, g2 => { g2.fillStyle = '#fff'; g2.beginPath(); g2.arc(8, 8, 6.5, 0, 7); g2.fill(); });
    const pts = new THREE.Points(g, new THREE.PointsMaterial({map: dot, vertexColors: true, size: 1.5, sizeAttenuation: true, alphaTest: .5})); pts.frustumCulled = false; grp.add(pts); }

  /* ---------------- лучи прожекторов в воздухе (ночь и закат): четыре светлых конуса от мачт к полю, одним вызовом ---------------- */
  if (P.glow && stad.glows && stad.glows.length) {
    const gs = [];
    for (let m = 0; m < 4; m++) { const a = stad.glows[m * 8 + 3].position, top = V(a.x, a.y, a.z), tgt = V(a.x * .22, 0, a.z * .22), L = top.distanceTo(tgt);
      const g = new THREE.ConeGeometry(15, L, 14, 1, true); g.translate(0, -L / 2, 0); g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0, -1, 0), tgt.clone().sub(top).normalize())); g.translate(top.x, top.y, top.z); gs.push(part(g, '#ffffff')); }
    const beams = new THREE.Mesh(merge(gs), new THREE.MeshBasicMaterial({color: 0xfff3d2, transparent: true, opacity: .05 * P.glow, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false, toneMapped: false}));
    beams.renderOrder = 6; grp.add(beams);
  }

  /* ---------------- свечение прожекторов на мачтах — одним вызовом (у стадиона это 32 отдельных пятна; в облёте они выключены) ---------------- */
  if (stad.glows && stad.glows.length && stad.glows[0].scale.x > .1) {
    const gl = canvasTex(64, 64, g => { const r = g.createRadialGradient(32, 32, 0, 32, 32, 32); r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(.22, 'rgba(255,248,225,.55)'); r.addColorStop(1, 'rgba(255,240,210,0)'); g.fillStyle = r; g.fillRect(0, 0, 64, 64); });
    const pos = new Float32Array(stad.glows.length * 3); stad.glows.forEach((sp, i) => pos.set([sp.position.x, sp.position.y, sp.position.z], i * 3));
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const pts = new THREE.Points(g, new THREE.PointsMaterial({map: gl, color: 0xfff6dc, size: stad.glows[0].scale.x * 1.15, sizeAttenuation: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, fog: false}));
    pts.frustumCulled = false; pts.renderOrder = 5; grp.add(pts);
  }
  await pause();
  for (const t of trash) try { renderer.initTexture(t); } catch (e) {}   // картинки — в видеокарту заранее, не в кадре взлёта

  let tris = 0;
  grp.traverse(o => { if (o.isMesh) { const g = o.geometry, n = (g.index ? g.index.count : g.attributes.position.count) / 3; tris += n * (o.isInstancedMesh ? o.count : 1); } });
  return {
    grp, update, info: {cars: NP + movers.length, people: people.length, ms: Math.round(work + performance.now() - tw), tris: Math.round(tris), calls: grp.children.length, trees: trees.length, lamps: lamps.length, ground: NI},
    show(v) { if (grp.visible === v) return; grp.visible = v; if (stad.ground0) stad.ground0.visible = !v; },
    dispose() { dead = true; if (stad.ground0) stad.ground0.visible = true; scene.remove(grp);
      grp.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); }); for (const t of trash) t.dispose(); },
  };
}
