'use strict';
// 제드 이펙트 3D 룸 — 순수 WebGL2. 재생 규칙은 mod/.../client/vfx/VfxDef.java, VfxFx.java, VfxRT.java, VfxErode.java, VfxRes.java 를 그대로 옮김.
// 좌표: 1 = 1블록, y 위, 이펙트 앞쪽 = +z (yaw 0).
const ERRS = [];
window.addEventListener('error', e => { ERRS.push(String(e.message || e)); });
window.addEventListener('unhandledrejection', e => { ERRS.push('promise: ' + String(e.reason)); });
const $ = id => document.getElementById(id);

// ---------------------------------------------------------------- 목록 (사용자 ORDER)
const ITEMS = [];
(function () {
  const A = (no, files, label, cat, extra) => files.forEach((f, i) => ITEMS.push({ no: files.length > 1 ? no + '-' + (i + 1) : String(no), key: files.length > 1 ? no + '-' + (i + 1) : String(no), file: f, label, cat, ...(extra || {}) }));
  A(1, ['q_mis'], 'Q 표창 비행', 'used', { fly: { dist: 20.35, T: 1.0, y: 1.6 } });
  A(2, ['w_mis'], 'W 그림자 비행', 'used', { fly: { dist: 16.5, T: 1.0, y: 1.6 } });
  A(3, ['w_tar'], 'W 도착', 'used');
  A(4, ['clone_idle'], '그림자 서있음', 'used');
  A(5, ['clonedeath'], '그림자 사라짐', 'used');
  A(6, ['cloneswap'], '위치 교환', 'used');
  A(7, ['e_cas'], 'E', 'used');
  A(8, ['r_cas'], 'R 시전', 'used');
  A(9, ['r_dash'], 'R 돌진', 'used', { fly: { dist: 10, T: 0.5, y: 0 } });
  A(10, ['r_target_tell'], 'R 표적 예고', 'used');
  A(11, ['r_tar_targetmarker'], 'R 표식', 'used');
  A(12, ['r_tar_impact'], 'R 적중', 'used');
  A(13, ['r_tar_delayeddamage'], 'R 지연 피해', 'used');
  A(14, ['r_tar_pop_kill'], 'R 터짐(처치)', 'used');
  A(15, ['r_tar_pop_nokill'], 'R 터짐(미처치)', 'used');
  A(16, ['passive_proc_tar'], '약자 멸시', 'used');
  A(17, ['base_recallchannel'], '귀환 시전', 'used');
  A(18, ['base_recall_symbolvanish'], '귀환 상징 사라짐', 'used');
  A(19, ['z_recall_slash_01'], '귀환 베기 1', 'used');
  A(20, ['z_recall_slash_02'], '귀환 베기 2', 'used');
  A(21, ['z_recall_spin_03'], '귀환 회전 3', 'used');
  A(22, ['z_death_portal'], '죽음 포탈', 'used');
  A(23, ['z_death_dissolve', 'z_suit_on', 'z_suit_off'], '몸 녹임', 'used');
  A(24, ['ba_cas_1', 'ba_cas_2', 'ba_cas_3', 'ba_tar'], '평타', 'off');
  A(25, ['z_spawn_portal'], '소환', 'off');
  A(26, ['base_p_timer_ring_10s'], '약자 멸시 쿨 바닥', 'off');
  A(27, ['q_tar', 'q_tar_double'], 'Q 적중', 'off');
  ITEMS.push({ no: '28', key: '28', file: 'e_cas_orig', label: 'E 주황 고리(지운 것)', cat: 'orig' });
  let n = 29;
  ['ba_cas_4', 'e_tar', 'base_death', 'base_haste', 'base_idle_meditate', 'base_idle_shuriken', 'base_passive_stage1', 'base_shadow_tc_green', 'base_shadow_tc_red',
    'base_shadowindicatorfar', 'base_shadowindicatormed', 'base_shadowindicatornearbloop', 'base_vortexappear', 'deathvanish1', 'deathvanish2', 'idle_weapons_hands',
    'q_mis_child_trail', 'r__child_slashes', 'r_buf_tell', 'r_child_glow', 'r_cloneswap_buf', 'r_tell_child_fx', 'w_cloneswap_buf', 'z_joke_dirt', 'z_joke_fire',
    'z_joke_goo', 'z_joke_orb', 'z_laugh_spark'].forEach(f => { ITEMS.push({ no: String(n), key: String(n), file: f, label: f, cat: 'unused' }); n++; });
  // 12-18 사용자 "우리가 만든 그림들 이펙트들만 따로 빼서 모아봐 / 3D룸에 별도 카테고리": 원본에 그림이 없어 우리가 만든 그림(ray=절차 생성 빛줄기, white=흰 사각형)을 쓰는 이미터만 뽑아 재생(only).
  [['q_tar', 'Q 적중 · Ray_DARK_BLACK1 빛줄기'], ['q_tar_double', 'Q 이중 적중 · Ray_DARK_BLACK1 빛줄기'], ['e_tar', 'E 적중 · Ray_DARK_BLACK1 빛줄기'],
   ['r_tar_pop_kill', 'R 터짐(처치) · ray 빛기둥'], ['r_tar_pop_nokill', 'R 터짐(미처치) · ray 빛기둥'], ['passive_proc_tar', '약자 멸시 · ray 빛줄기'],
   ['ba_tar', '평타 적중(꺼짐) · ray 빛줄기'], ['r_tell_child_fx', 'R 예고 자식 · ShadowTrail 흰 사각형']]
    .forEach(([f, l], i) => ITEMS.push({ no: 'M' + (i + 1), key: 'M' + (i + 1), file: f, label: l, cat: 'made', only: true }));
})();
/* 12-22 사용자 "가져오라": 양자 은하계 학살자(스킨 68) 전용 이펙트. 파일 = q68_<지금 이펙트 이름>. 없는 것은 지금 이펙트를 그대로 씀. */
const QFX = new Set('ba_cas_1 ba_cas_2 ba_cas_3 ba_cas_4 ba_tar base_recallchannel clone_idle clonedeath cloneswap e_cas e_tar passive_proc_tar q_mis q_mis_child_trail q_tar q_tar_double r__child_slashes r_buf_tell r_cas r_child_glow r_cloneswap_buf r_dash r_tar_delayeddamage r_tar_impact r_tar_pop_kill r_tar_pop_nokill r_tar_targetmarker r_target_tell w_cloneswap_buf w_mis w_tar z_death_portal z_recall_slash_01 z_recall_slash_02 z_recall_spin_03'.split(' '));
const qfxName = (n, look) => (look === 'quantum' && QFX.has(String(n).toLowerCase()) ? 'q68_' + String(n).toLowerCase() : n);
[...new Map(ITEMS.filter(i => QFX.has(i.file) && i.cat !== 'made').map(i => [i.file, i])).values()].forEach((i, k) => ITEMS.push({ no: 'Q' + (k + 1), key: 'Q' + (k + 1), file: 'q68_' + i.file, label: '양자 · ' + i.label, cat: 'quantum', ...(i.fly ? { fly: i.fly } : {}) }));
const CAT_TXT = { quantum: '양자', used: '사용 중', off: '꺼짐', unused: '미사용', orig: '지운 것', child: '자식', made: '우리 그림만' };
// 12-18: 분류는 data/usage.json(tools/make_usage.py 가 게임 소스에서 생성)으로 판정. 번호·묶음은 사용자 목록 그대로.
let USAGE = null;
function tagOf(it) {
  if (it.cat === 'quantum') return { cls: 'used', txt: CAT_TXT.quantum };
  if (it.cat === 'made') return { cls: 'orig', txt: CAT_TXT.made };
  const u = USAGE && USAGE[it.file.toLowerCase()];
  if (!u) return { cls: it.cat, txt: CAT_TXT[it.cat] || it.cat };
  if (u.state === 'child') return { cls: 'child', txt: '자식(부모: ' + u.parent.join(', ') + ')' };
  if (u.state === 'used' && u.alias) return { cls: 'used', txt: '사용 중(= ' + u.alias + ')' };
  return { cls: u.state, txt: CAT_TXT[u.state] };
}
// 12-18 자식 전용 효과: 목록에서 '미사용' 대신 부모 표시(부모 이펙트가 재생될 때 같이 나옴)

// ---------------------------------------------------------------- 자원 읽기
const RES = { json: {}, mesh: {}, facing: null, img: {}, blob: {}, crop: {}, tex: {}, ray: null };
async function getJSON(url) { const r = await fetch(url, { cache: 'no-store' }); /* 12-18 고친 json 이 캐시로 안 남게 */ if (!r.ok) throw new Error(url + ' ' + r.status); return r.json(); }
const BMP_OPT = { premultiplyAlpha: 'none', colorSpaceConversion: 'none' };
/* 12-22 챔피언 자원: 이름이 '@maokai/xxx' 꼴이면 data/champ/maokai/ 아래에서 읽음 */
const dPath = (sub, f, ext) => { const m = /^@([a-z]+)\/(.*)$/.exec(f); return (m ? 'data/champ/' + m[1] + '/' + sub + '/' + m[2] : 'data/' + sub + '/' + f) + ext; };
function champRefs(o, pre) { o.name = pre + (o.name || ''); for (const em of o.emitters || []) { if (em.mesh) em.mesh = pre + em.mesh; for (const t of [em.tex, em.mult, em.erosion && em.erosion.tex, em.lut && typeof em.lut === 'object' ? em.lut : null]) if (t && t.file && t.file[0] !== '@') t.file = pre + t.file; } if (o.childMap) for (const k in o.childMap) o.childMap[k] = pre + o.childMap[k]; }
async function loadImg(file) {
  if (RES.img[file]) return RES.img[file];
  const r = await fetch(dPath('textures', file, '.png')); if (!r.ok) throw new Error('tex ' + file);
  const blob = await r.blob(); RES.blob[file] = blob;
  return (RES.img[file] = await createImageBitmap(blob, BMP_OPT));
}
async function loadEffectJson(file) {
  const k = file.toLowerCase();
  if (k in RES.json) return RES.json[k];
  let o = null;
  try { o = await getJSON(dPath('vfx', k, '.json')); if (k[0] === '@') champRefs(o, k.slice(0, k.indexOf('/') + 1)); } catch (e) { ERRS.push('json ' + k); }
  RES.json[k] = o;
  if (o) {
    for (const em of o.emitters || []) {
      if (em.mesh && !(em.mesh in RES.mesh)) { try { RES.mesh[em.mesh] = await getJSON(dPath('vfx_mesh', em.mesh, '.json')); } catch (e) { RES.mesh[em.mesh] = null; ERRS.push('mesh ' + em.mesh); } }
      for (const t of [em.tex, em.mult, em.erosion && em.erosion.tex, em.lut && typeof em.lut === 'object' ? em.lut : null]) if (t && t.file) await loadImg(t.file);
    }
    const cm = o.childMap || {};
    for (const em of o.emitters || []) for (const c of em.children || []) if (cm[c]) await loadEffectJson(cm[c]);
  }
  return o;
}

