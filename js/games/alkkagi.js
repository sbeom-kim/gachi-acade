/**
 * alkkagi.js - 2인 실시간 WebRTC P2P 정통 알까기 (Alkkagi / Korean Stone Flicking)
 * 1. 고정 타임스텝(60Hz x 4 서브스텝) 결정론적 물리 엔진 + 핑/지터 무관 제로-스냅 P2P 동기화
 * 2. 오프스크린 원목판 캐시 · DPR 2x 상한 · 플랫 그림자 · 온디맨드 rAF로 모바일 렉 최소화
 * 3. 원목판 폭 = 정보바 폭 100% 일치 + 사방 48px 투명 오버행 캔버스로 판 가장자리에 걸린 알 잘림 원천 차단
 * 4. 상단 정보바 '내 턴' / '플레이어 턴' 통일 표기
 * 5. 낙장불입(선택 고정) · 상대방 실시간 조준 가시화(ALKKAGI_AIM_MOVE)
 */
const AlkkagiGame = (() => {
  'use strict';

  let _container = null;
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
  let _wrapEl = null;

  // 논리 좌표계: 원목판(420 x 470) + 사방 50px 물리 외곽 여백 = 전체 520 x 570 (P2P 좌표 불변)
  // 표시 기준 박스(정보바와 폭 일치): VIEW(436 x 486, 원목 프레임 포함)
  // 실제 캔버스 렌더 범위: VIEW 사방으로 RENDER_BLEED(48) 확장 -> 판 끝에 0.1px만 걸친 왕 기물도 절대 잘리지 않음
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

  // 원목 대국판 실제 영역
  const BOARD_RECT = {
    minX: BOARD_MARGIN,
    maxX: BOARD_MARGIN + BOARD_WIDTH,
    minY: BOARD_MARGIN,
    maxY: BOARD_MARGIN + BOARD_HEIGHT
  };

  // 🌟 접이식 장기판 쇠경첩 장애물 (알까기 충돌체)
  const HINGES = [
    { cx: 144.375, cy: 285, hw: 21, hh: 4.5, r: 4.5 },
    { cx: 375.625, cy: 285, hw: 21, hh: 4.5, r: 4.5 }
  ];

  // 🌟 고정 타임스텝 결정론적 물리 상수 (PC 144Hz · 모바일 30~60Hz 비트 단위 완전 일치)
  const FIXED_DT = 1 / 60;
  const SUB_STEPS = 4;
  const STEP_MUL = 1 / SUB_STEPS;                  // 0.25 (정확한 이진 부동소수점)
  const STEP_DT = FIXED_DT * STEP_MUL;             // 1 / 240
  const STEP_FRICTION = Math.pow(0.88, STEP_MUL);  // 사전 계산 (프레임당 Math.pow 제거)
  const STEP_DRAG = 0.35 * STEP_MUL;               // 0.0875
  const STOP_SPEED = 0.22;
  const FALL_PROGRESS_STEP = 3.5 * STEP_DT;
  const FALL_ROT_STEP = 9.0 * STEP_DT;
  const MAX_SIM_TICKS = 240;                       // 4초 결정론적 상한 (기기별 타이머 오차 제거)

  // 진영: 'cho' (초, 선공), 'han' (한, 후공)
  let mySide = 'cho';
  let currentTurn = 'cho';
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

  // 기물 목록: [{ id, side, type, x, y, vx, vy, radius, mass, isDead, isFalling, fallProgress, rotation }]
  let pieces = [];

  // 이미지 프리로드 캐시
  const pieceImages = {};
  const IMAGE_NAMES = [
    'cho_king', 'cho_cha', 'cho_po', 'cho_ma', 'cho_sang', 'cho_sa', 'cho_zol',
    'han_king', 'han_cha', 'han_po', 'han_ma', 'han_sang', 'han_sa', 'han_zol'
  ];

  // 🌟 드래그 조준 및 낙장불입(선택 고정) 상태
  let lockedPiece = null;
  let isDragging = false;
  let currentDragPos = null;
  const MAX_DRAG_DIST = 110;
  const GAUGE_MAX_RADIUS = 54;

  // 🌟 상대방 실시간 조준 동기화 상태
  let oppAimPieceId = null;
  let oppDragPos = null;
  let lastAimSendTime = 0;
  let lastAimSentX = NaN;
  let lastAimSentY = NaN;

  // 사운드 쓰로틀링
  let lastHitSoundTime = 0;

  /* ═══════════════════════════════════════════════════════════════
     초기화 및 에셋 로드
     ═══════════════════════════════════════════════════════════════ */
  function init(container, onResult, context) {
    _container = container;
    _onResult = onResult;
    _context = context || {};

    isHost = !!(P2P.isHost() || _context.isHost || _context.isDevMode);
    myId = String(_context.myId || P2P.getMyId() || '');
    players = (_context.players && _context.players.length > 0)
      ? _context.players
      : [{ id: myId, name: _context.myNickname || '플레이어', isHost: true }];

    if (players.length >= 2 && String(players[1].id) === String(myId)) {
      mySide = 'han';
    } else {
      mySide = 'cho';
    }

    isGameOver = false;
    currentTurn = 'cho';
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
    boardCacheValid = false;
    canvasPixelW = 0;
    canvasPixelH = 0;
    canvas = null;
    ctx = null;
    isDirty = true;

    _preloadImages();
    _initPieces();
    _renderLayout();
    _updateTurnUI();
    _initCanvas();

    P2P.offMessage(_onMessage);
    P2P.onMessage(_onMessage);

    if (typeof Sound !== 'undefined' && Sound.playStart) Sound.playStart();
  }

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

  function _preloadImages() {
    IMAGE_NAMES.forEach(name => {
      if (!pieceImages[name]) {
        const img = new Image();
        img.onload = () => _requestRender();
        img.src = `assets/janggi/${name}.png`;
        pieceImages[name] = img;
      }
    });
  }

  // 🌟 16개 초(楚) + 16개 한(漢) 장기알 초기 배치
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

    hanPlacements.forEach(p => {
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

    choPlacements.forEach(p => {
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
     DOM 레이아웃 렌더링
     ═══════════════════════════════════════════════════════════════ */
  function _getTurnDisplayInfo() {
    const isDev = !!(_context && _context.isDevMode);
    const turnIdx = (currentTurn === 'cho') ? 0 : 1;
    const turnPlayer = players[turnIdx] || null;
    const oppPlayer = players.find(p => String(p.id) !== String(myId)) || null;
    const isSpectator = !isDev && !!(_context && _context.isSpectator);
    const isMySideTurn = !isSpectator && (currentTurn === mySide);
    const sideLabel = (currentTurn === 'cho') ? '초' : '한';
    const turnName = (turnPlayer && turnPlayer.name) || (oppPlayer && oppPlayer.name) || '상대방';
    const _esc = (window.ArcadeSanitize && window.ArcadeSanitize.escapeHtml)
      ? window.ArcadeSanitize.escapeHtml
      : (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#039;');
    const safeTurnName = _esc(turnName);
    const labelText = isDev
      ? `${isMySideTurn ? '내' : safeTurnName} 턴 (${sideLabel})`
      : (isMySideTurn ? '내 턴' : `${safeTurnName} 턴`);
    return { isMySideTurn: isDev || isMySideTurn, labelText, turnIdx };
  }

  function _renderLayout() {
    const { isMySideTurn, labelText } = _getTurnDisplayInfo();

    _container.innerHTML = `
      <div class="alkkagi-wrap" id="alkkagi-wrap">
        
        <!-- 상단 HUD 바: 턴 알림 + 안내 + 우측 기권 버튼 (통일 규격) -->
        <div class="alkkagi-header-area game-hud-bar">
          <div class="turn-indicator">
            <span class="turn-label ${isMySideTurn ? 'my-turn' : 'opp-turn'}" id="ak-turn-label">
              <i class="fa-solid fa-chess-board"></i>
              <span id="ak-turn-text">${labelText}</span>
            </span>
          </div>

          <div class="alkkagi-header-actions game-hud-group">
            <span class="game-hud-pill is-neutral"><i class="fa-solid fa-hand-pointer"></i> 드래그 발사</span>
            <button type="button" class="btn-game-resign" id="btn-ak-resign" title="대국 기권">
              <i class="fa-regular fa-flag"></i>
              <span>기권</span>
            </button>
          </div>
        </div>

        <!-- 🌟 원목 대국판 (보이는 원목판 폭 = 정보바 폭 100% 일치 · 436 : 486, 캔버스는 사방 오버행으로 걸친 알 잘림 방지) -->
        <div class="alkkagi-arena-card" id="ak-arena-card">
          <canvas id="ak-canvas" width="532" height="582"></canvas>
        </div>

      </div>
    `;

    _bindEvents();
  }

  function _bindEvents() {
    const isSpectator = !(_context && _context.isDevMode) && !!(_context && _context.isSpectator);
    const resignBtn = document.getElementById('btn-ak-resign');
    if (resignBtn) {
      if (isSpectator) {
        resignBtn.classList.add('hidden');
      } else {
        resignBtn.addEventListener('click', async () => {
          if (isGameOver) return;
          const ok = window.showConfirmDialog ? await window.showConfirmDialog({
            title: '기권 확인',
            message: '정말로 기권하시겠습니까? 즉시 패배 처리됩니다.',
            confirmText: '기권',
            cancelText: '취소',
            icon: 'fa-solid fa-flag',
            isDanger: true
          }) : confirm('정말로 기권하시겠습니까?');
          if (ok) {
            _resign(true);
          }
        });
      }
    }
  }

  /* ═══════════════════════════════════════════════════════════════
     캔버스 및 마우스/터치 인터랙션 (낙장불입 & 오버행 영역 클릭 지원)
     ═══════════════════════════════════════════════════════════════ */
  function _initCanvas() {
    canvas = document.getElementById('ak-canvas');
    _wrapEl = document.getElementById('alkkagi-wrap') || (canvas ? canvas.parentElement : null);
    if (!canvas) return;
    ctx = canvas.getContext('2d', { alpha: true });

    _adjustCanvasSize();
    requestAnimationFrame(() => _adjustCanvasSize());
    window.addEventListener('resize', _adjustCanvasSize);
    if (_resizeObs) { try { _resizeObs.disconnect(); } catch (_) {} _resizeObs = null; }
    if (typeof ResizeObserver !== 'undefined') {
      _resizeObs = new ResizeObserver(_adjustCanvasSize);
      _resizeObs.observe(canvas);
      if (canvas.parentElement) _resizeObs.observe(canvas.parentElement);
    }

    // 캔버스는 pointer-events:none (헤더 클릭 차단 방지 & 상단 오버행 노출) -> _wrapEl에서 통합 포인터 수신
    const hitTarget = _wrapEl || canvas;
    hitTarget.addEventListener('mousedown', _onPointerDown);
    window.addEventListener('mousemove', _onPointerMove, { passive: false });
    window.addEventListener('mouseup', _onPointerUp);

    hitTarget.addEventListener('touchstart', _onTouchStart, { passive: false });
    window.addEventListener('touchmove', _onTouchMove, { passive: false });
    window.addEventListener('touchend', _onTouchEnd);
    window.addEventListener('touchcancel', _onTouchEnd);

    _requestRender();
  }

  function _adjustCanvasSize() {
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    // 모바일 고배율(3x~3.5x) 픽셀 과부하 방지: DPR 최대 2x 제한으로 선명도 유지 + 렌더링 부하 2~3배 절감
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
    if (e.target && e.target.closest && e.target.closest('.alkkagi-header-area')) return;
    if (!_isMyTurn() || isGameOver || isSimulating) return;
    if (e.type === 'mousedown' && e.button !== undefined && e.button !== 0) return;

    const pos = _getLogicalCoords(e);
    const isDev = !!(_context && _context.isDevMode);
    const activeSide = isDev ? currentTurn : mySide;

    // 🌟 이미 선택된 기물이 있는 경우 (낙장불입) -> 어디를 클릭하든 해당 기물의 조준 시작
    if (lockedPiece) {
      if (e.cancelable) e.preventDefault();
      e.stopPropagation();
      isDragging = true;
      currentDragPos = { x: pos.x, y: pos.y };
      _requestRender();
      return;
    }

    // 새로운 내 기물 클릭 탐색 (판 가장자리에 걸린 기물도 오버행 좌표로 정확히 선택)
    const clicked = pieces.find(p => {
      if (p.side !== activeSide || p.isDead || p.isFalling) return false;
      const dx = p.x - pos.x;
      const dy = p.y - pos.y;
      const hitR = p.radius + 7;
      return (dx * dx + dy * dy) <= hitR * hitR;
    });

    if (clicked) {
      if (e.cancelable) e.preventDefault();
      e.stopPropagation();

      lockedPiece = clicked;
      isDragging = true;
      currentDragPos = { x: pos.x, y: pos.y };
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
    _requestRender();

    // 🌟 상대방에게 내 실시간 드래그 좌표 전송 (75ms 쓰로틀 + 미세 중복 좌표 생략)
    if (_context && _context.isDevMode) return;
    const now = performance.now();
    if (now - lastAimSendTime > 75) {
      const moved = isNaN(lastAimSentX) || Math.hypot(currentDragPos.x - lastAimSentX, currentDragPos.y - lastAimSentY) >= 1.5;
      if (moved) {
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
      return;
    }

    isDragging = false;

    if (!currentDragPos) {
      _requestRender();
      return;
    }

    const dx = lockedPiece.x - currentDragPos.x;
    const dy = lockedPiece.y - currentDragPos.y;
    const dist = Math.sqrt(dx * dx + dy * dy);

    // 🌟 거리가 8 이상 당겨졌을 때만 발사 (8 미만이면 선택 고정 상태 유지)
    if (dist >= 8) {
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
    return pieces.map(p => [p.id, p.x, p.y, p.isDead ? 1 : 0]);
  }

  function _applyInitCoords(initPos) {
    if (!Array.isArray(initPos)) return;
    for (let i = 0; i < initPos.length; i++) {
      const row = initPos[i];
      if (!row || row.length < 4) continue;
      const lp = pieces.find(p => p.id === row[0]);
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
      // 발사 시점 초기 좌표를 발사자와 비트 단위로 일치시켜 고정 타임스텝 궤적 드리프트 원천 차단
      _applyInitCoords(remoteMeta.initPos);
    }

    const piece = pieces.find(p => p.id === pieceId);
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

    // 백그라운드 탭 rAF 중지 등 극단 상황 대비 안전 타이머 (정상 주행은 MAX_SIM_TICKS로 결정론 종료)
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
            _updateTurnUI();
            _requestRender();
          }
        }
      }, 5600);
    }

    if (typeof Sound !== 'undefined' && Sound.playAlkkagiFlick) {
      Sound.playAlkkagiFlick(powerRatio);
    }

    if (isLocal && !(_context && _context.isDevMode)) {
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

    _updateTurnUI();
    _requestRender();
  }

  // 🌟 단일 60Hz 고정 프레임(내부 4서브스텝) 결정론적 물리 스텝 — 모든 기기에서 동일한 결과 산출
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

        // 원목 대국판 턱을 완전히 벗어났을 때 낙하 판정 (조금이라도 판에 걸쳐 있으면 생존)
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

      // 2. 2D 탄성 충돌 & 비스듬한 굴절 반사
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

      // 3. 접이식 장기판 중앙 쇠경첩 장애물 탄성 충돌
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

    // 1. 고정 타임스텝 누적 시뮬레이션
    const hasFallingBefore = pieces.some(p => p.isFalling);
    if (isSimulating || hasFallingBefore) {
      // 상대방 턴 종료 패킷이 먼저 도착해 대기 중이면 미세하게 빠르게(1.25x) 따라잡아 체감 지연 제거
      const catchupScale = (!(_isCurrentShotLocal) && pendingTurnEnd) ? 1.25 : 1.0;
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

    // 2. 미세 오차(패킷 복구 등 극히 예외 상황) 부드러운 보간 (정상 결정론 주행 시 0px로 미발동)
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

    // 3. 필요할 때만 캔버스 렌더링 (유휴 시 0% GPU/CPU 사용)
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

    // 상대방 샷 시뮬레이션 완료
    isSimulating = false;
    for (let i = 0; i < pieces.length; i++) {
      pieces[i].vx = 0;
      pieces[i].vy = 0;
    }

    // 이미 도착해 대기 중이던 ALKKAGI_TURN_END가 있으면 즉시 이음새 없이 적용
    if (pendingTurnEnd) {
      const pte = pendingTurnEnd;
      pendingTurnEnd = null;
      _applyTurnEndData(pte);
      return;
    }

    // 상대방 턴 종료 패킷 지연/유실 대비 백업 타이머 (정리 가능하도록 핸들 보관)
    const waitedShotId = activeShotId;
    if (remoteTurnWaitTimer) clearTimeout(remoteTurnWaitTimer);
    remoteTurnWaitTimer = setTimeout(() => {
      remoteTurnWaitTimer = null;
      if (activeShotId === waitedShotId && currentTurn !== mySide && !isSimulating && !isGameOver) {
        currentTurn = (currentTurn === 'cho') ? 'han' : 'cho';
        _updateTurnUI();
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

    const choCount = pieces.filter(p => p.side === 'cho' && !p.isDead).length;
    const hanCount = pieces.filter(p => p.side === 'han' && !p.isDead).length;

    const packedPieces = pieces.map(p => ({
      id: p.id, side: p.side, type: p.type,
      x: p.x, y: p.y, isDead: p.isDead
    }));

    const isDev = !!(_context && _context.isDevMode);
    if (hanCount === 0 && choCount > 0) {
      if (!isDev) P2P.send({ type: 'ALKKAGI_TURN_END', shotId: activeShotId, nextTurn: currentTurn, pieces: packedPieces });
      _finishGame(mySide === 'cho', '한(漢)의 모든 기물을 떨어뜨려 초(楚) 승리!');
      return;
    } else if (choCount === 0 && hanCount > 0) {
      if (!isDev) P2P.send({ type: 'ALKKAGI_TURN_END', shotId: activeShotId, nextTurn: currentTurn, pieces: packedPieces });
      _finishGame(mySide === 'han', '초(楚)의 모든 기물을 떨어뜨려 한(漢) 승리!');
      return;
    } else if (choCount === 0 && hanCount === 0) {
      if (!isDev) P2P.send({ type: 'ALKKAGI_TURN_END', shotId: activeShotId, nextTurn: currentTurn, pieces: packedPieces });
      _finishGame(false, '모든 기물이 떨어져 무승부입니다!');
      return;
    }

    const nextTurn = (currentTurn === 'cho') ? 'han' : 'cho';
    currentTurn = nextTurn;

    if (!isDev) {
      P2P.send({
        type: 'ALKKAGI_TURN_END',
        shotId: activeShotId,
        nextTurn: nextTurn,
        pieces: packedPieces
      });
    }

    _updateTurnUI();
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
        const lp = pieces.find(p => p.id === dp.id);
        if (!lp) continue;
        lp.vx = 0;
        lp.vy = 0;
        lp.isDead = !!dp.isDead;
        lp.isFalling = false;
        lp.fallProgress = lp.isDead ? 1 : 0;

        const diff = Math.hypot(dp.x - lp.x, dp.y - lp.y);
        if (diff > 0.08 && diff < 60 && !lp.isDead) {
          // 극히 드문 부동소수점·패킷 오차 시에도 순간이동 없이 110ms 부드러운 보간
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

    const choRemains = pieces.filter(p => p.side === 'cho' && !p.isDead).length;
    const hanRemains = pieces.filter(p => p.side === 'han' && !p.isDead).length;

    if (hanRemains === 0 && choRemains > 0) {
      _finishGame(mySide === 'cho', '한(漢)의 모든 기물을 떨어뜨려 초(楚) 승리!');
      return;
    } else if (choRemains === 0 && hanRemains > 0) {
      _finishGame(mySide === 'han', '초(楚)의 모든 기물을 떨어뜨려 한(漢) 승리!');
      return;
    } else if (choRemains === 0 && hanRemains === 0) {
      _finishGame(false, '모든 기물이 떨어져 무승부입니다!');
      return;
    }

    if (data.nextTurn) currentTurn = data.nextTurn;
    _updateTurnUI();
    _requestRender();
  }

  function _resign(isLocal) {
    if (isLocal) {
      const isDev = !!(_context && _context.isDevMode);
      const resignerSide = isDev ? currentTurn : mySide;
      if (!isDev) {
        P2P.send({
          type: 'ALKKAGI_RESIGN',
          resignerSide
        });
      }
      const iWon = (resignerSide !== mySide);
      _finishGame(iWon, iWon ? '상대방이 기권하여 승리했습니다!' : '기권하여 패배했습니다.');
    }
  }

  function _finishGame(iWon, reason) {
    if (isGameOver) return;
    isGameOver = true;
    _clearTimers();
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
    const pIdx = players.findIndex(p => String(p.id) === String(playerId));
    if (pIdx !== 0 && pIdx !== 1) return;
    if (animId !== null) {
      cancelAnimationFrame(animId);
      animId = null;
    }
    isSimulating = false;
    const remainingSide = pIdx === 0 ? 'han' : 'cho';
    const remainingPlayer = players[pIdx === 0 ? 1 : 0];
    const isSpectator = !(_context && _context.isDevMode) && !!(_context && _context.isSpectator);
    const iWon = !isSpectator && (mySide === remainingSide);
    const reason = iWon
      ? '상대방이 나가서 승리했어요!'
      : `${remainingPlayer ? remainingPlayer.name : '상대방'} 승리! (상대방 퇴장)`;
    _finishGame(iWon, reason);
  }

  function _updateTurnUI() {
    const turnLabel = document.getElementById('ak-turn-label');
    const turnText = document.getElementById('ak-turn-text');
    const { isMySideTurn, labelText, turnIdx } = _getTurnDisplayInfo();

    if (turnLabel) {
      turnLabel.className = 'turn-label ' + (isMySideTurn ? 'my-turn' : 'opp-turn');
    }
    if (turnText) {
      turnText.textContent = labelText;
    }

    if (window.App && typeof window.App.updateInGameTurn === 'function') {
      window.App.updateInGameTurn(turnIdx);
    }
  }

  /* ═══════════════════════════════════════════════════════════════
     캔버스 렌더링 엔진 (오프스크린 보드 캐시 + 플랫 그림자 + 오버행 렌더링)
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

    // 1. 정적 원목판 오프스크린 캐시 1회 복사 (백버퍼 해상도와 1:1 정확 일치 보장)
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, cw, ch);
    if (boardCacheCanvas && boardCacheValid) {
      ctx.drawImage(boardCacheCanvas, 0, 0, cw, ch);
    }

    // 2. 논리 좌표 변환 적용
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

    // 3. 기물 렌더링 (판 가장자리에 걸쳐 있어도 오버행 영역까지 온전히 표시)
    _drawPieces();

    // 4. 내 조준 상태 렌더링
    if (lockedPiece) {
      if (isDragging && currentDragPos) {
        _drawAimingIndicator(lockedPiece, currentDragPos);
      } else {
        _drawSelectedPieceGuide(lockedPiece);
      }
    }

    // 5. 상대방 실시간 조준 상태 렌더링
    if (oppAimPieceId && oppDragPos && currentTurn !== mySide) {
      const oppPiece = pieces.find(p => p.id === oppAimPieceId);
      if (oppPiece && !oppPiece.isDead) {
        _drawAimingIndicator(oppPiece, oppDragPos);
      }
    }

    ctx.restore();
  }

  function _drawWoodenBoard(targetCtx) {
    const bx = BOARD_RECT.minX;
    const by = BOARD_RECT.minY;
    const bw = BOARD_WIDTH;
    const bh = BOARD_HEIGHT;

    targetCtx.save();

    // 보드 프레임 & 외곽 하드 잉크 보더
    targetCtx.fillStyle = '#111111';
    _fillRoundedRect(targetCtx, bx - 4, by - 4, bw + 12, bh + 12, 10);

    targetCtx.fillStyle = '#c99a61';
    _fillRoundedRect(targetCtx, bx - 6, by - 6, bw + 12, bh + 12, 10);

    targetCtx.strokeStyle = '#111111';
    targetCtx.lineWidth = 2.5;
    _strokeRoundedRect(targetCtx, bx - 6, by - 6, bw + 12, bh + 12, 10);

    targetCtx.restore();

    targetCtx.fillStyle = '#f5d88c';
    _fillRoundedRect(targetCtx, bx, by, bw, bh, 6);

    targetCtx.strokeStyle = '#111111';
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

    targetCtx.lineWidth = 2.5;
    targetCtx.strokeRect(bx + 25, by + 25, 370, 420);

    const starPoints = [
      { r: 2, c: 1 }, { r: 2, c: 7 },
      { r: 3, c: 0 }, { r: 3, c: 2 }, { r: 3, c: 4 }, { r: 3, c: 6 }, { r: 3, c: 8 },
      { r: 6, c: 0 }, { r: 6, c: 2 }, { r: 6, c: 4 }, { r: 6, c: 6 }, { r: 6, c: 8 },
      { r: 7, c: 1 }, { r: 7, c: 7 }
    ];

    targetCtx.lineWidth = 1.6;
    starPoints.forEach(p => {
      const sx = bx + 25 + p.c * 46.25;
      const sy = by + 25 + p.r * 46.67;
      targetCtx.beginPath();
      targetCtx.moveTo(sx - 4, sy);
      targetCtx.lineTo(sx + 4, sy);
      targetCtx.moveTo(sx, sy - 4);
      targetCtx.lineTo(sx, sy + 4);
      targetCtx.stroke();
    });

    // 접이식 장기판 중앙 접힌 자국
    const cy = by + 235;
    targetCtx.fillStyle = '#d4a65a';
    targetCtx.fillRect(bx, cy - 2, bw, 4);

    targetCtx.beginPath();
    targetCtx.moveTo(bx, cy);
    targetCtx.lineTo(bx + bw, cy);
    targetCtx.strokeStyle = '#111111';
    targetCtx.lineWidth = 1.4;
    targetCtx.stroke();

    targetCtx.beginPath();
    targetCtx.moveTo(bx, cy + 1.5);
    targetCtx.lineTo(bx + bw, cy + 1.5);
    targetCtx.strokeStyle = '#fef3c7';
    targetCtx.lineWidth = 0.9;
    targetCtx.stroke();

    // 좌우 2번째 칸 중앙 쇠경첩 렌더링
    HINGES.forEach(h => {
      _drawMetalHinge(targetCtx, h.cx, h.cy, h.hw, h.hh, h.r);
    });
  }

  function _drawMetalHinge(context, cx, cy, hw, hh, r) {
    context.save();

    context.fillStyle = '#111111';
    _fillRoundedRect(context, cx - hw + 1.5, cy - hh + 1.5, hw * 2, hh * 2, r);

    context.fillStyle = '#64748b';
    _fillRoundedRect(context, cx - hw, cy - hh, hw * 2, hh * 2, r);

    context.strokeStyle = '#111111';
    context.lineWidth = 1.5;
    _strokeRoundedRect(context, cx - hw, cy - hh, hw * 2, hh * 2, r);

    [-7, 7].forEach(offset => {
      const sx = cx + offset;
      context.beginPath();
      context.moveTo(sx, cy - hh + 1);
      context.lineTo(sx, cy + hh - 1);
      context.strokeStyle = '#111111';
      context.lineWidth = 1.3;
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

  function _drawPieces() {
    const isHan = (mySide === 'han');

    for (let i = 0; i < pieces.length; i++) {
      const p = pieces[i];
      if (p.isDead) continue;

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

      const imgKey = `${p.side}_${p.type}`;
      const img = pieceImages[imgKey];
      const drawW = p.radius * 2.38;
      const drawH = drawW * (105 / 119);

      if (img && img.complete && img.naturalWidth > 0) {
        ctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);
      } else {
        ctx.beginPath();
        ctx.arc(0, 0, p.radius, 0, Math.PI * 2);
        ctx.fillStyle = (p.side === 'cho') ? '#0b388f' : '#cc1f1a';
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = '#ffffff';
        ctx.stroke();
      }

      ctx.restore();
    }
  }

  function _drawSelectedPieceGuide(p) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.radius + 4, 0, Math.PI * 2);
    ctx.strokeStyle = (p.side === 'cho') ? '#0070f3' : '#e53e3e';
    ctx.lineWidth = 2.5;
    ctx.stroke();
    ctx.restore();
  }

  function _drawAimingIndicator(p, dragPos) {
    const dx = p.x - dragPos.x;
    const dy = p.y - dragPos.y;
    const dist = Math.sqrt(dx * dx + dy * dy);

    if (dist < 4) {
      _drawSelectedPieceGuide(p);
      return;
    }

    const powerRatio = Math.min(1.0, dist / MAX_DRAG_DIST);
    const angle = Math.atan2(dy, dx);

    ctx.save();

    ctx.beginPath();
    ctx.arc(p.x, p.y, GAUGE_MAX_RADIUS, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(17, 17, 17, 0.35)';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([3, 3]);
    ctx.stroke();
    ctx.setLineDash([]);

    const ringRadius = (p.radius + 4) + (GAUGE_MAX_RADIUS - (p.radius + 4)) * powerRatio;
    ctx.beginPath();
    ctx.arc(p.x, p.y, ringRadius, 0, Math.PI * 2);
    ctx.strokeStyle = (p.side === 'cho') ? '#0070f3' : '#e53e3e';
    ctx.lineWidth = 2.6;
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    ctx.lineTo(dragPos.x, dragPos.y);
    ctx.strokeStyle = '#111111';
    ctx.lineWidth = 1.8;
    ctx.setLineDash([4, 4]);
    ctx.stroke();
    ctx.setLineDash([]);

    const arrowStartDist = GAUGE_MAX_RADIUS + 4;
    const arrowLen = 14 + powerRatio * 22;
    const arrowColor = (p.side === 'cho') ? '#0070f3' : '#e53e3e';

    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(angle);

    ctx.strokeStyle = arrowColor;
    ctx.fillStyle = arrowColor;
    ctx.lineWidth = 2.8 + powerRatio * 1.2;

    ctx.beginPath();
    ctx.moveTo(arrowStartDist, 0);
    ctx.lineTo(arrowStartDist + arrowLen, 0);
    ctx.stroke();

    const tipX = arrowStartDist + arrowLen;
    const headSize = 7 + powerRatio * 3;
    ctx.beginPath();
    ctx.moveTo(tipX + headSize, 0);
    ctx.lineTo(tipX, -headSize * 0.55);
    ctx.lineTo(tipX, headSize * 0.55);
    ctx.closePath();
    ctx.fill();

    ctx.restore();
    ctx.restore();
  }

  /* ═══════════════════════════════════════════════════════════════
     P2P 메시지 핸들러 & 스냅샷
     ═══════════════════════════════════════════════════════════════ */
  function _onMessage(data, senderId) {
    if (!data || typeof data !== 'object') return;

    if (isHost && senderId && senderId !== 'host') {
      const senderIdx = players.findIndex(p => String(p.id) === String(senderId));
      if (senderIdx !== 0 && senderIdx !== 1) return; // 관전자/제3자 패킷 차단
      const senderSide = senderIdx === 0 ? 'cho' : 'han';
      if (['ALKKAGI_SHOOT', 'ALKKAGI_AIM_MOVE', 'ALKKAGI_TURN_END', 'ALKKAGI_SYNC'].includes(data.type)) {
        if (senderSide !== currentTurn && data.type !== 'ALKKAGI_TURN_END' && data.type !== 'ALKKAGI_SYNC') {
          return; // 현재 턴 플레이어가 아닌 조준/발사 차단
        }
        P2P.send(data, null, senderId);
      } else if (data.type === 'ALKKAGI_RESIGN') {
        data = { ...data, resignerSide: senderSide };
        P2P.send(data, null, senderId);
      }
    }

    switch (data.type) {
      case 'ALKKAGI_AIM_MOVE': {
        const dx = Number(data.dragX), dy = Number(data.dragY);
        if (!Number.isFinite(dx) || !Number.isFinite(dy)) break;
        oppAimPieceId = data.pieceId;
        oppDragPos = { x: dx, y: dy };
        _requestRender();
        break;
      }

      case 'ALKKAGI_SHOOT': {
        const vx = Number(data.vx), vy = Number(data.vy), pr = Number(data.powerRatio);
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
        // 이미 지난 오래된 샷의 지연 패킷은 무시
        if (typeof data.shotId === 'number' && activeShotId > 0 && data.shotId < activeShotId) {
          break;
        }
        // 아직 로컬 결정론 시뮬레이션이 진행 중이면 강제 중단/순간이동하지 않고 종료 직후 자연 적용
        if (isSimulating && !_isCurrentShotLocal) {
          pendingTurnEnd = data;
          _requestRender();
          break;
        }
        _applyTurnEndData(data);
        break;

      case 'ALKKAGI_SYNC':
        if (data.pieces) {
          data.pieces.forEach(dp => {
            const lp = pieces.find(p => p.id === dp.id);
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
        _updateTurnUI();
        _requestRender();
        break;

      case 'ALKKAGI_RESIGN':
        _finishGame(data.resignerSide !== mySide, '상대방이 기권하여 승리했습니다!');
        break;

      case 'ALKKAGI_SNAPSHOT':
        if (data.pieces) pieces = data.pieces;
        if (data.currentTurn) currentTurn = data.currentTurn;
        _updateTurnUI();
        _requestRender();
        break;
    }
  }

  function sendSnapshotTo(targetPeerId) {
    if (!isHost) return;
    P2P.send({
      type: 'ALKKAGI_SNAPSHOT',
      pieces: pieces,
      currentTurn: currentTurn
    }, targetPeerId);
  }

  function _isMyTurn() {
    if (_context && _context.isDevMode) return true;
    if (_context && _context.isSpectator) return false;
    return currentTurn === mySide;
  }

  function destroy() {
    if (animId !== null) {
      cancelAnimationFrame(animId);
      animId = null;
    }
    _clearTimers();
    if (_resizeObs) {
      try { _resizeObs.disconnect(); } catch (_) {}
      _resizeObs = null;
    }
    if (_wrapEl) {
      _wrapEl.removeEventListener('mousedown', _onPointerDown);
      _wrapEl.removeEventListener('touchstart', _onTouchStart);
      _wrapEl = null;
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

    P2P.offMessage(_onMessage);
    isGameOver = true;
  }

  return {
    init,
    destroy,
    sendSnapshotTo,
    removePlayer,
    // 테스트 전용 결정론/좌표 검증 훅
    _debug: {
      CONSTANTS: {
        BOARD_MARGIN, BOARD_WIDTH, BOARD_HEIGHT,
        CANVAS_WIDTH, CANVAS_HEIGHT,
        VIEW_X, VIEW_Y, VIEW_W, VIEW_H,
        RENDER_BLEED, RENDER_X, RENDER_Y, RENDER_W, RENDER_H,
        BOARD_RECT, FIXED_DT, SUB_STEPS, MAX_SIM_TICKS
      },
      getPieces: () => pieces,
      getState: () => ({ currentTurn, mySide, isSimulating, simTicks, activeShotId, hasPendingTurnEnd: !!pendingTurnEnd, hasActiveReconcile: !!activeReconcile }),
      stepFixedTick: (emitSound) => _stepFixedTick(emitSound),
      shoot: (id, vx, vy, pr, isLocal, meta) => _shoot(id, vx, vy, pr, isLocal, meta),
      forceLocalSettle: () => { _fastForwardRemainingTicks(); _onLocalSimSettled(); },
      renderNow: () => { _adjustCanvasSize(); _renderCanvas(); }
    }
  };
})();
