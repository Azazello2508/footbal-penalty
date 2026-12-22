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

export async function loadMoves(C, jsonUrl, binUrl) {
  T = C.THREE;
  const [d, buf] = C.fetchBuf ? await Promise.all([C.fetchBuf(jsonUrl, true), C.fetchBuf(binUrl, false)])   // шаг 6к: файлы запрошены заранее
    : await Promise.all([window.fetch(jsonUrl).then(r => { if (!r.ok) throw new Error('движения: HTTP ' + r.status); return r.json(); }),
    window.fetch(binUrl).then(r => { if (!r.ok) throw new Error('движения: HTTP ' + r.status); return r.arrayBuffer(); })]);
  C.STAT.movesBytes = buf.byteLength;
  const q16 = new Int16Array(buf, 0, d.q_bytes / 2), hf = new Float32Array(buf, d.q_bytes);
  d.nb = d.bones.length; d.idx = {};
  d.bones.forEach((b, i) => { d.idx[MXN[b]] = i; });
  d.dirV = d.dir.map(v => new T.Vector3(...v).normalize());
  for (const k in d.clips) {
    const c = d.clips[k];
    c.name = k; c.q = q16.subarray(c.q_off, c.q_off + c.n * d.nb * 4); c.h = hf.subarray(c.h_off, c.h_off + c.n * 3);
    c.dur = (c.n - 1) / c.fps;
    c.dh = [c.h[(c.n - 1) * 3] - c.h[0], c.h[(c.n - 1) * 3 + 2] - c.h[2]];
    const mk = c.marks || {}; if (mk.contact ?? mk.release ?? mk.catch ?? mk.jump) c.hit = mk.contact ?? mk.release ?? mk.catch ?? mk.jump;   // метки набора Rohr
  }
  MV = d; C.MV = d;
  // кандидаты передвижения: скорость записи (м/с у манекена), направление (в осях корпуса: +z — вперёд, +x — влево)
  const L = [];
  const add = (name, mirror, gkOnly) => { const c = d.clips[name]; if (!c) return;
    const vx = c.v[0] * (mirror ? -1 : 1), vz = c.v[1]; L.push({name, mirror, gkOnly, vx, vz, sp: Math.hypot(vx, vz), a: Math.atan2(vx, vz)}); };
  for (const n of ['walk', 'jog_forward', 'run_slow', 'run_medium', 'run_fast', 'run_sprint', 'walk_back', 'jog_backward', 'run_back',
    'jog_strafe_left', 'jog_strafe_right', 'run_strafe_left', 'run_strafe_right', 'jog_forward_diagonal', 'jog_forward_diagonal_2',
    'jog_backward_diagonal', 'jog_backward_diagonal_2']) add(n, false);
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
   upper — только верх тела (ноги — передвижение), hit — касание мяча совпадает с началом позы логики (удары) */
const ACT = {
  kick: {clips: ['kick_soccerball', 'kick_soccerball_2', 'rohr_kick_power'], run: 'strike_foward_jog', hit: true, rm: .5, style: true},
  pass: {clips: ['soccer_pass', 'rohr_kick_side'], run: 'strike_foward_jog', hit: true, rm: .5, style: true},
  plant: {clips: ['soccer_pass', 'rohr_kick_side'], plant: true, style: true},
  /* 08.12, «не летают»: путь таза записи у подката был .8 — тело уезжало на 3–5 м от места игрока и за 0,2 с возвращалось рывком;
     теперь .15 (до метра). Запись, что кончается лёжа (defend_run_tackle), убрана — после неё вставали рывком. Отбор «в ноги» (poke) —
     выпад ногой стоя, а не падение на газон. «Схватился за голову» (headh) — жест, а не прыжок головой. Удар головой — без ускорения
     в 1,7 раза (прыжок был «пружиной»). */
  slide: {clips: ['slide', 'soccer_tackle', 'soccer_tackle_2'], rm: .15, hit: true, lead: .45, rate: 1.25, persist: true},
  /* 08.12, проверка глазами (покадрово): soccer_pass в роли отбора — мах ногой на уровне пояса рядом с соперником; вместо него короткий
     тычок (kneeing_soccerball). «Схватился за голову»: в sad_cover_face руки у лица только с 1,4 по 4,2 с записи, а жест логики длится
     2–4 с — половину времени фигура просто стояла; запись идёт с 1,1 с (from). В sad_frustration жеста почти нет (0,5 с) — убрана. */
  poke: {clips: ['rohr_kick_side', 'kneeing_soccerball'], hit: true, lead: .2, rate: 1.2},
  head: {clips: ['soccer_header', 'header_soccerball'], hit: true, lead: .32, rate: 1.2, persist: true},
  headh: {clips: ['sad_cover_face'], upper: 'moving', loop: true, from: .15}, fish: {clips: ['jump_header'], hit: true, rm: 1, lead: .55, rate: 1.8, persist: true},
  bike: {clips: ['kick_bicycle', 'scissor_kick'], hit: true, rm: .7}, volley: {clips: ['scissor_kick'], hit: true, rm: .7},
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
  dance: {clips: ['celebrate_silly_dance'], loop: true}, flex: {clips: ['celebrate_flex'], loop: true}, heart: {clips: ['celebrate_idle'], loop: true},
  shh: {clips: ['celebrate_two_fists'], loop: true}, ear: {clips: ['celebrate_rally_crowd'], loop: true}, tv: {clips: ['celebrate_victory'], loop: true},
  hug: {clips: ['celebrate_idle'], loop: true},
  clap: {clips: ['clap_standing'], upper: 'moving', loop: true}, argue: {clips: ['argue', 'angry_gesture'], loop: true},
  shout: {clips: ['angry_gesture'], upper: 'moving'}, point: {clips: ['ref_point'], upper: 'moving'}, call: {clips: ['wave'], upper: 'moving'},
  arms: {clips: ['sad_disappointed'], loop: true}, hips: {clips: ['nervous'], loop: true}, crouch: {clips: ['sad_defeat'], loop: true},
  push: {clips: ['foul_push'], rm: .3}, punch: {clips: ['foul_push'], rm: .3}, grab: {clips: ['foul_push'], rm: .3},
  rise: {clips: ['standing_up']}, card: {clips: ['ref_point'], upper: 'moving'}, cardy: {clips: ['rohr_card_yellow'], persist: true}, cardr: {clips: ['rohr_card_red'], persist: true}, adv: {clips: ['ref_point'], upper: 'moving'},
  watch: {clips: ['idle_look'], loop: true},
  kslide: {clips: ['pray_knees'], hold: true, from: .5, rate: .15},   // 02.12: «прикол» — тренер едет на коленях (m3d.js): стоит на коленях прямо, запись почти не идёт (к концу записи он кланяется до земли)
  cthrow: {clips: ['goalkeeper_overhand_throw'], persist: true},   // 21.11: «прикол» — тренер швыряет бутылку (m3d.js)
  feint: {clips: ['rohr_feint_stepover', 'rohr_feint_dragback', 'rohr_feint_pullback', 'rohr_feint_stop', 'rohr_feint_cut', 'rohr_feint_side'], alt: ['feint_dodge_right', 'feint_dodging_a'], rm: .6, side: true, rate: 1.15, persist: true}, spin: {clips: ['soccer_spin'], rm: .5},
  receive: {clips: ['receive_soccerball'], rate: 1.5, moveOut: true, upper: 'moving'}, chestr: {clips: ['chest_receive'], rate: 1.3, moveOut: true},
  bsit: {clips: ['bench_sit'], hold: true, keep: true}, bcele: {clips: ['bench_celebrate_sitting', 'bench_clap'], loop: true, keep: true},
  bsad: {clips: ['bench_disbelief'], hold: true, keep: true}, butt: {clips: ['sad_frustration']}, hold: {clips: ['sad_idle'], loop: true},
};
export const ACT_TABLE = ACT;
const KICK_FOOT = {kick_soccerball: 'L'};      // этап 5: какой ногой бьёт запись (без метки foot — правой; проверено позой в момент касания)

export function newAnim() { return {loco: [], act: null, prev: null, lastPz: null, down: null, ph: 0, yawAdd: 0}; }
export const yawOf = a => Math.atan2(Math.cos(a), Math.sin(a));
const hipK = (rig, c) => rig.hipsRest.y / c.hipsY;

/* ---------------- передвижение ---------------- */
/* этап 5 (02.12, жалоба «непонятно что делают ногами»): замер — запись бега менялась ~180 раз в минуту на фигуру, 73 % смен — меньше
   чем через 0,3 с после прошлой (шаг ↔ трусца ↔ бег на каждом колебании скорости); почти всё время ноги — в смешивании двух записей,
   опорная стопа едет. Теперь: выбор — по сглаженной скорости (≈0,12 с), запас «своей» записи больше (.18 → .4), и выбранная запись
   держится не меньше 0,45 с, пока скорость и направление в её пределах (скорость проигрывания всё равно идёт по настоящей скорости). */
const LOCO_HOLD = 450, LOCO_KEEP = .4;
function pickLoco(f, lx, lz, sp, gk, holder, now) {
  let best = null, bs = 1e9; const an = f.an, cur = an.loco.length ? an.loco[an.loco.length - 1] : null;
  const a = Math.atan2(lx, lz);
  for (const L of MV.loco) {
    if (L.gkOnly && !gk) continue;
    const k = hipK(f.rig, MV.clips[L.name]), ls = L.sp * k;
    let d = Math.abs(Math.atan2(Math.sin(a - L.a), Math.cos(a - L.a)));
    let s = d * 2.2 + Math.abs(Math.log(sp / ls)) * 1.1;
    if (sp / ls < .55 || sp / ls > 1.7) s += .8;
    if (L.gkOnly && sp < 3) s -= .3;
    if (cur && cur.name === L.name && cur.mirror === L.mirror) { s -= LOCO_KEEP;            // гистерезис: не дёргаться между соседними
      if (now - (an.locoT || 0) < LOCO_HOLD && d < .45 && sp / ls > .5 && sp / ls < 1.9) return L; }           // только что выбрана и ещё подходит — держим
    if (s < bs) { bs = s; best = L; }
  }
  const dr = holder && sp > 1.6 && sp < 4.2 && Math.abs(a) < .5 && MV.clips.dribble;
  if (dr) best = {name: 'dribble', mirror: false, sp: MV.clips.dribble.v[1]};
  else if (cur && cur.name === 'dribble' && holder && sp > 1.3 && sp < 4.6 && Math.abs(a) < .7) best = cur;
  if (!best || !cur || best.name !== cur.name || best.mirror !== cur.mirror) an.locoT = now;
  return best;
}
function setLoco(f, name, mirror, rate) {
  const an = f.an, L = an.loco, top = L[L.length - 1];
  if (top && top.name === name && top.mirror === mirror) { top.target = 1; top.rate = rate; return; }
  const c = MV.clips[name];
  let t = 0;
  if (top && top.loop && c.loop) {                 // стык фаз: та же доля шага по левому бедру (зеркало — полцикла)
    const pc = MV.clips[top.name], phase = ((top.t / pc.dur - pc.ph + (top.mirror ? .5 : 0)) % 1 + 1) % 1;
    t = (((phase + c.ph - (mirror ? .5 : 0)) % 1 + 1) % 1) * c.dur;
  } else if (c.loop) t = ((f.seed % 1000) / 1000) * c.dur;
  for (const l of L) l.target = 0;
  const gait = MV.gait.has(name);                  // этап 5: циклы шага идут по общей фазе (см. animate)
  if (gait && !L.some(l => l.gait)) f.an.gph = (((t / c.dur - c.ph + (mirror ? .5 : 0)) % 1) + 1) % 1;
  L.push({name, mirror, t, w: top ? 0 : 1, target: 1, rate, loop: c.loop, gait, stride: gait ? Math.hypot(c.v[0], c.v[1]) * hipK(f.rig, c) * c.dur : 0});
  if (L.length > 4) L.shift();
}

/* ---------------- поза фигуры: смесь записей → кости ---------------- */
const W_ = {}, _q1 = {}, _t = {};
const HIP_OFF = .7, HIP_V = 3;   // тело от места игрока: не дальше (м) и не быстрее (м/с)
let _ql, _qm, _qw, _tmp, _v1, _v2, _v3, _qi;
function ensureTmp() { if (_ql) return; _ql = _qa(); _qm = _qa(); _qw = _qa(); _tmp = _qa(); _qi = _qa(); _v1 = new T.Vector3(); _v2 = new T.Vector3(); _v3 = new T.Vector3(); }
function pose(f, samples, actS, actW, upperOnly) {
  ensureTmp();
  const rig = f.rig, Q0 = rigQ0(rig), B = f.bones;
  let wsum = 0; for (const s of samples) wsum += s.w;
  for (const k of rig.order) {
    const b = B[k]; if (!b) continue;
    const i = MV.idx[k], p = rig.parent[k], pw = p ? W_[p] : rig.topQ, w = W_[k] || (W_[k] = _qa());
    if (i !== undefined && (samples.length || actS)) {
      let acc = 0; const q = _q1[k] || (_q1[k] = _qa());
      for (const s of samples) {
        const c = MV.clips[s.name], src = s.mirror ? MV.idx[mirrorMX(k)] : i;
        sampleQ(c, s.t, src, s.mirror, _qm, _tmp);
        if (!acc) q.copy(_qm); else q.slerp(_qm, s.w / (acc + s.w));
        acc += s.w;
      }
      if (actS && (!upperOnly || UPPER.has(k))) {
        const c = MV.clips[actS.name], src = actS.mirror ? MV.idx[mirrorMX(k)] : i;
        sampleQ(c, actS.t, src, actS.mirror, _qm, _tmp);
        if (!acc) q.copy(_qm); else q.slerp(_qm, actW);
      }
      w.copy(q).multiply(Q0[k]).multiply(rig.bindQ[k]);
      _ql.copy(pw).invert().multiply(w);
    } else { _ql.copy(rig.bindLocal[k]); w.copy(pw).multiply(_ql); }
    b.quaternion.copy(_ql);
  }
  // таз: высота и покачивание из записей; путь вперёд у циклов убран (фигуру ведёт логика), у эпизодов — доля rm
  const hp = _v1.copy(rig.hipsRest); let acc = 0;
  const hipOf = (s, out) => {
    const c = MV.clips[s.name], k = hipK(rig, c), h = sampleH(c, s.t, _v2);
    let dx = h.x - c.h[0], dz = h.z - c.h[2];
    if (s.loop) { const u = (s.t % c.dur) / c.dur; dx -= c.dh[0] * u; dz -= c.dh[1] * u; }
    else { const rm = s.rm || 0; dx *= rm; dz *= rm; }
    if (s.mirror) dx = -dx;
    return out.set(rig.hipsRest.x + dx * k, h.y * k, rig.hipsRest.z + dz * k);
  };
  for (const s of samples) { hipOf(s, _v3); if (!acc) hp.copy(_v3); else hp.lerp(_v3, s.w / (acc + s.w)); acc += s.w; }
  if (actS && !upperOnly) { hipOf(actS, _v3); if (!acc) hp.copy(_v3); else hp.lerp(_v3, actW); }
  /* 22.12, слово владельца «игрок улетает куда-то»: замер в браузере (каждый показанный кадр) — в стойке защитника (rohr_defend) и в финте
     «разворот» таз уезжал от места игрока на 1,3–1,8 м, а в конце удара возвращался за один кадр (до 1,7 м). Один предел на все записи:
     тело не дальше HIP_OFF от места игрока и смещается не быстрее HIP_V — без скачков, какой бы ни была запись. */
  { const ox = hp.x - rig.hipsRest.x, oz = hp.z - rig.hipsRest.z, m = Math.hypot(ox, oz), c = m > HIP_OFF ? HIP_OFF / m : 1, tx = ox * c, tz = oz * c;
    const nowT = performance.now(), gap = (nowT - (f.hoT || 0)) / 1000; f.hoT = nowT;
    if (f.hoX === undefined || !(gap < .3)) { f.hoX = tx; f.hoZ = tz; }
    else { const ex = tx - f.hoX, ez = tz - f.hoZ, e = Math.hypot(ex, ez), lim = HIP_V * gap; if (e > lim) { f.hoX += ex / e * lim; f.hoZ += ez / e * lim; } else { f.hoX = tx; f.hoZ = tz; } }
    hp.x = rig.hipsRest.x + f.hoX; hp.z = rig.hipsRest.z + f.hoZ; }
  const top = B[rig.top]; if (top) top.position.copy(_v2.copy(hp).sub(rig.topPos).applyQuaternion(_qi.copy(rig.topQ).invert()).divideScalar(rig.topScale));
}

/* ---------------- одна фигура за кадр ---------------- */
/* 22.12, слово владельца «не должно быть бега спиной и кручения»: замер в браузере — к цели паса фигура доворачивалась до 20 рад/с (1100°/с),
   лицом к владельцу мяча пятились до 4 м/с. Теперь: к цели удара — не быстрее YAW_KICK, лицом к мячу держатся только шагом (GUARD_V),
   быстрее BACK_RUN спиной вперёд не бегут — разворачиваются по ходу. */
const GUARD_V = 2.3, BACK_RUN = 2.3, YAW_KICK = 8;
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
  if (hp && p.t < 2 && hp.t !== p.t && !p.gk && sp < GUARD_V && Math.hypot(hp.x - p.x, hp.y - p.y) * K < 6 && !(an.act && !an.act.fadeOut)) {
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
  if (an.kick && now < an.kick.until && an.act && !an.act.fadeOut) { yawWant = wrap(an.kick.dir - yS); yRate = 12; yMax = YAW_KICK; }
  else if (an.turnBack) { yawWant = wrap(mvA - yS); yMax = 6; }
  an.yawAdd = wrap(an.yawAdd + clamp(wrap(yawWant - an.yawAdd) * Math.min(1, dt * yRate), -yMax * dt, yMax * dt));
  const th = f.ry !== undefined ? f.ry : yS + an.yawAdd, lx = vx * Math.cos(th) - vz * Math.sin(th), lz = vx * Math.sin(th) + vz * Math.cos(th);
  F_EV.f = f; visualEvents(f, p, an, isHolder, sp, lx, lz, now, K, gk);
  // эпизод: новая поза логики → своя запись
  let pz = F3.pz, down = F3.down;
  if (down) pz = down === 'roll' ? 'roll' : p.lie || p.hurt ? 'hurt' : 'down';
  const pd = p.pose && now < p.pose.until ? p.pose : null;
  const token = pz ? pz + '|' + (pd ? pd.t0 : '') : null;
  const diving = an.act && an.act.lie && !an.act.fadeOut && pz === 'carry';   // поймал в прыжке: сначала приземлится и встанет, потом — мяч у груди
  if (token !== an.lastPz && !diving) {
    const prevPz = an.lastPz && an.lastPz.split('|')[0];
    an.lastPz = token;
    if (pz) startAct(f, pz, pd, gk, sp, now, prevPz, p);
    else if (an.act && !an.act.keep && !an.act.persist) an.act.fadeOut = true;   // удар/подкат/голова/финт доигрываются до конца записи
    if (!pz && prevPz && /^(down|hurt|roll)$/.test(prevPz)) startAct(f, 'getup', null, gk, sp, now, prevPz, p);
  }
  // передвижение
  // этап 5: выбор записи — по сглаженной скорости, «стоит / идёт» — с запасом (иначе на 0,3 м/с стойка ↔ шаг мигают)
  const ks = an.svx === undefined ? 1 : 1 - Math.exp(-dt / .12);
  an.svx = an.svx === undefined ? lx : an.svx + (lx - an.svx) * ks; an.svz = an.svz === undefined ? lz : an.svz + (lz - an.svz) * ks;
  const ssp = Math.hypot(an.svx, an.svz);
  an.moving = an.moving ? ssp > .24 || sp > .45 : sp > .45 && ssp > .32;
  if (an.moving) {
    const L = pickLoco(f, an.svx, an.svz, Math.max(.3, ssp), gk, isHolder, now);
    const c = MV.clips[L.name], k = hipK(f.rig, c);
    const rr = sp / (Math.hypot(c.v[0], c.v[1]) * k);
    setLoco(f, L.name, L.mirror, clamp(rr, RATE_LO, RATE_HI));   // шаг 6г: шире — шаг точнее в такт скорости
    if (C.STATQ && p.t < 2 && !f.bench && !f.staff) {           // шаг 6з (?stat=1): скорости фигур и упор скорости проигрывания
      const R = C.STAT.run || (C.STAT.run = {n: 0, t: 0, max: 0, hist: new Array(20).fill(0), hiT: 0, loT: 0, clip: {}});
      R.n++; R.t += dt; R.max = Math.max(R.max, sp); R.hist[Math.min(19, Math.floor(sp / .5))] += dt;
      if (rr > RATE_HI) R.hiT += dt; else if (rr < RATE_LO) R.loT += dt; R.clip[L.name] = (R.clip[L.name] || 0) + dt;
    }
  } else {
    const ball3 = typeof ball !== 'undefined' ? Math.hypot(ball.x - p.x, ball.y - p.y) * K : 99;
    const near = hp && p.t < 2 && hp.t !== p.t && Math.hypot(hp.x - p.x, hp.y - p.y) * K < 6;
    let idle = gk ? 'goalkeeper_idle' : isHolder && MV.clips.rohr_dribble_3 ? (f.seed % 2 ? 'rohr_dribble_3' : 'rohr_dribble_1')      // стоит с мячом — набивает/держит мяч
      : near && MV.clips.rohr_defend_1 ? (f.seed % 2 ? 'rohr_defend_1' : 'rohr_defend_2')                                           // опекает владельца — стойка защитника
      : ball3 < 9 && S.phase === 'play' && !stopped ? 'offensive_idle' : 'idle_breathing';
    const it = an.loco[an.loco.length - 1];                      // этап 5: стойку не меняем чаще раза в 1,5 с (мяч у границы 9 м — мигала)
    if (it && !it.gait && it.name !== idle && !gk && now - (an.idleT || 0) < 1500 && MV.clips[it.name].loop) idle = it.name;
    if (!it || it.name !== idle) an.idleT = now;
    setLoco(f, idle, false, 1);
    if (C.STATQ && p.t < 2 && !f.bench && !f.staff && C.STAT.run) { C.STAT.run.idleT = (C.STAT.run.idleT || 0) + dt; }
  }
  /* этап 5: циклы шага (бег, шаг, приставной, спиной) — на общей фазе по левому бедру. Раньше у каждой записи было своё время:
     при смене записи две смешиваемые записи быстро расходились по фазе — ноги в смеси «двоились», опорная стопа ехала.
     Теперь частота шага одна на всех: скорость / средняя по весам длина цикла (у каждой записи стопа идёт в такт скорости) */
  const L = an.loco, fade = 1 - Math.exp(-dt / .16);
  let gw = 0, gs = 0, gt = null;
  for (const l of L) { l.w += (l.target - l.w) * fade; if (l.gait) { gw += l.w; gs += l.w * l.stride; if (!gt || l.w > gt.w) gt = l; } }
  if (gt && gs > 0) { const dg = MV.clips[gt.name].dur, fq = clamp(sp / (gs / gw) * dg, RATE_LO, RATE_HI) / dg; an.gph = ((an.gph || 0) + dt * fq) % 1; }
  for (const l of L) { const c = MV.clips[l.name];
    if (l.gait) { l.t = (((an.gph + c.ph - (l.mirror ? .5 : 0)) % 1) + 1) % 1 * c.dur; continue; }
    l.t += dt * (l.rate || 1); if (l.loop) l.t %= c.dur; else l.t = Math.min(l.t, c.dur); }
  for (let i = L.length - 1; i >= 0; i--) if (L[i].target === 0 && L[i].w < .02) L.splice(i, 1);
  // запись эпизода
  let actS = null, actW = 0, upper = false;
  const a = an.act;
  if (a) {
    let c = MV.clips[a.name];
    if (a.tMax !== undefined && typeof ball !== 'undefined' && ball.t0 > a.wall) {   // упор, а мяч уже ушёл без позы удара — доиграть удар
      a.tMax = undefined; a.persist = true; a.hold = false; a.fadeOut = false; a.moveOut = true; a.minT = (c.hit || c.dur * .45) + .1; a.rate = 1;
      if (Math.hypot(ball.tx - ball.fx, ball.ty - ball.fy) > 20) an.kick = {dir: Math.atan2(ball.tx - ball.fx, ball.ty - ball.fy), until: now + 450};
    }
    if (a.afterT !== undefined && a.t >= a.afterT) { a.rate = a.after; a.afterT = undefined; }   // нырок: поза логики кончилась — доигрывает падение и подъём
    a.t += dt * (a.boostTo !== undefined && a.t < a.boostTo ? a.boost : a.rate);
    if (a.loop) a.t %= c.dur;
    if (a.tMax !== undefined) a.t = Math.min(a.t, a.tMax);
    let end = !a.loop && a.t >= c.dur;
    const low = a.lie && sampleH(c, Math.min(a.t, c.dur), _v2).y < c.hipsY * .7;   // лежит / встаёт — запись не обрываем
    if (end && a.lie && low && a.name !== 'standing_up' && MV.clips.standing_up) {   // запись кончилась лёжа (бросок вперёд) — встаёт
      a.name = 'standing_up'; a.t = 0; a.rate = 1.4; a.rm = 0; a.rmOutT = undefined; a.mirror = false; a.pz = 'getup'; c = MV.clips.standing_up; end = false; }
    if (end) { if (a.hold) a.t = c.dur; else a.fadeOut = true; }
    if (a.moveOut && sp > 2.2 && a.t > a.minT && !low) a.fadeOut = true;          // побежал после удара — запись уступает бегу
    a.w = a.fadeOut ? a.w - dt / .22 : Math.min(1, a.w + dt / .1);
    if (a.w <= 0) an.act = null;
    else { actS = {name: a.name, t: Math.min(a.t, c.dur), mirror: a.mirror, rm: a.rmOutT !== undefined && a.t > a.rmOutT ? a.rm * (1 - sm((a.t - a.rmOutT) / Math.max(.01, c.dur - a.rmOutT))) : a.rm, loop: a.loop}; actW = sm(a.w); upper = a.upper === true || (a.upper === 'moving' && sp > .9); }
  }
  pose(f, L, actS, actW, upper);
}
const sm = x => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };
function startAct(f, pz, pd, gk, sp, now, prevPz, p) {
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
  if (pz === 'kick' && pd && pd.until - pd.t0 <= 380 && !gk) spec = ACT.pass;
  let name = gk && spec.gk ? seedPick(f, spec.gk) : seedPick(f, spec.clips, spec.style ? 0 : Math.floor((pd ? pd.t0 : now) / 997));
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
  const A = {persist: !!spec.persist, name, t: 0, rate: 1, w: an.act && !an.act.fadeOut ? an.act.w : 0, rm: spec.rm || 0, upper: spec.upper, loop: !!spec.loop, mirror: false, pz, minT: 0,
    hold: !!spec.hold, keep: !!spec.keep};
  if (spec.keep && an.act && an.act.keep) A.w = an.act.w;
  if (name === 'defend_run_tackle') A.rm = .35;      // долгий путь таза записи (4–8 м) — фигуру ведёт логика
  if (name === 'gk_dive_run') A.rm = .1;             // 08.12: бросок вперёд кончается лёжа, дальше — «встаёт» без пути таза: большой путь возвращался скачком
  const ms = pd ? Math.max(120, pd.until - pd.t0) : 600;
  if (spec.plant) {                                   // упор перед ударом: запись удара с начала — касание придётся на конец упора
    const hit = c.hit || c.dur * .45; A.rate = clamp(hit / (ms / 1000), .6, 1.8); A.hold = true;
  } else if (spec.hit) {                             // удар: касание — в момент удара логики
    const hit = c.hit || c.dur * .45;
    if (prevPlant && prevPlant.name === name) { A.t = Math.max(prevPlant.t, hit - .06); A.w = prevPlant.w; A.mirror = prevPlant.mirror; }   // не позже чем за 0,06 с до касания
    else if (spec.style) { A.t = Math.max(0, hit - .15); A.boost = 2.5; A.boostTo = hit; }   // этап 5: видно, как нога идёт к мячу (0,15 с записи за 0,06 с), касание — так же через 0,06 с
    else A.t = Math.max(0, hit - (spec.lead || .06));
    if (spec.rate) A.rate = spec.rate;
    A.moveOut = !spec.persist; A.minT = hit + .1;
  } else if (spec.fit) A.rate = clamp(c.dur / (ms / 1000), .6, 2);
  if (spec.rate) A.rate = spec.rate;
  if (spec.from) A.t = c.dur * spec.from;                       // шаг 6д: сразу в позе (врач на колене, фотограф)
  if (spec.moveOut) { A.moveOut = true; A.minT = Math.max(A.minT, .35); }
  if (pz === 'feint' && p && p.fdir !== undefined) {           // финт: в сторону ухода (логика — feint.dir; обводка — от соперника)
    const lxs = p.fdir * Math.cos(f.yaw + f.an.yawAdd), cdx = c.dh[0] || 1; A.mirror = Math.sign(lxs) !== Math.sign(cdx); A.hold = false; A.ts = A.t; return void (an.act = A);
  }
  if (spec.plant) { A.tMax = Math.max(0, (c.hit || c.dur * .45) - .06); A.wall = performance.now(); }   // упор: замах и стоит — удар доигрывает поза удара или вылет мяча
  if (spec.style && !gk && p && typeof ball !== 'undefined') {
    /* этап 5: бьёт той ногой, с чьей стороны мяч (запись — зеркалом; замер: стопа в момент удара в среднем 0,45–0,6 м от мяча),
       и корпус — к цели удара, если мяч уже летит (поза удара и вылет мяча логика ставит в одном кадре) */
    if (!prevPlant) { const th = f.root.rotation.y, dX = ball.x - p.x, dY = ball.y - p.y, bx = dX * Math.cos(th) - dY * Math.sin(th);
      const foot = (c.marks && c.marks.foot) || KICK_FOOT[name] || 'R', want = bx > 1.3 ? 'L' : bx < -1.3 ? 'R' : foot; A.mirror = want !== foot; }
    if (pz !== 'plant' && performance.now() - (ball.t0 || 0) < 150 && Math.hypot(ball.tx - ball.fx, ball.ty - ball.fy) > 20) an.kick = {dir: Math.atan2(ball.tx - ball.fx, ball.ty - ball.fy), until: now + 450};
  }
  if (spec.side && pd) {                              // прыжок вратаря: в сторону удара (dir — по x поля), запись — зеркалом при надобности
    const want = pd.dir || 1, lxs = want * Math.cos(f.yaw), cdx = c.dh[0];
    A.mirror = Math.sign(lxs) !== Math.sign(cdx || 1);
    A.rate = clamp(c.dur / Math.max(.6, ms / 1000) * .75, .8, 1.6);
    if (spec.persist) { A.afterT = Math.min(c.dur, A.rate * ms / 1000); A.after = clamp((c.dur - A.afterT) / 1.1, 1, 1.8); A.lie = !!spec.lie; A.moveOut = true; A.minT = A.afterT;
      if (spec.rmOut && name !== 'gk_dive_run') A.rmOutT = c.dur * spec.rmOut; }
    else A.hold = true;
  }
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
const F_EV = {f: null};
function visualEvents(f, p, an, isHolder, sp, lx, lz, now, K, gk) {
  const busy = an.act && !an.act.fadeOut && an.act.w > .2;
  const hk = isHolder ? 1 : 0, was = an.hold || 0; an.hold = hk;
  if (isHolder && !was && !gk && !busy && (an.lastRecv || 0) + 1500 < now && typeof ball !== 'undefined') {
    an.lastRecv = now; startAct(f, (ball.h || 0) > 9 ? 'chestr' : 'receive', null, gk, sp, now, null, p); return;
  }
  if (!isHolder) { an.turnRef = null; return; }
  if (p.feint && p.feint.until > now && an.feintTok !== p.feint) {             // финт логики (feint.dir: −1/1 по x поля)
    an.feintTok = p.feint; p.fdir = p.feint.dir || 1; startAct(f, 'feint', null, gk, sp, now, null, p); return;
  }
  if (busy || sp < 1.2 || (an.lastFeint || 0) + 1800 > now) return;
  // разворот с мячом
  const yaw = f.yaw; if (!an.turnRef || now - an.turnRef.t > 400) an.turnRef = {t: now, y: yaw};
  const dy = Math.abs(Math.atan2(Math.sin(yaw - an.turnRef.y), Math.cos(yaw - an.turnRef.y)));
  if (dy > 2.1) { an.lastFeint = now; an.turnRef = null; startAct(f, 'spin', null, gk, sp, now, null, p); return; }
  // обводка: соперник впереди по ходу
  if (typeof players === 'undefined') return;
  const fx = Math.sin(yaw), fz = Math.cos(yaw);
  for (const q of Object.values(players)) {
    if (q.t === p.t) continue;
    const dx = (q.x - p.x) * K, dz = (q.y - p.y) * K, d = Math.hypot(dx, dz); if (d < 1.2 || d > 2.6) continue;
    const ahead = (dx * fx + dz * fz) / d; if (ahead < .7) continue;
    an.lastFeint = now; p.fdir = (dx * Math.cos(yaw) - dz * Math.sin(yaw)) > 0 ? -1 : 1;     // уходит в сторону от соперника
    startAct(f, ((f.seed >>> 3) + Math.floor(now / 997)) % 3 === 0 ? 'spin' : 'feint', null, gk, sp, now, null, p); return;
  }
}
/* взгляд: голова и шея поворачиваются к мячу (до ~60°), когда фигура не в эпизоде — после позы, по миру */
const _qY = {q: null}, _wq = {a: null, b: null};
export function lookAt(C, f, tx, tz, w) {
  if (!(w > .01) || !f.bones.Head || !f.bones.Neck) return;
  const T3 = C.THREE; if (!_qY.q) { _qY.q = new T3.Quaternion(); _wq.a = new T3.Quaternion(); _wq.b = new T3.Quaternion(); }
  const by = f.root.rotation.y, a = Math.atan2(tx - f.root.position.x, tz - f.root.position.z);
  const rel = clamp(Math.atan2(Math.sin(a - by), Math.cos(a - by)), -1.05, 1.05) * w;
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
