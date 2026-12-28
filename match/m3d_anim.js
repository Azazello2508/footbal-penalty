/* Шаг 6: движения фигур 3D-матча — записи Mixamo (moves_m3.*) на скелеты моделей шага 3.
   Что показывать, решает логика сцены (как и в 2D): скорость и курс фигуры (p.vx/p.vy, p.ang — figTick), поза эпизода
   p.pose / f3.pz (удар, подкат, прыжок вратаря, празднование…), лежит ли (f3.down). Здесь — только как это сыграть:
   передвижение — смесь циклов по скорости и направлению относительно корпуса (стойка → шаг → трусца → бег → спринт,
   спиной, приставной шаг, по диагонали), время цикла идёт по пройденному пути (ступни не едут), смена цикла — с плавным
   переходом и стыком фаз по левому бедру; эпизоды — записи поверх передвижения (удар — касание в момент удара логики).
   Перенос записи на модель — как в сцене пенальти (шаг 5в-2): руки и ноги — к направлению кости манекена в Т-позе,
   ключицы и позвоночник — только своё движение от покоя модели (иначе грудь «бочкой» и задранные плечи). */
const MXN = {pelvis: 'Hips', spine_01: 'Spine', spine_02: 'Spine1', spine_03: 'Spine2', neck_01: 'Neck', Head: 'Head',
  clavicle_l: 'LeftShoulder', upperarm_l: 'LeftArm', lowerarm_l: 'LeftForeArm', hand_l: 'LeftHand',
  clavicle_r: 'RightShoulder', upperarm_r: 'RightArm', lowerarm_r: 'RightForeArm', hand_r: 'RightHand',
  thigh_l: 'LeftUpLeg', calf_l: 'LeftLeg', foot_l: 'LeftFoot', ball_l: 'LeftToeBase',
  thigh_r: 'RightUpLeg', calf_r: 'RightLeg', foot_r: 'RightFoot', ball_r: 'RightToeBase'};
const MX_NEXT = {Hips: 'Spine', Spine: 'Spine1', Spine1: 'Spine2', Spine2: 'Neck', Neck: 'Head',
  LeftShoulder: 'LeftArm', LeftArm: 'LeftForeArm', LeftForeArm: 'LeftHand', LeftHand: 'LeftHandMiddle1',
  RightShoulder: 'RightArm', RightArm: 'RightForeArm', RightForeArm: 'RightHand', RightHand: 'RightHandMiddle1',
  LeftUpLeg: 'LeftLeg', LeftLeg: 'LeftFoot', LeftFoot: 'LeftToeBase', RightUpLeg: 'RightLeg', RightLeg: 'RightFoot', RightFoot: 'RightToeBase'};
const CHEST = new Set(['Spine', 'Spine1', 'Spine2', 'LeftShoulder', 'RightShoulder']);     // шаг 5в-2: свой покой груди и ключиц
const UPPER = new Set(['Spine', 'Spine1', 'Spine2', 'Neck', 'Head', 'LeftShoulder', 'LeftArm', 'LeftForeArm', 'LeftHand',
  'RightShoulder', 'RightArm', 'RightForeArm', 'RightHand']);
const mirrorMX = n => n.startsWith('Left') ? 'Right' + n.slice(4) : n.startsWith('Right') ? 'Left' + n.slice(5) : n;
const boneKey = n => n.replace(/^mixamorig\d*[:_]?/i, '');
let T = null, MV = null;
const RATE_OLD = new URLSearchParams(location.search).get('rate') === 'old', RATE_LO = RATE_OLD ? .55 : .35, RATE_HI = RATE_OLD ? 1.7 : 2.2;   // ?rate=old — как до шага 6г
const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), lerp = (a, b, t) => a + (b - a) * t;

/* этап 17 (23.12, слово владельца «неестественные движения»): замер поз в браузере — записи финтов и стойки с мячом сняты не лицом вперёд
   (rohr_feint_stepover, _pullback, _cut — спиной, на 160–175°; _stop — боком, 86°) и сами поворачивают тело (_stop на 111°, _dragback на 71°,
   стойка rohr_dribble_1 — на 280° за круг). На финте фигура за два кадра вставала спиной к ходу, а в конце записи рывком возвращалась.
   При загрузке такие записи поворачиваются лицом вперёд, а их собственный поворот плавно снимается: куда смотрит игрок, решает логика. */
const FACE0 = new Set(['rohr_feint_stepover', 'rohr_feint_pullback', 'rohr_feint_cut', 'rohr_feint_stop', 'rohr_feint_dragback', 'rohr_feint_side',
  'rohr_dribble_1', 'rohr_dribble_3', 'receive_soccerball']);
/* Записи шага и бега (PEL0): у многих таз в среднем повёрнут от «прямо» — у бега боком на 76°, у трусцы по диагонали на 25°, у приставного
   на −18°. При смене записи таз перескакивал на разницу. При загрузке такие записи ставятся тазом прямо, а направление хода записи
   считается от таза — так его и выбирает передвижение (поворот таза — отдельная плавная величина, an.pY). */
const LOCO_CLIPS = ['walk', 'jog_forward', 'run_slow', 'run_medium', 'run_fast', 'run_sprint', 'walk_back', 'jog_backward', 'run_back',
  'jog_strafe_left', 'jog_strafe_right', 'run_strafe_left', 'run_strafe_right', 'jog_forward_diagonal', 'jog_forward_diagonal_2',
  'jog_backward_diagonal', 'jog_backward_diagonal_2'];
const PEL0 = new Set([...LOCO_CLIPS, 'defend_shuffle_left', 'goalkeeper_sidestep', 'goalkeeper_sidestep_2']);
function faceFix(d, c, mean) {             // mean — убрать только средний поворот таза (записи шага); иначе — начальный и набегающий (финты)
  const nb = d.nb, hi = d.idx.Hips, n = c.n, s = 1 / 32767; if (hi === undefined || n < 2) return;
  let q = c.q, h = c.h;
  const yawAt = (f, bi = hi) => { const a = (f * nb + bi) * 4, x = q[a] * s, y = q[a + 1] * s, z = q[a + 2] * s, w = q[a + 3] * s; return Math.atan2(2 * (x * z + w * y), 1 - 2 * (x * x + y * y)); };
  let y0 = yawAt(0), net = 0, prev = y0, sx = Math.cos(y0), sy = Math.sin(y0);
  for (let f = 1; f < n; f++) { const y = yawAt(f); net += Math.atan2(Math.sin(y - prev), Math.cos(y - prev)); prev = y; sx += Math.cos(y); sy += Math.sin(y); }
  if (mean) { y0 = Math.atan2(sy, sx); net = 0; if (Math.abs(y0) < .087) return; }
  /* голова, шея и грудь в записях шага повёрнуты не так, как таз: у бега боком таз на 76° влево, грудь — на 55°, голова — на 9° (смотрит
     вперёд). Поверни всё тело вместе с тазом — голова смотрела бы на 67° в сторону, а грудь была бы скручена на 21° мимо хода; взгляд
     (lookAt) и доворот груди при этом считают, что без них верх тела смотрит прямо. Поэтому у каждой кости позвоночника, шеи и головы
     убирается её собственный средний поворот (руки — вместе с грудью): в среднем всё тело записи смотрит прямо, качание в такт шагу
     остаётся, а на сколько довернуть таз, грудь и голову, решает одна величина — an.pY — и взгляд. */
  const own = {};
  if (mean) { const my = bi => { let ax = 0, ay = 0; for (let f = 0; f < n; f++) { const y = yawAt(f, bi); ax += Math.cos(y); ay += Math.sin(y); } return Math.atan2(ay, ax); };
    for (const k of ['Spine', 'Spine1', 'Spine2', 'Neck', 'Head']) { const bi = d.idx[k]; if (bi !== undefined) own[bi] = my(bi); }
    const ch = d.idx.Spine2; if (ch !== undefined) for (const k in d.idx) if (/Shoulder|Arm|Hand/.test(k)) own[d.idx[k]] = own[ch]; }
  q = c.q = new Int16Array(c.q); h = c.h = new Float32Array(c.h);                  // копии: общий файл записей не трогаем
  const x0 = h[0], z0 = h[2];
  for (let f = 0; f < n; f++) {
    const u = f / (n - 1), phi = -(y0 + net * (c.loop ? u : u * u * (3 - 2 * u))), sn0 = Math.sin(phi / 2), cs0 = Math.cos(phi / 2);
    for (let i = 0; i < nb; i++) { const a = (f * nb + i) * 4, x = q[a] * s, y = q[a + 1] * s, z = q[a + 2] * s, w = q[a + 3] * s;   // поворот вокруг вертикали: (0, sn, 0, cs) · q
      const o = own[i], sn = o === undefined ? sn0 : Math.sin(-o / 2), cs = o === undefined ? cs0 : Math.cos(-o / 2);
      q[a] = Math.round((cs * x + sn * z) * 32767); q[a + 1] = Math.round((cs * y + sn * w) * 32767); q[a + 2] = Math.round((cs * z - sn * x) * 32767); q[a + 3] = Math.round((cs * w - sn * y) * 32767); }
    const dx = h[f * 3] - x0, dz = h[f * 3 + 2] - z0, C1 = Math.cos(phi), S1 = Math.sin(phi);
    h[f * 3] = x0 + dx * C1 + dz * S1; h[f * 3 + 2] = z0 - dx * S1 + dz * C1;
  }
  if (c.v) { const C1 = Math.cos(-y0), S1 = Math.sin(-y0), vx = c.v[0], vz = c.v[1]; c.v = [vx * C1 + vz * S1, -vx * S1 + vz * C1]; }
}

export async function loadMoves(C, jsonUrl, binUrl) {
  T = C.THREE;
  const [d, buf] = C.fetchBuf ? await Promise.all([C.fetchBuf(jsonUrl, true), C.fetchBuf(binUrl, false)])   // шаг 6к: файлы запрошены заранее
    : await Promise.all([(window.M3D && M3D.net || window.fetch)(jsonUrl).then(r => { if (!r.ok) throw new Error('движения: HTTP ' + r.status); return r.json(); }),
    (window.M3D && M3D.net || window.fetch)(binUrl).then(r => { if (!r.ok) throw new Error('движения: HTTP ' + r.status); return r.arrayBuffer(); })]);
  C.STAT.movesBytes = buf.byteLength;
  const q16 = new Int16Array(buf, 0, d.q_bytes / 2), hf = new Float32Array(buf, d.q_bytes);
  d.nb = d.bones.length; d.idx = {};
  d.bones.forEach((b, i) => { d.idx[MXN[b]] = i; });
  d.dirV = d.dir.map(v => new T.Vector3(...v).normalize());
  for (const k in d.clips) {
    const c = d.clips[k];
    c.name = k; c.q = q16.subarray(c.q_off, c.q_off + c.n * d.nb * 4); c.h = hf.subarray(c.h_off, c.h_off + c.n * 3);
    c.dur = (c.n - 1) / c.fps;
    if (FACE0.has(k)) faceFix(d, c); else if (PEL0.has(k)) faceFix(d, c, true);
    c.dh = [c.h[(c.n - 1) * 3] - c.h[0], c.h[(c.n - 1) * 3 + 2] - c.h[2]];
    const mk = c.marks || {}; if (mk.contact ?? mk.release ?? mk.catch ?? mk.jump) c.hit = mk.contact ?? mk.release ?? mk.catch ?? mk.jump;   // метки набора Rohr
  }
  /* этап 16: шов цикла. У jog_strafe_right таз на последнем кадре прыгал на 4,5 см (у остальных шаг ~1 см) — каждые 0,7 с бокового шага
     тело дёргалось. Выброс на шве (шаг таза втрое больше соседних) заменяется средним соседних, остаток размазывается по циклу. */
  for (const k in d.clips) { const c = d.clips[k], n = c.n; if (!c.loop || n < 8 || !c.v || Math.hypot(c.v[0], c.v[1]) < .3) continue;
    for (const ax of [0, 2]) { const dh = c.h[(n - 1) * 3 + ax] - c.h[ax], sw = []; for (let f = 0; f < n; f++) sw.push(c.h[f * 3 + ax] - c.h[ax] - dh * f / (n - 1));
      const st = []; for (let f = 0; f < n - 1; f++) st.push(sw[f + 1] - sw[f]);
      const med = st.map(Math.abs).sort((a, b) => a - b)[(n - 1) >> 1]; let fix = 0;
      for (const f of [0, n - 2]) { const want = f ? (st[n - 3] + st[n - 4]) / 2 : (st[1] + st[2]) / 2;
        if (Math.abs(st[f] - want) > Math.max(.012, med * 3)) { fix += st[f] - want; st[f] = want; } }
      if (!fix) continue;
      for (let f = 0; f < n - 1; f++) st[f] += fix / (n - 1);
      let acc = 0; for (let f = 1; f < n - 1; f++) { acc += st[f - 1]; c.h[f * 3 + ax] = c.h[ax] + dh * f / (n - 1) + acc; } } }
  MV = d; C.MV = d;
  // кандидаты передвижения: скорость записи (м/с у манекена), направление (в осях корпуса: +z — вперёд, +x — влево)
  const L = [];
  const add = (name, mirror, gkOnly) => { const c = d.clips[name]; if (!c) return;
    const vx = c.v[0] * (mirror ? -1 : 1), vz = c.v[1]; L.push({name, mirror, gkOnly, vx, vz, sp: Math.hypot(vx, vz), a: Math.atan2(vx, vz)}); };
  for (const n of LOCO_CLIPS) add(n, false);
  add('defend_shuffle_left', false); add('defend_shuffle_left', true);
  add('goalkeeper_sidestep', false, true); add('goalkeeper_sidestep_2', false, true);
  d.loco = L; d.gait = new Set(L.map(q => q.name));
  return d;
}

