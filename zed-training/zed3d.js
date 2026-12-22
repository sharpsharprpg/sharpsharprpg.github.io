'use strict';
// 제드 3D 모델·동작 재생 + 기술 묶음 (app.js 보다 먼저 읽힘, 전역 gl/getJSON/Fx/loadDef/drawFx 는 호출 때 app.js 에서 찾음).
// 게임 규칙 출처(GeckoLib 4.8.6 RenderUtils.prepMatrixForBone, mod/.../client/ZedSkin.java·SkinMath.java):
//  - 뼈 행렬 = 부모 · T(-pos.x/16, pos.y/16, pos.z/16) · T(pivot) · Rz·Ry·Rx · S · T(-pivot), pivot = (-x, y, z)/16
//  - 애니메이션 회전값 = (-x, -y, +z) 도(BakedAnimationsAdapter 가 x,y 를 부정), 위치 x 는 렌더에서 부정, 크기는 그대로
//  - 스킨 꼭짓점 = Σ w·(M_j·p), p = (-x/16, y/16, z/16). 관절 크기 뼈(s_*)가 1 이 아니면 M·T(p)·Q·diag(s)·Qᵀ·T(-p)
//  - 엔티티 그리기 = 회전 (180° - yaw), 이동. 묶음 표시(vis_*)는 그 뼈 크기 x > 0.5 일 때(동작 중), 멈춤이면 기본값
const D2R = Math.PI / 180;
const Z = { ready: false, recs: {}, fetching: {} };

function zFlat(a) { const o = []; for (const e of a) { if (Array.isArray(e)) for (const x of e) o.push(x); else o.push(e); } return Float64Array.from(o); }

// 12-22 외형(크로마·양자): 메시 한 벌 만들기(관절·표시 뼈는 공용 뼈대). VAO 까지.
function zMesh(sk) {
  const M = {};
  // 꼭짓점 합치기
  let N = 0, NT = 0; for (const g of sk.groups) { N += g.v.length / 8; NT += g.i.length / 3; }
  const P = new Float32Array(N * 3), NR = new Float32Array(N * 3), UV = new Float32Array(N * 2), J = new Int32Array(N * 4), W = new Float32Array(N * 4), I = new Uint32Array(NT * 3);
  const tw = sk.texture_size[0], th = sk.texture_size[1];
  M.groups = []; let v0 = 0, t0 = 0;
  for (const g of sk.groups) {
    const n = g.v.length / 8, v = g.v;
    for (let i = 0; i < n; i++) {
      const o = i * 8, k = v0 + i;
      P[3 * k] = -v[o] / 16; P[3 * k + 1] = v[o + 1] / 16; P[3 * k + 2] = v[o + 2] / 16;
      UV[2 * k] = v[o + 3] / tw; UV[2 * k + 1] = v[o + 4] / th;
      NR[3 * k] = -v[o + 5]; NR[3 * k + 1] = v[o + 6]; NR[3 * k + 2] = v[o + 7];
      for (let q = 0; q < 4; q++) { J[4 * k + q] = g.j[4 * i + q]; W[4 * k + q] = g.w[4 * i + q]; }
    }
    const nt = g.i.length / 3;
    for (let t = 0; t < nt; t++) { // 게임은 (a,c,b) 로 내보냄(x 반전)
      I[3 * (t0 + t)] = v0 + g.i[3 * t]; I[3 * (t0 + t) + 1] = v0 + g.i[3 * t + 2]; I[3 * (t0 + t) + 2] = v0 + g.i[3 * t + 1];
    }
    M.groups.push({ name: g.name, show: g.show && g.show in Z.bidx ? Z.bidx[g.show] : -1, def: g.default !== false, v0, n, t0, nt });
    v0 += n; t0 += nt;
  }
  M.N = N; M.NT = NT; M.P = P; M.NR = NR; M.UV = UV; M.J = J; M.W = W; M.I = I;
  M.out = new Float32Array(N * 8); M.idx = new Uint32Array(NT * 3);
  M.vao = gl.createVertexArray(); M.vbo = gl.createBuffer(); M.ibo = gl.createBuffer();
  gl.bindVertexArray(M.vao); gl.bindBuffer(gl.ARRAY_BUFFER, M.vbo); gl.bufferData(gl.ARRAY_BUFFER, M.out.byteLength, gl.DYNAMIC_DRAW);
  for (const [n, sz, off] of [['aPos', 3, 0], ['aUV', 2, 12], ['aN', 3, 20]]) { const l = gl.getAttribLocation(Z.prog, n); gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, sz, gl.FLOAT, false, 32, off); }
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, M.ibo); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, M.idx.byteLength, gl.DYNAMIC_DRAW);
  gl.bindVertexArray(null);
  return M;
}
// 난이도 1 = 기본, 2 = 감전 루비(붉은색)·정복자 진주(흰색), 3 = 양자. 게임 ZedBoss.syncLook 과 같은 규칙.
const Z_LOOKS = [['base', '은하계 학살자(기본)'], ['ruby', '루비(붉은색)'], ['pearl', '진주(흰색)'], ['quantum', '양자 은하계 학살자']];
const zLookFor = (diff, rune) => diff >= 3 ? 'quantum' : diff === 2 ? (rune === 'elec' ? 'ruby' : rune === 'conq' ? 'pearl' : 'base') : 'base';
Z.look = 'base'; Z.lk = {};
function zLook(n) { // 불러오는 중이거나 파일이 없으면 null(기본 외형으로 그림)
  if (!n || n === 'base' || !Z.ready) return null; const L = Z.lk[n]; if (L) return L.ok ? L : null;
  const o = Z.lk[n] = { ok: false }, dir = 'data/zed/look/zed_' + n;
  const tx = async f => { const r = await fetch(dir + f + '.png'); if (!r.ok) throw new Error(f + ' ' + r.status); return makeTex(await createImageBitmap(await r.blob(), BMP_OPT)); };
  (async () => {
    const q = n === 'quantum', [t, g, ts, gs, sk] = await Promise.all([tx(''), tx('_glowmask'), q ? tx('_shadow') : null, q ? tx('_shadow_glowmask') : null, q ? getJSON(dir + '.skin.json') : null]);
    o.tex = t; o.glow = g; o.texS = ts || Z.texS; o.glowS = gs || Z.glowS; o.mesh = sk ? zMesh(sk) : null; o.ok = true;
  })().catch(e => console.warn('외형 ' + n + ' 을 읽지 못해 기본 외형으로 그립니다', e));
  return null;
}