// ---------------------------------------------------------------- VfxDef 파싱 (VfxDef.java)
function mkTab(o) { if (!o || !o.t || !o.t.length) return null; return { t: Float32Array.from(o.t), v: Float32Array.from(o.v) }; }
function mkTabs(a, n) { const r = new Array(n).fill(null); if (Array.isArray(a)) for (let i = 0; i < n && i < a.length; i++) r[i] = mkTab(a[i]); return r; }
function mkCurve(o) {
  if (!o || !o.t || !o.v) return null;
  const n = Math.min(o.t.length, o.v.length); if (!n) return null;
  const flat = !Array.isArray(o.v[0]); const dim = flat ? 1 : Math.max(1, o.v[0].length);
  const t = new Float32Array(n), v = new Float32Array(n * dim);
  for (let i = 0; i < n; i++) { t[i] = o.t[i]; if (flat) { v[i] = o.v[i]; continue; } for (let d = 0; d < dim; d++) v[i * dim + d] = d < o.v[i].length ? o.v[i][d] : 0; }
  return { t, v, dim };
}
function curveEval(c, u, out, n) {
  const cc = c.t.length, t = c.t, v = c.v, dim = c.dim;
  if (cc === 1 || u <= t[0]) { for (let i = 0; i < n; i++) out[i] = v[i % dim]; return; }
  if (u >= t[cc - 1]) { for (let i = 0; i < n; i++) out[i] = v[(cc - 1) * dim + i % dim]; return; }
  let k = 0; while (k < cc - 2 && u > t[k + 1]) k++;
  const span = t[k + 1] - t[k], f = span <= 1e-9 ? 1 : (u - t[k]) / span;
  for (let i = 0; i < n; i++) { const d = i % dim; out[i] = v[k * dim + d] + (v[(k + 1) * dim + d] - v[k * dim + d]) * f; }
}
function tabAt(tb, x) {
  const t = tb.t, v = tb.v, n = t.length;
  if (n === 0) return 1; if (x <= t[0]) return v[0]; if (x >= t[n - 1]) return v[n - 1];
  let k = 0; while (k < n - 2 && x > t[k + 1]) k++;
  const span = t[k + 1] - t[k], f = span <= 1e-9 ? 1 : (x - t[k]) / span;
  return v[k] + (v[k + 1] - v[k]) * f;
}
const arr3 = (a, n) => { const r = new Array(n).fill(0); if (Array.isArray(a)) for (let i = 0; i < n && i < a.length; i++) r[i] = a[i]; return r; };
const nz = (o, k, d) => (o[k] !== undefined && o[k] !== null ? o[k] : d);
const ZED_K = 0.022 / 0.016; // 제드 배율(게임 VfxDef.ZED_K 와 같음)
const ECL_SHELL_K = 2.4, ECL_RING = new Set(['ShieldRing', 'DarkRing1', 'VoidOrbGlow1']); // 12-19 동그란 막(게임 VfxDef 와 같음)
const ABS_SCALE = new Set(['e_cas', 'e_tar']);
const NAME_SCALE = { e_cas: 6.4 / 4.64, e_tar: 6.4 / 4.64, r_target_tell: 2.5 / ZED_K, r_tar_targetmarker: 1.3 };
const Y_KEEP = {};
const BUF_SHURI_K = 0.96 * 2.5 / (0.8 * ZED_K); // 12-18 '큰 쪽으로 맞춰': r_buf_tell 머리 위 표창 = r_target_tell 크기(게임 VfxDef 와 같음)
const BUF_SHURI = new Set(['Marker1', 'Marker2', 'blade', 'blade1', 'blade2', 'red_eye', 'quad', 'body_flare']);
function scaleAll(m, k) { for (let i = 0; i < 3; i++) { m.size[i] *= k; m.spSize[i] *= k; m.pos[i] *= k; m.spV[i] *= k; m.vel[i] *= k; m.acc[i] *= k; } m.spRadius *= k; m.spHeight *= k; }

function texRef(e, wrap) {
  const t = { key: 'white', u0: 0, v0: 0, u1: 1, v1: 1, crop: null };
  if (!e || !e.file) return t;
  const [x, y, w, h] = e.rect, [sw, sh] = e.size;
  const full = x === 0 && y === 0 && w === sw && h === sh;
  t.key = e.file;
  if (full) return t;
  if (!wrap) { const eu = 0.5 / sw, ev = 0.5 / sh; t.u0 = x / sw + eu; t.v0 = y / sh + ev; t.u1 = (x + w) / sw - eu; t.v1 = (y + h) / sh - ev; return t; }
  t.key = e.file + '@' + [x, y, w, h].join(','); t.crop = { file: e.file, x, y, w, h };
  return t;
}

function parseEmitter(e, effName, ctx) {
  const kind = e.kind;
  const m = {};
  m.kind = (kind === 'quad' || kind === 'ray') ? 0 : kind === 'mesh' ? 1 : 2;
  m.ray = kind === 'ray';
  m.add = e.blend === 'add';
  m.ground = !!e.ground; m.dirOriented = !!e.dirOriented; m.uniform = !!e.uniform; m.square = !!e.square;
  m.facingQuad = RES.facing.has(effName + '|' + (e.name || ''));
  m.follow = nz(e, 'bind', 1) >= 0.5 || /(^|_)e_cas$/.test(String(effName || '').toLowerCase()) || (/^item_/.test(String(effName || '').toLowerCase()) && !/trail/.test(String(effName || '').toLowerCase())); // 12-19 아이템 표지·버프는 대상 따라감(게임 VfxDef.followEff 와 같음) // 12-18 사용자: E 효과는 제드를 따라감(게임 VfxDef.followEff 와 같음)
  m.order = e.order || 0;
  m.vertexColor = (e.features || []).includes('USE_VERTEX_COLORS');
  m.at = (e.features || []).includes('ALPHA_TEST');   // 12-18 알파 컷(추정 규칙 AT_REF/AT_W, 셰이더 atf)
  m.lutRef = e.lut && typeof e.lut === 'object' && e.lut.file ? texRef(e.lut, true) : null; m.lutTab = undefined;   // 12-18 particleColorTexture(LUT): 수명 비율 u -> 색 곱(lutMul)
  m.burst = e.burst | 0; // 12-19 시작에 한꺼번에 burst 개(E 고리 동시에)
  m.emitterLife = e.emitterLife !== undefined && e.emitterLife !== null ? e.emitterLife : -1;
  m.rate = e.rate !== undefined && e.rate !== null ? e.rate : 0;
  m.rateCurve = mkCurve(e.rateCurve);
  m.life = nz(e, 'life', 1);
  m.lifeTab = mkTab(e.lifeTab);
  m.pos = arr3(e.pos, 3);
  const sp = e.spawn; m.spMz = nz(sp, 'mz', 1);
  m.spV = [0, 0, 0]; m.spSize = [0, 0, 0]; m.spRadius = 0; m.spHeight = 0; m.spVolume = false; m.spTabs = [null, null, null];
  switch (sp.kind) {
    case 'legacy': {
      m.spawnKind = 1; m.spV = arr3(sp.v, 3); m.spTabs = mkTabs(sp.tabs, 3);
      const n = Math.min(sp.axes.length, sp.angles.length);
      m.axes = []; m.angC = []; m.angTab = [];
      for (let i = 0; i < n; i++) { m.axes.push(arr3(sp.axes[i], 3)); m.angC.push(nz(sp.angles[i], 'c', 1)); m.angTab.push(mkTab(sp.angles[i].tab)); }
      break;
    }
    case 'cylinder': m.spawnKind = 2; m.spRadius = nz(sp, 'radius', 0); m.spHeight = nz(sp, 'height', 0); m.spVolume = !!sp.volume; break;
    case 'box': m.spawnKind = 3; m.spSize = arr3(sp.size, 3); break;
    case 'sphere': m.spawnKind = 4; m.spRadius = nz(sp, 'radius', 0); m.spVolume = !!sp.volume; break;
    default: m.spawnKind = 0; m.spV = arr3(sp.v, 3); m.spTabs = mkTabs(sp.tabs, 3);
  }
  m.vel = arr3(e.vel, 3); m.velTabs = mkTabs(e.velTabs, 3);
  const a = arr3(e.accel, 3), w = arr3(e.worldAccel, 3);
  m.acc = [a[0] + w[0], a[1] + w[1], a[2] + w[2]];
  m.drag = arr3(e.drag, 3);
  m.rot = arr3(e.rot, 3); m.rotTabs = mkTabs(e.rotTabs, 3);
  m.rotVel = arr3(e.rotVel, 3); m.rotVelTabs = mkTabs(e.rotVelTabs, 3);
  m.orient = m.kind === 0 && m.facingQuad && !m.ground && !m.ray && (Math.abs(Math.sin(m.rot[0] * Math.PI / 180)) > 0.7 || m.rotVel[1] !== 0 || Math.abs(m.rot[1]) > 5);
  m.size = arr3(e.size, 3); m.sizeTabs = mkTabs(e.sizeTabs, 3);
  m.sizeCurve = mkCurve(e.sizeCurve);
  m.color = mkCurve(e.color) || { t: Float32Array.of(0), v: Float32Array.of(1, 1, 1, 1), dim: 4 };
  m.dirScale = nz(e, 'dirScale', 0.005);
  const uv = e.uv || {};
  m.uvScale = uv.scale ? arr3(uv.scale, 2) : [1, 1];
  m.uvOffset = uv.offset ? arr3(uv.offset, 2) : [0, 0];
  m.uvScroll = uv.scroll ? arr3(uv.scroll, 2) : [0, 0];
  m.scrollCurve = mkCurve(uv.scrollCurve);
  m.uvBirth = uv.birthScroll ? arr3(uv.birthScroll, 2) : [0, 0];
  m.uvBirthTabs = mkTabs(uv.birthScrollTabs, 2);
  m.cols = 1; m.rows = 1;
  if (e.grid) { const g = arr3(e.grid, 2); m.cols = Math.max(1, g[0] | 0); m.rows = Math.max(1, g[1] | 0); }
  m.frames = e.frames !== undefined ? Math.max(1, e.frames | 0) : m.cols * m.rows;
  m.startFrame = e.startFrame | 0; m.randomStart = !!e.randomStart;
  m.tiling = nz(e, 'tiling', 1000);
  m.tex = texRef(e.tex, m.kind === 1 || m.kind === 2);
  if (m.ray) m.tex = { key: 'ray', u0: 0, v0: 0, u1: 1, v1: 1, crop: null };
  if (e.distortion) return null; // 화면 왜곡 이미터는 재생하지 않음(근사: 생략)
  if (m.kind === 1) {
    if (!e.mesh) return null;
    m.mesh = RES.mesh[e.mesh]; if (!m.mesh) return null;
    if (!m.mesh._f) { m.mesh._f = { pos: Float32Array.from(m.mesh.pos), uv: Float32Array.from(m.mesh.uv), idx: Uint32Array.from(m.mesh.idx), col: m.mesh.col ? Float32Array.from(m.mesh.col) : null }; }
    m.meshF = m.mesh._f;
  }
  m.hasEro = false; m.ero = null; m.eroTex = null; m.eroChan = 0;
  if (e.erosion && e.erosion.drive) {
    const dr = e.erosion.drive; const n = Math.min(dr.t.length, dr.v.length);
    if (n > 0) {
      m.ero = { t: Float32Array.from(dr.t.slice(0, n)), v: Float32Array.from(dr.v.slice(0, n)), dim: 1 }; m.hasEro = true;
      if (e.erosion.tex && !m.ray && (m.kind !== 0 || m.cols * m.rows === 1)) { m.eroTex = texRef(e.erosion.tex, true); m.eroChan = Math.max(0, Math.min(3, nz(e.erosion, 'chan', 0))); }
    }
  }
  if (m.kind === 2) m.trailCap = Math.max(4, Math.ceil(m.life * 60) + 3);
  // 12-18 W 그림자 판(ShadowProj) 방향: 게임 VfxDef 와 같은 규칙(바닥 쿼드 평면 회전 90 도 = 그림 방향 값, 가로/세로 크기를 바꾸고 회전 제거)
  if (m.kind === 0 && m.ground && Math.abs(Math.abs(m.rot[2]) - 90) < 1e-3 && m.rotVel[2] === 0 && !m.rotTabs[2]) {
    const t0 = m.size[0]; m.size[0] = m.size[1]; m.size[1] = t0; const tt = m.sizeTabs[0]; m.sizeTabs[0] = m.sizeTabs[1]; m.sizeTabs[1] = tt; m.rot[2] = 0;
  }
  m.mul = e.mult || null; m.clamp = !!e.clamp;
  m.name = e.name;
  return m;
}
function addAll(eff, off, depth, out, ctx) {
  const cm = eff.childMap || null;
  for (const e of eff.emitters) {
    if (e.kind === 'gen') { ctx.gen++; continue; }
    const m = parseEmitter(e, eff.name || '', ctx);
    if (!m) { ctx.skipped++; continue; }
    m.ts = off + (e.delay || 0); m.depth = depth;
    out.push(m);
    if (depth < 2 && cm && e.children) {
      for (const c of e.children) {
        const file = cm[c]; const ch = file ? RES.json[file.toLowerCase()] : null;
        if (ch) {
          const from = out.length;
          addAll(ch, m.ts, depth + 1, out, ctx);
          // 12-18 자식 이펙트(게임 VfxDef 와 같은 규칙): 부모가 연속 방출(rate>0)이고 자식 이미터가 전부 한 번짜리면 부모 입자마다 자식 입자 하나(부모 위치·회전 상속)
          const kids = out.slice(from).filter(x => x.depth === depth + 1);
          if (m.rate > 0 && kids.length && kids.every(x => !(x.rate > 0) && x.kind !== 2 && !x.ray)) for (const x of kids) { x.parentEm = m; x.parentName = (eff.name || file) + ' / ' + (m.name || ''); }
        }
      }
    }
  }
}
function scaleEm(m, k) {
  for (let i = 0; i < 3; i++) {
    m.size[i] *= k; m.spSize[i] *= k;
    if (i === 1) continue;
    m.pos[i] *= k; m.spV[i] *= k; m.vel[i] *= k; m.acc[i] *= k;
  }
  m.spRadius *= k;
}
const DEF_P = {}; /* 같은 이펙트를 겹쳐 부르면 자식이 덜 읽힌 채 저장되던 것: 하나만 읽고 같이 기다림 */
function loadDef(n) { const k = String(n).toLowerCase(); return DEF_P[k] || (DEF_P[k] = loadDef0(n).finally(() => { delete DEF_P[k]; })); }
async function loadDef0(file) {
  if (RES.defs && RES.defs[file]) return RES.defs[file];
  RES.defs = RES.defs || {};
  if (!RES.facing) RES.facing = new Set(await getJSON('data/facing.json'));
  const root = await loadEffectJson(file);
  if (!root) return null;
  const ctx = { gen: 0, skipped: 0 };
  const out = [];
  addAll(root, 0, 0, out, ctx);
  out.sort((a, b) => a.order - b.order);
  const nm = file === 'e_cas_orig' ? 'e_cas' : file.replace(/^q68_/, ''); /* 양자 이펙트도 같은 이름 규칙(크기·높이) */
  if (nm === 'item_3071_blackcleaver_armor_shred_full') for (let i = out.length - 1; i >= 0; i--) if (out[i].name === 'SoftBeams') out.splice(i, 1); /* 12-20 사용자 "아직 삼각형 날아다님": 방깎 최대 이펙트의 도는 빛줄기(SoftBeams 메시) 빼기 */
  if (nm === 'item_3071_blackcleaver_full_stack_hit_effect') for (let i = out.length - 1; i >= 0; i--) if (out[i].name === 'Spikes') out.splice(i, 1); /* 12-20 사용자: 방깎 방패 옆 붉은 삼각형(Spikes 메시) 빼기 */
  if (nm === 'perk_conqueror_activate') for (let i = out.length - 1; i >= 0; i--) if (/^(rays|raysBurst|skyRays)$/.test(out[i].name)) out.splice(i, 1); /* 12-19 사용자: 정복자 발동 때 주변에 날아다니는 노란 조각(빛살) 빼기 */
  const k = NAME_SCALE[nm];
  if (ABS_SCALE.has(nm)) { if (k) out.forEach(m => scaleEm(m, k)); } else { const kk = ZED_K * (k || 1); out.forEach(m => scaleAll(m, kk)); const yk = Y_KEEP[nm]; if (yk) out.forEach(m => { m.pos[1] *= yk / kk; m.spV[1] *= yk / kk; }); }
  if (nm === 'item_6692_shield') out.forEach(m => { if (m.mesh || ECL_RING.has(m.name)) for (let i = 0; i < 3; i++) { m.size[i] *= ECL_SHELL_K; m.spSize[i] *= ECL_SHELL_K; } }); // 12-19 월식 껍질(구 메시)만 보스 몸을 감싸게(게임 VfxDef 와 같음)
  if (nm === 'r_buf_tell') out.forEach(m => { if (BUF_SHURI.has(m.name)) for (let i = 0; i < 3; i++) { m.size[i] *= BUF_SHURI_K; m.spSize[i] *= BUF_SHURI_K; } });
  const def = { name: file, duration: nz(root, 'duration', 4), ems: out, gen: ctx.gen, skipped: ctx.skipped, flight: root.flight || null };
  // 잘라 쓰는 그림 미리 만들기
  const need = [];
  for (const m of out) for (const t of [m.tex, m.eroTex, m.lutRef]) if (t && t.crop && !(t.key in RES.crop)) { RES.crop[t.key] = null; need.push(t); }
  for (const t of need) { const c = t.crop; RES.crop[t.key] = await createImageBitmap(RES.blob[c.file], c.x, c.y, c.w, c.h, BMP_OPT); }
  RES.defs[file] = def;
  return def;
}

