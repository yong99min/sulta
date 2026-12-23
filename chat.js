// 실시간 채팅 + 같이 짠 + 접속자 수 + 친구 방 (Firebase Realtime Database, 익명 로그인)
// 무료 요금제 동시 접속 100개 한도를 아끼려고:
//  - 그냥 구경하는 사람은 실시간 연결을 안 잡음 (접속자 수·짠·메시지 보내기는 짧은 요청으로 처리)
//  - 실시간 연결은 채팅창을 열었거나 친구 방에 있을 때만, 화면을 보고 있을 때만
import { firebaseConfig } from './firebase-config.js';

const $ = id => document.getElementById(id);
const openBtn = $('chatOpen'), sheet = $('chat'), list = $('chatList'), form = $('chatForm'), input = $('chatInput'), who = $('chatWho');
// 공개 방: 모두의 술자리 + 주제별 방(사람 있을 때만 목록에 보임, 한 방 8명)
const TOPICS = [['work', '퇴근 한잔'], ['solo', '혼술러 모임'], ['late', '야근 끝나고'], ['talk', '그냥 수다']];
const MAX_ROOM = 8, SLOTS = 3;
const roomName = r => { if (r === 'all') return '모두의 술자리'; const m = /^p_(\w+?)(\d)$/.exec(r || ''); const t = m && TOPICS.find(x => x[0] === m[1]); return t ? t[1] + (m[2] !== '1' ? ` ${m[2]}번방` : '') : '모두의 술자리'; };
const ACTIVE_MS = 150000; // 2분 30초 안에 신호가 있으면 접속 중으로 셈

const ADJ = ['졸린', '퇴근한', '배고픈', '취한척하는', '야근한', '월요일의', '수줍은', '심심한', '조용한', '신난'];
const NOUN = ['너구리', '고양이', '오리', '감자', '두부', '수달', '펭귄', '만두', '곰', '참새'];
// 욕설·비하: 화면에서 하트로 가림
const BAD = ['시발', '씨발', '씨빨', '시빨', 'ㅅㅂ', 'ㅆㅂ', '병신', 'ㅂㅅ', 'ㅄ', '좆', '존나', '졸라', '개새', '개색', '새끼', '지랄', 'ㅈㄹ', '닥쳐', '꺼져', '미친놈', '미친년', '개년', '느금', '니애미', '니미', '애미뒤', '패드립', '한남충', '김치녀', '틀딱', '급식충', '맘충', '장애인새끼', 'fuck', 'shit', 'bitch'];
const clean = t => { const low = t.toLowerCase(); let out = t; BAD.forEach(w => { let i = low.indexOf(w); while (i >= 0) { out = out.slice(0, i) + '♡'.repeat(w.length) + out.slice(i + w.length); i = low.indexOf(w, i + w.length); } }); return out; };
// 아예 못 보내는 것: 연락처·외부 유도·성적인 말
const BLOCK = [/01[016789][\s.\-]*\d{3,4}[\s.\-]*\d{4}/, /\d{2,3}[\s.\-]\d{3,4}[\s.\-]\d{4}/, /open\.kakao|오픈\s*(채팅|톡|챗)|카톡\s*(아이디|id|친추)|텔레\s*그램|텔레\s*아이디|라인\s*아이디|인스타\s*(아이디|팔로|맞팔)|디엠|dm\s*줘|번호\s*(줘|좀|교환)/i, /섹스|섹파|야동|몸캠|자위|보지|자지|가슴\s*사진|조건\s*만남|조건녀|용돈\s*(줄|드림|알바)|만남\s*(가능|원해)|원나잇|ㅅㅅ/i];
const blocked = t => BLOCK.some(r => r.test(t.replace(/\s+/g, ' ')));
const maskContact = t => t.replace(/01[016789][\s.\-]*\d{3,4}[\s.\-]*\d{4}/g, '(연락처 생략)');
const store = {
  get: k => { try { return localStorage.getItem(k); } catch (e) { return null; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} }
};

