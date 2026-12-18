// 12-19 플레이 탭 아이템 세트(정복자 / 감전). 기준 = 게임 ZedItems.java 머리 주석(LoL 값). 룸은 체력이 LoL 단위라 값을 그대로 쓴다.
// play.js 는 PLI 훅만 부른다: PLI.reset(plReset 끝) · PLI.pre/absorb/post(plDmg) · PLI.spd(plStepMe 이동 속도) · PLI.tick(plStep). 기본값(양쪽 없음·방어력 0)이면 모든 훅이 바로 돌아가 이전과 같다(난수·PL.seed 도 안 씀).
// 빠진 것: 끝없는 갈망(처치하면 대결이 끝나 의미 없음), 화공 펑크 사슬검 중상(룸에 회복 없음). 독사의 송곳니는 룸의 보호막(월식)에만 걸림.
// 소리는 룸이 위치 없는 재생(SND.play)이라 '맞는 대상 자리'는 재생 순간으로만 맞춘다(이펙트는 대상 위치에 붙임).
(function () {
  'use strict';
  const SET_NAME = { none: '없음', conq: '정복자', elec: '감전' };
  const FX = ['item_6692_tar', 'item_6692_shield', 'item_6692_shield_break', 'item_6692_ready', 'item_3071_blackcleaver_armor_shred_small', 'item_3071_blackcleaver_armor_shred_full',
    'item_3071_blackcleaver_full_stack_hit_effect', 'item_3142_activate', 'item_3142_speedtrail', 'item_6676_execute_tar', 'item_6695_tar', 'item_6699_item_proc', 'item_6699_max_charge_flash'];
  const K = {
    ECL_WIN: 2, ECL_CD: 6, ECL_PCT: 0.08, ECL_SHIELD: 150, ECL_SHIELD_AD: 0.40, ECL_SHIELD_T: 2,
    CARVE_MAX: 5, CARVE_T: 6, CARVE_PCT: 0.06, FERVOR_T: 2, FERVOR_SPD: 1.2,
    SHOJIN_MAX: 4, SHOJIN_T: 6, SHOJIN_GAP: 1, SHOJIN_PCT: 0.03,
    EN_MAX: 100, EN_AA: 6, EN_STEP: 24 * 0.0215, FIRM_PCT: 0.08, LETH_T: 4, LETH_FIRM: 15,
    VENOM_T: 3, VENOM_CUT: 0.5, SERYLDA_HP: 0.5, SERYLDA_T: 1, SERYLDA_SPD: 0.7, COLLECTOR_HP: 0.05,
    ELEC_LETH: 10 + 15 + 10 + 18, ELEC_PEN: 0.35,
    WRAITH_T: 6, WRAITH_CD: 45, WRAITH_SPD: 1.2, HAUNT_IDLE: 3, HAUNT_SPD: 1 + 20 / 345, WRAITH_CHASE_P: 0.25, TRY_GAP: 0.5
  };
  const PLI = window.PLI = { fast: true, opt: { P: 'none', A: 'none', armP: 0, armA: 0 }, K, SET_NAME };
  let rs = 12345; const rnd = () => { rs = (rs + 0x6D2B79F5) | 0; let t = Math.imul(rs ^ (rs >>> 15), 1 | rs); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const el = id => document.getElementById(id);
  const snd = (n, v) => { try { if (window.SND && SND.play) SND.play(n, v === undefined ? 1 : v); } catch (e) { } };
  const mkIt = (set, armor) => ({ set, armor, shield: 0, shieldUntil: -1, venomUntil: -1, srlUntil: -1, lastDealt: 0, lastTaken: -99,
    ecl: null, eclReady: 0, eclAnn: true, carve: { n: 0, until: 0 }, sj: { n: 0, until: -1 }, sjCast: {}, fervorUntil: -1,
    en: 0, moveAcc: 0, lx: null, lz: null, lethUntil: -1, wraithReady: 0, wraithUntil: -1, nextTry: 0 });
  const live = () => (typeof PL !== 'undefined' && PL.zp && !PL.rep);
  function loadFx() { if (typeof loadDef !== 'function') return; for (const f of FX) { try { loadDef(f).catch(() => { }); } catch (e) { } } }

  // ---- 설정 읽기·초기화
  PLI.reset = function () {
    const sel = id => { const e = el(id); return e && SET_NAME[e.value] ? e.value : 'none'; };
    const num = id => { const e = el(id); return e ? Math.max(0, Math.min(1000, +e.value || 0)) : 0; };
    const sp = !!(PL.duel && PL.duel.selfplay); // 자기 대전 학습은 항상 없음
    const o = PLI.opt; o.P = sp ? 'none' : sel('plItemP'); o.A = sp ? 'none' : sel('plItemA'); o.armP = sp ? 0 : num('plArmP'); o.armA = sp ? 0 : num('plArmA');
    PLI.fast = o.P === 'none' && o.A === 'none' && o.armP === 0 && o.armA === 0;
    rs = 12345;
    if (PL.zp) PL.zp.it = PLI.fast ? null : mkIt(o.P, o.armP);
    if (PL.za) PL.za.it = PLI.fast ? null : mkIt(o.A, o.armA);
    if (!PLI.fast && (o.P !== 'none' || o.A !== 'none')) loadFx();
    PLI.hud(true);
  };
  PLI.recOpts = function () { const o = PLI.opt; return PLI.fast ? {} : { items: { P: o.P, A: o.A, armP: o.armP, armA: o.armA } }; };

  // ---- 효과 보조
  const bodyAt = tg => plAtPos(tg.x, 0.9, tg.z, tg.yaw);
  function fxTar(n, tg) { if (typeof plFx === 'function') plFx(n, 'hit', bodyAt(tg), false, null); }
  function fxSelf(n, me) { if (typeof plFx === 'function') plFx(n, 'on', () => (me.dead ? null : { x: me.x, y: 0, z: me.z, yaw: me.yaw }), false, me); }
  const note = (me, text, color) => { if (typeof plFloat === 'function') plFloat(me.x, 3.2, me.z, text, color || '#ffe9a8'); };
  const foeOf = zd => (zd === PL.zp ? PL.za : PL.zp);

  // ---- 피해 훅
  // 쇼진(정복자 스킬 피해 +3%×중첩) → 방어력(LoL: 피해×100/(100+유효 방어력), 유효 = 방어력×(1−%관통)×(1−칠흑) − 물리 관통력, 0 아래 0)
  PLI.pre = function (tg, src, amt, by) {
    if (PLI.fast || PL.rep || by === 'EXEC') return amt;
    const T = tg.zd && tg.zd.it, A = src && src.zd && src.zd.it; if (!T) return amt;
    let out = amt;
    if (A && A.set === 'conq' && by !== 'AA' && by !== 'ITEM' && A.sj.n > 0 && PL.t < A.sj.until) out *= 1 + K.SHOJIN_PCT * A.sj.n;
    if (T.armor > 0) {
      let cut = 0, pct = 0, leth = 0;
      if (A && A.set === 'conq' && PL.t < A.carve.until) cut = K.CARVE_PCT * A.carve.n;
      if (A && A.set === 'elec') { pct = K.ELEC_PEN; leth = K.ELEC_LETH + (PL.t < A.lethUntil ? K.LETH_FIRM : 0); }
      const eff = Math.max(0, T.armor * (1 - pct) * (1 - cut) - leth);
      out *= 100 / (100 + eff);
    }
    return out;
  };
  // 월식 보호막이 먼저 받음(처형은 보호막 무시). 반환 = 체력에서 빠질 양
  PLI.absorb = function (tg, amt, by) {
    if (PLI.fast || PL.rep || by === 'EXEC') return amt;
    const T = tg.zd && tg.zd.it; if (!T || !(T.shield > 0)) return amt;
    const a = Math.min(T.shield, amt); T.shield -= a; return amt - a;
  };
  PLI.post = function (tg, src, amt, by, cid) {
    if (PLI.fast || PL.rep || !(amt > 0)) return;
    const T = tg.zd && tg.zd.it, A = src && src.zd && src.zd.it; if (!T || !A) return;
    A.lastDealt = PL.t; T.lastTaken = PL.t;
    if (by === 'ITEM' || by === 'EXEC' || tg.dead || PL.duel.over) return;
    const key = cid !== undefined ? by + ':' + cid : by + ':' + PL.t.toFixed(4);
    if (A.set === 'conq') landedConq(A, src, tg, T, by, key); else if (A.set === 'elec') landedElec(A, src, tg, T, by);
  };

  // ---- 정복자
  function landedConq(A, me, tg, T, by, key) {
    const t = PL.t, aa = by === 'AA';
    if (!aa) { // 쇼진의 창: 같은 시전은 1초에 한 번만 쌓임
      const l = A.sjCast[key];
      if (l === undefined || t - l >= K.SHOJIN_GAP) { A.sjCast[key] = t; A.sj.n = Math.min(K.SHOJIN_MAX, (t < A.sj.until ? A.sj.n : 0) + 1); }
      A.sj.until = t + K.SHOJIN_T;
      const ks = Object.keys(A.sjCast); if (ks.length > 24) for (const k of ks) if (t - A.sjCast[k] > K.SHOJIN_GAP) delete A.sjCast[k];
    }
    A.fervorUntil = t + K.FERVOR_T; // 칠흑의 양날 도끼 Fervor
    const c = A.carve; if (t >= c.until) c.n = 0; // Carve
    const n0 = c.n; c.n = Math.min(K.CARVE_MAX, c.n + 1); c.until = t + K.CARVE_T;
    if (n0 < K.CARVE_MAX && c.n >= K.CARVE_MAX) { snd('item_cleaver_max', 1); fxTar('item_3071_blackcleaver_full_stack_hit_effect', tg); fxTar('item_3071_blackcleaver_armor_shred_full', tg); }
    else if (c.n < K.CARVE_MAX) fxTar('item_3071_blackcleaver_armor_shred_small', tg);
    if (t >= A.eclReady) { // 월식: 서로 다른 시전 2번이 2초 안에
      const e = A.ecl;
      if (e && e.cast !== key && t - e.t <= K.ECL_WIN) { A.ecl = null; eclipse(A, me, tg, T); }
      else if (!e || e.cast !== key || t - e.t > K.ECL_WIN) A.ecl = { t, cast: key };
    }
  }
  function eclipse(A, me, tg, T) {
    const t = PL.t; A.eclReady = t + K.ECL_CD;
    if (!tg.dead) plDmg(tg, me, tg.maxHp * K.ECL_PCT, false, 'ITEM'); // 최대 체력 8% 추가 물리 피해(방어력 적용)
    A.shield = 0; // 이전 월식 보호막 교체
    let sh = K.ECL_SHIELD + K.ECL_SHIELD_AD * (PL.dm ? PL.dm.bonusAD : 0);
    if (t < A.venomUntil) sh *= 1 - K.VENOM_CUT; // 독사의 송곳니: 독 동안 새 보호막 50% 감소
    A.shield = sh; A.shieldUntil = t + K.ECL_SHIELD_T; A.eclAnn = false;
    snd('item_eclipse_proc', 1); fxTar('item_6692_tar', tg); fxSelf('item_6692_shield', me);
    note(me, '월식 보호막 +' + Math.round(sh), '#9fd0ff');
  }

  // ---- 감전
  function addEnergy(A, me, n) {
    const was = A.en >= K.EN_MAX; A.en = Math.min(K.EN_MAX, A.en + n);
    if (!was && A.en >= K.EN_MAX) { snd('item_voltaic_ready', 1); fxSelf('item_6699_max_charge_flash', me); }
  }
  function landedElec(A, me, tg, T, by) {
    const t = PL.t, aa = by === 'AA';
    if (!(t < T.venomUntil)) { // 독사의 송곳니: 걸리는 순간 보호막 50% 감소
      if (T.shield > 0) T.shield *= 1 - K.VENOM_CUT;
      T.venomUntil = t + K.VENOM_T; fxTar('item_6695_tar', tg);
    }
    if (!aa && tg.hp <= tg.maxHp * K.SERYLDA_HP) T.srlUntil = t + K.SERYLDA_T; // 세릴다의 원한: 스킬 피해 → 1초 30% 둔화
    if (aa) addEnergy(A, me, K.EN_AA);
    if (A.en >= K.EN_MAX) { // 벼락폭풍검 Firmament: 대상 현재 체력 8% 추가 + 4초 물리 관통력 +15
      A.en = 0; A.moveAcc = 0;
      const d = tg.hp * K.FIRM_PCT;
      if (d > 0) plDmg(tg, me, d, false, 'ITEM');
      A.lethUntil = t + K.LETH_T;
      snd('item_voltaic_proc', 1); fxTar('item_6699_item_proc', tg);
    }
    if (!tg.dead && !PL.duel.over && tg.hp < tg.maxHp * K.COLLECTOR_HP) { // 징수의 총: 5% 미만 처형
      snd('item_collector', 1); fxTar('item_6676_execute_tar', tg);
      plDmg(tg, me, tg.hp + (T.shield > 0 ? T.shield : 0) + 1, false, 'EXEC');
    }
  }
  // 요우무의 유령검 Wraith Step
  PLI.wraith = function (zd) {
    if (PLI.fast || PL.rep || !zd || !zd.it || zd.it.set !== 'elec') return false;
    const A = zd.it, me = zd.me, D = PL.duel;
    if (me.dead || D.over || PL.t < (D.startAt || 0) || PL.t < A.wraithUntil) return false;
    const free = zd === PL.zp && typeof plNoCd === 'function' && plNoCd();
    if (!free && PL.t < A.wraithReady) return false;
    A.wraithUntil = PL.t + K.WRAITH_T;
    A.wraithReady = PL.t + K.WRAITH_CD * (zd === PL.zp && typeof plCdr === 'function' ? 1 - plCdr() / 100 : 1);
    fxSelf('item_3142_activate', me); fxSelf('item_3142_speedtrail', me);
    note(me, '유령검 이동속도', '#bfe8ff');
    return true;
  };

  // ---- 이동 속도 배율(Fervor·Wraith Step·Haunt·세릴다 둔화). 효과 두 개는 같은 신속이라 겹치지 않음
  PLI.spd = function (me) {
    if (PLI.fast || PL.rep) return 1;
    const A = me.zd && me.zd.it; if (!A) return 1; const t = PL.t; let m = 1;
    if (A.set === 'conq') { if (t < A.fervorUntil) m *= K.FERVOR_SPD; }
    else if (A.set === 'elec') { if (t < A.wraithUntil) m *= K.WRAITH_SPD; if (t - Math.max(A.lastDealt, A.lastTaken) > K.HAUNT_IDLE) m *= K.HAUNT_SPD; }
    if (t < A.srlUntil) m *= K.SERYLDA_SPD;
    return m;
  };

  // ---- 매 걸음
  PLI.tick = function (dt) {
    if (PLI.fast || PL.rep) return;
    const t = PL.t, D = PL.duel;
    for (const zd of [PL.zp, PL.za]) {
      const A = zd && zd.it; if (!A || zd.me.dead) continue; const me = zd.me;
      if (A.set === 'conq') {
        if (A.shield > 0 && t >= A.shieldUntil) { A.shield = 0; snd('item_eclipse_end', 0.8); fxSelf('item_6692_shield_break', me); }
        if (!A.eclAnn && t >= A.eclReady) { A.eclAnn = true; snd('item_eclipse_ready', 0.7); fxSelf('item_6692_ready', me); }
      } else if (A.set === 'elec') {
        if (A.lx !== null && A.en < K.EN_MAX) { // 이동 0.516블록마다 에너자이즈 +1(W·R 순간이동 포함, 40블록 넘는 점프는 무시)
          const d = Math.hypot(me.x - A.lx, me.z - A.lz);
          if (d < 40) { A.moveAcc += d; const k = Math.floor(A.moveAcc / K.EN_STEP); if (k > 0) { A.moveAcc -= k * K.EN_STEP; addEnergy(A, me, k); } }
        }
        A.lx = me.x; A.lz = me.z;
        if ((zd.ai || (PL.duel.selfplay && zd === PL.zp)) && !D.over && t >= (D.startAt || 0) && t >= A.nextTry && t >= A.wraithReady && t >= A.wraithUntil) { // AI: 0.5초마다 추격(8~24칸) 25% 또는 체력 35% 아래로 맞는 중
          A.nextTry = t + K.TRY_GAP; const f = foeOf(zd);
          if (f) {
            const d = Math.hypot(f.me.x - me.x, f.me.z - me.z);
            if ((d >= 8 && d <= 24 && rnd() < K.WRAITH_CHASE_P) || (me.hp < me.maxHp * 0.35 && t - A.lastTaken < 2)) PLI.wraith(zd);
          }
        }
      }
    }
    PLI.hud(false);
  };

  // ---- 키·화면
  window.addEventListener('keydown', e => {
    if (!PL || !PL.on || !PL.ready || PL.rep || e.repeat || e.code !== 'KeyD' || e.ctrlKey || e.altKey || e.metaKey) return;
    const tg = e.target && e.target.tagName; if (tg === 'INPUT' || tg === 'SELECT' || tg === 'TEXTAREA') return;
    if (PLI.fast || !PL.zp || !PL.zp.it || PL.zp.it.set !== 'elec') return;
    e.preventDefault(); PLI.wraith(PL.zp);
  });
  let hudEl = null, hudK = '';
  PLI.hud = function (force) {
    if (!hudEl) { const ui = el('plUI'); if (!ui) return; hudEl = document.createElement('div'); hudEl.id = 'plItemHud'; hudEl.style.cssText = 'color:#cfd5ea;font-size:12px;text-shadow:0 1px 2px #000;display:none'; ui.insertBefore(hudEl, ui.firstChild); }
    const A = !PLI.fast && PL.zp && PL.zp.it, t = PL.t; let s = '';
    if (A && A.set !== 'none') {
      s = '아이템 ' + SET_NAME[A.set];
      if (A.set === 'elec') s += ' · D 유령검 ' + (t < A.wraithUntil ? '사용 중 ' + (A.wraithUntil - t).toFixed(1) + '초' : t >= A.wraithReady ? '준비' : Math.ceil(A.wraithReady - t) + '초') + ' · 에너자이즈 ' + Math.floor(A.en);
      else s += ' · 칠흑 ' + (t < A.carve.until ? A.carve.n : 0) + ' · 쇼진 ' + (t < A.sj.until ? A.sj.n : 0) + ' · 월식 ' + (t < A.eclReady ? '재사용 ' + Math.ceil(A.eclReady - t) + '초' : '준비') + (A.shield > 0 ? ' · 보호막 ' + Math.ceil(A.shield) : '');
    }
    if (s !== hudK || force) { hudK = s; hudEl.textContent = s; hudEl.style.display = s ? '' : 'none'; }
  };
  function buildUI() {
    if (!PL.opt || el('plItemP')) return;
    const row = document.createElement('div'); row.style.cssText = 'display:flex;gap:6px;align-items:center;flex-wrap:wrap;border-top:1px solid #2c3350;padding-top:4px;margin-top:2px';
    const opts = '<option value="none">없음</option><option value="conq">정복자</option><option value="elec">감전</option>';
    row.title = '게임 제드의 롤 아이템 효과. 정복자: 월식·칠흑의 양날 도끼·쇼진의 창 / 감전: 벼락폭풍검·독사의 송곳니·세릴다의 원한·징수의 총·요우무의 유령검(D 키). 바꾸면 판이 처음부터 다시 시작합니다. 방어력은 LoL 값(피해×100/(100+방어력))';
    row.innerHTML = '<label>내 아이템 <select id="plItemP">' + opts + '</select></label><label>AI 아이템 <select id="plItemA">' + opts + '</select></label>' +
      '<label>내 방어력 <input type="number" id="plArmP" min="0" max="1000" step="10" value="0" style="width:52px"></label><label>AI 방어력 <input type="number" id="plArmA" min="0" max="1000" step="10" value="0" style="width:52px"></label>';
    const at = PL.recMsg || null; PL.opt.insertBefore(row, at && at.parentNode === PL.opt ? at : null);
    for (const e of row.querySelectorAll('input,select')) {
      e.addEventListener('change', () => { if (typeof plRecStop === 'function') plRecStop(); if (typeof plRepStop === 'function') plRepStop(); plReset(); e.blur(); });
      e.addEventListener('keydown', ev => ev.stopPropagation());
    }
  }
  { const o = window.plBuildUI; if (typeof o === 'function') window.plBuildUI = function () { const r = o.apply(this, arguments); try { buildUI(); } catch (e) { (typeof ERRS !== 'undefined' ? ERRS : []).push('items.js ' + e); } return r; }; }
})();
