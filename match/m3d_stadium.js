/* Шаг 6: стадион 3D-матча — газон и разметка 7×7 по размерам 2D-сцены, ворота с сеткой (прогиб — netHit логики),
   мяч, свет по времени суток (S.light / lightNow), погода (skyNow: дождь, снег, туман), полная чаша трибун вокруг поля:
   два яруса со ступенями, проходы-лестницы, ограждения, козырёк крыши со светом, мачты прожекторов, рекламные щиты по
   периметру, скамейки запасных и тоннель (места — DUGOUT и TUNNEL 2D-сцены), табло-джамботроны в углах (счёт и минута
   из табло страницы), баннеры фанатов (BANNERS 2D-сцены), тифо, флаги; толпа — в цветах команд, гостевой сектор там же,
   где в 2D (AWAY_SECTOR), живёт от тех же причин, что 2D-трибуна (crowdAmp: гол — встают и прыгают, «волна», барабаны).
   Толпа — три варианта (?crowd=a|b|c): a — фигуры (инстансы, движение в шейдере), b — картинки из наших 3D-моделей
   в трёх ракурсах (импосторы), c — гибрид: ближние ряды фигурами, дальние картинками. */
const $ = id => document.getElementById(id);
export async function build(C) {
  const {THREE, K, HK, X3, Z3, Q, clamp, lerp, sm01, scene, renderer, camera} = C;
  // шаг 6з: ?field= — поле ×FS; всё, что стоит вокруг поля, отодвигается на DX (от бровки) / DZ (от лицевой) и остаётся своего размера
  const FS = C.FS || 1, DX = C.DX || 0, DZ = C.DZ || 0, HS = (C.FHK || 1);
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  let seed = 12345; const R = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const CROWD = ['a', 'b', 'c'].includes(Q.get('crowd')) ? Q.get('crowd') : 'b';
  const out = {crowd: CROWD, tier: 2};
  const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  function canvasTex(w, h, draw, rep) {
    const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = aniso;
    if (rep) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rep[0], rep[1]); }
    return t;
  }
  const HXL = 274 * K, HZL = 394 * K;                    // полуширина/полудлина по линиям: 12,5 × 17,97 м

  /* ---------------- свет и небо ---------------- */
  const LT = {
    night: {sky: ['#02040c', '#0a1430', '#16244a'], fog: 0x060b1a, hemi: [0x9db8ff, 0x16351f, .62], fill: .3, exp: 1.05, key: 1.5, kc: 0xf3f6ff, flood: 1},
    dusk: {sky: ['#251a46', '#7a3a5e', '#d8673c', '#f4a85c'], fog: 0x4a3048, hemi: [0xffb08a, 0x2c3a1c, .7], fill: .4, exp: 1.08, key: 2.0, kc: 0xffa25e, sun: [-80, 22, -30], flood: .6},
    day: {sky: ['#3f7fc4', '#7fb4e4', '#c7e0f2', '#e4eef5'], fog: 0xa9c7e0, hemi: [0xd6eaff, 0x3c5a2c, 1.0], fill: .5, exp: 1.0, key: 2.5, kc: 0xfff3dc, sun: [-30, 62, -14], flood: 0},
  };
  const light = typeof lightNow === 'function' ? lightNow() : 'night', L = LT[light] || LT.night;
  const sky = typeof skyNow === 'function' ? skyNow() : 'clear';
  const skyTex = canvasTex(4, 256, (g, w, h) => { const gr = g.createLinearGradient(0, 0, 0, h); L.sky.forEach((c, i) => gr.addColorStop(i / (L.sky.length - 1), c)); g.fillStyle = gr; g.fillRect(0, 0, w, h); });
  scene.background = skyTex;
  scene.fog = new THREE.Fog(sky === 'fog' ? 0x8a929c : L.fog, (sky === 'fog' ? 25 : 110) * FS, (sky === 'fog' ? 95 : 260) * FS);   // камеры общих планов при ?field= дальше в FS раз
  renderer.toneMappingExposure = L.exp;
  const hemi = new THREE.HemisphereLight(L.hemi[0], L.hemi[1], L.hemi[2] * (sky === 'rain' ? .85 : 1)); scene.add(hemi);
  const fill = new THREE.DirectionalLight(0xfff1dc, L.fill); fill.position.set(40, 30, 10); scene.add(fill);
  const key = new THREE.DirectionalLight(L.kc, L.key); const KEYP = L.sun ? V(...L.sun).normalize().multiplyScalar(60) : V(-14, 62, -16);   // шаг 6ж: свет выше — тени короче
  key.castShadow = true; Object.assign(key.shadow.camera, {left: -18 * FS, right: 18 * FS, top: 18 * FS, bottom: -18 * FS, near: 5, far: 140});
  key.shadow.mapSize.set(2048, 2048); key.shadow.bias = -.0005; key.shadow.normalBias = .03;
  scene.add(key, key.target);
  const key2 = new THREE.DirectionalLight(0xf3f6ff, L.flood ? .7 * L.flood : 0); key2.position.set(30, 40, 34); scene.add(key2);
  hemi.intensity *= 1.15;                                         // шаг 6ж: тени светлее (больше рассеянного света)
  out.lights = [hemi, fill, key, key2];                           // шаг 5е: ручка — сцена пенальти выключает свой свет стадиона (у неё свой)
  let shExt = 18 * FS;
  out.shadowAt = (p, wide) => {
    const e = (wide ? 24 : 18) * FS; if (e !== shExt) { shExt = e; Object.assign(key.shadow.camera, {left: -e, right: e, top: e, bottom: -e}); key.shadow.camera.updateProjectionMatrix(); } key.target.position.set(p.x, 0, p.z); key.position.copy(key.target.position).add(KEYP); };

  /* ---------------- газон: полосы стрижки, протёртые места, разметка — размеры из 2D (штрафная 300×120 ед., вратарская 140×42,
     точка 92, круг 68, ворота 110×22) → метры; травинки и фото газона — как в сцене пенальти ---------------- */
  const PWm = 38 + 2 * Math.ceil(DX), PLm = 50 + 2 * Math.ceil(DZ), PX0 = -PWm / 2, PZ0 = -PLm / 2, PPM = 30;   // шаг 6з: газон шире на DX/DZ
  // шаг 6н (проба): ?turf=1|2|3 — другой газон (m3d_turf.js); без параметра файл не грузится и всё ниже — как было. В сцене пенальти (noGrassPhoto) — нет.
  const TURFL = !C.noGrassPhoto && C.Q ? (['0', '1', '2', '3'].includes(C.Q.get('turf')) ? +C.Q.get('turf') : 2) : 0;   // с 18.11 основное поле — «Стадион» (2), решение владельца; прежнее — ?turf=0
  const TURF = TURFL ? await import('./m3d_turf.js') : null, turfTex = TURF ? TURF.pitchTex({canvasTex, PWm, PLm, PX0, PZ0, PPM, HXL, HZL, K, Z3, sky, level: TURFL}) : null;
  const seed6n = seed;                                            // шаг 6н: для сравнения (?turfcmp=1) прежний газон рисуется позже с тем же зерном
  if (TURF) for (let i = 0; i < 160; i++) R();                   // столько же случайных чисел, сколько берёт прежний газон: трибуны и толпа — те же
  const pitch0 = () => canvasTex(PWm * PPM, PLm * PPM, (g, w, h) => {
    const X = x => (x - PX0) * PPM, Z = z => (z - PZ0) * PPM;
    g.fillStyle = sky === 'snow' ? '#5f9a6c' : '#188a42'; g.fillRect(0, 0, w, h);
    const NB = 10, bw = 2 * HXL / NB;
    for (let i = -4; i < NB + 4; i++) { g.fillStyle = (i + 100) % 2 ? 'rgba(0,0,0,.075)' : 'rgba(255,255,255,.055)'; g.fillRect(X(-HXL + i * bw), 0, bw * PPM, h); }
    const wear = (x, z, rx, rz, a) => { g.save(); g.translate(X(x), Z(z)); g.scale(rx * PPM, rz * PPM);
      const rg = g.createRadialGradient(0, 0, 0, 0, 0, 1); rg.addColorStop(0, `rgba(133,111,67,${a})`); rg.addColorStop(.6, `rgba(120,113,70,${a * .5})`); rg.addColorStop(1, 'rgba(120,113,70,0)');
      g.fillStyle = rg; g.beginPath(); g.arc(0, 0, 1, 0, 7); g.fill(); g.restore(); };
    for (const s of [-1, 1]) { wear(0, s * (HZL - .45), 2.1, .9, .45); wear(0, s * (HZL - 92 * K), .55, .45, .4); }
    wear(0, 0, .75, .55, .25);
    for (let i = 0; i < 40; i++) wear((R() - .5) * 2 * HXL, (R() - .5) * 2 * HZL, .2 + R() * .3, .15 + R() * .2, .12);
    g.strokeStyle = 'rgba(255,255,255,.88)'; g.lineWidth = .12 * PPM; g.shadowColor = 'rgba(255,255,255,.5)'; g.shadowBlur = 2;
    g.strokeRect(X(-HXL), Z(-HZL), 2 * HXL * PPM, 2 * HZL * PPM);
    g.beginPath(); g.moveTo(X(-HXL), Z(0)); g.lineTo(X(HXL), Z(0)); g.stroke();
    g.beginPath(); g.arc(X(0), Z(0), 68 * K * PPM, 0, 7); g.stroke();
    g.fillStyle = 'rgba(255,255,255,.9)'; g.beginPath(); g.arc(X(0), Z(0), .18 * PPM, 0, 7); g.fill();
    for (const s of [-1, 1]) {
      const z0 = s * HZL, box = (w2, d) => g.strokeRect(X(-w2 / 2), Math.min(Z(z0), Z(z0 - s * d)), w2 * PPM, d * PPM);
      box(300 * K, 120 * K); box(140 * K, 42 * K);
      const sp = z0 - s * 92 * K; g.beginPath(); g.arc(X(0), Z(sp), .14 * PPM, 0, 7); g.fill();
      g.beginPath(); g.arc(X(0), Z(sp), 62 * K * PPM, s > 0 ? 1.22 * Math.PI : .22 * Math.PI, s > 0 ? 1.78 * Math.PI : .78 * Math.PI); g.stroke();
      for (const sx of [-1, 1]) { g.beginPath(); g.arc(X(sx * HXL), Z(z0), 10 * K * PPM, 0, 7); g.stroke(); }
    }
    g.setLineDash([.4 * PPM, .3 * PPM]); g.lineWidth = .06 * PPM;
    for (const [a, b] of (typeof DUGOUT !== 'undefined' ? DUGOUT : [])) g.strokeRect(X(-HXL - 2.2), Z(Z3(a) - .3), 1.9 * PPM, (Z3(b) - Z3(a) + .6) * PPM);
    g.setLineDash([]); g.shadowBlur = 0;
  });
  const pitchTex = TURF ? turfTex.tex : pitch0();
  const grassTex = canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#9e9e9e'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 7000; i++) { const x = R() * w, y = R() * h, l = 3 + R() * 6, an = -Math.PI / 2 + (R() - .5) * .9, v = R() < .5 ? 60 : 210;
      g.strokeStyle = `rgba(${v},${v},${v},${.25 + R() * .35})`; g.lineWidth = 1 + R();
      for (const dx of [0, -w, w]) for (const dy of [0, -h, h]) { g.beginPath(); g.moveTo(x + dx, y + dy); g.lineTo(x + dx + Math.cos(an) * l, y + dy + Math.sin(an) * l); g.stroke(); } }
  }, [1, 1]);
  grassTex.colorSpace = THREE.NoColorSpace;
  const GRASS = {grassD: {value: grassTex}, grassK: {value: V(1.62, 1.62, 1.62)}, grassS: {value: 1}, uWet: {value: sky === 'rain' ? 1 : 0}};
  const grassMat = new THREE.MeshStandardMaterial({map: pitchTex, roughness: .93});
  const REP = [PWm / .9, PLm / .9];
  grassMat.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, GRASS);
    sh.fragmentShader = 'uniform sampler2D grassD;\nuniform vec3 grassK;\nuniform float grassS, uWet;\n' + sh.fragmentShader.replace('#include <map_fragment>',
      `#include <map_fragment>\n  { vec2 gu = vMapUv * vec2(${REP[0].toFixed(1)}, ${REP[1].toFixed(1)}) * grassS;
    vec3 g = texture2D(grassD, gu).rgb * .5 + texture2D(grassD, gu * 3.3 + .37).rgb * .3 + texture2D(grassD, gu * .21 + .61).rgb * .2;
    diffuseColor.rgb *= g * grassK; diffuseColor.rgb *= mix(vec3(1.), vec3(.6, .7, .64), uWet); }`);
  };
  const pitch = new THREE.Mesh(new THREE.PlaneGeometry(PWm, PLm), grassMat); pitch.rotation.x = -Math.PI / 2; pitch.receiveShadow = true; scene.add(pitch);
  out.pitch = pitch;                                      // шаг 5е: ручки — свой газон и «не грузить фото газона» (C.noGrassPhoto) для сцены пенальти
  if (!C.noGrassPhoto) (async () => {                     // фото газона (CC0, из сцены пенальти) — догружается
    try {
      const tl = new THREE.TextureLoader(), base = new URL('../penalty3d/models/', import.meta.url).href   /* те же фото газона, что у сцены пенальти */;
      const [col, nor] = await Promise.all([tl.loadAsync(base + 'grass_color.jpg'), tl.loadAsync(base + 'grass_normal.jpg')]);
      col.colorSpace = THREE.SRGBColorSpace;
      for (const t of [col, nor]) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = aniso; }
      const c = document.createElement('canvas'); c.width = c.height = 32; const g = c.getContext('2d'); g.drawImage(col.image, 0, 0, 32, 32);
      const d = g.getImageData(0, 0, 32, 32).data, lin = v => { v /= 255; return v <= .04045 ? v / 12.92 : Math.pow((v + .055) / 1.055, 2.4); }, avg = [0, 0, 0];
      for (let i = 0; i < d.length; i += 4) for (let k = 0; k < 3; k++) avg[k] += lin(d[i + k]) / (d.length / 4);
      const Sg = .9 / 1.6; GRASS.grassD.value = col; GRASS.grassS.value = Sg; GRASS.grassK.value.set(1 / avg[0], 1 / avg[1], 1 / avg[2]).multiplyScalar(.97);
      const n = nor.clone(); n.repeat.set(REP[0] * Sg, REP[1] * Sg); n.needsUpdate = true; grassMat.normalMap = n; grassMat.normalScale.set(.95, .95);
      grassMat.roughness = sky === 'rain' ? .4 : .8; grassMat.needsUpdate = true;
    } catch (e) { console.warn('[3D] газон без фото', e); }
  })();
  { const o = new THREE.Mesh(new THREE.PlaneGeometry(600, 600).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({color: 0x10141f})); o.position.y = -.05; scene.add(o);
    out.ground0 = o; out.light = light; out.sky = sky; }   // шаг 6п: ручки для облёта дрона (m3d_outside.js) — тёмная земля вокруг, свет и погода стадиона

  /* ---------------- склейка деталей (как part/mergeParts сцены пенальти) ---------------- */
  const _m4 = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler();
  function part(geo, color, pos, rot, scl) {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    _m4.compose(V(...(pos || [0, 0, 0])), _q.setFromEuler(_e.set(...(rot || [0, 0, 0]))), V(...(scl || [1, 1, 1]))); g.applyMatrix4(_m4);
    const c = new THREE.Color(color), n = g.attributes.position.count, arr = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b; }
    g.setAttribute('color', new THREE.BufferAttribute(arr, 3)); for (const a of Object.keys(g.attributes)) if (!['position', 'normal', 'color'].includes(a)) g.deleteAttribute(a);
    return g;
  }
  function merge(parts) {
    let n = 0; for (const p of parts) n += p.attributes.position.count;
    const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), col = new Float32Array(n * 3); let o = 0;
    for (const p of parts) { pos.set(p.attributes.position.array, o * 3); nor.set(p.attributes.normal.array, o * 3); col.set(p.attributes.color.array, o * 3); o += p.attributes.position.count; }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    return g;
  }
  const vcMat = new THREE.MeshLambertMaterial({vertexColors: true});
  const vcMatD = new THREE.MeshLambertMaterial({vertexColors: true, side: THREE.DoubleSide});
  // трибуны подсвечены (лампы под крышей, прожекторы, отражённый свет поля): ровная добавка, чтобы чаша не тонула в черноте
  vcMatD.emissive.set(light === 'day' ? 0x2a2c30 : light === 'dusk' ? 0x221c1f : 0x14161c);   // ночью — темнее (вечер под прожекторами), но не в черноту

  /* ---------------- кольцо чаши: скруглённый прямоугольник вокруг поля; s — доля обхода, d — отступ наружу ---------------- */
  const A0 = 17.6 + DX, B0 = 23.0 + DZ, R0 = 6.5;         // внутренний край нижнего яруса (м от центра), радиус углов; шаг 6з: тот же отступ от линий
  function ring(d, s) {
    const a = A0 + d, b = B0 + d, r = R0 + d, la = 2 * (a - r), lb = 2 * (b - r), P = 2 * la + 2 * lb + 2 * Math.PI * r;
    let u = ((s % 1) + 1) % 1 * P;
    // старт: середина «верхней» (z−) стороны, по часовой (как frac 2D: от середины верхней трибуны)
    const segs = [['l', la / 2, [0, -b], [1, 0]], ['c', Math.PI * r / 2, [a - r, -(b - r)], -Math.PI / 2], ['l', lb, [a, -(b - r)], [0, 1]],
      ['c', Math.PI * r / 2, [a - r, b - r], 0], ['l', la, [a - r, b], [-1, 0]], ['c', Math.PI * r / 2, [-(a - r), b - r], Math.PI / 2],
      ['l', lb, [-a, b - r], [0, -1]], ['c', Math.PI * r / 2, [-(a - r), -(b - r)], Math.PI], ['l', la / 2, [-(a - r), -b], [1, 0]]];
    for (const [k, len, p, dd] of segs) {
      if (u <= len + 1e-9) {
        if (k === 'l') { const x = p[0] + dd[0] * u, z = p[1] + dd[1] * u; return {x, z, nx: dd[1], nz: -dd[0]}; }
        const an = dd + u / r; return {x: p[0] + Math.cos(an) * r, z: p[1] + Math.sin(an) * r, nx: Math.cos(an), nz: Math.sin(an)};
      }
      u -= len;
    }
    return {x: 0, z: -b, nx: 0, nz: -1};
  }
  const ringLen = d => { const a = A0 + d, b = B0 + d, r = R0 + d; return 4 * (a - r) + 4 * (b - r) + 2 * Math.PI * r; };
  const frac2 = (x, z) => typeof frac === 'function' ? frac({x: x / K + 300, y: z / K + 420}) : 0;
  const isTunnel = p => p.x < 0 && Math.abs(p.z) < 2.0 && p.nx < -.9;
  const AISLE_N = 22;                                       // лестниц по кругу нижнего яруса
  const aisleAt = (s, n) => { const q = (s * n + .5) % 1; return q < .022 || q > .978; };   // лестница ~0,45 м

  /* ---------------- ярусы: ступени (верх ступени + подступенок), кресла цветами клуба, проходы — бетон ---------------- */
  const TIERS = [
    {d0: .45, rows: 14, depth: .82, rise: .43, y0: 1.15, aisles: AISLE_N},
    {d0: 13.6, rows: 12, depth: .86, rise: .62, y0: 9.4, aisles: 20},
  ];
  out.TIERS = TIERS; out.ring = ring;
  let homeC = '#7f1d1d', awayC = '#1e3a8a';
  function seatCol(t, s, i, aisle) {
    if (aisle) return t ? '#8a909b' : '#7d838f';
    const f = frac2(ring(t ? TIERS[1].d0 : 1, s).x, ring(t ? TIERS[1].d0 : 1, s).z), away = typeof AWAY_SECTOR !== 'undefined' && f > AWAY_SECTOR[0] && f < AWAY_SECTOR[1];
    return C.K3.mix(away ? awayC : (i + (t * 3)) % 7 < 2 ? '#9ca3af' : homeC, -.2);
  }
  function buildTiers() {
    const parts = [];
    for (let ti = 0; ti < TIERS.length; ti++) {
      const T = TIERS[ti], N = 180, pos = [], col = [], idx = [];
      let vi = 0;
      const pushQuad = (a, b, c, d, cl) => { for (const p of [a, b, c, d]) { pos.push(p[0], p[1], p[2]); col.push(cl.r, cl.g, cl.b); } idx.push(vi, vi + 1, vi + 2, vi, vi + 2, vi + 3); vi += 4; };
      const cc = new Map(), C_ = h => cc.get(h) || (cc.set(h, new THREE.Color(h)), cc.get(h));
      for (let i = 0; i < T.rows; i++) {
        const d0 = T.d0 + i * T.depth, d1 = d0 + T.depth, y0 = T.y0 + i * T.rise, y1 = y0 + T.rise;
        for (let j = 0; j < N; j++) {
          const s0 = j / N, s1 = (j + 1) / N, a0 = ring(d0, s0), a1 = ring(d0, s1), b0 = ring(d1, s0), b1 = ring(d1, s1);
          const ais = aisleAt((s0 + s1) / 2, T.aisles), tun = ti === 0 && isTunnel(a0) && i < 4;
          if (tun) continue;
          const cl = C_(seatCol(ti, (s0 + s1) / 2, i, ais)), dark = C_(ti ? '#6b7280' : '#646b78');
          pushQuad([a0.x, y1, a0.z], [b0.x, y1, b0.z], [b1.x, y1, b1.z], [a1.x, y1, a1.z], ais ? cl : dark);       // ступень (проход сухой бетон)
          pushQuad([a0.x, y0, a0.z], [a0.x, y1, a0.z], [a1.x, y1, a1.z], [a1.x, y0, a1.z], ais ? C_('#7b818c') : cl); // подступенок — кресла
          if (!ais) {                                                                                         // спинки кресел — полоса цвета
            const c0 = ring(d0 + T.depth * .78, s0), c1 = ring(d0 + T.depth * .78, s1);
            pushQuad([c0.x, y1, c0.z], [c0.x, y1 + .38, c0.z], [c1.x, y1 + .38, c1.z], [c1.x, y1, c1.z], cl);
          }
        }
      }
      // ограждение: стекло/перила по краю яруса; стенка под первым рядом; задняя стена
      for (let j = 0; j < N; j++) {
        const s0 = j / N, s1 = (j + 1) / N, a0 = ring(T.d0, s0), a1 = ring(T.d0, s1);
        if (ti === 0 && isTunnel(a0)) continue;
        pushQuad([a0.x, ti ? T.y0 - 2.6 : 0, a0.z], [a0.x, T.y0, a0.z], [a1.x, T.y0, a1.z], [a1.x, ti ? T.y0 - 2.6 : 0, a1.z], C_(ti ? '#3b4252' : '#3a4150'));
        const e0 = ring(T.d0 + T.rows * T.depth, s0), e1 = ring(T.d0 + T.rows * T.depth, s1), yt = T.y0 + T.rows * T.rise;
        pushQuad([e0.x, yt, e0.z], [e0.x, yt + (ti ? 4.2 : 2.6), e0.z], [e1.x, yt + (ti ? 4.2 : 2.6), e1.z], [e1.x, yt, e1.z], C_('#2f3542'));
      }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx); g.computeVertexNormals();
      parts.push(g);
    }
    return parts;
  }
  const standGrp = new THREE.Group(); scene.add(standGrp);
  let standMeshes = [];
  function rebuildStands() {
    for (const m of standMeshes) { standGrp.remove(m); m.geometry.dispose(); }
    standMeshes = buildTiers().map(g => { const m = new THREE.Mesh(g, vcMatD); standGrp.add(m); return m; });
  }
  rebuildStands();
  // перила: тонкая светлая труба по краю обоих ярусов + стекло нижнего
  { const pts0 = [], pts1 = []; for (let j = 0; j <= 200; j++) { const a = ring(TIERS[0].d0 - .05, j / 200), b = ring(TIERS[1].d0 - .05, j / 200); pts0.push(V(a.x, TIERS[0].y0 + 1.0, a.z)); pts1.push(V(b.x, TIERS[1].y0 + 1.0, b.z)); }
    const rail = new THREE.MeshLambertMaterial({color: 0xcbd5e1});
    for (const pts of [pts0, pts1]) { const m = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, true), 400, .035, 4, true), rail); standGrp.add(m); }
    const gp = [], gi = []; for (let j = 0; j <= 200; j++) { const a = ring(TIERS[0].d0 - .05, j / 200); gp.push(a.x, TIERS[0].y0, a.z, a.x, TIERS[0].y0 + 1, a.z); if (j < 200) gi.push(j * 2, j * 2 + 1, j * 2 + 3, j * 2, j * 2 + 3, j * 2 + 2); }
    const gg = new THREE.BufferGeometry(); gg.setAttribute('position', new THREE.Float32BufferAttribute(gp, 3)); gg.setIndex(gi);
    const glass = new THREE.Mesh(gg, new THREE.MeshBasicMaterial({color: 0x9fb4cc, transparent: true, opacity: .14, side: THREE.DoubleSide, depthWrite: false})); glass.renderOrder = 2; standGrp.add(glass); }
  // проход между ярусами (галерея) с выходами-вомиториями; фасад верхнего яруса — полоса под баннеры
  { const parts = [];
    const N = 200;
    for (let j = 0; j < N; j++) {
      const s0 = j / N, s1 = (j + 1) / N, a0 = ring(TIERS[0].d0 + TIERS[0].rows * TIERS[0].depth, s0), a1 = ring(TIERS[0].d0 + TIERS[0].rows * TIERS[0].depth, s1);
      const b0 = ring(TIERS[1].d0, s0), b1 = ring(TIERS[1].d0, s1), y = TIERS[0].y0 + TIERS[0].rows * TIERS[0].rise;
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([a0.x, y, a0.z, b0.x, y, b0.z, b1.x, y, b1.z, a1.x, y, a1.z], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); g.computeVertexNormals();
      parts.push(part(g, '#626875'));
      if (j % 9 === 4) { const m = ring(TIERS[1].d0 + .02, (s0 + s1) / 2); parts.push(part(new THREE.BoxGeometry(1.6, 2.1, .05), '#05070c', [m.x, y + 1.05, m.z], [0, Math.atan2(m.nx, m.nz), 0])); }
    }
    const m = new THREE.Mesh(merge(parts), vcMatD); standGrp.add(m); }

  /* ---------------- крыша: козырёк над обоими ярусами, фермы, полоса светильников по кромке ---------------- */
  const ROOF_D0 = 6.0, ROOF_D1 = 27.5, ROOF_Y0 = 21.5, ROOF_Y1 = 23.5;
  out.ROOF = {d0: ROOF_D0, d1: ROOF_D1, y0: ROOF_Y0, y1: ROOF_Y1}; out.BOWL = {A0, B0, R0};   // шаг 6п: ручки — размеры крыши и чаши
  { const N = 160, pos = [], idx = []; let vi = 0;
    for (let j = 0; j < N; j++) { const s0 = j / N, s1 = (j + 1) / N, a0 = ring(ROOF_D0, s0), a1 = ring(ROOF_D0, s1), b0 = ring(ROOF_D1, s0), b1 = ring(ROOF_D1, s1);
      pos.push(a0.x, ROOF_Y0, a0.z, b0.x, ROOF_Y1, b0.z, b1.x, ROOF_Y1, b1.z, a1.x, ROOF_Y0, a1.z); idx.push(vi, vi + 1, vi + 2, vi, vi + 2, vi + 3); vi += 4; }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
    const roof = new THREE.Mesh(g, new THREE.MeshLambertMaterial({color: light === 'day' ? 0xbfc6d1 : 0x4a5263, emissive: light === 'day' ? 0x000000 : 0x1a1f2a, side: THREE.DoubleSide})); standGrp.add(roof);
    const parts = [];
    for (let j = 0; j < 56; j++) { const s = j / 56, a = ring(ROOF_D0 + .3, s), b = ring(ROOF_D1, s), len = Math.hypot(b.x - a.x, b.z - a.z);
      parts.push(part(new THREE.BoxGeometry(.25, .7, len), '#94a3b8', [(a.x + b.x) / 2, (ROOF_Y0 + ROOF_Y1) / 2 - .45, (a.z + b.z) / 2], [Math.atan2(ROOF_Y1 - ROOF_Y0, len) * 0, Math.atan2(b.x - a.x, b.z - a.z), 0]));
      const c = ring(ROOF_D1 - .5, s); parts.push(part(new THREE.CylinderGeometry(.22, .3, ROOF_Y1, 6), '#475569', [c.x, ROOF_Y1 / 2, c.z])); }
    standGrp.add(new THREE.Mesh(merge(parts), vcMat));
    const lp = []; for (let j = 0; j < 220; j++) { const a = ring(ROOF_D0 + .25, j / 220); lp.push(a.x, ROOF_Y0 - .25, a.z); }
    const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.Float32BufferAttribute(lp, 3));
    out.roofLamps = new THREE.Points(lg, new THREE.PointsMaterial({color: 0xfffbe6, size: L.flood ? .9 : .35, transparent: true, opacity: L.flood ? 1 : .5, depthWrite: false, toneMapped: false, fog: false}));
    standGrp.add(out.roofLamps); }

  /* ---------------- мачты прожекторов по углам (свечение — спрайтами) ---------------- */
  const glowTex = canvasTex(64, 64, g => { const r = g.createRadialGradient(32, 32, 0, 32, 32, 32); r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(.22, 'rgba(255,248,225,.55)'); r.addColorStop(1, 'rgba(255,240,210,0)'); g.fillStyle = r; g.fillRect(0, 0, 64, 64); });
  out.glows = [];
  { const parts = [];
    for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const x = sx * (33 + DX), z = sz * (39 + DZ), h = 44;
      parts.push(part(new THREE.CylinderGeometry(.55, 1.1, h, 8), '#64748b', [x, h / 2, z]));
      const yaw = Math.atan2(-x, -z);
      parts.push(part(new THREE.BoxGeometry(7, 3.6, .5), '#334155', [x, h + 1.4, z], [-.35, yaw, 0]));
      for (let i = 0; i < 4; i++) for (let k = 0; k < 2; k++) {
        const lx = -2.6 + i * 1.75, ly = -.8 + k * 1.6, p = V(lx, ly, .3).applyEuler(new THREE.Euler(-.35, yaw, 0, 'YXZ')).add(V(x, h + 1.4, z));
        const sp = new THREE.Sprite(new THREE.SpriteMaterial({map: glowTex, color: 0xfff6dc, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, fog: false}));
        sp.position.copy(p); sp.scale.setScalar(L.flood ? 4.2 : .01); scene.add(sp); out.glows.push(sp);
      }
    }
    scene.add(new THREE.Mesh(merge(parts), vcMat)); }

  /* ---------------- рекламные щиты по периметру (тексты и цвета — как в 2D), бегущая строка ---------------- */
  const ADS = [['ЛИГА ДРУЗЕЙ', '#1d4ed8'], ['ФУТБОЛ 7×7', '#b91c1c'], ['ФАН-ЗОНА', '#047857'], ['ТАКТИКА', '#7c3aed'], ['ГОЛ!', '#c2410c']];
  const adTex = canvasTex(2048, 64, (g, W, H) => { const seg = W / 5;
    for (let i = 0; i < 5; i++) { const [txt, col] = ADS[i]; g.fillStyle = col; g.fillRect(i * seg, 0, seg, H); g.fillStyle = '#fff'; g.font = '900 38px "Trebuchet MS",sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(txt, i * seg + seg / 2, H / 2 + 2); g.fillStyle = 'rgba(0,0,0,.35)'; g.fillRect(i * seg, 0, 3, H); } }, [1, 1]);
  adTex.wrapS = THREE.RepeatWrapping;
  const adMat = new THREE.MeshBasicMaterial({map: adTex, toneMapped: false}); adMat.color.setScalar(light === 'day' ? .85 : .95);
  out.adTex = adTex;
  { const BX = HXL + 3.6, BZ = HZL + 2.8, H = .9, segs = [];
    const add = (x0, z0, x1, z1) => { const len = Math.hypot(x1 - x0, z1 - z0); const g = new THREE.PlaneGeometry(len, H); const m = new THREE.Mesh(g, adMat.clone());
      m.material.map = adTex.clone(); m.material.map.repeat.set(len / 30, 1); m.material.map.needsUpdate = true; segs.push(m.material.map); (out.adMeshes = out.adMeshes || []).push(m);   // шаг 5е: ручка — щиты для «ГОЛ!» в сцене пенальти
      const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2; let nx = -(z1 - z0) / len, nz = (x1 - x0) / len; if (nx * -cx + nz * -cz < 0) { nx = -nx; nz = -nz; }   // лицом к полю
      m.position.set(cx, H / 2, cz); m.rotation.y = Math.atan2(nx, nz); scene.add(m);
      const back = new THREE.Mesh(new THREE.BoxGeometry(len, H, .12), new THREE.MeshLambertMaterial({color: 0x0b0f19})); back.position.copy(m.position); back.quaternion.copy(m.quaternion); back.translateZ(-.07); scene.add(back); };
    add(-BX + 2, -BZ, BX - 2, -BZ); add(-BX + 2, BZ, BX - 2, BZ); add(BX, -BZ + 2, BX, BZ - 2);
    add(-BX - 1.6, -BZ + 2, -BX - 1.6, -5.6); add(-BX - 1.6, 5.6, -BX - 1.6, BZ - 2);
    for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) add(sx * (BX - 2), sz * BZ, sx * (BX + (sx < 0 ? 1.6 : 0)), sz * (BZ - 2));
    out.adMaps = segs; }

  /* ---------------- скамейки запасных и тоннель (у левой бровки 2D — у нас x < 0) ---------------- */
  out.benches = [];
  { const parts = [], glassP = [];
    const DG = typeof DUGOUT !== 'undefined' ? DUGOUT : [[328, 390], [450, 512]];
    DG.forEach(([a, b], t) => {
      const z0 = Z3(a), z1 = Z3(b), len = z1 - z0, zc = (z0 + z1) / 2, x = -(HXL + 3.0);
      parts.push(part(new THREE.BoxGeometry(1.4, .08, len + .4), '#334155', [x - .2, .02, zc]));
      parts.push(part(new THREE.BoxGeometry(.5, .45, len), '#1f2937', [x, .23, zc]));
      parts.push(part(new THREE.BoxGeometry(.08, .7, len), '#1f2937', [x - .28, .75, zc]));
      parts.push(part(new THREE.BoxGeometry(.08, 2.1, .08), '#94a3b8', [x - .45, 1.05, z0 - .2])); parts.push(part(new THREE.BoxGeometry(.08, 2.1, .08), '#94a3b8', [x - .45, 1.05, z1 + .2]));
      glassP.push(part(new THREE.BoxGeometry(1.5, .04, len + .5), '#9fb4cc', [x + .2, 2.1, zc], [0, 0, -.12]));
      glassP.push(part(new THREE.BoxGeometry(.04, 2.0, len + .5), '#9fb4cc', [x - .5, 1.05, zc]));
      const n = Math.max(3, Math.floor(len / .62));
      const seats = []; for (let i = 0; i < n; i++) seats.push({x: x + .02, z: z0 + (i + .5) * len / n, y: .45});
      out.benches.push({t, seats, x, z0, z1});
    });
    const tz = 0, tx = -(HXL + 3.2);                           // тоннель: выдвижной рукав из-под трибуны
    const tube = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.5, 3.4, 18, 1, true, 0, Math.PI).rotateZ(Math.PI / 2).rotateY(Math.PI / 2),
      new THREE.MeshLambertMaterial({color: 0x1e293b, side: THREE.DoubleSide})); tube.position.set(-(HXL + 4.9), 0, tz); tube.rotation.y = Math.PI / 2; scene.add(tube);
    // вход в тоннель: светлый проём с подсветкой изнутри (а не чёрная дыра), кромка в цвете хозяев — перекрашивается с трибунами
    parts.push(part(new THREE.BoxGeometry(.6, 2.6, 3.4), '#3a4252', [-(A0 + .05), 1.3, tz]));
    { const glowIn = new THREE.Mesh(new THREE.PlaneGeometry(3.0, 2.3), new THREE.MeshBasicMaterial({color: 0xcfd8e6, toneMapped: false}));
      glowIn.position.set(-(A0 - .27), 1.17, tz); glowIn.rotation.y = Math.PI / 2; glowIn.material.color.multiplyScalar(.55); scene.add(glowIn);
      const lamp = new THREE.Mesh(new THREE.BoxGeometry(.08, .08, 3.0), new THREE.MeshBasicMaterial({color: 0xfff7e0, toneMapped: false})); lamp.position.set(-(HXL + 4.9), 1.45, tz); scene.add(lamp); }
    out.tunnel = {x: tx, z: tz, tube};
    scene.add(new THREE.Mesh(merge(parts), vcMat));
    const gm = new THREE.Mesh(merge(glassP), new THREE.MeshLambertMaterial({vertexColors: true, transparent: true, opacity: .3, depthWrite: false})); gm.renderOrder = 2; scene.add(gm); }

  /* ---------------- ворота: как сцена пенальти — штанги, рама, сетка из панелей; прогиб — netHit логики ---------------- */
  const GW = 110 * K, GH = 2.0 * HS, GD = 22 * K;            // шаг 6з: ширина и глубина — с полем, высота — с полётом мяча (HK, ?fh=)
  const postMat = new THREE.MeshStandardMaterial({color: 0xffffff, roughness: .35, emissive: 0x333333}), frameMat = new THREE.MeshStandardMaterial({color: 0x9ca3af, roughness: .6});
  function bar(a, b, r, mat, grp) { const A = V(...a), B = V(...b), len = A.distanceTo(B), m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 10), mat);
    m.position.copy(A).add(B).multiplyScalar(.5); m.quaternion.setFromUnitVectors(V(0, 1, 0), B.clone().sub(A).normalize()); m.castShadow = true; grp.add(m); }
  /* шаг 6о: штанги и рама ворот — одной сеткой на материал (было 9 вызовов отрисовки на ворота + 9 в карте теней, стало 2 + 2).
     Картинка та же: те же цилиндры, тот же материал. ?bars6o=0 — как было. */
  function mergeBars(grp) {
    if (Q.get('bars6o') === '0') return;
    const by = new Map();
    for (const m of [...grp.children]) if (m.isMesh && m.castShadow && m.geometry.type === 'CylinderGeometry') { (by.get(m.material) || by.set(m.material, []).get(m.material)).push(m); }
    for (const [mat, ms] of by) {
      if (ms.length < 2) continue;
      const gs = ms.map(m => { m.updateMatrix(); const g = m.geometry.toNonIndexed(); g.applyMatrix4(m.matrix); return g; });
      let n = 0; for (const g of gs) n += g.attributes.position.count;
      const out = new THREE.BufferGeometry();
      for (const at of ['position', 'normal', 'uv']) { const sz = gs[0].attributes[at].itemSize, arr = new Float32Array(n * sz); let o = 0;
        for (const g of gs) { arr.set(g.attributes[at].array, o); o += g.attributes[at].array.length; } out.setAttribute(at, new THREE.BufferAttribute(arr, sz)); }
      const mm = new THREE.Mesh(out, mat); mm.castShadow = true; grp.add(mm);
      for (const m of ms) { grp.remove(m); m.geometry.dispose(); }
    }
  }
  const netTex = canvasTex(64, 64, (g, w, h) => { g.clearRect(0, 0, w, h); g.strokeStyle = 'rgba(255,255,255,.95)'; g.lineWidth = 3; g.beginPath(); g.moveTo(0, 0); g.lineTo(w, h); g.moveTo(w, 0); g.lineTo(0, h); g.stroke(); }, [1, 1]);
  const netMat = new THREE.MeshLambertMaterial({map: netTex, transparent: true, side: THREE.DoubleSide, depthWrite: false, color: 0xe5e7eb, emissive: 0x222222});
  const goals = [];
  for (const sd of [-1, 1]) {
    const grp = new THREE.Group(); grp.position.z = sd * HZL; if (sd < 0) grp.rotation.y = Math.PI; scene.add(grp);
    const hw = GW / 2, NT = {y: 1.8 * HS, z: .8}, NB = GD + .3, panels = [];
    bar([-hw - .05, 0, 0], [-hw - .05, GH + .05, 0], .05, postMat, grp); bar([hw + .05, 0, 0], [hw + .05, GH + .05, 0], .05, postMat, grp); bar([-hw - .1, GH + .05, 0], [hw + .1, GH + .05, 0], .05, postMat, grp);
    for (const s of [-1, 1]) { bar([s * hw, GH, .02], [s * hw, NT.y, NT.z], .02, frameMat, grp); bar([s * hw, NT.y, NT.z], [s * hw, 0, NB], .02, frameMat, grp); }
    bar([-hw, NT.y, NT.z], [hw, NT.y, NT.z], .02, frameMat, grp); bar([-hw, .02, NB], [hw, .02, NB], .02, frameMat, grp);
    const panel = (c00, c10, c01, c11, nu, nv) => { const g = new THREE.PlaneGeometry(1, 1, nu, nv), pos = g.attributes.position, uv = g.attributes.uv;
      const A = V(...c00), B = V(...c10), Cc = V(...c01), D = V(...c11), lu = A.distanceTo(B), lv = A.distanceTo(Cc), base = new Float32Array(pos.count * 3);
      for (let i = 0; i < pos.count; i++) { const u = uv.getX(i), v = uv.getY(i), p = A.clone().lerp(B, u).lerp(Cc.clone().lerp(D, u), v); base.set([p.x, p.y, p.z], i * 3); pos.setXYZ(i, p.x, p.y, p.z); uv.setXY(i, u * lu / .14, v * lv / .14); }
      const m = new THREE.Mesh(g, netMat); m.renderOrder = 2; grp.add(m); panels.push({base, pos}); };
    panel([-hw, GH, 0], [hw, GH, 0], [-hw, NT.y, NT.z], [hw, NT.y, NT.z], 20, 4); panel([-hw, 0, NB], [hw, 0, NB], [-hw, NT.y, NT.z], [hw, NT.y, NT.z], 20, 8);
    for (const s of [-1, 1]) panel([s * hw, 0, 0], [s * hw, 0, NB], [s * hw, GH, 0], [s * hw, NT.y, NT.z], 6, 8);
    mergeBars(grp);
    goals.push({grp, panels, sd, bent: 0});
  }
  out.goals = goals;                                        // шаг 5е: ручка — сцена пенальти прячет ворота матча на своей линии ворот
  const _n = V(0, 0, 0);
  function netTick(now) {
    for (const gl of goals) {
      let k = 0, N = null;
      if (typeof netHit !== 'undefined' && netHit && (Z3(netHit.y) < 0) === (gl.sd < 0)) {
        const a = clamp((now - netHit.t0) / 1200, 0, 1); k = Math.sin(Math.min(1, a * 3) * Math.PI / 2) * (1 - a) * .55 * (1 + .25 * Math.sin(now / 60) * (1 - a));
        N = _n.set(X3(netHit.x) * (gl.sd < 0 ? -1 : 1), clamp((ball.h || 0) * HK, .2, 1.8 * HS), .9);
      }
      if (!k && !gl.bent) continue;
      gl.bent = k;
      for (const {base, pos} of gl.panels) { for (let i = 0; i < pos.count; i++) { const x = base[i * 3], y = base[i * 3 + 1], z = base[i * 3 + 2];
        const b = N ? k * Math.exp(-((x - N.x) ** 2 + (y - N.y) ** 2 + (z - N.z) ** 2) / .6) : 0; pos.setXYZ(i, x, y, z + b); } pos.needsUpdate = true; }
    }
  }
  // угловые флажки
  { const parts = [];
    for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { parts.push(part(new THREE.CylinderGeometry(.02, .02, 1.5, 5), '#e5e7eb', [sx * HXL, .75, sz * HZL])); parts.push(part(new THREE.PlaneGeometry(.4, .3), '#facc15', [sx * HXL + .2, 1.35, sz * HZL])); }
    scene.add(new THREE.Mesh(merge(parts), vcMatD)); }

  /* ---------------- мяч: 12 пятиугольников (как сцена пенальти), катится по пути, тень ---------------- */
  const ballTex = canvasTex(1024, 512, (g, w, h) => { g.fillStyle = '#f8fafc'; g.fillRect(0, 0, w, h); const f = (1 + Math.sqrt(5)) / 2, vs = [];
    for (const [a, b] of [[1, f], [1, -f], [-1, f], [-1, -f]]) vs.push([0, a, b], [a, b, 0], [b, 0, a]);
    for (const v of vs) { const n = Math.hypot(...v), x = v[0] / n, y = v[1] / n, z = v[2] / n, lat = Math.asin(y), lon = Math.atan2(z, x), u = (lon / (2 * Math.PI) + .5) * w, vv = (.5 - lat / Math.PI) * h;
      for (const du of [-w, 0, w]) { g.save(); g.translate(u + du, vv); g.scale(1 / Math.cos(lat), 1); g.fillStyle = '#111827'; g.beginPath(); for (let k = 0; k < 5; k++) { const an = k / 5 * 2 * Math.PI - Math.PI / 2; g.lineTo(Math.cos(an) * 46, Math.sin(an) * 46); } g.fill(); g.restore(); } } });
  const BR = .11, ballM = new THREE.Mesh(new THREE.SphereGeometry(BR, 24, 14), new THREE.MeshStandardMaterial({map: ballTex, roughness: .4}));
  ballM.castShadow = true; scene.add(ballM); out.ballMesh = ballM;
  const bshadow = new THREE.Mesh(new THREE.CircleGeometry(.16, 16).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({color: 0x000000, transparent: true, opacity: .35, depthWrite: false}));
  bshadow.renderOrder = 1; scene.add(bshadow); out.ballShadow = bshadow;   // шаг 5е: ручка
  let bPrev = null; const _ax = V(0, 0, 0), _qb = new THREE.Quaternion();
  out.ball = (now, dt, Rp, bo) => {
    const sb = typeof shownBall === 'function' ? shownBall() : ball;   // 22.12: пас по газону на экране катится с настоящим торможением
    let x = X3(sb.x), z = Z3(sb.y), y = BR + Math.max(0, ball.h || 0) * HK;
    if (bo) { const w = bo.w; x = lerp(x, bo.x, w); z = lerp(z, bo.z, w); y = lerp(y, bo.y, w); }   // у ноги в финте
    ballM.position.set(x, y, z); bshadow.position.set(x, .012, z); bshadow.material.opacity = .35 * clamp(1 - y / 4, .15, 1);
    if (bPrev) { const dx = x - bPrev.x, dz = z - bPrev.z, d = Math.hypot(dx, dz); if (d > 1e-4 && d < 3) { _ax.set(dz, 0, -dx).normalize(); _qb.setFromAxisAngle(_ax, d / BR); ballM.quaternion.premultiply(_qb); } }
    bPrev = {x, z};
    netTick(now);
  };

  /* ---------------- табло-джамботроны в двух углах: то же, что табло страницы (счёт, минута), на голе — «ГОЛ!» ---------------- */
  const jcv = document.createElement('canvas'); jcv.width = 512; jcv.height = 256;
  const jtex = new THREE.CanvasTexture(jcv); jtex.colorSpace = THREE.SRGBColorSpace;
  const jmat = new THREE.MeshBasicMaterial({map: jtex, toneMapped: false, fog: false});
  for (const [sx, sz] of [[1, -1], [-1, 1]]) {
    const p = ring(TIERS[1].d0 + 4, sx > 0 ? .125 : .625), m = new THREE.Mesh(new THREE.PlaneGeometry(8, 4), jmat);
    m.position.set(p.x, 19, p.z); m.lookAt(0, 6, 0); scene.add(m);
    const back = new THREE.Mesh(new THREE.BoxGeometry(8.6, 4.6, .4), new THREE.MeshLambertMaterial({color: 0x0b0f19})); back.position.copy(m.position); back.quaternion.copy(m.quaternion); back.translateZ(-.25); scene.add(back);
  }
  let jKey = '', crestImgs = [null, null];
  function jumbo(now) {
    const J = C.jumbo ? C.jumbo(now) : null;                   // шаг 5е: ручка — у сцены пенальти своё табло (счёт, минута, «ГОЛ!»)
    const sc = J ? J.sc : ($('score') || {}).textContent || '', mn = J ? J.mn : ($('clock') || {}).textContent || '', goal = J ? J.goal : ($('flash') || {}).classList && $('flash').classList.contains('on');
    const k = sc + '|' + mn + '|' + goal + '|' + (goal ? Math.floor(now / 350) % 2 : 0) + '|' + !!crestImgs[0];
    if (k === jKey) return; jKey = k;
    const g = jcv.getContext('2d'); g.fillStyle = '#05080f'; g.fillRect(0, 0, 512, 256); g.strokeStyle = '#1f2937'; g.lineWidth = 10; g.strokeRect(5, 5, 502, 246);
    g.textAlign = 'center'; g.textBaseline = 'middle';
    if (goal) { g.fillStyle = Math.floor(now / 350) % 2 ? '#facc15' : '#fde68a'; g.font = '900 150px "Trebuchet MS",sans-serif'; g.fillText('ГОЛ!', 256, 132); }
    else {
      for (const t of [0, 1]) { const x = t ? 420 : 92;
        if (crestImgs[t]) g.drawImage(crestImgs[t], x - 52, 40, 104, 124);
        else { g.fillStyle = S.teams[t].shirt; g.beginPath(); g.arc(x, 100, 46, 0, 7); g.fill(); }
        g.fillStyle = '#cbd5e1'; g.font = '700 26px "Trebuchet MS",sans-serif'; g.fillText(String(S.teams[t].name || '').slice(0, 9).toUpperCase(), x, 196); }
      g.fillStyle = '#fef3c7'; g.font = '900 96px "Trebuchet MS",sans-serif'; g.fillText(sc, 256, 104);
      g.fillStyle = '#94a3b8'; g.font = '700 44px "Trebuchet MS",sans-serif'; g.fillText(mn, 256, 196);
    }
    jtex.needsUpdate = true;
  }

  /* ---------------- баннеры фанатов (BANNERS 2D-сцены: где и чей), тифо за воротами хозяев, флаги ---------------- */
  const bannerGrp = new THREE.Group(); scene.add(bannerGrp);
  let bannerKey = '';
  const lumH = h => { const n = parseInt(String(h).slice(1), 16) || 0; return ((n >> 16) * 299 + ((n >> 8) & 255) * 587 + (n & 255) * 114) / 255000; };
  function buildBanners() {
    const k = S.teams.map(t => t.name + t.shirt + t.shorts).join() + !!crestImgs[0];
    if (k === bannerKey) return; bannerKey = k;
    drop(lowMesh); drop(ribMesh); lowMesh = ribMesh = null;
    while (bannerGrp.children.length) bannerGrp.remove(bannerGrp.children[0]);
    const list = typeof BANNERS !== 'undefined' ? BANNERS : [];
    for (const b of list) {
      const tm = S.teams[b.t], c1 = tm.shirt, c2 = Math.abs(lumH(tm.shorts) - lumH(c1)) > .2 ? tm.shorts : lumH(c1) > .5 ? '#111827' : '#f8fafc';
      const text = b.kind === 'cheer' ? 'ВПЕРЁД, ' + String(tm.name).toUpperCase() + '!' : String(tm.name).toUpperCase();
      const t = canvasTex(1024, 128, (g, W, H) => {
        g.fillStyle = c1; g.fillRect(0, 0, W, H);
        if (b.kind === 'stripes') { for (let i = 0; i < 16; i++) { g.fillStyle = i % 2 ? c2 : c1; g.fillRect(i * W / 16, 0, W / 16, H); } return; }
        g.fillStyle = c2; g.fillRect(0, 0, W, 12); g.fillRect(0, H - 12, W, 12);
        if (crestImgs[b.t]) { g.drawImage(crestImgs[b.t], 18, 10, 92, 108); g.drawImage(crestImgs[b.t], W - 110, 10, 92, 108); }
        g.font = '900 64px "Trebuchet MS",sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
        const kx = Math.min(1, (W - 260) / g.measureText(text).width); g.save(); g.translate(W / 2, H / 2 + 3); g.scale(kx, 1); g.lineWidth = 9; g.strokeStyle = 'rgba(0,0,0,.45)'; g.strokeText(text, 0, 0); g.fillStyle = c2; g.fillText(text, 0, 0); g.restore();
      });
      // точка на кольце, ближайшая к направлению баннера из 2D
      const ax = X3(b.x), az = Z3(b.y); let best = 0, bd = 1e9;
      for (let i = 0; i < 400; i++) { const p = ring(TIERS[1].d0, i / 400), d = Math.hypot(p.x - ax * 1.6, p.z - az * 1.4); if (d < bd) { bd = d; best = i / 400; } }
      const p = ring(TIERS[1].d0 - .03, best), m = new THREE.Mesh(new THREE.PlaneGeometry(9, 1.15), new THREE.MeshBasicMaterial({map: t, color: 0xd8dce4, side: THREE.DoubleSide}));
      m.position.set(p.x, TIERS[1].y0 - 1.25, p.z); m.lookAt(p.x - p.nx, TIERS[1].y0 - 1.25, p.z - p.nz); bannerGrp.add(m);
    }
    buildLowBanners(); buildRibbon();
  }
  /* этап 3 (02.12.2026, слова владельца: «там, где трибуны, должны быть надписи и баннеры», «между ярусами на тонкой ленте тоже
     должны быть надписи»). Только картинка, каждый кадр ничего не считает; обе вещи — по одному вызову отрисовки.
     1) Растяжки болельщиков на ограждении первого ряда нижнего яруса (их видит обычная камера матча; баннеры выше — на фасаде
        верхнего яруса — в неё почти не попадают): название клуба, кричалки, полосы с эмблемой; в гостевом секторе — гости.
     2) Лента между ярусами — по верху задней стены нижнего яруса (фасад верхнего яруса с поля закрыт этой стеной), вокруг всего
        стадиона: названия клубов и надписи щитов. */
  const frac2c = s => { const p = ring(TIERS[0].d0, s); return frac2(p.x, p.z); };
  const awayAt = s => { const f = frac2c(s); return typeof AWAY_SECTOR !== 'undefined' && f > AWAY_SECTOR[0] && f < AWAY_SECTOR[1]; };
  const LOW = [[.955, 'name'], [.045, 'cheer'], [.2, 'slogan0'], [.3, 'name'], [.455, 'slogan1'], [.545, 'crest'], [.665, 'cheer'], [.84, 'name'], [.9, 'slogan2']];   // s — доля обхода кольца (0 — середина дальней торцевой), вид
  const SLOGANS = ['ТОЛЬКО ПОБЕДА', 'МЫ С ТОБОЙ ВСЕГДА', 'ОДИН КЛУБ — ОДНА СЕМЬЯ'];
  let lowMesh = null, ribMesh = null;
  const drop = m => { if (!m) return; bannerGrp.remove(m); m.geometry.dispose(); m.material.map.dispose(); m.material.dispose(); };
  function bannerPaint(g, x, y, W, H, tm, crest, kind) {
    const c1 = tm.shirt, c2 = Math.abs(lumH(tm.shorts) - lumH(c1)) > .2 ? tm.shorts : lumH(c1) > .5 ? '#111827' : '#f8fafc', nm = String(tm.name || '').toUpperCase();
    const text = kind === 'name' ? nm : kind === 'cheer' ? 'ВПЕРЁД, ' + nm + '!' : kind === 'crest' ? nm : SLOGANS[+kind.slice(6)] || nm;
    g.save(); g.beginPath(); g.rect(x, y, W, H); g.clip(); g.translate(x, y);
    g.fillStyle = c1; g.fillRect(0, 0, W, H);
    if (kind === 'crest') for (let i = 0; i < 12; i++) { g.fillStyle = i % 2 ? c2 : c1; g.fillRect(i * W / 12, 0, W / 12, H); }
    g.fillStyle = c2; g.fillRect(0, 0, W, 9); g.fillRect(0, H - 9, W, 9);
    if (crest) { g.drawImage(crest, 14, 10, (H - 20) / 1.2, H - 20); g.drawImage(crest, W - 14 - (H - 20) / 1.2, 10, (H - 20) / 1.2, H - 20); }
    g.font = '900 ' + Math.round(H * .52) + 'px "Trebuchet MS",sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    if (kind === 'crest') { const tw = Math.min(W - 240, g.measureText(text).width + 60); g.fillStyle = c1; g.fillRect(W / 2 - tw / 2, 9, tw, H - 18); }
    const kx = Math.min(1, (W - 250) / g.measureText(text).width);
    g.translate(W / 2, H / 2 + 3); g.scale(kx, 1); g.lineWidth = 8; g.strokeStyle = 'rgba(0,0,0,.45)'; g.strokeText(text, 0, 0); g.fillStyle = c2; g.fillText(text, 0, 0);
    g.restore();
  }
  function buildLowBanners() {
    drop(lowMesh); lowMesh = null;
    const RH = 128, BW = 8.4, BH = 1.05, Y0 = TIERS[0].y0 + .08, pos = [], uv = [], idx = [];
    const tex = canvasTex(1024, RH * LOW.length, g => LOW.forEach(([s, kind], i) => { const t = awayAt(s) ? 1 : 0; bannerPaint(g, 0, i * RH, 1024, RH, S.teams[t], crestImgs[t], t ? 'name' : kind); }));
    LOW.forEach(([s, kind], i) => {
      const L = ringLen(TIERS[0].d0), N = 6;                       // полотно идёт по кольцу (в углах — по дуге): 6 отрезков
      if ([0, 1].some(k => isTunnel(ring(TIERS[0].d0, s + (k - .5) * BW / L)))) return;
      for (let j = 0; j <= N; j++) {
        const p = ring(TIERS[0].d0 - .09, s + (j / N - .5) * BW / L), u = j / N;
        pos.push(p.x, Y0, p.z, p.x, Y0 + BH, p.z); uv.push(u, 1 - (i + 1) / LOW.length, u, 1 - i / LOW.length);
        if (j < N) { const k = pos.length / 3 - 2; idx.push(k, k + 1, k + 3, k, k + 3, k + 2); }
      }
    });
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); geo.setIndex(idx);
    lowMesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({map: tex, color: light === 'day' ? 0xd8dce4 : 0xc2c8d2, side: THREE.DoubleSide})); bannerGrp.add(lowMesh);
  }
  function buildRibbon() {
    drop(ribMesh); ribMesh = null;
    const T = TIERS[0], d = T.d0 + T.rows * T.depth - .06, Y1 = T.y0 + T.rows * T.rise + 2.55, Y0 = Y1 - .62,   // верх задней стены нижнего яруса: над головами последнего ряда, под верхним ярусом
    L = ringLen(d), REP = Math.max(2, Math.round(L / 46)), N = 240, pos = [], uv = [], idx = [];
    const words = [String(S.teams[0].name || '').toUpperCase(), 'ЛИГА ДРУЗЕЙ', 'ФУТБОЛ 7×7', String(S.teams[1].name || '').toUpperCase(), 'ФАН-ЗОНА', 'ТОЛЬКО ПОБЕДА'];
    const tex = canvasTex(2048, 32, (g, W, H) => {
      g.fillStyle = '#0a0f1c'; g.fillRect(0, 0, W, H);
      g.fillStyle = C.K3.mix(S.teams[0].shirt, -.15); g.fillRect(0, 0, W, 3); g.fillRect(0, H - 3, W, 3);
      g.font = '900 21px "Trebuchet MS",sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
      words.forEach((w, i) => { const seg = W / words.length, kx = Math.min(1, (seg - 44) / g.measureText(w).width);
        g.save(); g.translate(i * seg + seg / 2, H / 2 + 1); g.scale(kx, 1); g.fillStyle = i % 3 === 0 ? '#fde68a' : '#f1f5f9'; g.fillText(w, 0, 0); g.restore();
        g.fillStyle = '#facc15'; g.beginPath(); g.arc(i * seg, H / 2, 3, 0, 7); g.fill(); g.beginPath(); g.arc(i * seg + W, H / 2, 3, 0, 7); g.fill(); });
    }, [1, 1]);
    for (let j = 0; j <= N; j++) {
      const p = ring(d, j / N), u = j / N * REP;
      pos.push(p.x, Y0, p.z, p.x, Y1, p.z); uv.push(u, 0, u, 1);
      if (j < N) idx.push(j * 2, j * 2 + 1, j * 2 + 3, j * 2, j * 2 + 3, j * 2 + 2);
    }
    // вторая лента (02.12.2026) — на стенке под первым рядом нижнего яруса: верхняя в обычную камеру «Режиссёр» почти не попадает
    // (она над кадром), а эта стенка видна поверх рекламных щитов у дальних ворот и по бокам. Тот же рисунок, тот же меш.
    { const d2 = TIERS[0].d0 - .04, L2 = ringLen(d2), REP2 = Math.max(2, Math.round(L2 / 34)), b0 = pos.length / 3;
      for (let j = 0; j <= N; j++) {
        const p = ring(d2, j / N), u = j / N * REP2 + .37;
        pos.push(p.x, .3, p.z, p.x, .98, p.z); uv.push(u, 0, u, 1);
        if (j < N && !isTunnel(p) && !isTunnel(ring(d2, (j + 1) / N))) idx.push(b0 + j * 2, b0 + j * 2 + 1, b0 + j * 2 + 3, b0 + j * 2, b0 + j * 2 + 3, b0 + j * 2 + 2);
      } }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); geo.setIndex(idx);
    ribMesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({map: tex, toneMapped: false, side: THREE.DoubleSide})); ribMesh.material.color.setScalar(light === 'day' ? .8 : .95); bannerGrp.add(ribMesh);
  }
  out.banners3 = () => ({low: lowMesh ? lowMesh.geometry.index.count / 36 : 0, ribbon: !!ribMesh, rings: ribMesh ? Math.round(ribMesh.geometry.attributes.position.count / 482) : 0, key: bannerKey});   // для проверки
  // тифо: полотно на нижнем ярусе за воротами хозяев (перекраска фото в цвет клуба — как сцена пенальти — не перенесена: только цветная растяжка)
  const flagU = {uTime: {value: 0}};
  function flagMat(c1, c2) {
    const t = canvasTex(128, 80, (g, W, H) => { for (let i = 0; i < 3; i++) { g.fillStyle = i === 1 ? c2 : c1; g.fillRect(0, i * H / 3, W, H / 3 + 1); } });
    const m = new THREE.MeshLambertMaterial({map: t, side: THREE.DoubleSide});
    m.onBeforeCompile = sh => { sh.uniforms.uTime = flagU.uTime; sh.vertexShader = 'uniform float uTime;\n' + sh.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\n  float k = uv.x; transformed.z += sin(uv.x * 6. - uTime * 5. + position.y * 3.) * .16 * k; transformed.y += sin(uv.x * 4. - uTime * 4.) * .05 * k;'); };
    return m;
  }
  const flagGrp = new THREE.Group(); scene.add(flagGrp);

  /* ---------------- толпа ---------------- */
  const crowd = await import('./m3d_crowd.js');
  const CR = await crowd.build(C, {ring, ringLen, TIERS, aisleAt, isTunnel, frac2, R, CROWD, canvasTex});
  out.crowdInfo = CR.info; out.crowdAtlasP = () => CR.atlasP();   // шаг 6к
  out.standGrp = standGrp; out.crowdGrp = CR.grp; out.keyLight = key;

  /* ---------------- погода: дождь / снег — частицы в шейдере (как сцена пенальти), мокрый газон ---------------- */
  let wx = null;
  if (sky === 'rain' || sky === 'snow') {
    const snow = sky === 'snow', B = {x0: -30 - DX, x1: 30 + DX, z0: -34 - DZ, z1: 34 + DZ, h: 24}, n = Math.round((snow ? 2500 : 4500) * (30 + DX) * (34 + DZ) / 1020);   // шаг 6з: та же густота
    const pos = new Float32Array(n * 2 * 3), aR = new Float32Array(n * 2), aK = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) { const x = lerp(B.x0, B.x1, R()), y = R() * B.h, z = lerp(B.z0, B.z1, R()), r = R(); for (let k = 0; k < 2; k++) { const j = i * 2 + k; pos.set([x, y, z], j * 3); aR[j] = r; aK[j] = k; } }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('aR', new THREE.BufferAttribute(aR, 1)); g.setAttribute('aK', new THREE.BufferAttribute(aK, 1));
    const u = {uT: {value: 0}, uH: {value: B.h}};
    const m = new THREE.ShaderMaterial({uniforms: u, transparent: true, depthWrite: false,
      vertexShader: `uniform float uT, uH; attribute float aR, aK; varying float vA;
        void main() { vec3 p = position; float sp = ${snow ? '1.2 + .8 * aR' : '15. + 6. * aR'}; p.y = mod(p.y - uT * sp, uH);
          ${snow ? 'p.x += sin(uT * .9 + aR * 30.) * .6; p.y += aK * .05;' : 'p.x += .9 * (uH - p.y) / sp * 2.; vec3 dir = normalize(vec3(.12, -1., .05)); p += dir * aK * (.5 + .35 * aR);'}
          vA = (${snow ? '.55 + .3 * aR' : '.16 + .18 * aR'}) * smoothstep(0., .6, p.y); gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.); }`,
      fragmentShader: 'varying float vA; void main() { gl_FragColor = vec4(.82, .87, .96, vA); }'});
    const pts = new THREE.LineSegments(g, m); pts.frustumCulled = false; pts.renderOrder = 5; scene.add(pts);
    wx = {u, pts}; out.wx = wx;                             // шаг 5е: ручка — у сцены пенальти свои осадки
  }

  /* ---------------- частицы сцены (fx 2D): конфетти, дым файеров, искры, газон из-под подката; вспышки на трибунах (pops) ---------------- */
  const FXN = 800, fxPos = new Float32Array(FXN * 3), fxCol = new Float32Array(FXN * 4), fxSize = new Float32Array(FXN);
  const fxG = new THREE.BufferGeometry(); fxG.setAttribute('position', new THREE.BufferAttribute(fxPos, 3)); fxG.setAttribute('color', new THREE.BufferAttribute(fxCol, 4)); fxG.setAttribute('size', new THREE.BufferAttribute(fxSize, 1));
  const fxM = new THREE.ShaderMaterial({uniforms: {map: {value: glowTex}, uScale: {value: 400}}, transparent: true, depthWrite: false,
    vertexShader: 'attribute float size; attribute vec4 color; varying vec4 vC; uniform float uScale; void main() { vC = color; vec4 mv = modelViewMatrix * vec4(position, 1.); gl_PointSize = size * uScale / -mv.z; gl_Position = projectionMatrix * mv; }',
    fragmentShader: 'uniform sampler2D map; varying vec4 vC; void main() { vec4 t = texture2D(map, gl_PointCoord); gl_FragColor = vec4(vC.rgb, vC.a * t.a); }'});
  const fxP = new THREE.Points(fxG, fxM); fxP.frustumCulled = false; fxP.renderOrder = 7; scene.add(fxP); out.fxPts = fxP;   // шаг 5е: ручка
  const _c = new THREE.Color();
  out.fx = (now, dt) => {
    let n = 0;
    const put = (x, y, z, col, a, s) => { if (n >= FXN) return; fxPos[n * 3] = x; fxPos[n * 3 + 1] = y; fxPos[n * 3 + 2] = z; _c.set(col); fxCol.set([_c.r, _c.g, _c.b, a], n * 4); fxSize[n] = s; n++; };
    for (const f of fx) {
      const age = now - f.t0; if (age < 0) continue;
      const k = age / f.life, x = X3(f.x + f.vx * age / 16), z = Z3(f.y + f.vy * age / 16);
      if (f.k === 'conf') put(x, Math.max(.05, 6.5 * (1 - k) + Math.sin(age / 120 + f.r * 9) * .3), z, f.c || '#facc15', 1 - k, .22);
      else if (f.k === 'haze' || f.k === 'smoke' || f.k === 'dust') put(x, .6 + k * 3.2, z, f.k === 'haze' ? (f.tint || '#b9b4b0') : '#c9a7a2', (1 - k) * (k < .08 ? k / .08 : 1) * .32, (f.r || 12) * K * (1 + k * 2.2) * 2.6);
      else if (f.k === 'spark') put(x, .3 + (1 - k) * .8, z, k < .4 ? '#fff7ed' : '#fb923c', 1 - k, .12);
      else if (f.k === 'turf') put(x, .1 + age * .0004, z, '#3f6212', 1 - k, .1);
    }
    for (const p of (typeof pops !== 'undefined' ? pops : [])) {      // вспышки фотоаппаратов и телефонов на трибуне
      const a = 1 - (now - p.t0) / p.life; if (a <= 0) continue;
      const P = popAt(p); put(P.x, P.y, P.z, '#ffffff', a, .9);
    }
    fxG.setDrawRange(0, n); for (const a of ['position', 'color', 'size']) fxG.attributes[a].needsUpdate = true;
    fxM.uniforms.uScale.value = (C.size ? C.size[1] : 600) * renderer.getPixelRatio() / (2 * Math.tan(camera.fov * Math.PI / 360));
  };
  const popCache = new WeakMap();
  function popAt(p) {
    let v = popCache.get(p); if (v) return v;
    const fr = typeof frac === 'function' ? frac(p) : R(), ti = R() < .6 ? 0 : 1, T = TIERS[ti], i = Math.floor(R() * T.rows);
    const q = ring(T.d0 + (i + .5) * T.depth, fr); v = V(q.x, T.y0 + i * T.rise + 1.1, q.z); popCache.set(p, v); return v;
  }

  // шаг 6н (проба ?turf=): шейдер газона, свет на поле, затенение под игроками — до первой сборки шейдеров
  if (TURF) { out.turf = TURF.setup({THREE, scene, camera, pitch, grassMat, GRASS, PWm, PLm, PX0, PZ0, HXL, HZL, light, sky, level: TURFL, KEYP, mask: turfTex.mask, C,
    pitch0: () => { const s = seed; seed = seed6n; const t = pitch0(); seed = s; return t; },
    ROOF: {a: A0 + ROOF_D0, b: B0 + ROOF_D0, r: R0 + ROOF_D0, y: ROOF_Y0}}); if (C.STAT) C.STAT.turf = out.turf.info; }

  /* ---------------- кадр стадиона ---------------- */
  out.update = (now, dt) => {
    if (!crestImgs.req && S) { crestImgs.req = true; Promise.all(S.teams.map(t => t.crest ? C.K3.crestImage(t.crest) : null)).then(a => { crestImgs = a; crestImgs.req = true; bannerKey = ''; jKey = ''; }); }
    const hc = S.teams[0].shirt, ac = S.teams[1].shirt;
    if (hc !== homeC || ac !== awayC) { homeC = hc; awayC = ac; rebuildStands(); CR.recolor(); }
    buildBanners(); jumbo(now);
    flagU.uTime.value = now / 1000;
    for (const t of out.adMaps) t.offset.x = (now / 1000 * .02) % 1;
    if (wx) wx.u.uT.value = now / 1000;
    if (out.turf) out.turf.update(now, dt);                       // шаг 6н (проба)
    CR.update(now, dt);
  };
  out.dispose = () => CR.dispose();                                               // шаг 5е: ручка — освободить атласы толпы
  out.recrest = () => { crestImgs = [null, null]; bannerKey = ''; jKey = ''; };   // шаг 5е: ручка — клубы сменились (демо сцены пенальти): эмблемы заново
  out.setShadowSize = n => { if (key.shadow.mapSize.x === n) return; key.shadow.mapSize.set(n, n); if (key.shadow.map) { key.shadow.map.dispose(); key.shadow.map = null; } };   // шаг 6к: ступени качества
  out.setTier = t => { out.tier = t; key.shadow.mapSize.set(t > 1 ? 2048 : 1024, t > 1 ? 2048 : 1024); if (key.shadow.map) { key.shadow.map.dispose(); key.shadow.map = null; } CR.setTier(t); if (out.turf) out.turf.setTier(t); };
  return out;
}
