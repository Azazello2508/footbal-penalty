/* Шаг 3: форма для 3D-игроков — рисуется в браузере на холсте и накладывается на модель без пересборки.

   Модель (студия/build_kit_step3.py) несёт второй слой UV «kit» (glTF TEXCOORD_1 → атрибут uv1): каждая точка тела
   указывает место на «выкройке» — раскладка KIT_LAYOUT (= LAYOUT в build_kit_step3.py, менять только вместе).
   Здесь: drawKit(холст, комплект, {номер, фамилия, эмблема}) рисует выкройку (цвета, узор, ворот, манжеты, номер,
   фамилия, эмблема), applyKit(модель, текстура) — подмешивает её к коже в шейдере MeshStandardMaterial
   (альфа холста: 0 — кожа, 1 — ткань). Сменить форму или номер = перерисовать холст.

   Данные формы — как в игре (kit3d_game.js из app/kits.py): {s, sh, p, c2, so, co, gk}; недостающее — как в витрине
   формы Mini App (kitCard): c2 — контраст к футболке, co — темнее футболки (однотонная) или c2, so — чуть темнее шорт.
   Вратарь — как kits.keeper + kitGk. Узоры — все 10 из игры: plain, stripes, hoops, halves, sleeves, sash, quarters,
   chevron, fade, camo. Эмблема — crestSvg игры (тот же рисунок). Свечение уровня «Живая» (gl) — не сделано. */

export const KIT_LAYOUT = {
  PAD: 0.012, U_SPAN: 1.1, TORSO_V: [-0.15, 1.25],
  torso: [0, 0, 0.64, 0.5], armL: [0.64, 0, 1, 0.25], armR: [0.64, 0.25, 1, 0.5], legL: [0, 0.5, 0.45, 1], legR: [0.45, 0.5, 0.9, 1],
  SW_X: [0.9, 1], SWATCHES: ['collar', 'cuff', 'shirt_hem', 'shorts_hem', 'socks', 'none'], SW_Y0: 0.5,
};
const LY = KIT_LAYOUT;
// метры → доли холста (средний игрок 1,8 м): торс — окружность ~0,95 м, высота футболки ~0,54 м; бедро — ~0,52 м × ~0,62 м
const M_TORSO = [(0.64 - 2 * LY.PAD) / LY.U_SPAN / 0.95, (0.5 - 2 * LY.PAD) / 1.4 / 0.54];
const M_LEG = [(0.45 - 2 * LY.PAD) / LY.U_SPAN / 0.52, (0.5 - 2 * LY.PAD) * 0.38 / 0.62];

const hexN = h => parseInt(h.slice(1), 16);
const rgb = h => { const n = hexN(h); return [n >> 16, (n >> 8) & 255, n & 255]; };
export const dist = (a, b) => { const x = rgb(a), y = rgb(b); return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]); };
export function mix(h, t) {      // как crestMix игры: t > 0 — светлее, t < 0 — темнее
  const n = hexN(h), k = Math.abs(t), to = t > 0 ? 255 : 0;
  return '#' + [n >> 16, (n >> 8) & 255, n & 255].map(v => Math.round(v + (to - v) * k).toString(16).padStart(2, '0')).join('');
}
const dark = h => { const [r, g, b] = rgb(h); return (r * 299 + g * 587 + b * 114) / 1000 < 150; };
const ink = h => { const [r, g, b] = rgb(h); return 0.299 * r + 0.587 * g + 0.114 * b > 170 ? '#0f172a' : '#fff'; };   // = ink() игры

