'use strict';
// 12-18 플레이 룸: 사용자가 제드를 직접 조작(LoL 방식). zed3d.js(동작·그림자 도우미·타이밍)와 app.js(Fx·그리기) 뒤에서 호출됨(로드 순서: zed3d → play → app).
// 좌표·yaw 규칙은 기술 묶음(techSpecs)과 같음: x 동 z 남, yaw = 마인크래프트(0 = +z, FACE(x,z)).
// 게임 근거: combo/Acts.java(QAct·WAct·EAct·RAct·SwapAct·ComboAct), entity/RazorShuriken.java(속도 1.5/틱·사거리 20·높이 2.6·시작 앞 1.2·피해 첫 1.0 이후 0.6),
//  entity/ZedShadow.java(W 2.5/틱·수명 105틱·FADE 8틱), entity/ZedBoss.java(spawnShadow 최대 4, startMark 60틱, STAGE_TARGET, cdSkill), ZedStats.java(쿨타임 표).
// 12-18 기록 모드(사용자 "대상을 공격하는 패턴을 남기기 위함", "R 한번 더 = R 그림자로 돌아가기"): 형식은 RECORD_FORMAT.md. 요약:
//  {version:1, created, name, note, duration, tierOrder, targets:[{id,x,z}], start:{zed}, opts, events:[...]}
//  입력 줄 {t, a:'move|Q|W|W2|E|R|R2|AA|stop|tier', ok, zed:{x,z,yaw,tier}, mouse:{x,z}, tgt:{id,x,z}, rel:{dist,face,mouse:{dist,ang}}, sh:[{k,x,z,dist,ang}], cd:{Q,W,E,R}}
//  결과 줄 {t, r:'Q_hit|E_hit|AA_hit|swing|R_mark|R_pop', ...}. 각도 = 대상→제드 방향 기준 좌우(+ 오른쪽). 저장: localStorage 'zedPlayRecords' + 서버 POST /api/record(records/ 폴더).
const PL = { on: false, ready: false, loading: null, prevMode: 'fx', paused: false, ui: null, saveCam: null, binds: false };
// 12-18 AI 제드 대결(2단계): 제드 한 명 = zd {id, me, cd, aaReady, shadows, pend, ai}. 기술 함수(plQ·plW·plE·plR·plSwap·plSwing·plStepMe …)는 전역 이름·인자 그대로이고
//  PL.me/PL.cd/PL.shadows/PL.aaReady/PL.pend 는 "지금 조작 중인 제드"를 가리킨다(plRun(zd, fn) 이 잠깐 바꿔 실행). 플레이어 = PL.zp, AI = PL.za(없으면 null). plAt 예약은 만든 제드 문맥으로 실행됨.
PL.zp = null; PL.za = null; PL.cur = null; PL.foesP = []; PL.foesA = []; PL.shId = 0;
PL.duel = { on: false, diff: 2, keep: false, hp: 3000, hpP: 3000, cdrA: 0, over: null }; /* 12-20 hp = 상대(AI·허수아비), hpP = 내 제드, cdrA = AI 쿨타임 감소 % */ PL.dm = null; PL.aiLog = []; PL.aiStat = null; PL.perf = { cpu: [], n: 0 };
try { const j = JSON.parse(localStorage.getItem('zedPlayDuel') || 'null'); if (j && typeof j === 'object') Object.assign(PL.duel, { diff: j.diff || 2, keep: !!j.keep, hp: j.hp || 3000, hpP: j.hpP || j.hp || 3000, cdrA: Math.max(0, Math.min(90, +j.cdrA || 0)), noFz: !!j.noFz }); } catch (e) { } // 켜짐 여부는 저장하지 않음(처음엔 허수아비)
const PL_W_MAX = 10.3; /* 12-19 사용자 "10.3 ㄱㄱ": W 그림자 최대 거리(블록, 롤 650 기준 10.1 → 10.3) */ const PL_RK = 0.7; /* 12-19 "Q 너무 짧은디" → 0.7 */ /* 12-19 사용자: 롤 거리 -> 블록 비율을 제드 몸(폭 1.6, 롤 130유닛) 기준으로 0.55배. 게임 ZedStats.RANGE_K, zedai.js RK, floor.js 지도 k 와 같은 값 */
const PL_ARENA = 30 * PL_RK;
const PL_CLONE_IDLE = true, PL_CLONE_DEATH = true; // 게임 spawnShadow 가 Clone_idle 을 붙이고 poof 가 CloneDeath 를 냄(기술 묶음 W·R 에는 없음 → 끄려면 false)
const PL_FX = ['q_mis', 'q_tar', 'q_tar_double', 'w_mis', 'w_tar', 'w_cloneswap_buf', 'clone_idle', 'clonedeath', 'cloneswap', 'e_cas', 'e_tar', 'r_cas', 'r_cloneswap_buf', 'r_dash',
  'r_tar_impact', 'r_tar_targetmarker', 'r_target_tell', 'r_tar_delayeddamage', 'r_buf_tell', 'r__child_slashes', 'r_tar_pop_kill', 'r_tar_pop_nokill', 'ba_cas_1', 'ba_cas_2', 'ba_cas_3', 'ba_cas_4', 'ba_tar'];
const PL_ANIM = ['idle', 'walk', 'run', 'sprint', 'homeguard', 'walk_in', 'run_in', 'sprint_in', 'homeguard_run_in', 'idle_in', 'idle_fast_in', 'idle_haste_in',
  'shuriken', 'shuriken_90', 'shuriken_m90', 'shuriken_180', 'shuriken_m180', 'shuriken_to_idle', 'shadow_cast', 'shadow_cast_move', 'slash', 'slash_to_idle', 'shadow_idle', 'shadow_dash',
  'swap', 'mark_vanish', 'mark_dash', 'mark_strike', 'attack1', 'attack2', 'strike3', 'strike4', 'attack3', 'passive1', 'passive2', 'passive3', 'death', 'shadow_cast_fast'].concat( // 12-18 AI 대결: AI 평타 치명·약자 멸시·죽음·회피 W 동작도 불러옴
  ...['shadow_cast', 'slash'].map(n => ['0', '90', 'm90', '180', 'm180'].filter(d => !(n === 'shadow_cast' && d === '0')).map(d => n + '_' + d))); // 12-18 이동 중 시전 방향판
// 이동 4단계(사용자 12-18: 걷기 < 달리기 < homeguard < 질주 ("순서 바꿔서 진행")). v = 게임 ZedBoss.STAGE_TARGET 값(블록/틱) 을 이 순서로.
const PL_TIER = [{ k: 'walk', t: '걷기', anim: 'walk', inn: 'walk_in', v: 0.20 }, { k: 'run', t: '달리기', anim: 'run', inn: 'run_in', v: 0.30 },
  { k: 'homeguard', t: 'homeguard', anim: 'homeguard', inn: 'homeguard_run_in', v: 0.36 }, { k: 'sprint', t: '질주', anim: 'sprint', inn: 'sprint_in', v: 0.43 }]; // 12-18 사용자 "순서 바꿔서 진행": 걷기<달리기<homeguard<질주 (게임 ZedBoss 와 같음)
// ---------------------------------------------------------------- 12-18 이음새 동작(겉모습만; 이동·시전·방향 전환·판정은 그대로 즉시). 대응표 = G/spec_move_transitions_20261218.md (게임 Java 로 옮김)
// 근거: 뼈 회전 RMS(몸통 뼈 24개) — 첫/끝 프레임이 앞뒤 상태 반복 동작과 12도 미만이면 "맞음"(서로 다른 반복 동작끼리 기준 18~26도).
const PL_SEAM = {
  on: true, fade: 0.1, fadeAct: 0.15, fadeCast: 0.05, minIdle: 0.15, minMove: 0.2, /* 12-19 사용자 "시작·멈춤 동작 어디 갔나": 웹 실측 0.01~0.4초 짧은 서기·이동이 많아 생략됐음 → 기준 낮춤 */ grace: 0.05, // 크로스페이드 초 / 기술 끝 크로스페이드 / 이 시간 넘게 서 있다 움직일 때만 시작 동작 / 이 시간 넘게 움직이다 멈출 때만 멈춤 동작 / 멈춤 판정 유예
  start: { walk: 'walk_in', run: 'run_in', homeguard: 'homeguard_run_in', sprint: 'sprint_in' }, // 정지 -> 단계. walk_in 은 idle->walk, homeguard_run_in 은 idle->homeguard(첫 프레임이 idle 과 3~7도), run_in·sprint_in 은 끝이 반복 동작 0~2도(첫 프레임이 idle 과 맞지 않아 크로스페이드로 이어 붙임)
  stop: { walk: 'idle_in', run: 'idle_fast_in', homeguard: 'idle_fast_in', sprint: 'idle_haste_in' }, // 단계 -> 정지. idle_in·idle_fast_in 은 끝이 idle 과 0~2도. idle_haste_in 은 첫 프레임이 질주와 1도지만 끝이 idle 과 30도라 끝에 0.25초 크로스페이드
  out: { idle_haste_in: 0.25 }, // 끝 크로스페이드가 기본(0.1)보다 긴 동작
  chg: { 'walk>run': 'run_in', 'walk>sprint': 'sprint_in', 'run>sprint': 'sprint_in', 'homeguard>sprint': 'sprint_in', 'homeguard>run': 'homeguard_to_fast', 'homeguard>walk': 'homeguard_to_run' }, // 이동 중 단계 변경. 나머지(내려감 등)는 동작 없이 크로스페이드
  fin: { walk: ['_to_run', '_to_fast'], run: ['_to_fast', '_to_run'], homeguard: ['_to_run', '_to_fast'], sprint: ['_to_run', '_to_fast'] } // 기술 끝 -> 이동. _to_run 끝은 걷기와 10도, _to_fast 끝은 달리기와 9도, 나머지 단계는 어느 쪽도 21도 이상이라 게임처럼 _to_run
};
const PL_SEAM_CLIPS = ['run_in', 'sprint_in', 'idle_in', 'idle_fast_in', 'idle_haste_in', 'homeguard_to_run', 'homeguard_to_fast', 'walk_in', 'homeguard_run_in'].concat(
  ...['attack1', 'attack2', 'attack3', 'strike3', 'strike4', 'passive1', 'passive2', 'passive3', 'shuriken', 'slash'].map(b => ['_to_run', '_to_fast', '_to_idle'].map(x => b + x)));
const PL_CD = { Q: [6, 6, 6, 6, 6], W: [20, 19, 18, 17, 16], E: [5, 4.5, 4, 3.5, 3], R: [120, 110, 100] }; // ZedStats.CD_Q/W/E/R (초, 스킬 레벨 순)
const PL_NAME = { Q: '표창', W: '그림자', E: '베기', R: '궁극기' };
const PL_AA = { attack1: [4.4, 55, 'ba_cas_1'], attack2: [6.0, 55, 'ba_cas_2'], strike3: [4.9, 45, 'ba_cas_3'], strike4: [4.4, 45, 'ba_cas_4'], attack3: [5.1, 20, 'ba_cas_3'], passive1: [5.0, 30, 'ba_cas_4'], passive2: [5.0, 30, 'ba_cas_4'], passive3: [5.0, 30, 'ba_cas_4'] }; // 사거리·반각·BA_cas (Acts.rangeFor/halfFor)
const PL_NORMAL = ['attack1', 'attack2', 'strike3', 'strike4'], PL_PASSIVE = ['passive2', 'passive3', 'passive2', 'passive3', 'passive1']; // 12-18 사용자: 2·3 우선, 1은 나중(다섯 번째마다)
const PL_DT = 1 / 60;
const plClamp = (x, a, b) => Math.max(a, Math.min(b, x));
const plFwd = yaw => ({ x: -Math.sin(yaw * D2R), z: Math.cos(yaw * D2R) });

function plNat(T) { const m = Z.timing && Z.timing.moves && Z.timing.moves[T.k]; return m && m.loop ? m.stride / m.loop : T.v; } // 발 안 미끄러지는 속도(블록/틱) = 보폭/반복 길이(게임 Timing.moveTarget)
function plNewZd(id, x, z, yaw) {
  const me = { x, z, yaw, goal: null, tier: 1, hidden: false, clip: { name: 'idle', loop: true, t: 0, rate: 1 }, act: null, tail: null, fin: null, seam: null, bl: null, moving: false, moveStart: 0, lastMoveAt: 0, stopAt: -9, mvTier: 1, lastTier: 1, inUntil: 0, atk: null, lastAA: '',
    zed: true, id, flash: -9, mark: false, hits: 0, hp: 0, maxHp: 0, dead: false, slowUntil: 0, slowMul: 1, stored: 0, zd: null };
  const zd = { id, me, cd: { Q: 0, W: 0, E: 0, R: 0 }, aaReady: 0, shadows: [], pend: null, ai: null, aimQ: null, acc: 0, tick: 0, cid: {} };
  me.zd = zd; return zd;
}
// 지금 조작 제드를 바꾼다(바꾸기 전 제드에 현재 값을 되돌려 적음 — plReset·쿨 초기화 버튼이 PL.cd 등을 새 객체로 바꿔도 안전)
function plSwitch(zd) {
  const c = PL.cur; if (c) { c.me = PL.me; c.cd = PL.cd; c.shadows = PL.shadows; c.aaReady = PL.aaReady; c.pend = PL.pend; }
  PL.cur = zd; PL.me = zd.me; PL.cd = zd.cd; PL.shadows = zd.shadows; PL.aaReady = zd.aaReady; PL.pend = zd.pend;
}
function plRun(zd, fn) { const prev = PL.cur; if (prev === zd) return fn(); plSwitch(zd); try { return fn(); } finally { plSwitch(prev); } }
const plFoes = () => (PL.cur === PL.za ? PL.foesA : PL.foesP); // 지금 제드가 공격할 수 있는 대상(허수아비·상대 제드)
function plReset() {
  // 12-18 사용자 "자동 저장해": 끝나지 않은 자동 대결 기록은 '중단'으로 저장하고 새 판을 시작
  if (PL.rec && PL.rec.on && PL.rec.auto) { if (PL.t < (PL.duel.startAt || 0) + 1) { PL.rec.on = false; plRecBtnSync(); } else plRecStop('자동 대결 기록 · 중단'); } // 싸움 시작 전(카운트다운 중) 판은 버림
  if (PL.rec && PL.rec.on) { PL.rec.ev.push({ t: plR2(PL.t - PL.rec.t0), a: 'reset' }); PL.rec.t0 = 0; }
  PL.fzUntil = 0; PL.fzUsed = false; PL.netReady = 0; PL.rAim = null; if (PL.me) PL.me.rChase = null; if (typeof plAMode === 'function') plAMode(false); /* 12-19 플레이어 광란·그물 */
  PL.t = 0; PL.sched = []; PL.fxs = []; PL.shots = []; PL.floats = []; PL.seed = 900; PL.castId = 0; PL.qHit = {}; PL.shId = 0;
  const D = PL.duel; D.over = null; PL.dm = typeof ZedAI !== 'undefined' && ZedAI.dmgOf ? ZedAI.dmgOf(D.diff) : null;
  // 12-18 사용자: 시작 전 거리 더 벌리고 5초 카운트다운
  D.startAt = D.on ? PL_DUEL_CD : 0; PL.cur = null; PL.zp = plNewZd('P', 0, D.on ? -PL_DUEL_GAP / 2 : 0, 0); plSwitch(PL.zp); PL.aaReady = 0;
  PL.pend = null; PL.marker = null; PL.zp.me.hp = PL.zp.me.maxHp = D.on ? (D.selfplay ? D.hp : D.hpP || D.hp) : 0;
  PL.dummies = (D.on && !D.keep ? [] : [{ x: 0, z: 9 }, { x: -8, z: 5 }, { x: 8, z: 6 }]).map((p, i) => ({ id: i, x: p.x, z: p.z, flash: -9, mark: false, hits: 0 }));
  PL.za = null; PL.aiLog.length = 0; PL.aiStat = { cmds: {}, casts: [], fails: [], viol: [], ready: {}, n: 0, perTick: 0 };
  if (D.on && PL.dm && typeof ZedAI !== 'undefined') {
    const za = plNewZd('A', 0, PL_DUEL_GAP / 2, 180); za.me.hp = za.me.maxHp = D.hp; za.me.tier = 1; za.ai = ZedAI.create({ seed: D.seedA || 7, difficulty: D.diff, cooldownMult: D.selfplay ? 1 : 1 - (D.cdrA || 0) / 100, frenzy: !D.noFz || !!D.selfplay, net: !D.noFz || !!D.selfplay, /* 12-19 사용자: 광란 끈 대결 — 광란 D(6각형 그물)·F(쿨 없음) 둘 다 끔 */ na: D.naA || (!D.selfplay && window.__AIW_BY && typeof PLI !== 'undefined' && window.__AIW_BY[PLI.SEL.A.rune] ? window.__AIW_BY[PLI.SEL.A.rune].na : undefined), /* 12-19 AI 룬별 학습 최고 개체 */ newAi: D.newAiA, stick: () => typeof PLI !== 'undefined' && PLI.opt.A === 'conq', /* 12-19 정복자 = 끝까지 붙기 */ arena: { cx: 0, cz: 0, r: PL_ARENA }, log: l => { if (PL.aiLog.length < 400) PL.aiLog.push(l); } }); PL.za = za;
    if (D.selfplay) PL.zp.ai = ZedAI.create({ seed: D.seedP || 11, difficulty: D.diff, na: D.naP, newAi: D.newAiP, stick: () => typeof PLI !== 'undefined' && PLI.opt.P === 'conq', arena: { cx: 0, cz: 0, r: PL_ARENA }, log: () => { } }); // 자기 대전(selfplay.js): 플레이어 쪽도 AI
  }
  PL.foesP.length = 0; for (const d of PL.dummies) PL.foesP.push(d); if (PL.za) PL.foesP.push(PL.za.me);
  PL.foesA.length = 0; if (PL.za) PL.foesA.push(PL.zp.me);
  PL.camx = 0; PL.camz = 0;
  for (const e of document.querySelectorAll('.plFloat')) e.remove();
  const eo = document.getElementById('plDuelEnd'); if (eo) eo.style.display = 'none';
  if (typeof PLI !== 'undefined') PLI.reset(); // 12-19 아이템 세트·방어력(기본값 없음/0 이면 아무것도 안 함)
  if (D.on && !D.selfplay && !PL.rep && !(PL.rec && PL.rec.on) && !PL.recStarting) { plRecBegin(); PL.rec.auto = true; plRecBtnSync(); }
}

