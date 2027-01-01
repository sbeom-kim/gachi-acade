# 보안 규칙 적용 안내 (가치아케이드)

이 폴더에는 가치아케이드의 Firebase Realtime Database 및 Supabase RLS 보안 규칙과 검증 쿼리가 정리되어 있습니다.

| 파일 | 대상 | 적용 방법 |
| --- | --- | --- |
| `../database.rules.json` | Firebase Realtime Database (프로젝트 `acadeio`) | Firebase 콘솔 > Authentication 익명 로그인 활성화 후 Realtime Database > 규칙 탭에 게시 또는 `firebase deploy --only database` |
| `../firebase.json` | 위 규칙 파일을 CLI로 배포하기 위한 설정 | 선택 (`firebase deploy --only database`) |
| `rls_profiles.sql` | Supabase `public.profiles`, `public.friends` | Supabase 대시보드 > SQL Editor |

---

## 1) Firebase RTDB — 익명 인증(`auth.uid`) 기반 소유자 검증

- `js/firebase.js`는 `getAuth` + `signInAnonymously()`로 사용자 조작 없이 익명 인증 세션을 자동 생성합니다.
- 방 생성(`rooms/$roomCode`) 시 `hostUid = auth.uid`, 접속자 등록(`online_users/$sessionKey`) 시 `ownerUid = auth.uid`를 기록합니다.
- `database.rules.json` 적용 전 **Firebase 콘솔 > Authentication > Sign-in method > 익명(Anonymous) 사용 설정**이 반드시 선행되어야 합니다.

### 이 규칙으로 보호되는 항목

1. **루트(`/`) 읽기·쓰기 차단** 및 미인증(`auth == null`) 요청 전체 차단.
2. **`rooms/$roomCode` 소유자 전용 쓰기·삭제**: 방을 생성한 호스트(`data.child('hostUid').val() === auth.uid`)만 방 정보를 수정하거나 삭제할 수 있습니다. (타 클라이언트가 남의 방을 덮어쓰거나 지울 수 없음)
3. **`online_users/$sessionKey` 소유자 전용 쓰기·삭제**: 본인의 `ownerUid === auth.uid`인 접속자 항목만 갱신·삭제할 수 있습니다.
4. **`bug_reports` 읽기 차단 및 생성 전용(`!data.exists()`)**: 접수된 문의를 외부에서 조회·변조·삭제할 수 없습니다.
5. **`friend_*`, `room_invites` 경로별 접근 제한 및 필드 검증**: 목록 전체 덤프를 막고, 클라이언트(`js/app.js`)에서도 보낸 신청 대조 및 발신자 키/ID 검증을 수행합니다.

---

## 2) Supabase RLS 및 `profiles.email` 컬럼 권한 회수

- `profiles` 행 단위 SELECT는 로비 상대 프로필 카드 전적 조회(`fetchUserStats()`)를 위해 `anon`, `authenticated`에 열려 있으며, INSERT/UPDATE는 `auth.uid() = id`로 본인 행만 허용합니다.
- `js/supabase.js`의 `loadProfile()`은 이미 `.select('*')` 대신 `email`을 제외한 명시적 공개 프로필 컬럼만 조회하며, `saveProfile()`에서도 `email`을 기록하지 않습니다.
- RLS는 행(row) 단위이므로 `email` 컬럼 보호는 `security/rls_profiles.sql` 4단계의 `revoke select (email)` 컬럼 권한 회수로 적용합니다.
- `rls_profiles.sql` 5단계의 점검 쿼리(`has_column_privilege`, `set role anon`)로 실제 차단 여부를 바로 확인할 수 있습니다.

---

## 3) 적용 순서 (운영자 수동 적용)

1. **Firebase Authentication**: 콘솔 > Authentication > Sign-in method에서 **익명(Anonymous)** 로그인을 활성화합니다.
2. **Firebase RTDB 규칙 배포**: `database.rules.json` 내용을 Realtime Database > 규칙 탭에 게시(또는 `firebase deploy --only database`)합니다.
3. **동작 확인**: 앱 접속 후 로비 방 목록, 방 만들기/나가기, 접속자 표시, 친구 신청/수락/삭제, 문의 접수가 정상 동작하는지 확인합니다.
4. **Supabase RLS 및 컬럼 권한 확인**: Supabase SQL Editor에서 `security/rls_profiles.sql`의 0단계(현황 조회) → 1~2단계(RLS 정책) → 4단계(`revoke select (email)`) → 5단계(검증 SQL)를 순서대로 실행합니다.
