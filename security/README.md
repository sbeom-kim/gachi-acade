# 보안 규칙 적용 안내 (가치아케이드)

이 폴더에는 실제 코드가 읽고 쓰는 경로만 보고 만든 보안 규칙 초안이 들어 있습니다.

| 파일 | 대상 | 적용 방법 |
| --- | --- | --- |
| `../database.rules.json` | Firebase Realtime Database (프로젝트 `acadeio`) | Firebase 콘솔 > Realtime Database > 규칙 탭에 붙여넣기, 또는 `firebase deploy --only database` |
| `../firebase.json` | 위 규칙 파일을 CLI 로 배포하기 위한 설정 | 없음(선택). `firebase deploy --only database` 할 때만 사용 |
| `rls_profiles.sql` | Supabase `public.profiles`, `public.friends` | Supabase 대시보드 > SQL Editor |

---

## 1) Firebase RTDB — 지금 상태

- 앱은 **Firebase Auth 를 전혀 사용하지 않습니다.** (`firebase.js` 는 `initializeApp` + `getDatabase` 만 쓰고 `getAuth`/`signInAnonymously` 호출이 없음)
- 그래서 지금은 누구나 `https://acadeio-default-rtdb.firebaseio.com/` 에 인증 없이 접근할 수 있습니다.
  - 실제 확인: `/rooms.json?shallow=true`, `/online_users.json?shallow=true`, `/friend_requests.json?shallow=true` 모두 **HTTP 200** 으로 응답합니다.
- 즉 규칙이 사실상 "전체 공개" 상태이고, 이 규칙 파일로 바꾸면 **루트 일괄 읽기·쓰기와 `bug_reports` 읽기가 닫힙니다.**

### 이 규칙으로 닫히는 것

1. 루트(`/`) `read`/`write` 차단 → DB 전체를 한 번에 덤프하는 요청이 막힙니다.
2. `bug_reports` 읽기 차단. 앱은 이 경로를 쓰기만 하고 읽지 않습니다. (콘솔/관리자 SDK 는 규칙을 우회하므로 그대로 볼 수 있습니다)
   - 추가로 `"!data.exists()"` 조건으로 **새 문의 생성만** 허용 → 기존 접수 내용을 덮어쓰거나 지울 수 없습니다.
3. `friend_requests`, `friend_accepts`, `friend_removals`, `room_invites` 를 "경로별"로 열어, 목록 전체(`friend_requests.json`)를 긁는 요청은 막습니다.
4. 각 노드의 필드 타입·길이를 검증해 비정상 데이터(거대 문자열, 잘못된 타입) 삽입을 줄입니다.

### 이 규칙으로 닫히지 않는 것 (구조적 한계)

Firebase Auth 가 없으므로 **"누가 쓰는지"를 구분할 수 없습니다.** 그래서 아래는 그대로 남습니다.

- 친구 신청/초대/수락/삭제 알림 버킷: 닉네임(또는 유저키)만 알면 누구나 그 버킷을 읽고 쓸 수 있음.
  → 스팸 신청/초대 주입, 타인 버킷 내용 열람 가능. (내용 자체는 로비에 이미 공개되는 닉네임·아바타·레벨 수준)
- `rooms`: **어떤 클라이언트든** 45초 이상 하트비트가 끊긴 방을 `remove()` 로 지웁니다(유령 방 청소 로직). 이 기능이 살아 있어야 하므로 `rooms/$code` 쓰기를 열어 둘 수밖에 없고, 결과적으로 악의적인 클라이언트가 남의 방을 지울 수 있습니다.
- `online_users/{sessionKey}`: 접속자 키가 클라이언트가 만든 랜덤 문자열이라 "내 키"라는 보장이 없습니다. (다만 `presenceKey === 키` 는 검증)

### 근본 해결(다음 단계, 코드 수정 필요)

1. `firebase.js` 에서 `getAuth` + `signInAnonymously()` 로 익명 인증을 켜고, 접속자 키를 `auth.uid` 로 사용:
   ```json
   "online_users": { "$uid": { ".write": "$uid === auth.uid" } }
   ```
2. `rooms` 에 `hostUid` 를 저장하고, 수정/삭제는 `auth.uid === hostUid` 로 제한.
   → 단, 지금의 "유령 방 청소"는 Cloud Functions(또는 관리자 스크립트)로 옮겨야 합니다.
3. `friend_*` 버킷 키를 닉네임/PeerJS ID 대신 `auth.uid` 로.
4. 그때 비로소 "내 것만 읽고 쓰기" 규칙이 가능해집니다. (익명 인증은 사용자에게 로그인 화면이 보이지 않으므로 UX 변화 없음)

---

## 2) Supabase RLS — 핵심 요약

- `profiles` 의 **SELECT 는 비로그인 방문자에게도 열려 있어야 합니다.** 로비에서 상대 프로필 카드를 눌러 전적을 보는 기능이 `fetchUserStats()` 로 `profiles` 를 직접 조회하기 때문입니다.
- 그래서 RLS 는 **읽기 = 전체 공개, 쓰기 = 본인만** 으로 잡았습니다. 이렇게 하면 남의 닉네임·코인·전적을 조작하는 것은 막힙니다.
- 스크립트는 실행 시 `profiles`, `friends` 에 이미 걸려 있는 정책을 **모두 지우고** 아래 정책만 남깁니다. (기존 "전체 허용" 정책이 남아 있으면 제한이 무효가 되기 때문) 데이터는 지우지 않습니다.
- **email 컬럼은 RLS 로 숨길 수 없습니다.** (행 단위 정책이라 컬럼 단위 차단 불가)
  - 현재 상태: anon 키로 `select=email` 요청이 200 으로 통과합니다. 즉 지금은 누구나 `profiles` 의 이메일을 읽을 수 있습니다.
  - 해결: `rls_profiles.sql` 4단계(컬럼 권한 회수) + `js/supabase.js` 의 `loadProfile()` 에서 `.select('*')` → 공개 컬럼 목록으로 교체.
- **코인/레벨/경험치는 원래 클라이언트가 계산해 저장합니다.** (`addCoins()` 가 로컬 값 + 증감 후 `saveProfile`) 그래서 RLS 를 본인 전용으로 좁혀도 "내 코인을 마음대로 올리기"는 막지 못합니다. 이걸 막으려면 코인 지급을 RPC(security definer)로 옮기고 `coins`/`level`/`exp` 컬럼 UPDATE 권한을 회수해야 합니다. 지금은 범위에서 제외했습니다.

---

## 3) 적용 순서 (권장)

1. Firebase 콘솔 규칙 탭에 `database.rules.json` 내용을 붙여넣고 게시.
2. 게임 접속 → 로비 목록/접속자/방 만들기·입장/친구 신청·초대/버그 문의 접수 정상 동작 확인.
3. `security/rls_profiles.sql` 1~2단계 실행 → 로그인 후 닉네임 변경·코인 저장이 그대로 되는지 확인.
4. (선택) `select('*')` 교체 후 4단계(email 컬럼 권한 회수) 실행.
5. (선택) 트리거로 가입 즉시 profiles 행 생성.