// ---------------------------------------------------------------- 불러오기·화면
async function playEnter() {
  if (PL.on) return;
  PL.on = true; plAMode(false); PL.prevMode = ST.mode === 'play' ? 'fx' : ST.mode; ST.mode = 'play';
  if (!PL.saveCam) PL.saveCam = { yaw: cam.yaw, pitch: cam.pitch, dist: cam.dist, tx: cam.tx, ty: cam.ty, tz: cam.tz };
  cam.yaw = 0; cam.pitch = 1.0; cam.dist = 14;
  plBindInput(); plBuildUI();
  if (!PL.ready) {
    $('status').textContent = '플레이 자료 불러오는 중…';
    try {
      if (!PL.loading) PL.loading = (async () => {
        for (const f of PL_FX) await loadDef(f);
        if (plLook('P') === 'quantum' || plLook('A') === 'quantum') setTimeout(plQfxLoad, 1500); /* 웹: 시작을 늦추지 않게 뒤에서 받음(그동안은 지금 이펙트) */
        for (const a of PL_ANIM) await zLoadAnim(a);
        for (const a of PL_SEAM_CLIPS) if (Z.index[a]) await zLoadAnim(a);
        plReset(); PL.ready = true;
      })();
      await PL.loading;
    } catch (e) { ERRS.push('play ' + e); }
    $('status').textContent = '';
  }
  $('note').textContent = '우클릭 이동 · Q W E R 기술 · A/대상 우클릭 평타 · S 정지 · 화면 끝=맵 이동 · Space=제드 중심 · Shift+F 전체화면';
  PL.paused = false; $('playBtn').textContent = '일시정지';
}
function playLeave() {
  if (!PL.on) return;
  plRecStop(); plRepStop();
  PL.on = false; plAMode(false); ST.mode = PL.prevMode || 'fx';
  if (PL.saveCam) { Object.assign(cam, PL.saveCam); PL.saveCam = null; }
  PL.space = false; if (document.fullscreenElement && document.exitFullscreen) { try { document.exitFullscreen().catch(() => { }); } catch (e) { } }
  if (PL.ui) PL.ui.style.display = 'none';
  const f = document.getElementById('plFloats'); if (f) f.style.display = 'none';
  $('playBtn').textContent = ST.playing ? '일시정지' : '재생'; $('note').textContent = '';
}
function playReset() { if (!PL.ready) return; plReset(); }
function playTogglePause() { PL.paused = !PL.paused; $('playBtn').textContent = PL.paused ? '계속' : '일시정지'; }
function buildPlayList(L) {
  const rows = [['조작', ''], ['우클릭 (바닥)', '그 지점으로 이동 (누르고 끌면 계속 따라감)'], ['우클릭 (허수아비)', '그 대상 평타 (사거리까지 걸어가 연속)'], ['A → 왼쪽 클릭', 'A 를 누르면 조준 커서, 대상을 누르면 그 대상, 땅을 누르면 그 지점에서 가장 가까운 적을 평타 대상으로 (우클릭·S·Esc 로 취소)'],
    ['Q', '표창: 마우스 방향으로 발사. 살아 있는 그림자도 같이 던짐'], ['W', '그림자를 마우스 방향으로 날림 → 다시 W 로 그림자와 자리 교체'], ['E', '베기: 제드와 살아 있는 그림자가 같이 베기 (맞힌 대상 1명마다 W 쿨타임 3초 감소)'],
    ['R', '궁극기: 가장 가까운 허수아비(마우스 근처 우선)에 돌진·일격·표식, 3초 뒤 터짐. 시전 자리에 그림자'],
    ['S', '정지'], ['D', '6각형 그림자 그물: 마우스 근처 적(없으면 마우스 지점) 둘레 반지름 7에 그림자 6개, Q·E 재사용 대기 초기화. 결투 중엔 체력 50% 이하에서 45초에 한 번, 허수아비 연습엔 아무 때나'], ['F', '광란: 8.25초 동안 Q·W·E·R 재사용 대기 없음, 끝나면 네 스킬 재사용 대기 처음부터. 결투 중엔 체력 30% 이하에서 결투당 한 번, 허수아비 연습엔 아무 때나'], ['T', '요우무의 유령검을 골랐을 때 Wraith Step: 6초 이동속도 +20%, 재사용 45초 (오른쪽 위 옵션에서 내/AI 룬·아이템 아이콘(최대 6개)과 방어력 선택)'], ['카메라', '마우스를 화면(캔버스) 끝에 두면 그쪽으로 맵 이동 · Space 누르는 동안 제드 중심 · Shift+F 또는 버튼 = 전체화면'], ['휠', '확대·축소 (시점 회전 체크 시 왼쪽 끌기 = 회전)'], ['위쪽 체크', '제드 모델·그림자 모델·셰이더팩 모드·사람 상자(허수아비)·제드 배율은 그대로 적용'],
    ['쿨타임', '게임 값: Q 6초 · W 20초 · E 5초 · R 120초 (스킬 레벨 1 기준, 오른쪽 위에서 바꿈)'], ['그림자', '최대 4개, 수명 5.25초(R 그림자 9초). Q·E 를 따라 씀']];
  for (const [a, b] of rows) {
    if (!b) { const g = document.createElement('div'); g.className = 'grp'; g.textContent = a; L.appendChild(g); continue; }
    const r = document.createElement('div'); r.className = 'row'; r.style.cursor = 'default'; r.innerHTML = '<span class="nm" style="white-space:normal"><b>' + a + '</b><small style="display:block;margin:0">' + b + '</small></span>'; L.appendChild(r);
  }
}
function plBuildUI() {
  if (PL.ui) { PL.ui.style.display = ''; const f = document.getElementById('plFloats'); if (f) f.style.display = ''; return; }
  const st = document.createElement('style');
  st.textContent = '#plUI{position:absolute;left:0;right:0;bottom:8px;display:flex;flex-direction:column;align-items:center;gap:4px;pointer-events:none}#plSkills{display:flex;gap:8px}' +
    '.plK{position:relative;width:66px;height:66px;border:2px solid #3a4468;background:#141a2b;border-radius:6px;overflow:hidden;text-align:center;color:#e6e9f5}.plK b{display:block;font-size:22px;margin-top:4px}.plK small{display:block;font-size:11px;color:#9aa4c4}' +
    '.plK .cdv{position:absolute;left:0;right:0;bottom:0;background:rgba(0,0,0,.65)}.plK .cdt{position:absolute;left:0;right:0;top:22px;font-size:20px;font-weight:700;text-shadow:0 1px 3px #000}.plK.ready{border-color:#58d27a}.plK.swap{border-color:#7fb3ff;box-shadow:0 0 8px #5a8fe0}' +
    /* 12-20 이동 단계 표시 뺌 */
    '#plOpt{position:absolute;right:10px;top:8px;background:rgba(16,19,27,.85);border:1px solid #2c3350;border-radius:5px;padding:6px 8px;display:flex;flex-direction:column;gap:3px;font-size:12px}' +
    '.plBar{position:absolute;transform:translate(-50%,-100%);width:96px;text-align:center;font-size:11px;font-weight:700;color:#fff;text-shadow:0 1px 2px #000;pointer-events:none}.plBarB{position:relative;height:7px;background:rgba(0,0,0,.6);border:1px solid #000;margin-top:1px}.plBarB i{position:relative;z-index:1;display:block;height:100%;width:100%;background:#e8c440!important}.plBarB s{position:absolute;left:0;top:0;height:100%;width:100%;background:#d23a2e;transition:width .5s ease-out .35s}' +
    '#plFloats{position:absolute;inset:0;pointer-events:none;overflow:hidden}.plFloat{position:absolute;transform:translate(-50%,-100%);font-weight:700;font-size:15px;text-shadow:0 1px 3px #000,0 0 6px #000;white-space:nowrap}';
  document.head.appendChild(st);
  const cv = $('cv'), ui = document.createElement('div'); ui.id = 'plUI';
  ui.innerHTML = '<div id="plSkills">' + ['Q', 'W', 'E', 'R'].map(k => '<div class="plK" id="plK' + k + '"><b>' + k + '</b><small>' + PL_NAME[k] + '</small><div class="cdv"></div><div class="cdt"></div></div>').join('') + '</div>';
  cv.appendChild(ui); PL.ui = ui;
  const opt = document.createElement('div'); opt.id = 'plOpt';
  opt.innerHTML = '<label><input type="checkbox" id="plNoCd"> 쿨타임 없음</label><label><input type="checkbox" id="plKill"> 궁이 터질 때 항상 처치 연출</label><label class="pf"><span>스킬 레벨</span><select id="plRank"><option>1</option><option>2</option><option>3</option><option>4</option><option>5</option></select></label><button id="plCdReset" title="Q W E R 쿨타임을 지금 바로 0으로">지금 쿨타임 초기화</button>';
  ui.appendChild(opt); opt.style.pointerEvents = 'auto'; opt.parentNode.removeChild(opt); cv.appendChild(opt); PL.opt = opt;
  opt.querySelector('#plCdReset').addEventListener('click', e => { e.stopPropagation(); PL.cd = { Q: 0, W: 0, E: 0, R: 0 }; e.currentTarget.blur(); }); // 12-18 사용자 "쿨타임 초기화 버튼"(버튼 포커스가 Q/W 키를 먹지 않게 blur)
  plRecBuildUI(opt, cv); plDuelBuildUI(opt, cv);
  const fb = document.createElement('button'); fb.id = 'plFsBtn'; fb.textContent = '전체화면 (Shift+F)'; fb.title = '캔버스만 전체화면. 마우스를 화면 끝에 두면 맵 이동, Space 누르는 동안 제드 중심';
  fb.addEventListener('click', e => { e.stopPropagation(); plToggleFs(); e.currentTarget.blur(); }); opt.insertBefore(fb, opt.firstChild);
  const ch = document.createElement('div'); ch.style.cssText = 'color:#9aa4c4;font-size:11px'; ch.textContent = '카메라: 화면 끝 = 맵 이동 · Space 누름 = 제드 중심'; opt.insertBefore(ch, fb.nextSibling);
  const fl = document.createElement('div'); fl.id = 'plFloats'; cv.appendChild(fl);
  opt.addEventListener('mousedown', e => e.stopPropagation()); opt.addEventListener('contextmenu', e => e.stopPropagation());
  { const fr = document.createElement('div'); fr.innerHTML = '<label><input type="checkbox" id="plFltDmg"> 피해 숫자 보기 (흰색 = 제드, 붉은색 = 아이템)</label><label><input type="checkbox" id="plFltFb"> 적중·평타 글자 보기</label>';
    for (const [id, k] of [['plFltDmg', 'dmg'], ['plFltFb', 'fb']]) { const c = fr.querySelector('#' + id); c.checked = PL_FLT[k]; c.addEventListener('change', () => { PL_FLT[k] = c.checked; try { localStorage.setItem('plFloatOpt', JSON.stringify(PL_FLT)); } catch (_) {} c.blur(); }); }
    opt.insertBefore(fr, ch.nextSibling); } /* 12-19 피해 숫자·문구 켜고 끄기 */
  { const pr = document.createElement('div'); pr.innerHTML = '<label class="pf"><span>화면 끝 맵 이동 속도</span><span><input type="range" id="plPanK" min="0.3" max="4" step="0.1" style="width:110px;vertical-align:middle"> <span id="plPanKv"></span></span></label>';
    const r = pr.querySelector('#plPanK'), v = pr.querySelector('#plPanKv'); r.value = PL_PANK; v.textContent = (+PL_PANK).toFixed(1) + '배';
    r.addEventListener('input', () => { PL_PANK = +r.value; v.textContent = PL_PANK.toFixed(1) + '배'; try { localStorage.setItem('plPanK', String(PL_PANK)); } catch (_) {} });
    r.addEventListener('change', () => r.blur()); opt.insertBefore(pr, ch.nextSibling); } /* 12-19 맵 이동 속도 */
  /* 12-19 사용자 "옵션 창이 너무 커서 접고 펼 수 있게": 머리 버튼 하나만 남기고 접음, 상태는 브라우저에 기억 */
  const sty = document.createElement('style'); sty.textContent = '#plOpt.plFold>*:not(.plOptHead){display:none!important}.plOptHead{cursor:pointer;font-weight:700;text-align:left}'; document.head.appendChild(sty);
  const hd = document.createElement('button'); hd.className = 'plOptHead';
  const setFold = f => { opt.classList.toggle('plFold', f); hd.textContent = f ? '▸ 옵션 펼치기' : '▾ 옵션 접기'; try { localStorage.setItem('plOptFold', f ? '1' : '0'); } catch (_) {} };
  hd.addEventListener('click', e => { e.stopPropagation(); setFold(!opt.classList.contains('plFold')); if (opt.firstChild !== hd) opt.insertBefore(hd, opt.firstChild); e.currentTarget.blur(); });
  opt.insertBefore(hd, opt.firstChild); let f0 = false; try { f0 = localStorage.getItem('plOptFold') === '1'; } catch (_) {} setFold(f0);
  setTimeout(() => { try { plOptLayout(opt, hd, fb, ch); } catch (e) { ERRS.push('옵션 배치 ' + e); } }, 0); /* 12-20 소리·아이템 줄까지 다 만들어진 뒤 묶음으로 다시 배치 */
}
function plSetOptVis(v) { if (PL.opt) PL.opt.style.display = v ? '' : 'none'; }

// ---------------------------------------------------------------- 입력
function plTyping(e) { const t = e.target; if (!t || !t.tagName) return false; if (t.tagName === 'TEXTAREA' || t.isContentEditable) return true; if (t.tagName === 'INPUT') return !/^(checkbox|range|radio|button|color)$/i.test(t.type); return false; }
function plBindInput() {
  if (PL.binds) return; PL.binds = true;
  PL.mx = -1; PL.my = -1; PL.rdown = false; PL.rdownDummy = false;
  canvas.addEventListener('mousedown', e => { if (!PL.on || !PL.ready || PL.rep) return; if (e.button === 0 && PL.aMode) { e.preventDefault(); PL.mx = e.clientX; PL.my = e.clientY; plAttackClick(); return; } if (e.button === 2) { plAMode(false); PL.rdown = true; PL.mx = e.clientX; PL.my = e.clientY; plRight(false); } });
  window.addEventListener('mouseup', e => { if (e.button === 2) PL.rdown = false; });
  document.addEventListener('mouseleave', () => { PL.out = true; }); document.addEventListener('mouseenter', () => { PL.out = false; });
  window.addEventListener('blur', () => { PL.space = false; });
  window.addEventListener('resize', plUpdRect); document.addEventListener('fullscreenchange', () => { plUpdRect(); const b = document.getElementById('plFsBtn'); if (b) b.textContent = document.fullscreenElement ? '전체화면 나가기 (Esc)' : '전체화면 (Shift+F)'; });
  if (window.ResizeObserver) new ResizeObserver(plUpdRect).observe(canvas); plUpdRect();
  window.addEventListener('keydown', e => { // 스페이스 = 제드 중심, Shift+F = 전체화면 (입력 칸 포커스면 무시)
    if (!PL.on) return; if (plTyping(e)) return; /* 12-19 체크·막대·목록을 누른 뒤에도 키가 먹게: 글자 입력 칸만 무시 */
    if (e.code === 'Space') { e.preventDefault(); PL.space = true; } else if (e.code === 'KeyF' && e.shiftKey && !e.repeat) { e.preventDefault(); plToggleFs(); }
    else if ((e.code === 'KeyD' || e.code === 'KeyF') && !e.shiftKey && !e.ctrlKey && !e.altKey && !e.metaKey && !e.repeat) { e.preventDefault(); if (e.code === 'KeyD') plNetTry(); else plFrenzyTry(); } /* 12-19 사용자: D = 대상에게서 6각형 그림자 그물, F = 광란(재사용 대기 없음) */
  });
  window.addEventListener('keyup', e => { if (e.code === 'Space') { if (PL.on) e.preventDefault(); PL.space = false; } });
  window.addEventListener('mousemove', e => { PL.out = false; PL.mx = e.clientX; PL.my = e.clientY; if (PL.on && PL.ready && !PL.rep && PL.rdown && !PL.rdownDummy) plRight(true); });
  window.addEventListener('keydown', e => {
    if (!PL.on || !PL.ready || PL.rep || e.repeat) return;
    if (plTyping(e)) return; /* 12-19 체크·막대·목록을 누른 뒤에도 키가 먹게: 글자 입력 칸만 무시 */
    const c = e.code;
    if (c === 'KeyQ' || c === 'KeyW' || c === 'KeyE' || c === 'KeyR') { e.preventDefault(); plSkillKey(c.charAt(3)); }
    else if (c === 'KeyA') { e.preventDefault(); plAttackKey(); }
    else if (c === 'Escape' && PL.aMode) { plAMode(false); }
    else if (c === 'KeyS') { plAMode(false); PL.me.rChase = null; PL.me.goal = null; PL.me.atk = null; plRecPush({ a: 'stop', ok: true }, null, plMouseGround()); if (PL.rec) PL.rec.lm = null; }
    /* 12-20 사용자 "이동속도는 정할 수 없게": 1~4 키 이동 단계 선택 뺌(플레이어는 항상 달리기, 유령검 중에만 질주). 옛 기록의 tier 줄은 다시 보기에서 그대로 읽음 */
  });
}
function plRay(cx, cy) {
  const r = canvas.getBoundingClientRect(); if (!PL.V || cx < r.left || cx > r.right || cy < r.top || cy > r.bottom) return null;
  const nx = (cx - r.left) / r.width * 2 - 1, ny = 1 - (cy - r.top) / r.height * 2, th = Math.tan(25 * D2R), asp = canvas.width / canvas.height;
  const f = PL.fwdv, V = PL.V;
  let dx = f[0] + V.r[0] * nx * th * asp + V.u[0] * ny * th, dy = f[1] + V.r[1] * nx * th * asp + V.u[1] * ny * th, dz = f[2] + V.r[2] * nx * th * asp + V.u[2] * ny * th;
  const l = Math.hypot(dx, dy, dz); dx /= l; dy /= l; dz /= l;
  return { o: PL.eye, d: [dx, dy, dz] };
}
function plGround(ray) { if (!ray || ray.d[1] > -1e-4) return null; const s = -ray.o[1] / ray.d[1]; return { x: ray.o[0] + ray.d[0] * s, z: ray.o[2] + ray.d[2] * s }; }
function plPickDummy(ray) {
  if (!ray) return null; let best = null, bd = 1e9;
  for (const d of plFoes()) {
    if (d.dead) continue; const lo = [d.x - 0.9, 0, d.z - 0.9], hi = [d.x + 0.9, 2.1, d.z + 0.9]; let t0 = 0, t1 = 1e9, ok = true;
    for (let i = 0; i < 3; i++) { const o = ray.o[i], dd = ray.d[i]; if (Math.abs(dd) < 1e-9) { if (o < lo[i] || o > hi[i]) { ok = false; break; } continue; } let a = (lo[i] - o) / dd, b = (hi[i] - o) / dd; if (a > b) { const t = a; a = b; b = t; } t0 = Math.max(t0, a); t1 = Math.min(t1, b); if (t0 > t1) { ok = false; break; } }
    if (ok && t0 < bd) { bd = t0; best = d; }
  }
  return best;
}
function plMouseGround() { if (PL.rep) return PL.rep.mouse; return plGround(plRay(PL.mx, PL.my)); }
function plRight(dragOnly) {
  const ray = plRay(PL.mx, PL.my); if (!ray) return;
  if (!dragOnly) { const d = plPickDummy(ray); if (d) { PL.rdownDummy = true; plCmd({ kind: 'atk', d }); return; } PL.rdownDummy = false; }
  const g = plGround(ray); if (g) plCmd({ kind: 'move', g, drag: !!dragOnly });
}
/* 12-19 사용자 "A 는 바로 때리지 말고 A 누르고 클릭해야 대상 지정(땅을 누르면 그 지점에서 가장 가까운 적)": A = 공격 지정 모드(커서 조준), 왼쪽 클릭으로 대상 지정, 우클릭·S·Esc 로 취소 */
/* 12-21 사용자 "마우스 커서가 안보여서 적당한 삼각형 커서": 끝점 = 왼쪽 위(2,2). 32px 를 넘기면 화면 끝에서 브라우저가 기본 커서로 되돌리므로 32 고정. A 조준 중엔 빨강 */
const plCur = c => 'url("data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><path d="M2.5 2.5L29 14L14 29Z" fill="' + c + '" stroke="#000" stroke-width="5" stroke-linejoin="round"/><path d="M2.5 2.5L29 14L14 29Z" fill="' + c + '" stroke="#fff" stroke-width="2" stroke-linejoin="round"/></svg>') + '") 2 2, ';
const PL_CUR = plCur('#19e6c4') + 'default', PL_CUR_A = plCur('#ff3b3b') + 'crosshair';
function plAMode(on) { PL.aMode = !!on; if (canvas) canvas.style.cursor = !PL.on ? '' : on ? PL_CUR_A : PL_CUR; }
function plAttackKey() { plAMode(true); }
function plAttackClick() {
  plAMode(false); const ray = plRay(PL.mx, PL.my); if (!ray) return;
  const hit = plPickDummy(ray); if (hit) { plCmd({ kind: 'atk', d: hit }); return; }
  plAttackAt(plGround(ray));
}
function plAttackAt(g) { let best = null, bd = 1e9; const m = PL.me;
  for (const d of plFoes()) { if (d.dead) continue; const r = g ? Math.hypot(d.x - g.x, d.z - g.z) : Math.hypot(d.x - m.x, d.z - m.z); if (r < bd) { bd = r; best = d; } }
  if (best) plCmd({ kind: 'atk', d: best });
}
function plSkillKey(k) { plCmd({ kind: 'skill', k, at: PL.t }); }

// ---------------------------------------------------------------- 명령(취소 가능 틱 전에는 예약)
function plCmd(c) {
  const m = PL.me, a = m.act; if (m.dead || PL.duel.over || PL.t < (PL.duel.startAt || 0)) return; if (c.kind === 'move' || c.kind === 'atk') m.rChase = null; // AI 대결이 끝나면 입력 없음(다시 누르기)
  if (c.kind === 'move') {
    PL.marker = { x: c.g.x, z: c.g.z, t: PL.t };
    if (!a || a.strafe) { m.goal = { x: c.g.x, z: c.g.z }; m.atk = null; plRecMove(c); if (a && PL.t >= a.cancelAt) plEndAct(false); return; }
    if (PL.t < a.cancelAt) { PL.pend = c; return; }
    plEndAct(false); m.goal = { x: c.g.x, z: c.g.z }; m.atk = null; plRecMove(c); return;
  }
  if (c.kind === 'skill' && c.k === 'R' && PL.shadows.some(s => plR2Lock(s) && !s.swapped && !s.fade)) { plRecPush({ a: 'R2', ok: false, why: 'lock' }, null, plMouseGround()); return; } /* 12-22 도착 0.5초 전 R2 는 무시(하던 동작·예약에 영향 없음) */
  if (c.kind === 'skill' && a && a.type === 'R' && PL.t < a.cancelAt) { if (c.k === 'Q') m.waitQ = null; m.rq = (m.rq || []).filter(k => k !== c.k).concat(c.k); return; } /* 12-22 궁으로 지정 불가인 동안 누른 스킬은 순서대로 예약, 나타난 뒤 모두 나감 */
  if (c.kind === 'skill' && c.k === 'W' && plWFlying()) { m.waitW = PL.t; return; } /* 12-20 사용자 "W가 나갈 때 W를 누르면 예약, 도착 후 알아서 이동": 도착 전엔 교체 안 하고 예약만 */
  // W 시전 중·그림자 비행 중에 누른 E 는 별도 대기(뒤에 Q 를 눌러도 지워지지 않음), 그림자 도착 뒤 시전
  if (c.kind === 'skill' && c.k === 'E' && plReady('E') && PL.shadows.some(s => s.kind === 'W' && s.dash && !s.fade)) { m.waitE = PL.t; return; }
  /* 12-22 사용자 "q도 e처럼 타이밍 맞게 누르면 예약": W 시전·그림자 비행·평타 등으로 아직 못 쓰는 Q 는 전용 칸에 예약(뒤이은 이동·공격 명령에 안 지워짐) */
  if (c.kind === 'skill' && c.k === 'Q' && plReady('Q') && (PL.shadows.some(s => s.kind === 'W' && s.dash && !s.fade) || (a && PL.t < a.cancelAt && !plOverlapOk(a, 'Q')))) { m.waitQ = PL.t; return; }
  if (c.kind === 'skill' && a && PL.t < a.cancelAt && plOverlapOk(a, c.k)) { if (a.type !== 'R') plEndAct(false); plCast(c.k, a.type === 'R'); return; } /* 12-19 겹쳐 쓰기 */
  if (a && PL.t < a.cancelAt) { PL.pend = c; return; }
  if (a) plEndAct(false);
  if (c.kind === 'atk') { m.atk = c.d; m.goal = null; plRecPush({ a: 'AA', ok: true }, c.d, plMouseGround()); if (PL.rec) PL.rec.lm = null; return; }
  if (c.kind === 'skill') plCast(c.k);
}
/* 12-19 사용자 "W로 이동(W2)·궁 이동(R)·E 는 다른 스킬과 겹쳐도 됨, 누르는 순간 Q 등이 같이": 교체·E·R 동작 중에도 Q·E 를 바로 시전,
   E 와 W2·R2 는 다른 동작(Q·평타 등) 중에도 바로. R 이동 중에는 R 동작(이동·숨김)을 끊지 않고 Q·E 만 겹침(교체는 R 판정 뒤). */
function plOverlapOk(a, k) {
  const swapK = (k === 'W' || k === 'R') && PL.shadows.some(s => s.kind === k && !s.swapped && !s.fade && !s.dash);
  if (!swapK && !plReady(k)) return false; /* 12-19 리뷰: 재사용 대기 중이면 하던 동작을 끊지 않음 */
  if (a.type === 'R') return false; /* 12-22 사용자: 궁으로 지정 불가인 동안 스킬 시전 불가(누른 것은 예약, 나타난 뒤 나감) */
  if (a.type === 'SWAP' || a.type === 'E') return k === 'Q' || k === 'E' || swapK;
  return k === 'E' || swapK;
}
function plPending() {
  const c = PL.pend; if (!c) return; const a = PL.me.act;
  if (c.kind === 'skill' && PL.t - c.at > 1.0) { PL.pend = null; return; }
  if (a && PL.t < a.cancelAt) return;
  PL.pend = null; plCmd(c);
}

// ---------------------------------------------------------------- 효과·일정
function plAt(sec, fn) { const z = PL.cur; PL.sched.push({ t: sec, fn: z && z !== PL.zp ? () => plRun(z, fn) : fn }); PL.sched.sort((a, b) => a.t - b.t); }
function plFx(name, mode, a, fyaw, owner) {
  const qn = qfxName(name, plLook(PL.cur && PL.cur === PL.za ? 'A' : 'P')); if (qn !== name && !(RES.defs && RES.defs[qn])) plQfxLoad(); /* 12-22 쓰는 제드 외형이 양자면 양자 이펙트 */
  const def = RES.defs && (RES.defs[qn] || RES.defs[name]); if (!def) return null;
  const fx = new Fx(def, ++PL.seed), L = { fx, name, mode, a, fyaw, owner }; PL.fxs.push(L); plAnchor(L, true); return L;
}
let plQfxP = null;
function plQfxLoad() { return plQfxP || (plQfxP = (async () => { const q = [...QFX], w = async () => { while (q.length) { const n = q.shift(); try { await loadDef('q68_' + n); } catch (e) { ERRS.push('q68 ' + n + ' ' + e); } } }; await loadDef('q68_' + q.shift()); await Promise.all([w(), w(), w(), w()]); })()); }
function plAnchor(L, first) {
  const fx = L.fx; if (fx.ending && !first) return;
  if (L.mode === 'on' || first) {
    const p = L.a(); if (!p) { fx.ending = true; return; }
    fx.ax = p.x; fx.ay = p.y; fx.az = p.z;
    if (L.fyaw || first) { const r = p.yaw * D2R; fx.cy = Math.cos(r); fx.sy = Math.sin(r); }
  }
}
function plStopFx(name, owner, kill) { for (let i = PL.fxs.length - 1; i >= 0; i--) { const L = PL.fxs[i]; if (L.name === name && (!owner || L.owner === owner)) { if (kill) { L.fx.release(); PL.fxs.splice(i, 1); } else L.fx.ending = true; } } }
const plAtPos = (x, y, z, yaw) => () => ({ x, y, z, yaw });
/* 12-19 사용자 "평타/적중 등의 피드백을 켜고 끌 수 있게": 숫자(-123) = 피해 숫자, 나머지 글자 = 적중·상태 문구. 옵션 창 체크로 각각 켜고 끔(브라우저에 기억) */
const PL_FLT = (() => { let o = { dmg: true, fb: true }; try { const v = JSON.parse(localStorage.getItem('plFloatOpt') || 'null'); if (v) o = Object.assign(o, v); } catch (_) {} return o; })();
function plFloat(x, y, z, text, color, force) {
  if (!force && !(/^-\d/.test(String(text)) ? PL_FLT.dmg : PL_FLT.fb)) return; /* force = 사용 불가 안내(항상 보임) */
  const el = document.createElement('div'); el.className = 'plFloat'; el.textContent = text; el.style.color = color || '#fff';
  const c = document.getElementById('plFloats'); if (c) c.appendChild(el); PL.floats.push({ el, x, y, z, t: PL.t });
}

