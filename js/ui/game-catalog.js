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
    { key: 'gomoku',      title: '오목',            desc: '15×15 판에 흑과 백이 번갈아 돌을 놓아 가로·세로·대각선으로 5줄을 먼저 만들면 이겨요.',              players: '2인',   min: 2, max: 2, isTurnBased: true,  cats: ['2p', 'card'],    bg: '#d9a951', accent: '#7c5326', cover: `assets/covers/gomoku.svg?v=${ASSET_VERSION}` },
    { key: 'chess',       title: '체스',            desc: '여섯 종류의 말을 규칙에 맞게 움직여 상대 킹을 체크메이트하면 이겨요.',                               players: '2인',   min: 2, max: 2, isTurnBased: true,  cats: ['2p', 'card'],    bg: '#eceae2', accent: '#4f6d3a', cover: `assets/covers/chess.svg?v=${ASSET_VERSION}` },
    { key: 'onechess',    title: '원 체스',         desc: '매 차례 뽑는 카드 효과에 따라 말을 움직여 상대 킹을 먼저 잡으면 이겨요.',                            players: '2인',   min: 2, max: 2, isTurnBased: true,  cats: ['2p', 'card'],    bg: '#d9d5de', accent: '#1b64da', cover: `assets/covers/onechess.svg?v=${ASSET_VERSION}` },
    { key: 'janggi',      title: '장기',            desc: '9×10 장기판에서 초와 한이 기물을 움직여 상대 궁을 먼저 잡으면 이겨요.',                              players: '2인',   min: 2, max: 2, isTurnBased: true,  cats: ['2p', 'card'],    bg: '#dcb065', accent: '#0b388f', cover: `assets/covers/janggi.svg?v=${ASSET_VERSION}` },
    { key: 'alkkagi',     title: '알까기',          desc: '내 알을 당겨 튕겨 상대 알을 모두 판 밖으로 밀어내면 이겨요.',                                       players: '2인',   min: 2, max: 2, isTurnBased: true,  cats: ['2p'],            bg: '#d9a951', accent: '#1b64da', cover: `assets/covers/alkkagi.svg?v=${ASSET_VERSION}` },
    { key: 'quoridor',    title: '쿼리도',          desc: '말을 한 칸 옮기거나 벽을 세워 길을 막으면서 반대쪽 끝에 먼저 닿으면 이겨요.',                        players: '2인',   min: 2, max: 2, isTurnBased: true,  cats: ['2p', 'card'],    bg: '#dcd7cd', accent: '#8c5338', cover: `assets/covers/quoridor.svg?v=${ASSET_VERSION}` },

    { key: 'yutnori',     title: '윷놀이',          desc: '윷을 던져 나온 칸수만큼 말 4개를 옮기고 상대 말을 잡으며 모두 먼저 나면 이겨요.',                     players: '2~4인', min: 2, max: 4, isTurnBased: true,  cats: ['card', 'party'], bg: '#1f3350', accent: '#a67c46', cover: `assets/covers/yutnori.svg?v=${ASSET_VERSION}` },
    { key: 'yacht',       title: '요트 다이스',     desc: '주사위 5개를 최대 3번 굴려 12칸 점수표를 채우고 총점이 가장 높으면 이겨요.',                         players: '2~4인', min: 2, max: 4, isTurnBased: true,  cats: ['card', 'party'], bg: '#1f4a5b', accent: '#1b64da', cover: `assets/covers/yacht.svg?v=${ASSET_VERSION}` },
    { key: 'seotda',      title: '섯다',            desc: '화투패 2장의 족보를 겨뤄 베팅으로 판돈을 가장 많이 모으면 이겨요.',                                  players: '2~5인', min: 2, max: 5, isTurnBased: true,  cats: ['card', 'party'], bg: '#6a674a', accent: '#cc2929', cover: `assets/covers/seotda.svg?v=${ASSET_VERSION}` },
    { key: 'blackjack',   title: '블랙잭',          desc: '카드 합이 21을 넘지 않게 더 받거나 멈춰 딜러보다 21에 가까우면 이겨요.',                             players: '2~5인', min: 2, max: 5, isTurnBased: true,  cats: ['card', 'party'], bg: '#2a3547', accent: '#1f7a53', cover: `assets/covers/blackjack.svg?v=${ASSET_VERSION}` },
    { key: 'colorone',    title: '컬러원',          desc: '같은 색이나 같은 숫자·기호 카드를 차례로 내어 손패를 가장 먼저 비우면 이겨요.',                      players: '2~6인', min: 2, max: 6, isTurnBased: true,  cats: ['card', 'party'], bg: '#202226', accent: '#d9383c', cover: `assets/covers/colorone.svg?v=${ASSET_VERSION}` },
    { key: 'tilerummy',   title: '타일 러미',       desc: '같은 숫자나 연속 숫자 묶음으로 타일을 내려놓아 손패를 가장 먼저 비우면 이겨요.',                     players: '2~4인', min: 2, max: 4, isTurnBased: true,  cats: ['card', 'party'], bg: '#b4c0c6', accent: '#1b64da', cover: `assets/covers/tilerummy.svg?v=${ASSET_VERSION}` },
    { key: 'codebreaker', title: '코드 브레이커',   desc: '오름차순으로 놓인 상대의 흑·백 숫자 타일을 추리해 모두 먼저 공개하면 이겨요.',                       players: '2~4인', min: 2, max: 4, isTurnBased: true,  cats: ['card', 'speed'], bg: '#979ea3', accent: '#3b82f6', cover: `assets/covers/codebreaker.svg?v=${ASSET_VERSION}` },

    { key: 'catchmind',   title: '캐치마인드',      desc: '출제자가 그리는 그림을 보고 채팅으로 정답을 먼저 맞히면 점수를 얻어요.',                             players: '2~8인', min: 2, max: 8, isTurnBased: true,  cats: ['party'],         bg: '#c8c5bd', accent: '#1b64da', cover: `assets/covers/catchmind.svg?v=${ASSET_VERSION}` },
    { key: 'twentyq',     title: '스무고개',        desc: '출제자의 O·X 답변을 단서로 20번의 질문 안에 비밀 정답을 맞히면 점수를 얻어요.',                      players: '2~8인', min: 2, max: 8, isTurnBased: true,  cats: ['party'],         bg: '#f1efe9', accent: '#4f46e5', cover: `assets/covers/twentyq.svg?v=${ASSET_VERSION}` },
    { key: 'baskin31',    title: '베스킨라빈스 31', desc: '차례마다 숫자를 1~3개씩 이어 불러 마지막 31을 부르는 사람이 져요.',                                  players: '2~8인', min: 2, max: 8, isTurnBased: true,  cats: ['party'],         bg: '#df5b45', accent: '#1b64da', cover: `assets/covers/baskin31.svg?v=${ASSET_VERSION}` },

    { key: 'wordchain',   title: '끝말잇기',        desc: '앞 단어의 마지막 글자로 시작하는 국어사전 단어를 제한 시간 안에 이어 나가요.',                       players: '2~8인', min: 2, max: 8, isTurnBased: true,  cats: ['party', 'speed'], bg: '#f0c62f', accent: '#1b64da', cover: `assets/covers/wordchain.svg?v=${ASSET_VERSION}` },
    { key: 'apple',       title: '사과게임',        desc: '드래그해 묶은 사과의 숫자 합이 10이 되게 만들어 제한 시간 안에 가장 많이 없애면 이겨요.',             players: '2~8인', min: 2, max: 8, isTurnBased: false, cats: ['speed'],          bg: '#e9e6dc', accent: '#d9383c', cover: `assets/covers/apple.svg?v=${ASSET_VERSION}` },
    { key: 'typing',      title: '타자연습 대결',   desc: '화면에 나오는 문장을 오타 없이 가장 빠르고 정확하게 입력하면 이겨요.',                               players: '2~8인', min: 2, max: 8, isTurnBased: false, cats: ['speed'],          bg: '#1e2227', accent: '#1b64da', cover: `assets/covers/typing.svg?v=${ASSET_VERSION}` },
    { key: 'minesweeper', title: '지뢰찾기',        desc: '같은 지뢰판에서 지뢰를 피해 안전한 칸을 먼저 모두 열면 이겨요.',                                     players: '2~8인', min: 2, max: 8, isTurnBased: false, cats: ['speed'],          bg: '#cdd2d6', accent: '#475569', cover: `assets/covers/minesweeper.svg?v=${ASSET_VERSION}` }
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