async function zInit() {
  try {
    const [bj, sk, idx, tm] = await Promise.all([getJSON('data/zed/bones.json'), getJSON('data/zed/skin_full.json'), getJSON('data/zed/anim_index.json'), getJSON('data/timing.json')]);
    const bs = bj.bones, nb = bs.length;
    Z.nb = nb; Z.names = bs.map(b => b[0]); Z.par = Int32Array.from(bs.map(b => b[1])); Z.bidx = {};
    Z.piv = new Float64Array(nb * 3);
    bs.forEach((b, i) => { Z.bidx[b[0]] = i; Z.piv[3 * i] = -b[2][0] / 16; Z.piv[3 * i + 1] = b[2][1] / 16; Z.piv[3 * i + 2] = b[2][2] / 16; });
    Z.index = idx; Z.timing = tm;
    const nj = sk.joints.length; Z.nj = nj;
    Z.jb = Int32Array.from(sk.joints.map(n => (n in Z.bidx ? Z.bidx[n] : -1)));
    Z.sb = Int32Array.from(sk.scale_bones.map(n => (n && n in Z.bidx ? Z.bidx[n] : -1)));
    Z.frame = zFlat(sk.frame); Z.spiv = zFlat(sk.pivot);
    Z.WB = new Float64Array(nb * 12); Z.JM = new Float64Array(nj * 12); Z.bscale = new Float32Array(nb * 3);
    // GL
    Z.prog = prog(`#version 300 es
in vec3 aPos; in vec2 aUV; in vec3 aN; uniform mat4 uVP; out vec2 vUV; out vec3 vN;
void main(){ gl_Position=uVP*vec4(aPos,1.0); vUV=aUV; vN=aN; }`,
`#version 300 es
precision highp float; uniform sampler2D uTex; uniform sampler2D uGlow; uniform float uHasGlow; uniform float uTint; uniform float uAlpha; in vec2 vUV; in vec3 vN; out vec4 o;
void main(){ vec4 c=texture(uTex,vUV); if(c.a<0.1) discard; float g = uHasGlow>0.5 ? step(0.02, texture(uGlow,vUV).a) : 0.0;
 vec3 n=normalize(vN); float l=0.45+0.55*max(dot(n,normalize(vec3(0.3,0.8,0.5))),0.0);
 o=vec4(mix(c.rgb*l,c.rgb,g)*uTint,uAlpha); }`);
    Object.assign(Z, zMesh(sk));
    const bmp = await createImageBitmap(await (await fetch('data/zed/zed.png')).blob(), BMP_OPT);
    Z.tex = makeTex(bmp);
    try { const r = await fetch('data/zed/zed_glowmask.png'); if (r.ok) { Z.glow = makeTex(await createImageBitmap(await r.blob(), BMP_OPT)); } } catch (e) { }
    // 12-18 그림자 텍스처(게임 ZedModel: ZedShadow 는 zed_shadow, 가라앉는 중만 zed) + 발광 마스크
    try { Z.texS = makeTex(await createImageBitmap(await (await fetch('data/zed/zed_shadow.png')).blob(), BMP_OPT)); } catch (e) { ERRS.push('zed_shadow.png ' + e); }
    try { const r = await fetch('data/zed/zed_shadow_glowmask.png'); if (r.ok) { Z.glowS = makeTex(await createImageBitmap(await r.blob(), BMP_OPT)); } } catch (e) { }
    Z.ready = true;
    zHeight();
  } catch (e) { ERRS.push('zed3d ' + e + (e && e.stack ? ' ' + e.stack.split('\n')[1] : '')); }
}
function zHeight() { let ymax = 0, ymin = 1e9; for (const g of Z.groups) { if (!g.def) continue; for (let i = g.v0; i < g.v0 + g.n; i++) { const y = Z.P[3 * i + 1]; if (y > ymax) ymax = y; if (y < ymin) ymin = y; } } Z.h = ymax - ymin; }