/* полный комплект (как kitCard игры) */
export function resolveKit(x) {
  const s = x.s, sh = x.sh || s, p = x.p || 'plain', lt = !dark(s), c2 = x.c2 || (lt ? '#111827' : '#f8fafc');
  const co = x.co || (p === 'plain' ? mix(s, lt ? -0.55 : -0.45) : c2), so = x.so || mix(sh, -0.08);
  return {s, sh, p, c2, co, so, plainCo: !x.co && p === 'plain'};
}
/* вратарь: своя форма клуба, если не сливается с полевыми обеих команд; иначе яркий цвет (app/kits.py keeper) */
export function keeperKit(own, other, gkAuto) {
  const field = [own.s, own.c2, other.s, other.c2].filter(Boolean);
  let c0, c1;
  if (own.gk && !field.some(c => dist(own.gk[0], c) < 90)) [c0, c1] = own.gk;
  else {
    c0 = gkAuto.find(c => field.every(u => dist(c, u) >= 120)) ||
      gkAuto.reduce((a, c) => Math.min(...field.map(u => dist(c, u))) > Math.min(...field.map(u => dist(a, u))) ? c : a);
    c1 = '#111827';
  }
  return {s: c0, sh: c1, so: c0, co: mix(c0, -0.45)};        // = kitGk игры
}
/* форма гостей на матч (app/kits.py match_kits без финала): выездная → домашняя → третья, первая не «совпавшая» */
export function matchKits(H, A, close = 70) {
  const hk = H.home;
  for (const w of ['away', 'home', 'third']) if (A[w] && dist(A[w].s, hk.s) >= close) return [hk, A[w], w];
  const neutral = dist(hk.s, '#f8fafc') < close ? '#111827' : '#f8fafc';
  return [hk, {s: neutral, sh: neutral === '#f8fafc' ? '#111827' : '#f8fafc'}, 'neutral'];
}

/* ---------------- рисование выкройки ---------------- */
function rect(name) { const [x0, y0, x1, y1] = LY[name]; return [x0 + LY.PAD, y0 + LY.PAD, x1 - x0 - 2 * LY.PAD, y1 - y0 - 2 * LY.PAD]; }
// координаты панели: u (0…1,1 по окружности), v (по высоте панели) → пиксели; для торса v — в диапазоне TORSO_V
function panel(g, W, name, fn) {
  const [x, y, w, h] = rect(name), torso = name === 'torso';
  const vy = v => torso ? (v - LY.TORSO_V[0]) / (LY.TORSO_V[1] - LY.TORSO_V[0]) : v;
  g.save();
  g.beginPath(); g.rect(x * W, y * W, w * W, h * W); g.clip();
  for (const off of [-1, 0, 1]) {            // повтор по окружности: грани на разрезе (u > 1) видят начало
    const P = (u, v) => [(x + (u + off) / LY.U_SPAN * w) * W, (y + vy(v) * h) * W];
    fn(P, off, {x, y, w, h, vy});
  }
  g.restore();
}
function poly(g, P, pts, fill) { g.beginPath(); pts.forEach(([u, v], i) => { const [a, b] = P(u, v); i ? g.lineTo(a, b) : g.moveTo(a, b); }); g.closePath(); g.fillStyle = fill; g.fill(); }
const band = (g, P, u0, u1, v0, v1, fill) => poly(g, P, [[u0, v0], [u1, v0], [u1, v1], [u0, v1]], fill);
function camoBlobs() {        // как kitCard: рваные пятна трёх тонов (тот же генератор, seed 7)
  let rnd = 7; const rn = () => (rnd = rnd * 16807 % 2147483647) / 2147483647, out = [];
  for (let i = 0; i < 46; i++) {
    const cx = rn(), cy = rn(), r = 0.03 + rn() * 0.045, a0 = rn() * 6, pts = [];
    for (let k = 0; k < 11; k++) { const a = a0 + k / 11 * 6.283, q = r * (0.3 + rn()); pts.push([cx + Math.cos(a) * q * 0.9, cy + Math.sin(a) * q * 1.6]); }
    out.push([pts, i % 3]);
  }
  return out;
}
const CAMO = camoBlobs();