// ---------------------------------------------------------------- 난수
function rngMake(seed) {
  let a = (seed >>> 0) ^ 0x9e3779b9;
  const f = () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  f(); f(); return f;
}

// ---------------------------------------------------------------- VfxFx (입자 시뮬레이션)
const S = 22, MAXP = 128, LIVE_CAP = 3500, END_TAIL = 0.3, END_TRAIL = 0.4;
let liveTotal = 0;
class Fx {
  constructor(def, seed) {
    this.def = def; this.t = 0; this.ax = 0; this.ay = 0; this.az = 0; this.cy = 1; this.sy = 0; this.ending = false; this.endT = -1;
    this.rts = def.ems.map((e, i) => {
      const r = { e, rng: rngMake(seed * 1000 + i), done: false, acc: 1, n: 0, p: new Float32Array(S * MAXP), org: new Float64Array(3 * MAXP), lastPt: -1, tHead: 0, tCount: 0 };
      if (e.kind === 2) { r.tp = new Float64Array(3 * e.trailCap); r.tt = new Float32Array(e.trailCap); }
      return r;
    });
    for (const c of this.rts) if (c.e.parentEm) for (const pr of this.rts) if (pr.e === c.e.parentEm) { c.perParent = true; c.done = true; (pr.kids = pr.kids || []).push(c); break; }
    this.sp = new Float32Array(3); this.tmp1 = new Float32Array(1);
  }
  release() { for (const r of this.rts) { liveTotal -= r.n; r.n = 0; } }
  tabv(tb, r) { return tb ? tabAt(tb, r()) : 1; }
  spawnPos(e, r, o) {
    switch (e.spawnKind) {
      case 0: for (let i = 0; i < 3; i++) o[i] = e.spV[i] * this.tabv(e.spTabs[i], r); break;
      case 1:
        for (let i = 0; i < 3; i++) o[i] = e.spV[i] * this.tabv(e.spTabs[i], r);
        for (let k = 0; k < e.axes.length; k++) rodrigues(o, e.axes[k], e.angC[k] * this.tabv(e.angTab[k], r));
        break;
      case 2: { const th = r() * Math.PI * 2; const rad = e.spRadius * (e.spVolume ? Math.sqrt(r()) : 1); o[0] = rad * Math.cos(th); o[1] = r() * e.spHeight; o[2] = rad * Math.sin(th); break; }
      case 3: for (let i = 0; i < 3; i++) o[i] = (r() - 0.5) * e.spSize[i]; break;
      default: {
        const x = gauss(r), y = gauss(r), z = gauss(r); const l = Math.max(Math.sqrt(x * x + y * y + z * z), 1e-9);
        const rad = e.spRadius * (e.spVolume ? Math.cbrt(r()) : 1);
        o[0] = x / l * rad; o[1] = y / l * rad; o[2] = z / l * rad;
      }
    }
    o[2] *= e.spMz;
  }
  step(dt) {
    this.t += dt;
    if (this.ending && this.endT < 0) this.endT = this.t;
    const t = this.t;
    for (const r of this.rts) {
      const e = r.e, tl = t - e.ts;
      if (r.perParent) { this.update(r, dt); continue; }
      if (tl >= -1e-6 && !this.ending && !(e.emitterLife >= 0 && tl > e.emitterLife + 1e-6)) {
        let nEmit = 0;
        if (e.kind === 2) {
          if (t - r.lastPt >= 1 / 60 - 1e-4) { r.lastPt = t; this.addTrailPoint(r); }
        } else if (e.burst > 0) { if (!r.done) nEmit = e.burst; }
        else if (e.rate <= 0) { if (!r.done) nEmit = 1; }
        else {
          let rate = e.rate;
          if (e.rateCurve && e.emitterLife > 0) { curveEval(e.rateCurve, tl / e.emitterLife, this.tmp1, 1); rate = this.tmp1[0]; }
          r.acc += rate * dt;
          while (r.acc >= 1 && nEmit < 50) { r.acc -= 1; nEmit++; }
        }
        r.done = true;
        for (let k = 0; k < nEmit; k++) { if (r.n >= MAXP || liveTotal >= LIVE_CAP) break; this.spawn(r); if (r.kids) for (const kd of r.kids) this.spawnKid(kd, r, r.n - 1); }
      }
      if (e.kind !== 2) this.update(r, dt);
    }
  }
  spawnKid(k, par, pi) {
    if (k.n >= MAXP || liveTotal >= LIVE_CAP) return;
    this.spawn(k);
    const b = (k.n - 1) * S, pb = pi * S;
    for (let j = 0; j < 3; j++) { k.p[b + j] += par.p[pb + j]; k.p[b + 6 + j] += par.p[pb + 6 + j]; k.p[b + 9 + j] += par.p[pb + 9 + j]; }
  }
  addTrailPoint(r) {
    const e = r.e, sp = this.sp;
    this.spawnPos(e, r.rng, sp);
    const lx = sp[0] + e.pos[0], ly = sp[1] + e.pos[1], lz = sp[2] + e.pos[2];
    const cap = r.tt.length; const c = this.cy, s = this.sy;
    let idx = (r.tHead + r.tCount) % cap;
    if (r.tCount === cap) { r.tHead = (r.tHead + 1) % cap; idx = (r.tHead + r.tCount - 1) % cap; } else r.tCount++;
    r.tp[idx * 3] = this.ax + (-c * lx + s * lz); r.tp[idx * 3 + 1] = this.ay + ly; r.tp[idx * 3 + 2] = this.az + (-s * lx - c * lz);
    r.tt[idx] = this.t;
  }
  spawn(r) {
    const e = r.e, g = r.rng, sp = this.sp;
    const i = r.n++; liveTotal++;
    const b = i * S, p = r.p;
    this.spawnPos(e, g, sp);
    p[b] = sp[0] + e.pos[0]; p[b + 1] = sp[1] + e.pos[1]; p[b + 2] = sp[2] + e.pos[2];
    for (let k = 0; k < 3; k++) {
      p[b + 3 + k] = e.vel[k] * this.tabv(e.velTabs[k], g);
      p[b + 6 + k] = e.rot[k] * this.tabv(e.rotTabs[k], g);
      p[b + 9 + k] = e.rotVel[k] * this.tabv(e.rotVelTabs[k], g);
      p[b + 12 + k] = this.tabv(e.sizeTabs[k], g);
    }
    p[b + 15] = e.uvBirth[0] * this.tabv(e.uvBirthTabs[0], g); p[b + 16] = e.uvBirth[1] * this.tabv(e.uvBirthTabs[1], g);
    p[b + 17] = this.t;
    const life = e.life * (e.lifeTab ? tabAt(e.lifeTab, g()) : 1);
    p[b + 18] = e.life < 0 ? -1 : life;
    p[b + 19] = e.randomStart ? Math.floor(g() * Math.max(1, e.frames)) : e.startFrame;
    if (e.follow) { p[b + 20] = NaN; p[b + 21] = 0; }
    else { p[b + 20] = this.cy; p[b + 21] = this.sy; r.org[i * 3] = this.ax; r.org[i * 3 + 1] = this.ay; r.org[i * 3 + 2] = this.az; }
  }
  update(r, dt) {
    const e = r.e, p = r.p, tmp = this.sp;
    const dx = Math.exp(-e.drag[0] * dt), dy = Math.exp(-e.drag[1] * dt), dz = Math.exp(-e.drag[2] * dt);
    for (let i = 0; i < r.n;) {
      const b = i * S;
      const age = this.t - p[b + 17]; let life = p[b + 18];
      if (life > 0 && age > life) {
        const l = --r.n; liveTotal--;
        if (i !== l) { p.copyWithin(b, l * S, l * S + S); r.org.copyWithin(i * 3, l * 3, l * 3 + 3); }
        continue;
      }
      if (this.ending && life < 0) { p[b + 18] = life = age + 0.15; }
      else if (this.ending && e.emitterLife < 0 && life > age + END_TAIL) { p[b + 18] = life = age + END_TAIL; }
      if (age > 1e-6) {
        const vx = (p[b + 3] + e.acc[0] * dt) * dx, vy = (p[b + 4] + e.acc[1] * dt) * dy, vz = (p[b + 5] + e.acc[2] * dt) * dz;
        p[b + 3] = vx; p[b + 4] = vy; p[b + 5] = vz;
        p[b] += vx * dt; p[b + 1] += vy * dt; p[b + 2] += vz * dt;
        const u = life > 0 ? age / life : 0;
        if (e.scrollCurve) { curveEval(e.scrollCurve, u, tmp, 2); p[b + 15] += tmp[0] * dt; p[b + 16] += tmp[1] * dt; }
        else { p[b + 15] += e.uvScroll[0] * dt; p[b + 16] += e.uvScroll[1] * dt; }
      }
      i++;
    }
  }
  finished() {
    if (this.t > this.def.duration) return true;
    if (this.ending || this.t > 0.5) {
      let any = false;
      for (const r of this.rts) { if (r.n > 0 || (r.e.kind === 2 && r.tCount > 1)) { any = true; break; } if (!this.ending && !r.done) { any = true; break; } }
      if (this.ending && !any) return true;
    }
    return false;
  }
  liveCount() { let c = 0; for (const r of this.rts) c += r.n + (r.e.kind === 2 ? r.tCount : 0); return c; }
}
function gauss(r) { return Math.sqrt(-2 * Math.log(Math.max(1e-12, r()))) * Math.cos(2 * Math.PI * r()); }
function rodrigues(o, ax, deg) {
  const n = Math.sqrt(ax[0] * ax[0] + ax[1] * ax[1] + ax[2] * ax[2]); if (n < 1e-9) return;
  const kx = ax[0] / n, ky = ax[1] / n, kz = ax[2] / n, a = deg * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
  const ox = o[0], oy = o[1], oz = o[2];
  const cx = ky * oz - kz * oy, cyy = kz * ox - kx * oz, cz = kx * oy - ky * ox, d = kx * ox + ky * oy + kz * oz;
  o[0] = ox * c + cx * s + kx * d * (1 - c); o[1] = oy * c + cyy * s + ky * d * (1 - c); o[2] = oz * c + cz * s + kz * d * (1 - c);
}

