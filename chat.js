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

  const countRoom = async r => {
    const d = await rest(`presence/${r}`, 'GET', undefined, `&orderBy=%22ts%22&startAt=${Date.now() - ACTIVE_MS}`);
    return d ? Object.keys(d).length : 0;
  };
  function label(n) {
    openBtn.textContent = isFriend() ? `친구 방 채팅 · ${n}명` : `채팅 · 지금 ${n}명`;
    who.textContent = isFriend() ? `친구 방 · 우리끼리만 보이는 채팅 · ${n}명 · 나는 ${nick}` : `모두의 술자리 · ${n}명 같이 있어 · 나는 ${nick}`;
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
  function line(m, mine) {
    if (hidden.includes(m.uid)) return;
    const li = document.createElement('li');
    if (mine) li.className = 'me';
    li.dataset.uid = m.uid;
    const b = document.createElement('b'); b.textContent = m.nick;
    const span = document.createElement('span'); span.textContent = clean(m.text);
    li.append(b, span);
    if (!mine) {
      const hide = document.createElement('button');
      hide.type = 'button'; hide.className = 'hide'; hide.textContent = '가리기';
      hide.onclick = () => {
        hidden.push(m.uid); store.set('sulta-hidden', JSON.stringify(hidden.slice(-200)));
        list.querySelectorAll(`li[data-uid="${CSS.escape(m.uid)}"]`).forEach(x => x.remove());
      };
      li.append(hide);
      li.onclick = e => { if (e.target !== hide) li.classList.toggle('open'); };
    }
    list.append(li);
    while (list.children.length > 60) list.firstChild.remove();
    list.scrollTop = list.scrollHeight;
  }
  function detach() { liveOff.forEach(f => f()); liveOff = []; liveRoom = null; }
  function attach() {
    if (liveRoom === room) return;
    detach(); list.innerHTML = '';
    liveRoom = room;
    const q = query(ref(db, `messages/${room}`), orderByChild('ts'), startAt(Date.now() - 86400000), limitToLast(40));
    liveOff.push(onChildAdded(q, s => { const m = s.val(); if (m && typeof m.text === 'string') line(m, m.uid === uid); }));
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
  onSheet = syncLive;

  function enter(r) {
    if (r === room) return;
    leave(room);
    room = r;
    beat().then(refreshCounts);
    if (liveRoom) detach();
    syncLive();
  }

  form.onsubmit = e => {
    e.preventDefault();
    const text = input.value.trim().slice(0, 100);
    if (!text) return;
    if (Date.now() - lastSend < 1500) return;
    lastSend = Date.now();
    rest(`messages/${room}`, 'POST', { uid, nick, text, ts: TS }).then(() => setTimeout(pollFloats, 600));
    input.value = '';
  };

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
