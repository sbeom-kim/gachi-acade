/**
 * janggi.js — 장기 (배치 B: 좌측 참가자 + 정중앙 원목 9×10 장기판 + 우측 무경계 채팅)
 * - 전통 원목 팔각 장기 기물 이미지(assets/janggi/{cho|han}_{type}.png) 사용
 * - P2P: JANGGI_MOVE | JANGGI_RESIGN | JANGGI_SNAPSHOT
 */
const JanggiGame = (() => {
  'use strict';

  const VIEW_SIZE = 740;
  const PAD_X = 46;
  const PAD_Y = 44;
  const STEP_X = 81;    // 46 + 8 * 81 = 694
  const STEP_Y = 72.4;  // 44 + 9 * 72.4 = 695.6
  const START_CLOCK_SEC = 600; // 각자 10분

  const PIECE_NAMES = {
    king: '궁',
    cha: '차',
    po: '포',
    ma: '마',
    sang: '상',
    sa: '사',
    zol: '졸'
  };
  // 전통 장기 기물 크기 위계 (궁 대 / 차·포·마·상 중 / 사·졸 소 · 원본 PNG 비율 119:105)
  const PIECE_SPEC = {
    king: { w: 78, h: 68.8, sel: 38 },
    cha:  { w: 66, h: 58.2, sel: 33 },
    po:   { w: 66, h: 58.2, sel: 33 },
    ma:   { w: 66, h: 58.2, sel: 33 },
    sang: { w: 66, h: 58.2, sel: 33 },
    sa:   { w: 54, h: 47.6, sel: 28 },
    zol:  { w: 54, h: 47.6, sel: 28 }
  };

  let _container = null;
  let _rootEl = null;
  let _svgEl = null;
  let _piecesLayer = null;
  let _onResult = null;
  let _context = null;

  let mySide = 'cho';
  let amISpectator = false;
  let currentTurn = 'cho';
  let isHost = false;
  let myId = '';
  let players = [];
  let moveCount = 0;
  let isGameOver = false;
  let _finishTimer = null;

  let clocks = { cho: START_CLOCK_SEC, han: START_CLOCK_SEC };
  let _clockInterval = null;

  let board = Array(10).fill(null).map(() => Array(9).fill(null));
  let selectedPos = null;
  let legalMoves = [];
  let lastMove = null;
  let isCheck = false;

  function _formatClock(sec) {
    const clamped = Math.max(0, Math.floor(Number(sec) || 0));
    const m = Math.floor(clamped / 60);
    const s = clamped % 60;
    return `${m}:${String(s).padStart(2, '0')}`;
  }

  function _buildStaticBoardSvg() {
    const lines = [];
    for (let r = 0; r < 10; r++) {
      const y = (PAD_Y + r * STEP_Y).toFixed(1);
      lines.push(`<path d="M${PAD_X} ${y}H${PAD_X + 8 * STEP_X}"/>`);
    }
    for (let c = 0; c < 9; c++) {
      const x = PAD_X + c * STEP_X;
      lines.push(`<path d="M${x} ${PAD_Y.toFixed(1)}V${(PAD_Y + 9 * STEP_Y).toFixed(1)}"/>`);
    }
    const px0 = PAD_X + 3 * STEP_X;
    const px1 = PAD_X + 5 * STEP_X;
    const pyTop1 = (PAD_Y + 2 * STEP_Y).toFixed(1);
    const pyBot0 = (PAD_Y + 7 * STEP_Y).toFixed(1);
    const pyBot1 = (PAD_Y + 9 * STEP_Y).toFixed(1);
    lines.push(`<path d="M${px0} ${PAD_Y.toFixed(1)}L${px1} ${pyTop1}M${px1} ${PAD_Y.toFixed(1)}L${px0} ${pyTop1}M${px0} ${pyBot0}L${px1} ${pyBot1}M${px1} ${pyBot0}L${px0} ${pyBot1}"/>`);

    const starPoints = [
      [2, 1], [2, 7],
      [3, 0], [3, 2], [3, 4], [3, 6], [3, 8],
      [6, 0], [6, 2], [6, 4], [6, 6], [6, 8],
      [7, 1], [7, 7]
    ];
    const stars = starPoints.map(([r, c]) => {
      const sx = PAD_X + c * STEP_X;
      const sy = PAD_Y + r * STEP_Y;
      return `<path d="M${sx - 6} ${sy.toFixed(1)}H${sx + 6}M${sx} ${(sy - 6).toFixed(1)}V${(sy + 6).toFixed(1)}"/>`;
    }).join('');

    return `
      <svg id="janggi-svg" viewBox="0 0 ${VIEW_SIZE} ${VIEW_SIZE}" role="img" aria-label="장기판">
        <defs>
          <filter id="jg-piece-shadow" x="-18%" y="-18%" width="136%" height="145%">
            <feDropShadow dx="0" dy="2.5" stdDeviation="1.8" flood-color="#1a1205" flood-opacity="0.34"/>
          </filter>
        </defs>
        <rect x="1" y="1" width="${VIEW_SIZE - 2}" height="${VIEW_SIZE - 2}" rx="16" ry="16" fill="#e6c373" stroke="#9e7438" stroke-width="3"/>
        <rect x="${PAD_X}" y="${PAD_Y}" width="${8 * STEP_X}" height="${(9 * STEP_Y).toFixed(1)}" fill="none" stroke="#2f2108" stroke-width="2.8"/>
        <g stroke="#2f2108" stroke-width="1.6" fill="none">${lines.join('')}</g>
        <g stroke="#2f2108" stroke-width="2" fill="none">${stars}</g>
        <g id="jg-pieces-svg-layer"></g>
      </svg>
    `;
  }

  function init(container, onResult, context) {
    _stopTimers();
    _container = container;
    _onResult = onResult;
    _context = context || {};

    isHost = !!((typeof P2P !== 'undefined' && P2P.isHost && P2P.isHost()) || _context.isHost || _context.isDevMode);
    myId = String(_context.myId || (typeof P2P !== 'undefined' && P2P.getMyId ? P2P.getMyId() : '') || '');
    players = (_context.players && _context.players.length > 0)
      ? _context.players
      : [{ id: myId, name: _context.myNickname || '플레이어', isHost: true }];

    const isDev = !!_context.isDevMode;
    const isP0 = players.length > 0 && String(players[0].id) === myId;
    const isP1 = players.length > 1 && String(players[1].id) === myId;
    amISpectator = !isDev && (!!_context.isSpectator || (players.length >= 2 && !isP0 && !isP1));
    mySide = (!amISpectator && isP1) ? 'han' : 'cho';

    isGameOver = false;
    currentTurn = 'cho';
    moveCount = 0;
    selectedPos = null;
    legalMoves = [];
    lastMove = null;
    isCheck = false;
    clocks = { cho: START_CLOCK_SEC, han: START_CLOCK_SEC };

    _buildStandardBoard();

    container.innerHTML = `
      <div class="g B janggi" id="janggi-stage">
        <div class="in">
          <header class="hd">
            <h1>장기<span id="jg-move-count">첫 수</span></h1>
            <button type="button" class="hd-resign${amISpectator ? ' hidden' : ''}" id="btn-jg-resign">기권</button>
            <button type="button" data-gachi-act="rules">규칙</button>
            <button type="button" class="m" data-gachi-act="chat">채팅</button>
            <button type="button" data-gachi-act="exit">나가기</button>
          </header>
          <div class="op" id="jg-opp-seat"></div>
          <main class="md">
            <div class="ob">${_buildStaticBoardSvg()}</div>
          </main>
          <div class="me" id="jg-me-seat"></div>
          <footer class="ac">
            <div class="tt">
              <h2 id="jg-prompt-title">옮길 말을 눌러 주세요</h2>
              <p id="jg-prompt-sub">말을 누르면 갈 수 있는 곳과 잡을 수 있는 말이 보여요.</p>
            </div>
            <div class="bt"></div>
          </footer>
        </div>
      </div>
    `;

    _rootEl = container.querySelector('#janggi-stage');
    _svgEl = container.querySelector('#janggi-svg');
    _piecesLayer = container.querySelector('#jg-pieces-svg-layer');

    if (window.GachiStage) {
      window.GachiStage.bindHeaderActions(_rootEl, {
        onRules: () => {
          window.GachiStage.openRulesModal(_rootEl, {
            id: 'janggi-rules-modal',
            title: '장기 규칙',
            sections: [
              { heading: '승리 조건', lines: ['상대의 궁(漢 또는 楚)을 잡으면 즉시 이깁니다.'] },
              { heading: '진영과 차림', lines: ['초(楚·파랑)가 선공, 한(漢·빨강)이 후공이며 표준 마상상마(안상차림)로 시작합니다.'] },
              { heading: '말 움직이기', lines: ['내 말을 누르면 갈 수 있는 빈칸은 점으로, 잡을 수 있는 상대 말은 점선 테두리로 보여요.'] }
            ]
          });
        }
      });
    }

    if (_svgEl) {
      _svgEl.addEventListener('click', _handleBoardClick);
    }

    const resignBtn = _rootEl.querySelector('#btn-jg-resign');
    if (resignBtn && !amISpectator) {
      resignBtn.addEventListener('click', async () => {
        if (isGameOver) return;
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

    _startClockTicker();
    _renderAll();

    if (typeof P2P !== 'undefined' && typeof P2P.onMessage === 'function') {
      P2P.offMessage(_onMessage);
      P2P.onMessage(_onMessage);
    }
    if (typeof Sound !== 'undefined' && Sound.playStart) Sound.playStart();
  }

  function _buildStandardBoard() {
    board = Array(10).fill(null).map(() => Array(9).fill(null));
    // 한(漢) 상단 rows 0~3 (마상상마)
    board[0][0] = { side: 'han', type: 'cha' };
    board[0][1] = { side: 'han', type: 'ma' };
    board[0][2] = { side: 'han', type: 'sang' };
    board[0][3] = { side: 'han', type: 'sa' };
    board[0][5] = { side: 'han', type: 'sa' };
    board[0][6] = { side: 'han', type: 'sang' };
    board[0][7] = { side: 'han', type: 'ma' };
    board[0][8] = { side: 'han', type: 'cha' };
    board[1][4] = { side: 'han', type: 'king' };
    board[2][1] = { side: 'han', type: 'po' };
    board[2][7] = { side: 'han', type: 'po' };
    for (let c = 0; c < 9; c += 2) board[3][c] = { side: 'han', type: 'zol' };

    // 초(楚) 하단 rows 6~9 (마상상마)
    board[9][0] = { side: 'cho', type: 'cha' };
    board[9][1] = { side: 'cho', type: 'ma' };
    board[9][2] = { side: 'cho', type: 'sang' };
    board[9][3] = { side: 'cho', type: 'sa' };
    board[9][5] = { side: 'cho', type: 'sa' };
    board[9][6] = { side: 'cho', type: 'sang' };
    board[9][7] = { side: 'cho', type: 'ma' };
    board[9][8] = { side: 'cho', type: 'cha' };
    board[8][4] = { side: 'cho', type: 'king' };
    board[7][1] = { side: 'cho', type: 'po' };
    board[7][7] = { side: 'cho', type: 'po' };
    for (let c = 0; c < 9; c += 2) board[6][c] = { side: 'cho', type: 'zol' };
  }

  function _startClockTicker() {
    if (_clockInterval) clearInterval(_clockInterval);
    _clockInterval = setInterval(() => {
      if (isGameOver) return;
      if (clocks[currentTurn] > 0) {
        clocks[currentTurn]--;
        _renderPlayers();
      }
    }, 1000);
  }

  function _stopTimers() {
    if (_clockInterval) { clearInterval(_clockInterval); _clockInterval = null; }
    if (_finishTimer) { clearTimeout(_finishTimer); _finishTimer = null; }
  }

  function _renderAll() {
    _renderHeader();
    _renderPlayers();
    _renderBoardPieces();
    _renderActionPrompt();
  }

  function _renderHeader() {
    const moveEl = _rootEl && _rootEl.querySelector('#jg-move-count');
    if (moveEl) moveEl.textContent = moveCount > 0 ? `${moveCount}번째 수` : '첫 수';
  }

  function _renderPlayers() {
    if (!_rootEl || !window.GachiStage) return;
    const choPlayer = players[0] || { id: 'p1', name: '초', avatarIcon: 'ga-avatar ga-av-cat', avatarColor: '#1560a0' };
    const hanPlayer = players[1] || { id: 'p2', name: '한', avatarIcon: 'ga-avatar ga-av-rabbit', avatarColor: '#e0a91b' };

    const mySeatSide = mySide === 'han' ? 'han' : 'cho';
    const oppSeatSide = mySeatSide === 'cho' ? 'han' : 'cho';
    const myObj = mySeatSide === 'cho' ? choPlayer : hanPlayer;
    const oppObj = oppSeatSide === 'cho' ? choPlayer : hanPlayer;

    const oppEl = _rootEl.querySelector('#jg-opp-seat');
    const meEl = _rootEl.querySelector('#jg-me-seat');
    if (oppEl) {
      oppEl.innerHTML = window.GachiStage.renderPlayerStrip({
        player: oppObj,
        nameOverride: oppObj.name || (oppSeatSide === 'cho' ? '초' : '한'),
        subText: oppSeatSide === 'cho' ? '초' : '한',
        bigHtml: _formatClock(clocks[oppSeatSide]),
        isTurn: !isGameOver && currentTurn === oppSeatSide
      });
    }
    if (meEl) {
      meEl.innerHTML = window.GachiStage.renderPlayerStrip({
        player: myObj,
        nameOverride: myObj.name || (mySeatSide === 'cho' ? '초' : '한'),
        subText: mySeatSide === 'cho' ? '초' : '한',
        bigHtml: _formatClock(clocks[mySeatSide]),
        isTurn: !isGameOver && currentTurn === mySeatSide
      });
    }

    if (window.App && typeof window.App.updateInGameTurn === 'function') {
      window.App.updateInGameTurn(currentTurn === 'cho' ? 0 : 1);
    }
  }

  function _renderBoardPieces() {
    if (!_piecesLayer) return;
    const flip = mySide === 'han';
    const coord = (r, c) => ({
      x: PAD_X + (flip ? (8 - c) : c) * STEP_X,
      y: PAD_Y + (flip ? (9 - r) : r) * STEP_Y
    });

    const parts = [];

    if (lastMove) {
      const fromPt = coord(lastMove.from.r, lastMove.from.c);
      parts.push(`<circle cx="${fromPt.x}" cy="${fromPt.y.toFixed(1)}" r="9" fill="#16181b" opacity=".3"/>`);
    }

    for (let r = 0; r < 10; r++) {
      for (let c = 0; c < 9; c++) {
        const piece = board[r][c];
        if (!piece) continue;
        const { x, y } = coord(r, c);
        const spec = PIECE_SPEC[piece.type] || PIECE_SPEC.cha;
        const imgX = (x - spec.w / 2).toFixed(1);
        const imgY = (y - spec.h / 2).toFixed(1);

        parts.push(`<image href="assets/janggi/${piece.side}_${piece.type}.png" x="${imgX}" y="${imgY}" width="${spec.w}" height="${spec.h}" preserveAspectRatio="xMidYMid meet" filter="url(#jg-piece-shadow)"/>`);

        if (isCheck && piece.type === 'king' && piece.side === currentTurn) {
          parts.push(`<circle cx="${x}" cy="${y.toFixed(1)}" r="41" fill="none" stroke="#d12a20" stroke-width="4.5"/>`);
        }
      }
    }

    if (selectedPos) {
      const selPt = coord(selectedPos.r, selectedPos.c);
      const selPiece = board[selectedPos.r][selectedPos.c];
      const spec = (selPiece && PIECE_SPEC[selPiece.type]) || PIECE_SPEC.cha;
      const d = spec.sel;
      const arm = 12;
      const col = (selPiece && selPiece.side === 'han') ? '#d12a20' : '#0070f3';
      const x1 = (selPt.x - d).toFixed(1);
      const x2 = (selPt.x + d).toFixed(1);
      const y1 = (selPt.y - d).toFixed(1);
      const y2 = (selPt.y + d).toFixed(1);
      parts.push(`<path d="M${x1} ${(selPt.y - d + arm).toFixed(1)}V${y1}H${(selPt.x - d + arm).toFixed(1)}M${(selPt.x + d - arm).toFixed(1)} ${y1}H${x2}V${(selPt.y - d + arm).toFixed(1)}M${x1} ${(selPt.y + d - arm).toFixed(1)}V${y2}H${(selPt.x - d + arm).toFixed(1)}M${(selPt.x + d - arm).toFixed(1)} ${y2}H${x2}V${(selPt.y + d - arm).toFixed(1)}" fill="none" stroke="${col}" stroke-width="4.2" stroke-linecap="round" stroke-linejoin="round"/>`);
    }

    legalMoves.forEach(m => {
      const pt = coord(m.r, m.c);
      if (m.isCapture) {
        parts.push(`<circle cx="${pt.x}" cy="${pt.y.toFixed(1)}" r="33" fill="rgba(209, 42, 32, 0.12)" stroke="#d12a20" stroke-width="4" stroke-dasharray="9 6"/>`);
      } else {
        parts.push(`<circle cx="${pt.x}" cy="${pt.y.toFixed(1)}" r="11" fill="#16181b" opacity=".52"/>`);
      }
    });

    _piecesLayer.innerHTML = parts.join('');
  }

  function _renderActionPrompt() {
    if (!_rootEl) return;
    const titleEl = _rootEl.querySelector('#jg-prompt-title');
    const subEl = _rootEl.querySelector('#jg-prompt-sub');
    if (!titleEl || !subEl) return;

    const isDev = !!(_context && _context.isDevMode);
    const turnIdx = currentTurn === 'cho' ? 0 : 1;
    const turnName = (players[turnIdx] && players[turnIdx].name) || (currentTurn === 'cho' ? '초' : '한');

    if (isGameOver) {
      titleEl.textContent = '대국이 끝났어요';
      subEl.textContent = '결과를 확인해 주세요.';
      return;
    }
    if (amISpectator && !isDev) {
      titleEl.textContent = `${turnName}님 차례예요`;
      subEl.textContent = isCheck ? '장군 상태예요. 관전하고 있어요.' : '관전하고 있어요.';
      return;
    }
    if (!_isMyTurn()) {
      titleEl.textContent = `${turnName}님 차례예요`;
      subEl.textContent = isCheck ? '상대 궁에 장군을 불렀어요.' : '상대가 수를 고르고 있어요.';
      return;
    }

    if (selectedPos && board[selectedPos.r][selectedPos.c]) {
      const sel = board[selectedPos.r][selectedPos.c];
      const pName = (sel.type === 'zol' && sel.side === 'han') ? '병' : (PIECE_NAMES[sel.type] || '말');
      const noBatchim = sel.type === 'cha' || sel.type === 'po' || sel.type === 'ma' || sel.type === 'sa';
      titleEl.textContent = `${pName}${noBatchim ? '를' : '을'} 옮기세요`;
      subEl.textContent = legalMoves.length > 0
        ? '점은 갈 수 있는 곳, 점선은 잡을 수 있는 말이에요.'
        : '이 말은 지금 갈 수 있는 곳이 없어요.';
      return;
    }

    if (isCheck) {
      titleEl.textContent = '장군이에요! 궁을 지켜 주세요';
      subEl.textContent = '공격을 막거나 궁을 피할 말을 누르세요.';
      return;
    }

    titleEl.textContent = isDev ? `${currentTurn === 'cho' ? '초' : '한'} 차례예요` : '옮길 말을 눌러 주세요';
    subEl.textContent = '말을 누르면 갈 수 있는 곳과 잡을 수 있는 말이 보여요.';
  }

  function _handleBoardClick(e) {
    if (!_isMyTurn() || isGameOver || !_svgEl) return;
    const rect = _svgEl.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const svgX = ((e.clientX - rect.left) / rect.width) * VIEW_SIZE;
    const svgY = ((e.clientY - rect.top) / rect.height) * VIEW_SIZE;

    const visC = Math.round((svgX - PAD_X) / STEP_X);
    const visR = Math.round((svgY - PAD_Y) / STEP_Y);
    if (visC < 0 || visC > 8 || visR < 0 || visR > 9) return;

    const flip = mySide === 'han';
    const r = flip ? (9 - visR) : visR;
    const c = flip ? (8 - visC) : visC;

    if (selectedPos) {
      const targetMove = legalMoves.find(m => m.r === r && m.c === c);
      if (targetMove) {
        _makeMove(selectedPos.r, selectedPos.c, r, c, true);
        return;
      }
    }

    const piece = board[r][c];
    const isDev = !!(_context && _context.isDevMode);
    if (piece && (isDev ? piece.side === currentTurn : piece.side === mySide)) {
      if (selectedPos && selectedPos.r === r && selectedPos.c === c) {
        selectedPos = null;
        legalMoves = [];
      } else {
        selectedPos = { r, c };
        legalMoves = _getLegalMoves(r, c);
        if (typeof Sound !== 'undefined' && Sound.playClick) Sound.playClick();
      }
      _renderBoardPieces();
      _renderActionPrompt();
      return;
    }

    selectedPos = null;
    legalMoves = [];
    _renderBoardPieces();
    _renderActionPrompt();
  }

  function _makeMove(fromR, fromC, toR, toC, isLocal) {
    const piece = board[fromR][fromC];
    const targetPiece = board[toR][toC];
    if (!piece) return;

    const isCapturingKing = !!(targetPiece && targetPiece.type === 'king');
    board[toR][toC] = piece;
    board[fromR][fromC] = null;
    lastMove = { from: { r: fromR, c: fromC }, to: { r: toR, c: toC } };
    selectedPos = null;
    legalMoves = [];
    moveCount += 1;

    if (typeof Sound !== 'undefined') {
      if (typeof Sound.play === 'function') {
        if (isCapturingKing) Sound.play('janggi.finish');
        else if (targetPiece) Sound.play('janggi.capture');
        else Sound.play('janggi.move');
      } else if (targetPiece && Sound.playPop) {
        Sound.playPop();
      } else if (Sound.playStart) {
        Sound.playStart();
      }
    }

    currentTurn = currentTurn === 'cho' ? 'han' : 'cho';
    const oppSide = piece.side === 'cho' ? 'han' : 'cho';
    isCheck = !isCapturingKing && _isKingUnderAttack(oppSide);
    if (isCheck && typeof Sound !== 'undefined') {
      if (typeof Sound.play === 'function') Sound.play('janggi.check');
      else if (Sound.playDing) Sound.playDing();
    }

    if (isLocal && !(_context && _context.isDevMode) && typeof P2P !== 'undefined') {
      P2P.send({
        type: 'JANGGI_MOVE',
        from: { r: fromR, c: fromC },
        to: { r: toR, c: toC },
        nextTurn: currentTurn,
        clocks: { cho: clocks.cho, han: clocks.han },
        isKingCaptured: isCapturingKing,
        winnerSide: piece.side
      });
    }

    _renderAll();

    if (isCapturingKing) {
      const iWon = !amISpectator && (piece.side === mySide);
      _finishGame(iWon, iWon ? '상대 궁을 잡아 이겼어요!' : '궁이 잡혀 졌어요.');
    }
  }

  function _resign(isLocal) {
    if (!isLocal || isGameOver) return;
    const isDev = !!(_context && _context.isDevMode);
    const resignerSide = isDev ? currentTurn : mySide;
    if (!isDev && typeof P2P !== 'undefined') {
      P2P.send({ type: 'JANGGI_RESIGN', resignerSide });
    }
    const iWon = resignerSide !== mySide;
    _finishGame(iWon, iWon ? '상대방이 기권해서 이겼어요!' : '기권해서 졌어요.');
  }

  function _finishGame(iWon, reason) {
    if (isGameOver) return;
    isGameOver = true;
    _stopTimers();
    _renderAll();

    if (typeof Sound !== 'undefined') {
      if (iWon && Sound.playWin) Sound.playWin();
      else if (!iWon && Sound.playLose) Sound.playLose();
    }

    _finishTimer = setTimeout(() => {
      _finishTimer = null;
      if (_onResult) _onResult(iWon, reason);
    }, 600);
  }

  function removePlayer(playerId) {
    if (isGameOver) return;
    const pIdx = players.findIndex(p => String(p.id) === String(playerId));
    if (pIdx !== 0 && pIdx !== 1) return;
    const remainingSide = pIdx === 0 ? 'han' : 'cho';
    const remainingPlayer = players[pIdx === 0 ? 1 : 0];
    const iWon = !amISpectator && (mySide === remainingSide);
    const reason = iWon
      ? '상대방이 나가서 승리했어요!'
      : `${remainingPlayer ? remainingPlayer.name : '상대방'} 승리! (상대방 퇴장)`;
    _finishGame(iWon, reason);
  }

  /* ── 정통 한국 장기 이동 규칙 엔진 ── */
  function _isInsideBoard(r, c) { return r >= 0 && r < 10 && c >= 0 && c < 9; }
  function _isInsidePalace(r, c, side) {
    if (c < 3 || c > 5) return false;
    if (side === 'han') return r >= 0 && r <= 2;
    if (side === 'cho') return r >= 7 && r <= 9;
    return (r >= 0 && r <= 2) || (r >= 7 && r <= 9);
  }

  function _getLegalMoves(r, c) {
    const piece = board[r][c];
    if (!piece) return [];

    const side = piece.side;
    const oppSide = side === 'cho' ? 'han' : 'cho';
    const moves = [];

    const addMove = (tr, tc) => {
      if (!_isInsideBoard(tr, tc)) return;
      const target = board[tr][tc];
      if (!target) {
        moves.push({ r: tr, c: tc, isCapture: false });
      } else if (target.side === oppSide) {
        if (piece.type === 'po' && target.type === 'po') return;
        moves.push({ r: tr, c: tc, isCapture: true });
      }
    };

    switch (piece.type) {
      case 'cha': {
        [[-1, 0], [1, 0], [0, -1], [0, 1]].forEach(([dr, dc]) => {
          let step = 1;
          while (true) {
            const tr = r + dr * step;
            const tc = c + dc * step;
            if (!_isInsideBoard(tr, tc)) break;
            const target = board[tr][tc];
            if (!target) moves.push({ r: tr, c: tc, isCapture: false });
            else {
              if (target.side === oppSide) moves.push({ r: tr, c: tc, isCapture: true });
              break;
            }
            step++;
          }
        });
        _getPalaceDiagonalLines(r, c).forEach(line => {
          for (let i = 0; i < line.length; i++) {
            const pt = line[i];
            const target = board[pt.r][pt.c];
            if (!target) moves.push({ r: pt.r, c: pt.c, isCapture: false });
            else {
              if (target.side === oppSide) moves.push({ r: pt.r, c: pt.c, isCapture: true });
              break;
            }
          }
        });
        break;
      }

      case 'po': {
        [[-1, 0], [1, 0], [0, -1], [0, 1]].forEach(([dr, dc]) => {
          let jumped = false;
          let step = 1;
          while (true) {
            const tr = r + dr * step;
            const tc = c + dc * step;
            if (!_isInsideBoard(tr, tc)) break;
            const target = board[tr][tc];
            if (!jumped) {
              if (target) {
                if (target.type === 'po') break;
                jumped = true;
              }
            } else {
              if (!target) moves.push({ r: tr, c: tc, isCapture: false });
              else {
                if (target.side === oppSide && target.type !== 'po') moves.push({ r: tr, c: tc, isCapture: true });
                break;
              }
            }
            step++;
          }
        });
        _getPalaceDiagonalLines(r, c).forEach(line => {
          if (line.length >= 2) {
            const centerPiece = board[line[0].r][line[0].c];
            if (centerPiece && centerPiece.type !== 'po') {
              const target = board[line[1].r][line[1].c];
              if (!target) moves.push({ r: line[1].r, c: line[1].c, isCapture: false });
              else if (target.side === oppSide && target.type !== 'po') moves.push({ r: line[1].r, c: line[1].c, isCapture: true });
            }
          }
        });
        break;
      }

      case 'ma': {
        [
          { block: [-1, 0], dests: [[-2, -1], [-2, 1]] },
          { block: [1, 0],  dests: [[2, -1], [2, 1]] },
          { block: [0, -1], dests: [[-1, -2], [1, -2]] },
          { block: [0, 1],  dests: [[-1, 2], [1, 2]] }
        ].forEach(s => {
          const br = r + s.block[0], bc = c + s.block[1];
          if (_isInsideBoard(br, bc) && !board[br][bc]) {
            s.dests.forEach(([dr, dc]) => addMove(r + dr, c + dc));
          }
        });
        break;
      }

      case 'sang': {
        [
          { b1: [-1, 0], b2: [-2, -1], dest: [-3, -2] },
          { b1: [-1, 0], b2: [-2, 1],  dest: [-3, 2] },
          { b1: [1, 0],  b2: [2, -1],  dest: [3, -2] },
          { b1: [1, 0],  b2: [2, 1],   dest: [3, 2] },
          { b1: [0, -1], b2: [-1, -2], dest: [-2, -3] },
          { b1: [0, -1], b2: [1, -2],  dest: [2, -3] },
          { b1: [0, 1],  b2: [-1, 2],  dest: [-2, 3] },
          { b1: [0, 1],  b2: [1, 2],   dest: [2, 3] }
        ].forEach(s => {
          const b1r = r + s.b1[0], b1c = c + s.b1[1];
          const b2r = r + s.b2[0], b2c = c + s.b2[1];
          if (_isInsideBoard(b1r, b1c) && !board[b1r][b1c] && _isInsideBoard(b2r, b2c) && !board[b2r][b2c]) {
            addMove(r + s.dest[0], c + s.dest[1]);
          }
        });
        break;
      }

      case 'king':
      case 'sa': {
        const palaceSide = r <= 2 ? 'han' : 'cho';
        [[-1, 0], [1, 0], [0, -1], [0, 1]].forEach(([dr, dc]) => {
          if (_isInsidePalace(r + dr, c + dc, palaceSide)) addMove(r + dr, c + dc);
        });
        _getPalaceDirectDiagonalNeighbors(r, c).forEach(pt => addMove(pt.r, pt.c));
        break;
      }

      case 'zol': {
        const fwd = side === 'cho' ? -1 : 1;
        addMove(r + fwd, c);
        addMove(r, c - 1);
        addMove(r, c + 1);
        const enemyPalace = side === 'cho' ? 'han' : 'cho';
        if (_isInsidePalace(r, c, enemyPalace)) {
          _getPalaceDirectDiagonalNeighbors(r, c).forEach(pt => {
            if ((side === 'cho' && pt.r < r) || (side === 'han' && pt.r > r)) addMove(pt.r, pt.c);
          });
        }
        break;
      }
    }

    return moves;
  }

  function _getPalaceDiagonalLines(r, c) {
    const lines = [];
    if (r === 0 && c === 3) lines.push([{ r: 1, c: 4 }, { r: 2, c: 5 }]);
    if (r === 0 && c === 5) lines.push([{ r: 1, c: 4 }, { r: 2, c: 3 }]);
    if (r === 2 && c === 3) lines.push([{ r: 1, c: 4 }, { r: 0, c: 5 }]);
    if (r === 2 && c === 5) lines.push([{ r: 1, c: 4 }, { r: 0, c: 3 }]);
    if (r === 1 && c === 4) {
      lines.push([{ r: 0, c: 3 }], [{ r: 0, c: 5 }], [{ r: 2, c: 3 }], [{ r: 2, c: 5 }]);
    }
    if (r === 7 && c === 3) lines.push([{ r: 8, c: 4 }, { r: 9, c: 5 }]);
    if (r === 7 && c === 5) lines.push([{ r: 8, c: 4 }, { r: 9, c: 3 }]);
    if (r === 9 && c === 3) lines.push([{ r: 8, c: 4 }, { r: 7, c: 5 }]);
    if (r === 9 && c === 5) lines.push([{ r: 8, c: 4 }, { r: 7, c: 3 }]);
    if (r === 8 && c === 4) {
      lines.push([{ r: 7, c: 3 }], [{ r: 7, c: 5 }], [{ r: 9, c: 3 }], [{ r: 9, c: 5 }]);
    }
    return lines;
  }

  function _getPalaceDirectDiagonalNeighbors(r, c) {
    if (r === 1 && c === 4) return [{ r: 0, c: 3 }, { r: 0, c: 5 }, { r: 2, c: 3 }, { r: 2, c: 5 }];
    if ((r === 0 && c === 3) || (r === 0 && c === 5) || (r === 2 && c === 3) || (r === 2 && c === 5)) return [{ r: 1, c: 4 }];
    if (r === 8 && c === 4) return [{ r: 7, c: 3 }, { r: 7, c: 5 }, { r: 9, c: 3 }, { r: 9, c: 5 }];
    if ((r === 7 && c === 3) || (r === 7 && c === 5) || (r === 9 && c === 3) || (r === 9 && c === 5)) return [{ r: 8, c: 4 }];
    return [];
  }

  function _isKingUnderAttack(kingSide) {
    let kingPos = null;
    for (let r = 0; r < 10 && !kingPos; r++) {
      for (let c = 0; c < 9; c++) {
        const p = board[r][c];
        if (p && p.side === kingSide && p.type === 'king') { kingPos = { r, c }; break; }
      }
    }
    if (!kingPos) return false;
    const oppSide = kingSide === 'cho' ? 'han' : 'cho';
    for (let r = 0; r < 10; r++) {
      for (let c = 0; c < 9; c++) {
        const p = board[r][c];
        if (p && p.side === oppSide && _getLegalMoves(r, c).some(m => m.r === kingPos.r && m.c === kingPos.c)) {
          return true;
        }
      }
    }
    return false;
  }

  function _onMessage(data, senderId) {
    if (!data || typeof data !== 'object') return;

    if (isHost && senderId && senderId !== 'host') {
      const senderIdx = players.findIndex(p => String(p.id) === String(senderId));
      if (senderIdx !== 0 && senderIdx !== 1) return;
      const senderSide = senderIdx === 0 ? 'cho' : 'han';
      if (data.type === 'JANGGI_MOVE') {
        if (senderSide !== currentTurn) return;
        P2P.send(data, null, senderId);
      } else if (data.type === 'JANGGI_RESIGN') {
        data = { ...data, resignerSide: senderSide };
        P2P.send(data, null, senderId);
      }
    }

    switch (data.type) {
      case 'JANGGI_MOVE':
        if (isGameOver || !data.from || !data.to) break;
        if (!Number.isInteger(data.from.r) || !Number.isInteger(data.from.c) || !Number.isInteger(data.to.r) || !Number.isInteger(data.to.c)) break;
        if (data.clocks && typeof data.clocks === 'object') {
          if (typeof data.clocks.cho === 'number') clocks.cho = Math.max(0, Math.floor(data.clocks.cho));
          if (typeof data.clocks.han === 'number') clocks.han = Math.max(0, Math.floor(data.clocks.han));
        }
        _makeMove(data.from.r, data.from.c, data.to.r, data.to.c, false);
        break;

      case 'JANGGI_RESIGN':
        _finishGame(!amISpectator && data.resignerSide !== mySide, '상대방이 기권해서 이겼어요!');
        break;

      case 'JANGGI_SNAPSHOT':
        if (data.board) board = data.board;
        if (data.currentTurn) currentTurn = data.currentTurn;
        if (data.lastMove) lastMove = data.lastMove;
        if (typeof data.moveCount === 'number') moveCount = data.moveCount;
        if (data.clocks && typeof data.clocks === 'object') {
          if (typeof data.clocks.cho === 'number') clocks.cho = Math.max(0, Math.floor(data.clocks.cho));
          if (typeof data.clocks.han === 'number') clocks.han = Math.max(0, Math.floor(data.clocks.han));
        }
        isCheck = _isKingUnderAttack(currentTurn);
        _renderAll();
        break;
    }
  }

  function sendSnapshotTo(targetPeerId) {
    if (!isHost || typeof P2P === 'undefined') return;
    P2P.send({
      type: 'JANGGI_SNAPSHOT',
      board,
      currentTurn,
      lastMove,
      moveCount,
      clocks
    }, targetPeerId);
  }

  function _isMyTurn() {
    if (_context && _context.isDevMode) return true;
    if (amISpectator) return false;
    return currentTurn === mySide;
  }

  function destroy() {
    _stopTimers();
    if (typeof P2P !== 'undefined' && typeof P2P.offMessage === 'function') {
      P2P.offMessage(_onMessage);
    }
    isGameOver = true;
    _rootEl = null;
    _svgEl = null;
    _piecesLayer = null;
  }

  return { init, destroy, sendSnapshotTo, removePlayer };
})();
if (typeof window !== 'undefined') window.JanggiGame = JanggiGame;
