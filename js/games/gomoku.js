/**
 * gomoku.js — 오목 (배치 B: 전체 높이 나무판 + 오른쪽 사람 줄·할 일·버튼)
 * P2P: { type:'gomoku_move', row, col, clocks? } | { type:'gomoku_resign' } | { type:'gomoku_rematch' } | { type:'gomoku_snapshot' }
 */
const GomokuGame = (() => {
  'use strict';

  const BOARD_SIZE = 15;
  const PAD = 34;
  const STEP = 48;
  const VIEW_SIZE = 740; // 34 * 2 + 48 * 14 = 740
  const START_CLOCK_SEC = 300; // 5:00 표시 시계

  let _container = null;
  let _rootEl = null;
  let _svgEl = null;
  let _stonesLayer = null;
  let _chatCleanup = null;

  let board = [];          // 0=빈칸, 1=흑, 2=백
  let myColor = 1;         // 0=관전, 1=흑, 2=백
  let currentTurn = 1;     // 1=흑, 2=백
  let moveCount = 0;
  let gameOver = false;
  let lastMove = null;     // { row, col }
  let pendingMove = null;  // { row, col }
  let clocks = { 1: START_CLOCK_SEC, 2: START_CLOCK_SEC };
  let _clockInterval = null;

  let touchStartPos = null;
  let touchMoved = false;
  let _lastTouchPlaceAt = 0;
  let _finishTimer = null;
  let _onResult = null;
  let _context = null;

  const _esc = (s) => (window.GachiStage ? window.GachiStage.escapeHtml(s) : String(s || ''));

  function _formatClock(sec) {
    const clamped = Math.max(0, Math.floor(Number(sec) || 0));
    const m = Math.floor(clamped / 60);
    const s = clamped % 60;
    return `${m}:${String(s).padStart(2, '0')}`;
  }

  function _buildStaticGridSvg() {
    const lines = [];
    for (let i = 0; i < BOARD_SIZE; i++) {
      const p = PAD + i * STEP;
      lines.push(`<path d="M${PAD} ${p}H${VIEW_SIZE - PAD}M${p} ${PAD}V${VIEW_SIZE - PAD}"/>`);
    }
    const stars = [3, 7, 11];
    const starDots = [];
    for (const r of stars) {
      for (const c of stars) {
        starDots.push(`<circle cx="${PAD + c * STEP}" cy="${PAD + r * STEP}" r="5" fill="#2f2108"/>`);
      }
    }
    return `
      <svg id="gomoku-svg" viewBox="0 0 ${VIEW_SIZE} ${VIEW_SIZE}" role="img" aria-label="오목판">
        <rect width="${VIEW_SIZE}" height="${VIEW_SIZE}" fill="#d9a951"/>
        <defs>
          <radialGradient id="gm-sb" cx=".36" cy=".3" r=".75">
            <stop offset="0" stop-color="#54585d"/>
            <stop offset=".55" stop-color="#1c1e21"/>
            <stop offset="1" stop-color="#0d0e10"/>
          </radialGradient>
          <radialGradient id="gm-sw" cx=".38" cy=".32" r=".8">
            <stop offset="0" stop-color="#fff"/>
            <stop offset=".7" stop-color="#f1efe9"/>
            <stop offset="1" stop-color="#cfcabd"/>
          </radialGradient>
        </defs>
        <g stroke="#2f2108" stroke-width="1.3" fill="none">${lines.join('')}</g>
        <path d="M${PAD} ${PAD}H${VIEW_SIZE - PAD}V${VIEW_SIZE - PAD}H${PAD}z" fill="none" stroke="#2f2108" stroke-width="2.6"/>
        ${starDots.join('')}
        <g id="gm-stones-layer"></g>
      </svg>
    `;
  }

  function init(container, onResult, context) {
    _cleanupTimers();
    _container = container;
    _onResult = onResult;
    _context = context || {};

    const players = _context.players || [];
    const myId = _context.myId || '';
    const isDev = !!(_context && _context.isDevMode);
    const isPlayer0Me = players.length > 0 && String(players[0].id) === String(myId);
    const isPlayer1Me = players.length > 1 && String(players[1].id) === String(myId);

    const amISpectator = !isDev && (!!(_context && _context.isSpectator) || (!isPlayer0Me && !isPlayer1Me));
    myColor = amISpectator ? 0 : (isPlayer1Me ? 2 : 1);
    currentTurn = 1;
    moveCount = 0;
    gameOver = false;
    lastMove = null;
    pendingMove = null;
    clocks = { 1: START_CLOCK_SEC, 2: START_CLOCK_SEC };
    touchStartPos = null;
    touchMoved = false;
    _lastTouchPlaceAt = 0;
    board = Array.from({ length: BOARD_SIZE }, () => new Array(BOARD_SIZE).fill(0));

    container.innerHTML = `
      <div class="g B gomoku" id="gomoku-stage">
        <div class="in">
          <header class="hd">
            <h1>오목<span id="gm-move-count">시작 전</span></h1>
            <button type="button" data-gachi-act="rules">규칙</button>
            <button type="button" class="m" data-gachi-act="chat">채팅</button>
            <button type="button" data-gachi-act="exit">나가기</button>
          </header>
          <div class="op" id="gm-opp-seat"></div>
          <main class="md">
            <div class="ob" id="gm-canvas-wrap">${_buildStaticGridSvg()}</div>
          </main>
          <div class="lg" id="gm-chat-log"></div>
          <div class="me" id="gm-me-seat"></div>
          <footer class="ac">
            <div class="tt">
              <h2 id="gm-prompt-title">놓을 자리를 눌러 주세요</h2>
              <p id="gm-prompt-sub">한 번 누르면 자리가 미리 보입니다.</p>
            </div>
            <div class="bt" id="gm-action-buttons">
              <button type="button" class="go hidden" id="btn-gm-confirm">두기</button>
              <button type="button" class="tx${amISpectator ? ' hidden' : ''}" id="btn-gm-resign">기권</button>
            </div>
          </footer>
        </div>
      </div>
    `;

    _rootEl = container.querySelector('#gomoku-stage');
    _svgEl = container.querySelector('#gomoku-svg');
    _stonesLayer = container.querySelector('#gm-stones-layer');

    if (window.GachiStage) {
      window.GachiStage.bindHeaderActions(_rootEl, {
        onRules: () => {
          window.GachiStage.openRulesModal(_rootEl, {
            id: 'gomoku-rules-modal',
            title: '오목 규칙',
            sections: [
              { heading: '승리 조건', lines: ['가로, 세로, 대각선 중 한 방향으로 자기 돌 5개를 먼저 이어 놓으면 이깁니다.'] },
              { heading: '돌 놓는 법', lines: ['빈 교차점을 한 번 누르면 놓을 자리가 미리 보입니다.', '같은 자리를 한 번 더 누르거나 아래 "두기" 버튼을 누르면 착수됩니다.'] },
              { heading: '차례', lines: ['흑이 먼저 시작하고 한 수씩 번갈아 둡니다.'] }
            ]
          });
        }
      });
      _chatCleanup = window.GachiStage.mountChatLog(_rootEl.querySelector('#gm-chat-log'));
    }

    if (_svgEl) {
      _svgEl.addEventListener('click', _handleClick);
      _svgEl.addEventListener('touchstart', _handleTouchStart, { passive: true });
      _svgEl.addEventListener('touchmove', _handleTouchMove, { passive: true });
      _svgEl.addEventListener('touchend', _handleTouch, { passive: false });
    }

    const confirmBtn = _rootEl.querySelector('#btn-gm-confirm');
    if (confirmBtn) {
      confirmBtn.addEventListener('click', () => _confirmPendingMove());
    }

    const resignBtn = _rootEl.querySelector('#btn-gm-resign');
    if (resignBtn && !amISpectator) {
      resignBtn.addEventListener('click', async () => {
        if (gameOver) return;
        const ok = window.showConfirmDialog ? await window.showConfirmDialog({
          title: '기권 확인',
          message: '정말로 기권할까요? 즉시 패배 처리됩니다.',
          confirmText: '기권',
          cancelText: '취소',
          icon: 'fa-regular fa-flag',
          isDanger: true
        }) : confirm('정말로 기권할까요?');
        if (ok) {
          _resign(true);
        }
      });
    }

    _startClockTicker();
    _renderAll();

    P2P.offMessage(_onMessage);
    P2P.onMessage(_onMessage);
  }

  function _startClockTicker() {
    if (_clockInterval) clearInterval(_clockInterval);
    _clockInterval = setInterval(() => {
      if (gameOver) return;
      if (clocks[currentTurn] > 0) {
        clocks[currentTurn]--;
        _renderPlayers();
      }
    }, 1000);
  }

  function _renderAll() {
    _renderHeader();
    _renderPlayers();
    _renderBoard();
    _renderActionPrompt();
  }

  function _renderHeader() {
    const moveEl = _rootEl && _rootEl.querySelector('#gm-move-count');
    if (moveEl) {
      moveEl.textContent = moveCount > 0 ? `${moveCount}번째 수` : '첫 수';
    }
  }

  function _renderPlayers() {
    if (!_rootEl || !window.GachiStage) return;
    const players = (_context && _context.players) || [];
    const blackPlayer = players[0] || { id: 'p1', name: '흑', avatarIcon: 'ga-avatar ga-av-cat', avatarColor: '#1560a0' };
    const whitePlayer = players[1] || { id: 'p2', name: '백', avatarIcon: 'ga-avatar ga-av-penguin', avatarColor: '#4b2b8f' };

    const mySeatColor = myColor === 2 ? 2 : 1;
    const oppSeatColor = mySeatColor === 1 ? 2 : 1;
    const myPlayerObj = mySeatColor === 1 ? blackPlayer : whitePlayer;
    const oppPlayerObj = oppSeatColor === 1 ? blackPlayer : whitePlayer;

    const oppEl = _rootEl.querySelector('#gm-opp-seat');
    const meEl = _rootEl.querySelector('#gm-me-seat');
    const isMyId = (p) => _context && _context.myId && String(p.id) === String(_context.myId);

    if (oppEl) {
      oppEl.innerHTML = window.GachiStage.renderPlayerStrip({
        player: oppPlayerObj,
        nameOverride: oppPlayerObj.name || (oppSeatColor === 1 ? '흑' : '백'),
        subText: oppSeatColor === 1 ? '흑' : '백',
        bigHtml: _formatClock(clocks[oppSeatColor]),
        isTurn: !gameOver && currentTurn === oppSeatColor
      });
    }
    if (meEl) {
      meEl.innerHTML = window.GachiStage.renderPlayerStrip({
        player: myPlayerObj,
        nameOverride: isMyId(myPlayerObj) ? (myPlayerObj.name || '나') : (myPlayerObj.name || (mySeatColor === 1 ? '흑' : '백')),
        subText: mySeatColor === 1 ? '흑' : '백',
        bigHtml: _formatClock(clocks[mySeatColor]),
        isTurn: !gameOver && currentTurn === mySeatColor
      });
    }

    if (window.App && typeof window.App.updateInGameTurn === 'function') {
      window.App.updateInGameTurn(currentTurn === 1 ? 'black' : 'white');
    }
  }

  function _renderBoard() {
    if (!_stonesLayer) return;
    const parts = [];

    for (let r = 0; r < BOARD_SIZE; r++) {
      for (let c = 0; c < BOARD_SIZE; c++) {
        const val = board[r][c];
        if (!val) continue;
        const cx = PAD + c * STEP;
        const cy = PAD + r * STEP;
        const fillUrl = val === 1 ? 'url(#gm-sb)' : 'url(#gm-sw)';
        parts.push(`<circle cx="${cx + 1.5}" cy="${cy + 3}" r="22.5" fill="#2f1e00" opacity=".3"/>`);
        parts.push(`<circle cx="${cx}" cy="${cy}" r="22.5" fill="${fillUrl}"/>`);
      }
    }

    if (lastMove && board[lastMove.row] && board[lastMove.row][lastMove.col] !== 0) {
      const lx = PAD + lastMove.col * STEP;
      const ly = PAD + lastMove.row * STEP;
      const lastColor = board[lastMove.row][lastMove.col];
      const ringStroke = lastColor === 1 ? '#ffffff' : '#16181b';
      parts.push(`<circle cx="${lx}" cy="${ly}" r="8" fill="none" stroke="${ringStroke}" stroke-width="2.6"/>`);
    }

    if (pendingMove && !gameOver && board[pendingMove.row] && board[pendingMove.row][pendingMove.col] === 0) {
      const isDev = !!(_context && _context.isDevMode);
      const previewColor = isDev ? currentTurn : myColor;
      if (previewColor === 1 || previewColor === 2) {
        const px = PAD + pendingMove.col * STEP;
        const py = PAD + pendingMove.row * STEP;
        if (previewColor === 1) {
          parts.push(`<circle cx="${px}" cy="${py}" r="21" fill="#16181b" fill-opacity=".45" stroke="#16181b" stroke-width="3"/>`);
        } else {
          parts.push(`<circle cx="${px}" cy="${py}" r="21" fill="#ffffff" fill-opacity=".76" stroke="#16181b" stroke-width="3" stroke-dasharray="6 4"/>`);
        }
      }
    }

    _stonesLayer.innerHTML = parts.join('');
  }

  function _renderActionPrompt() {
    if (!_rootEl) return;
    const titleEl = _rootEl.querySelector('#gm-prompt-title');
    const subEl = _rootEl.querySelector('#gm-prompt-sub');
    const confirmBtn = _rootEl.querySelector('#btn-gm-confirm');

    const isDev = !!(_context && _context.isDevMode);
    const players = (_context && _context.players) || [];
    const curPlayerName = currentTurn === 1 ? (players[0]?.name || '흑') : (players[1]?.name || '백');
    const canAct = !gameOver && (isDev || currentTurn === myColor);
    const hasPreview = canAct && !!pendingMove;

    if (confirmBtn) {
      confirmBtn.classList.toggle('hidden', !hasPreview);
    }

    if (!titleEl || !subEl) return;

    if (gameOver) {
      titleEl.textContent = '대국이 끝났어요';
      subEl.textContent = '결과를 확인해 주세요.';
    } else if (myColor === 0 && !isDev) {
      titleEl.textContent = `${curPlayerName}님 차례예요`;
      subEl.textContent = '관전하고 있어요.';
    } else if (hasPreview) {
      titleEl.textContent = '여기에 둘까요?';
      subEl.textContent = '같은 자리를 한 번 더 눌러도 됩니다.';
    } else if (canAct) {
      titleEl.textContent = isDev
        ? `${curPlayerName}(${currentTurn === 1 ? '흑' : '백'}) 차례예요`
        : '돌을 놓을 자리를 눌러 주세요';
      subEl.textContent = '한 번 누르면 놓을 자리가 미리 보입니다.';
    } else {
      titleEl.textContent = `${curPlayerName}님 차례예요`;
      subEl.textContent = '상대가 돌을 고르고 있어요.';
    }
  }

  function _getBoardPos(clientX, clientY) {
    const rect = _svgEl.getBoundingClientRect();
    const scaleX = VIEW_SIZE / rect.width;
    const scaleY = VIEW_SIZE / rect.height;
    const x = (clientX - rect.left) * scaleX;
    const y = (clientY - rect.top) * scaleY;
    return {
      row: Math.round((y - PAD) / STEP),
      col: Math.round((x - PAD) / STEP)
    };
  }

  function _handleClick(e) {
    if (Date.now() - _lastTouchPlaceAt < 400) return;
    _handleBoardTap(e.clientX, e.clientY);
  }

  function _handleTouchStart(e) {
    if (!e.touches || e.touches.length !== 1) {
      touchStartPos = null;
      touchMoved = true;
      return;
    }
    const t = e.touches[0];
    touchStartPos = { x: t.clientX, y: t.clientY };
    touchMoved = false;
  }

  function _handleTouchMove(e) {
    if (!touchStartPos || !e.touches || e.touches.length !== 1) {
      touchMoved = true;
      return;
    }
    const t = e.touches[0];
    if (Math.hypot(t.clientX - touchStartPos.x, t.clientY - touchStartPos.y) > 10) {
      touchMoved = true;
    }
  }

  function _handleTouch(e) {
    const wasMoved = touchMoved || !touchStartPos || (e.changedTouches && e.changedTouches.length !== 1);
    const start = touchStartPos;
    touchStartPos = null;
    touchMoved = false;

    if (wasMoved) return;
    const touch = e.changedTouches[0];
    if (start && Math.hypot(touch.clientX - start.x, touch.clientY - start.y) > 10) return;

    e.preventDefault();
    _lastTouchPlaceAt = Date.now();
    _handleBoardTap(touch.clientX, touch.clientY);
  }

  function _handleBoardTap(clientX, clientY) {
    if (gameOver) return;
    const isDev = !!(_context && _context.isDevMode);
    if (!isDev && currentTurn !== myColor) return;
    const { row, col } = _getBoardPos(clientX, clientY);
    if (row < 0 || row >= BOARD_SIZE || col < 0 || col >= BOARD_SIZE) return;
    if (board[row][col] !== 0) return;

    if (pendingMove && pendingMove.row === row && pendingMove.col === col) {
      _confirmPendingMove();
      return;
    }

    pendingMove = { row, col };
    _renderBoard();
    _renderActionPrompt();
  }

  function _confirmPendingMove() {
    if (gameOver || !pendingMove) return;
    const isDev = !!(_context && _context.isDevMode);
    if (!isDev && currentTurn !== myColor) return;
    const { row, col } = pendingMove;
    pendingMove = null;
    _tryPlace(row, col);
  }

  function _tryPlace(row, col) {
    if (row < 0 || row >= BOARD_SIZE || col < 0 || col >= BOARD_SIZE) return;
    if (board[row][col] !== 0) return;

    const isDev = !!(_context && _context.isDevMode);
    const colorToPlace = isDev ? currentTurn : myColor;
    _placeStone(row, col, colorToPlace);
    if (!isDev) P2P.send({ type: 'gomoku_move', row, col, clocks: { ...clocks } });
  }

  function _placeStone(row, col, color) {
    board[row][col] = color;
    lastMove = { row, col };
    pendingMove = null;
    moveCount += 1;

    const won = _checkWin(row, col, color);
    if (won) {
      _renderAll();
      if (typeof Sound !== 'undefined') {
        if (typeof Sound.play === 'function') Sound.play('stone.five');
        else Sound.playStone();
      }
      const isDev = !!(_context && _context.isDevMode);
      const players = (_context && _context.players) || [];
      const winnerName = color === 1 ? (players[0]?.name || '흑') : (players[1]?.name || '백');
      const colorLabel = color === 1 ? '흑' : '백';
      _finishGame(color === myColor, isDev ? `${winnerName}(${colorLabel}) 5목 완성 승리!` : undefined);
      return;
    }

    if (typeof Sound !== 'undefined') Sound.playStone();
    currentTurn = currentTurn === 1 ? 2 : 1;
    _renderAll();
  }

  function _finishGame(iWon, reason) {
    if (gameOver) return;
    gameOver = true;
    pendingMove = null;
    if (_clockInterval) { clearInterval(_clockInterval); _clockInterval = null; }
    _renderAll();
    if (typeof Sound !== 'undefined') {
      if (iWon && Sound.playWin) Sound.playWin();
      else if (Sound.playLose) Sound.playLose();
    }
    if (_finishTimer) clearTimeout(_finishTimer);
    _finishTimer = setTimeout(() => {
      _finishTimer = null;
      _onResult && _onResult(iWon, reason);
    }, 600);
  }

  function removePlayer(playerId) {
    if (gameOver) return;
    const players = (_context && _context.players) || [];
    const pIdx = players.findIndex(p => String(p.id) === String(playerId));
    if (pIdx !== 0 && pIdx !== 1) return;
    const remainingColor = pIdx === 0 ? 2 : 1;
    const remainingPlayer = players[pIdx === 0 ? 1 : 0];
    const iWon = myColor === remainingColor;
    const reason = iWon
      ? '상대방이 나가서 승리했어요!'
      : `${remainingPlayer ? remainingPlayer.name : '상대방'} 승리! (상대방 퇴장)`;
    _finishGame(iWon, reason);
  }

  function _resign(isLocal) {
    if (isLocal) {
      const isDev = !!(_context && _context.isDevMode);
      const resignerColor = isDev ? currentTurn : myColor;
      if (!isDev) P2P.send({ type: 'gomoku_resign', resignerColor });
      const iWon = resignerColor !== myColor;
      _finishGame(iWon, iWon ? '상대방이 기권하여 승리했습니다!' : '기권하여 패배했습니다.');
    }
  }

  function _checkWin(row, col, color) {
    const dirs = [[0, 1], [1, 0], [1, 1], [1, -1]];
    for (const [dr, dc] of dirs) {
      let count = 1;
      for (let step = 1; step < 5; step++) {
        const r = row + dr * step;
        const c = col + dc * step;
        if (r < 0 || r >= BOARD_SIZE || c < 0 || c >= BOARD_SIZE || board[r][c] !== color) break;
        count++;
      }
      for (let step = 1; step < 5; step++) {
        const r = row - dr * step;
        const c = col - dc * step;
        if (r < 0 || r >= BOARD_SIZE || c < 0 || c >= BOARD_SIZE || board[r][c] !== color) break;
        count++;
      }
      if (count >= 5) return true;
    }
    return false;
  }

  function _recountMoves() {
    let n = 0;
    for (let r = 0; r < BOARD_SIZE; r++) {
      for (let c = 0; c < BOARD_SIZE; c++) {
        if (board[r] && board[r][c]) n++;
      }
    }
    return n;
  }

  function _onMessage(data, senderId) {
    if (!data || typeof data !== 'object') return;
    const isHost = typeof P2P !== 'undefined' && typeof P2P.isHost === 'function' && P2P.isHost();
    const players = (_context && _context.players) || [];

    if (data.type === 'GOMOKU_SYNC_STATE') {
      if (Array.isArray(data.board)) board = data.board;
      if (typeof data.currentTurn === 'number') currentTurn = data.currentTurn;
      if (typeof data.gameOver === 'boolean') gameOver = data.gameOver;
      moveCount = _recountMoves();
      _renderAll();
    } else if (data.type === 'gomoku_snapshot') {
      board = data.board || board;
      currentTurn = typeof data.currentTurn === 'number' ? data.currentTurn : currentTurn;
      lastMove = data.lastMove || null;
      if (data.clocks && typeof data.clocks === 'object') {
        if (typeof data.clocks[1] === 'number') clocks[1] = data.clocks[1];
        if (typeof data.clocks[2] === 'number') clocks[2] = data.clocks[2];
      }
      pendingMove = null;
      gameOver = !!data.gameOver;
      moveCount = _recountMoves();
      _renderAll();
    } else if (data.type === 'gomoku_move') {
      if (gameOver) return;
      if (!Number.isInteger(data.row) || !Number.isInteger(data.col) ||
          data.row < 0 || data.row >= BOARD_SIZE || data.col < 0 || data.col >= BOARD_SIZE) return;
      if (isHost && senderId && senderId !== 'host') {
        const expectedPlayer = currentTurn === 1 ? players[0] : players[1];
        if (!expectedPlayer || String(expectedPlayer.id) !== String(senderId) || currentTurn === myColor) return;
      }
      if (data.clocks && typeof data.clocks === 'object') {
        if (typeof data.clocks[1] === 'number') clocks[1] = data.clocks[1];
        if (typeof data.clocks[2] === 'number') clocks[2] = data.clocks[2];
      }
      _placeStone(data.row, data.col, currentTurn);
    } else if (data.type === 'gomoku_resign') {
      let resignerColor = data.resignerColor;
      if (isHost && senderId && senderId !== 'host') {
        const pIdx = players.findIndex(p => String(p.id) === String(senderId));
        if (pIdx !== 0 && pIdx !== 1) return;
        resignerColor = pIdx === 0 ? 1 : 2;
      }
      _finishGame(resignerColor !== myColor, '상대방이 기권하여 승리했습니다!');
    } else if (data.type === 'gomoku_rematch') {
      _doRematch();
    }
  }

  function sendSnapshotTo(targetPeerId) {
    if (typeof P2P !== 'undefined' && P2P.isHost && P2P.isHost()) {
      P2P.send({
        type: 'gomoku_snapshot',
        board,
        currentTurn,
        lastMove,
        clocks: { ...clocks },
        gameOver
      }, targetPeerId);
    }
  }

  function rematch() {
    P2P.send({ type: 'gomoku_rematch' });
    _doRematch();
  }

  function _doRematch() {
    const container = document.getElementById('game-content');
    if (container) init(container, _onResult, _context);
  }

  function _cleanupTimers() {
    if (_finishTimer) {
      clearTimeout(_finishTimer);
      _finishTimer = null;
    }
    if (_clockInterval) {
      clearInterval(_clockInterval);
      _clockInterval = null;
    }
    if (typeof _chatCleanup === 'function') {
      _chatCleanup();
      _chatCleanup = null;
    }
  }

  function destroy() {
    _cleanupTimers();
    if (_svgEl) {
      _svgEl.removeEventListener('click', _handleClick);
      _svgEl.removeEventListener('touchstart', _handleTouchStart);
      _svgEl.removeEventListener('touchmove', _handleTouchMove);
      _svgEl.removeEventListener('touchend', _handleTouch);
    }
    P2P.offMessage(_onMessage);
    pendingMove = null;
    lastMove = null;
    _svgEl = null;
    _stonesLayer = null;
    _rootEl = null;
    _container = null;
  }

  return { init, rematch, destroy, sendSnapshotTo, removePlayer };
})();