// ---------------------------------------------------------------- 그림자(ZedShadow)
function plLiveSh() { return PL.shadows.filter(s => !s.fade && s.kind !== 'DASH'); }
function plSpawnShadow(x, z, yaw, kind, lifeTicks, nocap) {
  const live = plLiveSh().filter(s => s.kind !== 'DASH'); while (!nocap && live.length >= 4) plFadeSh(live.shift()); // spawnShadow: 4개 넘으면 가장 오래된 것부터 fadeOut
  const s = { id: ++PL.shId, kind, x, z, yaw, born: PL.t, life: TK(lifeTicks), segs: [{ at: PL.t, anim: 'shadow_idle', loop: true }], hide: false, riseAt: null, fade: null, swapped: false, dash: null, path: null, alphaFn: null, skinFn: null };
  PL.shadows.push(s); return s;
}
function plShOwn(s) { return () => (s.gone ? null : { x: s.x, y: 0, z: s.z, yaw: s.yaw }); } // gone = 제거됨(어느 제드 목록에 있든 같게)
function plFadeSh(s) { if (s.fade) return; s.fade = { at: PL.t }; }
function plRemoveSh(s, poof) {
  const i = PL.shadows.indexOf(s); if (i < 0) return; PL.shadows.splice(i, 1); s.gone = true;
  for (const n of ['w_tar', 'w_cloneswap_buf', 'r_cloneswap_buf', 'clone_idle', 'w_mis']) plStopFx(n, s, true);
  if (poof && PL_CLONE_DEATH) plFx('clonedeath', 'hit', plAtPos(s.x, 0, s.z, s.yaw), false, null);
}
function plShAim(s, tx, tz) { if (Math.hypot(tx - s.x, tz - s.z) > 1e-3) s.yaw = FACE(tx - s.x, tz - s.z); }
function plShAnim(s, anim, lenTicks) { s.segs = s.segs.filter(x => x.at <= PL.t); s.segs.push({ at: PL.t, anim }); s.segs.push({ at: PL.t + TK(lenTicks), anim: 'shadow_idle', loop: true }); }
function plShArrive(s) { // ZedShadow.cancelDash + 도착: W_Mis 멈춤, W_tar·W_CloneSwap_buf 붙임, rise
  s.dash = null; s.hide = false; s.riseAt = PL.t; s.segs = [{ at: PL.t, anim: 'shadow_idle', loop: true }];
  plStopFx('w_mis', s, false);
  plFx('w_tar', 'on', plShOwn(s), true, s); plFx('w_cloneswap_buf', 'on', plShOwn(s), true, s);
  if (PL_CLONE_IDLE) plFx('clone_idle', 'on', plShOwn(s), true, s);
}
function plStepShadows(dt) {
  const now = PL.t;
  for (const s of PL.shadows.slice()) {
    if (s.fade) { if (now >= s.fade.at + FADE_T) plRemoveSh(s, true); continue; }
    if (now >= s.born + s.life) { plFadeSh(s); continue; }
    if (s.dash) {
      const d = s.dash, dx = d.x - s.x, dz = d.z - s.z, len = Math.hypot(dx, dz), st = (s.spd || 2.5) * 20 * dt; // 틱당 2.5(AI 그물 그림자는 s.spd)
      if (len <= st) { s.x = d.x; s.z = d.z; plShArrive(s); } else { s.x += dx / len * st; s.z += dz / len * st; }
    }
    if (s.path && s.kind === 'DASH') { const p = s.path(now); if (!p.vis && now > s.born + 0.3) plRemoveSh(s, true); }
  }
}
function plShState(s) {
  const now = PL.t; let x = s.x, z = s.z, yaw = s.yaw, vis = !s.hide;
  if (s.path) { const p = s.path(now); x = p.x; z = p.z; yaw = p.yaw; vis = p.vis; }
  let alpha = SH_A;
  if (s.alphaFn) alpha = s.alphaFn(now); else if (s.riseAt !== null) alpha = shRise(now, s.riseAt);
  if (s.fade) alpha = alpha * shFade(now, s.fade.at) * (s.alphaFn ? 1 : 1) ;
  return { x, z, yaw, vis, alpha, skin: s.skinFn ? s.skinFn(now) : 'shadow' };
}

