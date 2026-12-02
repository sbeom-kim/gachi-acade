/**
 * blackjack.js - 가치아케이드 블랙잭 (Blackjack)
 * 2~5인 실시간 멀티플레이 & AI 봇 지원, 판돈/코인 시스템, Hit/Stand 구현
 * 규칙: UI AI스럽지 않고 심플하게, 이모지 배제, 네온 효과 배제, 캐주얼 SVG 카드 사용
 */
const BlackjackGame = (() => {
  'use strict';

  /* ── 트럼프 카드 52장 정의 ── */
  const SUITS = ['spades', 'hearts', 'diamonds', 'clubs'];
  const SUIT_SYMBOLS = { spades: '\u2660', hearts: '\u2665', diamonds: '\u2666', clubs: '\u2663' };
  const SUIT_COLORS = { spades: '#1e293b', hearts: '#dc2626', diamonds: '#dc2626', clubs: '#1e293b' };
  const VALUES = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];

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

  /* ── 캐주얼 SVG 카드 렌더러 (심플하고 모던한 플랫 벡터) ── */
  function _renderCardSVG(card, faceDown = false) {
    if (faceDown || !card) {
      return `<div class="bj-card bj-card-back">
        <svg viewBox="0 0 70 100" xmlns="http://www.w3.org/2000/svg">
          <rect x="2" y="2" width="66" height="96" rx="8" fill="#334155" stroke="#111111" stroke-width="2.5"/>
          <rect x="7" y="7" width="56" height="86" rx="5" fill="none" stroke="#64748b" stroke-width="1.5" stroke-dasharray="4 3"/>
          <circle cx="35" cy="50" r="14" fill="#1e293b" stroke="#111111" stroke-width="2"/>
          <text x="35" y="55" text-anchor="middle" font-size="16" font-weight="900" fill="#f8fafc" font-family="Pretendard,sans-serif">?</text>
        </svg>
      </div>`;
    }

    const sym = SUIT_SYMBOLS[card.suit] || '';
    const color = SUIT_COLORS[card.suit] || '#1e293b';
    const displayVal = card.value || '';

    return `<div class="bj-card bj-card-front">
      <svg viewBox="0 0 70 100" xmlns="http://www.w3.org/2000/svg">
        <rect x="2" y="2" width="66" height="96" rx="8" fill="#ffffff" stroke="#111111" stroke-width="2.5"/>
        <text x="8" y="20" font-size="14" font-weight="900" fill="${color}" font-family="Pretendard,sans-serif">${displayVal}</text>
        <text x="8" y="34" font-size="12" fill="${color}" font-family="Pretendard,sans-serif">${sym}</text>
        <text x="35" y="62" text-anchor="middle" font-size="28" fill="${color}" font-family="Pretendard,sans-serif">${sym}</text>
        <g transform="rotate(180 35 50)">
          <text x="8" y="20" font-size="14" font-weight="900" fill="${color}" font-family="Pretendard,sans-serif">${displayVal}</text>
          <text x="8" y="34" font-size="12" fill="${color}" font-family="Pretendard,sans-serif">${sym}</text>
        </g>
      </svg>
    </div>`;
  }

  /* ── 블랙잭 핸드 계산 ── */
  function _calcHandValue(cards) {
    if (!cards || !Array.isArray(cards)) return 0;
    let total = 0;
    let aces = 0;
    for (const c of cards) {
      if (!c) continue;
      if (c.value === 'A') { total += 11; aces++; }
      else if (['J', 'Q', 'K'].includes(c.value)) { total += 10; }
      else { total += parseInt(c.value, 10); }
    }
    while (total > 21 && aces > 0) { total -= 10; aces--; }
    return total;
  }

  function _isBlackjack(cards) {
    return Array.isArray(cards) && cards.length === 2 && _calcHandValue(cards) === 21;
  }

  /* ── 사람 같은 봇 닉네임 풀 ── */
  const BOT_NICKNAMES = [
    '카드마스터', '럭키세븐', '도박사', '에이스헌터', '잭팟왕',
    '딜러킬러', '블랙잭장인', '하이롤러', '포커페이스', '올인맨'
  ];

  /* ── 게임 상태 변수 ── */
  let _container = null;
  let _onResult = null;
  let _context = null;
  let _myId = null;
  let _isHost = false;

  const DEFAULT_BET = 100;
  const MIN_BET = 100;
  const BET_STEP = 100;

  let _state = {
    phase: 'betting', // 'betting' | 'playing' | 'dealer' | 'result'
    round: 1,
    currentTurnIdx: 0,
    dealerCards: [],
    players: [],
    deck: [],
    isGameOver: false,
    pot: 0
  };

  let _botTimer = null;
  let _turnCountdownTimer = null;
  let _turnTimeLeft = 20;
  let _dealerRevealTimer = null;
  let _nextRoundTimer = null;

  /* ═══════════════════════════════════════════════════════════════════
     1. 초기화 & 생명주기
     ═══════════════════════════════════════════════════════════════════ */
  function init(container, onResult, context) {
    _container = container;
    _onResult = onResult;
    _context = context || {};
    _myId = String(_context.myId || 'host');
    _isHost = (typeof P2P !== 'undefined' && typeof P2P.isHost === 'function') ? P2P.isHost() : !!_context.isHost;

    if (typeof P2P !== 'undefined' && typeof P2P.onMessage === 'function') {
      P2P.offMessage(_onP2PMessage);
      P2P.onMessage(_onP2PMessage);
    }

    _state.round = 1;
    _state.isGameOver = false;
    _state.phase = 'betting';
    _state.pot = 0;

    // 참가자 목록 초기화 (최대 5인)
    const rawPlayers = (_context.players && _context.players.length > 0)
      ? _context.players.slice(0, 5)
      : [{ id: _myId, name: '나', isHost: true }];

    let botNickIdx = 0;
    const shuffledNicknames = [...BOT_NICKNAMES].sort(() => Math.random() - 0.5);

    // 보유 코인 산출 (context 우선, 로컬스토리지 fallback)
    let myStoredCoins = (typeof _context.myCoins === 'number')
      ? _context.myCoins
      : parseInt(localStorage.getItem('arcade_user_coins') || '0', 10);
    if (isNaN(myStoredCoins) || myStoredCoins < 0) myStoredCoins = 0;

    _state.players = rawPlayers.map(p => {
      let assignedName = p.name || '플레이어';
      if (p.isBot && (!p.name || p.name.startsWith('봇') || p.name.startsWith('Bot'))) {
        assignedName = shuffledNicknames[botNickIdx++ % shuffledNicknames.length];
      }

      const isMe = String(p.id) === _myId;
      // 봇은 3,000~10,000 코인 가상 보유, 플레이어는 실제 코인 보유
      const playerCoins = p.isBot
        ? (3000 + Math.floor(Math.random() * 7000))
        : (isMe ? myStoredCoins : (p.coins || 1000));

      const initialBet = Math.min(playerCoins >= MIN_BET ? DEFAULT_BET : 0, playerCoins);

      return {
        id: String(p.id),
        name: assignedName,
        isBot: !!p.isBot,
        isHost: !!p.isHost,
        coins: playerCoins,
        bet: initialBet,
        cards: [],
        status: 'betting', // 'betting' | 'ready' | 'playing' | 'stand' | 'bust' | 'blackjack'
        result: null, // 'win' | 'lose' | 'push' | 'blackjack_win'
        payout: 0,
        avatarIcon: p.avatarIcon || 'fa-solid fa-user',
        avatarColor: p.avatarColor || '#38a169'
      };
    });

    _renderTemplate();
    _renderBettingPhase();

    // 내가 게스트라면 내 보유 코인 정보를 호스트에게 알려 동기화
    if (!_isHost && typeof P2P !== 'undefined' && typeof P2P.send === 'function') {
      const me = _state.players.find(p => String(p.id) === _myId);
      if (me) {
        P2P.send({
          type: 'blackjack_bet_update',
          playerId: _myId,
          coins: me.coins,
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
    if (typeof P2P !== 'undefined' && typeof P2P.offMessage === 'function') {
      P2P.offMessage(_onP2PMessage);
    }
    if (_container) _container.innerHTML = '';
  }

  /* ═══════════════════════════════════════════════════════════════════
     2. 베팅 페이즈 (게임 진입 전 판돈 설정)
     ═══════════════════════════════════════════════════════════════════ */
  function _renderBettingPhase() {
    _state.phase = 'betting';
    _state.currentTurnIdx = -1;
    clearInterval(_turnCountdownTimer);
    clearTimeout(_botTimer);

    // 봇은 자동으로 판돈 결정 및 준비 완료 처리
    if (_isHost) {
      _state.players.forEach(p => {
        if (p.isBot) {
          const maxAffordable = Math.floor(p.coins / BET_STEP) * BET_STEP;
          const randomMultiplier = 1 + Math.floor(Math.random() * 4);
          p.bet = Math.min(maxAffordable, DEFAULT_BET * randomMultiplier);
          if (p.bet < MIN_BET && p.coins >= MIN_BET) p.bet = MIN_BET;
          p.status = 'ready';
        } else if (p.coins < MIN_BET) {
          p.bet = 0;
          p.status = 'betting';
        }
      });
    }

    _updateBettingUI();
    _syncAndRender();
  }

  function _updateBettingUI() {
    const betArea = document.getElementById('bj-betting-area');
    if (!betArea) return;

    const me = _state.players.find(p => String(p.id) === _myId);
    if (!me) return;

    const isReady = me.status === 'ready';
    const canDecrease = !isReady && me.bet > MIN_BET;
    const canIncrease = !isReady && (me.bet + BET_STEP <= me.coins);
    const hasEnoughCoins = me.coins >= MIN_BET;

    // 모든 참가자가 준비되었는지 확인 (호스트 게임 시작 버튼 활성화용)
    const humanPlayers = _state.players.filter(p => !p.isBot);
    const allHumansReady = humanPlayers.every(p => p.status === 'ready' || p.coins < MIN_BET);
    const canStartGame = _isHost && allHumansReady && _state.players.some(p => p.bet >= MIN_BET);

    betArea.innerHTML = `
      <div class="bj-bet-setup">
        <div class="bj-bet-title">판돈 설정</div>
        <div class="bj-bet-my-coins">보유 코인: <strong>${me.coins.toLocaleString()}</strong></div>

        ${!hasEnoughCoins ? `
          <div class="bj-bet-warning">
            <i class="fa-solid fa-circle-exclamation"></i> 코인 부족 (최소 100)
          </div>
          <button type="button" class="btn btn-secondary btn-sm" id="btn-bj-free-coins">
            <i class="fa-solid fa-coins"></i> 500 충전
          </button>
        ` : ''}

        <div class="bj-bet-control-row">
          <button type="button" class="bj-bet-step-btn" id="bj-bet-minus" ${canDecrease ? '' : 'disabled'}>-${BET_STEP}</button>
          <div class="bj-bet-amount-display">
            <span class="bj-bet-amount-value">${me.bet.toLocaleString()}</span>
          </div>
          <button type="button" class="bj-bet-step-btn" id="bj-bet-plus" ${canIncrease ? '' : 'disabled'}>+${BET_STEP}</button>
        </div>

        <div class="bj-bet-players-preview">
          ${_state.players.map(p => {
            const isPMe = String(p.id) === _myId;
            const pReady = p.status === 'ready';
            return `
              <div class="bj-bet-player-pill ${isPMe ? 'is-me' : ''} ${pReady ? 'ready' : ''}">
                <span class="bj-bpp-name">${_escapeHtml(p.name)}</span>
                <span class="bj-bpp-bet">${p.bet.toLocaleString()}</span>
                <span class="bj-bpp-status">${pReady ? '준비' : '대기'}</span>
              </div>
            `;
          }).join('')}
        </div>

        <div class="bj-bet-actions-row">
          <button type="button" class="bj-bet-confirm-btn ${isReady ? 'is-ready' : ''}" id="bj-bet-confirm" ${!hasEnoughCoins ? 'disabled' : ''}>
            ${isReady ? '준비 취소' : '준비'}
          </button>

          ${_isHost ? `
            <button type="button" class="bj-bet-start-btn" id="bj-bet-start" ${canStartGame ? '' : 'disabled'}>
              시작
            </button>
          ` : `
            <div class="bj-bet-guest-wait">
              ${isReady ? '방장 시작 대기 중' : '판돈을 정하고 준비를 눌러주세요'}
            </div>
          `}
        </div>
      </div>
    `;

    // 이벤트 리스너 연결
    const minusBtn = document.getElementById('bj-bet-minus');
    const plusBtn = document.getElementById('bj-bet-plus');
    const confirmBtn = document.getElementById('bj-bet-confirm');
    const startBtn = document.getElementById('bj-bet-start');
    const freeCoinsBtn = document.getElementById('btn-bj-free-coins');

    if (freeCoinsBtn) {
      freeCoinsBtn.addEventListener('click', () => {
        me.coins += 500;
        if (me.bet < MIN_BET) me.bet = MIN_BET;
        _saveLocalCoins(me.coins);
        _notifyBetChange(me);
        _updateBettingUI();
      });
    }

    if (minusBtn) {
      minusBtn.addEventListener('click', () => {
        if (me.bet > MIN_BET) {
          me.bet -= BET_STEP;
          me.status = 'betting';
          _notifyBetChange(me);
          _updateBettingUI();
        }
      });
    }

    if (plusBtn) {
      plusBtn.addEventListener('click', () => {
        if (me.bet + BET_STEP <= me.coins) {
          me.bet += BET_STEP;
          me.status = 'betting';
          _notifyBetChange(me);
          _updateBettingUI();
        }
      });
    }

    if (confirmBtn) {
      confirmBtn.addEventListener('click', () => {
        if (me.status === 'ready') {
          me.status = 'betting';
        } else {
          if (me.bet < MIN_BET && me.coins >= MIN_BET) me.bet = MIN_BET;
          me.status = 'ready';
        }
        _notifyBetChange(me);
        _updateBettingUI();
      });
    }

    if (startBtn) {
      startBtn.addEventListener('click', () => {
        if (_isHost && canStartGame) {
          _startRound();
        }
      });
    }
  }

  function _notifyBetChange(player) {
    if (_isHost) {
      _syncAndRender();
    } else if (typeof P2P !== 'undefined' && typeof P2P.send === 'function') {
      P2P.send({
        type: 'blackjack_bet_update',
        playerId: player.id,
        coins: player.coins,
        bet: player.bet,
        status: player.status
      });
    }
  }

  function _saveLocalCoins(newCoins) {
    localStorage.setItem('arcade_user_coins', String(newCoins));
    if (_context && typeof _context.updateCoins === 'function') {
      _context.updateCoins(newCoins);
    }
  }

  /* ═══════════════════════════════════════════════════════════════════
     3. 라운드 시작 (판돈 차감 및 카드 배분)
     ═══════════════════════════════════════════════════════════════════ */
  function _startRound() {
    _state.phase = 'playing';
    _state.deck = _shuffleDeck(_buildDeck());
    _state.dealerCards = [];
    _state.pot = 0;

    // 참가자 판돈 차감
    _state.players.forEach(p => {
      if (p.bet > 0 && p.coins >= p.bet) {
        p.coins -= p.bet;
        _state.pot += p.bet;
        p.cards = [];
        p.status = 'playing';
        p.result = null;
        p.payout = 0;
      } else {
        p.status = 'stand'; // 코인 부족 시 이번 판 관전/휴식
        p.cards = [];
      }
    });

    // 내 코인 즉시 저장
    const me = _state.players.find(p => String(p.id) === _myId);
    if (me && !me.isBot) {
      _saveLocalCoins(me.coins);
    }

    // 초기 카드 배분 (각 플레이어 2장, 딜러 2장)
    for (let i = 0; i < 2; i++) {
      _state.players.forEach(p => {
        if (p.status === 'playing') {
          p.cards.push(_state.deck.pop());
        }
      });
      _state.dealerCards.push(_state.deck.pop());
    }

    // 블랙잭(처음 2장 21점) 즉시 확인
    _state.players.forEach(p => {
      if (p.status === 'playing' && _isBlackjack(p.cards)) {
        p.status = 'blackjack';
      }
    });

    if (window.Sound && typeof Sound.playClick === 'function') {
      Sound.playClick();
    }

    // 첫 번째 플레이어 턴 찾기
    _state.currentTurnIdx = _findNextPlayableIdx(-1);

    if (_state.currentTurnIdx === -1) {
      // 모든 플레이어가 블랙잭이거나 진행 불가면 곧바로 딜러 턴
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

  /* ═══════════════════════════════════════════════════════════════════
     4. Hit & Stand 액션 처리
     ═══════════════════════════════════════════════════════════════════ */
  function handleAction(action, playerId) {
    if (_state.phase !== 'playing') return;
    const curPlayer = _state.players[_state.currentTurnIdx];
    if (!curPlayer || String(curPlayer.id) !== String(playerId)) return;
    if (curPlayer.status !== 'playing') return;

    clearInterval(_turnCountdownTimer);

    if (action === 'hit') {
      if (_state.deck.length === 0) {
        _state.deck = _shuffleDeck(_buildDeck());
      }
      curPlayer.cards.push(_state.deck.pop());
      const val = _calcHandValue(curPlayer.cards);

      if (window.Sound && typeof Sound.playClick === 'function') {
        Sound.playClick();
      }

      if (val > 21) {
        curPlayer.status = 'bust';
      } else if (val === 21) {
        curPlayer.status = 'stand';
      } else {
        // 21 미만이면 현재 플레이어가 추가 Hit / Stand 가능
        _syncAndRender();
        _startTurnTimer();
        return;
      }
    } else if (action === 'stand') {
      curPlayer.status = 'stand';
      if (window.Sound && typeof Sound.playClick === 'function') {
        Sound.playClick();
      }
    }

    _advanceTurn();
  }

  function _advanceTurn() {
    // 현재 턴 플레이어 이후로 아직 'playing' 중인 플레이어가 있는지 검사
    let nextIdx = -1;
    for (let i = _state.currentTurnIdx + 1; i < _state.players.length; i++) {
      if (_state.players[i].status === 'playing') {
        nextIdx = i;
        break;
      }
    }

    if (nextIdx === -1) {
      // 모든 플레이어가 턴을 마쳤으면 딜러 턴으로 전환
      _dealerTurn();
    } else {
      _state.currentTurnIdx = nextIdx;
      _syncAndRender();
      _startTurnTimer();
    }
  }

  /* ═══════════════════════════════════════════════════════════════════
     5. 딜러 턴 (17 이상이 될 때까지 자동 드로우)
     ═══════════════════════════════════════════════════════════════════ */
  function _dealerTurn() {
    _state.phase = 'dealer';
    _state.currentTurnIdx = -1;
    clearInterval(_turnCountdownTimer);
    clearTimeout(_botTimer);

    _syncAndRender();

    if (_isHost) {
      setTimeout(() => _dealerStep(), 800);
    }
  }

  function _dealerStep() {
    const dealerVal = _calcHandValue(_state.dealerCards);

    // 모든 플레이어가 버스트면 딜러는 카드를 더 뽑지 않고 바로 정산
    const allPlayersBust = _state.players.filter(p => p.cards.length > 0).every(p => p.status === 'bust');

    if (allPlayersBust || dealerVal >= 17) {
      // 딜러 턴 완료 -> 정산 단계
      setTimeout(() => _resolveRound(), 600);
      return;
    }

    // 딜러 1장 추가 드로우
    if (_state.deck.length === 0) {
      _state.deck = _shuffleDeck(_buildDeck());
    }
    _state.dealerCards.push(_state.deck.pop());

    if (window.Sound && typeof Sound.playClick === 'function') {
      Sound.playClick();
    }

    _syncAndRender();

    _dealerRevealTimer = setTimeout(() => _dealerStep(), 900);
  }

  /* ═══════════════════════════════════════════════════════════════════
     6. 결과 판정 및 코인 정산
     ═══════════════════════════════════════════════════════════════════ */
  function _resolveRound() {
    _state.phase = 'result';
    const dealerVal = _calcHandValue(_state.dealerCards);
    const dealerBJ = _isBlackjack(_state.dealerCards);
    const dealerBust = dealerVal > 21;

    _state.players.forEach(p => {
      if (p.cards.length === 0 || p.bet <= 0) return;

      const playerVal = _calcHandValue(p.cards);
      const playerBJ = _isBlackjack(p.cards);

      if (p.status === 'bust') {
        p.result = 'lose';
        p.payout = 0;
      } else if (playerBJ && dealerBJ) {
        // 둘 다 블랙잭: 무승부 (베팅액 전액 반환)
        p.result = 'push';
        p.payout = p.bet;
        p.coins += p.payout;
      } else if (playerBJ) {
        // 플레이어 단독 블랙잭: 1.5배 보너스 배당 (총 2.5배)
        p.result = 'blackjack_win';
        p.payout = p.bet + Math.floor(p.bet * 1.5);
        p.coins += p.payout;
      } else if (dealerBJ) {
        // 딜러 단독 블랙잭: 패배
        p.result = 'lose';
        p.payout = 0;
      } else if (dealerBust) {
        // 딜러 버스트: 생존 플레이어 승리 (2배)
        p.result = 'win';
        p.payout = p.bet * 2;
        p.coins += p.payout;
      } else if (playerVal > dealerVal) {
        // 점수 승리
        p.result = 'win';
        p.payout = p.bet * 2;
        p.coins += p.payout;
      } else if (playerVal === dealerVal) {
        // 점수 무승부
        p.result = 'push';
        p.payout = p.bet;
        p.coins += p.payout;
      } else {
        // 점수 패배
        p.result = 'lose';
        p.payout = 0;
      }
    });

    // 로컬 사용자 코인 업데이트 및 영구 저장
    const me = _state.players.find(p => String(p.id) === _myId);
    if (me && !me.isBot) {
      _saveLocalCoins(me.coins);

      // Supabase 원격 코인 반영
      if (typeof AppSupabase !== 'undefined') {
        const user = AppSupabase.getCurrentUser && AppSupabase.getCurrentUser();
        if (user && typeof AppSupabase.setCoins === 'function') {
          AppSupabase.setCoins(user.id, me.coins).catch(() => {});
        }
      }

      // 사운드 효과
      if (window.Sound) {
        if (me.result === 'win' || me.result === 'blackjack_win') {
          if (typeof Sound.playWin === 'function') Sound.playWin();
        } else if (me.result === 'lose') {
          if (typeof Sound.playLose === 'function') Sound.playLose();
        }
      }
    }

    _syncAndRender();

    // 5초 후 다음 라운드 판돈 설정으로 자동 이동
    if (_isHost) {
      _nextRoundTimer = setTimeout(() => {
        if (_state.isGameOver) return;
        _state.round++;
        _state.players.forEach(p => {
          p.status = 'betting';
          p.cards = [];
          p.result = null;
          p.payout = 0;
          if (p.coins < MIN_BET) p.bet = 0;
        });
        _renderBettingPhase();
      }, 5000);
    }
  }

  /* ═══════════════════════════════════════════════════════════════════
     7. AI 봇 타이머 & 의사결정
     ═══════════════════════════════════════════════════════════════════ */
  function _startTurnTimer() {
    clearInterval(_turnCountdownTimer);
    clearTimeout(_botTimer);

    _turnTimeLeft = 20;
    const curPlayer = _state.players[_state.currentTurnIdx];
    if (!curPlayer || curPlayer.status !== 'playing') return;

    _updateTurnLabel();

    // 봇의 경우 자연스러운 생각 시간 후 결정
    if (curPlayer.isBot && _isHost) {
      const thinkDelay = 800 + Math.random() * 800;
      _botTimer = setTimeout(() => {
        _executeBotDecision(curPlayer);
      }, thinkDelay);
      return;
    }

    // 플레이어 턴 타이머 (시간 초과 시 자동 Stand)
    _turnCountdownTimer = setInterval(() => {
      _turnTimeLeft--;
      _updateTurnLabel();
      if (_turnTimeLeft <= 0) {
        clearInterval(_turnCountdownTimer);
        if (String(curPlayer.id) === _myId) {
          handleAction('stand', curPlayer.id);
          _sendP2PAction('stand');
        } else if (_isHost) {
          handleAction('stand', curPlayer.id);
        }
      }
    }, 1000);
  }

  function _executeBotDecision(bot) {
    const val = _calcHandValue(bot.cards);
    const softHand = bot.cards.some(c => c.value === 'A') && val <= 21 && (val - 11) >= 0;

    if (val <= 11) {
      handleAction('hit', bot.id);
    } else if (val <= 15) {
      // 12~15: 80% 확률로 Hit
      if (Math.random() < 0.8) handleAction('hit', bot.id);
      else handleAction('stand', bot.id);
    } else if (val === 16) {
      // 16: 50% 확률로 Hit
      if (Math.random() < 0.5) handleAction('hit', bot.id);
      else handleAction('stand', bot.id);
    } else if (val === 17 && softHand) {
      // 소프트 17: Hit 유리
      if (Math.random() < 0.6) handleAction('hit', bot.id);
      else handleAction('stand', bot.id);
    } else {
      handleAction('stand', bot.id);
    }
  }

  /* ═══════════════════════════════════════════════════════════════════
     8. 템플릿 렌더링 & UI 뷰 (미니멀, 이모지 배제, 네온 배제)
     ═══════════════════════════════════════════════════════════════════ */
  function _renderTemplate() {
    if (!_container) return;

    _container.innerHTML = `
      <div class="bj-container">
        <!-- 상단 HUD 바 (턴 인디케이터 & 목표 안내 · 통일 규격) -->
        <div class="bj-top-bar game-hud-bar">
          <div class="turn-indicator" id="bj-turn-indicator">
            <span class="turn-label" id="bj-turn-label">
              <i class="fa-solid fa-diamond"></i>
              <span id="bj-turn-text">블랙잭</span>
            </span>
          </div>
          <div class="game-hud-group">
            <span class="game-hud-pill is-accent">
              <i class="fa-solid fa-crown"></i> 목표 21
            </span>
          </div>
        </div>

        <!-- 중앙 테이블 (차분하고 매트한 카지노 그린) -->
        <div class="bj-table-mat custom-scroll">
          <!-- 딜러 영역 -->
          <div class="bj-dealer-area" id="bj-dealer-area">
            <div class="bj-dealer-label">DEALER</div>
            <div class="bj-dealer-cards" id="bj-dealer-cards"></div>
            <div class="bj-dealer-score" id="bj-dealer-score"></div>
          </div>

          <!-- 베팅 화면 (게임 진입 전 판돈 설정) -->
          <div class="bj-betting-area" id="bj-betting-area"></div>

          <!-- 플레이어 좌석 영역 -->
          <div class="bj-players-row" id="bj-players-row"></div>
        </div>

        <!-- 하단 액션 버튼 (내 차례에만 활성화, 단순하고 명료한 Hit / Stand) -->
        <div class="bj-action-controls controls-disabled" id="bj-action-controls">
          <button type="button" class="bj-act-btn bj-btn-hit" data-act="hit">
            <i class="fa-solid fa-plus"></i> Hit
          </button>
          <button type="button" class="bj-act-btn bj-btn-stand" data-act="stand">
            <i class="fa-solid fa-hand"></i> Stand
          </button>
        </div>
      </div>
    `;

    // 액션 버튼 리스너
    _container.querySelectorAll('.bj-act-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const act = btn.dataset.act;
        handleAction(act, _myId);
        _sendP2PAction(act);
      });
    });
  }

  function _sendP2PAction(action) {
    if (typeof P2P !== 'undefined' && typeof P2P.send === 'function') {
      P2P.send({
        type: 'blackjack_action',
        action: action,
        playerId: _myId
      });
    }
  }

  function _syncAndRender() {
    if (!_container) return;

    // 딜러 영역 표시
    const dealerArea = document.getElementById('bj-dealer-area');
    const dealerCardsEl = document.getElementById('bj-dealer-cards');
    const dealerScoreEl = document.getElementById('bj-dealer-score');

    if (dealerArea && dealerCardsEl) {
      if (_state.phase === 'betting') {
        dealerArea.classList.add('hidden');
      } else {
        dealerArea.classList.remove('hidden');
        const showAll = _state.phase === 'dealer' || _state.phase === 'result';

        dealerCardsEl.innerHTML = _state.dealerCards.map((c, idx) => {
          return (idx === 1 && !showAll) ? _renderCardSVG(c, true) : _renderCardSVG(c, false);
        }).join('');

        if (dealerScoreEl) {
          if (showAll) {
            const val = _calcHandValue(_state.dealerCards);
            const isBJ = _isBlackjack(_state.dealerCards);
            let scoreStr = String(val);
            if (isBJ) scoreStr += ' (Blackjack)';
            else if (val > 21) scoreStr += ' (Bust)';
            dealerScoreEl.textContent = scoreStr;
            dealerScoreEl.className = 'bj-dealer-score' + (val > 21 ? ' bust' : '');
            dealerScoreEl.style.display = 'block';
          } else {
            // 진행 중에는 딜러 점수 숫자를 띄우지 않고 카드만 깔끔하게 보여줌
            dealerScoreEl.textContent = '';
            dealerScoreEl.style.display = 'none';
          }
        }
      }
    }

    // 베팅 영역 토글
    const betArea = document.getElementById('bj-betting-area');
    if (betArea) {
      if (_state.phase === 'betting') {
        betArea.classList.remove('hidden');
      } else {
        betArea.classList.add('hidden');
      }
    }

    // 플레이어 좌석 렌더링
    const playersRow = document.getElementById('bj-players-row');
    if (playersRow) {
      if (_state.phase === 'betting') {
        playersRow.classList.add('hidden');
      } else {
        playersRow.classList.remove('hidden');
        playersRow.innerHTML = _state.players.map((p, idx) => {
          const isMe = String(p.id) === _myId;
          const isCurTurn = idx === _state.currentTurnIdx && _state.phase === 'playing';
          const val = _calcHandValue(p.cards);

          // 상태 태그 (Bust, Stand 등)
          let statusTagHtml = '';
          if (p.status === 'bust') {
            statusTagHtml = '<span class="bj-status-tag bust">Bust</span>';
          } else if (p.status === 'blackjack') {
            statusTagHtml = '<span class="bj-status-tag blackjack">Blackjack</span>';
          } else if (p.status === 'stand') {
            statusTagHtml = '<span class="bj-status-tag stand">Stand</span>';
          }

          // 점수 노출 로직: 내 점수는 항상 보이고, 상대방 점수는 결과 발표 때만 공개!
          const isResultPhase = _state.phase === 'result';
          const shouldShowScore = isMe || isResultPhase;

          let scoreDisplayHtml = '';
          if (shouldShowScore && p.cards.length > 0) {
            scoreDisplayHtml = `
              <div class="bj-ps-score">
                <span class="bj-score-val">${val}</span>
                ${statusTagHtml}
              </div>
            `;
          } else if (statusTagHtml) {
            scoreDisplayHtml = `
              <div class="bj-ps-score">
                ${statusTagHtml}
              </div>
            `;
          } else {
            scoreDisplayHtml = '<div class="bj-ps-score bj-score-placeholder"></div>';
          }

          // 결과 텍스트 (단순화: +1,000 / -100 / 무승부)
          let resultText = '';
          let resultClass = '';
          if (isResultPhase && p.result) {
            switch (p.result) {
              case 'win':
                resultText = `+${p.payout.toLocaleString()}`;
                resultClass = 'win';
                break;
              case 'blackjack_win':
                resultText = `+${p.payout.toLocaleString()} (BJ)`;
                resultClass = 'win';
                break;
              case 'push':
                resultText = '무승부';
                resultClass = 'push';
                break;
              case 'lose':
                resultText = `-${p.bet.toLocaleString()}`;
                resultClass = 'lose';
                break;
            }
          }

          const cardsHtml = p.cards.map(c => _renderCardSVG(c, false)).join('');

          return `
            <div class="bj-player-seat ${isMe ? 'is-me' : ''} ${isCurTurn ? 'active-turn' : ''} ${p.status === 'bust' ? 'is-bust' : ''}">
              <div class="bj-ps-header">
                <div class="bj-ps-avatar" style="background:${p.avatarColor || '#38a169'};">
                  <i class="${p.avatarIcon || 'fa-solid fa-user'}"></i>
                </div>
                <div class="bj-ps-name">${_escapeHtml(p.name)}</div>
              </div>

              <div class="bj-ps-cards">${cardsHtml || '<div class="bj-no-cards">-</div>'}</div>

              ${scoreDisplayHtml}

              <div class="bj-ps-info">
                <span class="bj-ps-bet"><i class="fa-solid fa-coins"></i> ${p.bet.toLocaleString()}</span>
              </div>

              ${resultText ? `<div class="bj-ps-result ${resultClass}">${resultText}</div>` : ''}
            </div>
          `;
        }).join('');
      }
    }

    _updateActionControls();
    _updateTurnLabel();

    // 호스트면 모든 클라이언트에게 상태 브로드캐스트
    if (_isHost && typeof P2P !== 'undefined' && typeof P2P.send === 'function') {
      P2P.send({
        type: 'blackjack_sync',
        state: _state
      });
    }
  }

  function _updateActionControls() {
    const controls = document.getElementById('bj-action-controls');
    if (!controls) return;

    const curPlayer = _state.players[_state.currentTurnIdx];
    const isMyTurn = curPlayer && String(curPlayer.id) === _myId && curPlayer.status === 'playing' && _state.phase === 'playing';

    if (isMyTurn) {
      controls.classList.remove('controls-disabled');
    } else {
      controls.classList.add('controls-disabled');
    }
  }

  function _updateTurnLabel() {
    const turnLabelEl = document.getElementById('bj-turn-label');
    const turnTextEl = document.getElementById('bj-turn-text');
    if (!turnTextEl) return;

    if (_state.phase === 'betting') {
      if (turnLabelEl) turnLabelEl.className = 'turn-label';
      turnTextEl.textContent = '판돈 설정 중';
      return;
    }

    if (_state.phase === 'dealer') {
      if (turnLabelEl) turnLabelEl.className = 'turn-label opp-turn';
      turnTextEl.textContent = '딜러 차례';
      return;
    }

    if (_state.phase === 'result') {
      if (turnLabelEl) turnLabelEl.className = 'turn-label';
      turnTextEl.textContent = '결과';
      return;
    }

    const curPlayer = _state.players[_state.currentTurnIdx];
    if (!curPlayer) return;

    const isMyTurn = String(curPlayer.id) === _myId;
    if (turnLabelEl) {
      turnLabelEl.className = 'turn-label ' + (isMyTurn ? 'my-turn' : 'opp-turn');
    }
    turnTextEl.textContent = isMyTurn ? `내 차례 (${_turnTimeLeft}s)` : `${curPlayer.name} (${_turnTimeLeft}s)`;
  }

  /* ═══════════════════════════════════════════════════════════════════
     9. P2P 메시지 수신 및 동기화
     ═══════════════════════════════════════════════════════════════════ */
  function _onP2PMessage(data, senderId) {
    if (!data || typeof data !== 'object') return;

    if (data.type === 'blackjack_action') {
      if (_isHost) {
        handleAction(data.action, data.playerId || senderId);
      }
    } else if (data.type === 'blackjack_bet_update') {
      if (_isHost) {
        const p = _state.players.find(x => String(x.id) === String(data.playerId || senderId));
        if (p) {
          if (typeof data.bet === 'number') p.bet = data.bet;
          if (typeof data.coins === 'number') p.coins = data.coins;
          if (data.status) p.status = data.status;
          _updateBettingUI();
          _syncAndRender();
        }
      }
    } else if (data.type === 'blackjack_sync') {
      if (!_isHost && data.state) {
        _state = data.state;
        if (_state.phase === 'betting') {
          _updateBettingUI();
        }
        _syncAndRender();
      }
    }
  }

  function sendSnapshotTo(targetPeerId) {
    if (!_isHost) return;
    if (typeof P2P !== 'undefined' && typeof P2P.send === 'function') {
      P2P.send({
        type: 'blackjack_sync',
        state: _state
      }, targetPeerId);
    }
  }

  function removePlayer(playerId) {
    if (_state.isGameOver) return;
    const p = _state.players.find(x => String(x.id) === String(playerId));
    if (p) {
      p.status = 'bust';
      p.coins = 0;
      if (_isHost) {
        if (_state.phase === 'playing') {
          if (String(_state.players[_state.currentTurnIdx]?.id) === String(playerId)) {
            _advanceTurn();
          } else {
            _syncAndRender();
          }
        } else if (_state.phase === 'betting') {
          _updateBettingUI();
          _syncAndRender();
        }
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