// ---------------------------------------------------------------- WebGL
const canvas = $('gl');
const gl = canvas.getContext('webgl2', { alpha: false, antialias: true, preserveDrawingBuffer: true });
if (!gl) { document.body.innerHTML = '<p style="padding:20px">WebGL2 를 쓸 수 없습니다.</p>'; throw new Error('no webgl2'); }
function prog(vs, fs) {
  const mk = (t, s) => { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) { ERRS.push('shader ' + gl.getShaderInfoLog(o)); } return o; };
  const p = gl.createProgram(); gl.attachShader(p, mk(gl.VERTEX_SHADER, vs)); gl.attachShader(p, mk(gl.FRAGMENT_SHADER, fs)); gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) ERRS.push('link ' + gl.getProgramInfoLog(p));
  return p;
}
// 이펙트 셰이더: zed_add / zed_erode 와 같은 식 (알파 < 0.1 버림, 침식은 문턱 식 + 알파 <= 0.003 버림)
const FX = prog(`#version 300 es
in vec3 aPos; in vec2 aUV; in vec4 aCol; in float aThr;
uniform mat4 uVP; out vec2 vUV; out vec4 vCol; out float vThr;
void main(){ gl_Position = uVP*vec4(aPos,1.0); vUV=aUV; vCol=aCol; vThr=aThr; }`,
`#version 300 es
precision highp float;
uniform sampler2D uTex; uniform sampler2D uEro; uniform vec4 uRect; uniform vec4 uChan; uniform int uErode; uniform int uAT; uniform sampler2D uMul; uniform vec4 uMulA; uniform vec2 uMulB; uniform int uMulOn; uniform int uClamp; /* 12-22 곱하기 그림(챔피언 이펙트 textureMult) */
in vec2 vUV; in vec4 vCol; in float vThr; out vec4 o;
// 12-18 ALPHA_TEST(추정): 그림 알파(침식 곱한 뒤) < AT_REF 버림, 위는 AT_W 폭 가장자리 뒤 불투명 -> 색 알파(vCol.a)는 그 뒤 곱
const float AT_REF = 0.3, AT_W = 0.06;
void main(){
  vec4 t = texture(uTex, uClamp == 1 ? clamp(vUV, 0.004, 0.996) : vUV);
  if (uMulOn == 1) t *= texture(uMul, (vUV - uRect.xy) / uRect.zw * uMulA.xy + uMulA.zw + uMulB);
  vec4 c = t * vCol;
  if (uErode == 1) {
    vec2 eu = (vUV - uRect.xy) / uRect.zw;
    float e = dot(texture(uEro, eu), uChan);
    float f = clamp((e - 1.15 * vThr) / 0.15 + 1.0, 0.0, 1.0);
    if (uAT == 1) c.a = smoothstep(AT_REF - AT_W, AT_REF + AT_W, t.a * f) * vCol.a; else c.a *= f;
    if (c.a <= 0.003) discard;
  } else {
    if (uAT == 1) c.a = smoothstep(AT_REF - AT_W, AT_REF + AT_W, t.a) * vCol.a;
    if (c.a < (uMulOn == 1 ? 0.01 : 0.1)) discard;
  }
  o = c;
}`);
const LINE = prog(`#version 300 es
in vec3 aPos; in vec4 aCol; uniform mat4 uVP; uniform vec3 uOff; out vec4 vCol; void main(){ gl_Position=uVP*vec4(aPos+uOff,1.0); vCol=aCol; }`,
`#version 300 es
precision mediump float; in vec4 vCol; out vec4 o; void main(){ o=vCol; }`);
const MESH = prog(`#version 300 es
in vec3 aPos; in vec2 aUV; in vec3 aN; uniform mat4 uVP; uniform float uS; out vec2 vUV; out vec3 vN;
void main(){ gl_Position=uVP*vec4(aPos*uS,1.0); vUV=aUV; vN=aN; }`,
`#version 300 es
precision highp float; uniform sampler2D uTex; in vec2 vUV; in vec3 vN; out vec4 o;
void main(){ vec3 n=normalize(vN); float l=0.45+0.55*max(dot(n,normalize(vec3(0.3,0.8,0.5))),0.0); vec4 c=texture(uTex,vUV); o=vec4(c.rgb*l,1.0); }`);
const loc = (p, n) => gl.getAttribLocation(p, n);
const uni = (p, n) => gl.getUniformLocation(p, n);

function m4mul(a, b) { const o = new Float32Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k]; o[c * 4 + r] = s; } return o; }
function persp(fovy, asp, n, f) { const t = 1 / Math.tan(fovy / 2), o = new Float32Array(16); o[0] = t / asp; o[5] = t; o[10] = (f + n) / (n - f); o[11] = -1; o[14] = 2 * f * n / (n - f); return o; }
function lookAt(e, c, u) {
  let fx = c[0] - e[0], fy = c[1] - e[1], fz = c[2] - e[2]; let l = Math.hypot(fx, fy, fz); fx /= l; fy /= l; fz /= l;
  let sx = fy * u[2] - fz * u[1], sy = fz * u[0] - fx * u[2], sz = fx * u[1] - fy * u[0]; l = Math.hypot(sx, sy, sz); sx /= l; sy /= l; sz /= l;
  const ux = sy * fz - sz * fy, uy = sz * fx - sx * fz, uz = sx * fy - sy * fx;
  const o = new Float32Array(16);
  o[0] = sx; o[4] = sy; o[8] = sz; o[1] = ux; o[5] = uy; o[9] = uz; o[2] = -fx; o[6] = -fy; o[10] = -fz;
  o[12] = -(sx * e[0] + sy * e[1] + sz * e[2]); o[13] = -(ux * e[0] + uy * e[1] + uz * e[2]); o[14] = fx * e[0] + fy * e[1] + fz * e[2]; o[15] = 1;
  return { m: o, r: [sx, sy, sz], u: [ux, uy, uz] };
}

// 텍스처
function makeTex(src, w, h) {
  const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  if (w) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, src); else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
  return t;
}
function rayPixels() {
  const n = 128, d = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const u = (x + 0.5) / n * 2 - 1, v = (y + 0.5) / n * 2 - 1;
    let a = Math.exp(-Math.pow(u * 16, 2)) * Math.exp(-v * v * 2.2); // 12-18 가로 광선 삭제(게임 VfxRes.rayTex 와 같음)
    a = Math.min(1, a + 0.85 * Math.exp(-(u * u + v * v) * 22));
    const o = (y * n + x) * 4; d[o] = d[o + 1] = d[o + 2] = 255; d[o + 3] = Math.round(a * 255);
  }
  return d;
}
function getTex(ref) {
  const k = ref.key; if (RES.tex[k]) return RES.tex[k];
  let t;
  if (k === 'white') t = makeTex(new Uint8Array([255, 255, 255, 255]), 1, 1);
  else if (k === 'ray') t = makeTex(rayPixels(), 128, 128);
  else if (ref.crop) t = makeTex(RES.crop[k]);
  else t = makeTex(RES.img[k]);
  return (RES.tex[k] = t);
}

// 정점 버퍼
const vbo = gl.createBuffer(), vao = gl.createVertexArray();
let vbuf = new Float32Array(10 * 6000), vn = 0;
function pv(x, y, z, u, v, r, g, b, a, th) {
  if ((vn + 1) * 10 > vbuf.length) { const nb = new Float32Array(vbuf.length * 2); nb.set(vbuf); vbuf = nb; }
  const o = vn * 10; vbuf[o] = x; vbuf[o + 1] = y; vbuf[o + 2] = z; vbuf[o + 3] = u; vbuf[o + 4] = v; vbuf[o + 5] = r; vbuf[o + 6] = g; vbuf[o + 7] = b; vbuf[o + 8] = a; vbuf[o + 9] = th; vn++;
}
const m1 = Math.min;
const colA = new Float32Array(4), szv = new Float32Array(3), t3 = new Float32Array(3), t1 = new Float32Array(1);
// 12-18 '셰이더팩 모드'(게임 VfxBake 와 같은 식): 셰이더 팩이 켜져 픽셀 침식 셰이더를 못 쓸 때.
//  쿼드·메시 = 문턱을 12 단계(PK_K)로 끊어 단계별로 구운 그림처럼(문턱 k/12, 알파 식은 같음), 트레일·그림 못 읽음 = 침식 노이즈 채널의 '남는 면적 비율' 표(LUT)를 알파에 곱함.
let PACK = false; const PK_K = 12;
const LUTS = {};
function eroLut(e) {
  const t = e.eroTex; if (!t) return null;
  const key = t.key + '|' + e.eroChan; if (key in LUTS) return LUTS[key];
  let lut = null;
  try {
    const src = t.crop ? RES.crop[t.key] : RES.img[t.key];
    if (src) {
      const c = document.createElement('canvas'); c.width = src.width; c.height = src.height; const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(src, 0, 0);
      const d = g.getImageData(0, 0, c.width, c.height).data; const n = c.width * c.height; lut = new Float32Array(65);
      for (let i = 0; i <= 64; i++) { const th = i / 64; let sum = 0; for (let k = 0; k < n; k++) { const a = (d[k * 4 + e.eroChan] / 255 - 1.15 * th) / 0.15 + 1; sum += a < 0 ? 0 : (a > 1 ? 1 : a); } lut[i] = sum / n; }
    }
  } catch (err) { lut = null; }
  return (LUTS[key] = lut);
}
// 12-18 LUT(particleColorTexture): 수명 비율 u 가로, 세로 v=0.1(= lookup.y scales[1] 0.2 의 한가운데, 추정) 로 읽어 색·알파에 곱함. 모두 흰색·불투명이면 건너뜀.
function lutTabOf(e) {
  if (e.lutTab !== undefined) return e.lutTab;
  let tab = null;
  try {
    const t = e.lutRef; const src = t.crop ? RES.crop[t.key] : RES.img[t.key];
    if (src) {
      const c = document.createElement('canvas'); c.width = src.width; c.height = src.height; const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(src, 0, 0);
      const d = g.getImageData(0, 0, c.width, c.height).data; const row = Math.min(c.height - 1, Math.floor(0.1 * c.height));
      tab = new Float32Array(65 * 4); let non = false;
      for (let i = 0; i <= 64; i++) { const x = Math.min(c.width - 1, Math.round(i / 64 * (c.width - 1))); for (let k = 0; k < 4; k++) { const v = d[(row * c.width + x) * 4 + k] / 255; tab[i * 4 + k] = v; if (v < 0.99) non = true; } }
      if (!non) tab = null;
    }
  } catch (err) { tab = null; }
  return (e.lutTab = tab);
}
function lutMul(e, u, c) {
  if (!e.lutRef) return; const tab = lutTabOf(e); if (!tab) return;
  const f = u * 64, i = Math.min(63, Math.floor(f)), w = f - i;
  for (let k = 0; k < 4; k++) c[k] *= tab[i * 4 + k] + (tab[(i + 1) * 4 + k] - tab[i * 4 + k]) * w;
}
function eroFactor(e, pix, u) {
  if (!e.hasEro || pix) return 1; curveEval(e.ero, u, t1, 1);
  if (PACK) { const l = eroLut(e); if (l) { const th = t1[0]; if (th <= 0) return l[0]; if (th >= 1) return 0; const f = th * 64, i = Math.floor(f); return l[i] + (l[i + 1] - l[i]) * (f - i); } }
  const f = 1.075 - 1.15 * t1[0]; return f < 0 ? 0 : m1(f, 1);
}
function thrOf(e, u) { curveEval(e.ero, u, t1, 1); let th = m1(Math.max(t1[0], 0), 2.55); if (PACK && e.kind !== 2 && th < 1) th = Math.min(Math.floor(th * PK_K + 0.5), PK_K - 1) / PK_K; return th; }

