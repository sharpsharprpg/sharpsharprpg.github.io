'use strict';
// Galaxy Slayer 연습장(아티팩트판) — fxroom3d 의 플레이 탭만 쓴다. 원본 js(zed3d·zedai·play·sound·app)는 바꾸지 않고 복사해 두고,
// 이 파일이 마지막에 실려 기록 저장(서버 /api/record → 아티팩트 db)과 시작 탭만 바꾼다.
// 기록 저장소: 기록 하나 = records/<플레이어 id>/runs/<기록 id> = {v:1, enc:'gzip-b64', parts, z:<첫 조각>, 요약…}, 조각이 더 있으면 그 아래 p/<k> = {k, z}.
//  records/<플레이어 id> = {at, last} (제작자가 플레이어 목록을 훑을 수 있게). 플레이어 id 는 user.id()(불투명 id, 이름·메일 아님).
//  z 를 이어 붙여 base64 → gzip 풀면 기록 JSON(형식 v1, RECORD_FORMAT.md) 그대로. web:{id} 필드만 덧붙음(중복 제거용).
// 규칙(declare_capabilities): records 는 owner·Editor 만 읽고 owner 만 고친다, records/{self} 는 자기 것만 Contributor(interact) 이상이 쓴다. 로그인 안 한 방문자·조직 밖 보기 전용 방문자는 못 쓴다 → 「기록 복사」(ZEDREC1: 코드).

{ const b = buildPlayList; buildPlayList = function (L) { b(L); for (const r of L.querySelectorAll('.row')) if (/위쪽 체크/.test(r.textContent)) r.remove(); else if (/시점 회전 체크/.test(r.textContent)) r.innerHTML = r.innerHTML.replace(/\s*\(시점 회전 체크[^)]*\)/, ''); }; } // 숨긴 이펙트 룸 조작 설명 줄 빼기
{ const b = plBuildUI; plBuildUI = function () { const r = b.apply(this, arguments); PL.rotate = false; const c = document.getElementById('plRot'); if (c) { c.checked = false; c.closest('label').style.display = 'none'; } return r; }; } // 12-20 사용자: 연습장에선 끌어서 시점 돌리기 끔
// 불러오기 속도: 원본 playEnter 는 이펙트·동작 파일 200여 개를 하나씩 차례로 받는다(로컬은 0.7초지만 인터넷에선 왕복 지연 × 200).
// 동작(zLoadAnim: 받는 중인 것을 공유하므로 동시에 불러도 안전)은 한꺼번에, 이펙트(loadDef: 받는 중 공유가 없음)는 원본처럼 차례로 — 둘을 동시에 진행.
// app.js getJSON 은 cache:'no-store' 라 브라우저 캐시를 안 쓴다 → 미리 받은 JSON(SH_PRE)이 있으면 그것을 한 번 쓴다(없거나 실패면 원래대로 받음)
const SH_PRE = {};
{ const gj = getJSON; getJSON = function (url) { const p = SH_PRE[url]; if (!p) return gj(url); delete SH_PRE[url]; return p.then(j => j === undefined ? gj(url) : j); }; }
{ const pe = playEnter; playEnter = function () {
  if (!PL.ready && !PL.loading) PL.loading = (async () => {
    // 이펙트는 원본처럼 차례로 읽되, 그 전에 이펙트·메시·그림 파일(preload.json)을 한꺼번에 받아 브라우저 캐시에 넣어 둔다 → 차례 읽기는 캐시에서(인터넷 왕복 72번 → 1번 묶음)
    const fx = (async () => { try { const L = await (await fetch('preload.json')).json(); await Promise.all(L.map(u => /\.json$/.test(u) ? (SH_PRE[u] = fetch(u).then(r => r.ok ? r.json() : undefined).catch(() => undefined)) : fetch(u).then(r => r.arrayBuffer()).catch(() => { }))); } catch (e) { } for (const f of PL_FX) await loadDef(f); })();
    await Promise.all([fx, Promise.all(PL_ANIM.map(a => zLoadAnim(a))), Promise.all(PL_SEAM_CLIPS.filter(a => Z.index[a]).map(a => zLoadAnim(a)))]);
    plReset(); PL.ready = true; window.__readyMs = Math.round(performance.now()); // 준비까지 걸린 시간(측정용)
  })();
  return pe.apply(this, arguments);
}; }
ST.tab = 'play'; // app.js 시작 함수가 첫 await 뒤 ST.tab 을 보고 playEnter() — 이 줄은 그보다 먼저 실행됨