// узор на ткани торса/рукава: zone 'torso' | 'armL' | 'armR'; v в 0…1 — от ворота (плеча) до низа футболки (края рукава)
function pattern(g, P, k, zone, v0, v1) {
  const p = k.p, c2 = k.c2, arm = zone !== 'torso', L = zone === 'armL';
  const V = t => v0 + (v1 - v0) * t;
  if (p === 'stripes') { const n = arm ? 4 : 12; for (let i = -1; i <= n + 1; i++) { const c = (arm ? 0.25 : 0.25) + i / n; band(g, P, c - 0.5 / n / 2, c + 0.5 / n / 2, v0, v1, c2); } }
  else if (p === 'hoops') { for (let i = 0; i < 8; i++) { const a = 0.114 + 0.152 * i; band(g, P, -0.1, 1.2, V(a), V(a + 0.076), c2); } }
  else if (p === 'halves') { if (!arm) band(g, P, 0.25, 0.75, v0, v1, c2); else if (L) band(g, P, -0.1, 1.2, v0, v1, c2); }
  else if (p === 'quarters') {
    if (!arm) { band(g, P, 0.25, 0.75, v0, V(0.5), c2); band(g, P, -0.25, 0.25, V(0.5), v1, c2); band(g, P, 0.75, 1.25, V(0.5), v1, c2); }
    else if (L) band(g, P, -0.1, 1.2, v0, v1, c2);
  }
  else if (p === 'sleeves') { if (arm) band(g, P, -0.1, 1.2, v0, v1, c2); }
  else if (p === 'sash') {      // лента от правого плеча к левому бедру, вокруг тела (спереди и сзади)
    if (!arm) { const w = 0.055;
      poly(g, P, [[0.12 - w, V(-0.02)], [0.12 + w, V(-0.02)], [0.41 + w, V(1.02)], [0.41 - w, V(1.02)]], c2);
      poly(g, P, [[0.88 - w, V(-0.02)], [0.88 + w, V(-0.02)], [0.59 + w, V(1.02)], [0.59 - w, V(1.02)]], c2); }
  }
  else if (p === 'chevron') {
    if (!arm) for (const c of [0.25, 0.75]) poly(g, P, [[c - 0.15, V(0.2)], [c, V(0.45)], [c + 0.15, V(0.2)], [c + 0.15, V(0.33)], [c, V(0.58)], [c - 0.15, V(0.33)]], c2);
  }
  else if (p === 'fade') {
    const [, ya] = P(0, V(0.25)), [, yb] = P(0, V(0.95)), gr = g.createLinearGradient(0, ya, 0, yb);
    gr.addColorStop(0, hexA(c2, 0)); gr.addColorStop(1, c2);
    if (!arm) { const [xa, y0] = P(-0.1, v0), [xb, y1] = P(1.2, v1); g.fillStyle = gr; g.fillRect(xa, y0, xb - xa, y1 - y0); }
  }
  else if (p === 'camo') {
    const tones = [c2, mix(k.s, dark(k.s) ? 0.2 : -0.28), mix(c2, dark(k.s) ? -0.35 : 0.3)];
    for (const [pts, t] of CAMO) poly(g, P, pts.map(([u, v]) => [u, V(v)]), tones[t]);
  }
}
function hexA(h, a) { const [r, g, b] = rgb(h); return `rgba(${r},${g},${b},${a})`; }

// текст в метрах: центр (u, v) панели, высота букв hm (м); scale — пиксели на метр по осям
function textAt(g, P, u, v, txt, hm, kxy, W, fill, stroke, opts = {}) {
  // шрифт задаём в пикселях (крошечный кегль с масштабом браузеры рисуют чужим шрифтом); по горизонтали — поправка kx/ky
  const [x, y] = P(u, v), py = kxy[1] * W, f = py;      // f — пикселей на метр по высоте
  g.save(); g.translate(x, y); g.scale(kxy[0] / kxy[1], 1);
  const font = h => `900 ${(h * f).toFixed(1)}px "Arial Black", "Arial", sans-serif`;
  g.font = font(hm); g.textAlign = 'center'; g.textBaseline = 'middle';
  let sp = (opts.spacing || 0) * hm * f;
  const tw = g.measureText(txt).width + sp * Math.max(0, [...txt].length - 1), maxw = (opts.maxw || 1e9) * f;
  if (tw > maxw) {
    if (opts.arc) { hm *= maxw / tw; sp *= maxw / tw; g.font = font(hm); }     // дуга: мельче шрифт (сжатие ломало бы дугу)
    else g.scale(maxw / tw, 1);
  }
  const draw = (ch, X, Y) => {
    if (stroke) { g.lineWidth = hm * f * (opts.arc ? 0.16 : 0.09); g.strokeStyle = stroke; g.lineJoin = 'round'; g.strokeText(ch, X, Y); }
    g.fillStyle = fill; g.fillText(ch, X, Y);
  };
  if (opts.arc) {         // фамилия дугой: буквы по окружности радиуса arc (м)
    const R = opts.arc * f, chars = [...txt], ws = chars.map(c => g.measureText(c).width + sp), tot = ws.reduce((a, b) => a + b, 0) - sp;
    let a = -tot / 2 / R;
    for (let i = 0; i < chars.length; i++) {
      const ac = a + (ws[i] - sp) / 2 / R;
      g.save(); g.translate(Math.sin(ac) * R, R - Math.cos(ac) * R); g.rotate(ac); draw(chars[i], 0, 0); g.restore();
      a += ws[i] / R;
    }
  } else draw(txt, 0, hm * f * 0.04);
  g.restore();
}