// ---------------------------------------------------------------- 기술
const plRank = () => { const e = document.getElementById('plRank'); return e ? +e.value : 1; };
const plNoCd = () => { const e = document.getElementById('plNoCd'); return e && e.checked; };
const plAs = () => { const e = document.getElementById('plAs'); return e ? plClamp(+e.value || 1.2, 0.5, 2.5) : 1.2; };
const plCdr = () => { const e = document.getElementById('plCdr'); return e ? plClamp(+e.value || 0, 0, 100) : 0; }; // 12-18 사용자 "쿨타임 감소량": 단순 % 감소(쿨 × (1−감소/100))
function plCdSec(k) { const a = PL_CD[k]; return a[Math.min(a.length, plRank()) - 1] * (1 - plCdr() / 100); }
function plReady(k) { return plNoCd() || PL.t >= PL.cd[k]; }
function plStartCd(k) { PL.cd[k] = PL.t + plCdSec(k); }
const plWFlying = () => PL.shadows.some(s => s.kind === 'W' && s.dash && !s.swapped && !s.fade); // W 그림자가 지정한 자리로 날아가는 중
function plCast(k, keepAct) {
  const m = PL.me, g = PL.rAim || plMouseGround();
  if (k === 'W' && plWFlying()) { PL.me.waitW = PL.t; return; } /* 12-20 도착 전 W2 금지, 예약만 */
  if (k === 'W' || k === 'R') { const sh = PL.shadows.find(s => s.kind === k && !s.swapped && !s.fade && (k !== 'R' || s.born + s.life - PL.t > 1.25)); /* 12-19 위키: R 그림자 마지막 1.25초엔 R2 불가 */ if (sh) { plRecPush({ a: k + '2', ok: true }, null, g); return plSwap(sh, g); } } // 12-18 R 재시전 = R 그림자와 자리 교체(W 와 같은 방식, 쿨 없음)
  // 12-18 사용자 "WE를 하면 그림자가 무조건 생성 후에 E": 날아가는 W 그림자가 있으면 도착(생성)할 때까지 E 를 미뤘다가 같이 벰
  if (k === 'E' && plReady(k) && PL.shadows.some(s => s.kind === 'W' && s.dash && !s.fade)) { PL.me.waitE = PL.t; return; } // 다른 입력(Q 등)이 와도 지워지지 않게 예약 칸과 따로
  if (!plReady(k)) { plRecPush({ a: k, ok: false, why: 'cd' }, k === 'R' ? plPickR(g) : null, g); return; }
  if (k === 'R' && !PL.rAim && g) { let nm = null, nd = 3; for (const d of plFoes()) { if (d.dead || PL.t < (d.rUntil || 0)) continue; const r = Math.hypot(d.x - g.x, d.z - g.z); if (r <= nd) { nd = r; nm = d; } } if (nm && Math.hypot(nm.x - m.x, nm.z - m.z) > PL_R_RANGE) { m.rChase = nm; m.atk = null; plRecPush({ a: k, ok: true, why: 'chase' }, nm, g); return; } } /* 마우스가 가리킨 적이 사거리 밖이면 다른 적 말고 그 적을 쫓음 */
  if (k === 'R' && !plPickR(g)) { const ct = PL.rAim ? null : plRChaseTarget(g); if (ct) { m.rChase = ct; m.atk = null; plRecPush({ a: k, ok: true, why: 'chase' }, ct, g); return; } plRecPush({ a: k, ok: false, why: 'range' }, null, g); return; } /* 12-19 사용자 "R 누르면 알아서 대상에게 가서 최대 사거리에서 R": 사거리 밖이면 다가가다 사거리에 들면 시전 */
  if (!PL.rAim) plRecPush({ a: k, ok: true }, k === 'R' ? plPickR(g) : null, g); /* 12-19 리뷰: 추적 끝 시전은 chase 기록이 재생에서 다시 만듦 → 이중 기록 막음 */
  if (k === 'Q') plQ(g, keepAct); else if (k === 'W') plW(g); else if (k === 'E') plE(g, keepAct); else if (k === 'R') plR(g);
}
function plFace(g) { const m = PL.me; if (g && Math.hypot(g.x - m.x, g.z - m.z) > 1e-3) m.yaw = FACE(g.x - m.x, g.z - m.z); }
function plMakeAct(type, anim, extra) {
  const m = PL.me, len = tmLen(anim, Z.index[anim] ? Z.index[anim].len * 20 : 20), cancel = tmA(anim).cancel;
  m.tail = null; m.fin = null; m.seam = null;
  m.act = Object.assign({ type, anim, t0: PL.t, len: TK(len), cancelAt: PL.t + TK(cancel !== undefined ? cancel : len), strafe: true }, extra || {});
  return m.act;
}
function plEndAct(natural) {
  const m = PL.me, a = m.act; m.act = null; if (!a) return;
  // 기술 끝 동작은 다음 갱신에서 이동/정지를 보고 고른다(m.fin). 방향판(_0/_90…)·_fast 는 원래 기술 이름으로.
  if (a.type === 'Q' || a.type === 'E' || a.type === 'AA') m.fin = { base: a.anim.replace('_fast', '').replace(/_(0|90|m90|180|m180)$/, ''), natural, t0: PL.t };
}
function plMoveDir() { const m = PL.me; if (!m.goal) return null; const dx = m.goal.x - m.x, dz = m.goal.z - m.z, l = Math.hypot(dx, dz); return l < 1e-3 ? null : { x: dx / l, z: dz / l }; }
// Q: QAct — 시작 0 에 조준·동작·쿨, 판정 틱(timing judge 5)에 제드와 그림자 표창 발사
// 12-18 이동 중 시전: 이동 방향(몸 방향 기준) → 방향판 이름 꼬리. Q 와 같은 판정(QAct.qAnim / Anim.moveDir): 앞 ±45도 '0', 오른쪽 '90', 왼쪽 'm90', 뒤 '180'(오른쪽)/'m180'(왼쪽). 서 있으면 null.
function plDirTag() {
  const m = PL.me, v = plMoveDir(); if (!v) return null;
  const f = plFwd(m.yaw), fw = v.x * f.x + v.z * f.z, lf = v.x * Math.cos(m.yaw * D2R) + v.z * Math.sin(m.yaw * D2R);
  return fw >= 0.7071 ? '0' : fw <= -0.7071 ? (lf > 0 ? 'm180' : '180') : (lf > 0 ? 'm90' : '90');
}
// 기술 base 의 방향판(파일에 있을 때만), W 앞 = shadow_cast_move
function plMoveAnim(base) { const d = plDirTag(); if (d === null) return base; if (base === 'shadow_cast' && d === '0') return 'shadow_cast_move'; const n = base + '_' + d; return Z.index[n] ? n : base; }
function plQ(g, keepAct) {
  const m = PL.me; if (!keepAct) plFace(g);
  let anim = 'shuriken'; const v = plMoveDir();
  if (v) { const f = plFwd(m.yaw), fw = v.x * f.x + v.z * f.z, lf = v.x * Math.cos(m.yaw * D2R) + v.z * Math.sin(m.yaw * D2R); anim = fw >= 0.7071 ? 'shuriken' : fw <= -0.7071 ? (lf > 0 ? 'shuriken_m180' : 'shuriken_180') : (lf > 0 ? 'shuriken_m90' : 'shuriken_90'); }
  if (!keepAct) plMakeAct('Q', anim, {}); plStartCd('Q');
  const aim = g ? { x: g.x, z: g.z } : null, cid = ++PL.castId;
  for (const s of plLiveSh()) { if (aim) plShAim(s, aim.x, aim.z); plShAnim(s, 'shuriken', tmLen('shuriken', 17)); }
  plAt(PL.t + TK(tmJudge(anim, 5)), () => {
    const aim2 = PL.cur !== PL.zp && PL.cur.aimQ ? PL.cur.aimQ : aim; // AI 는 잠금 틱에 정한 조준(aim 명령)
    plFire(m, aim2, cid, true);
    for (const s of plLiveSh()) plFire(s, aim2, cid, false);
  });
}
function plFire(src, aim, cid, mine) {
  const f0 = aim && Math.hypot(aim.x - src.x, aim.z - src.z) > 1e-3 ? (() => { const l = Math.hypot(aim.x - src.x, aim.z - src.z); return { x: (aim.x - src.x) / l, z: (aim.z - src.z) / l }; })() : plFwd(src.yaw);
  const ox = src.x + f0.x * 1.2, oz = src.z + f0.z * 1.2, oy = 2.6;
  const ax = aim ? aim.x : ox + f0.x * 20 * PL_RK, az = aim ? aim.z : oz + f0.z * 20 * PL_RK;
  const h = Math.hypot(ax - ox, az - oz), pitch = plClamp(Math.atan2(0.9 - oy, h), -0.61, 0.61); // 위아래 35도까지(RazorShuriken.fire)
  const sh = { x: ox, y: oy, z: oz, dx: f0.x * Math.cos(pitch), dy: Math.sin(pitch), dz: f0.z * Math.cos(pitch), yaw: FACE(f0.x, f0.z), trav: 0, level: aim ? h / Math.cos(pitch) : -1, hits: new Set(), pierced: 0, cid, icid: mine ? cid : ++PL.castId, alive: true, own: PL.cur }; /* 12-19 그림자 표창은 아이템·룬 타수를 따로 셈(icid), 두 번 맞음 표시는 cid */
  PL.shots.push(sh);
  sh.fx = plFx('q_mis', 'on', () => (sh.alive ? { x: sh.x, y: sh.y, z: sh.z, yaw: sh.yaw } : null), true, sh);
}
function plSegBox(s0, s1, lo, hi) {
  let t0 = 0, t1 = 1;
  for (let i = 0; i < 3; i++) { const o = s0[i], d = s1[i] - s0[i]; if (Math.abs(d) < 1e-9) { if (o < lo[i] || o > hi[i]) return false; continue; } let a = (lo[i] - o) / d, b = (hi[i] - o) / d; if (a > b) { const t = a; a = b; b = t; } t0 = Math.max(t0, a); t1 = Math.min(t1, b); if (t0 > t1) return false; }
  return true;
}
function plStepShots(dt) {
  for (let i = PL.shots.length - 1; i >= 0; i--) {
    const s = PL.shots[i]; let st = 30 * dt; // 틱당 1.5
    const p0 = [s.x, s.y, s.z], p1 = [s.x + s.dx * st, s.y + s.dy * st, s.z + s.dz * st];
    const own = s.own, mine = own === PL.zp, foes = own === PL.za ? PL.foesA : PL.foesP;
    for (const d of foes) {
      if (d.dead || s.hits.has(d.id)) continue;
      if (d.zed && d.zd && d.zd.ai) { // 12-18 AI 를 노린 Q 가 가장 가까운 자리를 지나 멀어지면 '빗나감' 을 AI 에 알림(교체·이동 회피 성공 집계)
        const dd = Math.hypot(d.x - s.x, d.z - s.z);
        if (s.pd !== undefined && dd > s.pd && s.md < 3.5 && !s.ms) { s.ms = 1; d.zd.ai.event({ type: 'miss', skill: 'Q', minD: s.md }); }
        s.md = Math.min(s.md === undefined ? 99 : s.md, dd); s.pd = dd;
      }
      if (!plSegBox(p0, p1, [d.x - 0.3 - 1.1, -0.5, d.z - 0.3 - 1.1], [d.x + 0.3 + 1.1, 1.8 + 0.5, d.z + 0.3 + 1.1])) continue; // 대상 상자 inflate(1.1, 0.5, 1.1)
      s.hits.add(d.id); const first = s.pierced === 0; s.pierced++; d.flash = PL.t; d.hits++; if (!d.zed && typeof PLI !== 'undefined') PLI.dummy(d, own.me, PL.dm.q * (first ? 1 : 0.6), 'Q', s.icid); // 12-19 허수아비도 아이템 처리
      const q = PL.qHit[d.id], twice = q && q.cid === s.cid && PL.t - q.t <= 2.0; PL.qHit[d.id] = { cid: s.cid, t: PL.t };
      plRun(own, () => plFx(twice ? 'q_tar_double' : 'q_tar', 'hit', plAtPos(d.x, 0.9, d.z, s.yaw), false, null)); /* 12-22 쏜 제드의 외형을 따름 */
      if (mine) plRecPush({ r: 'Q_hit', first, twice: !!twice, pierced: s.pierced }, d, null);
      const qOk = d.zed && plDmg(d, own.me, PL.dm.q * (first ? 1 : 0.6), true, 'Q', s.icid); if (qOk && own.ai) own.ai.event({ type: 'landed', skill: 'Q', onTarget: true, targetId: 0 });
      if (qOk && PL.duel && PL.duel.rcdQ) { if (own.ai) own.ai.event({ type: 'rcd', ticks: 100 }); else if (own === PL.zp) PL.cd.R = Math.max(PL.t, PL.cd.R - 5); } /* 12-20 사용자 "마크 인게임 규칙: 표창 1개 적중마다(그림자 표창 따로) R 쿨 5초 감소, 학습에도, 3D 룸엔 안 넣음": 자기 대전(selfplay_m 의 D.rcdQ)에서만 */
      plFloat(d.x, 2.2, d.z, twice ? 'Q 적중 (두 번째)' : first ? 'Q 적중' : 'Q 관통 60%', '#e0b8ff');
    }
    s.x = p1[0]; s.y = p1[1]; s.z = p1[2]; s.trav += st;
    if (s.level >= 0 && s.trav >= s.level && s.dy !== 0) { const l = Math.hypot(s.dx, s.dz) || 1; s.dx /= l; s.dz /= l; s.dy = 0; }
    if (s.trav >= 20 * PL_RK) { s.alive = false; if (s.fx) s.fx.fx.ending = true; PL.shots.splice(i, 1); }
  }
}
// W: WAct — 판정 틱(shadow_cast 4)에 제드 자리에서 그림자 생성, 틱당 2.5 로 날아가(몸은 숨김, W_Mis) 도착하면 W_tar·W_CloneSwap_buf·rise
function plW(g) {
  const m = PL.me; plFace(g);
  const anim = plMoveAnim('shadow_cast'); // 12-18 이동 중 방향판(앞 = shadow_cast_move)
  plMakeAct('W', anim, {}); plStartCd('W');
  const aim = g ? { x: g.x, z: g.z } : null;
  if (!PL.cur.ai) plWShadow(m, aim); /* 12-19 사용자 "W 명령이 눌리자 마자 W가 나가게": 그림자 즉시 발사 */ // AI 는 판정 틱의 aim 명령(목적지 확정)이 그림자를 만든다
}
function plWShadow(m, aim) { // 판정 틱: 제드 자리에서 그림자 생성, 목적지로 날려 보냄(거리 2.5~14)
  const f = aim && Math.hypot(aim.x - m.x, aim.z - m.z) > 1e-3 ? (() => { const l = Math.hypot(aim.x - m.x, aim.z - m.z); return { x: (aim.x - m.x) / l, z: (aim.z - m.z) / l, d: l }; })() : Object.assign(plFwd(m.yaw), { d: PL_W_MAX });
  const D = plClamp(f.d, 2.5, PL_W_MAX);
  const s = plSpawnShadow(m.x, m.z, FACE(f.x, f.z), 'W', 105);
  s.hide = true; s.dash = { x: m.x + f.x * D, z: m.z + f.z * D };
  if (typeof floorShadowEnd === 'function') { const q = floorShadowEnd(m.x, m.z, s.dash.x, s.dash.z, PL_W_MAX); s.dash.x = q[0]; s.dash.z = q[1]; } /* 12-19 W 목적지가 벽이면 벽 너머(사거리 14 안) 또는 벽 앞 */
  plFx('w_mis', 'on', plShOwn(s), true, s); return s;
}
// SwapAct: 교환 동작(swap), 몇 틱 뒤 제드와 그림자 위치 맞바꿈 + CloneSwap(두 자리)
/* 12-22 사용자 "R2는 R 도착 0.5초 이후부터": R 시전 1초 뒤 도착 + 0.5초 동안은 R 그림자와 교체 불가(AI 포함) */
const plR2Lock = s => !!s && s.kind === 'R' && PL.t - s.born < 1.5 - 1e-6;
function plSwap(sh, g, delay) { // delay = AI 가 정한 교환 지연(틱), 없으면 5
  if (sh && sh.kind === 'W' && sh.dash) return; /* 12-20 날아가는 W 그림자와는 교체 불가(AI 포함) */
  if (plR2Lock(sh)) return;
  if (sh && sh.kind === 'R' && sh.born + sh.life - PL.t <= 1.25) return; /* 12-19 위키: R 그림자 마지막 1.25초엔 교체 불가(AI 포함) */
  const m = PL.me; if (g) plFace(g);
  plMakeAct('SWAP', 'swap', { len: Z.index.swap.len, cancelAt: PL.t + 0.25 });
  m.tail = null;
  plAt(PL.t + TK(delay !== undefined ? delay : 0), () => { // 12-18 사용자: 교체 선딜레이 0(AI 는 delay 로 지정)
    if (PL.shadows.indexOf(sh) < 0 || sh.fade) return;
    const bx = m.x, bz = m.z, sx = sh.x, sz = sh.z;
    m.x = sx; m.z = sz; if (typeof floorBlocked === 'function' && floorBlocked(sx, sz)) { const q = floorShadowEnd(bx, bz, sx, sz, Math.hypot(sx - bx, sz - bz) + 2); m.x = q[0]; m.z = q[1]; } /* 12-19 리뷰: 날아가는 그림자와 바꿔 벽 안에 놓이지 않게 */
    sh.x = bx; sh.z = bz; sh.swapped = true; if (sh.dash) plShArrive(sh); sh.path = null; /* 12-19 R 그림자는 시전 자리 고정 path 가 있어 자리만 바뀌고 그림은 제자리에 남았음 → 교체 뒤 path 해제 */
    plFx('cloneswap', 'hit', plAtPos(bx, 0, bz, m.yaw), false, null); plFx('cloneswap', 'hit', plAtPos(sx, 0, sz, m.yaw), false, null);
    // 12-18 R 교체도 W 와 같이 그림자가 본체 자리로 와서 남음(전엔 R 그림자를 지웠음)
  });
}
// E: EAct — 0 에 E_cas(제드·그림자), 판정 틱(slash 4)에 제드 반경 6.4·그림자 반경 6.0 안 대상에 E_tar
function plE(g, keepAct) {
  const m = PL.me; if (!keepAct) { plFace(g); plMakeAct('E', plMoveAnim('slash'), {}); } plStartCd('E'); // 12-18 이동 중 방향판(판정 틱은 timing.json 같은 값)
  const sh = plLiveSh();
  for (const s of sh) { if (g) plShAim(s, g.x, g.z); plShAnim(s, 'slash', tmLen('slash', 10)); plFx('e_cas', 'on', plShOwn(s), true, s); }
  plFx('e_cas', 'on', () => ({ x: m.x, y: 0, z: m.z, yaw: m.yaw }), true, m);
  plAt(PL.t + TK(tmJudge('slash', 4)), () => {
    for (const d of plFoes()) {
      if (d.dead) continue;
      const byBody = Math.hypot(d.x - m.x, d.z - m.z) - 0.3 <= 6.4; /* 12-19 E 범위 = 이펙트 크기(거리 배율 제외) */ let byShadow = 0;
      for (const s of plLiveSh()) if (Math.hypot(d.x - s.x, d.z - s.z) - 0.3 <= 6.4) byShadow++;
      if (!byBody && !byShadow) { if (d.zed && d.zd && d.zd.ai && Math.hypot(d.x - m.x, d.z - m.z) < 11 * PL_RK) d.zd.ai.event({ type: 'miss', skill: 'E' }); continue; } // 12-18 빗나간 E 도 AI 에 알림
      if (d.zed) { // 제드 대상: 피해(AI 의 회피·그물이 막으면 없음), 그림자에 맞으면 둔화(본체에도 맞거나 그림자 둘이면 x1.5)
        if (!plDmg(d, m, PL.dm.e, false, 'E')) continue;
        if (byShadow) { d.slowUntil = PL.t + 1.5; d.slowMul = 1 - Math.min(0.9, PL.dm.slowPct * (byBody || byShadow >= 2 ? 1.5 : 1) / 100); }
        if (PL.cur.ai) PL.cur.ai.event({ type: 'landed', skill: 'E', onTarget: true, byBody, targetId: 0 });
      }
      d.flash = PL.t; d.hits++; plFx('e_tar', 'hit', plAtPos(d.x, 0.9, d.z, m.yaw), false, null); if (!d.zed && typeof PLI !== 'undefined') PLI.dummy(d, m, PL.dm.e, 'E');
      if (byBody) PL.cd.W = Math.max(PL.t, PL.cd.W - 3); // 12-19 사용자 "그림자가 아닌 본체의 E 에 의해서 W 쿨타임이 줄어야": 제드 본체 베기에 맞은 대상 1명마다 1회(12-18 '본체·그림자 모두' 철회, 그림자 E 에만 맞으면 감소 없음)
      plRecPush({ r: 'E_hit', body: byBody, shadows: byShadow, wCdr: byBody ? 3 : 0 }, d, null);
      plFloat(d.x, 2.2, d.z, byShadow ? (byBody || byShadow >= 2 ? 'E 적중 · 둔화 ×1.5' : 'E 적중 · 둔화') : 'E 적중', '#9ec0ff');
    }
  });
}
// R: RAct + ZedBoss.startMark — 가장 가까운 대상(마우스 근처 우선)에 돌진, 대상 뒤 2.5 에 서서 일격, 판정 틱(mark_vanish 19)에 표식, 60틱 뒤 터짐
// 12-18 R 사거리: LoL 625 유닛 = 게임 거리 환산(Q 900 유닛 = 20블록) 약 13.9블록. 사거리 밖 대상은 고르지 않음
const PL_R_RANGE = 625 * 20 / 900 * PL_RK;
/* 12-19 R 추적 대상: 마우스 3블록 안 적, 없으면 가장 가까운 적(거리 무관) */
function plRChaseTarget(g) {
  let best = null, bd = 1e9; const ok = d => !d.dead && PL.t >= (d.rUntil || 0);
  if (g) for (const d of plFoes()) { if (!ok(d)) continue; const r = Math.hypot(d.x - g.x, d.z - g.z); if (r <= 3 && r < bd) { bd = r; best = d; } }
  if (best) return best; const m = PL.me;
  for (const d of plFoes()) { if (!ok(d)) continue; const r = Math.hypot(d.x - m.x, d.z - m.z); if (r < bd) { bd = r; best = d; } }
  return best;
}
function plPickR(g) {
  const m = PL.me, inR = d => Math.hypot(d.x - m.x, d.z - m.z) <= PL_R_RANGE; let best = null, bd = 1e9;
  if (g) for (const d of plFoes()) { if (d.dead || PL.t < (d.rUntil || 0)) continue; const r = Math.hypot(d.x - g.x, d.z - g.z); if (r <= 3 && r < bd && inR(d)) { bd = r; best = d; } }
  if (best) return best; bd = 1e9;
  for (const d of plFoes()) { if (d.dead || PL.t < (d.rUntil || 0)) continue; const r = Math.hypot(d.x - m.x, d.z - m.z); if (r < bd && inR(d)) { bd = r; best = d; } }
  return best;
}
function plR(g) {
  const m = PL.me, tg = plPickR(g); if (!tg) return;
  const now = PL.t, from = { x: m.x, z: m.z }; let dx = tg.x - from.x, dz = tg.z - from.z; const dest = { x: from.x, z: from.z }; let fixed = false;
  /* 12-20 사용자 "궁극기가 대상에게서 나타나는 게 아니라 누른 지점에 나타남": 나타나는 순간(17틱)까지 매번 대상의 지금 위치 뒤로 목적지를 옮김(게임 RAct 와 같음) */
  const track = () => {
    if (fixed || tg.dead) return; dx = tg.x - from.x; dz = tg.z - from.z; const dl = Math.hypot(dx, dz); if (dl < 1e-3) { dx = 0; dz = 1; } else { dx /= dl; dz /= dl; }
    dest.x = tg.x + dx * 2.78 * PL_RK; dest.z = tg.z + dz * 2.78 * PL_RK; /* 12-19 위키: 대상 너머 125유닛 */
    if (typeof floorShadowEnd === 'function') { const q = floorShadowEnd(tg.x, tg.z, dest.x, dest.z, 5 * PL_RK); dest.x = q[0]; dest.z = q[1]; } /* 12-19 대상 뒤가 벽이면 벽 너머 또는 대상 쪽 */
  };
  track();
  const RJ = tmJudge('mark_vanish', 19), SJ = RJ - tmJudge('mark_strike', 10), VL = tmLen('mark_vanish', 14), SLEN = tmLen('mark_strike', 22);
  let yawStrike = FACE(tg.x - dest.x, tg.z - dest.z);
  // 12-18 사용자 "궁극기 시전 중에는 제드가 스킬이나 외부 상황에 영향받지 않았으면": 시전~일격 판정까지 대상 지정 불가·피해 무시
  m.rUntil = now + 1.0; /* 12-19 사용자: 궁 사용 중 1초 동안 지정 대상 불가·피해 무시(게임 rShield 20틱과 같게) */
  plStartCd('R'); m.goal = null; m.atk = null; m.tail = null; m.fin = null; m.seam = null;
  const total = TK(SJ + SLEN);
  m.act = { type: 'R', anim: 'mark_dash', t0: now, len: total, cancelAt: now + TK(20), /* 12-22 지정 불가 1초(rUntil)와 같게 */ strafe: false, // 12-18 일격 판정 직후부터 다음 명령(도착 뒤 일격 동작 끝까지 기다리지 않음)
    segs: [{ at: now, anim: 'mark_dash', loop: true }, { at: now + TK(5), anim: 'mark_dash', loop: true }, { at: now + TK(SJ), anim: 'mark_strike' }, { at: now + TK(SJ + SLEN), anim: 'idle', loop: true }],
    pos: k => { track(); if (k >= 17) fixed = true; if (k <= RJ && !tg.dead) yawStrike = FACE(tg.x - dest.x, tg.z - dest.z); const u = plClamp((k - 5) / 12, 0, 1), w = u * u; return { x: from.x + (dest.x - from.x) * w, z: from.z + (dest.z - from.z) * w, yaw: k > SJ ? yawStrike : FACE(dest.x - from.x, dest.z - from.z), vis: k >= 17 }; } }; /* 12-19 사용자: 본체는 이동 중 숨김, 도착(17틱)에 대상 뒤에서 나타남 */
  // 시전 자리 그림자(가라앉는 제드): 처음엔 zed 텍스처·불투명, 숨김(VL-1 틱) → RJ+3 틱에 shadow 텍스처 0 → 0.6
  const sink = plSpawnShadow(from.x, from.z, m.yaw, 'R', 180);
  sink.segs = [{ at: now, anim: 'mark_vanish' }, { at: now + TK(VL), anim: 'shadow_idle', loop: true }];
  sink.skinFn = t => ((t - now) * 20 < VL ? 'zed' : 'shadow');
  sink.alphaFn = t => ((t - now) * 20 < VL ? 1 : shRise(t, now + TK(RJ + 3)));
  sink.path = t => { const k = (t - now) * 20; return { x: from.x, z: from.z, yaw: sink.yaw, vis: k < VL - 1 || k >= RJ + 3 }; };
  plFx('r_cas', 'hit', plAtPos(from.x, 0, from.z, m.yaw), false, null);
  plFx('r_cloneswap_buf', 'on', plShOwn(sink), true, sink);
  // 날아오는 그림자 둘: 대상 둘레 반지름 max(6,min(10,본체-대상 거리)), 본체 쪽에서 ±120도, 6~17틱 u² 로 목적지로 날고 18~21틱은 속도 유지, RJ+3 틱 흐려짐
  const off = [from.x - tg.x, from.z - tg.z], a0 = Math.atan2(off[1], off[0]), r = Math.max(6 * PL_RK, Math.min(10 * PL_RK, Math.hypot(off[0], off[1])));
  for (const sg of [1, -1]) {
    const a = a0 + sg * 120 * D2R, st = [tg.x + Math.cos(a) * r, tg.z + Math.sin(a) * r];
    const pos = k => { if (k <= 6) return st; if (k <= 17) { const u = ((k - 6) / 11) ** 2; return [st[0] + (dest.x - st[0]) * u, st[1] + (dest.z - st[1]) * u]; } const p17 = pos(17), p16 = pos(16), n = Math.min(k, 21) - 17; return [p17[0] + (p17[0] - p16[0]) * n, p17[1] + (p17[1] - p16[1]) * n]; };
    const yaw0 = FACE(tg.x - st[0], tg.z - st[1]);
    const ds = { kind: 'DASH', x: st[0], z: st[1], yaw: yaw0, born: now, life: TK(60), segs: [{ at: now + TK(4), anim: 'shadow_idle', loop: true }, { at: now + TK(6), anim: 'shadow_dash', loop: true }], hide: false, riseAt: null, fade: null, swapped: false, dash: null };
    ds.path = t => { const f = (t - now) * 20, p = f <= 6 ? st : pos(Math.min(f, 21)), k = Math.min(17, Math.max(6, Math.floor(f))), q = f < 6 ? st : pos(k - 1);
      return { x: p[0], z: p[1], yaw: f < 6 ? yaw0 : FACE(dest.x - q[0], dest.z - q[1]), vis: f >= 4 && f < 30 }; };
    ds.alphaFn = t => ((t - now) * 20 < RJ + 3 ? SH_A : SH_A * shFade(t, now + TK(RJ + 3)));
    PL.shadows.push(ds);
  }
  /* 12-19 본체가 숨어서 이동하므로 r_dash(본체 돌진 잔상)는 켜지 않음 */
  const t0 = now + TK(RJ);
  const onTg = () => (tg.dead ? null : { x: tg.x, y: 0, z: tg.z, yaw: yawStrike }); // 12-18 표식·머리 위 이펙트는 움직이는 대상을 따라감(일격 충격만 그 자리)
  plAt(t0, () => {
    tg.mark = true; tg.stored = 0;
    if (tg.zed) { if (PL.cur.ai) PL.cur.ai.event({ type: 'landed', skill: 'R', onTarget: true, targetId: 0 }); } // 일격 피해 + 이후 3초 동안 받은 피해 저장(터질 때 rStore 비율)
    plFx('r_tar_impact', 'hit', plAtPos(tg.x, 0, tg.z, yawStrike), false, tg); for (const n of ['r_tar_targetmarker', 'r_target_tell', 'r_tar_delayeddamage']) plFx(n, 'on', onTg, false, tg);
    plRecPush({ r: 'R_mark' }, tg, null); plFloat(tg.x, 2.4, tg.z, 'R 표식', '#ff9a9a');
  });
  plAt(t0 + TK(43), () => { plStopFx('r_target_tell', null, true); plFx('r_buf_tell', 'on', onTg, false, tg); });
  for (const k of [1, 15, 29, 43, 57]) plAt(t0 + TK(k), () => plFx('r__child_slashes', 'on', onTg, false, tg));
  plAt(t0 + TK(60), () => {
    for (const n of ['r__child_slashes', 'r_tar_targetmarker', 'r_target_tell', 'r_buf_tell', 'r_tar_delayeddamage']) plStopFx(n, null, true);
    plStopFx('r_cloneswap_buf', null, true);
    const kill = document.getElementById('plKill') && document.getElementById('plKill').checked;
    plFx(kill ? 'r_tar_pop_kill' : 'r_tar_pop_nokill', 'hit', plAtPos(tg.x, 0, tg.z, yawStrike), false, tg);
    // 12-18 LoL 위키 Death Mark: 도착 피해 없음, 터질 때 100% AD + 저장분 25/40/55% (게임 ZedBoss 와 같음)
    plRecPush({ r: 'R_pop', kill: !!kill }, tg, null); if (tg.zed && !tg.dead) plDmg(tg, m, PL.dm.rAD + PL.dm.rStore * tg.stored, false, 'Rpop'); if (!tg.zed && typeof PLI !== 'undefined') PLI.dummy(tg, m, PL.dm.rAD + PL.dm.rStore * (tg.stored || 0), 'Rpop'); tg.mark = false; tg.flash = PL.t; tg.hits++; plFloat(tg.x, 2.4, tg.z, kill ? 'R 터짐 (처치)' : 'R 터짐', '#ffd27a');
  });
}
// 평타: ComboAct — 사거리 안이면 시작, 동작은 attack1·2·strike3·4 중 직전과 다른 것, 판정 틱에 부채꼴 + BA_cas + BA_tar, 다음 타는 cancel 틱에 이어서
function plSwing(d, ac) { // ac = AI 의 AA 명령(동작·사거리·반각·치명·약자 멸시). 없으면 플레이어 평타
  const m = PL.me; let an;
  // 12-18 사용자 "약자멸시 전용 모션 왜 안나옴": 게임 Acts.AAAct 와 같게 — 대상(제드) 체력 50% 이하면 쿨과 관계없이 passive1~3, 아니면 치명이면 attack3, 그 밖은 일반 4종
  const low = !!(d && !d.dead && d.maxHp && d.hp > 0 && d.hp <= d.maxHp * 0.5 && (d.zed || PL.t - (d.hitT === undefined ? -99 : d.hitT) <= 10)) /* 12-19 사용자 "반피 이하일 때 왜 약자멸시 모션 안나가": 허수아비도(10초 안 맞아 가득 찬 상태는 제외) */, critR = !ac && !!PL.za && Math.random() < PL.dm.crit;
  if (ac) an = PL_AA[ac.anim] ? ac.anim : 'attack1'; else if (PL.rep && PL.rep.aa.length) an = PL.rep.aa.shift();
  else if (low) { m.pIdx = ((m.pIdx | 0) + 1) % PL_PASSIVE.length; an = PL_PASSIVE[m.pIdx === 0 ? PL_PASSIVE.length - 1 : m.pIdx - 1]; }
  else if (critR) an = 'attack3';
  else { do { an = PL_NORMAL[Math.floor(Math.random() * PL_NORMAL.length)]; } while (an === m.lastAA); m.lastAA = an; }
  plRecPush({ r: 'swing', an }, d, null);
  plFace({ x: d.x, z: d.z });
  const j = tmJudge(an, 5), c = tmA(an).cancel !== undefined ? tmA(an).cancel : 11;
  const L = TK(tmLen(an, Z.index[an] ? Z.index[an].len * 20 : 20)), iv = ac ? L : 1 / plAs(), sc = iv / (L || iv); // 12-18 공격 속도: 평타 간격 = 1/초당 횟수, 동작 배속 = 동작 길이/간격 (AI 는 원래 길이 그대로)
  PL.aaReady = PL.t + iv; // 12-18 평타 간격은 동작이 끊겨도 유지(우클릭·A클릭 연타로 공격 속도 넘기 막기)
  const a = plMakeAct('AA', an, { strafe: false, len: iv, rate: 1 / sc, cancelAt: PL.t + TK(c) * sc, nextAt: PL.t + iv }); // 12-18 룸 평타는 제자리(strafe:false)라 방향판 안 씀 — 게임 AAAct 는 옆걸음(moveMode 1)이라 방향판 사용
  const crit = ac ? !!ac.crit : critR, passive = ac ? !!ac.passive : true;
  plAt(PL.t + TK(j) * sc, () => {
    const R = PL_AA[an], rg = ac && ac.range ? ac.range : R[0], hf = ac && ac.half ? ac.half : R[1];
    plFx(R[2], 'on', () => ({ x: m.x, y: 0, z: m.z, yaw: m.yaw }), true, m);
    for (const t of plFoes()) {
      if (t.dead) continue;
      const dist = Math.hypot(t.x - m.x, t.z - m.z) - 0.3, ang = Math.abs(((FACE(t.x - m.x, t.z - m.z) - m.yaw + 540) % 360) - 180);
      if (dist > rg || ang > hf) continue;
      if (t.zed) { // 제드 대상: 평타 피해(치명 x2) + 약자 멸시(대상 체력 50% 이하면 최대 체력 비율 추가)
        // 12-18 사용자 "약자멸시 전용 소리": 게임 ZedBoss 와 같게 대상별 10초 쿨(쿨감 적용), 발동 시 Passive_Proc_Tar 이펙트(+sound.js 의 passive 소리)
        const pOn = passive && t.maxHp && t.hp > 0 && t.hp <= t.maxHp * 0.5 && (t.zed || PL.t - (t.hitT === undefined ? -99 : t.hitT) <= 10) && PL.t >= ((m.pNext || {})[t.id] || 0);
        let dmg = PL.dm.ad * (crit ? PL.dm.critDmg : 1); if (pOn) dmg += PL.dm.passive * t.maxHp;
        if (!plDmg(t, m, dmg, false, 'AA')) continue;
        if (pOn) { (m.pNext = m.pNext || {})[t.id] = PL.t + 10 * (1 - plCdr() / 100); const tg2 = t; plFx('passive_proc_tar', 'on', () => (tg2.dead ? null : { x: tg2.x, y: 0.9, z: tg2.z, yaw: m.yaw }), false, tg2); plFloat(t.x, 3.0, t.z, '약자 멸시', '#c58bff'); }
        if (PL.cur.ai) PL.cur.ai.event({ type: 'landed', skill: 'AA' });
      }
      plRecPush({ r: 'AA_hit', an }, t, null); t.flash = PL.t; t.hits++; if (!t.zed && typeof PLI !== 'undefined') { /* 12-20 사용자 "약자멸시 챙 소리 없음": 허수아비엔 약자 멸시가 아예 없었음 → 제드 대상과 같은 규칙(50% 이하·대상별 10초 쿨) */ const mx = (PL.duel && PL.duel.hp) || 3000, hpNow = (t.hp === undefined || PL.t - (t.hitT === undefined ? -99 : t.hitT) > 10) ? mx : t.hp; const pOnD = passive && !PL.rep && hpNow > 0 && hpNow <= mx * 0.5 && PL.t >= ((m.pNext || {})[t.id] || 0); PLI.dummy(t, m, PL.dm.ad * (crit ? PL.dm.critDmg : 1) + (pOnD ? PL.dm.passive * mx : 0), 'AA'); if (pOnD) { (m.pNext = m.pNext || {})[t.id] = PL.t + 10 * (1 - plCdr() / 100); const tg2 = t; plFx('passive_proc_tar', 'on', () => (tg2.dead ? null : { x: tg2.x, y: 0.9, z: tg2.z, yaw: m.yaw }), false, tg2); plFloat(t.x, 3.0, t.z, '약자 멸시', '#c58bff'); } } plFx('ba_tar', 'hit', plAtPos(t.x, 0.9, t.z, m.yaw), false, null); plFloat(t.x, 2.2, t.z, crit ? '평타 치명' : '평타', '#ffffff');
    }
  });
}
const plEdge = d => Math.hypot(d.x - PL.me.x, d.z - PL.me.z) - 0.3;

