/* 12-19 바닥 = 소환사의 협곡(map11) 이동 격자(AIPath.aimesh_ngrid)로 만든 바닥·장애물. 원본 그림·모델은 가져오지 않고 격자 값(걸을 수 있는 칸·높이)만 써서 직접 칠한 색으로 그림.
   play.js·app.js 는 건드리지 않고 gl.drawArrays 를 감싸 격자 그리는 호출 자리에서 바닥을 먼저 그림(깊이 씀).
   축척: LoL 900 유닛 = 룸 20 블록 (play.js PL_R_RANGE = 625*20/900 과 같은 식). 룸 원점 = 지도 가운데 (유닛 7425, 7425; map11.bin.json mMinimapBackgroundConfig mSize 14850).
   방향: 룸 x = (lx - 7425)*K, 룸 z = -(lz - 7425)*K → 롤 +z(북, 격자 위쪽) = 룸 -z (이전 규칙 "그림 위쪽 = 룸 -z" 와 같음).
   칸: walk.bin 한 바이트 = 0 걸음 / 1 벽(솟은 장애물로 그림) / 2 바깥 벽. 격자 밖도 벽. 칸 (ix,iz) 중심 = (minx+(ix+.5)*cell, minz+(iz+.5)*cell). */
const FLOOR = (function () {
  const F = { on: false, ready: false, walk: null, J: null, tex: null, prog: null, vao: null, vp: null, vpLoc: null, wprog: null, wvao: null, wn: 0, wvpLoc: null };
  try { F.on = localStorage.getItem('fxroom3d.floorMap') === '1'; } catch (e) { }
  const WH = 2.5; /* 솟은 장애물 높이(블록) */
  function cellAt(x, z) {
    const J = F.J; if (!J || !F.walk) return 0;
    const lx = x / J.k + J.cx, lz = -z / J.k + J.cz, ix = Math.floor((lx - J.minx) / J.cell), iz = Math.floor((lz - J.minz) / J.cell);
    if (ix < 0 || iz < 0 || ix >= J.nx || iz >= J.nz) return 2;
    return F.walk[iz * J.nx + ix];
  }
  F.blocked = function (x, z) { return !!(F.on && F.walk && cellAt(x, z) !== 0); };
  /* 걸어서 이동: 벽에 닿으면 벽을 따라 미끄러지거나 멈춤. 이미 벽 안이면 막지 않음(빠져나오게). */
  F.move = function (fx, fz, tx, tz) {
    if (!F.on || !F.walk || F.blocked(fx, fz)) return [tx, tz];
    const dx = tx - fx, dz = tz - fz, dist = Math.hypot(dx, dz); if (dist < 1e-9) return [tx, tz];
    const n = Math.max(1, Math.ceil(dist / 0.3)), sx = dx / n, sz = dz / n; let cx = fx, cz = fz;
    for (let i = 0; i < n; i++) {
      const nx = cx + sx, nz = cz + sz;
      if (!F.blocked(nx, nz)) { cx = nx; cz = nz; } else if (!F.blocked(nx, cz)) cx = nx; else if (!F.blocked(cx, nz)) cz = nz; else break;
    }
    return [cx, cz];
  };
  /* 그림자(롤 W) 도착점: 목표가 벽 밖이면 그대로. 벽 안이면 시작→목표 직선에서 maxRange 안의 벽 너머 가장 가까운 걸을 수 있는 칸, 없으면 시작점 쪽 벽 앞 마지막 걸을 수 있는 칸. */
  F.shadowEnd = function (fx, fz, tx, tz, maxRange) {
    if (!F.on || !F.walk || !F.blocked(tx, tz)) return [tx, tz];
    const dx = tx - fx, dz = tz - fz, dist = Math.hypot(dx, dz); if (dist < 1e-9) return [fx, fz];
    const ux = dx / dist, uz = dz / dist, st = 0.15;
    for (let s = dist; s <= maxRange; s += st) { const px = fx + ux * s, pz = fz + uz * s; if (!F.blocked(px, pz)) return [px, pz]; }
    for (let s = dist; s >= 0; s -= st) { const px = fx + ux * s, pz = fz + uz * s; if (!F.blocked(px, pz)) return [px, pz]; }
    return [fx, fz];
  };
  window.floorBlocked = F.blocked; window.floorMove = F.move; window.floorShadowEnd = F.shadowEnd; window.floorClamp = F.move;
  const VS = '#version 300 es\nin vec3 aPos; in vec2 aUV; uniform mat4 uVP; out vec2 vUV; void main(){ vUV = aUV; gl_Position = uVP * vec4(aPos,1.0); }';
  const FS = '#version 300 es\nprecision mediump float; in vec2 vUV; uniform sampler2D uTex; out vec4 o; void main(){ vec3 c = texture(uTex, vUV).rgb; o = vec4(c * 0.85, 1.0); }';
  const WVS = '#version 300 es\nin vec3 aPos; in vec3 aCol; uniform mat4 uVP; out vec3 vC; void main(){ vC = aCol; gl_Position = uVP * vec4(aPos,1.0); }';
  const WFS = '#version 300 es\nprecision mediump float; in vec3 vC; out vec4 o; void main(){ o = vec4(vC, 1.0); }';
  function buildWalls() {
    const J = F.J, w = F.walk, nx = J.nx, nz = J.nz, out = [];
    const X = ix => (J.minx + ix * J.cell - J.cx) * J.k, Z = iz => -(J.minz + iz * J.cell - J.cz) * J.k; /* 칸 모서리 (iz 큰 쪽 = 북 = 룸 -z) */
    const q = (a, b, c, d, col) => { for (const p of [a, b, c, a, c, d]) out.push(p[0], p[1], p[2], col[0], col[1], col[2]); };
    const isW = (ix, iz) => !(ix >= 0 && iz >= 0 && ix < nx && iz < nz) || w[iz * nx + ix] !== 0; /* 12-19 사용자 "벽 이어지게": 안쪽 벽(2)도 벽으로 쳐서 걸을 수 있는 칸 쪽 면만 그림, 윗면은 모든 벽 칸 → 이어진 벽 덩어리 */
    for (let iz = 0; iz < nz; iz++) for (let ix = 0; ix < nx; ix++) {
      if (w[iz * nx + ix] === 0) continue;
      const x0 = X(ix), x1 = X(ix + 1), zs = Z(iz), zn = Z(iz + 1), v = 0.92 + 0.1 * (((ix * 7 + iz * 13) % 5) / 5), y0 = -0.01;
      q([x0, WH, zn], [x1, WH, zn], [x1, WH, zs], [x0, WH, zs], [0.30 * v, 0.29 * v, 0.27 * v]);
      if (!isW(ix + 1, iz)) q([x1, y0, zs], [x1, y0, zn], [x1, WH, zn], [x1, WH, zs], [0.17, 0.16, 0.15]);
      if (!isW(ix - 1, iz)) q([x0, y0, zn], [x0, y0, zs], [x0, WH, zs], [x0, WH, zn], [0.17, 0.16, 0.15]);
      if (!isW(ix, iz - 1)) q([x0, y0, zs], [x1, y0, zs], [x1, WH, zs], [x0, WH, zs], [0.21, 0.20, 0.19]);
      if (!isW(ix, iz + 1)) q([x1, y0, zn], [x0, y0, zn], [x0, WH, zn], [x1, WH, zn], [0.13, 0.125, 0.12]);
    }
    const buf = new Float32Array(out); F.wn = buf.length / 6;
    F.wvao = gl.createVertexArray(); gl.bindVertexArray(F.wvao); const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, buf, gl.STATIC_DRAW);
    const ap = gl.getAttribLocation(F.wprog, 'aPos'), ac = gl.getAttribLocation(F.wprog, 'aCol');
    gl.enableVertexAttribArray(ap); gl.vertexAttribPointer(ap, 3, gl.FLOAT, false, 24, 0); gl.enableVertexAttribArray(ac); gl.vertexAttribPointer(ac, 3, gl.FLOAT, false, 24, 12);
    gl.bindVertexArray(null);
  }
  function buildFloor() {
    const J = F.J, x0 = (J.minx - J.cx) * J.k, x1 = (J.minx + J.nx * J.cell - J.cx) * J.k, zs = -(J.minz - J.cz) * J.k, zn = -(J.minz + J.nz * J.cell - J.cz) * J.k, y = -0.01;
    const v = new Float32Array([x0, y, zn, 0, 0, x1, y, zn, 1, 0, x1, y, zs, 1, 1, x0, y, zn, 0, 0, x1, y, zs, 1, 1, x0, y, zs, 0, 1]);
    F.vao = gl.createVertexArray(); gl.bindVertexArray(F.vao); const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, v, gl.STATIC_DRAW);
    const ap = gl.getAttribLocation(F.prog, 'aPos'), au = gl.getAttribLocation(F.prog, 'aUV');
    gl.enableVertexAttribArray(ap); gl.vertexAttribPointer(ap, 3, gl.FLOAT, false, 20, 0);
    gl.enableVertexAttribArray(au); gl.vertexAttribPointer(au, 2, gl.FLOAT, false, 20, 12);
    gl.bindVertexArray(null);
  }
  function init() {
    F.prog = prog(VS, FS); F.vpLoc = uni(F.prog, 'uVP'); F.wprog = prog(WVS, WFS); F.wvpLoc = uni(F.wprog, 'uVP');
    let J = null, W = null, img = null;
    const done = function () {
      if (!J || !W || !img) return;
      { const nx = J.nx, nz = J.nz; let k = 0; /* 12-19 사용자 "중간중간에 1개짜리 벽은 없애": 상하좌우로 다른 벽과 안 붙은 외톨이 벽 칸 → 걸을 수 있는 칸 */
        const isW = (x, z) => x >= 0 && z >= 0 && x < nx && z < nz && W[z * nx + x] !== 0;
        for (let z = 0; z < nz; z++) for (let x = 0; x < nx; x++) { if (W[z * nx + x] !== 0 && !isW(x + 1, z) && !isW(x - 1, z) && !isW(x, z + 1) && !isW(x, z - 1) && !isW(x + 1, z + 1) && !isW(x - 1, z + 1) && !isW(x + 1, z - 1) && !isW(x - 1, z - 1)) { /* 대각선으로 벽에 붙은 칸은 벽 모서리라 남김 */ W[z * nx + x] = 0; k++; } }
        F.singleRemoved = k; }
      F.J = J; F.walk = W; buildFloor(); buildWalls();
      const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img); gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      const an = gl.getExtension('EXT_texture_filter_anisotropic'); if (an) gl.texParameterf(gl.TEXTURE_2D, an.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, gl.getParameter(an.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
      F.tex = t; F.ready = true;
    };
    fetch('data/map11/walk.json').then(r => r.json()).then(j => { J = j; J.k *= (typeof PL_RK !== 'undefined' ? PL_RK : 0.7); /* 12-19 스킬 거리 0.55배에 맞춰 지도·벽 크기도 같은 비율(cellAt·벽·바닥 그리기가 모두 J.k 를 읽음) */ done(); }).catch(() => { });
    fetch('data/map11/walk.bin').then(r => r.arrayBuffer()).then(b => { W = new Uint8Array(b); done(); }).catch(() => { });
    const im = new Image(); im.onload = function () { img = im; done(); }; im.src = 'data/map11/floor_nav.png';
  }
  /* uVP 로 올라가는 행렬을 기억 (격자 그리는 시점의 시점 행렬) */
  const origU = gl.uniformMatrix4fv.bind(gl);
  gl.uniformMatrix4fv = function (loc, tr, val) { if (val && val.length === 16) F.vp = new Float32Array(val); return origU(loc, tr, val); };
  const origD = gl.drawArrays.bind(gl);
  gl.drawArrays = function (mode, first, count) {
    if (F.on && F.ready && mode === gl.LINES && first === 0 && (count === 164 || (typeof lineN !== 'undefined' && count === lineN)) && F.vp) {
      const cull = gl.isEnabled(gl.CULL_FACE); if (cull) gl.disable(gl.CULL_FACE);
      gl.useProgram(F.prog); gl.uniformMatrix4fv(F.vpLoc, false, F.vp); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, F.tex);
      gl.uniform1i(gl.getUniformLocation(F.prog, 'uTex'), 0); gl.bindVertexArray(F.vao); gl.depthMask(true); origD(gl.TRIANGLES, 0, 6);
      gl.useProgram(F.wprog); gl.uniformMatrix4fv(F.wvpLoc, false, F.vp); gl.bindVertexArray(F.wvao); origD(gl.TRIANGLES, 0, F.wn);
      if (cull) gl.enable(gl.CULL_FACE);
      gl.useProgram(LINE); gl.bindVertexArray(lineVao); return; /* 지도 켬: 격자는 안 그림 */
    }
    return origD(mode, first, count);
  };
  init();
  const lab = document.createElement('label'); lab.style.cssText = 'margin-left:8px';
  lab.innerHTML = '<input type="checkbox" id="floorMapCk"> 바닥: 소환사의 협곡'; const ck = lab.firstChild; ck.checked = F.on;
  ck.onchange = function () { F.on = ck.checked; try { localStorage.setItem('fxroom3d.floorMap', F.on ? '1' : '0'); } catch (e) { } };
  const host = document.getElementById('humanCk'); (host && host.parentNode && host.parentNode.parentNode ? host.parentNode.parentNode : document.body).appendChild(lab);
  return F;
})();