// 학습 가중치: 원본 play.js 는 iframe 안(window.parent !== window)이면 안 읽는다(학습용). 아티팩트는 늘 iframe 이라 여기서 읽는다.
fetch('data/zed_ai_weights.json').then(r => r.ok ? r.json() : null).then(j => { if (j && window.ZedAI) { ZedAI.loadWeights(j); window.__AIW = j.gen; } }).catch(() => { });

const SH = { db: null, user: null, uid: null, ready: false, owner: false, editor: false, canWrite: null, denied: false, coll: null, collN: null, mem: [] };
const SH_CH = 200000; // 문서 하나에 넣는 base64 글자 수(문서 상한 256 KiB)

// 깃헙 판(claude.ai 밖): backend.js 가 window.ZED_SINK = {url, key} 를 주면 Supabase 표 zed_runs 로 보낸다(익명 추가만 허용, 읽기는 제작자 키로만).
//  행 = {id: 기록 id, player: 이 브라우저의 무작위 id(이름·메일 아님), created, name, duration, acts, ai, auto, bytes, z: gzip-b64 기록 JSON}. 같은 id 다시 보내면 409 = 이미 보냄.
const SINK = (window.ZED_SINK && ((ZED_SINK.url && ZED_SINK.key) || ZED_SINK.gas)) ? ZED_SINK : null; // gas = 구글 Apps Script 웹 앱 주소(…/exec)
const shDbOn = () => !!(SH.db && SH.uid);
const shCanSend = () => shDbOn() ? !SH.denied : !!SINK;
function shPlayer() { try { let p = localStorage.getItem('zedPlayerId'); if (!p) { p = 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10); localStorage.setItem('zedPlayerId', p); } return p; } catch (e) { return SH.pmem || (SH.pmem = 'p' + Math.random().toString(36).slice(2, 12)); } }

function shStateText() {
  if (!shDbOn() && window.ZED_SINK_PENDING && !SINK) return ''; /* 수집 잠깐 끔(12-20 사용자) */
  if (!SH.ready) return '기록 저장소 확인 중…';
  if (!shDbOn() && SINK) return '자동 전송 켜짐: 기록을 정지하면 자동으로 제작자에게 보내집니다. 못 보낸 기록은 다음 방문 때 다시 보냅니다.';
  if (!SH.db || !SH.uid) return '공유 저장 안 됨: claude.ai 에 로그인한 상태로 열어야 기록이 제작자에게 모입니다. 지금은 이 브라우저에만 남으니, 기록 목록의 「기록 복사」로 코드를 보내 주세요.';
  if (SH.denied || SH.canWrite === false) return '공유 저장 권한 없음(보기 전용 초대). 기록은 이 브라우저에만 남습니다. 기록 목록의 「기록 복사」로 코드를 보내 주세요.';
  return SH.owner ? '공유 저장 켜짐(제작자 보기): 기록 목록에서 모인 기록을 받을 수 있습니다.' : '공유 저장 켜짐: 기록을 정지하면 자동으로 제작자에게 보내집니다.';
}
function shSync() { const e = document.getElementById('shState'); if (e) e.textContent = shStateText(); }

(async () => {
  try {
    if (window.claude && claude.use) {
      const [db, user] = await Promise.all([claude.use('db'), claude.use('user')]);
      SH.db = db; SH.user = user;
      if (user) {
        try { SH.owner = !!(await user.isOwner()); } catch (e) { }
        try { SH.editor = !!(await user.canEdit()); } catch (e) { }
        try { SH.canWrite = await user.can('data.write'); } catch (e) { }
        try { SH.uid = await user.id(); } catch (e) { }
      }
    }
  } catch (e) { }
  SH.ready = true; shSync(); plRecRefresh();
  if (shCanSend()) shRetryPending();
})();
addEventListener('online', () => { if (SH.ready && shCanSend()) shRetryPending(); }); // 끊겼다 다시 연결되면 못 보낸 것 보내기
shSync();

