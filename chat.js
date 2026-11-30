// 실시간 채팅 + 같이 짠 + 접속자 수 + 친구 방 (Firebase Realtime Database, 익명 로그인)
import { firebaseConfig } from './firebase-config.js';

const $ = id => document.getElementById(id);
const openBtn = $('chatOpen'), sheet = $('chat'), list = $('chatList'), form = $('chatForm'), input = $('chatInput'), who = $('chatWho');
const PUBLIC = ['tent', 'river', 'roof', 'alone'];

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

function openSheet(open) { sheet.hidden = !open; openBtn.setAttribute('aria-expanded', open); if (open) { input.focus({ preventScroll: true }); list.scrollTop = list.scrollHeight; } }
openBtn.onclick = () => openSheet(sheet.hidden);
$('chatClose').onclick = () => openSheet(false);

if (!firebaseConfig) {
  openBtn.textContent = '채팅은 곧 열려';
  openBtn.disabled = true;
} else {
  start().catch(err => {
    console.error(err);
    openBtn.textContent = '채팅 연결 안 됨';
  });
}

async function start() {
  const V = '10.12.2', base = `https://www.gstatic.com/firebasejs/${V}/`;
  const { initializeApp } = await import(base + 'firebase-app.js');
  const { getAuth, signInAnonymously, onAuthStateChanged } = await import(base + 'firebase-auth.js');
  const { getDatabase, ref, push, set, onValue, onChildAdded, query, limitToLast, orderByChild, startAt, onDisconnect, serverTimestamp } = await import(base + 'firebase-database.js');

  const app = initializeApp(firebaseConfig);
  const auth = getAuth(app);
  const db = getDatabase(app);
  await signInAnonymously(auth);
  const uid = await new Promise(res => onAuthStateChanged(auth, u => u && res(u.uid)));

  let room = null;
  let unsub = [];
  const joinedAt = Date.now();
  let lastSend = 0;
  const isFriend = () => room && room.startsWith('f_');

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

  function label(n) {
    openBtn.textContent = isFriend() ? `친구 방 채팅 · ${n}명` : `채팅 · 지금 ${n}명`;
    who.textContent = `${n}명 같이 있어 · 나는 ${nick}`;
  }

  function enter(r) {
    if (r === room) return;
    unsub.forEach(fn => fn()); unsub = [];
    list.innerHTML = '';
    room = r;
    const me = ref(db, `presence/${room}/${uid}`);
    set(me, { nick, ts: serverTimestamp() });
    onDisconnect(me).remove();
    const offPres = onValue(ref(db, `presence/${room}`), snap => label(snap.size || 0));
    // 최근 하루 치 메시지만
    const q = query(ref(db, `messages/${room}`), orderByChild('ts'), startAt(Date.now() - 86400000), limitToLast(40));
    const offMsg = onChildAdded(q, s => { const m = s.val(); if (m && typeof m.text === 'string') line(m, m.uid === uid); });
    const cq = query(ref(db, `cheers/${room}`), orderByChild('ts'), startAt(joinedAt));
    const offCheer = onChildAdded(cq, s => {
      const c = s.val();
      if (c && c.uid !== uid) window.dispatchEvent(new CustomEvent('sulta:remote-cheer', { detail: c.nick }));
    });
    unsub.push(() => { set(me, null); offMsg(); offCheer(); offPres(); });
  }

  // 공개 방 전체 접속자 수 (헤더에 표시)
  const counts = {};
  PUBLIC.forEach(r => onValue(ref(db, `presence/${r}`), snap => {
    counts[r] = snap.size || 0;
    const total = Object.values(counts).reduce((a, b) => a + b, 0);
    window.dispatchEvent(new CustomEvent('sulta:online', { detail: total }));
  }));

  form.onsubmit = e => {
    e.preventDefault();
    const text = input.value.trim().slice(0, 100);
    if (!text) return;
    if (Date.now() - lastSend < 1500) return;
    lastSend = Date.now();
    push(ref(db, `messages/${room}`), { uid, nick, text, ts: serverTimestamp() });
    input.value = '';
  };

  if ($('chatName')) $('chatName').onclick = () => {
    const v = (prompt('채팅에서 쓸 이름 (12자까지)', nick) || '').trim().slice(0, 12);
    if (!v) return;
    nick = v; store.set('sulta-nick', nick);
    set(ref(db, `presence/${room}/${uid}`), { nick, ts: serverTimestamp() });
  };

  window.addEventListener('sulta:cheer', () => push(ref(db, `cheers/${room}`), { uid, nick, ts: serverTimestamp() }));
  window.addEventListener('sulta:room', e => { if (!isFriend()) enter(e.detail); });
  window.addEventListener('sulta:friend', e => enter(e.detail ? 'f_' + e.detail : (document.documentElement.dataset.room || 'tent')));
  form.querySelector('button').disabled = false;
  input.disabled = false;
  const code = window.sultaFriendCode && window.sultaFriendCode();
  enter(code ? 'f_' + code : (document.documentElement.dataset.room || 'tent'));
}
