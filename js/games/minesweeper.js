/**
 * minesweeper.js - 지뢰찾기 (Minesweeper) GachiStage (.g.W.minesweeper) 실시간 멀티플레이 레이스
 * - 14×14 보드 / 28지뢰 / 기회 3번 / 제한시간 180초 / 첫 클릭 넓은 안전지대 보장
 * - PC·모바일 잘림 없는 정사각 보드(.ob) + 하단 '파기'·'깃발 꽂기' 고정 + 모바일 길게 눌러 깃발 꽂기
 * - 참가자 줄 클릭 시 상대 실시간 보드 관전 모달 지원
 */
const MinesweeperGame = (() => {
  'use strict';

  const ROWS = 14;
  const COLS = 14;
  const TOTAL_MINES = 28;
  const SAFE_CELLS = ROWS * COLS - TOTAL_MINES;
  const MAX_LIVES = 3;
  const TIME_LIMIT_SEC = 180;
  const LONG_PRESS_MS = 380;

  const FLAG_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6.5 21V4" stroke="#ffffff" stroke-width="2.4" stroke-linecap="round"/><path d="M7.5 4.2l11.5 5-11.5 5z" fill="#ff5a4e"/></svg>';
  const FLAG_HUD_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6.5 21V4" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/><path d="M7.5 4.2l11.5 5-11.5 5z" fill="#c42b23"/></svg>';
  const MINE_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="5.5" fill="currentColor"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.2 2.2M16.5 16.5l2.2 2.2M18.7 5.3l-2.2 2.2M7.5 16.5l-2.2 2.2" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>';
  const HEART_FULL_SVG = '<svg class="ms-heart" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20.6l-1.4-1.3C5.4 14.6 2 11.5 2 7.7 2 4.6 4.4 2.2 7.5 2.2c1.8 0 3.5.8 4.5 2.2 1-1.4 2.7-2.2 4.5-2.2C19.6 2.2 22 4.6 22 7.7c0 3.8-3.4 6.9-8.6 11.6L12 20.6z" fill="currentColor"/></svg>';
  const HEART_EMPTY_SVG = '<svg class="ms-heart is-lost" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 19.6l-1.2-1.1C6 14.2 3 11.4 3 7.8 3 5.2 5 3.2 7.6 3.2c1.5 0 3 .7 3.9 1.9l.5.7.5-.7c.9-1.2 2.4-1.9 3.9-1.9 2.6 0 4.6 2 4.6 4.6 0 3.6-3 6.4-7.8 10.7L12 19.6z" fill="none" stroke="currentColor" stroke-width="2"/></svg>';

  let _container = null;
  let _onResult = null;
  let _context = null;
  let _stageEl = null;

  let isHost = false;
  let myId = '';
  let players = [];

  // grid: 2D array of { isMine, isOpen, isFlagged, isHitMine, adj }
  let grid = [];
  let isFirstClick = true;
  let isBoardReady = false;
  let isGameOver = false;
  let myStatus = 'playing'; // 'playing' | 'cleared' | 'eliminated'
  let myLives = MAX_LIVES;
  let openedCount = 0;
  let flaggedCount = 0;
  let toolMode = 'dig';     // 'dig' | 'flag'

  let startTimestamp = 0;
  let elapsedSec = 0;
  let timeLeft = TIME_LIMIT_SEC;
  let timerInterval = null;
  let boardReqTimer = null;
  let _lastBroadcastAt = 0;

  // peerProgress: { [id]: { opened, lives, status, elapsed, cells } }
  let peerProgress = {};
  let viewingPeerId = null;

  // 롱프레스 터치 상태
  let _lpTimer = null;
  let _lpStartX = 0;
  let _lpStartY = 0;
  let _lpTriggered = false;
  let _lpCell = null;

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

  function _playSfx(name) {
    try {
      if (typeof Sound !== 'undefined' && typeof Sound[name] === 'function') {
        Sound[name]();
      }
    } catch (err) {
      console.warn('[Minesweeper] sfx warn:', err);
    }
  }

  function _playMineSfx(sfxId, fallbackMethod) {
    try {
      if (typeof Sound === 'undefined') return;
      if (sfxId === 'mine.blast' && typeof Sound.playBomb === 'function') {
        Sound.playBomb();
        return;
      }
      if (typeof Sound.play === 'function') {
        Sound.play(sfxId);
        return;
      }
      if (fallbackMethod && typeof Sound[fallbackMethod] === 'function') {
        Sound[fallbackMethod]();
      }
    } catch (err) {
      console.warn('[Minesweeper] mine sfx warn:', err);
    }
  }

  function _getHitMineCount() {
    let hitOnBoard = 0;
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        if (grid[r] && grid[r][c] && grid[r][c].isHitMine) hitOnBoard += 1;
      }
    }
    return Math.max(hitOnBoard, Math.max(0, MAX_LIVES - myLives));
  }

  function _triggerBoomShake() {
    const ob = _stageEl && _stageEl.querySelector('#ms-ob');
    if (!ob) return;
    ob.classList.remove('is-boom');
    void ob.offsetWidth;
    ob.classList.add('is-boom');
  }

  function _clearTimers() {
    if (timerInterval) { clearInterval(timerInterval); timerInterval = null; }
    if (boardReqTimer) { clearTimeout(boardReqTimer); boardReqTimer = null; }
    if (_lpTimer) { clearTimeout(_lpTimer); _lpTimer = null; }
  }

  function _createEmptyGrid() {
    const g = [];
    for (let r = 0; r < ROWS; r++) {
      const row = [];
      for (let c = 0; c < COLS; c++) {
        row.push({ isMine: false, isOpen: false, isFlagged: false, isHitMine: false, adj: 0 });
      }
      g.push(row);
    }
    return g;
  }

  function _computeAdjacents(targetGrid) {
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        if (targetGrid[r][c].isMine) {
          targetGrid[r][c].adj = -1;
          continue;
        }
        let cnt = 0;
        for (let dr = -1; dr <= 1; dr++) {
          for (let dc = -1; dc <= 1; dc++) {
            if (dr === 0 && dc === 0) continue;
            const nr = r + dr;
            const nc = c + dc;
            if (nr >= 0 && nr < ROWS && nc >= 0 && nc < COLS && targetGrid[nr][nc].isMine) cnt++;
          }
        }
        targetGrid[r][c].adj = cnt;
      }
    }
  }

  function _generateMineCoords(excludeR, excludeC) {
    const pool = [];
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        if (excludeR !== undefined && Math.abs(r - excludeR) <= 1 && Math.abs(c - excludeC) <= 1) continue;
        pool.push([r, c]);
      }
    }
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = pool[i];
      pool[i] = pool[j];
      pool[j] = tmp;
    }
    return pool.slice(0, TOTAL_MINES);
  }

  function _applyMineCoords(mineCoords) {
    grid = _createEmptyGrid();
    (mineCoords || []).forEach(([r, c]) => {
      if (r >= 0 && r < ROWS && c >= 0 && c < COLS) {
        grid[r][c].isMine = true;
      }
    });
    _computeAdjacents(grid);
    isBoardReady = true;
  }

  function _ensureFirstClickWideOpening(safeR, safeC) {
    // 첫 클릭 주변 3×3 영역을 모두 안전지대로 보장 (지뢰 재배치)
    const forbidden = new Set();
    for (let dr = -1; dr <= 1; dr++) {
      for (let dc = -1; dc <= 1; dc++) {
        const nr = safeR + dr;
        const nc = safeC + dc;
        if (nr >= 0 && nr < ROWS && nc >= 0 && nc < COLS) forbidden.add(`${nr},${nc}`);
      }
    }
    const displaced = [];
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        if (grid[r][c].isMine && forbidden.has(`${r},${c}`)) {
          grid[r][c].isMine = false;
          displaced.push([r, c]);
        }
      }
    }
    if (displaced.length === 0) return;

    const candidates = [];
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        if (!grid[r][c].isMine && !forbidden.has(`${r},${c}`)) candidates.push([r, c]);
      }
    }
    for (let i = candidates.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = candidates[i];
      candidates[i] = candidates[j];
      candidates[j] = tmp;
    }
    for (let k = 0; k < displaced.length && k < candidates.length; k++) {
      const [nr, nc] = candidates[k];
      grid[nr][nc].isMine = true;
    }
    _computeAdjacents(grid);
  }

  function _serializeCellsForPeer() {
    // 각 셀을 1문자로 압축 ('.': 닫힘, 'F': 깃발, 'X': 지뢰피격, '0'..'8': 열린 숫자)
    let out = '';
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const cell = grid[r][c];
        if (cell.isHitMine) out += 'X';
        else if (cell.isOpen) out += String(Math.max(0, Math.min(8, cell.adj)));
        else if (cell.isFlagged) out += 'F';
        else out += '.';
      }
    }
    return out;
  }

  /* ═══════════════════════════════════════════════════════════════
     초기화 & 정리
     ═══════════════════════════════════════════════════════════════ */
  function init(container, onResult, context) {
    _clearTimers();
    _container = container;
    _onResult = onResult;
    _context = context || {};

    isHost = Boolean((_context && (_context.isHost || _context.isDevMode)) || (typeof P2P !== 'undefined' && P2P.isHost()));
    myId = String((_context && _context.myId) || (typeof P2P !== 'undefined' && P2P.getMyId()) || (_isDevMode() ? 'dev-player' : ''));
    players = (Array.isArray(_context.players) && _context.players.length > 0)
      ? [..._context.players]
      : [{ id: myId, name: _context.myNickname || '호스트', isHost: true }];

    _resetRoundState();
    _buildLayout();

    if (typeof P2P !== 'undefined' && typeof P2P.onMessage === 'function') {
      P2P.onMessage(_onMessage);
    }

    if (isHost) {
      const mineCoords = _generateMineCoords();
      _applyMineCoords(mineCoords);
      if (!_isDevMode() && typeof P2P !== 'undefined') {
        P2P.send({ type: 'ms_init_board', mines: mineCoords });
      }
    } else {
      _applyMineCoords(_generateMineCoords()); // 임시 안전 보드, 호스트 보드 도착 시 덮어씀
      isBoardReady = false;
      boardReqTimer = setTimeout(() => {
        if (!isBoardReady && !isGameOver && typeof P2P !== 'undefined') {
          P2P.send({ type: 'ms_req_board' });
        }
      }, 900);
    }

    _startMatchTimer();
    _renderAll();
  }

  function _resetRoundState() {
    grid = _createEmptyGrid();
    isFirstClick = true;
    isBoardReady = false;
    isGameOver = false;
    myStatus = _isSpectator() ? 'eliminated' : 'playing';
    myLives = MAX_LIVES;
    openedCount = 0;
    flaggedCount = 0;
    toolMode = 'dig';
    startTimestamp = Date.now();
    elapsedSec = 0;
    timeLeft = TIME_LIMIT_SEC;
    viewingPeerId = null;

    peerProgress = {};
    players.forEach((p) => {
      peerProgress[String(p.id)] = {
        opened: 0,
        lives: MAX_LIVES,
        status: 'playing',
        elapsed: 0,
        cells: '.'.repeat(ROWS * COLS)
      };
    });
  }

  function destroy() {
    isGameOver = true;
    if (typeof P2P !== 'undefined' && typeof P2P.offMessage === 'function') {
      P2P.offMessage(_onMessage);
    }
    _clearTimers();
    _stageEl = null;
  }

  /* ═══════════════════════════════════════════════════════════════
     GachiStage (.g.W.minesweeper) 레이아웃
     ═══════════════════════════════════════════════════════════════ */
  function _buildLayout() {
    if (!_container) return;

    const cellsHtml = [];
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        cellsHtml.push(`<div class="ms-cell" role="gridcell" data-r="${r}" data-c="${c}"></div>`);
      }
    }

    _container.innerHTML = `
      <div class="g W minesweeper" id="minesweeper-stage">
        <div class="in">
          <header class="hd">
            <h1>지뢰찾기<span id="ms-mines-sub">남은 지뢰 ${TOTAL_MINES}개</span></h1>
            <button type="button" data-gachi-act="rules">규칙</button>
            <button type="button" class="m" data-gachi-act="chat">채팅</button>
            <button type="button" data-gachi-act="exit">나가기</button>
          </header>

          <div class="op" id="ms-op-rail"></div>

          <main class="md" id="ms-md">
            <div class="ms-hud" id="ms-hud" aria-live="polite">
              <div class="ms-hud-item ms-hud-lives" id="ms-hud-lives"></div>
              <div class="ms-hud-item ms-hud-hits" id="ms-hud-hits"></div>
              <div class="ms-hud-item ms-hud-rem" id="ms-hud-rem"></div>
            </div>
            <div class="ms-stage-wrap">
              <div class="ob" id="ms-ob">
                <div class="ms-grid" id="ms-grid" role="grid" aria-label="지뢰찾기 14×14 보드">${cellsHtml.join('')}</div>
              </div>
            </div>
          </main>

          <footer class="ac" id="ms-ac">
            <div class="tm"><i id="ms-timer-fill" style="width:100%"></i></div>
            <div class="tt">
              <h2 id="ms-ac-title">칸을 파는 중</h2>
              <p id="ms-ac-sub">길게 누르면 깃발을 꽂아요.</p>
            </div>
            <div class="bt" id="ms-ac-bt">
              <button type="button" class="al" id="btn-ms-dig" aria-pressed="true">파기</button>
              <button type="button" class="al" id="btn-ms-flag" aria-pressed="false">깃발 꽂기</button>
            </div>
          </footer>

          <div class="ms-viewer-backdrop hidden" id="ms-viewer-backdrop" role="dialog" aria-modal="true" aria-label="상대 화면 보기">
            <div class="ms-viewer-card">
              <div class="ms-viewer-head">
                <div>
                  <h3 id="ms-viewer-name">상대 화면</h3>
                  <div class="ms-viewer-meta" id="ms-viewer-meta"></div>
                </div>
                <button type="button" class="ms-viewer-close" id="btn-ms-viewer-close">닫기</button>
              </div>
              <div class="ms-mini-board" id="ms-mini-board"></div>
            </div>
          </div>
        </div>
      </div>
    `;

    _stageEl = _container.querySelector('#minesweeper-stage');
    if (window.GachiStage && _stageEl) {
      window.GachiStage.bindHeaderActions(_stageEl, { onRules: _openRules });
    }

    const digBtn = _stageEl && _stageEl.querySelector('#btn-ms-dig');
    const flagBtn = _stageEl && _stageEl.querySelector('#btn-ms-flag');
    if (digBtn) digBtn.addEventListener('click', () => _setToolMode('dig'));
    if (flagBtn) flagBtn.addEventListener('click', () => _setToolMode('flag'));

    const rail = _stageEl && _stageEl.querySelector('#ms-op-rail');
    if (rail) {
      const activateSeat = (seat) => {
        if (!seat) return;
        const pid = seat.getAttribute('data-peer-id');
        if (pid && pid !== String(myId)) _openOpponentViewer(pid);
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

    const viewerBg = _stageEl && _stageEl.querySelector('#ms-viewer-backdrop');
    if (viewerBg) {
      viewerBg.addEventListener('click', (e) => {
        if (e.target === viewerBg || e.target.closest('#btn-ms-viewer-close')) {
          _closeOpponentViewer();
        }
      });
    }

    const gridEl = _stageEl && _stageEl.querySelector('#ms-grid');
    if (gridEl) {
      gridEl.addEventListener('click', (e) => {
        if (_lpTriggered) {
          _lpTriggered = false;
          return;
        }
        const cellEl = e.target.closest('.ms-cell');
        if (!cellEl) return;
        const r = Number(cellEl.getAttribute('data-r'));
        const c = Number(cellEl.getAttribute('data-c'));
        _handleCellPrimaryAction(r, c);
      });

      gridEl.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        const cellEl = e.target.closest('.ms-cell');
        if (!cellEl) return;
        const r = Number(cellEl.getAttribute('data-r'));
        const c = Number(cellEl.getAttribute('data-c'));
        _toggleFlag(r, c);
      });

      gridEl.addEventListener('touchstart', (e) => {
        if (e.touches.length !== 1) return;
        const cellEl = e.target.closest('.ms-cell');
        if (!cellEl) return;
        const t = e.touches[0];
        _lpStartX = t.clientX;
        _lpStartY = t.clientY;
        _lpTriggered = false;
        _lpCell = { r: Number(cellEl.getAttribute('data-r')), c: Number(cellEl.getAttribute('data-c')) };
        if (_lpTimer) clearTimeout(_lpTimer);
        _lpTimer = setTimeout(() => {
          _lpTimer = null;
          if (_lpCell) {
            _lpTriggered = true;
            _toggleFlag(_lpCell.r, _lpCell.c);
          }
        }, LONG_PRESS_MS);
      }, { passive: true });

      gridEl.addEventListener('touchmove', (e) => {
        if (!_lpTimer || e.touches.length !== 1) return;
        const t = e.touches[0];
        if (Math.hypot(t.clientX - _lpStartX, t.clientY - _lpStartY) > 10) {
          clearTimeout(_lpTimer);
          _lpTimer = null;
        }
      }, { passive: true });

      const cancelLp = () => {
        if (_lpTimer) {
          clearTimeout(_lpTimer);
          _lpTimer = null;
        }
      };
      gridEl.addEventListener('touchend', cancelLp, { passive: true });
      gridEl.addEventListener('touchcancel', cancelLp, { passive: true });
    }
  }

  function _openRules() {
    if (!window.GachiStage || !_stageEl) return;
    window.GachiStage.openRulesModal(_stageEl, {
      id: 'ms-rules-modal',
      title: '지뢰찾기 규칙',
      sections: [
        {
          heading: '진행 방식',
          lines: [
            '14×14 지뢰밭에 숨은 28개의 지뢰를 피해 모든 안전 칸(168칸)을 열면 승리해요.',
            '열린 숫자는 주변 8칸에 있는 지뢰 개수예요. 숫자를 누르면 깃발 수가 맞을 때 주변을 한 번에 열어요.'
          ]
        },
        {
          heading: '조작과 기회',
          lines: [
            '기회는 총 3번이에요. 지뢰를 3번 밟으면 탈락해요.',
            '아래 [파기] / [깃발 꽂기] 버튼으로 전환하거나, PC 우클릭·모바일 길게 누르기로 바로 깃발을 꽂아요.',
            '참가자 목록에서 상대를 누르면 상대의 실시간 지뢰밭을 볼 수 있어요.'
          ]
        }
      ]
    });
  }

  function _setToolMode(mode) {
    toolMode = mode === 'flag' ? 'flag' : 'dig';
    _playSfx('playClick');
    _renderActionBar();
  }

  /* ═══════════════════════════════════════════════════════════════
     게임 플레이 로직 (파기 / 깃발 / 코드 오픈)
     ═══════════════════════════════════════════════════════════════ */
  function _handleCellPrimaryAction(r, c) {
    if (isGameOver || myStatus !== 'playing' || _isSpectator()) return;
    if (r < 0 || r >= ROWS || c < 0 || c >= COLS) return;

    const cell = grid[r][c];
    if (cell.isOpen) {
      if (cell.adj > 0) _chordOpen(r, c);
      return;
    }

    if (toolMode === 'flag') {
      _toggleFlag(r, c);
    } else {
      _digCell(r, c);
    }
  }

  function _toggleFlag(r, c) {
    if (isGameOver || myStatus !== 'playing' || _isSpectator()) return;
    if (r < 0 || r >= ROWS || c < 0 || c >= COLS) return;
    const cell = grid[r][c];
    if (cell.isOpen || cell.isHitMine) return;

    cell.isFlagged = !cell.isFlagged;
    flaggedCount += cell.isFlagged ? 1 : -1;
    _playMineSfx(cell.isFlagged ? 'mine.flag' : 'mine.unflag', 'playClick');
    _renderHeader();
    _renderBoard();
    _syncMyProgress(false);
  }

  function _digCell(r, c) {
    if (isGameOver || myStatus !== 'playing') return;
    const cell = grid[r][c];
    if (cell.isOpen || cell.isFlagged || cell.isHitMine) return;

    if (isFirstClick) {
      isFirstClick = false;
      _ensureFirstClickWideOpening(r, c);
    }

    if (cell.isMine) {
      cell.isHitMine = true;
      cell.isOpen = true;
      myLives = Math.max(0, myLives - 1);
      _playMineSfx('mine.blast', 'playBomb');
      _triggerBoomShake();

      if (myLives <= 0) {
        myStatus = 'eliminated';
        _revealAllMinesOnLoss();
      }
      _renderAll();
      _syncMyProgress(true);
      _checkMatchEnd();
      return;
    }

    const openedBefore = openedCount;
    _floodOpen(r, c);
    const openedDelta = openedCount - openedBefore;
    _playMineSfx(openedDelta >= 6 ? 'mine.spread' : 'mine.open', 'playClick');

    if (openedCount >= SAFE_CELLS) {
      myStatus = 'cleared';
      elapsedSec = Math.max(1, Math.round((Date.now() - startTimestamp) / 1000));
      _playMineSfx('mine.clear', 'playDing');
    }

    _renderAll();
    _syncMyProgress(myStatus !== 'playing');
    _checkMatchEnd();
  }

  function _floodOpen(startR, startC) {
    const queue = [[startR, startC]];
    while (queue.length > 0) {
      const [r, c] = queue.shift();
      const cell = grid[r][c];
      if (cell.isOpen || cell.isFlagged || cell.isMine) continue;
      cell.isOpen = true;
      openedCount += 1;
      if (cell.adj === 0) {
        for (let dr = -1; dr <= 1; dr++) {
          for (let dc = -1; dc <= 1; dc++) {
            if (dr === 0 && dc === 0) continue;
            const nr = r + dr;
            const nc = c + dc;
            if (nr >= 0 && nr < ROWS && nc >= 0 && nc < COLS) {
              const nb = grid[nr][nc];
              if (!nb.isOpen && !nb.isFlagged && !nb.isMine) queue.push([nr, nc]);
            }
          }
        }
      }
    }
  }

  function _chordOpen(r, c) {
    const center = grid[r][c];
    if (!center.isOpen || center.adj <= 0) return;

    let adjFlagsAndHits = 0;
    const neighbors = [];
    for (let dr = -1; dr <= 1; dr++) {
      for (let dc = -1; dc <= 1; dc++) {
        if (dr === 0 && dc === 0) continue;
        const nr = r + dr;
        const nc = c + dc;
        if (nr >= 0 && nr < ROWS && nc >= 0 && nc < COLS) {
          const nb = grid[nr][nc];
          if (nb.isFlagged || nb.isHitMine) adjFlagsAndHits += 1;
          else if (!nb.isOpen) neighbors.push([nr, nc]);
        }
      }
    }
    if (adjFlagsAndHits !== center.adj || neighbors.length === 0) return;

    for (let i = 0; i < neighbors.length; i++) {
      if (myStatus !== 'playing' || isGameOver) break;
      _digCell(neighbors[i][0], neighbors[i][1]);
    }
  }

  function _revealAllMinesOnLoss() {
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        if (grid[r][c].isMine) grid[r][c].isOpen = true;
      }
    }
  }

  /* ═══════════════════════════════════════════════════════════════
     타이머 · 동기화 · 승패 판정
     ═══════════════════════════════════════════════════════════════ */
  function _startMatchTimer() {
    if (timerInterval) clearInterval(timerInterval);
    startTimestamp = Date.now();
    timeLeft = TIME_LIMIT_SEC;
    _updateTimerBar();

    timerInterval = setInterval(() => {
      if (isGameOver) {
        clearInterval(timerInterval);
        timerInterval = null;
        return;
      }
      elapsedSec = Math.floor((Date.now() - startTimestamp) / 1000);
      timeLeft = Math.max(0, TIME_LIMIT_SEC - elapsedSec);
      _updateTimerBar();
      if (timeLeft <= 0) {
        clearInterval(timerInterval);
        timerInterval = null;
        _finishByRanking('제한 시간이 끝났어요!');
      }
    }, 1000);
  }

  function _syncMyProgress(force) {
    const now = Date.now();
    const myProg = {
      opened: openedCount,
      lives: myLives,
      status: myStatus,
      elapsed: elapsedSec,
      cells: _serializeCellsForPeer()
    };
    peerProgress[String(myId)] = myProg;

    if (!force && now - _lastBroadcastAt < 180) return;
    _lastBroadcastAt = now;

    if (!_isDevMode() && typeof P2P !== 'undefined') {
      P2P.send({
        type: 'ms_update',
        playerId: myId,
        opened: myProg.opened,
        lives: myProg.lives,
        status: myProg.status,
        elapsed: myProg.elapsed,
        cells: myProg.cells
      });
    }
  }

  function _checkMatchEnd() {
    if (isGameOver) return;

    // 1. 누군가 안전 칸 전체 완주 시 즉시 승리
    const clearedPlayer = players.find((p) => {
      const pr = peerProgress[String(p.id)];
      return pr && (pr.status === 'cleared' || pr.status === 'win');
    });
    if (clearedPlayer) {
      _finishWithWinner(clearedPlayer, `${clearedPlayer.name}님이 모든 지뢰를 피해서 완주했어요!`);
      return;
    }

    // 2. 멀티플레이어에서 모두가 탈락하거나 1명 이하 남았을 때
    if (players.length > 1) {
      const alive = players.filter((p) => {
        const pr = peerProgress[String(p.id)];
        return !pr || pr.status === 'playing';
      });
      if (alive.length === 0) {
        _finishByRanking('모두 지뢰를 밟았어요!');
      } else if (alive.length === 1 && players.some((p) => peerProgress[String(p.id)] && peerProgress[String(p.id)].status === 'eliminated')) {
        // 다른 모든 플레이어가 탈락했고 생존자가 1명만 남았을 때, 생존자가 이미 더 많이 열었으면 즉시 종료 가능하지만
        // 점수 역전 가능성을 위해 생존자가 더 많이 연 경우에만 즉시 승리
        const survivor = alive[0];
        const survOpened = (peerProgress[String(survivor.id)] || {}).opened || 0;
        const maxOther = players
          .filter((p) => String(p.id) !== String(survivor.id))
          .reduce((m, p) => Math.max(m, (peerProgress[String(p.id)] || {}).opened || 0), 0);
        if (survOpened >= maxOther) {
          _finishWithWinner(survivor, `${survivor.name}님이 마지막까지 살아남아 승리했어요!`);
        }
      }
    } else if (myStatus === 'eliminated') {
      _finishByRanking('기회 3번을 모두 썼어요.');
    }
  }

  function _finishWithWinner(winner, reasonText) {
    if (isGameOver) return;
    isGameOver = true;
    _clearTimers();
    const iWon = !_isSpectator() && Boolean(winner && String(winner.id) === String(myId));
    const reason = iWon ? '지뢰밭 완주 승리!' : reasonText;
    setTimeout(() => {
      if (_onResult) _onResult(iWon, reason);
    }, 650);
  }

  function _finishByRanking(prefix) {
    if (isGameOver) return;
    isGameOver = true;
    _clearTimers();

    const ranked = [...players].sort((a, b) => {
      const pa = peerProgress[String(a.id)] || { opened: 0, lives: 0 };
      const pb = peerProgress[String(b.id)] || { opened: 0, lives: 0 };
      if (pb.opened !== pa.opened) return pb.opened - pa.opened;
      return pb.lives - pa.lives;
    });

    const top = ranked[0];
    const topOpened = top ? ((peerProgress[String(top.id)] || {}).opened || 0) : 0;
    const tied = ranked.filter((p) => ((peerProgress[String(p.id)] || {}).opened || 0) === topOpened);
    const isDraw = players.length > 1 && tied.length > 1;
    const iWon = !_isSpectator() && Boolean(top && String(top.id) === String(myId));

    const reason = isDraw
      ? `${prefix} 무승부 (${topOpened}칸)`
      : (iWon
        ? `${prefix} ${topOpened}칸으로 승리했어요!`
        : `${prefix} ${top ? top.name : '상대방'}님 승리 (${topOpened}칸)`);

    setTimeout(() => {
      if (_onResult) _onResult(isDraw ? 'draw' : iWon, reason);
    }, 650);
  }

  /* ═══════════════════════════════════════════════════════════════
     UI 렌더링
     ═══════════════════════════════════════════════════════════════ */
  function _renderAll() {
    if (!_stageEl) return;
    _renderHeader();
    _renderPlayersRail();
    _renderBoard();
    _renderActionBar();
    _updateTimerBar();
    if (viewingPeerId) _renderOpponentViewer();
  }

  function _renderHeader() {
    if (!_stageEl) return;
    const hitMines = _getHitMineCount();
    const rem = Math.max(0, TOTAL_MINES - flaggedCount - hitMines);

    const sub = _stageEl.querySelector('#ms-mines-sub');
    if (sub) sub.textContent = `남은 지뢰 ${rem}개 · 생명 ${myLives}/${MAX_LIVES}`;

    const livesEl = _stageEl.querySelector('#ms-hud-lives');
    if (livesEl) {
      let hearts = '';
      for (let i = 0; i < MAX_LIVES; i++) {
        hearts += i < myLives ? HEART_FULL_SVG : HEART_EMPTY_SVG;
      }
      livesEl.classList.toggle('is-low', myLives <= 1);
      livesEl.innerHTML = `<span class="ms-hud-lbl">생명</span><span class="ms-hearts" aria-hidden="true">${hearts}</span><strong class="ms-hud-val">${myLives}/${MAX_LIVES}</strong>`;
    }

    const hitsEl = _stageEl.querySelector('#ms-hud-hits');
    if (hitsEl) {
      hitsEl.classList.toggle('is-danger', hitMines > 0);
      hitsEl.innerHTML = `<span class="ms-hud-ico" aria-hidden="true">${MINE_SVG}</span><span class="ms-hud-lbl">터뜨린 지뢰</span><strong class="ms-hud-val">${hitMines}개</strong>`;
    }

    const remEl = _stageEl.querySelector('#ms-hud-rem');
    if (remEl) {
      remEl.innerHTML = `<span class="ms-hud-ico" aria-hidden="true">${FLAG_HUD_SVG}</span><span class="ms-hud-lbl">남은 지뢰</span><strong class="ms-hud-val">${rem}개</strong>`;
    }
  }

  function _renderPlayersRail() {
    const rail = _stageEl && _stageEl.querySelector('#ms-op-rail');
    if (!rail || !window.GachiStage) return;

    rail.innerHTML = players.map((p) => {
      const pid = String(p.id);
      const isMe = pid === String(myId);
      const pr = isMe
        ? { opened: openedCount, lives: myLives, status: myStatus }
        : (peerProgress[pid] || { opened: 0, lives: MAX_LIVES, status: 'playing' });
      const hits = Math.max(0, MAX_LIVES - pr.lives);

      let subText = `생명 ${pr.lives}/${MAX_LIVES} · 터뜨림 ${hits}`;
      if (pr.status === 'cleared' || pr.status === 'win') subText = '완주!';
      else if (pr.status === 'eliminated' || pr.status === 'dead') subText = `탈락 · 터뜨림 ${hits}`;

      const cardHtml = window.GachiStage.renderPlayerStrip({
        player: p,
        nameOverride: isMe ? '나' : p.name,
        subText,
        bigHtml: `${pr.opened}<small>칸</small>`,
        isTurn: isMe && pr.status === 'playing',
        isOut: pr.status === 'eliminated' || pr.status === 'dead'
      });

      if (!isMe) {
        return cardHtml.replace('<div class="seat">', `<div class="seat" data-peer-id="${_escapeHtml(pid)}" tabindex="0" role="button" aria-label="${_escapeHtml(p.name)} 화면 보기" title="${_escapeHtml(p.name)} 화면 보기">`);
      }
      return cardHtml;
    }).join('');
  }

  function _renderBoard() {
    const gridEl = _stageEl && _stageEl.querySelector('#ms-grid');
    if (!gridEl) return;
    const cells = gridEl.children;
    let idx = 0;

    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const cell = grid[r][c];
        const el = cells[idx++];
        if (!el) continue;

        let cls = 'ms-cell';
        let html = '';

        if (cell.isHitMine) {
          cls += ' is-open is-mine-hit';
          html = MINE_SVG;
        } else if (cell.isOpen) {
          cls += ' is-open';
          if (cell.isMine) {
            cls += ' is-mine';
            html = MINE_SVG;
          } else if (cell.adj > 0) {
            cls += ` has-num ms-n${cell.adj}`;
            html = String(cell.adj);
          }
        } else if (cell.isFlagged) {
          if (myStatus === 'eliminated' && !cell.isMine) {
            cls += ' is-wrong-flag';
            html = '✕';
          } else {
            cls += ' is-flagged';
            html = FLAG_SVG;
          }
        }

        if (el.className !== cls) el.className = cls;
        if (el.innerHTML !== html) el.innerHTML = html;
      }
    }
  }

  function _renderActionBar() {
    if (!_stageEl) return;
    const titleEl = _stageEl.querySelector('#ms-ac-title');
    const subEl = _stageEl.querySelector('#ms-ac-sub');
    const digBtn = _stageEl.querySelector('#btn-ms-dig');
    const flagBtn = _stageEl.querySelector('#btn-ms-flag');

    if (digBtn) {
      digBtn.setAttribute('aria-pressed', toolMode === 'dig' ? 'true' : 'false');
      digBtn.disabled = myStatus !== 'playing' || isGameOver;
    }
    if (flagBtn) {
      flagBtn.setAttribute('aria-pressed', toolMode === 'flag' ? 'true' : 'false');
      flagBtn.disabled = myStatus !== 'playing' || isGameOver;
    }

    if (!titleEl || !subEl) return;
    if (myStatus === 'cleared') {
      titleEl.textContent = '지뢰밭을 모두 열었어요!';
      subEl.textContent = `${elapsedSec}초 만에 완주했어요.`;
    } else if (myStatus === 'eliminated') {
      titleEl.textContent = '기회를 모두 썼어요';
      subEl.textContent = '참가자 목록을 눌러 다른 사람 화면을 볼 수 있어요.';
    } else if (toolMode === 'flag') {
      titleEl.textContent = '깃발을 꽂는 중';
      subEl.textContent = '누른 칸에 깃발을 꽂거나 빼요.';
    } else {
      titleEl.textContent = '칸을 파는 중';
      subEl.textContent = '길게 누르면 깃발을 꽂아요.';
    }
  }

  function _updateTimerBar() {
    const fill = _stageEl && _stageEl.querySelector('#ms-timer-fill');
    if (!fill) return;
    const pct = Math.max(0, Math.min(100, Math.round((timeLeft / TIME_LIMIT_SEC) * 100)));
    fill.style.width = `${pct}%`;
  }

  /* ─── 상대 실시간 보드 관전 모달 ─── */
  function _openOpponentViewer(peerId) {
    viewingPeerId = String(peerId);
    const bg = _stageEl && _stageEl.querySelector('#ms-viewer-backdrop');
    if (bg) bg.classList.remove('hidden');
    _renderOpponentViewer();
  }

  function _closeOpponentViewer() {
    viewingPeerId = null;
    const bg = _stageEl && _stageEl.querySelector('#ms-viewer-backdrop');
    if (bg) bg.classList.add('hidden');
  }

  function _renderOpponentViewer() {
    if (!viewingPeerId || !_stageEl) return;
    const peer = players.find((p) => String(p.id) === viewingPeerId);
    const pr = peerProgress[viewingPeerId] || { opened: 0, lives: MAX_LIVES, status: 'playing', cells: '.'.repeat(ROWS * COLS) };
    const nameEl = _stageEl.querySelector('#ms-viewer-name');
    const metaEl = _stageEl.querySelector('#ms-viewer-meta');
    const boardEl = _stageEl.querySelector('#ms-mini-board');
    if (nameEl) nameEl.textContent = `${peer ? peer.name : '상대'}님의 지뢰밭`;
    if (metaEl) metaEl.textContent = `${pr.opened}칸 열림 · 기회 ${pr.lives}번`;
    if (!boardEl) return;

    const str = String(pr.cells || '').padEnd(ROWS * COLS, '.');
    const html = [];
    for (let i = 0; i < ROWS * COLS; i++) {
      const ch = str[i];
      if (ch === 'X') html.push('<div class="ms-mini-cell is-mine"></div>');
      else if (ch === 'F') html.push('<div class="ms-mini-cell is-flag"></div>');
      else if (ch >= '0' && ch <= '8') html.push(`<div class="ms-mini-cell is-open">${ch === '0' ? '' : ch}</div>`);
      else html.push('<div class="ms-mini-cell"></div>');
    }
    boardEl.innerHTML = html.join('');
  }

  /* ═══════════════════════════════════════════════════════════════
     P2P 수신 및 스냅샷 / 퇴장 / 재경기
     ═══════════════════════════════════════════════════════════════ */
  function _onMessage(data, senderId) {
    if (!data || !data.type || isGameOver) return;

    switch (data.type) {
      case 'ms_init_board':
        if (!isHost && Array.isArray(data.mines) && isFirstClick) {
          _applyMineCoords(data.mines);
          _renderAll();
        }
        break;

      case 'ms_req_board':
        if (isHost && senderId) {
          sendSnapshotTo(senderId);
        }
        break;

      case 'ms_update': {
        const pid = String((senderId && senderId !== 'host') ? senderId : (data.playerId || ''));
        if (!pid || pid === String(myId)) break;
        const validStatus = ['playing', 'eliminated', 'cleared', 'win', 'dead', 'done'].includes(data.status)
          ? data.status
          : 'playing';
        peerProgress[pid] = {
          opened: Math.max(0, Math.min(SAFE_CELLS, Number(data.opened) || 0)),
          lives: Math.max(0, Math.min(MAX_LIVES, Number(data.lives) || 0)),
          status: validStatus,
          elapsed: Math.max(0, Number(data.elapsed) || 0),
          cells: typeof data.cells === 'string' ? data.cells.slice(0, ROWS * COLS) : (peerProgress[pid]?.cells || '.'.repeat(ROWS * COLS))
        };
        if (isHost && senderId && senderId !== 'host' && typeof P2P !== 'undefined') {
          P2P.send({ ...data, playerId: pid }, null, senderId);
        }
        _renderPlayersRail();
        if (viewingPeerId === pid) _renderOpponentViewer();
        _checkMatchEnd();
        break;
      }

      case 'ms_rematch':
        if (!isHost && Array.isArray(data.mines)) {
          _resetRoundState();
          _applyMineCoords(data.mines);
          _startMatchTimer();
          _renderAll();
        }
        break;
    }
  }

  function sendSnapshotTo(targetPeerId) {
    if (!isHost || typeof P2P === 'undefined') return;
    const mines = [];
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        if (grid[r][c].isMine) mines.push([r, c]);
      }
    }
    P2P.send({ type: 'ms_init_board', mines }, targetPeerId);
  }

  function rematch() {
    _resetRoundState();
    if (isHost) {
      const mineCoords = _generateMineCoords();
      _applyMineCoords(mineCoords);
      if (!_isDevMode() && typeof P2P !== 'undefined') {
        P2P.send({ type: 'ms_rematch', mines: mineCoords });
      }
    }
    _startMatchTimer();
    _renderAll();
  }

  function removePlayer(playerId) {
    if (isGameOver || !players || players.length === 0) return;
    const idx = players.findIndex((p) => String(p.id) === String(playerId));
    if (idx === -1) return;

    players.splice(idx, 1);
    delete peerProgress[String(playerId)];
    if (viewingPeerId === String(playerId)) _closeOpponentViewer();

    if (players.length <= 1) {
      _clearTimers();
      isGameOver = true;
      const winner = players[0];
      const iWon = !_isSpectator() && Boolean(winner && String(winner.id) === String(myId));
      const reason = iWon ? '상대방이 나가서 승리했어요!' : `${winner ? winner.name : '상대방'}님 승리!`;
      setTimeout(() => { if (_onResult) _onResult(iWon, reason); }, 700);
      return;
    }

    _renderPlayersRail();
    _checkMatchEnd();
  }

  function onSidebarRedrawn() {
    _renderPlayersRail();
  }

  /* ── 검증/디버그 훅 ── */
  const _debug = {
    getState: () => ({
      rows: ROWS,
      cols: COLS,
      totalMines: TOTAL_MINES,
      openedCount,
      flaggedCount,
      hitMines: _getHitMineCount(),
      myLives,
      myStatus,
      toolMode,
      timeLeft
    }),
    findMineCell: () => {
      for (let r = 0; r < ROWS; r++) {
        for (let c = 0; c < COLS; c++) {
          if (grid[r] && grid[r][c] && grid[r][c].isMine && !grid[r][c].isHitMine) {
            return { r, c };
          }
        }
      }
      return null;
    },
    setDemoState: (demo) => {
      if (!demo) return;
      _clearTimers();
      if (Array.isArray(demo.players)) players = [...demo.players];
      if (demo.myId) myId = String(demo.myId);
      if (demo.peerProgress) peerProgress = { ...demo.peerProgress };
      if (typeof demo.timeLeft === 'number') timeLeft = demo.timeLeft;
      if (demo.toolMode) toolMode = demo.toolMode;
      if (typeof demo.myLives === 'number') myLives = demo.myLives;
      if (demo.myStatus) myStatus = demo.myStatus;

      // 결정론적 데모 보드 세팅 (지뢰 28개 + 중앙 영역 오픈 + 깃발 9개)
      if (demo.populateDemoBoard) {
        const fixedMines = [
          [0, 0], [0, 3], [0, 9], [1, 5], [1, 8], [1, 9],
          [2, 4], [3, 5], [4, 2], [5, 2], [6, 2], [6, 10],
          [7, 9], [7, 10], [8, 3], [8, 9], [8, 11], [8, 13],
          [9, 2], [9, 4], [9, 9], [9, 10], [10, 10], [11, 13],
          [12, 5], [12, 10], [12, 12], [13, 8]
        ];
        _applyMineCoords(fixedMines);
        isFirstClick = false;
        openedCount = 0;
        flaggedCount = 0;
        _floodOpen(5, 6);
        _floodOpen(1, 12);
        _floodOpen(10, 7);
        const flagCoords = [[1, 5], [1, 8], [1, 9], [2, 4], [3, 5], [5, 2], [6, 2], [6, 10], [7, 9]];
        flagCoords.forEach(([fr, fc]) => {
          if (!grid[fr][fc].isOpen) {
            grid[fr][fc].isFlagged = true;
            flaggedCount += 1;
          }
        });
      }
      _renderAll();
    },
    digCell: (r, c) => _digCell(r, c),
    toggleFlag: (r, c) => _toggleFlag(r, c),
    setMode: (m) => _setToolMode(m),
    openViewer: (pid) => _openOpponentViewer(pid)
  };

  return { init, destroy, sendSnapshotTo, rematch, removePlayer, onSidebarRedrawn, _debug };
})();

if (typeof window !== 'undefined') window.MinesweeperGame = MinesweeperGame;