export function bonesOf(obj) { const b = {}; obj.traverse(o => { if (o.isBone) b[boneKey(o.name)] = o; }); return b; }
export function buildRig(C, root) {
  const THREE = C.THREE, V = (x, y, z) => new THREE.Vector3(x, y, z);
  root.updateMatrixWorld(true);
  const bones = {}, parent = {}, order = []; let top = null;
  root.traverse(o => { if (o.isBone && !(o.parent && o.parent.isBone) && !top) top = o; });
  (function walk(b, p) { const k = boneKey(b.name); bones[k] = b; parent[k] = p; order.push(k); for (const c of b.children) if (c.isBone) walk(c, k); })(top, null);
  const bindQ = {}, bindPos = {}, bindLocal = {}, rootInvQ = root.getWorldQuaternion(new THREE.Quaternion()).invert();
  for (const k of order) { bindQ[k] = rootInvQ.clone().multiply(bones[k].getWorldQuaternion(new THREE.Quaternion())); bindPos[k] = root.worldToLocal(bones[k].getWorldPosition(V(0, 0, 0))); bindLocal[k] = bones[k].quaternion.clone(); }
  const tp = top.parent, topQ = rootInvQ.clone().multiply(tp.getWorldQuaternion(new THREE.Quaternion())), topPos = root.worldToLocal(tp.getWorldPosition(V(0, 0, 0)));
  const topScale = tp.getWorldScale(V(0, 0, 0)).x / root.getWorldScale(V(0, 0, 0)).x;
  return {top: boneKey(top.name), order, parent, bindQ, bindPos, bindLocal, topQ, topPos, topScale, q0: null, hipsRest: (bindPos.Hips || bindPos[boneKey(top.name)]).clone()};
}
function rigQ0(rig) {                    // поправка покоя: кость модели → направление кости манекена; грудь и ключицы — без доворота
  if (rig.q0) return rig.q0;
  const q0 = {};
  for (const k in MV.idx) {
    const i = MV.idx[k]; let from = null;
    if (MX_NEXT[k] && rig.bindPos[MX_NEXT[k]] && rig.bindPos[k]) from = rig.bindPos[MX_NEXT[k]].clone().sub(rig.bindPos[k]);
    else if (/ToeBase$/.test(k) && rig.bindPos[k]) { from = rig.bindPos[k].clone().sub(rig.bindPos[k.replace('ToeBase', 'Foot')]); from.y = 0; }
    q0[k] = from && from.lengthSq() > 1e-8 && !CHEST.has(k) ? new T.Quaternion().setFromUnitVectors(from.normalize(), MV.dirV[i]) : new T.Quaternion();
  }
  if (q0.Neck) q0.Head = q0.Neck;
  return (rig.q0 = q0);
}

/* ---------------- выборка записи ---------------- */
const _qa = () => new T.Quaternion();
function sampleQ(c, t, i, mirror, out, tmp) {
  const f = clamp(t * c.fps, 0, c.n - 1), f0 = Math.floor(f), f1 = Math.min(c.n - 1, f0 + 1), u = f - f0, nb = MV.nb, s = 1 / 32767;
  const a = (f0 * nb + i) * 4, b = (f1 * nb + i) * 4;
  out.set(c.q[a] * s, c.q[a + 1] * s, c.q[a + 2] * s, c.q[a + 3] * s); tmp.set(c.q[b] * s, c.q[b + 1] * s, c.q[b + 2] * s, c.q[b + 3] * s);
  out.slerp(tmp, u).normalize();
  if (mirror) out.set(out.x, -out.y, -out.z, out.w);
  return out;
}
function sampleH(c, t, out) {
  const f = clamp(t * c.fps, 0, c.n - 1), f0 = Math.floor(f), f1 = Math.min(c.n - 1, f0 + 1), u = f - f0;
  return out.set(lerp(c.h[f0 * 3], c.h[f1 * 3], u), lerp(c.h[f0 * 3 + 1], c.h[f1 * 3 + 1], u), lerp(c.h[f0 * 3 + 2], c.h[f1 * 3 + 2], u));
}

/* ---------------- эпизоды: поза логики → запись ----------------
   clips — варианты (выбор по зерну фигуры: у обоих менеджеров одинаково), rm — путь таза записи сохраняется (прыжок, подкат),
   upper — только верх тела (ноги — передвижение), hit — касание мяча совпадает с началом позы логики (удары),
   walk — жест стоя, а на ходу ноги идут (этап 17: жест во весь рост на идущем игроке — «статуя едет по газону») */
const ACT = {
  kick: {clips: ['kick_soccerball', 'kick_soccerball_2', 'rohr_kick_power'], run: 'strike_foward_jog', hit: true, rm: .5, style: true},
  pass: {clips: ['soccer_pass', 'rohr_kick_side'], run: 'strike_foward_jog', hit: true, rm: .5, style: true},
  plant: {clips: ['soccer_pass', 'rohr_kick_side'], plant: true, style: true},
  /* 08.12, «не летают»: путь таза записи у подката был .8 — тело уезжало на 3–5 м от места игрока и за 0,2 с возвращалось рывком;
     теперь .15 (до метра). Запись, что кончается лёжа (defend_run_tackle), убрана — после неё вставали рывком. Отбор «в ноги» (poke) —
     выпад ногой стоя, а не падение на газон. «Схватился за голову» (headh) — жест, а не прыжок головой. Удар головой — без ускорения
     в 1,7 раза (прыжок был «пружиной»). */
  /* этап 20 (24.12): у soccer_tackle до падения 0,6 с разбега, лежит до 1,6 с — касание приходилось на конец позы логики, а лежащий ехал дальше;
     остался slide (падает сразу, через 1,4 с на ногах), для разнообразия — на левый и правый бок (flip). Падает не быстрее, чем человек:
     до касания — скорость записи, встаёт чуть быстрее */
  slide: {clips: ['slide'], rm: .15, hit: true, lead: .45, rate: 1, after: 1.35, flip: true, persist: true},
  /* 08.12, проверка глазами (покадрово): soccer_pass в роли отбора — мах ногой на уровне пояса рядом с соперником; вместо него короткий
     тычок (kneeing_soccerball). «Схватился за голову»: в sad_cover_face руки у лица только с 1,4 по 4,2 с записи, а жест логики длится
     2–4 с — половину времени фигура просто стояла; запись идёт с 1,1 с (from). В sad_frustration жеста почти нет (0,5 с) — убрана. */
  poke: {clips: ['rohr_kick_side', 'kneeing_soccerball'], hit: true, lead: .2, rate: 1.2},
  head: {clips: ['soccer_header', 'header_soccerball'], hit: true, lead: .32, rate: 1.2, persist: true},
  headh: {clips: ['sad_cover_face'], upper: 'moving', loop: true, from: .15}, fish: {clips: ['jump_header'], hit: true, rm: 1, lead: .55, rate: 1.8, persist: true},
  /* этап 17, эффектные удары (проверка глазами, покадрово). «С лёта» шёл записью «ножниц»: игрок за 0,7 с позы успевал упасть на спину,
     и его рывком ставило на ноги. Теперь это удар стоя, нога на уровне колена (мяч на высоте полуметра). «Через себя» — полная запись:
     прыжок, удар, приземление, подъём; пока игрок лежит или сидит, она не обрывается (lie), после удара идёт чуть быстрее (after) —
     к концу позы логики он уже встаёт. Короткая запись kick_bicycle убрана: в ней игрок сидя висит над газоном.
     at — доля позы логики в миг касания (FIN в index.html): касание записи приходится на миг, когда мяч долетел, а не на 0,2 с раньше;
     hitAt — где в записи касание для такого мяча (у kick_soccerball по мячу на газоне — 0,15 с, по мячу на высоте колена — 0,26 с). */
  bike: {clips: ['scissor_kick'], hit: true, rm: .7, at: .3, persist: true, lie: true, after: 1.25},
  volley: {clips: ['kick_soccerball'], hit: true, rm: .5, at: .45, hitAt: .26, foot: true},
  chest: {clips: ['chest_receive']},
  /* 08.12, «вратарь встаёт рывком»: запись нырка (3,2 с: прыжок, падение, подъём) обрывали через 0,9 с — в воздухе — и за 0,2 с ставили
     вратаря на ноги; путь таза записи (rm 1) уносил тело на 2–3 м от места вратаря, откуда оно возвращалось скачком. Теперь запись
     доигрывается (persist), путь таза — четверть (к мячу вратаря ведёт логика) и к подъёму сходит на нет (rmOut); пока вратарь лежит,
     запись не уступает бегу (lie) и мяч в руках её не перебивает; логика это время держит вратаря на месте (DIVE_REC в index.html) */
  dive: {clips: ['goalkeeper_diving_save', 'goalkeeper_diving_save_2', 'rohr_gk_save_1', 'rohr_gk_save_2'], rm: .25, side: true, persist: true, rmOut: .7, lie: true},
  reach: {clips: ['goalkeeper_catch', 'goalkeeper_catch_2', 'goalkeeper_catch_3', 'rohr_gk_save_3'], rm: .5, hit: true, lead: .5, persist: true},
  up: {clips: ['jump_up'], gk: ['defend_jump_swat', 'jump_up'], rm: .3, hit: true, lead: .3, persist: true},
  carry: {clips: ['goalkeeper_idle_2'], upper: true, loop: true},
  throw: {clips: ['throw_in', 'rohr_throw_in'], gk: ['goalkeeper_overhand_throw'], fit: true, rm: .3},
  shoulder: {clips: ['block'], rm: .3},
  guard: {clips: ['offensive_idle'], upper: true, loop: true},
  cele: {clips: ['celebrate_arms_up', 'celebrate_two_fists', 'celebrate_joyful_jump', 'celebrate_super_excited', 'celebrate_victory', 'rohr_celebrate_2', 'rohr_celebrate_3'], upper: 'moving', loop: true},
  plane: {clips: ['celebrate_arms_up'], upper: 'moving', loop: true}, fans: {clips: ['celebrate_rally_crowd'], upper: 'moving', loop: true},
  flip: {clips: ['celebrate_backflip'], rm: .4}, kneel: {clips: ['pray_knees'], hold: true, from: .45}, knees: {clips: ['sad_idle'], loop: true},
  dance: {clips: ['celebrate_silly_dance'], loop: true, walk: true}, flex: {clips: ['celebrate_flex'], loop: true, walk: true}, heart: {clips: ['celebrate_idle'], loop: true, walk: true},
  shh: {clips: ['celebrate_two_fists'], loop: true, walk: true}, ear: {clips: ['celebrate_rally_crowd'], loop: true, walk: true}, tv: {clips: ['celebrate_victory'], loop: true, walk: true},
  hug: {clips: ['celebrate_idle'], loop: true, walk: true},
  clap: {clips: ['clap_standing'], upper: 'moving', loop: true}, argue: {clips: ['argue', 'angry_gesture'], loop: true, walk: true},
  shout: {clips: ['angry_gesture'], upper: 'moving'}, point: {clips: ['ref_point'], upper: 'moving'}, call: {clips: ['wave'], upper: 'moving'},
  arms: {clips: ['sad_disappointed'], loop: true, walk: true}, hips: {clips: ['nervous'], loop: true, walk: true}, crouch: {clips: ['sad_defeat'], loop: true},
  push: {clips: ['foul_push'], rm: .3}, punch: {clips: ['foul_push'], rm: .3}, grab: {clips: ['foul_push'], rm: .3},
  rise: {clips: ['standing_up']}, card: {clips: ['ref_point'], upper: 'moving'}, cardy: {clips: ['rohr_card_yellow'], persist: true}, cardr: {clips: ['rohr_card_red'], persist: true}, adv: {clips: ['ref_point'], upper: 'moving'},
  watch: {clips: ['idle_look'], loop: true},
  /* живая симуляция, этап 7 (28.12): вид удара говорит запись матча, касание известно заранее. Короткий пас — щёчкой, а на ходу ноги бегут дальше и
     бьющая нога проходит через мяч (touchIK в m3d.js): раньше пас на пять метров на бегу был ударом со всей силы. Длинный, навес, вынос — с полным
     замахом. Приём начинается до мяча, а не после. Ловля — по высоте мяча: с газона, у пояса, над головой, в прыжке; hitAt — миг касания в записи. */
  side: {clips: ['rohr_kick_side', 'kick_soccerball_2'], hit: true, rm: .2, style: true, upper: 'moving', out: .75},
  drive: {clips: ['soccer_pass', 'kick_soccerball'], run: 'strike_foward_jog', hit: true, rm: .5, style: true, out: .8},
  punt: {clips: ['goalkeeper_drop_kick'], hit: true, hitAt: 2.17, rm: .1, style: true, out: .8},
  trap: {clips: ['receive_soccerball'], hit: true, hitAt: 1.13, foot: true, upper: 'moving', out: .4},
  scoop: {clips: ['goalkeeper_scoop'], hit: true, hitAt: .72, rm: .08, persist: true, out: .7},
  catch1: {clips: ['goalkeeper_catch'], hit: true, hitAt: .45, rm: .2, persist: true, out: .8},
  catch2: {clips: ['goalkeeper_catch_2'], hit: true, hitAt: .35, rm: .2, persist: true},
  catch3: {clips: ['goalkeeper_catch_3'], hit: true, hitAt: 1.45, rm: .08, persist: true, out: .75},
  kslide: {clips: ['pray_knees'], hold: true, from: .5, rate: .15},   // 02.12: «прикол» — тренер едет на коленях (m3d.js): стоит на коленях прямо, запись почти не идёт (к концу записи он кланяется до земли)
  cthrow: {clips: ['goalkeeper_overhand_throw'], persist: true},   // 21.11: «прикол» — тренер швыряет бутылку (m3d.js)
  feint: {clips: ['rohr_feint_stepover', 'rohr_feint_dragback', 'rohr_feint_pullback', 'rohr_feint_stop', 'rohr_feint_cut', 'rohr_feint_side'], alt: ['feint_dodge_right', 'feint_dodging_a'], rm: .6, side: true, rate: 1.15, persist: true}, spin: {clips: ['soccer_spin'], rm: .15},
  receive: {clips: ['receive_soccerball'], rate: 1.5, moveOut: true, upper: 'moving'}, chestr: {clips: ['chest_receive'], rate: 1.3, moveOut: true},
  bsit: {clips: ['bench_sit'], hold: true, keep: true}, bcele: {clips: ['bench_celebrate_sitting', 'bench_clap'], loop: true, keep: true},
  bsad: {clips: ['bench_disbelief'], hold: true, keep: true}, butt: {clips: ['sad_frustration']}, hold: {clips: ['sad_idle'], loop: true},
};
export const ACT_TABLE = ACT;
const KICK_FOOT = {kick_soccerball: 'L', receive_soccerball: 'L'};      // этап 5: какой ногой бьёт запись (без метки foot — правой; проверено позой в момент касания)

