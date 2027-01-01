/**
 * yutnori.js - 전통 민속 윷놀이 (2~4인 완벽 다인원 실시간 동기화)
 * - 말 모양에 각 플레이어의 고유 프로필 동물 아바타 아이콘 적용 (팀 색상 유지)
 * - 모든 참가자 화면에서 윷 던지는 3D 회전 애니메이션 및 던지는 효과음(Sound.playYutThrow) 100% 동기화
 * - 보드판 노드와 말의 z-index 완벽 정리로 보드 위 말이 선명하고 또렷하게 표시
 * - 4대 루트(OUTER, DIAG_5, DIAG_10, CENTER) 상태 머신 기반 경로 엔진
 */
const YutnoriGame = (() => {
  'use strict';
  let _yutReleaseHandler = null;

  function _cleanupGlobalListeners() {
    if (_yutReleaseHandler) {
      window.removeEventListener('pointerup', _yutReleaseHandler);
      window.removeEventListener('pointercancel', _yutReleaseHandler);
      window.removeEventListener('mouseup', _yutReleaseHandler);
      window.removeEventListener('touchend', _yutReleaseHandler);
      _yutReleaseHandler = null;
    }
  }

  /* =====================================================================
     0. 윷놀이 29개 노드 & 윷패 정의
     ===================================================================== */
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
    backdo: { name: '빽도', steps: -1, color: '#e53e3e', bg: '#fff5f5', isBonus: false },
    do:     { name: '도',   steps: 1,  color: '#38a169', bg: '#f0fff4', isBonus: false },
    gae:    { name: '개',   steps: 2,  color: '#3182ce', bg: '#ebf8ff', isBonus: false },
    geol:   { name: '걸',   steps: 3,  color: '#805ad5', bg: '#faf5ff', isBonus: false },
    yut:    { name: '윷',   steps: 4,  color: '#dd6b20', bg: '#fffaf0', isBonus: true  },
    mo:     { name: '모',   steps: 5,  color: '#d69e2e', bg: '#fffff0', isBonus: true  },
    // 낙: 윷가락이 판 밖으로 나간 무효 던지기 (이동 없음, 윷패 미적립)
    nak:    { name: '낙',   steps: 0,  color: '#718096', bg: '#edf2f7', isBonus: false, isNak: true }
  };

  const PLAYER_THEMES = [
    { color: '#e53e3e', bg: '#fff5f5', border: '#feb2b2', name: '빨강', marker: '🔴' },
    { color: '#3182ce', bg: '#ebf8ff', border: '#bee3f8', name: '파랑', marker: '🔵' },
    { color: '#38a169', bg: '#f0fff4', border: '#9ae6b4', name: '초록', marker: '🟢' },
    { color: '#d69e2e', bg: '#fffff0', border: '#faf089', name: '노랑', marker: '🟡' }
  ];

  const DEFAULT_ANIMAL_ICONS = [
    'ga-avatar ga-av-dog',
    'ga-avatar ga-av-cat',
    'ga-avatar ga-av-frog',
    'ga-avatar ga-av-otter'
  ];

  const NUM_PIECES = 4;

  let _container = null;
  let _onResult = null;
  let _context = null;

  let _myId = '';
  let _myNickname = '';
  let _isHost = false;
  let _localPlayers = [];

  let _clientState = null;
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
  let _resultBannerTimer = null;
  let _yut3D = null;
  let _gameOverReported = false;

  let _hostState = null;

  /* =====================================================================
     1. 초기화 & 종료
     ===================================================================== */
  function _createInitialState(pList) {
    return {
      status: 'PLAYING',
      currentTurnIdx: 0,
      rollCountLeft: 1,
      yutQueue: [],
      bannerMessage: '윷놀이 시작! 윷을 던져주세요.',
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
          finishedCount: 0,
          pieces: pieces
        };
      })
    };
  }

  function init(containerEl, onGameResult, context) {
    _container = containerEl;
    _onResult  = onGameResult;
    _context   = context || {};

    const pList = (_context && Array.isArray(_context.players) && _context.players.length > 0)
      ? _context.players
      : [{ id: 'p0', name: '나', isHost: true }];
    const isDev = !!(_context && _context.isDevMode);
    _localPlayers = pList;
    _myId = String((_context && _context.myId) || (typeof P2P !== 'undefined' ? P2P.getMyId() : '') || '');
    _myNickname = String((_context && _context.myNickname) || '');
    _isHost = isDev || !!(_context && _context.isHost) || (typeof P2P !== 'undefined' ? P2P.isHost() : true);
    _gameOverReported = false;
    if (_initBroadcastTimer) { clearTimeout(_initBroadcastTimer); _initBroadcastTimer = null; }
    if (_rollAnimTimer) { clearTimeout(_rollAnimTimer); _rollAnimTimer = null; }
    if (_resultBannerTimer) { clearTimeout(_resultBannerTimer); _resultBannerTimer = null; }

    _lastPlayedMoveTime = 0;
    _lastHandledRollId = 0;

    // 모든 클라이언트(호스트, 게스트, 관전자)가 즉시 로컬 초기 상태를 생성하여 0ms에 렌더링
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
    if (_resultBannerTimer) { clearTimeout(_resultBannerTimer); _resultBannerTimer = null; }
    if (_yut3D) {
      _yut3D.destroy();
      _yut3D = null;
    }
    if (typeof P2P !== 'undefined') {
      P2P.offMessage(onMessage);
    }
    _container = null;
    _onResult  = null;
    _context   = null;
    _clientState = null;
    _hostState = null;
  }

  function rematch() {
    init(_container, _onResult, _context);
  }

  /* =====================================================================
     2. 4대 표준 경로 상태 머신 연산 엔진
     ===================================================================== */
  /**
   * 단일 보 전진 시 다음 노드 및 경로 상태 계산
   * @param {number|string} node 현재 노드
   * @param {string} route 현재 경로 ('OUTER', 'DIAG_5', 'DIAG_10', 'CENTER')
   * @param {boolean} isFirstStep 이번 이동의 첫 번째 걸음 여부 (모퉁이 꺾임 판정에 사용)
   * @returns {{ nextNode: number|string, nextRoute: string }}
   */
  function _stepForward(node, route, isFirstStep) {
    if (node === 'FINISH') return { nextNode: 'FINISH', nextRoute: route };

    // 0번(참먹이)에 이미 서 있던 말은 1보만 전진해도 즉시 완주 골인
    if (node === 0) return { nextNode: 'FINISH', nextRoute: 'OUTER' };

    // 코너 노드(5, 10, 22)에 정확히 서 있던 말이 '첫 걸음'을 뗄 때 지름길로 분기
    let r = route || 'OUTER';
    if (isFirstStep) {
      if (node === 5) r = 'DIAG_5';
      else if (node === 10) r = 'DIAG_10';
      else if (node === 22) r = 'CENTER';
    }

    if (r === 'OUTER') {
      if (node === 19) return { nextNode: 0, nextRoute: 'OUTER' }; // 19 -> 0 (참먹이 착지)
      return { nextNode: node + 1, nextRoute: 'OUTER' };
    }

    if (r === 'DIAG_5') {
      if (node === 5)  return { nextNode: 20, nextRoute: 'DIAG_5' };
      if (node === 20) return { nextNode: 21, nextRoute: 'DIAG_5' };
      if (node === 21) return { nextNode: 22, nextRoute: 'DIAG_5' }; // 중앙 방아 도착
      // 중앙(22)을 멈추지 않고 통과하여 지나갈 때는 23번(15번 모퉁이 방향)으로 직진
      if (node === 22) return { nextNode: 23, nextRoute: 'DIAG_5' };
      if (node === 23) return { nextNode: 24, nextRoute: 'DIAG_5' };
      if (node === 24) return { nextNode: 15, nextRoute: 'OUTER' };  // 15번에서 외곽으로 합류
      if (node === 15) return { nextNode: 16, nextRoute: 'OUTER' };
      if (node === 19) return { nextNode: 0, nextRoute: 'OUTER' };   // 0 (참먹이 착지)
      return { nextNode: node + 1, nextRoute: 'OUTER' };
    }

    if (r === 'DIAG_10') {
      if (node === 10) return { nextNode: 25, nextRoute: 'DIAG_10' };
      if (node === 25) return { nextNode: 26, nextRoute: 'DIAG_10' };
      if (node === 26) return { nextNode: 22, nextRoute: 'DIAG_10' }; // 중앙 방아 도착
      // 10번에서 온 대각선은 중앙(22) 통과 시 출구 지름길(27번) 방향으로 직진
      if (node === 22) return { nextNode: 27, nextRoute: 'CENTER' };
      if (node === 27) return { nextNode: 28, nextRoute: 'CENTER' };
      if (node === 28) return { nextNode: 0, nextRoute: 'OUTER' };    // 0 (참먹이 착지)
      return { nextNode: node + 1, nextRoute: 'OUTER' };
    }

    if (r === 'CENTER') {
      if (node === 22) return { nextNode: 27, nextRoute: 'CENTER' };
      if (node === 27) return { nextNode: 28, nextRoute: 'CENTER' };
      if (node === 28) return { nextNode: 0, nextRoute: 'OUTER' };    // 0 (참먹이 착지)
      return { nextNode: node + 1, nextRoute: 'OUTER' };
    }

    return { nextNode: node + 1, nextRoute: 'OUTER' };
  }

  function _calcDestination(currentNode, steps, currentRoute, hasMoved) {
    if (steps === -1) {
      if (currentNode === null || currentNode === 'FINISH') return 'INVALID';
      if (currentNode === 0 && !hasMoved) return 'INVALID';
      // 0번(참먹이)에 서 있는 말이 빽도 시 19번으로 후퇴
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

    // 대기실 말 출발
    if (currentNode === null) {
      if (steps === 5) return 5;
      return steps;
    }

    // 이미 0번(참먹이)에 서 있던 말은 1보 이상 전진 시 즉시 FINISH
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
      if (currentNode === 0) return 'OUTER';
      if (currentNode === 20) return 'OUTER';
      if (currentNode === 25) return 'OUTER';
      return currentRoute || 'OUTER';
    }

    if (currentNode === null) {
      if (steps === 5) return 'OUTER'; // 5번에 멈춤 (다음 출발 시 DIAG_5로 분기)
      return 'OUTER';
    }

    if (currentNode === 0) {
      return 'OUTER';
    }

    let node = currentNode;
    let route = currentRoute || 'OUTER';

    for (let s = 0; s < steps; s++) {
      if (node === 'FINISH') break;
      const stepRes = _stepForward(node, route, s === 0);
      node = stepRes.nextNode;
      route = stepRes.nextRoute;
    }

    // 이동 완료 후 도착한 노드 기준으로 안정적인 경로 결정
    if (node === 5 || node === 10 || node === 15 || node === 0 || (typeof node === 'number' && node >= 1 && node <= 19)) {
      return 'OUTER';
    }
    if (node === 22) {
      // 중앙 방구점에 멈춘 말은 다음 턴에 최단 경로(27번 방향)로 진행
      return 'CENTER';
    }
    if (node === 20 || node === 21 || node === 23 || node === 24) {
      return 'DIAG_5';
    }
    if (node === 25 || node === 26) {
      return 'DIAG_10';
    }
    if (node === 27 || node === 28) {
      return 'CENTER';
    }

    return route;
  }

  /* =====================================================================
     3. 호스트 상태 머신 & 릴레이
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
    if (typeof window !== 'undefined' && window.YutNori3D && typeof window.YutNori3D.rollFairYutOutcome === 'function') {
      return window.YutNori3D.rollFairYutOutcome(0.40);
    }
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
    const flatCount = sticks.filter(s => s === 0).length;
    let key = 'do';
    if (flatCount === 1) key = (sticks[0] === 0) ? 'backdo' : 'do';
    else if (flatCount === 2) key = 'gae';
    else if (flatCount === 3) key = 'geol';
    else if (flatCount === 4) key = 'yut';
    else key = 'mo';
    return { sticks, key, flatCount };
  }

  // 낙(판 밖 이탈) 판정: 파워가 높을수록 확률 상승 (80 초과부터). 결과 윷패와는 독립인 별도 CSPRNG 추첨
  function _rollNakSticks(power) {
    if (typeof window !== 'undefined' && window.YutNori3D && typeof window.YutNori3D.rollNakSticks === 'function') {
      return window.YutNori3D.rollNakSticks(power);
    }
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

    // 1. 암호학적 CSPRNG 난수 우선 결과 확정 (물리 조작·게이지 타이밍 치트 원천 차단)
    //    파워는 던지는 모션만 바꾸며, 낙(판 밖 이탈)만 파워에 따라 확률 결정
    const nakSticks = _rollNakSticks(power);
    const isNak = nakSticks.length > 0;
    const outcome = _rollFairYutOutcome();
    const sticks = outcome.sticks;
    const yutKey = isNak ? 'nak' : outcome.key;
    const yutDef = YUT_DEFINITIONS[yutKey];

    if (isNak) {
      // 낙: 이번 던지기는 무효. 이미 모아 둔 윷패는 그대로 유지하고 추가 던지기 기회는 소멸
      _hostState.rollCountLeft = 0;
      _hostState.bannerMessage = curPlayer.name + ': 낙! 윷가락이 판 밖으로 나갔습니다.';
    } else {
      _hostState.yutQueue.push(yutKey);

      if (yutDef.isBonus) {
        _hostState.rollCountLeft = 1;
        _hostState.bannerMessage = curPlayer.name + ': ' + yutDef.name + ' (한 번 더 던지세요!)';
      } else {
        _hostState.rollCountLeft = 0;
        _hostState.bannerMessage = curPlayer.name + ': ' + yutDef.name + ' (말을 선택하세요)';
      }
    }

    const throwerIdx = _hostState.currentTurnIdx;
    const rollId = Date.now() + Math.floor(Math.random() * 1000);
    let simPayload = null;
    if (_yut3D) {
      _isRollingAnim = true;
      simPayload = _yut3D.simulateThrow(sticks, power, _onThrowVisualFinished, nakSticks);
    }

    _hostState.lastRoll = {
      key: yutKey,
      name: yutDef.name,
      sticks: sticks,
      power: power,
      playerIdx: throwerIdx,
      rollId: rollId,
      nakSticks: nakSticks,
      throwFrames: simPayload ? simPayload.throwFrames : null,
      impactEvents: simPayload ? simPayload.impactEvents : null
    };

    if (_yut3D) {
      _lastHandledRollId = rollId;
    }

    if (isNak) {
      if (_hostState.yutQueue.length === 0) {
        _hostNextTurn(curPlayer.name + ': 낙! 턴이 넘어갑니다.');
      } else {
        _hostState.bannerMessage = curPlayer.name + ': 낙! 모아 둔 윷패로 말을 움직이세요.';
        _hostCheckAutoPassOrContinue(curPlayer);
      }
    } else {
      _hostCheckAutoPassOrContinue(curPlayer);
    }
    _hostBroadcastState();

    // 던지기 궤적(수십 KB)은 최초 1회 전송 후 상태에서 제거 (이후 상태 동기화 패킷 경량화)
    if (_hostState.lastRoll) {
      _hostState.lastRoll.throwFrames = null;
      _hostState.lastRoll.impactEvents = null;
    }
  }

  function _hostExecMovePiece(curPlayer, pieceId, yutIndex, targetDestNode) {
    if (yutIndex < 0 || yutIndex >= _hostState.yutQueue.length) return;

    const yutKey = _hostState.yutQueue[yutIndex];
    const yutDef = YUT_DEFINITIONS[yutKey];
    if (!yutDef) return;

    const piece = curPlayer.pieces.find(p => p.id === pieceId && !p.isFinished);
    if (!piece) return;

    const dest = _calcDestination(piece.node, yutDef.steps, piece.route, piece.hasMoved);
    if (dest === 'INVALID' || String(dest) !== String(targetDestNode)) {
      return;
    }

    _hostState.yutQueue.splice(yutIndex, 1);

    let moveEventType = 'MOVE';

    if (dest === 'FINISH') {
      moveEventType = 'GOAL';
      const oldNode = piece.node;
      const finishedStack = piece.stacked;
      piece.isFinished = true;
      piece.node = 'FINISH';
      
      curPlayer.pieces.forEach(otherP => {
        if (otherP.id !== piece.id && !otherP.isFinished && otherP.node === oldNode && otherP.stacked === 0) {
          otherP.isFinished = true;
          otherP.node = 'FINISH';
        }
      });

      curPlayer.finishedCount += finishedStack;
      _hostState.bannerMessage = curPlayer.name + ' 말 골인 (' + curPlayer.finishedCount + '/' + NUM_PIECES + ')';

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
          scoreText: (idx === 0) ? `${NUM_PIECES}마리 완주 (우승)` : `${p.finishedCount || 0}/${NUM_PIECES}마리 완주`
        }));

        _hostState.bannerMessage = curPlayer.name + ' 승리!';
        _hostBroadcastState();
        return;
      }
    } else {
      const oldNode = piece.node;
      const newRoute = _calcRouteAfterMove(oldNode, yutDef.steps, piece.route);
      piece.node = dest;
      piece.route = newRoute;
      piece.hasMoved = true;

      curPlayer.pieces.forEach(otherP => {
        if (otherP.id !== piece.id && !otherP.isFinished && otherP.node === oldNode && otherP.stacked === 0) {
          otherP.node = dest;
          otherP.route = newRoute;
          otherP.hasMoved = true;
        }
      });

      // 1. 잡기 검사
      let caughtEnemy = false;
      _hostState.players.forEach(otherPlayer => {
        if (String(otherPlayer.id) === String(curPlayer.id)) return;
        
        const enemyPiecesAtDest = otherPlayer.pieces.filter(ep => !ep.isFinished && ep.node === dest);
        if (enemyPiecesAtDest.length > 0) {
          caughtEnemy = true;
          enemyPiecesAtDest.forEach(ep => {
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
        // 🌟 윷(yut)이나 모(mo)로 잡았을 때는 추가 던지기 기회 없음 (도/개/걸/빽도로 잡았을 때만 +1 기회 부여)
        if (yutDef.isBonus) {
          _hostState.bannerMessage = curPlayer.name + '님이 ' + yutDef.name + '(으)로 말을 잡았습니다!';
        } else {
          _hostState.rollCountLeft = 1;
          _hostState.bannerMessage = curPlayer.name + '님이 말을 잡았습니다! (윷 1회 추가)';
        }
      }

      // 2. 업기 검사
      let hasStacked = false;
      curPlayer.pieces.forEach(myOtherPiece => {
        if (myOtherPiece.id !== piece.id && !myOtherPiece.isFinished && myOtherPiece.stacked > 0 && myOtherPiece.node === dest) {
          hasStacked = true;
          piece.stacked += myOtherPiece.stacked;
          myOtherPiece.stacked = 0;
          myOtherPiece.node = dest;
          _hostState.bannerMessage = curPlayer.name + ' 말 업기 (' + piece.stacked + '단)';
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
    _hostState.bannerMessage = reasonLog || (nextPlayer.name + ' 턴');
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

      for (let p of curPlayer.pieces) {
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
      _hostNextTurn('이동 가능한 말이 없습니다.');
    }
  }

  /* =====================================================================
     4. 클라이언트 동기화 & 메시지 수신
     ===================================================================== */
  function _safeYutAvatarIcon(icon) {
    if (window.ArcadeSanitize && window.ArcadeSanitize.avatarIcon) {
      return window.ArcadeSanitize.avatarIcon(icon, 'ga-avatar ga-av-dog');
    }
    const s = String(icon || '').trim();
    return /^(?:ga-avatar ga-av-[a-z0-9-]{1,24}|fa-(?:solid|regular) fa-[a-z0-9-]{1,24})$/.test(s) ? s : 'ga-avatar ga-av-dog';
  }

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

    // 🌟 윷을 던졌을 때(새로운 rollId 도착), 모든 참가자 화면에서 3D 물리 윷 던지기 & 착지 후 결과 공개 동기화
    if (state.lastRoll && state.lastRoll.rollId && state.lastRoll.rollId !== _lastHandledRollId) {
      _lastHandledRollId = state.lastRoll.rollId;
      if (_yut3D) {
        _isRollingAnim = true;
        _yut3D.playRemoteThrow(state.lastRoll.sticks, state.lastRoll.power || 50, state.lastRoll, _onThrowVisualFinished);
      } else if (!_isRollingAnim) {
        _trigger2DFallbackRollAnimation(state.lastRoll.power || 50);
      }
    } else if (!_isRollingAnim && _yut3D && state.lastRoll && Array.isArray(state.lastRoll.sticks)) {
      _yut3D.syncSticks(state.lastRoll.sticks);
    }

    if (typeof Sound !== 'undefined') {
      if (state.lastMoveEvent && state.lastMoveEvent.time && state.lastMoveEvent.time !== _lastPlayedMoveTime) {
        _lastPlayedMoveTime = state.lastMoveEvent.time;
        if (state.lastMoveEvent.type === 'CATCH') {
          if (Sound.playPieceCatch) Sound.playPieceCatch();
        } else if (state.lastMoveEvent.type === 'STACK') {
          if (Sound.playPieceStack) Sound.playPieceStack();
        } else if (state.lastMoveEvent.type === 'GOAL') {
          if (Sound.playPieceGoal) Sound.playPieceGoal();
        } else {
          if (Sound.playPieceMove) Sound.playPieceMove();
        }
      }
    }

    if (!_isRollingAnim && window.App && typeof window.App.updateInGameTurn === 'function') {
      window.App.updateInGameTurn(state.currentTurnIdx);
    }
    _renderGameUI();

    if (!_isRollingAnim && state.status === 'GAME_OVER' && state.winner && !_gameOverReported) {
      _gameOverReported = true;
      const me = _getRealMe();
      const iAmWinner = !!(me && (String(me.id) === String(state.winner.id)));
      if (typeof Sound !== 'undefined') {
        if (iAmWinner) Sound.playWin();
        else Sound.playLose();
      }
      if (typeof _onResult === 'function') {
        _onResult(iAmWinner, state.endReason || null, state.leaderboard || null);
      }
    }
  }

  function _isMe(playerObj) {
    if (!playerObj) return false;
    if (_context && _context.isSpectator && !_context.isDevMode) return false;

    // 1. 단독/로컬 테스트 환경 fallback
    if (!_localPlayers || _localPlayers.length <= 1) return true;

    const myId = String(_myId || (typeof P2P !== 'undefined' ? P2P.getMyId() : '') || '');
    const myNick = String(_myNickname || (_context && _context.myNickname) || '');

    // 2. ID 일치 검사
    if (myId && String(playerObj.id) === myId) return true;

    // 3. 호스트 여부 검사
    if (_isHost && playerObj.isHost) return true;

    // 4. 게스트 닉네임 일치 검사
    if (!_isHost && !playerObj.isHost) {
      if (myId && String(playerObj.id) === myId) return true;
      if (myNick && playerObj.name === myNick) return true;
    }

    return false;
  }

  function _getRealMe() {
    if (!_clientState || !_clientState.players) return null;
    return _clientState.players.find(p => _isMe(p)) || null;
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
    return _clientState.players.find(p => _isMe(p)) || null;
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
    } else {
      if (typeof P2P !== 'undefined') {
        P2P.send(payload);
      }
    }
  }

  /* =====================================================================
     5. 캐릭터 선선택 -> 이동 위치 클릭
     ===================================================================== */
  let _lastPieceSelectTime = 0;
  function _onPieceSelect(pieceId) {
    const now = Date.now();
    if (now - _lastPieceSelectTime < 350) return; // 🌟 모바일 터치 시 pointerdown -> click 연쇄 발생으로 즉시 놔지는 버그 완전 해결
    _lastPieceSelectTime = now;

    if (typeof Sound !== 'undefined' && Sound.playPieceSelect) Sound.playPieceSelect();
    if (_isRollingAnim || !_clientState) return;
    const curPlayer = _clientState.players[_clientState.currentTurnIdx];
    const isMyTurn = _isCurrentTurnPlayer(curPlayer);
    if (!isMyTurn || _clientState.rollCountLeft > 0 || _clientState.yutQueue.length === 0) return;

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

    const piece = myPlayerData.pieces.find(p => p.id === _selectedPieceId && !p.isFinished);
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

  let _lastDestClickTime = 0;
  function _onDestinationNodeClick(destItem) {
    const now = Date.now();
    if (now - _lastDestClickTime < 350) return;
    _lastDestClickTime = now;

    if (typeof Sound !== 'undefined' && Sound.playPieceMove) Sound.playPieceMove();
    if (!_clientState || _selectedPieceId === null || !destItem) return;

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
     6. UI 렌더링
     ===================================================================== */
  function _renderInitialLayout() {
    if (!_container) return;

    _container.innerHTML = [
      '<div class="yut-game-container">',
      '<div class="yut-header-bar game-hud-bar">',
      '  <div class="turn-indicator" id="yut-turn-indicator">',
      '    <span class="turn-label" id="yut-turn-label">',
      '      <i class="fa-solid fa-dice"></i>',
      '      <span id="yut-turn-text">턴 준비 중...</span>',
      '    </span>',
      '  </div>',
      '  <div class="game-hud-group">',
      '    <span class="game-hud-pill is-accent"><i class="fa-solid fa-flag-checkered"></i> 말 4개 선착 완주</span>',
      '  </div>',
      '</div>',
      '',
      '  <div class="yut-main-layout">',
      '    <!-- 1. 전통 원목 윷놀이 보드판 & 대기 말/윷패 보관함 -->',
      '    <div class="yut-board-wrapper">',
      '      <div class="yut-board-surface" id="yut-board-surface">',
      '        <svg class="yut-board-svg" viewBox="0 0 100 100" preserveAspectRatio="none">',
      '          <!-- 은은한 전통 문양 배경 워터마크 -->',
      '          <g class="yut-board-watermark" aria-hidden="true">',
      '            <circle cx="50" cy="50" r="34" />',
      '            <circle cx="50" cy="50" r="24" />',
      '            <circle cx="50" cy="50" r="14" />',
      '          </g>',
      '          <!-- 전통 윷판 굵은 검정 외곽 바깥길 + 대각선 지름길 (단순·깔끔 구성) -->',
      '          <rect x="12" y="12" width="76" height="76" class="yut-grid-main-track" />',
      '          <line x1="88" y1="12" x2="12" y2="88" class="yut-grid-diag-track" />',
      '          <line x1="12" y1="12" x2="88" y2="88" class="yut-grid-diag-track" />',
      '        </svg>',
      '        <div class="yut-nodes-layer" id="yut-nodes-layer"></div>',
      '        <div class="yut-pieces-layer" id="yut-pieces-layer"></div>',
      '        <div class="yut-finish-target" id="yut-finish-target" style="display:none;">',
      '          <button type="button" class="btn btn-primary yut-finish-btn" id="btn-finish-goal"><i class="fa-solid fa-flag-checkered"></i> <span>골인!</span></button>',
      '        </div>',
      '      </div>',
      '      ',
      '      <!-- 하단 2단 보관함: 좌측 대기 말 (1/2) + 우측 윷패 보관함 (1/2) -->',
      '      <div class="yut-bottom-tray-row">',
      '        <div class="yut-waiting-section" id="yut-waiting-section">',
      '          <div class="yut-waiting-header">',
      '            <span class="yut-wh-title"><i class="fa-solid fa-chess-pawn"></i> 대기 말</span>',
      '          </div>',
      '          <div class="yut-waiting-list" id="yut-waiting-list"></div>',
      '        </div>',
      '        <div class="yut-queue-section" id="yut-queue-section">',
      '          <div class="yut-queue-header">',
      '            <span class="yut-qh-title"><i class="fa-solid fa-coins"></i> 윷패 보관함</span>',
      '          </div>',
      '          <div class="yut-queue-tokens-container">',
      '            <div class="yut-queue-tokens-bar" id="yut-queue-tokens-bar"></div>',
      '          </div>',
      '        </div>',
      '      </div>',
      '    </div>',
      '',
      '    <!-- 2. 컨트롤 패널 (리얼 3D 윷가락 멍석 무대 & 던지기) -->',
      '    <div class="yut-control-panel card">',
      '      <div class="yut-mat-arena" id="yut-mat-arena">',
      '        <canvas class="yut-3d-canvas" id="yut-3d-canvas"></canvas>',
      '        <div class="yut-sticks-fallback-row">',
      '          <div class="yut-stick-item" id="stick-0"><div class="stick-wood-body"><span class="stick-x-pattern">✕</span><span class="stick-x-pattern">✕</span><span class="stick-x-pattern">✕</span></div></div>',
      '          <div class="yut-stick-item" id="stick-1"><div class="stick-wood-body"><span class="stick-x-pattern">✕</span><span class="stick-x-pattern">✕</span><span class="stick-x-pattern">✕</span></div></div>',
      '          <div class="yut-stick-item" id="stick-2"><div class="stick-wood-body"><span class="stick-x-pattern">✕</span><span class="stick-x-pattern">✕</span><span class="stick-x-pattern">✕</span></div></div>',
      '          <div class="yut-stick-item" id="stick-3"><div class="stick-wood-body"><span class="stick-x-pattern">✕</span><span class="stick-x-pattern">✕</span><span class="stick-x-pattern">✕</span></div></div>',
      '        </div>',
      '        <div class="yut-3d-result-pill hidden" id="yut-3d-result-pill"></div>',
      '      </div>',
      '',
      '      <div class="yut-throw-control-area">',
      '        <div class="yut-gauge-track">',
      '          <div class="yut-gauge-fill" id="yut-gauge-fill"></div>',
      '        </div>',
      '        <button type="button" class="btn btn-primary btn-lg yut-power-btn disabled" id="btn-yut-power" disabled>',
      '          <i class="fa-solid fa-dice"></i>',
      '          <span id="yut-btn-main-text">윷 던지기</span>',
      '        </button>',
      '      </div>',
      '    </div>',
      '  </div>',
      '</div>'
    ].join('\n');

    const nodesLayer = document.getElementById('yut-nodes-layer');
    if (nodesLayer) {
      nodesLayer.innerHTML = '';
      Object.keys(BOARD_NODES).forEach(nodeKey => {
        const n = BOARD_NODES[nodeKey];
        const nodeEl = document.createElement('div');
        nodeEl.className = 'yut-board-node' + 
          (n.isCorner ? ' corner-node' : '') + 
          (n.isCenter ? ' center-node' : '') + 
          (n.isStart ? ' start-node' : '');
        nodeEl.id = 'yut-node-' + nodeKey;
        nodeEl.style.left = n.x + '%';
        nodeEl.style.top = n.y + '%';
        if (n.isCenter) {
          nodeEl.innerHTML = [
            '<svg class="yut-taegeuk-svg" viewBox="0 0 100 100" aria-hidden="true">',
            '  <circle cx="50" cy="50" r="50" fill="#1646c4" />',
            '  <path d="M 0,50 A 50,50 0 0,1 100,50 A 25,25 0 0,0 50,50 A 25,25 0 0,1 0,50 Z" fill="#e12d2d" />',
            '</svg>'
          ].join('');
        }
        nodesLayer.appendChild(nodeEl);
      });
    }

    _bindGaugeButtonEvents();
  }

  function _initYut3DStage() {
    if (_yut3D) {
      _yut3D.destroy();
      _yut3D = null;
    }
    const canvas = document.getElementById('yut-3d-canvas');
    const arena = document.getElementById('yut-mat-arena');
    if (canvas && typeof window !== 'undefined' && window.YutNori3D) {
      _yut3D = window.YutNori3D.createStage(canvas);
    }
    if (_yut3D && arena) {
      arena.classList.add('is-3d-active');
    } else if (arena) {
      arena.classList.remove('is-3d-active');
    }
  }

  function _show3DResultPill(lastRoll) {
    if (!lastRoll || !lastRoll.key) return;
    const pill = document.getElementById('yut-3d-result-pill');
    if (!pill) return;
    const def = YUT_DEFINITIONS[lastRoll.key] || {};
    pill.textContent = lastRoll.name;
    pill.style.borderColor = def.color || '#111111';
    pill.style.color = def.color || '#111111';
    pill.style.backgroundColor = def.bg || '#ffffff';
    pill.className = 'yut-3d-result-pill' + (def.isBonus ? ' is-bonus' : '');
    if (_resultBannerTimer) clearTimeout(_resultBannerTimer);
    _resultBannerTimer = setTimeout(() => {
      _resultBannerTimer = null;
      const p = document.getElementById('yut-3d-result-pill');
      if (p) p.classList.add('fade-out');
      setTimeout(() => {
        const p2 = document.getElementById('yut-3d-result-pill');
        if (p2) p2.className = 'yut-3d-result-pill hidden';
      }, 280);
    }, 950);
  }

  function _onThrowVisualFinished() {
    _isRollingAnim = false;
    if (_clientState) {
      if (_clientState.lastRoll && typeof Sound !== 'undefined' && Sound.playYutResult) {
        Sound.playYutResult(_clientState.lastRoll.key);
      }
      if (_clientState.lastRoll) {
        _show3DResultPill(_clientState.lastRoll);
      }
      if (window.App && typeof window.App.updateInGameTurn === 'function') {
        window.App.updateInGameTurn(_clientState.currentTurnIdx);
      }
      _renderGameUI();
      if (_clientState.status === 'GAME_OVER' && _clientState.winner && !_gameOverReported) {
        _gameOverReported = true;
        const me = _getRealMe();
        const iAmWinner = !!(me && (String(me.id) === String(_clientState.winner.id)));
        if (typeof Sound !== 'undefined') {
          if (iAmWinner) Sound.playWin();
          else Sound.playLose();
        }
        if (typeof _onResult === 'function') {
          _onResult(iAmWinner, null, _clientState.leaderboard || null);
        }
      }
    }
  }

  function _bindGaugeButtonEvents() {
    const btn = document.getElementById('btn-yut-power');
    if (!btn) return;

    const startCharge = (e) => {
      if (e && e.button !== undefined && e.button !== 0) return;
      if (_isChargingGauge || _isRollingAnim || !_clientState) return;

      const curPlayer = _clientState.players[_clientState.currentTurnIdx];
      const isMyTurn = _isCurrentTurnPlayer(curPlayer);
      const canRoll = isMyTurn && _clientState.rollCountLeft > 0 && _clientState.status === 'PLAYING';
      if (!canRoll) return;

      if (e && e.cancelable) e.preventDefault();
      _startGaugeCharge();
    };

    const releaseCharge = () => {
      if (!_isChargingGauge) return;

      const finalPower = _stopGaugeCharge();
      if (_yut3D) {
        _yut3D.setCharging(false);
      }
      const pill = document.getElementById('yut-3d-result-pill');
      if (pill) pill.className = 'yut-3d-result-pill hidden';

      if (!_yut3D) {
        _trigger2DFallbackRollAnimation(finalPower);
      }
      _sendAction('ROLL_YUT', { power: finalPower });
    };

    _cleanupGlobalListeners();
    _yutReleaseHandler = releaseCharge;

    btn.addEventListener('pointerdown', startCharge);
    window.addEventListener('pointerup', releaseCharge);
    window.addEventListener('pointercancel', releaseCharge);
  }

  function _startGaugeCharge() {
    _isChargingGauge = true;
    _gaugeValue = 12;
    _gaugeDirection = 1;

    const fillEl = document.getElementById('yut-gauge-fill');
    if (_yut3D) _yut3D.setCharging(true, _gaugeValue);

    const stepGauge = () => {
      if (!_isChargingGauge) return;

      _gaugeValue += _gaugeDirection * 1.15;
      if (_gaugeValue >= 100) {
        _gaugeValue = 100;
        _gaugeDirection = -1;
      } else if (_gaugeValue <= 5) {
        _gaugeValue = 5;
        _gaugeDirection = 1;
      }

      if (_yut3D) _yut3D.setCharging(true, _gaugeValue);

      if (fillEl) {
        fillEl.style.width = _gaugeValue + '%';
        if (_gaugeValue > 80) {
          fillEl.style.backgroundColor = '#e53e3e';
        } else if (_gaugeValue > 40) {
          fillEl.style.backgroundColor = '#dd6b20';
        } else {
          fillEl.style.backgroundColor = '#38a169';
        }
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
    const finalPower = Math.round(_gaugeValue) || 50;
    const fillEl = document.getElementById('yut-gauge-fill');
    if (fillEl) fillEl.style.width = '0%';
    if (_yut3D) _yut3D.setCharging(false, finalPower);
    return finalPower;
  }

  function _trigger2DFallbackRollAnimation(power) {
    _isRollingAnim = true;
    for (let i = 0; i < 4; i++) {
      const stick = document.getElementById('stick-' + i);
      if (stick) {
        stick.className = 'yut-stick-item rolling-3d stick-anim-' + i;
      }
    }
    if (typeof Sound !== 'undefined' && Sound.playYutThrow) {
      Sound.playYutThrow();
    }
    if (_rollAnimTimer) clearTimeout(_rollAnimTimer);
    _rollAnimTimer = setTimeout(() => {
      _rollAnimTimer = null;
      _onThrowVisualFinished();
    }, 750);
  }

  function _renderGameUI() {
    if (!_clientState || !_container) return;

    const state = _clientState;
    const curPlayer = state.players[state.currentTurnIdx];
    if (!curPlayer) return;
    const isMyTurn = _isCurrentTurnPlayer(curPlayer);
    const myPlayerData = _getMyPlayerData() || curPlayer;

    // 1. 턴 인디케이터 (던지기 애니메이션 중에는 던진 플레이어를 유지해 결과 사전 스포일러 방지)
    const isDev = !!(_context && _context.isDevMode);
    const displayTurnPlayer = (_isRollingAnim && state.lastRoll && typeof state.lastRoll.playerIdx === 'number' && state.players[state.lastRoll.playerIdx])
      ? state.players[state.lastRoll.playerIdx]
      : curPlayer;
    const isDisplayTurnMine = _isCurrentTurnPlayer(displayTurnPlayer);
    const turnLabelEl = document.getElementById('yut-turn-label');
    const turnTextEl  = document.getElementById('yut-turn-text');
    if (turnLabelEl) {
      turnLabelEl.className = 'turn-label ' + (isDisplayTurnMine ? 'my-turn' : 'opp-turn');
    }
    if (turnTextEl) {
      if (isDev) {
        turnTextEl.textContent = _isMe(displayTurnPlayer)
          ? `내 턴 (${displayTurnPlayer.name})`
          : `${displayTurnPlayer.name} 턴 (조작)`;
      } else {
        turnTextEl.textContent = isDisplayTurnMine ? '내 턴' : (displayTurnPlayer.name + ' 턴');
      }
    }

    // 🌟 인게임 프로필 카드의 단일 완주 말 개수 (0/4) 실시간 동기화 (중복 생성 방지)
    if (state && Array.isArray(state.players)) {
      state.players.forEach((p, idx) => {
        const itemEl = document.getElementById('gsp-item-' + idx) ||
                       Array.from(document.querySelectorAll('.gsp-item')).find(el =>
                         el.getAttribute('data-player-id') === String(p.id) || el.getAttribute('data-id') === String(p.id)
                       );
        if (itemEl) {
          let scoreBadge = itemEl.querySelector('.yut-gsp-finished-badge');
          if (!scoreBadge) {
            scoreBadge = document.createElement('span');
            scoreBadge.className = 'yut-gsp-finished-badge';
            const tagEl = itemEl.querySelector('.gsp-tag') || itemEl.querySelector('.gsp-info') || itemEl.querySelector('.gsp-meta') || itemEl;
            tagEl.appendChild(scoreBadge);
          }
          const finCount = p.finishedCount || 0;
          scoreBadge.innerHTML = `<i class="fa-solid fa-flag-checkered"></i> ${finCount}/${NUM_PIECES}`;
        }
      });
    }

    // 4. 던지기 버튼 및 안내 텍스트 제어
    const powerBtn = document.getElementById('btn-yut-power');
    const btnMainText = document.getElementById('yut-btn-main-text');
    const panelGuideEl = document.getElementById('yut-panel-guide');
    const canRoll = !_isRollingAnim && isMyTurn && state.rollCountLeft > 0 && state.status === 'PLAYING';

    if (panelGuideEl) {
      if (_isRollingAnim) {
        panelGuideEl.textContent = '윷가락이 날아가는 중...';
      } else if (canRoll) {
        panelGuideEl.textContent = '버튼 또는 스페이스바를 눌러 윷을 던지세요';
      } else if (isMyTurn && state.yutQueue.length > 0) {
        panelGuideEl.textContent = '움직일 말을 클릭한 후 목적지(붉은 칸)를 누르세요';
      } else {
        panelGuideEl.textContent = curPlayer.name + '님의 차례 진행 중...';
      }
    }

    if (powerBtn && btnMainText) {
      powerBtn.disabled = !canRoll;
      powerBtn.className = 'btn btn-primary btn-lg yut-power-btn ' + (canRoll ? '' : 'disabled');
      if (_isRollingAnim) {
        btnMainText.textContent = '윷 던지는 중...';
      } else if (canRoll) {
        btnMainText.textContent = '윷 던지기';
      } else if (isMyTurn && state.yutQueue.length > 0) {
        btnMainText.textContent = '말을 선택하세요';
      } else {
        btnMainText.textContent = isMyTurn ? '윷 던지기' : (curPlayer.name + ' 차례');
      }
    }

    // 5. 윷가락 4개 상태 반영 (2D 폴백)
    if (state.lastRoll && Array.isArray(state.lastRoll.sticks) && !_isRollingAnim) {
      const nakList = Array.isArray(state.lastRoll.nakSticks) ? state.lastRoll.nakSticks : [];
      state.lastRoll.sticks.forEach((isRound, i) => {
        const stick = document.getElementById('stick-' + i);
        if (stick) {
          const isFlat = (isRound === 0);
          const isBackDo = (i === 0 && state.lastRoll.key === 'backdo' && isFlat);
          const isNakStick = nakList.includes(i);
          stick.className = 'yut-stick-item ' + (isFlat ? 'is-flat' : 'is-round') + (isBackDo ? ' is-backdo' : '') + (isNakStick ? ' is-nak' : '');
        }
      });
    }

    // 6. 원형 윷패 토큰 렌더링 (3D 착지 애니메이션 중에는 아직 던진 패 미노출 -> 착지 후 공개)
    const tokensBarEl = document.getElementById('yut-queue-tokens-bar');
    if (tokensBarEl) {
      tokensBarEl.innerHTML = '';
      const lastIsNak = !!(state.lastRoll && state.lastRoll.key === 'nak');
      const displayQueue = (_isRollingAnim && !lastIsNak) ? state.yutQueue.slice(0, Math.max(0, state.yutQueue.length - 1)) : state.yutQueue;
      const qCount = displayQueue.length;
      const densityCls = qCount >= 7 ? ' is-dense-xs' : (qCount >= 5 ? ' is-dense-sm' : (qCount >= 4 ? ' is-dense-md' : ''));
      tokensBarEl.className = 'yut-queue-tokens-bar' + densityCls;
      if (tokensBarEl.style && typeof tokensBarEl.style.setProperty === 'function') {
        tokensBarEl.style.setProperty('--yut-count', String(Math.max(1, qCount)));
      }
      if (qCount > 0) {
        displayQueue.forEach((yKey) => {
          const yDef = YUT_DEFINITIONS[yKey];
          if (!yDef) return;

          const coinEl = document.createElement('div');
          coinEl.className = 'yut-token-coin' + (yDef.isBonus ? ' is-bonus' : '');
          coinEl.style.borderColor = yDef.color;
          coinEl.style.backgroundColor = yDef.bg;
          coinEl.style.color = yDef.color;
          coinEl.textContent = yDef.name;
          coinEl.title = yDef.name + (yDef.isBonus ? ' (보너스)' : '');
          tokensBarEl.appendChild(coinEl);
        });
      } else {
        tokensBarEl.innerHTML = '<span class="yut-queue-empty-tip"><i class="fa-solid fa-coins"></i> 던진 윷패 보관</span>';
      }
    }

    // 7. 대기실 말 (🌟 숫자가 아닌 플레이어 프로필 동물 아이콘 렌더링)
    const waitingTitleEl = document.querySelector('#yut-waiting-section .yut-wh-title');
    if (waitingTitleEl) {
      waitingTitleEl.innerHTML = isDev
        ? `<i class="fa-solid fa-chess-pawn"></i> ${_escapeHtml(curPlayer.name)} 대기 말`
        : '<i class="fa-solid fa-chess-pawn"></i> 대기 말';
    }
    const waitingListEl = document.getElementById('yut-waiting-list');
    if (waitingListEl) {
      waitingListEl.innerHTML = '';
      if (myPlayerData && Array.isArray(myPlayerData.pieces)) {
        const unplacedPieces = myPlayerData.pieces.filter(p => p.node === null && !p.isFinished);

        if (unplacedPieces.length === 0) {
          waitingListEl.innerHTML = '<span class="yut-waiting-empty"><i class="fa-solid fa-circle-check"></i> 모든 말이 판 위에 출전했습니다</span>';
        } else {
          const avatarIcon = _safeYutAvatarIcon(myPlayerData.avatarIcon);
          unplacedPieces.forEach(p => {
            const pEl = document.createElement('div');
            const isSelected = (_selectedPieceId === p.id);
            const canSelect = !_isRollingAnim && isMyTurn && state.rollCountLeft === 0 && state.yutQueue.length > 0;

            pEl.className = 'yut-waiting-token' + 
              (isSelected ? ' selected' : '') + 
              (canSelect ? ' selectable' : '');
            pEl.style.backgroundColor = (myPlayerData.theme && myPlayerData.theme.color) ? myPlayerData.theme.color : '#3182ce';
            pEl.innerHTML = '<i class="' + avatarIcon + '"></i>';

            if (canSelect) {
              pEl.addEventListener('click', (e) => {
                e.stopPropagation();
                _onPieceSelect(p.id);
              });
            }
            waitingListEl.appendChild(pEl);
          });
        }
      }
    }

    // 8. 보드판 렌더링
    _renderBoard(state, isMyTurn);
  }

  function _renderBoard(state, isMyTurn) {
    const piecesLayer = document.getElementById('yut-pieces-layer');
    const finishTarget = document.getElementById('yut-finish-target');
    if (!piecesLayer) return;
    piecesLayer.innerHTML = '';

    // 모든 노드 하이라이트 초기화
    Object.keys(BOARD_NODES).forEach(nk => {
      const nodeEl = document.getElementById('yut-node-' + nk);
      if (nodeEl) {
        nodeEl.className = nodeEl.className.replace(/ dest-highlight/g, '');
        nodeEl.onpointerdown = null;
        nodeEl.onclick = null;
        nodeEl.removeAttribute('data-yut-label');
      }
    });

    if (finishTarget) finishTarget.style.display = 'none';

    // 선택된 말의 목적지 노드 하이라이트 & 터치 바인딩
    if (_selectedPieceId !== null && _validDestinations.length > 0) {
      let hasFinish = false;
      let finishItem = null;

      _validDestinations.forEach(destItem => {
        if (destItem.destNode === 'FINISH') {
          hasFinish = true;
          finishItem = destItem;
        } else {
          const nodeEl = document.getElementById('yut-node-' + destItem.destNode);
          if (nodeEl) {
            if (!nodeEl.className.includes('dest-highlight')) {
              nodeEl.className += ' dest-highlight';
            }
            nodeEl.setAttribute('data-yut-label', destItem.yutName);

            nodeEl.onclick = (e) => {
              e.stopPropagation();
              _onDestinationNodeClick(destItem);
            };
          }
        }
      });

      if (hasFinish && finishTarget) {
        finishTarget.style.display = 'flex';
        const finishBtn = document.getElementById('btn-finish-goal');
        if (finishBtn) {
          const handleFinishTrigger = (e) => {
            e.preventDefault();
            e.stopPropagation();
            _onDestinationNodeClick(finishItem);
          };
          finishBtn.onpointerdown = handleFinishTrigger;
          finishBtn.onclick = handleFinishTrigger;
        }
      }
    }

    // 🌟 보드 위 말 렌더링 (숫자가 아닌 플레이어 프로필 동물 아이콘 렌더링)
    const curTurnPlayer = state.players[state.currentTurnIdx];
    state.players.forEach(p => {
      const avatarIcon = _safeYutAvatarIcon(p.avatarIcon);
      p.pieces.forEach(piece => {
        if (piece.node !== null && piece.node !== 'FINISH' && piece.stacked > 0) {
          const coords = BOARD_NODES[piece.node];
          if (!coords) return;

          const isMine = (_context && _context.isDevMode)
            ? (curTurnPlayer && String(curTurnPlayer.id) === String(p.id))
            : _isMe(p);
          const isSelected = isMine && (_selectedPieceId === piece.id);
          const canSelect = !_isRollingAnim && isMine && isMyTurn && state.rollCountLeft === 0 && state.yutQueue.length > 0;
          const destMatch = (_selectedPieceId !== null && !_isRollingAnim && isMyTurn)
            ? _validDestinations.find(d => d.destNode === piece.node)
            : null;

          const pEl = document.createElement('div');
          pEl.className = 'yut-board-piece' + 
            (isSelected ? ' selected' : '') + 
            (destMatch ? ' dest-target-piece' : (canSelect ? ' selectable' : ''));
          pEl.style.left = coords.x + '%';
          pEl.style.top = coords.y + '%';
          pEl.style.backgroundColor = p.theme ? p.theme.color : '#3182ce';

          pEl.innerHTML = 
            '<i class="' + avatarIcon + ' ybp-animal-icon"></i>' +
            (piece.stacked > 1 ? ('<span class="ybp-stack-badge">' + piece.stacked + '</span>') : '');

          if (destMatch) {
            pEl.addEventListener('click', (e) => {
              e.stopPropagation();
              _onDestinationNodeClick(destMatch);
            });
          } else if (canSelect) {
            pEl.addEventListener('click', (e) => {
              e.stopPropagation();
              _onPieceSelect(piece.id);
            });
          }

          piecesLayer.appendChild(pEl);
        }
      });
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

  function _escapeHtml(str) {
    if (!str) return '';
    return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  /* ── 인게임 탈주 처리 ── */
  function removePlayer(playerId) {
    const isHostUser = _isHost || (typeof P2P !== 'undefined' && P2P.isHost());

    // 호스트: 상태 머신에서 제거 (앞 순번 퇴장 시 currentTurnIdx 보정, 차례 퇴장 시 턴 초기화)
    if (isHostUser && _hostState && Array.isArray(_hostState.players)) {
      const idx = _hostState.players.findIndex(p => String(p.id) === String(playerId));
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
          _hostState.bannerMessage = `${nextP ? nextP.name : '다음 플레이어'}님의 턴입니다!`;
        }
        _hostBroadcastState();
      }
      return;
    }

    // 클라이언트: 로컬 표시용 목록에서도 동일 규칙으로 제거 (호스트 퇴장 포함)
    if (_clientState && Array.isArray(_clientState.players)) {
      const cidx = _clientState.players.findIndex(p => String(p.id) === String(playerId));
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
          _gameOverReported = true;
          const me = _getRealMe();
          const iAmWinner = !!(me && String(me.id) === String(_clientState.winner.id));
          _renderGameUI();
          if (typeof _onResult === 'function') {
            _onResult(iAmWinner, _clientState.endReason, _clientState.leaderboard || null);
          }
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
      : st.players.find(pl => String(pl.id) === String(idxOrId));
    return p ? (p.finishedCount || 0) : 0;
  }

  return {
    init,
    destroy,
    rematch,
    onMessage,
    sendSnapshotTo,
    removePlayer,
    getPlayerFinishedCount
  };
})();
