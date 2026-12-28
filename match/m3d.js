/* Шаг 6: 3D-рендерер матча (прототип) — «второй рисовальщик» поверх той же логики сцены webapp/match.
   Ничего не считает сам: каждый кадр читает то же состояние, что рисует 2D (players/gone или запись повтора, ball, ref,
   holder, focus, cards, fx, cam — камера-режиссёр, replay, jump/wave — трибуны, S — счёт, свет, погода) и показывает его в 3D.
   Поле — в метрах: 1 единица 2D = K м (ширина между линиями 548 ед. = 25 м), высота мяча — HK м на единицу.
   Параметры: ?3d=0 — 2D; ?cmp=1 — оба; ?tier=2|1 — качество задано; ?pr=… — потолок pixelRatio; ?crowd=a|b|c — вариант
   трибун; ?models=all|lite — 14 разных моделей или по 4 на команду; ?fps=1 — счётчик; ?clubs=1 — клубы шага 3 в демо;
   ?shot=wide|stands|near — замороженная камера для картинок. Отладка — window.__m3. */
import {MODELS_URL} from '../3d/config.js';   // адрес папки моделей — одна настройка для всех 3D-сцен
const M = window.M3D;
const Q = new URLSearchParams(location.search);
const $ = id => document.getElementById(id);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), lerp = (a, b, t) => a + (b - a) * t;
const sm01 = x => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };
/* шаг 6з (проба): ?field=1…1,5 — поле больше во столько раз (по умолчанию 1 — ровно как было). Меняется только перевод единиц
   логики в метры (K) и то, что в 3D задано размерами поля: чаша трибун, мачты, газон, тени, туман, дождь, общие планы камеры
   (тот же охват поля в кадре). Тела, мяч, пороги касаний и разведения — настоящие (метры), не масштабируются.
   Высота ворот и полёта мяча (HK) по умолчанию не растёт: «над перекладиной» логики — это высота мяча в тех же единицах, что
   перекладина, а удары головой/через себя — на высоте тела; ?fh=1…1,25 — поднять ворота и полёт мяча вместе (для пробы). */
const FS = clamp(Number(Q.get('field')) || 1, 1, 1.5), FHK = clamp(Number(Q.get('fh')) || 1, 1, 1.25);
const K0 = 25 / 548, K = K0 * FS, HK = 0.0714 * FHK;     // м на единицу поля и на единицу высоты мяча
const DX = 274 * (K - K0), DZ = 394 * (K - K0);          // на сколько метров дальше бровка и лицевая, чем при масштабе 1
const FW = 600, FH = 840;                                // логическое поле 2D (W, H)
const X3 = x => (x - FW / 2) * K, Z3 = y => (y - FH / 2) * K;
const msg = t => { const e = $('m3msg'); e.textContent = t || ''; e.classList.toggle('on', !!t); };
const STAT = window.__m3 = {phase: 'boot', err: null, t0: performance.now()};
/* шаг 6к: метки этапов загрузки (мс от начала страницы) — для замера «первого кадра»: __m3.marks */
const mark = n => { (STAT.marks || (STAT.marks = {}))[n] = Math.round(performance.now()); };
/* шаг 6к: файлы, которые нужны всегда (движения), запрашиваются в самом начале, а не после постройки стадиона; модели — как
   только известны клубы. Обещание отдаётся один раз (повтор после ошибки — новым запросом). */
const PF = {};
function fetchBuf(u, json) {
  const k = (json ? 'j:' : 'b:') + u;
  if (PF[k]) { const p = PF[k]; delete PF[k]; return p; }
  return netGet(u).then(r => { if (!r.ok) throw new Error(u + ' HTTP ' + r.status); return json ? r.json() : r.arrayBuffer(); });
}
function prefetchBuf(u, json) { const p = fetchBuf(u, json); p.catch(() => {}); PF[(json ? 'j:' : 'b:') + u] = p; }
/* 28.12: один сорвавшийся файл (связь в телефоне моргнула) — и матч навсегда уходил в 2D. Теперь файл просят ещё дважды: через 0,6 и 1,8 с. */
const netGet = M3D.net = (u, n) => window.fetch(u).catch(e => { if (n > 1) throw e; return new Promise(r => setTimeout(r, n ? 1800 : 600)).then(() => netGet(u, (n || 0) + 1)); });
function prefetch() {
  prefetchBuf('moves_m3.json', true); prefetchBuf('moves_m3.bin', false);
  if (Q.get('mz') !== '0') import('../3d/decoders/meshopt_decoder.module.js').catch(() => {});
}

/* шаг 6п: ?brk=1 — «матч сразу с перерывом» (ТОЛЬКО демо, для показа облёта дрона без ожидания полтайма; работает и в 2D: ?3d=0&brk=1).
   Вторая минута демо подменяется свистком на перерыв (?half=сек, по умолчанию 45), минуты демо до конца перерыва пропускаются,
   дальше демо идёт как обычно. ?brk=2 — то же и открыта панель решений перерыва (только вид: так сцену видит менеджер). */
if (Q.get('brk') && typeof ROOM !== 'undefined' && !ROOM && typeof onTick === 'function') {
  const HS = Number(Q.get('half')) || 45, on0 = window.onTick; let st = 0, until = 0;
  window.onTick = m => {
    const now = performance.now();
    if (st === 0 && m.state && m.state.minute >= (Number(Q.get('brkat')) || 2) && m.state.phase === 'play') {   // ?brkat=минута — перерыв не со второй минуты, а позже
      st = 1; until = now + HS * 1000;
      m = Object.assign({}, m, {state: Object.assign({}, m.state, {phase: 'half', left: HS}), acts: [{a: 'whistle', w: 'half'}], feed: [{m: m.state.minute, c: 'Демо: перерыв сразу — дрон облетает стадион.'}]});
      if (Q.get('brk') === '2' && typeof onMine === 'function') setTimeout(() => { try { onMine({type: 'mine', open: true, wid: 'brk', kind: 'half', title: 'Перерыв', left: HS - 2, t: 0, formation: '2-2-2', formations: ['2-2-2', '3-2-1', '2-3-1', '3-1-2'],
        tactic: 'balance', tactics: [{k: 'balance', title: '⚖️ Баланс'}, {k: 'press', title: '🔥 Прессинг'}, {k: 'def', title: '🛡 Оборона'}, {k: 'counter', title: '⚡ Контратака'}], mood: 'обычный', field: [],
        bench: [{s: 8, n: 14, nm: 'Петров', pw: 100}, {s: 9, n: 17, nm: 'Титов', pw: 100}, {s: 10, n: 21, nm: 'Орлов', pw: 100}], orders: [], speeches: [], edge: 0, rush: {active: false, left: 1, allowed: true, until: 0}}); } catch (e) { console.warn('[демо] панель перерыва', e); } }, 2000);
    } else if (st === 1) {
      if (now < until) return;
      st = 2; if (Q.get('brk') === '2' && typeof onMine === 'function') try { onMine({type: 'mine', t: 0, open: false}); } catch (e) {}
    }
    on0(m);
  };
}
if (M.want) boot().catch(e => fail('ошибка 3D: ' + (e && e.message || e)));

function fail(why) {                                      // запасной путь: 2D-сцена как была
  STAT.err = why; STAT.phase = 'fallback';
  try { if (M.exitFS) M.exitFS(); if (M.onFail) M.onFail(why); } catch (e) {}   // игра: кнопка «3D» гаснет, выбор не запоминается
  console.warn('[3D] ' + why + ' — показываем 2D');
  M.on = false; M.render = () => {};
  document.body.classList.remove('m3d', 'm3cmp');
  msg(''); const n = $('note'); if (n && /3D/.test(why)) { n.textContent = '3D недоступно — показываем 2D'; n.classList.add('on'); setTimeout(() => n.classList.remove('on'), 3500); }
}

async function boot() {
  /* шаг 6к: проверка WebGL — сразу на холсте сцены и с теми же настройками, что у three.js: этот же контекст и идёт в работу
     (раньше проверочный контекст на отдельном холсте выбрасывался и создавался второй — лишняя инициализация видеокарты) */
  const GLA = {alpha: true, depth: true, stencil: false, antialias: true, premultipliedAlpha: true, preserveDrawingBuffer: false, powerPreference: 'high-performance', failIfMajorPerformanceCaveat: false};
  const probe = Q.get('gl6k') === '0' ? document.createElement('canvas') : $('c3');
  const gl0 = Q.get('nogl') === '1' ? null : probe.getContext('webgl2', GLA) || probe.getContext('webgl', GLA);
  if (!gl0) return fail('нет WebGL');
  mark('gl');
  msg('Загружаем 3D-стадион…');
  const timer = setTimeout(() => { if (STAT.phase !== 'run') fail('3D грузится слишком долго'); }, Number(Q.get('bootms')) || 25000);
  mark('boot');
  /* шаг 6к: всё, что не зависит друг от друга, — сразу и параллельно (раньше — цепочкой: three → данные клубов → стадион →
     дополнения → движения → декодер → модели); ?par6k=0 — как было */
  const PAR = Q.get('par6k') !== '0';
  const pThree = Promise.all([import('three'), import('three/addons/loaders/GLTFLoader.js'),
    import('three/addons/utils/SkeletonUtils.js'), import('../3d/kit3d.js')]);
  const pKD = netGet(new URL('../3d/kit3d_game.js', import.meta.url)).then(r => r.text());
  const pMods = PAR ? Promise.all([import('./m3d_stadium.js'), import('./m3d_extras.js'), import('./m3d_anim.js')]) : null;
  if (pMods) pMods.catch(() => {});
  if (PAR) prefetch();
  const [THREE, {GLTFLoader}, SU, K3] = await pThree; mark('three');
  // данные клубов шага 3 (эмблемы и формы игры) — в своей области: у страницы матча свои глобальные имена
  const kd = await pKD;
  const KG = new Function(kd + '\n;return {KIT3D_DATA, crestSvg};')();
  window.crestSvg = KG.crestSvg;
  const [ST, EXM, A] = pMods ? await pMods : [await import('./m3d_stadium.js'), await import('./m3d_extras.js'), await import('./m3d_anim.js')];
  mark('modules');
  const ctx = {gl0: Q.get('gl6k') === '0' ? null : gl0, THREE, GLTFLoader, SU, K3, KD: KG.KIT3D_DATA, Q, K, HK, FS, FHK, DX, DZ, X3, Z3, FW, FH, clamp, lerp, sm01, STAT, STATQ: Q.get('stat') === '1', PAR, fetchBuf: PAR ? fetchBuf : null};
  STAT.field = {FS, FHK, K, HK, DX, DZ};
  const R = await start(ctx, ST, A, EXM);
  clearTimeout(timer);
  return R;
}

