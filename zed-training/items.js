// 12-19 플레이 탭 아이템 세트(정복자 / 감전). 기준 = 게임 ZedItems.java 머리 주석(LoL 값). 룸은 체력이 LoL 단위라 값을 그대로 쓴다.
// play.js 는 PLI 훅만 부른다: PLI.reset(plReset 끝) · PLI.pre/absorb/post(plDmg) · PLI.spd(plStepMe 이동 속도) · PLI.tick(plStep). 기본값(양쪽 없음·방어력 0)이면 모든 훅이 바로 돌아가 이전과 같다(난수·PL.seed 도 안 씀).
// 빠진 것: 끝없는 갈망(처치하면 대결이 끝나 의미 없음), 화공 펑크 사슬검 중상(룸에 회복 없음). 독사의 송곳니는 룸의 보호막(월식)에만 걸림.
// 소리는 룸이 위치 없는 재생(SND.play)이라 '맞는 대상 자리'는 재생 순간으로만 맞춘다(이펙트는 대상 위치에 붙임).
(function () {
  'use strict';
  const SET_NAME = { none: '없음', conq: '정복자', elec: '감전' }; /* 12-19 이제 룬 이름(룬 자체 효과는 룸에 없음 — 기록·표시용) */
  const ITEMS = [ /* 12-19 아이템별 선택: 코드명·한국어 이름·한 줄 효과. 빠른 버튼 conq/elec 은 예전 세트와 같은 묶음 */
    { id: 'eclipse', n: '월식', d: '서로 다른 시전 2번이 2초 안에 맞으면 최대 체력 8% 추가 피해 + 보호막(재사용 6초)', set: 'conq' },
    { id: 'cleaver', n: '칠흑의 양날 도끼', d: '맞출 때마다 방어구 6% 파쇄(5중첩), 맞으면 2초 이동속도 +20%', set: 'conq' },
    { id: 'shojin', n: '쇼진의 창', d: '스킬 피해 +3%×중첩(최대 4)', set: 'conq' },
    { id: 'chempunk', n: '화공 펑크 사슬검', d: '물리 피해를 준 대상 3초 중상(받는 회복 40% 감소, 정복자 회복에 적용)', set: 'conq' },
    { id: 'hunger', n: '끝없는 갈망', d: '룸에선 효과 없음(처치하면 대결 끝)', set: 'conq' },
    { id: 'voltaic', n: '벼락폭풍검', d: '이동·평타로 충전, 가득 차면 대상 현재 체력 8% 추가 + 물리 관통력', set: 'elec' },
    { id: 'serpent', n: '독사의 송곳니', d: '맞은 대상의 보호막 50% 감소(3초)', set: 'elec' },
    { id: 'serylda', n: '세릴다의 원한', d: '방어구 35% 관통, 체력 50% 이하 대상에 스킬을 맞추면 1초 둔화', set: 'elec' },
    { id: 'collector', n: '징수의 총', d: '체력 5% 미만 대상 처형', set: 'elec' },
    { id: 'youmuu', n: '요우무의 유령검', d: 'T 키: 6초 이동속도 +20%(재사용 45초), 교전이 없으면 이동속도 소폭 증가', set: 'elec' }
  ];
  const MAXIT = 6, LS = 'fxroom_items_v1';
  const SEL = { P: { rune: 'none', items: [] }, A: { rune: 'none', items: [] } };
  try { const j = JSON.parse(localStorage.getItem(LS) || 'null'); if (j) for (const k of ['P', 'A']) if (j[k]) { SEL[k].rune = SET_NAME[j[k].rune] ? j[k].rune : 'none'; SEL[k].items = (j[k].items || []).filter(i => ITEMS.some(x => x.id === i)).slice(0, MAXIT); } } catch (e) { }
  const saveSel = () => { try { localStorage.setItem(LS, JSON.stringify(SEL)); } catch (e) { } };
  const hasOf = list => { const h = {}; for (const x of ITEMS) h[x.id] = list.indexOf(x.id) >= 0; return h; };
  const FX = ['item_6692_tar', 'item_6692_shield', 'item_6692_shield_break', 'item_6692_ready', 'item_3071_blackcleaver_armor_shred_small', 'item_3071_blackcleaver_armor_shred_full',
    'item_3071_blackcleaver_full_stack_hit_effect', 'item_3142_activate', 'item_3142_speedtrail', 'item_3142_trail_max', 'item_6676_execute_tar', 'item_6695_tar', 'item_6699_item_proc', 'item_6699_max_charge_flash',
    'item_3116_slow_hit', 'item_3116_slow_duration', 'perk_conqueror_buff', 'perk_conqueror_activate', 'perk_electrocute_aoe'];
  const K = {
    ECL_WIN: 2, ECL_CD: 6, ECL_PCT: 0.08, ECL_SHIELD: 150, ECL_SHIELD_AD: 0.40, ECL_SHIELD_T: 2,
    GW_T: 3, GW_CUT: 0.40, /* 12-19 화공 펑크 중상(게임 ZedItems GW_TICKS 60·GW_CUT 0.40) */
    CARVE_MAX: 5, CARVE_T: 6, CARVE_PCT: 0.06, FERVOR_T: 2, FERVOR_SPD: 1.2,
    SHOJIN_MAX: 4, SHOJIN_T: 6, SHOJIN_GAP: 1, SHOJIN_PCT: 0.03,
    EN_MAX: 100, EN_AA: 6, EN_STEP: 24 * 0.0215, FIRM_PCT: 0.08, LETH_T: 4, LETH_FIRM: 15,
    VENOM_T: 3, VENOM_CUT: 0.5, SERYLDA_HP: 0.5, SERYLDA_T: 1, SERYLDA_SPD: 0.7, COLLECTOR_HP: 0.05,
    ELEC_LETH: 10 + 15 + 10 + 18, ELEC_PEN: 0.35,
    CQ_MAX: 12, CQ_ADD: 2, CQ_KEEP: 5, CQ_GAP: 4, CQ_HEAL: 0.08, CQ_PER1: 1.08, CQ_PER18: 2.4, EL_WIN: 3, EL_NEED: 3, EL_DELAY: 0.25, EL_CD: 20, EL_D1: 70, EL_D18: 240, EL_BONUS: 0.10, /* 12-19 룬 값: 게임 ZedBoss.java:533(CONQ_MAX 12·KEEP 100틱·CAST_GAP 80틱·ELEC_WINDOW 60틱·ELEC_DELAY 5틱)·:585(+2)·:588(8% 회복)·:596(감전 쿨 cd(400)) · ZedStats.java:41·43 */
    WRAITH_T: 6, WRAITH_CD: 45, WRAITH_SPD: 1.2, HAUNT_IDLE: 3, HAUNT_SPD: 1 + 20 / 345, WRAITH_CHASE_P: 0.25, TRY_GAP: 0.5
  };
  const PLI = window.PLI = { fast: true, opt: { P: 'none', A: 'none', iP: [], iA: [], armP: 0, armA: 0 }, K, SET_NAME, ITEMS, SEL };
  let rs = 12345; const rnd = () => { rs = (rs + 0x6D2B79F5) | 0; let t = Math.imul(rs ^ (rs >>> 15), 1 | rs); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const el = id => document.getElementById(id);
  const snd = (n, v) => { try { if (window.SND && SND.play) SND.play(n, v === undefined ? 1 : v); } catch (e) { } };
  const mkIt = (rune, list, armor) => ({ rune, list, n: list.length, has: hasOf(list), armor, shield: 0, shieldUntil: -1, venomUntil: -1, srlUntil: -1, lastDealt: 0, lastTaken: -99, cq: { n: 0, until: -1, casts: {}, buff: false, actStop: -1 }, elReady: 0, elTr: new Map(), elPend: [],
    ecl: null, eclReady: 0, eclAnn: true, carve: { n: 0, until: 0 }, sj: { n: 0, until: -1 }, sjCast: {}, fervorUntil: -1,
    en: 0, moveAcc: 0, lx: null, lz: null, lethUntil: -1, wraithReady: 0, wraithUntil: -1, nextTry: 0 });
  const cfx = []; /* 12-19 칠흑 방깎 이펙트: 대상마다 1개({tg, c, n}), 중첩이 끝나면 멈춤 */
  const sfx = []; /* 12-19 세릴다 둔화 빙결 지속 이펙트 추적: {tg, T} — 둔화가 끝나면 방출을 멈춤 */
  const live = () => (typeof PL !== 'undefined' && PL.zp && !PL.rep);
  function loadFx() { if (typeof loadDef !== 'function') return; for (const f of FX) { try { loadDef(f).catch(() => { }); } catch (e) { } } }

  // ---- 설정 읽기·초기화
  PLI.reset = function () {
    for (const zd of [PL.zp, PL.za]) if (zd && zd.it && zd.it.tierSave !== undefined) { zd.me.tier = zd.it.tierSave; zd.it.tierSave = undefined; } // 12-19 리뷰: 유령검 질주 고정 중 아이템 바꾸기·재시작이면 원래 단계로
    const num = id => { const e = el(id); return e ? Math.max(0, Math.min(1000, +e.value || 0)) : 0; };
    const sp = !!(PL.duel && PL.duel.selfplay); // 자기 대전 학습은 항상 없음
    const spi = PL.duel && PL.duel.spItems; /* 12-19 자기 대전 세트 대결(selfplay_m.js): D.spItems 가 있으면 그 룬·아이템·방어력을 씀(없으면 아래 기존 동작) */
    const o = PLI.opt;
    if (spi) { o.P = spi.P.rune; o.A = spi.A.rune; o.iP = spi.P.items.slice(); o.iA = spi.A.items.slice(); o.armP = spi.P.arm || 0; o.armA = spi.A.arm || 0; } else { o.P = sp ? 'none' : SEL.P.rune; o.A = sp ? 'none' : SEL.A.rune; o.iP = sp ? [] : SEL.P.items.slice(); o.iA = sp ? [] : SEL.A.items.slice(); o.armP = sp ? 0 : num('plArmP'); o.armA = sp ? 0 : num('plArmA'); }
    PLI.fast = o.P === 'none' && o.A === 'none' && !o.iP.length && !o.iA.length && o.armP === 0 && o.armA === 0;
    rs = 12345;
    if (PL.zp) PL.zp.it = PLI.fast ? null : mkIt(o.P, o.iP, o.armP);
    if (PL.za) PL.za.it = PLI.fast ? null : mkIt(o.A, o.iA, o.armA);
    sfx.length = 0; cfx.length = 0;
    if (!PLI.fast) loadFx();
    PLI.hud(true);
  };
  PLI.recOpts = function () { const o = PLI.opt; return PLI.fast ? {} : { items: { P: o.P, A: o.A, itemsP: o.iP, itemsA: o.iA, armP: o.armP, armA: o.armA } }; };

  // ---- 효과 보조
  const bodyAt = tg => plAtPos(tg.x, 0.9, tg.z, tg.yaw);
  function shredFx(n, tg) { return typeof plFx === 'function' ? plFx(n, 'on', () => (tg.dead ? null : { x: tg.x, y: 0.9, z: tg.z, yaw: tg.yaw || 0 }), false, tg) : null; }
  function fxTar(n, tg) { if (typeof plFx === 'function') plFx(n, 'on', () => (tg.dead ? null : { x: tg.x, y: 0.9, z: tg.z, yaw: tg.yaw || 0 }), false, tg); } // 12-19 대상 따라감
  function fxSelf(n, me) { const y = /^item_6692/.test(n) ? 2.25 : 0; if (typeof plFx === 'function') plFx(n, 'on', () => (me.dead ? null : { x: me.x, y, z: me.z, yaw: me.yaw }), false, me); } // 12-19 월식 효과는 몸 가운데(게임 보스 키 4.5의 절반)
  const note = (me, text, color) => { if (typeof plFloat === 'function') plFloat(me.x, 3.2, me.z, text, color || '#ffe9a8'); };
  function slowFx(tg, T) { /* 12-19 세릴다 둔화 빙결: 처음 걸릴 때 적중 한 번 + 둔화 동안 대상 따라다니는 지속 */
    if (sfx.some(e => e.tg === tg)) return;
    fxTar('item_3116_slow_hit', tg); fxTar('item_3116_slow_duration', tg); sfx.push({ tg, T });
  }
  const foeOf = zd => (zd === PL.zp ? PL.za : PL.zp);

  // ---- 피해 훅
  // 쇼진(정복자 스킬 피해 +3%×중첩) → 방어력(LoL: 피해×100/(100+유효 방어력), 유효 = 방어력×(1−%관통)×(1−칠흑) − 물리 관통력, 0 아래 0)
  PLI.pre = function (tg, src, amt, by) {
    if (PLI.fast || PL.rep || by === 'EXEC') return amt;
    const T = tg.zd && tg.zd.it, A = src && src.zd && src.zd.it; if (!T) return amt;
    let out = amt;
    if (A && A.has.shojin && by !== 'AA' && by !== 'ITEM' && A.sj.n > 0 && PL.t < A.sj.until) out *= 1 + K.SHOJIN_PCT * A.sj.n;
    if (A && A.rune === 'conq' && A.cq.n > 0 && PL.t < A.cq.until) { const co = by === 'Q' || by === 'AA' || by === 'Rpop' ? 1.0 : by === 'E' ? 0.7 : 0; if (co) out += co * A.cq.n * cqPer(); } /* 정복자: 중첩당 추가 공격력(ZedStats 의 bonusAD) x 기술 계수(Q 1.0·E 0.7·평타 1.0·R 터짐 1.0, zedai.js dmgOf) */
    if (T.armor > 0) {
      let cut = 0, pct = 0, leth = 0;
      if (A && A.has.cleaver && T.carve && PL.t < T.carve.until) cut = K.CARVE_PCT * T.carve.n; /* 12-19 방깎 중첩은 대상마다(게임 ZedItems carve 맵과 같게) */
      if (A) { if (A.has.serylda) pct = K.ELEC_PEN; leth = (A.has.voltaic ? 10 : 0) + (A.has.serpent ? 15 : 0) + (A.has.collector ? 10 : 0) + (A.has.youmuu ? 18 : 0) + (A.has.voltaic && PL.t < A.lethUntil ? K.LETH_FIRM : 0); }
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
    runeLanded(A, src, tg, T, by, key, amt); landedConq(A, src, tg, T, by, key); landedElec(A, src, tg, T, by);
  };

  // 12-19 사용자 "3D 플레이에서 월식과 아이템들 작동 안함": 허수아비는 제드가 아니라 plDmg 를 안 거쳐 아이템이 전혀 안 걸렸음 →
  // 허수아비 피격도 같은 아이템 처리(쌓기·월식·벼락·독·이펙트·소리)를 거치게 함. 허수아비 체력은 대결 체력 칸 값으로 늘 가득(줄지 않음).
  PLI.dummy = function (d, src, amt, by, cid) {
    if (PL.rep || !d || d.zed) return;
    if (d.mark && by !== 'R' && by !== 'Rpop') d.stored = (d.stored || 0) + amt; /* 12-19 궁 저장 피해: 허수아비도 표식 동안 받은 피해(방어 전)를 저장 — 전엔 0 이라 터짐이 AD 부분만 */
    if (PLI.fast || !src || !src.zd || !src.zd.it || !(src.zd.it.n || (src.zd.it.rune && src.zd.it.rune !== 'none'))) { d.maxHp = (PL.duel && PL.duel.hp) || 3000; if (d.hp === undefined || PL.t - (d.hitT === undefined ? -99 : d.hitT) > 10) d.hp = d.maxHp; d.hitT = PL.t; d.hp = Math.max(0, d.hp - Math.max(0, amt)); /* 12-19 아이템 없어도 체력 줄어 체력 바에 보임 */ /* 12-19 리뷰: 룬만 골라도 허수아비에 룬 적용, 아무것도 안 골라도(fast) 숫자는 뜸 */ if (typeof plFloat === 'function' && amt > 0) plFloat(d.x, 2.7, d.z, '-' + Math.round(amt), '#ffffff'); return; } /* 12-19 사용자 "들어가는 데미지가 숫자로": 아이템 없을 때도 허수아비 피해 숫자 */
    if (!d.zd) d.zd = { it: mkIt('none', [], 0) };
    d.zd.it.armor = (PLI.opt && PLI.opt.armA) || 0; /* 12-19 허수아비 방어력 = 옵션의 AI 방어력(0 이면 방깎이 효과 없음) */
    // 12-19 사용자 "허수아비들에 템 적용 되는지 잘 살펴보라": 허수아비도 체력이 줄어야 세릴다(50% 이하 둔화)·징수(5% 미만 처형)가 걸림
    //  → 가상 체력(대결 체력 칸 값)이 맞을 때마다 줄고, 4초 동안 안 맞거나 0이 되면 다시 가득.
    d.maxHp = (PL.duel && PL.duel.hp) || 3000;
    if (d.hp === undefined || PL.t - (d.hitT === undefined ? -99 : d.hitT) > 10) d.hp = d.maxHp; /* 12-19 사용자: 0 이 되면 0 으로 남고, 10초 동안 아무 영향 없으면 가득 */
    d.hitT = PL.t;
    const a = PLI.pre(d, src, amt, by); d.hp = Math.max(0, d.hp - a); if (typeof plFloat === 'function' && a > 0) plFloat(d.x, 2.7, d.z, '-' + Math.round(a), '#ffffff'); /* 12-19 피해 숫자(아이템 보정 뒤 값) */
    PLI.post(d, src, a, by, cid);
    if (d.hp <= 0 && !d.zeroShown) { d.zeroShown = true; if (typeof plFloat === 'function') plFloat(d.x, 3.0, d.z, '처치 (10초 안 맞으면 다시 가득)', '#ff9a9a'); } if (d.hp > 0) d.zeroShown = false;
  };
  const itemHit = (tg, me, d) => { if (tg.zed) { if (!tg.dead) plDmg(tg, me, d, false, 'ITEM'); } else { tg.hp = Math.max(0, (tg.hp || 0) - d); if (typeof plFloat === 'function') plFloat(tg.x, 2.6, tg.z, '-' + Math.round(d), '#ff4040'); } };

  // ---- 룬(정복자·감전): 게임 ZedBoss.landed / tickRune 와 같은 규칙. 피해는 itemHit(by 'ITEM' = 붉은 숫자·회피 불가)
  const lvl = () => (PL.dm && PL.dm.level) || 1;
  const lerpL = (a, b) => a + (b - a) * (Math.max(1, Math.min(18, lvl())) - 1) / 17;
  const cqPer = () => lerpL(K.CQ_PER1, K.CQ_PER18);
  function runeLanded(A, me, tg, T, by, key, amt) {
    const t = PL.t;
    if (A.rune === 'conq') {
      const c = A.cq; if (c.n > 0 && t >= c.until) c.n = 0;
      const last = c.casts[key];
      if (last === undefined || t - last >= K.CQ_GAP) { c.casts[key] = t; const n0 = c.n; c.n = Math.min(K.CQ_MAX, c.n + K.CQ_ADD);
        if (c.n > n0) { if (c.n < K.CQ_MAX) snd('rune_conq_stack', 0.6); else snd('rune_conq_full', 0.9); /* 12-20 쌓임 / 풀스택 */ if (n0 < K.CQ_MAX && c.n >= K.CQ_MAX) { fxSelf('perk_conqueror_activate', me); c.actStop = t + 1.6; } note(me, '정복자 ' + c.n + '/' + K.CQ_MAX, '#ffd27a'); } }
      c.until = t + K.CQ_KEEP;
      if (c.n >= K.CQ_MAX && amt > 0 && me.hp > 0) me.hp = Math.min(me.maxHp, me.hp + amt * K.CQ_HEAL * (t < (A.gwUntil || 0) ? 1 - K.GW_CUT : 1)); /* 중상이면 회복 40% 감소 */
      const ks = Object.keys(c.casts); if (ks.length > 24) for (const k of ks) if (t - c.casts[k] >= K.CQ_GAP) delete c.casts[k];
    } else if (A.rune === 'elec' && t >= A.elReady) {
      let r = A.elTr.get(tg); if (!r || t - r.first > K.EL_WIN) { r = { first: t, ids: new Set() }; A.elTr.set(tg, r); }
      r.ids.add(key);
      if (r.ids.size >= K.EL_NEED) { A.elTr.delete(tg); A.elReady = t + K.EL_CD; A.elPend.push({ tg, at: t + K.EL_DELAY }); }
    }
  }
  function runeTick(A, me, t) {
    if (A.rune === 'conq') {
      const c = A.cq; if (c.n > 0 && t >= c.until) { c.n = 0; }
      if (c.n >= K.CQ_MAX && !c.buff) { c.buff = true; fxSelf('perk_conqueror_buff', me); }
      if (c.n < K.CQ_MAX && c.buff) { c.buff = false; snd('rune_conq_end', 1); /* 12-20 사용자: 풀스택에서 풀릴 때만 */ if (typeof plStopFx === 'function') plStopFx('perk_conqueror_buff', me, false); }
      if (c.actStop >= 0 && (t >= c.actStop || c.n < K.CQ_MAX)) { c.actStop = -1; if (typeof plStopFx === 'function') plStopFx('perk_conqueror_activate', me, false); }
    } else if (A.rune === 'elec') {
      for (const [k, r] of A.elTr) if (t - r.first > K.EL_WIN) A.elTr.delete(k);
      for (let i = A.elPend.length - 1; i >= 0; i--) { const e = A.elPend[i]; if (t < e.at) continue; A.elPend.splice(i, 1); const tg = e.tg;
        if (tg.dead || PL.duel.over) continue;
        const d = lerpL(K.EL_D1, K.EL_D18) + K.EL_BONUS * (PL.dm ? PL.dm.bonusAD : 0);
        fxTar('perk_electrocute_aoe', tg); snd('rune_elec', 0.8); itemHit(tg, me, d); note(me, '감전', '#bfe0ff'); }
    }
  }

  // ---- 정복자
  function landedConq(A, me, tg, T, by, key) {
    const H = A.has; if (!(H.eclipse || H.cleaver || H.shojin || H.chempunk)) return;
    const t = PL.t, aa = by === 'AA';
    if (H.shojin && !aa) { // 쇼진의 창: 같은 시전은 1초에 한 번만 쌓임
      const l = A.sjCast[key];
      if (l === undefined || t - l >= K.SHOJIN_GAP) { A.sjCast[key] = t; A.sj.n = Math.min(K.SHOJIN_MAX, (t < A.sj.until ? A.sj.n : 0) + 1); }
      A.sj.until = t + K.SHOJIN_T;
      const ks = Object.keys(A.sjCast); if (ks.length > 24) for (const k of ks) if (t - A.sjCast[k] > K.SHOJIN_GAP) delete A.sjCast[k];
    }
    if (H.chempunk && T) T.gwUntil = t + K.GW_T; /* 12-19 화공 펑크 사슬검 중상 */
    if (H.cleaver) {
    A.fervorUntil = t + K.FERVOR_T; // 칠흑의 양날 도끼 Fervor
    const c = T.carve || (T.carve = { n: 0, until: 0 }); A.carve = c; if (t >= c.until) c.n = 0; // Carve: 대상마다 따로(A.carve = 마지막 대상, 상태 글자용)
    const n0 = c.n; c.n = Math.min(K.CARVE_MAX, c.n + 1); c.until = t + K.CARVE_T;
    { const e = cfx.find(x => x.tg === tg), want = c.n >= K.CARVE_MAX ? 'item_3071_blackcleaver_armor_shred_full' : 'item_3071_blackcleaver_armor_shred_small'; /* 대상당 1개: 같은 단계면 그대로, 최대가 되면 작은 것 → 큰 것으로 교체 */
      if (n0 < K.CARVE_MAX && c.n >= K.CARVE_MAX) { snd('item_cleaver_max', 1); fxTar('item_3071_blackcleaver_full_stack_hit_effect', tg); }
      if (e) { plStopFx(e.n, tg, true); cfx.splice(cfx.indexOf(e), 1); } cfx.push({ tg, c, n: want, L: shredFx(want, tg) }); } /* 맞을 때마다 옛것을 지우고 새로(대상당 항상 1개) */
    }
    if (H.eclipse && t >= A.eclReady) { // 월식: 서로 다른 시전 2번이 2초 안에
      const e = A.ecl;
      if (e && e.cast !== key && t - e.t <= K.ECL_WIN) { A.ecl = null; eclipse(A, me, tg, T); }
      else if (!e || e.cast !== key || t - e.t > K.ECL_WIN) A.ecl = { t, cast: key };
    }
  }
  function eclipse(A, me, tg, T) {
    const t = PL.t; A.eclReady = t + K.ECL_CD;
    if (!tg.dead) itemHit(tg, me, tg.maxHp * K.ECL_PCT); // 최대 체력 8% 추가 물리 피해(방어력 적용)
    A.shield = 0; // 이전 월식 보호막 교체
    let sh = K.ECL_SHIELD + K.ECL_SHIELD_AD * (PL.dm ? PL.dm.bonusAD : 0);
    if (t < A.venomUntil) sh *= 1 - K.VENOM_CUT; // 독사의 송곳니: 독 동안 새 보호막 50% 감소
    A.shield = sh; A.shieldUntil = t + K.ECL_SHIELD_T; A.eclAnn = false;
    snd('item_eclipse_proc', 1); snd('item_eclipse_shield', 1); /* 12-19 게임 파일: 6692_hit + 6692_buffactivate */ fxTar('item_6692_tar', tg); fxSelf('item_6692_shield', me);
    note(me, '월식 보호막 +' + Math.round(sh), '#9fd0ff');
  }

  // ---- 감전
  function addEnergy(A, me, n) {
    const was = A.en >= K.EN_MAX; A.en = Math.min(K.EN_MAX, A.en + n);
    if (!was && A.en >= K.EN_MAX) { snd('item_voltaic_ready', 1); fxSelf('item_6699_max_charge_flash', me); }
  }
  function landedElec(A, me, tg, T, by) {
    const H = A.has; if (!(H.voltaic || H.serpent || H.serylda || H.collector)) return;
    const t = PL.t, aa = by === 'AA';
    if (H.serpent && !(t < T.venomUntil)) { // 독사의 송곳니: 걸리는 순간 보호막 50% 감소
      if (T.shield > 0) T.shield *= 1 - K.VENOM_CUT;
      T.venomUntil = t + K.VENOM_T; fxTar('item_6695_tar', tg);
    }
    if (H.serylda && !aa && tg.hp <= tg.maxHp * K.SERYLDA_HP) { const was = t < T.srlUntil; T.srlUntil = t + K.SERYLDA_T; if (!was) slowFx(tg, T); } // 세릴다의 원한: 스킬 피해 → 1초 30% 둔화
    if (H.voltaic && aa) addEnergy(A, me, K.EN_AA);
    if (H.voltaic && A.en >= K.EN_MAX) { // 벼락폭풍검 Firmament: 대상 현재 체력 8% 추가 + 4초 물리 관통력 +15
      A.en = 0; A.moveAcc = 0;
      const d = tg.hp * K.FIRM_PCT;
      if (d > 0) itemHit(tg, me, d);
      A.lethUntil = t + K.LETH_T;
      snd('item_voltaic_proc', 1); fxTar('item_6699_item_proc', tg);
    }
    if (H.collector && !tg.dead && !PL.duel.over && tg.hp < tg.maxHp * K.COLLECTOR_HP) { // 징수의 총: 5% 미만 처형
      snd('item_collector', 1); fxTar('item_6676_execute_tar', tg);
      if (tg.zed) plDmg(tg, me, tg.hp + (T.shield > 0 ? T.shield : 0) + 1, false, 'EXEC'); else { tg.hp = 0; if (typeof plFloat === 'function') plFloat(tg.x, 3.4, tg.z, '징수 처형', '#ffd27a'); } // 12-19 허수아비도 처형 표시
    }
  }
  // 요우무의 유령검 Wraith Step
  PLI.wraith = function (zd) {
    if (PLI.fast || PL.rep || !zd || !zd.it || !zd.it.has.youmuu) return false;
    const A = zd.it, me = zd.me, D = PL.duel;
    if (me.dead || D.over || PL.t < (D.startAt || 0) || PL.t < A.wraithUntil) return false;
    const free = zd === PL.zp && typeof plNoCd === 'function' && plNoCd();
    if (!free && PL.t < A.wraithReady) return false;
    snd('item_youmuu', 1); /* 12-19 원본 YoumusBlade_OnCast */ A.wraithUntil = PL.t + K.WRAITH_T;
    A.wraithReady = PL.t + K.WRAITH_CD * (zd === PL.zp && typeof plCdr === 'function' ? 1 - plCdr() / 100 : 1);
    fxSelf('item_3142_activate', me); fxSelf('item_3142_speedtrail', me); fxSelf('item_3142_trail_max', me); A.blNext = PL.t + 3.5; /* 12-19 꽃잎 */
    note(me, '유령검 이동속도', '#bfe8ff');
    return true;
  };

  // ---- 이동 속도 배율(Fervor·Wraith Step·Haunt·세릴다 둔화). 효과 두 개는 같은 신속이라 겹치지 않음
  PLI.spd = function (me) {
    if (PLI.fast || PL.rep) return 1;
    const A = me.zd && me.zd.it; if (!A) return 1; const t = PL.t; let m = 1;
    if (A.has.cleaver && t < A.fervorUntil) m *= K.FERVOR_SPD;
    if (A.has.youmuu) { if (t < A.wraithUntil) m *= K.WRAITH_SPD; if (t - Math.max(A.lastDealt, A.lastTaken) > K.HAUNT_IDLE) m *= K.HAUNT_SPD; }
    if (t < A.srlUntil) m *= K.SERYLDA_SPD;
    return m;
  };

  // ---- 매 걸음
  PLI.tick = function (dt) {
    if (PLI.fast || PL.rep) return;
    const t = PL.t, D = PL.duel;
    for (let i = cfx.length - 1; i >= 0; i--) { const e = cfx[i]; if (t >= e.c.until || e.tg.dead) { cfx.splice(i, 1); if (typeof plStopFx === 'function') plStopFx(e.n, e.tg, false); } else if (e.L && PL.fxs.indexOf(e.L) < 0) e.L = shredFx(e.n, e.tg); } /* 이펙트 길이(4초)가 중첩(6초)보다 짧아 끝나면 다시 붙임 */ /* 칠흑 중첩이 끝나면 방깎 이펙트도 멈춤 */
    for (let i = sfx.length - 1; i >= 0; i--) { const e = sfx[i]; if (t >= e.T.srlUntil || e.tg.dead) { sfx.splice(i, 1); if (typeof plStopFx === 'function') plStopFx('item_3116_slow_duration', e.tg, false); } } /* 12-19 세릴다 둔화가 끝나면 지속 이펙트 방출 멈춤 */
    for (const zd of [PL.zp, PL.za]) {
      const A = zd && zd.it; if (!A || zd.me.dead) continue; const me = zd.me;
      if (A.rune !== 'none') runeTick(A, me, t);
      { const wr = A.has.youmuu && t < A.wraithUntil; if (zd.ai && zd.ai._b) zd.ai._b.wraith = wr; // 12-19 사용자 "요오무가 켜지면 무조건 질주 자세": AI 는 zedai capMod, 플레이어는 단계 고정 후 복원
        if (!zd.ai) { if (wr) { if (A.tierSave === undefined) A.tierSave = me.tier; me.tier = 3; } else if (A.tierSave !== undefined) { me.tier = A.tierSave; A.tierSave = undefined; } } }
      if (A.has.youmuu && t < A.wraithUntil && t >= (A.blNext || 0)) { A.blNext = t + 3.5; fxSelf('item_3142_trail_max', me); } // 12-19 꽃잎 이펙트는 3.6초 길이 → 유령검 동안 다시 켬
      {
        if (A.has.eclipse && A.shield > 0 && t >= A.shieldUntil) { A.shield = 0; fxSelf('item_6692_shield_break', me); }
        if (A.has.eclipse && !A.eclAnn && t >= A.eclReady) { A.eclAnn = true; fxSelf('item_6692_ready', me); }
      }
      if (A.has.voltaic) {
        if (A.lx !== null && A.en < K.EN_MAX) { // 이동 0.516블록마다 에너자이즈 +1(W·R 순간이동 포함, 40블록 넘는 점프는 무시)
          const d = Math.hypot(me.x - A.lx, me.z - A.lz);
          if (d < 40) { A.moveAcc += d; const k = Math.floor(A.moveAcc / K.EN_STEP); if (k > 0) { A.moveAcc -= k * K.EN_STEP; addEnergy(A, me, k); } }
        }
        A.lx = me.x; A.lz = me.z;
      }
      if (A.has.youmuu) {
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
    if (!PL || !PL.on || !PL.ready || PL.rep || e.repeat || e.code !== 'KeyT' || e.ctrlKey || e.altKey || e.metaKey) return;
    const tg = e.target && e.target.tagName; if (tg === 'INPUT' || tg === 'SELECT' || tg === 'TEXTAREA') return;
    if (PLI.fast || !PL.zp || !PL.zp.it || !PL.zp.it.has.youmuu) return;
    e.preventDefault(); PLI.wraith(PL.zp);
  });
  /* 12-20 사용자 "아이템 준비 상태는 롤처럼 아이콘으로 / 사용 아이템은 쿨타임 숫자, 패시브·룬은 게이지만, 스택형은 오른쪽 아래 숫자": 글자 줄 대신 아이콘 줄.
   *  cd = 사용 아이템(어두운 덮개 + 남은 초), gauge = 테두리 게이지(0~1, 차면 준비), num = 오른쪽 아래 중첩 수 */
  let hudEl = null, hudSig = '', hudT = {};
  const HUD = {
    conq: (A, t) => { const n = t < A.cq.until ? A.cq.n : 0; return { g: n / K.CQ_MAX, full: n >= K.CQ_MAX, dim: n === 0 }; },
    elec: (A, t) => { const r = Math.max(0, A.elReady - t) / K.EL_CD; return { g: 1 - r, full: r <= 0, dim: r > 0 }; },
    eclipse: (A, t) => { const r = Math.max(0, A.eclReady - t) / K.ECL_CD; return { g: 1 - r, full: r <= 0, dim: r > 0 }; },
    voltaic: A => ({ g: A.en / K.EN_MAX, full: A.en >= K.EN_MAX, dim: false }),
    youmuu: (A, t) => { const r = Math.max(0, A.wraithReady - t), tot = K.WRAITH_CD * (typeof plCdr === 'function' ? 1 - plCdr() / 100 : 1); return { act: t < A.wraithUntil, cd: r, cdf: tot > 0 ? Math.min(1, r / tot) : 0 }; },
    cleaver: (A, t) => ({ num: t < A.carve.until ? A.carve.n : 0, max: K.CARVE_MAX }),
    shojin: (A, t) => ({ num: t < A.sj.until ? A.sj.n : 0, max: K.SHOJIN_MAX })
  };
  PLI.hud = function (force) {
    if (!hudEl) {
      const ui = el('plUI'); if (!ui) return; hudEl = document.createElement('div'); hudEl.id = 'plItemHud'; ui.insertBefore(hudEl, ui.firstChild);
      const st = document.createElement('style'); st.textContent = '#plItemHud{display:flex;gap:6px;align-items:center}#plItemHud .hi{position:relative;width:52px;height:52px;border-radius:6px;padding:3px;box-sizing:border-box;background:#2c3350}#plItemHud .hi.rune,#plItemHud .hi.rune img,#plItemHud .hi.rune .cv{border-radius:50%}#plItemHud .hi.rune{margin-right:6px}' +
        '#plItemHud img{display:block;width:46px;height:46px;border-radius:4px;background:#10131f}#plItemHud .hi.dim img{filter:grayscale(.7) brightness(.6)}#plItemHud .hi.full{box-shadow:0 0 8px #ffd27a}#plItemHud .hi.act{background:#7fe0ff;box-shadow:0 0 10px #7fe0ff}' +
        '#plItemHud .cv{position:absolute;inset:3px;border-radius:4px}#plItemHud .tx{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font-size:21px;font-weight:700;color:#fff;text-shadow:0 0 3px #000,0 1px 3px #000}' +
        '#plItemHud .nm{position:absolute;right:1px;bottom:0;min-width:15px;padding:0 2px;border-radius:3px;background:rgba(0,0,0,.8);color:#fff;font-size:15px;line-height:18px;font-weight:700;text-align:center}#plItemHud .nm.mx{color:#ffd27a}#plItemHud .ky{position:absolute;left:50%;top:-19px;transform:translateX(-50%);min-width:24px;box-sizing:border-box;padding:0 5px;border-radius:5px;border:1px solid #7f8bb8;background:#151a2c;color:#fff;font-size:17px;line-height:21px;font-weight:700;text-align:center}';
      document.head.appendChild(st);
    }
    const A = !PLI.fast && PL.zp && PL.zp.it, t = PL.t, list = A ? (A.rune !== 'none' ? [A.rune] : []).concat(A.list) : [], sig = list.join();
    if (sig !== hudSig || force) {
      hudSig = sig; hudT = {}; hudEl.textContent = ''; hudEl.style.display = list.length ? '' : 'none';
      for (const id of list) {
        const rune = id === 'conq' || id === 'elec', d = document.createElement('div'); d.className = 'hi' + (rune ? ' rune' : '');
        const im = document.createElement('img'); im.src = 'data/item_icons/' + (rune ? 'rune_' : '') + id + '.png'; im.alt = rune ? SET_NAME[id] : ITEMS.find(x => x.id === id).n; d.appendChild(im);
        const o = hudT[id] = { d, k: '' }, add = c => { const e = document.createElement('div'); e.className = c; d.appendChild(e); return e; };
        if (id === 'youmuu') { o.cv = add('cv'); o.tx = add('tx'); add('ky').textContent = 'T'; } else if (id === 'cleaver' || id === 'shojin') o.nm = add('nm');
        hudEl.appendChild(d);
      }
    }
    for (const id of list) { // 값이 바뀔 때만 DOM 쓰기
      const f = HUD[id], o = hudT[id]; if (!f) continue; const v = f(A, t), k = v.num !== undefined ? 'n' + v.num : v.cd !== undefined ? (v.act ? 'a' : 'c') + Math.ceil(v.cd) + '|' + Math.round(v.cdf * 120) : 'g' + Math.round(v.g * 120) + (v.full ? 'f' : '') + (v.dim ? 'd' : '');
      if (k === o.k) continue; o.k = k;
      if (o.nm) { o.nm.textContent = v.num; o.nm.style.display = v.num ? '' : 'none'; o.nm.classList.toggle('mx', v.num >= v.max); }
      else if (o.tx) { o.d.classList.toggle('act', !!v.act); o.tx.textContent = v.cd > 0 ? Math.ceil(v.cd) : ''; o.cv.style.background = v.cdf > 0 ? 'conic-gradient(transparent ' + ((1 - v.cdf) * 360).toFixed(0) + 'deg,rgba(0,0,0,.72) 0)' : 'none'; }
      else { o.d.classList.toggle('full', v.full); o.d.classList.toggle('dim', v.dim); o.d.style.background = 'conic-gradient(#ffd27a ' + (v.g * 360).toFixed(0) + 'deg,#2c3350 0)'; }
    }
  };
  function buildUI() {
    if (!PL.opt || el('plItemUI')) return;
    const wrap = document.createElement('div'); wrap.id = 'plItemUI'; wrap.style.cssText = 'display:flex;flex-direction:column;gap:4px;border-top:1px solid #2c3350;padding-top:4px;margin-top:2px';
    wrap.title = '게임 제드의 롤 아이템 효과. 아이콘을 눌러 최대 ' + MAXIT + '개까지 고릅니다(마우스를 올리면 설명). 룬은 게임과 같은 규칙으로 작동합니다(정복자: 중첩당 추가 공격력, 감전: 3번 시전을 3초 안에 맞히면 번개). 바꾸면 판이 처음부터 다시 시작합니다. 방어력은 LoL 값(피해×100/(100+방어력))';
    const style = document.createElement('style');
    style.textContent = '#plOpt .ig{display:grid;grid-template-columns:repeat(5,38px);gap:4px}#plOpt .qs{display:grid;grid-template-columns:1fr 1fr auto;gap:4px}#plOpt .ic{width:34px;height:34px;border:2px solid transparent;border-radius:5px;opacity:.38;cursor:pointer;display:block;background:#10131f}#plOpt .ic.on{opacity:1;border-color:#ffd27a;box-shadow:0 0 6px #ffd27a88}#plOpt .qb{font-size:11px;padding:3px 4px}';
    wrap.appendChild(style);
    const msg = document.createElement('span'); msg.style.cssText = 'color:#ff9a9a;font-size:11px'; let mt = 0;
    const say = t => { msg.textContent = t; clearTimeout(mt); mt = setTimeout(() => { msg.textContent = ''; }, 2500); };
    const changed = () => { saveSel(); if (typeof plRecStop === 'function') plRecStop(); if (typeof plRepStop === 'function') plRepStop(); plReset(); };
    const refresh = [];
    for (const k of ['P', 'A']) {
      const line = document.createElement('div'); line.id = 'plIt' + k; line.style.cssText = 'display:flex;flex-direction:column;gap:5px'; line.title = wrap.title;
      const sets = document.createElement('div'), lab = document.createElement('span'), grid = document.createElement('div'); sets.className = 'qs'; grid.className = 'ig'; /* 12-20 세트 버튼 → 룬 → 아이템 순서. play.js plOptLayout 이 제드별 칸으로 옮김 */
      line.appendChild(sets);
      const rl = document.createElement('label'); rl.className = 'pf'; rl.innerHTML = '<span>룬</span>'; const rs_ = document.createElement('select'); rs_.id = k === 'P' ? 'plRuneP' : 'plRuneA';
      rs_.innerHTML = '<option value="none">없음</option><option value="conq">정복자</option><option value="elec">감전</option>'; rl.appendChild(rs_); line.append(rl, lab, grid);
      const icons = {};
      for (const x of ITEMS) {
        const im = document.createElement('img'); im.className = 'ic'; im.src = 'data/item_icons/' + x.id + '.png'; im.alt = x.n; im.title = x.n + ' — ' + x.d; im.draggable = false;
        im.addEventListener('click', () => {
          const a = SEL[k].items, i = a.indexOf(x.id);
          if (i >= 0) a.splice(i, 1); else { if (a.length >= MAXIT) { say('아이템은 최대 ' + MAXIT + '개까지 고를 수 있습니다'); return; } a.push(x.id); }
          refresh.forEach(f => f()); changed();
        });
        icons[x.id] = im; grid.appendChild(im);
      }
      const qb = (t, fn) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'qb'; b.textContent = t; b.addEventListener('click', () => { fn(); refresh.forEach(f => f()); changed(); b.blur(); }); sets.appendChild(b); };
      qb('정복자 세트', () => { SEL[k].rune = 'conq'; SEL[k].items = ITEMS.filter(x => x.set === 'conq').map(x => x.id); });
      qb('감전 세트', () => { SEL[k].rune = 'elec'; SEL[k].items = ITEMS.filter(x => x.set === 'elec').map(x => x.id); });
      qb('비우기', () => { SEL[k].rune = 'none'; SEL[k].items = []; });
      rs_.addEventListener('change', () => { SEL[k].rune = rs_.value; changed(); rs_.blur(); });
      rs_.addEventListener('keydown', ev => ev.stopPropagation());
      refresh.push(() => { lab.textContent = '아이템 (' + SEL[k].items.length + '/' + MAXIT + ')'; rs_.value = SEL[k].rune; for (const x of ITEMS) icons[x.id].classList.toggle('on', SEL[k].items.indexOf(x.id) >= 0); });
      wrap.appendChild(line);
    }
    refresh.forEach(f => f());
    const row = document.createElement('div'); row.style.cssText = 'display:flex;gap:6px;align-items:center;flex-wrap:wrap';
    row.innerHTML = '<label class="pf"><span>방어력</span><input type="number" id="plArmP" min="0" max="1000" step="10" value="0"></label><label class="pf"><span>방어력</span><input type="number" id="plArmA" min="0" max="1000" step="10" value="0"></label>';
    row.appendChild(msg); wrap.appendChild(row);
    const at = PL.recMsg || null; PL.opt.insertBefore(wrap, at && at.parentNode === PL.opt ? at : null);
    for (const e of row.querySelectorAll('input')) {
      e.addEventListener('change', () => { if (typeof plRecStop === 'function') plRecStop(); if (typeof plRepStop === 'function') plRepStop(); plReset(); e.blur(); });
      e.addEventListener('keydown', ev => ev.stopPropagation());
    }
  }
  { const o = window.plBuildUI; if (typeof o === 'function') window.plBuildUI = function () { const r = o.apply(this, arguments); try { buildUI(); } catch (e) { (typeof ERRS !== 'undefined' ? ERRS : []).push('items.js ' + e); } return r; }; }
})();
