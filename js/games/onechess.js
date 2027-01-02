/**
 * onechess.js — 원 체스 (배치 B: 좌측 참가자·카드/남은 횟수 레일 + 정중앙 체스판 + 우측 무경계 채팅)
 * - 판을 밀어내는 상단 카드 상자 제거 → .lg 레일에 컬러원 도형 카드와 큰 남은 횟수 배치
 * - P2P: onechess_request_sync | onechess_action | onechess_sync
 */
const OneChessGame = (() => {
  'use strict';

  const VIEW_SIZE = 740;
  const SQ = VIEW_SIZE / 8; // 92.5
  const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
  const RANKS = ['1', '2', '3', '4', '5', '6', '7', '8'];
  const TOTAL_PLAYER_TIME = 480;
  const AUTO_RESOLVE_MS = 1350;

  const COLORS = ['red', 'yellow', 'green', 'blue'];
  const COLOR_NAMES = {
    red: '빨강',
    yellow: '노랑',
    green: '초록',
    blue: '파랑',
    wild: '와일드'
  };
  const COLOR_CLS = {
    red: 'co-r',
    blue: 'co-b',
    yellow: 'co-y',
    green: 'co-g',
    wild: 'co-w'
  };
  const COLOR_SHAPES = {
    red: '<svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M8 2l6.5 12h-13z"/></svg>',
    blue: '<svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><rect x="2.5" y="2.5" width="11" height="11"/></svg>',
    yellow: '<svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M8 1.5l6.5 6.5L8 14.5 1.5 8z"/></svg>',
    green: '<svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><circle cx="8" cy="8" r="6"/></svg>'
  };

  const PIECE_NAMES = {
    k: '킹',
    q: '퀸',
    r: '룩',
    b: '비숍',
    n: '나이트',
    p: '폰'
  };
  const COUNT_WORDS = ['', '한', '두', '세', '네', '다섯'];

  const PIECE_SYMBOLS_DEFS = `
    <defs>
      <symbol id="po-bb" viewBox="0 0 45 45"><g fill="none" fill-rule="evenodd" stroke="#16181b" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><g fill="#16181b" stroke-linecap="butt"><path d="M9 36c3.39-.97 10.11.43 13.5-2 3.39 2.43 10.11 1.03 13.5 2 0 0 1.65.54 3 2-.68.97-1.65.99-3 .5-3.39-.97-10.11.46-13.5-1-3.39 1.46-10.11.03-13.5 1-1.354.49-2.323.47-3-.5 1.354-1.94 3-2 3-2zM15 32c2.5 2.5 12.5 2.5 15 0 .5-1.5 0-2 0-2 0-2.5-2.5-4-2.5-4 5.5-1.5 6-11.5-5-15.5-11 4-10.5 14-5 15.5 0 0-2.5 1.5-2.5 4 0 0-.5.5 0 2z"/><path d="M25 8a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0z"/></g><path d="M17.5 26h10M15 30h15m-7.5-14.5v5M20 18h5" stroke="#fff" stroke-linejoin="miter"/></g></symbol>
      <symbol id="po-bk" viewBox="0 0 45 45"><g fill="none" fill-rule="evenodd" stroke="#16181b" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M22.5 11.63V6M20 8h5" stroke-linejoin="miter"/><path d="M22.5 25s4.5-7.5 3-10.5c0 0-1-2.5-3-2.5s-3 2.5-3 2.5c-1.5 3 3 10.5 3 10.5" fill="#16181b" stroke-linecap="butt"/><path d="M11.5 37c5.5 3.5 15.5 3.5 21 0v-7s9-4.5 6-10.5c-4-6.5-13.5-3.5-16 4V27v-3.5c-2.5-7.5-12-10.5-16-4-3 6 6 10.5 6 10.5v7z" fill="#16181b"/><path d="M11.5 30c5.5-3 15.5-3 21 0m-21 3.5c5.5-3 15.5-3 21 0m-21 3.5c5.5-3 15.5-3 21 0" stroke="#fff"/></g></symbol>
      <symbol id="po-bn" viewBox="0 0 45 45"><g fill="none" fill-rule="evenodd" stroke="#16181b" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M22 10c10.5 1 16.5 8 16 29H15c0-9 10-6.5 8-21" fill="#16181b"/><path d="M24 18c.38 2.91-5.55 7.37-8 9-3 2-2.82 4.34-5 4-1.042-.94 1.41-3.04 0-3-1 0 .19 1.23-1 2-1 0-4.003 1-4-4 0-2 6-12 6-12s1.89-1.9 2-3.5c-.73-.994-.5-2-.5-3 1-1 3 2.5 3 2.5h2s.78-1.992 2.5-3c1 0 1 3 1 3" fill="#16181b"/><path d="M9.5 25.5a.5.5 0 1 1-1 0 .5.5 0 1 1 1 0zm5.5-10.5a.5.5 0 1 1-1 0 .5.5 0 1 1 1 0z" fill="#fff"/></g></symbol>
      <symbol id="po-bp" viewBox="0 0 45 45"><path d="M22.5 9c-2.21 0-4 1.79-4 4 0 .89.29 1.71.78 2.38C17.33 16.5 16 18.59 16 21c0 2.03.94 3.84 2.41 5.03-3 1.06-7.41 5.55-7.41 13.47h23c0-7.92-4.41-12.41-7.41-13.47 1.47-1.19 2.41-3 2.41-5.03 0-2.41-1.33-4.5-3.28-5.62.49-.67.78-1.49.78-2.38 0-2.21-1.79-4-4-4z" fill="#16181b" stroke="#16181b" stroke-width="1.5" stroke-linecap="round"/></symbol>
      <symbol id="po-bq" viewBox="0 0 45 45"><g fill="#16181b" fill-rule="evenodd" stroke="#16181b" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M8 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0zm16.5-4.5a2 2 0 1 1-4 0 2 2 0 1 1 4 0zM41 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0zM16 8.5a2 2 0 1 1-4 0 2 2 0 1 1 4 0zm17 0a2 2 0 1 1-4 0 2 2 0 1 1 4 0z"/><path d="M9 26c8.5-1.5 21-1.5 27 0l2-12-7 11V11l-5.5 13.5-3-15-3 15-5.5-13.5V25L7 14l2 12z" stroke-linecap="butt"/><path d="M9 26c0 2 1.5 2 2.5 4 1 1.5 1 1 .5 3.5-1.5 1-1.5 2.5-1.5 2.5-1.5 1.5.5 2.5.5 2.5 6.5 1 16.5 1 23 0 0 0 2-1 .5-2.5 0 0 0-1.5-1.5-2.5-.5-2.5-.5-2 .5-3.5 1-2 2.5-2 2.5-4-8.5-1.5-18.5-1.5-27 0z"/><path d="M11 38.5a35 35 1 0 0 23 0" fill="none" stroke="#fff"/><path d="M11 29a35 35 1 0 1 23 0M12.5 31.5h20M11.5 34.5a35 35 1 0 0 22 0M10.5 37.5a35 35 1 0 0 24 0" fill="none" stroke="#fff"/></g></symbol>
      <symbol id="po-br" viewBox="0 0 45 45"><g fill="#16181b" fill-rule="evenodd" stroke="#16181b" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M9 39h27v-3H9v3zm3-3v-4.5h21V36H12zm2.5-4.5l1.5-13.5h13l1.5 13.5h-16zM11 14h23l-2-6H13l-2 6z" stroke-linecap="butt"/><path d="M12 18h21M14 29.5h17M14 14v-4m4.5 4v-4m4.5 4v-4m4.5 4v-4m4.5 4v-4" fill="none" stroke="#fff"/></g></symbol>
      <symbol id="po-wb" viewBox="0 0 45 45"><g fill="none" fill-rule="evenodd" stroke="#16181b" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><g fill="#fff" stroke-linecap="butt"><path d="M9 36c3.39-.97 10.11.43 13.5-2 3.39 2.43 10.11 1.03 13.5 2 0 0 1.65.54 3 2-.68.97-1.65.99-3 .5-3.39-.97-10.11.46-13.5-1-3.39 1.46-10.11.03-13.5 1-1.354.49-2.323.47-3-.5 1.354-1.94 3-2 3-2zM15 32c2.5 2.5 12.5 2.5 15 0 .5-1.5 0-2 0-2 0-2.5-2.5-4-2.5-4 5.5-1.5 6-11.5-5-15.5-11 4-10.5 14-5 15.5 0 0-2.5 1.5-2.5 4 0 0-.5.5 0 2z"/><path d="M25 8a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0z"/></g><path d="M17.5 26h10M15 30h15m-7.5-14.5v5M20 18h5" stroke-linejoin="miter"/></g></symbol>
      <symbol id="po-wk" viewBox="0 0 45 45"><g fill="none" fill-rule="evenodd" stroke="#16181b" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M22.5 11.63V6M20 8h5" stroke-linejoin="miter"/><path d="M22.5 25s4.5-7.5 3-10.5c0 0-1-2.5-3-2.5s-3 2.5-3 2.5c-1.5 3 3 10.5 3 10.5" fill="#fff" stroke-linecap="butt"/><path d="M11.5 37c5.5 3.5 15.5 3.5 21 0v-7s9-4.5 6-10.5c-4-6.5-13.5-3.5-16 4V27v-3.5c-2.5-7.5-12-10.5-16-4-3 6 6 10.5 6 10.5v7z" fill="#fff"/><path d="M11.5 30c5.5-3 15.5-3 21 0m-21 3.5c5.5-3 15.5-3 21 0m-21 3.5c5.5-3 15.5-3 21 0"/></g></symbol>
      <symbol id="po-wn" viewBox="0 0 45 45"><g fill="none" fill-rule="evenodd" stroke="#16181b" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M22 10c10.5 1 16.5 8 16 29H15c0-9 10-6.5 8-21" fill="#fff"/><path d="M24 18c.38 2.91-5.55 7.37-8 9-3 2-2.82 4.34-5 4-1.042-.94 1.41-3.04 0-3-1 0 .19 1.23-1 2-1 0-4.003 1-4-4 0-2 6-12 6-12s1.89-1.9 2-3.5c-.73-.994-.5-2-.5-3 1-1 3 2.5 3 2.5h2s.78-1.992 2.5-3c1 0 1 3 1 3" fill="#fff"/><path d="M9.5 25.5a.5.5 0 1 1-1 0 .5.5 0 1 1 1 0zm5.5-10.5a.5.5 0 1 1-1 0 .5.5 0 1 1 1 0z" fill="#16181b"/></g></symbol>
      <symbol id="po-wp" viewBox="0 0 45 45"><path d="M22.5 9c-2.21 0-4 1.79-4 4 0 .89.29 1.71.78 2.38C17.33 16.5 16 18.59 16 21c0 2.03.94 3.84 2.41 5.03-3 1.06-7.41 5.55-7.41 13.47h23c0-7.92-4.41-12.41-7.41-13.47 1.47-1.19 2.41-3 2.41-5.03 0-2.41-1.33-4.5-3.28-5.62.49-.67.78-1.49.78-2.38 0-2.21-1.79-4-4-4z" fill="#fff" stroke="#16181b" stroke-width="1.5" stroke-linecap="round"/></symbol>
      <symbol id="po-wq" viewBox="0 0 45 45"><g fill="#fff" fill-rule="evenodd" stroke="#16181b" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M8 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0zm16.5-4.5a2 2 0 1 1-4 0 2 2 0 1 1 4 0zM41 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0zM16 8.5a2 2 0 1 1-4 0 2 2 0 1 1 4 0zm17 0a2 2 0 1 1-4 0 2 2 0 1 1 4 0z"/><path d="M9 26c8.5-1.5 21-1.5 27 0l2-12-7 11V11l-5.5 13.5-3-15-3 15-5.5-13.5V25L7 14l2 12z" stroke-linecap="butt"/><path d="M9 26c0 2 1.5 2 2.5 4 1 1.5 1 1 .5 3.5-1.5 1-1.5 2.5-1.5 2.5-1.5 1.5.5 2.5.5 2.5 6.5 1 16.5 1 23 0 0 0 2-1 .5-2.5 0 0 0-1.5-1.5-2.5-.5-2.5-.5-2 .5-3.5 1-2 2.5-2 2.5-4-8.5-1.5-18.5-1.5-27 0z"/><path d="M11 38.5a35 35 1 0 0 23 0" fill="none"/><path d="M11 29a35 35 1 0 1 23 0M12.5 31.5h20M11.5 34.5a35 35 1 0 0 22 0M10.5 37.5a35 35 1 0 0 24 0" fill="none"/></g></symbol>
      <symbol id="po-wr" viewBox="0 0 45 45"><g fill="#fff" fill-rule="evenodd" stroke="#16181b" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M9 39h27v-3H9v3zm3-3v-4.5h21V36H12zm2.5-4.5l1.5-13.5h13l1.5 13.5h-16zM11 14h23l-2-6H13l-2 6z" stroke-linecap="butt"/><path d="M12 18h21M14 29.5h17M14 14v-4m4.5 4v-4m4.5 4v-4m4.5 4v-4m4.5 4v-4" fill="none"/></g></symbol>
    </defs>
  `;

  let _container = null;
  let _rootEl = null;
  let _svgEl = null;
  let _boardLayer = null;
  let _onResult = null;
  let _context = null;
  let _myId = 'host';
  let _isHost = false;
  let _isDevMode = false;
  let _isSpectator = false;

  let _state = null;
  let _selectedSquare = null;
  let _validMoves = [];
  let _pendingPromotion = null;
  let _pendingActionLock = false;
  let _playedEventSeq = 0;
  let _endResultScheduled = false;

  let _clockInterval = null;
  let _lastClockTickMs = 0;
  let _autoResolveTimer = null;
  let _endTimer = null;
  let _turnChimeTimer = null;
  let _cardAnimTimer1 = null;
  let _cardAnimTimer2 = null;
  let _cardAnimEl = null;
  let _lastNotifiedTurnKey = '';

  const _esc = (s) => (window.GachiStage ? window.GachiStage.escapeHtml(s) : String(s || ''));

  function _sfx() {
    if (typeof window !== 'undefined' && window.Sound) return window.Sound;
    if (typeof Sound !== 'undefined') return Sound;
    return null;
  }

  function _formatClock(sec) {
    const totalSec = Math.max(0, Math.ceil(Number(sec) || 0));
    const m = Math.floor(totalSec / 60);
    const s = totalSec % 60;
    return `${m}:${String(s).padStart(2, '0')}`;
  }

  /* ── 1. 72장 카드 덱 ── */
  function _buildDeck() {
    const map = {};
    const deck = [];
    let seq = 0;

    const addCard = (color, kind, value, label) => {
      const id = `oc_${seq++}_${color}_${value}`;
      map[id] = { id, color, kind, value, label };
      deck.push(id);
    };

    COLORS.forEach(color => {
      for (let n = 1; n <= 5; n++) {
        addCard(color, 'number', n, String(n));
        addCard(color, 'number', n, String(n));
      }
      for (let copy = 0; copy < 2; copy++) {
        addCard(color, 'action', 'skip', '⊘');
        addCard(color, 'action', 'reverse', '⇄');
        addCard(color, 'action', 'draw2', '+2');
      }
    });

    for (let i = 0; i < 4; i++) {
      addCard('wild', 'wild', 'wild', '★');
      addCard('wild', 'wild4', 'wild4', '+4');
    }

    return { map, deck };
  }

  function _shuffle(arr) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  }

  function _drawOneCardFromState(state) {
    if (!state.deck || state.deck.length === 0) {
      if (state.discardPile && state.discardPile.length > 0) {
        const recycled = state.discardPile.splice(0, state.discardPile.length);
        _shuffle(recycled);
        state.deck.push(...recycled);
      }
    }
    if (!state.deck || state.deck.length === 0) return null;
    const cardId = state.deck.pop();
    state.discardPile.push(cardId);
    return state.allCardsMap[cardId] || null;
  }

  /* ── 2. 보드 엔진 (킹 포획 시 즉시 승리) ── */
  function _createInitialBoard() {
    const board = Array.from({ length: 8 }, () => Array(8).fill(null));
    const backRank = ['r', 'n', 'b', 'q', 'k', 'b', 'n', 'r'];
    for (let c = 0; c < 8; c++) {
      board[0][c] = { color: 'w', type: backRank[c], hasMoved: false };
      board[1][c] = { color: 'w', type: 'p', hasMoved: false };
      board[6][c] = { color: 'b', type: 'p', hasMoved: false };
      board[7][c] = { color: 'b', type: backRank[c], hasMoved: false };
    }
    return board;
  }

  function _inBounds(r, c) { return r >= 0 && r < 8 && c >= 0 && c < 8; }
  function _posToSquare(r, c) { return FILES[c] + RANKS[r]; }
  function _squareToPos(square) {
    if (!square || square.length < 2) return null;
    const c = FILES.indexOf(square[0]);
    const r = RANKS.indexOf(square[1]);
    return (c === -1 || r === -1) ? null : { r, c };
  }

  function _getQueenRaysMoves(board, fromR, fromC, color, pieceType) {
    const moves = [];
    const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
    const fromSq = _posToSquare(fromR, fromC);
    const promoRank = color === 'w' ? 7 : 0;

    dirs.forEach(([dr, dc]) => {
      let nr = fromR + dr;
      let nc = fromC + dc;
      while (_inBounds(nr, nc)) {
        const target = board[nr][nc];
        const toSq = _posToSquare(nr, nc);
        const isPromo = (pieceType === 'p' && nr === promoRank);
        if (!target) {
          moves.push({ from: fromSq, to: toSq, fromR, fromC, toR: nr, toC: nc, captured: null, promotion: isPromo, isWildMove: true });
        } else {
          if (target.color !== color) {
            moves.push({ from: fromSq, to: toSq, fromR, fromC, toR: nr, toC: nc, captured: target.type, promotion: isPromo && target.type !== 'k', isWildMove: true });
          }
          break;
        }
        nr += dr;
        nc += dc;
      }
    });
    return moves;
  }

  function _getPieceLegalMoves(board, fromR, fromC, enPassantTarget, isWildMode = false) {
    const piece = board[fromR] && board[fromR][fromC];
    if (!piece) return [];

    const color = piece.color;
    const fromSq = _posToSquare(fromR, fromC);
    if (isWildMode && piece.type !== 'k') {
      return _getQueenRaysMoves(board, fromR, fromC, color, piece.type);
    }

    const moves = [];
    const promoRank = color === 'w' ? 7 : 0;
    const addSlide = (dirs) => {
      dirs.forEach(([dr, dc]) => {
        let nr = fromR + dr;
        let nc = fromC + dc;
        while (_inBounds(nr, nc)) {
          const target = board[nr][nc];
          if (!target) {
            moves.push({ from: fromSq, to: _posToSquare(nr, nc), fromR, fromC, toR: nr, toC: nc, captured: null });
          } else {
            if (target.color !== color) {
              moves.push({ from: fromSq, to: _posToSquare(nr, nc), fromR, fromC, toR: nr, toC: nc, captured: target.type });
            }
            break;
          }
          nr += dr;
          nc += dc;
        }
      });
    };

    if (piece.type === 'p') {
      const dir = color === 'w' ? 1 : -1;
      const startRank = color === 'w' ? 1 : 6;
      const oneR = fromR + dir;
      if (_inBounds(oneR, fromC) && !board[oneR][fromC]) {
        moves.push({ from: fromSq, to: _posToSquare(oneR, fromC), fromR, fromC, toR: oneR, toC: fromC, captured: null, promotion: oneR === promoRank });
        const twoR = fromR + dir * 2;
        if (fromR === startRank && _inBounds(twoR, fromC) && !board[twoR][fromC]) {
          moves.push({ from: fromSq, to: _posToSquare(twoR, fromC), fromR, fromC, toR: twoR, toC: fromC, captured: null, isDoublePawnPush: true });
        }
      }
      [-1, 1].forEach(dc => {
        const capC = fromC + dc;
        if (!_inBounds(oneR, capC)) return;
        const target = board[oneR][capC];
        if (target && target.color !== color) {
          moves.push({ from: fromSq, to: _posToSquare(oneR, capC), fromR, fromC, toR: oneR, toC: capC, captured: target.type, promotion: (oneR === promoRank) && target.type !== 'k' });
        } else if (!target && enPassantTarget && enPassantTarget.r === oneR && enPassantTarget.c === capC && enPassantTarget.color !== color) {
          moves.push({ from: fromSq, to: _posToSquare(oneR, capC), fromR, fromC, toR: oneR, toC: capC, captured: 'p', isEnPassant: true });
        }
      });
      return moves;
    }

    if (piece.type === 'n') {
      [[-2, -1], [-2, 1], [-1, -2], [-1, 2], [1, -2], [1, 2], [2, -1], [2, 1]].forEach(([dr, dc]) => {
        const nr = fromR + dr;
        const nc = fromC + dc;
        if (!_inBounds(nr, nc)) return;
        const target = board[nr][nc];
        if (!target || target.color !== color) {
          moves.push({ from: fromSq, to: _posToSquare(nr, nc), fromR, fromC, toR: nr, toC: nc, captured: target ? target.type : null });
        }
      });
      return moves;
    }

    if (piece.type === 'b') { addSlide([[1, 1], [1, -1], [-1, 1], [-1, -1]]); return moves; }
    if (piece.type === 'r') { addSlide([[1, 0], [-1, 0], [0, 1], [0, -1]]); return moves; }
    if (piece.type === 'q') { addSlide([[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]); return moves; }

    if (piece.type === 'k') {
      for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) {
          if (dr === 0 && dc === 0) continue;
          const nr = fromR + dr;
          const nc = fromC + dc;
          if (!_inBounds(nr, nc)) continue;
          const target = board[nr][nc];
          if (!target || target.color !== color) {
            moves.push({ from: fromSq, to: _posToSquare(nr, nc), fromR, fromC, toR: nr, toC: nc, captured: target ? target.type : null });
          }
        }
      }
      const homeRank = color === 'w' ? 0 : 7;
      if (!isWildMode && !piece.hasMoved && fromR === homeRank && fromC === 4) {
        const kRook = board[homeRank][7];
        if (kRook && kRook.color === color && kRook.type === 'r' && !kRook.hasMoved && !board[homeRank][5] && !board[homeRank][6]) {
          moves.push({ from: fromSq, to: _posToSquare(homeRank, 6), fromR, fromC, toR: homeRank, toC: 6, captured: null, castle: 'k' });
        }
        const qRook = board[homeRank][0];
        if (qRook && qRook.color === color && qRook.type === 'r' && !qRook.hasMoved && !board[homeRank][1] && !board[homeRank][2] && !board[homeRank][3]) {
          moves.push({ from: fromSq, to: _posToSquare(homeRank, 2), fromR, fromC, toR: homeRank, toC: 2, captured: null, castle: 'q' });
        }
      }
      return moves;
    }

    return moves;
  }

  function _getAllLegalMoves(board, color, enPassantTarget, isWildMode = false) {
    const all = [];
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const p = board[r][c];
        if (p && p.color === color) all.push(..._getPieceLegalMoves(board, r, c, enPassantTarget, isWildMode));
      }
    }
    return all;
  }

  function _getEmptyHalfSquares(board, color) {
    const startR = color === 'w' ? 0 : 4;
    const endR = color === 'w' ? 3 : 7;
    const out = [];
    for (let r = startR; r <= endR; r++) {
      for (let c = 0; c < 8; c++) {
        if (!board[r][c]) out.push(_posToSquare(r, c));
      }
    }
    return out;
  }

  /* ── 3. 초기화 / 생명주기 ── */
  function init(container, onResult, context) {
    _stopTimers();
    _container = container;
    _onResult = onResult;
    _context = context || {};
    _myId = String(_context.myId || 'host');
    _isDevMode = !!_context.isDevMode;
    _isHost = _isDevMode || !!_context.isHost || (typeof P2P !== 'undefined' && typeof P2P.isHost === 'function' && P2P.isHost());
    _isSpectator = !_isDevMode && !!_context.isSpectator;

    _selectedSquare = null;
    _validMoves = [];
    _pendingPromotion = null;
    _pendingActionLock = false;
    _playedEventSeq = 0;
    _endResultScheduled = false;
    _lastNotifiedTurnKey = '';

    if (typeof P2P !== 'undefined' && typeof P2P.onMessage === 'function') {
      P2P.offMessage(_onP2PMessage);
      P2P.onMessage(_onP2PMessage);
    }

    _renderShell();

    if (_isHost) {
      _setupInitialGame();
    } else if (typeof P2P !== 'undefined' && typeof P2P.send === 'function') {
      P2P.send({ type: 'onechess_request_sync' });
    }
  }

  function destroy() {
    _stopTimers();
    if (typeof P2P !== 'undefined' && typeof P2P.offMessage === 'function') {
      P2P.offMessage(_onP2PMessage);
    }
    _selectedSquare = null;
    _validMoves = [];
    _pendingPromotion = null;
    _pendingActionLock = false;
    _rootEl = null;
    _svgEl = null;
    _boardLayer = null;
    if (_container) {
      _container.innerHTML = '';
      _container = null;
    }
  }

  function _clearCardAnim() {
    clearTimeout(_cardAnimTimer1);
    _cardAnimTimer1 = null;
    clearTimeout(_cardAnimTimer2);
    _cardAnimTimer2 = null;
    if (_cardAnimEl) {
      _cardAnimEl.remove();
      _cardAnimEl = null;
    }
    if (_rootEl) {
      _rootEl.querySelectorAll('.is-anim-target').forEach(el => el.classList.remove('is-anim-target'));
    }
  }

  function _stopTimers() {
    clearInterval(_clockInterval);
    _clockInterval = null;
    clearTimeout(_autoResolveTimer);
    _autoResolveTimer = null;
    clearTimeout(_endTimer);
    _endTimer = null;
    clearTimeout(_turnChimeTimer);
    _turnChimeTimer = null;
    _clearCardAnim();
  }

  function _setupInitialGame() {
    const rawPlayers = (_context.players && _context.players.length >= 2)
      ? _context.players.slice(0, 2)
      : [
          { id: _myId, name: _context.myNickname || '백 플레이어', isHost: true },
          { id: 'opp-placeholder', name: '흑 플레이어', isHost: false }
        ];

    const { map, deck } = _buildDeck();
    _shuffle(deck);

    _state = {
      players: rawPlayers.map(p => ({
        id: String(p.id),
        name: p.name || '플레이어',
        avatarIcon: p.avatarIcon || 'ga-avatar ga-av-dog',
        avatarColor: p.avatarColor || '#6b6f74',
        profileCard: p.profileCard || 'default',
        avatarFrame: p.avatarFrame || 'default'
      })),
      playerColors: ['w', 'b'],
      playerTimes: [TOTAL_PLAYER_TIME, TOTAL_PLAYER_TIME],
      currentTurnIdx: 0,
      board: _createInitialBoard(),
      enPassantTarget: null,
      capturedPieces: { w: [], b: [] },
      deck,
      discardPile: [],
      allCardsMap: map,
      activeCardId: null,
      phase: 'draw_card',
      movesTotal: 0,
      movesLeft: 0,
      revivesTotal: 0,
      revivesLeft: 0,
      lastMove: null,
      lastLog: '백 차례예요. 카드를 뽑아 주세요.',
      reverseNotice: '',
      gameOver: false,
      winnerIdx: null,
      endReason: '',
      eventSeq: 0,
      lastEvent: null
    };

    _beginTurn(0, true);
  }

  /* ── 4. 호스트 권위 턴 및 카드 처리 ── */
  function _beginTurn(turnIdx, isInitial = false, prevMoveInfo = null) {
    if (!_isHost || !_state || _state.gameOver) return;

    clearTimeout(_autoResolveTimer);
    _state.currentTurnIdx = turnIdx;
    _state.phase = 'draw_card';
    _state.activeCardId = null;
    _state.movesTotal = 0;
    _state.movesLeft = 0;
    _state.revivesTotal = 0;
    _state.revivesLeft = 0;

    const turnPlayer = _state.players[turnIdx];
    const turnColor = _state.playerColors[turnIdx];
    const colorKo = turnColor === 'w' ? '백' : '흑';
    const prevExtra = prevMoveInfo ? { prevMoved: true, prevCaptured: !!prevMoveInfo.captured, prevRevived: !!prevMoveInfo.revived } : {};

    if (!isInitial && !(prevMoveInfo && prevMoveInfo.keepReverseNotice)) {
      _state.reverseNotice = '';
    }
    _state.lastLog = `${turnPlayer.name}(${colorKo})님 차례예요. 카드를 뽑아 주세요.`;

    _pushEvent('turn_wait_draw', turnIdx, prevExtra);
    _syncAndRender();
    _startClockLoop();
  }

  function _resolveDrawnCard(turnIdx) {
    if (!_isHost || !_state || _state.gameOver) return;

    const card = _drawOneCardFromState(_state);
    if (!card) {
      _finishGame(1 - turnIdx, '남은 카드가 없어 대국이 끝났어요.');
      return;
    }

    _state.activeCardId = card.id;
    _state.reverseNotice = '';
    const turnPlayer = _state.players[turnIdx];
    const turnColor = _state.playerColors[turnIdx];
    const colorKo = turnColor === 'w' ? '백' : '흑';

    if (card.kind === 'number') {
      const legal = _getAllLegalMoves(_state.board, turnColor, _state.enPassantTarget, false);
      _state.movesTotal = card.value;
      _state.movesLeft = card.value;

      if (legal.length === 0) {
        _state.phase = 'auto_resolve';
        _state.movesLeft = 0;
        _state.lastLog = `${turnPlayer.name}(${colorKo}) 숫자 ${card.value} — 움직일 말이 없어 차례가 넘어가요.`;
        _pushEvent('card_skip', turnIdx, { cardValue: card.value, reason: 'no_moves' });
        _syncAndRender();
        _scheduleAutoAdvance(1 - turnIdx);
      } else {
        _state.phase = 'move';
        _state.lastLog = `${COLOR_NAMES[card.color]} ${card.value}을 뽑아 ${COUNT_WORDS[card.value] || card.value} 번 움직여요.`;
        _pushEvent('card_draw', turnIdx, { cardValue: card.value });
        _syncAndRender();
        _startClockLoop();
      }
      return;
    }

    if (card.value === 'wild') {
      const legal = _getAllLegalMoves(_state.board, turnColor, _state.enPassantTarget, true);
      _state.movesTotal = 1;
      _state.movesLeft = 1;

      if (legal.length === 0) {
        _state.phase = 'auto_resolve';
        _state.movesLeft = 0;
        _state.lastLog = '와일드 — 움직일 말이 없어 차례가 넘어가요.';
        _pushEvent('card_skip', turnIdx, { cardValue: 'wild', reason: 'no_moves' });
        _syncAndRender();
        _scheduleAutoAdvance(1 - turnIdx);
      } else {
        _state.phase = 'wild_move';
        _state.lastLog = '와일드를 뽑았어요. 킹 빼고 퀸처럼 한 번 움직여요.';
        _pushEvent('card_draw', turnIdx, { cardValue: 'wild' });
        _syncAndRender();
        _startClockLoop();
      }
      return;
    }

    if (card.value === 'skip') {
      _state.phase = 'auto_resolve';
      _state.enPassantTarget = null;
      _state.lastLog = `${COLOR_NAMES[card.color]} 건너뛰기! 이번 차례를 쉬어가요.`;
      _pushEvent('card_skip', turnIdx, { cardValue: 'skip' });
      _syncAndRender();
      _scheduleAutoAdvance(1 - turnIdx);
      return;
    }

    if (card.value === 'reverse') {
      _state.phase = 'auto_resolve';
      _state.enPassantTarget = null;
      const prevC0 = _state.playerColors[0];
      _state.playerColors = [_state.playerColors[1], _state.playerColors[0]];
      const p0Ko = _state.playerColors[0] === 'w' ? '백' : '흑';
      const p1Ko = _state.playerColors[1] === 'w' ? '백' : '흑';
      _state.reverseNotice = `진영 교대! ${_state.players[0].name}→${p0Ko}, ${_state.players[1].name}→${p1Ko}`;
      _state.lastLog = '리버스! 백과 흑 진영이 서로 바뀌었어요.';
      _pushEvent('card_reverse', turnIdx, { cardValue: 'reverse', flipped: prevC0 !== _state.playerColors[0] });
      _syncAndRender();
      _scheduleAutoAdvance(1 - turnIdx, { keepReverseNotice: true });
      return;
    }

    if (card.value === 'draw2' || card.value === 'wild4') {
      _state.enPassantTarget = null;
      const maxRevive = card.value === 'wild4' ? 4 : 2;
      const capturedPawns = (_state.capturedPieces[turnColor] || []).filter(t => t === 'p').length;
      const emptySquares = _getEmptyHalfSquares(_state.board, turnColor).length;
      const reviveCount = Math.min(maxRevive, capturedPawns, emptySquares);

      if (reviveCount <= 0) {
        _state.phase = 'auto_resolve';
        _state.lastLog = capturedPawns === 0
          ? `${card.label} — 되살릴 잡힌 폰이 없어 차례가 넘어가요.`
          : `${card.label} — 내 진영에 빈칸이 없어 차례가 넘어가요.`;
        _pushEvent('card_empty_revive', turnIdx, { cardValue: card.value });
        _syncAndRender();
        _scheduleAutoAdvance(1 - turnIdx);
      } else {
        _state.phase = 'revive_pawn';
        _state.revivesTotal = reviveCount;
        _state.revivesLeft = reviveCount;
        const zoneText = turnColor === 'w' ? '1~4번 줄' : '5~8번 줄';
        _state.lastLog = `${card.label} — 잡힌 폰 ${reviveCount}개를 ${zoneText} 빈칸에 놓아 주세요.`;
        _pushEvent('card_draw', turnIdx, { cardValue: card.value });
        _syncAndRender();
        _startClockLoop();
      }
    }
  }

  function _scheduleAutoAdvance(nextTurnIdx, opt = {}) {
    clearInterval(_clockInterval);
    _clockInterval = null;
    clearTimeout(_autoResolveTimer);
    _autoResolveTimer = setTimeout(() => {
      if (_isHost && _state && !_state.gameOver) {
        _beginTurn(nextTurnIdx, false, { keepReverseNotice: !!opt.keepReverseNotice });
      }
    }, AUTO_RESOLVE_MS);
  }

  function _pushEvent(type, actorIdx, extra = {}) {
    _state.eventSeq = (_state.eventSeq || 0) + 1;
    _state.lastEvent = {
      seq: _state.eventSeq,
      type,
      actorIdx,
      actorId: _state.players[actorIdx] ? _state.players[actorIdx].id : '',
      ...extra
    };
  }

  function _handleAction(payload, actorId) {
    if (!_isHost || !_state || _state.gameOver || !payload) return;

    const actorIdx = _state.players.findIndex(p => String(p.id) === String(actorId || ''));
    if (actorIdx === -1) return;

    if (payload.action === 'resign') {
      const loserName = _state.players[actorIdx].name;
      _finishGame(1 - actorIdx, `${loserName}님이 기권했어요.`, { resignerIdx: actorIdx });
      return;
    }

    if (_state.phase === 'auto_resolve' || actorIdx !== _state.currentTurnIdx) return;

    if (payload.action === 'draw_card' && _state.phase === 'draw_card') {
      _resolveDrawnCard(actorIdx);
      return;
    }

    const turnColor = _state.playerColors[actorIdx];
    const colorKo = turnColor === 'w' ? '백' : '흑';
    const actorName = _state.players[actorIdx].name;

    if (payload.action === 'move' && (_state.phase === 'move' || _state.phase === 'wild_move')) {
      const fromPos = _squareToPos(payload.from);
      const toPos = _squareToPos(payload.to);
      if (!fromPos || !toPos) return;

      const piece = _state.board[fromPos.r][fromPos.c];
      if (!piece || piece.color !== turnColor) return;

      const isWildMode = _state.phase === 'wild_move';
      const legalMoves = _getPieceLegalMoves(_state.board, fromPos.r, fromPos.c, _state.enPassantTarget, isWildMode);
      const move = legalMoves.find(m => m.to === payload.to);
      if (!move) return;

      const prevEnPassant = _state.enPassantTarget;
      let capturedColor = null;
      let capturedType = null;

      if (move.isEnPassant && prevEnPassant) {
        const epPiece = _state.board[prevEnPassant.pawnR][prevEnPassant.pawnC];
        if (epPiece && epPiece.color !== turnColor) {
          capturedColor = epPiece.color;
          capturedType = epPiece.type;
          _state.board[prevEnPassant.pawnR][prevEnPassant.pawnC] = null;
        }
      } else {
        const target = _state.board[toPos.r][toPos.c];
        if (target) {
          capturedColor = target.color;
          capturedType = target.type;
        }
      }

      if (capturedColor && capturedType) {
        _state.capturedPieces[capturedColor].push(capturedType);
      }

      _state.board[fromPos.r][fromPos.c] = null;
      const movedPiece = { ...piece, hasMoved: true };

      if (move.castle === 'k') {
        const rook = _state.board[fromPos.r][7];
        if (rook) { _state.board[fromPos.r][7] = null; _state.board[fromPos.r][5] = { ...rook, hasMoved: true }; }
      } else if (move.castle === 'q') {
        const rook = _state.board[fromPos.r][0];
        if (rook) { _state.board[fromPos.r][0] = null; _state.board[fromPos.r][3] = { ...rook, hasMoved: true }; }
      }

      const promoChoice = ['q', 'r', 'b', 'n'].includes(payload.promotion) ? payload.promotion : 'q';
      if (move.promotion && capturedType !== 'k') {
        movedPiece.type = promoChoice;
      }

      _state.board[toPos.r][toPos.c] = movedPiece;
      _state.lastMove = { from: payload.from, to: payload.to };
      _state.reverseNotice = '';

      if (move.isDoublePawnPush) {
        _state.enPassantTarget = {
          r: (fromPos.r + toPos.r) / 2,
          c: toPos.c,
          pawnR: toPos.r,
          pawnC: toPos.c,
          color: turnColor
        };
      } else {
        _state.enPassantTarget = null;
      }

      if (capturedType === 'k') {
        _finishGame(actorIdx, `${actorName}(${colorKo})님이 상대 킹을 잡아 이겼어요!`, { captureKing: true });
        return;
      }

      _state.movesLeft = Math.max(0, (_state.movesLeft || 1) - 1);
      _pushEvent('piece_move', actorIdx, { captured: !!capturedType });

      if (_state.movesLeft > 0) {
        const nextLegal = _getAllLegalMoves(_state.board, turnColor, _state.enPassantTarget, false);
        if (nextLegal.length > 0) {
          _syncAndRender();
          _startClockLoop();
          return;
        }
        _state.phase = 'auto_resolve';
        _state.movesLeft = 0;
        _state.lastLog = '더 움직일 말이 없어 차례가 넘어가요.';
        _syncAndRender();
        _scheduleAutoAdvance(1 - actorIdx);
        return;
      }

      _beginTurn(1 - actorIdx, false, { moved: true, captured: !!capturedType });
      return;
    }

    if (payload.action === 'place_pawn' && _state.phase === 'revive_pawn') {
      const pos = _squareToPos(payload.square);
      if (!pos || _state.board[pos.r][pos.c]) return;
      const validHalf = turnColor === 'w' ? (pos.r >= 0 && pos.r <= 3) : (pos.r >= 4 && pos.r <= 7);
      if (!validHalf) return;

      const pawnIdx = (_state.capturedPieces[turnColor] || []).indexOf('p');
      if (pawnIdx === -1) return;

      _state.capturedPieces[turnColor].splice(pawnIdx, 1);
      _state.board[pos.r][pos.c] = { color: turnColor, type: 'p', hasMoved: false };
      _state.lastMove = { from: payload.square, to: payload.square };
      _state.reverseNotice = '';
      _state.revivesLeft = Math.max(0, (_state.revivesLeft || 1) - 1);
      _pushEvent('pawn_revive', actorIdx, { square: payload.square });

      if (_state.revivesLeft > 0) {
        const remainingEmpty = _getEmptyHalfSquares(_state.board, turnColor).length;
        const remainingPawns = (_state.capturedPieces[turnColor] || []).filter(t => t === 'p').length;
        if (remainingEmpty > 0 && remainingPawns > 0) {
          _syncAndRender();
          _startClockLoop();
          return;
        }
      }
      _beginTurn(1 - actorIdx, false, { revived: true });
    }
  }

  function _finishGame(winnerIdx, reason, meta = {}) {
    if (!_state || _state.gameOver) return;
    _stopTimers();
    _state.gameOver = true;
    _state.phase = 'gameover';
    _state.winnerIdx = winnerIdx;
    _state.endReason = reason || '대국이 끝났어요.';
    _state.lastLog = _state.endReason;
    _pendingPromotion = null;
    const modal = _rootEl && _rootEl.querySelector('#oc-promotion-modal');
    if (modal) modal.classList.add('hidden');

    _pushEvent('gameover', winnerIdx, meta);
    _syncAndRender();
    _scheduleGameOverCallback();
  }

  function _scheduleGameOverCallback() {
    if (_endResultScheduled || !_onResult || !_state) return;
    _endResultScheduled = true;
    const winner = _state.players[_state.winnerIdx];
    const iWon = _isDevMode
      ? (_state.winnerIdx === 0)
      : (!_isSpectator && !!winner && String(winner.id) === _myId);

    clearTimeout(_endTimer);
    _endTimer = setTimeout(() => {
      if (_onResult) _onResult(!!iWon, _state.endReason || null);
    }, 900);
  }

  /* ── 5. 8분 체스 시계 ── */
  function _startClockLoop() {
    clearInterval(_clockInterval);
    _clockInterval = null;
    if (!_state || _state.gameOver || _state.phase === 'auto_resolve') return;

    _lastClockTickMs = Date.now();
    _clockInterval = setInterval(() => {
      if (!_state || _state.gameOver || _state.phase === 'auto_resolve') {
        clearInterval(_clockInterval);
        _clockInterval = null;
        return;
      }
      const now = Date.now();
      const dt = Math.max(0, (now - _lastClockTickMs) / 1000);
      _lastClockTickMs = now;

      const idx = _state.currentTurnIdx;
      const prevSec = Math.ceil(_state.playerTimes[idx] || 0);
      _state.playerTimes[idx] = Math.max(0, (_state.playerTimes[idx] || 0) - dt);
      if (Math.ceil(_state.playerTimes[idx]) !== prevSec) {
        _renderPlayers();
      }

      if (_isHost && _state.playerTimes[idx] <= 0) {
        clearInterval(_clockInterval);
        _clockInterval = null;
        const loser = _state.players[idx];
        const loserColor = _state.playerColors[idx] === 'w' ? '백' : '흑';
        _finishGame(1 - idx, `${loser ? loser.name : ''}(${loserColor})님의 시간이 다 되어 대국이 끝났어요.`);
      }
    }, 200);
  }

  /* ── 6. GachiStage B 레이아웃 렌더링 ── */
  function _renderShell() {
    if (!_container) return;

    _container.innerHTML = `
      <div class="g B onechess" id="onechess-stage">
        <div class="in">
          <header class="hd">
            <h1>원 체스<span id="oc-deck-count">남은 카드 72장</span></h1>
            <button type="button" class="hd-resign${_isSpectator ? ' hidden' : ''}" id="btn-oc-resign">기권</button>
            <button type="button" data-gachi-act="rules">카드 설명</button>
            <button type="button" class="m" data-gachi-act="chat">채팅</button>
            <button type="button" data-gachi-act="exit">나가기</button>
          </header>
          <div class="op" id="oc-opp-seat"></div>
          <main class="md">
            <div class="ob">
              <svg id="oc-svg" viewBox="0 0 ${VIEW_SIZE} ${VIEW_SIZE}" role="img" aria-label="원 체스판">
                ${PIECE_SYMBOLS_DEFS}
                <g id="oc-board-layer" font-size="15" font-weight="600"></g>
              </svg>
              <div class="oc-center-deck-wrap hidden" id="oc-center-deck-wrap"></div>
            </div>
          </main>
          <div class="lg" id="oc-card-rail"></div>
          <div class="me" id="oc-me-seat"></div>
          <footer class="ac">
            <div class="tt">
              <h2 id="oc-prompt-title">카드를 뽑아 주세요</h2>
              <p id="oc-prompt-sub">상대 킹을 직접 잡으면 이겨요.</p>
            </div>
            <div class="bt">
              <button type="button" class="go hidden" id="btn-oc-draw-go">카드 뽑기</button>
            </div>
          </footer>
        </div>
        <div class="g-promo-backdrop hidden" id="oc-promotion-modal" role="dialog" aria-modal="true" aria-label="승급할 말 고르기">
          <div class="g-promo-card">
            <h3>승급할 말을 고르세요</h3>
            <div class="g-promo-grid">
              <button type="button" class="g-promo-btn" data-piece="q"><span id="oc-promo-q"></span><span>퀸</span></button>
              <button type="button" class="g-promo-btn" data-piece="r"><span id="oc-promo-r"></span><span>룩</span></button>
              <button type="button" class="g-promo-btn" data-piece="b"><span id="oc-promo-b"></span><span>비숍</span></button>
              <button type="button" class="g-promo-btn" data-piece="n"><span id="oc-promo-n"></span><span>나이트</span></button>
            </div>
          </div>
        </div>
      </div>
    `;

    _rootEl = _container.querySelector('#onechess-stage');
    _svgEl = _container.querySelector('#oc-svg');
    _boardLayer = _container.querySelector('#oc-board-layer');

    if (window.GachiStage) {
      window.GachiStage.bindHeaderActions(_rootEl, {
        onRules: () => {
          window.GachiStage.openRulesModal(_rootEl, {
            id: 'onechess-rules-modal',
            title: '원 체스 카드 설명',
            sections: [
              { heading: '승리 조건', lines: ['체크와 체크메이트가 없어요. 상대 킹을 직접 잡으면 바로 이깁니다.'] },
              { heading: '숫자 카드 (1~5)', lines: ['뽑힌 숫자만큼 내 말을 연속으로 움직여요.'] },
              { heading: '특수 카드', lines: ['건너뛰기(⊘): 이번 차례를 쉽니다.', '리버스(⇄): 백과 흑 진영이 서로 바뀝니다.', '+2 / +4: 잡힌 내 폰을 내 진영(백 1~4줄 · 흑 5~8줄) 빈칸에 되살립니다.', '와일드(★): 킹을 뺀 내 말 하나를 퀸처럼 한 번 움직여요.'] }
            ]
          });
        }
      });
    }

    if (_svgEl) {
      _svgEl.addEventListener('click', _handleBoardClick);
    }

    const drawGoBtn = _rootEl.querySelector('#btn-oc-draw-go');
    if (drawGoBtn) drawGoBtn.addEventListener('click', _onDrawCardClick);

    _rootEl.querySelectorAll('.g-promo-btn').forEach(btn => {
      btn.addEventListener('click', () => _selectPromotion(btn.dataset.piece));
    });

    const resignBtn = _rootEl.querySelector('#btn-oc-resign');
    if (resignBtn && !_isSpectator) {
      resignBtn.addEventListener('click', async () => {
        if (!_state || _state.gameOver) return;
        const ok = window.showConfirmDialog ? await window.showConfirmDialog({
          title: '기권 확인',
          message: '정말로 기권할까요? 즉시 패배 처리돼요.',
          confirmText: '기권',
          cancelText: '취소',
          icon: 'fa-regular fa-flag',
          isDanger: true
        }) : confirm('정말로 기권할까요?');
        if (ok) {
          const actorIdx = _isDevMode ? _state.currentTurnIdx : _getMyPlayerIdx();
          const actorId = _state.players[actorIdx] ? _state.players[actorIdx].id : _myId;
          _dispatchAction({ action: 'resign' }, actorId);
        }
      });
    }
  }

  function _getMyPlayerIdx() {
    if (!_state || !_state.players) return 0;
    if (_isDevMode || _isSpectator) return 0;
    const idx = _state.players.findIndex(p => String(p.id) === _myId);
    return idx >= 0 ? idx : 0;
  }

  function _getPerspectiveColor() {
    if (!_state || !_state.playerColors) return 'w';
    return _state.playerColors[_getMyPlayerIdx()] || 'w';
  }

  function _isMyTurnNow() {
    if (!_state || _state.gameOver || _state.phase === 'auto_resolve' || _isSpectator) return false;
    if (_isDevMode) return true;
    const curPlayer = _state.players[_state.currentTurnIdx];
    return !!curPlayer && String(curPlayer.id) === _myId;
  }

  function _renderCardObject(card) {
    if (!card) return '';
    const colorCls = COLOR_CLS[card.color] || 'co-w';
    if (card.color === 'wild') {
      const hasTxt = card.value === 'wild4';
      const quad = `<span class="co-w-quad${hasTxt ? ' has-txt' : ''}" aria-hidden="true"><span style="background:#d1372c"></span><span style="background:#1c62b0"></span><span style="background:#edb41c"></span><span style="background:#1f7f4d"></span></span>`;
      const txt = hasTxt ? '<span class="n">+4</span>' : '';
      return `<span class="cd co ${colorCls}">${quad}${txt}</span>`;
    }
    const shape = COLOR_SHAPES[card.color] || '';
    return `<span class="cd co ${colorCls}"><i>${shape}</i><span class="n">${_esc(card.label)}</span></span>`;
  }

  function _renderCardBackInner(labelText) {
    return `
      <span class="oc-back-frame" aria-hidden="true">
        <svg class="oc-back-emblem" viewBox="0 0 36 36" fill="none">
          <path d="M18 4l11 14-11 14L7 18z" stroke="currentColor" stroke-width="1.8"/>
          <path d="M18 10v16M12 18h12" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>
          <circle cx="18" cy="18" r="3" fill="currentColor"/>
        </svg>
        ${labelText ? `<span class="oc-back-label">${_esc(labelText)}</span>` : ''}
      </span>
    `;
  }

  function _renderCenterDeck() {
    const wrap = _rootEl && _rootEl.querySelector('#oc-center-deck-wrap');
    if (!wrap || !_state) return;

    const showCenter = !_state.gameOver && _state.phase === 'draw_card';
    wrap.classList.toggle('hidden', !showCenter);
    if (!showCenter) {
      wrap.innerHTML = '';
      return;
    }

    const canIDraw = _isMyTurnNow() && !_pendingActionLock;
    const label = canIDraw ? '카드 뽑기' : '뽑기 대기';
    wrap.innerHTML = `
      <button type="button" class="oc-center-deck${canIDraw ? ' is-ready' : ''}" id="btn-oc-center-draw" ${canIDraw ? '' : 'disabled'} aria-label="${label}">
        ${_renderCardBackInner(label)}
      </button>
    `;
    const btn = wrap.querySelector('#btn-oc-center-draw');
    if (btn) btn.addEventListener('click', _onDrawCardClick);
  }

  function _playCenterCardFlipAndFly(card) {
    _clearCardAnim();
    if (!_rootEl || !card) return;
    const obEl = _rootEl.querySelector('.ob');
    const targetEl = _rootEl.querySelector('#oc-card-rail .dec .cd');
    if (!obEl || !targetEl) return;

    const obRect = obEl.getBoundingClientRect();
    const targetRect = targetEl.getBoundingClientRect();
    if (!obRect.width || !obRect.height || !targetRect.width || !targetRect.height) return;

    targetEl.classList.add('is-anim-target');

    const startW = Math.min(116, Math.max(76, Math.round(obRect.width * 0.2)));
    const startH = Math.round(startW * 7 / 5);
    const startCx = obRect.left + obRect.width / 2;
    const startCy = obRect.top + obRect.height / 2;
    const targetCx = targetRect.left + targetRect.width / 2;
    const targetCy = targetRect.top + targetRect.height / 2;
    const dx = targetCx - startCx;
    const dy = targetCy - startCy;
    const scale = targetRect.width / startW;

    const flyEl = document.createElement('div');
    flyEl.className = 'oc-flip-fly';
    flyEl.style.left = `${(startCx - startW / 2).toFixed(1)}px`;
    flyEl.style.top = `${(startCy - startH / 2).toFixed(1)}px`;
    flyEl.style.width = `${startW}px`;
    flyEl.style.height = `${startH}px`;
    flyEl.innerHTML = `
      <div class="oc-flip-inner">
        <div class="oc-flip-face oc-flip-back">${_renderCardBackInner('')}</div>
        <div class="oc-flip-face oc-flip-front">${_renderCardObject(card)}</div>
      </div>
    `;
    _rootEl.appendChild(flyEl);
    _cardAnimEl = flyEl;

    // 1단계: 체스판 정중앙에서 카드 뒤집기 (0~320ms)
    void flyEl.offsetWidth;
    flyEl.classList.add('is-flipped');

    // 2단계: 뒤집힌 앞면이 왼쪽 빈공간(.lg 카드 자리)으로 이동 (340~680ms)
    _cardAnimTimer1 = setTimeout(() => {
      if (_cardAnimEl !== flyEl) return;
      flyEl.classList.add('is-flying');
      flyEl.style.transform = `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0) scale(${scale.toFixed(4)})`;
    }, 340);

    // 3단계: 왼쪽 카드 자리 안착 완료
    _cardAnimTimer2 = setTimeout(() => {
      if (_cardAnimEl === flyEl) {
        flyEl.remove();
        _cardAnimEl = null;
      }
      targetEl.classList.remove('is-anim-target');
      targetEl.classList.add('is-landed');
      setTimeout(() => targetEl.classList.remove('is-landed'), 260);
    }, 700);
  }

  function _renderCardRail() {
    const rail = _rootEl && _rootEl.querySelector('#oc-card-rail');
    if (!rail || !_state) return;

    const isDrawPhase = _state.phase === 'draw_card';
    const canIDraw = isDrawPhase && _isMyTurnNow() && !_pendingActionLock;
    const card = (!isDrawPhase && _state.activeCardId) ? _state.allCardsMap[_state.activeCardId] : null;
    const capW = ((_state.capturedPieces && _state.capturedPieces.w) || []).filter(t => t === 'p').length;
    const capB = ((_state.capturedPieces && _state.capturedPieces.b) || []).filter(t => t === 'p').length;

    let cardHtml = '';
    let bigText = '';
    let subText = '';

    if (isDrawPhase) {
      cardHtml = `<div class="oc-card-slot" aria-hidden="true"><span>뽑힌 카드</span></div>`;
      bigText = canIDraw ? '카드 뽑기' : '뽑기 대기';
      subText = canIDraw ? '체스판 가운데 카드를 눌러 뽑아요' : '상대가 카드를 뽑고 있어요';
    } else if (card) {
      cardHtml = _renderCardObject(card);
      const cName = COLOR_NAMES[card.color] || '';
      if (_state.phase === 'move') {
        const w = COUNT_WORDS[_state.movesLeft] || String(_state.movesLeft);
        const totalW = COUNT_WORDS[_state.movesTotal] || String(_state.movesTotal);
        const numObj = (card.value === 1 || card.value === 3) ? '을' : '를';
        bigText = `${w} 번 남음`;
        subText = `${cName} ${card.value}${numObj} 뽑아 ${totalW} 번 움직여요`;
      } else if (_state.phase === 'wild_move') {
        bigText = '퀸 행마 1회';
        subText = '킹 빼고 내 말 하나를 퀸처럼 움직여요';
      } else if (_state.phase === 'revive_pawn') {
        bigText = `폰 ${_state.revivesLeft}개 부활`;
        subText = '내 진영 빈칸을 눌러 폰을 놓아 주세요';
      } else if (card.value === 'reverse') {
        bigText = '진영 교대!';
        subText = _state.reverseNotice || '백과 흑이 서로 바뀌었어요';
      } else if (card.value === 'skip') {
        bigText = '차례 넘어감';
        subText = `${cName} 건너뛰기 카드예요`;
      } else {
        bigText = '차례 종료';
        subText = _state.lastLog || '다음 차례로 넘어가요';
      }
    }

    rail.innerHTML = `
      <div class="dec">
        ${cardHtml}
        <div class="dec-copy">
          <strong>${_esc(bigText)}</strong>
          <span>${_esc(subText)}</span>
        </div>
      </div>
      <div class="oc-cap-summary">잡힌 폰 · 백 <strong>${capW}</strong> · 흑 <strong>${capB}</strong></div>
    `;
  }

  function _renderPlayers() {
    if (!_rootEl || !window.GachiStage || !_state) return;
    const myIdx = _getMyPlayerIdx();
    const oppIdx = 1 - myIdx;
    const myP = _state.players[myIdx] || { id: 'p0', name: '나' };
    const oppP = _state.players[oppIdx] || { id: 'p1', name: '상대' };
    const myC = _state.playerColors[myIdx] || 'w';
    const oppC = _state.playerColors[oppIdx] || 'b';
    const active = !_state.gameOver && _state.phase !== 'auto_resolve';

    const oppEl = _rootEl.querySelector('#oc-opp-seat');
    const meEl = _rootEl.querySelector('#oc-me-seat');
    if (oppEl) {
      oppEl.innerHTML = window.GachiStage.renderPlayerStrip({
        player: oppP,
        nameOverride: oppP.name,
        subText: oppC === 'w' ? '백' : '흑',
        bigHtml: _formatClock(_state.playerTimes[oppIdx]),
        isTurn: active && _state.currentTurnIdx === oppIdx
      });
    }
    if (meEl) {
      meEl.innerHTML = window.GachiStage.renderPlayerStrip({
        player: myP,
        nameOverride: myP.name,
        subText: myC === 'w' ? '백' : '흑',
        bigHtml: _formatClock(_state.playerTimes[myIdx]),
        isTurn: active && _state.currentTurnIdx === myIdx
      });
    }
  }

  function _renderBoard() {
    if (!_boardLayer || !_state) return;
    const perspective = _getPerspectiveColor();
    const ranks = perspective === 'w' ? [...RANKS].reverse() : RANKS;
    const files = perspective === 'w' ? FILES : [...FILES].reverse();

    const myTurn = _isMyTurnNow();
    const turnColor = _state.playerColors[_state.currentTurnIdx];
    const isReviveMode = (_state.phase === 'revive_pawn') && myTurn && !_pendingActionLock;
    const reviveHalfSet = isReviveMode ? new Set(_getEmptyHalfSquares(_state.board, turnColor)) : null;

    const squares = [];
    const highlights = [];
    const coords = [];
    const pieces = [];
    const markers = [];

    for (let vr = 0; vr < 8; vr++) {
      for (let vc = 0; vc < 8; vc++) {
        const file = files[vc];
        const rank = ranks[vr];
        const sq = file + rank;
        const pos = _squareToPos(sq);
        const x = vc * SQ;
        const y = vr * SQ;
        const isDark = (FILES.indexOf(file) + RANKS.indexOf(rank)) % 2 === 0;
        const fill = isDark ? '#84739a' : '#ece8ee';

        squares.push(`<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${SQ.toFixed(1)}" height="${SQ.toFixed(1)}" fill="${fill}"/>`);

        if (_state.lastMove && (_state.lastMove.from === sq || _state.lastMove.to === sq)) {
          highlights.push(`<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${SQ.toFixed(1)}" height="${SQ.toFixed(1)}" fill="#e3b93c" opacity=".55"/>`);
        }
        if (_selectedSquare === sq) {
          highlights.push(`<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${SQ.toFixed(1)}" height="${SQ.toFixed(1)}" fill="#16181b" opacity=".3"/>`);
        }

        if (vc === 0) {
          const coordFill = isDark ? '#ece8ee' : '#56476a';
          coords.push(`<text x="7" y="${(y + 20).toFixed(1)}" fill="${coordFill}">${rank}</text>`);
        }
        if (vr === 7) {
          const coordFill = isDark ? '#ece8ee' : '#56476a';
          coords.push(`<text x="${(x + SQ - 7).toFixed(1)}" y="${(VIEW_SIZE - 8).toFixed(1)}" text-anchor="end" fill="${coordFill}">${file}</text>`);
        }

        const piece = _state.board[pos.r][pos.c];
        if (piece) {
          pieces.push(`<use href="#po-${piece.color}${piece.type}" x="${(x + 5).toFixed(1)}" y="${(y + 4).toFixed(1)}" width="82.5" height="82.5"/>`);
        }

        const cx = (x + SQ / 2).toFixed(2);
        const cy = (y + SQ / 2).toFixed(2);
        if (reviveHalfSet && reviveHalfSet.has(sq)) {
          markers.push(`<circle cx="${cx}" cy="${cy}" r="22" fill="none" stroke="#16181b" stroke-width="3.5" stroke-dasharray="7 5" opacity=".75"/>`);
          markers.push(`<path d="M${(Number(cx) - 9).toFixed(1)} ${cy}H${(Number(cx) + 9).toFixed(1)}M${cx} ${(Number(cy) - 9).toFixed(1)}V${(Number(cy) + 9).toFixed(1)}" stroke="#16181b" stroke-width="3.5" stroke-linecap="round"/>`);
        }

        const moveTarget = _validMoves.find(m => m.to === sq);
        if (moveTarget) {
          if (moveTarget.captured) {
            markers.push(`<circle cx="${cx}" cy="${cy}" r="39" fill="none" stroke="#16181b" stroke-width="5" stroke-dasharray="10 7" opacity=".72"/>`);
          } else {
            markers.push(`<circle cx="${cx}" cy="${cy}" r="14" fill="#16181b" opacity=".42"/>`);
          }
        }
      }
    }

    _boardLayer.innerHTML = squares.join('') + highlights.join('') + coords.join('') + pieces.join('') + markers.join('');
  }

  function _renderActionPrompt() {
    if (!_rootEl || !_state) return;
    const deckEl = _rootEl.querySelector('#oc-deck-count');
    const titleEl = _rootEl.querySelector('#oc-prompt-title');
    const subEl = _rootEl.querySelector('#oc-prompt-sub');
    const drawGoBtn = _rootEl.querySelector('#btn-oc-draw-go');

    if (deckEl) deckEl.textContent = `남은 카드 ${(_state.deck || []).length}장`;

    const isDrawPhase = _state.phase === 'draw_card';
    const canIDraw = isDrawPhase && _isMyTurnNow() && !_pendingActionLock;
    if (drawGoBtn) drawGoBtn.classList.toggle('hidden', !canIDraw);
    if (!titleEl || !subEl) return;

    const curPlayer = _state.players[_state.currentTurnIdx];
    const turnName = curPlayer ? curPlayer.name : '상대';

    if (_state.gameOver) {
      titleEl.textContent = '대국이 끝났어요';
      subEl.textContent = _state.endReason || '결과를 확인해 주세요.';
      return;
    }
    if (_isSpectator && !_isDevMode) {
      titleEl.textContent = `${turnName}님 차례예요`;
      subEl.textContent = '관전하고 있어요.';
      return;
    }
    if (!_isMyTurnNow()) {
      titleEl.textContent = `${turnName}님 차례예요`;
      subEl.textContent = isDrawPhase ? '상대가 카드를 뽑고 있어요.' : '상대가 말을 고르고 있어요.';
      return;
    }
    if (isDrawPhase) {
      titleEl.textContent = '카드를 뽑아 주세요';
      subEl.textContent = '체스판 가운데 카드를 눌러 이번 차례를 정해요.';
      return;
    }
    if (_state.phase === 'revive_pawn') {
      titleEl.textContent = `잡힌 폰 ${_state.revivesLeft}개를 놓아 주세요`;
      subEl.textContent = '+ 표시가 된 내 진영 빈칸을 누르세요.';
      return;
    }
    if (_selectedSquare) {
      const pos = _squareToPos(_selectedSquare);
      const selP = pos ? _state.board[pos.r][pos.c] : null;
      const pName = selP ? (PIECE_NAMES[selP.type] || '말') : '말';
      const particle = (selP && selP.type === 'n') ? '를' : '을';
      titleEl.textContent = `${pName}${particle} 옮기세요`;
      subEl.textContent = (_state.phase === 'wild_move' && selP && selP.type === 'k')
        ? '킹은 한 칸만 갈 수 있어요. 다른 말은 퀸처럼 움직여요.'
        : '상대 킹을 직접 잡으면 이겨요.';
      return;
    }
    if (_state.phase === 'wild_move') {
      titleEl.textContent = '퀸처럼 움직일 말을 고르세요';
      subEl.textContent = '킹을 뺀 내 말 하나를 퀸처럼 움직일 수 있어요.';
      return;
    }
    titleEl.textContent = '움직일 말을 고르세요';
    subEl.textContent = '상대 킹을 직접 잡으면 이겨요.';
  }

  function _syncAndRender() {
    if (!_container || !_state) return;

    const isNewEv = (_state.eventSeq || 0) > _playedEventSeq;
    const activeEv = isNewEv ? _state.lastEvent : null;

    if (activeEv && ['card_reverse', 'card_draw', 'card_skip', 'card_empty_revive'].includes(activeEv.type)) {
      _selectedSquare = null;
      _validMoves = [];
      _pendingPromotion = null;
      const modal = _rootEl && _rootEl.querySelector('#oc-promotion-modal');
      if (modal) modal.classList.add('hidden');
    }

    _renderPlayers();
    _renderBoard();
    _renderCenterDeck();
    _renderCardRail();
    _renderActionPrompt();

    if (activeEv && ['card_draw', 'card_skip', 'card_reverse', 'card_empty_revive'].includes(activeEv.type)) {
      const drawnCard = _state.activeCardId ? _state.allCardsMap[_state.activeCardId] : null;
      if (drawnCard) _playCenterCardFlipAndFly(drawnCard);
    } else if (_state.phase === 'draw_card') {
      _clearCardAnim();
    }

    if (activeEv) _playSyncedSfx(activeEv);

    const curPlayer = _state.players[_state.currentTurnIdx];
    const sfx = _sfx();
    if (!_state.gameOver && _state.phase !== 'auto_resolve' && curPlayer) {
      const turnKey = `${_state.eventSeq}:${curPlayer.id}:${_state.phase}`;
      if (turnKey !== _lastNotifiedTurnKey) {
        _lastNotifiedTurnKey = turnKey;
        if ((_isDevMode || String(curPlayer.id) === _myId) && sfx && typeof sfx.playTurnNotify === 'function') {
          clearTimeout(_turnChimeTimer);
          _turnChimeTimer = setTimeout(() => {
            const s = _sfx();
            if (_state && !_state.gameOver && s && typeof s.playTurnNotify === 'function') s.playTurnNotify();
          }, 160);
        }
      }
    }

    if (window.App && typeof window.App.updateInGameTurn === 'function' && curPlayer) {
      window.App.updateInGameTurn(curPlayer.id);
    }

    if ((_state.eventSeq || 0) > _playedEventSeq) {
      _playedEventSeq = _state.eventSeq;
    }

    if (_isHost && !_isDevMode && typeof P2P !== 'undefined' && typeof P2P.send === 'function') {
      P2P.send({ type: 'onechess_sync', state: _state });
    }
  }

  function _playSyncedSfx(ev) {
    const sfx = _sfx();
    if (!ev || !sfx) return;
    const playMove = (captured) => {
      if (typeof sfx.play === 'function') sfx.play(captured ? 'chess.take' : 'chess.move');
      else if (captured && sfx.playApplePop) sfx.playApplePop();
      else if (sfx.playStone) sfx.playStone();
    };
    const playSpecial = () => {
      if (typeof sfx.play === 'function') sfx.play('chess.special');
      else if (sfx.playPieceStack) sfx.playPieceStack();
    };
    if (ev.type === 'turn_wait_draw') {
      if (ev.prevMoved) playMove(ev.prevCaptured);
      else if (ev.prevRevived) playSpecial();
    } else if (['card_draw', 'card_skip', 'card_reverse', 'card_empty_revive'].includes(ev.type)) {
      if (typeof sfx.play === 'function' && ev.type !== 'card_draw') sfx.play('chess.special');
      else if (typeof sfx.playCardPlay === 'function') sfx.playCardPlay(ev.cardValue || '');
      else if (typeof sfx.playCardDraw === 'function') sfx.playCardDraw(1);
    } else if (ev.type === 'piece_move') {
      playMove(ev.captured);
    } else if (ev.type === 'pawn_revive') {
      playSpecial();
    } else if (ev.type === 'gameover') {
      const winner = _state.players[_state.winnerIdx];
      const iWon = _isDevMode ? (_state.winnerIdx === 0) : (!_isSpectator && !!winner && String(winner.id) === _myId);
      if (iWon && sfx.playWin) sfx.playWin();
      else if (!iWon && sfx.playLose) sfx.playLose();
    }
  }

  function _onDrawCardClick() {
    if (!_state || _state.gameOver || _pendingActionLock || !_isMyTurnNow() || _state.phase !== 'draw_card') return;
    const sfx = _sfx();
    if (sfx && typeof sfx.playCardSelect === 'function') sfx.playCardSelect();
    const actorIdx = _state.currentTurnIdx;
    const actorId = _state.players[actorIdx] ? _state.players[actorIdx].id : _myId;
    _dispatchAction({ action: 'draw_card' }, actorId);
  }

  function _handleBoardClick(e) {
    if (!_state || _state.gameOver || _pendingActionLock || !_isMyTurnNow() || !_svgEl) return;
    const rect = _svgEl.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const visCol = Math.floor(((e.clientX - rect.left) / rect.width) * 8);
    const visRow = Math.floor(((e.clientY - rect.top) / rect.height) * 8);
    if (visCol < 0 || visCol > 7 || visRow < 0 || visRow > 7) return;

    const perspective = _getPerspectiveColor();
    const files = perspective === 'w' ? FILES : [...FILES].reverse();
    const ranks = perspective === 'w' ? [...RANKS].reverse() : RANKS;
    _handleSquareClick(files[visCol] + ranks[visRow]);
  }

  function _handleSquareClick(square) {
    if (!_state || _state.gameOver || _pendingActionLock || !_isMyTurnNow()) return;

    if (_state.phase === 'draw_card') {
      const sfx = _sfx();
      if (sfx && typeof sfx.playTileInvalid === 'function') sfx.playTileInvalid();
      return;
    }

    const turnIdx = _state.currentTurnIdx;
    const turnColor = _state.playerColors[turnIdx];
    const turnPlayerId = _state.players[turnIdx] ? _state.players[turnIdx].id : _myId;
    const pos = _squareToPos(square);
    if (!pos) return;

    if (_state.phase === 'revive_pawn') {
      const validHalf = turnColor === 'w' ? (pos.r >= 0 && pos.r <= 3) : (pos.r >= 4 && pos.r <= 7);
      if (validHalf && !_state.board[pos.r][pos.c]) {
        _dispatchAction({ action: 'place_pawn', square }, turnPlayerId);
      } else {
        const sfx = _sfx();
        if (sfx && typeof sfx.playTileInvalid === 'function') sfx.playTileInvalid();
      }
      return;
    }

    if (_state.phase !== 'move' && _state.phase !== 'wild_move') return;
    const isWildMode = _state.phase === 'wild_move';

    if (_selectedSquare) {
      const targetMove = _validMoves.find(m => m.to === square);
      if (targetMove) {
        if (targetMove.promotion && targetMove.captured !== 'k') {
          _pendingPromotion = { from: _selectedSquare, to: square, actorId: turnPlayerId, color: turnColor };
          _showPromotionModal(turnColor);
          return;
        }
        const fromSq = _selectedSquare;
        _selectedSquare = null;
        _validMoves = [];
        _dispatchAction({ action: 'move', from: fromSq, to: square, promotion: 'q' }, turnPlayerId);
        return;
      }
    }

    const piece = _state.board[pos.r][pos.c];
    if (piece && piece.color === turnColor) {
      if (_selectedSquare === square) {
        _selectedSquare = null;
        _validMoves = [];
      } else {
        _selectedSquare = square;
        _validMoves = _getPieceLegalMoves(_state.board, pos.r, pos.c, _state.enPassantTarget, isWildMode);
        const sfx = _sfx();
        if (sfx && typeof sfx.playCardSelect === 'function') sfx.playCardSelect();
      }
      _renderBoard();
      _renderActionPrompt();
      return;
    }

    _selectedSquare = null;
    _validMoves = [];
    _renderBoard();
    _renderActionPrompt();
  }

  function _showPromotionModal(color) {
    const modal = _rootEl && _rootEl.querySelector('#oc-promotion-modal');
    if (!modal) return;
    ['q', 'r', 'b', 'n'].forEach(p => {
      const el = modal.querySelector(`#oc-promo-${p}`);
      if (el) el.innerHTML = `<svg viewBox="0 0 45 45" aria-hidden="true"><use href="#po-${color}${p}"/></svg>`;
    });
    modal.classList.remove('hidden');
  }

  function _selectPromotion(pieceType) {
    const modal = _rootEl && _rootEl.querySelector('#oc-promotion-modal');
    if (modal) modal.classList.add('hidden');
    if (!_pendingPromotion || !_state || _state.gameOver) {
      _pendingPromotion = null;
      return;
    }
    const { from, to, actorId } = _pendingPromotion;
    _pendingPromotion = null;
    _selectedSquare = null;
    _validMoves = [];
    _dispatchAction({ action: 'move', from, to, promotion: pieceType }, actorId);
  }

  function _dispatchAction(payload, actorIdOverride = null) {
    if (_isHost) {
      const actorId = actorIdOverride || (_isDevMode ? (_state.players[_state.currentTurnIdx]?.id || _myId) : _myId);
      _handleAction(payload, actorId);
    } else if (typeof P2P !== 'undefined' && typeof P2P.send === 'function') {
      _pendingActionLock = true;
      P2P.send({ type: 'onechess_action', playerId: _myId, payload });
    }
  }

  function _onP2PMessage(data, senderId) {
    if (!data || typeof data !== 'object') return;
    if (data.type === 'onechess_request_sync') {
      if (_isHost && senderId) sendSnapshotTo(senderId);
    } else if (data.type === 'onechess_action') {
      if (_isHost && data.payload) {
        const verifiedActor = (senderId && senderId !== 'host') ? senderId : data.playerId;
        _handleAction(data.payload, verifiedActor);
      }
    } else if (data.type === 'onechess_sync') {
      if (!_isHost && data.state) {
        _state = data.state;
        _pendingActionLock = false;
        _syncAndRender();
        if (_state.gameOver) {
          _stopTimers();
          _scheduleGameOverCallback();
        } else if (_state.phase !== 'auto_resolve') {
          _startClockLoop();
        } else {
          clearInterval(_clockInterval);
          _clockInterval = null;
        }
      }
    }
  }

  function sendSnapshotTo(targetPeerId) {
    if (!_isHost || !_state) return;
    if (typeof P2P !== 'undefined' && typeof P2P.send === 'function') {
      P2P.send({ type: 'onechess_sync', state: _state }, targetPeerId);
    }
  }

  function removePlayer(playerId) {
    if (!_state || _state.gameOver) return;
    const idx = _state.players.findIndex(p => String(p.id) === String(playerId));
    if (idx === -1) return;
    if (_isHost) {
      const leaver = _state.players[idx];
      _finishGame(1 - idx, `${leaver ? leaver.name : '상대방'}님이 나가서 승리했어요!`);
    }
  }

  function getPlayerColor(playerIdx) {
    if (_state && Array.isArray(_state.playerColors) && _state.playerColors[playerIdx]) {
      return _state.playerColors[playerIdx];
    }
    return playerIdx === 0 ? 'w' : 'b';
  }

  return {
    init,
    destroy,
    sendSnapshotTo,
    removePlayer,
    getPlayerColor
  };
})();
if (typeof window !== 'undefined') window.OneChessGame = OneChessGame;