// ---------------------------------------------------------------- 본체 갱신
function plClip(c, name, loop, rate, keep, fd) {
  if (c.name !== name || c.loop !== loop) {
    let ph = 0; if (keep && c.loop && loop && Z.recs[c.name] && Z.recs[c.name].len > 0) ph = (c.t / Z.recs[c.name].len) % 1;
    if (fd > 0 && PL_SEAM.on && c.name !== name && Z.recs[c.name] && Z.recs[name]) c.fade = { snap: plSnapOf(c), t0: PL.t, dur: fd };
    else if (c.name !== name && !(c.fade && c.fade.t0 === PL.t)) c.fade = null;
    c.name = name; c.loop = loop; c.t = ph * (Z.recs[name] ? Z.recs[name].len : 0);
  }
  c.rate = rate;
}
// 크로스페이드: 바뀌는 순간의 자세(진행 중인 섞인 자세 포함)를 뼈 291개 x (회전3·위치3·크기3) 배열로 얼려 두고(c.fade.snap), 지금 동작과 0.1초 동안 섞어 임시 동작 c.bl 로 그림(zed3d.js 는 그대로, 상수 채널 {c})
const plPA = new Float64Array(3), plDw = d => ((d + 540) % 360) - 180;
const plRecT = (rec, loop, t) => loop && rec.len > 0 ? t % rec.len : Math.min(Math.max(t, 0), rec.len);
function plCh(ch, t, def, o, off) { if (ch) { zSample(ch, t, plPA); o[off] = plPA[0]; o[off + 1] = plPA[1]; o[off + 2] = plPA[2]; } else { o[off] = o[off + 1] = o[off + 2] = def; } }
function plSampleInto(rec, loop, t, out) { const tt = plRecT(rec, loop, t); for (let i = 0; i < Z.nb; i++) { const b = rec.ba[i], o = i * 9; plCh(b && b.r, tt, 0, out, o); plCh(b && b.p, tt, 0, out, o + 3); plCh(b && b.s, tt, 1, out, o + 6); } }
function plBlend(c, B, k) { // c.fade.snap 과 B(c.t 시각)를 섞어 c.bl 에 씀
  let R = c.bl; if (!R) { R = c.bl = { name: 'blend', len: 1e9, loop: false, ba: [] }; for (let i = 0; i < Z.nb; i++) R.ba.push({ r: { c: [0, 0, 0] }, p: { c: [0, 0, 0] }, s: { c: [1, 1, 1] } }); }
  const S = c.fade.snap, tb = plRecT(B, c.loop, c.t), tmp = plTmp;
  for (let i = 0; i < Z.nb; i++) { const b = B.ba[i], e = R.ba[i], o = i * 9;
    plCh(b && b.r, tb, 0, tmp, 0); plCh(b && b.p, tb, 0, tmp, 3); plCh(b && b.s, tb, 1, tmp, 6);
    for (let j = 0; j < 3; j++) { e.r.c[j] = S[o + j] + plDw(tmp[j] - S[o + j]) * k; e.p.c[j] = S[o + 3 + j] + (tmp[3 + j] - S[o + 3 + j]) * k; e.s.c[j] = S[o + 6 + j] + (tmp[6 + j] - S[o + 6 + j]) * k; } }
  return R;
}
const plTmp = new Float64Array(9);
// 지금 보이는 자세(진행 중 크로스페이드면 섞인 자세)를 새 배열로 복사
function plSnapOf(c) {
  const S = new Float64Array(Z.nb * 9), rec = Z.recs[c.name], f = c.fade;
  if (f) { const k = Math.min(1, (PL.t - f.t0) / f.dur); const R = plBlend(c, rec, k * k * (3 - 2 * k)); for (let i = 0; i < Z.nb; i++) { const e = R.ba[i], o = i * 9; for (let j = 0; j < 3; j++) { S[o + j] = e.r.c[j]; S[o + 3 + j] = e.p.c[j]; S[o + 6 + j] = e.s.c[j]; } } }
  else plSampleInto(rec, c.loop, c.t, S);
  return S;
}
// 그릴 동작: 크로스페이드 중이면 섞은 동작(시간 0), 아니면 지금 동작
function plClipRec(m) {
  const c = m.clip, rec = Z.recs[c.name]; if (!rec) return null; const f = c.fade;
  if (f) { const k = (PL.t - f.t0) / f.dur; if (k >= 1) c.fade = null; else return { rec: plBlend(c, rec, k * k * (3 - 2 * k)), t: 0 }; }
  return { rec: Object.assign({}, rec, { loop: c.loop }), t: c.t };
}
// 이음새 동작 만들기: 이름·목표 단계·끝나는 시각
function plSeamMk(name, tier, kind) { const r = Z.recs[name]; if (!r || !PL_SEAM.on) return null; return { name, tier, kind, until: PL.t + r.len, out: PL_SEAM.out[name] || PL_SEAM.fade }; }
// 기술 끝 동작: 이동하면 <기술>_to_run/_to_fast, 서 있으면 <기술>_to_idle(있을 때만, 자연 종료·대상 없음) — 평타 등 _to_idle 없는 것은 크로스페이드
function plFinTail(m, fin, moving) {
  if (!PL_SEAM.on) return null; const now = PL.t;
  if (moving) { for (const x of PL_SEAM.fin[PL_TIER[m.tier].k]) { const r = Z.recs[fin.base + x]; if (r) return { name: fin.base + x, until: now + r.len, kind: 'move', out: PL_SEAM.fade }; } return null; }
  if (fin.natural && !m.atk) { const r = Z.recs[fin.base + '_to_idle']; if (r) return { name: fin.base + '_to_idle', until: now + r.len, kind: 'idle', out: PL_SEAM.fade, fromFin: true }; }
  return null;
}
const PL_TURN_DPS = 900; /* 이동 중 몸 돌리는 속도(도/초): 뒤돌기 0.2초 */
function plTurn(m, target, deg) { const diff = ((target - m.yaw + 540) % 360) - 180; m.yaw += Math.abs(diff) <= deg ? diff : Math.sign(diff) * deg; }
/* 12-19 지도 켬: 목표까지 직선이 벽에 막히면 15도씩 돌려 본 우회점(최대 5블록)으로 걷는다. 지도 꺼짐이면 그대로 */
function plLineFree(ax, az, bx, bz) { const d = Math.hypot(bx - ax, bz - az), n = Math.ceil(d / 0.4); for (let i = 1; i <= n; i++) { const t = i / n; if (floorBlocked(ax + (bx - ax) * t, az + (bz - az) * t)) return false; } return true; }
function plWay(m) {
  const g = m.goal; m.wayOn = false;
  if (typeof floorBlocked !== 'function' || plLineFree(m.x, m.z, g.x, g.z)) { m.wayPt = null; return g; }
  if (m.wayPt && PL.t < m.wayT && m.wayG && Math.hypot(m.wayG.x - g.x, m.wayG.z - g.z) < 1 && Math.hypot(m.wayPt.x - m.x, m.wayPt.z - m.z) > 0.3) { m.wayOn = true; return m.wayPt; }
  const d = Math.hypot(g.x - m.x, g.z - m.z), a0 = Math.atan2(g.z - m.z, g.x - m.x), r = Math.min(d, 5); let best = null, bs = 1e9;
  for (let k = 1; k <= 11; k++) for (const sg of [1, -1]) {
    const an = a0 + sg * k * Math.PI / 12, px = m.x + Math.cos(an) * r, pz = m.z + Math.sin(an) * r;
    if (!plLineFree(m.x, m.z, px, pz)) continue;
    const sc = Math.hypot(g.x - px, g.z - pz) + (plLineFree(px, pz, g.x, g.z) ? 0 : 3) + k * 0.05; if (sc < bs) { bs = sc; best = { x: px, z: pz }; }
  }
  if (!best) { m.wayPt = null; return g; }
  m.wayPt = best; m.wayT = PL.t + 0.25; m.wayG = { x: g.x, z: g.z }; m.wayOn = true; return best;
}
function plStepMe(dt) {
  const m = PL.me, now = PL.t;
  if (m.rq && !(m.act && m.act.type === 'R' && now < m.act.cancelAt)) { const q = m.rq; m.rq = null; for (const k of q) plCmd({ kind: 'skill', k, at: now }); }
  plPending();
  /* 12-20 W 그림자가 날아가는 동안 누른 E·W2 예약: 도착한 순간 누른 순서대로 실행(전엔 E 가 W2 뒤 0.25초로 밀려 본체 E 의 W 쿨 감소를 놓침). E 는 2초 넘게 못 쓰면 버림 */
  if (m.waitE !== undefined && m.waitE !== null && now - m.waitE > 2) m.waitE = null;
  const doE = () => {
    if (m.waitE === undefined || m.waitE === null || PL.shadows.some(s => s.kind === 'W' && s.dash && !s.fade)) return;
    const a = m.act; if (a && now < a.cancelAt && !plOverlapOk(a, 'E')) return;
    m.waitE = null; const keep = !!(a && a.type === 'R' && now < a.cancelAt); if (a && !keep) plEndAct(false); plCast('E', keep);
  };
  const doW = () => {
    if (m.waitW === undefined || m.waitW === null || plWFlying() || (m.act && now < m.act.cancelAt && !plOverlapOk(m.act, 'W'))) return; /* R 이동 중이면 끝난 뒤 */
    m.waitW = null; if (PL.shadows.some(s => s.kind === 'W' && !s.swapped && !s.fade)) plCmd({ kind: 'skill', k: 'W', at: now }); /* 그림자가 없어졌으면 버림(새 W 를 던지지 않음) */
  };
  if (typeof m.waitQ === 'number' && now - m.waitQ > 2) m.waitQ = null;
  if (m.dead || PL.duel.over) m.waitQ = m.waitE = m.waitW = null; /* 리뷰: 쓰러졌거나 대결이 끝나면 예약 버림 */
  const doQ = () => {
    if (typeof m.waitQ !== 'number' || PL.shadows.some(s => s.kind === 'W' && s.dash && !s.fade)) return;
    const a = m.act; if (a && now < a.cancelAt && a.type !== 'W' && !plOverlapOk(a, 'Q')) return; /* W 는 그림자가 도착했으면 E 처럼 바로 */
    m.waitQ = null; if (a) plEndAct(false); plCast('Q');
  };
  [[m.waitE, doE], [m.waitQ, doQ], [m.waitW, doW]].filter(x => typeof x[0] === 'number').sort((x, y) => x[0] - y[0]).forEach(x => x[1]()); /* 누른 순서대로(같으면 E·Q·W2) */
  if (m.dead) { m.hidden = false; m.moving = false; m.goal = null; m.atk = null; plClip(m.clip, 'death', false, 1, false); return; } // AI 대결에서 쓰러짐
  if (m.atk && m.atk.dead) m.atk = null;
  let a = m.act;
  if (a && a.type === 'AA' && m.atk && now >= a.nextAt) { if (plEdge(m.atk) <= PL_AA.attack1[0]) { plSwing(m.atk); a = m.act; } }
  if (a && now >= a.t0 + a.len) { plEndAct(true); a = null; }
  if (a && (a.strafe || ((a.type === 'AA' || a.type === 'R') && PL.cur && PL.cur.ai && (m.goalT || 0) > a.t0)) && m.goal && now >= a.cancelAt) { plEndAct(false); a = null; } /* 12-20 사용자 "궁 쓰고 멍때리는 현상 지워": AI 평타·R 은 판정(cancelAt) 뒤 새 이동 명령이 오면 끝내고 움직임(사용자 이동 명령 plCmd 와 같은 규칙). 측정: R 일격 뒤 12틱·평타 뒤 10틱 제자리 */
  m.hidden = false;
  if (a && a.type === 'R') { const p = a.pos((now - a.t0) * 20); m.x = p.x; m.z = p.z; m.yaw = p.yaw; m.hidden = !p.vis; m.moving = false; m.tail = null; m.fin = null; m.seam = null;
    const sg = a.segs.filter(x => x.at <= now).pop(); if (sg) plClip(m.clip, sg.anim, !!sg.loop, 1, false); return; }
  if (m.rChase) { const t = m.rChase; /* 12-19 R 추적: 사거리 들면 그 대상에게 시전 */
    if (t.dead || now < (t.rUntil || 0) || !plReady('R') || PL.duel.over) { m.rChase = null; m.goal = null; }
    else if (Math.hypot(t.x - m.x, t.z - m.z) <= PL_R_RANGE - 0.05) { if (!a) { m.rChase = null; m.goal = null; PL.rAim = { x: t.x, z: t.z }; try { plCast('R'); } finally { PL.rAim = null; } return; } }
    else { m.goal = { x: t.x, z: t.z }; m.atk = null; } }
  // 이동: 평타 접근 / 목표
  let dir = null, spd = PL_TIER[m.tier].v * 20 * (now < m.slowUntil ? m.slowMul : 1) * (typeof PLI !== 'undefined' && !PLI.fast ? PLI.spd(m) : 1), canMove = !a || a.strafe; // E 둔화
  if (!a && m.atk) { if (plEdge(m.atk) <= PL_AA.attack1[0]) { canMove = false; if (now >= (PL.aaReady || 0)) { plSwing(m.atk); a = m.act; } else plFace(m.atk); } else dir = { x: m.atk.x - m.x, z: m.atk.z - m.z }; }
  else if (canMove && m.goal) { const wp = plWay(m); dir = { x: wp.x - m.x, z: wp.z - m.z }; } /* 12-19 벽이 막으면 돌아가는 길 */
  let moving = false;
  if (dir && canMove) {
    const l = Math.hypot(dir.x, dir.z), st = spd * dt, ox0 = m.x, oz0 = m.z;
    if (l <= st + 1e-6) { if (m.goal && !m.atk && !m.wayOn) { m.x = m.goal.x; m.z = m.goal.z; m.goal = null; } else { m.x += dir.x; m.z += dir.z; } }
    else { m.x += dir.x / l * st; m.z += dir.z / l * st; moving = true; }
    if (!a && l > 1e-3) plTurn(m, FACE(dir.x, dir.z), PL_TURN_DPS * dt); /* 12-19 사용자 "우클릭 다른 방향이면 바로 보지 말고 빙글 돌게" */
    if (typeof floorMove === 'function') { const q = floorMove(ox0, oz0, m.x, m.z); m.x = q[0]; m.z = q[1]; } /* 12-19 지도 켬: 벽에 막힘·미끄러짐 */
    if (PL.duel.on) { const rr = Math.hypot(m.x, m.z); if (rr > PL_ARENA - 0.5) { const k = (PL_ARENA - 0.5) / rr; m.x *= k; m.z *= k; if (typeof floorBlocked === 'function' && floorBlocked(m.x, m.z)) { m.x = ox0; m.z = oz0; } } } // 경기장(반지름 30) 밖으로 못 나감
  }
  if (!a && !moving && !m.atk && m.faceT !== undefined && now - m.faceT < 0.12 && now - (m.lastMoveAt || 0) > 0.15 && Math.hypot(m.faceX - m.x, m.faceZ - m.z) > 1e-3) plTurn(m, FACE(m.faceX - m.x, m.faceZ - m.z), 600 * dt); /* 게임 30도/틱 = 600도/초 */
  // 동작 고르기
  const c = m.clip;
  if (a) { plClip(c, a.anim, false, a.rate || 1, false, a.type === 'AA' && PL_AA[c.name] ? Math.min(PL_SEAM.fade, a.len * 0.3) : PL_SEAM.fadeCast); if (a.segs) { const s = a.segs.filter(x => x.at <= now).pop(); if (s) plClip(c, s.anim, !!s.loop, 1, false); } m.moving = false; m.tail = null; return; }
  const SM = PL_SEAM;
  if (m.fin) { const fin = m.fin; m.fin = null; m.tailBase = fin.base; m.tail = plFinTail(m, fin, moving); if (m.tail) m.seam = null; m.fadeOut = 0; }
  // 멈춤 유예: 아주 짧게 목표에 닿았다 바로 다음 목표가 찍히는 경우 이동 동작을 끊지 않음
  if (!moving && m.moving && SM.on && now - m.lastMoveAt < SM.grace) moving = true, m.holdMove = true; else m.holdMove = false;
  if (moving) {
    const T = PL_TIER[m.tier];
    if (!m.holdMove) m.lastMoveAt = now;
    if (!m.moving) { // 정지 -> 이동
      m.moveStart = now;
      if (SM.on && m.tail && m.tail.fromFin && now < m.tail.until && m.tailBase) { const tl = plFinTail(m, { base: m.tailBase }, true); if (tl) m.tail = tl; } /* 12-19 사용자 "달리다 E 뒤 달리기 복귀 동작 빠짐": 기술 끝에 잠깐 섰다(새 클릭·AI 멈칫) 바로 움직이면 _to_idle 대신 _to_run/_to_fast 로 복귀 */
      if (SM.on && !(m.tail && m.tail.kind === 'move') && now - (m.stopAt || 0) >= SM.minIdle && SM.start[T.k]) { m.seam = plSeamMk(SM.start[T.k], m.tier, 'start'); m.tail = null; }
      else if (!(m.tail && m.tail.kind === 'move')) { m.tail = null; m.seam = null; }
      m.mvTier = m.tier;
    } else if (m.mvTier !== m.tier) { // 이동 중 단계 변경
      const nm = SM.chg[PL_TIER[m.mvTier].k + '>' + T.k]; m.mvTier = m.tier;
      if (SM.on) { m.seam = nm ? plSeamMk(nm, m.tier, 'chg') : null; if (m.seam) m.tail = null; }
    }
    const rate = T.v / plNat(T);
    if (m.tail && m.tail.kind === 'move' && now < m.tail.until) plClip(c, m.tail.name, false, 1, false, SM.fadeAct);
    else if (m.seam && now < m.seam.until) plClip(c, m.seam.name, false, 1, false, SM.fade);
    else {
      const fo = m.seam ? m.seam.out : m.tail && m.tail.kind === 'move' ? m.tail.out : SM.fade; m.seam = null; if (m.tail && m.tail.kind === 'move') m.tail = null;
      plClip(c, T.anim, true, rate, m.moving, fo);
    }
    m.lastTier = m.tier; m.moving = true; if (m.tail && m.tail.kind === 'idle') m.tail = null; return;
  }
  if (m.moving) { // 이동 -> 정지: 게임 tickShow — 8틱(0.4초) 넘게 움직였으면 멈춤 동작 한 번(걷기 idle_in / 달리기·homeguard idle_fast_in / 질주 idle_haste_in)
    m.moving = false; m.stopAt = now; m.seam = null;
    const k = PL_TIER[m.mvTier === undefined ? m.tier : m.mvTier].k, mv = m.tail && m.tail.kind === 'move';
    if (SM.on && now - m.moveStart >= SM.minMove && Z.recs[SM.stop[k]]) { /* 기술 끝 이동 꼬리(_to_run 등) 중에 멈춰도 멈춤 동작 */ const r = Z.recs[SM.stop[k]]; m.tail = { name: SM.stop[k], until: now + r.len, kind: 'idle', out: SM.out[SM.stop[k]] || SM.fade }; }
    else if (mv) { m.tail = null; const fin = m.tailBase; m.tail = fin ? plFinTail(m, { base: fin, natural: true }, false) : null; if (m.tail) m.tail.fromFin = true; }
    else m.tail = null;
  }
  if (m.tail && now < m.tail.until) plClip(c, m.tail.name, false, 1, false, SM.fadeAct);
  else { const fo = m.tail ? m.tail.out : SM.fade; m.tail = null; plClip(c, 'idle', true, 1, false, fo); }
}

// ---------------------------------------------------------------- 한 틱 진행
// 12-19 사용자 "플레이어도 광란 패턴을 쓸 수 있게, D·F": AI 광란(zedai §3)과 같은 길이(7×5+40+90틱 = 8.25초) 동안 Q·W·E·R 재사용 대기 없음,
//  끝나면 네 스킬 모두 재사용 대기를 처음부터. 결투 중엔 AI 와 같은 규칙(체력 30% 이하, 결투당 한 번), 허수아비 연습엔 아무 때나.
const PL_FZ_T = (7 * 5 + 40 + 90) / 20;
function plFrenzyTry() {
  if (!PL.on || !PL.ready || PL.rep || PL.duel.over || !PL.zp) return;
  const m = PL.zp.me; if (!m || m.dead || PL.fzUntil > PL.t) return;
  if (PL.duel.on) {
    if (PL.t < (PL.duel.startAt || 0)) return;
    if (PL.fzUsed) { plFloat(m.x, 3.2, m.z, '광란은 결투당 한 번', '#ff9a9a', true); return; }
    if (!(m.hp <= m.maxHp * 0.3)) { plFloat(m.x, 3.2, m.z, '광란: 체력 30% 이하에서', '#ff9a9a', true); return; }
  }
  PL.fzUsed = true; PL.fzUntil = PL.t + PL_FZ_T;
  for (const k of ['Q', 'W', 'E', 'R']) PL.cd[k] = Math.min(PL.cd[k], PL.t);
  plFloat(m.x, 3.4, m.z, '광란 ' + PL_FZ_T.toFixed(1) + '초', '#ff6a6a');
  if (typeof plRecPush === 'function') plRecPush({ a: 'frenzy', ok: true, sec: PL_FZ_T }, null, plMouseGround());
}
/* 12-19 사용자 "광란 2 패턴, D 와 F 에 각각": F = AI 의 6각형 그림자 그물(zedai startNet 과 같은 값: 반지름 7, 비행 10틱, 유지 160틱, Q·E 재사용 대기 한 번 초기화).
   중심 = 마우스 근처 적(R 사거리 안), 없으면 마우스 지점. 결투 중엔 AI 와 같은 조건(체력 50% 이하, 45초에 한 번), 허수아비 연습엔 아무 때나. 교체는 W 키로 직접. */
const PL_NET = { r: 7.0 * PL_RK, fly: 10, guard: 160, hp: 0.5, gap: 45 };
function plNetTry() {
  if (!PL.on || !PL.ready || PL.rep || PL.duel.over || !PL.zp) return;
  const m = PL.zp.me; if (!m || m.dead || PL.cur !== PL.zp) return;
  if (m.act && m.act.type === 'R' && PL.t < m.act.cancelAt) return; /* 12-19 리뷰: 궁 이동 중엔 그물 안 됨(R 동작 덮어 숨김 남음) */
  if (PL.duel.on) {
    if (PL.t < (PL.duel.startAt || 0)) return;
    if (PL.t < (PL.netReady || 0)) { plFloat(m.x, 3.2, m.z, '그물 대기 ' + Math.ceil(PL.netReady - PL.t) + '초', '#ff9a9a', true); return; }
    if (!(m.hp <= m.maxHp * PL_NET.hp)) { plFloat(m.x, 3.2, m.z, '그물: 체력 50% 이하에서', '#ff9a9a', true); return; }
  }
  const g = plMouseGround(); let tg = null, bd = 1e9;
  for (const d of plFoes()) { if (d.dead) continue; const r = g ? Math.hypot(d.x - g.x, d.z - g.z) : Math.hypot(d.x - m.x, d.z - m.z); if (r < bd && Math.hypot(d.x - m.x, d.z - m.z) <= PL_R_RANGE) { bd = r; tg = d; } }
  const c = tg ? { x: tg.x, z: tg.z } : g; if (!c) return;
  PL.netReady = PL.t + PL_NET.gap;
  if (m.act && m.act.type !== 'R') plEndAct(false);
  plMakeAct('W', 'shadow_cast_fast', {}); m.goal = null; plFace(c);
  for (const s of plLiveSh()) plFadeSh(s);
  let lx = m.x - c.x, lz = m.z - c.z; if (lx * lx + lz * lz < 1e-4) { lx = 0; lz = 1; }
  const a0 = Math.atan2(lz, lx), life = PL_NET.guard + PL_NET.fly + 40;
  for (let k = 0; k < 6; k++) {
    const a = a0 + k * Math.PI / 3, to = { x: c.x + Math.cos(a) * PL_NET.r, z: c.z + Math.sin(a) * PL_NET.r };
    if (typeof floorShadowEnd === 'function') { const q = floorShadowEnd(c.x, c.z, to.x, to.z, PL_NET.r); to.x = q[0]; to.z = q[1]; } /* 12-19 */
    const s = plSpawnShadow(c.x, c.z, FACE(to.x - c.x, to.z - c.z), 'W', life, true); s.hide = true; s.dash = to; s.spd = PL_NET.r / PL_NET.fly; plFx('w_mis', 'on', plShOwn(s), true, s);
  }
  PL.cd.Q = Math.min(PL.cd.Q, PL.t); PL.cd.E = Math.min(PL.cd.E, PL.t);
  plFloat(m.x, 3.4, m.z, '그림자 그물', '#ff6a6a');
  if (typeof plRecPush === 'function') plRecPush({ a: 'net', ok: true, center: { x: plR2(c.x), z: plR2(c.z) } }, tg, g);
}
function plFrenzyStep() {
  if (!(PL.fzUntil > 0)) return;
  if (PL.t < PL.fzUntil) { for (const k of ['Q', 'W', 'E', 'R']) PL.cd[k] = Math.min(PL.cd[k], PL.t); return; }
  PL.fzUntil = 0; for (const k of ['Q', 'W', 'E', 'R']) plStartCd(k);
  if (PL.zp && PL.zp.me) plFloat(PL.zp.me.x, 3.4, PL.zp.me.z, '광란 끝', '#ffb0b0');
}
function plStep(dt) {
  if (PL.rep) plRepStep();
  PL.t += dt;
  while (PL.sched.length && PL.sched[0].t <= PL.t + 1e-9) PL.sched.shift().fn();
  plStepMe(dt); PL.me.clip.t += dt * PL.me.clip.rate; plFrenzyStep();
  if (PL.za) plStepAi(dt);
  plStepShots(dt); plStepShadows(dt);
  if (typeof PLI !== 'undefined' && !PLI.fast) PLI.tick(dt);
  for (const L of PL.fxs) plAnchor(L, false);
  for (const L of PL.fxs) L.fx.step(dt);
  for (let i = PL.fxs.length - 1; i >= 0; i--) if (PL.fxs[i].fx.finished()) { PL.fxs[i].fx.release(); PL.fxs.splice(i, 1); }
}
function playTick(dtReal) {
  if (!PL.ready) return;
  const dt = PL.paused ? 0 : dtReal * ST.speed; let rem = dt; const t0 = performance.now();
  while (rem > 1e-7) { const s = Math.min(rem, PL_DT); plStep(s); rem -= s; }
  plCamStep(dtReal);
  const pf = PL.perf; pf.cpu[pf.n++ % 600] = performance.now() - t0; // 12-18 playTick CPU(ms) 최근 600회
}
// 12-18 카메라(사용자 "스페이스 누르는 동안 제드 중심, 아니면 스타크래프트·롤처럼 화면 끝에 마우스 두면 맵 이동"). 초점 = PL.camx/camz. 기록에는 안 넣음. 매 프레임 할당 없음(PL.cr 는 제자리 갱신).
const PL_EDGE = 12; let PL_PANK = (() => { try { const v = parseFloat(localStorage.getItem('plPanK')); return v > 0 ? v : 1.3; } catch (_) { return 1.3; } })(); /* 12-19 사용자: 화면 끝 맵 이동 속도 조절(옵션 창 막대, 기본 1.3) */ // 가장자리 폭(px), 초점 이동 속도 = 거리 x 1.3 블록/초(14 거리에서 약 18/초)
PL.cr = { l: 0, t: 0, r: 0, b: 0 }; PL.space = false; PL.out = true;
function plUpdRect() { const r = canvas.getBoundingClientRect(); PL.cr.l = r.left; PL.cr.t = r.top; PL.cr.r = r.right; PL.cr.b = r.bottom; }
function plCamStep(dtReal) {
  if (PL.space) { PL.camx = PL.me.x; PL.camz = PL.me.z; return; } /* 12-20 사용자: 부드럽게 말고 바로 딱 */
  const c = PL.cr, x = PL.mx, y = PL.my; if (PL.out || x < c.l || x > c.r || y < c.t || y > c.b) return;
  let hx = 0, hy = 0; if (x < c.l + PL_EDGE) hx = -1; else if (x > c.r - PL_EDGE) hx = 1; if (y < c.t + PL_EDGE) hy = 1; else if (y > c.b - PL_EDGE) hy = -1; // hy +1 = 화면 위쪽
  if (!hx && !hy) return;
  const n = (hx && hy) ? 0.7071 : 1, sp = cam.dist * PL_PANK * dtReal * n, sy = Math.sin(cam.yaw), cy = Math.cos(cam.yaw);
  PL.camx = plClamp(PL.camx + (cy * hx - sy * hy) * sp, -150, 150); PL.camz = plClamp(PL.camz + (-sy * hx - cy * hy) * sp, -150, 150);
  if (PL.rdown && !PL.rdownDummy && PL.ready && !PL.rep) plRight(true); // 우클릭 누른 채 화면 끝 이동: 마우스 아래 바닥 목표 갱신
}
function plToggleFs() {
  const el = document.getElementById('cv'); if (!el) return;
  try {
    if (document.fullscreenElement) { const p = document.exitFullscreen(); if (p && p.catch) p.catch(() => { }); }
    else if (el.requestFullscreen) { const p = el.requestFullscreen(); if (p && p.catch) p.catch(e => { $('note').textContent = '전체화면을 못 켰습니다: ' + (e && e.message || e); }); }
    else $('note').textContent = '이 브라우저는 전체화면을 지원하지 않습니다';
  } catch (e) { $('note').textContent = '전체화면 오류: ' + e; }
}