// ---------------------------------------------------------------- 동작 자료
async function zLoadAnim(name) {
  if (Z.recs[name]) return Z.recs[name];
  if (Z.fetching[name]) return Z.fetching[name];
  return (Z.fetching[name] = (async () => {
    const o = await getJSON('data/zed/anim/' + name + '.json');
    const ba = new Array(Z.nb).fill(null);
    for (const bn in o.b) {
      const b = o.b[bn]; if (!(bn in Z.bidx)) continue;
      const rec = {};
      for (const k of ['r', 'p', 's']) if (b[k]) rec[k] = b[k].c ? { c: b[k].c } : { t: Float32Array.from(b[k].t), v: Float32Array.from(b[k].v) };
      ba[Z.bidx[bn]] = rec;
    }
    return (Z.recs[name] = { name, len: o.len, loop: o.loop, ba });
  })());
}
function zSample(c, t, o) {
  if (c.c) { o[0] = c.c[0]; o[1] = c.c[1]; o[2] = c.c[2]; return; }
  const T = c.t, V = c.v, n = T.length;
  if (t <= T[0]) { o[0] = V[0]; o[1] = V[1]; o[2] = V[2]; return; }
  if (t >= T[n - 1]) { const b = (n - 1) * 3; o[0] = V[b]; o[1] = V[b + 1]; o[2] = V[b + 2]; return; }
  let lo = 0, hi = n - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (T[m] <= t) lo = m; else hi = m; }
  const f = (t - T[lo]) / (T[hi] - T[lo]), a = lo * 3, b = hi * 3;
  o[0] = V[a] + (V[b] - V[a]) * f; o[1] = V[a + 1] + (V[b + 1] - V[a + 1]) * f; o[2] = V[a + 2] + (V[b + 2] - V[a + 2]) * f;
}
const _r = new Float64Array(3), _p = new Float64Array(3), _s = new Float64Array(3);
// 배치 P(엔티티: 위치 x,y,z, yaw 도) 를 뿌리 앞에 곱해 세계 좌표 관절 행렬을 만든다. rec 가 null 이면 바인드 포즈(멈춤).
function zPose(rec, t, pl) {
  const nb = Z.nb, W = Z.WB, ph = (180 - pl.yaw) * D2R, pc = Math.cos(ph), ps = Math.sin(ph);
  const animating = !!rec, SS = pl.scale || 1;
  if (rec) { if (rec.loop && rec.len > 0) t = t % rec.len; else t = Math.min(Math.max(t, 0), rec.len); }
  for (let i = 0; i < nb; i++) {
    _r[0] = _r[1] = _r[2] = 0; _p[0] = _p[1] = _p[2] = 0; _s[0] = _s[1] = _s[2] = 1;
    const ch = rec ? rec.ba[i] : null;
    if (ch) { if (ch.r) zSample(ch.r, t, _r); if (ch.p) zSample(ch.p, t, _p); if (ch.s) zSample(ch.s, t, _s); }
    Z.bscale[3 * i] = _s[0]; Z.bscale[3 * i + 1] = _s[1]; Z.bscale[3 * i + 2] = _s[2];
    const rx = -_r[0] * D2R, ry = -_r[1] * D2R, rz = _r[2] * D2R;
    const cx = Math.cos(rx), sx = Math.sin(rx), cy = Math.cos(ry), sy = Math.sin(ry), cz = Math.cos(rz), sz = Math.sin(rz);
    let a00 = cz * cy, a01 = cz * sy * sx - sz * cx, a02 = cz * sy * cx + sz * sx;
    let a10 = sz * cy, a11 = sz * sy * sx + cz * cx, a12 = sz * sy * cx - cz * sx;
    let a20 = -sy, a21 = cy * sx, a22 = cy * cx;
    a00 *= _s[0]; a10 *= _s[0]; a20 *= _s[0]; a01 *= _s[1]; a11 *= _s[1]; a21 *= _s[1]; a02 *= _s[2]; a12 *= _s[2]; a22 *= _s[2];
    const px = Z.piv[3 * i], py = Z.piv[3 * i + 1], pz = Z.piv[3 * i + 2];
    const tx = -_p[0] / 16 + px - (a00 * px + a01 * py + a02 * pz), ty = _p[1] / 16 + py - (a10 * px + a11 * py + a12 * pz), tz = _p[2] / 16 + pz - (a20 * px + a21 * py + a22 * pz);
    const o = i * 12, pa = Z.par[i];
    if (pa < 0) { // 부모 = 배치 P
      W[o] = SS * (pc * a00 + ps * a20); W[o + 1] = SS * (pc * a01 + ps * a21); W[o + 2] = SS * (pc * a02 + ps * a22); W[o + 3] = SS * (pc * tx + ps * tz) + pl.x;
      W[o + 4] = SS * a10; W[o + 5] = SS * a11; W[o + 6] = SS * a12; W[o + 7] = SS * ty + pl.y;
      W[o + 8] = SS * (-ps * a00 + pc * a20); W[o + 9] = SS * (-ps * a01 + pc * a21); W[o + 10] = SS * (-ps * a02 + pc * a22); W[o + 11] = SS * (-ps * tx + pc * tz) + pl.z;
    } else {
      const q = pa * 12;
      const b00 = W[q], b01 = W[q + 1], b02 = W[q + 2], b03 = W[q + 3], b10 = W[q + 4], b11 = W[q + 5], b12 = W[q + 6], b13 = W[q + 7], b20 = W[q + 8], b21 = W[q + 9], b22 = W[q + 10], b23 = W[q + 11];
      W[o] = b00 * a00 + b01 * a10 + b02 * a20; W[o + 1] = b00 * a01 + b01 * a11 + b02 * a21; W[o + 2] = b00 * a02 + b01 * a12 + b02 * a22; W[o + 3] = b00 * tx + b01 * ty + b02 * tz + b03;
      W[o + 4] = b10 * a00 + b11 * a10 + b12 * a20; W[o + 5] = b10 * a01 + b11 * a11 + b12 * a21; W[o + 6] = b10 * a02 + b11 * a12 + b12 * a22; W[o + 7] = b10 * tx + b11 * ty + b12 * tz + b13;
      W[o + 8] = b20 * a00 + b21 * a10 + b22 * a20; W[o + 9] = b20 * a01 + b21 * a11 + b22 * a21; W[o + 10] = b20 * a02 + b21 * a12 + b22 * a22; W[o + 11] = b20 * tx + b21 * ty + b22 * tz + b23;
    }
  }
  // 관절 행렬(+ 축 방향 크기)
  const JM = Z.JM;
  for (let j = 0; j < Z.nj; j++) {
    const bi = Z.jb[j], o = j * 12;
    if (bi < 0) { for (let k = 0; k < 12; k++) JM[o + k] = (k === 0 || k === 5 || k === 10) ? 1 : 0; continue; }
    const q = bi * 12;
    const sbi = Z.sb[j];
    let sx = 1, sy = 1, sz = 1;
    if (animating && sbi >= 0) { sx = Z.bscale[3 * sbi]; sy = Z.bscale[3 * sbi + 1]; sz = Z.bscale[3 * sbi + 2]; }
    if (sx === 1 && sy === 1 && sz === 1) { for (let k = 0; k < 12; k++) JM[o + k] = W[q + k]; continue; }
    // K = Q·diag(s)·Qᵀ (Q = frame, 행 우선), L = T(p)·K·T(-p)
    const f = j * 9, s3 = [sx, sy, sz];
    let k00 = 0, k01 = 0, k02 = 0, k11 = 0, k12 = 0, k22 = 0;
    for (let c = 0; c < 3; c++) { const a = Z.frame[f + c], b = Z.frame[f + 3 + c], cc = Z.frame[f + 6 + c], sc = s3[c]; k00 += sc * a * a; k01 += sc * a * b; k02 += sc * a * cc; k11 += sc * b * b; k12 += sc * b * cc; k22 += sc * cc * cc; }
    const px = Z.spiv[3 * j], py = Z.spiv[3 * j + 1], pz = Z.spiv[3 * j + 2];
    const t0 = px - (k00 * px + k01 * py + k02 * pz), t1 = py - (k01 * px + k11 * py + k12 * pz), t2 = pz - (k02 * px + k12 * py + k22 * pz);
    const b00 = W[q], b01 = W[q + 1], b02 = W[q + 2], b03 = W[q + 3], b10 = W[q + 4], b11 = W[q + 5], b12 = W[q + 6], b13 = W[q + 7], b20 = W[q + 8], b21 = W[q + 9], b22 = W[q + 10], b23 = W[q + 11];
    JM[o] = b00 * k00 + b01 * k01 + b02 * k02; JM[o + 1] = b00 * k01 + b01 * k11 + b02 * k12; JM[o + 2] = b00 * k02 + b01 * k12 + b02 * k22; JM[o + 3] = b00 * t0 + b01 * t1 + b02 * t2 + b03;
    JM[o + 4] = b10 * k00 + b11 * k01 + b12 * k02; JM[o + 5] = b10 * k01 + b11 * k11 + b12 * k12; JM[o + 6] = b10 * k02 + b11 * k12 + b12 * k22; JM[o + 7] = b10 * t0 + b11 * t1 + b12 * t2 + b13;
    JM[o + 8] = b20 * k00 + b21 * k01 + b22 * k02; JM[o + 9] = b20 * k01 + b21 * k11 + b22 * k12; JM[o + 10] = b20 * k02 + b21 * k12 + b22 * k22; JM[o + 11] = b20 * t0 + b21 * t1 + b22 * t2 + b23;
  }
}
// 한 제드 그리기. inst = { rec|null, t, x, y, z, yaw }
function zDraw(inst, VP) {
  if (!Z.ready) return;
  zPose(inst.rec, inst.t, inst);
  const K = zLook(inst.look || Z.look), M = K && K.mesh || Z;
  const JM = Z.JM, out = M.out, P = M.P, NR = M.NR, UV = M.UV, J = M.J, Wt = M.W;
  let ni = 0;
  for (const g of M.groups) {
    let vis = g.def;
    if (g.show >= 0 && inst.rec) vis = Z.bscale[3 * g.show] > 0.5;
    if (!vis) continue;
    for (let i = g.v0, e = g.v0 + g.n; i < e; i++) {
      const px = P[3 * i], py = P[3 * i + 1], pz = P[3 * i + 2], nx = NR[3 * i], ny = NR[3 * i + 1], nz = NR[3 * i + 2];
      let ax = 0, ay = 0, az = 0, bx = 0, by = 0, bz = 0;
      for (let k = 0; k < 4; k++) {
        const w = Wt[4 * i + k]; if (w === 0) continue;
        const o = J[4 * i + k] * 12;
        ax += w * (JM[o] * px + JM[o + 1] * py + JM[o + 2] * pz + JM[o + 3]);
        ay += w * (JM[o + 4] * px + JM[o + 5] * py + JM[o + 6] * pz + JM[o + 7]);
        az += w * (JM[o + 8] * px + JM[o + 9] * py + JM[o + 10] * pz + JM[o + 11]);
        bx += w * (JM[o] * nx + JM[o + 1] * ny + JM[o + 2] * nz);
        by += w * (JM[o + 4] * nx + JM[o + 5] * ny + JM[o + 6] * nz);
        bz += w * (JM[o + 8] * nx + JM[o + 9] * ny + JM[o + 10] * nz);
      }
      const l = Math.hypot(bx, by, bz) || 1, q = i * 8;
      out[q] = ax; out[q + 1] = ay; out[q + 2] = az; out[q + 3] = UV[2 * i]; out[q + 4] = UV[2 * i + 1]; out[q + 5] = bx / l; out[q + 6] = by / l; out[q + 7] = bz / l;
    }
    M.idx.set(M.I.subarray(3 * g.t0, 3 * (g.t0 + g.nt)), ni); ni += 3 * g.nt;
  }
  if (!ni) return;
  gl.useProgram(Z.prog); gl.uniformMatrix4fv(gl.getUniformLocation(Z.prog, 'uVP'), false, VP);
  gl.uniform1f(gl.getUniformLocation(Z.prog, 'uTint'), inst.tint || 1);
  const T = K || Z, sh = inst.skin === 'shadow' && T.texS, al = inst.alpha === undefined ? 1 : inst.alpha, gtex = sh ? T.glowS : T.glow;
  gl.uniform1f(gl.getUniformLocation(Z.prog, 'uAlpha'), al);
  gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, sh ? T.texS : T.tex); gl.uniform1i(gl.getUniformLocation(Z.prog, 'uTex'), 0);
  gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, gtex || (sh ? T.texS : T.tex)); gl.uniform1i(gl.getUniformLocation(Z.prog, 'uGlow'), 1); gl.uniform1f(gl.getUniformLocation(Z.prog, 'uHasGlow'), gtex ? 1 : 0);
  gl.activeTexture(gl.TEXTURE0);
  gl.bindVertexArray(M.vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, M.vbo); gl.bufferSubData(gl.ARRAY_BUFFER, 0, out);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, M.ibo); gl.bufferSubData(gl.ELEMENT_ARRAY_BUFFER, 0, M.idx.subarray(0, ni));
  gl.enable(gl.DEPTH_TEST);
  if (al < 1) { gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA); } else gl.disable(gl.BLEND);
  gl.drawElements(gl.TRIANGLES, ni, gl.UNSIGNED_INT, 0);
  gl.disable(gl.BLEND);
  gl.bindVertexArray(null);
}