export function newAnim() { return {loco: [], act: null, prev: null, lastPz: null, down: null, ph: 0, yawAdd: 0}; }
export const yawOf = a => Math.atan2(Math.cos(a), Math.sin(a));
const hipK = (rig, c) => rig.hipsRest.y / c.hipsY;

/* ---------------- передвижение ---------------- */
/* этап 5 (02.12, жалоба «непонятно что делают ногами»): замер — запись бега менялась ~180 раз в минуту на фигуру, 73 % смен — меньше
   чем через 0,3 с после прошлой (шаг ↔ трусца ↔ бег на каждом колебании скорости); почти всё время ноги — в смешивании двух записей,
   опорная стопа едет. Теперь: выбор — по сглаженной скорости (≈0,12 с), запас «своей» записи больше (.18 → .4), и выбранная запись
   держится не меньше 0,45 с, пока скорость и направление в её пределах (скорость проигрывания всё равно идёт по настоящей скорости). */
const LOCO_HOLD = 450, LOCO_KEEP = .4;
/* этап 16 (23.12, слово владельца «движение как у настоящих»): замер на настоящем ходе матча в браузере — 17 % времени игрок идёт шагом
   не туда, куда смотрит корпус (боком, по диагонали, пятясь), а записей медленного бокового шага нет: играла запись шага вперёд или
   трусцы боком на трети скорости — опорная стопа ехала на 50–80 % скорости хода, ноги двигались «как в замедленной съёмке» (шаг раз в 1,6 с).
   Как в больших играх (доворот и растяжение шага): низ тела (таз и ноги) довёрнут по ходу до WARP_MAX от направления записи, грудь —
   наполовину (WARP_CHEST), голова смотрит как раньше; медленнее записи идут короче и не намного реже (длина шага и частота делят
   скорость поровну, частота не ниже CAD_LO), быстрее — шаг до STRIDE_HI длиннее. Записи шага (walk, walk_back) доворачиваются до
   WARP_WALK: шагом вбок идут обычным шагом — таз по ходу, плечи вполоборота, голова на мяч, — а не замедленной трусцой боком
   (запись, которая шла бы медленнее SLOW_K своей скорости, проигрывает выбор: SLOW_PEN). ?warp=0 — как было. */
const WARP_ON = new URLSearchParams(location.search).get('warp') !== '0';
const WARP_MAX = 1.05, WARP_WALK = 1.75, WARP_CHEST = .5, STRIDE_HI = 1.15, CAD_LO = {walk: .7, walk_back: .7}, CAD_LO_JOG = .6, SLOW_K = .6, SLOW_PEN = .5;
const warpMax = name => name === 'walk' || name === 'walk_back' ? WARP_WALK : WARP_MAX;
const LEGS = new Set(['LeftUpLeg', 'LeftLeg', 'LeftFoot', 'LeftToeBase', 'RightUpLeg', 'RightLeg', 'RightFoot', 'RightToeBase']);
const WARP_K = {Hips: 1, Spine: .83, Spine1: .67};
const wrapA = x => Math.atan2(Math.sin(x), Math.cos(x));
/* этап 17 (23.12, «неестественные движения»): замер поз в браузере — таз фигуры переворачивался на 180° за 0,1–0,2 с, когда шаг вперёд с доворотом
   сменялся шагом назад (ход под 84–103° к корпусу: у двух записей таз смотрит в противоположные стороны, а смешивались они напрямую) — 14 рывков
   таза на фигуру в минуту. Теперь поворот низа тела относительно корпуса — одна непрерывная величина (an.pY): к нужному положению она идёт не быстрее
   PEL.rel (и не быстрее PEL.v по миру, когда поворачивается и сам корпус), все записи в смеси повёрнуты на неё же, а пока таз в повороте, запись шага
   берётся по ходу относительно таза — через приставной шаг, как разворачивается человек. Сменить «вперёд» на «назад» дороже на PEL.sw за радиан поворота таза. */
const PEL = {v: 9, rel: 6.5, idle: 4.5, sw: .35, res: .5, near: .3};
function pelTurn(an, pT, th, dt, rel) {
  const wR = an.thP !== undefined && dt > 0 ? clamp(wrapA(th - an.thP) / dt, -12, 12) : 0; an.thP = th;
  if (an.pY === undefined) { an.pY = pT; return; }
  const lo = Math.max(-rel, -PEL.v - wR), hi = Math.min(rel, PEL.v - wR);
  an.pY = clamp(an.pY + clamp((pT - an.pY) / Math.max(dt, .07), lo, hi) * dt, -WARP_WALK, WARP_WALK);
}
function pickRel(f, aP, sp, gk) {          // запись шага по ходу относительно таза (пока таз в повороте)
  let best = null, bs = 1e9; const L1 = f.an.loco, top = L1.length ? L1[L1.length - 1] : null;
  for (const L of MV.loco) {
    if (L.gkOnly && !gk) continue;
    const ls = L.sp * hipK(f.rig, MV.clips[L.name]), d = Math.abs(wrapA(aP - L.a));
    let s = d * .5 + Math.max(0, d - PEL.res) * 4 + Math.abs(Math.log(sp / ls)) * (sp < ls ? .6 : 1.1);
    if (top && top.name === L.name && top.mirror === L.mirror) s -= .25;
    if (s < bs) { bs = s; best = L; }
  }
  return best;
}
function strideFor(r, name) {              // r — скорость игрока к скорости записи → доля длины шага (частота = r / доля)
  if (!WARP_ON) return 1;
  if (r >= 1) return Math.min(STRIDE_HI, Math.pow(r, .4));
  return Math.max(.2, r / Math.max(CAD_LO[name] || CAD_LO_JOG, Math.sqrt(r)));
}
function pickLoco(f, lx, lz, sp, gk, holder, now) {
  let best = null, bs = 1e9; const an = f.an, cur = an.l0 || (an.loco.length ? an.loco[an.loco.length - 1] : null);   // an.l0 — прошлый устоявшийся выбор (на экране при повороте таза может быть другая запись)
  const a = Math.atan2(lx, lz);
  for (const L of MV.loco) {
    if (L.gkOnly && !gk) continue;
    const k = hipK(f.rig, MV.clips[L.name]), ls = L.sp * k;
    let d = Math.abs(Math.atan2(Math.sin(a - L.a), Math.cos(a - L.a)));
    const wm = warpMax(L.name);
    let s = WARP_ON ? d * .5 + Math.max(0, d - wm) * 4 + Math.abs(Math.log(sp / ls)) * 1.1 : d * 2.2 + Math.abs(Math.log(sp / ls)) * 1.1;
    if ((!WARP_ON && sp / ls < .55) || sp / ls > 1.7) s += .8;
    if (WARP_ON && sp / ls < SLOW_K && !L.gkOnly) s += SLOW_PEN;
    if (WARP_ON && Math.abs(L.a) > 2.2) s += .15;                 // вбок — охотнее шагом вперёд с доворотом, чем пятясь
    if (WARP_ON && an.pY !== undefined) s += PEL.sw * Math.abs(clamp(wrapA(a - L.a), -wm, wm) - an.pY);   // этап 17: на сколько пришлось бы повернуть таз
    if (L.gkOnly && sp < 3) s -= .3;
    if (cur && cur.name === L.name && cur.mirror === L.mirror) { s -= WARP_ON ? .25 : LOCO_KEEP;            // гистерезис: не дёргаться между соседними
      if (now - (an.locoT || 0) < LOCO_HOLD && d < (WARP_ON ? wm - .1 : .45) && sp / ls > (WARP_ON ? .15 : .5) && sp / ls < 1.9) return L; }           // только что выбрана и ещё подходит — держим
    if (s < bs) { bs = s; best = L; }
  }
  const dr = holder && sp > 1.6 && sp < 4.2 && Math.abs(a) < .5 && MV.clips.dribble;
  if (dr) best = {name: 'dribble', mirror: false, sp: MV.clips.dribble.v[1], a: 0};
  else if (cur && cur.name === 'dribble' && holder && sp > 1.3 && sp < 4.6 && Math.abs(a) < .7) best = cur;
  if (!best || !cur || best.name !== cur.name || best.mirror !== cur.mirror) an.locoT = now;
  return best;
}
function setLoco(f, name, mirror, rate, ss, wy, dir, cs) {
  const an = f.an, L = an.loco, top = L[L.length - 1];
  if (top && top.name === name && top.mirror === mirror) { top.target = 1; top.rate = rate; top.ssT = ss; top.wyT = wy; return; }
  const c = MV.clips[name];
  let t = 0;
  if (top && top.loop && c.loop) {                 // стык фаз: та же доля шага по левому бедру (зеркало — полцикла)
    const pc = MV.clips[top.name], phase = ((top.t / pc.dur - pc.ph + (top.mirror ? .5 : 0)) % 1 + 1) % 1;
    t = (((phase + c.ph - (mirror ? .5 : 0)) % 1 + 1) % 1) * c.dur;
  } else if (c.loop) t = ((f.seed % 1000) / 1000) * c.dur;
  for (const l of L) l.target = 0;
  const gait = MV.gait.has(name);                  // этап 5: циклы шага идут по общей фазе (см. animate)
  if (gait && !L.some(l => l.gait)) f.an.gph = (((t / c.dur - c.ph + (mirror ? .5 : 0)) % 1) + 1) % 1;
  L.push({name, mirror, t, w: top ? 0 : 1, target: 1, rate, loop: c.loop, gait, stride: gait ? Math.hypot(c.v[0], c.v[1]) * hipK(f.rig, c) * c.dur : 0,
    ss: ss === undefined ? 1 : ss, ssT: ss, wy: wy || 0, wyT: wy, dir, cs});   // этап 16: доля длины шага и доворот низа тела — свои у каждой записи в смеси
  if (L.length > 4) L.shift();
}

/* ---------------- поза фигуры: смесь записей → кости ---------------- */
const W_ = {}, _q1 = {}, _t = {}, WL_ = {}, WA_ = {};      // WL_, WA_ — цепочки костей «только шаг» и «только эпизод»
let _qs = null, _qy = null, _va = null, _vb = null;
let _pY = null;                             // общий поворот таза фигуры в этой позе (an.pY)
function legWarp(s, k, q) {                // этап 16: запись в смеси — низ тела довёрнут по ходу, грудь наполовину
  /* этап 17: таз и грудь у всех записей смеси повёрнуты одинаково (на общий поворот таза), а на свою поправку по ходу — только ноги:
     иначе при смене записи таз у двух записей смотрел в разные стороны (до 57°) и за время смешивания перескакивал */
  const y = LEGS.has(k) ? s.wy : (_pY === null ? s.wy : _pY) * (WARP_K[k] || WARP_CHEST);
  if (y) { const h = y / 2; q.premultiply(_qy.set(0, Math.sin(h), 0, Math.cos(h))); }
}
/* длина шага: нога целиком (бедро и голень) поворачивается от тазобедренного сустава к вертикали на долю (1 − k) своего отклонения.
   Колено согнуто как в записи — стопа в переносе так же поднята, а не волочится; стопа смотрит как в записи. Короче шаг — таз чуть выше
   (опорная нога прямее): стопы на газон ставит footLock в m3d.js. */
