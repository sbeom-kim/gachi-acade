/**
 * colorone.js — 컬러원 (배치 T 다크: 상단 상대 · 중앙 더미 · 4색 도형 카드 손패 · 하단 내 차례/행동 · 우측 무경계 채팅)
 * - 4색마다 색약 대응 도형(빨강 ▲, 파랑 ■, 노랑 ◆, 초록 ●)을 카드 모서리에 표시
 * - 지금 못 내는 카드는 흐리게(.no), 선택한 카드는 들어 올려(.up) "파랑 3을 낼까요?" 안내 후 내기
 * - 표준 108장 · +2/+4 누적 스택 · 뽑은 카드 즉시 내기 · 원! 선언/잡기 · 2~6인 P2P 마스킹(_maskStateForPeer) 유지
 */
const ColorOneGame = (() => {
  'use strict';

  const COLORS = ['red', 'yellow', 'green', 'blue'];
  const COLOR_NAMES = {
    red: '빨강',
    yellow: '노랑',
    green: '초록',
    blue: '파랑',
    wild: '색 고르기'
  };
  const COLOR_CLASS = {
    red: 'co-r',
    blue: 'co-b',
    yellow: 'co-y',
    green: 'co-g',
    wild: 'co-w'
  };
  const SHAPE_SVGS = {
    red: '<svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M8 2l6.5 12h-13z"/></svg>',
    blue: '<svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><rect x="2.5" y="2.5" width="11" height="11"/></svg>',
    yellow: '<svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M8 1l6.5 7L8 15 1.5 8z"/></svg>',
    green: '<svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><circle cx="8" cy="8" r="5.5"/></svg>'
  };
  const COLOR_ORDER = { red: 0, yellow: 1, green: 2, blue: 3, wild: 4 };
  const TURN_SECONDS = 25;
  const INITIAL_HAND_SIZE = 7;

  let _container = null;
  let _rootEl = null;
  let _onResult = null;
  let _context = null;
  let _myId = 'host';
  let _isHost = false;

  let _state = {
    players: [],
    deck: [],
    discardPile: [],
    allCardsMap: {},
    activeColor: 'red',
    direction: 1,
    currentTurnIdx: 0,
    phase: 'play', // 'play' | 'drawn_playable' | 'choose_start_color' | 'gameover'
    drawStack: 0,
    drawnCardId: null,
    winnerId: null,
    finalScores: null,
    lastActionMsg: '',
    eventSeq: 0,
    lastEvent: null,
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

  const _handDragState = {
    cleanup: null,
    dragged: false,
    lastDragMs: 0,
    inertiaRaf: 0,
    snapRaf: 0,
    snapTimer: null,
    centerIdx: 0,
    hasInitCentered: false,
    cachedLayout: null
  };
  let _pendingWildCardId = null;
  let _selectedCardId = null;
  let _lastPlayedOriginRect = null;
  let _isDevMode = false;
  let _lastViewedHandPlayerId = null;
  let _botUnoCatchTimer = null;

  function _escapeHtml(str) {
    if (window.GachiStage && typeof window.GachiStage.escapeHtml === 'function') {
      return window.GachiStage.escapeHtml(str);
    }
    return String(str || '').replace(/[&<>"']/g, (m) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    })[m]);
  }

  function _hasBatchim(word) {
    const s = String(word || '').trim();
    if (!s) return false;
    const ch = s.charAt(s.length - 1);
    const digitBatchim = { '0': true, '1': true, '2': false, '3': true, '4': false, '5': false, '6': true, '7': true, '8': true, '9': false };
    if (Object.prototype.hasOwnProperty.call(digitBatchim, ch)) {
      return digitBatchim[ch];
    }
    const code = ch.charCodeAt(0);
    if (code >= 0xAC00 && code <= 0xD7A3) {
      return (code - 0xAC00) % 28 !== 0;
    }
    return false;
  }

  function _eulReul(word) {
    return `${word}${_hasBatchim(word) ? '을' : '를'}`;
  }

  function _iGa(word) {
    return `${word}${_hasBatchim(word) ? '이' : '가'}`;
  }

  function _cardKoreanName(card) {
    if (!card) return '카드';
    if (card.value === 'wild') return '색 고르기';
    if (card.value === 'wild4') return '색 고르기 +4';
    const cName = COLOR_NAMES[card.color] || '';
    if (card.kind === 'number') return `${cName} ${card.value}`;
    if (card.value === 'skip') return `${cName} 건너뛰기`;
    if (card.value === 'reverse') return `${cName} 방향 바꾸기`;
    if (card.value === 'draw2') return `${cName} +2`;
    return `${cName} ${card.label}`;
  }

  function _topRuleHint(top, activeColor) {
    const cName = COLOR_NAMES[activeColor] || '빨강';
    if (!top || top.kind === 'wild' || top.kind === 'wild4') {
      return `${cName} 카드나 색 고르기 카드를 낼 수 있어요.`;
    }
    let valName = String(top.value);
    if (top.value === 'skip') valName = '건너뛰기';
    else if (top.value === 'reverse') valName = '방향 바꾸기';
    else if (top.value === 'draw2') valName = '+2';
    const orParticle = _hasBatchim(cName) ? '이나' : '나';
    const condParticle = _hasBatchim(valName) ? '이면' : '면';
    return `${cName}${orParticle} ${valName}${condParticle} 낼 수 있어요.`;
  }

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

    COLORS.forEach((color) => {
      addCard(color, 'number', 0, '0', 0);
      for (let n = 1; n <= 9; n++) {
        addCard(color, 'number', n, String(n), n);
        addCard(color, 'number', n, String(n), n);
      }
      for (let copy = 0; copy < 2; copy++) {
        addCard(color, 'action', 'skip', '⊘', 20);
        addCard(color, 'action', 'reverse', '⇄', 20);
        addCard(color, 'action', 'draw2', '+2', 20);
      }
    });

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
    return _state.players.filter((p) => !p.eliminated);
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
    _selectedCardId = null;
    _playedEventSeq = 0;
    _lastReportedTurnId = null;
    _lastNotifiedTurnKey = '';
    _lastSyncedTimerSeq = -1;
    _lastWarnSec = -1;
    clearTimeout(_endTimer);
    clearTimeout(_turnChimeTimer);
    _endResultScheduled = false;
    _sfxTimeoutIds.forEach((id) => clearTimeout(id));
    _sfxTimeoutIds = [];

    _renderShell();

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
    _sfxTimeoutIds.forEach((id) => clearTimeout(id));
    _sfxTimeoutIds = [];
    if (typeof _handDragState.cleanup === 'function') {
      try { _handDragState.cleanup(); } catch (_) {}
      _handDragState.cleanup = null;
    }
    if (_handDragState.inertiaRaf) { cancelAnimationFrame(_handDragState.inertiaRaf); _handDragState.inertiaRaf = 0; }
    if (_handDragState.snapRaf) { cancelAnimationFrame(_handDragState.snapRaf); _handDragState.snapRaf = 0; }
    clearTimeout(_handDragState.snapTimer);
    _handDragState.dragged = false;
    _handDragState.lastDragMs = 0;
    _handDragState.hasInitCentered = false;
    _handDragState.centerIdx = 0;
    _handDragState.cachedLayout = null;
    if (typeof P2P !== 'undefined' && typeof P2P.offMessage === 'function') {
      P2P.offMessage(_onP2PMessage);
    }
    _pendingWildCardId = null;
    _selectedCardId = null;
    _pendingActionLock = false;
    _lastReportedTurnId = null;
    _lastNotifiedTurnKey = '';
    _lastSyncedTimerSeq = -1;
    _rootEl = null;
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

    const players = rawPlayers.map((p) => {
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

    if (firstCard.color === 'wild') {
      _state.phase = 'choose_start_color';
    } else if (firstCard.value === 'skip') {
      _state.currentTurnIdx = _nextAliveIdx(0, 1);
    } else if (firstCard.value === 'reverse') {
      _state.direction = -1;
      _state.currentTurnIdx = _alivePlayers().length === 2
        ? _nextAliveIdx(0, 1)
        : _nextAliveIdx(0, 1, -1);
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
      return _state.players[_state.currentTurnIdx] || _state.players.find((p) => String(p.id) === _myId) || null;
    }
    return _state.players.find((p) => String(p.id) === _myId) || null;
  }

  function _isMyTurn() {
    const cur = _state.players[_state.currentTurnIdx];
    return _state.phase !== 'gameover' && !!cur && (_isDevMode || String(cur.id) === _myId);
  }

  function _handleAction(payload, actorId) {
    if (!_isHost || !payload || _state.phase === 'gameover') return;
    const actor = String(actorId || '');
    const actorIdx = _state.players.findIndex((p) => String(p.id) === actor && !p.eliminated);
    if (actorIdx === -1) return;
    const actorPlayer = _state.players[actorIdx];
    const curPlayer = _state.players[_state.currentTurnIdx];
    const act = payload.action;

    if (act === 'call_uno') {
      if (actorPlayer.hand.length <= 2 && actorPlayer.hand.length >= 1 && !actorPlayer.unoSafe) {
        actorPlayer.unoSafe = true;
        _state.eventSeq++;
        _state.lastEvent = { seq: _state.eventSeq, type: 'uno_call', actorId: actorPlayer.id };
        _syncAndRender();
      }
      return;
    }

    if (act === 'catch_uno') {
      const targetId = String(payload.targetId || '');
      const target = _state.players.find((p) => String(p.id) === targetId && !p.eliminated);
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

    if (act === 'sort_hand') {
      actorPlayer.hand = _sortHandIds(actorPlayer.hand);
      _syncAndRender();
      return;
    }

    if (!curPlayer || String(curPlayer.id) !== actor) return;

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
        _state.phase = 'drawn_playable';
        _state.drawnCardId = cardId;
        _selectedCardId = cardId;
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

    if (act === 'pass_drawn' && _state.phase === 'drawn_playable') {
      clearInterval(_turnTimer);
      clearTimeout(_botTimer);
      _state.drawnCardId = null;
      _selectedCardId = null;
      _state.eventSeq++;
      _state.lastEvent = { seq: _state.eventSeq, type: 'pass', actorId: curPlayer.id };
      _advanceTurnFrom(_state.currentTurnIdx, 1);
      return;
    }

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
      _selectedCardId = null;

      if (curPlayer.hand.length !== 1) {
        curPlayer.unoSafe = false;
      }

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
    _selectedCardId = null;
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
    _selectedCardId = null;
    _state.winnerId = winner ? winner.id : null;

    const scoreRows = _state.players.map((p) => {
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
     4. 턴 타이머 & 스마트 AI 봇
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
    const bots = _state.players.filter((p) => p.isBot && !p.eliminated);
    if (bots.length === 0) return;
    const vulnerable = _state.players.find((p) => !p.eliminated && p.hand.length === 1 && !p.unoSafe);
    if (!vulnerable) return;
    const catcher = bots.find((b) => String(b.id) !== String(vulnerable.id));
    if (!catcher) return;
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
    (handIds || []).forEach((id) => {
      const c = _state.allCardsMap[id];
      if (c && counts[c.color] !== undefined) counts[c.color]++;
    });
    let best = COLORS[0];
    let max = -1;
    COLORS.forEach((c) => {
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

    const playable = bot.hand.filter((id) => _canPlayCard(id));
    if (playable.length === 0) {
      if ((_state.drawStack || 0) > 0) {
        _handleAction({ action: 'accept_stack' }, bot.id);
      } else {
        _handleAction({ action: 'draw' }, bot.id);
      }
      return;
    }

    const nextP = _state.players[_nextAliveIdx(_state.currentTurnIdx, 1)];
    const threatLow = nextP && nextP.hand.length <= 2;
    const scored = playable.map((id) => {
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
    if (bot.hand.length === 2 && Math.random() < 0.72) {
      _handleAction({ action: 'call_uno' }, bot.id);
    }

    const chosenColor = (pick.card.kind === 'wild' || pick.card.kind === 'wild4')
      ? _pickDominantColor(bot.hand.filter((x) => x !== pick.id))
      : undefined;

    _handleAction({ action: 'play_card', cardId: pick.id, chosenColor }, bot.id);
  }

  /* ═══════════════════════════════════════════════════════════════════
     5. GachiStage T 배치 UI 렌더링
     ═══════════════════════════════════════════════════════════════════ */
  function _renderShell() {
    if (!_container) return;

    _container.innerHTML = `
      <div class="g T colorone dark" id="colorone-stage">
        <div class="in">
          <header class="hd">
            <h1>컬러원</h1>
            <button type="button" data-gachi-act="rules">규칙</button>
            <button type="button" class="m" data-gachi-act="chat">채팅</button>
            <button type="button" data-gachi-act="exit">나가기</button>
          </header>
          <div class="op" id="co-op-slot"></div>
          <main class="md" id="co-md-slot"></main>
          <div class="hn" id="co-hn-slot"></div>
          <div class="me" id="co-me-slot"></div>
          <footer class="ac">
            <div class="tm"><i id="co-timer-fill" style="width:100%"></i></div>
            <div class="tt">
              <h2 id="co-prompt-title">준비 중이에요</h2>
              <p id="co-prompt-sub">같은 색이나 같은 숫자 카드를 낼 수 있어요.</p>
            </div>
            <div class="bt" id="co-action-btns"></div>
          </footer>
        </div>

        <div class="co-pick-backdrop hidden" id="co-color-modal">
          <div class="co-pick-card" role="dialog" aria-modal="true" aria-labelledby="co-color-modal-title">
            <div class="co-pick-head">
              <h3 id="co-color-modal-title">색 고르기</h3>
              <button type="button" class="co-pick-close" id="btn-close-co-color">닫기</button>
            </div>
            <div class="co-pick-grid">
              <button type="button" class="co-pick-btn is-red" data-color="red">${SHAPE_SVGS.red}<span>빨강</span></button>
              <button type="button" class="co-pick-btn is-blue" data-color="blue">${SHAPE_SVGS.blue}<span>파랑</span></button>
              <button type="button" class="co-pick-btn is-yellow" data-color="yellow">${SHAPE_SVGS.yellow}<span>노랑</span></button>
              <button type="button" class="co-pick-btn is-green" data-color="green">${SHAPE_SVGS.green}<span>초록</span></button>
            </div>
          </div>
        </div>
      </div>
    `;

    _rootEl = document.getElementById('colorone-stage');
    if (window.GachiStage && _rootEl) {
      window.GachiStage.bindHeaderActions(_rootEl, {
        onRules: () => {
          window.GachiStage.openRulesModal(_rootEl, {
            id: 'colorone-rules-modal',
            title: '컬러원 규칙',
            sections: [
              {
                heading: '목표',
                lines: ['가운데 카드와 색이나 숫자·기호가 같은 카드 또는 색 고르기 카드를 내어 손패를 가장 먼저 비우면 이깁니다.']
              },
              {
                heading: '특수 카드와 누적',
                lines: [
                  '건너뛰기(다음 차례 생략), 방향 바꾸기(진행 방향 반전 · 2인은 건너뛰기), +2, 색 고르기, 색 고르기 +4가 있습니다.',
                  '+2나 +4를 받으면 같은 +2나 +4로 이어서 벌칙을 넘길 수 있고, 낼 카드가 없으면 쌓인 장수만큼 뽑습니다.'
                ]
              },
              {
                heading: '원! 선언',
                lines: ['남은 카드가 2장 → 1장이 될 때 원! 외치기를 누르세요. 외치지 않으면 다른 사람이 잡아 2장을 더 뽑게 만들 수 있습니다.']
              }
            ]
          });
        }
      });
    }

    const colorModal = document.getElementById('co-color-modal');
    const closeColor = document.getElementById('btn-close-co-color');
    if (colorModal) {
      colorModal.querySelectorAll('.co-pick-btn').forEach((btn) => {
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

    _bindHandDragScroll(document.getElementById('co-hn-slot'));
  }

  function _getHandLayout() {
    const handRow = document.getElementById('co-hand-row');
    const handScroll = document.getElementById('co-hn-slot');
    if (!handRow || !handScroll) return _handDragState.cachedLayout;
    const viewPlayer = _getMyPlayer();
    const count = viewPlayer ? viewPlayer.hand.length : 0;
    const boxW = handScroll.clientWidth || 320;
    const isMob = window.innerWidth <= 760;
    const firstCard = handRow.querySelector('.co-hand-btn');
    const measuredW = firstCard && firstCard.offsetWidth > 0 ? firstCard.offsetWidth : 0;
    const cardW = measuredW || (isMob ? (window.innerWidth <= 375 ? 62 : 64) : 116);
    const overlap = count <= 1 ? 0 : (isMob ? -20 : -28);
    const padX = Math.max(16, Math.floor(boxW / 2 - cardW / 2));
    const step = cardW + overlap;
    handRow.style.setProperty('--co-pad-x', `${padX}px`);
    handRow.style.setProperty('--co-card-overlap', `${overlap}px`);
    const lay = { cardW, overlap, padX, boxW, step, count };
    _handDragState.cachedLayout = lay;
    return lay;
  }

  function _getCardCenterScrollLeft(idx, layout) {
    const handScroll = document.getElementById('co-hn-slot');
    const handRow = document.getElementById('co-hand-row');
    const btn = handRow && handRow.querySelectorAll('.co-hand-btn')[idx];
    if (btn && handScroll && btn.offsetWidth > 0) {
      return Math.max(0, Math.round((btn.offsetLeft + btn.offsetWidth / 2) - handScroll.clientWidth / 2));
    }
    if (!layout) return 0;
    const cardCenter = layout.padX + idx * layout.step + layout.cardW / 2;
    return Math.max(0, Math.round(cardCenter - layout.boxW / 2));
  }

  function _applyHandCoverFlow(layoutOverride = null) {
    const handScroll = document.getElementById('co-hn-slot');
    const handRow = document.getElementById('co-hand-row');
    if (!handScroll || !handRow) return;
    const cards = handRow.querySelectorAll('.co-hand-btn');
    if (!cards.length) return;
    const layout = layoutOverride || _handDragState.cachedLayout || _getHandLayout();
    if (!layout) return;

    const boxW = handScroll.clientWidth || layout.boxW || 320;
    const centerX = handScroll.scrollLeft + boxW / 2;
    const maxRange = Math.max(layout.cardW * 2.2, 150);

    let closestIdx = 0;
    let closestAbsDx = Infinity;
    cards.forEach((cardEl, idx) => {
      const cardCenter = (cardEl.offsetParent === handRow && cardEl.offsetWidth > 0)
        ? (cardEl.offsetLeft + cardEl.offsetWidth / 2)
        : (layout.padX + idx * layout.step + layout.cardW / 2);
      const dx = cardCenter - centerX;
      const absDx = Math.abs(dx);
      if (absDx < closestAbsDx) {
        closestAbsDx = absDx;
        closestIdx = idx;
      }
      const norm = Math.min(1, absDx / maxRange);
      const focus = Math.pow(Math.cos((norm * Math.PI) / 2), 1.5);
      const playable = !cardEl.classList.contains('no');
      const scale = 0.84 + 0.28 * focus;
      const liftY = 4 - 16 * focus + (playable ? -4 : 0);
      const rot = Math.max(-7, Math.min(7, (dx / Math.max(36, layout.cardW)) * 2.8));
      cardEl.style.setProperty('--cf-scale', scale.toFixed(3));
      cardEl.style.setProperty('--cf-y', `${liftY.toFixed(1)}px`);
      cardEl.style.setProperty('--cf-rot', `${rot.toFixed(2)}deg`);
      cardEl.style.zIndex = String(Math.round(10 + 40 * focus));
      cardEl.classList.toggle('is-center-card', focus > 0.72);
    });
    _handDragState.centerIdx = closestIdx;
  }

  function _scrollCardToCenter(idx, smooth = true) {
    const handScroll = document.getElementById('co-hn-slot');
    const layout = _getHandLayout();
    if (!handScroll || !layout) return;
    const clampedIdx = Math.max(0, Math.min(Math.max(0, layout.count - 1), idx));
    _handDragState.centerIdx = clampedIdx;
    const maxS = Math.max(0, handScroll.scrollWidth - handScroll.clientWidth);
    const targetLeft = Math.max(0, Math.min(maxS, _getCardCenterScrollLeft(clampedIdx, layout)));
    if (!smooth) {
      handScroll.scrollLeft = targetLeft;
      _applyHandCoverFlow(layout);
      return;
    }
    if (_handDragState.snapRaf) cancelAnimationFrame(_handDragState.snapRaf);
    const startLeft = handScroll.scrollLeft;
    const startTs = Date.now();
    const step = () => {
      if (!_container) { _handDragState.snapRaf = 0; return; }
      const p = Math.min(1, (Date.now() - startTs) / 210);
      const ease = 1 - Math.pow(1 - p, 3);
      handScroll.scrollLeft = startLeft + (targetLeft - startLeft) * ease;
      _applyHandCoverFlow(layout);
      _handDragState.snapRaf = p < 1 ? requestAnimationFrame(step) : 0;
    };
    _handDragState.snapRaf = requestAnimationFrame(step);
  }

  function _snapToNearestCard() {
    _applyHandCoverFlow();
    _scrollCardToCenter(_handDragState.centerIdx, true);
  }

  function _bindHandDragScroll(handScroll) {
    if (typeof _handDragState.cleanup === 'function') {
      try { _handDragState.cleanup(); } catch (_) {}
      _handDragState.cleanup = null;
    }
    if (!handScroll) return;

    let pointerDown = false;
    let pointerId = null;
    let startX = 0;
    let startScrollLeft = 0;
    let samples = [];

    const stopInertia = () => {
      if (_handDragState.inertiaRaf) { cancelAnimationFrame(_handDragState.inertiaRaf); _handDragState.inertiaRaf = 0; }
      if (_handDragState.snapRaf) { cancelAnimationFrame(_handDragState.snapRaf); _handDragState.snapRaf = 0; }
      clearTimeout(_handDragState.snapTimer);
    };

    const startInertia = (vx) => {
      stopInertia();
      if (Math.abs(vx) < 0.08) { _snapToNearestCard(); return; }
      let vel = Math.max(-2.6, Math.min(2.6, vx));
      let lastTs = Date.now();
      const tick = () => {
        if (!_container || pointerDown) { _handDragState.inertiaRaf = 0; return; }
        const now = Date.now();
        const dt = Math.min(40, Math.max(8, now - lastTs));
        lastTs = now;
        const maxS = Math.max(0, handScroll.scrollWidth - handScroll.clientWidth);
        const nextLeft = handScroll.scrollLeft - vel * dt;
        if (nextLeft <= 0 || nextLeft >= maxS) {
          handScroll.scrollLeft = Math.max(0, Math.min(maxS, nextLeft));
          _applyHandCoverFlow();
          _handDragState.inertiaRaf = 0;
          _snapToNearestCard();
          return;
        }
        handScroll.scrollLeft = nextLeft;
        _applyHandCoverFlow();
        vel *= Math.pow(0.92, dt / 16);
        if (Math.abs(vel) < 0.06) {
          _handDragState.inertiaRaf = 0;
          _snapToNearestCard();
          return;
        }
        _handDragState.inertiaRaf = requestAnimationFrame(tick);
      };
      _handDragState.inertiaRaf = requestAnimationFrame(tick);
    };

    const onPointerDown = (e) => {
      if (!e) return;
      stopInertia();
      _handDragState.dragged = false;
      if (e.pointerType === 'touch') return;
      if (typeof e.button === 'number' && e.button !== 0) return;
      pointerDown = true;
      pointerId = e.pointerId;
      startX = e.clientX;
      startScrollLeft = handScroll.scrollLeft;
      samples = [{ x: startX, t: Date.now() }];
    };

    const onPointerMove = (e) => {
      if (!pointerDown || (pointerId !== null && e.pointerId !== pointerId)) return;
      const dx = e.clientX - startX;
      if (Math.abs(dx) >= 6) {
        _handDragState.dragged = true;
        _handDragState.lastDragMs = Date.now();
        handScroll.classList.add('is-dragging');
      }
      if (_handDragState.dragged) {
        const maxS = Math.max(0, handScroll.scrollWidth - handScroll.clientWidth);
        handScroll.scrollLeft = Math.max(0, Math.min(maxS, startScrollLeft - dx));
        _applyHandCoverFlow();
        const now = Date.now();
        samples.push({ x: e.clientX, t: now });
        while (samples.length > 4 && now - samples[0].t > 90) samples.shift();
      }
    };

    const onPointerUp = (e) => {
      if (!pointerDown || (pointerId !== null && e && e.pointerId !== pointerId)) return;
      pointerDown = false;
      pointerId = null;
      handScroll.classList.remove('is-dragging');
      if (_handDragState.dragged) {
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

    let touching = false;
    let touchStartX = 0;
    const onTouchStart = (e) => {
      stopInertia();
      _handDragState.dragged = false;
      touching = true;
      if (e.touches && e.touches[0]) touchStartX = e.touches[0].clientX;
    };
    const onTouchMove = (e) => {
      if (e.touches && e.touches[0] && Math.abs(e.touches[0].clientX - touchStartX) >= 8) {
        _handDragState.dragged = true;
        _handDragState.lastDragMs = Date.now();
      }
    };
    const onTouchEnd = () => {
      touching = false;
      clearTimeout(_handDragState.snapTimer);
      _handDragState.snapTimer = setTimeout(() => {
        if (!touching && !pointerDown && !_handDragState.inertiaRaf) _snapToNearestCard();
      }, 130);
    };
    const onScroll = () => {
      _applyHandCoverFlow();
      if (!pointerDown && !_handDragState.inertiaRaf && !_handDragState.snapRaf) {
        clearTimeout(_handDragState.snapTimer);
        _handDragState.snapTimer = setTimeout(() => {
          if (!touching && !pointerDown && !_handDragState.inertiaRaf) _snapToNearestCard();
        }, 140);
      }
    };
    const onWheel = (e) => {
      const maxS = Math.max(0, handScroll.scrollWidth - handScroll.clientWidth);
      if (maxS <= 0) return;
      if (Math.abs(e.deltaY) > Math.abs(e.deltaX) && e.deltaY !== 0) {
        e.preventDefault();
        stopInertia();
        handScroll.scrollLeft = Math.max(0, Math.min(maxS, handScroll.scrollLeft + e.deltaY * 0.9));
        _applyHandCoverFlow();
        clearTimeout(_handDragState.snapTimer);
        _handDragState.snapTimer = setTimeout(() => _snapToNearestCard(), 160);
      }
    };

    handScroll.addEventListener('pointerdown', onPointerDown);
    handScroll.addEventListener('touchstart', onTouchStart, { passive: true });
    handScroll.addEventListener('touchmove', onTouchMove, { passive: true });
    handScroll.addEventListener('touchend', onTouchEnd, { passive: true });
    handScroll.addEventListener('touchcancel', onTouchEnd, { passive: true });
    handScroll.addEventListener('scroll', onScroll, { passive: true });
    handScroll.addEventListener('wheel', onWheel, { passive: false });
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);

    let lastObservedW = handScroll.clientWidth || 0;
    const ro = (typeof ResizeObserver !== 'undefined')
      ? new ResizeObserver(() => {
          const w = handScroll.clientWidth || 0;
          if (w > 0 && Math.abs(w - lastObservedW) > 2) {
            lastObservedW = w;
            _scrollCardToCenter(_handDragState.centerIdx, false);
          } else {
            _applyHandCoverFlow();
          }
        })
      : null;
    if (ro) ro.observe(handScroll);

    _handDragState.cleanup = () => {
      stopInertia();
      if (ro) { try { ro.disconnect(); } catch (_) {} }
      handScroll.removeEventListener('pointerdown', onPointerDown);
      handScroll.removeEventListener('touchstart', onTouchStart);
      handScroll.removeEventListener('touchmove', onTouchMove);
      handScroll.removeEventListener('touchend', onTouchEnd);
      handScroll.removeEventListener('touchcancel', onTouchEnd);
      handScroll.removeEventListener('scroll', onScroll);
      handScroll.removeEventListener('wheel', onWheel);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
    };
  }

  function _openColorModal(isStartChoice = false) {
    const modal = document.getElementById('co-color-modal');
    const titleEl = document.getElementById('co-color-modal-title');
    const closeBtn = document.getElementById('btn-close-co-color');
    if (!modal) return;
    if (titleEl) titleEl.textContent = isStartChoice ? '시작 색 고르기' : '바꿀 색 고르기';
    if (closeBtn) closeBtn.classList.toggle('hidden', !!isStartChoice);
    modal.classList.remove('hidden');
  }

  function _closeColorModal() {
    _pendingWildCardId = null;
    const modal = document.getElementById('co-color-modal');
    if (modal) modal.classList.add('hidden');
  }

  function _renderCardFace(card) {
    if (!card) return '<span class="cd bk"></span>';
    const colorCls = COLOR_CLASS[card.color] || 'co-w';

    if (card.color === 'wild') {
      if (card.value === 'wild4') {
        return `<span class="cd co co-w is-two-char" aria-label="색 고르기 +4"><span class="n">+4</span><span class="co-w-quad has-txt" aria-hidden="true"><span class="co-r"></span><span class="co-b"></span><span class="co-y"></span><span class="co-g"></span></span></span>`;
      }
      return '<span class="cd co co-w" aria-label="색 고르기"><span class="co-w-quad" aria-hidden="true"><span class="co-r"></span><span class="co-b"></span><span class="co-y"></span><span class="co-g"></span></span></span>';
    }

    const shapeHtml = SHAPE_SVGS[card.color] ? `<i>${SHAPE_SVGS[card.color]}</i>` : '';
    let bodyHtml = '';
    let extraCls = '';
    if (card.value === 'skip') {
      bodyHtml = '<svg class="co-sym-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" aria-label="건너뛰기"><circle cx="12" cy="12" r="9"/><path d="M6 18L18 6"/></svg>';
    } else if (card.value === 'reverse') {
      bodyHtml = '<svg class="co-sym-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8" aria-label="방향 바꾸기"><path d="M3 8h15l-4-4M21 16H6l4 4"/></svg>';
    } else if (card.value === 'draw2') {
      bodyHtml = '<span class="n">+2</span>';
      extraCls = ' is-two-char';
    } else {
      bodyHtml = `<span class="n">${_escapeHtml(String(card.value))}</span>`;
    }

    return `<span class="cd co ${colorCls}${extraCls}" aria-label="${_escapeHtml(_cardKoreanName(card))}">${shapeHtml}${bodyHtml}</span>`;
  }

  function _playSelectedOrOpenWild(cid) {
    if (!cid || !_canPlayCard(cid)) return;
    const btn = document.querySelector(`#co-hand-row .co-hand-btn[data-cid="${CSS && CSS.escape ? CSS.escape(cid) : cid}"]`)
      || document.querySelector('#co-hand-row .co-hand-btn.is-center-card')
      || document.getElementById('co-hn-slot');
    if (btn) _lastPlayedOriginRect = btn.getBoundingClientRect();
    const card = _state.allCardsMap[cid];
    if (card && (card.kind === 'wild' || card.kind === 'wild4')) {
      _pendingWildCardId = cid;
      if (window.Sound && typeof Sound.playPop === 'function') Sound.playPop();
      _openColorModal(false);
      return;
    }
    _dispatchAction({ action: 'play_card', cardId: cid });
  }

  function _playCardFlyAnim(ev, fromRectOverride) {
    if (!ev || ev.type !== 'play' || !ev.cardId) return;
    const card = _state.allCardsMap && _state.allCardsMap[ev.cardId];
    const targetCard = document.querySelector('#co-discard-slot .cd');
    if (!card || !targetCard) return;

    const toRect = targetCard.getBoundingClientRect();
    if (!toRect.width || !toRect.height) return;

    const fromRect = fromRectOverride && fromRectOverride.width > 0 ? fromRectOverride : null;
    if (!fromRect) return;

    const flyer = document.createElement('div');
    flyer.className = 'co-fly-card';
    flyer.innerHTML = _renderCardFace(card);
    flyer.style.left = `${Math.round(toRect.left)}px`;
    flyer.style.top = `${Math.round(toRect.top)}px`;
    flyer.style.width = `${Math.round(toRect.width)}px`;
    flyer.style.height = `${Math.round(toRect.height)}px`;
    const root = document.getElementById('colorone-stage') || document.body;
    root.appendChild(flyer);

    const dx = Math.round((fromRect.left + fromRect.width * 0.5) - (toRect.left + toRect.width * 0.5));
    const dy = Math.round((fromRect.top + fromRect.height * 0.5) - (toRect.top + toRect.height * 0.5));
    const scaleStart = Math.max(0.42, Math.min(1.12, fromRect.width / toRect.width));
    const isOpp = !(_isDevMode ? false : (String(ev.actorId) === _myId));
    const startRot = isOpp ? -10 : 6;

    const finishLand = () => {
      try { flyer.remove(); } catch (_) {}
      const landed = document.querySelector('#co-discard-slot .cd');
      if (landed) {
        landed.classList.remove('is-land-pop');
        void landed.offsetWidth;
        landed.classList.add('is-land-pop');
      }
    };

    if (typeof flyer.animate === 'function') {
      const anim = flyer.animate([
        { transform: `translate(${dx}px, ${dy}px) scale(${scaleStart.toFixed(2)}) rotate(${startRot}deg)`, opacity: 0.92 },
        { transform: 'translate(0px, 0px) scale(1) rotate(0deg)', opacity: 1 }
      ], {
        duration: isOpp ? 380 : 300,
        easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
        fill: 'forwards'
      });
      anim.onfinish = finishLand;
      anim.oncancel = finishLand;
      setTimeout(finishLand, 460);
    } else {
      finishLand();
    }
  }

  function _syncAndRender() {
    if (!_container) return;
    const isNewEv = _state.eventSeq > _playedEventSeq;
    let preFromRect = null;
    if (isNewEv && _state.lastEvent && _state.lastEvent.type === 'play') {
      const ev = _state.lastEvent;
      if (_lastPlayedOriginRect && (String(ev.actorId) === _myId || _isDevMode)) {
        preFromRect = _lastPlayedOriginRect;
      } else {
        const oppEl = document.querySelector(`#co-op-slot .seat[data-pid="${CSS && CSS.escape ? CSS.escape(String(ev.actorId)) : String(ev.actorId)}"] .hl`)
          || document.querySelector(`#co-op-slot .seat[data-pid="${CSS && CSS.escape ? CSS.escape(String(ev.actorId)) : String(ev.actorId)}"]`);
        if (oppEl) preFromRect = oppEl.getBoundingClientRect();
        else if (String(ev.actorId) === _myId) {
          const myCard = document.querySelector('#co-hand-row .co-hand-btn.is-center-card') || document.getElementById('co-hn-slot');
          if (myCard) preFromRect = myCard.getBoundingClientRect();
        }
      }
      _lastPlayedOriginRect = null;
    }

    _renderStage();

    if (isNewEv && _state.lastEvent && _state.lastEvent.type === 'play') {
      _playCardFlyAnim(_state.lastEvent, preFromRect);
    }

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

  function _renderStage() {
    if (!_container || !window.GachiStage) return;

    const dirMeta = document.getElementById('co-dir-meta');
    if (dirMeta) {
      dirMeta.textContent = _state.direction === 1 ? '시계 방향' : '반시계 방향';
    }

    const viewPlayer = _getMyPlayer();
    const myTurn = _isMyTurn();
    const meIdStr = viewPlayer ? String(viewPlayer.id) : '';
    if (_lastViewedHandPlayerId !== meIdStr) {
      _lastViewedHandPlayerId = meIdStr;
      _pendingWildCardId = null;
      _selectedCardId = null;
    }

    // 선택 카드 유효성 정리
    if (!myTurn || !viewPlayer || !_selectedCardId || !viewPlayer.hand.includes(_selectedCardId)) {
      _selectedCardId = null;
    } else if (_state.phase === 'drawn_playable' && _selectedCardId !== _state.drawnCardId) {
      _selectedCardId = _state.drawnCardId;
    } else if (!_canPlayCard(_selectedCardId)) {
      _selectedCardId = null;
    }
    if (myTurn && _state.phase === 'drawn_playable' && _state.drawnCardId && viewPlayer && viewPlayer.hand.includes(_state.drawnCardId)) {
      _selectedCardId = _state.drawnCardId;
    }

    _renderOpponents(viewPlayer);
    _renderCenterTable(viewPlayer, myTurn);
    _renderHand(viewPlayer, myTurn);
    _renderMeSeat(viewPlayer, myTurn);
    _renderActionBar(viewPlayer, myTurn);
    _updateTurnHud();
    if (_state.phase !== 'choose_start_color' && !_pendingWildCardId) {
      _closeColorModal();
    }
  }

  function _renderOpponents(viewPlayer) {
    const opSlot = document.getElementById('co-op-slot');
    if (!opSlot) return;

    const myIdx = viewPlayer ? _state.players.findIndex((p) => String(p.id) === String(viewPlayer.id)) : -1;
    const ordered = [];
    const total = _state.players.length;
    if (myIdx >= 0) {
      for (let offset = 1; offset < total; offset++) {
        ordered.push(_state.players[(myIdx + offset) % total]);
      }
    } else {
      ordered.push(..._state.players);
    }

    const curPlayer = _state.players[_state.currentTurnIdx];
    const nextIdx = _nextAliveIdx(_state.currentTurnIdx, 1);
    const nextPlayer = _state.players[nextIdx];
    const lastEv = _state.lastEvent;

    opSlot.innerHTML = ordered.map((p) => {
      const pid = String(p.id);
      const isTurn = _state.phase !== 'gameover' && curPlayer && String(curPlayer.id) === pid;
      const isWin = _state.phase === 'gameover' && _state.winnerId && String(_state.winnerId) === pid;
      const isUnoVuln = !p.eliminated && p.hand.length === 1 && !p.unoSafe;
      const isUnoSafe = !p.eliminated && p.hand.length === 1 && p.unoSafe;

      let subText = '';
      if (p.eliminated) subText = '나갔어요';
      else if (isWin) subText = '이겼어요';
      else if (isUnoVuln) subText = '원! 미선언';
      else if (isUnoSafe) subText = '원! 외쳤어요';
      else if (isTurn) subText = '고르는 중';
      else if (lastEv && lastEv.type === 'play' && String(lastEv.actorId) === pid) subText = '방금 냈어요';
      else if (nextPlayer && String(nextPlayer.id) === pid && total > 2) subText = '다음 차례';
      else subText = '기다리는 중';

      const miniCount = Math.min(6, p.hand.length);
      let backsHtml = '';
      for (let i = 0; i < miniCount; i++) {
        backsHtml += '<span class="cd bk s"></span>';
      }

      const strip = window.GachiStage.renderPlayerStrip({
        player: p,
        subText,
        bigHtml: `${p.hand.length}<small>장</small>`,
        isTurn,
        isOut: !!p.eliminated
      });
      return strip.replace('<div class="seat">', `<div class="seat" data-pid="${_escapeHtml(pid)}"><div class="hl">${backsHtml}</div>`);
    }).join('');
  }

  function _renderCenterTable(viewPlayer, myTurn) {
    const mdSlot = document.getElementById('co-md-slot');
    if (!mdSlot) return;

    const activeColor = COLORS.includes(_state.activeColor) ? _state.activeColor : 'red';
    const top = _getTopDiscard();
    const drawStack = _state.drawStack || 0;
    const canDraw = myTurn && _state.phase === 'play' && !_pendingActionLock;
    const hasPlayable = Boolean(viewPlayer && Array.isArray(viewPlayer.hand) && viewPlayer.hand.some((id) => _canPlayCard(id)));
    const needsDraw = canDraw && !hasPlayable;
    const isCw = _state.direction === 1;
    const dirLabel = isCw ? '시계 방향' : '반시계 방향';

    const colorCaption = drawStack > 0
      ? `${COLOR_NAMES[activeColor]} · +${drawStack}장 쌓임`
      : `${COLOR_NAMES[activeColor]} 차례`;

    const dirIconSvg = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 0 0-15.36-6.36L3 8"/><path d="M3 3v5h5"/><path d="M3 12a9 9 0 0 0 15.36 6.36L21 16"/><path d="M21 21v-5h-5"/></svg>`;

    mdSlot.innerHTML = `
      <div class="co-center-wrap">
        <div class="co-dir-indicator ${isCw ? 'is-cw' : 'is-ccw'} is-${activeColor}" id="co-dir-indicator" role="img" aria-label="진행 방향: ${dirLabel}" title="${dirLabel}">
          ${dirIconSvg}
        </div>
        <div class="piles">
          <div>
            <button type="button" class="co-pile-btn${needsDraw ? ' needs-draw' : ''}" id="btn-co-draw" aria-label="${drawStack > 0 ? `+${drawStack}장 받기` : '한 장 뽑기'}"${canDraw ? '' : ' disabled'}>
              <span class="cd bk"></span>
            </button>
            <p>${_state.deck.length}장</p>
          </div>
          <div id="co-discard-slot">
            ${_renderCardFace(top)}
            <p>${colorCaption}</p>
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
  }

  function _renderHand(viewPlayer, myTurn) {
    const hnSlot = document.getElementById('co-hn-slot');
    if (!hnSlot) return;

    if (!viewPlayer) {
      hnSlot.innerHTML = '<div class="hand cof"></div>';
      return;
    }

    const canChooseDrawnOnly = _state.phase === 'drawn_playable';
    const cardsHtml = viewPlayer.hand.map((cid) => {
      const card = _state.allCardsMap[cid];
      if (!card) return '';
      let playable = false;
      if (myTurn && !_pendingActionLock) {
        if (canChooseDrawnOnly) {
          playable = cid === _state.drawnCardId;
        } else if (_state.phase === 'play') {
          playable = _canPlayCard(cid);
        }
      }
      const isSelected = myTurn && _selectedCardId === cid && playable;
      const isDimmed = myTurn && !playable;
      return `
        <button type="button"
          class="co-hand-btn${isSelected ? ' up' : ''}${isDimmed ? ' no' : ''}"
          data-cid="${_escapeHtml(cid)}"
          aria-pressed="${isSelected ? 'true' : 'false'}"
          aria-label="${_escapeHtml(_cardKoreanName(card))}${isDimmed ? ' (낼 수 없음)' : ''}">
          ${_renderCardFace(card)}
        </button>
      `;
    }).join('');

    hnSlot.innerHTML = `<div class="hand cof" id="co-hand-row">${cardsHtml}</div>`;
    const layout = _getHandLayout();
    if (layout) {
      let targetIdx = _handDragState.centerIdx;
      if (!_handDragState.hasInitCentered) {
        targetIdx = Math.floor(Math.max(0, viewPlayer.hand.length - 1) / 2);
        _handDragState.hasInitCentered = true;
      } else {
        targetIdx = Math.max(0, Math.min(viewPlayer.hand.length - 1, targetIdx));
      }
      _handDragState.centerIdx = targetIdx;
      const maxS = Math.max(0, hnSlot.scrollWidth - hnSlot.clientWidth);
      hnSlot.scrollLeft = Math.max(0, Math.min(maxS, _getCardCenterScrollLeft(targetIdx, layout)));
    }
    _applyHandCoverFlow(layout);
    requestAnimationFrame(() => _applyHandCoverFlow(_getHandLayout()));

    hnSlot.querySelectorAll('.co-hand-btn[data-cid]').forEach((btn, idx) => {
      btn.addEventListener('click', () => {
        if (_handDragState.dragged || (Date.now() - _handDragState.lastDragMs < 140)) {
          _handDragState.dragged = false;
          return;
        }
        const cid = btn.dataset.cid;
        const lay = _getHandLayout();
        if (lay) {
          const centerX = hnSlot.scrollLeft + lay.boxW / 2;
          const cardCenter = (btn.offsetParent === hnSlot.firstElementChild && btn.offsetWidth > 0)
            ? (btn.offsetLeft + btn.offsetWidth / 2)
            : (lay.padX + idx * lay.step + lay.cardW / 2);
          if (Math.abs(cardCenter - centerX) > lay.step * 0.9) {
            _scrollCardToCenter(idx, true);
            if (window.Sound && typeof Sound.playCardSelect === 'function') Sound.playCardSelect();
            return;
          }
        }
        if (!myTurn || _pendingActionLock || (_state.phase !== 'play' && _state.phase !== 'drawn_playable')) {
          _scrollCardToCenter(idx, true);
          return;
        }
        if (canChooseDrawnOnly && cid !== _state.drawnCardId) return;
        if (!_canPlayCard(cid)) {
          if (window.Sound && typeof Sound.playTileInvalid === 'function') Sound.playTileInvalid();
          return;
        }
        _handDragState.centerIdx = idx;
        _playSelectedOrOpenWild(cid);
      });
    });
  }

  function _renderMeSeat(viewPlayer, myTurn) {
    const meSlot = document.getElementById('co-me-slot');
    if (!meSlot) return;

    const realMe = _state.players.find((p) => String(p.id) === _myId);
    const isSpectator = !_isDevMode && (!!(_context && _context.isSpectator) || !realMe);
    const target = viewPlayer || _state.players[0];
    if (!target) {
      meSlot.innerHTML = '';
      return;
    }

    let meSub = '';
    if (_state.phase === 'gameover') {
      meSub = _state.winnerId && String(_state.winnerId) === String(target.id) ? '이겼어요' : '경기 종료';
    } else if (target.unoSafe && target.hand.length <= 2) {
      meSub = '원! 외쳤어요';
    } else if (target.hand.length === 1 && !target.unoSafe) {
      meSub = '원! 외쳐 주세요';
    } else if (isSpectator) {
      meSub = '관전 중';
    }

    meSlot.innerHTML = window.GachiStage.renderPlayerStrip({
      player: target,
      nameOverride: isSpectator ? target.name : (_isDevMode ? target.name : '나'),
      subText: meSub,
      bigHtml: `${target.hand.length}<small>장</small>`,
      isTurn: myTurn && _state.phase !== 'gameover',
      isOut: !!target.eliminated
    });
  }

  function _renderActionBar(viewPlayer, myTurn) {
    const titleEl = document.getElementById('co-prompt-title');
    const subEl = document.getElementById('co-prompt-sub');
    const btnsEl = document.getElementById('co-action-btns');
    if (!titleEl || !subEl || !btnsEl) return;

    const curPlayer = _state.players[_state.currentTurnIdx];
    const top = _getTopDiscard();
    const activeColor = COLORS.includes(_state.activeColor) ? _state.activeColor : 'red';
    const drawStack = _state.drawStack || 0;

    if (_state.phase === 'gameover') {
      const winner = _state.players.find((p) => String(p.id) === String(_state.winnerId));
      titleEl.textContent = winner ? `${_iGa(winner.name)} 이겼어요` : '경기가 끝났어요';
      const summary = Array.isArray(_state.finalScores)
        ? _state.finalScores.map((r) => `${r.name} ${r.cardCount}장`).join(' · ')
        : '잠시 후 결과 화면으로 넘어갑니다.';
      subEl.textContent = summary;
      btnsEl.innerHTML = '';
      return;
    }

    const myHasPlayable = viewPlayer && viewPlayer.hand.some((id) => {
      if (_state.phase === 'drawn_playable') return id === _state.drawnCardId && _canPlayCard(id);
      return _canPlayCard(id);
    });

    if (myTurn) {
      if (_state.phase === 'choose_start_color') {
        titleEl.textContent = '시작할 색을 골라 주세요';
        subEl.textContent = '첫 카드가 색 고르기 카드예요.';
      } else if (_state.phase === 'drawn_playable' && _state.drawnCardId) {
        const dc = _state.allCardsMap[_state.drawnCardId];
        titleEl.textContent = `뽑은 ${_eulReul(_cardKoreanName(dc))} 바로 낼까요?`;
        subEl.textContent = '내거나 안 내고 넘길 수 있어요.';
      } else if (drawStack > 0) {
        if (_selectedCardId && _state.allCardsMap[_selectedCardId]) {
          titleEl.textContent = `${_eulReul(_cardKoreanName(_state.allCardsMap[_selectedCardId]))} 이어 낼까요?`;
          subEl.textContent = `이어 내면 다음 사람이 더 많이 뽑아요 (현재 +${drawStack}장).`;
        } else {
          titleEl.textContent = myHasPlayable ? `+${drawStack}장 공격! 이어 낼까요?` : `+${drawStack}장을 뽑아야 해요`;
          subEl.textContent = myHasPlayable ? '+2나 +4 카드를 눌러 이어 내거나 그냥 받을 수 있어요.' : '이어 낼 카드가 없어서 쌓인 카드를 받아요.';
        }
      } else if (_selectedCardId && _state.allCardsMap[_selectedCardId]) {
        titleEl.textContent = `${_eulReul(_cardKoreanName(_state.allCardsMap[_selectedCardId]))} 낼까요?`;
        subEl.textContent = _topRuleHint(top, activeColor);
      } else if (myHasPlayable) {
        titleEl.textContent = '낼 카드를 골라 주세요';
        subEl.textContent = _topRuleHint(top, activeColor);
      } else {
        titleEl.textContent = '낼 수 있는 카드가 없어요';
        subEl.textContent = '더미에서 한 장 뽑아 보세요.';
      }
    } else {
      titleEl.textContent = curPlayer ? `${curPlayer.name} 차례예요` : '차례를 기다리고 있어요';
      subEl.textContent = drawStack > 0
        ? `현재 +${drawStack}장이 쌓여 있어요.`
        : _topRuleHint(top, activeColor);
    }

    const parts = [];

    // 1) 원! 외치기 버튼
    if (viewPlayer && !viewPlayer.eliminated) {
      const canShoutUno = (viewPlayer.hand.length === 1 && !viewPlayer.unoSafe) ||
        (viewPlayer.hand.length === 2 && myTurn && myHasPlayable && !viewPlayer.unoSafe);
      if (canShoutUno) {
        parts.push('<button type="button" class="al" id="btn-co-shout-uno">원! 외치기</button>');
      }
    }

    // 2) 다른 사람 원! 미선언 잡기 (+2)
    const catchTarget = viewPlayer
      ? _state.players.find((p) => String(p.id) !== String(viewPlayer.id) && !p.eliminated && p.hand.length === 1 && !p.unoSafe)
      : null;
    if (catchTarget) {
      parts.push(`<button type="button" class="al" id="btn-co-catch-uno" data-tid="${_escapeHtml(catchTarget.id)}">${_escapeHtml(catchTarget.name)} 잡기</button>`);
      if (_isDevMode) {
        parts.push(`<button type="button" class="tx" id="btn-co-dev-late-uno" data-tid="${_escapeHtml(catchTarget.id)}">${_escapeHtml(catchTarget.name)} 원!</button>`);
      }
    }

    // 3) 필수 선택 버튼만 유지 (내기 / 한 장 뽑기 / 정렬 버튼 제거: 카드를 직접 눌러 내고, 더미를 눌러 뽑음)
    if (myTurn && !_pendingActionLock) {
      if (_state.phase === 'drawn_playable') {
        parts.push('<button type="button" class="al" id="btn-co-pass-drawn">넘기기</button>');
      } else if (_state.phase === 'play' && drawStack > 0) {
        parts.push(`<button type="button" class="al" id="btn-co-accept-stack">+${drawStack}장 받기</button>`);
      }
    }

    btnsEl.innerHTML = parts.join('');

    const sortBtn = document.getElementById('btn-co-sort');
    if (sortBtn) {
      sortBtn.addEventListener('click', () => {
        const me = _getMyPlayer();
        if (!me || me.hand.length <= 1) return;
        if (window.Sound && typeof Sound.playCardSort === 'function') Sound.playCardSort();
        else if (window.Sound && typeof Sound.playTileSort === 'function') Sound.playTileSort();
        if (_isHost) {
          _dispatchAction({ action: 'sort_hand' });
        } else {
          me.hand = _sortHandIds(me.hand);
          _renderStage();
          _dispatchAction({ action: 'sort_hand' });
        }
      });
    }

    const drawActBtn = document.getElementById('btn-co-draw-act');
    if (drawActBtn) {
      drawActBtn.addEventListener('click', () => {
        if (_pendingActionLock) return;
        if (window.Sound && typeof Sound.playCardSelect === 'function') Sound.playCardSelect();
        _dispatchAction({ action: 'draw' });
      });
    }

    const acceptStackBtn = document.getElementById('btn-co-accept-stack');
    if (acceptStackBtn) {
      acceptStackBtn.addEventListener('click', () => {
        if (_pendingActionLock) return;
        if (window.Sound && typeof Sound.playCardSelect === 'function') Sound.playCardSelect();
        _dispatchAction({ action: 'accept_stack' });
      });
    }

    const passBtn = document.getElementById('btn-co-pass-drawn');
    if (passBtn) {
      passBtn.addEventListener('click', () => {
        if (_pendingActionLock) return;
        if (window.Sound && typeof Sound.playCardPass === 'function') Sound.playCardPass();
        else if (window.Sound && typeof Sound.playClick === 'function') Sound.playClick();
        _dispatchAction({ action: 'pass_drawn' });
      });
    }

    const playBtn = document.getElementById('btn-co-play');
    if (playBtn) {
      playBtn.addEventListener('click', () => {
        if (_pendingActionLock || !_selectedCardId) return;
        _playSelectedOrOpenWild(_selectedCardId);
      });
    }

    const unoBtn = document.getElementById('btn-co-shout-uno');
    if (unoBtn) {
      unoBtn.addEventListener('click', () => {
        if (window.Sound && typeof Sound.playUnoShout === 'function') Sound.playUnoShout();
        else if (window.Sound && typeof Sound.playComboAnnouncement === 'function') Sound.playComboAnnouncement(2);
        _dispatchAction({ action: 'call_uno' });
      });
    }

    const catchBtn = document.getElementById('btn-co-catch-uno');
    if (catchBtn) {
      catchBtn.addEventListener('click', () => {
        if (window.Sound && typeof Sound.playUnoCatch === 'function') Sound.playUnoCatch();
        else if (window.Sound && typeof Sound.playBomb === 'function') Sound.playBomb();
        _dispatchAction({ action: 'catch_uno', targetId: catchBtn.dataset.tid });
      });
    }

    const lateUnoBtn = document.getElementById('btn-co-dev-late-uno');
    if (lateUnoBtn) {
      lateUnoBtn.addEventListener('click', () => {
        if (window.Sound && typeof Sound.playUnoShout === 'function') Sound.playUnoShout();
        _dispatchAction({ action: 'call_uno' }, lateUnoBtn.dataset.tid);
      });
    }
  }

  function _updateTurnHud(remMsOverride) {
    const timerFill = document.getElementById('co-timer-fill');
    if (!timerFill) return;
    if (_state.phase === 'gameover') {
      timerFill.style.width = '0%';
      return;
    }
    const totalMs = TURN_SECONDS * 1000;
    const remMs = (typeof remMsOverride === 'number')
      ? remMsOverride
      : (_turnDeadlineMs > 0 ? Math.max(0, _turnDeadlineMs - Date.now()) : _turnTimeLeft * 1000);
    const pct = Math.max(0, Math.min(100, (remMs / totalMs) * 100));
    timerFill.style.width = `${pct.toFixed(1)}%`;
  }

  function _scheduleSfxTimeout(fn, delayMs) {
    const id = setTimeout(() => {
      _sfxTimeoutIds = _sfxTimeoutIds.filter((x) => x !== id);
      if (_state.phase !== 'gameover') fn();
    }, delayMs);
    _sfxTimeoutIds.push(id);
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

  /* ═══════════════════════════════════════════════════════════════════
     6. P2P 마스킹 동기화 & 스냅샷 & 중도 이탈 처리
     ═══════════════════════════════════════════════════════════════════ */
  function _maskStateForPeer(state, viewerPeerId) {
    const cloned = JSON.parse(JSON.stringify(state));
    const isGameOver = cloned.phase === 'gameover';
    const vid = String(viewerPeerId || '');

    cloned.deck = new Array(Array.isArray(state.deck) ? state.deck.length : 0).fill('hidden');

    const visibleCardIds = new Set(Array.isArray(cloned.discardPile) ? cloned.discardPile : []);

    if (Array.isArray(cloned.players)) {
      cloned.players = cloned.players.map((p) => {
        if (!p || !Array.isArray(p.hand)) return p;
        const isRecipient = vid && String(p.id) === vid;
        if (isGameOver || isRecipient) {
          p.hand.forEach((cid) => visibleCardIds.add(cid));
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
    visibleCardIds.forEach((cid) => {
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
      : _state.players.filter((p) => !p.isHost && !p.isBot && p.id).map((p) => p.id);
    peerIds.forEach((peerId) => {
      if (!peerId) return;
      P2P.send({ type: 'colorone_sync', state: _maskStateForPeer(_state, peerId) }, peerId);
    });
  }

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
    const idx = _state.players.findIndex((p) => String(p.id) === String(playerId));
    if (idx === -1) return;
    const leaver = _state.players[idx];
    leaver.eliminated = true;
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

  return {
    init,
    destroy,
    sendSnapshotTo,
    removePlayer,
    _debug: {
      getState: () => _state,
      setDemoState: (patch) => {
        clearInterval(_turnTimer);
        clearTimeout(_botTimer);
        clearTimeout(_botUnoCatchTimer);
        _closeColorModal();
        if (patch && Object.prototype.hasOwnProperty.call(patch, 'selectedCardId')) {
          _selectedCardId = patch.selectedCardId;
          const rest = { ...patch };
          delete rest.selectedCardId;
          Object.assign(_state, rest);
        } else if (patch) {
          Object.assign(_state, patch);
        }
        _turnTimeLeft = 18;
        _turnDeadlineMs = Date.now() + 18000;
        _renderStage();
      }
    }
  };
})();
if (typeof window !== 'undefined') window.ColorOneGame = ColorOneGame;
