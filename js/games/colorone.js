/**
 * colorone.js - 가치아케이드 컬러원 (Color One — 표준 108장 카드 게임)
 * 2~6인 실시간 P2P 멀티플레이 & 스마트 AI 봇
 * - 정통 108장 구성: 4색(빨강/노랑/초록/파랑) × 25장(0 1장, 1~9 각 2장, 스킵/리버스/+2 각 2장) + 와일드 4장 + 와일드+4 4장
 * - 2인전 리버스=스킵 규칙, 드로우 후 즉시 사용 가능 카드 플레이/패스, 와일드 +4(+4 드로우 & 스킵),
 *   "원!" 선언 & 미선언(+2 벌칙) 잡기, 덱 소진 시 자동 리셔플 등 정통 기본 룰
 * - PC · 모바일(<= 640px) 넓은 카드 트레이 & 좌우 드래그 슬라이드 최적화
 */
const ColorOneGame = (() => {
  'use strict';

  const COLORS = ['red', 'yellow', 'green', 'blue'];
  const COLOR_NAMES = {
    red: '빨강',
    yellow: '노랑',
    green: '초록',
    blue: '파랑',
    wild: '와일드'
  };
  const COLOR_ORDER = { red: 0, yellow: 1, green: 2, blue: 3, wild: 4 };
  const TURN_SECONDS = 25;
  const INITIAL_HAND_SIZE = 7;

  let _container = null;
  let _onResult = null;
  let _context = null;
  let _myId = 'host';
  let _isHost = false;

  let _state = {
    players: [],            // { id, name, isBot, hand: [cardId], unoSafe: false, eliminated: false }
    deck: [],               // 남은 뽑기 더미
    discardPile: [],        // 버림 더미 (마지막 요소가 top)
    allCardsMap: {},        // cardId -> { id, color, kind, value, label, points }
    activeColor: 'red',
    direction: 1,           // 1: 시계, -1: 반시계
    currentTurnIdx: 0,
    phase: 'play',          // 'play' | 'drawn_playable' | 'choose_start_color' | 'gameover'
    drawStack: 0,           // +2 / +4 누적 스택 장수 (하우스룰)
    drawnCardId: null,      // 'drawn_playable'에서 방금 뽑은 카드
    winnerId: null,
    finalScores: null,
    lastActionMsg: '',
    eventSeq: 0,
    lastEvent: null,        // { seq, type, actorId, cardId, value, color, count, stackCount, drawnIds, dangerId, caughtId, winnerId }
    turnTimerSeq: 0,
    turnRemainingSec: TURN_SECONDS
  };

  let _turnTimer = null;
  let _botTimer = null;
  let _endTimer = null;
  let _endResultScheduled = false;
  let _turnChimeTimer = null;
  let _sfxTimeoutIds = [];
  let _turnTimeLeft = TURN_SECONDS;
  let _turnDeadlineMs = 0;
  let _lastSyncedTimerSeq = -1;
  let _lastWarnSec = -1;
  let _playedEventSeq = 0;
  let _lastReportedTurnId = null;
  let _lastNotifiedTurnKey = '';
  let _pendingActionLock = false;

  // UI 로컬 상태 (색상 모달 & 가운데 기준 Cover-Flow 드래그 슬라이드)
  let _pendingWildCardId = null;
  let _handDragged = false;
  let _lastHandDragMs = 0;
  let _dragInertiaRaf = 0;
  let _snapRaf = 0;
  let _scrollSnapTimer = null;
  let _centerCardIdx = 0;
  let _hasInitCentered = false;
  let _cleanupDragListeners = null;
  let _resizeObserver = null;
  let _resizeTimer = null;
  let _isDevMode = false;
  let _lastViewedHandPlayerId = null;
  let _botUnoCatchTimer = null;

  function _bumpTurnTimerFields(sec = TURN_SECONDS) {
    _state.turnTimerSeq = (_state.turnTimerSeq || 0) + 1;
    _state.turnRemainingSec = sec;
  }

  /* ═══════════════════════════════════════════════════════════════════
     1. 108장 카드 생성 및 규칙 헬퍼
     ═══════════════════════════════════════════════════════════════════ */
  function _buildDeck() {
    const map = {};
    const deck = [];
    let seq = 0;

    const addCard = (color, kind, value, label, points) => {
      const id = `c_${seq++}_${color}_${value}`;
      map[id] = { id, color, kind, value, label, points };
      deck.push(id);
    };

    COLORS.forEach(color => {
      // 숫자 0 (각 색 1장)
      addCard(color, 'number', 0, '0', 0);
      // 숫자 1~9 (각 색 2장)
      for (let n = 1; n <= 9; n++) {
        addCard(color, 'number', n, String(n), n);
        addCard(color, 'number', n, String(n), n);
      }
      // 액션 카드: 스킵, 리버스, +2 (각 색 2장, 각 20점)
      for (let copy = 0; copy < 2; copy++) {
        addCard(color, 'action', 'skip', '⊘', 20);
        addCard(color, 'action', 'reverse', '⇄', 20);
        addCard(color, 'action', 'draw2', '+2', 20);
      }
    });

    // 와일드 4장 + 와일드 +4 4장 (각 50점)
    for (let i = 0; i < 4; i++) {
      addCard('wild', 'wild', 'wild', '★', 50);
      addCard('wild', 'wild4', 'wild4', '+4', 50);
    }

    return { map, deck };
  }

  function _shuffle(arr) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  }

  function _alivePlayers() {
    return _state.players.filter(p => !p.eliminated);
  }

  function _nextAliveIdx(fromIdx, steps = 1, dirOverride = null) {
    const len = _state.players.length;
    if (len === 0) return 0;
    const dir = dirOverride !== null ? dirOverride : _state.direction;
    let cur = ((fromIdx % len) + len) % len;
    let remaining = Math.max(1, steps);
    let safety = 0;
    while (remaining > 0 && safety < len * 4) {
      cur = (cur + dir + len) % len;
      if (!_state.players[cur].eliminated) {
        remaining--;
      }
      safety++;
    }
    return cur;
  }

  function _getTopDiscard() {
    const pile = _state.discardPile;
    if (!pile || pile.length === 0) return null;
    return _state.allCardsMap[pile[pile.length - 1]] || null;
  }

  function _canPlayCard(cardId) {
    const card = _state.allCardsMap[cardId];
    const top = _getTopDiscard();
    if (!card || !top) return false;
    if ((_state.drawStack || 0) > 0) {
      if (card.value === 'wild4') return true;
      if (card.value === 'draw2') {
        return top.value === 'draw2' || card.color === _state.activeColor;
      }
      return false;
    }
    if (card.color === 'wild') return true;
    if (card.color === _state.activeColor) return true;
    if (top.kind !== 'wild' && top.kind !== 'wild4' && card.value === top.value) return true;
    return false;
  }

  function _replenishDeckIfNeeded() {
    if (_state.deck.length > 0) return;
    if (_state.discardPile.length <= 1) return;
    const topId = _state.discardPile.pop();
    const recycled = _state.discardPile.splice(0, _state.discardPile.length);
    _shuffle(recycled);
    _state.deck.push(...recycled);
    _state.discardPile = [topId];
  }

  function _drawCards(count) {
    const drawn = [];
    for (let i = 0; i < count; i++) {
      _replenishDeckIfNeeded();
      if (_state.deck.length === 0) break;
      drawn.push(_state.deck.pop());
    }
    return drawn;
  }

  function _sortHandIds(handIds) {
    const map = _state.allCardsMap;
    return [...handIds].sort((a, b) => {
      const ca = map[a];
      const cb = map[b];
      if (!ca || !cb) return 0;
      const oA = COLOR_ORDER[ca.color] ?? 9;
      const oB = COLOR_ORDER[cb.color] ?? 9;
      if (oA !== oB) return oA - oB;
      const rank = (c) => {
        if (c.kind === 'number') return c.value;
        if (c.value === 'skip') return 10;
        if (c.value === 'reverse') return 11;
        if (c.value === 'draw2') return 12;
        if (c.value === 'wild') return 13;
        return 14;
      };
      return rank(ca) - rank(cb);
    });
  }

  /* ═══════════════════════════════════════════════════════════════════
     2. 초기화 / 생명주기
     ═══════════════════════════════════════════════════════════════════ */
  function _toggleMobileLayoutClass(active) {
    if (typeof document === 'undefined' || !document.querySelector) return;
    const layout = document.querySelector('.game-main-layout');
    if (layout && layout.classList) {
      layout.classList.toggle('colorone-layout-mode', !!active);
    }
  }

  function init(container, onResult, context) {
    _container = container;
    _onResult = onResult;
    _context = context || {};
    _myId = String(_context.myId || 'host');
    _isDevMode = !!_context.isDevMode;
    _isHost = _isDevMode || !!_context.isHost || (typeof P2P !== 'undefined' && typeof P2P.isHost === 'function' && P2P.isHost());
    _lastViewedHandPlayerId = null;
    clearTimeout(_botUnoCatchTimer);
    _botUnoCatchTimer = null;

    if (typeof P2P !== 'undefined' && typeof P2P.onMessage === 'function') {
      P2P.offMessage(_onP2PMessage);
      P2P.onMessage(_onP2PMessage);
    }

    _pendingActionLock = false;
    _pendingWildCardId = null;
    _handDragged = false;
    _lastHandDragMs = 0;
    _centerCardIdx = 0;
    _hasInitCentered = false;
    _playedEventSeq = 0;
    _lastReportedTurnId = null;
    _lastNotifiedTurnKey = '';
    _lastSyncedTimerSeq = -1;
    _lastWarnSec = -1;
    clearTimeout(_endTimer);
    clearTimeout(_turnChimeTimer);
    _endResultScheduled = false;
    _sfxTimeoutIds.forEach(id => clearTimeout(id));
    _sfxTimeoutIds = [];

    _toggleMobileLayoutClass(true);
    _renderShell();

    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.removeEventListener('resize', _onWindowResize);
      window.addEventListener('resize', _onWindowResize);
    }

    if (_isHost) {
      _setupInitialDeal();
    }
  }

  function destroy() {
    clearInterval(_turnTimer);
    clearTimeout(_botTimer);
    clearTimeout(_botUnoCatchTimer);
    _botUnoCatchTimer = null;
    clearTimeout(_endTimer);
    _endResultScheduled = false;
    clearTimeout(_turnChimeTimer);
    _sfxTimeoutIds.forEach(id => clearTimeout(id));
    _sfxTimeoutIds = [];
    clearTimeout(_resizeTimer);
    clearTimeout(_scrollSnapTimer);
    if (_dragInertiaRaf && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(_dragInertiaRaf);
      _dragInertiaRaf = 0;
    }
    if (_snapRaf && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(_snapRaf);
      _snapRaf = 0;
    }
    if (typeof _cleanupDragListeners === 'function') {
      try { _cleanupDragListeners(); } catch (_) {}
      _cleanupDragListeners = null;
    }
    if (_resizeObserver) {
      try { _resizeObserver.disconnect(); } catch (_) {}
      _resizeObserver = null;
    }
    if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
      window.removeEventListener('resize', _onWindowResize);
    }
    if (typeof P2P !== 'undefined' && typeof P2P.offMessage === 'function') {
      P2P.offMessage(_onP2PMessage);
    }
    _toggleMobileLayoutClass(false);
    _pendingWildCardId = null;
    _handDragged = false;
    _lastHandDragMs = 0;
    _pendingActionLock = false;
    _lastReportedTurnId = null;
    _lastNotifiedTurnKey = '';
    _lastSyncedTimerSeq = -1;
    if (_container) {
      _container.innerHTML = '';
      _container = null;
    }
  }

  function _setupInitialDeal() {
    const rawPlayers = (_context.players && _context.players.length > 0)
      ? _context.players.slice(0, 6)
      : [{ id: _myId, name: _context.myNickname || '나', isBot: false }];

    const { map, deck } = _buildDeck();
    _shuffle(deck);

    const players = rawPlayers.map(p => {
      const dealt = deck.splice(0, INITIAL_HAND_SIZE);
      return {
        id: String(p.id),
        name: p.name || '플레이어',
        isBot: _isDevMode ? false : !!p.isBot,
        avatarIcon: p.avatarIcon || 'ga-avatar ga-av-dog',
        avatarColor: p.avatarColor || '#38a169',
        profileCard: p.profileCard || 'default',
        avatarFrame: p.avatarFrame || 'default',
        hand: _sortHandIds(dealt),
        unoSafe: false,
        eliminated: false
      };
    });

    // 첫 오픈 카드 뽑기: 정통 룰에 따라 wild4가 나오면 덱에 도로 섞어 넣고 다시 뽑음
    let firstId = deck.pop();
    let safety = 0;
    while (map[firstId] && map[firstId].value === 'wild4' && safety < 20) {
      deck.unshift(firstId);
      _shuffle(deck);
      firstId = deck.pop();
      safety++;
    }
    const firstCard = map[firstId];

    _state = {
      players,
      deck,
      discardPile: [firstId],
      allCardsMap: map,
      activeColor: firstCard.color === 'wild' ? COLORS[0] : firstCard.color,
      direction: 1,
      currentTurnIdx: 0,
      phase: 'play',
      drawStack: 0,
      drawnCardId: null,
      winnerId: null,
      finalScores: null,
      lastActionMsg: '',
      eventSeq: 1,
      lastEvent: { seq: 1, type: 'deal', actorId: players[0].id },
      turnTimerSeq: 1,
      turnRemainingSec: TURN_SECONDS
    };

    // 첫 카드 특수효과 정통 처리
    if (firstCard.color === 'wild') {
      _state.phase = 'choose_start_color';
    } else if (firstCard.value === 'skip') {
      _state.currentTurnIdx = _nextAliveIdx(0, 1);
    } else if (firstCard.value === 'reverse') {
      _state.direction = -1;
      if (_alivePlayers().length === 2) {
        _state.currentTurnIdx = _nextAliveIdx(0, 1);
      } else {
        _state.currentTurnIdx = _nextAliveIdx(0, 1, -1);
      }
    } else if (firstCard.value === 'draw2') {
      const drawn = _drawCards(2);
      players[0].hand.push(...drawn);
      players[0].unoSafe = false;
      _state.currentTurnIdx = _nextAliveIdx(0, 1);
    }

    _bumpTurnTimerFields(TURN_SECONDS);
    _syncAndRender();
    _startTurnTimer(TURN_SECONDS);
  }

  /* ═══════════════════════════════════════════════════════════════════
     3. 호스트 권위 액션 처리
     ═══════════════════════════════════════════════════════════════════ */
  function _getMyPlayer() {
    if (_isDevMode) {
      return _state.players[_state.currentTurnIdx] || _state.players.find(p => String(p.id) === _myId) || null;
    }
    return _state.players.find(p => String(p.id) === _myId) || null;
  }

  function _isMyTurn() {
    const cur = _state.players[_state.currentTurnIdx];
    return _state.phase !== 'gameover' && !!cur && (_isDevMode || String(cur.id) === _myId);
  }

  function _handleAction(payload, actorId) {
    if (!_isHost || !payload || _state.phase === 'gameover') return;
    const actor = String(actorId || '');
    const actorIdx = _state.players.findIndex(p => String(p.id) === actor && !p.eliminated);
    if (actorIdx === -1) return;
    const actorPlayer = _state.players[actorIdx];
    const curPlayer = _state.players[_state.currentTurnIdx];
    const act = payload.action;

    // 1. "원!" 선언 (누구나 자신의 패가 1장이거나 2장일 때 선제 선언 가능)
    if (act === 'call_uno') {
      if (actorPlayer.hand.length <= 2 && actorPlayer.hand.length >= 1 && !actorPlayer.unoSafe) {
        actorPlayer.unoSafe = true;
        _state.eventSeq++;
        _state.lastEvent = { seq: _state.eventSeq, type: 'uno_call', actorId: actorPlayer.id };
        _syncAndRender();
      }
      return;
    }

    // 2. "원 미선언 잡기! (+2)" — 다른 플레이어가 손패 1장인데 unoSafe가 아닌 대상을 적발!
    if (act === 'catch_uno') {
      const targetId = String(payload.targetId || '');
      const target = _state.players.find(p => String(p.id) === targetId && !p.eliminated);
      if (!target || String(target.id) === actor) return;
      if (target.hand.length === 1 && !target.unoSafe) {
        const penalty = _drawCards(2);
        target.hand.push(...penalty);
        target.unoSafe = false;
        _state.eventSeq++;
        _state.lastEvent = { seq: _state.eventSeq, type: 'uno_catch', actorId: actorPlayer.id, caughtId: target.id, count: penalty.length, drawnIds: penalty };
        _syncAndRender();
      }
      return;
    }

    // 이하 액션은 현재 턴 플레이어만 가능
    if (!curPlayer || String(curPlayer.id) !== actor) return;

    // 3. 시작 와일드 카드 색상 선택
    if (act === 'choose_start_color' && _state.phase === 'choose_start_color') {
      const col = COLORS.includes(payload.color) ? payload.color : COLORS[0];
      _state.activeColor = col;
      _state.phase = 'play';
      _state.eventSeq++;
      _state.lastEvent = { seq: _state.eventSeq, type: 'color', actorId: curPlayer.id, color: col };
      _bumpTurnTimerFields(TURN_SECONDS);
      _syncAndRender();
      _startTurnTimer(TURN_SECONDS);
      return;
    }

    // 4. 손패 정렬 (플레이어 개인 정렬 편의 기능)
    if (act === 'sort_hand') {
      actorPlayer.hand = _sortHandIds(actorPlayer.hand);
      _syncAndRender();
      return;
    }

    // 5. 누적 스택(+2/+4) 받기 OR 일반 덱 뽑기
    if ((act === 'accept_stack' || act === 'draw') && _state.phase === 'play' && (_state.drawStack || 0) > 0) {
      clearInterval(_turnTimer);
      clearTimeout(_botTimer);
      const stackNeed = _state.drawStack;
      const penalty = _drawCards(stackNeed);
      curPlayer.hand.push(...penalty);
      curPlayer.unoSafe = false;
      _state.drawStack = 0;
      _state.eventSeq++;
      _state.lastEvent = { seq: _state.eventSeq, type: 'draw_penalty', actorId: curPlayer.id, count: penalty.length, drawnIds: penalty };
      _advanceTurnFrom(_state.currentTurnIdx, 1);
      return;
    }

    // 6. 일반 덱에서 1장 뽑기
    if (act === 'draw' && _state.phase === 'play') {
      clearInterval(_turnTimer);
      clearTimeout(_botTimer);
      const drawn = _drawCards(1);
      if (drawn.length === 0) {
        _state.eventSeq++;
        _state.lastEvent = { seq: _state.eventSeq, type: 'pass', actorId: curPlayer.id };
        _advanceTurnFrom(_state.currentTurnIdx, 1);
        return;
      }

      const cardId = drawn[0];
      curPlayer.hand.push(cardId);
      curPlayer.unoSafe = false;

      if (_canPlayCard(cardId)) {
        // 뽑은 카드가 즉시 낼 수 있으면 '즉시 내기 / 넘기기' 선택 기회 부여!
        _state.phase = 'drawn_playable';
        _state.drawnCardId = cardId;
        _state.eventSeq++;
        _state.lastEvent = { seq: _state.eventSeq, type: 'draw', actorId: curPlayer.id, count: 1, drawnIds: [cardId] };
        _bumpTurnTimerFields(TURN_SECONDS);
        _syncAndRender();
        _startTurnTimer(TURN_SECONDS);
      } else {
        _state.eventSeq++;
        _state.lastEvent = { seq: _state.eventSeq, type: 'draw', actorId: curPlayer.id, count: 1, drawnIds: [cardId] };
        _advanceTurnFrom(_state.currentTurnIdx, 1);
      }
      return;
    }

    // 7. 뽑은 카드 안 내고 패스
    if (act === 'pass_drawn' && _state.phase === 'drawn_playable') {
      clearInterval(_turnTimer);
      clearTimeout(_botTimer);
      _state.drawnCardId = null;
      _state.eventSeq++;
      _state.lastEvent = { seq: _state.eventSeq, type: 'pass', actorId: curPlayer.id };
      _advanceTurnFrom(_state.currentTurnIdx, 1);
      return;
    }

    // 8. 카드 내기 ('play' 또는 'drawn_playable' 상태에서 방금 뽑은 카드)
    if (act === 'play_card' && (_state.phase === 'play' || _state.phase === 'drawn_playable')) {
      const cardId = String(payload.cardId || '');
      if (_state.phase === 'drawn_playable' && cardId !== _state.drawnCardId) return;
      const cardPos = curPlayer.hand.indexOf(cardId);
      if (cardPos === -1) return;
      if (!_canPlayCard(cardId)) return;

      const card = _state.allCardsMap[cardId];
      if ((card.kind === 'wild' || card.kind === 'wild4') && !COLORS.includes(payload.chosenColor)) {
        return;
      }

      clearInterval(_turnTimer);
      clearTimeout(_botTimer);

      curPlayer.hand.splice(cardPos, 1);
      _state.discardPile.push(cardId);
      _state.drawnCardId = null;

      if (curPlayer.hand.length !== 1) {
        curPlayer.unoSafe = false;
      }

      // 0장 달성 -> 누적 스택 및 마지막 +2/+4까지 다음 피해자에게 부과 후 승리!
      if (curPlayer.hand.length === 0) {
        let totalEndDraw = _state.drawStack || 0;
        if (card.value === 'draw2') totalEndDraw += 2;
        else if (card.value === 'wild4') totalEndDraw += 4;
        if (totalEndDraw > 0) {
          const vicIdx = _nextAliveIdx(_state.currentTurnIdx, 1);
          const victim = _state.players[vicIdx];
          if (victim) {
            const extra = _drawCards(totalEndDraw);
            victim.hand.push(...extra);
          }
          _state.drawStack = 0;
        }
        _state.activeColor = card.color === 'wild' ? payload.chosenColor : card.color;
        _finishGame(curPlayer, cardId);
        return;
      }

      const dangerId = (curPlayer.hand.length === 1 && !curPlayer.unoSafe) ? curPlayer.id : null;

      // 하우스룰: +2 또는 +4 내면 drawStack 누적 후 다음 턴으로!
      if (card.kind === 'number') {
        _state.activeColor = card.color;
        _state.eventSeq++;
        _state.lastEvent = { seq: _state.eventSeq, type: 'play', actorId: curPlayer.id, cardId, value: card.value, dangerId };
        _advanceTurnFrom(_state.currentTurnIdx, 1);
      } else if (card.value === 'skip') {
        _state.activeColor = card.color;
        _state.eventSeq++;
        _state.lastEvent = { seq: _state.eventSeq, type: 'play', actorId: curPlayer.id, cardId, value: card.value, dangerId };
        _advanceTurnFrom(_state.currentTurnIdx, 2);
      } else if (card.value === 'reverse') {
        _state.activeColor = card.color;
        _state.direction *= -1;
        _state.eventSeq++;
        _state.lastEvent = { seq: _state.eventSeq, type: 'play', actorId: curPlayer.id, cardId, value: card.value, dangerId };
        _advanceTurnFrom(_state.currentTurnIdx, _alivePlayers().length === 2 ? 2 : 1);
      } else if (card.value === 'draw2') {
        _state.activeColor = card.color;
        _state.drawStack = (_state.drawStack || 0) + 2;
        _state.eventSeq++;
        _state.lastEvent = { seq: _state.eventSeq, type: 'play', actorId: curPlayer.id, cardId, value: card.value, stackCount: _state.drawStack, dangerId };
        _advanceTurnFrom(_state.currentTurnIdx, 1);
      } else if (card.value === 'wild') {
        _state.activeColor = payload.chosenColor;
        _state.eventSeq++;
        _state.lastEvent = { seq: _state.eventSeq, type: 'play', actorId: curPlayer.id, cardId, value: card.value, color: payload.chosenColor, dangerId };
        _advanceTurnFrom(_state.currentTurnIdx, 1);
      } else if (card.value === 'wild4') {
        _state.activeColor = payload.chosenColor;
        _state.drawStack = (_state.drawStack || 0) + 4;
        _state.eventSeq++;
        _state.lastEvent = { seq: _state.eventSeq, type: 'play', actorId: curPlayer.id, cardId, value: card.value, color: payload.chosenColor, stackCount: _state.drawStack, dangerId };
        _advanceTurnFrom(_state.currentTurnIdx, 1);
      }
    }
  }

  function _advanceTurnFrom(fromIdx, steps = 1) {
    _closeColorModal();
    _state.drawnCardId = null;
    _state.phase = 'play';
    _state.currentTurnIdx = _nextAliveIdx(fromIdx, steps);
    _bumpTurnTimerFields(TURN_SECONDS);
    _syncAndRender();
    _startTurnTimer(TURN_SECONDS);
  }

  function _finishGame(winner, finalCardId = null, delayMs) {
    clearInterval(_turnTimer);
    clearTimeout(_botTimer);
    _state.phase = 'gameover';
    _state.turnRemainingSec = 0;
    _state.drawnCardId = null;
    _state.winnerId = winner ? winner.id : null;

    const scoreRows = _state.players.map(p => {
      const penaltyPts = p.hand.reduce((sum, cid) => sum + ((_state.allCardsMap[cid] && _state.allCardsMap[cid].points) || 0), 0);
      return {
        id: p.id,
        name: p.name,
        cardCount: p.hand.length,
        score: penaltyPts,
        eliminated: !!p.eliminated,
        isWinner: winner ? String(p.id) === String(winner.id) : false
      };
    });
    scoreRows.sort((a, b) => (a.isWinner ? -1 : b.isWinner ? 1 : a.score - b.score || a.cardCount - b.cardCount));
    _state.finalScores = scoreRows;

    _state.lastActionMsg = '';
    _state.eventSeq++;
    _state.lastEvent = { seq: _state.eventSeq, type: 'gameover', winnerId: _state.winnerId, cardId: finalCardId };

    const iWon = winner && String(winner.id) === _myId;
    _syncAndRender();
    _scheduleGameOverCallback(!!iWon, delayMs);
  }

  function _scheduleGameOverCallback(iWonOverride, delayMs) {
    if (_endResultScheduled || !_onResult) return;
    _endResultScheduled = true;
    const iWon = (typeof iWonOverride === 'boolean')
      ? iWonOverride
      : (_state.winnerId && String(_state.winnerId) === _myId);
    clearTimeout(_endTimer);
    _endTimer = setTimeout(() => {
      if (_onResult) _onResult(!!iWon);
    }, typeof delayMs === 'number' ? delayMs : 2600);
  }

  /* ═══════════════════════════════════════════════════════════════════
     4. 턴 타이머 & 스마트 AI 봇 (최대 6인 지원)
     ═══════════════════════════════════════════════════════════════════ */
  function _startTurnTimer(initialSec = TURN_SECONDS) {
    clearInterval(_turnTimer);
    clearTimeout(_botTimer);
    clearTimeout(_botUnoCatchTimer);
    _botUnoCatchTimer = null;
    if (_state.phase === 'gameover') return;

    const curPlayer = _state.players[_state.currentTurnIdx];
    if (!curPlayer || curPlayer.eliminated) return;

    const startSec = Math.max(0, Math.round(initialSec));
    _turnTimeLeft = startSec;
    _turnDeadlineMs = Date.now() + startSec * 1000;
    _lastSyncedTimerSeq = typeof _state.turnTimerSeq === 'number' ? _state.turnTimerSeq : _state.eventSeq;
    _lastWarnSec = -1;
    _updateTurnHud();

    // 호스트: 다른 봇이 "원!" 미선언 플레이어를 가끔 잡아내도록 스마트 반응
    if (_isHost && !_isDevMode) {
      _scheduleBotUnoCatchCheck();
    }

    if (!_isDevMode && curPlayer.isBot && _isHost) {
      const thinkDelay = 800 + Math.random() * 800;
      _botTimer = setTimeout(() => _executeBotTurn(curPlayer), thinkDelay);
    }

    _turnTimer = setInterval(() => {
      if (_state.phase === 'gameover') {
        clearInterval(_turnTimer);
        return;
      }
      const remMs = Math.max(0, _turnDeadlineMs - Date.now());
      const sec = Math.ceil(remMs / 1000);
      if (sec !== _turnTimeLeft) {
        _turnTimeLeft = sec;
        if (_turnTimeLeft > 0 && _turnTimeLeft <= 10 && _turnTimeLeft !== _lastWarnSec) {
          _lastWarnSec = _turnTimeLeft;
          if (window.Sound && typeof Sound.playTimerUrgent === 'function') {
            Sound.playTimerUrgent(_turnTimeLeft);
          }
        }
      }
      _updateTurnHud(remMs);

      if (remMs <= 0) {
        clearInterval(_turnTimer);
        if (_isHost) {
          _onTurnTimeout(curPlayer);
        }
      }
    }, 100);
  }

  function _onTurnTimeout(curPlayer) {
    if (!_isHost || _state.phase === 'gameover' || !curPlayer) return;
    _closeColorModal();
    if (_state.phase === 'choose_start_color') {
      _handleAction({ action: 'choose_start_color', color: _pickDominantColor(curPlayer.hand) }, curPlayer.id);
    } else if (_state.phase === 'drawn_playable') {
      _handleAction({ action: 'pass_drawn' }, curPlayer.id);
    } else if ((_state.drawStack || 0) > 0) {
      _handleAction({ action: 'accept_stack' }, curPlayer.id);
    } else {
      const drawn = _drawCards(1);
      if (drawn.length > 0) {
        curPlayer.hand.push(drawn[0]);
        curPlayer.unoSafe = false;
      }
      _state.eventSeq++;
      _state.lastEvent = { seq: _state.eventSeq, type: 'draw', actorId: curPlayer.id, count: drawn.length, drawnIds: drawn };
      _advanceTurnFrom(_state.currentTurnIdx, 1);
    }
  }

  function _scheduleBotUnoCatchCheck() {
    if (_isDevMode) return;
    const bots = _state.players.filter(p => p.isBot && !p.eliminated);
    if (bots.length === 0) return;
    const vulnerable = _state.players.find(p => !p.eliminated && p.hand.length === 1 && !p.unoSafe);
    if (!vulnerable) return;
    const catcher = bots.find(b => String(b.id) !== String(vulnerable.id));
    if (!catcher) return;
    // 봇도 인간 플레이어에게 반격 기회를 주면서 일정 시간 후(1.4~2.2초) 적발
    clearTimeout(_botUnoCatchTimer);
    _botUnoCatchTimer = setTimeout(() => {
      _botUnoCatchTimer = null;
      if (_state.phase !== 'gameover' && vulnerable.hand.length === 1 && !vulnerable.unoSafe) {
        _handleAction({ action: 'catch_uno', targetId: vulnerable.id }, catcher.id);
      }
    }, 1450);
  }

  function _pickDominantColor(handIds) {
    const counts = { red: 0, yellow: 0, green: 0, blue: 0 };
    (handIds || []).forEach(id => {
      const c = _state.allCardsMap[id];
      if (c && counts[c.color] !== undefined) counts[c.color]++;
    });
    let best = COLORS[0];
    let max = -1;
    COLORS.forEach(c => {
      if (counts[c] > max) {
        max = counts[c];
        best = c;
      }
    });
    return best;
  }

  function _executeBotTurn(bot) {
    if (!_isHost || _state.phase === 'gameover' || !bot || bot.eliminated) return;
    const cur = _state.players[_state.currentTurnIdx];
    if (!cur || String(cur.id) !== String(bot.id)) return;

    if (_state.phase === 'choose_start_color') {
      _handleAction({ action: 'choose_start_color', color: _pickDominantColor(bot.hand) }, bot.id);
      return;
    }

    if (_state.phase === 'drawn_playable' && _state.drawnCardId) {
      const cMeta = _state.allCardsMap[_state.drawnCardId];
      const chosenColor = (cMeta && (cMeta.kind === 'wild' || cMeta.kind === 'wild4'))
        ? _pickDominantColor(bot.hand)
        : undefined;
      if (bot.hand.length === 2) {
        _handleAction({ action: 'call_uno' }, bot.id);
      }
      _handleAction({ action: 'play_card', cardId: _state.drawnCardId, chosenColor }, bot.id);
      return;
    }

    // 낼 수 있는 카드 목록 분석 (누적 스택 방어 포함)
    const playable = bot.hand.filter(id => _canPlayCard(id));
    if (playable.length === 0) {
      if ((_state.drawStack || 0) > 0) {
        _handleAction({ action: 'accept_stack' }, bot.id);
      } else {
        _handleAction({ action: 'draw' }, bot.id);
      }
      return;
    }

    // 다음 플레이어 카드 수가 적으면 공격 카드(+2, 스킵, +4) 우선, 평상시 고득점 일반/액션 카드 우선
    const nextP = _state.players[_nextAliveIdx(_state.currentTurnIdx, 1)];
    const threatLow = nextP && nextP.hand.length <= 2;
    const scored = playable.map(id => {
      const c = _state.allCardsMap[id];
      let score = c.points;
      if (c.kind === 'wild4') {
        score = threatLow ? 70 : 12;
      } else if (c.kind === 'wild') {
        score = 18;
      } else if (threatLow && (c.value === 'draw2' || c.value === 'skip' || c.value === 'reverse')) {
        score += 32;
      }
      return { id, card: c, score };
    }).sort((a, b) => b.score - a.score);

    const pick = scored[0];
    // 2장 남았을 때 72% 확률로 미리 "원!" 선언 (28%는 깜빡해서 유저가 잡을 기회 제공)
    if (bot.hand.length === 2 && Math.random() < 0.72) {
      _handleAction({ action: 'call_uno' }, bot.id);
    }

    const chosenColor = (pick.card.kind === 'wild' || pick.card.kind === 'wild4')
      ? _pickDominantColor(bot.hand.filter(x => x !== pick.id))
      : undefined;

    _handleAction({ action: 'play_card', cardId: pick.id, chosenColor }, bot.id);
  }

  /* ═══════════════════════════════════════════════════════════════════
     5. UI 렌더링 (PC + 모바일 최대 6인 최적화)
     ═══════════════════════════════════════════════════════════════════ */
  function _renderShell() {
    if (!_container) return;

    _container.innerHTML = `
      <div class="colorone-wrap">
        <!-- 상단 통일 HUD 바 -->
        <div class="colorone-hud-bar game-hud-bar has-top-timer" id="co-hud-bar">
          <div class="game-top-timer-track" aria-hidden="true">
            <div class="game-top-timer-fill" id="co-timer-fill"></div>
          </div>
          <div class="turn-indicator" id="co-turn-indicator">
            <span class="turn-label" id="co-turn-label">
              <i class="fa-solid fa-swatchbook"></i>
              <span id="co-turn-text">준비 중...</span>
            </span>
          </div>
          <div class="game-hud-group">
            <span class="game-hud-pill is-neutral" id="co-deck-pill">덱 0</span>
            <span class="game-hud-pill is-accent" id="co-dir-pill" title="진행 방향"><i class="fa-solid fa-rotate-right" aria-hidden="true"></i></span>
            <button type="button" class="btn-hud-action" id="btn-co-rules">
              <i class="fa-solid fa-book-open"></i> <span>규칙</span>
            </button>
          </div>
        </div>

        <!-- 메인 게임 테이블 -->
        <div class="colorone-board card" id="co-board">
          <!-- 최대 5명 상대방 시트 영역 (2~6인 자동 컴팩트 그리드) -->
          <div class="co-opponents-grid" id="co-opponents-grid"></div>

          <!-- 중앙 테이블 (활성 색상 배지 + 뽑기 더미 + 버림 더미 + 액션 바) -->
          <div class="co-center-felt" id="co-center-felt">
            <div class="co-table-status" id="co-table-status">
              <span class="co-active-color-pill" id="co-active-color-pill">빨강</span>
              <span class="co-stack-badge hidden" id="co-stack-badge">+0</span>
            </div>

            <div class="co-piles-stage">
              <button type="button" class="co-draw-pile" id="btn-co-draw" title="카드 뽑기">
                <div class="co-card-back-stack">
                  <div class="co-card-back">
                    <span class="co-back-oval">COLOR<br/>ONE</span>
                  </div>
                </div>
              </button>

              <div class="co-discard-slot" id="co-discard-slot"></div>
            </div>

            <div class="co-action-bar" id="co-action-bar"></div>
          </div>

          <!-- 게임 종료 점수 요약 바 -->
          <div class="co-gameover-bar hidden" id="co-gameover-bar"></div>

          <!-- 내 손패 영역 -->
          <div class="co-my-hand-card" id="co-my-hand-card">
            <div class="co-hand-header">
              <span class="co-hand-title">
                <i class="fa-solid fa-hand-sparkles"></i>
                <span><span id="co-hand-owner-label">내 카드</span> (<strong id="co-my-count">0</strong>장)</span>
                <span class="co-uno-safe-tag hidden" id="co-my-uno-tag">원! 완료</span>
              </span>
              <div class="co-hand-tools">
                <button type="button" class="co-tool-btn" id="btn-co-sort" title="색상·숫자순 정렬">
                  <i class="fa-solid fa-arrow-down-short-wide"></i> <span>정렬</span>
                </button>
              </div>
            </div>
            <div class="co-hand-scroll" id="co-hand-scroll">
              <div class="co-hand-row" id="co-hand-row"></div>
            </div>
          </div>
        </div>

        <!-- 와일드 색상 선택 모달 -->
        <div class="co-modal hidden" id="co-color-modal">
          <div class="co-modal-card card">
            <div class="co-modal-head">
              <span id="co-color-modal-title">색상 선택</span>
              <button type="button" class="btn-icon sm" id="btn-close-co-color"><i class="fa-solid fa-xmark"></i></button>
            </div>
            <div class="co-color-grid">
              <button type="button" class="co-color-choice is-red" data-color="red">빨강</button>
              <button type="button" class="co-color-choice is-yellow" data-color="yellow">노랑</button>
              <button type="button" class="co-color-choice is-green" data-color="green">초록</button>
              <button type="button" class="co-color-choice is-blue" data-color="blue">파랑</button>
            </div>
          </div>
        </div>

        <!-- 규칙 안내 모달 -->
        <div class="co-modal hidden" id="co-rules-modal">
          <div class="co-modal-card card co-rules-card">
            <div class="co-modal-head">
              <span><i class="fa-solid fa-swatchbook" style="color:var(--green);"></i> 컬러원 (2~6인) 규칙</span>
              <button type="button" class="btn-icon sm" id="btn-close-co-rules"><i class="fa-solid fa-xmark"></i></button>
            </div>
            <div class="co-rules-body">
              <p><strong>1. 기본 룰 (108장)</strong>: 중앙 카드와 <strong>색상</strong> 또는 <strong>숫자/기호</strong>가 같거나 <strong>와일드</strong> 카드를 내어 손패 0장을 가장 먼저 달성하면 승리!</p>
              <p><strong>2. 액션 카드</strong>: <strong>⊘ 스킵</strong>(다음 1명 건너뜀), <strong>⇄ 리버스</strong>(진행 방향 반전 · 2인전은 스킵), <strong>+2</strong>(다음 사람에게 +2 누적).</p>
              <p><strong>3. +2 / +4 누적 스택 (하우스룰)</strong>: <strong>+2</strong>나 <strong>와일드 +4</strong>를 받으면 같은 +2(색 일치 또는 +2 위)나 +4를 이어 내어 벌칙 장수를 누적할 수 있습니다. 낼 수 없으면 누적된 카드를 모두 뽑습니다.</p>
              <p><strong>4. 뽑은 카드 바로 내기</strong>: 낼 카드가 없어 1장을 뽑았는데 그 카드가 바로 낼 수 있는 카드면 즉시 내거나 넘길 수 있습니다.</p>
              <p><strong>5. "원!" 선언 & 잡기</strong>: 남은 카드가 <strong>2장 → 1장</strong>이 될 때 <strong>원! 외치기</strong>를 눌러야 합니다. 선언하지 않은 플레이어는 다른 사람이 <strong>잡았다! (+2)</strong>로 벌칙을 줄 수 있습니다.</p>
            </div>
          </div>
        </div>
      </div>
    `;

    const drawBtn = document.getElementById('btn-co-draw');
    if (drawBtn) {
      drawBtn.addEventListener('click', () => {
        if (!_isMyTurn() || _pendingActionLock || _state.phase !== 'play') return;
        if (window.Sound && typeof Sound.playCardSelect === 'function') Sound.playCardSelect();
        else if (window.Sound && typeof Sound.playTileDraw === 'function') Sound.playTileDraw();
        _dispatchAction({ action: (_state.drawStack || 0) > 0 ? 'accept_stack' : 'draw' });
      });
    }

    const sortBtn = document.getElementById('btn-co-sort');
    if (sortBtn) {
      sortBtn.addEventListener('click', () => {
        const me = _getMyPlayer();
        if (!me || me.hand.length <= 1) return;
        if (window.Sound && typeof Sound.playCardSort === 'function') Sound.playCardSort();
        else if (window.Sound && typeof Sound.playTileSort === 'function') Sound.playTileSort();
        const handRowEl = document.getElementById('co-hand-row');
        _triggerClassAnim(handRowEl, 'is-anim-sort');
        if (_isHost) {
          _dispatchAction({ action: 'sort_hand' });
        } else {
          me.hand = _sortHandIds(me.hand);
          _renderHand();
          _dispatchAction({ action: 'sort_hand' });
        }
      });
    }

    const colorModal = document.getElementById('co-color-modal');
    const closeColor = document.getElementById('btn-close-co-color');
    if (colorModal) {
      colorModal.querySelectorAll('.co-color-choice').forEach(btn => {
        btn.addEventListener('click', () => {
          const chosenColor = btn.dataset.color;
          if (!COLORS.includes(chosenColor) || _pendingActionLock) return;
          if (window.Sound && typeof Sound.playColorPick === 'function') Sound.playColorPick(chosenColor);
          else if (window.Sound && typeof Sound.playPop === 'function') Sound.playPop();

          if (_state.phase === 'choose_start_color' && _isMyTurn()) {
            _closeColorModal();
            _dispatchAction({ action: 'choose_start_color', color: chosenColor });
          } else if (_pendingWildCardId) {
            const cardId = _pendingWildCardId;
            _closeColorModal();
            _dispatchAction({ action: 'play_card', cardId, chosenColor });
          }
        });
      });
      colorModal.addEventListener('click', (e) => {
        if (e.target === colorModal && _state.phase !== 'choose_start_color') {
          _closeColorModal();
        }
      });
    }
    if (closeColor) {
      closeColor.addEventListener('click', () => {
        if (_state.phase === 'choose_start_color') return;
        if (window.Sound && typeof Sound.playClick === 'function') Sound.playClick();
        _closeColorModal();
      });
    }

    const rulesBtn = document.getElementById('btn-co-rules');
    const rulesModal = document.getElementById('co-rules-modal');
    const closeRules = document.getElementById('btn-close-co-rules');
    if (rulesBtn && rulesModal) {
      rulesBtn.addEventListener('click', () => {
        if (window.Sound && typeof Sound.playPop === 'function') Sound.playPop();
        rulesModal.classList.remove('hidden');
      });
      rulesModal.addEventListener('click', (e) => {
        if (e.target === rulesModal) rulesModal.classList.add('hidden');
      });
    }
    if (closeRules && rulesModal) {
      closeRules.addEventListener('click', () => {
        if (window.Sound && typeof Sound.playClick === 'function') Sound.playClick();
        rulesModal.classList.add('hidden');
      });
    }

    const handScrollEl = document.getElementById('co-hand-scroll');
    _bindHandDragScroll(handScrollEl);

    if (typeof ResizeObserver !== 'undefined') {
      if (_resizeObserver) {
        try { _resizeObserver.disconnect(); } catch (_) {}
      }
      _resizeObserver = new ResizeObserver(() => {
        const prevW = _cachedHandLayout ? _cachedHandLayout.boxW : 0;
        const lay = _updateDynamicHandLayout();
        if (lay && Math.abs(lay.boxW - prevW) > 2) {
          _scrollCardToCenter(_centerCardIdx, false);
        } else {
          _applyHandCoverFlow(lay);
        }
      });
      if (handScrollEl) _resizeObserver.observe(handScrollEl);
    }
  }

  function _bindHandDragScroll(handScroll) {
    if (typeof _cleanupDragListeners === 'function') {
      try { _cleanupDragListeners(); } catch (_) {}
      _cleanupDragListeners = null;
    }
    if (!handScroll || typeof handScroll.addEventListener !== 'function') return;

    let pointerDown = false;
    let pointerId = null;
    let startX = 0;
    let startScrollLeft = 0;
    let samples = [];

    const stopInertia = () => {
      if (_dragInertiaRaf && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(_dragInertiaRaf);
        _dragInertiaRaf = 0;
      }
      if (_snapRaf && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(_snapRaf);
        _snapRaf = 0;
      }
      clearTimeout(_scrollSnapTimer);
    };

    const startInertia = (vx) => {
      stopInertia();
      if (typeof requestAnimationFrame !== 'function' || Math.abs(vx) < 0.08) {
        _snapToNearestCard();
        return;
      }
      let vel = Math.max(-2.4, Math.min(2.4, vx));
      let lastTs = Date.now();
      const step = () => {
        if (!_container || pointerDown) {
          _dragInertiaRaf = 0;
          return;
        }
        const now = Date.now();
        const dt = Math.min(40, Math.max(8, now - lastTs));
        lastTs = now;
        const maxS = Math.max(0, (handScroll.scrollWidth || 0) - (handScroll.clientWidth || 0));
        const nextLeft = (handScroll.scrollLeft || 0) - vel * dt;
        if (nextLeft <= 0 || nextLeft >= maxS) {
          handScroll.scrollLeft = Math.max(0, Math.min(maxS, nextLeft));
          _applyHandCoverFlow();
          _dragInertiaRaf = 0;
          _snapToNearestCard();
          return;
        }
        handScroll.scrollLeft = nextLeft;
        _applyHandCoverFlow();
        vel *= Math.pow(0.92, dt / 16);
        if (Math.abs(vel) < 0.06) {
          _dragInertiaRaf = 0;
          _snapToNearestCard();
          return;
        }
        _dragInertiaRaf = requestAnimationFrame(step);
      };
      _dragInertiaRaf = requestAnimationFrame(step);
    };

    const onPointerDown = (e) => {
      if (!e) return;
      stopInertia();
      _handDragged = false;
      if (e.pointerType === 'touch') return;
      if (typeof e.button === 'number' && e.button !== 0) return;
      pointerDown = true;
      pointerId = e.pointerId !== undefined ? e.pointerId : null;
      startX = e.clientX || 0;
      startScrollLeft = handScroll.scrollLeft || 0;
      samples = [{ x: startX, t: Date.now() }];
    };

    const onPointerMove = (e) => {
      if (!pointerDown || !e) return;
      if (pointerId !== null && e.pointerId !== undefined && e.pointerId !== pointerId) return;
      const x = e.clientX || 0;
      const dx = x - startX;
      if (Math.abs(dx) >= 6) {
        _handDragged = true;
        _lastHandDragMs = Date.now();
        if (handScroll.classList) handScroll.classList.add('is-dragging');
      }
      if (_handDragged && typeof handScroll.scrollLeft === 'number') {
        const maxS = Math.max(0, (handScroll.scrollWidth || 0) - (handScroll.clientWidth || 0));
        handScroll.scrollLeft = Math.max(0, Math.min(maxS, startScrollLeft - dx));
        _applyHandCoverFlow();
        const now = Date.now();
        samples.push({ x, t: now });
        while (samples.length > 4 && now - samples[0].t > 90) samples.shift();
      }
    };

    const onPointerUp = (e) => {
      if (!pointerDown) return;
      if (pointerId !== null && e && e.pointerId !== undefined && e.pointerId !== pointerId) return;
      pointerDown = false;
      pointerId = null;
      if (handScroll.classList) handScroll.classList.remove('is-dragging');
      if (_handDragged) {
        if (samples.length >= 2) {
          const first = samples[0];
          const last = samples[samples.length - 1];
          const dt = Math.max(10, last.t - first.t);
          if (Date.now() - last.t < 80) {
            startInertia((last.x - first.x) / dt);
            samples = [];
            return;
          }
        }
        _snapToNearestCard();
      }
      samples = [];
    };

    let touchStartX = 0;
    let touching = false;
    const onTouchStart = (e) => {
      stopInertia();
      _handDragged = false;
      touching = true;
      const t = e && e.touches && e.touches[0];
      if (t) touchStartX = t.clientX;
    };
    const onTouchMove = (e) => {
      const t = e && e.touches && e.touches[0];
      if (t && Math.abs(t.clientX - touchStartX) >= 8) {
        _handDragged = true;
        _lastHandDragMs = Date.now();
      }
    };
    const onTouchEnd = () => {
      touching = false;
      clearTimeout(_scrollSnapTimer);
      _scrollSnapTimer = setTimeout(() => {
        if (!touching && !pointerDown && !_dragInertiaRaf) _snapToNearestCard();
      }, 130);
    };
    const onNativeScroll = () => {
      _applyHandCoverFlow();
      if (!pointerDown && !_dragInertiaRaf && !_snapRaf) {
        clearTimeout(_scrollSnapTimer);
        _scrollSnapTimer = setTimeout(() => {
          if (!touching && !pointerDown && !_dragInertiaRaf) _snapToNearestCard();
        }, 140);
      }
    };
    const onWheel = (e) => {
      if (!e || typeof handScroll.scrollLeft !== 'number') return;
      const maxS = Math.max(0, (handScroll.scrollWidth || 0) - (handScroll.clientWidth || 0));
      if (maxS <= 0) return;
      if (Math.abs(e.deltaY || 0) > Math.abs(e.deltaX || 0) && e.deltaY !== 0) {
        if (typeof e.preventDefault === 'function') e.preventDefault();
        stopInertia();
        handScroll.scrollLeft = Math.max(0, Math.min(maxS, handScroll.scrollLeft + e.deltaY * 0.9));
        _applyHandCoverFlow();
        clearTimeout(_scrollSnapTimer);
        _scrollSnapTimer = setTimeout(() => _snapToNearestCard(), 160);
      }
    };

    handScroll.addEventListener('pointerdown', onPointerDown);
    handScroll.addEventListener('touchstart', onTouchStart, { passive: true });
    handScroll.addEventListener('touchmove', onTouchMove, { passive: true });
    handScroll.addEventListener('touchend', onTouchEnd, { passive: true });
    handScroll.addEventListener('touchcancel', onTouchEnd, { passive: true });
    handScroll.addEventListener('scroll', onNativeScroll, { passive: true });
    handScroll.addEventListener('wheel', onWheel, { passive: false });
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('pointermove', onPointerMove);
      window.addEventListener('pointerup', onPointerUp);
      window.addEventListener('pointercancel', onPointerUp);
    }

    _cleanupDragListeners = () => {
      stopInertia();
      handScroll.removeEventListener('pointerdown', onPointerDown);
      handScroll.removeEventListener('touchstart', onTouchStart);
      handScroll.removeEventListener('touchmove', onTouchMove);
      handScroll.removeEventListener('touchend', onTouchEnd);
      handScroll.removeEventListener('touchcancel', onTouchEnd);
      handScroll.removeEventListener('scroll', onNativeScroll);
      handScroll.removeEventListener('wheel', onWheel);
      if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
        window.removeEventListener('pointermove', onPointerMove);
        window.removeEventListener('pointerup', onPointerUp);
        window.removeEventListener('pointercancel', onPointerUp);
      }
    };
  }

  function _onWindowResize() {
    clearTimeout(_resizeTimer);
    _resizeTimer = setTimeout(() => {
      if (_container) {
        const lay = _updateDynamicHandLayout();
        _applyHandCoverFlow(lay);
      }
    }, 90);
  }

  function _openColorModal(isStartChoice = false) {
    const modal = document.getElementById('co-color-modal');
    const titleEl = document.getElementById('co-color-modal-title');
    const closeBtn = document.getElementById('btn-close-co-color');
    if (!modal) return;
    if (titleEl) titleEl.textContent = isStartChoice ? '시작 색상 선택' : '색상 선택';
    if (closeBtn) closeBtn.classList.toggle('hidden', !!isStartChoice);
    modal.classList.remove('hidden');
  }

  function _closeColorModal() {
    _pendingWildCardId = null;
    const modal = document.getElementById('co-color-modal');
    if (modal) modal.classList.add('hidden');
  }

  function _renderCardHtml(card, extraCls = '', isInteractive = false, dataId = '') {
    if (!card) return '';
    const colorCls = card.color === 'wild' ? 'is-wild' : `is-${card.color}`;
    const symbolHtml = card.value === 'wild'
      ? '<span class="co-wild-pie" aria-hidden="true"></span>'
      : card.value === 'wild4'
        ? '<span class="co-wild-four" aria-hidden="true"><i></i><i></i><i></i><i></i></span><span class="co-wild4-txt">+4</span>'
        : `<span class="co-center-sym">${card.label}</span>`;

    const corner = card.value === 'wild' ? '★' : card.label;
    const tag = isInteractive ? 'button' : 'div';
    const typeAttr = isInteractive ? 'type="button"' : '';
    const idAttr = dataId ? `data-cid="${_escapeHtml(dataId)}"` : '';

    return `
      <${tag} ${typeAttr} class="co-card ${colorCls} ${extraCls}" ${idAttr}>
        <span class="co-corner co-top">${corner}</span>
        <span class="co-oval">${symbolHtml}</span>
        <span class="co-corner co-bot">${corner}</span>
      </${tag}>
    `;
  }

  function _syncAndRender() {
    if (!_container) return;
    const isNewEv = _state.eventSeq > _playedEventSeq;
    const activeEv = isNewEv ? _state.lastEvent : null;

    _renderOpponents(activeEv);
    _renderCenterTable(activeEv);
    _renderHand(activeEv);
    _updateTurnHud();

    if (activeEv) {
      _triggerEventAnimations(activeEv);
    }

    // 시작 카드 와일드인 경우 현재 턴 인간 플레이어에게 색상 선택 모달 자동 오픈
    if (_state.phase === 'choose_start_color' && _isMyTurn() && !_pendingActionLock) {
      _openColorModal(true);
    } else if (_state.phase !== 'choose_start_color' && !_pendingWildCardId) {
      _closeColorModal();
    }

    const curPlayer = _state.players[_state.currentTurnIdx];
    if (isNewEv) {
      _playSyncedSfx(_state.lastEvent);
    }

    if (_state.phase !== 'gameover' && curPlayer) {
      const turnKey = `${_state.eventSeq}:${curPlayer.id}`;
      if (turnKey !== _lastNotifiedTurnKey) {
        _lastNotifiedTurnKey = turnKey;
        if ((_isDevMode || String(curPlayer.id) === _myId) && window.Sound && typeof Sound.playTurnNotify === 'function') {
          const delayMs = isNewEv ? 170 : 60;
          clearTimeout(_turnChimeTimer);
          _turnChimeTimer = setTimeout(() => {
            if (_state.phase !== 'gameover' && window.Sound && typeof Sound.playTurnNotify === 'function') {
              Sound.playTurnNotify();
            }
          }, delayMs);
        }
      }
    }

    if (_state.phase !== 'gameover' && curPlayer && String(curPlayer.id) !== _lastReportedTurnId) {
      _lastReportedTurnId = String(curPlayer.id);
      if (typeof window !== 'undefined' && window.App && typeof window.App.updateInGameTurn === 'function') {
        window.App.updateInGameTurn(curPlayer.id);
      }
    }

    if (_state.eventSeq > _playedEventSeq) {
      _playedEventSeq = _state.eventSeq;
    }

    _broadcastMaskedState();
  }

  function _maskStateForPeer(state, viewerPeerId) {
    const cloned = JSON.parse(JSON.stringify(state));
    const isGameOver = cloned.phase === 'gameover';
    const vid = String(viewerPeerId || '');

    // 덱 카드 ID 노출 차단 (남은 장수 length만 유지)
    cloned.deck = new Array(Array.isArray(state.deck) ? state.deck.length : 0).fill('hidden');

    const visibleCardIds = new Set(Array.isArray(cloned.discardPile) ? cloned.discardPile : []);

    if (Array.isArray(cloned.players)) {
      cloned.players = cloned.players.map(p => {
        if (!p || !Array.isArray(p.hand)) return p;
        const isRecipient = vid && String(p.id) === vid;
        if (isGameOver || isRecipient) {
          p.hand.forEach(cid => visibleCardIds.add(cid));
        } else {
          p.hand = p.hand.map((_, idx) => `hidden_${p.id}_${idx}`);
        }
        return p;
      });
    }

    if (!isGameOver && cloned.drawnCardId && !visibleCardIds.has(cloned.drawnCardId)) {
      cloned.drawnCardId = null;
    }

    if (!isGameOver && cloned.lastEvent && Array.isArray(cloned.lastEvent.drawnIds)) {
      if (!vid || String(cloned.lastEvent.actorId) !== vid) {
        cloned.lastEvent.drawnIds = [];
      }
    }

    const maskedMap = {};
    const srcMap = state.allCardsMap || {};
    visibleCardIds.forEach(cid => {
      if (srcMap[cid]) maskedMap[cid] = srcMap[cid];
    });
    cloned.allCardsMap = maskedMap;

    return cloned;
  }

  function _broadcastMaskedState(targetPeerId) {
    if (!_isHost || _isDevMode || typeof P2P === 'undefined' || typeof P2P.send !== 'function') return;
    if (targetPeerId) {
      P2P.send({ type: 'colorone_sync', state: _maskStateForPeer(_state, targetPeerId) }, targetPeerId);
      return;
    }
    const peerIds = typeof P2P.getAuthorizedPeers === 'function'
      ? P2P.getAuthorizedPeers()
      : _state.players.filter(p => !p.isHost && !p.isBot && p.id).map(p => p.id);
    peerIds.forEach(peerId => {
      if (!peerId) return;
      P2P.send({ type: 'colorone_sync', state: _maskStateForPeer(_state, peerId) }, peerId);
    });
  }

  function _scheduleSfxTimeout(fn, delayMs) {
    const id = setTimeout(() => {
      _sfxTimeoutIds = _sfxTimeoutIds.filter(x => x !== id);
      if (_state.phase !== 'gameover') fn();
    }, delayMs);
    _sfxTimeoutIds.push(id);
  }

  function _triggerClassAnim(el, cls) {
    if (!el || !el.classList) return;
    el.classList.remove(cls);
    try { void el.offsetWidth; } catch (_) {}
    el.classList.add(cls);
  }

  function _triggerEventAnimations(ev) {
    if (!ev) return;
    if (ev.type === 'play') {
      const discardCard = document.querySelector('#co-discard-slot .co-card.is-discard');
      _triggerClassAnim(discardCard, 'is-anim-slam');
      if (ev.value === 'draw2' || ev.value === 'wild4') {
        _triggerClassAnim(document.getElementById('co-center-felt'), 'is-anim-impact');
        _triggerClassAnim(document.getElementById('co-stack-badge'), 'is-anim-pop');
      }
      if (ev.value === 'reverse') {
        _triggerClassAnim(document.getElementById('co-dir-pill'), 'is-anim-spin');
      }
      if (ev.color) {
        _triggerClassAnim(document.getElementById('co-active-color-pill'), 'is-anim-pop');
      }
    } else if (ev.type === 'color') {
      _triggerClassAnim(document.getElementById('co-active-color-pill'), 'is-anim-pop');
    } else if (ev.type === 'draw' || ev.type === 'draw_penalty') {
      _triggerClassAnim(document.getElementById('btn-co-draw'), 'is-anim-deck-pop');
      if (ev.type === 'draw_penalty' && ev.actorId && String(ev.actorId) === String(_getMyPlayer()?.id || _myId)) {
        _triggerClassAnim(document.getElementById('co-my-hand-card'), 'is-anim-impact');
      }
    } else if (ev.type === 'deal') {
      _triggerClassAnim(document.getElementById('co-discard-slot'), 'is-anim-slam');
      _triggerClassAnim(document.getElementById('co-hand-row'), 'is-anim-sort');
    }
  }

  function _playSyncedSfx(ev) {
    if (!ev || !window.Sound) return;
    const isRemote = _isDevMode ? false : (ev.actorId && String(ev.actorId) !== _myId);
    if (ev.type === 'deal') {
      if (typeof Sound.playCardDeal === 'function') Sound.playCardDeal();
      else if (typeof Sound.playTileSort === 'function') Sound.playTileSort();
    } else if (ev.type === 'play') {
      if (typeof Sound.playCardPlay === 'function') Sound.playCardPlay(ev.value, isRemote);
      else if (typeof Sound.playTileDrop === 'function') Sound.playTileDrop(1, isRemote);

      if ((ev.value === 'draw2' || ev.value === 'wild4') && typeof Sound.playStackBuild === 'function') {
        _scheduleSfxTimeout(() => Sound.playStackBuild(ev.stackCount || 2), 95);
      }
      if (ev.color && typeof Sound.playColorPick === 'function') {
        _scheduleSfxTimeout(() => Sound.playColorPick(ev.color), 140);
      }
      if (ev.dangerId && (_isDevMode || String(ev.dangerId) !== _myId) && typeof Sound.playUnoDanger === 'function') {
        _scheduleSfxTimeout(() => Sound.playUnoDanger(), 240);
      }
    } else if (ev.type === 'draw_penalty') {
      if (typeof Sound.playCardPenalty === 'function') Sound.playCardPenalty(ev.count || 2);
      else if (typeof Sound.playBomb === 'function') Sound.playBomb();
    } else if (ev.type === 'color') {
      if (typeof Sound.playColorPick === 'function') Sound.playColorPick(ev.color);
      else if (typeof Sound.playPop === 'function') Sound.playPop();
    } else if (ev.type === 'pass') {
      if (typeof Sound.playCardPass === 'function') Sound.playCardPass();
      else if (typeof Sound.playClick === 'function') Sound.playClick();
    } else if (ev.type === 'uno_call') {
      if (typeof Sound.playUnoShout === 'function') Sound.playUnoShout();
      else if (typeof Sound.playComboAnnouncement === 'function') Sound.playComboAnnouncement(2);
    } else if (ev.type === 'uno_catch') {
      if (typeof Sound.playUnoCatch === 'function') Sound.playUnoCatch();
      else if (typeof Sound.playBomb === 'function') Sound.playBomb();
      if (typeof Sound.playCardPenalty === 'function') {
        _scheduleSfxTimeout(() => Sound.playCardPenalty(ev.count || 2), 140);
      }
    } else if (ev.type === 'draw') {
      if (typeof Sound.playCardDraw === 'function') Sound.playCardDraw(ev.count || 1);
      else if (typeof Sound.playTileDraw === 'function') Sound.playTileDraw();
    } else if (ev.type === 'gameover') {
      const iWon = ev.winnerId && String(ev.winnerId) === _myId;
      if (iWon && typeof Sound.playWin === 'function') Sound.playWin();
      else if (!iWon && typeof Sound.playLose === 'function') Sound.playLose();
    }
  }

  function _renderOpponents(activeEv = null) {
    const grid = document.getElementById('co-opponents-grid');
    if (!grid) return;

    const viewPlayer = _getMyPlayer();
    const myIdx = viewPlayer ? _state.players.findIndex(p => String(p.id) === String(viewPlayer.id)) : -1;
    const ordered = [];
    const total = _state.players.length;
    if (myIdx >= 0) {
      for (let offset = 1; offset < total; offset++) {
        ordered.push(_state.players[(myIdx + offset) % total]);
      }
    } else {
      ordered.push(..._state.players);
    }

    grid.className = `co-opponents-grid co-opp-count-${Math.min(5, ordered.length)}`;
    const curPlayer = _state.players[_state.currentTurnIdx];

    grid.innerHTML = ordered.map(p => {
      const pid = String(p.id);
      const isTurn = _state.phase !== 'gameover' && curPlayer && String(curPlayer.id) === pid;
      const isWin = _state.phase === 'gameover' && _state.winnerId && String(_state.winnerId) === pid;
      const isUnoVuln = !p.eliminated && p.hand.length === 1 && !p.unoSafe;
      const isUnoSafe = !p.eliminated && p.hand.length === 1 && p.unoSafe;

      let animCls = '';
      if (activeEv) {
        if (activeEv.type === 'play' && String(activeEv.actorId) === pid) animCls = 'is-anim-bounce';
        else if (activeEv.type === 'draw_penalty' && String(activeEv.actorId) === pid) animCls = 'is-anim-shake';
        else if (activeEv.type === 'uno_catch' && String(activeEv.caughtId) === pid) animCls = 'is-anim-shake';
        else if (activeEv.type === 'uno_call' && String(activeEv.actorId) === pid) animCls = 'is-anim-uno';
      }

      const miniBacks = Math.min(5, p.hand.length);
      let fansHtml = '';
      for (let i = 0; i < miniBacks; i++) {
        fansHtml += '<span class="co-mini-back"></span>';
      }

      const cardId = (p.profileCard && p.profileCard !== 'default' && /^[a-z0-9-]{1,32}$/.test(String(p.profileCard))) ? String(p.profileCard) : '';
      const cardCls = cardId ? `pcard-theme-${cardId}` : '';
      const frameRaw = String(p.avatarFrame || '').trim().replace(/_/g, '-');
      const frameCls = (frameRaw && frameRaw !== 'default' && frameRaw !== 'frame-default' && /^[a-z0-9-]{1,32}$/.test(frameRaw))
        ? (frameRaw.startsWith('frame-') ? frameRaw : `frame-${frameRaw}`) : '';
      const safeBg = /^#[0-9a-fA-F]{3,8}$/.test(String(p.avatarColor || '').trim()) ? String(p.avatarColor).trim() : '#38a169';
      const safeAvIcon = /^(?:ga-avatar ga-av-[a-z0-9-]{1,24}|fa-(?:solid|regular) fa-[a-z0-9-]{1,24})$/.test(String(p.avatarIcon || '').trim())
        ? String(p.avatarIcon).trim() : 'ga-avatar ga-av-dog';

      return `
        <div class="co-opp-seat ${cardCls} ${isTurn ? 'is-turn' : ''} ${isWin ? 'is-win' : ''} ${p.eliminated ? 'is-out' : ''} ${isUnoVuln ? 'is-uno-vuln' : ''} ${animCls}">
          <div class="co-opp-top">
            <span class="g-mini-opp-av ${cardCls} ${frameCls}" style="${cardCls ? '' : `background:${safeBg};`}"><i class="${safeAvIcon}" aria-hidden="true"></i></span>
            <span class="co-opp-name">${_escapeHtml(p.name)}</span>
            ${isUnoSafe ? '<span class="co-opp-uno-badge is-safe">원!</span>' : ''}
            ${isUnoVuln ? '<span class="co-opp-uno-badge is-danger">미선언!</span>' : ''}
            ${isWin ? '<span class="co-opp-uno-badge is-win">승리</span>' : ''}
          </div>
          <div class="co-opp-bottom">
            <div class="co-opp-fans">${fansHtml}</div>
            <span class="co-opp-count">${p.hand.length}장</span>
          </div>
        </div>
      `;
    }).join('');
  }

  function _renderCenterTable(activeEv = null) {
    const felt = document.getElementById('co-center-felt');
    const colorPill = document.getElementById('co-active-color-pill');
    const stackBadge = document.getElementById('co-stack-badge');
    const discardSlot = document.getElementById('co-discard-slot');
    const drawBtn = document.getElementById('btn-co-draw');
    const actionBar = document.getElementById('co-action-bar');
    const goBar = document.getElementById('co-gameover-bar');

    const activeColor = COLORS.includes(_state.activeColor) ? _state.activeColor : 'red';
    if (felt) {
      felt.className = `co-center-felt active-${activeColor}`;
    }
    if (colorPill) {
      colorPill.className = `co-active-color-pill is-${activeColor}`;
      colorPill.textContent = COLOR_NAMES[activeColor] || '빨강';
    }
    const drawStack = _state.drawStack || 0;
    if (stackBadge) {
      stackBadge.classList.toggle('hidden', drawStack <= 0);
      stackBadge.textContent = `+${drawStack}`;
    }

    const top = _getTopDiscard();
    if (discardSlot) {
      const slamCls = (activeEv && (activeEv.type === 'play' || activeEv.type === 'deal')) ? 'is-anim-slam' : '';
      discardSlot.innerHTML = top ? _renderCardHtml(top, `is-discard ${slamCls}`.trim()) : '';
    }

    const myTurn = _isMyTurn();
    const me = _getMyPlayer();
    const myHasPlayable = me && me.hand.some(id => _canPlayCard(id));
    if (drawBtn) {
      const canClickDraw = myTurn && _state.phase === 'play' && !_pendingActionLock;
      drawBtn.disabled = !canClickDraw;
      drawBtn.classList.toggle('is-need-draw', canClickDraw && !myHasPlayable);
    }

    if (actionBar) {
      const btns = [];

      // 1) 누적 스택(+2/+4) 받기 버튼 (스택 이어 낼 카드 없을 때 즉시 수락 가능)
      if (drawStack > 0 && _state.phase === 'play' && myTurn) {
        btns.push(`
          <button type="button" class="co-act-btn is-danger" id="btn-co-accept-stack">
            <i class="fa-solid fa-layer-group"></i> +${drawStack}장 받기
          </button>
        `);
      }

      // 2) 뽑은 카드가 낼 수 있을 때 넘기기 버튼
      if (_state.phase === 'drawn_playable' && myTurn) {
        btns.push(`
          <button type="button" class="co-act-btn is-neutral" id="btn-co-pass-drawn">
            <i class="fa-solid fa-forward"></i> 안 내고 넘기기
          </button>
        `);
      }

      // 3) 본인 "원!" 외치기 버튼
      if (me && !me.eliminated && _state.phase !== 'gameover') {
        const canShoutUno = (me.hand.length === 1 && !me.unoSafe) ||
                            (me.hand.length === 2 && myTurn && myHasPlayable && !me.unoSafe);
        if (canShoutUno) {
          btns.push(`
            <button type="button" class="co-act-btn is-uno-shout" id="btn-co-shout-uno">
              <i class="fa-solid fa-bullhorn"></i> 원! 외치기
            </button>
          `);
        }
      }

      // 4) 다른 플레이어의 "원" 미선언 적발 버튼 (+2)
      const catchTarget = me
        ? _state.players.find(p => String(p.id) !== String(me.id) && !p.eliminated && p.hand.length === 1 && !p.unoSafe)
        : null;
      if (catchTarget && _state.phase !== 'gameover') {
        btns.push(`
          <button type="button" class="co-act-btn is-catch" id="btn-co-catch-uno" data-tid="${_escapeHtml(catchTarget.id)}">
            <i class="fa-solid fa-hand-point-up"></i> ${_escapeHtml(catchTarget.name)} 원 미선언 잡기! (+2)
          </button>
        `);
        if (_isDevMode) {
          btns.push(`
            <button type="button" class="co-act-btn is-uno-shout co-dev-late-uno-btn" id="btn-co-dev-late-uno" data-tid="${_escapeHtml(catchTarget.id)}">
              <i class="fa-solid fa-bullhorn"></i> ${_escapeHtml(catchTarget.name)} 원! 외치기
            </button>
          `);
        }
      }

      actionBar.innerHTML = btns.join('');

      const acceptStackBtn = document.getElementById('btn-co-accept-stack');
      if (acceptStackBtn) acceptStackBtn.addEventListener('click', () => {
        if (_pendingActionLock) return;
        if (window.Sound && typeof Sound.playCardSelect === 'function') Sound.playCardSelect();
        _dispatchAction({ action: 'accept_stack' });
      });

      const passBtn = document.getElementById('btn-co-pass-drawn');
      if (passBtn) passBtn.addEventListener('click', () => {
        if (_pendingActionLock) return;
        if (window.Sound && typeof Sound.playCardPass === 'function') Sound.playCardPass();
        else if (window.Sound && typeof Sound.playClick === 'function') Sound.playClick();
        _dispatchAction({ action: 'pass_drawn' });
      });

      const unoBtn = document.getElementById('btn-co-shout-uno');
      if (unoBtn) unoBtn.addEventListener('click', () => {
        if (window.Sound && typeof Sound.playUnoShout === 'function') Sound.playUnoShout();
        else if (window.Sound && typeof Sound.playComboAnnouncement === 'function') Sound.playComboAnnouncement(2);
        _dispatchAction({ action: 'call_uno' });
      });

      const catchBtn = document.getElementById('btn-co-catch-uno');
      if (catchBtn) catchBtn.addEventListener('click', () => {
        if (window.Sound && typeof Sound.playUnoCatch === 'function') Sound.playUnoCatch();
        else if (window.Sound && typeof Sound.playBomb === 'function') Sound.playBomb();
        _dispatchAction({ action: 'catch_uno', targetId: catchBtn.dataset.tid });
      });

      const lateUnoBtn = document.getElementById('btn-co-dev-late-uno');
      if (lateUnoBtn) lateUnoBtn.addEventListener('click', () => {
        if (window.Sound && typeof Sound.playUnoShout === 'function') Sound.playUnoShout();
        else if (window.Sound && typeof Sound.playComboAnnouncement === 'function') Sound.playComboAnnouncement(2);
        _dispatchAction({ action: 'call_uno' }, lateUnoBtn.dataset.tid);
      });
    }

    if (goBar) {
      if (_state.phase === 'gameover' && _state.finalScores) {
        goBar.classList.remove('hidden');
        goBar.innerHTML = _state.finalScores.map(r => `
          <span class="co-final-pill ${r.isWinner ? 'is-win' : ''}">
            ${r.isWinner ? '<i class="fa-solid fa-trophy"></i> ' : ''}${_escapeHtml(r.name)} (${r.cardCount}장 · ${r.score}점)
          </span>
        `).join('');
      } else {
        goBar.classList.add('hidden');
        goBar.innerHTML = '';
      }
    }
  }

  function _renderHand(activeEv = null) {
    const handRow = document.getElementById('co-hand-row');
    const handScroll = document.getElementById('co-hand-scroll');
    const countEl = document.getElementById('co-my-count');
    const unoTag = document.getElementById('co-my-uno-tag');
    if (!handRow) return;

    const me = _getMyPlayer();
    const ownerLabel = document.getElementById('co-hand-owner-label');
    if (ownerLabel && me) {
      ownerLabel.textContent = (String(me.id) === _myId) ? '내 카드' : `${me.name}의 카드`;
    }
    const handIds = me ? me.hand : [];
    if (countEl) countEl.textContent = String(handIds.length);
    if (unoTag) unoTag.classList.toggle('hidden', !(me && me.unoSafe && handIds.length <= 2));

    if (!me) {
      handRow.innerHTML = '<div class="co-spectator-note">관전 중</div>';
      return;
    }

    const meIdStr = String(me.id);
    const playerSwitched = (_lastViewedHandPlayerId !== meIdStr);
    if (playerSwitched) {
      _lastViewedHandPlayerId = meIdStr;
      _pendingWildCardId = null;
    }

    const newlyDrawnSet = new Set();
    if (activeEv && Array.isArray(activeEv.drawnIds)) {
      const targetActor = activeEv.caughtId ? String(activeEv.caughtId) : String(activeEv.actorId || '');
      if (targetActor === meIdStr) {
        activeEv.drawnIds.forEach(id => newlyDrawnSet.add(id));
      }
    }

    const myTurn = _isMyTurn();
    const canChooseDrawnOnly = _state.phase === 'drawn_playable';
    const html = handIds.map((cid, idx) => {
      const card = _state.allCardsMap[cid];
      if (!card) return '';
      let playable = false;
      if (myTurn && !_pendingActionLock) {
        if (canChooseDrawnOnly) {
          playable = (cid === _state.drawnCardId);
        } else if (_state.phase === 'play') {
          playable = _canPlayCard(cid);
        }
      }
      const isDrawn = canChooseDrawnOnly && cid === _state.drawnCardId;
      const isNewDraw = newlyDrawnSet.has(cid);
      const cls = [
        'is-hand',
        playable ? 'is-playable' : (myTurn ? 'is-dimmed' : ''),
        isDrawn ? 'is-drawn-focus' : '',
        isNewDraw ? 'is-newly-drawn' : ''
      ].filter(Boolean).join(' ');
      return _renderCardHtml(card, cls, true, cid);
    }).join('');

    handRow.innerHTML = html;
    const layout = _updateDynamicHandLayout();

    if (handScroll && typeof handScroll.scrollLeft === 'number' && layout) {
      let targetIdx = _centerCardIdx;
      if (!_hasInitCentered || (activeEv && activeEv.type === 'deal') || (playerSwitched && newlyDrawnSet.size === 0)) {
        targetIdx = Math.floor(Math.max(0, handIds.length - 1) / 2);
        _hasInitCentered = true;
      } else if (newlyDrawnSet.size > 0) {
        const lastNewId = Array.from(newlyDrawnSet).pop();
        const foundIdx = handIds.indexOf(lastNewId);
        if (foundIdx >= 0) targetIdx = foundIdx;
      } else {
        targetIdx = Math.max(0, Math.min(handIds.length - 1, _centerCardIdx));
      }
      _centerCardIdx = targetIdx;
      const targetLeft = _getCardCenterScrollLeft(targetIdx, layout);
      const maxS = Math.max(0, (handScroll.scrollWidth || 0) - (handScroll.clientWidth || 0));
      handScroll.scrollLeft = Math.max(0, Math.min(maxS, targetLeft));
    }

    _applyHandCoverFlow(layout);
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => {
        const freshLay = _updateDynamicHandLayout();
        if (freshLay && layout && Math.abs(freshLay.boxW - layout.boxW) > 2) {
          _scrollCardToCenter(_centerCardIdx, false);
        } else {
          _applyHandCoverFlow(freshLay);
        }
      });
    }

    handRow.querySelectorAll('.co-card[data-cid]').forEach((btn, idx) => {
      btn.addEventListener('click', () => {
        if (_handDragged || (Date.now() - _lastHandDragMs < 140)) {
          _handDragged = false;
          return;
        }
        const cid = btn.dataset.cid;
        const lay = _updateDynamicHandLayout();
        const cardDistRatio = lay ? _getCardDistanceCards(idx, lay) : 0;

        // 가운데에서 멀리 양옆에 겹쳐진 카드를 누르면 먼저 부드럽게 가운데로 슬라이드해서 크게 보기!
        if (Math.abs(cardDistRatio) > 0.92 && typeof requestAnimationFrame === 'function') {
          _scrollCardToCenter(idx, true);
          if (window.Sound && typeof Sound.playCardSelect === 'function') Sound.playCardSelect();
          return;
        }

        if (!myTurn || _pendingActionLock || (_state.phase !== 'play' && _state.phase !== 'drawn_playable')) {
          _scrollCardToCenter(idx, true);
          return;
        }
        if (canChooseDrawnOnly && cid !== _state.drawnCardId) return;
        if (!_canPlayCard(cid)) {
          _triggerClassAnim(btn, 'is-invalid-shake');
          if (window.Sound && typeof Sound.playTileInvalid === 'function') Sound.playTileInvalid();
          return;
        }

        _centerCardIdx = idx;
        const card = _state.allCardsMap[cid];
        if (card && (card.kind === 'wild' || card.kind === 'wild4')) {
          _pendingWildCardId = cid;
          if (window.Sound && typeof Sound.playPop === 'function') Sound.playPop();
          _openColorModal(false);
          return;
        }

        _dispatchAction({ action: 'play_card', cardId: cid });
      });
    });
  }

  function _getCardCenterScrollLeft(idx, layout) {
    if (!layout) return 0;
    const step = layout.cardW + layout.overlap;
    const cardLeftInRow = layout.padX + idx * step;
    const cardCenterInRow = cardLeftInRow + layout.cardW / 2;
    return Math.max(0, Math.round(cardCenterInRow - layout.boxW / 2));
  }

  function _getCardDistanceCards(idx, layout) {
    const handScroll = document.getElementById('co-hand-scroll');
    if (!handScroll || !layout) return 0;
    const centerX = (handScroll.scrollLeft || 0) + layout.boxW / 2;
    const step = layout.cardW + layout.overlap;
    const cardCenterX = layout.padX + idx * step + layout.cardW / 2;
    return step > 0 ? (cardCenterX - centerX) / step : 0;
  }

  function _applyHandCoverFlow(layoutOverride = null) {
    const handScroll = document.getElementById('co-hand-scroll');
    const handRow = document.getElementById('co-hand-row');
    if (!handScroll || !handRow) return;
    const cards = handRow.querySelectorAll('.co-card.is-hand');
    if (!cards || cards.length === 0) return;

    const layout = layoutOverride || _getLastHandLayout();
    const boxW = handScroll.clientWidth || layout.boxW || 320;
    const scrollLeft = handScroll.scrollLeft || 0;
    const centerX = scrollLeft + boxW / 2;
    const step = layout.cardW + layout.overlap;
    const maxRange = Math.max(layout.cardW * 2.1, 140);

    let closestIdx = 0;
    let closestAbsDx = Infinity;

    cards.forEach((cardEl, idx) => {
      const cardCenter = (cardEl.offsetParent === handRow && cardEl.offsetWidth > 0)
        ? (cardEl.offsetLeft + cardEl.offsetWidth / 2)
        : (layout.padX + idx * step + layout.cardW / 2);

      const dx = cardCenter - centerX;
      const absDx = Math.abs(dx);
      if (absDx < closestAbsDx) {
        closestAbsDx = absDx;
        closestIdx = idx;
      }

      const norm = Math.min(1, absDx / maxRange);
      const focus = Math.pow(Math.cos((norm * Math.PI) / 2), 1.55);
      const isPlayable = cardEl.classList && cardEl.classList.contains('is-playable');
      const scale = 0.86 + 0.30 * focus;
      const liftY = 1 - 12 * focus + (isPlayable ? -3 : 0);
      const rot = Math.max(-6.0, Math.min(6.0, (dx / Math.max(36, layout.cardW)) * 2.3));
      const zIdx = Math.round(12 + 38 * focus);

      cardEl.style.setProperty('--cf-scale', scale.toFixed(3));
      cardEl.style.setProperty('--cf-y', `${liftY.toFixed(1)}px`);
      cardEl.style.setProperty('--cf-rot', `${rot.toFixed(2)}deg`);
      cardEl.style.zIndex = String(zIdx);
      if (cardEl.classList) {
        cardEl.classList.toggle('is-center-card', focus > 0.72);
      }
    });

    _centerCardIdx = closestIdx;
  }

  function _scrollCardToCenter(idx, smooth = true) {
    const handScroll = document.getElementById('co-hand-scroll');
    const layout = _getLastHandLayout();
    if (!handScroll || !layout) return;
    _centerCardIdx = idx;
    const maxS = Math.max(0, (handScroll.scrollWidth || 0) - (handScroll.clientWidth || 0));
    const targetLeft = Math.max(0, Math.min(maxS, _getCardCenterScrollLeft(idx, layout)));

    if (!smooth || typeof requestAnimationFrame !== 'function') {
      handScroll.scrollLeft = targetLeft;
      _applyHandCoverFlow(layout);
      return;
    }

    if (_snapRaf && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(_snapRaf);
    }
    const startLeft = handScroll.scrollLeft || 0;
    const startTs = Date.now();
    const duration = 200;
    const animate = () => {
      if (!_container) { _snapRaf = 0; return; }
      const p = Math.min(1, (Date.now() - startTs) / duration);
      const ease = 1 - Math.pow(1 - p, 3);
      handScroll.scrollLeft = startLeft + (targetLeft - startLeft) * ease;
      _applyHandCoverFlow(layout);
      if (p < 1) {
        _snapRaf = requestAnimationFrame(animate);
      } else {
        _snapRaf = 0;
      }
    };
    _snapRaf = requestAnimationFrame(animate);
  }

  function _snapToNearestCard() {
    const handRow = document.getElementById('co-hand-row');
    if (!handRow) return;
    const cards = handRow.querySelectorAll('.co-card.is-hand');
    if (!cards || cards.length === 0) return;
    _applyHandCoverFlow();
    _scrollCardToCenter(_centerCardIdx, true);
  }

  let _cachedHandLayout = null;
  function _getLastHandLayout() {
    return _cachedHandLayout || _updateDynamicHandLayout() || {
      cardW: 76, cardH: 110, overlap: -16, padX: 100, boxW: 320, visibleStep: 60, isScrollable: false, needsTwoTap: false
    };
  }

  /**
   * 트레이 가로 크기는 고정하고, 가운데 기준 슬라이드 + 양옆 자연스러운 겹침 레이아웃 계산
   */
  function _updateDynamicHandLayout() {
    const handRow = document.getElementById('co-hand-row');
    const handScroll = document.getElementById('co-hand-scroll');
    if (!handRow || !handScroll) return null;

    const me = _getMyPlayer();
    const count = me ? me.hand.length : 0;
    const boxW = handScroll.clientWidth || (typeof handScroll.getBoundingClientRect === 'function' ? handScroll.getBoundingClientRect().width : 0) || 320;
    const winW = (typeof window !== 'undefined' && window.innerWidth) ? window.innerWidth : 1200;
    const isMob = winW <= 640;

    const cardW = isMob ? (winW <= 375 ? 60 : 66) : 78;
    const cardH = isMob ? (winW <= 375 ? 88 : 96) : 114;
    const overlap = count <= 1 ? 0 : (count <= 4 ? (isMob ? -10 : -8) : (isMob ? -20 : -18));
    const padX = Math.max(12, Math.floor(boxW / 2 - cardW / 2));
    const step = cardW + overlap;
    const totalCardsW = count > 0 ? (cardW + Math.max(0, count - 1) * step) : 0;
    const isScrollable = count > 1;

    handRow.style.setProperty('--co-card-w', `${cardW}px`);
    handRow.style.setProperty('--co-card-h', `${cardH}px`);
    handRow.style.setProperty('--co-card-overlap', `${overlap}px`);
    handRow.style.setProperty('--co-pad-x', `${padX}px`);
    handRow.style.setProperty('--co-card-fs', isMob ? '1.46rem' : '1.72rem');

    _cachedHandLayout = {
      cardW,
      cardH,
      overlap,
      gap: overlap,
      padX,
      boxW,
      visibleStep: step,
      totalW: totalCardsW,
      isScrollable,
      needsTwoTap: false
    };
    return _cachedHandLayout;
  }

  function _updateTurnHud(remMsOverride) {
    const turnLabel = document.getElementById('co-turn-label');
    const turnText = document.getElementById('co-turn-text');
    const deckPill = document.getElementById('co-deck-pill');
    const dirPill = document.getElementById('co-dir-pill');
    const timerFill = document.getElementById('co-timer-fill');

    if (deckPill) deckPill.textContent = `덱 ${_state.deck.length}`;
    if (dirPill) {
      dirPill.innerHTML = _state.direction === 1
        ? '<i class="fa-solid fa-rotate-right" aria-hidden="true"></i>'
        : '<i class="fa-solid fa-rotate-left" aria-hidden="true"></i>';
    }

    if (!turnText) return;
    const curPlayer = _state.players[_state.currentTurnIdx];
    const isMine = curPlayer && (_isDevMode || String(curPlayer.id) === _myId);
    const isActualMe = curPlayer && String(curPlayer.id) === _myId;

    if (_state.phase === 'gameover') {
      if (turnLabel) turnLabel.className = 'turn-label';
      if (timerFill) {
        timerFill.style.width = '0%';
        timerFill.className = 'game-top-timer-fill';
      }
      const w = _state.players.find(p => String(p.id) === String(_state.winnerId));
      turnText.textContent = w ? `${w.name} 승리` : '종료';
      return;
    }

    if (!curPlayer) return;
    const isUrgent = _turnTimeLeft > 0 && _turnTimeLeft <= 10;
    if (turnLabel) {
      turnLabel.className = `turn-label ${isMine ? 'my-turn' : 'opp-turn'}${isUrgent ? ' is-time-urgent' : ''}`;
    }
    turnText.textContent = isActualMe
      ? `내 턴 ${_turnTimeLeft}초`
      : (_isDevMode ? `${curPlayer.name} 턴 ${_turnTimeLeft}초` : `${curPlayer.name} ${_turnTimeLeft}초`);

    if (timerFill) {
      const totalMs = TURN_SECONDS * 1000;
      const remMs = (typeof remMsOverride === 'number')
        ? remMsOverride
        : (_turnDeadlineMs > 0 ? Math.max(0, _turnDeadlineMs - Date.now()) : _turnTimeLeft * 1000);
      const pct = Math.max(0, Math.min(100, (remMs / totalMs) * 100));
      timerFill.style.width = `${pct.toFixed(1)}%`;
      timerFill.className = `game-top-timer-fill${isMine ? '' : ' is-opp'}${isUrgent ? ' is-urgent' : ''}`;
    }
  }

  /* ═══════════════════════════════════════════════════════════════════
     6. P2P 메시지 & 스냅샷 & 중도 이탈 처리
     ═══════════════════════════════════════════════════════════════════ */
  function _dispatchAction(payload, actorIdOverride = null) {
    if (_isHost) {
      const actorId = actorIdOverride || (_isDevMode ? (_state.players[_state.currentTurnIdx]?.id || _myId) : _myId);
      _handleAction(payload, actorId);
    } else if (typeof P2P !== 'undefined' && typeof P2P.send === 'function') {
      if (payload.action !== 'call_uno' && payload.action !== 'catch_uno' && payload.action !== 'sort_hand') {
        _pendingActionLock = true;
      }
      P2P.send({
        type: 'colorone_action',
        playerId: _myId,
        payload
      });
    }
  }

  function _onP2PMessage(data, senderId) {
    if (!data || typeof data !== 'object') return;
    if (data.type === 'colorone_action') {
      if (_isHost && data.payload) {
        const verifiedActor = (senderId && senderId !== 'host') ? senderId : data.playerId;
        _handleAction(data.payload, verifiedActor);
      }
    } else if (data.type === 'colorone_sync') {
      if (!_isHost && data.state) {
        _state = data.state;
        _pendingActionLock = false;
        _syncAndRender();
        if (_state.phase === 'gameover') {
          clearInterval(_turnTimer);
          clearTimeout(_botTimer);
          _lastSyncedTimerSeq = -1;
          _scheduleGameOverCallback();
        } else {
          const incomingSeq = typeof _state.turnTimerSeq === 'number' ? _state.turnTimerSeq : _state.eventSeq;
          if (incomingSeq !== _lastSyncedTimerSeq) {
            const sec = (typeof _state.turnRemainingSec === 'number') ? _state.turnRemainingSec : TURN_SECONDS;
            _startTurnTimer(sec);
          }
        }
      }
    }
  }

  function sendSnapshotTo(targetPeerId) {
    if (!_isHost) return;
    if (_state.phase !== 'gameover' && _turnDeadlineMs > 0) {
      _state.turnRemainingSec = Math.max(1, Math.ceil((_turnDeadlineMs - Date.now()) / 1000));
    }
    _broadcastMaskedState(targetPeerId);
  }

  function removePlayer(playerId) {
    if (_state.phase === 'gameover') return;
    const idx = _state.players.findIndex(p => String(p.id) === String(playerId));
    if (idx === -1) return;
    const leaver = _state.players[idx];
    leaver.eliminated = true;
    // 나간 사람의 손패를 버림 더미 아래(덱)로 회수해 카드 부족 방지
    if (leaver.hand && leaver.hand.length > 0) {
      _state.deck.unshift(...leaver.hand);
      leaver.hand = [];
      _shuffle(_state.deck);
    }

    if (_isHost) {
      const alive = _alivePlayers();
      if (alive.length <= 1) {
        _finishGame(alive[0], null, 700);
        return;
      }
      if (idx === _state.currentTurnIdx) {
        clearInterval(_turnTimer);
        clearTimeout(_botTimer);
        _advanceTurnFrom(idx, 1);
      } else {
        _syncAndRender();
      }
    }
  }

  function _escapeHtml(str) {
    return String(str || '').replace(/[&<>"']/g, m => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    })[m]);
  }

  return {
    init,
    destroy,
    sendSnapshotTo,
    removePlayer
  };
})();
if (typeof window !== 'undefined') window.ColorOneGame = ColorOneGame;
