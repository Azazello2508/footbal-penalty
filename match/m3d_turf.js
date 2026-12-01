/* Шаг 6н (ПРОБА, ждёт выбора владельца): более живой газон 3D-матча. Включается только адресом ?turf=1|2|3,
   без параметра m3d_stadium.js этот файл даже не загружает — кадр прежний. В сцене пенальти (C.noGrassPhoto) не используется.
   1 «мягкий»  — приглушённый цвет с оттенками и крупными пятнами (всё нарисовано один раз на холсте), вытоптанные места
                 у ворот, на точках, в центре и на дорожках боковых судей, «покрашенные» линии (краска пятнами, мягкий край),
                 полосы стрижки в шейдере: мягкий край и яркость от направления взгляда (полоса — наклон травы, как на настоящем поле).
   2 «стадион» — то же + свет: днём тень от крыши трибуны на поле (считается в шейдере по положению солнца, без карты теней),
                 на закате — тёплая полоса солнца и холодная тень, ночью — пятна прожекторов и тёмная кромка за линиями;
                 мягкое затенение под игроками, ночью — перекрёстные тени от четырёх мачт (одна отрисовка на всех);
                 погода: дождь — темнее и лужицы блестят, снег — тонкий слой, вытоптанные места чище, туман/пасмурно — тень мягче.
   3 «реалистичный» — то же + фактура травы вблизи (фото газона и рельеф травинок сильнее у камеры и плавно гаснут к 30 м —
                 дальний план гладкий, без ряби), трава светится на просвет, если смотреть против низкого солнца или прожектора.
   Ступени качества: на «облегчённом» (tier 1) — без фактуры вблизи, без свечения и без перекрёстных теней (затенение под игроками остаётся). */

function rng(seed) { let s = seed; return () => (s = (s * 16807) % 2147483647) / 2147483647; }

