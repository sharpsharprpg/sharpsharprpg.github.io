// 12-18 3D 룸 소리(게임 sounds.json·ZedSounds 호출 자리와 같은 시점). play.js·zed3d.js 는 고치지 않고, 로드 뒤 전역 함수를 감싼다.
// 게임 규칙: 소리 이름마다 파일 중 무작위 하나(피치 1.0 고정), 음량은 호출마다(1 초과는 마인크래프트가 1로 자름), 대사는 같은 대사 연속 금지.
(function () {
  'use strict';
  const FILES = {
    attack: 6, crit: 3, passive: 4, combo: 1, e: 5, q_cast: 4, q_fly: 4, q_hit: 4, w: 6, r_cast: 3, r_dash: 3, r_hit: 3,
    r_mark_appear: 'r_mark_appear', r_heartbeat: 'r_heartbeat', r_pop_burst: 'r_pop_burst',
    item_eclipse_ready: 1, item_eclipse_proc: 2, item_eclipse_end: 1, item_cleaver_max: 3, item_collector: 1, item_voltaic_ready: 3, item_voltaic_proc: 3 // 12-19 아이템 소리(items.js 가 SND.play 로 부름)
  };
  const VOICE = { voice_laugh: ['laugh_1'], voice_taunt: ['taunt_1', 'taunt_2'] };
  const pick = n => { if (VOICE[n]) return VOICE[n]; const f = FILES[n]; if (typeof f === 'string') return [f]; const a = []; for (let i = 1; i <= f; i++) a.push(n + '_' + i); return a; };
  const KEY_ON = 'zedRoomSound', KEY_VOL = 'zedRoomVol';
  const S = { on: true, vol: 60, ctx: null, master: null, buf: {}, act: new Set(), lastVoice: '' };
  try { const o = localStorage.getItem(KEY_ON); if (o !== null) S.on = o === '1'; const v = localStorage.getItem(KEY_VOL); if (v !== null) S.vol = Math.max(0, Math.min(100, +v || 0)); } catch (e) { }
  window.SND = S; window.SND_LOG = [];
  const AC = window.AudioContext || window.webkitAudioContext;
  function ctx() {
    if (S.ctx || !AC) return S.ctx;
    S.ctx = new AC(); S.master = S.ctx.createGain(); S.master.connect(S.ctx.destination); applyMaster();
    return S.ctx;
  }
  function applyMaster() { if (S.master) S.master.gain.value = S.on ? S.vol / 100 : 0; }
  function resume() { const c = ctx(); if (c && c.state === 'suspended' && !S.paused) c.resume().catch(() => { }); }
  for (const ev of ['pointerdown', 'keydown', 'touchstart']) window.addEventListener(ev, resume, { capture: true, passive: true });
  function load(f) {
    if (S.buf[f]) return S.buf[f];
    const c = ctx(); if (!c) return Promise.resolve(null);
    return S.buf[f] = fetch('data/sound/' + f + '.ogg').then(r => r.arrayBuffer()).then(b => new Promise((ok, no) => c.decodeAudioData(b, ok, no))).catch(e => { (typeof ERRS !== 'undefined' ? ERRS : []).push('sound ' + f + ' ' + e); return null; });
  }
  function stopAll() { for (const s of S.act) { try { s.stop(); } catch (e) { } } S.act.clear(); }
  // 12-18 사용자 "궁 터질 때 비명? 같은 소리 어케 못 없애나": 터짐 소리(r_pop_burst, 원작 영상 195.23~195.68초 잘라낸 것) 끔
  const MUTE = new Set([]); // 12-18 r_pop_burst 를 목소리 없는 구간(영상 216.23초)으로 바꿔 다시 켬
  function play(name, vol) {
    if (MUTE.has(name)) return;
    const files = pick(name), f = files[Math.floor(Math.random() * files.length)];
    const inPl = typeof PL !== 'undefined' && PL.on, t = inPl ? PL.t : (typeof SC !== 'undefined' ? SC.t : 0);
    const L = window.SND_LOG; L.push({ n: name, f, v: vol, t: Math.round(t * 1000) / 1000, mode: inPl ? 'play' : 'scene', on: S.on }); if (L.length > 600) L.shift();
    if (!S.on || !ctx()) return;
    load(f).then(b => {
      if (!b || !S.on) return;
      const src = S.ctx.createBufferSource(), g = S.ctx.createGain(); src.buffer = b; g.gain.value = Math.min(1, vol);
      src.connect(g); g.connect(S.master); S.act.add(src); src.onended = () => S.act.delete(src); src.start();
    });
  }
  // 대사: 같은 대사 연속 금지(ZedSounds.voice)
  function voice(name, vol) { if (name === S.lastVoice) return; S.lastVoice = name; play(name, vol); }
  S.play = play;
  // 소리 목록 탭 전용: 파일 하나를 버튼 누를 때만 재생. 켜기/끄기 설정과 무관하게 소리 나고(끔 상태면 마스터를 거치지 않음), SND_LOG 에 기록하지 않는다.
  S.playFile = function (f, vol) {
    const c = ctx(); if (!c) return; if (c.state === 'suspended') c.resume().catch(() => { });
    load(f).then(b => {
      if (!b) return;
      const src = c.createBufferSource(), g = c.createGain(); src.buffer = b; g.gain.value = Math.min(1, vol === undefined ? 1 : vol);
      src.connect(g); if (S.on) g.connect(S.master); else { const m = c.createGain(); m.gain.value = S.vol / 100; g.connect(m); m.connect(c.destination); }
      S.act.add(src); src.onended = () => S.act.delete(src); src.start();
    });
  };
  function preload() { if (!ctx()) return; const all = []; for (const n in FILES) all.push(...pick(n)); for (const n in VOICE) all.push(...VOICE[n]); for (const f of all) load(f); }

  // 전역 함수 감싸기(없으면 건너뜀)
  function wrap(name, fn) { const o = window[name]; if (typeof o !== 'function') return; window[name] = function () { const r = o.apply(this, arguments); try { fn(r, arguments); } catch (e) { (typeof ERRS !== 'undefined' ? ERRS : []).push('sound.js ' + name + ' ' + e); } return r; }; }
  const at = (sec, fn) => { if (typeof plAt === 'function') plAt(sec, fn); };

  // ---- 플레이 탭: 게임 Acts 와 같은 시점
  // 모든 기술 시작 때 ZedBoss.startRunner 가 combo 소리(평타 aa* 제외)
  wrap('plQ', () => { play('combo', 1); play('q_cast', 1); for (let i = 0; i < plLiveSh().length; i++) play('q_cast', 0.7); }); // QAct local 0
  wrap('plFire', (r, a) => play('q_fly', a[3] ? 1 : 0.7)); // 판정 틱 fire(): 본체 1.0, 그림자 0.7
  wrap('plSpawnShadow', (s, a) => { if (a[3] === 'W') play('w', 1); }); // WAct 판정 틱 그림자 생성
  wrap('plW', () => play('combo', 1));
  wrap('plSwap', () => play('combo', 1)); // 교환 자체는 게임도 바닐라 순간이동음뿐(룸엔 없음)
  wrap('plE', () => { // EAct 판정 틱: 본체 1.2 + 그림자마다 0.8
    play('combo', 1);
    at(PL.t + TK(tmJudge('slash', 4)), () => { play('e', 1.2); for (let i = 0; i < plLiveSh().length; i++) play('e', 0.8); });
  });
  wrap('plFx', (r, a) => { // 평타 BA_cas = ComboAct 판정 틱 attack, 표창 적중 q_tar = RazorShuriken q_hit
    const n = a[0], m = a[1];
    if (m === 'on' && /^ba_cas_/.test(n)) play('attack', 1);
    else if (m === 'hit' && (n === 'q_tar' || n === 'q_tar_double')) play('q_hit', 1);
  });
  wrap('plR', () => {
    const m = PL.me.act; if (!m || m.type !== 'R' || m.t0 !== PL.t) return; // 시작 안 됐으면(쿨·사거리) 건너뜀
    const now = PL.t, RJ = tmJudge('mark_vanish', 19), t0 = now + TK(RJ);
    play('combo', 1); play('r_cast', 1.2); play('voice_laugh', 1.3); // RAct local 0: r_cast + 웃음(대사 연속 검사 없이 직접)
    at(now + TK(5), () => play('r_dash', 1.1)); // local 5
    at(t0, () => { play('r_hit', 1.2); play('r_mark_appear', 1); }); // local RJ: r_hit, 표식 시작 r_mark_appear
    for (const k of [4, 19, 31, 42, 51]) at(t0 + TK(k), () => play('r_heartbeat', 1.1)); // 터지기 56·41·29·18·9틱 전(markTicks 60 시작)
    at(t0 + TK(60), () => { play('r_pop_burst', 1.3); const k = document.getElementById('plKill'); if (k && k.checked) voice('voice_laugh', 1); }); // 처치 시 ZedEvents.onKill 웃음
  });
  wrap('plReset', () => { stopAll(); S.lastVoice = ''; });
  wrap('playLeave', () => { stopAll(); S.paused = false; if (S.ctx) S.ctx.resume().catch(() => { }); });
  wrap('playTogglePause', () => { S.paused = !!(typeof PL !== 'undefined' && PL.paused); if (S.ctx) (S.paused ? S.ctx.suspend() : S.ctx.resume()).catch(() => { }); });

  // ---- 기술 묶음 탭(장면 재생기): 이펙트 이름 → 소리, 시각은 장면 시간(SC.t). 이동·되감기 때는 소리 없음
  const SCQ = []; let quiet = false; const last = {};
  function scGrp(n, v1, v2) { const t = SC.t, k = last[n]; last[n] = t; return k !== undefined && Math.abs(t - k) < 0.02 ? v2 : v1; } // 같은 시각 두 번째부터(그림자) 낮은 음량
  wrap('scEvent', (r, a) => {
    const ev = a[0]; if (quiet || !ev || !ev.fx) return; const n = ev.fx;
    if (n === 'q_mis') play('q_fly', scGrp(n, 1, 0.7));
    else if (n === 'q_tar' || n === 'q_tar_double') play('q_hit', 1);
    else if (n === 'w_mis') play('w', 1);
    else if (n === 'e_cas') play('e', scGrp(n, 1.2, 0.8));
    else if (n === 'r_cas') { play('r_cast', 1.2); play('voice_laugh', 1.3); }
    else if (n === 'r_dash') play('r_dash', 1.1);
    else if (/^ba_cas_/.test(n)) { if (typeof ST !== 'undefined' && ST.item && ST.item.key === 't:aac') play('crit', 1); play('attack', 1); } // 치명 평타: hitAA 가 crit 먼저
    else if (n === 'passive_proc_tar') play('passive', 1);
    else if (n === 'r_tar_impact') { play('r_hit', 1.2); play('r_mark_appear', 1); for (const k of [4, 19, 31, 42, 51]) SCQ.push({ t: SC.t + k / 20, n: 'r_heartbeat', v: 1.1 }); SCQ.push({ t: SC.t + 3, n: 'r_pop_burst', v: 1.3 }); }
  });
  wrap('scAdvance', () => { if (quiet) return; for (let i = 0; i < SCQ.length;) { if (SCQ[i].t <= SC.t + 1e-6) { const q = SCQ.splice(i, 1)[0]; play(q.n, q.v); } else i++; } });
  wrap('scReset', () => { SCQ.length = 0; for (const k in last) delete last[k]; stopAll(); });
  { const o = window.scSeek; if (typeof o === 'function') window.scSeek = function () { quiet = true; try { return o.apply(this, arguments); } finally { quiet = false; SCQ.length = 0; } }; }

  // ---- 켜기/끄기 UI: 상단 공통 줄 + 플레이 옵션 영역(#plOpt)
  const rows = [];
  function sync() { for (const r of rows) { r.ck.checked = S.on; r.rg.value = S.vol; r.num.textContent = S.vol; r.rg.disabled = !S.on; } }
  function setOn(v) { S.on = v; try { localStorage.setItem(KEY_ON, v ? '1' : '0'); } catch (e) { } applyMaster(); if (!v) stopAll(); else { ctx(); resume(); preload(); } sync(); }
  function setVol(v) { S.vol = Math.max(0, Math.min(100, v | 0)); try { localStorage.setItem(KEY_VOL, String(S.vol)); } catch (e) { } applyMaster(); sync(); }
  function mkRow(tag) {
    const w = document.createElement(tag); w.className = 'sndRow'; w.title = '제드 소리 켜기/끄기 · 음량(0~100). 끄면 재생 중인 소리도 바로 멈춥니다';
    w.innerHTML = '<label><input type="checkbox" class="sndOn"> 소리</label> <input type="range" class="sndVol" min="0" max="100" step="1" style="width:90px;vertical-align:middle"> <span class="sndNum" style="min-width:24px;display:inline-block"></span>';
    const ck = w.querySelector('.sndOn'), rg = w.querySelector('.sndVol'), num = w.querySelector('.sndNum');
    ck.addEventListener('change', () => { setOn(ck.checked); ck.blur(); });
    rg.addEventListener('input', () => setVol(+rg.value)); rg.addEventListener('change', () => rg.blur());
    for (const e of [ck, rg]) e.addEventListener('keydown', ev => ev.stopPropagation());
    rows.push({ ck, rg, num }); return w;
  }
  function inject() {
    const bar = document.getElementById('bar'); if (bar && !bar.querySelector('.sndRow')) bar.appendChild(mkRow('span'));
    const opt = typeof PL !== 'undefined' && PL.opt; if (opt && !opt.querySelector('.sndRow')) { const r = mkRow('label'); r.style.display = 'flex'; r.style.gap = '4px'; r.style.alignItems = 'center'; opt.insertBefore(r, opt.firstChild); }
    sync();
  }
  wrap('plBuildUI', inject);
  inject(); preload();
})();
