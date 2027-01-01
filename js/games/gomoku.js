/**
 * gomoku.js - 오목 (반응형 유동적 바둑판 & 간결한 흑/백 표기 & 셔플 지원)
 * P2P: { type:'gomoku_move', row, col } | { type:'gomoku_rematch' }
 */
const GomokuGame = (() => {
  const BOARD_SIZE = 15;
  const CELL = 56;
  const STONE_R = 24;
  const PADDING = 34;
  const CANVAS_SIZE = PADDING * 2 + CELL * (BOARD_SIZE - 1); // 852px

  let canvas, ctx;
  let board = [];          // 0=빈칸, 1=흑, 2=백
  let myColor = 1;         // 1=흑, 2=백
  let currentTurn = 1;     // 현재 턴 (1 또는 2)
  let gameOver = false;
  let lastMove = null;     // { row, col } 마지막에 둔 돌
  let pendingMove = null;  // { row, col } 착수 확인 대기 위치
  let touchStartPos = null;
  let touchMoved = false;
  let _lastTouchPlaceAt = 0;
  let _finishTimer = null;
  let resizeObserver = null;
  let _onResult = null;
  let _context = null;

  const _escHtml = (s) => (window.ArcadeSanitize && window.ArcadeSanitize.escapeHtml)
    ? window.ArcadeSanitize.escapeHtml(s)
    : String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#039;');

  function init(container, onResult, context) {
    _onResult = onResult;
    _context = context || {};

    const players = _context.players || [];
    const myId = _context.myId || '';
    const isDev = !!(_context && _context.isDevMode);
    const isPlayer0Me = (players.length > 0 && String(players[0].id) === String(myId));
    const isPlayer1Me = (players.length > 1 && String(players[1].id) === String(myId));

    // 🎯 0번 플레이어가 무조건 흑(1, 선공), 1번 플레이어가 백(2, 후공)
    const amISpectator = !isDev && (!!(_context && _context.isSpectator) || (!isPlayer0Me && !isPlayer1Me));
    myColor = amISpectator ? 0 : (isPlayer1Me ? 2 : 1);
    currentTurn = 1; // 1 = 흑 선공
    gameOver = false;
    lastMove = null;
    pendingMove = null;
    touchStartPos = null;
    touchMoved = false;
    _lastTouchPlaceAt = 0;
    if (_finishTimer) { clearTimeout(_finishTimer); _finishTimer = null; }
    board = Array.from({ length: BOARD_SIZE }, () => new Array(BOARD_SIZE).fill(0));

    const p0Name = _escHtml(players[0] ? players[0].name : '플레이어1');
    const p1Name = _escHtml(players[1] ? players[1].name : '플레이어2');

    container.innerHTML = `
      <div class="gomoku-wrap">
        <!-- 상단 HUD 바: 턴 인디케이터 & 우측 기권 버튼 (통일 규격) -->
        <div class="gomoku-header-area game-hud-bar">
          <div class="turn-indicator" id="gm-turn-indicator">
            <span class="turn-label" id="gm-turn-label">
              <i class="fa-solid fa-circle"></i>
              <span id="gm-turn-text">내 턴</span>
            </span>
          </div>
          <div class="gomoku-header-actions game-hud-group">
            <button type="button" class="btn btn-primary btn-sm hidden" id="btn-gm-confirm" title="선택한 자리에 돌 놓기">
              <i class="fa-solid fa-check"></i>
              <span>여기에 두기</span>
            </button>
            <button type="button" class="btn-game-resign" id="btn-gm-resign" title="대국 기권">
              <i class="fa-regular fa-flag"></i>
              <span>기권</span>
            </button>
          </div>
        </div>
        <div class="gomoku-canvas-wrap" id="gm-canvas-wrap">
          <canvas id="gomoku-canvas" width="${CANVAS_SIZE}" height="${CANVAS_SIZE}"></canvas>
        </div>
        <div class="gomoku-info-card">
          <span class="gm-match-side"><span class="gm-stone-dot is-black"></span><b>흑 선공</b> ${p0Name}</span>
          <span class="gm-vs-pill">VS</span>
          <span class="gm-match-side"><span class="gm-stone-dot is-white"></span><b>백 후공</b> ${p1Name}</span>
        </div>
      </div>
    `;

    canvas = container.querySelector('#gomoku-canvas');
    ctx = canvas.getContext('2d');

    _setupCanvasSize();
    window.addEventListener('resize', _setupCanvasSize);

    const wrap = document.getElementById('gm-canvas-wrap');
    if (wrap && window.ResizeObserver) {
      resizeObserver = new ResizeObserver(() => {
        _setupCanvasSize();
      });
      resizeObserver.observe(wrap);
    }

    canvas.addEventListener('click', _handleClick);
    canvas.addEventListener('touchstart', _handleTouchStart, { passive: true });
    canvas.addEventListener('touchmove', _handleTouchMove, { passive: true });
    canvas.addEventListener('touchend', _handleTouch, { passive: false });

    const confirmBtn = document.getElementById('btn-gm-confirm');
    if (confirmBtn) {
      confirmBtn.addEventListener('click', () => _confirmPendingMove());
    }

    _updateTurnIndicator();
    _updatePendingActionUI();
    _draw();

    const resignBtn = document.getElementById('btn-gm-resign');
    if (resignBtn) {
      if (amISpectator) {
        resignBtn.classList.add('hidden');
      } else {
        resignBtn.addEventListener('click', async () => {
          if (gameOver) return;
          const ok = window.showConfirmDialog ? await window.showConfirmDialog({
            title: '기권 확인',
            message: '정말로 기권하시겠습니까? 즉시 패배 처리됩니다.',
            confirmText: '기권',
            cancelText: '취소',
            icon: 'fa-regular fa-flag',
            isDanger: true
          }) : confirm('정말로 기권하시겠습니까?');
          if (ok) {
            _resign(true);
          }
        });
      }
    }

    P2P.offMessage(_onMessage);
    P2P.onMessage(_onMessage);
  }

  function _setupCanvasSize() {
    if (!canvas) return;
    const wrap = document.getElementById('gm-canvas-wrap');
    if (!wrap) return;

    const rect = wrap.getBoundingClientRect();
    const size = Math.floor(Math.min(rect.width, rect.height) || rect.width || 600);

    if (size > 0) {
      canvas.style.width = size + 'px';
      canvas.style.height = size + 'px';
    }
    _draw();
  }

  function _draw() {
    if (!ctx) return;
    ctx.clearRect(0, 0, CANVAS_SIZE, CANVAS_SIZE);

    ctx.fillStyle = '#e8c182';
    ctx.fillRect(0, 0, CANVAS_SIZE, CANVAS_SIZE);

    ctx.strokeStyle = '#3d270a';
    ctx.lineWidth = 3;
    ctx.strokeRect(PADDING - 2, PADDING - 2, (BOARD_SIZE - 1) * CELL + 4, (BOARD_SIZE - 1) * CELL + 4);

    ctx.strokeStyle = '#5c3d16';
    ctx.lineWidth = 1.5;
    for (let i = 0; i < BOARD_SIZE; i++) {
      const x = PADDING + i * CELL;
      const y = PADDING + i * CELL;
      ctx.beginPath();
      ctx.moveTo(x, PADDING);
      ctx.lineTo(x, PADDING + (BOARD_SIZE - 1) * CELL);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(PADDING, y);
      ctx.lineTo(PADDING + (BOARD_SIZE - 1) * CELL, y);
      ctx.stroke();
    }

    const starPoints = [3, 7, 11];
    ctx.fillStyle = '#6b4618';
    for (const r of starPoints) {
      for (const c of starPoints) {
        const px = PADDING + c * CELL;
        const py = PADDING + r * CELL;
        ctx.beginPath();
        ctx.arc(px, py, 5, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    for (let r = 0; r < BOARD_SIZE; r++) {
      for (let c = 0; c < BOARD_SIZE; c++) {
        if (board[r][c] !== 0) {
          _drawStone(r, c, board[r][c]);
        }
      }
    }

    if (lastMove && board[lastMove.row] && board[lastMove.row][lastMove.col] !== 0) {
      _drawLastMoveMarker(lastMove.row, lastMove.col, board[lastMove.row][lastMove.col]);
    }

    if (pendingMove && !gameOver && board[pendingMove.row] && board[pendingMove.row][pendingMove.col] === 0) {
      const isDev = !!(_context && _context.isDevMode);
      const previewColor = isDev ? currentTurn : myColor;
      if (previewColor === 1 || previewColor === 2) {
        _drawPreviewStone(pendingMove.row, pendingMove.col, previewColor);
      }
    }
  }

  function _drawLastMoveMarker(row, col, color) {
    const cx = PADDING + col * CELL;
    const cy = PADDING + row * CELL;
    ctx.save();
    ctx.strokeStyle = color === 1 ? '#fbbf24' : '#ef4444';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(cx, cy, STONE_R * 0.42, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = color === 1 ? '#fbbf24' : '#ef4444';
    ctx.beginPath();
    ctx.arc(cx, cy, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function _drawPreviewStone(row, col, color) {
    const cx = PADDING + col * CELL;
    const cy = PADDING + row * CELL;
    const isBlack = color === 1;
    ctx.save();
    ctx.globalAlpha = 0.55;
    ctx.fillStyle = isBlack ? '#18181b' : '#ffffff';
    ctx.beginPath();
    ctx.arc(cx, cy, STONE_R, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 0.95;
    ctx.strokeStyle = '#2563eb';
    ctx.lineWidth = 3;
    ctx.setLineDash([6, 4]);
    ctx.stroke();
    ctx.restore();
  }

  function _drawStone(row, col, color) {
    const cx = PADDING + col * CELL;
    const cy = PADDING + row * CELL;
    const isBlack = color === 1;

    // 캐주얼 하드 잉크 그림자 (블러 없음)
    ctx.fillStyle = 'rgba(17, 17, 17, 0.28)';
    ctx.beginPath();
    ctx.arc(cx + 2, cy + 2, STONE_R, 0, Math.PI * 2);
    ctx.fill();

    // 단색 바둑돌 + 두꺼운 잉크 외곽선
    ctx.fillStyle = isBlack ? '#18181b' : '#ffffff';
    ctx.beginPath();
    ctx.arc(cx, cy, STONE_R, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = '#111111';
    ctx.lineWidth = 2.2;
    ctx.stroke();

    // 심플한 벡터 포인트 하이라이트
    ctx.fillStyle = isBlack ? '#52525b' : '#e2e8f0';
    ctx.beginPath();
    ctx.arc(cx - STONE_R * 0.32, cy - STONE_R * 0.32, STONE_R * 0.2, 0, Math.PI * 2);
    ctx.fill();
  }

  function _getBoardPos(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    const scaleX = CANVAS_SIZE / rect.width;
    const scaleY = CANVAS_SIZE / rect.height;
    const x = (clientX - rect.left) * scaleX;
    const y = (clientY - rect.top) * scaleY;
    const col = Math.round((x - PADDING) / CELL);
    const row = Math.round((y - PADDING) / CELL);
    return { row, col };
  }

  function _updatePendingActionUI() {
    const confirmBtn = document.getElementById('btn-gm-confirm');
    if (!confirmBtn) return;
    const isDev = !!(_context && _context.isDevMode);
    const canPlace = !gameOver && (isDev || currentTurn === myColor) && !!pendingMove;
    confirmBtn.classList.toggle('hidden', !canPlace);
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
    if (start && Math.hypot(touch.clientX - start.x, touch.clientY - start.y) > 10) {
      return;
    }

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
    _updatePendingActionUI();
    _draw();
  }

  function _confirmPendingMove() {
    if (gameOver || !pendingMove) return;
    const isDev = !!(_context && _context.isDevMode);
    if (!isDev && currentTurn !== myColor) return;
    const { row, col } = pendingMove;
    pendingMove = null;
    _updatePendingActionUI();
    _tryPlace(row, col);
  }

  function _tryPlace(row, col) {
    if (row < 0 || row >= BOARD_SIZE || col < 0 || col >= BOARD_SIZE) return;
    if (board[row][col] !== 0) return;

    const isDev = !!(_context && _context.isDevMode);
    const colorToPlace = isDev ? currentTurn : myColor;
    _placeStone(row, col, colorToPlace);
    if (!isDev) P2P.send({ type: 'gomoku_move', row, col });
  }

  function _placeStone(row, col, color) {
    board[row][col] = color;
    lastMove = { row, col };
    pendingMove = null;
    _updatePendingActionUI();
    _draw();

    const won = _checkWin(row, col, color);
    if (won) {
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
    _updateTurnIndicator();
    _updatePendingActionUI();
  }

  function _finishGame(iWon, reason) {
    if (gameOver) return;
    gameOver = true;
    pendingMove = null;
    _updatePendingActionUI();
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
    const iWon = (myColor === remainingColor);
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
      const iWon = (resignerColor !== myColor);
      _finishGame(iWon, iWon ? '상대방이 기권하여 승리했습니다!' : '기권하여 패배했습니다.');
    }
  }

  function _checkWin(row, col, color) {
    const dirs = [[0,1],[1,0],[1,1],[1,-1]];
    for (const [dr, dc] of dirs) {
      let count = 1;
      for (let step = 1; step < 5; step++) {
        const r = row + dr * step, c = col + dc * step;
        if (r < 0 || r >= BOARD_SIZE || c < 0 || c >= BOARD_SIZE || board[r][c] !== color) break;
        count++;
      }
      for (let step = 1; step < 5; step++) {
        const r = row - dr * step, c = col - dc * step;
        if (r < 0 || r >= BOARD_SIZE || c < 0 || c >= BOARD_SIZE || board[r][c] !== color) break;
        count++;
      }
      if (count >= 5) return true;
    }
    return false;
  }

  function _updateTurnIndicator() {
    const label = document.getElementById('gm-turn-label');
    if (!label) return;

    if (window.App && typeof window.App.updateInGameTurn === 'function') {
      window.App.updateInGameTurn(currentTurn === 1 ? 'black' : 'white');
    }

    const isDev = !!(_context && _context.isDevMode);
    const isMyTurn = currentTurn === myColor;
    const colorName = currentTurn === 1 ? '흑' : '백';
    const players = (_context && _context.players) || [];
    const turnName = currentTurn === 1 ? (players[0]?.name || '플레이어1') : (players[1]?.name || '플레이어2');
    label.className = 'turn-label ' + ((isDev || isMyTurn) ? 'my-turn' : 'opp-turn');
    const text = isDev
      ? `${isMyTurn ? '내' : turnName} 턴 (${colorName})`
      : (myColor === 0 ? `${colorName} 턴` : (isMyTurn ? '내 턴' : '상대 턴'));
    label.innerHTML = `<i class="fa-solid fa-circle"></i> <span></span>`;
    label.querySelector('span').textContent = text;
  }

  function _onMessage(data, senderId) {
    if (!data || typeof data !== 'object') return;
    const isHost = typeof P2P !== 'undefined' && typeof P2P.isHost === 'function' && P2P.isHost();
    const players = (_context && _context.players) || [];

    if (data.type === 'GOMOKU_SYNC_STATE') {
      if (Array.isArray(data.board)) board = data.board;
      if (typeof data.currentTurn === 'number') currentTurn = data.currentTurn;
      if (typeof data.gameOver === 'boolean') gameOver = data.gameOver;
    } else if (data.type === 'gomoku_snapshot') {
      board = data.board || board;
      currentTurn = (typeof data.currentTurn === 'number') ? data.currentTurn : currentTurn;
      lastMove = data.lastMove || null;
      pendingMove = null;
      gameOver = !!data.gameOver;
      _updateTurnIndicator();
      _updatePendingActionUI();
      _draw();
    } else if (data.type === 'gomoku_move') {
      if (gameOver) return;
      if (!Number.isInteger(data.row) || !Number.isInteger(data.col) ||
          data.row < 0 || data.row >= BOARD_SIZE || data.col < 0 || data.col >= BOARD_SIZE) return;
      if (isHost && senderId && senderId !== 'host') {
        const expectedPlayer = currentTurn === 1 ? players[0] : players[1];
        if (!expectedPlayer || String(expectedPlayer.id) !== String(senderId) || currentTurn === myColor) return;
      }
      _placeStone(data.row, data.col, currentTurn);
    } else if (data.type === 'gomoku_resign') {
      let resignerColor = data.resignerColor;
      if (isHost && senderId && senderId !== 'host') {
        const pIdx = players.findIndex(p => String(p.id) === String(senderId));
        if (pIdx !== 0 && pIdx !== 1) return; // 관전자/제3자 기권 위조 차단
        resignerColor = (pIdx === 0) ? 1 : 2;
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
        board: board,
        currentTurn: currentTurn,
        lastMove: lastMove,
        gameOver: gameOver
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

  function destroy() {
    window.removeEventListener('resize', _setupCanvasSize);
    if (_finishTimer) {
      clearTimeout(_finishTimer);
      _finishTimer = null;
    }
    if (resizeObserver) {
      try { resizeObserver.disconnect(); } catch (err) { console.warn('[Gomoku] resizeObserver disconnect failed', err); }
      resizeObserver = null;
    }
    if (canvas) {
      canvas.removeEventListener('click', _handleClick);
      canvas.removeEventListener('touchstart', _handleTouchStart);
      canvas.removeEventListener('touchmove', _handleTouchMove);
      canvas.removeEventListener('touchend', _handleTouch);
    }
    P2P.offMessage(_onMessage);
    pendingMove = null;
    lastMove = null;
    canvas = null;
    ctx = null;
  }

  return { init, rematch, destroy, sendSnapshotTo, removePlayer };
})();
