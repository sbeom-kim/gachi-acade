/**
 * catchmind.js - 캐치마인드 (고성능 Stroke 벡터 기반 그림판 & 실시간 P2P 퀴즈 배틀)
 * - Stroke (선 획) 벡터 데이터 구조로 Undo (Ctrl+Z) / Redo (Ctrl+Y) 완벽 지원
 * - 쓰레기통(전체 지우기) 클릭 시 모든 참가자 100% 실시간 하얀 도화지 동기화
 * - 3분(180초) 타이머 & 1분(맨뒤)/30초(맨앞) 순수 언더바 초성 힌트
 * - 약간 어렵고 센스 있는 300+ 단어장 수록
 * - 마지막 라운드 종료 시 카운트다운 없이 즉시 점수 집계
 */
const CatchmindGame = (() => {
  'use strict';

  /* ─── 제시어 풀 (동물, 사물, 음식, 직업, 영화, 명작 합성어 등 760+ 대규모 단어장) ─── */
  const WORD_POOL = [
  "호랑이",
  "사자",
  "코끼리",
  "기린",
  "얼룩말",
  "하마",
  "코뿔소",
  "표범",
  "치타",
  "늑대",
  "여우",
  "북극곰",
  "판다",
  "원숭이",
  "고릴라",
  "침팬지",
  "토끼",
  "다람쥐",
  "햄스터",
  "고슴도치",
  "두더지",
  "고양이",
  "강아지",
  "송아지",
  "소",
  "말",
  "돼지",
  "양",
  "염소",
  "닭",
  "병아리",
  "오리",
  "거위",
  "칠면조",
  "독수리",
  "올빼미",
  "부엉이",
  "참새",
  "비둘기",
  "까마귀",
  "까치",
  "제비",
  "타조",
  "펭귄",
  "갈매기",
  "앵무새",
  "학",
  "두루미",
  "악어",
  "거북이",
  "자라",
  "개구리",
  "두꺼비",
  "맹꽁이",
  "올챙이",
  "뱀",
  "아나콘다",
  "도마뱀",
  "카멜레온",
  "이구아나",
  "고래",
  "상어",
  "돌고래",
  "범고래",
  "물개",
  "바다표범",
  "해달",
  "수달",
  "비버",
  "오징어",
  "문어",
  "낙지",
  "주꾸미",
  "꼴뚜기",
  "꽃게",
  "새우",
  "바닷가재",
  "해파리",
  "조개",
  "굴",
  "전복",
  "소라",
  "불가사리",
  "해삼",
  "멍게",
  "금붕어",
  "가오리",
  "해마",
  "메기",
  "미꾸라지",
  "연어",
  "참치",
  "장어",
  "고등어",
  "갈치",
  "멸치",
  "달팽이",
  "지렁이",
  "거미",
  "전갈",
  "잠자리",
  "매미",
  "나비",
  "나방",
  "꿀벌",
  "말벌",
  "개미",
  "무당벌레",
  "귀뚜라미",
  "메뚜기",
  "사마귀",
  "장수풍뎅이",
  "사슴벌레",
  "나무늘보",
  "알파카",
  "카피바라",
  "사막여우",
  "플라밍고",
  "귀상어",
  "투구게",
  "반딧불이",
  "하늘다람쥐",
  "오리너구리",
  "아르마딜로",
  "코알라",
  "캥거루",
  "사과",
  "바나나",
  "수박",
  "딸기",
  "포도",
  "복숭아",
  "파인애플",
  "오렌지",
  "귤",
  "레몬",
  "감",
  "배",
  "자두",
  "체리",
  "망고",
  "키위",
  "토마토",
  "당근",
  "오이",
  "호박",
  "옥수수",
  "감자",
  "고구마",
  "양파",
  "마늘",
  "버섯",
  "고추",
  "파",
  "배추",
  "무",
  "피자",
  "햄버거",
  "샌드위치",
  "핫도그",
  "치킨",
  "통닭",
  "감자튀김",
  "자장면",
  "짬뽕",
  "탕수육",
  "군만두",
  "물만두",
  "김밥",
  "떡볶이",
  "순대",
  "어묵",
  "라면",
  "비빔밥",
  "불고기",
  "갈비",
  "삼겹살",
  "된장찌개",
  "김치찌개",
  "순두부찌개",
  "청국장",
  "미역국",
  "갈비탕",
  "설렁탕",
  "삼계탕",
  "냉면",
  "비빔냉면",
  "칼국수",
  "수제비",
  "초밥",
  "돈가스",
  "카레",
  "오므라이스",
  "스테이크",
  "스파게티",
  "파스타",
  "케이크",
  "아이스크림",
  "도넛",
  "와플",
  "팬케이크",
  "마카롱",
  "쿠키",
  "초콜릿",
  "사탕",
  "젤리",
  "팝콘",
  "붕어빵",
  "호떡",
  "군고구마",
  "호빵",
  "찐빵",
  "계란빵",
  "솜사탕",
  "빙수",
  "팥빙수",
  "약과",
  "식혜",
  "수정과",
  "두바이초콜릿",
  "요아정",
  "마라탕",
  "탕후루",
  "크로플",
  "소금빵",
  "베이글",
  "오마카세",
  "회오리감자",
  "타코야키",
  "까르보나라",
  "부리토",
  "수플레팬케이크",
  "퐁듀",
  "팟타이",
  "월남쌈",
  "샤브샤브",
  "감바스",
  "라따뚜이",
  "똠얌꿍",
  "딤섬",
  "탄탄멘",
  "스마트폰",
  "노트북",
  "컴퓨터",
  "모니터",
  "키보드",
  "마우스",
  "이어폰",
  "헤드폰",
  "스피커",
  "텔레비전",
  "냉장고",
  "세탁기",
  "전자레인지",
  "에어컨",
  "선풍기",
  "청소기",
  "로봇청소기",
  "헤어드라이어",
  "다리미",
  "토스터기",
  "전기밥솥",
  "정수기",
  "공기청정기",
  "가습기",
  "카메라",
  "시계",
  "손목시계",
  "벽시계",
  "알람시계",
  "모래시계",
  "손전등",
  "램프",
  "양초",
  "성냥",
  "라이터",
  "우산",
  "양산",
  "비옷",
  "장화",
  "운동화",
  "구두",
  "슬리퍼",
  "양말",
  "장갑",
  "목도리",
  "모자",
  "선글라스",
  "안경",
  "돋보기",
  "망원경",
  "현미경",
  "거울",
  "빗",
  "칫솔",
  "치약",
  "비누",
  "샴푸",
  "수건",
  "휴지",
  "물티슈",
  "가위",
  "칼",
  "커터칼",
  "풀",
  "테이프",
  "자",
  "지우개",
  "연필",
  "볼펜",
  "만년필",
  "형광펜",
  "크레파스",
  "물감",
  "붓",
  "도화지",
  "공책",
  "책",
  "사전",
  "신문",
  "잡지",
  "편지",
  "우표",
  "봉투",
  "가방",
  "배낭",
  "지갑",
  "열쇠",
  "자물쇠",
  "액자",
  "달력",
  "우체통",
  "쓰레기통",
  "소화기",
  "의자",
  "책상",
  "침대",
  "소파",
  "옷장",
  "서랍장",
  "신발장",
  "식탁",
  "싱크대",
  "가스레인지",
  "냄비",
  "후라이팬",
  "주전자",
  "컵",
  "머그컵",
  "유리잔",
  "텀블러",
  "접시",
  "그릇",
  "숟가락",
  "젓가락",
  "포크",
  "나이프",
  "도마",
  "국자",
  "뒤집개",
  "집게",
  "병따개",
  "와인오프너",
  "체온계",
  "반창고",
  "붕대",
  "주사기",
  "마스크",
  "휠체어",
  "목발",
  "애플워치",
  "에어팟",
  "닌텐도스위치",
  "플레이스테이션",
  "드론",
  "전동킥보드",
  "자전거",
  "오토바이",
  "스쿠터",
  "킥보드",
  "스케이트보드",
  "인라인스케이트",
  "자동차",
  "전기차",
  "택시",
  "버스",
  "트럭",
  "경찰차",
  "구급차",
  "소방차",
  "포크레인",
  "불도저",
  "레미콘",
  "트랙터",
  "기차",
  "지하철",
  "KTX",
  "비행기",
  "헬리콥터",
  "열기구",
  "패러글라이딩",
  "우주선",
  "로켓",
  "인공위성",
  "우주정거장",
  "요트",
  "보트",
  "카누",
  "잠수함",
  "유람선",
  "항공모함",
  "케이블카",
  "마차",
  "인력거",
  "모노레일",
  "짚라인",
  "축구",
  "야구",
  "농구",
  "배구",
  "테니스",
  "탁구",
  "배드민턴",
  "골프",
  "볼링",
  "당구",
  "수영",
  "달리기",
  "마라톤",
  "양궁",
  "사격",
  "태권도",
  "유도",
  "복싱",
  "레슬링",
  "씨름",
  "펜싱",
  "승마",
  "피겨스케이팅",
  "스피드스케이팅",
  "쇼트트랙",
  "봅슬레이",
  "컬링",
  "암벽등반",
  "스케이트",
  "스키",
  "스노보드",
  "썰매",
  "줄넘기",
  "피아노",
  "바이올린",
  "첼로",
  "기타",
  "일렉기타",
  "베이스",
  "드럼",
  "플루트",
  "클라리넷",
  "트럼펫",
  "색소폰",
  "하모니카",
  "탬버린",
  "실로폰",
  "하프",
  "아코디언",
  "장구",
  "북",
  "꽹과리",
  "오케스트라",
  "디제잉",
  "비보잉",
  "판토마임",
  "마술쇼",
  "서커스",
  "번지점프",
  "스카이다이빙",
  "스노클링",
  "서핑",
  "의사",
  "간호사",
  "경찰관",
  "소방관",
  "선생님",
  "요리사",
  "제빵사",
  "화가",
  "가수",
  "배우",
  "댄서",
  "판사",
  "변호사",
  "검사",
  "군인",
  "선장",
  "조종사",
  "승무원",
  "우주비행사",
  "농부",
  "어부",
  "목수",
  "미용사",
  "마술사",
  "철학자",
  "소크라테스",
  "대통령",
  "국회의원",
  "독재자",
  "인어공주",
  "병원",
  "약국",
  "은행",
  "우체국",
  "도서관",
  "박물관",
  "미술관",
  "놀이공원",
  "동물원",
  "식물원",
  "수족관",
  "영화관",
  "공항",
  "기차역",
  "지하철역",
  "놀이터",
  "수영장",
  "사우나",
  "미용실",
  "주유소",
  "소방서",
  "경찰서",
  "방탈출카페",
  "보드게임카페",
  "코인노래방",
  "인생네컷",
  "팝업스토어",
  "캠핑장",
  "루프탑",
  "편의점",
  "산",
  "바다",
  "강",
  "호수",
  "폭포",
  "계곡",
  "동굴",
  "사막",
  "섬",
  "화산",
  "무지개",
  "번개",
  "천둥",
  "태풍",
  "토네이도",
  "용오름",
  "간헐천",
  "신기루",
  "눈사람",
  "보름달",
  "초승달",
  "태양계",
  "은하수",
  "북극성",
  "오로라",
  "별똥별",
  "블랙홀",
  "웜홀",
  "지구",
  "달",
  "화성",
  "목성",
  "토성",
  "에펠탑",
  "피사의사탑",
  "자유의여신상",
  "피라미드",
  "스핑크스",
  "콜로세움",
  "만리장성",
  "남산서울타워",
  "나이아가라폭포",
  "그랜드캐니언",
  "베르사유궁전",
  "타지마할",
  "거북선",
  "측우기",
  "총각김치",
  "고추장",
  "바다코끼리",
  "물귀신",
  "도둑고양이",
  "도토리묵",
  "고추잠자리",
  "쥐구멍",
  "달걀귀신",
  "바람둥이",
  "거짓말탐지기",
  "전기뱀장어",
  "파리지옥",
  "해바라기",
  "오리발",
  "개나리",
  "식인종",
  "구두쇠",
  "새우잠",
  "주마등",
  "도깨비방망이",
  "배꼽시계",
  "달팽이관",
  "가시방석",
  "눈칫밥",
  "눈물바다",
  "모나리자",
  "오리무중",
  "독수리타법",
  "돌잔치",
  "카레이서",
  "인사돌",
  "세차장",
  "우거지",
  "핵가족",
  "배낭여행",
  "갑오징어",
  "싸움닭",
  "김밥천국",
  "카카오나무",
  "공중전화",
  "연장전",
  "소설가",
  "골목식당",
  "피시방",
  "가로수",
  "신사숙녀",
  "백지장",
  "식은죽먹기",
  "소나무",
  "말꼬리",
  "사자성어",
  "비행청소년",
  "눈치코치",
  "하룻강아지",
  "우물안개구리",
  "가자미눈",
  "오지랖",
  "도토리키재기",
  "발등에불",
  "삼국시대",
  "바이오리듬",
  "유인원",
  "도마뱀꼬리자르기",
  "배째라",
  "새발의피",
  "시치미떼기",
  "안절부절",
  "폭풍전야",
  "나비효과",
  "머피의법칙",
  "마음의소리",
  "가위바위보",
  "도미노현상",
  "다이어트실패",
  "유체이탈",
  "몽유병",
  "가위눌림",
  "불면증",
  "첫사랑",
  "짝사랑",
  "데자뷔",
  "멘탈붕괴",
  "동공지진",
  "새벽감성",
  "이불킥",
  "작심삼일",
  "배터리일프로",
  "오픈런",
  "수강신청",
  "피켓팅",
  "정전",
  "보이스피싱",
  "층간소음",
  "지옥철",
  "칼퇴근",
  "야근",
  "월요병",
  "스파이더맨",
  "인터스텔라",
  "아바타",
  "해리포터",
  "반지의제왕",
  "스타워즈",
  "타이타닉",
  "어벤져스",
  "아이언맨",
  "토르",
  "헐크",
  "캡틴아메리카",
  "인셉션",
  "매트릭스",
  "기생충",
  "오징어게임",
  "쥬라기공원",
  "탑건",
  "라라랜드",
  "위대한쇼맨",
  "겨울왕국",
  "토이스토리",
  "센과치히로",
  "하울의움직이는성",
  "너의이름은",
  "슬램덩크",
  "귀멸의칼날",
  "원피스",
  "포켓몬스터",
  "짱구는못말려",
  "명탐정코난",
  "주토피아",
  "인사이드아웃",
  "슈퍼마리오",
  "듄",
  "미션임파서블",
  "글래디에이터",
  "캐리비안의해적",
  "트랜스포머",
  "킹스맨",
  "닥터스트레인지",
  "타노스",
  "데드풀",
  "울버린",
  "조커",
  "배트맨",
  "슈퍼맨",
  "쇼생크탈출",
  "레옹",
  "샤이닝",
  "올드보이",
  "캐스트어웨이",
  "신과함께",
  "명량",
  "괴물",
  "라이온킹",
  "알라딘",
  "오디세이",
  "매드맥스",
  "슈렉",
  "마다가스카",
  "쿵푸팬더",
  "월E",
  "코코",
  "오버워치",
  "카트라이더",
  "마인크래프트",
  "리그오브레전드",
  "배틀그라운드",
  "포트나이트",
  "스타크래프트",
  "던전앤파이터",
  "리니지",
  "메이플스토리",
  "월드오브워크래프트",
  "하스스톤",
  "디아블로",
  "사이버펑크"
];


  /* ─── 19색 2열 팔레트 + 무지개 직접 선택(20칸 10×2 배열) ─── */
  const PALETTE_SWATCHES = [
    // 1행: 무채색 & 스킨톤 & 핑크/레드 계열 (10색)
    { name: '검정', hex: '#000000' },
    { name: '진회색', hex: '#4a5568' },
    { name: '회색', hex: '#718096' },
    { name: '연회색', hex: '#cbd5e1' },
    { name: '흰색', hex: '#ffffff' },
    { name: '살구', hex: '#fed7aa' },
    { name: '연분홍', hex: '#fbcfe8' },
    { name: '분홍', hex: '#ed64a6' },
    { name: '빨강', hex: '#e53e3e' },
    { name: '진빨강', hex: '#991b1b' },
    // 2행: 주황/노랑/초록/파랑/갈색 계열 (9색 + 무지개 버튼 = 10칸)
    { name: '주황', hex: '#ed8936' },
    { name: '노랑', hex: '#ecc94b' },
    { name: '라임', hex: '#84cc16' },
    { name: '연초록', hex: '#48bb78' },
    { name: '초록', hex: '#15803d' },
    { name: '하늘', hex: '#38bdf8' },
    { name: '파랑', hex: '#4299e1' },
    { name: '남색', hex: '#1e3a8a' },
    { name: '갈색', hex: '#795548' }
  ];

  const CANVAS_SCALE = 2;
  const CANVAS_W = 740 * CANVAS_SCALE;
  const CANVAS_H = 430 * CANVAS_SCALE;
  const ROUND_TIME = 180;
  const WORD_CHOICE_TIME = 10;

  const CHOSUNG_LIST = [
    'ㄱ', 'ㄲ', 'ㄴ', 'ㄷ', 'ㄸ', 'ㄹ', 'ㅁ', 'ㅂ', 'ㅃ', 'ㅅ', 'ㅆ', 'ㅇ', 'ㅈ', 'ㅉ', 'ㅊ', 'ㅋ', 'ㅌ', 'ㅍ', 'ㅎ'
  ];

  const RECENT_HISTORY_KEY = 'cm_recent_words_v2';
  let _wordDeck = [];
  let _usedWordsHistory = new Set();

  try {
    const saved = sessionStorage.getItem(RECENT_HISTORY_KEY);
    if (saved) {
      const arr = JSON.parse(saved);
      if (Array.isArray(arr)) _usedWordsHistory = new Set(arr);
    }
  } catch (err) {
    console.warn('[Catchmind] sessionStorage read warn:', err);
  }

  function _saveUsedHistory() {
    try {
      const arr = Array.from(_usedWordsHistory).slice(-250);
      sessionStorage.setItem(RECENT_HISTORY_KEY, JSON.stringify(arr));
    } catch (err) {
      console.warn('[Catchmind] sessionStorage write warn:', err);
    }
  }

  function _shuffleDeck(array) {
    const arr = [...array];
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = arr[i];
      arr[i] = arr[j];
      arr[j] = tmp;
    }
    return arr;
  }

  function _pickWordChoices() {
    if (!_wordDeck || _wordDeck.length < 3) {
      let candidates = WORD_POOL.filter((w) => !_usedWordsHistory.has(w));
      if (candidates.length < 24) {
        _usedWordsHistory.clear();
        candidates = [...WORD_POOL];
      }
      _wordDeck = _shuffleDeck(candidates);
    }
    const chosen = [];
    while (chosen.length < 3 && _wordDeck.length > 0) {
      const w = _wordDeck.pop();
      if (w && !chosen.includes(w)) chosen.push(w);
    }
    while (chosen.length < 3) {
      const fallback = WORD_POOL[Math.floor(Math.random() * WORD_POOL.length)];
      if (!chosen.includes(fallback)) chosen.push(fallback);
    }
    return chosen;
  }

  function _getChosung(char) {
    if (!char) return '＿';
    const code = char.charCodeAt(0) - 0xAC00;
    if (code < 0 || code > 11171) return char;
    return CHOSUNG_LIST[Math.floor(code / 588)] || '＿';
  }

  function _wordToChosungArr(word) {
    return Array.from(String(word || '')).map((ch) => (ch === ' ' ? ' ' : _getChosung(ch)));
  }

  function _withEulReul(word) {
    const s = String(word || '').trim();
    if (!s) return '제시어를';
    const last = s.charCodeAt(s.length - 1);
    if (last >= 0xAC00 && last <= 0xD7A3) {
      const hasJong = ((last - 0xAC00) % 28) !== 0;
      return `${s}${hasJong ? '을' : '를'}`;
    }
    return `${s}를`;
  }

  function _escapeHtml(str) {
    if (window.GachiStage && typeof window.GachiStage.escapeHtml === 'function') {
      return window.GachiStage.escapeHtml(str);
    }
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function _playSfx(methodName) {
    try {
      if (typeof Sound !== 'undefined' && typeof Sound[methodName] === 'function') {
        Sound[methodName]();
      }
    } catch (err) {
      console.warn('[Catchmind] sfx warn:', err);
    }
  }

  function _safeStrokeColor(color) {
    const raw = String(color || '').trim();
    if (/^#[0-9a-fA-F]{3,8}$/.test(raw)) return raw;
    return '#16181b';
  }

  function _safeCanvasPoint(pt) {
    if (!pt || typeof pt !== 'object') return null;
    const x = Number(pt.x);
    const y = Number(pt.y);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
    return { x: Math.max(0, Math.min(1, x)), y: Math.max(0, Math.min(1, y)) };
  }

  function _hexToRgba(hex) {
    const clean = _safeStrokeColor(hex).replace('#', '');
    const full = clean.length === 3
      ? clean.split('').map((c) => c + c).join('')
      : clean.slice(0, 6);
    const n = parseInt(full, 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255, 255];
  }

  /* ─── 게임 상태 ─── */
  let _container = null;
  let _onResult = null;
  let _context = null;
  let _stageEl = null;

  let canvas = null;
  let ctx = null;
  let brushCursorEl = null;
  let remoteCursorEl = null;
  let wrongBubbles = new Map(); // playerId -> { text, seq, timerId }
  let wrongBubbleSeq = 0;
  let _demoForceRole = null; // null | 'drawer' | 'guesser'

  let isHost = false;
  let myId = '';
  let players = [];
  let round = 1;
  let totalRounds = 4;
  let drawerIdx = 0;
  let scores = {};
  let solvedPlayers = new Set();

  let currentWord = '';       // 호스트 및 출제자 본인만 보유
  let wordLength = 0;
  let wordChosungArr = [];
  let timeLeft = ROUND_TIME;
  let isGameOver = false;
  let isDrawingLocked = true;
  let isWaitingWordChoice = false;
  let isTransitioningRound = false;
  let currentChoices = [];
  let choiceTimeLeft = WORD_CHOICE_TIME;

  // 드로잉 도구 상태
  let currentTool = 'brush'; // 'brush' | 'fill' | 'eraser'
  let currentColor = PALETTE_SWATCHES[0].hex;
  let currentBrushSize = 9;
  let isCustomColor = false;
  let strokes = [];
  let redoStack = [];
  let activeStroke = null;
  let isPointerDown = false;
  let activePointerId = null;
  let strokeSeq = 0;
  let lastCursorBroadcastAt = 0;

  let _lastActionModeKey = '';
  let _feedbackTimer = null;

  let hostTimerInterval = null;
  let choiceCountdownInterval = null;
  let _wordChoiceAutoTimer = null;
  const _pendingTimers = new Set();

  function _setGameTimeout(fn, ms) {
    const id = setTimeout(() => {
      _pendingTimers.delete(id);
      if (!isGameOver) fn();
    }, ms);
    _pendingTimers.add(id);
    return id;
  }

  function _clearAllTimers() {
    if (hostTimerInterval) { clearInterval(hostTimerInterval); hostTimerInterval = null; }
    if (choiceCountdownInterval) { clearInterval(choiceCountdownInterval); choiceCountdownInterval = null; }
    if (_wordChoiceAutoTimer) { clearTimeout(_wordChoiceAutoTimer); _wordChoiceAutoTimer = null; }
    if (_feedbackTimer) { clearTimeout(_feedbackTimer); _feedbackTimer = null; }
    wrongBubbles.forEach((b) => { if (b && b.timerId) clearTimeout(b.timerId); });
    wrongBubbles.clear();
    _pendingTimers.forEach((id) => clearTimeout(id));
    _pendingTimers.clear();
  }

  function _isDevMode() {
    return Boolean(_context && _context.isDevMode);
  }

  function _isSpectator() {
    return Boolean(_context && _context.isSpectator && !_isDevMode());
  }

  function _getCurrentDrawer() {
    if (!players || players.length === 0) return null;
    const safeIdx = ((drawerIdx % players.length) + players.length) % players.length;
    return players[safeIdx] || null;
  }

  function _isActualDrawer() {
    if (_isSpectator()) return false;
    const cur = _getCurrentDrawer();
    if (!cur) return false;
    return String(cur.id) === String(myId);
  }

  function _isDrawer() {
    if (_demoForceRole === 'guesser') return false;
    if (_demoForceRole === 'drawer') return true;
    if (_isDevMode()) return true;
    return _isActualDrawer();
  }

  function _canGuess() {
    if (_demoForceRole === 'guesser') return !solvedPlayers.has(String(myId)) && !isWaitingWordChoice && !isTransitioningRound && !isGameOver;
    if (_isSpectator()) return false;
    if (_isDevMode()) return false;
    return !_isActualDrawer() && !solvedPlayers.has(String(myId)) && !isWaitingWordChoice && !isTransitioningRound && !isGameOver;
  }

  function _currentBrushPx() {
    if (currentTool === 'eraser') return Math.max(12, Math.round(currentBrushSize * 1.8));
    return Math.max(2, Math.min(40, Number(currentBrushSize) || 9));
  }

  /* ═══════════════════════════════════════════════════════════════
     초기화 & 정리
     ═══════════════════════════════════════════════════════════════ */
  function init(container, onResult, context) {
    _clearAllTimers();
    _container = container;
    _onResult = onResult;
    _context = context || {};

    isHost = Boolean((_context && (_context.isHost || _context.isDevMode)) || (typeof P2P !== 'undefined' && P2P.isHost()));
    myId = String((_context && _context.myId) || (typeof P2P !== 'undefined' && P2P.getMyId()) || (_isDevMode() ? 'dev-player' : ''));
    players = (Array.isArray(_context.players) && _context.players.length > 0)
      ? [..._context.players]
      : [{ id: myId, name: _context.myNickname || '호스트', isHost: true }];

    round = 1;
    totalRounds = (typeof _context.targetRounds === 'number')
      ? Math.max(1, Math.min(20, _context.targetRounds))
      : Math.max(2, Math.min(8, players.length));
    drawerIdx = 0;
    scores = {};
    players.forEach((p) => { scores[p.id] = 0; });
    solvedPlayers = new Set();

    currentWord = '';
    wordLength = 0;
    wordChosungArr = [];
    timeLeft = ROUND_TIME;
    isGameOver = false;
    isDrawingLocked = true;
    isWaitingWordChoice = false;
    isTransitioningRound = false;
    currentChoices = [];

    currentTool = 'brush';
    currentColor = PALETTE_SWATCHES[0].hex;
    currentBrushSize = 9;
    isCustomColor = false;
    strokes = [];
    redoStack = [];
    activeStroke = null;
    isPointerDown = false;
    activePointerId = null;
    _lastActionModeKey = '';
    _demoForceRole = null;
    wrongBubbles.clear();

    _buildLayout();
    if (typeof P2P !== 'undefined' && typeof P2P.onMessage === 'function') {
      P2P.onMessage(_onMessage);
    }
    window.addEventListener('keydown', _handleGlobalKeyDown);

    _updateAllUI();
    _redrawCanvas();

    if (isHost) {
      _setGameTimeout(() => { _hostStartRound(); }, 250);
    }
  }

  function destroy() {
    isGameOver = true;
    isDrawingLocked = true;
    if (typeof P2P !== 'undefined' && typeof P2P.offMessage === 'function') {
      P2P.offMessage(_onMessage);
    }
    window.removeEventListener('keydown', _handleGlobalKeyDown);
    if (canvas) {
      canvas.removeEventListener('pointerdown', _onPointerDown);
      canvas.removeEventListener('pointermove', _onPointerMove);
      canvas.removeEventListener('pointerup', _onPointerUp);
      canvas.removeEventListener('pointercancel', _onPointerUp);
      canvas.removeEventListener('pointerleave', _onPointerLeave);
    }
    _clearAllTimers();
    _stageEl = null;
    canvas = null;
    ctx = null;
    brushCursorEl = null;
    remoteCursorEl = null;
    _demoForceRole = null;
  }

  /* ═══════════════════════════════════════════════════════════════
     GachiStage (.g.W.catchmind) 레이아웃
     ═══════════════════════════════════════════════════════════════ */
  function _buildLayout() {
    if (!_container) return;

    const paletteHtml = PALETTE_SWATCHES.map((s) => `
      <button type="button" data-cm-color="${s.hex}" aria-label="${s.name}" aria-pressed="${s.hex === currentColor ? 'true' : 'false'}" style="background:${s.hex}"></button>
    `).join('') + `
      <label class="cm-spectrum-btn" id="cm-rainbow-btn" aria-label="직접 색 고르기" title="모든 색 고르기">
        <input type="color" id="cm-rainbow-input" value="${currentColor}" aria-label="무지개 색상 선택" />
      </label>
    `;

    _container.innerHTML = `
      <div class="g W catchmind" id="catchmind-stage">
        <div class="in">
          <header class="hd">
            <h1>캐치마인드<span id="cm-round-sub">${round}라운드 / ${totalRounds}</span></h1>
            <button type="button" data-gachi-act="rules">규칙</button>
            <button type="button" class="m" data-gachi-act="chat">채팅</button>
            <button type="button" data-gachi-act="exit">나가기</button>
          </header>

          <div class="op" id="cm-op-rail"></div>

          <main class="md" id="cm-md">
            <div class="cm-top-bar" id="cm-top-bar">
              <div class="cm-word-row">
                <span class="cm-word-label" id="cm-word-label">주제어</span>
                <strong class="cm-word-text" id="cm-word-text">라운드 준비 중</strong>
                <span class="cm-word-meta" id="cm-word-meta"></span>
              </div>
              <div class="tm cm-top-tm" aria-label="남은 시간"><i id="cm-timer-fill" style="width:100%"></i></div>
            </div>
            <div class="cv-slot">
              <div class="cv" id="cm-cv">
                <canvas id="cm-canvas" width="${CANVAS_W}" height="${CANVAS_H}" aria-label="그림판"></canvas>
                <div class="cm-brush-cursor hidden" id="cm-brush-cursor" aria-hidden="true"></div>
                <div class="cm-remote-cursor hidden" id="cm-remote-cursor" aria-hidden="true">
                  <svg viewBox="0 0 28 28" fill="none" aria-hidden="true">
                    <path d="M5 23c1.6-.4 3.4-.9 4.5-2 1.2-1.2 1.4-3 .3-4.1-1.1-1.1-2.9-.9-4.1.3-1.1 1.1-.6 3.5-1.9 4.7-.5.5-.1 1.4 1.2 1.1z" class="cm-rc-tip" fill="#16181b" stroke="#ffffff" stroke-width="1.6" stroke-linejoin="round"/>
                    <path d="M11.6 15.1L22.2 4.5c.9-.9 2.3-.9 3.1 0 .9.9.9 2.3 0 3.1L14.7 18.2z" fill="#2c3036" stroke="#ffffff" stroke-width="1.6" stroke-linejoin="round"/>
                    <path d="M9.8 16.9l1.8-1.8 3.1 3.1-1.8 1.8z" fill="#d9a156" stroke="#ffffff" stroke-width="1.3"/>
                  </svg>
                </div>
                <div class="cm-feedback hidden" id="cm-feedback" role="status" aria-live="polite"></div>
              </div>
            </div>
          </main>

          <footer class="ac" id="cm-ac">
            <div class="cm-toolbar" id="cm-toolbar">
              <div class="cm-tool-icons" role="group" aria-label="도구 선택">
                <button type="button" class="cm-icon-btn" id="btn-cm-brush" aria-label="붓" title="붓" aria-pressed="true">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 3l3 3-9.5 9.5c-.8.8-1.9 1.3-3 1.4L5 17.5l.6-3.5c.1-1.1.6-2.2 1.4-3L16.5 1.5z"/><path d="M15 6l3 3"/></svg>
                </button>
                <button type="button" class="cm-icon-btn" id="btn-cm-fill" aria-label="채우기" title="채우기" aria-pressed="false">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 11l-8-8-8.6 8.6a2 2 0 0 0 0 2.8l5.2 5.2c.8.8 2 .8 2.8 0L19 11z"/><path d="M5 2l5 5"/><path d="M2 13h15"/><path d="M22 20a2 2 0 1 1-4 0c0-1.6 2-3.5 2-3.5s2 1.9 2 3.5z"/></svg>
                </button>
                <button type="button" class="cm-icon-btn" id="btn-cm-eraser" aria-label="지우개" title="지우개" aria-pressed="false">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 20H7L3 16c-.8-.8-.8-2 0-2.8L13.5 2.7c.8-.8 2-.8 2.8 0l5 5c.8.8.8 2 0 2.8L12 20"/></svg>
                </button>
                <button type="button" class="cm-icon-btn" id="btn-cm-undo" aria-label="취소" title="취소">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 14L4 9l5-5"/><path d="M20 20v-7a4 4 0 0 0-4-4H4"/></svg>
                </button>
                <button type="button" class="cm-icon-btn" id="btn-cm-clear" aria-label="전체 지우기" title="전체 지우기">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6M14 11v6"/></svg>
                </button>
              </div>
              <div class="pal" id="cm-palette" role="group" aria-label="색 고르기">${paletteHtml}</div>
              <label class="cm-size-control" title="붓 크기 조절">
                <span class="cm-size-dot-wrap"><span class="cm-size-dot" id="cm-size-dot" style="width:${Math.min(20, currentBrushSize)}px;height:${Math.min(20, currentBrushSize)}px;background:${currentColor}"></span></span>
                <input type="range" id="cm-size-slider" min="2" max="40" step="1" value="${currentBrushSize}" aria-label="붓 크기" />
                <span class="cm-size-val" id="cm-size-val">${currentBrushSize}</span>
              </label>
            </div>
            <div class="cm-ac-body" id="cm-ac-body">
              <div class="tt">
                <h2 id="cm-ac-title">라운드 준비 중</h2>
                <p id="cm-ac-sub">잠시만 기다려 주세요.</p>
              </div>
              <div class="bt" id="cm-ac-bt"></div>
            </div>
          </footer>

          <div class="cm-stage-overlay hidden" id="cm-stage-overlay" role="dialog" aria-modal="false" aria-label="진행 안내">
            <div class="cm-overlay-card" id="cm-overlay-card"></div>
          </div>
        </div>
      </div>
    `;

    _stageEl = _container.querySelector('#catchmind-stage');
    canvas = _stageEl ? _stageEl.querySelector('#cm-canvas') : null;
    ctx = canvas ? canvas.getContext('2d', { willReadFrequently: true }) : null;
    brushCursorEl = _stageEl ? _stageEl.querySelector('#cm-brush-cursor') : null;
    remoteCursorEl = _stageEl ? _stageEl.querySelector('#cm-remote-cursor') : null;

    if (window.GachiStage && _stageEl) {
      window.GachiStage.bindHeaderActions(_stageEl, { onRules: _openRules });
    }

    const palEl = _stageEl && _stageEl.querySelector('#cm-palette');
    if (palEl) {
      palEl.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-cm-color]');
        if (!btn || !_isDrawer()) return;
        currentColor = btn.getAttribute('data-cm-color') || PALETTE_SWATCHES[0].hex;
        isCustomColor = false;
        if (currentTool === 'eraser') currentTool = 'brush';
        _syncPaletteUI();
        _syncActionToolsUI();
        _playSfx('playClick');
      });
    }

    const rainbowInp = _stageEl && _stageEl.querySelector('#cm-rainbow-input');
    if (rainbowInp) {
      rainbowInp.addEventListener('input', () => {
        if (!_isDrawer()) return;
        currentColor = _safeStrokeColor(rainbowInp.value);
        isCustomColor = true;
        if (currentTool === 'eraser') currentTool = 'brush';
        _syncPaletteUI();
        _syncActionToolsUI();
      });
    }

    const sizeSlider = _stageEl && _stageEl.querySelector('#cm-size-slider');
    if (sizeSlider) {
      sizeSlider.addEventListener('input', () => {
        currentBrushSize = Math.max(2, Math.min(40, Number(sizeSlider.value) || 9));
        _syncActionToolsUI();
      });
    }

    const bindTool = (id, tool) => {
      const btn = _stageEl && _stageEl.querySelector(id);
      if (!btn) return;
      btn.addEventListener('click', () => {
        if (!_isDrawer()) return;
        currentTool = tool;
        _syncPaletteUI();
        _syncActionToolsUI();
        _playSfx('playClick');
      });
    };
    bindTool('#btn-cm-brush', 'brush');
    bindTool('#btn-cm-fill', 'fill');
    bindTool('#btn-cm-eraser', 'eraser');
    _stageEl?.querySelector('#btn-cm-undo')?.addEventListener('click', _undoStroke);
    _stageEl?.querySelector('#btn-cm-clear')?.addEventListener('click', () => _clearCanvas(true));

    if (canvas) {
      canvas.addEventListener('pointerdown', _onPointerDown);
      canvas.addEventListener('pointermove', _onPointerMove);
      canvas.addEventListener('pointerup', _onPointerUp);
      canvas.addEventListener('pointercancel', _onPointerUp);
      canvas.addEventListener('pointerleave', _onPointerLeave);
    }
  }

  function _openRules() {
    if (!window.GachiStage || !_stageEl) return;
    window.GachiStage.openRulesModal(_stageEl, {
      id: 'cm-rules-modal',
      title: '캐치마인드 규칙',
      sections: [
        {
          heading: '진행 방식',
          lines: [
            '출제자는 제시어 3개 중 하나를 골라 3분 동안 그림으로 표현해요.',
            '나머지 참가자는 그림을 보고 정답을 입력해 맞혀요.'
          ]
        },
        {
          heading: '힌트와 점수',
          lines: [
            '남은 시간 60초·30초·15초에 맞춰 초성 힌트가 차례로 열려요.',
            '빨리 맞힐수록 높은 점수를 얻고, 출제자도 맞힌 사람이 늘수록 보너스를 얻어요.'
          ]
        }
      ]
    });
  }

  function _showFeedback(msg) {
    const fb = _stageEl && _stageEl.querySelector('#cm-feedback');
    if (!fb) return;
    fb.textContent = msg;
    fb.classList.remove('hidden');
    if (_feedbackTimer) clearTimeout(_feedbackTimer);
    _feedbackTimer = setTimeout(() => {
      fb.classList.add('hidden');
      _feedbackTimer = null;
    }, 1800);
  }

  /* ═══════════════════════════════════════════════════════════════
     캔버스 드로잉 & 벡터/채우기 엔진
     ═══════════════════════════════════════════════════════════════ */
  function _getNormPointFromEvent(e) {
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    return {
      x: Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)),
      y: Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height))
    };
  }

  function _updateLocalBrushCursor(normPt, visible) {
    if (!brushCursorEl || !canvas) return;
    if (!visible || !normPt || !_isDrawer() || isDrawingLocked) {
      brushCursorEl.classList.add('hidden');
      return;
    }
    const rect = canvas.getBoundingClientRect();
    const scale = (rect.width / CANVAS_W) * CANVAS_SCALE;
    const d = Math.max(8, Math.round(_currentBrushPx() * scale));
    brushCursorEl.style.width = `${d}px`;
    brushCursorEl.style.height = `${d}px`;
    brushCursorEl.style.left = `${normPt.x * 100}%`;
    brushCursorEl.style.top = `${normPt.y * 100}%`;
    brushCursorEl.style.borderColor = currentTool === 'eraser' ? '#16181b' : (currentColor === '#ffffff' ? '#16181b' : currentColor);
    brushCursorEl.classList.remove('hidden');
  }

  function _handleRemoteDrawerCursor(data) {
    if (!remoteCursorEl || !canvas) return;
    if (_isDrawer() || !data || !data.visible) {
      remoteCursorEl.classList.add('hidden');
      return;
    }
    const pt = _safeCanvasPoint(data.point);
    if (!pt) return;
    remoteCursorEl.style.left = `${pt.x * 100}%`;
    remoteCursorEl.style.top = `${pt.y * 100}%`;
    const tip = remoteCursorEl.querySelector('.cm-rc-tip');
    if (tip) {
      const col = data.tool === 'eraser' ? '#e2e8f0' : _safeStrokeColor(data.color || '#16181b');
      tip.setAttribute('fill', col);
    }
    remoteCursorEl.classList.remove('hidden');
  }

  function _broadcastCursor(normPt, visible) {
    if (_isDevMode() || typeof P2P === 'undefined') return;
    const now = Date.now();
    if (visible && now - lastCursorBroadcastAt < 35) return;
    lastCursorBroadcastAt = now;
    P2P.send({
      type: 'DRAWER_CURSOR',
      visible: Boolean(visible),
      point: normPt,
      size: _currentBrushPx(),
      color: currentColor,
      tool: currentTool
    });
  }

  function _onPointerDown(e) {
    if (!_isDrawer() || isDrawingLocked || isGameOver) return;
    if (e.button && e.button !== 0) return;
    e.preventDefault();

    const pt = _getNormPointFromEvent(e);
    if (!pt) return;

    if (currentTool === 'fill') {
      const fillObj = {
        id: ++strokeSeq,
        type: 'fill',
        color: currentColor,
        point: pt
      };
      strokes.push(fillObj);
      redoStack = [];
      _redrawCanvas();
      _playSfx('playClick');
      if (!_isDevMode() && typeof P2P !== 'undefined') {
        P2P.send({ type: 'DRAW_FILL', strokeId: fillObj.id, color: fillObj.color, point: pt });
      }
      return;
    }

    isPointerDown = true;
    activePointerId = e.pointerId;
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch (err) {
      console.warn('[Catchmind] setPointerCapture warn:', err);
    }

    const strokeId = ++strokeSeq;
    const isEraser = currentTool === 'eraser';
    const size = _currentBrushPx();
    const color = isEraser ? '#ffffff' : currentColor;

    activeStroke = {
      id: strokeId,
      color,
      size,
      opacity: 1.0,
      isEraser,
      points: [pt]
    };
    redoStack = [];
    _redrawCanvas();
    _updateLocalBrushCursor(pt, true);

    if (!_isDevMode() && typeof P2P !== 'undefined') {
      P2P.send({
        type: 'DRAW_START',
        strokeId,
        color,
        size,
        opacity: 1.0,
        isEraser,
        point: pt
      });
    }
  }

  function _onPointerMove(e) {
    if (!_isDrawer() || isDrawingLocked || isGameOver) return;
    const pt = _getNormPointFromEvent(e);
    if (!pt) return;

    _updateLocalBrushCursor(pt, true);
    _broadcastCursor(pt, true);

    if (!isPointerDown || !activeStroke) return;
    if (activePointerId !== null && e.pointerId !== activePointerId) return;

    const prev = activeStroke.points[activeStroke.points.length - 1];
    if (prev) {
      const dx = (pt.x - prev.x) * CANVAS_W;
      const dy = (pt.y - prev.y) * CANVAS_H;
      if (dx * dx + dy * dy < 2.25) return;
    }

    activeStroke.points.push(pt);
    _redrawCanvas();

    if (!_isDevMode() && typeof P2P !== 'undefined') {
      P2P.send({ type: 'DRAW_MOVE', strokeId: activeStroke.id, point: pt });
    }
  }

  function _onPointerUp(e) {
    if (!isPointerDown) return;
    if (activePointerId !== null && e.pointerId !== activePointerId) return;
    isPointerDown = false;
    activePointerId = null;

    if (activeStroke) {
      strokes.push(activeStroke);
      activeStroke = null;
      _redrawCanvas();
      if (!_isDevMode() && typeof P2P !== 'undefined') {
        P2P.send({ type: 'DRAW_END' });
      }
    }
  }

  function _onPointerLeave() {
    _updateLocalBrushCursor(null, false);
    if (_isDrawer() && !isDrawingLocked) _broadcastCursor(null, false);
  }

  function _handleGlobalKeyDown(e) {
    if (isGameOver || !_isDrawer() || isDrawingLocked) return;
    const tag = (e.target && e.target.tagName || '').toLowerCase();
    if (tag === 'input' || tag === 'textarea') return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      if (e.shiftKey) _redoStroke();
      else _undoStroke();
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
      e.preventDefault();
      _redoStroke();
    }
  }

  function _undoStroke() {
    if (!_isDrawer() || isDrawingLocked || strokes.length === 0) return;
    const popped = strokes.pop();
    redoStack.push(popped);
    _redrawCanvas();
    _playSfx('playClick');
    if (!_isDevMode() && typeof P2P !== 'undefined') P2P.send({ type: 'DRAW_UNDO' });
  }

  function _redoStroke() {
    if (!_isDrawer() || isDrawingLocked || redoStack.length === 0) return;
    const restored = redoStack.pop();
    strokes.push(restored);
    _redrawCanvas();
    _playSfx('playClick');
    if (!_isDevMode() && typeof P2P !== 'undefined') P2P.send({ type: 'DRAW_REDO' });
  }

  function _clearCanvas(broadcast) {
    if (broadcast && (!_isDrawer() || isDrawingLocked)) return;
    strokes = [];
    redoStack = [];
    activeStroke = null;
    _redrawCanvas();
    if (broadcast) {
      _playSfx('playClick');
      if (!_isDevMode() && typeof P2P !== 'undefined') P2P.send({ type: 'CLEAR_CANVAS' });
    }
  }

  function _drawSingleStroke(st) {
    if (!ctx || !st) return;
    if (st.type === 'fill' && st.point) {
      const fx = Math.floor(st.point.x * CANVAS_W);
      const fy = Math.floor(st.point.y * CANVAS_H);
      _floodFill(fx, fy, st.color);
      return;
    }
    const pts = st.points;
    if (!Array.isArray(pts) || pts.length === 0) return;

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = Math.max(2, (Number(st.size) || 9) * CANVAS_SCALE);
    ctx.strokeStyle = st.isEraser ? '#ffffff' : _safeStrokeColor(st.color);
    ctx.fillStyle = ctx.strokeStyle;
    ctx.globalAlpha = Number.isFinite(st.opacity) ? st.opacity : 1.0;

    if (pts.length === 1) {
      const p0 = pts[0];
      ctx.beginPath();
      ctx.arc(p0.x * CANVAS_W, p0.y * CANVAS_H, ctx.lineWidth / 2, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.beginPath();
      ctx.moveTo(pts[0].x * CANVAS_W, pts[0].y * CANVAS_H);
      for (let i = 1; i < pts.length - 1; i++) {
        const cx = pts[i].x * CANVAS_W;
        const cy = pts[i].y * CANVAS_H;
        const nx = (cx + pts[i + 1].x * CANVAS_W) / 2;
        const ny = (cy + pts[i + 1].y * CANVAS_H) / 2;
        ctx.quadraticCurveTo(cx, cy, nx, ny);
      }
      const last = pts[pts.length - 1];
      ctx.lineTo(last.x * CANVAS_W, last.y * CANVAS_H);
      ctx.stroke();
    }
    ctx.restore();
  }

  function _floodFill(startX, startY, fillHex) {
    if (!ctx) return;
    if (startX < 0 || startX >= CANVAS_W || startY < 0 || startY >= CANVAS_H) return;
    const img = ctx.getImageData(0, 0, CANVAS_W, CANVAS_H);
    const data = img.data;
    const fill = _hexToRgba(fillHex);
    const idx0 = (startY * CANVAS_W + startX) * 4;
    const tr = data[idx0], tg = data[idx0 + 1], tb = data[idx0 + 2], ta = data[idx0 + 3];
    if (Math.abs(tr - fill[0]) < 6 && Math.abs(tg - fill[1]) < 6 && Math.abs(tb - fill[2]) < 6 && ta > 245) return;

    const tol = 36;
    const match = (pos) => (
      Math.abs(data[pos] - tr) <= tol &&
      Math.abs(data[pos + 1] - tg) <= tol &&
      Math.abs(data[pos + 2] - tb) <= tol
    );

    const visited = new Uint8Array(CANVAS_W * CANVAS_H);
    const stack = [[startX, startY]];
    while (stack.length > 0) {
      const pair = stack.pop();
      let x = pair[0];
      const y = pair[1];
      while (x >= 0 && !visited[y * CANVAS_W + x] && match((y * CANVAS_W + x) * 4)) x--;
      x++;
      let spanUp = false;
      let spanDown = false;
      while (x < CANVAS_W && !visited[y * CANVAS_W + x] && match((y * CANVAS_W + x) * 4)) {
        const cell = y * CANVAS_W + x;
        visited[cell] = 1;
        const p = cell * 4;
        data[p] = fill[0];
        data[p + 1] = fill[1];
        data[p + 2] = fill[2];
        data[p + 3] = 255;

        if (y > 0) {
          const upMatch = !visited[(y - 1) * CANVAS_W + x] && match(((y - 1) * CANVAS_W + x) * 4);
          if (!spanUp && upMatch) { stack.push([x, y - 1]); spanUp = true; }
          else if (spanUp && !upMatch) spanUp = false;
        }
        if (y < CANVAS_H - 1) {
          const dnMatch = !visited[(y + 1) * CANVAS_W + x] && match(((y + 1) * CANVAS_W + x) * 4);
          if (!spanDown && dnMatch) { stack.push([x, y + 1]); spanDown = true; }
          else if (spanDown && !dnMatch) spanDown = false;
        }
        x++;
      }
    }
    ctx.putImageData(img, 0, 0);
  }

  function _redrawCanvas() {
    if (!ctx) return;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
    for (let i = 0; i < strokes.length; i++) _drawSingleStroke(strokes[i]);
    if (activeStroke) _drawSingleStroke(activeStroke);
  }

  /* ═══════════════════════════════════════════════════════════════
     호스트 라운드 진행
     ═══════════════════════════════════════════════════════════════ */
  function _hostStartRound() {
    if (!isHost || isGameOver) return;
    _clearAllTimers();
    isTransitioningRound = false;
    isDrawingLocked = true;
    isWaitingWordChoice = true;
    solvedPlayers = new Set();
    strokes = [];
    redoStack = [];
    activeStroke = null;
    currentWord = '';
    wordLength = 0;
    wordChosungArr = [];
    _redrawCanvas();

    const curDrawer = _getCurrentDrawer();
    if (!curDrawer) return;
    const choices = _pickWordChoices();
    currentChoices = choices;
    choiceTimeLeft = WORD_CHOICE_TIME;

    const reqPkt = {
      type: 'CHOOSE_WORD_REQ',
      round,
      totalRounds,
      drawerIdx: ((drawerIdx % players.length) + players.length) % players.length,
      drawerId: curDrawer.id,
      drawerName: curDrawer.name,
      choices
    };
    const waitPkt = {
      type: 'WAIT_WORD_CHOICE',
      round,
      totalRounds,
      drawerIdx: reqPkt.drawerIdx,
      drawerId: curDrawer.id,
      drawerName: curDrawer.name
    };

    const amIDrawer = String(curDrawer.id) === String(myId) || _isDevMode();
    if (!_isDevMode() && typeof P2P !== 'undefined') {
      if (amIDrawer) {
        P2P.send(waitPkt);
      } else {
        P2P.send(reqPkt, curDrawer.id);
        players.forEach((p) => {
          if (String(p.id) !== String(myId) && String(p.id) !== String(curDrawer.id)) {
            P2P.send(waitPkt, p.id);
          }
        });
      }
    }

    if (amIDrawer) {
      _showWordChoiceOverlay(choices, curDrawer);
    } else {
      _showWordChoiceWaiting(curDrawer.name);
    }
    _updateAllUI();

    _wordChoiceAutoTimer = setTimeout(() => {
      if (!isWaitingWordChoice || isGameOver) return;
      const autoWord = choices[Math.floor(Math.random() * choices.length)] || WORD_POOL[0];
      _hostStartTimerWithWord(autoWord, curDrawer);
    }, WORD_CHOICE_TIME * 1000);
  }

  function _hostStartTimerWithWord(chosenWord, curDrawer) {
    if (!isHost || isGameOver) return;
    _clearAllTimers();
    isWaitingWordChoice = false;
    isTransitioningRound = false;
    currentWord = String(chosenWord || WORD_POOL[0]).trim();
    _usedWordsHistory.add(currentWord);
    _saveUsedHistory();

    const chosungArr = _wordToChosungArr(currentWord);
    const safeIdx = ((drawerIdx % players.length) + players.length) % players.length;

    const basePkt = {
      type: 'START_ROUND',
      round,
      totalRounds,
      drawerIdx: safeIdx,
      drawerId: curDrawer ? curDrawer.id : '',
      drawerName: curDrawer ? curDrawer.name : '출제자',
      wordLength: currentWord.length,
      chosungArr,
      scores,
      timeLeft: ROUND_TIME
    };

    // 보안: 정답 단어 문자열은 출제자 본인에게만 전송
    if (!_isDevMode() && typeof P2P !== 'undefined') {
      players.forEach((p) => {
        if (String(p.id) === String(myId)) return;
        const isPeerDrawer = curDrawer && String(p.id) === String(curDrawer.id);
        P2P.send(isPeerDrawer ? { ...basePkt, word: currentWord } : basePkt, p.id);
      });
    }

    const myIsDrawer = curDrawer && (String(curDrawer.id) === String(myId) || _isDevMode());
    _handleStartRound(myIsDrawer ? { ...basePkt, word: currentWord } : basePkt);

    timeLeft = ROUND_TIME;
    hostTimerInterval = setInterval(() => {
      if (isGameOver || isTransitioningRound) {
        clearInterval(hostTimerInterval);
        hostTimerInterval = null;
        return;
      }
      timeLeft = Math.max(0, timeLeft - 1);
      if (!_isDevMode() && typeof P2P !== 'undefined') {
        P2P.send({ type: 'TIMER_TICK', timeLeft });
      }
      _updateTimerDisplay(timeLeft);

      if (timeLeft <= 0) {
        clearInterval(hostTimerInterval);
        hostTimerInterval = null;
        isTransitioningRound = true;
        isDrawingLocked = true;
        const timeoutPkt = { type: 'ROUND_TIMEOUT', word: currentWord, scores };
        if (!_isDevMode() && typeof P2P !== 'undefined') P2P.send(timeoutPkt);
        _handleRoundTimeout(timeoutPkt);
      }
    }, 1000);
  }

  function _hostProcessGuess(guesserId, guesserName, rawGuess) {
    if (!isHost || isGameOver || isWaitingWordChoice || isTransitioningRound) return;
    const guess = String(rawGuess || '').trim();
    if (!guess) return;

    const curDrawer = _getCurrentDrawer();
    if (curDrawer && String(curDrawer.id) === String(guesserId) && !_isDevMode()) return;
    if (solvedPlayers.has(String(guesserId))) return;

    const normGuess = guess.replace(/\s+/g, '').toLowerCase();
    const normAns = currentWord.replace(/\s+/g, '').toLowerCase();

    if (normGuess && normAns && normGuess === normAns) {
      solvedPlayers.add(String(guesserId));
      const orderRank = solvedPlayers.size;
      const guesserPoints = Math.max(40, 120 - (orderRank - 1) * 20);
      scores[guesserId] = (scores[guesserId] || 0) + guesserPoints;
      if (curDrawer && String(curDrawer.id) !== String(guesserId)) {
        scores[curDrawer.id] = (scores[curDrawer.id] || 0) + 30;
      }

      const correctPkt = {
        type: 'PLAYER_CORRECT',
        guesserId,
        guesserName,
        points: guesserPoints,
        scores,
        solvedPlayers: Array.from(solvedPlayers)
      };
      if (!_isDevMode() && typeof P2P !== 'undefined') P2P.send(correctPkt);
      _handlePlayerCorrect(correctPkt);

      const totalGuessers = Math.max(1, players.length - 1);
      const solvedNonDrawer = Array.from(solvedPlayers).filter((id) => !curDrawer || String(id) !== String(curDrawer.id)).length;
      if (solvedNonDrawer >= totalGuessers) {
        isTransitioningRound = true;
        isDrawingLocked = true;
        _clearAllTimers();
        const overPkt = { type: 'ROUND_OVER', word: currentWord, scores };
        if (!_isDevMode() && typeof P2P !== 'undefined') P2P.send(overPkt);
        _handleRoundOver(overPkt);
      }
    } else {
      const wrongPkt = { type: 'WRONG_GUESS', guesserId, guesserName, guessText: guess };
      if (!_isDevMode() && typeof P2P !== 'undefined') P2P.send(wrongPkt);
      _handleWrongGuess(wrongPkt);
    }
  }

  /* ═══════════════════════════════════════════════════════════════
     상태 적용 (호스트/게스트 공통)
     ═══════════════════════════════════════════════════════════════ */
  function _handleStartRound(data) {
    round = data.round || round;
    totalRounds = data.totalRounds || totalRounds;
    if (typeof data.drawerIdx === 'number') drawerIdx = data.drawerIdx;
    if (data.scores) scores = { ...data.scores };
    wordLength = data.wordLength || (data.word ? data.word.length : 0);
    wordChosungArr = Array.isArray(data.chosungArr) ? [...data.chosungArr] : [];
    currentWord = data.word ? String(data.word) : (isHost ? currentWord : '');
    timeLeft = typeof data.timeLeft === 'number' ? data.timeLeft : ROUND_TIME;
    solvedPlayers = new Set();
    isWaitingWordChoice = false;
    isTransitioningRound = false;
    isDrawingLocked = !_isDrawer();
    strokes = [];
    redoStack = [];
    activeStroke = null;
    _lastActionModeKey = '';

    if (remoteCursorEl) remoteCursorEl.classList.add('hidden');
    _hideStageOverlay();
    _redrawCanvas();
    _updateAllUI();
    _playSfx('playStart');
  }

  function _handlePlayerCorrect(data) {
    if (data.scores) scores = { ...data.scores };
    if (Array.isArray(data.solvedPlayers)) {
      solvedPlayers = new Set(data.solvedPlayers.map(String));
    } else if (data.guesserId) {
      solvedPlayers.add(String(data.guesserId));
    }
    _playSfx('playCorrect');
    _showFeedback(`${data.guesserName || '참가자'}님 정답! (+${data.points || 0}점)`);
    _lastActionModeKey = '';
    _updateAllUI();
  }

  function _showWrongBubble(playerId, guessText) {
    const pid = String(playerId || '');
    const text = String(guessText || '').trim();
    if (!pid || !text) return;
    const prev = wrongBubbles.get(pid);
    if (prev && prev.timerId) clearTimeout(prev.timerId);
    const seq = ++wrongBubbleSeq;
    const timerId = setTimeout(() => {
      const cur = wrongBubbles.get(pid);
      if (cur && cur.seq === seq) {
        wrongBubbles.delete(pid);
        _renderPlayersRail();
      }
    }, 2800);
    wrongBubbles.set(pid, { text, seq, timerId });
    _renderPlayersRail();
  }

  function _handleWrongGuess(data) {
    if (!data) return;
    _showWrongBubble(data.guesserId, data.guessText);
    if (String(data.guesserId) === String(myId)) {
      _playSfx('playWrong');
    }
  }

  function _handleRoundOver(data) {
    isTransitioningRound = true;
    isDrawingLocked = true;
    if (data.scores) scores = { ...data.scores };
    const answer = data.word || currentWord;
    _playSfx('playCorrect');
    _showRoundEndOverlay('모두 맞혔어요!', answer);
    _updateAllUI();
    _scheduleNextRoundOrGameOver();
  }

  function _handleRoundTimeout(data) {
    isTransitioningRound = true;
    isDrawingLocked = true;
    if (data.scores) scores = { ...data.scores };
    const answer = data.word || currentWord;
    _playSfx('playWrong');
    _showRoundEndOverlay('시간이 끝났어요', answer);
    _updateAllUI();
    _scheduleNextRoundOrGameOver();
  }

  function _scheduleNextRoundOrGameOver() {
    if (!isHost || isGameOver) return;
    if (round >= totalRounds) {
      _setGameTimeout(() => {
        const pkt = { type: 'GAME_OVER', scores };
        if (!_isDevMode() && typeof P2P !== 'undefined') P2P.send(pkt);
        _handleGameOver(pkt);
      }, 2200);
    } else {
      _setGameTimeout(() => {
        round += 1;
        drawerIdx = (drawerIdx + 1) % Math.max(1, players.length);
        _hostStartRound();
      }, 2600);
    }
  }

  function _handleGameOver(data) {
    if (isGameOver) return;
    isGameOver = true;
    isDrawingLocked = true;
    _clearAllTimers();
    if (data && data.scores) scores = { ...data.scores };
    _hideStageOverlay();
    _updateAllUI();

    const sorted = [...players].sort((a, b) => (scores[b.id] || 0) - (scores[a.id] || 0));
    const topScore = sorted[0] ? (scores[sorted[0].id] || 0) : 0;
    const winners = sorted.filter((p) => (scores[p.id] || 0) === topScore);
    const isDraw = winners.length > 1 && topScore > 0;
    const iWon = !_isSpectator() && winners.some((w) => String(w.id) === String(myId));
    const names = winners.map((w) => w.name).join(', ');
    const reason = isDraw
      ? `공동 우승: ${names} (${topScore}점)`
      : (iWon ? `최종 우승! (${topScore}점)` : `${names || '상대방'}님 우승 (${topScore}점)`);

    _setGameTimeout(() => {
      if (_onResult) _onResult(isDraw ? 'draw' : iWon, reason);
    }, 800);
  }

  /* ═══════════════════════════════════════════════════════════════
     오버레이 (제시어 선택 — 고대비 #fbfaf6 카드 + #16181b 글씨)
     ═══════════════════════════════════════════════════════════════ */
  function _showWordChoiceOverlay(choices, curDrawer) {
    const ov = _stageEl && _stageEl.querySelector('#cm-stage-overlay');
    const card = _stageEl && _stageEl.querySelector('#cm-overlay-card');
    if (!ov || !card) return;

    isWaitingWordChoice = true;
    isDrawingLocked = true;
    choiceTimeLeft = WORD_CHOICE_TIME;

    const btnsHtml = (choices || []).map((w) => `
      <button type="button" class="cm-choice-btn" data-cm-word="${_escapeHtml(w)}">${_escapeHtml(w)}</button>
    `).join('');

    card.innerHTML = `
      <h3>제시어를 고르세요</h3>
      <p id="cm-choice-timer">남은 시간 ${choiceTimeLeft}초 안에 고르지 않으면 자동으로 정해져요.</p>
      <div class="cm-choice-row">${btnsHtml}</div>
    `;
    ov.classList.remove('hidden');

    card.querySelectorAll('[data-cm-word]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const picked = btn.getAttribute('data-cm-word');
        if (!picked) return;
        _playSfx('playClick');
        _hideStageOverlay();
        if (isHost) {
          _hostStartTimerWithWord(picked, curDrawer || _getCurrentDrawer());
        } else if (typeof P2P !== 'undefined') {
          P2P.send({ type: 'WORD_CHOSEN', word: picked });
        }
      });
    });

    if (choiceCountdownInterval) clearInterval(choiceCountdownInterval);
    choiceCountdownInterval = setInterval(() => {
      choiceTimeLeft = Math.max(0, choiceTimeLeft - 1);
      const tEl = card.querySelector('#cm-choice-timer');
      if (tEl) tEl.textContent = `남은 시간 ${choiceTimeLeft}초 안에 고르지 않으면 자동으로 정해져요.`;
      if (choiceTimeLeft <= 0) {
        clearInterval(choiceCountdownInterval);
        choiceCountdownInterval = null;
      }
    }, 1000);
  }

  function _showWordChoiceWaiting(drawerName) {
    const ov = _stageEl && _stageEl.querySelector('#cm-stage-overlay');
    const card = _stageEl && _stageEl.querySelector('#cm-overlay-card');
    if (!ov || !card) return;
    isWaitingWordChoice = true;
    isDrawingLocked = true;
    card.innerHTML = `
      <h3>${_escapeHtml(drawerName || '출제자')}님이 제시어를 고르고 있어요</h3>
      <p>잠시만 기다리면 그림이 시작돼요.</p>
    `;
    ov.classList.remove('hidden');
  }

  function _showRoundEndOverlay(heading, answer) {
    const ov = _stageEl && _stageEl.querySelector('#cm-stage-overlay');
    const card = _stageEl && _stageEl.querySelector('#cm-overlay-card');
    if (!ov || !card) return;
    const isFinal = round >= totalRounds;
    card.innerHTML = `
      <h3>${_escapeHtml(heading)}</h3>
      <div class="cm-overlay-word">${_escapeHtml(answer || '비공개')}</div>
      <p>${isFinal ? '최종 점수를 집계하고 있어요.' : '잠시 후 다음 라운드가 시작돼요.'}</p>
    `;
    ov.classList.remove('hidden');
  }

  function _hideStageOverlay() {
    if (choiceCountdownInterval) {
      clearInterval(choiceCountdownInterval);
      choiceCountdownInterval = null;
    }
    const ov = _stageEl && _stageEl.querySelector('#cm-stage-overlay');
    if (ov) ov.classList.add('hidden');
  }

  /* ═══════════════════════════════════════════════════════════════
     UI 업데이트
     ═══════════════════════════════════════════════════════════════ */
  function _buildHintString() {
    const len = wordLength || wordChosungArr.length;
    if (!len) return '__';
    const chars = [];
    for (let i = 0; i < len; i++) {
      const ch = wordChosungArr[i] || '_';
      if (ch === ' ') {
        chars.push(' ');
      } else if (timeLeft <= 15) {
        chars.push(ch);
      } else if (timeLeft <= 30 && (i === 0 || i === len - 1)) {
        chars.push(ch);
      } else if (timeLeft <= 60 && i === len - 1) {
        chars.push(ch);
      } else {
        chars.push('_');
      }
    }
    return chars.join(' ');
  }

  function _updateTopWordBar() {
    if (!_stageEl) return;
    const labelEl = _stageEl.querySelector('#cm-word-label');
    const textEl = _stageEl.querySelector('#cm-word-text');
    const metaEl = _stageEl.querySelector('#cm-word-meta');
    if (!labelEl || !textEl) return;

    const isDr = _isDrawer();
    if (isWaitingWordChoice) {
      labelEl.textContent = '주제어';
      textEl.textContent = '고르는 중';
      textEl.classList.remove('cm-hint-letters');
      if (metaEl) metaEl.textContent = '';
    } else if (isDr) {
      labelEl.textContent = '주제어';
      textEl.textContent = currentWord || '준비 중';
      textEl.classList.remove('cm-hint-letters');
      if (metaEl) metaEl.textContent = currentWord ? `${currentWord.length}글자` : '';
    } else if (solvedPlayers.has(String(myId))) {
      labelEl.textContent = '정답';
      textEl.textContent = currentWord || '맞혔어요!';
      textEl.classList.remove('cm-hint-letters');
      if (metaEl) metaEl.textContent = '';
    } else {
      labelEl.textContent = '주제어';
      textEl.textContent = _buildHintString();
      textEl.classList.add('cm-hint-letters');
      if (metaEl) metaEl.textContent = wordLength > 0 ? `${wordLength}글자` : '';
    }
  }

  function _updateAllUI() {
    if (!_stageEl) return;
    const isDr = _isDrawer();
    _stageEl.classList.toggle('is-guesser', !isDr);

    const sub = _stageEl.querySelector('#cm-round-sub');
    if (sub) sub.textContent = `${round}라운드 / ${totalRounds}`;

    const toolbar = _stageEl.querySelector('#cm-toolbar');
    if (toolbar) toolbar.classList.toggle('hidden', !isDr || isWaitingWordChoice);
    const pal = _stageEl.querySelector('#cm-palette');
    if (pal) pal.classList.toggle('hidden', !isDr || isWaitingWordChoice);
    if (isDr && remoteCursorEl) remoteCursorEl.classList.add('hidden');

    _syncPaletteUI();
    _renderPlayersRail();
    _updateTopWordBar();
    _renderActionBar();
    _updateTimerBar();
  }

  function _syncPaletteUI() {
    const pal = _stageEl && _stageEl.querySelector('#cm-palette');
    if (!pal) return;
    pal.querySelectorAll('[data-cm-color]').forEach((btn) => {
      const active = !isCustomColor && currentTool !== 'eraser' && btn.getAttribute('data-cm-color').toLowerCase() === currentColor.toLowerCase();
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
    const rb = pal.querySelector('#cm-rainbow-btn');
    if (rb) rb.classList.toggle('is-active', isCustomColor && currentTool !== 'eraser');
  }

  function _renderPlayersRail() {
    const rail = _stageEl && _stageEl.querySelector('#cm-op-rail');
    if (!rail || !window.GachiStage) return;
    const curDrawer = _getCurrentDrawer();
    const drawerId = curDrawer ? String(curDrawer.id) : '';

    rail.innerHTML = players.map((p) => {
      const pid = String(p.id);
      const isMe = pid === String(myId);
      const isDr = pid === drawerId;
      const isSolved = solvedPlayers.has(pid);
      const wb = wrongBubbles.get(pid);

      let subText = '생각 중';
      if (isDr) subText = isWaitingWordChoice ? '제시어 고르는 중' : '그리는 중';
      else if (isSolved) subText = '맞혔어요';

      const strip = window.GachiStage.renderPlayerStrip({
        player: p,
        nameOverride: isMe ? '나' : p.name,
        subText,
        bigHtml: String(scores[p.id] || 0),
        isTurn: isDr,
        isOut: false
      });
      const bubbleHtml = wb
        ? `<span class="cm-wrong-bubble" role="status">${_escapeHtml(wb.text)}</span>`
        : '';
      return strip
        .replace('<div class="seat">', `<div class="seat cm-seat" data-pid="${_escapeHtml(pid)}">`)
        .replace(/<\/div>$/, `${bubbleHtml}</div>`);
    }).join('');
  }

  function _syncActionToolsUI() {
    if (!_stageEl) return;
    const brushBtn = _stageEl.querySelector('#btn-cm-brush');
    const fillBtn = _stageEl.querySelector('#btn-cm-fill');
    const eraserBtn = _stageEl.querySelector('#btn-cm-eraser');
    if (brushBtn) brushBtn.setAttribute('aria-pressed', currentTool === 'brush' ? 'true' : 'false');
    if (fillBtn) fillBtn.setAttribute('aria-pressed', currentTool === 'fill' ? 'true' : 'false');
    if (eraserBtn) eraserBtn.setAttribute('aria-pressed', currentTool === 'eraser' ? 'true' : 'false');

    const sizeVal = _stageEl.querySelector('#cm-size-val');
    const sizeDot = _stageEl.querySelector('#cm-size-dot');
    const sizeSlider = _stageEl.querySelector('#cm-size-slider');
    if (sizeVal) sizeVal.textContent = String(currentBrushSize);
    if (sizeSlider && Number(sizeSlider.value) !== currentBrushSize) sizeSlider.value = String(currentBrushSize);
    if (sizeDot) {
      const dotPx = Math.max(4, Math.min(20, Math.round(currentBrushSize * 0.55)));
      sizeDot.style.width = `${dotPx}px`;
      sizeDot.style.height = `${dotPx}px`;
      sizeDot.style.background = currentTool === 'eraser' ? '#e2e8f0' : currentColor;
    }
  }

  function _renderActionBar() {
    if (!_stageEl) return;
    const bodyEl = _stageEl.querySelector('#cm-ac-body');
    const titleEl = _stageEl.querySelector('#cm-ac-title');
    const subEl = _stageEl.querySelector('#cm-ac-sub');
    const btEl = _stageEl.querySelector('#cm-ac-bt');
    if (!titleEl || !subEl || !btEl) return;

    const curDrawer = _getCurrentDrawer();
    const isDr = _isDrawer();
    const totalGuessers = Math.max(1, players.length - 1);
    const solvedCount = Array.from(solvedPlayers).filter((id) => !curDrawer || String(id) !== String(curDrawer.id)).length;
    const remainGuessers = Math.max(0, totalGuessers - solvedCount);

    let modeKey = '';

    const acEl = _stageEl.querySelector('#cm-ac');
    if (isWaitingWordChoice) {
      titleEl.textContent = isDr ? '제시어를 골라 주세요' : `${curDrawer ? curDrawer.name : '출제자'}님이 제시어를 고르는 중`;
      subEl.textContent = '잠시 후 그림 그리기가 시작돼요.';
      modeKey = 'waiting';
      if (_lastActionModeKey !== modeKey) btEl.innerHTML = '';
    } else if (isDr) {
      titleEl.textContent = '';
      subEl.textContent = '';
      modeKey = 'drawer';
      if (_lastActionModeKey !== modeKey) btEl.innerHTML = '';
      _syncActionToolsUI();
    } else if (solvedPlayers.has(String(myId))) {
      titleEl.textContent = '정답을 맞혔어요!';
      subEl.textContent = `${remainGuessers}명이 더 맞히면 라운드가 끝나요.`;
      modeKey = 'solved';
      if (_lastActionModeKey !== modeKey) btEl.innerHTML = '';
    } else if (_isSpectator()) {
      titleEl.textContent = `${curDrawer ? curDrawer.name : '출제자'}님이 그리고 있어요`;
      subEl.textContent = '관전 중이에요.';
      modeKey = 'spectator';
      if (_lastActionModeKey !== modeKey) btEl.innerHTML = '';
    } else {
      titleEl.textContent = '';
      subEl.textContent = '';
      modeKey = 'guesser';
      if (_lastActionModeKey !== modeKey) {
        btEl.innerHTML = `
          <input type="text" class="fi" id="cm-guess-input" maxlength="24" aria-label="정답 입력" placeholder="정답을 입력하세요" autocomplete="off" />
          <button type="button" class="go" id="btn-cm-guess">정답 보내기</button>
        `;
        const inp = btEl.querySelector('#cm-guess-input');
        if (inp) {
          inp.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              _submitGuess();
            }
          });
        }
        btEl.querySelector('#btn-cm-guess')?.addEventListener('click', _submitGuess);
      }
    }

    if (bodyEl) bodyEl.classList.toggle('hidden', modeKey === 'drawer');
    if (acEl) {
      acEl.classList.toggle('is-guesser-bar', modeKey === 'guesser');
      acEl.classList.toggle('is-drawer-bar', modeKey === 'drawer');
    }
    _lastActionModeKey = modeKey;
  }

  function _submitGuess() {
    if (!_canGuess()) return;
    const inp = _stageEl && _stageEl.querySelector('#cm-guess-input');
    const text = (inp ? inp.value : '').trim().slice(0, 24);
    if (!text) {
      if (inp) inp.focus();
      return;
    }
    if (inp) inp.value = '';
    const me = players.find((p) => String(p.id) === String(myId));
    const myName = me ? me.name : (_context.myNickname || '나');
    if (isHost) {
      _hostProcessGuess(myId, myName, text);
    } else if (typeof P2P !== 'undefined') {
      P2P.send({ type: 'SUBMIT_GUESS', guesserId: myId, guessText: text });
    }
  }

  function _updateTimerBar() {
    const fill = _stageEl && _stageEl.querySelector('#cm-timer-fill');
    if (!fill) return;
    const pct = Math.max(0, Math.min(100, Math.round((timeLeft / ROUND_TIME) * 100)));
    fill.style.width = `${pct}%`;
  }

  function _updateTimerDisplay(sec) {
    const prev = timeLeft;
    timeLeft = Math.max(0, Number(sec) || 0);
    _updateTimerBar();
    // 60초 / 30초 / 15초 힌트 전환 시 상단 주제어 갱신
    if (!_isDrawer() && ((prev > 60 && timeLeft <= 60) || (prev > 30 && timeLeft <= 30) || (prev > 15 && timeLeft <= 15))) {
      _updateTopWordBar();
    }
  }

  /* ═══════════════════════════════════════════════════════════════
     P2P 수신 및 스냅샷 / 퇴장 처리
     ═══════════════════════════════════════════════════════════════ */
  function _onMessage(data, senderId) {
    if (!data || typeof data !== 'object' || isGameOver) return;

    const DRAW_MSG_TYPES = ['DRAW_START', 'DRAW_MOVE', 'DRAW_END', 'DRAW_UNDO', 'DRAW_REDO', 'DRAW_FILL', 'CLEAR_CANVAS', 'DRAWER_CURSOR'];
    if (isHost && senderId && senderId !== 'host') {
      if (DRAW_MSG_TYPES.includes(data.type)) {
        const curDrawer = _getCurrentDrawer();
        if (!curDrawer || String(curDrawer.id) !== String(senderId) || isWaitingWordChoice) {
          return;
        }
        if (typeof P2P !== 'undefined') P2P.send(data, null, senderId);
      }
    }

    switch (data.type) {
      case 'CHOOSE_WORD_REQ': {
        round = data.round || round;
        totalRounds = data.totalRounds || totalRounds;
        drawerIdx = typeof data.drawerIdx === 'number' ? data.drawerIdx : drawerIdx;
        const curDrawer = _getCurrentDrawer() || { id: data.drawerId, name: data.drawerName };
        const amIDrawer = String(curDrawer.id) === String(myId);
        strokes = [];
        redoStack = [];
        activeStroke = null;
        _redrawCanvas();
        if (amIDrawer) _showWordChoiceOverlay(data.choices, curDrawer);
        else _showWordChoiceWaiting(curDrawer.name);
        _lastActionModeKey = '';
        _updateAllUI();
        break;
      }

      case 'WAIT_WORD_CHOICE': {
        round = data.round || round;
        totalRounds = data.totalRounds || totalRounds;
        drawerIdx = typeof data.drawerIdx === 'number' ? data.drawerIdx : drawerIdx;
        const curDrawer = _getCurrentDrawer() || { id: data.drawerId, name: data.drawerName };
        strokes = [];
        redoStack = [];
        activeStroke = null;
        _redrawCanvas();
        _showWordChoiceWaiting(curDrawer.name);
        _lastActionModeKey = '';
        _updateAllUI();
        break;
      }

      case 'WORD_CHOSEN': {
        if (isHost && isWaitingWordChoice) {
          const curDrawer = _getCurrentDrawer();
          if (senderId && senderId !== 'host' && (!curDrawer || String(curDrawer.id) !== String(senderId))) break;
          clearTimeout(_wordChoiceAutoTimer);
          _wordChoiceAutoTimer = null;
          _hostStartTimerWithWord(data.word, curDrawer);
        }
        break;
      }

      case 'START_ROUND':
        _handleStartRound(data);
        break;

      case 'TIMER_TICK':
        if (!isHost) _updateTimerDisplay(data.timeLeft);
        break;

      case 'DRAW_START': {
        if (_isDrawer()) break;
        const pt = _safeCanvasPoint(data.point);
        if (!pt) break;
        const rawSize = Number(data.size);
        const rawOp = Number(data.opacity);
        activeStroke = {
          id: data.strokeId,
          color: _safeStrokeColor(data.color),
          size: Number.isFinite(rawSize) ? Math.max(1, Math.min(80, rawSize)) : 9,
          opacity: Number.isFinite(rawOp) ? Math.max(0.05, Math.min(1.0, rawOp)) : 1.0,
          isEraser: Boolean(data.isEraser),
          points: [pt]
        };
        _redrawCanvas();
        _handleRemoteDrawerCursor({ visible: true, point: pt, color: activeStroke.color, tool: activeStroke.isEraser ? 'eraser' : 'brush' });
        break;
      }

      case 'DRAW_MOVE': {
        if (_isDrawer() || !activeStroke) break;
        const pt = _safeCanvasPoint(data.point);
        if (!pt) break;
        activeStroke.points.push(pt);
        _redrawCanvas();
        _handleRemoteDrawerCursor({ visible: true, point: pt, color: activeStroke.color, tool: activeStroke.isEraser ? 'eraser' : 'brush' });
        break;
      }

      case 'DRAW_END':
        if (_isDrawer()) break;
        if (activeStroke) {
          strokes.push(activeStroke);
          activeStroke = null;
          _redrawCanvas();
        }
        break;

      case 'DRAW_UNDO':
        if (_isDrawer()) break;
        if (strokes.length > 0) {
          redoStack.push(strokes.pop());
          _redrawCanvas();
        }
        break;

      case 'DRAW_REDO':
        if (_isDrawer()) break;
        if (redoStack.length > 0) {
          strokes.push(redoStack.pop());
          _redrawCanvas();
        }
        break;

      case 'DRAW_FILL': {
        if (_isDrawer()) break;
        const pt = _safeCanvasPoint(data.point);
        if (!pt) break;
        strokes.push({ id: data.strokeId, type: 'fill', color: _safeStrokeColor(data.color), point: pt });
        _redrawCanvas();
        break;
      }

      case 'CLEAR_CANVAS':
        strokes = [];
        redoStack = [];
        activeStroke = null;
        _redrawCanvas();
        break;

      case 'DRAWER_CURSOR':
        if (!_isDrawer()) _handleRemoteDrawerCursor(data);
        break;

      case 'SUBMIT_GUESS':
        if (isHost) {
          const actualPlayer = (senderId && senderId !== 'host')
            ? players.find((p) => String(p.id) === String(senderId))
            : players.find((p) => String(p.id) === String(data.guesserId));
          if (!actualPlayer) break;
          _hostProcessGuess(actualPlayer.id, actualPlayer.name, data.guessText);
        }
        break;

      case 'PLAYER_CORRECT':
        _handlePlayerCorrect(data);
        break;

      case 'ROUND_OVER':
        _handleRoundOver(data);
        break;

      case 'ROUND_TIMEOUT':
        _handleRoundTimeout(data);
        break;

      case 'WRONG_GUESS':
        _handleWrongGuess(data);
        break;

      case 'GAME_OVER':
        _handleGameOver(data);
        break;

      case 'CATCHMIND_SYNC_STATE':
        if (typeof data.drawerIdx === 'number') drawerIdx = data.drawerIdx;
        if (typeof data.round === 'number') round = data.round;
        if (typeof data.totalRounds === 'number') totalRounds = data.totalRounds;
        if (data.scores) scores = { ...data.scores };
        if (Array.isArray(data.strokes)) strokes = data.strokes;
        if (Array.isArray(data.solvedPlayers)) solvedPlayers = new Set(data.solvedPlayers.map(String));
        if (typeof data.wordLength === 'number') wordLength = data.wordLength;
        if (Array.isArray(data.chosungArr)) wordChosungArr = [...data.chosungArr];
        if (typeof data.timeLeft === 'number') timeLeft = data.timeLeft;
        _lastActionModeKey = '';
        _redrawCanvas();
        _updateAllUI();
        break;
    }
  }

  function onSidebarRedrawn() {
    _renderPlayersRail();
  }

  function isPlayerSolved(playerId) {
    return Boolean(solvedPlayers && solvedPlayers.has(String(playerId)));
  }

  function sendSnapshotTo(targetPeerId) {
    if (!isHost || typeof P2P === 'undefined') return;
    P2P.send({
      type: 'CATCHMIND_SYNC_STATE',
      drawerIdx,
      round,
      totalRounds,
      scores,
      strokes,
      solvedPlayers: Array.from(solvedPlayers),
      wordLength,
      chosungArr: wordChosungArr,
      timeLeft
    }, targetPeerId);
  }

  function removePlayer(playerId) {
    if (isGameOver || !players || players.length === 0) return;
    const idx = players.findIndex((p) => String(p.id) === String(playerId));
    if (idx === -1) return;

    const safeIdx = ((drawerIdx % players.length) + players.length) % players.length;
    const wasDrawer = idx === safeIdx;

    players.splice(idx, 1);
    if (players.length === 0) return;

    if (idx < drawerIdx) drawerIdx = Math.max(0, drawerIdx - 1);
    else if (idx === drawerIdx) drawerIdx = drawerIdx % players.length;

    if (players.length <= 1) {
      _clearAllTimers();
      isGameOver = true;
      const winner = players[0];
      if (winner) {
        const iWon = !_isSpectator() && (String(winner.id) === String(myId) || (winner.isHost && isHost));
        const reason = iWon ? '상대방이 나가서 승리했어요!' : `${winner.name}님 승리!`;
        setTimeout(() => { if (_onResult) _onResult(iWon, reason); }, 700);
      }
      return;
    }

    _renderPlayersRail();

    if (isHost && wasDrawer) {
      _clearAllTimers();
      isDrawingLocked = true;
      _setGameTimeout(() => {
        if (!isGameOver) _hostStartRound();
      }, 1500);
    } else if (isHost && !isTransitioningRound && !isWaitingWordChoice) {
      const totalGuessers = Math.max(1, players.length - 1);
      const curDrawer = _getCurrentDrawer();
      const solvedNonDrawer = Array.from(solvedPlayers).filter((id) => !curDrawer || String(id) !== String(curDrawer.id)).length;
      if (solvedNonDrawer >= totalGuessers) {
        isTransitioningRound = true;
        isDrawingLocked = true;
        _clearAllTimers();
        const overPkt = { type: 'ROUND_OVER', word: currentWord, scores };
        if (!_isDevMode() && typeof P2P !== 'undefined') P2P.send(overPkt);
        _handleRoundOver(overPkt);
      }
    }
  }

  /* ── 검증/디버그 훅 ── */
  const _debug = {
    getState: () => ({
      round,
      totalRounds,
      drawerIdx,
      isDrawer: _isDrawer(),
      isWaitingWordChoice,
      wordLength,
      strokeCount: strokes.length,
      currentColor,
      currentTool,
      brushSize: _currentBrushPx(),
      swatchCount: PALETTE_SWATCHES.length
    }),
    setDemoState: (demo) => {
      if (!demo) return;
      _clearAllTimers();
      if (Array.isArray(demo.players)) players = [...demo.players];
      if (demo.myId) myId = String(demo.myId);
      if (typeof demo.isHost === 'boolean') isHost = demo.isHost;
      if (typeof demo.round === 'number') round = demo.round;
      if (typeof demo.totalRounds === 'number') totalRounds = demo.totalRounds;
      if (typeof demo.drawerIdx === 'number') drawerIdx = demo.drawerIdx;
      if (demo.scores) scores = { ...demo.scores };
      if (Array.isArray(demo.solvedPlayers)) solvedPlayers = new Set(demo.solvedPlayers.map(String));
      if (typeof demo.forceRole === 'string' || demo.forceRole === null) _demoForceRole = demo.forceRole;
      if (typeof demo.timeLeft === 'number') timeLeft = demo.timeLeft;
      currentWord = demo.word || '';
      wordLength = demo.wordLength || currentWord.length;
      wordChosungArr = Array.isArray(demo.chosungArr) ? [...demo.chosungArr] : _wordToChosungArr(currentWord);
      isWaitingWordChoice = Boolean(demo.showWordChoice);
      isTransitioningRound = false;
      isDrawingLocked = !_isDrawer() || isWaitingWordChoice;
      strokes = Array.isArray(demo.strokes) ? demo.strokes : [];
      redoStack = [];
      activeStroke = null;
      _lastActionModeKey = '';

      if (demo.showWordChoice) {
        _showWordChoiceOverlay(demo.choices || ['눈사람', '비행기', '카피바라'], _getCurrentDrawer());
      } else {
        _hideStageOverlay();
      }
      _redrawCanvas();
      _updateAllUI();
    },
    drawDemoSnowman: () => {
      // 시각 검증용 눈사람 일러스트 스트로크
      const pt = (x, y) => ({ x: x / CANVAS_W, y: y / CANVAS_H });
      const arcPts = (cx, cy, rx, ry, steps = 28) => {
        const arr = [];
        for (let i = 0; i <= steps; i++) {
          const a = (i / steps) * Math.PI * 2;
          arr.push(pt(cx + Math.cos(a) * rx, cy + Math.sin(a) * ry));
        }
        return arr;
      };
      strokes = [
        { id: 1, color: '#3aa0dc', size: 8, opacity: 1, isEraser: false, points: [pt(92, 372), pt(240, 362), pt(420, 368), pt(646, 360)] },
        { id: 2, color: '#16181b', size: 8, opacity: 1, isEraser: false, points: arcPts(362, 290, 96, 76) },
        { id: 3, color: '#16181b', size: 8, opacity: 1, isEraser: false, points: arcPts(362, 154, 65, 58) },
        { id: 4, color: '#16181b', size: 9, opacity: 1, isEraser: false, points: [pt(296, 102), pt(426, 102)] },
        { id: 5, color: '#16181b', size: 9, opacity: 1, isEraser: false, points: [pt(318, 100), pt(324, 48), pt(400, 50), pt(404, 100)] },
        { id: 6, color: '#d1372c', size: 11, opacity: 1, isEraser: false, points: [pt(322, 74), pt(400, 76)] },
        { id: 7, color: '#16181b', size: 12, opacity: 1, isEraser: false, points: [pt(340, 142)] },
        { id: 8, color: '#16181b', size: 12, opacity: 1, isEraser: false, points: [pt(384, 142)] },
        { id: 9, color: '#e5812a', size: 9, opacity: 1, isEraser: false, points: [pt(360, 158), pt(402, 166), pt(360, 172)] },
        { id: 10, color: '#d1372c', size: 14, opacity: 1, isEraser: false, points: [pt(304, 212), pt(362, 224), pt(424, 212)] },
        { id: 11, color: '#d1372c', size: 14, opacity: 1, isEraser: false, points: [pt(406, 218), pt(426, 272)] },
        { id: 12, color: '#7a8086', size: 8, opacity: 1, isEraser: false, points: [pt(268, 266), pt(186, 216)] },
        { id: 13, color: '#7a8086', size: 8, opacity: 1, isEraser: false, points: [pt(456, 262), pt(534, 200)] },
        { id: 14, color: '#16181b', size: 13, opacity: 1, isEraser: false, points: [pt(362, 258)] },
        { id: 15, color: '#16181b', size: 13, opacity: 1, isEraser: false, points: [pt(362, 292)] },
        { id: 16, color: '#16181b', size: 13, opacity: 1, isEraser: false, points: [pt(362, 326)] },
        { id: 17, color: '#3aa0dc', size: 12, opacity: 1, isEraser: false, points: [pt(120, 74)] },
        { id: 18, color: '#3aa0dc', size: 12, opacity: 1, isEraser: false, points: [pt(196, 130)] },
        { id: 19, color: '#3aa0dc', size: 12, opacity: 1, isEraser: false, points: [pt(560, 66)] },
        { id: 20, color: '#3aa0dc', size: 12, opacity: 1, isEraser: false, points: [pt(634, 132)] }
      ];
      _redrawCanvas();
    },
    undo: _undoStroke,
    clear: () => _clearCanvas(true),
    submitGuess: (text) => {
      const inp = _stageEl && _stageEl.querySelector('#cm-guess-input');
      if (inp) inp.value = text;
      _submitGuess();
    },
    triggerWrongGuess: (playerId, text) => _showWrongBubble(playerId, text),
    showRemoteCursor: (point, color = '#d1372c', tool = 'brush') => _handleRemoteDrawerCursor({ visible: true, point, color, tool })
  };

  return { init, destroy, sendSnapshotTo, onSidebarRedrawn, isPlayerSolved, removePlayer, _debug };
})();

if (typeof window !== 'undefined') window.CatchmindGame = CatchmindGame;