function buildQuads(fx, r, cam, pix) {
  const e = r.e, p = r.p, t = fx.t;
  const tr = e.tex; const u0 = tr.u0, v0 = tr.v0, u1 = tr.u1, v1 = tr.v1;
  for (let i = 0; i < r.n; i++) {
    const b = i * S; const age = t - p[b + 17], life = p[b + 18];
    const u = life > 0 ? m1(age / life, 1) : 0;
    curveEval(e.color, u, colA, 4); lutMul(e, u, colA);
    const alpha = colA[3] * eroFactor(e, pix, u);
    if (alpha <= 0.002) continue;
    let th = 0; if (pix) { th = thrOf(e, u); if (th >= 1.0) continue; }
    const nan = Number.isNaN(p[b + 20]);
    const c = nan ? fx.cy : p[b + 20], s = nan ? fx.sy : p[b + 21];
    let ox, oy, oz;
    if (e.follow) { ox = fx.ax; oy = fx.ay; oz = fx.az; } else { ox = r.org[i * 3]; oy = r.org[i * 3 + 1]; oz = r.org[i * 3 + 2]; }
    const lx = p[b], ly = p[b + 1], lz = p[b + 2];
    const px = ox + (-c * lx + s * lz), py = oy + ly, pz = oz + (-s * lx - c * lz);
    szv[0] = e.size[0] * p[b + 12]; szv[1] = e.size[1] * p[b + 13]; szv[2] = e.size[2] * p[b + 14];
    if (e.sizeCurve) { curveEval(e.sizeCurve, u, t3, 3); szv[0] *= t3[0]; szv[1] *= t3[1]; szv[2] *= t3[2]; }
    if (e.uniform) { szv[1] = szv[0]; szv[2] = szv[0]; }
    let w = szv[0]; const h = e.square ? szv[0] : szv[1];
    const D = Math.PI / 180;
    const roll = ((p[b + 6] + p[b + 9] * age) + (p[b + 8] + p[b + 11] * age)) * D;
    const cr = Math.cos(roll), sr = Math.sin(roll);
    let rvx, rvy, rvz, uvx, uvy, uvz;
    if (e.orient) {
      const qx = -(p[b + 6] + p[b + 9] * age) * D, qy = -(p[b + 7] + p[b + 10] * age) * D, qz = (p[b + 8] + p[b + 11] * age) * D;
      const cx = Math.cos(qx), sx = Math.sin(qx), cy1 = Math.cos(qy), sy1 = Math.sin(qy), cz = Math.cos(qz), sz = Math.sin(qz);
      const r00 = cz * cy1, r10 = sz * cy1, r20 = -sy1;
      const r01 = cz * sy1 * sx - sz * cx, r11 = sz * sy1 * sx + cz * cx, r21 = cy1 * sx;
      rvx = -c * r00 + s * r20; rvy = r10; rvz = -s * r00 - c * r20;
      uvx = -c * r01 + s * r21; uvy = r11; uvz = -s * r01 - c * r21;
    } else if (e.ground) {
      const gx = -c, gz = -s, fx_ = -s, fz = c;
      rvx = gx * cr + fx_ * sr; rvy = 0; rvz = gz * cr + fz * sr;
      uvx = -gx * sr + fx_ * cr; uvy = 0; uvz = -gz * sr + fz * cr;
    } else if (e.dirOriented && (p[b + 3] !== 0 || p[b + 4] !== 0 || p[b + 5] !== 0)) {
      const vx = -c * p[b + 3] + s * p[b + 5], vy = p[b + 4], vz = -s * p[b + 3] - c * p[b + 5];
      let ddx = vx * cam.r[0] + vy * cam.r[1] + vz * cam.r[2], ddy = vx * cam.u[0] + vy * cam.u[1] + vz * cam.u[2];
      let n = Math.hypot(ddx, ddy); if (n < 1e-9) { ddx = 1; ddy = 0; n = 1; }
      ddx /= n; ddy /= n;
      const sp0 = Math.sqrt(p[b + 3] * p[b + 3] + p[b + 4] * p[b + 4] + p[b + 5] * p[b + 5]);
      w = w * (1 + sp0 * e.dirScale);
      rvx = cam.r[0] * ddx + cam.u[0] * ddy; rvy = cam.r[1] * ddx + cam.u[1] * ddy; rvz = cam.r[2] * ddx + cam.u[2] * ddy;
      uvx = -cam.r[0] * ddy + cam.u[0] * ddx; uvy = -cam.r[1] * ddy + cam.u[1] * ddx; uvz = -cam.r[2] * ddy + cam.u[2] * ddx;
    } else {
      rvx = cam.r[0] * cr + cam.u[0] * sr; rvy = cam.r[1] * cr + cam.u[1] * sr; rvz = cam.r[2] * cr + cam.u[2] * sr;
      uvx = -cam.r[0] * sr + cam.u[0] * cr; uvy = -cam.r[1] * sr + cam.u[1] * cr; uvz = -cam.r[2] * sr + cam.u[2] * cr;
    }
    let x0 = 0, y0 = 0, dw = 1, dh = 1;
    if (e.cols * e.rows > 1) {
      const frame = e.frames > 1 ? ((p[b + 19] | 0) + ((u * e.frames) | 0)) % e.frames : 0;
      const cx = frame % e.cols, cyy = Math.floor(frame / e.cols) % e.rows;
      x0 = cx / e.cols; y0 = cyy / e.rows; dw = 1 / e.cols; dh = 1 / e.rows;
    }
    const ta = u1 - u0, tb = v1 - v0;
    const ua = u0 + x0 * ta, ub = u0 + (x0 + dw) * ta, va = v0 + y0 * tb, vb = v0 + (y0 + dh) * tb;
    const hw = w * 0.5, hh = h * 0.5;
    const R = m1(colA[0], 1), G = m1(colA[1], 1), B = m1(colA[2], 1), Aa = m1(alpha, 1);
    const ax_ = px - rvx * hw + uvx * hh, ay_ = py - rvy * hw + uvy * hh, az_ = pz - rvz * hw + uvz * hh;
    const bx_ = px + rvx * hw + uvx * hh, by_ = py + rvy * hw + uvy * hh, bz_ = pz + rvz * hw + uvz * hh;
    const cx_ = px + rvx * hw - uvx * hh, cy_ = py + rvy * hw - uvy * hh, cz_ = pz + rvz * hw - uvz * hh;
    const dx_ = px - rvx * hw - uvx * hh, dy_ = py - rvy * hw - uvy * hh, dz_ = pz - rvz * hw - uvz * hh;
    pv(ax_, ay_, az_, ua, va, R, G, B, Aa, th); pv(bx_, by_, bz_, ub, va, R, G, B, Aa, th); pv(cx_, cy_, cz_, ub, vb, R, G, B, Aa, th);
    pv(ax_, ay_, az_, ua, va, R, G, B, Aa, th); pv(cx_, cy_, cz_, ub, vb, R, G, B, Aa, th); pv(dx_, dy_, dz_, ua, vb, R, G, B, Aa, th);
  }
}
function buildMeshes(fx, r, pix) {
  const e = r.e, p = r.p, t = fx.t, M = e.meshF; const mp = M.pos, muv = M.uv, mc = e.vertexColor ? M.col : null, idx = M.idx;
  const D = Math.PI / 180;
  for (let i = 0; i < r.n; i++) {
    const b = i * S; const age = t - p[b + 17], life = p[b + 18];
    const u = life > 0 ? m1(age / life, 1) : 0;
    curveEval(e.color, u, colA, 4); lutMul(e, u, colA);
    const alpha = colA[3] * eroFactor(e, pix, u);
    if (alpha <= 0.002) continue;
    let th = 0; if (pix) { th = thrOf(e, u); if (th >= 1.0) continue; }
    const nan = Number.isNaN(p[b + 20]);
    const c = nan ? fx.cy : p[b + 20], s = nan ? fx.sy : p[b + 21];
    let ox, oy, oz;
    if (e.follow) { ox = fx.ax; oy = fx.ay; oz = fx.az; } else { ox = r.org[i * 3]; oy = r.org[i * 3 + 1]; oz = r.org[i * 3 + 2]; }
    const lx = p[b], ly = p[b + 1], lz = p[b + 2];
    const bx = ox + (-c * lx + s * lz), by = oy + ly, bz = oz + (-s * lx - c * lz);
    szv[0] = e.size[0] * p[b + 12]; szv[1] = e.size[1] * p[b + 13]; szv[2] = e.size[2] * p[b + 14];
    if (e.sizeCurve) { curveEval(e.sizeCurve, u, t3, 3); szv[0] *= t3[0]; szv[1] *= t3[1]; szv[2] *= t3[2]; }
    if (e.uniform) { szv[1] = szv[0]; szv[2] = szv[0]; }
    const rx = (p[b + 6] + p[b + 9] * age) * D, ry = (p[b + 7] + p[b + 10] * age) * D, rz = (p[b + 8] + p[b + 11] * age) * D;
    const cx = Math.cos(rx), sx = Math.sin(rx), cyy = Math.cos(ry), syy = Math.sin(ry), cz = Math.cos(rz), sz = Math.sin(rz);
    const r00 = cz * cyy, r01 = cz * syy * sx - sz * cx, r02 = cz * syy * cx + sz * sx;
    const r10 = sz * cyy, r11 = sz * syy * sx + cz * cx, r12 = sz * syy * cx - cz * sx;
    const r20 = -syy, r21 = cyy * sx, r22 = cyy * cx;
    const a00 = (-c * r00 + s * r20) * szv[0], a01 = (-c * r01 + s * r21) * szv[1], a02 = (-c * r02 + s * r22) * szv[2];
    const a10 = r10 * szv[0], a11 = r11 * szv[1], a12 = r12 * szv[2];
    const a20 = (-s * r00 - c * r20) * szv[0], a21 = (-s * r01 - c * r21) * szv[1], a22 = (-s * r02 - c * r22) * szv[2];
    const uox = e.uvOffset[0] + p[b + 15], uoy = e.uvOffset[1] + p[b + 16], usx = e.uvScale[0], usy = e.uvScale[1];
    const cr0 = colA[0], cg0 = colA[1], cb0 = colA[2];
    for (let k = 0; k < idx.length; k++) {
      const v = idx[k]; const x = mp[v * 3], y = mp[v * 3 + 1], z = mp[v * 3 + 2];
      let R = cr0, G = cg0, B = cb0, A = alpha;
      if (mc) { R *= mc[v * 4]; G *= mc[v * 4 + 1]; B *= mc[v * 4 + 2]; A *= mc[v * 4 + 3]; }
      pv(a00 * x + a01 * y + a02 * z + bx, a10 * x + a11 * y + a12 * z + by, a20 * x + a21 * y + a22 * z + bz,
        muv[v * 2] * usx + uox, muv[v * 2 + 1] * usy + uoy, m1(R, 1), m1(G, 1), m1(B, 1), m1(A, 1), th);
    }
  }
}
function buildTrail(fx, r, cam, pix) {
  const e = r.e, t = fx.t; const cap = r.tt.length;
  if (fx.endT >= 0 && e.emitterLife < 0 && t - fx.endT >= END_TRAIL) { r.tCount = 0; return; }
  while (r.tCount > 0 && t - r.tt[r.tHead] >= e.life) { r.tHead = (r.tHead + 1) % cap; r.tCount--; }
  const n = r.tCount; if (n < 2) return;
  let dist = 0, px0 = 0, py0 = 0, pz0 = 0;
  let pxl = 0, pyl = 0, pzl = 0, pxr = 0, pyr = 0, pzr = 0, pu = 0, pr = 0, pg = 0, pb = 0, pa = 0, pe = 0;
  const tile = e.tiling;
  for (let i = 0; i < n; i++) {
    const ix = (r.tHead + i) % cap, ia = (r.tHead + Math.max(i - 1, 0)) % cap, ib = (r.tHead + Math.min(i + 1, n - 1)) % cap;
    const x = r.tp[ix * 3], y = r.tp[ix * 3 + 1], z = r.tp[ix * 3 + 2];
    if (i > 0) dist += Math.sqrt((x - px0) * (x - px0) + (y - py0) * (y - py0) + (z - pz0) * (z - pz0));
    px0 = x; py0 = y; pz0 = z;
    const dX = r.tp[ib * 3] - r.tp[ia * 3], dY = r.tp[ib * 3 + 1] - r.tp[ia * 3 + 1], dZ = r.tp[ib * 3 + 2] - r.tp[ia * 3 + 2];
    const dx = dX * cam.r[0] + dY * cam.r[1] + dZ * cam.r[2], dy = dX * cam.u[0] + dY * cam.u[1] + dZ * cam.u[2];
    const nn = Math.hypot(dx, dy); let qx, qy;
    if (nn > 1e-9) { qx = -dy / nn; qy = dx / nn; } else { qx = 0; qy = 1; }
    const perx = cam.r[0] * qx + cam.u[0] * qy, pery = cam.r[1] * qx + cam.u[1] * qy, perz = cam.r[2] * qx + cam.u[2] * qy;
    const u = m1((t - r.tt[ix]) / e.life, 1);
    let wd = e.size[0];
    if (e.sizeCurve) { curveEval(e.sizeCurve, u, t3, 3); wd *= t3[0]; }
    curveEval(e.color, u, colA, 4); lutMul(e, u, colA);
    const al = colA[3] * eroFactor(e, pix, u);
    const ce = pix ? thrOf(e, u) : 0;
    const hw = wd * 0.5, tu = dist / tile;
    const lx = x + perx * hw, ly = y + pery * hw, lz = z + perz * hw, rx = x - perx * hw, ry = y - pery * hw, rz = z - perz * hw;
    if (i > 0) {
      const R0 = m1(pr, 1), G0 = m1(pg, 1), B0 = m1(pb, 1), A0 = m1(pa, 1), R1 = m1(colA[0], 1), G1 = m1(colA[1], 1), B1 = m1(colA[2], 1), A1 = m1(al, 1);
      pv(pxl, pyl, pzl, pu, 0, R0, G0, B0, A0, pe); pv(pxr, pyr, pzr, pu, 1, R0, G0, B0, A0, pe); pv(rx, ry, rz, tu, 1, R1, G1, B1, A1, ce);
      pv(pxl, pyl, pzl, pu, 0, R0, G0, B0, A0, pe); pv(rx, ry, rz, tu, 1, R1, G1, B1, A1, ce); pv(lx, ly, lz, tu, 0, R1, G1, B1, A1, ce);
    }
    pxl = lx; pyl = ly; pzl = lz; pxr = rx; pyr = ry; pzr = rz; pu = tu; pr = colA[0]; pg = colA[1]; pb = colA[2]; pa = al; pe = ce;
  }
}

