/* Показ живой симуляции (этапы 1–4, с 27.12.2026): телефон ничего не решает — проигрывает запись, которую прислал сервер.
   Сервер считает матч по 10 секунд вперёд (app/sim/) и шлёт куски {type:'sim', recs, at, …}; at — на какой секунде записи
   сейчас все. Страница плавно ставит по записи игроков, судью и мяч в те же переменные, что читают 2D и 3D (players, ref,
   ball, holder), а позы — удар, приём, выпад, прыжок вратаря — по меткам записи. Логика сцены (updatePlay, lifeTick) в это
   время не работает. Файл грузится только по сообщению сервера; пока это видят одни администраторы.
   Распаковка — зеркало app/sim/track.py: DIGITS, порядок и единицы менять только вместе (tools/sim/sim_track_check.py). */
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
let hold = false, told = false, came = 0;                              // матч ещё не начался: ждём, пока загрузится стадион
const T = now => (now + off) / 1000;                                   // секунда записи

/* Позы раньше касания: запись движения доходит до мяча не сразу, поэтому поза начинается за lead секунд до метки. */
const LEAD = {poke: .14, head: .27, reach: .3};
/* Касания (этап 2, 27.12, слово владельца «удар не совпадает с мячом»): запись знает их заранее — где и когда нога встретит мяч и куда он
   уйдёт. Замах начинается за lead секунд, чтобы нога пришла к мячу ровно в этот миг (раньше запись удара запускалась, когда мяч уже летел),
   а m3d.js дотягивает стопу до мяча (touchIK). touch[игрок] — касания по порядку: at — секунда записи, x, y, h — мяч в единицах сцены,
   dir — куда уйдёт. Удар и толчок при ведении мяч начинает на том же шаге (точка касания — шаг раньше), приём — кончает. */
