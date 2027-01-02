/**
 * apple.js - 사과게임 (Apple Sum 10) GachiStage (.g.W.apple) 실시간 멀티플레이 레이스
 * - 별도 점수 카드 줄 제거, 사람 줄(.op)에 실시간 순위와 점수 통합 표시 (상대 클릭 시 실시간 보드 관전)
 * - PC 17×10 가로 판 / 모바일(≤760px) 10×17 세로 회전 판 자동 동기화
 * - 드래그 중 고른 사과의 합을 행동줄(.ac)에 덧셈 식으로 실시간 표시 (예: 3 + 2 + 5 = 10)
 */
const AppleGame = (() => {
  'use strict';

  const COLS = 17;
  const ROWS = 10;
  const CELL_SIZE = 60;       // 내부 고해상도 1020×600 (모바일 600×1020)
  const MINI_CELL_SIZE = 28;  // 상대 실시간 관전 모달 캔버스
  const TIME_LIMIT = 60;

  let _container = null;
  let _stageEl = null;
  let _onResult = null;
  let _context = null;

  let canvas = null;
  let ctx = null;
  let _viewerCanvas = null;
  let _viewerCtx = null;

  let grid = [];
  let rawGridData = null;
  let myId = '';
  let isHost = false;
  let score = 0;
  let isDragging = false;
  let activePointerId = null;
  let dragStart = null;
  let dragEnd = null;
  let timeLeft = TIME_LIMIT;
  let timerInterval = null;
  let gameOver = false;
  let animId = null;
  let _resizeObserver = null;

  let playersList = [];
  let playersScores = {}; // playerId -> { name, score }
  let playersBoards = {}; // playerId -> Set<"r,c">
  let _activeViewerPlayerId = null;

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

  function _isDevMode() {
    return Boolean(_context && _context.isDevMode);
  }

  function _isSpectator() {
    return Boolean(_context && _context.isSpectator && !_isDevMode());
  }

  function _isPortraitLayout() {
    const w = _stageEl ? _stageEl.clientWidth : (typeof window !== 'undefined' ? window.innerWidth : 1024);
    return w > 0 && w <= 760;
  }

  function _playAppleSfx(count) {
    try {
      if (typeof Sound === 'undefined') return;
      if (typeof Sound.play === 'function') {
        Sound.play(count >= 4 ? 'fruit.many' : 'apple');
      } else if (typeof Sound.playApplePop === 'function') {
        Sound.playApplePop();
      }
    } catch (err) {
      console.warn('[Apple] sfx warn:', err);
    }
  }

  /* ═══════════════════════════════════════════════════════════════
     초기화 & 정리
     ═══════════════════════════════════════════════════════════════ */
  function init(container, onResult, context) {
    _stopTimer();
    if (animId) { cancelAnimationFrame(animId); animId = null; }
    if (_resizeObserver) { _resizeObserver.disconnect(); _resizeObserver = null; }

    _container = container;
    _onResult = onResult;
    _context = context || {};

    isHost = Boolean((_context && (_context.isHost || _context.isDevMode)) || (typeof P2P !== 'undefined' && P2P.isHost()));
    myId = String((_context && _context.myId) || (typeof P2P !== 'undefined' && P2P.getMyId()) || (_isDevMode() ? 'dev-player' : 'me'));
    playersList = (Array.isArray(_context.players) && _context.players.length > 0)
      ? [..._context.players]
      : [{ id: myId, name: _context.myNickname || '호스트', isHost: true }];

    score = 0;
    timeLeft = TIME_LIMIT;
    gameOver = false;
    isDragging = false;
    activePointerId = null;
    dragStart = null;
    dragEnd = null;
    _activeViewerPlayerId = null;

    playersScores = {};
    playersBoards = {};
    playersList.forEach((p) => {
      playersScores[String(p.id)] = { name: p.name, score: 0 };
      playersBoards[String(p.id)] = new Set();
    });

    if (isHost) {
      _generateGrid();
      setTimeout(() => {
        if (!gameOver) _broadcastGrid();
      }, 50);
    } else {
      _generateGrid();
      if (typeof P2P !== 'undefined') P2P.send({ type: 'apple_req_grid' });
    }

    _buildLayout();
    _syncCanvasOrientation();
    _renderHeader();
    _renderPlayersRail();
    _updateActionFormula(null, false);
    _updateTimerBar();
    _draw();
    _startTimer();

    if (typeof P2P !== 'undefined' && typeof P2P.offMessage === 'function') {
      P2P.offMessage(_onMessage);
      P2P.onMessage(_onMessage);
    }
    window.addEventListener('resize', _onWindowResize);
    window.addEventListener('keydown', _onKeyDown);

    if (typeof ResizeObserver !== 'undefined' && _stageEl) {
      _resizeObserver = new ResizeObserver(() => {
        if (_syncCanvasOrientation()) _draw();
      });
      _resizeObserver.observe(_stageEl);
    }
  }

  function destroy() {
    gameOver = true;
    _stopTimer();
    _closeOpponentViewer();
    if (animId) { cancelAnimationFrame(animId); animId = null; }
    if (_resizeObserver) { _resizeObserver.disconnect(); _resizeObserver = null; }
    if (canvas) {
      canvas.removeEventListener('pointerdown', _onPointerDown);
      canvas.removeEventListener('pointermove', _onPointerMove);
      canvas.removeEventListener('pointerup', _onPointerUp);
      canvas.removeEventListener('pointercancel', _onPointerUp);
    }
    window.removeEventListener('resize', _onWindowResize);
    window.removeEventListener('keydown', _onKeyDown);
    if (typeof P2P !== 'undefined' && typeof P2P.offMessage === 'function') {
      P2P.offMessage(_onMessage);
    }
    _stageEl = null;
    canvas = null;
    ctx = null;
    _viewerCanvas = null;
    _viewerCtx = null;
  }

  /* ═══════════════════════════════════════════════════════════════
     GachiStage (.g.W.apple) 레이아웃
     ═══════════════════════════════════════════════════════════════ */
  function _buildLayout() {
    if (!_container) return;

    _container.innerHTML = `
      <div class="g W apple" id="apple-stage">
        <div class="in">
          <header class="hd">
            <h1>사과게임<span id="ap-time-sub">${TIME_LIMIT}초 남음</span></h1>
            <button type="button" data-gachi-act="rules">규칙</button>
            <button type="button" class="m" data-gachi-act="chat">채팅</button>
            <button type="button" data-gachi-act="exit">나가기</button>
          </header>

          <div class="op" id="ap-op-rail"></div>

          <main class="md" id="ap-md">
            <div class="ob" id="ap-ob">
              <canvas id="ap-board-canvas" width="${COLS * CELL_SIZE}" height="${ROWS * CELL_SIZE}" aria-label="사과 판"></canvas>
            </div>
          </main>

          <footer class="ac" id="ap-ac">
            <div class="tm"><i id="ap-timer-fill" style="width:100%"></i></div>
            <div class="tt">
              <h2 id="ap-ac-title">사과를 드래그해 보세요</h2>
              <p id="ap-ac-sub">합이 10이면 따요.</p>
            </div>
          </footer>

          <div class="ap-viewer-backdrop hidden" id="apple-opp-modal" role="dialog" aria-modal="true" aria-label="상대 실시간 화면">
            <div class="ap-viewer-card">
              <div class="ap-viewer-head">
                <div>
                  <h3 id="ap-opp-modal-name">상대 화면</h3>
                  <div class="ap-viewer-meta" id="ap-opp-modal-meta">0점 · 남은 사과 170개</div>
                </div>
                <button type="button" class="ap-viewer-close" id="btn-close-ap-opp">닫기</button>
              </div>
              <canvas class="ap-viewer-canvas" id="apple-opp-canvas" width="${COLS * MINI_CELL_SIZE}" height="${ROWS * MINI_CELL_SIZE}"></canvas>
            </div>
          </div>
        </div>
      </div>
    `;

    _stageEl = _container.querySelector('#apple-stage');
    canvas = _stageEl ? _stageEl.querySelector('#ap-board-canvas') : null;
    ctx = canvas ? canvas.getContext('2d', { alpha: false }) : null;
    _viewerCanvas = _stageEl ? _stageEl.querySelector('#apple-opp-canvas') : null;
    _viewerCtx = _viewerCanvas ? _viewerCanvas.getContext('2d', { alpha: false }) : null;

    if (window.GachiStage && _stageEl) {
      window.GachiStage.bindHeaderActions(_stageEl, { onRules: _openRules });
    }

    const rail = _stageEl && _stageEl.querySelector('#ap-op-rail');
    if (rail) {
      const activateSeat = (seat) => {
        if (!seat) return;
        const pid = seat.getAttribute('data-peer-id');
        if (pid && pid !== myId) openOpponentViewer(pid);
      };
      rail.addEventListener('click', (e) => {
        activateSeat(e.target.closest('.seat[data-peer-id]'));
      });
      rail.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        const seat = e.target.closest('.seat[data-peer-id]');
        if (!seat) return;
        e.preventDefault();
        activateSeat(seat);
      });
    }

    const modalEl = _stageEl && _stageEl.querySelector('#apple-opp-modal');
    if (modalEl) {
      modalEl.addEventListener('click', (e) => {
        if (e.target === modalEl || e.target.closest('#btn-close-ap-opp')) {
          _closeOpponentViewer();
        }
      });
    }

    if (canvas) {
      canvas.addEventListener('pointerdown', _onPointerDown);
      canvas.addEventListener('pointermove', _onPointerMove);
      canvas.addEventListener('pointerup', _onPointerUp);
      canvas.addEventListener('pointercancel', _onPointerUp);
    }
  }

  function _openRules() {
    if (!window.GachiStage || !_stageEl) return;
    window.GachiStage.openRulesModal(_stageEl, {
      id: 'ap-rules-modal',
      title: '사과게임 규칙',
      sections: [
        {
          heading: '진행 방식',
          lines: [
            '사과들을 사각형으로 드래그해 안쪽 숫자의 합이 딱 10이 되면 사과를 딸 수 있어요.',
            '모든 참가자가 똑같은 숫자 배열로 60초 동안 경쟁해요.'
          ]
        },
        {
          heading: '점수와 관전',
          lines: [
            '사과 1개를 딸 때마다 1점씩 올라가요. 60초가 끝났을 때 가장 점수가 높은 사람이 이겨요.',
            '참가자 목록에서 상대를 누르면 상대의 실시간 사과 판을 볼 수 있어요.'
          ]
        }
      ]
    });
  }

  function _syncCanvasOrientation() {
    if (!canvas || !_stageEl) return false;
    const portrait = _isPortraitLayout();
    _stageEl.classList.toggle('is-portrait', portrait);
    const dispCols = portrait ? ROWS : COLS;
    const dispRows = portrait ? COLS : ROWS;
    const targetW = dispCols * CELL_SIZE;
    const targetH = dispRows * CELL_SIZE;
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
      return true;
    }
    return false;
  }

  function _onWindowResize() {
    if (!canvas) return;
    _syncCanvasOrientation();
    _draw();
  }

  function _onKeyDown(e) {
    if (e.key === 'Escape' && _activeViewerPlayerId) {
      _closeOpponentViewer();
    }
  }

  /* ═══════════════════════════════════════════════════════════════
     그리드 생성 & 동기화
     ═══════════════════════════════════════════════════════════════ */
  function _generateGrid() {
    grid = [];
    rawGridData = [];
    for (let r = 0; r < ROWS; r++) {
      grid[r] = [];
      rawGridData[r] = [];
      for (let c = 0; c < COLS; c++) {
        const val = Math.floor(Math.random() * 9) + 1;
        grid[r][c] = { val, removed: false };
        rawGridData[r][c] = val;
      }
    }
  }

  function _broadcastGrid() {
    if (!rawGridData || _isDevMode() || typeof P2P === 'undefined') return;
    P2P.send({ type: 'apple_init_grid', rawGrid: rawGridData });
  }

  function _applyRawGrid(receivedRawGrid) {
    if (!Array.isArray(receivedRawGrid)) return;
    rawGridData = receivedRawGrid;
    grid = [];
    for (let r = 0; r < ROWS; r++) {
      grid[r] = [];
      for (let c = 0; c < COLS; c++) {
        const rawVal = receivedRawGrid[r] && receivedRawGrid[r][c];
        const val = Number.isInteger(rawVal) && rawVal >= 1 && rawVal <= 9 ? rawVal : (Math.floor(Math.random() * 9) + 1);
        grid[r][c] = { val, removed: false };
      }
    }
    _draw();
    if (_activeViewerPlayerId) _drawOpponentBoard();
  }

  /* ═══════════════════════════════════════════════════════════════
     렌더링 (헤더 · 사람 줄 순위/점수 · 행동줄 식 · 캔버스)
     ═══════════════════════════════════════════════════════════════ */
  function _renderHeader() {
    const sub = _stageEl && _stageEl.querySelector('#ap-time-sub');
    if (sub) sub.textContent = `${Math.max(0, timeLeft)}초 남음`;
  }

  function _renderPlayersRail() {
    const rail = _stageEl && _stageEl.querySelector('#ap-op-rail');
    if (!rail || !window.GachiStage) return;

    // 점수 내림차순으로 순위 계산 (동점은 동일 순위)
    const ranked = playersList.map((p) => ({
      player: p,
      id: String(p.id),
      score: playersScores[String(p.id)] ? playersScores[String(p.id)].score : 0
    })).sort((a, b) => b.score - a.score);

    const rankById = new Map();
    let lastScore = -1;
    let lastRank = 1;
    ranked.forEach((entry, idx) => {
      if (entry.score !== lastScore) {
        lastRank = idx + 1;
        lastScore = entry.score;
      }
      rankById.set(entry.id, lastRank);
    });

    rail.innerHTML = ranked.map((entry) => {
      const p = entry.player;
      const isMe = entry.id === myId;
      const rankNum = rankById.get(entry.id) || 1;
      const cardHtml = window.GachiStage.renderPlayerStrip({
        player: p,
        nameOverride: isMe ? '나' : p.name,
        subText: `${rankNum}등`,
        bigHtml: String(entry.score),
        isTurn: isMe,
        isOut: false
      });
      if (!isMe) {
        return cardHtml.replace('<div class="seat">', `<div class="seat" data-peer-id="${_escapeHtml(entry.id)}" tabindex="0" role="button" aria-label="${_escapeHtml(p.name)} 화면 보기" title="${_escapeHtml(p.name)} 화면 보기">`);
      }
      return cardHtml;
    }).join('');
  }

  function _getSelectionInfo(sel) {
    if (!sel) return { sum: 0, count: 0, values: [] };
    let sum = 0;
    const values = [];
    for (let r = sel.minR; r <= sel.maxR; r++) {
      for (let c = sel.minC; c <= sel.maxC; c++) {
        if (grid[r] && grid[r][c] && !grid[r][c].removed) {
          sum += grid[r][c].val;
          values.push(grid[r][c].val);
        }
      }
    }
    return { sum, count: values.length, values };
  }

  function _updateActionFormula(info, active) {
    const titleEl = _stageEl && _stageEl.querySelector('#ap-ac-title');
    const subEl = _stageEl && _stageEl.querySelector('#ap-ac-sub');
    if (!titleEl || !subEl) return;

    if (!active || !info || info.count === 0) {
      titleEl.textContent = _isSpectator() ? '관전 중이에요' : '사과를 드래그해 보세요';
      subEl.textContent = _isSpectator() ? '참가자를 누르면 실시간 사과 판을 볼 수 있어요.' : '합이 10이면 따요.';
      return;
    }

    const expr = info.values.length <= 6
      ? `${info.values.join(' + ')} = ${info.sum}`
      : `${info.values.slice(0, 4).join(' + ')} + … (${info.count}개) = ${info.sum}`;

    titleEl.textContent = expr;
    if (info.sum === 10) {
      subEl.textContent = '딱 10이에요! 손을 떼면 따요.';
    } else if (info.sum > 10) {
      subEl.textContent = '10을 넘었어요.';
    } else {
      subEl.textContent = '합이 10이면 따요.';
    }
  }

  function _updateTimerBar() {
    const fill = _stageEl && _stageEl.querySelector('#ap-timer-fill');
    if (!fill) return;
    const pct = Math.max(0, Math.min(100, Math.round((timeLeft / TIME_LIMIT) * 100)));
    fill.style.width = `${pct}%`;
  }

  function _requestDraw() {
    if (animId) return;
    animId = requestAnimationFrame(() => {
      animId = null;
      _draw();
    });
  }

  function _draw() {
    if (!ctx || !canvas) return;
    _syncCanvasOrientation();

    const portrait = _isPortraitLayout();

    // 시안 바탕색(#e9e6dc)과 자연스럽게 이어지는 무테두리 배경
    ctx.fillStyle = '#e9e6dc';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    const sel = _getSelectedRect();
    const selInfo = (sel && isDragging) ? _getSelectionInfo(sel) : null;
    _updateActionFormula(selInfo, Boolean(sel && isDragging));

    // 선택 사각형 (사과 뒤에 깔려 합 10일 때 먹색 #16181b 강조)
    if (sel && isDragging) {
      const sum = selInfo ? selInfo.sum : 0;
      const isMatch = sum === 10 && selInfo.count > 0;
      const isOver = sum > 10;

      const minDC = portrait ? (ROWS - 1 - sel.maxR) : sel.minC;
      const maxDC = portrait ? (ROWS - 1 - sel.minR) : sel.maxC;
      const minDR = portrait ? sel.minC : sel.minR;
      const maxDR = portrait ? sel.maxC : sel.maxR;

      const rx = minDC * CELL_SIZE;
      const ry = minDR * CELL_SIZE;
      const rw = (maxDC - minDC + 1) * CELL_SIZE;
      const rh = (maxDR - minDR + 1) * CELL_SIZE;

      if (isMatch) {
        ctx.fillStyle = '#16181b';
        ctx.fillRect(rx, ry, rw, rh);
      } else {
        ctx.fillStyle = isOver ? 'rgba(176, 42, 32, 0.14)' : 'rgba(22, 24, 27, 0.15)';
        ctx.fillRect(rx, ry, rw, rh);
        ctx.strokeStyle = isOver ? '#b02a20' : '#16181b';
        ctx.lineWidth = 3;
        ctx.strokeRect(rx + 1.5, ry + 1.5, rw - 3, rh - 3);
      }
    }

    // 사과 그리기
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const cell = grid[r] && grid[r][c];
        if (!cell || cell.removed) continue;
        const dc = portrait ? (ROWS - 1 - r) : c;
        const dr = portrait ? c : r;
        _drawAppleCell(ctx, dc * CELL_SIZE, dr * CELL_SIZE, CELL_SIZE, cell.val);
      }
    }
  }

  function _drawAppleCell(targetCtx, x, y, size, val) {
    const s = size / 60;
    targetCtx.save();
    targetCtx.translate(x, y);
    targetCtx.scale(s, s);

    // 시안 apple.html 과 동일한 깔끔한 빨간 사과 실루엣 + 꼭지
    targetCtx.fillStyle = '#c9332a';
    targetCtx.beginPath();
    targetCtx.moveTo(30, 13);
    targetCtx.bezierCurveTo(24, 8, 6, 9, 6, 28);
    targetCtx.bezierCurveTo(6, 42, 16, 54, 23, 54);
    targetCtx.bezierCurveTo(26, 54, 28, 52, 30, 52);
    targetCtx.bezierCurveTo(32, 52, 34, 54, 37, 54);
    targetCtx.bezierCurveTo(44, 54, 54, 42, 54, 28);
    targetCtx.bezierCurveTo(54, 9, 36, 8, 30, 13);
    targetCtx.closePath();
    targetCtx.fill();

    targetCtx.strokeStyle = '#3b2a14';
    targetCtx.lineWidth = 3.2;
    targetCtx.lineCap = 'round';
    targetCtx.beginPath();
    targetCtx.moveTo(30, 13);
    targetCtx.quadraticCurveTo(30, 7, 35, 3);
    targetCtx.stroke();

    targetCtx.fillStyle = '#ffffff';
    targetCtx.font = '700 30px Pretendard, "Noto Sans KR", sans-serif';
    targetCtx.textAlign = 'center';
    targetCtx.textBaseline = 'middle';
    targetCtx.fillText(String(val), 30, 34);
    targetCtx.restore();
  }

  /* ═══════════════════════════════════════════════════════════════
     드래그 입력 (마우스 · 터치 Pointer Events 통합)
     ═══════════════════════════════════════════════════════════════ */
  function _getGridPos(clientX, clientY) {
    if (!canvas) return { r: 0, c: 0 };
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return { r: 0, c: 0 };
    const portrait = _isPortraitLayout();
    const dispCols = portrait ? ROWS : COLS;
    const dispRows = portrait ? COLS : ROWS;
    const x = (clientX - rect.left) * (canvas.width / rect.width);
    const y = (clientY - rect.top) * (canvas.height / rect.height);
    const dc = Math.max(0, Math.min(dispCols - 1, Math.floor(x / CELL_SIZE)));
    const dr = Math.max(0, Math.min(dispRows - 1, Math.floor(y / CELL_SIZE)));
    return portrait ? { r: ROWS - 1 - dc, c: dr } : { r: dr, c: dc };
  }

  function _getSelectedRect() {
    if (!dragStart || !dragEnd) return null;
    return {
      minR: Math.min(dragStart.r, dragEnd.r),
      maxR: Math.max(dragStart.r, dragEnd.r),
      minC: Math.min(dragStart.c, dragEnd.c),
      maxC: Math.max(dragStart.c, dragEnd.c)
    };
  }

  function _onPointerDown(e) {
    if (gameOver || _isSpectator()) return;
    if (e.button && e.button !== 0) return;
    e.preventDefault();
    isDragging = true;
    activePointerId = e.pointerId;
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch (err) {
      console.warn('[Apple] setPointerCapture warn:', err);
    }
    dragStart = _getGridPos(e.clientX, e.clientY);
    dragEnd = dragStart;
    _draw();
  }

  function _onPointerMove(e) {
    if (!isDragging || gameOver) return;
    if (activePointerId !== null && e.pointerId !== activePointerId) return;
    e.preventDefault();
    dragEnd = _getGridPos(e.clientX, e.clientY);
    _requestDraw();
  }

  function _onPointerUp(e) {
    if (!isDragging || gameOver) return;
    if (activePointerId !== null && e.pointerId !== activePointerId) return;
    isDragging = false;
    activePointerId = null;
    _checkSum();
    dragStart = null;
    dragEnd = null;
    _draw();
  }

  function _checkSum() {
    const sel = _getSelectedRect();
    if (!sel) return;
    let sum = 0;
    const cells = [];
    for (let r = sel.minR; r <= sel.maxR; r++) {
      for (let c = sel.minC; c <= sel.maxC; c++) {
        if (grid[r] && grid[r][c] && !grid[r][c].removed) {
          sum += grid[r][c].val;
          cells.push({ r, c });
        }
      }
    }
    if (sum === 10 && cells.length > 0) {
      cells.forEach(({ r, c }) => { grid[r][c].removed = true; });
      score += cells.length;
      if (playersScores[myId]) playersScores[myId].score = score;
      if (!playersBoards[myId]) playersBoards[myId] = new Set();
      cells.forEach(({ r, c }) => playersBoards[myId].add(`${r},${c}`));

      _renderPlayersRail();
      if (!_isDevMode() && typeof P2P !== 'undefined') {
        P2P.send({ type: 'apple_score', playerId: myId, score, removedCells: cells });
      }
      _playAppleSfx(cells.length);
    }
  }

  /* ═══════════════════════════════════════════════════════════════
     상대 실시간 관전 모달
     ═══════════════════════════════════════════════════════════════ */
  function openOpponentViewer(playerId) {
    const pid = String(playerId || '');
    if (!pid || pid === myId) return;
    _activeViewerPlayerId = pid;
    const modal = _stageEl && _stageEl.querySelector('#apple-opp-modal');
    if (!modal) return;
    const pObj = playersList.find((p) => String(p.id) === pid);
    const nameEl = _stageEl.querySelector('#ap-opp-modal-name');
    if (nameEl) nameEl.textContent = `${pObj ? pObj.name : '상대'}님의 사과 판`;
    _updateViewerMeta();
    modal.classList.remove('hidden');
    _drawOpponentBoard();
  }

  function _closeOpponentViewer() {
    _activeViewerPlayerId = null;
    const modal = _stageEl && _stageEl.querySelector('#apple-opp-modal');
    if (modal) modal.classList.add('hidden');
  }

  function _updateViewerMeta() {
    if (!_activeViewerPlayerId || !_stageEl) return;
    const curScore = playersScores[_activeViewerPlayerId] ? playersScores[_activeViewerPlayerId].score : 0;
    const removedSet = playersBoards[_activeViewerPlayerId] || new Set();
    const remains = Math.max(0, ROWS * COLS - removedSet.size);
    const metaEl = _stageEl.querySelector('#ap-opp-modal-meta');
    if (metaEl) metaEl.textContent = `${curScore}점 · 남은 사과 ${remains}개`;
  }

  function _drawOpponentBoard() {
    if (!_viewerCtx || !_viewerCanvas || !_activeViewerPlayerId) return;
    _viewerCtx.fillStyle = '#e9e6dc';
    _viewerCtx.fillRect(0, 0, _viewerCanvas.width, _viewerCanvas.height);

    const removedSet = playersBoards[_activeViewerPlayerId] || new Set();
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        if (!removedSet.has(`${r},${c}`)) {
          const val = (rawGridData && rawGridData[r]) ? rawGridData[r][c] : (grid[r] ? grid[r][c].val : 1);
          _drawAppleCell(_viewerCtx, c * MINI_CELL_SIZE, r * MINI_CELL_SIZE, MINI_CELL_SIZE, val);
        }
      }
    }
  }

  /* ═══════════════════════════════════════════════════════════════
     타이머 · 종료 · P2P
     ═══════════════════════════════════════════════════════════════ */
  function _startTimer() {
    _stopTimer();
    timerInterval = setInterval(() => {
      if (gameOver) { _stopTimer(); return; }
      timeLeft = Math.max(0, timeLeft - 1);
      _renderHeader();
      _updateTimerBar();
      if (timeLeft <= 0) {
        _stopTimer();
        _endGame();
      }
    }, 1000);
  }

  function _stopTimer() {
    if (timerInterval) {
      clearInterval(timerInterval);
      timerInterval = null;
    }
  }

  function _endGame() {
    if (gameOver) return;
    gameOver = true;
    _stopTimer();
    _closeOpponentViewer();

    const leaderboard = playersList.map((p) => ({
      name: p.name,
      score: playersScores[String(p.id)] ? playersScores[String(p.id)].score : 0,
      id: p.id
    })).sort((a, b) => b.score - a.score);

    const isTie = leaderboard.length >= 2 && leaderboard[0].score === leaderboard[1].score;
    const myEntry = leaderboard.find((e) => String(e.id) === myId);
    const myScore = myEntry ? myEntry.score : score;

    if (isTie) {
      const topScore = leaderboard[0].score;
      const drawInfo = {
        isDraw: true,
        myScore,
        oppScore: topScore,
        reason: topScore === 0 ? '0 : 0 동점으로 무승부예요!' : `${topScore}점 동점으로 무승부예요!`
      };
      setTimeout(() => { if (_onResult) _onResult(false, drawInfo, leaderboard); }, 600);
      return;
    }

    const isWinner = !_isSpectator() && leaderboard.length > 0 && String(leaderboard[0].id) === myId;
    setTimeout(() => { if (_onResult) _onResult(isWinner, null, leaderboard); }, 600);
  }

  function _onMessage(data, senderId) {
    if (!data || typeof data !== 'object' || gameOver) return;

    if (data.type === 'apple_init_grid') {
      _applyRawGrid(data.rawGrid);
    } else if (data.type === 'apple_req_grid') {
      if (isHost) _broadcastGrid();
    } else if (data.type === 'apple_score') {
      const pId = String((isHost && senderId && senderId !== 'host') ? senderId : (data.playerId || ''));
      if (!playersScores[pId]) return;
      const safeScore = Number.isFinite(Number(data.score)) ? Math.max(0, Math.min(2000, Math.floor(Number(data.score)))) : 0;
      playersScores[pId].score = safeScore;

      if (!playersBoards[pId]) playersBoards[pId] = new Set();
      if (Array.isArray(data.removedCells)) {
        data.removedCells.slice(0, 200).forEach((cell) => {
          if (cell && Number.isInteger(cell.r) && Number.isInteger(cell.c)) {
            playersBoards[pId].add(`${cell.r},${cell.c}`);
          }
        });
      }

      if (isHost && senderId && senderId !== 'host' && typeof P2P !== 'undefined') {
        P2P.send({ ...data, playerId: pId, score: safeScore }, null, senderId);
      }

      _renderPlayersRail();
      if (_activeViewerPlayerId === pId) {
        _updateViewerMeta();
        _drawOpponentBoard();
      }
    } else if (data.type === 'apple_rematch') {
      _doRematch();
    }
  }

  function sendSnapshotTo(targetPeerId) {
    if (!isHost || !rawGridData || typeof P2P === 'undefined') return;
    P2P.send({ type: 'apple_init_grid', rawGrid: rawGridData }, targetPeerId || null);
  }

  function rematch() {
    if (typeof P2P !== 'undefined') P2P.send({ type: 'apple_rematch' });
    _doRematch();
  }

  function _doRematch() {
    _stopTimer();
    _closeOpponentViewer();
    const c = _container || document.getElementById('game-content');
    if (c) init(c, _onResult, _context);
  }

  function removePlayer(playerId) {
    if (gameOver || !playersList || playersList.length === 0) return;
    const idx = playersList.findIndex((p) => String(p.id) === String(playerId));
    if (idx === -1) return;

    playersList.splice(idx, 1);
    delete playersScores[String(playerId)];
    delete playersBoards[String(playerId)];
    if (_activeViewerPlayerId === String(playerId)) _closeOpponentViewer();

    if (playersList.length <= 1) {
      _stopTimer();
      gameOver = true;
      const winner = playersList[0];
      const iWon = !_isSpectator() && Boolean(winner && String(winner.id) === myId);
      const reason = iWon ? '상대방이 나가서 승리했어요!' : `${winner ? winner.name : '상대방'}님 승리!`;
      setTimeout(() => { if (_onResult) _onResult(iWon, reason); }, 650);
      return;
    }

    _renderPlayersRail();
  }

  function onSidebarRedrawn() {
    _renderPlayersRail();
  }

  /* ── 검증/디버그 훅 ── */
  const _debug = {
    getState: () => ({
      rows: ROWS,
      cols: COLS,
      score,
      timeLeft,
      isPortrait: _isPortraitLayout(),
      isDragging,
      formulaText: (_stageEl && _stageEl.querySelector('#ap-ac-title')?.textContent) || ''
    }),
    setDemoState: (demo) => {
      if (!demo) return;
      _stopTimer();
      if (Array.isArray(demo.players)) {
        playersList = [...demo.players];
        playersScores = {};
        playersBoards = {};
        playersList.forEach((p) => {
          playersScores[String(p.id)] = { name: p.name, score: (demo.scores && demo.scores[p.id]) || 0 };
          playersBoards[String(p.id)] = new Set();
        });
      }
      if (demo.myId) myId = String(demo.myId);
      if (playersScores[myId]) score = playersScores[myId].score;
      if (typeof demo.timeLeft === 'number') timeLeft = demo.timeLeft;
      if (demo.deterministic) {
        // 결정론적 시드 보드 + 일부 제거 + (5,4..6) = [3,2,5] 합 10 배치
        let seed = 42;
        const nextVal = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return (seed % 9) + 1; };
        grid = [];
        rawGridData = [];
        for (let r = 0; r < ROWS; r++) {
          grid[r] = [];
          rawGridData[r] = [];
          for (let c = 0; c < COLS; c++) {
            const val = nextVal();
            grid[r][c] = { val, removed: false };
            rawGridData[r][c] = val;
          }
        }
        grid[5][4].val = 3; rawGridData[5][4] = 3;
        grid[5][5].val = 2; rawGridData[5][5] = 2;
        grid[5][6].val = 5; rawGridData[5][6] = 5;
        const cleared = [
          [0, 9], [0, 10], [1, 2], [1, 3], [1, 4], [2, 13], [3, 13],
          [4, 7], [4, 8], [5, 7], [5, 8], [6, 0], [6, 1], [6, 2],
          [7, 12], [7, 13], [7, 14], [7, 15], [8, 3], [9, 3]
        ];
        cleared.forEach(([r, c]) => { grid[r][c].removed = true; });
      }
      if (demo.dragRect) {
        isDragging = true;
        dragStart = { r: demo.dragRect.r1, c: demo.dragRect.c1 };
        dragEnd = { r: demo.dragRect.r2, c: demo.dragRect.c2 };
      } else {
        isDragging = false;
        dragStart = null;
        dragEnd = null;
      }
      _renderHeader();
      _renderPlayersRail();
      _updateTimerBar();
      _draw();
    },
    commitSelection: (r1, c1, r2, c2) => {
      isDragging = true;
      dragStart = { r: r1, c: c1 };
      dragEnd = { r: r2, c: c2 };
      _draw();
      isDragging = false;
      _checkSum();
      dragStart = null;
      dragEnd = null;
      _draw();
    }
  };

  return { init, rematch, destroy, openOpponentViewer, sendSnapshotTo, removePlayer, onSidebarRedrawn, _debug };
})();

if (typeof window !== 'undefined') window.AppleGame = AppleGame;