function drawFx(fx, cam, VP) {
  gl.useProgram(FX);
  gl.uniformMatrix4fv(uni(FX, 'uVP'), false, VP);
  gl.uniform1i(uni(FX, 'uTex'), 0); gl.uniform1i(uni(FX, 'uEro'), 1); gl.uniform1i(uni(FX, 'uMul'), 2);
  gl.enable(gl.BLEND); gl.depthMask(false); gl.disable(gl.CULL_FACE); gl.depthFunc(gl.LEQUAL);
  gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
  const stride = 40;
  for (const [n, sz, off] of [['aPos', 3, 0], ['aUV', 2, 12], ['aCol', 4, 20], ['aThr', 1, 36]]) { const l = loc(FX, n); gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, sz, gl.FLOAT, false, stride, off); }
  for (const r of fx.rts) {
    const e = r.e;
    if (e.kind === 2 ? r.tCount < 2 : r.n === 0) continue;
    const pix = e.hasEro && !!e.eroTex && !(PACK && e.kind === 2);
    vn = 0;
    if (e.kind === 0) buildQuads(fx, r, cam, pix); else if (e.kind === 1) buildMeshes(fx, r, pix); else buildTrail(fx, r, cam, pix);
    if (!vn) continue;
    if (e.add) gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE, gl.SRC_ALPHA, gl.ONE); else gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, getTex(e.tex));
    gl.uniform1i(uni(FX, 'uErode'), pix ? 1 : 0); gl.uniform1i(uni(FX, 'uMulOn'), e.mul ? 1 : 0); gl.uniform1i(uni(FX, 'uClamp'), e.clamp ? 1 : 0);
    if (e.mul) { const M = e.mul, q = e.kind === 0 ? e.tex : { u0: 0, v0: 0, u1: 1, v1: 1 }, ag = Math.max(0, fx.t - (e.ts || 0)); gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, getTex({ key: M.file })); gl.activeTexture(gl.TEXTURE0); gl.uniform4f(uni(FX, 'uRect'), q.u0, q.v0, q.u1 - q.u0, q.v1 - q.v0); gl.uniform4f(uni(FX, 'uMulA'), e.cols * M.div[0], e.rows * M.div[1], M.off[0], M.off[1]); gl.uniform2f(uni(FX, 'uMulB'), (M.scroll[0] * ag) % 1, (M.scroll[1] * ag) % 1); }
    gl.uniform1i(uni(FX, 'uAT'), e.at && (pix || !e.hasEro) ? 1 : 0);
    if (pix) {
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, getTex(e.eroTex)); gl.activeTexture(gl.TEXTURE0);
      const q = e.kind === 0 ? e.tex : { u0: 0, v0: 0, u1: 1, v1: 1 };
      gl.uniform4f(uni(FX, 'uRect'), q.u0, q.v0, q.u1 - q.u0, q.v1 - q.v0);
      const ch = e.eroChan; gl.uniform4f(uni(FX, 'uChan'), ch === 0 ? 1 : 0, ch === 1 ? 1 : 0, ch === 2 ? 1 : 0, ch === 3 ? 1 : 0);
    }
    gl.bufferData(gl.ARRAY_BUFFER, vbuf.subarray(0, vn * 10), gl.STREAM_DRAW);
    gl.drawArrays(gl.TRIANGLES, 0, vn);
  }
  gl.depthMask(true); gl.disable(gl.BLEND);
}