// ---------------------------------------------------------------- 동작 목록(이름 → 한국어 설명)
const MOTION_GROUPS = [
  ['서기·이동', [['idle', '서 있기(기본)'], ['idle2', '서 있기 변형 2'], ['idle3', '서 있기 변형 3(길게)'], ['idle_in', '걷다가 멈춤(서기로 들어감)'], ['idle_fast_in', '달리다 멈춤'], ['idle_haste_in', '질주하다 멈춤'],
    ['walk', '걷기'], ['run', '달리기'], ['sprint', '질주'], ['walk_in', '걷기 시작(멈췄다 출발)'], ['run_in', '달리기 시작'], ['sprint_in', '질주 시작'],
    ['homeguard', '귀환 경계 서기'], ['homeguard_idle_in', '귀환 경계 자세로 들어감'], ['homeguard_run_in', '귀환 경계 달리기 시작'], ['homeguard_to_run', '귀환 경계에서 달리기로'], ['homeguard_to_fast', '귀환 경계에서 빠른 달리기로'],
    ['shadow_idle', '그림자 서 있기'], ['shadow_dash', '그림자 돌진 자세(반복)']]],
  ['Q 표창', [['shuriken', 'Q 표창 던지기(정면)'], ['shuriken_fast', 'Q 빠른 시전'], ['shuriken_90', '이동 중 Q: 오른쪽 90도'], ['shuriken_m90', '이동 중 Q: 왼쪽 90도'], ['shuriken_180', '이동 중 Q: 뒤 오른쪽'], ['shuriken_m180', '이동 중 Q: 뒤 왼쪽'],
    ['shuriken_to_idle', 'Q 뒤 서기로 마무리'], ['shuriken_to_run', 'Q 뒤 달리기로 마무리'], ['spinning_shuriken', '회전 표창 연출(18초)']]],
  // 12-18 이동 중 시전(motion_extra/movecast.py): 하체 = run 주기를 이동 방향(Q 방향판과 같은 부호: 90 오른쪽·m90 왼쪽·180/m180 뒤 오른쪽/왼쪽, 뒤는 뒷걸음)으로, 상체 = 기술 원본
  ['이동 중 시전', [].concat(...[['shadow_cast', 'W'], ['slash', 'E'], ['attack1', '평타 1'], ['attack2', '평타 2'], ['attack3', '치명 평타'], ['passive1', '약자 멸시 1']].map(([n, k]) =>
    [['0', '앞'], ['90', '오른쪽'], ['m90', '왼쪽'], ['180', '뒤 오른쪽'], ['m180', '뒤 왼쪽']].filter(([d]) => !(n === 'shadow_cast' && d === '0')).map(([d, t]) => [n + '_' + d, '이동 중 ' + k + ': ' + t])))],
  ['W 그림자', [['shadow_cast', 'W 그림자 시전'], ['shadow_cast_fast', 'W 빠른 시전'], ['shadow_cast_move', '달리며 W 시전']]],
  ['E 베기', [['slash', 'E 베기'], ['slash_fast', 'E 빠른 베기'], ['slash_to_idle', 'E 뒤 서기로 마무리'], ['slash_to_run', 'E 뒤 달리기로 마무리'], ['slash_to_fast', 'E 뒤 빠른 달리기로 마무리']]],
  ['R 궁극기', [['mark_vanish', 'R 땅속으로 가라앉음'], ['mark_dash', 'R 돌진(반복)'], ['mark_strike', 'R 일격']]],
  ['평타', [['attack1', '평타 1'], ['attack2', '평타 2'], ['strike3', '평타 3'], ['strike4', '평타 4'], ['attack3', '치명 평타(attack3)'], ['combo', '평타 연속(옛 연계)'],
    ['attack1_to_run', '평타 1 뒤 달리기로'], ['attack1_to_fast', '평타 1 뒤 빠른 달리기로'], ['attack2_to_run', '평타 2 뒤 달리기로'], ['attack2_to_fast', '평타 2 뒤 빠른 달리기로'],
    ['attack3_to_run', '치명 평타 뒤 달리기로'], ['attack3_to_fast', '치명 평타 뒤 빠른 달리기로'], ['strike3_to_run', '평타 3 뒤 달리기로'], ['strike3_to_fast', '평타 3 뒤 빠른 달리기로'], ['strike4_to_run', '평타 4 뒤 달리기로'], ['strike4_to_fast', '평타 4 뒤 빠른 달리기로']]],
  ['약자 멸시 평타', [['passive1', '약자 멸시 평타 1'], ['passive2', '약자 멸시 평타 2'], ['passive3', '약자 멸시 평타 3'],
    ['passive1_to_run', '멸시 1 뒤 달리기로'], ['passive1_to_fast', '멸시 1 뒤 빠른 달리기로'], ['passive2_to_run', '멸시 2 뒤 달리기로'], ['passive2_to_fast', '멸시 2 뒤 빠른 달리기로'], ['passive3_to_run', '멸시 3 뒤 달리기로'], ['passive3_to_fast', '멸시 3 뒤 빠른 달리기로']]],
  ['연출·기타', [['swap', '분신과 위치 교환'], ['spawn', '소환 등장'], ['death', '죽음'], ['respawn', '부활'], ['recall', '귀환 시전(채널)'], ['recall_winddown', '귀환 도착 마무리'], ['laugh', '처치 웃음'], ['taunt', '도발'], ['taunt_shen', '도발(신)'],
    ['joke_windup', '장난 시작'], ['joke_loop', '장난 반복'], ['dance_leadin', '춤 시작'], ['dance', '춤 반복'], ['channel_windup', '정신 집중 시작'], ['channel', '정신 집중 반복']]],
];