function legSwing(f, side, k) {
  const rig = f.rig, B = f.bones, up = side + 'UpLeg', lo = side + 'Leg', ft = side + 'Foot';
  if (!B[up] || !B[lo] || !B[ft] || !W_[up] || !W_[lo] || !W_[ft] || !rig.bindPos[ft]) return;
  const G = rig.legV || (rig.legV = {});
  if (!G[up]) { G[up] = rig.bindPos[lo].clone().sub(rig.bindPos[up]); G[lo] = rig.bindPos[ft].clone().sub(rig.bindPos[lo]); G[up + 'q'] = rig.bindQ[up].clone().invert(); G[lo + 'q'] = rig.bindQ[lo].clone().invert(); }
  _va.copy(G[up]).applyQuaternion(_qs.copy(W_[up]).multiply(G[up + 'q']));
  _vb.copy(G[lo]).applyQuaternion(_qs.copy(W_[lo]).multiply(G[lo + 'q']));
  _va.add(_vb); const len = _va.length(), hz = Math.hypot(_va.x, _va.z); if (len < 1e-4 || hz < 1e-4) return;
  const th = Math.atan2(hz, -_va.y), h = (1 - k) * th / 2, sn = Math.sin(h) / hz;       // ось — (dz, 0, −dx): поворот ноги к вертикали
  _qs.set(_va.z * sn, 0, -_va.x * sn, Math.cos(h));
  W_[up].premultiply(_qs); W_[lo].premultiply(_qs);
  const p = rig.parent[up];
  B[up].quaternion.copy(_ql.copy(p ? W_[p] : rig.topQ).invert().multiply(W_[up]));
  B[ft].quaternion.copy(_ql.copy(W_[lo]).invert().multiply(W_[ft]));
}
const HIP_OFF = .7, HIP_V = 3, HIP_BACK = 1.5;   // тело от места игрока: не дальше (м) и не быстрее (м/с); назад к месту (этап 20) — шагом: после броска вратаря и подката тело возвращалось на 0,7 м за четверть секунды
let _ql, _qm, _qw, _tmp, _v1, _v2, _v3, _qi;
let _hp0 = null;            // таз последней посчитанной позы (в осях фигуры)
function ensureTmp() { if (_ql) return; _ql = _qa(); _qm = _qa(); _qw = _qa(); _tmp = _qa(); _qi = _qa(); _qs = _qa(); _qy = _qa(); _va = new T.Vector3(); _vb = new T.Vector3(); _v1 = new T.Vector3(); _v2 = new T.Vector3(); _v3 = new T.Vector3(); }
function pose(f, samples, actS, actW, low) {      // low — доля эпизода в низе тела (0 — ноги идут сами)
  ensureTmp();
  const rig = f.rig, Q0 = rigQ0(rig), B = f.bones;
  let wsum = 0; for (const s of samples) wsum += s.w;
  _pY = WARP_ON && f.an && f.an.pY !== undefined ? f.an.pY : null;
  for (const k of rig.order) {
    const b = B[k]; if (!b) continue;
    const i = MV.idx[k], p = rig.parent[k], pw = p ? W_[p] : rig.topQ, w = W_[k] || (W_[k] = _qa());
    if (i !== undefined && (samples.length || actS)) {
      let acc = 0; const q = _q1[k] || (_q1[k] = _qa());
      for (const s of samples) {
        const c = MV.clips[s.name], src = s.mirror ? MV.idx[mirrorMX(k)] : i;
        sampleQ(c, s.t, src, s.mirror, _qm, _tmp);
        if (s.ss !== undefined) legWarp(s, k, _qm);
        if (!acc) q.copy(_qm); else q.slerp(_qm, s.w / (acc + s.w));
        acc += s.w;
      }
      const aw = actS ? (UPPER.has(k) ? actW : actW * low) : 0;
      if (actS) {
        /* этап 17: эпизод смешивается с шагом в осях родительской кости, а не «по миру». Замер: на выходе из паса предплечье за кадр
           перескакивало на 140° — у записи паса и записи бега рука в пространстве смотрит в противоположные стороны, и «короткий путь»
           между ними менялся от кадра к кадру. В своих суставах (локоть, плечо) позы близки — переход идёт как у человека. */
        const c = MV.clips[actS.name], src = actS.mirror ? MV.idx[mirrorMX(k)] : i, wa = WA_[k] || (WA_[k] = _qa()), wl = WL_[k] || (WL_[k] = _qa());
        sampleQ(c, actS.t, src, actS.mirror, _qm, _tmp);
        if (actS.wy || _pY) legWarp(actS, k, _qm);
        wa.copy(_qm).multiply(Q0[k]).multiply(rig.bindQ[k]);
        if (!acc) { wl.copy(wa); w.copy(wa); _ql.copy(pw).invert().multiply(w); }
        else {
          wl.copy(q).multiply(Q0[k]).multiply(rig.bindQ[k]);
          _ql.copy(p ? WL_[p] : rig.topQ).invert().multiply(wl);
          if (aw > 0) _ql.slerp(_qw.copy(p ? WA_[p] : rig.topQ).invert().multiply(wa), aw);
          w.copy(pw).multiply(_ql);
        }
      } else { w.copy(q).multiply(Q0[k]).multiply(rig.bindQ[k]); _ql.copy(pw).invert().multiply(w); }
    } else {
      _ql.copy(rig.bindLocal[k]); w.copy(pw).multiply(_ql);
      if (actS) { (WL_[k] || (WL_[k] = _qa())).copy(p ? WL_[p] : rig.topQ).multiply(_ql); (WA_[k] || (WA_[k] = _qa())).copy(p ? WA_[p] : rig.topQ).multiply(_ql); }
    }
    b.quaternion.copy(_ql);
  }
  { let g1 = 0, g2 = 0, gw = 0; for (const s of samples) if (s.stride && s.ss !== undefined) { g1 += s.w * s.stride; g2 += s.w * s.stride * s.ss; gw += s.w; }   // этап 16: длина шага смеси
    let k = g1 > 0 ? g2 / g1 : 1; if (wsum > 0) k = 1 + (k - 1) * Math.min(1, gw / wsum);      // этап 17: по доле записей шага в смеси — иначе на первом кадре шага ноги стойки перескакивали
    if (actS && low > 0) k = 1 + (k - 1) * (1 - actW * low);
    if (Math.abs(k - 1) > .01) { legSwing(f, 'Left', k); legSwing(f, 'Right', k); } }
  // таз: высота и покачивание из записей; путь вперёд у циклов убран (фигуру ведёт логика), у эпизодов — доля rm
  const hp = _v1.copy(rig.hipsRest); let acc = 0;
  const hipOf = (s, out) => {
    const c = MV.clips[s.name], k = hipK(rig, c), h = sampleH(c, s.t, _v2);
    let dx = h.x - c.h[0], dz = h.z - c.h[2];
    if (s.loop) { const u = (s.t % c.dur) / c.dur; dx -= c.dh[0] * u; dz -= c.dh[1] * u; }
    else { const rm = s.rm || 0; dx *= rm; dz *= rm; }
    if (s.mirror) dx = -dx;
    if (s.ss !== undefined && s.ss !== 1) { dx *= s.ss; dz *= s.ss; }                      // этап 16: короче шаг — меньше качание таза
    if (s.wy) { const cs = Math.cos(s.wy), sn = Math.sin(s.wy), x = dx; dx = x * cs + dz * sn; dz = -x * sn + dz * cs; }
    return out.set(rig.hipsRest.x + dx * k, h.y * k, rig.hipsRest.z + dz * k);
  };
  let up = 0;
  for (const s of samples) { hipOf(s, _v3); if (!acc) hp.copy(_v3); else hp.lerp(_v3, s.w / (acc + s.w)); acc += s.w; up += s.w * (s.wy || 0); }
  if (actS && low > 0) { hipOf(actS, _v3); if (!acc) hp.copy(_v3); else hp.lerp(_v3, actW * low); }
  f.upYaw = _pY !== null ? WARP_CHEST * _pY : WARP_CHEST * ((acc ? up / acc : 0) * (actS ? 1 - actW : 1) + (actS ? (actS.wy || 0) * actW : 0));                          // на сколько грудь довёрнута вместе с ногами (взгляд это учитывает)
  /* 22.12, слово владельца «игрок улетает куда-то»: замер в браузере (каждый показанный кадр) — в стойке защитника (rohr_defend) и в финте
     «разворот» таз уезжал от места игрока на 1,3–1,8 м, а в конце удара возвращался за один кадр (до 1,7 м). Один предел на все записи:
     тело не дальше HIP_OFF от места игрока и смещается не быстрее HIP_V — без скачков, какой бы ни была запись. */
  { const ox = hp.x - rig.hipsRest.x, oz = hp.z - rig.hipsRest.z, m = Math.hypot(ox, oz), c = m > HIP_OFF ? HIP_OFF / m : 1, tx = ox * c, tz = oz * c;
    const nowT = performance.now(), gap = (nowT - (f.hoT || 0)) / 1000; f.hoT = nowT;
    if (f.hoX === undefined || !(gap < .3)) { f.hoX = tx; f.hoZ = tz; }
    else { const ex = tx - f.hoX, ez = tz - f.hoZ, e = Math.hypot(ex, ez), lim = (Math.hypot(tx, tz) < Math.hypot(f.hoX, f.hoZ) - .02 ? HIP_BACK : HIP_V) * gap; if (e > lim) { f.hoX += ex / e * lim; f.hoZ += ez / e * lim; } else { f.hoX = tx; f.hoZ = tz; } }
    hp.x = rig.hipsRest.x + f.hoX; hp.z = rig.hipsRest.z + f.hoZ; }
  (_hp0 || (_hp0 = new T.Vector3())).copy(hp);
  const top = B[rig.top]; if (top) top.position.copy(_v2.copy(hp).sub(rig.topPos).applyQuaternion(_qi.copy(rig.topQ).invert()).divideScalar(rig.topScale));
  const S = f.an && f.an.snap;                 // этап 17: запись эпизода сменилась — поза доходит до новой от той, что была на экране
  if (S && S.t0 !== undefined) { const u = (performance.now() - S.t0) / S.ms;
    if (!(u >= 0 && u < 1)) S.t0 = undefined;
    else { const w = 1 - u * u * (3 - 2 * u); for (const k of rig.order) { const b = B[k], q = S.q[k]; if (b && q) b.quaternion.slerp(q, w); } if (top && S.p) top.position.lerp(S.p, w); } }
}
/* этап 17: замер — когда одна запись эпизода сменяла другую (жест → жест, финт → пас, приём → пас), поза менялась за один кадр: руки и ноги
   перескакивали на 60–170°. Теперь при такой смене запоминается поза, что была на экране, и новая запись проступает из неё за SNAP_MS
   (удар — быстрее: касание мяча ждать нельзя). Голова и шея — отдельно: их ведёт взгляд (lookAt). */
const SNAP_MS = 160, SNAP_KICK = 80, SNAP_UP = 340;      // поднимается с газона — не рывком
function snapPose(f, ms) {
  if (!f.rig || !f.bones) return; ensureTmp();
  const an = f.an, B = f.bones, S = an.snap || (an.snap = {q: {}, p: null});
  const L = an.lnHas && an.lnQ;                // наклон корпуса (lean) в снимок не идёт: он накладывается поверх позы каждый кадр заново
  for (const k of f.rig.order) { const b = B[k]; if (!b || k === 'Head' || k === 'Neck') continue; (S.q[k] || (S.q[k] = _qa())).copy(L && L[k] || b.quaternion); }
  const top = B[f.rig.top]; if (top) (S.p || (S.p = new T.Vector3())).copy(top.position);
  S.t0 = performance.now(); S.ms = ms;
}

/* ---------------- промежуточная поза ----------------
   Этап 20 (24.12, слово владельца «неуклюжие действия»): на общем плане поза считается через кадр (экономия процессора), и руки с ногами
   менялись рывком раз в два кадра, а место игрока — каждый кадр: тело дёргалось относительно себя, на телефоне с 30 кадрами в секунду —
   всего 15 поз в секунду. Считать каждый кадр дорого, а показать середину между двумя посчитанными позами почти ничего не стоит: в кадре
   расчёта — середина, в следующем — сама новая поза. Отставание — один кадр. Взгляд, рука у соседа и замок стопы ложатся поверх. */