// ---------------------------------------------------------------- 바닥·사람 상자·제드 모델
const lineBuf = gl.createBuffer(), lineVao = gl.createVertexArray();
let lineN = 0, humanOff = 0, humanN = 0;
(function () {
  const v = []; const L = (x0, y0, z0, x1, y1, z1, c) => v.push(x0, y0, z0, ...c, x1, y1, z1, ...c);
  for (let i = -20; i <= 20; i++) {
    const major = i % 5 === 0; const c = i === 0 ? [0.35, 0.4, 0.55, 1] : major ? [0.26, 0.3, 0.4, 1] : [0.15, 0.17, 0.23, 1];
    L(i, 0, -20, i, 0, 20, c); L(-20, 0, i, 20, 0, i, c);
  }
  L(0, 0, 0, 0, 0, 2.5, [0.3, 0.9, 0.4, 1]); L(0, 0, 2.5, 0.25, 0, 2.1, [0.3, 0.9, 0.4, 1]); L(0, 0, 2.5, -0.25, 0, 2.1, [0.3, 0.9, 0.4, 1]); // +z = 앞
  lineN = v.length / 7; humanOff = lineN;
  const hx = 3.0, hw = 0.3, hd = 0.3, hh = 1.8, c = [0.9, 0.8, 0.3, 1];
  const P = [[-hw, 0, -hd], [hw, 0, -hd], [hw, 0, hd], [-hw, 0, hd], [-hw, hh, -hd], [hw, hh, -hd], [hw, hh, hd], [-hw, hh, hd]];
  for (const [a, b] of [[0, 1], [1, 2], [2, 3], [3, 0], [4, 5], [5, 6], [6, 7], [7, 4], [0, 4], [1, 5], [2, 6], [3, 7]]) L(hx + P[a][0], P[a][1], P[a][2], hx + P[b][0], P[b][1], P[b][2], c);
  humanN = v.length / 7 - humanOff;
  gl.bindVertexArray(lineVao); gl.bindBuffer(gl.ARRAY_BUFFER, lineBuf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(v), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(loc(LINE, 'aPos')); gl.vertexAttribPointer(loc(LINE, 'aPos'), 3, gl.FLOAT, false, 28, 0);
  gl.enableVertexAttribArray(loc(LINE, 'aCol')); gl.vertexAttribPointer(loc(LINE, 'aCol'), 4, gl.FLOAT, false, 28, 12);
})();
const zed = { ready: false, n: 0, vao: gl.createVertexArray(), buf: gl.createBuffer(), tex: null, h: 0 };
async function loadZed() {
  try {
    const d = await getJSON('data/zed/skin.json');
    const r = await fetch('data/zed/zed.png'); const bmp = await createImageBitmap(await r.blob(), BMP_OPT);
    const tw = d.texture_size[0], th = d.texture_size[1];
    const out = []; let ymax = 0, ymin = 1e9;
    for (const g of d.groups) {
      if (g.default === false) continue;
      const v = g.v, ix = g.i;
      for (let k = 0; k < ix.length; k++) { const o = ix[k] * 8; out.push(-v[o] / 16, v[o + 1] / 16, v[o + 2] / 16, v[o + 3] / tw, v[o + 4] / th, -v[o + 5], v[o + 6], v[o + 7]); ymax = Math.max(ymax, v[o + 1] / 16); ymin = Math.min(ymin, v[o + 1] / 16); }
    }
    zed.n = out.length / 8; zed.h = ymax - ymin;
    gl.bindVertexArray(zed.vao); gl.bindBuffer(gl.ARRAY_BUFFER, zed.buf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(out), gl.STATIC_DRAW);
    const st = 32;
    gl.enableVertexAttribArray(loc(MESH, 'aPos')); gl.vertexAttribPointer(loc(MESH, 'aPos'), 3, gl.FLOAT, false, st, 0);
    gl.enableVertexAttribArray(loc(MESH, 'aUV')); gl.vertexAttribPointer(loc(MESH, 'aUV'), 2, gl.FLOAT, false, st, 12);
    gl.enableVertexAttribArray(loc(MESH, 'aN')); gl.vertexAttribPointer(loc(MESH, 'aN'), 3, gl.FLOAT, false, st, 20);
    zed.tex = makeTex(bmp); zed.ready = true;
  } catch (e) { ERRS.push('zed ' + e); }
}

// ---------------------------------------------------------------- 카메라
const cam = { yaw: 0.35, pitch: 0.28, dist: 9, tx: 0, ty: 1.6, tz: 0 };
const CAMS = { front: [0, 0.12], side: [Math.PI / 2, 0.12], top: [0, 1.5] };
function setCam(n) { const c = CAMS[n]; cam.yaw = c[0]; cam.pitch = c[1]; }
(function () {
  let drag = null;
  canvas.addEventListener('contextmenu', e => e.preventDefault());
  canvas.addEventListener('mousedown', e => { drag = { x: e.clientX, y: e.clientY, pan: e.button === 2 || e.shiftKey }; });
  window.addEventListener('mouseup', () => { drag = null; });
  window.addEventListener('mousemove', e => {
    if (!drag) return; const dx = e.clientX - drag.x, dy = e.clientY - drag.y; drag.x = e.clientX; drag.y = e.clientY;
    if (drag.pan) { const k = cam.dist * 0.0015; const sy = Math.sin(cam.yaw), cy = Math.cos(cam.yaw); cam.tx -= (cy * dx) * k; cam.tz += (sy * dx) * k; cam.ty += dy * k; }
    else if (!(ST.mode === 'play' && typeof PL !== 'undefined' && !PL.rotate)) { cam.yaw -= dx * 0.006; cam.pitch = Math.max(-1.5, Math.min(1.55, cam.pitch + dy * 0.006)); }
  });
  canvas.addEventListener('wheel', e => { e.preventDefault(); cam.dist = Math.max(1, Math.min(80, cam.dist * Math.exp(e.deltaY * 0.001))); }, { passive: false });
})();

// ---------------------------------------------------------------- 재생
const ST = { item: null, def: null, fx: null, playing: false, speed: 1, seed: 1, ended: false, real: 0, frozen: false, mode: 'fx', tab: 'fx' };
const inScene = () => ST.mode === 'scene' && SC.spec;
function newFx() { if (ST.fx) ST.fx.release(); ST.seed++; ST.fx = new Fx(ST.def, ST.seed); ST.ended = false; applyAnchor(); }
function flyOf(it) { return it && it.fly ? it.fly : null; }
function applyAnchor() {
  const fx = ST.fx; if (!fx) return; const f = flyOf(ST.item);
  if (!f) { fx.ax = 0; fx.ay = 0; fx.az = 0; return; }
  const k = $('flyCk').checked ? Math.min(fx.t / f.T, 1) : 0;
  fx.ax = 0; fx.ay = f.y; fx.az = f.dist * k;
}
function advance(dt) {
  const fx = ST.fx; if (!fx || ST.ended) return;
  let rem = dt;
  while (rem > 1e-6) {
    const s = Math.min(rem, 1 / 30); applyAnchor(); fx.step(s); rem -= s;
    if (fx.finished()) { applyAnchor(); ST.ended = true; break; }
  }
  applyAnchor();
}
function seek(t) { newFx(); ST.seed--; ST.fx.seed = ST.seed; advance(t); }
async function selectItem(it, play) {
  ST.mode = 'fx'; scRelease(); ST.item = it; $('status').textContent = '불러오는 중…';
  document.querySelectorAll('.row').forEach(r => r.classList.toggle('sel', r.dataset.key === it.key));
  let def = null;
  try { def = await loadDef(it.file); } catch (e) { ERRS.push('load ' + it.file + ' ' + e); }
  if (ST.item !== it) return;
  if (def && it.only) def = Object.assign({}, def, { ems: def.ems.filter(m => m.ray || (m.tex && m.tex.key === 'white')) }); // 우리 그림 이미터만
  ST.def = def;
  if (!def) { $('status').textContent = '불러오기 실패'; return; }
  const bodyOnly = def.ems.length === 0 && def.gen > 0;
  const notes = [];
  if (bodyOnly) notes.push('보스 몸에만: 몸 녹임(gen) 이미터라 입자 재생 대상이 아닙니다.');
  if (def.skipped) notes.push('화면 왜곡/스킨드 이미터 ' + def.skipped + '개는 이 룸에서 생략됨.');
  if (def.gen && !bodyOnly) notes.push('몸 녹임(gen) 이미터 ' + def.gen + '개 생략.');
  if (it.file === 'e_cas' || it.file === 'e_cas_orig') notes.push('E 는 게임처럼 서버 원 반경 6.4 에 맞춰 키움(NAME_SCALE).');
  $('note').textContent = notes.join(' ');
  $('flyCk').parentElement.style.opacity = flyOf(it) ? 1 : 0.4;
  newFx(); ST.fx.t = 0; ST.playing = play !== false; $('playBtn').textContent = ST.playing ? '일시정지' : '재생';
  $('status').textContent = '';
  if (flyOf(it) && $('followCk').checked) { cam.tz = 0; }
}

// ---------------------------------------------------------------- 그리기 루프
function resize() { const r = canvas.getBoundingClientRect(), d = Math.min(window.devicePixelRatio || 1, 2); const w = Math.max(2, Math.round(r.width * d)), h = Math.max(2, Math.round(r.height * d)); if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; } }
function frame(ts) {
  const dtReal = ST.real ? Math.min((ts - ST.real) / 1000, 0.1) : 0; ST.real = ts;
  if (!ST.frozen) tick(dtReal);
  draw();
  requestAnimationFrame(frame);
}
function tick(dtReal) {
  if (ST.mode === 'play') { playTick(dtReal); return; }
  if (inScene()) {
    if (ST.playing && !SC.ended) scAdvance(dtReal * ST.speed);
    if (SC.ended && ST.playing && $('loopCk').checked) scSeek(0);
    else if (SC.ended && ST.playing) { ST.playing = false; $('playBtn').textContent = '다시 재생'; }
    return;
  }
  const fx = ST.fx; if (!fx) return;
  if (ST.playing && !ST.ended) advance(dtReal * ST.speed);
  if (ST.ended && ST.playing && $('loopCk').checked) { newFx(); }
  else if (ST.ended && ST.playing) { ST.playing = false; $('playBtn').textContent = '다시 재생'; }
}
function draw() {
  resize();
  gl.viewport(0, 0, canvas.width, canvas.height);
  if (ST.mode === 'play') { playDraw(); return; }
  gl.clearColor(0.043, 0.051, 0.07, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL);
  const fx = ST.fx;
  if (fx && $('followCk').checked && flyOf(ST.item)) { cam.tz += (fx.az - cam.tz) * 0.15; }
  const cp = Math.cos(cam.pitch), eye = [cam.tx + cam.dist * Math.sin(cam.yaw) * cp, cam.ty + cam.dist * Math.sin(cam.pitch), cam.tz + cam.dist * Math.cos(cam.yaw) * cp];
  const V = lookAt(eye, [cam.tx, cam.ty, cam.tz], [0, 1, 0]);
  const VP = m4mul(persp(50 * Math.PI / 180, canvas.width / canvas.height, 0.05, 300), V.m);
  gl.useProgram(LINE); gl.uniformMatrix4fv(uni(LINE, 'uVP'), false, VP); gl.bindVertexArray(lineVao);
  gl.uniform3f(uni(LINE, 'uOff'), 0, 0, 0);
  gl.drawArrays(gl.LINES, 0, lineN);
  const sc = inScene() ? SC.spec : null;
  if ($('humanCk').checked && (!sc || sc.target)) { const tg = sc ? sc.target : { x: 3, z: 0 }; gl.uniform3f(uni(LINE, 'uOff'), tg.x - 3, 0, tg.z); gl.drawArrays(gl.LINES, humanOff, humanN); gl.uniform3f(uni(LINE, 'uOff'), 0, 0, 0); }
  const zs = parseFloat($('zedScale').value) || 1, bind = $('bindCk').checked;
  if (sc && Z.ready) { // 12-18 그림자 모델(게임 ZedShadow): 제드 모델 체크와 독립. 반투명이라 불투명 제드 뒤에 그림.
    const zOn = $('zedCk').checked, sOn = $('shadowCk').checked, Lz = scZeds();
    for (const z of Lz) if (!z.shadow && zOn) zDraw({ rec: bind ? null : z.rec, t: z.t, x: z.x, y: 0, z: z.z, yaw: z.yaw, scale: zs }, VP);
    for (const z of Lz) if (z.shadow && sOn) zDraw({ rec: bind ? null : z.rec, t: z.t, x: z.x, y: 0, z: z.z, yaw: z.yaw, scale: zs, skin: z.skin, alpha: z.alpha }, VP);
  }
  if (!sc && $('zedCk').checked && Z.ready) {
    { const idle = Z.recs.idle ? Object.assign({}, Z.recs.idle, { loop: true }) : null; zDraw({ rec: bind ? null : idle, t: fx ? fx.t : 0, x: 0, y: 0, z: 0, yaw: 0, scale: zs }, VP); }
  }
  if (sc) { for (const L of SC.live) drawFx(L.fx, V, VP); }
  else if (fx) drawFx(fx, V, VP);
  const hud = $('hud');
  if (sc) {
    const it = ST.item; const zz = scZeds().map(z => z.anim).join(' + ');
    let live = 0; for (const L of SC.live) live += L.fx.liveCount();
    hud.innerHTML = '<b>' + it.label + '</b> ' + (it.kind === 'tech' ? '(기술 묶음)' : '(동작)') + '<br>동작: ' + (zz || '(안 보임)') + ' · 입자 ' + live + (Z.ready ? ' · 제드 높이 ' + (Z.h * zs).toFixed(2) + '블록' : '');
    $('tm').textContent = SC.t.toFixed(2) + ' / ' + SC.dur.toFixed(2) + ' 초 (' + Math.round(SC.t * 20) + ' 틱)';
    if (!document.activeElement || document.activeElement.id !== 'prog') $('prog').value = Math.min(1000, Math.round(SC.t / SC.dur * 1000));
  } else if (ST.item && fx) {
    const it = ST.item, tg = tagOf(it);
    hud.innerHTML = '<b>' + it.no + ' ' + it.file + '</b> ' + it.label + ' · ' + tg.txt + '<br>입자 ' + fx.liveCount() + (Z.ready ? ' · 제드 높이 ' + (Z.h * zs).toFixed(2) + '블록' : '');
    $('tm').textContent = fx.t.toFixed(2) + ' / ' + fx.def.duration.toFixed(2) + ' 초';
    if (!document.activeElement || document.activeElement.id !== 'prog') $('prog').value = Math.min(1000, Math.round(fx.t / fx.def.duration * 1000));
  } else hud.textContent = '왼쪽 목록에서 눌러 재생';
}

