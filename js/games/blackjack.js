/**
 * blackjack.js — 블랙잭 (배치 T 다크: 상단 상대 · 넓은 테이블 딜러/내 패/큰 합계 · 하단 내 점수·행동 · 우측 무경계 채팅)
 * - 초록 펠트·카지노 칩·영어 라벨 완전 제거, 게임 전용 점수(상점 코인과 완전 분리) 사용
 * - 내 합계를 가장 큰 숫자로 표시, 한 장 받기 / 멈추기 / 두 배로 한국어 버튼
 * - 호스트 권위 덱·딜러 홀카드·상대 패 수신자별 마스킹(_maskStateForPeer) 및 P2P 동기화 유지
 */
const BlackjackGame = (() => {
  'use strict';

  const SUITS = ['spades', 'hearts', 'diamonds', 'clubs'];
  const VALUES = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
  const SUIT_PATHS = {
    hearts: 'M12 21C5 15 2 11.5 2 7.8A5 5 0 0 1 12 6a5 5 0 0 1 10 1.8C22 11.5 19 15 12 21z',
    diamonds: 'M12 1.5l8 10.5-8 10.5L4 12z',
    spades: 'M12 2C9 7 3 10 3 15a4.5 4.5 0 0 0 8 2.6L9.5 22h5L13 17.6A4.5 4.5 0 0 0 21 15c0-5-6-8-9-13z',
    clubs: 'M12 2a4.6 4.6 0 0 0-3.7 7.3A4.7 4.7 0 1 0 11 17l-1.5 5h5L13 17a4.7 4.7 0 1 0 2.7-7.7A4.6 4.6 0 0 0 12 2z'
  };

  const BOT_NICKNAMES = ['민준', '서연', '지훈', '하은', '도윤', '수빈', '현우', '예진', '주원', '유진'];

  const START_SCORE = 2000;
  const REFILL_SCORE = 500;
  const DEFAULT_BET = 100;
  const MIN_BET = 100;
  const BET_STEP = 100;
  const TURN_SECONDS = 20;

  let _container = null;
  let _rootEl = null;
  let _onResult = null;
  let _context = null;
  let _myId = null;
  let _isHost = false;
  let _isDevMode = false;
  let _devBetSelectedId = null;

  let _state = {
    phase: 'betting', // 'betting' | 'playing' | 'dealer' | 'result' | 'gameover'
    round: 1,
    currentTurnIdx: -1,
    dealerCards: [],
    players: [],
    deck: [],
    isGameOver: false,
    pot: 0,
    winnerId: null,
    endReason: ''
  };

  let _botTimer = null;
  let _turnCountdownTimer = null;
  let _turnTimeLeft = TURN_SECONDS;
  let _dealerRevealTimer = null;
  let _nextRoundTimer = null;
  let _finishTimer = null;
  let _endResultScheduled = false;
  let _pendingActionLock = false;
  let _lastSettledRound = 0;

  function _escapeHtml(str) {
    if (window.GachiStage && typeof window.GachiStage.escapeHtml === 'function') {
      return window.GachiStage.escapeHtml(str);
    }
    return String(str || '').replace(/[&<>"']/g, (m) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    })[m]);
  }

  function _buildDeck() {
    const deck = [];
    for (const suit of SUITS) {
      for (const value of VALUES) {
        deck.push({ suit, value, id: `${value}_${suit}` });
      }
    }
    return deck;
  }

  function _shuffleDeck(deck) {
    const arr = [...deck];
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  }

  function _evaluateHand(cards) {
    if (!cards || !Array.isArray(cards)) return { total: 0, isSoft: false };
    let total = 0;
    let aces = 0;
    for (const c of cards) {
      if (!c || c.hidden) continue;
      if (c.value === 'A') { total += 11; aces++; }
      else if (['J', 'Q', 'K'].includes(c.value)) { total += 10; }
      else { total += parseInt(c.value, 10) || 0; }
    }
    while (total > 21 && aces > 0) { total -= 10; aces--; }
    return { total, isSoft: aces > 0 };
  }

  function _calcHandValue(cards) {
    return _evaluateHand(cards).total;
  }

  function _getCardPoint(card) {
    if (!card || card.hidden) return 0;
    if (card.value === 'A') return 11;
    if (['J', 'Q', 'K'].includes(card.value)) return 10;
    return parseInt(card.value, 10) || 0;
  }

  function _isBlackjack(cards) {
    return Array.isArray(cards) && cards.length === 2 && !cards[0]?.hidden && !cards[1]?.hidden && _calcHandValue(cards) === 21;
  }

  function _renderCard(card, sizeCls = '', forceBack = false) {
    const isBack = forceBack || !card || !!card.hidden;
    if (isBack) {
      return `<span class="cd bk ${sizeCls}" aria-label="뒷면 카드"></span>`;
    }
    const isRed = card.suit === 'hearts' || card.suit === 'diamonds';
    const pathD = SUIT_PATHS[card.suit] || SUIT_PATHS.spades;
    const val = _escapeHtml(card.value || '');
    return `<span class="cd pc2 ${isRed ? 'rd' : ''} ${sizeCls}"><span class="r">${val}</span><svg viewBox="0 0 24 24" fill="currentColor" role="img" aria-label="${val}"><path d="${pathD}"/></svg></span>`;
  }

  /* ═══════════════════════════════════════════════════════════════════
     1. 초기화 & 생명주기
     ═══════════════════════════════════════════════════════════════════ */
  function init(container, onResult, context) {
    _container = container;
    _onResult = onResult;
    _context = context || {};
    _myId = String(_context.myId || 'host');
    _isDevMode = !!_context.isDevMode;
    _isHost = _isDevMode || !!_context.isHost || (typeof P2P !== 'undefined' && typeof P2P.isHost === 'function' && P2P.isHost());
    _devBetSelectedId = _myId;

    if (typeof P2P !== 'undefined' && typeof P2P.onMessage === 'function') {
      P2P.offMessage(_onP2PMessage);
      P2P.onMessage(_onP2PMessage);
    }

    _state.round = 1;
    _state.isGameOver = false;
    _state.phase = 'betting';
    _state.pot = 0;
    _state.winnerId = null;
    _state.endReason = '';
    _state.dealerCards = [];
    _endResultScheduled = false;
    if (_finishTimer) { clearTimeout(_finishTimer); _finishTimer = null; }
    _pendingActionLock = false;
    _lastSettledRound = 0;

    const rawPlayers = (_context.players && _context.players.length > 0)
      ? _context.players.slice(0, 5)
      : [{ id: _myId, name: '나', isHost: true }];

    let botNickIdx = 0;
    const shuffledNicknames = [...BOT_NICKNAMES].sort(() => Math.random() - 0.5);

    _state.players = rawPlayers.map((p) => {
      let assignedName = p.name || '플레이어';
      if (!_isDevMode && p.isBot && (!p.name || p.name.startsWith('테스트봇') || p.name.startsWith('봇') || p.name.startsWith('Bot'))) {
        assignedName = shuffledNicknames[botNickIdx++ % shuffledNicknames.length];
      }
      const playerScore = p.isBot ? (3000 + Math.floor(Math.random() * 5000)) : START_SCORE;
      const initialBet = Math.min(playerScore >= MIN_BET ? DEFAULT_BET : 0, playerScore);

      return {
        id: String(p.id),
        name: assignedName,
        isBot: !!p.isBot,
        isHost: !!p.isHost,
        coins: playerScore,
        bet: initialBet,
        cards: [],
        status: 'betting',
        doubled: false,
        result: null,
        payout: 0,
        leftGame: false,
        avatarIcon: p.avatarIcon || 'ga-avatar ga-av-dog',
        avatarColor: p.avatarColor || '#38a169',
        profileCard: p.profileCard || 'default',
        avatarFrame: p.avatarFrame || 'default'
      };
    });

    _renderTemplate();
    _enterBettingPhase();

    if (!_isHost && typeof P2P !== 'undefined' && typeof P2P.send === 'function') {
      const me = _state.players.find((p) => String(p.id) === _myId);
      if (me) {
        P2P.send({
          type: 'blackjack_bet_update',
          playerId: _myId,
          bet: me.bet,
          status: me.status
        });
      }
    }
  }

  function destroy() {
    clearTimeout(_botTimer);
    clearInterval(_turnCountdownTimer);
    clearTimeout(_dealerRevealTimer);
    clearTimeout(_nextRoundTimer);
    if (_finishTimer) { clearTimeout(_finishTimer); _finishTimer = null; }
    _endResultScheduled = false;
    _state.winnerId = null;
    _state.endReason = '';
    if (typeof P2P !== 'undefined' && typeof P2P.offMessage === 'function') {
      P2P.offMessage(_onP2PMessage);
    }
    _rootEl = null;
    if (_container) _container.innerHTML = '';
  }

  /* ═══════════════════════════════════════════════════════════════════
     2. 점수 설정(베팅) 페이즈
     ═══════════════════════════════════════════════════════════════════ */
  function _enterBettingPhase() {
    _state.phase = 'betting';
    _state.currentTurnIdx = -1;
    _devBetSelectedId = _myId;
    clearInterval(_turnCountdownTimer);
    clearTimeout(_botTimer);

    if (_isHost) {
      _state.players.forEach((p) => {
        if (!_isDevMode && p.isBot) {
          if (p.coins < MIN_BET) p.coins = 3000 + Math.floor(Math.random() * 3000);
          const maxAffordable = Math.floor(p.coins / BET_STEP) * BET_STEP;
          const randomMul = 1 + Math.floor(Math.random() * 5);
          p.bet = Math.min(maxAffordable, DEFAULT_BET * randomMul);
          if (p.bet < MIN_BET && p.coins >= MIN_BET) p.bet = MIN_BET;
          p.status = 'ready';
        } else if (p.coins < MIN_BET) {
          p.bet = 0;
          p.status = 'betting';
        }
      });
    }

    _syncAndRender();
  }

  function _notifyBetChange(player) {
    if (_isHost) {
      _syncAndRender();
    } else if (typeof P2P !== 'undefined' && typeof P2P.send === 'function') {
      P2P.send({
        type: 'blackjack_bet_update',
        playerId: player.id,
        bet: player.bet,
        status: player.status
      });
    }
  }

  /* ═══════════════════════════════════════════════════════════════════
     3. 라운드 시작 · 카드 배분 · 액션 처리
     ═══════════════════════════════════════════════════════════════════ */
  function _startRound() {
    _state.phase = 'playing';
    _state.deck = _shuffleDeck(_buildDeck());
    _state.dealerCards = [];
    _state.pot = 0;
    _pendingActionLock = false;

    _state.players.forEach((p) => {
      p.doubled = false;
      p.result = null;
      p.payout = 0;
      if (p.bet > 0 && p.coins >= p.bet && !p.leftGame) {
        p.coins -= p.bet;
        _state.pot += p.bet;
        p.cards = [];
        p.status = 'playing';
      } else {
        p.status = 'stand';
        p.cards = [];
      }
    });

    for (let i = 0; i < 2; i++) {
      _state.players.forEach((p) => {
        if (p.status === 'playing') p.cards.push(_state.deck.pop());
      });
      _state.dealerCards.push(_state.deck.pop());
    }

    _state.players.forEach((p) => {
      if (p.status === 'playing' && _isBlackjack(p.cards)) {
        p.status = 'blackjack';
      }
    });

    if (window.Sound && typeof Sound.play === 'function') Sound.play('deal');
    else if (window.Sound && typeof Sound.playHwatuDeal === 'function') Sound.playHwatuDeal();

    if (_isBlackjack(_state.dealerCards)) {
      _state.currentTurnIdx = -1;
      _syncAndRender();
      _dealerRevealTimer = setTimeout(() => _resolveRound(), 900);
      return;
    }

    _state.currentTurnIdx = _findNextPlayableIdx(-1);
    if (_state.currentTurnIdx === -1) {
      _dealerTurn();
    } else {
      _syncAndRender();
      _startTurnTimer();
    }
  }

  function _findNextPlayableIdx(fromIdx) {
    const len = _state.players.length;
    for (let i = 1; i <= len; i++) {
      const idx = (fromIdx + i) % len;
      const p = _state.players[idx];
      if (p && p.status === 'playing') return idx;
    }
    return -1;
  }

  function handleAction(action, playerId) {
    if (_state.phase !== 'playing') return;
    const curPlayer = _state.players[_state.currentTurnIdx];
    if (!curPlayer || String(curPlayer.id) !== String(playerId)) return;
    if (curPlayer.status !== 'playing') return;

    clearInterval(_turnCountdownTimer);

    if (action === 'double') {
      if (curPlayer.cards.length !== 2 || curPlayer.coins < curPlayer.bet) return;
      const extraBet = curPlayer.bet;
      curPlayer.coins -= extraBet;
      curPlayer.bet += extraBet;
      curPlayer.doubled = true;
      _state.pot += extraBet;

      if (_state.deck.length === 0) _state.deck = _shuffleDeck(_buildDeck());
      curPlayer.cards.push(_state.deck.pop());
      const val = _calcHandValue(curPlayer.cards);
      curPlayer.status = (val > 21) ? 'bust' : 'stand';

      if (window.Sound && typeof Sound.play === 'function') Sound.play('blackjack.chips');
      else if (window.Sound && typeof Sound.playChipBet === 'function') Sound.playChipBet();
      _advanceTurn();
      return;
    }

    if (action === 'hit') {
      if (_state.deck.length === 0) _state.deck = _shuffleDeck(_buildDeck());
      curPlayer.cards.push(_state.deck.pop());
      const val = _calcHandValue(curPlayer.cards);

      if (val > 21) {
        curPlayer.status = 'bust';
        if (window.Sound && typeof Sound.play === 'function') Sound.play('blackjack.bust');
      } else if (val === 21) {
        curPlayer.status = 'stand';
        if (window.Sound && typeof Sound.play === 'function') Sound.play('blackjack.blackjack');
      } else {
        if (window.Sound && typeof Sound.play === 'function') Sound.play('blackjack.hit');
        _syncAndRender();
        _startTurnTimer();
        return;
      }
    } else if (action === 'stand') {
      curPlayer.status = 'stand';
      if (window.Sound && typeof Sound.play === 'function') Sound.play('blackjack.stand');
    }

    _advanceTurn();
  }

  function _advanceTurn() {
    let nextIdx = -1;
    for (let i = _state.currentTurnIdx + 1; i < _state.players.length; i++) {
      if (_state.players[i].status === 'playing') {
        nextIdx = i;
        break;
      }
    }

    if (nextIdx === -1) {
      _dealerTurn();
    } else {
      _state.currentTurnIdx = nextIdx;
      _syncAndRender();
      _startTurnTimer();
    }
  }

  function _dealerTurn() {
    _state.phase = 'dealer';
    _state.currentTurnIdx = -1;
    clearInterval(_turnCountdownTimer);
    clearTimeout(_botTimer);
    _syncAndRender();

    if (_isHost) {
      _dealerRevealTimer = setTimeout(() => _dealerStep(), 750);
    }
  }

  function _dealerStep() {
    const dealerVal = _calcHandValue(_state.dealerCards);
    const hasStandingPlayer = _state.players.some((p) => p.cards.length > 0 && p.status === 'stand');

    if (!hasStandingPlayer || dealerVal >= 17) {
      _dealerRevealTimer = setTimeout(() => _resolveRound(), 550);
      return;
    }

    if (_state.deck.length === 0) _state.deck = _shuffleDeck(_buildDeck());
    _state.dealerCards.push(_state.deck.pop());

    if (window.Sound && typeof Sound.play === 'function') Sound.play('blackjack.hit');
    else if (window.Sound && typeof Sound.playClick === 'function') Sound.playClick();

    _syncAndRender();
    _dealerRevealTimer = setTimeout(() => _dealerStep(), 850);
  }

  function _applyLocalSettlementEffects() {
    if (_state.phase !== 'result' || _lastSettledRound === _state.round) return;
    _lastSettledRound = _state.round;

    const me = _state.players.find((p) => String(p.id) === _myId);
    if (!me || me.isBot) return;

    if (window.Sound) {
      if ((me.result === 'win' || me.result === 'blackjack_win') && typeof Sound.playWin === 'function') Sound.playWin();
      else if (me.result === 'lose' && typeof Sound.playLose === 'function') Sound.playLose();
    }
  }

  function _resolveRound() {
    _state.phase = 'result';
    const dealerVal = _calcHandValue(_state.dealerCards);
    const dealerBJ = _isBlackjack(_state.dealerCards);
    const dealerBust = dealerVal > 21;

    _state.players.forEach((p) => {
      if (p.cards.length === 0 || p.bet <= 0) return;

      const playerVal = _calcHandValue(p.cards);
      const playerBJ = _isBlackjack(p.cards);

      if (p.status === 'bust') {
        p.result = 'lose';
        p.payout = 0;
      } else if (playerBJ && dealerBJ) {
        p.result = 'push';
        p.payout = p.bet;
        p.coins += p.payout;
      } else if (playerBJ) {
        p.result = 'blackjack_win';
        p.payout = p.bet + Math.floor(p.bet * 1.5);
        p.coins += p.payout;
      } else if (dealerBJ) {
        p.result = 'lose';
        p.payout = 0;
      } else if (dealerBust || playerVal > dealerVal) {
        p.result = 'win';
        p.payout = p.bet * 2;
        p.coins += p.payout;
      } else if (playerVal === dealerVal) {
        p.result = 'push';
        p.payout = p.bet;
        p.coins += p.payout;
      } else {
        p.result = 'lose';
        p.payout = 0;
      }
    });

    _applyLocalSettlementEffects();
    _syncAndRender();

    if (_isHost) {
      _nextRoundTimer = setTimeout(() => {
        if (_state.isGameOver) return;
        _state.round++;
        _state.players.forEach((p) => {
          p.status = 'betting';
          p.cards = [];
          p.doubled = false;
          p.result = null;
          p.payout = 0;
          if (p.coins < MIN_BET) p.bet = 0;
          else if (p.bet > p.coins) p.bet = Math.floor(p.coins / BET_STEP) * BET_STEP;
          else if (p.bet < MIN_BET) p.bet = Math.min(DEFAULT_BET, Math.floor(p.coins / BET_STEP) * BET_STEP);
        });
        _enterBettingPhase();
      }, 4200);
    }
  }

  /* ═══════════════════════════════════════════════════════════════════
     4. 타이머 & 봇 전략
     ═══════════════════════════════════════════════════════════════════ */
  function _startTurnTimer() {
    clearInterval(_turnCountdownTimer);
    clearTimeout(_botTimer);

    _turnTimeLeft = TURN_SECONDS;
    const curPlayer = _state.players[_state.currentTurnIdx];
    if (!curPlayer || curPlayer.status !== 'playing') return;

    _updateTimerBar();

    if (!_isDevMode && curPlayer.isBot && _isHost) {
      const thinkDelay = 750 + Math.random() * 850;
      _botTimer = setTimeout(() => _executeBotDecision(curPlayer), thinkDelay);
      return;
    }

    _turnCountdownTimer = setInterval(() => {
      _turnTimeLeft = Math.max(0, _turnTimeLeft - 1);
      _updateTimerBar();
      if (_turnTimeLeft <= 0) {
        clearInterval(_turnCountdownTimer);
        if (String(curPlayer.id) === _myId && !_isHost) {
          _sendP2PAction('stand');
        } else if (_isHost) {
          handleAction('stand', curPlayer.id);
        }
      }
    }, 1000);
  }

  function _updateTimerBar() {
    const fill = document.getElementById('bj-timer-fill');
    if (!fill) return;
    if (_state.phase !== 'playing') {
      fill.style.width = '0%';
      return;
    }
    const pct = Math.max(0, Math.min(100, (_turnTimeLeft / TURN_SECONDS) * 100));
    fill.style.width = `${pct.toFixed(1)}%`;
  }

  function _executeBotDecision(bot) {
    const { total: val, isSoft } = _evaluateHand(bot.cards);
    const dealerUp = _getCardPoint(_state.dealerCards[0]);
    const canDouble = bot.cards.length === 2 && bot.coins >= bot.bet;

    if (canDouble) {
      if (!isSoft && val === 11 && dealerUp <= 10 && Math.random() < 0.75) { handleAction('double', bot.id); return; }
      if (!isSoft && val === 10 && dealerUp <= 9 && Math.random() < 0.65) { handleAction('double', bot.id); return; }
      if (isSoft && val >= 16 && val <= 18 && dealerUp >= 4 && dealerUp <= 6 && Math.random() < 0.45) { handleAction('double', bot.id); return; }
    }

    if (isSoft) {
      if (val <= 17 || (val === 18 && dealerUp >= 9)) handleAction('hit', bot.id);
      else handleAction('stand', bot.id);
      return;
    }

    if (val <= 11) handleAction('hit', bot.id);
    else if (val === 12) handleAction((dealerUp >= 4 && dealerUp <= 6) ? 'stand' : 'hit', bot.id);
    else if (val >= 13 && val <= 16) handleAction((dealerUp <= 6 ? Math.random() < 0.85 : Math.random() < 0.15) ? 'stand' : 'hit', bot.id);
    else handleAction('stand', bot.id);
  }

  /* ═══════════════════════════════════════════════════════════════════
     5. GachiStage 배치 T 다크 UI 렌더링
     ═══════════════════════════════════════════════════════════════════ */
  function _renderTemplate() {
    if (!_container) return;

    _container.innerHTML = `
      <div class="g T blackjack dark" id="blackjack-stage">
        <div class="in">
          <header class="hd">
            <h1>블랙잭<span id="bj-round-meta">1라운드</span></h1>
            <button type="button" data-gachi-act="rules">규칙</button>
            <button type="button" class="m" data-gachi-act="chat">채팅</button>
            <button type="button" data-gachi-act="exit">나가기</button>
          </header>
          <div class="op" id="bj-op-slot"></div>
          <main class="md" id="bj-md-slot"></main>
          <div class="hn"></div>
          <div class="me" id="bj-me-slot"></div>
          <footer class="ac">
            <div class="tm"><i id="bj-timer-fill" style="width:0%"></i></div>
            <div class="tt">
              <h2 id="bj-prompt-title">이번 라운드 점수를 정하세요</h2>
              <p id="bj-prompt-sub">21에 가깝게 맞추면 점수를 얻어요.</p>
            </div>
            <div class="bt" id="bj-action-btns"></div>
          </footer>
        </div>
      </div>
    `;

    _rootEl = document.getElementById('blackjack-stage');
    if (window.GachiStage && _rootEl) {
      window.GachiStage.bindHeaderActions(_rootEl, {
        onRules: () => {
          window.GachiStage.openRulesModal(_rootEl, {
            id: 'blackjack-rules-modal',
            title: '블랙잭 규칙',
            sections: [
              {
                heading: '목표',
                lines: ['카드 합이 21을 넘지 않으면서 딜러보다 21에 가까우면 이깁니다.']
              },
              {
                heading: '카드 점수',
                lines: [
                  '숫자 카드(2~10)는 적힌 숫자, J·Q·K는 10점으로 계산합니다.',
                  'A는 상황에 따라 1점 또는 11점으로 자동 계산됩니다.'
                ]
              },
              {
                heading: '진행과 점수',
                lines: [
                  '한 장 받기(추가), 멈추기(종료), 첫 2장일 때 두 배로(걸 점수 2배 + 1장만 받기)를 선택합니다.',
                  '블랙잭(첫 2장 합 21)은 2.5배, 일반 승리는 2배, 무승부는 원금을 돌려받으며 이 점수는 게임 안에서만 사용됩니다.'
                ]
              }
            ]
          });
        }
      });
    }
  }

  function _getViewPlayer() {
    if (_isDevMode) {
      if (_state.phase === 'betting') {
        return _state.players.find((p) => String(p.id) === String(_devBetSelectedId)) || _state.players[0];
      }
      if (_state.phase === 'playing' && _state.players[_state.currentTurnIdx]) {
        return _state.players[_state.currentTurnIdx];
      }
      return _state.players.find((p) => String(p.id) === _myId) || _state.players[0];
    }
    return _state.players.find((p) => String(p.id) === _myId) || null;
  }

  function _getOppStatusText(p, isCurTurn) {
    if (p.leftGame) return '나갔어요';
    if (_state.phase === 'betting') return p.status === 'ready' ? '준비됨' : '점수 정하는 중';
    if (_state.phase === 'result' && p.result) {
      if (p.result === 'blackjack_win') return `블랙잭 +${p.payout.toLocaleString()}`;
      if (p.result === 'win') return `승리 +${p.payout.toLocaleString()}`;
      if (p.result === 'push') return '무승부';
      return `패배 -${p.bet.toLocaleString()}`;
    }
    if (p.status === 'bust') return '넘쳤어요';
    if (p.status === 'blackjack') return '블랙잭';
    if (p.status === 'stand') return p.doubled ? '두 배로 멈춤' : '멈췄어요';
    if (isCurTurn) return '고르는 중';
    return '기다리는 중';
  }

  function _renderStage() {
    if (!_container || !window.GachiStage) return;

    const roundMeta = document.getElementById('bj-round-meta');
    if (roundMeta) roundMeta.textContent = `${_state.round}라운드`;

    const viewPlayer = _getViewPlayer();
    const realMe = _state.players.find((p) => String(p.id) === _myId) || null;
    const isSpectator = !_isDevMode && (!!(_context && _context.isSpectator) || !realMe);
    const meForSeat = viewPlayer || _state.players[0];
    const oppPlayers = _state.players.filter((p) => !meForSeat || String(p.id) !== String(meForSeat.id));
    const curPlayer = _state.players[_state.currentTurnIdx] || null;

    // 1. 상단 상대 좌석 (.op)
    const opSlot = document.getElementById('bj-op-slot');
    if (opSlot) {
      opSlot.innerHTML = oppPlayers.map((p) => {
        const isTurn = _state.phase === 'playing' && curPlayer && String(curPlayer.id) === String(p.id);
        const isOut = p.status === 'bust' || !!p.leftGame;
        const hasVisibleCards = Array.isArray(p.cards) && p.cards.length > 0 && p.cards.every((c) => c && !c.hidden);
        const cardsHtml = (_state.phase !== 'betting' && Array.isArray(p.cards) && p.cards.length > 0)
          ? p.cards.map((c) => _renderCard(c, 's', !!(c && c.hidden))).join('')
          : '';
        const bigVal = _state.phase === 'betting'
          ? (p.bet > 0 ? p.bet.toLocaleString() : '0')
          : (hasVisibleCards ? String(_calcHandValue(p.cards)) : (p.cards.length > 0 ? `${p.cards.length}<small>장</small>` : '-'));

        const strip = window.GachiStage.renderPlayerStrip({
          player: p,
          subText: _getOppStatusText(p, isTurn),
          bigHtml: bigVal,
          isTurn,
          isOut
        });
        return strip.replace('<div class="seat">', `<div class="seat"><div class="hl">${cardsHtml}</div>`);
      }).join('');
    }

    // 2. 하단 내 좌석 (.me)
    const meSlot = document.getElementById('bj-me-slot');
    if (meSlot && meForSeat) {
      const isMeTurn = _state.phase === 'playing' && curPlayer && String(curPlayer.id) === String(meForSeat.id);
      const isMeOut = meForSeat.status === 'bust';
      let meSub = `${meForSeat.bet.toLocaleString()}점 걸었어요`;
      if (_state.phase === 'betting') {
        meSub = meForSeat.status === 'ready' ? `${meForSeat.bet.toLocaleString()}점 준비됨` : '점수를 정해 주세요';
      } else if (_state.phase === 'result' && meForSeat.result) {
        meSub = _getOppStatusText(meForSeat, false);
      } else if (meForSeat.status === 'bust') {
        meSub = '21을 넘쳤어요';
      } else if (meForSeat.status === 'blackjack') {
        meSub = '블랙잭!';
      } else if (meForSeat.status === 'stand') {
        meSub = `${meForSeat.bet.toLocaleString()}점 · 멈췄어요`;
      }
      meSlot.innerHTML = window.GachiStage.renderPlayerStrip({
        player: meForSeat,
        nameOverride: isSpectator ? meForSeat.name : (_isDevMode ? meForSeat.name : '나'),
        subText: meSub,
        bigHtml: meForSeat.coins.toLocaleString(),
        isTurn: isMeTurn,
        isOut: isMeOut
      });
    }

    // 3. 중앙 테이블 (.md)
    const mdSlot = document.getElementById('bj-md-slot');
    if (mdSlot) {
      if (_state.phase === 'betting') {
        _renderBettingCenter(mdSlot, meForSeat, isSpectator);
      } else {
        _renderPlayingCenter(mdSlot, meForSeat);
      }
    }

    // 4. 하단 행동 막대 (.ac)
    _renderActionBar(meForSeat, curPlayer, isSpectator);
    _updateTimerBar();

    if (window.App && typeof window.App.updateInGameTurn === 'function') {
      window.App.updateInGameTurn(_state.phase === 'playing' && curPlayer ? curPlayer.id : null);
    }
  }

  function _renderBettingCenter(mdSlot, me, isSpectator) {
    if (isSpectator || !me) {
      mdSlot.innerHTML = `
        <div class="bj-bet-stage">
          <p class="bj-bet-cap">${_state.round}라운드 · 참가자들이 걸 점수를 정하고 있어요</p>
        </div>
      `;
      return;
    }

    const isReady = me.status === 'ready';
    const hasEnough = me.coins >= MIN_BET;
    const maxAffordable = Math.floor(me.coins / BET_STEP) * BET_STEP;
    const devBar = _isDevMode
      ? `<div class="bj-bet-dev-bar">${_state.players.map((p) => `<button type="button" class="${String(p.id) === String(me.id) ? 'is-sel' : ''}" data-bj-dev-pid="${_escapeHtml(p.id)}">${_escapeHtml(p.name)} (${p.status === 'ready' ? '준비' : '대기'})</button>`).join('')}</div>`
      : '';

    mdSlot.innerHTML = `
      <div class="bj-bet-stage">
        ${devBar}
        <p class="bj-bet-cap">걸 점수 · 보유 ${me.coins.toLocaleString()}점</p>
        <div class="num">${me.bet.toLocaleString()}</div>
        ${hasEnough ? `
          <div class="bj-bet-row">
            <button type="button" id="bj-bet-min" ${isReady || me.bet === MIN_BET ? 'disabled' : ''}>최소</button>
            <button type="button" id="bj-bet-minus" ${isReady || me.bet <= MIN_BET ? 'disabled' : ''}>-${BET_STEP}</button>
            <button type="button" id="bj-bet-plus" ${isReady || me.bet + BET_STEP > me.coins ? 'disabled' : ''}>+${BET_STEP}</button>
            <button type="button" id="bj-bet-add500" ${isReady || me.bet + 500 > me.coins ? 'disabled' : ''}>+500</button>
            <button type="button" id="bj-bet-max" ${isReady || me.bet >= maxAffordable ? 'disabled' : ''}>최대</button>
          </div>
        ` : `
          <div class="bj-bet-row">
            <button type="button" id="btn-bj-free-coins">${REFILL_SCORE}점 보충하기</button>
          </div>
        `}
      </div>
    `;

    if (_isDevMode) {
      mdSlot.querySelectorAll('[data-bj-dev-pid]').forEach((b) => {
        b.addEventListener('click', () => {
          _devBetSelectedId = b.dataset.bjDevPid;
          _renderStage();
        });
      });
    }

    const bindBet = (id, fn) => {
      const el = document.getElementById(id);
      if (el) el.addEventListener('click', fn);
    };
    bindBet('bj-bet-min', () => { me.bet = MIN_BET; me.status = 'betting'; _notifyBetChange(me); });
    bindBet('bj-bet-minus', () => { me.bet = Math.max(MIN_BET, me.bet - BET_STEP); me.status = 'betting'; _notifyBetChange(me); });
    bindBet('bj-bet-plus', () => { me.bet = Math.min(maxAffordable, me.bet + BET_STEP); me.status = 'betting'; _notifyBetChange(me); });
    bindBet('bj-bet-add500', () => { me.bet = Math.min(maxAffordable, me.bet + 500); me.status = 'betting'; _notifyBetChange(me); });
    bindBet('bj-bet-max', () => { me.bet = Math.min(maxAffordable, 5000); me.status = 'betting'; _notifyBetChange(me); });
    bindBet('btn-bj-free-coins', () => {
      if (me.coins >= MIN_BET) return;
      if (_isHost) {
        me.coins += REFILL_SCORE;
        if (me.bet < MIN_BET) me.bet = MIN_BET;
        _notifyBetChange(me);
      } else if (typeof P2P !== 'undefined' && typeof P2P.send === 'function') {
        P2P.send({ type: 'blackjack_bet_update', playerId: me.id, refillChips: true });
      }
    });
  }

  function _renderPlayingCenter(mdSlot, me) {
    const showAllDealer = _state.phase === 'dealer' || _state.phase === 'result' || _state.phase === 'gameover';
    const dealerCardsHtml = _state.dealerCards.map((c, idx) => {
      const isBack = (idx >= 1 && !showAllDealer) || !!(c && c.hidden);
      return _renderCard(c, '', isBack);
    }).join('');
    const dealerVal = showAllDealer ? _calcHandValue(_state.dealerCards) : 0;
    const dealerCaption = showAllDealer
      ? `딜러 · ${dealerVal}${_isBlackjack(_state.dealerCards) ? ' 블랙잭' : (dealerVal > 21 ? ' 넘침' : '')}`
      : '딜러';

    const myCards = (me && Array.isArray(me.cards)) ? me.cards : [];
    const myCardsHtml = myCards.map((c) => _renderCard(c, 'l', !!(c && c.hidden))).join('');
    const { total: myTotal, isSoft } = _evaluateHand(myCards);
    const sumSub = myCards.length === 0
      ? ''
      : (me && me.status === 'bust'
        ? '21을 넘쳤어요'
        : (_isBlackjack(myCards) ? '블랙잭' : (isSoft && myTotal < 21 ? `${myTotal - 10} 또는 ${myTotal}` : '')));

    mdSlot.innerHTML = `
      <div>
        <p>${dealerCaption}</p>
        <div class="fan">${dealerCardsHtml}</div>
      </div>
      <div>
        <p>내 패</p>
        <div class="hand">${myCardsHtml || '<span class="cd bk l"></span>'}</div>
      </div>
      <div class="sumbox">
        <div class="num">${myCards.length > 0 ? myTotal : '-'}</div>
        ${sumSub ? `<span class="bj-sum-sub">${sumSub}</span>` : ''}
      </div>
    `;
  }

  function _renderActionBar(me, curPlayer, isSpectator) {
    const titleEl = document.getElementById('bj-prompt-title');
    const subEl = document.getElementById('bj-prompt-sub');
    const btnsEl = document.getElementById('bj-action-btns');
    if (!titleEl || !subEl || !btnsEl) return;

    if (_state.phase === 'gameover') {
      titleEl.textContent = '경기가 끝났어요';
      subEl.textContent = _state.endReason || '잠시 후 결과 화면으로 넘어갑니다.';
      btnsEl.innerHTML = '';
      return;
    }

    if (isSpectator) {
      titleEl.textContent = _state.phase === 'betting' ? '참가자들이 점수를 정하는 중이에요' : (curPlayer ? `${curPlayer.name} 차례예요` : '딜러 차례예요');
      subEl.textContent = '관전 중입니다.';
      btnsEl.innerHTML = '';
      return;
    }

    if (_state.phase === 'betting' && me) {
      const isReady = me.status === 'ready';
      const hasEnough = me.coins >= MIN_BET;
      const controllable = _isDevMode ? _state.players : _state.players.filter((p) => !p.isBot && !p.leftGame);
      const allReady = controllable.every((p) => p.status === 'ready' || p.coins < MIN_BET);
      const canStart = _isHost && allReady && _state.players.some((p) => p.bet >= MIN_BET && !p.leftGame);

      titleEl.textContent = isReady
        ? (_isHost && canStart ? '모두 준비됐어요. 시작할까요?' : '다른 사람을 기다리고 있어요')
        : '이번 라운드 걸 점수를 정하세요';
      subEl.textContent = hasEnough
        ? '점수를 고른 뒤 준비 완료를 눌러 주세요.'
        : '점수가 모자라요. 500점 보충하기를 눌러 주세요.';

      const parts = [];
      parts.push(`<button type="button" class="${_isHost && canStart ? 'al' : 'go'}" id="bj-bet-confirm"${hasEnough ? '' : ' disabled'}>${isReady ? '준비 취소' : '준비 완료'}</button>`);
      if (_isHost) {
        parts.push(`<button type="button" class="go" id="bj-bet-start"${canStart ? '' : ' disabled'}>카드 나누기</button>`);
      }
      btnsEl.innerHTML = parts.join('');

      const confirmBtn = document.getElementById('bj-bet-confirm');
      if (confirmBtn) {
        confirmBtn.addEventListener('click', () => {
          if (me.status === 'ready') {
            me.status = 'betting';
          } else {
            if (me.bet < MIN_BET && me.coins >= MIN_BET) me.bet = MIN_BET;
            me.status = 'ready';
            if (_isDevMode) {
              const nextPending = _state.players.find((p) => p.status !== 'ready' && p.coins >= MIN_BET);
              if (nextPending) _devBetSelectedId = String(nextPending.id);
            }
          }
          _notifyBetChange(me);
        });
      }
      const startBtn = document.getElementById('bj-bet-start');
      if (startBtn) {
        startBtn.addEventListener('click', () => {
          if (_isHost && canStart) _startRound();
        });
      }
      return;
    }

    if (_state.phase === 'dealer') {
      titleEl.textContent = '딜러가 카드를 뽑고 있어요';
      subEl.textContent = '합이 17 이상이 될 때까지 받아요.';
      btnsEl.innerHTML = '';
      return;
    }

    if (_state.phase === 'result') {
      const msg = me && me.result ? _getOppStatusText(me, false) : '라운드 종료';
      titleEl.textContent = `${_state.round}라운드 결과 · ${msg}`;
      subEl.textContent = '잠시 후 다음 라운드로 넘어가요.';
      btnsEl.innerHTML = '';
      return;
    }

    const isMyTurn = !_pendingActionLock && curPlayer && (_isDevMode || String(curPlayer.id) === _myId) && curPlayer.status === 'playing';
    if (isMyTurn) {
      const { total, isSoft } = _evaluateHand(curPlayer.cards);
      const bustNum = 22 - total;
      titleEl.textContent = '한 장 더 받을까요?';
      subEl.textContent = (isSoft || total <= 11)
        ? '지금은 한 장 더 받아도 21을 넘지 않아요.'
        : `${bustNum} 이상이 나오면 21을 넘어요.`;

      const canDouble = curPlayer.cards.length === 2 && curPlayer.coins >= curPlayer.bet;
      const parts = [];
      if (canDouble) {
        parts.push('<button type="button" class="al" data-bj-act="double">두 배로</button>');
      }
      parts.push('<button type="button" class="al" data-bj-act="stand">멈추기</button>');
      parts.push('<button type="button" class="go" data-bj-act="hit">한 장 받기</button>');
      btnsEl.innerHTML = parts.join('');

      btnsEl.querySelectorAll('[data-bj-act]').forEach((btn) => {
        btn.addEventListener('click', () => {
          if (_pendingActionLock) return;
          const act = btn.dataset.bjAct;
          if (_isHost) {
            const actorId = _isDevMode ? (curPlayer.id || _myId) : _myId;
            handleAction(act, actorId);
          } else {
            _pendingActionLock = true;
            _renderStage();
            _sendP2PAction(act);
          }
        });
      });
    } else {
      titleEl.textContent = curPlayer ? `${curPlayer.name} 차례예요` : '차례를 기다리고 있어요';
      subEl.textContent = '상대가 카드를 고르고 있어요.';
      btnsEl.innerHTML = '';
    }
  }

  /* ═══════════════════════════════════════════════════════════════════
     6. P2P 마스킹 동기화 & 퇴장 처리
     ═══════════════════════════════════════════════════════════════════ */
  function _sendP2PAction(action) {
    if (typeof P2P !== 'undefined' && typeof P2P.send === 'function') {
      P2P.send({ type: 'blackjack_action', action, playerId: _myId });
    }
  }

  function _maskStateForPeer(state, viewerPeerId) {
    const cloned = JSON.parse(JSON.stringify(state));
    cloned.deck = [];
    const vid = String(viewerPeerId || '');
    const revealDealer = cloned.phase === 'dealer' || cloned.phase === 'result' || cloned.phase === 'gameover';
    const revealOpponents = cloned.phase === 'result' || cloned.phase === 'gameover';

    if (!revealDealer && Array.isArray(cloned.dealerCards)) {
      cloned.dealerCards = cloned.dealerCards.map((c, idx) =>
        idx === 0 ? c : { hidden: true, suit: 'hidden', value: 'hidden', id: 'hidden' }
      );
    }

    if (!revealOpponents && Array.isArray(cloned.players)) {
      cloned.players = cloned.players.map((p) => {
        if (!p || !Array.isArray(p.cards)) return p;
        const isRecipient = vid && String(p.id) === vid;
        if (!isRecipient) {
          p.cards = p.cards.map(() => ({ hidden: true, suit: 'hidden', value: 'hidden', id: 'hidden' }));
        }
        return p;
      });
    }
    return cloned;
  }

  function _broadcastMaskedState(targetPeerId) {
    if (!_isHost || _isDevMode || typeof P2P === 'undefined' || typeof P2P.send !== 'function') return;
    if (targetPeerId) {
      P2P.send({ type: 'blackjack_sync', state: _maskStateForPeer(_state, targetPeerId) }, targetPeerId);
      return;
    }
    const peerIds = typeof P2P.getAuthorizedPeers === 'function'
      ? P2P.getAuthorizedPeers()
      : _state.players.filter((p) => !p.isHost && !p.isBot && p.id).map((p) => p.id);
    peerIds.forEach((peerId) => {
      if (!peerId) return;
      P2P.send({ type: 'blackjack_sync', state: _maskStateForPeer(_state, peerId) }, peerId);
    });
  }

  function _syncAndRender() {
    if (!_container) return;
    _renderStage();
    _broadcastMaskedState();
  }

  function _onP2PMessage(data, senderId) {
    if (!data || typeof data !== 'object') return;

    if (data.type === 'blackjack_action') {
      if (_isHost) {
        const verifiedActor = (senderId && senderId !== 'host') ? senderId : data.playerId;
        handleAction(data.action, verifiedActor);
      }
    } else if (data.type === 'blackjack_bet_update') {
      if (_isHost && _state.phase === 'betting') {
        const verifiedActor = (senderId && senderId !== 'host') ? senderId : data.playerId;
        const p = _state.players.find((x) => String(x.id) === String(verifiedActor));
        if (p) {
          if (data.refillChips && p.coins < MIN_BET) {
            p.coins += REFILL_SCORE;
            if (p.bet < MIN_BET) p.bet = MIN_BET;
          }
          if (typeof data.bet === 'number' && Number.isFinite(data.bet)) {
            p.bet = Math.max(0, Math.min(p.coins, Math.floor(data.bet)));
          }
          if (data.status === 'betting' || data.status === 'ready') {
            p.status = data.status;
          }
          _syncAndRender();
        }
      }
    } else if (data.type === 'blackjack_sync') {
      if (!_isHost && data.state) {
        _state = data.state;
        _pendingActionLock = false;
        if (_state.phase === 'result') _applyLocalSettlementEffects();
        _renderStage();
        if (_state.isGameOver || _state.phase === 'gameover') {
          _scheduleMatchEndCallback();
        }
      }
    }
  }

  function _scheduleMatchEndCallback() {
    if (_endResultScheduled || !_onResult) return;
    _endResultScheduled = true;
    clearTimeout(_botTimer);
    clearInterval(_turnCountdownTimer);
    clearTimeout(_dealerRevealTimer);
    clearTimeout(_nextRoundTimer);
    const survivor = _state.players.find((p) => !p.leftGame) || _state.players[0];
    const winnerId = _state.winnerId || (survivor ? String(survivor.id) : null);
    const isSpectator = !_isDevMode && !!(_context && _context.isSpectator);
    const iWon = !isSpectator && !!winnerId && String(winnerId) === String(_myId);
    const reason = _state.endReason || (iWon ? '상대방이 나가서 승리했어요!' : `${survivor ? survivor.name : '상대방'} 승리! (상대방 퇴장)`);
    if (_finishTimer) clearTimeout(_finishTimer);
    _finishTimer = setTimeout(() => {
      _finishTimer = null;
      if (_onResult) _onResult(iWon, reason);
    }, 600);
  }

  function sendSnapshotTo(targetPeerId) {
    if (!_isHost) return;
    _broadcastMaskedState(targetPeerId);
  }

  function removePlayer(playerId) {
    if (_state.isGameOver) return;
    const p = _state.players.find((x) => String(x.id) === String(playerId));
    if (!p || p.leftGame) return;

    p.leftGame = true;
    p.status = 'bust';
    p.coins = 0;

    const remaining = _state.players.filter((x) => !x.leftGame);
    if (remaining.length <= 1) {
      const survivor = remaining[0] || null;
      _state.isGameOver = true;
      _state.phase = 'gameover';
      _state.winnerId = survivor ? String(survivor.id) : null;
      _state.endReason = survivor ? '상대방이 나가서 승리했어요!' : '경기가 종료되었습니다.';
      if (_isHost) _syncAndRender();
      _scheduleMatchEndCallback();
      return;
    }

    if (_isHost) {
      if (_state.phase === 'playing') {
        if (String(_state.players[_state.currentTurnIdx]?.id) === String(playerId)) {
          _advanceTurn();
        } else {
          _syncAndRender();
        }
      } else if (_state.phase === 'betting') {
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
        clearInterval(_turnCountdownTimer);
        clearTimeout(_botTimer);
        clearTimeout(_dealerRevealTimer);
        clearTimeout(_nextRoundTimer);
        Object.assign(_state, patch);
        _turnTimeLeft = 10;
        _renderStage();
      }
    }
  };
})();
