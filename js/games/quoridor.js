/**
 * quoridor.js — 쿼리도 (배치 B: 좌측 참가자 + 정중앙 9×9 쿼리도판 + 우측 무경계 채팅)
 * - 이동/가로 벽/세로 벽 모드 탭 완전 제거: 칸 클릭 = 즉시 이동, 칸 사이 틈 클릭 = 벽 미리보기(벽 세우기·돌리기)
 * - 도착 줄 밝은 색 강조(#e5d2b0), 검은 말(#16181b) vs 흰 말(#fbf6ea), BFS 경로 차단 검증 및 점프/대각선 점프 유지
 * - P2P: quoridor_move | quoridor_snapshot | quoridor_resign | quoridor_rematch
 */
const QuoridorGame = (() => {
  'use strict';

  const BOARD_SIZE = 9;
  const INITIAL_WALLS = 10;
  const VIEW_SIZE = 740;
  const BOARD_PAD = 5;
  const CELL_SIZE = 70;
  const CELL_STEP = 82.5;
  const WALL_THICK = 11.5;
  const WALL_LEN = 152.5;
  const GAP_OFFSET = 75.5; // BOARD_PAD + CELL_SIZE + 0.5

  let _container = null;
  let _rootEl = null;
  let _svgEl = null;
  let _onResult = null;
  let _context = null;

  let myPlayerIdx = 0; // 0 (검은 말, 목표 row 0) or 1 (흰 말, 목표 row 8), -1 (관전자)
  let amISpectator = false;
  let currentTurn = 0;
  let moveCount = 1;
  let gameOver = false;
  let _finishTimer = null;

  let pawns = [
    { row: 8, col: 4 },
    { row: 0, col: 4 }
  ];
  let wallsLeft = [INITIAL_WALLS, INITIAL_WALLS];
  let hWalls = new Set(); // "r,c" (0..7, 0..7)
  let vWalls = new Set(); // "r,c" (0..7, 0..7)

  // 모드 탭 없음: 틈을 누르면 pendingWall에 미리보기 저장
  let pendingWall = null; // { row, col, type: 'h'|'v' }
  let hoveredWall = null; // { row, col, type: 'h'|'v' }

  function _isDevMode() {
    return !!(_context && _context.isDevMode);
  }

  function _isFlipped() {
    return !_isDevMode() && myPlayerIdx === 1;
  }

  function _isMyTurn() {
    if (_isDevMode()) return true;
    if (amISpectator || myPlayerIdx < 0) return false;
    return currentTurn === myPlayerIdx;
  }

  function _activePlayerIdx() {
    return _isDevMode() ? currentTurn : myPlayerIdx;
  }

  function _getPlayer(idx) {
    const list = (_context && Array.isArray(_context.players)) ? _context.players : [];
    return list[idx] || { id: `p${idx}`, name: idx === 0 ? '검은 말' : '흰 말' };
  }

  function _toVisualCell(r, c) {
    return _isFlipped() ? { vr: 8 - r, vc: 8 - c } : { vr: r, vc: c };
  }

  function _toLogicalCell(vr, vc) {
    return _isFlipped() ? { r: 8 - vr, c: 8 - vc } : { r: vr, c: vc };
  }

  function _toVisualWall(r, c) {
    return _isFlipped() ? { gr: 7 - r, gc: 7 - c } : { gr: r, gc: c };
  }

  function _toLogicalWall(gr, gc) {
    return _isFlipped() ? { r: 7 - gr, c: 7 - gc } : { r: gr, c: gc };
  }

  function init(container, onResult, context) {
    _container = container;
    _onResult = onResult;
    _context = context || {};

    pawns = [
      { row: 8, col: 4 },
      { row: 0, col: 4 }
    ];
    wallsLeft = [INITIAL_WALLS, INITIAL_WALLS];
    hWalls.clear();
    vWalls.clear();
    currentTurn = 0;
    moveCount = 1;
    gameOver = false;
    if (_finishTimer) {
      clearTimeout(_finishTimer);
      _finishTimer = null;
    }
    pendingWall = null;
    hoveredWall = null;

    const isDev = _isDevMode();
    amISpectator = !isDev && !!_context.isSpectator;
    const players = _context.players || [];
    const myId = _context.myId;
    if (amISpectator) {
      myPlayerIdx = -1;
    } else if (players.length >= 2 && String(players[1].id) === String(myId)) {
      myPlayerIdx = 1;
    } else {
      myPlayerIdx = 0;
    }

    _renderGameLayout();
    _renderBoard();
    _updateUI();

    if (typeof P2P !== 'undefined') {
      P2P.offMessage(_onMessage);
      P2P.onMessage(_onMessage);
    }
  }

  function _renderGameLayout() {
    _container.innerHTML = `
      <div class="g B quoridor" id="quoridor-stage">
        <div class="in">
          <header class="hd">
            <h1>쿼리도<span id="qd-move-meta">1번째 수</span></h1>
            <button type="button" class="hd-resign${amISpectator ? ' hidden' : ''}" id="btn-qd-resign">기권</button>
            <button type="button" data-gachi-act="rules">규칙</button>
            <button type="button" class="m" data-gachi-act="chat">채팅</button>
            <button type="button" data-gachi-act="exit">나가기</button>
          </header>
          <div class="op" id="qd-op-slot"></div>
          <main class="md">
            <div class="ob">
              <svg id="quoridor-svg" viewBox="0 0 ${VIEW_SIZE} ${VIEW_SIZE}" role="img" aria-label="쿼리도 판"></svg>
            </div>
          </main>
          <div class="lg"></div>
          <div class="me" id="qd-me-slot"></div>
          <footer class="ac">
            <div class="tt">
              <h2 id="qd-prompt-title">말을 옮기거나 벽을 세우세요</h2>
              <p id="qd-prompt-sub">맨 윗줄에 먼저 닿으면 이겨요. 칸을 누르면 이동, 틈을 누르면 벽이 미리 보여요.</p>
            </div>
            <div class="bt" id="qd-action-btns"></div>
          </footer>
        </div>
      </div>
    `;

    _rootEl = document.getElementById('quoridor-stage');
    _svgEl = document.getElementById('quoridor-svg');

    if (window.GachiStage && _rootEl) {
      window.GachiStage.bindHeaderActions(_rootEl, {
        onRules: () => {
          window.GachiStage.openRulesModal(_rootEl, {
            id: 'quoridor-rules-modal',
            title: '쿼리도 규칙',
            sections: [
              {
                heading: '목표',
                lines: ['색칠된 맨 윗줄(도착 줄)에 내 말이 먼저 닿으면 승리합니다.']
              },
              {
                heading: '이동과 벽 세우기',
                lines: [
                  '내 차례에 이동 표시가 있는 칸을 누르면 말이 바로 움직여요.',
                  '칸 사이 틈을 한 번 누르면 벽이 미리 보이고, 같은 틈을 한 번 더 누르거나 [벽 세우기]를 누르면 설치돼요.'
                ]
              },
              {
                heading: '점프와 경로 규칙',
                lines: [
                  '상대 말과 마주하면 뒤 칸으로 뛰어넘을 수 있고, 뒤가 벽으로 막혀 있으면 대각선 옆 칸으로 점프합니다.',
                  '각자 벽 10개를 쓸 수 있으며, 양쪽 모두 도착 줄로 가는 길이 최소 하나는 남아 있어야 합니다.'
                ]
              }
            ]
          });
        }
      });
    }

    const resignBtn = _rootEl && _rootEl.querySelector('#btn-qd-resign');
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
        if (ok) {
          _resign(true);
        }
      });
    }

    if (_svgEl) {
      _svgEl.addEventListener('click', _onSvgClick);
      _svgEl.addEventListener('pointermove', _onSvgPointerMove);
      _svgEl.addEventListener('pointerleave', _onSvgPointerLeave);
    }
  }

  function _clientToSvg(clientX, clientY) {
    if (!_svgEl) return null;
    const rect = _svgEl.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    return {
      x: ((clientX - rect.left) / rect.width) * VIEW_SIZE,
      y: ((clientY - rect.top) / rect.height) * VIEW_SIZE
    };
  }

  function _analyzePointer(sx, sy) {
    const vc = Math.max(0, Math.min(8, Math.floor((sx - BOARD_PAD) / CELL_STEP)));
    const vr = Math.max(0, Math.min(8, Math.floor((sy - BOARD_PAD) / CELL_STEP)));

    // 가장 가까운 가로/세로 틈 인덱스(0..7) 및 거리
    const nearGr = Math.max(0, Math.min(7, Math.round((sy - GAP_OFFSET - WALL_THICK * 0.5) / CELL_STEP)));
    const nearGc = Math.max(0, Math.min(7, Math.round((sx - GAP_OFFSET - WALL_THICK * 0.5) / CELL_STEP)));
    const gapY = GAP_OFFSET + nearGr * CELL_STEP + WALL_THICK * 0.5;
    const gapX = GAP_OFFSET + nearGc * CELL_STEP + WALL_THICK * 0.5;
    const distH = Math.abs(sy - gapY);
    const distV = Math.abs(sx - gapX);

    const wallType = distH <= distV ? 'h' : 'v';
    const anchorGr = wallType === 'h'
      ? nearGr
      : Math.max(0, Math.min(7, Math.round((sy - BOARD_PAD) / CELL_STEP - 1)));
    const anchorGc = wallType === 'v'
      ? nearGc
      : Math.max(0, Math.min(7, Math.round((sx - BOARD_PAD) / CELL_STEP - 1)));

    const logicalCell = _toLogicalCell(vr, vc);
    const logicalWall = _toLogicalWall(anchorGr, anchorGc);

    return {
      cellRow: logicalCell.r,
      cellCol: logicalCell.c,
      wallRow: logicalWall.r,
      wallCol: logicalWall.c,
      wallType,
      minGapDist: Math.min(distH, distV)
    };
  }

  function _onSvgPointerMove(e) {
    if (e.pointerType !== 'mouse') return;
    if (!_isMyTurn() || gameOver || pendingWall) return;
    const active = _activePlayerIdx();
    if (active < 0 || wallsLeft[active] <= 0) {
      if (hoveredWall) {
        hoveredWall = null;
        _renderBoard();
      }
      return;
    }

    const pt = _clientToSvg(e.clientX, e.clientY);
    if (!pt) return;
    const hit = _analyzePointer(pt.x, pt.y);
    const validMoves = _getValidMoves(active);
    const isMoveCell = validMoves.some((m) => m.row === hit.cellRow && m.col === hit.cellCol);

    if (hit.minGapDist <= 16 && !(isMoveCell && hit.minGapDist > 10)) {
      const nextHover = { row: hit.wallRow, col: hit.wallCol, type: hit.wallType };
      if (
        !hoveredWall ||
        hoveredWall.row !== nextHover.row ||
        hoveredWall.col !== nextHover.col ||
        hoveredWall.type !== nextHover.type
      ) {
        hoveredWall = nextHover;
        _renderBoard();
      }
    } else if (hoveredWall) {
      hoveredWall = null;
      _renderBoard();
    }
  }

  function _onSvgPointerLeave() {
    if (hoveredWall) {
      hoveredWall = null;
      _renderBoard();
    }
  }

  function _onSvgClick(e) {
    if (!_isMyTurn() || gameOver) return;
    const active = _activePlayerIdx();
    if (active < 0) return;

    const pt = _clientToSvg(e.clientX, e.clientY);
    if (!pt) return;

    const hit = _analyzePointer(pt.x, pt.y);
    const validMoves = _getValidMoves(active);
    const isMoveCell = validMoves.some((m) => m.row === hit.cellRow && m.col === hit.cellCol);

    // 1. 이동 가능한 칸 내부를 누르면 즉시 말 이동 (남은 벽이 없으면 틈 근처도 이동 우선)
    if (isMoveCell && (hit.minGapDist > 13 || wallsLeft[active] <= 0)) {
      pendingWall = null;
      hoveredWall = null;
      _handleMovePawn(hit.cellRow, hit.cellCol);
      return;
    }

    // 2. 그 외 칸 사이 틈(또는 비이동 영역)을 누르면 벽 미리보기
    if (wallsLeft[active] <= 0) {
      _showNotice('남은 벽이 없습니다. 이동 표시가 있는 칸을 눌러 말을 옮기세요.', true);
      if (typeof Sound !== 'undefined') {
        if (typeof Sound.play === 'function') Sound.play('alk.invalid');
        else if (Sound.playError) Sound.playError();
      }
      return;
    }

    // 같은 틈을 한 번 더 누르면 즉시 벽 설치
    if (
      pendingWall &&
      pendingWall.row === hit.wallRow &&
      pendingWall.col === hit.wallCol &&
      pendingWall.type === hit.wallType
    ) {
      _confirmPendingWall();
      return;
    }

    pendingWall = { row: hit.wallRow, col: hit.wallCol, type: hit.wallType };
    hoveredWall = null;
    if (typeof Sound !== 'undefined' && Sound.playPieceSelect) {
      Sound.playPieceSelect();
    }
    _renderBoard();
    _updateUI();
  }

  function _rotatePendingWall() {
    if (!pendingWall || !_isMyTurn() || gameOver) return;
    pendingWall = {
      row: pendingWall.row,
      col: pendingWall.col,
      type: pendingWall.type === 'h' ? 'v' : 'h'
    };
    if (typeof Sound !== 'undefined' && Sound.playPieceSelect) {
      Sound.playPieceSelect();
    }
    _renderBoard();
    _updateUI();
  }

  function _confirmPendingWall() {
    if (!pendingWall || !_isMyTurn() || gameOver) return;
    const active = _activePlayerIdx();
    if (active < 0) return;

    if (wallsLeft[active] <= 0) {
      _showNotice('남은 벽이 없습니다!', true);
      return;
    }

    const { row, col, type } = pendingWall;
    if (!_isValidWallPlacement(row, col, type)) {
      _showNotice('여기에 벽을 놓을 수 없거나 상대의 길이 완전히 막힙니다.', true);
      if (typeof Sound !== 'undefined') {
        if (typeof Sound.play === 'function') Sound.play('alk.invalid');
        else if (Sound.playError) Sound.playError();
      }
      return;
    }

    if (type === 'h') hWalls.add(`${row},${col}`);
    else vWalls.add(`${row},${col}`);

    wallsLeft[active]--;
    pendingWall = null;
    hoveredWall = null;

    if (typeof Sound !== 'undefined') {
      if (typeof Sound.play === 'function') Sound.play('alk.wall');
      else if (Sound.playApplePop) Sound.playApplePop();
    }

    if (!_isDevMode() && typeof P2P !== 'undefined') {
      P2P.send({
        type: 'quoridor_move',
        action: 'wall',
        playerIdx: active,
        wallType: type,
        row: row,
        col: col
      });
    }

    _nextTurn();
  }

  function _handleMovePawn(row, col) {
    if (!_isMyTurn() || gameOver) return;
    const active = _activePlayerIdx();
    if (active < 0) return;

    pawns[active] = { row, col };
    pendingWall = null;
    hoveredWall = null;

    if (typeof Sound !== 'undefined') {
      if (typeof Sound.play === 'function') Sound.play('alk.pawn');
      else if (Sound.playStone) Sound.playStone();
    }

    if (!_isDevMode() && typeof P2P !== 'undefined') {
      P2P.send({
        type: 'quoridor_move',
        action: 'pawn',
        playerIdx: active,
        row: row,
        col: col
      });
    }

    _checkWinCondition();
    if (!gameOver) {
      _nextTurn();
    } else {
      _renderBoard();
      _updateUI();
    }
  }

  /* ═══════════════════════════════════════════════════════════════
     SVG 보드 렌더링
     ═══════════════════════════════════════════════════════════════ */
  function _renderBoard() {
    if (!_svgEl) return;

    const isDev = _isDevMode();
    const active = _activePlayerIdx();
    const isMyTurn = _isMyTurn();
    const validMoves = (isMyTurn && !gameOver && active >= 0) ? _getValidMoves(active) : [];

    // 어느 행을 도착 줄(#e5d2b0)로 칠할지: 일반 모드에선 항상 화면 맨 윗줄(내 도착 줄), 개발자 모드에선 현재 턴의 도착 줄
    const goalLogicalRow = isDev
      ? (currentTurn === 0 ? 0 : 8)
      : (myPlayerIdx === 1 ? 8 : 0);

    const parts = [];
    parts.push(`<defs><clipPath id="q-board-clip"><rect x="${BOARD_PAD}" y="${BOARD_PAD}" width="${VIEW_SIZE - BOARD_PAD * 2}" height="${VIEW_SIZE - BOARD_PAD * 2}" rx="20"/></clipPath></defs>`);
    parts.push(`<rect x="0" y="0" width="${VIEW_SIZE}" height="${VIEW_SIZE}" rx="26" fill="#5a3d26"/>`);

    // 1. 9×9 칸 렌더링 (도착 줄 #e5d2b0, 일반 칸 #b98d5e, 외곽 갈색 라운딩에 맞춰 클리핑)
    parts.push('<g clip-path="url(#q-board-clip)">');
    for (let vr = 0; vr < BOARD_SIZE; vr++) {
      for (let vc = 0; vc < BOARD_SIZE; vc++) {
        const { r } = _toLogicalCell(vr, vc);
        const x = (BOARD_PAD + vc * CELL_STEP).toFixed(1);
        const y = (BOARD_PAD + vr * CELL_STEP).toFixed(1);
        const fill = r === goalLogicalRow ? '#e5d2b0' : '#b98d5e';
        parts.push(`<rect x="${x}" y="${y}" width="${CELL_SIZE}" height="${CELL_SIZE}" rx="4" fill="${fill}"/>`);
      }
    }
    parts.push('</g>');

    // 2. 설치된 가로/세로 벽 (#fbf6ea)
    hWalls.forEach((k) => {
      const [r, c] = k.split(',').map(Number);
      const { gr, gc } = _toVisualWall(r, c);
      const x = (BOARD_PAD + gc * CELL_STEP).toFixed(1);
      const y = (GAP_OFFSET + gr * CELL_STEP).toFixed(1);
      parts.push(`<rect x="${x}" y="${y}" width="${WALL_LEN}" height="${WALL_THICK}" rx="2" fill="#fbf6ea"/>`);
    });

    vWalls.forEach((k) => {
      const [r, c] = k.split(',').map(Number);
      const { gr, gc } = _toVisualWall(r, c);
      const x = (GAP_OFFSET + gc * CELL_STEP).toFixed(1);
      const y = (BOARD_PAD + gr * CELL_STEP).toFixed(1);
      parts.push(`<rect x="${x}" y="${y}" width="${WALL_THICK}" height="${WALL_LEN}" rx="2" fill="#fbf6ea"/>`);
    });

    // 3. 벽 미리보기 (확정 대기 pendingWall 우선, 없으면 마우스 hover)
    const preview = pendingWall || hoveredWall;
    if (preview && isMyTurn && !gameOver && active >= 0 && wallsLeft[active] > 0) {
      const isValid = _isValidWallPlacement(preview.row, preview.col, preview.type);
      const { gr, gc } = _toVisualWall(preview.row, preview.col);
      const isPending = !!pendingWall;
      const strokeCol = isValid
        ? (isPending ? '#fbf6ea' : 'rgba(251, 246, 234, 0.72)')
        : '#f06a5c';
      const fillCol = isValid
        ? (isPending ? 'rgba(251, 246, 234, 0.16)' : 'rgba(251, 246, 234, 0.08)')
        : 'rgba(240, 106, 92, 0.18)';

      if (preview.type === 'h') {
        const x = (BOARD_PAD + gc * CELL_STEP).toFixed(1);
        const y = (GAP_OFFSET + gr * CELL_STEP).toFixed(1);
        parts.push(`<rect x="${x}" y="${y}" width="${WALL_LEN}" height="${WALL_THICK}" rx="2" fill="${fillCol}" stroke="${strokeCol}" stroke-width="3" stroke-dasharray="9 6"/>`);
      } else {
        const x = (GAP_OFFSET + gc * CELL_STEP).toFixed(1);
        const y = (BOARD_PAD + gr * CELL_STEP).toFixed(1);
        parts.push(`<rect x="${x}" y="${y}" width="${WALL_THICK}" height="${WALL_LEN}" rx="2" fill="${fillCol}" stroke="${strokeCol}" stroke-width="3" stroke-dasharray="9 6"/>`);
      }
    }

    // 4. 이동 가능한 칸 점 표시
    validMoves.forEach((m) => {
      const { vr, vc } = _toVisualCell(m.row, m.col);
      const cx = (BOARD_PAD + vc * CELL_STEP + CELL_SIZE * 0.5).toFixed(1);
      const cy = (BOARD_PAD + vr * CELL_STEP + CELL_SIZE * 0.5).toFixed(1);
      parts.push(`<circle cx="${cx}" cy="${cy}" r="11" fill="rgba(22, 24, 27, 0.34)" stroke="rgba(251, 246, 234, 0.72)" stroke-width="2"/>`);
    });

    // 5. 두 말 렌더링 (Player 0 = 검은 말 #16181b, Player 1 = 흰 말 #fbf6ea)
    [1, 0].forEach((pIdx) => {
      const pos = pawns[pIdx];
      const { vr, vc } = _toVisualCell(pos.row, pos.col);
      const cx = BOARD_PAD + vc * CELL_STEP + CELL_SIZE * 0.5;
      const cy = BOARD_PAD + vr * CELL_STEP + CELL_SIZE * 0.5;
      const isTurn = !gameOver && currentTurn === pIdx;

      parts.push(`<circle cx="${(cx + 1).toFixed(1)}" cy="${(cy + 4).toFixed(1)}" r="25" fill="#1d1005" opacity=".35"/>`);
      if (pIdx === 0) {
        parts.push(`<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="25" fill="#16181b" stroke="${isTurn ? '#fbf6ea' : '#16181b'}" stroke-width="${isTurn ? '3' : '2'}"/>`);
      } else {
        parts.push(`<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="25" fill="#fbf6ea" stroke="${isTurn ? '#16181b' : '#8a6a40'}" stroke-width="${isTurn ? '3' : '2'}"/>`);
      }
    });

    _svgEl.innerHTML = parts.join('');
  }

  /* ═══════════════════════════════════════════════════════════════
     룰 검증: 벽 설치 & BFS 경로 존재 검사 & 점프 이동
     ═══════════════════════════════════════════════════════════════ */
  function _isValidWallPlacement(r, c, type) {
    if (r < 0 || r >= BOARD_SIZE - 1 || c < 0 || c >= BOARD_SIZE - 1) return false;

    if (type === 'h') {
      if (hWalls.has(`${r},${c}`)) return false;
      if (hWalls.has(`${r},${c - 1}`)) return false;
      if (hWalls.has(`${r},${c + 1}`)) return false;
      if (vWalls.has(`${r},${c}`)) return false;
    } else {
      if (vWalls.has(`${r},${c}`)) return false;
      if (vWalls.has(`${r - 1},${c}`)) return false;
      if (vWalls.has(`${r + 1},${c}`)) return false;
      if (hWalls.has(`${r},${c}`)) return false;
    }

    if (type === 'h') hWalls.add(`${r},${c}`);
    else vWalls.add(`${r},${c}`);

    const p0CanReach = _hasPathToGoal(0);
    const p1CanReach = _hasPathToGoal(1);

    if (type === 'h') hWalls.delete(`${r},${c}`);
    else vWalls.delete(`${r},${c}`);

    return p0CanReach && p1CanReach;
  }

  function _hasPathToGoal(playerIdx) {
    const start = pawns[playerIdx];
    const targetRow = (playerIdx === 0) ? 0 : 8;

    const queue = [{ r: start.row, c: start.col }];
    const visited = Array.from({ length: BOARD_SIZE }, () => Array(BOARD_SIZE).fill(false));
    visited[start.row][start.col] = true;

    while (queue.length > 0) {
      const { r, c } = queue.shift();
      if (r === targetRow) return true;

      const neighbors = _getAccessibleNeighbors(r, c);
      for (const next of neighbors) {
        if (!visited[next.r][next.c]) {
          visited[next.r][next.c] = true;
          queue.push(next);
        }
      }
    }
    return false;
  }

  function _getAccessibleNeighbors(r, c) {
    const list = [];
    const dirs = [
      { dr: -1, dc: 0 },
      { dr: 1, dc: 0 },
      { dr: 0, dc: -1 },
      { dr: 0, dc: 1 }
    ];

    for (const d of dirs) {
      const nr = r + d.dr;
      const nc = c + d.dc;
      if (nr >= 0 && nr < BOARD_SIZE && nc >= 0 && nc < BOARD_SIZE) {
        if (!_isBlockedByWall(r, c, nr, nc)) {
          list.push({ r: nr, c: nc });
        }
      }
    }
    return list;
  }

  function _isBlockedByWall(r1, c1, r2, c2) {
    if (r1 === r2) {
      const minC = Math.min(c1, c2);
      if (vWalls.has(`${r1},${minC}`) || vWalls.has(`${r1 - 1},${minC}`)) {
        return true;
      }
    } else if (c1 === c2) {
      const minR = Math.min(r1, r2);
      if (hWalls.has(`${minR},${c1}`) || hWalls.has(`${minR},${c1 - 1}`)) {
        return true;
      }
    }
    return false;
  }

  function _getValidMoves(playerIdx) {
    const me = pawns[playerIdx];
    const opp = pawns[1 - playerIdx];
    const moves = [];

    const dirs = [
      { dr: -1, dc: 0 },
      { dr: 1, dc: 0 },
      { dr: 0, dc: -1 },
      { dr: 0, dc: 1 }
    ];

    for (const d of dirs) {
      const nr = me.row + d.dr;
      const nc = me.col + d.dc;

      if (nr < 0 || nr >= BOARD_SIZE || nc < 0 || nc >= BOARD_SIZE) continue;
      if (_isBlockedByWall(me.row, me.col, nr, nc)) continue;

      if (nr === opp.row && nc === opp.col) {
        const jumpR = nr + d.dr;
        const jumpC = nc + d.dc;

        const canJumpStraight = (
          jumpR >= 0 && jumpR < BOARD_SIZE &&
          jumpC >= 0 && jumpC < BOARD_SIZE &&
          !_isBlockedByWall(opp.row, opp.col, jumpR, jumpC)
        );

        if (canJumpStraight) {
          moves.push({ row: jumpR, col: jumpC });
        } else {
          const sideDirs = (d.dr !== 0)
            ? [{ dr: 0, dc: -1 }, { dr: 0, dc: 1 }]
            : [{ dr: -1, dc: 0 }, { dr: 1, dc: 0 }];

          for (const sd of sideDirs) {
            const diagR = opp.row + sd.dr;
            const diagC = opp.col + sd.dc;
            if (
              diagR >= 0 && diagR < BOARD_SIZE &&
              diagC >= 0 && diagC < BOARD_SIZE &&
              !_isBlockedByWall(opp.row, opp.col, diagR, diagC)
            ) {
              moves.push({ row: diagR, col: diagC });
            }
          }
        }
      } else {
        moves.push({ row: nr, col: nc });
      }
    }

    return moves;
  }

  function _nextTurn() {
    currentTurn = 1 - currentTurn;
    moveCount++;
    pendingWall = null;
    hoveredWall = null;
    _renderBoard();
    _updateUI();
  }

  function _checkWinCondition() {
    if (gameOver) return;
    if (pawns[0].row === 0) {
      _endGame(0);
    } else if (pawns[1].row === 8) {
      _endGame(1);
    }
  }

  function _endGame(winnerIdx, reason) {
    if (gameOver) return;
    gameOver = true;
    pendingWall = null;
    hoveredWall = null;
    const iWon = !amISpectator && (winnerIdx === myPlayerIdx);

    _renderBoard();
    _updateUI();

    if (typeof Sound !== 'undefined') {
      if (iWon && Sound.playWin) Sound.playWin();
      else if (Sound.playLose) Sound.playLose();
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
    const pIdx = players.findIndex((p) => String(p.id) === String(playerId));
    if (pIdx !== 0 && pIdx !== 1) return;
    const winnerIdx = 1 - pIdx;
    const remainingPlayer = players[winnerIdx];
    const iWon = !amISpectator && (winnerIdx === myPlayerIdx);
    const reason = iWon
      ? '상대방이 나가서 승리했어요!'
      : `${remainingPlayer ? remainingPlayer.name : '상대방'} 승리! (상대방 퇴장)`;
    _endGame(winnerIdx, reason);
  }

  function _resign(isLocal) {
    if (isLocal) {
      const isDev = _isDevMode();
      const resignerIdx = isDev ? currentTurn : myPlayerIdx;
      if (!isDev && typeof P2P !== 'undefined') {
        P2P.send({ type: 'quoridor_resign', resignerIdx });
      }
      const winnerIdx = 1 - resignerIdx;
      const iWon = !amISpectator && (winnerIdx === myPlayerIdx);
      _endGame(winnerIdx, iWon ? '상대방이 기권하여 승리했습니다!' : '기권하여 패배했습니다.');
    }
  }

  /* ═══════════════════════════════════════════════════════════════
     UI 갱신 (사람 줄 · 진행 수 · 행동 막대)
     ═══════════════════════════════════════════════════════════════ */
  function _updateUI() {
    const metaEl = document.getElementById('qd-move-meta');
    if (metaEl) metaEl.textContent = `${moveCount}번째 수`;

    if (window.App && typeof window.App.updateInGameTurn === 'function') {
      window.App.updateInGameTurn(currentTurn);
    }

    const opSlot = document.getElementById('qd-op-slot');
    const meSlot = document.getElementById('qd-me-slot');
    const bottomIdx = myPlayerIdx === 1 ? 1 : 0;
    const topIdx = 1 - bottomIdx;
    const mePlayer = _getPlayer(bottomIdx);
    const opPlayer = _getPlayer(topIdx);

    if (window.GachiStage) {
      if (opSlot) {
        opSlot.innerHTML = window.GachiStage.renderPlayerStrip({
          player: opPlayer,
          subText: `${topIdx === 0 ? '검은 말' : '흰 말'}, 남은 벽`,
          bigHtml: `${wallsLeft[topIdx]}`,
          isTurn: !gameOver && currentTurn === topIdx
        });
      }
      if (meSlot) {
        meSlot.innerHTML = window.GachiStage.renderPlayerStrip({
          player: mePlayer,
          nameOverride: amISpectator ? mePlayer.name : '나',
          subText: `${bottomIdx === 0 ? '검은 말' : '흰 말'}, 남은 벽`,
          bigHtml: `${wallsLeft[bottomIdx]}`,
          isTurn: !gameOver && currentTurn === bottomIdx
        });
      }
    }

    const titleEl = document.getElementById('qd-prompt-title');
    const subEl = document.getElementById('qd-prompt-sub');
    const btnsEl = document.getElementById('qd-action-btns');
    if (!titleEl || !subEl || !btnsEl) return;

    const isMyTurn = _isMyTurn();
    const active = _activePlayerIdx();
    const turnPlayer = _getPlayer(currentTurn);
    const turnName = (turnPlayer && turnPlayer.name) || (currentTurn === 0 ? '검은 말' : '흰 말');

    if (gameOver) {
      titleEl.textContent = '대국이 끝났어요';
      subEl.textContent = '잠시 후 결과 화면으로 넘어갑니다.';
      btnsEl.innerHTML = '';
      return;
    }

    if (amISpectator) {
      titleEl.textContent = `${turnName} 차례예요`;
      subEl.textContent = '관전 중입니다.';
      btnsEl.innerHTML = '';
      return;
    }

    if (isMyTurn && pendingWall) {
      const canPlace = _isValidWallPlacement(pendingWall.row, pendingWall.col, pendingWall.type);
      titleEl.textContent = canPlace ? '여기에 벽을 세울까요?' : '이 자리엔 벽을 세울 수 없어요';
      subEl.textContent = canPlace
        ? '같은 틈을 한 번 더 누르면 바로 설치돼요.'
        : '다른 틈을 눌러 위치를 바꿔 보세요.';
      btnsEl.innerHTML = `
        <button type="button" class="go" id="btn-qd-place"${canPlace ? '' : ' disabled'}>벽 세우기</button>
      `;
    } else if (isMyTurn) {
      const hasWalls = active >= 0 && wallsLeft[active] > 0;
      titleEl.textContent = hasWalls ? '말을 옮기거나 벽을 세우세요' : '말을 옮기세요';
      subEl.textContent = hasWalls
        ? '칸을 누르면 이동, 틈을 두 번 누르면 벽이 설치돼요.'
        : '남은 벽이 없어요. 이동 표시가 있는 칸을 눌러 말을 옮기세요.';
      btnsEl.innerHTML = '';
    } else {
      titleEl.textContent = `${turnName} 차례예요`;
      subEl.textContent = '상대가 말을 옮기거나 벽을 세우고 있어요.';
      btnsEl.innerHTML = '';
    }

    const placeBtn = document.getElementById('btn-qd-place');
    if (placeBtn) placeBtn.addEventListener('click', _confirmPendingWall);
  }

  function _showNotice(msg, isError = false) {
    if (typeof App !== 'undefined' && App.showToast) {
      App.showToast(msg, isError ? 'error' : 'info');
    }
  }

  /* ═══════════════════════════════════════════════════════════════
     P2P 동기화
     ═══════════════════════════════════════════════════════════════ */
  function _onMessage(data, senderId) {
    if (!data || typeof data !== 'object') return;
    if (gameOver && data.type !== 'quoridor_rematch') return;

    const isHost = typeof P2P !== 'undefined' && typeof P2P.isHost === 'function' && P2P.isHost();
    const players = (_context && _context.players) || [];
    const senderSeatIdx = (isHost && senderId && senderId !== 'host')
      ? players.findIndex((p) => String(p.id) === String(senderId))
      : -1;

    if (data.type === 'quoridor_move') {
      if (isHost && senderId && senderId !== 'host') {
        if ((senderSeatIdx !== 0 && senderSeatIdx !== 1) || senderSeatIdx !== currentTurn) return;
      }
      const playerIdx = (senderSeatIdx === 0 || senderSeatIdx === 1)
        ? senderSeatIdx
        : ((typeof data.playerIdx === 'number') ? data.playerIdx : (1 - myPlayerIdx));
      if (playerIdx !== 0 && playerIdx !== 1) return;
      if (playerIdx === myPlayerIdx) return;

      const row = Number(data.row);
      const col = Number(data.col);
      if (!Number.isInteger(row) || !Number.isInteger(col) || row < 0 || row >= BOARD_SIZE || col < 0 || col >= BOARD_SIZE) return;

      if (data.action === 'pawn') {
        pawns[playerIdx] = { row, col };
        if (typeof Sound !== 'undefined') {
          if (typeof Sound.play === 'function') Sound.play('alk.pawn');
          else if (Sound.playStone) Sound.playStone();
        }
        _checkWinCondition();
        if (!gameOver) {
          currentTurn = 1 - playerIdx;
          moveCount++;
          pendingWall = null;
          _renderBoard();
          _updateUI();
        }
      } else if (data.action === 'wall') {
        if (wallsLeft[playerIdx] <= 0 || row >= BOARD_SIZE - 1 || col >= BOARD_SIZE - 1) return;
        if (data.wallType === 'h') {
          hWalls.add(`${row},${col}`);
        } else if (data.wallType === 'v') {
          vWalls.add(`${row},${col}`);
        } else {
          return;
        }
        wallsLeft[playerIdx]--;
        if (typeof Sound !== 'undefined') {
          if (typeof Sound.play === 'function') Sound.play('alk.wall');
          else if (Sound.playApplePop) Sound.playApplePop();
        }
        currentTurn = 1 - playerIdx;
        moveCount++;
        pendingWall = null;
        _renderBoard();
        _updateUI();
      } else {
        return;
      }

      if (isHost && senderId && senderId !== 'host' && typeof P2P !== 'undefined') {
        P2P.send({ ...data, playerIdx }, null, senderId);
      }
    } else if (data.type === 'quoridor_snapshot') {
      pawns = data.pawns || pawns;
      wallsLeft = data.wallsLeft || wallsLeft;
      hWalls = new Set(data.hWalls || []);
      vWalls = new Set(data.vWalls || []);
      currentTurn = (typeof data.currentTurn === 'number') ? data.currentTurn : currentTurn;
      if (typeof data.moveCount === 'number' && data.moveCount >= 1) moveCount = data.moveCount;
      gameOver = !!data.gameOver;
      pendingWall = null;
      _renderBoard();
      _updateUI();
    } else if (data.type === 'quoridor_resign') {
      if (isHost && senderId && senderId !== 'host' && typeof P2P !== 'undefined') {
        if (senderSeatIdx !== 0 && senderSeatIdx !== 1) return;
        P2P.send(data, null, senderId);
      }
      _endGame(myPlayerIdx >= 0 ? myPlayerIdx : 0, '상대방이 기권하여 승리했습니다!');
    } else if (data.type === 'quoridor_rematch') {
      if (isHost && senderId && senderId !== 'host' && typeof P2P !== 'undefined') {
        if (senderSeatIdx !== 0 && senderSeatIdx !== 1) return;
        P2P.send(data, null, senderId);
      }
      _doRematch();
    }
  }

  function sendSnapshotTo(targetPeerId) {
    if (typeof P2P !== 'undefined' && P2P.isHost && P2P.isHost()) {
      P2P.send({
        type: 'quoridor_snapshot',
        pawns: pawns,
        wallsLeft: wallsLeft,
        hWalls: Array.from(hWalls),
        vWalls: Array.from(vWalls),
        currentTurn: currentTurn,
        moveCount: moveCount,
        gameOver: gameOver
      }, targetPeerId);
    }
  }

  function rematch() {
    if (typeof P2P !== 'undefined') {
      P2P.send({ type: 'quoridor_rematch' });
    }
    _doRematch();
  }

  function _doRematch() {
    const container = _container || document.getElementById('game-content');
    if (container) init(container, _onResult, _context);
  }

  function destroy() {
    if (_finishTimer) {
      clearTimeout(_finishTimer);
      _finishTimer = null;
    }
    const resignBtn = _rootEl && _rootEl.querySelector('#btn-qd-resign');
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
        if (ok) {
          _resign(true);
        }
      });
    }

    if (_svgEl) {
      _svgEl.removeEventListener('click', _onSvgClick);
      _svgEl.removeEventListener('pointermove', _onSvgPointerMove);
      _svgEl.removeEventListener('pointerleave', _onSvgPointerLeave);
      _svgEl = null;
    }
    _rootEl = null;
    if (typeof P2P !== 'undefined') {
      P2P.offMessage(_onMessage);
    }
    gameOver = true;
  }

  return {
    init,
    destroy,
    rematch,
    sendSnapshotTo,
    removePlayer,
    _debug: {
      getState: () => ({ pawns, wallsLeft, hWalls: Array.from(hWalls), vWalls: Array.from(vWalls), currentTurn, moveCount, pendingWall, gameOver }),
      setPendingWall: (row, col, type) => {
        pendingWall = { row, col, type };
        _renderBoard();
        _updateUI();
      },
      placeWallDirect: (row, col, type) => {
        if (type === 'h') hWalls.add(`${row},${col}`);
        else vWalls.add(`${row},${col}`);
        _renderBoard();
      }
    }
  };
})();