// ---------------------------------------------------------------- 그리기
let plLB = null;
function plLines(v) {
  if (!plLB) { plLB = { vao: gl.createVertexArray(), buf: gl.createBuffer() }; gl.bindVertexArray(plLB.vao); gl.bindBuffer(gl.ARRAY_BUFFER, plLB.buf); const a = loc(LINE, 'aPos'), c = loc(LINE, 'aCol'); gl.enableVertexAttribArray(a); gl.vertexAttribPointer(a, 3, gl.FLOAT, false, 28, 0); gl.enableVertexAttribArray(c); gl.vertexAttribPointer(c, 4, gl.FLOAT, false, 28, 12); }
  gl.bindVertexArray(plLB.vao); gl.bindBuffer(gl.ARRAY_BUFFER, plLB.buf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(v), gl.STREAM_DRAW); gl.drawArrays(gl.LINES, 0, v.length / 7);
}
function plDrawUI() {
  const now = PL.t, C = PL.kc || (PL.kc = {});
  for (const k of ['Q', 'W', 'E', 'R']) { // 값이 바뀔 때만 DOM 쓰기(쿨은 0.1초 단위)
    let q = C[k]; if (!q) { const el = document.getElementById('plK' + k); if (!el) continue; q = C[k] = { el, cdv: el.querySelector('.cdv'), cdt: el.querySelector('.cdt'), sm: el.querySelector('small'), key: '' }; }
    const rem = plNoCd() ? 0 : Math.max(0, PL.cd[k] - now), tot = plCdSec(k), sw = (k === 'W' || k === 'R') && PL.shadows.some(s => s.kind === k && !s.swapped && !s.fade && !s.dash); /* 12-20 도착 뒤에만 '교체' 표시 */
    const key = Math.ceil(rem * 10) + '|' + (sw ? 1 : 0) + '|' + tot;
    if (key === q.key) continue; q.key = key;
    q.cdv.style.height = (rem > 0 && tot > 0 ? rem / tot * 100 : 0) + '%'; q.cdt.textContent = rem > 0 ? (rem >= 10 ? Math.ceil(rem) : rem.toFixed(1)) : '';
    q.el.classList.toggle('ready', rem <= 0); q.el.classList.toggle('swap', sw); q.sm.textContent = sw ? '교체' : PL_NAME[k];
  }
  plRecHud(); plDrawBars();
  for (let i = PL.floats.length - 1; i >= 0; i--) {
    const f = PL.floats[i], age = now - f.t;
    if (age > 1.1) { f.el.remove(); PL.floats.splice(i, 1); continue; }
    const p = PL.VP, w = p[3] * f.x + p[7] * (f.y + age * 0.8) + p[11] * f.z + p[15]; if (w <= 0) { f.el.style.display = 'none'; continue; }
    const nx = (p[0] * f.x + p[4] * (f.y + age * 0.8) + p[8] * f.z + p[12]) / w, ny = (p[1] * f.x + p[5] * (f.y + age * 0.8) + p[9] * f.z + p[13]) / w, r = canvas.getBoundingClientRect();
    f.el.style.display = ''; f.el.style.left = ((nx + 1) / 2 * r.width) + 'px'; f.el.style.top = ((1 - ny) / 2 * r.height) + 'px'; f.el.style.opacity = Math.min(1, (1.1 - age) * 2);
  }
}
function playDraw() {
  gl.clearColor(0.043, 0.051, 0.07, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL);
  if (!PL.ready) { $('hud').textContent = '플레이 자료 불러오는 중…'; return; }
  const m = PL.me, tgt = [PL.camx, 1.0, PL.camz], cp = Math.cos(cam.pitch);
  const eye = [tgt[0] + cam.dist * Math.sin(cam.yaw) * cp, tgt[1] + cam.dist * Math.sin(cam.pitch), tgt[2] + cam.dist * Math.cos(cam.yaw) * cp];
  const V = lookAt(eye, tgt, [0, 1, 0]), VP = m4mul(persp(50 * Math.PI / 180, canvas.width / canvas.height, 0.05, 300), V.m);
  let fl = [tgt[0] - eye[0], tgt[1] - eye[1], tgt[2] - eye[2]]; const fl_ = Math.hypot(fl[0], fl[1], fl[2]); fl = fl.map(x => x / fl_);
  PL.V = V; PL.VP = VP; PL.eye = eye; PL.fwdv = fl;
  gl.useProgram(LINE); gl.uniformMatrix4fv(uni(LINE, 'uVP'), false, VP); gl.bindVertexArray(lineVao);
  if (!$('gridCk') || $('gridCk').checked) { gl.uniform3f(uni(LINE, 'uOff'), Math.round(m.x / 5) * 5, 0, Math.round(m.z / 5) * 5); gl.drawArrays(gl.LINES, 0, 164); } /* 12-19 사용자: 웹판은 격자 숨김(웹 index 에 꺼진 gridCk) */ // 바닥 격자(5 칸 단위로 따라옴)
  gl.uniform3f(uni(LINE, 'uOff'), 0, 0, 0);
  const v = [], L = (x0, y0, z0, x1, y1, z1, c) => v.push(x0, y0, z0, c[0], c[1], c[2], c[3], x1, y1, z1, c[0], c[1], c[2], c[3]);
  const circle = (cx, cz, r, c, y, n) => { n = n || 28; for (let i = 0; i < n; i++) { const a0 = i / n * 6.2832, a1 = (i + 1) / n * 6.2832; L(cx + Math.cos(a0) * r, y || 0.02, cz + Math.sin(a0) * r, cx + Math.cos(a1) * r, y || 0.02, cz + Math.sin(a1) * r, c); } };
  const box = (cx, cz, hw, hh, c) => { const P = [[-hw, 0, -hw], [hw, 0, -hw], [hw, 0, hw], [-hw, 0, hw], [-hw, hh, -hw], [hw, hh, -hw], [hw, hh, hw], [-hw, hh, hw]]; for (const [a, b] of [[0, 1], [1, 2], [2, 3], [3, 0], [4, 5], [5, 6], [6, 7], [7, 4], [0, 4], [1, 5], [2, 6], [3, 7]]) L(cx + P[a][0], P[a][1], cz + P[a][2], cx + P[b][0], P[b][1], cz + P[b][2], c); };
  if ($('humanCk').checked) for (const d of PL.dummies) { const hot = PL.t - d.flash < 0.2; if (!$('zedCk').checked || !Z.recs.idle) box(d.x, d.z, 0.3, 1.8, d.mark ? [1, 0.35, 0.35, 1] : hot ? [1, 1, 1, 1] : [0.9, 0.8, 0.3, 1]); if (d.mark) circle(d.x, d.z, 1.0, [1, 0.35, 0.35, 1]); }
  if (PL.za) { circle(0, 0, PL_ARENA, [0.9, 0.5, 0.3, 1], 0.03, 120); circle(PL.za.me.x, PL.za.me.z, 1.1, PL.za.me.dead ? [0.5, 0.5, 0.5, 1] : [1, 0.15, 0.15, 1], 0.03, 28); if (PL.za.me.mark) circle(PL.za.me.x, PL.za.me.z, 1.5, [1, 0.35, 0.35, 1]); if (PL.zp.me.mark) circle(PL.zp.me.x, PL.zp.me.z, 1.5, [1, 0.35, 0.35, 1]); } // AI 대결: 경기장 테두리(반지름 30)·AI 발밑 빨간 고리·표식
  if (PL.marker && PL.t - PL.marker.t < 0.6) { const k = 1 - (PL.t - PL.marker.t) / 0.6; circle(PL.marker.x, PL.marker.z, 0.15 + 0.35 * k, [0.3, 0.95, 0.45, 1]); }
  const g = plMouseGround(); if (g) circle(g.x, g.z, 0.25, [0.8, 0.85, 1, 1]);
  plLines(v);
  const zs = parseFloat($('zedScale').value) || 1, bind = $('bindCk').checked, zOn = $('zedCk').checked, sOn = $('shadowCk').checked;
  const lkP = plLook('P'), lkA = plLook('A'); /* 12-22 외형 */
  const drawZ = (rec, t, x, z, yaw, extra) => zDraw(Object.assign({ rec: bind ? null : rec, t, x, y: 0, z, yaw, scale: zs }, extra || {}), VP);
  if (zOn && !m.hidden) { const q = plClipRec(m); if (q) drawZ(q.rec, q.t, m.x, m.z, m.yaw, { look: lkP }); }
  const drawSh = (list, look) => { for (const s of list) { const st = plShState(s); if (!st.vis || st.alpha <= 0.003) continue; const q = plSeg(s.segs, PL.t); if (q) drawZ(q.rec, q.t, st.x, st.z, st.yaw, { skin: st.skin, alpha: st.alpha, look }); } };
  if (zOn && $('humanCk').checked && Z.recs.idle) for (const d of PL.dummies) { // 12-19 사용자 "허수아비들 제드로 표현해": 대기 동작 제드, 내 제드를 바라봄, 맞으면 밝게
    const hot = PL.t - d.flash < 0.2; drawZ(Object.assign({}, Z.recs.idle, { loop: true }), PL.t + d.id * 0.7, d.x, d.z, FACE(m.x - d.x, m.z - d.z), { tint: hot ? 1.9 : d.mark ? 1.35 : 1, look: 'base' });
  }
  if (PL.za && zOn && !PL.za.me.hidden) { const am = PL.za.me, q = plClipRec(am); if (q) drawZ(q.rec, q.t, am.x, am.z, am.yaw, { look: lkA }); } // AI 제드(일반 제드 모델)
  if (sOn) { drawSh(PL.zp.shadows === PL.shadows ? PL.shadows : PL.zp.shadows, lkP); if (PL.za) drawSh(PL.za.shadows, lkA); }
  for (const f of PL.fxs) drawFx(f.fx, V, VP);
  const cur = m.act ? m.act.type : m.moving ? PL_TIER[m.tier].k : m.clip.name;
  let live = 0; for (const f of PL.fxs) live += f.fx.liveCount();
  const hs = '<b>플레이</b> · 동작: ' + m.clip.name + ' (' + cur + ') · 입자 ' + live + ' · 그림자 ' + PL.shadows.filter(s => !s.fade && s.kind !== 'DASH').length + '/4' + (PL.za ? ' · AI 대결 ' + Math.ceil(PL.zp.me.hp) + ' : ' + Math.ceil(PL.za.me.hp) : '') + (Z.ready ? ' · 제드 높이 ' + (Z.h * zs).toFixed(2) + '블록' : '');
  if (hs !== PL.hudS) { PL.hudS = hs; $('hud').innerHTML = hs; }
  const tms = PL.t.toFixed(2) + ' 초 (' + Math.round(PL.t * 20) + ' 틱)'; if (tms !== PL.tmS) { PL.tmS = tms; $('tm').textContent = tms; }
  plDrawUI();
}
function plSeg(segs, t) { let s = segs[0]; for (const x of segs) if (x.at <= t + 1e-9) s = x; const rec = Z.recs[s.anim]; if (!rec) return null; return { rec: Object.assign({}, rec, { loop: !!s.loop }), t: Math.max(0, t - s.at) }; }

// ---------------------------------------------------------------- 기록 모드(12-18) — 형식·사용: RECORD_FORMAT.md
const PL_REC_KEY = 'zedPlayRecords';
const plR1 = v => Math.round(v * 10) / 10, plR2 = v => Math.round(v * 100) / 100;
const plAng = (bx, bz, vx, vz) => plR1(Math.atan2(bx * vz - bz * vx, bx * vx + bz * vz) / D2R); // b 기준 v 의 부호 각(+ = 오른쪽·시계 방향, 위에서 볼 때)
function plRecLoad() { try { const a = JSON.parse(localStorage.getItem(PL_REC_KEY) || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; } }
function plRecSaveAll(a) { try { localStorage.setItem(PL_REC_KEY, JSON.stringify(a)); return true; } catch (e) { return false; } }
const plRecClean = r => { const o = Object.assign({}, r); delete o.file; return o; };
// 기록 한 줄(배열 push 하나, 입력·결과 때만 호출 — 프레임마다 아님)
function plRecPush(o, tg, g) {
  const R = PL.rec; if (!R || !R.on || (PL.cur && PL.cur !== PL.zp)) return; // AI 문맥의 기술 줄은 plRecAi 가 따로 남김
  const m = PL.me; o.t = plR2(PL.t - R.t0);
  o.zed = { x: plR2(m.x), z: plR2(m.z), yaw: plR1(m.yaw), tier: m.tier };
  if (!tg) { let bd = 1e9; for (const d of PL.foesP) { if (d.dead) continue; const r = Math.hypot(d.x - m.x, d.z - m.z); if (r < bd) { bd = r; tg = d; } } }
  if (g) o.mouse = { x: plR2(g.x), z: plR2(g.z) };
  if (tg) {
    o.tgt = { id: tg.id, x: tg.x, z: tg.z };
    let bx = m.x - tg.x, bz = m.z - tg.z; const bl = Math.hypot(bx, bz);
    if (bl > 1e-3) { bx /= bl; bz /= bl; } else { bx = 0; bz = 1; }
    const f = plFwd(m.yaw);
    o.rel = { dist: plR2(bl), face: bl > 1e-3 ? plAng(f.x, f.z, -bx, -bz) : 0 }; // face = 제드 정면에서 본 대상 방향(+ 오른쪽)
    if (g) o.rel.mouse = { dist: plR2(Math.hypot(g.x - tg.x, g.z - tg.z)), ang: plAng(bx, bz, g.x - tg.x, g.z - tg.z) };
    o.sh = PL.shadows.filter(s => !s.fade && s.kind !== 'DASH').map(s => ({ k: s.kind, x: plR2(s.x), z: plR2(s.z), dist: plR2(Math.hypot(s.x - tg.x, s.z - tg.z)), ang: plAng(bx, bz, s.x - tg.x, s.z - tg.z), swapped: !!s.swapped }));
  }
  if (o.a) o.cd = { Q: plR2(Math.max(0, PL.cd.Q - PL.t)), W: plR2(Math.max(0, PL.cd.W - PL.t)), E: plR2(Math.max(0, PL.cd.E - PL.t)), R: plR2(Math.max(0, PL.cd.R - PL.t)) };
  R.ev.push(o); if (o.a) R.n++;
}
function plRecMove(c) { // 목적지가 바뀔 때만, 끌기는 0.25초 간격
  const R = PL.rec; if (!R || !R.on) return;
  if (R.lm && Math.hypot(c.g.x - R.lm.x, c.g.z - R.lm.z) < 0.05) return;
  if (c.drag && PL.t - R.lmt < 0.25) return;
  R.lm = { x: c.g.x, z: c.g.z }; R.lmt = PL.t;
  const o = { a: 'move', ok: true, to: { x: plR2(c.g.x), z: plR2(c.g.z) } }; plRecPush(o, null, c.g);
}
function plRecStart() {
  if (!PL.ready) return; plRepStop(); PL.recStarting = true; plReset(); PL.recStarting = false;
  plRecBegin(); plRecMsg(''); plRecBtnSync();
}
function plRecBegin() { // 기록 상태 만들기(판 초기화 없이)
  const m = PL.me, ck = id => { const e = document.getElementById(id); return !!(e && e.checked); };
  PL.rec = { on: true, t0: 0, ev: [], n: 0, lm: null, lmt: -9, created: new Date(), targets: PL.dummies.map(d => ({ id: d.id, x: d.x, z: d.z })), ai: PL.za ? { aiw: window.__AIW || null, diff: PL.duel.diff, hp: PL.duel.hp, hpP: PL.duel.hpP, cdrA: PL.duel.cdrA, keepDummies: PL.duel.keep, x: PL.za.me.x, z: PL.za.me.z, yaw: PL.za.me.yaw } : null,
    start: { x: m.x, z: m.z, yaw: m.yaw, tier: m.tier }, opts: { noCd: ck('plNoCd'), rank: plRank(), kill: ck('plKill'), cdr: plCdr(), as: plAs() } };
  if (typeof PLI !== 'undefined' && !PLI.fast) Object.assign(PL.rec.opts, PLI.recOpts());
}
function plRecStop(autoNote) {
  const R = PL.rec; if (!R || !R.on) return; R.on = false;
  const d = R.created, p = n => String(n).padStart(2, '0'), ne = document.getElementById('plRecNote');
  const rec = { version: 1, created: d.toISOString(), name: d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds()),
    note: typeof autoNote === 'string' ? autoNote : ne ? ne.value : '', auto: !!R.auto, duration: plR2(PL.t - R.t0), tierOrder: PL_TIER.map(T => T.k), targets: R.targets, ai: R.ai, start: { zed: R.start }, opts: R.opts, events: R.ev };
  const all = plRecLoad(); all.push(rec); const okLocal = plRecSaveAll(all);
  plRecBtnSync(); plRecMsg(okLocal ? (R.auto ? '대결 기록 자동 저장됨' : '') : '브라우저 저장 실패(용량)'); if (!R.auto) plRecOpen(true);
  plRecUpload(rec);
}
async function plRecUpload(rec) {
  try {
    const r = await fetch('/api/record', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(plRecClean(rec)) });
    const j = await r.json(); if (!r.ok || !j.ok) throw new Error('http ' + r.status);
    rec.file = j.file; const all = plRecLoad(), x = all.find(q => q.created === rec.created); if (x) { x.file = j.file; plRecSaveAll(all); }
    plRecMsg('파일 저장: records/' + j.file);
  } catch (e) { plRecMsg('파일 저장 실패, 서버 확인(브라우저에만 저장됨 — 「서버로 올리기」로 다시)'); }
  plRecRefresh();
}
function plRecMsg(t) { if (PL.recMsg) PL.recMsg.textContent = t; }
function plRecBtnSync() { if (PL.recBtn) PL.recBtn.textContent = PL.rec && PL.rec.on ? '■ 기록 정지' : '● 기록 시작'; }
function plRecHud() {
  const e = PL.recEl; if (!e) return; let s = '', c = '';
  if (PL.rec && PL.rec.on) { s = '● ' + (PL.t - PL.rec.t0).toFixed(1) + '초 · ' + PL.rec.n + '개'; c = '#ff4d4d'; }
  else if (PL.rep) { s = '▶ 다시 보기 ' + Math.min(PL.rep.dur, PL.t + PL.rep.base).toFixed(1) + '/' + PL.rep.dur + '초'; c = '#7fb3ff'; }
  if (s !== PL.recTxt) { PL.recTxt = s; e.textContent = s; e.style.color = c; }
}
// ---- 다시 보기: 기록한 입력을 같은 시각에 다시 넣음(시작 상태·쿨·시드 초기화 후)
function plRecReplay(rec) {
  if (!PL.ready || !rec || !rec.events) return; plRecStop(); PL.rep = null; if (PL.duel.on) { PL.duel.on = false; plDuelSync(); } plReset(); // 다시 보기는 허수아비 판(AI 대결 끔)
  plRepApplyStart(rec);
  const set = (id, v, b) => { const e = document.getElementById(id); if (e) { if (b) e.checked = !!v; else e.value = v; } };
  if (rec.opts) { set('plNoCd', rec.opts.noCd, true); set('plKill', rec.opts.kill, true); set('plRank', rec.opts.rank, false); set('plCdr', rec.opts.cdr || 0, false); set('plAs', rec.opts.as || 1.2, false); }
  PL.rep = { ev: rec.events, i: 0, base: 0, aa: rec.events.filter(e => e.r === 'swing').map(e => e.an), mouse: null, dur: rec.duration || 0, rec };
  if (PL.rep.dur === 0 && rec.events.length) PL.rep.dur = rec.events[rec.events.length - 1].t;
  PL.paused = false; if (PL.repBtn) PL.repBtn.style.display = '';
}
function plRepApplyStart(rec) {
  if (rec.targets) for (const t of rec.targets) { const d = PL.dummies[t.id]; if (d) { d.x = t.x; d.z = t.z; } }
  const z = rec.start && rec.start.zed; if (z) { const m = PL.me; m.x = z.x; m.z = z.z; m.yaw = z.yaw; m.tier = z.tier; }
}
function plRepStop() { if (!PL.rep) return; PL.rep = null; { const it = PL.zp && PL.zp.it; if (it && it.tierSave !== undefined) it.tierSave = 1; else PL.me.tier = 1; } /* 12-20 옛 기록의 이동 단계가 남지 않게 달리기로 */ if (PL.repBtn) PL.repBtn.style.display = 'none'; PL.recTxt = null; }
function plRepStep() {
  const R = PL.rep;
  while (PL.rep && R.i < R.ev.length && R.ev[R.i].t <= PL.t + R.base + 1e-9) plRepDo(R.ev[R.i++]);
  if (PL.rep && R.i >= R.ev.length && PL.t + R.base > R.dur + 3) plRepStop();
}
function plRepDo(e) {
  if (e.r || e.ok === false) return; const R = PL.rep, m = PL.me;
  if (e.a === 'move') plCmd({ kind: 'move', g: { x: e.to.x, z: e.to.z } });
  else if (e.a === 'AA') { const d = PL.dummies[e.tgt.id]; if (d) plCmd({ kind: 'atk', d }); }
  else if (e.a === 'stop') { m.goal = null; m.atk = null; m.rChase = null; }
  else if (e.a === 'tier') m.tier = e.n;
  else if (e.a === 'as') { const c = document.getElementById('plAs'); if (c) c.value = e.v; }
  else if (e.a === 'cdr') { const c = document.getElementById('plCdr'); if (c) c.value = e.v; }
  else if (e.a === 'reset') { R.base = e.t; plReset(); plRepApplyStart(R.rec); }
  else if (e.a === 'frenzy') plFrenzyTry(); /* 12-19 리뷰: 재생에도 광란·그물 */
  else if (e.a === 'net') { R.mouse = e.mouse || null; plNetTry(); }
  else if (/^[QWER]2?$/.test(e.a)) { R.mouse = e.mouse || null; plCmd({ kind: 'skill', k: e.a.charAt(0), at: PL.t }); }
}
// ---- 화면
function plRecBuildUI(opt, cv) {
  const mk = (tag, txt, st) => { const e = document.createElement(tag); if (txt) e.textContent = txt; if (st) e.style.cssText = st; return e; };
  const row = mk('div', '', 'display:flex;gap:4px;align-items:center;flex-wrap:wrap;border-top:1px solid #2c3350;padding-top:4px;margin-top:2px');
  PL.recBtn = mk('button', '● 기록 시작'); PL.recBtn.id = 'plRecBtn'; PL.recBtn.title = '시작하면 지금 상태를 처음으로 되돌리고(초기화) 입력을 기록합니다';
  const note = mk('input', '', 'width:90px'); note.id = 'plRecNote'; note.placeholder = '메모'; note.maxLength = 80;
  PL.recEl = mk('span', '', 'font-weight:700;min-width:70px');
  const lb = mk('button', '기록 목록'); const stp = mk('button', '■ 다시 보기 중지'); stp.style.display = 'none'; PL.repBtn = stp;
  row.append(PL.recBtn, note, PL.recEl, lb, stp); opt.appendChild(row);
  const rot = mk('label'); rot.innerHTML = '<input type="checkbox" id="plRot"> 왼쪽 버튼으로 끌어 시점 회전'; opt.insertBefore(rot, row);
  const cd = mk('label'); cd.innerHTML = '<span>쿨타임 감소</span><span><input type="number" id="plCdr" min="0" max="100" step="5" value="0"> %</span>'; cd.className = 'pf'; opt.insertBefore(cd, row);
  const ci = cd.querySelector('input'); try { const v = localStorage.getItem('zedPlayCdr'); if (v !== null) ci.value = plClamp(+v || 0, 0, 100); } catch (e) { }
  ci.addEventListener('change', () => { ci.value = plCdr(); try { localStorage.setItem('zedPlayCdr', ci.value); } catch (e) { } plRecPush({ a: 'cdr', ok: true, v: +ci.value }, null, null); });
  ci.addEventListener('keydown', e => e.stopPropagation());
  const asl = mk('label'); asl.innerHTML = '<span>공격 속도</span><span><input type="number" id="plAs" min="0.5" max="2.5" step="0.1" value="1.2"> 회/초</span>'; asl.className = 'pf'; opt.insertBefore(asl, row);
  const ai = asl.querySelector('input'); try { const v = localStorage.getItem('zedPlayAs'); if (v !== null) ai.value = plClamp(+v || 1.2, 0.5, 2.5); } catch (e) { }
  ai.addEventListener('change', () => { ai.value = plAs(); try { localStorage.setItem('zedPlayAs', ai.value); } catch (e) { } plRecPush({ a: 'as', ok: true, v: +ai.value }, null, null); });
  ai.addEventListener('keydown', e => e.stopPropagation());
  const rc = rot.firstChild; try { rc.checked = localStorage.getItem('zedPlayRotate') === '1'; } catch (e) { } PL.rotate = rc.checked;
  rc.addEventListener('change', () => { PL.rotate = rc.checked; try { localStorage.setItem('zedPlayRotate', rc.checked ? '1' : '0'); } catch (e) { } rc.blur(); });
  PL.recMsg = mk('div', '', 'color:#ffcf8a;max-width:260px'); opt.appendChild(PL.recMsg);
  const pn = mk('div', '', 'position:absolute;left:10px;top:8px;width:430px;max-height:70%;overflow:auto;background:rgba(16,19,27,.93);border:1px solid #2c3350;border-radius:5px;padding:6px 8px;font-size:12px;display:none'); pn.id = 'plRecPanel';
  pn.addEventListener('mousedown', e => e.stopPropagation()); pn.addEventListener('contextmenu', e => e.stopPropagation()); cv.appendChild(pn); PL.recPanel = pn;
  PL.recBtn.addEventListener('click', e => { e.stopPropagation(); if (PL.rec && PL.rec.on) plRecStop(); else plRecStart(); e.currentTarget.blur(); });
  lb.addEventListener('click', e => { e.stopPropagation(); plRecOpen(pn.style.display === 'none'); e.currentTarget.blur(); });
  stp.addEventListener('click', e => { e.stopPropagation(); plRepStop(); e.currentTarget.blur(); });
}
function plRecOpen(v) { if (!PL.recPanel) return; PL.recPanel.style.display = v ? '' : 'none'; if (v) plRecRefresh(); }
PL.recCache = {};
async function plRecRefresh() {
  const pn = PL.recPanel; if (!pn || pn.style.display === 'none') return;
  const loc = plRecLoad(); let srv = null;
  try { const r = await fetch('/api/records'); if (r.ok) srv = await r.json(); } catch (e) { }
  const rows = loc.map(r => ({ rec: r, file: r.file || null, on: !!(srv && r.file && srv.some(f => f.file === r.file)) }));
  if (srv) {
    const have = new Set(loc.map(r => r.file).filter(Boolean));
    for (const f of srv) if (!have.has(f.file)) {
      if (!PL.recCache[f.file]) { try { PL.recCache[f.file] = await (await fetch('records/' + encodeURIComponent(f.file))).json(); } catch (e) { continue; } }
      rows.push({ rec: PL.recCache[f.file], file: f.file, on: true, serverOnly: true });
    }
  }
  plRecRender(rows, srv !== null);
}
function plRecRender(rows, srvOk) {
  const pn = PL.recPanel; pn.textContent = '';
  const mk = (tag, txt, st) => { const e = document.createElement(tag); if (txt) e.textContent = txt; if (st) e.style.cssText = st; return e; };
  const hd = mk('div', '기록 ' + rows.length + '개 · ' + (srvOk ? '서버 연결됨(records/ 폴더)' : '서버 안 됨 — 브라우저에만 저장'), 'display:flex;justify-content:space-between;margin-bottom:4px;font-weight:700');
  const x = mk('button', '닫기'); x.addEventListener('click', e => { e.stopPropagation(); pn.style.display = 'none'; }); hd.appendChild(x); pn.appendChild(hd);
  rows.sort((a, b) => (a.rec.created < b.rec.created ? 1 : -1));
  for (const r of rows) {
    const rec = r.rec, ev = rec.events || [], acts = ev.filter(e => e.a).length;
    const box = mk('div', '', 'border-top:1px solid #2c3350;padding:4px 0');
    box.appendChild(mk('div', rec.name + ' · ' + rec.duration + '초 · 행동 ' + acts + '개 · ' + (r.on ? '서버 저장됨' : '서버에 없음') + (rec.note ? ' · ' + rec.note : '')));
    const bt = mk('div', '', 'display:flex;gap:4px;flex-wrap:wrap;margin-top:3px');
    const add = (t, fn) => { const b = mk('button', t); b.addEventListener('click', ev2 => { ev2.stopPropagation(); fn(b); b.blur(); }); bt.appendChild(b); };
    add('다시 보기', () => plRecReplay(rec));
    add('JSON 복사', b => plRecCopy(JSON.stringify(plRecClean(rec), null, 1)).then(ok => { b.textContent = ok ? '복사됨' : '복사 실패'; setTimeout(() => b.textContent = 'JSON 복사', 1500); }));
    add('파일로 저장', () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(plRecClean(rec), null, 1)], { type: 'application/json' })); a.download = 'zed_record_' + rec.name.replace(/[ :]/g, (c) => c === ' ' ? '_' : '-') + '.json'; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); });
    if (!r.on && !r.serverOnly) add('서버로 올리기', () => plRecUpload(rec));
    add('삭제', async () => {
      if (r.file && r.on) { try { await fetch('/api/record?file=' + encodeURIComponent(r.file), { method: 'DELETE' }); } catch (e) { } delete PL.recCache[r.file]; }
      if (!r.serverOnly) { plRecSaveAll(plRecLoad().filter(q => q.created !== rec.created)); }
      plRecRefresh();
    });
    box.appendChild(bt); pn.appendChild(box);
  }
}
async function plRecCopy(t) {
  try { await navigator.clipboard.writeText(t); return true; } catch (e) { }
  try { const a = document.createElement('textarea'); a.value = t; a.style.cssText = 'position:fixed;opacity:0'; document.body.appendChild(a); a.select(); const ok = document.execCommand('copy'); a.remove(); return ok; } catch (e) { return false; }
}

