/* Показ живой симуляции (этапы 1–7, с 27.12.2026): телефон ничего не решает — проигрывает запись, которую прислал сервер.
   Сервер считает матч по 10 секунд вперёд (app/sim/) и шлёт куски {type:'sim', recs, at, …}; at — на какой секунде записи
   сейчас все. Страница плавно ставит по записи игроков, судью и мяч в те же переменные, что читают 2D и 3D (players, ref,
   ball, holder), а позы — удар, приём, выпад, прыжок вратаря — по меткам записи. Логика сцены (updatePlay, lifeTick) в это
   время не работает. Правила матча (этап 6) — тоже по записи: фол, карточку, травму, замену решил сервер (app/sim/rules.py), здесь — только
   надпись, поза и жест судьи. Файл грузится только по сообщению сервера; пока это видят одни администраторы.
   С 28.12.2026 запись может вести и матч лиги (m.live, app/sim_tape.py): тогда табло, окна решений и лента приходят отдельно (simState в
   index.html), на окнах решений запись кончается и все стоят.
   Распаковка — зеркало app/sim/track.py: DIGITS, порядок и единицы менять только вместе (tools/sim/sim_show_check.py). */
(() => {
'use strict';
const SIM = window.SIM;
const DIGITS = Array.from({length: 91}, (_, i) => String.fromCharCode(35 + i)).filter(c => c !== '\\').join(''), MID = 44;
const DIG = {}; for (let i = 0; i < DIGITS.length; i++) DIG[DIGITS[i]] = i;
const U = 548 / 2500, CX = 300, CY = 420, HU = 1 / .0714;             // сантиметр записи → единицы сцены; метр высоты → единицы высоты мяча
const HZ = 20, LEAD_MAX = 60;

function unpack(text, order) {
  const out = []; let a = 0, b = 0;
  for (let i = 0; i < text.length; i++) {
    let r;
    if (text[i] === '~') { r = DIG[text[i + 1]] * 8100 + DIG[text[i + 2]] * 90 + DIG[text[i + 3]] - 364500; i += 3; }
    else r = DIG[text[i]] - MID;
    const n = out.length, v = r + (!n ? 0 : order === 1 || n < 2 ? a : 2 * a - b);
    out.push(v); b = a; a = v;
  }
  return out;
}
SIM.unpack = unpack;

const recs = [];                                                       // куски по порядку (старые выбрасываются)
let off = null, plan = [], entered = -1, done = false, celeb = null, wait = false;
let live = false, stood = 0;                                           // матч лиги; с какого мига стоим на конце записи
let hold = false, told = false, came = 0;                              // матч ещё не начался: ждём, пока загрузится стадион
const T = now => (now + off) / 1000;                                   // секунда записи

/* Позы раньше касания: запись движения доходит до мяча не сразу, поэтому поза начинается за lead секунд до метки. */
const LEAD = {poke: .14, head: .27, reach: .45, trap: .32, chest: .3};
/* Касания (этап 2, 27.12, слово владельца «удар не совпадает с мячом»): запись знает их заранее — где и когда нога встретит мяч и куда он
   уйдёт. Замах начинается за lead секунд, чтобы нога пришла к мячу ровно в этот миг (раньше запись удара запускалась, когда мяч уже летел),
   а m3d.js дотягивает стопу до мяча (touchIK). touch[игрок] — касания по порядку: at — секунда записи, x, y, h — мяч в единицах сцены,
   dir — куда уйдёт. Удар и толчок при ведении мяч начинает на том же шаге (точка касания — шаг раньше), приём — кончает. */
const SWING = {shot: .34, pass: .28}, FIRST = {kick: 1, dr: 1, won: 1}, touch = {};
SIM.touch = (k, strike) => {                                           // ближайшее касание; strike — ближайший будущий удар или пас, 'any' — любое будущее
  const a = touch[k]; if (!a || off === null) return null;
  const t = T(performance.now()); while (a.length && a[0].at < t - .5) a.shift();
  let best = null; for (const c of a) { if (c.at > t + .5) break; if (strike && !(c.at > t && (c.strike || strike === 'any'))) continue; if (strike) { best = c; break; } if (!best || Math.abs(c.at - t) < Math.abs(best.at - t)) best = c; }
  if (best) best.dt = best.at - t;
  return best;
};
/* Голова и руки (этап 4): где и когда мяч встретит голову или перчатки. Мяч ведёт сервер, к нему тянется тело (bodyReach в m3d.js). */
const body = {};
SIM.reach = k => {
  const a = body[k]; if (!a || off === null) return null;
  const t = T(performance.now()); while (a.length && a[0].at < t - .6) a.shift();
  let best = null; for (const c of a) { if (c.at > t + .6) break; if (!best || Math.abs(c.at - t) < Math.abs(best.at - t)) best = c; }
  if (best) best.dt = best.at - t;
  return best;
};
/* Камера смотрит вперёд (этап 7): запись знает, где мяч будет через секунду, — оператору не нужно догонять удар. */
const shots = [];
SIM.ahead = s => {
  if (off === null || !recs.length) return null;
  const t = Math.max(recs[0].t0, SIM.at + s), r = recs.find(q => t < q.t0 + q.n / HZ) || recs[recs.length - 1], i = Math.max(0, Math.min(r.n, Math.round((t - r.t0) * HZ)));
  return {x: CX + r.B[0][i] * U, y: CY + r.B[1][i] * U, h: Math.max(0, r.B[2][i]) / 100 * HU};
};
SIM.nextShot = s => { while (shots.length && shots[0].at < SIM.at - 1) shots.shift(); const c = shots.find(q => q.at > SIM.at - .1 && q.at < SIM.at + s); return c ? c.t : null; };
SIM.inHands = k => holder === k && ball.h > 1.2 && SIM.carry === k;      // мяч в руках (вратарь, вбрасывание)
function addBody(r, e) {
  const [n, kind, t, s, a] = e, chest = kind === 'trap', B = r.B, i = Math.min(r.n, n) - (chest && n ? 1 : 0), j = Math.min(r.n, i + 1), k = key(t, s), L = body[k] || (body[k] = []);
  L.push({at: r.t0 + i / HZ, x: CX + B[0][i] * U, y: CY + B[1][i] * U, h: B[2][i] / 100 * HU, head: kind === 'head' || chest, chest, both: a === 'catch', dir: Math.atan2(B[1][j] - B[1][i], B[0][j] - B[0][i])});
  L.sort((p, q) => p.at - q.at);
}
function addTouch(r, e) {
  const [n, kind, t, s, a] = e, i = Math.max(0, n - (FIRST[kind] || 0)), B = r.B, j = Math.min(r.n, i + 1), i0 = Math.max(0, i - 1), k = key(t, s), out = FIRST[kind], q0 = out ? i : i0, q1 = out ? j : i;
  const c = {at: r.t0 + i / HZ, x: CX + B[0][i] * U, y: CY + B[1][i] * U, h: B[2][i] / 100 * HU, kind: kind === 'kick' ? a : kind, strike: kind === 'kick', out,
    v: Math.hypot(B[0][q1] - B[0][q0], B[1][q1] - B[1][q0], B[2][q1] - B[2][q0]) * HZ / 100, dir: out ? Math.atan2(B[1][j] - B[1][i], B[0][j] - B[0][i]) : Math.atan2(B[1][i] - B[1][i0], B[0][i] - B[0][i0]), foot: null};
  const L = touch[k] || (touch[k] = []); L.push(c); L.sort((p, q) => p.at - q.at);
  return {c, prev: L[L.indexOf(c) - 1]};
}
/* Вид движения (какая из записей удара или радости) — от мига записи, а не от часов телефона: у двух менеджеров он одинаков. */
let salt = 0;
function setPose(t, s, k, ms, dir) { const p = players[key(t, s)]; if (p) { p.salt = salt; pose(p, k, ms, dir); } }
const a_ = e => e[4], now_ = () => performance.now();
const FOUL_POSE = {push: 'push', hold: 'grab', keeper: 'push'};
const FOUL_TEXT = {trip: 'Подножка', late: 'Опоздал в отборе', slide: 'Подкат в ноги', push: 'Толчок', hold: 'Задержка руками', keeper: 'Нападение на вратаря', boot: 'Опасная игра — свободный удар'};
const roster = (st, t) => { const tm = st.teams[t]; return [tm.gk, ...tm.def, ...(tm.mid || []), ...tm.att].filter(Boolean); };
function gone1(who) { const k = key(who[0], who[1]), p = players[k]; if (p && p.off) { delete players[k]; if (holder === k) holder = null; } }
function addPlan(r) {
  const at = (n, lead) => r.t0 + n / HZ - (lead || 0);
  for (const e of r.ev) {
    const [n, kind, t, s] = e;
    plan.push({at: at(n), e, r});
    if ((kind === 'kick' || kind === 'head') && e[4] === 'shot') { shots.push({at: at(n), t}); shots.sort((a, b) => a.at - b.at); }
    if (kind === 'kick' && a_(e) !== 'throw') {                          // замах — заранее; отдал в касание — сразу после приёма
      const shot = e[4] === 'shot', {c, prev} = addTouch(r, e), lead = Math.min(shot ? SWING.shot : SWING.pass, prev ? Math.max(.12, c.at - prev.at - .04) : 9);
      plan.push({at: c.at - lead, run: () => setPose(t, s, 'kick', (lead + (shot ? .3 : .16)) * 1000)});
    } else if (kind === 'dr' || kind === 'trap' && e[4] !== 'chest' || kind === 'won' || kind === 'miss' || kind === 'block' && r.B[2][Math.min(r.n, n)] < 55) {
      const {c} = addTouch(r, e);
      if (kind === 'trap' || kind === 'miss') plan.push({at: c.at - LEAD.trap, run: () => { const p = players[key(t, s)]; if (p && !(p.pose && now_() < p.pose.until)) setPose(t, s, 'trap', 620); }});
    }
    if (kind === 'trap' && e[4] === 'chest') { addBody(r, e); plan.push({at: at(n, LEAD.chest) - 1 / HZ, run: () => setPose(t, s, 'chestr', 700)}); }
    if (kind === 'head' || kind === 'save' || kind === 'take') addBody(r, e);
    if (kind === 'sub') { const i = r.k.findIndex(q => q[0] === t && q[1] === s && q[2] !== undefined), P0 = i < 0 ? null : r.P[i], p = {t, s, n: e[5], nm: e[6], at: P0 && P0[0].length ? {x: CX + P0[0][0] * U, y: CY + P0[1][0] * U} : null}; plan.push({at: at(n) - .01, run: () => newcomer(p), must: true}); }
    if (kind === 'poke') plan.push({at: at(n, LEAD.poke), run: () => setPose(t, s, 'poke', 450)});
    else if (kind === 'head') plan.push({at: at(n, LEAD.head), run: () => setPose(t, s, 'head', 620)});
    else if ((kind === 'save' || kind === 'take') && !r.ev.some(q => q[1] === 'dive' && q[2] === t && q[0] <= n && n - q[0] < 18))
      plan.push({at: at(n, LEAD.reach), run: () => setPose(t, s, 'reach', 900)});
  }
  plan.sort((a, b) => a.at - b.at);
}

/* Реакции (этап 7): только поза верха тела у того, кому сейчас нечего делать, — ноги идут по записи. quiet — в ближайшие s секунд он мяча не коснётся
   (запись это знает), поэтому жест никогда не закрывает игровое действие. Разные игроки — разное и не разом: mix — доля от номера игрока и мига. */
const mix = (p, salt) => { const v = Math.sin((p.t * 31 + p.s * 17 + (salt || 0) * 7.3) * 12.9898) * 43758.5453; return v - Math.floor(v); };
const speed = p => Math.hypot(p.ux || 0, p.uy || 0) * .0456;
const idle = (p, s) => p && !p.lie && !p.off && !p.hurt && !(p.pose && now_() < p.pose.until) && holder !== key(p.t, p.s) && ![touch, body].some(o => (o[key(p.t, p.s)] || []).some(c => c.at > SIM.at - .2 && c.at < SIM.at + s));
let lastShot = null;
function regret(kind, r, n) {                                           // мимо, штанга, вратарь взял: бивший хватается за голову
  const who = lastShot; if (!who || SIM.at - who.at > 3) return;
  plan.push({at: SIM.at + .35, run: () => { const p = players[who.k]; if (idle(p, 1.6) && speed(p) < (kind === 'save' ? 2 : 4)) { SIM.reacts = (SIM.reacts || 0) + 1; pose(p, mix(p, who.n) < .6 ? 'headh' : 'arms', 1300); } }});
  plan.sort((a, b) => a.at - b.at);
}
function breathe(salt) {                                               // остановка: самые уставшие — руки на поясе, не больше двоих у команды
  for (const t of [0, 1]) Object.values(players).filter(p => p.t === t && !p.gk && p.pw < 55 && speed(p) < 1 && idle(p, 2.5)).sort((a, b) => a.pw - b.pw).slice(0, 2)
    .forEach(p => plan.push({at: SIM.at + .4 + mix(p, salt) * 1.2, run: () => { if (idle(p, 1.8) && speed(p) < 1 && SIM.state !== 'play') { SIM.reacts = (SIM.reacts || 0) + 1; pose(p, 'hips', 1600); } }}));
  plan.sort((a, b) => a.at - b.at);
}
function enter(r) {                                                    // началась новая минута записи: табло и статистика — её начала
  entered = r.i;
  if (r.state) { if (live && S && S.left !== undefined) delete r.state.left; S = r.state; shown = JSON.parse(JSON.stringify(S)); syncLineup(S, NOBODY); renderBoard(); }
  const onRow = new Set(r.k.map(q => key(q[0], q[1]))); for (const k in players) if (!onRow.has(k)) delete players[k];      // ушёл в тоннель в прошлую минуту
}
/* Кто на поле. Вышедший на замену появляется в тоннеле в миг замены; ушедший идёт по записи до тоннеля — там его строка кончается, и фигура
   убирается. Состав на табло обновляется с начала следующей минуты записи (state). */
const NOBODY = [], LINE = {};
function newcomer(q) {
  const k = key(q.t, q.s), old = players[k], tm = S && S.teams[q.t];
  if (old) { old.off = false; old.fresh = performance.now() + 5000; return; }
  const mate = Object.values(players).find(p => p.t === q.t && !p.gk) || {};
  players[k] = {...mate, t: q.t, s: q.s, n: q.n, nm: String(q.nm || '').slice(0, 16), x: q.at ? q.at.x : TUNNEL.x + 4, y: q.at ? q.at.y : TUNNEL.y, gk: false, c: false, y_: 0, pw: 100, pose: null, lie: false, hurt: null, lieTo: 0, feint: null,
    fresh: performance.now() + 5000, ux: 0, uy: 0, vx: 0, vy: 0, ang: 0, angAt: performance.now(), stride: 0, sp: 1, ph: undefined, f3: null};
}
function lieDown(p, ms) { p.lie = true; p.lieTo = performance.now() + ms; p.pose = null; }
function crewAt(m) {                                                     // врачи: бегут к лежащему, на коленях рядом, потом несут носилки
  const now = performance.now(), p = m.p, f = (now - m.t0) / m.dur, from = {x: TUNNEL.x + 8, y: TUNNEL.y}, a = p.ang || 0, off = m.heavy ? [20, -24] : [12];
  m.cam = {x: p.x, y: p.y};
  m.crew.forEach((c, i) => {
    const by = m.heavy ? {x: p.x + Math.cos(a) * off[i], y: p.y + Math.sin(a) * off[i]} : {x: p.x - Math.sin(a) * off[i], y: p.y + Math.cos(a) * off[i]};
    const u = Math.min(1, f / MED.arrive), g = u * u * (3 - 2 * u), x = from.x + (by.x - from.x) * g, y = from.y + (by.y - from.y) * g, dx = x - c.x, dy = y - c.y;
    c.v = Math.hypot(dx, dy); if (c.v > .05) c.f.ang = Math.atan2(dy, dx);
    c.f.stride += Math.min(c.v, 4) * .2; c.x = x; c.y = y; c.pz = u < 1 ? null : m.moved ? 'carry' : 'knees';
  });
}
function score(sc) { for (const st of [S, shown]) if (st) { st.teams[0].score = sc[0]; st.teams[1].score = sc[1]; } renderBoard(); }

function act(e, late, r) {                                             // метка записи: late — страницу сворачивали, показывать поздно
  const [, kind, t, s, a, b, c, d] = e, now = performance.now(), k = key(t, s);
  if (kind === 'own') { holder = t < 0 ? null : k; return; }
  if (kind === 'goal') score(b);
  if (kind === 'card') { for (const st of [S, shown]) if (st) for (const q of roster(st, t)) if (q.s === s) q.y = 1; if (players[k]) players[k].y_ = 1; }
  if (kind === 'gloves' && players[k]) players[k].gk = true;
  const outs = kind === 'sub' ? players[key(t, a)] : kind === 'off' ? players[k] : null; if (outs) { outs.off = true; if (late) { outs.lie = false; } }
  if (kind === 'sub' && outs && outs.gk && players[k]) players[k].gk = true;
  if (kind === 'w' && t === 'final' && live) { done = true; if (!late) { label('Финальный свисток', 2600); whistle(true); } return; }      // «Финал» на табло и ответ боту — с состоянием после матча
  if (kind === 'w' && t === 'final') { done = true; if (shown) shown.phase = S.phase = 'final'; renderBoard(); label('Финальный свисток', 2600); if (!late) whistle(true); sendFinal(); return; }
  if (late) return;
  if (kind === 'wind') { if (a === 'throw') setPose(t, s, 'throw', b * 50 + 260); }
  else if (kind === 'kick') {
    holder = null;
    const tx = CX + b * 100 * U, ty = CY + c * 100 * U, dist = Math.hypot(tx - ball.x, ty - ball.y);
    Object.assign(ball, {fx: ball.x, fy: ball.y, tx, ty, t0: now, d: Math.max(120, dist / Math.max(20, d * 100 * U * .9) * 1000), kind: a === 'shot' ? 'power' : 'pass', recv: null});
    if (a !== 'throw') kick();
    if (a === 'shot') { SIM.shots = (SIM.shots || 0) + 1; lastShot = {k, at: SIM.at, n: salt}; }
  } else if (kind === 'feint') { const p = players[k]; if (p) p.feint = {dir: a, until: now + 500};      // обводка: показал в одну сторону, рывок — в другую
  } else if (kind === 'dive') { const p = players[k]; if (p) p.diveIn = Math.max(.15, ((c || 12) - 3) / HZ); setPose(t, s, 'dive', 900, a); }
  else if (kind === 'save') { if (a !== 'slip') { regret('save'); label(a === 'catch' ? '🧤 Поймал' : '🧤 Отбил', 1300); roarSoft(); } }
  else if (kind === 'post') { regret('post'); label(t === 'bar' ? '🥅 Перекладина!' : '🥅 Штанга!', 1500); kick(); roarSoft(); }
  else if (kind === 'plan') label(`🧠 «${(S && S.teams[t] || {}).name || ''}»: ${e[3]}, ${e[4]}`, 2600);      // менеджер сменил тактику
  else if (kind === 'wide') { label('Мимо', 1300); regret('wide'); }
  else if (kind === 'block') { label('Удар заблокирован', 1100); kick(); }
  else if (kind === 'head') { kick(); if (a === 'shot') lastShot = {k, at: SIM.at, n: salt}; }
  else if (kind === 'out') { const w = {corner: '🚩 Угловой', throw: 'Аут', goalkick: 'Удар от ворот', freekick: '', penalty: '⚪ Пенальти!'}[a]; if (w) label(w, a === 'penalty' ? 2600 : 1300); }
  else if (kind === 'slide') { const p = players[k]; setPose(t, s, 'slide', 900); if (p) divot(p); }
  else if (kind === 'foul') {                                          // [n,'foul',t,s,кого: команда,игрок,как,тяжесть]
    setPose(t, s, FOUL_POSE[c] || 'arms', FOUL_POSE[c] ? 420 : 900);
    LINE.foul = {how: c, level: d, t: a, at: now};
  } else if (kind === 'fall') { const p = players[k]; if (p) lieDown(p, Math.max(500, a * 50 - 350)); }
  else if (kind === 'adv') { refSig('adv', 1500, t === 0 ? -Math.PI / 2 : Math.PI / 2); label('👐 Преимущество', 1400); }
  else if (kind === 'st') {
    SIM.state = t; if (t !== 'play' && t !== 'goal' && t !== 'kickoff') breathe(e[0]);
    if (t === 'freekick' && LINE.foul && now - LINE.foul.at < 4000) { refSig('point', 1300, LINE.foul.t === 0 ? -Math.PI / 2 : Math.PI / 2); label('✋ ' + (FOUL_TEXT[LINE.foul.how] || 'Фол'), 1500); }
    if (t === 'penalty') refSig('point', 1500, ball.y < CY ? -Math.PI / 2 : Math.PI / 2);
    if (t === 'play' && medic) medic = null;
  } else if (kind === 'card') {
    const p = players[k], red = a !== 'yellow', name = p ? '№' + p.n + ' ' + p.nm : '';
    ref.card = {c: red ? 'red' : 'yellow', until: now + 1800}; cards.push({k, c: red ? 'red' : 'yellow', until: now + 2400}); if (cards.length > 6) cards.shift();
    label(a === 'yellow' ? `🟨 ${name}` : a === 'second' ? `🟨🟥 Вторая жёлтая: ${name}` : `🟥 Удаление: ${name}`, 2300);
    if (red) setPose(t, s, 'argue', 1500);
  } else if (kind === 'hurt') { const p = players[k]; if (p && a === 3) { p.lie = true; p.lieTo = Infinity; p.pose = null; } else if (p && a === 2) label(`🩹 №${p.n} ${p.nm} хромает`, 1600); }
  else if (kind === 'medic') {
    const p = players[k]; if (!p) return;
    const from = {x: TUNNEL.x + 8, y: TUNNEL.y};
    medic = {p, heavy: true, t0: now, dur: 9000, spot: {x: p.x, y: p.y}, cam: {x: p.x, y: p.y}, crew: [0, 1].map(i => ({x: from.x, y: from.y + i * 8, v: 0, pz: null, f: {stride: 0, pw: 100, ang: 0, s: i}}))};
    label(`🚑 №${p.n} ${p.nm} не может продолжать`, 2300);
  } else if (kind === 'sub') {                                         // [n,'sub',t,вышел,ушёл,номер,имя,почему]
    const p = players[key(t, a)];
    subBoard = {t, no: p ? p.n : '', ni: b, until: now + 4500}; label(`🔁 ${p ? '№' + p.n + ' ' + p.nm : ''} → №${b} ${c}`, 2300);
  } else if (kind === 'off') { if (a === 'red') label(`«${(S && S.teams[t] || {}).name || ''}» остаётся в меньшинстве`, 2200); }
  else if (kind === 'gloves') { const p = players[k]; label(`🧤 В ворота встаёт №${p ? p.n + ' ' + p.nm : ''}`, 2200); }
  else if (kind === 'hand') { setPose(t, s, 'arms', 1100); refSig('point', 1300, t === 0 ? Math.PI / 2 : -Math.PI / 2); label(a ? '✋ Рука в штрафной!' : '✋ Игра рукой', 1700); }
  else if (kind === 'var') {                                           // [n,'var',чей гол,check|stands|off,почему,счёт]
    if (s === 'check') { refSig('up', 5200); label('📺 VAR: проверяют гол', 5400); celeb = null; }
    else { if (s === 'off') score(b); label(s === 'off' ? `❌ VAR: гол отменён — ${a}` : '✅ VAR: гол засчитан', 3200); whistle(false); roarSoft(); }
  }
  else if (kind === 'brawl') {                                         // [n,'brawl',t,s,соперник: команда,игрок,уровень]
    const o = key(a, b); label({scuffle: '😤 Стычка!', fight: '👊 Драка!', mass: '🥊 Массовая потасовка!'}[c] || '😤 Стычка!', 2600);
    for (let i = 0; i < (c === 'scuffle' ? 2 : 4); i++) plan.push({at: SIM.at + .5 + i * .9, run: () => { setPose(t, s, 'push', 420); setTimeout(() => setPose(a, b, 'push', 420), 380); }});
    plan.sort((x, y) => x.at - y.at); roarSoft();
  }
  else if (kind === 'go' && t === 'freekick') foam = null;
  else if (kind === 'w') { whistle(t === 'half'); if (t === 'half') label('Перерыв', 2600); celeb = null; }
  else if (kind === 'goal') {
    // [n,'goal',t,s,by,score,own,x,z,команда забившего]
    const own = c, ht = e[9], hk = key(ht, s), p = players[hk], g = goalOf(t);
    netHit = {x: CX + d * 100 * U, y: g.y + (t === 0 ? -10 : 10), t0: now, t};
    goalFlash(t, (p ? '№' + p.n + ' ' + p.nm : '') + (own ? ' (в свои ворота)' : '') + ' · ' + b[0] + ':' + b[1]);
    if (!own) scorerPlate({t, s, by: a === null ? undefined : a, score: b});
    jump = {t, until: now + 4200, big: true}; whistle(true);
    celeb = {t, k: own ? null : hk, at: r.t0 + e[0] / HZ};
    if (p && !own) camTo(2.1, 3200, () => players[hk] || p, undefined, true);
  }
}
/* Отскок (этап 4): удар о траву обычно попадает между точками записи, и по прямой мяч «срезал» угол, не касаясь газона. Падение продолжаем
   вперёд, подъём — назад: где они встречаются, там и касание. Только если это правда отскок: до — вниз, после — вверх, встреча у травы. */
const G1 = 981 / HZ / HZ;                                              // насколько за шаг меняется шаг падения, см
function heightAt(z, i, u) {
  const a = z[i], b = z[i + 1], line = a + (b - a) * u;
  if (i < 1 || i + 2 >= z.length) return line;
  const dn = a - z[i - 1], up = z[i + 2] - b;                           // шаг до и шаг после
  if (dn > -4 || up < 2 || a < 2 && b < 2) return line;
  const fall = a + (dn - G1) * u, rise = b - (up + G1) * (1 - u), k = (a - b + up + G1) / (up - dn + 2 * G1), low = a + (dn - G1) * k;
  return k < 0 || k > 1 || low > 14 ? line : Math.max(0, fall, rise);
}
SIM.heightAt = heightAt;
function roarSoft() { try { if (typeof roar === 'function') roar(.8); } catch (e) {} }

const cr = (p0, p1, p2, p3, u) => .5 * (2 * p1 + (p2 - p0) * u + (2 * p0 - 5 * p1 + 4 * p2 - p3) * u * u + (3 * p1 - p0 - 3 * p2 + p3) * u * u * u);
const crd = (p0, p1, p2, p3, u) => .5 * (p2 - p0 + 2 * (2 * p0 - 5 * p1 + 4 * p2 - p3) * u + 3 * (3 * p1 - p0 - 3 * p2 + p3) * u * u);
const rowOf = (r, k) => !r ? null : k === null ? r.P[r.k.length] : r.P[r.k.findIndex(q => q[0] === k[0] && q[1] === k[1])];
function at4(r, row, j) {                                               // четыре точки вокруг: на стыке кусков — из соседнего (строка того же игрока)
  const a = r.P[row], n = a[0].length - 1, k = r.k[row] || null, edge = j < 1 || j + 2 > n;
  const prev = edge && !(k && k[2]) ? rowOf(recs.find(q => q.i === r.i - 1), k) : null, next = edge && (k && k[2] || 0) + n === Math.floor(r.n / r.every) ? rowOf(recs.find(q => q.i === r.i + 1), k) : null;
  const pick = (c, i) => i < 0 ? (prev && prev[c].length > 1 ? prev[c][prev[c].length - 2] : n ? 2 * a[c][0] - a[c][1] : a[c][0])
    : i > n ? (next && next[c].length > 1 ? next[c][1] : n ? 2 * a[c][n] - a[c][n - 1] : a[c][n]) : a[c][i];
  return [0, 1].map(c => [pick(c, j - 1), pick(c, j), pick(c, Math.min(n, j + 1)), pick(c, j + 2)]);
}

SIM.tick = now => {
  if (!recs.length) return;
  if (hold && !told && (M3D.on || M3D.dead || now - came > 12000)) {     // стадион загрузился — сервер может начинать
    try { if (ws && ws.readyState === 1) { ws.send(JSON.stringify({type: 'act', act: {a: 'ready'}})); told = true; } } catch (e) {}
  }
  let t = hold || off === null ? recs[0].t0 : T(now);
  const last = recs[recs.length - 1], end = last.t0 + last.n / HZ;
  if (t >= end) {                                                       // запись кончилась раньше, чем пришла следующая: стоим, не выдумываем
    t = end - 1e-4;
    if (!last.end || live) {
      if (!wait) { wait = true; stood = now; SIM.stalls = (SIM.stalls || 0) + 1; if (!live) note('Ждём продолжение матча…'); }
      if (live && S && S.phase === 'play' && now - stood > 2500 && now - stood < 2600) note('Ждём продолжение матча…');      // не окно решений — значит, связь
      off = (end - .001) * 1000 - now;
    }
  } else if (wait) { wait = false; note(''); }
  while (recs.length > 2 && recs[1].t0 + recs[1].n / HZ < t) recs.shift();
  const r = recs.find(q => t < q.t0 + q.n / HZ) || last;
  if (entered !== r.i) enter(r);
  while (plan.length && plan[0].at <= t) { const q = plan.shift(), late = t - q.at > .6; salt = Math.round(q.at * HZ); if (q.run) { if (!late || q.must) q.run(); } else act(q.e, late, q.r); }
  SIM.at = t;                                                          // какая секунда записи на экране сейчас
  const f = Math.max(0, (t - r.t0) * HZ), i = Math.min(r.n - 1, Math.floor(f)), u = Math.min(1, f - i), B = r.B;
  const jump3 = Math.hypot(B[0][i + 1] - B[0][i], B[1][i + 1] - B[1][i]) > 220, bu = jump3 ? 1 : u;       // подали другой мяч — не летит через поле
  ball.x = CX + (B[0][i] + (B[0][i + 1] - B[0][i]) * bu) * U; ball.y = CY + (B[1][i] + (B[1][i + 1] - B[1][i]) * bu) * U;
  ball.h = Math.max(0, (jump3 ? B[2][i + 1] : heightAt(B[2], i, u)) / 100 * HU); ball.sox = ball.soy = 0; ball.gt = 0;
  const g = f / r.every, grid = Math.floor(r.n / r.every), J = Math.min(grid - 1, Math.floor(g)), v = Math.min(1, g - J), per = HZ / r.every;
  r.P.forEach((row, n) => {
    const who = r.k[n], j = J - (who && who[2] || 0);
    if (j < 0) return;                                                  // ещё не вышел
    if (j > row[0].length - 2) { if (row[0].length - 1 + (who && who[2] || 0) < grid) gone1(who); return; }      // дошёл до тоннеля
    const [X, Y] = at4(r, n, j), x = CX + cr(...X, v) * U, y = CY + cr(...Y, v) * U, vx = crd(...X, v) * U * per, vy = crd(...Y, v) * U * per;
    const h = (row[2][j] + (row[2][j + 1] - row[2][j]) * v) * Math.PI / 128;
    if (n === r.k.length) { Object.assign(ref, {x, y, ux: vx, uy: vy, face: {a: h, until: now + 1e6}}); return; }
    const p = players[key(who[0], who[1])]; if (!p) return;
    if (wait && live) { p.x = x; p.y = y; p.vx = p.vy = p.ux = p.uy = 0; p.face = {a: p.ang, until: now + 1e6}; p.enter = false; return; }      // часы стоят: никто не бежит на месте
    p.x = x; p.y = y; p.vx = vx / 60; p.vy = vy / 60; p.ux = vx; p.uy = vy; p.ang = Math.atan2(Math.sin(h), Math.cos(h)); p.angAt = now;
    p.face = {a: p.ang, until: now + 1e6}; p.enter = false;
  });
  for (const k in players) { const p = players[k]; if (p.lie && now > p.lieTo) { p.lie = false; p.lieTo = 0; } }
  if (medic) { if (!medic.moved && players[key(medic.p.t, medic.p.s)] === medic.p && Math.hypot(medic.p.x - medic.spot.x, medic.p.y - medic.spot.y) > 5) medic.moved = true; crewAt(medic); if (!players[key(medic.p.t, medic.p.s)] || now - medic.t0 > 20000) medic = null; }
  { const p = holder && players[holder]; SIM.carry = p && Math.hypot(p.x - ball.x, p.y - ball.y) < 16 && (p.gk && ball.h > 1.2 || ball.h > 10) ? holder : null; }
  if (holder && ball.h > 10) { const p = players[holder]; if (p && !(p.pose && now < p.pose.until && p.pose.k !== 'carry')) pose(p, 'carry', 160); }
  if (celeb) {                                                          // радость и досада — только позы, бегут игроки по записи
    const age = (t - celeb.at) * 1000, sl = Math.round(celeb.at * HZ);
    if (age > 4800) celeb = null;
    else for (const p of Object.values(players)) {
      const sp = Math.hypot(p.ux, p.uy) * .0456, busy = p.pose && now < p.pose.until || p.lie || p.off;
      if (busy) continue;
      /* этап 7: раньше через 0,35 с разом вскидывали руки все шестеро и разом же опускали. Теперь первым — забивший, партнёры — кто когда понял
         (0,5–1,4 с), вратарь — последним и недолго; у пропустивших треть просто идёт к центру. */
      const m = mix(p, sl), me = key(p.t, p.s) === celeb.k, from = me ? 250 : p.gk ? 1300 : 500 + m * 900, to = me ? 4600 : p.gk ? 3000 : 3300 + m * 1200;
      p.salt = sl;
      if (p.t === celeb.t) { if (age > from && age < to) pose(p, me && sp > 2.5 ? 'plane' : 'cele', 500); }
      else if (age > 500 + m * 1300 && age < 3800 && sp < 2 && m < .67) pose(p, p.gk ? 'arms' : m < .22 ? 'headh' : m < .45 ? 'hips' : 'arms', 1300 + m * 900);
    }
  }
};

/* Состояние матча лиги: показать на секунде due записи (или сразу). Порядок не меняется: что пришло раньше, то и показано раньше. */
SIM.later = (due, run) => {
  const wait4 = plan.some(q => q.state);
  if (due === undefined || off === null) { if (wait4) { const old = plan.filter(q => q.state); plan = plan.filter(q => !q.state); for (const q of old) q.run(); } run(); return; }
  plan.push({at: due - .002, must: true, state: true, run}); plan.sort((a, b) => a.at - b.at);
};
SIM.stop = () => { recs.length = 0; plan = []; done = true; holder = null; note(''); };      // остаток матча рассчитан: показывать нечего
SIM.msg = m => {
  const now = performance.now(), full = !!m.full;
  live = !!m.live; if (full) entered = -1;
  if (full && m.id !== SIM.id) { recs.length = 0; plan = []; for (const k in touch) delete touch[k]; for (const k in body) delete body[k]; off = null; entered = -1; done = false; holder = null; medic = null; cards.length = 0; for (const k in players) if (SIM.on) delete players[k]; if (SIM.on) syncLineup(m.recs[0].state); }
  SIM.id = m.id;
  if (!SIM.on) {                                                        // вошли: сцена переходит на запись целиком
    SIM.on = true; queue = []; step = null; focus = {}; crowd = null; restart = null; throwIn = null; pendingKick = null; replay = null;
    S = m.recs[0].state; shown = JSON.parse(JSON.stringify(S)); syncLineup(S); renderBoard(); note('');
    document.body.classList.add('sim'); if (!live) label('🧪 Живая симуляция · этап 8', 3000);
  }
  for (const r of m.recs) {
    if (recs.some(q => q.i === r.i) || r.i < entered) continue;
    r.B = r.b.map(x => unpack(x, 2)); r.P = r.p.map(q => [unpack(q[0], 2), unpack(q[1], 2), unpack(q[2], 1)]);
    recs.push(r); recs.sort((a, b) => a.i - b.i); addPlan(r);
  }
  /* Часы: at — секунда записи в миг отправки. Самое раннее сообщение ближе всего к правде (сеть только задерживает), поэтому
     сдвиг берём наибольший из присланных и подтягиваем плавно; после паузы связи — сразу. */
  if (m.wait) { hold = true; came = came || now; return; }
  if (hold) { hold = false; off = null; }
  const want = m.at * 1000 - now;
  if (off === null || Math.abs(want - off) > 1500) off = want; else if (want > off) off += Math.min(LEAD_MAX, want - off);
  if (full) { const t = T(now), r = recs.filter(q => q.t0 <= t).pop(); if (r && r.st) SIM.state = r.st;      // вошёл посреди минуты: идёт ли игра — с её начала, дальше — события
    plan = plan.filter(q => { if (q.at >= t - .2) return true; if (q.must) q.run(); else if (q.e) act(q.e, true, q.r); return false; }); }
};
SIM.info = () => ({t: off === null ? null : T(performance.now()), have: recs.map(r => r.i), entered, stalls: SIM.stalls || 0, plan: plan.length, done, at: SIM.at});
for (const m of SIM.q.splice(0)) SIM.msg(m);
})();