const CREST_CACHE = new Map();
export function crestImage(c) {      // эмблема игры (crestSvg) → картинка для холста
  const key = JSON.stringify(c);
  if (CREST_CACHE.has(key)) return CREST_CACHE.get(key);
  const pr = new Promise(res => {
    let svg = window.crestSvg ? window.crestSvg(c) : '';
    if (!svg) return res(null);
    svg = svg.replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="240" ');
    const img = new Image();
    img.onload = () => res(img); img.onerror = () => res(null);
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  });
  CREST_CACHE.set(key, pr);
  return pr;
}

/* Рисует выкройку на холсте cv (квадрат). x — комплект игры, o: {number, name, crest (Image|null), gk} */
export function drawKit(cv, x, o = {}) {
  const W = cv.width, g = cv.getContext('2d'), k = resolveKit(x);
  g.clearRect(0, 0, W, W);
  // номер: контраст к футболке; на узоре, где второй цвет сливается с номером (белые обручи под белым номером), — к узору
  let nfill = ink(k.s);
  if (k.p !== 'plain' && dist(nfill === '#fff' ? '#ffffff' : nfill, k.c2) < 150) nfill = ink(k.c2);
  const nstroke = nfill === '#fff' ? 'rgba(0,0,0,.6)' : 'rgba(255,255,255,.85)';
  // торс: v<0 — кожа (прозрачно), 0…1 — футболка, >1 — шорты под ней
  panel(g, W, 'torso', (P, off) => {
    band(g, P, -0.1, 1.2, 1.0, 1.3, k.sh);
    band(g, P, -0.1, 1.2, 0, 1.0, k.s);
    pattern(g, P, k, 'torso', 0, 1);
    // ткань: лёгкая тень к бокам (под мышками) и складки — чуть темнее, чтобы не было «плоско»
    for (const c of [0, 0.5, 1]) { const [xa] = P(c - 0.06, 0), [xb] = P(c + 0.06, 0), [, y0] = P(0, 0), [, y1] = P(0, 1);
      const gr = g.createLinearGradient(xa, 0, xb, 0); gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(0.5, 'rgba(0,0,0,.14)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = gr; g.fillRect(xa, y0, xb - xa, y1 - y0); }
    band(g, P, -0.1, 1.2, 0, 0.035, k.co);                     // окантовка ворота
    band(g, P, -0.1, 1.2, 0.975, 1.0, mix(k.s, -0.18));         // подгиб низа
    if (off !== 0) return;
    // спина: фамилия дугой и номер; грудь: эмблема слева (у игрока), номер по центру; номер — с обводкой
    if (o.name) textAt(g, P, 0.75, 0.13, String(o.name).toUpperCase(), 0.052, M_TORSO, W, nfill, nstroke, {arc: 0.75, spacing: 0.12, maxw: 0.30});
    if (o.number != null) {
      textAt(g, P, 0.75, 0.45, String(o.number), 0.23, M_TORSO, W, nfill, nstroke, {maxw: 0.27});
      textAt(g, P, 0.25, 0.47, String(o.number), 0.075, M_TORSO, W, nfill, nstroke, {maxw: 0.11});
    }
    if (o.crest) {
      const [cx, cy] = P(0.32, 0.18), w = 0.11 * M_TORSO[0] * W, h = 0.11 * 1.2 * M_TORSO[1] * W;      // эмблема 11 см (до 02.12.2026 — 8,5: на общих планах терялась)
      g.drawImage(o.crest, cx - w / 2, cy - h / 2, w, h);
    }
  });
  // рукава: 0…0,70 — рукав (у плеча — 0), 0,64…0,70 — манжета, дальше — кожа
  for (const name of ['armL', 'armR']) panel(g, W, name, P => {
    band(g, P, -0.1, 1.2, 0, 0.70, k.s);
    pattern(g, P, k, name, 0.0, 0.70);
    band(g, P, -0.1, 1.2, 0.64, 0.70, k.co);
  });
  // ноги: 0…0,40 — шорты, 0,40…0,56 — колено (кожа), 0,56…0,98 — гетры (сверху — полоса отделки)
  for (const name of ['legL', 'legR']) panel(g, W, name, (P, off) => {
    band(g, P, -0.1, 1.2, 0, 0.40, k.sh);
    if (k.p !== 'plain' || !k.plainCo) band(g, P, 0.48, 0.52, 0.04, 0.40, k.p !== 'plain' ? k.c2 : k.co);   // лампас снаружи
    band(g, P, -0.1, 1.2, 0.375, 0.40, mix(k.sh, -0.15));
    band(g, P, -0.1, 1.2, 0.56, 1.0, k.so);
    band(g, P, -0.1, 1.2, 0.585, 0.625, k.so === k.co ? (dark(k.so) ? '#f8fafc' : '#111827') : k.co);
    if (off === 0 && name === 'legL' && o.number != null)
      textAt(g, P, 0.25, 0.30, String(o.number), 0.06, M_LEG, W, ink(k.sh), ink(k.sh) === '#fff' ? 'rgba(0,0,0,.5)' : 'rgba(255,255,255,.6)', {maxw: 0.12});
  });
  // плашки: ворот, манжеты, низ футболки, низ шорт, гетры (кромки и верх бутс), «прозрачно»
  const sw = {collar: k.co, cuff: k.co, shirt_hem: mix(k.s, -0.12), shorts_hem: mix(k.sh, -0.12), socks: k.so, none: null};
  LY.SWATCHES.forEach((n, i) => {
    if (!sw[n]) return;
    const h = 0.5 / LY.SWATCHES.length;
    g.fillStyle = sw[n]; g.fillRect(LY.SW_X[0] * W, (LY.SW_Y0 + i * h) * W, (LY.SW_X[1] - LY.SW_X[0]) * W, h * W);
  });
  return cv;
}

/* ---------------- материал: кожа + ткань из холста ---------------- */
export function kitTexture(THREE, cv, renderer) {
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace; t.flipY = false; t.premultiplyAlpha = true;
  t.anisotropy = Math.min(4, renderer ? renderer.capabilities.getMaxAnisotropy() : 1);
  return t;
}
/* Подключает текстуру формы ко всем мешам модели, у которых есть UV «kit» (uv1). Материалы клонируются (у каждого
   игрока своя форма), программа шейдера общая. Возвращает число подключённых материалов. */
export function applyKit(root, tex) {
  let n = 0;
  root.traverse(o => {
    if (!o.isMesh) return;
    const ga = o.geometry.attributes;
    if (!ga.kitUv) { if (!ga.uv1) return; o.geometry.setAttribute('kitUv', ga.uv1); }
    const list = Array.isArray(o.material) ? o.material : [o.material];
    const out = list.map(m => {
      if (m.userData.kitU) { m.userData.kitU.value = tex; return m; }
      const c = m.clone(), U = {value: tex};
      c.userData.kitU = U;
      c.onBeforeCompile = sh => {
        sh.uniforms.kitMap = U;
        sh.vertexShader = sh.vertexShader.replace('#include <uv_pars_vertex>', '#include <uv_pars_vertex>\nattribute vec2 kitUv;\nvarying vec2 vKitUv;')
          .replace('#include <uv_vertex>', '#include <uv_vertex>\nvKitUv = kitUv;');
        sh.fragmentShader = sh.fragmentShader.replace('#include <uv_pars_fragment>', '#include <uv_pars_fragment>\nuniform sampler2D kitMap;\nvarying vec2 vKitUv;')
          .replace('#include <map_fragment>', '#include <map_fragment>\nvec4 kitC = texture2D(kitMap, vKitUv);\ndiffuseColor.rgb = diffuseColor.rgb * (1.0 - kitC.a) + kitC.rgb;')
          .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.8, kitC.a);');
      };
      c.customProgramCacheKey = () => 'kit3d';
      n++;
      return c;
    });
    o.material = Array.isArray(o.material) ? out : out[0];
  });
  return n;
}