const SWING = {shot: .34, pass: .28}, FIRST = {kick: 1, dr: 1, won: 1}, touch = {};
SIM.touch = (k, strike) => {                                           // ближайшее касание; strike — ближайший будущий удар или пас
  const a = touch[k]; if (!a || off === null) return null;
  const t = T(performance.now()); while (a.length && a[0].at < t - .5) a.shift();
  let best = null; for (const c of a) { if (c.at > t + .5) break; if (strike && !(c.strike && c.at > t)) continue; if (strike) { best = c; break; } if (!best || Math.abs(c.at - t) < Math.abs(best.at - t)) best = c; }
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
SIM.inHands = k => holder === k && ball.h > 1.2 && SIM.carry === k;      // мяч в руках (вратарь, вбрасывание)
function addBody(r, e) {
  const [n, kind, t, s, a] = e, B = r.B, i = Math.min(r.n, n), j = Math.min(r.n, i + 1), k = key(t, s), L = body[k] || (body[k] = []);
  L.push({at: r.t0 + i / HZ, x: CX + B[0][i] * U, y: CY + B[1][i] * U, h: B[2][i] / 100 * HU, head: kind === 'head', both: a === 'catch', dir: Math.atan2(B[1][j] - B[1][i], B[0][j] - B[0][i])});
  L.sort((p, q) => p.at - q.at);
}
function addTouch(r, e) {
  const [n, kind, t, s, a] = e, i = Math.max(0, n - (FIRST[kind] || 0)), B = r.B, j = Math.min(r.n, i + 1), i0 = Math.max(0, i - 1), k = key(t, s), out = FIRST[kind];
  const c = {at: r.t0 + i / HZ, x: CX + B[0][i] * U, y: CY + B[1][i] * U, h: B[2][i] / 100 * HU, kind: kind === 'kick' ? a : kind, strike: kind === 'kick', out,
    dir: out ? Math.atan2(B[1][j] - B[1][i], B[0][j] - B[0][i]) : Math.atan2(B[1][i] - B[1][i0], B[0][i] - B[0][i0]), foot: null};
  const L = touch[k] || (touch[k] = []); L.push(c); L.sort((p, q) => p.at - q.at);
  return {c, prev: L[L.indexOf(c) - 1]};
}
function setPose(t, s, k, ms, dir) { const p = players[key(t, s)]; if (p) pose(p, k, ms, dir); }
const a_ = e => e[4];
function addPlan(r) {
  const at = (n, lead) => r.t0 + n / HZ - (lead || 0);
  for (const e of r.ev) {
    const [n, kind, t, s] = e;
    plan.push({at: at(n), e, r});
    if (kind === 'kick' && a_(e) !== 'throw') {                          // замах — заранее; отдал в касание — сразу после приёма
      const shot = e[4] === 'shot', {c, prev} = addTouch(r, e), lead = Math.min(shot ? SWING.shot : SWING.pass, prev ? Math.max(.12, c.at - prev.at - .04) : 9);
      plan.push({at: c.at - lead, run: () => setPose(t, s, 'kick', (lead + (shot ? .3 : .16)) * 1000)});
    } else if (kind === 'dr' || kind === 'trap' && e[4] !== 'chest' || kind === 'won' || kind === 'miss' || kind === 'block' && r.B[2][Math.min(r.n, n)] < 55) addTouch(r, e);
    if (kind === 'head' || kind === 'save' || kind === 'take') addBody(r, e);
    if (kind === 'poke') plan.push({at: at(n, LEAD.poke), run: () => setPose(t, s, 'poke', 450)});
    else if (kind === 'head') plan.push({at: at(n, LEAD.head), run: () => setPose(t, s, 'head', 620)});
    else if ((kind === 'save' || kind === 'take') && !r.ev.some(q => q[1] === 'dive' && q[2] === t && q[0] <= n && n - q[0] < 18))
      plan.push({at: at(n, LEAD.reach), run: () => setPose(t, s, 'reach', 620)});
  }
  plan.sort((a, b) => a.at - b.at);
}

function enter(r) {                                                    // началась новая минута записи: табло и статистика — её начала
  entered = r.i;
  if (r.state) { S = r.state; shown = JSON.parse(JSON.stringify(S)); renderBoard(); }
}
function score(sc) { for (const st of [S, shown]) if (st) { st.teams[0].score = sc[0]; st.teams[1].score = sc[1]; } renderBoard(); }

function act(e, late, r) {                                             // метка записи: late — страницу сворачивали, показывать поздно
  const [, kind, t, s, a, b, c, d] = e, now = performance.now(), k = key(t, s);
  if (kind === 'own') { holder = t < 0 ? null : k; return; }
  if (kind === 'goal') score(b);
  if (kind === 'w' && t === 'final') { done = true; if (shown) shown.phase = S.phase = 'final'; renderBoard(); label('Финальный свисток', 2600); if (!late) whistle(true); sendFinal(); return; }
  if (late) return;
  if (kind === 'wind') { if (a === 'throw') setPose(t, s, 'throw', b * 50 + 260); }
  else if (kind === 'kick') {
    holder = null;
    const tx = CX + b * 100 * U, ty = CY + c * 100 * U, dist = Math.hypot(tx - ball.x, ty - ball.y);
    Object.assign(ball, {fx: ball.x, fy: ball.y, tx, ty, t0: now, d: Math.max(120, dist / Math.max(20, d * 100 * U * .9) * 1000), kind: a === 'shot' ? 'power' : 'pass', recv: null});
    if (a !== 'throw') kick();
    if (a === 'shot') { SIM.shots = (SIM.shots || 0) + 1; }
  } else if (kind === 'feint') { const p = players[k]; if (p) p.feint = {dir: a, until: now + 500};      // обводка: показал в одну сторону, рывок — в другую
  } else if (kind === 'dive') { const p = players[k]; if (p) p.diveIn = Math.max(.15, ((c || 12) - 3) / HZ); setPose(t, s, 'dive', 900, a); }
  else if (kind === 'save') { if (a !== 'slip') { label(a === 'catch' ? '🧤 Поймал' : '🧤 Отбил', 1300); roarSoft(); } }
  else if (kind === 'post') { label(t === 'bar' ? '🥅 Перекладина!' : '🥅 Штанга!', 1500); kick(); roarSoft(); }
  else if (kind === 'plan') label(`🧠 «${(S && S.teams[t] || {}).name || ''}»: ${e[3]}, ${e[4]}`, 2600);      // менеджер сменил тактику
  else if (kind === 'wide') label('Мимо', 1300);
  else if (kind === 'block') { label('Удар заблокирован', 1100); kick(); }
  else if (kind === 'head') kick();
  else if (kind === 'out') label({corner: '🚩 Угловой', throw: 'Аут', goalkick: 'Удар от ворот'}[a] || '', 1300);
  else if (kind === 'w') { whistle(t === 'half'); if (t === 'half') label('Перерыв', 2600); celeb = null; }
  else if (kind === 'goal') {
    // [n,'goal',t,s,by,score,own,x,z,команда забившего]
    const own = c, ht = e[9], hk = key(ht, s), p = players[hk], g = goalOf(t);
    netHit = {x: CX + d * 100 * U, y: g.y + (t === 0 ? -10 : 10), t0: now, t};
    goalFlash(t, (p ? '№' + p.n + ' ' + p.nm : '') + (own ? ' (в свои ворота)' : '') + ' · ' + b[0] + ':' + b[1]);
    if (!own) scorerPlate({t, s, by: a === null ? undefined : a, score: b});
    jump = {t, until: now + 4200, big: true}; whistle(true);
    celeb = {t, k: own ? null : hk, t0: now};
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
function at4(r, row, j) {                                               // четыре точки вокруг: на стыке кусков — из соседнего
  const a = r.P[row], prev = recs.find(q => q.i === r.i - 1), next = recs.find(q => q.i === r.i + 1), n = a[0].length - 1;
  const pick = (c, i) => i < 0 ? (prev ? prev.P[row][c][prev.P[row][c].length - 2] : 2 * a[c][0] - a[c][1])
    : i > n ? (next && next.P[row][c].length > 1 ? next.P[row][c][1] : 2 * a[c][n] - a[c][n - 1]) : a[c][i];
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
    if (!last.end) { if (!wait) { wait = true; SIM.stalls = (SIM.stalls || 0) + 1; note('Ждём продолжение матча…'); } off = (end - .001) * 1000 - now; }
  } else if (wait) { wait = false; note(''); }
  while (recs.length > 2 && recs[1].t0 + recs[1].n / HZ < t) recs.shift();
  const r = recs.find(q => t < q.t0 + q.n / HZ) || last;
  if (entered !== r.i) enter(r);
  while (plan.length && plan[0].at <= t) { const q = plan.shift(), late = t - q.at > .6; if (q.run) { if (!late) q.run(); } else act(q.e, late, q.r); }
  SIM.at = t;                                                          // какая секунда записи на экране сейчас
  const f = Math.max(0, (t - r.t0) * HZ), i = Math.min(r.n - 1, Math.floor(f)), u = Math.min(1, f - i), B = r.B;
  const jump3 = Math.hypot(B[0][i + 1] - B[0][i], B[1][i + 1] - B[1][i]) > 220, bu = jump3 ? 1 : u;       // подали другой мяч — не летит через поле
  ball.x = CX + (B[0][i] + (B[0][i + 1] - B[0][i]) * bu) * U; ball.y = CY + (B[1][i] + (B[1][i + 1] - B[1][i]) * bu) * U;
  ball.h = Math.max(0, (jump3 ? B[2][i + 1] : heightAt(B[2], i, u)) / 100 * HU); ball.sox = ball.soy = 0; ball.gt = 0;
  const g = f / r.every, j = Math.min(r.P[0][0].length - 2, Math.floor(g)), v = Math.min(1, g - j), per = HZ / r.every;
  r.P.forEach((row, n) => {
    const [X, Y] = at4(r, n, j), x = CX + cr(...X, v) * U, y = CY + cr(...Y, v) * U, vx = crd(...X, v) * U * per, vy = crd(...Y, v) * U * per;
    const h = (row[2][j] + (row[2][j + 1] - row[2][j]) * v) * Math.PI / 128;
    if (n === r.k.length) { Object.assign(ref, {x, y, ux: vx, uy: vy, face: {a: h, until: now + 1e6}}); return; }
    const p = players[key(...r.k[n])]; if (!p) return;
    p.x = x; p.y = y; p.vx = vx / 60; p.vy = vy / 60; p.ux = vx; p.uy = vy; p.ang = Math.atan2(Math.sin(h), Math.cos(h)); p.angAt = now;
    p.face = {a: p.ang, until: now + 1e6}; p.enter = false;
  });
  { const p = holder && players[holder]; SIM.carry = p && Math.hypot(p.x - ball.x, p.y - ball.y) < 16 && (p.gk && ball.h > 1.2 || ball.h > 10) ? holder : null; }
  if (holder && ball.h > 10) { const p = players[holder]; if (p && !(p.pose && now < p.pose.until && p.pose.k !== 'carry')) pose(p, 'carry', 160); }
  if (celeb) {                                                          // радость и досада — только позы, бегут игроки по записи
    const age = now - celeb.t0;
    if (age > 4600) celeb = null;
    else for (const p of Object.values(players)) {
      const sp = Math.hypot(p.ux, p.uy) * .0456, busy = p.pose && now < p.pose.until;
      if (busy || p.gk && p.t === celeb.t) continue;
      if (p.t === celeb.t && age > 350) pose(p, key(p.t, p.s) === celeb.k && sp > 2.5 ? 'plane' : 'cele', 500);
      else if (p.t !== celeb.t && age > 500 && sp < 2) pose(p, (p.s + p.t) % 3 ? 'hips' : 'headh', 1200);
    }
  }
};

SIM.msg = m => {
  const now = performance.now(), full = !!m.full;
  if (full && m.id !== SIM.id) { recs.length = 0; plan = []; for (const k in touch) delete touch[k]; for (const k in body) delete body[k]; off = null; entered = -1; done = false; holder = null; }
  SIM.id = m.id;
  if (!SIM.on) {                                                        // вошли: сцена переходит на запись целиком
    SIM.on = true; queue = []; step = null; focus = {}; crowd = null; restart = null; throwIn = null; pendingKick = null; replay = null;
    S = m.recs[0].state; shown = JSON.parse(JSON.stringify(S)); syncLineup(S); renderBoard(); note('');
    document.body.classList.add('sim'); label('🧪 Живая симуляция · этап 5', 3000);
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
  if (full) { const t = T(now); plan = plan.filter(q => { if (q.at >= t - .2) return true; if (q.e) act(q.e, true, q.r); return false; }); }
};
SIM.info = () => ({t: off === null ? null : T(performance.now()), have: recs.map(r => r.i), entered, stalls: SIM.stalls || 0, plan: plan.length, done, at: SIM.at});
for (const m of SIM.q.splice(0)) SIM.msg(m);
})();