async function start(C, ST, A, EXM) {
  const {THREE, K3} = C, V = (x, y, z) => new THREE.Vector3(x, y, z);
  const cv3 = $('c3'), wrap = $('pitchwrap');
  const renderer = new THREE.WebGLRenderer({canvas: cv3, context: C.gl0 || undefined, antialias: true, powerPreference: 'high-performance', stencil: false});
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.info.autoReset = false;
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(34, 1, .3, 700);
  C.renderer = renderer; C.scene = scene; C.camera = camera;
  /* шаг 6к: собрать шейдеры сцены и дождаться готовности, не останавливая страницу. Как renderer.compileAsync, но проверка готовности —
     раз в 50 мс и по программам (их ~35, а материалов ~100); у three.js — каждые 10 мс по каждому материалу: это синхронные запросы
     к видеокарте, на медленном телефоне они сами съедали секунды. Нет KHR_parallel_shader_compile — сразу дальше (как было). */
  C.compileWait = async (sc, cam, target) => {
    const mats = renderer.compile(sc, cam, target || null);
    if (!renderer.extensions.get('KHR_parallel_shader_compile')) return;
    const progs = [...new Set([...mats].map(m => renderer.properties.get(m).currentProgram).filter(Boolean))];
    for (let i = 0, t0 = performance.now(); i < progs.length && performance.now() - t0 < 10000;) {
      if (progs[i].isReady()) { i++; continue; }
      await new Promise(r => setTimeout(r, 50));
    }
  };

  /* ---------------- качество: tier 2 — полное (pixelRatio экрана до 3, тени 2048, вся толпа, свечение прожекторов),
     tier 1 — облегчённое (pixelRatio до 1,5, тень 1024, без ближних фигур толпы и скамеек), ниже — уход на 2D ---------------- */
  const dpr = window.devicePixelRatio || 1, PRQ = Number(Q.get('pr')) || 0;
  const Qt = {tier: Q.get('tier') ? clamp(+Q.get('tier'), 1, 2) : 2, fixed: !!Q.get('tier'), pr: Math.min(dpr, PRQ || 2.5),   // шаг 6ж: потолок 2,5 (на ×3 разница не видна, а кадров на телефоне больше)
    buf: [], checkAt: 0, drops: 0};
  C.Qt = Qt;
  function applyPR() { renderer.setPixelRatio(Qt.tier < 2 ? Math.min(Qt.pr, 1.5) : Qt.pr); if (C.size) renderer.setSize(C.size[0], C.size[1], false); }
  /* шаг 6к: автоматическое качество — ступени. 0 «полное» (pixelRatio до 2,5, тень 2048, тень каждый кадр);
     1 «среднее» (pixelRatio до 2, тень 1024, на общем плане тень обновляется через кадр); 2 «облегчённое» (tier 1: pixelRatio 1,5,
     без людей на скамейках, все болельщики — простые картинки, поза и взгляд через кадр); 3 — облегчённое с pixelRatio 1,25; дальше — 2D.
     Решение — по окну не короче 2 с и 12 кадров, по «типичному» кадру: середина (медиана) интервалов, так что редкие паузы
     загрузки (сборка шейдера, догрузка модели, сборщик мусора) не считаются; снижаем, только если медленно два окна подряд; первые 2,5 с после старта, 1,5 с после смены
     ступени, новой фигуры или перерыва в рисовании (окно пенальти) не считаются вовсе. Медленно из-за процессора (сам кадр 3D
     дольше 75 % интервала, кадр дольше 25 мс) — сразу «облегчённое» (оно снимает работу процессора, разрешение не помогло бы). Ступень не помогла
     (кадр быстрее меньше чем на 6 %) — прежняя возвращается и ниже по видеокарте не идём: так бывает, когда кадры ограничены
     сверху (энергосбережение iPhone — 30 к/с). ?q6k=0 — прежнее автоснижение. Журнал — __m3.C.Qt.log. */
  const PRMAX = Qt.pr;
  const LV = [{t: 2, pr: PRMAX, sh: 2048}, {t: 2, pr: Math.min(PRMAX, 2), sh: 1024}, {t: 1, pr: Math.min(PRMAX, 1.5), sh: 1024}, {t: 1, pr: Math.min(PRMAX, 1.25), sh: 1024}];
  /* шаг 6о: телефон (мобильный браузер, или палец вместо мыши на узком экране) — старт не с «полного», а со «среднего» (ступень 1:
     pixelRatio ≤ 2, тень проще; на общем плане фигуры без тени из карты — пятно под ногами, дальние фигуры упрощены). ?phone=1|0 — задать.
     Новое автокачество (?q6o=0 — как в шаге 6к): потолок кадров устройства оценивается по самым быстрым кадрам (30 — энергосбережение
     iPhone, 60, 120), цель — 87 % потолка (30 → 26, 60 → 52; при 120 — 55); судим по средним к/с окна без пауз загрузки (≥ 0,25 с),
     а не по середине интервалов: при потолке 30 интервалы — 33 или 67 мс, середина «не видела» 22 к/с. Ступень не помогла — возврат
     и пауза 30 → 60 → 120 с (раньше — навсегда). Есть возврат вверх: 8 спокойных окон подряд — ступень выше; не удержалась — назад, и эта
     ступень больше не пробуется (качание туда-сюда невозможно). */
  const PHONE = Q.get('phone') !== null ? Q.get('phone') === '1' : /iPhone|iPod|Android.*Mobile/i.test(navigator.userAgent)
    || (matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) <= 600);
  const Q6O = Q.get('q6o') !== '0';
  C.PHONE = PHONE; C.Q6O = Q6O;
  Object.assign(Qt, {lvl: Qt.tier < 2 ? 2 : 0, win: [], winT0: 0, calm: performance.now() + 2500, tried: null, stopGpu: false, slow: 0, slowW: 0, capIv: 0, log: [],
    lvl0: 0, ceilH: [], ceil: 0, goodW: 0, hold: 0, back: 30000, upBan: new Set(), probed: false});
  C.calm = ms => { Qt.calm = Math.max(Qt.calm, performance.now() + ms); Qt.win.length = 0; };
  function setLevel(i, why, typ) {
    const L = LV[i], was = Qt.lvl; Qt.lvl = i;
    if (Qt.tier !== L.t) { Qt.tier = L.t; stad.setTier(L.t); }
    if (stad.setShadowSize) stad.setShadowSize(L.sh);
    Qt.pr = L.pr; applyPR();
    Qt.log.push({t: Math.round(performance.now()), from: was, to: i, why, typ: typ && +typ.toFixed(1)});
    C.calm(1500);
  }
  C.setLevel = setLevel;                                          // для проверок и картинок
  const penBusy = () => (typeof pen !== 'undefined' && pen && pen.open) || (typeof penFrame !== 'undefined' && penFrame && !(typeof penReady !== 'undefined' && penReady));
  function qualityTick(now, cpu) { if (Q6O) qualityTick6o(now, cpu); else qualityTick6k(now, cpu); }
  function qualityTick6o(now, cpu) {
    if (Qt.fixed) return;
    if (Qt.gap > 500) C.calm(1500);                               // долго не рисовали (окно пенальти, вкладка скрыта) — заново
    if (penBusy()) C.calm(2500);                                  // окно пенальти грузится или открыто — не повод менять качество матча
    if (now < Qt.calm || !(Qt.gap > 0)) return;
    if (!Qt.win.length) Qt.winT0 = now;
    Qt.win.push([Qt.gap, cpu]);
    const n = Qt.win.length;
    if (!((now - Qt.winT0 >= 2000 && n >= 12) || n >= 150)) return;
    const iv = Qt.win.map(x => x[0]).sort((a, b) => a - b), cp = Qt.win.map(x => x[1]).sort((a, b) => a - b);
    Qt.win.length = 0;
    const ok = iv.filter(x => x < 250);                           // паузы загрузки (сборка шейдера, догрузка, сборщик мусора) не считаются
    if (ok.length < n * .7) return;                               // окно почти из одних пауз — не судим
    const mean = ok.reduce((a, b) => a + b, 0) / ok.length, fps = 1000 / mean;
    // потолок — по четверти самых быстрых кадров окна (единичные «быстрые» кадры от дрожания часов его не поднимают); из трёх последних окон — среднее по порядку
    const fastFps = 1000 / ok[Math.floor(ok.length * .25)], cpuTyp = cp[Math.floor(n / 2)];
    Qt.ceilH.push(fastFps > 90 ? 120 : fastFps > 42 ? 60 : 30); if (Qt.ceilH.length > 3) Qt.ceilH.shift();
    const ceil = Qt.ceil = [...Qt.ceilH].sort((a, b) => a - b)[Math.floor(Qt.ceilH.length / 2)], target = ceil >= 90 ? 55 : ceil * .87;
    const cpuBound = cpuTyp > mean * .75 && mean > 25, last = LV.length - 1;
    Qt.last = {fps: +fps.toFixed(1), ceil, target: +target.toFixed(1), cpuTyp: +cpuTyp.toFixed(1), n, lvl: Qt.lvl, big: iv.slice(-6).map(Math.round)};
    (Qt.hist || (Qt.hist = [])).push(Qt.last); if (Qt.hist.length > 40) Qt.hist.shift();   // для проверок: последние окна
    if (Qt.tried) {                                               // помогла ли прошлая ступень
      const T = Qt.tried; Qt.tried = null;
      // вверх: держится, только если кадры почти у потолка (93 %), а не просто выше цели; иначе — назад, и эта ступень больше не пробуется
      if (T.up) { if (fps < Math.max(target, ceil * (ceil >= 90 ? .5 : .93))) { Qt.upBan.add(Qt.lvl); setLevel(T.from, 'вверх не удержалось', fps); } else Qt.viaUp = Qt.lvl; return; }
      // проба: стало заметно быстрее — значит, это не предел 30, а нехватка сил: ступень оставляем
      if (T.probe) { if (fps > 36 || fps > T.fps * 1.1) { Qt.ceilH.length = 0; return; } setLevel(T.from, 'потолок 30 — проба не нужна', fps); return; }
      if (!(fps >= T.fps * 1.06 || fps >= target)) { Qt.hold = now + Qt.back; Qt.back = Math.min(Qt.back * 2, 120000); setLevel(T.from, 'не помогло', fps); return; }
      Qt.back = 30000;
    }
    if (fps >= target) {
      Qt.slowW = 0; Qt.slow = 0;
      // спокойно: кадры у потолка и процессор не загружен — через 8 окон (~16 с) пробуем ступень выше (не выше стартовой и не запрещённую)
      if (fps >= ceil * (ceil >= 90 ? .5 : .95) && cpuTyp < mean * .5) Qt.goodW++; else Qt.goodW = 0;
      if (Qt.goodW >= 8 && Qt.lvl > Qt.lvl0 && !Qt.upBan.has(Qt.lvl - 1) && now > Qt.hold) {
        Qt.goodW = 0; Qt.tried = {up: true, from: Qt.lvl}; setLevel(Qt.lvl - 1, 'вверх', fps); return; }
      // потолок выглядит как 30 — один раз проверяем, не 60 ли это на самом деле (устройство просто не успевает к 60);
      // на телефоне не пробуем: там 30 — это энергосбережение, проба только смазала бы картинку на 3–4 с
      if (ceil === 30 && !Qt.probed && Qt.lvl < last && now > Qt.hold && !PHONE) { Qt.probed = true; Qt.tried = {probe: true, from: Qt.lvl, fps}; setLevel(Qt.lvl + 1, 'проба: 30 или 60', fps); }
      return;
    }
    Qt.goodW = 0;
    if (++Qt.slowW < 2) return;                                   // медленно — только если так два окна подряд (≥ 4 с)
    Qt.slowW = 0;
    if (Qt.lvl >= last || (now < Qt.hold && !cpuBound)) {
      if (Qt.lvl >= last && fps < Math.min(24, target * .77) && ++Qt.slow >= 3 && Q.get('keep3d') !== '1') fail('мало кадров в 3D');
      return;
    }
    let to = Qt.lvl + 1;
    if (cpuBound) to = Math.max(to, 2);                           // процессор не успевает — сразу «облегчённое» (разрешение не помогло бы)
    if (fps < target * .6) to = Math.max(to, Math.min(last, Qt.lvl + 2));
    if (Qt.viaUp === Qt.lvl) Qt.upBan.add(Qt.lvl);                // на эту ступень поднимались сами и снова медленно — больше на неё не поднимаемся
    Qt.viaUp = -1;
    Qt.tried = {from: Qt.lvl, fps};
    setLevel(Math.min(last, to), cpuBound ? 'процессор' : 'видеокарта', fps);
  }
  function qualityTick6k(now, cpu) {
    if (Qt.fixed) return;
    if (Qt.gap > 500) C.calm(1500);                               // долго не рисовали (окно пенальти, вкладка скрыта) — заново
    if ((typeof pen !== 'undefined' && pen && pen.open) || (typeof penFrame !== 'undefined' && penFrame && !(typeof penReady !== 'undefined' && penReady))) C.calm(2500);   // окно пенальти грузится или открыто — его загрузка не повод снижать качество матча
    if (now < Qt.calm || !(Qt.gap > 0)) return;
    if (!Qt.win.length) Qt.winT0 = now;
    Qt.win.push([Qt.gap, cpu]);
    const n = Qt.win.length;
    if (!((now - Qt.winT0 >= 2000 && n >= 12) || n >= 150)) return;
    const iv = Qt.win.map(x => x[0]).sort((a, b) => a - b), cp = Qt.win.map(x => x[1]).sort((a, b) => a - b);
    const typ = iv[Math.floor(n / 2)], cpuTyp = cp[Math.floor(n / 2)];   // середина окна: редкие длинные кадры (паузы) её не сдвигают
    Qt.win.length = 0; Qt.last = {typ, cpuTyp, n};
    if (Qt.tried) {                                                 // помогла ли прошлая ступень
      const T = Qt.tried; Qt.tried = null;
      if (T.gpu && typ > T.typ * .94) { Qt.stopGpu = true; Qt.capIv = T.typ; setLevel(T.from, 'не помогло', typ); return; }
    }
    // медленно — только если так два окна подряд (≥ 4 с): короткая нагрузка (другая вкладка, сборщик мусора, загрузка) не снижает качество.
    // Кадры ограничены сверху (ступень не помогла) — меряем относительно этого предела, а не 60 к/с.
    const lim = Qt.capIv ? Math.max(19.5, Qt.capIv * 1.15) : 19.5;
    if (typ <= lim) { Qt.slow = 0; Qt.slowW = 0; return; }
    if (++Qt.slowW < 2) return;
    Qt.slowW = 0;
    const cpuBound = cpuTyp > typ * .75, last = LV.length - 1;
    if (Qt.lvl >= last || (Qt.stopGpu && !cpuBound)) {
      if (typ > 40 && ++Qt.slow >= 3 && Q.get('keep3d') !== '1') fail('мало кадров в 3D');
      return;
    }
    let to = Qt.lvl + 1;
    if (cpuBound && typ > 25) to = Math.max(to, 2);                // процессор не успевает заметно — сразу «облегчённое»
    if (typ > 40) to = Math.max(to, Math.min(last, Qt.lvl + 2));
    Qt.tried = {from: Qt.lvl, typ, gpu: !cpuBound && to - Qt.lvl === 1 && LV[to].t === LV[Qt.lvl].t};
    setLevel(to, cpuBound ? 'процессор' : 'видеокарта', typ);
  }

  /* шаг 6о: упрощённые сетки (LOD) для мелких фигур: тот же набор вершин (кожа, кости, форма — те же), меньше треугольников —
     упрощение meshoptimizer (матч3d/meshopt_simplifier.module.js, 55 КБ, MIT) прямо в браузере, один раз на модель (несколько мс).
     Дальние игроки, судьи, тренеры (дальше 26 м от камеры) — на ступени 1 и ниже; стюарды и фотографы — всегда на ступени ≥ 1.
     ?lod6o=0 — без упрощения. Нет модуля — всё как было. */
  const LOD6O = Q6O && Q.get('lod6o') !== '0';
  let SIMP = null;
  if (LOD6O) import('./meshopt_simplifier.module.js').then(async m => { await m.MeshoptSimplifier.ready; SIMP = m.MeshoptSimplifier; })
    .catch(e => console.warn('[3D] нет упрощения моделей — фигуры полные', e));
  const lodCache = new WeakMap();
  C.lodGeo = (g, ratio = .3, err = .02) => {
    if (!SIMP || !g.index || g.groups.length > 1) return null;
    let r = lodCache.get(g); if (r !== undefined) return r;
    r = null;
    try {
      const pa = g.attributes.position, n = pa.count, pos = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) { pos[i * 3] = pa.getX(i); pos[i * 3 + 1] = pa.getY(i); pos[i * 3 + 2] = pa.getZ(i); }
      const idx = new Uint32Array(g.index.array), tgt = Math.floor(idx.length * ratio / 3) * 3;
      const [out] = SIMP.simplify(idx, pos, 3, tgt, err, []);
      if (out.length && out.length < idx.length * .8) {
        r = new THREE.BufferGeometry();
        for (const [k, a] of Object.entries(g.attributes)) r.setAttribute(k, a);
        for (const k in g.morphAttributes) r.morphAttributes[k] = g.morphAttributes[k];
        r.morphTargetsRelative = g.morphTargetsRelative;
        r.setIndex(new THREE.BufferAttribute(n < 65536 ? new Uint16Array(out) : out, 1));
        r.boundingSphere = g.boundingSphere; r.boundingBox = g.boundingBox;
        STAT.lod = STAT.lod || {n: 0, from: 0, to: 0}; STAT.lod.n++; STAT.lod.from += idx.length / 3; STAT.lod.to += out.length / 3;
      }
    } catch (e) { console.warn('[3D] упрощение модели', e); }
    lodCache.set(g, r); return r;
  };
  C.lodOn = () => LOD6O && !!SIMP && Qt.lvl >= 1;

  /* шаг 6к: движения, декодер и файлы моделей запрашиваются ДО постройки стадиона (сеть идёт, пока строится стадион) */
  const pMoves = C.PAR ? A.loadMoves(C, 'moves_m3.json', 'moves_m3.bin') : null; if (pMoves) pMoves.catch(() => {});
  const DIR_Z = MODELS_URL, DIR_0 = MODELS_URL;   // в игре лежат только сжатые модели (webapp/3d/models); не загрузились — fail() → 2D
  let MZ = Q.get('mz') !== '0';
  const pDec = MZ && C.PAR ? import('../3d/decoders/meshopt_decoder.module.js').then(async m => { await m.MeshoptDecoder.ready; return m.MeshoptDecoder; }) : null;
  if (pDec) pDec.catch(() => {});
  // какие модели: клубы шага 3 (eng1 — хозяева, ger2 — гости, fra1 — судья и тренеры); ?models=lite — 4 на команду
  const LITE = Q.get('models') === 'lite';
  const CL = [C.KD.clubs.find(c => c.key === 'eng1'), C.KD.clubs.find(c => c.key === 'ger2')], REFC = C.KD.clubs.find(c => c.key === 'fra1');
  const modelOf = (t, idx) => { const pl = CL[t].players; let i = clamp(idx, 0, pl.length - 1); if (LITE) i = i === 0 ? 0 : 1 + (i - 1) % 3; return pl[i].id + '_match.glb'; };
  const slotIdx = s => s === 1 ? 0 : s <= 7 ? s - 1 : clamp(s - 1, 7, 9);
  const need = new Set(); for (const t of [0, 1]) for (let s = 1; s <= 7; s++) need.add(modelOf(t, slotIdx(s)));
  need.add(REFC.players[2].id + '_match.glb');
  if (C.PAR) for (const f of need) prefetchBuf((MZ ? DIR_Z : DIR_0) + f, false);

  /* ---------------- поле, ворота, мяч, свет, стадион (m3d_stadium.js) ---------------- */
  const stad = await ST.build(C);
  C.stad = stad; mark('stadium');

  /* ---------------- движения (moves_m3.bin) и модели игроков (шаг 3) ---------------- */
  msg('Загружаем 3D-игроков…');
  const MV = pMoves ? await pMoves : await A.loadMoves(C, 'moves_m3.json', 'moves_m3.bin'); mark('moves');
  C.MV = MV;
  // модели: сжатые шага 7 (модели/шаг3_сжатые: meshopt + квантование + WebP, ~0,16 МБ вместо ~0,5 МБ на игрока), декодер локальный (25 КБ);
  // не загрузился декодер или файл — запасной путь на несжатые модели/шаг3; ?mz=0 — сразу несжатые
  const loader = new C.GLTFLoader(), loader0 = new C.GLTFLoader();
  if (MZ) try { loader.setMeshoptDecoder(pDec ? await pDec : await import('../3d/decoders/meshopt_decoder.module.js').then(async m => { await m.MeshoptDecoder.ready; return m.MeshoptDecoder; })); }
    catch (e) { console.warn('[3D] нет декодера meshopt — несжатые модели', e); MZ = false; }
  STAT.models = MZ ? 'шаг3_сжатые' : 'шаг3';
  // у страницы матча своя переменная fetch (мяч ничей) перекрывает window.fetch для всех скриптов — текстуры GLB грузим через <img>
  for (const l of [loader, loader0]) l.register(parser => { parser.textureLoader = new THREE.TextureLoader(parser.options.manager); return {name: 'm3d_img_textures'}; });
  const cache = {}; let mbytes = 0;
  const loadGLB = file => cache[file] || (cache[file] = (async () => {
    for (let k = 0; ; k++) {
      const z = MZ && k < 2, dir = z ? DIR_Z : DIR_0;                 // две неудачи сжатой — несжатая
      try { const buf = await fetchBuf(dir + file, false); mbytes += buf.byteLength; STAT.mbytes = mbytes;   // шаг 6к: запрошен заранее (если был)
        const g = await (z ? loader : loader0).parseAsync(buf, dir);
        g.scene.traverse(o => { if (o.isMesh) { o.castShadow = true; o.frustumCulled = false; for (const m of [].concat(o.material)) m.envMapIntensity = .4; } });
        g.rig = A.buildRig(C, g.scene); return g;
      } catch (e) { if (k >= 3) throw e; await new Promise(r => setTimeout(r, 600)); }
    }
  })());
  let got = 0; const tot = need.size;
  await Promise.all([...need].map(f => loadGLB(f).then(() => { got++; msg(`Загружаем 3D-игроков… ${got} из ${tot} (${(mbytes / 1e6).toFixed(1)} МБ)`); })));
  STAT.loadMs = Math.round(performance.now() - STAT.t0);

  /* ---------------- фигуры: по ключу «команда:слот:номер»; одна фигура — модель, своя форма (холст 512), скелет, движения ---------------- */
  const figs = new Map();
  const tags = $('tags3'), TAG_NUM = Q.get('tagnum') === '1';
  const nameOf = nm => String(nm || '').trim().split(/\s+/).pop();
  function kitSpec(t, gk) {                                 // форма из того же kitOf, что у 2D-фигур
    const k = kitOf(t), x = gk ? k.gk : k;
    return {s: x.c1, sh: x.sh, p: gk ? 'plain' : x.p, c2: x.c2, co: x.co, so: x.so};
  }
  /* шаг 6к: у фигуры два скинированных меша (тело и голова/волосы) на одних костях, но после клонирования у каждого свой «скелет» —
     матрицы 52 костей считались и отправлялись в видеокарту дважды. Если привязка костей одинаковая — меши делят один скелет. */
  function shareSkeleton(obj) {
    if (Q.get('q6k') === '0') return;
    let s0 = null;
    obj.traverse(o => { if (!o.isSkinnedMesh) return; if (!s0) { s0 = o.skeleton; return; }
      const s = o.skeleton; if (s === s0 || s.bones.length !== s0.bones.length) return;
      for (let i = 0; i < s.bones.length; i++) { if (s.bones[i] !== s0.bones[i]) return;
        const a = s.boneInverses[i].elements, b = s0.boneInverses[i].elements; for (let k = 0; k < 16; k++) if (Math.abs(a[k] - b[k]) > 1e-5) return; }
      o.skeleton = s0; STAT.skShared = (STAT.skShared || 0) + 1; });
  }
  // шаг 6к: запасные на скамейке и тренеры — под крышей скамейки, мелкие: без своей тени (−16 вызовов отрисовки в проходе теней)
  function noShadow(f) { if (Q.get('q6k') !== '0') { f.noSh = true; f.obj.traverse(o => { if (o.isMesh) o.castShadow = false; }); } }
  function figMeshes(f) { if (!f.skm) { f.skm = []; f.obj.traverse(o => { if (o.isSkinnedMesh) f.skm.push(o); }); } return f.skm; }
  function figLod(f, far) {                                       // шаг 6о: сетка фигуры — полная или упрощённая (те же вершины и кости)
    if (!!f.lodOn === far) return;
    if (far) { const ms = figMeshes(f), gs = ms.map(o => (o.userData.g0 || o.geometry)), ls = gs.map(g => C.lodGeo(g)); if (ls.some(g => !g)) return;
      ms.forEach((o, i) => { o.userData.g0 = gs[i]; o.geometry = ls[i]; }); }
    else for (const o of figMeshes(f)) if (o.userData.g0) o.geometry = o.userData.g0;
    f.lodOn = far;
  }
  function figCast(f, on) { if (f.castK === on) return; f.castK = on; for (const o of figMeshes(f)) o.castShadow = on; }
  function makeFig(p) {
    const t = p.t || 0, gk = !!p.gk, file = p.model !== undefined ? [...need][p.model % need.size] : p.refFig ? REFC.players[2].id + '_match.glb' : modelOf(t, slotIdx(p.s || 2));   // шаг 6г: люди вокруг поля — из уже загруженных моделей
    let g = cache[file] && cache[file].__v;
    if (!g) {                                                 // запасной (слоты 8–10): догружаем, пока — тело полевого той же команды
      if (!cache[file]) loadGLB(file).then(v => { cache[file].__v = v; for (const [k, f] of figs) if (f.tmp === file) { dropFig(f); figs.delete(k); } }).catch(() => {});
      const alt = modelOf(t, 1 + ((p.s || 2) % 6)); g = cache[alt] && cache[alt].__v; if (!g) return null;
      var tmpFile = file;
    }
    const obj = C.SU.clone(g.scene), root = new THREE.Group(); root.add(obj);
    shareSkeleton(obj);
    if (STAT.phase === 'run' && C.calm) C.calm(1200);              // шаг 6к: новая фигура (замена) — пауза загрузки, не повод снижать качество
    const cvk = document.createElement('canvas'); cvk.width = cvk.height = 512;
    const tex = K3.kitTexture(THREE, cvk, renderer); K3.applyKit(obj, tex);
    const rimU = {value: new THREE.Vector4(1, 1, 1, 0)};            // шаг 6ж: светлый контур по краю силуэта — на общем плане фигуры читаются на газоне
    obj.traverse(o => { if (!o.isMesh) return; for (const m of [].concat(o.material)) { const prev = m.onBeforeCompile;
      m.onBeforeCompile = (sh, r) => { if (prev) prev(sh, r); sh.uniforms.uRim = rimU; sh.fragmentShader = 'uniform vec4 uRim;\n' + sh.fragmentShader.replace('#include <emissivemap_fragment>',
        '#include <emissivemap_fragment>\n  { float fr = pow(1. - clamp(abs(dot(normal, normalize(vViewPosition))), 0., 1.), 2.2); totalEmissiveRadiance += uRim.rgb * fr * uRim.a; }'); };
      const ck = m.customProgramCacheKey ? m.customProgramCacheKey() : ''; m.customProgramCacheKey = () => ck + '|rim'; } });
    const f = {key: '', root, obj, rig: g.rig, bones: A.bonesOf(obj), cvk, tex, kitKey: '', t, gk, ref: !!p.refFig,
      rimU, tmp: typeof tmpFile !== 'undefined' ? tmpFile : null, bench: !!p.bench, an: A.newAnim(), seed: ((t * 7 + (p.s || 0) * 13 + (p.n || 0) * 5) * 2654435761) >>> 0, seen: 0, x: 0, z: 0, yaw: 0};
    scene.add(root);
    if (!C.hits) { C.hits = A.findHits(C, f); STAT.hits = C.hits; }
    if (!f.ref && !p.bench) {
      f.pl = document.createElement('div'); f.pl.className = 'pl'; tags.appendChild(f.pl);
      f.nm = document.createElement('div'); f.nm.className = 'nm'; tags.appendChild(f.nm);
    }
    return f;
  }
  for (const f of need) cache[f].__v = await cache[f];
  function dropFig(f) {                                       // фигура уходит со сцены (заменена догруженной моделью)
    scene.remove(f.root); f.tex.dispose(); if (f.pl) { f.pl.remove(); f.nm.remove(); }
    f.obj.traverse(o => { if (o.isMesh) for (const m of [].concat(o.material)) m.dispose(); });
  }
  C.fanModels = [...need].slice(0, 4).map(f => cache[f].__v);          // из них — картинки болельщиков (вариант b/c)
  C.posePreset = (inst, n, fr) => A.posePreset(C, inst, n, fr); C.bonesOf = A.bonesOf;
  function figKit(f, p) {
    const sp = f.ref ? {s: '#111827', sh: '#0b0b0b', so: '#111827', co: '#facc15'} : kitSpec(f.t, f.gk);
    const crest = !f.ref && S.teams[f.t] && S.teams[f.t].crest;
    const k = JSON.stringify([sp, p.n, p.nm, !!crest]);
    if (k === f.kitKey) return;
    f.kitKey = k;
    const draw = img => { K3.drawKit(f.cvk, sp, {number: f.ref ? null : p.n, name: f.ref ? null : nameOf(p.nm), crest: img || null}); f.tex.needsUpdate = true; };
    draw(null);
    if (crest) K3.crestImage(crest).then(img => { if (f.kitKey === k) draw(img); });
    if (f.pl) { const kk = kitOf(f.t), sh = f.gk ? kk.gk.c1 : kk.c1; f.pl.style.borderColor = sh; f.pl.textContent = p.n; }
  }

  /* ---------------- размеры ---------------- */
  M.fit = (cw, ch) => {
    if (C.fs) { layoutFS(); return; }                          // шаг 6ж: в полноэкранном виде размер задаёт он
    const w = wrap.clientWidth || cw, h = ch;
    cv3.style.width = w + 'px'; cv3.style.height = h + 'px';
    C.size = [w, h]; camera.aspect = w / h; camera.updateProjectionMatrix(); applyPR();
  };
  applyPR();

  /* ---------------- камера: ТВ-камера с длинной трибуны (вдоль поля — за мячом), приближение и центр — от камеры-режиссёра 2D
     (cam.x, cam.y, cam.z: эпизоды, гол, крупный план автора, повтор); повтор «с другой стороны» — ракурс из cam.r ---------------- */
  const SHOT = Q.get('shot');
  let CAM3 = ['full', 'tv', 'tac', 'close', 'wide1', 'wide2', 'wide3'].includes(Q.get('cam3')) ? Q.get('cam3') : 'wide3';   // шаг 6ж: основная камера (close — как было до 6ж); с 18.11 основная — «Умная» wide3 (решение владельца), прежняя — ?cam3=tac
  C.CAM3 = CAM3;
  /* шаг 6м (варианты на выбор владельца, по умолчанию не включены): «поле и трибуны» — камера выше и дальше, в кадре всё поле
     и трибуны с файерами. wide1 — высоко над воротами (с торца, над проёмом крыши); wide2 — высоко с угла по диагонали;
     wide3 — как wide1, но мягко подъезжает к зоне мяча, когда игра у ворот, и отъезжает обратно. Камера — над проёмом крыши
     (не под крышей и не в рядах). Параметры: el — угол сверху, dist — расстояние до точки взгляда, lz — точка взгляда, fov — угол обзора. */
  let W6M = /^wide/.test(CAM3); C.W6M = W6M;
  // отладка/картинки «один и тот же момент разными камерами»: __m3.C.setCam3('wide1') — сменить основную камеру без перезагрузки
  const setCam3 = v => { CAM3 = v; C.CAM3 = v; W6M = /^wide/.test(v); C.W6M = W6M; Z6M.s = 0; Z6M.bs = 0; Z6M.u = Z6M.v = 0; Z6M.tg = 0; Z6M.sx = 0; Z6M.e = 0; Z6M.hot = Z6M.aim = false; };
  /* этап 3 (02.12.2026, замечание владельца «камеры не работают в 3D»): кнопка 🎥 окна матча переключает и 3D-камеру. Раньше
     общий план 3D всегда был «Умной» камерой, а кнопка меняла только подпись. Режимы кнопки (camMode страницы) → камера 3D:
     «Режиссёр» — «Умная» (wide3: поле и трибуны, подъезд к воротам, крупно — события); «Всё поле» — full (всё поле сверху с торца,
     без наездов на события); «За мячом» — close (камера с трибуны идёт за мячом, приближение — от режиссёра 2D); «Телекамера» — tv (широкая
     боковая с трибуны). Камера из адреса (?cam3=) или заданная вручную (__m3.C.setCam3) главнее кнопки. */
  const CAM_BTN = {auto: 'wide3', wide: 'full', follow: 'close', tv: 'tv'};
  let camFixed = CAM3 === Q.get('cam3');
  C.setCam3 = v => { camFixed = true; setCam3(v); };
  function camBtnTick() {
    if (camFixed || typeof camMode === 'undefined') return;
    const v = CAM_BTN[camMode] || 'wide3';
    if (v !== CAM3) setCam3(v);
  }
  const P6M = {wide1: {az: Math.PI / 2, el: .738, dist: 44.6, lx: 0, lz: -6, fov: 54},     // камера ~(0, 30, 27): над первыми рядами за воротами
    wide2: {az: 1.0, el: .74, dist: 45, lx: -1, lz: -3, fov: 57},                       // камера ~(17, 31, 25): над углом чаши (проём крыши)
    wide3: {az: Math.PI / 2, el: .738, dist: 44.6, lx: 0, lz: -6, fov: 54},
    near3: {el: .86, dist: 37, lz: 4, fov: 50}, far3: {el: .66, dist: 46, lz: -11, fov: 40}};
  /* шаг 6о: «Умная» после первого показа на iPhone — трибуны занимали ~45 % кадра, игроки ~14 точек. Камера ниже и ближе (~(0; 27; 26,5) м,
     всё ещё над проёмом крыши), угол обзора уже: поле ~72 % высоты сцены, сверху полоса первых рядов ~19 %, игроки в центре ~21 точка;
     ближняя штрафная уходит за нижний край — когда игра там, камера подъезжает к ней (near3), как и раньше. ?cam6o=0 — как в шаге 6м. */
  if (Q6O && Q.get('cam6o') !== '0') Object.assign(P6M, {wide3: {az: Math.PI / 2, el: .74, dist: 40, lx: 0, lz: -3, fov: 44},
    near3: {el: .9, dist: 34, lz: 5, fov: 46}, far3: {el: .62, dist: 44, lz: -11, fov: 36}, nearOn: 8, nearOff: 6});
  C.P6M = P6M; C.Z6M = () => Z6M;
  const Z6M = {s: 0, side: 0, fov: 54, u: 0, v: 0, tg: 0, sx: 0, e: 0, hot: false, aim: false};   // wide3: доля подъезда 0…1, к каким воротам (+1 ближние, −1 дальние), угол обзора; u — то же одной величиной (−1…+1), v — её скорость
  /* 24.12.2026 (покадровый просмотр матча: на табличке «Мимо, у штанги», а самого удара в кадре нет). Общий план «Умной» камеры не
     видит ближнюю штрафную — её показывает только подъезд (near3), а он шёл 2–3 с; удар летит полсекунды. Удар издали по ближним
     воротам и быстрая контратака проходили за нижним краем кадра. Теперь камера смотрит туда, где мяч БУДЕТ:
     (1) мяч в полёте — зона считается по точке, куда он летит (пас в штрафную — камера трогается в миг паса);
     (2) атака с ударом объявлена — камера подъезжает к этим воротам заранее (goalAim): эпизод от бота с ударом, угловым, штрафным
         или пенальти (весь эпизод, а не первые секунды подхода: иначе к удару камера успевала отъехать обратно; и ещё пока он ждёт
         своей очереди — короткий эпизод сам длится секунду-полторы), минута с назначенным
         ударом между эпизодами, замах и сам удар. К ближним воротам — сразу (их план показывает всё поле, мяч из кадра не уйдёт),
         к дальним — когда мяч уже на той половине (их план — наезд, ближняя половина из кадра уходит);
     (3) мяч, точка его прилёта или ворота, по которым бьют, оказываются за нижним краем кадра — камера догоняет быстро (CAMZ.hot).
     Подъезд — одна величина Z6M.u (−1 дальние ворота … 0 общий план … +1 ближние) на «пружине» с критическим затуханием: без рывков
     и без остановки посередине, когда игра перелетает от одних ворот к другим. Сама камера (точки, углы, обзор) — прежняя.
     in / out / aim / hot — жёсткость «пружины»: обычный подъезд (~2,3 с), отъезд (~3 с), объявленная атака (~1,3 с), вдогонку (~0,9 с);
     k / kAim / kHot — сглаживание положения камеры (обычное, при объявленной атаке, вдогонку; settle — через сколько секунд общего плана они включаются); farIn — на сколько метров мяч должен зайти на дальнюю половину, чтобы подъезжать к дальним
     воротам заранее, farOut — на сколько вернуться за центр, чтобы отъехать; edge — запас у нижнего края, м; side, sideEnd, sideMax, sideHold, lead — сдвиг вбок за мячом у бровки (см. ниже). ?camz=0 — как раньше */
  const CAMZ = {on: Q.get('camz') !== '0', in: 1.7, out: 1.3, aim: 3, hot: 5, k: 2.2, kAim: 3.5, kHot: 5, farIn: .7, farOut: 3, edge: 1.2, side: 1.5, sideEnd: 1, sideMax: 5.5, sideHold: 2.5, lead: .45, settle: 1.3};
  /* План ближних ворот (24.12.2026): камера стоит там же (0; 26,6; 26,1), но смотрит на 2,7° ниже, угол обзора на 2° шире. Линия ближних
     ворот была в 18 точках от нижнего края кадра: сами ворота и сетка прятались под плашкой тактики и за краем — гол, сейв и удар мимо
     у этих ворот было не разглядеть. Теперь за линией ворот видно ещё ~2,6 м, дальняя лицевая — по-прежнему у верхнего края кадра */
  if (CAMZ.on && P6M.nearOn) P6M.near3 = {el: .948, dist: 32.75, lz: 7.02, fov: 48};
  /* Событие у дальних ворот (24.12.2026, этап 19; покадровый просмотр: угловой у дальних ворот — все игроки в полоске у верхнего края
     кадра, ниже — полэкрана пустой травы). План дальних ворот (far3) показывает всю ширину поля с 50 м — фигуры мельче некуда. На удар,
     угловой, штрафной и пенальти у дальних ворот камера с того же места наезжает сильнее (угол обзора 36° → 27°, игроки и ворота
     в ~1,3 раза крупнее; ширина кадра у лицевой — 18,5 м, как у плана ближних ворот), линия ворот — в верхней трети кадра, под кнопками
     и плашкой; мяч у углового флажка в кадр вводит тот же сдвиг вбок, что и у ближних ворот. Эпизод кончился или мяч ушёл за центр —
     наезд сходит на нет (мяч уже за нижним краем кадра — быстро, evHot). evIn / evOut — скорость наезда и отъезда (1/с); sideHold — сдвиг
     вбок на наезде отпускаем быстрее (подача с углового летит в штрафную — кадр возвращается к воротам). ?camf=0 — как раньше */
  const CAMFAR = {on: CAMZ.on && Q.get('camf') !== '0', evIn: 2.4, evOut: 1.1, evHot: 4, u: .55, sideHold: .9};
  P6M.farE = {el: .635, dist: 43.1, lz: -9.9, fov: 27};
  const _gE = {el: 0, dist: 0, lz: 0, fov: 0};
  const AIM_ACTS = new Set(['goal', 'save', 'miss', 'clear', 'corner', 'fk', 'pen']);   // эпизоды от бота, где команда a.t идёт на ворота (clear — её атаку выносят)
  const SHOT_KINDS = new Set(['plain', 'power', 'place', 'curl', 'trick']);   // ball.kind удара по воротам (shoot() и удары «с лёта»)
  /* Живая симуляция, этап 7 (28.12): где мяч будет через секунду, известно из записи (SIM.ahead) — камера едет туда заранее, а не догоняет удар.
     Общий план и точки камеры прежние. Уход на крупный план и обратно — с плавным началом (CAM7.ramp, с). ?cam7=0 — как раньше. */
  const CAM7 = {on: Q.get('cam7') !== '0', ramp: .7, look: .9, top: 55};   // top — быстрее стольких м/с камера не летит (после гола бывало 79)
  const LIVE7 = () => CAM7.on && window.SIM && SIM.on && SIM.ahead && SIM.at !== undefined;
  function goalAim(nowC, shotFly) {                                // к каким воротам идёт атака с ударом: +1 ближние, −1 дальние, 0 — не идёт
    const sd = t => Math.sign(Z3(goalOf(t).y)) || 0;
    if (LIVE7()) {                                                 // живая симуляция: об ударе и стандарте говорит сама запись
      const s = SIM.nextShot(1.3), z = Z3(ball.y); if (s !== null) return sd(s);
      if (SIM.state === 'corner' || SIM.state === 'penalty' || SIM.state === 'freekick' && Math.abs(z) > 5) return Math.sign(z);
    }
    if (shotFly) return Math.sign(Z3(ball.ty)) || 0;
    let act = typeof step !== 'undefined' && step && step.act;
    if (!act && typeof queue !== 'undefined') { const nx = queue.find(q => q.act); act = nx && nx.act; }   // эпизод ещё в очереди — камера уже едет
    if (act && AIM_ACTS.has(act.a) && (act.t === 0 || act.t === 1)) return sd(act.t);                // эпизод от бота: атака на ворота
    if (typeof shotCam !== 'undefined' && shotCam && nowC < shotCam.until && (shotCam.goalT === 0 || shotCam.goalT === 1) && !shotCam.free && !shotCam.stands) return sd(shotCam.goalT);   // режиссёр держит в кадре мяч и ворота атакующих
    if (typeof bg === 'undefined' || !bg || !bg.f || typeof holderP !== 'function') return 0;
    const hp = holderP(); if (!hp) return 0;
    if (bg.shot && typeof pendingKick !== 'undefined' && pendingKick && pendingKick.bg && hp.t !== bg.own) return sd(hp.t);   // замах удара между эпизодами
    const live = typeof queue !== 'undefined' && !queue.length && (typeof step === 'undefined' || !step || step.tick);
    return live && typeof shotFlow === 'function' && shotFlow(bg.f) && !bg.shot && bg.own === null && hp.t === bg.f.t ? sd(hp.t) : 0;   // удар назначен — команда идёт к воротам
  }
  /* врезки на общем плане (только 3D-показ): офсайд — 1,8 с на бокового судью с поднятым флажком; новый файер — 2,4 с на трибуну
     (если в этот момент нет эпизода у ворот); потом — назад на общий план.
     23.12 (слово владельца: «слишком много файер показывают на трибунах»): на трибуну камера уходит не чаще раза в FLARE_CUT_GAP
     (5 минут — примерно раз за тайм) и не во время эпизода от бота: раньше в дерби она уходила от игры каждые 16–30 с */
  const FLARE_CUT_GAP = 300000;
  const CUT = {until: 0, look: V(0, 0, 0), az: 0, el: .2, dist: 12, offT: 0, flT: 0, flAt: -1e9}; C.CUT = CUT;
  function cutsTick() {
    if (DR.h > 0) return;                                         // шаг 6п: в облёте врезок нет
    const now = performance.now();                                // часы игры (флажок и файеры ставятся по performance.now)
    for (const ar of (typeof ARS !== 'undefined' ? ARS : [])) {   // офсайд: флажок на 2,6 с (угловой и аут — 2,2 с)
      const fg = ar.flag; if (!fg || fg === CUT.offT || fg.until - now < 2400) continue;
      CUT.offT = fg; Object.assign(CUT, {until: now + 1800, az: ar.x > 300 ? Math.PI - .55 : .55, el: .2, dist: 10}); CUT.look.set(X3(ar.x), 1.3, Z3(ar.y));
    }
    const fl = typeof flares !== 'undefined' ? flares.filter(f => !f.bomb) : [], nf = fl.length ? fl[fl.length - 1] : null;
    if (nf && nf.t0 !== CUT.flT && now - nf.t0 > 600 && now - nf.t0 < 1500 && CUT.until < now && Math.abs(ball.y - 420) < 260) {
      CUT.flT = nf.t0;
      if (now - CUT.flAt > FLARE_CUT_GAP && !(typeof step !== 'undefined' && step)) {
        CUT.flAt = now; const q = C.standPos ? C.standPos(nf) : V(0, 4, -30);
        Object.assign(CUT, {until: now + 2400, az: Math.atan2(-q.z, -q.x), el: .42, dist: 30}); CUT.look.set(q.x * .97, q.y + 1.5, q.z * .97);
      }
    }
  }
  const eventClose = () => (typeof shotCam !== 'undefined' && shotCam && performance.now() < shotCam.until && (typeof shotCam.z === 'function' ? shotCam.z(performance.now()) : shotCam.z) >= 1.8 && !shotCam.stands) || !!replay
    || (typeof pen !== 'undefined' && pen && pen.open);
  const camS = {p: V(30, 16, 0), l: V(0, 0, 0), init: false};
  // шаг 6м: отступ точки от внутреннего края чаши с учётом скруглённых углов (R0 6,5 м, как в m3d_stadium.js): у углов квадратная
  // оценка пропускала камеру над крышей; проём крыши — d < 6 (ROOF_D0)
  const bowlD = (x, z) => { const qx = Math.abs(x) - (11.1 + DX), qz = Math.abs(z) - (16.5 + DZ); return qx > 0 && qz > 0 ? Math.hypot(qx, qz) - 6.5 : Math.max(qx, qz) - 6.5; };
  C.bowlD = bowlD;
  /* ---------------- шаг 6п: перерыв — облёт дрона над стадионом (как в 2D). Путь берётся из камеры-режиссёра 2D: высота — из cam.z
     (ниже 1 бывает только у дрона), угол облёта — cam.r, наклон «сбоку» — cam.tl; сроки, подъём/спуск, досрочный конец перерыва и
     «без облёта» (prefers-reduced-motion) — те же, что в 2D, отдельного расписания у 3D нет. dH: 0 — обычная камера матча, 1 — дрон
     на высоте. Этап 1 (dH < 0,12): из камеры матча — вверх через проём крыши (не сквозь крышу); этап 2: набор высоты и отлёт.
     Стадион снаружи и округа (m3d_outside.js) подгружаются в начале перерыва и видны, только пока дрон в воздухе.
     ?dr6p=0 — как было (неподвижный высокий план). Отладка: __m3.C.DR, window.__m6p = {h, tl, r} — поставить дрон вручную. */
  const D6P = Q.get('dr6p') !== '0';
  const DR = {h: 0, tl: 0, r: 0, mod: null, req: false, hide: false, idle: 0, fog0: null, near0: camera.near, far0: camera.far, log: null}; C.DR = DR;
  const wrapPi = a => Math.atan2(Math.sin(a), Math.cos(a));
  const FOVD = 40;                                                 // угол обзора дрона
  // расстояние дрона на высоте: стадион с площадью и кольцевой дорогой помещается в узкую сторону кадра; «сбоку» — ближе
  const droneDist = tl => { const tv = Math.tan(FOVD * Math.PI / 360); return clamp(96 / (tv * Math.min(1, DR.asp || camera.aspect)), 150, 360) * lerp(1, .8, tl); };
  function droneTick(now, dt) {
    // форма кадра меняется рывком (закрылась панель решений, поворот экрана) — расстояние дрона подстраивается плавно, без скачка камеры
    // 02.12.2026 (владелец: «камера летает то на поле, то на вид сверху»): панель внизу в перерыве меняет высоту (вкладки, вопросы) — кадр
    // становится то выше, то шире, и дрон подлетал и отлетал на 20–30 м при каждой смене. Теперь в полёте дрон только отлетает (под самый
    // узкий кадр за этот облёт) и не возвращается ближе; обратно — со следующим перерывом.
    DR.asp = DR.asp && DR.h > 0 ? Math.min(DR.asp, lerp(DR.asp, camera.aspect, 1 - Math.exp(-dt * 2.5))) : camera.aspect;
    let h = 0, tl = 0, r = 0;
    if (D6P && typeof cam !== 'undefined') {
      if (window.__m6p) { h = window.__m6p.h || 0; tl = window.__m6p.tl || 0; r = window.__m6p.r || 0; }
      else if (cam.z < .999) {
        tl = clamp(cam.tl || 0, 0, 1); r = cam.r || 0;
        // «высота» 2D-дрона зависит от формы кадра (droneZ): закрылась панель решений — она меняется рывком; берём её сглаженной,
        // иначе дрон в 3D проваливался бы на четверть высоты за один кадр
        const dz0 = Math.min(.8, typeof droneZ === 'function' ? droneZ() : .34);
        DR.dz = DR.dz && DR.h > 0 ? lerp(DR.dz, dz0, 1 - Math.exp(-dt * 2)) : dz0;
        h = clamp(Math.log(cam.z / (1 + .5 * tl)) / Math.log(DR.dz), 0, 1);
      }
    }
    DR.h = h; DR.tl = tl; DR.r = r;
    const brk = typeof halfOn === 'function' && halfOn();
    if (D6P && (brk || h > 0) && !DR.req) {                          // перерыв начался — строим «снаружи» (камера ещё стоит: команды уходят)
      DR.req = true;
      import('./m3d_outside.js').then(m => m.build(C, stad)).then(async o => {
        o.show(true); try { await C.compileWait(scene, camera); } catch (e) {}   // шейдеры — заранее, не в кадре взлёта
        DR.mod = o; STAT.outside = o.info; }).catch(e => { console.warn('[3D] округа стадиона не построилась — облёт без неё', e); });
    }
    if (DR.mod) {
      if (h > .3 && DR.mod.update) DR.mod.update(now);                // машины едут
      DR.mod.show(h > .3);                                            // до этого камера смотрит вниз на поле с малой высоты — снаружи ничего не видно
      if (h > 0 || brk) DR.idle = now; else if (now - DR.idle > 20000) { DR.mod.dispose(); DR.mod = null; DR.req = false; STAT.outside = null; }   // перерыв давно кончился — память обратно
    }
    DR.hide = h > .3;                                               // на высоте фигуры, плашки, мяч, тени не нужны (1–2 точки на экране)
    if (h > .02) C.calm(1500);                                       // облёт — не повод менять качество матча (и 1,5 с после него)
    // дымка и дальность камеры: на высоте стадион ясный, округа уходит в дымку до края земли
    const fog = scene.fog;
    if (fog && fog.isFog) {
      if (!DR.fog0) DR.fog0 = [fog.near, fog.far];
      if (h > 0 || DR.fogOn) {
        const thick = DR.fog0[1] < 150, k = sm01(h / .5);              // туман по погоде — гуще и на высоте
        const Dd = droneDist(sm01(tl));
        fog.near = lerp(DR.fog0[0], Dd * (thick ? .75 : .92), k); fog.far = lerp(DR.fog0[1], Dd * (thick ? 2.1 : .92) + (thick ? 0 : 380), k);   // дымка начинается чуть ближе стадиона — даль «дышит»
        camera.near = lerp(DR.near0, 6, k); camera.far = lerp(DR.far0, 1500, k); camera.updateProjectionMatrix();
        DR.fogOn = h > 0;
      }
    }
    if (stad.wx && stad.wx.pts) stad.wx.pts.visible = h < .3;         // дождь/снег — «коробка» над полем: с высоты её не показываем
    // свечение прожекторов — 32 отдельных пятна (32 вызова отрисовки): в облёте их заменяют точки одним вызовом (m3d_outside.js)
    const gl = !(DR.mod && h > .3); if (DR.glOn !== gl) { DR.glOn = gl; for (const sp of stad.glows) sp.visible = gl; }
  }
  function camAim(now, dt) {
    camBtnTick();
    const bx = X3(ball.x), bz = Z3(ball.y), cx = X3(cam.x), cz = Z3(cam.y);
    let z = clamp(cam.z || 1, .6, 4);
    const dH = DR.h; if (D6P) z = Math.max(z, 1);                 // шаг 6п: дрон — отдельной добавкой ниже; основа — обычная камера матча
    const wide = typeof camMode !== 'undefined' && camMode === 'wide';
    let az, el, dist, look, wideCam = false, zQuick = 0;         // zQuick — сглаживание «вдогонку», его назначает только «Умная» камера (CAMZ)
    if (SHOT === 'wide') { az = .12; el = .2; dist = 40 * FS; look = V(-19 - DX, 5.5, 0); }
    else if (SHOT === 'stands') { az = .95; el = .2; dist = 30; look = V(-16 - DX, 4, -10 * FS); }
    else if (window.__m3look) { const L = window.__m3look; az = L.az ?? .35; el = L.el ?? .25; dist = L.dist || 9; look = V(L.x, L.y ?? 1, L.z); }   // отладка: камера на точку
    else if (window.__m3focus && figs.get(window.__m3focus)) {   // отладка/раскадровки: крупно одна фигура, сбоку
      const f = figs.get(window.__m3focus); az = window.__m3az ?? .35; el = .14; dist = window.__m3dist || 6.5; look = V(f.x, 1.0, f.z);
    }
    else if (SHOT === 'near') { az = .35; el = .12; dist = 11; look = V(-20 - DX, 3.2, -7 * FS); }
    else if (CUT.until > performance.now() && !eventClose()) { az = CUT.az; el = CUT.el; dist = CUT.dist; look = CUT.look.clone(); }   // шаг 6ж: короткая врезка (офсайд — флажок, файер — трибуна)
    else if (CAM3 !== 'close' && !(z < .995) && (wide || (!(replay && replay.view) && !eventClose()))) {   // «Всё поле» (02.12.2026): без наездов и ракурсов повтора — как этот режим в 2D
      /* шаг 6ж: общий план по умолчанию — «сам матч», а не кусок поля. full — всё поле с торца сверху; tv — широкая боковая;
         tac — тактическая с торца под ~57°. Близко — только события (eventClose: гол, удар, штрафной, пенальти, празднование) */
      // шаг 6з: при ?field= общий план — та же картинка поля, всё ×FS (расстояние, точка взгляда, пределы): охват поля в кадре тот же
      const lead = clamp((cam.bvy || 0) * .5 * K, -5 * FS, 5 * FS);
      if (C.fs) { az = 0; el = .5; dist = 25 * FS; look = V(clamp(bx * .3, -3 * FS, 3 * FS), .5, clamp(bz + lead * .6, -9 * FS, 9 * FS)); }   // горизонтальный вид — широкая ТВ сбоку
      else if (CAM3 === 'full') { az = Math.PI / 2; el = 1.0; dist = 47 * FS; look = V(0, 0, clamp(lerp(-1.5 * FS, bz, .15), -4 * FS, 2 * FS)); }
      else if (CAM3 === 'tv') { az = 0; el = .6; dist = 30 * FS; look = V(clamp(bx * .35, -4 * FS, 4 * FS), .5, clamp(bz + lead * .6, -10 * FS, 10 * FS)); }
      else if (W6M) {                                              // шаг 6м: «поле и трибуны»
        const P = window.__m6m ? Object.assign({}, P6M[CAM3], window.__m6m) : P6M[CAM3];
        az = P.az; el = P.el; dist = P.dist * FS; look = V(P.lx * FS, 0, P.lz * FS);
        if (CAM3 === 'wide2') look.x += clamp(bx * .1, -1, 1) * FS, look.z += clamp((bz - P.lz) * .08, -1.2, 1.2) * FS;   // чуть ведёт за мячом (камера остаётся над проёмом крыши)
        if (CAM3 === 'wide3') {                                    // игра у ворот (мяч дальше 9 м от центра) — мягкий подъезд к той зоне
          // шаг 6о: ближняя штрафная на общем плане теперь у нижнего края — к ближним воротам подъезжаем раньше (8 м, обратно — ближе 6 м)
          let s, G;
          if (CAMZ.on) {                                           // 24.12: камера смотрит туда, где мяч будет (см. CAMZ)
            const nowC = performance.now(), fly = typeof holder !== 'undefined' && !holder && nowC < ball.t0 + ball.d, shotFly = fly && SHOT_KINDS.has(ball.kind);
            const far = LIVE7() ? SIM.ahead(CAM7.look) : null, zb = far ? clamp(Z3(far.y), -19 * FS, 19 * FS) : fly ? clamp(Z3(ball.ty), -19 * FS, 19 * FS) : bz + lead * .4, sb = Math.sign(zb) || 1;
            const on = zb > 0 && P6M.nearOn ? P6M.nearOn : 9.5, offT = zb > 0 && P6M.nearOff ? P6M.nearOff : 7;
            let aim = goalAim(nowC, shotFly);
            if (aim < 0 && zb > (Z6M.tg < 0 ? CAMZ.farOut : -CAMZ.farIn) * FS) aim = 0;   // наезд на дальние ворота закрыл бы ближнюю половину, а мяч ещё там (и после гола — у центра); уже подъехали — держим, пока мяч не вернулся за центр (иначе камера качается)
            const tgt = aim || (Math.abs(zb) > on * FS ? sb : Math.abs(zb) < offT * FS ? 0 : Z6M.tg === sb ? sb : 0);
            // что обязано быть в кадре у нижнего края: мяч или точка его прилёта; при ударе по ближним воротам — их линия
            const pk = typeof pendingKick !== 'undefined' && pendingKick;
            const zNeed = aim > 0 && (shotFly || pk && pk.bg && typeof bg !== 'undefined' && bg.shot) ? 394 * K + .6 : (far ? Math.max(zb, bz) : zb) + 1.5 * FS;
            const eA = Math.atan2(camS.p.y - camS.l.y, Math.hypot(camS.p.x - camS.l.x, camS.p.z - camS.l.z));
            const zVis = camS.init ? camS.p.z - camS.p.y / Math.tan(Math.min(1.5, eA + camera.fov * Math.PI / 360)) : 99;   // до какой линии виден газон у нижнего края
            const hot = zNeed > zVis - CAMZ.edge * FS, e = tgt - Z6M.u;
            let w = hot ? CAMZ.hot : aim ? CAMZ.aim : tgt ? CAMZ.in : CAMZ.out;
            if (e * Z6M.v > 0) w = Math.max(w, Math.min(CAMZ.hot, Z6M.v / e));   // скорость уже набрана — «пружину» не отпускаем, иначе камера проскочит цель
            for (let h = Math.min(dt, .25); h > 1e-5; h -= .02) { const q = Math.min(h, .02); Z6M.v += (w * w * (tgt - Z6M.u) - 2 * w * Z6M.v) * q; Z6M.u += Z6M.v * q; }
            if (Math.abs(Z6M.u) > 1) { Z6M.u = Math.sign(Z6M.u); Z6M.v = 0; }
            Z6M.tg = tgt; Z6M.hot = hot; Z6M.aim = !!aim; Z6M.side = Z6M.u < 0 ? -1 : 1; Z6M.s = Math.abs(Z6M.u); zQuick = hot ? CAMZ.kHot : aim ? CAMZ.kAim : 0;
            s = Z6M.s; G = Z6M.u > 0 ? P6M.near3 : P6M.far3;
            const ev = CAMFAR.on && aim < 0 && !hot && Z6M.u < -CAMFAR.u ? 1 : 0;   // событие у дальних ворот и камера уже почти на их плане
            Z6M.e += (ev - Z6M.e) * (1 - Math.exp(-dt * (ev ? CAMFAR.evIn : hot ? CAMFAR.evHot : CAMFAR.evOut))); if (Z6M.e < .002) Z6M.e = 0;
            if (Z6M.e && Z6M.u <= 0) { const q = sm01(Z6M.e), A = P6M.far3, B = P6M.farE; _gE.el = lerp(A.el, B.el, q); _gE.dist = lerp(A.dist, B.dist, q); _gE.lz = lerp(A.lz, B.lz, q); _gE.fov = lerp(A.fov, B.fov, q); G = _gE; }
          } else {
          const zb = bz + lead * .4, on = zb > 0 && P6M.nearOn ? P6M.nearOn : 9.5, offT = zb > 0 && P6M.nearOff ? P6M.nearOff : 7;
          const want = Math.abs(zb) > on * FS ? 1 : Math.abs(zb) < offT * FS ? 0 : Z6M.s > .5 ? 1 : 0, side = Math.sign(zb) || 1;
          if (want && Z6M.side !== side && Z6M.s > .05) Z6M.s = Math.max(0, Z6M.s - dt * .5); else { if (want) Z6M.side = side; Z6M.s = clamp(Z6M.s + (want ? dt * .45 : -dt * .35), 0, 1); }
          s = sm01(Z6M.s); G = Z6M.side > 0 ? P6M.near3 : P6M.far3; Z6M.hot = Z6M.aim = false;
          }
          // ближние ворота: камера наклоняется круче и опускается ближе; дальние — тот же край чаши, угол обзора уже (наезд).
          // В кадре остаётся вся ширина поля (не как ТВ), отъезд — так же плавно
          dist = lerp(dist, G.dist * FS, s); el = lerp(el, G.el, s); Z6M.fov = lerp(P.fov, G.fov, s);
          look.z = lerp(look.z, G.lz * FS, s); look.x = lerp(look.x, clamp(bx * .25, -2.5, 2.5) * FS, s);
          if (CAMZ.on) {
            /* Мяч у бровки ближней половины и у ближнего углового флажка — за боковым краем кадра: общий план на ближней половине
               уже поля, план ближних ворот — ещё уже. Подача углового у ближних ворот и вбрасывания шли за кадром (замер: по 3–5 с
               на каждый такой угловой). Камера сдвигается вбок ровно настолько, чтобы мяч — с упреждением по его ходу (CAMZ.lead, с) —
               был не ближе CAMZ.side метров к краю кадра, и не дальше CAMZ.sideMax; мяч вернулся в поле — сдвиг сам сходит на нет */
            const rem = ball.t0 + ball.d - performance.now(), fl = typeof holder !== 'undefined' && !holder && rem > 0, kq = fl ? Math.min(1, CAMZ.lead * 1000 / rem) : 0;
            let qx = clamp(fl ? lerp(bx, X3(ball.tx), kq) : bx + clamp((cam.bvx || 0) * CAMZ.lead * K, -3, 3) * FS, -13.5 * FS, 13.5 * FS);
            const qz = clamp(fl ? lerp(bz, Z3(ball.ty), kq) : bz, -19 * FS, 19 * FS);
            const near = LIVE7() ? SIM.ahead(CAMZ.lead) : null;       // живая симуляция: точка из записи, и высота мяча тоже — летящий у бровки мяч ближе к камере, то есть дальше от середины кадра
            if (near) { const x1 = X3(near.x); qx = clamp(Math.abs(x1) > Math.abs(bx) || x1 * bx < 0 ? x1 : bx, -14.5 * FS, 14.5 * FS); }
            const hw = (dist - (qz - look.z) * Math.cos(el) - (near ? Math.max(near.h, ball.h) * HK * Math.sin(el) : 0)) * Math.tan(Z6M.fov * Math.PI / 360) * camera.aspect;   // полуширина кадра на газоне там, где мяч
            const room = hw - (CAMZ.side + CAMZ.sideEnd * clamp((qz - 15 * FS) / (2 * FS), 0, 1)) * FS;   // у ближней лицевой запас больше: угол кадра занят кнопкой
            const over = Math.abs(qx - look.x) - room, need = over > 0 ? Math.sign(qx - look.x) * Math.min(over, CAMZ.sideMax * FS) : 0;
            /* Сдвиг набирается сразу (плавность даёт сглаживание камеры), а уходит медленно (CAMZ.sideHold, с): на фланге мяч то у бровки,
               то в двух шагах от неё — камера не должна качаться за каждым касанием. Мяч ушёл к другому краю кадра — сдвиг отпускаем */
            let sx = Z6M.sx || 0;
            if (need && (need * sx <= 0 || Math.abs(need) > Math.abs(sx))) sx = need; else sx += (need - sx) * (1 - Math.exp(-dt / (Z6M.e > .3 ? CAMFAR.sideHold : CAMZ.sideHold)));
            const back = Math.abs(qx - look.x - sx) - room; if (back > 0 && sx * (qx - look.x - sx) < 0) sx -= Math.sign(sx) * Math.min(Math.abs(sx), back);
            Z6M.sx = Math.abs(sx) < .02 ? 0 : sx; look.x += Z6M.sx;
          }
        }
        wideCam = true;
      }
      else { az = Math.PI / 2; el = 1.0; dist = 33 * FS; look = V(clamp(bx * .3, -4 * FS, 4 * FS), 0, clamp(lerp(0, bz + lead, .7), -9 * FS, 9 * FS)); }
      wideCam = true;
    }
    else {
      const drone = z < .995;                                    // перерыв — облёт дрона в 2D: в 3D высокий план стадиона
      const rv = replay && replay.view;
      // повтор «с другой стороны» (из-за ворот, с другой бровки): камера сзади направления «вверх экрана» 2D-кадра cam.r
      az = rv ? Math.atan2(Math.cos(cam.r), Math.sin(cam.r)) : 0;
      const zz = Math.pow(z, .9), stands = !drone && (Math.abs(cx) > 14 * FS || Math.abs(cz) > 19.5 * FS);   // план трибун (2D смотрит на сектор)
      if (stands && cx > 14 * FS) az = Math.PI;                  // восточная трибуна — с противоположной стороны
      dist = drone ? 70 * FS : wide ? 52 * FS : stands ? 24 : clamp(29 / zz, 8, 38);   // наезды на эпизоды — по телу (метры), общие — ×FS
      el = drone ? .7 : wide ? .62 : stands ? .16 : lerp(.36, .2, sm01((z - 1) / 1.6));
      // 2D на общем плане (z≈1) видит всё поле, а ТВ-камера — кусок: тогда ведём мяч (с упреждением по его ходу), при наезде режиссёра — его центр
      const wz = sm01((z - 1.05) / .6), lead = clamp((cam.bvy || 0) * .5 * K, -6, 6);
      const tx = drone ? 0 : stands ? cx * 1.1 : lerp(bx * .9, cx * .9, wz), tz = drone ? 0 : wide ? cz * .5 : stands ? cz * 1.05 : lerp(bz + lead, cz, wz);
      look = V(tx, drone ? 0 : stands ? 4.5 : .9, tz);
    }
    let droneCam = false;
    if (dH > 0 && !SHOT && !window.__m3look && !window.__m3focus) {
      /* шаг 6п: добавка дрона к камере матча. a — этап 1 (в зенит над проёмом крыши), b — этап 2 (высота и отлёт).
         На высоте: сверху под ~69° (виден и фасад), «сбоку» — ~32° и ближе; расстояние — чтобы стадион с площадью и дорогой
         помещался в узкую сторону кадра. Угол облёта отсчитывается от азимута камеры матча (вертикальный и горизонтальный вид) */
      const a = sm01(dH / .12), b = clamp((dH - .12) / .88, 0, 1), sb = sm01(b), tl = sm01(DR.tl);
      const Dd = droneDist(tl), elD = lerp(1.2, .56, tl);
      az -= wrapPi(DR.r) * sm01(dH / .15);
      el = lerp(lerp(el, 1.0, a), elD, sb);
      dist = b > 0 ? Math.exp(lerp(Math.log(34), Math.log(Dd), b * b * (2 - b))) : lerp(dist, 34, a);   // b²(2−b): отлёт начинается мягко, без излома на стыке этапов
      look.lerp(V(0, 0, 0), a); look.y = lerp(look.y, lerp(3, 10, tl), sb);
      DR.fov = lerp(0, 1, sm01(dH / .5)); droneCam = true; wideCam = true;
    }
    let fovW = C.fs && wideCam ? 33 : wideCam ? (W6M ? (window.__m6m && window.__m6m.fov || (CAM3 === 'wide3' ? Z6M.fov : P6M[CAM3].fov)) : CAM3 === 'full' ? 36 : 40) : 34;
    if (droneCam) fovW = lerp(fovW, FOVD, DR.fov);
    C.wideCam = wideCam;
    const dir = V(Math.cos(el) * Math.cos(az), Math.sin(el), Math.cos(el) * Math.sin(az));
    if (!wideCam && !SHOT && !window.__m3focus && !window.__m3look && !(z < .995) && !wide) look.addScaledVector(V(-Math.cos(az), 0, -Math.sin(az)), 2.5);   // игра — в середине кадра, а не газон перед камерой
    const pos = look.clone().addScaledVector(dir, dist);
    pos.y = Math.max(pos.y, 1.2);
    // камера не уходит внутрь трибун (повтор из-за ворот и т.п.): за краем чаши — поднимаемся над рядами или подъезжаем ближе
    // шаг 6з: край чаши — A0/B0 стадиона (при ?field= чаша раздвигается на DX/DZ); проём крыши для общих планов — ×FS
    if (!SHOT && !window.__m3look && !droneCam) for (let i = 0; i < 12; i++) {   // шаг 6п: у дрона путь задан (вверх через проём крыши) — не «подтягиваем»: иначе рывок на высоте 20,5 м
      const d = W6M && wideCam ? bowlD(pos.x, pos.z) : Math.max(Math.abs(pos.x) - (17.6 + DX), Math.abs(pos.z) - (23 + DZ)); if (d <= -.5 || d < 5.5 * FS && pos.y > 24) break;   // над проёмом крыши — можно высоко
      const hStand = d < 12 ? 1.15 + d * .53 : d < 13.6 ? 7.5 : 9.4 + (d - 13.6) * .73;
      if (pos.y > hStand + 2 && pos.y < 20.5) break;
      pos.lerp(look, .12);
    }
    // шаг 6з: трибуны при большем поле не отодвинулись на ×FS — если общий план пришлось придвинуть, охват добирается углом обзора
    if (FS > 1 && wideCam && !SHOT) { const r = pos.distanceTo(look) / dist; if (r < .995) fovW = 2 * Math.atan(Math.tan(fovW * Math.PI / 360) / r) * 180 / Math.PI; }
    if (Math.abs(camera.fov - fovW) > .01) { camera.fov = lerp(camera.fov, fovW, SHOT ? 1 : Math.min(1, dt * 4)); camera.updateProjectionMatrix(); }
    if (!camS.init || cam.cut3) { camS.p.copy(pos); camS.l.copy(look); camS.init = true; cam.cut3 = false; }
    /* общий план — мягче, без дёрганья; вдогонку за ударом — быстрее. Но только когда камера уже стоит на общем плане (CAMZ.settle, с):
       возврат с крупного плана — пролёт через полстадиона, с быстрым сглаживанием он становился рывком (замер: до 3,4 м за кадр против 1,8) */
    Z6M.wt = wideCam && !droneCam && CAM3 === 'wide3' ? Math.min(9, (Z6M.wt || 0) + dt) : 0;   // облёт дрона в перерыве и горизонтальный вид — как раньше
    if (camS.wc !== wideCam) { camS.wc = wideCam; camS.rp = 0; }
    camS.rp = Math.min(1, (camS.rp || 0) + dt / CAM7.ramp);
    let k = SHOT || window.__m3focus || window.__m3look ? 1 : (LIVE7() ? .08 + .92 * sm01(camS.rp) : 1) - (LIVE7() ? .08 + .92 * sm01(camS.rp) : 1) * Math.exp(-dt * (wideCam ? (zQuick && Z6M.wt >= CAMZ.settle ? zQuick : CAMZ.k) : 4));
    if (LIVE7() && k < 1) k = Math.min(k, CAM7.top * dt / Math.max(.01, camS.p.distanceTo(pos), camS.l.distanceTo(look)));
    camS.p.lerp(pos, k); camS.l.lerp(look, k);
    camera.position.copy(camS.p); camera.lookAt(camS.l);
  }

  /* ---------------- подписи как в 2D: номер на плашке цвета формы под ногами, фамилия — у владельца мяча, участника эпизода и
     лежащего; жёлтая метка — жёлтая карточка; полоска сил — меньше 60 % ---------------- */
  const _v = V(0, 0, 0);
  function toScreen(x, y, z) { _v.set(x, y, z).project(camera); return [(_v.x + 1) / 2 * C.size[0], (1 - _v.y) / 2 * C.size[1], _v.z]; }
  function placeTags(f, p, now, down, active) {
    if (!f.pl) return;
    const [sx, sy, sz] = toScreen(f.x, 0, f.z), [, hy] = toScreen(f.x, 2.05, f.z), hpx = sy - hy;
    const vis = sz < 1 && sx > -40 && sx < C.size[0] + 40 && sy > -40 && sy < C.size[1] + 60;
    // шаг 6о: на общем плане «поля и трибун» плашки меньше (×0,8 — ~12 точек в высоту вместо 15): на 18–20-точечных игроках прежние
    // плашки были с полфигуры и слипались в скоплении; на наездах — как было
    const T6O = Q6O && Q.get('tag6o') !== '0', s = T6O && W6M && C.wideCam ? clamp(hpx / 34, .72, .9) : clamp(hpx / 70, C.wideCam ? 1 : .78, 1.25);
    const yel = p.y_ > 0, pw = p.pw === undefined ? 100 : p.pw;
    const want = (yel ? 'y' : '') + (pw < 60 && !p.gk ? (pw < 35 ? 'r' : 'w') + Math.round(pw / 5) : '');
    // 02.12, слово владельца «номера игроков можешь убрать внизу»: номера под ногами нет (он на футболке); под игроком остаются только
    // знаки — жёлтая карточка и полоска усталости, а без них плашки нет вовсе. Вернуть номера — TAG_NUM = true
    f.pl.style.display = vis && (TAG_NUM || want) ? '' : 'none';
    if (vis && (f.plwK !== f.plk || !f.plw)) { f.plwK = f.plk; f.plw = f.pl.offsetWidth; f.plh = f.pl.offsetHeight; }   // шаг 6к: ширина плашки — только когда сменилась надпись (чтение offsetWidth каждый кадр заставляло браузер пересчитывать раскладку страницы)
    if (vis && !T6O) f.pl.style.transform = `translate(${(sx - f.plw * s / 2).toFixed(1)}px,${(sy + 3).toFixed(1)}px) scale(${s.toFixed(3)})`;
    if (f.plk !== want) { f.plk = want; f.pl.classList.toggle('nn', !TAG_NUM); f.pl.innerHTML = (TAG_NUM ? esc(p.n) : '') + (yel ? '<i></i>' : '') + (pw < 60 && !p.gk ? `<b style="width:${Math.max(4, pw)}%;background:${pw < 35 ? '#ef4444' : '#facc15'}"></b>` : ''); }
    const own = holder === key(p.t, p.s);
    // шаг 6о: фамилия на общем плане — только у владельца мяча (раньше ещё у участников эпизода и лежащих: на мелком плане три-четыре
    // подписи закрывали скопление игроков); на наездах — как было
    const recv = !holder && ball.recv === key(p.t, p.s);   // 02.12: пас летит — фамилия уже над тем, кому он адресован: видно, куда идёт розыгрыш
    const showNm = vis && sx > 4 && sx < C.size[0] - 4 && (T6O && W6M && C.wideCam ? own || recv : active || down || own || recv);
    f.nm.style.display = showNm ? '' : 'none';
    if (T6O) { f.tg = vis ? {sx, sy, hy, hpx, s, own, nm: showNm, act: active || own} : null; if (showNm && f.nm.textContent !== p.nm) f.nm.textContent = p.nm; return; }
    if (showNm) { if (f.nm.textContent !== p.nm) f.nm.textContent = p.nm;
      if (f.nmwK !== p.nm || !f.nmw) { f.nmwK = p.nm; f.nmw = f.nm.offsetWidth; }
      const w = f.nmw, x = clamp(sx - w / 2, 2, C.size[0] - w - 2); let y = hy - 24;
      for (let k = 0; k < 4 && NMR.some(r => x < r[0] + r[2] && r[0] < x + w && Math.abs(r[1] - y) < 19); k++) y -= 20;   // подписи не налезают
      NMR.push([x, y, w]);
      f.nm.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px)`; }
  }
  /* шаг 6о: раскладка подписей после всех фигур кадра. Плашки номеров не налезают друг на друга: сначала владелец мяча и участники
     эпизода, потом ближние к камере; занятое место — сдвиг в сторону, вниз, вниз-в-сторону (до ~1,1 ширины плашки), выбирается
     вариант с наименьшим перекрытием. Фамилия — над головой; если там другой игрок или подпись — правее/левее или выше,
     тоже с наименьшим перекрытием фигур и плашек. ?tag6o=0 — как было. */
  const TGR = [];
  function layoutTags() {
    const W = C.size[0], H = C.size[1], L = [];
    for (const f of figs.values()) if (f.used && f.root.visible && f.tg && f.pl) L.push(f);
    L.sort((a, b) => (b.tg.act - a.tg.act) || (b.tg.sy - a.tg.sy));
    const box = [];                                                // фигуры на экране (для фамилии): x0, y0, x1, y1
    for (const f of L) { const t = f.tg, hw = Math.max(3, t.hpx * .2); box.push([t.sx - hw, t.hy + t.hpx * .08, t.sx + hw, t.sy]); }
    const ov = (a, b) => Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])) * Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));
    TGR.length = 0;
    for (const f of L) {
      const t = f.tg, w = (f.plw || 18) * t.s, h = (f.plh || 15) * t.s, x0 = t.sx - w / 2, y0 = t.sy + 2;
      let best = null, bv = 1e9;
      for (const [dx, dy] of [[0, 0], [w * .62, 0], [-w * .62, 0], [0, h * .8], [w * .62, h * .7], [-w * .62, h * .7], [w * 1.1, 0], [-w * 1.1, 0]]) {
        const r = [x0 + dx, y0 + dy, x0 + dx + w, y0 + dy + h]; let v = 0;
        for (const q of TGR) v += ov(r, q);
        v += (Math.abs(dx) + dy) * .05;                            // при равенстве — ближе к ногам
        if (v < bv) { bv = v; best = r; } if (v < .5) break;
      }
      TGR.push(best);
      // масштаб — от центра верхнего края (transform-origin 50% 0): сдвиг считаем для левого края до масштаба
      f.pl.style.transform = `translate(${(best[0] + w / 2 - (f.plw || 18) / 2).toFixed(1)}px,${best[1].toFixed(1)}px) scale(${t.s.toFixed(3)})`;
    }
    NMR.length = 0;
    for (const f of L) {
      const t = f.tg; if (!t.nm) continue;
      if (f.nmwK !== f.nm.textContent || !f.nmw) { f.nmwK = f.nm.textContent; f.nmw = f.nm.offsetWidth; }
      const ns = W6M && C.wideCam ? .85 : 1, w = f.nmw * ns, h = 18 * ns;
      let best = null, bv = 1e9;
      for (const [dx, dy] of [[0, 0], [w * .55 + 6, h * .6], [-w * .55 - 6, h * .6], [0, -h - 2], [w * .55 + 6, -h * .3], [-w * .55 - 6, -h * .3], [0, -2 * h - 4]]) {
        const x = clamp(t.sx - w / 2 + dx, 2, W - w - 2), y = clamp(t.hy - h - 4 + dy, 2, H - h - 2), r = [x, y, x + w, y + h];
        let v = 0; box.forEach((b, i) => { if (L[i] !== f) v += ov(r, b) * 3; }); for (const q of TGR) v += ov(r, q); for (const q of NMR) v += ov(r, q) * 2;
        v += (Math.abs(dx) + Math.abs(dy)) * .1;
        if (v < bv) { bv = v; best = r; } if (v < .5) break;
      }
      NMR.push(best);
      f.nm.style.transform = `translate(${best[0].toFixed(1)}px,${best[1].toFixed(1)}px) scale(${ns})`; f.nm.style.transformOrigin = '0 0';
    }
  }
  const NMR = [];
  /* ---------------- шаг 6в: разведение фигур (только 3D-показ; логика и 2D не меняются) ----------------
     Пары ближе DMIN расталкиваются вдоль линии центров (несколько проходов), смещение — не больше 0,6 м, сглаживается 0,14 с.
     Владелец мяча сдвигается в 4 раза меньше (мяч идёт вместе с ним — не отрывается); задуманные группы (празднование,
     стенка) — только без проникновения (0,40 м), остальные — плечом к плечу (0,58 м). ?sep=0 — без разведения (замер «до»). */
  const PAIRX = new Map(), CAMF = [-1, 0];
  const TOUCH_ON = Q.get('touch') !== '0';                    // ?touch=0 — разведение только по центрам (как в шаге 6в)
  const SEP_ON = Q.get('sep') !== '0', ZERO2 = [0, 0], DMIN = .58, DGRP = .40, DMIN_T = .60, DGRP_T = .46;   // шаг 6д: плечо к плечу (было .66)   // шаг 6г: с учётом тела — шире
  const SEPST = STAT.sep = {frames: 0, logic: {}, vis: {}, maxOff: 0, minLogic: 9, minVis: 9};
  /* шаг 6к: доводка разведения — ПРОБА, по умолчанию выключена (?sep6k=1 — включить): лежащий во весь рост, ноги в обратной связи,
     в праздновании зазор 0,52. Замер на трёх матчах-зёрнах разницы не показал (разброс между прогонами больше эффекта) — см. README «Шаг 6к». */
  const SEP6K = Q.get('sep6k') === '1', LYD = .42, DGRP_6K = .52;
  /* этап 20 (24.12): лежащего обходят — тело во весь рост включено у всех (?lyd=0 — выключить), остальное из шага 6к — по-прежнему проба */
  const SEP_V = Q.get('sepv') === '0' ? 1e9 : 2.2;                 // м/с
  const SMO = Q.get('smo') !== '0';                               // промежуточные позы (A.smooth в m3d_anim.js); ?smo=0 — выключить
  const GLIDE = {on: Q.get('glide') !== '1', ms: 250, v: .8, back: 1.9, max: .9};      // лежащий не едет по газону; ?glide=1 — как раньше
  const LYON = SEP6K || Q.get('lyd') !== '0';
  const lying = f => { const h = wp(f, 'Hips'); return !!h && h.y < (f.lyH ? .62 : .5) && (f.lyH = true) || (f.lyH = false); };   // лежит или сидит на газоне — по показанному тазу (не по позе логики: после подката запись ещё доигрывает подъём)
  function separate(list, now, dt) {
    const out = new Map(), P = [];
    for (const p of list) if (p.x > TUNNEL.x + 6) { const k = (p.t || 0) + ':' + p.s + ':' + p.n, f = figs.get(k); P.push({k, p, x: X3(p.x), z: Z3(p.y), ox: 0, oz: 0, h: holder === key(p.t, p.s), ly: LYON && f && f.ly || null}); }
    const grp = typeof crowd !== 'undefined' && crowd && (crowd.kind === 'celebrate' || crowd.kind === 'wall') ? crowd : null;
    if (SEP_ON && !window.__m3nosep) for (let it = 0; it < 4; it++) for (let i = 0; i < P.length; i++) for (let j = i + 1; j < P.length; j++) {
      const a = P[i], b = P[j]; let dx = (b.x + b.ox) - (a.x + a.ox), dz = (b.z + b.oz) - (a.z + a.oz), d = Math.hypot(dx, dz);
      const pk = a.k < b.k ? a.k + '|' + b.k : b.k + '|' + a.k;
      // шаг 6г: зазор пары = база + добавка от касаний корпусом/кистями (PAIRX) + «один за другим» по линии камеры
      const al = Math.abs((dx * CAMF[0] + dz * CAMF[1]) / d) > .82 ? .14 : 0;
      const TON = TOUCH_ON && !window.__m3notouch, ingrp = grp && a.p.t === b.p.t && a.p.t === grp.t, dm = (ingrp ? (TON ? (SEP6K && grp.kind === 'celebrate' ? DGRP_6K : DGRP_T) : DGRP) : (TON ? DMIN_T : DMIN)) + (TON ? (PAIRX.get(pk) || 0) + al : 0); if (d >= dm) continue;
      if (d < 1e-4) { const an = ((i * 7 + j * 13) % 12) / 12 * 6.283; dx = Math.cos(an); dz = Math.sin(an); d = 1e-4; }
      const push = (dm - d), ux = dx / d, uz = dz / d, wa = a.h ? .2 : b.h ? .8 : .5;
      a.ox -= ux * push * wa; a.oz -= uz * push * wa; b.ox += ux * push * (1 - wa); b.oz += uz * push * (1 - wa);
    }
    /* шаг 6к: лежащий игрок — не точка, а тело во весь рост (стопы → голова, по позе прошлого кадра). Раньше разводились только
       центры (таз), и стоящий рядом наступал на голову или ноги лежащего. Теперь стоящий отходит от ближайшей точки тела лежащего
       на 0,42 м (корпус + корпус + зазор), лежащий почти не двигается (он на газоне). Смещение — в тех же пределах 0,6 м. */
    if (SEP_ON && LYON && !window.__m3nosep) for (let it = 0; it < 2; it++) for (const L of P) { if (!L.ly) continue;
      const ax = L.x + L.ox + L.ly[0], az = L.z + L.oz + L.ly[1], bx = L.x + L.ox + L.ly[2], bz = L.z + L.oz + L.ly[3], vx = bx - ax, vz = bz - az, vv = vx * vx + vz * vz || 1;
      for (const O of P) { if (O === L || O.ly) continue;
        const ox = O.x + O.ox, oz = O.z + O.oz, s = clamp(((ox - ax) * vx + (oz - az) * vz) / vv, 0, 1), cx = ax + vx * s, cz = az + vz * s;
        let dx = ox - cx, dz = oz - cz, d = Math.hypot(dx, dz); if (d >= LYD) continue;
        if (d < 1e-4) { dx = -vz; dz = vx; d = Math.hypot(dx, dz) || 1; }
        const push = LYD - d, ux = dx / d, uz = dz / d, wo = O.h ? .5 : .88;
        O.ox += ux * push * wo; O.oz += uz * push * wo; L.ox -= ux * push * (1 - wo); L.oz -= uz * push * (1 - wo); } }
    for (const q of P) { const l = Math.hypot(q.ox, q.oz); if (l > .6) { q.ox *= .6 / l; q.oz *= .6 / l; } out.set(q.k, [q.ox, q.oz]); }
    // замер: пары ближе 0,45 м — по логике и в показе (прошлый кадр), с ситуацией
    SEPST.frames++;
    const tag = (a, b) => grp ? (grp.kind === 'wall' ? 'стенка' : 'празднование') : (a.h || b.h) ? 'борьба за мяч' : (a.p.gk || b.p.gk) ? 'вратарь' : stopped || (typeof restart !== 'undefined' && restart) ? 'стандарт/остановка' : 'прочее';
    for (let i = 0; i < P.length; i++) for (let j = i + 1; j < P.length; j++) {
      const a = P[i], b = P[j], dl = Math.hypot(a.x - b.x, a.z - b.z);
      const fa = figs.get(a.k), fb = figs.get(b.k), dv = fa && fb ? Math.hypot((fa.x) - (fb.x), (fa.z) - (fb.z)) : dl;
      if (dl < SEPST.minLogic) SEPST.minLogic = dl; if (dv < SEPST.minVis) SEPST.minVis = dv;
      if (dl < .45) { const g = tag(a, b); SEPST.logic[g] = (SEPST.logic[g] || 0) + 1; }
      if (dv < .45) { const g = tag(a, b); SEPST.vis[g] = (SEPST.vis[g] || 0) + 1; }
    }
    return out;
  }
  let EX = null;
  /* ---------------- шаг 6г: касания по телу (капсула корпуса таз→шея r 0,15, голова r 0,12, кисти r 0,05) ----------------
     Для пар ближе 1,3 м — по костям после позы. Есть проникновение > 1 см — пара получает добавку к зазору (до 0,45 м), она
     убывает, когда касаний нет. Замер STAT.touch — пар-кадров с проникновением; STAT.foot (?stat=1) — скольжение опорной стопы. */
  const TOUCH = STAT.touch = {frames: 0, pairs: 0, hands: 0, worst: 0, by: {}}, FOOT = STAT.foot = {slide: 0, time: 0, n: 0};
  const STATQ = Q.get('stat') === '1', _a = V(0, 0, 0), _b = V(0, 0, 0), _c = V(0, 0, 0), _d = V(0, 0, 0);
  function segDist(p1, q1, p2, q2) {                           // расстояние между отрезками (Ericson)
    const d1 = _a.subVectors(q1, p1), d2 = _b.subVectors(q2, p2), r = _c.subVectors(p1, p2), A_ = d1.dot(d1), E = d2.dot(d2), F = d2.dot(r);
    let s, tt; const c_ = d1.dot(r), b_ = d1.dot(d2), den = A_ * E - b_ * b_;
    s = den > 1e-8 ? clamp((b_ * F - c_ * E) / den, 0, 1) : 0; tt = (b_ * s + F) / E;
    if (tt < 0) { tt = 0; s = clamp(-c_ / A_, 0, 1); } else if (tt > 1) { tt = 1; s = clamp((b_ - c_) / A_, 0, 1); }
    return _d.copy(p1).addScaledVector(d1, s).distanceTo(V(0, 0, 0).copy(p2).addScaledVector(d2, tt));
  }
  function ptSeg(p, a, b) { const ab = _a.subVectors(b, a), t_ = clamp(_b.subVectors(p, a).dot(ab) / ab.dot(ab), 0, 1); return _c.copy(a).addScaledVector(ab, t_).distanceTo(p); }
  function bodyOf(f) {
    if (f.bodyAt === TOUCH.frames) return f.body;
    f.root.updateMatrixWorld(true); const B = f.bones, w = o => o ? o.getWorldPosition(V(0, 0, 0)) : null;
    f.body = {h: w(B.Hips), n: w(B.Neck), hd: w(B.Head), lh: w(B.LeftHand), rh: w(B.RightHand), lt: w(B.LeftToeBase), rt: w(B.RightToeBase)}; f.bodyAt = TOUCH.frames;
    if (SEP6K) Object.assign(f.body, {lu: w(B.LeftUpLeg), ll: w(B.LeftLeg), lf: w(B.LeftFoot), ru: w(B.RightUpLeg), rl: w(B.RightLeg), rf: w(B.RightFoot)});   // шаг 6к: ноги
    return f.body;
  }
  function bodyContacts(now, dt) {
    if (!TOUCH_ON && !STATQ) return;
    if ((TOUCH.frames++ & 1) && !STATQ) return;                // шаг 6д: через кадр (замер — каждый кадр)
    TOUCH.frames--;
    const P = [...figs.values()].filter(f => f.used && f.t < 2 && !f.bench && !f.staff && f.root.visible && f.bones.Hips);
    TOUCH.frames++;
    const seen = new Set();
    for (let i = 0; i < P.length; i++) for (let j = i + 1; j < P.length; j++) {
      const a = P[i], b = P[j]; if (Math.hypot(a.x - b.x, a.z - b.z) > 1.3) continue;
      const A_ = bodyOf(a), B_ = bodyOf(b); if (!A_.h || !B_.h) continue;
      let pen = .30 - segDist(A_.h, A_.n, B_.h, B_.n), hand = 0;
      for (const [X, Y] of [[A_, B_], [B_, A_]]) for (const hh of [X.lh, X.rh]) if (hh) hand = Math.max(hand, .20 - ptSeg(hh, Y.h, Y.n));
      if (A_.hd && B_.hd) pen = Math.max(pen, .24 - A_.hd.distanceTo(B_.hd));
      /* шаг 6к: нога в чужом корпусе (замах, прыжок в праздновании, подкат) — тоже повод раздвинуть пару (раньше считались только
         корпус и голова). Пробовал прижимать руку заранее (кисть ближе 25 см) — касаний кистью стало больше (поза «прижатой» руки — поза покоя модели, рука отходит от тела), убрал. */
      if (SEP6K) for (const [X, Y] of [[A_, B_], [B_, A_]]) for (const [u, l, ft] of [[X.lu, X.ll, X.lf], [X.ru, X.rl, X.rf]]) if (u && l && ft) { const v = Math.max(.22 - segDist(u, l, Y.h, Y.n), .22 - segDist(l, ft, Y.h, Y.n)); if (v === v) pen = Math.max(pen, v - .01); }
      const pk = a.key.replace(/:\d+$/, '') < b.key.replace(/:\d+$/, '') ? a.key + '|' + b.key : b.key + '|' + a.key, pk2 = a.key < b.key ? a.key + '|' + b.key : b.key + '|' + a.key;
      const worst = Math.max(pen, hand);
      if (worst > .01) { { TOUCH.pairs++; TOUCH.last = {a: a.key, b: b.key, pen: worst, hand: hand > pen, fr: TOUCH.frames}; if (hand > .01 && hand >= pen) TOUCH.hands++; TOUCH.worst = Math.max(TOUCH.worst, worst); }
        if (pen > .01) { PAIRX.set(pk2, Math.min(.15, (PAIRX.get(pk2) || 0) + pen * 2)); seen.add(pk2); }   // шаг 6д: корпус — добавка до 0,15 м
        if (hand > .01) for (const [F, Bo] of [[a, B_], [b, A_]]) { const Fb = bodyOf(F);                    // кисть в соседе — убрать руку позой (прижать к телу)
          for (const [s, hp] of [['l', Fb.lh], ['r', Fb.rh]]) if (hp && ptSeg(hp, Bo.h, Bo.n) < .2) F.tuck = Object.assign(F.tuck || {l: 0, r: 0}, {[s]: Math.min(1, ((F.tuck && F.tuck[s]) || 0) + .5)}); }
        const g = typeof crowd !== 'undefined' && crowd && (crowd.kind === 'celebrate' || crowd.kind === 'wall') ? 'группа' : holder && (a.key.startsWith(holder + ':') || b.key.startsWith(holder + ':')) ? 'борьба за мяч' : 'прочее';
        if (worst > .01) TOUCH.by[g] = (TOUCH.by[g] || 0) + 1; }
    }
    for (const [k, v] of PAIRX) if (!seen.has(k)) { const nv = v - dt * .3; if (nv <= 0) PAIRX.delete(k); else PAIRX.set(k, nv); }
  }
  /* ---------------- шаг 6к: замер касаний по телу (?cst6k=1) — только считает, на показ не влияет ----------------
     Каждый кадр, для видимых полевых пар ближе 1,6 м: корпус (капсула таз→шея r 0,15), голова (r 0,12), кисти (r 0,05) по чужому
     корпусу, ноги (бедро→голень→стопа r 0,07) по чужому корпусу. Глубина проникновения (м) → по ситуациям: празднование, стенка,
     угловой, стычка, лежит (один из пары упал/лежит), единоборство (один — владелец мяча, другой — соперник), вратарь, замена,
     остановка/стандарт, прочее. Логика: центры пары по логике ближе 0,30 м («логика поставила в одно место»). __m3.cst */
  const CST_ON = Q.get('cst6k') === '1';
  const CST = STAT.cst = {frames: 0, pairFrames: 0, by: {}, worst: [], logicSame: 0};
  const wp = (f, n) => f.bones[n] ? f.bones[n].getWorldPosition(V(0, 0, 0)) : null;
  function contactStat(now) {
    CST.frames++;
    { const k = typeof crowd !== 'undefined' && crowd ? crowd.kind : (typeof stopped !== 'undefined' && stopped) ? 'остановка' : 'игра'; (CST.sit || (CST.sit = {}))[k] = ((CST.sit || {})[k] || 0) + 1; }
    const P = [...figs.values()].filter(f => f.used && f.t < 2 && !f.bench && !f.staff && f.root.visible && f.bones.Hips);
    const B = new Map();
    const bod = f => { let b = B.get(f); if (b) return b; f.root.updateMatrixWorld(true);
      b = {h: wp(f, 'Hips'), n: wp(f, 'Neck'), hd: wp(f, 'Head'), lh: wp(f, 'LeftHand'), rh: wp(f, 'RightHand'),
        lu: wp(f, 'LeftUpLeg'), ll: wp(f, 'LeftLeg'), lf: wp(f, 'LeftFoot'), ru: wp(f, 'RightUpLeg'), rl: wp(f, 'RightLeg'), rf: wp(f, 'RightFoot')}; B.set(f, b); return b; };
    const cw = typeof crowd !== 'undefined' && crowd ? crowd.kind : '';
    const stop = (typeof stopped !== 'undefined' && stopped) || (typeof restart !== 'undefined' && restart) || (typeof throwIn !== 'undefined' && throwIn);
    for (let i = 0; i < P.length; i++) for (let j = i + 1; j < P.length; j++) {
      const a = P[i], b = P[j]; if (Math.hypot(a.x - b.x, a.z - b.z) > 1.6) continue;
      CST.pairFrames++;
      const A_ = bod(a), B_ = bod(b);
      const torso = .30 - segDist(A_.h, A_.n, B_.h, B_.n), head = A_.hd && B_.hd ? .24 - A_.hd.distanceTo(B_.hd) : -1;
      let hand = -1, leg = -1;
      for (const [X, Y] of [[A_, B_], [B_, A_]]) {
        for (const hh of [X.lh, X.rh]) if (hh) hand = Math.max(hand, .20 - ptSeg(hh, Y.h, Y.n));
        for (const [u, l, ft] of [[X.lu, X.ll, X.lf], [X.ru, X.rl, X.rf]]) if (u && l && ft) leg = Math.max(leg, .22 - segDist(u, l, Y.h, Y.n), .22 - segDist(l, ft, Y.h, Y.n));
      }
      const nz = v => v === v ? v : -1, body = Math.max(nz(torso), nz(head)), worst = Math.max(body, nz(hand), nz(leg));
      if (!(worst > .01)) continue;
      const hold = typeof holder !== 'undefined' && holder && (a.key.startsWith(holder + ':') || b.key.startsWith(holder + ':'));
      const sit = cw === 'celebrate' ? 'празднование' : cw === 'wall' ? 'стенка' : cw === 'box' ? 'угловой' : cw === 'mass' || cw === 'ring' ? 'стычка' : cw === 'clearbox' ? 'пенальти' :
        a.down3 || b.down3 ? 'лежит' : hold && a.t !== b.t ? 'единоборство' : a.gk3 || b.gk3 ? 'вратарь' : a.fresh3 || b.fresh3 ? 'замена' : stop ? 'остановка' : 'прочее';
      const part = body >= hand && body >= leg ? 'корпус' : hand >= leg ? 'кисть' : 'нога';
      const S_ = CST.by[sit] || (CST.by[sit] = {n: 0, n3: 0, n6: 0, sum: 0, max: 0, part: {}, logicSame: 0, same: a.t === b.t ? 0 : 0});
      S_.n++; if (worst > .03) S_.n3++; if (worst > .06) S_.n6++; S_.sum += worst; S_.max = Math.max(S_.max, worst); S_.part[part] = (S_.part[part] || 0) + 1;
      if (Math.hypot(a.lx - b.lx, a.lz - b.lz) < .30) { S_.logicSame++; CST.logicSame++; }
      if (worst > .06 && CST.worst.length < 400) CST.worst.push({t: Math.round(now), sit, part, d: +worst.toFixed(3), a: a.key, b: b.key, dl: +Math.hypot(a.lx - b.lx, a.lz - b.lz).toFixed(2), dv: +Math.hypot(a.x - b.x, a.z - b.z).toFixed(2)});
    }
  }
  /* ---------------- шаг 6г: стопы — без проваливания и скольжения ----------------
     1) носок ниже 2,5 см над газоном (поза с согнутыми коленями опускает модель) — фигура приподнимается;
     2) замок опорной стопы (этап 17) — footIK ниже. ?footlock=0 — без подъёма и замка (замер «до»). */
  const FL_ON = Q.get('footlock') !== '0';
  /* этап 17 (23.12, слово владельца «неестественные движения»): опорная стопа ехала по траве. Замер в браузере на настоящем матче: носок,
     стоящий на газоне, двигался в среднем 66 см/с (шагом — 65–86, трусцой — 108, стоя — 25: фигура поворачивается и смещается, а стопы
     едут вместе с ней). Ровный шаг одной записью почти не едет (16 см/с) — едет при разгоне, торможении, повороте, смене и смеси записей:
     частными поправками это не убрать. Общий приём больших футбольных игр — замок стопы: носок, вставший на газон, остаётся в этой точке
     и смотрит туда же, пока запись сама не поднимет ногу; бедро и голень довёрнуты так, чтобы стопа стояла на месте (в плоскости сгиба
     колена из записи; у прямой ноги колено смотрит туда же, куда носок), а если ноги не хватает — таз чуть опускается (FIK.drop).
     «Встал на газон» — носок у газона (FIK.yOn / yOff) и в записи уже не несётся вперёд (FIK.vOn: не быстрее a + b·ход игрока; без этого
     замок ловил ногу посреди переноса — носок на бегу проходит у самой травы — и нога дёргалась; а медленное скольжение у газона —
     не перенос, его замок держит). Не удержать (дальше FIK.dMax стоя
     и FIK.dGo на ходу, нога не достаёт, стопа довёрнута больше FIK.twist) — нога переступает: короткий шаг с подъёмом (FIK.step с,
     до FIK.stepH), по одной ноге за раз; остановился, а ноги врозь — приставляет ногу (FIK.dRest, FIK.tRest). Эпизод во весь рост
     (удар, подкат, падение) ведёт ноги сам — замок отпущен (FIK.act). На общем плане поза считается через кадр — замок считается каждый
     кадр от позы «как в записи» (ik.q).
     Подъём фигуры. Ноги моделей сантиметров на пять длиннее, чем у манекена записей, поэтому фигуру приподнимают, чтобы носок не тонул.
     Раньше подъём считался в каждом кадре заново — по нижнему носку: в опоре фигура поднималась, а в полёте (трусца, бег — обе ноги
     в воздухе) опускалась обратно, и нога перед постановкой 0,1 с скользила носком по самой траве (30–40 см за шаг), а качание таза
     из записи пропадало. Теперь подъём — медленная величина (растёт не быстрее FIK.liftUp, спадает FIK.liftDn): нога приходит на газон
     сверху, как в записи; стопу, которая всё же оказалась ниже газона, поднимает сама нога (k.gy). «Встал на газон» считается и по
     голеностопу (FIK.hOn / hOff): шагом нога приходит на пятку, носок ещё поднят.
     Только показ. ?footik=0 — выключить (и замок, и медленный подъём). */
  const FIK = {on: FL_ON && Q.get('footik') !== '0', yOn: .037, yOff: .056, vOn: [1, .4], vOff: [1.6, .8], vGo: .7, dMax: .28, dGo: .4, dHard: .5, dRest: .12, tRest: .3,
    twist: .6, yaw: .8, rel: .14, step: .17, stepH: .05, reach: .985, fold: .4, drop: .07, dropIn: .05, dropOut: .15, act: .12, hOn: .04, hOff: .055, liftUp: .25, liftDn: .04};
  const IKB = ['LeftUpLeg', 'LeftLeg', 'LeftFoot', 'RightUpLeg', 'RightLeg', 'RightFoot'];
  const _iv = [], _iq = [], _io = V(0, 0, 0), _iy = V(0, 1, 0); let _ish = 0;                       // _io — на сколько сдвинулся носок, _ish — на сколько нога не дотянулась (м)
  for (let i = 0; i < 14; i++) _iv.push(V(0, 0, 0)); for (let i = 0; i < 8; i++) _iq.push(new THREE.Quaternion());
  const ikFoot = () => ({on: false, px: 0, pz: 0, hp: 0, hpOk: false, dx: 0, dy: 0, dz: 0, yo: 0, rx: 0, rz: 0, ryo: 0, rel: 1, forced: false, rh: 0, ax: 0, az: 0, rvx: 0, rvz: 0, short: 0, calm: 0, why: 0, gy: 0});
  const ikDrop = (k, forced, d) => { k.on = false; k.rel = 0; k.rx = k.dx; k.rz = k.dz; k.ryo = k.yo; k.forced = forced; k.calm = 0;
    k.rh = forced ? FIK.stepH * clamp(Math.max(d / .15, Math.abs(k.yo) / FIK.twist), .3, 1) : 0; };
  /* нога i (0 — левая) ставит носок в точку «носок записи + сдвиг k.dx/dy/dz», стопа довёрнута на k.yo вокруг вертикали; drop — на сколько
     опущен таз. probe — только посчитать, на сколько опустить таз, чтобы нога достала. После решения: _io, _ish, колено — _iv[10], голеностоп — _iv[11] */
  function legIK(f, i, k, drop, probe) {
    const B = f.bones, S = i & 1 ? 'Right' : 'Left', arm = i > 1, up = B[S + (arm ? 'Arm' : 'UpLeg')], lo = B[S + (arm ? 'ForeArm' : 'Leg')], ft = B[S + (arm ? 'Hand' : 'Foot')];   // i: 0, 1 — ноги, 2, 3 — руки
    const H = _iv[0].setFromMatrixPosition(up.matrixWorld), K = _iv[1].setFromMatrixPosition(lo.matrixWorld), A = _iv[2].setFromMatrixPosition(ft.matrixWorld);
    const t = _iv[3].setFromMatrixPosition(B[S + (arm ? 'Hand' : 'ToeBase')].matrixWorld).sub(A);                                   // стопа: от голеностопа к носку
    const a = H.distanceTo(K), b = K.distanceTo(A), ha = _iv[4].subVectors(A, H), c0 = ha.length(); _ish = 0; _io.set(0, 0, 0);
    if (a < 1e-3 || b < 1e-3 || c0 < 1e-3) return 0;
    const cs = Math.cos(k.yo), sn = Math.sin(k.yo), tx = t.x * cs + t.z * sn, tz = -t.x * sn + t.z * cs;            // стопа, довёрнутая на k.yo
    const T = _iv[5].set(A.x + k.dx + t.x - tx, A.y + k.dy + k.gy + drop, A.z + k.dz + t.z - tz), cMax = Math.max((a + b) * FIK.reach, Math.min(c0, a + b - 1e-4));
    const ht = _iv[6].subVectors(T, H); let c1 = ht.length();
    if (probe) { const hz = Math.hypot(ht.x, ht.z); return hz >= cMax ? FIK.drop : clamp(H.y - T.y - Math.sqrt(cMax * cMax - hz * hz), 0, FIK.drop); }
    if (c1 > cMax) {                                         // не дотянуться и с опущенным тазом: стопа остаётся на своей высоте, по газону — насколько хватает ноги
      const v = T.y - H.y, hz = Math.hypot(ht.x, ht.z), r = Math.sqrt(Math.max(0, cMax * cMax - v * v));
      if (hz > 1e-4 && r < hz) { _ish = hz - r; T.x = H.x + ht.x * r / hz; T.z = H.z + ht.z * r / hz; ht.subVectors(T, H); c1 = ht.length(); }
    }
    if (c1 < 1e-3) return 0;
    const cc = clamp(c1, (a + b) * FIK.fold, cMax);
    ha.multiplyScalar(1 / c0); ht.multiplyScalar(1 / c1);
    const hk = _iv[7].subVectors(K, H), pole = _iv[8].copy(hk).addScaledVector(ha, -hk.dot(ha)), pl = pole.length();
    if (pl < .05) {                                          // нога почти прямая — плоскости сгиба в записи нет: колено туда же, куда носок
      const fw = _iv[9].set(t.x, 0, t.z); if (fw.lengthSq() < 1e-4) fw.set(Math.sin(f.ry || 0), 0, Math.cos(f.ry || 0));
      fw.addScaledVector(ha, -fw.dot(ha)); if (fw.lengthSq() > 1e-6) pole.addScaledVector(fw.normalize(), .05 - pl);
    }
    if (pole.lengthSq() < 1e-8) return 0;
    pole.normalize().applyQuaternion(_iq[0].setFromUnitVectors(ha, ht));
    const x = (a * a - b * b + cc * cc) / (2 * cc), h = Math.sqrt(Math.max(0, a * a - x * x));
    const Kn = _iv[10].copy(H).addScaledVector(ht, x).addScaledVector(pole, h), An = _iv[11].copy(H).addScaledVector(ht, cc);
    const d1 = _iq[1].setFromUnitVectors(hk.normalize(), _iv[12].subVectors(Kn, H).normalize());                                              // бедро — к новому колену
    const d2 = _iq[2].setFromUnitVectors(_iv[13].subVectors(A, K).normalize().applyQuaternion(d1), _iv[12].subVectors(An, Kn).normalize());   // голень — к новой стопе
    up.parent.matrixWorld.decompose(_iv[12], _iq[3], _iv[13]); up.matrixWorld.decompose(_iv[12], _iq[4], _iv[13]);
    lo.matrixWorld.decompose(_iv[12], _iq[5], _iv[13]); ft.matrixWorld.decompose(_iv[12], _iq[6], _iv[13]);
    const nu = _iq[4].premultiply(d1), nl = _iq[5].premultiply(d1).premultiply(d2);                                                           // бедро и голень в мире
    up.quaternion.copy(_iq[3].invert()).multiply(nu);
    lo.quaternion.copy(_iq[7].copy(nu).invert()).multiply(nl);
    if (k.yo) _iq[6].premultiply(_iq[0].setFromAxisAngle(_iy, k.yo));
    ft.quaternion.copy(_iq[7].copy(nl).invert()).multiply(_iq[6]);                                                                            // стопа смотрит как в записи (плюс доворот k.yo)
    _io.set(An.x + tx - A.x - t.x, An.y - A.y - drop, An.z + tz - A.z - t.z);
    return 1;
  }
  function footIK(f, ik, dt, lt, rt, lift) {
    const free = !f.down3 && ((f.an && f.an.legAct) || 0) < FIK.act, yw = f.root.rotation.y, cy = Math.cos(yw), sy = Math.sin(yw), idt = 1 / Math.max(dt, .004);
    const jump = ik.reset || f.ysJ || Math.hypot(f.x - ik.x, f.z - ik.z) > .8;            // склейка, повтор, вернулась в кадр
    if (jump) { for (const k of [ik.L, ik.R]) Object.assign(k, {on: false, rel: 1, dx: 0, dy: 0, dz: 0, yo: 0, gy: 0, forced: false, short: 0, calm: 0}); ik.vx = ik.vz = ik.pdt = ik.drop = 0; ik.reset = false; }
    else { ik.vx = lerp(ik.vx, (f.x - ik.x) * idt, .4); ik.vz = lerp(ik.vz, (f.z - ik.z) * idt, .4); }   // ход фигуры, м/с
    ik.x = f.x; ik.z = f.z; ik.pdt += dt;
    const vb = Math.hypot(ik.vx, ik.vz), ipd = 1 / Math.max(ik.pdt, .004), go = vb > FIK.vGo;
    for (let i = 0; i < 2; i++) {
      const k = i ? ik.R : ik.L, o = i ? ik.L : ik.R, toe = i ? rt : lt, fb = f.bones[i ? 'RightFoot' : 'LeftFoot'].matrixWorld.elements;
      // носок в записи: скорость по газону = ход фигуры + ход носка относительно фигуры в её осях (поворот на месте — не ход); по свежим позам
      const rx = toe.x - f.x, rz = toe.z - f.z, lx = rx * cy - rz * sy, lz = rx * sy + rz * cy;
      if (jump) { k.rvx = k.rvz = 0; k.ax = lx; k.az = lz; }
      else if (f.posed) { k.rvx = (lx - k.ax) * ipd; k.rvz = (lz - k.az) * ipd; k.ax = lx; k.az = lz; }
      const va = Math.hypot(k.rvx * cy + k.rvz * sy + ik.vx, -k.rvx * sy + k.rvz * cy + ik.vz);
      const stand = (toe.y < (k.on ? FIK.yOff : FIK.yOn) || fb[13] + lift < ik.ank + (k.on ? FIK.hOff : FIK.hOn)) && va < (k.on ? FIK.vOff[0] + FIK.vOff[1] * vb : FIK.vOn[0] + FIK.vOn[1] * vb);
      const hx = toe.x - fb[12], hz = toe.z - fb[14], hd = hx * hx + hz * hz > 9e-4 ? Math.atan2(hx, hz) : null;      // куда смотрит стопа в записи
      if (k.on) {
        k.dx = k.px - toe.x; k.dz = k.pz - toe.z;
        if (hd !== null) { if (!k.hpOk) { k.hp = hd + k.yo; k.hpOk = true; }
          const w = Math.atan2(Math.sin(k.hp - hd), Math.cos(k.hp - hd)); k.yo = clamp(w, -FIK.yaw, FIK.yaw); if (k.yo !== w) k.hp = hd + k.yo; }
        const d = Math.hypot(k.dx, k.dz);
        k.calm = vb < .25 && d > FIK.dRest ? k.calm + dt : 0;
        if (!free || !stand) ikDrop(k, false, d);                                           // запись подняла ногу (или ноги ведёт эпизод)
        else { const why = d > (go ? FIK.dGo : FIK.dMax) ? 1 : k.short > .03 ? 2 : !go && Math.abs(k.yo) > FIK.twist ? 3 : k.calm > FIK.tRest ? 4 : 0;
          if (why && (d > FIK.dHard || !(!o.on && o.forced && o.rel < 1))) { ikDrop(k, true, d); k.why = why; } }   // не удержать — переступает (по одной ноге за раз)
      }
      if (!k.on) {
        if (k.rel < 1) { k.rel = Math.min(1, k.rel + dt / (k.forced ? FIK.step : FIK.rel)); const e = 1 - k.rel * k.rel * (3 - 2 * k.rel);
          k.dx = k.rx * e; k.dz = k.rz * e; k.yo = k.ryo * e; k.dy = k.forced ? Math.sin(Math.PI * k.rel) * k.rh : 0; }
        else { k.dx = k.dy = k.dz = k.yo = 0; k.forced = false; }
        if (free && stand && !(k.forced && k.rel < 1)) { k.on = true; k.forced = false; k.px = toe.x + k.dx; k.pz = toe.z + k.dz; k.hpOk = hd !== null; if (k.hpOk) k.hp = hd + k.yo; k.dy = 0; k.calm = 0; }
      }
      k.gy = Math.max(0, .025 - toe.y - k.dy);                 // стопа не ниже газона
      if (f.posed) k.short = 0;
    }
    if (f.posed) ik.pdt = 0;
    let need = 0;                                            // таз: на сколько опустить, чтобы ноги достали до своих точек
    for (let i = 0; i < 2; i++) { const k = i ? ik.R : ik.L; if (k.on || k.rel < 1 || k.gy > .002) need = Math.max(need, legIK(f, i, k, 0, true)); }
    ik.drop += (need - ik.drop) * (1 - Math.exp(-dt / (need > ik.drop ? FIK.dropIn : FIK.dropOut))); if (ik.drop < .001 && !need) ik.drop = 0;
    const B_ = f.body, dp = ik.drop;
    for (let i = 0; i < 2; i++) {
      const k = i ? ik.R : ik.L, toe = i ? rt : lt;
      if (!dp && Math.abs(k.dx) + Math.abs(k.dy + k.gy) + Math.abs(k.dz) < .002 && Math.abs(k.yo) < .01) continue;
      if (!legIK(f, i, k, dp, false)) continue;
      toe.add(_io);
      if (f.posed) { k.short = _ish; if (k.on && _ish > 0) { k.px = toe.x; k.pz = toe.z; } }   // нога не достала — точка замка там, где стопа на самом деле (решает свежая поза)
      if (B_.ll && B_.rl) { (i ? B_.rl : B_.ll).copy(_iv[10]).y -= dp; (i ? B_.rf : B_.lf).copy(_iv[11]).y -= dp; }
    }
    if (dp) { f.root.position.y -= dp; for (const n of ['h', 'n', 'hd', 'lh', 'rh', 'lu', 'ru']) if (B_[n]) B_[n].y -= dp; }
  }
  /* Нога достаёт мяч (27.12, слово владельца «удар не совпадает с касанием мяча»; только в живой симуляции: там касание известно заранее —
     SIM.touch в track.js). Замер до правки: в миг паса или удара стопа в 49 см от мяча, ближе 15 см — ни разу. Теперь к касанию носок
     приходит к мячу с той стороны, откуда бьют (у приёма — откуда мяч прилетел бы в ногу), тем же дотягиванием ноги, что и замок стопы (legIK),
     и плавно отпускается. Дальше TIK.max нога не тянется. ?touchik=0 — выключить. */
  /* Этап 7 (28.12): нога проходит через мяч. Замер до правки: в миг удара стопа почти стояла (0–0,5 м/с вперёд) — её держали в точке касания.
     Теперь точка, к которой тянется носок, сама движется по пути удара: сзади — через мяч — вперёд и чуть вверх, со скоростью по силе удара;
     при ведении — короткий толчок по ходу, при приёме нога уступает мячу. ?swing=0 — выключить. */
  const TIK = {on: Q.get('touchik') !== '0', swing: Q.get('swing') !== '0', pre: .17, preK: .2, post: .11, max: .9, tau: .022, lunge: Q.get('lunge') === '0' ? 0 : .45};
  const _tk = {dx: 0, dy: 0, dz: 0, yo: 0, gy: 0};
  function touchIK(f, p, dt) {
    if (!TIK.on || !window.SIM || !SIM.on || !SIM.touch || f.t > 1 || f.down3 || !f.bones.LeftToeBase || !f.bones.RightToeBase) return;
    const c = SIM.touch(p.t + ':' + p.s), k = f.tik || (f.tik = {w: 0, x: 0, y: 0, z: 0, i: 1, c: null});
    let w = 0;
    const pre = c && c.strike ? TIK.preK : TIK.pre;
    if (c && c.dt < pre && c.dt > -TIK.post) w = c.dt > 0 ? sm01(1.12 * (1 - c.dt / pre)) : sm01(1 + c.dt / TIK.post);
    if (w <= 0 && k.w < .01) { k.w = 0; k.c = null; return; }
    f.root.updateMatrixWorld(true);
    if (c && w > 0) {
      const a = f.bones.LeftToeBase.matrixWorld.elements, b = f.bones.RightToeBase.matrixWorld.elements, bx = X3(c.x), bz = Z3(c.y);
      if (k.c !== c) { k.c = c; const i = c.foot ? (c.foot === 'R' ? 1 : 0) : Math.hypot(a[12] - bx, a[14] - bz) < Math.hypot(b[12] - bx, b[14] - bz) ? 0 : 1; if (i !== k.i) k.w = 0; k.i = i; }
      const ux = c.out ? -Math.cos(c.dir) : f.x - bx, uz = c.out ? -Math.sin(c.dir) : f.z - bz, l = Math.hypot(ux, uz) || 1, r = .13;
      k.x = bx + ux / l * r; k.z = bz + uz / l * r; k.y = clamp(c.h * HK + .05, .045, .95);
      if (TIK.swing) {
        const cx = Math.cos(c.dir), cz = Math.sin(c.dir), run = Math.max(0, ((p.ux || 0) * cx + (p.uy || 0) * cz) * K), L = c.strike ? .5 : c.out ? .24 : .12;
        const v = c.strike ? clamp(.7 * c.v, 4.5, 13) : c.out ? run + clamp(.5 * c.v, 1, 3) : Math.min(2.2, .22 * c.v), s = L * Math.tanh(-v * c.dt / L);
        k.x += cx * s; k.z += cz * s; if (c.out) k.y += s * s / 1.8;
      }
    }
    k.w += (w - k.w) * (1 - Math.exp(-dt / TIK.tau));
    /* Выпад: у отбора, блока и приёма мяч бывает дальше, чем достаёт нога (замер: стопа в 40–60 см от мяча). Тело подаётся к мячу ровно на недостающее,
       не дальше TIK.lunge. У удара и паса мяч всегда у ноги — там тело не трогаем. */
    if (TIK.lunge && !(k.c && k.c.strike)) {
      const s = k.i ? 'Right' : 'Left', H = _rh.setFromMatrixPosition(f.bones[s + 'UpLeg'].matrixWorld), n = _re.setFromMatrixPosition(f.bones[s + 'Leg'].matrixWorld), a = H.distanceTo(n);
      const hx = H.x, hy = H.y, hz = H.z, b = n.distanceTo(_rh.setFromMatrixPosition(f.bones[s + 'Foot'].matrixWorld)), len = (a + b) * .97 + .1, gap = Math.hypot(k.x - hx, k.z - hz);
      const over = clamp(gap - Math.sqrt(Math.max(.04, len * len - (hy - k.y) * (hy - k.y))), 0, TIK.lunge);
      k.lg = (k.lg || 0) + (over - (k.lg || 0)) * (1 - Math.exp(-dt / .03));
      if (k.lg > .004 && gap > .01) { f.root.position.x += (k.x - hx) / gap * k.lg * k.w; f.root.position.z += (k.z - hz) / gap * k.lg * k.w; f.root.updateMatrixWorld(true); f.bodyAt = -1; }
    } else k.lg = 0;
    const T_ = (k.i ? f.bones.RightToeBase : f.bones.LeftToeBase).matrixWorld.elements;
    let dx = (k.x - T_[12]) * k.w, dy = (k.y - T_[13]) * k.w, dz = (k.z - T_[14]) * k.w; const d = Math.hypot(dx, dy, dz), m = d > TIK.max ? TIK.max / d : 1;
    if (d < .004) return;
    _tk.dx = dx * m; _tk.dy = dy * m; _tk.dz = dz * m;
    if (legIK(f, k.i, _tk, 0, false)) f.bodyAt = -1;
  }
  /* Голова и руки приходят к мячу (этап 4, 28.12; только живая симуляция). Замер до правки: в миг удара головой от головы до мяча 76–94 см,
     у вратаря от руки до мяча 60–100 см. Теперь к касанию (SIM.reach в track.js) тело подпрыгивает или подаётся к мячу — не дальше
     BR.max вбок и BR.up вверх, руки дотягиваются (legIK с руками), после — плавно назад. Пойманный мяч руки держат, пока он в руках.
     ?bodyreach=0 — выключить. */
  const BR = {on: Q.get('bodyreach') !== '0', pre: .3, post: .3, max: .55, up: .62, dn: .45, tau: .03, head: .23, hand: .15};
  const _rh = new THREE.Vector3(), _re = new THREE.Vector3();
  function bodyReach(f, p, dt) {
    if (!BR.on || !window.SIM || !SIM.on || !SIM.reach || f.t > 1 || !f.bones.Head || !f.bones.LeftHand || !f.bones.RightHand) return;
    const id = p.t + ':' + p.s, c = SIM.reach(id), held = SIM.inHands(id), k = f.brk || (f.brk = {w: 0, x: 0, y: 0, z: 0, sx: 0, sy: 0, sz: 0, head: false, both: true, dx: 0, dz: 0});
    let w = 0;
    if (c && c.dt < BR.pre && c.dt > -BR.post) w = c.dt > 0 ? sm01(1 - c.dt / BR.pre) : sm01(1 + c.dt / BR.post);
    if (held && !(c && c.dt > 0)) w = 1;
    if (w <= 0 && k.w < .01) { k.w = 0; k.sx = k.sy = k.sz = 0; return; }
    if (w > 0) {
      if (held && !(c && c.dt > 0)) { k.x = X3(ball.x); k.y = .11 + Math.max(0, ball.h) * HK; k.z = Z3(ball.y); k.head = false; k.both = true; }
      else { k.x = X3(c.x); k.y = .11 + c.h * HK; k.z = Z3(c.y); k.head = c.head; k.chest = c.chest; k.both = c.both; k.dx = Math.cos(c.dir); k.dz = Math.sin(c.dir); }
    }
    k.w += (w - k.w) * (1 - Math.exp(-dt / BR.tau));
    f.root.updateMatrixWorld(true);
    let ex, ey, ez;
    if (k.head && k.chest) {                                 // грудь — за мячом по его ходу
      _rh.setFromMatrixPosition((f.bones.Spine2 || f.bones.Spine1).matrixWorld);
      ex = k.x + k.dx * .24 - _rh.x; ey = k.y - .04 - _rh.y; ez = k.z + k.dz * .24 - _rh.z;
    } else if (k.head) {                                     // лоб — с той стороны мяча, откуда его бьют
      _rh.setFromMatrixPosition(f.bones.Head.matrixWorld);
      ex = k.x - k.dx * BR.head * .8 - _rh.x; ey = k.y - BR.head * .5 - _rh.y; ez = k.z - k.dz * BR.head * .8 - _rh.z;
    } else {                                                 // чего руке не хватает от плеча до мяча — добирает тело
      ex = ey = ez = 0; let best = k.both ? -9 : 9;                                       // ловит двумя — тело идёт за дальней рукой, отбивает одной — за ближней
      for (const S of ['Left', 'Right']) {
        _rh.setFromMatrixPosition(f.bones[S + 'Arm'].matrixWorld); _re.setFromMatrixPosition(f.bones[S + 'ForeArm'].matrixWorld); const a = _rh.distanceTo(_re);
        const b = _re.distanceTo(_rh.setFromMatrixPosition(f.bones[S + 'Hand'].matrixWorld)); _rh.setFromMatrixPosition(f.bones[S + 'Arm'].matrixWorld);
        const x = k.x - _rh.x, y = k.y - _rh.y, z = k.z - _rh.z, d = Math.hypot(x, y, z), m = d - (a + b) * .96 - BR.hand;
        if (k.both ? d > best : d < best) { best = d; const q = m > 0 ? m / d : 0; ex = x * q; ey = y * q; ez = z * q; k.i = S === 'Left' ? 2 : 3; }
      }
    }
    const h = Math.hypot(ex, ez), q = h > BR.max ? BR.max / h : 1;
    ex *= q; ez *= q; ey = clamp(ey, k.head ? 0 : -BR.dn, BR.up);
    const g = 1 - Math.exp(-dt / .035); k.sx += (ex - k.sx) * g; k.sy += (ey - k.sy) * g; k.sz += (ez - k.sz) * g;
    f.root.position.x += k.sx * k.w; f.root.position.y += k.sy * k.w; f.root.position.z += k.sz * k.w; f.root.updateMatrixWorld(true); f.bodyAt = -1;
    if (k.head) return;
    if (k.sy < -.01) for (const i of [0, 1]) {               // присел к низкому мячу: ноги сгибаются, стопы остаются на газоне
      const y = f.bones[i ? 'RightToeBase' : 'LeftToeBase'].matrixWorld.elements[13];
      if (y < .03) { _tk.dx = _tk.dz = 0; _tk.dy = .03 - y; legIK(f, i, _tk, 0, false); }
    }
    const sx = Math.cos(f.root.rotation.y), sz = -Math.sin(f.root.rotation.y);                  // вправо-влево от корпуса: ладони — по бокам мяча
    for (const i of k.both ? [2, 3] : [k.i]) {
      const e = f.bones[(i & 1 ? 'Right' : 'Left') + 'Hand'].matrixWorld.elements;
      let tx = k.x, tz = k.z; const ty = k.y;
      if (k.both) { const sd = i & 1 ? -1 : 1; tx += sx * sd * .11; tz += sz * sd * .11; }
      let dx = tx - e[12], dy = ty - e[13], dz = tz - e[14]; const d = Math.hypot(dx, dy, dz), m = Math.max(0, d - (k.both ? .06 : BR.hand)) / (d || 1) * k.w;
      if (d * m < .004) continue;
      _tk.dx = dx * m; _tk.dy = dy * m; _tk.dz = dz * m; legIK(f, i, _tk, 0, false);
    }
  }
  function footLock(f, dt, now) {
    if (f.t > 1 || f.bench || f.staff || !f.bones.LeftToeBase || (!FL_ON && !STATQ)) return;
    if (FIK.on && f.ik === undefined) f.ik = IKB.every(n => f.bones[n]) && f.bones.RightToeBase && f.bones.LeftUpLeg.parent
      ? {q: IKB.map(() => new THREE.Quaternion()), has: false, reset: true, t: -1e9, x: f.x, z: f.z, vx: 0, vz: 0, pdt: 0, drop: 0, lift: 0, L: ikFoot(), R: ikFoot(),
        ank: .025 + clamp((f.rig.bindPos.LeftFoot.y - f.rig.bindPos.LeftToeBase.y) * f.root.getWorldScale(_iv[0]).y, .05, .13)} : null;   // голеностоп, когда стопа стоит на газоне
    const ik = FIK.on ? f.ik : null;
    if (ik) {                                                // ноги «как в записи»: свежая поза — запомнить, старая (поза через кадр) — вернуть и поставить стопы заново
      if (now - ik.t > 250 || now < ik.t) { ik.has = false; ik.reset = true; } ik.t = now;
      if (f.posed) { for (let i = 0; i < 6; i++) ik.q[i].copy(f.bones[IKB[i]].quaternion); ik.has = true; }
      else if (ik.has) for (let i = 0; i < 6; i++) f.bones[IKB[i]].quaternion.copy(ik.q[i]);
    }
    f.lkx = (f.lkx || 0) * Math.exp(-dt * 4); f.lkz = (f.lkz || 0) * Math.exp(-dt * 4);
    f.root.position.x += f.lkx; f.root.position.z += f.lkz;
    f.bodyAt = -1; const B_ = bodyOf(f), lt = B_.lt, rt = B_.rt; if (!lt || !rt) return;
    const lo = Math.min(lt.y, rt.y), need = FL_ON && lo < .025 ? .025 - lo : 0;
    const lift = !ik ? need : ik.lift = ik.reset ? need : need > ik.lift ? Math.min(need, ik.lift + FIK.liftUp * dt) : Math.max(need, ik.lift - (f.down3 ? .4 : FIK.liftDn) * dt);
    f.root.position.y = lift; lt.y += lift; rt.y += lift;
    if (ik && ik.has) footIK(f, ik, dt, lt, rt, lift);
    let mx = 0, mz = 0, n = 0;
    for (const [s, p] of [['lt', lt], ['rt', rt]]) {
      const prev = f['_' + s];
      if (prev && p.y < .035 && prev.y < .035) { const dx = p.x - prev.x, dz = p.z - prev.z;
        if (STATQ) { FOOT.slide += Math.hypot(dx, dz); FOOT.time += dt; FOOT.n++; }
        mx += dx; mz += dz; n++; }
      f['_' + s] = p.clone();
    }
    if (FL_ON && n && Q.get('footlock') === '2') {   // сдвиг корня по опорной стопе — замер показал хуже (ступни дёргает), выключен; ?footlock=2 — включить
      const cx = -mx / n * .8, cz = -mz / n * .8; f.lkx = clamp(f.lkx + cx, -.25, .25); f.lkz = clamp(f.lkz + cz, -.25, .25);
      f.root.position.x += cx; f.root.position.z += cz;
      for (const s of ['_lt', '_rt']) if (f[s]) { f[s].x += cx; f[s].z += cz; }
    }
  }
  const _fr = new THREE.Frustum(), _pm = new THREE.Matrix4(), _sph = new THREE.Sphere(V(0, 0, 0), 1.8);
  const esc = s => String(s).replace(/[&<>]/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;'}[c]));

  /* ---------------- кольца под участниками эпизода (золотое) и вышедшими на замену (зелёное), карточки над игроками ---------------- */
  const ringGeo = new THREE.RingGeometry(.52, .62, 40).rotateX(-Math.PI / 2);
  const ringPool = [];
  function ringAt(i, x, z, col, s) {
    let r = ringPool[i];
    if (!r) { r = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({color: col, transparent: true, opacity: .9, depthWrite: false, toneMapped: false})); r.renderOrder = 3; scene.add(r); ringPool[i] = r; }
    r.material.color.set(col); r.position.set(x, .03, z); r.scale.setScalar(s); r.visible = true;
  }
  const cardMat = {yellow: new THREE.SpriteMaterial({color: 0xfacc15, depthTest: false, toneMapped: false}), red: new THREE.SpriteMaterial({color: 0xdc2626, depthTest: false, toneMapped: false})};
  const cardPool = [];

  /* 20.11 (после видео: «игроки ведут себя хаотично»): корпус фигуры поворачивался мгновенно за углом из логики — в ~5 % кадров быстрее
     оборота в секунду (до ~920°/с). Теперь доворачивается плавно: не быстрее 320°/с и с мягким торможением (разворот на 180° — ~0,6 с).
     Сразу, без доворота: новая фигура, фигура вернулась в кадр после паузы, склейка/повтор, скачок положения больше 1,5 м.
     Логика и движения (f.yaw) не меняются — сглажен только показ. ?yaw6p=0 — как было. */
  const YAW6P = Q.get('yaw6p') !== '0';
  const YAW_TOP = 8.5;   // рад/с ≈ 490°/с
  const YAW_SM = 8;      // доворот показа к курсу логики, рад/с (логика сама не быстрее 7)
  function yawSm(f, tgt, dt, now, rp) {
    if (!YAW6P) return tgt;
    const jump = f.ysX === undefined || Math.hypot(f.x - f.ysX, f.z - f.ysZ) > 1.5 || now - f.ysT > 300 || rp !== f.ysRp;
    f.ysX = f.x; f.ysZ = f.z; f.ysT = now; f.ysRp = rp;
    f.ysJ = jump;
    if (jump) return f.ys = tgt;
    // 23.12: курс логики уже по-человечески плавный (BODY.spin, 7 рад/с), а показ отставал от него (5,6 рад/с и запаздывание ~0,07 с): логика
    // считала, что корпус уже по ходу, и разгоняла игрока — фигура полсекунды ехала боком или спиной. Теперь показ успевает за логикой
    const d = Math.atan2(Math.sin(tgt - f.ys), Math.cos(tgt - f.ys)), lim = YAW_SM * dt;
    return f.ys += clamp(d * (1 - Math.exp(-dt * 26)), -lim, lim);
  }
  // «прикол» с бутылкой тренера: одна маленькая сетка, видна только во время сценки
  const GAG = Q.get('gag') !== '0';
  // 21.11: по умолчанию включён только тренер с бутылкой — он виден хорошо. Симулянт, судья и вратарь срабатывают, но в кадр почти не попадают
  // (режиссёр в этот момент занят своим крупным планом или повтором) — пока только для отладки: ?gag=1 (каждое событие) или ?gag=2
  const GAGX = GAG && (Q.get('gag') === '1' || Q.get('gag') === '2');
  /* общий показ «прикола»: без подписей (решение владельца) — только само действие и, если режиссёр сейчас не занят крупным планом, врезка камеры на фигуру.
     Не чаще одного в 45 с (любого вида), каждый — примерно на третье подходящее событие (?gag=1 — на каждое и без паузы).
     Только показ в 3D: на матч, счёт и время не влияет, в 2D и в ленте этого нет. Счётчики — __m3.gags. */
  const GAGS = {last: -1e9, n: {}}; STAT.gags = GAGS.n;
  const GAGF = Q.get('gag') === '1' || Q.get('gag') === '3';   // для проверок: каждое событие и без паузы (3 — только тренер)
  const gagChance = seed => GAGF || Math.floor(seed) % 3 === 0;
  const GAG4 = Q.get('gag') === '4';                          // проверка: тренер едет на коленях после каждого гола
  const KS = {run: 800, slide: 3000, hold: 4300, up: 5500, back: 9500, runM: 2.2, slideM: 4.6};
  function gagShow(kind, x, z, y, text, o) {
    o = o || {}; const nowP = performance.now(), busy = eventClose() || !C.wideCam || CUT.until > nowP;
    if (!GAG || DR.h > 0 || (o.needCut && busy)) return false;
    if (!GAGF && !o.force && nowP - GAGS.last < 45000) return false;
    GAGS.last = nowP; GAGS.n[kind] = (GAGS.n[kind] || 0) + 1; STAT.gagN = (STAT.gagN || 0) + 1;
    if (!busy) { Object.assign(CUT, {until: nowP + (o.ms || 2400), az: o.az ?? Math.PI / 2, el: o.el ?? .18, dist: o.dist || 8.5}); CUT.look.set(x, y, z); }
    // 21.11, решение владельца: «не стоит ничего подписывать, прикол — это сцена и всё» — подписи нет (text остаётся только для журнала)
    (STAT.gagLog || (STAT.gagLog = [])).push(text);
    return true;
  }
  const bottle = new THREE.Group(); bottle.visible = false; scene.add(bottle);   // спортивная бутылка: корпус, крышка, полоска
  { const body = new THREE.Mesh(new THREE.CylinderGeometry(.036, .04, .19, 10), new THREE.MeshLambertMaterial({color: 0x38bdf8, emissive: 0x0b3350}));
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(.02, .034, .05, 10), new THREE.MeshLambertMaterial({color: 0x111827})); cap.position.y = .12;
    const band = new THREE.Mesh(new THREE.CylinderGeometry(.041, .041, .045, 10), new THREE.MeshLambertMaterial({color: 0xf8fafc})); band.position.y = .01;
    bottle.add(body, cap, band); bottle.scale.setScalar(1.25); }   // крупнее настоящей — как и мяч: иначе на экране телефона это 3–4 точки
  /* бутылка тренера (доводка 21.11): до броска — в поднятой руке; отпускается на пике скорости кисти в записи броска (с её же
     скоростью и направлением), дальше летит по-настоящему: тяжесть, отскоки от газона с потерей скорости, кувыркается, катится и лежит */
  const _bh = [V(0, 0, 0), V(0, 0, 0)], _bp = V(0, 0, 0);
  function bottleTick(f, g, dt) {
    const B = f.gag; if (!B) return;
    const a = f.an && f.an.act, thr = a && a.name === 'goalkeeper_overhand_throw' ? a.t : -1;
    if (!B.fly) {                                               // в руке
      f.root.updateMatrixWorld(true);
      const R_ = f.bones.RightHand, L_ = f.bones.LeftHand; if (!R_ || !L_) { bottle.visible = false; return; }
      R_.getWorldPosition(_bh[0]); L_.getWorldPosition(_bh[1]);
      if (B.hand === undefined && thr > .45) B.hand = _bh[0].y >= _bh[1].y ? 0 : 1;      // бросает та рука, что поднята в замахе
      const h = _bh[B.hand ?? 0];
      bottle.visible = true; bottle.position.copy(h); bottle.position.y += .06; bottle.rotation.set(.5, 0, .3);
      if (B.hp && dt > 0) { _bp.copy(h).sub(B.hp).divideScalar(dt); const sp = _bp.length();
        // пик скорости кисти пройден (скорость пошла вниз после > 3,5 м/с) — отпускает; запасной срок — 2,1 с записи
        if (thr > .5 && B.hand !== undefined && ((B.sp > 3.5 && sp < B.sp) || thr > 2.1)) {
          const v = V(1.9, 3.4, (f.z > 0 ? -1 : 1) * .9);   // в сторону поля и чуть к камере, недалеко (2–3 м): отскок остаётся в кадре; от поворота корпуса в записи не зависит   // вперёд по взгляду тренера (в сторону поля) и чуть вверх: скорость кисти в записи слишком разная от кадра к кадру
          B.fly = {p: h.clone(), v, spin: 0, rest: false, n: 0}; }
        B.sp = sp; B.vel = (B.vel || V(0, 0, 0)).copy(_bp); }
      B.hp = (B.hp || V(0, 0, 0)).copy(h);
      return;
    }
    const F = B.fly; bottle.visible = true;
    if (!F.rest) {
      F.v.y -= 9.8 * dt; F.p.addScaledVector(F.v, dt); F.spin += dt * (10 + F.v.length() * 1.5);
      if (F.p.y < .05) { F.p.y = .05; F.n++;
        if (Math.abs(F.v.y) < 1.1) { F.v.y = 0; F.v.x *= .9; F.v.z *= .9; if (Math.hypot(F.v.x, F.v.z) < .25) F.rest = true; }   // катится и останавливается
        else { F.v.y = -F.v.y * .42; F.v.x *= .62; F.v.z *= .62; } }
      bottle.position.copy(F.p); bottle.rotation.set(F.spin, Math.atan2(F.v.x, F.v.z), F.v.y === 0 ? Math.PI / 2 : .4);
    } else { bottle.position.copy(F.p); bottle.rotation.z = Math.PI / 2; }
  }
  /* 02.12.2026, слова владельца: «чтоб он не молился, молится у нас врач, а поднимал руки вверх». Ноги и корпус — из записи стойки на
     коленях, руки поднимаются здесь: плечо и предплечье каждой руки доворачиваются в нужную сторону (вверх и в стороны, кулаки
     слегка трясутся). Только у тренера и только во время сценки — четыре кости в кадр. k — доля (плавное начало). */
  const _aq = [new THREE.Quaternion(), new THREE.Quaternion(), new THREE.Quaternion()], _ad = [V(0, 0, 0), V(0, 0, 0), V(0, 0, 0)];
  function aimBone(B, Cb, dir, k) {                               // кость B смотрит на свою дочернюю Cb — довернуть это направление к dir (в мире)
    B.getWorldPosition(_ad[0]); Cb.getWorldPosition(_ad[1]); _ad[1].sub(_ad[0]).normalize();
    _aq[0].setFromUnitVectors(_ad[1], dir); B.getWorldQuaternion(_aq[1]); _aq[1].premultiply(_aq[0]);
    B.parent.getWorldQuaternion(_aq[2]).invert(); _aq[2].multiply(_aq[1]);
    B.quaternion.slerp(_aq[2], k); B.updateMatrixWorld(true);
  }
  function armsUp(f, now, k) {
    if (!(k > 0)) return;
    f.root.updateMatrixWorld(true);
    const sh = Math.sin(now / 95) * .07;                          // кулаки трясутся
    for (const [nm, sd] of [['Left', 1], ['Right', -1]]) {
      const A_ = f.bones[nm + 'Arm'], F_ = f.bones[nm + 'ForeArm'], H_ = f.bones[nm + 'Hand']; if (!A_ || !F_ || !H_) return;
      aimBone(A_, F_, _ad[2].set(sd * .62, .78, .08).normalize().applyQuaternion(f.root.quaternion), k);              // плечо — вверх и в сторону
      aimBone(F_, H_, _ad[2].set(sd * (.30 + sh), .94, .14 + sh).normalize().applyQuaternion(f.root.quaternion), k);  // предплечье — почти вверх
    }
  }
  /* ---------------- кадр ---------------- */
  let last = 0, nFig = 0, lastList = [];
  const fpsEl = $('m3fps'); if (Q.get('fps') === '1') fpsEl.style.display = 'block';
  const perfBuf = [];
  M.render = (now, Rp) => {
    if (!S) return;
    const t0r = performance.now(), gap = last ? now - last : 0;
    const dt = last ? clamp((now - last) / 1000, 0, .1) : 1 / 60; last = now;
    Qt.gap = gap;
    renderer.info.reset();
    droneTick(now, dt);                                           // шаг 6п: перерыв — дрон
    stad.update(now, dt);
    // фигуры: тот же список, что рисует 2D (повтор — записанные), ушедшие в тоннель не видны
    const list = Rp ? Rp.list : [...Object.values(players), ...gone]; lastList = list;
    for (const f of figs.values()) f.used = false;
    let ri = 0, ci = 0; NMR.length = 0;
    const SEPW = separate(list, now, dt);                       // шаг 6в: фигуры не проходят друг сквозь друга (только показ)
    for (const p of list) {
      if (!(p.x > TUNNEL.x + 6)) continue;
      const k = (p.t || 0) + ':' + p.s + ':' + p.n;
      let f = figs.get(k);
      if (!f) { f = makeFig(p); if (!f) continue; f.key = k; figs.set(k, f); }
      f.used = true;
      figKit(f, p);
      let F3 = p.f3 && now - p.f3.at < 200 ? p.f3 : {down: false, active: false, v: Math.hypot(p.vx || 0, p.vy || 0), pz: p.pose && now < p.pose.until ? p.pose.k : null};
      if (GAGX && !Rp) {
        const med = typeof medic !== 'undefined' && medic;
        // «симулянт»: упал после фола (не травма — врачи не выбегали), полежал и встал — машет рукой, будто ничего не было
        if (F3.down && !f.simT) f.simT = typeof curAct !== 'undefined' && curAct && curAct.a === 'foul' && !med ? now : -1;
        if (!F3.down && f.simT) { const d = now - f.simT;
          if (f.simT > 0 && d > 900 && d < 8000 && !med && gagChance(f.simT)) f.simWait = now + 9000;   // встал — ждём, пока режиссёр освободит камеру (повтор, крупный план)
          f.simT = 0; }
        // «вратарь тянет время»: удар от ворот (restart сцены), его команда ведёт в счёте, мяч уже стоит — оглядывается и не спешит
        // (не во время гола и празднования: мяч стоит на газоне в поле не меньше 0,4 с, а не лежит в сетке)
        const gkOk = p.gk && typeof restart !== 'undefined' && restart && restart.t === p.t && restart !== f.gagRs && !holder && restart.until > performance.now()
          && S.teams[p.t].score > S.teams[1 - p.t].score && Math.hypot(X3(ball.x) - X3(p.x), Z3(ball.y) - Z3(p.y)) < 4
          && Math.hypot(cam.bvx || 0, cam.bvy || 0) < 25 && !(ball.h > 1) && Math.abs(Z3(ball.y)) < 394 * K - 2.5
          && !(typeof crowd !== 'undefined' && crowd && crowd.kind === 'celebrate' && now - crowd.t0 < 15000) && !(typeof flash !== 'undefined' && false);
        f.gkStill = gkOk ? (f.gkStill || now) : 0;
        if (gkOk && now - f.gkStill > 400) {
          f.gagRs = restart;
          if (gagChance(restart.until) && gagShow('gk', X3(p.x), Z3(p.y), 1, '⏳ Вратарь «' + String(S.teams[p.t].name || '').slice(0, 18) + '» не торопится: счёт устраивает', {az: Z3(p.y) > 0 ? -Math.PI / 2 : Math.PI / 2})) { f.gagPz = 'watch'; f.gagUntil = now + 2000; }
        }
        if (f.simWait && (now > f.simWait || F3.down)) f.simWait = 0;
        if (f.simWait && !F3.pz && gagShow('sim', f.x, f.z, 1.05, '🎭 №' + p.n + ' ' + nameOf(p.nm) + ': только что катался — уже в порядке', {needCut: true, ms: 2300, dist: 7, az: Math.atan2(Math.cos(f.yaw), Math.sin(f.yaw)) + .3})) { f.simWait = 0; f.gagPz = 'call'; f.gagUntil = now + 2300; }
        if (f.gagUntil > now && !F3.down && !F3.pz) F3 = Object.assign({}, F3, {pz: f.gagPz});
      }
      const so = SEPW.get(k) || ZERO2;
      const grow = Math.hypot(so[0], so[1]) > Math.hypot(f.ox || 0, f.oz || 0);     // расходятся быстро (0,05 с), возвращаются мягко (0,25 с)
      const sk = window.__m3instant ? 1 : Math.min(1, dt / (grow ? .05 : .25));   // __m3instant — для картинки «до/после» в одном кадре
      /* этап 20 (24.12, слово владельца «летания игроков»): замер — раздвигая тела, показ сдвигал игрока на 0,6–0,9 м за 0,08 с (до 17 м/с):
         он «перелетал» в сторону. Теперь сдвиг — не быстрее SEP_V, как шаг в сторону */
      { const ex = (so[0] - (f.ox || 0)) * sk, ez = (so[1] - (f.oz || 0)) * sk, e = Math.hypot(ex, ez), c = e > SEP_V * dt && !window.__m3instant ? SEP_V * dt / e : 1;
        f.ox = (f.ox || 0) + ex * c; f.oz = (f.oz || 0) + ez * c; }
      /* этап 20 (24.12, «летания игроков»): замер — после подката и падения запись ещё лежит или встаёт (до 1,6 с), а логика уже уводит игрока
         бегом: лежащий ехал по газону 2–3 м. Теперь, пока таз у газона, показ держит его на месте (дальше скольжения GLIDE.v не едет), а когда
         встал — догоняет своё место шагом (GLIDE.back). Не дальше GLIDE.max; вратаря, скачок положения и повтор не трогаем */
      { const X0 = X3(p.x), Z0 = Z3(p.y), mx = X0 - (f.rX ?? X0), mz = Z0 - (f.rZ ?? Z0), m = Math.hypot(mx, mz); f.rX = X0; f.rZ = Z0;
        let gx = f.gX || 0, gz = f.gZ || 0;
        if (!GLIDE.on || f.t > 1 || p.gk || f.bench || m > 1.2 || Rp) gx = gz = 0;
        else if (f.an.lowT && now - f.an.lowT > GLIDE.ms && !p.lie && !p.hurt) {   // унесённый на носилках едет вместе с ними
          const free = Math.min(1, GLIDE.v * dt / Math.max(m, 1e-6)); gx -= mx * (1 - free); gz -= mz * (1 - free); }
        else if (gx || gz) { const g = Math.hypot(gx, gz), s = Math.max(0, g - GLIDE.back * dt) / g; gx *= s; gz *= s; }
        const g = Math.hypot(gx, gz); if (g > GLIDE.max) { gx *= GLIDE.max / g; gz *= GLIDE.max / g; }
        f.gX = gx; f.gZ = gz; }
      f.x = X3(p.x) + f.ox + f.gX; f.z = Z3(p.y) + f.oz + f.gZ; f.yaw = A.yawOf(p.ang || 0);
      f.down3 = !!F3.down; f.act3 = !!F3.active; f.fresh3 = !!p.fresh; f.gk3 = !!p.gk; f.lx = X3(p.x); f.lz = Z3(p.y);   // шаг 6к: для разведения и замера касаний
      // шаг 6ж: на общем плане — поза через кадр (фигуры мелкие; экономия процессора на телефоне)
      f.adt = (f.adt || 0) + dt;
      // шаг 6к: облегчённое качество — поза через кадр на любом плане; фигура вне кадра — раз в 4 кадра (её не видно, стопы и касания не нужны)
      const fr_ = (STAT.frames || 0) + (f.seed & 3), skipA = f.off && !F3.active && Q.get('q6k') !== '0' ? fr_ % 4 !== 0 : (C.wideCam || (Qt.tier < 2 && Q.get('q6k') !== '0')) && Qt.lowCpu !== false && fr_ % 2 !== 0;
      if (!skipA) { A.animate(C, f, p, F3, now, f.adt); f.adt = 0; }
      const mixd = SMO && A.smooth(f, !skipA, now);              // этап 20: между посчитанными позами — промежуточная
      f.posed = !skipA || mixd;                                         // поза в этом кадре посчитана заново (на общем плане — через кадр)
      if (f.rimU) { const kk = kitOf(f.t), c = f.gk ? kk.gk.c1 : kk.c1, n = parseInt(c.slice(1), 16), lum = ((n >> 16) * .299 + ((n >> 8) & 255) * .587 + (n & 255) * .114) / 255;
        const wantA = (C.wideCam ? .34 : .16) * (lum < .25 ? 1.3 : .7); f.rimU.value.set(lum < .25 ? .85 : 1, lum < .25 ? .9 : 1, 1, lerp(f.rimU.value.w, wantA, Math.min(1, dt * 3))); }
      f.root.position.set(f.x, 0, f.z);
      { const tg = yawSm(f, f.yaw, dt, now, !!Rp) + (f.an.yawAdd || 0);   // 22.12: показанный поворот фигуры — не быстрее YAW_TOP, из чего бы он ни складывался
        if (f.ry === undefined || f.ysJ || !YAW6P) f.ry = tg; else f.ry += clamp(Math.atan2(Math.sin(tg - f.ry), Math.cos(tg - f.ry)), -YAW_TOP * dt, YAW_TOP * dt);
        f.root.rotation.y = f.ry; }
      f.root.visible = true;
      if (!f.off || Q.get('q6k') === '0') { footLock(f, dt, now); touchIK(f, p, dt); bodyReach(f, p, dt); }     // шаг 6к: вне кадра — не нужно; шаг 6г: стопы не тонут в газоне и не едут по нему
      if (LYON && !f.off && lying(f)) { f.root.updateMatrixWorld(true); const h = wp(f, 'Head'), l = wp(f, 'LeftToeBase'), r = wp(f, 'RightToeBase');   // шаг 6к: тело лежащего — для разведения
        f.ly = h && l && r ? [(l.x + r.x) / 2 - f.x, (l.z + r.z) / 2 - f.z, h.x - f.x, h.z - f.z] : null; } else f.ly = null;
      if (f.tuck && TOUCH_ON) for (const s of ['l', 'r']) {   // шаг 6д: рука, задевшая соседа, плавно прижимается к телу (поза покоя модели) и отпускается
        const w = f.tuck[s] || 0; if (w < .01) continue; const S_ = s === 'l' ? 'Left' : 'Right';
        if (f.posed) for (const bn of [S_ + 'Arm', S_ + 'ForeArm']) if (f.bones[bn]) f.bones[bn].quaternion.slerp(f.rig.bindLocal[bn], Math.min(.85, w));   // только на свежую позу (иначе прижимается дважды)
        f.tuck[s] = w * Math.exp(-dt * 2.5); f.bodyAt = -1; }
      { const a = f.an.act, free = !a || a.fadeOut || a.upper === 'moving' || a.loop && /idle/.test(a.name);   // взгляд на мяч
        f.an.lookW = lerp(f.an.lookW || 0, free && !F3.down ? 1 : 0, Math.min(1, dt * 5));
        /* 23.12 (слово владельца: «неестественные движения»): на общем плане поза считается через кадр, а взгляд доворачивал голову каждый кадр —
           на старую позу второй раз. Замер в браузере: голова дёргалась туда-обратно в 67 % кадров (в среднем на 45°), вывернута дальше 72° — 23 %.
           Теперь взгляд накладывается только на свежую позу. */
        if (f.posed && !(f.off && Q.get('q6k') !== '0')) {
          // осматривается (16.12): кто далеко от мяча — раз в 2–4 с на полсекунды поворачивает голову в сторону, потом снова на мяч; у каждого свой ритм
          const far = f.t < 2 && !f.gk && Math.hypot(X3(ball.x) - f.x, Z3(ball.y) - f.z) > 7, per = 2100 + (f.seed >>> 3) % 1700, ph = (now + (f.seed >>> 5) % 4000) % per;
          const ldt = f.lkT !== undefined && now >= f.lkT && now - f.lkT < 200 ? (now - f.lkT) / 1000 : dt; f.lkT = now;   // взгляд считается не каждый кадр — по прошедшему времени
          f.an.scan = lerp(f.an.scan || 0, far && free && !F3.down && ph < 620 ? (Math.floor((now + (f.seed >>> 5) % 4000) / per) % 2 ? 1 : -1) : 0, Math.min(1, ldt * 9));
          let tx = X3(ball.x), tz = Z3(ball.y); const s = f.an.scan * .95;
          if (Math.abs(s) > .02) { const dx = tx - f.x, dz = tz - f.z; tx = f.x + dx * Math.cos(s) - dz * Math.sin(s); tz = f.z + dx * Math.sin(s) + dz * Math.cos(s); }
          A.lookAt(C, f, tx, tz, f.an.lookW, now); } }
      placeTags(f, p, now, F3.down, F3.active);
      if (F3.active) ringAt(ri++, f.x, f.z, 0xfacc15, 1 + Math.sin(now / 120) * .08);
      else if (p.fresh) ringAt(ri++, f.x, f.z, 0x22c55e, .95 + Math.sin(now / 150) * .1);
      else if (W6M && C.wideCam && holder === key(p.t, p.s)) ringAt(ri++, f.x, f.z, 0xffffff, 1.25);   // шаг 6м: на дальнем плане — светлое кольцо у владельца мяча
    }
    bodyContacts(now, dt);                                      // шаг 6г: касания корпусом и кистями → добавка к зазору пары; замер; скольжение стоп
    if (CST_ON) contactStat(now);                               // шаг 6к: замер касаний по ситуациям (?cst6k=1), без влияния на показ
    // судья: курс и шаг — refTick (логика), фигура в чёрном
    if (ref.x >= TUNNEL.x + 6) {
      let f = figs.get('ref'); if (!f) { f = makeFig({refFig: true, t: 2, s: 0, n: 0}); f.key = 'ref'; figs.set('ref', f); figKit(f, {}); }
      f.used = true; f.x = X3(ref.x); f.z = Z3(ref.y); f.yaw = A.yawOf(ref.ang || 0);
      // «судья ищет карточку»: перед жёлтой секунду мнётся и оглядывается (карточка над игроком появляется после), потом достаёт
      if (GAGX && !Rp && ref.card && ref.card !== f.gagCard) { f.gagCard = ref.card;
        if (ref.card.c !== 'red' && ref.card.until - performance.now() > 1500 && gagChance(ref.card.until) && gagShow('ref', f.x, f.z, 1.2, '🟨 Судья ищет карточку по карманам…', {ms: 2200, dist: 6.5, az: Math.atan2(Math.cos(f.yaw), Math.sin(f.yaw)) + .35})   /* камера — спереди-сбоку от судьи */) ref.gagSearch = performance.now() + 950; }
      A.animateRef(C, f, now, dt); f.root.position.set(f.x, 0, f.z); f.root.rotation.y = yawSm(f, f.yaw, dt, now, !!Rp); f.root.visible = true;
    }
    // скамейки: тренер у технической зоны (где и как — coachAt и реакции TV.react 2D), запасные сидят; только полное качество
    if (Qt.tier > 1 && stad.benches && !(typeof halfOn === 'function' && halfOn())) for (const b of stad.benches) {
      const t = b.t, tm = S.teams[t];
      const celeT = crowd && crowd.kind === 'celebrate' ? crowd.t : -1;
      for (let i = 0; i < 3; i++) {
        const k = 'bench:' + t + ':' + i; let f = figs.get(k);
        if (!f) { f = makeFig({t, s: 2 + i * 2, n: 12 + i, bench: true}); if (!f) continue; f.key = k; figs.set(k, f); noShadow(f); }
        f.used = true; figKit(f, {n: 12 + i + t * 10, nm: ''});
        const st = b.seats[Math.min(b.seats.length - 1, 1 + i * 2)]; f.x = st.x - .05; f.z = st.z; f.yaw = Math.PI / 2;
        A.animate(C, f, {t, s: 90 + i, n: 0, vx: 0, vy: 0}, {down: false, active: false, v: 0, pz: celeT === t ? 'bcele' : celeT === 1 - t || b.gagUntil > now ? 'bsad' : 'bsit'}, now, dt);
        f.root.position.set(f.x, 0, f.z); f.root.rotation.y = f.yaw; f.root.visible = true;
      }
      const k = 'coach:' + t; let f = figs.get(k);
      if (!f) { f = makeFig({refFig: true, t: 2, s: 0, n: 0, bench: true}); if (!f) continue; f.key = k; f.coach = t; figs.set(k, f); noShadow(f); }
      f.used = true;
      if (f.kitKey !== 'coach') { f.kitKey = 'coach'; K3.drawKit(f.cvk, {s: t ? '#334155' : '#1e293b', sh: '#111827', so: '#111827', co: '#0f172a'}, {}); f.tex.needsUpdate = true; }
      const cp = typeof coachAt === 'function' ? coachAt(t, now) : {x: 10, y: (b.z0 + b.z1) / 2 / K + FH / 2};
      const rc = typeof TV !== 'undefined' && TV.react && TV.react[t] && now < TV.react[t].until ? TV.react[t].pz : null;
      const angry = typeof brawl !== 'undefined' && brawl && (brawl.lvl !== 'protest' || brawl.t === t);
      let pz = angry ? 'argue' : rc || (celeT === t ? 'cele' : celeT === 1 - t ? 'hips' : null);
      /* 21.11 — «прикол» (образец, только показ в 3D, на матч не влияет): тренер пропустившей команды швыряет бутылку. Не каждый гол:
         примерно один из трёх (по времени гола; ?gag=1 — каждый). Показ — когда режиссёр закончил с голом и повтором: врезка камеры
         на 2,4 с на тренера + подпись на сцене; бутылка летит дугой, отскакивает и лежит у бровки. ?gag=0 — выключить. */
      if (GAG && celeT === 1 - t && crowd.t0 !== f.gagT0) { f.gagT0 = crowd.t0; if (gagChance(crowd.t0)) f.gagWait = now + 30000; }
      if (f.gagWait && now > f.gagWait) f.gagWait = 0;
      // доводка 21.11: камера сбоку вдоль бровки (бросок идёт поперёк кадра), 4,2 с; тренер стоит на месте: 0,7 с возмущается с бутылкой в руке →
      // запись настоящего броска (2,9 с) → разводит руками; скамейка в это время сидит «не верю»; через 5 с плавно возвращается к своим делам
      if (f.gagWait && !f.gag && now - f.gagT0 > 2500 && f.x !== undefined && gagShow('coach', f.x + 1.6, f.z, .9, '🧴 Тренер «' + String(tm.name || '').slice(0, 18) + '» швыряет бутылку', {needCut: true, ms: 4200, az: (f.z > 0 ? -1 : 1) * .55, el: .17, dist: 8})) {   // камера спереди-сбоку (кадр вертикальный, узкий): тренер в центре, бутылка летит на зрителя
        f.gagWait = 0; f.gag = {t0: now, x: f.x, z: f.z}; b.gagUntil = now + 6500; cam.cut3 = true;   // монтажная склейка на тренера, без проезда камеры
        f.gagEnd = performance.now() + 4200;
      }
      /* 02.12.2026 — второй «прикол» (слова владельца: «когда гол, тренер может прокатиться на коленях по полю»; только показ в 3D,
         на матч не влияет): тренер ЗАБИВШЕЙ команды разбегается к полю, едет на коленях ~4,5 м, замирает, встаёт и идёт обратно.
         Примерно один гол из трёх (по времени гола; с бутылкой соперника на одном голе не совпадает — у неё другой остаток),
         не чаще общего срока «приколов» (45 с) и только когда режиссёр закончил с голом. ?gag=4 — после каждого гола (проверка),
         ?gag=0 — выключить. KS — сроки сценки, мс: разбег, конец скольжения, пауза на коленях, подъём, возврат к скамейке. */
      if (GAG && celeT === t && crowd.t0 !== f.ksT0) { f.ksT0 = crowd.t0; if (GAG4 || (!GAGF && Math.floor(crowd.t0) % 3 === 1)) f.ksWait = now + 30000; }
      if (f.ksWait && now > f.ksWait) f.ksWait = 0;
      if (f.ksWait && !f.ks && !f.gag && now - f.ksT0 > 2500 && f.x !== undefined && gagShow('kslide', f.x + KS.runM + KS.slideM - .6, f.z, .75, 'Тренер «' + String(tm.name || '').slice(0, 18) + '» едет на коленях',
          {needCut: true, ms: KS.up + 600, az: (f.z > 0 ? -1 : 1) * .4, el: .16, dist: 7.5, force: GAG4})) {   // камера с поля, спереди-сбоку: он едет на зрителя
        f.ksWait = 0; f.ks = {t0: now, x: f.x, z: f.z}; cam.cut3 = true; f.ksEnd = performance.now() + KS.up + 600; STAT.kslide = (STAT.kslide || 0) + 1;
      }
      if (f.ksEnd && performance.now() > f.ksEnd) { f.ksEnd = 0; cam.cut3 = true; }
      let gk6 = 0, ksx = 0, ksv = 0;
      if (f.ks) { const g = now - f.ks.t0;
        if (g < KS.run) { ksx = KS.runM * g / KS.run; ksv = KS.runM / KS.run * 1000; pz = null; }                                  // разбег к полю
        else if (g < KS.slide) { const q = (g - KS.run) / (KS.slide - KS.run); ksx = KS.runM + KS.slideM * (1 - (1 - q) * (1 - q)); pz = 'kslide'; }   // едет на коленях, тормозит
        else if (g < KS.hold) { ksx = KS.runM + KS.slideM; pz = 'kslide'; }
        else if (g < KS.up) { ksx = KS.runM + KS.slideM; pz = 'getup'; }
        else { ksx = KS.runM + KS.slideM; pz = 'cele'; }
        gk6 = 1 - sm01((g - KS.up) / (KS.back - KS.up));
        f.ksPos = {x: f.ks.x + ksx, z: f.ks.z, g};
        if (g > KS.back) { f.ks = null; f.ksPos = null; gk6 = 0; } }
      if (f.gagEnd && performance.now() > f.gagEnd) { f.gagEnd = 0; cam.cut3 = true; }   // и обратно — тоже склейкой
      if (f.gag) { const g = now - f.gag.t0; pz = g < 700 ? 'argue' : g < 3700 ? 'cthrow' : g < 6500 ? 'arms' : pz; gk6 = 1 - sm01((g - 5000) / 2500);
        if (g > 12000) { f.gag = null; bottle.visible = false; gk6 = 0; } }
      const hold = f.ks ? {x: f.ks.x + ksx, z: f.ks.z} : f.gag ? f.gag : {x: 0, z: 0};
      const nx = lerp(X3(cp.x), hold.x, gk6), nz = lerp(Z3(cp.y), hold.z, gk6), vz = f.cx !== undefined ? (nz - f.cz) / Math.max(dt, .001) : 0;
      const vx = f.ks && f.cx !== undefined ? (nx - f.cx) / Math.max(dt, .001) : 0;
      f.cx = nx; f.cz = nz; f.x = nx; f.z = nz;
      const want = f.ks && now - f.ks.t0 > KS.up && vx < -.3 ? -Math.PI / 2 : f.ks ? Math.PI / 2 : Math.abs(vz) > .2 ? (vz > 0 ? 0 : Math.PI) : Math.PI / 2;   // сценка на коленях: лицом к полю, обратно — лицом к скамейке
      f.yaw = f.yaw + Math.atan2(Math.sin(want - f.yaw), Math.cos(want - f.yaw)) * Math.min(1, dt * 6);
      A.animate(C, f, {t: 2, s: 50 + t, n: 0, vx: (f.ks ? (ksv || vx) : 0) / 60 / K, vy: vz / 60 / K}, {down: false, active: false, v: 0, pz}, now, dt);
      f.root.position.set(f.x, 0, f.z); f.root.rotation.y = f.yaw; f.root.visible = true;
      if (f.ks && pz === 'kslide') armsUp(f, now, sm01((now - f.ks.t0 - KS.run) / 350));
      if (f.gag) bottleTick(f, now - f.gag.t0, dt);
    }
    // отсечение фигур вне кадра (у скелетных моделей своё отсечение выключено — рамка не ходит за костями): шар 1,6 м вокруг фигуры
    camera.updateMatrixWorld(); _pm.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); _fr.setFromProjectionMatrix(_pm);
    for (const f of figs.values()) if (f.used) { _sph.center.set(f.x, 1, f.z); f.root.visible = _fr.intersectsSphere(_sph); f.off = !f.root.visible; }
    if (Q.get('extras') !== '0') EX.update(now, dt, Qt.tier);                               // шаг 6г: судьи на линии, врачи, стюарды, фотографы, файеры, офсайд, табло замены, VAR
    // шаг 6о: дальние фигуры — упрощённая сетка (с запасом 3 м, чтобы не мигало на границе); на общем плане ступени ≥ 1 фигуры
    // не рисуются в карту теней (на 15–20 точках тень — пара точек; пятно под ногами газона «Стадион» остаётся); на наездах — как было
    if (Q6O) { const lodOk = C.lodOn(); C.noCast = C.wideCam && Qt.lvl >= 1; STAT.lodFar = 0;
      for (const f of figs.values()) { if (!f.used || !f.root.visible) continue;
        const d = Math.hypot(camera.position.x - f.x, camera.position.y - 1, camera.position.z - f.z);
        figLod(f, lodOk && d > (f.lodOn ? 23 : 26)); if (f.lodOn) STAT.lodFar++;
        figCast(f, !C.noCast && !f.noSh); }
      stad.ballMesh.castShadow = !C.noCast; }
    if (DR.hide) {                                              // шаг 6п: дрон на высоте — фигуры и подписи не рисуем (и почти не считаем: «вне кадра»)
      for (const f of figs.values()) if (f.used) { f.root.visible = false; f.off = true; f.tg = null; if (f.pl) { f.pl.style.display = 'none'; f.nm.style.display = 'none'; } }
      ri = 0; ci = -1; C.noCast = true; }
    if (Q6O && Q.get('tag6o') !== '0') layoutTags();                // шаг 6о: подписи — после того, как известны все фигуры кадра
    for (const f of figs.values()) if (!f.used) { f.root.visible = false; if (f.pl) { f.pl.style.display = 'none'; f.nm.style.display = 'none'; } }
    for (let i = ri; i < ringPool.length; i++) ringPool[i].visible = false;
    for (const c of cards) {                                   // карточки над игроками — как в 2D, пока c.until
      if (now > c.until || ci < 0 || (ref.gagSearch && performance.now() < ref.gagSearch)) continue;
      const f = [...figs.values()].find(q => q.used && q.key.startsWith(c.k + ':')); if (!f) continue;
      let sp = cardPool[ci]; if (!sp) { sp = new THREE.Sprite(cardMat.yellow); sp.scale.set(.32, .44, 1); sp.renderOrder = 6; scene.add(sp); cardPool[ci] = sp; }
      sp.material = cardMat[c.c === 'red' ? 'red' : 'yellow']; sp.position.set(f.x, 2.55, f.z); sp.visible = true; ci++;
    }
    for (let i = Math.max(0, ci); i < cardPool.length; i++) cardPool[i].visible = false;
    // мяч у ноги: в записях финтов (между метками in…out) и в ведении на месте мяч идёт за носком ближней к нему ноги — только показ
    let bo = null;
    const hf = !Rp && holder ? [...figs.values()].find(q => q.used && q.key.startsWith(holder + ':')) : null;
    for (const f of figs.values()) if (f.used && f.ox !== undefined) { const o = Math.hypot(f.ox, f.oz); SEPST.maxOff = Math.max(SEPST.maxOff, o); SEPST.offN = (SEPST.offN || 0) + 1; if (o > .3) SEPST.off30 = (SEPST.off30 || 0) + 1; if (o > .15) SEPST.off15 = (SEPST.off15 || 0) + 1; }
    if (hf && hf.ox !== undefined) for (const f of figs.values()) if (f.used && f.t < 2 && f.t !== hf.t && !f.staff && !f.bench && f.ox !== undefined) {    // единоборство: соперник рядом с владельцем — на каком расстоянии в 3D
      const dl = Math.hypot(X3(players[holder].x) - (f.x - f.ox), Z3(players[holder].y) - (f.z - f.oz)); if (dl > 1.0) continue;
      const dv = Math.hypot(hf.x - f.x, hf.z - f.z); const D = SEPST.duel || (SEPST.duel = {n: 0, sum: 0, max: 0, sumL: 0}); D.n++; D.sum += dv; D.sumL += dl; D.max = Math.max(D.max, dv); }
    const LIVE = !!(window.SIM && SIM.on);                       // живая симуляция: мяч всегда там, где он по записи, — к нему идёт нога (touchIK), а не он к ноге
    if (hf && !LIVE && (hf.ox || hf.oz)) bo = {x: X3(ball.x) + hf.ox, z: Z3(ball.y) + hf.oz, y: .11 + Math.max(0, ball.h || 0) * C.HK, w: 1};   // мяч идёт вместе с ведущим
    if (hf && hf.root.visible) {
      const a = hf.an.act, L = hf.an.loco[hf.an.loco.length - 1];
      let w = 0;
      if (a && /^rohr_feint/.test(a.name)) { const mk = C.MV.clips[a.name].marks || {}; w = sm01((a.t - (mk.in || 0)) / .12) * sm01(((mk.out || 9) - a.t) / .15) * Math.min(1, a.w * 1.5); }
      else if (L && /^rohr_dribble/.test(L.name)) w = L.w * (a && !a.fadeOut ? 1 - a.w : 1);
      if (LIVE) w = 0;
      if (w > .01 && !(bo && w < .01)) {
        hf.root.updateMatrixWorld(true);
        const pr = stad.ballMesh.position, tl = hf.bones.LeftToeBase || hf.bones.LeftFoot, tr = hf.bones.RightToeBase || hf.bones.RightFoot;
        const pl = tl.getWorldPosition(V(0, 0, 0)), pp = tr.getWorldPosition(V(0, 0, 0)), T = pl.distanceToSquared(pr) < pp.distanceToSquared(pr) ? pl : pp;
        const fx = Math.sin(hf.root.rotation.y), fz = Math.cos(hf.root.rotation.y);
        const b0 = bo || {x: X3(ball.x), z: Z3(ball.y), y: .11 + Math.max(0, ball.h || 0) * C.HK};
        bo = {x: lerp(b0.x, T.x + fx * .12, w), z: lerp(b0.z, T.z + fz * .12, w), y: lerp(b0.y, Math.max(.11, T.y + .02), w), w: 1};
      }
    }
    stad.ball(now, dt, Rp, bo);
    { const bd = camera.position.distanceTo(stad.ballMesh.position);   // шаг 6ж: мяч заметен на дальнем плане; шаг 6м — на «поле и трибуны» крупнее, переход плавный
      // 20.11 (решение владельца: «мяч совершенно непропорционален» → вдвое меньше): увеличение вдали — до 1,6 (было 3,2), на наездах — до 1,25 (было 2,2); ?ball6p=0 — как было
      const BK = Q.get('ball6p') === '0' ? 1 : .5, bw = clamp(bd / 14, 1, 3.2), bc = clamp(bd / 20, 1, 2.2), up = v => 1 + (v - 1) * (BK < 1 ? (v === bw ? .27 : .21) : 1);
      const sc = W6M ? (Z6M.bs = lerp(Z6M.bs || 1, C.wideCam ? up(bw) : up(bc), Math.min(1, dt * 3))) : up(bc);
      stad.ballMesh.scale.setScalar(sc); stad.ballMesh.position.y += (sc - 1) * .11; }
    stad.ballMesh.visible = !DR.hide; if (stad.ballShadow) stad.ballShadow.visible = !DR.hide;   // шаг 6п
    cutsTick(); camAim(now, dt);
    { const fx = camS.l.x - camera.position.x, fz = camS.l.z - camera.position.z, l = Math.hypot(fx, fz) || 1; CAMF[0] = fx / l; CAMF[1] = fz / l; }
    // шаг 6в: фигура вплотную к камере (ближе 3,2 м) не закрывает кадр — скрыта вместе с подписями (кроме фигуры раскадровки)
    for (const f of figs.values()) if (f.used && f.root.visible && f.key !== window.__m3focus) {
      const d = Math.hypot(camera.position.x - f.x, camera.position.y - 1, camera.position.z - f.z);
      if (d < 3.2) { f.root.visible = false; if (f.pl) { f.pl.style.display = 'none'; f.nm.style.display = 'none'; } STAT.hidNear = (STAT.hidNear || 0) + 1; }
    }
    stad.fx(now, dt);
    stad.shadowAt(C.wideCam ? {x: camS.l.x * .5, z: camS.l.z * .5} : camS.l, C.wideCam);
    if (C.dry) return;                                          // шаг 6к: «сухой» кадр перед сборкой шейдеров — без отрисовки
    // шаг 6к: тень на общем плане в «среднем» качестве — через кадр (фигуры мелкие: сдвиг тени за кадр < 1 точки экрана)
    // шаг 6о: фигуры и мяч не в карте теней (C.noCast) — в ней только неподвижное (ворота, скамейки): обновляем раз в 8 кадров
    const shSkip = DR.hide ? !!stad.keyLight.shadow.map : Qt.lvl >= 1 && C.wideCam && Q.get('q6k') !== '0' && (C.noCast ? STAT.frames % 8 !== 0 : (STAT.frames & 1) === 1) && !!stad.keyLight.shadow.map && C.noCast === C.noCast0;   // карта только что пересоздана или тени фигур только что включены/выключены — рисуем сразу
    C.noCast0 = C.noCast;
    renderer.shadowMap.autoUpdate = !shSkip; renderer.shadowMap.needsUpdate = false;
    renderer.render(scene, camera);
    if (!STAT.marks.first) mark('first');
    nFig = figs.size;
    STAT.frames = (STAT.frames || 0) + 1; STAT.tris = renderer.info.render.triangles; STAT.calls = renderer.info.render.calls;
    if (Q.get('q6k') !== '0') qualityTick(now, performance.now() - t0r);
    // прежнее автоснижение (?q6k=0): окно 90 кадров; среднее > 21,5 мс — pixelRatio −0,25 до 1,5, потом облегчённое, потом 2D
    perfBuf.push(dt * 1000); if (perfBuf.length > 90) perfBuf.shift();
    if (Q.get('q6k') === '0' && !Qt.fixed && perfBuf.length >= 90 && now > Qt.checkAt) {
      const avg = perfBuf.reduce((a, b) => a + b, 0) / perfBuf.length;
      Qt.checkAt = now + 1500;
      if (avg > 21.5) {
        if (Qt.tier === 2 && Qt.pr > 1.5) { Qt.pr = Math.max(1.5, Qt.pr - .25); applyPR(); }
        else if (Qt.tier === 2) { Qt.tier = 1; stad.setTier(1); applyPR(); }
        else if (avg > 40) { Qt.drops++; if (Qt.drops >= 3 && Q.get('keep3d') !== '1') fail('мало кадров в 3D'); }
        perfBuf.length = 0;
      }
    }
    if (fpsEl.style.display === 'block' && STAT.frames % 15 === 0) {
      const avg = perfBuf.reduce((a, b) => a + b, 0) / Math.max(1, perfBuf.length);
      fpsEl.textContent = `${(1000 / avg).toFixed(0)} к/с${Q6O && Qt.ceil ? ' из ' + Qt.ceil : ''}${PHONE ? ' · тел' : ''} · pr ${renderer.getPixelRatio().toFixed(2)} · tier ${Qt.tier} · ст ${Qt.lvl ?? '-'}\n${(STAT.tris / 1000).toFixed(0)}k тр · ${STAT.calls} выз · ${(mbytes / 1e6).toFixed(1)} МБ`;
    }
  };
  // снимок для сравнения 2D/3D: что видно в 3D (в единицах поля) и что в состоянии
  window.__m3snap = () => {
    const out = {figs: [], ball: null};
    out.src = lastList.filter(p => p.x > TUNNEL.x + 6).map(p => ({k: (p.t || 0) + ':' + p.s + ':' + p.n, x: p.x, y: p.y}));   // что рисовали в этом кадре (в т.ч. повтор)
    for (const f of figs.values()) if (f.used && f.key !== 'ref' && !/^(bench|coach|ar|med|stew|snap):/.test(f.key)) out.figs.push({k: f.key, x: f.root.position.x / K + FW / 2, y: f.root.position.z / K + FH / 2});
    const b = stad.ballMesh.position; out.ball = {x: b.x / K + FW / 2, y: b.z / K + FH / 2, h: (b.y - .11) / HK};
    out.cam = {x: camera.position.x, y: camera.position.y, z: camera.position.z};
    return out;
  };
  EX = EXM.build(C, {makeFig, figs, A, K3}); STAT.extras = EX;
  /* ---------------- шаг 6ж: «На весь экран» — горизонтальный вид. Сцена переносится в слой на весь экран и, если телефон держат
     вертикально (или стоит запрет поворота), поворачивается на 90° средствами страницы (CSS); если экран уже горизонтальный — без
     поворота (двойного нет). Касания внутри повёрнутого слоя браузер пересчитывает сам (обычные элементы с transform).
     Поверх — счёт, минута, последнее событие, кнопка «назад». Открылось окно решения или пенальти — выходим в вертикальный вид
     (временное решение: кнопки решений в горизонтальном виде не переделаны). Telegram API не нужен. ?fs=1 — сразу так. */
  const fsBox = document.createElement('div'); fsBox.id = 'm3fs';
  fsBox.style.cssText = 'position:fixed;left:0;top:0;z-index:60;background:#000;display:none;transform-origin:0 0;overflow:hidden;touch-action:none';
  const fsHud = document.createElement('div');
  fsHud.style.cssText = 'position:absolute;left:0;right:0;top:0;display:flex;align-items:center;gap:10px;padding:8px 12px;background:linear-gradient(rgba(5,10,24,.85),rgba(5,10,24,0));color:#fff;font:700 15px "Trebuchet MS",sans-serif;z-index:3;pointer-events:none';
  fsHud.innerHTML = '<span id="m3fsS" style="font-size:20px;letter-spacing:1px"></span><span id="m3fsT" style="color:#facc15"></span><span id="m3fsE" style="flex:1;font-weight:400;font-size:13px;color:#e2e8f0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis"></span>';
  const fsExit = document.createElement('button'); fsExit.type = 'button'; fsExit.textContent = '✕';
  fsExit.style.cssText = 'position:absolute;right:10px;top:8px;z-index:4;width:38px;height:38px;border-radius:19px;border:0;background:rgba(5,10,24,.75);color:#fff;font-size:18px';
  fsBox.append(fsHud, fsExit); document.body.appendChild(fsBox);
  const fsBtn = document.createElement('button'); fsBtn.type = 'button'; fsBtn.id = 'm3fsb'; fsBtn.title = 'На весь экран'; fsBtn.textContent = '⤢';
  fsBtn.style.cssText = 'position:absolute;right:8px;bottom:8px;z-index:3;width:38px;height:38px;border-radius:12px;border:1px solid #ffffff33;background:rgba(5,10,24,.7);color:#fff;font-size:20px;line-height:1';
  wrap.appendChild(fsBtn);
  function layoutFS() {
    const W = innerWidth, H = innerHeight, rot = H > W, w = rot ? H : W, h = rot ? W : H;
    fsBox.style.width = w + 'px'; fsBox.style.height = h + 'px';
    fsBox.style.transform = rot ? `translate(${W}px,0) rotate(90deg)` : 'none';
    cv3.style.width = w + 'px'; cv3.style.height = h + 'px'; C.size = [w, h]; camera.aspect = w / h; camera.updateProjectionMatrix(); applyPR();
    C.fsRot = rot;
  }
  function enterFS() {
    if (C.fs) return; C.fs = true; fsBox.style.display = 'block'; fsBox.insertBefore(cv3, fsBox.firstChild); fsBox.insertBefore(tags, fsHud);
    layoutFS(); fsTick();
  }
  function exitFS() {
    if (!C.fs) return; C.fs = false; fsBox.style.display = 'none';
    wrap.insertBefore(cv3, $('c').nextSibling); wrap.insertBefore(tags, cv3.nextSibling);   // сначала холст назад в сцену, потом подписи за ним
    if (typeof fit === 'function') fit();
  }
  function fsTick() {
    if (!C.fs) return;
    $('m3fsS').textContent = ($('score') || {}).textContent || ''; $('m3fsT').textContent = ($('clock') || {}).textContent || '';
    const fe = document.querySelector('#feed > div'); $('m3fsE').textContent = fe ? fe.textContent.trim() : '';
    // окно решения — в вертикальный вид; шаг 5ж: пенальти/штрафной (страница с penFS) — окно пенальти само встаёт горизонтально, вид не сбрасываем
    if (document.body.classList.contains('deciding') || (typeof pen !== 'undefined' && pen && pen.open && (typeof penFS === 'undefined' || pen.kind === 'urgent'))) { exitFS(); return; }
    setTimeout(fsTick, 400);
  }
  fsBtn.addEventListener('click', enterFS); fsExit.addEventListener('click', exitFS);
  addEventListener('resize', () => { if (C.fs) layoutFS(); });
  M.enterFS = enterFS; M.exitFS = exitFS;
  if (Q.get('fs') === '1') setTimeout(enterFS, 300);
  mark('extras');
  /* шаг 6к: шейдеры — разом и параллельно ДО первого кадра (как в окне пенальти шага 6и). Раньше их собирал первый кадр, по одной
     и с ожиданием каждой (сцена стояла 1–7 с). «Сухой» кадр создаёт фигуры, толпу и всё вокруг поля без отрисовки, затем
     compileAsync отдаёт видеокарте все программы сразу (KHR_parallel_shader_compile — сборка в фоне) и ждёт готовности.
     Пока идёт сборка, на экране остаётся 2D-сцена (матч не прерывается). ?pc6k=0 — как было. */
  /* тени: three.js рисует карту теней своими материалами глубины и собирает их шейдеры в первом кадре, по одной (на ПК ~0,5 с).
     Ключ программы зависит только от вида объекта (скелетный / инстансы), стороны, карты с альфа-срезом и цели отрисовки — поэтому
     для каждого такого варианта делаем такой же материал глубины на той же геометрии и собираем его заранее (программа из кэша
     достаётся потом теневому проходу). */
  function shadowPrograms() {
    const SIDE = {[THREE.FrontSide]: THREE.BackSide, [THREE.BackSide]: THREE.FrontSide, [THREE.DoubleSide]: THREE.DoubleSide};
    const tmp = new THREE.Scene(), seen = new Set();
    scene.traverse(o => { if (!o.castShadow || !o.isMesh) return;
      for (const m of [].concat(o.material)) { if (!m) continue;
        const cut = (m.map || m.alphaMap) && m.alphaTest > 0, side = m.shadowSide !== null && m.shadowSide !== undefined ? m.shadowSide : SIDE[m.side];
        const k = [o.isSkinnedMesh, o.isInstancedMesh, o.isInstancedMesh && o.instanceColor !== null, side, cut, !!m.map, !!m.alphaMap, cut ? o.geometry.uuid : '', !!o.geometry.morphAttributes.position].join();
        if (seen.has(k)) continue; seen.add(k);
        const d = new THREE.MeshDepthMaterial({depthPacking: THREE.RGBADepthPacking}); d.side = side;
        if (cut) { d.map = m.map; d.alphaMap = m.alphaMap; d.alphaTest = m.alphaTest; }
        let x;
        if (o.isSkinnedMesh) { x = new THREE.SkinnedMesh(o.geometry, d); x.bind(o.skeleton, o.bindMatrix); }
        else if (o.isInstancedMesh) { x = new THREE.InstancedMesh(o.geometry, d, 1); if (o.instanceColor) x.instanceColor = o.instanceColor; }
        else x = new THREE.Mesh(o.geometry, d);
        tmp.add(x); } });
    const rt = new THREE.WebGLRenderTarget(4, 4), prev = renderer.getRenderTarget();
    const fog = scene.fog; scene.fog = null;                        // теневой проход рисует без тумана (у него пустая сцена) — туман меняет ключ программы
    renderer.setRenderTarget(rt); const p = C.compileWait(tmp, camera, scene); renderer.setRenderTarget(prev); scene.fog = fog;
    STAT.shadowPre = seen.size;
    return p.then(() => rt.dispose(), () => rt.dispose());
  }
  if (Q.get('pc6k') !== '0' && renderer.compile) {
    msg('Готовим 3D-картинку…');
    if (typeof fit === 'function') fit();
    try { C.dry = true; if (S) M.render(performance.now(), null); } catch (e) { console.warn('[3D] пробный кадр', e); } finally { C.dry = false; }
    mark('dry');
    try { await Promise.race([Promise.all([C.compileWait(scene, camera), shadowPrograms(), stad.crowdAtlasP && stad.crowdAtlasP()]), new Promise(r => setTimeout(r, 10000))]); } catch (e) { console.warn('[3D] сборка шейдеров', e); }
    mark('compiled'); STAT.progIds = renderer.info.programs.map(p => p.id);   // для замера: какие программы появятся уже в кадре
    try { if (S) stad.update(performance.now(), 0); } catch (e) {}   // атлас толпы — уже с готовыми шейдерами (только стадион, без фигур)
    mark('dry2');
  }
  if (Q.get('lvl6k') !== null && Q.get('q6k') !== '0') { Qt.fixed = true; setLevel(clamp(+Q.get('lvl6k') || 0, 0, LV.length - 1), 'адрес'); }   // шаг 6к: ступень задана (?lvl6k=0…3)
  else if (PHONE && Q6O && Q.get('q6k') !== '0' && Qt.lvl < 1) { setLevel(1, 'телефон'); Qt.lvl0 = 1; }   // шаг 6о: телефон — со «среднего»
  if (Q6O) C.calm(5000);   // шаг 6о: первые 5 с картинки (догрузка атласа толпы, фигуры запасных, первые кадры видеокарты) не судим — раньше 2,5 с отсчитывались ещё во время загрузки
  STAT.C = C; STAT.figs = figs; STAT.phase = 'run';
  if (M.want) { M.on = true; document.body.classList.add('m3d'); if (M.both) document.body.classList.add('m3cmp'); }   // игра: пока грузилось, 3D могли выключить кнопкой
  if (M.onReady) try { M.onReady(); } catch (e) {}
  msg('');
  if (typeof fit === 'function') fit();
}
