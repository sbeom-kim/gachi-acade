/**
 * game-catalog.js — GachiArcade v5.0 Single Source of Truth for all 20 Games
 * - Consolidates metadata previously split across app.js, game-covers.js, and ui-router.js.
 * - Exposes window.GameCatalog AND keeps window.GameCovers alias for v4.x compatibility
 *   until Phase 3 removes ui-router.js.
 * - Node/CommonJS export supported for automated consistency tests.
 */
(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    const api = factory();
    root.GameCatalog = api;
    root.GameCovers = api; // Backwards-compatible alias until Phase 3 cleanup
  }
})(typeof globalThis !== 'undefined' ? globalThis : window, function () {
  'use strict';

  const ASSET_VERSION = '6.7.0'; // Unified 20-cover SVG version (close-cropped GachiStage covers)

  const FEATURED_KEYS = Object.freeze([
    'gomoku', 'yutnori', 'catchmind', 'chess',
    'yacht', 'alkkagi', 'janggi', 'quoridor'
  ]);
  const FEATURED_SET = new Set(FEATURED_KEYS);

  const GAMES_META = Object.freeze([
    { key: 'gomoku',      title: '오목',            desc: '먼저 5줄을 이으면 이겨요.',              players: '2인',   min: 2, max: 2, isTurnBased: true,  cats: ['2p', 'card'],    bg: '#d9a951', accent: '#7c5326', cover: `assets/covers/gomoku.svg?v=${ASSET_VERSION}` },
    { key: 'chess',       title: '체스',            desc: '상대 킹을 체크메이트하면 이겨요.',        players: '2인',   min: 2, max: 2, isTurnBased: true,  cats: ['2p', 'card'],    bg: '#eceae2', accent: '#4f6d3a', cover: `assets/covers/chess.svg?v=${ASSET_VERSION}` },
    { key: 'onechess',    title: '원 체스',         desc: '카드로 상대 킹을 잡으면 이겨요.',        players: '2인',   min: 2, max: 2, isTurnBased: true,  cats: ['2p', 'card'],    bg: '#d9d5de', accent: '#1b64da', cover: `assets/covers/onechess.svg?v=${ASSET_VERSION}` },
    { key: 'janggi',      title: '장기',            desc: '상대 궁을 먼저 잡으면 이겨요.',          players: '2인',   min: 2, max: 2, isTurnBased: true,  cats: ['2p', 'card'],    bg: '#dcb065', accent: '#0b388f', cover: `assets/covers/janggi.svg?v=${ASSET_VERSION}` },
    { key: 'alkkagi',     title: '알까기',          desc: '상대 알을 모두 밀어내면 이겨요.',        players: '2인',   min: 2, max: 2, isTurnBased: true,  cats: ['2p'],            bg: '#d9a951', accent: '#1b64da', cover: `assets/covers/alkkagi.svg?v=${ASSET_VERSION}` },
    { key: 'quoridor',    title: '쿼리도',          desc: '벽을 세우며 먼저 건너편에 닿으세요.',    players: '2인',   min: 2, max: 2, isTurnBased: true,  cats: ['2p', 'card'],    bg: '#dcd7cd', accent: '#8c5338', cover: `assets/covers/quoridor.svg?v=${ASSET_VERSION}` },

    { key: 'yutnori',     title: '윷놀이',          desc: '말 4개를 먼저 완주시키세요.',            players: '2~4인', min: 2, max: 4, isTurnBased: true,  cats: ['card', 'party'], bg: '#1f3350', accent: '#a67c46', cover: `assets/covers/yutnori.svg?v=${ASSET_VERSION}` },
    { key: 'yacht',       title: '요트 다이스',     desc: '주사위로 12칸 최고점을 얻으세요.',      players: '2~4인', min: 2, max: 4, isTurnBased: true,  cats: ['card', 'party'], bg: '#1f4a5b', accent: '#1b64da', cover: `assets/covers/yacht.svg?v=${ASSET_VERSION}` },
    { key: 'seotda',      title: '섯다',            desc: '패 두 장의 족보로 겨뤄요.',              players: '2~5인', min: 2, max: 5, isTurnBased: true,  cats: ['card', 'party'], bg: '#6a674a', accent: '#cc2929', cover: `assets/covers/seotda.svg?v=${ASSET_VERSION}` },
    { key: 'blackjack',   title: '블랙잭',          desc: '21에 가장 가깝게 패를 맞추세요.',        players: '2~5인', min: 2, max: 5, isTurnBased: true,  cats: ['card', 'party'], bg: '#2a3547', accent: '#1f7a53', cover: `assets/covers/blackjack.svg?v=${ASSET_VERSION}` },
    { key: 'colorone',    title: '컬러원',          desc: '같은 색·숫자로 패를 먼저 비우세요.',     players: '2~6인', min: 2, max: 6, isTurnBased: true,  cats: ['card', 'party'], bg: '#202226', accent: '#d9383c', cover: `assets/covers/colorone.svg?v=${ASSET_VERSION}` },
    { key: 'tilerummy',   title: '타일 러미',       desc: '숫자 묶음으로 패를 먼저 비우세요.',      players: '2~4인', min: 2, max: 4, isTurnBased: true,  cats: ['card', 'party'], bg: '#b4c0c6', accent: '#1b64da', cover: `assets/covers/tilerummy.svg?v=${ASSET_VERSION}` },
    { key: 'codebreaker', title: '코드 브레이커',   desc: '상대 숫자 타일을 모두 맞히세요.',        players: '2~4인', min: 2, max: 4, isTurnBased: true,  cats: ['card', 'speed'], bg: '#979ea3', accent: '#3b82f6', cover: `assets/covers/codebreaker.svg?v=${ASSET_VERSION}` },

    { key: 'catchmind',   title: '캐치마인드',      desc: '그림을 보고 정답을 맞히세요.',           players: '2~8인', min: 2, max: 8, isTurnBased: true,  cats: ['party'],         bg: '#c8c5bd', accent: '#1b64da', cover: `assets/covers/catchmind.svg?v=${ASSET_VERSION}` },
    { key: 'twentyq',     title: '스무고개',        desc: 'O·X 질문으로 정답을 맞히세요.',          players: '2~8인', min: 2, max: 8, isTurnBased: true,  cats: ['party'],         bg: '#f1efe9', accent: '#4f46e5', cover: `assets/covers/twentyq.svg?v=${ASSET_VERSION}` },
    { key: 'baskin31',    title: '베스킨라빈스 31', desc: '1~3개씩 불러 31을 피하세요.',            players: '2~8인', min: 2, max: 8, isTurnBased: true,  cats: ['party'],         bg: '#df5b45', accent: '#1b64da', cover: `assets/covers/baskin31.svg?v=${ASSET_VERSION}` },

    { key: 'wordchain',   title: '끝말잇기',        desc: '끝 글자로 단어를 이어 나가세요.',        players: '2~8인', min: 2, max: 8, isTurnBased: true,  cats: ['party', 'speed'], bg: '#f0c62f', accent: '#1b64da', cover: `assets/covers/wordchain.svg?v=${ASSET_VERSION}` },
    { key: 'apple',       title: '사과게임',        desc: '합이 10인 사과를 많이 없애세요.',        players: '2~8인', min: 2, max: 8, isTurnBased: false, cats: ['speed'],          bg: '#e9e6dc', accent: '#d9383c', cover: `assets/covers/apple.svg?v=${ASSET_VERSION}` },
    { key: 'typing',      title: '타자연습 대결',   desc: '문장을 빠르고 정확하게 입력하세요.',     players: '2~8인', min: 2, max: 8, isTurnBased: false, cats: ['speed'],          bg: '#1e2227', accent: '#1b64da', cover: `assets/covers/typing.svg?v=${ASSET_VERSION}` },
    { key: 'minesweeper', title: '지뢰찾기',        desc: '지뢰를 피해 칸을 먼저 다 여세요.',       players: '2~8인', min: 2, max: 8, isTurnBased: false, cats: ['speed'],          bg: '#cdd2d6', accent: '#475569', cover: `assets/covers/minesweeper.svg?v=${ASSET_VERSION}` }
  ].map((g) => Object.freeze({ ...g, cats: Object.freeze(g.cats), featured: FEATURED_SET.has(g.key) })));

  const BY_KEY = Object.create(null);
  GAMES_META.forEach((g) => { BY_KEY[g.key] = g; });

  function get(key) {
    const k = String(key || '').trim().toLowerCase();
    return BY_KEY[k] || BY_KEY.gomoku;
  }

  function has(key) {
    const k = String(key || '').trim().toLowerCase();
    return Boolean(BY_KEY[k]);
  }

  function byTitle(title) {
    const t = String(title || '').trim();
    return GAMES_META.find((g) => g.title === t) || BY_KEY.gomoku;
  }

  function getFeatured() {
    return FEATURED_KEYS.map((k) => BY_KEY[k]).filter(Boolean);
  }

  function filter(opts) {
    const options = opts || {};
    const genre = String(options.genre || 'all').trim().toLowerCase();
    const query = String(options.query || '').trim().toLowerCase();
    const sort = String(options.sort || 'default').trim().toLowerCase();

    let result = GAMES_META.filter((g) => {
      if (genre && genre !== 'all' && !g.cats.includes(genre)) return false;
      if (query) {
        const hay = `${g.title} ${g.desc} ${g.key}`.toLowerCase();
        if (!hay.includes(query)) return false;
      }
      return true;
    });

    if (sort === 'title') {
      result = result.slice().sort((a, b) => a.title.localeCompare(b.title, 'ko'));
    } else if (sort === 'players_desc') {
      result = result.slice().sort((a, b) => b.max - a.max || a.title.localeCompare(b.title, 'ko'));
    } else if (sort === 'players_asc') {
      result = result.slice().sort((a, b) => a.max - b.max || a.title.localeCompare(b.title, 'ko'));
    }
    return result;
  }

  function escapeAttr(val) {
    return String(val || '')
      .replace(/&/g, '&amp;')
      .replace(/"/g, '&quot;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }

  function innerMarkup(g) {
    return `<img src="${escapeAttr(g.cover)}" alt="${escapeAttr(g.title)}" class="gc-img" decoding="sync" />`;
  }

  function renderCover(key, cls) {
    const g = get(key);
    const extraCls = cls ? ` ${escapeAttr(cls)}` : '';
    return `<div class="gc-art${extraCls}" style="background:${escapeAttr(g.bg)};">${innerMarkup(g)}</div>`;
  }

  function renderImg(key, cls) {
    const g = get(key);
    const extraCls = cls ? ` ${escapeAttr(cls)}` : '';
    return `<img src="${escapeAttr(g.cover)}" alt="${escapeAttr(g.title)}" class="gc-img${extraCls}" decoding="sync" />`;
  }

  return {
    ASSET_VERSION,
    FEATURED_KEYS,
    list: GAMES_META,
    get,
    has,
    byTitle,
    getFeatured,
    filter,
    renderCover,
    renderImg
  };
});
