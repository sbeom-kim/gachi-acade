/**
 * onechess.js - 원 체스 (One Chess: Chess × ColorOne 변형 2인 실시간 P2P 게임)
 * - chess.js의 정밀 벡터 SVG 체스 기물·8x8 보드·좌표·8분 체스 시계·승급 UI와
 *   colorone.js의 카드 디자인·72장 우노 덱·효과음·애니메이션을 재활용한 하이브리드 게임
 */
const OneChessGame = (() => {
  'use strict';

  const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
  const RANKS = ['1', '2', '3', '4', '5', '6', '7', '8'];
  const TOTAL_PLAYER_TIME = 480; // 각자 8분 (480초)
  const AUTO_RESOLVE_MS = 1350;  // 스킵 / 리버스 / 부활 불가 시 카드 선언 확인 대기 시간

  const COLORS = ['red', 'yellow', 'green', 'blue'];
  const COLOR_NAMES = {
    red: '빨강',
    yellow: '노랑',
    green: '초록',
    blue: '파랑',
    wild: '와일드'
  };

  // 체스 기물 정밀 벡터 SVG 세트 (chess.js 재활용)
  const PIECE_SVGS = {
    w: {
      k: `<svg viewBox="0 0 45 45" class="svg-piece"><g fill="none" fill-rule="evenodd" stroke="#000" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M22.5 11.63V6M20 8h5" stroke-linejoin="miter"/><path d="M22.5 25s4.5-7.5 3-10.5c0 0-1-2.5-3-2.5s-3 2.5-3 2.5c-1.5 3 3 10.5 3 10.5" fill="#fff" stroke-linecap="butt"/><path d="M11.5 37c5.5 3.5 15.5 3.5 21 0v-7s9-4.5 6-10.5c-4-6.5-13.5-3.5-16 4V27v-3.5c-2.5-7.5-12-10.5-16-4-3 6 6 10.5 6 10.5v7z" fill="#fff"/><path d="M11.5 30c5.5-3 15.5-3 21 0m-21 3.5c5.5-3 15.5-3 21 0m-21 3.5c5.5-3 15.5-3 21 0"/></g></svg>`,
      q: `<svg viewBox="0 0 45 45" class="svg-piece"><g fill="#fff" fill-rule="evenodd" stroke="#000" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M8 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0zm16.5-4.5a2 2 0 1 1-4 0 2 2 0 1 1 4 0zM41 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0zM16 8.5a2 2 0 1 1-4 0 2 2 0 1 1 4 0zm17 0a2 2 0 1 1-4 0 2 2 0 1 1 4 0z"/><path d="M9 26c8.5-1.5 21-1.5 27 0l2-12-7 11V11l-5.5 13.5-3-15-3 15-5.5-13.5V25L7 14l2 12z" stroke-linecap="butt"/><path d="M9 26c0 2 1.5 2 2.5 4 1 1.5 1 1 .5 3.5-1.5 1-1.5 2.5-1.5 2.5-1.5 1.5.5 2.5.5 2.5 6.5 1 16.5 1 23 0 0 0 2-1 .5-2.5 0 0 0-1.5-1.5-2.5-.5-2.5-.5-2 .5-3.5 1-2 2.5-2 2.5-4-8.5-1.5-18.5-1.5-27 0z"/><path d="M11 38.5a35 35 1 0 0 23 0" fill="none"/><path d="M11 29a35 35 1 0 1 23 0M12.5 31.5h20M11.5 34.5a35 35 1 0 0 22 0M10.5 37.5a35 35 1 0 0 24 0" fill="none"/></g></svg>`,
      r: `<svg viewBox="0 0 45 45" class="svg-piece"><g fill="#fff" fill-rule="evenodd" stroke="#000" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M9 39h27v-3H9v3zm3-3v-4.5h21V36H12zm2.5-4.5l1.5-13.5h13l1.5 13.5h-16zM11 14h23l-2-6H13l-2 6z" stroke-linecap="butt"/><path d="M12 18h21M14 29.5h17M14 14v-4m4.5 4v-4m4.5 4v-4m4.5 4v-4m4.5 4v-4" fill="none"/></g></svg>`,
      b: `<svg viewBox="0 0 45 45" class="svg-piece"><g fill="none" fill-rule="evenodd" stroke="#000" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><g fill="#fff" stroke-linecap="butt"><path d="M9 36c3.39-.97 10.11.43 13.5-2 3.39 2.43 10.11 1.03 13.5 2 0 0 1.65.54 3 2-.68.97-1.65.99-3 .5-3.39-.97-10.11.46-13.5-1-3.39 1.46-10.11.03-13.5 1-1.354.49-2.323.47-3-.5 1.354-1.94 3-2 3-2zM15 32c2.5 2.5 12.5 2.5 15 0 .5-1.5 0-2 0-2 0-2.5-2.5-4-2.5-4 5.5-1.5 6-11.5-5-15.5-11 4-10.5 14-5 15.5 0 0-2.5 1.5-2.5 4 0 0-.5.5 0 2z"/><path d="M25 8a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0z"/></g><path d="M17.5 26h10M15 30h15m-7.5-14.5v5M20 18h5" stroke-linejoin="miter"/></g></svg>`,
      n: `<svg viewBox="0 0 45 45" class="svg-piece"><g fill="none" fill-rule="evenodd" stroke="#000" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M22 10c10.5 1 16.5 8 16 29H15c0-9 10-6.5 8-21" fill="#fff"/><path d="M24 18c.38 2.91-5.55 7.37-8 9-3 2-2.82 4.34-5 4-1.042-.94 1.41-3.04 0-3-1 0 .19 1.23-1 2-1 0-4.003 1-4-4 0-2 6-12 6-12s1.89-1.9 2-3.5c-.73-.994-.5-2-.5-3 1-1 3 2.5 3 2.5h2s.78-1.992 2.5-3c1 0 1 3 1 3" fill="#fff"/><path d="M9.5 25.5a.5.5 0 1 1-1 0 .5.5 0 1 1 1 0zm5.5-10.5a.5.5 0 1 1-1 0 .5.5 0 1 1 1 0z" fill="#000"/></g></svg>`,
      p: `<svg viewBox="0 0 45 45" class="svg-piece"><path d="M22.5 9c-2.21 0-4 1.79-4 4 0 .89.29 1.71.78 2.38C17.33 16.5 16 18.59 16 21c0 2.03.94 3.84 2.41 5.03-3 1.06-7.41 5.55-7.41 13.47h23c0-7.92-4.41-12.41-7.41-13.47 1.47-1.19 2.41-3 2.41-5.03 0-2.41-1.33-4.5-3.28-5.62.49-.67.78-1.49.78-2.38 0-2.21-1.79-4-4-4z" fill="#fff" stroke="#000" stroke-width="1.5" stroke-linecap="round"/></svg>`
    },
    b: {
      k: `<svg viewBox="0 0 45 45" class="svg-piece"><g fill="none" fill-rule="evenodd" stroke="#000" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M22.5 11.63V6M20 8h5" stroke-linejoin="miter"/><path d="M22.5 25s4.5-7.5 3-10.5c0 0-1-2.5-3-2.5s-3 2.5-3 2.5c-1.5 3 3 10.5 3 10.5" fill="#1a1a1a" stroke-linecap="butt"/><path d="M11.5 37c5.5 3.5 15.5 3.5 21 0v-7s9-4.5 6-10.5c-4-6.5-13.5-3.5-16 4V27v-3.5c-2.5-7.5-12-10.5-16-4-3 6 6 10.5 6 10.5v7z" fill="#1a1a1a"/><path d="M11.5 30c5.5-3 15.5-3 21 0m-21 3.5c5.5-3 15.5-3 21 0m-21 3.5c5.5-3 15.5-3 21 0" stroke="#fff"/></g></svg>`,
      q: `<svg viewBox="0 0 45 45" class="svg-piece"><g fill="#1a1a1a" fill-rule="evenodd" stroke="#000" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M8 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0zm16.5-4.5a2 2 0 1 1-4 0 2 2 0 1 1 4 0zM41 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0zM16 8.5a2 2 0 1 1-4 0 2 2 0 1 1 4 0zm17 0a2 2 0 1 1-4 0 2 2 0 1 1 4 0z"/><path d="M9 26c8.5-1.5 21-1.5 27 0l2-12-7 11V11l-5.5 13.5-3-15-3 15-5.5-13.5V25L7 14l2 12z" stroke-linecap="butt"/><path d="M9 26c0 2 1.5 2 2.5 4 1 1.5 1 1 .5 3.5-1.5 1-1.5 2.5-1.5 2.5-1.5 1.5.5 2.5.5 2.5 6.5 1 16.5 1 23 0 0 0 2-1 .5-2.5 0 0 0-1.5-1.5-2.5-.5-2.5-.5-2 .5-3.5 1-2 2.5-2 2.5-4-8.5-1.5-18.5-1.5-27 0z"/><path d="M11 38.5a35 35 1 0 0 23 0" fill="none" stroke="#fff"/><path d="M11 29a35 35 1 0 1 23 0M12.5 31.5h20M11.5 34.5a35 35 1 0 0 22 0M10.5 37.5a35 35 1 0 0 24 0" fill="none" stroke="#fff"/></g></svg>`,
      r: `<svg viewBox="0 0 45 45" class="svg-piece"><g fill="#1a1a1a" fill-rule="evenodd" stroke="#000" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M9 39h27v-3H9v3zm3-3v-4.5h21V36H12zm2.5-4.5l1.5-13.5h13l1.5 13.5h-16zM11 14h23l-2-6H13l-2 6z" stroke-linecap="butt"/><path d="M12 18h21M14 29.5h17M14 14v-4m4.5 4v-4m4.5 4v-4m4.5 4v-4m4.5 4v-4" fill="none" stroke="#fff"/></g></svg>`,
      b: `<svg viewBox="0 0 45 45" class="svg-piece"><g fill="none" fill-rule="evenodd" stroke="#000" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><g fill="#1a1a1a" stroke-linecap="butt"><path d="M9 36c3.39-.97 10.11.43 13.5-2 3.39 2.43 10.11 1.03 13.5 2 0 0 1.65.54 3 2-.68.97-1.65.99-3 .5-3.39-.97-10.11.46-13.5-1-3.39 1.46-10.11.03-13.5 1-1.354.49-2.323.47-3-.5 1.354-1.94 3-2 3-2zM15 32c2.5 2.5 12.5 2.5 15 0 .5-1.5 0-2 0-2 0-2.5-2.5-4-2.5-4 5.5-1.5 6-11.5-5-15.5-11 4-10.5 14-5 15.5 0 0-2.5 1.5-2.5 4 0 0-.5.5 0 2z"/><path d="M25 8a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0z"/></g><path d="M17.5 26h10M15 30h15m-7.5-14.5v5M20 18h5" stroke="#fff" stroke-linejoin="miter"/></g></svg>`,
      n: `<svg viewBox="0 0 45 45" class="svg-piece"><g fill="none" fill-rule="evenodd" stroke="#000" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M22 10c10.5 1 16.5 8 16 29H15c0-9 10-6.5 8-21" fill="#1a1a1a"/><path d="M24 18c.38 2.91-5.55 7.37-8 9-3 2-2.82 4.34-5 4-1.042-.94 1.41-3.04 0-3-1 0 .19 1.23-1 2-1 0-4.003 1-4-4 0-2 6-12 6-12s1.89-1.9 2-3.5c-.73-.994-.5-2-.5-3 1-1 3 2.5 3 2.5h2s.78-1.992 2.5-3c1 0 1 3 1 3" fill="#1a1a1a"/><path d="M9.5 25.5a.5.5 0 1 1-1 0 .5.5 0 1 1 1 0zm5.5-10.5a.5.5 0 1 1-1 0 .5.5 0 1 1 1 0z" fill="#fff"/></g></svg>`,
      p: `<svg viewBox="0 0 45 45" class="svg-piece"><path d="M22.5 9c-2.21 0-4 1.79-4 4 0 .89.29 1.71.78 2.38C17.33 16.5 16 18.59 16 21c0 2.03.94 3.84 2.41 5.03-3 1.06-7.41 5.55-7.41 13.47h23c0-7.92-4.41-12.41-7.41-13.47 1.47-1.19 2.41-3 2.41-5.03 0-2.41-1.33-4.5-3.28-5.62.49-.67.78-1.49.78-2.38 0-2.21-1.79-4-4-4z" fill="#1a1a1a" stroke="#000" stroke-width="1.5" stroke-linecap="round"/></svg>`
    }
  };

  const PIECE_NAMES = {
    k: '킹',
    q: '퀸',
    r: '룩',
    b: '비숍',
    n: '나이트',
    p: '폰'
  };

  let _container = null;
  let _onResult = null;
  let _context = null;
  let _myId = 'host';
  let _isHost = false;
  let _isDevMode = false;
  let _isSpectator = false;

  let _state = null;

  // 로컬 UI 인터랙션 상태
  let _selectedSquare = null;
  let _validMoves = [];
  let _pendingPromotion = null; // { from, to }
  let _pendingActionLock = false;
  let _playedEventSeq = 0;
  let _endResultScheduled = false;

  // 타이머 / 자동 해소 핸들
  let _clockInterval = null;
  let _lastClockTickMs = 0;
  let _autoResolveTimer = null;
  let _endTimer = null;
  let _turnChimeTimer = null;
  let _lastNotifiedTurnKey = '';

  /* ═══════════════════════════════════════════════════════════════════
     1. 원 체스 72장 우노 덱 생성 & 셔플
     ═══════════════════════════════════════════════════════════════════ */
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

  /* ═══════════════════════════════════════════════════════════════════
     2. 원 체스 커스텀 보드 엔진 (체크/체크메이트 없음 · 킹 포획 시 즉시 승리)
     ═══════════════════════════════════════════════════════════════════ */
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

  function _inBounds(r, c) {
    return r >= 0 && r < 8 && c >= 0 && c < 8;
  }

  function _posToSquare(r, c) {
    return FILES[c] + RANKS[r];
  }

  function _squareToPos(square) {
    if (!square || square.length < 2) return null;
    const c = FILES.indexOf(square[0]);
    const r = RANKS.indexOf(square[1]);
    if (c === -1 || r === -1) return null;
    return { r, c };
  }

  function _getQueenRaysMoves(board, fromR, fromC, color, pieceType) {
    const moves = [];
    const dirs = [
      [1, 0], [-1, 0], [0, 1], [0, -1],
      [1, 1], [1, -1], [-1, 1], [-1, -1]
    ];
    const fromSq = _posToSquare(fromR, fromC);
    const promoRank = (color === 'w') ? 7 : 0;

    dirs.forEach(([dr, dc]) => {
      let nr = fromR + dr;
      let nc = fromC + dc;
      while (_inBounds(nr, nc)) {
        const target = board[nr][nc];
        const toSq = _posToSquare(nr, nc);
        const isPromo = (pieceType === 'p' && nr === promoRank);
        if (!target) {
          moves.push({
            from: fromSq,
            to: toSq,
            fromR, fromC, toR: nr, toC: nc,
            captured: null,
            promotion: isPromo,
            isWildMove: true
          });
        } else {
          if (target.color !== color) {
            moves.push({
              from: fromSq,
              to: toSq,
              fromR, fromC, toR: nr, toC: nc,
              captured: target.type,
              promotion: isPromo && target.type !== 'k',
              isWildMove: true
            });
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

    // 와일드(Wild): 킹을 제외한 내 기물은 퀸과 동일한 직선·대각선 이동
    if (isWildMode && piece.type !== 'k') {
      return _getQueenRaysMoves(board, fromR, fromC, color, piece.type);
    }

    const moves = [];
    const promoRank = (color === 'w') ? 7 : 0;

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
      const dir = (color === 'w') ? 1 : -1;
      const startRank = (color === 'w') ? 1 : 6;
      const oneR = fromR + dir;

      if (_inBounds(oneR, fromC) && !board[oneR][fromC]) {
        moves.push({
          from: fromSq,
          to: _posToSquare(oneR, fromC),
          fromR, fromC, toR: oneR, toC: fromC,
          captured: null,
          promotion: (oneR === promoRank)
        });
        const twoR = fromR + dir * 2;
        if (fromR === startRank && _inBounds(twoR, fromC) && !board[twoR][fromC]) {
          moves.push({
            from: fromSq,
            to: _posToSquare(twoR, fromC),
            fromR, fromC, toR: twoR, toC: fromC,
            captured: null,
            isDoublePawnPush: true
          });
        }
      }

      [-1, 1].forEach(dc => {
        const capC = fromC + dc;
        if (!_inBounds(oneR, capC)) return;
        const target = board[oneR][capC];
        if (target && target.color !== color) {
          moves.push({
            from: fromSq,
            to: _posToSquare(oneR, capC),
            fromR, fromC, toR: oneR, toC: capC,
            captured: target.type,
            promotion: (oneR === promoRank) && target.type !== 'k'
          });
        } else if (
          !target &&
          enPassantTarget &&
          enPassantTarget.r === oneR &&
          enPassantTarget.c === capC &&
          enPassantTarget.color !== color
        ) {
          moves.push({
            from: fromSq,
            to: _posToSquare(oneR, capC),
            fromR, fromC, toR: oneR, toC: capC,
            captured: 'p',
            isEnPassant: true
          });
        }
      });
      return moves;
    }

    if (piece.type === 'n') {
      const jumps = [[-2, -1], [-2, 1], [-1, -2], [-1, 2], [1, -2], [1, 2], [2, -1], [2, 1]];
      jumps.forEach(([dr, dc]) => {
        const nr = fromR + dr;
        const nc = fromC + dc;
        if (!_inBounds(nr, nc)) return;
        const target = board[nr][nc];
        if (!target || target.color !== color) {
          moves.push({
            from: fromSq,
            to: _posToSquare(nr, nc),
            fromR, fromC, toR: nr, toC: nc,
            captured: target ? target.type : null
          });
        }
      });
      return moves;
    }

    if (piece.type === 'b') {
      addSlide([[1, 1], [1, -1], [-1, 1], [-1, -1]]);
      return moves;
    }

    if (piece.type === 'r') {
      addSlide([[1, 0], [-1, 0], [0, 1], [0, -1]]);
      return moves;
    }

    if (piece.type === 'q') {
      addSlide([[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]);
      return moves;
    }

    if (piece.type === 'k') {
      for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) {
          if (dr === 0 && dc === 0) continue;
          const nr = fromR + dr;
          const nc = fromC + dc;
          if (!_inBounds(nr, nc)) continue;
          const target = board[nr][nc];
          if (!target || target.color !== color) {
            moves.push({
              from: fromSq,
              to: _posToSquare(nr, nc),
              fromR, fromC, toR: nr, toC: nc,
              captured: target ? target.type : null
            });
          }
        }
      }

      // 캐슬링 (체크 제한 없음 · 와일드 턴에도 기본 킹 행마로 캐슬링은 제외하고 일반 1칸만, 숫자 턴에서 허용)
      const homeRank = (color === 'w') ? 0 : 7;
      if (!isWildMode && !piece.hasMoved && fromR === homeRank && fromC === 4) {
        const kRook = board[homeRank][7];
        if (kRook && kRook.color === color && kRook.type === 'r' && !kRook.hasMoved && !board[homeRank][5] && !board[homeRank][6]) {
          moves.push({
            from: fromSq,
            to: _posToSquare(homeRank, 6),
            fromR, fromC, toR: homeRank, toC: 6,
            captured: null,
            castle: 'k'
          });
        }
        const qRook = board[homeRank][0];
        if (qRook && qRook.color === color && qRook.type === 'r' && !qRook.hasMoved && !board[homeRank][1] && !board[homeRank][2] && !board[homeRank][3]) {
          moves.push({
            from: fromSq,
            to: _posToSquare(homeRank, 2),
            fromR, fromC, toR: homeRank, toC: 2,
            captured: null,
            castle: 'q'
          });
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
        if (p && p.color === color) {
          all.push(..._getPieceLegalMoves(board, r, c, enPassantTarget, isWildMode));
        }
      }
    }
    return all;
  }

  function _getEmptyHalfSquares(board, color) {
    const startR = (color === 'w') ? 0 : 4;
    const endR = (color === 'w') ? 3 : 7;
    const out = [];
    for (let r = startR; r <= endR; r++) {
      for (let c = 0; c < 8; c++) {
        if (!board[r][c]) {
          out.push(_posToSquare(r, c));
        }
      }
    }
    return out;
  }

  /* ═══════════════════════════════════════════════════════════════════
     3. 초기화 / 생명주기
     ═══════════════════════════════════════════════════════════════════ */
  function init(container, onResult, context) {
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

    _stopTimers();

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
    if (_container) {
      _container.innerHTML = '';
      _container = null;
    }
  }

  function _sfx() {
    if (typeof window !== 'undefined' && window.Sound) return window.Sound;
    if (typeof Sound !== 'undefined') return Sound;
    return null;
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
      players: rawPlayers.map(p => ({ id: String(p.id), name: p.name || '플레이어' })),
      playerColors: ['w', 'b'], // 0번 플레이어: 백('w'), 1번 플레이어: 흑('b') — 리버스 시 서로 맞바뀜
      playerTimes: [TOTAL_PLAYER_TIME, TOTAL_PLAYER_TIME],
      currentTurnIdx: 0,
      board: _createInitialBoard(),
      enPassantTarget: null,
      capturedPieces: { w: [], b: [] }, // w: 잡힌 백 기물 목록, b: 잡힌 흑 기물 목록
      deck,
      discardPile: [],
      allCardsMap: map,
      activeCardId: null,
      phase: 'draw_card', // 'draw_card' | 'move' | 'wild_move' | 'revive_pawn' | 'auto_resolve' | 'gameover'
      movesTotal: 0,
      movesLeft: 0,
      revivesTotal: 0,
      revivesLeft: 0,
      lastMove: null,
      lastLog: '게임 시작! 백 플레이어가 덱에서 첫 카드를 뽑아주세요.',
      reverseNotice: '',
      gameOver: false,
      winnerIdx: null,
      endReason: '',
      eventSeq: 0,
      lastEvent: null
    };

    _beginTurn(0, true);
  }

  /* ═══════════════════════════════════════════════════════════════════
     4. 호스트 권위 턴 시작 & 카드 효과 처리
     ═══════════════════════════════════════════════════════════════════ */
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

    if (isInitial) {
      _state.lastLog = `게임 시작! ${turnPlayer.name}(${colorKo})님이 덱을 눌러 첫 카드를 뽑아주세요.`;
    } else if (!prevMoveInfo || !prevMoveInfo.keepLog) {
      _state.lastLog = `${turnPlayer.name}(${colorKo})님의 차례입니다. 카드를 뽑아주세요.`;
    }

    _pushEvent('turn_wait_draw', turnIdx, prevExtra);
    _syncAndRender();
    _startClockLoop();
  }

  function _resolveDrawnCard(turnIdx) {
    if (!_isHost || !_state || _state.gameOver) return;

    const card = _drawOneCardFromState(_state);
    if (!card) {
      _finishGame(1 - turnIdx, '카드를 더 이상 뽑을 수 없어 대국이 종료되었습니다.');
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
        _state.lastLog = `[${turnPlayer.name}(${colorKo})] 숫자 ${card.value} 공개 — 이동 가능한 기물이 없어 턴이 넘어갑니다.`;
        _pushEvent('card_skip', turnIdx, { cardValue: card.value, reason: 'no_moves' });
        _syncAndRender();
        _scheduleAutoAdvance(1 - turnIdx);
      } else {
        _state.phase = 'move';
        _state.lastLog = `[${turnPlayer.name}(${colorKo})] 숫자 ${card.value} 카드 공개! 기물을 연속 ${card.value}회 이동하세요.`;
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
        _state.lastLog = `[${turnPlayer.name}(${colorKo})] 와일드(★) 공개 — 이동 가능한 기물이 없어 턴이 넘어갑니다.`;
        _pushEvent('card_skip', turnIdx, { cardValue: 'wild', reason: 'no_moves' });
        _syncAndRender();
        _scheduleAutoAdvance(1 - turnIdx);
      } else {
        _state.phase = 'wild_move';
        _state.lastLog = `[${turnPlayer.name}(${colorKo})] 와일드(★) 공개! 내 기물 1개를 퀸 행마로 이동하세요 (킹 제외).`;
        _pushEvent('card_draw', turnIdx, { cardValue: 'wild' });
        _syncAndRender();
        _startClockLoop();
      }
      return;
    }

    if (card.value === 'skip') {
      _state.phase = 'auto_resolve';
      _state.enPassantTarget = null;
      _state.lastLog = `[${turnPlayer.name}(${colorKo})] 스킵(⊘) 공개! 기물을 움직이지 못하고 턴을 잃습니다.`;
      _pushEvent('card_skip', turnIdx, { cardValue: 'skip' });
      _syncAndRender();
      _scheduleAutoAdvance(1 - turnIdx);
      return;
    }

    if (card.value === 'reverse') {
      _state.phase = 'auto_resolve';
      _state.enPassantTarget = null;
      const prevMyColor = _state.playerColors[0];
      _state.playerColors = [_state.playerColors[1], _state.playerColors[0]];
      const p0Ko = _state.playerColors[0] === 'w' ? '백' : '흑';
      const p1Ko = _state.playerColors[1] === 'w' ? '백' : '흑';
      _state.reverseNotice = `진영 교대! ${_state.players[0].name}→${p0Ko}, ${_state.players[1].name}→${p1Ko}`;
      _state.lastLog = `[${turnPlayer.name}] 리버스(⇄) 공개! 백 ↔ 흑 진영을 서로 맞바꾸고 턴이 넘어갑니다.`;
      _pushEvent('card_reverse', turnIdx, { cardValue: 'reverse', flipped: prevMyColor !== _state.playerColors[0] });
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
        const reasonText = capturedPawns === 0
          ? '부활시킬 잡힌 폰이 없어 턴이 끝납니다.'
          : '내 진영에 빈칸이 없어 턴이 끝납니다.';
        _state.lastLog = `[${turnPlayer.name}(${colorKo})] ${card.label} 공개 — ${reasonText}`;
        _pushEvent('card_empty_revive', turnIdx, { cardValue: card.value });
        _syncAndRender();
        _scheduleAutoAdvance(1 - turnIdx);
      } else {
        _state.phase = 'revive_pawn';
        _state.revivesTotal = reviveCount;
        _state.revivesLeft = reviveCount;
        const zoneText = turnColor === 'w' ? '1~4번 줄' : '5~8번 줄';
        _state.lastLog = `[${turnPlayer.name}(${colorKo})] ${card.label} 공개! 잡힌 내 폰 ${reviveCount}개를 내 진영(${zoneText}) 빈칸에 배치하세요.`;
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

    const actorStr = String(actorId || '');
    const actorIdx = _state.players.findIndex(p => String(p.id) === actorStr);
    if (actorIdx === -1) return;

    if (payload.action === 'resign') {
      const winnerIdx = 1 - actorIdx;
      const loserName = _state.players[actorIdx].name;
      _finishGame(winnerIdx, `${loserName}님이 기권했습니다.`, { resignerIdx: actorIdx });
      return;
    }

    if (_state.phase === 'auto_resolve') return;
    if (actorIdx !== _state.currentTurnIdx) return;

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

      const isWildMode = (_state.phase === 'wild_move');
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

      // 기물 이동 수행
      _state.board[fromPos.r][fromPos.c] = null;
      const movedPiece = { ...piece, hasMoved: true };

      // 캐슬링 시 룩 동반 이동
      if (move.castle === 'k') {
        const rook = _state.board[fromPos.r][7];
        if (rook) {
          _state.board[fromPos.r][7] = null;
          _state.board[fromPos.r][5] = { ...rook, hasMoved: true };
        }
      } else if (move.castle === 'q') {
        const rook = _state.board[fromPos.r][0];
        if (rook) {
          _state.board[fromPos.r][0] = null;
          _state.board[fromPos.r][3] = { ...rook, hasMoved: true };
        }
      }

      // 킹 포획이 아닌 경우 승급 처리
      const promoChoice = ['q', 'r', 'b', 'n'].includes(payload.promotion) ? payload.promotion : 'q';
      if (move.promotion && capturedType !== 'k') {
        movedPiece.type = promoChoice;
      }

      _state.board[toPos.r][toPos.c] = movedPiece;
      _state.lastMove = { from: payload.from, to: payload.to };
      _state.reverseNotice = '';

      // 앙파상 타겟 갱신 (일반 폰 2칸 전진 시에만 생성)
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

      const pieceLabel = PIECE_NAMES[piece.type] || '기물';
      const capText = capturedType ? ` (${PIECE_NAMES[capturedType] || '기물'} 포획!)` : '';
      _state.lastLog = `${actorName}(${colorKo}) ${pieceLabel} ${payload.from}→${payload.to}${capText}`;

      // 킹 직접 포획 -> 남은 횟수와 무관하게 즉시 승리!
      if (capturedType === 'k') {
        _finishGame(actorIdx, `${actorName}(${colorKo})님이 상대 킹을 직접 잡아 승리했습니다!`, { captureKing: true });
        return;
      }

      _state.movesLeft = Math.max(0, (_state.movesLeft || 1) - 1);
      _pushEvent('piece_move', actorIdx, { captured: !!capturedType });

      if (_state.movesLeft > 0) {
        const nextLegal = _getAllLegalMoves(_state.board, turnColor, _state.enPassantTarget, false);
        if (nextLegal.length > 0) {
          _state.lastLog += ` · 남은 이동 ${_state.movesLeft}회`;
          _syncAndRender();
          _startClockLoop();
          return;
        }
        _state.phase = 'auto_resolve';
        _state.movesLeft = 0;
        _state.lastLog += ' · 추가 이동 가능한 기물이 없어 턴 종료';
        _syncAndRender();
        _scheduleAutoAdvance(1 - actorIdx);
        return;
      }

      // 이번 턴 이동 완료 -> 다음 플레이어 턴 & 카드 뽑기
      _beginTurn(1 - actorIdx, false, { moved: true, captured: !!capturedType });
      return;
    }

    if (payload.action === 'place_pawn' && _state.phase === 'revive_pawn') {
      const pos = _squareToPos(payload.square);
      if (!pos) return;
      if (_state.board[pos.r][pos.c]) return;

      const validHalf = (turnColor === 'w') ? (pos.r >= 0 && pos.r <= 3) : (pos.r >= 4 && pos.r <= 7);
      if (!validHalf) return;

      const pawnIdx = (_state.capturedPieces[turnColor] || []).indexOf('p');
      if (pawnIdx === -1) return;

      _state.capturedPieces[turnColor].splice(pawnIdx, 1);
      _state.board[pos.r][pos.c] = { color: turnColor, type: 'p', hasMoved: false };
      _state.lastMove = { from: payload.square, to: payload.square };
      _state.reverseNotice = '';
      _state.revivesLeft = Math.max(0, (_state.revivesLeft || 1) - 1);
      _state.lastLog = `${actorName}(${colorKo}) 폰 부활 배치: ${payload.square} (남은 ${_state.revivesLeft}개)`;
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
    _state.endReason = reason || '게임이 종료되었습니다.';
    _state.lastLog = _state.endReason;
    _pendingPromotion = null;
    const modal = document.getElementById('oc-promotion-modal');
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
      : (!!winner && String(winner.id) === _myId);

    clearTimeout(_endTimer);
    _endTimer = setTimeout(() => {
      if (_onResult) _onResult(!!iWon, _state.endReason || null);
    }, 1100);
  }

  /* ═══════════════════════════════════════════════════════════════════
     5. 8분 체스 시계 타이머 (자기 턴 & 조작 대기 중에만 감소)
     ═══════════════════════════════════════════════════════════════════ */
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
      _state.playerTimes[idx] = Math.max(0, (_state.playerTimes[idx] || 0) - dt);
      _updateClocksUI();

      if (_isHost && _state.playerTimes[idx] <= 0) {
        clearInterval(_clockInterval);
        _clockInterval = null;
        const loser = _state.players[idx];
        const loserColor = _state.playerColors[idx] === 'w' ? '백' : '흑';
        _finishGame(1 - idx, `${loser ? loser.name : ''}(${loserColor})님의 시간 초과로 대국이 종료되었습니다.`);
      }
    }, 100);
  }

  function _formatTime(sec) {
    const totalSec = Math.max(0, Math.ceil(sec || 0));
    const m = Math.floor(totalSec / 60);
    const s = totalSec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }

  /* ═══════════════════════════════════════════════════════════════════
     6. UI 렌더링 (체스 보드/시계 + 컬러원 카드 디자인 재활용)
     ═══════════════════════════════════════════════════════════════════ */
  function _renderShell() {
    if (!_container) return;

    _container.innerHTML = `
      <div class="onechess-wrap chess-wrap">
        <!-- 상단 통일 HUD 바 -->
        <div class="chess-header-area game-hud-bar">
          <div class="turn-indicator">
            <span class="turn-label" id="oc-turn-label">
              <i class="fa-solid fa-chess"></i>
              <span id="oc-turn-text">준비 중...</span>
            </span>
          </div>
          <div class="chess-header-actions game-hud-group">
            <span class="game-hud-pill is-neutral" id="oc-deck-pill">덱 72</span>
            <button type="button" class="btn-hud-action" id="btn-oc-rules" title="게임 규칙">
              <i class="fa-solid fa-book-open"></i> <span>규칙</span>
            </button>
            <button type="button" class="btn-game-resign" id="btn-oc-resign" title="대국 기권">
              <i class="fa-regular fa-flag"></i>
              <span>기권</span>
            </button>
          </div>
        </div>

        <!-- 🃏 매 턴 무작위 카드 선언 무대 (컬러원 카드 디자인 재활용) -->
        <div class="oc-card-stage card" id="oc-card-stage">
          <div class="oc-card-visual-wrap">
            <button type="button" class="oc-mini-deck co-draw-pile" id="btn-oc-draw-deck" title="카드 뽑기">
              <div class="co-card-back-stack">
                <div class="co-card-back oc-card-back">
                  <span class="co-back-oval oc-back-oval">ONE<br/>CHESS</span>
                </div>
              </div>
            </button>
            <div class="oc-active-card-slot" id="oc-active-card-slot"></div>
          </div>
          <div class="oc-card-info">
            <div class="oc-card-info-top">
              <span class="oc-card-declare-pill" id="oc-card-declare-pill">카드 뽑기 대기</span>
              <span class="oc-step-pill hidden" id="oc-step-pill">남은 0/0</span>
            </div>
            <p class="oc-card-effect-desc" id="oc-card-effect-desc">덱을 눌러 이번 턴 카드를 뽑아주세요.</p>
            <div class="oc-log-line" id="oc-log-line">대국 준비 중...</div>
          </div>
        </div>

        <!-- 🔄 리버스 진영 교체 강조 배너 -->
        <div class="oc-reverse-banner hidden" id="oc-reverse-banner"></div>

        <!-- ⏱️ 상단 상대방 체스 시계 -->
        <div class="chess-clock-bar opp-clock" id="oc-opp-clock-bar">
          <div class="clock-user">
            <span class="clock-color-dot black-dot" id="oc-opp-color-dot"></span>
            <span class="clock-name" id="oc-opp-name">상대방</span>
            <span class="oc-side-tag" id="oc-opp-side-tag">흑</span>
          </div>
          <div class="clock-digital" id="oc-opp-clock-time">08:00</div>
        </div>

        <!-- ♟️ 체스판 (chess.js 동일 레이아웃 & 좌표 표기) -->
        <div class="chess-card">
          <div class="chess-board-container">
            <div class="chess-board" id="oc-chess-board"></div>
          </div>
        </div>

        <!-- ⏱️ 하단 내 체스 시계 -->
        <div class="chess-clock-bar my-clock" id="oc-my-clock-bar">
          <div class="clock-user">
            <span class="clock-color-dot white-dot" id="oc-my-color-dot"></span>
            <span class="clock-name" id="oc-my-name">나</span>
            <span class="oc-side-tag is-mine" id="oc-my-side-tag">백 · 내 진영</span>
          </div>
          <div class="clock-digital" id="oc-my-clock-time">08:00</div>
        </div>

        <!-- ☠️ 잡힌 기물 목록 (부활 가능 폰 개수 명시) -->
        <div class="oc-captured-panel card" id="oc-captured-panel">
          <div class="oc-captured-row">
            <div class="oc-cap-label">
              <span class="clock-color-dot white-dot"></span>
              <span>잡힌 백</span>
              <span class="oc-pawn-count" id="oc-cap-w-pawns">폰 0</span>
            </div>
            <div class="oc-cap-list" id="oc-cap-w-list"><span class="oc-cap-empty">없음</span></div>
          </div>
          <div class="oc-captured-row">
            <div class="oc-cap-label">
              <span class="clock-color-dot black-dot"></span>
              <span>잡힌 흑</span>
              <span class="oc-pawn-count" id="oc-cap-b-pawns">폰 0</span>
            </div>
            <div class="oc-cap-list" id="oc-cap-b-list"><span class="oc-cap-empty">없음</span></div>
          </div>
        </div>

        <!-- 👑 폰 승급 선택 모달 (chess.js 재활용) -->
        <div class="chess-promotion-overlay hidden" id="oc-promotion-modal">
          <div class="chess-promotion-box card">
            <h4>승급할 기물 선택</h4>
            <div class="promotion-choices">
              <button type="button" class="btn-promo" data-piece="q">
                <span class="promo-icon" id="oc-promo-q"></span>
                <span class="promo-name">퀸</span>
              </button>
              <button type="button" class="btn-promo" data-piece="r">
                <span class="promo-icon" id="oc-promo-r"></span>
                <span class="promo-name">룩</span>
              </button>
              <button type="button" class="btn-promo" data-piece="b">
                <span class="promo-icon" id="oc-promo-b"></span>
                <span class="promo-name">비숍</span>
              </button>
              <button type="button" class="btn-promo" data-piece="n">
                <span class="promo-icon" id="oc-promo-n"></span>
                <span class="promo-name">나이트</span>
              </button>
            </div>
          </div>
        </div>

        <!-- 📖 원 체스 규칙 모달 (colorone.js 재활용) -->
        <div class="co-modal hidden" id="oc-rules-modal">
          <div class="co-modal-card card co-rules-card">
            <div class="co-modal-head">
              <span><i class="fa-solid fa-chess-queen" style="color:var(--green);"></i> 원 체스 (One Chess) 규칙</span>
              <button type="button" class="btn-icon sm" id="btn-close-oc-rules"><i class="fa-solid fa-xmark"></i></button>
            </div>
            <div class="co-rules-body">
              <p><strong>1. 승리 조건</strong>: 체크·체크메이트 개념이 없습니다. <strong>상대 킹을 직접 잡으면 즉시 승리</strong>합니다. (킹이 위험한 칸에 들어가거나 연속 이동 중 잡히는 것도 유효)</p>
              <p><strong>2. 카드 진행 방식</strong>: 손패 없이 매 턴 시작 시 현재 턴 플레이어가 우노 덱(72장)에서 카드 1장을 <strong>직접 클릭해 뽑고</strong>, 공개된 카드의 효과를 즉시 실행합니다.</p>
              <p><strong>3. 숫자 카드 (1~5)</strong>: 뽑힌 숫자만큼 내 기물을 <strong>연속 이동</strong>합니다. (같은/다른 기물 자유, 도중 상대 킹 포획 시 즉시 승리)</p>
              <p><strong>4. 스킵 (⊘)</strong>: 기물을 움직이지 못하고 이번 턴을 즉시 잃습니다.</p>
              <p><strong>5. 리버스 (⇄)</strong>: 기물 이동 대신 <strong>백과 흑 진영을 서로 맞바꿉니다</strong>. 보드 시점도 내 진영에 맞춰 회전합니다.</p>
              <p><strong>6. +2 / +4 카드</strong>: 잡혔던 내 폰 중 최대 2개(또는 4개)를 <strong>내 진영(백 1~4줄 / 흑 5~8줄)</strong> 빈칸에 부활 배치합니다. 부활시킬 폰이 없으면 턴이 끝납니다.</p>
              <p><strong>7. 와일드 (★)</strong>: 내 기물 1개를 <strong>퀸(Queen) 행마법</strong>으로 1회 이동합니다. (단, 킹은 퀸처럼 움직일 수 없어 일반 1칸만 이동 가능)</p>
            </div>
          </div>
        </div>
      </div>
    `;

    // 승급 선택 이벤트
    _container.querySelectorAll('.btn-promo').forEach(btn => {
      btn.addEventListener('click', () => {
        _selectPromotion(btn.dataset.piece);
      });
    });

    // 기권 버튼 이벤트
    const resignBtn = document.getElementById('btn-oc-resign');
    if (resignBtn) {
      if (_isSpectator) {
        resignBtn.classList.add('hidden');
      } else {
        resignBtn.addEventListener('click', async () => {
          if (!_state || _state.gameOver) return;
          const ok = window.showConfirmDialog ? await window.showConfirmDialog({
            title: '기권 확인',
            message: '정말로 기권하시겠습니까? 즉시 패배 처리됩니다.',
            confirmText: '기권',
            cancelText: '취소',
            icon: 'fa-regular fa-flag',
            isDanger: true
          }) : confirm('정말로 기권하시겠습니까?');
          if (ok) {
            const actorIdx = _isDevMode ? _state.currentTurnIdx : _getMyPlayerIdx();
            const actorId = _state.players[actorIdx] ? _state.players[actorIdx].id : _myId;
            _dispatchAction({ action: 'resign' }, actorId);
          }
        });
      }
    }

    // 카드 뽑기 덱 버튼 이벤트
    const drawDeckBtn = document.getElementById('btn-oc-draw-deck');
    if (drawDeckBtn) {
      drawDeckBtn.addEventListener('click', _onDrawCardClick);
    }

    // 규칙 모달 이벤트
    const rulesBtn = document.getElementById('btn-oc-rules');
    const rulesModal = document.getElementById('oc-rules-modal');
    const closeRules = document.getElementById('btn-close-oc-rules');
    if (rulesBtn && rulesModal) {
      rulesBtn.addEventListener('click', () => {
        const sfx = _sfx();
        if (sfx && typeof sfx.playPop === 'function') sfx.playPop();
        rulesModal.classList.remove('hidden');
      });
      rulesModal.addEventListener('click', (e) => {
        if (e.target === rulesModal) rulesModal.classList.add('hidden');
      });
    }
    if (closeRules && rulesModal) {
      closeRules.addEventListener('click', () => {
        const sfx = _sfx();
        if (sfx && typeof sfx.playClick === 'function') sfx.playClick();
        rulesModal.classList.add('hidden');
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
    const myIdx = _getMyPlayerIdx();
    return _state.playerColors[myIdx] || 'w';
  }

  function _isMyTurnNow() {
    if (!_state || _state.gameOver || _state.phase === 'auto_resolve' || _isSpectator) return false;
    if (_isDevMode) return true;
    const curPlayer = _state.players[_state.currentTurnIdx];
    return !!curPlayer && String(curPlayer.id) === _myId;
  }

  function _renderCardHtml(card, extraCls = '') {
    if (!card) return '';
    const colorCls = card.color === 'wild' ? 'is-wild' : `is-${card.color}`;
    const symbolHtml = card.value === 'wild'
      ? '<span class="co-wild-pie" aria-hidden="true"></span>'
      : card.value === 'wild4'
        ? '<span class="co-wild-four" aria-hidden="true"><i></i><i></i><i></i><i></i></span><span class="co-wild4-txt">+4</span>'
        : `<span class="co-center-sym">${card.label}</span>`;

    const corner = card.value === 'wild' ? '★' : card.label;

    return `
      <div class="co-card oc-active-card ${colorCls} ${extraCls}">
        <span class="co-corner co-top">${corner}</span>
        <span class="co-oval">${symbolHtml}</span>
        <span class="co-corner co-bot">${corner}</span>
      </div>
    `;
  }

  function _getCardTitleText(card) {
    if (!card) return '대기 중';
    const colName = COLOR_NAMES[card.color] || '';
    if (card.kind === 'number') return `${colName} ${card.value}`;
    if (card.value === 'skip') return `${colName} 스킵 (⊘)`;
    if (card.value === 'reverse') return `${colName} 리버스 (⇄)`;
    if (card.value === 'draw2') return `${colName} +2`;
    if (card.value === 'wild') return '와일드 (★)';
    if (card.value === 'wild4') return '와일드 +4';
    return card.label;
  }

  function _getCardInstructionText(card) {
    if (!_state || !card) return '';
    const turnColor = _state.playerColors[_state.currentTurnIdx];
    const zoneText = turnColor === 'w' ? '백 진영(1~4번 줄)' : '흑 진영(5~8번 줄)';
    if (_state.gameOver) return _state.endReason || '게임이 종료되었습니다.';
    if (card.kind === 'number') {
      if (_state.phase === 'auto_resolve') return '이동 가능한 기물이 없어 이번 턴이 종료됩니다.';
      return `내 기물을 연속 ${card.value}회 이동하세요. (상대 킹 포획 시 즉시 승리)`;
    }
    if (card.value === 'wild') {
      if (_state.phase === 'auto_resolve') return '이동 가능한 기물이 없어 이번 턴이 종료됩니다.';
      return '내 기물 1개를 선택해 퀸(Queen)처럼 1회 이동하세요. (단, 킹은 1칸만 이동 가능)';
    }
    if (card.value === 'skip') {
      return '기물을 움직이지 못하고 이번 턴을 즉시 잃습니다.';
    }
    if (card.value === 'reverse') {
      return '기물 이동 대신 백(White)과 흑(Black) 진영을 서로 맞바꿉니다.';
    }
    if (card.value === 'draw2' || card.value === 'wild4') {
      if (_state.phase === 'auto_resolve') {
        return '부활시킬 잡힌 폰이 없어 아무 일도 일어나지 않고 턴이 끝납니다.';
      }
      return `잡힌 내 폰 ${_state.revivesLeft}개를 ${zoneText} 빈칸에 클릭해 배치하세요.`;
    }
    return '';
  }

  function _syncAndRender() {
    if (!_container || !_state) return;

    const isNewEv = (_state.eventSeq || 0) > _playedEventSeq;
    const activeEv = isNewEv ? _state.lastEvent : null;

    if (activeEv && (activeEv.type === 'card_reverse' || activeEv.type === 'card_draw' || activeEv.type === 'card_skip' || activeEv.type === 'card_empty_revive')) {
      _selectedSquare = null;
      _validMoves = [];
      _pendingPromotion = null;
      const modal = document.getElementById('oc-promotion-modal');
      if (modal) modal.classList.add('hidden');
    }

    _renderCardStage(activeEv);
    _renderBoard();
    _renderCapturedPieces();
    _updateClocksUI();
    _updateTurnHUD();

    if (activeEv) {
      _playSyncedSfx(activeEv);
    }

    // 턴 알림음 (내 턴일 때만)
    const curPlayer = _state.players[_state.currentTurnIdx];
    const sfx = _sfx();
    if (!_state.gameOver && _state.phase !== 'auto_resolve' && curPlayer) {
      const turnKey = `${_state.eventSeq}:${curPlayer.id}:${_state.phase}`;
      if (turnKey !== _lastNotifiedTurnKey) {
        _lastNotifiedTurnKey = turnKey;
        if ((_isDevMode || String(curPlayer.id) === _myId) && sfx && typeof sfx.playTurnNotify === 'function') {
          clearTimeout(_turnChimeTimer);
          _turnChimeTimer = setTimeout(() => {
            const sfxNow = _sfx();
            if (_state && !_state.gameOver && sfxNow && typeof sfxNow.playTurnNotify === 'function') {
              sfxNow.playTurnNotify();
            }
          }, 160);
        }
      }
    }

    // 좌측 인게임 참가자 사이드바 턴·진영 동기화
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
    if (ev.type === 'turn_wait_draw') {
      if (ev.prevMoved) {
        if (ev.prevCaptured && typeof sfx.playApplePop === 'function') sfx.playApplePop();
        else if (typeof sfx.playStone === 'function') sfx.playStone();
      } else if (ev.prevRevived) {
        if (typeof sfx.playPieceStack === 'function') sfx.playPieceStack();
        else if (typeof sfx.playPop === 'function') sfx.playPop();
      }
      return;
    }
    if (ev.type === 'card_draw' || ev.type === 'card_skip' || ev.type === 'card_reverse' || ev.type === 'card_empty_revive') {
      let delay = 0;
      if (ev.prevMoved) {
        if (ev.prevCaptured && typeof sfx.playApplePop === 'function') sfx.playApplePop();
        else if (typeof sfx.playStone === 'function') sfx.playStone();
        delay = 140;
      } else if (ev.prevRevived) {
        if (typeof sfx.playPieceStack === 'function') sfx.playPieceStack();
        else if (typeof sfx.playPop === 'function') sfx.playPop();
        delay = 140;
      }
      const playCardSfx = () => {
        const sfxNow = _sfx();
        if (!sfxNow) return;
        if (typeof sfxNow.playCardPlay === 'function') sfxNow.playCardPlay(ev.cardValue || '');
        else if (typeof sfxNow.playCardDraw === 'function') sfxNow.playCardDraw(1);
      };
      if (delay > 0) setTimeout(playCardSfx, delay);
      else playCardSfx();
    } else if (ev.type === 'piece_move') {
      if (ev.captured) {
        if (typeof sfx.playApplePop === 'function') sfx.playApplePop();
      } else {
        if (typeof sfx.playStone === 'function') sfx.playStone();
      }
    } else if (ev.type === 'pawn_revive') {
      if (typeof sfx.playPieceStack === 'function') sfx.playPieceStack();
      else if (typeof sfx.playPop === 'function') sfx.playPop();
    } else if (ev.type === 'gameover') {
      const winner = _state.players[_state.winnerIdx];
      const iWon = _isDevMode ? (_state.winnerIdx === 0) : (!!winner && String(winner.id) === _myId);
      if (iWon && typeof sfx.playWin === 'function') sfx.playWin();
      else if (!iWon && typeof sfx.playLose === 'function') sfx.playLose();
    }
  }

  function _onDrawCardClick() {
    if (!_state || _state.gameOver || _pendingActionLock || !_isMyTurnNow()) return;
    if (_state.phase !== 'draw_card') return;
    const sfx = _sfx();
    if (sfx && typeof sfx.playCardSelect === 'function') sfx.playCardSelect();
    const actorIdx = _state.currentTurnIdx;
    const actorId = _state.players[actorIdx] ? _state.players[actorIdx].id : _myId;
    _dispatchAction({ action: 'draw_card' }, actorId);
  }

  function _renderCardStage(activeEv) {
    const slot = document.getElementById('oc-active-card-slot');
    const drawDeckBtn = document.getElementById('btn-oc-draw-deck');
    const declarePill = document.getElementById('oc-card-declare-pill');
    const stepPill = document.getElementById('oc-step-pill');
    const descEl = document.getElementById('oc-card-effect-desc');
    const logEl = document.getElementById('oc-log-line');
    const deckPill = document.getElementById('oc-deck-pill');
    const revBanner = document.getElementById('oc-reverse-banner');
    const stage = document.getElementById('oc-card-stage');

    const isDrawPhase = (_state.phase === 'draw_card');
    const canIDraw = isDrawPhase && _isMyTurnNow() && !_pendingActionLock;
    const card = (!isDrawPhase && _state.activeCardId) ? _state.allCardsMap[_state.activeCardId] : null;
    if (deckPill) {
      deckPill.textContent = `덱 ${(_state.deck || []).length}`;
    }

    if (drawDeckBtn) {
      drawDeckBtn.disabled = !canIDraw;
      drawDeckBtn.classList.toggle('is-need-draw', canIDraw);
      drawDeckBtn.classList.toggle('is-draw-phase', isDrawPhase);
    }

    const isNewCardEv = activeEv && ['card_draw', 'card_skip', 'card_reverse', 'card_empty_revive'].includes(activeEv.type);
    if (slot) {
      if (isDrawPhase) {
        if (canIDraw) {
          slot.innerHTML = `
            <button type="button" class="oc-draw-slot-btn" id="btn-oc-draw-slot">
              <i class="fa-solid fa-hand-pointer"></i>
              <span>카드<br/>뽑기</span>
            </button>
          `;
          const drawSlotBtn = document.getElementById('btn-oc-draw-slot');
          if (drawSlotBtn) drawSlotBtn.addEventListener('click', _onDrawCardClick);
        } else {
          slot.innerHTML = `
            <div class="oc-draw-wait-slot">
              <i class="fa-regular fa-hourglass-half"></i>
              <span>뽑기<br/>대기</span>
            </div>
          `;
        }
      } else {
        slot.innerHTML = card ? _renderCardHtml(card, isNewCardEv ? 'is-anim-slam' : '') : '';
      }
    }

    if (stage) {
      stage.className = card
        ? `oc-card-stage card is-card-${card.color}`
        : `oc-card-stage card ${canIDraw ? 'is-wait-draw-mine' : 'is-wait-draw'}`;
    }

    const turnIdx = _state.currentTurnIdx;
    const curPlayer = _state.players[turnIdx];
    const turnColor = _state.playerColors[turnIdx];
    const colorKo = turnColor === 'w' ? '백' : '흑';

    if (declarePill) {
      declarePill.textContent = isDrawPhase
        ? (canIDraw ? `카드 뽑기 차례 (${colorKo})` : `${curPlayer ? curPlayer.name : '상대'}(${colorKo}) 뽑기 대기`)
        : `뽑힌 카드: ${_getCardTitleText(card)}`;
    }

    if (stepPill) {
      if (isDrawPhase) {
        stepPill.classList.remove('hidden');
        stepPill.textContent = canIDraw ? '직접 뽑기' : '대기 중';
      } else if (_state.phase === 'move' && _state.movesTotal > 0) {
        stepPill.classList.remove('hidden');
        stepPill.textContent = `남은 이동 ${_state.movesLeft}/${_state.movesTotal}`;
      } else if (_state.phase === 'wild_move') {
        stepPill.classList.remove('hidden');
        stepPill.textContent = '퀸 행마 1회';
      } else if (_state.phase === 'revive_pawn' && _state.revivesTotal > 0) {
        stepPill.classList.remove('hidden');
        stepPill.textContent = `폰 부활 ${_state.revivesLeft}/${_state.revivesTotal}`;
      } else if (_state.phase === 'auto_resolve') {
        stepPill.classList.remove('hidden');
        stepPill.textContent = '효과 발동 중';
      } else {
        stepPill.classList.add('hidden');
      }
    }

    if (descEl) {
      if (isDrawPhase) {
        descEl.textContent = canIDraw
          ? `덱 또는 [카드 뽑기] 버튼을 눌러 이번 턴 카드를 직접 뽑으세요!`
          : `${curPlayer ? curPlayer.name : '상대방'}(${colorKo})님이 카드를 뽑을 때까지 기다려주세요.`;
      } else {
        descEl.textContent = _getCardInstructionText(card);
      }
    }
    if (logEl) {
      logEl.textContent = _state.lastLog || '';
    }

    if (revBanner) {
      if (_state.reverseNotice) {
        revBanner.classList.remove('hidden');
        revBanner.innerHTML = `<i class="fa-solid fa-arrows-rotate"></i> <span>${_escapeHtml(_state.reverseNotice)}</span>`;
      } else {
        revBanner.classList.add('hidden');
        revBanner.innerHTML = '';
      }
    }
  }

  function _renderBoard() {
    const boardEl = document.getElementById('oc-chess-board');
    if (!boardEl || !_state) return;
    boardEl.innerHTML = '';

    const perspective = _getPerspectiveColor();
    const ranks = (perspective === 'w') ? [...RANKS].reverse() : [...RANKS];
    const files = (perspective === 'w') ? [...FILES] : [...FILES].reverse();

    const myTurn = _isMyTurnNow();
    const turnColor = _state.playerColors[_state.currentTurnIdx];
    const isReviveMode = (_state.phase === 'revive_pawn') && myTurn && !_pendingActionLock;
    const isWildMode = (_state.phase === 'wild_move') && myTurn && !_pendingActionLock;
    const reviveHalfSet = isReviveMode ? new Set(_getEmptyHalfSquares(_state.board, turnColor)) : null;

    ranks.forEach(rank => {
      files.forEach(file => {
        const square = file + rank;
        const pos = _squareToPos(square);
        const piece = _state.board[pos.r][pos.c];

        const fileIdx = FILES.indexOf(file);
        const rankIdx = RANKS.indexOf(rank);
        const isDark = (fileIdx + rankIdx) % 2 === 0;

        const sqEl = document.createElement('div');
        sqEl.className = 'chess-square ' + (isDark ? 'dark' : 'light');
        sqEl.dataset.square = square;

        if (_state.lastMove && (_state.lastMove.from === square || _state.lastMove.to === square)) {
          sqEl.classList.add('last-move');
        }

        if (_selectedSquare === square) {
          sqEl.classList.add('selected');
        }

        if (isWildMode && piece && piece.color === turnColor && piece.type !== 'k') {
          sqEl.classList.add('oc-wild-ready');
        }

        if (reviveHalfSet && reviveHalfSet.has(square)) {
          sqEl.classList.add('oc-revive-target');
          const marker = document.createElement('div');
          marker.className = 'oc-revive-marker';
          marker.innerHTML = '<i class="fa-solid fa-plus"></i>';
          sqEl.appendChild(marker);
        }

        const moveTarget = _validMoves.find(m => m.to === square);
        if (moveTarget) {
          const marker = document.createElement('div');
          marker.className = moveTarget.captured ? 'chess-capture-ring' : 'chess-move-dot';
          sqEl.appendChild(marker);
        }

        if (piece) {
          const pieceWrap = document.createElement('div');
          pieceWrap.className = 'chess-piece-wrap';
          pieceWrap.innerHTML = PIECE_SVGS[piece.color][piece.type] || '';
          sqEl.appendChild(pieceWrap);
        }

        if (file === files[0]) {
          const rankLabel = document.createElement('span');
          rankLabel.className = 'chess-coord-rank';
          rankLabel.textContent = rank;
          sqEl.appendChild(rankLabel);
        }
        if (rank === ranks[ranks.length - 1]) {
          const fileLabel = document.createElement('span');
          fileLabel.className = 'chess-coord-file';
          fileLabel.textContent = file;
          sqEl.appendChild(fileLabel);
        }

        sqEl.addEventListener('click', () => _handleSquareClick(square));
        boardEl.appendChild(sqEl);
      });
    });
  }

  function _renderCapturedPieces() {
    if (!_state) return;
    const renderSide = (color, listId, pawnCountId) => {
      const listEl = document.getElementById(listId);
      const countEl = document.getElementById(pawnCountId);
      const list = (_state.capturedPieces && _state.capturedPieces[color]) || [];
      const pawnCount = list.filter(t => t === 'p').length;
      if (countEl) {
        countEl.textContent = `폰 ${pawnCount} (부활 가능)`;
        countEl.classList.toggle('has-pawns', pawnCount > 0);
      }
      if (listEl) {
        if (list.length === 0) {
          listEl.innerHTML = '<span class="oc-cap-empty">잡힌 기물 없음</span>';
        } else {
          const order = { q: 0, r: 1, b: 2, n: 3, p: 4, k: 5 };
          const sorted = [...list].sort((a, b) => (order[a] ?? 9) - (order[b] ?? 9));
          listEl.innerHTML = sorted.map(t => `
            <span class="oc-cap-piece ${t === 'p' ? 'is-pawn' : ''}" title="${PIECE_NAMES[t] || t}">
              ${PIECE_SVGS[color][t] || ''}
            </span>
          `).join('');
        }
      }
    };

    renderSide('w', 'oc-cap-w-list', 'oc-cap-w-pawns');
    renderSide('b', 'oc-cap-b-list', 'oc-cap-b-pawns');
  }

  function _updateClocksUI() {
    if (!_state) return;
    const myIdx = _getMyPlayerIdx();
    const oppIdx = 1 - myIdx;
    const myPlayer = _state.players[myIdx];
    const oppPlayer = _state.players[oppIdx];
    const myColor = _state.playerColors[myIdx];
    const oppColor = _state.playerColors[oppIdx];

    const mySec = _state.playerTimes[myIdx] ?? TOTAL_PLAYER_TIME;
    const oppSec = _state.playerTimes[oppIdx] ?? TOTAL_PLAYER_TIME;

    const myDot = document.getElementById('oc-my-color-dot');
    const oppDot = document.getElementById('oc-opp-color-dot');
    const myNameEl = document.getElementById('oc-my-name');
    const oppNameEl = document.getElementById('oc-opp-name');
    const myTagEl = document.getElementById('oc-my-side-tag');
    const oppTagEl = document.getElementById('oc-opp-side-tag');
    const myTimeEl = document.getElementById('oc-my-clock-time');
    const oppTimeEl = document.getElementById('oc-opp-clock-time');
    const myBar = document.getElementById('oc-my-clock-bar');
    const oppBar = document.getElementById('oc-opp-clock-bar');

    if (myDot) myDot.className = `clock-color-dot ${myColor === 'w' ? 'white-dot' : 'black-dot'}`;
    if (oppDot) oppDot.className = `clock-color-dot ${oppColor === 'w' ? 'white-dot' : 'black-dot'}`;
    if (myNameEl && myPlayer) myNameEl.textContent = myPlayer.name;
    if (oppNameEl && oppPlayer) oppNameEl.textContent = oppPlayer.name;

    if (myTagEl) {
      myTagEl.textContent = myColor === 'w'
        ? (_isSpectator ? '백 (White)' : '백 (White) · 내 조종')
        : (_isSpectator ? '흑 (Black)' : '흑 (Black) · 내 조종');
    }
    if (oppTagEl) {
      oppTagEl.textContent = oppColor === 'w' ? '백 (White)' : '흑 (Black)';
    }

    if (myTimeEl) myTimeEl.textContent = _formatTime(mySec);
    if (oppTimeEl) oppTimeEl.textContent = _formatTime(oppSec);

    const active = !_state.gameOver && _state.phase !== 'auto_resolve';
    const isP0Turn = active && (_state.currentTurnIdx === myIdx);
    const isP1Turn = active && (_state.currentTurnIdx === oppIdx);

    if (myBar) {
      myBar.classList.toggle('is-running', isP0Turn);
      myBar.classList.toggle('is-critical', mySec <= 30);
    }
    if (oppBar) {
      oppBar.classList.toggle('is-running', isP1Turn);
      oppBar.classList.toggle('is-critical', oppSec <= 30);
    }
  }

  function _updateTurnHUD() {
    if (!_state) return;
    const label = document.getElementById('oc-turn-label');
    const text = document.getElementById('oc-turn-text');
    if (!label || !text) return;

    if (_state.gameOver) {
      const winner = _state.players[_state.winnerIdx];
      label.className = 'turn-label';
      text.textContent = winner ? `${winner.name} 승리!` : '게임 종료';
      return;
    }

    const turnIdx = _state.currentTurnIdx;
    const curPlayer = _state.players[turnIdx];
    const turnColor = _state.playerColors[turnIdx];
    const colorKo = turnColor === 'w' ? '백' : '흑';
    const isMyTurn = (turnIdx === _getMyPlayerIdx()) && !_isSpectator;
    const suffix = (_state.phase === 'draw_card')
      ? ' (카드 뽑기)'
      : (_state.phase === 'move' && _state.movesLeft > 1)
        ? ` (${_state.movesLeft}회 남음)`
        : (_state.phase === 'revive_pawn' && _state.revivesLeft > 0)
          ? ` (폰 ${_state.revivesLeft}개)`
          : '';

    label.className = 'turn-label ' + ((_isDevMode || isMyTurn) ? 'my-turn' : 'opp-turn');
    if (_isDevMode) {
      text.textContent = `${curPlayer ? curPlayer.name : '플레이어'} 턴 · ${colorKo}${suffix}`;
    } else if (_isSpectator) {
      text.textContent = `${curPlayer ? curPlayer.name : '플레이어'} 턴 · ${colorKo}${suffix}`;
    } else {
      text.textContent = isMyTurn
        ? `내 턴 · ${colorKo} 조종${suffix}`
        : `상대 턴 · ${colorKo}${suffix}`;
    }
  }

  /* ═══════════════════════════════════════════════════════════════════
     7. 클릭 & 승급 인터랙션
     ═══════════════════════════════════════════════════════════════════ */
  function _handleSquareClick(square) {
    if (!_state || _state.gameOver || _pendingActionLock || !_isMyTurnNow()) return;

    if (_state.phase === 'draw_card') {
      const sfx = _sfx();
      if (sfx && typeof sfx.playTileInvalid === 'function') sfx.playTileInvalid();
      const drawSlotBtn = document.getElementById('btn-oc-draw-slot');
      if (drawSlotBtn) {
        drawSlotBtn.classList.remove('is-nudge');
        try { void drawSlotBtn.offsetWidth; } catch (_) {}
        drawSlotBtn.classList.add('is-nudge');
      }
      return;
    }

    const turnIdx = _state.currentTurnIdx;
    const turnColor = _state.playerColors[turnIdx];
    const turnPlayerId = _state.players[turnIdx] ? _state.players[turnIdx].id : _myId;
    const pos = _squareToPos(square);
    if (!pos) return;

    // 1. +2 / +4 폰 부활 배치 모드
    if (_state.phase === 'revive_pawn') {
      const validHalf = (turnColor === 'w') ? (pos.r >= 0 && pos.r <= 3) : (pos.r >= 4 && pos.r <= 7);
      if (validHalf && !_state.board[pos.r][pos.c]) {
        _dispatchAction({ action: 'place_pawn', square }, turnPlayerId);
      } else {
        const sfx = _sfx();
        if (sfx && typeof sfx.playTileInvalid === 'function') sfx.playTileInvalid();
      }
      return;
    }

    if (_state.phase !== 'move' && _state.phase !== 'wild_move') return;

    const isWildMode = (_state.phase === 'wild_move');

    // 2. 이미 기물을 선택한 상태에서 목적지 클릭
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

    // 3. 내 기물 선택
    const piece = _state.board[pos.r][pos.c];
    if (piece && piece.color === turnColor) {
      _selectedSquare = square;
      _validMoves = _getPieceLegalMoves(_state.board, pos.r, pos.c, _state.enPassantTarget, isWildMode);
      const sfx = _sfx();
      if (sfx && typeof sfx.playCardSelect === 'function') sfx.playCardSelect();
      const descEl = document.getElementById('oc-card-effect-desc');
      if (descEl && isWildMode) {
        descEl.textContent = (piece.type === 'k')
          ? '킹은 퀸처럼 움직일 수 없습니다! 일반 1칸 이동만 가능하거나 다른 기물을 선택하세요.'
          : `${PIECE_NAMES[piece.type] || '기물'} 선택됨 — 퀸(Queen) 행마법으로 원하는 칸으로 이동하세요!`;
      }
      _renderBoard();
      return;
    }

    // 4. 선택 취소
    _selectedSquare = null;
    _validMoves = [];
    const descEl = document.getElementById('oc-card-effect-desc');
    if (descEl && _state.activeCardId) {
      descEl.textContent = _getCardInstructionText(_state.allCardsMap[_state.activeCardId]);
    }
    _renderBoard();
  }

  function _showPromotionModal(color) {
    const modal = document.getElementById('oc-promotion-modal');
    if (!modal) return;
    ['q', 'r', 'b', 'n'].forEach(p => {
      const el = document.getElementById(`oc-promo-${p}`);
      if (el) el.innerHTML = PIECE_SVGS[color][p];
    });
    modal.classList.remove('hidden');
  }

  function _selectPromotion(pieceType) {
    const modal = document.getElementById('oc-promotion-modal');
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

  /* ═══════════════════════════════════════════════════════════════════
     8. P2P 통신 / 스냅샷 / 이탈 / 사이드바 연동 API
     ═══════════════════════════════════════════════════════════════════ */
  function _dispatchAction(payload, actorIdOverride = null) {
    if (_isHost) {
      const actorId = actorIdOverride || (_isDevMode ? (_state.players[_state.currentTurnIdx]?.id || _myId) : _myId);
      _handleAction(payload, actorId);
    } else if (typeof P2P !== 'undefined' && typeof P2P.send === 'function') {
      _pendingActionLock = true;
      P2P.send({
        type: 'onechess_action',
        playerId: _myId,
        payload
      });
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
      _finishGame(1 - idx, `${leaver ? leaver.name : '상대방'}님이 게임을 나가 승리했습니다.`);
    }
  }

  function getPlayerColor(playerIdx) {
    if (_state && Array.isArray(_state.playerColors) && _state.playerColors[playerIdx]) {
      return _state.playerColors[playerIdx];
    }
    return playerIdx === 0 ? 'w' : 'b';
  }

  function _escapeHtml(str) {
    return String(str || '').replace(/[&<>"']/g, m => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    })[m]);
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
