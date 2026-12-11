// 실시간 채팅 + 같이 짠 + 접속자 수 + 친구 방 (Firebase Realtime Database, 익명 로그인)
// 무료 요금제 동시 접속 100개 한도를 아끼려고:
//  - 그냥 구경하는 사람은 실시간 연결을 안 잡음 (접속자 수·짠·메시지 보내기는 짧은 요청으로 처리)
//  - 실시간 연결은 채팅창을 열었거나 친구 방에 있을 때만, 화면을 보고 있을 때만
import { firebaseConfig } from './firebase-config.js';

const $ = id => document.getElementById(id);
const openBtn = $('chatOpen'), sheet = $('chat'), list = $('chatList'), form = $('chatForm'), input = $('chatInput'), who = $('chatWho');
const PUBLIC = ['all']; // 장소 상관없이 공개 채팅은 하나
const ACTIVE_MS = 150000; // 2분 30초 안에 신호가 있으면 접속 중으로 셈

const ADJ = ['졸린', '퇴근한', '배고픈', '취한척하는', '야근한', '월요일의', '수줍은', '심심한', '조용한', '신난'];
const NOUN = ['너구리', '고양이', '오리', '감자', '두부', '수달', '펭귄', '만두', '곰', '참새'];
const BAD = ['시발', '씨발', 'ㅅㅂ', '병신', 'ㅂㅅ', '좆', '존나', '개새', 'fuck'];
const clean = t => BAD.reduce((s, w) => s.split(w).join('♡'.repeat(w.length)), t);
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

if (!firebaseConfig) {
  openBtn.textContent = '채팅은 곧 열려';
  openBtn.disabled = true;
} else {
  start().catch(err => {
    console.error(err);
    openBtn.textContent = '채팅 잠시 쉬는 중';
  });
}

