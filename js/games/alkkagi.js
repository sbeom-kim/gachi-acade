/**
 * alkkagi.js — 알까기 (배치 B: 좌측 참가자 + 정중앙 원목 9×10 알까기판 + 우측 무경계 채팅)
 * - 둥근 흰 알(한 #f3e7cf / #a8271d) · 남색 알(초 #16355a / #fff) + Noto Serif KR 900 한자
 * - 당김 방향 점선 궤적 + 당김 막대/손잡이 + 알 위로 되돌려 취소
 * - 고정 타임스텝(60Hz × 4 서브스텝) 결정론적 물리 엔진 · 경첩 충돌 · P2P 제로-스냅 동기화 유지
 */
const AlkkagiGame = (() => {
  'use strict';

  let _container = null;
  let _rootEl = null;
  let _onResult = null;
  let _context = null;

  // 캔버스 및 오프스크린 원목판 캐시
  let canvas = null;
  let ctx = null;
  let boardCacheCanvas = null;
  let boardCacheCtx = null;
  let boardCacheValid = false;
  let canvasPixelW = 0;
  let canvasPixelH = 0;
  let animId = null;
  let _resizeObs = null;
  let _hitTarget = null;

  // 논리 좌표계: 원목판(420 x 470) + 사방 50px 물리 외곽 여백 = 전체 520 x 570 (P2P 좌표 불변)
  const BOARD_MARGIN = 50;
  const BOARD_WIDTH = 420;
  const BOARD_HEIGHT = 470;
  const CANVAS_WIDTH = BOARD_WIDTH + BOARD_MARGIN * 2;   // 520
  const CANVAS_HEIGHT = BOARD_HEIGHT + BOARD_MARGIN * 2; // 570
  const VIEW_PAD = 8;
  const VIEW_X = BOARD_MARGIN - VIEW_PAD;                // 42
  const VIEW_Y = BOARD_MARGIN - VIEW_PAD;                // 42
  const VIEW_W = BOARD_WIDTH + VIEW_PAD * 2;             // 436
  const VIEW_H = BOARD_HEIGHT + VIEW_PAD * 2;            // 486
  const RENDER_BLEED = 48;
  const RENDER_X = VIEW_X - RENDER_BLEED;                // -6
  const RENDER_Y = VIEW_Y - RENDER_BLEED;                // -6
  const RENDER_W = VIEW_W + RENDER_BLEED * 2;            // 532
  const RENDER_H = VIEW_H + RENDER_BLEED * 2;            // 582

  const BOARD_RECT = {
    minX: BOARD_MARGIN,
    maxX: BOARD_MARGIN + BOARD_WIDTH,
    minY: BOARD_MARGIN,
    maxY: BOARD_MARGIN + BOARD_HEIGHT
  };

  // 접이식 장기판 쇠경첩 장애물 (물리 충돌체)
  const HINGES = [
    { cx: 144.375, cy: 285, hw: 21, hh: 4.5, r: 4.5 },
    { cx: 375.625, cy: 285, hw: 21, hh: 4.5, r: 4.5 }
  ];

  // 고정 타임스텝 결정론적 물리 상수 (60Hz × 4 서브스텝)
  const FIXED_DT = 1 / 60;
  const SUB_STEPS = 4;
  const STEP_MUL = 1 / SUB_STEPS;
  const STEP_DT = FIXED_DT * STEP_MUL;
  const STEP_FRICTION = Math.pow(0.88, STEP_MUL);
  const STEP_DRAG = 0.35 * STEP_MUL;
  const STOP_SPEED = 0.22;
  const FALL_PROGRESS_STEP = 3.5 * STEP_DT;
  const FALL_ROT_STEP = 9.0 * STEP_DT;
  const MAX_SIM_TICKS = 240;

  const HANJA = {
    han: { king: '漢', cha: '車', po: '包', ma: '馬', sang: '象', sa: '士', zol: '兵' },
    cho: { king: '楚', cha: '車', po: '包', ma: '馬', sang: '象', sa: '士', zol: '卒' }
  };

  const MAX_DRAG_DIST = 110;
  const CANCEL_DRAG_DIST = 8;

  // 진영: 'cho' (남색 알, 선공), 'han' (흰 알, 후공)
  let mySide = 'cho';
  let amISpectator = false;
  let currentTurn = 'cho';
  let turnCount = 1;
  let isHost = false;
  let myId = '';
  let players = [];
  let isGameOver = false;
  let isSimulating = false;
  let _isCurrentShotLocal = false;
  let simTicks = 0;
  let physicsAccum = 0;
  let lastLoopTime = 0;
  let shotSeq = 0;
  let activeShotId = 0;
  let pendingTurnEnd = null;
  let activeReconcile = null;
  let simSafetyTimer = null;
  let remoteTurnWaitTimer = null;
  let _finishTimer = null;
  let isDirty = true;

  // 기물 목록
  let pieces = [];

  // 드래그 조준 상태 (알 위로 되돌리면 취소)
  let lockedPiece = null;
  let isDragging = false;
  let currentDragPos = null;

  // 상대방 실시간 조준 동기화 상태
  let oppAimPieceId = null;
  let oppDragPos = null;
  let lastAimSendTime = 0;
  let lastAimSentX = NaN;
  let lastAimSentY = NaN;
  let lastPromptKey = '';

  // 사운드 쓰로틀링
  let lastHitSoundTime = 0;

  function _clearTimers() {
    if (simSafetyTimer) {
      clearTimeout(simSafetyTimer);
      simSafetyTimer = null;
    }
    if (remoteTurnWaitTimer) {
      clearTimeout(remoteTurnWaitTimer);
      remoteTurnWaitTimer = null;
    }
    if (_finishTimer) {
      clearTimeout(_finishTimer);
      _finishTimer = null;
    }
  }

  function _getSidePlayer(side) {
    if (side === 'cho') return players[0] || { id: 'p0', name: '남색 알' };
    return players[1] || { id: 'p1', name: '흰 알' };
  }

  function _getAliveCount(side) {
    let cnt = 0;
    for (let i = 0; i < pieces.length; i++) {
      if (pieces[i].side === side && !pieces[i].isDead) cnt++;
    }
    return cnt;
  }

  function _isMyTurn() {
    if (_context && _context.isDevMode) return true;
    if (amISpectator) return false;
    return currentTurn === mySide;
  }

  function _sideColorLabel(side) {
    return side === 'cho' ? '남색 알' : '흰 알';
  }

  /* ═══════════════════════════════════════════════════════════════
     초기화 및 기물 배치
     ═══════════════════════════════════════════════════════════════ */
  function init(container, onResult, context) {
    _container = container;
    _onResult = onResult;
    _context = context || {};

    isHost = !!((typeof P2P !== 'undefined' && P2P.isHost && P2P.isHost()) || _context.isHost || _context.isDevMode);
    myId = String(_context.myId || (typeof P2P !== 'undefined' && P2P.getMyId ? P2P.getMyId() : '') || '');
    players = (_context.players && _context.players.length > 0)
      ? _context.players
      : [{ id: myId || 'p0', name: _context.myNickname || '플레이어', isHost: true }];

    const isDev = !!_context.isDevMode;
    amISpectator = !isDev && !!_context.isSpectator;
    if (!amISpectator && players.length >= 2 && String(players[1].id) === String(myId)) {
      mySide = 'han';
    } else {
      mySide = 'cho';
    }

    isGameOver = false;
    currentTurn = 'cho';
    turnCount = 1;
    isSimulating = false;
    _isCurrentShotLocal = false;
    simTicks = 0;
    physicsAccum = 0;
    shotSeq = 0;
    activeShotId = 0;
    pendingTurnEnd = null;
    activeReconcile = null;
    _clearTimers();

    lockedPiece = null;
    isDragging = false;
    currentDragPos = null;
    oppAimPieceId = null;
    oppDragPos = null;
    lastAimSendTime = 0;
    lastAimSentX = NaN;
    lastAimSentY = NaN;
    lastPromptKey = '';
    boardCacheValid = false;
    canvasPixelW = 0;
    canvasPixelH = 0;
    canvas = null;
    ctx = null;
    isDirty = true;

    _initPieces();
    _renderLayout();
    _updateStageUI();
    _initCanvas();

    if (typeof document !== 'undefined' && document.fonts && document.fonts.ready) {
      document.fonts.ready.then(() => {
        if (!isGameOver && canvas) {
          boardCacheValid = false;
          _requestRender();
        }
      });
    }

    if (typeof P2P !== 'undefined') {
      P2P.offMessage(_onMessage);
      P2P.onMessage(_onMessage);
    }

    if (typeof Sound !== 'undefined' && Sound.playStart) Sound.playStart();
  }

  function _initPieces() {
    pieces = [];
    let idCounter = 1;

    const PIECE_CONFIGS = {
      king: { radius: 24, mass: 2.6 },
      cha:  { radius: 20, mass: 1.7 },
      po:   { radius: 20, mass: 1.7 },
      ma:   { radius: 20, mass: 1.6 },
      sang: { radius: 20, mass: 1.6 },
      sa:   { radius: 17, mass: 1.2 },
      zol:  { radius: 17, mass: 1.2 }
    };

    const getPos = (r, c) => ({
      x: BOARD_MARGIN + 25 + c * 46.25,
      y: BOARD_MARGIN + 25 + r * 46.67
    });

    const hanPlacements = [
      { r: 0, c: 0, type: 'cha' }, { r: 0, c: 1, type: 'ma' }, { r: 0, c: 2, type: 'sang' },
      { r: 0, c: 3, type: 'sa' }, { r: 0, c: 5, type: 'sa' }, { r: 0, c: 6, type: 'sang' },
      { r: 0, c: 7, type: 'ma' }, { r: 0, c: 8, type: 'cha' },
      { r: 1, c: 4, type: 'king' },
      { r: 2, c: 1, type: 'po' }, { r: 2, c: 7, type: 'po' },
      { r: 3, c: 0, type: 'zol' }, { r: 3, c: 2, type: 'zol' }, { r: 3, c: 4, type: 'zol' },
      { r: 3, c: 6, type: 'zol' }, { r: 3, c: 8, type: 'zol' }
    ];

    hanPlacements.forEach((p) => {
      const pos = getPos(p.r, p.c);
      const conf = PIECE_CONFIGS[p.type] || PIECE_CONFIGS.zol;
      pieces.push({
        id: idCounter++,
        side: 'han',
        type: p.type,
        x: pos.x,
        y: pos.y,
        vx: 0,
        vy: 0,
        radius: conf.radius,
        mass: conf.mass,
        isDead: false,
        isFalling: false,
        fallProgress: 0,
        rotation: 0
      });
    });

    const choPlacements = [
      { r: 9, c: 0, type: 'cha' }, { r: 9, c: 1, type: 'ma' }, { r: 9, c: 2, type: 'sang' },
      { r: 9, c: 3, type: 'sa' }, { r: 9, c: 5, type: 'sa' }, { r: 9, c: 6, type: 'sang' },
      { r: 9, c: 7, type: 'ma' }, { r: 9, c: 8, type: 'cha' },
      { r: 8, c: 4, type: 'king' },
      { r: 7, c: 1, type: 'po' }, { r: 7, c: 7, type: 'po' },
      { r: 6, c: 0, type: 'zol' }, { r: 6, c: 2, type: 'zol' }, { r: 6, c: 4, type: 'zol' },
      { r: 6, c: 6, type: 'zol' }, { r: 6, c: 8, type: 'zol' }
    ];

    choPlacements.forEach((p) => {
      const pos = getPos(p.r, p.c);
      const conf = PIECE_CONFIGS[p.type] || PIECE_CONFIGS.zol;
      pieces.push({
        id: idCounter++,
        side: 'cho',
        type: p.type,
        x: pos.x,
        y: pos.y,
        vx: 0,
        vy: 0,
        radius: conf.radius,
        mass: conf.mass,
        isDead: false,
        isFalling: false,
        fallProgress: 0,
        rotation: 0
      });
    });
  }

  /* ═══════════════════════════════════════════════════════════════
     GachiStage 배치 B 레이아웃 렌더링
     ═══════════════════════════════════════════════════════════════ */
  function _renderLayout() {
    _container.innerHTML = `
      <div class="g B alkkagi" id="alkkagi-stage">
        <div class="in">
          <header class="hd">
            <h1>알까기<span id="ak-turn-meta">1번째 차례</span></h1>
            <button type="button" data-gachi-act="rules">규칙</button>
            <button type="button" class="m" data-gachi-act="chat">채팅</button>
            <button type="button" data-gachi-act="exit">나가기</button>
          </header>
          <div class="op" id="ak-op-slot"></div>
          <main class="md">
            <div class="ob">
              <canvas id="ak-canvas" width="532" height="582" role="img" aria-label="알까기 판"></canvas>
            </div>
          </main>
          <div class="lg"></div>
          <div class="me" id="ak-me-slot"></div>
          <footer class="ac">
            <div class="tt">
              <h2 id="ak-prompt-title">내 알을 끌어 당기세요</h2>
              <p id="ak-prompt-sub">당긴 만큼 세게 나가요. 알 위로 되돌리면 취소돼요.</p>
            </div>
            <div class="bt" id="ak-action-btns">
              ${amISpectator ? '' : '<button type="button" class="tx" id="btn-ak-resign">기권</button>'}
            </div>
          </footer>
        </div>
      </div>
    `;

    _rootEl = document.getElementById('alkkagi-stage');
    if (window.GachiStage && _rootEl) {
      window.GachiStage.bindHeaderActions(_rootEl, {
        onRules: () => {
          window.GachiStage.openRulesModal(_rootEl, {
            id: 'alkkagi-rules-modal',
            title: '알까기 규칙',
            sections: [
              {
                heading: '목표',
                lines: ['상대의 둥근 알을 모두 판 밖으로 떨어뜨리면 승리합니다.']
              },
              {
                heading: '조준과 발사',
                lines: [
                  '내 차례에 내 알을 누른 채 뒤로 끌어 당기면 날아갈 방향과 세기가 보입니다.',
                  '손을 놓으면 알이 발사되며, 알 위로 되돌려 놓으면 취소됩니다.'
                ]
              },
              {
                heading: '크기와 경첩',
                lines: [
                  '왕(漢·楚) 알은 가장 크고 무거우며, 쫄(兵·卒) 알은 가볍습니다.',
                  '판 가운데 좌우 쇠경첩에 부딪히면 튕겨 나갑니다.'
                ]
              }
            ]
          });
        }
      });
    }

    const resignBtn = document.getElementById('btn-ak-resign');
    if (resignBtn) {
      resignBtn.addEventListener('click', async () => {
        if (isGameOver) return;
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
  }

  function _updateStageUI() {
    const metaEl = document.getElementById('ak-turn-meta');
    if (metaEl) {
      metaEl.textContent = `${turnCount}번째 차례`;
    }

    const opSlot = document.getElementById('ak-op-slot');
    const meSlot = document.getElementById('ak-me-slot');
    const bottomSide = mySide;
    const topSide = mySide === 'cho' ? 'han' : 'cho';
    const mePlayer = _getSidePlayer(bottomSide);
    const opPlayer = _getSidePlayer(topSide);
    const meAlive = _getAliveCount(bottomSide);
    const opAlive = _getAliveCount(topSide);

    if (window.GachiStage) {
      if (opSlot) {
        opSlot.innerHTML = window.GachiStage.renderPlayerStrip({
          player: opPlayer,
          subText: _sideColorLabel(topSide),
          bigHtml: `${opAlive}<small>개</small>`,
          isTurn: !isGameOver && currentTurn === topSide
        });
      }
      if (meSlot) {
        meSlot.innerHTML = window.GachiStage.renderPlayerStrip({
          player: mePlayer,
          nameOverride: amISpectator ? mePlayer.name : '나',
          subText: _sideColorLabel(bottomSide),
          bigHtml: `${meAlive}<small>개</small>`,
          isTurn: !isGameOver && currentTurn === bottomSide
        });
      }
    }

    if (window.App && typeof window.App.updateInGameTurn === 'function') {
      window.App.updateInGameTurn(currentTurn === 'cho' ? 0 : 1);
    }

    _updateActionPrompt();
  }

  function _updateActionPrompt() {
    const titleEl = document.getElementById('ak-prompt-title');
    const subEl = document.getElementById('ak-prompt-sub');
    if (!titleEl || !subEl) return;

    const isDev = !!(_context && _context.isDevMode);
    const turnPlayer = _getSidePlayer(currentTurn);
    const turnName = (turnPlayer && turnPlayer.name) || _sideColorLabel(currentTurn);

    let title = '';
    let sub = '';

    if (isGameOver) {
      title = '대국이 끝났어요';
      sub = '잠시 후 결과 화면으로 넘어갑니다.';
    } else if (isSimulating) {
      title = '알이 굴러가고 있어요';
      sub = '모든 알이 멈추면 차례가 넘어가요.';
    } else if (amISpectator) {
      title = `${turnName} 차례예요`;
      sub = `${_sideColorLabel(currentTurn)} 쪽이 알을 고르고 있어요.`;
    } else if (_isMyTurn()) {
      if (lockedPiece && isDragging && currentDragPos) {
        const dist = Math.hypot(lockedPiece.x - currentDragPos.x, lockedPiece.y - currentDragPos.y);
        if (dist >= CANCEL_DRAG_DIST) {
          const pct = Math.max(1, Math.min(100, Math.round((dist / MAX_DRAG_DIST) * 100)));
          title = '손을 놓으면 나갑니다';
          sub = `당긴 세기 ${pct}% · 알 위로 되돌리면 취소돼요.`;
        } else {
          title = '알 위로 되돌리면 취소돼요';
          sub = '뒤로 더 당겨 방향과 세기를 정하세요.';
        }
      } else {
        title = isDev
          ? `${_sideColorLabel(currentTurn)}을 끌어 당기세요`
          : '내 알을 끌어 당기세요';
        sub = '당긴 만큼 세게 나가요. 알 위로 되돌리면 취소돼요.';
      }
    } else {
      title = `${turnName} 차례예요`;
      sub = oppAimPieceId ? '상대가 알을 당겨 겨누고 있어요.' : '상대가 칠 알을 고르고 있어요.';
    }

    const key = `${title}|${sub}`;
    if (key === lastPromptKey) return;
    lastPromptKey = key;
    titleEl.textContent = title;
    subEl.textContent = sub;
  }

  /* ═══════════════════════════════════════════════════════════════
     캔버스 및 포인터 인터랙션
     ═══════════════════════════════════════════════════════════════ */
  function _initCanvas() {
    canvas = document.getElementById('ak-canvas');
    _hitTarget = canvas;
    if (!canvas) return;
    ctx = canvas.getContext('2d', { alpha: true });

    _adjustCanvasSize();
    requestAnimationFrame(() => _adjustCanvasSize());
    window.addEventListener('resize', _adjustCanvasSize);
    if (_resizeObs) {
      _resizeObs.disconnect();
      _resizeObs = null;
    }
    if (typeof ResizeObserver !== 'undefined') {
      _resizeObs = new ResizeObserver(_adjustCanvasSize);
      _resizeObs.observe(canvas);
      if (canvas.parentElement) _resizeObs.observe(canvas.parentElement);
    }

    _hitTarget.addEventListener('mousedown', _onPointerDown);
    window.addEventListener('mousemove', _onPointerMove, { passive: false });
    window.addEventListener('mouseup', _onPointerUp);

    _hitTarget.addEventListener('touchstart', _onTouchStart, { passive: false });
    window.addEventListener('touchmove', _onTouchMove, { passive: false });
    window.addEventListener('touchend', _onTouchEnd);
    window.addEventListener('touchcancel', _onTouchEnd);

    _requestRender();
  }

  function _adjustCanvasSize() {
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const nextW = Math.max(1, Math.round(rect.width * dpr));
    const nextH = Math.max(1, Math.round(rect.height * dpr));

    if (canvas.width !== nextW || canvas.height !== nextH || canvasPixelW !== nextW || canvasPixelH !== nextH) {
      canvasPixelW = nextW;
      canvasPixelH = nextH;
      canvas.width = nextW;
      canvas.height = nextH;
      boardCacheValid = false;
    }

    _requestRender();
  }

  function _rebuildBoardCache() {
    if (!canvas || !canvas.width || !canvas.height || typeof document === 'undefined') return;
    const cw = canvas.width;
    const ch = canvas.height;
    if (!boardCacheCanvas) {
      boardCacheCanvas = document.createElement('canvas');
      boardCacheCtx = boardCacheCanvas.getContext('2d', { alpha: true });
    }
    if (!boardCacheCtx) return;
    boardCacheCanvas.width = cw;
    boardCacheCanvas.height = ch;

    const scaleX = cw / RENDER_W;
    const scaleY = ch / RENDER_H;
    boardCacheCtx.setTransform(scaleX, 0, 0, scaleY, -RENDER_X * scaleX, -RENDER_Y * scaleY);
    boardCacheCtx.clearRect(RENDER_X, RENDER_Y, RENDER_W, RENDER_H);

    boardCacheCtx.save();
    if (mySide === 'han') {
      boardCacheCtx.translate(CANVAS_WIDTH, CANVAS_HEIGHT);
      boardCacheCtx.rotate(Math.PI);
    }
    _drawWoodenBoard(boardCacheCtx);
    boardCacheCtx.restore();
    boardCacheValid = true;
  }

  function _getLogicalCoords(e) {
    const rect = canvas.getBoundingClientRect();
    const touch = (e.touches && e.touches[0]) || (e.changedTouches && e.changedTouches[0]);
    const clientX = touch ? touch.clientX : e.clientX;
    const clientY = touch ? touch.clientY : e.clientY;

    const scaleX = RENDER_W / (rect.width || 1);
    const scaleY = RENDER_H / (rect.height || 1);

    let lx = RENDER_X + (clientX - rect.left) * scaleX;
    let ly = RENDER_Y + (clientY - rect.top) * scaleY;

    if (mySide === 'han') {
      lx = CANVAS_WIDTH - lx;
      ly = CANVAS_HEIGHT - ly;
    }

    return { x: lx, y: ly };
  }

  function _onPointerDown(e) {
    if (!_isMyTurn() || isGameOver || isSimulating) return;
    if (e.type === 'mousedown' && e.button !== undefined && e.button !== 0) return;

    const pos = _getLogicalCoords(e);
    const isDev = !!(_context && _context.isDevMode);
    const activeSide = isDev ? currentTurn : mySide;

    const clicked = pieces.find((p) => {
      if (p.side !== activeSide || p.isDead || p.isFalling) return false;
      const dx = p.x - pos.x;
      const dy = p.y - pos.y;
      const hitR = p.radius + 9;
      return (dx * dx + dy * dy) <= hitR * hitR;
    });

    if (clicked) {
      if (e.cancelable) e.preventDefault();
      e.stopPropagation();

      lockedPiece = clicked;
      isDragging = true;
      currentDragPos = { x: pos.x, y: pos.y };
      if (canvas) canvas.classList.add('is-dragging');
      _updateActionPrompt();
      _requestRender();

      if (typeof Sound !== 'undefined' && Sound.playAlkkagiSelect) {
        Sound.playAlkkagiSelect();
      }
    }
  }

  function _onPointerMove(e) {
    if (!lockedPiece || !isDragging || isSimulating || isGameOver) return;
    if (e.cancelable) e.preventDefault();
    e.stopPropagation();
    currentDragPos = _getLogicalCoords(e);
    _updateActionPrompt();
    _requestRender();

    if (_context && _context.isDevMode) return;
    const now = performance.now();
    if (now - lastAimSendTime > 75) {
      const moved = Number.isNaN(lastAimSentX) || Math.hypot(currentDragPos.x - lastAimSentX, currentDragPos.y - lastAimSentY) >= 1.5;
      if (moved && typeof P2P !== 'undefined') {
        lastAimSendTime = now;
        lastAimSentX = currentDragPos.x;
        lastAimSentY = currentDragPos.y;
        P2P.send({
          type: 'ALKKAGI_AIM_MOVE',
          pieceId: lockedPiece.id,
          dragX: currentDragPos.x,
          dragY: currentDragPos.y
        });
      }
    }
  }

  function _onPointerUp() {
    if (!lockedPiece || !isDragging || isSimulating) {
      isDragging = false;
      if (canvas) canvas.classList.remove('is-dragging');
      return;
    }

    isDragging = false;
    if (canvas) canvas.classList.remove('is-dragging');

    if (!currentDragPos) {
      lockedPiece = null;
      _updateActionPrompt();
      _requestRender();
      return;
    }

    const dx = lockedPiece.x - currentDragPos.x;
    const dy = lockedPiece.y - currentDragPos.y;
    const dist = Math.sqrt(dx * dx + dy * dy);

    if (dist >= CANCEL_DRAG_DIST) {
      const powerRatio = Math.min(1.0, dist / MAX_DRAG_DIST);
      const angle = Math.atan2(dy, dx);

      let maxLaunchSpeed = 38.5;
      if (lockedPiece.type === 'king') {
        maxLaunchSpeed = 44.0;
      } else if (['cha', 'po', 'ma', 'sang'].includes(lockedPiece.type)) {
        maxLaunchSpeed = 40.0;
      }

      const launchSpeed = maxLaunchSpeed * powerRatio;
      const vx = Math.cos(angle) * launchSpeed;
      const vy = Math.sin(angle) * launchSpeed;

      const shootPieceId = lockedPiece.id;
      lockedPiece = null;
      currentDragPos = null;

      _shoot(shootPieceId, vx, vy, powerRatio, true, null);
    } else {
      // 알 위로 되돌려 취소
      lockedPiece = null;
      currentDragPos = null;
      if (!(_context && _context.isDevMode) && typeof P2P !== 'undefined') {
        P2P.send({ type: 'ALKKAGI_AIM_CANCEL' });
      }
      _updateActionPrompt();
      _requestRender();
    }
  }

  function _onTouchStart(e) {
    _onPointerDown(e);
  }

  function _onTouchMove(e) {
    _onPointerMove(e);
  }

  function _onTouchEnd() {
    _onPointerUp();
  }

  /* ═══════════════════════════════════════════════════════════════
     발사 및 고정 타임스텝 결정론적 물리 시뮬레이션 엔진
     ═══════════════════════════════════════════════════════════════ */
  function _packPieceCoords() {
    return pieces.map((p) => [p.id, p.x, p.y, p.isDead ? 1 : 0]);
  }

  function _applyInitCoords(initPos) {
    if (!Array.isArray(initPos)) return;
    for (let i = 0; i < initPos.length; i++) {
      const row = initPos[i];
      if (!row || row.length < 4) continue;
      const lp = pieces.find((p) => p.id === row[0]);
      if (lp) {
        lp.x = row[1];
        lp.y = row[2];
        lp.vx = 0;
        lp.vy = 0;
        lp.isDead = !!row[3];
        lp.isFalling = false;
        lp.fallProgress = 0;
        lp.rotation = 0;
      }
    }
  }

  function _shoot(pieceId, vx, vy, powerRatio, isLocal, remoteMeta) {
    _clearTimers();
    pendingTurnEnd = null;
    activeReconcile = null;

    if (!isLocal && remoteMeta && Array.isArray(remoteMeta.initPos)) {
      _applyInitCoords(remoteMeta.initPos);
    }

    const piece = pieces.find((p) => p.id === pieceId);
    if (!piece || piece.isDead) return;

    oppAimPieceId = null;
    oppDragPos = null;

    const myShotId = isLocal
      ? (++shotSeq)
      : ((remoteMeta && typeof remoteMeta.shotId === 'number') ? remoteMeta.shotId : (++shotSeq));
    if (myShotId > shotSeq) shotSeq = myShotId;
    activeShotId = myShotId;

    const initPos = isLocal ? _packPieceCoords() : null;

    piece.vx = vx;
    piece.vy = vy;
    piece.isFalling = false;
    piece.fallProgress = 0;
    isSimulating = true;
    _isCurrentShotLocal = isLocal;
    simTicks = 0;
    physicsAccum = 0;

    if (isLocal) {
      simSafetyTimer = setTimeout(() => {
        if (isSimulating && activeShotId === myShotId) {
          _fastForwardToRestAndEndTurn();
        }
      }, 5200);
    } else {
      simSafetyTimer = setTimeout(() => {
        if ((isSimulating || currentTurn !== mySide) && activeShotId === myShotId) {
          _fastForwardRemainingTicks();
          isSimulating = false;
          _isCurrentShotLocal = false;
          if (pendingTurnEnd) {
            const pte = pendingTurnEnd;
            pendingTurnEnd = null;
            _applyTurnEndData(pte);
          } else {
            currentTurn = (currentTurn === 'cho') ? 'han' : 'cho';
            turnCount++;
            _updateStageUI();
            _requestRender();
          }
        }
      }, 5600);
    }

    if (typeof Sound !== 'undefined' && Sound.playAlkkagiFlick) {
      Sound.playAlkkagiFlick(powerRatio);
    }

    if (isLocal && !(_context && _context.isDevMode) && typeof P2P !== 'undefined') {
      P2P.send({
        type: 'ALKKAGI_SHOOT',
        shotId: myShotId,
        pieceId: pieceId,
        vx: vx,
        vy: vy,
        powerRatio: powerRatio,
        initPos: initPos
      });
    }

    _updateStageUI();
    _requestRender();
  }

  function _stepFixedTick(emitSound) {
    const n = pieces.length;
    let stillMoving = false;
    let hasFalling = false;

    for (let step = 0; step < SUB_STEPS; step++) {
      // 1. 위치 및 감속 갱신
      for (let i = 0; i < n; i++) {
        const p = pieces[i];
        if (p.isDead) continue;

        if (p.isFalling) {
          p.fallProgress += FALL_PROGRESS_STEP;
          p.rotation += FALL_ROT_STEP;
          if (p.fallProgress >= 1.0) {
            p.isDead = true;
            p.isFalling = false;
            p.fallProgress = 1.0;
          } else {
            hasFalling = true;
          }
          continue;
        }

        if (p.vx !== 0 || p.vy !== 0) {
          p.x += p.vx * STEP_MUL;
          p.y += p.vy * STEP_MUL;

          p.vx *= STEP_FRICTION;
          p.vy *= STEP_FRICTION;

          const curSpd = Math.sqrt(p.vx * p.vx + p.vy * p.vy);
          if (curSpd > 0) {
            const drop = curSpd < STEP_DRAG ? curSpd : STEP_DRAG;
            const scale = (curSpd - drop) / curSpd;
            p.vx *= scale;
            p.vy *= scale;
          }

          const postSpd = Math.sqrt(p.vx * p.vx + p.vy * p.vy);
          if (postSpd < STOP_SPEED) {
            p.vx = 0;
            p.vy = 0;
          } else {
            stillMoving = true;
          }
        }

        const isOffWoodBoard = (
          p.x + p.radius < BOARD_RECT.minX ||
          p.x - p.radius > BOARD_RECT.maxX ||
          p.y + p.radius < BOARD_RECT.minY ||
          p.y - p.radius > BOARD_RECT.maxY
        );

        if (isOffWoodBoard) {
          p.isFalling = true;
          p.fallProgress = 0;
          p.vx *= 0.25;
          p.vy *= 0.25;
          hasFalling = true;

          if (emitSound && typeof Sound !== 'undefined' && Sound.playAlkkagiFall) {
            Sound.playAlkkagiFall();
          }
        }
      }

      // 2. 2D 탄성 충돌
      for (let i = 0; i < n; i++) {
        const p1 = pieces[i];
        if (p1.isDead || p1.isFalling) continue;

        for (let j = i + 1; j < n; j++) {
          const p2 = pieces[j];
          if (p2.isDead || p2.isFalling) continue;

          const dx = p2.x - p1.x;
          const dy = p2.y - p1.y;
          const minDist = p1.radius + p2.radius;
          const distSq = dx * dx + dy * dy;

          if (distSq < minDist * minDist && distSq > 1e-8) {
            const dist = Math.sqrt(distSq);
            const nx = dx / dist;
            const ny = dy / dist;

            const kx = p1.vx - p2.vx;
            const ky = p1.vy - p2.vy;
            const relVelAlongNormal = kx * nx + ky * ny;

            if (relVelAlongNormal > 0) {
              const overlap = minDist - dist;
              p1.x -= nx * overlap * 0.5;
              p1.y -= ny * overlap * 0.5;
              p2.x += nx * overlap * 0.5;
              p2.y += ny * overlap * 0.5;

              const RESTITUTION = 0.96;
              const impulse = -(1 + RESTITUTION) * relVelAlongNormal / (1 / p1.mass + 1 / p2.mass);

              p1.vx += (impulse / p1.mass) * nx;
              p1.vy += (impulse / p1.mass) * ny;
              p2.vx -= (impulse / p2.mass) * nx;
              p2.vy -= (impulse / p2.mass) * ny;

              stillMoving = true;

              if (emitSound && relVelAlongNormal > 0.35) {
                const now = performance.now();
                if (now - lastHitSoundTime > 40) {
                  lastHitSoundTime = now;
                  if (typeof Sound !== 'undefined' && Sound.playAlkkagiHit) {
                    Sound.playAlkkagiHit(relVelAlongNormal * 0.1);
                  }
                }
              }
            }
          }
        }
      }

      // 3. 중앙 쇠경첩 탄성 충돌
      for (let i = 0; i < n; i++) {
        const p = pieces[i];
        if (p.isDead || p.isFalling) continue;

        for (let hi = 0; hi < HINGES.length; hi++) {
          const h = HINGES[hi];
          const segMinX = h.cx - (h.hw - h.r);
          const segMaxX = h.cx + (h.hw - h.r);
          const closestX = p.x < segMinX ? segMinX : (p.x > segMaxX ? segMaxX : p.x);
          const closestY = h.cy;

          const dx = p.x - closestX;
          const dy = p.y - closestY;
          const minDist = p.radius + h.r;
          const distSq = dx * dx + dy * dy;

          if (distSq < minDist * minDist) {
            const dist = Math.sqrt(distSq);
            let nx = 0;
            let ny = 0;
            if (dist > 0.0001) {
              nx = dx / dist;
              ny = dy / dist;
            } else {
              ny = (p.y < h.cy) ? -1 : 1;
            }

            const overlap = minDist - dist;
            p.x += nx * overlap;
            p.y += ny * overlap;

            const vn = p.vx * nx + p.vy * ny;
            if (vn < 0) {
              const HINGE_RESTITUTION = 0.88;
              p.vx -= (1 + HINGE_RESTITUTION) * vn * nx;
              p.vy -= (1 + HINGE_RESTITUTION) * vn * ny;
              stillMoving = true;

              if (emitSound && Math.abs(vn) > 0.3) {
                const now = performance.now();
                if (now - lastHitSoundTime > 40) {
                  lastHitSoundTime = now;
                  if (typeof Sound !== 'undefined' && Sound.playAlkkagiHit) {
                    Sound.playAlkkagiHit(Math.abs(vn) * 0.12);
                  }
                }
              }
            }
          }
        }
      }
    }

    simTicks++;
    if (simTicks >= MAX_SIM_TICKS) {
      for (let i = 0; i < n; i++) {
        const p = pieces[i];
        p.vx = 0;
        p.vy = 0;
        if (p.isFalling) {
          p.isDead = true;
          p.isFalling = false;
          p.fallProgress = 1.0;
        }
      }
      return { stillMoving: false, hasFalling: false };
    }

    return { stillMoving, hasFalling };
  }

  function _fastForwardRemainingTicks() {
    while (simTicks < MAX_SIM_TICKS) {
      const res = _stepFixedTick(false);
      if (!res.stillMoving && !res.hasFalling) break;
    }
  }

  function _fastForwardToRestAndEndTurn() {
    _fastForwardRemainingTicks();
    _finishSimulationAndSwitchTurn();
  }

  function _needsActiveLoop() {
    if (isSimulating || activeReconcile || isDragging || !!oppAimPieceId) return true;
    for (let i = 0; i < pieces.length; i++) {
      if (pieces[i].isFalling) return true;
    }
    return false;
  }

  function _requestRender() {
    isDirty = true;
    if (animId !== null || isGameOver) return;
    lastLoopTime = performance.now();
    animId = requestAnimationFrame(_frameLoop);
  }

  function _frameLoop(now) {
    animId = null;
    const rawDt = Math.max(0, (now - lastLoopTime) / 1000);
    lastLoopTime = now;

    const hasFallingBefore = pieces.some((p) => p.isFalling);
    if (isSimulating || hasFallingBefore) {
      const catchupScale = (!_isCurrentShotLocal && pendingTurnEnd) ? 1.25 : 1.0;
      physicsAccum += Math.min(rawDt * catchupScale, 0.08);
      let stepsThisFrame = 0;
      let lastRes = { stillMoving: true, hasFalling: hasFallingBefore };

      while (physicsAccum >= FIXED_DT && stepsThisFrame < 5) {
        physicsAccum -= FIXED_DT;
        lastRes = _stepFixedTick(true);
        stepsThisFrame++;
        isDirty = true;
        if (!lastRes.stillMoving && !lastRes.hasFalling) {
          physicsAccum = 0;
          break;
        }
      }

      if (stepsThisFrame > 0 && !lastRes.stillMoving && !lastRes.hasFalling && isSimulating) {
        _onLocalSimSettled();
      }
    }

    if (activeReconcile) {
      const elapsed = now - activeReconcile.startTime;
      const t = Math.min(1, elapsed / activeReconcile.duration);
      const ease = 1 - Math.pow(1 - t, 3);
      for (let i = 0; i < activeReconcile.items.length; i++) {
        const it = activeReconcile.items[i];
        it.piece.x = it.fromX + (it.toX - it.fromX) * ease;
        it.piece.y = it.fromY + (it.toY - it.fromY) * ease;
      }
      isDirty = true;
      if (t >= 1) {
        activeReconcile = null;
      }
    }

    if (isDirty) {
      _renderCanvas();
      isDirty = false;
    }

    if (!isGameOver && _needsActiveLoop()) {
      animId = requestAnimationFrame(_frameLoop);
    }
  }

  function _onLocalSimSettled() {
    if (_isCurrentShotLocal) {
      _finishSimulationAndSwitchTurn();
      return;
    }

    isSimulating = false;
    for (let i = 0; i < pieces.length; i++) {
      pieces[i].vx = 0;
      pieces[i].vy = 0;
    }

    if (pendingTurnEnd) {
      const pte = pendingTurnEnd;
      pendingTurnEnd = null;
      _applyTurnEndData(pte);
      return;
    }

    const waitedShotId = activeShotId;
    if (remoteTurnWaitTimer) clearTimeout(remoteTurnWaitTimer);
    remoteTurnWaitTimer = setTimeout(() => {
      remoteTurnWaitTimer = null;
      if (activeShotId === waitedShotId && currentTurn !== mySide && !isSimulating && !isGameOver) {
        currentTurn = (currentTurn === 'cho') ? 'han' : 'cho';
        turnCount++;
        _updateStageUI();
        _requestRender();
      }
    }, 1200);
  }

  function _finishSimulationAndSwitchTurn() {
    _clearTimers();

    isSimulating = false;
    _isCurrentShotLocal = false;
    lockedPiece = null;
    currentDragPos = null;
    oppAimPieceId = null;
    oppDragPos = null;

    for (let i = 0; i < pieces.length; i++) {
      pieces[i].vx = 0;
      pieces[i].vy = 0;
    }

    const choCount = _getAliveCount('cho');
    const hanCount = _getAliveCount('han');

    const packedPieces = pieces.map((p) => ({
      id: p.id, side: p.side, type: p.type,
      x: p.x, y: p.y, isDead: p.isDead
    }));

    const isDev = !!(_context && _context.isDevMode);
    if (hanCount === 0 && choCount > 0) {
      if (!isDev && typeof P2P !== 'undefined') P2P.send({ type: 'ALKKAGI_TURN_END', shotId: activeShotId, nextTurn: currentTurn, turnCount, pieces: packedPieces });
      _finishGame(mySide === 'cho', '흰 알을 모두 떨어뜨려 남색 알 승리!');
      return;
    } else if (choCount === 0 && hanCount > 0) {
      if (!isDev && typeof P2P !== 'undefined') P2P.send({ type: 'ALKKAGI_TURN_END', shotId: activeShotId, nextTurn: currentTurn, turnCount, pieces: packedPieces });
      _finishGame(mySide === 'han', '남색 알을 모두 떨어뜨려 흰 알 승리!');
      return;
    } else if (choCount === 0 && hanCount === 0) {
      if (!isDev && typeof P2P !== 'undefined') P2P.send({ type: 'ALKKAGI_TURN_END', shotId: activeShotId, nextTurn: currentTurn, turnCount, pieces: packedPieces });
      _finishGame(false, '모든 알이 떨어져 무승부입니다!');
      return;
    }

    const nextTurn = (currentTurn === 'cho') ? 'han' : 'cho';
    currentTurn = nextTurn;
    turnCount++;

    if (!isDev && typeof P2P !== 'undefined') {
      P2P.send({
        type: 'ALKKAGI_TURN_END',
        shotId: activeShotId,
        nextTurn: nextTurn,
        turnCount: turnCount,
        pieces: packedPieces
      });
    }

    _updateStageUI();
    _requestRender();
  }

  function _applyTurnEndData(data) {
    _clearTimers();
    isSimulating = false;
    _isCurrentShotLocal = false;
    lockedPiece = null;
    oppAimPieceId = null;
    oppDragPos = null;

    if (Array.isArray(data.pieces)) {
      const reconcileItems = [];
      for (let i = 0; i < data.pieces.length; i++) {
        const dp = data.pieces[i];
        const lp = pieces.find((p) => p.id === dp.id);
        if (!lp) continue;
        lp.vx = 0;
        lp.vy = 0;
        lp.isDead = !!dp.isDead;
        lp.isFalling = false;
        lp.fallProgress = lp.isDead ? 1 : 0;

        const diff = Math.hypot(dp.x - lp.x, dp.y - lp.y);
        if (diff > 0.08 && diff < 60 && !lp.isDead) {
          reconcileItems.push({ piece: lp, fromX: lp.x, fromY: lp.y, toX: dp.x, toY: dp.y });
        } else {
          lp.x = dp.x;
          lp.y = dp.y;
        }
      }
      if (reconcileItems.length > 0) {
        activeReconcile = {
          startTime: performance.now(),
          duration: 110,
          items: reconcileItems
        };
      }
    }

    const choRemains = _getAliveCount('cho');
    const hanRemains = _getAliveCount('han');

    if (hanRemains === 0 && choRemains > 0) {
      _finishGame(mySide === 'cho', '흰 알을 모두 떨어뜨려 남색 알 승리!');
      return;
    } else if (choRemains === 0 && hanRemains > 0) {
      _finishGame(mySide === 'han', '남색 알을 모두 떨어뜨려 흰 알 승리!');
      return;
    } else if (choRemains === 0 && hanRemains === 0) {
      _finishGame(false, '모든 알이 떨어져 무승부입니다!');
      return;
    }

    if (data.nextTurn) currentTurn = data.nextTurn;
    if (typeof data.turnCount === 'number' && data.turnCount >= 1) {
      turnCount = data.turnCount;
    } else {
      turnCount++;
    }
    _updateStageUI();
    _requestRender();
  }

  function _resign(isLocal) {
    if (isLocal) {
      const isDev = !!(_context && _context.isDevMode);
      const resignerSide = isDev ? currentTurn : mySide;
      if (!isDev && typeof P2P !== 'undefined') {
        P2P.send({
          type: 'ALKKAGI_RESIGN',
          resignerSide
        });
      }
      const iWon = !amISpectator && (resignerSide !== mySide);
      _finishGame(iWon, iWon ? '상대방이 기권하여 승리했습니다!' : '기권하여 패배했습니다.');
    }
  }

  function _finishGame(iWon, reason) {
    if (isGameOver) return;
    isGameOver = true;
    _clearTimers();
    _updateStageUI();
    _renderCanvas();

    if (typeof Sound !== 'undefined') {
      if (iWon && Sound.playWin) Sound.playWin();
      else if (Sound.playLose) Sound.playLose();
    }

    if (_finishTimer) clearTimeout(_finishTimer);
    _finishTimer = setTimeout(() => {
      _finishTimer = null;
      if (_onResult) _onResult(iWon, reason);
    }, 600);
  }

  function removePlayer(playerId) {
    if (isGameOver) return;
    const pIdx = players.findIndex((p) => String(p.id) === String(playerId));
    if (pIdx !== 0 && pIdx !== 1) return;
    if (animId !== null) {
      cancelAnimationFrame(animId);
      animId = null;
    }
    isSimulating = false;
    const remainingSide = pIdx === 0 ? 'han' : 'cho';
    const remainingPlayer = players[pIdx === 0 ? 1 : 0];
    const iWon = !amISpectator && (mySide === remainingSide);
    const reason = iWon
      ? '상대방이 나가서 승리했어요!'
      : `${remainingPlayer ? remainingPlayer.name : '상대방'} 승리! (상대방 퇴장)`;
    _finishGame(iWon, reason);
  }

  /* ═══════════════════════════════════════════════════════════════
     캔버스 렌더링 (원목판 + 둥근 흰/남색 알 + 당김 방향/세기)
     ═══════════════════════════════════════════════════════════════ */
  function _renderCanvas() {
    if (!ctx || !canvas) return;

    const rect = canvas.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const expectedW = Math.max(1, Math.round(rect.width * dpr));
      const expectedH = Math.max(1, Math.round(rect.height * dpr));
      if (canvas.width !== expectedW || canvas.height !== expectedH) {
        canvas.width = expectedW;
        canvas.height = expectedH;
        canvasPixelW = expectedW;
        canvasPixelH = expectedH;
        boardCacheValid = false;
      }
    }

    const cw = canvas.width;
    const ch = canvas.height;
    if (!cw || !ch) return;

    if (!boardCacheValid || !boardCacheCanvas || boardCacheCanvas.width !== cw || boardCacheCanvas.height !== ch) {
      _rebuildBoardCache();
    }

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, cw, ch);
    if (boardCacheCanvas && boardCacheValid) {
      ctx.drawImage(boardCacheCanvas, 0, 0, cw, ch);
    }

    const scaleX = cw / RENDER_W;
    const scaleY = ch / RENDER_H;
    ctx.setTransform(scaleX, 0, 0, scaleY, -RENDER_X * scaleX, -RENDER_Y * scaleY);

    ctx.save();
    if (mySide === 'han') {
      ctx.translate(CANVAS_WIDTH, CANVAS_HEIGHT);
      ctx.rotate(Math.PI);
    }

    if (!boardCacheValid) {
      _drawWoodenBoard(ctx);
    }

    // 조준 궤적·막대는 알 아래에 그려 알 중심에서 자연스럽게 뻗어 나오게 처리
    let activeAim = null;
    if (lockedPiece && isDragging && currentDragPos) {
      activeAim = { piece: lockedPiece, dragPos: currentDragPos };
    } else if (oppAimPieceId && oppDragPos && currentTurn !== mySide) {
      const oppPiece = pieces.find((p) => p.id === oppAimPieceId);
      if (oppPiece && !oppPiece.isDead) {
        activeAim = { piece: oppPiece, dragPos: oppDragPos };
      }
    }

    if (activeAim) {
      _drawAimUnderlay(activeAim.piece, activeAim.dragPos);
    }

    _drawPieces();

    if (activeAim) {
      _drawAimHandle(activeAim.piece, activeAim.dragPos);
    }

    ctx.restore();
  }

  function _drawWoodenBoard(targetCtx) {
    const bx = BOARD_RECT.minX;
    const by = BOARD_RECT.minY;
    const bw = BOARD_WIDTH;
    const bh = BOARD_HEIGHT;

    targetCtx.save();

    // 부드러운 바닥 그림자 + 둥근 원목판 (#d9ad62)
    targetCtx.fillStyle = 'rgba(47, 30, 0, 0.14)';
    _fillRoundedRect(targetCtx, bx - 2, by + 3, bw + 4, bh + 4, 14);

    targetCtx.fillStyle = '#d9ad62';
    _fillRoundedRect(targetCtx, bx, by, bw, bh, 12);

    targetCtx.strokeStyle = 'rgba(47, 33, 8, 0.28)';
    targetCtx.lineWidth = 2;
    _strokeRoundedRect(targetCtx, bx + 1, by + 1, bw - 2, bh - 2, 12);

    // 9×10 격자 + 궁성 대각선 (#2f2108)
    targetCtx.strokeStyle = '#2f2108';
    targetCtx.lineWidth = 1.25;
    targetCtx.beginPath();

    for (let r = 0; r < 10; r++) {
      const y = by + 25 + r * 46.67;
      targetCtx.moveTo(bx + 25, y);
      targetCtx.lineTo(bx + 395, y);
    }
    for (let c = 0; c < 9; c++) {
      const x = bx + 25 + c * 46.25;
      targetCtx.moveTo(x, by + 25);
      targetCtx.lineTo(x, by + 445);
    }

    // 한 궁성 X선
    targetCtx.moveTo(bx + 25 + 3 * 46.25, by + 25);
    targetCtx.lineTo(bx + 25 + 5 * 46.25, by + 25 + 2 * 46.67);
    targetCtx.moveTo(bx + 25 + 5 * 46.25, by + 25);
    targetCtx.lineTo(bx + 25 + 3 * 46.25, by + 25 + 2 * 46.67);

    // 초 궁성 X선
    targetCtx.moveTo(bx + 25 + 3 * 46.25, by + 25 + 7 * 46.67);
    targetCtx.lineTo(bx + 25 + 5 * 46.25, by + 445);
    targetCtx.moveTo(bx + 25 + 5 * 46.25, by + 25 + 7 * 46.67);
    targetCtx.lineTo(bx + 25 + 3 * 46.25, by + 445);
    targetCtx.stroke();

    // 중앙 접힘선 + 쇠경첩 (물리 충돌체 가시화)
    const cy = by + 235;
    targetCtx.strokeStyle = 'rgba(47, 33, 8, 0.35)';
    targetCtx.lineWidth = 1.2;
    targetCtx.beginPath();
    targetCtx.moveTo(bx + 4, cy);
    targetCtx.lineTo(bx + bw - 4, cy);
    targetCtx.stroke();

    HINGES.forEach((h) => {
      _drawMetalHinge(targetCtx, h.cx, h.cy, h.hw, h.hh, h.r);
    });

    targetCtx.restore();
  }

  function _drawMetalHinge(context, cx, cy, hw, hh, r) {
    context.save();
    context.fillStyle = 'rgba(47, 30, 0, 0.28)';
    _fillRoundedRect(context, cx - hw + 1, cy - hh + 1.5, hw * 2, hh * 2, r);
    context.fillStyle = '#5a5f66';
    _fillRoundedRect(context, cx - hw, cy - hh, hw * 2, hh * 2, r);
    context.strokeStyle = '#2f2108';
    context.lineWidth = 1.2;
    _strokeRoundedRect(context, cx - hw, cy - hh, hw * 2, hh * 2, r);
    [-7, 7].forEach((offset) => {
      const sx = cx + offset;
      context.beginPath();
      context.moveTo(sx, cy - hh + 1);
      context.lineTo(sx, cy + hh - 1);
      context.stroke();
    });
    context.restore();
  }

  function _strokeRoundedRect(context, x, y, width, height, radius) {
    context.beginPath();
    context.moveTo(x + radius, y);
    context.lineTo(x + width - radius, y);
    context.quadraticCurveTo(x + width, y, x + width, y + radius);
    context.lineTo(x + width, y + height - radius);
    context.quadraticCurveTo(x + width, y + height, x + width - radius, y + height);
    context.lineTo(x + radius, y + height);
    context.quadraticCurveTo(x, y + height, x, y + height - radius);
    context.lineTo(x, y + radius);
    context.quadraticCurveTo(x, y, x + radius, y);
    context.closePath();
    context.stroke();
  }

  function _fillRoundedRect(context, x, y, width, height, radius) {
    context.beginPath();
    context.moveTo(x + radius, y);
    context.lineTo(x + width - radius, y);
    context.quadraticCurveTo(x + width, y, x + width, y + radius);
    context.lineTo(x + width, y + height - radius);
    context.quadraticCurveTo(x + width, y + height, x + width - radius, y + height);
    context.lineTo(x + radius, y + height);
    context.quadraticCurveTo(x, y + height, x, y + height - radius);
    context.lineTo(x, y + radius);
    context.quadraticCurveTo(x, y, x + radius, y);
    context.closePath();
    context.fill();
  }

  // 장기와 구별되는 둥근 알: 한(밝은 흰 알 #f3e7cf / #a8271d), 초(어두운 남색 알 #16355a / #ffffff)
  function _drawPieces() {
    const isHan = (mySide === 'han');

    for (let i = 0; i < pieces.length; i++) {
      const p = pieces[i];
      if (p.isDead) continue;

      const isWhiteStone = p.side === 'han';
      const fillCol = isWhiteStone ? '#f3e7cf' : '#16355a';
      const ringCol = isWhiteStone ? 'rgba(168, 39, 29, 0.50)' : 'rgba(255, 255, 255, 0.48)';
      const textCol = isWhiteStone ? '#a8271d' : '#ffffff';
      const glyph = (HANJA[p.side] && HANJA[p.side][p.type]) || '卒';
      const fontSize = Math.round(p.radius * 1.14);

      ctx.save();
      ctx.translate(p.x, p.y);

      if (p.isFalling) {
        const scale = Math.max(0.01, 1.0 - p.fallProgress);
        ctx.scale(scale, scale);
        ctx.rotate(p.rotation);
        ctx.globalAlpha = Math.max(0, 1.0 - p.fallProgress);
      }

      if (isHan) {
        ctx.rotate(Math.PI);
      }

      // 둥근 알 그림자
      ctx.beginPath();
      ctx.arc(1.2, 3.0, p.radius, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(47, 30, 0, 0.30)';
      ctx.fill();

      // 둥근 알 본체
      ctx.beginPath();
      ctx.arc(0, 0, p.radius, 0, Math.PI * 2);
      ctx.fillStyle = fillCol;
      ctx.fill();

      // 안쪽 얇은 테두리 링
      ctx.beginPath();
      ctx.arc(0, 0, Math.max(4, p.radius - 2.8), 0, Math.PI * 2);
      ctx.strokeStyle = ringCol;
      ctx.lineWidth = 1.25;
      ctx.stroke();

      // Noto Serif KR 900 한자
      ctx.fillStyle = textCol;
      ctx.font = `900 ${fontSize}px "Noto Serif KR", Batang, serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(glyph, 0, 1.2);

      ctx.restore();
    }
  }

  function _getAimGeometry(p, dragPos) {
    const dx = p.x - dragPos.x;
    const dy = p.y - dragPos.y;
    const dist = Math.sqrt(dx * dx + dy * dy);
    const powerRatio = Math.min(1.0, dist / MAX_DRAG_DIST);
    const angle = Math.atan2(dy, dx);
    const pullDist = Math.min(dist, MAX_DRAG_DIST);
    const rawHx = p.x - Math.cos(angle) * pullDist;
    const rawHy = p.y - Math.sin(angle) * pullDist;
    const hx = Math.max(RENDER_X + 14, Math.min(RENDER_X + RENDER_W - 14, rawHx));
    const hy = Math.max(RENDER_Y + 14, Math.min(RENDER_Y + RENDER_H - 14, rawHy));
    const aimLen = 64 + powerRatio * 150;
    const ax = p.x + Math.cos(angle) * aimLen;
    const ay = p.y + Math.sin(angle) * aimLen;
    return { dist, powerRatio, angle, hx, hy, ax, ay };
  }

  function _drawAimUnderlay(p, dragPos) {
    const g = _getAimGeometry(p, dragPos);
    if (g.dist < CANCEL_DRAG_DIST) return;

    ctx.save();
    // 앞쪽 점선 조준 궤적
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    ctx.lineTo(g.ax, g.ay);
    ctx.strokeStyle = 'rgba(22, 24, 27, 0.62)';
    ctx.lineWidth = 3.2;
    ctx.lineCap = 'round';
    ctx.setLineDash([2, 11]);
    ctx.stroke();
    ctx.setLineDash([]);

    // 뒤쪽 당김 막대 (당긴 만큼 길어짐)
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    ctx.lineTo(g.hx, g.hy);
    ctx.strokeStyle = 'rgba(22, 24, 27, 0.78)';
    ctx.lineWidth = 6.5;
    ctx.lineCap = 'round';
    ctx.stroke();
    ctx.restore();
  }

  function _drawAimHandle(p, dragPos) {
    const g = _getAimGeometry(p, dragPos);
    ctx.save();

    if (g.dist < CANCEL_DRAG_DIST) {
      // 취소 구간 안내 링
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.radius + 4, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(22, 24, 27, 0.65)';
      ctx.lineWidth = 2.2;
      ctx.setLineDash([4, 4]);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
      return;
    }

    // 흰색 원형 당김 손잡이
    ctx.beginPath();
    ctx.arc(g.hx, g.hy, 10.5, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.strokeStyle = '#16181b';
    ctx.lineWidth = 3.5;
    ctx.stroke();
    ctx.restore();
  }

  /* ═══════════════════════════════════════════════════════════════
     P2P 메시지 핸들러 & 스냅샷
     ═══════════════════════════════════════════════════════════════ */
  function _onMessage(data, senderId) {
    if (!data || typeof data !== 'object') return;

    if (isHost && senderId && senderId !== 'host' && typeof P2P !== 'undefined') {
      const senderIdx = players.findIndex((p) => String(p.id) === String(senderId));
      if (senderIdx !== 0 && senderIdx !== 1) return;
      const senderSide = senderIdx === 0 ? 'cho' : 'han';
      if (['ALKKAGI_SHOOT', 'ALKKAGI_AIM_MOVE', 'ALKKAGI_AIM_CANCEL', 'ALKKAGI_TURN_END', 'ALKKAGI_SYNC'].includes(data.type)) {
        if (senderSide !== currentTurn && data.type !== 'ALKKAGI_TURN_END' && data.type !== 'ALKKAGI_SYNC') {
          return;
        }
        P2P.send(data, null, senderId);
      } else if (data.type === 'ALKKAGI_RESIGN') {
        data = { ...data, resignerSide: senderSide };
        P2P.send(data, null, senderId);
      }
    }

    switch (data.type) {
      case 'ALKKAGI_AIM_MOVE': {
        const dx = Number(data.dragX);
        const dy = Number(data.dragY);
        if (!Number.isFinite(dx) || !Number.isFinite(dy)) break;
        oppAimPieceId = data.pieceId;
        oppDragPos = { x: dx, y: dy };
        _updateActionPrompt();
        _requestRender();
        break;
      }

      case 'ALKKAGI_AIM_CANCEL': {
        oppAimPieceId = null;
        oppDragPos = null;
        _updateActionPrompt();
        _requestRender();
        break;
      }

      case 'ALKKAGI_SHOOT': {
        const vx = Number(data.vx);
        const vy = Number(data.vy);
        const pr = Number(data.powerRatio);
        if (!Number.isFinite(vx) || !Number.isFinite(vy) || !Number.isFinite(pr)) break;
        oppAimPieceId = null;
        oppDragPos = null;
        _shoot(data.pieceId, vx, vy, Math.max(0, Math.min(2, pr)), false, {
          shotId: data.shotId,
          initPos: data.initPos
        });
        break;
      }

      case 'ALKKAGI_TURN_END':
        if (typeof data.shotId === 'number' && activeShotId > 0 && data.shotId < activeShotId) {
          break;
        }
        if (isSimulating && !_isCurrentShotLocal) {
          pendingTurnEnd = data;
          _requestRender();
          break;
        }
        _applyTurnEndData(data);
        break;

      case 'ALKKAGI_SYNC':
        if (data.pieces) {
          data.pieces.forEach((dp) => {
            const lp = pieces.find((p) => p.id === dp.id);
            if (lp) {
              lp.x = dp.x;
              lp.y = dp.y;
              lp.vx = 0;
              lp.vy = 0;
              lp.isDead = dp.isDead;
              lp.isFalling = false;
            }
          });
        }
        if (data.currentTurn) currentTurn = data.currentTurn;
        if (typeof data.turnCount === 'number' && data.turnCount >= 1) turnCount = data.turnCount;
        _updateStageUI();
        _requestRender();
        break;

      case 'ALKKAGI_RESIGN':
        _finishGame(!amISpectator && data.resignerSide !== mySide, '상대방이 기권하여 승리했습니다!');
        break;

      case 'ALKKAGI_SNAPSHOT':
        if (Array.isArray(data.pieces)) pieces = data.pieces;
        if (data.currentTurn) currentTurn = data.currentTurn;
        if (typeof data.turnCount === 'number' && data.turnCount >= 1) turnCount = data.turnCount;
        _updateStageUI();
        _requestRender();
        break;
    }
  }

  function sendSnapshotTo(targetPeerId) {
    if (!isHost || typeof P2P === 'undefined') return;
    P2P.send({
      type: 'ALKKAGI_SNAPSHOT',
      pieces: pieces,
      currentTurn: currentTurn,
      turnCount: turnCount
    }, targetPeerId);
  }

  function destroy() {
    if (animId !== null) {
      cancelAnimationFrame(animId);
      animId = null;
    }
    _clearTimers();
    if (_resizeObs) {
      _resizeObs.disconnect();
      _resizeObs = null;
    }
    if (_hitTarget) {
      _hitTarget.removeEventListener('mousedown', _onPointerDown);
      _hitTarget.removeEventListener('touchstart', _onTouchStart);
      _hitTarget = null;
    }
    window.removeEventListener('resize', _adjustCanvasSize);
    window.removeEventListener('mousemove', _onPointerMove);
    window.removeEventListener('mouseup', _onPointerUp);
    window.removeEventListener('touchmove', _onTouchMove);
    window.removeEventListener('touchend', _onTouchEnd);
    window.removeEventListener('touchcancel', _onTouchEnd);

    boardCacheCanvas = null;
    boardCacheCtx = null;
    boardCacheValid = false;
    canvasPixelW = 0;
    canvasPixelH = 0;
    canvas = null;
    ctx = null;
    _rootEl = null;

    if (typeof P2P !== 'undefined') {
      P2P.offMessage(_onMessage);
    }
    isGameOver = true;
  }

  return {
    init,
    destroy,
    sendSnapshotTo,
    removePlayer,
    _debug: {
      CONSTANTS: {
        BOARD_MARGIN, BOARD_WIDTH, BOARD_HEIGHT,
        CANVAS_WIDTH, CANVAS_HEIGHT,
        VIEW_X, VIEW_Y, VIEW_W, VIEW_H,
        RENDER_BLEED, RENDER_X, RENDER_Y, RENDER_W, RENDER_H,
        BOARD_RECT, FIXED_DT, SUB_STEPS, MAX_SIM_TICKS
      },
      getPieces: () => pieces,
      getState: () => ({ currentTurn, mySide, turnCount, isSimulating, simTicks, activeShotId, hasPendingTurnEnd: !!pendingTurnEnd, hasActiveReconcile: !!activeReconcile }),
      setDragPreview: (pieceId, dragX, dragY) => {
        const p = pieces.find((x) => x.id === pieceId && !x.isDead);
        if (!p) return false;
        lockedPiece = p;
        isDragging = true;
        currentDragPos = { x: dragX, y: dragY };
        _updateActionPrompt();
        _renderCanvas();
        return true;
      },
      clearDragPreview: () => {
        lockedPiece = null;
        isDragging = false;
        currentDragPos = null;
        _updateActionPrompt();
        _renderCanvas();
      },
      stepFixedTick: (emitSound) => _stepFixedTick(emitSound),
      shoot: (id, vx, vy, pr, isLocal, meta) => _shoot(id, vx, vy, pr, isLocal, meta),
      forceLocalSettle: () => { _fastForwardRemainingTicks(); _onLocalSimSettled(); },
      renderNow: () => { _adjustCanvasSize(); _renderCanvas(); }
    }
  };
})();