const SMO_HEAD = 7;           // рад/с
let _qh = null;
export function smooth(f, fresh, now) {
  const rig = f.rig, B = f.bones, top = B && rig && B[rig.top]; if (!top) return false;
  const S = f.smo || (f.smo = {a: {}, b: {}, pa: new T.Vector3(), pb: new T.Vector3(), t: -1e9, n: 0, odd: false});
  if (!fresh) { if (!S.n || now - S.t > 120 || now < S.t) return false;
    for (const k of rig.order) if (B[k] && S.b[k]) B[k].quaternion.copy(S.b[k]);
    top.position.copy(S.pb); S.odd = true; return true; }
  const cont = S.n && S.odd && now - S.t < 120 && now >= S.t;     // прошлый кадр был без расчёта — показываем середину; считаем подряд — сразу новую
  for (const k of rig.order) { const b = B[k]; if (!b) continue; const qb = S.b[k] || (S.b[k] = new T.Quaternion()), qa = S.a[k] || (S.a[k] = new T.Quaternion());
    qa.copy(qb);
    /* голова и шея при смене записи: у снимка позы (snapPose) их нет, и на ударе головой или жесте голова за кадр перескакивала на 35° —
       теперь не быстрее SMO_HEAD (взгляд ложится поверх) */
    if (S.n && now - S.t < 120 && now >= S.t && (k === 'Head' || k === 'Neck')) { _qh = (_qh || new T.Quaternion()).copy(b.quaternion); b.quaternion.copy(qa).rotateTowards(_qh, SMO_HEAD * (now - S.t) / 1000); }
    qb.copy(b.quaternion); if (cont) b.quaternion.slerpQuaternions(qa, qb, .5); }
  S.pa.copy(S.pb); S.pb.copy(top.position); if (cont) top.position.lerpVectors(S.pa, S.pb, .5);
  S.t = now; S.n++; S.odd = false; return true;
}

/* ---------------- наклон корпуса по ускорению ----------------
   Этап 18 (23.12, слово владельца «движение как у настоящих», образец — добавочный наклон по ускорению в больших играх): фигура бежала
   «столбиком» — корпус стоял так, как в записи ровного бега, как бы игрок ни разгонялся, тормозил и поворачивал. Теперь корпус подаётся
   туда, куда игрок ускоряется: набирает ход — вперёд (до LEAN.fwd), тормозит — назад (LEAN.back), меняет направление — внутрь поворота
   (LEAN.side). Ускорение — по сглаженной скорости игрока (LEAN.tau), наклон — поворот костей корпуса вокруг горизонтальной оси поперёк
   ускорения; ноги ведут запись и замок стопы. Шагом почти не наклоняются (LEAN.v0…v1 м/с), эпизод во весь рост (удар, подкат, падение)
   ведёт корпус сам. Только показ. ?lean=0 — выключить. */
const LEAN = {on: new URLSearchParams(location.search).get('lean') !== '0', k: .028, fwd: .2, back: .13, side: .17, tau: .16, v0: .9, v1: 1.8, out: .1, sv0: 2.6, sk: .022, smax: .09,
  mul: +new URLSearchParams(location.search).get('lean') || 1, parts: [['Spine', .45], ['Spine1', .3], ['Spine2', .25]]};
const _ln = {q: null, a: null, b: null, ax: null};
function lean(f, th, sp, act, down, dt) {
  const an = f.an, B = f.bones; an.lnHas = false; if (!B.Spine) return;
  if (!_ln.q) { _ln.q = new T.Quaternion(); _ln.a = new T.Quaternion(); _ln.b = new T.Quaternion(); _ln.ax = new T.Vector3(); }
  const w = down ? 0 : clamp((sp - LEAN.v0) / LEAN.v1, 0, 1) * (1 - clamp(act * 2, 0, 1));
  const sF = Math.sin(th), cF = Math.cos(th), aF = (an.ax || 0) * sF + (an.az || 0) * cF, aS = (an.ax || 0) * cF - (an.az || 0) * sF;   // вдоль корпуса и поперёк
  const vF = (an.wvx || 0) * sF + (an.wvz || 0) * cF, run = clamp((vF - LEAN.sv0) * LEAN.sk, 0, LEAN.smax);     // на бегу корпус и так подан вперёд — тем больше, чем быстрее
  const k = 1 - Math.exp(-dt / LEAN.out);
  an.lnF = (an.lnF || 0) + (clamp(aF * LEAN.k + run, -LEAN.back, LEAN.fwd) * w - (an.lnF || 0)) * k;
  an.lnS = (an.lnS || 0) + (clamp(aS * LEAN.k, -LEAN.side, LEAN.side) * w - (an.lnS || 0)) * k;
  const lx = (sF * an.lnF + cF * an.lnS) * LEAN.mul, lz = (cF * an.lnF - sF * an.lnS) * LEAN.mul, m = Math.hypot(lx, lz);
  if (m < .008) return;
  _ln.ax.set(lz / m, 0, -lx / m);                             // ось поперёк наклона: «верх» идёт в сторону (lx, lz)
  an.lnHas = true; const Q0 = an.lnQ || (an.lnQ = {});
  for (const [n, part] of LEAN.parts) { const b = B[n]; if (!b) continue;
    (Q0[n] || (Q0[n] = new T.Quaternion())).copy(b.quaternion);   // поза до наклона — для снимка (snapPose)
    _ln.q.setFromAxisAngle(_ln.ax, m * part);
    b.getWorldQuaternion(_ln.a); _ln.a.premultiply(_ln.q);
    b.parent.getWorldQuaternion(_ln.b); b.quaternion.copy(_ln.b.invert().multiply(_ln.a)); }
}

/* ---------------- одна фигура за кадр ---------------- */
/* 22.12, слово владельца «не должно быть бега спиной и кручения»: замер в браузере — к цели паса фигура доворачивалась до 20 рад/с (1100°/с),
   лицом к владельцу мяча пятились до 4 м/с. Теперь: к цели удара — не быстрее YAW_KICK, лицом к мячу держатся только шагом (GUARD_V),
   быстрее BACK_RUN спиной вперёд не бегут — разворачиваются по ходу. */
/* этап 17 (23.12, «также бегают спиной»): замер — из 37 случаев «спиной быстрее шага» за 4 минуты 17 давал опекун (лицом к владельцу мяча до 2,3 м/с
   и сколько угодно метров). Теперь лицом к владельцу держатся только шагом (GUARD_V) и не дальше GUARD_MAX метров спиной подряд — дальше как все,
   корпус по ходу, пока не остановится; быстрее BACK_RUN спиной не бегут. */
const GUARD_V = 1.7, BACK_RUN = 1.8, YAW_KICK = 8, GUARD_MAX = 2.2;
/* этап 17 (23.12, покадровый разбор «кручения»): игрок на бегу 3–4 м/с отдавал пас назад-вбок — фигура за четверть секунды проворачивалась
   к цели паса на 124°, шла боком и откручивалась обратно: три рывка за секунду. К цели удара корпус теперь доворачивается тем меньше, чем
   быстрее игрок бежит: стоя — до KICK_TURN.slow, на бегу — до KICK_TURN.fast (пас вбок и назад отдают, не разворачиваясь). */