async function start() {
  const V = '10.12.2', base = `https://www.gstatic.com/firebasejs/${V}/`;
  const { initializeApp } = await import(base + 'firebase-app.js');
  const { getAuth, signInAnonymously, onAuthStateChanged } = await import(base + 'firebase-auth.js');
  const { getDatabase, ref, onChildAdded, query, limitToLast, orderByChild, startAt, goOffline, goOnline } = await import(base + 'firebase-database.js');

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
  let lastSend = 0;
  const joinedAt = Date.now();
  const isFriend = () => !!room && room.startsWith('f_');

  // ---------- 접속 신호 (짧은 요청, 상시 연결 아님)
  const beat = () => (!document.hidden && room) ? rest(`presence/${room}/${uid}`, 'PUT', { nick, ts: TS }) : Promise.resolve();
  const leave = r => { if (r) rest(`presence/${r}/${uid}`, 'DELETE'); };
  setInterval(beat, 60000);
  addEventListener('pagehide', () => leave(room));
  document.addEventListener('visibilitychange', () => { if (document.hidden) leave(room); else { beat().then(refreshCounts); } syncLive(); });

  let people = [];
  const countRoom = async r => {
    const d = await rest(`presence/${r}`, 'GET', undefined, `&orderBy=%22ts%22&startAt=${Date.now() - ACTIVE_MS}`);
    if (r === room) people = d ? Object.entries(d).filter(([k]) => k !== uid).map(([, v]) => v && v.nick).filter(Boolean) : [];
    return d ? Object.keys(d).length : 0;
  };
  function label(n) {
    openBtn.textContent = isFriend() ? `친구 방 채팅 · ${n}명` : `채팅 · 지금 ${n}명`;
    who.textContent = isFriend() ? `친구 방, 우리끼리만 보여. 나는 ${nick}` : `모두의 술자리, 나는 ${nick}`;
    const pp = $('chatPeople');
    if (pp) {
      const names = people.slice(0, 3).join(', ');
      pp.textContent = people.length ? `지금 같이: ${names}${people.length > 3 ? ` 외 ${people.length - 3}명` : ''}` : '지금은 나 혼자야. 먼저 한마디 해 볼까?';
    }
  }
  async function refreshCounts() {
    if (document.hidden || !room) return;
    const nums = await Promise.all(PUBLIC.map(countRoom));
    const total = nums.reduce((a, b) => a + b, 0);
    window.dispatchEvent(new CustomEvent('sulta:online', { detail: total }));
    rest(`stats/${dayKey()}`, 'GET').then(pushTotal).catch(() => {});
    label(isFriend() ? await countRoom(room) : nums[PUBLIC.indexOf(room)]);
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
    const head = document.createElement('div'); head.className = 'mh';
    const b = document.createElement('b'); b.textContent = m.nick; head.append(b);
    if (DRINK[m.d]) { const t = document.createElement('i'); t.className = 'dt ' + DRINK[m.d][1]; t.textContent = DRINK[m.d][0]; head.append(t); }
    if (typeof m.ts === 'number') { const tm = document.createElement('time'); tm.textContent = ago(m.ts); tm.dataset.ts = m.ts; head.append(tm); }
    li.append(head);
    const text = clean(nolink(m.text));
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
      const hide = document.createElement('button');
      hide.type = 'button'; hide.className = 'hide'; hide.textContent = '가리기';
      hide.onclick = () => {
        hidden.push(m.uid); store.set('sulta-hidden', JSON.stringify(hidden.slice(-200)));
        list.querySelectorAll(`li[data-uid="${CSS.escape(m.uid)}"]`).forEach(x => x.remove());
      };
      head.append(hide);
      li.onclick = e => { if (e.target !== hide && !e.target.closest('.join')) li.classList.toggle('open'); };
    }
    list.append(li);
    while (list.children.length > 60) list.firstChild.remove();
    list.scrollTop = list.scrollHeight;
  }
  setInterval(() => { if (!sheet.hidden) list.querySelectorAll('time[data-ts]').forEach(t => { t.textContent = ago(+t.dataset.ts); }); }, 30000);
  function detach() { liveOff.forEach(f => f()); liveOff = []; liveRoom = null; }
  function attach() {
    if (liveRoom === room) return;
    detach(); list.innerHTML = '';
    liveRoom = room;
    const q = query(ref(db, `messages/${room}`), orderByChild('ts'), startAt(Date.now() - 86400000), limitToLast(40));
    liveOff.push(onChildAdded(q, s => { const m = s.val(); if (m && typeof m.text === 'string') line(m, m.uid === uid, s.key); }));
    const cq = query(ref(db, `cheers/${room}`), orderByChild('ts'), startAt(joinedAt));
    liveOff.push(onChildAdded(cq, s => {
      const c = s.val();
      if (c && c.uid !== uid) window.dispatchEvent(new CustomEvent('sulta:remote-cheer', { detail: c.nick }));
    }));
  }
  function syncLive() {
    const want = !document.hidden && (!sheet.hidden || isFriend());
    clearTimeout(offTimer);
    if (want) { goOnline(db); attach(); }
    else offTimer = setTimeout(() => { detach(); goOffline(db); }, document.hidden ? 0 : 30000);
  }
  onSheet = open => { syncLive(); if (open) { refreshCounts(); nineCheck(); } };

  function enter(r) {
    if (r === room) return;
    leave(room);
    room = r;
    beat().then(refreshCounts);
    if (liveRoom) detach();
    syncLive();
  }

  const myDrink = () => { try { return (window.sultaState && window.sultaState().drink) || ''; } catch (e) { return ''; } };
  function send(text, k) {
    text = String(text || '').trim().slice(0, 100);
    if (!text) return false;
    if (Date.now() - lastSend < 1500) return false;
    lastSend = Date.now();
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
    const v = (prompt('채팅에서 쓸 이름 (12자까지)', nick) || '').trim().slice(0, 12);
    if (!v) return;
    nick = v; store.set('sulta-nick', nick);
    beat().then(refreshCounts);
  };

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
  window.addEventListener('sulta:friend', e => enter(e.detail ? 'f_' + e.detail : 'all'));
  form.querySelector('button').disabled = false;
  input.disabled = false;
  const code = window.sultaFriendCode && window.sultaFriendCode();
  enter(code ? 'f_' + code : 'all');
}