// ================================================================ AI 제드 대결 (12-18, 2단계) — AI 판단은 zedai.js(ZedAI), 실행은 위의 기술 함수(plQ·plW·plE·plR·plSwap·plSwing)를 AI 문맥으로 호출.
// 명령 형식은 zedai.js 머리 주석·zedai_test.html 참고: move{x,z,tier,speed,strafe} stop face{x,z,maxDeg} aim{key,aim,skip} cast{key:Q|W|E|R|AA|W2|R2|SWAP,aim,anim,castId,cdTicks,...} cd dodge net netswap note.
// 피해 단위 = LoL 값(ZedAI.dmgOf: Q 첫 대상 100% 이후 60%·E·평타 x치명 2·약자 멸시·R 일격+저장 %), 체력은 옵션 칸(기본 3000, 양쪽 같음). 같은 팀 공격 없음(대상 = 상대 제드·허수아비).
function plDmg(tg, src, amt, ranged, by, cid) { // 제드 대상 피해. 반환 true = 들어감, false = 막힘(AI 회피·그물 / 이미 끝남)
  const D = PL.duel; if (!tg.zed || tg.dead || D.over || !(amt > 0)) return false;
  const zd = tg.zd, isMe = tg === PL.zp.me;
  if (PL.t < (tg.rUntil || 0)) return false; // 궁극기 시전 중(돌진~일격): 영향 없음
  if (by !== 'ITEM' && by !== 'EXEC' && zd.ai && zd.ai.onHurt({ ranged, projectile: by === 'Q', ax: src.x, az: src.z })) {
    PL.aiStat.blocked = (PL.aiStat.blocked || 0) + 1; plFloat(tg.x, 2.7, tg.z, '회피', '#8fd'); plRecAi({ ai: 'hurt', by, dmg: 0, blocked: true, hp: Math.round(tg.hp) }); return false;
  }
  const raw = amt; /* 12-19 궁 저장 = 방어 전 피해(위키 pre-mitigation, 게임 items.lastBase 와 같게) */
  let loss = amt; if (typeof PLI !== 'undefined' && !PLI.fast) { amt = PLI.pre(tg, src, amt, by); loss = PLI.absorb(tg, amt, by); } // 12-19 아이템: 쇼진·방어력·월식 보호막(기본값은 건너뜀)
  tg.hp = Math.max(0, tg.hp - loss); if (tg.mark && by !== 'R' && by !== 'Rpop') tg.stored += raw; tg.flash = PL.t;
  plFloat(tg.x, 2.7, tg.z, '-' + Math.round(amt), by === 'ITEM' || by === 'EXEC' ? '#ff4040' : '#ffffff'); /* 12-19 사용자: 제드 피해 흰색, 아이템 피해 붉은색 */
  if (isMe) plRun(PL.zp, () => plRecPush({ r: 'hurt', by, dmg: Math.round(amt), hp: Math.round(tg.hp) }, null, null)); else plRecAi({ ai: 'hurt', by, dmg: Math.round(amt), hp: Math.round(tg.hp) });
  if (tg.hp <= 0) plDuelEnd(tg);
  if (typeof PLI !== 'undefined' && !PLI.fast) PLI.post(tg, src, amt, by, cid);
  return true;
}
function plDuelEnd(loser) {
  const D = PL.duel; if (D.over) return;
  loser.dead = true; loser.hp = 0; loser.act = null; loser.goal = null; loser.atk = null; loser.moving = false; loser.clip = { name: 'death', loop: false, t: 0, rate: 1 };
  const win = loser === PL.zp.me ? PL.za.me : PL.zp.me; win.goal = null; win.atk = null;
  D.over = { winner: win === PL.zp.me ? 'P' : 'A', t: PL.t };
  for (const z of [PL.za, PL.zp]) if (z && z.ai) z.ai.event({ type: 'foeDied' });
  plRecAi({ ai: 'end', winner: D.over.winner });
  if (PL.rec && PL.rec.on && PL.rec.auto) plRecStop('자동 대결 기록 · ' + (D.over.winner === 'P' ? '승리' : '패배') + ' · ' + plR1(PL.t - (D.startAt || 0)) + '초');
  const ov = document.getElementById('plDuelEnd'), mg = document.getElementById('plDuelMsg');
  if (ov && mg) { mg.textContent = D.over.winner === 'P' ? '승리!' : '패배…'; mg.style.color = D.over.winner === 'P' ? '#7fe08f' : '#ff7d7d'; ov.style.display = ''; }
}
function plAiTick(za, zf) { // 자기 대전(D.selfplay)이면 플레이어 쪽도 AI 가 같은 함수로 움직임(자기, 상대) 를 받음
  za = za || PL.za; zf = zf || PL.zp; const a = za.me, p = zf.me, st = PL.aiStat;
  const w = za.w || (za.w = { t: 0, self: { x: 0, z: 0, yaw: 0, hp: 0, maxHp: 0, shadows: [] }, foe: { id: 1, x: 0, z: 0, yaw: 0, hp: 0, maxHp: 0, r: 0.3, slowed: false, projectiles: [] }, wp: [], ws: [] });
  w.t = za.tick++; const s = w.self, f = w.foe;
  s.x = a.x; s.z = a.z; s.yaw = a.yaw; s.hp = a.hp; s.maxHp = a.maxHp;
  const sh = s.shadows; sh.length = 0; let k = 0;
  for (const q of za.shadows) {
    if (q.gone) continue; const t = plShState(q), o = w.ws[k] || (w.ws[k] = {}); k++;
    o.id = q.id; o.x = t.x; o.z = t.z; o.kind = q.kind; o.age = Math.round((PL.t - q.born) * 20); o.hidden = !t.vis; o.fading = !!q.fade; o.swapped = !!q.swapped; o.life = Math.round(q.life * 20); sh.push(o);
  }
  f.x = p.x; f.z = p.z; f.yaw = p.yaw; f.hp = p.hp; f.maxHp = p.maxHp; f.slowed = PL.t < p.slowUntil; f.slowLeft = Math.max(0, Math.round((p.slowUntil - PL.t) * 20)); f.slowMul = PL.t < p.slowUntil ? p.slowMul : 1; // 12-18 둔화 남은 틱·배율(WE 둔화 뒤 Q)
  { // 12-18 AI 가 상대 쿨·시전·그림자를 본다(남은 틱 / 시전 중 기술과 경과 틱 / 상대 그림자 위치)
    const zc = PL.cur === zf ? PL.cd : zf.cd, zs = PL.cur === zf ? PL.shadows : zf.shadows, nc = plNoCd(), cd = f.cd || (f.cd = { Q: 0, W: 0, E: 0, R: 0 });
    for (const k of ['Q', 'W', 'E', 'R']) cd[k] = nc ? 0 : Math.max(0, Math.round((zc[k] - PL.t) * 20));
    const pa = p.act; if (pa) { const o = f.act || (f.act = {}); o.key = pa.type; o.age = Math.round((PL.t - pa.t0) * 20); } else f.act = null;
    const fs = f.shadows || (f.shadows = []); fs.length = 0; for (const q of zs) { if (q.gone || q.fade || q.kind === 'DASH') continue; const t2 = plShState(q); fs.push({ x: t2.x, z: t2.z, kind: q.kind, hidden: !t2.vis, swapped: !!q.swapped }); }
  }
  const pr = f.projectiles; pr.length = 0; k = 0;
  for (const q of PL.shots) { if (q.own !== zf || !q.alive) continue; const o = w.wp[k] || (w.wp[k] = { shuriken: true }); k++; o.x = q.x; o.z = q.z; o.vx = q.dx * 1.5; o.vz = q.dz * 1.5; pr.push(o); }
  if (za.ai._b.wCd <= 0 && st.ready.W > w.t) st.ready.W = w.t; // 회피 중엔 AI 가 W 쿨을 0 으로 풀어 둠(ZedPatterns.tickEvade) — 쿨 위반 판정도 같게
  const t0 = performance.now(); const cmds = za.ai.tick(w); st.aiMs = (st.aiMs || 0) + performance.now() - t0; st.n++;
  plRun(za, () => { for (let i = 0; i < cmds.length; i++) plAiExec(cmds[i], za, zf); });
}
function plAiExec(c, za, zf) {
  za = za || PL.za; zf = zf || PL.zp; const m = za.me, st = PL.aiStat, p = zf.me, ty = c.type;
  st.cmds[ty] = (st.cmds[ty] || 0) + 1;
  if (m.dead) return;
  if (ty === 'move') { m.goal = { x: c.x, z: c.z }; m.goalT = PL.t; m.tier = c.tier | 0; m.atk = null; plRecAiMove(c); }
  else if (ty === 'stop') { m.goal = null; plRecAi({ ai: 'stop' }); }
  else if (ty === 'face' && !m.act) { m.faceX = c.x; m.faceZ = c.z; m.faceT = PL.t; } /* 12-20 사용자 "벌벌 떠는데": 매 틱 '상대 보기'와 걷기의 '가는 쪽 보기'가 서로 몸을 돌려 떨었음 → 걷는 동안은 가는 쪽만, 서 있을 때만 상대를 봄(게임 MoveControl 과 같은 결과) */
  else if (ty === 'face') { if ((!m.act || m.act.type !== 'R') && Math.hypot(c.x - m.x, c.z - m.z) > 1e-3) plTurn(m, FACE(c.x - m.x, c.z - m.z), c.maxDeg || 360); }
  else if (ty === 'aim') {
    if (c.key === 'Q' && c.aim) { za.aimQ = { x: c.aim.x, z: c.aim.z }; plFace(za.aimQ); for (const s of plLiveSh()) plShAim(s, c.aim.x, c.aim.z); }
    else if (c.key === 'W' && !c.skip && c.aim) { const n = plLiveSh().length; plWShadow(m, c.aim); st.wShadows = (st.wShadows || 0) + 1; if (plLiveSh().length < 1 && n < 1) st.fails.push({ t: c.t, key: 'W-aim', why: 'no shadow' }); }
  } else if (ty === 'cast') {
    const k = c.key; let ok = true, why = '';
    if (m.act && m.act.type !== 'R') plEndAct(false);
    za.cid[k] = c.castId;
    if (k === 'Q') { za.aimQ = c.aim ? { x: c.aim.x, z: c.aim.z } : null; plQ(c.aim); ok = !!m.act && m.act.type === 'Q'; }
    else if (k === 'W') { plW(c.aim); ok = !!m.act && m.act.type === 'W'; }
    else if (k === 'E') { plE(c.aim); ok = !!m.act && m.act.type === 'E'; }
    else if (k === 'R') { plR(c.aim); ok = !!m.act && m.act.type === 'R'; if (!ok) why = 'R 대상 없음(사거리)'; }
    else if (k === 'AA') { plSwing(p, c); ok = !!m.act && m.act.type === 'AA'; }
    else { const sh = za.shadows.find(x => x.id === c.shadowId && !x.gone && !x.fade); if (sh) { plSwap(sh, c.aim, c.delay); ok = !!m.act && m.act.type === 'SWAP'; } else { ok = false; why = '그림자 없음'; } }
    if (!ok) st.fails.push({ t: c.t, key: k, why: why || 'act 없음', combo: c.combo });
    st.casts.push({ t: c.t, key: k, combo: c.combo, cd: c.cdTicks, ok, d: +Math.hypot(p.x - m.x, p.z - m.z).toFixed(1), act: m.act ? m.act.anim : null });
    if (k === 'Q' || k === 'W' || k === 'E' || k === 'R') { // 쿨 위반: AI 가 알린 쿨(cdTicks)이 안 지났는데 같은 기술을 또 씀(W 는 회피 중 쿨 0 으로 풀림)
      const rd = st.ready[k], cb = c.combo && ZedAI.COMBOS[c.combo]; // 궁극기 연계(ultimate)는 원본에서 시작 때만 쿨을 보고 단계는 쿨 없이 연달아 씀(R 쓸 때 Q·E 쿨 무시) — 위반이 아니라 별도 집계
      if (rd !== undefined && c.t < rd && !(k === 'W' && za.ai.snapshot().evading)) { if (cb && cb.ultimate) st.ultCd = (st.ultCd || 0) + 1; else st.viol.push(k + '@' + c.t + ' (준비 ' + rd + ' combo ' + c.combo + ')'); }
      if (c.cdTicks) st.ready[k] = c.t + c.cdTicks;
    }
    plRecAi({ ai: 'cast', slow: PL.t < p.slowUntil ? 1 : 0, key: k, combo: c.combo, anim: m.act ? m.act.anim : null, ok, aim: c.aim ? { x: plR2(c.aim.x), z: plR2(c.aim.z) } : null, cdTicks: c.cdTicks });
  } else if (ty === 'cd') { if (c.key) st.ready[c.key] = c.t + c.ticks; }
  else if (ty === 'dodge') { // 회피 W: 제자리에 그림자를 남기고 목적지로 순간이동(shadow_cast_fast)
    if (m.act && m.act.type !== 'R') plEndAct(false);
    plMakeAct('W', 'shadow_cast_fast', {}); m.goal = null; if (c.face) m.yaw = FACE(c.face.x - c.from.x, c.face.z - c.from.z);
    const sh = plSpawnShadow(c.from.x, c.from.z, m.yaw, 'W', c.life); plShArrive(sh);
    if (typeof floorShadowEnd === 'function') { const q = floorShadowEnd(c.from.x, c.from.z, c.to.x, c.to.z, Math.max(PL_W_MAX, Math.hypot(c.to.x - c.from.x, c.to.z - c.from.z))); c.to = { x: q[0], z: q[1] }; } /* 12-19 회피 순간이동 목적지가 벽이면 */
    plFx('cloneswap', 'hit', plAtPos(c.from.x, 0, c.from.z, m.yaw), false, null); m.x = c.to.x; m.z = c.to.z; plFx('cloneswap', 'hit', plAtPos(c.to.x, 0, c.to.z, m.yaw), false, null);
    st.dodges = (st.dodges || 0) + 1; plRecAi({ ai: 'dodge', to: { x: plR2(c.to.x), z: plR2(c.to.z) } });
  } else if (ty === 'net') { // 그물: 기존 그림자는 사라지고 대상 둘레로 그림자 6개가 날아감
    if (m.act && m.act.type !== 'R') plEndAct(false);
    plMakeAct('W', 'shadow_cast_fast', {}); m.goal = null;
    if (c.fadeExisting) for (const s of plLiveSh()) plFadeSh(s);
    for (const v of c.shadows) { let tx = v.to.x, tz = v.to.z; if (typeof floorShadowEnd === 'function') { const q = floorShadowEnd(v.from.x, v.from.z, tx, tz, Math.hypot(tx - v.from.x, tz - v.from.z)); tx = q[0]; tz = q[1]; } /* 12-19 */ const s = plSpawnShadow(v.from.x, v.from.z, FACE(tx - v.from.x, tz - v.from.z), 'W', v.life, true); s.hide = true; s.dash = { x: tx, z: tz }; s.spd = v.speed; plFx('w_mis', 'on', plShOwn(s), true, s); }
    st.nets = (st.nets || 0) + 1; plRecAi({ ai: 'net', center: { x: plR2(c.center.x), z: plR2(c.center.z) } });
  } else if (ty === 'netswap') {
    const sh = za.shadows.find(x => x.id === c.shadowId && !x.gone);
    if (sh) { if (m.act && m.act.type !== 'R') plEndAct(false); plSwap(sh, c.face, 2); st.netswaps = (st.netswaps || 0) + 1; plRecAi({ ai: 'netswap' }); } else st.fails.push({ t: c.t, key: 'netswap', why: '그림자 없음' });
  }
}
function plStepAi(dt) { // AI 판단 20Hz + AI 제드 이동·동작·그림자 진행(플레이어와 같은 함수, AI 문맥)
  const za = PL.za, D = PL.duel;
  if (!D.over && !PL.rep && PL.t >= (D.startAt || 0)) { za.acc += dt; while (za.acc >= 0.05 - 1e-9) { za.acc -= 0.05; plAiTick(za, PL.zp); }
    const zp = PL.zp; if (zp.ai) { zp.acc += dt; while (zp.acc >= 0.05 - 1e-9) { zp.acc -= 0.05; plAiTick(zp, za); } } }
  plRun(za, () => { plStepMe(dt); PL.me.clip.t += dt * PL.me.clip.rate; plStepShadows(dt); });
}
// ---- 기록(AI 제드의 위치·행동). 형식: RECORD_FORMAT.md 「AI 대결」
function plRecAi(o) {
  const R = PL.rec; if (!R || !R.on || !PL.za) return;
  const a = PL.za.me, p = PL.zp.me; o.t = plR2(PL.t - R.t0);
  o.zed = { x: plR2(a.x), z: plR2(a.z), yaw: plR1(a.yaw), tier: a.tier };
  o.tgt = { id: 'P', x: plR2(p.x), z: plR2(p.z), yaw: plR1(p.yaw) };
  let bx = a.x - p.x, bz = a.z - p.z; const bl = Math.hypot(bx, bz); if (bl > 1e-3) { bx /= bl; bz /= bl; } else { bx = 0; bz = 1; }
  const f = plFwd(a.yaw), pf = plFwd(p.yaw);
  o.rel = { dist: plR2(bl), face: bl > 1e-3 ? plAng(f.x, f.z, -bx, -bz) : 0, ang: bl > 1e-3 ? plAng(pf.x, pf.z, bx, bz) : 0 }; // face = AI 정면에서 본 플레이어(+오른쪽), ang = 플레이어 정면 기준 AI 위치 방향(+오른쪽)
  o.hp = { ai: Math.round(a.hp), me: Math.round(p.hp) };
  o.sh = PL.za.shadows.filter(s => !s.gone && !s.fade && s.kind !== 'DASH').map(s => ({ k: s.kind, x: plR2(s.x), z: plR2(s.z), dist: plR2(Math.hypot(s.x - p.x, s.z - p.z)), swapped: !!s.swapped }));
  R.ev.push(o);
}
function plRecAiMove(c) { // 목적지가 바뀔 때만, 0.25초 간격
  const R = PL.rec; if (!R || !R.on) return;
  if (R.alm && Math.hypot(c.x - R.alm.x, c.z - R.alm.z) < 0.3) return; if (PL.t - (R.almt || -9) < 0.25) return;
  R.alm = { x: c.x, z: c.z }; R.almt = PL.t; plRecAi({ ai: 'move', to: { x: plR2(c.x), z: plR2(c.z) }, tier: c.tier, why: c.why || null });
}
// ---- 옵션 칸·체력 바·결과 표시
function plDuelSync() { const g = id => document.getElementById(id), D = PL.duel; if (!g('plDuel')) return; g('plDuel').checked = D.on; g('plDuelDiff').value = D.diff; g('plDuelKeep').checked = D.keep; g('plDuelNoFz').checked = !!D.noFz; g('plDuelHp').value = D.hp; g('plDuelHpP').value = D.hpP || D.hp; g('plDuelCdrA').value = D.cdrA || 0; plOptSync(); }
function plDuelApply() {
  const g = id => document.getElementById(id), D = PL.duel;
  D.on = g('plDuel').checked; D.diff = plClamp(+g('plDuelDiff').value || 2, 1, 3); D.keep = g('plDuelKeep').checked; D.noFz = g('plDuelNoFz').checked; D.hp = plClamp(Math.round(+g('plDuelHp').value) || 3000, 100, 100000); D.hpP = plClamp(Math.round(+g('plDuelHpP').value) || 3000, 100, 100000); D.cdrA = plClamp(+g('plDuelCdrA').value || 0, 0, 90);
  try { localStorage.setItem('zedPlayDuel', JSON.stringify({ diff: D.diff, keep: D.keep, hp: D.hp, hpP: D.hpP, cdrA: D.cdrA, noFz: D.noFz })); } catch (e) { }
  plRecStop(); plRepStop(); plReset(); plDuelSync();
}
/* 12-22 사용자: 난이도별 제드 외형. AI 제드 = 자동(난이도·룬), 내 제드 = 기본이 처음 값. 고른 값은 이 브라우저에 기억 */
const PL_LOOK = { P: 'base', A: 'auto' };
try { const j = JSON.parse(localStorage.getItem('zedPlayLook') || 'null'); if (j) for (const k of ['P', 'A']) if (j[k] === 'auto' || Z_LOOKS.some(x => x[0] === j[k])) PL_LOOK[k] = j[k]; } catch (e) { }
function plLook(k) { return PL_LOOK[k] !== 'auto' ? PL_LOOK[k] : zLookFor(PL.duel.diff, typeof PLI !== 'undefined' && PLI.opt ? PLI.opt[k] : 'none'); }
function plLookRow(k) {
  const l = document.createElement('label'), s = document.createElement('select'); l.className = 'pf'; l.title = '난이도에 맞춤: 1 기본 / 2 감전은 붉은색, 정복자는 흰색 / 3 양자 은하계 학살자'; l.innerHTML = '<span style="font-weight:700;color:#fff">스킨</span>'; s.id = 'plLook' + k; s.style.width = '150px';
  for (const [v, t] of [['auto', '난이도에 맞춤'], ...Z_LOOKS]) s.add(new Option(t, v)); s.value = PL_LOOK[k]; l.appendChild(s);
  s.addEventListener('change', () => { PL_LOOK[k] = s.value; if (plLook(k) === 'quantum') plQfxLoad(); try { localStorage.setItem('zedPlayLook', JSON.stringify(PL_LOOK)); } catch (e) { } s.blur(); }); s.addEventListener('keydown', e => e.stopPropagation()); return l;
}
function plDuelBuildUI(opt, cv) {
  const row = document.createElement('div'); row.style.cssText = 'display:flex;gap:6px;align-items:center;flex-wrap:wrap;border-top:1px solid #2c3350;padding-top:4px;margin-top:2px';
  row.innerHTML = '<label style="display:none"><input type="checkbox" id="plDuel"></label>' + /* 켜고 끄는 건 「대결 시작」 버튼이 함 */
    '<label class="pf" title="높을수록 레벨·스킬 레벨이 높아집니다(기술 피해는 두 제드가 같이 올라갑니다)"><span>난이도</span><select id="plDuelDiff"><option value="1">1 쉬움</option><option value="2">2 보통</option><option value="3">3 어려움</option></select></label>' +
    '<label class="pf"><span>체력</span><input type="number" id="plDuelHp" min="100" max="100000" step="100"></label><label class="pf"><span>체력</span><input type="number" id="plDuelHpP" min="100" max="100000" step="100"></label>' +
    '<label class="pf"><span>쿨타임 감소</span><span><input type="number" id="plDuelCdrA" min="0" max="90" step="5"> %</span></label>' +
    '<label title="켜면 AI 제드가 광란 두 가지(6각형 그림자 그물·재사용 대기 없음)를 모두 쓰지 않습니다"><input type="checkbox" id="plDuelNoFz"> 광란 안 씀</label><label><input type="checkbox" id="plDuelKeep"> 대결 중 허수아비도 두기</label>';
  opt.insertBefore(row, PL.recMsg || null); plDuelSync();
  for (const e of row.querySelectorAll('input,select')) { e.addEventListener('change', () => { plDuelApply(); e.blur(); }); e.addEventListener('keydown', ev => ev.stopPropagation()); }
  const ov = document.createElement('div'); ov.id = 'plDuelEnd'; ov.style.cssText = 'position:absolute;left:50%;top:30%;transform:translate(-50%,-50%);display:none;text-align:center;background:rgba(10,12,20,.88);border:1px solid #3a4468;border-radius:8px;padding:14px 28px;font-size:30px;font-weight:700;pointer-events:auto';
  ov.innerHTML = '<div id="plDuelMsg"></div><button id="plDuelAgain" style="font-size:16px;margin-top:8px;padding:4px 18px">다시</button>';
  ov.addEventListener('mousedown', e => e.stopPropagation()); ov.addEventListener('contextmenu', e => e.stopPropagation());
  ov.querySelector('button').addEventListener('click', e => { e.stopPropagation(); plReset(); e.currentTarget.blur(); }); cv.appendChild(ov);
}
/* 12-20 사용자 "옵션을 더 직관적으로 / AI 상대 버튼을 누르면 AI와 내 제드 상태를 각각 / 허수아비 모드는 내 상태만": 이미 만들어진 칸(번호·동작 그대로)을 묶음으로 옮겨 배치만 바꾼다.
 *  PL.uiAi = AI 상대 화면(설정 중 또는 대결 중). 설정 중엔 허수아비 판 그대로, 「대결 시작」을 눌러야 plDuel 이 켜진다. */