const KICK_TURN = {slow: 1.7, fast: .8, v0: 1.2, v1: 3.4};
const kickLim = sp => lerp(KICK_TURN.slow, KICK_TURN.fast, clamp((sp - KICK_TURN.v0) / (KICK_TURN.v1 - KICK_TURN.v0), 0, 1));
const FEINT_V = 1.6, SPIN_GAP = 8000;      // финт записью — только на месте и шагом (м/с); разворот-«волчок» — не чаще раза в SPIN_GAP мс
function seedPick(f, list, salt) { return list[((f.seed >>> 0) + (salt || 0)) % list.length]; }
export function animate(C, f, p, F3, now, dt) {
  const an = f.an, K = C.K, gk = !!p.gk;
  const vx = (p.vx || 0) * 60 * K, vz = (p.vy || 0) * 60 * K, sp = Math.hypot(vx, vz);
  const isHolder = typeof holder !== 'undefined' && holder === key(p.t, p.s);
  // защитник рядом с владельцем мяча соперника: лицом к мячу (приставной шаг / шаг назад), а не спиной — только показ, курс логики не меняем
  // этап 5: доворот — от показанного корпуса (yawSm в m3d.js, f.ys), а не от курса логики: иначе при развороте ноги считали «вперёд»,
  // а корпус ещё смотрел в сторону — бег боком/спиной без записи для этого
  const yS = f.ys !== undefined ? f.ys : f.yaw, mvA = Math.atan2(vx, vz), wrap = x => Math.atan2(Math.sin(x), Math.cos(x));
  let yawWant = 0, guard = false;
  const hp = !isHolder && typeof holder !== 'undefined' && holder && typeof players !== 'undefined' ? players[holder] : null;
  { const shown = f.ry !== undefined ? f.ry : yS;                // путь спиной вперёд на показанной фигуре (м подряд)
    if (sp > .35 && Math.abs(wrap(mvA - shown)) > 1.75) { an.bkD = (an.bkD || 0) + sp * dt; an.bkT = now; } else if (Math.abs(now - (an.bkT || 0)) > 700) an.bkD = 0;
    if (an.gOff) { if (sp < .35) an.gOff = false; } else if ((an.bkD || 0) > GUARD_MAX) an.gOff = true; }
  if (hp && p.t < 2 && hp.t !== p.t && !p.gk && !an.gOff && sp < GUARD_V && Math.hypot(hp.x - p.x, hp.y - p.y) * K < 6 && !(an.act && !an.act.fadeOut)) {
    const yb = Math.atan2(hp.x - p.x, hp.y - p.y); yawWant = wrap(yb - yS); guard = true;
  }
  /* этап 5: корпус по ходу удара и при быстром беге спиной (только показ, курс логики не меняем).
     Удар/пас: мяч ушёл не туда, куда смотрит корпус (замер: 12–23 % ударов — больше 60°), — корпус быстро доворачивается к цели.
     Пятится быстрее 3,3 м/с (логика пятится до 4,6 м/с — ноги «семенят» назад): разворачивается и бежит лицом по ходу;
     обратно — не раньше чем через 0,7 с и когда медленнее 2,7 м/с или уже не назад. Опекающий владельца мяча — по-прежнему лицом к нему. */
  const back = sp > .5 && Math.abs(wrap(mvA - f.yaw)) > 2.0;
  if (!an.turnBack && back && sp > BACK_RUN && !gk && !isHolder && !guard && p.t < 2) { an.turnBack = true; an.turnBackT = now + 700; }
  else if (an.turnBack && now > an.turnBackT && (sp < BACK_RUN - .5 || Math.abs(wrap(mvA - f.yaw)) < 1.6 || guard)) an.turnBack = false;
  let yRate = 6, yMax = 7;
  if (an.kick && now < an.kick.until && an.act && !an.act.fadeOut) { const m = an.kick.lim || 3.2; yawWant = clamp(wrap(an.kick.dir - yS), -m, m); yRate = 12; yMax = YAW_KICK; }
  else if (an.turnBack) { yawWant = wrap(mvA - yS); yMax = 6; }
  an.yawAdd = wrap(an.yawAdd + clamp(wrap(yawWant - an.yawAdd) * Math.min(1, dt * yRate), -yMax * dt, yMax * dt));
  const th = f.ry !== undefined ? f.ry : yS + an.yawAdd, lx = vx * Math.cos(th) - vz * Math.sin(th), lz = vx * Math.sin(th) + vz * Math.cos(th);
  F_EV.f = f; visualEvents(f, p, an, isHolder, sp, lx, lz, now, K, gk);
  // эпизод: новая поза логики → своя запись
  let pz = F3.pz, down = F3.down;
  if (down) pz = down === 'roll' ? 'roll' : p.lie || p.hurt ? 'hurt' : 'down';
  const pd = p.pose && now < p.pose.until ? p.pose : null;
  const token = pz ? pz + '|' + (pd ? pd.t0 : '') : null;
  /* этап 20: лежит или сидит после подката, а логика уже даёт новую позу (толкнул, замахал руками, схватился за голову) — раньше новая запись
     ставила его на ноги за 0,13 с. Теперь сначала встаёт, потом — новая поза; падать дальше (сбили, перекат, ещё подкат) — можно сразу,
     и мяч играет сразу: иначе пас или удар уходил от лежащего без движения ноги */
  const lowStay = pz && an.lowK < .72 && an.act && !an.act.fadeOut && !an.act.keep && !/^(down|roll|hurt|getup|slide|dive|fish|reach|bike|plant|kick|pass|head|volley|throw)$/.test(pz) && now - (an.lowT || now) < 2600;
  const diving = lowStay || an.act && an.act.lie && !an.act.fadeOut && pz === 'carry';   // поймал в прыжке: сначала приземлится и встанет, потом — мяч у груди
  if (token !== an.lastPz && !diving) {
    const prevPz = an.lastPz && an.lastPz.split('|')[0];
    an.lastPz = token;
    if (pz) startAct(f, pz, pd, gk, sp, now, prevPz, p);
    else if (an.act && !an.act.keep && !an.act.persist) an.act.fadeOut = true;   // удар/подкат/голова/финт доигрываются до конца записи
    if (!pz && prevPz && /^(down|hurt|roll)$/.test(prevPz)) startAct(f, 'getup', null, gk, sp, now, prevPz, p);
  }
  // передвижение
  // этап 5: выбор записи — по сглаженной скорости, «стоит / идёт» — с запасом (иначе на 0,3 м/с стойка ↔ шаг мигают)
  // этап 17: сглаживается скорость по полю и каждый кадр переводится в оси фигуры. Раньше сглаживалась уже в осях фигуры: пока фигура
  // поворачивалась (до 8 рад/с), «куда иду относительно корпуса» отставало на ~55° — на развороте ноги шли боком и назад, хотя игрок бежал вперёд
  const ks = an.wvx === undefined ? 1 : 1 - Math.exp(-dt / .12);
  an.wvx = an.wvx === undefined ? vx : an.wvx + (vx - an.wvx) * ks; an.wvz = an.wvz === undefined ? vz : an.wvz + (vz - an.wvz) * ks;
  an.svx = an.wvx * Math.cos(th) - an.wvz * Math.sin(th); an.svz = an.wvx * Math.sin(th) + an.wvz * Math.cos(th);
  { const fresh = an.lvx !== undefined && dt > 0 && dt < .25, kA = fresh ? 1 - Math.exp(-dt / LEAN.tau) : 1;      // этап 18: ускорение игрока, м/с² (для наклона корпуса)
    const ax = fresh ? clamp((an.wvx - an.lvx) / dt, -12, 12) : 0, az = fresh ? clamp((an.wvz - an.lvz) / dt, -12, 12) : 0;
    an.lvx = an.wvx; an.lvz = an.wvz; an.ax = (an.ax || 0) + (ax - (an.ax || 0)) * kA; an.az = (an.az || 0) + (az - (an.az || 0)) * kA; }
  const ssp = Math.hypot(an.svx, an.svz);
  an.moving = an.moving ? ssp > .24 || sp > .45 : sp > .45 && ssp > .32;
  if (an.moving) {
    const L0 = pickLoco(f, an.svx, an.svz, Math.max(.3, ssp), gk, isHolder, now); an.l0 = L0;      // устоявшийся выбор: какой записью идти и куда повернуть таз
    const mvL = Math.atan2(an.svx, an.svz), wm0 = warpMax(L0.name), a0 = an.act;
    const body = a0 && !a0.fadeOut && a0.w > .3 && a0.upper !== true && !(a0.upK > .5);            // эпизод во весь рост (удар, подкат) — таз по корпусу
    const pT = WARP_ON && L0.a !== undefined && !body ? clamp(wrapA(mvL - L0.a), -wm0, wm0) : 0;
    pelTurn(an, pT, th, dt, PEL.rel);
    const aP = wrapA(mvL - an.pY), wyOf = dir => WARP_ON ? clamp(an.pY + clamp(wrapA(aP - dir), -PEL.res, PEL.res), -WARP_WALK, WARP_WALK) : 0;
    const L = WARP_ON && !body && Math.abs(pT - an.pY) > PEL.near ? pickRel(f, aP, Math.max(.3, ssp), gk) || L0 : L0;   // таз ещё в повороте — шаг по ходу относительно таза
    const c = MV.clips[L.name], k = hipK(f.rig, c);
    const cs = Math.hypot(c.v[0], c.v[1]) * k, rr = sp / cs;
    const ss = MV.gait.has(L.name) ? strideFor(rr, L.name) : 1, wy = L.a === undefined ? 0 : L === L0 ? clamp(wyOf(L.a), -wm0, wm0) : wyOf(L.a);
    setLoco(f, L.name, L.mirror, clamp(rr / ss, RATE_LO, RATE_HI), ss, wy, L.a, cs);   // шаг 6г: шире — шаг точнее в такт скорости
    // этап 16: уходящие из смеси записи шага тоже идут по ходу и своей длиной шага, а не как в момент смены
    for (const l of an.loco) if (l.target === 0) { if (l.dir !== undefined && l.cs) { l.wyT = wyOf(l.dir); l.ssT = strideFor(sp / l.cs, l.name); } else l.wyT = WARP_ON ? an.pY : 0; }
    if (C.STATQ && p.t < 2 && !f.bench && !f.staff) {           // шаг 6з (?stat=1): скорости фигур и упор скорости проигрывания
      const R = C.STAT.run || (C.STAT.run = {n: 0, t: 0, max: 0, hist: new Array(20).fill(0), hiT: 0, loT: 0, clip: {}});
      R.n++; R.t += dt; R.max = Math.max(R.max, sp); R.hist[Math.min(19, Math.floor(sp / .5))] += dt;
      if (rr > RATE_HI) R.hiT += dt; else if (rr < RATE_LO) R.loT += dt; R.clip[L.name] = (R.clip[L.name] || 0) + dt;
    }
  } else {
    const ball3 = typeof ball !== 'undefined' ? Math.hypot(ball.x - p.x, ball.y - p.y) * K : 99;
    /* этап 16: опекающий владельца мяча, когда стоит, — в обычной стойке готовности. Раньше играла запись «оборонительная работа ног»
       (rohr_defend_*): по логике игрок стоит, а тело уезжало от его места на 0,7 м и шагало на метр — рядом с мячом, у всех на виду. */
    let idle = gk ? 'goalkeeper_idle' : isHolder && MV.clips.rohr_dribble_3 ? (f.seed % 2 ? 'rohr_dribble_3' : 'rohr_dribble_1')      // стоит с мячом — набивает/держит мяч
      : ball3 < 9 && S.phase === 'play' && !stopped ? 'offensive_idle' : 'idle_breathing';
    const it = an.loco[an.loco.length - 1];                      // этап 5: стойку не меняем чаще раза в 1,5 с (мяч у границы 9 м — мигала)
    if (it && !it.gait && it.name !== idle && !gk && now - (an.idleT || 0) < 1500 && MV.clips[it.name].loop) idle = it.name;
    if (!it || it.name !== idle) an.idleT = now;
    pelTurn(an, 0, th, dt, PEL.idle); an.l0 = null;
    setLoco(f, idle, false, 1, undefined, WARP_ON ? an.pY : 0);
    for (const l of an.loco) l.wyT = WARP_ON ? an.pY : 0;      // этап 17: остановился — низ тела возвращается к корпусу вместе со стойкой, без рывка
    if (C.STATQ && p.t < 2 && !f.bench && !f.staff && C.STAT.run) { C.STAT.run.idleT = (C.STAT.run.idleT || 0) + dt; }
  }
  /* этап 5: циклы шага (бег, шаг, приставной, спиной) — на общей фазе по левому бедру. Раньше у каждой записи было своё время:
     при смене записи две смешиваемые записи быстро расходились по фазе — ноги в смеси «двоились», опорная стопа ехала.
     Теперь частота шага одна на всех: скорость / средняя по весам длина цикла (у каждой записи стопа идёт в такт скорости) */
  const L = an.loco, fade = 1 - Math.exp(-dt / .16);
  let gw = 0, gs = 0, gt = null;
  const kS = 1 - Math.exp(-dt / .15);
  for (const l of L) { l.w += (l.target - l.w) * fade;
    if (l.ssT !== undefined) l.ss += (l.ssT - l.ss) * kS;
    if (l.wyT !== undefined) l.wy += clamp(l.wyT - l.wy, -14 * dt, 14 * dt);      // этап 17: общий поворот таза (an.pY) уже плавный; без «через спину»
    if (l.gait) { gw += l.w; gs += l.w * l.stride * l.ss; if (!gt || l.w > gt.w) gt = l; } }
  { const tp = L[L.length - 1]; an.strideS = tp ? +(tp.ss || 1).toFixed(2) : 1; an.legYaw = tp ? +(tp.wy || 0).toFixed(2) : 0; }
  if (gt && gs > 0) { const dg = MV.clips[gt.name].dur, fq = clamp(sp / (gs / gw) * dg, RATE_LO, RATE_HI) / dg; an.gph = ((an.gph || 0) + dt * fq) % 1; }
  for (const l of L) { const c = MV.clips[l.name];
    if (l.gait) { l.t = (((an.gph + c.ph - (l.mirror ? .5 : 0)) % 1) + 1) % 1 * c.dur; continue; }
    l.t += dt * (l.rate || 1); if (l.loop) l.t %= c.dur; else l.t = Math.min(l.t, c.dur); }
  for (let i = L.length - 1; i >= 0; i--) if (L[i].target === 0 && L[i].w < .02) L.splice(i, 1);
  // запись эпизода
  let actS = null, actW = 0, lowK = 1;
  const a = an.act;
  if (a) {
    let c = MV.clips[a.name];
    if (a.tMax !== undefined && typeof ball !== 'undefined' && ball.t0 > a.wall) {   // упор, а мяч уже ушёл без позы удара — доиграть удар
      a.tMax = undefined; a.persist = true; a.hold = false; a.fadeOut = false; a.moveOut = true; a.minT = (c.hit || c.dur * .45) + .1; a.rate = 1;
      if (Math.hypot(ball.tx - ball.fx, ball.ty - ball.fy) > 20) an.kick = {dir: Math.atan2(ball.tx - ball.fx, ball.ty - ball.fy), until: now + 450, lim: kickLim(sp)};
    }
    if (a.afterT !== undefined && a.t >= a.afterT) { a.rate = a.after; a.afterT = undefined; }   // нырок: поза логики кончилась — доигрывает падение и подъём
    if (a.tc && a.tc.at > SIM.at) a.t += clamp(a.tcHit - (a.tc.at - SIM.at) * a.tcRate - a.t, 0, dt * 2);   // живая симуляция: запись идёт по секунде, что на экране, — касание точно в свой миг при любой частоте кадров
    else a.t += dt * (a.boostTo !== undefined && a.t < a.boostTo ? a.boost : a.rate);
    if (a.loop) a.t %= c.dur;
    if (a.tMax !== undefined) a.t = Math.min(a.t, a.tMax);
    let end = !a.loop && a.t >= (a.tEnd !== undefined ? a.tEnd : c.dur);
    const low = a.lie && sampleH(c, Math.min(a.t, c.dur), _v2).y < c.hipsY * .7;   // лежит / встаёт — запись не обрываем
    if (end && a.lie && low && a.name !== 'standing_up' && MV.clips.standing_up) {   // запись кончилась лёжа (бросок вперёд) — встаёт
      a.name = 'standing_up'; a.t = 0; a.rate = 1.4; a.rm = 0; a.rmOutT = undefined; a.mirror = false; a.pz = 'getup'; c = MV.clips.standing_up; end = false; }
    if (end) { if (a.hold) a.t = c.dur; else a.fadeOut = true; }
    if (a.moveOut && sp > 2.2 && a.t > a.minT && !low) a.fadeOut = true;          // побежал после удара — запись уступает бегу
    a.w = a.fadeOut ? a.w - dt / (gk && a.pz === 'throw' ? .45 : .22) : Math.min(1, a.w + dt / .1);
    if (a.w <= 0) an.act = null;
    else { actS = {name: a.name, t: Math.min(a.t, c.dur), mirror: a.mirror, rm: a.rmOutT !== undefined && a.t > a.rmOutT ? a.rm * (1 - sm((a.t - a.rmOutT) / Math.max(.01, c.dur - a.rmOutT))) : a.rm, loop: a.loop, wy: WARP_ON ? an.pY || 0 : 0}; actW = sm(a.w);
      /* этап 17: «только верх тела на ходу» — плавно и с запасом по скорости. Раньше жест во весь рост и «ноги идут сами» переключались за один
         кадр на 0,9 м/с: таз и ноги перескакивали между позой жеста и шагом (замер: хлопок, приём мяча, «схватился за голову») */
      const upT = a.upper === true ? 1 : a.upper === 'moving' || a.walk ? ((a.upM = a.upM ? sp > .6 : sp > 1) ? 1 : 0) : 0;
      a.upK = a.upK === undefined ? upT : a.upK + clamp(upT - a.upK, -dt / .3, dt / .3);
      lowK = 1 - sm(a.upK); }
  }
  an.legAct = actS ? actW * lowK : 0;        // доля эпизода в ногах: пока она мала, стопы на газоне держит замок (footIK в m3d.js)
  pose(f, L, actS, actW, lowK);
  { const top = f.bones[f.rig.top], h = hipH(f, top); if (h >= .72) an.lowT = 0; else if (!an.lowT) an.lowT = now; an.lowK = h; }      // высота таза: 1 — стоит
  if (LEAN.on && p.t < 2) lean(f, th, sp, actS && !(an.act && an.act.upper === true) ? actW : 0, !!down, dt);   // жест и эпизод ведут корпус сами
}
const hipH = (f, top) => top && _hp0 ? _hp0.y / f.rig.hipsRest.y : 1;
const sm = x => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };
const KICKS_ON = new URLSearchParams(location.search).get('kicks7') !== '0', CHEST_HIT = .4;      // этап 7: ?kicks7=0 — выбор удара и ловли как раньше
const KICK_IN = .1;                         // удар без упора: сколько секунд записи до касания нога проходит за 0,06 с
function startAct(f, pz, pd, gk, sp, now, prevPz, p) {
  const an = f.an, old = an.act, ow = old ? old.w : 0, on = old && old.name, ot = old ? old.t : 0;
  startAct0(f, pz, pd, gk, sp, now, prevPz, p);
  const a = an.act;
  if (a && a !== old && ow > .3 && (a.name !== on || Math.abs(a.t - ot) > .05)) snapPose(f, (a.pz === 'kick' || a.pz === 'pass') && !(an.lowK < .72) ? SNAP_KICK : a.pz === 'getup' || a.pz === 'rise' ? SNAP_UP : SNAP_MS);
}
const saltOf = (pd, p, now) => window.SIM && SIM.on && p && p.salt !== undefined ? p.salt : Math.floor((pd ? pd.t0 : now) / 997);      // живая симуляция: вид записи — от мига матча, у обоих менеджеров одинаков
function startAct0(f, pz, pd, gk, sp, now, prevPz, p) {
  const an = f.an;
  if (pz === 'down' || pz === 'roll' || pz === 'hurt') {
    const first = !prevPz || !/^(down|roll|hurt)$/.test(prevPz);
    const name = pz === 'hurt' ? 'hurt_ground' : first ? seedPick(f, ['fall_forward', 'fall_back'], 3) : 'fallen_idle';
    if (!first && an.act && an.act.keep) return;     // уже лежит — лежит (последний кадр падения)
    an.act = {name, t: 0, rate: 1, w: an.act ? an.act.w : 0, rm: .8, hold: true, keep: true, pz, loop: name === 'hurt_ground' ? false : false};
    return;
  }
  if (pz === 'getup') { const n = an.act && an.act.name === 'fall_back' ? 'get_up_back' : 'standing_up'; an.act = {name: MV.clips[n] ? n : 'standing_up', t: 0, rate: 1.3, w: 1, rm: 0, pz}; return; }
  let spec = ACT[pz];
  if (!spec) return;
  /* живая симуляция (27.12): касание известно заранее (webapp/match/track.js) — замах идёт к нему со своей скоростью, удар приходится на миг,
     когда нога у мяча, и бьют с той ноги, у которой он окажется */
  const LIVE = p && window.SIM && SIM.on && SIM.touch, TC = LIVE && (pz === 'kick' || pz === 'trap') ? SIM.touch(p.t + ':' + p.s, pz === 'kick' ? true : 'any') : null, tch = TC && TC.dt > .03 ? TC : null;
  const RC = LIVE && (pz === 'reach' || pz === 'chestr') ? SIM.reach(p.t + ':' + p.s) : null, rch = RC && RC.dt > .03 ? RC : null;
  if (tch && pz === 'kick' && KICKS_ON) { if (tch.kind === 'pass') spec = ACT.side; else if (gk && tch.h * .0714 > .4) spec = ACT.punt; else if (tch.kind !== 'shot') spec = ACT.drive; }
  else if (rch && pz === 'reach' && KICKS_ON) { const h = .11 + rch.h * .0714; spec = h < .5 ? ACT.scoop : h < 1.2 ? ACT.catch1 : h < 1.65 ? ACT.catch2 : ACT.catch3; }
  else if (pz === 'kick' && pd && (tch ? tch.kind !== 'shot' : pd.until - pd.t0 <= 380) && !gk) spec = ACT.pass;
  let name = gk && spec.gk ? seedPick(f, spec.gk) : seedPick(f, spec.clips, spec.style ? 0 : saltOf(pd, p, now));
  if (!MV.clips[name] && spec.alt) name = seedPick(f, spec.alt, Math.floor(now / 997));
  if (window.__m3feint && pz === 'feint' && MV.clips[window.__m3feint]) name = window.__m3feint;   // отладка раскадровок
  if (window.__m3act && MV.clips[window.__m3act[pz]]) name = window.__m3act[pz];                  // отладка раскадровок: {поза: запись}
  if (spec.run && sp > 2.4) name = spec.run;
  if (pz === 'dive' && pd && !pd.dir && MV.clips.gk_dive_run) name = 'gk_dive_run';           // шаг 6г: прямо на мяч — бросок вперёд
  if (name === 'defend_run_tackle') { /* длинный разбег записи — путь таза ограничен */ }
  /* этап 5, удары: упор перед ударом — запись, чьё касание успевает к удару логики (у rohr_kick_side касание на 0,93 с, при упоре
     0,2–0,3 с даже на ×1,8 мяч улетал за 0,4 с до касания); удар после упора — та же запись, что в упоре, с той же ноги */
  const prevPlant = an.act && an.act.pz === 'plant' && an.act.w > .3 && (pz === 'kick' || pz === 'pass') ? an.act : null;
  if (spec.plant) { const s0 = Math.max(.12, (pd ? pd.until - pd.t0 : 300) / 1000), hitOf = n => MV.clips[n] ? MV.clips[n].hit || MV.clips[n].dur * .45 : 9;
    if (hitOf(name) / s0 > 1.8) name = spec.clips.reduce((a, b) => hitOf(b) < hitOf(a) ? b : a); }
  if (prevPlant) name = prevPlant.name;
  if (spec.loop && an.act && an.act.name === name && an.act.pz === pz && !an.act.hold) { an.act.fadeOut = false; return; }   // та же петля (вратарь с мячом в руках) — не с начала
  const c = MV.clips[name]; if (!c) return;
  const A = {persist: !!spec.persist, name, t: 0, rate: 1, w: an.act && !an.act.fadeOut ? an.act.w : 0, rm: spec.rm || 0, upper: spec.upper, walk: !!spec.walk, loop: !!spec.loop, mirror: false, pz, minT: 0,
    hold: !!spec.hold, keep: !!spec.keep};
  if (spec.keep && an.act && an.act.keep) A.w = an.act.w;
  if (name === 'defend_run_tackle') A.rm = .35;      // долгий путь таза записи (4–8 м) — фигуру ведёт логика
  if (name === 'gk_dive_run') A.rm = .1;             // 08.12: бросок вперёд кончается лёжа, дальше — «встаёт» без пути таза: большой путь возвращался скачком
  const ms = pd ? Math.max(120, pd.until - pd.t0) : 600;
  if (spec.plant) {                                   // упор перед ударом: запись удара — касание придётся на конец упора
    /* этап 17: замах идёт почти со скоростью записи и к концу упора приходит за 0,06 с до касания. Раньше запись шла с начала (до ×1,8) и при
       коротком упоре (0,15 с — так у большинства пасов) не успевала: к удару её время перескакивало на 0,1 с — таз, бедро и голень
       за один кадр на 26°, 42° и 50° (замер: 40 пасов из 55). Теперь при коротком упоре запись начинается не с начала, а ближе к касанию. */
    const hit = c.hit || c.dur * .45, tM = Math.max(0, hit - .06), s = ms / 1000;
    A.rate = clamp(tM / s, .6, 1.3); A.t = Math.max(0, tM - s * A.rate); A.hold = true;
  } else if (spec.hit) {                             // удар: касание — в момент удара логики
    const hit = spec.hitAt !== undefined ? spec.hitAt : c.hit || c.dur * .45;
    const lead = spec.at !== undefined && pd ? clamp((pd.t0 + spec.at * (pd.until - pd.t0) - now) / 1000, .06, 1) : 0;   // сколько до касания по логике
    const RL = pz === 'reach' ? rch : null;
    if (RL) { A.rate = clamp(hit / RL.dt, .8, 1.2); A.t = Math.max(0, hit - RL.dt * A.rate); A.afterT = hit; A.after = 1; }      // руки приходят к мячу в тот миг, когда он прилетает
    else if (tch) { A.rate = clamp(hit / tch.dt, .75, 1.25); A.t = Math.max(0, hit - tch.dt * A.rate); A.afterT = hit; A.after = 1; A.tc = tch; A.tcHit = hit; A.tcRate = A.rate; }
    else if (prevPlant && prevPlant.name === name) {       // удар после упора — с того же места записи; до касания не дольше 0,06 с (как без упора)
      A.t = Math.max(prevPlant.t, hit - KICK_IN); A.w = prevPlant.w; A.mirror = prevPlant.mirror;
      if (A.t < hit - .065) { A.boost = (hit - A.t) / .06; A.boostTo = hit; } }
    /* этап 5: видно, как нога идёт к мячу, касание — так же через 0,06 с. Этап 17: за эти 0,06 с проходит 0,1 с записи, а не 0,15 —
       при ×2,5 таз и бедро бьющего поворачивались быстрее, чем может человек (замер: 14 и 21 рад/с при пределе 9 и 16) */
    else if (lead) { A.t = Math.max(0, hit - lead * (spec.rate || 1));
      /* до касания по логике дольше, чем длится замах записи («с лёта»: 0,32 с против 0,26 с) — замах идёт чуть медленнее, а не кончается раньше,
         чем прилетел мяч; после касания — с обычной скоростью */
      if (!spec.rate && hit < lead) { A.rate = Math.max(.7, hit / lead); if (!spec.after) { A.afterT = hit; A.after = 1; } } }
    else if (spec.style) { A.t = Math.max(0, hit - KICK_IN); A.boost = KICK_IN / .06; A.boostTo = hit; }
    else A.t = Math.max(0, hit - (spec.lead || .06));
    if (spec.rate) A.rate = spec.rate;
    A.moveOut = !spec.persist; A.minT = hit + .1;
    if (spec.out) A.tEnd = Math.min(c.dur, hit + spec.out);
    if (spec.lie) { A.lie = true; A.moveOut = true; }
    if (spec.after) { A.afterT = hit; A.after = spec.after; }
  } else if (spec.fit) A.rate = clamp(c.dur / (ms / 1000), .6, 2);
  if (spec.rate) A.rate = spec.rate;
  if (spec.from) A.t = c.dur * spec.from;                       // шаг 6д: сразу в позе (врач на колене, фотограф)
  if (spec.moveOut) { A.moveOut = true; A.minT = Math.max(A.minT, .35); }
  if (pz === 'chestr' && rch) A.t = Math.max(0, CHEST_HIT - rch.dt * A.rate);      // грудь подставлена к мигу, когда мяч долетел
  if (pz === 'feint' && p && p.fdir !== undefined) {           // финт: в сторону ухода (логика — feint.dir; обводка — от соперника)
    const lxs = p.fdir * Math.cos(f.yaw + f.an.yawAdd), cdx = c.dh[0] || 1; A.mirror = Math.sign(lxs) !== Math.sign(cdx); A.hold = false;
    const mk = c.marks || {}; if (mk.in !== undefined) A.t = mk.in; if (mk.out !== undefined) A.tEnd = Math.min(c.dur, mk.out);   // этап 17: само движение финта (без разбега и выхода записи)
    A.moveOut = true; A.minT = A.t + .3; A.ts = A.t; return void (an.act = A);
  }
  if (spec.plant) { A.tMax = Math.max(0, (c.hit || c.dur * .45) - .06); A.wall = performance.now(); }   // упор: замах и стоит — удар доигрывает поза удара или вылет мяча
  if ((spec.style || spec.foot) && (!gk || tch) && p && typeof ball !== 'undefined') {
    /* этап 5: бьёт той ногой, с чьей стороны мяч (запись — зеркалом; замер: стопа в момент удара в среднем 0,45–0,6 м от мяча),
       и корпус — к цели удара, если мяч уже летит (поза удара и вылет мяча логика ставит в одном кадре) */
    if (!prevPlant) { let th = f.root.rotation.y;
      if (tch && pz !== 'trap') { const m = Math.min(kickLim(sp), YAW_KICK * .7 * tch.dt); th += clamp(wrapA(Math.atan2(Math.cos(tch.dir), Math.sin(tch.dir)) - th), -m, m); }   // к касанию корпус успеет довернуться к цели — нога по тому, где мяч окажется тогда
      const dX = (tch || ball).x - p.x - (tch ? p.ux * tch.dt : 0), dY = (tch || ball).y - p.y - (tch ? p.uy * tch.dt : 0), bx = dX * Math.cos(th) - dY * Math.sin(th);
      const foot = (c.marks && c.marks.foot) || KICK_FOOT[name] || 'R', want = bx > 1.3 ? 'L' : bx < -1.3 ? 'R' : foot; A.mirror = want !== foot; if (tch) tch.foot = want; }
    if (tch && pz === 'trap') { /* принимает лицом к мячу — корпус уже довернул сервер */ } else if (tch) an.kick = {dir: Math.atan2(Math.cos(tch.dir), Math.sin(tch.dir)), until: now + tch.dt * 1000 + 220, lim: kickLim(sp)};
    else if (spec.style && pz !== 'plant' && performance.now() - (ball.t0 || 0) < 150 && Math.hypot(ball.tx - ball.fx, ball.ty - ball.fy) > 20) an.kick = {dir: Math.atan2(ball.tx - ball.fx, ball.ty - ball.fy), until: now + 450, lim: kickLim(sp)};
  }
  /* живая симуляция (28.12): прыжок вратаря начинается за столько, чтобы он вытянулся, когда мяч рядом. Раньше запись шла с начала, и вытягивался
     он через полсекунды после мяча. Когда мяч придёт, говорит запись матча: касание (SIM.reach) или сам прыжок (p.diveIn). */
  const live = pz === 'dive' && p && window.SIM && SIM.on && p.diveIn > 0;
  if (live && spec.side) {
    const real = ['goalkeeper_diving_save', 'goalkeeper_diving_save_2'].filter(n => MV.clips[n]);
    if (real.length) { A.name = seedPick(f, real, saltOf(pd, p, now)); }
    const c2 = MV.clips[A.name], rc = SIM.reach(p.t + ':' + p.s), want = (pd && pd.dir) || 1, tS = c2.hit || c2.dur * .31, dt0 = clamp(rc && rc.dt > .05 && rc.dt < .8 ? rc.dt : p.diveIn, .1, .8);
    A.rm = .1;                                              // вбок его уже ведёт запись матча; путь таза записи уносил тело вперёд, мимо мяча
    A.mirror = Math.sign(want * Math.cos(f.yaw)) !== Math.sign(c2.dh[0] || 1);
    A.rate = clamp(tS / dt0, .8, 1.3); A.t = Math.max(0, tS - dt0 * A.rate);
    A.afterT = tS + .1; A.after = clamp((c2.dur - A.afterT) / 1.2, 1, 1.8); A.lie = !!spec.lie; A.moveOut = true; A.minT = tS + .3;
    if (spec.rmOut) A.rmOutT = c2.dur * spec.rmOut;
  } else if (spec.side && pd) {                              // прыжок вратаря: в сторону удара (dir — по x поля), запись — зеркалом при надобности
    const want = pd.dir || 1, lxs = want * Math.cos(f.yaw), cdx = c.dh[0];
    A.mirror = Math.sign(lxs) !== Math.sign(cdx || 1);
    A.rate = clamp(c.dur / Math.max(.6, ms / 1000) * .75, .8, 1.6);
    if (spec.persist) { A.afterT = Math.min(c.dur, A.rate * ms / 1000); A.after = clamp((c.dur - A.afterT) / 1.1, 1, 1.8); A.lie = !!spec.lie; A.moveOut = true; A.minT = A.afterT;
      if (spec.rmOut && name !== 'gk_dive_run') A.rmOutT = c.dur * spec.rmOut; }
    else A.hold = true;
  }
  if (spec.flip) A.mirror = ((f.seed >>> 2) + saltOf(pd, p, now)) % 2 === 1;
  A.ts = A.t; an.act = A;
}

