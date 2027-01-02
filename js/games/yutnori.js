/**
 * yutnori.js — 윷놀이 (배치 B 다크: 좌측 참가자·4가락 윷 + 정중앙 크림 29노드 윷판 + 우측 무경계 채팅)
 * - 대기 말·윷패 보관함 상자 완전 제거: 보드 '출발' 노드/말 직접 선택 & 붉은 목적지 배지 클릭
 * - 모바일(390×844 / 360×640)에서 '윷 던지기' 버튼 무스크롤 100% 노출, 2~4인 다인원 대응
 * - 4대 경로(OUTER, DIAG_5, DIAG_10, CENTER) 상태 머신 · CSPRNG 난수 우선 · 낙 확률 · P2P 동기화 유지
 */
const YutnoriGame = (() => {
  'use strict';

  const VIEW_SIZE = 740;
  const NUM_PIECES = 4;

  const BOARD_NODES = {
    0:  { x: 88, y: 88, isCorner: true, isStart: true },
    1:  { x: 88, y: 72.8 },
    2:  { x: 88, y: 57.6 },
    3:  { x: 88, y: 42.4 },
    4:  { x: 88, y: 27.2 },
    5:  { x: 88, y: 12, isCorner: true },
    6:  { x: 72.8, y: 12 },
    7:  { x: 57.6, y: 12 },
    8:  { x: 42.4, y: 12 },
    9:  { x: 27.2, y: 12 },
    10: { x: 12, y: 12, isCorner: true },
    11: { x: 12, y: 27.2 },
    12: { x: 12, y: 42.4 },
    13: { x: 12, y: 57.6 },
    14: { x: 12, y: 72.8 },
    15: { x: 12, y: 88, isCorner: true },
    16: { x: 27.2, y: 88 },
    17: { x: 42.4, y: 88 },
    18: { x: 57.6, y: 88 },
    19: { x: 72.8, y: 88 },
    20: { x: 72.8, y: 27.2 },
    21: { x: 57.6, y: 42.4 },
    22: { x: 50, y: 50, isCenter: true },
    23: { x: 42.4, y: 57.6 },
    24: { x: 27.2, y: 72.8 },
    25: { x: 27.2, y: 27.2 },
    26: { x: 42.4, y: 42.4 },
    27: { x: 57.6, y: 57.6 },
    28: { x: 72.8, y: 72.8 }
  };

  const YUT_DEFINITIONS = {
    backdo: { name: '빽도', steps: -1, isBonus: false },
    do:     { name: '도',   steps: 1,  isBonus: false },
    gae:    { name: '개',   steps: 2,  isBonus: false },
    geol:   { name: '걸',   steps: 3,  isBonus: false },
    yut:    { name: '윷',   steps: 4,  isBonus: true  },
    mo:     { name: '모',   steps: 5,  isBonus: true  },
    nak:    { name: '낙',   steps: 0,  isBonus: false, isNak: true }
  };

  // 디자인 시안 말 색상 팔레트 (고대비 4색)
  const PLAYER_THEMES = [
    { color: '#1c62b0', name: '파랑' },
    { color: '#d99a12', name: '노랑' },
    { color: '#6a3da8', name: '보라' },
    { color: '#c8372d', name: '빨강' }
  ];

  const DEFAULT_ANIMAL_ICONS = [
    'ga-avatar ga-av-cat',
    'ga-avatar ga-av-rabbit',
    'ga-avatar ga-av-penguin',
    'ga-avatar ga-av-dog'
  ];

  let _container = null;
  let _rootEl = null;
  let _svgEl = null;
  let _onResult = null;
  let _context = null;

  let _myId = '';
  let _myNickname = '';
  let _isHost = false;
  let _localPlayers = [];

  let _clientState = null;
  let _hostState = null;
  let _selectedPieceId = null;
  let _validDestinations = [];

  let _isChargingGauge = false;
  let _gaugeValue = 0;
  let _gaugeDirection = 1;
  let _gaugeAnimFrame = null;
  let _isRollingAnim = false;
  let _lastPlayedMoveTime = 0;
  let _lastHandledRollId = 0;
  let _initBroadcastTimer = null;
  let _rollAnimTimer = null;
  let _yutHideTimer = null;
  let _yutFadeTimer = null;
  let _pendingRollQueueHide = false;
  let _yutSimRaf = null;
  let _pillFlyAnim = null;
  let _yut3D = null;
  let _gameOverReported = false;
  let _lastPointerRollTime = 0;
  let _yutReleaseHandler = null;
  let _yutKeydownHandler = null;

  function _withEuro(word) {
    const s = String(word || '');
    if (!s) return '으로';
    const code = s.charCodeAt(s.length - 1);
    if (code >= 0xAC00 && code <= 0xD7A3) {
      const jong = (code - 0xAC00) % 28;
      return (jong === 0 || jong === 8) ? `${s}로` : `${s}으로`;
    }
    return `${s}로`;
  }

  function _escapeHtml(str) {
    if (window.GachiStage && typeof window.GachiStage.escapeHtml === 'function') {
      return window.GachiStage.escapeHtml(str);
    }
    return String(str || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  function _safeYutAvatarIcon(icon) {
    if (window.ArcadeSanitize && window.ArcadeSanitize.avatarIcon) {
      return window.ArcadeSanitize.avatarIcon(icon, 'ga-avatar ga-av-dog');
    }
    const s = String(icon || '').trim();
    return /^(?:ga-avatar ga-av-[a-z0-9-]{1,24}|fa-(?:solid|regular) fa-[a-z0-9-]{1,24})$/.test(s) ? s : 'ga-avatar ga-av-dog';
  }

  function _cleanupGlobalListeners() {
    if (_yutReleaseHandler) {
      window.removeEventListener('pointerup', _yutReleaseHandler);
      window.removeEventListener('pointercancel', _yutReleaseHandler);
      _yutReleaseHandler = null;
    }
    if (_yutKeydownHandler) {
      window.removeEventListener('keydown', _yutKeydownHandler);
      _yutKeydownHandler = null;
    }
  }

  /* =====================================================================
     1. 초기화 & 종료
     ===================================================================== */
  function _createInitialState(pList) {
    return {
      status: 'PLAYING',
      currentTurnIdx: 0,
      rollCountLeft: 1,
      yutQueue: [],
      bannerMessage: '윷을 던지세요',
      lastRoll: null,
      lastMoveEvent: null,
      winner: null,
      leaderboard: null,
      players: pList.map((p, idx) => {
        const theme = PLAYER_THEMES[idx % PLAYER_THEMES.length];
        const avatarIcon = p.avatarIcon || (p.avatar && p.avatar.icon) || DEFAULT_ANIMAL_ICONS[idx % DEFAULT_ANIMAL_ICONS.length];
        const pieces = [];
        for (let i = 0; i < NUM_PIECES; i++) {
          pieces.push({
            id: i,
            node: null,
            stacked: 1,
            isFinished: false,
            route: 'OUTER',
            hasMoved: false
          });
        }
        return {
          id: String(p.id),
          name: p.name || ('플레이어 ' + (idx + 1)),
          isHost: !!p.isHost,
          theme: theme,
          avatarIcon: avatarIcon,
          avatarColor: p.avatarColor || theme.color,
          profileCard: p.profileCard || '',
          avatarFrame: p.avatarFrame || '',
          finishedCount: 0,
          pieces: pieces
        };
      })
    };
  }

  function init(containerEl, onGameResult, context) {
    _container = containerEl;
    _onResult = onGameResult;
    _context = context || {};

    const pList = (_context && Array.isArray(_context.players) && _context.players.length > 0)
      ? _context.players
      : [{ id: 'p0', name: '나', isHost: true }];
    const isDev = !!(_context && _context.isDevMode);
    _localPlayers = pList;
    _myId = String((_context && _context.myId) || (typeof P2P !== 'undefined' && P2P.getMyId ? P2P.getMyId() : '') || '');
    _myNickname = String((_context && _context.myNickname) || '');
    _isHost = isDev || !!(_context && _context.isHost) || (typeof P2P !== 'undefined' && P2P.isHost ? P2P.isHost() : true);
    _gameOverReported = false;

    if (_initBroadcastTimer) { clearTimeout(_initBroadcastTimer); _initBroadcastTimer = null; }
    if (_rollAnimTimer) { clearTimeout(_rollAnimTimer); _rollAnimTimer = null; }
    if (_yutHideTimer) { clearTimeout(_yutHideTimer); _yutHideTimer = null; }
    if (_yutFadeTimer) { clearTimeout(_yutFadeTimer); _yutFadeTimer = null; }
    if (_yutSimRaf) { cancelAnimationFrame(_yutSimRaf); _yutSimRaf = null; }
    _pendingRollQueueHide = false;

    _lastPlayedMoveTime = 0;
    _lastHandledRollId = 0;
    _lastPointerRollTime = 0;

    _clientState = _createInitialState(pList);
    _selectedPieceId = null;
    _validDestinations = [];
    _isRollingAnim = false;
    _stopGaugeCharge();

    if (_isHost) {
      _hostState = _createInitialState(pList);
    }

    _renderInitialLayout();
    _initYut3DStage();
    _renderGameUI();

    if (typeof P2P !== 'undefined') {
      P2P.offMessage(onMessage);
      P2P.onMessage(onMessage);
    }

    if (_isHost) {
      _hostBroadcastState();
      _initBroadcastTimer = setTimeout(() => {
        _initBroadcastTimer = null;
        if (_hostState) _hostBroadcastState();
      }, 150);
    } else {
      _sendAction('REQUEST_SNAPSHOT');
    }
  }

  function destroy() {
    _stopGaugeCharge();
    _cleanupGlobalListeners();
    if (_initBroadcastTimer) { clearTimeout(_initBroadcastTimer); _initBroadcastTimer = null; }
    if (_rollAnimTimer) { clearTimeout(_rollAnimTimer); _rollAnimTimer = null; }
    if (_yutHideTimer) { clearTimeout(_yutHideTimer); _yutHideTimer = null; }
    if (_yutFadeTimer) { clearTimeout(_yutFadeTimer); _yutFadeTimer = null; }
    if (_yutSimRaf) { cancelAnimationFrame(_yutSimRaf); _yutSimRaf = null; }
    _pendingRollQueueHide = false;
    if (_yut3D) {
      try { _yut3D.destroy(); } catch (_) {}
      _yut3D = null;
    }
    if (_svgEl) {
      _svgEl.removeEventListener('click', _onSvgClick);
      _svgEl = null;
    }
    if (typeof P2P !== 'undefined') {
      P2P.offMessage(onMessage);
    }
    _rootEl = null;
    _container = null;
    _onResult = null;
    _context = null;
    _clientState = null;
    _hostState = null;
  }

  function rematch() {
    init(_container, _onResult, _context);
  }

  /* =====================================================================
     2. 4대 표준 경로 상태 머신 연산 엔진
     ===================================================================== */
  function _stepForward(node, route, isFirstStep) {
    if (node === 'FINISH') return { nextNode: 'FINISH', nextRoute: route };
    if (node === 0) return { nextNode: 'FINISH', nextRoute: 'OUTER' };

    let r = route || 'OUTER';
    if (isFirstStep) {
      if (node === 5) r = 'DIAG_5';
      else if (node === 10) r = 'DIAG_10';
      else if (node === 22) r = 'CENTER';
    }

    if (r === 'OUTER') {
      if (node === 19) return { nextNode: 0, nextRoute: 'OUTER' };
      return { nextNode: node + 1, nextRoute: 'OUTER' };
    }

    if (r === 'DIAG_5') {
      if (node === 5)  return { nextNode: 20, nextRoute: 'DIAG_5' };
      if (node === 20) return { nextNode: 21, nextRoute: 'DIAG_5' };
      if (node === 21) return { nextNode: 22, nextRoute: 'DIAG_5' };
      if (node === 22) return { nextNode: 23, nextRoute: 'DIAG_5' };
      if (node === 23) return { nextNode: 24, nextRoute: 'DIAG_5' };
      if (node === 24) return { nextNode: 15, nextRoute: 'OUTER' };
      if (node === 15) return { nextNode: 16, nextRoute: 'OUTER' };
      if (node === 19) return { nextNode: 0, nextRoute: 'OUTER' };
      return { nextNode: node + 1, nextRoute: 'OUTER' };
    }

    if (r === 'DIAG_10') {
      if (node === 10) return { nextNode: 25, nextRoute: 'DIAG_10' };
      if (node === 25) return { nextNode: 26, nextRoute: 'DIAG_10' };
      if (node === 26) return { nextNode: 22, nextRoute: 'DIAG_10' };
      if (node === 22) return { nextNode: 27, nextRoute: 'CENTER' };
      if (node === 27) return { nextNode: 28, nextRoute: 'CENTER' };
      if (node === 28) return { nextNode: 0, nextRoute: 'OUTER' };
      return { nextNode: node + 1, nextRoute: 'OUTER' };
    }

    if (r === 'CENTER') {
      if (node === 22) return { nextNode: 27, nextRoute: 'CENTER' };
      if (node === 27) return { nextNode: 28, nextRoute: 'CENTER' };
      if (node === 28) return { nextNode: 0, nextRoute: 'OUTER' };
      return { nextNode: node + 1, nextRoute: 'OUTER' };
    }

    return { nextNode: node + 1, nextRoute: 'OUTER' };
  }

  function _calcDestination(currentNode, steps, currentRoute, hasMoved) {
    if (steps === -1) {
      if (currentNode === null || currentNode === 'FINISH') return 'INVALID';
      if (currentNode === 0 && !hasMoved) return 'INVALID';
      if (currentNode === 0) return 19;

      const PREV_MAP = {
        1: 0, 2: 1, 3: 2, 4: 3, 5: 4,
        6: 5, 7: 6, 8: 7, 9: 8, 10: 9,
        11: 10, 12: 11, 13: 12, 14: 13, 15: 14,
        16: 15, 17: 16, 18: 17, 19: 18,
        20: 5, 21: 20, 22: 21, 23: 22, 24: 23,
        25: 10, 26: 25, 27: 22, 28: 27
      };

      if (currentNode === 22) {
        if (currentRoute === 'DIAG_10') return 26;
        return 21;
      }
      if (currentNode === 15 && currentRoute === 'DIAG_5') {
        return 24;
      }

      const prev = PREV_MAP[currentNode];
      return prev !== undefined ? prev : 'INVALID';
    }

    if (currentNode === null) {
      if (steps === 5) return 5;
      return steps;
    }

    if (currentNode === 0) {
      return 'FINISH';
    }

    let node = currentNode;
    let route = currentRoute || 'OUTER';

    for (let s = 0; s < steps; s++) {
      if (node === 'FINISH') return 'FINISH';
      const stepRes = _stepForward(node, route, s === 0);
      node = stepRes.nextNode;
      route = stepRes.nextRoute;
    }

    return node;
  }

  function _calcRouteAfterMove(currentNode, steps, currentRoute) {
    if (steps === -1) {
      if (currentNode === 0 || currentNode === 20 || currentNode === 25) return 'OUTER';
      return currentRoute || 'OUTER';
    }

    if (currentNode === null || currentNode === 0) return 'OUTER';

    let node = currentNode;
    let route = currentRoute || 'OUTER';

    for (let s = 0; s < steps; s++) {
      if (node === 'FINISH') break;
      const stepRes = _stepForward(node, route, s === 0);
      node = stepRes.nextNode;
      route = stepRes.nextRoute;
    }

    if (node === 5 || node === 10 || node === 15 || node === 0 || (typeof node === 'number' && node >= 1 && node <= 19)) {
      return 'OUTER';
    }
    if (node === 22 || node === 27 || node === 28) return 'CENTER';
    if (node === 20 || node === 21 || node === 23 || node === 24) return 'DIAG_5';
    if (node === 25 || node === 26) return 'DIAG_10';
    return route;
  }

  /* =====================================================================
     3. 호스트 상태 머신 & CSPRNG 윷 던지기
     ===================================================================== */
  function _hostBroadcastState() {
    if (!_hostState) return;
    const packet = {
      type: 'SYNC_YUT_STATE',
      state: _hostState
    };
    if (!(_context && _context.isDevMode) && typeof P2P !== 'undefined') {
      P2P.send(packet);
    }
    _applySyncedState(_hostState);
  }

  function _hostHandleAction(actionType, payload, senderId) {
    if (!_isHost || !_hostState || _hostState.status !== 'PLAYING') return;

    if (actionType === 'REQUEST_SNAPSHOT') {
      _hostBroadcastState();
      return;
    }

    const curPlayer = _hostState.players[_hostState.currentTurnIdx];
    if (!curPlayer) return;

    const sId = String(senderId || payload.senderId || '');
    const sName = String(payload.senderName || '');
    const isDev = !!(_context && _context.isDevMode);
    const isMatch = isDev ||
      (sId && String(curPlayer.id) === sId) ||
      (curPlayer.isHost && _isHost) ||
      (sName && curPlayer.name === sName) ||
      (_hostState.players.length <= 1);

    if (!isMatch) {
      console.warn('[Host Yut] 턴 불일치 무시. Sender:', sId, sName, '현재 턴:', curPlayer.id, curPlayer.name);
      return;
    }

    if (actionType === 'ROLL_YUT') {
      _hostExecRoll(curPlayer, payload.power || 50);
    } else if (actionType === 'MOVE_PIECE') {
      _hostExecMovePiece(curPlayer, payload.pieceId, payload.yutIndex, payload.targetDestNode);
    }
  }

  function _rollFairYutOutcome() {
    const probFlat = 0.40;
    const drawStick = () => {
      if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function' && typeof Uint32Array !== 'undefined') {
        const buf = new Uint32Array(1);
        const limit = 4294967000;
        while (true) {
          crypto.getRandomValues(buf);
          if (buf[0] < limit) return ((buf[0] % 1000) < 400) ? 0 : 1;
        }
      }
      return Math.random() < probFlat ? 0 : 1;
    };
    const sticks = [drawStick(), drawStick(), drawStick(), drawStick()];
    const flatCount = sticks.filter((s) => s === 0).length;
    let key = 'do';
    if (flatCount === 1) key = (sticks[0] === 0) ? 'backdo' : 'do';
    else if (flatCount === 2) key = 'gae';
    else if (flatCount === 3) key = 'geol';
    else if (flatCount === 4) key = 'yut';
    else key = 'mo';
    return { sticks, key, flatCount };
  }

  function _rollNakSticks(power) {
    const p = Number(power) || 0;
    if (p <= 80) return [];
    const chance = Math.min(1, (p - 80) / 20) * 0.18;
    let r = Math.random();
    if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function' && typeof Uint32Array !== 'undefined') {
      const buf = new Uint32Array(1);
      crypto.getRandomValues(buf);
      r = buf[0] / 4294967296;
    }
    return r < chance ? [Math.floor(Math.random() * 4)] : [];
  }

  function _hostExecRoll(curPlayer, power) {
    if (_hostState.rollCountLeft <= 0) return;

    const nakSticks = _rollNakSticks(power);
    const isNak = nakSticks.length > 0;
    const outcome = _rollFairYutOutcome();
    const sticks = outcome.sticks;
    const yutKey = isNak ? 'nak' : outcome.key;
    const yutDef = YUT_DEFINITIONS[yutKey];

    if (isNak) {
      _hostState.rollCountLeft = 0;
      _hostState.bannerMessage = `${curPlayer.name}: 낙! 윷가락이 판 밖으로 나갔습니다.`;
    } else {
      _hostState.yutQueue.push(yutKey);
      if (yutDef.isBonus) {
        _hostState.rollCountLeft = 1;
        _hostState.bannerMessage = `${yutDef.name}! 한 번 더 던지세요`;
      } else {
        _hostState.rollCountLeft = 0;
        _hostState.bannerMessage = `${yutDef.name}! 말을 옮기세요`;
      }
    }

    const throwerIdx = _hostState.currentTurnIdx;
    const rollId = Date.now() + Math.floor(Math.random() * 1000);

    _hostState.lastRoll = {
      key: yutKey,
      name: yutDef.name,
      sticks: sticks,
      power: power,
      playerIdx: throwerIdx,
      rollId: rollId,
      nakSticks: nakSticks
    };

    if (isNak) {
      if (_hostState.yutQueue.length === 0) {
        _hostNextTurn('낙! 차례가 넘어갑니다.');
      } else {
        _hostState.bannerMessage = '낙! 모아 둔 패로 말을 옮기세요.';
        _hostCheckAutoPassOrContinue(curPlayer);
      }
    } else {
      _hostCheckAutoPassOrContinue(curPlayer);
    }

    _hostBroadcastState();
  }

  function _hostExecMovePiece(curPlayer, pieceId, yutIndex, targetDestNode) {
    if (yutIndex < 0 || yutIndex >= _hostState.yutQueue.length) return;

    const yutKey = _hostState.yutQueue[yutIndex];
    const yutDef = YUT_DEFINITIONS[yutKey];
    if (!yutDef) return;

    const piece = curPlayer.pieces.find((p) => p.id === pieceId && !p.isFinished);
    if (!piece) return;

    const dest = _calcDestination(piece.node, yutDef.steps, piece.route, piece.hasMoved);
    if (dest === 'INVALID' || String(dest) !== String(targetDestNode)) return;

    _hostState.yutQueue.splice(yutIndex, 1);

    let moveEventType = 'MOVE';

    if (dest === 'FINISH') {
      moveEventType = 'GOAL';
      const oldNode = piece.node;
      const finishedStack = piece.stacked;
      piece.isFinished = true;
      piece.node = 'FINISH';

      curPlayer.pieces.forEach((otherP) => {
        if (otherP.id !== piece.id && !otherP.isFinished && otherP.node === oldNode && otherP.stacked === 0) {
          otherP.isFinished = true;
          otherP.node = 'FINISH';
        }
      });

      curPlayer.finishedCount += finishedStack;
      _hostState.bannerMessage = `${curPlayer.name} 말 완주 (${curPlayer.finishedCount}/${NUM_PIECES})`;

      if (curPlayer.finishedCount >= NUM_PIECES) {
        _hostState.lastMoveEvent = { type: 'GOAL', time: Date.now() };
        _hostState.status = 'GAME_OVER';
        _hostState.winner = curPlayer;

        const rankingList = [..._hostState.players].sort((a, b) => {
          if (String(a.id) === String(curPlayer.id)) return -1;
          if (String(b.id) === String(curPlayer.id)) return 1;
          return (b.finishedCount || 0) - (a.finishedCount || 0);
        });

        _hostState.leaderboard = rankingList.map((p, idx) => ({
          id: p.id,
          name: p.name,
          finishedCount: p.finishedCount || 0,
          rank: idx + 1,
          scoreText: (idx === 0) ? `${NUM_PIECES}개 완주 (우승)` : `${p.finishedCount || 0}/${NUM_PIECES}개 완주`
        }));

        _hostState.bannerMessage = `${curPlayer.name} 승리!`;
        _hostBroadcastState();
        return;
      }
    } else {
      const oldNode = piece.node;
      const newRoute = _calcRouteAfterMove(oldNode, yutDef.steps, piece.route);
      piece.node = dest;
      piece.route = newRoute;
      piece.hasMoved = true;

      curPlayer.pieces.forEach((otherP) => {
        if (otherP.id !== piece.id && !otherP.isFinished && otherP.node === oldNode && otherP.stacked === 0) {
          otherP.node = dest;
          otherP.route = newRoute;
          otherP.hasMoved = true;
        }
      });

      let caughtEnemy = false;
      _hostState.players.forEach((otherPlayer) => {
        if (String(otherPlayer.id) === String(curPlayer.id)) return;
        const enemyPiecesAtDest = otherPlayer.pieces.filter((ep) => !ep.isFinished && ep.node === dest);
        if (enemyPiecesAtDest.length > 0) {
          caughtEnemy = true;
          enemyPiecesAtDest.forEach((ep) => {
            ep.node = null;
            ep.stacked = 1;
            ep.isFinished = false;
            ep.route = 'OUTER';
            ep.hasMoved = false;
          });
        }
      });

      if (caughtEnemy) {
        moveEventType = 'CATCH';
        if (yutDef.isBonus) {
          _hostState.bannerMessage = `${curPlayer.name}님이 ${_withEuro(yutDef.name)} 말을 잡았어요!`;
        } else {
          _hostState.rollCountLeft = 1;
          _hostState.bannerMessage = '말을 잡았어요! 한 번 더 던지세요';
        }
      }

      let hasStacked = false;
      curPlayer.pieces.forEach((myOtherPiece) => {
        if (myOtherPiece.id !== piece.id && !myOtherPiece.isFinished && myOtherPiece.stacked > 0 && myOtherPiece.node === dest) {
          hasStacked = true;
          piece.stacked += myOtherPiece.stacked;
          myOtherPiece.stacked = 0;
          myOtherPiece.node = dest;
          _hostState.bannerMessage = `${curPlayer.name} 말 업기 (${piece.stacked}개)`;
        }
      });
      if (hasStacked && !caughtEnemy) {
        moveEventType = 'STACK';
      }
    }

    _hostState.lastMoveEvent = { type: moveEventType, time: Date.now() };

    if (_hostState.yutQueue.length === 0 && _hostState.rollCountLeft === 0) {
      _hostNextTurn();
    } else {
      _hostCheckAutoPassOrContinue(curPlayer);
    }

    _hostBroadcastState();
  }

  function _hostNextTurn(reasonLog) {
    if (_hostState.status !== 'PLAYING') return;
    _hostState.yutQueue = [];
    _hostState.rollCountLeft = 1;
    _hostState.currentTurnIdx = (_hostState.currentTurnIdx + 1) % _hostState.players.length;
    const nextPlayer = _hostState.players[_hostState.currentTurnIdx];
    _hostState.bannerMessage = reasonLog || `${nextPlayer.name} 차례예요`;
  }

  function _hostCheckAutoPassOrContinue(curPlayer) {
    if (_hostState.rollCountLeft > 0) return;
    if (_hostState.yutQueue.length === 0) {
      _hostNextTurn();
      return;
    }

    let hasAnyValidMove = false;
    for (let yIdx = 0; yIdx < _hostState.yutQueue.length; yIdx++) {
      const yKey = _hostState.yutQueue[yIdx];
      const steps = YUT_DEFINITIONS[yKey].steps;
      for (const p of curPlayer.pieces) {
        if (!p.isFinished && p.stacked > 0) {
          const dest = _calcDestination(p.node, steps, p.route, p.hasMoved);
          if (dest !== 'INVALID') {
            hasAnyValidMove = true;
            break;
          }
        }
      }
      if (hasAnyValidMove) break;
    }

    if (!hasAnyValidMove) {
      _hostNextTurn('움직일 말이 없어 차례가 넘어가요.');
    }
  }

  /* =====================================================================
     4. 클라이언트 동기화 & 메시지 수신
     ===================================================================== */
  function onMessage(data, senderId) {
    if (!data || typeof data !== 'object') return;
    if (data.type === 'SYNC_YUT_STATE') {
      _applySyncedState(data.state);
    } else if (data.type === 'YUT_ACTION') {
      if (_isHost) {
        const verifiedSender = (senderId && senderId !== 'host') ? senderId : data.senderId;
        _hostHandleAction(data.action, data, verifiedSender);
      }
    }
  }

  function _applySyncedState(state) {
    if (!state) return;
    const prevTurnIdx = _clientState ? _clientState.currentTurnIdx : -1;
    _clientState = state;
    if (prevTurnIdx !== state.currentTurnIdx || state.rollCountLeft > 0 || state.yutQueue.length === 0 || state.status !== 'PLAYING') {
      _selectedPieceId = null;
      _validDestinations = [];
    }

    if (state.lastRoll && state.lastRoll.rollId && state.lastRoll.rollId !== _lastHandledRollId) {
      _lastHandledRollId = state.lastRoll.rollId;
      _triggerRollAnimation(state.lastRoll);
    }

    if (typeof Sound !== 'undefined' && state.lastMoveEvent && state.lastMoveEvent.time && state.lastMoveEvent.time !== _lastPlayedMoveTime) {
      _lastPlayedMoveTime = state.lastMoveEvent.time;
      if (state.lastMoveEvent.type === 'CATCH' && Sound.playPieceCatch) Sound.playPieceCatch();
      else if (state.lastMoveEvent.type === 'STACK' && Sound.playPieceStack) Sound.playPieceStack();
      else if (state.lastMoveEvent.type === 'GOAL' && Sound.playPieceGoal) Sound.playPieceGoal();
      else if (Sound.playPieceMove) Sound.playPieceMove();
    }

    if (!_isRollingAnim && window.App && typeof window.App.updateInGameTurn === 'function') {
      window.App.updateInGameTurn(state.currentTurnIdx);
    }
    _renderGameUI();

    if (!_isRollingAnim && state.status === 'GAME_OVER' && state.winner && !_gameOverReported) {
      _reportGameOver();
    }
  }

  function _reportGameOver() {
    if (!_clientState || !_clientState.winner || _gameOverReported) return;
    _gameOverReported = true;
    const me = _getRealMe();
    const iAmWinner = !!(me && String(me.id) === String(_clientState.winner.id));
    if (typeof Sound !== 'undefined') {
      if (iAmWinner && Sound.playWin) Sound.playWin();
      else if (Sound.playLose) Sound.playLose();
    }
    if (typeof _onResult === 'function') {
      _onResult(iAmWinner, _clientState.endReason || null, _clientState.leaderboard || null);
    }
  }

  function _isMe(playerObj) {
    if (!playerObj) return false;
    if (_context && _context.isSpectator && !_context.isDevMode) return false;
    if (!_localPlayers || _localPlayers.length <= 1) return true;

    const myId = String(_myId || (typeof P2P !== 'undefined' && P2P.getMyId ? P2P.getMyId() : '') || '');
    const myNick = String(_myNickname || (_context && _context.myNickname) || '');

    if (myId && String(playerObj.id) === myId) return true;
    if (_isHost && playerObj.isHost) return true;
    if (!_isHost && !playerObj.isHost && myNick && playerObj.name === myNick) return true;
    return false;
  }

  function _getRealMe() {
    if (!_clientState || !_clientState.players) return null;
    return _clientState.players.find((p) => _isMe(p)) || null;
  }

  function _isCurrentTurnPlayer(playerObj) {
    if (_context && _context.isDevMode) return true;
    return _isMe(playerObj);
  }

  function _getMyPlayerData() {
    if (!_clientState || !_clientState.players) return null;
    if (_context && _context.isDevMode) {
      return _clientState.players[_clientState.currentTurnIdx] || _clientState.players[0];
    }
    return _clientState.players.find((p) => _isMe(p)) || null;
  }

  function _sendAction(action, extraPayload) {
    const payload = Object.assign({
      type: 'YUT_ACTION',
      action: action,
      senderId: _myId,
      senderName: _myNickname
    }, extraPayload || {});

    if (_isHost) {
      _hostHandleAction(action, payload, _myId);
    } else if (typeof P2P !== 'undefined') {
      P2P.send(payload);
    }
  }

  /* =====================================================================
     5. 말 선택 및 이동 (대기 말/윷패 상자 없이 보드 직접 조작)
     ===================================================================== */
  function _getMovablePieceInfo(playerData) {
    if (!playerData || !_clientState || _clientState.yutQueue.length === 0) {
      return { waiting: [], onBoard: [] };
    }
    const waiting = [];
    const onBoard = [];
    playerData.pieces.forEach((p) => {
      if (p.isFinished || p.stacked <= 0) return;
      const canMove = _clientState.yutQueue.some((yKey) => {
        const yDef = YUT_DEFINITIONS[yKey];
        return yDef && _calcDestination(p.node, yDef.steps, p.route, p.hasMoved) !== 'INVALID';
      });
      if (!canMove) return;
      if (p.node === null) waiting.push(p);
      else onBoard.push(p);
    });
    return { waiting, onBoard };
  }

  function _ensureAutoSelection(myPlayerData, isMyTurn) {
    if (_isRollingAnim || !_clientState || !isMyTurn || _clientState.rollCountLeft > 0 || _clientState.yutQueue.length === 0 || _clientState.status !== 'PLAYING') {
      return;
    }
    if (_selectedPieceId !== null) {
      const stillValid = myPlayerData && myPlayerData.pieces.some((p) => p.id === _selectedPieceId && !p.isFinished && p.stacked > 0);
      if (stillValid) {
        _computeValidDestinations();
        if (_validDestinations.length > 0) return;
      }
      _selectedPieceId = null;
      _validDestinations = [];
    }

    const { waiting, onBoard } = _getMovablePieceInfo(myPlayerData);
    // 보드 위에 움직일 말이 없고 대기 말만 있거나, 선택지가 단 1개뿐이면 자동 선택하여 1클릭 이동 지원
    if (onBoard.length === 0 && waiting.length > 0) {
      _selectedPieceId = waiting[0].id;
      _computeValidDestinations();
    } else if (waiting.length === 0 && onBoard.length === 1) {
      _selectedPieceId = onBoard[0].id;
      _computeValidDestinations();
    }
  }

  function _onPieceSelect(pieceId) {
    if (_isRollingAnim || !_clientState) return;
    const curPlayer = _clientState.players[_clientState.currentTurnIdx];
    const isMyTurn = _isCurrentTurnPlayer(curPlayer);
    if (!isMyTurn || _clientState.rollCountLeft > 0 || _clientState.yutQueue.length === 0) return;

    if (typeof Sound !== 'undefined' && Sound.playPieceSelect) Sound.playPieceSelect();

    if (_selectedPieceId === pieceId) {
      _selectedPieceId = null;
      _validDestinations = [];
    } else {
      _selectedPieceId = pieceId;
      _computeValidDestinations();
    }
    _renderGameUI();
  }

  function _computeValidDestinations() {
    _validDestinations = [];
    if (!_clientState || _selectedPieceId === null) return;

    const myPlayerData = (_context && _context.isDevMode)
      ? _clientState.players[_clientState.currentTurnIdx]
      : (_getMyPlayerData() || _clientState.players[_clientState.currentTurnIdx]);
    if (!myPlayerData) return;

    const piece = myPlayerData.pieces.find((p) => p.id === _selectedPieceId && !p.isFinished);
    if (!piece) return;

    _clientState.yutQueue.forEach((yKey, qIdx) => {
      const yDef = YUT_DEFINITIONS[yKey];
      if (!yDef) return;
      const dest = _calcDestination(piece.node, yDef.steps, piece.route, piece.hasMoved);
      if (dest !== 'INVALID') {
        _validDestinations.push({
          destNode: dest,
          yutIndex: qIdx,
          yutName: yDef.name
        });
      }
    });
  }

  function _onDestinationNodeClick(destItem) {
    if (!_clientState || _selectedPieceId === null || !destItem) return;
    if (typeof Sound !== 'undefined' && Sound.playPieceMove) Sound.playPieceMove();

    const pieceId = _selectedPieceId;
    _selectedPieceId = null;
    _validDestinations = [];

    _sendAction('MOVE_PIECE', {
      pieceId: pieceId,
      yutIndex: destItem.yutIndex,
      targetDestNode: destItem.destNode
    });

    if (!_isHost) _renderGameUI();
  }

  /* =====================================================================
     6. 4가락 SVG 윷 & 윷 던지기 게이지
     ===================================================================== */
  function _renderStickGroup(isRound, isBackDoMark, isNak, x, y, rot) {
    const bodyFill = isRound ? '#9c6c38' : '#ecd2a0';
    const sideFill = isRound ? '#6c461f' : '#8d6231';
    const strokeAttr = isNak ? ' stroke="#f06a5c" stroke-width="4" stroke-dasharray="10 6"' : '';
    const opAttr = isNak ? ' opacity="0.58"' : '';
    let marks = '';
    if (isRound) {
      marks = '<g stroke="#4f3112" stroke-width="3.2" stroke-linecap="round" opacity="0.72">'
        + '<path d="M-7 -54L7 -40M7 -54L-7 -40"/>'
        + '<path d="M-7 -7L7 7M7 -7L-7 7"/>'
        + '<path d="M-7 40L7 54M7 40L-7 54"/>'
        + '</g>';
    } else if (isBackDoMark) {
      marks = '<g stroke="#a8271d" stroke-width="4.2" stroke-linecap="round">'
        + '<path d="M-8 -8L8 8M8 -8L-8 8"/>'
        + '</g>';
    }
    return `<g transform="translate(${x} ${y}) rotate(${rot})"${opAttr}>`
      + '<rect x="-13" y="-82" width="34" height="176" rx="15" fill="#000" opacity=".28"/>'
      + `<rect x="-17" y="-88" width="34" height="176" rx="15" fill="${sideFill}"/>`
      + `<rect x="-17" y="-91" width="34" height="176" rx="15" fill="${bodyFill}"${strokeAttr}/>`
      + marks
      + '</g>';
  }

  function _buildYutSticksSvg(sticks, nakSticks, isMobile) {
    const arr = Array.isArray(sticks) && sticks.length === 4 ? sticks : [0, 0, 0, 0];
    const naks = Array.isArray(nakSticks) ? nakSticks : [];
    const flatCount = arr.filter((v) => v === 0).length;
    const aria = naks.length > 0
      ? '윷가락이 판 밖으로 나감(낙)'
      : (flatCount === 4 ? '윷가락 넷이 모두 배를 보임(윷)' : (flatCount === 0 ? '윷가락 넷이 모두 등을 보임(모)' : `윷가락 ${flatCount}개가 배를 보임`));

    if (isMobile) {
      const poses = [
        [120, 96, 84],
        [305, 84, 96],
        [495, 100, 86],
        [685, 88, 94]
      ];
      const body = arr.map((v, i) => {
        const [x, y, rot] = poses[i];
        return `<g transform="scale(.48)">${_renderStickGroup(v === 1, i === 0 && v === 0, naks.includes(i), x, y, rot)}</g>`;
      }).join('');
      return `<svg viewBox="0 0 390 90" role="img" aria-label="${aria}">${body}</svg>`;
    }

    const poses = [
      [50, 106, -8],
      [118, 108, 5],
      [190, 102, -4],
      [260, 108, 10]
    ];
    const body = arr.map((v, i) => {
      const [x, y, rot] = poses[i];
      return _renderStickGroup(v === 1, i === 0 && v === 0, naks.includes(i), x, y, rot);
    }).join('');
    return `<svg viewBox="0 0 316 208" role="img" aria-label="${aria}">${body}</svg>`;
  }

  function _initYut3DStage() {
    if (_yut3D) {
      try { _yut3D.destroy(); } catch (_) {}
      _yut3D = null;
    }
    const canvas = document.getElementById('yut-3d-canvas');
    if (canvas && typeof window !== 'undefined' && window.YutNori3D && window.THREE) {
      try {
        _yut3D = window.YutNori3D.createStage(canvas, { transparent: true });
      } catch (_) {
        _yut3D = null;
      }
    }
    if (_yut3D) {
      _yut3D.clearSticks();
    }
  }

  function _clearYutOverlayTimers() {
    if (_yutHideTimer) { clearTimeout(_yutHideTimer); _yutHideTimer = null; }
    if (_yutFadeTimer) { clearTimeout(_yutFadeTimer); _yutFadeTimer = null; }
    if (_yutSimRaf) { cancelAnimationFrame(_yutSimRaf); _yutSimRaf = null; }
    if (_pillFlyAnim) { try { _pillFlyAnim.cancel(); } catch (_) {} _pillFlyAnim = null; }
  }

  function _show3DResultPill(lastRoll) {
    const pill = document.getElementById('yut-3d-result-pill');
    if (!pill || !lastRoll || !lastRoll.key) return;
    if (_pillFlyAnim) { try { _pillFlyAnim.cancel(); } catch (_) {} _pillFlyAnim = null; }
    const text = lastRoll.name || '';
    pill.style.transition = '';
    pill.style.transform = '';
    pill.style.opacity = '';
    pill.textContent = text;
    pill.className = 'yut-3d-result-pill is-popping' +
      (text.length >= 2 ? ' is-two' : '') +
      (lastRoll.key === 'nak' ? ' is-nak' : '') +
      ((lastRoll.key === 'yut' || lastRoll.key === 'mo') ? ' is-bonus' : '');
  }

  function _renderQueueChips(state) {
    const lgQueueEl = document.getElementById('yut-lg-queue');
    if (!lgQueueEl || !state) return;
    const rawQ = Array.isArray(state.yutQueue) ? state.yutQueue : [];
    const shownQ = (_pendingRollQueueHide && rawQ.length > 0 && !(state.lastRoll && state.lastRoll.key === 'nak'))
      ? rawQ.slice(0, -1)
      : rawQ;
    if (shownQ.length > 0) {
      lgQueueEl.innerHTML = shownQ.map((k, idx) => {
        const d = YUT_DEFINITIONS[k];
        const isLastNew = (!_pendingRollQueueHide && idx === shownQ.length - 1);
        return `<span class="yut-q-chip${d && d.isBonus ? ' is-bonus' : ''}${isLastNew ? ' is-enter' : ''}">${_escapeHtml(d ? d.name : k)}</span>`;
      }).join('');
    } else {
      lgQueueEl.innerHTML = '';
    }
  }

  function _scheduleHideYutOverlay() {
    _clearYutOverlayTimers();
    _yutFadeTimer = setTimeout(() => {
      _yutFadeTimer = null;
      const canvas = document.getElementById('yut-3d-canvas');
      const pill = document.getElementById('yut-3d-result-pill');
      const queueEl = document.getElementById('yut-lg-queue');
      const dockEl = document.getElementById('yut-tokens-row');

      if (canvas) canvas.classList.add('is-fading');
      const flyMs = 520;
      if (pill && !pill.classList.contains('hidden')) {
        const pR = pill.getBoundingClientRect();
        const targetRef = (queueEl && queueEl.getBoundingClientRect().width > 0)
          ? queueEl.getBoundingClientRect()
          : (dockEl ? dockEl.getBoundingClientRect() : null);
        const dx = targetRef ? Math.round((targetRef.right + 14) - (pR.left + pR.width * 0.5)) : 0;
        const dy = targetRef ? Math.round((targetRef.top + targetRef.height * 0.5) - (pR.top + pR.height * 0.5)) : 180;
        pill.classList.remove('is-popping');
        if (_pillFlyAnim) { try { _pillFlyAnim.cancel(); } catch (_) {} _pillFlyAnim = null; }
        if (typeof pill.animate === 'function') {
          _pillFlyAnim = pill.animate([
            { transform: 'translate(-50%, -50%) scale(1)', opacity: 1, offset: 0 },
            { transform: `translate(calc(-50% + ${Math.round(dx * 0.45)}px), calc(-50% + ${Math.round(dy * 0.55)}px)) scale(0.68)`, opacity: 0.9, offset: 0.55 },
            { transform: `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px)) scale(0.32)`, opacity: 0, offset: 1 }
          ], {
            duration: flyMs,
            easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
            fill: 'forwards'
          });
        } else {
          void pill.offsetWidth;
          pill.style.transition = `transform ${flyMs}ms cubic-bezier(0.22, 1, 0.36, 1), opacity ${flyMs}ms ease`;
          pill.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px)) scale(0.32)`;
          pill.style.opacity = '0';
        }
      }

      _yutHideTimer = setTimeout(() => {
        _yutHideTimer = null;
        if (_pillFlyAnim) { try { _pillFlyAnim.cancel(); } catch (_) {} _pillFlyAnim = null; }
        if (canvas) {
          canvas.classList.add('is-hidden');
          canvas.classList.remove('is-fading');
        }
        if (pill) {
          pill.classList.add('hidden');
          pill.classList.remove('is-popping', 'is-fading');
          pill.style.transition = '';
          pill.style.transform = '';
          pill.style.opacity = '';
        }
        if (_yut3D) _yut3D.clearSticks();
        _pendingRollQueueHide = false;
        if (_clientState) _renderQueueChips(_clientState);
      }, flyMs);
    }, 760);
  }

  function _triggerRollAnimation(lastRoll) {
    _isRollingAnim = true;
    _pendingRollQueueHide = true;
    _clearYutOverlayTimers();
    if (_rollAnimTimer) { clearTimeout(_rollAnimTimer); _rollAnimTimer = null; }

    const canvas = document.getElementById('yut-3d-canvas');
    const pill = document.getElementById('yut-3d-result-pill');
    if (pill) {
      pill.classList.add('hidden');
      pill.classList.remove('is-popping', 'is-fading');
      pill.style.transition = '';
      pill.style.transform = '';
      pill.style.opacity = '';
    }

    if (!_yut3D) {
      _initYut3DStage();
    }

    const roll = lastRoll || (_clientState && _clientState.lastRoll) || null;
    const targetSticks = (roll && Array.isArray(roll.sticks) && roll.sticks.length === 4) ? roll.sticks : [1, 0, 1, 0];
    const power = (roll && typeof roll.power === 'number') ? roll.power : 50;
    const nakSticks = (roll && Array.isArray(roll.nakSticks)) ? roll.nakSticks : [];

    if (_yut3D && canvas) {
      canvas.classList.remove('is-hidden', 'is-fading');
      let finished = false;
      const done = () => {
        if (finished) return;
        finished = true;
        if (_rollAnimTimer) { clearTimeout(_rollAnimTimer); _rollAnimTimer = null; }
        _onThrowVisualFinished();
      };
      _renderGameUI();
      _yutSimRaf = requestAnimationFrame(() => {
        _yutSimRaf = null;
        if (!_yut3D) { done(); return; }
        try {
          if (roll && Array.isArray(roll.throwFrames) && roll.throwFrames.length > 1) {
            _yut3D.playRemoteThrow(targetSticks, power, roll, done);
          } else {
            _yut3D.simulateThrow(targetSticks, power, done, nakSticks);
          }
        } catch (_) {
          done();
        }
      });
      _rollAnimTimer = setTimeout(done, 2800);
      return;
    }

    if (typeof Sound !== 'undefined' && Sound.playYutThrow) {
      Sound.playYutThrow();
    }
    _renderGameUI();
    _rollAnimTimer = setTimeout(() => {
      _rollAnimTimer = null;
      _onThrowVisualFinished();
    }, 520);
  }

  function _onThrowVisualFinished() {
    _isRollingAnim = false;
    if (!_clientState) return;
    if (_clientState.lastRoll) {
      if (typeof Sound !== 'undefined' && typeof Sound.playStone === 'function') {
        Sound.playStone();
      }
      _show3DResultPill(_clientState.lastRoll);
      _scheduleHideYutOverlay();
    }
    if (window.App && typeof window.App.updateInGameTurn === 'function') {
      window.App.updateInGameTurn(_clientState.currentTurnIdx);
    }
    _renderGameUI();
    if (_clientState.status === 'GAME_OVER' && _clientState.winner && !_gameOverReported) {
      _reportGameOver();
    }
  }

  function _canRollNow() {
    if (_isRollingAnim || !_clientState || _clientState.status !== 'PLAYING') return false;
    const curPlayer = _clientState.players[_clientState.currentTurnIdx];
    return _isCurrentTurnPlayer(curPlayer) && _clientState.rollCountLeft > 0;
  }

  function _startGaugeCharge() {
    if (_isChargingGauge || !_canRollNow()) return;
    _isChargingGauge = true;
    _gaugeValue = 16;
    _gaugeDirection = 1;

    const wrap = document.getElementById('yut-gauge-wrap');
    if (wrap) wrap.classList.add('is-charging');

    const stepGauge = () => {
      if (!_isChargingGauge) return;
      _gaugeValue += _gaugeDirection * 1.45;
      if (_gaugeValue >= 100) {
        _gaugeValue = 100;
        _gaugeDirection = -1;
      } else if (_gaugeValue <= 8) {
        _gaugeValue = 8;
        _gaugeDirection = 1;
      }

      const fillEl = document.getElementById('yut-gauge-fill');
      if (fillEl) {
        fillEl.style.width = `${Math.round(_gaugeValue)}%`;
        fillEl.classList.toggle('is-hot', _gaugeValue > 80);
      }

      _gaugeAnimFrame = requestAnimationFrame(stepGauge);
    };
    _gaugeAnimFrame = requestAnimationFrame(stepGauge);
  }

  function _stopGaugeCharge() {
    _isChargingGauge = false;
    if (_gaugeAnimFrame) {
      cancelAnimationFrame(_gaugeAnimFrame);
      _gaugeAnimFrame = null;
    }
    const finalPower = Math.max(25, Math.round(_gaugeValue) || 50);
    const fillEl = document.getElementById('yut-gauge-fill');
    const wrap = document.getElementById('yut-gauge-wrap');
    if (fillEl) {
      fillEl.style.width = '0%';
      fillEl.classList.remove('is-hot');
    }
    if (wrap) wrap.classList.remove('is-charging');
    return finalPower;
  }

  function _releaseGaugeAndRoll() {
    if (!_isChargingGauge) return;
    _lastPointerRollTime = Date.now();
    const finalPower = _stopGaugeCharge();
    if (!_canRollNow()) return;
    _sendAction('ROLL_YUT', { power: finalPower });
  }

  /* =====================================================================
     7. GachiStage 배치 B 다크 레이아웃 & SVG 보드 렌더링
     ===================================================================== */
  function _renderInitialLayout() {
    if (!_container) return;

    _container.innerHTML = `
      <div class="g B yutnori dark" id="yutnori-stage">
        <div class="in">
          <header class="hd">
            <h1>윷놀이<span>말 4개 먼저 완주</span></h1>
            <button type="button" data-gachi-act="rules">규칙</button>
            <button type="button" class="m" data-gachi-act="chat">채팅</button>
            <button type="button" data-gachi-act="exit">나가기</button>
          </header>
          <div class="op" id="yut-op-slot"></div>
          <main class="md">
            <div class="yut-stage-col">
              <div class="ob">
                <svg id="yut-svg" viewBox="0 0 ${VIEW_SIZE} ${VIEW_SIZE}" role="img" aria-label="윷판"></svg>
                <canvas class="yut-3d-overlay is-hidden" id="yut-3d-canvas" aria-hidden="true"></canvas>
                <div class="yut-3d-result-pill hidden" id="yut-3d-result-pill" role="status" aria-live="polite"></div>
              </div>
              <div class="yut-bottom-dock">
                <div class="yut-tokens-row" id="yut-tokens-row" aria-label="내 말 4개 선택"></div>
                <div class="yut-queue-beside" id="yut-lg-queue" aria-label="모은 윷패"></div>
              </div>
            </div>
          </main>
          <div class="lg" id="yut-lg-slot">
            <p class="yut-lg-note" id="yut-lg-note">윷을 던져 시작하세요</p>
          </div>
          <div class="me" id="yut-me-slot"></div>
          <footer class="ac">
            <div class="tm" id="yut-gauge-wrap"><i id="yut-gauge-fill" style="width:0%"></i></div>
            <div class="tt">
              <h2 id="yut-prompt-title">윷을 던지세요</h2>
              <p id="yut-prompt-sub">길게 누를수록 세게 던져요. 너무 세면 낙이에요.</p>
            </div>
            <div class="bt" id="yut-action-btns">
              <button type="button" class="go" id="btn-yut-power">윷 던지기</button>
            </div>
          </footer>
        </div>
      </div>
    `;

    _rootEl = document.getElementById('yutnori-stage');
    _svgEl = document.getElementById('yut-svg');

    if (window.GachiStage && _rootEl) {
      window.GachiStage.bindHeaderActions(_rootEl, {
        onRules: () => {
          window.GachiStage.openRulesModal(_rootEl, {
            id: 'yutnori-rules-modal',
            title: '윷놀이 규칙',
            sections: [
              {
                heading: '목표',
                lines: ['내 말 4개를 모두 출발 칸을 지나 완주시키면 승리합니다.']
              },
              {
                heading: '윷 던지기',
                lines: [
                  '도(1칸)·개(2칸)·걸(3칸)·윷(4칸)·모(5칸)·빽도(뒤로 1칸)가 나오며, 윷·모가 나오면 한 번 더 던집니다.',
                  '버튼을 길게 누를수록 세게 던지며, 게이지가 너무 높으면 판 밖으로 나가 낙(무효)이 될 수 있습니다.'
                ]
              },
              {
                heading: '새 말 · 업기 · 잡기',
                lines: [
                  '말을 옮길 때 [출발] 칸을 누르면 대기 중인 새 말이 나옵니다.',
                  '내 말끼리 같은 칸에 만나면 업어서 함께 이동하고, 상대 말을 잡으면 상대를 출발 전으로 되돌립니다 (도·개·걸·빽도로 잡으면 한 번 더 던집니다).'
                ]
              }
            ]
          });
        }
      });
    }

    if (_svgEl) {
      _svgEl.addEventListener('click', _onSvgClick);
    }

    _cleanupGlobalListeners();
    _yutReleaseHandler = () => _releaseGaugeAndRoll();
    _yutKeydownHandler = (e) => {
      if (e.repeat) return;
      const tag = e.target && e.target.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (e.code === 'Space' && _canRollNow()) {
        e.preventDefault();
        _sendAction('ROLL_YUT', { power: 50 });
      }
    };
    window.addEventListener('pointerup', _yutReleaseHandler);
    window.addEventListener('pointercancel', _yutReleaseHandler);
    window.addEventListener('keydown', _yutKeydownHandler);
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

  function _onSvgClick(e) {
    if (_isRollingAnim || !_clientState || _clientState.status !== 'PLAYING') return;
    const curPlayer = _clientState.players[_clientState.currentTurnIdx];
    const isMyTurn = _isCurrentTurnPlayer(curPlayer);
    if (!isMyTurn || _clientState.rollCountLeft > 0 || _clientState.yutQueue.length === 0) return;

    const pt = _clientToSvg(e.clientX, e.clientY);
    if (!pt) return;

    const myPlayerData = _getMyPlayerData() || curPlayer;

    // 1. 이미 선택된 말이 있고 유효한 목적지 노드를 클릭한 경우 -> 즉시 이동
    if (_selectedPieceId !== null && _validDestinations.length > 0) {
      for (const destItem of _validDestinations) {
        const nodeCoords = destItem.destNode === 'FINISH'
          ? BOARD_NODES[0]
          : BOARD_NODES[destItem.destNode];
        if (!nodeCoords) continue;
        const nx = nodeCoords.x * 7.4;
        const ny = nodeCoords.y * 7.4;
        if (Math.hypot(pt.x - nx, pt.y - ny) <= 46) {
          _onDestinationNodeClick(destItem);
          return;
        }
      }
    }

    // 2. 보드 위 내 말 클릭 -> 말 선택
    const { waiting, onBoard } = _getMovablePieceInfo(myPlayerData);
    for (const p of onBoard) {
      const coords = BOARD_NODES[p.node];
      if (!coords) continue;
      const px = coords.x * 7.4;
      const py = coords.y * 7.4 - Math.min(p.stacked - 1, 2) * 6.5;
      if (Math.hypot(pt.x - px, pt.y - py) <= 44) {
        _onPieceSelect(p.id);
        return;
      }
    }

    // 3. '출발' 칸 클릭 -> 대기 중인 새 말 선택
    if (waiting.length > 0) {
      const startCoords = BOARD_NODES[0];
      if (Math.hypot(pt.x - startCoords.x * 7.4, pt.y - startCoords.y * 7.4) <= 48) {
        _onPieceSelect(waiting[0].id);
      }
    }
  }

  function _renderGameUI() {
    if (!_clientState || !_container) return;

    const state = _clientState;
    const curPlayer = state.players[state.currentTurnIdx];
    if (!curPlayer) return;

    const isMyTurn = _isCurrentTurnPlayer(curPlayer);
    const myPlayerData = _getMyPlayerData() || curPlayer;

    // 자동 선택(첫 말 출발 또는 유일 이동 가능 말)
    _ensureAutoSelection(myPlayerData, isMyTurn);

    // 1. 사람 줄 (.me / .op)
    const displayTurnIdx = (_isRollingAnim && state.lastRoll && typeof state.lastRoll.playerIdx === 'number' && state.players[state.lastRoll.playerIdx])
      ? state.lastRoll.playerIdx
      : state.currentTurnIdx;

    const realMe = _getRealMe();
    const isSpectator = !(_context && _context.isDevMode) && !!(_context && _context.isSpectator);
    const mePlayer = realMe || state.players[0];
    const oppPlayers = state.players.filter((p) => String(p.id) !== String(mePlayer.id));

    const opSlot = document.getElementById('yut-op-slot');
    const meSlot = document.getElementById('yut-me-slot');
    if (window.GachiStage) {
      if (opSlot) {
        opSlot.setAttribute('data-opp-count', String(oppPlayers.length));
        opSlot.innerHTML = oppPlayers.map((p) => {
          const idx = state.players.indexOf(p);
          return window.GachiStage.renderPlayerStrip({
            player: p,
            subText: `${p.theme ? p.theme.name : ''} · 완주`,
            bigHtml: `${p.finishedCount || 0}/${NUM_PIECES}`,
            isTurn: state.status === 'PLAYING' && idx === displayTurnIdx
          });
        }).join('');
      }
      if (meSlot && mePlayer) {
        const meIdx = state.players.indexOf(mePlayer);
        meSlot.innerHTML = window.GachiStage.renderPlayerStrip({
          player: mePlayer,
          nameOverride: isSpectator ? mePlayer.name : '나',
          subText: `${mePlayer.theme ? mePlayer.theme.name : ''} · 완주`,
          bigHtml: `${mePlayer.finishedCount || 0}/${NUM_PIECES}`,
          isTurn: state.status === 'PLAYING' && meIdx === displayTurnIdx
        });
      }
    }

    // 2. 좌측 최근 결과 & 윷패 보관 요약 (.lg)
    const lgNoteEl = document.getElementById('yut-lg-note');
    const lgQueueEl = document.getElementById('yut-lg-queue');
    if (lgNoteEl) {
      if (_isRollingAnim) {
        lgNoteEl.innerHTML = '윷이 날아가고 있어요';
      } else if (state.lastRoll && state.lastRoll.key) {
        const def = YUT_DEFINITIONS[state.lastRoll.key];
        const stepInfo = state.lastRoll.key === 'nak'
          ? '판 밖으로 나감'
          : (def && def.steps === -1 ? '뒤로 1칸' : `${def ? def.steps : 1}칸 이동`);
        const thrower = state.players[state.lastRoll.playerIdx];
        const who = thrower ? `${_escapeHtml(thrower.name)} · ` : '';
        lgNoteEl.innerHTML = `<b>${_escapeHtml(state.lastRoll.name)}</b> ${who}${stepInfo}`;
      } else {
        lgNoteEl.innerHTML = '윷을 던져 시작하세요';
      }
    }
    _renderQueueChips(state);

    // 3. 윷판 SVG 렌더링 (태극문양 전통 한지 윷판)
    _renderBoardSvg(state, isMyTurn, myPlayerData);

    // 4. 하단 중앙 말 4개 선택 바
    _renderTokensDock(state, isMyTurn, myPlayerData);

    // 5. 행동 막대 (.ac)
    _renderActionBar(state, curPlayer, isMyTurn, myPlayerData);
  }

  function _renderTokensDock(state, isMyTurn, myPlayerData) {
    const dockEl = document.getElementById('yut-tokens-row');
    if (!dockEl || !myPlayerData || !Array.isArray(myPlayerData.pieces)) return;

    const isMovePhase = !_isRollingAnim && isMyTurn && state.rollCountLeft === 0 && state.yutQueue.length > 0 && state.status === 'PLAYING';
    const fillCol = myPlayerData.theme ? myPlayerData.theme.color : '#1c62b0';
    const avatarIcon = _safeYutAvatarIcon(myPlayerData.avatarIcon);

    dockEl.innerHTML = myPlayerData.pieces.map((p, idx) => {
      const isWaiting = p.node === null && !p.isFinished;
      const isFinished = Boolean(p.isFinished);
      const isOnBoard = !isWaiting && !isFinished;
      const isSelected = isWaiting && _selectedPieceId === p.id;
      const canSelect = isMovePhase && isWaiting;
      const statusLabel = isFinished ? '완주' : (isWaiting ? '대기' : (p.stacked > 1 ? `업힘 ${p.stacked}` : '판 위'));
      const cls = ['yut-token-slot'];
      if (isWaiting) cls.push('is-waiting');
      if (isOnBoard) cls.push('is-onboard', 'is-gray-disabled');
      if (isFinished) cls.push('is-done', 'is-gray-disabled');
      if (canSelect) cls.push('is-selectable');
      if (isSelected) cls.push('is-selected');

      const badgeStyle = isWaiting ? ` style="background:${fillCol}"` : '';
      const iconHtml = isFinished
        ? '<span class="yut-tok-check" aria-hidden="true">✓</span>'
        : `<i class="${_escapeHtml(avatarIcon)}" aria-hidden="true"></i>`;
      const stackBadge = (isOnBoard && p.stacked > 1)
        ? `<span class="yut-tok-stack">${p.stacked}</span>`
        : '';

      return `<button type="button" class="${cls.join(' ')}" data-piece-id="${p.id}" aria-label="말 ${idx + 1} (${statusLabel})"${canSelect ? '' : ' disabled'}><span class="yut-tok-disc"${badgeStyle}>${iconHtml}</span>${stackBadge}</button>`;
    }).join('');

    dockEl.querySelectorAll('.yut-token-slot.is-selectable').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const pid = Number(btn.getAttribute('data-piece-id'));
        if (Number.isFinite(pid)) _onPieceSelect(pid);
      });
    });
  }

  function _renderBoardSvg(state, isMyTurn, myPlayerData) {
    if (!_svgEl) return;

    const parts = [];
    // 전통 한지 원목 윷판 프레임 & 동심원 워터마크
    parts.push(`<rect width="${VIEW_SIZE}" height="${VIEW_SIZE}" rx="18" fill="#6b4a2b"/>`);
    parts.push(`<rect x="14" y="14" width="${VIEW_SIZE - 28}" height="${VIEW_SIZE - 28}" rx="12" fill="#f3e9d2" stroke="#b38d58" stroke-width="2.5"/>`);
    parts.push('<g opacity="0.16" fill="none" stroke="#8a6234" stroke-width="2"><circle cx="370" cy="370" r="248"/><circle cx="370" cy="370" r="176"/><circle cx="370" cy="370" r="106"/></g>');
    parts.push('<path d="M88.8 88.8H651.2V651.2H88.8zM88.8 88.8L651.2 651.2M651.2 88.8L88.8 651.2" stroke="#221d17" stroke-width="5" stroke-linejoin="round" fill="none"/>');

    // 29개 노드 렌더링 (모서리 이중 원 / 중앙 태극문양)
    Object.keys(BOARD_NODES).forEach((k) => {
      const n = BOARD_NODES[k];
      const cx = n.x * 7.4;
      const cy = n.y * 7.4;
      if (n.isCenter) {
        // 전통 태극문양 (중앙 방)
        parts.push(`<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="46" fill="#fbf6e9" stroke="#221d17" stroke-width="4.5"/>`);
        parts.push(`<g transform="translate(${(cx - 38).toFixed(1)}, ${(cy - 38).toFixed(1)}) scale(0.76)">
          <circle cx="50" cy="50" r="50" fill="#1646c4"/>
          <path d="M 0,50 A 50,50 0 0,1 100,50 A 25,25 0 0,0 50,50 A 25,25 0 0,1 0,50 Z" fill="#e12d2d"/>
        </g>`);
        parts.push(`<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="38" fill="none" stroke="#221d17" stroke-width="2.5"/>`);
      } else if (n.isCorner) {
        parts.push(`<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="38" fill="${n.isStart ? '#2b241c' : '#fbf6e9'}" stroke="#221d17" stroke-width="4.5"/>`);
        if (!n.isStart) {
          parts.push(`<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="26" fill="none" stroke="#8a6234" stroke-width="2.5"/>`);
        }
      } else {
        parts.push(`<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="22" fill="#fbf6e9" stroke="#221d17" stroke-width="3.5"/>`);
      }
    });

    parts.push('<text x="651.2" y="658" text-anchor="middle" font-size="21" font-weight="800" fill="#fbf6e9">출발</text>');

    const isMovePhase = !_isRollingAnim && isMyTurn && state.rollCountLeft === 0 && state.yutQueue.length > 0 && state.status === 'PLAYING';
    const { waiting } = isMovePhase ? _getMovablePieceInfo(myPlayerData) : { waiting: [] };

    // 대기 말을 출발 칸에서 바로 꺼낼 수 있음을 표시
    if (isMovePhase && waiting.length > 0) {
      const isWaitingSelected = waiting.some((w) => w.id === _selectedPieceId);
      const ringCol = myPlayerData && myPlayerData.theme ? myPlayerData.theme.color : '#1c62b0';
      parts.push(`<circle cx="651.2" cy="651.2" r="44" fill="none" stroke="${ringCol}" stroke-width="${isWaitingSelected ? '5' : '3.5'}"${isWaitingSelected ? '' : ' stroke-dasharray="8 5"'} class="yut-pulse-ring"/>`);
    }

    // 보드 위 말 렌더링 (업힌 말은 위로 쌓아서 표시 + 동물 아바타 아이콘)
    const curTurnPlayer = state.players[state.currentTurnIdx];
    state.players.forEach((p) => {
      const avatarIcon = _safeYutAvatarIcon(p.avatarIcon);
      const fillCol = p.theme ? p.theme.color : '#1c62b0';
      const isMine = (_context && _context.isDevMode)
        ? (curTurnPlayer && String(curTurnPlayer.id) === String(p.id))
        : _isMe(p);

      p.pieces.forEach((piece) => {
        if (piece.node === null || piece.node === 'FINISH' || piece.stacked <= 0) return;
        const coords = BOARD_NODES[piece.node];
        if (!coords) return;

        const cx = coords.x * 7.4;
        const baseCy = coords.y * 7.4;
        const layers = Math.min(piece.stacked, 3);
        const topCy = baseCy - (layers - 1) * 13;
        const isSelected = isMine && _selectedPieceId === piece.id;
        const canSelect = isMovePhase && isMine && state.yutQueue.some((yKey) => {
          const yDef = YUT_DEFINITIONS[yKey];
          return yDef && _calcDestination(piece.node, yDef.steps, piece.route, piece.hasMoved) !== 'INVALID';
        });

        if (isSelected) {
          parts.push(`<circle cx="${cx.toFixed(1)}" cy="${topCy.toFixed(1)}" r="34" fill="none" stroke="#16181b" stroke-width="4.5" stroke-dasharray="8 5" class="yut-pulse-ring"/>`);
        } else if (canSelect) {
          parts.push(`<circle cx="${cx.toFixed(1)}" cy="${topCy.toFixed(1)}" r="32" fill="none" stroke="#16181b" stroke-width="3" opacity="0.55"/>`);
        }

        for (let layer = 0; layer < layers; layer++) {
          const cy = baseCy - layer * 13;
          parts.push(`<circle cx="${cx.toFixed(1)}" cy="${(cy + 4).toFixed(1)}" r="27" fill="#0d1520" opacity=".4"/>`);
          parts.push(`<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="27" fill="${fillCol}" stroke="#ffffff" stroke-width="3"/>`);
        }

        parts.push(`<foreignObject x="${(cx - 17).toFixed(1)}" y="${(topCy - 17).toFixed(1)}" width="34" height="34" style="pointer-events:none;overflow:visible"><div class="yut-svg-av"><i class="${_escapeHtml(avatarIcon)}" aria-hidden="true"></i></div></foreignObject>`);

        if (piece.stacked > 1) {
          const bx = (cx + 21).toFixed(1);
          const by = (topCy - 21).toFixed(1);
          parts.push(`<circle cx="${bx}" cy="${by}" r="13" fill="#16181b" stroke="#ffffff" stroke-width="2.5"/>`);
          parts.push(`<text x="${bx}" y="${(topCy - 16).toFixed(1)}" text-anchor="middle" font-size="15" font-weight="800" fill="#ffffff">${piece.stacked}</text>`);
        }
      });
    });

    // 선택된 말의 목적지 하이라이트 & 윷패 라벨 배지
    if (isMovePhase && _selectedPieceId !== null && _validDestinations.length > 0) {
      const grouped = new Map();
      _validDestinations.forEach((d) => {
        const key = String(d.destNode);
        if (!grouped.has(key)) grouped.set(key, { destNode: d.destNode, labels: [] });
        const item = grouped.get(key);
        if (!item.labels.includes(d.yutName)) item.labels.push(d.yutName);
      });

      grouped.forEach((info) => {
        const isFinish = info.destNode === 'FINISH';
        const coords = isFinish ? BOARD_NODES[0] : BOARD_NODES[info.destNode];
        if (!coords) return;
        const cx = coords.x * 7.4;
        const cy = coords.y * 7.4;
        const ringR = isFinish ? 44 : 33;
        const labelText = isFinish ? '완주!' : info.labels.join('·');
        const pillW = Math.max(46, labelText.length * 18 + 20);
        const pillY = cy < 120 ? (cy + 48) : (cy - 54);
        const pillX = Math.max(pillW * 0.5 + 8, Math.min(VIEW_SIZE - pillW * 0.5 - 8, cx));

        parts.push(`<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${ringR}" fill="rgba(200, 55, 45, 0.22)" stroke="#c8372d" stroke-width="5" class="yut-pulse-ring"/>`);
        parts.push(`<rect x="${(pillX - pillW * 0.5).toFixed(1)}" y="${(pillY - 16).toFixed(1)}" width="${pillW}" height="32" rx="8" fill="#16181b" stroke="#ffffff" stroke-width="2"/>`);
        parts.push(`<text x="${pillX.toFixed(1)}" y="${(pillY + 6.5).toFixed(1)}" text-anchor="middle" font-size="18" font-weight="800" fill="#ffffff">${_escapeHtml(labelText)}</text>`);
      });
    }

    _svgEl.innerHTML = parts.join('');
  }

  function _renderActionBar(state, curPlayer, isMyTurn, myPlayerData) {
    const titleEl = document.getElementById('yut-prompt-title');
    const subEl = document.getElementById('yut-prompt-sub');
    const btnsEl = document.getElementById('yut-action-btns');
    if (!titleEl || !subEl || !btnsEl) return;

    const isSpectator = !(_context && _context.isDevMode) && !!(_context && _context.isSpectator);
    const canRoll = _canRollNow();
    const isMovePhase = !_isRollingAnim && isMyTurn && state.rollCountLeft === 0 && state.yutQueue.length > 0 && state.status === 'PLAYING';
    const queueLabels = state.yutQueue.map((k) => (YUT_DEFINITIONS[k] ? YUT_DEFINITIONS[k].name : k)).join(' · ');

    if (state.status === 'GAME_OVER') {
      titleEl.textContent = state.winner ? `${state.winner.name} 승리!` : '게임 종료';
      subEl.textContent = '잠시 후 결과 화면으로 넘어갑니다.';
      btnsEl.innerHTML = '';
      return;
    }

    if (_isRollingAnim) {
      titleEl.textContent = '윷이 날아가고 있어요';
      subEl.textContent = '잠시만 기다려 주세요.';
      btnsEl.innerHTML = '<button type="button" class="go" id="btn-yut-power" disabled>던지는 중...</button>';
      return;
    }

    if (isSpectator) {
      titleEl.textContent = `${curPlayer.name} 차례예요`;
      subEl.textContent = '관전 중입니다.';
      btnsEl.innerHTML = '';
      return;
    }

    if (canRoll) {
      const isBonusFromRoll = state.lastRoll && state.lastRoll.playerIdx === state.currentTurnIdx && YUT_DEFINITIONS[state.lastRoll.key] && YUT_DEFINITIONS[state.lastRoll.key].isBonus;
      const isBonusFromCatch = state.lastMoveEvent && state.lastMoveEvent.type === 'CATCH' && state.bannerMessage && state.bannerMessage.includes('잡았');
      if (isBonusFromCatch) {
        titleEl.textContent = '말을 잡았어요! 한 번 더 던지세요';
      } else if (isBonusFromRoll) {
        titleEl.textContent = `${state.lastRoll.name}! 한 번 더 던지세요`;
      } else {
        titleEl.textContent = (_context && _context.isDevMode) ? `${curPlayer.name} 차례 · 윷을 던지세요` : '윷을 던지세요';
      }
      subEl.textContent = queueLabels
        ? `모은 패: ${queueLabels} · 길게 누를수록 세게 던져요.`
        : '길게 누를수록 세게 던져요. 너무 세면 낙이에요.';
      btnsEl.innerHTML = '<button type="button" class="go" id="btn-yut-power">윷 던지기</button>';
      _bindPowerButton();
      return;
    }

    if (isMovePhase) {
      const { waiting } = _getMovablePieceInfo(myPlayerData);
      const finishDest = _validDestinations.find((d) => d.destNode === 'FINISH') || null;
      const isWaitingSelected = waiting.some((w) => w.id === _selectedPieceId);

      if (_selectedPieceId !== null && _validDestinations.length > 0) {
        titleEl.textContent = `갈 칸을 누르세요 (${queueLabels})`;
        subEl.textContent = finishDest
          ? '출발 칸이나 [완주하기]를 누르면 말이 완주해요.'
          : (waiting.length > 0 && !isWaitingSelected
            ? '붉게 표시된 칸을 누르면 이동해요. 출발 칸을 누르면 새 말이 나와요.'
            : '붉게 표시된 칸을 누르면 이동해요.');
      } else {
        titleEl.textContent = `움직일 말을 고르세요 (${queueLabels})`;
        subEl.textContent = waiting.length > 0
          ? '판 위의 말이나 [출발] 칸을 눌러 말을 고르세요.'
          : '판 위에서 옮길 내 말을 누르세요.';
      }

      const btnParts = [];
      if (finishDest) {
        btnParts.push('<button type="button" class="go" id="btn-yut-finish">완주하기</button>');
      }
      if (waiting.length > 0 && !isWaitingSelected) {
        btnParts.push(`<button type="button" class="${finishDest ? 'al' : 'go'}" id="btn-yut-spawn">새 말 꺼내기 (${waiting.length})</button>`);
      }
      if (btnParts.length === 0) {
        btnParts.push('<button type="button" class="al" id="btn-yut-power" disabled>판에서 칸을 누르세요</button>');
      }
      btnsEl.innerHTML = btnParts.join('');

      const finishBtn = document.getElementById('btn-yut-finish');
      if (finishBtn && finishDest) {
        finishBtn.addEventListener('click', () => _onDestinationNodeClick(finishDest));
      }
      const spawnBtn = document.getElementById('btn-yut-spawn');
      if (spawnBtn && waiting.length > 0) {
        spawnBtn.addEventListener('click', () => _onPieceSelect(waiting[0].id));
      }
      return;
    }

    // 상대 차례
    titleEl.textContent = `${curPlayer.name} 차례예요`;
    subEl.textContent = state.rollCountLeft > 0
      ? '상대가 윷을 던지고 있어요.'
      : `상대가 말을 옮기고 있어요.${queueLabels ? ` (${queueLabels})` : ''}`;
    btnsEl.innerHTML = '<button type="button" class="go" id="btn-yut-power" disabled>상대 차례</button>';
  }

  function _bindPowerButton() {
    const btn = document.getElementById('btn-yut-power');
    if (!btn) return;
    btn.addEventListener('pointerdown', (e) => {
      if (e && e.button !== undefined && e.button !== 0) return;
      if (!_canRollNow() || _isChargingGauge) return;
      if (e && e.cancelable) e.preventDefault();
      _startGaugeCharge();
    });
    btn.addEventListener('click', () => {
      // 키보드 Enter/Space 또는 클릭만으로 눌린 경우 안전하게 던지기 실행
      if (Date.now() - _lastPointerRollTime < 300) return;
      if (!_canRollNow() || _isChargingGauge) return;
      _sendAction('ROLL_YUT', { power: 50 });
    });
  }

  function sendSnapshotTo(targetPeerId) {
    if (!_isHost || !_hostState) return;
    if (typeof P2P !== 'undefined' && P2P.send) {
      P2P.send({
        type: 'SYNC_YUT_STATE',
        state: _hostState
      }, targetPeerId);
    }
  }

  /* =====================================================================
     8. 인게임 탈주 처리 & 완주 수 조회
     ===================================================================== */
  function removePlayer(playerId) {
    const isHostUser = _isHost || (typeof P2P !== 'undefined' && P2P.isHost && P2P.isHost());

    if (isHostUser && _hostState && Array.isArray(_hostState.players)) {
      const idx = _hostState.players.findIndex((p) => String(p.id) === String(playerId));
      if (idx !== -1) {
        const wasCurrentTurn = (idx === _hostState.currentTurnIdx);
        _hostState.players.splice(idx, 1);
        if (_hostState.players.length === 0) return;

        if (idx < _hostState.currentTurnIdx) {
          _hostState.currentTurnIdx = Math.max(0, _hostState.currentTurnIdx - 1);
        } else if (_hostState.currentTurnIdx >= _hostState.players.length) {
          _hostState.currentTurnIdx = 0;
        }

        if (_hostState.players.length === 1) {
          _isRollingAnim = false;
          _hostState.status = 'GAME_OVER';
          _hostState.winner = _hostState.players[0];
          _hostState.endReason = '상대방이 나가서 승리했어요!';
        } else if (wasCurrentTurn) {
          _isRollingAnim = false;
          _selectedPieceId = null;
          _validDestinations = [];
          _hostState.rollCountLeft = 1;
          _hostState.yutQueue = [];
          _hostState.lastRoll = null;
          const nextP = _hostState.players[_hostState.currentTurnIdx];
          _hostState.bannerMessage = `${nextP ? nextP.name : '다음 플레이어'} 차례예요`;
        }
        _hostBroadcastState();
      }
      return;
    }

    if (_clientState && Array.isArray(_clientState.players)) {
      const cidx = _clientState.players.findIndex((p) => String(p.id) === String(playerId));
      if (cidx !== -1) {
        const wasCurrentTurn = (cidx === _clientState.currentTurnIdx);
        _clientState.players.splice(cidx, 1);
        if (_clientState.players.length === 0) return;

        if (cidx < _clientState.currentTurnIdx) {
          _clientState.currentTurnIdx = Math.max(0, _clientState.currentTurnIdx - 1);
        } else if (_clientState.currentTurnIdx >= _clientState.players.length) {
          _clientState.currentTurnIdx = 0;
        }

        if (wasCurrentTurn && _clientState.players.length > 1) {
          _isRollingAnim = false;
          _selectedPieceId = null;
          _validDestinations = [];
          _clientState.rollCountLeft = 1;
          _clientState.yutQueue = [];
          _clientState.lastRoll = null;
        }

        if (_clientState.players.length === 1 && !_gameOverReported) {
          _isRollingAnim = false;
          _clientState.status = 'GAME_OVER';
          _clientState.winner = _clientState.players[0];
          _clientState.endReason = '상대방이 나가서 승리했어요!';
          _renderGameUI();
          _reportGameOver();
          return;
        }

        if (window.App && typeof window.App.updateInGameTurn === 'function') {
          window.App.updateInGameTurn(_clientState.currentTurnIdx);
        }
        _renderGameUI();
      }
    }
  }

  function getPlayerFinishedCount(idxOrId) {
    const st = _hostState || _clientState;
    if (!st || !Array.isArray(st.players)) return 0;
    const p = (typeof idxOrId === 'number')
      ? st.players[idxOrId]
      : st.players.find((pl) => String(pl.id) === String(idxOrId));
    return p ? (p.finishedCount || 0) : 0;
  }

  const api = {
    init,
    destroy,
    rematch,
    onMessage,
    sendSnapshotTo,
    removePlayer,
    getPlayerFinishedCount,
    _debug: {
      getState: () => _clientState || _hostState,
      setBoardDemo: (patch) => {
        const st = _hostState || _clientState;
        if (!st || !patch) return;
        if (_initBroadcastTimer) {
          clearTimeout(_initBroadcastTimer);
          _initBroadcastTimer = null;
        }
        if (_rollAnimTimer) {
          clearTimeout(_rollAnimTimer);
          _rollAnimTimer = null;
        }
        Object.assign(st, patch);
        if (st.lastRoll && st.lastRoll.rollId) {
          _lastHandledRollId = st.lastRoll.rollId;
        }
        _clientState = st;
        _isRollingAnim = false;
        _selectedPieceId = null;
        _validDestinations = [];
        _renderGameUI();
      }
    }
  };

  if (typeof window !== 'undefined') {
    window.Yutnori = api;
  }

  return api;
})();
