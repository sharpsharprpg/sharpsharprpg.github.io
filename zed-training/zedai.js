'use strict';
// 12-18 게임 모드 보스 제드 AI 의 JS 이식(3D 룸 플레이 탭 "AI 제드와 대결" 1단계). 순수 판단 모듈: 틱(1/20초)마다 ai.tick(world) → 명령 배열.
// 동작·이펙트는 직접 그리지 않는다(플레이 탭의 기술 실행 함수가 명령을 받아 실행 — 2단계에서 연결).
// 좌표: x 동, z 남, yaw = 마인크래프트(0 = +z, FACE(dx,dz) = atan2(-dx, dz)). 평지·열린 공간 가정(opts.arena 로 경기장 가장자리만 줄 수 있음).
// 원본 = G/mod/src/main/java/sharpsharp/galaxyslayer/ (G = SharpSharp RPG claude/custom_mods/galaxyslayer). 이식 기준 시각 12-18 07:5x:
//   entity/ZedAi.java(md5 c164414b) · entity/ZedBoss.java(a5cc7a75) · entity/ZedPatterns.java(4689bc93) · combo/Combos.java(cb675580) · combo/Acts.java(107a0e6e)
//   combo/ComboRunner.java(2b77f7e7) · combo/Combo.java(355913e9) · util/Timing.java + data/timing.json(f92a4dfc, E 판정 0·끊기 6 반영) · ZedStats.java · ZedConfig.java · PatternConfig.java
// 함수마다 "원본파일:줄" 주석. 줄 번호는 이식 시점 파일 기준(다른 작업자가 R2·homeguard 를 넣는 중이라 이동할 수 있음).
// 의도적으로 안 옮긴 것: R2(r_r2 콤보·r2Cond — 게임에 지금 막 들어가는 중, 사용자 지시로 나중에 같이), 귀환(recall)·소환 연출·룬·표식 폭발 피해·피해 계산(AI 판단과 무관).
(function (root) {
  const D2R = Math.PI / 180, R2D = 180 / Math.PI;
  const hyp = Math.hypot;
  const RK = (typeof PL_RK !== 'undefined') ? PL_RK : 0.7; /* 12-19 스킬 거리 배율: play.js PL_RK 와 같은 값(zedai.js 가 먼저 읽히면 0.55 로 같은 수). 게임 ZedStats.RANGE_K */
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const jround = x => Math.floor(x + 0.5);                       // Java Math.round
  const yawTo = (ax, az, bx, bz) => Math.atan2(-(bx - ax), bz - az) * R2D; // util/Combat.java:yawTo
  const V = (x, z) => ({ x, z });
  const vlen = v => hyp(v.x, v.z);
  const vadd = (a, b) => V(a.x + b.x, a.z + b.z), vsub = (a, b) => V(a.x - b.x, a.z - b.z), vmul = (a, k) => V(a.x * k, a.z * k);
  const vdot = (a, b) => a.x * b.x + a.z * b.z;
  const vnorm = a => { const l = vlen(a); return l < 1e-9 ? V(0, 0) : V(a.x / l, a.z / l); };
  const vrot = (d, a) => V(d.x * Math.cos(a) - d.z * Math.sin(a), d.x * Math.sin(a) + d.z * Math.cos(a)); // ZedAi.java 의 회전 식(그대로)

  // ------------------------------------------------------------------ 난수(시드 고정) — java.util.Random 대신 mulberry32
  function makeRng(seed) {
    let s = (seed >>> 0) || 1;
    const next = () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    return { next, int: n => Math.floor(next() * n), bool: () => next() < 0.5 };
  }

  // ------------------------------------------------------------------ 동작 번호·시간표 (util/Anim.java:5-15, util/Timing.java, data/timing.json)
  const A = { NONE: 0, COMBO: 1, SHURIKEN: 2, SHADOW: 3, SWAP: 4, SLASH: 5, MARK_VANISH: 6, MARK_STRIKE: 7, SHADOW_FAST: 9, SLASH_FAST: 10, SHURIKEN_FAST: 11, MARK_DASH: 12,
    ATTACK1: 13, ATTACK2: 14, ATTACK3: 15, STRIKE3: 19, STRIKE4: 20, PASSIVE1: 21, PASSIVE2: 22, PASSIVE3: 23, SHADOW_MOVE: 29, SHURIKEN_90: 30, SHURIKEN_180: 31, SHURIKEN_M90: 32, SHURIKEN_M180: 33 };
  const NAME = ['', 'combo', 'shuriken', 'shadow_cast', 'swap', 'slash', 'mark_vanish', 'mark_strike', 'spawn', 'shadow_cast_fast', 'slash_fast', 'shuriken_fast', 'mark_dash', 'attack1', 'attack2', 'attack3', 'death', 'recall', 'recall_winddown',
    'strike3', 'strike4', 'passive1', 'passive2', 'passive3', 'laugh', 'taunt', 'taunt_shen', 'joke_windup', 'dance_leadin', 'shadow_cast_move', 'shuriken_90', 'shuriken_180', 'shuriken_m90', 'shuriken_m180'];
  const LEN = [0, 44, 28, 20, 10, 26, 12, 22, 60, 10, 18, 18, 12, 14, 14, 18, 82, 179, 57, 41, 40, 36, 29, 29, 113, 66, 66, 320, 110, 17, 17, 17, 17, 17]; // Anim.LEN 기본
  const JUDGE = NAME.map(() => []), LOCK = NAME.map(() => 0), CANCEL = LEN.slice();
  // Timing.java:27-34 기본 → timing.json 덮어쓰기(Timing.java:40-65). json 값은 data/timing.json 과 같은 내용(시험 페이지가 대조).
  JUDGE[A.SHADOW_FAST] = [4]; JUDGE[A.SHADOW] = [8]; JUDGE[A.SLASH_FAST] = [8]; JUDGE[A.SLASH] = [12];
  JUDGE[A.SHURIKEN_FAST] = [10]; LOCK[A.SHURIKEN_FAST] = 6; JUDGE[A.SHURIKEN] = [14]; LOCK[A.SHURIKEN] = 10;
  JUDGE[A.MARK_VANISH] = [19]; JUDGE[A.MARK_STRIKE] = [10]; JUDGE[A.COMBO] = [10, 20, 32];
  const TJ = { combo: { len: 56, judge: [6, 17, 25], cancel: 11 }, shuriken: { len: 17, judge: [5], cancel: 9, lock: 2 }, shuriken_fast: { len: 17, judge: [5], cancel: 9, lock: 2 },
    shadow_cast: { len: 17, judge: [4], cancel: 5 }, shadow_cast_fast: { len: 17, judge: [4], cancel: 5 }, slash: { len: 10, judge: [0], cancel: 6 }, slash_fast: { len: 10, judge: [0], cancel: 6 },
    mark_vanish: { len: 14 }, mark_dash: { len: 18 }, mark_strike: { len: 22, judge: [10] }, attack1: { len: 43, judge: [6], cancel: 11 }, attack2: { len: 44, judge: [6], cancel: 9 },
    attack3: { len: 36, judge: [5], cancel: 7 }, strike3: { len: 41, judge: [6], cancel: 7 }, strike4: { len: 40, judge: [5], cancel: 7 }, passive1: { len: 36, judge: [5], cancel: 7 },
    passive2: { len: 29, judge: [6], cancel: 7 }, passive3: { len: 29, judge: [6], cancel: 7 }, shadow_cast_move: { len: 17, judge: [4], cancel: 5 },
    shuriken_90: { len: 17, judge: [5], cancel: 9, lock: 2 }, shuriken_180: { len: 17, judge: [5], cancel: 9, lock: 2 }, shuriken_m90: { len: 17, judge: [5], cancel: 9, lock: 2 }, shuriken_m180: { len: 17, judge: [5], cancel: 9, lock: 2 } };
  function applyTiming(actions) {
    for (const k of Object.keys(actions)) {
      const id = NAME.indexOf(k); if (id <= 0) continue; const a = actions[k];
      if (a.len !== undefined) { LEN[id] = a.len; CANCEL[id] = a.len; }
      if (a.judge) JUDGE[id] = a.judge.slice();
      if (a.lock !== undefined) LOCK[id] = a.lock;
      if (a.cancel !== undefined) CANCEL[id] = a.cancel;
    }
  }
  applyTiming(TJ);
  const Tm = { // Timing.java:69-74
    judge: (a, i) => { const j = JUDGE[a]; return j.length === 0 ? 0 : j[Math.min(i, j.length - 1)]; },
    lock: a => LOCK[a], cancel: a => CANCEL[a], len: a => LEN[a],
    // Timing.java:77-87 연계 단계의 기준 판정 틱
    judgeOf(s) {
      switch (s.kind) { case 'W': return Tm.judge(s.fast ? A.SHADOW_FAST : A.SHADOW, 0); case 'E': return Tm.judge(s.fast ? A.SLASH_FAST : A.SLASH, 0);
        case 'Q': return Tm.judge(s.fast ? A.SHURIKEN_FAST : A.SHURIKEN, 0); case 'R': return Tm.judge(A.MARK_VANISH, 0); case 'SWAP': return 0; /* 12-19 Java Timing.judgeOf 와 같게: 교환은 선딜 0(arg=moveDelay 는 무시) */
        case 'COMBO': return Tm.judge(A.COMBO, 0); default: return 0; }
    },
    // Timing.java:90-100 끊을 수 있는 틱
    cancelOf(s) {
      switch (s.kind) { case 'W': return Tm.cancel(s.fast ? A.SHADOW_FAST : A.SHADOW); case 'E': return Tm.cancel(s.fast ? A.SLASH_FAST : A.SLASH);
        case 'Q': return Tm.cancel(s.fast ? A.SHURIKEN_FAST : A.SHURIKEN); case 'R': return Tm.cancel(A.MARK_STRIKE); case 'SWAP': return Tm.cancel(A.SWAP);
        case 'COMBO': return Tm.cancel(A.COMBO); default: return 0; }
    },
  };

  // ------------------------------------------------------------------ 연계 정의 (combo/Combo.java, combo/Combos.java)
  class Combo { // Combo.java:9-64
    constructor(name, end, gap) { this.name = name; this.steps = []; this.end = end; this.gap = gap; this.ultimate = false; this.tail = null; this.tailAlways = false; this._cancel = false; }
    _s(at, kind, fast, mode, arg) { this.steps.push({ at, kind, fast, mode, arg }); return this; }
    w(at, m) { return this._s(at, 'W', true, m, 0); } wSlow(at, m) { return this._s(at, 'W', false, m, 0); }
    e(at) { return this._s(at, 'E', true, 'NEAREST', 0); } eSlow(at) { return this._s(at, 'E', false, 'NEAREST', 0); }
    q(at, predict) { return this._s(at, 'Q', true, 'NEAREST', predict ? 1 : 0); } qSlow(at) { return this._s(at, 'Q', false, 'NEAREST', 0); }
    r(at, rangeLimit) { return this._s(at, 'R', true, 'NEAREST', rangeLimit); }
    swap(at, moveDelay, who) { return this._s(at, 'SWAP', true, who, moveDelay); }
    combo(at, approach) { return this._s(at, 'COMBO', true, 'NEAREST', approach); }
    comboHits(at, hits) { return this._s(at, 'COMBO', true, 'NEAREST', -hits); }
    comboApproach(at) { return this._s(at, 'COMBO', true, 'NEAREST', 100); }
    kite(at) { return this._s(at, 'KITE', true, 'NEAREST', 0); }
    afterCancel() { this._cancel = true; return this; }
    _next(gap) { const p = this.steps[this.steps.length - 1]; const base = this._cancel ? Tm.cancelOf(p) : (p.kind === 'E' ? 0 : Tm.judgeOf(p)); /* 12-19 E 는 판정을 안 기다리고 같은 틱에 다음 단계(Combo.java nextAt) */ this._cancel = false; return p.at + base + gap; }
    wA(g, m) { return this.w(this._next(g), m); } eA(g) { return this.e(this._next(g)); } qA(g, p) { return this.q(this._next(g), p); } rA(g, l) { return this.r(this._next(g), l); }
    swapA(g, d, who) { return this.swap(this._next(g), d, who); } comboA(g, a) { return this.combo(this._next(g), a); } kiteA(g) { return this.kite(this._next(g)); }
    ult() { this.ultimate = true; return this; } tl(t, always) { this.tail = t; this.tailAlways = always; return this; }
  }
  const COMBOS = {};
  (function () { // Combos.java:14-52 (r_r2 는 의도적으로 뺌)
    const add = c => { COMBOS[c.name] = c; };
    add(new Combo('we_q', 0, 40).w(0, 'BESIDE').afterCancel().eA(0).kiteA(10).tl('weqw_tail', false));
    add(new Combo('weq_fast', 30, 45).w(0, 'BESIDE').afterCancel().eA(0).qA(2, false).tl('weqw_tail', false));
    add(new Combo('wwqe', 91, 40).w(0, 'BESIDE').swapA(4, 3, 'W_SHADOW').qA(7, false).eA(2).comboA(6, 0));
    add(new Combo('weqw', 30, 45).w(0, 'BESIDE').afterCancel().eA(0).qA(2, false).tl('weqw_tail', true));
    add(new Combo('weqw_tail', 66, 45).swap(2, 5, 'NEAREST').comboA(3, 0));
    add(new Combo('aa_w_trade', 4, 0).comboApproach(0).tl('aa_w_trade_b', true));
    add(new Combo('aa_w_trade_b', 80, 45).w(0, 'AWAY').afterCancel().comboA(0, -1).qA(5, false).swapA(5, 3, 'W_SHADOW').eA(2));
    add(new Combo('r_weq', 58, 50).ult().r(0, 0).wA(5, 'BESIDE').afterCancel().eA(0).qA(3, false));
    add(new Combo('r_qe_ww_e', 84, 50).ult().r(0, 0).qA(5, false).eA(2).wA(6, 'AT').swapA(4, 5, 'W_SHADOW').eA(1));
    add(new Combo('wwreq', 66, 50).ult().w(0, 'TOWARD').swapA(4, 3, 'W_SHADOW').rA(1, 16).eA(5).qA(3, false));
    add(new Combo('wrqwere_aa', 134, 70).ult().w(0, 'FAN').rA(4, 0).qA(5, false).swapA(4, 5, 'W_SHADOW').eA(1).swapA(4, 5, 'R_SHADOW').eA(1).comboA(8, 8));
    add(new Combo('combo', 56, 30).combo(0, 0));
    add(new Combo('shuriken', 28, 20).qSlow(0));
    add(new Combo('shadow', 20, 20).wSlow(0, 'TOWARD'));
    add(new Combo('swap', 10, 10).swap(0, 8, 'NEAREST'));
    add(new Combo('slash', 26, 30).eSlow(0));
    add(new Combo('mark', 22, 0).r(0, 0)); /* 12-20 사용자 "궁 쓰고 멍때리는 현상 지워": 34·대기 40 → R 일격 판정+3틱(22)에 끝, 대기 0(측정: 도착 뒤 0.6초 서 있음) */
    add(new Combo('q_poke', 22, 6).q(0, true));
    add(new Combo('wq_poke', 26, 8).w(0, 'TOWARD').qA(2, true));
    add(new Combo('aa1_poke', 20, 4).comboHits(0, 1));
    add(new Combo('aa2_poke', 30, 4).comboHits(0, 2));
    add(new Combo('e_fast', 18, 6).e(0));
    add(new Combo('aa1_brawl', 20, 5).comboHits(0, 1));
    add(new Combo('aa2_brawl', 30, 5).comboHits(0, 2));
    add(new Combo('q_brawl', 22, 5).q(0, false));
    add(new Combo('e_brawl', 18, 5).e(0));
    add(new Combo('w_escape', 20, 6).w(0, 'BEYOND').swapA(4, 3, 'W_SHADOW'));
    add(new Combo('swap_out', 12, 0).swap(0, 4, 'FARTHEST'));
    add(new Combo('feint_swap', 12, 0).swap(0, 4, 'FARTHEST'));
  })();

  // ------------------------------------------------------------------ 난이도 능력치 (ZedStats.java, ZedConfig.java:78-80)
  const CD_Q = [6, 6, 6, 6, 6], CD_W = [20, 19, 18, 17, 16], CD_E = [5, 4.5, 4, 3.5, 3], CD_R = [120, 110, 100];
  const DIFFS = [ // level, rankQ/W/E/R, bonusAS, critChance
    { level: 9, q: 5, w: 1, e: 2, r: 1, bonusAS: 0.1, crit: 0.0 }, { level: 13, q: 5, w: 1, e: 5, r: 2, bonusAS: 0.2, crit: 0.25 }, { level: 18, q: 5, w: 5, e: 5, r: 3, bonusAS: 0.3, crit: 0.5 }];
  const atRank = (a, rank) => a[Math.max(1, Math.min(a.length, rank)) - 1];
  function statsOf(diff) { // ZedStats.java:18-34, 47-48
    const c = DIFFS[diff - 1];
    const g = (c.level - 1) * (0.7025 + 0.0175 * (c.level - 1));
    const attackSpeed = 0.651 * (1 + 0.033 * g + c.bonusAS);
    return { attackInterval: Math.max(1, jround(20 / attackSpeed)), critChance: c.crit,
      cooldownSec: k => k === 'Q' ? atRank(CD_Q, c.q) : k === 'W' ? atRank(CD_W, c.w) : k === 'E' ? atRank(CD_E, c.e) : atRank(CD_R, c.r) };
  }

  // ------------------------------------------------------------------ ZedAi 상수 (entity/ZedAi.java:26-64) + ZedBoss 이동 상수 (entity/ZedBoss.java:68-76)
  const REACT = [8, 5, 3], POKE_HESITATE = [30, 18, 8], WQ_CHANCE = [0.2, 0.3, 0.4], AA2_CHANCE = [0.3, 0.5, 0.8];
  const ENTRY_MIN = [300, 190, 120], ENTRY_MAX = [420, 260, 180], CLOSE_GRACE = [30, 20, 12];
  const BAND_LO = 7, BAND_HI = 11, BAND_MID = 9.5, HARD = 5, LOW_HP = 0.5;
  const SPD_WALK = 0.2, SPD_RUN = 0.3, SPD_HOME = 0.36, LOOKAHEAD = 14, LOCK_MIN = 40, LOCK_RANGE = 21;
  const W_MAX = 10.3; /* 12-19 사용자: W 최대 거리 10.3블록(게임 Acts.WMAX 와 같음) */
  const BRAWL_D = 6.0, BRAWL_FLEE_AFTER = 140, REACT_WINDOW = 60, KITE_HI = 6.0, PROBE_LO = 8 * RK, PROBE_HI = 14 * RK;
  const ENGAGE = new Set(['wqe_ret', 'we_q', 'weq_fast', 'wwqe', 'weqw', 'weqw_tail', 'r_weq', 'r_qe_ww_e', 'wwreq', 'wrqwere_aa', 'wrwqe', 'aa_w_trade', 'aa_w_trade_b']);
  const ULT_PICKS = new Set(['r_weq', 'r_qe_ww_e', 'wwreq', 'wrqwere_aa', 'wrwqe']);
  const POKE = new Set(['q_poke', 'wq_poke', 'wq_cross', 'wq_cut', 'aa1_poke', 'aa2_poke']);
  const MOD_WALK = 1.015, MOD_RUN = 1.243, MOD_HOMEGUARD = 1.362, MOD_SPRINT = 1.489, SPRINT_DIST = 14, HOME_DIST = 8;
  const TIER_SPEED = [0.20, 0.30, 0.36, 0.43]; // ZedBoss.STAGE_TARGET (walk, run, homeguard, sprint) 블록/틱 — play.js PL_TIER 인덱스와 같다
  const AA_RANGES = [4.4, 6.0, 5.1], AA_RANGE = AA_RANGES[0]; // util/Combat.java:73-75
  const DEATH_MARK_RATIO = 0.6;                               // ZedConfig.java:71
  // 패턴(PatternConfig.java:16-31 기본값)
  const PC = { evadeEnabled: true, evadeFirst: 300, evadeInterval: 700, evadeMax: 200, evadeQeShadows: 4, evadeLookahead: 6, evadeMinGap: 5, evadeDist: 6.0 * RK,
    netEnabled: true, netHp: 0.5, netInterval: 900, netRadius: 7.0 * RK, netFly: 10, netGuard: 160 };
  const QE_PATTERN = name => new Combo(name, 10, 0).q(0, false).eA(2); // ZedPatterns.java:49

  // ================================================================== 새 규칙 상수 (12-18 사용자 "학습 규칙", 근거 = G/spec_ai_learning_20261218.md). 게임 Java 로 옮길 때 이 표를 그대로 옮긴다.
  // 단위: 거리 = 블록, 시간 = 틱(1/20초). 모든 수치는 여기 한 곳. 새 규칙 전체를 끄려면 create({newAi:false}) 또는 ZedAI.defaults.newAi=false.
  const NA = {
    // §1 잔무빙: 이동 입력 간격 중앙 0.17초(p25 0.15 / p75 0.21) = 3~4틱, 찍는 지점 길이 중앙 10.4(p25 7.4 / p75 13.1)
    JIT_MIN: 8, JIT_MAX: 12, JIT_LEN_LO: 7.4, JIT_LEN_HI: 13.1,
    // 거리 띠별 [접근, 옆, 후퇴] 가중치. 전체 평균이 37/37/25 가 되도록 §1 띠 순서를 따름: 0~3 옆>후퇴>접근, 3~6 접근≈후퇴>옆, 6~9 접근>옆>후퇴, 9~12 옆>접근, 12+ 옆 위주(선회)
    BAND_W: [[3, [0.15, 0.50, 0.35]], [6, [0.38, 0.24, 0.38]], [9, [0.45, 0.35, 0.20]], [12, [0.30, 0.50, 0.20]], [1e9, [0.15, 0.70, 0.15]]],
    JIT_KEEP: 0.55,             // 직전과 같은 종류(접근/옆/후퇴)를 이어서 고를 확률(손으로 하는 잔무빙은 같은 종류가 이어짐 → 제자리 맴돌기 방지)
    AHEAD_TOL: 0.0,             // 근접 교전 '내 체력 비율 ≥ 상대' 판정의 허용 오차(0 = 규칙 그대로)
    CHASE_EXTRA: 3.0,           // 상대가 쫓아오면(접근 속도 FOE_RETREAT_V 이상) WIDE_D + 이 값 안에서 거리 벌리기 쪽으로
    ENGAGE_W: [4, 3, 4],        // 진입 연계 가중치 [wqe_ret, weq_fast, wwqe(8블록 미만이면 절반)]
    WIDE_D: 9.0, W_WIDE: [0.0, 0.10, 0.90],   // 6~9블록에서 불리/W 쿨일 때 [접근,옆,후퇴] (§6 W 쿨 중 6블록 이상 유지·상대 쿨일 때만 진입)
    SIDE_FLIP: 0.40,            // 옆 방향 뒤집기(옆 선택 때마다, 기록 271개 중 38회 뒤집힘 ≈ 옆 선택 대비 약 0.4)
    SAME_DIR_MAX: 9,            // 같은 방향 연속 이동 최대 틱(0.45초 < 0.5초 금지선, 상대 Q 사선 피하기)
    SAME_DIR_TURN: [45, 90], ZIG_TURN: [20, 40],   // 같은 방향 한도를 넘었을 때 꺾는 각도(도). 물러나는 중엔 작게 꺾어 거리가 안 줄게(지그재그)
    SAME_DIR_DEG: 25,           // 이 각도 안이면 같은 방향
    // §5 회피 구간 원운동
    ORBIT_R_LO: 7, ORBIT_R_HI: 11, ORBIT_STEP: 0.8, ORBIT_FLIP: 0.12, ORBIT_SHARE: 0.7, ORBIT_Q_D_LO: 5 * RK, ORBIT_Q_D_HI: 19 * RK,
    // §5 위협 계산: 상대 투사체(Q)가 내 위치를 지나는 선과의 거리 < 폭이면 위협
    THREAT_HALFW: 1.4,          // 폭 = play.js 판정 상자 반폭(대상 반지름 0.3 + 1.1, plStepShots)
    THREAT_HORIZON: 30,         // 이 틱 안에 도착할 것만 봄
    DODGE_MARGIN: 0.4,          // 선에서 더 벗어날 여유
    QHOLD: 1, QHOLD_NEAR: 4.5, /* 12-20 사용자 "상대에게 옮겨 갈 그림자가 있으면 Q 를 아끼다 진정 피할 수 없을 때 결정타": 상대 그림자(W·R, 도착·교환 전)가 있고 내 표창 줄(본체·내 그림자)이 그 그림자를 안 덮으면 Q 보류. 가까우면(4.5블록 = 표창 3틱 = 교환 반응보다 빠름) 쏨 */
    BRAWL: 1, /* 12-20 사용자 기록 12판(광란 뺌): 이긴 쪽은 평타 거리(0~4.4) 안에서 평타 1.4/s·E 0.9/s 섞어 치기 → 감전도 평타 거리 안이면 붙어 싸움(1=켬) */
    /* 12-20 사용자 "내 무빙 습관과 거리 유지 플레이를 섞어봐": 사용자 기록 37판(12-19 밤~12-20)의 쿨 상태별 이동 방향 [접근, 옆, 후퇴]와 중앙 거리.
       키 = W·E·Q 준비(대문자)/쿨(소문자). HABIT_P = 습관 구간(2~4초)일 확률, HABIT_CONQ = 정복자(끝까지 붙기)일 때 곱하는 값 */
    HABIT_P: 0.8, HABIT_CONQ: 0.4, HABIT_BACK: 0.25, HABIT_BACK_T: 20,
    HABIT_W: { weq: [0.28, 0.42, 0.30], wEq: [0.32, 0.40, 0.28], weQ: [0.17, 0.35, 0.48], wEQ: [0.24, 0.45, 0.31], WEQ: [0.29, 0.54, 0.17], Weq: [0.22, 0.41, 0.37], WeQ: [0.35, 0.41, 0.24], WEq: [0.43, 0.24, 0.33] },
    HABIT_D: 12, HABIT_K: 2,   /* 사용자 "약 12블록 정도 거리를 유지하려는 느낌" */
    /* 사용자 "이동과 이동 사이에 텀을 두어 나처럼": 한 방향을 유지하는 시간(틱) = 사용자 기록 1,030회의 분위표, 그 사이 가끔 멈춤(전체 시간의 13%, 4~10틱) */
    HOLD_T: [8, 9, 10, 12, 14, 17, 20, 25, 32, 40], PAUSE_P: 0.15, PAUSE_LO: 7, PAUSE_HI: 13, POKE_T: 140, /* 12-20 사용자 "왔다갔다 빈도가 너무 빨라 덜덜 떤다": 최소 0.4초 유지 */ HUMAN_MV: 1,
    /* 치고 빠지기: 사용자가 6블록 안에 머문 시간 분위(0.7~4.8초)만큼 붙었다가 1.4~4.4초 빠짐. 정복자는 안 함 */
    HITRUN: 1, STAY_T: [14, 20, 29, 45, 62, 95], AWAY_T: [28, 36, 44, 64, 88],
    FAR_GO: 1, FAR_GO_D: 12, FAR_GO_MAX: 26, POKED_T: 70, POKED_HP: 0.08, POKED_MAX: 120, STALL: 1, SH_EVADE: 0, SH_EVADE_R: 7.5,
    MV_GAP: 7, MV_MAX: 3, /* 12-20 사용자 "봇이 덜덜 떨어, 내 최대 빈도로 락": 사용자 이동 명령 간격 하위 1% 0.1초·1초 안 최대 9회 → 방향·속도 단계가 바뀌는 이동/정지 명령 사이 최소 2틱·20틱 안 9회(같은 방향 갱신은 제외) */
    APM_GAP: 2, APM_MAX: 8, /* 12-19 사용자 "apm 은 사람과 비슷하게, 락": 사용자 기록 134판 스킬 간격 하위 5% 0.08초·1초 안 최대 8회(상위 1%) → 시전 사이 최소 2틱(0.1초)·20틱 안 8회 */
    REACT_TICKS: 1,             // 반응 여유(걷기 가능 판정)
    WALK_SLACK: 0.85,           // 걸어서 갈 수 있는 거리 = 최고 속도 × 남은 틱 × 이 값
    SWAP_LEAD: 3,               // 교체 회피: 도착 시각 − 이 틱에 교체 시작(교체 지연 2틱 + 반응 여유 1틱 ≈ 0.05~0.1초)
    SWAP_DELAY: 2,              // 교체 동작 지연(틱)
    WW_MIN_ETA: 10,             // WW(던지고 도착 즉시 교체)가 걸리는 최소 시간(틱). 이보다 짧으면 WW 안 씀
    GAP_MUL: 0.25, W_FULL_P: 0.7,   // 12-19 콤보 뒤 대기 배율(0~1) / 견제·이탈·회피 W 를 최대 거리(14)로 던질 확률
    WW_DIST: 8 * RK,                 // WW 로 던지는 거리(위협 진행 방향의 옆)
    SHADOW_LIFE_MIN: 4,         // 교체에 쓸 그림자의 남은 수명 여유(틱)
    SHADOW_THREAT_CLEAR: 0.6,   // 교체 목적지가 위협선에서 벗어나야 할 추가 거리
    // §6·§7 거리 규칙
    CLOSE: 6.0,                 // 근접 기준
    FOE_RETREAT_V: 0.06,        // 상대가 멀어지는 속도(틱당 블록, 지수평균) 이상이면 후퇴 중 → 추격 금지
    KEEP_OUT_D: 6.0,            // 내 W 쿨 중엔 이 거리 이상 유지
    BAND36_GRACE: 4,            // 3~6블록에 이 틱 이상 머물면 이탈
    EXIT_GAP: 30,               // 이탈 연계 최소 간격
    W2_SAFE_MIN: 6.0 * RK,           // 진입 연계 끝 W2 복귀: 그림자가 상대에서 이 거리 이상이고 내 위치보다 1.5 이상 멀 때만
    FLANK_R: 7.0 * RK,               // 진입 연계 W 가 놓이는 자리 = 상대 옆 이 거리
    ENTRY_FOE_W_TICKS: 60,      // 상대 W 쿨이 이만큼 이상 남았을 때 진입(추적 값, 모르면 예상)
    ENTRY_FALLBACK: [160, 110, 80], ENTRY_FALLBACK_RAND: 60,   // 난이도별 못 기다릴 때 진입하는 시간(틱)
    ENTRY_MAXD: 24 * RK, FOE_W_CD_EST: 240, FOE_Q_CD: 120, TELE_MIN: 3,
    // §4 주력 연계
    ML_W_CD_MAX: 60,            // 내 W 쿨 ≤ 3초(60틱)일 때 진입
    ML_D_LO: 6 * RK, ML_D_HI: 16 * RK, ML_APPROACH_MAX: 70, ML_E_RANGE: 5.5, ML_E_WAIT: 16, ML_FAIL_COOL: 100, ML_DONE_COOL: 60, OUTER_DIST: 13.5 * RK,
    ML_NEED_R: true,            // 룸 대결은 R 을 체력과 무관하게 사용(게임 보스는 isUltReady = 체력 ≤60%)
    // §3 광란
    FRENZY_HP: 0.30, FRENZY_CYCLES: 7, FRENZY_CYCLE_TICKS: 5, FRENZY_W2_AT: 5, FRENZY_E_RANGE: 6.2, FRENZY_BARRAGE: 40, FRENZY_SCATTER_R: 7 * RK, FRENZY_ORBIT_R: 7.5, FRENZY_ORBIT_STEP: 55, FRENZY_BAR_MIN: 6, FRENZY_BAR_MAX: 10,
    // R2
    OFF: { dodge: false, ml: false, exit: false, r2: false, jit: false, ahead: false },   // 시험용 끄기 스위치(규칙별 효과 측정). 기본 모두 켜짐
    // 둔화(WE) 뒤 Q: 둔화 남은 틱이 SLOW_MIN_LEFT 이상이면 먼 Q·사거리 늘림·우선, 둔화 없으면 Q_FAR_D 밖 Q 는 확률 Q_FAR_P 로 줄임
    SLOW_MIN_LEFT: 6, Q_SLOW_D: 20 * RK, Q_FAR_D: 13 * RK, Q_FAR_P: 0.5, WESLOW_P: 0.8, WESLOW_D_LO: 6 * RK, WESLOW_D_HI: 19 * RK,
    // WQWR(초장거리 반격 불가 진입): 상대가 R 사거리 밖(WQWR_D_LO)~W+R 사거리 안(WQWR_D_HI)이고 W·Q·R 쿨 0 일 때. 예상 피해 ≥ 상대 체력 × WQWR_KILL 이면 항상, 아니면 확률 WQWR_P
    WQWR_MIN_T: 15,   // 사용자 규칙(학습 유전자 아님)
    /* 12-18 사용자 11판 분석 허점 3개(학습 유전자): 근거리 평타 맞받기 확률 / 이탈 직후 Q·E 우선 확률 / 원거리 상대 조준선 위에서 옆으로 비키기 확률 */
    CDK_P: 0.5, CDK_D: 9.5, CDK_RET: 15, CDK_MIN_LEFT: 40, CDK_MAX: 200,
    // 12-19 사용자 "W 를 이용해 스킬 적중" + "사거리 안인데 스킬을 안 날림": W 로 각도(CROSS)·길목(CUT)을 만들어 Q, W 로 다가가 E, 근접 띠에서 준비된 E/Q 사용(10틱·8틱마다 확률)
    WCROSS_P: 0.5, WCROSS_ANG: 35, WCROSS_LAT: 0.03, WCUT_P: 0.6, WCUT_LEAD: 10, WE_HIT_P: 0.6, CLOSE_SKILL_P: 0.5,   // 12-19 거리 벌려 쿨 대기(cd_kite): W·E 둘 다 쿨이면 CDK_D 띠로 물러나 좌우 잔무빙, W 쿨 ≤ CDK_RET 이면 끝
    AA_TRADE_P: 0.6, EXIT_POKE_P: 0.6, FAR_SIDESTEP_P: 0.5, FAR_SIDE_D: 10, FAR_SIDE_LEN: 5, FAR_SIDE_LEAD: 20,
    WQWR_KILL_P: 0.4, R_DODGE_P: 0.7,   // 사용자 팁 = 선택지+처음 가중치(고정 아님): 확률로 다른 선택지와 경쟁, 자기 대전이 조정
    WQWR_D_LO: 14.2 * RK, WQWR_D_HI: 26 * RK, WQWR_KILL: 0.7, WQWR_P: 0.2,
    R_DODGE: true, R_RANGE: 13.9 * RK, R_DODGE_LEAD: 3, R_DODGE_HP: 0.5,   // 궁극기 돌파: R 은 시전~일격 0.95초 동안 대상 지정 불가·피해 무시(play.js rUntil). 이동·교체·WW 가 안 되고 W 쿨 중이거나 체력이 R_DODGE_HP 미만일 때만(쿨이 길어서)
    R2_HP_DEFICIT: 0.05, R2_CLOSE: 8 * RK, R2_GAP: 60, MARK_TICKS: 60, R_BURST: 0.2, R_BURST_T: 60, MARK_EVADE_R: 6.5 * RK, MARK_EVADE_STEP: 5
  };
  // 새 규칙 전용 연계 (QE_PATTERN 과 같은 방식으로 Combo 로 정의)
  (function () {
    const add = c => { COMBOS[c.name] = c; };
    add(new Combo('ww_dodge', 14, 0).w(0, 'SIDE').swapA(4, 3, 'W_SHADOW'));                         // §5 WW: 위협 진행 방향 옆으로 W → 도착 즉시 W2
    add(new Combo('weq_slow', 40, 0).w(0, 'BESIDE').afterCancel().eA(0).qA(2, true));
    add(new Combo('wq_cross', 26, 8).w(0, 'CROSS').qA(2, true));   // 12-19 상대 옆걸음 방향 옆으로 W → 본체·그림자 Q 가 십자로 교차(옆걸음으로 못 피함)
    add(new Combo('wq_cut', 26, 8).w(0, 'CUT').qA(2, true));       // 12-19 물러나는 상대의 앞길(예측 위치 앞)에 W → 가까운 그림자 Q             // 장거리 WE 둔화 → 둔화 남은 동안 Q(예측)
    add(new Combo('wqwr', 80, 0).w(0, 'TOWARD').qA(2, true).swapA(1, 3, 'W_SHADOW').rA(0, 14).eA(1).comboA(6, 0)); // 초장거리 W→Q→W2→R(R 무적 0.95초로 반격 전에 진입)→E·평타, 이후 R2 판단은 tryR2
    add(new Combo('r_dodge', 22, 0).r(0, 0)); /* 12-20 30→22 같은 이유 */                                                     // 궁극기 돌파(위협 피해 무시) — 뒤엔 R2 판단(tryR2)
    add(new Combo('swap_dodge', 8, 0).swap(0, NA.SWAP_DELAY, 'DODGE'));                           // 그림자 교체 회피
    add(new Combo('ww_out_qe', 40, 0).w(0, 'AWAY').swapA(4, 3, 'W_SHADOW').qA(7, false).eA(2));   // §6 이탈: W 뒤/옆 → W2 → 이탈 직후 Q>E
    add(new Combo('qe_ww_out', 60, 0).q(0, false).eA(2).wA(4, 'AWAY').swapA(4, 3, 'W_SHADOW'));    // §6 3~6블록: Q>E 선공 후 W 로 이탈
    add(new Combo('qe_w2', 40, 0).q(0, false).eA(2).swapA(2, NA.SWAP_DELAY, 'W_SHADOW_SAFE'));    // §6 3~6블록: Q>E 선공 후 W2 이탈
    add(new Combo('wqe_ret', 60, 0).w(0, 'FLANK').afterCancel().qA(0, false).eA(2).swapA(3, 3, 'W_SHADOW_SAFE')); // §6 진입 W>Q>E>W2(그림자가 안전할 때만 W2)
    add(new Combo('wrwqe', 70, 0).ult().w(0, 'OUTER').rA(1, 0).swapA(1, 3, 'W_SHADOW_SAFE').qA(5, false).eA(2)); /* 12-20 사용자: WRWQE 로 빠진 뒤 R2 로 다시 붙지 않고 멀리서 Q·E */
    add(new Combo('ml_out', 70, 0).w(0, 'OUTER').rA(1, 0).swapA(1, 3, 'W_SHADOW_SAFE').qA(5, false).eA(2)); // §4 E 적중 뒤: 바깥으로 W + 거의 동시 R → W2 이탈하며 Q·E
    add(new Combo('r2_back', 14, 0).swap(0, 4, 'R_SHADOW'));                                      // R2: R 그림자 자리로 돌아가기
    { const c = new Combo('frenzy_cycle', NA.FRENZY_CYCLES * NA.FRENZY_CYCLE_TICKS + 10, 0), L = [];   // §3 1단계: W→W2 를 0.25초(5틱) 간격 ×7. 중간에 사거리 안이면 E·평타를 섞어 공격 없는 구간 ≤ 0.6초
      for (let i = 0; i < NA.FRENZY_CYCLES; i++) { L.push([i * NA.FRENZY_CYCLE_TICKS, 0, () => c.w(i * NA.FRENZY_CYCLE_TICKS, 'ORBIT')]); L.push([(i + 1) * NA.FRENZY_CYCLE_TICKS, 0, () => c.swap((i + 1) * NA.FRENZY_CYCLE_TICKS, 3, 'W_SHADOW')]); }
      for (const i of [1, 3]) L.push([(i + 1) * NA.FRENZY_CYCLE_TICKS + 2, 1, () => c._s((i + 1) * NA.FRENZY_CYCLE_TICKS + 2, 'E', true, 'RANGE', 0)]);
      L.push([6 * NA.FRENZY_CYCLE_TICKS + 2, 1, () => c.comboHits(6 * NA.FRENZY_CYCLE_TICKS + 2, 1)]);
      L.sort((a, b) => a[0] - b[0] || a[1] - b[1]); for (const e of L) e[2](); add(c); }
    add(new Combo('frenzy_end', 90, 0).r(0, 0).eA(1).swapA(11, 5, 'R_SHADOW').qA(3, false).eA(2)); /* 12-22 4→11: R2 열리는 때에 맞춤 */ // §3 마무리: R → E → R2 → Q → E
  })();
  const ENGAGE_NEW = ['wqe_ret', 'weq_fast', 'wwqe'];
  const NA0 = NA, DEFAULTS = { newAi: true, na: null };   // NA0 = 기본 상수 표(create 안에서 NA 로 복사해 가려 쓴다 → 인스턴스마다 다른 값 가능)

  // ------------------------------------------------------------------ create
  function create(opts) {
    opts = Object.assign({ newAi: undefined, na: undefined, seed: 1, difficulty: 1, cooldownMult: 1, evade: true, net: true, arena: null, foeRadius: 0.3, ultFirstDone: false, log: null, cdSeconds: null, pattern: null }, opts || {});
    const rnd = makeRng(opts.seed);
    if (opts.newAi === undefined) opts.newAi = DEFAULTS.newAi;
    const NEW = !!opts.newAi;
    const NAsrc = opts.na || DEFAULTS.na || {};
    const NA = Object.assign({}, NA0, NAsrc, { OFF: Object.assign({}, NA0.OFF, NAsrc.OFF) });   // 이 인스턴스의 상수(자기 대전 학습이 개체마다 다르게 줌 / combo_weights.json)
    const DI = clamp(opts.difficulty | 0, 1, 3) - 1;
    const stats = statsOf(DI + 1);
    const pc = Object.assign({}, PC, opts.pattern || {});
    pc.evadeEnabled = pc.evadeEnabled && opts.evade; pc.netEnabled = pc.netEnabled && opts.net;
    const LOG = opts.log || null;
    const log = s => { if (LOG) LOG(s); };

    // ---- 보스 상태(ZedBoss 의 AI 에 쓰이는 필드) ----
    const b = { x: 0, z: 0, yaw: 0, hp: 1, maxHp: 1, wCd: 0, rCd: 0, qCd: 0, eCd: 0, cbCd: 0, anim: 0, aTick: 0, gap: 0, runner: null, bgActs: [], moveFree: false,
      hitSpeedLv: 0, hitSpeedAt: 0, hitSpeedCast: -1, lastMeleeAt: -10000, lastRangedAt: -10000, targetVel: V(0, 0), lastTargetPos: null,
      history: [], lastUlt: '', ultFirstDone: !!opts.ultFirstDone, castSeq: 0, lastFanDeg: 999, lastNormalAnim: 0, lastPassiveAnim: 0, passiveNext: 0,
      vanish: 0, markTicks: 0, speed: 0, prevX: null, prevZ: null, counts: {}, castId: { Q: 0, E: 0, R: 0, W: 0 } };
    let now = 0, F = null, shadows = [], out = [], stopped = false;
    const swappedLocal = new Set();
    // ---- ZedAi 상태 ----
    let S = 'NEUTRAL', lockUntil = 0, entryAt = -1, pokeAt = -1, strafeUntil = 0, nextReact = 0, disengageUntil = 0, strafeSign = 1;
    let retreatMode = false, pendingSwap = false, canActNow = false, lastPokeAA = false, closeSince = -1, brawlSince = -1, noBrawlUntil = 0, nextFleeRoll = 0, aaDisengage = false;
    let faceTo = null, mode = 'NONE', probeAt = 0, probeCommit = false, kiteCount = 0, probeCount = 0, feintCount = 0, feintRolled = -1;
    let castSign = 1, castUntil = 0;
    // ---- 패턴 상태(ZedPatterns) ----
    const P = { evading: false, evadeEnd: 0, evadeNext: 0, lastDodge: -100, combatStart: -1, qeSent: false, evadeDodges: 0, netPhase: 'NONE', netStart: 0, netPhaseAt: 0, netNext: 0,
      netSeen: false, netSwaps: 0, pendingDodge: false, pendingSwap: false, pendingDir: V(0, 0), pendingEnd: null, dodgesTotal: 0, qeTotal: 0, netCount: 0 };

    const emit = c => { c.t = now; out.push(c); return c; };
    const di = () => DI;
    const foeR = () => (F && F.r !== undefined ? F.r : opts.foeRadius);
    const distTo = t => hyp(t.x - b.x, t.z - b.z);                       // b.distanceTo(t) (평지)
    const edge = t => Math.max(0, distTo(t) - foeR());                   // Combat.horizDist (히트박스 가장자리, 원으로 근사)
    const inAARange = (t, range) => edge(t) <= range;                    // util/Combat.java:78-82 (세로·벽 조건은 평지라 항상 참)
    const edgeDist3 = t => edge(t);                                      // util/Combat.java:85-91
    const hpRatio = () => (b.maxHp > 0 ? clamp(b.hp / b.maxHp, 0, 1) : 1); // ZedBoss.java:157
    const lowHealth = () => b.hp <= b.maxHp * DEATH_MARK_RATIO;           // ZedBoss.java:225
    const isUltReady = () => b.rCd <= 0 && (b.hp <= b.maxHp * DEATH_MARK_RATIO || !!b.rUrgent); // ZedBoss.java:224 /* 12-20 분석: 표식·짧은 시간 큰 피해면 체력 무관 R(rUrgent) */
    const inArena = (x, z) => { const a = opts.arena; if (!a) return true; if (a.r !== undefined) return hyp(x - (a.cx || 0), z - (a.cz || 0)) <= a.r; return x >= a.minX && x <= a.maxX && z >= a.minZ && z <= a.maxZ; };
    // util/Spots.java:35-41 ground / :44-62 march — 평지: 경기장 안이면 서 있을 수 있음. march 는 0.5블록씩 걸으며 경기장 밖에서 멈춤.
    const ground = (x, z) => (inArena(x, z) ? V(x, z) : null);
    function march(from, to) {
      const d = V(to.x - from.x, to.z - from.z), len = vlen(d); let last = V(from.x, from.z);
      if (len < 1e-4) return last;
      const u = vmul(d, 1 / len);
      for (let s = 0.5; s <= len + 1e-6; s += 0.5) { const x = from.x + u.x * s, z = from.z + u.z * s; if (!inArena(x, z)) break; last = V(x, z); }
      return last;
    }
    const pos = () => V(b.x, b.z);

    // ---- 쿨타임 (ZedBoss.java:227-240, ZedStats.cooldownSec) ----
    const cdBase = base => Math.max(1, jround(base * opts.cooldownMult));                       // ZedBoss.cd
    function hpCdr() { const n = Math.floor((1 - hpRatio()) / 0.10 + 1e-9); return Math.min(0.45, Math.max(0, n) * 0.05); } // ZedBoss.hpCdr (step 0.10, per 0.05, cap 0.45)
    function cdSkill(k) { const sec = opts.cdSeconds && opts.cdSeconds[k] >= 0 && opts.cdSeconds[k] !== undefined ? opts.cdSeconds[k] : stats.cooldownSec(k); return Math.max(1, jround(cdBase(jround(sec * 20)) * (1 - hpCdr()))); }
    const cdAttack = () => cdBase(stats.attackInterval); /* 12-19 사용자: 평타 대기 = 공격 속도대로(×3 없앰, 난이도 3 약 초당 1.2회) */                                    // ZedBoss.cdAttack
    const count = n => { b.counts[n] = (b.counts[n] || 0) + 1; };
    const nextCastId = () => ++b.castSeq;

    // ---- 이동 속도 상한 (ZedBoss.java:75-76 capMod, 539 landed) ----
    const capMod = m => { // 12-19 게임 ZedBoss.capMod 와 같음: 유령검 중 질주 고정, 체력 80% 미만 최소 달리기
      if (b.wraith) return MOD_SPRINT;
      const low = b.maxHp > 0 && b.hp < b.maxHp * 0.8, lv = low ? Math.max(1, b.hitSpeedLv) : b.hitSpeedLv;
      const r = Math.min(m, lv <= 0 ? MOD_WALK : lv === 1 ? MOD_RUN : MOD_SPRINT); return low ? Math.max(MOD_RUN, r) : r; };
    const tierOf = m => (m >= MOD_SPRINT - 1e-9 ? 3 : m >= MOD_HOMEGUARD - 1e-9 ? 2 : m >= MOD_RUN - 1e-9 ? 1 : 0);
    const mvLog = []; let mvLast = null, mvStopPend = false; /* 리뷰 중간: 막힌 정지는 보류했다가 락 풀리면 냄(한 번만 부르는 그물·R 정지) */
    const MV_LOOSE = new Set(['stick', 'chase', 'ml_in', 'mark_evade', 'frenzy_in', 'far_side', 'net_in', 'stop']);   /* 쫓기·탈출·정지는 느슨한 락(0.2초·1초 6회), 잔무빙만 강한 락 */
    function mvLocked(why) { const lo = MV_LOOSE.has(why), gap = lo ? Math.min(4, NA.MV_GAP) : NA.MV_GAP, mx = lo ? Math.max(6, NA.MV_MAX) : NA.MV_MAX; while (mvLog.length && mvLog[0] <= now - 20) mvLog.shift(); return (mvLog.length && now - mvLog[mvLog.length - 1] < gap) || mvLog.length >= mx; }
    function mvIsChange(p, tier) { if (stopped || !mvLast || tier !== mvLast.tier) return true;
      const ax = mvLast.x - b.x, az = mvLast.z - b.z, cx = p.x - b.x, cz = p.z - b.z, la = hyp(ax, az), lc = hyp(cx, cz);
      if (la < 0.3 || lc < 0.3) return false; return (ax * cx + az * cz) / (la * lc) < 0.94; } /* 약 20도 넘게 바뀌면 새 명령 */
    function mvOk(p, tier, why) { /* 12-20 이동 락: 새 방향·속도 명령만 셈, 회피는 막지 않고 횟수만 셈. 막히면 앞 명령 유지 */
      if (NEW && mvIsChange(p, tier)) { const dg = typeof why === 'string' && why.startsWith('dodge'); if (!dg && mvLocked(why)) return false; mvLog.push(now); }
      mvLast = { x: p.x, z: p.z, tier }; mvStopPend = false; return true; }
    function moveTowards(p, mod, extra) { // ZedBoss.moveTowards(:816-818): 항상 capMod 적용
      const m = capMod(mod), tier = tierOf(m);
      if (!mvOk(p, tier, extra && extra.why)) return;
      stopped = false;
      emit(Object.assign({ type: 'move', x: p.x, z: p.z, tier, speed: TIER_SPEED[tier], mod: m, face: faceTo ? V(faceTo.x, faceTo.z) : null }, extra || {}));
    }
    function freeze() { if (stopped) return; if (NEW) { if (mvLocked('stop')) { mvStopPend = true; return; } mvLog.push(now); } mvStopPend = false; stopped = true; emit({ type: 'stop' }); } // ZedBoss.freeze(:257-261) — 같은 정지는 한 번만
    function face(p, maxDeg, why) { emit({ type: 'face', x: p.x, z: p.z, maxDeg, why }); }   // ZedBoss.face(:250-255)

    // ---- 동작 상태 (ZedBoss.playAnim / customServerAiStep:711-715) ----
    function playAnim(id) { b.anim = id; b.aTick = 0; }
    const isAA = a => a === A.COMBO || a === A.ATTACK1 || a === A.ATTACK2 || a === A.ATTACK3 || a === A.STRIKE3 || a === A.STRIKE4 || a === A.PASSIVE1 || a === A.PASSIVE2 || a === A.PASSIVE3;

    // ---- 그림자 (world.self.shadows) ----
    function liveShadows() { return shadows; }
    function shadowByTag(tag) { let r = null; for (const s of shadows) if (s.kind === tag && !s.swapped) r = s; return r; } // ZedBoss.java:608-612
    const r2Lock = s => s.kind === 'R' && s.age < 31; /* 12-22 R2 는 R 도착(20틱) 0.5초 뒤부터. 나이는 반올림값이라 1틱 여유 */
    const shDist = (s, t) => hyp(s.x - t.x, s.z - t.z);
    function farShadow(t) { // ZedAi.java:153-160
      let far = null;
      for (const s of shadows) { if (s.swapped || r2Lock(s) || s.kind === 'DASH') continue; if (!far || shDist(s, t) > shDist(far, t)) far = s; }
      return far && shDist(far, t) >= Math.max(6, distTo(t) + 4) ? far : null;
    }

    // ================================================================== 연계 실행기 (combo/ComboRunner.java, combo/Acts.java)
    function startRunner(c, forced) { // ZedBoss.java:900-909
      if (b.runner) runnerAbort(b.runner);
      b.runner = { def: c, tick: 0, hitTarget: false, chasing: false, skipRE: false, noChase: false, noTail: false, next: 0, active: [], pending: [], forced: !!forced };
      onStart(c.name);
      count(c.name);
      b.history.push(c.name); if (b.history.length > 6) b.history.shift();
      if (c.ultimate) { b.lastUlt = c.name; b.ultFirstDone = true; }
      log('RUNNER ' + c.name + ' @' + now);
    }
    function runnerTick(r, t) { // ComboRunner.java:27-45
      let stall = false;   /* 12-20 그림자 도착·R 사거리를 기다리는 동안 뒤 단계 시계도 멈춤(전엔 R·E·Q 가 자리 바꾸기 전에 먼저 나가 R 을 통째로 건너뜀) */
      while (r.next < r.def.steps.length && r.def.steps[r.next].at <= r.tick) {
        const s = r.def.steps[r.next++];
        if (r.skipRE && (s.kind === 'R' || s.kind === 'E')) continue;
        r.active.push(makeAct(r, s));
      }
      for (let i = 0; i < r.active.length;) { const a = r.active[i]; if (rLocked(a)) { stall = true; i++; continue; } if (a.local === 0 && apmLocked()) { if (a.wait) stall = true; i++; continue; } a.wait = false; a.tick(t); a.local++; if (a.wait) stall = true; /* 사람 손 속도 락: 새 행동 시작을 미룸 */ if (a.done) r.active.splice(i, 1); else i++; }
      for (const p of r.pending) r.active.push(p); r.pending.length = 0;
      if (r.chasing && !r.noChase && !b.moveFree && b.anim !== A.COMBO) chase(t, true);
      if (!stall || !NA.STALL || r.def.name.startsWith('frenzy')) r.tick++;   /* 광란 속도는 그대로 */
      return r.next >= r.def.steps.length && r.active.length === 0 && (r.tick > r.def.end || (NEW && !frenzyOn && r.def.ultimate)); /* 12-20 사용자 "궁 쓰고 멍때리는 현상 지워": 궁 콤보는 마지막 동작이 끝나면 def.end 를 안 기다림(측정 wwreq 마지막 Q 뒤 20틱 서 있음) */
    }
    function runnerMoveMode(r) { // ComboRunner.java:48-54
      if (r.def.ultimate) return 0;
      for (const s of r.def.steps) if (s.kind === 'R') return 0;
      let m = 2; for (const a of r.active) m = Math.min(m, a.moveMode()); return m;
    }
    function runnerDetach(r) { // ComboRunner.detach (12-19): 모든 단계 시작 + 남은 act 가 전부 교환·E·판정 지난 R 이면 떼어 반환
      if (r.next < r.def.steps.length || r.pending.length > 0) return null;
      if (r.active.length === 0) return r.def.steps.every(s => s.kind === 'SWAP' || s.kind === 'E') ? [] : null; /* 12-19 act 가 이미 끝났어도 교환·E 뿐이면 def.end 까지 안 기다림 */
      for (const a of r.active) { if (!a.kind) return null; const ok = a.kind === 'SWAP' || a.kind === 'E' || (a.kind === 'R' && a.RJ !== undefined && a.local > a.RJ); if (!ok) return null; }
      const l = r.active.slice(); r.active.length = 0; return l;
    }
    function bgTick(t) { for (let i = 0; i < b.bgActs.length;) { const a = b.bgActs[i]; if (rLocked(a) || a.local === 0 && apmLocked()) { i++; continue; } a.bg = true; a.tick(t); a.local++; if (a.done) b.bgActs.splice(i, 1); else i++; } } // Acts.tickBg
    function bgAbort() { for (const a of b.bgActs) a.abort(); b.bgActs.length = 0; }
    function runnerAbort(r) { for (const a of r.active) a.abort(); r.active.length = 0; r.pending.length = 0; }
    function tailIfAny(r) { // ComboRunner.java:65-72
      if (!r.def.tail || r.noTail) return null;
      if (!r.def.tailAlways) { const p = lowHealth() ? 0.8 : 0.5; if (!r.hitTarget || rnd.next() >= p) return null; }
      return COMBOS[r.def.tail];
    }
    function finishRunner(t, early) { // ZedBoss.java:891-898
      const r = b.runner; b.runner = null;
      const tail = tailIfAny(r);
      if (tail) { startRunner(tail, false); return; }
      b.gap = (NEW && !frenzyOn) ? Math.round(r.def.gap * NA.GAP_MUL) : r.def.gap;   // 12-19 콤보 뒤 대기 = 배율 유전자(광란은 그대로)
      if (early || (NEW && !frenzyOn && r.def.ultimate)) b.gap = 0; /* 12-19 떼어낸 경우 빈틈 없음. 12-20 궁 콤보 뒤도 대기 0 */
      onFinish(r.def);
    }
    const apmLog = [];
    /* 12-22 사용자: 궁으로 지정 불가(시전부터 20틱)인 동안 새 스킬·평타 시작 금지. 게임 Acts.Act.rLocked 와 같음 */
    function rLocked(a) { return a.local === 0 && now < (b.rLock || 0) && a.kind !== 'R' && a.kind !== 'KITE'; }
    function apmLocked() { while (apmLog.length && apmLog[0] <= now - 20) apmLog.shift(); return (apmLog.length && now - apmLog[apmLog.length - 1] < NA.APM_GAP) || apmLog.length >= NA.APM_MAX; }
    function castCmd(key, extra) { apmLog.push(now); return emit(Object.assign({ type: 'cast', key, target: F ? (F.id !== undefined ? F.id : 0) : null, combo: b.runner ? b.runner.def.name : null }, extra)); }

    function makeAct(r, s) { const a = makeAct0(r, s); a.kind = s.kind; return a; } // 12-19 단계 종류 기억
    function makeAct0(r, s) { // Acts.java:32-42
      switch (s.kind) { case 'W': return WAct(r, s); case 'E': return EAct(r, s); case 'Q': return QAct(r, s.fast, s.arg === 1); case 'R': return RAct(r, s);
        case 'SWAP': return SwapAct(r, s); case 'COMBO': return ComboAct(r, s.arg); default: return KiteAct(r); }
    }
    const aimOf = t => V(t.x, t.z);

    // ---- W (Acts.java:45-118) ----
    function WAct(r, s) {
      const fast = s.fast, mode_ = s.mode; let judge = 0, pre = null; /* 12-19 W 그림자 즉시 발사 */
      const a = { local: 0, done: false, moveMode: () => 2, abort() {},
        tick(t) {
          if (a.local === 0) {
            // 이동 중 시전이면 달리며 던지는 shadow_cast_move(Acts.java:53)
            const moving = b.speed > 0.05; const anim = moving ? A.SHADOW_MOVE : (fast ? A.SHADOW_FAST : A.SHADOW);
            
            if (NEW && skipCd(r, 'W')) { a.done = true; return; }
            playAnim(anim); b.wCd = cdSkill('W'); count('W'); b.castId.W = nextCastId(); cdFree('W');
            pre = wDest(t, mode_, undefined, r.def.name, judge);
            castCmd('W', { aim: pre.end ? V(pre.end.x, pre.end.z) : aimOf(t), anim: NAME[anim], judge, mode: mode_, cdTicks: b.wCd, castId: b.castId.W, skip: !pre.end });
          }
          if (a.local < judge) face(t, 40, 'W');
          if (a.local === judge) {
            // 판정 틱: 목적지를 그 틱 위치로 다시 구해 알림(원본은 이 틱에 계산 — 난수는 시전 틱에 미리 굴린 값을 그대로 씀)
            const fin = wDest(t, mode_, pre, r.def.name, judge);
            emit({ type: 'aim', key: 'W', aim: fin.end ? V(fin.end.x, fin.end.z) : null, skip: !fin.end, castId: b.castId.W });
            a.done = true;
          }
        } };
      return a;
    }
    // Acts.java:65-117 WAct.spawn 의 목적지 계산(마인크래프트 벽·낭떠러지 대신 경기장 가장자리). roll = 난수 한 번만 굴리기 위한 저장.
    function wDest(t, md, roll, cname, judgeT) {
      const from = pos(), to = V(t.x, t.z);
      let dir = V(to.x - from.x, to.z - from.z); const d = vlen(dir);
      dir = d < 1e-3 ? V(-Math.sin(b.yaw * D2R), Math.cos(b.yaw * D2R)) : vmul(dir, 1 / d);
      const R = roll || {};
      if (R.full === undefined) R.full = NEW && !frenzyOn && rnd.next() < NA.W_FULL_P;   // 견제·이탈·회피 W 는 확률로 최대 거리
      const fullD = R.full && (md === 'AWAY' || md === 'SIDE' || (md === 'TOWARD' && (cname === 'wq_poke' || cname === 'shadow')));
      let dest;
      switch (md) {
        case 'BESIDE': { if (R.sgn === undefined) R.sgn = rnd.bool(); const perp = vmul(V(-dir.z, dir.x), R.sgn ? 2.5 * RK : -2.5 * RK); dest = vadd(to, perp); break; }
        case 'BEYOND': { if (R.sgn === undefined) R.sgn = rnd.bool(); const a = (R.sgn ? 35 : -35) * D2R; dest = vadd(to, vmul(V(dir.x * Math.cos(a) - dir.z * Math.sin(a), dir.x * Math.sin(a) + dir.z * Math.cos(a)), 3.5 * RK)); break; }
        case 'AT': dest = to; break;
        case 'CROSS': { // 상대 옆걸음 쪽으로 WCROSS_ANG 도 틀어 min(14, d) 거리 → 그림자→상대 선이 본체→상대 선과 크게 엇갈림
          if (R.sgn === undefined) R.sgn = foeLat >= 0; const a = (R.sgn ? 1 : -1) * NA.WCROSS_ANG * D2R, L = Math.min(W_MAX, d);
          dest = vadd(from, vmul(V(dir.x * Math.cos(a) - dir.z * Math.sin(a), dir.x * Math.sin(a) + dir.z * Math.cos(a)), L)); break; }
        case 'CUT': { const lead = vadd(to, vmul(vadd(vmul(dir, foeRadial), vmul(V(-dir.z, dir.x), foeLat)), NA.WCUT_LEAD)); const u = vsub(lead, from), ul = vlen(u); dest = ul > 6 * RK ? vsub(lead, vmul(u, 5 * RK / ul)) : lead; break; }
        case 'SIDE': { // 12-19 리뷰3: 그림자 2.5칸/틱 → W 판정 틱 + 교체 지연 2틱 안에 도착하도록 위협 eta 로 거리 제한(eta 모르면 WW_DIST)
          if (R.sd === undefined) { R.sd = NA.WW_DIST; if (fullD && wwEta > 0) R.sd = Math.min(W_MAX, Math.max(NA.WW_DIST, 2.5 * (wwEta - (judgeT || 0) - 2))); wwEta = -1; }
          dest = vadd(from, vmul(wSide, R.sd)); break; }
        case 'OUTER': dest = vadd(from, vmul(V(-dir.x, -dir.z), NA.OUTER_DIST)); break;
        case 'FLANK': { if (R.sgn === undefined) R.sgn = rnd.bool(); dest = vadd(to, vmul(V(-dir.z, dir.x), (R.sgn ? 1 : -1) * NA.FLANK_R)); break; }
        case 'SCATTER': { if (R.ang === undefined) { R.ang = rnd.next() * Math.PI * 2; R.rad = rnd.next() * NA.FRENZY_SCATTER_R; } dest = vadd(to, V(Math.cos(R.ang) * R.rad, Math.sin(R.ang) * R.rad)); break; }
        case 'ORBIT': { // 12-18 사용자: 광란 W 난사 = 근접 공격이 닿지 않는 거리(평타 최대 사거리 6.0 + 1)에서 상대 둘레를 한 방향으로 돌며 W
          if (R.ang === undefined) { if (b.orbSgn === undefined || b.orbSgn === 0) b.orbSgn = rnd.bool() ? 1 : -1; const cur = Math.atan2(from.z - to.z, from.x - to.x); R.ang = cur + b.orbSgn * NA.FRENZY_ORBIT_STEP * D2R; }
          dest = vadd(to, V(Math.cos(R.ang) * NA.FRENZY_ORBIT_R, Math.sin(R.ang) * NA.FRENZY_ORBIT_R)); break; }
        case 'AWAY': { if (R.sgn === undefined) R.sgn = rnd.bool(); const a = (R.sgn ? 25 : -25) * D2R; dest = vadd(from, vmul(V(-dir.x * Math.cos(a) + dir.z * Math.sin(a), -dir.x * Math.sin(a) - dir.z * Math.cos(a)), fullD ? W_MAX : 9 * RK)); break; }
        case 'FAN': { // 대상 반대쪽 120도 부채꼴 호(거리 14) 위 무작위 한 점, 직전 부채꼴 W 와 20도 이상 다르게(Acts.java:88-95)
          if (R.deg === undefined) { let deg = rnd.int(121) - 60; for (let k = 0; k < 8 && Math.abs(deg - b.lastFanDeg) < 20; k++) deg = rnd.int(121) - 60; b.lastFanDeg = deg; R.deg = deg; }
          const a = R.deg * D2R; dest = vadd(from, vmul(V(-dir.x * Math.cos(a) + dir.z * Math.sin(a), -dir.x * Math.sin(a) - dir.z * Math.cos(a)), W_MAX)); break; }
        default: dest = vadd(from, vmul(dir, fullD ? W_MAX : Math.min(W_MAX, d + 3 * RK)));  // TOWARD
      }
      let off = V(dest.x - from.x, dest.z - from.z);
      if (vlen(off) > W_MAX) dest = vadd(from, vmul(vnorm(off), W_MAX));
      let end = march(from, V(dest.x, dest.z));
      const baseD = md === 'SIDE' ? NA.WW_DIST : md === 'AWAY' ? 9 * RK : -1;   // 12-19 리뷰3 막힘 폴백: full 이 기존 거리보다 짧게 막히면 기존 거리로 한 번 더, 더 먼 쪽
      if (R.full && baseD > 0 && vlen(vsub(end, from)) < baseD) { const ud = V(dest.x - from.x, dest.z - from.z); if (vlen(ud) > 1e-6) { const e2 = march(from, vadd(from, vmul(vnorm(ud), baseD))); if (vlen(vsub(e2, from)) > vlen(vsub(end, from))) end = e2; } }
      if ((md === 'AWAY' || md === 'FAN') && vlen(vsub(end, from)) < 2.0) { // 뒤가 막힘 → 옆·비스듬히 뒤로 다시 찾기(Acts.java:101-108)
        for (const deg of [60, -60, 100, -100]) { const a = deg * D2R; const e2 = march(from, vadd(from, vmul(V(-dir.x * Math.cos(a) + dir.z * Math.sin(a), -dir.x * Math.sin(a) - dir.z * Math.cos(a)), 9 * RK))); if (vlen(vsub(e2, from)) >= 2.0) { end = e2; break; } }
      }
      if (vlen(vsub(end, from)) < 2.0) return Object.assign(R, { end: null }); // 자리가 없으면 이 단계는 건너뜀
      return Object.assign(R, { end });
    }

    // ---- E (Acts.java:121-173) ----
    function EAct(r, s) {
      const fast = s.fast, judge = Tm.judge(fast ? A.SLASH_FAST : A.SLASH, 0);
      const a = { local: 0, done: false, moveMode: () => 2, abort() {},
        tick(t) {
          if (a.local === 0) {
            if (NEW && s.mode === 'RANGE' && edge(t) > NA.FRENZY_E_RANGE) { a.done = true; return; }
            if (NEW && skipCd(r, 'E')) { a.done = true; return; }
            playAnim(fast ? A.SLASH_FAST : A.SLASH); b.eCd = cdSkill('E'); count('E'); b.castId.E = nextCastId(); cdFree('E');
            castCmd('E', { aim: aimOf(t), anim: NAME[fast ? A.SLASH_FAST : A.SLASH], judge, cdTicks: b.eCd, castId: b.castId.E });
          }
          if (a.local < judge) face(t, 90, 'E');
          if (a.local === judge) { face(t, 360, 'E'); a.done = true; }
        } };
      return a;
    }

    // ---- Q (Acts.java:188-254) ----
    function QAct(r, fast, predict) {
      const lock = Tm.lock(fast ? A.SHURIKEN_FAST : A.SHURIKEN), fire = Tm.judge(fast ? A.SHURIKEN_FAST : A.SHURIKEN, 0);
      let aim = null, locked = false;
      const a = { local: 0, done: false, moveMode: () => 2, abort() {},
        tick(t) {
          if (a.local === 0) {
            if (NEW && skipCd(r, 'Q')) { a.done = true; return; }
            if (qHold()) { rule('q_hold'); b.qCd = Math.max(b.qCd, 8); a.done = true; return; } /* 12-20 Q 아끼기. 리뷰: 8틱 다시 안 고르게(다른 행동 굶김 방지, 쿨 표시 없음) */
            playAnim(fast ? A.SHURIKEN_FAST : A.SHURIKEN); b.qCd = cdSkill('Q'); count('Q'); b.castId.Q = nextCastId(); cdFree('Q');
            castCmd('Q', { aim: null, anim: NAME[fast ? A.SHURIKEN_FAST : A.SHURIKEN], predict, lock, fire, cdTicks: b.qCd, castId: b.castId.Q });
          }
          if (!locked) {
            let c = V(t.x, t.z);
            if (predict) { // 예측 조준: 대상 속도로 앞을 노림(Acts.java:217-220)
              const lead = Math.min(4.0, vlen(b.targetVel) * (distTo(t) / 1.5));
              if (b.targetVel.x * b.targetVel.x + b.targetVel.z * b.targetVel.z > 1e-6) c = vadd(c, vmul(vnorm(b.targetVel), lead));
            }
            aim = c; face(aim, 40, 'Q');
            if (a.local === 0) { const last = out[out.length - 1]; if (last && last.type === 'cast' && last.key === 'Q') last.aim = V(aim.x, aim.z); }
          }
          if (a.local === lock) { locked = true; emit({ type: 'aim', key: 'Q', aim: V(aim.x, aim.z), locked: true, castId: b.castId.Q }); }
          if (a.local === fire) a.done = true;
        } };
      return a;
    }

    // ---- R (Acts.java:258-421) — 연출·이동은 플레이 탭이 하고, AI 는 시전 명령·타이밍 상태만 ----
    function RAct(r, s) {
      const rangeLimit = s.arg, RJ = Tm.judge(A.MARK_VANISH, 0), SJ = RJ - Tm.judge(A.MARK_STRIKE, 0); let tgt = null, struck = false, vanished = false, castSpot = null, rWait = 0;
      const a = { local: 0, done: false, RJ, moveMode: () => 0,
        abort() { b.rLock = 0; if (vanished) { vanished = false; b.vanish = 0; playAnim(0); } },
        tick(t0) {
          const t = tgt || t0;
          if (a.local === 0) {
            tgt = t;
            if (NEW && NA.STALL && (r.active.some(x => x.kind === 'SWAP' && !x.done) || b.bgActs.some(x => x.kind === 'SWAP' && !x.done) || r.active.concat(b.bgActs).some(x => (x.kind === 'Q' || x.kind === 'E') && x.local > 0 && !x.done))) { a.local = -1; a.wait = true; return; }   /* 자리 교환이 끝난 뒤 사거리를 잼 */
            const rLim = rangeLimit > 0 ? Math.min(rangeLimit, NA.R_RANGE) : NEW && NA.STALL ? NA.R_RANGE : Infinity;   /* 게임(Acts.java)과 같은 사거리 규칙 */
            if (NEW && NA.STALL && rWait < 12 && distTo(t) > rLim) { rWait++; r.chasing = true; a.local = -1; a.wait = true; return; }
            if (rWait > 0) r.chasing = false;
            if (distTo(t) > rLim) { r.skipRE = true; r.chasing = true; a.done = true; return; } // R 대기 소모 안 함(Acts.java:285-287)
            if (NEW && skipCd(r, 'R')) { r.chasing = false; a.done = true; return; }
            castSpot = pos();
            b.rCd = cdSkill('R'); count('R'); b.castId.R = nextCastId(); cdFree('R');
            b.rLock = now + 20;
            b.vanish = 2; vanished = true; // 본체는 0~4틱 안 보임(Acts.java:294)
            castCmd('R', { aim: aimOf(t), RJ, SJ, markTicks: 60, cdTicks: b.rCd, castId: b.castId.R });
          }
          if (a.local === 5) b.vanish = 1;                       // Acts.java:330 돌진 시작(보임)
          if (a.local === SJ) playAnim(A.MARK_STRIKE);           // Acts.java:345
          if (a.local === 20) { b.vanish = 0; vanished = false; } /* 12-22 지정 불가 1초(20틱)와 같게: 회피·그물 교환·R2 도 그동안 안 나감 */ // Acts.java:364
          if (a.local === RJ) {                                   // Acts.java:369-377 일격 판정: 도착 자리에서 부채꼴 5.5 안이면 표식(빗나가면 없음)
            const caught = edge(t) <= 5.5 * RK || distTo(t) <= 5.5 * RK + foeR();
            if (caught && t.hp > 0) { b.markTicks = 60; }
            struck = true; emit({ type: 'note', what: 'R_strike', caught });
          }
          if (a.local >= RJ + 3) { if (NEW && !frenzyOn && b.anim === A.MARK_STRIKE) b.anim = 0; a.done = true; } // Acts.java:378. 12-20 궁 멍때림: 일격 뒤 남은 일격 동작(22틱 중 12틱)을 판단 대기로 쓰지 않음(측정: R 뒤 명령 0 12틱)
        } };
      return a;
    }

    // ---- 교환 (Acts.java:424-487) ----
    function SwapAct(r, st) {
      const who = st.mode, move = st.arg; let sh = null, hold = 0;
      function pick(t) { // Acts.java:470-486
        if (who === 'W_SHADOW') return shadowByTag('W'); if (who === 'R_SHADOW') { const q = shadowByTag('R'); return q && !r2Lock(q) ? q : null; }
        if (who === 'W_SHADOW_SAFE') { const q = shadowByTag('W'); return q && !q.hidden && shDist(q, t) >= NA.W2_SAFE_MIN && shDist(q, t) >= distTo(t) + 1.5 ? q : null; }
        if (who === 'DODGE') { for (const z of shadows) if (z.id === dodgeShadowId && !z.swapped && !r2Lock(z) && !z.fading) return z; return null; }
        let best = null;
        if (who === 'FARTHEST') { for (const z of shadows) { if (z.swapped || r2Lock(z) || z.kind === 'DASH' || (z.kind === 'W' && z.hidden) || swappedLocal.has(z.id)) continue; if (!best || shDist(z, t) > shDist(best, t)) best = z; } return best; }
        for (const z of shadows) { if (z.swapped || r2Lock(z) || (z.kind === 'W' && z.hidden) || swappedLocal.has(z.id)) continue; if (!best || shDist(z, t) < shDist(best, t)) best = z; }
        return best;
      }
      const a = { local: 0, done: false, moveMode: () => 0, abort() {},
        tick(t) {
          if (a.local === 0 && hold < 40 && (who === 'W_SHADOW' || who === 'W_SHADOW_SAFE')) { const f = shadowByTag('W'); if (f && f.hidden && !f.fading) { hold++; a.local = -1; a.wait = true; return; } } /* 12-20 사용자: W 그림자가 도착하기 전엔 W2 시작 안 함(게임 Acts.SwapAct 와 같은 규칙) */
          if (a.local === 0 && hold < 40 && who === 'R_SHADOW') { const f = shadowByTag('R'); if (f && r2Lock(f) && !f.fading) { hold++; a.local = -1; a.wait = true; return; } } /* 12-22 R2 열릴 때까지 맡아 둠 */
          if (a.local === 0) {
            sh = pick(t);
            if (!sh || (sh.kind === 'W' && sh.hidden)) { a.done = true; return; }
            // (원본의 "그림자 자리가 8칸 안인데 높이 차·시야 막힘이면 교환 포기"는 평지라 해당 없음)
            playAnim(A.SWAP); count('SWAP');
            const key = (who === 'W_SHADOW' || who === 'W_SHADOW_SAFE') ? 'W2' : who === 'R_SHADOW' ? 'R2' : who === 'DODGE' ? (sh.kind === 'R' ? 'R2' : 'W2') : 'SWAP';
            castCmd(key, { shadowId: sh.id, aim: V(sh.x, sh.z), delay: move, who, anim: 'swap' });
          }
          if (a.local < move) return;
          swappedLocal.add(sh.id);          // 원본: s.swapped = true; b.preferSlash = true (Acts.java:459-460)
          a.done = true;
        } };
      return a;
    }

    // ---- 평타 연속 베기 (Acts.java:490-563) ----
    const NORMAL = [A.ATTACK1, A.ATTACK2, A.STRIKE3, A.STRIKE4], PASSIVES = [A.PASSIVE1, A.PASSIVE2, A.PASSIVE3];
    function rangeFor(an) { return an === A.ATTACK1 ? AA_RANGES[0] : an === A.ATTACK2 ? AA_RANGES[1] : an === A.ATTACK3 ? AA_RANGES[2] : an === A.STRIKE3 ? 4.9 : an === A.STRIKE4 ? 4.4 : 5.0; }
    function halfFor(an) { return an === A.ATTACK1 || an === A.ATTACK2 ? 55 : an === A.STRIKE3 || an === A.STRIKE4 ? 45 : an === A.ATTACK3 ? 20 : 30; }
    function passiveReady(t) { return !!t && t.hp > 0 && t.hp <= t.maxHp * 0.5 && now >= b.passiveNext; } // ZedBoss.java:469-473
    function pickAA(arr, last) { let k = rnd.int(arr.length); if (arr[k] === last) k = (k + 1 + rnd.int(arr.length - 1)) % arr.length; return arr[k]; } // Acts.java:544-548
    function ComboAct(r, arg) {
      const approach = arg === 100, hits = approach ? 1 : arg < 0 ? Math.min(2, -arg) : 2;
      let off = -1, swings = 0, nextStart = 0, curStart = -1, curAnim = 0, endAt = -1, curCrit = false, terminal = false;
      const a = { local: 0, done: false, abort() {},
        // Acts.java:507-512: 판정 틱 근처(-3~+2)와 접근 중 첫 타 전에는 정지, 그 밖엔 옆걸음
        moveMode() { if (approach && off < 0) return 0; const L = approach ? a.local - off : a.local; if (curStart >= 0) { const j = curStart + Tm.judge(curAnim, 0); if (L >= j - 3 && L <= j + 2) return 0; } return 1; },
        tick(t) {
          if (approach && off < 0) {
            if (inAARange(t, AA_RANGES[0])) off = a.local;
            else if (a.local >= 60) { r.noTail = true; a.done = true; return; } // 못 닿으면 뒤 연계를 헛쓰지 않음
            else { chase(t, true); return; }
          }
          const L = approach ? a.local - off : a.local;
          if (curStart >= 0 && L === curStart + Tm.judge(curAnim, 0)) {
            hitSector(t, rangeFor(curAnim), halfFor(curAnim));
            if (terminal || swings >= hits) endAt = L + 4;
          }
          if (endAt >= 0 && L === endAt) { playAnim(0); a.done = true; return; }
          if (swings < hits && endAt < 0 && L === nextStart && (curStart < 0 || !terminal)) {
            let passive = passiveReady(t), crit = rollCrit();
            const lowHp = !!t && t.hp > 0 && t.hp <= t.maxHp * 0.5; // 체력 ≤50% 면 쿨과 무관하게 약자 멸시 동작(Acts.java:530-531)
            let an;
            if (passive || lowHp) { an = pickAA(PASSIVES, b.lastPassiveAnim); b.lastPassiveAnim = an; }
            else if (crit) an = A.ATTACK3;
            else { an = pickAA(NORMAL, b.lastNormalAnim); b.lastNormalAnim = an; }
            if (!inAARange(t, rangeFor(an))) { // 각 타 시작 때 사거리 확인(Acts.java:534-537)
              an = A.ATTACK1; passive = false; crit = false;
              if (!inAARange(t, rangeFor(an))) { if (swings > 0) playAnim(0); a.done = true; return; }
            }
            swings++; curStart = L; curAnim = an; curCrit = crit; terminal = passive || crit || an === A.ATTACK3;
            nextStart = L + Math.max(Tm.cancel(an), Tm.judge(an, 0) + 1);
            playAnim(an); b.cbCd = cdAttack(); count('AA');
            castCmd('AA', { aim: aimOf(t), anim: NAME[an], crit, passive: passive || lowHp, judge: Tm.judge(an, 0), range: rangeFor(an), half: halfFor(an), cdTicks: b.cbCd });
          }
        } };
      return a;
    }
    const rollCrit = () => stats.critChance > 0 && rnd.next() < stats.critChance; // ZedBoss.java:453
    function hitSector(t, range, half) { // Acts.java:549-562 — 판정은 플레이 탭이 함. AI 는 약자 멸시 쿨만 같은 식으로 추적(맞았다고 가정: 사거리 안 + 대상 체력 ≤50%)
      if (edge(t) <= range && t.hp > 0 && t.hp <= t.maxHp * 0.5 && now >= b.passiveNext) b.passiveNext = now + Math.max(1, jround(200 * (1 - hpCdr()))); // ZedBoss.java:474-481
    }

    // ---- 간 보기 (Acts.java:566-603) ----
    function KiteAct(r) {
      const hist = []; const sign = rnd.bool() ? 1 : -1;
      function trigger(t) {
        if (t.slowed) return true;
        if (distTo(t) < 6) return true;
        if (hist.length < 6) return false;
        const p0 = hist[0], p1 = hist[1], p4 = hist[4], p5 = hist[5];
        const net = hyp(p5.x - p0.x, p5.z - p0.z);
        if (net < 0.4) return true;
        const v1 = V(p1.x - p0.x, p1.z - p0.z), v2 = V(p5.x - p4.x, p5.z - p4.z);
        if (vlen(v1) < 0.05 || vlen(v2) < 0.05) return false;
        return net >= 1.0 && vdot(vnorm(v1), vnorm(v2)) > Math.cos(15 * D2R);
      }
      const a = { local: 0, done: false, moveMode: () => 0, abort() {},
        tick(t) {
          if (a.local === 0) playAnim(0);
          hist.push(V(t.x, t.z)); while (hist.length > 6) hist.shift();
          face(t, 20, 'kite'); b.moveFree = true;
          if (a.local % 4 === 0) {
            const off = V(b.x - t.x, b.z - t.z), d = vlen(off), ang = Math.atan2(off.z, off.x) + 0.35 * sign, rr = Math.max(8, Math.min(12, d));
            const p = ground(t.x + Math.cos(ang) * rr, t.z + Math.sin(ang) * rr);
            if (p) moveTowards(p, MOD_WALK, { why: 'kite' });
          }
          if (a.local >= 15 && (a.local >= 45 || trigger(t))) { r.pending.push(QAct(r, true, true)); a.done = true; }
        } };
      return a;
    }

    // ================================================================== 이동 (ZedBoss.java:846-888)
    // ---- 12-20 사용자 습관(무빙·거리 유지) ----
    let jitPaused = false, jitSeen = -9, jitNear = false, habOn = false, habUntil = 0, habSk = -999, habPq = 0, habPe = 0, habKind = 1, habKindT = 0;
    function habit() {
      if (b.qCd > habPq || b.eCd > habPe) habSk = now; habPq = b.qCd; habPe = b.eCd;   /* 방금 Q·E 를 씀 → 잠깐 물러나는 습관 */
      if (now >= habUntil) { const c = typeof opts.stick === 'function' ? opts.stick() : opts.stick; habOn = rnd.next() < NA.HABIT_P * (c ? NA.HABIT_CONQ : 1); habUntil = now + 40 + rnd.int(41); }
      return NEW && habOn;
    }
    const isStk = () => !!(typeof opts.stick === 'function' ? opts.stick() : opts.stick);
    let clT0 = -1, clLim = 0, brkUntil = 0, pokeUntil = 0, brkStuck = 0;
    const qPick = a => { const i = rnd.int(a.length - 1); return Math.round(a[i] + rnd.next() * (a[i + 1] - a[i])); };
    function hitRun(t, n, stk) {
      if (!NA.HITRUN || stk) { clT0 = -1; brkUntil = 0; return; }
      if (brkUntil > n + 200) { brkUntil = 0; pokeUntil = 0; clT0 = -1; }   /* 새 판·틱 되감김 */
      const d = distTo(t);
      if (d > 8.5) { clT0 = -1; brkStuck = n; return; }
      if (n < brkUntil) { if (d > 3.5) brkStuck = n; else if (n - brkStuck > 30) { brkUntil = pokeUntil = noBrawlUntil = 0; rule('brk_cornered'); } return; }   /* 1.5초 넘게 못 떼어 내면 맞받아 침 */
      brkStuck = n; if (d >= NA.CLOSE) return;
      if (clT0 < 0 || clT0 > n) { clT0 = n; clLim = qPick(NA.STAY_T); return; }
      if (n - clT0 < clLim || b.runner || b.vanish !== 0) return;
      brkUntil = n + qPick(NA.AWAY_T); noBrawlUntil = Math.max(noBrawlUntil, brkUntil); habOn = true; habUntil = brkUntil; habSk = n; jitNext = 0; jitPaused = true; clT0 = -1; rule('hit_run');
    }
    function holdT() { const i = rnd.int(NA.HOLD_T.length - 1), a = NA.HOLD_T[i], c = NA.HOLD_T[i + 1]; return Math.round(a + rnd.next() * (c - a)); }
    function habitW(d) {
      const k = (b.wCd <= 0 ? 'W' : 'w') + (b.eCd <= 0 ? 'E' : 'e') + (b.qCd <= 0 ? 'Q' : 'q'), w = NA.HABIT_W[k].slice(), x = clamp((d - NA.HABIT_D) / 5, -1, 1);
      if (x > 0) { w[0] += NA.HABIT_K * x; w[2] *= 1 - 0.8 * x; } else { w[2] -= NA.HABIT_K * x; w[0] *= 1 + 0.8 * x; }   /* 좋아하는 거리로 되돌아가기 */
      if (now - habSk < NA.HABIT_BACK_T) w[2] += NA.HABIT_BACK;
      const sm = w[0] + w[1] + w[2]; return [w[0] / sm, w[1] / sm, w[2] / sm];
    }
    function nearStepLeft() { const r = b.runner; if (!r) return false; for (let i = r.next; i < r.def.steps.length; i++) { const k = r.def.steps[i].kind; if (k === 'E' || k === 'COMBO' || k === 'R') return true; } return r.pending.length > 0 || r.active.some(a => a.kind === 'E' || a.kind === 'COMBO'); }
    function castMove(t, md) { // ZedBoss.castMove: 시전·콤보 중 이동(옆걸음 + md 2 면 거리 조절)
      if (b.anim === 0) face(t, 25, 'castMove');
      if (now >= castUntil) { if (rnd.next() < 0.6) castSign = -castSign; castUntil = now + 20 + rnd.int(21); }
      const d = distTo(t), off = V(b.x - t.x, b.z - t.z);
      if (off.x * off.x + off.z * off.z < 1e-4) return;
      const away = vnorm(off), side = V(-away.z, away.x);
      let dir = vmul(side, castSign);
      if (md === 2 && d > 4.0 && mode !== 'KITE') dir = vadd(vmul(away, -1), vmul(dir, 0.4));
      else if (md === 2 && d < 2.2) dir = vadd(away, vmul(dir, 0.4));
      if (habit() && md === 2 && d > 4.0 && mode !== 'KITE' && P.netPhase === 'NONE' && !frenzyOn && !nearStepLeft()) { /* 붙어야 하는 단계(E·평타)가 안 남았으면 무조건 접근 대신 사용자 습관 */
        if (now >= habKindT) { const w = habitW(d), r = rnd.next() * (w[0] + w[1] + w[2]); habKind = r < w[0] ? 0 : r < w[0] + w[1] ? 1 : 2; habKindT = now + holdT(); }
        dir = habKind === 1 ? vmul(side, castSign) : vadd(vmul(away, habKind === 0 ? -1 : 1), vmul(side, castSign * 0.4)); rule('habit_cast');
      }
      dir = vnorm(dir);
      const end = march(pos(), vadd(pos(), vmul(dir, 2.5)));
      if (vlen(vsub(end, pos())) < 1.0) { castSign = -castSign; castUntil = now + 20 + rnd.int(21); dir = vmul(dir, -1); }
      const m = capMod(MOD_RUN), tier = tierOf(m); if (!mvOk(V(b.x + dir.x * 2.5, b.z + dir.z * 2.5), tier, 'castMove')) return; stopped = false;
      emit({ type: 'move', x: b.x + dir.x * 2.5, z: b.z + dir.z * 2.5, tier, speed: TIER_SPEED[tier], mod: m, strafe: true, face: V(t.x, t.z), why: 'castMove' });
    }
    function chase(t, forceRun) { // ZedBoss.java:869-882
      const d = distTo(t);
      face(t, 25, 'chase'); b.moveFree = true;
      if (d <= 3.0) { freeze(); return; }
      const mod = capMod(d > SPRINT_DIST ? MOD_SPRINT : d > HOME_DIST ? MOD_HOMEGUARD : MOD_RUN);
      const tier = tierOf(mod); if (!mvOk(V(t.x, t.z), tier, 'chase')) return; stopped = false;
      emit({ type: 'move', x: t.x, z: t.z, tier, speed: TIER_SPEED[tier], mod, face: V(t.x, t.z), why: 'chase' });
    }

    // ================================================================== ZedAi (entity/ZedAi.java)
    function set(s, why) { if (s === S) return; log('AI ' + S + '->' + s + ' ' + why + ' d=' + (F ? distTo(F).toFixed(1) : -1)); S = s; } // :95-99
    function onStart(name) { // :105-110
      if (NEW) return;
      if (S === 'DISENGAGE') return;
      if (POKE.has(name)) set('HARASS', name); else if (ENGAGE.has(name)) set('ENGAGE', name);
    }
    function onFinish(def) { // :113-119 (r_r2 줄은 의도적으로 뺌)
      const t = F;
      if (NEW && !isStk() && (def.name === 'wrwqe' || def.name === 'ml_out')) { pokeUntil = brkUntil = now + NA.POKE_T; brkStuck = now; noBrawlUntil = Math.max(noBrawlUntil, brkUntil); habOn = true; habUntil = brkUntil; jitNext = 0; clT0 = -1; rule('far_poke'); }
      if (NEW) { if (ENGAGE.has(def.name)) entryAt = now + NA.ENTRY_FALLBACK[di()] + rnd.int(NA.ENTRY_FALLBACK_RAND + 1); return; }
      if (S === 'ENGAGE' && t) { if (brawlOn(t, now) || mode === 'KITE') { refreshEntry(now); set('NEUTRAL', mode === 'KITE' ? 'kite_continue' : 'brawl_continue'); } else startDisengage(t); }
      else if (def.name === 'swap_out') endDisengage('swap_done');
    }
    function reset() { // :102
      pendingSwap = false; S = 'NEUTRAL'; pokeAt = -1; entryAt = -1; retreatMode = false; faceTo = null; closeSince = -1; brawlSince = -1; noBrawlUntil = 0; lastPokeAA = false; aaDisengage = false; mode = 'NONE'; probeCommit = false;
    }
    function updateMode(n) { // :73-81
      const m = n - b.lastMeleeAt <= REACT_WINDOW, r = n - b.lastRangedAt <= REACT_WINDOW;
      const nm = m && r ? (b.lastMeleeAt >= b.lastRangedAt ? 'KITE' : 'PROBE') : m ? 'KITE' : r ? 'PROBE' : 'NONE';
      if (nm === mode) return;
      mode = nm;
      if (nm === 'KITE') kiteCount++;
      if (nm === 'PROBE') { probeCount++; probeCommit = false; probeAt = n + 30 + rnd.int(46); }
      log('AI mode ' + nm + ' kite#=' + kiteCount + ' probe#=' + probeCount);
    }
    function refreshEntry(n) { lockUntil = n + LOCK_MIN + rnd.int(LOCK_RANGE); entryAt = lockUntil + ENTRY_MIN[di()] + rnd.int(ENTRY_MAX[di()] - ENTRY_MIN[di()] + 1); } // :83-86
    function startDisengage(t) { // :162-169
      set('DISENGAGE', 'combo_end'); retreatMode = true; disengageUntil = now + 90;
      pendingSwap = farShadow(t) !== null;
    }
    function trySwapOut(t) { // :171-177
      const far = farShadow(t); if (!far) return;
      startRunner(COMBOS['swap_out'], false); if (b.runner) b.runner.noChase = true;
    }
    function endDisengage(why) { // :179-190
      pendingSwap = false; set('NEUTRAL', why);
      const n = now;
      if (aaDisengage) aaDisengage = false;
      else { lockUntil = n + LOCK_MIN + rnd.int(LOCK_RANGE); entryAt = lockUntil + ENTRY_MIN[di()] + rnd.int(ENTRY_MAX[di()] - ENTRY_MIN[di()] + 1); }
      pokeAt = -1; closeSince = -1;
    }
    function aiTick(t, canAct) { // :194-217
      const n = now; canActNow = canAct;
      updateMode(n);
      if (entryAt < 0) entryAt = n + ENTRY_MIN[di()] + rnd.int(ENTRY_MAX[di()] - ENTRY_MIN[di()] + 1);
      // (R2 최우선 줄 = tryR2 는 의도적으로 뺌)
      const d = hyp(t.x - b.x, t.z - b.z);
      if (inAARange(t, AA_RANGE)) { if (closeSince < 0) closeSince = n; } else closeSince = -1;
      if (S === 'DISENGAGE') {
        if (pendingSwap && !b.runner && b.anim === 0) { pendingSwap = false; trySwapOut(t); }
        if (canAct && mode === 'KITE' && !b.runner && b.anim === 0 && kiteSkill(t, d)) return;
        if (!b.runner && (n >= disengageUntil || (!pendingSwap && d >= BAND_MID))) endDisengage('reached_band');
      } else if (canAct) {
        if (S === 'HARASS') {
          if (lastPokeAA) { lastPokeAA = false; set('DISENGAGE', 'aa_done'); aaDisengage = true; retreatMode = true; pendingSwap = false; disengageUntil = n + (mode === 'KITE' ? 12 : 70); aiMove(t, d, n); return; }
          set('NEUTRAL', 'poke_done');
        }
        if (decide(t, d, n)) return;
      }
      aiMove(t, d, n);
    }
    function brawlOn(t, n) { // :220-226 (세로 조건은 평지라 항상 참)
      if (lowHealth() || n < noBrawlUntil) return false;
      if (mode === 'KITE' || (mode === 'PROBE' && !probeCommit)) return false;
      return hyp(t.x - b.x, t.z - b.z) <= BRAWL_D;
    }
    function brawlAct(t, d, n) { // :229-244
      if (brawlSince < 0) brawlSince = n;
      if (!NEW && n - brawlSince >= BRAWL_FLEE_AFTER && n >= nextFleeRoll) {
        nextFleeRoll = n + 40;
        if (rnd.next() < 0.2) { noBrawlUntil = n + 140; brawlSince = -1; startDisengage(t); return false; }
      }
      const aa = b.cbCd <= 0 && inAARange(t, AA_RANGE), e = b.eCd <= 0 && edgeDist3(t) <= 6.0, q = b.qCd <= 0; // sees = 평지라 참
      if (!aa && !e && !q) return false;
      const wa = aa ? 0.5 : 0, we = e ? 0.3 : 0, wq = q ? 0.2 : 0, r = rnd.next() * (wa + we + wq);
      const pick = r < wa ? (rnd.next() < AA2_CHANCE[di()] ? 'aa2_brawl' : 'aa1_brawl') : r < wa + we ? 'e_brawl' : 'q_brawl';
      log('AI brawl ' + pick); start(pick); return true;
    }
    function decide(t, d, n) { // :246-287
      if (b.anim !== 0) return false;
      // 페인트(:249-258)
      if (!b.runner && n - b.lastMeleeAt <= 20 && b.lastMeleeAt !== feintRolled && d <= 4.0) {
        feintRolled = b.lastMeleeAt;
        const far = farShadow(t);
        if (far && shDist(far, t) >= 5 && rnd.next() < 0.6) {
          feintCount++; log('AI feint_swap d=' + shDist(far, t).toFixed(1));
          startRunner(COMBOS['feint_swap'], false);
          if (b.runner) { b.runner.noChase = true; return true; }
        }
      }
      const stuck = closeSince >= 0 && n - closeSince >= (mode === 'KITE' ? 2 : CLOSE_GRACE[di()]);
      const brawl = brawlOn(t, n);
      if (!brawl) brawlSince = -1;
      if (!brawl && b.cbCd <= 0 && stuck) { start(rnd.next() < AA2_CHANCE[di()] ? 'aa2_poke' : 'aa1_poke'); return true; }
      if (!brawl && mode !== 'KITE' && b.eCd <= 0 && edgeDist3(t) <= 5.0) { start('e_fast'); return true; }
      if (mode === 'KITE' && kiteSkill(t, d)) return true;
      if (mode === 'PROBE' && !probeCommit && n >= probeAt) probeCommit = true;
      const probeRush = mode === 'PROBE' && probeCommit && d >= BRAWL_D && (b.wCd <= 0 || isUltReady());
      if (probeRush || (n >= lockUntil && (mode !== 'KITE' || isUltReady()) && entryOk(t, n))) {
        let pick = chooseEngage(t);
        if (pick !== null && !ULT_PICKS.has(pick) && b.wCd <= 0 && b.eCd <= 0 && b.qCd <= 0 && d < 40 && rnd.next() < 0.5) pick = 'aa_w_trade';
        if (pick !== null) { log('AI entry pick=' + pick); start(pick); return true; }
      }
      if (brawl && brawlAct(t, d, n)) return true;
      if (brawl) return false;
      // Q 견제(:278-285)
      if (b.qCd <= 0 && d >= 4 * RK && d - vlen(b.targetVel) * 25 >= 4 * RK && d <= 19 * RK) {
        if (pokeAt < 0) pokeAt = n + rnd.int(POKE_HESITATE[di()] + 1);
        if (n >= pokeAt) { pokeAt = -1; start(b.wCd <= 0 && rnd.next() < WQ_CHANCE[di()] ? 'wq_poke' : 'q_poke'); return true; }
      } else pokeAt = -1;
      return false;
    }
    function kiteSkill(t, d) { // :289-293
      if (b.qCd <= 0 && d >= 2.5 * RK && d <= 12 * RK) { start('q_poke'); return true; }
      if (b.eCd <= 0 && edgeDist3(t) <= 6.0) { start('e_fast'); return true; }
      return false;
    }
    function start(name) { lastPokeAA = POKE.has(name) && name.startsWith('aa'); startRunner(COMBOS[name], false); } // :295
    function entryOk(t, n) { // :297-304
      const ult = isUltReady();
      if (!(ult || b.wCd <= 0)) return false;
      const allReady = b.wCd <= 0 && b.eCd <= 0 && b.qCd <= 0;
      const low = t.hp <= t.maxHp * LOW_HP, slow = !!t.slowed;
      return ((allReady || ult) && (low || slow)) || n >= entryAt;
    }
    // ZedBoss.chooseEngage (:923-958) — 진입 연계 선택(궁극기 > 기본 연계 가중치)
    function chooseEngage(t) {
      const d = hyp(t.x - b.x, t.z - b.z);
      if (isUltReady() && d < 64) {
        let pick;
        const wr = NEW && !isStk() ? 'wrwqe' : 'wrqwere_aa';   /* 정복자는 끝까지 붙는 옛 연계 */
        if (!b.ultFirstDone) pick = d >= 12 * RK ? 'wwreq' : wr;
        else if (d >= 12 * RK) pick = 'wwreq'; /* 12-19 리뷰: 사거리 0.55배 */
        else { const order = ['r_weq', 'r_qe_ww_e', wr]; const i = order.indexOf(b.lastUlt); pick = order[i < 0 ? rnd.int(order.length) : (i + 1) % order.length]; }
        return pick;
      }
      if (b.wCd <= 0 && d < 40) {
        const last = b.history.length === 0 ? '' : b.history[b.history.length - 1];
        const retreating = (b.targetVel.x * b.targetVel.x + b.targetVel.z * b.targetVel.z) > 0.0004 && vdot(b.targetVel, V(t.x - b.x, t.z - b.z)) > 0;
        const wWw = (d >= 8 * RK || (retreating && d > 5 * RK)) ? 5 : 2;
        const wWq = (d >= 5 * RK && d <= W_MAX) ? 5 : 2.5;
        const wFast = (d < 5 || last === 'we_q') ? 4 : 2.5;
        const w = [wWq, wFast, wWw], names = ['we_q', 'weq_fast', 'wwqe'];
        let sameRun = 0; for (let i = b.history.length - 1; i >= 0 && b.history[i] === last; i--) sameRun++;
        for (let i = 0; i < 3; i++) if (names[i] === last && sameRun >= 2) w[i] = 0;
        const sum = w[0] + w[1] + w[2], r = rnd.next() * sum;
        return names[r < w[0] ? 0 : r < w[0] + w[1] ? 1 : 2];
      }
      return null;
    }
    // :309-317 move — 몸 방향은 매 틱(faceTo 또는 대상), 이동 목표는 REACT 틱마다 다시 계산
    function aiMove(t, d, n) {
      const tp = V(t.x, t.z);
      if (n >= nextReact) { nextReact = n + REACT[di()]; recompute(t, d, n, pos(), tp); }
      if (b.anim === 0 || !b.runner) face(faceTo ? faceTo : tp, 30, 'ai');
    }
    const pickMod = need => (need <= SPD_WALK ? 0 : need <= SPD_RUN ? 1 : need <= SPD_HOME ? 2 : 3);       // :319
    const modOf = k => (k === 0 ? MOD_WALK : k === 1 ? MOD_RUN : k === 2 ? MOD_HOMEGUARD : MOD_SPRINT);       // :320
    function cornerAct(t) { // :323-330 구석에 몰려 물러날 곳이 없을 때: 평타 > E > 대상 반대쪽으로 W 후 교환
      if (!canActNow || b.anim !== 0 || b.runner) return false;
      if (b.cbCd <= 0 && inAARange(t, AA_RANGE)) { start('aa1_poke'); return true; }
      if (b.eCd <= 0 && edgeDist3(t) <= 6.0) { start('e_fast'); return true; }
      if (b.wCd <= 0) { start('w_escape'); return true; }
      return false;
    }
    function strafeMove(t, p, side) { // :437-445
      for (let i = 0; i < 2; i++) {
        const end = march(p, vadd(p, vmul(side, strafeSign * 3)));
        if (vlen(vsub(end, p)) >= 1.0) { moveTowards(end, MOD_WALK, { why: 'strafe' }); return; }
        strafeSign = -strafeSign;
      }
      moveTowards(V(t.x, t.z), MOD_WALK, { why: 'strafe_fallback' });
    }
    function recompute(t, d, n, p, tp) { // :331-435
      let away = vsub(p, tp); const len = vlen(away);
      away = len < 1e-3 ? V(-Math.sin((b.yaw + 180) * D2R), Math.cos((b.yaw + 180) * D2R)) : vmul(away, 1 / len);
      const side = V(-away.z, away.x);
      if (n >= strafeUntil) { if (rnd.next() < 0.6) strafeSign = -strafeSign; strafeUntil = n + 20 + rnd.int(21); }
      // 거리는 수평 기준, 평지라 vertClose 항상 참
      const tv = b.targetVel, ts = vlen(tv);
      const closing = ts > 1e-4 ? vdot(tv, vmul(away, -1)) : 0;
      const dEff = d - Math.max(0, closing) * LOOKAHEAD;
      const tpp = vadd(tp, ts > 1e-4 ? vmul(tv, Math.min(10, 6 / ts)) : V(0, 0));
      const hard = S === 'DISENGAGE' || (d < HARD);
      if (S !== 'DISENGAGE' && mode !== 'NONE' && !brawlOn(t, n)) { // 반응 모드 이동(속도는 capMod 상한)
        retreatMode = false; faceTo = tp;
        const kite = mode === 'KITE', lo = kite ? AA_RANGE + 1.0 : PROBE_LO, hi = kite ? KITE_HI : PROBE_HI, commit = !kite && probeCommit;
        if (commit || d > hi) {
          const want = vadd(vadd(tp, vmul(away, commit ? 3.0 : (lo + hi) / 2)), vmul(side, strafeSign * 1.0));
          const pp = ground(want.x, want.z);
          if (pp) moveTowards(pp, MOD_RUN, { why: 'mode_' + mode }); else chase(t, false);
          return;
        }
        if (d < lo) {
          let best = null, bs = -1e9;
          for (const deg of [0, 35, -35, 70, -70]) {
            const a = deg * D2R, dir = vrot(away, a), end = march(p, vadd(p, vmul(dir, 6))), run = vlen(vsub(end, p));
            if (run < 2.0) continue;
            const sc = Math.cos(a) * 2 + run * 0.15 + (Math.sign(deg) === strafeSign ? 0.8 : 0);
            if (sc > bs) { bs = sc; best = end; }
          }
          if (!best) { if (!cornerAct(t)) strafeMove(t, p, side); return; }
          moveTowards(best, MOD_RUN, { why: 'mode_back' });
          return;
        }
        strafeMove(t, p, side); return;
      }
      if (S !== 'DISENGAGE' && brawlOn(t, n)) { // 근접 교전: 물러나지 않고 붙어서 좌우로
        retreatMode = false; faceTo = tp;
        if (d > 3.0) { chase(t, false); return; }
        strafeMove(t, p, side); return;
      }
      if (hard || dEff < BAND_LO + 1.5) retreatMode = true;
      else if (d >= BAND_MID + 0.5 && dEff >= BAND_MID + 0.5) retreatMode = false;
      faceTo = tp;
      if (dEff > BAND_HI && d > BAND_HI && S !== 'DISENGAGE') { // 따라붙음
        retreatMode = false;
        const want = vadd(vadd(tp, vmul(away, BAND_MID)), vmul(side, strafeSign * 1.5));
        const pp = ground(want.x, want.z);
        const mod = d > BAND_HI + 8 ? MOD_SPRINT : modOf(Math.max(1, pickMod(ts * 1.15)));
        if (pp) moveTowards(pp, mod, { why: 'follow' }); else chase(t, false);
        return;
      }
      if (retreatMode) { // 물러남(비스듬히). 목표는 띠 중앙보다 약간 바깥(BAND_MID+1)
        let best = null, bestScore = -1e9, bestDir = away;
        const narrow = [0, 35, -35], wide = [0, 35, -35, 70, -70, 105, -105];
        for (const degs of (d < BAND_MID - 0.5 ? [narrow, wide] : [wide])) {
          for (const deg of degs) {
            const a = deg * D2R, dir = vrot(away, a), end = march(p, vadd(p, vmul(dir, 9))), run = vlen(vsub(end, p));
            if (run < 2.0) continue;
            const score = -Math.abs(hyp(end.x - tpp.x, end.z - tpp.z) - (BAND_MID + 1)) + run * 0.15 + Math.cos(a) * 2 + (Math.sign(deg) === strafeSign ? 0.8 : 0);
            if (score > bestScore) { bestScore = score; best = end; bestDir = dir; }
          }
          if (best) break;
        }
        if (!best) { if (!cornerAct(t)) strafeMove(t, p, side); return; }
        let k = Math.max(pickMod(ts * 1.2), dEff < BAND_MID ? 1 : 0);
        if (hard || dEff < BAND_LO - 1) k = 3; else if (dEff < BAND_LO) k = Math.max(k, 1);
        const mod = modOf(k);
        if (mod >= MOD_RUN) faceTo = vadd(p, vmul(bestDir, 5)); // 달릴 땐 가는 쪽을 봄(:422 — 이동 명령보다 먼저 faceTo 를 정해 명령에 담음)
        moveTowards(best, mod, { why: 'retreat' });
        return;
      }
      for (let tries = 0; tries < 2; tries++) { // 띠 안: 좌우 스트레이프(:427-435)
        const r = Math.max(-2, Math.min(2, BAND_MID - d));
        const want = vadd(p, vadd(vmul(side, strafeSign * 5), vmul(away, r)));
        const end = march(p, want);
        if (vlen(vsub(end, p)) >= 1.5) { moveTowards(end, MOD_WALK, { why: 'band' }); return; }
        strafeSign = -strafeSign; strafeUntil = n + 20 + rnd.int(21);
      }
      if (!cornerAct(t)) strafeMove(t, p, side);
    }

    // ================================================================== 패턴 (entity/ZedPatterns.java): 회피 주기·그림자 그물
    const arrived = () => { let n = 0; for (const s of shadows) if (!s.hidden && !s.fading) n++; return n; }; // :176
    function patternsActive() { return P.evading || P.netPhase !== 'NONE'; }
    function patternsAbortAll() { P.evading = false; P.netPhase = 'NONE'; P.pendingDodge = false; P.pendingSwap = false; if (b.runner) { runnerAbort(b.runner); b.runner = null; } bgAbort(); } // :323-326
    function patternsTick(t) { // :61-88 (시연 모드 제외). true 면 이 틱 AI 를 건너뜀
      if (!t) { P.combatStart = -1; if (patternsActive()) patternsAbortAll(); return false; }
      if (P.combatStart < 0) { P.combatStart = now; P.evadeNext = now + pc.evadeFirst; }
      if (P.netPhase !== 'NONE') return tickNet(t);
      if (P.evading) return tickEvade(t);
      const idle = b.vanish === 0 && b.markTicks <= 0 && !frenzyOn; // !marking, recall 없음
      if (idle) {
        if (pc.netEnabled) {
          if (hpRatio() >= pc.netHp) P.netSeen = false;
          else {
            if (!P.netSeen) { P.netSeen = true; P.netNext = now; }
            if (now >= P.netNext && (!b.runner || !b.runner.def.ultimate)) { startNet(t); return true; }
          }
        }
        if (pc.evadeEnabled && now >= P.evadeNext && !b.runner) { startEvade(); return true; }
      }
      return false;
    }
    function startEvade() { // :120-126
      if (b.runner) { runnerAbort(b.runner); b.runner = null; }
      bgAbort();
      P.evading = true; P.evadeEnd = now + pc.evadeMax; P.qeSent = false; P.evadeDodges = 0; P.pendingDodge = false;
      b.wCd = 0; emit({ type: 'cd', key: 'W', ticks: 0 });
      log('PATTERN evade start hp=' + hpRatio().toFixed(2));
    }
    function endEvade(why) { P.evading = false; P.pendingDodge = false; P.evadeNext = now + pc.evadeInterval; log('PATTERN evade end ' + why + ' dodges=' + P.evadeDodges); } // :128-133
    function tickEvade(t) { // :135-154
      b.wCd = 0;
      if (b.runner) return false;
      if (P.qeSent) { endEvade('동시 QE'); return false; }
      if (now >= P.evadeEnd) { endEvade('시간'); return false; }
      face(t, 60, 'evade'); if (!NEW) freeze();
      if (arrived() >= pc.evadeQeShadows) { P.qeSent = true; P.qeTotal++; log('PATTERN evade QE shadows=' + arrived()); startRunner(QE_PATTERN('evade_qe'), true); return false; }
      if (NEW) { // §5: 가만히 있지 않고 잔무빙 + 상대 둘레 원운동 + Q 견제(위협 회피는 dodgeTick 이 먼저)
        const d = distTo(t);
        if (b.qCd <= 0 && d >= NA.ORBIT_Q_D_LO && d <= NA.ORBIT_Q_D_HI) { rule('evade_q'); startRunner(COMBOS.q_poke, false); return false; }
        if (now >= dodgeHold) orbitMove(t, d, now);
        return true;
      }
      if (P.pendingDodge) { P.pendingDodge = false; if (now - P.lastDodge >= 1) dodge(t, P.pendingDir, P.pendingEnd); P.pendingEnd = null; }
      else if (now - P.lastDodge >= pc.evadeMinGap) { const d = threat(); if (d) dodge(t, d, null); }
      return true;
    }
    // ZedPatterns.java:163-174 — 제드 쪽으로 오고 있고 lookahead 틱 안에 히트박스(폭 1.6 + 0.4 여유)에 닿을 투사체가 있으면 그 진행 방향(여럿이면 합)
    function segHitsBox(a, e, hw) { // 2D 선분-정사각형(중심 = 제드)
      const minX = b.x - hw, maxX = b.x + hw, minZ = b.z - hw, maxZ = b.z + hw;
      if (a.x >= minX && a.x <= maxX && a.z >= minZ && a.z <= maxZ) return true;
      let t0 = 0, t1 = 1; const dx = e.x - a.x, dz = e.z - a.z;
      for (const [p, q, lo, hi] of [[a.x, dx, minX, maxX], [a.z, dz, minZ, maxZ]]) {
        if (Math.abs(q) < 1e-12) { if (p < lo || p > hi) return false; }
        else { let u0 = (lo - p) / q, u1 = (hi - p) / q; if (u0 > u1) { const tmp = u0; u0 = u1; u1 = tmp; } t0 = Math.max(t0, u0); t1 = Math.min(t1, u1); if (t0 > t1) return false; }
      }
      return true;
    }
    function threat() {
      let sum = null; const la = pc.evadeLookahead;
      for (const p of (F && F.projectiles) || []) {
        if (p.shuriken) continue; // 원본: RazorShuriken 제외
        const v = V(p.vx, p.vz); if (v.x * v.x + v.z * v.z < 0.0025) continue;
        const a = V(p.x, p.z), e = vadd(a, vmul(v, la));
        if (segHitsBox(a, e, 0.8 + 0.4)) sum = sum ? vadd(sum, v) : v;
      }
      return sum;
    }
    function dodgeEnd(t, dir) { // :180-194
      const from = pos(); let d = dir;
      if (d.x * d.x + d.z * d.z < 1e-4 && t) d = V(t.x - from.x, t.z - from.z);
      if (d.x * d.x + d.z * d.z < 1e-4) d = V(0, 1);
      d = vnorm(d); const perp = V(-d.z, d.x); let sign = rnd.bool() ? 1 : -1, end = null;
      for (let k = 0; k < 2 && !end; k++, sign = -sign) { const e = march(from, vadd(from, vmul(perp, sign * pc.evadeDist))); if (vlen(vsub(e, from)) >= 2.0) end = e; }
      return end;
    }
    function dodge(t, dir, preset) { // :196-212
      const from = pos(), end = preset || dodgeEnd(t, dir);
      P.lastDodge = now;
      if (!end) return false;
      b.counts.W = (b.counts.W || 0) + 1; P.evadeDodges++; P.dodgesTotal++;
      if (b.anim === 0 || isAA(b.anim)) playAnim(A.SHADOW_FAST);
      emit({ type: 'dodge', from, to: end, life: 105, anim: 'shadow_cast_fast', face: V(t.x, t.z) });
      return true;
    }
    function startNet(t) { // :226-254
      if (b.runner) { runnerAbort(b.runner); b.runner = null; }
      bgAbort();
      P.evading = false; P.pendingDodge = false; P.pendingSwap = false;
      P.netPhase = 'FLY'; P.netStart = now; P.netPhaseAt = now; P.netSwaps = 0; P.netCount++;
      b.qCd = 0; b.eCd = 0; // 12-18 사용자: 그물 패턴이 되면 Q·E 쿨타임을 한 번 초기화(게임과 같게)
      const c = V(t.x, t.z);
      let look = t.yaw !== undefined ? V(-Math.sin(t.yaw * D2R), Math.cos(t.yaw * D2R)) : V(c.x - b.x, c.z - b.z);
      if (look.x * look.x + look.z * look.z < 1e-4) look = V(c.x - b.x, c.z - b.z);
      if (look.x * look.x + look.z * look.z < 1e-4) look = V(0, 1);
      const a0 = Math.atan2(look.z, look.x), fly = pc.netFly, life = pc.netGuard + fly + 40, r = pc.netRadius, vs = [];
      for (let k = 0; k < 6; k++) {
        const a = a0 + 60 * k * D2R, dest = V(c.x + Math.cos(a) * r, c.z + Math.sin(a) * r), end = march(c, dest);
        vs.push({ from: V(c.x, c.z), to: end, speed: Math.max(0.3, vlen(vsub(end, c)) / fly), life });
      }
      playAnim(A.SHADOW_FAST);
      emit({ type: 'net', center: c, fadeExisting: true, shadows: vs, life, anim: 'shadow_cast_fast' });
      log('PATTERN net start hp=' + hpRatio().toFixed(2));
    }
    function endNet(why) { P.netPhase = 'NONE'; P.pendingSwap = false; P.netNext = now + pc.netInterval; log('PATTERN net end ' + why + ' swaps=' + P.netSwaps); } // :256-261
    function tickNet(t) { // :263-290
      const el = now - P.netStart;
      if (el >= pc.netGuard) { endNet('시간'); return false; }
      if (P.pendingSwap) { P.pendingSwap = false; netSwap(t); }
      if (el > pc.netFly + 10 && shadows.length === 0) { endNet('그림자 소진'); return false; }
      if (P.netPhase === 'FLY') {
        face(t, 90, 'net'); freeze();
        let landed = true; for (const s of shadows) if (s.hidden) landed = false;
        if (landed || now - P.netPhaseAt > pc.netFly + 8) { P.netPhase = 'QE'; P.netPhaseAt = now; log('PATTERN net QE shadows=' + arrived()); startRunner(QE_PATTERN('net_qe'), true); return false; }
        return true;
      }
      if (P.netPhase === 'QE') { if (b.runner) return false; P.netPhase = 'GUARD'; P.netPhaseAt = now; return true; }
      return netFight(t); /* 12-19 사용자 "6각형 패턴에서 본체가 가만히 서 있지 말고 공격, 쿨 되는 대로 Q·E" */
    }
    function netFight(t) { /* 그물 흘리기 단계: 맞으면 그림자로 옮기는 규칙(pendingSwap)은 그대로, 그 사이 본체가 싸움 */
      if (b.runner) return false;
      const d = distTo(t);
      if (b.eCd <= 0 && edgeDist3(t) <= 5.5) { startRunner(COMBOS.e_brawl, false); return false; }
      if (b.qCd <= 0 && d >= 2 * RK && d <= 13 * RK) { startRunner(COMBOS.q_brawl, false); return false; }
      if (b.cbCd <= 0 && d <= AA_RANGE + 0.5 && (b.anim === 0 || isAA(b.anim))) { startRunner(COMBOS.aa1_brawl, false); return false; }
      if (d > AA_RANGE) { face(V(t.x, t.z), 25, 'net'); moveTowards(V(t.x, t.z), MOD_RUN, { why: 'net_in' }); } else { face(t, 60, 'net'); freeze(); }
      return true;
    }
    function netSwap(t) { // :293-315 — 대상이 바라보는 방향으로 가장 먼 도착한 그림자와 자리 교환, 그 그림자는 사라짐
      const look = t.yaw !== undefined ? V(-Math.sin(t.yaw * D2R), Math.cos(t.yaw * D2R)) : V(0, 1);
      let best = null, bd = -Infinity;
      for (const s of shadows) { if (s.hidden || s.fading) continue; const d = (s.x - t.x) * look.x + (s.z - t.z) * look.z; if (d > bd) { bd = d; best = s; } }
      if (!best) return;
      emit({ type: 'netswap', shadowId: best.id, from: pos(), to: V(best.x, best.z), face: V(t.x, t.z) });
      P.netSwaps++; log('PATTERN net swap #' + P.netSwaps);
    }
    // ZedBoss.hurt (:161-168) + ZedPatterns.onHurt (:91-109). info = {ranged:bool, projectile:bool, bypass:bool, ax,az}
    function onHurt(info) {
      info = info || {};
      if (info.fromSelf) return false;
      if (info.ranged) b.lastRangedAt = now; else b.lastMeleeAt = now; // 무적·막힌 피해도 "공격 시도"로 셈
      if (info.bypass) return false;
      if (P.netPhase !== 'NONE') { if (info.anonymous && !info.projectile) return false; if (!arrived()) return false; P.pendingSwap = true; return true; }
      if (!NEW && P.evading && !P.qeSent && info.ranged && now - P.lastDodge >= 1) {
        const pd = info.ax !== undefined ? V(b.x - info.ax, b.z - info.az) : V(0, 0);
        const pe = dodgeEnd(F, pd);
        if (!pe) return false;
        P.pendingDodge = true; P.pendingDir = pd; P.pendingEnd = pe; return true;
      }
      return false;
    }

    // ================================================================== 새 규칙 (12-18, spec_ai_learning_20261218.md) — NEW(opts.newAi) 일 때만 동작. 상수는 파일 머리 NA 표.
    const NS = { rules: {}, walkTry: 0, walkOk: 0, swapTry: 0, swapOk: 0, swapHpLoss: 0, wwTry: 0, wwOk: 0, instTry: 0, instOk: 0, noDodge: 0, hpLostThreat: 0, frenzy: 0, jit: 0 };
    const rule = n => { NS.rules[n] = (NS.rules[n] || 0) + 1; };
    let frenzyOn = false;
    const FZ = { done: false, ph: 0, t2: 0, nextAt: 0 };
    const ML = { ph: 'IDLE', t0: 0, hit: false, next: 0 };
    let lastMissAt = -999, jitKind = -1, jitNext = 0, jitSign = 1, jitDir = null, jitRunStart = 0, orbitSign = 1, orbitR = 9, dodgeHold = 0, dodgeShadowId = -1, wSide = V(0, 1), wwEta = -1, hpHist = [], markMoveAt = 0;
    let cdkOn = false, cdkT0 = 0, cdkNext = 0;
    let band36Since = -1, exitNext = 0, markedUntil = 0, lastR2 = -999, pend = null, swapLoss = null, foePrev = null, foeRadial = 0, foePN = 0, fq = 0, fw = 0, fe = 0, fr = 0;
    const foeRatio = () => (F && F.maxHp > 0 ? clamp(F.hp / F.maxHp, 0, 1) : 1);
    const ahead = () => NA.OFF.ahead || hpRatio() >= foeRatio() - NA.AHEAD_TOL;
    const foeRetreating = () => foeRadial > NA.FOE_RETREAT_V;
    function qHold() { /* 12-20 상대가 그림자로 피할 수 있으면 true(Q 보류). 광란 중엔 안 아낌 */
      if (!NEW || frenzyOn || !NA.QHOLD || !F || P.netPhase !== 'NONE') return false; /* 리뷰: 그물 일제 사격은 안 막음 */
      const esc = (F.shadows || []).filter(s => !s.swapped && !s.hidden && (s.kind === 'W' || s.kind === 'R'));
      if (!esc.length || distTo(F) <= NA.QHOLD_NEAR) return false;
      const thr = [V(b.x, b.z)]; for (const s of shadows) if (!s.fading && !s.swapped && s.kind !== 'DASH') thr.push(s); /* 리뷰: 날아가는 중인 내 W(wq 콤보)도 던지는 곳으로 */
      const QR = 20 * RK;
      for (const e of esc) { let cov = false;
        for (const p of thr) { const ux = F.x - p.x, uz = F.z - p.z, L = hyp(ux, uz); if (L < 1e-3 || L > QR) continue;
          const nx = ux / L, nz = uz / L, ex = e.x - p.x, ez = e.z - p.z, along = ex * nx + ez * nz, off = Math.abs(ex * nz - ez * nx);
          if (along >= 0 && along <= QR && off <= 1.0) { cov = true; break; } }
        if (!cov) return true; }
      return false;
    }
    let aaTradeNext = 0, lastCloseT = -999, exitPokeEp = -1, sideNext = 0, foeLat = 0, wHitNext = 0, closeSkNext = 0;   /* 허점 3개 상태 */
    function skipCd(r, k) { // 새 규칙: 쿨이 안 돈 단계는 건너뜀(궁극기 연계·광란은 원본대로 쿨 무시). W 는 회피 구간에 쿨이 풀림
      if (frenzyOn || r.def.ultimate) return false;
      const c = k === 'W' ? b.wCd : k === 'Q' ? b.qCd : k === 'E' ? b.eCd : b.rCd;
      if (c <= 0) return false;
      rule('skip_' + k); return true;
    }
    function cdFree(k) { if (!frenzyOn) return; if (k === 'W') b.wCd = 0; else if (k === 'Q') b.qCd = 0; else if (k === 'E') b.eCd = 0; else b.rCd = 0; emit({ type: 'cd', key: k, ticks: 0 }); }

    // ---- 상대 추적: 후퇴 속도, 순간이동(W2 등), Q 발사, 쿨(f.cd 가 오면 그것, 아니면 추정) ----
    function foeTrack(f) {
      if (!f) { foePrev = null; return; }
      const p = V(f.x, f.z);
      if (foePrev) {
        const mv = vsub(p, foePrev), ml = vlen(mv);
        if (ml > NA.TELE_MIN) { fw = now + NA.FOE_W_CD_EST; rule('foe_tele'); } // 상대 W2(교체)로 추정 → W 쿨 시작 추정
        else { const u = vnorm(vsub(p, pos())); foeRadial = foeRadial * 0.7 + vdot(mv, u) * 0.3; foeLat = foeLat * 0.7 + (mv.x * -u.z + mv.z * u.x) * 0.3; }
      }
      foePrev = p;
      const pn = (f.projectiles || []).length;
      if (pn > foePN) fq = now + NA.FOE_Q_CD;
      foePN = pn;
      if (f.cd) { if (f.cd.Q !== undefined) fq = now + f.cd.Q; if (f.cd.W !== undefined) fw = now + f.cd.W; if (f.cd.E !== undefined) fe = now + f.cd.E; if (f.cd.R !== undefined) fr = now + f.cd.R; }
      if (f.act && f.act.key === 'R') markedUntil = now + NA.MARK_TICKS;
      if (f.act && f.act.key === 'E' && f.act.age <= 1) { rule('foe_E_seen'); if (distTo(f) <= 6.7) rule('foe_E_inrange'); }
    }

    // ---- 위협(§5): 상대 투사체 진행선·폭·도착 시각 ----
    function scanThreat() {
      let best = null;
      for (const p of (F && F.projectiles) || []) {
        const v = V(p.vx, p.vz), s = vlen(v); if (s < 0.05) continue;
        const u = vmul(v, 1 / s), rel = V(b.x - p.x, b.z - p.z), along = vdot(rel, u); if (along < -0.3) continue;
        const eta = along / s; if (eta > NA.THREAT_HORIZON) continue;
        const nrm = V(-u.z, u.x), lat = vdot(rel, nrm); if (Math.abs(lat) >= NA.THREAT_HALFW) continue;
        if (!best || eta < best.eta) best = { eta, lat, u, nrm, p, s };
      }
      return best;
    }
    const maxSpeed = () => TIER_SPEED[tierOf(capMod(MOD_SPRINT))];
    function sidePlans(th) { // 양쪽으로 벗어나는 데 필요한 거리와 도착 가능 자리
      const out = [], sgs = th.lat >= 0 ? [1, -1] : [-1, 1];
      for (const sg of sgs) {
        const need = NA.THREAT_HALFW + NA.DODGE_MARGIN - sg * th.lat;
        const dest = march(pos(), vadd(pos(), vmul(th.nrm, sg * Math.max(need + 1.5, 3))));
        if (vlen(vsub(dest, pos())) >= Math.min(need, 1.0)) out.push({ sg, need, dest, ok: vlen(vsub(dest, pos())) >= need });
      }
      return out;
    }
    function swapCandidate(th) { // 위협선 밖 + 상대에서 먼 살아 있는 W/R 그림자
      let best = null, bs = -1e9;
      for (const s of shadows) {
        if (s.swapped || r2Lock(s) || s.hidden || s.fading || (s.kind !== 'W' && s.kind !== 'R')) continue;
        if (s.life - s.age < th.eta + NA.SHADOW_LIFE_MIN) continue;
        const rel = V(s.x - th.p.x, s.z - th.p.z), along = vdot(rel, th.u), lat = vdot(rel, th.nrm);
        if (along > -0.5 && Math.abs(lat) < NA.THREAT_HALFW + NA.SHADOW_THREAT_CLEAR) continue; // 같은 위협선 위
        const sc = F ? shDist(s, F) : 0; if (sc > bs) { bs = sc; best = s; }
      }
      return best;
    }
    function dodgeTick(t) { // 매 틱 위협을 보고: 이동 회피 → 그림자 교체(도착 직전) → WW(교체 지연이 맞을 때) → 최선 이동
      if (NA.OFF.dodge || frenzyOn || b.vanish !== 0) return false;
      if (b.runner && (b.runner.def.ultimate || b.runner.def.name === 'swap_dodge' || b.runner.def.name === 'ww_dodge')) return false;
      const th = scanThreat(); if (!th) return false;
      const plans = sidePlans(th), mt = th.eta - NA.REACT_TICKS, reach = maxSpeed() * Math.max(0, mt) * NA.WALK_SLACK;
      const good = plans.find(p => p.ok && p.need <= reach);
      if (good) {
        if (now >= dodgeHold - 1) { moveTowards(good.dest, MOD_SPRINT, { why: 'dodge_walk' }); }
        dodgeHold = now + Math.ceil(th.eta) + 3; b.moveFree = true;
        if (!pend) { NS.walkTry++; pend = { kind: 'walk', start: now, at: now + Math.ceil(th.eta) + 4, hp0: b.hp }; }
        rule('dodge_walk'); return false;
      }
      const sh = swapCandidate(th);
      if (sh) {
        if (th.eta <= NA.SWAP_LEAD) {
          dodgeShadowId = sh.id; startRunner(COMBOS.swap_dodge, false); if (b.runner) b.runner.noChase = true;
          NS.swapTry++; pend = { kind: 'swap', start: now, at: now + Math.ceil(th.eta) + 4, hp0: b.hp }; swapLoss = { at: now + 40, hp0: b.hp }; rule('dodge_swap'); return false;
        }
        b.moveFree = true; return false; // 도착 직전까지 기다림(너무 일찍 교체하지 않음)
      }
      if (P.evading && b.wCd <= 0) { // 회피 구간엔 W 쿨이 풀려 있어 즉시 회피 W
        const pl = plans.find(p => p.ok) || plans[0]; if (pl) { dodge(t, th.u, march(pos(), vadd(pos(), vmul(th.nrm, pl.sg * pc.evadeDist)))); NS.instTry++; pend = { kind: 'inst', start: now, at: now + Math.ceil(th.eta) + 4, hp0: b.hp }; rule('dodge_inst'); return false; }
      }
      if (b.wCd <= 0 && th.eta >= NA.WW_MIN_ETA && plans.length) {
        const pl = plans.find(p => p.ok) || plans[0]; wSide = vmul(th.nrm, pl.sg); wwEta = th.eta;
        startRunner(COMBOS.ww_dodge, false); if (b.runner) b.runner.noChase = true;
        NS.wwTry++; pend = { kind: 'ww', start: now, at: now + Math.ceil(th.eta) + 4, hp0: b.hp }; rule('dodge_ww'); return false;
      }
      if (NA.R_DODGE && b.rCd <= 0 && F && distTo(F) <= NA.R_RANGE && th.eta <= NA.R_DODGE_LEAD && (b.wCd > 0 || hpRatio() < NA.R_DODGE_HP) && rnd.next() < NA.R_DODGE_P) {
        startRunner(COMBOS.r_dodge, false); if (b.runner) b.runner.noChase = true;
        NS.rTry = (NS.rTry || 0) + 1; pend = { kind: 'r', at: now + Math.ceil(th.eta) + 4, start: now, hp0: b.hp }; rule('dodge_r'); return false;
      }
      const pl = plans.find(p => p.ok) || plans[0]; NS.noDodge++; rule('dodge_none');
      if (pl) { moveTowards(pl.dest, MOD_SPRINT, { why: 'dodge_best' }); dodgeHold = now + 4; b.moveFree = true; }
      return false;
    }
    function evalPend() {
      if (pend && now >= pend.at) { if (lastMissAt >= pend.start) NS[pend.kind + 'Ok']++; else if (b.hp < pend.hp0 - 1e-6) NS.hpLostThreat += pend.hp0 - b.hp; pend = null; } // 성공 = play.js 가 알린 '빗나감' 이벤트
      if (swapLoss && now >= swapLoss.at) { NS.swapHpLoss += Math.max(0, swapLoss.hp0 - b.hp); swapLoss = null; }
    }

    // ---- 잔무빙(§1) ----
    function bandW(d) { for (const [hi, w] of NA.BAND_W) if (d < hi) return w.slice(); return NA.BAND_W[NA.BAND_W.length - 1][1].slice(); }
    const angBetween = (a, c) => Math.acos(clamp(vdot(vnorm(a), vnorm(c)), -1, 1)) * R2D;
    function jitterMove(t, d, n, o) {
      o = o || {};
      const near = d <= NA.CLOSE && n >= brkUntil;
      if (n - jitSeen > 2 || n < jitSeen || (near && !jitNear)) jitNext = 0; jitSeen = n; jitNear = near;   /* 연계·회피 직후나 근접으로 바뀌면 긴 유지 시간을 버리고 바로 다시 판단 */
      if (n < jitNext || (!stopped && mvLocked('jit'))) return;   /* 락 중이면 고르지 않고 지금 이동 유지 */
      if (NA.HUMAN_MV && d > NA.CLOSE && !frenzyOn && P.netPhase === 'NONE' && !jitPaused && rnd.next() < NA.PAUSE_P) { jitPaused = true; jitNext = n + NA.PAUSE_LO + rnd.int(NA.PAUSE_HI - NA.PAUSE_LO + 1); rule('jit_pause'); freeze(); return; } /* 이동 사이 잠깐 멈춤 */
      jitPaused = false;
      const hold = NA.HUMAN_MV && !near ? holdT() : NA.JIT_MIN + rnd.int(NA.JIT_MAX - NA.JIT_MIN + 1); jitNext = n + hold;
      const p = pos(), tp = V(t.x, t.z);
      let toT = vsub(tp, p); const len = vlen(toT); toT = len < 1e-3 ? V(-Math.sin(b.yaw * D2R), Math.cos(b.yaw * D2R)) : vmul(toT, 1 / len);
      const side = V(-toT.z, toT.x);
      let w = o.w ? o.w.slice() : bandW(d);
      if (o.noApproach) { w[1] += w[0] * 0.5; w[2] += w[0] * 0.5; w[0] = 0; }
      if (o.keepOut && d < NA.KEEP_OUT_D + 1.5) { w[2] += w[0]; w[0] = 0; }
      const r = rnd.next() * (w[0] + w[1] + w[2]); let kind = r < w[0] ? 0 : r < w[0] + w[1] ? 1 : 2;
      if (jitKind >= 0 && w[jitKind] > 0 && rnd.next() < NA.JIT_KEEP) kind = jitKind;
      jitKind = kind;
      const jig = (rnd.next() * 2 - 1) * 20 * D2R;
      let dir;
      if (kind === 1) { if (rnd.next() < NA.SIDE_FLIP) jitSign = -jitSign; dir = vrot(vmul(side, jitSign), jig); } else if (kind === 0) dir = vrot(toT, jig); else dir = vrot(vmul(toT, -1), jig);
      // 같은 방향으로 0.5초 이상 곧장 가지 않기(상대 Q 사선 피하기)
      if (jitDir && angBetween(dir, jitDir) < NA.SAME_DIR_DEG) {
        if (n + hold - jitRunStart > NA.SAME_DIR_MAX) { const tr = o.zig ? NA.ZIG_TURN : NA.SAME_DIR_TURN, turn = (tr[0] + rnd.next() * (tr[1] - tr[0])) * D2R * (rnd.bool() ? 1 : -1); dir = vrot(dir, turn); jitDir = dir; jitRunStart = n; rule('jit_turn'); }
      } else { jitDir = dir; jitRunStart = n; }
      const L = NA.JIT_LEN_LO + rnd.next() * (NA.JIT_LEN_HI - NA.JIT_LEN_LO);
      let end = march(p, vadd(p, vmul(dir, L)));
      if (vlen(vsub(end, p)) < 1.5) { jitSign = -jitSign; end = march(p, vadd(p, vmul(vrot(dir, Math.PI * 0.75), L))); if (vlen(vsub(end, p)) < 1.5) end = march(p, V(0, 0)); }
      NS.jit++; rule(kind === 0 ? 'jit_appr' : kind === 1 ? 'jit_side' : 'jit_retr');
      moveTowards(end, MOD_SPRINT, { why: 'jit' });
    }
    function orbitMove(t, d, n) { // §5 회피 구간: 상대 둘레 7~11블록 원운동(+가끔 잔무빙)
      { const c = typeof opts.stick === 'function' ? opts.stick() : opts.stick; if (NA.HABIT_P > 0 && !c) { jitterMove(t, d, n, { w: habitW(d), zig: true }); return; } }   /* 12-20 회피 구간도 사용자 습관(약 12블록)으로 */
      if (n < jitNext) return;
      if (rnd.next() > NA.ORBIT_SHARE) { jitterMove(t, d, n, { noApproach: false }); return; }
      jitNext = n + (NA.HUMAN_MV ? holdT() : NA.JIT_MIN + rnd.int(NA.JIT_MAX - NA.JIT_MIN + 1));
      if (rnd.next() < NA.ORBIT_FLIP) orbitSign = -orbitSign;
      if (rnd.next() < 0.2) orbitR = NA.ORBIT_R_LO + rnd.next() * (NA.ORBIT_R_HI - NA.ORBIT_R_LO);
      const th = Math.atan2(b.z - t.z, b.x - t.x) + orbitSign * NA.ORBIT_STEP;
      const end = march(pos(), V(t.x + Math.cos(th) * orbitR, t.z + Math.sin(th) * orbitR));
      if (vlen(vsub(end, pos())) < 1.5) { orbitSign = -orbitSign; jitNext = 0; return; }
      rule('orbit'); moveTowards(end, MOD_SPRINT, { why: 'orbit' });
    }
    let shMoveAt = 0;
    /* 12-20 대결 분석: 받은 피해의 절반이 상대 본체가 10블록 밖일 때(내 옆 그림자의 E·Q). E·Q 가 준비된 상대의 그림자 곁에서 비켜남. 룸 전용(게임 상대는 그림자 없음) */
    function shadowEvade(t, d, n) {
      if (!NA.SH_EVADE || isStk() || frenzyOn || d <= 6 || !F || !F.cd || !(F.cd.E <= 8 || F.cd.Q <= 8)) return false;
      const sh = (F.shadows || []).filter(q => hyp(b.x - q.x, b.z - q.z) < NA.SH_EVADE_R); if (!sh.length) return false;
      if (now < shMoveAt && shMoveAt - now < 20) return true;
      const ms = (x, z) => { let m = 1e9; for (const q of sh) m = Math.min(m, hyp(x - q.x, z - q.z)); return m; }; let best = null, bs = ms(b.x, b.z);
      for (let i = 0; i < 12; i++) { const a = i * Math.PI / 6, e = march(pos(), V(b.x + Math.cos(a) * 5, b.z + Math.sin(a) * 5)), sc = ms(e.x, e.z) - Math.max(0, 7 - hyp(e.x - t.x, e.z - t.z)); if (sc > bs + 0.3) { bs = sc; best = e; } }
      if (!best) return false;
      moveTowards(best, MOD_SPRINT, { why: 'mark_evade' }); shMoveAt = now + 6; jitNext = 0; rule('sh_evade'); return true;
    }
    function aiMoveNew(t, d, n) {
      if (shadowEvade(t, d, n)) return;
      if (NA.OFF.jit || (NA.OFF.jitFar && d > NA.CLOSE) || (NA.OFF.jitNear && d <= NA.CLOSE)) { aiMove(t, d, n); return; }
      const tp = V(t.x, t.z);
      if (b.anim === 0 || !b.runner) face(tp, 30, 'ai');
      if (n < dodgeHold) return;
      const o = {};
      if (cdkOn) { o.w = d >= NA.CDK_D + 1.5 ? [0.1, 0.9, 0] : d >= NA.CDK_D - 1 ? [0, 0.7, 0.3] : [0, 0.3, 0.7]; o.noApproach = true; o.zig = o.w[2] >= 0.3; }
      else if (d <= NA.CLOSE) { // 근접 대응이 우선(§6): 사거리 밖이면 곧장 붙고, 평타 준비되면 제자리(decideNew 가 침), 공속 대기 중에만 옆 스텝
        if (ahead() && n >= noBrawlUntil) {
          if (!inAARange(t, AA_RANGE - 0.3)) o.w = [1, 0, 0];
          else if (b.cbCd > 0) o.w = [0, 1, 0];
          else { freeze(); return; }
        } else o.w = [0.0, 0.30, 0.70];
      }
      else if (!cdkOn) { if (foeRetreating()) o.noApproach = true; if (b.wCd > 0) o.keepOut = true; if (!ahead() && d < 9) o.noApproach = true;
        if ((d < NA.WIDE_D && (!ahead() || b.wCd > 0)) || (foeRadial < -NA.FOE_RETREAT_V && d < NA.WIDE_D + NA.CHASE_EXTRA)) o.w = NA.W_WIDE; } // 불리하거나 W 쿨 중엔 거리 벌리는 쪽으로 몰기
      /* 허점3: 원거리에서 상대 조준선(상대 시선 앞쪽) 위에 서 있고 상대 Q 가 곧 준비면 옆으로 비킨다(상대 그림자 위치는 월드 훅에 없어 상대 본체 기준) */
      if (d > NA.CLOSE && !frenzyOn && d >= NA.FAR_SIDE_D && n >= sideNext && fq <= now + NA.FAR_SIDE_LEAD) {
        const fy = (t.yaw || 0) * D2R, aim = V(-Math.sin(fy), Math.cos(fy)), nrm = V(-aim.z, aim.x), rel = V(b.x - t.x, b.z - t.z), al = vdot(rel, aim), lat = vdot(rel, nrm);
        if (al > 0 && Math.abs(lat) < NA.THREAT_HALFW + 1.5) { sideNext = n + 6; if (rnd.next() < NA.FAR_SIDESTEP_P) { const sg = Math.abs(lat) < 0.1 ? (rnd.bool() ? 1 : -1) : (lat > 0 ? 1 : -1), end = march(pos(), vadd(pos(), vmul(nrm, sg * NA.FAR_SIDE_LEN))); if (vlen(vsub(end, pos())) >= 1.5) { rule('far_sidestep'); jitNext = n + NA.JIT_MIN; moveTowards(end, MOD_SPRINT, { why: 'far_side' }); return; } } }
      }
      if (habit() && !frenzyOn && (!cdkOn || d > 14) && P.netPhase === 'NONE' && (d > NA.CLOSE || !ahead() || n < brkUntil)) { o.w = habitW(d); o.noApproach = false; o.keepOut = b.wCd > 0 && b.eCd > 0; rule('habit'); }
      if (pkOn) { o.w = [0.85, 0.15, 0]; o.noApproach = false; o.keepOut = false; rule('far_in'); }   /* 맞기만 하는 중이면 멀리서 맴돌지 않고 다가감 */
      if (o.w && o.w[2] >= 0.7 && !cdkOn) o.zig = true;
      jitterMove(t, d, n, o);
    }

    // ---- 이탈(§6): 3~6블록·근접에서 불리할 때 ----
    function safeWShadow(t) { const s = shadowByTag('W'); return !!s && !s.hidden && shDist(s, t) >= NA.W2_SAFE_MIN && shDist(s, t) >= distTo(t) + 1.5 && s.life - s.age > 10; }
    function exitNow(t, d, n) {
      exitNext = n + NA.EXIT_GAP;
      if (b.qCd <= 0 && b.eCd <= 0 && safeWShadow(t)) { startRunner(COMBOS.qe_w2, false); rule('exit_qe_w2'); return true; }
      if (d >= 3 && b.qCd <= 0 && b.eCd <= 0 && b.wCd <= 0) { startRunner(COMBOS.qe_ww_out, false); rule('exit_qe_ww'); return true; }
      if (b.wCd <= 0) { startRunner(COMBOS.ww_out_qe, false); rule('exit_ww'); return true; }
      if (farShadow(t)) { startRunner(COMBOS.swap_out, false); if (b.runner) b.runner.noChase = true; rule('exit_swap'); return true; }
      rule('exit_walk'); return false;
    }
    // ---- 주력 연계(§4) ----
    function mainLink(t, d, n) {
      if (n < ML.next || NA.OFF.ml || (ML.ph === 'IDLE' && n < brkUntil)) return false;
      if (ML.ph === 'IDLE') {
        if (!(b.wCd > 0 && b.wCd <= NA.ML_W_CD_MAX && b.eCd <= 0 && (!NA.ML_NEED_R || b.rCd <= 0) && d >= NA.ML_D_LO && d <= NA.ML_D_HI && !b.runner && ahead())) return false;
        ML.ph = 'APPROACH'; ML.t0 = n; rule('ml_start');
      }
      if (ML.ph === 'APPROACH') {
        if (n - ML.t0 > NA.ML_APPROACH_MAX || b.eCd > 0 || b.rCd > 0) { ML.ph = 'IDLE'; ML.next = n + NA.ML_FAIL_COOL; rule('ml_abort'); return false; }
        if (edgeDist3(t) <= NA.ML_E_RANGE) { start('e_fast'); ML.ph = 'E_SENT'; ML.t0 = n; ML.hit = false; rule('ml_e'); return true; }
        face(V(t.x, t.z), 25, 'ml'); moveTowards(V(t.x, t.z), MOD_SPRINT, { why: 'ml_in' }); b.moveFree = true; return true;
      }
      return false;
    }
    function mlTick(t, n) { // E 시전 뒤 적중 → 바깥으로 W + R
      if (ML.ph === 'E_SENT') {
        if (ML.hit) { startRunner(COMBOS.ml_out, false); ML.ph = 'OUT'; rule('ml_out'); }
        else if (n - ML.t0 > NA.ML_E_WAIT) { ML.ph = 'IDLE'; ML.next = n + NA.ML_FAIL_COOL; rule('ml_miss'); }
      } else if (ML.ph === 'OUT' && !b.runner) { ML.ph = 'IDLE'; ML.next = n + NA.ML_DONE_COOL; }
    }
    // ---- 진입(§6) ----
    function entryNewOk(t, d, n) {
      if (n < brkUntil) return false;   /* 빠지는·견제 중엔 진입 안 함 */
      if (b.rUrgent && isUltReady() && d <= NA.ENTRY_MAXD) { rule('r_urgent'); return true; } /* 12-20 분석: 표식 맞음·큰 피해 중이면 R 로 맞받기 */
      /* 12-20 사용자 "날 한 대도 못 때리곤 함": 진입 한계(16.8) 밖에선 쿨이 다 돌아도 맴돌며 맞기만 함 → 멀면 W 로 곧장 거리를 좁힘 */
      if (b.wCd <= 0 && d >= NA.FAR_GO_D && d <= NA.FAR_GO_MAX && pkOn) { rule('far_go'); return true; }
      if (!(isUltReady() || b.wCd <= 0) || d < NA.CLOSE || d > NA.ENTRY_MAXD) return false;
      if (entryAt < 0) entryAt = n + NA.ENTRY_FALLBACK[di()] + rnd.int(NA.ENTRY_FALLBACK_RAND + 1);
      const foeWdown = fw - n >= NA.ENTRY_FOE_W_TICKS && (NA.OFF.foeR || !F || !F.cd || fr - n >= NA.ENTRY_FOE_W_TICKS || isUltReady()), low = t.hp <= t.maxHp * LOW_HP;
      return foeWdown || low || n >= entryAt;
    }
    function chooseEngageNew(t) {
      const d = distTo(t);
      if (isUltReady() && d < 64) return chooseEngage(t);
      if (b.wCd <= 0 && d < 40) {
        const last = b.history.length ? b.history[b.history.length - 1] : '';
        const w = [NA.ENGAGE_W[0], NA.ENGAGE_W[1], d >= 8 * RK ? NA.ENGAGE_W[2] : NA.ENGAGE_W[2] * 0.5]; let sameRun = 0; for (let i = b.history.length - 1; i >= 0 && b.history[i] === last; i--) sameRun++;
        for (let i = 0; i < 3; i++) if (ENGAGE_NEW[i] === last && sameRun >= 2) w[i] = 0;
        const sum = w[0] + w[1] + w[2], r = rnd.next() * sum; return ENGAGE_NEW[r < w[0] ? 0 : r < w[0] + w[1] ? 1 : 2];
      }
      return null;
    }
    function wqwrOk(t, d) { // 초장거리: 상대가 R 사거리 밖, W 로 14 날린 그림자가 R 사거리 안에 오는 거리
      if (b.wCd > 0 || b.rCd > 0 || b.qCd > 0 || d < NA.WQWR_D_LO || d > NA.WQWR_D_HI || !F) return false;
      if (now < NA.WQWR_MIN_T * 20 || !(F.hp < F.maxHp) || !(b.hp < b.maxHp)) return false; // 12-18 사용자: 초장거리 WQWR 은 처음(첫 교전 전)엔 쓰지 않음 — 양쪽이 피해를 주고받은 뒤, 시작 후 WQWR_MIN_T 초 지난 뒤부터
      const dm = dmgOf(DI + 1), est = dm.q * 1.6 + dm.rAD + dm.e + dm.ad * 2;
      if (est >= F.hp * NA.WQWR_KILL) return rnd.next() < NA.WQWR_KILL_P;
      return ahead() && rnd.next() < NA.WQWR_P;
    }
    function wqPick(d, slow) { // 12-19 Q 를 쏠 때 W 로 적중 각 만들기: 물러나면 길목(CUT), 옆걸음이면 교차(CROSS), 아니면 기존 wq_poke/q_poke
      if (b.wCd > 0) { rule('wq_no_w'); return 'q_poke'; }
      if (slow) return !foeRetreating() && rnd.next() < WQ_CHANCE[di()] ? 'wq_poke' : 'q_poke'; // 리뷰: 둔화 때는 예전 그대로
      if (foeRetreating() && d >= 9 * RK && d <= 19 * RK && rnd.next() < NA.WCUT_P) { rule('w_cut_q'); return 'wq_cut'; }
      if (d >= 7 * RK && d <= 19.5 * RK && Math.abs(foeLat) >= NA.WCROSS_LAT && rnd.next() < NA.WCROSS_P) { rule('w_cross_q'); return 'wq_cross'; }
      return !foeRetreating() && rnd.next() < WQ_CHANCE[di()] ? 'wq_poke' : 'q_poke';
    }
    function decideNew(t, d, n) {
      if (b.anim !== 0) return false;
      if (mainLink(t, d, n)) return true;
      /* 허점2: 거리를 5 이상 벌린 직후(3초 안) Q/E 가 준비면 우선 쏜다(에피소드당 한 번 굴림) */
      if (!frenzyOn && d >= 5 && n - lastCloseT <= 60 && lastCloseT !== exitPokeEp) { const qOk = b.qCd <= 0 && d <= NA.ORBIT_Q_D_HI, eOk = b.eCd <= 0 && edgeDist3(t) <= 5.5; if (qOk || eOk) { exitPokeEp = lastCloseT; if (rnd.next() < NA.EXIT_POKE_P) { rule('exit_poke'); start(qOk ? 'q_poke' : 'e_fast'); return true; } } }
      if (d <= NA.CLOSE) { // 근접
        if (ahead() && n >= noBrawlUntil && !cdkOn) {
          if (d >= 3 && band36Since < 0) band36Since = n;
          if (brawlAct(t, d, n)) { rule('close_trade'); return true; }
          return false;
        }
        /* 허점1: 불리해도 상대가 평타 사거리 안이고 내 평타가 준비면 확률로 맞받아 친다(체력 차 0.3 초과면 절반) */
        if (!frenzyOn && n >= brkUntil && b.cbCd <= 0 && n >= aaTradeNext && inAARange(t, AA_RANGE)) { aaTradeNext = n + 8; if (rnd.next() < NA.AA_TRADE_P * (foeRatio() - hpRatio() > 0.3 ? 0.5 : 1)) { rule('aa_trade'); start(rnd.next() < AA2_CHANCE[di()] ? 'aa2_brawl' : 'aa1_brawl'); return true; } }
        if (!frenzyOn && n >= closeSkNext) { closeSkNext = n + 8; const eOk = b.eCd <= 0 && edgeDist3(t) <= 5.5, qOk = b.qCd <= 0 && d >= 2; if ((eOk || qOk) && rnd.next() < NA.CLOSE_SKILL_P) { rule('close_skill'); start(eOk ? 'e_fast' : 'q_poke'); return true; } } // 12-19 불리·cd_kite 여도 사거리 안 준비된 E/Q 는 쓴다
        if (n < brkUntil) return !NA.OFF.exit && n >= exitNext && exitNow(t, d, n);   /* 빠지는 중엔 E·Q 만 던지고 평타 교환 없이 W 이탈 */
        if (d >= 3) { if (band36Since < 0) band36Since = n; if (n - band36Since < NA.BAND36_GRACE) return false; } // 3~6블록에 오래 머물지 않기
        if (!NA.OFF.exit && n >= exitNext && exitNow(t, d, n)) return true;
        if (d <= AA_RANGE + 0.6 && brawlAct(t, d, n)) { rule('cornered_trade'); return true; } // 이탈 수단이 없고 상대가 붙어 쫓아오면 맞받기
        return false;
      }
      band36Since = -1;
      if (cdkOn) { if (b.qCd <= 0 && d <= NA.ORBIT_Q_D_HI && (d <= NA.Q_FAR_D || rnd.next() < NA.Q_FAR_P)) { rule(foeRetreating() ? 'q_vs_retreat' : 'q_poke'); start('q_poke'); return true; } return false; }   // 12-19 cd_kite 중엔 Q 견제만 허용(진입 연계는 끝난 뒤)
      const slow = !!(F && F.slowed && (F.slowLeft === undefined || F.slowLeft >= NA.SLOW_MIN_LEFT));
      if (wqwrOk(t, d)) { rule('entry_wqwr'); start('wqwr'); return true; }
      if (!slow && b.wCd <= 0 && b.eCd <= 0 && b.qCd <= 0 && d >= NA.WESLOW_D_LO && d <= NA.WESLOW_D_HI && rnd.next() < NA.WESLOW_P) { rule('we_slow_q'); start('weq_slow'); return true; }
      if (b.wCd <= 0 && n >= wHitNext) { wHitNext = n + 10; // 12-19 W 로 적중 각 만들기
        if (b.eCd <= 0 && b.qCd > 0 && d >= 6.5 * RK && d <= 16 * RK && (fw - n >= NA.ENTRY_FOE_W_TICKS || t.hp <= t.maxHp * LOW_HP) && rnd.next() < NA.WE_HIT_P) { rule('w_e_hit'); start('we_q'); return true; }
      }
      if (b.qCd <= 0 && d <= (slow ? NA.Q_SLOW_D : NA.ORBIT_Q_D_HI) && (slow || d <= NA.Q_FAR_D || rnd.next() < NA.Q_FAR_P)) { if (slow) rule('q_slow'); rule(foeRetreating() ? 'q_vs_retreat' : 'q_poke'); start(wqPick(d, slow)); return true; }
      if (entryNewOk(t, d, n)) { const pick = chooseEngageNew(t); if (pick) { rule('entry_' + pick); start(pick); return true; } }
      return false;
    }
    /* 12-20 사용자 "날 한 대도 못 때리곤 함": POKED_T 틱 넘게 한 대도 못 때리면서 최대 체력 POKED_HP 이상 잃으면 '맞기만 하는 중' → 거리 유지를 그만두고 들어감. 한 대 때리면 풀림 */
    let pkN = -1, pkMy = 0, pkFoe = 0, pkLost = 0, pkT = 0, pkOn = false, pkAt = 0, pkId = null;
    function pokedTick(t, n, d) {
      if (n < pkN || pkN < 0 || n - pkN > 400 || t.id !== pkId) { pkLost = 0; pkT = n; pkOn = false; pkId = t.id; }
      else if (t.hp < pkFoe - 1e-3) { pkT = n; pkLost = 0; pkOn = false; } else if (b.hp < pkMy) pkLost += pkMy - b.hp;
      pkN = n; pkMy = b.hp; pkFoe = t.hp;
      if (pkOn && (d < NA.CLOSE || n - pkAt > NA.POKED_MAX || n < pokeUntil || frenzyOn || patternsActive())) { pkOn = false; pkT = n; pkLost = 0; }   /* 붙었거나 너무 오래 쫓았으면 끝 */
      if (!pkOn && NA.FAR_GO > 0 && d > NA.FAR_GO_D && n >= pokeUntil && !frenzyOn && !patternsActive() && n - pkT >= NA.POKED_T && pkLost >= b.maxHp * NA.POKED_HP) { pkOn = true; pkAt = n; brkUntil = noBrawlUntil = 0; habOn = false; habUntil = n; jitNext = 0; cdkOn = false; cdkNext = n + 20; rule('poked'); }
    }
    function aiTickNew(t, canAct) {
      const n = now; canActNow = canAct; pokedTick(t, n, hyp(t.x - b.x, t.z - b.z));
      const d = hyp(t.x - b.x, t.z - b.z);
      if (d < 5) lastCloseT = n;
      if (cdkOn && (frenzyOn || !(b.wCd > NA.CDK_RET) || (b.wCd <= 0 && b.eCd <= 0) || n - cdkT0 > NA.CDK_MAX)) { cdkOn = false; cdkNext = n + 20; }   // 끝 조건
      else if (!cdkOn && canAct && !frenzyOn && !b.runner && b.anim === 0 && n >= cdkNext && b.wCd >= NA.CDK_MIN_LEFT && b.eCd >= NA.CDK_MIN_LEFT && d < NA.CDK_D && !pkOn) { cdkNext = n + 20; if (rnd.next() < NA.CDK_P) { cdkOn = true; cdkT0 = n; rule('cd_kite'); } }   // 진입: 확률 후보(20틱마다 굴림)
      if (ML.ph === 'APPROACH' && mainLink(t, d, n)) return;
      if (canAct && decideNew(t, d, n)) return;
      aiMoveNew(t, d, n);
    }
    // ---- 광란(§3) / R2 ----
    function frenzyTick(t, n) { // true = 이 틱 AI 를 여기서 처리
      const netFirst = P.netPhase !== 'NONE' || ( pc.netEnabled && hpRatio() < pc.netHp && (!P.netSeen || now >= P.netNext)); /* 12-19 분석: 광란이 그물을 가로채거나 끊어 새 AI 가 그물을 9/24판만 씀(옛 AI 16) → 그물이 먼저, 끝난 뒤 광란 */
      if (!FZ.done && F && opts.frenzy !== false && hpRatio() < NA.FRENZY_HP && b.vanish === 0 && !netFirst) {
        FZ.done = true; frenzyOn = true; FZ.ph = 1; NS.frenzy++; rule('frenzy_start');
        if (b.runner) { runnerAbort(b.runner); b.runner = null; } P.evading = false; P.netPhase = 'NONE'; ML.ph = 'IDLE';
        startRunner(COMBOS.frenzy_cycle, true); log('FRENZY start hp=' + hpRatio().toFixed(2)); return false;
      }
      if (!frenzyOn) return false;
      b.qCd = b.wCd = b.eCd = b.rCd = 0;
      if (!t) { frenzyOn = false; return false; }
      if (FZ.ph === 1) { if (!b.runner) { FZ.ph = 2; FZ.t2 = n; FZ.nextAt = n; rule('frenzy_barrage'); } return false; }
      if (FZ.ph === 2) {
        if (n - FZ.t2 >= NA.FRENZY_BARRAGE) { FZ.ph = 3; startRunner(COMBOS.frenzy_end, true); rule('frenzy_end'); return false; }
        const d = distTo(t);
        if (n >= FZ.nextAt) {
          FZ.nextAt = n + NA.FRENZY_BAR_MIN + rnd.int(NA.FRENZY_BAR_MAX - NA.FRENZY_BAR_MIN + 1);
          const k = rnd.int(3); const nm = d <= AA_RANGE + 0.5 && k === 0 ? 'aa1_brawl' : k === 1 || d > 6.5 * RK ? (d > 6.5 * RK && k !== 1 ? 'q_brawl' : 'e_brawl') : 'q_brawl';
          if (nm === 'e_brawl' && d > 6.5 * RK) startRunner(COMBOS.q_brawl, false); else startRunner(COMBOS[nm], false);
          rule('frenzy_' + nm); return false;
        }
        if (!b.runner) { if (d > 3.5) { face(V(t.x, t.z), 25, 'frenzy'); moveTowards(V(t.x, t.z), MOD_SPRINT, { why: 'frenzy_in' }); } else jitterMove(t, d, n, { w: [0.1, 0.8, 0.1] }); return true; }
        return false;
      }
      if (!b.runner) { // 끝: 쿨은 방금 쓴 값으로 다시 시작
        frenzyOn = false; for (const k of ['Q', 'W', 'E', 'R']) { const c = cdSkill(k); if (k === 'Q') b.qCd = c; else if (k === 'W') b.wCd = c; else if (k === 'E') b.eCd = c; else b.rCd = c; emit({ type: 'cd', key: k, ticks: c }); }
        log('FRENZY end'); rule('frenzy_done'); return false;
      }
      return false;
    }
    function tryR2(t, n) {
      if (NA.OFF.r2 || frenzyOn || n - lastR2 < NA.R2_GAP || (b.runner && b.runner.def.ultimate) || b.vanish !== 0) return false;
      const rs = shadowByTag('R'); if (!rs || r2Lock(rs) || rs.hidden || rs.fading || rs.life - rs.age < 10) return false;
      const d = distTo(t), marked = n < markedUntil, deficit = hpRatio() < foeRatio() - NA.R2_HP_DEFICIT, th = scanThreat();
      rule('r2_have'); if (deficit) rule('r2_have_deficit');
      if (shDist(rs, t) < d + 3) { rule('r2_noescape'); return false; } // 돌아가도 더 안전해지지 않으면 안 씀
      if (!((deficit && d < NA.R2_CLOSE && n >= pokeUntil) || marked || (th && th.eta <= NA.SWAP_LEAD + 2 && !sidePlans(th).some(p => p.ok && p.need <= maxSpeed() * th.eta * NA.WALK_SLACK)))) return false;
      lastR2 = n; startRunner(COMBOS.r2_back, false); if (b.runner) b.runner.noChase = true; rule(marked ? 'r2_marked' : deficit ? 'r2_deficit' : 'r2_threat'); return true;
    }
    function markEvade(t, n) { /* 12-20 분석: 표식이 붙은 동안 상대 본체뿐 아니라 상대 그림자들의 표창·E 범위에서도 벗어남(R 준비면 R 이 먼저) */
      if (NA.OFF.markEvade || n >= markedUntil || !F || b.runner || b.vanish !== 0 || isUltReady()) return false;
      const thr = [V(F.x, F.z)]; for (const s of F.shadows || []) if (!s.hidden) thr.push(s);
      const minD = (x, z) => { let m = 1e9; for (const q of thr) m = Math.min(m, hyp(x - q.x, z - q.z)); return m; };
      const cur = minD(b.x, b.z); if (cur >= NA.MARK_EVADE_R) return false;
      let best = null, bs = cur;
      for (let i = 0; i < 12; i++) { const a = i * Math.PI / 6, dst = march(pos(), V(b.x + Math.cos(a) * NA.MARK_EVADE_STEP, b.z + Math.sin(a) * NA.MARK_EVADE_STEP)), sc = minD(dst.x, dst.z); if (sc > bs + 0.3) { bs = sc; best = dst; } }
      if (!best) return false;
      if (b.wCd <= 0 && cur < NA.MARK_EVADE_R * 0.6 && thr.length > 1) { wSide = vnorm(vsub(best, pos())); wwEta = 10; startRunner(COMBOS.ww_dodge, false); if (b.runner) b.runner.noChase = true; rule('mark_ww'); return true; }
      if (now >= markMoveAt) { moveTowards(best, MOD_SPRINT, { why: 'mark_evade' }); markMoveAt = now + 5; }
      b.moveFree = true; rule('mark_evade'); return true;
    }
    function newPre(t, n) { // 패턴보다 먼저: 광란 > 위협 회피 > R2 > 주력 연계 진행. true 면 이 틱 AI 건너뜀
      evalPend();
      { /* 12-20 분석: 최근 R_BURST_T 틱 최고 체력에서 최대 체력 R_BURST 이상 잃었거나 표식이 붙었으면 R 급함(게임 ZedAiNew 와 같은 규칙) */
        if (hpHist.length && hpHist[hpHist.length - 2] > n) hpHist.length = 0; /* 리뷰: 새 판·틱 되감김이면 비움 */
        hpHist.push(n, b.hp); while (hpHist.length > 2 && hpHist[0] < n - NA.R_BURST_T) hpHist.splice(0, 2);
        let mx = b.hp; for (let i = 1; i < hpHist.length; i += 2) if (hpHist[i] > mx) mx = hpHist[i];
        b.rUrgent = !!t && !NA.OFF.rUrgent && !frenzyOn && (n < markedUntil || mx - b.hp >= NA.R_BURST * b.maxHp); }
      if (!t) return false;
      if (frenzyTick(t, n)) return true;
      if (frenzyOn) return false;
      if (P.netPhase === 'FLY' || P.netPhase === 'QE') return false; /* 12-19 분석: 그물 날리기·Q E 일제 사격 중엔 회피·주력 연계가 끊지 않게(옛 AI 그물 1회 평균 2,560 피해 vs 새 AI 1,440) */
      dodgeTick(t);
      if (tryR2(t, n)) return false;
      if (markEvade(t, n)) return true;
      mlTick(t, n);
      const stk = typeof opts.stick === 'function' ? opts.stick() : opts.stick;
      hitRun(t, n, stk); if (n < brkUntil) return false;
      if ((stk || (NEW && NA.BRAWL && distTo(t) <= AA_RANGE + 1)) && stickTick(t, stk)) return true; /* 12-20 붙어 싸움: 정복자는 끝까지, 감전은 평타 거리 안에서만 */
      return false;
    }
    function stickTick(t, stk) { /* 12-19 사용자: 정복자 = 정복자 최대 중첩 유지가 핵심, 끝까지 들러붙어 스킬·평타 최대한 적중. 멀거나 R 준비·연계 중이면 원래 판단 */
      if (b.runner || b.vanish !== 0 || ML.ph !== 'IDLE' || P.netPhase !== 'NONE' || isUltReady()) return false;
      if (now < dodgeHold || b.moveFree) return false; /* 리뷰 높음: 걷기 회피 중엔 덮지 않음 */
      const d = distTo(t);
      if (b.wCd <= 0 && d > AA_RANGE + 1) return false; /* 리뷰 높음: 평타 거리 밖인데 W 준비면 원래 판단(추격·진입 W) */
      if (d > W_MAX) return false;
      if (!stk && d > AA_RANGE + 1) return false;
      if (b.eCd <= 0 && edgeDist3(t) <= 5.5) { startRunner(COMBOS.e_brawl, false); return false; }
      if (b.qCd <= 0 && d >= 2 * RK && d <= 13 * RK) { startRunner(COMBOS.q_brawl, false); return false; }
      if (b.cbCd <= 0 && d <= AA_RANGE + 0.5 && (b.anim === 0 || isAA(b.anim))) { startRunner(COMBOS.aa1_brawl, false); return false; }
      if (d > AA_RANGE - 0.6) { face(V(t.x, t.z), 25, 'stick'); moveTowards(V(t.x, t.z), MOD_RUN, { why: 'stick' }); } else { face(t, 60, 'stick'); freeze(); }
      return true;
    }

    // ================================================================== 메인 틱 (ZedBoss.customServerAiStep:702-758 의 AI 부분)
    function tick(w) {
      out = [];
      now = w.t | 0;
      if (mvLog.length && mvLog[mvLog.length - 1] > now) mvLog.length = 0; /* 리뷰: 틱이 되돌아가면 락 기록 비움 */
      const s = w.self; b.x = s.x; b.z = s.z; b.yaw = s.yaw || 0; b.hp = s.hp; b.maxHp = s.maxHp;
      if (s.lastMeleeAt !== undefined) b.lastMeleeAt = s.lastMeleeAt; if (s.lastRangedAt !== undefined) b.lastRangedAt = s.lastRangedAt;
      shadows = (s.shadows || []).map(x => Object.assign({ hidden: false, fading: false, swapped: false }, x));
      for (const x of shadows) if (swappedLocal.has(x.id)) x.swapped = true;
      for (const id of Array.from(swappedLocal)) if (!shadows.some(x => x.id === id)) swappedLocal.delete(id);
      // 속도(이동 중 시전 판정용): 한 틱 위치 변화, 순간이동(3블록↑)은 제외
      if (b.prevX !== null) { const dd = hyp(b.x - b.prevX, b.z - b.prevZ); b.speed = dd > 3 ? 0 : dd; }
      b.prevX = b.x; b.prevZ = b.z;
      F = w.foe && w.foe.hp > 0 ? w.foe : null;
      if (F && distTo(F) > 64) F = null; // targetOk(:787-790)
      // :709-710 적중 속도 단계 감쇠, 쿨 감소
      if (b.hitSpeedLv > 0 && now - b.hitSpeedAt >= 80) { b.hitSpeedLv--; b.hitSpeedAt = now; }
      if (s.cd) { b.qCd = s.cd.Q | 0; b.wCd = s.cd.W | 0; b.eCd = s.cd.E | 0; b.rCd = s.cd.R | 0; }
      else { if (b.wCd > 0) b.wCd--; if (b.rCd > 0) b.rCd--; if (b.qCd > 0) b.qCd--; if (b.eCd > 0) b.eCd--; }
      if (b.cbCd > 0) b.cbCd--;
      if (b.anim !== 0) { b.aTick++; if (b.aTick >= LEN[b.anim] && b.anim !== A.MARK_VANISH) b.anim = 0; } // :711-715
      if (b.markTicks > 0) { if (!F) b.markTicks = 0; else b.markTicks--; }                                // 표식 진행(tickMark 의 카운트만)
      const t = F;
      if (t) { const p = V(t.x, t.z); if (b.lastTargetPos) b.targetVel = V(p.x - b.lastTargetPos.x, p.z - b.lastTargetPos.z); b.lastTargetPos = p; } else b.lastTargetPos = null; // :731-735
      b.moveFree = false;
      if (b.bgActs.length) { if (!t) bgAbort(); else bgTick(t); } // 12-19 떼어낸 act(교환·E·R 뒷부분)는 새 연계와 겹쳐 돌아감
      if (NEW) { foeTrack(t); if (frenzyOn) b.qCd = b.wCd = b.eCd = b.rCd = 0; if (newPre(t, now)) return finish(); }
      if (patternsTick(t)) return finish();               // :737
      if (b.runner) {                                      // :739-747
        if (!t) { runnerAbort(b.runner); b.runner = null; bgAbort(); b.gap = 20; reset(); }
        else {
          let done = runnerTick(b.runner, t), early = false;
          if (!done) { const det = runnerDetach(b.runner); if (det) { for (const a of det) b.bgActs.push(a); done = true; early = true; } }
          if (!b.moveFree && !done) { const mm = runnerMoveMode(b.runner); if (mm > 0 && b.vanish === 0) { castMove(t, mm); b.moveFree = true; } }
          if (!b.moveFree && b.vanish === 0) freeze(); // R 연출 중(vanish≠0)엔 플레이 탭이 위치를 정하므로 정지 명령을 내지 않음
          if (done) finishRunner(t, early);
        }
      } else if (t) {                                      // :748-750
        const act = b.gap <= 0; if (!act) b.gap--;
        if (NEW) aiTickNew(t, act); else aiTick(t, act);
      } else if (b.anim === 0) { if (S !== 'NEUTRAL') reset(); } // :754-756
      return finish();
    }
    const finish = () => out;

    // ================================================================== 플레이 탭 → AI 알림
    // e = {type:'landed', skill:'Q'|'E'|'R'|'AA', castId?, onTarget?:bool, byBody?:bool}  — 기술이 대상에 들어갔을 때(ZedBoss.landed:537-539, onShurikenHit:690, Acts.java:163-164)
    function event(e) {
      if (!e) return;
      if (e.type === 'landed') {
        const aa = e.skill === 'AA'; const cid = e.castId !== undefined ? e.castId : b.castId[e.skill];
        if (!aa && cid !== b.hitSpeedCast) { b.hitSpeedCast = cid; if (b.hitSpeedLv < 2) b.hitSpeedLv++; b.hitSpeedAt = now; }
        if (b.runner && (e.skill === 'Q' || e.skill === 'E') && e.onTarget !== false) b.runner.hitTarget = true;
        if (NEW && e.skill === 'E' && ML.ph === 'E_SENT') ML.hit = true;
        if (e.skill === 'E' && e.byBody !== false) { // 12-19 사용자: 제드 본체 E 에 맞은 대상 1명당 시전당 한 번 W 쿨 3초(60틱) 감소(Acts.java E_W_CDR_TICKS, 그림자 E 에만 맞으면 byBody=false 라 감소 없음)
          const key = cid + ':' + (e.targetId !== undefined ? e.targetId : 0);
          if (!b._eCdr) b._eCdr = new Set();
          if (!b._eCdr.has(key)) { b._eCdr.add(key); b.wCd = Math.max(0, b.wCd - 60); emit({ type: 'cd', key: 'W', ticks: b.wCd }); }
        }
      } else if (e.type === 'rcd') { b.rCd = Math.max(0, b.rCd - e.ticks); emit({ type: 'cd', key: 'R', ticks: b.rCd }); /* 12-20 게임 규칙: 표창 적중 R 쿨 감소(학습 전용) */
      } else if (e.type === 'miss') { lastMissAt = now; NS['miss' + e.skill] = (NS['miss' + e.skill] || 0) + 1;
      } else if (e.type === 'foeDied') { F = null; }
    }
    function snapshot() {
      return { now, state: S, mode, runner: b.runner ? b.runner.def.name + '@' + b.runner.tick : null, anim: b.anim, gap: b.gap, cd: { Q: b.qCd, W: b.wCd, E: b.eCd, R: b.rCd, AA: b.cbCd }, hitSpeedLv: b.hitSpeedLv,
        evading: P.evading, net: P.netPhase, newai: NEW ? NS : null, frenzy: frenzyOn, ml: ML.ph, foeEst: { Q: fq - now, W: fw - now, E: fe - now, R: fr - now, radial: +foeRadial.toFixed(3), lat: +foeLat.toFixed(3) }, entryAt, lockUntil, retreatMode, counts: Object.assign({}, b.counts), vanish: b.vanish, markTicks: b.markTicks };
    }
    return { tick, onHurt, event, reset() { reset(); b.gap = 0; }, snapshot, _b: b, _P: P };
  }

  // ------------------------------------------------------------------ 피해량 (ZedStats.java:17-72, ZedConfig.java:78-80) — 마크 단위(x damageScale 0.05)가 아니라 LoL 값. 3D 룸 AI 대결에서 양쪽이 같이 씀.
  const Q_BASE = [80, 120, 160, 200, 240], E_BASE = [70, 92.5, 115, 137.5, 160], R_STORE = [0.25, 0.40, 0.55];
  const DIFF_EX = [{ bonusAD: 40, passive: 0.08, gameHp: 10000 }, { bonusAD: 90, passive: 0.08, gameHp: 20000 }, { bonusAD: 180, passive: 0.10, gameHp: 40000 }]; // 약자 멸시 비율은 ZedConfig 주석(레벨 7~16 8%, 17~ 10%)
  function dmgOf(diff) { // ZedStats.qFirst/eDamage/eSlowPercent/rAD/rStoredPct/attackAttr, 치명 피해 2.0(ZedConfig.CRIT_DAMAGE)
    const c = DIFFS[clamp(diff | 0, 1, 3) - 1], x = DIFF_EX[clamp(diff | 0, 1, 3) - 1], g = (c.level - 1) * (0.7025 + 0.0175 * (c.level - 1));
    return { level: c.level, bonusAD: x.bonusAD, ad: 63 + 3.4 * g + x.bonusAD, q: atRank(Q_BASE, c.q) + 1.0 * x.bonusAD, e: atRank(E_BASE, c.e) + 0.7 * x.bonusAD, slowPct: 20 + 5 * (c.e - 1),
      rAD: x.bonusAD, rStore: atRank(R_STORE, c.r), crit: c.crit, critDmg: 2.0, passive: x.passive, gameHp: x.gameHp };
  }
  const api = { create, dmgOf, COMBOS, Tm, applyTiming, NAME, A, NA, defaults: DEFAULTS, loadWeights: j => { DEFAULTS.na = j && j.na ? j.na : null; }, version: '2.0 newAi (12-18)', tiers: ['walk', 'run', 'homeguard', 'sprint'], TIER_SPEED };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.ZedAI = api;
})(typeof window !== 'undefined' ? window : globalThis);