/* ---------------- судья: та же смесь передвижения; жесты — запись ---------------- */
export function animateRef(C, f, now, dt) {
  const K = C.K, ux = (ref.ux || 0) * K, uz = (ref.uy || 0) * K, sp = Math.hypot(ux, uz), th = f.yaw;
  const lx = ux * Math.cos(th) - uz * Math.sin(th), lz = ux * Math.sin(th) + uz * Math.cos(th);
  const search = ref.gagSearch && performance.now() < ref.gagSearch;   // 21.11: «прикол» — судья ищет карточку (m3d.js)
  const card = !search && ref.card && now < ref.card.until, vp = ref.varPose && now < ref.varPose.until ? ref.varPose.k : null;
  const sig = !card && !vp && ref.sig && now < ref.sig.until;
  const pz = search ? 'hips' : card ? (ref.card.c === 'red' ? 'cardr' : 'cardy') : vp ? 'watch' : sig ? 'point' : null;
  F_REF.v = sp; F_REF.pz = pz;
  animate(C, f, {t: 2, s: 0, n: 0, vx: ux / 60 / K, vy: uz / 60 / K, gk: false}, F_REF, now, dt);
}
const F_REF = {down: false, active: false, v: 0, pz: null};
/* Видимые детали, которых нет отдельной позой в логике (показ, исход не трогают):
   финт — когда логика ставит hp.feint (обманное движение у защитника) или владелец мяча идёт на соперника в 1,2–2,6 м по ходу
   и сохраняет мяч; разворот с мячом (soccer_spin) — резкий поворот курса владельца > 120° за 0,4 с; приём — мяч пришёл к
   игроку (holder сменился на него): низом — receive_soccerball, выше колена — chest_receive. Выбор записи — по зерну фигуры и
   времени момента (у двух менеджеров движение в 2D тоже своё, общего зерна у сцены нет — это деталь клиента). */
