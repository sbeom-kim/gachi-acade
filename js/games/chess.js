/**
 * chess.js — 체스 (배치 B: 좌측 참가자·기보 + 정중앙 8×8 체스판 + 우측 무경계 채팅)
 * P2P: { type:'chess_move', from, to, promotion, whiteTime, blackTime }
 *    | { type:'chess_snapshot', fen, whiteTime, blackTime, lastMove, gameOver }
 *    | { type:'chess_resign', resignerColor } | { type:'chess_rematch' } | { type:'CHESS_SYNC_STATE', fen }
 */
const ChessGame = (() => {
  'use strict';

  const VIEW_SIZE = 740;
  const SQ = VIEW_SIZE / 8; // 92.5
  const TOTAL_PLAYER_TIME = 480; // 각자 8분
  const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
  const RANKS = ['1', '2', '3', '4', '5', '6', '7', '8'];

  const PIECE_NAMES = {
    k: '킹',
    q: '퀸',
    r: '룩',
    b: '비숍',
    n: '나이트',
    p: '폰'
  };

  // 디자인시안/chess.html 기준 스턴턴(Staunton) 정밀 벡터 심볼 세트
  const PIECE_SYMBOLS_DEFS = `
    <defs>
      <symbol id="pc-bb" viewBox="0 0 45 45"><g fill="none" fill-rule="evenodd" stroke="#16181b" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><g fill="#16181b" stroke-linecap="butt"><path d="M9 36c3.39-.97 10.11.43 13.5-2 3.39 2.43 10.11 1.03 13.5 2 0 0 1.65.54 3 2-.68.97-1.65.99-3 .5-3.39-.97-10.11.46-13.5-1-3.39 1.46-10.11.03-13.5 1-1.354.49-2.323.47-3-.5 1.354-1.94 3-2 3-2zM15 32c2.5 2.5 12.5 2.5 15 0 .5-1.5 0-2 0-2 0-2.5-2.5-4-2.5-4 5.5-1.5 6-11.5-5-15.5-11 4-10.5 14-5 15.5 0 0-2.5 1.5-2.5 4 0 0-.5.5 0 2z"/><path d="M25 8a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0z"/></g><path d="M17.5 26h10M15 30h15m-7.5-14.5v5M20 18h5" stroke="#fff" stroke-linejoin="miter"/></g></symbol>
      <symbol id="pc-bk" viewBox="0 0 45 45"><g fill="none" fill-rule="evenodd" stroke="#16181b" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M22.5 11.63V6M20 8h5" stroke-linejoin="miter"/><path d="M22.5 25s4.5-7.5 3-10.5c0 0-1-2.5-3-2.5s-3 2.5-3 2.5c-1.5 3 3 10.5 3 10.5" fill="#16181b" stroke-linecap="butt"/><path d="M11.5 37c5.5 3.5 15.5 3.5 21 0v-7s9-4.5 6-10.5c-4-6.5-13.5-3.5-16 4V27v-3.5c-2.5-7.5-12-10.5-16-4-3 6 6 10.5 6 10.5v7z" fill="#16181b"/><path d="M11.5 30c5.5-3 15.5-3 21 0m-21 3.5c5.5-3 15.5-3 21 0m-21 3.5c5.5-3 15.5-3 21 0" stroke="#fff"/></g></symbol>
      <symbol id="pc-bn" viewBox="0 0 45 45"><g fill="none" fill-rule="evenodd" stroke="#16181b" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M22 10c10.5 1 16.5 8 16 29H15c0-9 10-6.5 8-21" fill="#16181b"/><path d="M24 18c.38 2.91-5.55 7.37-8 9-3 2-2.82 4.34-5 4-1.042-.94 1.41-3.04 0-3-1 0 .19 1.23-1 2-1 0-4.003 1-4-4 0-2 6-12 6-12s1.89-1.9 2-3.5c-.73-.994-.5-2-.5-3 1-1 3 2.5 3 2.5h2s.78-1.992 2.5-3c1 0 1 3 1 3" fill="#16181b"/><path d="M9.5 25.5a.5.5 0 1 1-1 0 .5.5 0 1 1 1 0zm5.5-10.5a.5.5 0 1 1-1 0 .5.5 0 1 1 1 0z" fill="#fff"/></g></symbol>
      <symbol id="pc-bp" viewBox="0 0 45 45"><path d="M22.5 9c-2.21 0-4 1.79-4 4 0 .89.29 1.71.78 2.38C17.33 16.5 16 18.59 16 21c0 2.03.94 3.84 2.41 5.03-3 1.06-7.41 5.55-7.41 13.47h23c0-7.92-4.41-12.41-7.41-13.47 1.47-1.19 2.41-3 2.41-5.03 0-2.41-1.33-4.5-3.28-5.62.49-.67.78-1.49.78-2.38 0-2.21-1.79-4-4-4z" fill="#16181b" stroke="#16181b" stroke-width="1.5" stroke-linecap="round"/></symbol>
      <symbol id="pc-bq" viewBox="0 0 45 45"><g fill="#16181b" fill-rule="evenodd" stroke="#16181b" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M8 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0zm16.5-4.5a2 2 0 1 1-4 0 2 2 0 1 1 4 0zM41 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0zM16 8.5a2 2 0 1 1-4 0 2 2 0 1 1 4 0zm17 0a2 2 0 1 1-4 0 2 2 0 1 1 4 0z"/><path d="M9 26c8.5-1.5 21-1.5 27 0l2-12-7 11V11l-5.5 13.5-3-15-3 15-5.5-13.5V25L7 14l2 12z" stroke-linecap="butt"/><path d="M9 26c0 2 1.5 2 2.5 4 1 1.5 1 1 .5 3.5-1.5 1-1.5 2.5-1.5 2.5-1.5 1.5.5 2.5.5 2.5 6.5 1 16.5 1 23 0 0 0 2-1 .5-2.5 0 0 0-1.5-1.5-2.5-.5-2.5-.5-2 .5-3.5 1-2 2.5-2 2.5-4-8.5-1.5-18.5-1.5-27 0z"/><path d="M11 38.5a35 35 1 0 0 23 0" fill="none" stroke="#fff"/><path d="M11 29a35 35 1 0 1 23 0M12.5 31.5h20M11.5 34.5a35 35 1 0 0 22 0M10.5 37.5a35 35 1 0 0 24 0" fill="none" stroke="#fff"/></g></symbol>
      <symbol id="pc-br" viewBox="0 0 45 45"><g fill="#16181b" fill-rule="evenodd" stroke="#16181b" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M9 39h27v-3H9v3zm3-3v-4.5h21V36H12zm2.5-4.5l1.5-13.5h13l1.5 13.5h-16zM11 14h23l-2-6H13l-2 6z" stroke-linecap="butt"/><path d="M12 18h21M14 29.5h17M14 14v-4m4.5 4v-4m4.5 4v-4m4.5 4v-4m4.5 4v-4" fill="none" stroke="#fff"/></g></symbol>
      <symbol id="pc-wb" viewBox="0 0 45 45"><g fill="none" fill-rule="evenodd" stroke="#16181b" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><g fill="#fff" stroke-linecap="butt"><path d="M9 36c3.39-.97 10.11.43 13.5-2 3.39 2.43 10.11 1.03 13.5 2 0 0 1.65.54 3 2-.68.97-1.65.99-3 .5-3.39-.97-10.11.46-13.5-1-3.39 1.46-10.11.03-13.5 1-1.354.49-2.323.47-3-.5 1.354-1.94 3-2 3-2zM15 32c2.5 2.5 12.5 2.5 15 0 .5-1.5 0-2 0-2 0-2.5-2.5-4-2.5-4 5.5-1.5 6-11.5-5-15.5-11 4-10.5 14-5 15.5 0 0-2.5 1.5-2.5 4 0 0-.5.5 0 2z"/><path d="M25 8a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0z"/></g><path d="M17.5 26h10M15 30h15m-7.5-14.5v5M20 18h5" stroke-linejoin="miter"/></g></symbol>
      <symbol id="pc-wk" viewBox="0 0 45 45"><g fill="none" fill-rule="evenodd" stroke="#16181b" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M22.5 11.63V6M20 8h5" stroke-linejoin="miter"/><path d="M22.5 25s4.5-7.5 3-10.5c0 0-1-2.5-3-2.5s-3 2.5-3 2.5c-1.5 3 3 10.5 3 10.5" fill="#fff" stroke-linecap="butt"/><path d="M11.5 37c5.5 3.5 15.5 3.5 21 0v-7s9-4.5 6-10.5c-4-6.5-13.5-3.5-16 4V27v-3.5c-2.5-7.5-12-10.5-16-4-3 6 6 10.5 6 10.5v7z" fill="#fff"/><path d="M11.5 30c5.5-3 15.5-3 21 0m-21 3.5c5.5-3 15.5-3 21 0m-21 3.5c5.5-3 15.5-3 21 0"/></g></symbol>
      <symbol id="pc-wn" viewBox="0 0 45 45"><g fill="none" fill-rule="evenodd" stroke="#16181b" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M22 10c10.5 1 16.5 8 16 29H15c0-9 10-6.5 8-21" fill="#fff"/><path d="M24 18c.38 2.91-5.55 7.37-8 9-3 2-2.82 4.34-5 4-1.042-.94 1.41-3.04 0-3-1 0 .19 1.23-1 2-1 0-4.003 1-4-4 0-2 6-12 6-12s1.89-1.9 2-3.5c-.73-.994-.5-2-.5-3 1-1 3 2.5 3 2.5h2s.78-1.992 2.5-3c1 0 1 3 1 3" fill="#fff"/><path d="M9.5 25.5a.5.5 0 1 1-1 0 .5.5 0 1 1 1 0zm5.5-10.5a.5.5 0 1 1-1 0 .5.5 0 1 1 1 0z" fill="#16181b"/></g></symbol>
      <symbol id="pc-wp" viewBox="0 0 45 45"><path d="M22.5 9c-2.21 0-4 1.79-4 4 0 .89.29 1.71.78 2.38C17.33 16.5 16 18.59 16 21c0 2.03.94 3.84 2.41 5.03-3 1.06-7.41 5.55-7.41 13.47h23c0-7.92-4.41-12.41-7.41-13.47 1.47-1.19 2.41-3 2.41-5.03 0-2.41-1.33-4.5-3.28-5.62.49-.67.78-1.49.78-2.38 0-2.21-1.79-4-4-4z" fill="#fff" stroke="#16181b" stroke-width="1.5" stroke-linecap="round"/></symbol>
      <symbol id="pc-wq" viewBox="0 0 45 45"><g fill="#fff" fill-rule="evenodd" stroke="#16181b" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M8 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0zm16.5-4.5a2 2 0 1 1-4 0 2 2 0 1 1 4 0zM41 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0zM16 8.5a2 2 0 1 1-4 0 2 2 0 1 1 4 0zm17 0a2 2 0 1 1-4 0 2 2 0 1 1 4 0z"/><path d="M9 26c8.5-1.5 21-1.5 27 0l2-12-7 11V11l-5.5 13.5-3-15-3 15-5.5-13.5V25L7 14l2 12z" stroke-linecap="butt"/><path d="M9 26c0 2 1.5 2 2.5 4 1 1.5 1 1 .5 3.5-1.5 1-1.5 2.5-1.5 2.5-1.5 1.5.5 2.5.5 2.5 6.5 1 16.5 1 23 0 0 0 2-1 .5-2.5 0 0 0-1.5-1.5-2.5-.5-2.5-.5-2 .5-3.5 1-2 2.5-2 2.5-4-8.5-1.5-18.5-1.5-27 0z"/><path d="M11 38.5a35 35 1 0 0 23 0" fill="none"/><path d="M11 29a35 35 1 0 1 23 0M12.5 31.5h20M11.5 34.5a35 35 1 0 0 22 0M10.5 37.5a35 35 1 0 0 24 0" fill="none"/></g></symbol>
      <symbol id="pc-wr" viewBox="0 0 45 45"><g fill="#fff" fill-rule="evenodd" stroke="#16181b" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M9 39h27v-3H9v3zm3-3v-4.5h21V36H12zm2.5-4.5l1.5-13.5h13l1.5 13.5h-16zM11 14h23l-2-6H13l-2 6z" stroke-linecap="butt"/><path d="M12 18h21M14 29.5h17M14 14v-4m4.5 4v-4m4.5 4v-4m4.5 4v-4m4.5 4v-4" fill="none"/></g></symbol>
    </defs>
  `;

  let _container = null;
  let _rootEl = null;
  let _svgEl = null;
  let _boardLayer = null;
  let _onResult = null;
  let _context = null;

  let chess = null;
  let myColor = 'w';
  let amISpectator = false;
  let selectedSquare = null;
  let validMoves = [];
  let lastMove = null;
  let gameOver = false;
  let pendingPromotion = null;

  let whiteTime = TOTAL_PLAYER_TIME;
  let blackTime = TOTAL_PLAYER_TIME;
  let timerInterval = null;
  let lastTickTime = 0;
  let _finishTimer = null;

  const _esc = (s) => (window.GachiStage ? window.GachiStage.escapeHtml(s) : String(s || ''));

  function _formatClock(sec) {
    const totalSec = Math.max(0, Math.ceil(Number(sec) || 0));
    const m = Math.floor(totalSec / 60);
    const s = totalSec % 60;
    return `${m}:${String(s).padStart(2, '0')}`;
  }

  function init(container, onResult, context) {
    _stopTimer();
    if (_finishTimer) { clearTimeout(_finishTimer); _finishTimer = null; }
    _container = container;
    _onResult = onResult;
    _context = context || {};

    const ChessConstructor = (typeof Chess === 'function') ? Chess : window.Chess;
    if (!ChessConstructor) {
      container.innerHTML = '<div style="padding:24px;text-align:center;color:#16181b;">체스 엔진을 불러오지 못했어요.</div>';
      return;
    }

    chess = new ChessConstructor();
    selectedSquare = null;
    validMoves = [];
    lastMove = null;
    gameOver = false;
    pendingPromotion = null;
    whiteTime = TOTAL_PLAYER_TIME;
    blackTime = TOTAL_PLAYER_TIME;

    const players = _context.players || [];
    const myId = _context.myId || '';
    const isDev = !!_context.isDevMode;
    const isP0 = players.length > 0 && String(players[0].id) === String(myId);
    const isP1 = players.length > 1 && String(players[1].id) === String(myId);

    amISpectator = !isDev && (!!_context.isSpectator || (players.length >= 2 && !isP0 && !isP1));
    myColor = (!amISpectator && isP1) ? 'b' : 'w';

    container.innerHTML = `
      <div class="g B chess" id="chess-stage">
        <div class="in">
          <header class="hd">
            <h1>체스<span id="ch-move-count">첫 수</span></h1>
            <button type="button" data-gachi-act="rules">규칙</button>
            <button type="button" class="m" data-gachi-act="chat">채팅</button>
            <button type="button" data-gachi-act="exit">나가기</button>
          </header>
          <div class="op" id="ch-opp-seat"></div>
          <main class="md">
            <div class="ob">
              <svg id="chess-svg" viewBox="0 0 ${VIEW_SIZE} ${VIEW_SIZE}" role="img" aria-label="체스판">
                ${PIECE_SYMBOLS_DEFS}
                <g id="ch-board-layer" font-size="15" font-weight="600"></g>
              </svg>
            </div>
          </main>
          <div class="lg" id="ch-log-panel">
            <ol id="ch-move-log"></ol>
          </div>
          <div class="me" id="ch-me-seat"></div>
          <footer class="ac">
            <div class="tt">
              <h2 id="ch-prompt-title">움직일 말을 고르세요</h2>
              <p id="ch-prompt-sub">말을 누르면 갈 수 있는 칸이 점으로 보여요.</p>
            </div>
            <div class="bt">
              <button type="button" class="tx${amISpectator ? ' hidden' : ''}" id="btn-chess-resign">기권</button>
            </div>
          </footer>
        </div>
        <div class="g-promo-backdrop hidden" id="chess-promotion-modal" role="dialog" aria-modal="true" aria-label="승급할 말 고르기">
          <div class="g-promo-card">
            <h3>승급할 말을 고르세요</h3>
            <div class="g-promo-grid">
              <button type="button" class="g-promo-btn" data-piece="q"><span id="promo-q"></span><span>퀸</span></button>
              <button type="button" class="g-promo-btn" data-piece="r"><span id="promo-r"></span><span>룩</span></button>
              <button type="button" class="g-promo-btn" data-piece="b"><span id="promo-b"></span><span>비숍</span></button>
              <button type="button" class="g-promo-btn" data-piece="n"><span id="promo-n"></span><span>나이트</span></button>
            </div>
          </div>
        </div>
      </div>
    `;

    _rootEl = container.querySelector('#chess-stage');
    _svgEl = container.querySelector('#chess-svg');
    _boardLayer = container.querySelector('#ch-board-layer');

    if (window.GachiStage) {
      window.GachiStage.bindHeaderActions(_rootEl, {
        onRules: () => {
          window.GachiStage.openRulesModal(_rootEl, {
            id: 'chess-rules-modal',
            title: '체스 규칙',
            sections: [
              { heading: '승리 조건', lines: ['상대 킹이 공격을 피할 수 없는 체크메이트를 만들면 이깁니다.'] },
              { heading: '이동과 승급', lines: ['내 말을 누르면 갈 수 있는 칸은 점, 잡을 수 있는 말은 점선 테두리로 보여요.', '폰이 끝 줄에 닿으면 퀸·룩·비숍·나이트 중 하나로 승급해요.'] },
              { heading: '제한 시간', lines: ['각자 8분이 주어지며 자기 차례에만 시간이 줄어듭니다.'] }
            ]
          });
        }
      });
    }

    if (_svgEl) {
      _svgEl.addEventListener('click', _handleBoardClick);
    }

    _rootEl.querySelectorAll('.g-promo-btn').forEach(btn => {
      btn.addEventListener('click', () => _selectPromotion(btn.dataset.piece));
    });

    const resignBtn = _rootEl.querySelector('#btn-chess-resign');
    if (resignBtn && !amISpectator) {
      resignBtn.addEventListener('click', async () => {
        if (gameOver) return;
        const ok = window.showConfirmDialog ? await window.showConfirmDialog({
          title: '기권 확인',
          message: '정말로 기권할까요? 즉시 패배 처리돼요.',
          confirmText: '기권',
          cancelText: '취소',
          icon: 'fa-regular fa-flag',
          isDanger: true
        }) : confirm('정말로 기권할까요?');
        if (ok) _resign(true);
      });
    }

    _renderAll();
    _startTimer();

    if (typeof P2P !== 'undefined' && typeof P2P.onMessage === 'function') {
      P2P.offMessage(_onMessage);
      P2P.onMessage(_onMessage);
    }
  }

  function _handleBoardClick(e) {
    if (gameOver || !_svgEl) return;
    const rect = _svgEl.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const visCol = Math.floor(((e.clientX - rect.left) / rect.width) * 8);
    const visRow = Math.floor(((e.clientY - rect.top) / rect.height) * 8);
    if (visCol < 0 || visCol > 7 || visRow < 0 || visRow > 7) return;

    const files = myColor === 'w' ? FILES : [...FILES].reverse();
    const ranks = myColor === 'w' ? [...RANKS].reverse() : RANKS;
    const square = files[visCol] + ranks[visRow];
    _handleSquareClick(square);
  }

  function _handleSquareClick(square) {
    if (gameOver) return;
    const isDev = !!(_context && _context.isDevMode);
    if (amISpectator && !isDev) return;
    const isMyTurn = isDev || (chess.turn() === myColor);
    if (!isMyTurn) return;

    const piece = chess.get(square);

    if (selectedSquare) {
      const targetMove = validMoves.find(m => m.to === square);
      if (targetMove) {
        if (targetMove.flags.includes('p')) {
          pendingPromotion = { from: selectedSquare, to: square };
          _showPromotionModal();
          return;
        }
        _makeMove(selectedSquare, square);
        return;
      }
    }

    if (piece && (isDev ? piece.color === chess.turn() : piece.color === myColor)) {
      if (selectedSquare === square) {
        selectedSquare = null;
        validMoves = [];
      } else {
        selectedSquare = square;
        validMoves = chess.moves({ square, verbose: true });
      }
      _renderBoard();
      _renderActionPrompt();
      return;
    }

    selectedSquare = null;
    validMoves = [];
    _renderBoard();
    _renderActionPrompt();
  }

  function _makeMove(from, to, promotion = 'q') {
    const move = chess.move({ from, to, promotion });
    if (!move) return;

    lastMove = { from, to };
    selectedSquare = null;
    validMoves = [];

    if (typeof Sound !== 'undefined') {
      if (typeof Sound.play === 'function') {
        if (chess.in_checkmate()) Sound.play('chess.mate');
        else if (move.promotion) Sound.play('chess.promote');
        else if (chess.in_check()) Sound.play('chess.check');
        else if (move.flags && (move.flags.includes('k') || move.flags.includes('q'))) Sound.play('chess.castle');
        else if (move.captured) Sound.play('chess.take');
        else Sound.play('chess.move');
      } else {
        if (move.captured && Sound.playApplePop) Sound.playApplePop();
        else if (Sound.playStone) Sound.playStone();
      }
    }

    if (!(_context && _context.isDevMode) && typeof P2P !== 'undefined') {
      P2P.send({
        type: 'chess_move',
        from,
        to,
        promotion,
        whiteTime,
        blackTime
      });
    }

    _renderAll();
    _checkGameStatus();
  }

  function _showPromotionModal() {
    const modal = _rootEl && _rootEl.querySelector('#chess-promotion-modal');
    if (!modal) return;
    const promoColor = chess.turn();
    ['q', 'r', 'b', 'n'].forEach(p => {
      const el = modal.querySelector(`#promo-${p}`);
      if (el) {
        el.innerHTML = `<svg viewBox="0 0 45 45" aria-hidden="true"><use href="#pc-${promoColor}${p}"/></svg>`;
      }
    });
    modal.classList.remove('hidden');
  }

  function _selectPromotion(piece) {
    const modal = _rootEl && _rootEl.querySelector('#chess-promotion-modal');
    if (modal) modal.classList.add('hidden');
    if (gameOver || !pendingPromotion) {
      pendingPromotion = null;
      return;
    }
    const { from, to } = pendingPromotion;
    pendingPromotion = null;
    _makeMove(from, to, piece);
  }

  function _renderAll() {
    _renderHeader();
    _renderPlayers();
    _renderBoard();
    _renderMoveLog();
    _renderActionPrompt();
  }

  function _renderHeader() {
    const moveEl = _rootEl && _rootEl.querySelector('#ch-move-count');
    if (!moveEl || !chess) return;
    const ply = chess.history().length;
    moveEl.textContent = ply > 0 ? `${ply}번째 수` : '첫 수';
  }

  function _renderPlayers() {
    if (!_rootEl || !window.GachiStage || !chess) return;
    const players = (_context && _context.players) || [];
    const whitePlayer = players[0] || { id: 'p1', name: '백', avatarIcon: 'ga-avatar ga-av-cat', avatarColor: '#1560a0' };
    const blackPlayer = players[1] || { id: 'p2', name: '흑', avatarIcon: 'ga-avatar ga-av-penguin', avatarColor: '#4b2b8f' };

    const mySeatColor = myColor === 'b' ? 'b' : 'w';
    const oppSeatColor = mySeatColor === 'w' ? 'b' : 'w';
    const myPlayerObj = mySeatColor === 'w' ? whitePlayer : blackPlayer;
    const oppPlayerObj = oppSeatColor === 'w' ? whitePlayer : blackPlayer;
    const mySec = mySeatColor === 'w' ? whiteTime : blackTime;
    const oppSec = oppSeatColor === 'w' ? whiteTime : blackTime;
    const turn = chess.turn();

    const oppEl = _rootEl.querySelector('#ch-opp-seat');
    const meEl = _rootEl.querySelector('#ch-me-seat');
    if (oppEl) {
      oppEl.innerHTML = window.GachiStage.renderPlayerStrip({
        player: oppPlayerObj,
        nameOverride: oppPlayerObj.name || (oppSeatColor === 'w' ? '백' : '흑'),
        subText: oppSeatColor === 'w' ? '백' : '흑',
        bigHtml: _formatClock(oppSec),
        isTurn: !gameOver && turn === oppSeatColor
      });
    }
    if (meEl) {
      meEl.innerHTML = window.GachiStage.renderPlayerStrip({
        player: myPlayerObj,
        nameOverride: myPlayerObj.name || (mySeatColor === 'w' ? '백' : '흑'),
        subText: mySeatColor === 'w' ? '백' : '흑',
        bigHtml: _formatClock(mySec),
        isTurn: !gameOver && turn === mySeatColor
      });
    }

    if (window.App && typeof window.App.updateInGameTurn === 'function') {
      window.App.updateInGameTurn(turn);
    }
  }

  function _renderBoard() {
    if (!_boardLayer || !chess) return;
    const ranks = myColor === 'w' ? [...RANKS].reverse() : RANKS;
    const files = myColor === 'w' ? FILES : [...FILES].reverse();
    const isCheck = chess.in_check();
    const turn = chess.turn();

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
        const x = vc * SQ;
        const y = vr * SQ;
        const isDark = (FILES.indexOf(file) + RANKS.indexOf(rank)) % 2 === 0;
        const fill = isDark ? '#7d93a3' : '#eceae2';

        squares.push(`<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${SQ.toFixed(1)}" height="${SQ.toFixed(1)}" fill="${fill}"/>`);

        if (lastMove && (lastMove.from === sq || lastMove.to === sq)) {
          highlights.push(`<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${SQ.toFixed(1)}" height="${SQ.toFixed(1)}" fill="#e3b93c" opacity=".55"/>`);
        }
        if (selectedSquare === sq) {
          highlights.push(`<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${SQ.toFixed(1)}" height="${SQ.toFixed(1)}" fill="#16181b" opacity=".3"/>`);
        }

        const piece = chess.get(sq);
        if (isCheck && piece && piece.type === 'k' && piece.color === turn) {
          highlights.push(`<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${SQ.toFixed(1)}" height="${SQ.toFixed(1)}" fill="#c3281f" opacity=".42"/>`);
          highlights.push(`<rect x="${(x + 3).toFixed(1)}" y="${(y + 3).toFixed(1)}" width="${(SQ - 6).toFixed(1)}" height="${(SQ - 6).toFixed(1)}" fill="none" stroke="#16181b" stroke-width="4" stroke-dasharray="10 6"/>`);
        }

        if (vc === 0) {
          const coordFill = isDark ? '#eceae2' : '#4a5d6c';
          coords.push(`<text x="7" y="${(y + 20).toFixed(1)}" fill="${coordFill}">${rank}</text>`);
        }
        if (vr === 7) {
          const coordFill = isDark ? '#eceae2' : '#4a5d6c';
          coords.push(`<text x="${(x + SQ - 7).toFixed(1)}" y="${(VIEW_SIZE - 8).toFixed(1)}" text-anchor="end" fill="${coordFill}">${file}</text>`);
        }

        if (piece) {
          pieces.push(`<use href="#pc-${piece.color}${piece.type}" x="${(x + 5).toFixed(1)}" y="${(y + 4).toFixed(1)}" width="82.5" height="82.5"/>`);
        }

        const moveTarget = validMoves.find(m => m.to === sq);
        if (moveTarget) {
          const cx = (x + SQ / 2).toFixed(2);
          const cy = (y + SQ / 2).toFixed(2);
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

  function _renderMoveLog() {
    const ol = _rootEl && _rootEl.querySelector('#ch-move-log');
    if (!ol || !chess) return;
    const hist = chess.history();
    if (hist.length === 0) {
      ol.innerHTML = '';
      return;
    }
    const rows = [];
    for (let i = 0; i < hist.length; i += 2) {
      const num = Math.floor(i / 2) + 1;
      const wMove = _esc(hist[i] || '');
      const bMove = _esc(hist[i + 1] || '');
      rows.push(`<li style="display:contents"><i>${num}</i><span>${wMove}</span><span>${bMove}</span></li>`);
    }
    ol.innerHTML = rows.join('');
    const panel = _rootEl.querySelector('#ch-log-panel');
    if (panel) panel.scrollTop = panel.scrollHeight;
  }

  function _renderActionPrompt() {
    if (!_rootEl || !chess) return;
    const titleEl = _rootEl.querySelector('#ch-prompt-title');
    const subEl = _rootEl.querySelector('#ch-prompt-sub');
    if (!titleEl || !subEl) return;

    const isDev = !!(_context && _context.isDevMode);
    const turn = chess.turn();
    const players = (_context && _context.players) || [];
    const turnPlayerName = turn === 'w' ? (players[0]?.name || '백') : (players[1]?.name || '흑');
    const isMyTurn = !gameOver && (isDev || (!amISpectator && turn === myColor));

    if (gameOver) {
      titleEl.textContent = '대국이 끝났어요';
      subEl.textContent = '결과를 확인해 주세요.';
      return;
    }
    if (amISpectator && !isDev) {
      titleEl.textContent = `${turnPlayerName}님 차례예요`;
      subEl.textContent = chess.in_check() ? '체크 상태예요. 관전하고 있어요.' : '관전하고 있어요.';
      return;
    }
    if (!isMyTurn) {
      titleEl.textContent = `${turnPlayerName}님 차례예요`;
      subEl.textContent = chess.in_check() ? '상대 킹이 체크 상태예요.' : '상대가 수를 고르고 있어요.';
      return;
    }

    if (selectedSquare) {
      const selPiece = chess.get(selectedSquare);
      const pName = selPiece ? (PIECE_NAMES[selPiece.type] || '말') : '말';
      const particle = (selPiece && selPiece.type === 'n') ? '를' : '을';
      titleEl.textContent = `${pName}${particle} 옮기세요`;
      subEl.textContent = validMoves.length > 0
        ? '점이 찍힌 칸으로 갈 수 있어요.'
        : '이 말은 지금 갈 수 있는 칸이 없어요.';
      return;
    }

    if (chess.in_check()) {
      titleEl.textContent = '체크예요! 킹을 지켜 주세요';
      subEl.textContent = '공격을 막거나 킹을 피할 말을 누르세요.';
      return;
    }

    titleEl.textContent = isDev ? `${turn === 'w' ? '백' : '흑'} 차례예요` : '움직일 말을 고르세요';
    subEl.textContent = '말을 누르면 갈 수 있는 칸이 점으로 보여요.';
  }

  function _startTimer() {
    _stopTimer();
    lastTickTime = Date.now();
    timerInterval = setInterval(() => {
      if (gameOver || !chess) {
        _stopTimer();
        return;
      }
      const now = Date.now();
      const dt = (now - lastTickTime) / 1000;
      lastTickTime = now;

      const prevW = Math.ceil(whiteTime);
      const prevB = Math.ceil(blackTime);
      if (chess.turn() === 'w') {
        whiteTime = Math.max(0, whiteTime - dt);
        if (whiteTime <= 0) { _handleTimeout('w'); return; }
      } else {
        blackTime = Math.max(0, blackTime - dt);
        if (blackTime <= 0) { _handleTimeout('b'); return; }
      }
      if (Math.ceil(whiteTime) !== prevW || Math.ceil(blackTime) !== prevB) {
        _renderPlayers();
      }
    }, 200);
  }

  function _stopTimer() {
    if (timerInterval) {
      clearInterval(timerInterval);
      timerInterval = null;
    }
  }

  function _finishGame(iWon, reason) {
    if (gameOver) return;
    gameOver = true;
    pendingPromotion = null;
    const promoModal = _rootEl && _rootEl.querySelector('#chess-promotion-modal');
    if (promoModal) promoModal.classList.add('hidden');
    _stopTimer();
    _renderAll();

    if (typeof Sound !== 'undefined') {
      if (iWon && Sound.playWin) Sound.playWin();
      else if (!iWon && Sound.playLose) Sound.playLose();
    }

    if (_finishTimer) clearTimeout(_finishTimer);
    _finishTimer = setTimeout(() => {
      _finishTimer = null;
      if (_onResult) _onResult(iWon, reason || null);
    }, 600);
  }

  function removePlayer(playerId) {
    if (gameOver) return;
    const players = (_context && _context.players) || [];
    const pIdx = players.findIndex(p => String(p.id) === String(playerId));
    if (pIdx !== 0 && pIdx !== 1) return;
    const remainingColor = pIdx === 0 ? 'b' : 'w';
    const remainingPlayer = players[pIdx === 0 ? 1 : 0];
    const iWon = !amISpectator && (myColor === remainingColor);
    const reason = iWon
      ? '상대방이 나가서 승리했어요!'
      : `${remainingPlayer ? remainingPlayer.name : '상대방'} 승리! (상대방 퇴장)`;
    _finishGame(iWon, reason);
  }

  function _handleTimeout(loserColor) {
    const iWon = !amISpectator && (loserColor !== myColor);
    const reason = iWon ? '상대방의 시간 초과로 이겼어요!' : '시간이 다 되어 졌어요.';
    _finishGame(iWon, reason);
  }

  function _resign(isLocal) {
    if (!isLocal || gameOver) return;
    const isDev = !!(_context && _context.isDevMode);
    const resignerColor = isDev ? chess.turn() : myColor;
    if (!isDev && typeof P2P !== 'undefined') {
      P2P.send({ type: 'chess_resign', resignerColor });
    }
    const iWon = resignerColor !== myColor;
    _finishGame(iWon, iWon ? '상대방이 기권해서 이겼어요!' : '기권해서 졌어요.');
  }

  function _checkGameStatus() {
    if (gameOver || !chess) return;

    if (chess.in_checkmate()) {
      const loserColor = chess.turn();
      const iWon = !amISpectator && (loserColor !== myColor);
      _finishGame(iWon, iWon ? '체크메이트로 이겼어요!' : '체크메이트로 졌어요.');
      return;
    }

    if (chess.in_draw() || chess.in_stalemate() || chess.in_threefold_repetition() || chess.insufficient_material()) {
      gameOver = true;
      _stopTimer();
      _renderAll();
      let reason = '무승부예요.';
      if (chess.in_stalemate()) reason = '스테일메이트로 비겼어요.';
      else if (chess.in_threefold_repetition()) reason = '같은 모양이 세 번 반복돼 비겼어요.';
      else if (chess.insufficient_material()) reason = '남은 말이 부족해 비겼어요.';

      if (_finishTimer) clearTimeout(_finishTimer);
      _finishTimer = setTimeout(() => {
        _finishTimer = null;
        if (_onResult) _onResult(false, { isDraw: true, reason });
      }, 800);
    }
  }

  function _onMessage(data, senderId) {
    if (!data || typeof data !== 'object' || !chess) return;
    const isHost = typeof P2P !== 'undefined' && typeof P2P.isHost === 'function' && P2P.isHost();
    const players = (_context && _context.players) || [];

    if (data.type === 'CHESS_SYNC_STATE') {
      if (data.fen) {
        try { chess.load(data.fen); } catch (err) { console.warn('[Chess] fen load warn:', err); return; }
        selectedSquare = null;
        validMoves = [];
        _renderAll();
      }
    } else if (data.type === 'chess_move') {
      if (gameOver) return;
      if (isHost && senderId && senderId !== 'host') {
        const expectedIdx = chess.turn() === 'w' ? 0 : 1;
        const expectedPlayer = players[expectedIdx];
        if (!expectedPlayer || String(expectedPlayer.id) !== String(senderId) || chess.turn() === myColor) return;
      }
      if (typeof data.whiteTime === 'number' && Number.isFinite(data.whiteTime)) {
        whiteTime = Math.max(0, Math.min(TOTAL_PLAYER_TIME, Math.floor(data.whiteTime)));
      }
      if (typeof data.blackTime === 'number' && Number.isFinite(data.blackTime)) {
        blackTime = Math.max(0, Math.min(TOTAL_PLAYER_TIME, Math.floor(data.blackTime)));
      }

      const move = chess.move({
        from: data.from,
        to: data.to,
        promotion: data.promotion || 'q'
      });

      if (move) {
        lastMove = { from: data.from, to: data.to };
        selectedSquare = null;
        validMoves = [];
        if (typeof Sound !== 'undefined') {
          if (typeof Sound.play === 'function') Sound.play(move.captured ? 'chess.take' : 'chess.move');
          else if (move.captured && Sound.playApplePop) Sound.playApplePop();
          else if (Sound.playStone) Sound.playStone();
        }
        _renderAll();
        _checkGameStatus();
      }
    } else if (data.type === 'chess_snapshot') {
      if (data.fen) {
        try { chess.load(data.fen); } catch (err) { console.warn('[Chess] snapshot fen warn:', err); return; }
      }
      whiteTime = (typeof data.whiteTime === 'number' && Number.isFinite(data.whiteTime))
        ? Math.max(0, Math.min(TOTAL_PLAYER_TIME, Math.floor(data.whiteTime)))
        : whiteTime;
      blackTime = (typeof data.blackTime === 'number' && Number.isFinite(data.blackTime))
        ? Math.max(0, Math.min(TOTAL_PLAYER_TIME, Math.floor(data.blackTime)))
        : blackTime;
      lastMove = data.lastMove || null;
      gameOver = !!data.gameOver;
      selectedSquare = null;
      validMoves = [];
      _renderAll();
      if (!gameOver) _startTimer();
    } else if (data.type === 'chess_resign') {
      let resignerColor = data.resignerColor;
      if (isHost && senderId && senderId !== 'host') {
        const pIdx = players.findIndex(p => String(p.id) === String(senderId));
        if (pIdx !== 0 && pIdx !== 1) return;
        resignerColor = (pIdx === 0) ? 'w' : 'b';
      }
      _finishGame(!amISpectator && resignerColor !== myColor, '상대방이 기권해서 이겼어요!');
    } else if (data.type === 'chess_rematch') {
      if (_container) init(_container, _onResult, _context);
    }
  }

  function sendSnapshotTo(targetPeerId) {
    if (typeof P2P !== 'undefined' && P2P.isHost && P2P.isHost() && chess) {
      P2P.send({
        type: 'chess_snapshot',
        fen: chess.fen(),
        whiteTime,
        blackTime,
        lastMove,
        gameOver
      }, targetPeerId);
    }
  }

  function rematch() {
    if (typeof P2P !== 'undefined') P2P.send({ type: 'chess_rematch' });
    if (_container) init(_container, _onResult, _context);
  }

  function destroy() {
    _stopTimer();
    if (_finishTimer) { clearTimeout(_finishTimer); _finishTimer = null; }
    if (typeof P2P !== 'undefined' && typeof P2P.offMessage === 'function') {
      P2P.offMessage(_onMessage);
    }
    gameOver = true;
    _rootEl = null;
    _svgEl = null;
    _boardLayer = null;
  }

  return {
    init,
    destroy,
    rematch,
    sendSnapshotTo,
    removePlayer
  };
})();
if (typeof window !== 'undefined') window.ChessGame = ChessGame;
