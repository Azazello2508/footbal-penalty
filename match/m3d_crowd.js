/* Шаг 6: толпа 3D-матча, три варианта (?crowd=a|b|c).
   Где сидят и кто: ряды обоих ярусов чаши, проходы и тоннель пустые; заполненность — как у 2D-трибуны (S.fans → fill, нижние
   ряды заполняются первыми), гостевой сектор — AWAY_SECTOR 2D (по той же доле круга frac), одежда — как в 2D (55 % футболка
   клуба, 15 % цвет шорт, остальные — своя одежда). Живёт от тех же причин, что 2D: подъём сектора i = crowdAmp(сектор i) 2D
   (гол и опасный момент — встают и прыгают свои, «волна» по кругу, барабаны) — у обоих рисовальщиков одинаково.
   a — фигуры: одна низкополигональная фигурка (~50 треуг.) инстансами, встаёт/прыгает/машет руками в вершинном шейдере;
   b — картинки из наших 3D-моделей шага 3 (поза сидя / руки вверх / хлопает, три ракурса), всегда лицом к камере;
   c — гибрид: первые 4 ряда нижнего яруса — фигуры a, остальное — картинки b. */
export async function build(C, H) {
  const {THREE, Q, clamp, renderer} = C, {ring, ringLen, TIERS, aisleAt, isTunnel, frac2, R, CROWD} = H;
  const LIGHT = typeof lightNow === 'function' ? lightNow() : 'night';
  const NSEC = typeof SECTORS !== 'undefined' ? SECTORS : 64;
  const U = {uTime: {value: 0}, uLift: {value: new Float32Array(NSEC)}, uDay: {value: 1}};
  const CHEER = Q.get('cheer') === '1';
  const info = {variant: CROWD, fans: 0, near: 0, far: 0, tris: 0};
  const grp = new THREE.Group(); C.scene.add(grp);

  /* ---------------- места ---------------- */
  const SPOTS = [];
  function spots() {
    SPOTS.length = 0; let seed = 777; const r = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const fill = clamp(.2 + ((S && S.fans) || 400) / 900, .3, 1), totalRows = TIERS.reduce((a, t) => a + t.rows, 0);
    let gr = 0;
    TIERS.forEach((T, ti) => {
      for (let i = 0; i < T.rows; i++, gr++) {
        const d = T.d0 + (i + .45) * T.depth, y = T.y0 + (i + 1) * T.rise, L = ringLen(d), n = Math.floor(L / .56);
        for (let k = 0; k < n; k++) {
          const s = (k + .5) / n; if (aisleAt(s, T.aisles)) continue;
          const p = ring(d, s); if (ti === 0 && i < 4 && isTunnel(p)) continue;
          const f = frac2(p.x, p.z), AW = typeof AWAY_SECTOR !== 'undefined' ? AWAY_SECTOR : [.8, .89];
          const away = f > AW[0] && f < AW[1];
          if (!away && (Math.abs(f - AW[0]) < .0035 || Math.abs(f - AW[1]) < .0035)) continue;
          if (r() > .97) continue;                       // решение владельца 16.11: аншлаг — сплошные секторы, редкие пустые места
          const u = r(), team = away ? 1 : 0;
          SPOTS.push({x: p.x + (r() - .5) * .08, y, z: p.z, yaw: Math.atan2(-p.nx, -p.nz), team, wear: u < .55 ? 0 : u < .7 ? 1 : 2, cas: Math.floor(r() * 8),
            sec: Math.floor(f * NSEC) % NSEC, ph: r() * 6.283, sc: .92 + r() * .16, near: ti === 0 && i < 4, ti, row: i, skin: Math.floor(r() * 5), hair: Math.floor(r() * 6)});
        }
      }
    });
    info.fans = SPOTS.length;
  }
  const CAS = ['#e5e7eb', '#111827', '#374151', '#1e3a8a', '#7f1d1d', '#14532d', '#78350f', '#f8fafc'];
  const colOf = sp => { const tm = S.teams[sp.team]; return sp.wear === 0 ? tm.shirt : sp.wear === 1 ? tm.shorts : CAS[sp.cas]; };

  /* ---------------- вариант a: фигурка из коробок; aPart: 0 ноги, 1 корпус, 2 голова, 3 рука левая, 4 правая, 5 волосы ---------------- */
  function fanGeo(hi) {
    const parts = [];
    const add = (g, partId, pos) => { const n = g.index ? g.toNonIndexed() : g; n.translate(...pos); const c = n.attributes.position.count;
      n.setAttribute('aPart', new THREE.Float32BufferAttribute(new Float32Array(c).fill(partId), 1)); for (const a of Object.keys(n.attributes)) if (!['position', 'normal', 'aPart'].includes(a)) n.deleteAttribute(a); parts.push(n); };
    add(new THREE.BoxGeometry(.34, .14, .44), 0, [0, .47, .2]);                 // бёдра (сидя — вперёд к полю)
    add(new THREE.BoxGeometry(.3, .44, .12), 0, [0, .22, .4]);                  // голени
    add(new THREE.BoxGeometry(.4, .5, .24), 1, [0, .8, 0]);                     // корпус
    add(hi ? new THREE.IcosahedronGeometry(.115, 1) : new THREE.OctahedronGeometry(.13, 0), 2, [0, 1.19, .02]);   // голова
    add(new THREE.BoxGeometry(.24, .07, .25), 5, [0, 1.28, -.01]);              // волосы
    add(new THREE.BoxGeometry(.09, .46, .1), 3, [.25, .82, 0]);                 // руки
    add(new THREE.BoxGeometry(.09, .46, .1), 4, [-.25, .82, 0]);
    let n = 0; for (const p of parts) n += p.attributes.position.count;
    const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), pa = new Float32Array(n); let o = 0;
    for (const p of parts) { pos.set(p.attributes.position.array, o * 3); nor.set(p.attributes.normal.array, o * 3); pa.set(p.attributes.aPart.array, o); o += p.attributes.position.count; }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    g.setAttribute('aPart', new THREE.BufferAttribute(pa, 1)); g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3).fill(1), 3));
    return g;
  }
  const SKIN = ['vec3(.95,.78,.65)', 'vec3(.88,.67,.52)', 'vec3(.78,.53,.39)', 'vec3(.55,.35,.23)', 'vec3(.36,.23,.14)'];
  function fanMat() {
    const m = new THREE.MeshLambertMaterial({vertexColors: true});
    m.onBeforeCompile = sh => {
      Object.assign(sh.uniforms, U);
      sh.vertexShader = `attribute float aPart; attribute vec3 aCol; attribute vec4 aInfo; uniform float uTime; uniform float uLift[${NSEC}];\n` +
        sh.vertexShader.replace('#include <color_vertex>', `#include <color_vertex>
    { int si = int(aInfo.x); float sk = aInfo.z;
      vec3 skin = sk < .5 ? ${SKIN[0]} : sk < 1.5 ? ${SKIN[1]} : sk < 2.5 ? ${SKIN[2]} : sk < 3.5 ? ${SKIN[3]} : ${SKIN[4]};
      vec3 hair = aInfo.w < 1.5 ? vec3(.08,.06,.05) : aInfo.w < 3.5 ? vec3(.25,.16,.1) : aInfo.w < 4.5 ? vec3(.55,.42,.25) : vec3(.6,.6,.6);
      vColor = aPart < .5 ? vec3(.12,.13,.16) : aPart < 1.5 ? aCol : aPart < 2.5 ? skin : aPart < 4.5 ? aCol * .85 : hair; }`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>
    { float lift = clamp(uLift[int(aInfo.x)], 0., 1.3), st = smoothstep(.05, .45, lift), ph = aInfo.y;
      float bob = lift * .11 * abs(sin(uTime * 6.6 + ph)), sway = sin(uTime * 1.3 + ph) * .015;
      if (aPart < .5) {                                     // ноги: сидя бёдра вперёд, стоя — вниз
        vec3 p = transformed - vec3(0., .47, 0.); float a = -st * 1.45; float cz = cos(a), sz = sin(a);
        p = vec3(p.x, p.y * cz - p.z * sz, p.y * sz + p.z * cz); transformed = p + vec3(0., .47 + st * .02, 0.);
        transformed.y += st * .36 * (transformed.y > .3 ? 1. : .5);
      } else {
        transformed.y += st * .4 + bob; transformed.x += sway;
        if (aPart > 2.5 && aPart < 4.5) {                   // руки: вверх при подъёме, машут
          float sd = aPart < 3.5 ? 1. : -1.; vec3 pv = vec3(sd * .25, 1.03 + st * .4 + bob, 0.); vec3 p = transformed - pv;
          float a = st * (2.7 + .25 * sin(uTime * 7. + ph + sd)) * sd; float c = cos(a), s = sin(a);
          p = vec3(p.x * c - p.y * s, p.x * s + p.y * c, p.z); transformed = p + pv;
        }
      }
    }`);
    };
    m.customProgramCacheKey = () => 'fanA' + NSEC;
    return m;
  }
  const matA = fanMat();
  const meshA = [];
  function buildA(list, hi) {
    const geo = fanGeo(hi), CH = 8, buckets = Array.from({length: CH}, () => []);
    for (const sp of list) buckets[Math.min(CH - 1, Math.floor(((Math.atan2(sp.z, sp.x) / (2 * Math.PI)) + 1) % 1 * CH))].push(sp);
    const d = new THREE.Object3D(), c = new THREE.Color();
    for (const b of buckets) {
      if (!b.length) continue;
      const g = geo.clone(), n = b.length, aCol = new Float32Array(n * 3), aInfo = new Float32Array(n * 4);
      g.setAttribute('aCol', new THREE.InstancedBufferAttribute(aCol, 3)); g.setAttribute('aInfo', new THREE.InstancedBufferAttribute(aInfo, 4));
      const m = new THREE.InstancedMesh(g, matA, n);
      b.forEach((sp, i) => { d.position.set(sp.x, sp.y - .04, sp.z); d.rotation.set(0, sp.yaw, 0); d.scale.setScalar(sp.sc); d.updateMatrix(); m.setMatrixAt(i, d.matrix);
        aInfo.set([sp.sec, sp.ph, sp.skin, sp.hair], i * 4); });
      m.userData.list = b; m.computeBoundingSphere(); m.receiveShadow = false; grp.add(m); meshA.push(m);
      info.tris += n * geo.attributes.position.count / 3;
    }
    recolorA();
  }
  function recolorA() {
    const c = new THREE.Color();
    for (const m of meshA) { const a = m.geometry.attributes.aCol; m.userData.list.forEach((sp, i) => { c.set(colOf(sp)); a.setXYZ(i, c.r, c.g, c.b); }); a.needsUpdate = true; }
  }

  /* ---------------- вариант b: картинки из 3D-моделей (атлас: 12 нарядов × 3 позы × 3 ракурса) ---------------- */
  const COLS = 12, ROWS = 9;
  // два атласа: обычный (64×128 на картинку) и чёткий для ближних рядов (128×256) — уровни детализации
  const PAIRS = [];
  function mkB(CW, CHh) {
  const atlas = new THREE.WebGLRenderTarget(COLS * CW, ROWS * CHh, {colorSpace: THREE.SRGBColorSpace, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter});
  // картинки уже освещены при отрисовке атласа — простой материал без расчёта света (дешевле на крупном плане толпы)
  const matB = new THREE.MeshBasicMaterial({map: atlas.texture, alphaTest: .5, side: THREE.DoubleSide});
  matB.color.setScalar(LIGHT === 'day' ? 1.0 : LIGHT === 'dusk' ? .84 : .74);   // ночью толпа читается, но свет вечерний
  matB.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = `attribute vec4 aInfo; attribute vec2 aB; uniform float uTime; uniform float uLift[${NSEC}];\n` +
      sh.vertexShader.replace('#include <uv_vertex>', `#include <uv_vertex>
    vec4 ip = modelMatrix * instanceMatrix * vec4(0., 0., 0., 1.);
    vec3 toC = cameraPosition - ip.xyz; toC.y = 0.; vec3 fw = normalize(toC);
    float rel = atan(fw.x, fw.z) - aB.x; rel = atan(sin(rel), cos(rel));
    float ang = rel > .35 ? 2. : rel < -.35 ? 0. : 1.;
    float lift = clamp(uLift[int(aInfo.x)], 0., 1.3), st = step(.3, lift);
    float pz = st < .5 ? 0. : (mod(floor(uTime * 1.6 + aInfo.y), 2.) < 1. ? 1. : 2.);
    vMapUv = (vMapUv + vec2(aInfo.z, pz * 3. + ang)) / vec2(${COLS}.0, ${ROWS}.0);`)
        .replace('#include <project_vertex>', `
    vec3 rt = vec3(fw.z, 0., -fw.x);
    float sc = aB.y, bob = lift * .12 * abs(sin(uTime * 6.6 + aInfo.y));
    vec3 wp = ip.xyz + rt * transformed.x * sc + vec3(0., transformed.y * sc + bob, 0.);
    vec4 mvPosition = viewMatrix * vec4(wp, 1.); gl_Position = projectionMatrix * mvPosition;
    if (distance(ip.xyz, cameraPosition) < 9.) gl_Position = vec4(2., 2., 2., 1.);   // шаг 6в: болельщики вплотную к камере (ТВ-камера в трибуне) не лезут в кадр`);
  };
  matB.customProgramCacheKey = () => 'fanB' + NSEC;
  const P = {atlas, matB, CW, CHh}; PAIRS.push(P); return P;
  }
  const LO = mkB(64, 128), HI = mkB(128, 256);
  const QUAD = new THREE.PlaneGeometry(.95, 1.9).translate(0, .95, 0);
  const meshB = [];
  let atlasDone = false, atlasKey = '';
  function buildB(list, pair) {
    const CH = 8, buckets = Array.from({length: CH}, () => []);
    for (const sp of list) buckets[Math.min(CH - 1, Math.floor(((Math.atan2(sp.z, sp.x) / (2 * Math.PI)) + 1) % 1 * CH))].push(sp);
    const d = new THREE.Object3D();
    for (const b of buckets) {
      if (!b.length) continue;
      const n = b.length, g = QUAD.clone(), aInfo = new Float32Array(n * 4), aB = new Float32Array(n * 2);
      g.setAttribute('aInfo', new THREE.InstancedBufferAttribute(aInfo, 4)); g.setAttribute('aB', new THREE.InstancedBufferAttribute(aB, 2));
      const m = new THREE.InstancedMesh(g, pair.matB, n);
      b.forEach((sp, i) => { d.position.set(sp.x, sp.y - .52, sp.z); d.rotation.set(0, 0, 0); d.scale.setScalar(1); d.updateMatrix(); m.setMatrixAt(i, d.matrix);
        aInfo.set([sp.sec, sp.ph, outfitOf(sp), 0], i * 4); aB.set([sp.yaw, sp.sc], i * 2); });
      m.userData.list = b; m.geometry.boundingSphere = null; m.computeBoundingSphere(); if (m.boundingSphere) m.boundingSphere.radius += 2; grp.add(m); meshB.push(m);
      info.tris += n * 2;
    }
  }
  const outfitOf = sp => sp.team === 1 ? (sp.wear === 2 ? 9 + sp.cas % 3 : 6 + (sp.cas % 3)) : sp.wear === 0 ? sp.cas % 4 : sp.wear === 1 ? 4 + sp.cas % 2 : 9 + sp.cas % 3;
  // атлас рисуется, когда загружены модели игроков (C.fanModels) и известны цвета команд
  /* шаг 6к: сцена атласа (свет, камера, фигуры) готовится один раз, её шейдеры собираются заранее и параллельно (compileAsync
     с целью — атласом); раньше 2 программы собирались по одной прямо в первом кадре (~0,6 с на ПК). ?pc6k=0 — как было. */
  let AP = null;
  function atlasScene() {
    if (AP) return AP;
    const sc = new THREE.Scene(), dl = new THREE.DirectionalLight(0xffffff, 1.6); dl.position.set(1.5, 3, 4);
    sc.add(new THREE.HemisphereLight(0xdfe8ff, 0x2a3a2a, 1.4), dl);
    const cam = new THREE.OrthographicCamera(-.48, .48, 1.92, -.02, .1, 10); cam.position.set(0, 0, 5);
    const cvk = document.createElement('canvas'); cvk.width = cvk.height = 256; const tex = C.K3.kitTexture(THREE, cvk, renderer);
    const insts = C.fanModels.map(g => { const o = C.SU.clone(g.scene); C.K3.applyKit(o, tex); return {obj: o, rig: g.rig, bones: C.bonesOf(o)}; });
    AP = {sc, cam, cvk, tex, insts, ready: Q.get('pc6k') === '0' || !renderer.compileAsync};
    if (!AP.ready) {
      for (const m of insts) sc.add(m.obj);
      const prevT = renderer.getRenderTarget(); renderer.setRenderTarget(PAIRS[0].atlas);
      AP.p = (C.compileWait ? C.compileWait(sc, cam) : renderer.compileAsync(sc, cam)).catch(() => {}).then(() => { AP.ready = true; });
      renderer.setRenderTarget(prevT);
      for (const m of insts) sc.remove(m.obj);
    }
    return AP;
  }
  /* шаг 6к: атлас рисуется по 2 наряда за кадр (раньше — все 12 разом, 216 отрисовок в одном кадре: на медленном телефоне — секунды
     перед первым кадром матча). Пока атлас не готов, болельщиков не видно (трибуны пустые доли секунды). Перекраска — разом. ?pc6k=0 — как было. */
  let job = null;
  function drawAtlas(all) {
    if (!C.fanModels || !C.posePreset || !S) return false;
    const key = S.teams.map(t => t.shirt + t.shorts).join();
    if (key === atlasKey) return true;
    const ap = atlasScene(); if (!ap.ready) return false;           // шейдеры ещё собираются — толпа появится следующим кадром
    if (!job || job.key !== key) job = {key, o: 0};
    const per = all || Q.get('pc6k') === '0' ? COLS : 2;
    const {sc, cam, cvk, tex, insts} = ap;
    const H0 = S.teams[0], A0 = S.teams[1];
    const outfits = [[H0.shirt, '#1f2937'], [H0.shirt, '#334155'], [H0.shirt, '#0f172a'], [H0.shirt, '#1f2937'], [H0.shorts, '#1f2937'], [H0.shorts, '#0f172a'],
      [A0.shirt, '#1f2937'], [A0.shirt, '#0f172a'], [A0.shorts, '#334155'], [CAS[1], '#1f2937'], [CAS[3], '#334155'], [CAS[0], '#0f172a']];
    const prev = {t: renderer.getRenderTarget(), c: renderer.getClearColor(new THREE.Color()), a: renderer.getClearAlpha()};
    renderer.setClearColor(0x000000, 0);
    if (job.o === 0) for (const {atlas} of PAIRS) { renderer.setRenderTarget(atlas); renderer.clear(); }
    for (const {atlas} of PAIRS) atlas.scissorTest = true;
    const POSES = [['bench_sit', 1], ['celebrate_arms_up', .45], ['clap_standing', .5]], ANG = [-.7, 0, .7];
    const o1 = Math.min(COLS, job.o + per);
    for (let o = job.o; o < o1; o++) {
      C.K3.drawKit(cvk, {s: outfits[o][0], sh: outfits[o][1], so: '#111827'}, {}); tex.needsUpdate = true;
      const m = insts[o % insts.length]; sc.add(m.obj);
      for (let pz = 0; pz < 3; pz++) {
        C.posePreset(m, POSES[pz][0], POSES[pz][1]);
        for (let a = 0; a < 3; a++) {
          m.obj.rotation.y = ANG[a]; m.obj.position.set(0, pz === 0 ? .05 : 0, 0); m.obj.updateMatrixWorld(true);
          for (const {atlas, CW, CHh} of PAIRS) { const x = o * CW, y = (pz * 3 + a) * CHh;
            atlas.viewport.set(x, y, CW, CHh); atlas.scissor.set(x, y, CW, CHh); renderer.setRenderTarget(atlas); renderer.render(sc, cam); }
        }
      }
      sc.remove(m.obj);
    }
    for (const {atlas} of PAIRS) { atlas.scissorTest = false; atlas.viewport.set(0, 0, atlas.width, atlas.height); atlas.scissor.set(0, 0, atlas.width, atlas.height); }
    renderer.setRenderTarget(prev.t); renderer.setClearColor(prev.c, prev.a);
    job.o = o1; if (o1 < COLS) return false;
    atlasKey = key; job = null;
    atlasDone = true; return true;                                    // шаг 6к: сцена атласа и холст формы остаются (перекраска — без новой сборки)
  }

  /* ---------------- флаги в руках фанатов (инстансы, волна в шейдере) ---------------- */
  let flags = null;
  function buildFlags(list) {
    const pick = list.filter((sp, i) => sp.team === 0 ? i % 37 === 3 : i % 23 === 5).slice(0, 90);
    const g = new THREE.PlaneGeometry(1.2, .75, 6, 1).translate(.6, 2.15, 0);
    const pole = new THREE.CylinderGeometry(.015, .015, 1.6, 4).translate(0, 1.6, 0);
    const aCol = new Float32Array(pick.length * 3);
    g.setAttribute('aCol', new THREE.InstancedBufferAttribute(aCol, 3));
    const m = new THREE.MeshBasicMaterial({side: THREE.DoubleSide, vertexColors: true});   // шаг 6д: без расчёта света — с изнанки не чернеет
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 3).fill(1), 3));
    m.onBeforeCompile = sh => { Object.assign(sh.uniforms, U);
      sh.vertexShader = 'attribute vec3 aCol; uniform float uTime;\n' + sh.vertexShader.replace('#include <color_vertex>', '#include <color_vertex>\n vColor = mix(aCol, vec3(1.), step(.33, uv.y) * step(uv.y, .66) * .85);')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\n float k = uv.x; transformed.z += sin(uv.x * 6. - uTime * 5. + float(gl_InstanceID)) * .18 * k; transformed.y += sin(uv.x * 4. - uTime * 4.) * .05 * k;'); };
    m.customProgramCacheKey = () => 'fanFlag';
    const fm = new THREE.InstancedMesh(g, m, pick.length), pm = new THREE.InstancedMesh(pole, new THREE.MeshLambertMaterial({color: 0xcbd5e1}), pick.length);
    const d = new THREE.Object3D(), c = new THREE.Color();
    pick.forEach((sp, i) => { d.position.set(sp.x, sp.y - .05, sp.z); d.rotation.set(0, sp.yaw + Math.PI / 2, 0); d.updateMatrix(); fm.setMatrixAt(i, d.matrix); pm.setMatrixAt(i, d.matrix);
      const tm = S.teams[sp.team], lum = h => { const n = parseInt(h.slice(1), 16); return ((n >> 16) * .299 + ((n >> 8) & 255) * .587 + (n & 255) * .114) / 255; };
      c.set(lum(tm.shirt) < .22 ? (lum(tm.shorts) > .35 ? tm.shorts : '#facc15') : tm.shirt); c.multiplyScalar(.85); aCol.set([c.r, c.g, c.b], i * 3); });   // тёмная форма — флаг вторым цветом (не чёрный квадрат)
    fm.frustumCulled = pm.frustumCulled = false; grp.add(fm, pm); flags = {fm, pm};
    info.tris += pick.length * 14;
  }

  /* ---------------- сборка ---------------- */
  let built = false, tier = 2;
  function rebuild() {
    for (const m of [...meshA, ...meshB]) { grp.remove(m); m.geometry.dispose(); } meshA.length = meshB.length = 0;
    if (flags) { grp.remove(flags.fm, flags.pm); flags = null; }
    info.tris = 0; spots();
    const near = SPOTS.filter(s => s.near), far = SPOTS.filter(s => !s.near);
    if (CROWD === 'a') { buildA(SPOTS, false); info.near = SPOTS.length; info.far = 0; }
    else if (CROWD === 'b') { buildB(near, tier > 1 ? HI : LO); buildB(far, LO); info.near = tier > 1 ? near.length : 0; info.far = SPOTS.length - info.near; }
    else { if (tier > 1) buildA(near, true); buildB(tier > 1 ? far : SPOTS, LO); info.near = tier > 1 ? near.length : 0; info.far = tier > 1 ? far.length : SPOTS.length; }
    buildFlags(SPOTS);
    for (const m of meshB) m.visible = atlasDone;
    built = true;
  }
  return {
    info, grp,
    update(now) {
      if (!S) return;
      if (!built) rebuild();
      if (!atlasDone && meshB.length && drawAtlas()) for (const m of meshB) m.visible = true;
      U.uTime.value = now / 1000;
      const L = U.uLift.value, secs = typeof stands !== 'undefined' && stands && stands.sectors;
      for (let i = 0; i < NSEC; i++) L[i] = secs && typeof crowdAmp === 'function' ? crowdAmp(secs[i], i, now) : 0;
      if (CHEER) for (let i = 0; i < NSEC; i++) if (secs && secs[i] && secs[i].team === 0 && i % 3 !== 1) L[i] = Math.max(L[i], 1);   // ?cheer=1 — для картинок: свои секторы встали
    },
    recolor() { if (!built) return; recolorA(); atlasKey = ''; atlasDone = false; if (meshB.length) { drawAtlas(true); } if (flags) { grp.remove(flags.fm, flags.pm); buildFlags(SPOTS); } },
    setTier(t) { tier = t; if (built && CROWD !== 'a') rebuild(); },
    atlasP() { return AP && AP.p || null; },                         // шаг 6к: шейдеры атласа собираются
    dispose() { for (const {atlas, matB} of PAIRS) { atlas.dispose(); matB.dispose(); } matA.dispose(); },   // шаг 5е: ручка — сцена пенальти пересобирает стадион при смене света
  };
}