/* этап 17 (23.12): запись финта — только когда владелец мяча стоит или идёт шагом (FEINT_V). Замер: 4 финта в минуту, почти все на бегу
   2–6 м/с — запись «на месте» (0,2–1 м пути за 1–2 с) играла на бегущем игроке, и он ехал по газону, стоя к ходу боком или спиной; на бегу
   финт показывают сам мяч и смена хода. «Волчок» (оборот на 360°) играл 2,4 раза в минуту — теперь только на настоящем развороте и редко. */
const F_EV = {f: null};
function visualEvents(f, p, an, isHolder, sp, lx, lz, now, K, gk) {
  const busy = an.act && !an.act.fadeOut && an.act.w > .2;
  const hk = isHolder ? 1 : 0, was = an.hold || 0; an.hold = hk;
  if (!(window.SIM && SIM.on) && isHolder && !was && !gk && !busy && (an.lastRecv || 0) + 1500 < now && typeof ball !== 'undefined') {
    an.lastRecv = now; startAct(f, (ball.h || 0) > 9 ? 'chestr' : 'receive', null, gk, sp, now, null, p); return;
  }
  if (!isHolder) { an.turnRef = null; return; }
  if (p.feint && p.feint.until > now && an.feintTok !== p.feint) {             // финт логики (feint.dir: −1/1 по x поля)
    if (window.SIM && SIM.on && sp >= FEINT_V) return;          // в записи он как раз притормаживает — финт начнётся, когда замедлится
    an.feintTok = p.feint; if (sp < FEINT_V) { p.fdir = p.feint.dir || 1; startAct(f, 'feint', null, gk, sp, now, null, p); } return;
  }
  if (busy || sp < 1.2 || (an.lastFeint || 0) + 1800 > now) return;
  // разворот с мячом
  const yaw = f.yaw; if (!an.turnRef || now - an.turnRef.t > 400) an.turnRef = {t: now, y: yaw};
  const dy = Math.abs(Math.atan2(Math.sin(yaw - an.turnRef.y), Math.cos(yaw - an.turnRef.y)));
  if (dy > 2.1) { an.lastFeint = now; an.turnRef = null;
    if (sp > 1.8 && Math.abs(now - (an.lastSpin || -1e9)) > SPIN_GAP) { an.lastSpin = now; startAct(f, 'spin', null, gk, sp, now, null, p); } return; }
  if (sp >= FEINT_V) return;
  if (window.SIM && SIM.on) return;                             // живая симуляция: финт — только настоящий, из записи
  // обводка: соперник впереди по ходу
  if (typeof players === 'undefined') return;
  const fx = Math.sin(yaw), fz = Math.cos(yaw);
  for (const q of Object.values(players)) {
    if (q.t === p.t) continue;
    const dx = (q.x - p.x) * K, dz = (q.y - p.y) * K, d = Math.hypot(dx, dz); if (d < 1.2 || d > 2.6) continue;
    const ahead = (dx * fx + dz * fz) / d; if (ahead < .7) continue;
    an.lastFeint = now; p.fdir = (dx * Math.cos(yaw) - dz * Math.sin(yaw)) > 0 ? -1 : 1;     // уходит в сторону от соперника
    startAct(f, 'feint', null, gk, sp, now, null, p); return;
  }
}
/* взгляд: голова и шея поворачиваются к мячу (до ~60°), когда фигура не в эпизоде — после позы, по миру.
   23.12: голова поворачивается не быстрее LOOK.v (раньше — мгновенно: мяч за спиной переходил с одного плеча на другое, и голова перескакивала на 120°);
   мяч сбоку-сзади — голова до упора в его сторону; совсем за спиной (дальше LOOK.back) — смотрит вперёд и раз в 2–4 с оглядывается через то же плечо.
   Вызывать только на свежую позу (m3d.js, f.posed): поворот накладывается поверх неё. */
const LOOK = {max: 1.05, back: 2.0, seam: 2.6, v: 4.5};
const _qY = {q: null}, _wq = {a: null, b: null};
export function lookAt(C, f, tx, tz, w, now) {
  if (!f.bones.Head || !f.bones.Neck) return;
  const T3 = C.THREE; if (!_qY.q) { _qY.q = new T3.Quaternion(); _wq.a = new T3.Quaternion(); _wq.b = new T3.Quaternion(); }
  const an = f.an || (f.an = {}), by = f.root.rotation.y, a = Math.atan2(tx - f.root.position.x, tz - f.root.position.z);
  const off = Math.atan2(Math.sin(a - by - (f.upYaw || 0)), Math.cos(a - by - (f.upYaw || 0))), ab = Math.abs(off);
  if (ab < LOOK.seam || !an.lookSide) an.lookSide = off < 0 ? -1 : 1;                  // у самого затылка сторона не меняется
  let tgt = ab <= LOOK.max ? off : an.lookSide * LOOK.max;
  an.lookBk = ab > (an.lookBk ? LOOK.back - .3 : LOOK.back);                           // с запасом: у границы голова не кивает туда-сюда
  if (an.lookBk) { const per = 2300 + (f.seed >>> 4) % 1500; if ((now + (f.seed >>> 6) % 3000) % per > 750) tgt = 0; }
  tgt *= w;
  const gap = now - (an.lookT === undefined ? -1e9 : an.lookT); an.lookT = now;
  an.lookR = gap > 400 || gap < 0 || an.lookR === undefined ? tgt : an.lookR + clamp(tgt - an.lookR, -LOOK.v * gap / 1000, LOOK.v * gap / 1000);
  const rel = an.lookR;
  if (Math.abs(rel) < .02) return;
  f.root.updateMatrixWorld(true);
  for (const [b, k] of [[f.bones.Neck, .4], [f.bones.Head, .6]]) {
    _qY.q.setFromAxisAngle(V_UP || (V_UP = new T3.Vector3(0, 1, 0)), rel * k);
    b.getWorldQuaternion(_wq.a); _wq.a.premultiply(_qY.q);
    b.parent.getWorldQuaternion(_wq.b); b.quaternion.copy(_wq.b.invert().multiply(_wq.a)); b.updateMatrixWorld(true);
  }
}
let V_UP = null;

export function posePreset(C, inst, name, frac) {           // неподвижная поза (атлас болельщиков): доля записи 0…1
  const c = MV.clips[name]; if (!c) return;
  pose({rig: inst.rig, bones: inst.bones}, [], {name, t: c.dur * frac, rm: 0}, 1, false);
}
/* касание мяча в записях ударов: пик скорости носка (или головы) — один раз на первой модели.
   Этап 5: у ударов ногой пик скорости — не касание: у kick_soccerball_2 это возврат ноги после удара (на 0,28 с позже касания —
   игра начинала запись уже после удара, замаха и удара не было видно), у kick_soccerball и strike_foward_jog — проводка (носок
   уже на 0,3–0,5 м над газоном). Касание по траектории носка (низко, на 0,2–0,5 м впереди, нога идёт вперёд) — таблица ниже. */
const CONTACT = {kick_soccerball: .15, kick_soccerball_2: .15, soccer_pass: .46, strike_foward_jog: .41, chip_jog: .5};
export function findHits(C, f) {
  ensureTmp();
  const THREE = C.THREE, B = f.bones, list = ['kick_soccerball', 'kick_soccerball_2', 'strike_foward_jog', 'soccer_pass', 'chip_jog', 'kick_bicycle',
    'scissor_kick', 'kneeing_soccerball', 'soccer_header', 'header_soccerball', 'jump_header', 'slide', 'soccer_tackle', 'soccer_tackle_2', 'soccer_tackle_3', 'soccer_trip'];
  const P = new THREE.Vector3(), Pp = new THREE.Vector3(), out = {};
  for (const n of list) {
    const c = MV.clips[n]; if (!c) continue;
    if (CONTACT[n] !== undefined) { c.hit = CONTACT[n]; out[n] = c.hit; continue; }
    const head = /header/.test(n), bone = head ? B.Head : B.RightToeBase || B.RightFoot, alt = B.LeftToeBase || B.LeftFoot;
    let best = 0, bv = -1, prev = null, prevA = null;
    for (let fr = 0; fr < c.n; fr++) {
      pose(f, [], {name: n, t: fr / c.fps, rm: 0}, 1, false);
      f.root.updateMatrixWorld(true);
      bone.getWorldPosition(P); const A = alt.getWorldPosition(new THREE.Vector3());
      if (prev) { const v = Math.max(P.distanceTo(prev), head ? 0 : A.distanceTo(prevA)); if (v > bv) { bv = v; best = fr; } }
      prev = P.clone(); prevA = A;
    }
    c.hit = best / c.fps; out[n] = +c.hit.toFixed(2);
  }
  return out;
}