// ---------------------------------------------------------------- 기술 묶음(게임 코드 시점 그대로)
// 시점 근거: timing.json(길이·판정 틱), combo/Acts.java(WAct/EAct/QAct/RAct/ComboAct), entity/ZedBoss.java(startMark/tickMark/passive), entity/RazorShuriken.java(SPEED 1.5/틱·시작 앞 1.2·높이 2.6), entity/ZedShadow.java(그림자 속도 2.5/틱)
const TK = n => n / 20;
function tmA(name) { return (Z.timing && Z.timing.actions && Z.timing.actions[name]) || {}; }
function tmLen(name, def) { const a = tmA(name); return a.len !== undefined ? a.len : def; }
function tmJudge(name, def) { const a = tmA(name); return a.judge && a.judge.length ? a.judge[0] : def; }
const FACE = (x, z) => Math.atan2(-x, z) / D2R; // 마인크래프트 yaw(0 = +z, 90 = -x)

// 동작 구간: [시작 초, 동작 이름]. 끝(해당 동작 길이 틱)이 지나면 마무리 동작(_to_idle 이 있을 때) 뒤 idle.
function segsFor(action, startSec) {
  const L = TK(tmLen(action, (Z.index[action] ? Z.index[action].len * 20 : 20)));
  const s = [{ at: startSec, anim: action }];
  const fin = action.replace('_fast', '') + '_to_idle';
  const tail = startSec + L;
  if (Z.index[fin]) { s.push({ at: tail, anim: fin }); s.push({ at: tail + Z.index[fin].len, anim: 'idle', loop: true }); } else s.push({ at: tail, anim: 'idle', loop: true });
  return s;
}
const TARGET_BOX_H = 1.8;
// 12-18 그림자(ZedShadow) 항목: skin/alpha 는 게임 ZedModel.getTextureResource·ZedShadow.alpha() 와 같게. vis 는 path 가 정함.
const SH_A = 0.6, RISE_T = 10 / 20, FADE_T = 8 / 20;
const sstep = x => { x = Math.min(1, Math.max(0, x)); return x * x * (3 - 2 * x); };
const shRise = (t, t0) => SH_A * Math.min(1, Math.max(0, (t - t0) / RISE_T)); // D_RISE 이후 0 → 0.6(10틱)
const shFade = (t, f0) => 1 - sstep((t - f0 + 1 / 20) / FADE_T);              // D_FADE 이후 8틱 smoothstep(게임 (경과+1)/FADE)
const shadowZ = (id, segs, path, alpha, skin) => ({ id, shadow: true, segs, path, alpha, skin: skin || (() => 'shadow') });
function techSpecs() {
  const T = []; const tz = 3; // 대상 위치(E·평타·약자 멸시)
  const body = (segs, path) => ({ id: 'body', segs, path: path || (() => ({ x: 0, z: 0, yaw: 0, vis: true })) });
  // Q (방향 0): 시전 0 틱, 판정(발사) 5 틱. 표창은 제드 앞 1.2·높이 2.6 에서 틱당 1.5 블록, 사거리 20 에서 사라짐(RazorShuriken).
  { const fire = TK(tmJudge('shuriken', 5)), tgz = 8, spd = 1.5 * 20, range = 20;
    const a = t => ({ x: 0, y: 2.6, z: 1.2 + spd * Math.min(Math.max(t - fire, 0), range / spd), yaw: 0 });
    const hit = fire + (tgz - 1.4 - 1.2) / spd;
    T.push({ key: 'q', label: 'Q 표창 (방향 0)', desc: '표창을 던지고 날아가 대상에 적중', target: { x: 0, z: tgz }, zeds: [body(segsFor('shuriken', 0))],
      events: [{ t: fire, fx: 'q_mis', mode: 'on', a, fyaw: true, tag: '표창' }, { t: fire + range / spd, stop: 'q_mis' }, { t: hit, fx: 'q_tar', mode: 'hit', a: () => ({ x: 0, y: 0.9, z: tgz, yaw: 0 }) }], cam: { tz: 4, dist: 15 } });
    // 12-18 q_tar_double: 같은 Q 의 그림자 표창(제드 옆 2블록)이 같은 대상에 두 번째로 맞으면 Q_tar_double(게임 RazorShuriken Q_HIT)
    const b2 = t => ({ x: 2, y: 2.6, z: 1.2 + spd * Math.min(Math.max(t - fire, 0), range / spd), yaw: 0 });
    // 그림자: 게임 ZedShadow — Q 시작(0틱)에 aimAt+playAnim(SHURIKEN) 하고 17틱 뒤 동작 0 → shadow_idle 반복, 투명도 0.6, 텍스처 zed_shadow
    const shQ = shadowZ('shadowQ', [{ at: 0, anim: 'shuriken' }, { at: TK(tmLen('shuriken', 17)), anim: 'shadow_idle', loop: true }], () => ({ x: 2, z: 0, yaw: 0, vis: true }), () => SH_A);
    T.push({ key: 'q2', label: 'Q 이중 적중 (제드+그림자)', desc: '두 표창이 같은 대상에: 첫 적중 q_tar, 두 번째 q_tar_double (그림자 모델 포함)', target: { x: 0, z: tgz }, zeds: [body(segsFor('shuriken', 0)), shQ],
      events: [{ t: fire, fx: 'q_mis', mode: 'on', a, fyaw: true, tag: '표창' }, { t: fire, fx: 'q_mis', mode: 'on', a: b2, fyaw: true, tag: '그림자 표창' }, { t: fire + range / spd, stop: 'q_mis' },
        { t: hit, fx: 'q_tar', mode: 'hit', a: () => ({ x: 0, y: 0.9, z: tgz, yaw: 0 }) }, { t: hit + 0.05, fx: 'q_tar_double', mode: 'hit', a: () => ({ x: 0, y: 0.9, z: tgz, yaw: 0 }) }], cam: { tz: 4, dist: 15 } }); }
  // W: 시전 0, 판정 4 틱에서 그림자가 제드 자리에서 앞으로 틱당 2.5 블록(최대 14)으로 날고, 도착하면 W_Mis 멈춤 + W_tar
  { const j = TK(tmJudge('shadow_cast', 4)), D = 14, spd = 2.5 * 20, arr = j + D / spd;
    const a = t => ({ x: 0, y: 0, z: spd * Math.min(Math.max(t - j, 0), D / spd), yaw: 0 });
    // 그림자: 게임 Acts.WAct.spawn — 판정 틱에 제드 자리에 생성, dashTo(2.5/틱) 동안 D_HIDE(안 보임), 도착(cancelDash)에 rise() = 0 → 0.6(10틱) 뒤 shadow_idle 로 서 있음(수명 105틱)
    const shW = shadowZ('shadowW', [{ at: arr, anim: 'shadow_idle', loop: true }], t => ({ x: 0, z: D, yaw: 0, vis: t >= arr }), t => shRise(t, arr));
    T.push({ key: 'w', label: 'W 그림자', desc: '그림자를 앞으로 보내 도착 지점에 소용돌이 (도착 뒤 그림자 모델이 나타나 서 있음)', zeds: [body(segsFor('shadow_cast', 0)), shW],
      events: [{ t: j, fx: 'w_mis', mode: 'on', a, fyaw: true, tag: '그림자' }, { t: arr, stop: 'w_mis' }, { t: arr, fx: 'w_tar', mode: 'on', a: () => ({ x: 0, y: 0, z: D, yaw: 0 }), fyaw: true }, { t: arr, fx: 'w_cloneswap_buf', mode: 'on', a: () => ({ x: 0, y: 0, z: D, yaw: 0 }), fyaw: true }, { t: arr + 1.6, stop: 'w_tar', kill: true }, { t: arr + 1.6, stop: 'w_cloneswap_buf', kill: true }], cam: { tz: 7, dist: 20 } }); }
  // E: 시전 0 틱에 E_cas(본체에 붙음), 판정 4 틱에 대상에 E_tar
  { const j = TK(tmJudge('slash', 4));
    T.push({ key: 'e', label: 'E 베기', desc: '시전 고리 + 판정 때 대상에 적중 효과', target: { x: 0, z: tz }, zeds: [body(segsFor('slash', 0))],
      events: [{ t: 0, fx: 'e_cas', mode: 'on', a: () => ({ x: 0, y: 0, z: 0, yaw: 0 }), fyaw: true }, { t: j, fx: 'e_tar', mode: 'hit', a: () => ({ x: 0, y: 0.9, z: tz, yaw: 0 }) }], cam: { tz: 1.5, dist: 13 } }); }
  // R: 0 틱 R_cas(시전 자리) + 가라앉는 제드, 5 틱 돌진(본체 보임, R_Dash, 목적지 = 대상 뒤 2.5), SJ = RJ - 일격 판정 틱에 일격, RJ(19)에 표식 4종, +43 예고 → 박동, +48 갈고리, +60 터짐
  for (const kill of [false, true]) {
    const RJ = tmJudge('mark_vanish', 19), SJ = RJ - tmJudge('mark_strike', 10), tgz = 6, dz = tgz + 2.5;
    const bodyPath = t => {
      const k = t * 20; let z = 0;
      if (k >= 5) { const u = Math.min(1, Math.max(0, (k - 5) / 12)); z = dz * u * u; }
      const yaw = k > SJ ? 180 : 0; // SJ 이후 대상(뒤쪽)을 바라봄
      return { x: 0, z, yaw, vis: k >= 5 };
    };
    const VL = tmLen('mark_vanish', 14), sinkPath = t => { const k = t * 20; return { x: 0, z: 0, yaw: 0, vis: k < VL - 1 || k >= RJ + 3 }; };
    // 게임: R 그림자 sink = ZedShadow. 가라앉는 구간(sinking(): MARK_VANISH 동작 중)은 zed 텍스처·불투명, 숨김(VL-1 틱) → RJ+3 틱에 rise() 로 shadow 텍스처 0→0.6, shadow_idle
    const sinkSh = { skin: t => (t * 20 < VL ? 'zed' : 'shadow'), alpha: t => (t * 20 < VL ? 1 : shRise(t, TK(RJ + 3))) };
    // 게임 RAct(4틱): 대상 둘레 반지름 max(6,min(10,본체-대상 거리)), 본체 쪽에서 ±120도에 돌진 그림자 2기 생성 → 6~17틱 (u²) 로 목적지로 날고 18~21 틱은 속도 유지, RJ+3 틱 poofNow(8틱 흐려짐)
    const dashSh = [1, -1].map((sg, i) => {
      const off = [0 - 0, 0 - tgz], a0 = Math.atan2(off[1], off[0]), r = Math.max(6, Math.min(10, Math.hypot(off[0], off[1]))), a = a0 + sg * 120 * D2R;
      const st = [Math.cos(a) * r, tgz + Math.sin(a) * r], dst = [0, dz];
      const pos = k => { if (k <= 6) return st; if (k <= 17) { const u = ((k - 6) / 11) ** 2; return [st[0] + (dst[0] - st[0]) * u, st[1] + (dst[1] - st[1]) * u]; } const p17 = pos(17), p16 = pos(16), n = Math.min(k, 21) - 17; return [p17[0] + (p17[0] - p16[0]) * n, p17[1] + (p17[1] - p16[1]) * n]; };
      const FD = (x, z) => FACE(x, z), t6 = TK(6), P = t => { const f = t * 20; if (f <= 6) return st; if (f <= 17) return pos(f); const p17 = pos(17), p16 = pos(16), n = Math.min(f, 21) - 17; return [p17[0] + (p17[0] - p16[0]) * n, p17[1] + (p17[1] - p16[1]) * n]; };
      const yaw0 = FD(0 - st[0], tgz - st[1]);
      return shadowZ('dash' + i, [{ at: TK(4), anim: 'shadow_idle', loop: true }, { at: t6, anim: 'shadow_dash', loop: true }], t => {
        const f = t * 20, p = P(t), k = Math.min(17, Math.max(6, Math.floor(f))), q = f < 6 ? st : pos(k - 1);
        return { x: p[0], z: p[1], yaw: f < 6 ? yaw0 : FD(dst[0] - q[0], dst[1] - q[1]), vis: f >= 4 && f < 22 + 8 };
      }, t => (t * 20 < RJ + 3 ? SH_A : SH_A * shFade(t, TK(RJ + 3))));
    });
    const hitA = () => ({ x: 0, y: 0, z: tgz, yaw: 180 });
    const t0 = TK(RJ);
    T.push({ key: kill ? 'r_kill' : 'r', label: kill ? 'R 궁극기 (표식 터짐: 처치)' : 'R 궁극기 (표식 터짐: 미처치)', desc: '가라앉음 → 돌진 → 일격 → 표식 → 예고·박동 → 터짐', target: { x: 0, z: tgz },
      zeds: [Object.assign(shadowZ('sink', [{ at: 0, anim: 'mark_vanish' }, { at: TK(VL), anim: 'shadow_idle', loop: true }], sinkPath, sinkSh.alpha, sinkSh.skin)), ...dashSh,
        { id: 'body', segs: [{ at: TK(5), anim: 'mark_dash', loop: true }, { at: TK(SJ), anim: 'mark_strike' }, { at: TK(SJ + tmLen('mark_strike', 22)), anim: 'idle', loop: true }], path: bodyPath }],
      events: [
        { t: 0, fx: 'r_cas', mode: 'at', a: () => ({ x: 0, y: 0, z: 0, yaw: 0 }) },
        { t: 0, fx: 'r_cloneswap_buf', mode: 'on', a: () => ({ x: 0, y: 0, z: 0, yaw: 0 }), fyaw: true, tag: 'R 그림자' }, // 12-18 게임 Acts: R 그림자에 붙임
        { t: TK(5), fx: 'r_dash', mode: 'on', a: t => { const p = bodyPath(t); return { x: 0, y: 0, z: p.z, yaw: 0 }; }, fyaw: true, tag: '본체' }, { t: TK(18), stop: 'r_dash' },
        { t: t0, fx: 'r_tar_impact', mode: 'hit', a: hitA }, { t: t0, fx: 'r_tar_targetmarker', mode: 'hit', a: hitA }, { t: t0, fx: 'r_target_tell', mode: 'hit', a: hitA }, { t: t0, fx: 'r_tar_delayeddamage', mode: 'hit', a: hitA },
        { t: t0 + TK(43), stop: 'r_target_tell', kill: true }, { t: t0 + TK(43), fx: 'r_buf_tell', mode: 'hit', a: hitA },
        // 12-18 게임 ZedBoss: 표식 내내 14틱마다 갈고리(markTicks 59·45·31·17·3 남음 = 시작 +1·15·29·43·57틱)
        ...[1, 15, 29, 43, 57].map(k => ({ t: t0 + TK(k), fx: 'r__child_slashes', mode: 'hit', a: hitA })), { t: t0 + TK(60), stop: 'r__child_slashes', kill: true }, { t: t0 + TK(60), stop: 'r_cloneswap_buf', kill: true },
        { t: t0 + TK(60), stop: 'r_tar_targetmarker', kill: true }, { t: t0 + TK(60), stop: 'r_target_tell', kill: true }, { t: t0 + TK(60), stop: 'r_buf_tell', kill: true }, { t: t0 + TK(60), stop: 'r_tar_delayeddamage', kill: true },
        { t: t0 + TK(60), fx: kill ? 'r_tar_pop_kill' : 'r_tar_pop_nokill', mode: 'hit', a: hitA }], cam: { tz: 4, dist: 16 } });
  }
  // 평타: 동작 시작 0, 판정 틱에 BA_cas(본체에 붙음). 평타 3·4 = strike3·4. 치명 = attack3(BA_Cas_3).
  const aa = (key, label, anim, fx, passive) => {
    const j = TK(tmJudge(anim, 5));
    const ev = [{ t: j, fx, mode: 'on', a: () => ({ x: 0, y: 0, z: 0, yaw: 0 }), fyaw: true }];
    ev.push({ t: j, fx: 'ba_tar', mode: 'hit', a: () => ({ x: 0, y: 0.9, z: tz, yaw: 0 }) }); // 12-18 평타 적중 다시 켬(게임 Acts 와 같음)
    if (passive) ev.push({ t: j, fx: 'passive_proc_tar', mode: 'hit', a: () => ({ x: 0, y: 0.9, z: tz, yaw: 0 }) });
    T.push({ key, label, desc: passive ? '약자 멸시 평타: 베기 + 대상(체력 50% 이하)에 발동 효과' : '평타 베기', target: { x: 0, z: tz }, zeds: [body(segsFor(anim, 0))], events: ev, cam: { tz: 1.5, dist: 13 } });
  };
  aa('aa1', '평타 1', 'attack1', 'ba_cas_1'); aa('aa2', '평타 2', 'attack2', 'ba_cas_2'); aa('aa3', '평타 3', 'strike3', 'ba_cas_3'); aa('aa4', '평타 4', 'strike4', 'ba_cas_4'); aa('aac', '치명 평타', 'attack3', 'ba_cas_3');
  aa('passive1', '약자 멸시 (평타 1)', 'passive1', 'ba_cas_3', true); aa('passive2', '약자 멸시 (평타 2)', 'passive2', 'ba_cas_3', true); aa('passive3', '약자 멸시 (평타 3)', 'passive3', 'ba_cas_3', true);
  return T;
}

