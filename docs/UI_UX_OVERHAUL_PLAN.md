# 가치아케이드 (GachiArcade) v5.0 UI/UX 대격변 전체 기획서

> **문서 버전**: Plan v1.0 (구현 대상 버전: `v4.9.0` → `v5.0.0` Major 전면 개편)  
> **작성일**: 2026-12-30  
> **핵심 목표**: **AI 슬롭 완전 제거 · 토스(TDS) 수준의 명료함과 절제미 · 웹게임 플랫폼 고유의 즉각적 즐거움 · 데스크톱 / 모바일 UX 완전 분리 아키텍처**  
> **적용 범위**: `index.html`, `invite/index.html`, `css/*`, `js/ui-*`, `js/game-covers.js`, `js/app.js` UI 렌더 템플릿, `js/games/*.js` 인라인 UI, `assets/covers/*`, `favicon.svg`, `og-image*.svg`, `locales/*`, `README.md`

---

## 목차 (Table of Contents)

1. [프로젝트 비전 및 v4.x 실패 원인 포렌식 진단](#1-프로젝트-비전-및-v4x-실패-원인-포렌식-진단)
2. [AI 슬롭(AI Slop) 근절 선언 및 정량적 금지 규칙](#2-ai-슬롭ai-slop-근절-선언-및-정량적-금지-규칙)
3. [외부 레퍼런스 벤치마킹 (토스 + 10대 웹게임/플랫폼)](#3-외부-레퍼런스-벤치마킹-토스--10대-웹게임플랫폼)
4. [브랜드 정체성 및 v5.0 디자인 시스템 (Design Tokens)](#4-브랜드-정체성-및-v50-디자인-시스템-design-tokens)
5. [데스크톱 / 모바일 UI·UX 완전 분리 아키텍처](#5-데스크톱--모바일-uiux-완전-분리-아키텍처)
6. [정보 구조(IA) 및 핵심 사용자 여정(User Flows)](#6-정보-구조ia-및-핵심-사용자-여정user-flows)
7. [데스크톱(Desktop) UI/UX 상세 명세 (961px+)](#7-데스크톱desktop-uiux-상세-명세-961px)
8. [모바일(Mobile) UI/UX 상세 명세 (≤960px)](#8-모바일mobile-uiux-상세-명세-960px)
9. [기존 요소별 전면 교체 명세표 (Element-by-Element Before → After)](#9-기존-요소별-전면-교체-명세표-element-by-element-before--after)
10. [상점 코스메틱 66종 호환 및 시각 오염 방지 전략](#10-상점-코스메틱-66종-호환-및-시각-오염-방지-전략)
11. [20종 게임 인게임 UI 통일 및 개별 개편 감사표](#11-20종-게임-인게임-ui-통일-및-개별-개편-감사표)
12. [브랜드 에셋 · 파비콘 · OG 이미지 · 20종 커버 아트 디렉션](#12-브랜드-에셋--파비콘--og-이미지--20종-커버-아트-디렉션)
13. [마이크로카피 · 다국어(i18n) · 접근성(A11y) 기준](#13-마이크로카피--다국어i18n--접근성a11y-기준)
14. [단계별 실행 로드맵 (Phase 0 ~ Phase 8)](#14-단계별-실행-로드맵-phase-0--phase-8)
15. [검증 · QA 매트릭스 · 자동화 게이트 · 롤백 전략](#15-검증--qa-매트릭스--자동화-게이트--롤백-전략)
16. [착수 전 확정할 의사결정 사항 (Open Decisions)](#16-착수-전-확정할-의사결정-사항-open-decisions)

---

## 1. 프로젝트 비전 및 v4.x 실패 원인 포렌식 진단

### 1.1 핵심 한 문장 비전
> **"금융 앱처럼 군더더기 없이 단정하지만, 들어오자마자 친구와 판을 벌리고 싶어지는 웹게임 놀이터."**

토스(Toss)가 잘하는 것은 **"생각하지 않고 바로 누르게 만드는 명료한 위계와 여백, 예측 가능한 컴포넌트, 솔직한 한국어 문구"**다. 반면 금융 앱을 그대로 베끼면 웹게임 사이트가 차갑고 사무적으로 죽어 버린다. 반대로 흔한 웹게임 포털이나 AI 생성 UI는 **"원색 그라데이션, 네온 그림자, 둥글기 과잉, 배지·카드 중첩, 의미 없는 장식"**으로 눈이 피로해진다.

v5.0은 다음 **균형 공식(80 / 20 법칙)**으로 설계한다.

| 레이어 | 비중 | 지향 성격 | 담당 요소 |
|---|---:|---|---|
| **플랫폼 크롬 (Shell Chrome)** | 80% | **토스형 클린 유틸리티** | 배경/서피스, 헤더/탭바, 열린 방 리스트, 폼/모달, 설정, 친구, 상점 프레임, 타이포그래피, 버튼 상태 |
| **게임 보드·커버·캐릭터 (Play Layer)** | 20% | **촉각적 웹게임 개성** | 20종 게임 커버 아트, 실제 보드/화투/타일/3D 주사위/윷가락 질감, 24종 동물 아바타, 절제된 승리 연출과 사운드 |

---

### 1.2 현재 코드베이스 정량 스냅샷 (`v4.9.0` 기준)

실제 저장소 파일을 전수 스캔한 실측 수치다.

| 영역 | 파일 | 줄 수 / 용량 | 핵심 관측 사항 |
|---|---|---:|---|
| 메인 HTML | `index.html` | 약 1,044~1,050줄 / 69.8KB | 상단·하단 네비 공존, 숨김 호환 스텁 11개+, Changelog 하드코딩, `data-i18n` 단 5곳 |
| 초대 페이지 | `invite/index.html` | 127줄 / 5.0KB | `v3.12.0` 시절 스타일 유지, 인라인 `<style>` 분리됨 |
| 공통 토큰 CSS | `css/app-tokens.css` | 1,328줄 / 70.9KB | 헤더 주석은 아직 `v4.0.0 Warm Tabletop`, 실색상은 `v4.8` 그린, `!important` 31개, `box-shadow`/`999px` 58건 |
| 데스크톱 CSS | `css/app-desktop.css` | 219줄 / 7.9KB | `position: fixed` 좌/우 268px 고정 카드 + 중앙 `padding: 20px 308px` 하드코딩, `!important` 5개 |
| 모바일 CSS | `css/app-mobile.css` | 173줄 / 8.6KB | PC HTML DOM을 `order: -1`·`position: fixed`로 억지 재배치, `!important` 3개 |
| 코스메틱 CSS | `css/cosmetics.css` | 1,094~1,101줄 / 47.6KB | `!important` **270개**, 그림자/그라데이션/알약 79건, 레거시 `style.css` 추출 흔적 다수 |
| 아바타 CSS | `css/avatars.css` | 94줄 / 34.5KB | 24종 단색 실루엣 SVG 내장/참조 |
| 게임 보드 CSS | `css/game-boards.css` | 2,004줄 / 47.8KB | 윷놀이·요트·장기·알까기 4종, `!important` 60개, 그림자/그라데이션/알약 78건 |
| 게임 CSS (지연 로드) | `css/games.css` | 9,081줄 / 217.4KB | `js/app.js:9` (`GAMES_CSS_URL`) 동적 로드, 그림자/그라데이션/블러/알약/`!important` **525건** |
| 메인 컨트롤러 | `js/app.js` | 10,451줄 / 420.1KB | DOM 생성·비즈니스 로직·P2P·상점·설정·렌더가 단일 IIFE에 결합 |
| UI 라우터 | `js/ui-router.js` | 474~476줄 / 18.7KB | `MutationObserver` 3중으로 DOM 사후 패치(방 카드 커버 삽입, 대기실 타이틀 감시, 게임 피커 상태 복제) |
| 커버 메타 | `js/game-covers.js` | 81줄 / 6.3KB | 19종 SVG + `seotda` HTML 복합 씬(특수 예외) |
| 다국어 엔진 | `js/i18n.js` | 859줄 / 84.3KB | 텍스트 노드 자동 치환(`RAW_TEXT_MAP`) 의존 — UI 문구 변경 시 번역 누락 위험 매우 큼 |
| 게임 모듈 | `js/games/*.js` | 23개 파일 (실제 게임 20종 + 3D 2종 + **미사용 `yacht_recovered.js`**) | `catchmind.js`(49건), `janggi.js`(12건), `twentyq.js`(11건), `alkkagi.js`(8건) 등 인라인 스타일 산재 |
| 그래픽 에셋 | `assets/` | 아바타 24, 커버 SVG 19, 화투 21, 장기 14쌍 | `favicon.svg`에 24px 검정 네오브루탈 테두리 잔존, `assets/covers/*.svg` 스타일/디테일 불균일 |
| 상점 아이템 | `js/app.js` 정의 | 총 **66종** | 닉네임 11 · 프로필 카드 26 · 말풍선 8 · 아바타 테두리 14 · 승리 세레머니 7 |
| 외부 CDN 의존 | `index.html` | Pretendard, FontAwesome 6.5.1(61회), Twemoji(8회), PeerJS, Supabase, Firebase, Three.js, chess.js | 아이콘 톤이 FA Solid/Regular/Twemoji/커스텀 SVG로 4중 혼재 |

---

### 1.3 `v4.0.0 → v4.9.0`이 반복적으로 꼬였던 8대 구조적 원인

`index.html` 업데이트 내역과 실제 코드를 대조하면, v4.x는 **뼈대는 놔두고 피부만 9번 덧칠한 상태**다.

1. **진짜 분리가 아닌 "CSS 억지 재배치" 구조**
   - `index.html` 하나에 데스크톱 DOM과 모바일 DOM이 뒤엉켜 있고, `app-mobile.css`에서 `order: -1`, `display: contents`, `grid-column: 1 / 3`으로 억지로 순서를 뒤집는다.
   - 그 결과 `v4.7.1`(모바일 프로필 폭 깨짐), `v4.9.0`(게임 선택 창 중앙 정렬 깨짐)처럼 한쪽을 고치면 다른 쪽이 틀어지는 회귀가 반복됐다.
2. **UI 상태 동기화를 `MutationObserver`에 의존**
   - `js/ui-router.js`가 `app.js`가 만든 `.lobby-room-card`를 뒤에서 감시해 `.lrc-cover-strip`과 `.seat-dots`를 끼워 넣고, `#room-game-grid`의 클래스를 감시해 `#rqs-strip`에 복제한다.
   - 결과: 렌더링 순간 **레이아웃 시프트(CLS)**, 중복 DOM 이벤트, 상태 불일치(관전·진행중·인원 제한), 디버깅 난이도 폭발.
3. **고정 좌표(`position: fixed`) 기반 3존 인게임/대기실 레이아웃**
   - `app-desktop.css`에서 `#room-players-card`, `.room-chat-panel`, `.game-players-box`, `.game-chat-panel`이 전부 `position: fixed; top: calc(50% + 26px); width: 268px`이고 중앙은 `padding: 20px 308px`로 눈대중 오프셋 처리되어 있다.
   - 창 높이가 낮아지거나(예: 1366×768, 노트북 분할 화면) 사이드 패널 폭이 바뀔 때, 중앙 게임판과 좌우 패널이 독립적으로 굴러가며 **여백 불균형·스크롤 중첩·고정 바 겹침**이 발생한다.
4. **디자인 토큰 계층 붕괴 & 이름-실제값 불일치**
   - `--green` 변수가 "포인트 색상" 전체를 뜻해서, 사용자가 오션 블루를 고르면 `--green` 값이 `#3182f6`가 된다! (semantic token 부재)
   - `app-tokens.css`에 `[class*="pcard-theme-"]` 선언이 804~805행과 1038~1039행에 **중복·충돌**(`rgba(0,0,0,0.08)` vs `rgba(15,23,42,0.12)`).
   - `app-tokens.css` 헤더 주석은 `Warm Tabletop`, `index.html` 주석은 `공방 중심`, UI 텍스트는 `로비`, `README.md`는 `v1.11.4`, `favicon.svg`는 에메랄드 `#10b981` + 24px 검정 잉크선, 기본 액센트는 `#169a5a`, `ACCENT_PRESETS.purple` 이름은 JS에서 `'네온 바이올렛'`·HTML `title`에서 `'바이올렛'`.
5. **죽은 코드·호환 스텁 누적**
   - `index.html` 내 `.compat-stubs`/`.compat-hidden` 요소 다수(`#btn-change-nickname`, `#tab-mobile-room-list`, `#tab-mobile-shop`, `#btn-close-shop`, `#btn-mobile-room-action`, `#btn-mobile-lobby-chat`, `#btn-back-to-room-list`, `#btn-back-from-profile`, `#btn-close-profile`, `#btn-lobby-mobile-chat-toggle`, `#btn-room-mobile-chat-toggle`, `#btn-mobile-chat-toggle`, `#game-room-code`, `#mobile-lobby-chat-badge`).
   - `.room-ticket`/`.rooms-ticket-strip`/`.rt-*`, `.cover-img-pair`/`.cover-hwatu-pair` 등 미사용 CSS 블록 잔존.
   - `js/games/yacht_recovered.js` (27.5KB) 미사용 파일 잔존.
6. **코스메틱과 플랫폼 크롬의 무제한 충돌**
   - `cosmetics.css`의 `!important` 270개가 로비 카드·대기실 좌석·인게임 사이드바 배경을 직접 덮어쓴다.
   - 특히 **상점 미리보기 버그**: `app-tokens.css:736`이 `.shop-color-preview-text.nickname-rainbow`에 **그라데이션 텍스트 + `animation: none`**을 걸어두었으나, 실제 장착되는 `cosmetics.css:4`는 **단색 점멸 순환 `rainbowTextPop 4s steps(1)`**을 사용한다. 즉, **상점에서 본 상품과 실제 장착 결과가 다르다.**
   - `home-profile-card`에서 26개 프로필 카드 중 17개를 일일이 `:not(.pcard-theme-...)` 체인으로 예외 처리하는 취약한 CSS(10줄 이상 `:not` 연쇄).
7. **커버 아트 & 아이콘 4중 혼재로 인한 조잡함**
   - 19개 SVG 커버는 서로 명도·스트로크 두께·그림자 방식이 제각각(`gomoku.svg`는 딱딱한 검정 테두리 2px + 가짜 드롭섀도우 원, `yacht.svg`는 플랫 주사위, `catchmind.svg`는 흰 보드 위 두꺼운 6px 선화), `seotda`는 유일하게 실제 화투 SVG를 CSS `position: absolute` + `!important`로 겹친 합성 씬.
   - 아이콘이 **FontAwesome Solid**, **FontAwesome Regular**, **Twemoji CDN 이미지**, **커스텀 동물 SVG**, **텍스트 기호/괄호**로 뒤섞여 시각 밀도가 일정하지 않다.
8. **인게임 20종의 UX 편차 & 인라인 스타일**
   - `catchmind.js`(49건), `janggi.js`(12건), `twentyq.js`(11건), `alkkagi.js`(8건) 등 게임 모듈이 직접 인라인 CSS·하드코딩 색상·`border-radius: 999px`를 주입한다.
   - 모바일에서 일부 게임은 가로가 잘리거나, 상단 고정 참가자 알약(`.game-players-box`)과 게임 자체 헤더가 중복으로 화면 세로를 120px 이상 잡아먹는다.

---

## 2. AI 슬롭(AI Slop) 근절 선언 및 정량적 금지 규칙

### 2.1 웹 디자인에서 "AI 슬롭"이란 무엇인가

LLM과 범용 컴포넌트 템플릿이 기본값으로 쏟아내는 **통계적 평균 UI**의 징후는 명확하다. 가치아케이드 v5.0은 아래 패턴을 **시각적·구조적 금지 항목(Hard Ban)**으로 지정한다.

| 분류 | AI 슬롭 전형 (절대 금지) | 현재 가치아케이드 내 실제 잔존 흔적 | v5.0 대체 원칙 |
|---|---|---|---|
| **색상/조명** | 보라→시안 네온 그라데이션, 배경 블러 오브(`blur-3xl`), 유색 드롭섀도우 글로우 | `ACCENT_PRESETS.purple`("네온 바이올렛"), `seotda-scene` radial vignette, `tier-rainbow` 애니메이션 배지, 레거시 `games.css` 그라데이션 다수 | **평면 단색 서피스 + 3단계 뉴트럴 계층 + 단일 브랜드 액센트** (그라데이션은 화투/보드 실물 질감·특수 코스메틱 내부에만 격리) |
| **재질/깊이** | 글래스모피즘 남발(`backdrop-filter: blur` + 흰 반투명 테두리), 카드 위 카드 중첩(box-in-box-in-box) | `home-profile-card` → `rail-action-panel`, `lobby-shop-card` → `shop-item-card` → `shop-card-preview`, `game-picker-modal` → `room-game-btn` → `rgb-cover` | **서피스 중첩 최대 1단**. 배경(`--surface-canvas`) 위 카드(`--surface-card`) 또는 구분선(`border-bottom`)만 사용 |
| **형태/라운딩** | 모든 요소에 `999px` 알약 또는 과도한 `rounded-3xl`, 네오브루탈 검정 테두리 + 하드 그림자 | `app-tokens.css`+`game-boards.css`+`cosmetics.css`에 `999px` 수십 건, `favicon.svg` 24px 검정 테두리, `.gsp-tag`/`.ready-badge`/`.version-pill`/`.profile-mini-coin` 등 알약 과잉 | **위계 기반 라운딩 문법 고정**: 컨트롤 `8px`, 썸네일 `10px`, 카드/행 컨테이너 `14px`, 시트/모달 `20px`, 아바타·원형 아이콘·상태 점·스위치만 `9999px` |
| **레이아웃** | 모든 섹션이 동일한 3열/4열 흰색 카드 + 아이콘 + 볼드 제목 + 2줄 설명, 거대한 빈 상태 박스 | `shop-items-grid` 획일 카드, `lobby-empty` 과거 거대 박스, 상점·친구·설정의 과도한 아이콘 접두사 | **데이터 밀도에 맞는 표현 선택**: 방 목록=서버 행(ListRow), 게임=프레임리스 썸네일, 설정=Toss형 좌우 분할 행, 친구=컴팩트 로스터 |
| **배지/칩 공해** | 작은 카드 위에 `🔥 HOT`, `✨ NEW`, `2인`, `대기 중`, `공개`, `방장` 등 배지 4~5개 동시 부착 | `.lobby-room-card` 1행에 `#코드` + `게임명` + `비밀방` + `대기 중` + `좌석 점` + `인원수`가 한꺼번에 나열 | **한 행/타일당 상태 신호 최대 2개**. 중복 정보 삭제(예: 좌석 점 `●●○○`가 있으면 `2/4`는 텍스트 1곳으로 통합) |
| **카피/문구** | 공허한 SaaS/AI 미사여구 ("즐거움을 연결하세요", "차세대 실시간 멀티플레이 경험", "자유롭게 대화해보세요!") | `로비 전체 채팅방입니다.`, `게임 중 실시간 대화를 나눠보세요.`, `Tip - 방 코드를 눌러 초대 링크를 복사할 수 있습니다.`, `모든 참가자가 준비해야 시작할 수 있습니다.` | **토스형 짧은 행동/상태 문구**. 자명한 설명은 삭제하고, 꼭 필요한 1줄만 해요체/명사형으로 통일 |
| **애니메이션** | 모든 hover에 `translateY(-4px) scale(1.03)`, 의미 없는 bounce/pulse/glow 무한 루프 | `.waiting-dots`, `.emojiPopBounce` 과장 회전, `rainbowTextPop` 점멸, `btn-emoji:hover scale(1.06)` | **기능적 150~220ms 모션만 허용**. 누름(`active` scale `0.97`), 전환(slide/fade), 게임 턴/결과 피드백만 사용. `prefers-reduced-motion` 완전 존중 |
| **CSS/엔지니어링** | `!important` 도배, 인라인 `style="..."` 하드코딩, 죽은 주석/스타일 방치 | `cosmetics.css` `!important` 270개, `games.css` 525건, `catchmind.js` 인라인 49건, `compat-stubs` | **플랫폼 CSS에서 `!important`는 `.hidden` 등 유틸리티 제외 0개 목표**, 인라인 스타일은 동적 좌표·색상 변수만 허용 |

### 2.2 Anti-Slop 자동 검증 게이트 (CI / 로컬 체크리스트용)

v5.0 PR/패치 완료 전 아래 조건을 PowerShell/스크립트로 검사해 통과해야 한다.

```text
[플랫폼 CSS: tokens.css / components.css / shell-desktop.css / shell-mobile.css]
- !important 사용: 유틸리티(.hidden, [hidden], .sr-only) 외 0건
- backdrop-filter 사용: 0건 (불필요한 글래스모피즘 차단; 예외 필요 시 문서 승인)
- linear-gradient / radial-gradient / conic-gradient 사용: 0건 (코어 크롬 한정; 게임 보드/코스메틱 별도 파일 격리)
- box-shadow 컬러 글로우(rgb 값이 neutral 외 색상): 0건
- border-radius: 999px 사용: 허용 화이트리스트(.avatar, .switch-track, .status-dot, .icon-circle, .badge-dot, .toast) 외 0건
- 네오브루탈 검정 테두리(#111111, #09090b, 2px+ solid black): 0건
- 하드코딩 hex 색상 (tokens.css 정의 영역 외): 0건
- font-size < 11px: 0건 (가독성 하한선 — 현재 0.52rem ≈ 8.3px 레벨 배지 제거!)
```

---

## 3. 외부 레퍼런스 벤치마킹 (토스 + 10대 웹게임/플랫폼)

### 3.1 핵심 11개 벤치마크 비교 매트릭스

| 서비스 / 시스템 | 핵심 철학 | 데스크톱에서 가져올 점 (Adopt) | 모바일에서 가져올 점 (Adopt) | 버려야 할 점 (Reject) |
|---|---|---|---|---|
| **토스 (Toss / TDS)** | Calm & Clear, 마찰 0, 단일 CTA, 명확한 타이포 계층 | 정교한 뉴트럴 명도 단계, `ListRow` 패턴, 4/8px 엄격한 여백 리듬, `tabular-nums`, 절제된 1액센트 | **하단 고정 단일 CTA(Bottom CTA)**, 360~420px 기준 일관 스케일, Safe Area 고정, 넉넉한 터치 타깃(44~48px), 간결한 문구 | 금융 앱 특유의 무표정함·진지함(놀이/흥분감 부족), 지나치게 긴 세로 스크롤 온보딩 |
| **Poki** | 웹게임의 Netflix, 즉각 몰입 | 깔끔한 밝은 캔버스, **텍스트 최소화된 썸네일 중심 탐색**, 클릭 즉시 플레이 진입 | 큰 터치 타깃, 앱형 하단 내비게이션, 풀스크린 몰입 전환, 과감한 상단 여백 정리 | 광고 배너 과밀, 연령대 낮은 만화 톤, 멀티플레이 방/친구 시스템 부재 |
| **CrazyGames** | 웹게임의 Steam, 데이터 기반 허브 | **좌측/상단 명확한 탐색 구조**, 카테고리 즉시 필터, 친구·멀티 상태 노출, 다크 모드 완성도 | 상단 스크롤 카테고리 필, 반응형 카드 비율 유지 | 썸네일 위 과도한 배지·평점·태그, 높은 UI 밀도, 다크 모드 일변도 |
| **Itch.io** | 인디 창작자 디렉터리 | **태그/장르 패싯 필터의 명쾌함**, 게임별 개성 있는 커버 아트 존중 | — | 텍스트 과다, 모바일 플레이 마찰, 통일감 없는 개별 게임 페이지 |
| **Board Game Arena** | 보드게임 테이블 플랫폼 | **방=테이블 개념**(좌석·준비·게임 옵션·관전·채팅의 정돈된 동시 노출) | 턴제 게임에서의 단계별 포커스 | 복잡한 설정 폼, 좁은 모바일에서 핀치줌 강요, 구식 포털 외관 |
| **Lichess** | 초경량·무군더더기 Zen 대국 | **인게임 극한 단순화**(보드 정중앙 + 최소 크롬), 초고속 로딩, 투명한 오픈 방 리스트 | 벡터 기반 또렷한 기물/보드 스케일링, 앱과 동일한 반응형 웹 쾌적함 | 초보자에게 차갑고 텍스트 중심인 로비, 파티게임 감성 부족 |
| **Chess.com** | 상업적 완성도·사회적 흐름 | **우측 친구·채팅 연동**, 1클릭 "친구와 플레이" 초대 링크·팝업 흐름 | 세로 스택(상대 정보 → 보드 → 내 정보) 완벽한 뷰포트 맞춤 | 무료 유저 대상 배너/업셀 과다, 무거운 번들 |
| **Puzzmo** | 신문 퍼즐의 에디토리얼 재해석 | **종이/인쇄물 같은 차분한 색감·타이포 중심 위계**, 여백이 만들어내는 프리미엄 감각 | 하루 한 판처럼 가볍고 정갈한 카드 1장 포커스 | 클래식 퍼즐 외 실시간 8인 파티 대응 구조 부재 |
| **Papergames.io** | 무설치 링크 즉시 대전 | **URL 1클릭 방 생성/입장**, 미니멀 보드 + 가벼운 인게임 이모지/채팅 | 단순한 단색 아이콘과 빠른 턴 피드백 | 그래픽이 지나치게 단조로워 오래 머무는 수집/커스터마이징 재미 약함 |
| **JKLM.fun** | 고에너지 실시간 파티룸 | **대기실↔관전↔참가 전환이 매끄러움**, 타이머·턴 오디오/시각 피드백, 인원수에 따른 유연한 그리드 | 큰 입력 영역, 명확한 내 턴 신호 | 레트로 네온 과장(토스 깔끔함과 상충) |
| **Discord Activities** | 채팅/음성 속 내장형 게임 | **사이드바/분할 화면에서도 깨지지 않는 모듈형 보드**, 기존 소셜 프로필의 자연스러운 통합 | 바텀시트 채팅 오버레이, 화면 가리지 않는 미니 플레이어 리스트 | 호스트 앱 UI 종속(독립 웹사이트 브랜딩 약화) |

### 3.2 가치아케이드 v5.0에 적용할 7대 핵심 합성 원칙

1. **"로그인 없이 3초 안에 판 열기" (Papergames + Toss)**
   - 랜딩하자마자 거대한 홍보 히어로 배너 없이, 바로 **열린 방 / 빠른 시작 / 인기 게임 커버**가 첫 화면(Above the fold)에 보인다.
2. **"목록은 Toss ListRow, 게임은 Poki Tile" (Toss + Poki)**
   - 방 목록·친구 목록·설정·전적은 **Toss형 ListRow**(명확한 구분선, 여백, 1줄 제목+1줄 메타, 우측 단일 액션).
   - 20종 게임 탐색은 **Poki형 프레임리스 16:10 커버 타일**(흰 박스 테두리 제거, 커버 자체가 그래픽, 아래는 제목 + 인원만).
3. **"대기실은 BGA 테이블, 인게임은 Lichess Zen" (BGA + Lichess)**
   - 대기실에서는 게임 커버·룰 옵션·좌석·준비/시작·관전·채팅이 한눈에 파악된다.
   - 게임이 시작되는 순간 불필요한 배너/광고/장식이 사라지고 **보드/캔버스에 전체 뷰포트의 75~85%를 내어준다.**
4. **"데스크톱은 공간 분할(Docked Layout), 모바일은 계층 전환(Sheet & Bar)" (Chess.com + Toss)**
   - 데스크톱: 고정좌표(`position: fixed`)를 전폐하고 CSS Grid 기반 **도킹(Docked) 워크스페이스**. 좌측 슬림 사이드 레일(또는 상단 1줄) + 중앙 캔버스 + 우측 도킹 채팅/참가자 패널.
   - 모바일: **하단 4탭(로비/게임/상점/친구) + 하단 고정 CTA + 네이티브형 바텀시트**(채팅·게임변경·방만들기·프로필·설정).
5. **"상태는 말보다 구조로 전달한다" (Toss + Puzzmo)**
   - "방장만 변경 가능", "로비 전체 채팅방입니다", "모든 참가자가 준비해야 시작할 수 있습니다" 같은 설명 문구를 지운다. 대신 버튼 비활성·레이블 변화(`2명 중 1명 준비됨` / `게임 시작`), 시각적 좌석 표시(`●○`)로 상태를 즉시 이해시킨다.
6. **"색은 절제하고, 질감은 게임 안에만 둔다" (Puzzmo + Toss)**
   - 플랫폼 크롬은 **중립 쿨/뉴트럴 회색조 1세트 + 단일 브랜드 액센트 1개 + 시맨틱(빨강/노랑/파랑/초록)**.
   - 윷놀이 한지, 섯다 녹색 모포, 체스 올리브/크림, 오목 원목, 요트 다이스 3D 재질의 개성은 오히려 지금보다 더 선명하게 살아난다.
7. **"모바일은 엄지 영역(Thumb Zone) 법칙 절대 준수" (Toss + Poki)**
   - 모바일에서 한 손으로 가장 많이 누르는 핵심 행동(`방 만들기`, `입장`, `준비하기`, `게임 시작`, `저장`, `채팅 전송`, 탭 전환)은 전부 화면 **하단 1/3(엄지 반경)**에 배치한다.

---

## 4. 브랜드 정체성 및 v5.0 디자인 시스템 (Design Tokens)

### 4.1 브랜드 포지셔닝 & 컬러 전략 (핵심 전환!)

**권장 기본 브랜드 컬러 결정 (Open Decision #1에서 최종 확정 예정)**

| 후보 | 메인 hex | 장점 | 단점 |
|---|---|---|---|
| **A안 (권장): 아케이드 에메랄드 리파인** | Light `#00A86B` / Dark `#26C485` | 기존 가치아케이드 정체성·파비콘(`#10b981`)·`v4.8` 그린 연속성 유지, **토스 블루(`#3182f6`)와 겹치지 않는 독자적 브랜드 인상**, 눈의 피로가 낮고 보드게임 펠트/초록 테이블과 조화 | 너무 차분하면 "금융/환경 앱"처럼 보일 수 있어 커버 아트 채도로 균형 필요 |
| **B안: 토스 블루 클린** | Light `#3182F6` / Dark `#4B93FA` | 토스급 즉각적 신뢰감과 익숙한 인터랙션 인지 | **AI 생성 기본 블루/토스 클론 느낌**이 강함, 기존 파비콘(그린)과 충돌, 게임 사이트 개성 감소 |
| **C안: 코랄/버밀리온 아케이드** | Light `#E5484D` / Dark `#FF6369` | Nintendo/아케이드의 강렬한 놀이 에너지 | 에러/패배/위험(Red) 시맨틱 컬러와 충돌, 장시간 플레이 시 피로 |

> **기획안 기본 채택**: **A안 (`#00A86B` 리파인 에메랄드)**을 기본으로 설계하되, **CSS 변수를 `--brand-*` 시맨틱 이름으로 전면 개명**하여 설정의 포인트 색상 변경(6종 → 정제 4종 권장)도 구조적으로 깨끗하게 동작하도록 만든다. (기존 `--green`에 블루/퍼플을 덮어쓰던 기형 구조 폐기!)

### 4.2 시맨틱 컬러 토큰 전체 명세 (`css/tokens.css`)

```css
/* =====================================================================
   GachiArcade v5.0 — Semantic Design Tokens (Single Source of Truth)
   No raw hex outside this file. Contrast target: WCAG AA >= 4.5:1
   ===================================================================== */

:root {
  /* 1. Surfaces (Toss-like subtle grey canvas + crisp white layer) */
  --surface-canvas:       #f4f5f7;   /* 전체 앱 바탕 (눈부심 없는 쿨 뉴트럴) */
  --surface-card:         #ffffff;   /* 주 컨테이너 / 리스트 / 패널 / 모달 */
  --surface-subtle:       #f2f4f6;   /* 입력 필드 / 보조 칩 / 호버 전 내부 영역 */
  --surface-hover:        #e8ebee;   /* 인터랙션 hover */
  --surface-pressed:      #dce0e5;   /* 인터랙션 active */
  --surface-elevated:     #ffffff;   /* 드롭다운 / 바텀시트 / 팝오버 */
  --surface-scrim:        rgba(25, 31, 40, 0.44);

  /* 2. Borders / Dividers (Hairline 1px only) */
  --border-subtle:        #e5e8eb;   /* 리스트 행 구분선, 섹션 디바이더 */
  --border-default:       #d1d6db;   /* 인풋/아웃라인 버튼 기본 */
  --border-strong:        #b0b8c1;   /* 포커스/선택 강조 */

  /* 3. Ink Typography (TDS-calibrated grey ramp) */
  --text-primary:         #191f28;   /* 헤딩, 핵심 숫자, 본문 제목 */
  --text-secondary:       #4e5968;   /* 본문 설명, 버튼 보조 텍스트 */
  --text-tertiary:        #6b7684;   /* 메타 정보, 타임스탬프 (4.6:1 on white) */
  --text-disabled:        #b0b8c1;   /* 비활성 텍스트 */
  --text-inverse:         #ffffff;   /* 브랜드/다크 버튼 위 텍스트 */

  /* 4. Brand Accent (Default: Emerald — overridden by [data-accent]) */
  --brand-solid:          #00a86b;
  --brand-hover:          #008f5a;
  --brand-pressed:        #007a4d;
  --brand-text:           #008052;   /* 흰 배경 위 WCAG AA 4.9:1 확보 */
  --brand-soft:           #e8f7f1;   /* 선택된 행/배지/포커스 링 배경 */
  --brand-soft-hover:     #d2efe4;
  --brand-ring:           rgba(0, 168, 107, 0.28);

  /* 5. Semantic Status (Strictly meaningful, never decorative) */
  --status-live:          #e5484d;   /* 진행 중 / 강퇴 / 패배 / 에러 */
  --status-live-soft:     #feeceb;
  --status-warn:          #d97706;   /* 비밀방 자물쇠 / 코인 / 주의 */
  --status-warn-soft:     #fef3c7;
  --status-info:          #1b64da;   /* 관전 / 승리(파랑 대비) / 안내 */
  --status-info-soft:     #e8f1fd;
  --status-ok:            #008052;   /* 준비 완료 / 온라인 / 성공 */
  --status-ok-soft:       #e8f7f1;

  /* 6. Coin / Reward (Distinct from Brand) */
  --coin-fg:              #92400e;
  --coin-icon:            #f59e0b;
  --coin-soft:            #fef3c7;

  /* 7. Radius Grammar (Strict Hierarchy) */
  --radius-control:       8px;       /* 작은 버튼, 인풋, 태그, 게임 썸네일 내부 */
  --radius-media:         10px;      /* 게임 커버 타일(16:10), 방 썸네일 */
  --radius-card:          14px;      /* 섹션 카드, 리스트 컨테이너, 대화 입력창 */
  --radius-panel:         16px;      /* 사이드 패널, 데스크톱 모달 */
  --radius-sheet:         22px;      /* 모바일 바텀시트 상단 모서리 */
  --radius-round:         9999px;    /* 아바타, 원형 아이콘버튼, 토글, 상태 점, 토스트 한정 */

  /* 8. Elevation (Minimalist — Neutral Shadows Only) */
  --shadow-none:          none;
  --shadow-card:          0 1px 2px rgba(25, 31, 40, 0.04);
  --shadow-floating:      0 8px 24px rgba(25, 31, 40, 0.10);
  --shadow-modal:         0 20px 48px rgba(25, 31, 40, 0.18);

  /* 9. Spacing Scale (4px base, 8px rhythm) */
  --sp-1: 4px;   --sp-2: 8px;   --sp-3: 12px;  --sp-4: 16px;
  --sp-5: 20px;  --sp-6: 24px;  --sp-7: 28px;  --sp-8: 32px;
  --sp-10: 40px; --sp-12: 48px;

  /* 10. Motion (Functional Only) */
  --ease-standard:        cubic-bezier(0.22, 1, 0.36, 1);
  --dur-fast:             120ms;
  --dur-base:             180ms;
  --dur-sheet:            240ms;

  /* 11. Z-Index Scale (Documented, zero 9999 guessing) */
  --z-base:               0;
  --z-sticky:             20;
  --z-nav:                40;
  --z-popover:            60;
  --z-backdrop:           80;
  --z-sheet:              90;
  --z-modal:              100;
  --z-invite:             120;
  --z-toast:              140;
  --z-victory-fx:         110;

  /* 12. Layout Metrics */
  --pc-topbar-h:          56px;
  --pc-sidebar-w:         220px;
  --pc-chat-w:            320px;
  --pc-room-rail-w:       276px;
  --mob-topbar-h:         52px;
  --mob-tabbar-h:         60px;
  --sat: env(safe-area-inset-top, 0px);
  --sab: env(safe-area-inset-bottom, 0px);
  --sal: env(safe-area-inset-left, 0px);
  --sar: env(safe-area-inset-right, 0px);

  /* 13. Font Family */
  --font-sans: 'Pretendard Variable', 'Pretendard', -apple-system, BlinkMacSystemFont,
               'Apple SD Gothic Neo', 'Noto Sans KR', 'Segoe UI', sans-serif;
}

/* Dark Mode — Balanced Neutral Charcoal (NOT pure #000 neon black!) */
[data-theme="dark"] {
  --surface-canvas:       #111317;
  --surface-card:         #181b20;
  --surface-subtle:       #20242b;
  --surface-hover:        #282d36;
  --surface-pressed:      #323844;
  --surface-elevated:     #1e2228;
  --surface-scrim:        rgba(0, 0, 0, 0.64);

  --border-subtle:        #262b33;
  --border-default:       #343a45;
  --border-strong:        #47505e;

  --text-primary:         #f2f4f6;
  --text-secondary:       #b8c0cc;
  --text-tertiary:        #8b95a1;   /* 4.7:1 on #181b20 */
  --text-disabled:        #515a66;
  --text-inverse:         #111317;

  --brand-solid:          #26c485;
  --brand-hover:          #3cd196;
  --brand-pressed:        #1eaa72;
  --brand-text:           #4cd99f;
  --brand-soft:           rgba(38, 196, 133, 0.14);
  --brand-soft-hover:     rgba(38, 196, 133, 0.22);
  --brand-ring:           rgba(38, 196, 133, 0.32);

  --status-live:          #ff6b6e;
  --status-live-soft:     rgba(229, 72, 77, 0.16);
  --status-warn:          #fbbf24;
  --status-warn-soft:     rgba(245, 158, 11, 0.16);
  --status-info:          #60a5fa;
  --status-info-soft:     rgba(49, 130, 246, 0.16);
  --status-ok:            #4cd99f;
  --status-ok-soft:       rgba(38, 196, 133, 0.14);

  --coin-fg:              #fcd34d;
  --coin-icon:            #fbbf24;
  --coin-soft:            rgba(245, 158, 11, 0.16);

  --shadow-card:          none;
  --shadow-floating:      0 10px 28px rgba(0, 0, 0, 0.44);
  --shadow-modal:         0 24px 56px rgba(0, 0, 0, 0.62);
}
```

> **핵심 체크 (다크 모드 텍스트 대비 버그 예방)**:
> 현재 라이트/다크 모두 `.btn-primary { color: #fff }`를 쓰는데, 밝은 액센트(예: `#83c774` 연두, `#f59e0b` 오렌지, 다크 모드의 `#26c485`) 위에 흰색 글씨를 올리면 대비비가 **2.1:1~2.8:1**로 떨어져 가독성이 무너진다!
> v5.0에서는 액센트별 `--brand-on-solid` 토큰(`#ffffff` 또는 `#111317`)을 명시하여 **모든 버튼 대비비 4.5:1 이상**을 보장한다.

### 4.3 포인트 색상(Accent) 프리셋 정비 (AI 네온 명칭 제거)

기존 6종 → **정제 5종** (`data-accent` 속성 기반 순수 CSS 오버라이드, JS `style.setProperty` 제거!):

| 키 | 신규 명칭 | Light `--brand-solid` | Light `--brand-on-solid` | Dark `--brand-solid` | Dark `--brand-on-solid` | 비고 |
|---|---|---|---|---|---|---|
| `emerald` (기본, 기존 `classic` 마이그레이션) | 에메랄드 | `#00a86b` | `#ffffff` | `#26c485` | `#0b1f17` | 가치아케이드 기본 아이덴티티 |
| `blue` | 코발트 블루 | `#1b64da` | `#ffffff` | `#5295f7` | `#0d1829` | 신뢰형 토스 계열 선호자용 |
| `indigo` | 딥 인디고 (기존 `purple` "네온 바이올렛" 대체) | `#4f46e5` | `#ffffff` | `#818cf8` | `#111329` | AI 네온 보라 느낌 제거, 차분한 보드게임 톤 |
| `coral` | 코랄 | `#d9485f` | `#ffffff` | `#f47284` | `#240d11` | 아케이드 웜 포인트 |
| `amber` | 앰버 | `#d97706` | `#111317` (또는 `#b45309`+`#fff`) | `#f59e0b` | `#1f1403` | 기존 `apple`/`amber` 대비비 문제 해결 |

* 기존 `localStorage`의 `kr_arcade_accent = 'classic'` → `'emerald'`, `'purple'` → `'indigo'`, `'apple'` → `'emerald'`, `'rose'` → `'coral'` 자동 매핑.

### 4.4 타이포그래피 스케일 (TDS 기반 8단계 + `tabular-nums`)

- **폰트**: `Pretendard` v1.3.9 유지 (향후 `Pretendard Variable` 또는 서브셋 로컬 호스팅 검토 — 한국어 가독성 최고, 무료).
- **절대 하한선**: **11px(`0.6875rem`) 미만 금지** (기존 `0.52rem` 레벨 배지, `0.56rem` 미니 배지 폐기!).
- **숫자 정렬**: 방 코드, 인원, 승률, 코인, 타이머, 점수, 레벨에 `font-variant-numeric: tabular-nums` 일괄 적용.
- **한글 줄바꿈**: `word-break: keep-all`을 제목·안내문·빈 상태·버튼에 기본 적용 (단어 중간 잘림 방지).

| 토큰 | 데스크톱 크기 / 행간 | 모바일 크기 / 행간 | 굵기 | 자간 | 용도 |
|---|---|---|---|---|---|
| `--type-display` | `28px / 36px` | `24px / 32px` | 800 | `-0.03em` | 결과 타이틀, 카운트다운 보조, 초대 페이지 메인 |
| `--type-title-1` | `22px / 30px` | `20px / 28px` | 700 | `-0.025em` | 페이지 타이틀 (`로비`, `게임`, `상점`, `친구`) |
| `--type-title-2` | `18px / 26px` | `17px / 24px` | 700 | `-0.02em` | 대기실 선택 게임명, 모달 제목 |
| `--type-title-3` | `16px / 24px` | `15px / 22px` | 700 | `-0.015em` | 섹션 헤더 (`열린 방`, `인기 게임`), 카드 제목 |
| `--type-body-1` | `15px / 22px` | `15px / 22px` | 500 | `-0.01em` | 채팅, 기본 설명, 폼 라벨, 리스트 제목 |
| `--type-body-2` | `14px / 20px` | `14px / 20px` | 500 | `-0.01em` | 버튼, 탭, 방 메타, 상점 가격 |
| `--type-caption-1` | `13px / 18px` | `12px / 17px` | 600 | `-0.005em` | 게임 인원, 승률, 타임스탬프, 서브 라벨 |
| `--type-caption-2` | `11px / 14px` | `11px / 14px` | 700 | `0em` | 레벨 배지, 하단 탭 라벨, 최소 상태 태그 |

### 4.5 아이콘 시스템 단일화 (4중 혼재 → 2중 체계)

현재: FontAwesome Solid + Regular + Twemoji CDN + 커스텀 SVG + 텍스트 기호 혼재.  
v5.0:
1. **UI 시스템 아이콘**: **Lucide** (1.75px~2px uniform stroke, clean rounded caps, 인라인 SVG 스프라이트 또는 로컬 번들 ~18KB — FontAwesome 100KB+ 외부 CDN 제거 및 훨씬 토스다운 선화 통일감!).
   - 단, Phase 1~3 과도기 동안은 `js/app.js`가 동적 생성하는 `fa-*` 클래스 호환 때문에 **로컬 아이콘 맵/어댑터**를 두고 Phase 6에서 완전 치환한다.
2. **감정표현(4종) & 브랜드/아바타**:
   - 감정표현 4종(`웃기`, `화남`, `놀람`, `축하`): Twemoji CDN → **로컬 SVG 4파일(`assets/emoji/`)**로 내장 (CSP 단순화 + 오프라인/차단 환경 안전 + 즉시 로드).
   - 24종 동물 아바타: `assets/avatars/*.svg` 유지, 단 컨테이너·배경 대비비와 레벨 배지 크기(최소 16px 높이, `11px` 숫자)만 통일.
   - 로고: `favicon.svg` 검정 네오브루탈 테두리 제거(12장 참조).

---

## 5. 데스크톱 / 모바일 UI·UX 완전 분리 아키텍처

> **핵심 질문**: "왜 단순 미디어쿼리(`@media`)가 아니라 UI/UX를 진짜로 분리해야 하는가?"
>
> 데스크톱과 모바일은 화면 크기만 다른 것이 아니다. **입력 장치(마우스+키보드+hover vs 터치+엄지+가상키보드), 동시 가시 정보량(2~3패널 도킹 vs 단일 포커스+시트), 내비게이션 근육 기억(좌측/상단 레일 vs 하단 4탭), 채팅 사용 맥락(상시 사이드 채팅 vs 필요할 때만 올리는 바텀시트)**이 완전히 다르다.

### 5.1 파일 구조 전면 재편 (`v5.0`)

```text
GachiArcade/
├── index.html                        # 경량 시맨틱 앱 쉘 (초기 로딩 핵심 마크업 + 템플릿 슬롯)
├── invite/
│   ├── index.html                    # v5.0 토큰 동기화 초대 랜딩 (카카오톡 OG 최적화)
│   └── invite.js
├── css/
│   ├── tokens.css                    # [Layer 1] 컬러/타이포/간격/라운딩/그림자/다크/액센트 토큰 단일 출처
│   ├── base.css                      # [Layer 2] 리셋, 접근성, 스크롤바, 타이포 유틸, 상태 유틸
│   ├── components.css                # [Layer 3] 공용 프리미티브 (Button, ListRow, Tabs, Input, Switch, Badge, CoverTile, Toast, Dialog)
│   ├── shell-desktop.css             # [Layer 4-PC] 데스크톱 전용 쉘 (≥961px — Docked Grid, Hover, Shortcuts, Popover)
│   ├── shell-mobile.css              # [Layer 4-MOB] 모바일 전용 쉘 (≤960px — TopBar, TabBar, BottomSheet, Thumb CTA, Keyboard)
│   ├── cosmetics.css                 # [Layer 5] 상점 66종 스킨 (격리 스코프 + !important 제거 + 프리뷰-실착 동일 엔진)
│   ├── avatars.css                   # [Layer 5] 24종 동물 아바타
│   ├── game-boards.css               # [Layer 6] 지연 로드 보드 4종 (v5.0 토큰 기반 리팩토링)
│   └── games.css                     # [Layer 6] 지연 로드 게임 16종 (게임별 css/games/<key>.css로 점진 분할 계획)
├── js/
│   ├── core/                         # 기존 비즈니스 모듈 (유지 및 안정화)
│   │   ├── ui-bridge.js              # ★ 핵심: app.js ↔ UI 쉘 간 단일 이벤트/상태 버스 (MutationObserver 완전 폐기!)
│   │   └── viewport-mode.js          # 디바이스 모드 판별 ('desktop' | 'mobile'), html[data-shell="desktop|mobile"] 토글, Safe Area/VisualViewport 대응
│   ├── ui/
│   │   ├── shell-desktop.js          # 데스크톱 전용 컨트롤러 (사이드바, 도킹 채팅, 단축키, 드롭다운 포지셔닝, 툴팁)
│   │   ├── shell-mobile.js           # 모바일 전용 컨트롤러 (하단 탭, 바텀시트 드래그 닫기, 키보드 리사이즈, 가로모드 배너)
│   │   ├── views/                    # 순수 렌더 함수 (상태 → 마크업, DOM 사후 변조 금지)
│   │   │   ├── room-list-view.js     # 열린 방 ListRow (PC 테이블형 / Mobile 2줄 터치형 별도 렌더러)
│   │   │   ├── game-grid-view.js     # 20종 커버 타일 & 장르 필터
│   │   │   ├── room-lobby-view.js    # 대기실 좌석/커버/게임 변경
│   │   │   ├── shop-view.js          # 상점 (장착=실착 동일 프리뷰)
│   │   │   └── people-view.js        # 접속자 · 친구
│   │   └── game-covers.js            # 20종 메타데이터 단일 출처 (GAMES 와 통합!)
│   ├── app.js                        # 기존 핵심 로직 (Phase별로 UI 템플릿만 ui-bridge/views로 위임)
│   ├── i18n.js
│   ├── p2p.js
│   ├── firebase.js
│   ├── supabase.js
│   ├── sound.js
│   └── games/                        # 20종 게임 (미사용 yacht_recovered.js 제거/아카이브)
├── assets/
│   ├── brand/                        # 리파인된 로고, 파비콘, OG 이미지
│   ├── emoji/                        # Twemoji 4종 로컬 SVG 내장
│   ├── avatars/                      # 24종 동물 SVG
│   ├── covers/                       # 20종 통일 스타일 커버 아트 (seotda 전용 합성 커버 포함 20개 완비!)
│   ├── hwatu/
│   └── janggi/
└── docs/
    └── UI_UX_OVERHAUL_PLAN.md        # 본 문서
```

### 5.2 데스크톱 vs 모바일 판별 및 전환 규칙 (`viewport-mode.js`)

단순 CSS `@media (max-width: 960px)`에만 의존하지 않고, JS에서도 `data-shell` 모드를 관리한다.

| 조건 | 판별 결과 (`html[data-shell]`) | 이유 |
|---|---|---|
| `width >= 961px` AND `(pointer: fine)` (일반 PC/노트북) | `desktop` | 마우스·키보드·hover 전제 도킹 레이아웃 |
| `width >= 961px` AND `(pointer: coarse)` (대형 태블릿 가로) | `desktop` (단, 터치 타깃 `min-height: 44px` 유지, `[data-input="touch"]`) | 넓은 화면 이점 + 큰 터치 타깃 |
| `width <= 960px` (스마트폰 세로/가로, 작은 태블릿 세로, 창 절반 분할) | `mobile` | 단일 포커스 + 하단 탭/CTA + 바텀시트 |
| **예외: 스마트폰 가로 모드** (`height <= 500px` AND `pointer: coarse`) | `mobile` + `[data-orient="landscape"]` | 인게임 보드 최대화: 상단바를 `40px` 슬림/자동숨김으로 압축 |

```mermaid
flowchart LR
  AppState["app.js 상태<br/>(rooms / players / shop / game / chat)"] --> Bridge["ui-bridge.js<br/>(단일 상태 & 이벤트 버스)"]
  VP["viewport-mode.js<br/>(desktop | mobile + touch/landscape)"] --> Bridge
  Bridge --> DesktopShell["shell-desktop.js<br/>+ shell-desktop.css<br/>(Docked Grid · Hover · 단축키)"]
  Bridge --> MobileShell["shell-mobile.js<br/>+ shell-mobile.css<br/>(TabBar · BottomSheet · Thumb CTA)"]
  DesktopShell --> Views["views/*.js<br/>(mode별 전용 렌더)"]
  MobileShell --> Views
  Views --> Games["20종 게임 캔버스/보드<br/>(game-stage API 공통 계약)"]
```

### 5.3 CSS Cascade `@layer` 도입 (특이성 전쟁 & `!important` 종식)

```css
@layer reset, tokens, base, components, shell, games, cosmetics, utilities;
```

- `cosmetics`가 `components`보다 뒤에 오므로 `!important` 없이도 스킨이 깔끔하게 적용된다.
- **단, 플랫폼 영역 보호**: `.home-profile-card`, `.lobby-room-card`, `.gsp-item` 등 컨테이너의 **레이아웃·테두리 굵기·그림자·내부 패딩**은 코스메틱이 건드리지 못하도록 **명시적 슬롯(`--cosmetic-bg`, `--cosmetic-fg`)**으로만 주입한다.
- `utilities` (`.hidden`, `[hidden]`, `.sr-only`)는 항상 최상위 계층에서 안전하게 동작한다.

### 5.4 `MutationObserver` 완전 폐기 전략

현재 `js/ui-router.js`의 3개 옵저버를 다음과 같이 대체한다.

| 기존 `MutationObserver` | 부작용 | v5.0 대체 방식 |
|---|---|---|
| `#lobby-room-list` 감시 → `.lrc-cover-strip`, `.seat-dots` 사후 삽입 | 깜빡임(CLS), 중복 DOM 체크 `dataset.decorated` | `app.js`가 방 목록 수신 시 `UIBridge.emit('rooms:updated', normalizedRooms)` 호출 → `room-list-view.js`가 **PC/모바일 전용 마크업으로 1회 렌더** |
| `#rsgb-title` 텍스트 감시 → 대기실 커버 이미지 변경 | 게임명 문자열 매칭 취약(다국어 번역 시 커버 깨짐!) | `UIBridge.emit('room:gameChanged', gameKey)` 호출 → **문자열이 아닌 `gameKey`로 직접 커버·옵션·메타 동기화** |
| `#room-game-grid` 클래스 감시 → `#rqs-strip` 상태 복제 | 불필요한 이중 그리드(대기실 카드 + 피커 모달) | **단일 `GameCatalog` 상태**(`selectedGame`, `playerCount`, `isHost`)로 빠른 전환 바 & 피커 모달을 동시 렌더 |

### 5.5 키보드 & 가상 키보드 대응 (`VisualViewport API`)

- 모바일 채팅/끝말잇기/스무고개/캐치마인드/타자연습/방 코드 입력 시 **가상 키보드가 올라오면** 기존 `height: 100dvh` 기반 바텀시트·하단 CTA가 잘리거나 입력창이 가려진다.
- `viewport-mode.js`가 `window.visualViewport` resize/scroll 이벤트를 감지해 `--vv-height` 및 `html[data-kb="open"]`을 갱신한다.
- 키보드가 열리면 **하단 탭바 숨김 + 바텀시트를 `--vv-height` 상단에 밀착 + 메시지 목록 최하단 자동 스크롤**.

### 5.6 `compat-stubs` 완전 제거 체크리스트

아래 14개 참조/스텁을 Phase 3에서 `js/app.js`의 직접 ID 참조를 `UIBridge` 액션 호출로 바꾼 뒤 `index.html`에서 **전량 삭제**한다.

- `#btn-change-nickname` → `UIBridge.openModal('profile')`
- `#tab-mobile-room-list` / `#tab-mobile-shop` / `#btn-close-shop` → `UIBridge.navigate('rooms' | 'shop')`
- `#btn-mobile-room-action` → `UIBridge.openModal('setup', { mode: 'create' })`
- `#btn-mobile-lobby-chat` / `#btn-lobby-mobile-chat-toggle` / `#mobile-lobby-chat-badge` → `UIBridge.toggleChat('lobby')`
- `#btn-room-mobile-chat-toggle` / `#btn-mobile-chat-toggle` → `UIBridge.toggleChat('room' | 'game')`
- `#btn-back-to-room-list` / `#btn-back-from-profile` / `#btn-close-profile` → `UIBridge.closeModal('profile')`
- `#game-room-code` → 인게임 헤더 룸 코드 표시 정책 확정 후 실제 표시 요소로 통합 또는 `state.currentRoomCode` 참조

---

## 6. 정보 구조(IA) 및 핵심 사용자 여정(User Flows)

### 6.1 전체 사이트맵 (4개 허브 뷰 + 2개 플레이 스크린 + 모달)

```mermaid
flowchart TD
  Landing["/ (초기 진입 — 로그인 불필요)"] --> Hub["허브 쉘 (screen-home)"]
  Invite["/invite/?code=XXXX (초대 링크)"] --> AutoJoin["연결 모달 → 방 직행"]

  Hub --> NavRooms["로비 (기본 진입)<br/>열린 방 + 빠른 시작 + 추천 게임"]
  Hub --> NavGames["게임 (20종)<br/>장르 필터 + 검색 + 즉시 방 열기"]
  Hub --> NavShop["상점 (66종)<br/>5카테고리 + 실시간 실착 프리뷰"]
  Hub --> NavPeople["친구 · 접속 중<br/>온라인 친구/신청 + 전체 접속자"]

  NavRooms --> SetupModal["방 만들기 / 코드 입장"]
  NavGames --> SetupModal
  NavRooms --> RoomScreen["대기실 (screen-room)"]
  SetupModal --> RoomScreen
  AutoJoin --> RoomScreen

  RoomScreen --> GamePicker["게임 변경 시트/모달 (20종)"]
  RoomScreen --> GameScreen["인게임 (screen-game)"]
  GameScreen --> OpponentView["상대 진행 라이브 뷰어 (사과·지뢰찾기)"]
  GameScreen --> ResultModal["결과 · 경험치 · 코인 → 대기실/재대결"]
  ResultModal --> RoomScreen

  Hub --> GlobalModals["공용 모달: 프로필 · 전적 · 친구관리 · 설정 · 로그인"]
  RoomScreen --> GlobalModals
  GameScreen --> GlobalModals
```

### 6.2 핵심 사용자 여정 5가지 & 마찰(클릭 수) 목표

| 여정 | 현재 (`v4.9.0`) 문제점 | v5.0 목표 플로우 & 클릭 수 |
|---|---|---|
| **① 첫 방문 → 방 만들기** | 로비에서 프로필·방만들기·열린방·게임 8개 시선 분산. 방 만들기 후 모달 내 게임 선택 불가(게임 바꾸려면 모달 닫고 게임 탭 이동!) | **방 만들기 클릭(1)** → 모달 안에서 게임 칩까지 즉시 선택/변경 가능(옵션 기본값 세팅) → **만들기(2)** → 즉시 대기실 진입 |
| **② 친구 링크 클릭 → 게임 시작** | `/invite/`가 옛 디자인, 모바일에서 비밀번호/로딩 오류 시 복귀 동선 불명확 | `/invite/` v5.0 미니멀 화면(닉네임 즉시 노출 없이 깔끔) → 자동 연결 단계 표시(1.방 조회 → 2.P2P 연결 → 3.입장) → 대기실 직행 |
| **③ 대기실에서 다른 게임으로 변경** | PC는 중앙 4열 그리드 스크롤, 모바일은 별도 모달, `btn-open-game-picker` 숨김/표시 꼬임 | PC: **우측 또는 중앙 컴팩트 1클릭 게임 스위치** / Mobile: **히어로 카드 탭 → 바텀시트 피커(검색+필터)** |
| **④ 인게임 중 채팅 / 상대 정보 확인** | PC에서 채팅창 접으면 플로팅 버튼 위치 튐, 모바일에서 상단 알약이 보드를 가림 | PC: **도킹 사이드 패널 토글(단축키 `C`)** / Mobile: **상단 턴 배지 1줄 + 헤더 채팅 버튼 → 키보드 연동 바텀시트** |
| **⑤ 게임 종료 → 다음 판** | 결과 모달 → `대기실로 돌아가기`만 존재, 재대결/게임 변경 동선 느림 | 결과 모달에 **1차 CTA `대기실로` + 보조 액션(방장 한정) `바로 다시 하기`** 검토 (Phase 7) |

---

## 7. 데스크톱(Desktop) UI/UX 상세 명세 (961px+)

> **핵심 콘셉트**: **"정돈된 웹게임 데스크(Desk)"** — `position: fixed`와 눈대중 패딩을 전폐하고, **100% CSS Grid 도킹 레이아웃**으로 어떤 창 크기(961px 분할창 ~ 2560px QHD)에서도 칼같이 정렬된다.

### 7.1 글로벌 쉘 구조 (`data-shell="desktop"`)

- **상단바 폐기 vs 유지 선택**: **슬림 좌측 사이드바(220px) + 우측 콘텐츠 + 선택형 도킹 채팅(320px)** 구조를 **권장**한다!
  - **이유 1**: 토스/노션/Discord/Poki/CrazyGames 등 최신 데스크톱 웹 서비스의 핵심은 **세로 공간을 아끼고 가로 폭을 활용**하는 좌측 레일이다(특히 1366×768, 1440×900 노트북에서 인게임/로비 세로 56px 절약이 어마어마하다!).
  - **이유 2**: 프로필 카드(아바타·닉네임·레벨·EXP), 주요 내비 4개, 방 만들기 주 CTA, 코인 잔고(상점 시 강조), 채팅/설정/테마 토글이 **한눈에 정돈된 고정 위치**에 놓여 화면 전환마다 시선이 흔들리지 않는다.
  - **이유 3**: **모바일(상단 52px + 하단 60px)과 구조 자체가 명확히 분리**되어, 두 플랫폼이 서로 최적의 형태를 갖는다.
  - *(※ 만약 기존 상단 1줄 헤더 유지를 원할 경우를 대비해 16장 Open Decision #2에 비교표 수록)*

### 7.2 데스크톱 — ① 로비 (기본 화면) 와이어프레임

```text
┌───────────────────┬──────────────────────────────────────────────────┬────────────────────────┐
│ [●▲■] 가치아케이드 │  로비                          [🔍 코드 4자리][입장]│ 전체 채팅          [×] │
├───────────────────┤──────────────────────────────────────────────────┤────────────────────────┤
│                   │  열린 방  2                                      │  ┌ 안내 없이 깔끔한    │
│  ▸ 로비           │  전체   공개   비밀           [모든 게임 ▾]      │  │ 메시지 스트림        │
│    게임  20       │  ──────────────────────────────────────────────  │  │                      │
│    상점           │  [커버16:10] 오목          ●● ○○ 2/2   [입장 →]  │  │ 민수  오목 하실 분?  │
│    친구  •3       │              민수 · 대기 중                      │  │                      │
│                   │  ──────────────────────────────────────────────  │  │ 지영  ㄱㄱ 들어가요  │
│  ───────────────  │  [커버16:10] 윷놀이  🔒    ●●●○ 3/4   [입장 →]  │  │                      │
│  [+ 방 만들기]    │              철수 · 대기 중                      │  │                      │
│                   │                                                  │  │                      │
│                   │  (빈 상태일 때 — 슬림 1줄, 거대 박스 금지)       │  │                      │
│                   │  현재 열린 방이 없어요.        [방 만들기]       │  │                      │
│                   │                                                  │  │                      │
│                   │  바로 시작하기                         전체 >    │  │                      │
│                   │  ┌────────┐ ┌────────┐ ┌────────┐ ┌────────┐    │  │                      │
│                   │  │ 오목   │ │ 윷놀이 │ │캐치마인│ │  체스  │    │  │                      │
│  ───────────────  │  └────────┘ └────────┘ └────────┘ └────────┘    │  │                      │
│  [아바타] 민수    │  오목 2인   윷놀이 2~4 캐치 2~8   체스 2인      │  │                      │
│  Lv.12  ▬▬▬░░░    │  ┌────────┐ ┌────────┐ ┌────────┐ ┌────────┐    │  │                      │
│  [채팅] [설정]    │  │요트다이스│ │ 알까기 │ │  장기  │ │ 쿼리도 │    │  │                      │
└───────────────────┴──┴────────┴─┴────────┴─┴────────┴─┴────────┴────┴──┴──────────────────────┘
      220px 고정               1fr (최대 1120px 중앙 정렬)                 320px 도킹 (토글 가능)
```

**데스크톱 로비 세부 명세**:
- **좌측 사이드바 (`220px`, 1279px 이하에서는 `196px` 또는 아이콘 전용 `72px` 축소 모드 지원)**:
  - 상단: 리파인 브랜드 마크(`26px`) + `가치아케이드` (`16px` 800)
  - 주 메뉴 4개(`40px` 높이, `8px` 라운딩, 활성 시 `--brand-soft` 배경 + `--brand-text` 글씨 + 600→700 — 밑줄 아닌 깔끔한 토스/Linear형 좌측 레일 활성 표현)
  - 메뉴 `친구`: 온라인 친구 수 있을 때만 미니 카운트 배지
  - Primary CTA: 좌측 레일 하단 위 `+ 방 만들기` 풀폭 버튼(`42px`, `--brand-solid`)
  - 최하단 고정: 컴팩트 프로필 버튼(40px 원형 아바타 + 닉네임 + `Lv.12` 캡션 + 얇은 `3px` EXP 바) — 클릭 시 프로필 모달. 그 아래 한 줄에 유틸리티 아이콘 2개(`전체 채팅` 토글 + `설정`).
- **중앙 메인 영역 (`padding: 28px 32px`, `max-width: 1120px`)**:
  - 상단 인라인 헤더: 좌측 페이지 제목(`로비`), 우측 **인라인 4자리 코드 입장 폼**(`height: 38px`, 숫자 4자리 입력 후 Enter 즉시 입장 — 별도 카드 박스 제거!).
  - **열린 방 섹션**:
    - 제목 `열린 방` + 실시간 수 숫자(`tabular-nums`) — `●` 펄스나 "실시간 라이브!" 문구 없음.
    - 툴바: 좌측 밑줄 탭(`전체` / `공개` / `비밀`) + 우측 셀렉트(`모든 게임`).
    - 방 행(Toss `ListRow` 변형, **테두리 없는 1px `border-bottom` 구분 단일 흰 패널**):
      - 좌: `96×60px` (16:10) 게임 커버 (`radius-control`)
      - 중앙: 1행 = **게임명(`15px` 700)** + (비밀방 시 작은 자물쇠 아이콘만) + (진행 중일 때만 `진행 중` 배지). 2행 = 호스트 아바타(`20px`, 레벨 배지 생략으로 과밀 해소!) + 호스트명 + `대기 중`·`#코드`·좌석 점.
      - 우: 고정폭 메타(`2/4`) + 단일 버튼(`입장` / `관전` / `마감` disabled).
      - **정돈 효과**: 기존 1행 6개 배지 난립 → **시선 3지점(커버 → 게임명/호스트 → 입장)**으로 압축!
    - **빈 상태**: 높이 `64px` 1줄 카드: `"열린 방이 없어요."` + 우측 텍스트/보조 버튼 `첫 방 만들기`.
  - **바로 시작하기 섹션 (프레임리스 4×2 커버 그리드)**:
    - 기존 흰색 카드 래퍼 완전 제거. 16:10 커버 타일 + 아래 1줄(`오목` 좌, `2인` 우).
    - 호버 시 미세한 `border` 대신 **커버 `filter: brightness(0.97)` + 제목 색 `--brand-text` + 우측 상단에 은은한 `방 열기` 미니 힌트**(카드 자체가 튀어오르는 `translateY` 최소화 또는 `1px` 이내).
- **우측 도킹 채팅 패널 (`320px`, 기본 접힘 또는 1440px+ 기본 열림 — Open Decision #3)**:
  - **비차단 도킹**: 열려 있어도 중앙 콘텐츠가 `grid-template-columns`로 자연스럽게 줄어든다(오버레이처럼 가리지 않음).
  - 입력창 `height: 40px`, 단축키 `C`로 토글, `Esc`로 닫기.

### 7.3 데스크톱 — ② 게임 (20종 카탈로그)

- **헤더**: 제목 `게임` + 숫자 `20` | 우측 실시간 **인라인 검색창** (`게임 이름 검색`, 단축키 `/`) + `방 만들기` 버튼.
- **필터 바**: 밑줄 탭(`전체` / `2인 대전` / `보드 · 카드` / `파티 · 퀴즈` / `스피드 · 퍼즐`) + 우측 정렬 드롭다운(기본 `인기순`, `가나다순`, `최대 인원순`).
- **그리드**:
  - `1440px+`: 5열 (`gap: 24px 18px`)
  - `1180px ~ 1439px`: 4열
  - `961px ~ 1179px`: 3열
- **타일 상호작용 (Desktop Hover Enhancement)**:
  - 기본 상태: 커버 + `제목` + `인원` (초깔끔 Poki/Puzzmo 스타일).
  - Hover 상태: 커버 하단에 얇은 오버레이 액션 `방 만들기`(1줄 캡션)가 `120ms` 페이드인 (카드 높이·레이아웃 흔들림 0).
  - 클릭 시: 해당 게임이 **미리 선택된 방 만들기 모달** 즉시 오픈.

### 7.4 데스크톱 — ③ 상점 (66종)

- **헤더**: 제목 `상점` + 우측 **단일 코인 잔고 칩**(`🪙 1,250`, `tabular-nums`, 클릭 시 코인 획득 안내 툴팁: "게임 플레이로 획득").
- **카테고리 탭**: 밑줄 탭(`닉네임` / `프로필 카드` / `말풍선` / `테두리` / `세레머니`).
- **실시간 내 미리보기 바 (신규 도입 — 토스식 직관!)**:
  - 상점 그리드 최상단에 **얇은 1줄 프리뷰 스트립**을 배치: 현재 착용 중인 내 아바타 + 테두리 + 닉네임 색 + 프로필 카드 + 말풍선을 실제 로비/채팅과 **100% 동일한 컴포넌트**로 실시간 표시! 아이템에 마우스를 올리면 해당 슬롯에 즉시 임시 프리뷰(Hover Preview)된다!
- **그리드**: 4열 (`1180px 이하` 3열), 카드 내 구조 단순화:
  - 상단: 상품명(불필요한 장식 `fa-icon` 제거) + (세레머니 탭 한정 `재생` 버튼)
  - 중앙: **실제 렌더링 프리뷰** (`80px` 높이, 균일 여백)
  - 하단: 좌 가격(`500` + 코인 아이콘) · 우 단일 버튼(`구매` / `착용` / `착용 중` 텍스트)
  - **코인 부족 시**: 버튼 `disabled`가 아니라 클릭 가능 상태 유지 → `"300 코인이 더 필요해요"` 토스트 (토스 UX: 왜 안 되는지 바로 알려줌).
  - `shop-item-desc` 중복 문구("골드 색상", "하늘색", "핑크 색상" 등 이름과 똑같은 설명)는 **전량 삭제**!

### 7.5 데스크톱 — ④ 친구 · 접속 중

- **레이아웃**: 2단 분할 (단일 화면에서 친구와 접속자를 함께 관리!):
  - **좌측 (`1fr`)**: `접속 중인 플레이어` (검색 필터 + 2열 컴팩트 `ListRow`: 아바타 + 닉네임 + `Lv.` + 전적 1줄 + 우측 `전적` 아이콘).
  - **우측 (`360px` 고정)**: `내 친구` 패널(기존 별도 모달까지 눌러야 했던 번거로움 해소! 탭 `친구 N` / `받은 신청 N`, 닉네임 검색, 온라인 우선 정렬, `초대` 버튼).
  - *(※ 대기실/인게임에서 열 때는 기존과 동일한 공용 친구 모달 재사용)*

### 7.6 데스크톱 — ⑤ 방 대기실 (`screen-room`) — `position: fixed` 전폐!

```text
┌─────────────────────────────────────────────────────────────────────────┐
│ ← 나가기                   방 코드  4821 [복사]                  [⚙]   │  52px
├──────────────┬───────────────────────────────────────────┬──────────────┤
│ 참가자  2/4  │ ┌───────────────────────────────────────┐ │ 방 채팅      │
│ ──────────── │ │ [커버 208×130]  오목  [2인]           │ │ ──────────── │
│ [A] 민수 👑  │ │                 15×15 바둑판 5목 승부 │ │              │
│     호스트   │ │                 [진영: 셔플|흑|백]    │ │ 민수: ㄱㄱ   │
│ [B] 지영     │ └───────────────────────────────────────┘ │ 지영: 준비!  │
│     준비완료 │                                           │              │
│ ┌ - - - - ┐  │ 게임 바꾸기                    검색 · 필터 │              │
│ │ + 초대  │  │ [오목✓][체스][원체스][장기][알까기]       │              │
│ └ - - - - ┘  │ [쿼리도][윷놀이][요트][섯다][블랙잭]      │              │
│ ┌ - - - - ┐  │ [컬러원][타일][코드][캐치][스무고개]      │ [😂][😡][😮][🎉]
│ │ + 초대  │  │                                           │ [메시지] [↑] │
│ └ - - - - ┘  │ ┌───────────────────────┬───────────────┐ │              │
│              │ │      게임 시작        │   관전 전환   │ │              │
│              │ └───────────────────────┴───────────────┘ │              │
└──────────────┴───────────────────────────────────────────┴──────────────┘
     264px                1fr (가변 중앙, 스크롤 독립)             288px
```

- **CSS Grid**: `grid-template-columns: 264px minmax(0, 1fr) 288px;` (`1279px 이하`: `228px minmax(0, 1fr) 248px`).
- **개선 포인트**:
  - 기존 `room-tip-bar` 및 중복 설명문 제거.
  - 좌측 참가자/빈 좌석은 `ListRow`로 정돈. **방장도 게스트와 동일한 높이의 깔끔한 행**. 빈 좌석 클릭 시 친구 초대 모달(개발자 모드에서는 봇 추가).
  - **방 코드 복사**: 상단바 중앙 `4821` 클릭 즉시 초대 링크 복사 + `"초대 링크를 복사했어요"` 토스트 + 1.2초간 체크 아이콘 피드백.
  - 중앙 하단 CTA는 **고정 영역(`flex-shrink: 0`)**으로 분리 → 게임 목록 스크롤해도 `준비하기` / `게임 시작` / `관전` 버튼이 절대 밀려 내려가지 않음!

### 7.7 데스크톱 — ⑥ 인게임 (`screen-game`) — Lichess Zen Grid

- **CSS Grid**:
  - 기본 열림: `grid-template-columns: 248px minmax(0, 1fr) 280px;` (961~1279px에서는 기본 **채팅 접힘**으로 보드 공간 확보!)
  - 참가자/채팅 모두 접힘(Zen 모드, 단축키 `Z` 또는 헤더 버튼): `grid-template-columns: minmax(0, 1fr);`
- **상단바 (`48px`)**: `← 대기실` | 게임명 + (관전 모드 시 `관전 중` 미니 태그) | 우측 아이콘 3개: `참가자·채팅 토글`, `Zen 전체 집중`, `설정`.
- **중앙 게임 무대 (`.game-stage`)**:
  - `overflow: auto; padding: 16px 24px;` — 보드는 `min(100%, calc(100dvh - 88px))` 기준으로 **뷰포트 안에 스크롤 없이 한눈에 들어오도록** 스케일.
- **좌측 참가자 레일**:
  - 행마다 `34px` 아바타 + 닉네임 + 상태/점수/턴 태그 1개. 현재 턴만 좌측 `3px` 브랜드 세로 바 + 은은한 `--brand-soft` 배경 (과한 네온 그림자 금지!).
  - 사과게임/지뢰찾기 상대 클릭 → 라이브 관전 뷰어 모달.
- **우측 채팅 레일**:
  - `채팅 접기` 클릭 시 우측 끝 슬림 버튼(`채팅 열기` + 안 읽은 점)이 나타남 — 기존 `.btn-fab-game-chat`이 화면 구석을 가리며 튀는 문제 해결.
- **데스크톱 전용 단축키 표**:

| 단축키 | 동작 | 예외 조건 |
|---|---|---|
| `/` | 현재 화면 검색창 포커스(게임 탭, 피커, 친구) | 입력창 포커스 중 무시 |
| `C` | 채팅 패널 열기/닫기 | 입력창 포커스 중 무시 |
| `Z` | 인게임 Zen 집중 모드 토글 | 인게임 전용, 입력창 포커스 중 무시 |
| `Esc` | 최상위 모달/드롭다운/채팅 패널 닫기 | 항상 동작 |
| `1`~`4` | 허브 뷰 전환(로비/게임/상점/친구) | 허브 전용, 입력창 포커스 중 무시 |

---

## 8. 모바일(Mobile) UI/UX 상세 명세 (≤960px)

> **핵심 콘셉트**: **"토스 미니앱처럼 가볍고, 엄지 하나로 끝나는 웹게임 앱"**  
> PC를 축소하지 않는다. **모바일 전용 뷰포트(`360~430px` 폭 기준), Safe Area, 하단 고정 CTA, 바텀시트, 44~48px 터치 타깃, 가상 키보드 회피**로 완전히 따로 설계한다.

### 8.1 글로벌 쉘 구조 (`data-shell="mobile"`)

- **상단바 (`52px + --sat`)**: 극도로 단순화. 좌: 현재 탭 제목(로비일 때만 미니 브랜드 로고 + `가치아케이드`) / 우: **아이콘 최대 2개** (`전체 채팅` + `설정`).
- **하단 고정 탭바 (`60px + --sab`)**: 4탭 (`로비` / `게임` / `상점` / `친구`).
  - 활성 표시: 위쪽 `2px` 가로선(안드로이드 레거시 느낌!) **제거** → **토스/iOS형 아이콘 Filled/Color 전환 + 굵기 700 + `11px` 라벨**.
  - 탭 전환 시 스크롤 위치 개별 기억(예: 게임 탭에서 내리다 친구 탭 갔다 돌아와도 유지).
  - 키보드 오픈 시(`data-kb="open"`) 자동 숨김.

### 8.2 모바일 — ① 로비 (기본 화면) 와이어프레임

```text
┌────────────────────────────────────┐
│ [●▲■] 가치아케이드      [💬•] [⚙] │  52px + Safe Area
├────────────────────────────────────┤
│  ┌──────────────────────────────┐  │
│  │ (A) 민수 · Lv.12          [›]│  │  56px 슬림 1줄 프로필 (거대 카드 X!)
│  │     ▬▬▬░░░░░░░               │  │
│  └──────────────────────────────┘  │
│                                    │
│  열린 방  2           [모든 게임▾] │
│  전체   공개   비밀                │  밑줄 탭
│  ┌──────────────────────────────┐  │
│  │ [커버] 오목        ●● 2/2   │  │  2열/1행 터치 최적 ListRow
│  │ 72×45  민수 · 대기 중  [입장]│  │  (전체 행 탭해도 바로 입장!)
│  ├──────────────────────────────┤  │
│  │ [커버] 윷놀이 🔒   ●●●○ 3/4 │  │
│  │ 72×45  철수 · 대기 중  [입장]│  │
│  └──────────────────────────────┘  │
│                                    │
│  인기 게임                  전체 > │
│  ┌──────────────┐ ┌──────────────┐ │
│  │   [커버]     │ │   [커버]     │ │  2열 프레임리스 커버 (큰 터치!)
│  └──────────────┘ └──────────────┘ │
│  오목        2인  윷놀이    2~4인  │
│  ┌──────────────┐ ┌──────────────┐ │
│  │   [커버]     │ │   [커버]     │ │
│  └──────────────┘ └──────────────┘ │
│  캐치마인드 2~8인 체스        2인  │
│                                    │
│ ┌──────────────────────┬─────────┐ │  ★ 하단 탭바 바로 위
│ │    + 방 만들기       │ 코드입장│ │    Sticky 빠른 액션 바 (엄지 영역!)
│ └──────────────────────┴─────────┘ │
├────────────────────────────────────┤
│   로비     게임     상점     친구  │  60px + Safe Area
└────────────────────────────────────┘
```

**모바일 로비 핵심 변화 (v4.9 대비 대격변!)**:
1. **프로필 카드 압축**: 기존 상단에 큼직하게 놓여 스크롤 1/3을 먹던 프로필 + 방 만들기 + 코드 입력 박스를 **56px 1줄 프로필 행**으로 축소 → **첫 화면(390×844)에 열린 방 + 인기 게임 4개가 즉시 노출!**
2. **하단 고정 액션 바(Toss Sticky Dual Action)**: `방 만들기`(주 버튼, flex 2) + `코드 입력`(보조 버튼, flex 1)을 탭바 바로 위 엄지 영역에 배치! (※ `코드 입력` 탭 시 숫자 키패드 전용 미니 바텀시트 자동 포커스 → 4자리 입력 완료 즉시 자동 입장 옵션!)
3. **열린 방 행 간결화**: 기존 모바일에서 3행(`grid-row: 3` 풀폭 입장 버튼)으로 늘어지던 방 카드를 **깔끔한 2줄 Row**(`min-height: 68px`, 우측 컴팩트 버튼 `입장` 또는 전체 행 탭)로 압축해 스크롤 밀도 2배 개선!

### 8.3 모바일 — ② 게임 (20종)

- **상단바**: `게임` 제목 + 우측 `검색` 토글 아이콘(탭하면 1줄 검색 바 슬라이드 인 — 평소 세로 공간 절약).
- **장르 필터**: **가로 스와이프 가능한 언더라인 탭**(`전체` / `2인 대전` / `보드·카드` / `파티·퀴즈` / `스피드·퍼즐`), 스크롤바 숨김 + 우측 미세 페이드 힌트.
- **그리드**: 2열 (`360px` 미만 극소형 화면 포함 `gap: 16px 10px`). 타일 탭 → 방 만들기 바텀시트.

### 8.4 모바일 — ③ 상점 (66종)

- **상단바**: `상점` 제목 + 우측 **코인 칩**(`🪙 1,250`).
- **고정(Sticky) 영역**: 가로 스와이프 카테고리 탭 5개 + (선택 탭이 닉네임/카드/말풍선/테두리일 때) **상단 컴팩트 실착 프리뷰 스트립(`52px`)**.
- **그리드**: 2열 (`gap: 10px`). 버튼 높이 최소 `38px` 확보, 가격과 버튼이 좁은 화면(360px)에서 절대 줄바꿈 깨지지 않도록 세로 스택 또는 컴팩트 정렬.

### 8.5 모바일 — ④ 친구 · 접속 중

- **내부 세그먼트 탭 (1단 분리 — 스크롤 폭발 방지!)**:
  - `접속 중 (N)` | `내 친구 (N)` | `받은 신청 (•)` — 토스형 세그먼트 컨트롤로 3개를 명확히 분리(기존 모바일에서 친구 관리 모달까지 또 열어야 했던 2중 구조 해체!).
- 각 행: `height: 60px`, 아바타 `38px`, 닉네임 + `Lv.`/전적 1줄, 우측 버튼(`전적`/`초대`/`수락`·`거절`).

### 8.6 모바일 — ⑤ 방 대기실 (`screen-room`)

```text
┌────────────────────────────────────┐
│ ←         방 4821 [복사]  [💬•][⚙] │  50px + Safe Area
├────────────────────────────────────┤
│  ┌──────────────────────────────┐  │
│  │       [게임 커버 16:10]      │  │  컴팩트 히어로 (가로형 104×65 + 제목 + [변경]!)
│  │  오목 · 2인         [변경 ▾] │  │  ← 기존 세로 100% 풀폭 커버로 스크롤 먹던 문제 해결!
│  │  라운드: [- 3 +]  진영:[셔플]│  │
│  └──────────────────────────────┘  │
│                                    │
│  참가자  2/4                       │
│  ┌──────────────┐ ┌──────────────┐ │
│  │ (A) 민수 👑  │ │ (B) 지영     │ │  2열 컴팩트 좌석 카드 (높이 56px)
│  │     호스트   │ │     준비완료 │ │
│  ├──────────────┤ ├──────────────┤ │
│  │ + 초대하기   │ │ + 초대하기   │ │
│  └──────────────┘ └──────────────┘ │
│                                    │
├────────────────────────────────────┤  ★ 하단 고정 CTA (Toss Bottom CTA)
│ ┌──────────────────────┬─────────┐ │
│ │      게임 시작       │  관전   │ │  (게스트는 [준비하기] / [준비 취소])
│ └──────────────────────┴─────────┘ │
└────────────────────────────────────┘
```

- **가장 큰 UX 개선**: 기존 `app-mobile.css:93`에서 `.tgh-cover`가 **가로 100% 풀폭 16:10(약 225px 높이!)**으로 대기실 화면 절반을 잡아먹어 참가자 목록·준비 버튼이 한 화면에 안 보였다.
- v5.0에서는 모바일 대기실 히어로를 **가로형 썸네일(`104×65px`) + 게임명 + 우측 `변경` 버튼**으로 압축 → **히어로 + 옵션 + 참가자 4명 + 하단 고정 `준비하기`/`게임 시작`이 스크롤 없이 1화면에 모두 들어온다!**
- 게임 변경 탭 → **바텀시트 게임 피커**(상단 그랩 핸들, 검색, 카테고리, 2열 커버 그리드 — 기존 중앙 모달 대신 모바일 네이티브 시트 패턴 적용!).

### 8.7 모바일 — ⑥ 인게임 (`screen-game`)

- **상단바 (`44px + --sat`)**: `←` (아이콘만, 44px 히트영역) | 게임명 (간결 1줄) | `[👥 2]`(참가자 시트/팝오버) `[💬•]`(채팅 시트) `[⚙]`.
- **기존 문제 해결**:
  - 기존 상단 `position: fixed` 가로 알약 참가자 바(`.game-players-box`)가 게임 보드 위 `56px`를 영구 점유하고 좁은 화면에서 잘렸다!
  - v5.0에서는 **모바일 인게임 참가자 목록을 게임 특성에 따라 2가지로 최적화**:
    1. **턴제 보드/카드 2인 게임** (`오목`, `체스`, `원체스`, `장기`, `알까기`, `쿼리도`): 헤더 바로 아래 **`36px` 슬림 1줄 대전 바** (`[● 민수]` vs `[○ 지영]`, 현재 턴 하이라이트).
    2. **다인원 게임 (3~8인)**: 헤더의 `[👥 4]` 버튼 + 각 게임 자체 보드 내부의 최소 상태 표시. 참가자 전체 목록/전적/라이브 관전은 **상단 드롭다운 시트(확장 시에만 노출)**로 제공! (단, 캐치마인드·지뢰찾기·사과게임처럼 상대 진행/점수 확인이 핵심인 게임은 가로 슬림 1줄 스트립 유지 옵션 지원.)
- **모바일 가로모드 (`data-orient="landscape"`)**:
  - 상단바 `38px` 압축, 불필요한 여백 `4px`, 보드 최대 크기 자동 확장.
- **모바일 채팅 바텀시트**:
  - 상단 드래그 핸들(`36×4px`), 아래로 스와이프 닫기, 가상 키보드 오픈 시 `--vv-height` 맞춤, 이모지 4종 바를 입력창 바로 위 슬림 1줄로 배치.

### 8.8 모바일 모달/시트 표준 규칙

| 모달 종류 | 모바일 표시 형태 | 비고 |
|---|---|---|
| 방 만들기 / 코드 입장 | **바텀시트** (`rounded-t: 22px`, 드래그 닫기) | 숫자 입력 `inputmode="numeric"`, 자동 포커스 |
| 게임 변경 피커 | **대형 바텀시트** (`88dvh`) | 검색 + 카테고리 + 2열 커버 |
| 프로필 편집 / 설정 / 전적 / 친구 | **바텀시트** (`90dvh`, 내부 스크롤 + 하단 고정 저장 버튼) | `profile-card-footer` 등 CTA가 항상 보임 |
| 로그인 / 비밀번호 입력 | **바텀시트** (높이 auto) | 키보드 오픈 시 위로 밀어올림 |
| 확인 경고 / 로딩 / 결과 / 카운트다운 | **중앙 컴팩트 다이얼로그** | 즉각적 집중이 필요한 시스템 피드백만 중앙 유지 |

---

## 9. 기존 요소별 전면 교체 명세표 (Element-by-Element Before → After)

| 영역 | 기존 요소 / ID / 클래스 | 현재 문제점 | v5.0 교체 방향 (Before → After) |
|---|---|---|---|
| **글로벌** | `<svg id="apple-squircle-clip">` (`index.html:96`) | 거의 사용되지 않는 거대 inline SVG path | 사용처 전수 확인 후 미사용 시 삭제 |
| **글로벌** | `.compat-stubs` / `.compat-hidden` (14개 참조) | 과거 모바일 DOM을 숨긴 채 JS가 가짜 클릭 | `UIBridge` 메서드화 후 **전량 삭제** |
| **글로벌** | `body`/`html` 폰트/테마 | `--green` 변수에 블루/퍼플 덮어쓰기, `0.52rem` 가독성 위반 | `--brand-*` 시맨틱 토큰, 최소 `11px`, `word-break: keep-all`, `tabular-nums` |
| **글로벌** | `invite/index.html` | 구버전 `#f1f2f4`/`#169a5a`, 인라인 CSS, 옛 `og-image-invite.png?v=3.9.8` | v5.0 토큰/로고/문구 동기화 + 초대방 코드/게임명 안전 프리뷰 개선(XSS 방어 유지) |
| **헤더/내비** | `.hub-topbar` + `.hub-nav` (PC) | 상단 56px 세로 소모, 모바일과 동일 DOM 공유 | **PC: 좌측 사이드바 `220px` + 인라인 페이지 헤더 / Mobile: 상단 `52px` + 하단 `60px` 4탭바** |
| **헤더/내비** | `.mob-tab.active` 상단 `border-top` | 구형 안드로이드 느낌 | 상단 선 제거, 아이콘/텍스트 브랜드 컬러 + 굵기 700 + `11px` |
| **로비** | `.home-profile-card` (PC 우측 대형 / Mob 최상단) | 모바일 첫 화면 과다 점유, `:not(.pcard-theme-...)` 17중 연쇄 취약 CSS | **PC: 좌측 사이드바 하단 컴팩트 카드 / Mobile: 최상단 `56px` 1줄 바**. 코스메틱 대비는 `[data-card-tone="dark\|light"]` 1개 속성으로 통합! |
| **로비** | `.rail-action-panel` + `#quick-join-form` | 카드 위 버튼+입력 중첩 박스, 모바일 세로 적층 낭비 | **PC: 사이드바 CTA + 로비 상단 인라인 4자리 입력 / Mobile: 하단 고정 `[방 만들기 | 코드]` 듀얼 CTA** |
| **로비** | `.lobby-room-card` (서버 행) | 배지 6개 난립, 호스트 레벨 배지 8.3px 겹침, 모바일 3행 늘어짐 | **PC: 3존 `ListRow`(96×60 커버 / 게임·호스트 / 인원+버튼) / Mobile: 2줄 `ListRow`(72×45 커버 / 게임·호스트 / 우측 컴팩트 버튼)** |
| **로비** | `.lobby-empty` | PC·모바일 문구/아이콘 불일치(`app.js`는 `<i class="fa-compass">`+<p>, 초기 HTML은 `<span>`) | 단일 빈 상태 컴포넌트: `"열린 방이 없어요."` + 1줄 액션 버튼(`첫 방 만들기`) |
| **로비** | `#featured-games-grid` (바로 열기 8종) | 하드코딩 `FEATURED_KEYS`, `app.js`가 아니라 `ui-router.js`에 묻혀 있음 | `GameCatalog`의 추천/인기 플래그로 단일화, 프레임리스 16:10 타일 + PC 4×2 / Mobile 2×4 |
| **로비** | `.room-ticket` / `.rt-*` CSS (`app-tokens.css:605-650`) | 미사용 데드 CSS | **완전 삭제** |
| **게임 탭** | `#hub-genre-tabs` (`전체 20`) | 탭 이름에 숫자 붙임 | 깔끔한 `전체` + 상단 제목 옆 `20` 카운트, PC 검색창(`/`) + 정렬 추가 |
| **게임 탭** | `.game-cover-tile` | 호버 시 `translateY(-2px)` + 그림자, 별도 설명/빠른 실행 없음 | 평면 프레임리스 커버 + `제목` + `인원`, PC 호버 시 미세 `방 열기` 힌트 |
| **상점** | `.shop-item-card` (66종) | 이름과 똑같은 설명(`"골드 색상"`), 무지개 미리보기≠실착 버그, 카드 내부 과다 테두리 | **상단 실시간 실착 프리뷰 스트립(Hover 프리뷰 지원)**, 중복 설명 제거, 프리뷰-실착 단일 렌더링 엔진 통일 |
| **상점** | `.coin-pill` | 지나친 둥글기(`999px`) | `radius-control` 미니 코인 배지 또는 클린 텍스트+아이콘 (`tabular-nums`) |
| **친구 탭** | `#page-people` + `#modal-friends` | 접속자 화면과 친구 관리 모달이 이원화 | **PC: 좌 접속자 · 우 내 친구 2단 분할 / Mobile: 세그먼트 3탭(`접속 중` · `내 친구` · `받은 신청`)** |
| **채팅** | `.chat-drawer` / `.lobby-chat-messages` | 환영 문구 공해, `fa-comment-dots` 아이콘과 `arrow-up` 조합 이질감 | 환영 문구 제거(빈 상태일 때만 조용한 안내), 연속 메시지 동일 발신자 아바타/시간 그룹화(카카오톡/Discord형 깔끔함!) |
| **대기실** | `.table-game-hero` + `#room-quick-switcher` | PC `position: fixed` 좌우 268px, 모바일 풀폭 225px 커버로 스크롤 폭발 | **PC: 3열 도킹 Grid + 중앙 고정 CTA / Mobile: 가로형 104×65 히어로 + `[변경]` + 2열 좌석 + 하단 고정 CTA** |
| **대기실** | `.room-tip-bar` (`index.html:593`) | PC/모바일 중복·숨김 잔존, `app.js:1142`만 갱신 | **삭제** (필요 팁 1~2개만 빈 상태/복사 버튼 `title`로 흡수) |
| **대기실** | `#game-picker-modal` | `app.js`/`ui-router.js`가 이중 상태 감시, 모바일에서 중앙 모달로 어색함 | **PC: 4열 검색 다이얼로그 / Mobile: `88dvh` 드래그 바텀시트** |
| **인게임** | `.game-zen-shell` + `.game-players-box` | PC `fixed` 겹침, 모바일 상단 알약 잘림, `.btn-fab-game-chat` 튐 | **PC: Docked Grid(Zen 단축키 `Z`) / Mobile: 2인 슬림 1줄 바 or `[👥 N]` 드롭다운 시트** |
| **인게임** | `.gsp-avatar` / `.gsp-tag` | 2px 흰 테두리 + 그림자 + `999px` 알약 배지 + 인라인 `font-weight:700` | 클린 원형 아바타 + 간결한 텍스트 상태 1줄(현재 턴은 좌측 `3px` 브랜드 바) |
| **모달** | `#setup-modal` (방 만들기/코드 입장) | 게임 탭에서 누르지 않으면 원하는 게임으로 바로 바꾸기 불편 | **방 만들기 모달 내부에 게임 선택 드롭다운/퀵 칩 추가!** 공개/비밀·비밀번호·최대 인원을 Toss 폼 행으로 정돈 |
| **모달** | `#profile-modal-backdrop` | 상단 `전적`/`코인` 알약 중첩, 아바타 선택 그리드와 색상 원형 크기 불균형 | 깔끔한 프로필 프리뷰 + 닉네임 + 로그인 연동 행 + 아바타/배경색 선택 + 하단 고정 `[취소 | 저장]` |
| **모달** | `#overlay-settings` | `version-pill` 2곳 중복, `about-card` 외 `AGRULES.md` 스크롤 Changelog 유지 필수 | **5절(AGRULES) 규칙 준수!** 고정 높이 `overflow-y: auto` 업데이트 내역 박스 유지 + 포인트 색상 5종 정제 + `라이트 / 다크 / 시스템` 3단 테마 추가! |
| **모달** | `#overlay-result` | `대기실로 돌아가기` 단일 버튼, 승/패/무 시각 대비 약함 | 승/패/무 명확한 아이콘+색상+점수 비교표+EXP 게이지 변화 애니메이션+코인 획득 요약 + `대기실로` (추후 `바로 다시 하기`) |
| **모달** | `#overlay-loading` | 단계별 연결 상태가 단순 텍스트뿐 | 3단계 인라인 진행 표시(방 확인 → P2P 연결 → 동기화) + 실패 시 원인별 해결 팁 + `다시 시도` / `취소` |
| **모달** | `#stats-modal` | `stats-summary` 5칸 빽빽함, 모바일 360px 글씨 답답 | 상단 요약 4칸(판수·승·패·승률, 무승부는 서브 표기) + 게임별 플레이 수 내림차순 리스트(`ListRow`) |
| **팝업** | `#room-invite-popup` | 상단 중앙 플로팅 시 인게임 헤더와 겹침 | PC: 우측 하단 슬림 카드 토스트 / Mobile: 상단 Safe Area 아래 컴팩트 카드(스와이프 닫기) |
| **팝업** | `#host-action-dropdown` | 마우스/터치 위치 계산 시 화면 우측/하단 잘림 가능 | PC: 뷰포트 클램프 팝오버 / Mobile: **액션 바텀시트**(전적 보기 / 방장 위임 / 강퇴하기 / 취소) |
| **토스트** | `.toast` | `bottom: 26px`라 모바일 하단 탭바/CTA를 가림! | **PC: 하단 중앙 `24px` / Mobile: 하단 탭바·CTA 위 `calc(var(--mob-tabbar-h) + 16px + var(--sab))`** |

---

## 10. 상점 코스메틱 66종 호환 및 시각 오염 방지 전략

> 기존 유저(및 Supabase 저장 데이터)가 구매·장착한 **66종 아이템(닉네임 11 · 프로필 카드 26 · 말풍선 8 · 아바타 테두리 14 · 승리 세레머니 7)**의 ID와 하위 호환성은 **100% 보존**하면서, 이들이 플랫폼의 토스급 깔끔함을 망치지 않도록 **격리 설계(Containment)**한다.

### 10.1 4대 격리 원칙

1. **ID/저장 스키마 불변**: `arcade_profile_card`, `arcade_name_color`, `arcade_chat_bubble`, `arcade_avatar_frame`, `arcade_victory_effect` 등 localStorage/Supabase/Firebase/P2P 키 값 완전 유지.
2. **레이아웃 침범 금지 (`cosmetics.css`)**:
   - 프로필 카드 테마(`.pcard-theme-*`)는 **배경·텍스트 색·미세 오버레이만** 담당하고, `border-radius`, `padding`, `box-shadow`, `font-size`, `height`는 플랫폼 컴포넌트가 통제한다.
   - `!important` 270개를 `@layer cosmetics` + 단일 슬롯 변수(`--card-bg`, `--card-fg`, `--card-sub`, `--card-track`, `--card-fill`, `--card-border`)로 치환해 **0건**에 가깝게 정리한다.
3. **명도 기반 단일 토글 (`data-card-tone`)**:
   - 기존 `app-tokens.css:278-286`의 괴기한 `:not(.pcard-theme-a):not(.pcard-theme-b)...` 17중 연쇄를 폐기하고, `SHOP_PROFILE_CARDS` 메타에 `tone: 'light' | 'dark'` 속성을 추가한다!
   - 어두운 카드면 자동으로 보조 텍스트/EXP 트랙/편집 아이콘이 밝은 잉크로 전환된다 (WCAG 대비 자동 보장).
4. **무지개/프리뷰 일치 버그 수정**:
   - `nickname-rainbow`를 **단일 CSS 정의**로 통합한다 (권장: 눈 아픈 `steps(1)` 점멸 대신 **부드럽고 차분한 6색 그라데이션 텍스트** — `prefers-reduced-motion` 시 정적 그라데이션).
   - 상점 미리보기 컴포넌트 = 실제 로비/채팅/대기실 컴포넌트와 **동일 클래스** 사용.

### 10.2 카테고리별 시각 리파인 기준

| 카테고리 (수량) | 기존 문제 | v5.0 리파인 정책 |
|---|---|---|
| **닉네임 색상 (11)** | 밝은 색(`실버 #94a3b8`, `골드 #f59e0b`)이 라이트 모드에서 안 보임, 무지개 불일치 | 라이트/다크 자동 대비 보정(`--nc-light` / `--nc-dark` 또는 미세 명도 조정), 무지개 프리뷰=실착 통일 |
| **프로필 카드 (26)** | 26종 중 네온·과한 패턴이 다수, `online-user-item` 호버/글씨 깨짐, 1px 테두리 중복 | **26종 모두 유지**하되 `tone` 메타 명시, 과한 글로우/3px 테두리 제거, **호스트 카드(방 목록 행)**에서는 **작은 배경 스와치/칩**만 적용해 리스트 정렬 리듬 보호! |
| **말풍선 (8)** | 일부 말풍선 꼬리/테두리가 채팅 간격 파괴 | 채팅 컨테이너 패딩/최대 폭은 플랫폼 고정, 내부 배경·보더·글씨색만 변경 |
| **아바타 테두리 (14)** | 네모난 레트로 픽셀 테두리 등이 원형 아바타·레벨 배지와 겹침 | `padding/outline-offset` 규칙화 및 레벨 배지 `z-index` 분리로 겹침 0건 |
| **승리 세레머니 (7)** | 미리보기 버튼 위치 어색, `reduce-motion` 미체크 | 캔버스 FX는 `html.reduce-motion` 시 간결한 정적 축하 연출로 폴백, 상점 미리보기는 카드 내부 `재생` 버튼 1개로 통일 |

---

## 11. 20종 게임 인게임 UI 통일 및 개별 개편 감사표

> **중요**: 20종 게임의 핵심 게임 로직/물리/P2P 프로토콜은 **건드리지 않는다.** 단, 플랫폼 크롬과 맞닿는 **상단 정보바 · 보드 여백 · 인라인 스타일 · 모바일 터치 영역 · 턴 표시 · 종료 UI**를 v5.0 토큰과 공통 `.game-stage` 계약에 맞춘다.

### 11.1 공통 인게임 스테이지 계약 (`.game-stage`)

모든 게임 모듈이 `#game-content` 내부에 따라야 할 4가지 표준 슬롯:

```text
1. .gs-hud     (선택, 높이 36~44px): 현재 턴 / 타이머 / 라운드 / 핵심 점수 1줄 요약 (2중 헤더 금지!)
2. .gs-board   (필수, flex: 1):       보드/캔버스/테이블 본체 (PC·모바일 모두 가로 잘림 0)
3. .gs-tray    (선택):                내 손패/말/타일/남은 아이템
4. .gs-actions (선택, 모바일 엄지):   게임 내 확정 액션(던지기/베팅/제출/확인)
```

### 11.2 20종 게임 전수 감사 및 개편 계획

| # | 게임 (`key`) | 인원 | 인라인/레거시 위험도 | 모바일 핵심 이슈 | v5.0 개편 포인트 |
|---:|---|---:|---|---|---|
| 1 | **오목** (`gomoku`) | 2 | 낮음 (인라인 1) | 정보바+바둑판 높이 합산 시 하단 약간 타이트 | `.gs-hud` 1줄화, 원목 보드 질감 유지, 착수 포커스링 `--brand-solid` |
| 2 | **체스** (`chess`) | 2 | 낮음 (인라인 1) | 시계바+보드+기물 잡은 목록 여백 | Lichess 스타일 극한 단순화: 상대 시계 / 보드 / 내 시계 3단 풀핏 |
| 3 | **원 체스** (`onechess`) | 2 | 낮음 (인라인 1) | 카드 선택 영역과 보드 간 비율 | 체스 규격과 동일 보드 스케일 + 하단 컴팩트 카드 트레이 |
| 4 | **장기** (`janggi`) | 2 | **높음 (인라인 12)** | 9×10 비율이라 세로 길이 초과 주의 | 인라인 스타일 → `css/games/janggi.css` 분리, SVGs 기물 선명도 유지 |
| 5 | **알까기** (`alkkagi`) | 2 | **중간 (인라인 8)** | 드래그 조준 시 브라우저 스크롤 간섭 | `touch-action: none` 명시 강화, 인라인 제거, 슬링샷 가이드 깔끔화 |
| 6 | **쿼리도** (`quoridor`) | 2 | 낮음 (`games.css`) | 벽 설치 9×9 터치 오작동 위험 | 벽/이동 토글 버튼을 모바일 하단 엄지 영역 `.gs-actions`로 고정 |
| 7 | **윷놀이** (`yutnori`) | 2~4 | **높음 (`game-boards.css` 904줄)** | 3D 윷 매트+보드+대기말 3단 과밀 | `game-boards.css` `!important` 정리, 2단 보관함 높이 정리, 턴 배지 단일화 |
| 8 | **요트 다이스** (`yacht`) | 2~4 | **높음 (`game-boards.css` 768줄)** | 3D 주사위+점수표 세로 스크롤 발생 | PC 좌(3D) · 우(점수표) 2단 유지 / 모바일 탭 또는 상하 컴팩트 점수표, 미사용 `yacht_recovered.js` 아카이브 |
| 9 | **섯다** (`seotda`) | 2~5 | 보통 (`games.css`, 인라인 1) | 베팅 버튼 8종이 360px에서 2줄 깨짐 | 이미 훌륭한 플랫 모포 테이블 유지, 모바일 베팅 버튼 2행 4열 균일 그리드 |
| 10 | **블랙잭** (`blackjack`) | 2~5 | 낮음 (인라인 3) | 딜러/유저 카드 및 액션 버튼 정렬 | Hit/Stand/Double 버튼을 하단 고정 `.gs-actions`로 통일 |
| 11 | **컬러원** (`colorone`) | 2~6 | 보통 (`games.css`, 인라인 1) | 손패 많을 때 가로 스크롤 가시성 | 손패 겹침 간격 터치 최적화, 현재 색상 인디케이터 1곳 선명화 |
| 12 | **타일 러미** (`tilerummy`) | 2~4 | 보통 (`games.css`, 인라인 1) | 테이블 그리드+2열 개인 랙 좁음 | 모바일 타일 최소 탭 크기 보장, 컨트롤 버튼(`정렬/취소/완료`) 하단 고정 |
| 13 | **코드 브레이커** (`codebreaker`) | 2~4 | 보통 (인라인 3) | 타일 추리 키패드 & 보드 스크롤 | 숫자 선택 키패드 하단 밀착, 잉크-팝 하드 그림자를 소프트 입체감으로 정제 |
| 14 | **캐치마인드** (`catchmind`) | 2~8 | **최상 (인라인 49!)** | 캔버스+팔레트+브러시+타이머+정답입력 과밀 | **최우선 리팩토링**: 49개 인라인 스타일 → CSS 클래스 이관, 모바일 팔레트/도구 슬림 1줄+키보드 대응 |
| 15 | **스무고개** (`twentyq`) | 2~8 | **높음 (인라인 11)** | 질문 로그+입력+O/X 버튼 혼잡 | Toss형 채팅 리스트(Q/A 버블) + 하단 고정 O/X/모름 액션 바 |
| 16 | **끝말잇기** (`wordchain`) | 2~8 | 낮음 (인라인 1) | 키보드 오픈 시 현재 제시어 잘림 | `--vv-height` 연동, 이전 단어 칩 가로 슬림 유지 + 입력창 하단 고정 |
| 17 | **사과게임** (`apple`) | 2~8 | 낮음 (인라인 3) | 10×17 세로 그리드 드래그 정확도 | `touch-action: none` 유지, 상단 HUD 36px로 압축해 사과 타일 최대화, 상대 라이브 뷰어 모달 v5.0 통일 |
| 18 | **베스킨라빈스 31** (`baskin31`) | 2~8 | 낮음 (인라인 1) | 1~3 버튼 크기 균일성 | 중앙 대형 숫자 카운터(`tabular-nums`) + 하단 3분할 대형 버튼 |
| 19 | **타자연습 대결** (`typing`) | 2~8 | **중간 (인라인 6)** | 가상 키보드 오픈 시 진행 바 밀림 | 인라인 제거, 상대 진행 바를 슬림 2px 트랙형 리스트로 현대화 |
| 20 | **지뢰찾기** (`minesweeper`) | 2~8 | **중간 (인라인 5)** | 깃발/오픈 전환, 터치 롱프레스 오작동 | 깃발/파기 토글을 하단 중앙 세그먼트, 상대 라이브 뷰어 모달 v5.0 통일 |

### 11.3 `css/games.css` (217KB / 9,081줄) 관리 계획
- Phase 1~5에서는 **지연 로드 구조(`GAMES_CSS_URL`)를 유지**하되, `tokens.css`의 레거시 변수 별칭 브리지(`--green` → `--brand-solid` 등 임시 alias)를 제공해 20종 게임이 **단 하루도 깨지지 않도록** 한다.
- Phase 6에서 **인라인 스타일 최다 상위 6종(`catchmind`, `janggi`, `twentyq`, `alkkagi`, `typing`, `minesweeper`)** 및 `game-boards.css` 4종(`yutnori`, `yacht`, `janggi`, `alkkagi`)의 하드 그림자·검정 테두리·`!important`를 일괄 정리한다.
- 장기(`v5.1+`): 게임 실행 시 **해당 게임 CSS 1개만 로드**(`css/games/<key>.css`, 개당 5~20KB)하여 초기/전환 전송량을 90% 절감한다.

---

## 12. 브랜드 에셋 · 파비콘 · OG 이미지 · 20종 커버 아트 디렉션

### 12.1 브랜드 마크 & 파비콘 리파인 (`favicon.svg`, `favicon.png`, `favicon.ico`)

- **현재 문제**: `favicon.svg`는 `#10b981` 둥근 사각형에 **`stroke="#111111" stroke-width="24"`** 두꺼운 검정 네오브루탈 윤곽선이 남아 있어 v5.0 토스-클린 크롬과 정면 충돌한다!
- **v5.0 리파인**:
  - **24px 검정 테두리 완전 제거**.
  - 깔끔한 **단색 `#00a86b` 스퀘클/라운딩 사각형(`rx="116"`) + 정밀 정렬된 순백 세모·동그라미·네모 심볼**(광학 중심 보정, 여백 균일).
  - 다크/라이트 브라우저 탭 모두에서 또렷한 대비 확보 (`#00a86b`는 흰/검 탭 양쪽 모두 시인성 우수).
  - `favicon.png`(192/512), `favicon.ico`, `og-image-v3.png`, `og-image-invite-v3.png` 일괄 재생성(카카오톡 OG 캐시 우회용 쿼리 버전 갱신).

### 12.2 20종 게임 커버 아트 시스템 통일 (`assets/covers/*.svg`)

**현재 불일치**: `gomoku.svg`(2px 검정 테두리 + 가짜 원형 그림자), `yacht.svg`(플랫 무테), `catchmind.svg`(두꺼운 6px 흰 보드 선화), `seotda`(유일하게 HTML/CSS 복합 씬 — 예외 처리 CSS가 7개 셀렉터에 복제!).

**v5.0 커버 아트 가이드라인 ("Editorial Casual Tabletop")**:
1. **규격 100% 통일**: **20종 전원** `assets/covers/<key>.svg`, `viewBox="0 0 480 300"` (정확히 16:10, `width="960" height="600"`).
   - `seotda.svg`도 실제 화투 2장을 SVG `<image>`/`<g>`로 깔끔하게 내장한 **정식 단일 파일**로 제작 → `game-covers.js`의 `isComposite` 분기와 `app-tokens.css`의 `.seotda-scene` 7중 `!important` **전량 삭제**!
2. **시각 문법 통일**:
   - **텍스트/숫자 배지 금지** (커버 안에 게임 제목·`2인`·`NEW` 절대 삽입 금지).
   - **과한 검정 외곽선(`#111`) 금지**: 기물/카드 테두리는 배경 대비 미세 톤(`1~1.5px`) 또는 소프트 단색 그림자(`rgba(0,0,0,0.12~0.18)`, 동일 광원: 우하단 `+2px, +4px`).
   - **핵심 오브젝트 1~3개 클로즈업 구성** (예: 오목=바둑판 교차점 위 흑/백 돌 4~5개 대각선, 요트=주사위 3개, 캐치마인드=깨끗한 스케치 1개+미니 브러시 도트, 사과게임=빨간 사과 타일 3×3 클로즈업, 지뢰찾기=깔끔한 숫자 `1`/`2`와 깃발 1개).
   - **팔레트 조화**: 20개 커버를 한 그리드에 놨을 때 어느 하나가 형광으로 튀지 않도록 채도(S: 30~65%)와 명도 대비를 **동일 무드보드**로 튜닝.
   - **파일 최적화**: 커버당 목표 `< 4KB` (`svgo` 수준 최적화), 단 `janggi.svg`/`chess.svg`처럼 기물 디테일이 필요한 경우 `< 8KB`.

### 12.3 OG 이미지 (`og-image-v3.svg` / `og-image-invite-v3.svg`)
- 라이트 쿨 뉴트럴(`#f4f5f7`) 바탕 + 좌/상단 리파인 브랜드 마크 + 굵고 단정한 `가치아케이드` 워드마크 + 우측/하단 3~4개 게임 커버 미니 타일 정갈한 배열 (또는 미니멀 심볼 중심).
- 초대용 `og-image-invite-v3.png`: `"방으로 초대되었어요"` 1줄 + 브랜드 심볼.

---

## 13. 마이크로카피 · 다국어(i18n) · 접근성(A11y) 기준

### 13.1 토스형 × 게임형 한국어 보이스 & 톤 가이드

| 원칙 | Bad (기존 AI/관료투) | Good (v5.0 가치아케이드 톤) |
|---|---|---|
| **자명한 설명 삭제** | `로비 전체 채팅방입니다. 자유롭게 대화해보세요!` | *(삭제 — 빈 채팅일 때만 `첫 메시지를 남겨보세요.`)* |
| **군더더기 접두사 제거** | `Tip - 방 코드를 눌러 초대 링크를 복사할 수 있습니다.` | *(방 코드 옆 복사 아이콘 + 클릭 시 `초대 링크를 복사했어요`)* |
| **종결어미 통일 (친근한 해요체 / 명사 버튼)** | `연결 중...` / `진행하시겠습니까?` / `대결에서 승리했습니다.` | 버튼=`방 만들기`/`입장`/`저장`, 안내=`연결하고 있어요`/`방을 나갈까요?`/`이겼어요!` |
| **실패·비활성 원인 즉시 안내** | `구매` (비활성만 처리 또는 복잡한 괄호) | `300 코인이 더 필요해요.` |
| **일관된 용어 통일** | `공방`/`로비`, `방 대기실`/`대기실`/`대기방`, `환경 설정`/`설정`, `관전`/`실시간 관전 중` | **`로비` · `대기실` · `게임` · `상점` · `친구` · `설정` · `관전`** 으로 전역 통일! |

### 13.2 i18n 구조 개선 (7개 언어 회귀 방지)
- 현재 `index.html`에 `data-i18n`이 5곳뿐이고 `js/i18n.js`가 DOM 텍스트 노드를 자동 감시 치환한다.
- **v5.0 원칙**:
  - 신규/교체되는 **모든 쉘 HTML 요소**에 명시적 `data-i18n` 키를 부여한다 (`locales/ko.json`, `locales/en.json` 우선 완벽 동기화, 나머지 5개 언어는 Phase 8 또는 점진 업데이트).
  - `RAW_TEXT_MAP`에는 변경된 문구 매핑을 함께 갱신해 타 언어 사용자 화면이 깨지지 않도록 한다.
  - 게임명·UI 전환 시 `gameKey`로 동작하게 바꿔(5.4절 참조), 언어 변경 시 커버 이미지가 초기화되는 잠재 버그를 원천 제거한다.

### 13.3 접근성(A11y) 기준
- **명도 대비**: 모든 본문/캡션/버튼 **WCAG AA 4.5:1 이상** (큰 텍스트 3:1+). 특히 `--brand-on-solid` 다크 모드 검증.
- **터치 타깃**: 모바일 모든 인터랙션 요소 **최소 `44×44px`** (시각적으로 작아도 투명 `padding`으로 히트영역 확보).
- **포커스 링**: `:focus-visible { outline: 2px solid var(--brand-solid); outline-offset: 2px; }` — 마우스 클릭 시 지저분한 박스 없이 키보드 사용자에게만 선명히 노출.
- **ARIA**: 모달 `role="dialog" aria-modal="true"`, 탭 `role="tablist" / role="tab" aria-selected`, 토스트 `aria-live="polite"`, 바텀시트 열릴 때 포커스 트랩 및 닫힐 때 트리거 복귀.
- **모션 축소**: `prefers-reduced-motion: reduce` 자동 연동 + 설정 탭 `시각 효과` 토글 유지.
- **글꼴 확대**: 설정의 `글꼴 크게` 옵션(`html[data-font-scale="large"]`)에서 레이아웃 깨짐 없이 1.09x 스케일링.

---

## 14. 단계별 실행 로드맵 (Phase 0 ~ Phase 8)

> **버전 전략 (`AGRULES.md` 준수)**: 대규모 구조 전면 개편이므로 **Major `v5.0.0`**으로 진행한다. 작업 중에는 단계별 브랜치(`feat/v5-ui-overhaul`)에서 작업하며, 각 Phase 완료마다 검증·커밋·변경 기록을 남긴다. (최종 병합 시 `index.html` 업데이트 내역 박스와 `README.md` 모두 `v5.0.0`으로 일괄 동기화!)

```mermaid
flowchart LR
  P0["Phase 0<br/>기반·토큰·기준선"] --> P1["Phase 1<br/>분리 쉘 & UIBridge"]
  P1 --> P2["Phase 2<br/>데스크톱 쉘 구현"]
  P1 --> P3["Phase 3<br/>모바일 쉘 구현"]
  P2 --> P4["Phase 4<br/>공용 모달·상점·코스메틱"]
  P3 --> P4
  P4 --> P5["Phase 5<br/>커버 20종·브랜드·아이콘"]
  P5 --> P6["Phase 6<br/>20종 게임 인게임 정리"]
  P6 --> P7["Phase 7<br/>카피·i18n·A11y·모션"]
  P7 --> P8["Phase 8<br/>QA·정리·v5.0.0 출시"]
```

### Phase 0 — 준비, 기준선 캡처 & 토큰/아키텍처 토대 (`v5.0.0-alpha.0`)
- **목표**: 안전망 확보 및 v5.0 디자인 시스템 파일 신설 (기존 화면 동작 무변경).
- **작업 내역**:
  1. `git checkout -b feat/v5-ui-overhaul` 브랜치 분기.
  2. 현행 `v4.9.0` 주요 화면(로비/게임/상점/친구/대기실/인게임 × PC 1440×900 · 1280×720 · Mobile 390×844 · 360×740 × 라이트/다크) 기준선 스크린샷 캡처(`docs/baselines/`).
  3. 16장 의사결정 항목(Open Decisions) 사용자 최종 확정.
  4. `css/tokens.css`, `css/base.css`, `css/components.css` 신설 (`@layer` 선언, 라이트/다크, 5종 액센트, 타이포, 라운딩, 버튼/`ListRow`/탭/인풋/스위치).
  5. `js/core/viewport-mode.js`, `js/core/ui-bridge.js` 신설 (`data-shell`, `data-input`, `data-orient`, `data-kb`, `--vv-height` 세팅).
  6. Anti-Slop 자동 점검 스크립트(PowerShell) 작성 (`scripts/check-anti-slop.ps1` — `!important`, 하드코딩 hex, `999px`, `backdrop-filter`, 검정 테두리 검사).
- **완료 게이트**: 토큰 문서와 CSS 일치, 기존 앱 100% 정상 구동, 기준선 캡처 완료.

### Phase 1 — `MutationObserver` 제거 & 데이터 계약 분리 (`v5.0.0-alpha.1`)
- **목표**: `js/app.js`가 DOM을 직접 사후 변조하지 않고 `UIBridge`로 상태 이벤트를 발행하게 연결.
- **작업 내역**:
  1. `js/ui/game-covers.js` 확장 → `GameCatalog` 단일 출처 (`key`, `title`, `desc`, `players`, `min`, `max`, `cats`, `featured`, `cover`, `isTurnBased`).
  2. `js/app.js`에서 방 목록 갱신(`rooms:updated`), 접속자 갱신(`users:updated`), 대기실 게임 변경(`room:gameChanged`), 플레이어 목록 갱신(`room:playersUpdated`), 상점 갱신(`shop:updated`), 채팅 수신(`chat:received`), 모달 트리거를 `UIBridge` 호출로 연결.
  3. `SHOP_PROFILE_CARDS` 26종에 `tone: 'light' | 'dark'` 메타 추가.
  4. `ACCENT_PRESETS` 키·명칭 정리 + 기존 `localStorage` 값 자동 마이그레이션 함수 구현.
  5. `compat-stubs` 참조 14곳을 `UIBridge` 호출로 치환 준비.
- **완료 게이트**: `MutationObserver` 0개 상태에서도 모든 P2P/Firebase/Supabase 기능이 정상 작동.

### Phase 2 — 데스크톱 전용 쉘 전면 구현 (`v5.0.0-alpha.2`)
- **목표**: 961px+ 화면에서 완전히 새로운 **좌측 사이드바 + 도킹 워크스페이스** 완성.
- **작업 내역**:
  1. `css/shell-desktop.css`, `js/ui/shell-desktop.js` 작성.
  2. `js/ui/views/` 5개 뷰의 데스크톱 렌더러 작성(로비 `ListRow`·인라인 코드 입장, 게임 5/4/3열 그리드+검색+정렬, 상점 프리뷰 스트립+4열, 친구 2단 분할, 대기실 3열 도킹 Grid).
  3. 인게임 `screen-game`을 `position: fixed`에서 CSS Grid 도킹으로 전환(Zen 모드 단축키 `Z`, 채팅 토글 `C`).
  4. 단축키(`/`, `1~4`, `C`, `Z`, `Esc`) 및 호버 인터랙션 구현.
- **완료 게이트**: `961px`, `1180px`, `1280px`, `1440px`, `1920px`에서 겹침/잘림/스크롤 중첩 0건.

### Phase 3 — 모바일 전용 쉘 전면 구현 (`v5.0.0-alpha.3`)
- **목표**: ≤960px 화면에서 **토스 미니앱급 엄지 UX** 완성 + `compat-stubs` 삭제.
- **작업 내역**:
  1. `css/shell-mobile.css`, `js/ui/shell-mobile.js` 작성.
  2. 상단 `52px` 미니멀 헤더 + 하단 `60px` 4탭바(스크롤 위치 보존).
  3. 로비: `56px` 1줄 프로필 + 컴팩트 2줄 열린 방 행 + 2열 인기 게임 + **하단 고정 `[방 만들기 | 코드 입력]` 듀얼 CTA**.
  4. 친구 탭 3단 세그먼트(`접속 중`/`내 친구`/`받은 신청`).
  5. 대기실: **가로형 `104×65` 히어로 + `[변경]` + 2열 좌석 + 하단 고정 CTA**.
  6. 인게임: **2인 슬림 대전 바 / 다인원 `[👥 N]` 시트 + 가로모드(`data-orient="landscape"`) 압축**.
  7. 바텀시트 공통 컴포넌트(드래그 핸들, 스와이프 닫기, `--vv-height` 가상 키보드 대응, 포커스 트랩).
  8. `index.html`에서 `.compat-stubs`/`.compat-hidden` **전량 삭제** 및 구 `app-tokens.css`, `app-desktop.css`, `app-mobile.css`, `ui-router.js` 폐기.
- **완료 게이트**: `360×740`, `390×844`, `430×932`, 가로 `844×390`, `768×1024`에서 가상 키보드 열림 포함 잘림 0건.

### Phase 4 — 공용 모달 · 상점 · 코스메틱 66종 정리 (`v5.0.0-beta.1`)
- **목표**: 모든 모달을 토스 수준으로 통일하고 코스메틱 `!important` 270건 및 프리뷰 불일치 해결.
- **작업 내역**:
  1. 방 만들기 모달(내부 게임 선택 칩 추가), 코드 입장, 프로필, 전적(4칸 요약), 친구, 설정(`라이트/다크/시스템` + 5종 액센트 + `AGRULES.md` 업데이트 기록 박스 유지), 로그인, 확인, 로딩(3단계), 결과, 초대 팝업, 참가자 액션 메뉴(PC 팝오버 / Mob 바텀시트) 전면 리디자인.
  2. `css/cosmetics.css`를 `@layer cosmetics`로 재정비: `!important` 제거, `data-card-tone` 기반 명도 자동화, **무지개 닉네임 단일화(상점=실착 100% 일치)**, 아바타 테두리/레벨 배지 충돌 제거.
  3. 상점 중복 설명 삭제 및 실시간 **Hover/탭 실착 프리뷰 스트립** 탑재.
  4. `invite/index.html` v5.0 토큰 동기화.
- **완료 게이트**: 66종 상점 아이템 라이트/다크 양쪽에서 가독성·배치 정상, 코스메틱 `!important` 대폭 제거.

### Phase 5 — 브랜드 마크 · 아이콘 단일화 · 20종 커버 리마스터 (`v5.0.0-beta.2`)
- **목표**: 조잡함과 스타일 불일치를 끝내는 비주얼 디렉션 완성.
- **작업 내역**:
  1. `favicon.svg` 24px 검정 테두리 제거 → 클린 에메랄드 스퀘클 + 심볼. `favicon.png`(192/512), `favicon.ico`, `og-image-v3.png`, `og-image-invite-v3.png` 재생성 및 `index.html`/`invite/index.html` 메타 갱신.
  2. `assets/covers/seotda.svg` 정식 단일 SVG 제작 → `isComposite` 예외 및 `.seotda-scene` 7중 `!important` 삭제.
  3. 나머지 19종 커버 SVG를 동일 Editorial Casual Tabletop 규격(무테/소프트 섀도우/조화 팔레트/무배지/480×300)으로 리마스터.
  4. FontAwesome CDN 의존을 **로컬 Lucide SVG 스프라이트**로 교체(초기 외부 요청/용량 절감) + Twemoji 4종 `assets/emoji/` 로컬 내장.
  5. `index.html` CSP 메타태그 정리(불필요해진 외부 CDN 도메인 축소, Three.js/PeerJS/Supabase/Firebase 유지 확인!).
- **완료 게이트**: 커버 20종을 한 그리드에 놨을 때 단일 디자이너 작품처럼 통일감 확보, 아이콘 톤 100% 일치.

### Phase 6 — 20종 게임 인게임 UI 및 스타일 정비 (`v5.0.0-rc.1`)
- **목표**: 플랫폼과 게임 화면의 이질감 제거, 최우선 인라인 스타일 청소.
- **작업 내역**:
  1. 인라인 최다 6종 정리: `catchmind.js`(49건), `janggi.js`(12건), `twentyq.js`(11건), `alkkagi.js`(8건), `typing.js`(6건), `minesweeper.js`(5건) → 클래스 기반 CSS 이관.
  2. `css/game-boards.css` 4종(윷놀이/요트/장기/알까기) `!important` 60개·검정 테두리·과한 그림자 리파인.
  3. `css/games.css` 내 레거시 하드코딩 색상(`#111111`, `#09090b`, 네온 그라데이션) 및 `999px` 알약 1차 일괄 정리(게임 정체성 있는 보드/카드 재질은 보존!).
  4. 20종 전수 `.gs-hud`/`.gs-board`/`.gs-actions` 높이 예산 검증(모바일 390×844에서 세로 스크롤 최소화).
  5. 미사용 `js/games/yacht_recovered.js` 삭제(Git 이력 보존) 확인.
- **완료 게이트**: 20종 게임 각각 PC/모바일 실제 플레이 + 관전 뷰어 + 종료 모달 정상 확인.

### Phase 7 — 마이크로카피 · 다국어(i18n) · 접근성(A11y) · 모션 폴리싱 (`v5.0.0-rc.2`)
- **목표**: 토스 수준의 문구·손맛·완성도 마무리.
- **작업 내역**:
  1. 공허한 안내문/중복 팁/구형 용어(`공방`, `환경 설정` 등) 전수 교정.
  2. 모든 신규 쉘 DOM에 `data-i18n` 부여, `locales/ko.json` & `locales/en.json` 완벽 동기화, `js/i18n.js` 7개 언어 매핑 보완.
  3. 키보드 탭 순서, `:focus-visible`, ARIA(`role`, `aria-selected`, `aria-live`, 포커스 트랩), `prefers-reduced-motion`, `large-text-scale` 점검.
  4. 채팅 연속 메시지 그룹화, 방 코드 복사 체크 피드백, 바텀시트 스프링 감쇠, 토스트 위치 정교화.
- **완료 게이트**: 키보드만으로 로비→방 만들기→설정→종료 가능, 영어 전환 시 깨짐/커버 누락 0건.

### Phase 8 — 종합 QA, 성능 최적화, Anti-Slop 게이트 & 출시 (`v5.0.0`)
- **목표**: 회귀 제로 확인 후 정식 배포 및 문서 최신화.
- **작업 내역**:
  1. 15장 QA 매트릭스 전수 실행(PC/모바일/라이트/다크/5종 액센트/20종 게임/멀티 2인+관전/개발자 봇).
  2. `scripts/check-anti-slop.ps1` 통과(0 violation).
  3. CSS/JS 캐시 버스팅 쿼리 `?v=5.0.0` 일괄 동기화.
  4. `index.html` 업데이트 내역 박스 최상단에 `[v5.0.0]` 기록 추가 및 `README.md` (`v1.11.4` → `v5.0.0`) 구조/변경 이력 최신화.
  5. `main` 병합 전후 콘솔 에러 0건, 404 0건 확인.
- **추후 마이너 로드맵**:
  - `v5.1.0`: `css/games.css` (217KB) → 게임별 지연 CSS(`css/games/<key>.css`) 완전 분할 + 결과창 `바로 다시 하기` 원클릭 재대결 + 최근 플레이한 게임 줄.
  - `v5.2.0`: PWA 매니페스트(`manifest.json`) + 홈 화면 설치 아이콘 + 모바일 앱형 전환 완성.

---

## 15. 검증 · QA 매트릭스 · 자동화 게이트 · 롤백 전략

### 15.1 뷰포트 & 환경 테스트 매트릭스

| 카테고리 | 테스트 해상도 / 환경 | 중점 검증 항목 |
|---|---|---|
| **PC 와이드** | `1920×1080`, `1440×900` | 좌측 사이드바 + 중앙 `max-width` 균형, 우측 채팅 도킹 시 비차단 줄어듦, 20종 5열 |
| **PC 일반/소형 노트북** | `1366×768`, `1280×720` | 인게임 보드 세로 잘림 0, 대기실 중앙 CTA 항상 노출, 4열 그리드 |
| **PC 창 분할** | `961×800` (데스크톱 하한), `960×800` (모바일 상한) | `960↔961px` 경계 전환 시 상태/입력값/방 연결 끊김 없음 |
| **태블릿** | `768×1024`, `1024×768` | 터치 타깃 44px+, 게임 커버 비율 유지 |
| **모바일 표준/소형** | `360×740`, `390×844`, `430×932` | 하단 탭바+CTA Safe Area, 열린 방 2줄 Row, 바텀시트 스크롤, 토스트 비겹침 |
| **모바일 가로** | `844×390` | `data-orient="landscape"` 슬림 헤더, 인게임 보드 최대화 |
| **가상 키보드** | iOS Safari / Android Chrome 키보드 오픈 | 채팅·끝말잇기·스무고개·타자연습·코드 입력창 가려짐 0건 |
| **테마 & 액센트** | 라이트 / 다크 / 시스템 × 5종 액센트 | `--brand-on-solid` 대비비 4.5:1+, 상점 66종 가독성 |
| **코스메틱 스트레스** | 긴 닉네임(6자 한글/특수), 300레벨 무지개 배지, 어두운/밝은 프로필 카드 | 아바타·배지 겹침 0, `data-card-tone` 자동 전환 |

### 15.2 핵심 기능 회귀 방지 테스트 (기능 손상 0 원칙)
- [ ] 익명 게스트 최초 접속 → 랜덤 고유 닉네임/동물/색상 생성 및 로비 접속자 표시
- [ ] Google 로그인 / 로그아웃 → Supabase 코인·전적·구매 아이템 동기화
- [ ] 방 만들기(공개/비밀+4자리) → 방 코드 복사 → `/invite/?code=XXXX` 새 탭/시크릿 창 참가
- [ ] 2인 / 4인 / 8인 게임 전환 시 정원·관전·`disabled-game` 상태 정상 반영
- [ ] 게임 진행 중 난입 → 관전 전환 → 인게임 참가자 목록 분리 표시
- [ ] 개발자 모드 봇 추가/추방 및 1인 테스트 정상 작동
- [ ] 20종 게임 각각 시작 → 1턴 이상 진행 → 종료 → 결과/EXP/코인 반영 → 대기실 복귀
- [ ] 채팅(로비/대기실/인게임) + 감정표현 4종 + 상대 프로필 클릭(전적/친구신청/방장 위임/강퇴)
- [ ] IP 보호 모드(TURN 중계), BGM/SFX 음량, 글꼴 크게, 시각 효과 끄기 정상 작동
- [ ] 다국어 전환(한국어 ↔ 영어 ↔ 일본어) 시 레이아웃/커버 깨짐 0건

### 15.3 성능 예산 (Performance Budget)

| 지표 | 현재 추정 (`v4.9.0`) | `v5.0.0` 목표 | 핵심 수단 |
|---|---:|---:|---|
| 초기 CSS 총량 (인게임 CSS 제외) | ~169KB (비압축) | **≤ 110KB** | 데드 CSS/중복 `!important` 제거, `@layer` 통합 |
| 외부 아이콘 CDN | FontAwesome 100KB+ + Twemoji 4회 | **0KB 외부 CDN** (로컬 스프라이트 ~18KB + SVG 4개 ~4KB) | Lucide 로컬 인라인 스프라이트 |
| 초기 렌더 DOM 후변조(CLS) | `MutationObserver` 3중 사후 삽입 | **CLS < 0.02** | `UIBridge` 단일 렌더 + `aspect-ratio: 16/10` 고정 |
| 20종 커버 SVG 총량 | ~27KB (19개, `seotda` 예외) | **≤ 55KB** (20개 단일 SVG 완비) | `svgo` 최적화, `decoding="async"` |
| `js/app.js` UI 결합도 | 10,451줄 단일 파일 | UI 뷰 코드 ~1,500줄+ 분리 | `js/ui/views/*.js` 점진 이관 |

### 15.4 롤백 & 안전 전략
- `feat/v5-ui-overhaul` 브랜치에서만 작업하고, `main`은 배포 안정 버전(`v4.9.0`)으로 유지.
- Phase 1~3까지는 `css/games.css`와 게임 JS 20종을 거의 건드리지 않아 **버그 발생 시 쉘 레이어만 즉시 롤백 가능**.
- 각 Phase 완료 시점마다 태그(`v5.0.0-alpha.1` 등)를 남겨 구간별 복구 가능.
- `localStorage` 키 마이그레이션은 **원본 키를 즉시 파괴하지 않고** 읽기 시 자동 매핑(구버전으로 되돌아가도 데이터 손실 없음).

---

## 16. 착수 전 확정할 의사결정 사항 (Open Decisions)

Phase 0을 시작하기 전에 아래 **6가지 결정**만 확정하면 바로 막힘 없이 실행할 수 있다. *(괄호 안은 본 기획서 권장 기본값)*

| # | 결정 항목 | 선택지 | 권장 기본값 | 이유 |
|---|---|---|---|---|
| **1** | **기본 브랜드 포인트 색상** | A. 에메랄드 `#00A86B` / B. 토스 블루 `#3182F6` / C. 코랄 `#E5484D` | **A. 에메랄드 `#00A86B`** | 파비콘·기존 정체성 계승 + 토스 클론/AI 블루 느낌 회피 + 보드게임 친화 |
| **2** | **데스크톱 허브 내비게이션 형태** | A. 좌측 사이드바 `220px` (Discord/Notion/Linear형) / B. 상단 1줄 헤더 `56px` | **A. 좌측 사이드바 `220px`** | 세로 공간 절약, 모바일 하단탭과 완전한 UX 분리, 프로필/CTA/메뉴 고정 질서 |
| **3** | **데스크톱 로비 우측 전체 채팅** | A. 1440px+ 기본 열림 / B. 항상 접힘(버튼으로 토글) | **A. 1440px+ 기본 열림, 이하 접힘** | 넓은 모니터에서 살아있는 아케이드 느낌 유지, 노트북은 시원한 여백 우선 |
| **4** | **기본 화면 테마** | A. 라이트 모드 고정(기존 유지) / B. OS 설정 따름(`시스템` 기본) | **B. `시스템` 기본** (`라이트/다크/시스템` 3단) | 토스·최신 웹 표준, 사용자가 다크/라이트 직접 선택 시 영구 고정 |
| **5** | **UI 아이콘 라이브러리 교체** | A. 로컬 Lucide SVG 스프라이트 (FA CDN 제거) / B. FontAwesome 6.5.1 유지 | **A. 로컬 Lucide SVG 스프라이트** | 토스급 얇고 균일한 선화, 외부 CDN 의존·로딩 제거, CSP 단순화 |
| **6** | **로비 추천("바로 시작하기") 8종 & 상점 코스메틱 톤** | A. 기존 66종 유지하되 명도/프리뷰만 정리 / B. 구식/네온 아이템 일부 단종·리파인 | **A. 66종 전부 보존 + 격리 리파인** | 기존 구매 유저/저장 데이터 호환성 100% 보장하면서 리스트 오염만 차단 |

---

*부록: 본 기획서 작성 시점(`v4.9.0`)에는 앱 런타임 코드나 버전 번호를 수정하지 않았습니다. 위 6가지 의사결정 확인 후 Phase 0(`feat/v5-ui-overhaul`)부터 순차 착수합니다.*


---

## 부록 A. 핵심 공용 컴포넌트 상세 명세 (`css/components.css`)

Phase 0~4에서 구현할 모든 공용 UI 프리미티브의 크기·상태·토큰·변형(Variant) 기준이다.

### A.1 Button (`ga-btn`)

| Variant | 높이 | 패딩 / 라운딩 | Default | Hover | Active (Pressed) | Disabled | 용도 |
|---|---|---|---|---|---|---|---|
| `primary` | `40px` (sm `32px`, lg `48px`) | `0 16px` / `8px` (`lg` `12px`) | `--brand-solid` / `--brand-on-solid` | `--brand-hover` | `--brand-pressed` + `scale(0.98)` | `--surface-subtle` / `--text-disabled` | 방 만들기, 게임 시작, 저장, 입장 |
| `secondary` | `40px` (sm `32px`, lg `48px`) | `0 14px` / `8px` | `--surface-subtle` / `--text-primary` | `--surface-hover` | `--surface-pressed` | `--surface-subtle` / `--text-disabled` | 취소, 관전 전환, 보조 액션 |
| `ghost` | `36px` | `0 10px` / `8px` | `transparent` / `--text-secondary` | `--surface-subtle` / `--text-primary` | `--surface-hover` | `opacity: 0.4` | 전체 보기, 닫기 텍스트 |
| `danger` | `40px` (sm `32px`) | `0 14px` / `8px` | `--status-live` / `#ffffff` | 밝기 `-6%` | 밝기 `-12%` + `scale(0.98)` | `--surface-subtle` / `--text-disabled` | 강퇴하기, 방 나가기 확인 |
| `danger-soft` | `32px` | `0 10px` / `8px` | `--status-live-soft` / `--status-live` | 대비 상승 | `scale(0.98)` | `opacity: 0.4` | 개발자 봇 추방, 삭제 |
| `icon` | `36×36px` (모바일 히트영역 `44×44px`) | `0` / `9999px` | `transparent` / `--text-secondary` | `--surface-subtle` / `--text-primary` | `--surface-hover` | `opacity: 0.35` | 설정, 채팅 토글, 닫기, 검색 |

> **규칙**:
> - 모든 버튼 `font-weight: 600` (`primary` `lg`만 `700`), `white-space: nowrap`, `min-width: 0`.
> - **로딩 상태**: 클릭 시 텍스트를 지우거나 폭이 흔들리지 않도록 `aria-busy="true"` + 중앙 스피너 오버레이(`opacity: 0` 텍스트 유지로 레이아웃 시프트 0).
> - **모바일 `Bottom CTA`**: `height: 50px`, `border-radius: 12px`, `font-size: 15px`, 좌우 패딩 `16px`.

### A.2 ListRow (`ga-row`) — 토스형 핵심 반복 패턴

방 목록 · 접속자 · 친구 · 전적 · 설정이 모두 이 단일 패턴에서 파생된다.

| 슬롯 | PC 기본 규격 | 모바일 기본 규격 | 설명 |
|---|---|---|---|
| 컨테이너 | `min-height: 60px`, `padding: 12px 16px` | `min-height: 64px`, `padding: 12px 14px` | 카드 중첩 금지, 행 사이는 `border-bottom: 1px solid var(--border-subtle)` |
| `leading` | `36~96px` 고정 폭 (`flex-shrink: 0`) | `36~72px` 고정 폭 | 게임 커버(`16:10`), 아바타(`36px`), 설정 라벨 |
| `content` | `flex: 1; min-width: 0;` | `flex: 1; min-width: 0;` | 1줄 `title` (`15px/600` 말줄임) + 최대 1줄 `meta` (`13px` `--text-tertiary`) |
| `trailing` | `flex-shrink: 0; gap: 8px;` | `flex-shrink: 0; gap: 6px;` | 단일 버튼 / 토글 / 숫자(`tabular-nums`) / chevron |
| 인터랙션 | 클릭 가능 행만 hover `--surface-subtle` | 탭 active `--surface-hover` (`80ms`) | 중첩 클릭(행 클릭 vs 버튼 클릭)은 반드시 `stopPropagation` 분리 |

### A.3 Tabs (`ga-tabs`) & Segmented Control (`ga-seg`)

- **언더라인 탭 (`ga-tabs`)**: 페이지 내 필터/카테고리 (`전체 / 공개 / 비밀`, 장르, 상점 5종).
  - 높이 `42px`, 하단 `1px solid var(--border-subtle)`, 활성 탭 하단 `2px solid var(--text-primary)` (브랜드 색 과다 사용 방지!).
  - 모바일 가로 스크롤 시 우측 `24px` 투명 페이드로 더 있음 표시.
- **세그먼트 컨트롤 (`ga-seg`)**: 이진/삼진 상태 전환 (방 만들기 vs 코드 입장, 공개 vs 비밀, 라이트/다크/시스템, 모바일 친구 3탭).
  - 외곽 `--surface-subtle` (`padding: 3px`, `radius: 10px`), 활성 버튼 `--surface-card` (`radius: 7px`, `--shadow-card`).

### A.4 Form Controls (`ga-input`, `ga-select`, `ga-switch`)

- **텍스트/검색 인풋**: 높이 `40px` (모바일 `44px`), 배경 `--surface-subtle`, 기본 테두리 없음(투명 `1px`), 포커스 시 배경 `--surface-card` + `border-color: var(--brand-solid)` + `box-shadow: 0 0 0 3px var(--brand-ring)`.
- **4자리 방 코드/PIN 인풋**: `letter-spacing: 0.32em`, `text-indent: 0.32em`, `font-variant-numeric: tabular-nums`, `inputmode="numeric"`, `autocomplete="one-time-code"`. 붙여넣기(`paste`) 시 숫자 외 문자 자동 제거 후 4자리 추출.
- **토글 스위치**: `44×26px` (`--radius-round`), 썸 `20×20px` 순백 + 미세 그림자, 꺼짐 `--border-default`, 켜짐 `--brand-solid`.

### A.5 CoverTile (`ga-cover-tile`)

- 컨테이너: 배경·테두리·그림자 **전혀 없음 (Frameless)**.
- 미디어 슬롯: `aspect-ratio: 16 / 10`, `border-radius: var(--radius-media)` (`10px`), `overflow: hidden`, 1px 안쪽 미세 테두리(`inset 0 0 0 1px rgba(0,0,0,0.06)`, 다크 모드 `rgba(255,255,255,0.06)`).
- 메타 1줄: `margin-top: 8px`, `display: flex; justify-content: space-between; align-items: baseline; gap: 6px;`.
  - 제목: `14px/600` `--text-primary` (PC 호버 시 `--brand-text`)
  - 인원: `12px/500` `--text-tertiary` `tabular-nums` (`2인`, `2~4인`, `2~8인`)

### A.6 Badge / Status Tag (`ga-tag`)

- 원칙: **텍스트 색 + 연한 배경**만 사용, 외곽선 없음, `border-radius: 6px` (`999px` 알약 금지!), `height: 20px`, `padding: 0 6px`, `font-size: 11px`, `font-weight: 700`.
- 종류:
  - `live` (`진행 중`): `--status-live-soft` / `--status-live`
  - `ok` (`준비 완료`): `--status-ok-soft` / `--status-ok`
  - `info` (`관전`): `--status-info-soft` / `--status-info`
  - `warn` (`비밀`): `--status-warn-soft` / `--status-warn`
  - `neutral` (`대기 중` / `만원` / `2인`): `--surface-subtle` / `--text-secondary`
- **금지**: `NEW`, `HOT`, `추천`, `인기` 같은 AI 포털성 장식 배지 난발 금지!

### A.7 Modal (PC) vs BottomSheet (Mobile)

| 속성 | 데스크톱 Dialog | 모바일 BottomSheet |
|---|---|---|
| 정렬 | 화면 정중앙 (`align-items: center; justify-content: center`) | 하단 밀착 (`align-items: flex-end; justify-content: stretch`) |
| 모서리 | `--radius-panel` (`16px` 4면) | `--radius-sheet` (`22px 22px 0 0`) |
| 상단 요소 | 제목 + 우측 `×` 닫기 | 중앙 그랩 핸들(`36×4px`) + 제목 + 우측 `×` 닫기 |
| 닫기 제스처 | 백드롭 클릭, `Esc`, `×` | 백드롭 클릭, `×`, **상단 핸들/헤더 아래로 90px+ 스와이프** |
| 내부 최대 높이 | `min(760px, 86dvh)` | `calc(var(--vv-height, 100dvh) - 36px - var(--sat))` |
| 푸터 | 우측 정렬 또는 50/50 2버튼 | `padding-bottom: calc(16px + var(--sab))`, 풀폭 또는 1:2 분할 |
| 진입 모션 | `opacity 0→1`, `scale 0.97→1` (`180ms`) | `translateY(100%)→0` (`240ms`, `--ease-standard`) |

---

## 부록 B. `js/core/ui-bridge.js` 상태 & 이벤트 계약 명세

`js/app.js`와 UI 쉘(`shell-desktop.js`, `shell-mobile.js`, `views/*.js`) 사이의 **유일한 통신 채널**이다. DOM을 `MutationObserver`로 훔쳐보는 코드를 0줄로 만든다.

### B.1 Core → UI 발행 이벤트 (App State Events)

| 이벤트명 | 페이로드 스키마 | 소비하는 뷰/쉘 |
|---|---|---|
| `viewport:changed` | `{ shell: 'desktop'\|'mobile', input: 'mouse'\|'touch', orient: 'portrait'\|'landscape', kbOpen: boolean, vvHeight: number }` | `shell-desktop`, `shell-mobile`, 인게임 보드 리사이저 |
| `nav:changed` | `{ page: 'rooms'\|'games'\|'shop'\|'people' }` | 사이드바/하단탭, 뷰 스크롤 복원, 검색 포커스 |
| `screen:changed` | `{ screen: 'home'\|'room'\|'game' }` | 쉘 전환, 채팅 드로어 자동 닫기, 단축키 스코프 |
| `profile:updated` | `{ nickname, level, exp, expNext, coins, avatarIcon, avatarColor, nameColor, profileCard, profileCardTone, avatarFrame, victoryEffect, isLoggedIn }` | 사이드바/모바일 프로필 행, 상점 잔고·프리뷰 스트립, 프로필 모달 |
| `rooms:updated` | `Array<{ code, gameKey, status: 'waiting'\|'playing'\|'full', isPrivate, playerCount, maxPlayers, hostName, hostAvatarIcon, hostAvatarColor, hostLevel, hostNameColor, hostCardTone }>` | `room-list-view` (PC 3존 Row / Mob 2줄 Row) |
| `users:updated` | `Array<{ key, name, level, avatarIcon, avatarColor, nameColor, profileCard, cardTone, avatarFrame, statsSummary, isMe }>` | `people-view` |
| `friends:updated` | `{ friends: [...], requests: [...], onlineCount: number }` | 사이드바/탭바 카운트 배지, 친구 뷰/모달 |
| `room:stateChanged` | `{ code, gameKey, isHost, isPlaying, isSpectating, rounds, sideOption, maxPlayers, players: [...], spectators: [...], isDevMode }` | `room-lobby-view`, `game-picker` |
| `game:stateChanged` | `{ gameKey, title, isSpectating, players: [...], spectators: [...], turnPlayerId, alerts: [...] }` | `screen-game` 헤더·좌측 참가자 레일·모바일 대전 바 |
| `chat:message` | `{ scope: 'lobby'\|'room'\|'game', id, senderId, senderName, isMe, text, bubbleClass, nameColor, time, isSystem }` | 채팅 뷰 (연속 발신자 그룹화, 안 읽은 배지) |
| `shop:updated` | `{ activeTab, coins, equipped, owned }` | `shop-view` (실착 프리뷰 스트립 동기화) |
| `ui:toast` | `{ message, tone: 'info'\|'ok'\|'warn'\|'error', durationMs? }` | 공용 토스트 (PC/Mob 안전 위치) |

### B.2 UI → Core 요청 액션 (User Intent Actions)

| 액션 메서드 | 인자 | 동작 |
|---|---|---|
| `UIBridge.navigate(page)` | `'rooms'\|'games'\|'shop'\|'people'` | 허브 뷰 전환 |
| `UIBridge.openSetup({ mode, gameKey })` | `{ mode: 'create'\|'join', gameKey? }` | 방 만들기/코드 입장 시트 오픈 |
| `UIBridge.joinRoom(code)` | `string (4 digits)` | 방 코드로 입장(비밀방 시 비밀번호 시트 자동 연결) |
| `UIBridge.createRoom(opts)` | `{ gameKey, isPrivate, password, maxPlayers }` | 방 생성 |
| `UIBridge.selectRoomGame(gameKey)` | `string` | 대기실 선택 게임 즉시 변경(방장 한정) |
| `UIBridge.toggleReady()` / `startGame()` / `toggleSpectate()` / `leaveRoom()` | — | 대기실 핵심 액션 |
| `UIBridge.sendChat(scope, text)` / `sendEmoji(scope, emoji)` | — | 채팅·감정표현 전송 |
| `UIBridge.openModal(name, payload)` | `'profile'\|'stats'\|'friends'\|'settings'\|'auth'\|'picker'\|'playerMenu'` | 공용 모달/시트 오픈 |
| `UIBridge.shopBuy(type, id)` / `shopEquip(type, id)` / `shopPreviewFx(effectKey)` | — | 상점 구매·착용·미리보기 |
| `UIBridge.addDevBot()` / `kickDevBot(botId)` | — | 개발자 모드 봇 제어 |

> **호환 안전 원칙**: 기존 `js/app.js` 로직을 한꺼번에 뜯지 않고, Phase 1에서는 **기존 함수 맨 끝에 `UIBridge.emit(...)` 한 줄씩 추가**하는 방식으로 저위험 연결한다.

---

## 부록 C. 20종 게임 커버 아트 리마스터 브리프 (`assets/covers/*.svg`)

**공통 규격**: `viewBox="0 0 480 300"`, `width="960" height="600"`, 텍스트·숫자 배지 금지(단, 카드/타일/지뢰 숫자 등 게임 기물 자체의 기호는 허용), `#111111` 2px 이상 굵은 외곽선 금지, 단일 우하단 광원 소프트 그림자(`rgba(0,0,0,0.14)`), 채도 균형 유지.

| # | 파일명 | 배경 톤 (Muted/Rich) | 핵심 오브젝트 (1~3개 클로즈업) | 기존 대비 주요 수정 |
|---:|---|---|---|---|
| 1 | `gomoku.svg` | 따뜻한 원목 `#E4C38F` | 교차선 5×3 클로즈업 + 흑/백 바둑돌 4개(부드러운 입체 광택) | 2px 검정 테두리·딱딱한 그림자 원 제거 |
| 2 | `chess.svg` | 세이지·크림 `#6F8E57` / `#EEEED2` | 2×2 체크 칸 + 모던 나이트/킹 기물 실루엣 2개 | 기물 여백/광학 중심 재정렬 |
| 3 | `onechess.svg` | 슬레이트 블루 `#DDE5F0` | 킹 1개 + 미니 액션 카드 1장 겹침 | 체스 커버와 패밀리 룩 통일 |
| 4 | `janggi.svg` | 밝은 비자목 `#E8C992` | 팔각형 초/한 기물(漢/楚) 2개 클로즈업 | 기물 5KB SVG 최적화 + 글자 선명화 |
| 5 | `alkkagi.svg` | 따뜻한 오동목 `#E6C792` | 백돌 1개가 흑돌을 향해 쏘는 깔끔한 점선 궤적 1줄 | 굵은 화살표/네온 효과 절제 |
| 6 | `quoridor.svg` | 다크 월넛 `#3E322B` | 크림 보드 칸 + 원목 벽 2개 + 빨강/파랑 폰 2개 | 대비비 정돈, 그림자 방향 통일 |
| 7 | `yutnori.svg` | 한지 베이지 `#F0E3C8` | 윷판 모서리+윷가락 4개(앞/뒤 혼재) 부감 | 딱딱한 테두리 제거, 한지 텍스처 단순화 |
| 8 | `yacht.svg` | 딥 펠트 그린 `#215C46` | 둥근 아이보리 주사위 3개(1/5/6, 빨간 1점) | 기존 양호 — 미세 그림자와 모서리 통일 |
| 9 | **`seotda.svg` (신규)** | 모포 에메랄드 `#165A40` | 실제 화투 1광·3광 벡터를 깔끔히 내장한 단일 SVG | **HTML 복합 씬(`isComposite`) 완전 폐기!** |
| 10 | `blackjack.svg` | 딥 포레스트 `#19523B` | 트럼프 A♠ + K♥ 2장 겹침(소프트 그림자) | 카드 비율/코너 라운딩 정돈 |
| 11 | `colorone.svg` | 차콜 슬레이트 `#252A34` | 빨강/노랑/초록/파랑 카드 3~4장 부채꼴 | 원색 채도 미세 다운, 깔끔한 플랫 |
| 12 | `tilerummy.svg` | 소프트 블루그레이 `#E7EEF5` | 아이보리 숫자 타일 `7 8 9` (빨강/파랑/노랑) | 실제 타일 질감(라운드 세라믹) 반영 |
| 13 | `codebreaker.svg` | 미드나잇 슬레이트 `#222936` | 블랙/화이트 숫자 타일 3개(`3` `?` `7`) | 네온 블루 글로우 제거 |
| 14 | `catchmind.svg` | 쿨 아이스 `#EAF1F6` | 스케치북 위 간결한 고양이 라인 드로잉 + 색점 3개 | 6px 과한 선화 → 4px 부드러운 마커 톤 |
| 15 | `twentyq.svg` | 소프트 인디고 `#EAEEFA` | 큰 물음표 말풍선 + O/X 작은 칩 | 단순 기호 균형·여백 확대 |
| 16 | `baskin31.svg` | 소프트 스카이 `#E8F2FC` | 아이스크림 콘/스쿱 없이 단정한 숫자 `31` 타일 2~3장 | 유아틱 요소 배제, 모던 보드 톤 |
| 17 | `wordchain.svg` | 오프화이트 `#F4F5F7` | 연결된 2개 단어 블록(`사과` → `과일` 도트/블록) | 최소 타이포(게임 핵심 상징 예외 허용) |
| 18 | `apple.svg` | 파스텔 리프 `#EEF5E6` | 깔끔한 빨강/초록 사과 타일 3×2 클로즈업(`4`+`6`) | 드래그 선택 박스 은은하게 표현 |
| 19 | `typing.svg` | 쿨 그레이 `#EDEFF2` | 기계식 키캡 3개(`G` `A` 또는 모던 무각 키) + 커서 | 기존 선 굵기/여백 리파인 |
| 20 | `minesweeper.svg` | 클래식 스틸 `#CBD5E1` | 3×3 정돈된 타일(열린 `1`, `2` + 빨간 깃발 1개) | 클래식 매력 유지 + 베벨 부드럽게 |

---

## 부록 D. `scripts/check-anti-slop.ps1` 자동 게이트 설계 (Phase 0 작성 예정)

Phase 0에서 아래 규칙을 자동 검증하는 스크립트를 추가해, 이후 매 Phase 수정마다 즉시 회귀를 차단한다.

```powershell
# check-anti-slop.ps1 (설계 청사진 — Phase 0에서 파일 생성)
# 검사 대상: css/tokens.css, css/base.css, css/components.css, css/shell-desktop.css, css/shell-mobile.css
# 실패 조건 (Exit 1):
#  1. !important 출현 (allowlist: .hidden, [hidden], .sr-only 라인 제외)
#  2. backdrop-filter 출현 (글래스모피즘 차단)
#  3. linear-gradient / radial-gradient / conic-gradient 출현 (코어 쉘 한정 차단)
#  4. border-radius: 999px (allowlist: --radius-round 변수만 허용, 용도 주석 검증)
#  5. #111111, #09090b, #000000 하드코딩 테두리
#  6. tokens.css 외 파일의 하드코딩 hex 색상 (#xxx / #xxxxxx)
#  7. font-size가 11px(0.6875rem) 미만인 선언
#  8. compat-stubs / compat-hidden / MutationObserver 잔존 여부 (Phase 3 이후 엄격 모드)
```

---

## 부록 E. Phase별 커밋 & 파일 변경 지도 요약

| Phase | 신규 생성 파일 | 수정 파일 | 삭제 / 아카이브 예정 | 버전 태그 |
|---|---|---|---|---|
| **0** | `css/tokens.css`, `css/base.css`, `css/components.css`, `js/core/viewport-mode.js`, `js/core/ui-bridge.js`, `scripts/check-anti-slop.ps1`, `docs/baselines/*` | — (무변경 안전 확인) | — | `v5.0.0-alpha.0` |
| **1** | `js/ui/game-catalog.js` (기존 `game-covers.js` 승격) | `js/app.js` (emit 추가 + `tone` 메타 + accent 마이그레이션) | `MutationObserver` 3개 (Phase 3에서 완전 해제) | `v5.0.0-alpha.1` |
| **2** | `css/shell-desktop.css`, `js/ui/shell-desktop.js`, `js/ui/views/*.js` | `index.html` (데스크톱 쉘 마크업) | — | `v5.0.0-alpha.2` |
| **3** | `css/shell-mobile.css`, `js/ui/shell-mobile.js` | `index.html` (모바일 쉘 마크업 + 스텁 삭제), `js/app.js` (직접 ID 호출 치환) | `.compat-stubs`, `css/app-tokens.css`, `css/app-desktop.css`, `css/app-mobile.css`, `js/ui-router.js` | `v5.0.0-alpha.3` |
| **4** | — | `css/cosmetics.css`, `js/ui/views/shop-view.js`, `invite/index.html`, `index.html` 모달군 | 중복 `pcard-theme` 규칙, `:not()` 17중 연쇄, `.room-ticket` 데드 CSS | `v5.0.0-beta.1` |
| **5** | `assets/covers/seotda.svg`, `assets/emoji/*.svg` (4), `assets/brand/icons.svg` (Lucide 스프라이트), `og-image-v3.*`, `og-image-invite-v3.*` | `assets/covers/*.svg` (19종 리마스터), `favicon.*`, `index.html` CSP & 메타, `invite/index.html` | `isComposite` 분기, `.seotda-scene` CSS, FontAwesome CDN 링크, Twemoji CDN 링크 | `v5.0.0-beta.2` |
| **6** | `css/games/catchmind.css` 등 (인라인 분리 필요분) | `js/games/{catchmind,janggi,twentyq,alkkagi,typing,minesweeper}.js`, `css/game-boards.css`, `css/games.css` | `js/games/yacht_recovered.js` | `v5.0.0-rc.1` |
| **7** | — | `locales/ko.json`, `locales/en.json`, `js/i18n.js`, `index.html` (`data-i18n`·ARIA) | 중복 팁 바/공허한 안내문 | `v5.0.0-rc.2` |
| **8** | — | `index.html` (업데이트 내역 + `?v=5.0.0`), `README.md`, `sitemap.xml` | 임시 디버그/베이스라인 정리 여부 결정 | **`v5.0.0`** |

---

## 부록 F. 용어 통일 사전 (Glossary)

v5.0 전역 UI·번역·코드 주석에서 아래 단일 표준 용어만 사용한다.

| 표준 용어 | 사용 금지 구형/혼재 용어 | 영문 (`en.json`) |
|---|---|---|
| **로비** | 공방, 메인, 홈, 방 목록 화면 | Lobby |
| **열린 방** | 방 리스트, 공개 서버 | Open Rooms |
| **게임** | 아케이드 목록, 전체 게임 | Games |
| **상점** | 스토어, 꾸미기 | Shop |
| **친구** | 사람, 피플, 접속자 탭 | Friends |
| **대기실** | 방 대기실, 대기방, 룸 | Waiting Room |
| **방 만들기** | 방 개설, 방 생성 | Create Room |
| **코드로 입장** | 코드 참가, 코드 입력 | Join by Code |
| **준비하기 / 준비 완료** | 레디, 대기 | Ready / Ready! |
| **관전** | 실시간 관전 중, 구경 | Spectate |
| **설정** | 환경 설정, 옵션 | Settings |
| **전적** | 기록, 스탯 | Stats |
| **업데이트 내역** | 변경 이력, 패치노트 | Changelog |
| **세레머니** | 승리 효과, 승리 FX | Victory FX |

---

*기획서 끝 — 본 문서는 GachiArcade `v5.0.0` 전면 UI/UX 개편의 단일 기준 문서(Single Source of Truth)로 사용한다.*