/* холст газона: цвет, пятна, вытоптанное, разметка (геометрия разметки — как в m3d_stadium.js) */
export function pitchTex(G) {
  const {canvasTex, PWm, PLm, PX0, PZ0, PPM, HXL, HZL, K, Z3, sky, level} = G;
  const R = rng(4242);
  const X = x => (x - PX0) * PPM, Z = z => (z - PZ0) * PPM;
  const tex = canvasTex(PWm * PPM, PLm * PPM, (g, w, h) => {
    // основа: приглушённая жёлто-зелёная трава (было — ровный яркий #188a42)
    g.fillStyle = sky === 'snow' ? '#56805a' : '#3e8639'; g.fillRect(0, 0, w, h);
    const blob = (x, y, r, c, a) => { const rg = g.createRadialGradient(x, y, 0, x, y, r); rg.addColorStop(0, `rgba(${c},${a})`); rg.addColorStop(1, `rgba(${c},0)`); g.fillStyle = rg; g.fillRect(x - r, y - r, 2 * r, 2 * r); };
    // крупные пятна: суше/желтее и гуще/темнее, 2–8 м
    for (let i = 0; i < 170; i++) { const d = R() < .5; blob(R() * w, R() * h, (2 + R() * 6) * PPM, d ? '18,52,22' : '140,150,62', d ? .07 + R() * .06 : .04 + R() * .04); }
    // средние, 0,4–1,5 м
    for (let i = 0; i < 700; i++) { const d = R() < .5; blob(R() * w, R() * h, (.4 + R() * 1.1) * PPM, d ? '20,55,25' : '160,160,70', .03 + R() * .04); }
    // вытоптанное: земля и сухая трава, с крапом (не ровное пятно)
    const wear = (x, z, rx, rz, a, n) => {
      g.save(); g.translate(X(x), Z(z)); g.scale(rx * PPM, rz * PPM);
      const rg = g.createRadialGradient(0, 0, 0, 0, 0, 1); rg.addColorStop(0, `rgba(128,108,64,${a})`); rg.addColorStop(.55, `rgba(118,112,66,${a * .55})`); rg.addColorStop(1, 'rgba(118,112,66,0)');
      g.fillStyle = rg; g.beginPath(); g.arc(0, 0, 1, 0, 7); g.fill(); g.restore();
      for (let i = 0; i < (n || 0); i++) {                       // крап: комочки земли и проплешины
        const an = R() * 6.283, rr = Math.sqrt(R()) * .9, px = X(x + Math.cos(an) * rr * rx), pz = Z(z + Math.sin(an) * rr * rz), s = 1 + R() * 3.5;
        g.fillStyle = R() < .6 ? `rgba(110,88,52,${(.25 + R() * .35) * a * 1.4})` : `rgba(160,150,80,${(.2 + R() * .3) * a * 1.4})`;
        g.beginPath(); g.ellipse(px, pz, s, s * (.5 + R() * .7), R() * 3, 0, 7); g.fill();
      }
    };
    for (const s of [-1, 1]) {
      const z0 = s * HZL;
      wear(0, z0 - s * .5, 2.6, 1.1, .55, 900);                // вратарская площадь у линии ворот — почти земля
      wear(0, z0 - s * 1.9, 1.7, 1.4, .3, 260);
      wear(0, z0 - s * 92 * K, .6, .5, .45, 90);               // точка пенальти
      wear(0, z0 - s * 4.2, 1.1, 2.6, .14, 120);               // дорожка от точки к воротам
      for (const sx of [-1, 1]) wear(sx * (HXL - .4), z0 - s * .4, .7, .6, .22, 40);   // углы (подача углового)
      wear(s * (HXL + 1.1), s * HZL * .5, .45, HZL * .55, .22, 300);                   // дорожка бокового судьи (каждый — своя половина)
    }
    wear(0, 0, .9, .7, .3, 120);                                  // центр (разводка)
    for (let i = 0; i < 70; i++) { const zz = (R() - .5) * 1.6 * HZL; wear((R() - .5) * 1.7 * HXL, zz, .15 + R() * .35, .12 + R() * .3, .1 + .1 * (1 - Math.abs(zz) / HZL), 6); }
    // разметка — на отдельном слое: краска пятнами (трава проглядывает), чуть мягкий край, не идеально белая
    const lc = document.createElement('canvas'); lc.width = w; lc.height = h; const l = lc.getContext('2d');
    l.strokeStyle = 'rgb(238,240,228)'; l.fillStyle = 'rgb(238,240,228)'; l.lineWidth = .12 * PPM; l.lineCap = 'round';
    const seg = (x0, z0, x1, z1) => {                             // прямая — кусками с едва заметным сдвигом (рука, а не линейка)
      const n = Math.max(1, Math.round(Math.hypot(x1 - x0, z1 - z0) / 1.5)); l.beginPath();
      for (let i = 0; i <= n; i++) { const t = i / n, j = i && i < n ? (R() - .5) * .025 : 0; const x = x0 + (x1 - x0) * t + (z1 !== z0 ? j : 0), z = z0 + (z1 - z0) * t + (x1 !== x0 ? j : 0); i ? l.lineTo(X(x), Z(z)) : l.moveTo(X(x), Z(z)); }
      l.stroke(); };
    const rect = (x0, z0, x1, z1) => { seg(x0, z0, x1, z0); seg(x1, z0, x1, z1); seg(x1, z1, x0, z1); seg(x0, z1, x0, z0); };
    rect(-HXL, -HZL, HXL, HZL); seg(-HXL, 0, HXL, 0);
    l.beginPath(); l.arc(X(0), Z(0), 68 * K * PPM, 0, 7); l.stroke();
    l.beginPath(); l.arc(X(0), Z(0), .18 * PPM, 0, 7); l.fill();
    for (const s of [-1, 1]) {
      const z0 = s * HZL, box = (w2, d) => rect(-w2 / 2, z0, w2 / 2, z0 - s * d);
      box(300 * K, 120 * K); box(140 * K, 42 * K);
      const sp = z0 - s * 92 * K; l.beginPath(); l.arc(X(0), Z(sp), .14 * PPM, 0, 7); l.fill();
      l.beginPath(); l.arc(X(0), Z(sp), 62 * K * PPM, s > 0 ? 1.22 * Math.PI : .22 * Math.PI, s > 0 ? 1.78 * Math.PI : .78 * Math.PI); l.stroke();
      for (const sx of [-1, 1]) { l.beginPath(); l.arc(X(sx * HXL), Z(z0), 10 * K * PPM, 0, 7); l.stroke(); }
    }
    l.setLineDash([.4 * PPM, .3 * PPM]); l.lineWidth = .06 * PPM;
    for (const [a, b] of (typeof DUGOUT !== 'undefined' ? DUGOUT : [])) l.strokeRect(X(-HXL - 2.2), Z(Z3(a) - .3), 1.9 * PPM, (Z3(b) - Z3(a) + .6) * PPM);
    l.setLineDash([]);
    // краска пятнами: маска из точек вычитается из слоя линий (одна заливка узором)
    const pc = document.createElement('canvas'); pc.width = pc.height = 61; const pg = pc.getContext('2d');
    for (let i = 0; i < 260; i++) { pg.fillStyle = `rgba(0,0,0,${.15 + R() * .45})`; pg.fillRect(Math.floor(R() * 61), Math.floor(R() * 61), 1 + (R() < .3), 1 + (R() < .3)); }
    l.globalCompositeOperation = 'destination-out'; l.fillStyle = l.createPattern(pc, 'repeat'); l.fillRect(0, 0, w, h); l.globalCompositeOperation = 'source-over';
    g.save(); g.shadowColor = 'rgba(235,238,225,.45)'; g.shadowBlur = 2.5; g.globalAlpha = .9; g.drawImage(lc, 0, 0); g.restore();
  });
  // маска вытоптанного (для снега и луж) — маленький холст 4 точки/м, тот же порядок координат, что у газона
  const mask = canvasTex(Math.round(PWm * 4), Math.round(PLm * 4), (g, w, h) => {
    g.fillStyle = '#000'; g.fillRect(0, 0, w, h); const q = 4, MX = x => (x - PX0) * q, MZ = z => (z - PZ0) * q;
    const e = (x, z, rx, rz, a) => { g.save(); g.translate(MX(x), MZ(z)); g.scale(rx * q, rz * q); const rg = g.createRadialGradient(0, 0, 0, 0, 0, 1); rg.addColorStop(0, `rgba(255,0,0,${a})`); rg.addColorStop(1, 'rgba(255,0,0,0)'); g.fillStyle = rg; g.beginPath(); g.arc(0, 0, 1, 0, 7); g.fill(); g.restore(); };
    for (const s of [-1, 1]) { const z0 = s * HZL; e(0, z0 - s * .6, 3, 1.5, 1); e(0, z0 - s * 92 * K, .9, .8, .8); e(0, z0 - s * 4, 2, 4, .45); e(s * (HXL + 1.1), s * HZL * .5, .7, HZL * .6, .6); }
    e(0, 0, 4, 3.4, .5); e(0, 0, 9, 14, .25);                     // середина поля — топчут больше
  });
  return {tex, mask};
}