// ---- 압축(gzip+base64)
function shB64(u8) { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); }
function shUnB64(s) { const b = atob(s), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; }
async function shGz(str) { if (typeof CompressionStream !== 'function') throw Object.assign(new Error('no gzip'), { code: 'no_gzip' }); const buf = await new Response(new Blob([str]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer(); return shB64(new Uint8Array(buf)); }
async function shUngz(b64, max = 32e6) { // 풀린 크기 상한(망가진·악의적 문서가 탭을 멈추지 않게)
  const rd = new Blob([shUnB64(b64)]).stream().pipeThrough(new DecompressionStream('gzip')).getReader(), parts = []; let n = 0;
  for (;;) { const { done, value } = await rd.read(); if (done) break; n += value.length; if (n > max) { rd.cancel(); throw new Error('너무 큼'); } parts.push(value); }
  return new TextDecoder().decode(await new Blob(parts).arrayBuffer());
}
const shId = () => 'r' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
function shClean(rec) { const o = Object.assign({}, rec); delete o.file; delete o.up; delete o.sid; if (rec.sid) o.web = { id: rec.sid }; return o; }
async function shCode(rec) { return 'ZEDREC1:' + await shGz(JSON.stringify(shClean(rec))); }
async function shDecodeCode(t) { t = t.trim(); if (!t.startsWith('ZEDREC1:')) throw new Error('ZEDREC1: 로 시작하지 않음'); return JSON.parse(await shUngz(t.slice(8).replace(/\s+/g, ''))); }

// 로컬 기록에 표시 남기기(created 로 찾음)
function shMark(rec, f) { const all = plRecLoad(), x = all.find(q => q.created === rec.created); if (x) { f(x); plRecSaveAll(all); } f(rec); }
// 기록 id 정하기: 저장본에 이미 있으면 그것을 쓴다(낡은 사본·두 탭에서 새 id 로 덮어써 중복 올리는 것 막기)
function shEnsureSid(rec) { if (rec.sid) return rec.sid; const x = plRecLoad().find(q => q.created === rec.created); const id = (x && x.sid) || shId(); shMark(rec, y => { if (!y.sid) y.sid = id; }); rec.sid = id; return id; }
// 브라우저 저장소(localStorage)에 못 쓴 기록도 이 방문 동안은 목록·복사·재시도에 남김
function shAll() { const loc = plRecLoad(), have = new Set(loc.map(r => r.created)); return loc.concat(SH.mem.filter(r => !have.has(r.created))); }

async function shPut(rec) { // 공유 저장소에 기록 하나 쓰기. 성공 true
  if (!shDbOn() && SINK) return shPutSink(rec);
  if (!SH.db || !SH.uid) throw Object.assign(new Error('no db'), { code: 'no_db' });
  shEnsureSid(rec);
  const clean = shClean(rec), json = JSON.stringify(clean), z = await shGz(json), parts = [];
  for (let i = 0; i < z.length; i += SH_CH) parts.push(z.slice(i, i + SH_CH));
  const me = SH.db.collection('records').doc(SH.uid), ref = me.collection('runs').doc(rec.sid);
  for (let k = 1; k < parts.length; k++) await ref.collection('p').doc(String(k)).set({ k, z: parts[k] });
  const ev = rec.events || [];
  await ref.set({ v: 1, enc: 'gzip-b64', parts: parts.length, z: parts[0], name: String(rec.name || ''), created: String(rec.created || ''), duration: +rec.duration || 0,
    acts: ev.filter(e => e.a).length, ai: !!rec.ai, auto: !!rec.auto, bytes: json.length, at: Date.now() });
  await me.set({ at: Date.now(), last: rec.sid });
  shMark(rec, x => x.up = true);
  return true;
}
async function shPutSink(rec) {
  shEnsureSid(rec);
  const json = JSON.stringify(shClean(rec)), z = await shGz(json), ev = rec.events || [];
  if (z.length > 6e5) throw Object.assign(new Error('too big'), { code: 'too_big' });
  if (rec.bad) throw Object.assign(new Error('rejected'), { code: 'rejected' }); // 서버가 영구 거절한 기록은 다시 안 보냄(「기록 복사」로)
  if (SINK.gas) { // 구글 Apps Script: text/plain 본문(사전 요청 없음) → 응답 {ok, dup, err}
    const ac = new AbortController(), to = setTimeout(() => ac.abort(), 60000); let j;
    try { const r = await fetch(SINK.gas, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, signal: ac.signal, body: JSON.stringify({ id: rec.sid, player: shPlayer(), created: String(rec.created || '').slice(0, 64), name: String(rec.name || '').slice(0, 200), duration: +rec.duration || 0, acts: ev.filter(e => e.a).length, ai: !!rec.ai, auto: !!rec.auto, bytes: json.length, z }) }); j = await r.json(); }
    catch (e) { throw Object.assign(new Error('network'), { code: 'network' }); }
    finally { clearTimeout(to); }
    if (j && j.ok) { shMark(rec, x => x.up = true); return true; }
    if (j && j.err === 'bad') { shMark(rec, x => x.bad = 400); throw Object.assign(new Error('rejected'), { code: 'rejected' }); }
    throw Object.assign(new Error('server'), { code: 'gas_' + ((j && j.err) || 'unknown') }); // busy·server = 나중에 다시
  }
  const h = { 'Content-Type': 'application/json', apikey: SINK.key, Prefer: 'return=minimal' };
  if (/^eyJ/.test(SINK.key)) h.Authorization = 'Bearer ' + SINK.key; // 옛 anon 키(JWT)만; 새 publishable 키는 apikey 만
  let r;
  const ac = new AbortController(), to = setTimeout(() => ac.abort(), 60000); // 멈춘 연결이 뒤 기록을 막지 않게
  try { r = await fetch(SINK.url.replace(/\/+$/, '') + '/rest/v1/zed_runs', { method: 'POST', headers: h, signal: ac.signal, body: JSON.stringify({ id: rec.sid, player: shPlayer(), created: String(rec.created || '').slice(0, 64), name: String(rec.name || '').slice(0, 200), duration: +rec.duration || 0, acts: ev.filter(e => e.a).length, ai: !!rec.ai, auto: !!rec.auto, bytes: json.length, z }) }); }
  catch (e) { throw Object.assign(new Error('network'), { code: 'network' }); }
  finally { clearTimeout(to); }
  if (r.status >= 400 && r.status < 500 && ![401, 403, 404, 408, 409, 429].includes(r.status)) { shMark(rec, x => x.bad = r.status); throw Object.assign(new Error('rejected'), { code: 'rejected' }); }
  if (!r.ok && r.status !== 409) throw Object.assign(new Error('http ' + r.status), { code: 'http_' + r.status }); // 409 = 같은 id 가 이미 있음 = 이미 보냄
  shMark(rec, x => x.up = true);
  return true;
}
function shErrMsg(e) {
  const c = e && e.code;
  if (c === 'network') return '인터넷 연결 문제로 못 보냄 — 이 브라우저에 보관했다가 다음 방문 때 자동으로 다시 보냅니다';
  if (c === 'no_gzip') return '이 브라우저는 기록 압축을 지원하지 않아 자동 전송 안 됨 — 최신 크롬·엣지·파이어폭스·사파리로 열어 주세요';
  if (c === 'rejected') return '서버가 이 기록을 받지 않음 — 「기록 복사」로 보내 주세요';
  if (c === 'too_big') return '기록이 너무 커서 자동 전송 안 됨 — 「기록 복사」로 보내 주세요';
  if (!shDbOn() && window.ZED_SINK_PENDING && !SINK) return '이 브라우저에 저장됨';
  if (c === 'not_granted' || (c === 'invalid_argument' && SH.canWrite !== true)) { SH.denied = true; shSync(); return '공유 저장 권한이 없어 이 브라우저에만 저장됨 — 「기록 복사」로 보내 주세요'; }
  if (c === 'quota_exceeded') return '공유 저장소가 가득 참 — 「기록 복사」로 보내 주세요';
  if (c === 'no_db') return '로그인하지 않아 이 브라우저에만 저장됨 — 「기록 복사」로 보내 주세요';
  return '공유 저장 실패(' + (c || e) + ') — 잠시 뒤 기록 목록에서 다시 올려 주세요';
}

// play.js 의 서버 업로드를 아티팩트 db 로 바꿈(기록 정지 때 호출됨)
plRecUpload = async function (rec) {
  shEnsureSid(rec); // 로그인 전·권한 없음이어도 id 를 붙여 두면 나중(로그인한 방문)에 자동으로 다시 올림
  if (!plRecLoad().some(q => q.created === rec.created)) { SH.mem.push(rec); plRecMsg('브라우저 저장소에 못 씀 — 이 창을 닫기 전에 보내거나 「기록 복사」 하세요'); }
  if (!SH.ready) { plRecMsg('저장소 확인 중 — 확인되면 자동으로 올립니다'); plRecRefresh(); return; }
  if (!shCanSend()) { plRecMsg(shErrMsg({ code: shDbOn() ? 'invalid_argument' : 'no_db' })); plRecRefresh(); return; }
  try { await shPut(rec); plRecMsg('제작자에게 보냄(공유 저장소)'); }
  catch (e) { plRecMsg(shErrMsg(e)); }
  plRecRefresh();
};
async function shRetryPending() { // 저장소 확인 전에 끝난 기록·이전 방문에서 못 올린 기록(sid 있고 up 없음) 올리기
  if (SH.denied || SH.retrying) return; SH.retrying = true; // 시작·online 이 겹쳐 같은 기록을 두 번 올리지 않게
  try { for (const r of shAll()) { if (!r.sid || r.up || r.bad) continue; try { await shPut(r); } catch (e) { shErrMsg(e); if (SH.denied) break; } } } finally { SH.retrying = false; }
  plRecRefresh();
}

// ---- 기록 목록(서버 대신 db)
plRecRefresh = async function () {
  const pn = PL.recPanel; if (!pn || pn.style.display === 'none') return;
  plRecRender(shAll().map(r => ({ rec: r })), null);
};
plRecRender = function (rows) {
  const pn = PL.recPanel; pn.textContent = '';
  const mk = (tag, txt, st) => { const e = document.createElement(tag); if (txt) e.textContent = txt; if (st) e.style.cssText = st; return e; };
  const hd = mk('div', '', 'display:flex;justify-content:space-between;gap:6px;margin-bottom:4px;font-weight:700');
  hd.appendChild(mk('span', '내 기록 ' + rows.length + '개'));
  const x = mk('button', '닫기'); x.addEventListener('click', e => { e.stopPropagation(); pn.style.display = 'none'; }); hd.appendChild(x); pn.appendChild(hd);
  pn.appendChild(mk('div', shStateText(), 'color:#ffcf8a;margin-bottom:4px'));
  if (SH.owner || SH.editor) shOwnerBox(pn, mk);
  rows.sort((a, b) => (a.rec.created < b.rec.created ? 1 : -1));
  for (const r of rows) {
    const rec = r.rec, ev = rec.events || [], acts = ev.filter(e => e.a).length;
    const box = mk('div', '', 'border-top:1px solid #2c3350;padding:4px 0');
    box.appendChild(mk('div', rec.name + ' · ' + rec.duration + '초 · 행동 ' + acts + '개 · ' + (rec.up ? '보냄' : rec.bad ? '서버가 거절(기록 복사로 보내 주세요)' : '안 보냄') + (rec.note ? ' · ' + rec.note : '')));
    const bt = mk('div', '', 'display:flex;gap:4px;flex-wrap:wrap;margin-top:3px');
    const add = (t, fn) => { const b = mk('button', t); b.addEventListener('click', ev2 => { ev2.stopPropagation(); fn(b); b.blur(); }); bt.appendChild(b); };
    add('다시 보기', () => plRecReplay(rec));
    add('기록 복사', b => shCode(rec).then(c => plRecCopy(c)).then(ok => { b.textContent = ok ? '복사됨 — 제작자에게 붙여 보내기' : '복사 실패'; setTimeout(() => b.textContent = '기록 복사', 2500); }));
    if (!rec.up && !rec.bad && shCanSend()) add('보내기', async b => { b.textContent = '보내는 중…'; try { await shPut(rec); plRecMsg('제작자에게 보냄'); } catch (e) { plRecMsg(shErrMsg(e)); } plRecRefresh(); });
    add('삭제(이 브라우저)', b => { if (!rec.up && !b.dataset.sure) { b.dataset.sure = 1; b.textContent = '아직 안 보낸 기록 — 한 번 더 누르면 삭제'; setTimeout(() => { delete b.dataset.sure; b.textContent = '삭제(이 브라우저)'; }, 4000); return; } plRecSaveAll(plRecLoad().filter(q => q.created !== rec.created)); SH.mem = SH.mem.filter(q => q.created !== rec.created); plRecRefresh(); });
    box.appendChild(bt); pn.appendChild(box);
  }
};

// ---- 제작자(owner·Editor) 전용: 모인 기록 수·전체 받기·복사 코드 올리기
async function shRuns() { // [플레이어 문서 id, runs 문서 스냅숏] 목록
  const out = [], users = await SH.db.collection('records').get();
  for (const u of users.docs) { const rs = await SH.db.collection('records').doc(u.id).collection('runs').get(); for (const d of rs.docs) out.push([u.id, d]); }
  return out;
}
async function shLoadAll(onProg) { // 모든 기록을 풀어서 배열로
  const out = [], runs = await shRuns();
  let i = 0;
  for (const [uid, d] of runs) {
    const o = d.data(); i++; if (onProg) onProg(i, runs.length);
    try {
      let z = o.z || '';
      for (let k = 1; k < (o.parts || 1); k++) { const p = await SH.db.collection('records').doc(uid).collection('runs').doc(d.id).collection('p').doc(String(k)).get(); if (!p.exists) throw new Error('조각 ' + k + ' 없음'); z += p.data().z; }
      const rec = JSON.parse(await shUngz(z)); if (!rec || typeof rec !== 'object') throw new Error('기록 형식 아님'); if (!rec.web || typeof rec.web !== 'object') rec.web = { id: d.id }; rec.web.player = uid; out.push(rec);
    } catch (e) { console.warn('기록 풀기 실패', d.id, e); }
  }
  return out;
}
function shOwnerBox(pn, mk) {
  const box = mk('div', '', 'border:1px solid #3a4468;border-radius:4px;padding:5px;margin-bottom:6px');
  const info = mk('button', '모인 기록 세기'); box.appendChild(info);
  info.addEventListener('click', e => { e.stopPropagation(); info.textContent = '세는 중…'; shRuns().then(r => { info.textContent = '모인 기록(공유 저장소): ' + r.length + '개 · 플레이어 ' + new Set(r.map(x => x[0])).size + '명'; }).catch(e => { info.textContent = '모인 기록을 못 읽음(' + (e.code || e) + ')'; }); });
  const bt = mk('div', '', 'display:flex;gap:4px;flex-wrap:wrap;margin-top:3px');
  const dl = mk('button', '전체 받기(.jsonl)'); bt.appendChild(dl);
  dl.addEventListener('click', async e => {
    e.stopPropagation(); dl.disabled = true;
    try {
      const recs = await shLoadAll((i, n) => { dl.textContent = '푸는 중 ' + i + '/' + n; });
      const text = recs.map(r => JSON.stringify(r)).join('\n') + '\n';
      const downloads = await claude.use('downloads');
      const d = new Date(), p = n => String(n).padStart(2, '0'), fn = 'zed_records_web_' + d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '_' + p(d.getHours()) + p(d.getMinutes()) + '.jsonl';
      if (downloads) { await downloads.save({ filename: fn, data: text }); dl.textContent = '받음 ' + recs.length + '개'; }
      else { const ok = await plRecCopy(text); dl.textContent = ok ? '받기 안 됨 → 복사함 ' + recs.length + '개' : '받기·복사 안 됨'; }
    } catch (err) { dl.textContent = '실패: ' + (err.code || err.message || err); }
    dl.disabled = false;
  });
  const ta = mk('textarea'); ta.placeholder = '다른 사람이 보낸 「기록 복사」 코드(ZEDREC1:…)를 여기에 붙여 넣기 — 여러 개는 줄을 바꿔서';
  ta.addEventListener('keydown', e => e.stopPropagation());
  const up = mk('button', '붙여 넣은 코드 올리기'); bt.appendChild(up);
  up.addEventListener('click', async e => {
    e.stopPropagation(); let ok = 0, bad = 0;
    for (const line of ta.value.split(/\n+/).map(s => s.trim()).filter(Boolean)) {
      try { const rec = await shDecodeCode(line); if (!rec || typeof rec !== 'object' || !Array.isArray(rec.events)) throw new Error('기록 형식 아님'); const wid = rec.web && typeof rec.web === 'object' ? String(rec.web.id || '') : ''; rec.sid = /^[A-Za-z0-9_-]{1,60}$/.test(wid) ? wid : shId(); delete rec.web; await shPut(rec); ok++; } catch (err) { bad++; console.warn(err); }
    }
    up.textContent = '올림 ' + ok + '개' + (bad ? ' · 실패 ' + bad + '개' : ''); if (ok) ta.value = '';
    setTimeout(() => { up.textContent = '붙여 넣은 코드 올리기'; }, 3000);
  });
  box.append(bt, ta); pn.appendChild(box);
}
