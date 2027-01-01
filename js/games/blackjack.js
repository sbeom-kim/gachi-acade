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

  /* ── 캐주얼 SVG 카드 렌더러 (심플 모던 벡터) ── */
  function _renderCardSVG(card, faceDown = false) {
    if (faceDown || !card) {
      return `<div class="bj-card bj-card-back">
        <svg viewBox="0 0 70 100" xmlns="http://www.w3.org/2000/svg">
          <rect x="2" y="2" width="66" height="96" rx="8" fill="#1e293b" stroke="#111111" stroke-width="2.5"/>
          <rect x="8" y="8" width="54" height="84" rx="5" fill="#273549" stroke="#475569" stroke-width="1.5"/>
          <polygon points="35,28 50,50 35,72 20,50" fill="#1e293b" stroke="#94a3b8" stroke-width="1.8"/>
          <polygon points="35,38 43,50 35,62 27,50" fill="#475569"/>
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

  /* ── 블랙잭 핸드 계산 (Soft 여부 포함) ── */
  function _evaluateHand(cards) {
    if (!cards || !Array.isArray(cards)) return { total: 0, isSoft: false };
    let total = 0;
    let aces = 0;
    for (const c of cards) {
      if (!c) continue;
      if (c.value === 'A') { total += 11; aces++; }
      else if (['J', 'Q', 'K'].includes(c.value)) { total += 10; }
      else { total += parseInt(c.value, 10); }
    }
    while (total > 21 && aces > 0) { total -= 10; aces--; }
    return { total, isSoft: aces > 0 };
  }

  function _calcHandValue(cards) {
    return _evaluateHand(cards).total;
  }

  function _getCardPoint(card) {
    if (!card) return 0;
    if (card.value === 'A') return 11;
    if (['J', 'Q', 'K'].includes(card.value)) return 10;
    return parseInt(card.value, 10) || 0;
  }

  function _isBlackjack(cards) {
    return Array.isArray(cards) && cards.length === 2 && _calcHandValue(cards) === 21;
  }

  /* ── 자연스러운 플레이어 닉네임 풀 ── */
  const BOT_NICKNAMES = [
    '민준', '서연', '지훈', '하은', '도윤',
    '수빈', '현우', '예진', '주원', '유진'
  ];

  /* ── 게임 상태 변수 ── */
  let _container = null;
  let _onResult = null;
  let _context = null;
  let _myId = null;
  let _isHost = false;

  const START_CHIPS = 2000;
  const REFILL_CHIPS = 500;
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
  let _finishTimer = null;
  let _endResultScheduled = false;
  let _pendingActionLock = false;
  let _lastSettledRound = 0;
  let _isDevMode = false;
  let _devBetSelectedId = null;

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
    _endResultScheduled = false;
    if (_finishTimer) { clearTimeout(_finishTimer); _finishTimer = null; }
    _pendingActionLock = false;
    _lastSettledRound = 0;

    // 참가자 목록 초기화 (최대 5인)
    const rawPlayers = (_context.players && _context.players.length > 0)
      ? _context.players.slice(0, 5)
      : [{ id: _myId, name: '나', isHost: true }];

    let botNickIdx = 0;
    const shuffledNicknames = [...BOT_NICKNAMES].sort(() => Math.random() - 0.5);

    // 블랙잭 전용 게임 칩 초기화 (상점 실제 코인/localStorage/Supabase와 완전 분리)
    _state.players = rawPlayers.map(p => {
      let assignedName = p.name || '플레이어';
      if (!_isDevMode && p.isBot && (!p.name || p.name.startsWith('테스트봇') || p.name.startsWith('봇') || p.name.startsWith('Bot'))) {
        assignedName = shuffledNicknames[botNickIdx++ % shuffledNicknames.length];
      }

      const playerChips = p.isBot
        ? (3000 + Math.floor(Math.random() * 7000))
        : START_CHIPS;

      const initialBet = Math.min(playerChips >= MIN_BET ? DEFAULT_BET : 0, playerChips);

      return {
        id: String(p.id),
        name: assignedName,
        isBot: !!p.isBot,
        isHost: !!p.isHost,
        coins: playerChips,
        bet: initialBet,
        cards: [],
        status: 'betting', // 'betting' | 'ready' | 'playing' | 'stand' | 'bust' | 'blackjack'
        doubled: false,
        result: null, // 'win' | 'lose' | 'push' | 'blackjack_win'
        payout: 0,
        leftGame: false,
        avatarIcon: p.avatarIcon || 'fa-solid fa-user',
        avatarColor: p.avatarColor || '#38a169',
        profileCard: p.profileCard || 'default',
        avatarFrame: p.avatarFrame || 'default'
      };
    });

    _renderTemplate();
    _renderBettingPhase();

    // 게스트는 초기 베팅 설정을 호스트에게 전달 (칩 잔액은 호스트가 권한 관리)
    if (!_isHost && typeof P2P !== 'undefined' && typeof P2P.send === 'function') {
      const me = _state.players.find(p => String(p.id) === _myId);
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
    if (_container) _container.innerHTML = '';
  }

  /* ═══════════════════════════════════════════════════════════════════
     2. 베팅 페이즈 (게임 진입 전 판돈 설정)
     ═══════════════════════════════════════════════════════════════════ */
  function _renderBettingPhase() {
    _state.phase = 'betting';
    _state.currentTurnIdx = -1;
    _devBetSelectedId = _myId;
    clearInterval(_turnCountdownTimer);
    clearTimeout(_botTimer);

    // 봇은 보유 코인 비율에 맞게 자연스럽게 베팅 결정 & 파산 시 리바이
    if (_isHost) {
      _state.players.forEach(p => {
        if (!_isDevMode && p.isBot) {
          if (p.coins < MIN_BET) {
            p.coins = 3000 + Math.floor(Math.random() * 3000);
          }
          const maxAffordable = Math.floor(p.coins / BET_STEP) * BET_STEP;
          const randomMultiplier = 1 + Math.floor(Math.random() * 5);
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

    const me = _isDevMode
      ? (_state.players.find(p => String(p.id) === String(_devBetSelectedId)) || _state.players[0])
      : _state.players.find(p => String(p.id) === _myId);
    if (!me) {
      betArea.innerHTML = `
        <div class="bj-bet-setup">
          <div class="bj-bet-title">판돈 설정 · Round ${_state.round} (관전 중)</div>
          <div class="bj-bet-my-coins"><i class="fa-solid fa-eye"></i> 참가자들이 판돈을 설정하고 있습니다...</div>
          <div class="bj-bet-players-preview">
            ${_state.players.map(p => {
              const pReady = p.status === 'ready';
              const cRaw = String(p.profileCard || '').trim();
              const cId = (cRaw && cRaw !== 'default' && /^[a-z0-9_-]{1,24}$/.test(cRaw)) ? cRaw : '';
              const cCls = cId ? `pcard-theme-${cId}` : '';
              const fRaw = String(p.avatarFrame || '').trim().replace(/_/g, '-');
              const fCls = (fRaw && fRaw !== 'default' && fRaw !== 'frame-default' && /^[a-z0-9-]{1,32}$/.test(fRaw))
                ? (fRaw.startsWith('frame-') ? fRaw : `frame-${fRaw}`) : '';
              const bg = /^#[0-9a-fA-F]{3,8}$/.test(String(p.avatarColor || '').trim()) ? String(p.avatarColor).trim() : '#38a169';
              const avIcon = /^(?:ga-avatar ga-av-[a-z0-9-]{1,24}|fa-(?:solid|regular) fa-[a-z0-9-]{1,24})$/.test(String(p.avatarIcon || '').trim()) ? String(p.avatarIcon).trim() : 'ga-avatar ga-av-dog';
              return `
                <div class="bj-bet-player-pill ${cCls} ${pReady ? 'ready' : ''}" data-pid="${_escapeHtml(p.id)}">
                  <span class="g-mini-opp-av ${fCls}" style="background:${bg};"><i class="${avIcon}"></i></span>
                  <span class="bj-bpp-name">${_escapeHtml(p.name)}</span>
                  <span class="bj-bpp-bet">${p.bet.toLocaleString()}</span>
                  <span class="bj-bpp-status">${pReady ? '준비' : '대기'}</span>
                </div>
              `;
            }).join('')}
          </div>
        </div>
      `;
      return;
    }

    const isReady = me.status === 'ready';
    const canDecrease = !isReady && me.bet > MIN_BET;
    const canIncrease = !isReady && (me.bet + BET_STEP <= me.coins);
    const hasEnoughCoins = me.coins >= MIN_BET;
    const maxAffordable = Math.floor(me.coins / BET_STEP) * BET_STEP;

    // 모든 참가자가 준비되었는지 확인 (호스트 게임 시작 버튼 활성화용)
    const controllablePlayers = _isDevMode ? _state.players : _state.players.filter(p => !p.isBot);
    const allHumansReady = controllablePlayers.every(p => p.status === 'ready' || p.coins < MIN_BET);
    const canStartGame = _isHost && allHumansReady && _state.players.some(p => p.bet >= MIN_BET);

    betArea.innerHTML = `
      <div class="bj-bet-setup">
        <div class="bj-bet-title">판돈 설정 · Round ${_state.round}</div>
        <div class="bj-bet-my-coins">${_isDevMode ? `[${_escapeHtml(me.name)}] ` : ''}보유 칩: <strong>${me.coins.toLocaleString()}</strong></div>

        ${!hasEnoughCoins ? `
          <div class="bj-bet-warning">
            <i class="fa-solid fa-circle-exclamation"></i> 칩 부족 (최소 100 · 게임 전용 칩)
          </div>
          <button type="button" class="btn btn-secondary btn-sm" id="btn-bj-free-coins">
            <i class="fa-solid fa-coins"></i> ${REFILL_CHIPS} 칩 보충
          </button>
        ` : ''}

        <div class="bj-bet-control-row">
          <button type="button" class="bj-bet-step-btn" id="bj-bet-minus" ${canDecrease ? '' : 'disabled'}>-${BET_STEP}</button>
          <div class="bj-bet-amount-display">
            <span class="bj-bet-amount-value">${me.bet.toLocaleString()}</span>
          </div>
          <button type="button" class="bj-bet-step-btn" id="bj-bet-plus" ${canIncrease ? '' : 'disabled'}>+${BET_STEP}</button>
        </div>

        ${hasEnoughCoins ? `
          <div class="bj-bet-presets">
            <button type="button" class="bj-preset-chip" data-preset="min" ${isReady || me.bet === MIN_BET ? 'disabled' : ''}>최소</button>
            <button type="button" class="bj-preset-chip" data-preset="add500" ${isReady || me.bet + 500 > me.coins ? 'disabled' : ''}>+500</button>
            <button type="button" class="bj-preset-chip" data-preset="max" ${isReady || me.bet >= maxAffordable ? 'disabled' : ''}>최대</button>
          </div>
        ` : ''}

        <div class="bj-bet-players-preview">
          ${_state.players.map(p => {
            const isPMe = String(p.id) === (_isDevMode ? String(me.id) : _myId);
            const pReady = p.status === 'ready';
            const cRaw = String(p.profileCard || '').trim();
            const cId = (cRaw && cRaw !== 'default' && /^[a-z0-9_-]{1,24}$/.test(cRaw)) ? cRaw : '';
            const cCls = cId ? `pcard-theme-${cId}` : '';
            const fRaw = String(p.avatarFrame || '').trim().replace(/_/g, '-');
            const fCls = (fRaw && fRaw !== 'default' && fRaw !== 'frame-default' && /^[a-z0-9-]{1,32}$/.test(fRaw))
              ? (fRaw.startsWith('frame-') ? fRaw : `frame-${fRaw}`) : '';
            const bg = /^#[0-9a-fA-F]{3,8}$/.test(String(p.avatarColor || '').trim()) ? String(p.avatarColor).trim() : '#38a169';
            const avIcon = /^(?:ga-avatar ga-av-[a-z0-9-]{1,24}|fa-(?:solid|regular) fa-[a-z0-9-]{1,24})$/.test(String(p.avatarIcon || '').trim()) ? String(p.avatarIcon).trim() : 'ga-avatar ga-av-dog';
            return `
              <div class="bj-bet-player-pill ${cCls} ${isPMe ? 'is-me' : ''} ${pReady ? 'ready' : ''} ${_isDevMode ? 'is-dev-selectable' : ''}" data-pid="${_escapeHtml(p.id)}">
                <span class="g-mini-opp-av ${fCls}" style="background:${bg};"><i class="${avIcon}"></i></span>
                <span class="bj-bpp-name">${_escapeHtml(p.name)}</span>
                <span class="bj-bpp-bet">${p.bet.toLocaleString()}</span>
                <span class="bj-bpp-status">${pReady ? '준비' : '대기'}</span>
              </div>
            `;
          }).join('')}
        </div>

        <div class="bj-bet-actions-row">
          <button type="button" class="bj-bet-confirm-btn ${isReady ? 'is-ready' : ''}" id="bj-bet-confirm" ${!hasEnoughCoins ? 'disabled' : ''}>
            ${isReady ? '준비 취소' : '준비 완료'}
          </button>

          ${_isHost ? `
            <button type="button" class="bj-bet-start-btn" id="bj-bet-start" ${canStartGame ? '' : 'disabled'}>
              딜 시작
            </button>
          ` : `
            <div class="bj-bet-guest-wait">
              ${isReady ? '방장이 딜 시작을 누를 때까지 대기 중' : '판돈을 정하고 준비 완료를 누르세요'}
            </div>
          `}
        </div>
      </div>
    `;

    // 이벤트 리스너 연결
    if (_isDevMode) {
      betArea.querySelectorAll('.bj-bet-player-pill.is-dev-selectable').forEach(pill => {
        pill.addEventListener('click', () => {
          _devBetSelectedId = pill.dataset.pid;
          _updateBettingUI();
        });
      });
    }

    const minusBtn = document.getElementById('bj-bet-minus');
    const plusBtn = document.getElementById('bj-bet-plus');
    const confirmBtn = document.getElementById('bj-bet-confirm');
    const startBtn = document.getElementById('bj-bet-start');
    const freeCoinsBtn = document.getElementById('btn-bj-free-coins');

    if (freeCoinsBtn) {
      freeCoinsBtn.addEventListener('click', () => {
        if (me.coins >= MIN_BET) return;
        if (_isHost) {
          me.coins += REFILL_CHIPS;
          if (me.bet < MIN_BET) me.bet = MIN_BET;
          _notifyBetChange(me);
          _updateBettingUI();
        } else if (typeof P2P !== 'undefined' && typeof P2P.send === 'function') {
          P2P.send({
            type: 'blackjack_bet_update',
            playerId: me.id,
            refillChips: true
          });
        }
      });
    }

    if (minusBtn) {
      minusBtn.addEventListener('click', () => {
        if (me.bet > MIN_BET) {
          me.bet = Math.max(MIN_BET, me.bet - BET_STEP);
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

    betArea.querySelectorAll('.bj-preset-chip').forEach(btn => {
      btn.addEventListener('click', () => {
        if (isReady || !hasEnoughCoins) return;
        const kind = btn.dataset.preset;
        if (kind === 'min') me.bet = MIN_BET;
        else if (kind === 'add500') me.bet = Math.min(maxAffordable, me.bet + 500);
        else if (kind === 'max') me.bet = Math.min(maxAffordable, 5000);
        me.status = 'betting';
        _notifyBetChange(me);
        _updateBettingUI();
      });
    });

    if (confirmBtn) {
      confirmBtn.addEventListener('click', () => {
        if (me.status === 'ready') {
          me.status = 'betting';
        } else {
          if (me.bet < MIN_BET && me.coins >= MIN_BET) me.bet = MIN_BET;
          me.status = 'ready';
          if (_isDevMode) {
            const nextPending = _state.players.find(p => p.status !== 'ready' && p.coins >= MIN_BET);
            if (nextPending) _devBetSelectedId = String(nextPending.id);
          }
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
        bet: player.bet,
        status: player.status
      });
    }
  }

  /* ═══════════════════════════════════════════════════════════════════
     3. 라운드 시작 (판돈 차감, 카드 배분, 딜러 블랙잭 즉시 체크)
     ═══════════════════════════════════════════════════════════════════ */
  function _startRound() {
    _state.phase = 'playing';
    _state.deck = _shuffleDeck(_buildDeck());
    _state.dealerCards = [];
    _state.pot = 0;
    _pendingActionLock = false;

    // 참가자 판돈 차감 (게임 전용 칩)
    _state.players.forEach(p => {
      p.doubled = false;
      p.result = null;
      p.payout = 0;
      if (p.bet > 0 && p.coins >= p.bet) {
        p.coins -= p.bet;
        _state.pot += p.bet;
        p.cards = [];
        p.status = 'playing';
      } else {
        p.status = 'stand'; // 칩 부족 시 이번 판 휴식
        p.cards = [];
      }
    });

    // 초기 카드 배분 (각 플레이어 2장, 딜러 2장)
    for (let i = 0; i < 2; i++) {
      _state.players.forEach(p => {
        if (p.status === 'playing') {
          p.cards.push(_state.deck.pop());
        }
      });
      _state.dealerCards.push(_state.deck.pop());
    }

    // 플레이어 내추럴 블랙잭 즉시 확인
    _state.players.forEach(p => {
      if (p.status === 'playing' && _isBlackjack(p.cards)) {
        p.status = 'blackjack';
      }
    });

    if (window.Sound && typeof Sound.play === 'function') {
      Sound.play('deal');
    } else if (window.Sound && typeof Sound.playHwatuDeal === 'function') {
      Sound.playHwatuDeal();
    }

    // 정통 블랙잭 룰: 딜러 업카드(첫 장)가 A 또는 10/J/Q/K일 때 홀카드 포함 21(블랙잭)이면 즉시 공개 & 정산
    if (_isBlackjack(_state.dealerCards)) {
      _state.currentTurnIdx = -1;
      _syncAndRender();
      _dealerRevealTimer = setTimeout(() => _resolveRound(), 900);
      return;
    }

    // 첫 번째 플레이어 턴 찾기
    _state.currentTurnIdx = _findNextPlayableIdx(-1);

    if (_state.currentTurnIdx === -1) {
      // 모든 플레이어가 블랙잭이거나 진행 불가면 곧바로 딜러 공개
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
     4. Hit / Stand / Double Down 액션 처리
     ═══════════════════════════════════════════════════════════════════ */
  function handleAction(action, playerId) {
    if (_state.phase !== 'playing') return;
    const curPlayer = _state.players[_state.currentTurnIdx];
    if (!curPlayer || String(curPlayer.id) !== String(playerId)) return;
    if (curPlayer.status !== 'playing') return;

    clearInterval(_turnCountdownTimer);

    if (action === 'double') {
      // 더블 다운: 첫 2장이고 추가 베팅액 여유 있을 때만 허용
      if (curPlayer.cards.length !== 2 || curPlayer.coins < curPlayer.bet) {
        return;
      }
      const extraBet = curPlayer.bet;
      curPlayer.coins -= extraBet;
      curPlayer.bet += extraBet;
      curPlayer.doubled = true;
      _state.pot += extraBet;

      if (_state.deck.length === 0) _state.deck = _shuffleDeck(_buildDeck());
      curPlayer.cards.push(_state.deck.pop());
      const val = _calcHandValue(curPlayer.cards);
      curPlayer.status = (val > 21) ? 'bust' : 'stand';

      if (window.Sound && typeof Sound.play === 'function') {
        Sound.play('blackjack.chips');
      } else if (window.Sound && typeof Sound.playChipBet === 'function') {
        Sound.playChipBet();
      }
      _advanceTurn();
      return;
    }

    if (action === 'hit') {
      if (_state.deck.length === 0) {
        _state.deck = _shuffleDeck(_buildDeck());
      }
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
        // 21 미만이면 현재 플레이어가 추가 Hit / Stand 가능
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
     5. 딜러 턴 (17 이상이 될 때까지 자동 드로우, 생존 일반 핸드 없으면 즉시 정산)
     ═══════════════════════════════════════════════════════════════════ */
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

    // 정통 룰: 일반 'stand' 상태 플레이어가 1명도 없으면(모두 bust 또는 blackjack) 딜러가 추가 드로우 불필요
    const hasStandingPlayer = _state.players.some(p => p.cards.length > 0 && p.status === 'stand');

    if (!hasStandingPlayer || dealerVal >= 17) {
      _dealerRevealTimer = setTimeout(() => _resolveRound(), 550);
      return;
    }

    // 딜러 1장 추가 드로우
    if (_state.deck.length === 0) {
      _state.deck = _shuffleDeck(_buildDeck());
    }
    _state.dealerCards.push(_state.deck.pop());

    if (window.Sound && typeof Sound.play === 'function') {
      Sound.play('blackjack.hit');
    } else if (window.Sound && typeof Sound.playClick === 'function') {
      Sound.playClick();
    }

    _syncAndRender();

    _dealerRevealTimer = setTimeout(() => _dealerStep(), 850);
  }

  function _applyLocalSettlementEffects() {
    if (_state.phase !== 'result' || _lastSettledRound === _state.round) return;
    _lastSettledRound = _state.round;

    const me = _state.players.find(p => String(p.id) === _myId);
    if (!me || me.isBot) return;

    if (window.Sound) {
      if (me.result === 'win' || me.result === 'blackjack_win') {
        if (typeof Sound.playWin === 'function') Sound.playWin();
      } else if (me.result === 'lose') {
        if (typeof Sound.playLose === 'function') Sound.playLose();
      }
    }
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

    _applyLocalSettlementEffects();
    _syncAndRender();

    // 4.5초 후 다음 라운드 판돈 설정으로 자동 이동
    if (_isHost) {
      _nextRoundTimer = setTimeout(() => {
        if (_state.isGameOver) return;
        _state.round++;
        _state.players.forEach(p => {
          p.status = 'betting';
          p.cards = [];
          p.doubled = false;
          p.result = null;
          p.payout = 0;
          if (p.coins < MIN_BET) p.bet = 0;
          else if (p.bet > p.coins) p.bet = Math.floor(p.coins / BET_STEP) * BET_STEP;
          else if (p.bet < MIN_BET) p.bet = Math.min(DEFAULT_BET, Math.floor(p.coins / BET_STEP) * BET_STEP);
        });
        _renderBettingPhase();
      }, 4500);
    }
  }

  /* ═══════════════════════════════════════════════════════════════════
     7. 봇 베이직 전략 의사결정 & 턴 타이머
     ═══════════════════════════════════════════════════════════════════ */
  function _startTurnTimer() {
    clearInterval(_turnCountdownTimer);
    clearTimeout(_botTimer);

    _turnTimeLeft = 20;
    const curPlayer = _state.players[_state.currentTurnIdx];
    if (!curPlayer || curPlayer.status !== 'playing') return;

    _updateTurnLabel();

    if (!_isDevMode && curPlayer.isBot && _isHost) {
      const thinkDelay = 750 + Math.random() * 850;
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
        if (String(curPlayer.id) === _myId && !_isHost) {
          _sendP2PAction('stand');
        } else if (_isHost) {
          handleAction('stand', curPlayer.id);
        }
      }
    }, 1000);
  }

  function _executeBotDecision(bot) {
    const { total: val, isSoft } = _evaluateHand(bot.cards);
    const dealerUp = _getCardPoint(_state.dealerCards[0]); // 2~11 (Ace=11)
    const canDouble = bot.cards.length === 2 && bot.coins >= bot.bet;

    // 1. 더블 다운 판단 (하드 10~11 또는 소프트 16~18 vs 딜러 4~6)
    if (canDouble) {
      if (!isSoft && val === 11 && dealerUp <= 10 && Math.random() < 0.75) {
        handleAction('double', bot.id);
        return;
      }
      if (!isSoft && val === 10 && dealerUp <= 9 && Math.random() < 0.65) {
        handleAction('double', bot.id);
        return;
      }
      if (isSoft && val >= 16 && val <= 18 && dealerUp >= 4 && dealerUp <= 6 && Math.random() < 0.45) {
        handleAction('double', bot.id);
        return;
      }
    }

    // 2. 소프트 핸드 전략
    if (isSoft) {
      if (val <= 17) {
        handleAction('hit', bot.id);
      } else if (val === 18 && dealerUp >= 9) {
        handleAction('hit', bot.id);
      } else {
        handleAction('stand', bot.id);
      }
      return;
    }

    // 3. 하드 핸드 Basic Strategy
    if (val <= 11) {
      handleAction('hit', bot.id);
    } else if (val === 12) {
      handleAction((dealerUp >= 4 && dealerUp <= 6) ? 'stand' : 'hit', bot.id);
    } else if (val >= 13 && val <= 16) {
      // 딜러 업카드가 2~6(버스트 위험)이면 스탠드, 7~A면 히트
      if (dealerUp <= 6) {
        handleAction(Math.random() < 0.85 ? 'stand' : 'hit', bot.id);
      } else {
        handleAction(Math.random() < 0.85 ? 'hit' : 'stand', bot.id);
      }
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
            <div class="bj-dealer-label">딜러</div>
            <div class="bj-dealer-cards" id="bj-dealer-cards"></div>
            <div class="bj-dealer-score" id="bj-dealer-score"></div>
          </div>

          <!-- 베팅 화면 (게임 진입 전 판돈 설정) -->
          <div class="bj-betting-area" id="bj-betting-area"></div>

          <!-- 플레이어 좌석 영역 -->
          <div class="bj-players-row" id="bj-players-row"></div>
        </div>

        <!-- 하단 액션 버튼 (내 차례에만 활성화 · Hit / Stand / Double) -->
        <div class="bj-action-controls controls-disabled" id="bj-action-controls">
          <button type="button" class="bj-act-btn bj-btn-hit" data-act="hit">
            <i class="fa-solid fa-plus"></i> Hit <small class="bj-act-sub">받기</small>
          </button>
          <button type="button" class="bj-act-btn bj-btn-stand" data-act="stand">
            <i class="fa-solid fa-hand"></i> Stand <small class="bj-act-sub">멈춤</small>
          </button>
          <button type="button" class="bj-act-btn bj-btn-double" id="bj-btn-double" data-act="double">
            <i class="fa-solid fa-angles-up"></i> Double <small class="bj-act-sub">2배</small>
          </button>
        </div>
      </div>
    `;

    // 액션 버튼 리스너 (게스트는 호스트에게 요청만 전송해 덱 불일치 방지)
    _container.querySelectorAll('.bj-act-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        if (_pendingActionLock) return;
        const act = btn.dataset.act;
        if (_isHost) {
          const actorId = _isDevMode
            ? (_state.players[_state.currentTurnIdx]?.id || _myId)
            : _myId;
          handleAction(act, actorId);
        } else {
          _pendingActionLock = true;
          _updateActionControls();
          _sendP2PAction(act);
        }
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
      cloned.players = cloned.players.map(p => {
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
      P2P.send({
        type: 'blackjack_sync',
        state: _maskStateForPeer(_state, targetPeerId)
      }, targetPeerId);
      return;
    }
    const peerIds = typeof P2P.getAuthorizedPeers === 'function'
      ? P2P.getAuthorizedPeers()
      : _state.players.filter(p => !p.isHost && !p.isBot && p.id).map(p => p.id);
    peerIds.forEach(peerId => {
      if (!peerId) return;
      P2P.send({
        type: 'blackjack_sync',
        state: _maskStateForPeer(_state, peerId)
      }, peerId);
    });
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
          const isBack = (idx >= 1 && !showAll) || !!(c && c.hidden);
          return _renderCardSVG(c, isBack);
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
          const { total: val, isSoft } = _evaluateHand(p.cards);

          // 상태 태그 (Bust, Blackjack, Stand, Double)
          let statusTagHtml = '';
          if (p.status === 'bust') {
            statusTagHtml = '<span class="bj-status-tag bust">버스트</span>';
          } else if (p.status === 'blackjack') {
            statusTagHtml = '<span class="bj-status-tag blackjack">블랙잭</span>';
          } else if (p.status === 'stand') {
            statusTagHtml = `<span class="bj-status-tag stand">${p.doubled ? '더블' : '스탠드'}</span>`;
          }

          // 점수 노출 로직: 내 점수는 항상 보이고, 상대방 점수는 결과 발표 때만 공개!
          const isResultPhase = _state.phase === 'result';
          const shouldShowScore = isMe || isResultPhase || (_isDevMode && isCurTurn);

          let scoreText = String(val);
          if (isSoft && val < 21 && _state.phase === 'playing' && p.status === 'playing') {
            scoreText = `${val - 10} / ${val}`;
          }

          let scoreDisplayHtml = '';
          if (shouldShowScore && p.cards.length > 0) {
            scoreDisplayHtml = `
              <div class="bj-ps-score">
                <span class="bj-score-val">${scoreText}</span>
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

          // 결과 텍스트
          let resultText = '';
          let resultClass = '';
          if (isResultPhase && p.result) {
            switch (p.result) {
              case 'win':
                resultText = `+${p.payout.toLocaleString()}`;
                resultClass = 'win';
                break;
              case 'blackjack_win':
                resultText = `+${p.payout.toLocaleString()} 블랙잭`;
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

          const cardsHtml = p.cards.map(c => _renderCardSVG(c, !!(c && c.hidden))).join('');

          const safeBg = (window.ArcadeSanitize && window.ArcadeSanitize.color)
            ? window.ArcadeSanitize.color(p.avatarColor, '#38a169')
            : (/^#[0-9a-fA-F]{3,8}$/.test(String(p.avatarColor || '').trim()) ? String(p.avatarColor).trim() : '#38a169');
          const safeAvIcon = (window.ArcadeSanitize && window.ArcadeSanitize.avatarIcon)
            ? window.ArcadeSanitize.avatarIcon(p.avatarIcon, 'fa-solid fa-user')
            : (/^(?:ga-avatar ga-av-[a-z0-9-]{1,24}|fa-(?:solid|regular) fa-[a-z0-9-]{1,24})$/.test(String(p.avatarIcon || '').trim()) ? String(p.avatarIcon).trim() : 'fa-solid fa-user');

          const cardId = (p.profileCard && p.profileCard !== 'default' && /^[a-z0-9-]{1,32}$/.test(String(p.profileCard))) ? String(p.profileCard) : '';
          const cardCls = cardId ? `pcard-theme-${cardId}` : '';
          const frameRaw = String(p.avatarFrame || '').trim().replace(/_/g, '-');
          const frameCls = (frameRaw && frameRaw !== 'default' && frameRaw !== 'frame-default' && /^[a-z0-9-]{1,32}$/.test(frameRaw))
            ? (frameRaw.startsWith('frame-') ? frameRaw : `frame-${frameRaw}`) : '';

          return `
            <div class="bj-player-seat ${cardCls} ${isMe ? 'is-me' : ''} ${isCurTurn ? 'active-turn' : ''} ${p.status === 'bust' ? 'is-bust' : ''}">
              <div class="bj-ps-header">
                <div class="bj-ps-avatar ${frameCls} ${cardCls}" style="${cardCls ? '' : `background:${safeBg};`}">
                  <i class="${safeAvIcon}"></i>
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

    // 호스트면 수신자별로 비공개 패·덱·딜러 홀카드를 마스킹해 개별 전송
    _broadcastMaskedState();
  }

  function _updateActionControls() {
    const controls = document.getElementById('bj-action-controls');
    if (!controls) return;

    const curPlayer = _state.players[_state.currentTurnIdx];
    const isMyTurn = !_pendingActionLock && curPlayer && (_isDevMode || String(curPlayer.id) === _myId) && curPlayer.status === 'playing' && _state.phase === 'playing';

    if (isMyTurn) {
      controls.classList.remove('controls-disabled');
    } else {
      controls.classList.add('controls-disabled');
    }

    const doubleBtn = document.getElementById('bj-btn-double');
    if (doubleBtn) {
      const canDouble = isMyTurn && curPlayer.cards.length === 2 && curPlayer.coins >= curPlayer.bet;
      doubleBtn.disabled = !canDouble;
    }
  }

  function _updateTurnLabel() {
    const turnLabelEl = document.getElementById('bj-turn-label');
    const turnTextEl = document.getElementById('bj-turn-text');

    if (_state.phase === 'betting') {
      if (window.App && typeof window.App.updateInGameTurn === 'function') window.App.updateInGameTurn(null);
      if (turnLabelEl) turnLabelEl.className = 'turn-label';
      if (turnTextEl) turnTextEl.textContent = '판돈 설정 중';
      return;
    }

    if (_state.phase === 'dealer') {
      if (window.App && typeof window.App.updateInGameTurn === 'function') window.App.updateInGameTurn(null);
      if (turnLabelEl) turnLabelEl.className = 'turn-label opp-turn';
      if (turnTextEl) turnTextEl.textContent = '딜러 차례';
      return;
    }

    if (_state.phase === 'result' || _state.phase === 'gameover') {
      if (window.App && typeof window.App.updateInGameTurn === 'function') window.App.updateInGameTurn(null);
      if (turnLabelEl) turnLabelEl.className = 'turn-label';
      if (turnTextEl) turnTextEl.textContent = '결과';
      return;
    }

    const curPlayer = _state.players[_state.currentTurnIdx];
    if (!curPlayer) return;

    if (window.App && typeof window.App.updateInGameTurn === 'function') {
      window.App.updateInGameTurn(curPlayer.id);
    }

    if (!turnTextEl) return;
    const isMyTurn = String(curPlayer.id) === _myId;
    if (turnLabelEl) {
      turnLabelEl.className = 'turn-label ' + ((_isDevMode || isMyTurn) ? 'my-turn' : 'opp-turn');
    }
    turnTextEl.textContent = isMyTurn
      ? `내 차례 (${_turnTimeLeft}s)`
      : (_isDevMode ? `${curPlayer.name} 차례 (${_turnTimeLeft}s)` : `${curPlayer.name} (${_turnTimeLeft}s)`);
  }

  /* ═══════════════════════════════════════════════════════════════════
     9. P2P 메시지 수신 및 동기화
     ═══════════════════════════════════════════════════════════════════ */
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
        const p = _state.players.find(x => String(x.id) === String(verifiedActor));
        if (p) {
          if (data.refillChips && p.coins < MIN_BET) {
            p.coins += REFILL_CHIPS;
            if (p.bet < MIN_BET) p.bet = MIN_BET;
          }
          if (typeof data.bet === 'number' && Number.isFinite(data.bet)) {
            p.bet = Math.max(0, Math.min(p.coins, Math.floor(data.bet)));
          }
          if (data.status === 'betting' || data.status === 'ready') {
            p.status = data.status;
          }
          _updateBettingUI();
          _syncAndRender();
        }
      }
    } else if (data.type === 'blackjack_sync') {
      if (!_isHost && data.state) {
        _state = data.state;
        _pendingActionLock = false;
        if (_state.phase === 'betting') {
          _updateBettingUI();
        } else if (_state.phase === 'result') {
          _applyLocalSettlementEffects();
        }
        _syncAndRender();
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
    const survivor = _state.players.find(p => !p.leftGame) || _state.players[0];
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
    const p = _state.players.find(x => String(x.id) === String(playerId));
    if (!p || p.leftGame) return;

    p.leftGame = true;
    p.status = 'bust';
    p.coins = 0;

    const remaining = _state.players.filter(x => !x.leftGame);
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
        _updateBettingUI();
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