// ---------------------------------------------------------------- 목록·선택 UI
const SEL_KEY = 'fxroom3d_sel_v1';
let SEL = {}; try { SEL = JSON.parse(localStorage.getItem(SEL_KEY) || '{}'); } catch (e) { SEL = {}; }
function saveSel() { try { localStorage.setItem(SEL_KEY, JSON.stringify(SEL)); } catch (e) { } sum(); }
function sum() { const k = Object.values(SEL).filter(v => v === 'k').length, d = Object.values(SEL).filter(v => v === 'd').length; $('sum').textContent = '살림 ' + k + ' · 없앰 ' + d + ' / ' + ITEMS.length; }
function buildList() {
  const L = $('list'); L.innerHTML = '';
  document.querySelectorAll('.tab').forEach(b => b.classList.toggle('on', b.dataset.tab === ST.tab));
  $('copyBtn').style.display = $('clearBtn').style.display = $('sum').style.display = ST.tab === 'fx' ? '' : 'none';
  if (ST.tab === 'motion') return buildMotionList(L);
  if (ST.tab === 'tech') return buildTechList(L);
  if (ST.tab === 'play') return buildPlayList(L);
  if (ST.tab === 'snd') return buildSoundList(L);
  let lastCat = null;
  const names = { used: '목록 1~23', off: '24~27 (예전에 끈 것)', orig: '지운 이미터', unused: '29~ (처음엔 안 쓰던 것)', made: '우리가 만든 그림 (원본에 그림 없음 · 그 이미터만 재생)' };
  for (const it of ITEMS) {
    if (it.cat !== lastCat) { const g = document.createElement('div'); g.className = 'grp'; g.textContent = names[it.cat]; L.appendChild(g); lastCat = it.cat; }
    const tg = tagOf(it);
    const r = document.createElement('div'); r.className = 'row'; r.dataset.key = it.key;
    r.innerHTML = '<span class="no">' + it.no + '</span><span class="nm">' + it.file + '<small>' + it.label + '</small></span><span class="tag ' + tg.cls + '">' + tg.txt + '</span>' +
      '<span class="mk"><button class="k" title="살림">살림</button><button class="d" title="없앰">없앰</button></span>';
    const kb = r.querySelector('.k'), db = r.querySelector('.d');
    const refresh = () => { kb.classList.toggle('on', SEL[it.key] === 'k'); db.classList.toggle('on', SEL[it.key] === 'd'); };
    kb.onclick = e => { e.stopPropagation(); SEL[it.key] = SEL[it.key] === 'k' ? undefined : 'k'; if (!SEL[it.key]) delete SEL[it.key]; refresh(); saveSel(); };
    db.onclick = e => { e.stopPropagation(); SEL[it.key] = SEL[it.key] === 'd' ? undefined : 'd'; if (!SEL[it.key]) delete SEL[it.key]; refresh(); saveSel(); };
    r.onclick = () => selectItem(it, true);
    refresh(); L.appendChild(r);
  }
  if (ST.item && ST.mode === 'fx') document.querySelectorAll('.row').forEach(r => r.classList.toggle('sel', r.dataset.key === ST.item.key));
  sum();
}
// 12-19 소리 탭: data/sound_usage.json(tools/build_sound_usage.py)을 이벤트별로 나열, 파일마다 재생 버튼. 버튼 누를 때만 재생.
let SNDU = null;
function buildSoundList(L) {
  if (SNDU === null) { L.textContent = '소리 목록 불러오는 중…'; getJSON('data/sound_usage.json').then(j => { SNDU = j; }).catch(e => { SNDU = false; ERRS.push('sound_usage ' + e); }).then(() => ST.tab === 'snd' && buildList()); return; }
  if (!SNDU) { L.textContent = '소리 목록(data/sound_usage.json)을 못 불러옴: tools/build_sound_usage.py 를 돌릴 것'; return; }
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const names = { used: '게임에서 쓰는 소리', off: '정의만 있고 게임이 부르지 않음', empty: '이름만 있고 파일 없음' };
  let last = null;
  for (const e of SNDU.events) {
    if (e.status !== last) { const g = document.createElement('div'); g.className = 'grp'; g.textContent = names[e.status]; L.appendChild(g); last = e.status; }
    const tg = e.status === 'used' ? ['used', '사용'] : e.status === 'off' ? ['off', '호출 없음'] : ['unused', '파일 없음'];
    const h = document.createElement('div'); h.className = 'row'; h.style.cursor = 'default';
    h.innerHTML = '<span class="nm" style="white-space:normal"><b>' + esc(e.name) + '</b><small>' + esc(e.desc) + (e.guess ? ' (추정)' : '') + (e.random ? ' · 무작위 ' + e.files.length + '개 중 하나' : '') + '</small></span><span class="tag ' + tg[0] + '">' + tg[1] + '</span>';
    L.appendChild(h);
    if (e.calls.length) {
      const c = document.createElement('div'); c.style.cssText = 'padding:2px 8px 2px 20px;color:#7d86a3;font-size:11px;border-bottom:1px solid #181c28';
      c.textContent = '호출: ' + e.calls.map(x => x.src + (x.vol != null ? ' (음량 ' + x.vol + ')' : '')).join(', '); L.appendChild(c);
    }
    for (const f of e.files) {
      const r = document.createElement('div'); r.className = 'row'; r.style.paddingLeft = '20px';
      r.innerHTML = '<span class="nm">' + esc(f.f) + '.ogg</span>' + (f.inRoom ? '' : '<span class="tag orig">룸에 없음</span>') + '<span class="mk"><button class="k">재생</button></span>';
      const pl = () => { if (window.SND && SND.playFile && f.inRoom) SND.playFile(f.f, 1); };
      r.querySelector('button').onclick = ev => { ev.stopPropagation(); pl(); }; r.onclick = pl; L.appendChild(r);
    }
  }
  if (SNDU.roomUnused.length) {
    const g = document.createElement('div'); g.className = 'grp'; g.textContent = '룸에만 있는 파일(게임 이벤트에 안 들어감)'; L.appendChild(g);
    for (const f of SNDU.roomUnused) {
      const r = document.createElement('div'); r.className = 'row';
      r.innerHTML = '<span class="nm">' + esc(f) + '.ogg</span><span class="tag unused">미사용</span><span class="mk"><button class="k">재생</button></span>';
      const pl = () => { if (window.SND && SND.playFile) SND.playFile(f, 1); };
      r.querySelector('button').onclick = ev => { ev.stopPropagation(); pl(); }; r.onclick = pl; L.appendChild(r);
    }
  }
}
function descOf(name) {
  for (const [, arr] of MOTION_GROUPS) for (const [n, d] of arr) if (n === name) return d;
  return '';
}
function buildMotionList(L) {
  if (!Z.ready) { L.textContent = '제드 자료 불러오는 중…'; setTimeout(() => ST.tab === 'motion' && buildList(), 400); return; }
  for (const [gn, arr] of MOTION_GROUPS) {
    const g = document.createElement('div'); g.className = 'grp'; g.textContent = gn; L.appendChild(g);
    for (const [n, d] of arr) {
      const ix = Z.index[n]; if (!ix) continue;
      const r = document.createElement('div'); r.className = 'row'; r.dataset.key = 'm:' + n;
      r.innerHTML = '<span class="nm">' + n + '<small>' + d + '</small></span><span class="tag unused">' + ix.len.toFixed(2) + '초' + (ix.loop ? ' 반복' : '') + '</span>';
      r.onclick = () => selectMotion(n, true); L.appendChild(r);
    }
  }
  if (ST.item && ST.item.kind === 'motion') document.querySelectorAll('.row').forEach(r => r.classList.toggle('sel', r.dataset.key === ST.item.key));
}
function buildTechList(L) {
  if (!Z.ready) { L.textContent = '제드 자료 불러오는 중…'; setTimeout(() => ST.tab === 'tech' && buildList(), 400); return; }
  TECH = TECH || techSpecs();
  const g = document.createElement('div'); g.className = 'grp'; g.textContent = '기술 묶음 = 게임과 같은 동작 + 이펙트를 같은 시점에'; L.appendChild(g);
  for (const sp of TECH) {
    const r = document.createElement('div'); r.className = 'row'; r.dataset.key = 't:' + sp.key;
    r.innerHTML = '<span class="nm">' + sp.label + '<small>' + sp.desc + '</small></span>';
    r.onclick = () => selectTech(sp.key, true); L.appendChild(r);
  }
  if (ST.item && ST.item.kind === 'tech') document.querySelectorAll('.row').forEach(r => r.classList.toggle('sel', r.dataset.key === ST.item.key));
}
let TECH = null;
async function selectMotion(name, play) {
  ST.mode = 'scene'; ST.fx = null; ST.def = null; $('status').textContent = '불러오는 중…';
  const rec = await zLoadAnim(name); const ix = Z.index[name];
  const it = { kind: 'motion', key: 'm:' + name, label: name + ' · ' + descOf(name) }; ST.item = it;
  const spec = { zeds: [{ id: 'body', segs: [{ at: 0, anim: name, loop: !!ix.loop }], path: () => ({ x: 0, z: 0, yaw: 0, vis: true }) }], events: [], target: null, dur: ix.len, cam: { tz: 0, dist: 9 } };
  scReset(spec); cam.tz = 0; cam.dist = 9; ST.playing = play !== false; $('playBtn').textContent = ST.playing ? '일시정지' : '재생'; $('note').textContent = '동작만 재생(이펙트 없음). 길이 ' + ix.len + '초' + (ix.loop ? ' · 반복 동작' : ' · 끝나면 마지막 자세 유지');
  document.querySelectorAll('.row').forEach(r => r.classList.toggle('sel', r.dataset.key === it.key)); $('status').textContent = '';
}
async function selectTech(key, play) {
  TECH = TECH || techSpecs();
  const spec = TECH.find(t => t.key === key); if (!spec) return;
  ST.mode = 'scene'; ST.fx = null; ST.def = null; $('status').textContent = '불러오는 중…';
  await scLoad(spec);
  ST.item = { kind: 'tech', key: 't:' + key, label: spec.label };
  scReset(spec); cam.tz = spec.cam.tz; cam.dist = spec.cam.dist; ST.playing = play !== false; $('playBtn').textContent = ST.playing ? '일시정지' : '재생';
  $('note').textContent = '이펙트: ' + spec.events.filter(e => e.fx).map(e => e.fx + '@' + Math.round(e.t * 20) + '틱').join(', ');
  document.querySelectorAll('.row').forEach(r => r.classList.toggle('sel', r.dataset.key === ST.item.key)); $('status').textContent = '';
}
document.querySelectorAll('.tab').forEach(b => b.onclick = () => { ST.tab = b.dataset.tab; buildList(); if (ST.tab === 'play') playEnter(); else playLeave(); });
function resultText() {
  const k = ITEMS.filter(i => SEL[i.key] === 'k').map(i => i.no), d = ITEMS.filter(i => SEL[i.key] === 'd').map(i => i.no);
  return '살림: ' + k.join(',') + ', 없앰: ' + d.join(',');
}
function toast(s) { const t = $('toast'); t.textContent = s; t.style.opacity = 1; setTimeout(() => t.style.opacity = 0, 1800); }
$('copyBtn').onclick = async () => {
  const s = resultText();
  try { await navigator.clipboard.writeText(s); toast('복사됨: ' + s); }
  catch (e) { const ta = document.createElement('textarea'); ta.value = s; document.body.appendChild(ta); ta.select(); try { document.execCommand('copy'); toast('복사됨'); } catch (e2) { prompt('복사하세요', s); } ta.remove(); }
};
$('clearBtn').onclick = () => { if (confirm('살림/없앰 선택을 모두 지울까요?')) { SEL = {}; saveSel(); buildList(); if (ST.item) document.querySelectorAll('.row').forEach(r => r.classList.toggle('sel', r.dataset.key === ST.item.key)); } };
$('playBtn').onclick = () => {
  if (ST.mode === 'play') { playTogglePause(); return; }
  if (inScene()) { if (SC.ended) scSeek(0); ST.playing = SC.ended ? true : !ST.playing; if (SC.t < 1e-6) ST.playing = true; $('playBtn').textContent = ST.playing ? '일시정지' : '재생'; return; }
  if (!ST.fx) return;
  if (ST.ended || (!ST.playing && ST.fx.t >= ST.def.duration)) { newFx(); ST.playing = true; }
  else ST.playing = !ST.playing;
  $('playBtn').textContent = ST.playing ? '일시정지' : '재생';
};
$('stopBtn').onclick = () => { if (ST.mode === 'play') { playReset(); return; } if (inScene()) { scSeek(0); ST.playing = false; $('playBtn').textContent = '재생'; return; } if (!ST.fx) return; newFx(); ST.playing = false; $('playBtn').textContent = '재생'; };
document.querySelectorAll('.spd').forEach(b => b.onclick = () => { ST.speed = parseFloat(b.dataset.s); document.querySelectorAll('.spd').forEach(x => x.classList.toggle('on', x === b)); });
document.querySelectorAll('.cam').forEach(b => b.onclick = () => setCam(b.dataset.c));
$('prog').oninput = () => { if (ST.mode === 'play') return; if (inScene()) { ST.playing = false; $('playBtn').textContent = '재생'; scSeek($('prog').value / 1000 * SC.dur); return; } if (!ST.def) return; ST.playing = false; $('playBtn').textContent = '재생'; const t = $('prog').value / 1000 * ST.def.duration; newFx(); ST.seed--; advance(t); ST.ended = false; };
try { $('loopCk').checked = localStorage.getItem('fxroom3d_loop') === '1'; } catch (e) { }
$('packCk').onchange = () => { PACK = $('packCk').checked; try { localStorage.setItem('fxroom3d_pack', PACK ? '1' : '0'); } catch (e) { } };
try { PACK = localStorage.getItem('fxroom3d_pack') === '1'; $('packCk').checked = PACK; } catch (e) { }
try { $('bindCk').checked = localStorage.getItem('fxroom3d_bind') === '1'; } catch (e) { }
$('bindCk').onchange = () => { try { localStorage.setItem('fxroom3d_bind', $('bindCk').checked ? '1' : '0'); } catch (e) { } };
$('loopCk').onchange = () => { try { localStorage.setItem('fxroom3d_loop', $('loopCk').checked ? '1' : '0'); } catch (e) { } };
window.addEventListener('keydown', e => {
  if (e.target.tagName === 'INPUT') return;
  if (e.key === ' ' && ST.mode !== 'play') { e.preventDefault(); $('playBtn').click(); } // 12-18 플레이 탭의 Space = 제드 중심 카메라(재생·정지와 겹치지 않게)
  if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && ST.tab === 'fx') {
    e.preventDefault(); const i = ST.item ? ITEMS.indexOf(ST.item) : -1; const n = ITEMS[Math.max(0, Math.min(ITEMS.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))];
    selectItem(n, true); const row = document.querySelector('.row[data-key="' + n.key + '"]'); if (row) row.scrollIntoView({ block: 'nearest' });
  }
});

// ---------------------------------------------------------------- 시작
(async function () {
  try { USAGE = await getJSON('data/usage.json'); } catch (e) { ERRS.push('usage ' + e); }
  const q = new URLSearchParams(location.search);
  if (q.get('tab')) ST.tab = q.get('tab');
  if (q.get('motion')) ST.tab = 'motion'; if (q.get('tech')) ST.tab = 'tech';
  buildList(); await zInit(); buildList();
  if (q.get('bind')) $('bindCk').checked = q.get('bind') === '1';
  await zLoadAnim('idle').catch(e => ERRS.push('idle ' + e));
  if (q.get('cam')) setCam(q.get('cam'));
  if (q.get('dist')) cam.dist = parseFloat(q.get('dist'));
  if (q.get('ty')) cam.ty = parseFloat(q.get('ty'));
  if (q.get('motion') || q.get('tech')) {
    if (q.get('motion')) await selectMotion(q.get('motion'), false); else await selectTech(q.get('tech'), false);
    const t = parseFloat(q.get('t') || '0.5'); scSeek(t); ST.frozen = true; ST.playing = false;
    draw();
    const o = document.createElement('div'); o.id = 'testout'; o.style.display = 'none';
    o.textContent = JSON.stringify({ errors: ERRS, t: SC.t, dur: SC.dur, fx: SC.live.map(l => l.ev.fx), zeds: scZeds().map(z => z.anim) }); document.body.appendChild(o); document.title = 'READY';
  } else if (q.get('fx')) {
    const it = ITEMS.find(i => i.key === q.get('fx') || i.file === q.get('fx'));
    if (it) {
      await selectItem(it, false);
      const t = parseFloat(q.get('t') || '0.5');
      ST.seed = 7; newFx(); ST.seed--;
      advance(t);
      if (flyOf(it) && $('followCk').checked) cam.tz = ST.fx.az;
      ST.frozen = true;
      draw();
      const o = document.createElement('div'); o.id = 'testout'; o.style.display = 'none';
      o.textContent = JSON.stringify({ errors: ERRS, particles: ST.fx.liveCount(), t: ST.fx.t, zedH: Z.h });
      document.body.appendChild(o); document.title = 'READY';
    }
  } else if (ST.tab === 'play') {
    await playEnter();
  } else if (ST.tab === 'champ') {
    document.querySelector('.tab[data-tab=champ]').click();
  } else {
    // 첫 화면: 7번(E) 자동 재생
    selectItem(ITEMS.find(i => i.key === '7'), true);
  }
  requestAnimationFrame(frame);
})();
window.__fxroom = { ST, ERRS, ITEMS, Z, SC };
