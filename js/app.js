/**
 * app.js - P2P 아케이드 플랫폼 메인 컨트롤러
 * (2~5인 다중 플레이, 오목 반응형 & 2인 제한, 셔플, 실시간 퇴장 알림 및 참가자 목록 즉각 제거)
 */
(() => {
  'use strict';

  const _bridge = (typeof window !== 'undefined' && window.UIBridge) ? window.UIBridge : null;
  if (typeof window !== 'undefined' && window.ViewportMode && typeof window.ViewportMode.init === 'function') {
    window.ViewportMode.init({ manageTheme: false });
  }

  /* ── 동적 지연 로더 (초기 진입 로딩 속도 최적화) ── */
  const GAMES_CSS_URL = 'css/games.css?v=6.1.0';
  const CHESS_JS_DEP = {
    src: 'https://cdnjs.cloudflare.com/ajax/libs/chess.js/0.10.3/chess.min.js',
    integrity: 'sha384-aH7F59TKSh8OEAivbclch9UUnWn/Uy8AQlYYKzpVaQkAp8W6IF2VocW/knEeRwT0',
    crossorigin: 'anonymous'
  };
  const THREE_JS_DEP = {
    src: 'https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js',
    integrity: 'sha384-CI3ELBVUz9XQO+97x6nwMDPosPR5XvsxW2ua7N1Xeygeh1IxtgqtCkGfQY9WWdHu',
    crossorigin: 'anonymous'
  };

  const _scriptLoadCache = new Map();
  let _gamesCssPromise = null;
  let _gameLaunchSeq = 0;

  function _loadAssetScript(entry, isModule = false) {
    const spec = (typeof entry === 'string') ? { src: entry } : entry;
    if (!spec || !spec.src) return Promise.resolve();
    if (_scriptLoadCache.has(spec.src)) return _scriptLoadCache.get(spec.src);

    const p = new Promise((resolve, reject) => {
      const existing = document.querySelector(`script[src="${spec.src}"]`);
      if (existing) {
        if (existing.dataset.loaded === '1') {
          resolve();
          return;
        }
        existing.addEventListener('load', () => resolve(), { once: true });
        existing.addEventListener('error', () => {
          _scriptLoadCache.delete(spec.src);
          reject(new Error(`Script load failed: ${spec.src}`));
        }, { once: true });
        return;
      }
      const s = document.createElement('script');
      if (isModule) s.type = 'module';
      s.src = spec.src;
      if (spec.integrity) s.integrity = spec.integrity;
      if (spec.crossorigin) s.crossOrigin = spec.crossorigin;
      s.async = false;
      s.addEventListener('load', () => {
        s.dataset.loaded = '1';
        resolve();
      }, { once: true });
      s.addEventListener('error', () => {
        _scriptLoadCache.delete(spec.src);
        s.remove();
        reject(new Error(`Script load failed: ${spec.src}`));
      }, { once: true });
      document.head.appendChild(s);
    });

    _scriptLoadCache.set(spec.src, p);
    return p;
  }

  function _ensureGamesCss() {
    if (_gamesCssPromise) return _gamesCssPromise;
    const existing = document.querySelector(`link[rel="stylesheet"][href="${GAMES_CSS_URL}"]`);
    if (existing) {
      _gamesCssPromise = Promise.resolve();
      return _gamesCssPromise;
    }
    _gamesCssPromise = new Promise((resolve) => {
      const link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = GAMES_CSS_URL;
      link.addEventListener('load', () => resolve(), { once: true });
      link.addEventListener('error', () => {
        _gamesCssPromise = null;
        resolve();
      }, { once: true });
      document.head.appendChild(link);
    });
    return _gamesCssPromise;
  }

  function _ensureGameLoaded(gameKey) {
    const def = GAMES[gameKey];
    if (!def) return Promise.resolve(null);

    const cssPromise = _ensureGamesCss();
    const existingMod = def.getModule ? def.getModule() : def.module;
    if (existingMod) {
      return cssPromise.then(() => existingMod);
    }

    if (Array.isArray(def.moduleDeps)) {
      def.moduleDeps.forEach(m => {
        _loadAssetScript(m, true).catch(err => console.warn('[LazyLoad] 선택 모듈 로드 실패:', m, err));
      });
    }

    const loadSeq = async () => {
      if (Array.isArray(def.deps)) {
        for (const dep of def.deps) {
          await _loadAssetScript(dep, false);
        }
      }
      if (Array.isArray(def.scripts)) {
        for (const sc of def.scripts) {
          await _loadAssetScript(sc, false);
        }
      }
      await cssPromise;
      return def.getModule ? def.getModule() : def.module;
    };

    return loadSeq();
  }

  function _prefetchGameAssets(gameKey) {
    if (!gameKey || !GAMES[gameKey]) return;
    _ensureGameLoaded(gameKey).catch(() => {});
  }

  /* ── 게임 목록 정의 ── */
  const GAMES = {
    gomoku:      { getModule: () => (typeof GomokuGame !== 'undefined' ? GomokuGame : window.GomokuGame),           scripts: ['js/games/gomoku.js?v=6.1.0'],                                         title: '오목',          maxPlayers: 2, isTurnBased: true },
    chess:       { getModule: () => (typeof ChessGame !== 'undefined' ? ChessGame : window.ChessGame),              deps: [CHESS_JS_DEP], scripts: ['js/games/chess.js?v=6.2.0'],                   title: '체스',          maxPlayers: 2, isTurnBased: true },
    janggi:      { getModule: () => (typeof JanggiGame !== 'undefined' ? JanggiGame : window.JanggiGame),           scripts: ['js/games/janggi.js?v=6.2.0'],                                         title: '장기',          maxPlayers: 2, isTurnBased: true },
    alkkagi:     { getModule: () => (typeof AlkkagiGame !== 'undefined' ? AlkkagiGame : window.AlkkagiGame),        scripts: ['js/games/alkkagi.js?v=6.3.0'],                                        title: '알까기',        maxPlayers: 2, isTurnBased: true },
    quoridor:    { getModule: () => (typeof QuoridorGame !== 'undefined' ? QuoridorGame : window.QuoridorGame),     scripts: ['js/games/quoridor.js?v=6.3.0'],                                       title: '쿼리도',        maxPlayers: 2, isTurnBased: true },
    baskin31:    { getModule: () => (typeof Baskin31Game !== 'undefined' ? Baskin31Game : window.Baskin31Game),     scripts: ['js/games/baskin31.js?v=3.12.0'],                                       title: '베스킨라빈스 31', maxPlayers: 8, isTurnBased: true },
    wordchain:   { getModule: () => (typeof WordchainGame !== 'undefined' ? WordchainGame : window.WordchainGame),  deps: ['js/dict.js?v=6.0.0'], scripts: ['js/games/wordchain.js?v=6.1.0'],      title: '끝말잇기',      maxPlayers: 8, isTurnBased: true },
    apple:       { getModule: () => (typeof AppleGame !== 'undefined' ? AppleGame : window.AppleGame),              scripts: ['js/games/apple.js?v=5.8.0'],                                          title: '사과게임',        maxPlayers: 8, isTurnBased: false },
    typing:      { getModule: () => (typeof TypingGame !== 'undefined' ? TypingGame : window.TypingGame),           scripts: ['js/games/typing.js?v=5.8.0'],                                         title: '타자연습 대결',    maxPlayers: 8, isTurnBased: false },
    catchmind:   { getModule: () => (typeof CatchmindGame !== 'undefined' ? CatchmindGame : window.CatchmindGame),  scripts: ['js/games/catchmind.js?v=5.8.0'],                                      title: '캐치마인드',      maxPlayers: 8, isTurnBased: true },
    twentyq:     { getModule: () => (typeof TwentyQGame !== 'undefined' ? TwentyQGame : window.TwentyQGame),        scripts: ['js/games/twentyq.js?v=5.8.0'],                                        title: '스무고개',        maxPlayers: 8, isTurnBased: true },
    yutnori:     { getModule: () => (typeof YutnoriGame !== 'undefined' ? YutnoriGame : window.YutnoriGame),        scripts: ['js/games/yutnori.js?v=6.3.0'],                                         title: '윷놀이', maxPlayers: 4, isTurnBased: true },
    yacht:       { getModule: () => (typeof YachtGame !== 'undefined' ? YachtGame : window.YachtGame),              deps: [THREE_JS_DEP, 'js/games/yacht-dice3d.js?v=3.8.2'], moduleDeps: ['js/rapier-init.js?v=3.12.0'], scripts: ['js/games/yacht.js?v=3.12.0'], title: '요트 다이스', maxPlayers: 4, isTurnBased: true },
    seotda:      { getModule: () => (typeof SeotdaGame !== 'undefined' ? SeotdaGame : window.SeotdaGame),           scripts: ['js/games/seotda.js?v=6.1.0'],                                         title: '섯다',            maxPlayers: 5, isTurnBased: true },
    minesweeper: { getModule: () => (typeof MinesweeperGame !== 'undefined' ? MinesweeperGame : window.MinesweeperGame), scripts: ['js/games/minesweeper.js?v=5.8.0'],                               title: '지뢰찾기',      maxPlayers: 8, isTurnBased: false },
    blackjack:   { getModule: () => (typeof BlackjackGame !== 'undefined' ? BlackjackGame : window.BlackjackGame),  scripts: ['js/games/blackjack.js?v=6.4.0'],                                      title: '블랙잭',        maxPlayers: 5, isTurnBased: true },
    codebreaker: { getModule: () => (typeof CodeBreakerGame !== 'undefined' ? CodeBreakerGame : window.CodeBreakerGame), scripts: ['js/games/codebreaker.js?v=6.1.0'],                               title: '코드 브레이커', maxPlayers: 4, isTurnBased: true },
    tilerummy:   { getModule: () => (typeof TileRummyGame !== 'undefined' ? TileRummyGame : window.TileRummyGame),  scripts: ['js/games/tilerummy.js?v=6.4.0'],                                      title: '타일 러미',     maxPlayers: 4, isTurnBased: true },
    colorone:    { getModule: () => (typeof ColorOneGame !== 'undefined' ? ColorOneGame : window.ColorOneGame),     scripts: ['js/games/colorone.js?v=6.4.0'],                                       title: '컬러원',        maxPlayers: 6, isTurnBased: true },
    onechess:    { getModule: () => (typeof OneChessGame !== 'undefined' ? OneChessGame : window.OneChessGame),     scripts: ['js/games/onechess.js?v=6.2.0'],                                       title: '원 체스',       maxPlayers: 2, isTurnBased: true },
  };

  // 끝말잇기 첫 단어 랜덤 풀
  const START_WORDS = [
    '하늘', '바다', '비행기', '사과', '피아노', '고양이', '호랑이', '우주선', '초콜릿', '기차',
    '나무', '학교', '선생님', '가방', '모자', '시계', '자전거', '강아지', '바나나', '포도',
    '딸기', '수박', '오렌지', '자동차', '비행선', '우산', '선풍기', '도서관', '운동장', '음악',
    '미술', '과학', '수학', '한국', '서울', '부산', '제주도', '바람', '구름', '태양',
    '무지개', '꽃잎', '단풍', '눈사람', '선물', '편지', '사진', '카메라', '노트북', '게임기',
    '안경', '지갑', '열쇠', '의자', '책상', '침대', '거울', '창문', '신발', '양말',
    '장갑', '목도리', '패딩', '코트', '주스', '우유', '케이크', '과자', '사탕', '풍선'
  ];

  const MAX_ROOM_CAPACITY = 5;

  /* ── 🐾 동물 아바타 및 색상 팔레트 시스템 (캐주얼 단색 실루엣 벡터 에셋 24종) ── */
  const AVATAR_ICONS = [
    'ga-avatar ga-av-dog',
    'ga-avatar ga-av-cat',
    'ga-avatar ga-av-rabbit',
    'ga-avatar ga-av-bear',
    'ga-avatar ga-av-panda',
    'ga-avatar ga-av-koala',
    'ga-avatar ga-av-sheep',
    'ga-avatar ga-av-cow',
    'ga-avatar ga-av-pig',
    'ga-avatar ga-av-deer',
    'ga-avatar ga-av-hippo',
    'ga-avatar ga-av-elephant',
    'ga-avatar ga-av-bird',
    'ga-avatar ga-av-duck',
    'ga-avatar ga-av-penguin',
    'ga-avatar ga-av-owl',
    'ga-avatar ga-av-frog',
    'ga-avatar ga-av-otter',
    'ga-avatar ga-av-dolphin',
    'ga-avatar ga-av-fish',
    'ga-avatar ga-av-turtle',
    'ga-avatar ga-av-unicorn',
    'ga-avatar ga-av-dragon',
    'ga-avatar ga-av-paw'
  ];

  const LEGACY_AVATAR_MAP = {
    'fa-solid fa-dog': 'ga-avatar ga-av-dog',
    'fa-solid fa-cat': 'ga-avatar ga-av-cat',
    'fa-solid fa-frog': 'ga-avatar ga-av-frog',
    'fa-solid fa-paw': 'ga-avatar ga-av-paw',
    'fa-solid fa-fish': 'ga-avatar ga-av-fish',
    'fa-solid fa-dove': 'ga-avatar ga-av-bird',
    'fa-solid fa-crow': 'ga-avatar ga-av-owl',
    'fa-solid fa-otter': 'ga-avatar ga-av-otter',
    'fa-solid fa-dragon': 'ga-avatar ga-av-dragon',
    'fa-solid fa-horse': 'ga-avatar ga-av-unicorn',
    'fa-solid fa-hippo': 'ga-avatar ga-av-hippo',
    'fa-solid fa-kiwi-bird': 'ga-avatar ga-av-duck',
    'fa-solid fa-feather': 'ga-avatar ga-av-bird',
    'fa-solid fa-spider': 'ga-avatar ga-av-turtle',
    'fa-solid fa-shield-cat': 'ga-avatar ga-av-cat',
    'fa-solid fa-bugs': 'ga-avatar ga-av-rabbit',
    'ga-avatar ga-av-shiba': 'ga-avatar ga-av-dog',
    'ga-avatar ga-av-bunny': 'ga-avatar ga-av-rabbit',
    'ga-avatar ga-av-fox': 'ga-avatar ga-av-deer',
    'ga-avatar ga-av-chick': 'ga-avatar ga-av-bird',
    'ga-avatar ga-av-tiger': 'ga-avatar ga-av-bear',
    'ga-avatar ga-av-hamster': 'ga-avatar ga-av-rabbit',
    'ga-avatar ga-av-lion': 'ga-avatar ga-av-bear',
    'ga-avatar ga-av-capybara': 'ga-avatar ga-av-otter',
    'ga-avatar ga-av-raccoon': 'ga-avatar ga-av-koala'
  };

  function _normalizeAvatarIcon(icon) {
    if (!icon || typeof icon !== 'string') return '';
    return LEGACY_AVATAR_MAP[icon] || icon;
  }

  const AVATAR_COLORS = [
    '#38a169', '#3182ce', '#e53e3e', '#805ad5',
    '#d69e2e', '#dd6b20', '#d53f8c', '#319795',
    '#4a5568', '#2b6cb0', '#6b46c1', '#2f855a'
  ];

  function _getRandomAvatarIcon() {
    return AVATAR_ICONS[Math.floor(Math.random() * AVATAR_ICONS.length)];
  }
  function _getRandomAvatarColor() {
    return AVATAR_COLORS[Math.floor(Math.random() * AVATAR_COLORS.length)];
  }

  /* ── 상태 변수 (기본 닉네임: 익명 + 랜덤 동물/색상 고유 부여) ── */
  // 닉네임 초기화 - 익명인 경우 랜덤 숫자 4자리 붙여 고유화
  function _generateUniqueAnonNick() {
    const num = Math.floor(1000 + Math.random() * 9000);
    return `익명${num}`;
  }
  let myNickname = localStorage.getItem('arcade_nick') || '';
  if (!myNickname) {
    myNickname = _generateUniqueAnonNick();
    localStorage.setItem('arcade_nick', myNickname);
  }
  const _rawStoredAvatarIcon = localStorage.getItem('arcade_avatar_icon') || '';
  let myAvatarIcon = _normalizeAvatarIcon(_rawStoredAvatarIcon);
  let myAvatarColor = localStorage.getItem('arcade_avatar_color') || '';

  if (!myAvatarIcon) {
    myAvatarIcon = _getRandomAvatarIcon();
    localStorage.setItem('arcade_avatar_icon', myAvatarIcon);
  } else if (myAvatarIcon !== _rawStoredAvatarIcon) {
    localStorage.setItem('arcade_avatar_icon', myAvatarIcon);
  }
  if (!myAvatarColor) {
    myAvatarColor = _getRandomAvatarColor();
    localStorage.setItem('arcade_avatar_color', myAvatarColor);
  }

  // 🎨 닉네임 색상 염색약 (상점 아이템)
  let myNicknameColor = localStorage.getItem('arcade_name_color') || '';
  let myPurchasedNameColors = [];
  try {
    const rawPurchased = localStorage.getItem('arcade_purchased_name_colors');
    myPurchasedNameColors = rawPurchased ? JSON.parse(rawPurchased) : [];
    if (!Array.isArray(myPurchasedNameColors)) myPurchasedNameColors = [];
  } catch (_) {
    myPurchasedNameColors = [];
  }

  const SHOP_NICKNAME_COLORS = [
    {
      id: 'color_gold',
      name: '골드',
      hex: '#f59e0b',
      price: 500,
      desc: '골드 색상',
      icon: 'fa-solid fa-crown'
    },
    {
      id: 'color_pink',
      name: '핑크',
      hex: '#ec4899',
      price: 500,
      desc: '핑크 색상',
      icon: 'fa-solid fa-heart'
    },
    {
      id: 'color_blue',
      name: '하늘색',
      hex: '#0284c7',
      price: 500,
      desc: '하늘색',
      icon: 'fa-solid fa-droplet'
    },
    {
      id: 'color_green',
      name: '초록',
      hex: '#10b981',
      price: 500,
      desc: '초록 색상',
      icon: 'fa-solid fa-gem'
    },
    {
      id: 'color_purple',
      name: '보라',
      hex: '#8b5cf6',
      price: 500,
      desc: '보라 색상',
      icon: 'fa-solid fa-wand-magic-sparkles'
    },
    {
      id: 'color_red',
      name: '빨강',
      hex: '#ef4444',
      price: 500,
      desc: '빨강 색상',
      icon: 'fa-solid fa-fire'
    },
    {
      id: 'color_cyan',
      name: '청록',
      hex: '#06b6d4',
      price: 600,
      desc: '청록 색상',
      icon: 'fa-solid fa-bolt'
    },
    {
      id: 'color_rose',
      name: '로즈',
      hex: '#f43f5e',
      price: 600,
      desc: '로즈 색상',
      icon: 'fa-solid fa-heart'
    },
    {
      id: 'color_silver',
      name: '실버',
      hex: '#94a3b8',
      price: 700,
      desc: '실버 색상',
      icon: 'fa-solid fa-shield'
    },
    {
      id: 'color_rainbow',
      name: '무지개',
      hex: 'rainbow',
      price: 1200,
      desc: '무지개 그라데이션',
      icon: 'fa-solid fa-rainbow'
    },
    {
      id: 'color_default',
      name: '기본',
      hex: '',
      price: 0,
      desc: '기본 색상',
      icon: 'fa-solid fa-rotate-left',
      isDefault: true
    }
  ];

  // 🎴 프로필 카드 테마 (상점 아이템 - 로비, 대기방, 인게임 전역 적용)
  let myProfileCard = localStorage.getItem('arcade_profile_card') || 'default';
  let myPurchasedProfileCards = ['default'];
  try {
    const rawCardPurchased = localStorage.getItem('arcade_purchased_profile_cards');
    myPurchasedProfileCards = rawCardPurchased ? JSON.parse(rawCardPurchased) : ['default'];
    if (!Array.isArray(myPurchasedProfileCards)) myPurchasedProfileCards = ['default'];
    if (!myPurchasedProfileCards.includes('default')) myPurchasedProfileCards.push('default');
  } catch (_) {
    myPurchasedProfileCards = ['default'];
  }

  const SHOP_PROFILE_CARDS = [
    {
      id: 'default',
      name: '기본',
      themeClass: 'default',
      tone: 'auto',
      price: 0,
      icon: 'fa-solid fa-id-badge',
      isDefault: true
    },
    {
      id: 'sunset',
      name: '선셋',
      themeClass: 'pcard-theme-sunset',
      tone: 'dark',
      price: 500,
      icon: 'fa-solid fa-sun'
    },
    {
      id: 'ocean',
      name: '오션',
      themeClass: 'pcard-theme-ocean',
      tone: 'dark',
      price: 500,
      icon: 'fa-solid fa-water'
    },
    {
      id: 'emerald',
      name: '민트',
      themeClass: 'pcard-theme-emerald',
      tone: 'dark',
      price: 500,
      icon: 'fa-solid fa-leaf'
    },
    {
      id: 'midnight',
      name: '퍼플',
      themeClass: 'pcard-theme-midnight',
      tone: 'dark',
      price: 500,
      icon: 'fa-solid fa-moon'
    },
    {
      id: 'sakura',
      name: '핑크',
      themeClass: 'pcard-theme-sakura',
      tone: 'dark',
      price: 500,
      icon: 'fa-solid fa-fan'
    },
    {
      id: 'carbon',
      name: '카본',
      themeClass: 'pcard-theme-carbon',
      tone: 'dark',
      price: 700,
      icon: 'fa-solid fa-chess-board'
    },
    {
      id: 'retro-pixel',
      name: '픽셀 도트',
      themeClass: 'pcard-theme-retro-pixel',
      tone: 'dark',
      price: 700,
      icon: 'fa-solid fa-gamepad'
    },
    {
      id: 'galaxy',
      name: '은하수',
      themeClass: 'pcard-theme-galaxy',
      tone: 'dark',
      price: 700,
      icon: 'fa-solid fa-meteor'
    },
    {
      id: 'hologram',
      name: '프리즘',
      themeClass: 'pcard-theme-hologram',
      tone: 'dark',
      price: 1000,
      icon: 'fa-solid fa-wand-magic-sparkles'
    },
    {
      id: 'royal-gold',
      name: '골드',
      themeClass: 'pcard-theme-royal-gold',
      tone: 'light',
      price: 1000,
      icon: 'fa-solid fa-crown'
    },
    {
      id: 'matrix',
      name: '매트릭스',
      themeClass: 'pcard-theme-matrix',
      tone: 'dark',
      price: 1000,
      icon: 'fa-solid fa-terminal'
    },
    {
      id: 'aurora',
      name: '오로라',
      themeClass: 'pcard-theme-aurora',
      tone: 'dark',
      price: 1200,
      icon: 'fa-solid fa-wind'
    },
    {
      id: 'space',
      name: '스페이스',
      themeClass: 'pcard-theme-space',
      tone: 'dark',
      price: 1200,
      icon: 'fa-solid fa-globe'
    },
    {
      id: 'arcade-neon',
      name: '아케이드',
      themeClass: 'pcard-theme-arcade-neon',
      tone: 'dark',
      price: 1500,
      icon: 'fa-solid fa-gamepad'
    },
    {
      id: 'rainbow',
      name: '무지개',
      themeClass: 'pcard-theme-rainbow',
      tone: 'light',
      price: 1500,
      icon: 'fa-solid fa-rainbow'
    },
    {
      id: 'cloud-sky',
      name: '구름 하늘',
      themeClass: 'pcard-theme-cloud-sky',
      tone: 'light',
      price: 700,
      icon: 'fa-solid fa-cloud'
    },
    {
      id: 'black-stripe',
      name: '검정 줄무늬',
      themeClass: 'pcard-theme-black-stripe',
      tone: 'dark',
      price: 700,
      icon: 'fa-solid fa-grip-lines'
    },
    {
      id: 'check-gingham',
      name: '피크닉 체크',
      themeClass: 'pcard-theme-check-gingham',
      tone: 'light',
      price: 800,
      icon: 'fa-solid fa-table-cells'
    },
    {
      id: 'polka-mint',
      name: '민트 도트',
      themeClass: 'pcard-theme-polka-mint',
      tone: 'light',
      price: 600,
      icon: 'fa-solid fa-circle-dot'
    },
    {
      id: 'butter-cream',
      name: '버터 체크',
      themeClass: 'pcard-theme-butter-cream',
      tone: 'light',
      price: 700,
      icon: 'fa-solid fa-lemon'
    },
    {
      id: 'peach-cloud',
      name: '노을 구름',
      themeClass: 'pcard-theme-peach-cloud',
      tone: 'light',
      price: 900,
      icon: 'fa-solid fa-cloud-sun'
    },
    {
      id: 'night-stars',
      name: '별밤 구름',
      themeClass: 'pcard-theme-night-stars',
      tone: 'dark',
      price: 1000,
      icon: 'fa-solid fa-cloud-moon'
    },
    {
      id: 'wave-marine',
      name: '마린 웨이브',
      themeClass: 'pcard-theme-wave-marine',
      tone: 'dark',
      price: 800,
      icon: 'fa-solid fa-water'
    },
    {
      id: 'confetti-party',
      name: '파티 컨페티',
      themeClass: 'pcard-theme-confetti-party',
      tone: 'light',
      price: 1200,
      icon: 'fa-solid fa-gifts'
    },
    {
      id: 'cherry-berry',
      name: '체리 도트',
      themeClass: 'pcard-theme-cherry-berry',
      tone: 'light',
      price: 1000,
      icon: 'fa-solid fa-heart'
    }
  ];

  // 💬 말풍선 스킨 (상점 아이템)
  let myChatBubble = localStorage.getItem('arcade_user_chat_bubble') || 'default';
  let myPurchasedChatBubbles = ['default'];
  try {
    const rawBubbles = localStorage.getItem('arcade_purchased_chat_bubbles');
    myPurchasedChatBubbles = rawBubbles ? JSON.parse(rawBubbles) : ['default'];
    if (!Array.isArray(myPurchasedChatBubbles)) myPurchasedChatBubbles = ['default'];
    if (!myPurchasedChatBubbles.includes('default')) myPurchasedChatBubbles.push('default');
  } catch (_) {
    myPurchasedChatBubbles = ['default'];
  }

  const SHOP_CHAT_BUBBLES = [
    {
      id: 'default',
      name: '기본',
      bubbleClass: 'bubble-default',
      price: 0,
      icon: 'fa-solid fa-comment',
      desc: '기본 말풍선',
      isDefault: true
    },
    {
      id: 'bubble_retro_dot',
      name: '도트',
      bubbleClass: 'bubble-retro-dot',
      price: 600,
      icon: 'fa-solid fa-gamepad',
      desc: '도트 테두리 말풍선'
    },
    {
      id: 'bubble_cyber_neon',
      name: '다크',
      bubbleClass: 'bubble-cyber-neon',
      price: 800,
      icon: 'fa-solid fa-moon',
      desc: '다크 테마 말풍선'
    },
    {
      id: 'bubble_mint_soda',
      name: '민트',
      bubbleClass: 'bubble-mint-soda',
      price: 500,
      icon: 'fa-solid fa-glass-water',
      desc: '민트색 말풍선'
    },
    {
      id: 'bubble_cozy_peach',
      name: '피치',
      bubbleClass: 'bubble-cozy-peach',
      price: 500,
      icon: 'fa-solid fa-heart',
      desc: '피치색 말풍선'
    },
    {
      id: 'bubble_pop_comic',
      name: '코믹',
      bubbleClass: 'bubble-pop-comic',
      price: 700,
      icon: 'fa-solid fa-comment-dots',
      desc: '만화 스타일 말풍선'
    },
    {
      id: 'bubble_royal_velvet',
      name: '와인',
      bubbleClass: 'bubble-royal-velvet',
      price: 1000,
      icon: 'fa-solid fa-crown',
      desc: '와인색 말풍선'
    },
    {
      id: 'bubble_rainbow',
      name: '무지개',
      bubbleClass: 'bubble-rainbow',
      price: 1200,
      icon: 'fa-solid fa-rainbow',
      desc: '무지개 말풍선'
    }
  ];

  // 🖼️ 아바타 테두리 (상점 아이템)
  let myAvatarFrame = localStorage.getItem('arcade_user_avatar_frame') || 'default';
  let myPurchasedAvatarFrames = ['default'];
  try {
    const rawFrames = localStorage.getItem('arcade_purchased_avatar_frames');
    myPurchasedAvatarFrames = rawFrames ? JSON.parse(rawFrames) : ['default'];
    if (!Array.isArray(myPurchasedAvatarFrames)) myPurchasedAvatarFrames = ['default'];
    if (!myPurchasedAvatarFrames.includes('default')) myPurchasedAvatarFrames.push('default');
  } catch (_) {
    myPurchasedAvatarFrames = ['default'];
  }

  const SHOP_AVATAR_FRAMES = [
    {
      id: 'default',
      name: '기본',
      frameClass: 'frame-default',
      price: 0,
      icon: 'fa-regular fa-circle',
      desc: '기본 테두리',
      isDefault: true
    },
    // 🔲 네모난 레트로 픽셀 테두리 라인업
    {
      id: 'frame_retro_pixel',
      name: '픽셀 보라',
      frameClass: 'frame-retro-pixel',
      price: 600,
      icon: 'fa-solid fa-square',
      desc: '보라색 네모 픽셀'
    },
    {
      id: 'frame_pixel_black',
      name: '픽셀 블랙',
      frameClass: 'frame-pixel-black',
      price: 500,
      icon: 'fa-solid fa-square',
      desc: '검은색 네모 픽셀'
    },
    {
      id: 'frame_pixel_gold',
      name: '픽셀 골드',
      frameClass: 'frame-pixel-gold',
      price: 800,
      icon: 'fa-solid fa-square',
      desc: '황금색 네모 픽셀'
    },
    {
      id: 'frame_pixel_mint',
      name: '픽셀 민트',
      frameClass: 'frame-pixel-mint',
      price: 600,
      icon: 'fa-solid fa-square',
      desc: '민트색 네모 픽셀'
    },
    {
      id: 'frame_pixel_red',
      name: '픽셀 레드',
      frameClass: 'frame-pixel-red',
      price: 600,
      icon: 'fa-solid fa-square',
      desc: '빨간색 네모 픽셀'
    },
    {
      id: 'frame_pixel_blue',
      name: '픽셀 블루',
      frameClass: 'frame-pixel-blue',
      price: 600,
      icon: 'fa-solid fa-square',
      desc: '파란색 네모 픽셀'
    },
    {
      id: 'frame_pixel_gameboy',
      name: '게임보이',
      frameClass: 'frame-pixel-gameboy',
      price: 700,
      icon: 'fa-solid fa-gamepad',
      desc: '게임보이 네모 픽셀'
    },
    {
      id: 'frame_pixel_rainbow',
      name: '픽셀 무지개',
      frameClass: 'frame-pixel-rainbow',
      price: 1000,
      icon: 'fa-solid fa-rainbow',
      desc: '무지개 네모 픽셀'
    },
    // 🌟 프리미엄 원형 테두리 (이름 심플화)
    {
      id: 'frame_gold_wreath',
      name: '월계관',
      frameClass: 'frame-gold-wreath',
      price: 800,
      icon: 'fa-solid fa-award',
      desc: '황금 월계관'
    },
    {
      id: 'frame_cyber_pulse',
      name: '블루',
      frameClass: 'frame-cyber-pulse',
      price: 700,
      icon: 'fa-solid fa-vector-square',
      desc: '블루 사각 테두리'
    },
    {
      id: 'frame_ice_crystal',
      name: '크리스탈',
      frameClass: 'frame-ice-crystal',
      price: 900,
      icon: 'fa-solid fa-snowflake',
      desc: '얼음 크리스탈'
    },
    {
      id: 'frame_fire_flame',
      name: '불꽃',
      frameClass: 'frame-fire-flame',
      price: 1000,
      icon: 'fa-solid fa-fire',
      desc: '불꽃 테두리'
    },
    {
      id: 'frame_royal_crown',
      name: '왕관',
      frameClass: 'frame-royal-crown',
      price: 1500,
      icon: 'fa-solid fa-crown',
      desc: '황금 왕관'
    }
  ];

  // 🎆 승리 세레머니 연출 (상점 아이템)
  let myVictoryEffect = localStorage.getItem('arcade_user_victory_effect') || 'default';
  let myPurchasedVictoryEffects = ['default'];
  try {
    const rawEffects = localStorage.getItem('arcade_purchased_victory_effects');
    myPurchasedVictoryEffects = rawEffects ? JSON.parse(rawEffects) : ['default'];
    if (!Array.isArray(myPurchasedVictoryEffects)) myPurchasedVictoryEffects = ['default'];
    if (!myPurchasedVictoryEffects.includes('default')) myPurchasedVictoryEffects.push('default');
  } catch (_) {
    myPurchasedVictoryEffects = ['default'];
  }

  const SHOP_VICTORY_EFFECTS = [
    {
      id: 'default',
      name: '기본',
      effectKey: 'default',
      price: 0,
      icon: 'fa-solid fa-wand-magic-sparkles',
      desc: '기본 폭죽',
      isDefault: true
    },
    {
      id: 'fx_coin_shower',
      name: '코인',
      effectKey: 'coin_shower',
      price: 1000,
      icon: 'fa-solid fa-coins',
      desc: '코인 폭죽'
    },
    {
      id: 'fx_pixel_fireworks',
      name: '도트 폭죽',
      effectKey: 'pixel_fireworks',
      price: 800,
      icon: 'fa-solid fa-bomb',
      desc: '도트 사각 폭죽'
    },
    {
      id: 'fx_neon_sparks',
      name: '스파크',
      effectKey: 'neon_sparks',
      price: 1000,
      icon: 'fa-solid fa-bolt',
      desc: '빛나는 스파크'
    },
    {
      id: 'fx_heart_star',
      name: '하트',
      effectKey: 'heart_star',
      price: 700,
      icon: 'fa-solid fa-heart',
      desc: '하트와 별'
    },
    {
      id: 'fx_grand_festival',
      name: '불꽃축제',
      effectKey: 'grand_festival',
      price: 1800,
      icon: 'fa-solid fa-champagne-glasses',
      desc: '대형 불꽃'
    },
    {
      id: 'fx_rainbow_blast',
      name: '무지개',
      effectKey: 'rainbow_blast',
      price: 1500,
      icon: 'fa-solid fa-rainbow',
      desc: '무지개 폭죽'
    }
  ];

  // 🔐 보안 정제 헬퍼 (XSS / CSS 인젝션 / 코스메틱 스푸핑 / 브루트포스 방어)
  const _VALID_HEX_COLOR_RE = /^#[0-9a-fA-F]{3,8}$/;
  const _VALID_AVATAR_ICON_RE = /^(?:ga-avatar ga-av-[a-z0-9-]{1,24}|fa-(?:solid|regular) fa-[a-z0-9-]{1,24})$/;
  const _VALID_NICKNAME_COLOR_ID_SET = new Set(
    SHOP_NICKNAME_COLORS.map(c => c && c.id).filter(Boolean)
  );
  const _VALID_PROFILE_CARD_ID_SET = new Set(
    SHOP_PROFILE_CARDS.map(c => c && c.id).filter(Boolean)
  );
  const _VALID_CHAT_BUBBLE_ID_SET = new Set(
    SHOP_CHAT_BUBBLES.map(b => b && b.id).filter(Boolean)
  );
  const _VALID_CHAT_BUBBLE_CLASS_SET = new Set(
    SHOP_CHAT_BUBBLES.map(b => b && b.bubbleClass).filter(cls => cls && cls !== 'bubble-default')
  );
  const _VALID_AVATAR_FRAME_ID_SET = new Set(
    SHOP_AVATAR_FRAMES.map(f => f && f.id).filter(Boolean)
  );
  const _VALID_VICTORY_EFFECT_ID_SET = new Set(
    SHOP_VICTORY_EFFECTS.map(v => v && v.id).filter(Boolean)
  );
  const _VALID_TWEMOJI_SRC_RE = /(?:^|\/)(assets\/emoji\/(1f602|1f621|1f62e|1f389)\.svg)(?:[?#].*)?$/i;
  const _VALID_LEGACY_TWEMOJI_RE = /^https:\/\/cdn\.jsdelivr\.net\/gh\/twitter\/twemoji@14\.0\.2\/assets\/svg\/(1f602|1f621|1f62e|1f389)\.svg$/i;

  function _sanitizePurchasedList(list, validIdSet, includeDefault = false) {
    const out = [];
    const seen = new Set();
    if (Array.isArray(list)) {
      for (let i = 0; i < list.length; i++) {
        const id = String(list[i] || '').trim();
        if (id && validIdSet.has(id) && !seen.has(id)) {
          seen.add(id);
          out.push(id);
        }
      }
    }
    if (includeDefault && validIdSet.has('default') && !seen.has('default')) {
      out.unshift('default');
    }
    return out;
  }

  // 초기 localStorage 구매 목록 5종도 실제 상점 ID 집합으로 정제
  myPurchasedNameColors = _sanitizePurchasedList(myPurchasedNameColors, _VALID_NICKNAME_COLOR_ID_SET, false);
  myPurchasedProfileCards = _sanitizePurchasedList(myPurchasedProfileCards, _VALID_PROFILE_CARD_ID_SET, true);
  myPurchasedChatBubbles = _sanitizePurchasedList(myPurchasedChatBubbles, _VALID_CHAT_BUBBLE_ID_SET, true);
  myPurchasedAvatarFrames = _sanitizePurchasedList(myPurchasedAvatarFrames, _VALID_AVATAR_FRAME_ID_SET, true);
  myPurchasedVictoryEffects = _sanitizePurchasedList(myPurchasedVictoryEffects, _VALID_VICTORY_EFFECT_ID_SET, true);

  function _sanitizeHexColor(val, fallback = '#38a169') {
    const s = String(val || '').trim();
    return _VALID_HEX_COLOR_RE.test(s) ? s : fallback;
  }

  function _sanitizeNameColor(val) {
    if (!val) return '';
    const s = String(val).trim();
    if (s === 'rainbow') return 'rainbow';
    return _VALID_HEX_COLOR_RE.test(s) ? s : '';
  }

  function _sanitizeAvatarIcon(val, fallback = 'ga-avatar ga-av-dog') {
    const normalized = _normalizeAvatarIcon(val);
    if (!normalized) return fallback;
    return _VALID_AVATAR_ICON_RE.test(normalized) ? normalized : fallback;
  }

  function _sanitizeProfileCard(val) {
    const s = String(val || 'default').trim();
    return _VALID_PROFILE_CARD_ID_SET.has(s) ? s : 'default';
  }

  function _getProfileCardThemeClass(cardId) {
    const safeId = _sanitizeProfileCard(cardId);
    if (!safeId || safeId === 'default') return '';
    const item = SHOP_PROFILE_CARDS.find(c => c.id === safeId);
    if (item && item.themeClass && item.themeClass !== 'default') {
      return item.themeClass;
    }
    return `pcard-theme-${safeId}`;
  }

  function _sanitizeChatBubble(val) {
    const s = String(val || 'default').trim();
    return _VALID_CHAT_BUBBLE_ID_SET.has(s) ? s : 'default';
  }

  function _sanitizeChatBubbleClass(cls) {
    const s = String(cls || '').trim();
    return _VALID_CHAT_BUBBLE_CLASS_SET.has(s) ? s : '';
  }

  function _sanitizeAvatarFrame(val) {
    const s = String(val || 'default').trim();
    return _VALID_AVATAR_FRAME_ID_SET.has(s) ? s : 'default';
  }

  function _sanitizeVictoryEffect(val) {
    const s = String(val || 'default').trim();
    return _VALID_VICTORY_EFFECT_ID_SET.has(s) ? s : 'default';
  }

  function _sanitizeEmojiSrc(src) {
    const s = String(src || '').trim();
    const localMatch = s.match(_VALID_TWEMOJI_SRC_RE);
    if (localMatch && localMatch[1]) return localMatch[1];
    if (_VALID_LEGACY_TWEMOJI_RE.test(s)) return s;
    return '';
  }

  function _sanitizeLevel(val) {
    const n = Number(val);
    if (!Number.isFinite(n) || n < 1) return 1;
    return Math.min(MAX_LEVEL, Math.floor(n));
  }

  function _sanitizeExp(val) {
    const n = Number(val);
    if (!Number.isFinite(n) || n < 0) return 0;
    return Math.min(100000000, Math.floor(n));
  }

  function _sanitizeNickname(val, fallback = '익명') {
    const clean = String(val || '').replace(/[\r\n\t\x00-\x1f\x7f]/g, '').trim().slice(0, 12);
    return clean || fallback;
  }

  function _sanitizeStatsObject(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const clampCount = (v) => {
      const n = Number(v);
      return Number.isFinite(n) && n >= 0 ? Math.min(1000000, Math.floor(n)) : 0;
    };
    const cleanGroup = (g) => ({
      plays: clampCount(g && g.plays),
      wins: clampCount(g && g.wins),
      losses: clampCount(g && g.losses),
      draws: clampCount(g && g.draws)
    });
    const safeGames = {};
    if (raw.games && typeof raw.games === 'object') {
      Object.keys(raw.games).forEach(k => {
        if (/^[a-z0-9_]{1,24}$/.test(k) && raw.games[k] && typeof raw.games[k] === 'object') {
          safeGames[k] = cleanGroup(raw.games[k]);
        }
      });
    }
    return {
      total: cleanGroup(raw.total),
      games: safeGames
    };
  }

  function _normalizeIncomingPlayer(raw, fallbackId) {
    if (!raw || typeof raw !== 'object') return null;
    return {
      id: raw.id ? String(raw.id).slice(0, 64) : (fallbackId ? String(fallbackId).slice(0, 64) : ''),
      clientId: raw.clientId ? String(raw.clientId).slice(0, 64) : '',
      name: _sanitizeNickname(raw.name, '익명'),
      nameColor: _sanitizeNameColor(raw.nameColor) || null,
      profileCard: _sanitizeProfileCard(raw.profileCard),
      avatarIcon: _sanitizeAvatarIcon(raw.avatarIcon, _getRandomAvatarIcon()),
      avatarColor: _sanitizeHexColor(raw.avatarColor, _getRandomAvatarColor()),
      avatarFrame: _sanitizeAvatarFrame(raw.avatarFrame),
      chatBubble: _sanitizeChatBubble(raw.chatBubble),
      victoryEffect: _sanitizeVictoryEffect(raw.victoryEffect),
      level: _sanitizeLevel(raw.level),
      exp: _sanitizeExp(raw.exp),
      isHost: !!raw.isHost,
      isBot: !!raw.isBot,
      isReady: !!raw.isReady,
      isSpectator: !!raw.isSpectator,
      inGame: !!raw.inGame,
      stats: _sanitizeStatsObject(raw.stats)
    };
  }

  if (typeof window !== 'undefined') {
    window.ArcadeSanitize = {
      escapeHtml: (s) => _escapeHtml(s),
      color: _sanitizeHexColor,
      nameColor: _sanitizeNameColor,
      avatarIcon: _sanitizeAvatarIcon,
      profileCard: _sanitizeProfileCard,
      avatarFrame: _sanitizeAvatarFrame,
      emojiSrc: _sanitizeEmojiSrc,
      nickname: _sanitizeNickname,
      level: _sanitizeLevel
    };
  }

  // 클라이언트 탭 고유 식별자 (강퇴 재입장 차단 및 끊김 재연결 복구용)
  let myClientId = '';
  try {
    myClientId = sessionStorage.getItem('gachi_client_id') || '';
    if (!myClientId) {
      myClientId = 'cid_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 10);
      sessionStorage.setItem('gachi_client_id', myClientId);
    }
  } catch (err) {
    console.warn('[App] clientId 생성 폴백:', err);
    myClientId = 'cid_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 10);
  }

  // 호스트 보안 상태 (비밀번호 브루트포스 방어: 시도자 단위 잠금, 강퇴 재입장 차단, 재연결 유예 및 채팅 쿨타임)
  const _pwFailByPeer = new Map();
  const _pwFailByClient = new Map(); // lockKey -> { count, lockUntil } (방 전체 잠금 금지, 공격자 단위 제한)
  const _peerChatLastTs = new Map();
  const _kickedPeerIds = new Set();
  const _kickedClientIds = new Set();
  const _intentionalLeavePeers = new Set();
  const _pendingReconnects = new Map(); // oldPeerId -> { player, clientId, timer, tickInterval, remainingSec }
  const RECONNECT_GRACE_MS = 10000;

  let _isCurrentGameInitialized = false;
  const _readyGamePeers = new Set();
  let _guestReadyRetryTimers = [];
  let _isGuestReconnecting = false;
  let _isIntentionalGuestLeave = false;
  let _isBackConfirmOpen = false;
  const _remoteReconnectTimers = new Map();

  function _clearGuestReadyTimers() {
    _guestReadyRetryTimers.forEach(t => clearTimeout(t));
    _guestReadyRetryTimers = [];
  }

  const _reconnectBannerEntries = new Map();

  function _syncReconnectBannerDOM() {
    const bannerEl = $('game-reconnect-banner');
    if (bannerEl) {
      if (_reconnectBannerEntries.size === 0) {
        bannerEl.classList.add('hidden');
        bannerEl.innerHTML = '';
      } else {
        const items = [];
        _reconnectBannerEntries.forEach((entry) => {
          const secText = (typeof entry.remainingSec === 'number' && entry.remainingSec > 0) ? ` (${entry.remainingSec}초)` : '';
          const msg = entry.isSelf
            ? `연결이 끊어졌어요 · 다시 연결하는 중${secText}`
            : `${_escapeHtml(entry.displayName)}님 연결 끊김 · 상대를 기다리는 중${secText}`;
          items.push(`<div class="grb-row"><i class="fa-solid fa-wifi"></i> <span>${msg}</span></div>`);
        });
        bannerEl.innerHTML = items.join('');
        bannerEl.classList.remove('hidden');
      }
    }
  }

  function _clearReconnectBanner(playerId) {
    const container = $('gsp-alert-container');
    if (playerId) {
      const key = String(playerId);
      _reconnectBannerEntries.delete(key);
      if (container) {
        const el = container.querySelector(`[data-reconnect-id="${CSS.escape ? CSS.escape(key) : key}"]`);
        if (el) el.remove();
      }
    } else {
      _reconnectBannerEntries.clear();
      if (container) {
        container.querySelectorAll('.gsp-reconnect-banner').forEach(el => el.remove());
      }
    }
    _syncReconnectBannerDOM();
    const rt = playerId ? _remoteReconnectTimers.get(String(playerId)) : null;
    if (rt) {
      clearInterval(rt);
      _remoteReconnectTimers.delete(String(playerId));
    }
    if (!playerId) {
      _remoteReconnectTimers.forEach(iv => clearInterval(iv));
      _remoteReconnectTimers.clear();
    }
  }

  function _renderReconnectBanner(playerId, name, remainingSec) {
    const safeId = String(playerId || 'self');
    const displayName = _sanitizeNickname(name, '상대');
    const isSelf = (safeId === 'self');
    _reconnectBannerEntries.set(safeId, { displayName, remainingSec, isSelf });
    _syncReconnectBannerDOM();

    const container = $('gsp-alert-container');
    if (!container) return;
    let el = container.querySelector(`[data-reconnect-id="${CSS.escape ? CSS.escape(safeId) : safeId}"]`);
    if (!el) {
      el = document.createElement('div');
      el.className = 'gsp-alert-banner gsp-reconnect-banner';
      el.setAttribute('data-reconnect-id', safeId);
      container.appendChild(el);
    }
    const secText = (typeof remainingSec === 'number' && remainingSec > 0) ? ` (${remainingSec}초)` : '';
    el.innerHTML = `<i class="fa-solid fa-wifi"></i> <span>${isSelf ? `연결 끊김 · 다시 연결하는 중${secText}` : `${_escapeHtml(displayName)}님 연결 끊김 · 상대를 기다리는 중${secText}`}</span>`;
  }

  function _clearPendingReconnect(peerId) {
    const key = String(peerId || '');
    const rec = _pendingReconnects.get(key);
    if (rec) {
      clearTimeout(rec.timer);
      clearInterval(rec.tickInterval);
      _pendingReconnects.delete(key);
    }
    _clearReconnectBanner(key);
  }

  function _clearAllPendingReconnects() {
    _pendingReconnects.forEach((rec) => {
      clearTimeout(rec.timer);
      clearInterval(rec.tickInterval);
    });
    _pendingReconnects.clear();
    _clearReconnectBanner();
  }

  function _resetRoomSecurityState() {
    _pwFailByPeer.clear();
    _pwFailByClient.clear();
    _peerChatLastTs.clear();
    _kickedPeerIds.clear();
    _kickedClientIds.clear();
    _intentionalLeavePeers.clear();
    _clearAllPendingReconnects();
    _clearGuestReadyTimers();
    _readyGamePeers.clear();
    _isCurrentGameInitialized = false;
    _isGuestReconnecting = false;
    _isIntentionalGuestLeave = false;
  }

  // 🪙 코인 상태 변수 (로그인 계정 전용, 기본 승리 보상: 50코인)
  let myCoins = parseInt(localStorage.getItem('arcade_user_coins') || '0', 10);
  const WIN_REWARD_COINS = 50;

  // 🌟 1~300 레벨 및 경험치 시스템 (로컬 & 클라우드 연동)
  const MAX_LEVEL = 300;
  let myLevel = parseInt(localStorage.getItem('arcade_user_level') || '1', 10);
  let myExp = parseInt(localStorage.getItem('arcade_user_exp') || '0', 10);
  if (isNaN(myLevel) || myLevel < 1) myLevel = 1;
  if (myLevel > MAX_LEVEL) myLevel = MAX_LEVEL;
  if (isNaN(myExp) || myExp < 0) myExp = 0;

  let pendingAction = null;
  let pendingJoinCode = '';

  let currentRoomCode = '';
  let selectedGameKey = 'gomoku';
  window.__GA_setPendingGame = (g) => {
    if (g && GAMES && GAMES[g]) {
      selectedGameKey = g;
    }
  };
  window.__GA_setSetupCapacity = (n) => {
    const num = Math.max(2, Math.min(8, parseInt(n, 10) || 4));
    createRoomCapacity = num;
    const capVal = $('capacity-val');
    if (capVal) capVal.textContent = `${num}인`;
  };
  let currentGameModule = null;

  // 방 설정 옵션 상태
  let createRoomCapacity = 4;
  let currentRoomMaxPlayers = 4;
  let currentRoomPassword = '';
  let pendingJoinRoomCode = '';

  // 🎮 게임별 세부 설정 (목표 라운드 1~8회, 오목/체스 진영 셔플/흑/백)
  let selectedGameRounds = 3;
  let selectedGameSideMode = 'shuffle'; // 'shuffle' | 'host_black' | 'host_white'

  // 룸 참가자 목록
  let roomPlayers = [];
  let isHostPlayer = false;
  let isMyReady = false;
  let isMySpectating = false;
  let isDevMode = false;
  let _devRoundsManual = false;
  let isRoomGameActive = false;
  let _isMigratingHost = false; // 방장 위임/인계 마이그레이션 진행 플래그

  // 현재 게임 중인 참가자 목록 (셔플된 순서)
  let activeGamePlayers = [];

  // 방장 관리 액션 대상 플레이어
  let selectedTargetPlayer = null;
  let lastKnownTurnPlayerIdOrIdx = null; // 🌟 현재 턴 인덱스/ID 영구 기억 변수
  // 활성화된 프로필 이모지 상태 저장 객체
 const activeProfileEmojis = {}; // { playerId: { emojiSrc, timeoutId } }

  /* ── DOM 헬퍼 ── */
  const $ = (id) => document.getElementById(id);

  const screens = {
    home:     $('screen-home'),
    room:     $('screen-room'),
    game:     $('screen-game'),
  };

  function _pushHistory(state, hash) {
    if (window.history && typeof window.history.pushState === 'function') {
      try {
        const url = hash ? hash : ((window.location && window.location.pathname) ? window.location.pathname : '');
        window.history.pushState(state, '', url);
      } catch (e) {}
    }
  }

  function _replaceHistory(state) {
    if (window.history && typeof window.history.replaceState === 'function') {
      try {
        const url = (window.location && window.location.pathname) ? window.location.pathname : '';
        window.history.replaceState(state, '', url);
      } catch (e) {}
    }
  }

  function _backHistoryIfModal(modalName) {
    if (window.history && window.history.state && window.history.state.modal === modalName) {
      if (typeof window.history.back === 'function') {
        try {
          window.history.back();
          return true;
        } catch (e) {}
      }
    }
    return false;
  }

  /* ── 방 화면 하단 팁 순환 ── */
  const ROOM_TIPS = [
    '로그인하면 전적과 코인이 저장돼요.',
    '이긴 코인으로 상점에서 꾸미기 아이템을 살 수 있어요.',
    '상단 방 코드를 누르면 초대 링크가 복사돼요.',
    '오목과 체스는 방장이 흑·백·셔플을 정할 수 있어요.',
    '끝말잇기와 캐치마인드는 라운드 수를 바꿀 수 있어요.',
    '참가자 프로필을 누르면 전적을 볼 수 있어요.',
    '관전으로 들어가도 채팅과 이모지를 쓸 수 있어요.',
    '설정에서 다크 모드와 포인트 색상을 바꿀 수 있어요.',
    '져도 판수와 경험치는 조금씩 쌓여요.'
  ];

  let _roomTipTimer = null;
  let _lastTipIndex = -1;

  function _getNextRandomTip() {
    if (ROOM_TIPS.length <= 1) return ROOM_TIPS[0] || '';
    let nextIdx;
    do {
      nextIdx = Math.floor(Math.random() * ROOM_TIPS.length);
    } while (nextIdx === _lastTipIndex);
    _lastTipIndex = nextIdx;
    return ROOM_TIPS[nextIdx];
  }

  function _updateRoomTip(animate = true) {
    const tipEl = $('room-tip-text');
    if (!tipEl) return;
    const newTip = _getNextRandomTip();
    if (!animate) {
      tipEl.textContent = newTip;
      tipEl.classList.remove('fade-out');
      return;
    }
    tipEl.classList.add('fade-out');
    setTimeout(() => {
      tipEl.textContent = newTip;
      tipEl.classList.remove('fade-out');
    }, 350);
  }

  function _startRoomTipRotation() {
    _stopRoomTipRotation();
    _updateRoomTip(false);
    _roomTipTimer = setInterval(() => {
      _updateRoomTip(true);
    }, 10000);
  }

  function _stopRoomTipRotation() {
    if (_roomTipTimer) {
      clearInterval(_roomTipTimer);
      _roomTipTimer = null;
    }
  }

  function showScreen(name, pushState = true) {
    const t = screens[name];
    if (!t) return;
    if (t.classList.contains('active')) {
      if (name === 'home') _updateHomeUserBar();
      if (name === 'room') {
        _startRoomTipRotation();
        if (typeof _scrollRoomChatToBottom === 'function') _scrollRoomChatToBottom();
      }
      if (typeof _syncOnlinePresence === 'function') _syncOnlinePresence();
      return;
    }

    if (pushState) {
      if (name === 'home') {
        _pushHistory({ screen: 'home' });
      } else {
        _pushHistory({ screen: name }, '#' + name);
      }
    }

    Object.values(screens).forEach(s => s && s.classList.remove('active'));
    t.classList.add('active');
    try { window.scrollTo(0, 0); } catch (err) { console.warn('[App] scrollTo warn:', err); }

    if (name === 'home') {
      _updateHomeUserBar();
      _stopRoomTipRotation();
    } else if (name === 'room') {
      _startRoomTipRotation();
      if (typeof _scrollRoomChatToBottom === 'function') _scrollRoomChatToBottom();
    } else {
      _stopRoomTipRotation();
    }

    if (typeof _syncOnlinePresence === 'function') _syncOnlinePresence();
    if (_bridge) _bridge.emit('screen:changed', { screen: name });
  }

  /* ── 로딩 오버레이 & 토스트 & 접속 진단/재시도 제어 ── */
  let _isJoinCancelled = false;
  let _isJoiningRoom = false;
  let _pendingJoinAttemptId = '';
  let _pendingJoinAck = null;
  let _lastJoinRequest = null;

  function _clearPendingJoinAck() {
    if (_pendingJoinAck) {
      if (_pendingJoinAck.timer) clearTimeout(_pendingJoinAck.timer);
      _pendingJoinAck = null;
    }
  }

  function _resolvePendingJoinAck(outcome, type) {
    if (!_pendingJoinAck) return;
    const ack = _pendingJoinAck;
    _clearPendingJoinAck();
    try { ack.resolve({ outcome, type }); } catch (_) {}
  }

  function _rejectPendingJoinAck(stage, message) {
    if (!_pendingJoinAck) return;
    const ack = _pendingJoinAck;
    _clearPendingJoinAck();
    const err = new Error(message || '초기 방 상태 응답을 받지 못했습니다.');
    err.stage = stage || 'room_ack';
    err.attemptId = ack.attemptId;
    try { ack.reject(err); } catch (_) {}
  }

  function _resetLoadingModalVisual() {
    const modal = $('loading-modal');
    const ring = $('loading-ring');
    const errIcon = $('loading-error-icon');
    const stepBadge = $('loading-step-badge');
    const errDetail = $('loading-error-detail');
    const retryBtn = $('btn-retry-loading');
    const cancelLbl = $('loading-cancel-label');
    if (modal) modal.classList.remove('is-error');
    if (ring) ring.classList.remove('hidden');
    if (errIcon) errIcon.classList.add('hidden');
    if (stepBadge) stepBadge.classList.add('hidden');
    if (errDetail) { errDetail.classList.add('hidden'); errDetail.textContent = ''; }
    if (retryBtn) retryBtn.classList.add('hidden');
    if (cancelLbl) cancelLbl.textContent = (typeof I18N !== 'undefined') ? I18N.t('연결 취소') : '연결 취소';
  }

  function showLoading(text = '처리 중...', stepLabel = '') {
    _resetLoadingModalVisual();
    const translated = (typeof I18N !== 'undefined') ? I18N.t(text) : text;
    $('loading-text').textContent = translated;
    const stepBadge = $('loading-step-badge');
    if (stepBadge) {
      if (stepLabel) {
        stepBadge.textContent = (typeof I18N !== 'undefined') ? I18N.t(stepLabel) : stepLabel;
        stepBadge.classList.remove('hidden');
      } else {
        stepBadge.classList.add('hidden');
      }
    }
    $('overlay-loading').classList.remove('hidden');
  }

  function showLoadingError(stageLabel, message, detailText = '', canRetry = true) {
    const modal = $('loading-modal');
    const ring = $('loading-ring');
    const errIcon = $('loading-error-icon');
    const stepBadge = $('loading-step-badge');
    const errDetail = $('loading-error-detail');
    const retryBtn = $('btn-retry-loading');
    const cancelLbl = $('loading-cancel-label');

    if (modal) modal.classList.add('is-error');
    if (ring) ring.classList.add('hidden');
    if (errIcon) errIcon.classList.remove('hidden');
    if (stepBadge) {
      const prefix = (typeof I18N !== 'undefined') ? I18N.t('실패 단계') : '실패 단계';
      const st = (typeof I18N !== 'undefined') ? I18N.t(stageLabel) : stageLabel;
      stepBadge.textContent = `${prefix}: ${st}`;
      stepBadge.classList.remove('hidden');
    }
    $('loading-text').textContent = (typeof I18N !== 'undefined') ? I18N.t(message) : message;
    if (errDetail) {
      if (detailText) {
        errDetail.textContent = detailText;
        errDetail.classList.remove('hidden');
      } else {
        errDetail.classList.add('hidden');
        errDetail.textContent = '';
      }
    }
    if (retryBtn) {
      retryBtn.classList.toggle('hidden', !(canRetry && _lastJoinRequest && _lastJoinRequest.code));
    }
    if (cancelLbl) {
      cancelLbl.textContent = (typeof I18N !== 'undefined') ? I18N.t('닫기') : '닫기';
    }
    $('overlay-loading').classList.remove('hidden');
  }

  function hideLoading() {
    _resetLoadingModalVisual();
    $('overlay-loading').classList.add('hidden');
  }

  // 방 접속 중 취소 / 닫기 버튼
  if ($('btn-cancel-loading')) {
    $('btn-cancel-loading').addEventListener('click', () => {
      _cancelPendingConnection();
    });
  }

  // 방 접속 실패 시 재시도 버튼 (기존 연결 완전 정리 후 재시도)
  if ($('btn-retry-loading')) {
    $('btn-retry-loading').addEventListener('click', () => {
      _retryPendingConnection();
    });
  }

  function _cancelPendingConnection() {
    const wasErrorMode = $('loading-modal') && $('loading-modal').classList.contains('is-error');
    _isJoinCancelled = true;
    _isJoiningRoom = false;
    _clearPendingJoinAck();
    try {
      if (typeof P2P.cancelJoin === 'function') P2P.cancelJoin();
      P2P.destroy();
    } catch (_) {}
    hideLoading();
    if ($('btn-join-room')) $('btn-join-room').disabled = false;
    currentRoomCode = '';
    if (!wasErrorMode) {
      showToast('방 접속이 취소되었습니다.', 'info');
    }
    if (!screens.home.classList.contains('active')) {
      showScreen('home');
    }
  }

  function _retryPendingConnection() {
    const req = _lastJoinRequest;
    if (!req || !req.code) {
      _cancelPendingConnection();
      return;
    }
    _isJoinCancelled = false;
    _isJoiningRoom = false;
    _clearPendingJoinAck();
    try {
      if (typeof P2P.cancelJoin === 'function') P2P.cancelJoin();
      P2P.destroy();
    } catch (_) {}
    currentRoomCode = '';
    _startJoinRoom(req.code, req.password || '');
  }

  /**
   * 현재 선택된 게임 요약 정보를 #room-selected-game-banner에 렌더링한다.
   */
  function _renderSelectedGameBanner() {
    const selGameObj = GAMES[selectedGameKey];
    const bannerEl = $('room-selected-game-banner');
    if (!bannerEl) return;

    bannerEl.classList.remove('hidden', 'is-notice', 'notice-info', 'notice-success', 'notice-warn', 'notice-error');
    bannerEl.style.display = '';
    bannerEl.style.visibility = 'visible';
    bannerEl.style.opacity = '1';

    if (selGameObj) {
      try {
        const iconEl = $('rsgb-icon');
        const titleEl = $('rsgb-title');
        const tagEl = $('rsgb-tag');
        const descEl = $('rsgb-desc');

        const is2P = (selGameObj.maxPlayers === 2);
        const tooltipMeta = (typeof GAME_TOOLTIP_DATA !== 'undefined' && GAME_TOOLTIP_DATA[selectedGameKey]) ? GAME_TOOLTIP_DATA[selectedGameKey] : null;
        if (iconEl) iconEl.className = (tooltipMeta && tooltipMeta.icon) || selGameObj.icon || 'fa-solid fa-gamepad';
        if (titleEl) titleEl.textContent = selGameObj.title;
        if (tagEl) {
          tagEl.textContent = is2P ? '2인' : (selGameObj.maxPlayers ? `2~${selGameObj.maxPlayers}인` : '다인원');
          tagEl.className = `sgc-tag ${is2P ? 'tag-2p' : 'tag-multi'}`;
          tagEl.classList.remove('hidden');
        }
        if (descEl) descEl.textContent = (tooltipMeta && tooltipMeta.desc) || selGameObj.desc || '';
      } catch (e) {
        console.warn('Banner update error:', e);
      }
    }
  }

  let _toastTimer = null;
  function showToast(msg, type = '', opts = null) {
    const el = $('toast');
    const translated = (typeof I18N !== 'undefined') ? I18N.t(msg) : msg;
    const durationMs = (opts && typeof opts.durationMs === 'number') ? opts.durationMs : 3000;

    if (!el) return;
    el.textContent = translated;
    el.className = 'toast' + (type ? ' ' + type : '');
    clearTimeout(_toastTimer);
    _toastTimer = setTimeout(() => el.classList.add('hidden'), durationMs);
    if (_bridge) _bridge.emit('ui:toast', { message: translated, tone: type || 'info', durationMs });
  }

  /* ── 인게임 좌측 미니 알림 ── */
  function _showInGameAlert(msg) {
    const container = $('gsp-alert-container');
    if (!container) return;
    const alertEl = document.createElement('div');
    alertEl.className = 'gsp-alert-item';
    alertEl.innerHTML = `<i class="fa-solid fa-arrow-right-from-bracket"></i> <span>${_escapeHtml(msg)}</span>`;
    container.appendChild(alertEl);

    setTimeout(() => {
      alertEl.style.transition = 'opacity 0.3s ease, transform 0.3s ease';
      alertEl.style.opacity = '0';
      alertEl.style.transform = 'translateY(-6px)';
      setTimeout(() => {
        if (alertEl.parentNode) alertEl.parentNode.removeChild(alertEl);
      }, 300);
    }, 3800);
  }

  /* ── 화면 테마 (라이트 / 다크 / 시스템) 시스템 ── */
  function _normalizeThemePref(raw) {
    if (typeof window !== 'undefined' && window.ViewportMode && typeof window.ViewportMode.normalizeThemePref === 'function') {
      return window.ViewportMode.normalizeThemePref(raw);
    }
    const key = String(raw || '').trim().toLowerCase();
    return (key === 'light' || key === 'dark' || key === 'system') ? key : 'system';
  }

  function _resolveEffectiveTheme(pref) {
    const prefersDark = (typeof window !== 'undefined' && typeof window.matchMedia === 'function')
      ? window.matchMedia('(prefers-color-scheme: dark)').matches
      : false;
    if (typeof window !== 'undefined' && window.ViewportMode && typeof window.ViewportMode.resolveTheme === 'function') {
      return window.ViewportMode.resolveTheme(pref, prefersDark);
    }
    const safe = _normalizeThemePref(pref);
    return safe === 'system' ? (prefersDark ? 'dark' : 'light') : safe;
  }

  let currentTheme = _normalizeThemePref(localStorage.getItem('kr_arcade_theme') || 'light');

  /* ── 포인트 색상 (5종 정제 액센트 — tokens.css 단일 소스 연동) ── */
  const ACCENT_PRESETS = {
    emerald: { name: '에메랄드' },
    blue:    { name: '코발트 블루' },
    indigo:  { name: '딥 인디고' },
    coral:   { name: '코랄' },
    amber:   { name: '앰버' }
  };

  function _normalizeAccentKey(raw) {
    if (typeof window !== 'undefined' && window.ViewportMode && typeof window.ViewportMode.normalizeAccent === 'function') {
      return window.ViewportMode.normalizeAccent(raw);
    }
    const legacy = { classic: 'emerald', apple: 'emerald', purple: 'indigo', rose: 'coral' };
    const k = String(raw || '').trim().toLowerCase();
    return ACCENT_PRESETS[legacy[k] || k] ? (legacy[k] || k) : 'emerald';
  }

  let currentAccentColor = _normalizeAccentKey(localStorage.getItem('kr_arcade_accent') || 'emerald');

  function _applyAccentColor(accentKey) {
    const safeKey = _normalizeAccentKey(accentKey);
    currentAccentColor = safeKey;
    localStorage.setItem('kr_arcade_accent', safeKey);
    document.documentElement.setAttribute('data-accent', safeKey);
    document.documentElement.setAttribute('data-accent-v5', safeKey);

    // Clear legacy inline variable overrides so css/tokens.css stays single source of truth
    ['--green', '--green-hover', '--green-deep', '--green-tint', '--green-tint-hi', '--green-border', '--shadow-green'].forEach(prop => {
      document.documentElement.style.removeProperty(prop);
    });

    const preset = ACCENT_PRESETS[safeKey] || ACCENT_PRESETS.emerald;
    const nameEl = $('accent-color-name');
    if (nameEl) {
      nameEl.textContent = preset.name;
      nameEl.style.color = '';
    }

    const paletteEl = $('accent-color-palette');
    if (paletteEl) {
      paletteEl.querySelectorAll('.accent-chip').forEach(btn => {
        const isActive = btn.getAttribute('data-accent') === safeKey;
        btn.classList.toggle('active', isActive);
        btn.setAttribute('aria-pressed', isActive ? 'true' : 'false');
      });
    }
  }

  function _applyTheme(theme) {
    currentTheme = _normalizeThemePref(theme);
    localStorage.setItem('kr_arcade_theme', currentTheme);
    const effective = _resolveEffectiveTheme(currentTheme);

    document.documentElement.setAttribute('data-theme-pref', currentTheme);
    if (effective === 'dark') {
      document.documentElement.setAttribute('data-theme', 'dark');
    } else {
      document.documentElement.removeAttribute('data-theme');
    }
    document.body.removeAttribute('data-theme');

    _applyAccentColor(currentAccentColor);

    const targetColor = effective === 'dark' ? '#111317' : '#f4f5f7';
    document.querySelectorAll('meta[name="theme-color"]').forEach(el => {
      el.setAttribute('content', targetColor);
    });
    const msNavColor = document.querySelector('meta[name="msapplication-navbutton-color"]');
    if (msNavColor) msNavColor.setAttribute('content', targetColor);

    const themeButtons = [
      { el: $('btn-theme-light'), key: 'light' },
      { el: $('btn-theme-dark'), key: 'dark' },
      { el: $('btn-theme-system'), key: 'system' }
    ];
    themeButtons.forEach(({ el, key }) => {
      if (!el) return;
      const isActive = currentTheme === key;
      el.classList.toggle('active', isActive);
      el.setAttribute('aria-pressed', isActive ? 'true' : 'false');
    });
  }

  function _initAccentColors() {
    _applyAccentColor(currentAccentColor);
    const paletteEl = $('accent-color-palette');
    if (paletteEl) {
      paletteEl.addEventListener('click', (e) => {
        const chip = e.target.closest('.accent-chip');
        if (!chip) return;
        const accent = _normalizeAccentKey(chip.getAttribute('data-accent'));
        if (accent && ACCENT_PRESETS[accent]) {
          _applyAccentColor(accent);
          if (typeof Sound !== 'undefined' && Sound.playPop) Sound.playPop();
        }
      });
    }
  }

  function _initTheme() {
    _applyTheme(currentTheme);
    _initAccentColors();
    [
      { el: $('btn-theme-light'), key: 'light' },
      { el: $('btn-theme-dark'), key: 'dark' },
      { el: $('btn-theme-system'), key: 'system' }
    ].forEach(({ el, key }) => {
      if (!el) return;
      el.addEventListener('click', () => {
        _applyTheme(key);
        if (typeof Sound !== 'undefined' && Sound.playPop) Sound.playPop();
      });
    });

    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      const darkMql = window.matchMedia('(prefers-color-scheme: dark)');
      const onOsThemeChange = () => {
        if (currentTheme === 'system') _applyTheme('system');
      };
      if (typeof darkMql.addEventListener === 'function') {
        darkMql.addEventListener('change', onOsThemeChange);
      }
    }
  }

  /* ── ⚙️ 환경 설정 대개편 시스템 (v1.0.0 — 5개 탭 & 버그 제보 DB) ── */
  function _applyGlobalSettings() {
    const fontScale = localStorage.getItem('arcade_font_scale') || 'normal';
    document.documentElement.classList.toggle('large-text-scale', fontScale === 'large');

    const animEnabled = localStorage.getItem('arcade_anim_enabled') !== 'false';
    document.documentElement.classList.toggle('reduce-motion', !animEnabled);
  }

  function _syncSettingsUI() {
    const isBgmMuted = Sound.isBgmMuted();
    const isSfxMuted = Sound.isSfxMuted();
    const bgmVol = Math.round(Sound.getBgmVolume() * 100);
    const sfxVol = Math.round(Sound.getSfxVolume() * 100);

    _applyTheme(currentTheme);

    if ($('slider-bgm-vol')) $('slider-bgm-vol').value = bgmVol;
    if ($('slider-sfx-vol')) $('slider-sfx-vol').value = sfxVol;
    if ($('text-bgm-vol')) $('text-bgm-vol').textContent = `${bgmVol}%`;
    if ($('text-sfx-vol')) $('text-sfx-vol').textContent = `${sfxVol}%`;

    // [화면 탭] 옵션 복원
    if ($('chk-anim-enabled')) {
      $('chk-anim-enabled').checked = (localStorage.getItem('arcade_anim_enabled') !== 'false');
    }
    if ($('chk-shake-enabled')) {
      $('chk-shake-enabled').checked = (localStorage.getItem('arcade_shake_enabled') !== 'false');
    }
    if ($('select-font-scale')) {
      $('select-font-scale').value = localStorage.getItem('arcade_font_scale') || 'normal';
    }

    // [게임 편의 탭] 옵션 복원
    if ($('chk-auto-ready')) {
      $('chk-auto-ready').checked = (localStorage.getItem('arcade_auto_ready') === 'true');
    }
    if ($('chk-dnd-mode')) {
      $('chk-dnd-mode').checked = (localStorage.getItem('arcade_dnd_mode') === 'true');
    }
    if ($('chk-show-emojis')) {
      $('chk-show-emojis').checked = (localStorage.getItem('arcade_show_emojis') !== 'false');
    }
    if ($('chk-chat-notify')) {
      $('chk-chat-notify').checked = (localStorage.getItem('arcade_chat_notify') !== 'false');
    }
    if ($('chk-p2p-relay-only')) {
      const relayEnabled = (typeof P2P !== 'undefined' && typeof P2P.isRelayOnly === 'function')
        ? P2P.isRelayOnly()
        : (localStorage.getItem('arcade_p2p_relay_only') === '1');
      $('chk-p2p-relay-only').checked = !!relayEnabled;
    }

    _updateSettingsMuteButtons(isBgmMuted, isSfxMuted);
  }

  function _openSettingsModal() {
    _pushHistory({ modal: 'settings' }, '#settings');
    _syncSettingsUI();
    if (typeof I18N !== 'undefined') I18N.applyToDocument();

    if ($('overlay-settings')) $('overlay-settings').classList.remove('hidden');
  }

  function _closeSettingsModal() {
    // 설정값 로컬 저장
    if ($('chk-auto-ready')) {
      localStorage.setItem('arcade_auto_ready', $('chk-auto-ready').checked ? 'true' : 'false');
    }
    if ($('chk-anim-enabled')) {
      localStorage.setItem('arcade_anim_enabled', $('chk-anim-enabled').checked ? 'true' : 'false');
    }
    if ($('chk-shake-enabled')) {
      localStorage.setItem('arcade_shake_enabled', $('chk-shake-enabled').checked ? 'true' : 'false');
    }
    if ($('select-font-scale')) {
      localStorage.setItem('arcade_font_scale', $('select-font-scale').value);
    }
    if ($('chk-dnd-mode')) {
      localStorage.setItem('arcade_dnd_mode', $('chk-dnd-mode').checked ? 'true' : 'false');
    }
    if ($('chk-show-emojis')) {
      localStorage.setItem('arcade_show_emojis', $('chk-show-emojis').checked ? 'true' : 'false');
    }
    if ($('chk-chat-notify')) {
      localStorage.setItem('arcade_chat_notify', $('chk-chat-notify').checked ? 'true' : 'false');
    }
    if ($('chk-p2p-relay-only')) {
      const relayOnly = !!$('chk-p2p-relay-only').checked;
      if (typeof P2P !== 'undefined' && typeof P2P.setRelayOnly === 'function') {
        P2P.setRelayOnly(relayOnly);
      } else {
        if (relayOnly) localStorage.setItem('arcade_p2p_relay_only', '1');
        else localStorage.removeItem('arcade_p2p_relay_only');
      }
    }

    _applyGlobalSettings();

    // 모달 즉시 닫기
    if ($('overlay-settings')) $('overlay-settings').classList.add('hidden');
    _backHistoryIfModal('settings');
  }

  function _updateSettingsMuteButtons(isBgmMuted, isSfxMuted) {
    const bgmBtn = $('btn-toggle-bgm-mute');
    const sfxBtn = $('btn-toggle-sfx-mute');
    if (bgmBtn) {
      bgmBtn.innerHTML = isBgmMuted
        ? '<i class="fa-solid fa-volume-xmark" style="color:var(--coral);"></i>'
        : '<i class="fa-solid fa-volume-high" style="color:var(--sky);"></i>';
    }
    if (sfxBtn) {
      sfxBtn.innerHTML = isSfxMuted
        ? '<i class="fa-solid fa-volume-xmark" style="color:var(--coral);"></i>'
        : '<i class="fa-solid fa-volume-high" style="color:var(--green);"></i>';
    }

    const masterMuteStatus = $('text-master-mute-status');
    const masterMuteBtn = $('btn-master-mute-toggle');
    const allMuted = (isBgmMuted && isSfxMuted);
    if (masterMuteStatus) {
      masterMuteStatus.textContent = allMuted ? '소리 꺼짐' : '소리 켜짐';
    }
    if (masterMuteBtn) {
      masterMuteBtn.innerHTML = allMuted
        ? '<i class="fa-solid fa-volume-xmark" style="color:var(--coral); margin-right:4px;"></i> <span>소리 켜기</span>'
        : '<i class="fa-solid fa-volume-high" style="color:var(--green); margin-right:4px;"></i> <span>전체 끄기</span>';
    }
  }

  // ── 환경 설정 탭 전환 핸들러 ──
  function _initSettingsTabs() {
    const tabBtns = document.querySelectorAll('.settings-tab-btn');
    tabBtns.forEach(btn => {
      btn.addEventListener('click', () => {
        const targetTab = btn.getAttribute('data-tab');
        if (!targetTab) return;

        tabBtns.forEach(b => b.classList.remove('active'));
        btn.classList.add('active');

        document.querySelectorAll('.settings-tab-pane').forEach(pane => {
          pane.classList.remove('active');
        });

        const targetPane = $(`pane-settings-${targetTab}`);
        if (targetPane) targetPane.classList.add('active');

        if (typeof Sound !== 'undefined' && Sound.playClick) Sound.playClick();
      });
    });
  }

  // ── 🌐 언어 탭 초기화 ──
  function _initLanguageTab() {
    if (typeof I18N === 'undefined') return;

    const langSelect = $('select-app-lang');
    if (langSelect && !langSelect.dataset.ready) {
      langSelect.dataset.ready = '1';
      const langs = I18N.getLanguages();
      const cur = I18N.getCurrentLang();
      langSelect.innerHTML = langs.map(l => `<option value="${l.code}"${l.code === cur ? ' selected' : ''}>${l.label}</option>`).join('');
      langSelect.addEventListener('change', () => {
        I18N.setLanguage(langSelect.value);
        if (typeof Sound !== 'undefined' && Sound.playPop) Sound.playPop();
      });
    }
  }

  // ── 버그 문의 폼 실시간 접수 핸들러 (실패 시 안내 + 다시 보내기 제공) ──
  function _initBugReportForm() {
    const bugContent = $('bug-content');
    const charCount = $('bug-char-count');
    const bugGame = $('bug-game');
    const errorBox = $('bug-submit-error-box');
    const errorText = $('bug-submit-error-text');
    const retryBtn = $('btn-retry-bug');
    const submitBtn = $('btn-submit-bug');
    const form = $('form-bug-report');

    if (bugGame && bugGame.options.length <= 1 && typeof GAMES === 'object') {
      Object.keys(GAMES).forEach((key) => {
        const g = GAMES[key];
        if (!g || !g.title) return;
        const opt = document.createElement('option');
        opt.value = key;
        opt.textContent = g.title;
        bugGame.appendChild(opt);
      });
    }

    const hideError = () => {
      if (errorBox) errorBox.classList.add('hidden');
      if (errorText) errorText.textContent = '';
    };
    const showError = (msg) => {
      if (errorText) errorText.textContent = msg || '문의를 전송하지 못했어요. 네트워크를 확인한 뒤 다시 보내 주세요.';
      if (errorBox) errorBox.classList.remove('hidden');
    };

    if (bugContent && charCount) {
      bugContent.addEventListener('input', () => {
        const len = bugContent.value.length;
        charCount.textContent = `${len} / 500자`;
      });
    }

    let isSubmitting = false;

    async function doSubmit() {
      if (isSubmitting) return;
      const titleEl = $('bug-title');
      const contentEl = $('bug-content');
      const typeEl = $('bug-type');
      const gameEl = $('bug-game');

      if (!titleEl || !contentEl) return;
      const title = titleEl.value.trim();
      const content = contentEl.value.trim();

      if (title.length < 2) {
        showToast('문의 제목을 2자 이상 입력해 주세요.', 'warn');
        titleEl.focus();
        return;
      }
      if (content.length < 5) {
        showToast('상세 내용을 5자 이상 작성해 주세요.', 'warn');
        contentEl.focus();
        return;
      }

      isSubmitting = true;
      hideError();
      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> <span>전송 중...</span>';
      }
      if (retryBtn) retryBtn.disabled = true;

      try {
        const safeDeviceCategory = /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent || '') ? 'mobile' : 'desktop';
        const reportData = {
          userNickname: _sanitizeNickname(myNickname, '익명'),
          type: typeEl ? typeEl.value : 'bug',
          game: gameEl ? gameEl.value : 'all',
          title: title,
          content: content,
          deviceInfo: safeDeviceCategory
        };

        let res = null;
        if (typeof FirebaseLobby !== 'undefined' && typeof FirebaseLobby.submitBugReport === 'function') {
          res = await FirebaseLobby.submitBugReport(reportData);
        } else {
          res = { success: false, error: '서버에 연결되지 않았어요. 잠시 후 다시 보내 주세요.' };
        }

        if (res && res.success) {
          hideError();
          showToast('문의가 정상적으로 접수되었어요. 소중한 의견 감사해요!', 'success');
          if (typeof Sound !== 'undefined' && typeof Sound.playEvent === 'function') Sound.playEvent('ui.confirm');
          titleEl.value = '';
          contentEl.value = '';
          if (charCount) charCount.textContent = '0 / 500자';
        } else {
          const failMsg = (res && (res.error || res.message))
            || '문의를 전송하지 못했어요. 네트워크를 확인한 뒤 다시 보내 주세요.';
          showError(failMsg);
          showToast('문의를 전송하지 못했어요. 다시 보내기를 눌러 주세요.', 'error');
        }
      } catch (err) {
        console.error('[Inquiry] 접수 처리 중 오류:', err);
        showError('문의를 전송하지 못했어요. 네트워크를 확인한 뒤 다시 보내 주세요.');
        showToast('문의를 전송하지 못했어요. 다시 보내기를 눌러 주세요.', 'error');
      } finally {
        isSubmitting = false;
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.innerHTML = '<i class="fa-solid fa-paper-plane"></i> <span>문의 보내기</span>';
        }
        if (retryBtn) retryBtn.disabled = false;
      }
    }

    if (submitBtn) submitBtn.addEventListener('click', doSubmit);
    if (retryBtn) retryBtn.addEventListener('click', doSubmit);
    if (form) form.addEventListener('submit', (e) => { e.preventDefault(); doSubmit(); });
  }

  // ── 환경 설정 초기화 핸들러 ──
  function _initSettingsReset() {
    const resetBtn = $('btn-reset-settings');
    if (resetBtn) {
      resetBtn.addEventListener('click', async () => {
        const ok = await showConfirmDialog({
          title: '설정 초기화',
          message: '설정을 기본값으로 되돌릴까요?',
          confirmText: '초기화',
          cancelText: '취소',
          icon: 'fa-solid fa-rotate-left',
          isDanger: true
        });
        if (!ok) return;

        localStorage.removeItem('arcade_auto_ready');
        localStorage.removeItem('arcade_anim_enabled');
        localStorage.removeItem('arcade_shake_enabled');
        localStorage.removeItem('arcade_font_scale');
        localStorage.removeItem('arcade_dnd_mode');
        localStorage.removeItem('arcade_show_emojis');
        localStorage.removeItem('arcade_chat_notify');
        if (typeof P2P !== 'undefined' && typeof P2P.setRelayOnly === 'function') {
          P2P.setRelayOnly(false);
        } else {
          localStorage.removeItem('arcade_p2p_relay_only');
        }

        _applyAccentColor('emerald');
        _applyTheme('light');

        Sound.setBgmVolume(0.35);
        Sound.setSfxVolume(0.70);
        if (Sound.isBgmMuted()) Sound.toggleBgmMute();
        if (Sound.isSfxMuted()) Sound.toggleSfxMute();

        _applyGlobalSettings();
        _syncSettingsUI();
        showToast('설정을 기본값으로 되돌렸어요.', 'success');
      });
    }

    // 마스터 음소거 토글
    const masterBtn = $('btn-master-mute-toggle');
    if (masterBtn) {
      masterBtn.addEventListener('click', () => {
        const bothMuted = Sound.isBgmMuted() && Sound.isSfxMuted();
        if (bothMuted) {
          if (Sound.isBgmMuted()) Sound.toggleBgmMute();
          if (Sound.isSfxMuted()) Sound.toggleSfxMute();
          showToast('모든 사운드가 켜졌습니다.', 'info');
        } else {
          if (!Sound.isBgmMuted()) Sound.toggleBgmMute();
          if (!Sound.isSfxMuted()) Sound.toggleSfxMute();
          showToast('모든 사운드가 음소거되었습니다.', 'info');
        }
        _updateSettingsMuteButtons(Sound.isBgmMuted(), Sound.isSfxMuted());
      });
    }

    // 사운드 테스트 청취
    const testSoundBtn = $('btn-test-sound');
    if (testSoundBtn) {
      testSoundBtn.addEventListener('click', () => {
        if (Sound.isSfxMuted()) {
          showToast('효과음이 꺼져 있어요.', 'warn');
        } else {
          if (typeof Sound.playTestSample === 'function') Sound.playTestSample();
          else Sound.playClick();
        }
      });
    }

    // 폰트 스케일 즉시 반영
    const fontScaleSelect = $('select-font-scale');
    if (fontScaleSelect) {
      fontScaleSelect.addEventListener('change', () => {
        localStorage.setItem('arcade_font_scale', fontScaleSelect.value);
        _applyGlobalSettings();
      });
    }

    // 애니메이션 토글 즉시 반영
    const animToggle = $('chk-anim-enabled');
    if (animToggle) {
      animToggle.addEventListener('change', () => {
        localStorage.setItem('arcade_anim_enabled', animToggle.checked ? 'true' : 'false');
        _applyGlobalSettings();
      });
    }
  }

  // 🌐 다국어(i18n) 시스템 초기화 — DOM 준비 후 즉시 번역 적용
  if (typeof I18N !== 'undefined') {
    I18N.init();
    _initLanguageTab();
  }

  // 설정 열기 버튼들
  if ($('btn-open-settings')) $('btn-open-settings').addEventListener('click', _openSettingsModal);
  if ($('btn-room-settings')) $('btn-room-settings').addEventListener('click', _openSettingsModal);
  if ($('btn-game-settings')) $('btn-game-settings').addEventListener('click', _openSettingsModal);
  if ($('btn-close-settings')) $('btn-close-settings').addEventListener('click', _closeSettingsModal);
  if ($('btn-confirm-settings')) $('btn-confirm-settings').addEventListener('click', _closeSettingsModal);

  // 모달 바깥 배경 터치 닫기
  if ($('overlay-settings')) {
    $('overlay-settings').addEventListener('click', (e) => {
      if (e.target === $('overlay-settings')) _closeSettingsModal();
    });
  }

  // BGM 슬라이더 스와이프 조절
  if ($('slider-bgm-vol')) {
    $('slider-bgm-vol').addEventListener('input', (e) => {
      const val = parseInt(e.target.value, 10);
      if ($('text-bgm-vol')) $('text-bgm-vol').textContent = `${val}%`;
      Sound.setBgmVolume(val / 100);
      _updateSettingsMuteButtons(Sound.isBgmMuted(), Sound.isSfxMuted());
    });
  }

  // SFX 슬라이더 스와이프 조절
  if ($('slider-sfx-vol')) {
    let sfxDebounce = null;
    $('slider-sfx-vol').addEventListener('input', (e) => {
      const val = parseInt(e.target.value, 10);
      if ($('text-sfx-vol')) $('text-sfx-vol').textContent = `${val}%`;
      Sound.setSfxVolume(val / 100);
      _updateSettingsMuteButtons(Sound.isBgmMuted(), Sound.isSfxMuted());

      clearTimeout(sfxDebounce);
      sfxDebounce = setTimeout(() => Sound.playClick(), 80);
    });
  }

  // BGM 음소거 토글
  if ($('btn-toggle-bgm-mute')) {
    $('btn-toggle-bgm-mute').addEventListener('click', () => {
      const isMuted = Sound.toggleBgmMute();
      _updateSettingsMuteButtons(isMuted, Sound.isSfxMuted());
      showToast(isMuted ? '배경음악이 음소거되었습니다.' : '배경음악이 켜졌습니다.', 'info');
    });
  }

  // SFX 음소거 토글
  if ($('btn-toggle-sfx-mute')) {
    $('btn-toggle-sfx-mute').addEventListener('click', () => {
      const isMuted = Sound.toggleSfxMute();
      _updateSettingsMuteButtons(Sound.isBgmMuted(), isMuted);
      showToast(isMuted ? '효과음이 음소거되었습니다.' : '효과음이 켜졌습니다.', 'info');
      if (!isMuted) Sound.playClick();
    });
  }

  _initSettingsTabs();
  _initBugReportForm();
  _initSettingsReset();
  _applyGlobalSettings();

  // 전역 버튼 클릭 효과음 자동 연동 (V2: 전용음 우선, 탭/닫기/취소/이모지 제외, 0ms 즉시 반응)
  (() => {
    const _clickSel = 'button, .btn, .sidebar-game-item, .room-game-btn, .baskin-pick-btn';
    const _isEligibleClickBtn = (target) => {
      const btn = target && target.closest ? target.closest(_clickSel) : null;
      return Boolean(
        btn && !btn.disabled
        && !btn.id?.includes('toggle')
        && !btn.id?.includes('ready')
        && !btn.id?.includes('settings')
        && !btn.id?.includes('close')
        && !btn.id?.includes('cancel')
        && !btn.classList?.contains('settings-tab-btn')
        && !btn.classList?.contains('genre-tab')
        && !btn.classList?.contains('pc-nav-btn')
        && !btn.classList?.contains('mob-tab')
        && !btn.classList?.contains('btn-emoji')
      );
    };

    let _pendingClick = null;
    const _flushPendingClick = () => {
      const p = _pendingClick;
      _pendingClick = null;
      if (!p || p.handled) return;
      if (typeof Sound !== 'undefined' && (!Sound.hadDedicatedSince || !Sound.hadDedicatedSince(p.ts))) {
        Sound.playClick();
      }
    };

    const _mc = (typeof MessageChannel === 'function') ? new MessageChannel() : null;
    if (_mc) _mc.port1.onmessage = _flushPendingClick;

    document.addEventListener('click', (e) => {
      if (!_isEligibleClickBtn(e.target)) {
        _pendingClick = null;
        return;
      }
      const ts = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
      _pendingClick = { ts, handled: false };
      if (_mc) _mc.port2.postMessage(0);
      else setTimeout(_flushPendingClick, 0);
    }, true);

    document.addEventListener('click', () => {
      const p = _pendingClick;
      if (!p || p.handled) return;
      p.handled = true;
      _pendingClick = null;
      if (typeof Sound !== 'undefined' && (!Sound.hadDedicatedSince || !Sound.hadDedicatedSince(p.ts))) {
        Sound.playClick();
      }
    }, false);
  })();

  /* =====================================================================
     1. 홈 화면: 유저 프로필, 사이드바 & 미리보기 연동
     ===================================================================== */
  function _updateCoinsUI() {
    const isLoggedIn = typeof AppSupabase !== 'undefined' && !!AppSupabase.getCurrentUser();
    const profileAmountEl = $('profile-coin-amount');
    if (profileAmountEl) {
      profileAmountEl.textContent = isLoggedIn ? myCoins.toLocaleString() : '0';
    }
  }

  // 🌟 레벨별 필요 경험치 계산 공식 (1 ~ 300 레벨)
  function _getRequiredExpForNextLevel(lvl) {
    const l = Number(lvl) || 1;
    if (l >= MAX_LEVEL) return 0; // 최고 레벨 도달 시 0
    return Math.floor(60 + (l - 1) * 20 + Math.pow(l - 1, 1.45) * 6);
  }

  // 🌟 레벨 구간별 티어 CSS 클래스 (브론즈, 실버, 골드, 플래티넘, 다이아몬드, 마스터, 300 만렙 무지개)
  function _getLevelTierClass(lvl) {
    const l = Number(lvl) || 1;
    if (l >= 300) return 'tier-rainbow'; // 🌟 300 만렙: 무지개
    if (l <= 30) return 'tier-bronze';
    if (l <= 70) return 'tier-silver';
    if (l <= 120) return 'tier-gold';
    if (l <= 180) return 'tier-platinum';
    if (l <= 240) return 'tier-diamond';
    return 'tier-master'; // 241 ~ 299: 마스터
  }

  // 🌟 로비 및 프로필 팝업 레벨 UI 동기화
  function _updateLevelUI() {
    const tierClass = _getLevelTierClass(myLevel);
    const reqExp = _getRequiredExpForNextLevel(myLevel);
    const isMax = myLevel >= MAX_LEVEL;
    const pct = isMax ? 100 : (reqExp > 0 ? Math.min(100, Math.max(0, Math.floor((myExp / reqExp) * 100))) : 0);

    // 1. 로비 상단바 레벨 뱃지 & 미니 게이지
    const homeLevelEl = $('home-user-level');
    if (homeLevelEl) {
      homeLevelEl.textContent = `${myLevel}`;
      homeLevelEl.className = `user-level-badge ${tierClass}`;
    }
    const homeExpFill = $('home-user-exp-fill');
    if (homeExpFill) {
      homeExpFill.style.width = `${pct}%`;
    }
    const homeExpTrack = $('home-user-exp-track');
    if (homeExpTrack) {
      homeExpTrack.title = isMax
        ? `최고 레벨 (Lv.${MAX_LEVEL} MAX)`
        : `Lv.${myLevel} 경험치: ${myExp.toLocaleString()} / ${reqExp.toLocaleString()} EXP (${pct}%)`;
    }

    // 2. 프로필 편집 말풍선 팝업 레벨 뱃지
    const profileTag = $('profile-level-tag');
    if (profileTag) {
      profileTag.textContent = `${myLevel}`;
      profileTag.className = `profile-mini-level ${tierClass}`;
    }
    const profileExpText = $('profile-exp-text');
    if (profileExpText) {
      profileExpText.textContent = isMax
        ? `MAX (${MAX_LEVEL})`
        : `${myExp.toLocaleString()} / ${reqExp.toLocaleString()} EXP`;
    }
    const profileExpFill = $('profile-exp-fill');
    if (profileExpFill) {
      profileExpFill.style.width = `${pct}%`;
    }
  }

  // 🌟 경험치 획득 및 레벨업 처리 (로컬스토리지, Supabase 및 대기방 P2P 동기화)
  function _addExperience(expGain, options = {}) {
    const gain = Number(expGain) || 0;
    if (gain <= 0) {
      return {
        oldLevel: myLevel,
        newLevel: myLevel,
        gained: 0,
        leveledUp: false,
        currentExp: myExp,
        reqExp: _getRequiredExpForNextLevel(myLevel)
      };
    }

    const oldLevel = myLevel;
    if (myLevel < MAX_LEVEL) {
      myExp += gain;
      while (myLevel < MAX_LEVEL) {
        const req = _getRequiredExpForNextLevel(myLevel);
        if (myExp >= req) {
          myExp -= req;
          myLevel++;
        } else {
          break;
        }
      }
      if (myLevel >= MAX_LEVEL) {
        myExp = 0;
      }
    } else {
      myExp = 0;
    }

    const leveledUp = myLevel > oldLevel;

    localStorage.setItem('arcade_user_level', String(myLevel));
    localStorage.setItem('arcade_user_exp', String(myExp));
    _updateLevelUI();

    // Supabase 로그인 상태라면 클라우드 DB에 비동기 저장 (승리 보상 등 일괄 저장 시 중복 호출 생략)
    if (!options.skipCloudSave && typeof AppSupabase !== 'undefined') {
      const user = AppSupabase.getCurrentUser();
      if (user && typeof AppSupabase.saveLevelAndExp === 'function') {
        AppSupabase.saveLevelAndExp(user.id, myLevel, myExp).then((res) => {
          if (!res || !res.success) {
            console.warn('[EXP] 레벨/경험치 클라우드 저장 실패:', res && res.error);
          }
        });
      }
    }

    // P2P 룸 내 본인 객체 갱신 및 전파
    const myId = P2P.getMyId();
    const me = roomPlayers.find(p => p.id === myId || (p.isHost && isHostPlayer));
    if (me) {
      me.level = myLevel;
      me.exp = myExp;
      _updateRoomUI();
      if (isHostPlayer) {
        _broadcastRoomState();
      } else {
        P2P.send({
          type: 'guest_update_profile',
          name: myNickname,
          avatarIcon: myAvatarIcon,
          avatarColor: myAvatarColor,
          level: myLevel,
          exp: myExp,
          stats: _getMyStats()
        });
      }
    }

    return {
      oldLevel,
      newLevel: myLevel,
      gained: gain,
      leveledUp,
      currentExp: myExp,
      reqExp: _getRequiredExpForNextLevel(myLevel)
    };
  }

  // 🌟 게임별 진취도 및 승패에 따른 경험치 산출
  function _calcGameProgressionExp(gameKey, resultType, contextInfo = {}) {
    // 1. 기본 완주 경험치
    const baseExp = 30;

    // 2. 승패 보너스 (승리 50, 무승부 30, 패배 15)
    let outcomeExp = 15;
    if (resultType === 'win') {
      outcomeExp = 50;
    } else if (resultType === 'draw') {
      outcomeExp = 30;
    }

    // 3. 게임별 진취도 보너스 (5 ~ 35 EXP)
    let progressBonus = 15;
    if (gameKey === 'catchmind' || gameKey === 'twentyq') {
      progressBonus = 25;
    } else if (gameKey === 'wordchain') {
      progressBonus = 20;
    } else if (gameKey === 'gomoku' || gameKey === 'chess' || gameKey === 'onechess' || gameKey === 'janggi' || gameKey === 'codebreaker' || gameKey === 'tilerummy' || gameKey === 'colorone') {
      progressBonus = 22;
    } else if (gameKey === 'othello' || gameKey === 'connect4') {
      progressBonus = 18;
    } else if (gameKey === 'minesweeper' || gameKey === 'apple') {
      progressBonus = 20;
    }
    return baseExp + outcomeExp + progressBonus;
  }

  function _updateHomeUserBar() {
    const userBar = document.querySelector('.home-user-bar');
    if (userBar) _applyProfileCardTheme(userBar, myProfileCard);

    const avatarEl = $('home-user-avatar');
    if (avatarEl) {
      avatarEl.innerHTML = `<i class="${_normalizeAvatarIcon(myAvatarIcon) || 'ga-avatar ga-av-dog'}"></i>`;
      avatarEl.style.background = myAvatarColor || '#38a169';
      if (typeof _applyAvatarFrame === 'function') _applyAvatarFrame(avatarEl, myAvatarFrame);
    }
    const nameEl = $('home-user-name');
    if (nameEl) {
      nameEl.textContent = myNickname || '익명';
      if (myNicknameColor === 'rainbow') {
        nameEl.classList.add('nickname-rainbow');
        nameEl.style.color = '';
        nameEl.style.fontWeight = '900';
      } else {
        nameEl.classList.remove('nickname-rainbow');
        nameEl.style.color = myNicknameColor || '';
        nameEl.style.fontWeight = myNicknameColor ? '800' : '';
      }
    }
    _updateCoinsUI();
    _updateLevelUI();
    if (typeof _syncOnlinePresence === 'function') _syncOnlinePresence();

    if (_bridge) {
      const nextExp = (typeof _getRequiredExpForNextLevel === 'function') ? _getRequiredExpForNextLevel(myLevel) : 60;
      _bridge.emit('profile:updated', {
        nickname: myNickname || '익명',
        level: myLevel || 1,
        exp: myExp || 0,
        expNext: nextExp,
        coins: myCoins || 0,
        avatarIcon: _normalizeAvatarIcon(myAvatarIcon) || 'ga-avatar ga-av-dog',
        avatarColor: myAvatarColor || '#38a169',
        nameColor: myNicknameColor || '',
        profileCard: myProfileCard || 'default',
        profileCardClass: _getProfileCardThemeClass(myProfileCard),
        profileCardTone: _getProfileCardTone(myProfileCard),
        levelTierClass: _getLevelTierClass(myLevel || 1),
        avatarFrame: myAvatarFrame || 'default',
        avatarFrameClass: _getAvatarFrameClass(myAvatarFrame),
        victoryEffect: myVictoryEffect || 'default'
      });
    }
  }

  /* ═══════════════════════════════════════════════════════════════
     🛒 상점 컨트롤러 (닉네임 색상 염색약 / 프로필 카드 탭 & 구매/장착)
  ═══════════════════════════════════════════════════════════════ */
  let _isShopActive = false;
  let _currentShopTab = 'nickname'; // 'nickname' | 'profile_card'

  function _toggleLobbyShop(forceState) {
    _isShopActive = (typeof forceState === 'boolean') ? forceState : !_isShopActive;
    const roomCard = $('lobby-room-card');
    const shopCard = $('lobby-shop-card');
    const homeScreen = $('screen-home');

    if (_isShopActive) {
      const profileCard = $('lobby-profile-card');
      if (profileCard && window.innerWidth <= 960) {
        profileCard.classList.add('hidden');
        profileCard.classList.remove('active');
      }
      if (shopCard) shopCard.classList.remove('hidden');
      if (homeScreen) {
        homeScreen.classList.remove('mobile-show-create');
        homeScreen.classList.remove('mobile-profile-active');
        homeScreen.classList.add('mobile-shop-active');
      }
      _initShopTabs();
      _renderShopUI();
    } else {
      if (shopCard) shopCard.classList.add('hidden');
      if (homeScreen) homeScreen.classList.remove('mobile-shop-active');
    }
  }

  let _shopTabsInitialized = false;
  let _isShopActionProcessing = false;

  async function _persistShopProfilePatch(patch) {
    if (typeof AppSupabase === 'undefined') return { success: true, guest: true };
    const user = AppSupabase.getCurrentUser();
    if (!user || !user.id) return { success: true, guest: true };
    const res = await AppSupabase.saveProfile(user.id, patch);
    if (!res || !res.success) {
      console.warn('[Shop] 클라우드 저장 실패:', res && res.error);
      showToast('저장하지 못했어요. 다시 시도해 주세요.', 'error');
      return { success: false, error: (res && res.error) || '저장 실패' };
    }
    return { success: true };
  }

  async function _handleShopActionClick(btn) {
    if (!btn || btn.disabled || btn.classList.contains('is-equipped')) return;
    if (_isShopActionProcessing) return;

    const type = btn.dataset.shopType;
    const itemId = btn.dataset.itemId;
    if (!type || !itemId) return;

    _isShopActionProcessing = true;
    try {
      if (type === 'chat_bubble') {
        const item = SHOP_CHAT_BUBBLES.find(b => b.id === itemId);
        if (!item) return;
        if (item.isDefault || myPurchasedChatBubbles.includes(item.id)) {
          await _handleEquipChatBubble(item);
        } else {
          await _handleBuyChatBubble(item);
        }
      } else if (type === 'avatar_frame') {
        const item = SHOP_AVATAR_FRAMES.find(f => f.id === itemId);
        if (!item) return;
        if (item.isDefault || myPurchasedAvatarFrames.includes(item.id)) {
          await _handleEquipAvatarFrame(item);
        } else {
          await _handleBuyAvatarFrame(item);
        }
      } else if (type === 'victory_effect') {
        const item = SHOP_VICTORY_EFFECTS.find(f => f.id === itemId);
        if (!item) return;
        if (item.isDefault || myPurchasedVictoryEffects.includes(item.id)) {
          await _handleEquipVictoryEffect(item);
        } else {
          await _handleBuyVictoryEffect(item);
        }
      } else if (type === 'profile_card') {
        const item = SHOP_PROFILE_CARDS.find(c => c.id === itemId);
        if (!item) return;
        if (item.isDefault) {
          await _handleResetProfileCard();
        } else if (myPurchasedProfileCards.includes(item.id)) {
          await _handleEquipProfileCard(item);
        } else {
          await _handleBuyProfileCard(item);
        }
      } else if (type === 'nickname') {
        const item = SHOP_NICKNAME_COLORS.find(c => c.id === itemId);
        if (!item) return;
        if (item.isDefault) {
          await _handleResetNicknameColor();
        } else if (myPurchasedNameColors.includes(item.id)) {
          await _handleEquipNicknameColor(item);
        } else {
          await _handleBuyNicknameColor(item);
        }
      }
    } finally {
      _isShopActionProcessing = false;
    }
  }

  function _handleFxPreviewClick(pBtn) {
    if (!pBtn) return;
    const effectKey = pBtn.dataset.effect;
    if (typeof window._previewVictoryEffect === 'function') {
      window._previewVictoryEffect(effectKey);
      const card = pBtn.closest('.shop-item-card');
      const name = card ? card.querySelector('.shop-item-name').textContent.trim() : '';
      showToast(`[${name}] 연출 시연 중...`, 'info');
    }
  }

  function _initShopTabs() {
    if (_shopTabsInitialized) return;
    _shopTabsInitialized = true;

    const allTabDefs = [
      { id: 'tab-shop-nickname',       key: 'nickname' },
      { id: 'tab-shop-profile-card',   key: 'profile_card' },
      { id: 'tab-shop-chat-bubble',    key: 'chat_bubble' },
      { id: 'tab-shop-avatar-frame',   key: 'avatar_frame' },
      { id: 'tab-shop-victory-effect', key: 'victory_effect' }
    ];

    allTabDefs.forEach(({ id, key }) => {
      const el = $(id);
      if (el) {
        el.addEventListener('click', (e) => {
          e.preventDefault();
          if (_currentShopTab !== key) {
            _currentShopTab = key;
            _renderShopUI();
          }
        });
      }
    });

    // 🌟 상점 그리드 단일 이벤트 위임 (Event Delegation)
    // 개별 버튼 리스너 바인딩 대신 그리드 전체에서 즉각 캐치하여 클릭 씹힘 및 누락 원천 해결
    const gridEl = $('shop-items-grid');
    if (gridEl && !gridEl._shopBound) {
      gridEl._shopBound = true;
      gridEl.addEventListener('click', (e) => {
        const fxBtn = e.target.closest('.btn-fx-preview-test');
        if (fxBtn) {
          e.preventDefault();
          e.stopPropagation();
          _handleFxPreviewClick(fxBtn);
          return;
        }

        const actionBtn = e.target.closest('.btn-shop-action');
        if (actionBtn) {
          e.preventDefault();
          e.stopPropagation();
          _handleShopActionClick(actionBtn);
          return;
        }
      });
    }
  }

  function _renderShopUI() {
    _initShopTabs();

    const balanceEl = $('shop-coin-balance');
    if (balanceEl) balanceEl.textContent = (myCoins || 0).toLocaleString();

    if (_bridge) {
      _bridge.emit('shop:updated', {
        activeTab: _currentShopTab,
        coins: myCoins || 0,
        equipped: {
          nicknameColor: myNicknameColor || '',
          profileCard: myProfileCard || 'default',
          chatBubble: myChatBubble || 'default',
          avatarFrame: myAvatarFrame || 'default',
          victoryEffect: myVictoryEffect || 'default'
        },
        owned: {
          nickname: myPurchasedNameColors.slice(),
          profile_card: myPurchasedProfileCards.slice(),
          chat_bubble: myPurchasedChatBubbles.slice(),
          avatar_frame: myPurchasedAvatarFrames.slice(),
          victory_effect: myPurchasedVictoryEffects.slice()
        }
      });
    }

    const allTabDefs = [
      { id: 'tab-shop-nickname',       key: 'nickname' },
      { id: 'tab-shop-profile-card',   key: 'profile_card' },
      { id: 'tab-shop-chat-bubble',    key: 'chat_bubble' },
      { id: 'tab-shop-avatar-frame',   key: 'avatar_frame' },
      { id: 'tab-shop-victory-effect', key: 'victory_effect' }
    ];
    allTabDefs.forEach(({ id, key }) => {
      const el = $(id);
      if (el) el.classList.toggle('active', _currentShopTab === key);
    });

    const gridEl = $('shop-items-grid');
    if (!gridEl) return;

    // ── 💬 말풍선 스킨 탭 ──
    if (_currentShopTab === 'chat_bubble') {
      gridEl.innerHTML = SHOP_CHAT_BUBBLES.map(item => {
        const isEquipped = item.isDefault ? (!myChatBubble || myChatBubble === 'default') : (myChatBubble === item.id);
        const isPurchased = item.isDefault || myPurchasedChatBubbles.includes(item.id);
        let actionBtnHtml = '';
        if (isEquipped) {
          actionBtnHtml = `<button type="button" class="btn-shop-action is-equipped" disabled><i class="fa-solid fa-check"></i> 착용 중</button>`;
        } else if (isPurchased) {
          actionBtnHtml = `<button type="button" class="btn-shop-action ${item.isDefault ? 'btn-default-reset' : 'btn-equip'}" data-shop-type="chat_bubble" data-item-id="${item.id}">${item.isDefault ? '기본 복원' : '착용하기'}</button>`;
        } else {
          const canBuy = myCoins >= item.price;
          actionBtnHtml = `<button type="button" class="btn-shop-action btn-buy ${canBuy ? '' : 'insufficient'}" data-shop-type="chat_bubble" data-item-id="${item.id}">구매</button>`;
        }
        return `
          <div class="shop-item-card ${isEquipped ? 'is-equipped' : ''}" data-shop-type="chat_bubble" data-item-id="${item.id}">
            <div class="shop-item-top">
              <span class="shop-item-name"><i class="${item.icon}"></i> ${_escapeHtml(item.name)}</span>
            </div>
            <div class="shop-bubble-preview">
              <div class="chat-bubble ${item.bubbleClass || ''}">안녕하세요!</div>
            </div>
            <div class="shop-item-bottom">
              <span class="shop-price-tag">
                ${item.isDefault ? '<span class="shop-free-label">기본 제공</span>' : `<i class="fa-solid fa-coins"></i> ${item.price} 코인`}
              </span>
              ${actionBtnHtml}
            </div>
          </div>
        `;
      }).join('');
      return;
    }

    // ── 🖼️ 아바타 테두리 탭 ──
    if (_currentShopTab === 'avatar_frame') {
      gridEl.innerHTML = SHOP_AVATAR_FRAMES.map(item => {
        const isEquipped = item.isDefault ? (!myAvatarFrame || myAvatarFrame === 'default') : (myAvatarFrame === item.id);
        const isPurchased = item.isDefault || myPurchasedAvatarFrames.includes(item.id);
        let actionBtnHtml = '';
        if (isEquipped) {
          actionBtnHtml = `<button type="button" class="btn-shop-action is-equipped" disabled><i class="fa-solid fa-check"></i> 착용 중</button>`;
        } else if (isPurchased) {
          actionBtnHtml = `<button type="button" class="btn-shop-action ${item.isDefault ? 'btn-default-reset' : 'btn-equip'}" data-shop-type="avatar_frame" data-item-id="${item.id}">${item.isDefault ? '기본 복원' : '착용하기'}</button>`;
        } else {
          const canBuy = myCoins >= item.price;
          actionBtnHtml = `<button type="button" class="btn-shop-action btn-buy ${canBuy ? '' : 'insufficient'}" data-shop-type="avatar_frame" data-item-id="${item.id}">구매</button>`;
        }
        return `
          <div class="shop-item-card ${isEquipped ? 'is-equipped' : ''}" data-shop-type="avatar_frame" data-item-id="${item.id}">
            <div class="shop-item-top">
              <span class="shop-item-name"><i class="${item.icon}"></i> ${_escapeHtml(item.name)}</span>
            </div>
            <div class="shop-frame-preview">
              <div class="user-avatar ${item.frameClass || ''}" style="background:${myAvatarColor || '#38a169'};">
                <i class="${_normalizeAvatarIcon(myAvatarIcon) || 'ga-avatar ga-av-dog'}"></i>
              </div>
            </div>
            <div class="shop-item-bottom">
              <span class="shop-price-tag">
                ${item.isDefault ? '<span class="shop-free-label">기본 제공</span>' : `<i class="fa-solid fa-coins"></i> ${item.price} 코인`}
              </span>
              ${actionBtnHtml}
            </div>
          </div>
        `;
      }).join('');
      return;
    }

    // ── 🎆 승리 세레머니 탭 ──
    if (_currentShopTab === 'victory_effect') {
      gridEl.innerHTML = SHOP_VICTORY_EFFECTS.map(item => {
        const isEquipped = item.isDefault ? (!myVictoryEffect || myVictoryEffect === 'default') : (myVictoryEffect === item.id);
        const isPurchased = item.isDefault || myPurchasedVictoryEffects.includes(item.id);
        let actionBtnHtml = '';
        if (isEquipped) {
          actionBtnHtml = `<button type="button" class="btn-shop-action is-equipped" disabled><i class="fa-solid fa-check"></i> 착용 중</button>`;
        } else if (isPurchased) {
          actionBtnHtml = `<button type="button" class="btn-shop-action ${item.isDefault ? 'btn-default-reset' : 'btn-equip'}" data-shop-type="victory_effect" data-item-id="${item.id}">${item.isDefault ? '기본 복원' : '착용하기'}</button>`;
        } else {
          const canBuy = myCoins >= item.price;
          actionBtnHtml = `<button type="button" class="btn-shop-action btn-buy ${canBuy ? '' : 'insufficient'}" data-shop-type="victory_effect" data-item-id="${item.id}">구매</button>`;
        }
        return `
          <div class="shop-item-card ${isEquipped ? 'is-equipped' : ''}" data-shop-type="victory_effect" data-item-id="${item.id}">
            <div class="shop-item-top">
              <span class="shop-item-name"><i class="${item.icon}"></i> ${_escapeHtml(item.name)}</span>
              <button type="button" class="btn-fx-preview-test" data-effect="${item.effectKey}" title="연출 미리보기">
                <i class="fa-solid fa-play"></i> 미리보기
              </button>
            </div>
            <div class="shop-fx-preview">
              <i class="${item.icon}" style="font-size:2.2rem;opacity:0.85;"></i>
            </div>
            <div class="shop-item-bottom">
              <span class="shop-price-tag">
                ${item.isDefault ? '<span class="shop-free-label">기본 제공</span>' : `<i class="fa-solid fa-coins"></i> ${item.price} 코인`}
              </span>
              ${actionBtnHtml}
            </div>
          </div>
        `;
      }).join('');
      return;
    }

    // ── 🎴 프로필 카드 탭 렌더링 ──
    if (_currentShopTab === 'profile_card') {
      gridEl.innerHTML = SHOP_PROFILE_CARDS.map(item => {
        const isEquipped = item.isDefault
          ? (!myProfileCard || myProfileCard === 'default')
          : (myProfileCard === item.id);
        const isPurchased = item.isDefault || myPurchasedProfileCards.includes(item.id);

        let actionBtnHtml = '';
        if (isEquipped) {
          actionBtnHtml = `<button type="button" class="btn-shop-action is-equipped" disabled><i class="fa-solid fa-check"></i> 착용 중</button>`;
        } else if (isPurchased) {
          actionBtnHtml = `<button type="button" class="btn-shop-action ${item.isDefault ? 'btn-default-reset' : 'btn-equip'}" data-shop-type="profile_card" data-item-id="${item.id}">${item.isDefault ? '기본 복원' : '착용하기'}</button>`;
        } else {
          const canBuy = myCoins >= item.price;
          actionBtnHtml = `<button type="button" class="btn-shop-action btn-buy ${canBuy ? '' : 'insufficient'}" data-shop-type="profile_card" data-item-id="${item.id}">구매</button>`;
        }

        const themeClass = (item.themeClass && item.themeClass !== 'default') ? item.themeClass : '';

        return `
          <div class="shop-item-card ${isEquipped ? 'is-equipped' : ''}" data-shop-type="profile_card" data-item-id="${item.id}">
            <div class="shop-item-top">
              <span class="shop-item-name"><i class="${item.icon}"></i> ${item.name}</span>
            </div>
            <!-- 실시간 미니 프리뷰 -->
            <div class="shop-card-preview ${themeClass}" data-card-tone="${_escapeHtml(item.tone || 'auto')}">
              <div class="shop-card-preview-avatar" style="background:${myAvatarColor || '#38a169'};">
                <i class="${_normalizeAvatarIcon(myAvatarIcon) || 'ga-avatar ga-av-dog'}"></i>
              </div>
              <span class="shop-card-preview-name ${myNicknameColor === 'rainbow' ? 'nickname-rainbow' : ''}" style="${myNicknameColor && myNicknameColor !== 'rainbow' ? `color:${myNicknameColor}; font-weight:800;` : ''}">
                ${_escapeHtml(myNickname || '플레이어')}
              </span>
            </div>
            <div class="shop-item-bottom">
              <span class="shop-price-tag">
                ${item.isDefault ? '<span class="shop-free-label">기본 제공</span>' : `<i class="fa-solid fa-coins"></i> ${item.price} 코인`}
              </span>
              ${actionBtnHtml}
            </div>
          </div>
        `;
      }).join('');
      return;
    }

    // ── 🎨 닉네임 염색약 탭 렌더링 ──
    gridEl.innerHTML = SHOP_NICKNAME_COLORS.map(item => {
      const isEquipped = item.isDefault
        ? (!myNicknameColor || myNicknameColor === '')
        : (myNicknameColor === item.hex);
      const isPurchased = item.isDefault || myPurchasedNameColors.includes(item.id);

      const isRainbow = item.hex === 'rainbow';
      const previewStyle = isRainbow
        ? 'font-weight: 900;'
        : (item.hex ? `color:${item.hex}; font-weight:800;` : 'color:inherit;');
      const iconColor = isRainbow ? '#ec4899' : (item.hex || 'var(--t2)');

      let actionBtnHtml = '';
      if (isEquipped) {
        actionBtnHtml = `<button type="button" class="btn-shop-action is-equipped" disabled><i class="fa-solid fa-check"></i> 착용 중</button>`;
      } else if (isPurchased) {
        actionBtnHtml = `<button type="button" class="btn-shop-action ${item.isDefault ? 'btn-default-reset' : 'btn-equip'}" data-shop-type="nickname" data-item-id="${item.id}">${item.isDefault ? '기본 복원' : '착용하기'}</button>`;
      } else {
        const canBuy = myCoins >= item.price;
        actionBtnHtml = `<button type="button" class="btn-shop-action btn-buy ${canBuy ? '' : 'insufficient'}" data-shop-type="nickname" data-item-id="${item.id}">구매</button>`;
      }

      return `
        <div class="shop-item-card ${isEquipped ? 'is-equipped' : ''}" data-shop-type="nickname" data-item-id="${item.id}">
          <div class="shop-item-top">
            <span class="shop-item-name"><i class="${item.icon}" style="color:${iconColor};"></i> ${item.name}</span>
            <span class="shop-color-preview-text ${isRainbow ? 'nickname-rainbow' : ''}" style="${previewStyle}">
              ${_escapeHtml(myNickname || '플레이어')}
            </span>
          </div>
          <div class="shop-item-bottom">
            <span class="shop-price-tag">
              ${item.isDefault ? '<span class="shop-free-label">무료</span>' : `<i class="fa-solid fa-coins"></i> ${item.price} 코인`}
            </span>
            ${actionBtnHtml}
          </div>
        </div>
      `;
    }).join('');
  }

  async function _handleBuyNicknameColor(item) {
    if (myCoins < item.price) {
      if (typeof Sound !== 'undefined' && typeof Sound.playEvent === 'function') Sound.playEvent('shop.empty');
      showToast(`${item.price - myCoins} 코인이 더 필요해요.`, 'warn');
      return;
    }

    const nextCoins = myCoins - item.price;
    const nextPurchased = myPurchasedNameColors.includes(item.id)
      ? myPurchasedNameColors.slice()
      : [...myPurchasedNameColors, item.id];
    const nextColor = item.hex;

    const saveRes = await _persistShopProfilePatch({
      coins: nextCoins,
      nameColor: nextColor,
      purchasedNameColors: nextPurchased
    });
    if (!saveRes.success) return;

    myCoins = nextCoins;
    localStorage.setItem('arcade_user_coins', String(myCoins));
    myPurchasedNameColors = nextPurchased;
    localStorage.setItem('arcade_purchased_name_colors', JSON.stringify(myPurchasedNameColors));
    myNicknameColor = nextColor;
    localStorage.setItem('arcade_name_color', myNicknameColor);

    _applyColorToAllUI();
    _renderShopUI();
    showToast(`🎉 [${item.name}] 닉네임 색상을 구매하여 착용했습니다!`, 'success');
    if (typeof Sound !== 'undefined' && typeof Sound.playEvent === 'function') Sound.playEvent('shop.buy');
  }

  async function _handleEquipNicknameColor(item) {
    const nextColor = item.hex;
    const saveRes = await _persistShopProfilePatch({ nameColor: nextColor });
    if (!saveRes.success) return;

    myNicknameColor = nextColor;
    localStorage.setItem('arcade_name_color', myNicknameColor);

    _applyColorToAllUI();
    _renderShopUI();
    showToast(`[${item.name}] 닉네임 색상으로 변경되었습니다.`, 'info');
  }

  async function _handleResetNicknameColor() {
    const saveRes = await _persistShopProfilePatch({ nameColor: '' });
    if (!saveRes.success) return;

    myNicknameColor = '';
    localStorage.removeItem('arcade_name_color');

    _applyColorToAllUI();
    _renderShopUI();
    showToast('기본 닉네임 색상으로 복원되었습니다.', 'info');
  }

  function _applyColorToAllUI() {
    _updateCoinsUI();
    _updateHomeUserBar();
    _updateProfileModalPreview();

    // 방 내부 참가자 정보 갱신
    if (currentRoomCode && roomPlayers.length > 0) {
      const myId = P2P.getMyId();
      const me = roomPlayers.find(p => p.id === myId || (p.isHost && isHostPlayer));
      if (me) {
        me.nameColor = myNicknameColor || null;
      }
      _updateRoomUI();
      if (isHostPlayer) {
        _broadcastRoomState();
      } else {
        P2P.send({
          type: 'guest_update_profile',
          name: myNickname,
          nameColor: myNicknameColor || null,
          profileCard: myProfileCard || 'default',
          avatarIcon: myAvatarIcon,
          avatarColor: myAvatarColor,
          level: myLevel,
          exp: myExp,
          stats: _getMyStats()
        });
      }
    }

    if (typeof isRoomGameActive !== 'undefined' && isRoomGameActive) {
      _renderInGamePlayerSidebar(activeGamePlayers, selectedGameKey);
    }

    if (typeof _syncOnlinePresence === 'function') _syncOnlinePresence();
  }

  function _getProfileCardTone(cardThemeId) {
    const safeId = _sanitizeProfileCard(cardThemeId);
    const item = SHOP_PROFILE_CARDS.find(c => c.id === safeId);
    return (item && item.tone) ? item.tone : 'auto';
  }

  /* ── 🎴 프로필 카드 구매, 장착 및 테마 적용 ── */
  function _applyProfileCardTheme(element, cardThemeId) {
    if (!element) return;
    Array.from(element.classList).forEach(cls => {
      if (cls.startsWith('pcard-theme-')) {
        element.classList.remove(cls);
      }
    });
    const cls = _getProfileCardThemeClass(cardThemeId);
    if (cls) {
      element.classList.add(cls);
    }
    element.setAttribute('data-card-tone', _getProfileCardTone(cardThemeId));
  }

  /* ── 🖼️ 아바타 테두리 클래스 변환 및 테마 적용 ── */
  function _getAvatarFrameClass(frameId) {
    const safeId = _sanitizeAvatarFrame(frameId);
    if (!safeId || safeId === 'default' || safeId === 'frame_default') return '';
    const item = SHOP_AVATAR_FRAMES.find(f => f.id === safeId);
    if (item && item.frameClass && item.frameClass !== 'frame-default') {
      return item.frameClass;
    }
    return '';
  }

  function _applyAvatarFrame(element, frameId) {
    if (!element) return;
    Array.from(element.classList).forEach(cls => {
      if (cls.startsWith('frame-') || cls.startsWith('frame_')) {
        element.classList.remove(cls);
      }
    });
    const cls = _getAvatarFrameClass(frameId);
    if (cls) {
      element.classList.add(cls);
    }
  }

  function _applyCosmeticsToAllUI() {
    _updateCoinsUI();
    _updateHomeUserBar();
    _updateProfileModalPreview();
    if (typeof _renderOnlineUsersList === 'function') _renderOnlineUsersList();

    // 방 내부 참가자 정보 갱신
    if (currentRoomCode && roomPlayers.length > 0) {
      const myId = P2P.getMyId();
      const me = roomPlayers.find(p => p.id === myId || (p.isHost && isHostPlayer));
      if (me) {
        me.nameColor = myNicknameColor || null;
        me.profileCard = myProfileCard || 'default';
        me.chatBubble = myChatBubble || 'default';
        me.avatarFrame = myAvatarFrame || 'default';
        me.victoryEffect = myVictoryEffect || 'default';
      }
      _updateRoomUI();
      if (isHostPlayer) {
        _broadcastRoomState();
      } else {
        P2P.send({
          type: 'guest_update_profile',
          name: myNickname,
          nameColor: myNicknameColor || null,
          profileCard: myProfileCard || 'default',
          chatBubble: myChatBubble || 'default',
          avatarFrame: myAvatarFrame || 'default',
          victoryEffect: myVictoryEffect || 'default',
          avatarIcon: myAvatarIcon,
          avatarColor: myAvatarColor,
          level: myLevel,
          exp: myExp,
          stats: _getMyStats()
        });
      }
    }

    if (typeof isRoomGameActive !== 'undefined' && isRoomGameActive) {
      _renderInGamePlayerSidebar(activeGamePlayers, selectedGameKey);
    }

    if (isHostPlayer && currentRoomCode && window.FirebaseLobby && typeof window.FirebaseLobby.updateRoomHostProfile === 'function') {
      window.FirebaseLobby.updateRoomHostProfile(currentRoomCode, {
        hostProfileCard: myProfileCard,
        hostAvatarFrame: myAvatarFrame || 'default',
        hostLevel: myLevel,
        hostNameColor: myNicknameColor || null
      });
    }

    if (typeof _renderOnlineUsersList === 'function' && typeof _lastOnlineUsers !== 'undefined' && Array.isArray(_lastOnlineUsers)) {
      _renderOnlineUsersList(_lastOnlineUsers);
    }

    if (typeof _syncOnlinePresence === 'function') _syncOnlinePresence();
  }

  /* ═══════════════════════════════════════════════════════════════
     🎆 승리 세레머니 파티클 캔버스 엔진 (6종 이펙트)
  ═══════════════════════════════════════════════════════════════ */
  let _victoryAnimId = null;
  let _victoryPreviewTimer = null;

  function _triggerVictoryEffect(effectKey = 'default') {
    _stopVictoryEffect();

    const canvas = $('victory-effects-canvas');
    if (!canvas) return;

    canvas.style.display = 'block';
    canvas.classList.remove('hidden');
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let width = (canvas.width = window.innerWidth);
    let height = (canvas.height = window.innerHeight);

    const onResize = () => {
      width = canvas.width = window.innerWidth;
      height = canvas.height = window.innerHeight;
    };
    window.addEventListener('resize', onResize);
    canvas._onResize = onResize;

    const particles = [];
    const fxType = (effectKey || 'default').replace(/^fx_/, '');

    // ── 1. 황금 코인 샤워 ──
    if (fxType === 'coin_shower') {
      const COIN_COUNT = 55;
      for (let i = 0; i < COIN_COUNT; i++) {
        particles.push({
          x: Math.random() * width,
          y: -20 - Math.random() * 400,
          vx: (Math.random() - 0.5) * 2.5,
          vy: 3 + Math.random() * 4.5,
          radius: 12 + Math.random() * 8,
          rot: Math.random() * Math.PI * 2,
          vrot: (Math.random() - 0.5) * 0.15,
          bounceCount: 0,
          maxBounces: 2 + Math.floor(Math.random() * 2)
        });
      }

      function drawCoin(p) {
        ctx.save();
        ctx.translate(p.x, p.y);
        const scaleX = Math.cos(p.rot);
        ctx.scale(scaleX, 1);

        ctx.beginPath();
        ctx.arc(0, 0, p.radius, 0, Math.PI * 2);
        ctx.fillStyle = '#facc15';
        ctx.fill();

        ctx.lineWidth = 2.5;
        ctx.strokeStyle = '#111111';
        ctx.stroke();

        if (Math.abs(scaleX) > 0.3) {
          ctx.beginPath();
          ctx.arc(0, 0, p.radius * 0.72, 0, Math.PI * 2);
          ctx.strokeStyle = '#ca8a04';
          ctx.lineWidth = 1.5;
          ctx.stroke();

          ctx.fillStyle = '#78350f';
          ctx.font = `bold ${Math.floor(p.radius * 0.85)}px sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText('★', 0, 1);
        }
        ctx.restore();
      }

      function stepCoin() {
        ctx.clearRect(0, 0, width, height);
        particles.forEach(p => {
          p.x += p.vx;
          p.y += p.vy;
          p.rot += p.vrot;
          p.vy += 0.15;

          if (p.y > height - p.radius - 10) {
            if (p.bounceCount < p.maxBounces) {
              p.y = height - p.radius - 10;
              p.vy = -p.vy * 0.45;
              p.vx *= 0.8;
              p.bounceCount++;
            }
          }
          drawCoin(p);
        });
        _victoryAnimId = requestAnimationFrame(stepCoin);
      }
      _victoryAnimId = requestAnimationFrame(stepCoin);
      return;
    }

    // ── 2. 8-Bit 도트 폭죽 ──
    if (fxType === 'pixel_fireworks') {
      const colors = ['#ff0055', '#00ffff', '#ffff00', '#00ff66', '#ff7700', '#b5179e', '#4cc9f0'];
      const bursts = [
        { cx: width * 0.3, cy: height * 0.35, delay: 0 },
        { cx: width * 0.7, cy: height * 0.3, delay: 25 },
        { cx: width * 0.5, cy: height * 0.45, delay: 50 },
        { cx: width * 0.25, cy: height * 0.5, delay: 80 },
        { cx: width * 0.75, cy: height * 0.48, delay: 100 }
      ];

      bursts.forEach(b => {
        const count = 45;
        for (let i = 0; i < count; i++) {
          const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.3;
          const speed = 2.5 + Math.random() * 5.5;
          particles.push({
            cx: b.cx,
            cy: b.cy,
            x: b.cx,
            y: b.cy,
            vx: Math.cos(angle) * speed,
            vy: Math.sin(angle) * speed,
            size: 6 + Math.floor(Math.random() * 5),
            color: colors[Math.floor(Math.random() * colors.length)],
            alpha: 1,
            delay: b.delay,
            born: 0
          });
        }
      });

      let frameCount = 0;
      function stepPixel() {
        ctx.clearRect(0, 0, width, height);
        frameCount++;
        particles.forEach(p => {
          if (frameCount < p.delay) return;
          p.born++;
          p.x += p.vx;
          p.y += p.vy;
          p.vy += 0.08;
          p.vx *= 0.98;
          p.alpha = Math.max(0, 1 - p.born / 90);

          if (p.alpha > 0) {
            ctx.fillStyle = p.color;
            ctx.globalAlpha = p.alpha;
            ctx.fillRect(Math.round(p.x), Math.round(p.y), p.size, p.size);
          }
        });
        ctx.globalAlpha = 1;
        _victoryAnimId = requestAnimationFrame(stepPixel);
      }
      _victoryAnimId = requestAnimationFrame(stepPixel);
      return;
    }

    // ── 3. 네온 스파크 ──
    if (fxType === 'neon_sparks') {
      const neonColors = ['#00f5d4', '#7b2cbf', '#f72585', '#4361ee', '#fee440'];
      const cx = width / 2;
      const cy = height / 2;

      const rings = [
        { r: 10, vr: 4, alpha: 1, color: '#00f5d4' },
        { r: 5, vr: 3.2, alpha: 1, color: '#f72585' }
      ];

      const SPARK_COUNT = 70;
      for (let i = 0; i < SPARK_COUNT; i++) {
        const angle = Math.random() * Math.PI * 2;
        const speed = 4 + Math.random() * 8;
        particles.push({
          x: cx,
          y: cy,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          color: neonColors[Math.floor(Math.random() * neonColors.length)],
          alpha: 1,
          decay: 0.012 + Math.random() * 0.015
        });
      }

      function stepNeon() {
        ctx.clearRect(0, 0, width, height);

        rings.forEach(ring => {
          ring.r += ring.vr;
          ring.alpha = Math.max(0, 1 - ring.r / (Math.min(width, height) * 0.6));
          if (ring.alpha > 0) {
            ctx.save();
            ctx.beginPath();
            ctx.arc(cx, cy, ring.r, 0, Math.PI * 2);
            ctx.strokeStyle = '#111111';
            ctx.lineWidth = 5;
            ctx.globalAlpha = ring.alpha;
            ctx.stroke();

            ctx.beginPath();
            ctx.arc(cx, cy, ring.r, 0, Math.PI * 2);
            ctx.strokeStyle = ring.color;
            ctx.lineWidth = 2.5;
            ctx.stroke();
            ctx.restore();
          }
        });

        particles.forEach(p => {
          p.x += p.vx;
          p.y += p.vy;
          p.vx *= 0.97;
          p.vy *= 0.97;
          p.alpha = Math.max(0, p.alpha - p.decay);

          if (p.alpha > 0) {
            ctx.save();
            ctx.beginPath();
            ctx.moveTo(p.x, p.y);
            ctx.lineTo(p.x - p.vx * 2, p.y - p.vy * 2);
            ctx.strokeStyle = '#111111';
            ctx.lineWidth = 4.5;
            ctx.globalAlpha = p.alpha;
            ctx.stroke();

            ctx.beginPath();
            ctx.moveTo(p.x, p.y);
            ctx.lineTo(p.x - p.vx * 2, p.y - p.vy * 2);
            ctx.strokeStyle = p.color;
            ctx.lineWidth = 2.5;
            ctx.stroke();
            ctx.restore();
          }
        });

        _victoryAnimId = requestAnimationFrame(stepNeon);
      }
      _victoryAnimId = requestAnimationFrame(stepNeon);
      return;
    }

    // ── 4. 하트 & 별빛 블룸 ──
    if (fxType === 'heart_star') {
      const items = ['💖', '⭐', '✨', '🌸', '💫'];
      const COUNT = 45;
      for (let i = 0; i < COUNT; i++) {
        particles.push({
          x: Math.random() * width,
          y: height + Math.random() * 200,
          vx: (Math.random() - 0.5) * 1.5,
          vy: -(2.5 + Math.random() * 3.5),
          char: items[Math.floor(Math.random() * items.length)],
          size: 20 + Math.random() * 18,
          wobble: Math.random() * Math.PI * 2,
          wobbleSpeed: 0.04 + Math.random() * 0.04,
          alpha: 1
        });
      }

      function stepHeartStar() {
        ctx.clearRect(0, 0, width, height);
        particles.forEach(p => {
          p.wobble += p.wobbleSpeed;
          p.x += Math.sin(p.wobble) * 1.8;
          p.y += p.vy;
          if (p.y < height * 0.4) {
            p.alpha = Math.max(0, p.alpha - 0.015);
          }

          if (p.alpha > 0) {
            ctx.save();
            ctx.globalAlpha = p.alpha;
            ctx.font = `${Math.floor(p.size)}px sans-serif`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(p.char, p.x, p.y);
            ctx.restore();
          }
        });
        _victoryAnimId = requestAnimationFrame(stepHeartStar);
      }
      _victoryAnimId = requestAnimationFrame(stepHeartStar);
      return;
    }

    // ── 5. 그랜드 불꽃축제 ──
    if (fxType === 'grand_festival') {
      const colors = ['#f59e0b', '#ef4444', '#10b981', '#3b82f6', '#8b5cf6', '#ec4899', '#facc15'];
      const rockets = [
        { x: width * 0.25, y: height, targetY: height * 0.25, vy: -9, color: '#f59e0b', exploded: false },
        { x: width * 0.5,  y: height, targetY: height * 0.2,  vy: -10, color: '#ec4899', exploded: false },
        { x: width * 0.75, y: height, targetY: height * 0.3,  vy: -8.5, color: '#3b82f6', exploded: false },
        { x: width * 0.38, y: height, targetY: height * 0.35, vy: -8, color: '#10b981', exploded: false },
        { x: width * 0.62, y: height, targetY: height * 0.28, vy: -9.2, color: '#8b5cf6', exploded: false }
      ];

      function explodeRocket(r) {
        const count = 60;
        for (let i = 0; i < count; i++) {
          const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.2;
          const speed = 2 + Math.random() * 5.5;
          particles.push({
            x: r.x,
            y: r.targetY,
            vx: Math.cos(angle) * speed,
            vy: Math.sin(angle) * speed,
            color: colors[Math.floor(Math.random() * colors.length)],
            radius: 2.5 + Math.random() * 2,
            alpha: 1,
            decay: 0.01 + Math.random() * 0.015
          });
        }
      }

      function stepGrand() {
        ctx.fillStyle = 'rgba(0, 0, 0, 0.15)';
        ctx.fillRect(0, 0, width, height);

        rockets.forEach(r => {
          if (!r.exploded) {
            r.y += r.vy;
            ctx.beginPath();
            ctx.arc(r.x, r.y, 3.5, 0, Math.PI * 2);
            ctx.fillStyle = r.color;
            ctx.fill();

            if (r.y <= r.targetY) {
              r.exploded = true;
              explodeRocket(r);
            }
          }
        });

        particles.forEach(p => {
          p.x += p.vx;
          p.y += p.vy;
          p.vy += 0.06;
          p.vx *= 0.98;
          p.alpha = Math.max(0, p.alpha - p.decay);

          if (p.alpha > 0) {
            ctx.save();
            ctx.beginPath();
            ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
            ctx.fillStyle = p.color;
            ctx.globalAlpha = p.alpha;
            ctx.fill();
            ctx.lineWidth = 1.5;
            ctx.strokeStyle = '#111111';
            ctx.stroke();
            ctx.restore();
          }
        });

        _victoryAnimId = requestAnimationFrame(stepGrand);
      }
      _victoryAnimId = requestAnimationFrame(stepGrand);
      return;
    }

    // ── 6. 기본 클래식 컨페티 ──
    const confettiColors = ['#f43f5e', '#3b82f6', '#10b981', '#f59e0b', '#8b5cf6', '#06b6d4', '#fbbf24'];
    const CONFETTI_COUNT = 80;
    for (let i = 0; i < CONFETTI_COUNT; i++) {
      particles.push({
        x: Math.random() * width,
        y: -10 - Math.random() * 250,
        vx: (Math.random() - 0.5) * 3,
        vy: 2.5 + Math.random() * 3.5,
        w: 8 + Math.random() * 6,
        h: 12 + Math.random() * 8,
        color: confettiColors[Math.floor(Math.random() * confettiColors.length)],
        rot: Math.random() * Math.PI * 2,
        vrot: (Math.random() - 0.5) * 0.1,
        wobble: Math.random() * 10
      });
    }

    function stepConfetti() {
      ctx.clearRect(0, 0, width, height);
      particles.forEach(p => {
        p.x += p.vx;
        p.y += p.vy;
        p.rot += p.vrot;
        p.wobble += 0.05;
        p.x += Math.sin(p.wobble) * 0.8;

        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.scale(Math.cos(p.rot * 1.5), 1);
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
        ctx.restore();
      });
      _victoryAnimId = requestAnimationFrame(stepConfetti);
    }
    // ── 7. 무지개 폭죽 ──
    if (fxType === 'rainbow_blast') {
      const rainbowColors = ['#ff0055', '#ff7700', '#ffdd00', '#00cc66', '#0099ff', '#aa00ff', '#ff3399'];
      const bursts = [
        { cx: width * 0.5,  cy: height * 0.35, delay: 0 },
        { cx: width * 0.25, cy: height * 0.45, delay: 20 },
        { cx: width * 0.75, cy: height * 0.4,  delay: 35 },
        { cx: width * 0.35, cy: height * 0.25, delay: 60 },
        { cx: width * 0.65, cy: height * 0.5,  delay: 80 }
      ];

      bursts.forEach(b => {
        const count = 48;
        for (let i = 0; i < count; i++) {
          const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.25;
          const speed = 3.0 + Math.random() * 6.5;
          particles.push({
            cx: b.cx,
            cy: b.cy,
            x: b.cx,
            y: b.cy,
            vx: Math.cos(angle) * speed,
            vy: Math.sin(angle) * speed,
            size: 6 + Math.floor(Math.random() * 5),
            color: rainbowColors[i % rainbowColors.length],
            alpha: 1,
            delay: b.delay,
            born: 0
          });
        }
      });

      let frameCount = 0;
      function stepRainbow() {
        ctx.clearRect(0, 0, width, height);
        frameCount++;
        let activeCount = 0;

        particles.forEach(p => {
          if (frameCount < p.delay) return;
          p.born++;
          p.x += p.vx;
          p.y += p.vy;
          p.vy += 0.09;
          p.vx *= 0.98;
          p.alpha -= 0.013;

          if (p.alpha > 0.05) {
            activeCount++;
            ctx.save();
            ctx.globalAlpha = Math.max(0, p.alpha);
            ctx.fillStyle = p.color;
            ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
            ctx.restore();
          }
        });

        if (activeCount > 0) {
          _victoryAnimId = requestAnimationFrame(stepRainbow);
        }
      }
      _victoryAnimId = requestAnimationFrame(stepRainbow);
      return;
    }

    _victoryAnimId = requestAnimationFrame(stepConfetti);
  }

  function _stopVictoryEffect() {
    if (_victoryAnimId) {
      cancelAnimationFrame(_victoryAnimId);
      _victoryAnimId = null;
    }
    if (_victoryPreviewTimer) {
      clearTimeout(_victoryPreviewTimer);
      _victoryPreviewTimer = null;
    }
    const canvas = $('victory-effects-canvas');
    if (canvas) {
      const ctx = canvas.getContext('2d');
      if (ctx) ctx.clearRect(0, 0, canvas.width, canvas.height);
      canvas.classList.add('hidden');
      canvas.style.display = 'none';
      if (canvas._onResize) {
        window.removeEventListener('resize', canvas._onResize);
        canvas._onResize = null;
      }
    }
  }

  window._previewVictoryEffect = function(effectKey) {
    _triggerVictoryEffect(effectKey);
    if (_victoryPreviewTimer) clearTimeout(_victoryPreviewTimer);
    _victoryPreviewTimer = setTimeout(() => {
      _stopVictoryEffect();
    }, 3500);
  };

  async function _handleBuyProfileCard(item) {
    if (myCoins < item.price) {
      if (typeof Sound !== 'undefined' && typeof Sound.playEvent === 'function') Sound.playEvent('shop.empty');
      showToast(`${item.price - myCoins} 코인이 더 필요해요.`, 'warn');
      return;
    }

    const nextCoins = myCoins - item.price;
    const nextPurchased = myPurchasedProfileCards.includes(item.id)
      ? myPurchasedProfileCards.slice()
      : [...myPurchasedProfileCards, item.id];
    const nextCard = item.id;

    const saveRes = await _persistShopProfilePatch({
      coins: nextCoins,
      profileCard: nextCard,
      purchasedProfileCards: nextPurchased
    });
    if (!saveRes.success) return;

    myCoins = nextCoins;
    localStorage.setItem('arcade_user_coins', String(myCoins));
    myPurchasedProfileCards = nextPurchased;
    localStorage.setItem('arcade_purchased_profile_cards', JSON.stringify(myPurchasedProfileCards));
    myProfileCard = nextCard;
    localStorage.setItem('arcade_profile_card', myProfileCard);

    _applyProfileCardToAllUI();
    _renderShopUI();
    showToast(`🎉 [${item.name}] 프로필 카드를 구매하여 착용했습니다!`, 'success');
    if (typeof Sound !== 'undefined' && typeof Sound.playEvent === 'function') Sound.playEvent('shop.buy');
  }

  async function _handleEquipProfileCard(item) {
    const nextCard = item.id;
    const saveRes = await _persistShopProfilePatch({ profileCard: nextCard });
    if (!saveRes.success) return;

    myProfileCard = nextCard;
    localStorage.setItem('arcade_profile_card', myProfileCard);

    _applyProfileCardToAllUI();
    _renderShopUI();
    showToast(`[${item.name}] 프로필 카드로 변경되었습니다.`, 'info');
  }

  async function _handleResetProfileCard() {
    const saveRes = await _persistShopProfilePatch({ profileCard: 'default' });
    if (!saveRes.success) return;

    myProfileCard = 'default';
    localStorage.removeItem('arcade_profile_card');

    _applyProfileCardToAllUI();
    _renderShopUI();
    showToast('기본 프로필 카드로 복원되었습니다.', 'info');
  }

  function _applyProfileCardToAllUI() {
    _updateCoinsUI();
    _updateHomeUserBar();
    _updateProfileModalPreview();

    // 대기방 참가자 정보 갱신
    if (currentRoomCode && roomPlayers.length > 0) {
      const myId = P2P.getMyId();
      const me = roomPlayers.find(p => p.id === myId || (p.isHost && isHostPlayer));
      if (me) {
        me.profileCard = myProfileCard || 'default';
      }
      _updateRoomUI();
      if (isHostPlayer) {
        _broadcastRoomState();
      } else {
        P2P.send({
          type: 'guest_update_profile',
          name: myNickname,
          nameColor: myNicknameColor || null,
          profileCard: myProfileCard || 'default',
          avatarIcon: myAvatarIcon,
          avatarColor: myAvatarColor,
          level: myLevel,
          exp: myExp,
          stats: _getMyStats()
        });
      }
    }

    // 인게임 사이드바 갱신
    if (typeof isRoomGameActive !== 'undefined' && isRoomGameActive) {
      _renderInGamePlayerSidebar(activeGamePlayers, selectedGameKey);
    }

    if (isHostPlayer && currentRoomCode && window.FirebaseLobby && typeof window.FirebaseLobby.updateRoomHostProfile === 'function') {
      window.FirebaseLobby.updateRoomHostProfile(currentRoomCode, {
        hostProfileCard: myProfileCard,
        hostAvatarFrame: myAvatarFrame || 'default',
        hostLevel: myLevel,
        hostNameColor: myNicknameColor || null
      });
    }

    if (typeof _renderOnlineUsersList === 'function' && typeof _lastOnlineUsers !== 'undefined' && Array.isArray(_lastOnlineUsers)) {
      _renderOnlineUsersList(_lastOnlineUsers);
    }

    if (typeof _syncOnlinePresence === 'function') _syncOnlinePresence();
  }

  /* ── 💬 말풍선 스킨 구매 / 착용 ── */
  async function _handleBuyChatBubble(item) {
    if (myCoins < item.price) {
      if (typeof Sound !== 'undefined' && typeof Sound.playEvent === 'function') Sound.playEvent('shop.empty');
      showToast(`${item.price - myCoins} 코인이 더 필요해요.`, 'warn');
      return;
    }
    const nextCoins = myCoins - item.price;
    const nextPurchased = myPurchasedChatBubbles.includes(item.id)
      ? myPurchasedChatBubbles.slice()
      : [...myPurchasedChatBubbles, item.id];
    const nextBubble = item.id;

    const saveRes = await _persistShopProfilePatch({
      coins: nextCoins,
      chatBubble: nextBubble,
      purchasedChatBubbles: nextPurchased
    });
    if (!saveRes.success) return;

    myCoins = nextCoins;
    localStorage.setItem('arcade_user_coins', String(myCoins));
    myPurchasedChatBubbles = nextPurchased;
    localStorage.setItem('arcade_purchased_chat_bubbles', JSON.stringify(myPurchasedChatBubbles));
    myChatBubble = nextBubble;
    localStorage.setItem('arcade_user_chat_bubble', myChatBubble);
    _applyCosmeticsToAllUI();
    _updateCoinsUI();
    _renderShopUI();
    showToast(`🎉 [${item.name}] 말풍선을 구매하여 착용했습니다!`, 'success');
    if (typeof Sound !== 'undefined' && typeof Sound.playEvent === 'function') Sound.playEvent('shop.buy');
  }

  async function _handleEquipChatBubble(item) {
    const nextBubble = item.isDefault ? 'default' : item.id;
    const saveRes = await _persistShopProfilePatch({ chatBubble: nextBubble });
    if (!saveRes.success) return;

    myChatBubble = nextBubble;
    if (myChatBubble && myChatBubble !== 'default') { localStorage.setItem('arcade_user_chat_bubble', myChatBubble); } else { localStorage.removeItem('arcade_user_chat_bubble'); }
    _applyCosmeticsToAllUI();
    _renderShopUI();
    showToast(item.isDefault ? '기본 말풍선으로 복원되었습니다.' : `[${item.name}] 말풍선으로 변경되었습니다.`, 'info');
  }

  /* ── 🖼️ 아바타 테두리 구매 / 착용 ── */
  async function _handleBuyAvatarFrame(item) {
    if (myCoins < item.price) {
      if (typeof Sound !== 'undefined' && typeof Sound.playEvent === 'function') Sound.playEvent('shop.empty');
      showToast(`${item.price - myCoins} 코인이 더 필요해요.`, 'warn');
      return;
    }
    const nextCoins = myCoins - item.price;
    const nextPurchased = myPurchasedAvatarFrames.includes(item.id)
      ? myPurchasedAvatarFrames.slice()
      : [...myPurchasedAvatarFrames, item.id];
    const nextFrame = item.id;

    const saveRes = await _persistShopProfilePatch({
      coins: nextCoins,
      avatarFrame: nextFrame,
      purchasedAvatarFrames: nextPurchased
    });
    if (!saveRes.success) return;

    myCoins = nextCoins;
    localStorage.setItem('arcade_user_coins', String(myCoins));
    myPurchasedAvatarFrames = nextPurchased;
    localStorage.setItem('arcade_purchased_avatar_frames', JSON.stringify(myPurchasedAvatarFrames));
    myAvatarFrame = nextFrame;
    localStorage.setItem('arcade_user_avatar_frame', myAvatarFrame);
    _applyCosmeticsToAllUI();
    _updateCoinsUI();
    _renderShopUI();
    showToast(`🎉 [${item.name}] 테두리를 구매하여 착용했습니다!`, 'success');
    if (typeof Sound !== 'undefined' && typeof Sound.playEvent === 'function') Sound.playEvent('shop.buy');
  }

  async function _handleEquipAvatarFrame(item) {
    const nextFrame = item.isDefault ? 'default' : item.id;
    const saveRes = await _persistShopProfilePatch({ avatarFrame: nextFrame });
    if (!saveRes.success) return;

    myAvatarFrame = nextFrame;
    if (myAvatarFrame && myAvatarFrame !== 'default') { localStorage.setItem('arcade_user_avatar_frame', myAvatarFrame); } else { localStorage.removeItem('arcade_user_avatar_frame'); }
    _applyCosmeticsToAllUI();
    _renderShopUI();
    showToast(item.isDefault ? '기본 테두리로 복원되었습니다.' : `[${item.name}] 테두리로 변경되었습니다.`, 'info');
  }

  /* ── 🎆 승리 세레머니 연출 구매 / 착용 ── */
  async function _handleBuyVictoryEffect(item) {
    if (myCoins < item.price) {
      if (typeof Sound !== 'undefined' && typeof Sound.playEvent === 'function') Sound.playEvent('shop.empty');
      showToast(`${item.price - myCoins} 코인이 더 필요해요.`, 'warn');
      return;
    }
    const nextCoins = myCoins - item.price;
    const nextPurchased = myPurchasedVictoryEffects.includes(item.id)
      ? myPurchasedVictoryEffects.slice()
      : [...myPurchasedVictoryEffects, item.id];
    const nextEffect = item.id;

    const saveRes = await _persistShopProfilePatch({
      coins: nextCoins,
      victoryEffect: nextEffect,
      purchasedVictoryEffects: nextPurchased
    });
    if (!saveRes.success) return;

    myCoins = nextCoins;
    localStorage.setItem('arcade_user_coins', String(myCoins));
    myPurchasedVictoryEffects = nextPurchased;
    localStorage.setItem('arcade_purchased_victory_effects', JSON.stringify(myPurchasedVictoryEffects));
    myVictoryEffect = nextEffect;
    localStorage.setItem('arcade_user_victory_effect', myVictoryEffect);
    _applyCosmeticsToAllUI();
    _updateCoinsUI();
    _renderShopUI();
    showToast(`🎉 [${item.name}] 승리 연출을 구매하여 착용했습니다!`, 'success');
    if (typeof Sound !== 'undefined' && typeof Sound.playEvent === 'function') Sound.playEvent('shop.buy');
  }

  async function _handleEquipVictoryEffect(item) {
    const nextEffect = item.isDefault ? 'default' : item.id;
    const saveRes = await _persistShopProfilePatch({ victoryEffect: nextEffect });
    if (!saveRes.success) return;

    myVictoryEffect = nextEffect;
    if (myVictoryEffect && myVictoryEffect !== 'default') { localStorage.setItem('arcade_user_victory_effect', myVictoryEffect); } else { localStorage.removeItem('arcade_user_victory_effect'); }
    _applyCosmeticsToAllUI();
    _renderShopUI();
    showToast(item.isDefault ? '기본 승리 연출로 복원되었습니다.' : `[${item.name}] 승리 연출로 변경되었습니다.`, 'info');
  }

  /* ── 🌐 Firebase 실시간 글로벌 로비 목록 (전체 / 공개방 / 비밀방 탭 필터링 & 게임별 필터) ── */
  let _currentLobbyTab = 'all'; // 'all' | 'public' | 'private'
  let _selectedLobbyGameFilter = 'all'; // 'all' | gameKey
  let _latestLobbyRoomsData = null;
  let _refreshLobbyCooldown = false;

  function _initFirebaseLobby() {
    const tabAll = $('tab-lobby-all');
    const tabPublic = $('tab-lobby-public');
    const tabPrivate = $('tab-lobby-private');

    const tabs = [
      { el: tabAll, type: 'all' },
      { el: tabPublic, type: 'public' },
      { el: tabPrivate, type: 'private' }
    ];

    // 탭 클릭 이벤트 리스너 통합 등록
    tabs.forEach(({ el, type }) => {
      if (el) {
        el.addEventListener('click', () => {
          if (_currentLobbyTab === type) return;
          _currentLobbyTab = type;

          // 클릭한 탭만 active 추가, 나머지는 제거
          tabs.forEach(t => t.el && t.el.classList.toggle('active', t.type === type));

          _renderLobbyRooms(_latestLobbyRoomsData);
          if (typeof Sound !== 'undefined' && Sound.playClick) Sound.playClick();
        });
      }
    });

    // 게임별 필터 드롭다운 옵션 동적 채우기 & 이벤트
    const gameFilterEl = $('lobby-game-filter');
    if (gameFilterEl) {
      gameFilterEl.innerHTML = '<option value="all">모든 게임</option>';
      Object.keys(GAMES).forEach(gKey => {
        const opt = document.createElement('option');
        opt.value = gKey;
        opt.textContent = GAMES[gKey].title;
        gameFilterEl.appendChild(opt);
      });
      gameFilterEl.addEventListener('change', (e) => {
        _selectedLobbyGameFilter = e.target.value;
        _renderLobbyRooms(_latestLobbyRoomsData);
      });
    }

    if (window.FirebaseLobby && typeof window.FirebaseLobby.onLobbyUpdate === 'function') {
      window.FirebaseLobby.onLobbyUpdate(_renderLobbyRooms);
    } else {
      window.addEventListener('firebase-ready', () => {
        if (window.FirebaseLobby) {
          window.FirebaseLobby.onLobbyUpdate(_renderLobbyRooms);
        }
      }, { once: true });
    }
  }

  function _renderLobbyRooms(roomsData) {
    _latestLobbyRoomsData = roomsData;
    const listEl = $('lobby-room-list');
    if (!listEl) return;

    const isLockRoom = (room) => {
      return !!room.isPrivate || !!room.hasPassword || String(room.isPrivate) === 'true' || String(room.hasPassword) === 'true';
    };

    // 탭 종류별 안내 메시지 반환
    const getEmptyText = () => {
      if (_selectedLobbyGameFilter && _selectedLobbyGameFilter !== 'all') {
        const gDef = GAMES[_selectedLobbyGameFilter];
        const gTitle = gDef ? gDef.title : _selectedLobbyGameFilter;
        return `${gTitle} 방이 없어요.`;
      }
      if (_currentLobbyTab === 'public') return '공개방이 없어요.';
      if (_currentLobbyTab === 'private') return '비밀방이 없어요.';
      return '열린 방이 없어요.';
    };

    const filterRowEl = $('lobby-room-card');
    const mobRoomsEl = $('mob-open-rooms-list');

    if (!roomsData || typeof roomsData !== 'object' || Object.keys(roomsData).length === 0) {
      if (filterRowEl) filterRowEl.classList.add('hidden');
      listEl.classList.add('is-empty');
      listEl.innerHTML = `<div class="lobby-empty"><span>${getEmptyText()}</span></div>`;
      if (mobRoomsEl) {
        mobRoomsEl.classList.add('is-empty');
        mobRoomsEl.innerHTML = `<div class="lobby-empty"><span>열린 방이 없어요.</span></div>`;
      }
      if (_bridge) _bridge.emit('rooms:updated', []);
      return;
    }

    const now = Date.now();
    const allEntries = Object.entries(roomsData)
      .filter(([code, room]) => {
        if (!room || typeof room !== 'object') return false;
        // 1. 호스트 정보(Peer ID 또는 호스트 닉네임)가 전혀 없는 유령 방 제외
        if (!room.hostPeerId && !room.hostName) return false;
        // 2. 45초 이상 무응답 하트비트 또는 6시간 이상 경과한 방 제외
        if (room.lastSeen && (now - room.lastSeen > 45000)) return false;
        if (room.createdAt && (now - room.createdAt > 6 * 60 * 60 * 1000)) return false;
        return true;
      })
      .sort((a, b) => (b[1].createdAt || 0) - (a[1].createdAt || 0));

    // 열린 방이 없으면 탭과 필터를 숨긴다
    if (filterRowEl) filterRowEl.classList.toggle('hidden', allEntries.length === 0);

    // 🌟 탭에 따라 전체 / 공개방 / 비밀방 필터링 및 게임별 필터링
    const roomEntries = allEntries.filter(([code, room]) => {
      const lock = isLockRoom(room);
      if (_currentLobbyTab === 'public' && lock) return false;
      if (_currentLobbyTab === 'private' && !lock) return false;
      if (_selectedLobbyGameFilter && _selectedLobbyGameFilter !== 'all') {
        const rGame = (room.game || room.selectedGame || 'gomoku').toLowerCase();
        if (rGame !== _selectedLobbyGameFilter.toLowerCase()) return false;
      }
      return true;
    });

    if (roomEntries.length === 0) {
      listEl.classList.add('is-empty');
      listEl.innerHTML = `<div class="lobby-empty"><span>${getEmptyText()}</span></div>`;
      if (mobRoomsEl && allEntries.length === 0) {
        mobRoomsEl.classList.add('is-empty');
        mobRoomsEl.innerHTML = `<div class="lobby-empty"><span>열린 방이 없어요.</span></div>`;
      }
      if (_bridge) _bridge.emit('rooms:updated', []);
      return;
    }

    const _bridgeRooms = [];
    listEl.classList.remove('is-empty');
    listEl.innerHTML = '';
    if (mobRoomsEl) {
      mobRoomsEl.classList.remove('is-empty');
      mobRoomsEl.innerHTML = '';
    }
    const buildRoomCardEl = (code, room) => {
      const pCount = room.playerCount || 1;
      const maxP = room.maxPlayers || 5;
      const isFull = pCount >= maxP;
      const isPlaying = room.status === 'playing';
      const isLock = isLockRoom(room);

      const isMyHostedRoom = (room.hostPeerId && room.hostPeerId === P2P.getMyId()) || (room.hostName === myNickname);
      const hostLevel = _sanitizeLevel(isMyHostedRoom ? myLevel : room.hostLevel);
      const hostTierClass = _getLevelTierClass(hostLevel);
      const hostCardTheme = _sanitizeProfileCard(isMyHostedRoom ? myProfileCard : room.hostProfileCard);
      const hostCardThemeClass = _getProfileCardThemeClass(hostCardTheme);
      const hostFrame = _sanitizeAvatarFrame(isMyHostedRoom ? myAvatarFrame : room.hostAvatarFrame);
      const hostFrameClass = _getAvatarFrameClass(hostFrame);
      const hostNameColor = _sanitizeNameColor(isMyHostedRoom ? myNicknameColor : room.hostNameColor);
      const safeHostColor = _sanitizeHexColor(room.hostAvatarColor, '#38a169');
      const safeHostIcon = _sanitizeAvatarIcon(room.hostAvatarIcon, 'ga-avatar ga-av-bear');
      const safePCount = Math.max(0, Math.min(99, parseInt(pCount, 10) || 0));
      const safeMaxP = Math.max(1, Math.min(99, parseInt(maxP, 10) || 5));

      const roomGameKey = room.game || room.selectedGame || 'gomoku';
      const gameDef = GAMES[roomGameKey];
      const gameTitle = gameDef ? gameDef.title : '오목';
      const catalog = (typeof window !== 'undefined' && (window.GameCatalog || window.GameCovers)) || null;
      const gMeta = catalog ? catalog.get(roomGameKey) : null;

      const card = document.createElement('div');
      card.className = `lobby-room-card ${isPlaying ? 'is-playing' : (isFull ? 'is-full' : '')}`;
      card.dataset.game = roomGameKey;
      card.dataset.pcount = String(safePCount);
      card.dataset.maxp = String(safeMaxP);
      if (gMeta) {
        card.style.setProperty('--room-accent', gMeta.accent);
        card.style.setProperty('--room-bg', gMeta.bg);
      }
      card.innerHTML = `
        <div class="lrc-top">
          <div class="lrc-badge-group">
            <span class="lrc-game-badge">${_escapeHtml(gameTitle)}</span>
            <span class="lrc-code-badge">${safePCount}/${safeMaxP}명</span>
            ${isLock ? '<span class="lrc-lock-badge">비밀</span>' : ''}
          </div>
        </div>
        <div class="lrc-row-bottom">
          <div class="lrc-host-info ${hostCardThemeClass}" data-card-tone="${_getProfileCardTone(hostCardTheme)}">
            <div class="user-avatar-wrap">
              <div class="lrc-host-avatar ${hostFrameClass}" style="background:${safeHostColor};"><i class="${safeHostIcon}"></i></div>
              <span class="user-level-badge sm ${hostTierClass}">${hostLevel}</span>
            </div>
            <div class="lrc-host-meta">
              <strong class="lrc-host-name ${hostNameColor === 'rainbow' ? 'nickname-rainbow' : ''}" style="${hostNameColor && hostNameColor !== 'rainbow' ? `color:${hostNameColor}; font-weight:800;` : ''}">${_escapeHtml(_sanitizeNickname(room.hostName, '익명'))}</strong>
            </div>
          </div>
          <button type="button" class="btn btn-sm lrc-join-btn ${isFull ? 'disabled' : ''}">
            <span>${isPlaying ? '관전' : (isFull ? '마감' : (isLock ? '비밀번호' : '들어가기'))}</span>
          </button>
        </div>
      `;

      card.addEventListener('click', () => {
        if (currentRoomCode === code && (screens.room.classList.contains('active') || screens.game.classList.contains('active'))) {
          showToast('이미 참가 중인 방이에요.', 'info');
          return;
        }
        if (isFull) {
          showToast('해당 방은 정원이 가득 찼어요.', 'warn');
          return;
        }
        if (isLock) {
          _openPasswordJoinModal(code);
        } else {
          _startJoinRoom(code);
        }
      });

      return { card, meta: {
        code,
        gameKey: roomGameKey,
        status: isPlaying ? 'playing' : (isFull ? 'full' : 'waiting'),
        isPrivate: isLock,
        playerCount: safePCount,
        maxPlayers: safeMaxP,
        hostName: _sanitizeNickname(room.hostName, '익명'),
        hostAvatarIcon: safeHostIcon,
        hostAvatarColor: safeHostColor,
        hostAvatarFrame: hostFrame,
        hostLevel,
        hostNameColor,
        hostProfileCard: hostCardTheme,
        hostCardTone: _getProfileCardTone(hostCardTheme)
      } };
    };

    roomEntries.forEach(([code, room]) => {
      const built = buildRoomCardEl(code, room);
      listEl.appendChild(built.card);
      _bridgeRooms.push(built.meta);
      if (mobRoomsEl) {
        mobRoomsEl.appendChild(buildRoomCardEl(code, room).card);
      }
    });
    if (_bridge) _bridge.emit('rooms:updated', _bridgeRooms);
  }

  /* ═══════════════════════════════════════════════════════════════
     🌟 Firebase RTDB 단일 접속자 Presence (활동 상태 포함)
  ═══════════════════════════════════════════════════════════════ */
  let _lastOnlineUsers = [];
  let _onlineUsersUnsub = null;

  function _getMyActivityInfo() {
    const selTitle = (selectedGameKey && GAMES[selectedGameKey] && GAMES[selectedGameKey].title) || '';
    const inGame = !!(screens && screens.game && screens.game.classList.contains('active'));
    if (inGame) {
      return {
        activity: isMySpectating ? 'spectating' : 'playing',
        activityGame: selTitle
      };
    }
    const inRoom = !!(screens && screens.room && screens.room.classList.contains('active') && currentRoomCode);
    if (inRoom) {
      return {
        activity: 'room',
        activityGame: selTitle
      };
    }
    return { activity: 'lobby', activityGame: '' };
  }

  function _formatOnlineUserStatus(onlineUser) {
    if (!onlineUser) return '오프라인';
    const act = String(onlineUser.activity || 'lobby');
    const game = String(onlineUser.activityGame || '').trim();
    if (act === 'playing') return game ? `${game} 하는 중` : '게임 하는 중';
    if (act === 'spectating') return game ? `${game} 관전 중` : '관전 중';
    if (act === 'room') return game ? `${game} 대기실` : '대기실에 있어요';
    return '로비에 있어요';
  }

  function _getMyPresencePayload() {
    const user = (typeof AppSupabase !== 'undefined') ? AppSupabase.getCurrentUser() : null;
    const actInfo = _getMyActivityInfo();
    return {
      id: P2P.getMyId() || ('usr_' + Math.random().toString(36).substring(2, 9)),
      supabaseId: user ? user.id : null,
      name: myNickname || '플레이어',
      nameColor: myNicknameColor || null,
      profileCard: myProfileCard || 'default',
      avatarIcon: _normalizeAvatarIcon(myAvatarIcon) || 'ga-avatar ga-av-dog',
      avatarColor: myAvatarColor || '#38a169',
      avatarFrame: myAvatarFrame || 'default',
      chatBubble: myChatBubble || 'default',
      victoryEffect: myVictoryEffect || 'default',
      level: myLevel || 1,
      exp: myExp || 0,
      activity: actInfo.activity,
      activityGame: actInfo.activityGame,
      stats: _getMyStats()
    };
  }

  function _syncOnlinePresence() {
    const payload = _getMyPresencePayload();
    if (window.FirebaseLobby && typeof window.FirebaseLobby.updateOnlineUser === 'function') {
      window.FirebaseLobby.updateOnlineUser(payload);
    }
  }

  function _initOnlineUsersPresence() {
    const initialPayload = _getMyPresencePayload();
    _renderOnlineUsersList([initialPayload]);

    // Firebase Realtime Database 단일 실시간 접속자 연동
    const _setupFirebaseOnline = () => {
      if (!window.FirebaseLobby || typeof window.FirebaseLobby.registerOnlineUser !== 'function') return;
      if (typeof _onlineUsersUnsub === 'function') {
        _onlineUsersUnsub();
        _onlineUsersUnsub = null;
      }
      Promise.resolve(window.FirebaseLobby.registerOnlineUser(_getMyPresencePayload())).then(() => {
        if (typeof _resubscribeFirebaseFriendListeners === 'function') {
          _resubscribeFirebaseFriendListeners();
        }
      }).catch((err) => {
        console.warn('[OnlineUsers] Firebase 접속자 등록 실패:', err);
      });
      _onlineUsersUnsub = window.FirebaseLobby.onOnlineUsersUpdate((users) => {
        if (Array.isArray(users) && users.length > 0) {
          _lastOnlineUsers = users;
          _renderOnlineUsersList(_lastOnlineUsers);
        } else if (users === null) {
          // Firebase 일시 오류 시 마지막 목록 유지
        } else {
          _lastOnlineUsers = [_getMyPresencePayload()];
          _renderOnlineUsersList(_lastOnlineUsers);
        }
      });
    };

    if (window.FirebaseLobby && typeof window.FirebaseLobby.registerOnlineUser === 'function') {
      _setupFirebaseOnline();
    } else {
      window.addEventListener('firebase-ready', () => {
        _setupFirebaseOnline();
      }, { once: true });
    }
  }

  function _renderOnlineUsersList(users) {
    const listEl = $('online-users-list');
    const countEl = $('online-users-count');
    if (!listEl) return;

    let myPresenceKey = null;
    try { myPresenceKey = sessionStorage.getItem('gachi_presence_key'); } catch (_) {}
    const mySupabaseId = (typeof AppSupabase !== 'undefined' && AppSupabase.getCurrentUser()) ? AppSupabase.getCurrentUser().id : null;
    const myPayload = _getMyPresencePayload();

    // 1. 원본 목록에서 내 세션(presenceKey 또는 supabaseId)을 찾아 항상 최신의 로컬 상태(myPayload)로 강제 동기화
    let hasMe = false;
    const listWithMe = (Array.isArray(users) ? users : []).map(u => {
      const isMe = (myPresenceKey && u.presenceKey === myPresenceKey) ||
                   (mySupabaseId && u.supabaseId === mySupabaseId) ||
                   (!mySupabaseId && !u.supabaseId && myPresenceKey && u.presenceKey === myPresenceKey);
      if (isMe) {
        hasMe = true;
        return { ...myPayload, presenceKey: myPresenceKey || u.presenceKey };
      }
      return u;
    });

    if (!hasMe) {
      listWithMe.push({ ...myPayload, presenceKey: myPresenceKey });
    }

    // 2. 접속자 목록 중복 제거 (supabaseId 우선, 익명 동일 프로필/멀티탭은 1명으로 병합 — 내 탭 우선)
    const _isMeUser = (u) => Boolean(
      (myPresenceKey && u.presenceKey && u.presenceKey === myPresenceKey) ||
      (mySupabaseId && u.supabaseId && u.supabaseId === mySupabaseId) ||
      (!myPresenceKey && !mySupabaseId && u.name === myNickname)
    );
    const orderedForDedup = [...listWithMe].sort((a, b) => Number(_isMeUser(b)) - Number(_isMeUser(a)));
    const seen = new Set();
    const uniqueUsers = [];
    for (const u of orderedForDedup) {
      const identityKey = u.supabaseId
        ? 'sb_' + u.supabaseId
        : `${u.name || ''}|${u.avatarIcon || ''}|${u.avatarColor || ''}`;
      if (!seen.has(identityKey)) {
        seen.add(identityKey);
        uniqueUsers.push(u);
      }
    }

    // 3. '내 프로필'을 항상 최상단에 고정하고, 나머지 플레이어는 레벨 내림차순 정렬
    const list = uniqueUsers.sort((a, b) => {
      const isMeA = _isMeUser(a);
      const isMeB = _isMeUser(b);
      if (isMeA && !isMeB) return -1;
      if (!isMeA && isMeB) return 1;

      const lvlA = typeof a.level === 'number' ? a.level : 1;
      const lvlB = typeof b.level === 'number' ? b.level : 1;
      return lvlB - lvlA;
    });

    if (countEl) countEl.textContent = `${list.length}명`;
    const mobCountEl = $('mob-online-users-count');
    if (mobCountEl) mobCountEl.textContent = `${list.length}명`;

    const buildOnlineUsersHtml = () => list.map((user, idx) => {
      const isMe = _isMeUser(user);

      // 내 자신은 항상 실시간 로컬 최신 프로필로 렌더링 (새로고침 시 과거 잔여 데이터 노출 방지)
      const uname = _sanitizeNickname(isMe ? myNickname : user.name, '플레이어');
      const unameColor = _sanitizeNameColor(isMe ? myNicknameColor : user.nameColor);
      const uicon = _sanitizeAvatarIcon(isMe ? myAvatarIcon : user.avatarIcon, 'ga-avatar ga-av-dog');
      const ucolor = _sanitizeHexColor(isMe ? myAvatarColor : user.avatarColor, '#38a169');
      const ulevel = _sanitizeLevel(isMe ? myLevel : user.level);
      const tierClass = _getLevelTierClass(ulevel);
      const ucard = _sanitizeProfileCard(isMe ? myProfileCard : user.profileCard);
      const cardThemeClass = _getProfileCardThemeClass(ucard);
      const uframe = _sanitizeAvatarFrame(isMe ? myAvatarFrame : user.avatarFrame);
      const frameClass = _getAvatarFrameClass(uframe);
      const activityText = _formatOnlineUserStatus(isMe ? myPayload : user);

      const cardTone = _getProfileCardTone(ucard);
      return `
        <div class="online-user-item ${cardThemeClass} ${isMe ? 'is-me' : ''}" data-card-tone="${cardTone}" data-idx="${idx}" title="${_escapeHtml(uname)}님의 전적 보기">
          <div class="user-avatar-wrap">
            <div class="user-avatar sm ${frameClass}" style="background: ${ucolor};">
              <i class="${uicon}"></i>
            </div>
            <span class="user-level-badge ${tierClass}">${ulevel}</span>
          </div>
          <div class="online-user-info">
            <span class="online-user-name ${unameColor === 'rainbow' ? 'nickname-rainbow' : ''}" style="${unameColor && unameColor !== 'rainbow' ? `color:${unameColor}; font-weight:800;` : ''}">
              ${_escapeHtml(uname)}
            </span>
            <span class="online-user-sub">${_escapeHtml(activityText)}</span>
          </div>
          <button type="button" class="btn-icon sm btn-view-stats" aria-label="${_escapeHtml(uname)} 전적 보기" title="전적 보기">
            <i class="fa-solid fa-chart-simple" aria-hidden="true"></i>
          </button>
        </div>
      `;
    }).join('');

    const htmlStr = buildOnlineUsersHtml();
    const bindOnlineClicks = (container) => {
      if (!container) return;
      container.innerHTML = htmlStr;
      container.querySelectorAll('.online-user-item').forEach(item => {
        item.addEventListener('click', (e) => {
          e.stopPropagation();
          const idx = parseInt(item.dataset.idx, 10);
          const targetUser = list[idx];
          if (!targetUser) return;

          const isMe = (myPresenceKey && targetUser.presenceKey === myPresenceKey) ||
                       (mySupabaseId && targetUser.supabaseId === mySupabaseId) ||
                       (targetUser.name === myNickname && idx === 0);

          if (isMe) {
            _openPlayerStatsModal();
          } else {
            _openPlayerStatsModal(targetUser);
          }
        });
      });
    };
    bindOnlineClicks(listEl);
    bindOnlineClicks($('mob-online-users-list'));

    if (typeof _updateFriendsBadge === 'function') {
      _updateFriendsBadge();
    }
    if (_bridge) {
      _bridge.emit('users:updated', list.map((user) => {
        const isMe = _isMeUser(user);
        const ucard = _sanitizeProfileCard(isMe ? myProfileCard : user.profileCard);
        const statsObj = isMe ? _getMyStats() : _sanitizeStatsObject(user.stats);
        let statsSummary = '전적 없음';
        if (statsObj && statsObj.total && typeof statsObj.total.plays === 'number' && statsObj.total.plays > 0) {
          const plays = statsObj.total.plays;
          const wins = statsObj.total.wins || 0;
          statsSummary = `${plays}전 ${wins}승 (${Math.round((wins / plays) * 100)}%)`;
        }
        return {
          key: user.presenceKey || user.supabaseId || '',
          name: _sanitizeNickname(isMe ? myNickname : user.name, '플레이어'),
          level: _sanitizeLevel(isMe ? myLevel : user.level),
          avatarIcon: _sanitizeAvatarIcon(isMe ? myAvatarIcon : user.avatarIcon, 'ga-avatar ga-av-dog'),
          avatarColor: _sanitizeHexColor(isMe ? myAvatarColor : user.avatarColor, '#38a169'),
          nameColor: _sanitizeNameColor(isMe ? myNicknameColor : user.nameColor),
          profileCard: ucard,
          cardTone: _getProfileCardTone(ucard),
          avatarFrame: _sanitizeAvatarFrame(isMe ? myAvatarFrame : user.avatarFrame),
          statsSummary,
          isMe
        };
      }));
    }
    const modalFriends = $('modal-friends');
    if (modalFriends && !modalFriends.classList.contains('hidden') && typeof _renderFriendsModalContent === 'function') {
      _renderFriendsModalContent();
    }
  }

  /* =====================================================================
     친구 시스템 및 실시간 방 초대 알림 (상호 승인제 & 고유 식별자 지원)
     ===================================================================== */
  let _friendsList = [];
  let _sentFriendRequests = [];
  let _receivedFriendRequests = [];
  let _currentInspectedPlayer = null;
  let _activeInviteTimeout = null;
  let _friendsSearchQuery = '';
  let _inviteCooldowns = {};

  function _loadFriendsFromStorage() {
    try {
      const raw = localStorage.getItem('arcade_friends');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) _friendsList = parsed;
      }
    } catch (_) {
      _friendsList = [];
    }
  }

  async function _saveFriendsToStorage() {
    try {
      localStorage.setItem('arcade_friends', JSON.stringify(_friendsList));
    } catch (_) {}

    _updateFriendsBadge();

    // Supabase 로그인 상태라면 클라우드 DB에도 동기화
    if (typeof AppSupabase !== 'undefined' && typeof AppSupabase.getCurrentUser === 'function') {
      const u = AppSupabase.getCurrentUser();
      if (u && typeof AppSupabase.addFriend === 'function') {
        _friendsList.forEach(f => {
          AppSupabase.addFriend(u.id, f.name, f.friendId || null).catch(() => {});
        });
      }
    }
  }

  function _loadSentFriendRequests() {
    try {
      const raw = localStorage.getItem('arcade_sent_friend_requests');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) _sentFriendRequests = parsed;
      }
    } catch (_) {
      _sentFriendRequests = [];
    }
  }

  function _saveSentFriendRequests() {
    try {
      localStorage.setItem('arcade_sent_friend_requests', JSON.stringify(_sentFriendRequests));
    } catch (_) {}
  }

  function _getMyUserKey() {
    if (typeof AppSupabase !== 'undefined' && AppSupabase.getCurrentUser && AppSupabase.getCurrentUser()) {
      return 'sb_' + AppSupabase.getCurrentUser().id;
    }
    let sessKey = null;
    try { sessKey = sessionStorage.getItem('gachi_presence_key'); } catch (_) {}
    if (sessKey) return 'pk_' + sessKey;
    const peerId = P2P.getMyId();
    if (peerId && peerId !== 'host' && peerId !== 'guest') return 'peer_' + peerId;
    let localUuid = null;
    try {
      localUuid = localStorage.getItem('gachi_client_uuid');
      if (!localUuid) {
        localUuid = 'usr_' + Date.now().toString(36) + '_' + Math.random().toString(36).substring(2, 9);
        localStorage.setItem('gachi_client_uuid', localUuid);
      }
    } catch (_) {
      localUuid = 'usr_' + Math.random().toString(36).substring(2, 9);
    }
    return localUuid;
  }

  function _getUserUniqueKey(user) {
    if (!user) return null;
    if (user.supabaseId) return 'sb_' + user.supabaseId;
    if (user.presenceKey) return 'pk_' + user.presenceKey;
    if (user.id && user.id !== 'host' && user.id !== 'guest') return 'peer_' + user.id;
    if (user.userKey) return user.userKey;
    if (user.fromKey) return user.fromKey;
    return 'nm_' + encodeURIComponent(user.name || 'player').replace(/\./g, '%2E');
  }

  function _updateFriendsBadge() {
    const badge = $('friends-online-count-badge');
    const reqCount = _receivedFriendRequests.length;
    const onlineCount = _friendsList.filter(f => 
      _lastOnlineUsers.some(u => u.name === f.name)
    ).length;

    if (badge) {
      if (reqCount > 0) {
        badge.textContent = reqCount > 99 ? '99+' : reqCount;
        badge.style.background = '#b91c1c';
        badge.style.color = '#ffffff';
        badge.classList.remove('hidden');
      } else if (onlineCount > 0) {
        badge.textContent = onlineCount > 99 ? '99+' : onlineCount;
        badge.style.background = '#047857';
        badge.style.color = '#ffffff';
        badge.classList.remove('hidden');
      } else {
        badge.classList.add('hidden');
      }
    }

    const tabBadge = $('friends-req-badge');
    if (tabBadge) {
      if (reqCount > 0) {
        tabBadge.textContent = reqCount > 99 ? '99+' : reqCount;
        tabBadge.classList.remove('hidden');
      } else {
        tabBadge.classList.add('hidden');
      }
    }
    if (_bridge) {
      const enrichedFriends = _friendsList.map((f) => {
        const onlineUser = (_lastOnlineUsers || []).find(u => u && u.name === f.name);
        const fCard = _sanitizeProfileCard((onlineUser && onlineUser.profileCard) || f.profileCard);
        const fFrame = _sanitizeAvatarFrame((onlineUser && onlineUser.avatarFrame) || f.avatarFrame);
        return {
          ...f,
          isOnline: !!onlineUser,
          statusText: _formatOnlineUserStatus(onlineUser),
          avatarIcon: _sanitizeAvatarIcon((onlineUser && onlineUser.avatarIcon) || f.avatarIcon, 'ga-avatar ga-av-dog'),
          avatarColor: _sanitizeHexColor((onlineUser && onlineUser.avatarColor) || f.avatarColor, '#38a169'),
          profileCard: fCard,
          profileCardClass: _getProfileCardThemeClass(fCard),
          profileCardTone: _getProfileCardTone(fCard),
          avatarFrame: fFrame,
          avatarFrameClass: _getAvatarFrameClass(fFrame),
          level: _sanitizeLevel((onlineUser && onlineUser.level) || f.level)
        };
      });
      const enrichedReqs = _receivedFriendRequests.map((r) => {
        const rCard = _sanitizeProfileCard(r.fromProfileCard || r.profileCard);
        const rFrame = _sanitizeAvatarFrame(r.fromAvatarFrame || r.avatarFrame);
        return {
          ...r,
          fromProfileCardClass: _getProfileCardThemeClass(rCard),
          fromProfileCardTone: _getProfileCardTone(rCard),
          fromAvatarFrameClass: _getAvatarFrameClass(rFrame)
        };
      });
      _bridge.emit('friends:updated', {
        friends: enrichedFriends,
        requests: enrichedReqs,
        onlineCount
      });
    }
  }

  function _openFriendsModal(initialTab = 'list') {
    const modal = $('modal-friends');
    if (!modal) return;

    try {
      _switchFriendsTab(initialTab);
    } catch (err) {
      console.warn('[Friends] 친구 모달 렌더링 오류:', err);
    }
    modal.classList.remove('hidden');
  }

  function _closeFriendsModal() {
    const modal = $('modal-friends');
    if (modal) modal.classList.add('hidden');
  }

  function _switchFriendsTab(tabName) {
    document.querySelectorAll('.friends-tab-btn').forEach(b => {
      b.classList.toggle('active', b.dataset.tab === tabName);
    });
    const paneList = $('pane-friends-list');
    const paneReqs = $('pane-friends-requests');
    if (paneList) paneList.classList.toggle('active', tabName === 'list');
    if (paneReqs) paneReqs.classList.toggle('active', tabName === 'requests');
    _renderFriendsModalContent();
    if (typeof Sound !== 'undefined' && Sound.playClick) Sound.playClick();
  }

  function _renderFriendsModalContent() {
    const countText = $('friends-count-text');
    if (countText) countText.textContent = _friendsList.length;

    _updateFriendsBadge();

    // 1. 내 친구 목록 렌더링
    const listWrap = $('friends-items-list');
    if (listWrap) {
      let validFriends = (_friendsList || []).filter(f => f && f.name);

      // 🔍 실시간 검색어 필터링
      if (_friendsSearchQuery && _friendsSearchQuery.trim()) {
        const q = _friendsSearchQuery.trim().toLowerCase();
        validFriends = validFriends.filter(f => f.name.toLowerCase().includes(q));
      }

      // 🌟 온라인 친구 우선 정렬 (접속 중 -> 오프라인 순, 동일 상태 시 가나다순)
      validFriends.sort((a, b) => {
        const aOnline = (_lastOnlineUsers || []).some(u => u && u.name === a.name);
        const bOnline = (_lastOnlineUsers || []).some(u => u && u.name === b.name);
        if (aOnline !== bOnline) return aOnline ? -1 : 1;
        return a.name.localeCompare(b.name, 'ko');
      });

      if (validFriends.length === 0) {
        if (_friendsSearchQuery && _friendsSearchQuery.trim()) {
          listWrap.innerHTML = `
            <div class="friends-empty-state">
              <i class="fa-solid fa-magnifying-glass"></i>
              <p>'${_escapeHtml(_friendsSearchQuery)}' 검색 결과가 없습니다.</p>
            </div>
          `;
        } else {
          listWrap.innerHTML = `
            <div class="friends-empty-state">
              <i class="fa-solid fa-user-group"></i>
              <p>아직 등록된 친구가 없습니다.<br>플레이어의 <strong>프로필</strong>을 눌러 친구 신청을 보내보세요!</p>
            </div>
          `;
        }
      } else {
        const isInRoom = !!(currentRoomCode && screens.room && screens.room.classList.contains('active'));

        listWrap.innerHTML = validFriends.map((friend, idx) => {
          const onlineUser = (_lastOnlineUsers || []).find(u => u && u.name === friend.name);
          const isOnline = !!onlineUser;
          const statusText = _formatOnlineUserStatus(onlineUser);
          const avatarIcon = _sanitizeAvatarIcon((onlineUser && onlineUser.avatarIcon) || friend.avatarIcon, 'ga-avatar ga-av-dog');
          const avatarColor = _sanitizeHexColor((onlineUser && onlineUser.avatarColor) || friend.avatarColor, '#38a169');
          const level = _sanitizeLevel((onlineUser && onlineUser.level) || friend.level);
          const nameColor = _sanitizeNameColor((onlineUser && onlineUser.nameColor) || friend.nameColor);
          const fCard = _sanitizeProfileCard((onlineUser && onlineUser.profileCard) || friend.profileCard);
          const fCardCls = _getProfileCardThemeClass(fCard);
          const fCardTone = _getProfileCardTone(fCard);
          const fFrame = _sanitizeAvatarFrame((onlineUser && onlineUser.avatarFrame) || friend.avatarFrame);
          const fFrameCls = _getAvatarFrameClass(fFrame);

          return `
            <div class="friends-item ${fCardCls}" data-card-tone="${fCardTone}" data-idx="${idx}">
              <div class="friends-avatar-box">
                <div class="friends-avatar ${fFrameCls}" style="background:${avatarColor};">
                  <i class="${avatarIcon}"></i>
                </div>
                <span class="friends-status-dot ${isOnline ? 'online' : ''}"></span>
              </div>
              <div class="friends-info-box">
                <div class="friends-name-row">
                  <span class="friends-name ${nameColor === 'rainbow' ? 'nickname-rainbow' : ''}" style="${nameColor && nameColor !== 'rainbow' ? `color:${nameColor} !important;` : ''}">${_escapeHtml(friend.name)}</span>
                  <span class="friends-level-pill ${_getLevelTierClass(level)}">Lv.${level}</span>
                </div>
                <div class="friends-status-text ${isOnline ? 'online' : ''}">
                  <i class="fa-solid ${isOnline ? 'fa-circle-check' : 'fa-circle'}"></i>
                  <span>${_escapeHtml(statusText)}</span>
                </div>
              </div>
              <div class="friends-btn-actions">
                ${isInRoom && isOnline ? `
                  <button type="button" class="btn btn-primary btn-sm friends-action-btn btn-invite-friend" data-name="${_escapeHtml(friend.name)}">
                    <i class="fa-solid fa-paper-plane"></i> 초대
                  </button>
                ` : ''}
                <button type="button" class="friends-delete-btn btn-remove-friend" data-name="${_escapeHtml(friend.name)}" title="친구 삭제">
                  <i class="fa-solid fa-trash-can"></i>
                </button>
              </div>
            </div>
          `;
        }).join('');

        // 초대 버튼 이벤트
        listWrap.querySelectorAll('.btn-invite-friend').forEach(btn => {
          btn.addEventListener('click', (e) => {
            e.stopPropagation();
            _inviteFriendToRoom(btn.dataset.name);
          });
        });

        // 삭제 버튼 이벤트
        listWrap.querySelectorAll('.btn-remove-friend').forEach(btn => {
          btn.addEventListener('click', async (e) => {
            e.stopPropagation();
            const targetName = btn.dataset.name;
            const ok = await showConfirmDialog({
              title: '친구 삭제',
              message: `'${targetName}'님을 친구 목록에서 삭제하시겠습니까?`,
              confirmText: '삭제',
              cancelText: '취소',
              icon: 'fa-solid fa-user-xmark',
              isDanger: true
            });
            if (ok) {
              _removeFriend(targetName);
            }
          });
        });
      }
    }

    // 2. 받은 신청 목록 렌더링
    const reqWrap = $('friends-requests-list');
    if (reqWrap) {
      const validReqs = (_receivedFriendRequests || []).filter(r => r && r.fromName);
      if (validReqs.length === 0) {
        reqWrap.innerHTML = `
          <div class="friends-empty-state">
            <i class="fa-solid fa-envelope-open"></i>
            <p>새로운 친구 신청이 없습니다.</p>
          </div>
        `;
      } else {
        reqWrap.innerHTML = validReqs.map(req => {
          const safeFromKey = _escapeHtml(req.fromKey);
          const safeAvatarBg = _sanitizeHexColor(req.fromAvatarColor, '#38a169');
          const safeAvatarIcon = _sanitizeAvatarIcon(req.fromAvatarIcon, 'fa-solid fa-user');
          const safeNameColor = _sanitizeNameColor(req.fromNameColor);
          const safeLevel = _sanitizeLevel(req.fromLevel);
          const rCard = _sanitizeProfileCard(req.fromProfileCard || req.profileCard);
          const rCardCls = _getProfileCardThemeClass(rCard);
          const rCardTone = _getProfileCardTone(rCard);
          const rFrame = _sanitizeAvatarFrame(req.fromAvatarFrame || req.avatarFrame);
          const rFrameCls = _getAvatarFrameClass(rFrame);
          return `
          <div class="friends-request-item ${rCardCls}" data-card-tone="${rCardTone}" data-from-key="${safeFromKey}">
            <div class="friends-avatar-box">
              <div class="friends-avatar ${rFrameCls}" style="background:${safeAvatarBg};">
                <i class="${safeAvatarIcon}"></i>
              </div>
            </div>
            <div class="friends-info-box">
              <div class="friends-name-row">
                <span class="friends-name ${safeNameColor === 'rainbow' ? 'nickname-rainbow' : ''}" style="${safeNameColor && safeNameColor !== 'rainbow' ? `color:${safeNameColor} !important;` : ''}">${_escapeHtml(req.fromName)}</span>
                <span class="friends-level-pill ${_getLevelTierClass(safeLevel)}">Lv.${safeLevel}</span>
              </div>
              <div class="friends-status-text">
                <span>친구 신청이 도착했습니다</span>
              </div>
            </div>
            <div class="friends-request-actions">
              <button type="button" class="btn btn-success btn-sm btn-friend-accept" data-from-key="${safeFromKey}">
                <i class="fa-solid fa-check"></i> 수락
              </button>
              <button type="button" class="btn btn-outline btn-sm btn-friend-reject" data-from-key="${safeFromKey}">
                <i class="fa-solid fa-xmark"></i> 거절
              </button>
            </div>
          </div>
        `;
        }).join('');

        reqWrap.querySelectorAll('.btn-friend-accept').forEach(btn => {
          btn.addEventListener('click', (e) => {
            e.stopPropagation();
            const fromKey = btn.dataset.fromKey;
            const req = _receivedFriendRequests.find(r => r.fromKey === fromKey);
            if (req) _acceptFriendRequest(req);
          });
        });

        reqWrap.querySelectorAll('.btn-friend-reject').forEach(btn => {
          btn.addEventListener('click', (e) => {
            e.stopPropagation();
            const fromKey = btn.dataset.fromKey;
            const req = _receivedFriendRequests.find(r => r.fromKey === fromKey);
            if (req) _rejectFriendRequest(req);
          });
        });
      }
    }
  }

  /**
   * 친구 신청 발송 (전적 모달 등에서 호출)
   */
  async function _sendFriendRequest(targetUser) {
    if (!targetUser || !targetUser.name) return;
    const cleanName = targetUser.name.trim();

    if (cleanName === myNickname) {
      showToast('자기 자신에게는 친구 신청을 보낼 수 없습니다.', 'warn');
      return;
    }

    const targetKey = _getUserUniqueKey(targetUser);

    if (_friendsList.some(f => f.name === cleanName || (f.friendKey && f.friendKey === targetKey))) {
      showToast(`'${cleanName}'님은 이미 친구입니다.`, 'info');
      return;
    }

    if (_sentFriendRequests.includes(targetKey) || _sentFriendRequests.includes(cleanName)) {
      showToast(`'${cleanName}'님에게 이미 친구 신청을 보냈습니다.`, 'info');
      return;
    }

    const myKey = _getMyUserKey();
    let mySupabaseId = null;
    if (typeof AppSupabase !== 'undefined' && AppSupabase.getCurrentUser && AppSupabase.getCurrentUser()) {
      mySupabaseId = AppSupabase.getCurrentUser().id;
    }

    const reqPayload = {
      fromKey: myKey,
      fromName: myNickname || '플레이어',
      fromAvatarIcon: myAvatarIcon || 'fa-solid fa-user',
      fromAvatarColor: myAvatarColor || '#38a169',
      fromLevel: myLevel || 1,
      fromProfileCard: myProfileCard || 'default',
      fromAvatarFrame: myAvatarFrame || 'default',
      fromNameColor: myNicknameColor || null,
      fromSupabaseId: mySupabaseId,
      targetKey: targetKey,
      targetName: cleanName,
      timestamp: Date.now()
    };

    if (window.FirebaseLobby && typeof window.FirebaseLobby.sendFriendRequest === 'function') {
      const ok = await window.FirebaseLobby.sendFriendRequest(targetKey, cleanName, reqPayload);
      if (ok) {
        if (!_sentFriendRequests.includes(targetKey)) _sentFriendRequests.push(targetKey);
        if (!_sentFriendRequests.includes(cleanName)) _sentFriendRequests.push(cleanName);
        if (targetUser.supabaseId && !_sentFriendRequests.includes('sb_' + targetUser.supabaseId)) {
          _sentFriendRequests.push('sb_' + targetUser.supabaseId);
        }
        _saveSentFriendRequests();

        showToast(`'${cleanName}'님에게 친구 신청을 보냈습니다.`, 'success');
        _updateStatsModalFriendBtn(targetUser);
      } else {
        showToast('친구 신청 전송에 실패했습니다. 네트워크 상태를 확인해주세요.', 'error');
      }
    } else {
      showToast('Firebase 연결 상태를 확인해주세요.', 'warn');
    }
  }

  /**
   * 친구 신청 수락
   */
  async function _acceptFriendRequest(req) {
    if (!req) return;

    // 내 친구 목록에 추가
    if (!_friendsList.some(f => f.name === req.fromName || (f.friendKey && f.friendKey === req.fromKey))) {
      _friendsList.unshift({
        name: req.fromName,
        avatarIcon: req.fromAvatarIcon || 'fa-solid fa-user',
        avatarColor: req.fromAvatarColor || '#38a169',
        level: req.fromLevel || 1,
        profileCard: req.fromProfileCard || 'default',
        avatarFrame: req.fromAvatarFrame || 'default',
        nameColor: req.fromNameColor || '',
        friendId: req.fromSupabaseId || null,
        friendKey: req.fromKey || null,
        addedAt: Date.now()
      });
      _saveFriendsToStorage();
    }

    // 상대방에게 수락 알림 전송
    if (window.FirebaseLobby && typeof window.FirebaseLobby.sendFriendAccept === 'function') {
      let mySupabaseId = null;
      if (typeof AppSupabase !== 'undefined' && AppSupabase.getCurrentUser && AppSupabase.getCurrentUser()) {
        mySupabaseId = AppSupabase.getCurrentUser().id;
      }
      await window.FirebaseLobby.sendFriendAccept(req.fromKey, req.fromName, {
        fromKey: _getMyUserKey(),
        fromName: myNickname || '플레이어',
        fromAvatarIcon: myAvatarIcon || 'fa-solid fa-user',
        fromAvatarColor: myAvatarColor || '#38a169',
        fromLevel: myLevel || 1,
        fromProfileCard: myProfileCard || 'default',
        fromNameColor: myNicknameColor || null,
        fromSupabaseId: mySupabaseId,
        timestamp: Date.now()
      });
    }

    // Firebase 및 로컬에서 신청 제거
    if (window.FirebaseLobby && typeof window.FirebaseLobby.removeFriendRequest === 'function') {
      await window.FirebaseLobby.removeFriendRequest(_getMyUserKey(), myNickname, req.fromKey);
    }
    _receivedFriendRequests = _receivedFriendRequests.filter(r => r.fromKey !== req.fromKey);

    showToast(`'${req.fromName}'님의 친구 신청을 수락했습니다. 이제 친구입니다.`, 'success');
    _renderFriendsModalContent();

    if (_currentInspectedPlayer && _currentInspectedPlayer.name === req.fromName) {
      _updateStatsModalFriendBtn(_currentInspectedPlayer);
    }
  }

  /**
   * 친구 신청 거절
   */
  async function _rejectFriendRequest(req) {
    if (!req) return;

    if (window.FirebaseLobby && typeof window.FirebaseLobby.removeFriendRequest === 'function') {
      await window.FirebaseLobby.removeFriendRequest(_getMyUserKey(), myNickname, req.fromKey);
    }
    _receivedFriendRequests = _receivedFriendRequests.filter(r => r.fromKey !== req.fromKey);

    showToast(`'${req.fromName}'님의 친구 신청을 거절했습니다.`, 'info');
    _renderFriendsModalContent();
  }

  function _removeFriend(name) {
    const targetFriend = _friendsList.find(f => f.name === name);
    const targetKey = targetFriend?.friendKey || _getUserUniqueKey({ name });

    _friendsList = _friendsList.filter(f => f.name !== name);
    _saveFriendsToStorage();

    // 🌐 상대방에게 양방향 삭제 알림 전송 (상대방도 발신자 검증 후 삭제 처리)
    if (window.FirebaseLobby && typeof window.FirebaseLobby.sendFriendRemoval === 'function') {
      let mySupabaseId = null;
      if (typeof AppSupabase !== 'undefined' && typeof AppSupabase.getCurrentUser === 'function' && AppSupabase.getCurrentUser()) {
        mySupabaseId = AppSupabase.getCurrentUser().id;
      }
      window.FirebaseLobby.sendFriendRemoval(targetKey, name, {
        fromKey: _getMyUserKey(),
        fromName: myNickname || '플레이어',
        fromSupabaseId: mySupabaseId,
        timestamp: Date.now()
      });
    }

    if (typeof AppSupabase !== 'undefined' && typeof AppSupabase.getCurrentUser === 'function') {
      const u = AppSupabase.getCurrentUser();
      if (u && typeof AppSupabase.removeFriend === 'function') {
        AppSupabase.removeFriend(u.id, name).catch(() => {});
      }
    }

    showToast(`'${name}'님을 친구 목록에서 삭제했습니다.`, 'info');
    _renderFriendsModalContent();

    if (_currentInspectedPlayer && _currentInspectedPlayer.name === name) {
      _updateStatsModalFriendBtn(_currentInspectedPlayer);
    }
  }

  function _inviteFriendToRoom(friendName) {
    if (!currentRoomCode || !screens.room || !screens.room.classList.contains('active')) {
      showToast('대기실에 입장한 상태에서만 친구를 초대할 수 있습니다.', 'warn');
      return;
    }

    const now = Date.now();
    if (_inviteCooldowns[friendName] && (now - _inviteCooldowns[friendName] < 10000)) {
      const remain = Math.ceil((10000 - (now - _inviteCooldowns[friendName])) / 1000);
      showToast(`잠시 후 다시 초대해주세요. (${remain}초 남음)`, 'info');
      return;
    }

    const payload = {
      fromName: myNickname || '플레이어',
      fromAvatarIcon: myAvatarIcon || 'fa-solid fa-user',
      fromAvatarColor: myAvatarColor || '#38a169',
      fromLevel: myLevel || 1,
      fromProfileCard: myProfileCard || 'default',
      fromAvatarFrame: myAvatarFrame || 'default',
      fromNameColor: myNicknameColor || null,
      roomCode: currentRoomCode,
      gameName: (GAMES[selectedGameKey] ? GAMES[selectedGameKey].title : '게임')
    };

    if (window.FirebaseLobby && typeof window.FirebaseLobby.sendRoomInvite === 'function') {
      _inviteCooldowns[friendName] = now;
      window.FirebaseLobby.sendRoomInvite(friendName, payload).then(ok => {
        if (ok) {
          showToast(`'${friendName}'님에게 방 초대를 보냈습니다.`, 'success');
        } else {
          showToast('초대장 전송에 실패했습니다.', 'error');
        }
      });
    } else {
      showToast('Firebase 연결 상태를 확인해주세요.', 'warn');
    }
  }

  function _handleReceivedRoomInvite(invite) {
    if (localStorage.getItem('arcade_dnd_mode') === 'true') return; // 초대 방해금지 모드
    if (!invite || !invite.roomCode) return;
    if (invite.fromName === myNickname) return;
    if (currentRoomCode && currentRoomCode === invite.roomCode) return;

    const safeInviteCode = String((invite && invite.roomCode) || '').trim();
    if (!/^\d{4}$/.test(safeInviteCode)) return;

    const popup = $('room-invite-popup');
    if (!popup) return;

    // 팝업 내용 채우기 (프로필 카드 + 테두리 적용)
    const invCard = _sanitizeProfileCard(invite.fromProfileCard);
    _applyProfileCardTheme(popup, invCard);
    const invFrameCls = _getAvatarFrameClass(_sanitizeAvatarFrame(invite.fromAvatarFrame));
    const avEl = $('rip-avatar');
    if (avEl) {
      avEl.className = `user-avatar ${invFrameCls}`.trim();
      avEl.style.background = _sanitizeHexColor(invite.fromAvatarColor, '#38a169');
      avEl.innerHTML = `<i class="${_sanitizeAvatarIcon(invite.fromAvatarIcon, 'fa-solid fa-user')}"></i>`;
    }
    const lvlEl = $('rip-level');
    if (lvlEl) {
      const fLvl = _sanitizeLevel(invite.fromLevel);
      lvlEl.textContent = fLvl;
      lvlEl.className = `rip-level ${_getLevelTierClass(fLvl)}`;
    }
    const safeFromName = _sanitizeNickname(invite.fromName, '친구');
    const invNameColor = _sanitizeNameColor(invite.fromNameColor);
    const nameEl = $('rip-sender-name');
    if (nameEl) {
      nameEl.textContent = safeFromName;
      nameEl.classList.toggle('nickname-rainbow', invNameColor === 'rainbow');
      nameEl.style.color = invNameColor && invNameColor !== 'rainbow' ? invNameColor : '';
    }
    const gameEl = $('rip-game-name');
    if (gameEl) gameEl.textContent = _sanitizeNickname(invite.gameName, '게임') || '게임';
    const codeEl = $('rip-room-code');
    if (codeEl) codeEl.textContent = safeInviteCode;

    // V2: 방 초대 알림음 (notice)
    if (typeof Sound !== 'undefined' && typeof Sound.playEvent === 'function') {
      try { Sound.playEvent('chat.invite'); } catch (_) {}
    }

    // 버튼 바인딩
    const acceptBtn = $('rip-btn-accept');
    if (acceptBtn) {
      acceptBtn.onclick = () => {
        _hideRoomInvitePopup();
        if (window.FirebaseLobby && typeof window.FirebaseLobby.removeRoomInvite === 'function') {
          window.FirebaseLobby.removeRoomInvite(myNickname);
        }
        showToast(`${safeFromName}님의 방(${safeInviteCode})으로 입장합니다.`, 'info');
        _startJoinRoom(safeInviteCode);
      };
    }

    const declineBtn = $('rip-btn-decline');
    if (declineBtn) {
      declineBtn.onclick = () => {
        _hideRoomInvitePopup();
        if (window.FirebaseLobby && typeof window.FirebaseLobby.removeRoomInvite === 'function') {
          window.FirebaseLobby.removeRoomInvite(myNickname);
        }
        showToast('초대를 거절했습니다.', 'info');
      };
    }

    popup.classList.remove('hidden');

    if (_activeInviteTimeout) clearTimeout(_activeInviteTimeout);
    _activeInviteTimeout = setTimeout(() => {
      _hideRoomInvitePopup();
    }, 15000);
  }

  function _hideRoomInvitePopup() {
    const popup = $('room-invite-popup');
    if (popup) popup.classList.add('hidden');
    if (_activeInviteTimeout) {
      clearTimeout(_activeInviteTimeout);
      _activeInviteTimeout = null;
    }
  }

  function _initFriendsSystem() {
    _loadFriendsFromStorage();
    _loadSentFriendRequests();

    // Supabase 사용자라면 DB 친구 목록도 비동기 로드하여 병합 (USER_UPDATED/TOKEN_REFRESHED 재호출 방지)
    let _loadedFriendsUserId = null;
    if (typeof AppSupabase !== 'undefined' && typeof AppSupabase.onAuthStateChange === 'function') {
      AppSupabase.onAuthStateChange(async (event, session, user) => {
        if (event === 'SIGNED_OUT') {
          _loadedFriendsUserId = null;
          return;
        }
        if (event !== 'SIGNED_IN' && event !== 'INITIAL_SESSION') return;
        if (!user || !user.id || _loadedFriendsUserId === user.id) return;
        if (typeof AppSupabase.getFriends === 'function') {
          _loadedFriendsUserId = user.id;
          try {
            const dbFriends = await AppSupabase.getFriends(user.id);
            if (Array.isArray(dbFriends)) {
              dbFriends.forEach(df => {
                if (!_friendsList.some(f => f.name === df.friend_name)) {
                  _friendsList.push({
                    name: df.friend_name,
                    avatarIcon: 'fa-solid fa-user',
                    avatarColor: '#38a169',
                    level: 1,
                    friendId: df.friend_id || null,
                    addedAt: Date.now()
                  });
                }
              });
              _saveFriendsToStorage();
            }
          } catch (err) {
            _loadedFriendsUserId = null;
            console.warn('[Friends] DB 친구 목록 조회 실패:', err);
          }
        }
      });
    }

    // 로비 상단 친구 버튼 클릭
    const btnOpen = $('btn-open-friends');
    if (btnOpen) {
      btnOpen.addEventListener('click', () => _openFriendsModal('list'));
    }

    // 모달 닫기 버튼
    const btnClose = $('btn-close-friends');
    if (btnClose) {
      btnClose.addEventListener('click', _closeFriendsModal);
    }
    const modalFriends = $('modal-friends');
    if (modalFriends) {
      modalFriends.addEventListener('click', (e) => {
        if (e.target === modalFriends) _closeFriendsModal();
      });
    }

    // 탭 전환
    const tabList = $('tab-friends-list');
    if (tabList) tabList.addEventListener('click', () => _switchFriendsTab('list'));
    const tabReqs = $('tab-friends-requests');
    if (tabReqs) tabReqs.addEventListener('click', () => _switchFriendsTab('requests'));

    // 친구 검색창 이벤트
    const searchInput = $('input-search-friends');
    const clearBtn = $('btn-clear-friend-search');
    if (searchInput) {
      searchInput.addEventListener('input', (e) => {
        _friendsSearchQuery = e.target.value;
        if (clearBtn) clearBtn.classList.toggle('hidden', !_friendsSearchQuery);
        _renderFriendsModalContent();
      });
    }
    if (clearBtn) {
      clearBtn.addEventListener('click', () => {
        if (searchInput) searchInput.value = '';
        _friendsSearchQuery = '';
        clearBtn.classList.add('hidden');
        _renderFriendsModalContent();
        if (searchInput) searchInput.focus();
      });
    }

    if (window.FirebaseLobby && typeof window.FirebaseLobby.onRoomInvite === 'function') {
      _resubscribeFirebaseFriendListeners();
    } else {
      window.addEventListener('firebase-ready', () => {
        _resubscribeFirebaseFriendListeners();
      }, { once: true });
    }
  }

  let _firebaseFriendListenerUnsubs = [];

  function _clearFirebaseFriendListeners() {
    const prev = _firebaseFriendListenerUnsubs;
    _firebaseFriendListenerUnsubs = [];
    prev.forEach((unsub) => {
      if (typeof unsub === 'function') {
        try { unsub(); } catch (err) { console.warn('[Friends] Firebase 리스너 해제 실패:', err); }
      }
    });
  }

  /**
   * 닉네임 변경·로그인·로그아웃 시 기존 Firebase 초대/친구 리스너를 모두 끊고 최신 키/닉네임으로 재구독
   */
  function _resubscribeFirebaseFriendListeners() {
    _clearFirebaseFriendListeners();
    if (!window.FirebaseLobby) return;

    const myKey = _getMyUserKey();
    const currentNick = String(myNickname || '').trim();

    // 1) 방 초대 리스너
    if (typeof window.FirebaseLobby.onRoomInvite === 'function' && currentNick) {
      const unsubInvite = window.FirebaseLobby.onRoomInvite(currentNick, (inviteData) => {
        if (inviteData) {
          _handleReceivedRoomInvite(inviteData);
        }
      });
      if (typeof unsubInvite === 'function') _firebaseFriendListenerUnsubs.push(unsubInvite);
    }

    // 2) 친구 신청 수신 리스너
    if (typeof window.FirebaseLobby.onFriendRequests === 'function') {
      const unsubReqs = window.FirebaseLobby.onFriendRequests(myKey, currentNick, (requests) => {
        const prevCount = _receivedFriendRequests.length;
        _receivedFriendRequests = requests || [];
        _updateFriendsBadge();

        // 새 신청이 들어온 경우 알림
        if (_receivedFriendRequests.length > prevCount) {
          const latest = _receivedFriendRequests[_receivedFriendRequests.length - 1];
          if (latest && latest.fromName) {
            if (typeof Sound !== 'undefined' && typeof Sound.playEvent === 'function') {
              try { Sound.playEvent('chat.friend'); } catch (err) { console.warn('[Friends] playEvent warn:', err); }
            }
            showToast(`'${latest.fromName}'님으로부터 친구 신청이 도착했습니다.`, 'info');
          }
        }

        const paneReqs = $('pane-friends-requests');
        if (paneReqs && paneReqs.classList.contains('active')) {
          _renderFriendsModalContent();
        }
      });
      if (typeof unsubReqs === 'function') _firebaseFriendListenerUnsubs.push(unsubReqs);
    }

    // 3) 친구 수락 수신 리스너 (내가 실제로 보낸 신청 목록과 대조 후에만 등록)
    if (typeof window.FirebaseLobby.onFriendAccepts === 'function') {
      const unsubAccepts = window.FirebaseLobby.onFriendAccepts(myKey, currentNick, (acceptData) => {
        if (!acceptData || !acceptData.fromName) return;
        const friendKey = acceptData.fromKey ? String(acceptData.fromKey) : '';
        const friendName = String(acceptData.fromName).trim();
        const sbKey = acceptData.fromSupabaseId ? ('sb_' + String(acceptData.fromSupabaseId)) : '';

        const didISendRequest = (friendKey && _sentFriendRequests.includes(friendKey))
          || (friendName && _sentFriendRequests.includes(friendName))
          || (sbKey && _sentFriendRequests.includes(sbKey));

        if (!didISendRequest) {
          console.warn('[Friends] 보낸 신청 내역이 없는 친구 수락 알림 차단:', friendName, friendKey);
          if (typeof window.FirebaseLobby.removeFriendAccept === 'function') {
            window.FirebaseLobby.removeFriendAccept(_getMyUserKey(), myNickname, friendKey);
          }
          return;
        }

        // 보낸 신청 기록에서 제거
        _sentFriendRequests = _sentFriendRequests.filter(k => k !== friendKey && k !== friendName && (!sbKey || k !== sbKey));
        _saveSentFriendRequests();

        // 내 친구 목록에 추가
        if (!_friendsList.some(f => f.name === friendName || (f.friendKey && friendKey && f.friendKey === friendKey))) {
          _friendsList.unshift({
            name: friendName,
            avatarIcon: acceptData.fromAvatarIcon || 'fa-solid fa-user',
            avatarColor: acceptData.fromAvatarColor || '#38a169',
            level: acceptData.fromLevel || 1,
            profileCard: acceptData.fromProfileCard || 'default',
            nameColor: acceptData.fromNameColor || '',
            friendId: acceptData.fromSupabaseId || null,
            friendKey: friendKey || null,
            addedAt: Date.now()
          });
          _saveFriendsToStorage();

          if (typeof Sound !== 'undefined' && typeof Sound.playWinSound === 'function') {
            try { Sound.playWinSound(); } catch (err) { console.warn('[Friends] playWinSound warn:', err); }
          }
          showToast(`'${friendName}'님이 친구 신청을 수락했습니다. 이제 친구입니다.`, 'success');
          _renderFriendsModalContent();

          if (_currentInspectedPlayer && _currentInspectedPlayer.name === friendName) {
            _updateStatsModalFriendBtn(_currentInspectedPlayer);
          }
        }

        // 통보 데이터 정리
        if (typeof window.FirebaseLobby.removeFriendAccept === 'function') {
          window.FirebaseLobby.removeFriendAccept(_getMyUserKey(), myNickname, friendKey);
        }
      });
      if (typeof unsubAccepts === 'function') _firebaseFriendListenerUnsubs.push(unsubAccepts);
    }

    // 4) 친구 삭제 수신 리스너 (발신자 키/ID가 저장된 친구 정보와 일치할 때만 삭제)
    if (typeof window.FirebaseLobby.onFriendRemovals === 'function') {
      const unsubRemovals = window.FirebaseLobby.onFriendRemovals(myKey, currentNick, (removalData) => {
        if (!removalData || (!removalData.fromName && !removalData.fromKey)) return;
        const friendKey = removalData.fromKey ? String(removalData.fromKey) : '';
        const friendName = removalData.fromName ? String(removalData.fromName).trim() : '';
        const senderSbId = removalData.fromSupabaseId ? String(removalData.fromSupabaseId) : '';

        const matchedFriend = _friendsList.find(f => {
          if (!f) return false;
          const hasStoredKey = !!(f.friendKey && String(f.friendKey).trim());
          const hasStoredId = !!(f.friendId && String(f.friendId).trim());
          if (hasStoredKey || hasStoredId) {
            const keyMatch = hasStoredKey && friendKey && String(f.friendKey) === friendKey;
            const idMatch = hasStoredId && senderSbId && String(f.friendId) === senderSbId;
            return keyMatch || idMatch;
          }
          return !!(friendKey && friendName && f.name === friendName);
        });

        if (matchedFriend) {
          _friendsList = _friendsList.filter(f => f !== matchedFriend);
          _saveFriendsToStorage();
          _renderFriendsModalContent();

          if (_currentInspectedPlayer && _currentInspectedPlayer.name === matchedFriend.name) {
            _updateStatsModalFriendBtn(_currentInspectedPlayer);
          }
        } else {
          console.warn('[Friends] 발신자 불일치 친구 삭제 알림 차단:', friendName, friendKey);
        }

        // 통보 데이터 정리
        if (typeof window.FirebaseLobby.removeFriendRemoval === 'function') {
          window.FirebaseLobby.removeFriendRemoval(_getMyUserKey(), myNickname, friendKey);
        }
      });
      if (typeof unsubRemovals === 'function') _firebaseFriendListenerUnsubs.push(unsubRemovals);
    }
  }

  /**
   * 보낸 친구 신청 취소
   */
  async function _cancelFriendRequest(targetUser) {
    if (!targetUser || !targetUser.name) return;
    const cleanName = targetUser.name.trim();
    const targetKey = _getUserUniqueKey(targetUser);
    const myKey = _getMyUserKey();

    if (window.FirebaseLobby && typeof window.FirebaseLobby.cancelFriendRequest === 'function') {
      await window.FirebaseLobby.cancelFriendRequest(targetKey, cleanName, myKey);
    }

    _sentFriendRequests = _sentFriendRequests.filter(k => k !== targetKey && k !== cleanName);
    _saveSentFriendRequests();

    showToast(`'${cleanName}'님에게 보낸 친구 신청을 취소했습니다.`, 'info');
    _updateStatsModalFriendBtn(targetUser);
  }

  /* ── 💬 로비 전체 실시간 채팅방 ── */
  function _initLobbyChat() {
    const form = $('lobby-chat-form');
    const input = $('lobby-chat-input');
    const messagesContainer = $('lobby-chat-messages');
    if (!form || !input || !messagesContainer) return;

    if (typeof AppSupabase !== 'undefined' && typeof AppSupabase.initLobbyChat === 'function') {
      AppSupabase.initLobbyChat((msg) => {
        _appendLobbyChatMessage(msg, false);
      });
    }

    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const rawText = input.value ? input.value.trim() : '';
      if (!rawText) return;

      const text = rawText.slice(0, 80);
      input.value = '';

      let myKey = null;
      try { myKey = sessionStorage.getItem('gachi_presence_key'); } catch (_) {}
      if (!myKey) myKey = 'usr_' + Math.random().toString(36).substring(2, 8);

      const msgPayload = {
        id: 'lchat_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7),
        name: myNickname || '플레이어',
        nameColor: myNicknameColor || null,
        avatarIcon: _normalizeAvatarIcon(myAvatarIcon) || 'ga-avatar ga-av-dog',
        avatarColor: myAvatarColor || '#38a169',
        avatarFrame: myAvatarFrame || 'default',
        chatBubble: myChatBubble || 'default',
        level: myLevel || 1,
        text: text,
        senderKey: myKey,
        timestamp: Date.now()
      };

      // 보낸 즉시 로컬 화면에 표시
      _appendLobbyChatMessage(msgPayload, true);

      // 모바일 채팅 뱃지 해제
      const badge = $('lobby-mobile-chat-badge');
      if (badge) badge.classList.add('hidden');

      // Supabase Broadcast로 접속 중인 모든 사용자에게 전송
      if (typeof AppSupabase !== 'undefined' && typeof AppSupabase.sendLobbyChatMessage === 'function') {
        AppSupabase.sendLobbyChatMessage(msgPayload);
      }
    });

    // ── 📱 모바일 로비 채팅 팝업 바텀시트 제어 ──
    function _closeLobbyMobileChat() {
      if (_backHistoryIfModal('lobby_chat')) return;
      const chatCard = $('lobby-chat-card');
      const backdrop = $('lobby-mobile-chat-backdrop');
      if (chatCard) chatCard.classList.remove('mobile-open');
      if (backdrop) backdrop.classList.add('hidden');
    }

    if ($('btn-close-lobby-mobile-chat')) $('btn-close-lobby-mobile-chat').addEventListener('click', _closeLobbyMobileChat);
    if ($('lobby-mobile-chat-backdrop')) $('lobby-mobile-chat-backdrop').addEventListener('click', _closeLobbyMobileChat);
  }

  function _appendLobbyChatMessage(msg, isLocal) {
    const box = $('lobby-chat-messages');
    if (!box || !msg || !msg.text) return;

    // 첫 메시지 전송 시 환영 메시지 안내 제거
    const welcomeEl = box.querySelector('.lobby-chat-welcome');
    if (welcomeEl) {
      welcomeEl.remove();
    }

    let myKey = null;
    try { myKey = sessionStorage.getItem('gachi_presence_key'); } catch (_) {}
    const isMe = isLocal || (myKey && msg.senderKey === myKey);

    // 모바일에서 채팅창이 닫혀 있을 때 새 메시지 뱃지 표시
    if (window.innerWidth <= 960 && !isMe) {
      const chatCard = $('lobby-chat-card');
      if (chatCard && !chatCard.classList.contains('is-open') && !chatCard.classList.contains('mobile-open')) {
        const badge = $('lobby-mobile-chat-badge');
        if (badge) badge.classList.remove('hidden');
      }
    }

    const uname = _sanitizeNickname(msg.name || msg.sender, '플레이어');
    const unameColor = _sanitizeNameColor(isMe ? myNicknameColor : msg.nameColor);
    const uicon = _sanitizeAvatarIcon(isMe ? myAvatarIcon : msg.avatarIcon, 'ga-avatar ga-av-dog');
    const ucolor = _sanitizeHexColor(isMe ? myAvatarColor : msg.avatarColor, '#38a169');
    const ulevel = _sanitizeLevel(isMe ? myLevel : msg.level);
    const tierClass = _getLevelTierClass(ulevel);
    const textSafe = _escapeHtml(String(msg.text || '').slice(0, 120));

    const uframe = _sanitizeAvatarFrame(isMe ? myAvatarFrame : msg.avatarFrame);
    const frameClass = _getAvatarFrameClass(uframe);
    const myBubbleItem = SHOP_CHAT_BUBBLES.find(b => b.id === myChatBubble);
    const myBubbleCls = (myBubbleItem && myBubbleItem.bubbleClass && myBubbleItem.bubbleClass !== 'bubble-default') ? myBubbleItem.bubbleClass : '';
    const msgBubbleItem = msg.chatBubble ? SHOP_CHAT_BUBBLES.find(b => b.id === msg.chatBubble || b.bubbleClass === msg.chatBubble) : null;
    const rawSenderBubble = (msgBubbleItem && msgBubbleItem.bubbleClass && msgBubbleItem.bubbleClass !== 'bubble-default')
      ? msgBubbleItem.bubbleClass
      : (msg.chatBubbleClass || '');
    const bubbleClass = isMe ? myBubbleCls : _sanitizeChatBubbleClass(rawSenderBubble);

    const msgEl = document.createElement('div');
    msgEl.className = `lobby-chat-msg ${isMe ? 'is-me' : ''}`;
    msgEl.innerHTML = `
      <div class="lobby-chat-avatar-wrap">
        <span class="lobby-chat-avatar ${frameClass}" style="background-color: ${ucolor};"><i class="${uicon}"></i></span>
        <span class="lobby-chat-lvl ${tierClass}">${ulevel}</span>
      </div>
      <div class="lobby-chat-body">
        <div class="lobby-chat-header">
          <button type="button" class="lobby-chat-name ${unameColor === 'rainbow' ? 'nickname-rainbow' : ''}" style="${unameColor && unameColor !== 'rainbow' ? `color:${unameColor};` : ''}" title="${_escapeHtml(uname)}님의 전적 보기">${_escapeHtml(uname)}</button>
          ${isMe ? '<span class="lobby-chat-me-tag">나</span>' : ''}
        </div>
        <div class="lobby-chat-text ${bubbleClass ? `chat-bubble ${bubbleClass}` : ''}">${textSafe}</div>
      </div>
    `;

    // 닉네임 클릭 시 해당 플레이어 전적 모달 열기
    const nameEl = msgEl.querySelector('.lobby-chat-name');
    if (nameEl) {
      nameEl.addEventListener('click', (e) => {
        e.stopPropagation();
        if (isMe) {
          _openPlayerStatsModal();
        } else {
          _openPlayerStatsModal({
            name: uname,
            avatarIcon: uicon,
            avatarColor: ucolor,
            level: ulevel
          });
        }
      });
    }

    box.appendChild(msgEl);
    if (_bridge) {
      _bridge.emit('chat:message', {
        scope: 'lobby',
        id: msg.id || '',
        senderId: msg.senderKey || '',
        senderName: uname,
        isMe: !!isMe,
        text: String(msg.text || '').slice(0, 120),
        avatarIcon: uicon,
        avatarColor: ucolor,
        avatarFrame: uframe,
        nameColor: unameColor,
        level: ulevel,
        time: '',
        isSystem: false
      });
    }

    // 메시지 최대 150개 유지
    while (box.children.length > 150) {
      box.removeChild(box.firstChild);
    }

    // 새 메시지 시 하단으로 자동 스크롤
    box.scrollTop = box.scrollHeight;
  }

  /* ── 👑 참가자 프로필 & 방장 관리 드롭다운 (전적 보기 / 강퇴) ── */
  function _openPlayerActionMenu(e, targetPlayer) {
    if (e) {
      e.stopPropagation();
      e.preventDefault();
    }
    if (!targetPlayer) return;

    const myId = P2P.getMyId();
    const amIHost = P2P.isHost() || isHostPlayer || isDevMode;
    const isMe = (targetPlayer.id === myId) || (targetPlayer.isHost && amIHost);

    // 만약 나 자신을 클릭한 경우 내 전적 모달 바로 오픈
    if (isMe) {
      _openPlayerStatsModal();
      return;
    }

    selectedTargetPlayer = targetPlayer;
    const dropdown = $('host-action-dropdown');
    const nameEl = $('host-action-target-name');
    const btnKick = $('btn-host-kick');
    const btnStats = $('btn-host-view-stats');
    if (!dropdown || !nameEl) return;

    nameEl.textContent = `${targetPlayer.name}님`;

    // 강퇴 및 방장 위임 버튼은 오직 방장이고, 대상이 방장이 아닐 때만 표시
    const canManageTarget = amIHost && !targetPlayer.isHost;
    if (btnKick) {
      btnKick.style.display = canManageTarget ? 'flex' : 'none';
    }
    const btnTransfer = $('btn-host-transfer');
    if (btnTransfer) {
      btnTransfer.style.display = canManageTarget ? 'flex' : 'none';
    }

    dropdown.classList.remove('hidden');

    // 마우스/클릭 타겟 위치 기반 최적 포지셔닝
    const targetEl = e.currentTarget || e.target;
    const rect = targetEl.getBoundingClientRect();
    const dropdownWidth = 160;
    const dropdownHeight = canManageTarget ? 145 : 75;

    let left = rect.right - dropdownWidth;
    let top = rect.bottom + 6;

    if (left < 10) left = 10;
    if (left + dropdownWidth > window.innerWidth - 10) left = window.innerWidth - dropdownWidth - 10;
    if (top + dropdownHeight > window.innerHeight - 10) top = rect.top - dropdownHeight - 6;

    dropdown.style.left = `${left}px`;
    dropdown.style.top = `${top}px`;
  }

  // 기존 호환성 유지 alias
  const _openHostActionMenu = _openPlayerActionMenu;

  function _closeHostActionMenu() {
    const dropdown = $('host-action-dropdown');
    if (dropdown) dropdown.classList.add('hidden');
    selectedTargetPlayer = null;
  }

  // 드롭다운 바깥 클릭 또는 ESC 키 입력 시 닫기
  document.addEventListener('click', (e) => {
    const dropdown = $('host-action-dropdown');
    if (dropdown && !dropdown.classList.contains('hidden')) {
      if (!dropdown.contains(e.target)) {
        _closeHostActionMenu();
      }
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      _closeHostActionMenu();
      if ($('confirm-modal') && !$('confirm-modal').classList.contains('hidden')) return;
      if ($('game-picker-modal') && !$('game-picker-modal').classList.contains('hidden')) {
        $('game-picker-modal').classList.add('hidden');
        return;
      }
      if ($('setup-modal') && !$('setup-modal').classList.contains('hidden')) {
        $('setup-modal').classList.add('hidden');
        return;
      }
      if ($('overlay-room-password') && !$('overlay-room-password').classList.contains('hidden')) {
        $('overlay-room-password').classList.add('hidden');
        return;
      }
      if ($('overlay-mobile-code-join') && !$('overlay-mobile-code-join').classList.contains('hidden')) {
        _closeMobileCodeJoinModal();
        return;
      }
      if ($('auth-modal') && !$('auth-modal').classList.contains('hidden')) {
        _closeAuthModal();
        return;
      }
      if ($('modal-friends') && !$('modal-friends').classList.contains('hidden')) {
        _closeFriendsModal();
        return;
      }
      if ($('stats-modal') && !$('stats-modal').classList.contains('hidden')) {
        _closeStatsModal();
        return;
      }
      if ($('profile-modal-backdrop') && !$('profile-modal-backdrop').classList.contains('hidden')) {
        _closeProfileModal();
        return;
      }
      if ($('seotda-rules-modal') && !$('seotda-rules-modal').classList.contains('hidden')) {
        $('seotda-rules-modal').classList.add('hidden');
        return;
      }
      if ($('cb-guess-modal') && !$('cb-guess-modal').classList.contains('hidden')) {
        $('cb-guess-modal').classList.add('hidden');
        return;
      }
      if ($('cb-rules-modal') && !$('cb-rules-modal').classList.contains('hidden')) {
        $('cb-rules-modal').classList.add('hidden');
        return;
      }
      if ($('tr-rules-modal') && !$('tr-rules-modal').classList.contains('hidden')) {
        $('tr-rules-modal').classList.add('hidden');
        return;
      }
      if ($('overlay-settings') && !$('overlay-settings').classList.contains('hidden')) {
        _closeSettingsModal();
        return;
      }
    }
  });

  window.addEventListener('resize', _closeHostActionMenu);
  window.addEventListener('scroll', _closeHostActionMenu, true);

  // [전적 보기] 버튼 클릭
  if ($('btn-host-view-stats')) {
    $('btn-host-view-stats').addEventListener('click', () => {
      const target = selectedTargetPlayer;
      _closeHostActionMenu();
      if (target) {
        _openPlayerStatsModal(target);
      }
    });
  }

  // [강퇴하기] 버튼 클릭
  if ($('btn-host-kick')) {
    $('btn-host-kick').addEventListener('click', async () => {
      if ((!P2P.isHost() && !isDevMode) || !selectedTargetPlayer) return;
      const target = selectedTargetPlayer;
      _closeHostActionMenu();

      if (isDevMode && target.id !== 'dev-player') {
        _removeDevBotPlayer(target.id);
        if (isRoomGameActive && currentGameModule && typeof currentGameModule.removePlayer === 'function') {
          try { currentGameModule.removePlayer(target.id); } catch (_) {}
        }
        return;
      }

      const ok = await showConfirmDialog({
        title: '참가자 강퇴',
        message: `${target.name}님을 정말 강퇴하시겠습니까?`,
        confirmText: '강퇴',
        cancelText: '취소',
        icon: 'fa-solid fa-user-xmark',
        isDanger: true
      });
      if (ok) {
        if (target.id) _kickedPeerIds.add(String(target.id));
        if (target.clientId) _kickedClientIds.add(String(target.clientId));

        P2P.send({
          type: 'KICK',
          targetId: target.id,
          reason: '방장에 의해 강퇴되었습니다.'
        }, target.id);

        if (typeof P2P.kickGuest === 'function') {
          P2P.kickGuest(target.id);
        }

        _handleGuestExit(target.id, { reason: 'kick', explicitName: target.name });
        showToast(`${target.name}님을 강퇴했습니다.`, 'warn');
      }
    });
  }

  // [방장 위임] 버튼 클릭
  if ($('btn-host-transfer')) {
    $('btn-host-transfer').addEventListener('click', async () => {
      const amIHost = P2P.isHost() || isHostPlayer;
      if (!amIHost || !selectedTargetPlayer) return;
      const target = selectedTargetPlayer;
      _closeHostActionMenu();

      const ok = await showConfirmDialog({
        title: '방장 위임',
        message: `${target.name}님에게 방장을 위임하시겠습니까?`,
        confirmText: '위임',
        cancelText: '취소',
        icon: 'fa-solid fa-crown',
        isDanger: false
      });
      if (ok) {
        _transferHostToPlayer(target);
      }
    });
  }

  /* =====================================================================
     방장 위임 및 자동 승격/인계 로직
     ===================================================================== */
  function _reorderRoomPlayersWithHostFirst() {
    roomPlayers.sort((a, b) => {
      if (a.isHost && !b.isHost) return -1;
      if (!a.isHost && b.isHost) return 1;
      return 0;
    });
  }

  async function _transferHostToPlayer(target) {
    if (!selectedTargetPlayer && !target) return;
    const targetPlayer = target || selectedTargetPlayer;
    const targetId = targetPlayer.id;
    const targetName = targetPlayer.name;
    const roomCode = currentRoomCode;

    if (!roomPlayers.some(p => p.id === targetId || p.name === targetName)) {
      showToast('해당 참가자가 이미 퇴장했습니다.', 'warn');
      return;
    }

    console.log('[Host] 방장 위임 절차 개시 ->', targetName, targetId, roomCode);
    _isMigratingHost = true;

    // 1. Firebase에서 구 방장의 onDisconnect 방 삭제 훅 해제
    if (window.FirebaseLobby && typeof window.FirebaseLobby.cancelRoomOnDisconnect === 'function') {
      try {
        await window.FirebaseLobby.cancelRoomOnDisconnect(roomCode);
      } catch (e) {
        console.warn('[Host] cancelRoomOnDisconnect 경고:', e);
      }
    }

    // 2. 인게임 중이었다면 게임 모듈 종료 및 대기실 상태로 초기화
    _gameLaunchSeq += 1;
    if (currentGameModule) {
      try { currentGameModule.destroy(); } catch (e) { console.warn('[Host] delegate destroy warn:', e); }
      currentGameModule = null;
    }
    if ($('game-content')) $('game-content').innerHTML = '';
    const overlayCount = $('overlay-countdown');
    if (overlayCount) overlayCount.classList.add('hidden');
    _hideResultOverlay();
    isRoomGameActive = false;
    activeGamePlayers = [];

    // 3. 모든 참가자들에게 방장 위임 패킷 전송
    try {
      P2P.send({
        type: 'DELEGATE_HOST',
        targetHostId: targetId,
        targetHostName: targetName,
        roomCode: roomCode,
        oldHostLeft: false,
        oldHostId: P2P.getMyId(),
        oldHostName: myNickname
      });
    } catch (e) {
      console.error('[Host] DELEGATE_HOST 전송 실패:', e);
    }

    // 4. 구 방장: 호스트 연결 종료 후 일반 게스트로 재접속 준비
    showToast(`${targetName}님에게 방장을 위임했습니다. 게스트로 재접속 중...`, 'info');
    _appendChatMessage({ isSystem: true, text: `👑 ${myNickname}님이 ${targetName}님에게 방장을 위임했습니다.` });

    P2P.destroy();
    isHostPlayer = false;
    isMyReady = false;

    // roomPlayers 내 방장 권한 인계 반영
    roomPlayers.forEach(p => {
      if ((targetId && String(p.id) === String(targetId)) || (!targetId && p.name === targetName)) {
        p.isHost = true;
        p.isReady = true;
      } else {
        p.isHost = false;
        p.isReady = false;
      }
    });
    _reorderRoomPlayersWithHostFirst();
    _enterRoomScreen(false);

    // 새 방장이 PeerJS 호스트를 선점할 시간 대기 후 게스트로 재접속
    setTimeout(() => {
      _reconnectAsGuest(roomCode, targetName);
    }, 1000);
  }

  async function _promoteToHost(roomCode, oldHostLeft = false, oldHostInfo = null, previousMyId = '') {
    showLoading('방장 권한을 인계받아 방을 설정하는 중입니다...');
    _isMigratingHost = true;
    isHostPlayer = true;
    isMyReady = true;

    try {
      // 1. 인게임 정리
      if (currentGameModule) {
        try { currentGameModule.destroy(); } catch (e) { console.warn('[Host] promote destroy warn:', e); }
        currentGameModule = null;
      }
      if ($('game-content')) $('game-content').innerHTML = '';
      const overlayCount = $('overlay-countdown');
      if (overlayCount) overlayCount.classList.add('hidden');
      _hideResultOverlay();
      isRoomGameActive = false;
      activeGamePlayers = [];

      // 2. roomPlayers 정리 (구 방장 퇴장 시 제거, 잔류 시 게스트로 변경)
      if (oldHostLeft) {
        roomPlayers = roomPlayers.filter(p => !p.isHost && (oldHostInfo ? (p.name !== oldHostInfo.name && p.id !== oldHostInfo.id) : true));
      } else {
        roomPlayers.forEach(p => {
          if (p.isHost) {
            p.isHost = false;
            p.isReady = false;
          }
        });
      }

      // 3. 기존 방 코드로 호스트 선점 (unavailable-id 재시도 백오프 내장)
      currentRoomCode = await P2P.host(
        _onHostGuestJoin,
        _onHostGuestLeave,
        roomCode
      );

      // 4. 내 플레이어 엔트리를 방장으로 설정
      const myPeerId = P2P.getMyId();
      let myEntry = roomPlayers.find(p => previousMyId && String(p.id) === String(previousMyId))
        || roomPlayers.find(p => !p.isHost && p.name === myNickname)
        || roomPlayers.find(p => p.name === myNickname);
      if (myEntry) {
        myEntry.id = myPeerId;
        myEntry.isHost = true;
        myEntry.isReady = true;
      } else {
        myEntry = {
          id: myPeerId,
          name: myNickname || '익명',
          nameColor: myNicknameColor || null,
          profileCard: myProfileCard || 'default',
          avatarIcon: myAvatarIcon,
          avatarColor: myAvatarColor,
          level: myLevel,
          exp: myExp,
          isHost: true,
          isReady: true,
          stats: _getMyStats()
        };
        roomPlayers.unshift(myEntry);
      }

      _reorderRoomPlayersWithHostFirst();

      // 5. 호스트 리스너 재등록
      P2P.onMessage(_onHostReceiveMessage);
      P2P.onDisconnect(_onHostDisconnect);

      // 6. Firebase 방 소유권 등록
      if (window.FirebaseLobby && typeof window.FirebaseLobby.claimRoomHost === 'function') {
        await window.FirebaseLobby.claimRoomHost(currentRoomCode, {
          name: myNickname,
          peerId: myPeerId,
          nameColor: myNicknameColor,
          avatarIcon: myAvatarIcon,
          avatarColor: myAvatarColor,
          level: myLevel,
          profileCard: myProfileCard
        });
      }

      hideLoading();
      _isMigratingHost = false;

      _enterRoomScreen(false);
      _broadcastRoomState();
      _updateRoomUI();

      showToast(`👑 방장이 되었습니다! (방 코드: ${currentRoomCode})`, 'success');
      _appendChatMessage({ isSystem: true, text: `👑 ${myNickname}님이 새로운 방장이 되었습니다!` });

    } catch (err) {
      hideLoading();
      _isMigratingHost = false;
      console.error('[Host] 방장 승격 실패:', err);
      showToast('방장 권한 인계에 실패하여 방이 종료됩니다: ' + (err.message || '오류'), 'error');
      _leaveRoom(true);
    }
  }

  async function _reconnectAsGuest(roomCode, newHostName) {
    showLoading(`새 방장(${newHostName || '방장'})에게 연결하는 중...`);
    _isMigratingHost = true;

    try {
      P2P.onMessage(_onGuestReceiveMessage);
      P2P.onDisconnect(_onGuestDisconnect);

      await P2P.join(roomCode);

      hideLoading();
      _isMigratingHost = false;

      isHostPlayer = false;
      isMyReady = false;

      P2P.send({
        type: 'guest_hello',
        id: P2P.getMyId(),
        clientId: myClientId,
        name: myNickname || '익명',
        nameColor: myNicknameColor || null,
        profileCard: myProfileCard || 'default',
        avatarIcon: myAvatarIcon,
        avatarColor: myAvatarColor,
        avatarFrame: myAvatarFrame || 'default',
        chatBubble: myChatBubble || 'default',
        victoryEffect: myVictoryEffect || 'default',
        level: myLevel,
        exp: myExp,
        password: currentRoomPassword || '',
        stats: _getMyStats()
      });

      _enterRoomScreen(false);
      showToast(`새 방장(${newHostName || '방장'})의 방에 정상 연결되었습니다.`, 'success');

    } catch (err) {
      hideLoading();
      _isMigratingHost = false;
      console.error('[Guest] 새 방장 재연결 실패:', err);
      showToast('새 방장과의 연결에 실패하여 로비로 이동합니다.', 'error');
      _leaveRoom(true);
    }
  }


  document.querySelectorAll('.sidebar-game-item').forEach(item => {
    item.addEventListener('click', () => {
      document.querySelectorAll('.sidebar-game-item').forEach(i => i.classList.remove('active'));
      item.classList.add('active');
      const gameKey = item.dataset.game;
      if (gameKey && GAMES[gameKey]) {
        selectedGameKey = gameKey;
      }
      if (gameKey === 'minecraft') {
        _openMinecraftGuide();
      }
    });
  });

  /* ── ⛏️ 마인크래프트 1.12.2 (Eaglercraft) 새 탭 실행 컨트롤러 ── */
  // 홈 화면 탭 전환 (PC)
  if ($('tab-create')) {
    $('tab-create').addEventListener('click', () => {
      Sound.playClick();
      $('tab-create').classList.add('active');
      $('tab-join').classList.remove('active');
      $('panel-create').classList.add('active');
      $('panel-join').classList.remove('active');
    });
  }

  if ($('tab-join')) {
    $('tab-join').addEventListener('click', () => {
      Sound.playClick();
      $('tab-join').classList.add('active');
      $('tab-create').classList.remove('active');
      $('panel-join').classList.add('active');
      $('panel-create').classList.remove('active');
      if (window.innerWidth > 960) {
        setTimeout(() => $('input-room-code').focus(), 50);
      }
    });
  }

  // 🌟 모바일 전용 [코드 참가] 모달 이벤트 🌟
  function _closeMobileCodeJoinModal() {
    const modal = $('overlay-mobile-code-join');
    if (modal) modal.classList.add('hidden');
  }

  function _confirmMobileCodeJoin() {
    const input = $('input-mobile-room-code');
    const code = (input ? input.value : '').replace(/\D/g, '').slice(0, 4);
    if (!code || code.length !== 4) {
      if (typeof _toast === 'function') _toast('4자리 숫자 방 코드를 입력해주세요.', 'error');
      if (input) input.focus();
      return;
    }
    _closeMobileCodeJoinModal();
    if ($('input-room-code')) $('input-room-code').value = code;
    if ($('btn-join-room')) $('btn-join-room').click();
  }

  if ($('btn-cancel-mobile-code')) $('btn-cancel-mobile-code').addEventListener('click', _closeMobileCodeJoinModal);
  if ($('btn-confirm-mobile-code')) $('btn-confirm-mobile-code').addEventListener('click', _confirmMobileCodeJoin);
  if ($('overlay-mobile-code-join')) {
    $('overlay-mobile-code-join').addEventListener('click', (e) => {
      if (e.target === $('overlay-mobile-code-join')) _closeMobileCodeJoinModal();
    });
  }
  if ($('input-mobile-room-code')) {
    $('input-mobile-room-code').addEventListener('input', (e) => {
      e.target.value = (e.target.value || '').replace(/\D/g, '').slice(0, 4);
    });
    $('input-mobile-room-code').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        _confirmMobileCodeJoin();
      } else if (e.key === 'Escape') {
        _closeMobileCodeJoinModal();
      }
    });
  }

  // 4자리 숫자 전용 입력 (공백 및 특수문자 완전 제거 & trim)
  $('input-room-code').addEventListener('input', (e) => {
    e.target.value = (e.target.value || '').replace(/\s+/g, '').replace(/\D/g, '').slice(0, 4);
  });
  $('input-room-code').addEventListener('paste', (e) => {
    setTimeout(() => {
      if ($('input-room-code')) {
        $('input-room-code').value = ($('input-room-code').value || '').replace(/\s+/g, '').replace(/\D/g, '').slice(0, 4);
      }
    }, 0);
  });

  /* =====================================================================
     🐾 프로필 편집 말풍선 팝업 컨트롤러 (동물 아이콘 + 색상 + 닉네임)
     ===================================================================== */
  let _tempSelectedIcon = myAvatarIcon;
  let _tempSelectedColor = myAvatarColor;

  function _openProfileModal() {
    const card = $('lobby-profile-card');
    if (!card) return;

    // 이미 열려있으면 히스토리 push 없이 바로 닫기 (두 번 클릭 시 닫기)
    if (card.classList.contains('active')) {
      _closeProfileModal(true);
      return;
    }

    _pushHistory({ modal: 'profile' }, '#profile');

    _tempSelectedIcon = _normalizeAvatarIcon(myAvatarIcon) || 'ga-avatar ga-av-dog';
    _tempSelectedColor = myAvatarColor;

    if ($('profile-input-nick')) {
      $('profile-input-nick').value = myNickname || '익명';
    }

    _renderProfileModalGrids();
    _updateProfileModalPreview();
    _updateCoinsUI();
    _updateLevelUI();
    if (typeof _updateProfileAuthUI === 'function') {
      _updateProfileAuthUI(typeof AppSupabase !== 'undefined' ? AppSupabase.getCurrentUser() : null);
    }

    // 🌟 상점이 열려있다면 상점 닫기
    if (typeof _toggleLobbyShop === 'function' && _isShopActive) {
      _toggleLobbyShop(false);
    }

    // 🌟 PC(>960px) 환경에서는 모달 팝업으로 띄우므로 방 목록 카드를 숨기지 않고 백드롭 노출
    const roomCard = $('lobby-room-card');
    const backdrop = $('profile-modal-backdrop');
    if (window.innerWidth <= 960) {
      if (roomCard) roomCard.classList.add('hidden');
    }
    if (backdrop) backdrop.classList.remove('hidden');
    card.classList.remove('hidden');
    card.classList.add('active');

    const homeScreen = $('screen-home');
    if (homeScreen) {
      homeScreen.classList.remove('mobile-show-create');
      homeScreen.classList.remove('mobile-shop-active');
      homeScreen.classList.add('mobile-profile-active');
    }

    setTimeout(() => {
      if ($('profile-input-nick') && window.innerWidth > 960) $('profile-input-nick').focus();
    }, 50);
  }

  function _closeProfileModal(skipHistory = false) {
    if (!skipHistory) {
      _backHistoryIfModal('profile');
    }
    const card = $('lobby-profile-card');
    if (card) {
      card.classList.add('hidden');
      card.classList.remove('active');
    }
    const backdrop = $('profile-modal-backdrop');
    if (backdrop) backdrop.classList.add('hidden');
    const homeScreen = $('screen-home');
    if (homeScreen) {
      homeScreen.classList.remove('mobile-profile-active');
    }
  }

  function _updateProfileModalPreview() {
    const previewArea = document.querySelector('.profile-preview-area');
    if (previewArea) _applyProfileCardTheme(previewArea, myProfileCard);

    const previewAvatar = $('profile-preview-avatar');
    const previewIcon = $('profile-preview-icon');
    const previewName = $('profile-preview-name');
    const nickVal = ($('profile-input-nick') ? $('profile-input-nick').value.trim() : '') || myNickname || '익명';

    if (previewAvatar) {
      previewAvatar.style.background = _tempSelectedColor;
      if (typeof _applyAvatarFrame === 'function') _applyAvatarFrame(previewAvatar, myAvatarFrame);
    }
    if (previewIcon) previewIcon.className = _tempSelectedIcon;
    if (previewName) {
      previewName.textContent = nickVal;
      if (myNicknameColor === 'rainbow') {
        previewName.classList.add('nickname-rainbow');
        previewName.style.color = '';
        previewName.style.fontWeight = '900';
      } else {
        previewName.classList.remove('nickname-rainbow');
        previewName.style.color = myNicknameColor || '';
        previewName.style.fontWeight = myNicknameColor ? '800' : '';
      }
    }
  }

  function _renderProfileModalGrids() {
    // 1. 동물 아이콘 그리드
    const iconGrid = $('avatar-icon-grid');
    if (iconGrid) {
      iconGrid.innerHTML = '';
      AVATAR_ICONS.forEach(iconClass => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'avatar-icon-btn' + (iconClass === _tempSelectedIcon ? ' active' : '');
        btn.innerHTML = `<i class="${iconClass}"></i>`;
        btn.addEventListener('click', () => {
          _tempSelectedIcon = iconClass;
          iconGrid.querySelectorAll('.avatar-icon-btn').forEach(b => b.classList.remove('active'));
          btn.classList.add('active');
          _updateProfileModalPreview();
        });
        iconGrid.appendChild(btn);
      });
    }

    // 2. 배경 색상 그리드
    const colorGrid = $('avatar-color-grid');
    if (colorGrid) {
      colorGrid.innerHTML = '';
      AVATAR_COLORS.forEach(c => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'avatar-color-btn' + (c === _tempSelectedColor ? ' active' : '');
        btn.style.background = c;
        btn.addEventListener('click', () => {
          _tempSelectedColor = c;
          colorGrid.querySelectorAll('.avatar-color-btn').forEach(b => b.classList.remove('active'));
          btn.classList.add('active');
          _updateProfileModalPreview();
        });
        colorGrid.appendChild(btn);
      });
    }
  }

  async function _handleSaveProfile() {
    let val = $('profile-input-nick') ? $('profile-input-nick').value.trim() : '';
    if (!val) val = '익명';
    const nextNick = val.slice(0, 6);
    const nextIcon = _normalizeAvatarIcon(_tempSelectedIcon) || 'ga-avatar ga-av-dog';
    const nextColor = _tempSelectedColor || '#38a169';

    // 🌟 Supabase 로그인 상태라면 클라우드 저장 성공 확인 후 반영
    if (typeof AppSupabase !== 'undefined' && AppSupabase.getCurrentUser()) {
      const user = AppSupabase.getCurrentUser();
      const saveRes = await AppSupabase.saveProfile(user.id, {
        nickname: nextNick,
        avatarIcon: nextIcon,
        avatarColor: nextColor
      });
      if (!saveRes || !saveRes.success) {
        console.warn('[Profile] 프로필 클라우드 저장 실패:', saveRes && saveRes.error);
        showToast('저장하지 못했어요. 다시 시도해 주세요.', 'error');
        return;
      }
    }

    const prevNick = myNickname;
    myNickname = nextNick;
    myAvatarIcon = nextIcon;
    myAvatarColor = nextColor;

    localStorage.setItem('arcade_nick', myNickname);
    localStorage.setItem('arcade_nick_customized', '1');
    localStorage.setItem('arcade_avatar_icon', myAvatarIcon);
    localStorage.setItem('arcade_avatar_color', myAvatarColor);

    _updateHomeUserBar();
    if (prevNick !== myNickname && typeof _resubscribeFirebaseFriendListeners === 'function') {
      _resubscribeFirebaseFriendListeners();
    }

    // 현재 방에 참여 중이라면 방 참가자 정보도 즉시 동기화
    if (currentRoomCode && roomPlayers.length > 0) {
      const myId = P2P.getMyId();
      const me = roomPlayers.find(p => p.id === myId || (p.isHost && isHostPlayer));
      if (me) {
        me.name = myNickname;
        me.nameColor = myNicknameColor || null;
        me.profileCard = myProfileCard || 'default';
        me.avatarIcon = myAvatarIcon;
        me.avatarColor = myAvatarColor;
        me.avatarFrame = myAvatarFrame || 'default';
        me.level = myLevel;
        me.exp = myExp;
        me.stats = _getMyStats();
      }
      _updateRoomUI();
      if (isHostPlayer) {
        _broadcastRoomState();
      } else {
        P2P.send({
          type: 'guest_update_profile',
          name: myNickname,
          nameColor: myNicknameColor || null,
          profileCard: myProfileCard || 'default',
          avatarIcon: myAvatarIcon,
          avatarColor: myAvatarColor,
          avatarFrame: myAvatarFrame || 'default',
          level: myLevel,
          exp: myExp,
          stats: _getMyStats()
        });
      }
    }

    _closeProfileModal();
    showToast('프로필이 저장되었습니다.', 'success');
  }

  // 프로필 모달 이벤트 연결
  if ($('profile-modal-backdrop')) $('profile-modal-backdrop').addEventListener('click', (e) => {
    if (e.target !== $('profile-modal-backdrop')) return;
    Sound.playClick();
    _closeProfileModal();
  });
  if ($('btn-cancel-profile')) $('btn-cancel-profile').addEventListener('click', () => {
    Sound.playClick();
    _closeProfileModal();
  });
  if ($('btn-save-profile')) $('btn-save-profile').addEventListener('click', _handleSaveProfile);
  if ($('profile-input-nick')) {
    $('profile-input-nick').addEventListener('input', _updateProfileModalPreview);
    $('profile-input-nick').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') _handleSaveProfile();
    });
  }

  /* =====================================================================
     🔐 Supabase 인증 & 클라우드 프로필 연동
     ===================================================================== */
  let _authCurrentTab = 'signin'; // 'signin' | 'signup'

  function _getAuthProviderLabel(user) {
    if (!user || !user.id) return '게스트 모드';
    const provider = String(
      (user.app_metadata && user.app_metadata.provider) ||
      (Array.isArray(user.identities) && user.identities[0] && user.identities[0].provider) ||
      ''
    ).toLowerCase();
    if (provider === 'google') return '구글 로그인 중';
    if (provider === 'kakao') return '카카오 로그인 중';
    if (provider === 'naver' || provider === 'custom:naver') return '네이버 로그인 중';
    if (provider === 'email') return '이메일 로그인 중';
    return '로그인 중';
  }

  function _updateProfileAuthUI(user) {
    const statusEl = $('profile-auth-status');
    const subEl = $('profile-auth-sub');
    const iconEl = $('profile-auth-icon');
    const actionWrap = $('profile-auth-action');

    if (!statusEl || !subEl || !actionWrap) return;

    if (user && user.id) {
      if (iconEl) iconEl.className = 'fa-solid fa-cloud-check profile-auth-icon logged-in';
      statusEl.textContent = _getAuthProviderLabel(user);
      statusEl.removeAttribute('title');
      subEl.textContent = '클라우드 프로필 동기화 중';
      actionWrap.innerHTML = `
        <button type="button" class="btn btn-outline btn-sm profile-auth-btn" id="btn-supabase-logout">
          <i class="fa-solid fa-right-from-bracket"></i>
          <span>로그아웃</span>
        </button>
      `;
      const btnLogout = $('btn-supabase-logout');
      if (btnLogout) {
        btnLogout.addEventListener('click', async () => {
          if (typeof AppSupabase !== 'undefined') {
            await AppSupabase.signOut();
            await _handleLogoutProfileReset(true);
            showToast('로그아웃되었습니다. 기본 프로필로 전환되었습니다.', 'info');
          }
        });
      }
    } else {
      if (iconEl) iconEl.className = 'fa-solid fa-cloud profile-auth-icon';
      statusEl.textContent = '게스트 모드';
      statusEl.removeAttribute('title');
      subEl.textContent = '전적과 코인을 저장해요.';
      actionWrap.innerHTML = `
        <button type="button" class="btn btn-primary btn-sm profile-auth-btn" id="btn-open-auth-modal">
          <i class="fa-solid fa-cloud"></i>
          <span>클라우드 로그인</span>
        </button>
      `;
      const btnOpen = $('btn-open-auth-modal');
      if (btnOpen) {
        btnOpen.addEventListener('click', () => {
          _closeProfileModal(true);
          _openAuthModal();
        });
      }
    }
  }

  function _openAuthModal() {
    const modal = $('auth-modal');
    if (!modal) return;

    _clearAuthFeedback();

    // Supabase 설정 완료 여부 체크
    const notice = $('auth-config-notice');
    if (notice) {
      const isOk = typeof AppSupabase !== 'undefined' && AppSupabase.isConfigured();
      notice.classList.toggle('hidden', isOk);
    }

    modal.classList.remove('hidden');
  }

  function _closeAuthModal() {
    const modal = $('auth-modal');
    if (modal) modal.classList.add('hidden');
    _clearAuthFeedback();
  }

  function _showAuthFeedback(msg, type = 'error') {
    const el = $('auth-feedback-msg');
    if (!el) return;
    el.textContent = msg;
    el.className = `auth-feedback-banner ${type}`;
    el.classList.remove('hidden');
  }

  function _clearAuthFeedback() {
    const el = $('auth-feedback-msg');
    if (el) {
      el.textContent = '';
      el.className = 'auth-feedback-banner hidden';
    }
  }

  function _initSupabaseAuthUI() {
    // 1. 모달 열기/닫기 이벤트 바인딩
    const btnOpen = $('btn-open-auth-modal');
    if (btnOpen) {
      btnOpen.addEventListener('click', () => {
        _closeProfileModal(true);
        _openAuthModal();
      });
    }

    const btnClose = $('btn-close-auth-modal');
    if (btnClose) btnClose.addEventListener('click', _closeAuthModal);

    // 🌟 소셜 간편 로그인 (Google & Naver 전용) 이벤트 바인딩
    const btnGoogle = $('btn-oauth-google');
    if (btnGoogle) {
      btnGoogle.addEventListener('click', async () => {
        _showAuthFeedback('Google 로그인 페이지로 이동 중...', 'info');
        const res = await AppSupabase.signInWithOAuth('google');
        if (!res.success) {
          _showAuthFeedback(res.error || 'Google 로그인에 실패했습니다.', 'error');
        }
      });
    }

    const btnKakao = $('btn-oauth-kakao');
    if (btnKakao) {
      btnKakao.addEventListener('click', async () => {
        _showAuthFeedback('카카오 로그인 페이지로 이동 중...', 'info');
        const res = await AppSupabase.signInWithOAuth('kakao');
        if (!res.success) {
          _showAuthFeedback(res.error || '카카오 로그인에 실패했습니다.', 'error');
        }
      });
    }

    const modal = $('auth-modal');
    if (modal) {
      modal.addEventListener('click', (e) => {
        if (e.target === modal) _closeAuthModal();
      });
    }

    // 🌟 OAuth 리다이렉트 콜백 후 URL의 에러 및 상태 파싱
    _checkOAuthUrlFeedback();

    // 2. Supabase 모듈 초기화 및 이벤트별 리스너 연결 (USER_UPDATED/TOKEN_REFRESHED 재로드 차단)
    if (typeof AppSupabase !== 'undefined') {
      let _loadedAuthUserId = null;
      let _profileLoadInFlightUserId = null;

      const _sanitizeMigrationPatch = (rawPatch) => {
        if (!rawPatch || typeof rawPatch !== 'object') return null;
        const clean = {};
        if (rawPatch.nickname) clean.nickname = _sanitizeNickname(rawPatch.nickname, myNickname || '익명');
        if (rawPatch.avatarIcon) clean.avatarIcon = _sanitizeAvatarIcon(rawPatch.avatarIcon, myAvatarIcon || 'ga-avatar ga-av-dog');
        if (rawPatch.avatarColor) clean.avatarColor = _sanitizeHexColor(rawPatch.avatarColor, myAvatarColor || '#38a169');
        if (rawPatch.nameColor !== undefined) clean.nameColor = _sanitizeNameColor(rawPatch.nameColor) || '';
        if (rawPatch.purchasedNameColors !== undefined) {
          clean.purchasedNameColors = _sanitizePurchasedList(rawPatch.purchasedNameColors, _VALID_NICKNAME_COLOR_ID_SET, false);
        }
        if (rawPatch.profileCard !== undefined) clean.profileCard = _sanitizeProfileCard(rawPatch.profileCard);
        if (rawPatch.purchasedProfileCards !== undefined) {
          clean.purchasedProfileCards = _sanitizePurchasedList(rawPatch.purchasedProfileCards, _VALID_PROFILE_CARD_ID_SET, true);
        }
        if (rawPatch.chatBubble !== undefined) clean.chatBubble = _sanitizeChatBubble(rawPatch.chatBubble);
        if (rawPatch.purchasedChatBubbles !== undefined) {
          clean.purchasedChatBubbles = _sanitizePurchasedList(rawPatch.purchasedChatBubbles, _VALID_CHAT_BUBBLE_ID_SET, true);
        }
        if (rawPatch.avatarFrame !== undefined) clean.avatarFrame = _sanitizeAvatarFrame(rawPatch.avatarFrame);
        if (rawPatch.purchasedAvatarFrames !== undefined) {
          clean.purchasedAvatarFrames = _sanitizePurchasedList(rawPatch.purchasedAvatarFrames, _VALID_AVATAR_FRAME_ID_SET, true);
        }
        if (rawPatch.victoryEffect !== undefined) clean.victoryEffect = _sanitizeVictoryEffect(rawPatch.victoryEffect);
        if (rawPatch.purchasedVictoryEffects !== undefined) {
          clean.purchasedVictoryEffects = _sanitizePurchasedList(rawPatch.purchasedVictoryEffects, _VALID_VICTORY_EFFECT_ID_SET, true);
        }
        if (rawPatch.stats !== undefined) clean.stats = _sanitizeStatsObject(rawPatch.stats);
        if (typeof rawPatch.coins === 'number' && Number.isFinite(rawPatch.coins)) {
          clean.coins = Math.max(0, Math.min(10000000, Math.floor(rawPatch.coins)));
        }
        if (typeof rawPatch.level === 'number' && rawPatch.level >= 1) clean.level = _sanitizeLevel(rawPatch.level);
        if (typeof rawPatch.exp === 'number' && rawPatch.exp >= 0) clean.exp = _sanitizeExp(rawPatch.exp);
        return Object.keys(clean).length > 0 ? clean : null;
      };

      const _syncCloudProfileOnSignIn = async (user) => {
        if (!user || !user.id) return;
        if (_loadedAuthUserId === user.id || _profileLoadInFlightUserId === user.id) return;
        _profileLoadInFlightUserId = user.id;
        try {
          const profile = await AppSupabase.loadProfile(user.id);
          const current = AppSupabase.getCurrentUser();
          if (!current || current.id !== user.id) return;

          _loadedAuthUserId = user.id;
          if (profile) {
            // 읽기와 쓰기 분리: _applyLoadedProfile은 로컬 상태와 UI만 갱신
            _applyLoadedProfile(profile);

            // 레거시 user_metadata에만 있던 데이터가 감지된 경우에만 1회 profiles 테이블로 이관
            const migPatch = _sanitizeMigrationPatch(profile._migrationPatch);
            if (migPatch) {
              const migRes = await AppSupabase.saveProfile(user.id, migPatch);
              if (!migRes || !migRes.success) {
                console.warn('[Auth] 레거시 프로필 이관 저장 실패:', migRes && migRes.error);
              }
            }
          } else {
            // 신규 계정 최초 접속 시에만 로컬 초기 프로필을 profiles 테이블에 1회 등록
            const initRes = await AppSupabase.saveProfile(user.id, {
              nickname: myNickname,
              avatarIcon: myAvatarIcon,
              avatarColor: myAvatarColor,
              coins: myCoins || 0,
              level: myLevel || 1,
              exp: myExp || 0,
              stats: _getMyStats()
            });
            if (!initRes || !initRes.success) {
              console.warn('[Auth] 신규 프로필 초기 등록 실패:', initRes && initRes.error);
            }
          }
          _updateHomeUserBar();
          if (typeof _resubscribeFirebaseFriendListeners === 'function') {
            _resubscribeFirebaseFriendListeners();
          }
        } catch (err) {
          console.warn('[Auth] 클라우드 프로필 로드 실패:', err);
        } finally {
          if (_profileLoadInFlightUserId === user.id) {
            _profileLoadInFlightUserId = null;
          }
        }
      };

      AppSupabase.onAuthStateChange(async (event, session, user) => {
        if (event === 'USER_UPDATED' || event === 'TOKEN_REFRESHED') {
          _updateProfileAuthUI(user);
          return;
        }

        if (event === 'SIGNED_OUT') {
          _loadedAuthUserId = null;
          _profileLoadInFlightUserId = null;
          _updateProfileAuthUI(null);
          await _handleLogoutProfileReset(false);
          return;
        }

        if (event === 'SIGNED_IN' || event === 'INITIAL_SESSION') {
          _updateProfileAuthUI(user);
          if (user && user.id) {
            await _syncCloudProfileOnSignIn(user);
          }
          return;
        }

        _updateProfileAuthUI(user);
      });

      // 초기 세션 확인 (INITIAL_SESSION 이벤트와 중복 로드되지 않도록 _syncCloudProfileOnSignIn이 1회만 실행)
      AppSupabase.init().then(async user => {
        _updateProfileAuthUI(user);
        if (user && user.id) {
          await _syncCloudProfileOnSignIn(user);
        }
      }).catch((err) => {
        console.warn('[Auth] Supabase 초기화 실패:', err);
        _updateProfileAuthUI(null);
      });
    } else {
      _updateProfileAuthUI(null);
    }
  }

  // 🌟 로그아웃 시 게스트 기본 프로필(익명, 기본 아바타, 1레벨, 0코인, 0전적)로 리셋
  async function _handleLogoutProfileReset(forceReload = false) {
    // 1. Firebase 및 Supabase의 기존 로그인 접속자 정보 즉시 삭제 및 세션 키 초기화
    if (window.FirebaseLobby && typeof window.FirebaseLobby.removeOnlineUser === 'function') {
      try { await window.FirebaseLobby.removeOnlineUser(); } catch (_) {}
    }
    try { sessionStorage.removeItem('gachi_presence_key'); } catch (_) {}

    // 2. 로컬 프로필 게스트 기본값으로 초기화
    myNickname = _generateUniqueAnonNick();
    myAvatarIcon = _getRandomAvatarIcon();
    myAvatarColor = _getRandomAvatarColor();
    myCoins = 0;
    myLevel = 1;
    myExp = 0;
    _tempSelectedIcon = _normalizeAvatarIcon(myAvatarIcon) || 'ga-avatar ga-av-dog';
    _tempSelectedColor = myAvatarColor;

    localStorage.setItem('arcade_nick', myNickname);
    localStorage.setItem('arcade_avatar_icon', myAvatarIcon);
    localStorage.setItem('arcade_avatar_color', myAvatarColor);
    localStorage.setItem('arcade_user_coins', '0');
    localStorage.setItem('arcade_user_level', '1');
    localStorage.setItem('arcade_user_exp', '0');
    localStorage.removeItem(GAME_STATS_KEY);
    myNicknameColor = '';
    myPurchasedNameColors = [];
    localStorage.removeItem('arcade_name_color');
    localStorage.removeItem('arcade_purchased_name_colors');
    myProfileCard = 'default';
    myPurchasedProfileCards = ['default'];
    localStorage.removeItem('arcade_profile_card');
    localStorage.removeItem('arcade_purchased_profile_cards');
    myChatBubble = 'default';
    myPurchasedChatBubbles = ['default'];
    localStorage.removeItem('arcade_user_chat_bubble');
    localStorage.removeItem('arcade_purchased_chat_bubbles');
    myAvatarFrame = 'default';
    myPurchasedAvatarFrames = ['default'];
    localStorage.removeItem('arcade_user_avatar_frame');
    localStorage.removeItem('arcade_purchased_avatar_frames');
    myVictoryEffect = 'default';
    myPurchasedVictoryEffects = ['default'];
    localStorage.removeItem('arcade_user_victory_effect');
    localStorage.removeItem('arcade_purchased_victory_effects');

    if ($('profile-input-nick')) $('profile-input-nick').value = myNickname;
    _updateHomeUserBar();
    _updateLevelUI();
    _updateCoinsUI();
    _updateProfileModalPreview();
    _renderProfileModalGrids();
    _updateProfileAuthUI(null);

    // 3. 새 게스트 접속자로 Firebase에 즉각 등록 및 친구/초대 리스너 재구독
    try {
      const guestPayload = _getMyPresencePayload();
      if (window.FirebaseLobby && typeof window.FirebaseLobby.registerOnlineUser === 'function') {
        await window.FirebaseLobby.registerOnlineUser(guestPayload);
      }
      if (typeof _resubscribeFirebaseFriendListeners === 'function') {
        _resubscribeFirebaseFriendListeners();
      }
    } catch (err) {
      console.warn('[Auth] 게스트 재등록 실패:', err);
    }

    // 사용자가 명시적으로 로그아웃 버튼을 눌렀을 때만 새로고침 실행
    if (forceReload) {
      window.location.reload();
    }
  }

  // 🌟 OAuth 리다이렉트 콜백 후 URL의 에러 및 상태 파싱
  function _checkOAuthUrlFeedback() {
    const hash = window.location.hash || '';
    const search = window.location.search || '';

    let params = new URLSearchParams(search);
    if (hash && hash.includes('=')) {
      const raw = hash.startsWith('#') ? hash.slice(1) : hash;
      const hashParams = new URLSearchParams(raw);
      if (hashParams.has('error') || hashParams.has('error_description')) {
        params = hashParams;
      }
    }

    if (params.has('error') || params.has('error_description')) {
      const err = params.get('error') || '';
      const desc = params.get('error_description') || '';
      let fullMsg = desc;
      try {
        fullMsg = decodeURIComponent(desc.replace(/\+/g, ' '));
      } catch (decodeErr) {
        console.warn('[OAuth Callback Decode Error]', decodeErr);
      }
      console.warn('[OAuth Callback Error]', err, fullMsg);

      setTimeout(() => {
        showToast('로그인하지 못했어요. 다른 방법으로 시도해 주세요.', 'error', { durationMs: 5000 });
      }, 250);

      // 주소창의 지저분한 hash/query 정리
      if (window.history && window.history.replaceState) {
        window.history.replaceState(null, '', window.location.pathname);
      }
    }
  }

  /* =====================================================================
     🌟 커스텀 확인 / 나가기 다이얼로그 (브라우저 기본 confirm 대체)
     ===================================================================== */
  function showConfirmDialog({
    title = '확인',
    message = '계속 진행할까요?',
    confirmText = '나가기',
    cancelText = '취소',
    icon = 'fa-solid fa-door-open',
    isDanger = true
  } = {}) {
    return new Promise((resolve) => {
      const modal = $('confirm-modal');
      if (!modal) {
        resolve(window.confirm(message));
        return;
      }

      const titleEl = $('confirm-modal-title');
      const msgEl = $('confirm-modal-message');
      const okBtn = $('confirm-modal-ok');
      const cancelBtn = $('confirm-modal-cancel');
      const iconEl = $('confirm-modal-icon');

      if (titleEl) titleEl.textContent = title;
      if (msgEl) msgEl.textContent = message;
      if (okBtn) {
        okBtn.textContent = confirmText;
        okBtn.className = isDanger ? 'btn btn-danger' : 'btn btn-primary';
      }
      if (cancelBtn) cancelBtn.textContent = cancelText;
      if (iconEl) {
        iconEl.innerHTML = `<i class="${icon}"></i>`;
        iconEl.className = `confirm-modal-icon-wrap ${isDanger ? 'danger' : 'primary'}`;
      }

      function cleanup(result) {
        modal.classList.add('hidden');
        modal.removeEventListener('click', onBackdrop);
        okBtn.removeEventListener('click', onOk);
        cancelBtn.removeEventListener('click', onCancel);
        document.removeEventListener('keydown', onKey);
        resolve(result);
      }

      function onOk(e) {
        if (e) e.preventDefault();
        cleanup(true);
      }
      function onCancel(e) {
        if (e) e.preventDefault();
        cleanup(false);
      }
      function onBackdrop(e) {
        if (e.target === modal) cleanup(false);
      }
      function onKey(e) {
        if (e.key === 'Escape') {
          e.preventDefault();
          cleanup(false);
          return;
        }
        if (e.key === 'Enter') {
          e.preventDefault();
          if (document.activeElement === cancelBtn || e.target === cancelBtn) {
            cleanup(false);
          } else {
            cleanup(true);
          }
        }
      }

      okBtn.addEventListener('click', onOk);
      cancelBtn.addEventListener('click', onCancel);
      modal.addEventListener('click', onBackdrop);
      document.addEventListener('keydown', onKey);

      modal.classList.remove('hidden');
    });
  }
  window.showConfirmDialog = showConfirmDialog;

  /* =====================================================================
     📊 게임 전적 시스템 (게임별/전체 전적 로컬 & Supabase 동기화 & 모달)
     ===================================================================== */
  const GAME_STATS_KEY = 'arcade_user_stats';

  const GAME_STATS_META = {
    gomoku: { title: '오목', icon: 'fa-solid fa-chess-board' },
    chess: { title: '체스', icon: 'fa-solid fa-chess' },
    janggi: { title: '장기', icon: 'fa-solid fa-gem' },
    alkkagi: { title: '알까기', icon: 'fa-solid fa-circle-dot' },
    quoridor: { title: '쿼리도', icon: 'fa-solid fa-border-all' },
    baskin31: { title: '배스킨라빈스 31', icon: 'fa-solid fa-ice-cream' },
    wordchain: { title: '끝말잇기', icon: 'fa-solid fa-spell-check' },
    apple: { title: '사과게임', icon: 'fa-solid fa-apple-whole' },
    typing: { title: '타자연습', icon: 'fa-solid fa-keyboard' },
    catchmind: { title: '캐치마인드', icon: 'fa-solid fa-palette' },
    twentyq: { title: '스무고개', icon: 'fa-solid fa-circle-question' },
    yutnori: { title: '윷놀이', icon: 'fa-solid fa-dice' },
    yacht: { title: '요트 다이스', icon: 'fa-solid fa-dice-five' },
    seotda: { title: '섯다', icon: 'fa-solid fa-clone' },
    minesweeper: { title: '지뢰찾기', icon: 'fa-solid fa-bomb' },
    blackjack: { title: '블랙잭', icon: 'fa-solid fa-diamond' },
    codebreaker: { title: '코드 브레이커', icon: 'fa-solid fa-key' },
    tilerummy: { title: '타일 러미', icon: 'fa-solid fa-layer-group' },
    colorone: { title: '컬러원', icon: 'fa-solid fa-swatchbook' },
    onechess: { title: '원 체스', icon: 'fa-solid fa-chess-queen' }
  };

  function _createEmptyStats() {
    const stats = {
      total: { plays: 0, wins: 0, losses: 0, draws: 0 },
      games: {}
    };
    Object.keys(GAME_STATS_META).forEach(key => {
      stats.games[key] = { plays: 0, wins: 0, losses: 0, draws: 0 };
    });
    return stats;
  }

  function _getMyStats() {
    try {
      const raw = localStorage.getItem(GAME_STATS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          if (!parsed.total) parsed.total = { plays: 0, wins: 0, losses: 0, draws: 0 };
          if (!parsed.games) parsed.games = {};
          Object.keys(GAME_STATS_META).forEach(k => {
            if (!parsed.games[k]) parsed.games[k] = { plays: 0, wins: 0, losses: 0, draws: 0 };
          });
          return parsed;
        }
      }
    } catch (_) {}
    return _createEmptyStats();
  }

  // 🌟 클라우드 전적과 로컬 전적의 안전한 병합 (쿠키 삭제 후 로그인 시 전적 초기화 방지)
  function _mergeStats(cloudStats, localStats) {
    if (!cloudStats && !localStats) return _createEmptyStats();
    if (!cloudStats) return localStats;
    if (!localStats) return cloudStats;

    const cloudPlays = (cloudStats.total && cloudStats.total.plays) || 0;
    const localPlays = (localStats.total && localStats.total.plays) || 0;

    // 만약 한쪽에만 플레이 기록이 있다면 그 쪽을 우선 적용
    if (cloudPlays === 0 && localPlays > 0) return localStats;
    if (localPlays === 0) return cloudStats;

    // 둘 다 기록이 있으면 큰 값을 유지하도록 안전 병합
    const merged = _createEmptyStats();
    merged.total.plays = Math.max(cloudPlays, localPlays);
    merged.total.wins = Math.max(cloudStats.total?.wins || 0, localStats.total?.wins || 0);
    merged.total.losses = Math.max(cloudStats.total?.losses || 0, localStats.total?.losses || 0);
    merged.total.draws = Math.max(cloudStats.total?.draws || 0, localStats.total?.draws || 0);

    Object.keys(GAME_STATS_META).forEach(k => {
      const cg = cloudStats.games?.[k] || { plays: 0, wins: 0, losses: 0, draws: 0 };
      const lg = localStats.games?.[k] || { plays: 0, wins: 0, losses: 0, draws: 0 };
      merged.games[k] = {
        plays: Math.max(cg.plays, lg.plays),
        wins: Math.max(cg.wins, lg.wins),
        losses: Math.max(cg.losses, lg.losses),
        draws: Math.max(cg.draws, lg.draws)
      };
    });
    return merged;
  }

  // 🌟 로그인 시 Supabase에서 불러온 계정 프로필 및 전적을 로컬과 UI에만 적용 (서버 쓰기 금지: 읽기/쓰기 분리)
  function _applyLoadedProfile(profile) {
    if (!profile) return;

    // 1. 닉네임 복원
    const prevNick = myNickname;
    if (profile.nickname) {
      myNickname = _sanitizeNickname(profile.nickname, myNickname || '익명');
      localStorage.setItem('arcade_nick', myNickname);
      if ($('profile-input-nick')) $('profile-input-nick').value = myNickname;
      if ($('home-user-name')) $('home-user-name').textContent = myNickname;
    }
    if (prevNick !== myNickname && typeof _resubscribeFirebaseFriendListeners === 'function') {
      _resubscribeFirebaseFriendListeners();
    }

    // 2. 아바타 아이콘 복원
    if (profile.avatarIcon) {
      myAvatarIcon = _sanitizeAvatarIcon(profile.avatarIcon, myAvatarIcon || 'ga-avatar ga-av-dog');
      localStorage.setItem('arcade_avatar_icon', myAvatarIcon);
      _tempSelectedIcon = myAvatarIcon;
    }

    // 3. 아바타 배경 색상 복원
    if (profile.avatarColor) {
      myAvatarColor = _sanitizeHexColor(profile.avatarColor, myAvatarColor || '#38a169');
      localStorage.setItem('arcade_avatar_color', myAvatarColor);
      _tempSelectedColor = myAvatarColor;
    }

    // 4. 보유 코인 복원
    if (typeof profile.coins === 'number' && Number.isFinite(profile.coins)) {
      myCoins = Math.max(0, Math.min(10000000, Math.floor(profile.coins)));
      localStorage.setItem('arcade_user_coins', String(myCoins));
    }

    // 5. 레벨 & 경험치 복원
    if (typeof profile.level === 'number' && profile.level >= 1) {
      myLevel = _sanitizeLevel(profile.level);
      localStorage.setItem('arcade_user_level', String(myLevel));
    }
    if (typeof profile.exp === 'number' && profile.exp >= 0) {
      myExp = _sanitizeExp(profile.exp);
      localStorage.setItem('arcade_user_exp', String(myExp));
    }

    // 6. 🌟 게임 전적(stats) 복원 & 병합 (쿠키/스토리지 삭제 후 로그인 시 완벽 복원!)
    const localStats = _getMyStats();
    const mergedStats = _mergeStats(_sanitizeStatsObject(profile.stats), localStats);
    localStorage.setItem(GAME_STATS_KEY, JSON.stringify(mergedStats));

    // 7. 닉네임 색상 & 구매한 색상 목록 복원 (구매 목록은 상점 실제 ID 집합으로 검증)
    if (profile.nameColor !== undefined) {
      myNicknameColor = _sanitizeNameColor(profile.nameColor) || '';
      if (myNicknameColor) {
        localStorage.setItem('arcade_name_color', myNicknameColor);
      } else {
        localStorage.removeItem('arcade_name_color');
      }
    }
    if (Array.isArray(profile.purchasedNameColors)) {
      myPurchasedNameColors = _sanitizePurchasedList(profile.purchasedNameColors, _VALID_NICKNAME_COLOR_ID_SET, false);
      localStorage.setItem('arcade_purchased_name_colors', JSON.stringify(myPurchasedNameColors));
    }

    // 8. 🎴 프로필 카드 & 구매한 카드 목록 복원
    if (profile.profileCard !== undefined) {
      myProfileCard = _sanitizeProfileCard(profile.profileCard);
      if (myProfileCard && myProfileCard !== 'default') {
        localStorage.setItem('arcade_profile_card', myProfileCard);
      } else {
        localStorage.removeItem('arcade_profile_card');
      }
    }
    if (Array.isArray(profile.purchasedProfileCards)) {
      myPurchasedProfileCards = _sanitizePurchasedList(profile.purchasedProfileCards, _VALID_PROFILE_CARD_ID_SET, true);
      localStorage.setItem('arcade_purchased_profile_cards', JSON.stringify(myPurchasedProfileCards));
    }

    // 9. 💬 말풍선 스킨 & 구매 목록 복원
    if (profile.chatBubble !== undefined) {
      myChatBubble = _sanitizeChatBubble(profile.chatBubble);
      if (myChatBubble && myChatBubble !== 'default') {
        localStorage.setItem('arcade_user_chat_bubble', myChatBubble);
      } else {
        localStorage.removeItem('arcade_user_chat_bubble');
      }
    }
    if (Array.isArray(profile.purchasedChatBubbles)) {
      myPurchasedChatBubbles = _sanitizePurchasedList(profile.purchasedChatBubbles, _VALID_CHAT_BUBBLE_ID_SET, true);
      localStorage.setItem('arcade_purchased_chat_bubbles', JSON.stringify(myPurchasedChatBubbles));
    }

    // 10. 🖼️ 아바타 테두리 & 구매 목록 복원
    if (profile.avatarFrame !== undefined) {
      myAvatarFrame = _sanitizeAvatarFrame(profile.avatarFrame);
      if (myAvatarFrame && myAvatarFrame !== 'default') {
        localStorage.setItem('arcade_user_avatar_frame', myAvatarFrame);
      } else {
        localStorage.removeItem('arcade_user_avatar_frame');
      }
    }
    if (Array.isArray(profile.purchasedAvatarFrames)) {
      myPurchasedAvatarFrames = _sanitizePurchasedList(profile.purchasedAvatarFrames, _VALID_AVATAR_FRAME_ID_SET, true);
      localStorage.setItem('arcade_purchased_avatar_frames', JSON.stringify(myPurchasedAvatarFrames));
    }

    // 11. 🎆 승리 세레머니 연출 & 구매 목록 복원
    if (profile.victoryEffect !== undefined) {
      myVictoryEffect = _sanitizeVictoryEffect(profile.victoryEffect);
      if (myVictoryEffect && myVictoryEffect !== 'default') {
        localStorage.setItem('arcade_user_victory_effect', myVictoryEffect);
      } else {
        localStorage.removeItem('arcade_user_victory_effect');
      }
    }
    if (Array.isArray(profile.purchasedVictoryEffects)) {
      myPurchasedVictoryEffects = _sanitizePurchasedList(profile.purchasedVictoryEffects, _VALID_VICTORY_EFFECT_ID_SET, true);
      localStorage.setItem('arcade_purchased_victory_effects', JSON.stringify(myPurchasedVictoryEffects));
    }

    _updateHomeUserBar();
    _updateCoinsUI();
    _updateLevelUI();
    if (_isShopActive) _renderShopUI();

    // 초대 링크 자동 입장 중 뒤늦게 클라우드 프로필이 로드된 경우 현재 방에도 프로필 반영
    if (currentRoomCode && !isHostPlayer && typeof P2P !== 'undefined' && P2P.isConnected()) {
      P2P.send({
        type: 'guest_update_profile',
        name: myNickname,
        nameColor: myNicknameColor || null,
        profileCard: myProfileCard || 'default',
        avatarIcon: myAvatarIcon,
        avatarColor: myAvatarColor,
        avatarFrame: myAvatarFrame || 'default',
        chatBubble: myChatBubble || 'default',
        victoryEffect: myVictoryEffect || 'default',
        level: myLevel,
        exp: myExp,
        stats: mergedStats
      });
    }
  }

  function _saveMyStats(stats, options = {}) {
    if (!stats || typeof stats !== 'object') return;
    try {
      localStorage.setItem(GAME_STATS_KEY, JSON.stringify(stats));
    } catch (err) {
      console.warn('[Stats] 로컬 전적 저장 실패:', err);
    }

    // Supabase 로그인 상태라면 변경된 stats만 저장 (다른 필드의 구값 덮어쓰기 방지)
    if (!options.skipCloudSave && typeof AppSupabase !== 'undefined' && AppSupabase.getCurrentUser()) {
      const user = AppSupabase.getCurrentUser();
      AppSupabase.saveProfile(user.id, { stats: stats }).then((res) => {
        if (!res || !res.success) {
          console.warn('[Stats] 클라우드 전적 저장 실패:', res && res.error);
        }
      });
    }

    // 대기방에 있다면 P2P 방 참가자들에게 최신 stats 공유
    if (currentRoomCode && roomPlayers.length > 0) {
      const myId = P2P.getMyId();
      const me = roomPlayers.find(p => p.id === myId || (p.isHost && isHostPlayer));
      if (me) me.stats = stats;
      if (isHostPlayer) {
        _broadcastRoomState();
      } else {
        P2P.send({
          type: 'guest_update_profile',
          name: myNickname,
          avatarIcon: myAvatarIcon,
          avatarColor: myAvatarColor,
          level: myLevel,
          exp: myExp,
          stats: stats
        });
      }
    }
  }

  function _recordGameStats(gameKey, resultType, options = {}) { // 'win' | 'lose' | 'draw'
    if (!gameKey) gameKey = selectedGameKey;
    const stats = _getMyStats();

    // 1. 전체 전적
    stats.total.plays = (stats.total.plays || 0) + 1;
    if (resultType === 'win') {
      stats.total.wins = (stats.total.wins || 0) + 1;
    } else if (resultType === 'lose') {
      stats.total.losses = (stats.total.losses || 0) + 1;
    } else if (resultType === 'draw') {
      stats.total.draws = (stats.total.draws || 0) + 1;
    }

    // 2. 게임별 전적
    if (!stats.games[gameKey]) {
      stats.games[gameKey] = { plays: 0, wins: 0, losses: 0, draws: 0 };
    }
    const gStat = stats.games[gameKey];
    gStat.plays = (gStat.plays || 0) + 1;
    if (resultType === 'win') {
      gStat.wins = (gStat.wins || 0) + 1;
    } else if (resultType === 'lose') {
      gStat.losses = (gStat.losses || 0) + 1;
    } else if (resultType === 'draw') {
      gStat.draws = (gStat.draws || 0) + 1;
    }

    _saveMyStats(stats, options);
    return stats;
  }

  function _renderStatsModal(name, avatarIcon, avatarColor, stats, isMe = false, level = 1, profileCard = 'default', nameColor = null, avatarFrame = 'default') {
    const profileCardEl = document.querySelector('.stats-user-profile');
    if (profileCardEl) _applyProfileCardTheme(profileCardEl, profileCard);

    const s = _sanitizeStatsObject(stats) || _createEmptyStats();
    const tot = s.total || { plays: 0, wins: 0, losses: 0, draws: 0 };
    const plays = tot.plays || 0;
    const wins = tot.wins || 0;
    const losses = tot.losses || 0;
    const draws = tot.draws || 0;
    const winRate = plays > 0 ? Math.round((wins / plays) * 100) : 0;

    const avEl = $('stats-user-avatar');
    const nameEl = $('stats-user-name');
    const tagEl = $('stats-user-tag');
    if (avEl) {
      avEl.style.background = _sanitizeHexColor(avatarColor, '#38a169');
      avEl.innerHTML = `<i class="${_sanitizeAvatarIcon(avatarIcon, 'ga-avatar ga-av-dog')}"></i>`;
      if (typeof _applyAvatarFrame === 'function') {
        _applyAvatarFrame(avEl, avatarFrame || (isMe ? myAvatarFrame : 'default'));
      }
    }
    if (nameEl) {
      nameEl.textContent = _sanitizeNickname(name, '플레이어');
      const actualNameColor = _sanitizeNameColor(isMe ? myNicknameColor : nameColor);
      if (actualNameColor === 'rainbow') {
        nameEl.classList.add('nickname-rainbow');
        nameEl.style.removeProperty('color');
        nameEl.style.fontWeight = '900';
      } else if (actualNameColor) {
        nameEl.classList.remove('nickname-rainbow');
        nameEl.style.setProperty('color', actualNameColor, 'important');
        nameEl.style.fontWeight = '800';
      } else {
        nameEl.classList.remove('nickname-rainbow');
        nameEl.style.removeProperty('color');
        nameEl.style.fontWeight = '';
      }
    }
    const levelEl = $('stats-user-level');
    if (levelEl) {
      const lvl = level || 1;
      levelEl.textContent = lvl;
      levelEl.className = `player-level-badge ${_getLevelTierClass(lvl)}`;
      levelEl.style.display = 'inline-flex';
    }
    if (tagEl) {
      tagEl.textContent = '';
      tagEl.style.display = 'none';
    }

    if ($('stats-total-plays')) $('stats-total-plays').textContent = plays;
    if ($('stats-total-wins')) $('stats-total-wins').textContent = wins;
    if ($('stats-total-losses')) $('stats-total-losses').textContent = losses;
    if ($('stats-total-draws')) $('stats-total-draws').textContent = draws;
    if ($('stats-win-rate')) $('stats-win-rate').textContent = `${winRate}%`;

    const gaugeFill = $('stats-gauge-fill');
    if (gaugeFill) gaugeFill.style.width = `${winRate}%`;

    const listEl = $('stats-games-list');
    if (listEl) {
      listEl.innerHTML = Object.entries(GAME_STATS_META).map(([key, meta]) => {
        const g = (s.games && s.games[key]) || { plays: 0, wins: 0, losses: 0, draws: 0 };
        const gPlays = g.plays || 0;
        const gWins = g.wins || 0;
        const gLosses = g.losses || 0;
        const gDraws = g.draws || 0;
        const gRate = gPlays > 0 ? Math.round((gWins / gPlays) * 100) : 0;

        let countDesc = `${gPlays}전 ${gWins}승`;
        if (gDraws > 0) countDesc += ` ${gDraws}무`;
        countDesc += ` ${gLosses}패`;

        const badgeClass = gPlays > 0 ? 'stats-game-rate-badge' : 'stats-game-rate-badge empty';
        const badgeText = gPlays > 0 ? `승률 ${gRate}%` : '기록 없음';

        return `
          <div class="stats-game-row">
            <div class="stats-game-left">
              <div class="stats-game-icon"><i class="${meta.icon}"></i></div>
              <div class="stats-game-info">
                <span class="stats-game-name">${meta.title}</span>
                <span class="stats-game-counts">${countDesc}</span>
              </div>
            </div>
            <div class="stats-game-right">
              <span class="${badgeClass}">${badgeText}</span>
            </div>
          </div>
        `;
      }).join('');
    }
  }

  function _updateStatsModalFriendBtn(targetUser) {
    const btn = $('btn-stats-add-friend');
    if (!btn || !targetUser || !targetUser.name) {
      if (btn) btn.classList.add('hidden');
      return;
    }

    const cleanName = targetUser.name.trim();
    if (cleanName === myNickname) {
      btn.classList.add('hidden');
      return;
    }

    btn.classList.remove('hidden');
    const targetKey = _getUserUniqueKey(targetUser);
    const isFriend = _friendsList.some(f => f.name === cleanName || (f.friendKey && f.friendKey === targetKey));
    const hasSent = _sentFriendRequests.includes(targetKey) || _sentFriendRequests.includes(cleanName);

    if (isFriend) {
      btn.className = 'btn btn-sm btn-stats-friend already-friend';
      btn.innerHTML = '<i class="fa-solid fa-check"></i> <span>친구</span>';
      btn.onclick = (e) => {
        e.stopPropagation();
        showToast(`'${cleanName}'님과는 이미 친구입니다.`, 'info');
      };
    } else if (hasSent) {
      btn.className = 'btn btn-sm btn-stats-friend pending';
      btn.innerHTML = '<i class="fa-solid fa-clock"></i> <span>신청 취소</span>';
      btn.onclick = async (e) => {
        e.stopPropagation();
        const ok = await showConfirmDialog({
          title: '친구 신청 취소',
          message: `'${cleanName}'님에게 보낸 친구 신청을 취소하시겠습니까?`,
          confirmText: '신청 취소',
          cancelText: '닫기',
          icon: 'fa-solid fa-user-xmark',
          isDanger: true
        });
        if (ok) {
          _cancelFriendRequest(targetUser);
        }
      };
    } else {
      btn.className = 'btn btn-primary btn-sm btn-stats-friend';
      btn.innerHTML = '<i class="fa-solid fa-user-plus"></i> <span>친구 신청</span>';
      btn.onclick = (e) => {
        e.stopPropagation();
        _sendFriendRequest(targetUser);
      };
    }
  }

  async function _openPlayerStatsModal(playerData = null) {
    const modal = $('stats-modal');
    if (!modal) return;

    const myId = P2P.getMyId();
    const isMe = !playerData || (playerData.id === myId) || (playerData.isHost && P2P.isHost());
    _currentInspectedPlayer = isMe ? null : playerData;

    const btnFriend = $('btn-stats-add-friend');

    if (isMe) {
      if (btnFriend) btnFriend.classList.add('hidden');

      if (typeof AppSupabase !== 'undefined' && AppSupabase.getCurrentUser()) {
        const user = AppSupabase.getCurrentUser();
        try {
          const profile = await AppSupabase.loadProfile(user.id);
          if (profile) {
            _applyLoadedProfile(profile);
          }
        } catch (err) {
          console.warn('[Stats] 내 전적 클라우드 로드 실패:', err);
        }
      }
      const myStats = _getMyStats();
      _renderStatsModal(myNickname, myAvatarIcon, myAvatarColor, myStats, true, myLevel, myProfileCard, myNicknameColor, myAvatarFrame);
      modal.classList.remove('hidden');
    } else {
      // 상대방
      _updateStatsModalFriendBtn(playerData);

      const targetName = playerData.name || '상대방';
      const targetIcon = _normalizeAvatarIcon(playerData.avatarIcon) || 'ga-avatar ga-av-bear';
      const targetColor = playerData.avatarColor || '#718096';
      const targetLevel = playerData.level || 1;
      const targetCard = playerData.profileCard || 'default';
      const targetNameColor = playerData.nameColor || null;
      const targetFrame = playerData.avatarFrame || 'default';

      // 1) playerData에 stats가 이미 있는 경우
      if (playerData.stats) {
        _renderStatsModal(targetName, targetIcon, targetColor, playerData.stats, false, targetLevel, targetCard, targetNameColor, targetFrame);
      } else {
        // 2) 임시 렌더링 후 Supabase 조회 시도
        _renderStatsModal(targetName, targetIcon, targetColor, _createEmptyStats(), false, targetLevel, targetCard, targetNameColor, targetFrame);
        if (typeof AppSupabase !== 'undefined' && playerData.supabaseId) {
          const userRecord = await AppSupabase.fetchUserStats(playerData.supabaseId);
          if (userRecord && userRecord.stats) {
            playerData.stats = userRecord.stats;
            _renderStatsModal(targetName, targetIcon, targetColor, userRecord.stats, false, userRecord.level || targetLevel, userRecord.profileCard || targetCard, userRecord.nameColor || targetNameColor, userRecord.avatarFrame || targetFrame);
          }
        }
      }
      modal.classList.remove('hidden');
    }
  }

  function _closeStatsModal() {
    _currentInspectedPlayer = null;
    const modal = $('stats-modal');
    if (modal) modal.classList.add('hidden');
  }

  function _initStatsUI() {
    const btnMyStats = $('btn-open-my-stats');
    if (btnMyStats) {
      btnMyStats.addEventListener('click', (e) => {
        e.stopPropagation();
        _closeProfileModal(true);
        _openPlayerStatsModal();
      });
    }

    const btnClose = $('btn-close-stats-modal');
    if (btnClose) btnClose.addEventListener('click', _closeStatsModal);

    const modal = $('stats-modal');
    if (modal) {
      modal.addEventListener('click', (e) => {
        if (e.target === modal) _closeStatsModal();
      });
    }
  }

  /* =====================================================================
     ⚙️ 방 만들기 옵션 (공개/비밀방, 비밀번호, 2~8인 스피너) & 비밀번호 모달
     ===================================================================== */
  function _initCreateRoomOptions() {
    const optPublic = $('opt-room-public');
    const optPrivate = $('opt-room-private');
    const pwdWrap = $('create-password-wrap');
    const btnMinus = $('btn-cap-minus');
    const btnPlus = $('btn-cap-plus');
    const capVal = $('capacity-val');

    if (optPublic && optPrivate && pwdWrap) {
      optPublic.addEventListener('change', () => {
        if (optPublic.checked) pwdWrap.classList.add('hidden');
      });
      optPrivate.addEventListener('change', () => {
        if (optPrivate.checked) {
          pwdWrap.classList.remove('hidden');
          setTimeout(() => {
            if ($('input-create-room-password')) $('input-create-room-password').focus();
          }, 50);
        }
      });
    }

    if (btnMinus && btnPlus && capVal) {
      btnMinus.addEventListener('click', () => {
        Sound.playClick();
        createRoomCapacity = Math.max(2, createRoomCapacity - 1);
        capVal.textContent = `${createRoomCapacity}인`;
      });
      btnPlus.addEventListener('click', () => {
        Sound.playClick();
        createRoomCapacity = Math.min(8, createRoomCapacity + 1);
        capVal.textContent = `${createRoomCapacity}인`;
      });
    }

    // 비밀번호 입력 팝업 이벤트
    const overlayPwd = $('overlay-room-password');
    const btnCancelPwd = $('btn-cancel-pwd');
    const btnConfirmPwd = $('btn-confirm-pwd');
    const inputJoinPwd = $('input-join-password');

    if (btnCancelPwd) {
      btnCancelPwd.addEventListener('click', () => {
        if (overlayPwd) overlayPwd.classList.add('hidden');
        pendingJoinRoomCode = '';
        if (screens.room && screens.room.classList.contains('active') && !currentRoomCode) {
          showScreen('home', false);
          _replaceHistory({ screen: 'home' });
        }
      });
    }

    if (btnConfirmPwd && inputJoinPwd) {
      const doConfirm = () => {
        const pwd = inputJoinPwd.value.trim();
        if (!pwd) {
          showToast('비밀번호를 입력해 주세요.', 'warn');
          return;
        }
        if (overlayPwd) overlayPwd.classList.add('hidden');
        const code = pendingJoinRoomCode;
        pendingJoinRoomCode = '';
        _startJoinRoom(code, pwd);
      };
      btnConfirmPwd.addEventListener('click', doConfirm);
      inputJoinPwd.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') doConfirm();
      });
    }
  }

  function _openPasswordJoinModal(roomCode) {
    _pushHistory({ modal: 'password' }, '#password');
    pendingJoinRoomCode = roomCode;
    const overlayPwd = $('overlay-room-password');
    const inputJoinPwd = $('input-join-password');
    if (overlayPwd) {
      overlayPwd.classList.remove('hidden');
      if (inputJoinPwd) {
        inputJoinPwd.value = '';
        setTimeout(() => inputJoinPwd.focus(), 80);
      }
    }
  }

  /* =====================================================================
     🎮 게임별 세부 설정 (라운드 1~8회 스피너 / 오목·체스 진영 셔플·흑·백 선택)
     ===================================================================== */
  function _initGameExtraSettings() {
    const btnRoundMinus = $('btn-round-minus');
    const btnRoundPlus = $('btn-round-plus');
    const sideButtons = document.querySelectorAll('.side-btn');

    if (btnRoundMinus && btnRoundPlus) {
      btnRoundMinus.addEventListener('click', () => {
        if (!P2P.isHost() && !isHostPlayer && !isDevMode) {
          showToast('방장만 라운드 수를 변경할 수 있습니다.', 'info');
          return;
        }
        selectedGameRounds = Math.max(1, selectedGameRounds - 1);
        if (isDevMode) _devRoundsManual = true;
        _updateGameExtraSettingsUI();
        _broadcastRoomState();
      });

      btnRoundPlus.addEventListener('click', () => {
        if (!P2P.isHost() && !isHostPlayer && !isDevMode) {
          showToast('방장만 라운드 수를 변경할 수 있습니다.', 'info');
          return;
        }
        selectedGameRounds = Math.min(20, selectedGameRounds + 1);
        if (isDevMode) _devRoundsManual = true;
        _updateGameExtraSettingsUI();
        _broadcastRoomState();
      });
    }

    sideButtons.forEach(btn => {
      btn.addEventListener('click', () => {
        if (!P2P.isHost() && !isHostPlayer && !isDevMode) {
          showToast('방장만 진영을 변경할 수 있습니다.', 'info');
          return;
        }
        const side = btn.dataset.side;
        if (side) {
          selectedGameSideMode = side;
          _updateGameExtraSettingsUI();
          _broadcastRoomState();
        }
      });
    });
  }

  function _updateGameExtraSettingsUI() {
    const bar = $('game-extra-settings-bar');
    const roundsItem = $('game-rounds-setting');
    const sideItem = $('game-side-setting');
    const roundVal = $('game-round-val');
    const isHost = P2P.isHost() || isHostPlayer || isDevMode;

    if (!bar || !roundsItem || !sideItem) return;

    // 라운드 지원 게임: 끝말잇기, 캐치마인드, 스무고개, 타자연습 대결
    const isRoundGame = ['wordchain', 'catchmind', 'twentyq', 'typing'].includes(selectedGameKey);
    // 진영 지원 게임: 오목, 체스, 원 체스, 장기, 알까기
    const isSideGame = ['gomoku', 'chess', 'onechess', 'janggi', 'alkkagi'].includes(selectedGameKey);

    const selectPanel = document.querySelector('.game-select-panel');
    if (selectPanel) {
      selectPanel.classList.toggle('has-extra-settings', isRoundGame || isSideGame);
    }

    if (isRoundGame) {
      bar.classList.remove('hidden');
      roundsItem.classList.remove('hidden');
      sideItem.classList.add('hidden');
      if (roundVal) roundVal.textContent = `${selectedGameRounds} 라운드`;
    } else if (isSideGame) {
      bar.classList.remove('hidden');
      roundsItem.classList.add('hidden');
      sideItem.classList.remove('hidden');

      // 체스/오목/장기/알까기 라벨 구분
      const lblBlack = $('side-label-black');
      const lblWhite = $('side-label-white');
      if (selectedGameKey === 'janggi' || selectedGameKey === 'alkkagi') {
        if (lblBlack) lblBlack.textContent = '방장 초';
        if (lblWhite) lblWhite.textContent = '방장 한';
      } else {
        if (lblBlack) lblBlack.textContent = '방장 흑';
        if (lblWhite) lblWhite.textContent = '방장 백';
      }

      document.querySelectorAll('.side-btn').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.side === selectedGameSideMode);
      });
    } else {
      bar.classList.add('hidden');
      roundsItem.classList.add('hidden');
      sideItem.classList.add('hidden');
    }
  }

  /* =====================================================================
     3. 방 생성 및 참가
     ===================================================================== */
  $('btn-create-room').addEventListener('click', () => {
    Sound.playClick();
    _startHostRoom();
  });

  $('btn-join-room').addEventListener('click', () => {
    Sound.playClick();
    const rawVal = $('input-room-code').value;
    const code = String(rawVal || '').replace(/\s+/g, '').trim();
    if (code.length !== 4) {
      showToast('4자리 방 코드를 입력해 주세요.', 'warn');
      return;
    }
    _startJoinRoom(code);
  });

  $('input-room-code').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') $('btn-join-room').click();
  });

  /* ── 방 만들기 실행 (호스트) ── */
  async function _startHostRoom() {
    const isPrivate = $('opt-room-private') && $('opt-room-private').checked;
    let roomPwd = '';
    if (isPrivate) {
      roomPwd = $('input-create-room-password') ? $('input-create-room-password').value.trim() : '';
      if (!roomPwd) {
        showToast('비밀방의 비밀번호를 입력해 주세요.', 'warn');
        if ($('input-create-room-password')) $('input-create-room-password').focus();
        return;
      }
    }

    currentRoomMaxPlayers = createRoomCapacity || 4;
    currentRoomPassword = isPrivate ? roomPwd : '';
    _resetRoomSecurityState();

    showLoading('방을 생성하고 있습니다...');
    isDevMode = false;

    try {
      currentRoomCode = await P2P.host(
        _onHostGuestJoin,
        _onHostGuestLeave
      );

      hideLoading();

      isHostPlayer = true;
      isMyReady = true;
      isMySpectating = false;
      roomPlayers = [{
        id: P2P.getMyId(),
        clientId: myClientId,
        name: myNickname || '익명',
        nameColor: myNicknameColor || null,
        profileCard: myProfileCard || 'default',
        avatarIcon: myAvatarIcon,
        avatarColor: myAvatarColor,
        avatarFrame: myAvatarFrame || 'default',
        chatBubble: myChatBubble || 'default',
        victoryEffect: myVictoryEffect || 'default',
        level: myLevel,
        exp: myExp,
        isHost: true,
        isReady: true,
        isSpectator: false,
        inGame: false,
        stats: _getMyStats()
      }];
      const setupSelVal = $('setup-game-select') ? $('setup-game-select').value : '';
      const chosenGame = (setupSelVal && GAMES[setupSelVal])
        ? setupSelVal
        : ((selectedGameKey && GAMES[selectedGameKey]) ? selectedGameKey : 'gomoku');
      selectedGameKey = chosenGame;

      P2P.onMessage(_onHostReceiveMessage);
      P2P.onDisconnect(_onHostDisconnect);

      // 🌐 Firebase Realtime DB에 방 정보 등록 + onDisconnect 자동 삭제 훅
      if (window.FirebaseLobby && typeof window.FirebaseLobby.registerRoom === 'function') {
        window.FirebaseLobby.registerRoom(
          currentRoomCode,
          myNickname,
          P2P.getMyId(),
          currentRoomMaxPlayers,
          myAvatarIcon,
          myAvatarColor,
          isPrivate,
          !!currentRoomPassword,
          myNicknameColor,
          myLevel,
          myProfileCard,
          selectedGameKey || 'gomoku',
          myAvatarFrame || 'default'
        );
      }

      _resetChatLogs();
      _enterRoomScreen();
      showToast(`방(${currentRoomCode})이 생성되었습니다! (최대 ${currentRoomMaxPlayers}인${isPrivate ? ', 비밀방' : ''})`, 'success');

    } catch (err) {
      hideLoading();
      showToast('방 생성 실패: ' + (err.message || '오류 발생'), 'error');
    }
  }

  /* ── 방 참가 실행 (게스트 - 시도 ID 추적, 초기 상태 ACK 대기, 실패 단계/재시도 지원) ── */
  function _getJoinStageLabel(stage) {
    switch (stage) {
      case 'signaling_init':
      case 'signaling_open':
        return '시그널링 서버 연결';
      case 'signaling_peer_lookup':
        return '방장 조회 (방 코드 확인)';
      case 'webrtc_offer':
        return 'WebRTC 연결 요청';
      case 'webrtc_ice':
      case 'webrtc_connect':
        return 'WebRTC 연결 준비';
      case 'room_ack':
        return '초기 방 상태 수신';
      default:
        return '연결 준비';
    }
  }

  function _isLocalhostEnv() {
    try {
      const h = (window.location && window.location.hostname)
        ? String(window.location.hostname).toLowerCase()
        : '';
      return h === 'localhost' || h === '127.0.0.1' || h === '[::1]' || h === '::1' || h.endsWith('.localhost');
    } catch (err) {
      console.warn('[App] localhost 확인 경고:', err);
      return false;
    }
  }

  async function _startJoinRoom(code, inputPassword = '') {
    const cleanCode = String(code || '').replace(/\s+/g, '').trim();

    // 🛠️ 개발자 테스트 모드 (localhost 환경에서만 0000 입장 허용)
    if (cleanCode === '0000') {
      if (!_isLocalhostEnv()) {
        showToast('개발자 모드는 로컬(localhost) 환경에서만 사용할 수 있어요.', 'warn');
        return;
      }
      isDevMode = true;
      _devRoundsManual = false;
      currentRoomCode = '0000';
      currentRoomMaxPlayers = 8;
      isMySpectating = false;
      roomPlayers = [{
        id: 'dev-player',
        name: myNickname || '개발자',
        avatarIcon: myAvatarIcon || 'fa-solid fa-code',
        avatarColor: myAvatarColor || '#e53e3e',
        level: myLevel || 99,
        exp: myExp || 999,
        isHost: true,
        isReady: true,
        isSpectator: false
      }];
      selectedGameKey = 'wordchain';
      selectedGameRounds = 1;
      isMyReady = true;

      _resetChatLogs();
      _enterRoomScreen();
      showToast('개발자 모드 시작', 'success');
      return;
    }

    // 기존 진행 중이던 접속 시도가 있으면 먼저 정리 (중복 클릭/레이스 방지)
    if (_isJoiningRoom) {
      _clearPendingJoinAck();
      try {
        if (typeof P2P.cancelJoin === 'function') P2P.cancelJoin();
        P2P.destroy();
      } catch (_) {}
    }

    const attemptId = 'join-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6);
    _lastJoinRequest = { code: cleanCode, password: inputPassword || '' };
    _pendingJoinAttemptId = attemptId;
    isDevMode = false;
    _isJoinCancelled = false;
    _isJoiningRoom = true;
    isMySpectating = false;

    console.log(`[App][${attemptId}] join_start`, JSON.stringify({ ts: new Date().toISOString(), roomCode: cleanCode }));
    showLoading(`방(${cleanCode})에 접속하는 중...`, '1/3 시그널링 서버 확인 중...');
    if ($('btn-join-room')) $('btn-join-room').disabled = true;

    try {
      // 메시지 리스너를 join 이전에 미리 등록하여 초기 room_state 유실 방지
      P2P.onMessage(_onGuestReceiveMessage);
      P2P.onDisconnect(_onGuestDisconnect);

      await P2P.join(cleanCode, {
        attemptId,
        onProgress: (prog) => {
          if (_isJoinCancelled || _pendingJoinAttemptId !== attemptId) return;
          if (prog.stage === 'signaling_init') {
            showLoading(`방(${cleanCode})에 접속하는 중...`, `1/3 시그널링 서버 연결 중... (${prog.attempt}/${prog.maxAttempts})`);
          } else if (prog.stage === 'signaling_open' || prog.stage === 'webrtc_offer') {
            showLoading(`방(${cleanCode})에 접속하는 중...`, `2/3 방장 P2P 연결 준비 중... (${prog.attempt}/${prog.maxAttempts})`);
          } else if (prog.stage === 'datachannel_open') {
            showLoading(`방(${cleanCode})에 접속하는 중...`, '3/3 초기 방 상태 수신 중...');
          }
        }
      });

      if (_isJoinCancelled || _pendingJoinAttemptId !== attemptId) {
        if (typeof P2P.cancelJoin === 'function') P2P.cancelJoin();
        P2P.destroy();
        return;
      }

      currentRoomCode = cleanCode;
      currentRoomPassword = inputPassword || '';
      isHostPlayer = false;
      isMyReady = false;
      isMySpectating = false;

      _resetChatLogs();

      // 초기 방 상태(room_state / start_spectate / password_required / wrong_password / room_full) ACK 대기
      const ackPromise = new Promise((resolve, reject) => {
        _clearPendingJoinAck();
        const timer = setTimeout(() => {
          _rejectPendingJoinAck('room_ack', '방장으로부터 초기 방 상태 응답을 받지 못했습니다.');
        }, 5000);
        _pendingJoinAck = { attemptId, resolve, reject, timer };
      });

      const sentHello = P2P.send({
        type: 'guest_hello',
        attemptId,
        id: P2P.getMyId(),
        clientId: myClientId,
        name: myNickname || '익명',
        nameColor: myNicknameColor || null,
        profileCard: myProfileCard || 'default',
        avatarIcon: myAvatarIcon,
        avatarColor: myAvatarColor,
        avatarFrame: myAvatarFrame || 'default',
        chatBubble: myChatBubble || 'default',
        victoryEffect: myVictoryEffect || 'default',
        level: myLevel,
        exp: myExp,
        password: inputPassword || '',
        isSpectator: false,
        stats: _getMyStats()
      });

      if (!sentHello) {
        _rejectPendingJoinAck('room_ack', '방장과의 데이터 채널이 아직 열리지 않았습니다.');
      }

      const ackResult = await ackPromise;

      if (_isJoinCancelled || _pendingJoinAttemptId !== attemptId) {
        P2P.destroy();
        return;
      }

      _isJoiningRoom = false;
      if ($('btn-join-room')) $('btn-join-room').disabled = false;

      if (ackResult && ackResult.outcome === 'handled_exit') {
        console.log(`[App][${attemptId}] join_handled_exit`, JSON.stringify({ ts: new Date().toISOString(), type: ackResult.type }));
        return;
      }

      hideLoading();
      console.log(`[App][${attemptId}] screen_transition_complete`, JSON.stringify({ ts: new Date().toISOString(), roomCode: cleanCode }));

    } catch (err) {
      _isJoiningRoom = false;
      _clearPendingJoinAck();
      currentRoomCode = '';
      if ($('btn-join-room')) $('btn-join-room').disabled = false;

      try {
        if (typeof P2P.cancelJoin === 'function') P2P.cancelJoin();
        P2P.destroy();
      } catch (_) {}

      if (_isJoinCancelled) return;

      const stage = (err && err.stage) ? err.stage : 'webrtc_connect';
      const stageLabel = _getJoinStageLabel(stage);
      const msg = (err && err.message) ? err.message : '호스트를 찾을 수 없거나 응답하지 않습니다.';
      const relayInfo = (err && err.pcStats)
        ? ` · relay:${(err.pcStats.relayProtocols && err.pcStats.relayProtocols.length > 0) ? err.pcStats.relayProtocols.join('/') : 'none'}`
        : '';
      const detailText = `시도 ID: ${attemptId}${relayInfo}`;

      console.warn(`[App][${attemptId}] join_failed`, JSON.stringify({ ts: new Date().toISOString(), stage, errType: err && err.errType, pcStats: err && err.pcStats }));
      showLoadingError(stageLabel, msg, detailText, true);
    }
  }

  /* =====================================================================
     4. 호스트측 P2P 이벤트 및 시스템 메시지 처리
     ===================================================================== */
  function _onHostGuestJoin(peerId) {
    console.log('[Host] 새 게스트 접속:', peerId);
  }

  // 🌟 퇴장 경로 3종(나가기 버튼 / 방 나가기·강퇴 / 연결 끊김) 단일 통합 핸들러
  function _handleGuestExit(peerId, options = {}) {
    const pid = String(peerId || '');
    if (!pid) return;

    const reason = options.reason || 'disconnect'; // 'leave_game' | 'leave_room' | 'kick' | 'disconnect'
    const explicitName = options.explicitName || '';

    if (reason === 'disconnect' && _intentionalLeavePeers.has(pid)) {
      _intentionalLeavePeers.delete(pid);
      return;
    }
    if (reason === 'leave_room' || reason === 'kick') {
      _intentionalLeavePeers.add(pid);
      setTimeout(() => { _intentionalLeavePeers.delete(pid); }, 5000);
    }

    const roomEntry = roomPlayers.find(p => String(p.id) === pid);
    const activeEntry = activeGamePlayers.find(p => String(p.id) === pid);
    const targetPlayer = roomEntry || activeEntry;

    if (!targetPlayer && !explicitName) {
      return;
    }

    const leftName = _sanitizeNickname(explicitName || (targetPlayer ? targetPlayer.name : ''), '플레이어');
    const isInActiveGame = isRoomGameActive && !!activeEntry;

    if (reason === 'disconnect' && isInActiveGame && !isDevMode) {
      if (_pendingReconnects.has(pid)) return;
      console.log('[Host] 인게임 연결 끊김 감지 -> 10초 재연결 대기 시작:', leftName, pid);

      let remainingSec = Math.round(RECONNECT_GRACE_MS / 1000);
      _renderReconnectBanner(pid, leftName, remainingSec);
      P2P.send({
        type: 'player_reconnecting',
        playerId: pid,
        name: leftName,
        remainingSec
      });

      const tickInterval = setInterval(() => {
        remainingSec = Math.max(0, remainingSec - 1);
        const rec = _pendingReconnects.get(pid);
        if (rec) rec.remainingSec = remainingSec;
        if (remainingSec > 0) {
          _renderReconnectBanner(pid, leftName, remainingSec);
        }
      }, 1000);

      const timer = setTimeout(() => {
        _clearPendingReconnect(pid);
        _finalizeHostGuestRemoval(pid, leftName, { removeFromRoom: true, reason: 'disconnect_timeout' });
      }, RECONNECT_GRACE_MS);

      _pendingReconnects.set(pid, {
        player: targetPlayer,
        clientId: targetPlayer && targetPlayer.clientId ? String(targetPlayer.clientId) : '',
        timer,
        tickInterval,
        remainingSec
      });
      return;
    }

    _clearPendingReconnect(pid);
    _finalizeHostGuestRemoval(pid, leftName, {
      removeFromRoom: reason !== 'leave_game',
      reason
    });
  }

  function _finalizeHostGuestRemoval(peerId, leftName, { removeFromRoom, reason }) {
    const pid = String(peerId || '');
    const roomEntry = roomPlayers.find(p => String(p.id) === pid);
    const wasInActiveGame = isRoomGameActive && activeGamePlayers.some(p => String(p.id) === pid);

    console.log('[Host] 게스트 최종 퇴장 처리:', leftName, pid, 'reason:', reason, 'removeFromRoom:', removeFromRoom, 'wasInActiveGame:', wasInActiveGame);

    if (removeFromRoom) {
      _pwFailByPeer.delete(pid);
      _peerChatLastTs.delete(pid);
      roomPlayers = roomPlayers.filter(p => String(p.id) !== pid);
    } else if (roomEntry) {
      roomEntry.isReady = false;
      roomEntry.inGame = false;
      roomEntry.isSpectating = false;
    }

    activeGamePlayers = activeGamePlayers.filter(p => String(p.id) !== pid);
    _readyGamePeers.delete(pid);

    if (wasInActiveGame && currentGameModule && typeof currentGameModule.removePlayer === 'function') {
      try {
        currentGameModule.removePlayer(pid);
      } catch (err) {
        console.warn('[Host] currentGameModule.removePlayer 오류:', err);
      }
    }

    if (removeFromRoom) {
      P2P.send({
        type: 'player_left_room_broadcast',
        playerId: pid,
        name: leftName,
        wasInGame: wasInActiveGame
      });
      _appendChatMessage({ isSystem: true, text: `${leftName}님이 퇴장하셨습니다.` });
      if (wasInActiveGame) _showInGameAlert(`${leftName}님이 방을 나갔습니다.`);
    } else {
      P2P.send({
        type: 'player_left_game_broadcast',
        playerId: pid,
        name: leftName
      });
      if (wasInActiveGame) _showInGameAlert(`${leftName}님이 게임을 나갔습니다.`);
    }

    if (screens.game && screens.game.classList.contains('active')) {
      _renderInGamePlayerSidebar(activeGamePlayers, selectedGameKey);
    }

    _broadcastRoomState();
    _updateRoomUI();

    if (removeFromRoom) {
      if (window.FirebaseLobby && typeof window.FirebaseLobby.updatePlayerCount === 'function') {
        window.FirebaseLobby.updatePlayerCount(currentRoomCode, roomPlayers.length);
      }
      if (reason !== 'kick') {
        showToast(`${leftName}님이 방을 나갔습니다.`, 'warn');
      }
    }
  }

  function _onHostGuestLeave(peerId, explicitName) {
    _handleGuestExit(peerId, { reason: 'disconnect', explicitName });
  }

  function _onHostReceiveMessage(data, senderPeerId) {
    if (!data || typeof data !== 'object') return;

    if (data.type === 'guest_hello') {
      const incomingClientId = data.clientId ? String(data.clientId).slice(0, 64) : '';
      if (_kickedPeerIds.has(String(senderPeerId)) || (incomingClientId && _kickedClientIds.has(incomingClientId))) {
        P2P.send({
          type: 'room_kicked',
          message: '이 방에서 강퇴되어 다시 입장할 수 없어요.'
        }, senderPeerId);
        setTimeout(() => { try { P2P.kickGuest(senderPeerId); } catch (e) { console.warn('[Host] kick close warn:', e); } }, 120);
        return;
      }

      if (currentRoomPassword) {
        const now = Date.now();
        const lockKey = incomingClientId ? `cid:${incomingClientId}` : `peer:${senderPeerId}`;
        const clientRec = _pwFailByClient.get(lockKey);
        if (clientRec && now < clientRec.lockUntil) {
          P2P.send({
            type: 'wrong_password',
            locked: true,
            message: '비밀번호 입력 오류가 반복되어 30초간 입장이 제한되었습니다. 잠시 후 다시 시도하세요.'
          }, senderPeerId);
          setTimeout(() => { try { P2P.kickGuest(senderPeerId); } catch (e) { console.warn('[Host] lock kick warn:', e); } }, 120);
          return;
        }
        if (clientRec && now >= clientRec.lockUntil && clientRec.lockUntil > 0) {
          _pwFailByClient.delete(lockKey);
        }
        if (!data.password) {
          P2P.send({ type: 'password_required', roomCode: currentRoomCode }, senderPeerId);
          return;
        } else if (String(data.password) !== currentRoomPassword) {
          const peerFails = (_pwFailByPeer.get(senderPeerId) || 0) + 1;
          _pwFailByPeer.set(senderPeerId, peerFails);

          const curRec = _pwFailByClient.get(lockKey) || { count: 0, lockUntil: 0 };
          curRec.count += 1;
          const isLocked = curRec.count >= 3 || peerFails >= 3;
          if (isLocked) {
            curRec.lockUntil = now + 30000;
          }
          _pwFailByClient.set(lockKey, curRec);

          P2P.send({
            type: 'wrong_password',
            locked: isLocked,
            message: isLocked
              ? '비밀번호 입력 오류가 반복되어 30초간 연결이 제한되었습니다.'
              : '비밀번호가 일치하지 않습니다.'
          }, senderPeerId);
          if (isLocked) {
            setTimeout(() => { try { P2P.kickGuest(senderPeerId); } catch (e) { console.warn('[Host] pw kick warn:', e); } }, 120);
          }
          return;
        }
        _pwFailByPeer.delete(senderPeerId);
        _pwFailByClient.delete(lockKey);
      }

      let matchedPendingOldId = null;
      if (isRoomGameActive && incomingClientId) {
        _pendingReconnects.forEach((rec, oldId) => {
          if (rec && rec.clientId && rec.clientId === incomingClientId) {
            matchedPendingOldId = oldId;
          }
        });
      }
      if (matchedPendingOldId) {
        _clearPendingReconnect(matchedPendingOldId);
        if (typeof P2P.authorizeGuest === 'function') {
          P2P.authorizeGuest(senderPeerId);
        }
        const roomP = roomPlayers.find(p => String(p.id) === String(matchedPendingOldId));
        if (roomP) roomP.id = senderPeerId;
        const activeP = activeGamePlayers.find(p => String(p.id) === String(matchedPendingOldId));
        if (activeP) activeP.id = senderPeerId;
        if (currentGameModule && typeof currentGameModule.replacePlayerId === 'function') {
          try { currentGameModule.replacePlayerId(matchedPendingOldId, senderPeerId); } catch (e) { console.warn('[Host] replacePlayerId warn:', e); }
        }
        const reconnectedName = (roomP && roomP.name) || _sanitizeNickname(data.name, '플레이어');
        P2P.send({
          type: 'player_reconnected',
          oldPlayerId: matchedPendingOldId,
          newPlayerId: senderPeerId,
          name: reconnectedName
        });
        P2P.send({
          type: 'reconnect_resume',
          roomCode: currentRoomCode,
          game: selectedGameKey,
          players: activeGamePlayers,
          targetRounds: selectedGameRounds,
          sideMode: selectedGameSideMode
        }, senderPeerId);
        setTimeout(() => {
          if (currentGameModule && typeof currentGameModule.sendSnapshotTo === 'function') {
            currentGameModule.sendSnapshotTo(senderPeerId);
          }
        }, 180);
        _broadcastRoomState();
        _renderInGamePlayerSidebar(activeGamePlayers, selectedGameKey);
        showToast(`${reconnectedName}님이 다시 연결되었어요.`, 'success');
        return;
      }

      const isJoiningMidGame = isRoomGameActive && activeGamePlayers.length > 0;
      const existingIdx = roomPlayers.findIndex(p => String(p.id) === String(senderPeerId));

      if (existingIdx === -1 && roomPlayers.length >= currentRoomMaxPlayers) {
        P2P.send({ type: 'room_full', message: `방 인원이 가득 찼습니다 (최대 ${currentRoomMaxPlayers}명).` }, senderPeerId);
        return;
      }

      if (typeof P2P.authorizeGuest === 'function') {
        P2P.authorizeGuest(senderPeerId);
      }

      const selectedGameDef = GAMES[selectedGameKey];
      const maxActiveForGame = (selectedGameDef && selectedGameDef.maxPlayers) || currentRoomMaxPlayers || 8;
      const currentActiveCount = roomPlayers.filter((p, idx) => idx !== existingIdx && !p.isSpectator).length;
      const isOverGameCapacity = currentActiveCount >= maxActiveForGame;

      const newPlayerObj = _normalizeIncomingPlayer({
        ...data,
        id: senderPeerId,
        clientId: incomingClientId,
        isHost: false,
        isBot: false,
        isReady: false,
        inGame: false,
        isSpectator: isJoiningMidGame || isOverGameCapacity || !!data.isSpectator
      }, senderPeerId);

      if (existingIdx !== -1) {
        roomPlayers[existingIdx] = newPlayerObj;
      } else {
        roomPlayers.push(newPlayerObj);
      }
      _reorderRoomPlayersWithHostFirst();

      if (isJoiningMidGame) {
        console.log('[Host] 게임 진행 중 새 게스트 관전 모드 진입:', data.name, senderPeerId);
        P2P.send({
          type: 'start_spectate',
          game: selectedGameKey,
          players: activeGamePlayers,
          targetRounds: selectedGameRounds,
          sideMode: selectedGameSideMode,
          isSpectator: true
        }, senderPeerId);

        if (screens.game.classList.contains('active')) {
          _renderInGamePlayerSidebar(activeGamePlayers, selectedGameKey);
          _showInGameAlert(`${data.name || '새 관전자'}님이 관전을 시작했습니다.`);
        }

        setTimeout(() => {
          if (currentGameModule && typeof currentGameModule.sendSnapshotTo === 'function') {
            currentGameModule.sendSnapshotTo(senderPeerId);
          }
        }, 150);
      }

      _broadcastRoomState();
      _updateRoomUI();

      if (window.FirebaseLobby && typeof window.FirebaseLobby.updatePlayerCount === 'function') {
        window.FirebaseLobby.updatePlayerCount(currentRoomCode, roomPlayers.length);
      }

      if (isOverGameCapacity && !isJoiningMidGame) {
        showToast(`${newPlayerObj.name}님이 관전자로 입장했어요. (${selectedGameDef ? selectedGameDef.title : '현재 게임'} ${maxActiveForGame}인 제한)`, 'info');
      } else {
        showToast(`${data.name || '새 플레이어'}님이 참가했습니다!`, 'success');
      }

    } else if (data.type === 'guest_update_profile') {
      const player = roomPlayers.find(p => String(p.id) === String(senderPeerId));
      if (player) {
        if (data.name) player.name = _sanitizeNickname(data.name, player.name || '익명');
        if (data.nameColor !== undefined) player.nameColor = _sanitizeNameColor(data.nameColor) || null;
        if (data.profileCard !== undefined) player.profileCard = _sanitizeProfileCard(data.profileCard);
        if (data.avatarIcon) player.avatarIcon = _sanitizeAvatarIcon(data.avatarIcon, player.avatarIcon);
        if (data.avatarColor) player.avatarColor = _sanitizeHexColor(data.avatarColor, player.avatarColor);
        if (data.avatarFrame !== undefined) player.avatarFrame = _sanitizeAvatarFrame(data.avatarFrame);
        if (data.chatBubble !== undefined) player.chatBubble = _sanitizeChatBubble(data.chatBubble);
        if (data.victoryEffect !== undefined) player.victoryEffect = _sanitizeVictoryEffect(data.victoryEffect);
        if (typeof data.level === 'number') player.level = _sanitizeLevel(data.level);
        if (typeof data.exp === 'number') player.exp = _sanitizeExp(data.exp);
        if (data.stats) player.stats = _sanitizeStatsObject(data.stats);

        const ap = activeGamePlayers.find(p => String(p.id) === String(senderPeerId));
        if (ap) {
          ap.name = player.name;
          ap.nameColor = player.nameColor;
          ap.profileCard = player.profileCard;
          ap.avatarIcon = player.avatarIcon;
          ap.avatarColor = player.avatarColor;
          ap.avatarFrame = player.avatarFrame;
          ap.chatBubble = player.chatBubble;
          ap.victoryEffect = player.victoryEffect;
        }

        _broadcastRoomState();
        _updateRoomUI();
      }

    } else if (data.type === 'guest_leave_room') {
      _handleGuestExit(senderPeerId, { reason: 'leave_room', explicitName: data.name });

    } else if (data.type === 'toggle_ready') {
      const player = roomPlayers.find(p => p.id === senderPeerId);
      if (player) {
        const wantReady = (typeof data.isReady === 'boolean') ? data.isReady : !player.isReady;
        if (wantReady && player.isSpectator) {
          const maxP = (GAMES[selectedGameKey] && GAMES[selectedGameKey].maxPlayers) || 8;
          const activeCount = roomPlayers.filter(p => !p.isSpectator).length;
          if (activeCount >= maxP) {
            _broadcastRoomState();
            _updateRoomUI();
            return;
          }
          player.isSpectator = false;
        }
        player.isReady = wantReady;
        _broadcastRoomState();
        _updateRoomUI();
      }

    } else if (data.type === 'toggle_spectate') {
      const player = roomPlayers.find(p => p.id === senderPeerId);
      if (player) {
        const wantSpec = (typeof data.isSpectator === 'boolean') ? data.isSpectator : !player.isSpectator;
        if (!wantSpec && player.isSpectator) {
          const maxP = (GAMES[selectedGameKey] && GAMES[selectedGameKey].maxPlayers) || 8;
          const activeCount = roomPlayers.filter(p => !p.isSpectator).length;
          if (activeCount >= maxP) {
            _broadcastRoomState();
            _updateRoomUI();
            return;
          }
        }
        player.isSpectator = wantSpec;
        if (player.isSpectator) {
          player.isReady = false;
        }
        _broadcastRoomState();
        _updateRoomUI();
      }

    } else if (data.type === 'guest_leave_game') {
      _handleGuestExit(senderPeerId, { reason: 'leave_game', explicitName: data.name });

    } else if (data.type === 'game_client_ready') {
      if (!isRoomGameActive || (data.game && data.game !== selectedGameKey)) return;
      P2P.send({ type: 'game_ready_ack', game: selectedGameKey, launchSeq: data.launchSeq || 0 }, senderPeerId);
      if (_isCurrentGameInitialized && currentGameModule && typeof currentGameModule.sendSnapshotTo === 'function') {
        try { currentGameModule.sendSnapshotTo(senderPeerId); } catch (e) { console.warn('[Host] ready snapshot warn:', e); }
      } else {
        _readyGamePeers.add(String(senderPeerId));
      }

    } else if (data.type === 'rematch_request') {
      const reqPlayer = roomPlayers.find(p => String(p.id) === String(senderPeerId));
      const reqName = (reqPlayer && reqPlayer.name) || _sanitizeNickname(data.name, '상대방');
      showToast(`${reqName}님이 한 판 더를 요청했어요.`, 'info');

    } else if (data.type === 'chat_msg') {
      const verifiedPlayer = roomPlayers.find(p => String(p.id) === String(senderPeerId));
      if (!verifiedPlayer) return;
      const nowTs = Date.now();
      const lastTs = _peerChatLastTs.get(senderPeerId) || 0;
      if (nowTs - lastTs < 650) return;
      let cleanText = String(data.text || '').replace(/[\r\n\t\x00-\x1f\x7f]/g, ' ').trim().slice(0, 120);
      if (!cleanText) return;
      _peerChatLastTs.set(senderPeerId, nowTs);
      BAD_WORDS.forEach(word => {
        cleanText = cleanText.replace(new RegExp(word, 'gi'), '***');
      });
      const bubbleItem = SHOP_CHAT_BUBBLES.find(b => b.id === _sanitizeChatBubble(verifiedPlayer.chatBubble));
      const verifiedBubbleCls = (bubbleItem && bubbleItem.bubbleClass && bubbleItem.bubbleClass !== 'bubble-default') ? bubbleItem.bubbleClass : '';
      const nowD = new Date();
      const verifiedMsg = {
        type: 'chat_msg',
        senderId: senderPeerId,
        senderName: verifiedPlayer.name,
        senderNameColor: _sanitizeNameColor(verifiedPlayer.nameColor) || null,
        isHost: false,
        text: cleanText,
        time: `${String(nowD.getHours()).padStart(2, '0')}:${String(nowD.getMinutes()).padStart(2, '0')}`,
        chatBubbleClass: verifiedBubbleCls
      };
      // 호스트 화면에 표시 후 다른 게스트들에게만 릴레이 브로드캐스트
      _appendChatMessage(verifiedMsg, false);
      P2P.send(verifiedMsg, null, senderPeerId);
    } else if (data.type === 'profile_emoji') {
      const verifiedPlayer = roomPlayers.find(p => String(p.id) === String(senderPeerId));
      if (!verifiedPlayer) return;
      const safeEmojiSrc = _sanitizeEmojiSrc(data.emojiSrc);
      if (!safeEmojiSrc) return;
      const verifiedEmojiMsg = {
        type: 'profile_emoji',
        senderId: senderPeerId,
        emojiSrc: safeEmojiSrc,
        emojiKey: String(data.emojiKey || '').slice(0, 8)
      };
      // 🌟 호스트 화면에 이모지 표시 후 다른 게스트들에게 릴레이 전송!
      _showProfileEmoji(senderPeerId, safeEmojiSrc, verifiedEmojiMsg.emojiKey);
      P2P.send(verifiedEmojiMsg, null, senderPeerId);
    }
  }

  function _enforceGameCapacitySpectators() {
    const gDef = GAMES[selectedGameKey];
    const maxP = (gDef && gDef.maxPlayers) || 8;
    let activeCount = 0;
    let demoted = 0;
    roomPlayers.forEach((p) => {
      if (p.isSpectator) return;
      if (activeCount < maxP) {
        activeCount++;
      } else {
        p.isSpectator = true;
        p.isReady = false;
        demoted++;
      }
    });
    return demoted;
  }

  function _broadcastRoomState() {
    P2P.send({
      type: 'room_state',
      roomCode: currentRoomCode,
      players: roomPlayers,
      maxPlayers: currentRoomMaxPlayers,
      selectedGame: selectedGameKey,
      gameRounds: selectedGameRounds,
      gameSideMode: selectedGameSideMode,
      isGameActive: isRoomGameActive,
      activePlayerIds: activeGamePlayers.map(p => p.id)
    });
    // 👥 전체 참가자 목록 브로드캐스트
    P2P.send({
      type: 'UPDATE_PARTICIPANTS',
      list: roomPlayers,
      isGameActive: isRoomGameActive,
      activePlayerIds: activeGamePlayers.map(p => p.id)
    });

    // 🌟 방장 화면에서도 게임 중일 때 사이드바 즉시 리렌더링
    if (screens.game.classList.contains('active')) {
      _renderInGamePlayerSidebar(activeGamePlayers, selectedGameKey);
    }
  }

  /* =====================================================================
     5. 게스트측 P2P 시스템 메시지 처리
     ===================================================================== */
  function _onGuestReceiveMessage(data) {
    if (!data || typeof data !== 'object') return;

    if (data.type === 'password_required') {
      _resolvePendingJoinAck('handled_exit', 'password_required');
      hideLoading();
      const targetCode = data.roomCode || currentRoomCode;
      currentRoomCode = '';
      P2P.destroy();
      _openPasswordJoinModal(targetCode);
      return;

    } else if (data.type === 'wrong_password') {
      _resolvePendingJoinAck('handled_exit', 'wrong_password');
      hideLoading();
      currentRoomCode = '';
      P2P.destroy();
      showToast(data.message || '비밀번호가 일치하지 않습니다.', 'error');
      showScreen('home');
      return;

    } else if (data.type === 'room_state') {
      const prevGameKey = selectedGameKey;
      currentRoomCode = data.roomCode;
      roomPlayers = Array.isArray(data.players)
        ? data.players.map(p => _normalizeIncomingPlayer(p)).filter(Boolean)
        : [];
      if (data.maxPlayers) currentRoomMaxPlayers = data.maxPlayers;
      selectedGameKey = data.selectedGame || 'gomoku';
      _prefetchGameAssets(selectedGameKey);
      if (prevGameKey && selectedGameKey && prevGameKey !== selectedGameKey && screens.room && screens.room.classList.contains('active')) {
        const gameName = GAMES[selectedGameKey] ? GAMES[selectedGameKey].title : selectedGameKey;
        showToast(`방장이 게임을 [${gameName}](으)로 변경했습니다.`, 'info');
      }
      if (prevGameKey !== selectedGameKey && typeof _syncOnlinePresence === 'function') {
        _syncOnlinePresence();
      }
      if (typeof data.gameRounds === 'number') selectedGameRounds = data.gameRounds;
      if (data.gameSideMode) selectedGameSideMode = data.gameSideMode;
      _updateGameExtraSettingsUI();
      isRoomGameActive = !!data.isGameActive;
      if (Array.isArray(data.activePlayerIds) && data.activePlayerIds.length > 0) {
        const mapped = data.activePlayerIds.map(id => roomPlayers.find(p => String(p.id) === String(id))).filter(Boolean);
        if (mapped.length > 0) activeGamePlayers = mapped;
      } else if (!isRoomGameActive) {
        activeGamePlayers = [];
      }

      const myId = P2P.getMyId();
      const me = roomPlayers.find(p => !p.isHost && (myId ? String(p.id) === String(myId) : (p.name === myNickname)));
      isMyReady = me ? !!me.isReady : false;
      isMySpectating = me ? !!me.isSpectator : false;

      if ($('room-code-display')) $('room-code-display').textContent = currentRoomCode;

      // 🎮 현재 게임 화면(screen-game)에 있을 때는 사이드바 갱신, 아니면 방 UI 갱신
      if (screens.game.classList.contains('active')) {
        _renderInGamePlayerSidebar(activeGamePlayers, selectedGameKey);
      } else if (!screens.room.classList.contains('active')) {
        _enterRoomScreen();
      } else {
        _updateRoomUI();
      }
      _resolvePendingJoinAck('entered', 'room_state');

    } else if (data.type === 'UPDATE_PARTICIPANTS') {
      // 👥 실시간 참가자 목록 동기화 수신
      if (Array.isArray(data.list)) {
        roomPlayers = data.list.map(p => _normalizeIncomingPlayer(p)).filter(Boolean);
        if (typeof data.isGameActive === 'boolean') {
          isRoomGameActive = data.isGameActive;
        }
        if (Array.isArray(data.activePlayerIds) && data.activePlayerIds.length > 0) {
          const mapped = data.activePlayerIds.map(id => roomPlayers.find(p => String(p.id) === String(id))).filter(Boolean);
          if (mapped.length > 0) activeGamePlayers = mapped;
        } else if (!isRoomGameActive) {
          activeGamePlayers = [];
        }

        const myId = P2P.getMyId();
        const me = roomPlayers.find(p => !p.isHost && (myId ? String(p.id) === String(myId) : (p.name === myNickname)));
        if (me) {
          isMyReady = !!me.isReady;
          isMySpectating = !!me.isSpectator;
        }
        
        if (screens.game.classList.contains('active')) {
          _renderInGamePlayerSidebar(activeGamePlayers, selectedGameKey);
        } else {
          _updateRoomUI();
        }
      }

    } else if (data.type === 'room_full') {
      _resolvePendingJoinAck('handled_exit', 'room_full');
      hideLoading();
      currentRoomCode = '';
      showToast(data.message || '방이 가득 찼습니다.', 'error');
      P2P.destroy();
      showScreen('home');

    } else if (data.type === 'room_kicked') {
      _resolvePendingJoinAck('handled_exit', 'room_kicked');
      hideLoading();
      currentRoomCode = '';
      showToast(data.message || '이 방에서 강퇴되어 다시 입장할 수 없어요.', 'error');
      P2P.destroy();
      showScreen('home');

    } else if (data.type === 'game_ready_ack') {
      _clearGuestReadyTimers();

    } else if (data.type === 'player_reconnecting') {
      const pid = String(data.playerId || '');
      let sec = Number(data.remainingSec) || 10;
      const pname = _sanitizeNickname(data.name, '상대');
      _renderReconnectBanner(pid, pname, sec);
      const prevIv = _remoteReconnectTimers.get(pid);
      if (prevIv) clearInterval(prevIv);
      const iv = setInterval(() => {
        sec = Math.max(0, sec - 1);
        if (sec > 0) _renderReconnectBanner(pid, pname, sec);
        else { clearInterval(iv); _remoteReconnectTimers.delete(pid); }
      }, 1000);
      _remoteReconnectTimers.set(pid, iv);

    } else if (data.type === 'player_reconnected') {
      const oldId = String(data.oldPlayerId || '');
      const newId = String(data.newPlayerId || '');
      _clearReconnectBanner(oldId);
      if (oldId && newId && oldId !== newId) {
        const rp = roomPlayers.find(p => String(p.id) === oldId);
        if (rp) rp.id = newId;
        const ap = activeGamePlayers.find(p => String(p.id) === oldId);
        if (ap) ap.id = newId;
        if (currentGameModule && typeof currentGameModule.replacePlayerId === 'function') {
          try { currentGameModule.replacePlayerId(oldId, newId); } catch (e) { console.warn('[Guest] replacePlayerId warn:', e); }
        }
      }
      if (screens.game && screens.game.classList.contains('active')) {
        _renderInGamePlayerSidebar(activeGamePlayers, selectedGameKey);
      }
      showToast(`${_sanitizeNickname(data.name, '상대')}님이 다시 연결되었어요.`, 'success');

    } else if (data.type === 'reconnect_resume') {
      _isGuestReconnecting = false;
      _clearReconnectBanner('self');
      hideLoading();
      selectedGameKey = data.game || selectedGameKey;
      if (Array.isArray(data.players) && data.players.length > 0) {
        activeGamePlayers = data.players;
      }
      isRoomGameActive = true;
      if (typeof data.targetRounds === 'number') selectedGameRounds = data.targetRounds;
      if (data.sideMode) selectedGameSideMode = data.sideMode;
      _resolvePendingJoinAck('entered', 'reconnect_resume');
      if (screens.game && screens.game.classList.contains('active')) {
        _renderInGamePlayerSidebar(activeGamePlayers, selectedGameKey);
      }
      showToast('게임에 다시 연결되었어요.', 'success');

    } else if (data.type === 'start_spectate') {
      _resolvePendingJoinAck('entered', 'start_spectate');
      console.log('[Guest] start_spectate 수신 -> 관전 모드로 게임 진입:', data.game);
      selectedGameKey = data.game;
      activeGamePlayers = data.players || [];
      isRoomGameActive = true; roomPlayers.forEach(p => p.isSpectating = undefined);
      if (typeof data.targetRounds === 'number') selectedGameRounds = data.targetRounds;
      if (data.sideMode) selectedGameSideMode = data.sideMode;
      _launchGame(data.game, activeGamePlayers, data.startWord, selectedGameRounds, selectedGameSideMode, true /* isSpectator */, data.launchSeq || 0);
      showToast('[관전 모드] 진행 중인 게임의 실시간 관전을 시작합니다.', 'info');

    } else if (data.type === 'start_game') {
      console.log('[Guest] start_game 수신 -> 게임 실행:', data.game);
      selectedGameKey = data.game;
      activeGamePlayers = data.players || [...roomPlayers];
      isRoomGameActive = true;
      if (typeof data.targetRounds === 'number') selectedGameRounds = data.targetRounds;
      if (data.sideMode) selectedGameSideMode = data.sideMode;
      _launchGame(data.game, activeGamePlayers, data.startWord, selectedGameRounds, selectedGameSideMode, false, data.launchSeq || 0);

    } else if (data.type === 'return_to_room') {
      _hideResultOverlay();
      _exitGameToRoom();

    } else if (data.type === 'player_left_game_broadcast') {
      _handleGuestRemotePlayerRemoved(data.playerId, data.name, { removeFromRoom: false });

    } else if (data.type === 'player_left_room_broadcast') {
      _handleGuestRemotePlayerRemoved(data.playerId, data.name, { removeFromRoom: true });

    } else if (data.type === 'KICK') {
      // 🚫 방장에 의해 강퇴 처리
      if (!data.targetId || data.targetId === P2P.getMyId()) {
        showToast(data.reason || '방장에 의해 강퇴되었습니다.', 'error', { forceToast: true });
        _leaveRoom();
      }

    } else if (data.type === 'DELEGATE_HOST') {
      console.log('[Guest] DELEGATE_HOST 패킷 수신:', data);
      _isMigratingHost = true;

      const myId = String(P2P.getMyId() || '');
      const targetHostId = data.targetHostId ? String(data.targetHostId) : '';
      const targetHostName = _sanitizeNickname(data.targetHostName, '방장');
      const roomCode = data.roomCode || currentRoomCode;
      const oldHostLeft = !!data.oldHostLeft;
      const guests = roomPlayers.filter(p => !p.isHost && (oldHostLeft ? (data.oldHostId ? String(p.id) !== String(data.oldHostId) : p.name !== data.oldHostName) : true));
      const myIdxInGuests = guests.findIndex(p => (myId && p.id) ? String(p.id) === myId : (p.name === myNickname));
      const amINewHost = (targetHostId && myId)
        ? (targetHostId === myId)
        : ((targetHostName && targetHostName === myNickname) || (myIdxInGuests === 0));

      // 인게임 중인 경우 안전하게 대기실로 복귀
      if (currentGameModule) {
        try { currentGameModule.destroy(); } catch (e) { console.warn('[Guest] delegate destroy warn:', e); }
        currentGameModule = null;
      }
      if ($('game-content')) $('game-content').innerHTML = '';
      const overlayCount = $('overlay-countdown');
      if (overlayCount) overlayCount.classList.add('hidden');
      _hideResultOverlay();
      isRoomGameActive = false;
      activeGamePlayers = [];

      if (amINewHost) {
        // 🌟 내가 새로운 방장으로 승격!
        showToast('👑 방장으로 위임되었습니다!', 'success');
        _appendChatMessage({ isSystem: true, text: `👑 ${myNickname}님이 새로운 방장이 되었습니다!` });

        P2P.destroy();
        _promoteToHost(roomCode, oldHostLeft, { id: data.oldHostId, name: data.oldHostName });

      } else {
        // 👥 다른 게스트: 새 방장에게 재연결
        showToast(`👑 ${targetHostName}님이 새 방장이 되었습니다. 재연결 중...`, 'info');
        _appendChatMessage({ isSystem: true, text: `👑 ${targetHostName}님이 새로운 방장이 되었습니다.` });

        P2P.destroy();
        setTimeout(() => {
          _reconnectAsGuest(roomCode, targetHostName);
        }, 1200);
      }

    } else if (data.type === 'host_left_room') {
      // 🚪 방장이 방을 나감 -> 모든 참가자 로비/홈으로 자동 퇴장
      showToast(data.message || '방장이 퇴장하여 방이 종료되었습니다.', 'error', { forceToast: true });
      _leaveRoom();

    } else if (data.type === 'chat_msg') {
      // 내가 보낸 메시지의 에코 반사인 경우 무시
      if (data.senderId && data.senderId === P2P.getMyId()) return;
      // 상대방이 보낸 채팅 메시지 수신 및 렌더링
      _appendChatMessage(data, false);
    } else if (data.type === 'profile_emoji') {
      // 🌟 게스트 수신부: 내가 보낸 이모지의 에코 반사는 무시하고 허용 URL만 표시
      if (data.senderId && data.senderId === P2P.getMyId()) return;
      const safeEmojiSrc = _sanitizeEmojiSrc(data.emojiSrc);
      if (!safeEmojiSrc) return;
      _showProfileEmoji(data.senderId, safeEmojiSrc, data.emojiKey);
    }
  }

  

  /* =====================================================================
     실시간 채팅 기능 (방 & 인게임 양방향 동기화)
     ===================================================================== */
/* =====================================================================
     실시간 채팅 기능 (방 & 인게임 양방향 동기화)
     ===================================================================== */
  const BAD_WORDS = ['시발', '씨발', '병신', '개새끼', '존나', '지랄', '엠창', '느금']; // 필요에 따라 단어 추가
  let _lastChatTime = 0;
  const CHAT_COOLDOWN = 1000; // 1초 쿨타임

  function _sendChatText(rawText) {
    const text = String(rawText || '').trim();
    if (!text) return false;

    // 1. 도배 제한 (1초 쿨타임 검사)
    const nowTs = Date.now();
    if (nowTs - _lastChatTime < CHAT_COOLDOWN) {
      if (typeof showToast === 'function') {
        showToast('메시지를 너무 빠르게 보낼 수 없습니다.', 'warn');
      }
      return false;
    }

    // 2. 욕설 검열 (*로 치환)
    let cleanText = text;
    BAD_WORDS.forEach(word => {
      const regex = new RegExp(word, 'gi');
      cleanText = cleanText.replace(regex, '***');
    });

    _lastChatTime = nowTs;

    const now = new Date();
    const hours = String(now.getHours()).padStart(2, '0');
    const minutes = String(now.getMinutes()).padStart(2, '0');
    const timeStr = `${hours}:${minutes}`;

    const myBubbleItemForSend = SHOP_CHAT_BUBBLES.find(b => b.id === myChatBubble);
    const myBubbleClassForSend = (myBubbleItemForSend && myBubbleItemForSend.bubbleClass && myBubbleItemForSend.bubbleClass !== 'bubble-default') ? myBubbleItemForSend.bubbleClass : '';

    const msgObj = {
      type: 'chat_msg',
      senderId: P2P.getMyId() || (isDevMode ? 'dev-player' : ''),
      senderName: myNickname,
      senderNameColor: myNicknameColor || null,
      isHost: P2P.isHost() || isDevMode,
      text: cleanText, // 검열된 텍스트 적용
      time: timeStr,
      chatBubbleClass: myBubbleClassForSend
    };

    // 내 화면에 메시지 렌더링
    _appendChatMessage(msgObj, true);

    // P2P 전송
    if (!isDevMode) P2P.send(msgObj);
    return true;
  }

  function _sendChatMessage(inputElId) {
    const inputEl = $(inputElId);
    if (!inputEl) return;
    if (_sendChatText(inputEl.value)) {
      // 입력창 비우기 및 포커스 유지
      inputEl.value = '';
      inputEl.focus();
    }
  }

  function _appendChatMessage(data, isMe) {
    if (!data || !data.text) return;

    const targetContainers = [
      $('room-chat-messages'),
      $('game-chat-messages')
    ];

    if (data.isSystem) {
      targetContainers.forEach(container => {
        if (!container) return;
        const sysEl = document.createElement('div');
        sysEl.className = 'chat-system-msg';
        sysEl.textContent = data.text;
        container.appendChild(sysEl);
        container.scrollTop = container.scrollHeight;
      });
      return;
    }

    const isHost = !!data.isHost;
    const senderName = _sanitizeNickname(data.senderName, '플레이어');
    const senderColor = _sanitizeNameColor(isMe ? myNicknameColor : data.senderNameColor);
    const time = String(data.time || '').slice(0, 16);

    _lastGameChatEntry = { senderName: isMe ? _sanitizeNickname(myNickname, '나') : senderName, text: String(data.text), isSystem: false };
    window.dispatchEvent(new CustomEvent('gachi:game-chat', { detail: _lastGameChatEntry }));

    // 말풍선 스킨 클래스 - 내 메시지면 내 설정, 상대 메시지면 허용된 bubbleClass만 사용
    const myBubbleItem = SHOP_CHAT_BUBBLES.find(b => b.id === myChatBubble);
    const myBubbleClass = (myBubbleItem && myBubbleItem.bubbleClass && myBubbleItem.bubbleClass !== 'bubble-default') ? myBubbleItem.bubbleClass : '';
    const senderBubbleClass = _sanitizeChatBubbleClass(data.chatBubbleClass);

    const senderKey = isMe ? '__me__' : `${senderName}|${String(data.senderId || '')}`;

    targetContainers.forEach(container => {
      if (!container) return;

      const prev = container.lastElementChild;
      const isSameGroup = Boolean(
        prev &&
        prev.classList &&
        prev.classList.contains('chat-msg') &&
        prev.dataset.senderKey === senderKey &&
        time !== '' &&
        prev.dataset.msgTime === time
      );
      if (isSameGroup) {
        prev.classList.add('hide-time');
      }

      const msgEl = document.createElement('div');
      msgEl.className = 'chat-msg ' + (isMe ? 'me' : 'other') + (isSameGroup ? ' is-grouped' : '');
      msgEl.dataset.senderKey = senderKey;
      msgEl.dataset.msgTime = time;

      if (isMe) {
        msgEl.innerHTML = `
          <div class="chat-bubble ${myBubbleClass}">${_escapeHtml(data.text)}</div>
          <div class="chat-time">${_escapeHtml(time)}</div>
        `;
      } else {
        msgEl.innerHTML = `
          <div class="chat-sender-info">
            <span class="${senderColor === 'rainbow' ? 'nickname-rainbow' : ''}" style="${senderColor && senderColor !== 'rainbow' ? `color:${senderColor}; font-weight:800;` : ''}">${_escapeHtml(senderName)}</span>
            ${isHost ? '<i class="fa-solid fa-crown" style="color:var(--yellow);font-size:0.65rem;"></i>' : ''}
          </div>
          <div class="chat-bubble ${senderBubbleClass}">${_escapeHtml(data.text)}</div>
          <div class="chat-time">${_escapeHtml(time)}</div>
        `;
      }

      container.appendChild(msgEl);
      container.scrollTop = container.scrollHeight;
    });

    if (_bridge) {
      _bridge.emit('chat:message', {
        scope: (screens && screens.game && screens.game.classList.contains('active')) ? 'game' : 'room',
        id: data.id || '',
        senderId: data.senderId || '',
        senderName,
        isMe: !!isMe,
        text: String(data.text || ''),
        bubbleClass: isMe ? myBubbleClass : senderBubbleClass,
        nameColor: senderColor,
        isHost,
        time,
        isSystem: false
      });
    }

    // 모바일에서 채팅창이 닫혀있는 동안 상대방 메시지 도착 시 뱃지 표시
    if (!isMe) {
      const gameChatPanel = $('game-chat-panel');
      const gameBadge = $('mobile-chat-badge');
      const gameSideBadge = $('game-side-chat-badge');
      if (gameChatPanel && !gameChatPanel.classList.contains('mobile-open')) {
        if (gameBadge) gameBadge.classList.remove('hidden');
        if (gameSideBadge) gameSideBadge.classList.remove('hidden');
      }

      const roomChatPanel = $('room-chat-panel');
      const roomBadge = $('room-mobile-chat-badge');
      const roomSideBadge = $('room-side-chat-badge');
      if (roomChatPanel && !roomChatPanel.classList.contains('mobile-open')) {
        if (roomBadge) roomBadge.classList.remove('hidden');
        if (roomSideBadge) roomSideBadge.classList.remove('hidden');
      }
    }

    Sound.playChat();
  }

  // ── 📱 모바일 인게임 채팅 팝업 제어 ──
  function _openMobileChat() {
    _pushHistory({ modal: 'chat' }, '#chat');
    const chatPanel = $('game-chat-panel');
    const backdrop = $('mobile-chat-backdrop');
    const badge = $('mobile-chat-badge');
    const sideBadge = $('game-side-chat-badge');
    if (chatPanel) chatPanel.classList.add('mobile-open');
    if (backdrop) backdrop.classList.remove('hidden');
    if (badge) badge.classList.add('hidden');
    if (sideBadge) sideBadge.classList.add('hidden');
    _scrollGameChatToBottom();
    const input = $('game-chat-input');
    if (input && window.innerWidth > 960) setTimeout(() => input.focus(), 150);
  }

  function _scrollGameChatToBottom() {
    const el = $('game-chat-messages');
    if (!el) return;
    el.scrollTop = el.scrollHeight;
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => {
        if (el) el.scrollTop = el.scrollHeight;
      });
    }
    setTimeout(() => {
      if (el) el.scrollTop = el.scrollHeight;
    }, 50);
  }

  function _closeMobileChat() {
    if (_backHistoryIfModal('chat')) return;
    const chatPanel = $('game-chat-panel');
    const backdrop = $('mobile-chat-backdrop');
    if (chatPanel) chatPanel.classList.remove('mobile-open', 'is-gachi-chat-open');
    if (backdrop) backdrop.classList.add('hidden');
  }

  if ($('btn-game-side-chat')) $('btn-game-side-chat').addEventListener('click', _openMobileChat);
  if ($('btn-close-mobile-chat')) $('btn-close-mobile-chat').addEventListener('click', _closeMobileChat);
  if ($('mobile-chat-backdrop')) $('mobile-chat-backdrop').addEventListener('click', _closeMobileChat);

  // ── 방 채팅 최신 메시지(맨 아래) 자동 스크롤 ──
  function _scrollRoomChatToBottom() {
    const el = $('room-chat-messages');
    if (!el) return;
    el.scrollTop = el.scrollHeight;
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => {
        if (el) el.scrollTop = el.scrollHeight;
      });
    }
    setTimeout(() => {
      if (el) el.scrollTop = el.scrollHeight;
    }, 50);
    setTimeout(() => {
      if (el) el.scrollTop = el.scrollHeight;
    }, 200);
  }

  // ── 📱 모바일 방(대기실) 채팅 팝업 제어 ──
  function _openRoomMobileChat() {
    _pushHistory({ modal: 'room_chat' }, '#room_chat');
    const chatPanel = $('room-chat-panel');
    const backdrop = $('room-mobile-chat-backdrop');
    const badge = $('room-mobile-chat-badge');
    const sideBadge = $('room-side-chat-badge');
    if (chatPanel) chatPanel.classList.add('mobile-open');
    if (backdrop) backdrop.classList.remove('hidden');
    if (badge) badge.classList.add('hidden');
    if (sideBadge) sideBadge.classList.add('hidden');
    _scrollRoomChatToBottom();
    const input = $('room-chat-input');
    if (input && window.innerWidth > 960) setTimeout(() => input.focus(), 150);
  }

  function _closeRoomMobileChat() {
    if (_backHistoryIfModal('room_chat')) return;
    const chatPanel = $('room-chat-panel');
    const backdrop = $('room-mobile-chat-backdrop');
    if (chatPanel) chatPanel.classList.remove('mobile-open');
    if (backdrop) backdrop.classList.add('hidden');
  }

  if ($('btn-room-side-chat')) $('btn-room-side-chat').addEventListener('click', _openRoomMobileChat);
  if ($('btn-close-room-mobile-chat')) $('btn-close-room-mobile-chat').addEventListener('click', _closeRoomMobileChat);
  if ($('room-mobile-chat-backdrop')) $('room-mobile-chat-backdrop').addEventListener('click', _closeRoomMobileChat);

  // 채팅 이벤트 바인딩
  $('btn-room-chat-send').addEventListener('click', () => _sendChatMessage('room-chat-input'));
  $('room-chat-input').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      _sendChatMessage('room-chat-input');
    }
  });

  $('btn-game-chat-send').addEventListener('click', () => _sendChatMessage('game-chat-input'));
  $('game-chat-input').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      _sendChatMessage('game-chat-input');
    }
  });

  // 게스트 측 원격 플레이어 퇴장 통합 처리 (방 나가기·연결 끊김·게임 나가기 공통)
  function _handleGuestRemotePlayerRemoved(playerId, rawName, { removeFromRoom }) {
    const pid = String(playerId || '');
    const leftName = _sanitizeNickname(rawName, '플레이어');
    _clearReconnectBanner(pid);

    const existedInRoom = roomPlayers.some(p => String(p.id) === pid);
    const existedInGame = activeGamePlayers.some(p => String(p.id) === pid);
    if (removeFromRoom && !existedInRoom && !existedInGame) return;

    if (removeFromRoom) {
      roomPlayers = roomPlayers.filter(p => String(p.id) !== pid);
    }
    activeGamePlayers = activeGamePlayers.filter(p => String(p.id) !== pid);

    if (isRoomGameActive && existedInGame && currentGameModule && typeof currentGameModule.removePlayer === 'function') {
      try {
        currentGameModule.removePlayer(pid);
      } catch (err) {
        console.warn('[Guest] currentGameModule.removePlayer 오류:', err);
      }
    }

    if (removeFromRoom) {
      _appendChatMessage({ isSystem: true, text: `${leftName}님이 퇴장하셨습니다.` });
      if (existedInGame) _showInGameAlert(`${leftName}님이 방을 나갔습니다.`);
      showToast(`${leftName}님이 방을 나갔습니다.`, 'warn');
      _updateRoomUI();
    } else {
      _showInGameAlert(`${leftName}님이 게임을 나갔습니다.`);
    }

    if (screens.game && screens.game.classList.contains('active')) {
      _renderInGamePlayerSidebar(activeGamePlayers, selectedGameKey);
    }
  }

  function _onHostDisconnect() {
    console.log('[Host] 방 연결 종료');
  }

  async function _tryGuestInGameReconnect() {
    if (_isGuestReconnecting || !currentRoomCode || isHostPlayer || isDevMode || _isMigratingHost) return false;
    _isGuestReconnecting = true;
    const targetCode = currentRoomCode;
    const deadline = Date.now() + 8000;
    let remainingSec = Math.round(RECONNECT_GRACE_MS / 1000);
    _renderReconnectBanner('self', myNickname || '내', remainingSec);
    const tickIv = setInterval(() => {
      remainingSec = Math.max(1, remainingSec - 1);
      if (_isGuestReconnecting) {
        _renderReconnectBanner('self', myNickname || '내', remainingSec);
      }
    }, 1000);

    try {
      let attempt = 0;
      while (Date.now() < deadline && !_isMigratingHost && !_isIntentionalGuestLeave && currentRoomCode === targetCode) {
        attempt++;
        try {
          P2P.onMessage(_onGuestReceiveMessage);
          P2P.onDisconnect(_onGuestDisconnect);
          await P2P.join(targetCode, { maxAttempts: 1, attemptTimeoutMs: 2400 });
          P2P.send({
            type: 'guest_hello',
            id: P2P.getMyId(),
            clientId: myClientId,
            isReconnect: true,
            name: myNickname || '익명',
            nameColor: myNicknameColor || null,
            profileCard: myProfileCard || 'default',
            avatarIcon: myAvatarIcon,
            avatarColor: myAvatarColor,
            avatarFrame: myAvatarFrame || 'default',
            chatBubble: myChatBubble || 'default',
            victoryEffect: myVictoryEffect || 'default',
            level: myLevel,
            exp: myExp,
            password: currentRoomPassword || '',
            stats: _getMyStats()
          });
          clearInterval(tickIv);
          return true;
        } catch (attemptErr) {
          console.warn(`[Guest] 인게임 재연결 시도 ${attempt} 실패:`, attemptErr && attemptErr.message);
          if (Date.now() + 700 >= deadline) break;
          await new Promise(r => setTimeout(r, 700));
        }
      }
      clearInterval(tickIv);
      _isGuestReconnecting = false;
      _clearReconnectBanner('self');
      return false;
    } catch (err) {
      clearInterval(tickIv);
      console.warn('[Guest] 인게임 일시 재연결 실패:', err && err.message);
      _isGuestReconnecting = false;
      _clearReconnectBanner('self');
      return false;
    }
  }

  async function _onGuestDisconnect() {
    console.log('[Guest] 호스트와의 연결 끊김 감지. _isMigratingHost:', _isMigratingHost);
    if (_isMigratingHost || _isIntentionalGuestLeave) return;

    if (screens.game && screens.game.classList.contains('active') && currentRoomCode && !_isGuestReconnecting) {
      const reconnected = await _tryGuestInGameReconnect();
      if (reconnected) return;
      if (_isMigratingHost || _isIntentionalGuestLeave) return;
    }

    const myId = String(P2P.getMyId() || '');
    const remainingGuests = roomPlayers.filter(p => !p.isHost);
    if (remainingGuests.length > 0) {
      const nextHost = remainingGuests[0];
      const myIdxInGuests = remainingGuests.findIndex(p => (myId && p.id) ? String(p.id) === myId : (p.name === myNickname));
      const amINextHost = (nextHost.id && myId)
        ? (String(nextHost.id) === myId)
        : ((nextHost.name === myNickname) || (myIdxInGuests === 0));

      if (currentGameModule) {
        try { currentGameModule.destroy(); } catch (e) { console.warn('[Guest] destroy warn:', e); }
        currentGameModule = null;
      }
      if ($('game-content')) $('game-content').innerHTML = '';
      const overlayCount = $('overlay-countdown');
      if (overlayCount) overlayCount.classList.add('hidden');
      _hideResultOverlay();
      isRoomGameActive = false;
      activeGamePlayers = [];

      _isMigratingHost = true;
      const roomCode = currentRoomCode;

      if (amINextHost) {
        showToast('방장의 연결이 끊어졌습니다. 방장 권한을 자동으로 이어받습니다...', 'warn');
        _appendChatMessage({ isSystem: true, text: `⚠️ 방장의 연결이 끊겨 ${myNickname}님이 새로운 방장이 되었습니다.` });
        P2P.destroy();
        _promoteToHost(roomCode, true, { name: '이전 방장' }, myId);
      } else {
        const safeNextHostName = _sanitizeNickname(nextHost.name, '방장');
        showToast(`방장의 연결이 끊어졌습니다. ${safeNextHostName}님에게 방장이 위임됩니다. 재연결 중...`, 'warn');
        _appendChatMessage({ isSystem: true, text: `⚠️ 방장의 연결이 끊겨 ${safeNextHostName}님이 새로운 방장이 되었습니다.` });
        P2P.destroy();
        setTimeout(() => {
          _reconnectAsGuest(roomCode, safeNextHostName);
        }, 1500);
      }
      return;
    }

    showToast('방장이 퇴장하여 방이 해체되었습니다.', 'error', { forceToast: true });
    _leaveRoom(true);
  }

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && screens.game && screens.game.classList.contains('active')) {
      if (!isHostPlayer && !isDevMode && currentRoomCode && !P2P.isConnected() && !_isMigratingHost && !_isGuestReconnecting) {
        _tryGuestInGameReconnect();
      }
    }
  });

  /* =====================================================================
     6. 방 화면 (`screen-room`) UI 렌더링 및 제어
     ===================================================================== */
  function _enterRoomScreen(pushState = true) {
    showScreen('room', pushState);
    $('room-code-display').textContent = currentRoomCode;
    _updateRoomUI();
    _scrollRoomChatToBottom();
  }

  /* ── 개발자 모드: 봇 프리셋 & 관리 헬퍼 ── */
  const DEV_BOT_PRESETS = [
    { name: '알파', icon: 'fa-solid fa-robot', color: '#3182ce' },
    { name: '베타', icon: 'fa-solid fa-ghost', color: '#805ad5' },
    { name: '감마', icon: 'fa-solid fa-cat', color: '#dd6b20' },
    { name: '델타', icon: 'fa-solid fa-dragon', color: '#38a169' },
    { name: '엡실론', icon: 'fa-solid fa-bolt', color: '#e53e3e' },
    { name: '제타', icon: 'fa-solid fa-gamepad', color: '#d69e2e' },
    { name: '에타', icon: 'fa-solid fa-shield-halved', color: '#319795' },
    { name: '세타', icon: 'fa-solid fa-wand-magic-sparkles', color: '#b83280' }
  ];

  function _syncDevRoundsIfAuto() {
    if (_devRoundsManual) return;
    selectedGameRounds = Math.max(1, roomPlayers.length);
    const roundValEl = $('game-round-val');
    if (roundValEl) roundValEl.textContent = `${selectedGameRounds} 라운드`;
  }

  function _pickNextDevBotPreset() {
    const usedNames = new Set(roomPlayers.map(p => p.name));
    for (let i = 0; i < DEV_BOT_PRESETS.length; i++) {
      if (!usedNames.has(DEV_BOT_PRESETS[i].name)) {
        return { ...DEV_BOT_PRESETS[i], idx: i + 1 };
      }
    }
    const idx = roomPlayers.length;
    const base = DEV_BOT_PRESETS[(idx - 1) % DEV_BOT_PRESETS.length];
    return { name: `봇 ${idx}`, icon: base.icon, color: base.color, idx };
  }

  function _addDevBotPlayer(opts) {
    if (!isDevMode) return false;
    const silent = Boolean(opts && opts.silent);
    if (roomPlayers.length >= 8) {
      if (!silent) showToast('최대 8명까지만 추가할 수 있어요.', 'warn');
      return false;
    }
    const preset = _pickNextDevBotPreset();
    const newBot = {
      id: `dev-bot-${Date.now()}-${preset.idx}-${Math.floor(Math.random() * 1000)}`,
      name: preset.name,
      avatarIcon: preset.icon,
      avatarColor: preset.color,
      level: Math.min(99, preset.idx * 5),
      exp: 100,
      isHost: false,
      isReady: true,
      isBot: true
    };
    roomPlayers.push(newBot);
    _syncDevRoundsIfAuto();

    if (roomPlayers.length >= currentRoomMaxPlayers && currentRoomMaxPlayers < 8) {
      currentRoomMaxPlayers = Math.min(8, roomPlayers.length + 1);
    }

    if (!silent) {
      _updateRoomUI();
      showToast(`${preset.name} 추가`, 'success');
    }
    return true;
  }

  /* ── 개발자 모드: 봇 플레이어 추방(강퇴) ── */
  function _removeDevBotPlayer(botId) {
    if (!isDevMode) return;
    const pIndex = roomPlayers.findIndex(p => p.id === botId);
    if (pIndex === -1) return;
    const removedName = roomPlayers[pIndex].name;
    roomPlayers.splice(pIndex, 1);
    _syncDevRoundsIfAuto();

    _updateRoomUI();
    showToast(`${removedName} 추방`, 'info');
  }

  function _fillDevBotsToGameMax() {
    if (!isDevMode) return;
    const gDef = GAMES[selectedGameKey];
    const targetMax = Math.min(8, Math.max(2, (gDef && gDef.maxPlayers) || 8));
    if (roomPlayers.length > targetMax) {
      let removed = 0;
      for (let i = roomPlayers.length - 1; i >= 0 && roomPlayers.length > targetMax; i--) {
        if (roomPlayers[i].isBot) {
          roomPlayers.splice(i, 1);
          removed++;
        }
      }
      _syncDevRoundsIfAuto();
      _updateRoomUI();
      showToast(`${(gDef && gDef.title) || '게임'} 정원(${targetMax}명) 맞춤${removed ? ` · 봇 ${removed}명 정리` : ''}`, 'info');
      return;
    }
    let added = 0;
    while (roomPlayers.length < targetMax) {
      if (!_addDevBotPlayer({ silent: true })) break;
      added++;
    }
    _updateRoomUI();
    if (added > 0) {
      showToast(`${(gDef && gDef.title) || '게임'} 정원(${targetMax}명) 맞춤`, 'success');
    } else {
      showToast(`이미 ${targetMax}명이에요.`, 'info');
    }
  }

  function _clearAllDevBots() {
    if (!isDevMode) return;
    const before = roomPlayers.length;
    roomPlayers = roomPlayers.filter(p => !p.isBot);
    const removed = before - roomPlayers.length;
    if (removed === 0) return;
    _syncDevRoundsIfAuto();
    _updateRoomUI();
    showToast('봇 모두 제거', 'info');
  }

  function _updateRoomUI() {
    const amIHost = P2P.isHost() || isHostPlayer || isDevMode;
    const playerCount = roomPlayers.length;
    const activeCandidatePlayers = roomPlayers.filter(p => !p.isSpectator);
    const activeCandidateCount = activeCandidatePlayers.length;

    if ($('player-count-badge')) {
      $('player-count-badge').textContent = `${playerCount} / ${currentRoomMaxPlayers}명`;
    }

    // 🎮 게임 진행 중 알림 배너 토글
    const alertEl = $('room-playing-alert');
    if (alertEl) {
      if (isRoomGameActive) {
        alertEl.classList.remove('hidden');
      } else {
        alertEl.classList.add('hidden');
      }
    }

    const listEl = $('player-list');
    listEl.innerHTML = '';

    const myEffectiveId = P2P.getMyId() || (isDevMode ? 'dev-player' : '');
    roomPlayers.forEach(p => {
      const isThisHost = !!p.isHost;
      const isThisBot = !!p.isBot;
      const isMe = (String(p.id) === String(myEffectiveId) || (isThisHost && amIHost));
      const isInActiveGame = isRoomGameActive && activeGamePlayers.some(ap => ap.id === p.id);
      const isSpectatingMember = !!p.isSpectator;
      const isReadyGuest = !isThisHost && !isThisBot && !isSpectatingMember && !!p.isReady;
      const canManage = amIHost && !isThisHost && !isMe;

      const li = document.createElement('li');

      li.setAttribute('data-player-id', p.id);
      li.setAttribute('data-id', p.id);
      const cardTheme = p.profileCard || (isMe ? myProfileCard : 'default');
      const pFrame = p.avatarFrame || (isMe ? myAvatarFrame : 'default');
      const frameClass = _getAvatarFrameClass(pFrame);
      li.className = 'player-item' + 
        (isMe ? ' is-me' : '') +
        (isInActiveGame ? ' is-in-game' : (isSpectatingMember ? ' is-spectating' : (isReadyGuest ? ' ready' : (isThisHost ? ' host-item' : '')))) + 
        (canManage ? ' can-manage' : '');
      _applyProfileCardTheme(li, cardTheme);

      let readyBadgeHtml = '';
      if (isInActiveGame) {
        readyBadgeHtml = '<div class="ready-badge is-playing">게임 진행 중</div>';
      } else if (isSpectatingMember) {
        readyBadgeHtml = '<div class="ready-badge is-spectator"><i class="fa-solid fa-eye"></i> 관전</div>';
      } else if (!isThisHost && !isThisBot) {
        readyBadgeHtml = `<div class="ready-badge ${isReadyGuest ? 'is-ready' : ''}">${isReadyGuest ? '준비 완료' : '대기 중'}</div>`;
      }

      const safeAvatarColor = _sanitizeHexColor(p.avatarColor, '#38a169');
      const safeAvatarIcon = _sanitizeAvatarIcon(p.avatarIcon, 'ga-avatar ga-av-dog');
      const safeLevel = _sanitizeLevel(p.level);
      const safeNameColor = _sanitizeNameColor(p.nameColor);

      li.innerHTML = `
        <div class="player-avatar-wrap">
          <div class="player-avatar ${frameClass}" style="background:${safeAvatarColor};"><i class="${safeAvatarIcon}"></i></div>
          <span class="player-level-badge ${_getLevelTierClass(safeLevel)}">${safeLevel}</span>
        </div>
        <div class="player-meta">
          <div class="player-name ${safeNameColor === 'rainbow' ? 'nickname-rainbow' : ''}" style="${safeNameColor && safeNameColor !== 'rainbow' ? `color:${safeNameColor}; font-weight:800;` : ''}">
            ${_escapeHtml(_sanitizeNickname(p.name, '익명'))}
            ${isThisHost ? '<i class="fa-solid fa-crown crown-icon"></i>' : ''}
          </div>
          <div class="player-role"></div>
        </div>
        ${readyBadgeHtml}
        ${(isDevMode && !isThisHost) ? `<button type="button" class="btn-dev-kick-bot" data-bot-id="${_escapeHtml(p.id)}" title="추방하기"><i class="fa-solid fa-user-minus"></i><span>추방</span></button>` : ''}
      `;

      // 🌟 참가자 클릭 이벤트 (전적 보기 & 방장 관리 메뉴)
      const triggerBtn = li.querySelector('.btn-manage-trigger');
      if (triggerBtn) {
        triggerBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          e.preventDefault();
          _openPlayerActionMenu(e, p);
        });
      }
      li.addEventListener('click', (e) => {
        if (!e.target.closest('.btn-manage-trigger') && !e.target.closest('.btn-dev-kick-bot')) {
          _openPlayerActionMenu(e, p);
        }
      });

      // 개발자 모드 즉시 추방 버튼 리스너
      const devKickBtn = li.querySelector('.btn-dev-kick-bot');
      if (devKickBtn) {
        devKickBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          e.preventDefault();
          _removeDevBotPlayer(p.id);
        });
      }

      listEl.appendChild(li);
    });

    const devBar = $('dev-room-bar');
    if (devBar) {
      devBar.classList.toggle('hidden', !isDevMode);
      if (isDevMode) {
        const botCount = roomPlayers.filter(p => p.isBot).length;
        const gDefCap = GAMES[selectedGameKey];
        const targetCap = Math.min(8, Math.max(2, (gDefCap && gDefCap.maxPlayers) || 8));
        const btnAdd = $('btn-dev-add-bot');
        const btnFill = $('btn-dev-fill-bots');
        const btnClear = $('btn-dev-clear-bots');
        if (btnAdd) btnAdd.disabled = roomPlayers.length >= 8;
        if (btnFill) btnFill.textContent = `${targetCap}명 맞춤`;
        if (btnClear) btnClear.disabled = botCount === 0;
      }
    }

    const slotsEl = $('player-slots');
    slotsEl.innerHTML = '';
    let effectiveMaxPlayers = currentRoomMaxPlayers;
    if (isDevMode) {
      effectiveMaxPlayers = Math.min(8, Math.max(playerCount + 1, currentRoomMaxPlayers));
      currentRoomMaxPlayers = effectiveMaxPlayers;
    }
    const emptyCount = Math.max(0, effectiveMaxPlayers - playerCount);
    for (let i = 0; i < emptyCount; i++) {
      const slot = document.createElement('button');
      slot.type = 'button';
      slot.className = 'player-slot-empty can-invite';
      if (isDevMode) {
        slot.title = '클릭하여 봇 추가';
        slot.innerHTML = `
          <div class="slot-avatar"><i class="fa-solid fa-robot"></i></div>
          <div class="slot-text">빈자리 · 봇 추가</div>
        `;
        slot.addEventListener('click', () => {
          _addDevBotPlayer();
        });
      } else {
        slot.title = '빈자리 · 초대하기';
        slot.innerHTML = `
          <div class="slot-avatar"><i class="fa-solid fa-plus"></i></div>
          <div class="slot-text">빈자리</div>
        `;
        slot.addEventListener('click', () => {
          _openEmptySeatInviteModal();
        });
      }
      slotsEl.appendChild(slot);
    }

    document.querySelectorAll('.room-game-btn').forEach(btn => {
      const gKey = btn.dataset.game;
      btn.classList.toggle('selected', gKey === selectedGameKey);

      const gDef = GAMES[gKey];
      const isOverCap = !isDevMode && gDef && gDef.maxPlayers && activeCandidateCount > gDef.maxPlayers;

      if (isOverCap) {
        btn.classList.add('disabled-3p');
        btn.title = `${gDef.title}은(는) ${gDef.maxPlayers}인 전용 게임입니다 (현재 참여 ${activeCandidateCount}명)`;
      } else {
        btn.classList.remove('disabled-3p');
        btn.title = '';
      }

      if (amIHost && !isOverCap) {
        btn.classList.remove('disabled-game');
      } else {
        btn.classList.add('disabled-game');
      }
    });

    const selGameObj = GAMES[selectedGameKey];

    // 🌟 현재 선택된 게임 프리뷰 요약 바 갱신
    _renderSelectedGameBanner();

    // 🌟 모바일 방 화면: 준비 상태 토글 시 패널 스크롤 밀림 방지하여 배너 항상 고정보장
    const centerPanelEl = document.querySelector('.room-center-panel');
    if (centerPanelEl && centerPanelEl.scrollTop !== 0) centerPanelEl.scrollTop = 0;
    const selectPanelEl = document.querySelector('.game-select-panel');
    if (selectPanelEl && selectPanelEl.scrollTop !== 0) selectPanelEl.scrollTop = 0;

    if ($('game-select-role-hint')) {
      if (activeCandidateCount >= 3) {
        $('game-select-role-hint').textContent = amIHost ? '3인 이상은 2~5인 게임만 선택 가능' : '방장만 변경 가능';
      } else {
        $('game-select-role-hint').textContent = amIHost ? '클릭하여 게임 변경' : '방장만 변경 가능';
      }
    }

    const btnReady = $('btn-ready');
    const btnStart = $('btn-start-game');
    const btnSpectate = $('btn-spectate');
    const readyHint = $('ready-hint');
    const guestWaitHint = $('guest-wait-hint');

    if (btnSpectate) {
      btnSpectate.classList.toggle('hidden', !!isDevMode);
      btnSpectate.classList.toggle('is-spectating', !!isMySpectating);
      btnSpectate.innerHTML = isMySpectating
        ? '<i class="fa-solid fa-eye"></i><span>관전 중</span>'
        : '<i class="fa-regular fa-eye"></i><span>관전</span>';
    }

    if (amIHost || isDevMode) {
      btnReady.classList.add('hidden');
      btnStart.classList.remove('hidden');
      guestWaitHint.classList.add('hidden');

      if (isDevMode) {
        btnStart.disabled = false;
        btnStart.classList.add('ready-pulse');
        readyHint.textContent = '개발자 모드: 1인 테스트 시작 가능';
      } else {
        const activeGuests = roomPlayers.filter(p => !p.isHost && !p.isSpectator);
        const allGuestsReady = activeGuests.every(p => !!p.isReady);
        const hasEnoughPlayers = activeCandidateCount >= 2;
        const isSelectedOverCapacity = selGameObj && selGameObj.maxPlayers && activeCandidateCount > selGameObj.maxPlayers;

        btnStart.disabled = !hasEnoughPlayers || !allGuestsReady || isSelectedOverCapacity;
        if (hasEnoughPlayers && allGuestsReady && !isSelectedOverCapacity) {
          btnStart.classList.add('ready-pulse');
        } else {
          btnStart.classList.remove('ready-pulse');
        }

        if (roomPlayers.length < 2) {
          readyHint.textContent = '친구가 들어오면 시작할 수 있어요.';
        } else if (!hasEnoughPlayers) {
          readyHint.textContent = '관전자 말고 최소 2명이 필요해요.';
        } else if (isSelectedOverCapacity) {
          readyHint.textContent = `${selGameObj.title}은(는) ${selGameObj.maxPlayers}인 게임이에요.`;
        } else if (!allGuestsReady) {
          const notReadyCount = activeGuests.filter(p => !p.isReady).length;
          readyHint.textContent = `모두 준비되면 시작할 수 있어요. (${notReadyCount}명 대기)`;
        } else {
          const specCount = playerCount - activeCandidateCount;
          readyHint.textContent = specCount > 0
            ? `준비 완료! 관전 ${specCount}명`
            : '모두 준비됐어요.';
        }
      }

    } else {
      btnReady.classList.remove('hidden');
      btnStart.classList.add('hidden');
      guestWaitHint.classList.remove('hidden');

      btnReady.className = 'btn-primary-xl btn-ready' + (!isMySpectating && isMyReady ? ' is-ready' : '');
      const readySpan = btnReady.querySelector('span');
      const readyIcon = btnReady.querySelector('i');
      if (readySpan) readySpan.textContent = isMySpectating ? '참가하기' : (isMyReady ? '준비 완료' : '준비하기');
      if (readyIcon) readyIcon.className = (!isMySpectating && isMyReady) ? 'fa-solid fa-circle-check' : 'fa-regular fa-circle';

      readyHint.textContent = isMySpectating
        ? '시작하면 관전으로 들어가요.'
        : (isMyReady
          ? '방장이 시작하길 기다리는 중이에요.'
          : '준비하거나 관전을 눌러 주세요.');
    }

    _updateGameExtraSettingsUI();

    if (_bridge) {
      _bridge.emit('room:stateChanged', {
        code: currentRoomCode || '',
        gameKey: selectedGameKey || 'gomoku',
        isHost: !!amIHost,
        isPlaying: !!isRoomGameActive,
        isSpectating: !!isMySpectating,
        isReady: !!isMyReady,
        rounds: selectedGameRounds,
        sideOption: selectedGameSideMode,
        maxPlayers: currentRoomMaxPlayers,
        isDevMode: !!isDevMode,
        players: roomPlayers.map((p) => ({
          id: p.id,
          name: _sanitizeNickname(p.name, '익명'),
          level: _sanitizeLevel(p.level),
          avatarIcon: _sanitizeAvatarIcon(p.avatarIcon, 'ga-avatar ga-av-dog'),
          avatarColor: _sanitizeHexColor(p.avatarColor, '#38a169'),
          nameColor: _sanitizeNameColor(p.nameColor),
          profileCard: _sanitizeProfileCard(p.profileCard),
          cardTone: _getProfileCardTone(p.profileCard),
          avatarFrame: _sanitizeAvatarFrame(p.avatarFrame),
          isHost: !!p.isHost,
          isBot: !!p.isBot,
          isReady: !!p.isReady,
          isSpectator: !!p.isSpectator
        }))
      });
    }
  }

  // 게임 선택 클릭 이벤트 (방장 및 개발자 모드)
  document.querySelectorAll('.room-game-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const amIHost = P2P.isHost() || isHostPlayer;
      if (!amIHost && !isDevMode) {
        showToast('게임 선택은 방장만 가능합니다.', 'warn');
        return;
      }
      const gKey = btn.dataset.game;
      const gDef = GAMES[gKey];
      const activeCandidateCount = roomPlayers.filter(p => !p.isSpectator).length;
      if (!isDevMode && gDef && gDef.maxPlayers && activeCandidateCount > gDef.maxPlayers) {
        showToast(`${gDef.title}은(는) ${gDef.maxPlayers}인 전용 게임입니다 (현재 참여 ${activeCandidateCount}명).`, 'warn');
        return;
      }

      if (gKey && GAMES[gKey]) {
        Sound.playClick();
        selectedGameKey = gKey;
        const demoted = _enforceGameCapacitySpectators();
        if (demoted > 0) {
          showToast(`${gDef.title}은(는) ${gDef.maxPlayers}인 게임이라 ${demoted}명이 관전으로 전환됐어요.`, 'info');
        }
        _prefetchGameAssets(selectedGameKey);
        _broadcastRoomState();
        _updateRoomUI();
        if (typeof _syncOnlinePresence === 'function') _syncOnlinePresence();
        if (amIHost && currentRoomCode && window.FirebaseLobby && typeof window.FirebaseLobby.updateRoomGame === 'function') {
          window.FirebaseLobby.updateRoomGame(currentRoomCode, selectedGameKey);
        }
      }
    });
  });

  // 게스트 준비 버튼 토글 (관전 상태였으면 참가로 복귀 + 준비 완료)
  $('btn-ready').addEventListener('click', (e) => {
    if (e) e.preventDefault();
    const amIHost = P2P.isHost() || isHostPlayer;
    if (amIHost) return;
    if (isMySpectating) {
      isMySpectating = false;
      isMyReady = true;
    } else {
      isMyReady = !isMyReady;
    }
    if (typeof Sound !== 'undefined') {
      if (typeof Sound.playEvent === 'function') {
        Sound.playEvent(isMyReady ? 'social.ready' : 'social.unready');
      } else if (isMyReady) {
        Sound.playReady();
      }
    }
    P2P.send({ type: 'toggle_ready', isReady: isMyReady });
    _updateRoomUI();
    const cp = document.querySelector('.room-center-panel');
    if (cp && cp.scrollTop !== 0) cp.scrollTop = 0;
    const sp = document.querySelector('.game-select-panel');
    if (sp && sp.scrollTop !== 0) sp.scrollTop = 0;
  });

  // 게임 시작 전 관전 모드 토글 버튼 (게스트 & 방장 모두 지원)
  if ($('btn-spectate')) {
    $('btn-spectate').addEventListener('click', (e) => {
      if (e) e.preventDefault();
      if (isDevMode) return;
      const amIHost = P2P.isHost() || isHostPlayer;
      isMySpectating = !isMySpectating;
      if (isMySpectating) {
        isMyReady = false;
      }
      if (typeof Sound !== 'undefined' && Sound.playClick) Sound.playClick();

      const myId = String(P2P.getMyId() || '');
      const me = roomPlayers.find(p => (myId && String(p.id) === myId) || (amIHost && p.isHost));
      if (me) {
        me.isSpectator = isMySpectating;
        if (isMySpectating && !me.isHost) me.isReady = false;
      }

      if (amIHost) {
        _enforceGameCapacitySpectators();
        _broadcastRoomState();
      } else {
        P2P.send({ type: 'toggle_spectate', isSpectator: isMySpectating });
      }
      _updateRoomUI();
    });
  }

  function _startMatchFromRoom(isRematch = false) {
    const amIHost = P2P.isHost() || isHostPlayer;
    if (!amIHost && !isDevMode) return;
    Sound.playStart();
    const curGameDef = GAMES[selectedGameKey];
    let finalPlayers = isDevMode ? [...roomPlayers] : roomPlayers.filter(p => !p.isSpectator);
    if (!isDevMode && finalPlayers.length < 2) {
      showToast('게임을 시작하려면 관전자 외 최소 2명의 참가자가 필요합니다.', 'warn');
      return;
    }
    if (!isDevMode && curGameDef && curGameDef.maxPlayers && finalPlayers.length > curGameDef.maxPlayers) {
      showToast(`${curGameDef.title}은(는) ${curGameDef.maxPlayers}인 전용 게임입니다.`, 'warn');
      return;
    }

    if (isDevMode && curGameDef && curGameDef.maxPlayers && finalPlayers.length > curGameDef.maxPlayers) {
      showToast(`${curGameDef.title}은(는) ${curGameDef.maxPlayers}인까지라 앞 ${curGameDef.maxPlayers}명으로 시작해요.`, 'info');
      finalPlayers = finalPlayers.slice(0, curGameDef.maxPlayers);
    }
    if (finalPlayers.length >= 2) {
      const hostP = finalPlayers.find(p => p.isHost) || finalPlayers[0];
      const guestP = finalPlayers.find(p => !p.isHost) || finalPlayers[1];

      if (selectedGameKey === 'gomoku') {
        if (selectedGameSideMode === 'host_black') {
          finalPlayers = [hostP, guestP];
        } else if (selectedGameSideMode === 'host_white') {
          finalPlayers = [guestP, hostP];
        } else if (selectedGameSideMode === 'shuffle') {
          finalPlayers = (Math.random() < 0.5) ? [hostP, guestP] : [guestP, hostP];
        } else {
          finalPlayers = [hostP, guestP];
        }
      } else if (selectedGameKey === 'chess' || selectedGameKey === 'onechess') {
        if (selectedGameSideMode === 'host_white') {
          finalPlayers = [hostP, guestP];
        } else if (selectedGameSideMode === 'host_black') {
          finalPlayers = [guestP, hostP];
        } else if (selectedGameSideMode === 'shuffle') {
          finalPlayers = (Math.random() < 0.5) ? [hostP, guestP] : [guestP, hostP];
        } else {
          finalPlayers = [hostP, guestP];
        }
      } else if (selectedGameKey === 'janggi' || selectedGameKey === 'alkkagi') {
        if (selectedGameSideMode === 'host_black') {
          finalPlayers = [hostP, guestP];
        } else if (selectedGameSideMode === 'host_white') {
          finalPlayers = [guestP, hostP];
        } else if (selectedGameSideMode === 'shuffle') {
          finalPlayers = (Math.random() < 0.5) ? [hostP, guestP] : [guestP, hostP];
        } else {
          finalPlayers = [hostP, guestP];
        }
      } else if (curGameDef && curGameDef.isTurnBased) {
        finalPlayers = _shuffleArray([...finalPlayers]);
      }
    }

    const activeIdSet = new Set(finalPlayers.map(p => String(p.id)));
    roomPlayers.forEach(p => {
      const joining = activeIdSet.has(String(p.id));
      p.inGame = joining;
      if (joining && !p.isHost && !isDevMode) {
        p.isReady = false;
      }
    });

    activeGamePlayers = finalPlayers;
    _clearAllPendingReconnects();

    let startWord = null;
    if (selectedGameKey === 'wordchain') {
      startWord = START_WORDS[Math.floor(Math.random() * START_WORDS.length)];
    }

    const currentRounds = selectedGameRounds || 3;
    const currentSide = selectedGameSideMode || 'shuffle';
    const nextLaunchSeq = _gameLaunchSeq + 1;

    if (P2P.isHost()) {
      isRoomGameActive = true;
      P2P.send({
        type: 'start_game',
        game: selectedGameKey,
        players: finalPlayers,
        targetRounds: currentRounds,
        sideMode: currentSide,
        startWord: startWord,
        launchSeq: nextLaunchSeq,
        isRematch: !!isRematch
      });
      setTimeout(() => {
        _broadcastRoomState();
      }, 50);
      if (window.FirebaseLobby && typeof window.FirebaseLobby.updateRoomStatus === 'function') {
        window.FirebaseLobby.updateRoomStatus(currentRoomCode, 'playing');
      }
    }

    _launchGame(selectedGameKey, finalPlayers, startWord, currentRounds, currentSide, isMySpectating, nextLaunchSeq);
  }

  // 방장 게임 시작 (개발자 모드 포함)
  $('btn-start-game').addEventListener('click', () => {
    _startMatchFromRoom(false);
  });

  function _shuffleArray(arr) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  }

  // 방 나가기
  $('btn-leave-room').addEventListener('click', async () => {
    if (isDevMode) {
      await _leaveRoom();
      return;
    }
    const amIHost = P2P.isHost() || isHostPlayer;
    const myPeerId = String(P2P.getMyId() || '');
    const remainingGuests = roomPlayers.filter(p => !p.isHost && (!p.id || String(p.id) !== myPeerId));
    const willDelegate = amIHost && remainingGuests.length > 0;

    const ok = await showConfirmDialog({
      title: '방 나가기',
      message: willDelegate
        ? `방을 나가시겠습니까? ${remainingGuests[0].name}님에게 방장이 자동 위임됩니다.`
        : '방을 나가시겠습니까? 로비 화면으로 돌아갑니다.',
      confirmText: '나가기',
      cancelText: '취소',
      icon: 'fa-solid fa-door-open',
      isDanger: true
    });
    if (ok) {
      if (!amIHost && !isDevMode) {
        try {
          P2P.send({ type: 'guest_leave_room', name: myNickname });
        } catch (_) {}
      }
      await _leaveRoom();
    }
  });

  function _resetChatLogs() {
    const roomChatEl = $('room-chat-messages');
    const gameChatEl = $('game-chat-messages');
    if (roomChatEl) {
      roomChatEl.innerHTML = '<div class="chat-system-msg">여기는 방 채팅이에요.</div>';
    }
    if (gameChatEl) {
      gameChatEl.innerHTML = '<div class="chat-system-msg">게임 채팅이에요.</div>';
    }
    _scrollRoomChatToBottom();
  }

  async function _leaveRoom(pushState = true) {
    const amIHost = P2P.isHost() || isHostPlayer;
    const myPeerId = String(P2P.getMyId() || '');

    if (amIHost) {
      // 🌐 방장이 퇴장할 때: 남아있는 다른 게스트가 있는지 확인 (ID 기반 검증으로 동명/테스트 계정 지원)
      const remainingGuests = roomPlayers.filter(p => !p.isHost && (!p.id || String(p.id) !== myPeerId));

      if (remainingGuests.length > 0) {
        // 남은 인원 중 최상단(첫 번째) 게스트에게 방장 자동 위임!
        const nextHost = remainingGuests[0];
        console.log('[Host] 방장 퇴장 -> 최상단 게스트에게 자동 위임:', nextHost.name, nextHost.id);

        if (window.FirebaseLobby && typeof window.FirebaseLobby.cancelRoomOnDisconnect === 'function') {
          try {
            await window.FirebaseLobby.cancelRoomOnDisconnect(currentRoomCode);
          } catch (_) {}
        }

        try {
          P2P.send({
            type: 'DELEGATE_HOST',
            targetHostId: nextHost.id,
            targetHostName: nextHost.name,
            roomCode: currentRoomCode,
            oldHostLeft: true,
            oldHostId: P2P.getMyId(),
            oldHostName: myNickname
          });
        } catch (_) {}

        showToast(`${nextHost.name}님에게 방장을 위임하고 퇴장합니다.`, 'info', { forceToast: true });

        // 🌟 WebRTC 패킷이 네트워크 데이터 채널을 통해 게스트에게 완전히 도달할 수 있도록 300ms 대기
        await new Promise(r => setTimeout(r, 300));

      } else {
        // 남은 게스트가 없으면 방 정상 종료 및 삭제
        try {
          P2P.send({
            type: 'host_left_room',
            message: '방장이 퇴장하여 방이 종료되었습니다.'
          });
        } catch (_) {}

        if (currentRoomCode && window.FirebaseLobby && typeof window.FirebaseLobby.removeRoom === 'function') {
          window.FirebaseLobby.removeRoom(currentRoomCode);
        }
      }
    }

    _isIntentionalGuestLeave = true;
    _gameLaunchSeq += 1;
    if (screens.game) {
      screens.game.classList.remove('is-gachi-stage');
      delete screens.game.dataset.gachiGame;
      ['--g-bg', '--g-fg', '--g-mute', '--g-line', '--g-soft'].forEach(v => screens.game.style.removeProperty(v));
    }
    if ($('game-chat-panel')) $('game-chat-panel').classList.remove('mobile-open', 'is-gachi-chat-open');
    if ($('mobile-chat-backdrop')) $('mobile-chat-backdrop').classList.add('hidden');
    _lastGameChatEntry = null;
    if (currentGameModule) {
      try { currentGameModule.destroy(); } catch (e) { console.warn('[App] leave destroy warn:', e); }
      currentGameModule = null;
    }
    if ($('game-content')) $('game-content').innerHTML = '';
    const overlayCount = $('overlay-countdown');
    if (overlayCount) overlayCount.classList.add('hidden');
    _hideResultOverlay();
    lastKnownTurnPlayerIdOrIdx = null;

    _resetRoomSecurityState();
    _clearPendingJoinAck();
    _isJoiningRoom = false;
    P2P.destroy();
    roomPlayers = [];
    activeGamePlayers = [];
    isHostPlayer = false;
    isMyReady = false;
    isMySpectating = false;
    isDevMode = false;
    currentRoomCode = '';
    _isMigratingHost = false;
    _resetChatLogs();
    showScreen('home');
  }

  function _openEmptySeatInviteModal() {
    const modal = $('empty-seat-invite-modal');
    if (modal) modal.classList.remove('hidden');
  }
  function _closeEmptySeatInviteModal() {
    const modal = $('empty-seat-invite-modal');
    if (modal) modal.classList.add('hidden');
  }
  if ($('btn-close-empty-invite')) {
    $('btn-close-empty-invite').addEventListener('click', _closeEmptySeatInviteModal);
  }
  if ($('empty-seat-invite-modal')) {
    $('empty-seat-invite-modal').addEventListener('click', (e) => {
      if (e.target === $('empty-seat-invite-modal')) _closeEmptySeatInviteModal();
    });
  }
  if ($('btn-empty-copy-invite')) {
    $('btn-empty-copy-invite').addEventListener('click', () => {
      if (isDevMode || currentRoomCode === '0000') {
        showToast('개발자 모드(0000) 방은 초대 링크를 만들 수 없어요.', 'warn');
        _closeEmptySeatInviteModal();
        return;
      }
      const inviteUrl = _getRoomInviteUrl(currentRoomCode);
      if (inviteUrl) {
        _copyToClipboard(inviteUrl, $('btn-empty-copy-invite'), '방 초대 링크가 복사되었습니다!');
      }
      _closeEmptySeatInviteModal();
    });
  }
  if ($('btn-empty-invite-friend')) {
    $('btn-empty-invite-friend').addEventListener('click', () => {
      _closeEmptySeatInviteModal();
      _openFriendsModal('list');
    });
  }

  function _getRoomInviteUrl(code) {
    const cleanCode = String(code || '').replace(/\s+/g, '').trim();
    if (!cleanCode || cleanCode === '——') return '';
    const rawBase = (window.location.origin && window.location.origin !== 'null')
      ? (window.location.origin + window.location.pathname)
      : window.location.href.split('?')[0].split('#')[0];
    let dirBase = rawBase.replace(/\/index\.html?$/i, '/');
    if (!dirBase.endsWith('/')) dirBase += '/';
    const params = new URLSearchParams();
    params.set('room', cleanCode);
    const hostObj = roomPlayers.find(p => p.isHost) || { name: myNickname };
    if (hostObj && hostObj.name) params.set('host', _sanitizeNickname(hostObj.name, '방장'));
    if (selectedGameKey && GAMES[selectedGameKey]) params.set('game', selectedGameKey);
    if (roomPlayers.length > 0) params.set('count', String(roomPlayers.length));
    if (currentRoomMaxPlayers > 0) params.set('max', String(currentRoomMaxPlayers));
    return `${dirBase}invite/?${params.toString()}`;
  }

  // 🌟 방 코드/초대 링크 복사 (방 화면 상단 방 코드 클릭 시 초대 링크 복사)
  const roomCodeDisplay = $('room-code-display');
  if (roomCodeDisplay) {
    roomCodeDisplay.addEventListener('click', () => {
      if (isDevMode || currentRoomCode === '0000') {
        showToast('개발자 모드(0000) 방은 초대 링크로 외부 입장이 불가합니다.', 'warn');
        return;
      }
      const inviteUrl = _getRoomInviteUrl(currentRoomCode);
      if (!inviteUrl) return;
      _copyToClipboard(inviteUrl, roomCodeDisplay, '방 초대 링크가 복사되었습니다!');
    });
  }
  const btnCopyCode2 = $('btn-copy-code');
  if (btnCopyCode2) {
    btnCopyCode2.addEventListener('click', () => {
      _copyToClipboard(currentRoomCode, btnCopyCode2);
    });
  }

  function _copyToClipboard(text, btnEl, successMsg) {
    if (!text || text === '——') return;
    const toastMsg = successMsg || ('방 코드가 복사되었습니다: ' + text);
    const onSuccess = () => {
      showToast(toastMsg, 'success');
      if (btnEl) {
        const icon = btnEl.querySelector('i');
        if (icon) {
          const origClass = icon.className;
          icon.className = 'fa-solid fa-check';
          icon.style.color = 'var(--green)';
          setTimeout(() => {
            icon.className = origClass;
            icon.style.color = '';
          }, 1500);
        }
      }
    };
    if (navigator.clipboard) {
      navigator.clipboard.writeText(text)
        .then(onSuccess)
        .catch(() => _fallbackCopy(text, onSuccess, toastMsg));
    } else {
      _fallbackCopy(text, onSuccess, toastMsg);
    }
  }
  function _fallbackCopy(text, onSuccess, toastMsg) {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand('copy');
      if (onSuccess) onSuccess();
      else showToast(toastMsg || ('방 코드가 복사되었습니다: ' + text), 'success');
    } catch (_) {
      showToast('복사 실패. 방 코드를 직접 확인해 주세요.', 'error');
    }
    document.body.removeChild(ta);
  }

  /* =====================================================================
     7. 게임 실행 및 게임 화면 (`screen-game`)
     ===================================================================== */
  function _runCountdown(onFinished) {
    const overlay = $('overlay-countdown');
    const numEl = $('countdown-number');

    overlay.classList.remove('is-start');
    overlay.classList.remove('hidden');
    let count = 3;
    numEl.textContent = count;
    Sound.playCountdown(3);

    const interval = setInterval(() => {
      count--;
      if (count > 0) {
        overlay.classList.remove('is-start');
        numEl.textContent = count;
        Sound.playCountdown(count);
      } else if (count === 0) {
        overlay.classList.add('is-start');
        numEl.textContent = 'START!';
        Sound.playStart();
      } else {
        clearInterval(interval);
        overlay.classList.remove('is-start');
        overlay.classList.add('hidden');
        if (typeof onFinished === 'function') onFinished();
      }
    }, 900);
  }

  const GACHI_V6_GAMES = new Set(['gomoku', 'seotda', 'wordchain', 'chess', 'onechess', 'janggi', 'alkkagi', 'quoridor', 'yutnori', 'blackjack', 'colorone', 'tilerummy']);
  let _lastGameChatEntry = null;

  function _launchGame(gameKey, playersList, startWord, targetRounds, sideMode, isSpectator = false, remoteLaunchSeq = 0) {
    const gameObj = GAMES[gameKey];
    if (!gameObj) return;

    const myLaunchSeq = ++_gameLaunchSeq;
    _isCurrentGameInitialized = false;
    _readyGamePeers.clear();
    _clearGuestReadyTimers();
    _clearAllPendingReconnects();
    lastKnownTurnPlayerIdOrIdx = null;
    _lastGameChatEntry = null;
    if (screens.game) {
      const isV6 = GACHI_V6_GAMES.has(gameKey);
      screens.game.classList.toggle('is-gachi-stage', isV6);
      if (isV6) {
        screens.game.dataset.gachiGame = gameKey;
        screens.game.classList.remove('chat-minimized', 'rail-collapsed');
      } else {
        delete screens.game.dataset.gachiGame;
        ['--g-bg', '--g-fg', '--g-mute', '--g-line', '--g-soft'].forEach(v => screens.game.style.removeProperty(v));
      }
    }
    if ($('game-chat-panel')) $('game-chat-panel').classList.remove('mobile-open', 'is-gachi-chat-open');
    if ($('mobile-chat-backdrop')) $('mobile-chat-backdrop').classList.add('hidden');

    if (currentGameModule) {
      try { currentGameModule.destroy(); } catch (e) { console.warn('[App] prev game destroy warn:', e); }
      currentGameModule = null;
    }
    if (typeof Sound !== 'undefined' && typeof Sound.preloadGame === 'function') {
      Sound.preloadGame(gameKey);
    }

    let currentActivePlayers = playersList || activeGamePlayers || [...roomPlayers];
    const isSinglePlayerGame = (gameObj.maxPlayers === 1);
    if (isDevMode && currentActivePlayers.length === 1 && !isSinglePlayerGame) {
      currentActivePlayers = [
        currentActivePlayers[0],
        { id: 'dev-bot-alpha', name: '알파', avatarIcon: 'fa-solid fa-robot', avatarColor: '#3182ce', level: 10, exp: 100, isHost: false, isReady: true, isBot: true }
      ];
    }
    if (isDevMode && gameObj.maxPlayers && currentActivePlayers.length > gameObj.maxPlayers) {
      currentActivePlayers = currentActivePlayers.slice(0, gameObj.maxPlayers);
    }
    activeGamePlayers = currentActivePlayers;

    // 🌟 사용자가 설정한 라운드 수 우선 적용
    const rounds = (typeof targetRounds === 'number') ? targetRounds : (selectedGameRounds || 3);
    const side = sideMode || selectedGameSideMode || 'shuffle';

    const titleEl = $('current-game-title');
    if (titleEl) titleEl.textContent = gameObj.title;

    // 인게임 사이드바 알림 영역 초기화
    if ($('gsp-alert-container')) $('gsp-alert-container').innerHTML = '';

    // 인게임 좌측 참가자 목록 사이드바 렌더링
    _renderInGamePlayerSidebar(currentActivePlayers, gameKey);

    const devRestartBtn = $('btn-dev-restart-game');
    if (devRestartBtn) devRestartBtn.classList.toggle('hidden', !isDevMode);

    showScreen('game');
    _hideResultOverlay();

    const myEffectiveId = String(P2P.getMyId() || (isDevMode ? 'dev-player' : ''));
    const amISpectator = isDevMode
      ? false
      : (isSpectator || !currentActivePlayers.some(p => String(p.id) === myEffectiveId));
    const context = {
      players: currentActivePlayers, // 🌟 오직 게임에 참여 중인 플레이어들만 포함 (관전자는 제외되어 턴 넘김 버그 원천 차단)
      myId: P2P.getMyId() || (isDevMode ? 'dev-player' : ''),
      myNickname: myNickname || '익명',
      isHost: P2P.isHost() || isDevMode,
      isDevMode: isDevMode, // 🌟 개발자 1인 연속 턴 모드 플래그
      startWord: startWord,
      targetRounds: rounds,
      sideMode: side,
      isSpectator: amISpectator, // 🌟 관전자 여부 플래그
      myCoins: myCoins,
      updateCoins: (coins) => {
        myCoins = Number(coins) || 0;
        localStorage.setItem('arcade_user_coins', String(myCoins));
        _updateCoinsUI();
      }
    };

    const startLoadedModule = (mod) => {
      if (myLaunchSeq !== _gameLaunchSeq) return;
      if (!mod || typeof mod.init !== 'function') {
        if ($('game-content')) {
          $('game-content').innerHTML = `<div style="padding:36px 20px;text-align:center;color:var(--t2);font-weight:800;">게임을 불러오지 못했습니다. 네트워크를 확인한 뒤 다시 시도해 주세요.</div>`;
        }
        showToast(`[${gameObj.title}] 게임 모듈을 불러오지 못했습니다.`, 'error');
        return;
      }

      currentGameModule = mod;
      if ($('game-content')) $('game-content').innerHTML = '';
      console.log('[App] 게임 런치 context:', gameKey, 'targetRounds:', rounds, 'sideMode:', side, 'players:', currentActivePlayers.map(p=>p.name));

      const afterModuleInit = () => {
        if (myLaunchSeq !== _gameLaunchSeq) return;
        _isCurrentGameInitialized = true;
        if (P2P.isHost() && !isDevMode) {
          if (_readyGamePeers.size > 0 && currentGameModule && typeof currentGameModule.sendSnapshotTo === 'function') {
            _readyGamePeers.forEach((pid) => {
              try { currentGameModule.sendSnapshotTo(pid); } catch (e) { console.warn('[Host] queued snapshot warn:', e); }
            });
            _readyGamePeers.clear();
          }
        } else if (!isDevMode) {
          const sendReadySignal = () => {
            if (myLaunchSeq !== _gameLaunchSeq || !isRoomGameActive) return;
            P2P.send({ type: 'game_client_ready', game: gameKey, launchSeq: remoteLaunchSeq || myLaunchSeq });
          };
          sendReadySignal();
          _guestReadyRetryTimers.push(setTimeout(sendReadySignal, 900));
          _guestReadyRetryTimers.push(setTimeout(sendReadySignal, 2200));
        }
      };

      const needCountdown = ['apple', 'wordchain', 'typing', 'minesweeper'].includes(gameKey);
      if (needCountdown) {
        _runCountdown(() => {
          if (myLaunchSeq !== _gameLaunchSeq) return;
          currentGameModule.init($('game-content'), _handleGameResult, context);
          afterModuleInit();
        });
      } else {
        currentGameModule.init($('game-content'), _handleGameResult, context);
        afterModuleInit();
      }
    };

    const alreadyLoaded = gameObj.getModule ? gameObj.getModule() : gameObj.module;
    if (alreadyLoaded) {
      _ensureGamesCss().then(() => startLoadedModule(alreadyLoaded));
      return;
    }

    if ($('game-content')) {
      $('game-content').innerHTML = `
        <div style="display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;padding:64px 20px;color:var(--t2);font-weight:800;">
          <div class="loading-ring"><div></div><div></div><div></div><div></div></div>
          <span>${_escapeHtml ? _escapeHtml(gameObj.title) : gameObj.title} 불러오는 중...</span>
        </div>
      `;
    }

    _ensureGameLoaded(gameKey)
      .then(mod => startLoadedModule(mod))
      .catch(err => {
        console.error('[LazyLoad] 게임 로드 실패:', gameKey, err);
        if (myLaunchSeq !== _gameLaunchSeq) return;
        startLoadedModule(null);
      });
  }

  // ── 인게임 참가자 사이드바 렌더링 ──
  function _renderInGamePlayerSidebar(currentActivePlayers, gameKey, currentTurnPlayerIdOrIdx) {
    // 🌟 턴 인덱스/ID 영구 기억 및 유지
    if (currentTurnPlayerIdOrIdx !== undefined && currentTurnPlayerIdOrIdx !== null) {
      lastKnownTurnPlayerIdOrIdx = currentTurnPlayerIdOrIdx;
    } else {
      currentTurnPlayerIdOrIdx = lastKnownTurnPlayerIdOrIdx;
    }

    // 🌟 1. 활성 플레이어 목록 확보 (절대 빈 배열이 되지 않도록 3단계 fallback)
    let list = (Array.isArray(currentActivePlayers) && currentActivePlayers.length > 0)
      ? currentActivePlayers
      : (Array.isArray(activeGamePlayers) && activeGamePlayers.length > 0)
        ? activeGamePlayers
        : roomPlayers.filter(p => !p.isSpectator);

    if (!list || list.length === 0) {
      list = roomPlayers;
    }

    const myId = String(P2P.getMyId() || (isDevMode ? 'dev-player' : ''));
    // 🌟 2. 관전자 목록은 list에 포함되지 않은 나머지 유저들로만 정확하게 필터링
    const spectators = roomPlayers.filter(rp => !list.some(ap => String(ap.id) === String(rp.id)) && rp.isSpectating !== false);

    if ($('gsp-count')) $('gsp-count').textContent = list.length + (spectators.length > 0 ? ` (관전 ${spectators.length})` : '');
    const listEl = $('gsp-player-list');
    if (!listEl) return;
    listEl.innerHTML = '';

// 1. 게임 플레이어 목록 렌더링
    list.forEach((p, idx) => {
      const isMe = (String(p.id) === myId);
      const isTurn = _checkIsPlayerTurn(p, idx, currentTurnPlayerIdOrIdx, gameKey);

      let orderTag = _getPlayerOrderTag(gameKey, idx, isTurn);

      const amIHost = P2P.isHost() || isHostPlayer;
      const canManage = amIHost && !p.isHost && !isMe;
      const li = document.createElement('li');
      li.id = `gsp-item-${idx}`;

      // 🌟 [추가 1] 인게임 플레이어 ID 속성 부여
      li.setAttribute('data-player-id', p.id);
      const cardTheme = p.profileCard || (isMe ? myProfileCard : 'default');
      const pFrame = p.avatarFrame || (isMe ? myAvatarFrame : 'default');
      const frameClass = _getAvatarFrameClass(pFrame);
      li.className = 'gsp-item' + (isMe ? ' is-me' : '') + (isTurn ? ' is-current-turn' : '') + (canManage ? ' can-manage' : '');
      _applyProfileCardTheme(li, cardTheme);

      const safeGspColor = _sanitizeHexColor(p.avatarColor, '#38a169');
      const safeGspIcon = _sanitizeAvatarIcon(p.avatarIcon, 'ga-avatar ga-av-dog');
      const safeGspNameColor = _sanitizeNameColor(p.nameColor);

      li.innerHTML = `
        <div class="gsp-avatar ${frameClass}" style="background:${safeGspColor};"><i class="${safeGspIcon}"></i></div>
        <div class="gsp-meta">
          <div class="gsp-name ${safeGspNameColor === 'rainbow' ? 'nickname-rainbow' : ''}" style="${safeGspNameColor && safeGspNameColor !== 'rainbow' ? `color:${safeGspNameColor}; font-weight:800;` : ''}">
            ${_escapeHtml(_sanitizeNickname(p.name, '익명'))}
            ${p.isHost ? '<i class="fa-solid fa-crown" style="color:var(--yellow);font-size:0.75rem;"></i>' : ''}
          </div>
          <div class="gsp-tag" style="font-weight:700;">${orderTag}</div>
        </div>
      `;

      const triggerBtn = li.querySelector('.btn-manage-trigger');
      if (triggerBtn) {
        triggerBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          e.preventDefault();
          _openPlayerActionMenu(e, p);
        });
      }
      li.addEventListener('click', (e) => {
        if (!e.target.closest('.btn-manage-trigger')) {
          if (currentGameModule && typeof currentGameModule.openOpponentViewer === 'function' && !isMe) {
            currentGameModule.openOpponentViewer(p.id);
            return;
          }
          _openPlayerActionMenu(e, p);
        }
      });

      listEl.appendChild(li);
    });

    // 2. 🌟 관전자 목록 섹션 렌더링
    if (spectators.length > 0) {
      const specHeader = document.createElement('li');
      specHeader.className = 'gsp-spectator-header';
      specHeader.innerHTML = `<i class="fa-solid fa-eye"></i> 관전자 (${spectators.length}명)`;
      listEl.appendChild(specHeader);

      spectators.forEach(sp => {
        const isMe = (String(sp.id) === myId);
        const amIHost = P2P.isHost() || isHostPlayer;
        const canManage = amIHost && !sp.isHost && !isMe;
        const li = document.createElement('li');

        // 🌟 [추가 2] 관전자 ID 속성 부여
        li.setAttribute('data-player-id', sp.id);
        const cardTheme = sp.profileCard || (isMe ? myProfileCard : 'default');
        const spFrame = sp.avatarFrame || (isMe ? myAvatarFrame : 'default');
        const spFrameClass = _getAvatarFrameClass(spFrame);
        li.className = 'gsp-item gsp-spectator-item' + (isMe ? ' is-me' : '') + (canManage ? ' can-manage' : '');
        _applyProfileCardTheme(li, cardTheme);

        const safeSpColor = _sanitizeHexColor(sp.avatarColor, '#718096');
        const safeSpIcon = _sanitizeAvatarIcon(sp.avatarIcon, 'ga-avatar ga-av-dog');
        const safeSpNameColor = _sanitizeNameColor(sp.nameColor);

        li.innerHTML = `
          <div class="gsp-avatar ${spFrameClass}" style="background:${safeSpColor}; opacity:0.85;"><i class="${safeSpIcon}"></i></div>
          <div class="gsp-meta">
            <div class="gsp-name ${safeSpNameColor === 'rainbow' ? 'nickname-rainbow' : ''}" style="${safeSpNameColor && safeSpNameColor !== 'rainbow' ? `color:${safeSpNameColor}; font-weight:800;` : ''}">
              ${_escapeHtml(_sanitizeNickname(sp.name, '관전자'))}
            </div>
            <div class="gsp-tag" style="color:var(--t3);font-size:0.7rem;"><i class="fa-regular fa-eye"></i> 실시간 관전 중</div>
          </div>
        `;

        const triggerBtn = li.querySelector('.btn-manage-trigger');
        if (triggerBtn) {
          triggerBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            e.preventDefault();
            _openPlayerActionMenu(e, sp);
          });
        }
        li.addEventListener('click', (e) => {
          if (!e.target.closest('.btn-manage-trigger')) {
            _openPlayerActionMenu(e, sp);
          }
        });

        listEl.appendChild(li);
      });
    }
    // 🌟 사이드바 재렌더링 후 현재 활성화된 이모지가 있다면 즉시 복원
    if (typeof activeProfileEmojis !== 'undefined') {
      Object.keys(activeProfileEmojis).forEach(pId => {
        if (activeProfileEmojis[pId]) {
          _renderProfileEmojiDOM(pId, activeProfileEmojis[pId].emojiSrc);
        }
      });
    }

    if (typeof currentGameModule !== 'undefined' && currentGameModule && typeof currentGameModule.onSidebarRedrawn === 'function') {
      currentGameModule.onSidebarRedrawn();
    }
    _triggerTurnScroll();

    if (_bridge) {
      _bridge.emit('game:stateChanged', {
        gameKey: gameKey || selectedGameKey || 'gomoku',
        title: (GAMES[gameKey || selectedGameKey] && GAMES[gameKey || selectedGameKey].title) || '',
        isSpectating: !!isMySpectating,
        turnPlayerIdOrIdx: currentTurnPlayerIdOrIdx,
        players: list.map((p, idx) => ({
          id: p.id,
          name: _sanitizeNickname(p.name, '익명'),
          avatarIcon: _sanitizeAvatarIcon(p.avatarIcon, 'ga-avatar ga-av-dog'),
          avatarColor: _sanitizeHexColor(p.avatarColor, '#38a169'),
          nameColor: _sanitizeNameColor(p.nameColor),
          profileCard: _sanitizeProfileCard(p.profileCard),
          cardTone: _getProfileCardTone(p.profileCard),
          avatarFrame: _sanitizeAvatarFrame(p.avatarFrame),
          isHost: !!p.isHost,
          isMe: String(p.id) === myId,
          isTurn: _checkIsPlayerTurn(p, idx, currentTurnPlayerIdOrIdx, gameKey),
          orderTag: _getPlayerOrderTag(gameKey, idx, _checkIsPlayerTurn(p, idx, currentTurnPlayerIdOrIdx, gameKey))
        })),
        spectators: spectators.map((sp) => ({
          id: sp.id,
          name: _sanitizeNickname(sp.name, '관전자'),
          avatarIcon: _sanitizeAvatarIcon(sp.avatarIcon, 'ga-avatar ga-av-dog'),
          avatarColor: _sanitizeHexColor(sp.avatarColor, '#718096'),
          isMe: String(sp.id) === myId
        }))
      });
    }
  }

  function _checkIsPlayerTurn(playerObj, playerIdx, currentTurnPlayerIdOrIdx, gameKey) {
    if (currentTurnPlayerIdOrIdx === undefined || currentTurnPlayerIdOrIdx === null) return false;
    const gKey = gameKey || selectedGameKey;

    if (gKey === 'gomoku') {
      if (currentTurnPlayerIdOrIdx === 'black' || currentTurnPlayerIdOrIdx === 1 || currentTurnPlayerIdOrIdx === 0) {
        return (playerIdx === (currentTurnPlayerIdOrIdx === 1 ? 0 : (currentTurnPlayerIdOrIdx === 0 ? 0 : (currentTurnPlayerIdOrIdx === 'black' ? 0 : 1))));
      }
      return (playerIdx === 1);
    } else if (gKey === 'chess') {
      if (currentTurnPlayerIdOrIdx === 'w' || currentTurnPlayerIdOrIdx === 'white') return (playerIdx === 0);
      if (currentTurnPlayerIdOrIdx === 'b' || currentTurnPlayerIdOrIdx === 'black') return (playerIdx === 1);
      return (playerIdx === Number(currentTurnPlayerIdOrIdx));
    } else if (gKey === 'onechess') {
      return (
        String(playerObj.id) === String(currentTurnPlayerIdOrIdx) ||
        playerIdx === Number(currentTurnPlayerIdOrIdx)
      );
    } else {
      // 3인 이상 게임 (야추, 윷놀이, 캐치마인드, 베스킨31, 끝말잇기, 쿼리도 등)
      return (
        String(playerObj.id) === String(currentTurnPlayerIdOrIdx) ||
        playerIdx === Number(currentTurnPlayerIdOrIdx)
      );
    }
  }

  function _getPlayerOrderTag(gameKey, idx, isTurn) {
    const gKey = gameKey || selectedGameKey;

    // 공통 스타일
    const turnStyle = 'color:var(--brand-text);font-weight:800;';
    const idleStyle = 'color:var(--text-tertiary);font-weight:600;';
    const turnIcon = '<i class="fa-solid fa-caret-right" style="font-size:0.8rem;"></i>';

    if (gKey === 'gomoku') {
      const color = idx === 0 ? '#1a1a1a' : '#e2e8f0';
      const border = idx === 0 ? '1px solid #555' : '1px solid #aaa';
      const label = idx === 0 ? '흑' : '백';
      const stone = `<span style="display:inline-block;width:11px;height:11px;border-radius:50%;background:${color};border:${border};vertical-align:middle;margin-right:4px;"></span>`;
      return isTurn
        ? `<span style="${turnStyle}">${turnIcon} ${stone}${label} (턴)</span>`
        : `<span style="${idleStyle}">${stone}${label}</span>`;

    } else if (gKey === 'chess') {
      const color = idx === 0 ? '#e2e8f0' : '#1a1a1a';
      const border = idx === 0 ? '1px solid #aaa' : '1px solid #555';
      const label = idx === 0 ? '백' : '흑';
      const stone = `<span style="display:inline-block;width:11px;height:11px;border-radius:50%;background:${color};border:${border};vertical-align:middle;margin-right:4px;"></span>`;
      return isTurn
        ? `<span style="${turnStyle}">${turnIcon} ${stone}${label} (턴)</span>`
        : `<span style="${idleStyle}">${stone}${label}</span>`;

    } else if (gKey === 'onechess') {
      const sideColor = (window.OneChessGame && typeof window.OneChessGame.getPlayerColor === 'function')
        ? window.OneChessGame.getPlayerColor(idx)
        : (idx === 0 ? 'w' : 'b');
      const isWhite = (sideColor === 'w');
      const color = isWhite ? '#e2e8f0' : '#1a1a1a';
      const border = isWhite ? '1px solid #aaa' : '1px solid #555';
      const label = isWhite ? '백' : '흑';
      const stone = `<span style="display:inline-block;width:11px;height:11px;border-radius:50%;background:${color};border:${border};vertical-align:middle;margin-right:4px;"></span>`;
      return isTurn
        ? `<span style="${turnStyle}">${turnIcon} ${stone}${label} (턴)</span>`
        : `<span style="${idleStyle}">${stone}${label}</span>`;


    } else if (gKey === 'quoridor') {
      const clr = idx === 0 ? '#3182ce' : '#e53e3e';
      const label = idx === 0 ? '하단' : '상단';
      const dot = `<span style="display:inline-block;width:9px;height:9px;border-radius:50%;background:${clr};vertical-align:middle;margin-right:4px;"></span>`;
      return isTurn
        ? `<span style="color:${clr};font-weight:900;">${turnIcon} ${dot}${label} (턴)</span>`
        : `<span style="${idleStyle}">${dot}${label}</span>`;

    } else if (gKey === 'janggi' || gKey === 'alkkagi') {
      const clr = idx === 0 ? '#0b388f' : '#cc1f1a';
      const label = idx === 0 ? '초' : '한';
      const dot = `<span style="display:inline-block;width:9px;height:9px;border-radius:50%;background:${clr};vertical-align:middle;margin-right:4px;"></span>`;
      return isTurn
        ? `<span style="color:${clr};font-weight:900;">${turnIcon} ${dot}${label} (턴)</span>`
        : `<span style="${idleStyle}">${dot}${label}</span>`;

    } else if (gKey === 'catchmind') {
      // 캐치마인드: 점수는 onSidebarRedrawn에서 별도 처리
      return isTurn
        ? `<span style="color:#ea580c;font-weight:900;"><i class="fa-solid fa-paintbrush" style="font-size:0.8rem;"></i> 출제자</span>`
        : `<span style="${idleStyle}"><i class="fa-solid fa-magnifying-glass" style="font-size:0.75rem;"></i> 맞히는 중</span>`;

    } else if (gKey === 'twentyq') {
      return isTurn
        ? `<span style="color:#ea580c;font-weight:900;"><i class="fa-solid fa-lightbulb" style="font-size:0.8rem;"></i> 출제자</span>`
        : `<span style="${idleStyle}"><i class="fa-solid fa-magnifying-glass" style="font-size:0.75rem;"></i> 추리 중</span>`;

    } else if (gKey === 'yutnori') {
      const colors = ['#e53e3e', '#3182ce', '#38a169', '#d69e2e'];
      const labels = ['빨강', '파랑', '초록', '노랑'];
      const clr = colors[idx % colors.length];
      const lbl = labels[idx % labels.length];
      let finCount = 0;
      if (window.Yutnori && typeof window.Yutnori.getPlayerFinishedCount === 'function') {
        finCount = window.Yutnori.getPlayerFinishedCount(idx);
      }
      const badge = `<span style="display:inline-block;width:9px;height:9px;border-radius:50%;background:${clr};vertical-align:middle;margin-right:3px;"></span>`;
      const fin = `<span class="yut-gsp-finished-badge"><i class="fa-solid fa-flag-checkered"></i> ${finCount}/4</span>`;
      return (isTurn
        ? `<span style="color:${clr};font-weight:900;">${turnIcon} ${badge}${lbl} (턴)</span>`
        : `<span style="${idleStyle}">${badge}${lbl}</span>`) + fin;

    } else {
      // 야추, 베스킨31, 끝말잇기, 룰렛 등
      const orderNum = `${idx + 1}번`;
      return isTurn
        ? `<span style="${turnStyle}">${turnIcon} ${orderNum} (턴)</span>`
        : `<span style="${idleStyle}">${orderNum}</span>`;
    }
  }

  function updateInGameTurn(currentTurnPlayerIdOrIdx) {
    if (currentTurnPlayerIdOrIdx === null) {
      lastKnownTurnPlayerIdOrIdx = null;
    } else if (currentTurnPlayerIdOrIdx !== undefined) {
      lastKnownTurnPlayerIdOrIdx = currentTurnPlayerIdOrIdx;
    }

    const list = activeGamePlayers.length > 0 ? activeGamePlayers : roomPlayers;
    list.forEach((p, idx) => {
      const el = document.getElementById(`gsp-item-${idx}`);
      if (!el) return;

      const isTurn = (lastKnownTurnPlayerIdOrIdx === null)
        ? false
        : _checkIsPlayerTurn(p, idx, lastKnownTurnPlayerIdOrIdx, selectedGameKey);

      el.classList.toggle('is-current-turn', !!isTurn);
      el.classList.toggle('is-turn-active', !!isTurn);

      const tagEl = el.querySelector('.gsp-tag');
      if (tagEl && !el.classList.contains('is-solved')) {
        tagEl.innerHTML = _getPlayerOrderTag(selectedGameKey, idx, isTurn);
      }
    });

    if (lastKnownTurnPlayerIdOrIdx !== null) {
      _triggerTurnScroll();
    }
  }

  // 🌟 현재 턴 플레이어로 인게임 참가자 목록 자연스럽게 스크롤 (데스크톱 세로 / 모바일 가로 모두 대응)
  function _scrollToCurrentTurnPlayer() {
    const listEl = $('gsp-player-list');
    if (!listEl) return;
    const currentTurnEl = listEl.querySelector('.gsp-item.is-current-turn');
    if (!currentTurnEl) return;

    const isHorizontal = listEl.scrollWidth > listEl.clientWidth + 2 && listEl.scrollHeight <= listEl.clientHeight + 2;
    if (isHorizontal) {
      const listRect = listEl.getBoundingClientRect();
      const itemRect = currentTurnEl.getBoundingClientRect();
      const centerOffset = (listRect.width - itemRect.width) / 2;
      const targetLeft = Math.max(0, listEl.scrollLeft + (itemRect.left - listRect.left) - centerOffset);
      if (Math.abs(listEl.scrollLeft - targetLeft) < 2) return;
      listEl.scrollTo({ left: targetLeft, behavior: 'smooth' });
      return;
    }

    // 목록이 한 화면에 다 보이면 불필요한 스크롤 호출을 생략 (화면 떨림 방지)
    if (listEl.scrollHeight <= listEl.clientHeight + 2) return;
    const listRect = listEl.getBoundingClientRect();
    const itemRect = currentTurnEl.getBoundingClientRect();
    const targetScrollTop = Math.max(0, listEl.scrollTop + (itemRect.top - listRect.top));
    if (Math.abs(listEl.scrollTop - targetScrollTop) < 2) return;
    listEl.scrollTo({ top: targetScrollTop, behavior: 'smooth' });
  }

  // 🌟 턴 변경 및 DOM 렌더링 후 스크롤이 확실하게 동작하도록 다중 타이머 안전 호출
  function _triggerTurnScroll() {
    requestAnimationFrame(() => {
      _scrollToCurrentTurnPlayer();
    });
    setTimeout(() => {
      _scrollToCurrentTurnPlayer();
    }, 60);
    setTimeout(() => {
      _scrollToCurrentTurnPlayer();
    }, 180);
  }

  // 게임 결과 콜백
  function _handleGameResult(win, drawInfo, customLeaderboard) {
    const myEffectiveId = P2P.getMyId() || (isDevMode ? 'dev-player' : '');
    const isSpectatorResult = !isDevMode && activeGamePlayers.length > 0 && !activeGamePlayers.some(p => String(p.id) === String(myEffectiveId));
    if (isSpectatorResult) {
      _showResultOverlay(win, drawInfo, customLeaderboard, null, null, true);
      return;
    }

    let resultType = 'lose';
    let iAmWinner = false;

    if (drawInfo && typeof drawInfo === 'object' && drawInfo.isDraw) {
      resultType = 'draw';
      iAmWinner = false;
    } else if (customLeaderboard && customLeaderboard.length > 0) {
      const winner = customLeaderboard[0];
      iAmWinner = (winner.id && myEffectiveId)
        ? (String(winner.id) === String(myEffectiveId))
        : (winner.name === myNickname);
      resultType = iAmWinner ? 'win' : 'lose';
    } else if (drawInfo && typeof drawInfo === 'object') {
      resultType = 'draw';
    } else if (win === true) {
      resultType = 'win';
      iAmWinner = true;
    } else {
      resultType = 'lose';
    }

    // 🌟 전적 집계·승리 코인·경험치를 로컬에 모두 반영한 뒤 클라우드에 단 1회 합산 저장 (동시 저장 레이스 방지)
    let updatedStats = null;
    try {
      updatedStats = _recordGameStats(selectedGameKey, resultType, { skipCloudSave: true });
    } catch (e) {
      console.warn('[Stats] 전적 기록 오류:', e);
    }

    const loggedInUser = (typeof AppSupabase !== 'undefined') ? AppSupabase.getCurrentUser() : null;
    const isLoggedIn = !!(loggedInUser && loggedInUser.id);

    // 🪙 승리 코인 지급 처리 (오직 로그인된 계정에만 지급)
    let coinRewardInfo = null;
    if (resultType === 'win') {
      if (isLoggedIn) {
        myCoins += WIN_REWARD_COINS;
        localStorage.setItem('arcade_user_coins', String(myCoins));
        _updateCoinsUI();
        coinRewardInfo = { granted: true, amount: WIN_REWARD_COINS, total: myCoins };
      } else {
        coinRewardInfo = { granted: false, reason: 'guest' };
      }
    }

    // 🌟 경험치 지급 및 레벨업 산출 (완주 기본 + 승패 + 게임별 진취도)
    let expRewardInfo = null;
    try {
      const expGain = _calcGameProgressionExp(selectedGameKey, resultType, { win, drawInfo, customLeaderboard });
      expRewardInfo = _addExperience(expGain, { skipCloudSave: true });
    } catch (e) {
      console.warn('[EXP] 경험치 지급 오류:', e);
    }

    if (isLoggedIn) {
      const rewardPatch = {
        level: myLevel,
        exp: myExp
      };
      if (updatedStats) rewardPatch.stats = updatedStats;
      if (coinRewardInfo && coinRewardInfo.granted) rewardPatch.coins = myCoins;
      AppSupabase.saveProfile(loggedInUser.id, rewardPatch).then((res) => {
        if (!res || !res.success) {
          console.warn('[Result] 경기 보상 클라우드 저장 실패:', res && res.error);
        }
      });
    }

    _showResultOverlay(win, drawInfo, customLeaderboard, coinRewardInfo, expRewardInfo, false);
  }

  function _resolveResultPlayerProfile(item, myEffectiveId) {
    const pool = activeGamePlayers.length > 0 ? activeGamePlayers : roomPlayers;
    let found = null;
    if (item && item.id !== undefined && item.id !== null) {
      found = pool.find(p => String(p.id) === String(item.id)) || roomPlayers.find(p => String(p.id) === String(item.id));
    }
    if (!found && item && item.name) {
      found = pool.find(p => p.name === item.name) || roomPlayers.find(p => p.name === item.name);
    }
    const isMe = (item && item.id && myEffectiveId && String(item.id) === String(myEffectiveId))
      || (found && myEffectiveId && String(found.id) === String(myEffectiveId))
      || (!found && item && item.name === myNickname);
    return {
      name: _sanitizeNickname((item && item.name) || (found && found.name) || (isMe ? myNickname : '참가자'), '참가자'),
      avatarIcon: _sanitizeAvatarIcon((item && item.avatarIcon) || (found && found.avatarIcon) || (isMe ? myAvatarIcon : 'ga-avatar ga-av-dog'), 'ga-avatar ga-av-dog'),
      avatarColor: _sanitizeHexColor((item && item.avatarColor) || (found && found.avatarColor) || (isMe ? myAvatarColor : '#38a169'), '#38a169'),
      avatarFrame: (item && item.avatarFrame) || (found && found.avatarFrame) || (isMe ? myAvatarFrame : 'default'),
      profileCard: (item && item.profileCard) || (found && found.profileCard) || (isMe ? myProfileCard : 'default'),
      nameColor: _sanitizeNameColor((item && item.nameColor) || (found && found.nameColor) || (isMe ? myNicknameColor : null)),
      isMe
    };
  }

  function _renderResultRankRows(entries, myEffectiveId) {
    if (!Array.isArray(entries) || entries.length === 0) return '';
    return entries.map((entry, idx) => {
      const prof = _resolveResultPlayerProfile(entry, myEffectiveId);
      const cardClass = _getProfileCardThemeClass(prof.profileCard);
      const cardTone = _getProfileCardTone(prof.profileCard);
      const toneAttr = cardTone ? ` data-card-tone="${cardTone}"` : '';
      const frameClass = _getAvatarFrameClass(prof.avatarFrame);
      const nameCls = prof.nameColor === 'rainbow' ? 'nickname-rainbow' : '';
      const nameStyle = (prof.nameColor && prof.nameColor !== 'rainbow')
        ? ` style="color:${prof.nameColor};"`
        : '';
      const rankNum = entry.rankText !== undefined ? _escapeHtml(String(entry.rankText)) : String(idx + 1);
      const subHtml = entry.subText ? `<span class="result-rank-sub">${_escapeHtml(entry.subText)}</span>` : '';
      const scoreHtml = entry.scoreDisplay ? _escapeHtml(String(entry.scoreDisplay)) : '';
      return `
        <div class="result-rank-row ${cardClass}"${toneAttr}>
          <div class="result-rank-num">${rankNum}</div>
          <div class="result-rank-player">
            <div class="result-rank-avatar ${frameClass}" style="background:${prof.avatarColor};"><i class="${prof.avatarIcon}"></i></div>
            <div style="min-width:0;">
              <span class="result-rank-name ${nameCls}"${nameStyle}>${_escapeHtml(prof.name)}</span>
              ${subHtml}
            </div>
          </div>
          <div class="result-rank-score">${scoreHtml}</div>
        </div>
      `;
    }).join('');
  }

  function _buildTwoPlayerRankEntries(win, isDraw, drawInfo, isSpectatorResult, myEffectiveId) {
    const pool = (activeGamePlayers.length > 0 ? activeGamePlayers : roomPlayers).filter(p => !p.isSpectator);
    const meObj = pool.find(p => String(p.id) === String(myEffectiveId)) || {
      id: myEffectiveId || 'me',
      name: myNickname || '나',
      avatarIcon: myAvatarIcon,
      avatarColor: myAvatarColor,
      avatarFrame: myAvatarFrame,
      profileCard: myProfileCard,
      nameColor: myNicknameColor
    };
    const oppObj = pool.find(p => String(p.id) !== String(myEffectiveId));
    if (isSpectatorResult) {
      return pool.slice(0, 4).map((p, idx) => ({
        ...p,
        rankText: String(idx + 1),
        scoreDisplay: '참가'
      }));
    }
    if (isDraw) {
      const hasScores = drawInfo && typeof drawInfo === 'object' && (drawInfo.myScore !== undefined || drawInfo.oppScore !== undefined);
      const entries = [{
        ...meObj,
        rankText: '1',
        subText: '나',
        scoreDisplay: hasScores ? `${drawInfo.myScore || 0}점` : '무승부'
      }];
      if (oppObj) {
        entries.push({
          ...oppObj,
          rankText: '1',
          scoreDisplay: hasScores ? `${drawInfo.oppScore || 0}점` : '무승부'
        });
      }
      return entries;
    }
    const entries = [];
    if (win) {
      entries.push({ ...meObj, rankText: '1', subText: '나', scoreDisplay: '승리' });
      if (oppObj) entries.push({ ...oppObj, rankText: '2', scoreDisplay: '패배' });
    } else {
      if (oppObj) entries.push({ ...oppObj, rankText: '1', scoreDisplay: '승리' });
      entries.push({ ...meObj, rankText: oppObj ? '2' : '1', subText: '나', scoreDisplay: '패배' });
    }
    return entries;
  }

  function _showResultOverlay(win, drawInfo, customLeaderboard, coinRewardInfo = null, expRewardInfo = null, isSpectatorResult = false) {
    const iconEl = $('result-icon');
    const titleEl = $('result-title');
    const msgEl = $('result-message');
    const scoreRowEl = $('result-score-row');

    scoreRowEl.innerHTML = '';

    const myP2PId = ((typeof P2P !== 'undefined' && typeof P2P.getMyId === 'function') ? P2P.getMyId() : '') || (isDevMode ? 'dev-player' : '');
    const reasonMsg = (typeof drawInfo === 'string')
      ? drawInfo
      : (drawInfo && typeof drawInfo === 'object' && drawInfo.reason ? drawInfo.reason : null);
    const isDrawObject = (drawInfo && typeof drawInfo === 'object');

    if (isDrawObject && drawInfo.isDraw && customLeaderboard && customLeaderboard.length > 0) {
      iconEl.innerHTML = '<i class="fa-solid fa-handshake"></i>';
      iconEl.style.color = 'var(--sky)';
      iconEl.style.background = 'var(--sky-tint)';
      iconEl.style.borderColor = 'var(--sky-border)';

      titleEl.textContent = '무승부!';
      titleEl.style.color = 'var(--sky)';
      msgEl.textContent = reasonMsg || '동점으로 무승부가 되었어요.';

      const entries = customLeaderboard.map((item, idx) => ({
        ...item,
        rankText: (item.score === customLeaderboard[0].score) ? '1' : String(idx + 1),
        scoreDisplay: item.scoreText ? String(item.scoreText) : `${Number(item.score) || 0}점`
      }));
      scoreRowEl.innerHTML = _renderResultRankRows(entries, myP2PId);
      scoreRowEl.classList.remove('hidden');
      Sound.playClick();
      _stopVictoryEffect();

    } else if (customLeaderboard && customLeaderboard.length > 0) {
      const winner = customLeaderboard[0];
      const iAmWinner = !isSpectatorResult && ((winner.id && myP2PId) ? (String(winner.id) === String(myP2PId)) : (winner.name === myNickname));

      iconEl.innerHTML = isSpectatorResult
        ? '<i class="fa-solid fa-eye"></i>'
        : (iAmWinner ? '<i class="fa-solid fa-trophy"></i>' : '<i class="fa-solid fa-medal"></i>');
      iconEl.style.color = isSpectatorResult ? 'var(--sky)' : (iAmWinner ? 'var(--green)' : 'var(--yellow)');
      iconEl.style.background = isSpectatorResult ? 'var(--sky-tint)' : (iAmWinner ? 'var(--green-tint)' : 'var(--yellow-tint)');
      iconEl.style.borderColor = isSpectatorResult ? 'var(--sky-border)' : (iAmWinner ? 'var(--green-border)' : 'var(--yellow-border)');

      titleEl.textContent = iAmWinner ? '1위 달성! 우승!' : `${_sanitizeNickname(winner.name, '우승자')}님 우승!`;
      titleEl.style.color = iAmWinner ? 'var(--green-deep)' : 'var(--t1)';
      msgEl.textContent = isSpectatorResult
        ? (reasonMsg || '관전하던 게임이 종료되었습니다. 최종 순위표를 확인하세요.')
        : (reasonMsg || '게임이 종료되었습니다. 최종 순위표를 확인하세요.');

      const entries = customLeaderboard.map((item, idx) => ({
        ...item,
        rankText: String(idx + 1),
        scoreDisplay: item.scoreText ? String(item.scoreText) : `${Number(item.score) || 0}점`
      }));
      scoreRowEl.innerHTML = _renderResultRankRows(entries, myP2PId);
      scoreRowEl.classList.remove('hidden');

      if (iAmWinner) {
        Sound.playWin();
        _triggerVictoryEffect(myVictoryEffect);
      } else {
        if (!isSpectatorResult) Sound.playLose();
        else Sound.playClick();
        _stopVictoryEffect();
      }

    } else if (isSpectatorResult) {
      iconEl.innerHTML = '<i class="fa-solid fa-eye"></i>';
      iconEl.style.color = 'var(--sky)';
      iconEl.style.background = 'var(--sky-tint)';
      iconEl.style.borderColor = 'var(--sky-border)';

      titleEl.textContent = '관전 종료';
      titleEl.style.color = 'var(--t1)';
      msgEl.textContent = reasonMsg || '관전하던 게임이 종료되었습니다.';
      const entries = _buildTwoPlayerRankEntries(false, false, drawInfo, true, myP2PId);
      if (entries.length > 0) {
        scoreRowEl.innerHTML = _renderResultRankRows(entries, myP2PId);
        scoreRowEl.classList.remove('hidden');
      } else {
        scoreRowEl.classList.add('hidden');
      }
      _stopVictoryEffect();

    } else if (isDrawObject) {
      iconEl.innerHTML = '<i class="fa-solid fa-handshake"></i>';
      iconEl.style.color = 'var(--sky)';
      iconEl.style.background = 'var(--sky-tint)';
      iconEl.style.borderColor = 'var(--sky-border)';

      titleEl.textContent = '무승부!';
      titleEl.style.color = 'var(--sky)';
      msgEl.textContent = '치열한 접전 끝에 무승부로 끝났습니다!';
      scoreRowEl.innerHTML = _renderResultRankRows(_buildTwoPlayerRankEntries(false, true, drawInfo, false, myP2PId), myP2PId);
      scoreRowEl.classList.remove('hidden');
      Sound.playClick();
      _stopVictoryEffect();

    } else if (win) {
      iconEl.innerHTML = '<i class="fa-solid fa-trophy"></i>';
      iconEl.style.color = 'var(--green)';
      iconEl.style.background = 'var(--green-tint)';
      iconEl.style.borderColor = 'var(--green-border)';

      titleEl.textContent = '승리!';
      titleEl.style.color = 'var(--green-deep)';
      msgEl.textContent = reasonMsg || '멋진 승리입니다! 축하합니다!';
      scoreRowEl.innerHTML = _renderResultRankRows(_buildTwoPlayerRankEntries(true, false, drawInfo, false, myP2PId), myP2PId);
      scoreRowEl.classList.remove('hidden');
      Sound.playWin();
      _triggerVictoryEffect(myVictoryEffect);

    } else {
      iconEl.innerHTML = '<i class="fa-regular fa-face-frown"></i>';
      iconEl.style.color = 'var(--coral)';
      iconEl.style.background = 'var(--coral-tint)';
      iconEl.style.borderColor = 'var(--coral-border)';

      titleEl.textContent = '패배';
      titleEl.style.color = 'var(--coral)';
      msgEl.textContent = reasonMsg || '아쉽게 패배했습니다. 다시 도전해 보세요!';
      scoreRowEl.innerHTML = _renderResultRankRows(_buildTwoPlayerRankEntries(false, false, drawInfo, false, myP2PId), myP2PId);
      scoreRowEl.classList.remove('hidden');
      Sound.playLose();
      _stopVictoryEffect();
    }

    // 🌟 경험치 및 레벨업 보상 배너 렌더링
    const expBoxEl = $('result-exp-box');
    if (expBoxEl) {
      if (expRewardInfo && expRewardInfo.gained > 0) {
        const isMax = expRewardInfo.newLevel >= MAX_LEVEL;
        const pct = isMax ? 100 : (expRewardInfo.reqExp > 0
          ? Math.min(100, Math.max(0, Math.floor((expRewardInfo.currentExp / expRewardInfo.reqExp) * 100)))
          : 0);

        const levelUpBadge = expRewardInfo.leveledUp
          ? `<div class="result-level-up-badge"><i class="fa-solid fa-arrow-trend-up"></i> 레벨업! Lv.${expRewardInfo.oldLevel} → Lv.${expRewardInfo.newLevel}</div>`
          : '';

        expBoxEl.className = 'result-exp-box';
        expBoxEl.innerHTML = `
          ${levelUpBadge}
          <div class="result-exp-main">
            <i class="fa-solid fa-bolt"></i>
            <span>+${expRewardInfo.gained} EXP 획득! (현재: Lv.${expRewardInfo.newLevel}${isMax ? ' MAX' : ` - ${pct}%`})</span>
          </div>
          <div class="result-exp-bar-wrap">
            <div class="result-exp-bar-fill" style="width: ${pct}%;"></div>
          </div>
        `;
        expBoxEl.classList.remove('hidden');
      } else {
        expBoxEl.className = 'result-exp-box hidden';
        expBoxEl.innerHTML = '';
      }
    }

    // 🪙 코인 보상 배너 렌더링
    const coinBoxEl = $('result-coin-box');
    if (coinBoxEl) {
      if (coinRewardInfo && coinRewardInfo.granted) {
        coinBoxEl.className = 'result-coin-box reward-won';
        coinBoxEl.innerHTML = `<i class="fa-solid fa-coins"></i> <span>+${coinRewardInfo.amount} 코인 획득! (현재: ${coinRewardInfo.total.toLocaleString()} 코인)</span>`;
        coinBoxEl.classList.remove('hidden');
      } else if (coinRewardInfo && !coinRewardInfo.granted) {
        coinBoxEl.className = 'result-coin-box reward-guest';
        coinBoxEl.innerHTML = `<i class="fa-solid fa-lock"></i> <span>로그인하시면 승리 시 코인을 모을 수 있습니다!</span>`;
        coinBoxEl.classList.remove('hidden');
      } else {
        coinBoxEl.className = 'result-coin-box hidden';
        coinBoxEl.innerHTML = '';
      }
    }

    const btnRematch = $('btn-result-rematch');
    if (btnRematch) {
      const amIHost = P2P.isHost() || isHostPlayer || isDevMode;
      const canRematchNow = isDevMode || roomPlayers.filter(p => !p.isSpectator).length >= 2;
      if (amIHost) {
        btnRematch.textContent = '한 판 더';
        btnRematch.classList.toggle('hidden', !canRematchNow);
      } else {
        btnRematch.textContent = '한 판 더 요청';
        btnRematch.classList.toggle('hidden', !canRematchNow || isSpectatorResult);
      }
    }

    if ($('game-chat-panel')) $('game-chat-panel').classList.remove('mobile-open');
    if ($('mobile-chat-backdrop')) $('mobile-chat-backdrop').classList.add('hidden');
    if ($('overlay-result')) {
      const modalCard = $('overlay-result').querySelector('.result-modal');
      $('overlay-result').classList.remove('hidden');
      $('overlay-result').scrollTop = 0;
      if (modalCard) modalCard.scrollTop = 0;
    }
  }

  function _hideResultOverlay() {
    _stopVictoryEffect();
    if ($('overlay-result')) $('overlay-result').classList.add('hidden');
    _backHistoryIfModal('result');
  }

  // 결과 화면: 한 판 더 (호스트 즉시 재시작 / 게스트 요청)
  if ($('btn-result-rematch')) {
    $('btn-result-rematch').addEventListener('click', () => {
      const amIHost = P2P.isHost() || isHostPlayer || isDevMode;
      if (amIHost) {
        _hideResultOverlay();
        _startMatchFromRoom(true);
      } else {
        P2P.send({ type: 'rematch_request', name: myNickname });
        showToast('방장에게 한 판 더를 요청했어요.', 'info');
      }
    });
  }

  // 결과 화면: 방으로 돌아가기
  $('btn-result-back-room').addEventListener('click', () => {
    _hideResultOverlay();
    _handleBackToRoomClick();
  });

  // 게임 화면 헤더: 방으로 돌아가기 버튼
  $('btn-back-to-room').addEventListener('click', async () => {
    if (isDevMode) {
      _hideResultOverlay();
      _handleBackToRoomClick();
      return;
    }
    const ok = await showConfirmDialog({
      title: '게임 나가기',
      message: '게임을 종료하고 방으로 돌아가시겠습니까?',
      confirmText: '나가기',
      cancelText: '취소',
      icon: 'fa-solid fa-right-from-bracket',
      isDanger: true
    });
    if (ok) {
      _hideResultOverlay();
      _handleBackToRoomClick();
    }
  });

  function _handleBackToRoomClick() {
    if (isDevMode) {
      _exitGameToRoom();
      return;
    }
    if (P2P.isHost()) {
      // 방장은 모두 함께 방 로비로 복귀
      P2P.send({ type: 'return_to_room' });
      _exitGameToRoom();
    } else {
      // 게스트는 방장 및 다른 참가자들에게 퇴장 알림 전송 후 본인만 방으로 복귀
      P2P.send({
        type: 'guest_leave_game',
        playerId: P2P.getMyId(),
        name: myNickname
      });
      _exitGameToRoom();
    }
  }

  function _exitGameToRoom(pushState = true) {
    _gameLaunchSeq += 1;
    _isCurrentGameInitialized = false;
    _readyGamePeers.clear();
    _clearGuestReadyTimers();
    _clearAllPendingReconnects();
    _hideResultOverlay();
    lastKnownTurnPlayerIdOrIdx = null;
    _lastGameChatEntry = null;
    if (screens.game) {
      screens.game.classList.remove('is-gachi-stage');
      delete screens.game.dataset.gachiGame;
      ['--g-bg', '--g-fg', '--g-mute', '--g-line', '--g-soft'].forEach(v => screens.game.style.removeProperty(v));
    }
    if ($('game-chat-panel')) $('game-chat-panel').classList.remove('mobile-open', 'is-gachi-chat-open');
    if ($('mobile-chat-backdrop')) $('mobile-chat-backdrop').classList.add('hidden');

    if (currentGameModule) {
      try { currentGameModule.destroy(); } catch (e) { console.warn('[App] exit destroy warn:', e); }
      currentGameModule = null;
    }
    if ($('game-content')) $('game-content').innerHTML = '';

    isRoomGameActive = false;
    activeGamePlayers = [];

    if (isDevMode) {
      isMyReady = true;
      isMySpectating = false;
      roomPlayers.forEach(p => {
        p.inGame = false;
        if (p.isBot) p.isReady = true;
      });
    } else if (P2P.isHost()) {
      isMySpectating = false;
      // 방장이 늦게 대기실로 돌아와도, 먼저 돌아와 준비를 누른 게스트(inGame === false)의 준비 상태는 보존
      roomPlayers.forEach(p => {
        if (!p.isHost && p.inGame) {
          p.isReady = false;
        }
        p.inGame = false;
      });
      _enforceGameCapacitySpectators();
      _broadcastRoomState();
      // 🌐 Firebase에 대기 상태 복귀 기록
      if (window.FirebaseLobby && typeof window.FirebaseLobby.updateRoomStatus === 'function') {
        window.FirebaseLobby.updateRoomStatus(currentRoomCode, 'waiting');
      }
    } else {
      isMySpectating = false;
      // 🌟 자동 준비: 설정이 켜진 경우 방으로 돌아오자마자 자동 준비 전환
      const autoReady = localStorage.getItem('arcade_auto_ready') === 'true';
      if (autoReady) {
        isMyReady = true;
        setTimeout(() => {
          P2P.send({ type: 'toggle_ready', isReady: true });
          if (typeof Sound !== 'undefined') {
      if (typeof Sound.playEvent === 'function') {
        Sound.playEvent(isMyReady ? 'social.ready' : 'social.unready');
      } else if (isMyReady) {
        Sound.playReady();
      }
    }
          _updateRoomUI();
        }, 300);
      } else {
        isMyReady = false;
      }
    }

    _enterRoomScreen(pushState);
    _scrollRoomChatToBottom();
  }

  /* ── XSS 방지 이스케이프 ── */
  function _escapeHtml(str) {
    if (!str) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }

  /* =====================================================================
     8. 사이드바 게임 설명 말풍선 팝업 기능
     ===================================================================== */
  const GAME_TOOLTIP_DATA = {
    gomoku: {
      title: '오목',
      icon: 'fa-solid fa-chess-board',
      tag: '2인 전용 • 턴제 전략',
      tagClass: 'tag-2p',
      desc: '15×15 정통 바둑판에서 흑과 백이 번갈아 돌을 놓아 가로, 세로, 대각선으로 먼저 5목을 완성하면 승리하는 2인 두뇌 전략 게임입니다.'
    },
    chess: {
      title: '체스',
      icon: 'fa-solid fa-chess-knight',
      tag: '2인 전용 • 클래식 전략',
      tagClass: 'tag-2p',
      desc: '폰, 나이트, 비숍, 룩, 퀸, 킹의 고유한 이동 규칙을 활용하여 상대방 킹을 궁지에 몰아 체크메이트하는 전 세계 클래식 보드게임입니다.'
    },
    quoridor: {
      title: '쿼리도',
      icon: 'fa-solid fa-border-all',
      tag: '2인 전용 • 미로 탈출',
      tagClass: 'tag-2p',
      desc: '자신의 말을 상대 진영 끝까지 먼저 전진시키거나, 벽을 설치해 상대방의 진로를 차단하는 전략적 미로 탈출 보드게임입니다.'
    },
    baskin31: {
      title: '베스킨라빈스 31',
      icon: 'fa-solid fa-ice-cream',
      tag: '2~5인 • 심리 턴제',
      tagClass: 'tag-multi',
      desc: '자신의 턴마다 1개에서 3개까지 연속된 숫자를 부를 수 있습니다. 마지막 31을 부르게 되는 플레이어가 패배하는 스릴 넘치는 심리 게임입니다.'
    },
    wordchain: {
      title: '끝말잇기',
      icon: 'fa-solid fa-link',
      tag: '2~5인 • 실시간 어휘',
      tagClass: 'tag-multi',
      desc: '제시된 단어의 마지막 글자로 시작하는 올바른 한국어 표준 단어를 제한 시간 내에 입력해야 하는 실시간 어휘 순발력 배틀입니다.'
    },
    apple: {
      title: '사과게임',
      icon: 'fa-solid fa-apple-whole',
      tag: '2~5인 • 숫자 퍼즐',
      tagClass: 'tag-multi',
      desc: '드래그하여 선택한 사과 속 숫자들의 합이 정확히 10이 되면 사과가 제거됩니다. 60초 동안 더 많은 사과를 없애 높은 점수를 기록하세요!'
    },
    typing: {
      title: '타자연습 대결',
      icon: 'fa-solid fa-keyboard',
      tag: '2~5인 • 실시간 속타',
      tagClass: 'tag-multi',
      desc: '실시간으로 주어지는 명문과 문장을 상대방보다 빠르고 정확하게 타이핑하여 승리하는 본격 타자 속도 대결 배틀입니다.'
    },
    catchmind: {
      title: '캐치마인드',
      icon: 'fa-solid fa-paintbrush',
      tag: '2~5인 • 그림 퀴즈',
      tagClass: 'tag-multi',
      desc: '출제자가 캔버스에 실시간으로 그리는 기발한 그림을 보고, 채팅창에 정답을 가장 먼저 맞히는 유쾌한 실시간 드로잉 퀴즈 배틀입니다.'
    },
    twentyq: {
      title: '스무고개',
      icon: 'fa-solid fa-circle-question',
      tag: '2~8인 • O/X 추리 퀴즈',
      tagClass: 'tag-multi',
      desc: '출제자가 비밀 정답을 먼저 입력하면, 나머지 플레이어가 한 명씩 돌아가며 질문하고 출제자가 O / X 버튼으로 답합니다. 20번 안에 맞히면 점수 획득!'
    },
    yutnori: {
      title: '윷놀이',
      icon: 'fa-solid fa-circle-nodes',
      tag: '2~4인 • 전통 보드게임',
      tagClass: 'tag-multi',
      desc: '도, 개, 걸, 윷, 모! 윷가락을 던져 나온 결과로 4개의 말을 이동시키고 상대 말을 잡으며 먼저 모두 골인시키는 전통 말판 게임입니다.'
    },
    janggi: {
      title: '장기',
      icon: 'fa-solid fa-chess-rook',
      tag: '2인 전용 • 전통 전략',
      tagClass: 'tag-2p',
      desc: '9×10 원목 장기판에서 초(楚)와 한(漢)의 16개 기물(차, 포, 마, 상, 사, 졸/병, 궁)을 운용하여 상대방 궁을 제압하는 정통 2인 한국 장기입니다.'
    },
    alkkagi: {
      title: '알까기',
      icon: 'fa-solid fa-burst',
      tag: '2인 전용 • 물리 대결',
      tagClass: 'tag-2p',
      desc: '장기판 위에서 장기알을 슬링샷처럼 당겨 발사하여 상대방의 모든 기물을 판 밖으로 밀어내는 짜릿한 2인 물리 알까기 배틀입니다.'
    },
    yacht: {
      title: '요트 다이스',
      icon: 'fa-solid fa-dice',
      tag: '2~4인 • 주사위 보드게임',
      tagClass: 'tag-multi',
      desc: '5개의 3D 주사위를 최대 3번 굴려 12가지 족보(초이스, 풀하우스, 스트레이트, 요트 등)를 완성하고 최고 점수를 획득하는 보드게임입니다.'
    },
    seotda: {
      title: '섯다',
      icon: 'fa-solid fa-clone',
      tag: '2~5인 • 화투 심리전',
      tagClass: 'tag-multi',
      desc: '1~10월 화투패 2장으로 38광땡부터 망통까지! 짜릿한 판돈 베팅과 쪼기 손맛이 살아있는 정통 2장 섯다 배틀입니다.'
    },
    minesweeper: {
      title: '지뢰찾기',
      icon: 'fa-solid fa-bomb',
      tag: '2~8인 • 실시간 경쟁',
      tagClass: 'tag-multi',
      desc: '동일한 지뢰 맵에서 펼쳐지는 실시간 동시 지뢰찾기 배틀! 안전한 칸을 먼저 모두 찾아내거나 제한 시간 동안 더 많은 칸을 열어 승리하세요.'
    },
    blackjack: {
      title: '블랙잭',
      icon: 'fa-solid fa-diamond',
      tag: '2~5인 • 카드 심리전',
      tagClass: 'tag-multi',
      desc: '딜러와의 카드 대결! 21에 가깝게 카드를 모으되 넘지 마세요. Hit, Stand, Double Down으로 전략을 겨루는 카드 게임입니다.'
    },
    codebreaker: {
      title: '코드 브레이커',
      icon: 'fa-solid fa-key',
      tag: '2~4인 • 숫자 추리',
      tagClass: 'tag-multi',
      desc: '0~11 흑·백 타일을 오름차순으로 추리해 상대의 패를 모두 공개시키는 심리 추리 보드게임입니다. 맞히면 연속 추리도 가능합니다.'
    },
    tilerummy: {
      title: '타일 러미',
      icon: 'fa-solid fa-layer-group',
      tag: '2~4인 • 숫자 조합',
      tagClass: 'tag-multi',
      desc: '4색 1~13 숫자 타일과 와일드(★)를 그룹·런으로 조합해 내 타일을 가장 먼저 모두 내려놓는 두뇌 보드게임입니다. 최초 30점 등록 후 자유로운 테이블 분할과 재배열을 즐길 수 있습니다.'
    },
    colorone: {
      title: '컬러원',
      icon: 'fa-solid fa-swatchbook',
      tag: '2~6인 • 108장 카드 배틀',
      tagClass: 'tag-multi',
      desc: '같은 색 또는 같은 숫자·기호 카드를 내며 손패를 가장 먼저 비우는 2~6인 실시간 카드 배틀입니다. 스킵·리버스·+2·와일드(+4 블러핑 챌린지)와 마지막 한 장 "원!" 외치기·잡기까지 정통 108장 룰을 지원합니다.'
    },
    onechess: {
      title: '원 체스',
      icon: 'fa-solid fa-chess-queen',
      tag: '2인 전용 • 카드 변형 체스',
      tagClass: 'tag-2p',
      desc: '매 턴 공개되는 우노 카드(1~5 연속 이동, 스킵, 백↔흑 리버스, +2/+4 폰 부활, 와일드 퀸 행마)로 싸우는 변형 체스입니다. 체크 없이 상대 킹을 직접 포획하면 즉시 승리합니다.'
    }
  };

  let activeSidebarTooltip = null;

  function _initSidebarGameTooltips() {
    document.querySelectorAll('.sidebar-game-item').forEach(item => {
      item.addEventListener('click', (e) => {
        e.stopPropagation();
        const gameKey = item.dataset.game;
        if (!gameKey) return;

        // active 클래스 갱신
        document.querySelectorAll('.sidebar-game-item').forEach(i => i.classList.remove('active'));
        item.classList.add('active');

        // 말풍선 팝업 생성
        if (activeSidebarTooltip) {
          activeSidebarTooltip.remove();
          activeSidebarTooltip = null;
        }

        const data = GAME_TOOLTIP_DATA[gameKey];
        if (!data) return;

        const rect = item.getBoundingClientRect();
        const tooltip = document.createElement('div');
        tooltip.className = 'sidebar-game-bubble';
        tooltip.innerHTML = `
          <button type="button" class="sgb-close" title="닫기"><i class="fa-solid fa-xmark"></i></button>
          <div class="sgb-header">
            <div class="sgb-icon"><i class="${data.icon}"></i></div>
            <div class="sgb-meta">
              <strong class="sgb-title">${_escapeHtml(data.title)}</strong>
              <span class="sg-tag ${data.tagClass}">${_escapeHtml(data.tag)}</span>
            </div>
          </div>
          <p class="sgb-desc">${_escapeHtml(data.desc)}</p>
        `;

        document.body.appendChild(tooltip);
        activeSidebarTooltip = tooltip;

        // 위치 계산
        const isMobile = window.innerWidth <= 1024;
        if (isMobile) {
          tooltip.style.left = '50%';
          tooltip.style.top = Math.max(20, rect.top - 10) + 'px';
          tooltip.style.transform = 'translateX(-50%)';
        } else {
          tooltip.style.left = (rect.right + 14) + 'px';
          tooltip.style.top = Math.max(16, rect.top - 10) + 'px';
        }

        tooltip.querySelector('.sgb-close').addEventListener('click', (ev) => {
          ev.stopPropagation();
          tooltip.remove();
          activeSidebarTooltip = null;
        });
      });
    });

    document.addEventListener('click', (e) => {
      if (activeSidebarTooltip && !activeSidebarTooltip.contains(e.target) && !e.target.closest('.sidebar-game-item')) {
        activeSidebarTooltip.remove();
        activeSidebarTooltip = null;
      }
    });
  }

  /* =====================================================================
     프로필 이모지 감정표현 (내 화면 렌더링 + P2P 동기화)
     ===================================================================== */

  // 1. 이모지 버튼 클릭 이벤트 (위임 방식)
// 이모지 버튼 클릭 이벤트 (대기실 + 인게임 통합 감지)
  document.addEventListener('click', (e) => {
    
    // 🚨 원인: 기존에는 e.target.closest('.room-emoji-panel .btn-emoji') 였음
    // 🌟 픽스: 대기실과 인게임 패널 모두 감지하도록 쉼표(,)로 두 클래스를 모두 넣어줍니다.
    const btn = e.target.closest('.room-emoji-panel .btn-emoji, .game-emoji-panel .btn-emoji');
    
    if (!btn) return;

    const img = btn.querySelector('img');
    if (!img) return;

    const myId = String(P2P.getMyId() || (isDevMode ? 'dev-player' : '') || 'local-player');
    const emojiSrc = img.getAttribute('src') || img.src || '';
    const emojiKey = btn.dataset.emoji || '';

    // 내 화면에 띄우기 + 약한 감정 효과음 재생
    if (typeof _showProfileEmoji === 'function') {
      _showProfileEmoji(myId, emojiSrc, emojiKey);
    }

    // 다른 사람들에게 전송
    if (!isDevMode) {
      try {
        P2P.send({
          type: 'profile_emoji',
          senderId: myId,
          emojiSrc: emojiSrc,
          emojiKey: emojiKey
        });
      } catch (_) {}
    }
  });

  function _resolveEmojiSoundKey(emojiKey, emojiSrc) {
    const raw = String(emojiKey || '') + ' ' + String(emojiSrc || '');
    if (raw.includes('😂') || raw.includes('1f602')) return 'laugh';
    if (raw.includes('😡') || raw.includes('1f621')) return 'angry';
    if (raw.includes('😮') || raw.includes('1f62e')) return 'surprise';
    if (raw.includes('🎉') || raw.includes('1f389')) return 'celebrate';
    return '';
  }

// 1. 프로필 이모지 실행 및 상태 관리 함수
  function _showProfileEmoji(playerId, emojiSrc, emojiKey) {
    const safeEmojiSrc = _sanitizeEmojiSrc(emojiSrc);
    if (!playerId || !safeEmojiSrc) return;

    if (localStorage.getItem('arcade_show_emojis') !== 'false' && typeof Sound !== 'undefined' && typeof Sound.playEmoji === 'function') {
      const sfxKey = _resolveEmojiSoundKey(emojiKey, safeEmojiSrc);
      if (sfxKey) Sound.playEmoji(sfxKey);
    }

    // 기존 타이머가 존재하면 취소
    if (activeProfileEmojis[playerId]) {
      clearTimeout(activeProfileEmojis[playerId].timeoutId);
    }

    // 1.8초 동안 상태 유지 후 자동 삭제
    const timeoutId = setTimeout(() => {
      delete activeProfileEmojis[playerId];
      _removeProfileEmojiDOM(playerId);
    }, 1800);

    activeProfileEmojis[playerId] = { emojiSrc: safeEmojiSrc, timeoutId };

    // DOM에 이모지 출력
    _renderProfileEmojiDOM(playerId, safeEmojiSrc);
  }

  function _findPlayerElementsById(playerId) {
    const pid = String(playerId || '');
    if (!pid) return [];
    return Array.from(document.querySelectorAll('[data-player-id], [data-id]')).filter(el =>
      el.getAttribute('data-player-id') === pid || el.getAttribute('data-id') === pid
    );
  }

  // 2. DOM 요소에 실제 이모지 버블 생성하는 보조 함수
  function _renderProfileEmojiDOM(playerId, emojiSrc) {
    if (localStorage.getItem('arcade_show_emojis') === 'false') return;
    const safeEmojiSrc = _sanitizeEmojiSrc(emojiSrc);
    if (!safeEmojiSrc) return;
    const targets = _findPlayerElementsById(playerId);

    targets.forEach(playerEl => {
      const mountEl = playerEl.querySelector('.player-avatar-wrap') ||
                      playerEl.querySelector('.gsp-avatar') ||
                      playerEl.querySelector('.player-avatar') ||
                      playerEl;

      if (!mountEl) return;

      const oldBubble = playerEl.querySelector('.profile-emoji-bubble');
      if (oldBubble) oldBubble.remove();

      const bubble = document.createElement('div');
      bubble.className = 'profile-emoji-bubble';
      const img = document.createElement('img');
      img.src = safeEmojiSrc;
      img.alt = 'emoji';
      bubble.appendChild(img);

      mountEl.appendChild(bubble);
    });
  }

  // 3. 이모지 버블 제거 보조 함수
  function _removeProfileEmojiDOM(playerId) {
    const targets = _findPlayerElementsById(playerId);
    targets.forEach(playerEl => {
      const bubble = playerEl.querySelector('.profile-emoji-bubble');
      if (bubble) bubble.remove();
    });
  }
  /* ── 🖱️ PC 인게임 화면 잘림 시 마우스 상하 드래그 스크롤 지원 ── */
  function _initInGameDragScroll() {
    const gameScreen = $('screen-game');
    if (!gameScreen) return;

    let isDown = false;
    let startY = 0;
    let startScrollTop = 0;

    gameScreen.addEventListener('mousedown', (e) => {
      if (gameScreen.scrollHeight <= gameScreen.clientHeight + 4) return;
      if (e.target.closest('button, input, textarea, a, canvas, #ak-canvas, .alkkagi-wrap, .janggi-card, .janggi-wrap, .janggi-piece, .yut-board-node, .yut-board-piece, .yut-waiting-token, .yut-power-btn, .yut-mat-arena, .chess-piece, .chess-square, .oc-card-stage, .board-cell, .apple-box, .q-cell, .q-wall-slot, .palette-color, .btn-manage-trigger, .sidebar-game-bubble')) {
        return;
      }

      isDown = true;
      startY = e.pageY;
      startScrollTop = gameScreen.scrollTop;
    });

    window.addEventListener('mousemove', (e) => {
      if (!isDown) return;
      const deltaY = e.pageY - startY;
      gameScreen.scrollTop = startScrollTop - deltaY;
    });

    window.addEventListener('mouseup', () => {
      isDown = false;
    });
  }

  /* =====================================================================
     9. 앱 시작 시 초기화
     ===================================================================== */
  // 🌐 URL 초대 링크(?room=CODE)는 _replaceHistory()가 query를 지우기 전에 먼저 확보
  let _initialInviteRoomCode = '';
  try {
    const _initUrlParams = new URLSearchParams(window.location.search || '');
    const _rawRoomParam = _initUrlParams.get('room');
    const _cleanedParam = (_rawRoomParam || '').replace(/\s+/g, '').trim();
    if (/^\d{4}$/.test(_cleanedParam)) {
      _initialInviteRoomCode = _cleanedParam;
    }
  } catch (err) {
    console.warn('[AutoJoin] 초기 URL 파라미터 파싱 오류:', err);
  }

  _initTheme();
  showScreen('home');
  _updateHomeUserBar();
  _applyCosmeticsToAllUI();
  _initCreateRoomOptions();
  _initGameExtraSettings();
  _initFirebaseLobby();
  _initSidebarGameTooltips();
  _initInGameDragScroll();
  _initSupabaseAuthUI();
  _initStatsUI();
  _initOnlineUsersPresence();
  _initLobbyChat();
  _initFriendsSystem();
  // 초기 첫 화면 렌더링을 방해하지 않도록 게임 전용 CSS를 유휴 시점에 미리 로드
  if (typeof window.requestIdleCallback === 'function') {
    window.requestIdleCallback(() => { _ensureGamesCss(); }, { timeout: 1500 });
  } else {
    setTimeout(() => { _ensureGamesCss(); }, 300);
  }
  console.log('[App] P2P 아케이드 플랫폼 시작 완료 (PC 인게임 드래그 스크롤 & Firebase 로비 연동 & Supabase 인증 & 전적 시스템 & 실시간 접속자 & 로비 채팅 & 친구 시스템)');



/* =====================================================================
     Virtual Routing / History popstate
     ===================================================================== */
  window.addEventListener('popstate', (e) => {
    // 1. Close modals if they are open
    if ($('profile-modal-backdrop') && !$('profile-modal-backdrop').classList.contains('hidden')) {
      _closeProfileModal(true);
      return;
    }
    if ($('game-picker-modal') && !$('game-picker-modal').classList.contains('hidden')) {
      $('game-picker-modal').classList.add('hidden');
      return;
    }
    if ($('setup-modal') && !$('setup-modal').classList.contains('hidden')) {
      $('setup-modal').classList.add('hidden');
      return;
    }
    if ($('overlay-mobile-code-join') && !$('overlay-mobile-code-join').classList.contains('hidden')) {
      _closeMobileCodeJoinModal();
      return;
    }
    if ($('modal-friends') && !$('modal-friends').classList.contains('hidden')) {
      $('modal-friends').classList.add('hidden');
      return;
    }
    if ($('stats-modal') && !$('stats-modal').classList.contains('hidden')) {
      $('stats-modal').classList.add('hidden');
      return;
    }
    if ($('auth-modal') && !$('auth-modal').classList.contains('hidden')) {
      $('auth-modal').classList.add('hidden');
      return;
    }
    if ($('overlay-settings') && !$('overlay-settings').classList.contains('hidden')) {
      $('overlay-settings').classList.add('hidden');
      return;
    }
    if ($('overlay-room-password') && !$('overlay-room-password').classList.contains('hidden')) {
      $('overlay-room-password').classList.add('hidden');
      return;
    }
    if ($('lobby-chat-card') && $('lobby-chat-card').classList.contains('mobile-open')) {
      $('lobby-chat-card').classList.remove('mobile-open');
      if ($('lobby-mobile-chat-backdrop')) $('lobby-mobile-chat-backdrop').classList.add('hidden');
      return;
    }
    if ($('room-chat-panel') && $('room-chat-panel').classList.contains('mobile-open')) {
      $('room-chat-panel').classList.remove('mobile-open');
      if ($('room-mobile-chat-backdrop')) $('room-mobile-chat-backdrop').classList.add('hidden');
      return;
    }
    if ($('game-chat-panel') && $('game-chat-panel').classList.contains('mobile-open')) {
      $('game-chat-panel').classList.remove('mobile-open');
      if ($('mobile-chat-backdrop')) $('mobile-chat-backdrop').classList.add('hidden');
      return;
    }
    if ($('overlay-result') && !$('overlay-result').classList.contains('hidden')) {
      $('overlay-result').classList.add('hidden');
      return;
    }

    const state = e.state;
    const targetScreen = state && state.screen ? state.screen : 'home';

    // Prevent going Forward into room/game without a session
    if ((targetScreen === 'room' || targetScreen === 'game') && !currentRoomCode) {
      _replaceHistory({ screen: 'home' });
      showScreen('home', false);
      return;
    }

    // 2. Handle leaving game (Currently in 'game' screen -> 확인창 후 퇴장, 취소 시 게임 유지)
    if (screens['game'] && screens['game'].classList.contains('active')) {
      if (targetScreen === 'room' || targetScreen === 'home') {
        if (isDevMode) {
          _hideResultOverlay();
          if (targetScreen === 'home') _leaveRoom(false);
          else _exitGameToRoom(false);
          return;
        }
        _pushHistory({ screen: 'game' }, '#game');
        if (_isBackConfirmOpen) return;
        _isBackConfirmOpen = true;
        const amIHostBack = P2P.isHost() || isHostPlayer;
        showConfirmDialog({
          title: '게임 나가기',
          message: amIHostBack
            ? '게임을 종료하고 대기실로 돌아갈까요? 모든 참가자의 게임이 끝나요.'
            : '게임에서 나가고 대기실로 돌아갈까요?',
          confirmText: '나가기',
          cancelText: '계속하기',
          icon: 'fa-solid fa-right-from-bracket',
          isDanger: true
        }).then((ok) => {
          _isBackConfirmOpen = false;
          if (!ok) return;
          if (!screens['game'] || !screens['game'].classList.contains('active')) return;
          _hideResultOverlay();
          if (targetScreen === 'home') {
            if (!amIHostBack) {
              try { P2P.send({ type: 'guest_leave_room', name: myNickname }); } catch (e) { console.warn('[App] back leave_room warn:', e); }
            }
            _leaveRoom(false);
          } else {
            _handleBackToRoomClick();
          }
        });
        return;
      }
    }

    // 3. Handle leaving room to home (Currently in 'room' screen)
    if (screens['room'] && screens['room'].classList.contains('active')) {
      if (targetScreen === 'home') {
        if (!isDevMode && !P2P.isHost()) {
          try { P2P.send({ type: 'guest_leave_room', name: myNickname }); } catch (_) {}
        }
        _leaveRoom(false);
        return;
      }
      if (targetScreen === 'game') {
        showScreen('game', false);
        return;
      }
    }

    showScreen(targetScreen, false);
  });

  if ($('btn-dev-add-bot')) $('btn-dev-add-bot').addEventListener('click', () => _addDevBotPlayer());
  if ($('btn-dev-fill-bots')) $('btn-dev-fill-bots').addEventListener('click', () => _fillDevBotsToGameMax());
  if ($('btn-dev-clear-bots')) $('btn-dev-clear-bots').addEventListener('click', () => _clearAllDevBots());
  if ($('btn-dev-restart-game')) {
    $('btn-dev-restart-game').addEventListener('click', () => {
      if (!isDevMode) return;
      _hideResultOverlay();
      if ($('btn-start-game')) $('btn-start-game').click();
    });
  }

  // Push initial state (주소창의 ?room=CODE 등 query를 정리하되, 위에서 확보한 초대 코드는 보존)
  _replaceHistory({ screen: 'home' });

  // 🌐 URL 초대 링크(?room=CODE) 자동 입장 처리 (처음 온 사람은 닉네임부터 입력)
  function _promptInviteNicknameAndJoin(inviteRoomCode) {
    const modal = $('overlay-invite-nickname');
    const form = $('form-invite-nickname');
    const input = $('input-invite-nickname');
    const infoEl = $('invite-nick-room-info');
    const btnCancel = $('btn-cancel-invite-nick');
    if (!modal || !form || !input) {
      showToast(`초대받은 방(${inviteRoomCode})으로 입장을 시도합니다...`, 'info');
      _startJoinRoom(inviteRoomCode);
      return;
    }
    if (infoEl) infoEl.textContent = `방 코드 ${inviteRoomCode}에 들어가기 전에 사용할 닉네임을 입력해 주세요.`;
    input.value = '';
    modal.classList.remove('hidden');
    setTimeout(() => input.focus(), 60);

    const cleanup = () => {
      modal.classList.add('hidden');
      form.removeEventListener('submit', onSubmit);
      if (btnCancel) btnCancel.removeEventListener('click', onCancel);
    };
    const onCancel = () => {
      cleanup();
    };
    const onSubmit = (e) => {
      e.preventDefault();
      const chosen = _sanitizeNickname(input.value, '').trim();
      if (!chosen) {
        showToast('닉네임을 입력해 주세요.', 'warn');
        input.focus();
        return;
      }
      myNickname = chosen;
      localStorage.setItem('arcade_nick', myNickname);
      localStorage.setItem('arcade_nick_customized', '1');
      _updateHomeUserBar();
      if (typeof _syncOnlinePresence === 'function') _syncOnlinePresence();
      cleanup();
      showToast(`초대받은 방(${inviteRoomCode})으로 입장을 시도합니다...`, 'info');
      _startJoinRoom(inviteRoomCode);
    };
    form.addEventListener('submit', onSubmit);
    if (btnCancel) btnCancel.addEventListener('click', onCancel);
  }

  if (_initialInviteRoomCode) {
    const inviteRoomCode = _initialInviteRoomCode;
    _initialInviteRoomCode = '';
    setTimeout(() => {
      const hasAccount = typeof AppSupabase !== 'undefined' && AppSupabase.getCurrentUser();
      const nickCustomized = localStorage.getItem('arcade_nick_customized') === '1';
      if (!hasAccount && !nickCustomized) {
        _promptInviteNicknameAndJoin(inviteRoomCode);
      } else {
        showToast(`초대받은 방(${inviteRoomCode})으로 입장을 시도합니다...`, 'info');
        _startJoinRoom(inviteRoomCode);
      }
    }, 150);
  }


  if (_bridge && typeof _bridge.registerActions === 'function') {
    _bridge.registerActions({
      navigate: (page) => {
        if (window.AppRouter && typeof window.AppRouter.navigate === 'function') window.AppRouter.navigate(page);
      },
      openSetup: (opts) => {
        if (window.AppRouter && typeof window.AppRouter.openSetupModal === 'function') {
          window.AppRouter.openSetupModal((opts && opts.mode) || 'create', (opts && opts.gameKey) || null);
        }
      },
      joinRoom: (code) => {
        const clean = String(code || '').replace(/\D/g, '').slice(0, 4);
        if (clean.length === 4) _startJoinRoom(clean);
      },
      selectRoomGame: (gKey) => {
        if (!gKey || !Object.prototype.hasOwnProperty.call(GAMES, gKey)) return;
        const btn = document.querySelector(`.room-game-btn[data-game="${gKey}"]`);
        if (btn) btn.click();
      },
      toggleReady: () => { if ($('btn-ready')) $('btn-ready').click(); },
      startGame: () => { if ($('btn-start-game')) $('btn-start-game').click(); },
      toggleSpectate: () => { if ($('btn-spectate')) $('btn-spectate').click(); },
      leaveRoom: () => { if ($('btn-leave-room')) $('btn-leave-room').click(); },
      sendChat: (payload) => {
        const scope = payload && payload.scope;
        const text = payload && payload.text;
        if (!text) return false;
        if (scope === 'lobby') {
          const inp = $('lobby-chat-input');
          const form = $('lobby-chat-form');
          if (inp && form) { inp.value = text; form.requestSubmit ? form.requestSubmit() : form.dispatchEvent(new Event('submit', { cancelable: true })); return true; }
          return false;
        }
        return _sendChatText(text);
      },
      sendEmoji: (payload) => {
        const emoji = payload && payload.emoji;
        if (!emoji) return;
        const btn = Array.from(document.querySelectorAll('.btn-emoji')).find((el) => el.getAttribute('data-emoji') === emoji);
        if (btn) btn.click();
      },
      openModal: (payload) => {
        const name = payload && payload.name;
        if (name === 'profile') _openProfileModal();
        else if (name === 'settings') _openSettingsModal();
        else if (name === 'friends') _openFriendsModal((payload.payload && payload.payload.tab) || 'list');
        else if (name === 'stats') _openPlayerStatsModal(payload.payload || null);
        else if (name === 'picker' && $('btn-open-game-picker')) $('btn-open-game-picker').click();
      },
      closeModal: (payload) => {
        const name = payload && payload.name;
        if (name === 'profile') _closeProfileModal();
        else if (name === 'settings') _closeSettingsModal();
        else if (name === 'friends') _closeFriendsModal();
      },
      addDevBot: () => { if (typeof _addDevBotPlayer === 'function') _addDevBotPlayer(); },
      kickDevBot: (botId) => { if (typeof _removeDevBotPlayer === 'function') _removeDevBotPlayer(botId); },
      syncShopTab: (active) => { if (typeof _toggleLobbyShop === 'function') _toggleLobbyShop(Boolean(active)); }
    });
  }

  window.App = {
    updateInGameTurn,
    openPlayerStatsModal: _openPlayerStatsModal,
    sendGameChatText: _sendChatText,
    getLastGameChat: () => _lastGameChatEntry,
    openGachiChat: () => {
      const chatPanel = $('game-chat-panel');
      const backdrop = $('mobile-chat-backdrop');
      const isMobile = window.innerWidth <= 760;
      if (isMobile) {
        if (chatPanel) chatPanel.classList.add('mobile-open', 'is-gachi-chat-open');
        if (backdrop) backdrop.classList.remove('hidden');
      }
      const el = $('game-chat-messages');
      if (el) el.scrollTop = el.scrollHeight;
      const input = $('game-chat-input');
      if (input && !isMobile) setTimeout(() => input.focus(), 40);
    },
    requestExitGame: () => {
      const backBtn = $('btn-back-to-room');
      if (backBtn) backBtn.click();
    }
  };
})();