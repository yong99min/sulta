# 온라인 술타

못 마셔도 짠은 같이. 화면을 꾹 눌러 따르고, 같은 방 사람들과 짠 하는 온라인 술자리.

## 파일

| 파일 | 하는 일 |
|---|---|
| `index.html` | 메인 화면 (따르기, 짠, 마시기, 회오리, 장소 4곳, 소주/맥주/사이다) |
| `chat.js` | 실시간 채팅, 같이 짠, 접속자 수 (Firebase) |
| `firebase-config.js` | Firebase 설정값 붙여넣는 곳. 비워두면 채팅만 꺼지고 나머지는 정상 |
| `database.rules.json` | Firebase 보안 규칙 (콘솔에 붙여넣기) |
| `about.html`, `privacy.html` | 소개, 개인정보처리방침 (애드센스 심사에 필요) |
| `sounds/` | 잔 부딪히는 소리 (Kenney Impact Sounds, CC0) |
| `og.png`, 아이콘, `manifest.webmanifest` | 카톡 링크 미리보기, 홈 화면 추가용 |

## 집에서 할 일

### 1. 깃허브 저장소 만들기 (2분)
github.com → New repository → 이름 `sulta` → Public → Create.
만들고 Claude한테 "만들었어" 하면 파일 올리고 Pages까지 켜줌.
직접 할 거면: 이 폴더 안의 파일 전부 업로드 → Settings → Pages → Branch `main` / `(root)` → Save.

### 2. 도메인 연결 (10분)
1. 도메인 구매 (가비아, 후이즈, Cloudflare 등)
2. 도메인 회사 DNS 설정에 추가
   - `A` 레코드, 호스트 `@` → `185.199.108.153`, `185.199.109.153`, `185.199.110.153`, `185.199.111.153` (4개 다)
   - `CNAME` 레코드, 호스트 `www` → `yong99min.github.io`
3. 저장소 Settings → Pages → Custom domain에 도메인 입력 → Save → 몇 분 뒤 `Enforce HTTPS` 체크

### 3. 채팅 켜기, Firebase (15분)
1. console.firebase.google.com → 프로젝트 추가 (애널리틱스는 꺼도 됨)
2. 빌드 → Authentication → 시작하기 → 로그인 방법에서 **익명** 사용 설정
3. 빌드 → Realtime Database → 데이터베이스 만들기 → 위치 **싱가포르(asia-southeast1)** → 잠금 모드로 시작
4. Realtime Database → 규칙 탭 → `database.rules.json` 내용 전체 붙여넣기 → 게시
5. 프로젝트 설정(톱니) → 내 앱 → 웹(`</>`) 추가 → 나오는 `firebaseConfig` 값을 `firebase-config.js`에 붙여넣기
6. Authentication → 설정 → 승인된 도메인에 내 도메인 추가

### 4. 남은 칸 채우기
- `about.html`, `privacy.html`의 `CONTACT_EMAIL` → 문의받을 이메일로
- 도메인 정해지면 `index.html`의 `og:image`를 `https://내도메인/og.png`로 (카톡 미리보기 이미지가 확실히 뜸)

### 5. 광고 (사이트 열고 나서)
1. adsense.google.com 가입 → 사이트에 내 도메인 등록
2. 받은 `<script>` 한 줄을 `index.html`의 `[애드센스]` 주석 자리(head)에 붙여넣기
3. 승인 나면 광고 단위 만들어서 화면 아래 `광고 자리` div 안에 붙여넣기
4. 애드센스가 주는 `ads.txt` 내용을 사이트 맨 위 폴더에 `ads.txt` 파일로 올리기

광고 정책상 과음이나 원샷 대결을 부추기는 문구는 넣지 않기. 넣으면 광고가 덜 붙는다.

## 나중에
- 오래된 채팅 자동 정리 (지금은 화면에 최근 40개만 보이고 데이터는 쌓임)
- 따르는 소리, 병 따는 소리
- 장소 추가 (야구장, 캠핑, 기차 등)
