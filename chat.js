// 실시간 채팅 + 같이 짠 + 접속자 수 (Firebase Realtime Database, 익명 로그인)
import { firebaseConfig } from './firebase-config.js';

const $ = id => document.getElementById(id);
const openBtn = $('chatOpen'), sheet = $('chat'), list = $('chatList'), form = $('chatForm'), input = $('chatInput'), who = $('chatWho');

const ADJ = ['졸린', '퇴근한', '배고픈', '취한척하는', '야근한', '월요일의', '수줍은', '심심한', '조용한', '신난'];
const NOUN = ['너구리', '고양이', '오리', '감자', '두부', '수달', '펭귄', '만두', '곰', '참새'];
const BAD = ['시발', '씨발', 'ㅅㅂ', '병신', 'ㅂㅅ', '좆', '존나', '개새', 'fuck'];
const clean = t => BAD.reduce((s, w) => s.split(w).join('♡'.repeat(w.length)), t);

let nick;
try { nick = localStorage.getItem('sulta-nick'); } catch (e) {}
if (!nick) {
  nick = ADJ[Math.floor(Math.random() * ADJ.length)] + ' ' + NOUN[Math.floor(Math.random() * NOUN.length)];
  try { localStorage.setItem('sulta-nick', nick); } catch (e) {}
}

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
  const db_ = await import(base + 'firebase-database.js');
  const { getDatabase, ref, push, set, onValue, onChildAdded, query, limitToLast, orderByChild, startAt, onDisconnect, serverTimestamp, off } = db_;

  const app = initializeApp(firebaseConfig);
  const auth = getAuth(app);
  const db = getDatabase(app);
  await signInAnonymously(auth);
  const uid = await new Promise(res => onAuthStateChanged(auth, u => u && res(u.uid)));

  let room = document.documentElement.dataset.room || 'tent';
  let unsub = [];
  const joinedAt = Date.now();
  let lastSend = 0;

  function line(m, mine) {
    const li = document.createElement('li');
    if (mine) li.className = 'me';
    const b = document.createElement('b'); b.textContent = m.nick;
    const span = document.createElement('span'); span.textContent = clean(m.text);
    li.append(b, span);
    list.append(li);
    while (list.children.length > 60) list.firstChild.remove();
    list.scrollTop = list.scrollHeight;
  }

  function enter(r) {
    unsub.forEach(fn => fn()); unsub = [];
    list.innerHTML = '';
    room = r;
    // 접속자 표시
    const me = ref(db, `presence/${room}/${uid}`);
    set(me, { nick, ts: serverTimestamp() });
    onDisconnect(me).remove();
    const pres = ref(db, `presence/${room}`);
    const offPres = onValue(pres, snap => {
      const n = snap.size || 0;
      openBtn.textContent = `채팅 · 지금 ${n}명`;
      who.textContent = `${n}명 같이 있어 · 나는 ${nick}`;
    });
    // 최근 메시지
    const q = query(ref(db, `messages/${room}`), limitToLast(40));
    const offMsg = onChildAdded(q, s => { const m = s.val(); if (m && typeof m.text === 'string') line(m, m.uid === uid); });
    // 다른 사람 짠
    const cq = query(ref(db, `cheers/${room}`), orderByChild('ts'), startAt(joinedAt));
    const offCheer = onChildAdded(cq, s => {
      const c = s.val();
      if (c && c.uid !== uid) window.dispatchEvent(new CustomEvent('sulta:remote-cheer', { detail: c.nick }));
    });
    unsub.push(() => { set(me, null); off(pres); offMsg(); offCheer(); offPres(); });
  }

  form.onsubmit = e => {
    e.preventDefault();
    const text = input.value.trim().slice(0, 100);
    if (!text) return;
    if (Date.now() - lastSend < 1500) return;
    lastSend = Date.now();
    push(ref(db, `messages/${room}`), { uid, nick, text, ts: serverTimestamp() });
    input.value = '';
  };

  window.addEventListener('sulta:cheer', () => push(ref(db, `cheers/${room}`), { uid, nick, ts: serverTimestamp() }));
  window.addEventListener('sulta:room', e => enter(e.detail));
  form.querySelector('button').disabled = false;
  input.disabled = false;
  enter(room);
}