function plOptLayout(opt, hd, fb, ch) {
  if (PL.optUi) return; const $$ = id => document.getElementById(id), lab = id => $$(id).closest('label'), mk = (t, c, x) => { const e = document.createElement(t); if (c) e.className = c; if (x) e.textContent = x; return e; };
  const st = mk('style'); st.textContent = '#plOpt{width:290px;max-width:calc(100% - 20px);max-height:calc(100% - 16px);box-sizing:border-box;overflow:auto;gap:8px!important;padding:8px!important;background:rgba(16,19,27,.94)!important;color:#d7dbe6}#plOpt.ai{width:560px}#plOpt.plFold{width:auto}' +
    '#plOpt button{font:inherit;padding:4px 8px;border:1px solid #2c3350;background:#1a2033;color:#d7dbe6;border-radius:4px;cursor:pointer}#plOpt button:hover{background:#25304f}#plOpt button.on{background:#2f4b8a;border-color:#7fa0ee;color:#fff;font-weight:700}' +
    '#plOpt input[type=number],#plOpt input:not([type]),#plOpt select{font:inherit;background:#0c0f16;color:#fff;border:1px solid #2c3350;border-radius:3px;padding:2px 4px;box-sizing:border-box}#plOpt input[type=number]{width:72px;text-align:right}#plOpt select{width:96px}' +
    '#plOpt label{cursor:pointer}#plOpt .pf{display:flex;justify-content:space-between;align-items:center;gap:8px;white-space:nowrap}#plOpt .oMode{display:grid;grid-template-columns:1fr 1fr;gap:6px}#plOpt .oMode button{padding:8px 4px;font-size:13px}' +
    '#plOpt .oCards{display:flex;flex-wrap:wrap;gap:8px}#plOpt .oCard{flex:1 1 250px;min-width:0;display:flex;flex-direction:column;gap:5px;border:1px solid #2c3350;border-top:3px solid #58a6ff;border-radius:5px;padding:7px 8px;background:#10131b;box-sizing:border-box}#plOpt .oCard.foe{border-top-color:#ff5d5d}#plOpt .oCard>b{font-size:13px;color:#fff}' +
    '#plOpt .oGo{background:#1f6a3a!important;border-color:#2f9a58!important;color:#fff!important;font-size:14px!important;font-weight:700;padding:8px!important}#plOpt .oGo.stop{background:#7a2a2a!important;border-color:#c44!important}' +
    '#plOpt details{border-top:1px solid #2c3350;padding-top:6px}#plOpt summary{cursor:pointer;font-weight:700;color:#fff}#plOpt .oIn{display:flex;flex-direction:column;gap:5px;padding-top:6px}#plOpt .oHide{display:none!important}';
  document.head.appendChild(st);
  const U = PL.optUi = { opt }; PL.uiAi = PL.duel.on;
  const mode = mk('div', 'oMode'), bD = U.bD = mk('button', '', '허수아비 연습'), bA = U.bA = mk('button', '', 'AI 상대'); mode.append(bD, bA);
  const cards = mk('div', 'oCards'), me = mk('div', 'oCard'), ai = U.ai = mk('div', 'oCard foe'); me.appendChild(mk('b', '', '내 제드')); ai.appendChild(mk('b', '', 'AI 제드')); me.append(plLookRow('P')); ai.append(plLookRow('A')); /* 12-23 사용자 "자기 스킨도 고를 수 있게": 맨 위로 */ cards.append(me, ai);
  const iw = $$('plItemUI'), iP = $$('plItP'), iA = $$('plItA'); if (iP) me.appendChild(iP); if (iA) ai.appendChild(iA);
  U.hpP = lab('plDuelHpP'); U.hpA = lab('plDuelHp'); U.armP = $$('plArmP') && lab('plArmP'); U.armA = $$('plArmA') && lab('plArmA');
  me.append(U.hpP); if (U.armP) me.append(U.armP); me.append(lab('plCdr'), lab('plAs'), lab('plRank'));
  U.aiEnd = lab('plDuelCdrA'); ai.append(U.aiEnd, lab('plDuelDiff'), lab('plDuelNoFz'), lab('plDuelKeep'));
  const go = U.go = mk('button', 'oGo');
  const sec = (id, t) => { const d = mk('details'), s = mk('summary', '', t), b = mk('div', 'oIn'); d.append(s, b); try { d.open = localStorage.getItem('plOptSec_' + id) === '1'; } catch (_) {} d.addEventListener('toggle', () => { try { localStorage.setItem('plOptSec_' + id, d.open ? '1' : '0'); } catch (_) {} }); s.addEventListener('click', () => setTimeout(() => s.blur(), 0)); return [d, b]; };
  const [d1, b1] = sec('prac', '연습 도구'), [d2, b2] = sec('view', '화면'); U.b1 = b1;
  b1.append($$('plCdReset'), lab('plNoCd'), lab('plKill'));
  const snd = opt.querySelector('.sndRow'), flt = $$('plFltDmg').closest('div'); flt.style.cssText = 'display:flex;flex-direction:column;gap:5px';
  b2.append($$('plPanK').closest('div'), lab('plRot'), flt, ch);
  const rec = PL.recBtn.parentNode, dr = $$('plDuel').closest('div'); /* 남은 줄: 기록 줄, 숨긴 plDuel */
  opt.append(hd, mode, cards); if (iw) { iw.style.cssText = ''; opt.append(iw); } opt.append(go, d1, d2); if (snd) opt.append(snd); opt.append(fb, rec, PL.recMsg, dr); dr.style.display = 'none';
  const setOn = v => { const c = $$('plDuel'); if (c.checked === v) { plOptSync(); return; } c.checked = v; c.dispatchEvent(new Event('change')); };
  const clk = (b, f) => b.addEventListener('click', e => { e.stopPropagation(); f(); b.blur(); });
  clk(bD, () => { PL.uiAi = false; setOn(false); }); clk(bA, () => { PL.uiAi = true; plOptSync(); }); clk(go, () => { PL.uiAi = true; setOn(!PL.duel.on); });
  plOptSync();
}
function plOptSync() { // 지금 모드에 맞는 칸만 보이기
  const U = PL.optUi; if (!U) return; const on = PL.duel.on; if (on) PL.uiAi = true; const ai = !!PL.uiAi;
  U.opt.classList.toggle('ai', ai); U.bD.classList.toggle('on', !ai); U.bA.classList.toggle('on', ai); U.ai.classList.toggle('oHide', !ai); U.go.classList.toggle('oHide', !ai);
  U.hpP.classList.toggle('oHide', !ai); if (U.armP) U.armP.classList.toggle('oHide', !ai); /* 허수아비는 공격하지 않으므로 내 체력·방어력은 AI 상대일 때만 */
  U.go.textContent = on ? '■ 대결 끝내기' : '▶ 대결 시작'; U.go.classList.toggle('stop', on);
  /* 체력·방어력 칸은 허수아비에도 쓰이므로(관통·처형·약자 멸시 시험) 허수아비 연습일 땐 「연습 도구」로 옮긴다 */
  U.hpA.firstChild.textContent = ai ? '체력' : '허수아비 체력'; if (U.armA) U.armA.firstChild.textContent = ai ? '방어력' : '허수아비 방어력';
  for (const e of [U.hpA, U.armA]) if (e) { if (ai) U.ai.insertBefore(e, U.aiEnd); else U.b1.appendChild(e); }
}
const PL_DUEL_GAP = 24 * PL_RK, PL_DUEL_CD = 5; // 대결 시작 거리(블록)·카운트다운(초)
function plDrawBars() { // 머리 위 체력 바(DOM 2개, 값이 바뀔 때만 글자·너비 갱신)
  const D = PL.duel, c = document.getElementById('plFloats'); if (!c) return; plDrawDummyBars();
  if (!PL.cdEl) { PL.cdEl = document.createElement('div'); PL.cdEl.style.cssText = 'position:absolute;left:50%;top:38%;transform:translate(-50%,-50%);font-size:96px;font-weight:700;color:#fff;text-shadow:0 0 12px #000,0 0 4px #000;pointer-events:none;display:none'; c.appendChild(PL.cdEl); }
  { const left = D.on && !PL.rep ? (D.startAt || 0) - PL.t : -1, k = left > 0 ? String(Math.ceil(left)) : left > -0.8 ? '시작!' : ''; if (k !== PL.cdK) { PL.cdK = k; PL.cdEl.textContent = k; PL.cdEl.style.display = k ? '' : 'none'; } }
  if (!PL.bars) { PL.bars = {}; for (const id of ['P', 'A']) { const el = document.createElement('div'); el.className = 'plBar'; el.innerHTML = '<div class="plBarT"></div><div class="plBarB"><s></s><i style="background:' + (id === 'P' ? '#46c46a' : '#e0453d') + '"></i></div>'; c.appendChild(el); PL.bars[id] = { el, t: el.firstChild, f: el.querySelector('i'), s: el.querySelector('s'), k: '', on: true }; } }
  const VP = PL.VP, r = canvas.getBoundingClientRect();
  for (const zd of [PL.zp, PL.za]) {
    if (!zd) continue; const b = PL.bars[zd.id], m = zd.me, show = D.on && !m.hidden;
    if (!show || !VP) { if (b.on) { b.el.style.display = 'none'; b.on = false; } continue; }
    const y = plBarY(), w = VP[3] * m.x + VP[7] * y + VP[11] * m.z + VP[15]; if (w <= 0) { if (b.on) { b.el.style.display = 'none'; b.on = false; } continue; }
    const nx = (VP[0] * m.x + VP[4] * y + VP[8] * m.z + VP[12]) / w, ny = (VP[1] * m.x + VP[5] * y + VP[9] * m.z + VP[13]) / w;
    if (Math.abs(nx) > 1.05 || Math.abs(ny) > 1.05) { if (b.on) { b.el.style.display = 'none'; b.on = false; } continue; } /* 12-19 사용자 "화면 옮기면 체력 바는 지워줘야": 화면 밖이면 숨김 */
    if (!b.on) { b.el.style.display = ''; b.on = true; } b.el.style.left = ((nx + 1) / 2 * r.width) + 'px'; b.el.style.top = ((1 - ny) / 2 * r.height) + 'px';
    const k = Math.ceil(m.hp) + '/' + m.maxHp; if (k !== b.k) { b.k = k; b.t.textContent = (zd.id === 'P' ? '나 ' : 'AI ') + Math.ceil(m.hp) + ' / ' + m.maxHp; b.f.style.width = (m.maxHp > 0 ? m.hp / m.maxHp * 100 : 0) + '%'; if (b.s) b.s.style.width = b.f.style.width; }
  }
}
function plBarY() { /* 12-19 사용자 "체력 바 위치 조정": 제드 모델 머리(실제 높이 Z.h×배율) 바로 위 */ const zs = parseFloat(($('zedScale') || {}).value) || 1; return (Z.ready && Z.h ? Z.h * zs : 4.4) * 1.64; } /* 화면 대조: 1.64 배가 머리 바로 위 */
function plDrawDummyBars() { /* 12-19 사용자 "허수아비들 체력 보이게": 허수아비 머리 위 노란 체력 바(4초 안 맞으면 가득) */
  const c = document.getElementById('plFloats'), VP = PL.VP; if (!c || !VP) return; const r = canvas.getBoundingClientRect(); PL.dbars = PL.dbars || [];
  for (let i = PL.dummies.length; i < PL.dbars.length; i++) { const b = PL.dbars[i]; if (b && b.on) { b.el.style.display = 'none'; b.on = false; } } /* 12-19 사용자 "허수아비 없으면 바도 안 보여야": 없어진 허수아비(대결 시작 등) 바 숨김 */
  PL.dummies.forEach((d, i) => {
    let b = PL.dbars[i]; if (!b) { const el = document.createElement('div'); el.className = 'plBar'; el.innerHTML = '<div class="plBarT"></div><div class="plBarB"><s></s><i style="background:#e0b040"></i></div>'; c.appendChild(el); b = PL.dbars[i] = { el, t: el.querySelector('.plBarT'), f: el.querySelector('i'), s: el.querySelector('s'), on: true, k: '' }; }
    const y = plBarY(), w = VP[3] * d.x + VP[7] * y + VP[11] * d.z + VP[15]; /* 12-19 사용자: 머리 바로 위 */
    if (d.dead || d.zed || PL.cur !== PL.zp || w <= 0 || (PL.duel && PL.duel.on)) { /* 12-19: AI 대결 중엔 허수아비 바 숨김 */ if (b.on) { b.el.style.display = 'none'; b.on = false; } return; }
    const nx = (VP[0] * d.x + VP[4] * y + VP[8] * d.z + VP[12]) / w, ny = (VP[1] * d.x + VP[5] * y + VP[9] * d.z + VP[13]) / w;
    if (Math.abs(nx) > 1.05 || Math.abs(ny) > 1.05) { if (b.on) { b.el.style.display = 'none'; b.on = false; } return; } /* 화면 밖이면 숨김 */
    if (!b.on) { b.el.style.display = ''; b.on = true; } b.el.style.left = ((nx + 1) / 2 * r.width) + 'px'; b.el.style.top = ((1 - ny) / 2 * r.height) + 'px';
    const mx = d.maxHp || (PL.duel && PL.duel.hp) || 3000, hp = d.hp === undefined || PL.t - (d.hitT === undefined ? -99 : d.hitT) > 10 ? mx : d.hp, k = Math.ceil(hp) + '/' + mx;
    if (k !== b.k) { b.k = k; b.t.textContent = String(Math.ceil(hp)); b.f.style.width = (hp / mx * 100) + '%'; b.s.style.width = b.f.style.width; }
  });
}
function plPerf() { const a = PL.perf.cpu.slice(0, Math.min(PL.perf.n, 600)).sort((x, y) => x - y), n = a.length; if (!n) return null; return { n, avg: a.reduce((s, v) => s + v, 0) / n, p95: a[Math.floor(n * 0.95)], max: a[n - 1] }; }
// 12-18: 자기 대전 학습 최고 개체 가중치를 AI 대결에 적용(data/zed_ai_weights.json). ?aiw=0 이면 끔. 학습용 iframe(selfplay)에서는 읽지 않음(그쪽은 개체마다 na 를 직접 줌).
(function () { if (/[?&]aiw=0/.test(location.search) || window.parent !== window) return; fetch('data/zed_ai_weights.json?_=' + Date.now()).then(r => r.ok ? r.json() : null).then(j => { if (j && window.ZedAI) { ZedAI.loadWeights(j); window.__AIW_BY = j.byRune || null; window.__AIW = j.gen; console.log('[ai-weights] 학습 가중치 적용: 세대 ' + j.gen); } }).catch(() => { }); })();