/* шейдер газона + свет на поле + затенение под игроками */
export function setup(G) {
  const {THREE, scene, camera, pitch, grassMat, GRASS, PWm, PLm, PX0, PZ0, HXL, HZL, light, sky, level, KEYP, ROOF, mask, C} = G;
  const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
  let LV = level;                                                // 1, 2, 3
  const CMP = C.Q && C.Q.get('turfcmp') === '1';                 // для картинок: варианты переключаются на одной странице (__m3.turfSet(0…3))
  const obc0 = grassMat.onBeforeCompile, map1 = grassMat.map;
  const over = sky === 'rain' || sky === 'snow', foggy = sky === 'fog';
  // «солнце» для тени трибуны: тот же азимут, что у основного света (тени игроков), но ниже — тень крыши доходит до поля
  // (настоящее высокое дневное солнце дало бы тень только за бровкой). Днём — почти половина поля в тени, на закате — светлая полоса у восточной бровки.
  const kh = Math.hypot(KEYP.x, KEYP.z) || 1, el = light === 'day' ? 38 : 37, er = el * Math.PI / 180;
  const sun = V3(KEYP.x / kh * Math.cos(er), Math.sin(er), KEYP.z / kh * Math.cos(er));
  const mode = LV < 2 ? 0 : light === 'night' ? 2 : 1;
  const soft = foggy ? .25 : over ? .4 : 1;                       // пасмурно/туман — солнечная тень слабее
  const TU = {
    tM: {value: new THREE.Vector4(1, mode, LV >= 3 ? 1 : 0, 1)}, // x: полосы, y: свет (0 нет, 1 солнце, 2 ночь), z: фактура вблизи, w: качество
    tSun: {value: sun}, tRoof: {value: new THREE.Vector4(ROOF.a, ROOF.b, ROOF.r, ROOF.y)},
    tLit: {value: light === 'dusk' ? V3(1.12, 1.0, .82) : V3(1.04, 1.02, .97)},
    tShade: {value: light === 'dusk' ? V3(.66, .64, .76) : V3(.52, .57, .7)}, tSoft: {value: soft},
    tKey: {value: KEYP.clone().normalize()}, tSheen: {value: light === 'night' ? V3(.22, .24, .26) : light === 'dusk' ? V3(.55, .38, .2) : V3(.3, .32, .2)},
    tRough: {value: 1}, tNrm: {value: 1}, tMask: {value: mask}, tSnow: {value: sky === 'snow' ? 1 : 0},
  };
  const PI = PX0.toFixed(2), PJ = PZ0.toFixed(2), PW = PWm.toFixed(2), PL = PLm.toFixed(2);
  const BW = (2 * HXL / 10).toFixed(3);
  // пятна прожекторов: четыре мачты по углам, каждая светит на свою четверть и на дальнюю — перекрытия светлее
  const pools = [[-6, -8], [6, -8], [-6, 8], [6, 8], [0, -3], [0, 3], [-9, 0], [9, 0]].map(([x, z]) => `vec2(${(x * HXL / 12.5).toFixed(2)}, ${(z * HZL / 17.97).toFixed(2)})`);
  const HEAD = `uniform sampler2D grassD, tMask;\nuniform vec3 grassK, tLit, tShade, tSun, tKey, tSheen;\nuniform float grassS, uWet, tRough, tNrm, tSoft, tSnow;\nuniform vec4 tM, tRoof;
float tH(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float tN(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(tH(i), tH(i + vec2(1., 0.)), f.x), mix(tH(i + vec2(0., 1.)), tH(i + 1.), f.x), f.y); }
float tRR(vec2 p, vec2 b, float r) { vec2 q = abs(p) - b + r; return length(max(q, 0.)) + min(max(q.x, q.y), 0.) - r; }
vec2 tP; vec3 tV; float tNear, tWear, tLight3;
`;
  const MAP = `#include <map_fragment>
  tP = vec2(${PI} + vMapUv.x * ${PW}, ${PJ} + (1. - vMapUv.y) * ${PL});
  tV = normalize(cameraPosition - vec3(tP.x, 0., tP.y));
  float tDist = length(cameraPosition - vec3(tP.x, 0., tP.y));
  tNear = tM.z * tM.w * (1. - smoothstep(7., 30., tDist));
  tWear = texture2D(tMask, vMapUv).r;
  { vec2 gu = vMapUv * vec2(${(PWm / .9).toFixed(1)}, ${(PLm / .9).toFixed(1)}) * grassS;
    vec3 g = texture2D(grassD, gu).rgb * .5 + texture2D(grassD, gu * 3.3 + .37).rgb * .3 + texture2D(grassD, gu * .21 + .61).rgb * .2;
    vec3 gd = g * grassK;                                          // ≈1 в среднем (делится на средний цвет снимка)
    gd = clamp(1. + (gd - 1.) * (1. + .9 * tNear), .3, 1.9);       // вблизи фактура травы сильнее, дальше — как была
    diffuseColor.rgb *= gd; }
  // полосы стрижки: полоса — трава, наклонённая к одним или к другим воротам; светлее, когда трава наклонена «от зрителя»
  { float sx = (tP.x + ${HXL.toFixed(3)}) / ${BW}, f = fract(sx), par = mod(floor(sx), 2.) * 2. - 1.;
    float edge = smoothstep(0., .1, f) * (1. - smoothstep(.9, 1., f));
    vec2 look = normalize(vec2(tP.x, tP.y) - cameraPosition.xz + 1e-4);
    float st = par * edge * (.13 * look.y * (1. - .3 * tV.y) + .045 * (look.y < 0. ? -1. : 1.));
    float inF = 1. - smoothstep(0., 1.5, max(abs(tP.x) - ${(HXL + 1).toFixed(2)}, abs(tP.y) - ${(HZL + 1.5).toFixed(2)}));
    diffuseColor.rgb *= 1. + st * inF * tM.x * vec3(1.05, 1., .85); }
  // мокро: темнее; снег — тонкий слой пятнами, на вытоптанном меньше
  diffuseColor.rgb *= mix(vec3(1.), vec3(.6, .68, .6), uWet);
  if (tSnow > 0.) { float s = (.1 + .16 * tN(tP * .7) + .05 * tN(tP * 3.1)) * (1. - .75 * tWear); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.86, .9, .96), s); }
`;
  const ROUGH = `#include <roughnessmap_fragment>
  roughnessFactor *= tRough;
  if (uWet > 0.) roughnessFactor = max(roughnessFactor * mix(1., .72, smoothstep(.5, .75, tN(tP * .35 + 3.)) * (.4 + .6 * tWear)), .5);   // лужицы блестят
`;
  const NORM = THREE.ShaderChunk.normal_fragment_maps.replace('mapN.xy *= normalScale;', 'mapN.xy *= normalScale * tNrm * (tM.z > 0. ? .35 + 1.25 * tNear : 1.);');
  const LIGHT = `
  if (tM.y > .5) {
    float lit = 1.;
    if (tM.y < 1.5) {                                             // солнце: тень крыши трибуны (точка на высоте крыши по лучу к солнцу вне проёма — в тени)
      vec2 q = tP + tSun.xz / tSun.y * tRoof.w;
      float d = tRR(q, tRoof.xy, tRoof.z), pen = .5 + tRoof.w / tSun.y * .03;
      lit = 1. - smoothstep(-pen, pen, d);
      outgoingLight *= mix(vec3(1.), mix(tShade, tLit, lit), tSoft);
    } else {                                                      // ночь: пятна прожекторов, за линиями темнее
      float pl = 0.;
      ${pools.map(p => `{ vec2 e = tP - ${p}; pl += exp(-dot(e, e) * .045); }`).join('\n      ')}
      float out_ = smoothstep(.5, 4., max(abs(tP.x) - ${HXL.toFixed(2)}, abs(tP.y) - ${HZL.toFixed(2)}));
      outgoingLight *= (.9 + .12 * min(pl, 1.6)) * vec3(1., .99, .96) * (1. - .28 * out_);
    }
    // трава на просвет: смотрим против низкого света — край травинок светится (только «реалистичный», вблизи и на среднем плане)
    if (tM.z > 0.) { float bk = pow(max(dot(-tV, normalize(vec3(tKey.x, max(tKey.y, .25), tKey.z))), 0.), 5.) * (1. - tV.y) * lit;
      outgoingLight += diffuseColor.rgb * tSheen * bk * tM.w * (.4 + .6 * tNear); }
  }
`;
  const obc = sh => {
    Object.assign(sh.uniforms, GRASS, TU);
    sh.fragmentShader = HEAD + sh.fragmentShader.replace('#include <map_fragment>', MAP).replace('#include <roughnessmap_fragment>', ROUGH)
      .replace('#include <normal_fragment_maps>', NORM).replace('#include <opaque_fragment>', LIGHT + '#include <opaque_fragment>');
  };
  grassMat.onBeforeCompile = obc;
  grassMat.needsUpdate = true;

  /* затенение под игроками (2+): мягкое пятно у ног; ночью/вечером — ещё по тени от каждой из 4 мачт (длинные, бледные) */
  let dec = null;
  const MASTS = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sx, sz]) => [sx * (33 + (C.DX || 0)), sz * (39 + (C.DZ || 0))]);
  const PER = light === 'day' ? 1 : 5, NMAX = 40 * PER;
  if (LV >= 2 || CMP) {
    const g = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    const aA = new THREE.InstancedBufferAttribute(new Float32Array(NMAX), 1); aA.setUsage(THREE.DynamicDrawUsage); g.setAttribute('aA', aA);
    const fogU = {fN: {value: scene.fog ? scene.fog.near : 1e4}, fF: {value: scene.fog ? scene.fog.far : 2e4}};
    const m = new THREE.ShaderMaterial({uniforms: fogU, transparent: true, depthWrite: false,
      vertexShader: `attribute float aA; varying vec2 vU; varying float vA, vD;
        void main() { vU = uv; vA = aA; vec4 mv = modelViewMatrix * instanceMatrix * vec4(position, 1.); vD = -mv.z; gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `uniform float fN, fF; varying vec2 vU; varying float vA, vD;
        void main() { vec2 e = (vU - .5) * 2.; float r = dot(e, e); float a = vA * (1. - smoothstep(.05, 1., r)) * (1. - smoothstep(fN, fF, vD)); gl_FragColor = vec4(0., 0., 0., a); }`});
    dec = new THREE.InstancedMesh(g, m, NMAX); dec.frustumCulled = false; dec.renderOrder = 1; dec.count = 0; scene.add(dec);
    dec.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  }
  const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = V3(0, 0, 0), _s = V3(1, 1, 1), _y = V3(0, 1, 0);
  let crossOn = true;
  function place() {
    if (!dec) return;
    dec.visible = LV >= 2; if (!dec.visible) return;
    const figs = C.STAT && C.STAT.figs; let n = 0; const aA = dec.geometry.attributes.aA;
    if (figs) for (const f of figs.values()) {
      if (!f.used || f.bench || !(f.root.visible || f.off) || n + PER > NMAX) continue;
      const y0 = f.root.position.y || 0;
      _p.set(f.x, .016, f.z); _q.identity(); _s.set(1.15, 1, 1.15); _m.compose(_p, _q, _s); dec.setMatrixAt(n, _m); aA.array[n++] = (light === 'day' ? .42 : .34) * Math.max(0, 1 - y0);
      if (PER > 1 && crossOn) for (const [mx, mz] of MASTS) {        // тень от мачты: от ног в сторону от мачты, длина ~ рост × дальность / высота мачты
        const dx = f.x - mx, dz = f.z - mz, dl = Math.hypot(dx, dz) || 1, L = 1.8 * dl / 44;
        _p.set(f.x + dx / dl * L * .5, .015, f.z + dz / dl * L * .5); _q.setFromAxisAngle(_y, Math.atan2(dx, dz)); _s.set(.42, 1, L + .3); _m.compose(_p, _q, _s);
        dec.setMatrixAt(n, _m); aA.array[n++] = (light === 'night' ? .15 : .08) * (over ? .7 : 1);
      }
    }
    dec.count = n; dec.instanceMatrix.needsUpdate = true; aA.needsUpdate = true;
  }
  if (dec) { const prev = scene.onBeforeRender; scene.onBeforeRender = function (...a) { if (prev) prev.apply(this, a); place(); }; }   // после расстановки фигур этого кадра
  const T = {
    TU, info: {level: LV, mode, sun: [sun.x, sun.y, sun.z].map(v => +v.toFixed(3)), decals: !!dec},
    update() { if (dec && scene.fog) { dec.material.uniforms.fN.value = scene.fog.near; dec.material.uniforms.fF.value = scene.fog.far; } },
    setTier(t) { TU.tM.value.w = t > 1 ? 1 : 0; crossOn = t > 1; },
    dispose() { if (dec) { scene.remove(dec); dec.geometry.dispose(); dec.material.dispose(); } },
  };
  if (CMP) {                                                      // 0 — прежний газон (тот же холст и шейдер, что без ?turf), 1–3 — варианты
    let map0 = null;
    // three.js при возврате к уже собранной программе берёт набор uniform-ов последней сборки — у прежнего шейдера он должен содержать и наши
    const obc0u = sh => { obc0(sh); Object.assign(sh.uniforms, TU); };
    T.relevel = l => {
      LV = l; T.info.level = l;
      if (l === 0) { map0 = map0 || G.pitch0(); grassMat.map = map0; grassMat.onBeforeCompile = obc0u; }
      else { grassMat.map = map1; grassMat.onBeforeCompile = obc; TU.tM.value.set(1, l < 2 ? 0 : light === 'night' ? 2 : 1, l >= 3 ? 1 : 0, TU.tM.value.w); }
      grassMat.needsUpdate = true; return l;
    };
    if (C.STAT) C.STAT.turfSet = T.relevel;
  }
  return T;
}
