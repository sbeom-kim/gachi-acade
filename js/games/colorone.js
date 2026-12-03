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
    drawnCardId: null,      // 'drawn_playable'에서 방금 뽑은 카드
    winnerId: null,
    finalScores: null,
    lastActionMsg: '',
    eventSeq: 0,
    lastEvent: null,        // { seq, type, actorId, cardId, value, color, count, penaltyCount, dangerId, caughtId, winnerId }
    turnTimerSeq: 0,
    turnRemainingSec: TURN_SECONDS
  };

  let _turnTimer = null;
  let _botTimer = null;
  let _endTimer = null;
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

  // UI 로컬 상태 (색상 모달 & 드래그 슬라이드)
  let _pendingWildCardId = null;
  let _handDragged = false;
  let _lastHandDragMs = 0;
  let _dragInertiaRaf = 0;
  let _cleanupDragListeners = null;
  let _resizeObserver = null;
  let _resizeTimer = null;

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
    _isHost = (typeof P2P !== 'undefined' && typeof P2P.isHost === 'function')
      ? P2P.isHost()
      : !!_context.isHost;

    if (typeof P2P !== 'undefined' && typeof P2P.onMessage === 'function') {
      P2P.offMessage(_onP2PMessage);
      P2P.onMessage(_onP2PMessage);
    }

    _pendingActionLock = false;
    _pendingWildCardId = null;
    _handDragged = false;
    _lastHandDragMs = 0;
    _playedEventSeq = 0;
    _lastReportedTurnId = null;
    _lastNotifiedTurnKey = '';
    _lastSyncedTimerSeq = -1;
    _lastWarnSec = -1;
    clearTimeout(_turnChimeTimer);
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
    clearTimeout(_endTimer);
    clearTimeout(_turnChimeTimer);
    _sfxTimeoutIds.forEach(id => clearTimeout(id));
    _sfxTimeoutIds = [];
    clearTimeout(_resizeTimer);
    if (_dragInertiaRaf && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(_dragInertiaRaf);
      _dragInertiaRaf = 0;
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
        isBot: !!p.isBot,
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
    return _state.players.find(p => String(p.id) === _myId) || null;
  }

  function _isMyTurn() {
    const cur = _state.players[_state.currentTurnIdx];
    return _state.phase !== 'gameover' && cur && String(cur.id) === _myId;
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
        _state.lastEvent = { seq: _state.eventSeq, type: 'uno_catch', actorId: actorPlayer.id, caughtId: target.id, count: penalty.length };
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

    // 5. 덱에서 1장 뽑기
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
        _state.lastEvent = { seq: _state.eventSeq, type: 'draw', actorId: curPlayer.id, count: 1 };
        _bumpTurnTimerFields(TURN_SECONDS);
        _syncAndRender();
        _startTurnTimer(TURN_SECONDS);
      } else {
        _state.eventSeq++;
        _state.lastEvent = { seq: _state.eventSeq, type: 'draw', actorId: curPlayer.id, count: 1 };
        _advanceTurnFrom(_state.currentTurnIdx, 1);
      }
      return;
    }

    // 6. 뽑은 카드 안 내고 패스
    if (act === 'pass_drawn' && _state.phase === 'drawn_playable') {
      clearInterval(_turnTimer);
      clearTimeout(_botTimer);
      _state.drawnCardId = null;
      _state.eventSeq++;
      _state.lastEvent = { seq: _state.eventSeq, type: 'pass', actorId: curPlayer.id };
      _advanceTurnFrom(_state.currentTurnIdx, 1);
      return;
    }

    // 7. 카드 내기 ('play' 또는 'drawn_playable' 상태에서 방금 뽑은 카드)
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

      // 2장->1장 내려올 때 사전 선언이 없었으면 unoSafe = false (남은 패 != 1이면 초기화)
      if (curPlayer.hand.length !== 1) {
        curPlayer.unoSafe = false;
      }

      // 0장 달성 -> 마지막 카드 효과(특히 draw2 / wild4)까지 점수 산정 반영 후 즉시 승리!
      if (curPlayer.hand.length === 0) {
        if (card.value === 'draw2' || card.value === 'wild4') {
          const vicIdx = _nextAliveIdx(_state.currentTurnIdx, 1);
          const victim = _state.players[vicIdx];
          if (victim) {
            const extra = _drawCards(card.value === 'wild4' ? 4 : 2);
            victim.hand.push(...extra);
          }
        }
        if (card.color === 'wild') _state.activeColor = payload.chosenColor;
        else _state.activeColor = card.color;
        _finishGame(curPlayer, cardId);
        return;
      }

      const dangerId = (curPlayer.hand.length === 1 && !curPlayer.unoSafe) ? curPlayer.id : null;

      // 표준 우노 기본 룰 적용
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
        const victimIdx = _nextAliveIdx(_state.currentTurnIdx, 1);
        const victim = _state.players[victimIdx];
        let penaltyLen = 0;
        if (victim) {
          const penalty = _drawCards(2);
          victim.hand.push(...penalty);
          victim.unoSafe = false;
          penaltyLen = penalty.length;
        }
        _state.eventSeq++;
        _state.lastEvent = { seq: _state.eventSeq, type: 'play', actorId: curPlayer.id, cardId, value: card.value, penaltyCount: penaltyLen, dangerId };
        _advanceTurnFrom(_state.currentTurnIdx, 2);
      } else if (card.value === 'wild') {
        _state.activeColor = payload.chosenColor;
        _state.eventSeq++;
        _state.lastEvent = { seq: _state.eventSeq, type: 'play', actorId: curPlayer.id, cardId, value: card.value, color: payload.chosenColor, dangerId };
        _advanceTurnFrom(_state.currentTurnIdx, 1);
      } else if (card.value === 'wild4') {
        _state.activeColor = payload.chosenColor;
        const victimIdx = _nextAliveIdx(_state.currentTurnIdx, 1);
        const victim = _state.players[victimIdx];
        let penaltyLen = 0;
        if (victim) {
          const penalty = _drawCards(4);
          victim.hand.push(...penalty);
          victim.unoSafe = false;
          penaltyLen = penalty.length;
        }
        _state.eventSeq++;
        _state.lastEvent = { seq: _state.eventSeq, type: 'play', actorId: curPlayer.id, cardId, value: card.value, color: payload.chosenColor, penaltyCount: penaltyLen, dangerId };
        _advanceTurnFrom(_state.currentTurnIdx, 2);
      }
    }
  }

  function _advanceTurnFrom(fromIdx, steps = 1) {
    _state.drawnCardId = null;
    _state.phase = 'play';
    _state.currentTurnIdx = _nextAliveIdx(fromIdx, steps);
    _bumpTurnTimerFields(TURN_SECONDS);
    _syncAndRender();
    _startTurnTimer(TURN_SECONDS);
  }

  function _finishGame(winner, finalCardId = null) {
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

    if (_onResult) {
      _endTimer = setTimeout(() => {
        _onResult(!!iWon);
      }, 2600);
    }
  }

  /* ═══════════════════════════════════════════════════════════════════
     4. 턴 타이머 & 스마트 AI 봇 (최대 6인 지원)
     ═══════════════════════════════════════════════════════════════════ */
  function _startTurnTimer(initialSec = TURN_SECONDS) {
    clearInterval(_turnTimer);
    clearTimeout(_botTimer);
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
    if (_isHost) {
      _scheduleBotUnoCatchCheck();
    }

    if (curPlayer.isBot && _isHost) {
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
    if (_state.phase === 'choose_start_color') {
      _handleAction({ action: 'choose_start_color', color: _pickDominantColor(curPlayer.hand) }, curPlayer.id);
    } else if (_state.phase === 'drawn_playable') {
      _handleAction({ action: 'pass_drawn' }, curPlayer.id);
    } else {
      const drawn = _drawCards(1);
      if (drawn.length > 0) {
        curPlayer.hand.push(drawn[0]);
        curPlayer.unoSafe = false;
      }
      _state.eventSeq++;
      _state.lastEvent = { seq: _state.eventSeq, type: 'draw', actorId: curPlayer.id, count: drawn.length };
      _advanceTurnFrom(_state.currentTurnIdx, 1);
    }
  }

  function _scheduleBotUnoCatchCheck() {
    const bots = _state.players.filter(p => p.isBot && !p.eliminated);
    if (bots.length === 0) return;
    const vulnerable = _state.players.find(p => !p.eliminated && p.hand.length === 1 && !p.unoSafe);
    if (!vulnerable) return;
    const catcher = bots.find(b => String(b.id) !== String(vulnerable.id));
    if (!catcher) return;
    // 봇도 인간 플레이어에게 반격 기회를 주면서 일정 시간 후(1.4~2.2초) 적발
    setTimeout(() => {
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

    // 낼 수 있는 카드 목록 분석
    const playable = bot.hand.filter(id => _canPlayCard(id));
    if (playable.length === 0) {
      _handleAction({ action: 'draw' }, bot.id);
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
            </div>

            <div class="co-piles-stage">
              <button type="button" class="co-draw-pile" id="btn-co-draw" title="카드 1장 뽑기">
                <div class="co-card-back-stack">
                  <div class="co-card-back">
                    <span class="co-back-oval">COLOR<br/>ONE</span>
                  </div>
                </div>
                <span class="co-pile-caption" id="co-draw-caption">뽑기</span>
              </button>

              <div class="co-direction-badge" id="co-dir-badge" title="진행 방향">
                <i class="fa-solid fa-rotate-right" id="co-dir-icon"></i>
              </div>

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
                <span>내 카드 (<strong id="co-my-count">0</strong>장)</span>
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
              <p><strong>2. 액션 카드</strong>: <strong>⊘ 스킵</strong>(다음 1명 건너뜀), <strong>⇄ 리버스</strong>(진행 방향 반전 · 2인전은 스킵), <strong>+2</strong>(다음 사람 2장 뽑고 스킵).</p>
              <p><strong>3. 와일드 & 와일드 +4</strong>: 원하는 색상을 지정합니다. <strong>와일드 +4</strong>를 내면 다음 플레이어는 4장을 뽑고 턴을 건너뜁니다.</p>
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
        _dispatchAction({ action: 'draw' });
      });
    }

    const sortBtn = document.getElementById('btn-co-sort');
    if (sortBtn) {
      sortBtn.addEventListener('click', () => {
        const me = _getMyPlayer();
        if (!me || me.hand.length <= 1) return;
        if (window.Sound && typeof Sound.playCardSort === 'function') Sound.playCardSort();
        else if (window.Sound && typeof Sound.playTileSort === 'function') Sound.playTileSort();
        if (_isHost) {
          _handleAction({ action: 'sort_hand' }, _myId);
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
      _resizeObserver = new ResizeObserver(() => _updateDynamicHandLayout());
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
    };

    const startInertia = (vx) => {
      stopInertia();
      if (typeof requestAnimationFrame !== 'function' || Math.abs(vx) < 0.08) return;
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
          _dragInertiaRaf = 0;
          return;
        }
        handScroll.scrollLeft = nextLeft;
        vel *= Math.pow(0.92, dt / 16);
        if (Math.abs(vel) < 0.05) {
          _dragInertiaRaf = 0;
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
      // 터치 스크롤은 네이티브 pan-x 관성 스와이프를 활용하고, 마우스/펜은 커스텀 드래그+관성 처리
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
      if (_handDragged && samples.length >= 2) {
        const first = samples[0];
        const last = samples[samples.length - 1];
        const dt = Math.max(10, last.t - first.t);
        if (Date.now() - last.t < 80) {
          startInertia((last.x - first.x) / dt);
        }
      }
      samples = [];
    };

    let touchStartX = 0;
    const onTouchStart = (e) => {
      _handDragged = false;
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
    const onWheel = (e) => {
      if (!e || typeof handScroll.scrollLeft !== 'number') return;
      const maxS = Math.max(0, (handScroll.scrollWidth || 0) - (handScroll.clientWidth || 0));
      if (maxS <= 0) return;
      if (Math.abs(e.deltaY || 0) > Math.abs(e.deltaX || 0) && e.deltaY !== 0) {
        if (typeof e.preventDefault === 'function') e.preventDefault();
        handScroll.scrollLeft = Math.max(0, Math.min(maxS, handScroll.scrollLeft + e.deltaY * 0.9));
      }
    };

    handScroll.addEventListener('pointerdown', onPointerDown);
    handScroll.addEventListener('touchstart', onTouchStart, { passive: true });
    handScroll.addEventListener('touchmove', onTouchMove, { passive: true });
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
      if (_container) _updateDynamicHandLayout();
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
    _renderOpponents();
    _renderCenterTable();
    _renderHand();
    _updateTurnHud();

    // 시작 카드 와일드인 경우 현재 턴 인간 플레이어에게 색상 선택 모달 자동 오픈
    if (_state.phase === 'choose_start_color' && _isMyTurn() && !_pendingActionLock) {
      _openColorModal(true);
    } else if (_state.phase !== 'choose_start_color' && !_pendingWildCardId) {
      _closeColorModal();
    }

    const curPlayer = _state.players[_state.currentTurnIdx];
    const isNewEv = _state.eventSeq > _playedEventSeq;
    if (isNewEv) {
      _playSyncedSfx(_state.lastEvent);
    }

    if (_state.phase !== 'gameover' && curPlayer) {
      const turnKey = `${_state.eventSeq}:${curPlayer.id}`;
      if (turnKey !== _lastNotifiedTurnKey) {
        _lastNotifiedTurnKey = turnKey;
        if (String(curPlayer.id) === _myId && window.Sound && typeof Sound.playTurnNotify === 'function') {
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

    if (_isHost && typeof P2P !== 'undefined' && typeof P2P.send === 'function') {
      P2P.send({ type: 'colorone_sync', state: _state });
    }
  }

  function _scheduleSfxTimeout(fn, delayMs) {
    const id = setTimeout(() => {
      _sfxTimeoutIds = _sfxTimeoutIds.filter(x => x !== id);
      if (_state.phase !== 'gameover') fn();
    }, delayMs);
    _sfxTimeoutIds.push(id);
  }

  function _playSyncedSfx(ev) {
    if (!ev || !window.Sound) return;
    const isRemote = ev.actorId && String(ev.actorId) !== _myId;
    if (ev.type === 'deal') {
      if (typeof Sound.playCardDeal === 'function') Sound.playCardDeal();
      else if (typeof Sound.playTileSort === 'function') Sound.playTileSort();
    } else if (ev.type === 'play') {
      if (typeof Sound.playCardPlay === 'function') Sound.playCardPlay(ev.value, isRemote);
      else if (typeof Sound.playTileDrop === 'function') Sound.playTileDrop(1, isRemote);

      if ((ev.value === 'draw2' || ev.value === 'wild4') && typeof Sound.playCardPenalty === 'function') {
        const cnt = ev.penaltyCount || (ev.value === 'wild4' ? 4 : 2);
        _scheduleSfxTimeout(() => Sound.playCardPenalty(cnt), 115);
      }
      if (ev.color && typeof Sound.playColorPick === 'function') {
        _scheduleSfxTimeout(() => Sound.playColorPick(ev.color), 140);
      }
      if (ev.dangerId && String(ev.dangerId) !== _myId && typeof Sound.playUnoDanger === 'function') {
        _scheduleSfxTimeout(() => Sound.playUnoDanger(), 240);
      }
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

  function _renderOpponents() {
    const grid = document.getElementById('co-opponents-grid');
    if (!grid) return;

    const myIdx = _state.players.findIndex(p => String(p.id) === _myId);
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
      const isTurn = _state.phase !== 'gameover' && curPlayer && String(curPlayer.id) === String(p.id);
      const isWin = _state.phase === 'gameover' && _state.winnerId && String(_state.winnerId) === String(p.id);
      const isUnoVuln = !p.eliminated && p.hand.length === 1 && !p.unoSafe;
      const isUnoSafe = !p.eliminated && p.hand.length === 1 && p.unoSafe;

      const miniBacks = Math.min(5, p.hand.length);
      let fansHtml = '';
      for (let i = 0; i < miniBacks; i++) {
        fansHtml += '<span class="co-mini-back"></span>';
      }

      return `
        <div class="co-opp-seat ${isTurn ? 'is-turn' : ''} ${isWin ? 'is-win' : ''} ${p.eliminated ? 'is-out' : ''} ${isUnoVuln ? 'is-uno-vuln' : ''}">
          <div class="co-opp-top">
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

  function _renderCenterTable() {
    const felt = document.getElementById('co-center-felt');
    const colorPill = document.getElementById('co-active-color-pill');
    const discardSlot = document.getElementById('co-discard-slot');
    const drawBtn = document.getElementById('btn-co-draw');
    const drawCap = document.getElementById('co-draw-caption');
    const dirIcon = document.getElementById('co-dir-icon');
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
    if (dirIcon) {
      dirIcon.className = _state.direction === 1 ? 'fa-solid fa-rotate-right' : 'fa-solid fa-rotate-left';
    }

    const top = _getTopDiscard();
    if (discardSlot) {
      discardSlot.innerHTML = top ? _renderCardHtml(top, 'is-discard') : '';
    }

    const myTurn = _isMyTurn();
    const me = _getMyPlayer();
    const myHasPlayable = me && me.hand.some(id => _canPlayCard(id));
    if (drawBtn) {
      const canClickDraw = myTurn && _state.phase === 'play' && !_pendingActionLock;
      drawBtn.disabled = !canClickDraw;
      drawBtn.classList.toggle('is-need-draw', canClickDraw && !myHasPlayable);
    }
    if (drawCap) {
      drawCap.textContent = (myTurn && _state.phase === 'play' && !myHasPlayable) ? '뽑기!' : `뽑기 (${_state.deck.length})`;
    }

    if (actionBar) {
      const btns = [];

      // 1) 뽑은 카드가 낼 수 있을 때 넘기기 버튼
      if (_state.phase === 'drawn_playable' && myTurn) {
        btns.push(`
          <button type="button" class="co-act-btn is-neutral" id="btn-co-pass-drawn">
            <i class="fa-solid fa-forward"></i> 안 내고 넘기기
          </button>
        `);
      }

      // 2) 본인 "원!" 외치기 버튼 (손패 1장 미선언 OR 손패 2장 & 내 턴 낼 카드 있음)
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

      // 3) 다른 플레이어의 "원" 미선언 적발 버튼 (+2)
      const catchTarget = me
        ? _state.players.find(p => String(p.id) !== _myId && !p.eliminated && p.hand.length === 1 && !p.unoSafe)
        : null;
      if (catchTarget && _state.phase !== 'gameover') {
        btns.push(`
          <button type="button" class="co-act-btn is-catch" id="btn-co-catch-uno" data-tid="${_escapeHtml(catchTarget.id)}">
            <i class="fa-solid fa-hand-point-up"></i> ${_escapeHtml(catchTarget.name)} 원 미선언 잡기! (+2)
          </button>
        `);
      }

      actionBar.innerHTML = btns.join('');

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

  function _renderHand() {
    const handRow = document.getElementById('co-hand-row');
    const handScroll = document.getElementById('co-hand-scroll');
    const countEl = document.getElementById('co-my-count');
    const unoTag = document.getElementById('co-my-uno-tag');
    if (!handRow) return;

    const prevScrollLeft = (handScroll && typeof handScroll.scrollLeft === 'number') ? handScroll.scrollLeft : 0;

    const me = _getMyPlayer();
    const handIds = me ? me.hand : [];
    if (countEl) countEl.textContent = String(handIds.length);
    if (unoTag) unoTag.classList.toggle('hidden', !(me && me.unoSafe && handIds.length <= 2));

    if (!me) {
      handRow.innerHTML = '<div class="co-spectator-note">관전 중</div>';
      return;
    }

    const myTurn = _isMyTurn();
    const canChooseDrawnOnly = _state.phase === 'drawn_playable';
    const html = handIds.map(cid => {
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
      const cls = [
        'is-hand',
        playable ? 'is-playable' : (myTurn ? 'is-dimmed' : ''),
        isDrawn ? 'is-drawn-focus' : ''
      ].filter(Boolean).join(' ');
      return _renderCardHtml(card, cls, true, cid);
    }).join('');

    handRow.innerHTML = html;
    _updateDynamicHandLayout();

    if (handScroll && typeof handScroll.scrollLeft === 'number') {
      const maxScroll = Math.max(0, (handScroll.scrollWidth || 0) - (handScroll.clientWidth || 0));
      handScroll.scrollLeft = Math.min(prevScrollLeft, maxScroll);
      if (canChooseDrawnOnly && _state.drawnCardId && myTurn) {
        const drawnEl = handRow.querySelector(`.co-card[data-cid="${_state.drawnCardId}"]`);
        if (drawnEl && typeof drawnEl.scrollIntoView === 'function') {
          drawnEl.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
        }
      }
    }

    handRow.querySelectorAll('.co-card[data-cid]').forEach(btn => {
      btn.addEventListener('click', () => {
        if (_handDragged || (Date.now() - _lastHandDragMs < 140)) {
          _handDragged = false;
          return;
        }
        const cid = btn.dataset.cid;
        if (!myTurn || _pendingActionLock || (_state.phase !== 'play' && _state.phase !== 'drawn_playable')) return;
        if (canChooseDrawnOnly && cid !== _state.drawnCardId) return;
        if (!_canPlayCard(cid)) {
          if (window.Sound && typeof Sound.playTileInvalid === 'function') Sound.playTileInvalid();
          return;
        }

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

  /**
   * 넉넉한 카드 크기를 유지하고 트레이 폭 초과 시 자연스럽게 좌우 드래그 슬라이드 전환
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

    const cardW = isMob ? (winW <= 375 ? 62 : 68) : 78;
    const cardH = isMob ? (winW <= 375 ? 90 : 98) : 114;
    const gap = isMob ? 7 : 9;
    const avail = Math.max(200, boxW - 18);
    const totalW = count > 0 ? (count * cardW + (count - 1) * gap) : 0;
    const isScrollable = totalW > avail;

    handRow.style.setProperty('--co-card-w', `${cardW}px`);
    handRow.style.setProperty('--co-card-h', `${cardH}px`);
    handRow.style.setProperty('--co-card-overlap', `${gap}px`);
    handRow.style.setProperty('--co-card-fs', isMob ? '1.46rem' : '1.7rem');
    if (handRow.classList) {
      handRow.classList.toggle('is-scrollable', isScrollable);
    }

    return {
      cardW,
      cardH,
      gap,
      visibleStep: cardW + gap,
      totalW,
      isScrollable,
      needsTwoTap: false
    };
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
    const isMine = curPlayer && String(curPlayer.id) === _myId;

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
    turnText.textContent = isMine ? `내 턴 ${_turnTimeLeft}초` : `${curPlayer.name} ${_turnTimeLeft}초`;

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
  function _dispatchAction(payload) {
    if (_isHost) {
      _handleAction(payload, _myId);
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
        _handleAction(data.payload, data.playerId || senderId);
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
    if (typeof P2P !== 'undefined' && typeof P2P.send === 'function') {
      if (_state.phase !== 'gameover' && _turnDeadlineMs > 0) {
        _state.turnRemainingSec = Math.max(1, Math.ceil((_turnDeadlineMs - Date.now()) / 1000));
      }
      P2P.send({ type: 'colorone_sync', state: _state }, targetPeerId);
    }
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
        _finishGame(alive[0]);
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