let nick = store.get('sulta-nick');
if (!nick) {
  nick = ADJ[Math.floor(Math.random() * ADJ.length)] + ' ' + NOUN[Math.floor(Math.random() * NOUN.length)];
  store.set('sulta-nick', nick);
}
let hidden = [];
try { hidden = JSON.parse(store.get('sulta-hidden') || '[]'); } catch (e) {}

let onSheet = () => {};
function openSheet(open) {
  sheet.hidden = !open; openBtn.setAttribute('aria-expanded', open);
  if (open) { input.focus({ preventScroll: true }); list.scrollTop = list.scrollHeight; }
  onSheet(open);
}
openBtn.onclick = () => openSheet(sheet.hidden);
$('chatClose').onclick = () => openSheet(false);
// 하단 채팅 칸: 제목과 작은 줄 두 칸
function tileText(title, small) {
  openBtn.textContent = '';
  const b = document.createElement('b'); b.textContent = title;
  const s = document.createElement('small'); s.textContent = small;
  openBtn.append(b, s);
}

if (!firebaseConfig) {
  tileText('채팅', '곧 열려');
  openBtn.disabled = true;
} else {
  start().catch(err => {
    console.error(err);
    tileText('채팅', '잠시 쉬는 중');
  });
}

async function start() {
  const V = '10.12.2', base = `https://www.gstatic.com/firebasejs/${V}/`;
  const { initializeApp } = await import(base + 'firebase-app.js');
  const { getAuth, signInAnonymously, onAuthStateChanged } = await import(base + 'firebase-auth.js');
  const { getDatabase, ref, onChildAdded, onChildRemoved, query, limitToLast, orderByChild, startAt, goOffline, goOnline, set, push, remove, onDisconnect } = await import(base + 'firebase-database.js');

  const app = initializeApp(firebaseConfig);
  const auth = getAuth(app);
  const db = getDatabase(app);
  goOffline(db);
  await signInAnonymously(auth);
  const uid = await new Promise(res => onAuthStateChanged(auth, u => u && res(u.uid)));
  const DB = firebaseConfig.databaseURL;
  const TS = { '.sv': 'timestamp' };

  async function rest(path, method = 'GET', body, extra = '') {
    try {
      const tok = await auth.currentUser.getIdToken();
      const r = await fetch(`${DB}/${path}.json?auth=${tok}${extra}`, {
        method, body: body === undefined ? undefined : JSON.stringify(body), keepalive: method === 'DELETE'
      });
      return r.ok ? r.json() : null;
    } catch (e) { return null; }
  }

  let room = null;
  let lastSend = 0, recent = [];
  const joinedAt = Date.now();
  const isFriend = () => !!room && room.startsWith('f_');

  // ---------- 접속 신호 (짧은 요청, 상시 연결 아님)
  const beat = () => (!document.hidden && room) ? rest(`presence/${room}/${uid}`, 'PUT', { nick, ts: TS }) : Promise.resolve();
  const leave = r => { if (r) rest(`presence/${r}/${uid}`, 'DELETE'); };
  setInterval(beat, 60000);
  addEventListener('pagehide', () => leave(room));
  document.addEventListener('visibilitychange', () => { if (document.hidden) leave(room); else { beat().then(refreshCounts); } syncLive(); });

  let people = [], seenOnce = false;
  const countRoom = async r => {
    const d = await rest(`presence/${r}`, 'GET', undefined, `&orderBy=%22ts%22&startAt=${Date.now() - ACTIVE_MS}`);
    if (r === room) {
      const prev = people;
      people = d ? Object.entries(d).filter(([k]) => k !== uid).map(([, v]) => v && v.nick).filter(Boolean) : [];
      if (isFriend() && seenOnce) people.filter(n => !prev.includes(n)).slice(0, 2).forEach(n => window.dispatchEvent(new CustomEvent('sulta:join', { detail: n })));
      seenOnce = true;
    }
    return d ? Object.keys(d).length : 0;
  };
  function label(n) {
    tileText(isFriend() ? '친구 방 채팅' : room === 'all' ? '전체 채팅' : roomName(room), `지금 ${n}명`);
    who.textContent = isFriend() ? `친구 방, 우리끼리만 보여. 나는 ${nick}` : `${roomName(room)}, 나는 ${nick}`;
    const rb = $('chatRooms'); if (rb) rb.hidden = isFriend();
    if (vbar) vbar.hidden = !isFriend();
    const pp = $('chatPeople');
    if (pp) {
      const names = people.slice(0, 3).join(', ');
      pp.textContent = people.length ? `지금 같이: ${names}${people.length > 3 ? ` 외 ${people.length - 3}명` : ''}` : '지금은 나 혼자야. 먼저 한마디 해 볼까?';
    }
  }
  async function refreshCounts() {
    if (document.hidden || !room) return;
    const n = await countRoom(room);
    window.dispatchEvent(new CustomEvent('sulta:online', { detail: n }));
    rest(`stats/${dayKey()}`, 'GET').then(pushTotal).catch(() => {});
    label(n);
  }
  setInterval(refreshCounts, 30000);
  // 메인 화면에 떠다니는 말풍선용: 실시간 연결 없이 20초마다 최근 10분 메시지만 가볍게 가져옴
  async function pollFloats() {
    if (document.hidden) return;
    const since = Date.now() - 600000;
    const d = await rest(`messages/${room}`, 'GET', undefined, `&orderBy="ts"&startAt=${since}&limitToLast=8`);
    if (!d) return;
    const list = Object.entries(d).map(([id, m]) => ({ id, nick: m.nick, text: m.text, ts: m.ts, mine: m.uid === uid }))
      .sort((a, b) => a.ts - b.ts);
    window.dispatchEvent(new CustomEvent('sulta:float', { detail: list }));
  }
  setTimeout(pollFloats, 2500);
  setInterval(pollFloats, 20000);
  window.addEventListener('sulta:friend', () => setTimeout(pollFloats, 1500));

  // ---------- 실시간 연결 (채팅창 열었거나 친구 방일 때만)
  let liveRoom = null, liveOff = [], offTimer = 0;
  const DRINK = { soju: ['소주', 'd-soju'], beer: ['맥주', 'd-beer'], cider: ['사이다', 'd-cider'] };
  const nolink = t => t.replace(/(https?:\/\/|www\.)\S+/gi, '(링크 생략)').replace(/\b[\w-]+\.(com|net|kr|io|me|ly|gg|xyz)\b\S*/gi, '(링크 생략)');
  const ago = ts => { const m = Math.floor((Date.now() - ts) / 60000); return m < 1 ? '방금' : m < 60 ? `${m}분 전` : `${Math.floor(m / 60)}시간 전`; };
  const joined = new Set();
  function sys(text) {
    const li = document.createElement('li'); li.className = 'sys'; li.textContent = text; list.append(li);
    list.scrollTop = list.scrollHeight;
  }
  function line(m, mine, id) {
    if (hidden.includes(m.uid)) return;
    const li = document.createElement('li');
    if (mine) li.className = 'me';
    li.dataset.uid = m.uid;
    if (id) li.dataset.mid = id;
    const head = document.createElement('div'); head.className = 'mh';
    const b = document.createElement('b'); b.textContent = m.nick; head.append(b);
    if (DRINK[m.d]) { const t = document.createElement('i'); t.className = 'dt ' + DRINK[m.d][1]; t.textContent = DRINK[m.d][0]; head.append(t); }
    if (typeof m.ts === 'number') { const tm = document.createElement('time'); tm.textContent = ago(m.ts); tm.dataset.ts = m.ts; head.append(tm); }
    li.append(head);
    if (m.k !== 'toast' && blocked(m.text)) return;
    if (id && gone.has(id)) return;
    const text = clean(maskContact(nolink(m.text)));
    if (m.k === 'toast') {
      li.classList.add('tmsg');
      const [a, c] = text.split(' / ');
      const card = document.createElement('div'); card.className = 'tc';
      const lab = document.createElement('small'); lab.textContent = '건배 제의';
      const pa = document.createElement('p'); pa.textContent = a || text;
      const pc = document.createElement('strong'); pc.textContent = c || '짠!';
      card.append(lab, pa, pc);
      const go = document.createElement('button'); go.type = 'button'; go.className = 'join';
      const done = id && joined.has(id);
      go.textContent = mine ? '제의했어' : done ? '짠 했어' : '같이 짠';
      go.disabled = mine || done;
      go.onclick = e => {
        e.stopPropagation();
        if (go.disabled) return;
        if (id) joined.add(id);
        go.disabled = true; go.textContent = '짠 했어';
        window.dispatchEvent(new CustomEvent('sulta:cheer'));
        const t = $('toast');
        if (t) { t.textContent = `${m.nick}님이랑 짠!`; t.animate([{ opacity: 0 }, { opacity: 1, offset: .15 }, { opacity: 1, offset: .8 }, { opacity: 0 }], { duration: 2000 }); }
        try { if (typeof window.sultaPlay === 'function') window.sultaPlay('clink', .5); } catch (err) {}
      };
      card.append(go); li.append(card);
    } else {
      const span = document.createElement('span'); span.textContent = text; li.append(span);
    }
    if (!mine) {
      const rep = document.createElement('button');
      rep.type = 'button'; rep.className = 'hide rep'; rep.textContent = '신고';
      rep.onclick = e => {
        e.stopPropagation();
        if (id) rest(`reports/${room}/${id}/${uid}`, 'PUT', TS);
        hidden.push(m.uid); store.set('sulta-hidden', JSON.stringify(hidden.slice(-200)));
        list.querySelectorAll(`li[data-uid="${CSS.escape(m.uid)}"]`).forEach(x => x.remove());
        sys('신고했어. 이 사람 글은 이제 안 보여. 여러 명이 신고한 글은 모두에게 가려져');
      };
      const hide = document.createElement('button');
      hide.type = 'button'; hide.className = 'hide'; hide.textContent = '가리기';
      hide.onclick = () => {
        hidden.push(m.uid); store.set('sulta-hidden', JSON.stringify(hidden.slice(-200)));
        list.querySelectorAll(`li[data-uid="${CSS.escape(m.uid)}"]`).forEach(x => x.remove());
      };
      head.append(hide, rep);
      li.onclick = e => { if (e.target !== hide && e.target !== rep && !e.target.closest('.join')) li.classList.toggle('open'); };
    }
    list.append(li);
    while (list.children.length > 60) list.firstChild.remove();
    list.scrollTop = list.scrollHeight;
  }
  setInterval(() => { if (!sheet.hidden) list.querySelectorAll('time[data-ts]').forEach(t => { t.textContent = ago(+t.dataset.ts); }); }, 30000);
  // 신고가 2명 이상 쌓인 글은 모두에게 가림
  const gone = new Set();
  async function loadReports(r) {
    const d = await rest(`reports/${r}`, 'GET');
    if (!d || r !== room) return;
    Object.entries(d).forEach(([mid, who]) => { if (who && Object.keys(who).length >= 2) gone.add(mid); });
    gone.forEach(mid => { const li = list.querySelector(`li[data-mid="${CSS.escape(mid)}"]`); if (li) li.remove(); });
  }
  function detach() { liveOff.forEach(f => f()); liveOff = []; liveRoom = null; }
  function attach() {
    if (liveRoom === room) return;
    detach(); list.innerHTML = '';
    liveRoom = room;
    sys('전화번호·주소 같은 개인정보는 쓰지 마. 욕설·연락처·홍보 글은 자동으로 가려지고, 글을 누르면 가리기·신고할 수 있어');
    loadReports(room);
    const q = query(ref(db, `messages/${room}`), orderByChild('ts'), startAt(Date.now() - 86400000), limitToLast(40));
    liveOff.push(onChildAdded(q, s => { const m = s.val(); if (m && typeof m.text === 'string') line(m, m.uid === uid, s.key); }));
    const cq = query(ref(db, `cheers/${room}`), orderByChild('ts'), startAt(joinedAt));
    liveOff.push(onChildAdded(cq, s => {
      const c = s.val();
      if (c && c.uid !== uid) window.dispatchEvent(new CustomEvent('sulta:remote-cheer', { detail: c.nick }));
    }));
  }
  function syncLive() {
    const want = (!document.hidden && (!sheet.hidden || isFriend())) || vOn;
    clearTimeout(offTimer);
    if (want) { goOnline(db); attach(); }
    else offTimer = setTimeout(() => { detach(); goOffline(db); }, document.hidden ? 0 : 30000);
  }
  onSheet = open => { syncLive(); if (open) { refreshCounts(); nineCheck(); } };

  function enter(r) {
    if (r === room) return;
    if (vOn) vLeave();
    leave(room);
    room = r; seenOnce = false; people = [];
    beat().then(refreshCounts);
    if (liveRoom) detach();
    syncLive();
  }

  const myDrink = () => { try { return (window.sultaState && window.sultaState().drink) || ''; } catch (e) { return ''; } };
  function send(text, k) {
    text = String(text || '').trim().slice(0, 100);
    if (!text) return false;
    if (Date.now() - lastSend < 1500) return false;
    if (!k && blocked(text)) { sys('연락처, 외부 연락 유도, 성적인 말은 보낼 수 없어'); return false; }
    const now = Date.now();
    recent = recent.filter(x => now - x.t < 30000);
    if (recent.length >= 6) { sys('잠깐 쉬었다가 보내 줘. 30초에 6개까지야'); return false; }
    if (recent.some(x => x.s === text && now - x.t < 15000)) { sys('같은 말은 조금 있다가 다시 보내 줘'); return false; }
    recent.push({ s: text, t: now });
    lastSend = now;
    const msg = { uid, nick, text, ts: TS };
    const d = myDrink(); if (d) msg.d = d;
    if (k) msg.k = k;
    rest(`messages/${room}`, 'POST', msg).then(() => setTimeout(pollFloats, 600));
    return true;
  }
  form.onsubmit = e => {
    e.preventDefault();
    if (send(input.value)) input.value = '';
  };
  const TOASTS = [['오늘 하루도', '수고했다!'], ['퇴근은', '짠이다!'], ['내일은 몰라도', '오늘은 짠!'], ['월급은 스쳐가도', '우리는 남는다!'], ['야근 없는', '내일을 위하여!'], ['잔은 작게', '마음은 크게!'], ['오늘 힘든 건', '여기 두고 가자!'], ['건강하게', '오래 보자!'], ['천천히', '길게 가자!'], ['올해도', '고생 많았다!'], ['못 마셔도', '짠은 같이!'], ['주말까지', '버티자!'], ['사이다든 소주든', '짠은 짠!'], ['우리 모두', '칼퇴하자!'], ['지금 이 순간', '수고한 나에게!']];
  let lastToast = 0;
  const quick = $('chatQuick');
  if (quick) quick.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.k === 'toast') {
      if (Date.now() - lastToast < 20000) { sys('건배 제의는 20초에 한 번만 할 수 있어'); return; }
      const t = TOASTS[Math.floor(Math.random() * TOASTS.length)];
      if (send(t[0] + ' / ' + t[1], 'toast')) lastToast = Date.now();
    } else send(b.textContent);
  });
  let nineShown = false;
  const nineCheck = () => { const ph = window.ninePhase ? window.ninePhase()[0] : ''; if (ph === 'live' && !nineShown && !sheet.hidden) { nineShown = true; sys('9시야! 지금 잔 들면 다 같이 짠에 들어가'); } };
  setInterval(nineCheck, 10000);

  if ($('chatName')) $('chatName').onclick = () => {
    const ask = window.sultaModal ? window.sultaModal({ title: '채팅 이름 바꾸기', body: '12자까지 쓸 수 있어. 실명이나 연락처는 넣지 마.', ok: '바꾸기', input: nick }) : Promise.resolve(prompt('채팅에서 쓸 이름 (12자까지)', nick));
    ask.then(raw => {
    const v = (raw || '').trim().slice(0, 12);
    if (!v) return;
    nick = v; store.set('sulta-nick', nick);
    beat().then(refreshCounts);
    sys(`이제 ${nick}(으)로 보여`);
    });
  };

  // ---------- 방 고르기
  const pick = $('roomPick');
  const pubRoom = () => { try { const r = sessionStorage.getItem('sulta-proom'); return r && (r === 'all' || /^p_[a-z]+\d$/.test(r)) ? r : 'all'; } catch (e) { return 'all'; } };
  function showPick(on) {
    pick.hidden = !on; [list, form, quick].forEach(el => { if (el) el.style.display = on ? 'none' : ''; });
    $('chatRooms').textContent = on ? '채팅으로' : '방 고르기';
    if (on) renderPick();
  }
  async function renderPick() {
    pick.innerHTML = '<p class="empty">방 둘러보는 중…</p>';
    const ids = ['all'].concat(...TOPICS.map(([t]) => Array.from({ length: SLOTS }, (_, i) => `p_${t}${i + 1}`)));
    const nums = await Promise.all(ids.map(r => r === room ? Promise.resolve(people.length + 1) : countRoom(r)));
    const cnt = Object.fromEntries(ids.map((r, i) => [r, nums[i]]));
    pick.innerHTML = '';
    const h1 = document.createElement('h3'); h1.textContent = '지금 열린 방'; pick.append(h1);
    const rl = document.createElement('div'); rl.className = 'rl'; pick.append(rl);
    ids.filter(r => r === 'all' || cnt[r] > 0 || r === room).forEach(r => {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'rb' + (r === room ? ' on' : '');
      const full = r !== 'all' && cnt[r] >= MAX_ROOM && r !== room;
      b.textContent = roomName(r);
      const sm = document.createElement('small'); sm.textContent = r === room ? `여기 있어 · ${cnt[r]}명` : full ? '꽉 찼어' : `${cnt[r]}명`; b.append(sm);
      b.disabled = full;
      b.onclick = () => go(r);
      rl.append(b);
    });
    if (ids.every(r => r === 'all' || !cnt[r])) { const p = document.createElement('p'); p.className = 'empty'; p.textContent = '아직 주제 방은 없어. 하나 열어 볼래?'; pick.append(p); }
    const h2 = document.createElement('h3'); h2.textContent = '새 방 열기'; pick.append(h2);
    const tp = document.createElement('div'); tp.className = 'tp'; pick.append(tp);
    TOPICS.forEach(([t, n]) => {
      const b = document.createElement('button'); b.type = 'button'; b.textContent = n;
      b.onclick = () => {
        const slots = Array.from({ length: SLOTS }, (_, i) => `p_${t}${i + 1}`);
        const r = slots.find(x => cnt[x] > 0 && cnt[x] < MAX_ROOM) || slots.find(x => !cnt[x]) || slots[0];
        go(r);
      };
      tp.append(b);
    });
  }
  function go(r) {
    try { sessionStorage.setItem('sulta-proom', r); } catch (e) {}
    showPick(false);
    if (r !== room) { enter(r); sys(`${roomName(r)}에 들어왔어`); }
  }
  if ($('chatRooms')) $('chatRooms').onclick = () => showPick(pick.hidden);

  // ---------- 음성 (친구 방 전용. 기기끼리 바로 연결, 녹음·저장 안 함)
  const ICE = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }];
  let vOn = false, vRoom = null, stream = null, micOn = true, peers = {}, pend = {}, vOff = [], vNames = {};
  const vbar = $('voiceBar'), vbtn = $('voiceBtn'), vmic = $('voiceMic'), vinfo = $('voiceInfo');
  const inApp = /KAKAOTALK|Instagram|FBAN|FBAV|NAVER|Line\//i.test(navigator.userAgent);
  function vUI() {
    if (!vbar) return;
    const others = Object.keys(vNames).filter(k => k !== uid).map(k => vNames[k]);
    vbtn.textContent = vOn ? '음성 나가기' : '음성 참여';
    vbtn.classList.toggle('on', vOn);
    vmic.hidden = !vOn; vmic.textContent = micOn ? '마이크 켜짐' : '마이크 꺼짐'; vmic.classList.toggle('off', !micOn);
    vinfo.textContent = vOn ? (others.length ? `같이 듣는 중: ${others.slice(0, 3).join(', ')}${others.length > 3 ? ` 외 ${others.length - 3}명` : ''}` : '친구가 들어오면 바로 연결돼') : (others.length ? `${others.slice(0, 2).join(', ')} 음성 중` : '친구랑 목소리로 같이 마셔');
  }
  const sigTo = (to, type, data) => push(ref(db, `voice/${vRoom}/sig/${to}`), { from: uid, type, data });
  function peer(id) {
    if (peers[id]) return peers[id];
    const pc = new RTCPeerConnection({ iceServers: ICE });
    stream.getTracks().forEach(t => pc.addTrack(t, stream));
    const au = document.createElement('audio'); au.autoplay = true; au.setAttribute('playsinline', ''); au.hidden = true; document.body.append(au);
    pc.ontrack = e => { au.srcObject = e.streams[0]; au.play().catch(() => {}); };
    pc.onicecandidate = e => { if (e.candidate) sigTo(id, 'ice', JSON.stringify(e.candidate)); };
    pc.onconnectionstatechange = () => { if (pc.connectionState === 'failed') { drop(id); sys(`${vNames[id] || '친구'}님이랑 음성 연결이 안 됐어. 와이파이로 바꿔서 다시 해 볼래?`); } };
    const p = { pc, au, q: pend[id] || [] }; delete pend[id];
    peers[id] = p; return p;
  }
  const flush = p => { p.q.forEach(c => p.pc.addIceCandidate(c).catch(() => {})); p.q = []; };
  function drop(id) { const p = peers[id]; if (!p) return; try { p.pc.close(); } catch (e) {} p.au.remove(); delete peers[id]; }
  async function onSig(s) {
    const m = s.val(); remove(s.ref).catch(() => {});
    if (!m || !vOn || !m.from) return;
    const from = m.from;
    try {
      if (m.type === 'offer') {
        const p = peer(from);
        await p.pc.setRemoteDescription(JSON.parse(m.data)); flush(p);
        await p.pc.setLocalDescription(await p.pc.createAnswer());
        sigTo(from, 'answer', JSON.stringify(p.pc.localDescription));
      } else if (m.type === 'answer') {
        const p = peers[from]; if (p) { await p.pc.setRemoteDescription(JSON.parse(m.data)); flush(p); }
      } else if (m.type === 'ice') {
        const c = JSON.parse(m.data), p = peers[from];
        if (p && p.pc.remoteDescription) p.pc.addIceCandidate(c).catch(() => {});
        else if (p) p.q.push(c); else (pend[from] = pend[from] || []).push(c);
      }
    } catch (e) { console.warn('voice', e); }
  }
  async function call(id) {
    const p = peer(id);
    await p.pc.setLocalDescription(await p.pc.createOffer());
    sigTo(id, 'offer', JSON.stringify(p.pc.localDescription));
  }
  async function vJoin() {
    if (!isFriend()) return;
    if (!navigator.mediaDevices || !window.RTCPeerConnection) { sys('이 브라우저는 음성을 못 써. 사파리나 크롬으로 열어 줘'); return; }
    if (window.sultaModal) {
      const yes = await window.sultaModal({ title: '음성 참여할까?', body: '친구 방 사람들이랑 목소리로 이야기하려면 마이크가 필요해. 목소리는 기기끼리 바로 전달되고 녹음하거나 저장하지 않아. 언제든 음성 나가기로 끌 수 있어.' + (inApp ? ' 카톡·인스타 안에서는 마이크가 막힐 수 있어서, 안 되면 사파리로 열어 줘.' : ''), ok: '마이크 켜고 참여' });
      if (!yes) return;
    } else if (inApp) sys('카톡·인스타 안에서는 마이크가 막힐 수 있어. 안 되면 사파리로 열어 줘');
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: false }); }
    catch (e) { sys('마이크 권한이 없어서 음성을 못 켰어. 브라우저 설정에서 마이크를 허용해 줘'); return; }
    vOn = true; micOn = true; vRoom = room; vNames = {};
    goOnline(db); syncLive();
    const me = ref(db, `voice/${vRoom}/members/${uid}`), myBox = ref(db, `voice/${vRoom}/sig/${uid}`);
    onDisconnect(me).remove(); onDisconnect(myBox).remove();
    await set(me, { nick });
    const mref = ref(db, `voice/${vRoom}/members`);
    vOff.push(onChildAdded(myBox, onSig));
    vOff.push(onChildAdded(mref, s => {
      const id = s.key, v = s.val() || {}; vNames[id] = v.nick || '친구'; vUI();
      if (id === uid || !vOn) return;
      if (uid < id) call(id).catch(() => {});
      try { if (typeof window.sultaPlay === 'function') window.sultaPlay('clink', .25); } catch (e) {}
    }));
    vOff.push(onChildRemoved(mref, s => { const id = s.key; delete vNames[id]; if (id !== uid) drop(id); vUI(); }));
    sys('음성 켰어. 친구가 음성 참여를 누르면 바로 들려');
    vUI();
  }
  function vLeave() {
    if (!vOn) return;
    vOn = false;
    vOff.forEach(f => f()); vOff = [];
    Object.keys(peers).forEach(drop); pend = {};
    if (stream) stream.getTracks().forEach(t => t.stop()); stream = null;
    remove(ref(db, `voice/${vRoom}/members/${uid}`)).catch(() => {});
    remove(ref(db, `voice/${vRoom}/sig/${uid}`)).catch(() => {});
    vNames = {}; vRoom = null; vUI(); syncLive();
  }
  if (vbtn) vbtn.onclick = () => { vOn ? vLeave() : vJoin(); };
  if (vmic) vmic.onclick = () => { micOn = !micOn; if (stream) stream.getAudioTracks().forEach(t => { t.enabled = micOn; }); vUI(); };
  addEventListener('pagehide', () => vLeave());

  const dayKey = () => new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10).replace(/-/g, '');
  const pushTotal = n => window.dispatchEvent(new CustomEvent('sulta:total', { detail: n || 0 }));
  window.addEventListener('sulta:cheer', () => {
    rest(`cheers/${room}`, 'POST', { uid, nick, ts: TS });
    rest(`stats/${dayKey()}`, 'PUT', { '.sv': { increment: 1 } }).then(pushTotal).catch(() => {});
  });
  // 9시 다 같이 짠: 9시~9시 2분에 처음 든 잔만 한 번 센다 (stats/날짜n9)
  const nineKey = () => `stats/${dayKey()}n9`;
  const pushNine = n => window.dispatchEvent(new CustomEvent('sulta:nine', { detail: n || 0 }));
  window.addEventListener('sulta:nineCheer', () => { rest(nineKey(), 'PUT', { '.sv': { increment: 1 } }).then(pushNine).catch(() => {}); });
  const pollNine = () => { const ph = window.ninePhase ? window.ninePhase()[0] : 'before'; if (ph !== 'before' && !document.hidden) rest(nineKey(), 'GET').then(pushNine).catch(() => {}); };
  pollNine(); setInterval(() => { const ph = window.ninePhase ? window.ninePhase()[0] : 'before'; if (ph === 'live' || Math.random() < .1) pollNine(); }, 8000);
  // 장소를 바꿔도 공개 채팅방은 그대로
  window.addEventListener('sulta:friend', e => { showPick(false); enter(e.detail ? 'f_' + e.detail : pubRoom()); });
  form.querySelector('button').disabled = false;
  input.disabled = false;
  const code = window.sultaFriendCode && window.sultaFriendCode();
  enter(code ? 'f_' + code : pubRoom());
}