// ---------------------------------------------------------------- 장면 재생기(여러 이펙트 + 제드)
const SC = { spec: null, t: 0, live: [], evi: 0, dur: 0, ended: false, seed: 500 };
async function scLoad(spec) {
  const files = new Set(spec.events.filter(e => e.fx).map(e => e.fx));
  for (const f of files) { await loadDef(f); const q = qfxName(f, 'quantum'); if (q !== f && Z.look === 'quantum') await loadDef(q); }
  const anims = new Set(); for (const z of spec.zeds) for (const s of z.segs) anims.add(s.anim);
  for (const a of anims) await zLoadAnim(a);
  let dur = 0;
  for (const e of spec.events) { if (e.fx) { const d = RES.defs[e.fx]; dur = Math.max(dur, e.t + (d ? d.duration : 2)); } else dur = Math.max(dur, e.t); }
  for (const z of spec.zeds) { const s = z.segs[z.segs.length - 1]; dur = Math.max(dur, s.at + 0.5); }
  spec.events.sort((a, b) => a.t - b.t);
  spec.dur = Math.max(dur + 0.3, 1);
}
function scReset(spec) { scRelease(); SC.spec = spec; SC.t = 0; SC.live = []; SC.evi = 0; SC.ended = false; SC.seed = 500; SC.dur = spec.dur; }
function scRelease() { for (const L of SC.live) L.fx.release(); SC.live = []; }
function scApply(L, t, first) {
  const fx = L.fx; if (fx.ending && !first) return;
  if (L.mode === 'on' || first) {
    const p = L.ev.a(t); fx.ax = p.x; fx.ay = p.y; fx.az = p.z;
    if (L.ev.fyaw || first) { const r = p.yaw * D2R; fx.cy = Math.cos(r); fx.sy = Math.sin(r); }
  }
}
function scEvent(ev) {
  if (ev.stop) { for (let i = SC.live.length - 1; i >= 0; i--) { const L = SC.live[i]; if (L.ev.fx === ev.stop) { if (ev.kill) { L.fx.release(); SC.live.splice(i, 1); } else L.fx.ending = true; } } return; }
  const qn = qfxName(ev.fx, Z.look), def = RES.defs[qn] || RES.defs[ev.fx]; if (!def) return; if (qn !== ev.fx && !RES.defs[qn]) loadDef(qn); /* 외형 = 양자면 양자 이펙트(처음 고른 직후엔 불러오는 동안 지금 것) */
  const fx = new Fx(def, ++SC.seed); const L = { fx, ev, mode: ev.mode };
  SC.live.push(L); scApply(L, SC.t, true);
}
function scAdvance(dt) {
  if (!SC.spec || SC.ended) return;
  let rem = dt;
  while (rem > 1e-6) {
    while (SC.evi < SC.spec.events.length && SC.spec.events[SC.evi].t <= SC.t + 1e-6) scEvent(SC.spec.events[SC.evi++]);
    let s = Math.min(rem, 1 / 30);
    if (SC.evi < SC.spec.events.length) { const gap = SC.spec.events[SC.evi].t - SC.t; if (gap > 1e-6 && gap < s) s = gap; }
    for (const L of SC.live) scApply(L, SC.t, false);
    for (const L of SC.live) L.fx.step(s);
    SC.t += s; rem -= s;
    for (let i = SC.live.length - 1; i >= 0; i--) if (SC.live[i].fx.finished()) { SC.live[i].fx.release(); SC.live.splice(i, 1); }
    if (SC.t >= SC.dur) { SC.ended = true; break; }
  }
  for (const L of SC.live) scApply(L, SC.t, false);
}
function scSeek(t) { scReset(SC.spec); scAdvance(t); SC.ended = SC.t >= SC.dur; }
function zedSegAt(z, t) {
  let seg = z.segs[0];
  for (const s of z.segs) if (s.at <= t + 1e-9) seg = s;
  const rec = Z.recs[seg.anim];
  return { rec: seg.loop ? Object.assign({}, rec, { loop: true }) : (rec ? Object.assign({}, rec, { loop: false }) : rec), t: Math.max(0, t - seg.at), name: seg.anim };
}
function scZeds() {
  const r = [];
  for (const z of SC.spec.zeds) {
    const p = z.path(SC.t); if (!p.vis) continue;
    const s = zedSegAt(z, SC.t);
    r.push({ rec: s.rec, t: s.t, x: p.x, y: 0, z: p.z, yaw: p.yaw, anim: s.name, id: z.id, shadow: !!z.shadow, skin: z.skin ? z.skin(SC.t) : 'zed', alpha: z.alpha ? z.alpha(SC.t) : 1 });
  }
  return r;
}
